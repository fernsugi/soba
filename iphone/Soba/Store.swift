import SwiftUI

@MainActor @Observable final class Store {
    /// `starting`: we don't know yet if you're signed in, so the sign-in page must not show.
    enum Phase { case starting, welcome, open }
    struct Toast: Equatable { var text: String; var undo = false }

    var phase: Phase = .starting
    /// What you see: the sheet, plus your changes that are still on their way.
    private(set) var data: Snapshot?
    /// The sheet as we last read it.
    @ObservationIgnored private var real: Snapshot?
    private(set) var updated: Date?
    private(set) var saving = false
    private(set) var refreshing = false
    private(set) var signingIn = false
    var problem = ""
    var toast: Toast?
    var notice: String?
    /// Words being typed, kept while you move around the app.
    /// Not watched: typing must never redraw the screen, or voice typing stops.
    @ObservationIgnored var words: [String: String] = [:]
    /// Which version of a question or a draft those words are for.
    @ObservationIgnored var versions: [String: String] = [:]
    /// The photos and files next to those words.
    @ObservationIgnored private var shelves: [String: Shelf] = [:]
    /// Small copies of the photos you sent or looked at. Only while the sheet is open, and never in the phone's files.
    @ObservationIgnored private var pictures: [String: UIImage] = [:]
    /// You tapped Send for these words, and a file is still going up.
    @ObservationIgnored private var uploading: [String: String] = [:]
    /// Someone is typing or talking into a box. New data waits until they're done.
    private(set) var typing = false
    @ObservationIgnored private var typist: UUID?
    @ObservationIgnored private var held: Snapshot?
    @ObservationIgnored private var heldTurn = 0
    /// Only the newest reading of the sheet counts.
    @ObservationIgnored private var turn = 0
    private(set) var isDemo = false

    let auth: GoogleAuth
    /// The sheet from Config.xcconfig. It can be empty.
    private let given: String
    /// The sheet you picked in Google's window. The phone remembers it until you sign out.
    private static let picked = "sheet"
    private var sheetID: String { memory.string(forKey: Self.picked) ?? given }
    /// This sheet doesn't open, so the page offers to pick one.
    private(set) var wrongSheet = false
    private var soba: Soba?
    /// One thing you did. It shows at once, and is saved in order, one after another.
    private struct Change {
        let id = UUID()
        var text: String
        var done: String?
        var show: (inout Snapshot) -> Void
        var work: (Soba) async throws -> Void
        var soba: Soba
        var demo: Bool
        var visit: Int
        var files: [Attached] = []
        /// What a note says about it. It's still `going` out? Then the phone may stop the app at any moment, and nobody knows what got there.
        @MainActor func note(going: Bool = false) -> String { files.reduce(text) { all, f in f.link.map { all.replacingOccurrences(of: "\n" + $0, with: f.below(going: going)) } ?? all } }
    }
    @ObservationIgnored private var changes: [Change] = []
    /// The change you can still undo.
    @ObservationIgnored private var undoable: Change?
    @ObservationIgnored private var waiting: Task<Void, Never>?
    @ObservationIgnored private var line: Task<Bool, Never>?
    /// Goes up with every sign-in or sign-out, so an old save never touches a new visit.
    @ObservationIgnored private var visit = 0
    /// Counters for a small buzz.
    private(set) var tapped = 0
    private(set) var saved = 0
    private(set) var failed = 0
    private(set) var undone = 0
    /// Goes up when you tap a note, and Home opens.
    var homeCalls = 0
    @ObservationIgnored private var lostOnes: [String] = []
    @ObservationIgnored private var noteWaits = false
    /// What was on its way when the app stopped, so a lost Send never goes unnoticed.
    let memory: UserDefaults
    private static let unsent = "unsent"
    private var hiding: Task<Void, Never>?
    private(set) var away = false
    /// You're signed out. Until a sheet opens again, no words go back into a box or into a note, so the next person never sees them.
    @ObservationIgnored private var left = false
    @ObservationIgnored private var missing = say("Some words weren’t saved. After you sign in, please look if it’s all there.")
    /// Your real words, kept safe while you look at the made-up data.
    private var realWords: [String: String] = [:]
    var undoTime: Duration = .seconds(5)
    /// So long we look closely for what you just sent. See `lookForSent`.
    var lookTime: TimeInterval = 120
    /// See `Soba.onlyNewest`.
    var onlyNewest = false
    /// When the phone first saw the words of a card. See `withTeam`.
    @ObservationIgnored var times: [String: Date] = [:]
    /// Words that may stand under an item we couldn't check any more.
    @ObservationIgnored private var doubts: [Doubt] = []

    init(info: [String: Any] = Bundle.main.infoDictionary ?? [:], memory: UserDefaults = .standard) {
        self.memory = memory
        auth = GoogleAuth(clientID: (info["GoogleClientID"] as? String ?? "").trimmed)
        given = (info["SheetID"] as? String ?? "").trimmed
    }

    func start() async {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-demo") {
            await openDemo()
            if ProcessInfo.processInfo.arguments.contains("-quiet") { times = times.mapValues { _ in Date().addingTimeInterval(-3 * 86_400) }; updated = Date() } // To see how it looks after three quiet days.
            if ProcessInfo.processInfo.arguments.contains("-ring") { // To see how a note looks.
                await Bell.shared.ask()
                forgetSeen()
                if let words = await look(DemoSheet()) { await Bell.shared.ring(words, after: 6) }
            }
            return
        }
        #endif
        if stillLeaving {
            // The phone stopped Soba in the middle of a sign-out. It ends now, before anything opens.
            if !away { await finishLeaving(); phase = .welcome; missing = Self.leftEarly; tellMissing() }
            return
        }
        if realSheet != nil { await openReal() } else if phase == .starting {
            phase = .welcome
            if memory.string(forKey: Self.unsent) != nil { forget(); tellMissing() }
        }
    }
    func open(_ backend: Backend) async {
        soba = Soba(backend: backend, onlyNewest: onlyNewest); doubts = []
        if !isDemo { left = false }
        visit += 1; saving = false; refreshing = false // A slow reading from before must not keep this page empty.
        real = nil; data = nil; problem = ""; wrongSheet = false; phase = .open
        times = isDemo ? [:] : memory.dictionary(forKey: Self.since) as? [String: Date] ?? [:]
        if lostOnes.isEmpty, let lost = memory.string(forKey: Self.unsent) { lostOnes = [lost] }
        // Your real words never show up in the made-up data, or before your own sheet is open.
        noteWaits = !isDemo && !lostOnes.isEmpty
        await refresh()
    }
    private static func lost(_ text: String) -> String {
        say("This may not be saved:\n\n“\(text)”\n\nPlease check if it’s there. If not, do it again.")
    }
    /// The note is only forgotten once you have seen it.
    func seen() {
        notice = nil
        if !isDemo { lostOnes = []; remember() }
    }
    /// Writes down what isn't in the sheet yet, in case the phone stops the app.
    private func remember() {
        let list = left ? [] : lostOnes + (isDemo ? [] : uploading.values.sorted()) + changes.filter { !$0.demo }.map { $0.note(going: true) }
        if list.isEmpty { memory.removeObject(forKey: Self.unsent) } else { memory.set(list.joined(separator: "\n"), forKey: Self.unsent) }
    }
    private func lose(_ c: Change) {
        guard !c.demo else { return }
        if left { tellMissing(); return }
        lostOnes.append(c.note())
        noteLost()
    }
    /// Your words only show on your own open page. Signed out, or in the made-up data, they wait.
    private func noteLost() { if phase == .open, !isDemo { notice = Self.lost(lostOnes.joined(separator: "\n")) } }
    /// Not saved? Then your words go back into their box at once.
    func putBack(_ text: String, _ key: String, _ version: String, files: [Attached] = []) {
        guard !left else { return }
        words[key] = text; versions[key] = version
        shelf(key).putBack(files, for: version)
        freeWords()
    }
    /// Half words whose box is gone, because someone changed, answered or moved that item. They come back as a note, so they never get stuck.
    private func freeWords() {
        guard !isDemo, let real else { return }
        var boxes: Set<String> = ["ask"]
        for i in Tab.allCases.flatMap({ real[$0] }) {
            boxes.insert(i.said.filled ? "edit-reply-\(i.id)" : i.id)
            if i.tab == .out, !i.answered { boxes.insert("edit-request-\(i.id)") }
        }
        for key in Set(words.keys).union(shelves.keys) where !boxes.contains(key) {
            let files = shelves[key]?.files ?? [], mine = versions[key] != nil
            guard mine || !files.isEmpty else { continue }
            let text = Shelf.together(mine ? words[key] ?? "" : "", files, sent: false)
            words[key] = nil; versions[key] = nil; uploading[key] = nil; shelves[key]?.clear()
            if text.filled { giveBack(text) }
        }
    }
    /// You decided already, with a button. So half words in that box may go. Did you tap Send for them, too, and a file was still going up? Then you get them in a note.
    func settled(_ item: Item) {
        if let sent = uploading.removeValue(forKey: item.id) { giveBack(sent) }
        words[item.id] = nil; versions[item.id] = nil; shelves[item.id]?.clear()
    }
    /// Words that came back while you were typing the next ones. They get their own note, so nothing is lost.
    func giveBack(_ words: String) {
        guard !isDemo, !left, !lostOnes.contains(where: { $0.contains(words.trimmed) }) else { return }
        lostOnes.append(words.trimmed)
        noteLost(); remember()
    }

    /// What you sent. A sheet has no lock: two phones can write into the same box in the same second, and the first words would be gone without a sound.
    /// We look for a request for two minutes. A reply counts until a bro has taken it, also when your phone was asleep.
    private struct Sent {
        let id = UUID()
        var words: String
        var item: Item?
        var visit: Int, turn: Int, until: Date
        /// All that the box said before these words. At first it was empty.
        var before: [String] = []
        /// The other cards you saw then. Maybe you asked for the same thing two times.
        var others: [Item] = []
        /// What Bin had already, as short numbers. An older copy of something alike proves nothing.
        var old: Set<Int>
    }
    @ObservationIgnored private var sent: [Sent] = []
    /// Keeps an eye on a request you just sent. `old` are the words it takes the place of.
    func watch(_ words: String, instead old: String? = nil) {
        sent.removeAll { $0.item == nil && $0.words == old?.trimmed }
        if !isDemo { sent.append(Sent(words: words.trimmed, visit: visit, turn: turn, until: Date() + lookTime, old: Set((real?.bin ?? []).map(Self.code)))) }
    }
    /// The same for a reply in a gold box.
    func watch(_ words: String, to item: Item) {
        let last = sent.first { $0.item?.id == item.id }
        sent.removeAll { $0.item?.id == item.id }
        doubts.removeAll { $0.item.tab == item.tab && $0.item.col == item.col } // You read it again and decided.
        guard !isDemo else { return }
        let before = (last?.before ?? [""]) + [Self.flat(item.said)], ago = Soba.stamp(Date() - 600)
        // Is this very card in Bin since a few minutes, without your new words? Then a bro is tidying it right now, so that copy isn't old.
        func tidying(_ b: Binned) -> Bool { b.when >= ago && b.item.map { copy in Self.same(copy, item) && before.contains { Self.says(copy, $0) } } == true }
        // You changed your reply? Then Bin counts as it was before your first one.
        let old = last?.old ?? Set((real?.bin ?? []).filter { !tidying($0) }.map(Self.code))
        let others = (last?.others ?? []) + (real?[item.tab] ?? []).filter { $0.col != item.col && !Self.same($0, item) }
        sent.append(Sent(words: words.trimmed, item: item, visit: visit, turn: turn, until: Date() + lookTime, before: before, others: others, old: old))
    }
    private static func code(_ row: Binned) -> Int { [row.when, row.text].hashValue }
    /// The words alone. Spaces and line breaks can come out in another way.
    private static func flat(_ s: String) -> String { s.split(whereSeparator: \.isWhitespace).joined(separator: " ") }
    /// Does the box in this copy have just these words? A bro's note in brackets behind them changes nothing. But “(Yes) or no” isn't an empty box.
    private static func says(_ copy: Item, _ words: String) -> Bool {
        let said = flat(copy.said), words = words.filled || !said.hasPrefix("(blank)") ? words : "(blank)"
        return said == words || words.filled && said.hasPrefix(words) && said.dropFirst(words.count).trimmingPrefix(" ").first.map("(（[".contains) == true
    }
    /// Are your words in this text? “No” isn't in “Nobody”. And “Rice” is in “Rice and soup”, too, so the other words you know go out first, the longest ones at the very first.
    private static func has(_ text: String, _ mine: String, besides others: [String]) -> Bool {
        let rest = others.filter { $0 != mine && $0.contains(mine) }.sorted { $0.count > $1.count }.reduce(flat(text)) { $0.replacingOccurrences(of: $1, with: " ") }
        let letter = #"[\p{Latin}\p{N}]"#
        return rest.range(of: "(?<!\(letter))\(NSRegularExpression.escapedPattern(for: mine))(?!\(letter))", options: .regularExpression) != nil
    }
    /// Is this copy the very card you replied to, with nothing new in it?
    private static func same(_ copy: Item, _ card: Item) -> Bool { copy.tab == card.tab && copy.cells.dropLast().map(flat) == card.cells.dropLast().map(flat) }

    private enum Fate { case there, settled, lost }
    /// Is a request still in Out, or in Bin already? Does a gold box still have your reply, or did a bro clear it? If other words are there, yours are lost.
    /// The browser has the same rules, #lookFor in web/js/store.js.
    private func fate(of s: Sent, in fresh: Snapshot) -> Fate {
        let mine = Self.flat(s.words), soon = s.until > Date()
        func bin() -> [Binned] { fresh.bin.filter { !s.old.contains(Self.code($0)) } }
        guard let item = s.item else {
            if !soon { return .settled }
            if fresh[.out].contains(where: { Self.flat($0.cells[0]) == mine }) { return .there }
            // A short “Hi” is inside many old rows, so a copy in Bin has to be this very request. Did a bro save it in another way? Then the words are enough.
            return bin().contains { b in b.item.map { $0.tab == .out && Self.flat($0.cells[0]) == mine } ?? Self.flat(b.text).contains(mine) } ? .there : .lost
        }
        if let now = fresh[item.tab].first(where: { $0.id == item.id }) {
            // An empty gold box means a bro has read it. That's settled, also when the item goes to Bin a moment later.
            // Much later, or under a newer answer, other words can be your own, from your computer.
            return !now.said.filled ? .settled : Self.flat(now.said) == mine ? .there : soon && Self.same(now, item) ? .lost : .settled
        }
        if fresh[item.tab].contains(where: { $0.col == item.col && Self.flat($0.said) == mine }) { return .there } // Only the question has other words now.
        // It went to Bin. Is there a copy of the very card you replied to? Then look for your words only there. The other ones have a newer answer, or they're just another card with the same question.
        func name(_ i: Item) -> [String] { i.cells.prefix(i.tab == .draft ? 2 : 1).map(Self.flat) }
        let new = bin(), copies = new.compactMap(\.item).filter { c in c.tab == item.tab && name(c) == name(item) && !s.others.contains { Self.same($0, c) } }
        let very = copies.filter { Self.same($0, item) }, near = very.isEmpty ? copies : very
        // Your words are in it, maybe with a bro's note behind them? All is well. Some bros save a card in their own way, with the whole question. So its words don't count as yours.
        let question = item.cells.dropLast().flatMap { [$0] + $0.split(separator: "\n").map(String.init) }.map(Self.flat)
        func inside(_ b: Binned) -> Bool { b.item == nil && name(item).allSatisfy(Self.flat(b.text).contains) && Self.has(b.text, mine, besides: s.before + question) }
        if near.contains(where: { Self.has($0.said, mine, besides: s.before) }) || new.contains(where: inside) { return .settled }
        func old(_ c: Item) -> Bool { s.before.contains { $0 != mine && Self.says(c, $0) } }
        // A newer answer, and your old words aren't under it? Whoever wrote that one had read you.
        if item.tab != .inbox, copies.contains(where: { !Self.same($0, item) && (Self.says($0, "") || !old($0)) }) { return .settled }
        // Only what the box said before? Then nobody saw your new words. An empty box proves that only under the very same answer.
        if !near.isEmpty, near.allSatisfy({ old($0) && (!very.isEmpty || !Self.says($0, "")) }) { return .lost }
        // Nothing to go by. Right after your words that's a note. Much later you may have changed them somewhere else, or Bin was tidied, so nobody knows.
        return soon ? .lost : .settled
    }
    /// Are your words gone? Then you get a note with them. Only a reading that began after you sent them counts.
    private func lookForSent(in fresh: Snapshot, from reading: Int) {
        sent.removeAll { $0.visit != visit }
        var gone: [Sent] = []
        sent.removeAll { s in
            guard reading > s.turn else { return false }
            let fate = fate(of: s, in: fresh)
            if fate == .lost { gone.append(s) }
            return fate != .there
        }
        guard !gone.isEmpty else { return }
        lostOnes += gone.map { ($0.item == nil ? say("Your request: \($0.words)") : say("Your reply: \($0.words)")) }
        notice = Self.lost(lostOnes.joined(separator: "\n")); remember()
    }
    /// The made-up helpers in there do something by themselves, so the page looks again after every step.
    func openDemo(step: Duration = LookAround.step) async {
        if !isDemo { realWords = words; words = [:] }
        isDemo = true
        await open(LookAround(step: step) { [weak self] in await self?.helperNews() })
    }
    private func helperNews() async { if isDemo { await quietRefresh() } }
    var realSheet: Backend? { auth.ready && auth.signedIn && sheetID.filled ? GoogleSheets(sheetID: sheetID, auth: auth) : nil }
    private func openReal() async {
        isDemo = false
        Keychain.allowLooks()
        await open(GoogleSheets(sheetID: sheetID, auth: auth))
        if phase == .open, data != nil { Bell.shared.clear(); await Bell.shared.ask() }
    }

    /// `picking` shows your sheets in Google's window, too. Does nobody know your sheet yet? Then it always does.
    /// `google` is only for the tests: they never open the real sign-in page.
    func signIn(picking: Bool = false, with google: ((_ picking: Bool) async throws -> String?)? = nil) async {
        guard !signingIn else { return }
        signingIn = true; problem = ""
        defer { signingIn = false }
        turn += 1 // A look from before doesn't count any more.
        _ = await line?.value // An old save ends first, so it never goes out with the new sign-in.
        let unsaved = !lostOnes.isEmpty
        forget() // Whatever is left could be someone else's.
        let picking = picking || !sheetID.filled
        do {
            let sheet: String?
            if let google { sheet = try await google(picking) } else { sheet = try await auth.signIn(picking: picking) }
            if let sheet { if sheet != sheetID { forgetSeen() }; memory.set(sheet, forKey: Self.picked) }
            await openReal()
        } catch {
            if phase == .open { await openReal() } // Nothing picked? Then the page that asked you is still there.
            if !(error is CancellationError), data == nil { problem = Self.words(error) }
        }
        if unsaved { tellMissing() }
    }
    /// Google wants a new sign-in. The next person could be someone else, and Soba can't know. So nothing you wrote stays on the phone.
    private func expired(_ e: SobaError) {
        let stopped = stopWaiting() // It never goes out with someone else's sign-in.
        let unsaved = stopped || !lostOnes.isEmpty || changes.contains { !$0.demo } || words.values.contains(where: \.filled) || shelves.values.contains { !$0.files.isEmpty }
        close(); forget()
        missing = say("Some words weren’t saved. After you sign in, please look if it’s all there.")
        problem = e.text; if unsaved { tellMissing() }
    }
    /// Your words are gone from every box and note, and from the phone's memory.
    private func forget() {
        left = true; noteWaits = false; notice = nil
        lostOnes = []; sent = []; doubts = []; words = [:]; realWords = [:]; versions = [:]; clearShelves()
        remember()
    }
    private func clearShelves() { for s in shelves.values { s.clear() }; shelves = [:]; uploading = [:]; pictures = [:] }
    /// Only says that something is missing, never what.
    private func tellMissing() {
        guard phase == .welcome else { show(missing, for: 8); return }
        if !problem.contains(missing) { problem = [problem, missing].filter(\.filled).joined(separator: "\n\n") }
    }
    private static let leaving = "leaving"
    private static var leftEarly: String { say("You signed out before everything was saved. Next time, please look if it’s all there.") }
    /// You tapped “Sign out”, and it isn't finished yet. It's written down, so it counts even when the phone stops the app.
    var stillLeaving: Bool { memory.bool(forKey: Self.leaving) }
    func finishLeaving() async {
        await auth.signOut(); forget(); forgetSeen(); Bell.shared.stop()
        memory.removeObject(forKey: Self.picked)
        memory.removeObject(forKey: Self.leaving)
    }
    func leave() async {
        let demo = isDemo
        if !demo { memory.set(true, forKey: Self.leaving); memory.synchronize() } // At once: the phone may stop the app any moment.
        away = true; defer { away = false } // A save that fails now leaves a note, because this page is gone.
        // Signing out means stop: a tap you can still undo doesn't go out. It loses no words, because its card is back next time.
        let stopped = stopWaiting() && !demo
        // The page goes first, so nothing new can start. What was decided before still gets to the sheet.
        if phase == .open { close() } else { problem = "" }
        if stopped { problem = say("You signed out, so your last tap stopped. Its card is back on Home next time.") }
        guard !demo else { return }
        forget()
        missing = Self.leftEarly
        signingIn = true; defer { signingIn = false } // A new sign-in waits until the old one is really gone.
        _ = await line?.value
        await finishLeaving()
    }
    /// Back to the start page.
    private func close() {
        if isDemo { words = realWords; realWords = [:] }
        clearShelves()
        visit += 1; saving = false
        phase = .welcome; real = nil; data = nil; held = nil; typing = false; typist = nil; soba = nil; toast = nil; isDemo = false
    }

    func refresh() async {
        guard let soba, !saving, !refreshing else { return }
        refreshing = true
        defer { refreshing = false }
        await load(soba)
    }
    /// The app's own refresh. It stays away while you type or talk.
    func quietRefresh() async { if !typing, !signingIn { await refresh() } }
    /// Each box says it for itself, so a page that goes away never stops the box you're in now.
    func typing(_ on: Bool, by box: UUID) {
        guard on || typist == box else { return }
        typist = on ? box : nil
        typing(on)
    }
    /// The keyboard is closed for sure.
    func stopTyping() { typist = nil; typing(false) }
    private func typing(_ on: Bool) {
        guard typing != on else { return }
        typing = on
        if !on, let fresh = held { held = nil; real = fresh; draw(); lookForSent(in: fresh, from: heldTurn); freeWords() }
        if !on, isDemo { Task { await helperNews() } } // A made-up helper may have answered while you were typing.
    }
    private func draw() {
        guard var s = real else { return }
        for c in changes where c.visit == visit { c.show(&s) }
        if s != data { data = s }
    }
    private func load(_ soba: Soba) async {
        turn += 1
        let mine = turn
        do {
            let fresh = try await soba.load()
            guard mine == turn, phase == .open else { return }
            noteTimes(fresh)
            if typing { held = fresh; heldTurn = mine } else { held = nil; real = fresh; draw(); lookForSent(in: fresh, from: mine); freeWords() }
            updated = Date(); problem = ""; wrongSheet = false
            if !doubts.isEmpty, !isDemo { await settleDoubts(soba) }
            if noteWaits { noteWaits = false; if !lostOnes.isEmpty { notice = Self.lost(lostOnes.joined(separator: "\n")) } }
        } catch is CancellationError {
        } catch let e as URLError where e.code == .cancelled {
        } catch let e as SobaError where e.signedOut { if mine == turn, phase == .open { expired(e) } }
        catch { if mine == turn, phase == .open { problem = Self.words(error); wrongSheet = (error as? SobaError)?.wrongSheet == true } }
    }
    /// The connection dropped right after a “send”? As soon as the sheet answers again, we look: is it still the same draft? If not, “send” comes out.
    private func settleDoubts(_ soba: Soba) async {
        let list = doubts, now = visit; doubts = []
        var out = false
        for d in list {
            guard now == visit else { return }
            do { if try await soba.settle(d) { out = true } } catch { if now == visit { doubts.append(d) } }
        }
        guard now == visit else { return } // Signed out while we looked? Then this belongs to a page that is gone.
        if out { show(SobaError.changed.text, for: 8); await load(soba) }
    }
    /// “Show older” in Hall and Bin.
    func older(_ tab: String) async {
        guard let soba else { return }
        let now = visit
        await soba.more(tab)
        if now == visit { await load(soba) }
    }

    // MARK: photos and files

    func shelf(_ key: String) -> Shelf {
        if let s = shelves[key] { return s }
        let s = Shelf { [weak self] in await self?.bring($0) ?? false } tell: { [weak self] in self?.show($0, for: 5) }
        shelves[key] = s
        return s
    }
    /// Brings a file on its way, while you still write. Doesn't it get there? Then a short note says why, and it stays next to your words.
    private func bring(_ f: Attached) async -> Bool {
        guard let soba else { return false }
        let now = visit
        do { try await Self.awake { try await soba.backend.bring(f) } } catch {
            guard now == visit, !Task.isCancelled else { return false }
            if let e = error as? SobaError, e.signedOut { expired(e) } else { show(Self.words(error), for: 8) }
            return false
        }
        return now == visit && !Task.isCancelled
    }
    /// You tapped Send, and something is still going up. Your words wait for it, also when you go to another page meanwhile. Nil: it all stays in the box.
    func files(for key: String, _ typed: String, start: String = "") async -> [Attached]? {
        let shelf = shelf(key), all = shelf.files.count, note = say("Uploading… Then it goes out by itself.")
        guard !shelf.busy else { return nil }
        commit() // The one before is decided now.
        uploading[key] = Shelf.together(typed, shelf.files, sent: false); remember()
        show(note, for: 600)
        await Self.awake { await shelf.wait() }
        if toast?.text == note { toast = nil }
        guard uploading.removeValue(forKey: key) != nil else { return nil } // The card went away, or you signed out. Then it's in a note now, or forgotten.
        let same = shelf.files.count == all && (words[key] ?? start) == typed
        if same, shelf.there { words[key] = nil; return shelf.take() }
        remember()
        if !same, toast == nil { show(say("You changed something. Tap the send button once more."), for: 5) } // Is another note there? Then that one says why.
        return nil
    }
    /// A small copy of a photo that Soba saved. You just sent it? Then it's here already. Else it comes from your Drive.
    func picture(_ file: SentFile) async -> UIImage? {
        if let small = pictures[file.id] { return small }
        let now = visit
        guard let soba, let mark = file.mark, let data = try? await soba.backend.photo(mark), let small = await Opening.copy(data), now == visit else { return nil }
        pictures[file.id] = small
        return small
    }
    /// Asks the phone for a little more time, so this goes on when you leave the app in the middle of it.
    private static func awake<T>(_ work: () async throws -> T) async rethrows -> T {
        var id = UIBackgroundTaskIdentifier.invalid
        func end() { if id != .invalid { UIApplication.shared.endBackgroundTask(id); id = .invalid } }
        id = UIApplication.shared.beginBackgroundTask { end() }
        defer { end() }
        return try await work()
    }

    // MARK: saving

    /// Shows the change at once and saves it. Returns true when the sheet has it.
    /// `files` go first. So a link in your sheet always leads to a file that's there.
    @discardableResult func save(_ text: String, done: String? = nil, files: [Attached] = [], show: @escaping (inout Snapshot) -> Void = { _ in },
                                 _ work: @escaping (Soba) async throws -> Void) async -> Bool {
        guard var c = make(text, done, show, files.isEmpty ? work : { try await $0.backend.save(files); try await work($0) }) else { return false }
        c.files = files
        for f in files { pictures[f.mark ?? f.name] = f.small } // So you see your photo right away.
        Self.hideKeyboard()
        commit()
        changes.append(c); remember(); draw()
        return await enqueue(c).value
    }

    /// Shows the change at once, but writes nothing until the Undo time is over.
    func soon(_ text: String, done: String? = nil, show: @escaping (inout Snapshot) -> Void = { _ in }, _ work: @escaping (Soba) async throws -> Void) {
        guard let c = make(text, done, show, work) else { return }
        Self.hideKeyboard()
        commit() // The one before is decided now.
        tapped += 1
        changes.append(c); undoable = c; remember(); draw()
        hiding?.cancel()
        toast = Toast(text: text, undo: true)
        waiting = Task { [undoTime] in
            try? await Task.sleep(for: undoTime)
            if !Task.isCancelled { waiting = nil; commit() }
        }
    }
    private func make(_ text: String, _ done: String?, _ show: @escaping (inout Snapshot) -> Void, _ work: @escaping (Soba) async throws -> Void) -> Change? {
        guard let soba else { return nil }
        return Change(text: text, done: done, show: show, work: work, soba: soba, demo: isDemo, visit: visit)
    }
    /// The Undo time is over: this one goes to the sheet.
    private func commit() {
        waiting?.cancel(); waiting = nil
        guard let c = undoable else { return }
        undoable = nil
        if toast?.undo == true { toast = nil }
        enqueue(c)
    }
    @discardableResult private func enqueue(_ c: Change) -> Task<Bool, Never> {
        let before = line
        var id = UIBackgroundTaskIdentifier.invalid
        id = UIApplication.shared.beginBackgroundTask { UIApplication.shared.endBackgroundTask(id); id = .invalid }
        if c.visit == visit { saving = true }
        let mine = Task { () -> Bool in
            _ = await before?.value
            let ok = await run(c)
            if id != .invalid { UIApplication.shared.endBackgroundTask(id); id = .invalid }
            return ok
        }
        line = mine
        return mine
    }
    private func run(_ c: Change) async -> Bool {
        var trouble: Error?
        do { try await c.work(c.soba) } catch { trouble = error }
        changes.removeAll { $0.id == c.id }
        let here = c.visit == visit
        if trouble == nil {
            // The sheet has it now, so it stays, even if the next reading fails.
            if here {
                turn += 1
                if var s = real { c.show(&s); real = s }
                if var s = held { c.show(&s); held = s }
                saved += 1
                if let done = c.done, undoable == nil { show(done) }
            }
        } else {
            if here { draw(); failed += 1; if let d = (trouble as? SobaError)?.doubt { doubts.append(d) } }
            // The Undo message of the next change stays, so this one asks for a look instead.
            if away || !here || (undoable != nil && !c.demo) || (trouble as? SobaError)?.signedOut == true { lose(c) }
            else { show(Self.words(trouble!), for: 8) }
        }
        remember()
        guard here else { return trouble == nil }
        if let e = trouble as? SobaError, e.signedOut { expired(e); return false }
        // Read the sheet once, after the last change in line. With bad net that can take long, so your words don't wait for it.
        if trouble == nil || (trouble as? SobaError)?.changed == true {
            if !busy { await load(c.soba) }
        } else if !busy { Task { if c.visit == visit { await load(c.soba) } } }
        if c.visit == visit { saving = busy }
        return trouble == nil
    }
    /// Something is in line to be saved, besides the one you can still undo.
    private var busy: Bool { changes.contains { $0.visit == visit && $0.id != undoable?.id } }
    func undo() { if stopWaiting() { undone += 1; show(say("Stopped. Nothing changed.")) } }
    /// Leaving the app ends the Undo time and saves right away, so a Send never gets lost.
    func wentAway() async {
        away = true
        commit()
        _ = await line?.value
        if phase == .open, !isDemo { rememberSeen(); Bell.shared.next() }
    }
    func cameBack() async {
        away = false
        Bell.shared.clear()
        if phase == .open { await quietRefresh() }
    }
    @discardableResult private func stopWaiting() -> Bool {
        guard let c = undoable else { return false }
        waiting?.cancel(); waiting = nil; undoable = nil
        changes.removeAll { $0.id == c.id }
        remember(); draw()
        return true
    }

    func show(_ text: String, for time: Double = 3) {
        toast = Toast(text: text)
        hiding?.cancel()
        hiding = Task { try? await Task.sleep(for: .seconds(time)); if !Task.isCancelled { toast = nil } }
    }
    static func hideKeyboard() {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
    static func words(_ e: Error) -> String {
        if let e = e as? SobaError { return e.text }
        if e is URLError { return say("No connection right now. Please try again.") }
        return say("Something didn’t work. Please try again.")
    }
}

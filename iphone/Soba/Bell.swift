import BackgroundTasks
import CryptoKit
import UserNotifications

/// A small note on your phone when something new waits for you. Soba has no server, so the phone wakes it now and then, and Soba takes one look.
@MainActor final class Bell: NSObject, UNUserNotificationCenterDelegate {
    nonisolated static let look = (Bundle.main.bundleIdentifier ?? "soba") + ".look"
    static let shared = Bell()
    /// You tapped the note.
    var tapped: () -> Void = {}

    /// The phone asks you once. After that your answer lives in the phone's own Settings.
    func ask() async { _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) }
    /// Only a number, never words from your sheet: anyone can read a locked screen.
    func ring(_ words: String, after wait: TimeInterval? = nil) async {
        let note = UNMutableNotificationContent()
        note.title = "Soba"; note.body = words; note.sound = .default
        // One name for all, so a new note takes the place of the old one.
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: Self.look, content: note, trigger: wait.map { UNTimeIntervalNotificationTrigger(timeInterval: $0, repeats: false) }))
    }
    func clear() { UNUserNotificationCenter.current().removeAllDeliveredNotifications() }

    /// Asks the phone for the next look. The phone picks the moment, and it can be much later.
    func next() {
        let r = BGAppRefreshTaskRequest(identifier: Self.look)
        r.earliestBeginDate = Date().addingTimeInterval(15 * 60)
        try? BGTaskScheduler.shared.submit(r)
    }
    func stop() { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.look); clear() }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        DispatchQueue.main.async { Bell.shared.tapped(); done() }
    }
}

extension Item {
    /// A short code for “this one waits for you”. The phone keeps only this code, never the words.
    var mark: String {
        let words = [tab.rawValue] + (tab == .draft ? [cells[1], cells[2]] : [cells[0]])
        return SHA256.hash(data: Data(words.joined(separator: "\u{1}").utf8)).map { String(format: "%02x", $0) }.joined()
    }
}

extension Item {
    /// A short code for all the words in this card.
    var code: String { SHA256.hash(data: Data(([tab.rawValue] + cells).joined(separator: "\u{1}").utf8)).map { String(format: "%02x", $0) }.joined() }
}

/// The sheet has no time for a card. So the phone remembers when it first saw these words, as codes only.
extension Store {
    static let since = "since"
    func noteTimes(_ fresh: Snapshot, now: Date = Date()) {
        let old = times
        times = [Tab.inbox, .out, .draft].flatMap { fresh[$0] }.reduce(into: [:]) { $0[$1.code] = old[$1.code] ?? now }
        if !isDemo, times != old { memory.set(times, forKey: Self.since) }
    }
    /// The newest change first. Words that are still on their way are the newest of all. Same time? Then they keep the order of the sheet.
    var withTeam: [Item] {
        func time(_ i: Item) -> Date { times[i.code] ?? .distantFuture }
        let list = Array((data?.withTeam ?? []).enumerated())
        return list.sorted { a, b in
            let x = time(a.element), y = time(b.element)
            return x == y ? a.offset < b.offset : x > y
        }.map(\.element)
    }
    /// Whole days without any change, for something the team has. Nothing in the first 24 hours, and never when it's your turn.
    /// It counts from when this phone first saw the words, up to the last time the sheet answered. So it may say too little, but never too much.
    func quietDays(_ item: Item) -> Int? {
        guard item.tab != .task, !item.needsYou, let from = times[item.code], let now = updated else { return nil }
        let n = Int(now.timeIntervalSince(from) / 86_400)
        return n > 0 ? n : nil
    }
    /// “1 day” or “3 days”. The phone knows these words in every language.
    static func days(_ n: Int) -> String { Duration.seconds(n * 86_400).formatted(.units(allowed: [.days], width: .wide).locale(Language.shared.locale ?? .autoupdatingCurrent)) }
    /// The small line in a row, like “You replied · 3 days”.
    func state(_ item: Item) -> String { quietDays(item).map { item.state + " · " + Self.days($0) } ?? item.state }
}

extension Store {
    private static let known = "known"
    /// What you have seen, so only something new rings.
    func rememberSeen() { if let data, !isDemo { memory.set(data.forYou.map(\.mark), forKey: Self.known) } }
    func forgetSeen() { memory.removeObject(forKey: Self.known); memory.removeObject(forKey: Self.since) }

    /// The phone woke Soba for a moment. It only reads.
    func wakeUp() async {
        if stillLeaving { if !away { await finishLeaving() }; return } // Nothing to look at for someone who has signed out.
        guard !isDemo, let backend = realSheet else { return }
        Bell.shared.next()
        if let words = await look(backend) { await Bell.shared.ring(words) }
    }
    /// The words for the note, or nil when nothing is new.
    func look(_ backend: Backend) async -> String? {
        let mine = auth.current
        do {
            let marks = try await Soba(backend: backend).load().forYou.map(\.mark)
            guard mine === auth.current else { return nil } // Someone signed out while Soba was looking.
            let before = Set(memory.stringArray(forKey: Self.known) ?? [])
            memory.set(marks, forKey: Self.known)
            guard !before.isSuperset(of: marks) else { return nil }
            return marks.count == 1 ? say("1 thing for you 🍜") : say("\(marks.count) things for you 🍜")
        } catch let e as SobaError where e.signedOut && !auth.signedIn && mine === auth.current { return say("Please sign in again, so I can keep looking 🍜") }
        catch { return nil }
    }
}

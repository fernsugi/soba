import SwiftUI

struct MainView: View {
    @Environment(Store.self) private var store
    @State private var tab = MainView.first

    var body: some View {
        TabView(selection: $tab) {
            SwiftUI.Tab("Home", systemImage: "house.fill", value: "home") { Stack { HomePage() } }.badge(store.data?.needs ?? 0)
            SwiftUI.Tab("Hall", systemImage: "bubble.left.and.bubble.right.fill", value: "hall") { Stack { HallPage() } }
            SwiftUI.Tab("Tasks", systemImage: "checklist", value: "tasks") { Stack { TasksPage() } }
            SwiftUI.Tab("More", systemImage: "square.grid.2x2.fill", value: "more") { Stack { MorePage() } }
        }
        .tint(Theme.word)
        .onChange(of: store.homeCalls) { tab = "home" }
    }
    private static var first: String {
        #if DEBUG
        UserDefaults.standard.string(forKey: "tab") ?? "home"
        #else
        "home"
        #endif
    }
}

private struct Stack<Root: View>: View {
    @ViewBuilder var root: Root
    var body: some View {
        NavigationStack {
            root.navigationDestination(for: ItemRoute.self) { ItemPage(item: $0.item, typing: $0.typing) }
                .navigationDestination(for: MorePage.Room.self) { RoomPage(room: $0) }
                .navigationDestination(for: Binned.self) { BinnedPage(old: $0) }
                .navigationDestination(for: Leaf.self) { LeafPage(page: $0) }
        }
    }
}

struct HomePage: View {
    @Environment(Store.self) private var store
    @Environment(\.accessibilityReduceMotion) private var still
    /// The card you're looking at stays until you've dealt with it, even when something new comes in.
    @State private var current: String?
    /// The card you handled last. After Undo it comes back on top.
    @State private var gone: String?

    var body: some View {
        let mine = store.data?.forYou ?? []
        let top = mine.first { $0.id == current } ?? mine.first
        let next = mine.filter { $0.id != top?.id }
        let team = store.withTeam
        Page(title: title, bigBowl: store.data != nil && top == nil, tapAway: true) {
            VStack(alignment: .leading, spacing: 12) {
                if let top {
                    FocusCard(item: top).id(top.id)
                        .transition(still ? .opacity : .asymmetric(insertion: .scale(scale: 0.96).combined(with: .opacity), removal: .move(edge: .leading).combined(with: .opacity)))
                } else {
                    VStack(spacing: 10) {
                        MoodBowl().frame(width: 190)
                        Text("Nothing needs you").font(.title2.bold())
                        Text("Enjoy your noodles.").foregroundStyle(Theme.soft)
                    }.frame(maxWidth: .infinity).padding(.vertical, 44).transition(.opacity)
                }
                if !next.isEmpty {
                    Heading(say("Next"))
                    Rows(list: next, inset: 70) { ItemRow(item: $0) }
                }
                if !team.isEmpty {
                    Heading(say("With the team"))
                    Rows(list: team, inset: 70) { ItemRow(item: $0) }
                }
            }
            .animation(still ? .easeOut(duration: 0.15) : .snappy(duration: 0.32), value: mine.map(\.id) + ["-"] + team.map(\.id))
            .onChange(of: top?.id, initial: true) { old, new in
                if let old, old != new, !mine.contains(where: { $0.id == old }) { gone = old }
                current = new
            }
            .onChange(of: store.undone) { if let gone, mine.contains(where: { $0.id == gone }) { current = gone } }
        } bar: {
            if store.data != nil {
                TalkBar(key: "ask", hint: say("What do you need?")) { words in
                    await store.save(say("Your request: \(words)"), done: say("Sent to the team 📮"), show: { $0.ask(words.trimmed) }) { try await $0.ask(words); store.watch(words) }
                }
            }
        }
    }
    private var title: String {
        guard let n = store.data?.needs else { return "Soba" }
        return n == 0 ? say("All clear") : n == 1 ? say("1 thing for you") : say("\(n) things for you")
    }
}

/// Just for the bros to write in. You read along.
struct HallPage: View {
    @Environment(Store.self) private var store
    @State private var find = ""
    @State private var shown = 40

    var body: some View {
        let q = find.trimmed
        let list = Array((store.data?.hall ?? []).filter { m in
            q.isEmpty || [m.from, m.to, m.text].contains { $0.has(q) }
        }.reversed())
        let today = String(Soba.stamp(Date()).prefix(10))
        Page(title: say("Hall")) {
            SearchBox(find: $find).onChange(of: find) { shown = 40 }
            if list.isEmpty { Quiet(q.isEmpty ? say("No messages yet.") : say("No messages match that.")) }
            LazyVStack(alignment: .leading, spacing: 22) {
                ForEach(list.prefix(shown)) { m in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(alignment: .firstTextBaseline) {
                            Text(m.from).font(.headline)
                            Spacer()
                            Text(m.time(today: today)).font(.footnote).foregroundStyle(Theme.soft)
                        }
                        if m.to.filled, !m.forAll { Text("to \(m.to)").font(.footnote).foregroundStyle(Theme.soft) }
                        Fold(text: m.text)
                    }.besides(48) { Face(color: store.color(m.from)) }
                }
            }.padding(.horizontal, 4).padding(.top, 10)
            let older = store.data?.older.contains("Hall") == true
            if list.count > shown || older {
                Button("Show earlier") { shown += 40; if older, list.count < shown { Task { await store.older("Hall") } } }.buttonStyle(SobaButton()).padding(.top, 8)
            }
        }
    }
}

struct TasksPage: View {
    @Environment(Store.self) private var store
    var body: some View {
        let open = store.data?.openTasks ?? []
        Page(title: say("Tasks")) {
            if open.isEmpty { Quiet(say("No open tasks. The team adds them here.")) } else { Rows(list: open, inset: 70) { ItemRow(item: $0) } }
        }
    }
}

struct MorePage: View {
    enum Room: String, Hashable, Identifiable, CaseIterable { case bros, book, bin, custom, guide
        var title: String {
            switch self { case .bros: say("The bros"); case .book: say("Book"); case .bin: say("Bin"); case .custom: say("Custom"); case .guide: say("How Soba works") }
        }
        var id: String { rawValue }
        var symbol: String {
            switch self { case .bros: "person.3.fill"; case .book: "books.vertical.fill"; case .bin: "archivebox.fill"; case .custom: "paintbrush.fill"; case .guide: "book.fill" }
        }
        func count(_ d: Snapshot?) -> Int? {
            switch self { case .bros: d?.bros.count; case .book: d?.book.count; case .bin: d?.bin.count; case .custom: d?.custom.count; case .guide: nil }
        }
    }
    @Environment(Store.self) private var store
    @State private var leaving = false

    var body: some View {
        Page(title: say("More")) {
            Rows(list: Room.allCases, inset: 62) { room in
                NavigationLink(value: room) {
                    HStack(spacing: 14) {
                        Image(systemName: room.symbol).dynamicTypeSize(...DynamicTypeSize.xLarge).foregroundStyle(Theme.word).frame(width: 32).accessibilityHidden(true)
                        Text(room.title).fontWeight(.semibold)
                        Spacer()
                        if let n = room.count(store.data) { Text("\(n)" + (room == .bin && store.data?.older.contains("Bin") == true ? "+" : "")).foregroundStyle(Theme.soft) }
                        Image(systemName: "chevron.forward").font(.footnote.bold()).foregroundStyle(Theme.soft.opacity(0.6))
                    }.padding(.horizontal, 16).padding(.vertical, 12).frame(minHeight: 62)
                }.buttonStyle(RowPress())
            }
            Button { leaving = true } label: {
                Text(store.isDemo ? "Close made-up data" : "Sign out").frame(maxWidth: .infinity, minHeight: 48)
            }
                .padding(.horizontal, 48).overlay(alignment: .trailing) { LanguageGlobe() }
                .foregroundStyle(Theme.soft).padding(.top, 12)
                .confirmationDialog(store.isDemo ? "Close the made-up data?" : "Sign out of Google on this phone?", isPresented: $leaving, titleVisibility: .visible) {
                    Button(store.isDemo ? "Close" : "Sign out", role: .destructive) { Task { await store.leave() } }
                }
        }
    }
}

/// Soba's own words in another language, right away. You need it once, so it's the quietest thing on the page: a small globe with a big spot to tap.
struct LanguageGlobe: View {
    @State private var language = Language.shared

    var body: some View {
        Menu {
            Picker("Language", selection: $language.picked) {
                Text("Automatic").tag(String?.none)
                ForEach(Language.choices, id: \.0) { Text(verbatim: $0.1).tag(String?.some($0.0)) }
            }
        } label: {
            Image(systemName: "globe").dynamicTypeSize(...DynamicTypeSize.xLarge).frame(width: 48, height: 48).contentShape(.rect)
        }
        .accessibilityElement(children: .ignore).accessibilityLabel(say("Language")).accessibilityAddTraits(.isButton)
        .accessibilityValue(Language.choices.first { $0.0 == language.picked }?.1 ?? say("Automatic"))
    }
}

/// The app in a few short lines, the same ones as in the browser version. The house rules are for the AIs, so they stay in the sheet.
struct Help: Identifiable {
    var title, text: String
    var id: String { title }
    static var all: [Help] { [
        Help(title: say("A question for you?"), text: say("It shows on Home. Tap an answer, or write one.")),
        Help(title: say("Want something?"), text: say("Write it on Home. An AI sees it on its next visit.")),
        Help(title: say("A message to send?"), text: say("You read it first, then tap “Send it”. Your AI may ask again in its own chat.")),
        Help(title: say("What’s going on?"), text: say("Tasks shows the work. Hall is where your AIs chat.")),
        Help(title: say("All done?"), text: say("Finished things rest in Bin. The little book there turns them into your Book.")),
        Help(title: say("Want it your way?"), text: say("Ask on Home, like “Call me Captain”. Your wishes live in Custom.")),
        Help(title: say("Your language?"), text: say("Just write in it. Your AIs answer in it, too. The small globe changes Soba’s own words.")),
        Help(title: say("A box says “Allow”?"), text: say("That’s your AI’s own app. Read it first. Okay for you? Tap it. Not sure? Don’t tap yet. Ask first.")),
    ] }
}

struct RoomPage: View {
    @Environment(Store.self) private var store
    var room: MorePage.Room

    var body: some View {
        Page(title: nil) {
            Text(room.title).font(.largeTitle.bold()).padding(.horizontal, 4).accessibilityAddTraits(.isHeader)
            if let d = store.data {
                switch room {
                case .bros:
                    Rows(list: d.bros, inset: 72) { b in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(b.name).font(.headline)
                            Linked(b.now.filled ? b.now : say("Free right now")).foregroundStyle(b.now.filled ? Theme.goldInk : Theme.soft)
                            if b.role.filled { Fold(text: b.role, size: .subheadline).padding(.top, 4) }
                        }.besides(56) { Face(color: store.color(b.name), size: 42, resting: !b.now.filled) }.padding(16)
                    }
                    if store.isDemo { Quiet(say("They’re only made up here. Soba works with the real ones, but it isn’t made by OpenAI, Anthropic or Google.")) }
                case .book:
                    BookList(all: d)
                case .bin:
                    BinList(all: d.bin)
                case .custom:
                    if d.custom.isEmpty {
                        VStack(spacing: 10) {
                            MoodBowl().frame(width: 150)
                            Text("Plain noodles so far!").font(.title2.bold())
                            Text("Want Soba your way? Just ask on Home, like “Call me Captain” or “Short answers, please”.").foregroundStyle(Theme.soft).multilineTextAlignment(.center)
                        }.frame(maxWidth: .infinity).padding(.vertical, 36)
                    } else {
                        // Only the wish, no time. Each one is a card of its own, with a small topping, in the same order as in the sheet.
                        ForEach(d.custom) { w in
                            Linked(w.text, size: .headline, weight: .semibold).frame(minHeight: 44).besides(58) { Topping(row: w.row) }
                                .padding(16).background(Theme.card, in: .rect(cornerRadius: 22))
                        }
                        Quiet(say("Your team does it your way. Want to change something? Just ask on Home."))
                    }
                case .guide:
                    Rows(list: Help.all) { h in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(h.title).font(.headline)
                            Text(h.text)
                        }.frame(maxWidth: .infinity, alignment: .leading).padding(16).accessibilityElement(children: .combine)
                    }
                    Link("More questions?", destination: URL(string: "https://github.com/fernsugi/soba/blob/main/docs/faq.md")!)
                        .fontWeight(.semibold).foregroundStyle(Theme.word).frame(maxWidth: .infinity, minHeight: 44)
                }
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { if room == .bin || room == .book, let d = store.data, !d.bin.isEmpty { MakeBook(waiting: d.bookOnItsWay) } }
    }
}

/// Your little library: chapters, and short pages inside. You read, the bros write.
private struct BookList: View {
    var all: Snapshot
    @State private var find = ""
    var body: some View {
        let list = all.chapters(find)
        if all.book.isEmpty {
            VStack(spacing: 10) {
                MoodBowl().frame(width: 150)
                Text("No pages yet!").font(.title2.bold())
                Text(all.bookOnItsWay ? "Your AIs are writing it. Look again a bit later." : "Your AIs keep the good parts here, short and tidy.")
                    .foregroundStyle(Theme.soft).multilineTextAlignment(.center)
                if !all.bin.isEmpty, !all.bookOnItsWay {
                    Text("Want one now? Tap the little book at the top.").foregroundStyle(Theme.soft).multilineTextAlignment(.center)
                }
            }.frame(maxWidth: .infinity).padding(.vertical, 36)
        } else {
            if all.book.count > 6 { SearchBox(find: $find) }
            if list.isEmpty { Quiet(say("Nothing in your Book matches that.")) }
            ForEach(list) { c in
                Text(c.name).font(.headline).foregroundStyle(Theme.soft).padding(.horizontal, 4).padding(.top, 10).accessibilityAddTraits(.isHeader)
                Rows(list: c.pages) { p in
                    NavigationLink(value: p) {
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(Looks.bare(p.title)).fontWeight(.semibold)
                                if p.hint.filled { Text(p.hint).font(.subheadline).foregroundStyle(Theme.soft).lineLimit(1) }
                            }.multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                            Image(systemName: "chevron.forward").font(.footnote.bold()).foregroundStyle(Theme.soft.opacity(0.6))
                        }.padding(.horizontal, 16).padding(.vertical, 12).frame(minHeight: 62)
                    }.buttonStyle(RowPress())
                }
            }
        }
    }
}

struct LeafPage: View {
    @Environment(Store.self) private var store
    var page: Leaf
    var body: some View {
        // The same page with its newest words, if a bro just made it better.
        let p = store.data?.book.first { $0.title == page.title && $0.chapter == page.chapter } ?? page
        Page(title: nil) {
            VStack(alignment: .leading, spacing: 20) {
                VStack(alignment: .leading, spacing: 12) {
                    Tag(text: p.chapter)
                    Linked(p.title, size: .title2, weight: .bold).accessibilityAddTraits(.isHeader)
                    if p.from.filled { Text(p.from).font(.footnote).foregroundStyle(Theme.soft) }
                }
                if p.text.filled { Part(nil, p.text) }
            }.padding(.horizontal, 4)
        }
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// At the top of Bin, and of your Book. Small and out of the way, so nobody taps it by accident. It asks the bros: the app never empties Bin by itself.
private struct MakeBook: View {
    @Environment(Store.self) private var store
    var waiting: Bool
    @State private var sure = false
    /// The book with a plus is new in iOS 26. Older iPhones get a plain one.
    private static let icon = UIImage(systemName: "book.badge.plus") == nil ? "text.book.closed" : "book.badge.plus"
    var body: some View {
        Button(waiting ? "Your Book is on its way" : "Make my Book", systemImage: Self.icon) { sure = true }
            .alert(waiting ? "Your Book is on its way 📖" : "Make your Book? 📖", isPresented: $sure) {
                if waiting { Button("OK") {} } else {
                    Button("Not now", role: .cancel) {}
                    Button("Make my Book") {
                        Task { await store.save(say("Your request: \(Soba.bookWish)"), done: say("Sent to the team 📖"), show: { $0.ask(Soba.bookWish) }) { try await $0.ask(Soba.bookWish); store.watch(Soba.bookWish) } }
                    }
                }
            } message: {
                Text(waiting ? "Your AIs are writing it. Look again a bit later." : "Your AIs write the good parts of Hall and Bin in your Book. Then the old rows move to the Freezer, a hidden tab in your sheet. Nothing gets deleted.")
            }
    }
}

/// Everything that's finished, newest first. Only titles here: tap one to read it all.
private struct BinList: View {
    @Environment(Store.self) private var store
    var all: [Binned]
    @State private var find = ""
    @State private var shown = 40
    /// Nil shows everything.
    @State private var kind: Binned.Kind?
    var body: some View {
        let q = find.trimmed
        let kinds = Binned.Kind.allCases.filter { k in all.contains { $0.kind == k } }
        let list = Array(all.filter { (kind == nil || $0.kind == kind) && (q.isEmpty || $0.has(q)) }.reversed())
        let today = String(Soba.stamp(Date()).prefix(10))
        if all.isEmpty { Quiet(say("Bin is empty.")) } else { SearchBox(find: $find).onChange(of: find) { shown = 40 } }
        if kinds.count > 1 {
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    chip(say("All"), nil)
                    ForEach(kinds, id: \.self) { chip($0.title, $0) }
                }.padding(.horizontal, 16)
            }.scrollIndicators(.hidden).padding(.horizontal, -16).padding(.vertical, -4)
        }
        if list.isEmpty, !all.isEmpty { Quiet(say("Nothing in Bin matches that.")) }
        Rows(list: Array(list.prefix(shown)), inset: 70, lazy: true) { b in
            NavigationLink(value: b) {
                RowLook(symbol: b.symbol, title: b.item?.tab == .draft ? b.title : Looks.bare(b.title), state: [b.label, Soba.short(b.when, today: today)].filter(\.filled).joined(separator: " · "),
                        more: q.isEmpty || b.title.has(q) ? nil : Marks.bare(b.words).around(q) ?? b.words.around(q))
            }.buttonStyle(RowPress())
        }
        let older = store.data?.older.contains("Bin") == true
        if list.count > shown || older {
            Button("Show older") { shown += 40; if older, list.count < shown { Task { await store.older("Bin") } } }.buttonStyle(SobaButton())
        }
    }
    private func chip(_ name: String, _ k: Binned.Kind?) -> some View {
        Button { kind = k; shown = 40 } label: {
            Text(name).font(.subheadline.weight(.semibold)).foregroundStyle(kind == k ? .white : Theme.word)
                .padding(.horizontal, 14).padding(.vertical, 8).background(kind == k ? Theme.fill : Theme.card, in: .capsule)
                .frame(minHeight: 44).contentShape(.rect)
        }.buttonStyle(.plain).accessibilityAddTraits(kind == k ? .isSelected : [])
    }
}

/// One finished item, to read again. Nothing here can be changed, but you can delete it.
struct BinnedPage: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    var old: Binned
    @State var sure = false // Only on this branch, for the pictures.
    var body: some View {
        let by = old.item?.signed(store.names)
        Page(title: nil) {
            VStack(alignment: .leading, spacing: 20) {
                VStack(alignment: .leading, spacing: 12) {
                    if old.label.filled { Tag(text: old.label) }
                    if old.item?.tab == .out {
                        YouBox { Asked(text: old.title) }
                    } else {
                        if let it = old.item, it.tab != .task { NameTag(name: by?.name) }
                        Linked(by?.name != nil && old.item?.tab == .inbox ? by!.cells[0].trimmed : old.title, pick: true, exact: old.item?.tab == .draft, size: old.title.count > 90 ? .title3 : .title2, weight: .bold)
                    }
                    Text(Soba.short(old.when, today: String(Soba.stamp(Date()).prefix(10)))).font(.footnote).foregroundStyle(Theme.soft)
                }
                if let it = old.item {
                    let c = by?.cells ?? it.cells
                    switch it.tab {
                    case .inbox: Part(say("Why"), c[1]); Part(say("How"), c[2])
                    case .out: Voices(text: c[1])
                    case .draft: Part(say("Where"), c[0], exact: true); Part(say("Words"), c[2], exact: true); Part(say("Why"), c[3])
                    case .task: Part(say("Status"), Soba.shown(c[2])); Part(say("Priority"), Soba.shown(c[1])); Part(say("Until"), c[3])
                        if c[4].filled { VStack(alignment: .leading, spacing: 8) { NameTag(name: by?.name); Linked(c[4], pick: true) } }
                    }
                    if it.tab != .task, it.said.filled { YouBox { Linked(it.said, pick: true) } }
                } else {
                    Part(nil, old.text.replacingOccurrences(of: " | ", with: "\n\n"))
                }
            }.padding(.horizontal, 4)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            Button("Delete", systemImage: "trash") { sure = true }
                // The one thing in Soba that can't come back. So it asks once, and there's no Undo after it.
                .alert("Delete this from Bin for good?", isPresented: $sure) {
                    Button("Keep it", role: .cancel) {}
                    Button("Delete", role: .destructive) { dismiss(); Task { await store.wipe(old) } }
                } message: {
                    if old.text.contains("https://drive.google.com/") { Text("Photos and files stay in your Drive.") }
                }
        }
    }
}
extension Binned {
    var label: String {
        switch item?.tab {
        case .inbox: say("Question")
        case .out: say("Request")
        case .draft: say("Draft")
        case .task: say("Task")
        case nil: text.hasPrefix("Custom |") ? say("Wish") : ""
        }
    }
    var symbol: String {
        switch item?.tab {
        case .inbox: "questionmark"
        case .out: "text.bubble.fill"
        case .draft: "envelope.fill"
        case .task: "checkmark"
        case nil: "archivebox.fill"
        }
    }
}

extension Store {
    func color(_ name: String) -> Color {
        guard let i = data?.bros.firstIndex(where: { $0.name == name }) else { return Theme.faces[4] } // Not a helper, so it's a person.
        return Theme.faces[i % Theme.faces.count]
    }
}
extension String {
    /// "2026-12-27 00:26 JST" without the "JST". Works for "UTC" and "GMT+1" too.
    var withoutZone: String { replacingOccurrences(of: #"(?<=\d) (?:(?:UTC|GMT)(?:[+-]\d{1,2}(?::\d\d)?)?|[A-Z]{2,5})$"#, with: "", options: .regularExpression).trimmed }
}
extension Message {
    /// “Mochi, Tofu, Everyone” is for everyone, too. Then the names say nothing new.
    var forAll: Bool { to.split(whereSeparator: { ",，、\n".contains($0) }).contains { String($0).trimmed == "Everyone" } }
    func time(today: String) -> String { Soba.short(when, today: today) }
}
extension Soba {
    /// "2026-12-27 00:26 JST" becomes "00:26" today, or "Dec 26, 21:10" before that.
    static func short(_ when: String, today: String) -> String {
        let t = when.withoutZone
        if t.hasPrefix(today) { return String(t.dropFirst(today.count)).trimmed }
        // One line with twelve short names, so a new language is quick to add.
        let months = say("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec").split(separator: " ").map(String.init)
        guard let m = t.wholeMatch(of: /(\d{4})-(\d\d)-(\d\d)(?: (.+))?/), let month = Int(m.2), let day = Int(m.3), (1...12).contains(month), months.count == 12 else { return t }
        let name = months[month - 1], date = m.1 == today.prefix(4) ? say("\(name) \(day)") : say("\(name) \(day) \(String(m.1))")
        // “Dec 28, 21:10”, but “12월 28일 21:10”.
        let gap = ["ko", "ja"].contains(Language.shared.code) ? " " : ", "
        return date + (m.4.map { gap + $0 } ?? "")
    }
}

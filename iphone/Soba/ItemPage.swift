import SwiftUI

extension Item {
    var symbol: String {
        switch tab {
        case .inbox: "questionmark"
        case .draft: "envelope.fill"
        case .out: needsYou ? "text.bubble.fill" : "clock.fill" // Never a check mark: with the team means it isn't done yet.
        case .task: done ? "checkmark" : "checklist"
        }
    }
    var done: Bool { tab == .task && cells[2] == "Done" }
    var state: String {
        switch tab {
        case .inbox: needsYou ? say("A question for you") : say("You replied")
        case .draft: needsYou ? say("A draft to check") : sending ? say("You said send") : said.filled ? say("You asked for changes") : say("Being written")
        case .out: said.filled ? say("You replied") : stillGoing ? say("The team is on it") : answered ? say("Your answer is here") : say("Waiting for the team")
        case .task: cells[2].filled ? Soba.shown(cells[2]) : say("No status")
        }
    }
    var title: String {
        let t = tab == .draft ? (cells[1].filled ? say("To \(cells[1])") : cells[2]) : cells[0]
        guard t.filled else { return say("(no words yet)") }
        return (tab == .out ? t.withoutLinks : t).trimmed // Your own files are on small cards, on the page of this one.
    }
    /// The title on one row. Who gets your draft is shown just as it stands there.
    @MainActor var named: String { tab == .draft ? title : Looks.bare(title) }
    /// What the card on Home shows under the title.
    var cardWords: String {
        (tab == .inbox ? [cells[1], how] : tab == .out ? [how] : [cells[2]]).filter(\.filled).joined(separator: "\n\n")
    }
    /// The card can't show everything you'd say yes to, so you read the page first. A draft counts where it goes and every name too.
    var readFirst: Bool {
        func long(_ s: String) -> Bool { s.short(110, lines: 3) != nil }
        if cardWords.short(240, lines: 7) != nil { return true }
        return tab == .inbox ? long(title) : tab == .draft ? !cells[0].filled || !cells[1].filled || long(cells[0]) || long(title) : false
    }
}

extension Store {
    var names: [String] { data?.bros.map(\.name) ?? [] }
    /// Who a row's title is from: your own request, or a bro's question. A draft says “To …”, and anyone can add a task, so those say nothing.
    func from(_ item: Item) -> String? { item.tab == .out ? say("You") : item.tab == .inbox ? item.signed(names).name ?? say("Your team") : nil }
}

struct ItemRoute: Hashable { var item: Item; var typing = false }

/// Everything you can do with an item, in one place for the card and the page.
extension Store {
    /// A second tap in the same moment changes nothing. So it never ends the Undo time of the first one.
    private func fresh(_ item: Item) -> Bool { data?[item.tab].contains(item) == true }
    func finish(_ item: Item) {
        guard fresh(item) else { return }
        soon(item.tab == .out && item.needsYou ? say("Done! Moving to Bin…") : say("Moving to Bin…"), show: { $0.remove(item) }) { try await $0.moveToBin(item); self.settled(item) }
    }
    func sendDraft(_ item: Item) {
        guard item.canSend else { return show(Soba.noName, for: 5) }
        guard fresh(item) else { return }
        let who = item.cells[1].trimmed
        soon(say("Telling the team to send it to \(who.short(60, lines: 1) ?? who + "…")"), done: say("Your team knows 📨"), show: { $0.said(item, "send") }) { try await $0.reply(item, "send"); self.watch("send", to: item); self.settled(item) }
    }
    /// One tap, with time to undo.
    func quick(_ item: Item, _ words: String) {
        guard fresh(item) else { return }
        soon(say("You said “\(words)”"), show: { $0.said(item, words) }) { try await $0.reply(item, words); self.watch(words, to: item); self.settled(item) }
    }
    func answer(_ item: Item, _ words: String, _ files: [Attached] = []) async -> Bool {
        // Typing “send” is the same as the button: the same checks, and the same time to undo.
        if item.tab == .draft, Soba.saysSend(words) { sendDraft(item); return item.canSend && self.toast?.undo == true }
        let changing = item.said.filled
        return await save(say("Reply: \(words)"), done: changing ? say("Reply changed 💛") : item.tab == .draft ? say("Changes requested ✍️") : say("Reply saved 💛"), files: files,
                          show: { $0.said(item, words.trimmed) }) { try await $0.reply(item, words); self.watch(words, to: item) }
    }
}
extension Snapshot {
    mutating func said(_ item: Item, _ words: String) { change(item) { $0.cells[$0.cells.count - 1] = words } }
}

/// One-tap replies. They wait a moment first, so a double tap never answers the next question.
struct QuickReplies: View {
    @Environment(Store.self) private var store
    var item: Item
    var after: () -> Void = {}
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) { buttons(oneLine: true) }
            VStack(spacing: 10) { buttons(oneLine: false) }
        }
    }
    /// Below each other, long words may wrap. So very large text never pushes the card off the screen.
    private func buttons(oneLine: Bool) -> some View {
        ForEach(item.quick, id: \.self) { words in
            Button { store.quick(item, words); after() } label: { Text(words).lineLimit(oneLine ? 1 : nil).fixedSize(horizontal: oneLine, vertical: true) }.buttonStyle(SobaButton(gold: true))
        }
    }
}

/// New words need a moment. A tap in the first half second doesn't count, so a double tap never hits “Send it” by accident.
struct Calm: ViewModifier {
    var text: String
    @State private var read: String?
    func body(content: Content) -> some View {
        content.allowsHitTesting(read == text).task(id: text) {
            try? await Task.sleep(for: .milliseconds(600))
            if !Task.isCancelled { read = text }
        }
    }
}

/// The one thing to look at now. You can only answer here when you can see all of it.
struct FocusCard: View {
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    var item: Item

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            NavigationLink(value: ItemRoute(item: item)) {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        StateTag(item: item)
                        Spacer(minLength: 8)
                        Image(systemName: "chevron.forward").font(.footnote.bold()).foregroundStyle(Theme.soft.opacity(0.6)).accessibilityHidden(true)
                    }
                    let by = item.signed(store.names)
                    if item.tab == .out {
                        YouBox { start(item.title, 110, 3, size: .title3, .bold).multilineTextAlignment(.leading) }
                    } else {
                        NameTag(name: by.name)
                        start(item.title, 110, 3, size: .title2, .bold).multilineTextAlignment(.leading)
                    }
                    if item.tab == .draft, item.cells[0].filled {
                        start(item.cells[0], 110, 3, size: .subheadline, .semibold).foregroundStyle(Theme.soft).multilineTextAlignment(.leading)
                    }
                    if item.tab == .out {
                        // Too long for the card? Then the first bro's words, and the page has them all.
                        let voices = item.how.voices(store.names)
                        ForEach(Array((item.readFirst ? Array(voices.prefix(1)) : voices).enumerated()), id: \.offset) { _, v in NameTag(name: v.name); words(v.text) }
                    } else {
                        words((item.tab == .inbox ? [by.cells[1], by.name == nil ? item.how : by.cells[2]] : [by.cells[2]]).filter(\.filled).joined(separator: "\n\n"))
                    }
                }.frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
            }.buttonStyle(.plain).accessibilityHint("Opens it")
            if item.readFirst {
                NavigationLink(value: ItemRoute(item: item)) { Text("Read all") }.buttonStyle(SobaButton(gold: true))
            } else {
                if let app = item.app {
                    Button { openURL(app.link) } label: { Label("Open \(app.rawValue)", systemImage: "arrow.up.forward.app") }.buttonStyle(SobaButton())
                }
                switch item.tab {
                case .inbox: if !item.quick.isEmpty { QuickReplies(item: item) }
                case .out: if item.quick.isEmpty { Button("All done") { store.finish(item) }.buttonStyle(SobaButton(gold: true)) } else { QuickReplies(item: item) }
                default: if item.canSend { Button("Send it") { store.sendDraft(item) }.buttonStyle(SobaButton(gold: true)).accessibilityHint(Store.undoFirst); Under(text: Store.undoFirst).accessibilityHidden(true) } else { Quiet(Soba.noName) }
                }
                if item.tab == .inbox, item.quick.isEmpty {
                    NavigationLink(value: ItemRoute(item: item, typing: true)) { Text("Write a reply") }.buttonStyle(SobaButton(gold: true))
                } else {
                    NavigationLink(value: ItemRoute(item: item, typing: true)) {
                    Label(item.tab == .draft ? "Ask for a change" : "Write a reply", systemImage: "pencil").font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect)
                }.foregroundStyle(Theme.word).padding(.vertical, -6)
                }
            }
        }
        .padding(20)
        .background(Theme.card, in: .rect(cornerRadius: 28))
        .modifier(Calm(text: item.version))
    }
    /// The first part, the way it's meant. The whole card is one button, so a link in here is only words.
    private func start(_ text: String, _ most: Int, _ lines: Int, size: Font.TextStyle = .body, _ weight: Font.Weight = .regular) -> some View {
        let short = text.short(most, lines: lines)
        return Looks.text(short ?? text.trimmed, .init(cut: short != nil, exact: item.tab == .draft, size: size, weight: weight, flat: true)).fontDesign(nil)
    }
    @ViewBuilder private func words(_ text: String) -> some View {
        if text.filled { start(text, 240, 7).lineSpacing(3).foregroundStyle(Color.primary.opacity(0.85)).multilineTextAlignment(.leading) }
    }
}

struct StateTag: View {
    var item: Item
    var body: some View {
        Tag(text: item.state, gold: item.needsYou)
    }
}
struct Tag: View {
    var text: String
    var gold = false
    var body: some View {
        Text(text).font(.subheadline.weight(.semibold)).foregroundStyle(gold ? Theme.goldInk : Theme.word)
            .padding(.horizontal, 12).padding(.vertical, 6).background(gold ? Theme.goldPale : Theme.tint, in: .capsule)
    }
}
/// One part of an item, with its small name above.
struct Part: View {
    var label: String?, text: String
    /// Part of a message you send.
    var exact: Bool
    init(_ label: String?, _ text: String, exact: Bool = false) { self.label = label; self.text = text; self.exact = exact }
    var body: some View {
        if text.filled {
            VStack(alignment: .leading, spacing: 4) {
                if let label { Text(label).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.soft) }
                Linked(text, pick: true, exact: exact)
            }
        }
    }
}

/// One short row. Tap it to see everything.
struct ItemRow: View {
    @Environment(Store.self) private var store
    var item: Item
    var body: some View {
        NavigationLink(value: ItemRoute(item: item)) {
            RowLook(symbol: item.symbol, title: item.named, state: store.state(item), from: store.from(item), look: item.needsYou ? .gold : item.done ? .done : .calm)
        }.buttonStyle(RowPress())
    }
}

/// A round picture, a title and one small line.
struct RowLook: View {
    enum Look { case calm, gold, done }
    var symbol: String, title: String, state: String
    /// Who wrote the title, like “You: …” in every chat app.
    var from: String?
    var look = Look.calm
    /// The words a search found inside.
    var more: String?
    @Environment(\.dynamicTypeSize) private var size
    var body: some View {
        let lines = size.isAccessibilitySize ? 5 : 2 // Very big letters need more lines for the same words.
        return HStack(spacing: 14) {
            Image(systemName: symbol).font(.callout.bold()).dynamicTypeSize(...DynamicTypeSize.xLarge)
                .foregroundStyle(look == .gold ? Theme.onGold : look == .done ? .white : Theme.word)
                .frame(width: 40, height: 40).background(look == .gold ? Theme.gold : look == .done ? Theme.fill : Theme.tint, in: .circle).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                (Text(from.map { $0 + ": " } ?? "").foregroundStyle(from == say("You") ? Theme.word : Theme.soft) + Text(verbatim: title)).fontWeight(.semibold).foregroundStyle(look == .done ? Theme.soft : Color.primary).lineLimit(lines).multilineTextAlignment(.leading)
                if let more { Text(more).font(.subheadline).foregroundStyle(Color.primary).lineLimit(lines).multilineTextAlignment(.leading) }
                Text(state).font(.subheadline).foregroundStyle(look == .gold ? Theme.goldInk : Theme.soft).lineLimit(lines).multilineTextAlignment(.leading)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.forward").font(.footnote.bold()).foregroundStyle(Theme.soft.opacity(0.6)).accessibilityHidden(true)
        }
        .padding(.horizontal, 16).padding(.vertical, 14).frame(minHeight: 72)
    }
}

/// An answer, one part for each bro who wrote in it.
struct Voices: View {
    @Environment(Store.self) private var store
    var text: String
    var body: some View {
        ForEach(Array(text.voices(store.names).enumerated()), id: \.offset) { _, v in
            VStack(alignment: .leading, spacing: 8) { NameTag(name: v.name); Linked(v.text, pick: true) }
        }
    }
}
/// Your request in its green box. A short one is big, a long one reads like a normal text.
struct Asked: View {
    var text: String
    var body: some View {
        if text.count > 90 { LongRead(text: text) } else { Linked(text, pick: true, size: .title3, weight: .bold) }
    }
}

/// A very long text starts small: the first lines, then “Show more”. You can still select its words.
struct LongRead: View {
    var text: String
    @State private var open = false
    var body: some View {
        let short = text.count > 600 ? text.short(320, lines: 6) : nil
        VStack(alignment: .leading, spacing: 2) {
            Linked(open ? text : short ?? text, pick: true, cut: !open && short != nil)
            if short != nil {
                Button(open ? "Show less" : "Show more") { open.toggle() }
                    .font(.subheadline.weight(.semibold)).foregroundStyle(Theme.word).frame(minHeight: 44).contentShape(.rect)
            }
        }
    }
}

/// Everything about one item, with the typing bar at the bottom.
struct ItemPage: View {
    private enum Edit { case request, reply }
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    /// The last version we saw. It stays on screen even if a bro tidies the item away while you read.
    @State private var item: Item
    @State private var edit: Edit?
    private let typing: Bool
    /// Do you see this page right now?
    private final class Screen { var on = false }
    @State private var screen = Screen()

    init(item: Item, typing: Bool = false) { _item = State(initialValue: item); self.typing = typing }
    private var live: Item? { store.data?[item.tab].first { $0.id == item.id } }

    var body: some View {
        let by = item.signed(store.names), c = by.cells
        Page(title: nil) {
            VStack(alignment: .leading, spacing: 20) {
                switch item.tab {
                case .inbox:
                    top(by.name == nil ? item.title : c[0].trimmed, by: by.name)
                    Part(say("Why"), c[1])
                    Part(say("How"), by.name == nil && live != nil ? item.how : c[2])
                case .out:
                    VStack(alignment: .leading, spacing: 12) {
                        StateTag(item: item)
                        YouBox {
                            Mine(text: item.cells[0].filled ? item.cells[0].trimmed : item.title, big: true)
                            if !item.answered, live != nil, edit == nil { small(say("Edit"), "pencil") { edit = .request } }
                        }
                    }
                    Voices(text: live != nil ? item.how : c[1])
                case .draft:
                    top(item.title, by: by.name)
                    Part(say("Where"), c[0], exact: true)
                    if c[2].filled {
                        Linked(c[2], pick: true, exact: true).frame(maxWidth: .infinity, alignment: .leading).padding(18).background(Theme.card, in: .rect(cornerRadius: 20))
                    }
                    Part(say("Why"), c[3])
                case .task:
                    top(item.title)
                    if live != nil { choices }
                    Part(say("Until"), c[3])
                    if c[4].filled { VStack(alignment: .leading, spacing: 8) { NameTag(name: by.name); LongRead(text: c[4]) } }
                }
                if item.tab != .task, item.said.filled { reply }
                if live != nil { Group { buttons }.modifier(Calm(text: item.version)) }
            }.padding(.horizontal, 4)
        } bar: { bar }
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { screen.on = true }.onDisappear { screen.on = false }
        .toolbar {
            if live != nil {
                Menu { Button("Move to Bin", systemImage: "archivebox") { bin() } } label: { Label("More", systemImage: "ellipsis") }
            }
        }
        .onChange(of: live) { _, now in
            if let now { item = now }
            if edit == .request, item.answered { edit = nil } // Too late to change it: the answer is here.
        }
    }

    private func top(_ title: String, by name: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            if item.tab != .task || live == nil { StateTag(item: item) } // An open task shows its status just below.
            if item.tab != .task { NameTag(name: name) }
            Linked(title, pick: true, exact: item.tab == .draft, size: title.count > 90 ? .title3 : .title2, weight: .bold)
        }
    }
    private func small(_ label: String, _ symbol: String, _ go: @escaping () -> Void) -> some View {
        Button(action: go) { Label(label, systemImage: symbol).font(.subheadline.weight(.semibold)).frame(minHeight: 44).contentShape(.rect) }
            .foregroundStyle(Theme.word)
    }

    private var reply: some View {
        YouBox {
            Mine(text: item.said)
            if live != nil, !item.sending { small(say("Edit"), "pencil") { edit = .reply }.disabled(edit != nil) }
        }
    }

    @ViewBuilder private var buttons: some View {
        if let app = item.app {
            Button { openURL(app.link) } label: { Label("Open \(app.rawValue)", systemImage: "arrow.up.forward.app") }.buttonStyle(SobaButton())
        }
        if !item.quick.isEmpty { QuickReplies(item: item) { dismiss() } }
        // The answer asks you something? Then its answers are the buttons. “Move to Bin” stays in the menu.
        if item.tab == .out, item.needsYou, item.quick.isEmpty {
            Button("All done") { bin() }.buttonStyle(SobaButton(gold: true))
        }
        if item.tab == .draft, item.needsYou {
            Button("Send it") { store.sendDraft(item); dismiss() }.buttonStyle(SobaButton(gold: true)).disabled(!item.canSend).accessibilityHint(item.canSend ? Store.undoFirst : "")
            if item.canSend { Under(text: Store.undoFirst).accessibilityHidden(true) } else { Quiet(Soba.noName) }
        }
        if item.tab == .task, item.cells[2] == "Done" {
            Button("Move to Bin") { bin() }.buttonStyle(SobaButton())
        }
        // Quiet for more than a day? Then the chat of your AI is maybe closed. A draft gets no button here, because it isn't sent yet.
        if let n = store.quietDays(item) {
            Quiet(say("Nothing has happened here for \(Store.days(n)). Is your AI’s chat still open?"))
            if item.tab != .draft { small(say("Move to Bin"), "archivebox") { bin() } }
        }
    }
    /// The page closes at once. Undo waits on the page before.
    private func bin() { store.finish(item); dismiss() }

    private var choices: some View {
        VStack(spacing: 0) {
            pick(say("Status"), item.cells[2], Soba.statuses, 2) { it, v in { try await $0.setTask(it, status: v) } }
            Divider().overlay(Theme.line).padding(.leading, 18)
            pick(say("Priority"), item.cells[1], Soba.priorities + [""], 1) { it, v in { try await $0.setTask(it, priority: v) } }
        }.background(Theme.card, in: .rect(cornerRadius: 20))
    }
    private func shown(_ v: String) -> String { v.filled ? Soba.shown(v) : say("Not set") }
    private func pick(_ label: String, _ now: String, _ list: [String], _ row: Int, _ work: @escaping (Item, String) -> (Soba) async throws -> Void) -> some View {
        Menu {
            ForEach(Soba.choices(list, now), id: \.self) { v in
                Button { if v != now { let it = item; Task { await store.save("\(label): \(shown(v))", show: { $0.change(it) { $0.cells[row] = v } }, work(it, v)) } } } label: {
                    if v == now { Label(shown(v), systemImage: "checkmark") } else { Text(shown(v)) }
                }
            }
        } label: {
            let value = HStack {
                Text(shown(now)).fontWeight(.semibold)
                Image(systemName: "chevron.up.chevron.down").font(.footnote)
            }
            ViewThatFits(in: .horizontal) { // With very large letters the answer goes under its name, so no word breaks.
                HStack { Text(label).foregroundStyle(Color.primary); Spacer(); value }
                VStack(alignment: .leading, spacing: 2) { Text(label).foregroundStyle(Color.primary); value }
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 10)
            }.foregroundStyle(Theme.word).padding(.horizontal, 18).frame(minHeight: 54).contentShape(.rect)
        }
        .accessibilityLabel(Text(verbatim: "\(label): \(shown(now))"))
    }

    @ViewBuilder private var bar: some View {
        let it = item
        if live == nil {
            VStack(spacing: 6) {
                Text("This one was changed or moved to Bin.").foregroundStyle(Theme.soft)
                // What you were typing is still here, so you can copy it.
                if let mine = store.words[it.id], mine.filled { Text("Your words: “\(mine.trimmed)”").textSelection(.enabled) }
            }.font(.subheadline).frame(maxWidth: .infinity).padding(16).background(Theme.bg)
        } else if edit == .reply {
            TalkBar(key: "edit-reply-\(it.id)", hint: say("Your reply"), start: it.said, version: it.fullVersion, editing: say("Change your reply"), cancel: { edit = nil }) { words, files in
                edit = nil
                return await store.answer(it, words, files)
            }.id("edit-reply")
        } else if edit == .request {
            TalkBar(key: "edit-request-\(it.id)", hint: say("Your request"), start: it.cells[0], editing: say("Change your request"), cancel: { edit = nil }) { words, files in
                edit = nil
                item.cells[0] = words.trimmed // Same page, new words.
                let ok = await store.save(say("Your request: \(words)"), done: say("Request changed 📮"), files: files, show: { $0.change(it) { $0.cells[0] = words.trimmed } }) { try await $0.rewrite(it, words); store.watch(words, instead: it.cells[0]) }
                if !ok { item = it }
                return ok
            }.id("edit-request")
        } else if it.tab != .task, !it.said.filled, it.tab != .out || it.answered {
            TalkBar(key: it.id, hint: it.tab == .draft ? say("Ask for a change") : say("Your reply"), version: it.version, focus: typing) { words, files in
                if screen.on { dismiss() } // Back to what's next. The words come back here if saving fails. Did a photo take a while, and you went back already? Then the page you're on stays.
                return await store.answer(it, words, files)
            }.id("reply")
        }
    }
}

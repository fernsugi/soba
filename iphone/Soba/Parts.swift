import SwiftUI

/// One calm look: warm paper, white cards, one green. Gold always means "your turn".
enum Theme {
    static let home = Color(hex: 0x294D31)
    static let gold = Color(hex: 0xFFCA60), onGold = Color(hex: 0x3B2800)
    static let bg = pair(0xF6F4EE, 0x111513), card = pair(0xFFFFFF, 0x1C221F), line = pair(0xE8E4DA, 0x2E3632)
    static let soft = pair(0x656B64, 0xA6AFA9), word = pair(0x2C5F3B, 0x9BD6AC), fill = pair(0x2C5F3B, 0x35704A)
    static let bowl = pair(0x2F6B41, 0x35704A), rim = pair(0x214C2E, 0x28573A)
    static let tint = pair(0xE7EFE6, 0x26332B)
    static let goldPale = pair(0xFFF3CF, 0x382F18), goldInk = pair(0x6B4A00, 0xFFDC8F)
    /// Your own words, everywhere. Never gold: gold means “your turn”.
    static let you = pair(0xDDEBD6, 0x243A2B)
    static let faces: [Color] = [0x2C5F3B, 0x2B5597, 0xA1443B, 0x6E4A7E, 0x8A5D00, 0x22697A, 0x84506B].map { Color(hex: $0) }

    private static func pair(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(UIColor { UIColor(Color(hex: $0.userInterfaceStyle == .dark ? dark : light)) })
    }
}

// MARK: building blocks

/// Rows that belong together, in one white card.
struct Rows<Data: RandomAccessCollection, Row: View>: View where Data.Element: Identifiable {
    var list: Data
    var inset: CGFloat = 16
    /// Short lists are drawn at once, so their rows can slide.
    var lazy = false
    @ViewBuilder var row: (Data.Element) -> Row
    var body: some View {
        Group {
            if lazy { LazyVStack(spacing: 0) { rows } } else { VStack(spacing: 0) { rows } }
        }
        .background(Theme.card, in: .rect(cornerRadius: 22))
        .clipShape(.rect(cornerRadius: 22))
    }
    private var rows: some View {
        ForEach(list) { x in
            VStack(spacing: 0) {
                row(x)
                if x.id != list.last?.id { Divider().overlay(Theme.line).padding(.leading, inset) }
            }
        }
    }
}

struct Heading: View {
    var text: String
    init(_ t: String) { text = t }
    var body: some View {
        Text(text).font(.headline).foregroundStyle(Theme.soft).padding(.leading, 4).padding(.top, 10).accessibilityAddTraits(.isHeader)
    }
}

/// The one big button on a page.
struct SobaButton: ButtonStyle {
    var gold = false
    @Environment(\.isEnabled) private var on
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline).multilineTextAlignment(.center)
            .padding(.horizontal, 16).padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: 52)
            .foregroundStyle(gold ? Theme.onGold : Theme.word)
            .background(gold ? Theme.gold : Theme.tint, in: .rect(cornerRadius: 16))
            .opacity(on ? (configuration.isPressed ? 0.7 : 1) : 0.5)
            .contentShape(.rect)
    }
}
struct RowPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.background(configuration.isPressed ? Theme.tint : .clear).contentShape(.rect)
    }
}

/// A bro's little face. Only the bowl has pink cheeks, so the bowl stays the star.
struct Face: View {
    var color: Color
    var size: CGFloat = 36
    /// Happy closed eyes: this bro is free.
    var resting = false
    var body: some View {
        ZStack {
            if resting {
                Sketch { p in for x in [32.0, 68] { p.move(to: CGPoint(x: x - 7, y: 40)); p.addQuadCurve(to: CGPoint(x: x + 7, y: 40), control: CGPoint(x: x, y: 29)) } }.stroke(.white, style: .init(lineWidth: 5.5, lineCap: .round))
            } else {
                Sketch { p in for x in [32.0, 68] { p.addEllipse(in: CGRect(x: x - 6, y: 30, width: 12, height: 12)) } }.fill(.white)
            }
            Sketch { p in // The same smile as the bowl: a soft ✓.
                p.move(to: CGPoint(x: 38, y: 50))
                p.addQuadCurve(to: CGPoint(x: 47.5, y: 60), control: CGPoint(x: 42, y: 59))
                p.addQuadCurve(to: CGPoint(x: 64, y: 47), control: CGPoint(x: 54.5, y: 60))
            }.stroke(.white, style: .init(lineWidth: 6, lineCap: .round, lineJoin: .round))
        }
        .aspectRatio(100 / 84, contentMode: .fit).frame(width: size, height: size).background(color, in: .circle).accessibilityHidden(true)
    }
}

/// Who wrote the words below: a bro's face and name. No name in the sheet? Then it says “Your team”, never a guess.
struct NameTag: View {
    @Environment(Store.self) private var store
    var name: String?
    var body: some View {
        HStack(spacing: 8) {
            Face(color: name.map(store.color) ?? Theme.soft, size: 26)
            Text(name ?? say("Your team")).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.soft)
        }.accessibilityElement(children: .combine)
    }
}
/// Your own words sit in a soft green box that says “You”.
struct YouBox<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("You").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.word)
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.vertical, 13)
        .background(Theme.you, in: .rect(cornerRadius: 20))
    }
}

extension View {
    /// Puts a small picture to the left of long words. A plain HStack measures the words several times, and that made scrolling stutter.
    func besides<V: View>(_ space: CGFloat, @ViewBuilder _ picture: () -> V) -> some View {
        frame(maxWidth: .infinity, alignment: .leading).padding(.leading, space).overlay(alignment: .topLeading, content: picture)
    }
}

/// Looks through a list. New data waits while you type, like in every box.
struct SearchBox: View {
    @Environment(Store.self) private var store
    @Binding var find: String
    @FocusState private var on: Bool
    @State private var me = UUID()
    var body: some View {
        HStack {
            Image(systemName: "magnifyingglass").dynamicTypeSize(...DynamicTypeSize.accessibility1).foregroundStyle(Theme.soft).accessibilityHidden(true)
            TextField("Search", text: $find, prompt: Text("Search").foregroundStyle(Theme.soft)).autocorrectionDisabled().focused($on).submitLabel(.search)
            if !find.isEmpty { Button("Clear", systemImage: "xmark.circle.fill") { find = "" }.labelStyle(.iconOnly).foregroundStyle(Theme.soft).frame(minWidth: 44, minHeight: 44) }
        }
        .padding(.leading, 16).padding(.trailing, 4).frame(minHeight: 48).background(Theme.card, in: .capsule)
        .onChange(of: on) { store.typing(on, by: me) }
        .onDisappear { store.typing(false, by: me) }
    }
}

struct Quiet: View {
    var text: String
    init(_ t: String) { text = t }
    var body: some View { Text(text).foregroundStyle(Theme.soft).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4).padding(.vertical, 8) }
}

/// A small line right under a button. It says what happens before you tap.
struct Under: View {
    var text: String
    var body: some View { Text(text).font(.subheadline).foregroundStyle(Theme.soft).multilineTextAlignment(.center).frame(maxWidth: .infinity).padding(.top, -4) }
}
extension Store { static var undoFirst: String { say("5 seconds to undo, if you stay in Soba.") } }

/// Words from the sheet, the way they're meant: **bold**, lists, and web links you can tap.
struct Linked: View {
    private let text: AttributedString
    private let rows: [Looks.Line]
    private let links: [URL]
    private let pick: Bool
    /// Words you can select are slower to draw, so long lists leave `pick` off.
    init(_ s: String, pick: Bool = false, cut: Bool = false, exact: Bool = false, size: Font.TextStyle = .body, weight: Font.Weight = .regular) {
        let how = Looks.How(heads: pick, cut: cut, exact: exact, size: size, weight: weight)
        text = Looks.words(s, how); rows = Looks.lines(s, how); links = text.links; self.pick = pick
    }
    var body: some View {
        if rows.isEmpty {
            let t = Text(text).fontDesign(nil).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
            if !links.isEmpty { t.linkMenu(links, all: text) } else if pick { t.textSelection(.enabled) } else { t }
        } else { Lines(rows: rows).linkMenu(links, all: text, always: pick) } // In pieces, the phone's own way would copy only one of them.
    }
}
/// Words with a list or a quote in them. A long line goes on under its first word, and there is a little air between two points.
private struct Lines: View {
    var rows: [Looks.Line]
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                if row.quote {
                    Text(row.words).lineSpacing(3).padding(.leading, 13)
                        .overlay(alignment: .leading) { Capsule().fill(Theme.word.opacity(0.4)).frame(width: 3) }
                } else if let sign = row.sign {
                    HStack(alignment: .firstTextBaseline, spacing: 5) {
                        Text(row.wide).fixedSize().hidden().overlay(alignment: .leading) { Text(sign).fixedSize() } // The longest sign makes the room.
                        Text(row.words).lineSpacing(3)
                    }
                    .padding(.top, row.next ? 5 : 0)
                    .accessibilityElement(children: row.words.links.isEmpty ? .combine : .contain)
                } else {
                    Text(row.words).lineSpacing(3)
                }
            }
        }
        .fontDesign(nil).fixedSize(horizontal: false, vertical: true).contentShape(.rect)
    }
}
extension AttributedString {
    /// Every web link in here, each one once.
    var links: [URL] { runs.compactMap(\.link).reduce(into: []) { if !$0.contains($1) { $0.append($1) } } }
}
extension View {
    /// Hold your finger on words with a link: the phone's own way copies all the words, so here you get the link alone, too.
    /// `always`: the menu is there without a link, too, so all the words can be copied at once.
    func linkMenu(_ links: [URL], all: AttributedString, always: Bool = false) -> some View { modifier(LinkMenu(links: links, all: all, always: always)) }
}
private struct LinkMenu: ViewModifier {
    @Environment(\.openURL) private var openURL
    var links: [URL]
    var all: AttributedString
    var always: Bool
    func body(content: Content) -> some View {
        if links.isEmpty && !always { content } else {
            content.contextMenu {
                if links.count == 1 { buttons(links[0]) } else {
                    ForEach(links, id: \.self) { link in Menu(Self.name(link)) { buttons(link) } }
                }
                Button("Copy all the words", systemImage: "doc.on.doc") { UIPasteboard.general.string = String(all.characters) }
            } preview: { small }
        }
    }
    /// What lifts up under your finger. Without this the phone lifts all the words, and long ones cover the menu for a second.
    private var small: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(links.prefix(3), id: \.self) { link in Label(Self.name(link), systemImage: "link").lineLimit(1) }
            if links.isEmpty { Text(String(all.characters.prefix(120))).lineLimit(3) }
        }
        .font(.system(.body, design: .rounded, weight: .semibold)).foregroundStyle(Theme.word).padding(18).background(Theme.card)
    }
    @ViewBuilder private func buttons(_ link: URL) -> some View {
        Button("Open link", systemImage: "arrow.up.forward.app") { openURL(link) }
        Button("Copy link", systemImage: "link") { UIPasteboard.general.url = link }
    }
    /// Short enough for a menu: the place and the last part, like “github.com … 53”.
    static func name(_ link: URL) -> String {
        let last = link.lastPathComponent, place = link.host() ?? link.absoluteString
        return last.isEmpty || last == "/" ? place : "\(place) … \(last.suffix(24))"
    }
}
/// Every piece brings its own letters. So the view around it needs `.fontDesign(nil)`: else the round letters of the app win, and code and slanted words look like all the others.
/// Reads the Markdown once per text and remembers the result, so scrolling back costs nothing.
@MainActor enum Looks {
    struct How: Hashable {
        /// A short line that ends with “:” is a small heading, so a long plan is easier to look over.
        var heads = false
        /// The end is missing: what's still open ends there.
        var cut = false
        /// A message you send keeps every sign, so you see what the other person gets.
        var exact = false
        /// How big and how bold the plain words are. A title is bold already.
        var size = Font.TextStyle.body, weight = Font.Weight.regular
        /// No links: the card on Home is one big button.
        var flat = false
    }
    private struct Key: Hashable { var text: String, how: How }
    /// One row, ready to draw.
    struct Line {
        var sign: AttributedString?, wide = AttributedString()
        var next = false, quote = false
        var words: AttributedString
    }
    private static var known: [Key: AttributedString] = [:], drawn: [Key: [Line]] = [:], names: [String: String] = [:]

    static func text(_ s: String, _ how: How = How()) -> Text { Text(words(s, how)) }
    static func words(_ s: String, _ how: How = How()) -> AttributedString {
        let key = Key(text: s, how: how)
        if let a = known[key] { return a }
        if known.count > 400 { known = [:] }
        let all = paint(read(s, how), how)
        known[key] = all
        return all
    }
    /// Row by row, if there is a list or a quote. Empty: all of it is one piece of plain words.
    static func lines(_ s: String, _ how: How = How()) -> [Line] {
        let key = Key(text: s, how: how)
        if let l = drawn[key] { return l }
        if drawn.count > 400 { drawn = [:] }
        let rows = how.exact ? [] : Marks.rows(read(s, how))
        var lines: [Line] = []
        if !rows.allSatisfy(\.plain) {
            for row in rows {
                var wide = row.sign
                wide.words = row.wide
                let words = row.marks.isEmpty ? [Mark(words: " ")] : row.marks // An empty line stays as high as the others.
                lines.append(Line(sign: row.sign.words.isEmpty ? nil : paint([row.sign], how), wide: paint([wide], how), next: row.next, quote: row.quote, words: paint(words, how)))
            }
        }
        drawn[key] = lines
        return lines
    }
    private static func read(_ s: String, _ how: How) -> [Mark] { Marks.read(s, heads: how.heads, cut: how.cut, exact: how.exact) }
    private static func paint(_ marks: [Mark], _ how: How) -> AttributedString {
        var all = AttributedString()
        for m in marks {
            var a = AttributedString(m.words), look: InlinePresentationIntent = []
            if m.bold { look.insert(.stronglyEmphasized) }
            if m.slanted { look.insert(.emphasized) } // For VoiceOver and copying.
            if m.code { look.insert(.code); a.backgroundColor = Color.primary.opacity(0.08) }
            if !look.isEmpty { a.inlinePresentationIntent = look }
            if m.gone { a.strikethroughStyle = .single }
            if m.soft { a.foregroundColor = Theme.soft }
            let big = m.big && how.weight == .regular, size = big ? Font.TextStyle.title3 : how.size, weight = m.bold || big ? .bold : how.weight
            if m.code { a.font = .system(size, design: .monospaced, weight: weight) }
            else if m.slanted { a.font = .system(size, design: .default, weight: weight).italic() } // The round letters have no slanted ones.
            else { a.font = .system(size, design: .rounded, weight: weight) }
            if let url = m.url, !how.flat { a.link = url; a.underlineStyle = .single }
            all += a
        }
        return all
    }
    /// Only the words, for a title on one row.
    static func bare(_ s: String) -> String {
        if let b = names[s] { return b }
        if names.count > 400 { names = [:] }
        let b = Marks.bare(s)
        names[s] = b
        return b
    }
}

/// Long words start short, so a page stays easy to look over. Tap them to see the rest.
struct Fold: View {
    var text: String
    var size = Font.TextStyle.body
    @State private var open = false
    var body: some View {
        if let short = text.short(260, lines: 5) {
            let how = Looks.How(cut: !open, size: size), words = Looks.words(open ? text : short, how), rows = Looks.lines(open ? text : short, how)
            Group {
                // One text instead of a text and a button: that draws much faster in long lists.
                if rows.isEmpty { Text("\(Text(words))\(more(open ? "\nShow less" : "\nShow more"))").fontDesign(nil).lineSpacing(4).fixedSize(horizontal: false, vertical: true) } else {
                    VStack(alignment: .leading, spacing: 4) { Lines(rows: rows); more(open ? "Show less" : "Show more") }
                }
            }
            .linkMenu(words.links, all: Looks.words(text, .init(size: size))).contentShape(.rect).onTapGesture { open.toggle() }
            .accessibilityAction(named: open ? "Show less" : "Show more") { open.toggle() }
        } else {
            Linked(text, size: size)
        }
    }
    private func more(_ words: LocalizedStringKey) -> Text { Text(words).font(.system(.subheadline, design: .rounded, weight: .semibold)).foregroundStyle(Theme.word) }
}
extension String {
    /// The first part of a long text, or nil when it's short enough already.
    func short(_ size: Int, lines: Int) -> String? {
        var cut = startIndex, n = 0, count = 0
        while cut < endIndex, count < size, n < lines { if self[cut] == "\n" { n += 1 }; cut = index(after: cut); count += 1 }
        guard cut < endIndex, String(self[cut...]).trimmed.count > 40 else { return nil }
        let head = self[..<cut]
        let end = n < lines ? head.lastIndex(where: { $0 == " " || $0 == "\n" }) ?? cut : cut
        return String(self[..<end]).trimmed + "…"
    }
}

// MARK: the page around everything

/// Title and status keep their size, messages float, and the bar stays at the bottom. Nothing on the page moves by itself.
struct Page<Content: View, Bar: View>: View {
    @Environment(Store.self) private var store
    /// Pages you open from a row have no title: they use the phone's own back bar.
    var title: String?
    /// The page shows a big bowl itself, and one bowl is enough.
    var bigBowl = false
    /// While you type, a tap outside the box only closes the keyboard, and a swipe closes it and scrolls. Your words stay. Not for pages with a box inside the page.
    var tapAway = false
    @State private var box = BoxOpen()
    @ViewBuilder var content: Content
    @ViewBuilder var bar: Bar
    /// Only the page you see shows messages, so an old one never comes back with it.
    @State private var front = false

    init(title: String?, bigBowl: Bool = false, tapAway: Bool = false, @ViewBuilder content: () -> Content, @ViewBuilder bar: () -> Bar) {
        self.title = title; self.bigBowl = bigBowl; self.tapAway = tapAway; self.content = content(); self.bar = bar()
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if store.data != nil { content } else { Loading() }
            }
            .frame(maxWidth: .infinity, alignment: .leading) // Short words never make the page narrower.
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 28)
            .overlay { if tapAway { TapAway(box: box) } } // On the page, not over it: whatever happens, a swipe always scrolls.
        }
        .refreshable { await store.refresh() }
        .scrollDismissesKeyboard(tapAway ? .immediately : .interactively)
        .onAppear { front = true }
        .onDisappear { front = false }
        .background(Theme.bg)
        .safeAreaInset(edge: .top, spacing: 0) { if let title { Header(title: title, bowl: !bigBowl && store.data != nil, away: front && store.toast != nil) } }
        .gesture(TapGesture().onEnded { if box.on { box.close(store) } }, including: tapAway ? .all : .subviews) // The empty places and the title.
        .safeAreaInset(edge: .bottom, spacing: 0) { VStack(spacing: 0) { bar }.environment(box) } // Without the VStack, no bar at all leaves a screen of empty space.
        // On top, away from the buttons, so nobody taps Undo by accident. A page with a back button keeps it free.
        .overlay(alignment: .top) { if front { ToastBar().padding(.top, title == nil ? 2 : 14) } }
        .sensoryFeedback(.impact(weight: .light), trigger: store.tapped) { _, _ in front }
        .sensoryFeedback(.success, trigger: store.saved) { _, _ in front }
        .sensoryFeedback(.error, trigger: store.failed) { _, _ in front }
        .toolbar(title == nil ? .visible : .hidden, for: .navigationBar)
        .toolbarBackground(Theme.bg, for: .navigationBar)
    }
}
/// Is this page's own box open for typing? Only `TapAway` looks at it, so the page isn't drawn again and voice typing goes on.
@Observable @MainActor final class BoxOpen {
    var on = false
    /// Closes the keyboard. It also tidies up when the phone forgot to say that the box is closed. So nothing can stay in the way.
    func close(_ store: Store) { Store.hideKeyboard(); on = false; store.stopTyping() }
}
/// Lies on the cards while the keyboard is open. Without it, almost every tap would open a card. It takes only taps, never a swipe.
/// (Until 27 Dec, 18:15 it lay over the whole page and looked at `store.typing`. That could stay on after a reply, and then Home didn't scroll.)
private struct TapAway: View {
    @Environment(Store.self) private var store
    var box: BoxOpen
    var body: some View {
        if box.on { Color.clear.contentShape(.rect).accessibilityHidden(true).onTapGesture { box.close(store) } }
    }
}
extension Page where Bar == EmptyView {
    init(title: String?, @ViewBuilder content: () -> Content) { self.init(title: title, content: content, bar: { EmptyView() }) }
}

private struct Header: View {
    /// A message takes the title's place for a moment.
    var title: String, bowl: Bool, away: Bool
    /// The same height on every tab, so the title never changes size.
    @ScaledMetric(relativeTo: .largeTitle) private var line: CGFloat = 42
    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.largeTitle.bold()).lineLimit(1).minimumScaleFactor(0.6).frame(height: line).accessibilityAddTraits(.isHeader)
                StatusLine()
            }
            Spacer(minLength: 0)
            MoodBowl().frame(width: 52).opacity(bowl ? 1 : 0).animation(.easeOut(duration: 0.2), value: bowl)
        }
        .opacity(away ? 0 : 1).animation(.easeOut(duration: 0.2), value: away)
        .padding(.horizontal, 20).padding(.top, 10).padding(.bottom, 10)
        .fixedSize(horizontal: false, vertical: true) // Same height on every tab.
        .background(Theme.bg.ignoresSafeArea(edges: .top))
    }
}

/// The bowl shows how things are: awake, happy or asleep.
struct MoodBowl: View {
    @Environment(Store.self) private var store
    var body: some View { Bowl(mood: store.data != nil && !store.problem.isEmpty ? .asleep : (store.data?.needs ?? 1) == 0 ? .resting : .happy) }
}

/// Always exactly one line, whatever happens.
private struct StatusLine: View {
    @Environment(Store.self) private var store
    var body: some View {
        let time = store.updated?.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(Language.shared.locale ?? .autoupdatingCurrent)) ?? ""
        let off = store.data != nil && !store.problem.isEmpty
        HStack(spacing: 6) {
            Circle().fill(off || store.saving ? Theme.gold : Theme.word).frame(width: 7, height: 7).accessibilityHidden(true)
            Text(store.isDemo ? "Made-up helpers and data" : store.data == nil ? "Opening the sheet" : store.saving ? "Saving…" : off ? "Offline, from \(time)" : "Up to date, \(time)")
                .lineLimit(1).minimumScaleFactor(0.45)
        }
        .font(.footnote).foregroundStyle(Theme.soft)
    }
}

private struct Loading: View {
    @Environment(Store.self) private var store
    var body: some View {
        VStack(spacing: 18) {
            Bowl(mood: store.problem.isEmpty ? .happy : .asleep).frame(width: 130)
            Text(store.problem.isEmpty ? say("Warming up the broth…") : store.problem).multilineTextAlignment(.center).foregroundStyle(Theme.soft)
            Button(store.wrongSheet ? "Pick your sheet" : "Try again") { Task { if store.wrongSheet { await store.signIn(picking: true) } else { await store.refresh() } } }.buttonStyle(SobaButton())
                .opacity(store.problem.isEmpty ? 0 : 1).disabled(store.problem.isEmpty).accessibilityHidden(store.problem.isEmpty)
            // The wrong Google account can't open the sheet, however often you try.
            if !store.problem.isEmpty { Button("Use another account") { Task { await store.leave() } }.foregroundStyle(Theme.soft).frame(minHeight: 44) }
        }.frame(maxWidth: .infinity).padding(.top, 70)
    }
}

/// Floats over the page, so nothing has to make room for it.
struct ToastBar: View {
    @Environment(Store.self) private var store
    @Environment(\.dynamicTypeSize) private var size
    var body: some View {
        // With very big letters “Undo” comes first and gets its own line, so you always reach it.
        let big = size.isAccessibilitySize
        ZStack {
            if let t = store.toast {
                (big ? AnyLayout(VStackLayout(spacing: 6)) : AnyLayout(HStackLayout(spacing: 12))) {
                    if t.undo, big { undo }
                    Text(t.text).frame(maxWidth: .infinity, alignment: .leading)
                    if t.undo, !big { undo }
                }
                .foregroundStyle(.white).padding(.leading, big && t.undo ? 12 : 18).padding(.trailing, t.undo ? big ? 12 : 6 : 18).padding(.vertical, t.undo ? 6 : 15)
                .background(Color(hex: 0x1D2A22), in: .rect(cornerRadius: 26))
                .shadow(color: .black.opacity(0.18), radius: 14, y: 5)
                .padding(.horizontal, 16)
                .transition(.move(edge: .top).combined(with: .opacity))
                .onChange(of: t.text, initial: true) { AccessibilityNotification.Announcement(t.text).post() }
            }
        }
        .animation(.easeOut(duration: 0.2), value: store.toast == nil)
    }
    private var undo: some View {
        Button { store.undo() } label: {
            Text("Undo").fontWeight(.bold).foregroundStyle(Theme.onGold).padding(.horizontal, 18)
                .frame(maxWidth: size.isAccessibilitySize ? .infinity : nil, minHeight: 44).background(Theme.gold, in: .capsule)
        }
    }
}

// MARK: typing

/// The one place to type or talk. It keeps its own words, so an update never interrupts it.
struct TalkBar: View {
    @Environment(Store.self) private var store
    var key: String
    var hint: String
    var start = ""
    /// What your words answer. Did it change while you were writing? Then you read it again before you send.
    var version = ""
    /// Set while you change words you already sent.
    var editing: String?
    var cancel: () -> Void = {}
    var focus = false
    /// Your words, with the names and links of their files. Returns true once it's saved.
    var send: (String, [Attached]) async -> Bool

    @State private var text = ""
    @State private var sent = false
    /// The version you had in front of you when you began to write.
    @State private var made: String?
    @FocusState private var on: Bool
    @State private var me = UUID()
    @Environment(BoxOpen.self) private var box: BoxOpen?
    /// One line of letters. So the + sits in the middle of it, also when they're very big.
    @ScaledMetric(relativeTo: .body) private var line = 24.0
    /// Photos and files next to your words.
    private var shelf: Shelf { store.shelf(key) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let editing {
                HStack {
                    Label(editing, systemImage: "pencil").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.word)
                    Spacer()
                    Button("Cancel") { store.words[key] = nil; shelf.files.forEach(shelf.remove); on = false; cancel() }.foregroundStyle(Theme.soft).frame(minHeight: 44)
                }.padding(.horizontal, 6)
            }
            if changed {
                HStack {
                    Label("This changed. Read it again.", systemImage: "eye").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.word)
                    Spacer()
                    Button("I read it") {
                        if made != nil { made = version; store.versions[key] = version }
                        if shelf.saw != nil { shelf.saw = version }
                    }.fontWeight(.semibold).foregroundStyle(Theme.word).frame(minHeight: 44)
                }.padding(.horizontal, 6)
            }
            if !shelf.files.isEmpty { ShelfRow(shelf: shelf) }
            HStack(alignment: .bottom, spacing: 8) {
                TextField(hint, text: $text, prompt: Text(hint).foregroundStyle(Theme.soft), axis: .vertical) // Apple’s own hint is too pale to read.
                    .lineLimit(1...7).focused($on)
                    .padding(.leading, 52).padding(.trailing, 18).padding(.vertical, 13)
                    .background(Theme.card, in: .rect(cornerRadius: 25))
                    .overlay { RoundedRectangle(cornerRadius: 25).stroke(on ? Theme.word : Theme.line, lineWidth: on ? 1.5 : 1) }
                    .accessibilityLabel(hint)
                    .overlay(alignment: .bottomLeading) { PlusButton(shelf: shelf, look: version).padding(.bottom, max(0, (line - 24) / 2)) }
                Button {
                    let words = text, seen = made ?? shelf.saw ?? version
                    if shelf.there { go(words, shelf.take(), seen) } // Nothing to wait for.
                    else { Task { if let files = await store.files(for: key, words, start: start) { go(words, files, seen) } } }
                } label: {
                    Image(systemName: editing == nil ? "arrow.up" : "checkmark").font(.title3.bold()).dynamicTypeSize(...DynamicTypeSize.xLarge)
                        .frame(width: 50, height: 50).foregroundStyle(.white).background(Theme.fill, in: .circle)
                }
                .disabled(!ready).opacity(ready ? 1 : 0.35)
                .accessibilityLabel(editing == nil ? "Send" : "Save")
            }
        }
        .padding(.horizontal, 12).padding(.top, editing == nil ? 10 : 2).padding(.bottom, 10)
        .background(Theme.bg)
        .overlay(alignment: .top) { Rectangle().fill(Theme.line).frame(height: 1) }
        .onAppear {
            text = store.words[key] ?? start
            made = text.filled && text != start ? store.versions[key] ?? version : nil
            if editing != nil || focus { on = true }
        }
        .onChange(of: text) { _, now in // The new words themselves: `text` can still be one letter behind here.
            store.words[key] = now
            made = now.filled && now != start ? made ?? version : nil
            store.versions[key] = made
        }
        .onChange(of: shelf.round) {
            guard editing == nil || store.words[key] != nil else { return } // While you change old words, the box simply closes.
            text = store.words[key] ?? start
            made = store.words[key] == nil ? nil : store.versions[key]
        }
        .onChange(of: on) { store.typing(on, by: me); box?.on = on }
        .onDisappear { store.typing(false, by: me); box?.on = false } // Always: a page can go away before the phone says that its box is closed.
    }
    private func go(_ typed: String, _ files: [Attached], _ seen: String) {
        if editing == nil { text = start } // While you change old words, the box simply closes.
        sent = true
        store.words[key] = nil
        Task {
            // Not saved? Then your words come back, and your files, too.
            let saved = await send(Shelf.together(typed, files), files)
            sent = false
            guard (store.words[key] ?? "").isEmpty || store.words[key] == start, shelf.files.isEmpty else { // Already busy with the next one.
                if !saved { store.giveBack(Shelf.together(typed, files, sent: false)) }
                return
            }
            if saved { store.words[key] = nil; store.versions[key] = nil; return }
            store.putBack(typed, key, seen, files: files)
        }
    }
    private var changed: Bool { made.map { $0 != version } == true || shelf.saw.map { $0 != version } == true }
    private var ready: Bool { (text.filled && text != start || !shelf.files.isEmpty) && !changed && !shelf.busy && !(sent && editing != nil) }
}

import Foundation

/// A made-up sheet in memory, for the tests and under “Try it with made-up data” (its story is in Story.swift, its helpers are in LookAround.swift). Never touches the real sheet.
actor DemoSheet: Backend {
    private(set) var tabs: [String: Grid]
    var failReads = false
    /// Saves the next change, then loses the connection.
    private var dropNext = false
    private(set) var writes = 0

    init(_ tabs: [String: Grid] = DemoSheet.sample) { self.tabs = tabs }

    func set(_ tab: String, _ row: Int, _ col: Int, _ value: String) {
        var g = tabs[tab] ?? []
        while g.count < row { g.append([]) }
        while g[row - 1].count < col { g[row - 1].append("") }
        g[row - 1][col - 1] = value
        tabs[tab] = g
    }
    func fill(_ tab: String, _ rows: ClosedRange<Int>, _ line: @Sendable (Int) -> [String]) {
        var g = tabs[tab] ?? []
        while g.count < rows.upperBound { g.append([]) }
        for r in rows { g[r - 1] = line(r) }
        tabs[tab] = g
    }
    func addRow(_ tab: String, _ at: Int) { tabs[tab]?.insert([], at: at - 1) }
    /// The browser version put old rows in the Freezer, so all the others move up.
    func moveUp(_ tab: String, _ rows: ClosedRange<Int>) { tabs[tab]?.removeSubrange((rows.lowerBound - 1)...(rows.upperBound - 1)) }
    func cut(_ tab: String, to rows: Int) { tabs[tab] = tabs[tab].map { Array($0.prefix(rows)) } }
    func offline(_ on: Bool) { failReads = on }
    /// Google asks for a new sign-in from now on.
    func signOut() { expired = true }
    private var expired = false
    func slowDown(_ time: Duration?) { slow = time }
    private var slow: Duration?
    func dropAfterNextWrite() { dropNext = true }
    /// Someone else is faster: this happens just before the next change lands.
    func beforeNextWrite(_ work: @escaping @Sendable (isolated DemoSheet) -> Void) { meanwhile = work }
    private var meanwhile: (@Sendable (isolated DemoSheet) -> Void)?
    /// A stopped task fails here too, just like a real web call.
    private func online() throws {
        if Task.isCancelled { throw URLError(.cancelled) }
        if expired { throw SobaError(text: SobaError.again, signedOut: true) }
        if failReads { throw URLError(.notConnectedToInternet) }
    }
    private func wrote() { if dropNext { dropNext = false; failReads = true } }

    func read(_ areas: [Area]) async throws -> [Grid] {
        if let slow { try await Task.sleep(for: slow) }
        try online()
        return try areas.map { a in
            guard let g = tabs[a.tab] else { throw SobaError(text: "The \(a.tab) tab is missing.", noTab: true) }
            guard let cols = a.cols else { return g }
            guard a.row <= max(1000, g.count) else { throw SobaError(text: "There is no row \(a.row).", noTab: true) } // Like Google.
            let rows = a.rows ?? max(0, (g.lastIndex { $0.contains(where: \.filled) } ?? -1) + 2 - a.row)
            mostRows = max(mostRows, rows)
            return (0..<rows).map { r in (0..<cols).map { g.at(a.row + r, a.col + $0) } }
        }
    }
    func rows(of tab: String) throws -> Int { try online(); return tabs[tab].map { max(1000, $0.count) } ?? 0 }
    /// The biggest piece that was read of Hall or Bin.
    private(set) var mostRows = 0
    func write(_ a: Area, _ values: Grid) throws {
        try online()
        if let work = meanwhile { meanwhile = nil; work(self) }
        writes += 1
        for (r, line) in values.enumerated() { for (c, v) in line.enumerated() { set(a.tab, a.row + r, a.col + c, v) } }
        wrote()
    }
    func append(under a: Area, _ row: [String]) throws -> Area {
        if let work = meanwhile { meanwhile = nil; work(self) } // Google looks for the free row after that.
        let g = tabs[a.tab] ?? []
        var at = a.row
        while row.indices.contains(where: { g.at(at, a.col + $0).filled }) { at += 1 }
        let spot = Area(tab: a.tab, row: at, col: a.col, rows: 1, cols: row.count)
        try write(spot, [row])
        return spot
    }
    /// Like Google: one step, and only the boxes that say exactly these words.
    func swap(_ a: Area, _ old: String, _ new: String) throws -> Int {
        try online()
        if let work = meanwhile { meanwhile = nil; work(self) }
        let g = tabs[a.tab] ?? [], rows = a.row...max(a.row, a.rows.map { a.row + $0 - 1 } ?? g.count)
        let hits = stuck ? [] : rows.filter { g.at($0, a.col) == old }
        for r in hits { set(a.tab, r, a.col, new) }
        let lost = dropNext; wrote()
        if lost { throw URLError(.networkConnectionLost) } // It's done, but the answer never comes.
        return hits.count
    }
    /// A box that Google's search skips, like one with a formula.
    func stick() { stuck = true }
    private var stuck = false
    func clear(_ a: Area) throws {
        try online()
        for r in 0..<(a.rows ?? 0) { for c in 0..<(a.cols ?? 0) { set(a.tab, a.row + r, a.col + c, "") } }
    }

    private static let hall: Grid = {
        var g: Grid = [[], ["", "🍜  Hall", "🎉  Say hi!"], ["", "🕒  When", "👋  From", "💌  To", "💬  Message"]]
        for i in 0..<63 {
            let when = String(format: "2026-12-26 %02d:%02d JST", 9 + i / 10, i % 10 * 6)
            g.append(["", when, ["Mochi", "Tofu", "Pipi"][i % 3], "Everyone", i == 62 ? String(repeating: "A longer message, to see how the Hall folds it. ", count: 9) : "Demo message \(i + 1) 🍜"])
        }
        return g
    }()

    /// As long as the real thing, so a page that is only right with short words shows up here.
    private static let long = "I help with questions, ideas, writing and small jobs. I check in every hour while my chat is open. I ask first before I delete, send or change anything. If you need something from me, write it here and I will pick it up on my next visit."

    static let sample: [String: Grid] = [
        "In": [[], ["", "🍜  In"], ["", "💡  What?", "Which bowls for the noodle party?"], ["", "🌱  Why?", "Some friends come over on Friday."],
               ["", "🛠️  How?", "Just tap the one you like.\n👉 Pick one: Blue bowl / Red bowl"], ["", "💛  Your reply"]],
        "Out": [[], ["", "🍜  Out"], ["", "📝  Your request", "Give me two easy lunch ideas.", "Find a quiet café near the station."],
                ["", "🤖  Agent’s answer", "1. Cold soba with egg 🍜\n2. Rice, tuna and corn\n\nWhich one sounds good? I can write you a shopping list.\nPick one: Cold soba / Rice and tuna\n— Pipi"], ["", "💛  Your reply"]],
        "Draft": [[], ["", "🍜  Draft"], ["", "📍  Where?", "Email"], ["", "👋  Who?", "Demo Friend"],
                  ["", "✍️  What?", "Hi! Are you free for noodles on Friday?\n\nSee you soon!"], ["", "💡  Why?", "You asked me to set up dinner."], ["", "💛  Your reply"]],
        "Task": [[], ["", "🍜  Task", "🧹 Done? Save to Bin first!"], ["", "💡  What?", "Build the demo app", "Water the plants"],
                 ["", "🔥  Priority", "High", "Low"], ["", "🚦  Status", "In progress", "Done"], ["", "📅  Until", "2026-12-27"], ["", "🤖  Agent’s note", "First version is up."]],
        "Hall": hall,
        "Role": [[], ["", "🤖  Agent name", "Mochi", "Tofu", "Pipi", "Udon", "Ramen", "Miso", "Nori"],
                 ["", "🎭  Role", "Questions and ideas", "Coding and tests", "Writing and plans"] + Array(repeating: long, count: 4), ["", "⏳  Now", "Building the app, 19:35"]],
        "Bin": [["🕒  When", "📦  What"], ["2026-12-25 10:00 JST", "Out | Your request: Old demo item"]]
            + (1...20).map { ["2026-12-26 \(String(format: "%02d", $0 + 1)):00 JST", "Out | Your request: Demo wish \($0) | Agent’s answer: \(String(repeating: long + "\n", count: $0 % 4 + 1))| Your reply: (blank)"] }
            + [["2026-12-26 22:10 JST", "Task | What: Buy the big pot | Priority: (blank) | Status: Done | Until: (blank) | Note: It fits six people."],
               ["2026-12-26 22:20 JST", "In | What?: Which evening is good for the noodle party? | Why?: The room is free on both days. | How?: Pick one: Jan 9 / Jan 16 | Your reply: Jan 9"],
               ["2026-12-26 22:30 JST", "Draft | Where?: Email | Who?: Demo Friend | What?: Lunch on Tuesday? I know a tiny place with very good soba. | Why?: You asked me to say hi. | Your reply: send"]],
        "Book": [["🔖  Chapter", "📄  Page", "📖  In short", "🕒  From"],
                 ["Party", "The noodle party", "• You picked Jan 9.\n• The room is free all evening.\n• The big pot is here. It fits six people.", "Dec 26, 3 things"],
                 ["Party", "Who brings what", "• Ann brings the drinks.\n• You bring the noodles.", "Dec 24, 2 things"],
                 ["Good to know", "Best soba near the station", "The tiny place behind the station. Go before noon, because it fills up fast.", "Dec 20, 1 thing"]],
        "Custom": [["🕒  When", "🎨  Wish"], ["2026-12-26 18:00 JST", "Call me Captain ⚓️"],
                   ["2026-12-27 09:10 JST", "Short answers, please"]],
    ]
}

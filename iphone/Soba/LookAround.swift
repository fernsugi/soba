import Foundation

/// The made-up helpers of “Try it with made-up data”. Write a wish or tap an answer there, and they do what your AIs do in a real sheet: one takes it, they talk in Hall, and the answer comes back to Home.
/// There is no AI in here, and nothing leaves this phone. All their words are ready-made, and they say so when they can't really help. The browser has the same helpers: web/js/friends.js.
actor LookAround: Backend {
    /// Real helpers look in every few minutes or hours. These are quick, so you see it all while you look around.
    static let step = Duration.seconds(2.5)
    private let sheet = DemoSheet(Story.sheet()), step: Duration, news: @Sendable () async -> Void

    /// `news` hears about everything they do.
    init(step: Duration = LookAround.step, news: @escaping @Sendable () async -> Void = {}) { self.step = step; self.news = news }

    func read(_ areas: [Area]) async throws -> [Grid] { try await sheet.read(areas) }
    func rows(of tab: String) async throws -> Int { try await sheet.rows(of: tab) }
    func clear(_ area: Area) async throws { try await sheet.clear(area) }
    func swap(_ area: Area, _ old: String, _ new: String) async throws -> Int { try await sheet.swap(area, old, new) }
    func append(under area: Area, _ row: [String]) async throws -> Area { try await sheet.append(under: area, row) }
    func write(_ area: Area, _ values: Grid) async throws {
        try await sheet.write(area, values)
        guard let tab = Tab(rawValue: area.tab), values.at(1, 1).filled, area.row == tab.replyRow || (tab == .out && area.row == 3) else { return }
        Task { try? await take(tab, area.col) } // You changed the card in that very second? Then it stays with you.
    }

    /// One helper takes the card and does one step after the other. Did you change it, or put it away? Then the helper stops, and your newest words start a new round.
    private func take(_ tab: Tab, _ col: Int) async throws {
        func card() async throws -> Item? { try await Soba(backend: sheet).load()[tab].first { $0.col == col } }
        guard let was = try await card() else { return }
        for work in steps(was) {
            try await Task.sleep(for: step)
            guard let now = try await card(), now.cells[0] == was.cells[0], now.said == was.said else { return }
            try await work(now); await news()
        }
    }
    private func steps(_ card: Item) -> [(Item) async throws -> Void] {
        let sheet = sheet, tab = card.tab, said = card.said, wish = card.cells[0], answerRow = (tab.replyRow ?? 0) - 1
        let me = ["Claude", "Gemini"].first { name in card.cells.contains { $0.contains("— " + name) } } ?? "ChatGPT"
        func hall(_ words: String, to: String = "Everyone", from: String? = nil) async throws {
            _ = try await sheet.append(under: Area(tab: "Hall", row: 4, col: 2, rows: 1, cols: 4), [Soba.stamp(Date()), from ?? me, to, words])
        }
        /// New words on the card, and your box is free again. Both in one step.
        func bring(_ words: String) async throws { try await sheet.write(Area(tab: tab.rawValue, row: answerRow, col: card.col, rows: 2, cols: 1), [[words + "\n— " + me], [""]]) }
        guard said.filled else { return [
            { _ in try await bring("⏳ " + say("I’m on it!")); try await hall(say("“\(wish)” is mine! 🙋 Does anybody have an idea?")) },
            { _ in try await hall(say("Yes, I have one! I’ll tell you."), to: me, from: "Claude") },
            { _ in try await bring(Self.answer(wish)); try await hall(say("Thank you! The answer is on Home. 🎉")) },
        ] }
        // Did you write before the answer was there? Then it still comes. After that: is it clear what you want? On a question from a helper your own words are fine, too. But nobody says goodbye when you ask something.
        let early = tab == .out && (!card.cells[1].filled || card.cells[1].hasPrefix("⏳")), button = Self.meant(said, card.cells)
        let clear = tab == .draft ? said == "send" : button != nil || (tab == .inbox && !said.fits(Self.asks))
        if let next = early ? Self.answer(wish) : clear ? Self.more(button) : Self.honest(tab) {
            return [{ _ in try await bring(next); try await hall(say("“\(said)”, got it! The rest is on Home.")) }]
        }
        return [{ now in
            try await hall(tab == .draft ? say("The mail to \(card.cells[1]) is out! 📨 (Only made up. Nobody really gets it.)") : say("“\(said)”, got it! This one is done. ✨"))
            try await Soba(backend: sheet).moveToBin(now)
        }]
    }

    // MARK: what they understand

    /// Egg rice is for a wish with an egg in it, or for “What’s for dinner?”. To book a table is something else.
    private static let eggs = #"(?i)\beggs?\b|卵|たまご|계란|달걀"#, meal = #"(?i)\b(?:dinner|lunch|breakfast|eat|cook)\b|[夕昼朝晩][食飯ご]|ご飯|ごはん|食べ|저녁|점심|아침|먹|요리"#
    private static let idea = #"(?i)\b(?:what|ideas?|recipes?|easy|quick)\b|何|レシピ|簡単|おすすめ|뭐|뭘|메뉴|레시피|간단|추천"#
    private static let not = #"(?i)\b(?:no|not|don['’]t|without|vegan|allerg\w*|book|table|time)\b|なし|抜き|ない|アレルギー|予約|時|店|없이|빼고|말고|알레르기|예약|시간|식당"#
    /// Kind words around a button, like “I'd love the cold soba, please!”.
    private static let kind = #"^(?:please|thanks?|you|thx|so|very|much|sounds?|looks?|great|good|nice|perfect|cool|yum(?:my)?|ok(?:ay)?|yes|sure|done|the|i|id|ill|lets|like|love|want|take|go|for|it|はい|です|で|が|を|いい|ね|お願いします|ください|ありがとう|ございます|最高|了解|네|요|으?로|부탁해|주세요|감사합니다|고마워|좋아|최고)*$"#
    private static let asks = "[?？]"

    /// Only the letters, so “yes please 🙏” is the same as “Yes, please”.
    private static func plain(_ words: String) -> String {
        let words = words.lowercased()
        return (try? NSRegularExpression(pattern: #"[^\p{L}\p{N}]"#))?.stringByReplacingMatches(in: words, range: NSRange(words.startIndex..., in: words), withTemplate: "") ?? words
    }
    /// The button you mean, when you write it yourself. Only kind words, or just a heart? Then it's the first one, or nothing more to do.
    private static func meant(_ said: String, _ cells: [String]) -> String? {
        let me = plain(said), line = cells.joined(separator: "\n").components(separatedBy: "\n").first { $0.hasPrefix("Pick one: ") }
        let buttons = line?.dropFirst("Pick one: ".count).components(separatedBy: " / ") ?? []
        let hit = buttons.first { b in
            let b = plain(b)
            return me.filled && (b.hasPrefix(me) || me.range(of: b).map { me.replacingCharacters(in: $0, with: "").fits(kind) } == true)
        }
        return hit ?? (me.fits(kind) && !said.fits(asks) ? buttons.first ?? "" : nil)
    }

    // MARK: what they say

    /// For everything that no helper in here can really do.
    private static func honest(_ tab: Tab) -> String {
        let words = say("Your answer lands right here. 🍜\n\nI’m only a made-up helper, so I can’t really do this one. In your own Soba, real AIs read your words. They look in every now and then, so it takes a bit longer than here.")
        return tab == .draft ? words : Story.choose(words, say("Nice!"), say("How do I start?")) // A mail already has its own button.
    }
    /// What a helper brings for a new wish.
    private static func answer(_ wish: String) -> String {
        if wish == Soba.bookWish { return say("Your Book is ready! 📖 Open More, then Book.") }
        guard wish.fits(eggs) || (wish.fits(meal) && wish.fits(idea)), !wish.fits(not) else { return honest(.out) }
        return Story.choose(say("Egg rice, ready in 10 minutes 🍳\n1. Fry two eggs.\n2. Put them on warm rice.\n3. Add a little soy sauce.\n\nShall I write you a shopping list?"), say("Yes, please"), say("No, thanks"))
    }
    /// What a helper brings after a tap on a button, when a thank you isn't enough.
    private static func more(_ button: String?) -> String? {
        switch button {
        case say("Yes, please"): say("🛒 You need:\n• 2 eggs\n• Rice\n• Soy sauce\n\nEnjoy!")
        case say("Cold soba"): say("🛒 You need:\n• Soba noodles\n• 2 eggs\n• Soba sauce\n\nEnjoy!")
        case say("Rice and tuna"): say("🛒 You need:\n• Rice\n• A can of tuna\n• Corn\n\nEnjoy!")
        case say("How do I start?"): say("Three small steps:\n1. Open https://fernsugi.github.io/soba/\n2. Tap “Start new”. Soba makes your own sheet.\n3. Invite your first AI. Soba shows you how.")
        default: nil
        }
    }
}

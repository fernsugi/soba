import XCTest
@testable import Soba

/// The made-up helpers of “Try it with made-up data”. The browser has the same tests: web/tests/friends.test.js.
final class LookAroundTests: XCTestCase {
    private static let honest = "only a made-up helper", step = Duration.milliseconds(40)
    override func setUp() { Language.shared.picked = "en" }
    override func tearDown() { Language.shared.picked = nil }

    private actor News { private(set) var count = 0; func add() { count += 1 } }
    private final class Kit {
        let soba: Soba, news = News()
        private var due = 0
        init() { let news = news; soba = Soba(backend: LookAround(step: LookAroundTests.step) { await news.add() }) }
        func card(_ words: String, _ tab: Tab = .out) async throws -> Item? { try await soba.load()[tab].first { $0.cells[0].hasPrefix(words) } }
        func reply(_ words: String, to card: String, _ tab: Tab = .out) async throws {
            let item = try await self.card(card, tab)
            try await soba.reply(try XCTUnwrap(item), words)
        }
        /// Waits until the helpers did `n` more things.
        func more(_ n: Int, _ why: String = "") async {
            due += n
            for _ in 0..<600 { if await news.count >= due { break }; try? await Task.sleep(for: .milliseconds(5)) }
            let now = await news.count
            XCTAssertEqual(now, due, why)
        }
        /// Long enough for everything that could still come. Nothing should.
        func quiet(_ why: String) async { try? await Task.sleep(for: LookAroundTests.step * 5); await more(0, why) }
        /// The last messages in Hall: who, to whom, and what.
        func hall(_ n: Int) async throws -> [[String]] { try await soba.load().hall.suffix(n).map { [$0.from, $0.to, $0.text] } }
        func bin() async throws -> String { try await soba.load().bin.last?.text ?? "" }
    }

    func testAWishGetsItsAnswer() async throws {
        let k = Kit()
        try await k.soba.ask("Dinner with eggs?")
        var c = try await k.card("Dinner"); XCTAssertEqual(c?.state, "Waiting for the team")
        await k.more(1); c = try await k.card("Dinner"); XCTAssertEqual(c?.state, "The team is on it")
        await k.more(2); c = try await k.card("Dinner")
        XCTAssertEqual(c?.state, "Your answer is here"); XCTAssertEqual(c?.quick, ["Yes, please", "No, thanks"]); XCTAssertEqual(c?.said, "")
        XCTAssertTrue(c?.cells[1].contains("Fry two eggs") == true); XCTAssertTrue(c?.cells[1].hasSuffix("\n— ChatGPT") == true)
        let hall = try await k.hall(3)
        XCTAssertEqual(hall, [["ChatGPT", "Everyone", "“Dinner with eggs?” is mine! 🙋 Does anybody have an idea?"], ["Claude", "ChatGPT", "Yes, I have one! I’ll tell you."], ["ChatGPT", "Everyone", "Thank you! The answer is on Home. 🎉"]])
        try await k.reply("Yes, please", to: "Dinner"); await k.more(1); c = try await k.card("Dinner")
        XCTAssertEqual(c?.state, "Your answer is here"); XCTAssertEqual(c?.quick, [], "no question any more, so Home shows “All done”"); XCTAssertEqual(c?.said, ""); XCTAssertTrue(c?.cells[1].contains("2 eggs") == true)
    }
    /// They can't understand every wish, and then they say so.
    func testHonestWhenTheyCantHelp() async throws {
        let eggs = "Fry two eggs"
        for (words, wishes) in [
            (Self.honest, ["Write me a poem", "Dinner without eggs, please", "卵なしの夕食", "Breakfast? I’m allergic to eggs", "Book a table for dinner", "Cancel my lunch with Ann", "What time is dinner?", "アンとの昼食をキャンセルして", "저녁 약속 취소해 줘"]),
            (eggs, ["Eggs, please", "What’s for dinner?", "An easy lunch idea", "夕食は何がいい？", "今夜、何食べよう？", "저녁 뭐 먹지?", "오늘 저녁 뭐 먹지?"]),
            ("Your Book is ready", [Soba.bookWish]),
        ] {
            for wish in wishes {
                let k = Kit(); try await k.soba.ask(wish); await k.more(3, wish)
                let c = try await k.card(wish); XCTAssertTrue(c?.cells[1].contains(words) == true, wish)
            }
        }
    }
    func testYourReplyToACardFromTheStart() async throws {
        let k = Kit()
        try await k.reply("Blue bowl", to: "Which bowls", .inbox); await k.more(1)
        let gone = try await k.card("Which bowls", .inbox), bin = try await k.bin(), last = try await k.hall(1)
        XCTAssertNil(gone); XCTAssertTrue(bin.hasPrefix("In | What?: Which bowls for the noodle party?") && bin.hasSuffix("Your reply: Blue bowl"), bin); XCTAssertEqual(last, [["Claude", "Everyone", "“Blue bowl”, got it! This one is done. ✨"]])
        let mail = try await k.card("Email", .draft)
        try await k.reply("Shorter, please", to: "Email", .draft); await k.more(1)
        let same = try await k.card("Email", .draft)
        XCTAssertEqual(same?.cells.prefix(3), mail?.cells.prefix(3), "they can't write you a new mail, so the same one comes back"); XCTAssertEqual(same?.needsYou, true)
        XCTAssertTrue(same?.cells[3].contains(Self.honest) == true); XCTAssertTrue(same?.cells[3].hasSuffix("\n— Gemini") == true)
        try await k.reply("send", to: "Email", .draft); await k.more(1)
        let sent = try await k.card("Email", .draft), out = try await k.hall(1)
        XCTAssertNil(sent); XCTAssertEqual(out.first?.last, "The mail to Emma is out! 📨 (Only made up. Nobody really gets it.)")
        try await k.reply("Cold soba", to: "Give me two"); await k.more(1)
        let c = try await k.card("Give me two"); XCTAssertTrue(c?.cells[1].contains("Soba noodles") == true); XCTAssertTrue(c?.cells[1].hasSuffix("\n— Gemini") == true); XCTAssertEqual(c?.said, "")
    }
    /// A question never gets a goodbye, and a button also counts when you write it yourself.
    func testYourOwnWords() async throws {
        let lunch = "Give me two", bowls = "Which bowls", list = "Soba noodles"
        for (tab, start, result, replies) in [
            (Tab.out, lunch, Self.honest as String?, ["Can I do it without soy sauce?", "Cold soba, but without egg", "Nice idea, and for five people?", "Something warm", "Thanks! How long does it take?", "???"]),
            (.out, lunch, list, ["cold soba, please!", "Cold", "I’d love the cold soba 🙏", "COLD SOBA sounds good", "👍", "❤️", "Yes", "Thank you so much!"]),
            (.out, lunch, "can of tuna", ["rice", "Rice and tuna, thanks"]),
            (.inbox, bowls, nil, ["red", "Green ones", "Blue bowl, please", "💛"]),
            (.inbox, bowls, Self.honest, ["Do we have green ones?", "緑のはある？"]),
        ] {
            for words in replies {
                let k = Kit(), was = try await k.card(start, tab)
                try await k.reply(words, to: start, tab); await k.more(1, words)
                let now = try await k.card(start, tab)
                guard let result else { let bin = try await k.bin(); XCTAssertNil(now, words); XCTAssertTrue(bin.contains(words), words); continue }
                XCTAssertTrue(now?.cells[tab == .inbox ? 2 : 1].contains(result) == true, words)
                XCTAssertEqual(now?.cells[0], was?.cells[0]); XCTAssertEqual(now?.needsYou, true, words)
                if result == Self.honest { XCTAssertEqual(now?.quick, ["Nice!", "How do I start?"], words) }
            }
        }
        let k = Kit()
        for (words, result) in [("Hm, not today", Self.honest), ("how do i start", "Start new"), ("And then?", Self.honest), ("nice, thank you", nil)] {
            try await k.reply(words, to: lunch); await k.more(1, words)
            let now = try await k.card(lunch)
            if let result { XCTAssertTrue(now?.cells[1].contains(result) == true, words) } else { XCTAssertNil(now, words) }
        }
    }
    /// You write while they still work: the answer comes anyway, and only once.
    func testWordsInBetween() async throws {
        for (wish, words, result) in [("Dinner with eggs?", "For two, please", "Fry two eggs"), ("Dinner with eggs?", "Thanks!", "Fry two eggs"), ("Write me a poem", "A short one", Self.honest)] {
            let k = Kit(); try await k.soba.ask(wish); await k.more(1)
            try await k.reply(words, to: wish); await k.more(1); await k.quiet(words)
            let now = try await k.card(wish); XCTAssertTrue(now?.cells[1].contains(result) == true, words); XCTAssertEqual(now?.needsYou, true, words)
        }
        let k = Kit(); try await k.reply("Any news?", to: "Find a quiet"); await k.more(1)
        let c = try await k.card("Find a quiet"); XCTAssertTrue(c?.cells[1].contains(Self.honest) == true, "the one they have from the start")
    }
    /// You change your wish or put it away: your newest words count, and nothing comes back.
    func testYourNewestWordsCount() async throws {
        let k = Kit(); try await k.soba.ask("Lunch?")
        var c = try await k.card("Lunch?"); try await k.soba.rewrite(try XCTUnwrap(c), "A poem?"); await k.more(3); await k.quiet("only one of the two rounds goes on")
        c = try await k.card("A poem?"); XCTAssertTrue(c?.cells[1].contains(Self.honest) == true)
        try await k.soba.ask("Breakfast?"); await k.more(1)
        c = try await k.card("Breakfast?"); try await k.soba.moveToBin(try XCTUnwrap(c)); await k.quiet("it's gone")
        let all = try await k.soba.load()[.out]; XCTAssertFalse(all.contains { $0.cells[0].hasPrefix("Breakfast") || !$0.cells[0].filled })
    }
    /// On Home you see all of it by yourself. Only while you type, it waits.
    @MainActor func testItAllHappensOnHome() async throws {
        let store = Store(info: [:], memory: UserDefaults(suiteName: "look-\(UUID().uuidString)")!)
        func until(_ why: String, _ there: () -> Bool) async { for _ in 0..<600 { if there() { return }; try? await Task.sleep(for: .milliseconds(5)) }; XCTFail(why) }
        func ask(_ words: String) async { await store.save(words, show: { $0.ask(words) }) { try await $0.ask(words); store.watch(words) } }
        await store.openDemo(step: Self.step); XCTAssertEqual(store.data?.needs, 3); XCTAssertEqual(store.data?.hall.count, 10)
        await ask("Dinner with eggs?"); XCTAssertEqual(store.data?.needs, 3)
        await until("the answer comes by itself") { store.data?.needs == 4 }; await until("Hall, too") { store.data?.hall.count == 13 }
        await ask("Write me a poem"); let box = UUID(); store.typing(true, by: box); let before = store.data, looked = store.updated
        try await Task.sleep(for: Self.step * 6); XCTAssertEqual(store.data, before, "nothing moves while you type"); XCTAssertEqual(store.updated, looked, "and Soba doesn't even look, so voice typing goes on")
        store.typing(false, by: box); await until("it shows as soon as you leave the box") { store.data?.needs == 5 }
        // You leave in the middle: nothing of it comes back.
        await ask("Lunch?"); await store.leave(); try await Task.sleep(for: Self.step * 5)
        XCTAssertEqual(store.phase, .welcome); XCTAssertNil(store.data); XCTAssertNil(store.notice); XCTAssertEqual(store.problem, "")
    }
    /// The story is in your language, it always just happened, and everything in it works.
    func testTheStoryInEveryLanguage() async throws {
        let english = Story.sheet()
        for (code, pick, thanks) in [("en", "The cold soba, please", "Thanks!"), ("ja", "冷たいそばをお願いします", "ありがとうございます！"), ("ko", "냉소바로 부탁해요", "고마워요 😊")] {
            Language.shared.picked = code
            let k = Kit(), s = try await k.soba.load(), all = s.forYou
            XCTAssertEqual(all.map(\.tab), [.inbox, .draft, .out], code); XCTAssertEqual(all.map(\.quick), [[say("Blue bowl"), say("Red bowl")], [], [say("Cold soba"), say("Rice and tuna")]], code)
            XCTAssertEqual(s[.out].last?.state, say("The team is on it")); XCTAssertEqual(s.openTasks.map { $0.cells[0] }, [say("Plan the noodle party"), say("Find a present for Dad"), say("Compare two phone plans")])
            XCTAssertEqual(s.bros.map(\.name), ["ChatGPT", "Claude", "Gemini"]); XCTAssertEqual(s.chapters().map(\.pages.count), [2, 1]); XCTAssertEqual(s.bin.map { $0.item?.tab }, [.out, .out, .draft, .inbox, .task]); XCTAssertEqual(s.custom.count, 2)
            let now = Soba.stamp(Date()), times = s.hall.map(\.when); XCTAssertEqual(times, times.sorted()); XCTAssertLessThanOrEqual(times.last ?? "", now)
            XCTAssertGreaterThan(times.first ?? "", Soba.stamp(Date().addingTimeInterval(-2 * 86_400)))
            // Every sentence has its own words in each language. Only names and the words of the sheet itself are the same.
            for (tab, rows) in Story.sheet() where code != "en" {
                for (r, row) in rows.enumerated() { for (c, words) in row.enumerated() where words.range(of: " [a-z]{2,} [a-z]{2,}", options: .regularExpression) != nil && c > 1 || tab == "Book" && r > 0 {
                    XCTAssertNotEqual(words, english[tab]?[r][c], "\(code): \(tab)")
                } }
            }
            try await k.soba.reply(all[2], pick); await k.more(1, code)
            let c = try await k.soba.load()[.out][0]; XCTAssertEqual(c.cells[1], say("🛒 You need:\n• Soba noodles\n• 2 eggs\n• Soba sauce\n\nEnjoy!") + "\n— Gemini")
            try await k.soba.reply(c, thanks); await k.more(1, code)
            var bin = try await k.bin(); XCTAssertTrue(bin.contains(thanks), "a thank you is enough, so the card is done")
            try await k.soba.reply(all[1], "send"); await k.more(1, code); bin = try await k.bin(); XCTAssertTrue(bin.contains(say("Emma")))
            try await k.soba.ask(say("Give me two easy lunch ideas.")); await k.more(3, code)
            let fresh = try await k.card(say("Give me two easy lunch ideas.")); XCTAssertEqual(fresh?.quick.count, 2, code); XCTAssertEqual(fresh?.state, say("Your answer is here"))
        }
    }
}

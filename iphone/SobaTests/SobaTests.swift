import SwiftUI
import XCTest
@testable import Soba

final class SobaTests: XCTestCase {
    private func make() -> (DemoSheet, Soba) {
        let sheet = DemoSheet()
        return (sheet, Soba(backend: sheet, clock: { Date(timeIntervalSince1970: 1_798_282_800) }))
    }
    private func changed(_ work: () async throws -> Void) async {
        do { try await work(); XCTFail("should have stopped") }
        catch { XCTAssertEqual((error as? SobaError)?.changed, true, "\(error)") }
    }

    func testLoadReadsEveryTab() async throws {
        let s = try await make().1.load()
        XCTAssertEqual(s[.inbox].map(\.col), [3])
        XCTAssertEqual(s[.out].count, 2)
        XCTAssertEqual(s[.task].map { $0.cells[2] }, ["In progress", "Done"], "the B2:C2 headings are not items")
        XCTAssertEqual(s.hall.count, 63)
        XCTAssertEqual(s.hall.first?.row, 4)
        XCTAssertEqual(s.bros.map(\.name), ["Mochi", "Tofu", "Pipi", "Udon", "Ramen", "Miso", "Nori"])
        XCTAssertEqual(s.needs, 3)
    }

    @MainActor func testARequestThatGotWrittenOverComesBackAsANote() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        let ok = await store.save("Your request: Buy eggs", show: { $0.ask("Buy eggs") }) { try await $0.ask("Buy eggs"); store.watch("Buy eggs") }
        XCTAssertTrue(ok)
        await store.refresh()
        XCTAssertNil(store.notice, "it is there, so all is fine")
        await sheet.set("Out", 3, 5, "Buy milk") // The other phone picked the same column, a moment later.
        let box = UUID(); store.typing(true, by: box); await store.refresh()
        XCTAssertNil(store.notice, "never while you type")
        store.typing(false, by: box); await store.refresh()
        XCTAssertTrue(store.notice?.contains("Buy eggs") == true)
        store.seen(); await store.refresh()
        XCTAssertNil(store.notice, "it tells you once")
    }
    @MainActor func testARequestInBinOrWithNewWordsIsNotLost() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        await store.save("Your request: Buy eggs", show: { $0.ask("Buy eggs") }) { try await $0.ask("Buy eggs"); store.watch("Buy eggs") }
        await store.refresh()
        let it = try XCTUnwrap(store.data?[.out].first { $0.cells[0] == "Buy eggs" })
        await store.save("Your request: Buy ten eggs", show: { $0.change(it) { $0.cells[0] = "Buy ten eggs" } }) { try await $0.rewrite(it, "Buy ten eggs"); store.watch("Buy ten eggs", instead: it.cells[0]) }
        await store.refresh()
        XCTAssertNil(store.notice, "you changed it yourself")
        try await Soba(backend: sheet).moveToBin(try XCTUnwrap(store.data?[.out].first { $0.cells[0] == "Buy ten eggs" }))
        await store.refresh()
        XCTAssertNil(store.notice, "a bro was quick and moved it to Bin")
    }

    // MARK: found in a review

    /// 1. Typing “send” is the Send button: only with a name, and with time to undo.
    @MainActor func testTypingSendIsTheSendButton() async throws {
        // The browser's tests read the same list.
        struct List: Decodable { let yes, no: [String] }
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appending(path: "web/tests/send.json")
        let list = try JSONDecoder().decode(List.self, from: Data(contentsOf: file))
        for yes in list.yes { XCTAssertTrue(Soba.saysSend(yes), yes) }
        for no in list.no { XCTAssertFalse(Soba.saysSend(no), no) }
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await sheet.set("Draft", 4, 3, "")
        await store.open(sheet)
        let bare = try XCTUnwrap(store.data?[.draft].first); XCTAssertFalse(bare.canSend)
        let before = await sheet.writes
        let ok = await store.answer(bare, "Send"); XCTAssertFalse(ok, "no name, so your word comes back")
        store.sendDraft(bare)
        XCTAssertEqual(store.toast?.text, Soba.noName); XCTAssertEqual(store.toast?.undo, false)
        do { try await Soba(backend: sheet).reply(bare, "send"); XCTFail("never without a name") } catch { XCTAssertEqual((error as? SobaError)?.text, Soba.noName) }
        try await Soba(backend: sheet).reply(bare, "Who is it for?")
        await sheet.set("Draft", 7, 3, ""); await sheet.set("Draft", 4, 3, "Ann"); await store.refresh()
        let good = try XCTUnwrap(store.data?[.draft].first)
        let sent = await store.answer(good, "Send it"); XCTAssertTrue(sent)
        XCTAssertEqual(store.toast?.undo, true, "you can still stop it")
        store.undo(); await store.refresh()
        let after = await sheet.writes; XCTAssertEqual(after, before + 1, "only the question about the name was written")
    }
    /// 2. Two phones, one gold box: the words that lost come back as a note.
    @MainActor func testAReplyThatGotWrittenOverComesBackAsANote() async throws {
        let sheet = DemoSheet(), one = Store(info: [:], memory: Self.memory()), two = Store(info: [:], memory: Self.memory())
        await one.open(sheet); await two.open(sheet)
        let it = try XCTUnwrap(one.data?[.inbox].first)
        async let a = one.answer(it, "Blue bowl"), b = two.answer(it, "Red bowl")
        let ok = await [a, b]
        await one.refresh(); await two.refresh()
        let box = try await Soba(backend: sheet).load()[.inbox][0].said
        XCTAssertTrue(["Blue bowl", "Red bowl"].contains(box))
        XCTAssertTrue(box == "Blue bowl" || !ok[0] || one.notice?.contains("Your reply: Blue bowl") == true)
        XCTAssertTrue(box == "Red bowl" || !ok[1] || two.notice?.contains("Your reply: Red bowl") == true)
        // The sure case: the other phone writes a moment later.
        one.seen(); await sheet.set("In", 6, 3, ""); await one.refresh()
        let blank = try XCTUnwrap(one.data?[.inbox].first)
        let saved = await one.answer(blank, "Blue bowl"); XCTAssertTrue(saved); XCTAssertNil(one.notice)
        await sheet.set("In", 6, 3, "Red bowl"); await one.refresh()
        XCTAssertTrue(one.notice?.contains("Your reply: Blue bowl") == true)
        // A bro read it and cleared the box: that's fine.
        one.seen(); await sheet.set("In", 6, 3, ""); await one.refresh()
        let again = try XCTUnwrap(one.data?[.inbox].first)
        await one.answer(again, "Green bowl"); await sheet.set("In", 6, 3, ""); await one.refresh()
        XCTAssertNil(one.notice)
    }
    /// 3. A new draft in the same column is a new draft, and changed words need a second look.
    func testANewDraftInTheSamePlaceIsAnotherOne() {
        func draft(_ to: String, _ body: String, _ said: String = "") -> Item { Item(tab: .draft, col: 3, cells: ["Email", to, body, "", said]) }
        XCTAssertNotEqual(draft("Ann", "Hi").id, draft("Ben", "Hi").id)
        XCTAssertEqual(draft("Ann", "Hi").id, draft("Ann", "Hello").id); XCTAssertNotEqual(draft("Ann", "Hi").version, draft("Ann", "Hello").version)
        XCTAssertEqual(draft("Ann", "Hi").version, draft("Ann", "Hi", "shorter").version, "your own words change nothing")
    }
    /// 4. The first words failed while you typed the next ones.
    @MainActor func testWordsThatFailWhileYouTypeGetANote() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        store.giveBack("Buy eggs "); store.giveBack("Buy eggs"); store.giveBack("Buy milk")
        XCTAssertEqual(store.notice?.components(separatedBy: "Buy eggs").count, 2, "only once"); XCTAssertTrue(store.notice?.contains("Buy milk") == true)
        store.seen(); XCTAssertNil(store.notice)
    }
    /// The made-up data never shows your real lost words, and never forgets them.
    @MainActor func testTheNoteWaitsForYourOwnSheet() async throws {
        let memory = Self.memory(); memory.set("Your request: Buy eggs", forKey: "unsent")
        let store = Store(info: [:], memory: memory)
        await store.openDemo(); XCTAssertNil(store.notice)
        await store.save("Your request: Play", show: { $0.ask("Play") }) { try await $0.ask("Play") }
        store.seen()
        XCTAssertEqual(memory.string(forKey: "unsent"), "Your request: Buy eggs")
        await store.leave(); await store.open(DemoSheet())
        XCTAssertTrue(store.notice?.contains("Buy eggs") == true)
        store.seen(); XCTAssertNil(memory.string(forKey: "unsent"))
    }
    /// The note waits until the sheet is really open. The wrong account never sees it.
    @MainActor func testTheNoteWaitsUntilTheSheetIsOpen() async throws {
        let memory = Self.memory(), sheet = DemoSheet(); memory.set("Your request: Buy eggs", forKey: "unsent")
        let store = Store(info: [:], memory: memory)
        await sheet.offline(true); await store.open(sheet); XCTAssertNil(store.notice)
        await sheet.offline(false); await store.refresh(); XCTAssertTrue(store.notice?.contains("Buy eggs") == true)
    }
    /// An open edit and a newer reply from somewhere else: you have to look first.
    func testAnOpenEditSeesANewerReply() {
        func item(_ said: String) -> Item { Item(tab: .inbox, col: 3, cells: ["Which?", "", "", said]) }
        XCTAssertNotEqual(item("Blue").fullVersion, item("Red").fullVersion); XCTAssertEqual(item("Blue").version, item("Red").version)
    }
    /// 5. The net drops after the copy. The second try finds it, and doesn't add one more.
    func testASecondTryAddsNoSecondCopy() async throws {
        let (sheet, soba) = make()
        let it = try await soba.load()[.out][0], before = try await soba.load().bin.count
        await sheet.dropAfterNextWrite()
        do { try await soba.moveToBin(it); XCTFail("the net was gone") } catch {}
        await sheet.offline(false)
        try await soba.moveToBin(it)
        let s = try await soba.load()
        XCTAssertEqual(s.bin.count, before + 1); XCTAssertFalse(s[.out].contains { $0.id == it.id })
    }
    /// 6. No false alarm, and no missed one.
    @MainActor func testOnlyRealLossesGiveANote() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        func ask(_ w: String) async { await store.save("Your request: \(w)", show: { $0.ask(w) }) { try await $0.ask(w); store.watch(w) } }
        await ask("Two lines\r\nfrom a computer"); await store.refresh()
        XCTAssertNil(store.notice, "another kind of line break is no loss")
        await ask("wish"); await store.refresh(); XCTAssertNil(store.notice)
        let col = try XCTUnwrap(store.data?[.out].first { $0.cells[0] == "wish" }).col
        await sheet.set("Out", 3, col, "Other words"); await store.refresh()
        XCTAssertTrue(store.notice?.contains("Your request: wish") == true, "“Demo wish 20” in Bin is another one")
    }
    /// Someone changes the item between our look and our write. “send” or “yes” must not stay under words you haven't read.
    func testWordsComeOutAgainWhenTheItemChangesInThatMoment() async throws {
        let (sheet, soba) = make()
        func cell(_ tab: String, _ row: Int) async -> String { (await sheet.tabs[tab] ?? []).at(row, 3) }
        let draft = try await soba.load()[.draft][0]
        await sheet.beforeNextWrite { $0.set("Draft", 5, 3, "Another text") }
        await changed { try await soba.reply(draft, "send") }
        var now = await cell("Draft", 7); XCTAssertEqual(now, "", "no “send” under a new text")
        now = await cell("Draft", 5); XCTAssertEqual(now, "Another text", "the bro's words stay")
        // An edited reply goes back to what was there.
        try await soba.reply(try await soba.load()[.inbox][0], "Blue bowl")
        let asked = try await soba.load()[.inbox][0]
        await sheet.beforeNextWrite { $0.set("In", 4, 3, "Another why") }
        await changed { try await soba.reply(asked, "Red bowl") }
        now = await cell("In", 6); XCTAssertEqual(now, "", "an old reply never goes under new words")
        // Tidied away in that moment: the column stays empty.
        try await soba.reply(try await soba.load()[.inbox][0], "Blue bowl")
        let again = try await soba.load()[.inbox][0]
        await sheet.beforeNextWrite { s in for r in 3...6 { s.set("In", r, 3, "") } }
        await changed { try await soba.reply(again, "Red bowl") }
        let left = try await soba.load()[.inbox]; XCTAssertEqual(left, [])
        // The same for a task.
        let task = try await soba.load()[.task][0]
        await sheet.beforeNextWrite { $0.set("Task", 3, 3, "Another task") }
        await changed { try await soba.setTask(task, status: "Done") }
        now = await cell("Task", 5); XCTAssertEqual(now, task.cells[2])
        try await soba.setTask(try await soba.load()[.task][0], status: "Waiting", priority: "Low")
        let both = try await soba.load()[.task][0]; XCTAssertEqual([both.cells[2], both.cells[1]], ["Waiting", "Low"])
    }
    /// A bro tidies faster than you answer.
    @MainActor func testAReplyNeverVanishesWhenABroIsFaster() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        let it = try XCTUnwrap(store.data?[.inbox].first)
        func tidy() async { for r in 3...6 { await sheet.set("In", r, 3, "") } }
        func back(_ said: String = "") async { for (i, c) in (it.cells.dropLast() + [said]).enumerated() { await sheet.set("In", 3 + i, 3, c) } }
        func bin(_ said: String) async throws { _ = try await sheet.append(under: Area(tab: "Bin", row: 2, col: 1, rows: 1, cols: 2), ["2026-12-27 15:00 JST", "In | " + zip(Tab.inbox.fields, it.cells.dropLast() + [said]).map { "\($0): \($1)" }.joined(separator: " | ")]) }
        // 1. Gone before your words got there.
        await tidy()
        let ok = await store.answer(it, "Blue bowl"); XCTAssertFalse(ok)
        store.putBack("Blue bowl", it.id, it.version); XCTAssertNil(store.words[it.id], "that box is gone")
        XCTAssertTrue(store.notice?.contains("Blue bowl") == true); store.seen()
        // 2. Saved, then tidied with an old copy that has no reply in it.
        await back(); await store.refresh()
        let saved = await store.answer(it, "Red bowl"); XCTAssertTrue(saved); XCTAssertNil(store.notice)
        await tidy(); try await bin("(blank)"); await store.refresh()
        XCTAssertTrue(store.notice?.contains("Your reply: Red bowl") == true); store.seen()
        // 3. The copy has your reply: all good.
        await back(); await store.refresh(); await store.answer(it, "Green bowl")
        await tidy(); try await bin("Green bowl"); await store.refresh(); XCTAssertNil(store.notice)
        // 4. A bro read it, cleared the box, and tidied later: all good.
        await back(); await store.refresh(); await store.answer(it, "Gold bowl")
        await sheet.set("In", 6, 3, ""); await store.refresh(); await tidy(); await store.refresh(); XCTAssertNil(store.notice)
    }
    /// The same, but your phone was asleep and looks much later. The browser has the same examples in web/tests/store.test.js.
    @MainActor func testAReplyStillCountsWhenThePhoneWasAsleep() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        store.lookTime = 0 // As if the two minutes were always over.
        await store.open(sheet)
        let it = try XCTUnwrap(store.data?[.inbox].first)
        func card() throws -> Item { try XCTUnwrap(store.data?[.inbox].first { $0.col == 3 }) }
        func back() async { for (i, c) in it.cells.enumerated() { await sheet.set("In", 3 + i, 3, c) }; await store.refresh() }
        func clear() async { for r in 3...6 { await sheet.set("In", r, 3, "") } }
        var minute = 0.0 // Every copy comes one minute later.
        func add(_ text: String, days: Double = 0) async throws { minute += 60; _ = try await sheet.append(under: Area(tab: "Bin", row: 2, col: 1, rows: 1, cols: 2), [Soba.stamp(Date() + minute + days * 86400), text]) }
        func copy(_ i: Item, _ said: String, days: Double = 0) async throws { try await add("\(i.tab.rawValue) | " + zip(i.tab.fields, i.cells.dropLast() + [said]).map { "\($0): \($1.filled ? $1 : "(blank)")" }.joined(separator: " | "), days: days) }
        func look() async -> String? { await store.cameBack(); let note = store.notice; store.seen(); return note }
        var note: String?

        try await copy(it, "", days: -7); await store.refresh(); await store.answer(it, "No bowl"); await clear()
        note = await look(); XCTAssertNil(note, "the only copy is from last week: maybe Bin was tidied, too, so nobody knows")
        await back(); await store.answer(try card(), "No bowl"); try await copy(Item(tab: .inbox, col: 3, cells: [it.cells[0], "Another party.", it.cells[2], ""]), ""); await clear()
        note = await look(); XCTAssertNil(note, "that copy is another card with the same question")
        await back(); try await copy(it, ""); await store.refresh(); await store.answer(try card(), "New bowl"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: New bowl") == true, "that copy is from just now: a bro was tidying already")
        await back(); await sheet.set("In", 6, 3, "From my computer"); try await copy(it, "From my computer (said in our chat, too)"); await store.refresh(); await store.answer(try card(), "Last bowl"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: Last bowl") == true, "the same, and the bro added a note")
        await back(); try await copy(it, ""); await sheet.set("In", 6, 3, "Also from my computer"); await store.refresh(); await store.answer(try card(), "Cold bowl"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: Cold bowl") == true, "that copy is even older than your words from the computer")

        await back(); await store.answer(try card(), "Red bowl"); await store.answer(try card(), "Blue bowl")
        try await copy(it, "Red bowl"); try await add("Custom | Wish: More emojis"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: Blue bowl") == true, "the copy has your old words")
        note = await look(); XCTAssertNil(note, "one note is enough")
        await back(); await store.answer(try card(), "Red bowl, please"); await store.answer(try card(), "Red bowl"); try await copy(it, "Red bowl, please"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: Red bowl") == true, "your new words are inside the old ones, but the bro never saw them")
        await back(); await store.answer(try card(), "Red bowl, please"); await store.answer(try card(), "Red bowl"); try await copy(it, "Red bowl, please (they like it warm)"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: Red bowl") == true, "the same, and a bro added a note")
        await back(); for w in ["Red bowl, a", "Red bowl, a big one", "Red bowl, a big one with red bowl soup", "bowl"] { await store.answer(try card(), w) }
        try await copy(it, "Red bowl, a big one with red bowl soup"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: bowl") == true, "you changed it a few times, and the bro saw only one of them")
        await back(); await store.answer(try card(), "Red bowl"); await store.answer(try card(), "Tea bowl"); try await copy(it, "Red bowl, from my computer"); await clear()
        note = await look(); XCTAssertNil(note, "that's no note from a bro: you went on somewhere else")
        await back(); await store.answer(try card(), "Red bowl"); await store.answer(try card(), "Tea bowl"); try await copy(it, "Red bowl")
        try await copy(Item(tab: .inbox, col: 3, cells: [it.cells[0], "Another party.", it.cells[2], ""]), "Yes"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: Tea bowl") == true, "another card with the same question changes nothing")
        store.lookTime = 120; await back(); await store.answer(try card(), "Red bowl, please"); await store.answer(try card(), "Red bowl"); try await add("\(it.cells[0]) → Red bowl, please"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: Red bowl") == true, "a bro saved your old words in another way")
        await back(); await store.answer(try card(), "Blue bowl"); try await add("In: \(it.cells[0]) \(it.cells[2]) → nobody answered"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: Blue bowl") == true, "those words are the question's own")
        await back(); await store.answer(try card(), "Blue bowl"); try await add("In: \(it.cells[0]) \(it.cells[2]) → Blue bowl"); await clear()
        note = await look(); XCTAssertNil(note, "and here are yours, too"); store.lookTime = 0
        await back(); await store.answer(try card(), "Both"); try await copy(it, "Both (and yes in our chat)"); await clear()
        note = await look(); XCTAssertNil(note, "a bro added a note behind your words")

        await back(); await store.answer(try card(), "Green bowl"); try await copy(it, "Green bowl"); await clear()
        note = await look(); XCTAssertNil(note, "your words are in the copy")
        await back(); try await copy(it, ""); await clear()
        note = await look(); XCTAssertNil(note, "the same question once more, and nobody answers: your reply from before has nothing to do with it")

        await back(); await store.answer(try card(), "Gold bowl")
        for _ in 1...3 { note = await look(); XCTAssertNil(note, "it waits for a bro") }
        try await copy(it, ""); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: Gold bowl") == true, "and only then it goes wrong")

        await back(); await store.answer(try card(), "Pink bowl"); try await copy(it, ""); await store.refresh()
        await store.answer(try card(), "Black bowl"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: Black bowl") == true, "the copy was there before your last words")

        await back(); await store.answer(try card(), "Big bowl"); try await copy(it, ""); try await copy(it, "Small bowl, from my computer"); await clear()
        note = await look(); XCTAssertNil(note, "you changed it somewhere else, and that one is safe")
        await back(); await store.answer(try card(), "Old bowl"); await sheet.set("In", 6, 3, "New bowl, from my computer")
        note = await look(); XCTAssertNil(note, "the same, and the card is still there")
        try await copy(it, ""); await clear(); note = await look(); XCTAssertNil(note, "not yours any more")
        await back(); await store.answer(try card(), "Tea"); await store.answer(try card(), "No"); try await copy(it, "Tea (Nobody else wants one)"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: No") == true, "“No” isn't in “Nobody”")
        await back(); await store.answer(try card(), "Tall bowl"); try await copy(it, "(Tall) or small, both are fine"); await clear()
        note = await look(); XCTAssertNil(note, "you changed it on your computer. A reply can begin with a bracket, too, so that's no empty box")
        await back(); await store.answer(try card(), "Flat bowl"); try await copy(it, "(blank) (nobody answered)"); await clear()
        note = await look(); XCTAssertTrue(note?.contains("Your reply: Flat bowl") == true, "but this one is empty, with a bro's note")
    }
    /// In Out a card can get a newer answer. Whoever wrote that one had read your reply, but not when your old words are still under it.
    @MainActor func testANewerAnswerMeansThatABroHadReadYou() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory()); await store.open(sheet)
        let roses = "Roses are red.\n— Yuzu ", violets = "Violets are blue.\n— Pipi"
        var ask = "", n = 0
        func put(_ col: Int, _ cells: [String] = ["", "", ""]) async { for (i, c) in cells.enumerated() { await sheet.set("Out", 3 + i, col, c) } }
        func bin(_ answer: String, _ said: String = "(blank)") async throws { _ = try await sheet.append(under: Area(tab: "Bin", row: 2, col: 1, rows: 1, cols: 2), [Soba.stamp(Date()), "Out | Your request: \(ask) | Agent’s answer: \(answer) | Your reply: \(said)"]) }
        /// You say these words, and put the phone away. A bro does something, and in the end the card is in Bin. What do you hear when you come back?
        func day(_ words: [String], other: String? = nil, _ bro: () async throws -> Void) async throws -> String? {
            n += 1; ask = "A poem for day \(n)?"; await put(9, [ask, roses, ""]); if let other { await put(10, [ask, other, ""]) }; await store.refresh()
            for w in words { await store.answer(try XCTUnwrap(store.data?[.out].first { $0.col == 9 }), w) }
            try await bro(); if await sheet.tabs["Out"]?.at(4, 9) == roses { await put(9) }; await put(10)
            await store.cameBack(); let note = store.notice; store.seen(); return note
        }
        for time in [0, 120.0] { // Much later, or right away.
            store.lookTime = time
            var note = try await day(["Shorter, please"]) { try await bin("Roses. — Yuzu") }
            XCTAssertNil(note, "you wanted another try. The newer answer shows that a bro had read you, and then you finished the card on your computer")
            note = try await day(["Shorter, please"]) { try await bin("Roses are red. — Yuzu") }
            XCTAssertTrue(note?.contains("Your reply: Shorter, please") == true, "still the old answer, so nobody did. Other line breaks in the copy change nothing")
            note = try await day(["Nice!", "Nice, but shorter please"]) { try await bin(roses, "Nice!"); try await bin("Roses. — Yuzu") }
            XCTAssertNil(note, "a careful bro saved a copy, saw your new words, stopped, and made a better answer")
            note = try await day(["Nice!", "Nice, but shorter please"]) { try await bin("Roses are red. Here you are! — Yuzu", "Nice!") }
            XCTAssertTrue(note?.contains("Your reply: Nice, but shorter please") == true, "a newer answer, but with your old words under it")
            note = try await day(["Nice!", "Hm, no", "Nice!"]) { try await bin(roses, "Hm, no"); try await bin("Roses are red. Here you are! — Yuzu", "Nice!") }
            XCTAssertNil(note, "your last words are the same as your first ones, and they're there")
            note = try await day(["Nice!", "Shorter, please"], other: violets) { try await bin(roses, "Nice!"); try await bin(violets, "Shorter, please") }
            XCTAssertTrue(note?.contains("Your reply: Shorter, please") == true, "you asked for two poems, and that one is your other card")
            note = try await day(["Shorter, please"], other: violets) { try await bin(violets); try await bin(roses) }
            XCTAssertTrue(note?.contains("Your reply: Shorter, please") == true, "the same, and only the other one was read")
        }
        let note = try await day(["Shorter, please"]) { await put(9, [ask, "Roses.\n— Yuzu", "Thanks!"]) }
        XCTAssertNil(note, "the card is still there, and you went on with the newer answer on your computer")
    }
    /// Someone adds a row above “Your reply”. Then nothing is written, and the app says why.
    func testAMovedRowStopsEveryWrite() async throws {
        let (sheet, soba) = make()
        let it = try await soba.load()[.inbox][0], out = try await soba.load()[.out][0]
        for tab in ["In", "Out"] { await sheet.addRow(tab, 4) }
        let before = await sheet.writes
        for work in [{ try await soba.reply(it, "Blue bowl") }, { try await soba.ask("Buy eggs") }, { try await soba.moveToBin(out) }, { _ = try await soba.load() }] as [() async throws -> Void] {
            do { try await work(); XCTFail("should stop") } catch { XCTAssertTrue((error as? SobaError)?.text.contains("put the rows back") == true, "\(error)") }
        }
        let after = await sheet.writes; XCTAssertEqual(after, before)
    }
    /// Bad net: your words are back when the save fails, not after one more slow reading.
    @MainActor func testWordsComeBackAtOnce() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        let it = try XCTUnwrap(store.data?[.inbox].first)
        await sheet.offline(true); await sheet.slowDown(.seconds(1))
        let start = ContinuousClock.now
        let ok = await store.answer(it, "Blue bowl"); XCTAssertFalse(ok)
        XCTAssertLessThan(ContinuousClock.now - start, .milliseconds(1700))
    }
    /// Half a reply, and then a bro writes a new question in that place.
    @MainActor func testHalfWordsNeverGetStuck() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        let it = try XCTUnwrap(store.data?[.inbox].first)
        store.putBack("I think the blue", it.id, it.version); store.putBack("Buy", "ask", "")
        await store.refresh(); XCTAssertNil(store.notice); XCTAssertEqual(store.words[it.id], "I think the blue")
        await sheet.set("In", 3, 3, "Which evening?"); await store.refresh()
        XCTAssertTrue(store.notice?.contains("I think the blue") == true)
        XCTAssertNil(store.words[it.id]); XCTAssertEqual(store.words["ask"], "Buy")
        // An open edit of a request that got its answer, and of a reply that went to Bin.
        store.seen(); store.putBack("Two quiet cafés", "edit-request-Out-9-Old", ""); store.putBack("The red one", "edit-reply-In-9-Old", "x")
        XCTAssertTrue(store.notice?.contains("Two quiet cafés") == true); XCTAssertTrue(store.notice?.contains("The red one") == true)
        // You tapped a button instead: then no note.
        store.seen()
        let new = try XCTUnwrap(store.data?[.inbox].first)
        store.putBack("Maybe", new.id, new.version); store.undoTime = .milliseconds(20); store.quick(new, "Friday")
        try await Task.sleep(for: .milliseconds(400)); await store.refresh()
        XCTAssertNil(store.notice); XCTAssertNil(store.words[new.id])
    }
    /// Signing out clears everything, also when Google ends the visit during the last save.
    @MainActor func testSigningOutClearsEverythingEvenThen() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        store.putBack("Half a wish", "ask", "")
        let item = try XCTUnwrap(store.data?[.inbox].first)
        await sheet.slowDown(.milliseconds(100))
        let last = Task { await store.save("You said “Blue bowl”") { try await $0.reply(item, "Blue bowl") } }
        try await Task.sleep(for: .milliseconds(30))
        await sheet.signOut(); await store.leave()
        let ok = await last.value; XCTAssertFalse(ok)
        XCTAssertEqual(store.phase, .welcome); XCTAssertTrue(store.words.isEmpty); XCTAssertTrue(store.versions.isEmpty)
        XCTAssertTrue(store.problem.contains("before everything was saved"), "you still hear that one didn't work")
        XCTAssertFalse(store.problem.contains("Blue bowl")); XCTAssertNil(store.notice)
    }
    /// The worst moment: the draft changes, “send” lands under it, and the connection drops before we can look.
    @MainActor func testSendComesOutAgainWhenTheNetIsBack() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory()); store.undoTime = .milliseconds(20)
        await store.open(sheet)
        await sheet.beforeNextWrite { $0.set("Draft", 5, 3, "Another text") }; await sheet.dropAfterNextWrite()
        store.sendDraft(try XCTUnwrap(store.data?[.draft].first)); try await Task.sleep(for: .milliseconds(300))
        var box = (await sheet.tabs["Draft"] ?? []).at(7, 3); XCTAssertEqual(box, "send", "nobody can reach it now")
        await sheet.offline(false); await store.refresh()
        box = (await sheet.tabs["Draft"] ?? []).at(7, 3); XCTAssertEqual(box, ""); XCTAssertEqual(store.data?[.draft].first?.said, "")
        // You read the new one and send it: that one stays.
        store.sendDraft(try XCTUnwrap(store.data?[.draft].first)); try await Task.sleep(for: .milliseconds(300)); await store.refresh()
        box = (await sheet.tabs["Draft"] ?? []).at(7, 3); XCTAssertEqual(box, "send")
    }
    /// Two taps in the same moment: the first one keeps its Undo time.
    @MainActor func testASecondTapNeverEndsTheUndoTime() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory()); await store.open(sheet)
        let draft = try XCTUnwrap(store.data?[.draft].first), ask = try XCTUnwrap(store.data?[.inbox].first), before = await sheet.writes
        store.sendDraft(draft); store.sendDraft(draft); try await Task.sleep(for: .milliseconds(100)); store.undo()
        store.quick(ask, "Blue bowl"); store.quick(ask, "Red bowl"); store.undo()
        store.finish(ask); store.finish(ask); try await Task.sleep(for: .milliseconds(100)); store.undo()
        let after = await sheet.writes; XCTAssertEqual(after, before); XCTAssertEqual(store.data?[.draft].first?.said, "")
    }
    /// An old draft to the same friend in Bin doesn't hide a lost “send”.
    @MainActor func testAnOldCopyInBinHidesNothing() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory()); store.undoTime = .milliseconds(20)
        await store.open(sheet)
        XCTAssertTrue(store.data?.bin.contains { $0.item?.tab == .draft && $0.item?.said == "send" } == true, "there is an old one")
        store.sendDraft(try XCTUnwrap(store.data?[.draft].first)); try await Task.sleep(for: .milliseconds(300)); XCTAssertNil(store.notice)
        for r in 3...7 { await sheet.set("Draft", r, 3, "") }
        await store.refresh(); XCTAssertTrue(store.notice?.contains("Your reply: send") == true)
    }
    /// The browser version moves old rows to the Freezer in the very second you move something to Bin.
    @MainActor func testRowsThatMoveUpLoseNothing() async throws {
        for late in [false, true] { // Just before the copy lands, or right after it.
            let sheet = DemoSheet(), soba = Soba(backend: sheet)
            await sheet.fill("Bin", 2...1200) { ["2026-12-01 10:00 JST", "Old thing \($0)"] }
            let ask = try await soba.load()[.inbox][0]
            if !late { await sheet.beforeNextWrite { $0.moveUp("Bin", 2...701) } }
            if late { try await soba.moveToBin(ask); await sheet.moveUp("Bin", 2...701) } else {
                do { try await soba.moveToBin(ask); XCTFail("not sure where it landed, so the app stops") } catch { XCTAssertEqual((error as? SobaError)?.changed, true) }
                let still = try await soba.load()[.inbox]; XCTAssertEqual(still.first, ask, "not sure, so it stays")
                try await soba.moveToBin(ask)
            }
            let s = try await soba.load(), copies = s.bin.filter { $0.item?.cells == ask.cells }
            XCTAssertEqual(copies.count, 1); XCTAssertEqual(s.bin.count, 500); XCTAssertFalse(s[.inbox].contains(ask))
        }
        // While the app is open: the same things need you, the newest rows stay, and no note comes up.
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory()); store.undoTime = .milliseconds(20)
        await sheet.fill("Hall", 4...1300) { ["", "2026-12-01 10:00 JST", "Pipi", "Everyone", "Message \($0)"] }
        await sheet.fill("Bin", 2...1200) { ["2026-12-01 10:00 JST", "Old thing \($0)"] }
        await store.open(sheet)
        store.quick(try XCTUnwrap(store.data?[.inbox].first), "Blue bowl"); try await Task.sleep(for: .milliseconds(300))
        let needs = store.data?.needs
        await sheet.moveUp("Hall", 4...803); await sheet.moveUp("Bin", 2...701); await store.refresh()
        XCTAssertEqual(store.data?.needs, needs); XCTAssertNil(store.notice); XCTAssertTrue(store.problem.isEmpty)
        XCTAssertEqual(store.data?.hall.count, 497); XCTAssertTrue(store.data?.hall.contains { $0.text == "Message 1300" } == true)
        XCTAssertEqual(store.data?.bin.count, 499)
        let kept = (await sheet.tabs["In"] ?? []).at(6, 3); XCTAssertEqual(kept, "Blue bowl")
    }
    /// A very long Hall and Bin: we read only the newest rows, and nothing gets lost.
    @MainActor func testAVeryLongHallAndBinStaySmall() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        store.onlyNewest = true
        await sheet.fill("Hall", 4...50_000) { ["", "2026-12-27 10:00 JST", "Mochi", "Everyone", "Message \($0)"] }
        await sheet.fill("Bin", 2...3_000) { ["2026-12-27 10:00 JST", "Out | Your request: Wish \($0) | Agent’s answer: Ok | Your reply: (blank)"] }
        await store.open(sheet)
        XCTAssertEqual(store.data?.hall.last?.text, "Message 50000"); XCTAssertEqual(store.data?.hall.last?.row, 50_000)
        XCTAssertEqual(store.data?.bin.last?.row, 3_000); XCTAssertEqual(store.data?.older, ["Hall", "Bin"])
        let most = await sheet.mostRows; XCTAssertLessThan(most, 700)
        await store.refresh(); XCTAssertEqual(store.data?.hall.count, 200); XCTAssertEqual(store.data?.bin.count, 200)
        // New ones come in below, and “Show older” brings more.
        for i in 1...3 { _ = try await sheet.append(under: Area(tab: "Hall", row: 50_000, col: 2, rows: 1, cols: 4), ["2026-12-27 11:00 JST", "Tofu", "Everyone", "New \(i)"]) }
        await store.refresh(); XCTAssertEqual(store.data?.hall.last?.text, "New 3")
        await store.older("Hall"); XCTAssertEqual(store.data?.hall.count, 400); XCTAssertEqual(store.data?.bin.count, 200)
        // Move to Bin lands right below the newest one.
        try await Soba(backend: sheet).moveToBin(try XCTUnwrap(store.data?[.out].last))
        await store.refresh(); XCTAssertEqual(store.data?.bin.last?.row, 3_001)
        // The bros put the old rows in the Freezer. The app finds the end again.
        await sheet.fill("Bin", 2...3_001) { _ in ["", ""] }
        await store.refresh(); XCTAssertEqual(store.data?.bin, []); XCTAssertEqual(store.data?.older, ["Hall"]); XCTAssertEqual(store.problem, "")
        // Someone deletes old rows of Hall for good.
        await sheet.cut("Hall", to: 1_200)
        await store.refresh(); XCTAssertEqual(store.data?.hall.last?.text, "Message 1200"); XCTAssertEqual(store.problem, "")
        await store.refresh(); XCTAssertEqual(store.data?.hall.count, 400)
    }
    /// 7. Newer words can end an older question.
    func testANewerLineEndsAnOlderQuestion() {
        func out(_ answer: String) -> Item { Item(tab: .out, col: 3, cells: ["Hi", answer, ""]) }
        let ask = "Which one?\n— Yuzu\n\nPick one: small / big"
        XCTAssertEqual(out(ask).quick, ["small", "big"])
        let going = out(ask + "\n\n⏳ Got it: small! I build it now.\n— Tofu")
        XCTAssertTrue(going.stillGoing); XCTAssertFalse(going.needsYou); XCTAssertEqual(going.quick, [])
        let done = out(ask + "\n— Yuzu\n\n✅ Small it is. Done!\n— Tofu")
        XCTAssertTrue(done.needsYou); XCTAssertEqual(done.quick, [], "so you see “All done”")
        XCTAssertEqual(out("⏳ Small first.\n— Yuzu\n\nSmall is ready. And now?\nPick one: bigger / stop\n— Yuzu").quick, ["bigger", "stop"])
        XCTAssertEqual(Item(tab: .inbox, col: 3, cells: ["Tea?", "", "Pick one: yes / no\n✅ Got it.", ""]).quick, [])
    }

    func testTasksShowOnlyWhatIsLeft() async throws {
        let (_, soba) = make()
        let s = try await soba.load()
        XCTAssertEqual(s.openTasks.map(\.title), ["Build the demo app"], "done ones are not in the list")
        try await soba.setTask(s.openTasks[0], status: "Done")
        let after = try await soba.load()
        XCTAssertEqual(after.openTasks, [])
        XCTAssertEqual(after[.task].count, 2, "but nothing is lost in the sheet")
    }

    func testAskUsesFirstFreeColumnAndKeepsWordsPlain() async throws {
        let (sheet, soba) = make()
        try await soba.ask("  +1 for noodles  ")
        let out = await sheet.tabs["Out"]!
        XCTAssertEqual(out.at(3, 5), "+1 for noodles")
        XCTAssertEqual(out.at(3, 3), "Give me two easy lunch ideas.")
        do { try await soba.ask("  "); XCTFail() } catch {}
    }

    func testReplyStopsWhenTheSheetChanged() async throws {
        let (sheet, soba) = make()
        let item = try await soba.load()[.inbox][0]
        await sheet.set("In", 3, 3, "A new question")
        await changed { try await soba.reply(item, "A") }
        let said = await sheet.tabs["In"]!.at(6, 3)
        XCTAssertEqual(said, "")
    }

    func testReplyGoesInTheGoldBox() async throws {
        let (sheet, soba) = make()
        let s = try await soba.load()
        try await soba.reply(s[.inbox][0], "A")
        try await soba.reply(s[.out][0], "thanks")
        try await soba.reply(s[.draft][0], "send")
        let t = await sheet.tabs
        XCTAssertEqual([t["In"]!.at(6, 3), t["Out"]!.at(5, 3), t["Draft"]!.at(7, 3)], ["A", "thanks", "send"])
        do { try await soba.reply(s[.task][0], "x"); XCTFail() } catch {}
    }

    func testBinSavesTheWholeItemThenClearsOnlyThatColumn() async throws {
        let (sheet, soba) = make()
        let done = try await soba.load()[.task][1], new = await sheet.tabs["Bin"]!.count + 1
        try await soba.moveToBin(done)
        let t = await sheet.tabs
        XCTAssertEqual(t["Bin"]!.at(new, 2), "Task | What?: Water the plants | Priority: Low | Status: Done | Until: (blank) | Agent’s note: (blank)")
        XCTAssertEqual(t["Bin"]!.at(new, 1), Soba.stamp(ISO8601DateFormatter().date(from: "2026-12-26T11:00:00Z")!))
        XCTAssertEqual((3...7).map { t["Task"]!.at($0, 4) }, ["", "", "", "", ""])
        XCTAssertEqual(t["Task"]!.at(3, 3), "Build the demo app")
        XCTAssertEqual(t["Task"]!.at(3, 2), "💡  What?")
    }

    func testBinShowsATitleAndFindsWordsInside() async throws {
        func old(_ t: String) -> Binned { Binned(row: 2, when: "2026-12-26 19:49 JST", text: t) }
        // What the app saves can be read back, word for word.
        let sheet = DemoSheet(), soba = Soba(backend: sheet)
        for item in [try await soba.load()[.out][0], try await soba.load()[.draft][0], try await soba.load()[.inbox][0], try await soba.load()[.task][1]] {
            try await soba.moveToBin(item)
            let back = try await soba.load().bin.last
            XCTAssertEqual(back?.item?.tab, item.tab)
            XCTAssertEqual(back?.item?.cells, item.cells.map(\.trimmed))
            XCTAssertEqual(back?.title, item.title)
        }
        // The bros write it a little differently, and long words can hold a line like ours.
        let task = old("Task | What: Vote on a name | Priority: (blank) | Status: Done | Until: (blank) | Note: All said yes. | Moved to Bin by Udon.")
        XCTAssertEqual(task.item?.cells, ["Vote on a name", "", "Done", "", "All said yes. | Moved to Bin by Udon."], "nothing gets lost")
        XCTAssertEqual(old("In | What?: Tea?\n | Why?: It's cold. | How?: Write yes | no | Your reply: (blank; you said yes in the chat)").item?.cells, ["Tea?", "It's cold.", "Write yes | no", "(blank; you said yes in the chat)"])
        XCTAssertEqual(old("Out | Your request: Lunch? | Agent's answer: Soba. Why: it's good. | Your reply: ok").item?.cells, ["Lunch?", "Soba. Why: it's good.", "ok"])
        XCTAssertEqual(old("In | 💡  What?: Tea? | 🌱  Why?: It's cold. | 🛠️  How?: Write yes. | 💛  Your reply: yes").item?.cells, ["Tea?", "It's cold.", "Write yes.", "yes"], "labels with their emoji")
        // Saved in another way: you still see every word.
        let odd = old("Hall | Mochi to Everyone: good morning")
        XCTAssertNil(odd.item)
        XCTAssertEqual(odd.title, "Mochi to Everyone: good morning")
        XCTAssertEqual(old("Old note").title, "Old note")
        XCTAssertNil(old("Out | Your request: Half an item").item)
        // Search looks inside, but not at our own labels.
        let lunch = old("Out | Your request: What should I eat? | Agent’s answer: Something warm.\nTry the Lunch set near the station. | Your reply: ok")
        XCTAssertTrue(lunch.words.has("lunch"))
        XCTAssertFalse(lunch.words.has("your reply"))
        XCTAssertEqual(lunch.words.around("lunch"), "…warm. Try the Lunch set near the station. ok")
        XCTAssertNil(lunch.words.around("pizza"))
        XCTAssertEqual("Lunch first. \(String(repeating: "Then some more words. ", count: 9))".around("lunch"), "Lunch first. Then some more words. Then some more words. Then…")
    }

    func testDatesAreShort() {
        let short = { Soba.short($0, today: "2026-12-27") }
        XCTAssertEqual(short("2026-12-27 00:26 JST"), "00:26")
        XCTAssertEqual(short("2026-12-06 21:10 JST"), "Dec 6, 21:10")
        XCTAssertEqual(short("2025-12-26 21:10 JST"), "Dec 26 2025, 21:10")
        XCTAssertEqual(short("2026-12-26"), "Dec 26")
        XCTAssertEqual(short("yesterday"), "yesterday")
        XCTAssertEqual(short(""), "")
    }

    func testBinWritesNothingWhenTheItemChanged() async throws {
        let (sheet, soba) = make()
        let done = try await soba.load()[.task][1]
        await sheet.set("Task", 7, 4, "Wait, one more thing")
        await changed { try await soba.moveToBin(done) }
        let writes = await sheet.writes
        XCTAssertEqual(writes, 0)
    }

    func testYouCanDeleteOneThingFromBinForGood() async throws {
        let (sheet, soba) = make()
        let before = await sheet.tabs["Bin"]!, all = try await soba.load().bin, pot = try XCTUnwrap(all.first { $0.text.contains("big pot") })
        try await soba.wipe(pot)
        let after = await sheet.tabs["Bin"]!, left = try await soba.load().bin
        XCTAssertEqual(after.count, before.count, "every row keeps its place")
        for r in 1...before.count { XCTAssertEqual((1...2).map { after.at(r, $0) }, r == pot.row ? [pot.when, ""] : (1...2).map { before.at(r, $0) }, "row \(r)") }
        XCTAssertEqual(left, all.filter { $0 != pot }, "only a time isn't a finished thing any more")
        await changed { try await soba.wipe(pot) } // Two times? Then it's gone already.
    }
    /// The rows moved, or someone wrote there? Then other words never go, not even when they're the very same.
    func testDeletingNeverHitsOtherWords() async throws {
        typealias Work = @Sendable (isolated DemoSheet) -> Void
        let up: Work = { $0.moveUp("Bin", 2...2) }, down: Work = { $0.addRow("Bin", 2) }, time: Work = { $0.set("Bin", 23, 1, "2027-01-01 09:00 JST") }, words: Work = { $0.set("Bin", 23, 2, "New words") }
        func start() async throws -> (DemoSheet, Soba, Binned) { // Row 22, 23 and 24 say the very same thing. Only their times are different.
            let (sheet, soba) = make(); for r in 22...24 { await sheet.set("Bin", r, 2, "Task | What: Water the plants | Priority: Low | Status: Done | Until: (blank) | Note: Done") }
            return (sheet, soba, try await soba.load().bin.first { $0.row == 23 }!)
        }
        for (name, work) in [("up", up), ("down", down), ("time", time), ("words", words)] {
            for late in [false, true] { // Before the first look, or just before Google marks the box: nothing at all changes.
                let (sheet, soba, mine) = try await start(), (twin, _, _) = try await start(); await work(twin)
                if late { await sheet.beforeNextWrite(work) } else { await work(sheet) }
                await changed { try await soba.wipe(mine) }
                let now = await sheet.tabs["Bin"]!, want = await twin.tabs["Bin"]!; XCTAssertEqual(now, want, "\(name), \(late)")
            }
        }
        // The rows move between the mark and the end: it's still the right one that goes, and its twins stay.
        for (name, work, row) in [("up", up, 22), ("down", down, 24)] {
            let (sheet, soba, mine) = try await start(), (twin, _, _) = try await start(); await work(twin); await twin.set("Bin", row, 2, "")
            await sheet.beforeNextWrite { $0.beforeNextWrite(work) }
            try await soba.wipe(mine)
            let now = await sheet.tabs["Bin"]!, want = await twin.tabs["Bin"]!; XCTAssertEqual(now, want, name)
        }
        // Someone writes there between the mark and the end: their words stay.
        let (other, its, mine) = try await start(); await other.beforeNextWrite { $0.beforeNextWrite(words) }
        await changed { try await its.wipe(mine) }
        let box = await other.tabs["Bin"]!.at(23, 2); XCTAssertEqual(box, "New words")
        // The net drops right after the mark: all the words are still there, you never see the mark, and a second try takes them. No second mark comes behind the first one.
        let (sheet, soba, pot) = try await start(); await sheet.dropAfterNextWrite()
        do { try await soba.wipe(pot); XCTFail("no net") } catch { XCTAssertFalse((error as? SobaError)?.maybeSaved == true, "nothing can be gone yet") }
        await sheet.offline(false); let box2 = await sheet.tabs["Bin"]!.at(23, 2); XCTAssertTrue(box2.fits(" 🗑️ [0-9a-f]{8}$")); XCTAssertEqual(Soba.unmarked(box2), pot.text)
        let left = try await soba.load().bin.first { $0.row == 23 }!; XCTAssertEqual(left, pot)
        await sheet.beforeNextWrite { $0.beforeNextWrite { let b = $0.tabs["Bin"]!.at(23, 2); $0.set("Bin", 1, 9, b == Soba.unmarked(b) + b.suffix(" 🗑️ 12345678".count) && Soba.unmarked(b) == Soba.unmarked(Soba.unmarked(b)) ? "one mark" : b) } }
        try await soba.wipe(left); let note = await sheet.tabs["Bin"]!.at(1, 9); XCTAssertEqual(note, "one mark")
        let rows = try await soba.load().bin.map(\.row); XCTAssertFalse(rows.contains(23)); XCTAssertTrue(rows.contains(22) && rows.contains(24))
        // Google's search skips it, or it looks like a formula? Then it stays, and you hear it.
        for odd in [false, true] {
            let (sheet, soba) = make(); if odd { await sheet.set("Bin", 2, 2, "=1+1") } else { await sheet.stick() }
            let old = try await soba.load().bin[0]
            do { try await soba.wipe(old); XCTFail("it's still there") } catch { XCTAssertTrue((error as? SobaError)?.text.contains("still in Bin") == true, "\(error)") }
            let kept = try await soba.load().bin[0]; XCTAssertEqual(kept, old)
        }
    }
    /// Two things with the very same words and the very same time: nobody can tell them apart, so Soba takes neither and says why. (Sen)
    func testTwoThatAreJustTheSameBothStay() async throws {
        let (sheet, soba) = make(), words = "Task | What: Water the plants | Priority: Low | Status: Done | Until: (blank) | Note: Done", time = "2027-01-01 09:00 JST"
        for r in 22...23 { await sheet.set("Bin", r, 1, time); await sheet.set("Bin", r, 2, words) }
        func stays(_ old: Binned, _ want: [[String]], _ seen: [Binned] = [], line: UInt = #line) async throws {
            do { try await soba.wipe(old, seen: seen); XCTFail("one is gone", line: line) } catch { XCTAssertTrue((error as? SobaError)?.text.contains("tell them apart") == true, "\(error)", line: line) }
            let now = await sheet.tabs["Bin"]!; XCTAssertEqual(now, want, line: line)
        }
        let mine = try await soba.load().bin.first { $0.row == 23 }!; var bin = await sheet.tabs["Bin"]!; let writes = await sheet.writes
        try await stays(mine, bin); let after = await sheet.writes; XCTAssertEqual(after, writes, "it doesn't even try")
        // One of them has a mark from before? You don't see that, so they're still the same for you.
        await sheet.set("Bin", 22, 2, words + Soba.going + "1a2b3c4d"); bin = await sheet.tabs["Bin"]!; try await stays(mine, bin)
        // The second one comes in that very moment: then the first one gets its own words back.
        await sheet.set("Bin", 22, 1, "2027-01-01 08:00 JST"); await sheet.beforeNextWrite { $0.set("Bin", 22, 1, time) }; try await stays(mine, bin)
        // You saw two, and a bro moved one of them away a blink ago? Nobody knows if it was yours, so the other one stays, too.
        await sheet.set("Bin", 22, 1, time); let seen = try await soba.load().bin
        await sheet.set("Bin", 22, 1, ""); await sheet.set("Bin", 22, 2, ""); bin = await sheet.tabs["Bin"]!; try await stays(mine, bin, seen)
        await sheet.set("Bin", 22, 2, words)
        // Another time? Then it goes, and only that one.
        await sheet.set("Bin", 22, 1, "2027-01-01 08:00 JST"); try await soba.wipe(mine)
        let left = try await soba.load().bin.filter { $0.text == words }.map(\.row); XCTAssertTrue(left.contains(22) && !left.contains(23))
    }
    /// You deleted something, and your page says so at once. No net? Then it comes back.
    @MainActor func testDeletedFromBinIsGoneAtOnceAndNoNoteBringsItBack() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        await store.save("Your request: Buy eggs", show: { $0.ask("Buy eggs") }) { try await $0.ask("Buy eggs"); store.watch("Buy eggs") }
        await store.refresh()
        try await Soba(backend: sheet).moveToBin(try XCTUnwrap(store.data?[.out].first { $0.cells[0] == "Buy eggs" })); await store.refresh()
        let eggs = try XCTUnwrap(store.data?.bin.last); XCTAssertEqual(eggs.title, "Buy eggs")
        await store.wipe(eggs); XCTAssertEqual(store.toast?.text, "Deleted from Bin"); XCTAssertEqual(store.toast?.undo, false)
        await store.refresh()
        XCTAssertFalse(store.data?.bin.contains(eggs) == true); XCTAssertNil(store.notice, "you deleted it yourself, so it isn't lost")
        let old = try XCTUnwrap(store.data?.bin.first); await sheet.offline(true); await store.wipe(old)
        XCTAssertEqual(store.data?.bin.contains(old), true, "no net, so it's still there")
        await sheet.offline(false); let box = await sheet.tabs["Bin"]!.at(old.row, 2); XCTAssertEqual(box, old.text)
    }
    /// The answer to the last step gets lost: it's gone from Bin, and the phone isn't sure. No note brings the words back.
    @MainActor func testADeleteThatMayHaveWorkedBringsNothingBack() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        await store.save("Your request: Buy eggs", show: { $0.ask("Buy eggs") }) { try await $0.ask("Buy eggs"); store.watch("Buy eggs") }
        try await Soba(backend: sheet).moveToBin(try XCTUnwrap(store.data?[.out].first { $0.cells[0] == "Buy eggs" })); await store.refresh()
        let eggs = try XCTUnwrap(store.data?.bin.last); XCTAssertEqual(eggs.title, "Buy eggs")
        await sheet.beforeNextWrite { $0.beforeNextWrite { $0.dropAfterNextWrite() } }
        await store.wipe(eggs); XCTAssertEqual(store.toast?.text, SobaError.unsure().text)
        await sheet.offline(false); await store.refresh(); await store.refresh()
        let box = await sheet.tabs["Bin"]!.at(eggs.row, 2); XCTAssertEqual(box, "")
        XCTAssertNil(store.notice); XCTAssertFalse(store.data?.bin.contains { $0.row == eggs.row } == true)
    }
    /// The phone looks at the sheet in the middle of a delete: the one with the mark stays out of sight, and its twins don't.
    func testTheMarkNeverShows() async throws {
        let (sheet, soba) = make(), pot = try await soba.load().bin.first { $0.row == 23 }!
        for (words, want) in [("Hi 🗑️ 1a2b3c4d", "Hi"), ("Hi 🗑️ 1a2b3c4", "Hi 🗑️ 1a2b3c4"), ("Hi 🗑️ 1a2b3c4d!", "Hi 🗑️ 1a2b3c4d!"), ("Hi 🗑️ 1a2b3c4d\n", "Hi 🗑️ 1a2b3c4d\n"), ("🗑️ 1a2b3c4d", "🗑️ 1a2b3c4d")] { XCTAssertEqual(Soba.unmarked(words), want) }
        await sheet.set("Bin", 23, 2, pot.text + Soba.going + "1a2b3c4d"); await sheet.set("Bin", 24, 2, pot.text)
        var now = try await soba.load(); now.wipe(pot)
        XCTAssertFalse(now.bin.contains { $0.row == 23 }); XCTAssertTrue(now.bin.contains { $0.row == 24 && $0.text == pot.text })
    }
    /// You delete “Buy eggs” from Bin, and then you ask for eggs again. The deleted one is no sign that the new one arrived.
    @MainActor func testTheSameWordsAgainAfterADeleteAreStillLookedAfter() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        func ask() async { await store.save("Your request: Buy eggs", show: { $0.ask("Buy eggs") }) { try await $0.ask("Buy eggs"); store.watch("Buy eggs") }; await store.refresh() }
        func eggs() throws -> Item { try XCTUnwrap(store.data?[.out].first { $0.cells[0] == "Buy eggs" }) }
        await store.open(sheet); await ask()
        try await Soba(backend: sheet).moveToBin(try eggs()); await store.refresh()
        await store.wipe(try XCTUnwrap(store.data?.bin.last)); await store.refresh(); XCTAssertNil(store.notice)
        await ask(); XCTAssertNil(store.notice)
        await sheet.set("Out", 3, try eggs().col, "Buy milk"); await store.refresh() // Someone wrote over it.
        XCTAssertTrue(store.notice?.contains("Buy eggs") == true)
    }
    /// A delete that didn't work proves nothing. Are your words really gone? Then you still hear it.
    @MainActor func testADeleteThatFailedNeverHidesLostWords() async throws {
        for drops in [false, true] {
            let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
            await store.open(sheet)
            await store.save("Your request: Buy eggs", show: { $0.ask("Buy eggs") }) { try await $0.ask("Buy eggs"); store.watch("Buy eggs") }
            try await Soba(backend: sheet).moveToBin(try XCTUnwrap(store.data?[.out].first { $0.cells[0] == "Buy eggs" })); await store.refresh()
            let eggs = try XCTUnwrap(store.data?.bin.last), row = eggs.row; XCTAssertEqual(eggs.title, "Buy eggs"); XCTAssertNil(store.notice)
            // Written over, so your words are nowhere now. Or that happens just when the net drops at the mark, before anything can be gone.
            if drops { await sheet.beforeNextWrite { $0.set("Bin", row, 2, "Something else"); $0.dropAfterNextWrite() } } else { await sheet.set("Bin", row, 2, "Something else") }
            await store.wipe(eggs); XCTAssertNotEqual(store.toast?.text, SobaError.unsure().text)
            await sheet.offline(false); await store.refresh()
            XCTAssertTrue(store.notice?.contains("Buy eggs") == true, "the net drops: \(drops)")
        }
    }

    func testTaskChoices() async throws {
        let (sheet, soba) = make()
        try await soba.setTask(try await soba.load()[.task][0], status: "Waiting")
        try await soba.setTask(try await soba.load()[.task][0], priority: "")
        let t = await sheet.tabs
        XCTAssertEqual([t["Task"]!.at(4, 3), t["Task"]!.at(5, 3)], ["", "Waiting"])
    }

    func testYouCanChangeYourReplyButNotAfterSend() async throws {
        let (sheet, soba) = make()
        try await soba.reply(try await soba.load()[.inbox][0], "A")
        let old = try await soba.load()[.inbox][0]
        try await soba.reply(old, "B, please")
        await changed { try await soba.reply(old, "C") }
        var t = await sheet.tabs
        XCTAssertEqual(t["In"]!.at(6, 3), "B, please")
        try await soba.reply(try await soba.load()[.draft][0], "send")
        let sent = try await soba.load()[.draft][0]
        XCTAssertTrue(sent.sending)
        do { try await soba.reply(sent, "wait"); XCTFail() } catch {}
        t = await sheet.tabs
        XCTAssertEqual(t["Draft"]!.at(7, 3), "send")
    }

    func testYouCanChangeARequestUntilItIsAnswered() async throws {
        let (sheet, soba) = make()
        let out = try await soba.load()[.out]
        try await soba.rewrite(out[1], "Find a quiet tea place.")
        do { try await soba.rewrite(out[0], "x"); XCTFail() } catch {}
        let fresh = try await soba.load()[.out][1]
        await sheet.set("Out", 4, 4, "Try Kissa Blue!")
        await changed { try await soba.rewrite(fresh, "x") }
        let t = await sheet.tabs
        XCTAssertEqual([t["Out"]!.at(3, 3), t["Out"]!.at(3, 4)], ["Give me two easy lunch ideas.", "Find a quiet tea place."])
    }

    func testOpenButtonOnlyWhenAskedClearly() {
        func app(_ how: String, said: String = "") -> HelperApp? { Item(tab: .inbox, col: 3, cells: ["Help?", "", how, said]).app }
        XCTAssertEqual(app("1. Open Claude Code, the Mochi chat, and tap Allow."), .claude)
        XCTAssertEqual(app("Please open Codex and tap Allow"), .codex)
        XCTAssertEqual(app("open the ChatGPT app"), .chatgpt)
        XCTAssertNil(app("Write 1, 2 or 3.\n— Claude, with the bros"))
        XCTAssertNil(app("Open Soba on your iPhone"))
        XCTAssertNil(app("Open Claude", said: "ok"))
        XCTAssertTrue(HelperApp.allCases.allSatisfy { $0.link.scheme == "https" })
    }

    func testEveryItemIsOnHomeOnce() async throws {
        let (_, soba) = make()
        let s = try await soba.load()
        XCTAssertEqual(s.forYou.map(\.tab), [.inbox, .draft, .out])
        XCTAssertEqual(s.forYou.count + s.withTeam.count, s[.inbox].count + s[.draft].count + s[.out].count)
    }

    @MainActor func testUpdatesWaitWhileYouTypeOrTalk() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        await sheet.slowDown(.milliseconds(200))
        let refresh = Task { await store.refresh() }
        try await Task.sleep(for: .milliseconds(50))
        let box = UUID(); store.typing(true, by: box) // starts talking while an update is on its way
        await sheet.set("Out", 4, 4, "Try Kissa Blue!")
        let before = store.data
        await refresh.value
        XCTAssertEqual(store.data, before, "nothing changes under your voice")
        await store.quietRefresh()
        await store.cameBack()
        XCTAssertEqual(store.data, before)
        store.typing(false, by: box)
        XCTAssertEqual(store.data?[.out][1].cells[1], "Try Kissa Blue!")
    }

    @MainActor func testTwoQuickOnesAreBothSavedInOrder() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        store.undoTime = .seconds(60)
        await store.open(sheet)
        await sheet.slowDown(.milliseconds(30))
        let question = store.data!.forYou[0], answer = store.data!.forYou[2]
        store.quick(question, "Ok")
        store.finish(answer) // no waiting in between
        XCTAssertEqual(store.data?.forYou.map(\.tab), [.draft])
        let ok = await store.save("Your request: Tea?", show: { $0.ask("Tea?") }) { try await $0.ask("Tea?") }
        XCTAssertTrue(ok)
        let t = await sheet.tabs
        XCTAssertEqual(t["In"]!.at(6, 3), "Ok")
        XCTAssertEqual(t["Out"]!.at(3, 3), "Tea?", "the free spot is used after the move to Bin")
        XCTAssertEqual(t["Bin"]!.count, DemoSheet.sample["Bin"]!.count + 1)
        XCTAssertFalse(store.saving)
    }

    @MainActor func testAFailedOneComesBack() async throws {
        let memory = Self.memory(), sheet = DemoSheet(), store = Store(info: [:], memory: memory)
        store.undoTime = .milliseconds(50)
        await store.open(sheet)
        await sheet.offline(true)
        let answer = store.data!.forYou[2]
        store.finish(answer)
        XCTAssertFalse(store.data!.forYou.contains(answer))
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertTrue(store.data!.forYou.contains(answer), "back, with all its words")
        XCTAssertNotNil(store.toast)
        XCTAssertFalse(store.saving)
        XCTAssertNil(memory.string(forKey: "unsent"))
    }

    @MainActor func testASavedOneStaysEvenIfTheNextReadingFails() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        let q = store.data!.forYou[0]
        let ok = await store.save("Reply", show: { $0.said(q, "A") }) { soba in
            try await soba.reply(q, "A")
            await sheet.offline(true)
        }
        XCTAssertTrue(ok)
        XCTAssertEqual(store.data?[.inbox][0].said, "A")
    }

    /// On Home you can only say "Send it" when you see where it goes, every name, and all the words.
    func testReadFirst() {
        func draft(_ place: String, _ who: String, _ words: String = "Hi! See you at 10.") -> Bool { Item(tab: .draft, col: 3, cells: [place, who, words, "", ""]).readFirst }
        let team = (1...14).map { "demo.friend\($0)@example.com" }.joined(separator: ", ")
        XCTAssertFalse(draft("Email", "Demo Friend"))
        XCTAssertTrue(draft("Email", team), "you can't see all the names on the card")
        XCTAssertTrue(draft("", "Demo Friend"), "where does it go?")
        XCTAssertTrue(draft("Email", ""), "who gets it?")
        XCTAssertTrue(draft("Email. " + String(repeating: "From the second account. ", count: 8), "Demo Friend"))
        XCTAssertTrue(draft("Email", "Demo Friend", String(repeating: "A long story. ", count: 40)))
        XCTAssertTrue(Item(tab: .inbox, col: 3, cells: [String(repeating: "Is this OK? ", count: 20), "", "Write “yes” or “no”.", ""]).readFirst)
        XCTAssertFalse(Item(tab: .out, col: 3, cells: [String(repeating: "Please help. ", count: 20), "Done!", ""]).readFirst, "that's your own request")
    }
    /// The bros write in your language. Then a “which one?” still never gets a “yes” button, and “open Claude” still gets its button.
    func testQuestionsInKoreanAndJapanese() {
        func card(_ what: String, _ how: String) -> Item { Item(tab: .inbox, col: 3, cells: [what, "", how, ""]) }
        for (what, how) in [("어떤 표지로 할까요?", "사진 두 장을 봐 주세요."), ("표지", "마음에 드는 걸 알려 주세요."), ("언제가 좋아요?", ""),
                            ("どの表紙にしますか？", "写真を見てください。"), ("表紙", "好きなほうを教えてください。"), ("いつがいいですか？", "")] {
            XCTAssertEqual(card(what, how).quick, [], what)
        }
        for (what, how) in [("오늘 밤에 시작할까요?", "30분쯤 걸려요."), ("今夜始めてもいいですか？", "30分くらいです。")] { XCTAssertEqual(card(what, how).quick.count, 2, what) }
        XCTAssertEqual(card("어떤 표지로 할까요?", "Pick one: 파란 그릇 / 빨간 그릇").quick, ["파란 그릇", "빨간 그릇"])
        XCTAssertEqual(card("どの表紙にしますか？", "Pick one: 青い器 / 赤い器").quick, ["青い器", "赤い器"])
        for how in ["Claude를 열어 주세요.", "Claude 앱을 열고 사진을 봐 주세요.", "Claude 앱에서 “Yuzu” 채팅을 열어 주세요.", "Claudeを開いてください。", "Claudeアプリで「Tofu」のチャットを開いてください。", "Open Claude."] {
            XCTAssertEqual(card("표지", how).app, .claude, how)
        }
        for how in ["Claude를 열지 마세요.", "Claudeを開かないでください。", "Claudeを開いてはいけません。", "Claude가 답했어요.", "Don't open Claude."] { XCTAssertNil(card("표지", how).app, how) }
    }
    /// The browser's tests read the same list, so both apps show the same buttons.
    func testYesOrNoIsTheSameAsInTheBrowser() throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appending(path: "web/tests/quick.json")
        let list = try JSONDecoder().decode([String: [[String]]].self, from: Data(contentsOf: file))
        for (kind, count) in [("yes or no", 2), ("your own words", 0)] {
            for ask in try XCTUnwrap(list[kind]) { XCTAssertEqual(Item(tab: .inbox, col: 3, cells: [ask[0], "", ask[1], ""]).quick.count, count, ask.joined(separator: " ")) }
        }
    }
    func testBinFindsTheWordsYouSee() {
        let done = Binned(row: 2, when: "", text: "Task | What: Book a table | Priority: High | Status: Done | Until: (blank) | Agent’s note: Soba at 7")
        let korean = { ["Done": "완료", "High": "높음"][$0] ?? $0 }
        for find in ["완료", "높음", "Done", "done", "ｓｏｂａ", "table"] { XCTAssertTrue(done.has(find, shown: korean), find) }
        XCTAssertFalse(done.has("막힘", shown: korean)); XCTAssertFalse(done.has("완료"), "an English phone")
        // Only a task has these small words. In a request, “Done” is what somebody wrote.
        XCTAssertFalse(Binned(row: 3, when: "", text: "Out | Your request: Tea? | Agent’s answer: Done | Your reply: Done").has("완료", shown: korean))
        XCTAssertEqual("Tea and soba".around("ｓｏｂａ"), "Tea and soba")
    }
    /// A big step is never a button, in Korean and Japanese too. The words come from the browser version, so both apps show the same buttons.
    func testBigStepsInKoreanAndJapanese() {
        func quick(_ line: String) -> [String] { Item(tab: .inbox, col: 3, cells: ["Help?", "", "Pick one: " + line, ""]).quick }
        for big in ["送って", "送り返す", "払い戻す", "消し去る", "振り込む", "買いたい", "보낼게요", "보냅니다", "올려 주세요", "지워 주세요", "주문하기"] {
            XCTAssertEqual(quick("\(big) / あとで / 나중에"), ["あとで", "나중에"], big)
        }
        for small in ["見送る", "買い物リスト", "取り消し", "올리브 하나 더", "나중에", "あとで"] {
            XCTAssertEqual(quick("\(small) / はい"), [small, "はい"], small)
        }
        XCTAssertEqual(quick("はい／いいえ／あとで"), ["はい", "いいえ", "あとで"], "the wide slash")
        XCTAssertEqual(quick("「はい」 / 「いいえ」"), ["はい", "いいえ"])
    }
    func testTheMenuShowsWhatIsThereNow() {
        XCTAssertEqual(Soba.choices(Soba.statuses, "Waiting"), Soba.statuses)
        XCTAssertEqual(Soba.choices(Soba.statuses, ""), Soba.statuses + [""], "“Not set”, with its checkmark")
        XCTAssertEqual(Soba.choices(Soba.statuses, "On hold"), Soba.statuses + ["On hold"], "a word that a bro made up")
        XCTAssertEqual(Soba.choices(Soba.priorities + [""], ""), Soba.priorities + [""], "never two times")
    }
    func testOneTapReplies() {
        func quick(_ how: String) -> [String] { Item(tab: .inbox, col: 3, cells: ["Help?", "", how, ""]).quick }
        XCTAssertEqual(quick("Write 1, 2 or 3 in the gold box. Something else? Write “more ideas”. Not now? Write “stop”."), ["1", "2", "3", "more ideas"])
        XCTAssertEqual(quick("Type \"yes\" and I'll start. Tap “Sign in with Google”."), ["yes"])
        XCTAssertEqual(quick("Reply A or B"), ["A", "B"])
        XCTAssertEqual(quick("Tell me what you think."), [], "that needs your own words")
        XCTAssertEqual(quick("Please don't write “delete” yet. Look first."), [], "a warning is no button")
        XCTAssertEqual(quick("Write “yes” to keep it, or “no” to stop. Never write “delete”."), ["yes", "no"])
        XCTAssertEqual(quick("I'll do the rest and show you."), ["Go for it", "Not now"], "never two buttons that both mean yes")
        XCTAssertEqual(quick("I can start tonight. Never write “delete”.\n👉 Pick one: yes / no / later"), ["yes", "no", "later"])
        XCTAssertEqual(quick("Pick one: 1/9 / 1/16 / later"), ["1/9", "1/16", "later"], "a date keeps its slash")
        XCTAssertEqual(quick("Pick one: yes/no"), ["yes", "no"])
        XCTAssertEqual(quick("**Pick one:** “yes” / “no”"), ["yes", "no"], "no stars or quote marks on a button")
        XCTAssertEqual(quick("Pick one: 1/9/1/16"), [], "the same word twice: better no buttons than wrong ones")
        XCTAssertEqual(quick("Pick one: send / wait"), [], "for a big step you type the word yourself")
        XCTAssertEqual(quick("Write “delete” or “keep”."), [])
        XCTAssertEqual(quick("Pick one: yes"), [], "one answer is no choice")
        XCTAssertEqual(quick("Pick one: yes / no, and please also tell me the whole story"), [], "too long for a button")
        XCTAssertEqual(Item(tab: .inbox, col: 3, cells: ["Which color?", "", "", ""]).quick, [])
        // The buttons say it already, so the card doesn't say it twice. After your answer, all of How is there again.
        let how = "The room is free on both days.\n\nPick one: 1/9 / 1/16\n\n— Yuzu"
        XCTAssertEqual(Item(tab: .inbox, col: 3, cells: ["Which day?", "", how, ""]).how, "The room is free on both days.\n\n— Yuzu")
        XCTAssertEqual(Item(tab: .inbox, col: 3, cells: ["Which day?", "", how, "1/9"]).how, how)
        XCTAssertEqual(Item(tab: .inbox, col: 3, cells: ["Which day?", "", "Pick one: any day you like, or tell me more", ""]).how, "Pick one: any day you like, or tell me more")
        XCTAssertEqual(Item(tab: .out, col: 3, cells: ["Hi", "Yes", ""]).quick, [])
    }

    /// An answer that asks you something shows those answers, not only “All done”.
    func testAnswersInOutHaveOneTapRepliesToo() {
        func out(_ answer: String, _ said: String = "") -> Item { Item(tab: .out, col: 3, cells: ["Hi", answer, said]) }
        let asks = out("I'd make it tiny.\n\nPick one: yes, make it tiny / take the page out / leave it\n— Yuzu")
        XCTAssertEqual(asks.quick, ["yes, make it tiny", "take the page out", "leave it"])
        XCTAssertEqual(asks.how, "I'd make it tiny.\n\n— Yuzu")
        XCTAssertEqual(asks.cardWords, asks.how, "the buttons say it already")
        XCTAssertEqual(out("Write “yes” or “no”.").quick, [], "only a clear Pick one counts here")
        XCTAssertEqual(out("Want me to go on?").quick, [], "never a guess")
        XCTAssertEqual(out("Pick one: send / wait").quick, [], "for a big step you type the word yourself")
        XCTAssertEqual(out("Pick one: send / wait").how, "Pick one: send / wait", "no buttons, so you still see it")
        let film = "Watch it here.\n— Tofu\n\nPick one: Love it / Post it on X / Change something"
        for item in [out(film), Item(tab: .inbox, col: 3, cells: ["Our film is ready!", "", film, ""])] {
            XCTAssertEqual(item.quick, ["Love it", "Change something"], "the big step is no button, the others are")
            XCTAssertEqual(item.how, film, "one answer has no button, so you still see all of them")
        }
        XCTAssertEqual(out("Pick one: Send it / Delete it / Later").quick, [], "one answer alone is no choice")
        XCTAssertEqual(out("⏳ Working on it.\nPick one: yes / no").quick, [], "the team is still on it")
        let after = out("Pick one: yes / no", "yes")
        XCTAssertEqual(after.quick, [])
        XCTAssertEqual(after.how, "Pick one: yes / no", "after your answer you see all of it")
    }
    /// “All done” never shows while something is still open. It once did, under “⏳ Nothing is changed yet.”
    func testNotDoneYetNeverSaysAllDone() {
        func out(_ answer: String, _ said: String = "") -> Item { Item(tab: .out, col: 3, cells: ["Hi", answer, said]) }
        let open = out("I like it! My vote: yes.\n\n⏳ Nothing is changed yet. I'm asking the others.\n— Yuzu")
        XCTAssertTrue(open.stillGoing); XCTAssertFalse(open.needsYou)
        XCTAssertTrue(out("⏳ Cooking.").needsYou == false); XCTAssertTrue(out("⏳ Pick one: yes / no").stillGoing)
        XCTAssertTrue(out("It's ready! 🍜\n— Yuzu").needsYou); XCTAssertTrue(out("Tap the ⏳ to wait.").needsYou, "only in front of a line")
        XCTAssertTrue(out("⏳ Cooking.\n— Yuzu\n\nIt's ready! 🍜\n— Yuzu").needsYou, "the newest words count")
        XCTAssertTrue(out("It's ready!\n— Yuzu\n\n⏳ One more fix.\n— Mochi").stillGoing)
        let asks = out("Two ways.\n⏳ Not built yet.\nPick one: small / big"); XCTAssertEqual(asks.quick, ["small", "big"], "a question stays yours")
    }
    /// Some keyboards put a hidden letter after an emoji. “⏳” with it looks the same, and it has to mean the same.
    func testAHiddenLetterAfterAnEmojiChangesNothing() {
        func out(_ answer: String) -> Item { Item(tab: .out, col: 3, cells: ["Hi", answer, ""]) }
        for more in ["", "\u{FE0F}"] {
            let wait = "⏳" + more, done = "✅" + more
            for t in ["\(wait) Cooking.", "**\(wait) Cooking.**", "## \(wait) Cooking.", "Soon!\n\(wait) Cooking.\n— Yuzu"] {
                XCTAssertTrue(out(t).stillGoing, t); XCTAssertFalse(out(t).needsYou, t)
            }
            XCTAssertTrue(out("Tap the \(wait) to wait.").needsYou, "only in front of a line")
            XCTAssertEqual(out("Tea?\nPick one: yes / no\n— Yuzu").quick, ["yes", "no"])
            for t in ["\(wait) I make some.", "\(done) Here it is."] { XCTAssertEqual(out("Tea?\nPick one: yes / no\n— Yuzu\n\n\(t)").quick, [], t) }
        }
    }
    /// Two bros in one answer, and the first one signs at the end of a line. The browser has the same examples in web/tests/sheet.test.js.
    func testASignAtTheEndOfALineStaysWithItsAnswer() {
        func v(_ t: String) -> [Voice] { t.voices(["Pip", "Momo"]) }
        func pip(_ t: String) -> Voice { Voice(name: "Pip", text: t) }
        func momo(_ t: String) -> Voice { Voice(name: "Momo", text: t) }
        XCTAssertEqual(v("Sheet: yes. (Note: see you soon — Pip)\n\nSheet: yes.\n— Momo"), [pip("Sheet: yes. (Note: see you soon)"), momo("Sheet: yes.")])
        XCTAssertEqual(v("Sheet: yes. (Note: see you soon)\n— Pip\n\nSheet: yes.\n— Momo"), [pip("Sheet: yes. (Note: see you soon)"), momo("Sheet: yes.")])
        XCTAssertEqual(v("Yes. (Note:\nSee you soon — Pip)\n\nYes.\n— Momo\n\nPick one: a / b"), [pip("Yes. (Note:\nSee you soon)"), momo("Yes.\n\nPick one: a / b")])
        XCTAssertEqual(v("Yes — Pip 🍜\r\n\r\nSheet: yes.\r\n— Momo"), [pip("Yes"), momo("Sheet: yes.")])
        XCTAssertEqual(v("One.\n\nTwo.\nThree. — **pip**\n  \nFour.\nFive. – Momo"), [pip("One.\n\nTwo.\nThree."), momo("Four.\nFive.")])
        for heart in ["❤️", "❤", "👨‍🍳", "👍🏽"] { XCTAssertEqual(v("Yes — Pip \(heart)\n\nMore.\n— Momo"), [pip("Yes"), momo("More.")], heart) }
        // A name in the middle is still part of the words.
        XCTAssertEqual(v("I asked — Pip\n\n— Momo"), [momo("I asked — Pip")])
        XCTAssertEqual(v("I asked — Pip\n\nAnd then?"), [Voice(text: "I asked — Pip\n\nAnd then?")])
        for t in ["I asked — Pip said yes.", "I asked — Pip\nsaid yes.", "Who was it — Pip?", "Thanks — Somebody"] {
            XCTAssertEqual(v(t + "\n\nHere is the rest.\n— Momo"), [momo(t + "\n\nHere is the rest.")], t)
        }
        // A list keeps its names.
        for gap in ["\n", "\n\n"] {
            let list = "• Soup — Pip\n\n• Tea — Momo" + gap + "All good."
            XCTAssertEqual(v(list + "\n— Momo"), [momo(list)])
        }
        for start in ["- ", "* ", "+ ", "– ", "— ", "1. ", "12) ", "  - [x] ", "> * ", "▪ ", "▪\u{FE0F} ", "1\u{FE0F}\u{20E3} ", "2\u{20E3}", "🔟 ", "① ", "⑳", "・", "> ・ "] {
            let list = "Menu:\n" + start + "Soup — **Pip**\n\nAll good."
            XCTAssertEqual(v(list + "\n— Momo\n\nAnother idea.\n— Pip"), [momo(list), pip("Another idea.")], start)
        }
        for start in ["✅", "⬜", "👉"] { for more in ["", "\u{FE0F}"] {
            let list = start + more + " Soup — Pip\n\nOk"
            XCTAssertEqual(v(list + "\n— Momo"), [momo(list)], start)
        } }
        XCTAssertEqual(v("🍜 Soup — Pip\n\nOk\n— Momo"), [pip("🍜 Soup"), momo("Ok")], "another emoji is no list")
        // A smiley doesn't close the bracket of a note.
        for (line, words) in [("Fine :) (see — Pip)", "Fine :) (see)"), ("Fine (see (details) — Pip)", "Fine (see (details))"),
                              ("Fine :) (see (details — Pip))", "Fine :) (see (details))"), ("Fine (done) — Pip)", "Fine (done)"),
                              // Japanese has wide brackets, and some people mix them.
                              ("はい（メモ — Pip）", "はい（メモ）"), ("はい（メモ（一つ）と、 — Pip）🍜", "はい（メモ（一つ）と、）"), ("はい（済み） — Pip）", "はい（済み）"),
                              ("はい（メモ (note — Pip)）", "はい（メモ (note)）"), ("はい（メモ — Pip)", "はい（メモ)")] {
            XCTAssertEqual(v(line), [pip(words)], line)
            XCTAssertEqual(v(line + "\n\nAll good.\n— Momo"), [pip(words), momo("All good.")], line)
        }
    }
    /// The last line “— Name” says who wrote it. Only a bro's name counts.
    func testSignsSayWhoWroteIt() {
        let bros = ["Mochi", "Tofu", "Pipi", "Sen"]
        func v(_ t: String) -> [Voice] { t.voices(bros) }
        XCTAssertEqual(v("Try soba!\n— Pipi"), [Voice(name: "Pipi", text: "Try soba!")])
        XCTAssertEqual(v("Try soba!\n\n– mochi 🍡\n"), [Voice(name: "Mochi", text: "Try soba!")], "an emoji, a short dash or small letters are fine")
        XCTAssertEqual(v("Try soba! — Tofu"), [Voice(name: "Tofu", text: "Try soba!")], "at the very end it may follow the words")
        XCTAssertEqual(v("Tea.\n— Pipi\n\nOr coffee?\n— Tofu"), [Voice(name: "Pipi", text: "Tea."), Voice(name: "Tofu", text: "Or coffee?")], "two bros, two parts")
        XCTAssertEqual(v("Tea.\n— Pipi\n\nCoffee."), [Voice(name: "Pipi", text: "Tea."), Voice(text: "Coffee.")], "no sign, no guess")
        XCTAssertEqual(v("Yes!\n— Sen\n\nPick one: tea / coffee"), [Voice(name: "Sen", text: "Yes!\n\nPick one: tea / coffee")], "the choices belong to the bro above")
        // These are no signs.
        for t in ["Tea.", "Be yourself.\n— Oscar Wilde", "I'll ask — Tofu\nknows it.", "Ask one:\n- Mochi\n- Tofu", "Tea.\n— Sensei", "Tea.\n— Mochi and Tofu"] { XCTAssertEqual(v(t), [Voice(text: t)], t) }
        XCTAssertEqual("Tea.\n— Pipi".voices([]), [Voice(text: "Tea.\n— Pipi")])
        XCTAssertEqual(v(" \n"), [])
        XCTAssertEqual(v("— Pipi"), [], "a sign alone says nothing")
        // Not one word gets lost.
        let long = "One\n\n  Two — three\n— Pipi\nFour"
        XCTAssertEqual(v(long).map(\.text), ["One\n\n  Two — three", "Four"])
    }
    func testAQuestionShowsWhoAsks() {
        let bros = ["Mochi", "Tofu"]
        let ask = Item(tab: .inbox, col: 3, cells: ["Tea?", "It's cold.", "Pick one: yes / no\n— Mochi", ""]).signed(bros)
        XCTAssertEqual(ask.name, "Mochi"); XCTAssertEqual(ask.cells[2], "", "the buttons say the rest")
        XCTAssertNil(Item(tab: .inbox, col: 3, cells: ["Tea?", "It's cold. — Tofu", "Say yes. — Mochi", ""]).signed(bros).name, "two names: no guess")
        // The words you send stay exactly as they are.
        let draft = Item(tab: .draft, col: 3, cells: ["Email", "Ann", "See you!\n— Mochi", "You asked.\n— Tofu", ""]).signed(bros)
        XCTAssertEqual(draft.name, "Tofu"); XCTAssertEqual(draft.cells[2], "See you!\n— Mochi")
    }

    func testEveryWishKeepsItsOwnTopping() {
        let six = (2...7).map { Topping(row: $0).kind }
        XCTAssertEqual(Set(six).count, 6, "neighbors never look alike")
        XCTAssertEqual(Topping(row: 8).kind, six[0]); XCTAssertEqual(Topping(row: 3).kind, six[1], "the same row, the same topping")
        XCTAssertEqual(Topping(row: 0).kind, .egg, "never a crash")
    }
    func testCustomShowsYourWishesAndMayBeMissing() async throws {
        let (sheet, soba) = make()
        let two = try await soba.load().custom
        XCTAssertEqual(two.map(\.text).last, "Short answers, please"); XCTAssertEqual(two.count, 2)
        await sheet.set("Custom", 5, 1, "2026-12-27 10:00 JST")
        let same = try await soba.load().custom
        XCTAssertEqual(same.count, 2, "a time without a wish is nothing")
        // An older sheet still has your full words in column C. The wish is the one short line.
        await sheet.set("Custom", 2, 3, "Please call me Captain from now on.")
        let long = try await soba.load().custom
        XCTAssertEqual(long, two)
        // The same order as in the sheet: a new wish comes last, and the empty row before it is no card.
        await sheet.set("Custom", 6, 2, "More tea")
        let three = try await soba.load().custom
        XCTAssertEqual(three.map(\.text), two.map(\.text) + ["More tea"]); XCTAssertEqual(three.map(\.row), [2, 3, 6])
        // An older sheet has no Custom. Everything else still opens.
        var old = DemoSheet.sample; old["Custom"] = nil
        let s = try await Soba(backend: DemoSheet(old)).load()
        XCTAssertEqual(s.custom, []); XCTAssertEqual(s.needs, 3); XCTAssertFalse(s.bin.isEmpty)
        old["Hall"] = nil
        do { _ = try await Soba(backend: DemoSheet(old)).load(); XCTFail("Hall must be there") } catch {}
    }
    func testBookHasChaptersAndMayBeMissing() async throws {
        let (sheet, soba) = make()
        var s = try await soba.load()
        XCTAssertEqual(s.chapters().map(\.name), ["Party", "Good to know"]); XCTAssertEqual(s.chapters()[0].pages.count, 2)
        XCTAssertEqual(s.chapters("POT").flatMap(\.pages).map(\.title), ["The noodle party"]); XCTAssertEqual(s.chapters("zzz"), [])
        XCTAssertEqual(s.book[0].hint, "You picked Jan 9."); XCTAssertEqual(Leaf(row: 2, chapter: "", title: "", text: "\n", from: "").hint, "")
        // A later row of the same chapter lands in it, and half-empty rows never look broken.
        await sheet.set("Book", 5, 1, "party "); await sheet.set("Book", 5, 2, "Music")
        await sheet.set("Book", 6, 3, "Just words"); await sheet.set("Book", 7, 1, "Only a chapter")
        s = try await soba.load()
        XCTAssertEqual(s.chapters().map(\.name), ["Party", "Good to know", "More"]); XCTAssertEqual(s.chapters()[0].pages.map(\.title).last, "Music")
        XCTAssertEqual(s.chapters()[2].pages.map(\.title), ["A page"])
        // Each new tab can be missing alone.
        for gone in [["Book"], ["Custom"], ["Book", "Custom"]] {
            var old = DemoSheet.sample; for t in gone { old[t] = nil }
            let s = try await Soba(backend: DemoSheet(old)).load()
            XCTAssertEqual(s.book.isEmpty, gone.contains("Book")); XCTAssertEqual(s.custom.isEmpty, gone.contains("Custom")); XCTAssertEqual(s.needs, 3); XCTAssertFalse(s.bin.isEmpty)
        }
    }
    func testMakeMyBookOnlyAsksAndLeavesBinAlone() async throws {
        let (sheet, soba) = make()
        let before = await sheet.tabs["Bin"]
        var s = try await soba.load(); XCTAssertFalse(s.bookOnItsWay)
        try await soba.ask(Soba.bookWish)
        s = try await soba.load(); XCTAssertTrue(s.bookOnItsWay)
        let after = await sheet.tabs["Bin"]; XCTAssertEqual(before, after)
        let col = try XCTUnwrap(s[.out].first { $0.cells[0] == Soba.bookWish }).col
        await sheet.set("Out", 4, col, "⏳ I'm on it! — Mochi"); s = try await soba.load(); XCTAssertTrue(s.bookOnItsWay)
        await sheet.set("Out", 4, col, "Your Book is ready! — Mochi"); s = try await soba.load(); XCTAssertFalse(s.bookOnItsWay)
        // The browser version, or an older app, may ask with a few more words.
        await sheet.set("Out", 4, col, "")
        for words in ["Please make my Book 📖 Write the good parts of Bin in it, then move the old things to the Freezer.", "Please make my Book", " please make my book!\n", "Make my Book."] { // You can write it yourself, too.
            await sheet.set("Out", 3, col, words); s = try await soba.load(); XCTAssertTrue(s.bookOnItsWay, words)
        }
        for words in ["Please make my booking for Friday", "Please make my Book page about food shorter", "Who can make my Book?"] {
            await sheet.set("Out", 3, col, words); s = try await soba.load(); XCTAssertFalse(s.bookOnItsWay, words)
        }
    }
    func testBinButtonsCoverEverything() {
        func kind(_ t: String) -> Binned.Kind { Binned(row: 2, when: "", text: t).kind }
        XCTAssertEqual(kind("In | What?: Tea? | Why?: Cold. | How?: Yes or no. | Your reply: yes"), .question)
        XCTAssertEqual(kind("Out | Your request: Tea | Agent’s answer: Here! | Your reply: ok"), .request)
        XCTAssertEqual(kind("Task | What?: Tea | Priority: Low | Status: Done | Until: (blank) | Agent’s note: (blank)"), .task)
        XCTAssertEqual(kind("Draft | Where?: Email | Who?: Ann | What?: Hi | Why?: You asked. | Your reply: send"), .draft)
        XCTAssertEqual(kind("Hall | Mochi: hi"), .other)
        XCTAssertEqual(kind("Custom | Wish: Call me Captain"), .other)
    }

    /// A note rings once for something new, and never says what it is.
    @MainActor func testANoteOnlyForSomethingNew() async throws {
        let memory = Self.memory(), sheet = DemoSheet(), store = Store(info: [:], memory: memory)
        let first = await store.look(sheet), again = await store.look(sheet)
        XCTAssertEqual(first, "3 things for you 🍜"); XCTAssertNil(again, "no second note for the same things")
        await sheet.set("Out", 4, 4, "⏳ Looking.")
        let cooking = await store.look(sheet)
        XCTAssertNil(cooking, "the team is still on it")
        await sheet.set("Out", 4, 4, "The Blue Door is quiet.")
        let answer = await store.look(sheet)
        XCTAssertEqual(answer, "4 things for you 🍜")
        await sheet.set("Out", 4, 4, "The Blue Door is very quiet.")
        let edited = await store.look(sheet)
        XCTAssertNil(edited, "a small fix doesn't ring")
        await sheet.set("Out", 5, 4, "And with tea?")
        _ = await store.look(sheet)
        await sheet.set("Out", 5, 4, "")
        let next = await store.look(sheet)
        XCTAssertEqual(next, "4 things for you 🍜", "a new answer after your reply rings again")
        await sheet.offline(true)
        let off = await store.look(sheet)
        XCTAssertNil(off)
        let kept = memory.stringArray(forKey: "known") ?? []
        XCTAssertEqual(kept.count, 4); XCTAssertTrue(kept.allSatisfy { $0.count == 64 }, "codes, never your words")
        let writes = await sheet.writes
        XCTAssertEqual(writes, 0, "it only looks")
    }

    func testABigStepIsNeverAButtonInOtherLanguagesToo() {
        func quick(_ word: String) -> [String] { Item(tab: .out, col: 3, cells: ["Hi", "Pick one: \(word) / Later", ""]).quick }
        for word in ["Send it", "Sent", "re-send", "Erase all", "Buying", "ｄｅｌｅｔｅ", "送信する", "削除", "払って", "分享", "删除", "보내기", "Envíalo", "Compartir", "Supprimer", "Löschen", "Hapus", "Gönder", "Xoá", "Отправить", "ส่งเลย", "हटाओ", "احذف"] { XCTAssertEqual(quick(word), [], word) }
        for word in ["Yes", "Good plan", "Hide them", "Empty it right away", "Cold soba", "Sunday", "Payday", "Blue Door", "はい", "あとで", "Company picnic"] { XCTAssertEqual(quick(word), [word, "Later"], word) }
    }
    func testHelpIsShortAndHasNoSheetWords() {
        XCTAssertEqual(Help.all.count, 8)
        for h in Help.all {
            XCTAssertLessThan(h.text.count, 100)
            for line in h.text.split(whereSeparator: { ".?!".contains($0) }) { XCTAssertLessThan(line.count, 50, "too long: \(line)") }
            for word in ["row", "column", "cell", "spreadsheet"] { XCTAssertFalse(h.text.lowercased().split { !$0.isLetter }.contains(Substring(word))) }
        }
    }

    func testShortWords() {
        XCTAssertNil("Hello".short(10, lines: 2))
        let long = String(repeating: "word ", count: 40)
        XCTAssertEqual(long.short(22, lines: 5), "word word word word…")
        XCTAssertNotNil(String(repeating: "a long enough line here\n", count: 9).short(500, lines: 5))
    }

    @MainActor func testSavingWorksDuringARefresh() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        await sheet.slowDown(.milliseconds(100))
        let refresh = Task { await store.refresh() }
        try await Task.sleep(for: .milliseconds(30))
        let ok = await store.save("Sent") { try await $0.ask("Noodles?") }
        await refresh.value
        XCTAssertTrue(ok)
        XCTAssertEqual(store.data?[.out].last?.cells[0], "Noodles?", "an older reading never wins")
    }
    @MainActor func testASlowReadingDoesNotBlockTheNextPage() async throws {
        let slow = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(slow)
        await slow.slowDown(.milliseconds(400))
        let old = Task { await store.refresh() }
        try await Task.sleep(for: .milliseconds(50))
        await store.leave()
        await store.openDemo()
        XCTAssertNotNil(store.data, "the next page is there right away")
        await old.value
        XCTAssertNotNil(store.data, "the late answer changes nothing")
    }

    func testStampUsesTheRightTimeZone() {
        let moment = ISO8601DateFormatter().date(from: "2026-12-26T11:00:00Z")!
        func stamp(_ zone: String) -> String { Soba.stamp(moment, zone: TimeZone(identifier: zone)!) }
        XCTAssertEqual(stamp("Asia/Tokyo"), "2026-12-26 20:00 JST")
        XCTAssertTrue(stamp("Europe/Paris").hasPrefix("2026-12-26 12:00 "))
        XCTAssertEqual(make().1.stamp(), Soba.stamp(moment), "the phone's own zone")
        for z in ["JST", "UTC", "GMT+1", "GMT+5:30", "PST"] { XCTAssertEqual("2026-12-26 20:00 \(z)".withoutZone, "2026-12-26 20:00", z) }
        XCTAssertEqual("2026-12-26".withoutZone, "2026-12-26")
    }

    func testNoCopyOfYourSheetStaysInTheFiles() {
        XCTAssertEqual(URLCache.shared.diskCapacity, 0)
        XCTAssertEqual(URLCache.shared.memoryCapacity, 0)
    }
    func testAreasAndEscaping() {
        XCTAssertEqual(Area(tab: "In", row: 3, col: 27, rows: 4, cols: 1).a1, "'In'!AA3:AA6")
        XCTAssertEqual(Area.letters(702), "ZZ")
        XCTAssertEqual(Area.letters(703), "AAA")
        XCTAssertEqual(GoogleSheets.escape("'In'!A1 +ü"), "%27In%27%21A1%20%2B%C3%BC")
    }

    func testSignInHelpers() {
        // The worked example from RFC 7636.
        XCTAssertEqual(GoogleAuth.challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
        let auth = GoogleAuth(clientID: "123-abc.apps.googleusercontent.com")
        XCTAssertTrue(auth.ready)
        XCTAssertEqual(auth.scheme, "com.googleusercontent.apps.123-abc")
        XCTAssertFalse(GoogleAuth(clientID: "").ready)
        XCTAssertNotEqual(GoogleAuth.random(48), GoogleAuth.random(48))
    }

    @MainActor func testUndoWritesNothing() async throws {
        let sheet = DemoSheet(), store = Store(info: [:])
        store.undoTime = .milliseconds(150)
        await store.open(sheet)
        let done = store.data![.task][1]
        store.soon("Moving", done: "Saved", show: { $0.remove(done) }) { try await $0.moveToBin(done) }
        XCTAssertEqual(store.data?[.task].count, 1, "it goes away at once")
        store.undo()
        XCTAssertEqual(store.data?[.task].count, 2, "and comes back")
        try await Task.sleep(for: .milliseconds(400))
        var writes = await sheet.writes
        XCTAssertEqual(writes, 0)
        XCTAssertFalse(store.saving)
        store.soon("Moving", done: "Saved", show: { $0.remove(done) }) { try await $0.moveToBin(done) }
        try await Task.sleep(for: .milliseconds(600))
        writes = await sheet.writes
        XCTAssertEqual(writes, 1)
        XCTAssertEqual(store.data?[.task].count, 1)
    }

    @MainActor func testLeavingTheAppSavesRightAway() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        store.undoTime = .seconds(60)
        await store.open(sheet)
        let draft = store.data![.draft][0]
        store.soon("Sending", done: "Sent") { try await $0.reply(draft, "send") }
        await store.wentAway()
        let said = await sheet.tabs["Draft"]!.at(7, 3)
        XCTAssertEqual(said, "send")
        XCTAssertFalse(store.saving)
        XCTAssertNil(store.notice)
    }

    /// Signing out means stop. The card is back next time, and nothing goes out by itself.
    @MainActor func testSigningOutStopsATapYouCanUndo() async throws {
        let memory = Self.memory(), sheet = DemoSheet(), store = Store(info: [:], memory: memory)
        store.undoTime = .milliseconds(150)
        await store.open(sheet)
        let draft = store.data![.draft][0]
        store.sendDraft(draft)
        XCTAssertEqual(store.toast?.undo, true)
        await store.leave()
        XCTAssertEqual(store.phase, .welcome)
        XCTAssertTrue(store.problem.contains("your last tap stopped"))
        XCTAssertFalse(store.problem.contains(draft.cells[1]), "no name on the page of someone who is signed out")
        XCTAssertNil(store.notice); XCTAssertNil(memory.string(forKey: "unsent"))
        try await Task.sleep(for: .milliseconds(300))
        let said = await sheet.tabs["Draft"]!.at(7, 3)
        XCTAssertEqual(said, "", "nothing goes out later, too")
        await store.open(sheet)
        XCTAssertTrue(store.data![.draft].contains { $0.id == draft.id && !$0.said.filled }, "the card is back")
        XCTAssertNil(store.notice)
    }
    /// Miso's save fails after signing out. Taro signs in next on the same phone, and sees none of Miso's words.
    @MainActor func testTheNextPersonNeverSeesYourWords() async throws {
        let memory = Self.memory(), miso = DemoSheet(), store = Store(info: [:], memory: memory)
        await store.open(miso)
        await miso.slowDown(.milliseconds(150))
        let last = Task { await store.save("Your request: Miso's secret") { try await $0.ask("Miso's secret") } }
        try await Task.sleep(for: .milliseconds(30))
        await miso.signOut()
        let out = Task { await store.leave() }
        try await Task.sleep(for: .milliseconds(30))
        XCTAssertNil(memory.string(forKey: "unsent"), "also when the app stops right now")
        await out.value; let ok = await last.value
        XCTAssertFalse(ok); XCTAssertNil(store.notice); XCTAssertNil(memory.string(forKey: "unsent"))
        XCTAssertFalse(store.problem.isEmpty); XCTAssertFalse(store.problem.contains("secret"))
        store.giveBack("Miso's secret"); store.putBack("Miso's secret", "ask", "")
        await store.open(DemoSheet())
        XCTAssertNotNil(store.data); XCTAssertNil(store.notice); XCTAssertNil(store.words["ask"]); XCTAssertEqual(store.problem, "")
        for later in [store, Store(info: [:], memory: memory)] { await later.open(DemoSheet()); XCTAssertNil(later.notice) }
    }
    /// Google ended Miso's sign-in by itself, with a save on its way and half words in a box. Nobody sees any of them again, and you only hear that something is missing.
    @MainActor func testAnEndedSignInLeavesNoWords() async throws {
        let memory = Self.memory(), miso = DemoSheet(), store = Store(info: [:], memory: memory)
        await store.open(miso)
        store.words["ask"] = "Half a secret"; store.versions["ask"] = ""; store.giveBack("An old secret")
        await miso.slowDown(.milliseconds(150))
        let last = Task { await store.save("Your request: Miso's secret") { try await $0.ask("Miso's secret") } }
        try await Task.sleep(for: .milliseconds(30))
        XCTAssertTrue(memory.string(forKey: "unsent")?.contains("secret") == true)
        await miso.signOut()
        let ok = await last.value
        XCTAssertFalse(ok); XCTAssertEqual(store.phase, .welcome)
        XCTAssertTrue(store.words.isEmpty); XCTAssertTrue(store.versions.isEmpty)
        XCTAssertNil(store.notice); XCTAssertNil(memory.string(forKey: "unsent"))
        XCTAssertTrue(store.problem.contains("weren’t saved")); XCTAssertFalse(store.problem.contains("secret"))
        store.putBack("Miso's secret", "ask", ""); store.giveBack("Miso's secret") // A box that closes late.
        XCTAssertTrue(store.words.isEmpty); XCTAssertNil(store.notice); XCTAssertNil(memory.string(forKey: "unsent"))
        for next in [store, Store(info: [:], memory: memory)] {
            await next.open(DemoSheet())
            XCTAssertNotNil(next.data); XCTAssertNil(next.notice); XCTAssertTrue(next.words.isEmpty); XCTAssertEqual(next.problem, "")
        }
    }
    /// The app was closed with something unsaved, and Google ends the sign-in before it opens again.
    @MainActor func testOldWordsAreGoneAfterARestartToo() async throws {
        let memory = Self.memory(), sheet = DemoSheet()
        func leaveSome() { memory.set("Your request: Miso's secret", forKey: "unsent") }
        leaveSome(); await sheet.signOut()
        let ended = Store(info: [:], memory: memory); await ended.open(sheet)
        XCTAssertEqual(ended.phase, .welcome); XCTAssertTrue(ended.problem.contains("weren’t saved")); XCTAssertFalse(ended.problem.contains("secret"))
        XCTAssertNil(ended.notice); XCTAssertNil(memory.string(forKey: "unsent"))
        leaveSome()
        let out = Store(info: [:], memory: memory); await out.start() // Nobody is signed in.
        XCTAssertEqual(out.phase, .welcome); XCTAssertTrue(out.problem.contains("weren’t saved")); XCTAssertNil(memory.string(forKey: "unsent"))
        leaveSome()
        let new = Store(info: [:], memory: memory); await new.signIn { XCTAssertNil(memory.string(forKey: "unsent"), "gone before Google is asked") ; throw CancellationError() }
        await new.open(DemoSheet()); XCTAssertNil(new.notice)
        leaveSome()
        let same = Store(info: [:], memory: memory); await same.open(DemoSheet())
        XCTAssertTrue(same.notice?.contains("Miso's secret") == true, "still signed in? Then it's still you, and nothing gets lost")
    }
    /// A tap you can still undo stops, so it never goes out with the next person's sign-in.
    @MainActor func testAnEndedSignInStopsATapYouCanUndo() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory()); var went = false
        await store.open(sheet); store.undoTime = .milliseconds(100)
        store.soon("Telling the team to send it") { _ in await MainActor.run { went = true } }
        await sheet.signOut(); await store.refresh()
        XCTAssertEqual(store.phase, .welcome); XCTAssertTrue(store.problem.contains("weren’t saved"))
        await store.open(DemoSheet())
        try await Task.sleep(for: .milliseconds(250))
        XCTAssertFalse(went); XCTAssertNil(store.notice)
    }
    /// A slow save fails only after Google ended the sign-in. The next sign-in waits for it, so it never goes out for someone else.
    @MainActor func testANewSignInWaitsForAnOldSave() async throws {
        let miso = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(miso)
        await miso.slowDown(.milliseconds(300))
        let last = Task { await store.save("Your request: Miso's secret") { try await $0.ask("Miso's secret") } }
        try await Task.sleep(for: .milliseconds(30))
        await miso.signOut()
        var endedFirst = false
        await store.signIn { endedFirst = store.failed == 1; throw CancellationError() } // A made-up sign-in that you close again.
        _ = await last.value; XCTAssertTrue(endedFirst, "the old save ends before Google is asked"); XCTAssertNil(store.notice)
        await store.open(DemoSheet())
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertNil(store.notice); XCTAssertTrue(store.words.isEmpty)
    }
    /// A whole visit with everything in it: a saved request, a slow look, half words, a tap you can still undo. Then the next person signs in. Nothing old runs on, and no old word is left, also not in the phone's memory.
    @MainActor func testANewVisitStartsClean() async throws {
        for byGoogle in [false, true] {
            let memory = Self.memory(), miso = DemoSheet(), taro = DemoSheet(), store = Store(info: [:], memory: memory); var went = false
            await store.open(miso); store.undoTime = .milliseconds(400)
            let ok = await store.save("Your request: secret one") { try await $0.ask("secret one") }
            XCTAssertTrue(ok); store.watch("secret one")
            store.rememberSeen()
            store.words["ask"] = "secret two"; store.versions["ask"] = ""; store.giveBack("secret three")
            await miso.slowDown(.milliseconds(100))
            let look = Task { await store.refresh() }, older = Task { await store.older("Hall") }
            try await Task.sleep(for: .milliseconds(20))
            store.soon("Telling the team: secret four") { _ in await MainActor.run { went = true } }
            if byGoogle { await miso.signOut(); await look.value; await older.value; await store.refresh() } else { await store.leave() } // A slow computer may be done with its look before Google asks for a new sign-in. So it looks once more.
            XCTAssertEqual(store.phase, .welcome); XCTAssertFalse(store.problem.contains("secret"))
            let writes = await miso.writes
            await store.open(taro)
            try await Task.sleep(for: .milliseconds(700)); await look.value; await older.value
            let after = await miso.writes, taros = await taro.writes
            XCTAssertFalse(went); XCTAssertEqual(after, writes, "nothing runs on in the old sheet"); XCTAssertEqual(taros, 0, "and nothing lands in the new one")
            await store.refresh()
            XCTAssertNil(store.notice); XCTAssertNil(store.toast); XCTAssertTrue(store.words.isEmpty); XCTAssertTrue(store.versions.isEmpty); XCTAssertEqual(store.problem, "")
            XCTAssertFalse("\(String(describing: store.data))".contains("secret"))
            XCTAssertFalse(memory.dictionaryRepresentation().contains { "\($0.value)".contains("secret") }, "the phone keeps no word of it")
        }
    }
    /// How long does a Hall with 5,000 messages take, all of it and only the newest?
    @MainActor func testHowLongALongHallTakes() async throws {
        let words = String(repeating: "Noodles are ready, and the bowl is warm. ", count: 24) // About 1,000 letters, like our real messages.
        for newest in [false, true] {
            let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory()), clock = ContinuousClock()
            store.onlyNewest = newest
            await sheet.fill("Hall", 4...5_003) { ["", "2026-12-27 10:00 JST", "Miso", "Everyone", "\($0) " + words] }
            let first = await clock.measure { await store.open(sheet) }, again = await clock.measure { await store.refresh() }
            let rows = (store.data?.hall ?? []).map { ["", $0.when, $0.from, $0.to, $0.text] }
            let json = try JSONEncoder().encode(rows); var back: [[String]] = []
            let decode = try clock.measure { back = try JSONDecoder().decode([[String]].self, from: json) }
            XCTAssertEqual(back.count, rows.count); XCTAssertEqual(store.data?.hall.last?.row, 5_003)
            print("LONGHALL newest=\(newest) rows=\(rows.count) kB=\(json.count / 1_000) open=\(first) again=\(again) decode=\(decode)")
        }
    }
    /// “Show older” was still looking when you signed out. The next page keeps its own sheet.
    @MainActor func testALateLookNeverReachesTheNextPage() async throws {
        let miso = DemoSheet(), taro = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(miso)
        try await Soba(backend: miso).ask("Miso's secret")
        await miso.slowDown(.milliseconds(150))
        let old = Task { await store.older("Hall") }
        try await Task.sleep(for: .milliseconds(30))
        await store.leave(); await store.open(taro); await old.value
        XCTAssertFalse(store.data?[.out].contains { $0.cells[0].contains("secret") } ?? true)
    }
    /// A slow save is still on its way? The page is empty at once, nothing new starts, and the old save arrives.
    @MainActor func testSigningOutEmptiesThePageAtOnce() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        store.undoTime = .milliseconds(20)
        await store.open(sheet)
        let draft = store.data![.draft][0]
        await sheet.slowDown(.milliseconds(300))
        let save = Task { await store.save("Your request: Noodles?") { try await $0.ask("Noodles?") } }
        try await Task.sleep(for: .milliseconds(50))
        let out = Task { await store.leave() }
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertNil(store.data); XCTAssertEqual(store.phase, .welcome)
        XCTAssertTrue(store.signingIn, "a new sign-in waits for the old one to end")
        store.sendDraft(draft)
        XCTAssertNil(store.toast)
        await out.value; let ok = await save.value
        XCTAssertTrue(ok); XCTAssertFalse(store.signingIn); XCTAssertNil(store.data); XCTAssertNil(store.notice)
        store.putBack("Half words", "ask", ""); XCTAssertNil(store.words["ask"], "the next person never sees your words")
        let said = await sheet.tabs["Draft"]!.at(7, 3), asked = await sheet.tabs["Out"]!
        XCTAssertEqual(said, "")
        XCTAssertTrue((3...asked.width).contains { asked.at(3, $0) == "Noodles?" }, "what you sent before still arrives")
    }

    @MainActor func testAKilledAppTellsYouNextTime() async throws {
        let memory = Self.memory(), sheet = DemoSheet()
        let first = Store(info: [:], memory: memory)
        first.undoTime = .seconds(60)
        await first.open(sheet)
        let draft = first.data![.draft][0]
        first.soon("Sending to Demo Friend", done: "Sent") { try await $0.reply(draft, "send") }
        let next = Store(info: [:], memory: memory)
        await next.open(sheet)
        XCTAssertTrue(next.notice?.contains("Sending to Demo Friend") == true)
        first.undo()
    }

    @MainActor func testWaitingItOutSaves() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        store.undoTime = .milliseconds(100)
        await store.open(sheet)
        let draft = store.data![.draft][0]
        store.soon("Sending", done: "Sent") { try await $0.reply(draft, "send") }
        XCTAssertEqual(store.toast?.undo, true)
        try await Task.sleep(for: .milliseconds(500))
        let said = await sheet.tabs["Draft"]!.at(7, 3)
        XCTAssertEqual(said, "send")
        XCTAssertEqual(store.toast?.text, "Sent")
        XCTAssertNil(store.notice)
    }

    @MainActor func testUndoGoesAwayWhenSavingStarts() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        store.undoTime = .seconds(60)
        await store.open(sheet)
        let draft = store.data![.draft][0]
        var seen: Store.Toast?
        store.soon("Sending", done: "Sent") { soba in
            seen = await MainActor.run { store.toast }
            try await soba.reply(draft, "send")
        }
        await store.wentAway()
        XCTAssertNil(seen)
    }

    @MainActor func testAFailedSaveWhileAwayIsNotForgotten() async throws {
        let memory = Self.memory(), sheet = DemoSheet(), store = Store(info: [:], memory: memory)
        store.undoTime = .seconds(60)
        await store.open(sheet)
        let draft = store.data![.draft][0]
        await sheet.offline(true)
        store.soon("Sending to Demo Friend", done: "Sent") { try await $0.reply(draft, "send") }
        await store.wentAway()
        XCTAssertTrue(store.notice?.contains("Sending to Demo Friend") == true)
        let next = Store(info: [:], memory: memory)
        await next.open(DemoSheet())
        XCTAssertNotNil(next.notice, "still there if the phone stops the app")
        next.seen()
        let later = Store(info: [:], memory: memory)
        await later.open(DemoSheet())
        XCTAssertNil(later.notice)
    }

    /// The app to open and the answers stand next to each other, in In and in Out.
    func testOpenAppAndAnswersTogether() {
        func out(_ answer: String) -> Item { Item(tab: .out, col: 3, cells: ["Hm?", answer, ""]) }
        func ask(_ how: String) -> Item { Item(tab: .inbox, col: 3, cells: ["May it go online?", "", how, ""]) }
        let pick = "\n— Tofu\n\nPick one: Done / Later / Need help"
        for (words, app) in [("Open Claude, then open our chat.", HelperApp.claude), ("2. Open our chat “Tofu” in the Claude app. Your phone is fine.", .claude), ("You can open the Claude app by yourself.", .claude),
                             ("Open our chat in ChatGPT, and type: hello", .chatgpt), ("Open Codex", .codex)] {
            for item in [ask(words + pick), out(words + pick)] { XCTAssertEqual(item.app, app, words); XCTAssertEqual(item.quick, ["Done", "Later", "Need help"], words) }
        }
        XCTAssertNil(out("Soba is open. Claude did it in one day.\n— Claude").app)
        for no in ["Don't open our chat in Claude.", "Don’t open Claude yet.", "Please do not open the Claude app.", "Never open Claude for this.", "You don't have to open Claude.", "No need to open Claude."] {
            XCTAssertNil(ask(no + pick).app, no); XCTAssertNil(out(no + pick).app, no)
        }
        XCTAssertEqual(ask("Don't open Codex. Open Claude, then tap Allow." + pick).app, .claude)
        XCTAssertEqual(ask("Not sure? Open Claude and look." + pick).app, .claude)
        XCTAssertNil(out("All good now.\n— Claude" + "\n\nPick one: yes / no").app)
        XCTAssertNil(out("Open Claude, please.\n— Tofu\n\nThank you, it works now!\n— Tofu").app, "an old step is over")
        XCTAssertEqual(out("All set.\n— Pipi\n\nOpen Claude, please.\n— Tofu").app, .claude)
    }
    /// A page can go away before the phone says that its box is closed. The next box must not suffer from it.
    @MainActor func testEveryBoxSpeaksForItself() async {
        let store = Store(info: [:], memory: Self.memory()); await store.openDemo()
        let home = UUID(), reply = UUID()
        store.typing(true, by: home); store.typing(true, by: reply)
        store.typing(false, by: home); XCTAssertTrue(store.typing, "the reply box is still open")
        store.typing(false, by: reply); XCTAssertFalse(store.typing)
        store.typing(true, by: reply); store.stopTyping(); XCTAssertFalse(store.typing)
    }
    /// Whatever the app thinks about the keyboard, a finger on Home always lands in the part that scrolls. (It got stuck on Dec 27)
    @MainActor func testHomeAlwaysScrolls() async throws {
        let store = Store(info: [:], memory: Self.memory()); await store.openDemo()
        let window = UIWindow(windowScene: UIApplication.shared.connectedScenes.first as! UIWindowScene)
        window.rootViewController = UIHostingController(rootView: MainView().environment(store).fontDesign(.rounded)); window.makeKeyAndVisible()
        defer { window.isHidden = true }
        try await Task.sleep(for: .seconds(1))
        func lands() -> Bool {
            var v = window.hitTest(CGPoint(x: window.bounds.midX, y: window.bounds.height * 0.4), with: nil)
            while let x = v { if let s = x as? UIScrollView, s.bounds.height > 300, !(x is UITextView) { return true }; v = x.superview }
            return false
        }
        func box(_ v: UIView) -> UIView? { v is UITextView || v is UITextField ? v : v.subviews.lazy.compactMap(box).first }
        XCTAssertTrue(lands())
        store.typing(true, by: UUID()); try await Task.sleep(for: .milliseconds(300)) // A box that never said it closed.
        XCTAssertTrue(lands(), "stuck"); store.stopTyping()
        XCTAssertTrue(try XCTUnwrap(box(window)).becomeFirstResponder()); try await Task.sleep(for: .milliseconds(600))
        XCTAssertTrue(store.typing); XCTAssertTrue(lands(), "stuck while typing")
        Store.hideKeyboard(); try await Task.sleep(for: .milliseconds(600))
        XCTAssertFalse(store.typing); XCTAssertTrue(lands())
    }
    /// Home works like ping-pong: a ready answer is on top, also when older parts of it have a ⏳.
    func testAReadyAnswerIsOnTop() {
        func out(_ answer: String, _ said: String = "") -> Item { Item(tab: .out, col: 3, cells: ["Hall?", answer, said]) }
        let old = "⏳ The plan so far:\n1. Look\n— Pipi\n\n⏳ News! All votes are in.\n— Tofu\n\n"
        let ready = out(old + "🏓 You're right! We put a ⏳ in front of our answers.\n— Pipi")
        XCTAssertTrue(ready.needsYou); XCTAssertTrue(ready.quick.isEmpty, "so the button is “All done”")
        let pick = out(old + "🏓 You're right!\n— Pipi\n\nPick one: Got it / Change something")
        XCTAssertTrue(pick.needsYou); XCTAssertEqual(pick.quick, ["Got it", "Change something"])
        for waiting in [out(""), out(old), out("Done", "One more thing")] { XCTAssertFalse(waiting.needsYou); XCTAssertEqual(waiting.symbol, "clock.fill", "no check mark while it's with the team") }
    }
    @MainActor func testWithTheTeamShowsTheNewestFirst() async throws {
        let memory = Self.memory(), store = Store(info: [:], memory: memory), start = Date()
        func card(_ col: Int, _ words: String, _ answer: String = "") -> Item { Item(tab: .out, col: col, cells: [words, answer, ""]) }
        func see(_ list: [Item], _ minutes: Double) -> [String] {
            var s = Snapshot(); s.items[.out] = list
            store.noteTimes(s, now: start.addingTimeInterval(minutes * 60))
            return s.withTeam.map { ($0, store.times[$0.code] ?? .distantFuture) }.sorted { $0.1 > $1.1 }.map(\.0.cells[0])
        }
        XCTAssertEqual(Set(see([card(3, "A"), card(5, "B")], 0)), ["A", "B"])
        XCTAssertEqual(see([card(3, "A"), card(4, "New in a free place"), card(5, "B")], 1).first, "New in a free place")
        XCTAssertEqual(see([card(3, "A", "⏳ On it"), card(4, "New in a free place"), card(5, "B")], 2).first, "A", "a change counts, too")
        let kept = try XCTUnwrap(memory.dictionary(forKey: Store.since) as? [String: Date])
        XCTAssertEqual(kept.count, 3, "old ones go away"); XCTAssertFalse("\(kept)".contains("free place"), "only codes, never your words")
        store.forgetSeen(); XCTAssertNil(memory.dictionary(forKey: Store.since))
        // The same with a whole sheet: a friend answers an old card with ⏳, and it comes first.
        let sheet = DemoSheet(), real = Store(info: [:], memory: Self.memory())
        for (col, words) in [(20, "Old one"), (21, "Other one")] { await sheet.set("Out", 3, col, words) }
        await real.open(sheet); try await Task.sleep(for: .milliseconds(5))
        XCTAssertEqual(real.withTeam.first?.cells[0], "Other one")
        await sheet.set("Out", 4, 20, "⏳ On it"); await real.refresh()
        XCTAssertEqual(real.withTeam.first?.cells[0], "Old one")
        // On Home: what you just sent is on top at once, and stays there.
        let demo = Store(info: [:], memory: Self.memory()); demo.undoTime = .milliseconds(20)
        await demo.openDemo(); let before = demo.withTeam.map(\.id)
        await demo.save("x", show: { $0.ask("Brand new") }) { _ = try await $0.ask("Brand new") }
        XCTAssertEqual(demo.withTeam.first?.cells[0], "Brand new"); XCTAssertEqual(Array(demo.withTeam.dropFirst().map(\.id)), before)
    }
    /// Something the team has had for more than a day says so. Never when it's your turn, and never too much.
    @MainActor func testQuietForMoreThanADay() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        for (col, words) in [(20, ["Buy eggs", "", ""]), (21, ["Buy tea", "Green or black?", "Green"]), (22, ["Buy milk", "⏳ On it", ""]), (23, ["Buy rice", "It's here.", ""])] {
            for (i, w) in words.enumerated() where w.filled { await sheet.set("Out", 3 + i, col, w) }
        }
        await store.open(sheet)
        let now = try XCTUnwrap(store.updated), out = try XCTUnwrap(store.data?[.out])
        func card(_ s: String) throws -> Item { try XCTUnwrap(out.first { $0.cells[0] == s }) }
        let eggs = try card("Buy eggs"), tea = try card("Buy tea"), milk = try card("Buy milk"), rice = try card("Buy rice")
        func all(_ hours: Double) { store.times = store.times.mapValues { _ in now.addingTimeInterval(-hours * 3600) } }
        all(23.9); for i in out { XCTAssertNil(store.quietDays(i)); XCTAssertEqual(store.state(i), i.state) }
        all(24)
        XCTAssertEqual(store.state(eggs), "Waiting for the team · 1 day"); XCTAssertEqual(store.state(tea), "You replied · 1 day")
        all(72)
        XCTAssertEqual(store.state(eggs), "Waiting for the team · 3 days"); XCTAssertEqual(store.state(tea), "You replied · 3 days"); XCTAssertEqual(store.state(milk), "The team is on it · 3 days")
        XCTAssertNil(store.quietDays(rice), "your turn"); XCTAssertEqual(store.state(rice), "Your answer is here")
        for t in store.data?[.task] ?? [] { XCTAssertNil(store.quietDays(t), "a task has its own status") }
        // Any change starts it again, and a card nobody has seen yet says nothing.
        await sheet.set("Out", 4, 20, "⏳ Looking"); await store.refresh()
        let fresh = try XCTUnwrap(store.data?[.out].first { $0.cells[0] == "Buy eggs" })
        XCTAssertNil(store.quietDays(fresh)); store.times = [:]; XCTAssertNil(store.quietDays(tea))
    }
    @MainActor func testHalfWordsGoWithTheSignIn() async throws {
        let sheet = DemoSheet(), store = Store(info: [:], memory: Self.memory())
        await store.open(sheet)
        store.words["ask"] = "Noodles?"
        await sheet.signOut()
        await store.refresh()
        XCTAssertEqual(store.phase, .welcome)
        XCTAssertNil(store.words["ask"]); XCTAssertTrue(store.problem.contains("weren’t saved")); XCTAssertFalse(store.problem.contains("Noodles"))
        await store.openDemo()
        XCTAssertNil(store.words["ask"])
        await store.leave()
        XCTAssertNil(store.words["ask"])
    }

    func testALostAnswerSaysLookFirst() async throws {
        for step in 0...2 {
            let (sheet, soba) = make()
            let done = try await soba.load()[.task][1]
            await sheet.dropAfterNextWrite()
            do {
                switch step {
                case 0: try await soba.setTask(done, status: "Waiting")
                case 1: try await soba.ask("Noodles?")
                default: try await soba.moveToBin(done)
                }
                XCTFail("should say the connection dropped")
            } catch { XCTAssertEqual((error as? SobaError)?.text, SobaError.unsure().text); XCTAssertEqual((error as? SobaError)?.maybeSaved, true) }
        }
        let (sheet, soba) = make()
        await sheet.offline(true)
        do { try await soba.ask("Noodles?"); XCTFail() } catch { XCTAssertTrue(error is URLError, "nothing left the phone") }
    }

    @MainActor func testOKDuringARefreshForgetsTheNote() async throws {
        let memory = Self.memory(), sheet = DemoSheet(), store = Store(info: [:], memory: memory)
        memory.set("Sending", forKey: "unsent")
        await store.open(sheet)
        XCTAssertNotNil(store.notice)
        await sheet.slowDown(.milliseconds(300))
        let refresh = Task { await store.refresh() }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertTrue(store.refreshing)
        store.seen()
        await refresh.value
        XCTAssertNil(memory.string(forKey: "unsent"))
    }

    private static func memory() -> UserDefaults { UserDefaults(suiteName: "soba-test-\(UUID().uuidString)")! }

    func testBrosOnItIsNotCounted() async throws {
        let (sheet, soba) = make()
        await sheet.set("Out", 4, 3, "⏳ I read your reply. Still cooking!")
        let s = try await soba.load()
        XCTAssertEqual(s.needs, 2)
        XCTAssertTrue(s[.out][0].stillGoing)
    }

    func testReadsAreasBack() {
        XCTAssertEqual(Area(a1: "Hall!B48:E48"), Area(tab: "Hall", row: 48, col: 2, rows: 1, cols: 4))
        XCTAssertEqual(Area(a1: "'In'!AA3"), Area(tab: "In", row: 3, col: 27, rows: 1, cols: 1))
        XCTAssertNil(Area(a1: "nonsense"))
    }

    @MainActor func testOfflineKeepsTheLastViewAndWords() async throws {
        let sheet = DemoSheet(), store = Store(info: [:])
        await store.open(sheet)
        await sheet.offline(true)
        store.words["ask"] = "Noodles?"
        let ok = await store.save("Sent") { try await $0.ask("Noodles?") }
        XCTAssertFalse(ok)
        XCTAssertEqual(store.words["ask"], "Noodles?")
        XCTAssertNotNil(store.data)
        try await Task.sleep(for: .milliseconds(100)) // Your words don't wait for this reading.
        XCTAssertFalse(store.problem.isEmpty)
    }
}

/// The words of the app and the words of the sheet are two different things. A new language may only change the first ones.
final class WordTests: XCTestCase {
    /// What the bros and the browser version look for. If one of these changes, they can't find it any more.
    func testTheSheetKeepsItsOwnWords() async throws {
        XCTAssertEqual(Tab.allCases.map(\.rawValue), ["In", "Out", "Draft", "Task"])
        XCTAssertEqual(Tab.inbox.fields, ["What?", "Why?", "How?", "Your reply"])
        XCTAssertEqual(Tab.out.fields, ["Your request", "Agent’s answer", "Your reply"])
        XCTAssertEqual(Tab.draft.fields, ["Where?", "Who?", "What?", "Why?", "Your reply"])
        XCTAssertEqual(Tab.task.fields, ["What?", "Priority", "Status", "Until", "Agent’s note"])
        XCTAssertEqual(Soba.statuses, ["To do", "In progress", "Waiting", "Stuck", "Done"]); XCTAssertEqual(Soba.priorities, ["High", "Medium", "Low"])
        XCTAssertTrue(Soba.bookWish.hasPrefix("Please make my Book 📖"))
        let sheet = DemoSheet(), soba = Soba(backend: sheet)
        try await soba.setTask(try await soba.load()[.task][1], status: "Waiting")
        try await soba.moveToBin(try await soba.load()[.task][1])
        let bin = await sheet.tabs["Bin"] ?? []
        XCTAssertTrue(bin.contains { $0.count > 1 && $0[1].hasPrefix("Task | What?: ") && $0[1].contains(" | Status: Waiting | Until: ") })
    }
    /// For everyone who adds a language: a lost or changed %@ would show wrong words, or stop the app.
    /// It looks inside the finished app, so it needs no other folder on your Mac.
    /// Hold your finger on words with links: each link is there once, in order, and without the words around it.
    @MainActor func testLinksCanBeTakenOutOfTheWords() {
        let words = Looks.words("Look: https://example.com/a and https://example.com/b\nAgain: https://example.com/a")
        XCTAssertEqual(words.links.map(\.absoluteString), ["https://example.com/a", "https://example.com/b"])
        XCTAssertEqual(Looks.words("[Our page](https://example.com/c)").links.map(\.absoluteString), ["https://example.com/c"])
        XCTAssertEqual(Looks.words("No link here").links, [])
        XCTAssertEqual(Looks.words("https://example.com/a", .init(flat: true)).links, [], "the card on Home is one big button")
    }
    func testEveryLanguageKeepsThePlaceholders() throws {
        /// What stands in each place. “%2$@” says its place itself, “%@” takes the next one.
        func places(_ text: String) -> [Int: String] {
            var next = 0
            return text.matches(of: /%(?:(\d+)\$)?(@|lld)/).reduce(into: [:]) { all, m in
                next += 1
                all[m.1.flatMap { Int($0) } ?? next] = String(m.2)
            }
        }
        XCTAssertEqual(places("%2$lld. %1$@"), places("%@ %lld")); XCTAssertNotEqual(places("%lld %@"), places("%@ %lld")); XCTAssertNotEqual(places("Hi"), places("Hi %@"))
        for language in Bundle.main.localizations {
            guard let file = Bundle.main.url(forResource: "Localizable", withExtension: "strings", subdirectory: nil, localization: language),
                  let list = NSDictionary(contentsOf: file) as? [String: String] else { continue }
            for (english, words) in list {
                XCTAssertEqual(places(words), places(english), "\(language): “\(words)” needs the same placeholders as “\(english)”")
                if english.hasPrefix("Jan Feb") { XCTAssertEqual(words.split(separator: " ").count, 12, "\(language): twelve months, with one space in between") }
            }
        }
    }
    /// A word that isn't known stays as it is, and the twelve months are really twelve.
    func testShownWords() {
        XCTAssertEqual((Soba.statuses + Soba.priorities).map(Soba.shown), Soba.statuses + Soba.priorities)
        XCTAssertEqual(Soba.shown("Sleeping"), "Sleeping")
        XCTAssertEqual(Soba.short("2026-12-26 21:10 JST", today: "2026-12-27"), "Dec 26, 21:10")
        XCTAssertEqual(Soba.short("2025-01-03 09:05 JST", today: "2026-12-27"), "Jan 3 2025, 09:05")
        XCTAssertEqual(Soba.short("2026-12-27 00:26 JST", today: "2026-12-27"), "00:26")
    }
}

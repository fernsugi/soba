import SwiftUI
import XCTest
@testable import Soba

/// Markdown: the iPhone and the browser follow the same examples, so a text looks alike in both.
final class MarksTests: XCTestCase {
    private struct Example: Decodable { var what, text: String; var heads, cut, exact: Bool?; var shows: [[String]] }
    /// In “shows” each piece is its words, how they look, and the address of a link.
    private func pieces(_ marks: [Mark]) -> [[String]] {
        marks.map { m in
            let looks = [(m.big, "big"), (m.bold, "bold"), (m.slanted, "slanted"), (m.gone, "gone"), (m.code, "code"), (m.soft, "soft"), (m.site, "site")].filter(\.0).map(\.1).joined(separator: " ")
            return m.url.map { [m.words, looks, $0.absoluteString] } ?? (looks.isEmpty ? [m.words] : [m.words, looks])
        }
    }

    func testTheSameExamplesAsTheBrowser() throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appending(path: "web/tests/markdown.json")
        guard let data = try? Data(contentsOf: file) else { throw XCTSkip("Only a simulator can read the project's files.") }
        let all = try JSONDecoder().decode([Example].self, from: data)
        XCTAssertGreaterThan(all.count, 40)
        for e in all { XCTAssertEqual(pieces(Marks.read(e.text, heads: e.heads ?? false, cut: e.cut ?? false, exact: e.exact ?? false)), e.shows, e.what) }
    }
    /// A row, short: the sign, the words, and “>” for a quote.
    private func rows(_ text: String) -> [String] {
        Marks.rows(Marks.read(text, heads: true)).map { ($0.quote ? ">" : $0.sign.words) + $0.marks.map(\.words).joined() }
    }
    func testAListGetsItsOwnRows() {
        XCTAssertEqual(rows("**Friday!**\n\n## 🍜 Food\n- **Noodles** for six\n- Drinks\n\n## Next\n1. Cook\n2. Eat"),
                       ["Friday!\n\n🍜 Food", "• Noodles for six", "• Drinks", "\nNext", "1. Cook", "2. Eat"])
        XCTAssertEqual(rows("Hi\n> one\n> **two**\n>\n> three\nBye"), ["Hi", ">one\ntwo\n\nthree", "Bye"])
        XCTAssertEqual(rows("- a\n  - b\n- [x] c\n- [ ] d\n✅ e"), ["• a", "\u{2003}• b", "✅ c", "⬜ d", "✅ e"])
        // Plain words stay in one piece, like before.
        for text in ["Hi!\n\nSee you at 5:30", "## 1. Big\nwords", "```\n1. code\n```", "•", "2027 is here", "5.5 is a number", ""] { XCTAssertEqual(rows(text).count, 1, text) }
    }
    func testAllWordsOfAListStartAtTheSamePlace() {
        let all = Marks.rows(Marks.read((1...10).map { "\($0). step" }.joined(separator: "\n") + "\n\n1. new"))
        XCTAssertEqual(all.map(\.wide), Array(repeating: "10. ", count: 10) + ["", "1. "])
        XCTAssertEqual(all.map(\.next), [false] + Array(repeating: true, count: 9) + [false, false])
        XCTAssertEqual(Marks.rows(Marks.read("1. a\n   - b\n2. c")).map(\.wide), ["1. ", "\u{2003}• ", "1. "])
    }
    /// Nothing gets lost on the way: all rows together are the same words again.
    func testTheRowsKeepEveryWord() {
        for text in ["Hi\n\n- a **b** c\n- d\n\n\nEnd", "1. a\n\n2. b", "\n- a\n", "**- x**\n`1. y`", "| a | b |\n|---|---|\n| 1 | 2 |\n- z"] {
            let marks = Marks.read(text, heads: true)
            XCTAssertEqual(Marks.rows(marks).map { $0.sign.words + $0.marks.map(\.words).joined() }.joined(separator: "\n"), marks.map(\.words).joined(), text)
        }
    }
    func testOnlyTheWords() {
        XCTAssertEqual(Marks.bare("Build the **demo** app, see [the plan](https://soba.example/x)"), "Build the demo app, see the plan")
        XCTAssertEqual(Marks.bare(""), "")
    }
    func testALinkAlwaysLeadsToTheWeb() {
        for to in ["javascript:alert(1)", "data:text/html,x", "file:///x", "tel:110", "soba://x", "//x.example", "/x", "https://", "https:///x"] {
            for text in ["[a](\(to))", "[a](<\(to)>)", "![a](\(to))", "<\(to)>", "**[a](\(to))**"] {
                for url in Marks.read(text).compactMap(\.url) { XCTAssertTrue(["http", "https"].contains(url.scheme) && url.host()?.isEmpty == false, text) }
            }
        }
    }
    func testALongTextIsQuick() {
        let message = "🎉 **It works!** All tests are *green*.\n- one\n- see [the page](https://soba.example/new)\n\n| a | b |\n|---|---|\n| 1 | `2` |\n이건 **중요**해요\n"
        let from = Date()
        XCTAssertEqual(Marks.read(String(repeating: message, count: 200)).filter { $0.words == "It works!" }.count, 200)
        XCTAssertLessThan(Date().timeIntervalSince(from), 3)
    }

    // MARK: the signs that Soba itself looks for may be bold, too

    private func answer(_ text: String) -> Item { Item(tab: .out, col: 3, cells: ["Hi", text, ""]) }
    func testABoldNameIsStillASign() {
        XCTAssertEqual("Hello\n— **Mochi**".voices(["Mochi"]), [Voice(name: "Mochi", text: "Hello")])
        XCTAssertEqual("One\n**— Mochi**\nTwo\n*— Tofu*".voices(["Mochi", "Tofu"]), [Voice(name: "Mochi", text: "One"), Voice(name: "Tofu", text: "Two")])
        XCTAssertEqual("“Hi” — **Somebody**".voices(["Mochi"]), [Voice(text: "“Hi” — **Somebody**")])
    }
    func testABoldHourglassStillMeansNotDone() {
        for text in ["**⏳ I'm on it**", "## ⏳ Working", "Done\n**— Mochi**\n⏳ one more thing", "⏳ x"] { XCTAssertTrue(answer(text).stillGoing, text) }
        for text in ["**⏳ I'm on it**\n**— Mochi**\nAll done!\n— Tofu", "All done ⏳ in time"] { XCTAssertFalse(answer(text).stillGoing, text) }
    }
    func testOpenABoldApp() {
        XCTAssertEqual(answer("Please open **ChatGPT** and say yes.").app, .chatgpt)
        XCTAssertNil(answer("Don't open **ChatGPT**.").app)
    }
    func testTheSearchLooksPastTheSigns() {
        XCTAssertTrue("Build a **bold** word".has("bold word"))
        XCTAssertTrue("See [the plan](https://soba.example/x) today".has("plan today"))
        XCTAssertTrue("See [the plan](https://soba.example/x)".has("soba.example"))
        XCTAssertTrue("a **bold** word".has("**bold**"))
        XCTAssertFalse("a **bold** word".has("**"+"cold"))
        XCTAssertFalse("Hello".has("**"))
    }
    func testForEveryoneNeedsNoNames() {
        func to(_ s: String) -> Bool { Message(row: 3, when: "", from: "Mochi", to: s, text: "").forAll }
        XCTAssertTrue(to("Everyone")); XCTAssertTrue(to("Mochi, Tofu, Everyone")); XCTAssertFalse(to("Mochi, Tofu")); XCTAssertFalse(to(""))
    }
    /// The page shows what the reader says: a link you can tap, and in a message you send every sign stays.
    @MainActor func testThePageShowsIt() {
        let text = "**Hi** [plan](https://soba.example/x)"
        func links(_ how: Looks.How) -> [URL] { Looks.words(text, how).runs.compactMap(\.link) }
        XCTAssertEqual(String(Looks.words(text).characters), "Hi plan (soba.example)")
        XCTAssertEqual(links(.init()).map(\.absoluteString), ["https://soba.example/x"])
        XCTAssertEqual(links(.init(flat: true)), [])
        XCTAssertEqual(String(Looks.words(text, .init(exact: true)).characters), text)
        // A list comes in rows, each with its sign. Plain words and a message you send stay in one piece.
        let list = Looks.lines("Food\n- **Noodles**\n- [plan](https://soba.example/x)\n> Yum")
        XCTAssertEqual(list.map { String($0.words.characters) }, ["Food", "Noodles", "plan (soba.example)", "Yum"])
        XCTAssertEqual(list.map { $0.sign.map { String($0.characters) } }, [nil, "• ", "• ", nil])
        XCTAssertEqual(list.flatMap(\.words.links).map(\.absoluteString), ["https://soba.example/x"])
        XCTAssertTrue(Looks.lines("Hi\n\nSee you").isEmpty); XCTAssertTrue(Looks.lines("- a\n- b", .init(exact: true)).isEmpty)
        XCTAssertEqual(Item(tab: .draft, col: 3, cells: ["Mail", "**Ann**", "Hi", "", ""]).named, "To **Ann**")
        XCTAssertEqual(Item(tab: .task, col: 3, cells: ["**Ann**", "", "", "", ""]).named, "Ann")
    }
    /// A list and a quote take the room they need, and not more.
    @MainActor func testAListFitsOnThePage() {
        func size(_ text: String) -> CGSize { UIHostingController(rootView: Linked(text, pick: true)).sizeThatFits(in: CGSize(width: 320, height: 20_000)) }
        let words = String(repeating: "noodle ", count: 30), plain = size(words), list = size("- \(words)\n- \(words)"), quote = size("> \(words)")
        for s in [plain, list, quote] { XCTAssertLessThanOrEqual(s.width, 320) }
        XCTAssertGreaterThan(list.height, plain.height * 2); XCTAssertLessThan(list.height, plain.height * 3)
        XCTAssertLessThan(quote.height, plain.height * 1.6)
    }
}

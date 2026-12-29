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
        XCTAssertEqual(Item(tab: .draft, col: 3, cells: ["Mail", "**Ann**", "Hi", "", ""]).named, "To **Ann**")
        XCTAssertEqual(Item(tab: .task, col: 3, cells: ["**Ann**", "", "", "", ""]).named, "Ann")
    }
}

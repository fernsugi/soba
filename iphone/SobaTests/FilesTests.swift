import XCTest
@testable import Soba

/// Photos and files next to your words: on their way to your own Drive when you pick them, and a file there only when you tap Send.
@MainActor final class FilesTests: XCTestCase {
    private var before: String?
    override func setUp() async throws { before = Keychain.read(); PretendDrive.reset(); XCTAssertTrue(URLProtocol.registerClass(PretendDrive.self)); Keychain.save("miso") }
    override func tearDown() async throws { URLProtocol.unregisterClass(PretendDrive.self); Keychain.save(before) }

    private static func visit() -> GoogleSheets { GoogleSheets(sheetID: "test", auth: GoogleAuth(clientID: "test.apps.googleusercontent.com")) }
    private var google = FilesTests.visit()
    /// An empty Drive, and nobody knows its folder yet.
    private func startOver() { PretendDrive.reset(); google = Self.visit() }
    private func bytes(_ n: Int) -> Data { Data((0..<n).map { UInt8(truncatingIfNeeded: $0 &* 31 &+ $0 / 7) }) }
    /// A file that is open already.
    private func file(_ name: String, _ n: Int, type: String = "image/jpeg") -> Attached { let data = bytes(n); return Attached(name) { .init(data: data, type: type) } }
    /// One that is open and on its way, without a shelf.
    private func sent(_ name: String, _ n: Int) async throws -> Attached {
        let shelf = Shelf(bring: { _ in true }, tell: { XCTFail($0) }), f = file(name, n)
        shelf.add([f], for: ""); await until { shelf.there }
        try await google.bring(f)
        return f
    }
    private func until(_ ok: () -> Bool, _ line: UInt = #line) async {
        for _ in 0..<400 where !ok() { try? await Task.sleep(for: .milliseconds(10)) }
        XCTAssertTrue(ok(), "waited four seconds", line: line)
    }
    private func words(_ work: () async throws -> Void) async -> String { do { try await work(); return "" } catch { return Store.words(error) } }

    // MARK: Google Drive

    func testASmallFileGoesUpWithYourWords() async throws {
        let f = try await sent("plan.txt", 1000)
        XCTAssertEqual(PretendDrive.files.count, 0, "picked, but not sent"); XCTAssertEqual(PretendDrive.asked, ["GET ids"])
        XCTAssertEqual(f.link, "https://drive.google.com/file/d/file-1/view"); XCTAssertFalse(f.saved)
        try await google.save([f]); try await google.save([f])
        let there = try XCTUnwrap(PretendDrive.files["file-1"])
        XCTAssertEqual(there.name, "plan.txt"); XCTAssertEqual(there.type, "image/jpeg"); XCTAssertEqual(there.data, bytes(1000)); XCTAssertEqual(there.home, "folder-1")
        XCTAssertTrue(f.saved); XCTAssertEqual(PretendDrive.asked, ["GET ids", "GET folder", "POST folder", "POST multipart"], "once is enough")
    }
    func testABigFileIsAlmostThereWhenYouTapSend() async throws {
        for size in [Drive.piece + 1, 2 * Drive.piece, 600_000] {
            startOver()
            let f = try await sent("Photo.jpg", size), most = size > 2 * Drive.piece ? 2 * Drive.piece : Drive.piece
            XCTAssertEqual(PretendDrive.files.count, 0, "not a file yet"); XCTAssertEqual(f.got, most)
            try await google.save([f])
            XCTAssertEqual(PretendDrive.files["file-1"]?.data, bytes(size)); XCTAssertEqual(PretendDrive.files["file-1"]?.name, "Photo.jpg")
            XCTAssertEqual(PretendDrive.asked.suffix(3), ["POST resumable", "PUT bytes 0-\(most - 1)/\(size)", "PUT bytes \(most)-\(size - 1)/\(size)"])
            XCTAssertFalse(PretendDrive.keyOnTheWay, "the way is only for this file, so it needs no key")
        }
    }
    func testAPieceOfExactlyOneSizeWaitsForSend() async throws {
        let f = try await sent("Photo.jpg", Drive.piece)
        XCTAssertNil(f.way); XCTAssertEqual(PretendDrive.asked, ["GET ids"])
    }
    func testWhenThePiecesDontGetThereTheWholeFileGoes() async throws {
        for (trouble, size) in [("PUT", 600_000), ("PUT", Drive.big + 1), ("late", 600_000), ("late", Drive.big + 1)] {
            startOver(); if trouble == "PUT" { PretendDrive.no["PUT"] = [(500, "{}")] }
            let f = try await sent("Photo.jpg", size); XCTAssertEqual(f.way == nil, trouble == "PUT")
            if trouble == "late" { PretendDrive.no["PUT"] = [(404, "{}")] } // The way is too old.
            try await google.save([f])
            XCTAssertEqual(PretendDrive.files.count, 1); XCTAssertEqual(PretendDrive.files["file-1"]?.data, bytes(size))
            XCTAssertEqual(PretendDrive.asked.last, size > Drive.big ? "PUT bytes 0-\(size - 1)/\(size)" : "POST multipart")
        }
    }
    func testTheAnswerGotLost() async throws {
        for size in [1000, 600_000] {
            startOver()
            let f = try await sent("Photo.jpg", size)
            PretendDrive.lost = size == 1000 ? "POST multipart" : "PUT"
            let said = await words { try await self.google.save([f]) }
            XCTAssertEqual(said, "No connection right now. Please try again."); XCTAssertFalse(f.saved); XCTAssertEqual(PretendDrive.files.count, 1, "it's there, but nobody knows yet")
            try await google.save([f])
            XCTAssertTrue(f.saved); XCTAssertEqual(PretendDrive.files.count, 1, "never two of them"); XCTAssertEqual(PretendDrive.files["file-1"]?.data, bytes(size))
        }
    }
    func testNoNetAtTheVeryEnd() async throws {
        let f = try await sent("Photo.jpg", 600_000); PretendDrive.no["PUT"] = [(0, "")]
        let said = await words { try await self.google.save([f]) }
        XCTAssertEqual(said, "No connection right now. Please try again."); XCTAssertEqual(PretendDrive.files.count, 0); XCTAssertFalse(f.saved)
        try await google.save([f])
        XCTAssertEqual(PretendDrive.files["file-1"]?.data, bytes(600_000)); XCTAssertEqual(PretendDrive.asked.suffix(2), Array(repeating: "PUT bytes 524288-599999/600000", count: 2), "only the last piece goes again")
    }
    /// The way is too old, and then there's no net for the whole file. The next try doesn't ask the old way again.
    func testAnOldWayIsAskedOnlyOnce() async throws {
        let f = try await sent("Photo.jpg", 600_000)
        PretendDrive.no["PUT"] = [(404, "{}")]; PretendDrive.no["POST multipart"] = [(0, "")]
        let said = await words { try await self.google.save([f]) }
        XCTAssertEqual(said, "No connection right now. Please try again.")
        try await google.save([f])
        XCTAssertEqual(PretendDrive.files["file-1"]?.data, bytes(600_000)); XCTAssertEqual(PretendDrive.asked.suffix(3), ["PUT bytes 524288-599999/600000", "POST multipart", "POST multipart"])
    }
    func testOneFolderForAll() async throws {
        let a = try await sent("1.jpg", 10), b = try await sent("2.jpg", 20), c = try await sent("3.jpg", 30)
        try await google.save([a, b, c])
        XCTAssertEqual(PretendDrive.asked.filter { $0 == "POST folder" }.count, 1); XCTAssertEqual(Set(PretendDrive.files.values.map(\.home)), ["folder-1"])
        // Someone deletes it. The next file says no once, and then there's a new one.
        PretendDrive.noFolder()
        let d = try await sent("4.jpg", 40), said = await words { try await self.google.save([d]) }
        XCTAssertEqual(said, "Your file isn’t saved yet. Please try again.")
        try await google.save([d]); XCTAssertEqual(PretendDrive.files["file-4"]?.home, "folder-2")
    }
    /// A photo in the trash would be gone after 30 days.
    func testTheFolderIsInTheTrash() async throws {
        defer { Drive.calm = 60 }
        func next(_ name: String, _ size: Int = 10) async throws -> [String] { let f = try await sent(name, size), before = PretendDrive.asked.count; try await google.save([f]); return Array(PretendDrive.asked.dropFirst(before)) }
        _ = try await next("1.jpg")
        let soon = try await next("2.jpg"); XCTAssertEqual(soon, ["POST multipart"], "a moment ago it was fine, so nobody asks again")
        Drive.calm = -1
        let fine = try await next("3.jpg"); XCTAssertEqual(fine, ["GET /drive/v3/files/folder-1", "POST multipart"])
        PretendDrive.trash()
        let new = try await next("4.jpg"); XCTAssertEqual(new, ["GET /drive/v3/files/folder-1", "GET folder", "POST folder", "POST multipart"])
        XCTAssertEqual(PretendDrive.files["file-3"]?.home, "folder-1"); XCTAssertEqual(PretendDrive.files["file-4"]?.home, "folder-2", "you notice nothing")
        PretendDrive.noFolder(); _ = try await next("5.jpg"); XCTAssertEqual(PretendDrive.files["file-5"]?.home, "folder-3", "deleted forever, and no “no” this time")
        // No net while it looks? Then nothing goes up, and the next try finds the same folder again.
        let f = try await sent("6.jpg", 10); PretendDrive.no["GET /drive/v3/files/folder-3"] = [(0, "")]
        let said = await words { try await self.google.save([f]) }; XCTAssertEqual(said, "No connection right now. Please try again."); XCTAssertFalse(f.maybe)
        try await google.save([f]); XCTAssertEqual(PretendDrive.files["file-6"]?.home, "folder-3")
        // Five at the same time look only once.
        Drive.calm = 0.5; var five: [Attached] = []; for n in 7...11 { five.append(try await sent("\(n).jpg", n)) }
        try await Task.sleep(for: .milliseconds(600)); PretendDrive.trash(); let before = PretendDrive.asked.count; try await google.save(five)
        let asked = PretendDrive.asked.dropFirst(before)
        XCTAssertEqual(["GET /drive/v3/files/folder-3", "GET folder", "POST folder", "POST multipart"].map { one in asked.filter { $0 == one }.count }, [1, 1, 1, 5])
        XCTAssertEqual(Set(five.map { PretendDrive.files[$0.mark ?? ""]?.home }), ["folder-4"])
    }
    func testGooglesOwnNo() async throws {
        let f = try await sent("Photo.jpg", 1000)
        for (code, why, said) in [(403, "storageQuotaExceeded", "Your Google Drive is full."), (403, "insufficientPermissions", "need a new sign-in"), (403, "forbidden", "isn’t saved yet"), (500, "", "isn’t saved yet")] {
            PretendDrive.no["POST multipart"] = [(code, #"{"error": {"errors": [{"reason": "\#(why)"}]}}"#)]
            let words = await words { try await self.google.save([f]) }
            XCTAssertTrue(words.contains(said), words); XCTAssertFalse(f.saved)
        }
        // The key is an hour old: a fresh one, and it goes on.
        PretendDrive.no["POST multipart"] = [(401, "{}")]
        try await google.save([f]); XCTAssertTrue(f.saved)
        // Google's own new words for a sign-in that is only for sheets. Then there's no number, so nothing gets on its way.
        PretendDrive.no["GET ids"] = [(403, #"{"error": {"details": [{"reason": "ACCESS_TOKEN_SCOPE_INSUFFICIENT"}]}}"#)]
        let g = file("2.jpg", 10), old = await words { try await self.google.bring(g) }
        XCTAssertTrue(old.contains("need a new sign-in")); XCTAssertNil(g.link)
    }
    /// The file only goes to Google.
    func testAnOddWayIsNeverTaken() async throws {
        PretendDrive.elsewhere = true
        let f = try await sent("Photo.jpg", 600_000)
        XCTAssertNil(f.way); XCTAssertFalse(PretendDrive.asked.contains { $0.hasPrefix("PUT") })
        try await google.save([f]); XCTAssertEqual(PretendDrive.files["file-1"]?.data, bytes(600_000)); XCTAssertEqual(PretendDrive.asked.last, "POST multipart")
    }

    /// The net breaks right when your photo becomes a file. Then you take it out, and Soba says honestly where it may be.
    func testWhatMayBeInYourDrive() async throws {
        for size in [1000, 600_000, Drive.big + 1] {
            for (trouble, hint) in [("lost", "may be in “Soba files” in your Drive already."), ("500", "may be in “Soba files” in your Drive already."), ("no net", ""), ("full", ""), ("", "is still in “Soba files” in your Drive.")] {
                startOver(); var said: [String] = []
                let shelf = Shelf(bring: { _ in true }, tell: { said.append($0) }), f = file("Photo.jpg", size)
                shelf.add([f], for: ""); await until { shelf.there }
                try await google.bring(f)
                let ways = ["PUT", "POST multipart", "POST resumable"]
                switch trouble {
                case "lost": PretendDrive.lost = size == 1000 ? "POST multipart" : "PUT"
                case "500": for w in ways { PretendDrive.no[w] = [(500, "{}")] }
                case "no net": for w in ways { PretendDrive.no[w] = [(0, "")] }
                case "full": for w in ways { PretendDrive.no[w] = [(403, #"{"error": {"errors": [{"reason": "storageQuotaExceeded"}]}}"#)] }
                default: break
                }
                let why = await words { try await self.google.save([f]) }; XCTAssertEqual(why.isEmpty, trouble.isEmpty, "\(size) \(trouble)")
                XCTAssertEqual(said, []); shelf.remove(f); XCTAssertEqual(said, hint.isEmpty ? [] : ["Photo.jpg " + hint], "\(size) \(trouble)")
            }
        }
    }

    // MARK: the shelf

    func testFiveAtATimeAndNoneTooBig() async {
        var said: [String] = [], order: [String] = [], now = 0
        let shelf = Shelf(bring: { f in
            order.append(f.name); now += 1; XCTAssertEqual(now, 1, "one after the other")
            try? await Task.sleep(for: .milliseconds(5)); now -= 1; return true
        }, tell: { said.append($0) })
        shelf.add([file("film.mov", Shelf.biggest + 1), Attached("locked.pdf") { throw Attached.closed("locked.pdf") }, file("1.jpg", 9)], for: "v1")
        await until { shelf.files.count == 1 && shelf.there }
        XCTAssertEqual(said, ["film.mov is too big. 10 MB is the most.", "Soba can’t open locked.pdf."]); XCTAssertEqual(shelf.saw, "v1")
        said = []; shelf.add((2...6).map { file("\($0).jpg", 9) }, for: "v2"); await until { shelf.there }
        XCTAssertEqual(said, ["Five at a time, please."]); XCTAssertEqual(order, (1...5).map { "\($0).jpg" }); XCTAssertEqual(shelf.saw, "v1")
        shelf.remove(shelf.files[1]); XCTAssertEqual(shelf.take().map(\.name), ["1.jpg", "3.jpg", "4.jpg", "5.jpg"]); XCTAssertNil(shelf.saw); XCTAssertTrue(shelf.files.isEmpty)
    }
    private let maybe = "(It may be in “Soba files” in your Drive already.)"
    func testWhatYourWordsSay() async throws {
        let a = try await sent("my  photo\n1.jpg", 10), b = Attached("made-up.jpg") { .init(data: Data()) }
        XCTAssertEqual(Shelf.together(" Which one? ", []), "Which one?")
        XCTAssertEqual(Shelf.together("Which one?", [a, b]), "Which one?\n📎 my photo 1.jpg\nhttps://drive.google.com/file/d/file-1/view\n📎 made-up.jpg")
        XCTAssertEqual(Shelf.together("  ", [a], sent: false), "📎 my photo 1.jpg", "it never got there, so no link")
        a.maybe = true; XCTAssertEqual(Shelf.together("", [a], sent: false), "📎 my photo 1.jpg\n\(maybe)")
        a.saved = true; XCTAssertEqual(Shelf.together("", [a], sent: false), "📎 my photo 1.jpg\nhttps://drive.google.com/file/d/file-1/view")
    }

    /// What stands in your sheet, and what you see.
    func testNoLongLinkInYourWords() {
        let a = "📎 my photo.jpg\nhttps://drive.google.com/file/d/Ab-1_c/view", b = "📎 plan.pdf\nhttps://drive.google.com/file/d/x2/view?usp=sharing"
        let both = "Which one?\n\(a)\n\(b)".apart()
        XCTAssertEqual(both.words, "Which one?"); XCTAssertEqual(both.files.map(\.name), ["my photo.jpg", "plan.pdf"]); XCTAssertEqual(both.files.map(\.mark), ["Ab-1_c", "x2"])
        XCTAssertEqual(both.files[0].link?.absoluteString, "https://drive.google.com/file/d/Ab-1_c/view")
        XCTAssertEqual("Which one?\n\(a)\n\(b)".withoutLinks, "Which one?\n📎 my photo.jpg\n📎 plan.pdf"); XCTAssertEqual(a.withoutLinks, "📎 my photo.jpg"); XCTAssertEqual(a.apart().words, "")
        XCTAssertEqual("Look\n📎 made-up.jpg".apart(own: true).files.map(\.name), ["made-up.jpg"]); XCTAssertNil("📎 made-up.jpg".apart(own: true).files[0].link)
        // Words after a file stay, the same file twice is one card, and other links stay where they are.
        XCTAssertEqual("One\n\(a)\nTwo\n\(a)".apart().words, "One\nTwo"); XCTAssertEqual("One\n\(a)\nTwo\n\(a)".apart().files.count, 1)
        for same in ["Just words", "Look: https://drive.google.com/file/d/x2/view", "📎 a page\nhttps://example.com/a", "📎 Call Mom\nToday", "📎 menu.pdf", "A 📎 in the middle"] { XCTAssertEqual(same.apart().words, same); XCTAssertEqual(same.withoutLinks, same); XCTAssertTrue(same.apart().files.isEmpty) }
        XCTAssertEqual("📎 Call Mom".apart(own: true).words, "📎 Call Mom") // Also in the made-up data: no file is called that.
    }
    func testLookingAtAPhoto() async throws {
        let f = try await sent("Photo.jpg", 1000); try await google.save([f])
        let seen = try await google.photo("file-1"); XCTAssertEqual(seen, bytes(1000))
        for (about, why) in [(#"{"mimeType": "image/jpeg", "size": "10", "trashed": true}"#, "in the trash"), (#"{"mimeType": "application/pdf", "size": "10"}"#, "no photo"), (#"{"mimeType": "image/svg+xml", "size": "10"}"#, "a drawing in code"), (#"{"mimeType": "image/jpeg", "size": "99999999"}"#, "far too big"), (#"{"mimeType": "image/jpeg"}"#, "nobody knows how big")] {
            PretendDrive.no["GET /drive/v3/files/file-1"] = [(200, about)]
            let none = try await google.photo("file-1"); XCTAssertNil(none, why)
        }
        for code in [403, 404] { PretendDrive.no["GET /drive/v3/files/file-1"] = [(code, "{}")]; let none = try await google.photo("file-1"); XCTAssertNil(none, "\(code)") }
        PretendDrive.no["GET /drive/v3/files/file-1"] = [(500, "{}")]
        let said = await words { _ = try await self.google.photo("file-1") }; XCTAssertEqual(said, "Your file isn’t saved yet. Please try again.")
    }

    // MARK: your words wait for their files

    /// A sheet in memory. Its files wait as long as the test wants.
    private actor SlowSheet: Backend {
        let sheet = DemoSheet()
        nonisolated(unsafe) var going = false, full = false, steps: [String] = [], now: @MainActor () -> Void = {}
        func read(_ a: [Area]) async throws -> [Grid] { try await sheet.read(a) }
        func write(_ a: Area, _ v: Grid) async throws { steps.append("words"); try await sheet.write(a, v) }
        func clear(_ a: Area) async throws { try await sheet.clear(a) }
        func append(under a: Area, _ r: [String]) async throws -> Area { steps.append("words"); return try await sheet.append(under: a, r) }
        func rows(of t: String) async throws -> Int { try await sheet.rows(of: t) }
        @MainActor func bring(_ f: Attached) async throws { f.mark = f.name; while going { try await Task.sleep(for: .milliseconds(10)) }; if full { throw SobaError(text: "Full.") } }
        @MainActor func save(_ files: [Attached]) async throws { now(); if full { throw SobaError(text: "Full.") }; for f in files { f.saved = true; steps.append(f.name) } }
    }
    private let memory = UserDefaults(suiteName: "files-\(UUID().uuidString)")!
    private func open(_ sheet: SlowSheet) async -> Store {
        let store = Store(info: [:], memory: memory)
        await store.open(sheet); XCTAssertNotNil(store.data)
        return store
    }
    private func link(_ name: String) -> String { "📎 \(name)\nhttps://drive.google.com/file/d/\(name)/view" }
    private var kept: String? { memory.string(forKey: "unsent") }
    @discardableResult private func ask(_ store: Store, _ words: String, _ files: [Attached]) async -> Bool {
        let all = Shelf.together(words, files)
        return await store.save("Your request: \(all)", files: files, show: { $0.ask(all) }) { try await $0.ask(all) }
    }

    func testFilesGoFirstThenYourWords() async throws {
        let sheet = SlowSheet(), store = await open(sheet), shelf = store.shelf("ask")
        shelf.add([file("a.jpg", 9), file("b.jpg", 9)], for: ""); await until { shelf.there }
        XCTAssertEqual(sheet.steps, [])
        var written: String?; sheet.now = { written = self.kept } // The phone could stop the app right here.
        let ok = await ask(store, "Look!", shelf.take())
        XCTAssertEqual(written, "Your request: Look!\n📎 a.jpg\n\(maybe)\n📎 b.jpg\n\(maybe)", "nobody knows yet, so no links"); XCTAssertTrue(ok); XCTAssertEqual(sheet.steps, ["a.jpg", "b.jpg", "words"]); XCTAssertEqual(store.data?[.out].last?.cells[0], "Look!\n\(link("a.jpg"))\n\(link("b.jpg"))"); XCTAssertNil(kept)
    }
    func testNotSavedMeansNothingInTheSheet() async throws {
        let sheet = SlowSheet(), store = await open(sheet), shelf = store.shelf("ask")
        shelf.add([file("a.jpg", 9)], for: "v"); await until { shelf.there }
        sheet.full = true; store.words["ask"] = nil
        let files = shelf.take(), ok = await ask(store, "Look!", files)
        XCTAssertFalse(ok); XCTAssertEqual(sheet.steps, []); XCTAssertEqual(store.toast?.text, "Full.")
        store.putBack("Look!", "ask", "v", files: files)
        XCTAssertEqual(store.words["ask"], "Look!"); XCTAssertEqual(shelf.files.map(\.name), ["a.jpg"]); XCTAssertEqual(shelf.saw, "v")
        // It happens while you look at another app: then a note has your words, without a link to nowhere.
        await store.wentAway(); await ask(store, "Look!", shelf.take())
        XCTAssertEqual(store.notice?.contains("Your request: Look!\n📎 a.jpg”"), true, store.notice ?? "none"); XCTAssertEqual(kept, "Your request: Look!\n📎 a.jpg")
    }
    func testSendWaitsForYourPhoto() async throws {
        let sheet = SlowSheet(), store = await open(sheet), shelf = store.shelf("ask")
        sheet.going = true; store.words["ask"] = "Look!"
        shelf.add([file("a.jpg", 9)], for: "")
        let send = Task { await store.files(for: "ask", "Look!") }
        await until { store.toast?.text == "Uploading… Then it goes out by itself." }
        XCTAssertTrue(shelf.busy); XCTAssertEqual(kept, "Look!\n📎 a.jpg", "the phone may stop the app now, so it's written down"); XCTAssertNil(store.notice)
        let twice = await store.files(for: "ask", "Look!"); XCTAssertNil(twice, "a second tap sends nothing twice")
        shelf.add([file("late.jpg", 9)], for: ""); XCTAssertEqual(shelf.files.count, 1, "nothing new comes in now")
        sheet.going = false
        let files = await send.value
        XCTAssertEqual(files?.map(\.name), ["a.jpg"]); XCTAssertNil(store.toast); XCTAssertFalse(shelf.busy); XCTAssertTrue(shelf.files.isEmpty)
        await ask(store, "Look!", files ?? []); XCTAssertNil(kept)
    }
    func testYouChangedSomethingMeanwhile() async throws {
        for takeOut in [false, true] {
            let sheet = SlowSheet(), store = await open(sheet), shelf = store.shelf("ask")
            sheet.going = true; store.words["ask"] = "Look!"
            shelf.add([file("a.jpg", 9), file("b.jpg", 9)], for: "")
            let send = Task { await store.files(for: "ask", "Look!") }
            await until { shelf.busy }
            if takeOut { shelf.remove(shelf.files[1]) } else { store.words["ask"] = "Look here!"; sheet.going = false } // Nobody waits for the slow one any more.
            let files = await send.value
            XCTAssertNil(files); XCTAssertEqual(store.toast?.text, "You changed something. Tap the send button once more."); XCTAssertEqual(shelf.files.count, takeOut ? 1 : 2); XCTAssertNil(kept)
            sheet.going = false
        }
    }
    func testAFileThatDidntGetThereTriesAgain() async throws {
        let sheet = SlowSheet(), store = await open(sheet), shelf = store.shelf("ask")
        sheet.full = true; shelf.add([file("a.jpg", 9)], for: "")
        await until { shelf.files.first?.step == .not }; XCTAssertEqual(store.toast?.text, "Full.")
        var files = await store.files(for: "ask", ""); XCTAssertNil(files); XCTAssertEqual(store.toast?.text, "Full.", "it says why"); XCTAssertEqual(shelf.files.count, 1); XCTAssertNil(kept)
        sheet.full = false
        files = await store.files(for: "ask", ""); XCTAssertEqual(files?.count, 1)
    }
    /// Your photo is still in iCloud, and then the phone can't open it. The note says so, and your words stay.
    func testAPhotoThatDoesntOpenAfterSend() async throws {
        let store = await open(SlowSheet()), shelf = store.shelf("ask"); var open = false
        store.words["ask"] = "Look!"
        shelf.add([Attached("Photo.jpg", photo: true) { while !open { try await Task.sleep(for: .milliseconds(10)) }; throw Attached.closed("Photo.jpg") }], for: "")
        let send = Task { await store.files(for: "ask", "Look!") }
        await until { shelf.busy }; open = true
        let files = await send.value
        XCTAssertNil(files); XCTAssertEqual(store.toast?.text, "Soba can’t open Photo.jpg."); XCTAssertTrue(shelf.files.isEmpty); XCTAssertEqual(store.words["ask"], "Look!")
    }
    /// A bro takes the card away while your photo is still going up, or you sign out, or you tap a button on it.
    func testTheCardGoesAwayMeanwhile() async throws {
        for way in ["gone", "out", "button"] {
            let sheet = SlowSheet(), store = await open(sheet), card = try XCTUnwrap(store.data?[.inbox].first), shelf = store.shelf(card.id)
            sheet.going = true; store.words[card.id] = "This one"; store.versions[card.id] = card.version
            shelf.add([file("a.jpg", 9)], for: card.version)
            let send = Task { await store.files(for: card.id, "This one") }
            await until { shelf.busy }
            switch way {
            case "gone": for row in 3...6 { await sheet.sheet.set("In", row, card.col, "") }; await store.refresh()
            case "out": await store.leave()
            default: store.settled(card)
            }
            let files = await send.value
            XCTAssertNil(files, way); XCTAssertTrue(shelf.files.isEmpty, way); XCTAssertNil(store.words[card.id], way); XCTAssertEqual(sheet.steps, [], way)
            if way == "out" { XCTAssertNil(store.notice); XCTAssertNil(kept); XCTAssertEqual(store.phase, .welcome) }
            else { XCTAssertEqual(store.notice?.contains("“This one\n📎 a.jpg”"), true, store.notice ?? "none"); XCTAssertNotEqual(store.toast?.text.hasPrefix("You changed"), true) }
            store.seen()
        }
    }
    /// Whoever signs in next never gets your photo.
    func testANewSignInStartsEmpty() async throws {
        let store = await open(SlowSheet()), shelf = store.shelf("ask")
        shelf.add([file("a.jpg", 9)], for: ""); await until { shelf.there }
        await store.signIn(picking: true) { _ in throw CancellationError() }
        XCTAssertTrue(shelf.files.isEmpty); XCTAssertTrue(store.shelf("ask").files.isEmpty)
    }
    func testInMadeUpDataNothingLeavesThePhone() async throws {
        let store = Store(info: [:], memory: memory); await store.openDemo(step: .seconds(60))
        let shelf = store.shelf("ask"); shelf.add([file("a.jpg", 600_000)], for: ""); await until { shelf.there }
        let files = shelf.take(); XCTAssertEqual(Shelf.together("Look!", files), "Look!\n📎 a.jpg")
        let ok = await ask(store, "Look!", files); XCTAssertTrue(ok); XCTAssertEqual(PretendDrive.asked, [])
        shelf.add([file("b.jpg", 9)], for: ""); await store.leave(); XCTAssertTrue(shelf.files.isEmpty)
    }
}

/// Stands in for Google Drive. Nothing goes out to the real one.
private final class PretendDrive: URLProtocol {
    struct One { var name: String, type: String, data: Data, home: String }
    private static let lock = NSLock()
    nonisolated(unsafe) private static var log: [String] = [], all: [String: One] = [:], ways: [String: One] = [:], numbers = 0, folders = 0, folder: String?
    static var asked: [String] { lock.withLock { log } }
    static var files: [String: One] { lock.withLock { all } }
    /// What it says instead of a yes, the next times. 0 means: no net, so nothing got there.
    nonisolated(unsafe) static var no: [String: [(Int, String)]] = [:]
    /// It does this one thing, and then the answer gets lost.
    nonisolated(unsafe) static var lost: String?
    nonisolated(unsafe) static var elsewhere = false, keyOnTheWay = false
    static func reset() { lock.withLock { log = []; all = [:]; ways = [:]; numbers = 0; folders = 0; folder = nil; trashed = nil }; no = [:]; lost = nil; elsewhere = false; keyOnTheWay = false }
    static func noFolder() { lock.withLock { folder = nil } }
    /// Google still takes files for a folder in the trash.
    static func trash() { lock.withLock { trashed = folder; folder = nil } }
    nonisolated(unsafe) private static var trashed: String?
    override class func canInit(with request: URLRequest) -> Bool { request.url?.host()?.hasSuffix("googleapis.com") == true || request.url?.host() == "elsewhere.example" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    private func body() -> Data {
        guard let s = request.httpBodyStream else { return request.httpBody ?? Data() }
        s.open(); defer { s.close() }
        var all = Data(), some = [UInt8](repeating: 0, count: 65536)
        while true { let n = s.read(&some, maxLength: some.count); if n <= 0 { return all }; all.append(contentsOf: some[0..<n]) }
    }
    private struct About: Decodable { var id: String?, name: String, parents: [String]? }

    override func startLoading() {
        let url = request.url!, query = url.query() ?? "", method = request.httpMethod ?? "", sent = body()
        func header(_ n: String) -> String { request.value(forHTTPHeaderField: n) ?? "" }
        let what = url.path().contains("generateIds") ? "GET ids" : query.contains("uploadType=resumable") ? "POST resumable" : query.contains("uploadType=multipart") ? "POST multipart"
            : method == "PUT" ? "PUT \(header("Content-Range"))" : url.path() == "/drive/v3/files" ? "\(method) folder" : "\(method) \(url.path())"
        if url.host() == "oauth2.googleapis.com" { return answer(200, #"{"access_token": "miso", "expires_in": 3600}"#) }
        let key = method == "PUT" ? "PUT" : what, (code, said, more) = Self.lock.withLock { () -> (Int, String, [String: String]) in
            Self.log.append(what)
            if method == "PUT", !header("Authorization").isEmpty { Self.keyOnTheWay = true }
            if var next = Self.no[key], !next.isEmpty { let (code, words) = next.removeFirst(); Self.no[key] = next; return (code, words, [:]) }
            switch what {
            case "GET ids": Self.numbers += 1; return (200, #"{"ids": ["file-\#(Self.numbers)"]}"#, [:])
            case _ where method == "GET" && url.path().hasPrefix("/drive/v3/files/"):
                if url.lastPathComponent == Self.folder || url.lastPathComponent == Self.trashed { return (200, #"{"trashed": \#(url.lastPathComponent == Self.trashed)}"#, [:]) }
                guard let one = Self.all[url.lastPathComponent] else { return (404, "{}", [:]) }
                if query == "alt=media" { Self.whole = one.data; return (200, "whole", [:]) }
                return (200, #"{"mimeType": "\#(one.type)", "size": "\#(one.data.count)"}"#, [:])
            case "GET folder": return (200, Self.folder.map { #"{"files": [{"id": "\#($0)"}]}"# } ?? #"{"files": []}"#, [:])
            case "POST folder": Self.folders += 1; Self.folder = "folder-\(Self.folders)"; return (200, #"{"id": "\#(Self.folder!)"}"#, [:])
            case "POST resumable", "POST multipart":
                // The first part says the name, the second one is the file.
                var about = sent, data = Data(), type = header("X-Upload-Content-Type")
                if what == "POST multipart" {
                    let cut = Data("--\(header("Content-Type").components(separatedBy: "boundary=").last!)".utf8), gap = Data("\r\n\r\n".utf8), first = sent.range(of: gap)!, second = sent.range(of: cut, in: first.upperBound..<sent.endIndex)!
                    let start = sent.range(of: gap, in: second.upperBound..<sent.endIndex)!, end = sent.range(of: cut, options: .backwards)!
                    about = sent.subdata(in: first.upperBound..<second.lowerBound - 2); data = sent.subdata(in: start.upperBound..<end.lowerBound - 2)
                    type = String(decoding: sent.subdata(in: second.upperBound..<start.lowerBound), as: UTF8.self).components(separatedBy: "Content-Type: ").last!
                }
                let a = try! JSONDecoder().decode(About.self, from: about), id = a.id!, home = a.parents![0]
                if home != Self.folder && home != Self.trashed { return (404, #"{"error": {"errors": [{"reason": "notFound"}]}}"#, [:]) }
                if Self.all[id] != nil { return (409, "{}", [:]) }
                let one = One(name: a.name, type: type, data: data, home: home)
                if what == "POST multipart" { Self.all[id] = one; return (200, #"{"id": "\#(id)"}"#, [:]) }
                Self.ways[id] = one
                return (200, "", ["Location": Self.elsewhere ? "https://elsewhere.example/upload/\(id)" : "https://www.googleapis.com/upload/drive/v3/files?uploadType=way&upload_id=\(id)"])
            default: // A piece.
                let id = query.components(separatedBy: "upload_id=").last!, part = header("Content-Range").dropFirst(6).split { "-/".contains($0) }.compactMap { Int($0) }
                guard var one = Self.ways[id], part.count == 3, part[0] == one.data.count, part[1] - part[0] + 1 == sent.count else { return (400, "{}", [:]) }
                one.data += sent; Self.ways[id] = one
                if one.data.count < part[2] { return (308, "", ["Range": "bytes=0-\(one.data.count - 1)"]) }
                Self.all[id] = one; Self.ways[id] = nil
                return (200, #"{"id": "\#(id)"}"#, [:])
            }
        }
        if code == 0 { return client!.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet)) }
        if Self.lost == key { Self.lost = nil; client?.urlProtocol(self, didFailWithError: URLError(.networkConnectionLost)); return }
        answer(code, said, more, said == "whole" ? Self.whole : nil)
    }
    nonisolated(unsafe) private static var whole = Data()
    private func answer(_ code: Int, _ said: String, _ headers: [String: String] = [:], _ data: Data? = nil) {
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: "HTTP/1.1", headerFields: headers)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data ?? Data(said.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

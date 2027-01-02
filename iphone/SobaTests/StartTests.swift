import XCTest
@testable import Soba

/// Opening the app after a long break. The sign-in page only shows when Google really says no.
final class StartTests: XCTestCase {
    private var before: String?
    override func setUp() {
        before = Keychain.read()
        XCTAssertTrue(URLProtocol.registerClass(SlowGoogle.self))
    }
    override func tearDown() {
        URLProtocol.unregisterClass(SlowGoogle.self)
        Keychain.save(before)
    }
    @MainActor private func make(_ signIn: String?) -> Store {
        Keychain.save(signIn)
        let store = Store(info: ["GoogleClientID": "test.apps.googleusercontent.com", "SheetID": "test"], memory: UserDefaults(suiteName: "start-\(UUID().uuidString)")!)
        store.words["ask"] = "Noodles?"
        XCTAssertEqual(store.phase, .starting, "nobody knows yet, so no sign-in page")
        return store
    }
    /// Starts the app and looks at it twice: while Google is still thinking, and after that.
    @MainActor private func start(_ store: Store) async throws -> Store.Phase {
        let job = Task { await store.start() }
        try await Task.sleep(for: .milliseconds(150))
        let meanwhile = store.phase
        XCTAssertNil(store.data)
        await job.value
        return meanwhile
    }

    @MainActor func testASlowAnswerNeverShowsTheSignInPage() async throws {
        for (code, body) in [(0, ""), (503, "{}")] { // No net, and Google has a bad day.
            SlowGoogle.answer = (code, body)
            let store = make("an old sign-in")
            let meanwhile = try await start(store)
            XCTAssertEqual(meanwhile, .open); XCTAssertEqual(store.phase, .open)
            XCTAssertTrue(store.problem.filled); XCTAssertTrue(store.auth.signedIn); XCTAssertEqual(store.words["ask"], "Noodles?")
        }
    }
    @MainActor func testOnlyAnEndedSignInShowsTheSignInPage() async throws {
        SlowGoogle.answer = (400, #"{"error": "invalid_grant"}"#)
        let store = make("an old sign-in")
        let meanwhile = try await start(store)
        XCTAssertEqual(meanwhile, .open); XCTAssertEqual(store.phase, .welcome)
        XCTAssertTrue(store.problem.hasPrefix(SobaError.again)); XCTAssertTrue(store.problem.contains("weren’t saved"))
        XCTAssertNil(store.words["ask"]); XCTAssertFalse(store.problem.contains("Noodles")); XCTAssertFalse(store.auth.signedIn)
    }
    @MainActor func testANewUserSeesTheSignInPageAtOnce() async throws {
        let store = make(nil)
        let meanwhile = try await start(store)
        XCTAssertEqual(meanwhile, .welcome); XCTAssertEqual(store.phase, .welcome); XCTAssertEqual(store.problem, "")
    }
}

/// Every language has every line, with the same places for names and numbers. The same language list is in project.yml.
final class LanguageTests: XCTestCase {
    private struct Book: Decodable {
        struct Line: Decodable { var localizations: [String: Words]? }
        struct Words: Decodable { struct Unit: Decodable { var value: String }; var stringUnit: Unit? }
        var strings: [String: Line]
    }
    /// The first %@ is 1, the second is 2, or it says so itself, like %2$@.
    private func holes(_ s: String) -> [String] {
        s.matches(of: /%(?:(\d+)\$)?(@|lld)/).enumerated().map { "\($1.output.1.map(String.init) ?? "\($0 + 1)")\($1.output.2)" }.sorted()
    }
    func testNoLineIsMissing() throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "Soba/Localizable.xcstrings")
        guard let data = try? Data(contentsOf: file) else { throw XCTSkip("Only a simulator can read the project's files.") }
        let lines = try JSONDecoder().decode(Book.self, from: data).strings.filter { !["Soba", "%@%@"].contains($0.key) } // These two are the same everywhere.
        let languages = Set(lines.values.flatMap { ($0.localizations ?? [:]).keys }).subtracting(["en"])
        XCTAssertGreaterThan(lines.count, 190); XCTAssertTrue(languages.isSuperset(of: ["ko", "ja"]))
        XCTAssertEqual(Set(Bundle.main.infoDictionary?["CFBundleLocalizations"] as? [String] ?? []), languages.union(["en"]))
        XCTAssertEqual(Set(Language.choices.map(\.0)), languages.union(["en"]), "every language is in the list under More")
        for l in languages {
            XCTAssertNotNil(Bundle.main.path(forResource: l, ofType: "lproj"), "no \(l) in the app")
            for (k, line) in lines {
                let v = line.localizations?[l]?.stringUnit?.value ?? ""
                XCTAssertTrue(v.filled, "\(l) has no words for “\(k)”")
                XCTAssertEqual(holes(v), holes(k), "\(l): “\(v)”")
            }
        }
    }
}

/// The language you pick under More. The simulator itself speaks English here.
final class PickedLanguageTests: XCTestCase {
    override func setUp() { Language.shared.picked = nil } // Somebody may have picked one on this simulator.
    override func tearDown() { Language.shared.picked = nil }

    @MainActor func testEveryLanguageAndBack() {
        let words = { [say("Sign out"), Soba.shown("Done"), say("\(3) things for you"), Store.days(2), Soba.short("2026-12-27 21:10 JST", today: "2026-12-28")] }
        let english = words()
        Language.shared.picked = "ja"; XCTAssertEqual(words(), ["ログアウト", "完了", "確認待ち 3件", "2日", "12月27日 21:10"])
        Language.shared.picked = "ko"; XCTAssertEqual(words(), ["로그아웃", "완료", "확인할 일 3개", "2일", "12월 27일 21:10"])
        Language.shared.picked = "en"; XCTAssertEqual(words(), english)
        Language.shared.picked = nil; XCTAssertEqual(words(), english)
    }
    /// The phone remembers it. Something odd in the memory means “Automatic”.
    func testItStays() {
        let memory = UserDefaults(suiteName: "language-\(UUID().uuidString)")!
        XCTAssertNil(Language(memory: memory).picked)
        Language(memory: memory).picked = "ko"; XCTAssertEqual(Language(memory: memory).picked, "ko")
        let back = Language(memory: memory); back.picked = "xx"; XCTAssertNil(back.picked); XCTAssertNil(Language(memory: memory).picked)
        for odd in ["", "xx", "日本語", "JA"] { memory.set(odd, forKey: "language"); XCTAssertNil(Language(memory: memory).picked, odd) }
    }
    /// The page you look at changes by itself, and what the sheet says stays as it is.
    @MainActor func testTheSheetKeepsItsWords() async throws {
        let store = Store(info: [:], memory: UserDefaults(suiteName: "sheet-\(UUID().uuidString)")!)
        await store.openDemo()
        let before = store.data, first = try XCTUnwrap(store.data?.forYou.first)
        store.words[first.code] = "half a sen"
        var told = false
        withObservationTracking { _ = say("Home") } onChange: { told = true }
        Language.shared.picked = "ja"
        XCTAssertTrue(told, "a page with Soba's words draws itself again")
        await store.refresh()
        XCTAssertEqual(store.data, before); XCTAssertEqual(store.words[first.code], "half a sen")
        XCTAssertEqual(Soba.statuses, ["To do", "In progress", "Waiting", "Stuck", "Done"])
        XCTAssertEqual(first.quick, store.data?.forYou.first?.quick)
    }
}

/// Two people, one phone. Late work from Miso never gets Taro's sign-in, and a late answer for Miso never changes it.
final class TwoPeopleTests: XCTestCase {
    private var before: String?
    override func setUp() { before = Keychain.read(); TwoGoogles.reset(); XCTAssertTrue(URLProtocol.registerClass(TwoGoogles.self)); Keychain.save("miso") }
    override func tearDown() { URLProtocol.unregisterClass(TwoGoogles.self); Keychain.save(before) }
    private let area = Area(tab: "Out", row: 3, col: 3, rows: 1, cols: 1)
    private func sheet(_ auth: GoogleAuth) -> GoogleSheets { GoogleSheets(sheetID: "test", auth: auth) }
    private func signedOut<T>(_ job: Task<T, Error>) async -> Bool { do { _ = try await job.value; return false } catch { return (error as? SobaError)?.signedOut == true } }

    func testALateRenewalNeverReachesTheNextPerson() async throws {
        for no in [false, true] { // Google renews Miso's sign-in, or says that it's over. Both come late.
            Keychain.save("miso"); TwoGoogles.reset(); TwoGoogles.slow = ["miso": 0.4]; TwoGoogles.ended = no ? ["miso"] : []
            let auth = GoogleAuth(clientID: "test.apps.googleusercontent.com"), miso = sheet(auth), area = area
            let late = Task { try await miso.read([area]) }
            try await Task.sleep(for: .milliseconds(100))
            await auth.signOut(); XCTAssertNil(Keychain.read())
            try await auth.finish(["code": "taro"])
            let taro = sheet(auth)
            _ = try await taro.read([area]) // Miso's answer is still on its way here.
            let stopped = await signedOut(late); XCTAssertTrue(stopped)
            try await Task.sleep(for: .milliseconds(500))
            _ = try await taro.read([area]); try await taro.write(area, [["Noodles"]])
            XCTAssertEqual(TwoGoogles.used, ["taro", "taro", "taro"]); XCTAssertEqual(Keychain.read(), "taro")
        }
    }
    /// Taro needs a new access, too, while Miso's is still on its way. Each one waits only for their own.
    func testTwoRenewalsAtOnce() async throws {
        TwoGoogles.slow = ["miso": 0.4]; TwoGoogles.short = true
        let auth = GoogleAuth(clientID: "test.apps.googleusercontent.com"), miso = sheet(auth), area = area
        let late = Task { try await miso.read([area]) }
        try await Task.sleep(for: .milliseconds(100))
        await auth.signOut(); try await auth.finish(["code": "taro"])
        _ = try await sheet(auth).read([area])
        let stopped = await signedOut(late); XCTAssertTrue(stopped)
        XCTAssertEqual(TwoGoogles.used, ["taro"]); XCTAssertEqual(Keychain.read(), "taro")
    }
    /// The phone woke Soba for a look, and Miso signs out in the middle of it. Nothing rings, and nothing is remembered.
    @MainActor func testALateLookStaysQuiet() async throws {
        let memory = UserDefaults(suiteName: "look-\(UUID().uuidString)")!
        let store = Store(info: ["GoogleClientID": "test.apps.googleusercontent.com", "SheetID": "test"], memory: memory)
        TwoGoogles.slow = ["sheet": 0.3]; TwoGoogles.full = true
        let miso = sheet(store.auth), late = Task { await store.look(miso) }
        try await Task.sleep(for: .milliseconds(100)); XCTAssertEqual(TwoGoogles.used, ["miso"])
        await store.auth.signOut(); store.forgetSeen()
        let words = await late.value
        XCTAssertNil(words); XCTAssertNil(memory.object(forKey: "known"))
        // The same look with nobody leaving does remember. So this test really looks.
        await store.auth.signOut(); try await store.auth.finish(["code": "taro"])
        _ = await store.look(sheet(store.auth)); XCTAssertNotNil(memory.object(forKey: "known"))
    }
    func testOldWorkNeverUsesTheNextSignIn() async throws {
        let auth = GoogleAuth(clientID: "test.apps.googleusercontent.com"), miso = sheet(auth), area = area
        _ = try await miso.read([area])
        // This one is on its way when Miso signs out. Google says 401, so the app would ask for a new sign-in and try again.
        TwoGoogles.slow = ["sheet": 0.3]; TwoGoogles.refused = ["miso"]
        let late = Task { try await miso.write(area, [["Miso's words"]]) }
        try await Task.sleep(for: .milliseconds(100))
        await auth.signOut(); try await auth.finish(["code": "taro"])
        let first = await signedOut(late); XCTAssertTrue(first)
        // And this one only begins now.
        let next = Task { try await miso.write(area, [["Miso's words"]]) }
        let second = await signedOut(next); XCTAssertTrue(second)
        XCTAssertEqual(TwoGoogles.used, ["miso", "miso"], "nothing of Miso's went out as Taro")
    }
    /// Google ended the sign-in, so nobody tapped “Sign out”. The next sign-in turns the page all the same.
    func testANewSignInEndsTheOldOne() async throws {
        let auth = GoogleAuth(clientID: "test.apps.googleusercontent.com"), miso = sheet(auth), area = area
        try await auth.finish(["code": "taro"])
        let late = Task { try await miso.read([area]) }
        let stopped = await signedOut(late); XCTAssertTrue(stopped); XCTAssertEqual(TwoGoogles.used, []); XCTAssertEqual(Keychain.read(), "taro")
        // Google gives no lasting sign-in for the next one? Then Taro's doesn't stay for them either.
        TwoGoogles.forgetful = true
        do { try await auth.finish(["code": "yuzu"]); XCTFail("nothing to keep") } catch {}
        XCTAssertNil(Keychain.read())
        let now = sheet(auth), empty = Task { try await now.read([area]) }
        let out = await signedOut(empty); XCTAssertTrue(out)
    }
    /// Many small jobs of Miso at once, some in the middle of two steps, while Taro signs in. Not one of them goes out as Taro.
    func testManyJobsAtOnce() async throws {
        for wait in [0.0, 0.05, 0.15] {
            Keychain.save("miso"); TwoGoogles.reset(); TwoGoogles.slow = ["miso": 0.1, "sheet": 0.1]
            let auth = GoogleAuth(clientID: "test.apps.googleusercontent.com"), old = sheet(auth), area = area
            let jobs = (0..<20).map { n in Task { for _ in 0..<3 { if n % 2 == 0 { _ = try await old.read([area]) } else { try await old.write(area, [["Miso \(n)"]]) } } } }
            try await Task.sleep(for: .seconds(wait))
            await auth.signOut(); try await auth.finish(["code": "taro"])
            let start = TwoGoogles.used.count
            for j in jobs { _ = await j.result }
            XCTAssertFalse(TwoGoogles.used.contains("taro"), "after \(wait) s"); XCTAssertEqual(Keychain.read(), "taro")
            XCTAssertLessThanOrEqual(TwoGoogles.used.count - start, 20, "nothing new starts after the sign-out")
            _ = try await sheet(auth).read([area]); XCTAssertEqual(TwoGoogles.used.last, "taro")
        }
    }
    @MainActor private func app(_ memory: UserDefaults) -> Store { Store(info: ["GoogleClientID": "test.apps.googleusercontent.com", "SheetID": "test"], memory: memory) }
    /// Miso signs out while a save is on its way, and the phone stops the app right then. The next start, or the next look in the background, ends the sign-out first.
    @MainActor func testTheAppStopsInTheMiddleOfASignOut() async throws {
        for background in [false, true] {
            Keychain.save("miso"); TwoGoogles.reset()
            let memory = UserDefaults(suiteName: "stop-\(UUID().uuidString)")!, store = app(memory)
            await store.start(); XCTAssertEqual(store.phase, .open)
            let saving = Task { await store.save("Miso's words") { _ in try await Task.sleep(for: .seconds(1)) } }
            try await Task.sleep(for: .milliseconds(100))
            let leaving = Task { await store.leave() }
            try await Task.sleep(for: .milliseconds(200))
            XCTAssertEqual(store.phase, .welcome); XCTAssertEqual(Keychain.read(), "miso", "Miso's save still needs it")
            await store.wakeUp(); XCTAssertEqual(Keychain.read(), "miso", "a look in the same app doesn't cut the save off")
            let seen = TwoGoogles.used.count, next = app(memory)
            if background { await next.wakeUp() } else { await next.start(); XCTAssertEqual(next.phase, .welcome); XCTAssertTrue(next.problem.contains("before everything was saved")) }
            XCTAssertNil(Keychain.read()); XCTAssertEqual(TwoGoogles.used.count, seen, "nobody looks at Miso's sheet any more")
            _ = await saving.value; await leaving.value
        }
    }
    /// A sign-out that ended well leaves nothing behind. The next start opens Taro's sheet, not the start page.
    @MainActor func testAfterAGoodSignOutTheNextStartOpens() async throws {
        let memory = UserDefaults(suiteName: "good-\(UUID().uuidString)")!, store = app(memory)
        await store.start(); await store.leave(); XCTAssertNil(Keychain.read()); XCTAssertFalse(store.stillLeaving)
        await store.signIn { try await store.auth.finish(["code": "taro"]) }
        let next = app(memory); await next.start()
        XCTAssertEqual(next.phase, .open); XCTAssertEqual(Keychain.read(), "taro")
        // The made-up data has no sign-in to end.
        await next.openDemo(); await next.leave(); XCTAssertFalse(next.stillLeaving); XCTAssertEqual(Keychain.read(), "taro")
    }
    /// You delete something from Bin? Then Google gets the number of the tab that's really called Bin, just these boxes, and just these words.
    func testDeletingAsksGoogleForJustTheseBoxesAndWords() async throws {
        let google = GoogleSheets(sheetID: "test", auth: GoogleAuth(clientID: "test.apps.googleusercontent.com")), words = "Out | Your request: “Tea?” ~*?\nYes | 1 + 1"
        let rows = try await google.rows(of: "Bin"); XCTAssertEqual(rows, 90)
        let one = try await google.swap(Area(tab: "Bin", row: 5, col: 2, rows: 1, cols: 1), words, "x"), all = try await google.swap(Area(tab: "Bin", row: 1, col: 2, rows: nil, cols: 1), words, "")
        let none = try await google.swap(Area(tab: "Lost", row: 5, col: 2, rows: 1, cols: 1), words, "")
        XCTAssertEqual([one, all, none], [1, 1, 0]); XCTAssertEqual(TwoGoogles.swapped.count, 2, "no such tab? Then nothing goes out")
        func body(_ box: NSDictionary, _ new: String) -> NSDictionary { ["requests": [["findReplace": ["range": box, "find": words, "replacement": new, "matchCase": true, "matchEntireCell": true] as NSDictionary] as NSDictionary] as NSArray] }
        let sent = try TwoGoogles.swapped.map { try JSONSerialization.jsonObject(with: Data($0.utf8)) as? NSDictionary }
        XCTAssertEqual(sent, [body(["sheetId": 7, "startRowIndex": 4, "endRowIndex": 5, "startColumnIndex": 1, "endColumnIndex": 2], "x"), body(["sheetId": 7, "startRowIndex": 0, "startColumnIndex": 1, "endColumnIndex": 2], "")])
    }
    /// The same through the whole app: a slow start as Miso, sign out, and Taro signs in.
    @MainActor func testTheWholeAppKeepsThemApart() async throws {
        TwoGoogles.slow = ["miso": 0.4]
        let store = Store(info: ["GoogleClientID": "test.apps.googleusercontent.com", "SheetID": "test"], memory: UserDefaults(suiteName: "two-\(UUID().uuidString)")!)
        let start = Task { await store.start() }
        try await Task.sleep(for: .milliseconds(100)); XCTAssertEqual(store.phase, .open)
        await store.leave(); XCTAssertEqual(store.phase, .welcome)
        await store.signIn { try await store.auth.finish(["code": "taro"]) }
        await start.value; try await Task.sleep(for: .milliseconds(500)); await store.refresh()
        XCTAssertEqual(store.phase, .open, "Miso's late answer doesn't close Taro's page")
        XCTAssertEqual(Set(TwoGoogles.used), ["taro"]); XCTAssertEqual(Keychain.read(), "taro")
    }
}

/// Stands in for Google, for more than one person. Nothing goes out to the real one.
private final class TwoGoogles: URLProtocol {
    private static let lock = NSLock()
    /// Whose access each look at the sheet came with.
    nonisolated(unsafe) private static var names: [String] = []
    static var used: [String] { lock.withLock { names } }
    nonisolated(unsafe) static var slow: [String: Double] = [:]
    nonisolated(unsafe) static var ended: Set<String> = []
    nonisolated(unsafe) static var refused: Set<String> = []
    nonisolated(unsafe) static var forgetful = false
    /// Google's access is over right away, so every look needs a new one.
    nonisolated(unsafe) static var short = false
    /// An empty box for everything the app asked for, so a whole look works. Not for a whole start: then the app would ask if it may send notes, and nobody taps in a test.
    nonisolated(unsafe) static var full = false
    /// What the app sent to swap some words.
    nonisolated(unsafe) static var swapped: [String] = []
    static func reset() { lock.withLock { names = [] }; swapped = []; slow = [:]; ended = []; refused = []; forgetful = false; short = false; full = false }
    override class func canInit(with request: URLRequest) -> Bool { request.url?.host()?.hasSuffix("googleapis.com") == true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    private var words: String {
        guard let s = request.httpBodyStream else { return String(decoding: request.httpBody ?? Data(), as: UTF8.self) }
        s.open(); defer { s.close() }
        var bytes = [UInt8](repeating: 0, count: 4096); let n = s.read(&bytes, maxLength: bytes.count)
        return String(decoding: bytes.prefix(max(0, n)), as: UTF8.self)
    }
    override func startLoading() {
        var code = 200, body = "{}", wait = 0.0
        if request.url?.host() == "oauth2.googleapis.com" {
            let who = words.split(separator: "&").first { $0.hasPrefix("code=") || $0.hasPrefix("refresh_token=") }?.split(separator: "=").last.map(String.init) ?? "nobody"
            wait = Self.slow[who] ?? 0
            if Self.ended.contains(who) { code = 400; body = #"{"error": "invalid_grant"}"# }
            else { body = #"{"access_token": "\#(who)", "expires_in": \#(Self.short ? 0 : 3600)\#(Self.forgetful ? "" : #", "refresh_token": "\#(who)""#)}"# }
        } else {
            let who = request.value(forHTTPHeaderField: "Authorization")?.replacingOccurrences(of: "Bearer ", with: "") ?? "nobody"
            Self.lock.withLock { Self.names.append(who) }
            wait = Self.slow["sheet"] ?? 0
            if Self.refused.contains(who) { code = 401 }
            if request.url?.path().hasSuffix(":batchUpdate") == true { Self.swapped.append(words); body = #"{"replies": [{"findReplace": {"occurrencesChanged": 1}}]}"# }
            if request.url?.query(percentEncoded: false)?.contains("sheets.properties") == true { body = #"{"sheets": [{"properties": {"sheetId": 0, "title": "Hall"}}, {"properties": {"sheetId": 7, "title": "Bin", "gridProperties": {"rowCount": 90}}}]}"# }
            if Self.full {
                let boxes = request.url?.query()?.components(separatedBy: "ranges=").count ?? 1
                body = #"{"valueRanges": [\#(Array(repeating: "{}", count: boxes - 1).joined(separator: ","))]}"#
            }
        }
        DispatchQueue.global().asyncAfter(deadline: .now() + wait) { [self, code, body] in
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(body.utf8))
            client?.urlProtocolDidFinishLoading(self)
        }
    }
}

/// Stands in for Google, and takes its time. 0 means no net. Nothing goes out to the real one.
private final class SlowGoogle: URLProtocol {
    nonisolated(unsafe) static var answer = (0, "")
    override class func canInit(with request: URLRequest) -> Bool { request.url?.host()?.hasSuffix("googleapis.com") == true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        let (code, body) = Self.answer
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.4) { [self] in
            guard code != 0 else { client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet)); return }
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(body.utf8))
            client?.urlProtocolDidFinishLoading(self)
        }
    }
}

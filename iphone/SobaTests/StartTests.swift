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
        await store.signIn { _ in try await store.auth.finish(["code": "taro"]); return nil }
        let next = app(memory); await next.start()
        XCTAssertEqual(next.phase, .open); XCTAssertEqual(Keychain.read(), "taro")
        // The made-up data has no sign-in to end.
        await next.openDemo(); await next.leave(); XCTAssertFalse(next.stillLeaving); XCTAssertEqual(Keychain.read(), "taro")
    }
    /// The same through the whole app: a slow start as Miso, sign out, and Taro signs in.
    @MainActor func testTheWholeAppKeepsThemApart() async throws {
        TwoGoogles.slow = ["miso": 0.4]
        let store = Store(info: ["GoogleClientID": "test.apps.googleusercontent.com", "SheetID": "test"], memory: UserDefaults(suiteName: "two-\(UUID().uuidString)")!)
        let start = Task { await store.start() }
        try await Task.sleep(for: .milliseconds(100)); XCTAssertEqual(store.phase, .open)
        await store.leave(); XCTAssertEqual(store.phase, .welcome)
        await store.signIn { _ in try await store.auth.finish(["code": "taro"]); return nil }
        await start.value; try await Task.sleep(for: .milliseconds(500)); await store.refresh()
        XCTAssertEqual(store.phase, .open, "Miso's late answer doesn't close Taro's page")
        XCTAssertEqual(Set(TwoGoogles.used), ["taro"]); XCTAssertEqual(Keychain.read(), "taro")
    }
}

/// Soba asks Google only for the sheet you pick, and the phone remembers which one.
final class OneSheetTests: XCTestCase {
    private var before: String?
    override func setUp() { before = Keychain.read(); TwoGoogles.reset(); XCTAssertTrue(URLProtocol.registerClass(TwoGoogles.self)); Keychain.save(nil) }
    override func tearDown() { URLProtocol.unregisterClass(TwoGoogles.self); Keychain.save(before) }
    private let id = "test.apps.googleusercontent.com", light = "https://www.googleapis.com/auth/drive.file"
    private func memory() -> UserDefaults { UserDefaults(suiteName: "sheet-\(UUID().uuidString)")! }
    @MainActor private func app(_ sheet: String, _ memory: UserDefaults) -> Store { Store(info: ["GoogleClientID": id, "SheetID": sheet], memory: memory) }

    func testTheSmallQuestion() {
        let auth = GoogleAuth(clientID: id)
        for picking in [false, true] {
            let page = URLComponents(url: auth.page(picking: picking, state: "s", verifier: "v"), resolvingAgainstBaseURL: false)
            let asked = Dictionary((page?.queryItems ?? []).map { ($0.name, $0.value) }) { a, _ in a }
            XCTAssertEqual(page?.host, "accounts.google.com"); XCTAssertEqual(asked["scope"], light, "nothing else, ever")
            XCTAssertEqual([asked["client_id"], asked["state"], asked["code_challenge"], asked["code_challenge_method"], asked["redirect_uri"], asked["response_type"]],
                           [id, "s", GoogleAuth.challenge("v"), "S256", "com.googleusercontent.apps.test:/oauth2redirect", "code"])
            XCTAssertEqual([asked["prompt"], asked["trigger_onepick"], asked["mimetypes"]], picking ? ["consent", "true", "application/vnd.google-apps.spreadsheet"] : ["select_account", nil, nil])
        }
    }
    func testWhatGoogleSendsBack() throws {
        func read(_ s: String, picking: Bool = true) throws -> String? { try GoogleAuth.answer(URL(string: "com.googleusercontent.apps.test:/oauth2redirect?\(s)")!, state: "mine", picking: picking).sheet }
        for (sent, sheet) in [("a-Sheet_1", "a-Sheet_1"), ("one,two", "one"), ("one%2Ctwo", "one"), ("one/../two", "one"), ("one%3Fkey", "one")] { XCTAssertEqual(try read("state=mine&code=c&picked_file_ids=\(sent)"), sheet) }
        XCTAssertNil(try read("state=mine&code=c&picked_file_ids=one", picking: false), "nobody asked for a sheet")
        // No sheet, no code, or an answer to someone else.
        for s in ["state=mine&code=c", "state=mine&code=c&picked_file_ids=", "state=mine&code=c&picked_file_ids=%2Fone", "state=mine&picked_file_ids=one", "state=other&code=c&picked_file_ids=one", "code=c&picked_file_ids=one", "state=other&error=access_denied", ""] {
            XCTAssertThrowsError(try read(s), s) { XCTAssertTrue(($0 as? SobaError)?.text.filled == true, s) }
        }
        XCTAssertThrowsError(try read("state=mine&error=access_denied")) { XCTAssertTrue($0 is CancellationError, "you closed it yourself") }
    }
    func testWhyASheetDoesntOpen() {
        func no(_ code: Int, _ words: String = "", reading: Bool = true) -> SobaError { GoogleSheets.no(code, Data(#"{"error": {"code": \#(code), "message": "\#(words)"}}"#.utf8), reading: reading) }
        for words in ["Unable to parse range: 'In'", "Unable to parse range: 'In'!C3:C6", "Unable to parse range: In!A1"] {
            let e = no(400, words); XCTAssertTrue(e.noTab); XCTAssertTrue(e.wrongSheet); XCTAssertTrue(e.text.contains("the In tab"), e.text)
        }
        let end = no(400, "Range ('Hall'!A2000:E2100) exceeds grid limits. Max rows: 1000, max columns: 26")
        XCTAssertTrue(end.noTab); XCTAssertFalse(end.wrongSheet, "only the end of a tab")
        for code in [403, 404] { XCTAssertTrue(no(code).wrongSheet); XCTAssertTrue(no(code).text.contains("pick yours")); XCTAssertFalse(no(code, reading: false).wrongSheet) }
        XCTAssertTrue(no(403, reading: false).text.contains("not write in it")); XCTAssertTrue(no(404, reading: false).text.contains("wasn’t found"))
        for code in [400, 401, 429, 500, 503] { XCTAssertFalse(no(code).wrongSheet, "\(code)") }
        XCTAssertTrue(no(401).signedOut); XCTAssertTrue(no(503, reading: false).maybeSaved); XCTAssertFalse(no(503).maybeSaved)
        XCTAssertFalse(GoogleSheets.no(404, Data("<html>".utf8), reading: true).noTab)
    }
    /// The sign-in from an older version asked for all sheets. It goes on, so nobody has to sign in again for this.
    func testAnOldSignInGoesOn() async throws {
        for (scope, good) in [("https://www.googleapis.com/auth/spreadsheets", true), (light, true), ("openid \(light)", true), ("openid", false), ("\(light)s", false), ("", false)] {
            Keychain.save("miso"); TwoGoogles.reset(); TwoGoogles.scope = scope
            let sheet = GoogleSheets(sheetID: "test", auth: GoogleAuth(clientID: id))
            do { _ = try await sheet.read([Area(tab: "In")]); XCTAssertTrue(good, scope) } catch { XCTAssertFalse(good, "\(scope): \(error)") }
            XCTAssertEqual(TwoGoogles.used, good ? ["miso"] : [])
        }
    }
    /// Nobody told the app which sheet is yours. You pick it once, it stays after a restart, and signing out forgets it.
    @MainActor func testTheSheetYouPickStays() async throws {
        let memory = memory(), store = app("", memory); var asked: [Bool] = []
        await store.start(); XCTAssertEqual(store.phase, .welcome)
        await store.signIn { asked.append($0); try await store.auth.finish(["code": "miso"]); return "miso-sheet" }
        XCTAssertEqual(store.phase, .open)
        let next = app("", memory); await next.start(); XCTAssertEqual(next.phase, .open)
        XCTAssertEqual(Set(TwoGoogles.sheets), ["miso-sheet"]); XCTAssertEqual(Set(TwoGoogles.used), ["miso"])
        await next.leave(); XCTAssertNil(memory.string(forKey: "sheet"))
        await next.signIn { asked.append($0); try await next.auth.finish(["code": "taro"]); return "taro-sheet" }
        XCTAssertEqual(asked, [true, true], "each of them picks their own"); XCTAssertEqual(TwoGoogles.sheets.last, "taro-sheet"); XCTAssertEqual(TwoGoogles.used.last, "taro")
    }
    /// Someone is signed in, but the phone doesn't know a sheet. Then nothing goes out, and the start page asks again.
    @MainActor func testWithoutASheetNothingGoesOut() async throws {
        Keychain.save("miso")
        let store = app(" ", memory()); await store.start(); await store.wakeUp()
        XCTAssertEqual(store.phase, .welcome); XCTAssertEqual(TwoGoogles.used, [])
    }
    /// The app knows your sheet, but Google doesn't open it yet, because you never picked it. So the page asks you to, as long as it takes.
    @MainActor func testASheetYouDidntPickYet() async throws {
        let memory = memory(), store = app("given", memory)
        TwoGoogles.closed = ["given"]; memory.set(["old card"], forKey: "known")
        await store.signIn { XCTAssertFalse($0, "maybe it opens without picking"); try await store.auth.finish(["code": "miso"]); return nil }
        XCTAssertEqual(store.phase, .open); XCTAssertTrue(store.wrongSheet); XCTAssertTrue(store.problem.contains("pick yours")); XCTAssertEqual(Keychain.read(), "miso")
        // You close Google's window again. A look from before ends only now, and the app wants another one meanwhile. Neither of them closes the page.
        TwoGoogles.slow = ["sheet": 0.2]
        let late = Task { await store.refresh() }
        try await Task.sleep(for: .milliseconds(50))
        await store.signIn(picking: true) {
            XCTAssertTrue($0)
            await store.auth.signOut(); Keychain.save("miso") // A real window ends the old visit, too, and keeps the sign-in until there's a new one.
            await late.value; await store.quietRefresh()
            throw CancellationError()
        }
        XCTAssertEqual(store.phase, .open); XCTAssertTrue(store.wrongSheet); XCTAssertTrue(store.problem.contains("pick yours"))
        // Or something goes wrong in there.
        TwoGoogles.slow = [:]
        await store.signIn(picking: true) { _ in throw SobaError(text: "Google had a bad day.") }
        XCTAssertEqual(store.phase, .open); XCTAssertTrue(store.wrongSheet); XCTAssertEqual(store.problem, "Google had a bad day."); XCTAssertEqual(Keychain.read(), "miso")
        XCTAssertEqual(Set(TwoGoogles.sheets), ["given"]); XCTAssertNotNil(memory.object(forKey: "known"))
        await store.signIn(picking: true) { _ in try await store.auth.finish(["code": "miso"]); return "picked" }
        XCTAssertEqual(store.phase, .open); XCTAssertFalse(store.wrongSheet); XCTAssertEqual(TwoGoogles.sheets.last, "picked")
        XCTAssertNil(memory.object(forKey: "known"), "another sheet has other cards")
    }
    /// Words from last time may not be saved, and the sheet doesn't open. Whoever picks a sheet now only reads that something is missing.
    @MainActor func testUnsavedWordsNeverGoAlong() async throws {
        for closes in [false, true] {
            let memory = memory(); memory.set("Your request: Miso's secret", forKey: "unsent"); Keychain.save("miso")
            TwoGoogles.reset(); TwoGoogles.closed = ["given"]
            let store = app("given", memory); await store.start()
            XCTAssertTrue(store.wrongSheet); XCTAssertNil(store.notice)
            await store.signIn(picking: true) { _ in if closes { throw CancellationError() }; try await store.auth.finish(["code": "taro"]); return "picked" }
            XCTAssertTrue(store.toast?.text.contains("weren’t saved") == true); XCTAssertNil(store.notice); XCTAssertNil(memory.string(forKey: "unsent"))
        }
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
    /// Which sheets the app asked for, and the ones that Google doesn't open for it.
    nonisolated(unsafe) private static var wanted: [String] = []
    static var sheets: [String] { lock.withLock { wanted } }
    nonisolated(unsafe) static var closed: Set<String> = []
    /// What the sign-in is good for. Nil: Google doesn't say.
    nonisolated(unsafe) static var scope: String?
    /// Google's access is over right away, so every look needs a new one.
    nonisolated(unsafe) static var short = false
    /// An empty box for everything the app asked for, so a whole look works. Not for a whole start: then the app would ask if it may send notes, and nobody taps in a test.
    nonisolated(unsafe) static var full = false
    static func reset() { lock.withLock { names = []; wanted = [] }; slow = [:]; ended = []; refused = []; forgetful = false; short = false; full = false; closed = []; scope = nil }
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
            else { body = #"{"access_token": "\#(who)", "expires_in": \#(Self.short ? 0 : 3600)\#(Self.forgetful ? "" : #", "refresh_token": "\#(who)""#)\#(Self.scope.map { #", "scope": "\#($0)""# } ?? "")}"# }
        } else {
            let who = request.value(forHTTPHeaderField: "Authorization")?.replacingOccurrences(of: "Bearer ", with: "") ?? "nobody"
            let sheet = request.url?.pathComponents.dropFirst(3).first ?? "" // After /v4/spreadsheets.
            Self.lock.withLock { Self.names.append(who); Self.wanted.append(sheet) }
            wait = Self.slow["sheet"] ?? 0
            if Self.refused.contains(who) { code = 401 }
            if Self.closed.contains(sheet) { code = 404; body = #"{"error": {"code": 404, "message": "Requested entity was not found.", "status": "NOT_FOUND"}}"# }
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

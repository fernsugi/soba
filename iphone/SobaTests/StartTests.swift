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
        XCTAssertEqual(store.words["ask"], "Noodles?")
        return meanwhile
    }

    @MainActor func testASlowAnswerNeverShowsTheSignInPage() async throws {
        for (code, body) in [(0, ""), (503, "{}")] { // No net, and Google has a bad day.
            SlowGoogle.answer = (code, body)
            let store = make("an old sign-in")
            let meanwhile = try await start(store)
            XCTAssertEqual(meanwhile, .open); XCTAssertEqual(store.phase, .open)
            XCTAssertTrue(store.problem.filled); XCTAssertTrue(store.auth.signedIn)
        }
    }
    @MainActor func testOnlyAnEndedSignInShowsTheSignInPage() async throws {
        SlowGoogle.answer = (400, #"{"error": "invalid_grant"}"#)
        let store = make("an old sign-in")
        let meanwhile = try await start(store)
        XCTAssertEqual(meanwhile, .open); XCTAssertEqual(store.phase, .welcome)
        XCTAssertTrue(store.problem.hasPrefix(SobaError.again)); XCTAssertTrue(store.problem.contains("aren’t saved yet"), "“Noodles?” is still in its box")
        XCTAssertFalse(store.problem.contains("Noodles")); XCTAssertFalse(store.auth.signedIn)
    }
    @MainActor func testANewUserSeesTheSignInPageAtOnce() async throws {
        let store = make(nil)
        let meanwhile = try await start(store)
        XCTAssertEqual(meanwhile, .welcome); XCTAssertEqual(store.phase, .welcome); XCTAssertEqual(store.problem, "")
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

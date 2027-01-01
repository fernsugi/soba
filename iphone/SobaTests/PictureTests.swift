import SwiftUI
import XCTest
@testable import Soba

/// Only to take pictures on the pretend iPhone at GitHub, with made-up words and a drawn photo. Never to merge.
@MainActor final class PictureTests: XCTestCase {
    /// Made-up data. Each file stops where the picture needs it: 1 is there, -1 didn't work, and the others are on their way.
    private struct Slow: Backend {
        let sheet = DemoSheet()
        nonisolated(unsafe) static var how: [String: Double] = [:]
        func read(_ a: [Area]) async throws -> [[[String]]] { try await sheet.read(a) }
        func write(_ a: Area, _ v: [[String]]) async throws { try await sheet.write(a, v) }
        func clear(_ a: Area) async throws { try await sheet.clear(a) }
        func append(under a: Area, _ r: [String]) async throws -> Area { try await sheet.append(under: a, r) }
        func rows(of t: String) async throws -> Int { try await sheet.rows(of: t) }
        @MainActor func bring(_ f: Attached) async throws {
            f.mark = "made-up-\(f.name.count)"
            let part = Self.how[f.name] ?? 1
            if part < 0 { throw SobaError(text: say("No connection right now. Please try again.")) }
            if part < 1 { f.moved(part); try await Task.sleep(for: .seconds(60)) }
        }
        @MainActor func save(_ files: [Attached]) async throws { for f in files { f.saved = true } }
    }
    override func tearDown() { Language.shared.picked = nil }

    /// A hill and the sun, or a night.
    private func drawn(night: Bool = false) -> Data {
        let size = CGSize(width: 900, height: 700), how = UIGraphicsImageRendererFormat(); how.scale = 1
        return UIGraphicsImageRenderer(size: size, format: how).jpegData(withCompressionQuality: 0.8) { c in
            (night ? UIColor(red: 0.12, green: 0.16, blue: 0.34, alpha: 1) : UIColor(red: 0.55, green: 0.78, blue: 0.94, alpha: 1)).setFill(); c.fill(CGRect(origin: .zero, size: size))
            (night ? UIColor.white : UIColor(red: 1, green: 0.85, blue: 0.4, alpha: 1)).setFill(); c.cgContext.fillEllipse(in: CGRect(x: 560, y: 90, width: 150, height: 150))
            UIColor(red: 0.2, green: 0.5, blue: 0.3, alpha: 1).setFill(); c.cgContext.fillEllipse(in: CGRect(x: -100, y: 380, width: 1100, height: 700))
        }
    }
    private func photo(_ name: String, night: Bool = false) -> Attached { let data = drawn(night: night); return Attached(name, photo: true) { try await Opening.picture(data, .jpeg, name) } }
    private func file(_ name: String, _ size: Int) -> Attached { Attached(name) { .init(data: Data(count: size), type: "text/plain") } }

    func testPictures() async throws {
        typealias Shot = (name: String, language: String, dark: Bool, big: Bool, how: [String: Double], words: String, send: Bool)
        let words = "Which one looks best for the party?", ja = "パーティーにはどれがいい？", ko = "파티에는 어떤 게 제일 좋아?"
        let on: [String: Double] = ["IMG_1.jpg": 0.45], not: [String: Double] = ["IMG_2.jpg": -1, "big plan.txt": -1]
        let shots: [Shot] = [("plus-1-empty", "en", false, false, ["none": 0], "", false), ("plus-2-going", "en", false, false, on, words, false), ("plus-3-early", "en", false, false, on, words, true),
                             ("plus-4-there", "en", false, false, [:], words, false), ("plus-5-not", "en", false, false, not, words, false),
                             ("plus-ja-early", "ja", false, false, on, ja, true), ("plus-ja-empty", "ja", false, false, ["none": 0], "", false), ("plus-ko-dark", "ko", true, false, on, ko, false), ("plus-dark-not", "en", true, false, not, words, false),
                             ("plus-big", "en", false, true, on, words, false), ("plus-ja-big-empty", "ja", false, true, ["none": 0], "", false), ("plus-big-empty", "en", false, true, ["none": 0], "", false)]
        for s in shots {
            Language.shared.picked = s.language; Slow.how = s.how
            let store = Store(info: [:], memory: UserDefaults(suiteName: "pictures-\(UUID().uuidString)")!)
            await store.open(Slow()); XCTAssertNotNil(store.data)
            if s.words.filled { store.words["ask"] = s.words }
            if s.how["none"] == nil { store.shelf("ask").add([photo("IMG_1.jpg"), photo("IMG_2.jpg", night: true), file("big plan.txt", 586_000)], for: "") }
            try await take(s.name, store, dark: s.dark, big: s.big, MainView()) { if s.send { Task { _ = await store.files(for: "ask", s.words) } } }
        }
        // A card: your photo next to your reply, and how it looks after you sent it.
        for (name, language, dark, big) in [("card-en", "en", false, false), ("card-ja-dark", "ja", true, false), ("card-big", "en", false, true)] {
            Language.shared.picked = language; Slow.how = [:]
            let store = Store(info: [:], memory: UserDefaults(suiteName: "pictures-\(UUID().uuidString)")!)
            await store.open(Slow())
            let card = try XCTUnwrap(store.data?[.inbox].first), shelf = store.shelf(card.id)
            store.words[card.id] = language == "ja" ? "これがいい！" : "Like this one, please"; store.versions[card.id] = card.version
            shelf.add([photo("IMG_1.jpg")], for: card.version)
            try await take(name + "-1-reply", store, dark: dark, big: big, NavigationStack { ItemPage(item: card) })
            let files = shelf.take() + [file("plan for the party with all the names.pdf", 90_000)]; files.last?.mark = "x"
            store.words[card.id] = nil
            let ok = await store.answer(card, Shelf.together(language == "ja" ? "これがいい！" : "Like this one, please", files), files); XCTAssertTrue(ok)
            let now = try XCTUnwrap(store.data?[.inbox].first); XCTAssertTrue(now.said.contains("drive.google.com"))
            try await take(name + "-2-sent", store, dark: dark, big: big, NavigationStack { ItemPage(item: now) })
        }
        // A wish with a photo, with the team.
        Language.shared.picked = "en"
        let store = Store(info: [:], memory: UserDefaults(suiteName: "pictures-\(UUID().uuidString)")!); await store.open(Slow())
        let f = photo("IMG_1.jpg"); store.shelf("x").add([f], for: ""); try await Task.sleep(for: .milliseconds(500))
        let all = Shelf.together("Which bowl is this?", [f])
        await store.save("x", files: [f], show: { $0.ask(all) }) { try await $0.ask(all) }
        let wish = try XCTUnwrap(store.data?[.out].first { $0.cells[0].hasPrefix("Which bowl") }); XCTAssertEqual(wish.title, "Which bowl is this?\n📎 IMG_1.jpg")
        try await take("wish-1-page", store, dark: false, big: false, NavigationStack { ItemPage(item: wish) })
        try await take("wish-2-rows", store, dark: false, big: false, ScrollView { VStack { ForEach(store.data?[.out] ?? []) { ItemRow(item: $0) } }.padding() }.background(Theme.bg))
    }

    private func take(_ name: String, _ store: Store, dark: Bool, big: Bool, _ page: some View, then: () -> Void = {}) async throws {
        let window = UIWindow(windowScene: UIApplication.shared.connectedScenes.first as! UIWindowScene)
        window.rootViewController = UIHostingController(rootView: page.environment(store).transformEnvironment(\.locale) { if let picked = Language.shared.locale { $0 = picked } }
            .transformEnvironment(\.dynamicTypeSize) { if big { $0 = .accessibility2 } }.fontDesign(.rounded))
        if dark { window.overrideUserInterfaceStyle = .dark }
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        then()
        try await Task.sleep(for: .milliseconds(1100))
        let how = UIGraphicsImageRendererFormat(); how.scale = 2; how.opaque = true
        let image = UIGraphicsImageRenderer(bounds: window.bounds, format: how).image { _ in XCTAssertTrue(window.drawHierarchy(in: window.bounds, afterScreenUpdates: true), name) }
        let folder = URL(fileURLWithPath: "/tmp/soba-pictures")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try XCTUnwrap(image.jpegData(compressionQuality: 0.85)).write(to: folder.appendingPathComponent("\(name).jpg"))
    }
}

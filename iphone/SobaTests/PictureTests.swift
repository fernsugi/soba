import SwiftUI
import XCTest
@testable import Soba

/// Only to take pictures of the Book on the pretend iPhone at GitHub, with made-up words. Never to merge.
@MainActor final class PictureTests: XCTestCase {
    /// The made-up sheet, with no pages in the Book if the picture needs it so.
    private struct Plain: Backend {
        let sheet = DemoSheet()
        var noPages = false, noBin = false
        func read(_ a: [Area]) async throws -> [[[String]]] {
            zip(a, try await sheet.read(a)).map { area, rows in (noPages && area.tab == "Book") || (noBin && area.tab == "Bin") ? [] : rows }
        }
        func write(_ a: Area, _ v: [[String]]) async throws { try await sheet.write(a, v) }
        func clear(_ a: Area) async throws { try await sheet.clear(a) }
        func append(under a: Area, _ r: [String]) async throws -> Area { try await sheet.append(under: a, r) }
        func rows(of t: String) async throws -> Int { try await sheet.rows(of: t) }
    }
    override func tearDown() { Language.shared.picked = nil }

    func testPictures() async throws {
        typealias Shot = (name: String, room: MorePage.Room, language: String, dark: Bool, big: Bool, noPages: Bool, noBin: Bool, asked: Bool)
        let shots: [Shot] = [("1-bin", .bin, "en", false, false, false, false, false), ("2-book", .book, "en", false, false, false, false, false),
                             ("3-book-dark-ja", .book, "ja", true, false, false, false, false), ("4-book-small-ko-big", .book, "ko", false, true, false, false, false),
                             ("5-empty", .book, "en", false, false, true, false, false), ("6-empty-small-ja-big", .book, "ja", false, true, true, false, false),
                             ("7-empty-asked-ko", .book, "ko", false, false, true, false, true), ("8-empty-no-bin", .book, "en", false, false, true, true, false)]
        for s in shots {
            Language.shared.picked = s.language
            let store = Store(info: [:], memory: UserDefaults(suiteName: "pictures-\(UUID().uuidString)")!), sheet = Plain(noPages: s.noPages, noBin: s.noBin)
            if s.asked { try await Soba(backend: sheet).ask(Soba.bookWish) }
            await store.open(sheet); let d = try XCTUnwrap(store.data)
            XCTAssertEqual(d.book.isEmpty, s.noPages, s.name); XCTAssertEqual(d.bin.isEmpty, s.noBin, s.name); XCTAssertEqual(d.bookOnItsWay, s.asked, s.name)
            try await take(s.name, store, dark: s.dark, big: s.big, NavigationStack(path: .constant([s.room])) { Color.clear.navigationDestination(for: MorePage.Room.self) { RoomPage(room: $0) } })
        }
    }

    private func take(_ name: String, _ store: Store, dark: Bool, big: Bool, _ page: some View) async throws {
        let window = UIWindow(windowScene: UIApplication.shared.connectedScenes.first as! UIWindowScene)
        window.rootViewController = UIHostingController(rootView: page.environment(store).transformEnvironment(\.locale) { if let picked = Language.shared.locale { $0 = picked } }
            .transformEnvironment(\.dynamicTypeSize) { if big { $0 = .accessibility2 } }.fontDesign(.rounded))
        if dark { window.overrideUserInterfaceStyle = .dark }
        if name.contains("small") { window.frame = CGRect(x: 0, y: 0, width: 320, height: 568) }
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        try await Task.sleep(for: .milliseconds(2200))
        let how = UIGraphicsImageRendererFormat(); how.scale = 2; how.opaque = true
        let image = UIGraphicsImageRenderer(bounds: window.bounds, format: how).image { _ in XCTAssertTrue(window.drawHierarchy(in: window.bounds, afterScreenUpdates: true), name) }
        let folder = URL(fileURLWithPath: "/tmp/soba-pictures")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try XCTUnwrap(image.jpegData(compressionQuality: 0.85)).write(to: folder.appendingPathComponent("\(name).jpg"))
    }
}

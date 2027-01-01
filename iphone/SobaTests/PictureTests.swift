import SwiftUI
import XCTest
@testable import Soba

/// Only to take pictures on the pretend iPhone at GitHub, with made-up words. Never to merge.
@MainActor final class PictureTests: XCTestCase {
    /// A sheet that doesn't open.
    private struct Shut: Backend {
        let why: Error
        func read(_ areas: [Area]) async throws -> [[[String]]] { throw why }
        func write(_ area: Area, _ values: [[String]]) async throws { throw why }
        func clear(_ area: Area) async throws { throw why }
        func append(under area: Area, _ row: [String]) async throws -> Area { throw why }
        func rows(of tab: String) async throws -> Int { throw why }
    }
    override func tearDown() { Language.shared.picked = nil }

    func testPictures() async throws {
        let tab = Data(#"{"error": {"message": "Unable to parse range: 'In'"}}"#.utf8)
        for (name, language, dark, big, offline, data) in [("pick-en", "en", false, false, false, nil), ("pick-ja", "ja", false, false, false, nil), ("pick-ko-dark", "ko", true, false, false, nil), ("pick-big", "en", false, true, false, nil),
                                                           ("pick-ja-big", "ja", false, true, false, nil), ("wrong-en", "en", false, false, false, tab), ("offline-en", "en", false, false, true, nil)] as [(String, String, Bool, Bool, Bool, Data?)] {
            Language.shared.picked = language
            let store = Store(info: [:], memory: UserDefaults(suiteName: "pictures-\(UUID().uuidString)")!)
            await store.open(Shut(why: offline ? URLError(.notConnectedToInternet) : GoogleSheets.no(data == nil ? 404 : 400, data ?? Data(), reading: true)))
            XCTAssertEqual(store.wrongSheet, !offline); XCTAssertNil(store.data)
            try await take(name, store, dark: dark, big: big)
        }
    }

    private func take(_ name: String, _ store: Store, dark: Bool, big: Bool) async throws {
        let window = UIWindow(windowScene: UIApplication.shared.connectedScenes.first as! UIWindowScene)
        window.rootViewController = UIHostingController(rootView: MainView().environment(store).transformEnvironment(\.locale) { if let picked = Language.shared.locale { $0 = picked } }
            .transformEnvironment(\.dynamicTypeSize) { if big { $0 = .accessibility2 } }.fontDesign(.rounded))
        if dark { window.overrideUserInterfaceStyle = .dark }
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        try await Task.sleep(for: .milliseconds(900))
        let how = UIGraphicsImageRendererFormat(); how.scale = 2; how.opaque = true
        let image = UIGraphicsImageRenderer(bounds: window.bounds, format: how).image { _ in XCTAssertTrue(window.drawHierarchy(in: window.bounds, afterScreenUpdates: true), name) }
        let folder = URL(fileURLWithPath: "/tmp/soba-pictures")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try XCTUnwrap(image.jpegData(compressionQuality: 0.85)).write(to: folder.appendingPathComponent("\(name).jpg"))
    }
}

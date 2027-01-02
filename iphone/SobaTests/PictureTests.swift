import SwiftUI
import XCTest
@testable import Soba

/// Only to take pictures of the trash can on the pretend iPhone at GitHub, with made-up words. Never to merge.
@MainActor final class PictureTests: XCTestCase {
    override func tearDown() { Language.shared.picked = nil }

    func testPictures() async throws {
        typealias Shot = (name: String, find: String, language: String, dark: Bool, big: Bool, ask: Bool)
        let shots: [Shot] = [("1-page", "Which evening", "en", false, false, false), ("2-ask", "Which evening", "en", false, false, true), ("3-ask-photo", "Which bowl", "en", false, false, true),
                             ("4-ask-dark-ja", "Which bowl", "ja", true, false, true), ("5-ask-small-ko-big", "Which bowl", "ko", false, true, true), ("6-page-small-ja-big", "Which evening", "ja", false, true, false)]
        for s in shots {
            Language.shared.picked = s.language
            let store = Store(info: [:], memory: UserDefaults(suiteName: "pictures-\(UUID().uuidString)")!), sheet = DemoSheet()
            await sheet.set("Bin", 26, 1, "2026-12-26 22:40 JST"); await sheet.set("Bin", 26, 2, "Out | Your request: Which bowl is this?\n📎 bowl.jpg\nhttps://drive.google.com/file/d/made-up/view | Agent’s answer: A blue one! | Your reply: Thanks")
            await store.open(sheet)
            let old = try XCTUnwrap(store.data?.bin.first { $0.text.contains(s.find) })
            try await take(s.name, store, dark: s.dark, big: s.big, NavigationStack(path: .constant([old])) { Color.clear.navigationDestination(for: Binned.self) { BinnedPage(old: $0, sure: s.ask) } })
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

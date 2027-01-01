import SwiftUI
import XCTest
@testable import Soba

/// Only to take pictures on the pretend iPhone at GitHub, with made-up words. Never to merge.
@MainActor final class PictureTests: XCTestCase {
    private let page = Leaf(row: 4, chapter: "Friends", title: "The noodle party", text: """
        **Our noodle party is on Friday.** (You, Dec 27)

        ## 🍜 To bring
        - **Noodles** for six people, and a few more for friends who come late.
        - **Eggs:** two for each of us. Ask first who doesn’t eat them.
        - **Drinks,** and a big bag of ice.

        ## 🏠 The place
        1. Book the room by Wednesday, and say that we need it all evening.
        2. Bring the big pot. The one in the room is too small for six.

        ## 💛 Still open
        - [x] Ask the neighbors if a little music is okay.
        - [ ] Find somebody who takes the big table home after the party.

        > Let’s keep it simple, eat together, and go home with a warm belly.
        """, from: "Hall, Dec 27, 16:32")

    func testPictures() async throws {
        let sheet = DemoSheet()
        await sheet.set("Hall", 67, 2, "2026-12-27 18:30 JST"); await sheet.set("Hall", 67, 3, "Mochi"); await sheet.set("Hall", 67, 4, "Everyone")
        await sheet.set("Hall", 67, 5, "🍜 Three small things for Friday:\n- **Noodles:** I take the long ones, and a few without eggs for our friends.\n- **Bowls:** six big ones are here. Can somebody bring two more, please?\n- **Music:** something quiet, so we can talk.\n\nWho takes the eggs? 🥚")
        let store = Store(info: [:], memory: UserDefaults(suiteName: "pictures-\(UUID().uuidString)")!)
        await store.open(sheet)
        for (name, plain) in [("before", true), ("after", false)] {
            Looks.plain = plain
            try await take("book-\(name)", store) { LeafPage(page: page) }
            try await take("hall-\(name)", store) { HallPage() }
        }
        try await take("book-dark", store, dark: true) { LeafPage(page: page) }
        try await take("book-big", store) { LeafPage(page: page).dynamicTypeSize(.accessibility2) }
        try await take("hall-dark", store, dark: true) { HallPage() }
    }

    private func take(_ name: String, _ store: Store, dark: Bool = false, @ViewBuilder _ view: () -> some View) async throws {
        let window = UIWindow(windowScene: UIApplication.shared.connectedScenes.first as! UIWindowScene)
        window.rootViewController = UIHostingController(rootView: NavigationStack { view() }.environment(store).fontDesign(.rounded).tint(Theme.word))
        if dark { window.overrideUserInterfaceStyle = .dark }
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        try await Task.sleep(for: .milliseconds(900))
        let how = UIGraphicsImageRendererFormat(); how.scale = 2; how.opaque = true
        let image = UIGraphicsImageRenderer(bounds: window.bounds, format: how).image { _ in XCTAssertTrue(window.drawHierarchy(in: window.bounds, afterScreenUpdates: true), name) }
        let folder = URL(fileURLWithPath: "/tmp/soba-pictures")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try XCTUnwrap(image.jpegData(compressionQuality: 0.9)).write(to: folder.appendingPathComponent("\(name).jpg"))
    }
}

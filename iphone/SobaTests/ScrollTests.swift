import SwiftUI
import XCTest
@testable import Soba

/// Scrolls the real pages with long messages and times every step. Prints numbers, so changes can be compared.
@MainActor final class ScrollTests: XCTestCase {
    func testHallScrolls() async throws {
        var said: [String] = []
        for plain in [true, false, true, false, true, false] { Looks.plain = plain; said.append(try await run(plain ? "one text" : "rows") { HallPage() }) }
        XCTFail(said.joined(separator: " | "))
    }

    private func run(_ name: String, @ViewBuilder _ page: () -> some View) async throws -> String {
        let sheet = DemoSheet()
        for row in 4..<67 {
            await sheet.set("Hall", row, 5, "Message \(row). " + String(repeating: "A longer message, so there is something to scroll! 🍜\n• See https://example.com/\(row)\n", count: 7))
        }
        let store = Store(info: [:], memory: UserDefaults(suiteName: "scroll-\(UUID().uuidString)")!)
        await store.open(sheet)
        let window = UIWindow(windowScene: UIApplication.shared.connectedScenes.first as! UIWindowScene)
        window.rootViewController = UIHostingController(rootView: NavigationStack { page() }.environment(store).fontDesign(.rounded))
        window.makeKeyAndVisible()
        try await Task.sleep(for: .milliseconds(500))
        let scroll = try XCTUnwrap(find(window))
        var steps: [Double] = []
        for _ in 0..<240 {
            let t = CACurrentMediaTime()
            scroll.contentOffset.y += 45
            window.layoutIfNeeded()
            CATransaction.flush()
            steps.append((CACurrentMediaTime() - t) * 1000)
            try await Task.sleep(for: .milliseconds(4))
        }
        steps.sort()
        defer { window.isHidden = true }
        return (String(format: "SCROLL %@: middle %.1f ms, slow 5%% %.1f ms, worst %.1f ms, over 8 ms: %d of %d, went %.0f points",
                     name, steps[120], steps[228], steps[239], steps.filter { $0 > 8 }.count, steps.count, scroll.contentOffset.y))
    }
    private func find(_ v: UIView) -> UIScrollView? {
        if let s = v as? UIScrollView, !(v is UITextView), s.bounds.height > 300 { return s }
        for s in v.subviews { if let f = find(s) { return f } }
        return nil
    }
}

import SwiftUI
import AppKit
// Draws the app icon: swiftc Soba/Bowl.swift Scripts/icon.swift -parse-as-library -o /tmp/icon && /tmp/icon <out.png>
@main struct Icon {
    @MainActor static func main() throws {
        let view = ZStack { Color(hex: 0x294D31); Bowl().frame(width: 700).offset(y: -10) }.frame(width: 1024, height: 1024)
        let r = ImageRenderer(content: view)
        r.isOpaque = true
        let rep = NSBitmapImageRep(cgImage: r.cgImage!)
        try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
    }
}

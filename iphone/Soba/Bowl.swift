import SwiftUI

/// Tofu's idea: a bowl that smiles. The noodles are its hair, and the smile is a ✓. Drawn on a 100 × 84 board, like Bowl.
/// Icon: SmileBowl() at 82% of the width, on a gradient from 0x3A7A4D (top) to 0x234D30 (bottom).
/// In the app: bowl 0x2F6B41, rim 0x214C2E, face 0xFFF4DD. In dark mode: bowl 0x35704A, rim 0x28573A.
struct SmileBowl: View {
    /// Awake when something needs you, happy closed eyes when all is clear, asleep without a net.
    enum Mood { case happy, resting, asleep }
    var mood: Mood = .happy
    var bowl = Color(hex: 0xFFF4DD), rim = Color(hex: 0xE9D3A6), face = Color(hex: 0x3B2800)
    var noodle = Color(hex: 0xFFCA60), strand = Color(hex: 0xD08E22), cheek = Color(hex: 0xF2A07B).opacity(0.75)

    var body: some View {
        ZStack {
            ZStack { hump(25, 41, 20); hump(75, 41, 20); hump(50, 39, 27) }
                .mask { Sketch { p in p.addRect(CGRect(x: 0, y: 0, width: 100, height: 41)) } } // Noodles stay above the rim.
            Sketch { p in
                p.move(to: CGPoint(x: 7, y: 41)); p.addLine(to: CGPoint(x: 93, y: 41))
                p.addCurve(to: CGPoint(x: 64, y: 78), control1: CGPoint(x: 93, y: 61), control2: CGPoint(x: 80, y: 75))
                p.addLine(to: CGPoint(x: 36, y: 78))
                p.addCurve(to: CGPoint(x: 7, y: 41), control1: CGPoint(x: 20, y: 75), control2: CGPoint(x: 7, y: 61))
            }.fill(bowl)
            Sketch { p in
                p.addRoundedRect(in: CGRect(x: 4, y: 37.5, width: 92, height: 7), cornerSize: CGSize(width: 3.5, height: 3.5))
                p.addRoundedRect(in: CGRect(x: 36, y: 76, width: 28, height: 6), cornerSize: CGSize(width: 2, height: 2))
            }.fill(rim)
            Sketch { p in for x in [25.5, 74.5] { p.addEllipse(in: CGRect(x: x - 4.6, y: 58.8, width: 9.2, height: 6)) } }.fill(cheek)
            eyes
            if mood == .asleep {
                Sketch { p in p.addEllipse(in: CGRect(x: 47, y: 60.5, width: 6, height: 6.5)) }.fill(face)
            } else {
                Sketch { p in // The smile is a soft ✓.
                    p.move(to: CGPoint(x: 42.5, y: 61))
                    p.addQuadCurve(to: CGPoint(x: 48.2, y: 67), control: CGPoint(x: 45, y: 66.4))
                    p.addQuadCurve(to: CGPoint(x: 58.5, y: 58.8), control: CGPoint(x: 52.6, y: 66.8))
                }.stroke(face, style: .init(lineWidth: 3.4, lineCap: .round, lineJoin: .round))
            }
        }
        .aspectRatio(100 / 84, contentMode: .fit)
        .accessibilityHidden(true)
    }
    @ViewBuilder private var eyes: some View {
        switch mood {
        case .happy: Sketch { p in for x in [33.5, 66.5] { p.addEllipse(in: CGRect(x: x - 3.8, y: 50.6, width: 7.6, height: 7.6)) } }.fill(face)
        case .resting: Sketch { p in for x in [33.5, 66.5] { p.move(to: CGPoint(x: x - 4, y: 56.5)); p.addQuadCurve(to: CGPoint(x: x + 4, y: 56.5), control: CGPoint(x: x, y: 50.5)) } }.stroke(face, style: .init(lineWidth: 2.8, lineCap: .round))
        case .asleep: Sketch { p in for x in [33.5, 66.5] { p.move(to: CGPoint(x: x - 4, y: 55)); p.addQuadCurve(to: CGPoint(x: x + 4, y: 55), control: CGPoint(x: x, y: 58.5)) } }.stroke(face, style: .init(lineWidth: 2.8, lineCap: .round))
        }
    }
    private func hump(_ x: Double, _ y: Double, _ r: Double) -> some View {
        ZStack {
            Sketch { p in p.addEllipse(in: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)) }.fill(noodle)
            Sketch { p in for k in [0.7, 0.4] { p.addEllipse(in: CGRect(x: x - r * k, y: y - r * k, width: r * k * 2, height: r * k * 2)) } }.stroke(strand, style: .init(lineWidth: 2.6))
        }
    }
}
/// Like Drawing in Bowl.swift, but line widths grow with the picture.
struct Sketch: Shape {
    var draw: @Sendable (inout Path) -> Void
    func path(in r: CGRect) -> Path { var p = Path(); draw(&p); return p.applying(CGAffineTransform(translationX: r.minX, y: r.minY).scaledBy(x: r.width / 100, y: r.height / 84)) }
    func stroke(_ c: Color, style s: StrokeStyle) -> some View {
        GeometryReader { g in let k = g.size.width / 100; path(in: CGRect(origin: .zero, size: g.size)).stroke(c, style: .init(lineWidth: s.lineWidth * k, lineCap: s.lineCap, lineJoin: s.lineJoin)) }
    }
}

/// The bowl in the app's own colors, for light and dark.
struct Bowl: View {
    var mood: SmileBowl.Mood = .happy
    var body: some View { SmileBowl(mood: mood, bowl: Theme.bowl, rim: Theme.rim, face: Color(hex: 0xFFF4DD), cheek: Color(hex: 0xF4A68F)) }
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
    }
}

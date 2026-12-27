import SwiftUI

/// Every wish in Custom is a topping on your noodles, so each one gets its own small picture. Drawn like the bowl, on a 100 × 84 board.
/// It only looks nice and says nothing about the wish, so VoiceOver skips it.
struct Topping: View {
    enum Kind: Int, CaseIterable { case egg, onion, naruto, lotus, nori, shrimp }
    var kind: Kind
    var size: CGFloat = 44

    /// The same wish keeps its topping, and neighbors never look alike.
    init(row: Int, size: CGFloat = 44) { kind = Kind.allCases[max(0, row - 2) % Kind.allCases.count]; self.size = size }

    private static let cream = Color(hex: 0xFFFDF6), edge = Color(hex: 0xE3CFA2), gold = Color(hex: 0xFFCA60)

    var body: some View {
        ZStack {
            switch kind {
            case .egg:
                dot(50, 42, 31, 26).fill(Self.cream)
                dot(50, 42, 31, 26).stroke(Self.edge, style: .init(lineWidth: 2.5))
                dot(51, 43, 14, 14).fill(Self.gold)
                dot(46, 38, 3.5, 3).fill(.white.opacity(0.8))
            case .onion:
                ForEach([[36.0, 35, 13], [64, 32, 10], [57, 58, 12]], id: \.self) { c in
                    dot(c[0], c[1], c[2], c[2]).fill(Color(hex: 0xE4F3CF))
                    dot(c[0], c[1], c[2], c[2]).stroke(Color(hex: 0x5C9F57), style: .init(lineWidth: 6))
                }
            case .naruto:
                Sketch { p in
                    for i in 0..<10 { let a = Double(i) * .pi / 5; p.addEllipse(in: CGRect(x: 50 + 22 * cos(a) - 8, y: 42 + 22 * sin(a) - 8, width: 16, height: 16)) }
                    p.addEllipse(in: CGRect(x: 27, y: 19, width: 46, height: 46))
                }.fill(Self.cream)
                Sketch { p in // The pink swirl grows from the middle.
                    p.move(to: CGPoint(x: 50, y: 42))
                    for i in 1...44 { let a = Double(i) * 0.24, r = Double(i) * 0.4; p.addLine(to: CGPoint(x: 50 + r * cos(a), y: 42 + r * sin(a))) }
                }.stroke(Color(hex: 0xEE8FA3), style: .init(lineWidth: 5, lineCap: .round, lineJoin: .round))
            case .lotus:
                dot(50, 42, 29, 29).fill(Color(hex: 0xF8E7C6))
                dot(50, 42, 29, 29).stroke(Color(hex: 0xDDBE86), style: .init(lineWidth: 3))
                Sketch { p in
                    p.addEllipse(in: CGRect(x: 46.5, y: 38.5, width: 7, height: 7))
                    for i in 0..<7 { let a = Double(i) * .pi * 2 / 7 - .pi / 2; p.addEllipse(in: CGRect(x: 50 + 17 * cos(a) - 5, y: 42 + 17 * sin(a) - 5, width: 10, height: 10)) }
                }.fill(Color(hex: 0xC49A5C))
            case .nori:
                ZStack {
                    Sketch { p in p.addRoundedRect(in: CGRect(x: 26, y: 18, width: 48, height: 48), cornerSize: CGSize(width: 7, height: 7)) }.fill(Color(hex: 0x33613F))
                    Sketch { p in for y in [30.0, 42, 54] { p.move(to: CGPoint(x: 34, y: y)); p.addLine(to: CGPoint(x: 66, y: y)) } }
                        .stroke(Color(hex: 0x8DBE9A), style: .init(lineWidth: 3.2, lineCap: .round))
                }.rotationEffect(.degrees(-10))
            case .shrimp:
                Sketch { p in p.addArc(center: CGPoint(x: 50, y: 45), radius: 18, startAngle: .degrees(150), endAngle: .degrees(35), clockwise: false) }
                    .stroke(Color(hex: 0xF0835F), style: .init(lineWidth: 16, lineCap: .round))
                Sketch { p in
                    for d in [195.0, 235, 275, 315] { let a = d * .pi / 180; p.move(to: CGPoint(x: 50 + 11.5 * cos(a), y: 45 + 11.5 * sin(a))); p.addLine(to: CGPoint(x: 50 + 24.5 * cos(a), y: 45 + 24.5 * sin(a))) }
                }.stroke(Color(hex: 0xFFD9C7), style: .init(lineWidth: 3.6, lineCap: .round))
                Sketch { p in // The tail
                    p.move(to: CGPoint(x: 62, y: 58)); p.addLine(to: CGPoint(x: 50, y: 60)); p.addLine(to: CGPoint(x: 55, y: 66)); p.addLine(to: CGPoint(x: 52, y: 74)); p.addLine(to: CGPoint(x: 66, y: 64)); p.closeSubpath()
                }.fill(Color(hex: 0xD9603C))
            }
        }
        .aspectRatio(100 / 84, contentMode: .fit).frame(width: size, height: size).background(Theme.tint, in: .circle).accessibilityHidden(true)
    }
    private func dot(_ x: Double, _ y: Double, _ w: Double, _ h: Double) -> Sketch { Sketch { p in p.addEllipse(in: CGRect(x: x - w, y: y - h, width: w * 2, height: h * 2)) } }
}

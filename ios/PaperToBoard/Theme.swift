/* Paper to Board's look on the iPhone: biro-blue ink on paper, teal for the cloud, the verdict colours.
   The same tokens as the web app's src/styles.css. */
import SwiftUI

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255, opacity: opacity)
    }
}

enum Ink {
    static let biro = Color(hex: 0x1F3C9E)
    static let biroSoft = Color(hex: 0xE8EDFB)
    static let cloud = Color(hex: 0x0E8F85)
    static let cloudSoft = Color(hex: 0xE3F4F2)
    static let ink = Color(hex: 0x171A21)
    static let soft = Color(hex: 0x4B5160)
    static let line = Color(hex: 0xDCD9CE)
    static let paper = Color(hex: 0xF6F5EF)
    static let cream = Color(hex: 0xEFEDE5)
    static let green = Color(hex: 0x2F9E5B)
    static let greenInk = Color(hex: 0x237A46)
    static let greenSoft = Color(hex: 0xE6F6EC)
    static let red = Color(hex: 0xD9463B)
    static let redInk = Color(hex: 0xB2362D)
    static let redSoft = Color(hex: 0xFCEBE9)
    static let amber = Color(hex: 0xD08A00)
    static let amberInk = Color(hex: 0x8A5D00)
    static let amberSoft = Color(hex: 0xFFF3D6)
    static let biroUI = UIColor(red: 0x1f / 255, green: 0x3c / 255, blue: 0x9e / 255, alpha: 1)
}

let ledHex: [LedColour: UInt32] = [.red: 0xFF3B30, .orange: 0xFF9500, .yellow: 0xFFD60A, .green: 0x30D158, .blue: 0x0A84FF, .white: 0xF5F5F7]
let bandHex: [String: UInt32] = ["black": 0x1B1B1B, "brown": 0x7B4A1F, "red": 0xCC2A2A, "orange": 0xEF6C00, "yellow": 0xF6D31B, "green": 0x2E7D32,
                                 "blue": 0x1F63C6, "violet": 0x7B2FA8, "grey": 0x8B8B8B, "white": 0xF1F1F1, "gold": 0xC9A227]

/// The mark: a white resistor zigzag on a biro-blue tile.
struct BrandMark: View {
    var size: CGFloat = 30
    var body: some View {
        Canvas { ctx, s in
            let k = s.width / 32
            ctx.fill(Path(roundedRect: CGRect(x: 2 * k, y: 2 * k, width: 28 * k, height: 28 * k), cornerRadius: 8 * k), with: .color(Ink.biro))
            var z = Path()
            let pts: [(CGFloat, CGFloat)] = [(7, 16), (11, 16), (13, 11), (16, 21), (19, 11), (22, 21), (24, 16), (28, 16)]
            z.move(to: CGPoint(x: pts[0].0 * k, y: pts[0].1 * k))
            for p in pts.dropFirst() { z.addLine(to: CGPoint(x: p.0 * k, y: p.1 * k)) }
            ctx.stroke(z, with: .color(.white), style: StrokeStyle(lineWidth: 2.4 * k, lineCap: .round, lineJoin: .round))
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

struct CardStyle: ViewModifier {
    var fill: Color = .white
    var stroke: Color = Ink.line
    func body(content: Content) -> some View {
        content.padding(16)
            .background(RoundedRectangle(cornerRadius: 16).fill(fill))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(stroke, lineWidth: 1.5))
            .shadow(color: .black.opacity(0.05), radius: 12, y: 6)
    }
}

extension View {
    func card(fill: Color = .white, stroke: Color = Ink.line) -> some View { modifier(CardStyle(fill: fill, stroke: stroke)) }
}

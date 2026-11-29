/* The breadboard, drawn from the plan. A port of src/ui/board.ts to SwiftUI's Canvas, in the same
   coordinates (a 400-high board, 20 between holes), so the iPhone and the web show the same board. */
import SwiftUI

private let pitch: CGFloat = 20, x0: CGFloat = 110
private func colX(_ c: Int) -> CGFloat { x0 + CGFloat(c - 1) * pitch }
private let rowY: [(String, CGFloat)] = [("a", 112), ("b", 132), ("c", 152), ("d", 172), ("e", 192), ("f", 238), ("g", 258), ("h", 278), ("i", 298), ("j", 318)]
private func y(_ row: String) -> CGFloat { rowY.first { $0.0 == row }?.1 ?? 0 }
private let railY: [Rail: CGFloat] = [.plus: 46, .minus: 66]

struct BoardView: View {
    let plan: Plan
    let circuit: Circuit
    let step: Int
    let showAll: Bool
    let locked: Bool

    private var width: CGFloat { colX(min(30, max(plan.maxCol + 5, 15))) + 22 }

    var body: some View {
        Canvas { ctx, size in
            let k = size.width / width
            ctx.scaleBy(x: k, y: k)
            drawBoard(&ctx)
            guard !locked else { return }
            var overlay: [() -> Void] = []
            for (i, it) in plan.items.enumerated() {
                let current = i == step, future = i > step
                if future && !showAll { continue }
                if current { highlight(it, &ctx, marks: &overlay) }
                var layer = ctx
                layer.opacity = future ? 0.3 : 1
                drawItem(it, &layer)
            }
            if step < plan.items.count { drawMarks(plan.items[step], &ctx) }
        }
        .aspectRatio(width / 400, contentMode: .fit)
        .blur(radius: locked ? 2 : 0)
        .opacity(locked ? 0.45 : 1)
        .accessibilityLabel(locked ? "Breadboard, empty until the safety check passes" : "Breadboard layout, step \(step + 1) of \(plan.items.count)")
    }

    private func hole(_ ctx: inout GraphicsContext, _ x: CGFloat, _ yy: CGFloat) {
        ctx.fill(Path(roundedRect: CGRect(x: x - 2.6, y: yy - 2.6, width: 5.2, height: 5.2), cornerRadius: 1.2), with: .color(Color(hex: 0x77715F)))
    }

    private func text(_ ctx: inout GraphicsContext, _ s: String, _ p: CGPoint, size: CGFloat, color: Color, weight: Font.Weight = .regular, mono: Bool = false) {
        ctx.draw(Text(s).font(.system(size: size, weight: weight, design: mono ? .monospaced : .default)).foregroundStyle(color), at: p, anchor: .center)
    }

    private func line(_ ctx: inout GraphicsContext, _ a: CGPoint, _ b: CGPoint, _ color: Color, _ w: CGFloat) {
        var p = Path(); p.move(to: a); p.addLine(to: b)
        ctx.stroke(p, with: .color(color), lineWidth: w)
    }

    private func drawBoard(_ ctx: inout GraphicsContext) {
        let right = colX(30) + 30
        ctx.fill(Path(roundedRect: CGRect(x: 78, y: 22, width: right - 78, height: 372), cornerRadius: 10), with: .color(Color(hex: 0xF6F4EE)))
        ctx.stroke(Path(roundedRect: CGRect(x: 78, y: 22, width: right - 78, height: 372), cornerRadius: 10), with: .color(Color(hex: 0xD7D1C1)), lineWidth: 1)
        line(&ctx, CGPoint(x: colX(1) - 10, y: 34), CGPoint(x: colX(30) + 10, y: 34), Color(hex: 0xD62828), 2)
        line(&ctx, CGPoint(x: colX(1) - 10, y: 78), CGPoint(x: colX(30) + 10, y: 78), Color(hex: 0x1F63C6), 2)
        line(&ctx, CGPoint(x: colX(1) - 10, y: 334), CGPoint(x: colX(30) + 10, y: 334), Color(hex: 0x1F63C6), 2)
        line(&ctx, CGPoint(x: colX(1) - 10, y: 382), CGPoint(x: colX(30) + 10, y: 382), Color(hex: 0xD62828), 2)
        text(&ctx, "+", CGPoint(x: 92, y: 46), size: 14, color: Color(hex: 0xD62828), weight: .bold)
        text(&ctx, "−", CGPoint(x: 92, y: 66), size: 16, color: Color(hex: 0x1F63C6), weight: .bold)
        ctx.fill(Path(CGRect(x: 78, y: 206, width: right - 78, height: 20)), with: .color(Color(hex: 0xEBE6DA)))
        for c in 1...30 {
            let x = colX(c)
            for yy in [46.0, 66, 346, 370] { hole(&ctx, x, yy) }
            for (_, yy) in rowY { hole(&ctx, x, yy) }
        }
        for (r, yy) in rowY { text(&ctx, r, CGPoint(x: x0 - 17, y: yy), size: 9.5, color: Color(hex: 0x8A8473), mono: true) }
        var used = Set<Int>()
        for it in plan.items {
            switch it {
            case .wire(_, let col): used.insert(col)
            case .part(_, _, let a, let b): used.insert(a); used.insert(b)
            case .battery: break
            }
        }
        for c in 1...30 where c == 1 || c % 5 == 0 || used.contains(c) {
            text(&ctx, String(c), CGPoint(x: colX(c), y: 96), size: 9.5, color: used.contains(c) ? Color(hex: 0x3B382F) : Color(hex: 0x8A8473), weight: used.contains(c) ? .bold : .regular, mono: true)
        }
    }

    private func drawItem(_ it: PlanItem, _ ctx: inout GraphicsContext) {
        switch it {
        case .wire(let rail, let col):
            let x = colX(col), y1 = railY[rail]!, y2 = y("a")
            var p = Path(); p.move(to: CGPoint(x: x, y: y1))
            p.addCurve(to: CGPoint(x: x, y: y2), control1: CGPoint(x: x - 18, y: y1 + 14), control2: CGPoint(x: x - 18, y: y2 - 14))
            ctx.stroke(p, with: .color(rail == .plus ? Color(hex: 0xD62828) : Color(hex: 0x22262C)), style: StrokeStyle(lineWidth: 5, lineCap: .round))
            ctx.stroke(p, with: .color(.white.opacity(0.35)), lineWidth: 1.3)
            for yy in [y1, y2] { ctx.fill(Path(ellipseIn: CGRect(x: x - 2.6, y: yy - 2.6, width: 5.2, height: 5.2)), with: .color(Color(hex: 0xC3C3C3))) }
        case .battery:
            var red = Path(); red.move(to: CGPoint(x: 26, y: 176)); red.addCurve(to: CGPoint(x: colX(1), y: 46), control1: CGPoint(x: 26, y: 112), control2: CGPoint(x: 66, y: 46))
            var black = Path(); black.move(to: CGPoint(x: 50, y: 176)); black.addCurve(to: CGPoint(x: colX(1), y: 66), control1: CGPoint(x: 50, y: 124), control2: CGPoint(x: 78, y: 66))
            ctx.stroke(red, with: .color(Color(hex: 0xD62828)), style: StrokeStyle(lineWidth: 3.2, lineCap: .round))
            ctx.stroke(black, with: .color(Color(hex: 0x22262C)), style: StrokeStyle(lineWidth: 3.2, lineCap: .round))
            ctx.fill(Path(roundedRect: CGRect(x: 18, y: 171, width: 14, height: 9), cornerRadius: 2), with: .color(Color(hex: 0xC8CCD2)))
            ctx.fill(Path(roundedRect: CGRect(x: 42, y: 171, width: 14, height: 9), cornerRadius: 2), with: .color(Color(hex: 0xC8CCD2)))
            ctx.fill(Path(roundedRect: CGRect(x: 12, y: 179, width: 50, height: 88), cornerRadius: 7), with: .color(Color(hex: 0x26303F)))
            ctx.fill(Path(CGRect(x: 12, y: 200, width: 50, height: 22)), with: .color(Color(hex: 0xE8E3D3)))
            text(&ctx, num(circuit.volts, 1) + "V", CGPoint(x: 37, y: 211), size: 14, color: Color(hex: 0x0A0A0A), weight: .black)
            text(&ctx, "+", CGPoint(x: 25, y: 190), size: 12, color: .white, weight: .bold)
        case .part(let part, let row, let c1, let c2):
            let yy = y(row), x1 = colX(c1), x2 = colX(c2), xm = (x1 + x2) / 2
            switch part {
            case .resistor(let ohms, _):
                line(&ctx, CGPoint(x: x1, y: yy), CGPoint(x: x2, y: yy), Color(hex: 0xA7A7A7), 2.2)
                let body = Path(roundedRect: CGRect(x: xm - 22, y: yy - 7, width: 44, height: 14), cornerRadius: 7)
                ctx.fill(body, with: .color(Color(hex: 0xE7D3A6)))
                ctx.stroke(body, with: .color(Color(hex: 0xB49A63)), lineWidth: 1)
                let b = bands(ohms) ?? []
                for (k, o) in [-14.0, -8, -2, 12].enumerated() where k < b.count {
                    ctx.fill(Path(CGRect(x: xm + o - 2, y: yy - 7, width: 4, height: 14)), with: .color(Color(hex: bandHex[b[k]] ?? 0)))
                }
                for x in [x1, x2] { ctx.fill(Path(ellipseIn: CGRect(x: x - 2.4, y: yy - 2.4, width: 4.8, height: 4.8)), with: .color(Color(hex: 0xC3C3C3))) }
            case .led(let colour, let forward):
                let fill = Color(hex: ledHex[colour] ?? 0xFF3B30)
                let ax = forward ? x1 : x2, kx = forward ? x2 : x1, flatX = kx > ax ? xm + 11.5 : xm - 11.5
                ctx.fill(Path(ellipseIn: CGRect(x: xm - 13, y: yy - 13, width: 26, height: 26)), with: .color(fill.opacity(0.55)))
                ctx.fill(Path(ellipseIn: CGRect(x: xm - 10, y: yy - 10, width: 20, height: 20)), with: .color(fill))
                line(&ctx, CGPoint(x: flatX, y: yy - 9), CGPoint(x: flatX, y: yy + 9), .black.opacity(0.45), 2)
                ctx.fill(Path(ellipseIn: CGRect(x: xm - 6, y: yy - 8.5, width: 6, height: 9)), with: .color(.white.opacity(0.65)))
                text(&ctx, "+", CGPoint(x: ax < kx ? ax - 17 : ax + 17, y: yy), size: 14, color: Color(hex: 0x0A0A0A), weight: .bold)
            case .button:
                line(&ctx, CGPoint(x: x1, y: yy), CGPoint(x: x2, y: yy), Color(hex: 0xA7A7A7), 2.2)
                ctx.fill(Path(roundedRect: CGRect(x: xm - 10, y: yy - 10, width: 20, height: 20), cornerRadius: 3), with: .color(Color(hex: 0x2F343B)))
                ctx.fill(Path(ellipseIn: CGRect(x: xm - 6, y: yy - 6, width: 12, height: 12)), with: .color(Color(hex: 0x596069)))
            }
        }
    }

    private func highlightBox(_ it: PlanItem) -> CGRect {
        switch it {
        case .wire(_, let col):
            let x = colX(col)
            return CGRect(x: x - 26, y: railY[.plus]! - 12, width: 40, height: y("a") - railY[.plus]! + 24)
        case .battery:
            return CGRect(x: 6, y: 32, width: colX(1) - 6 + 10, height: 242)
        case .part(_, let row, let c1, let c2):
            let yy = y(row), x1 = colX(c1), x2 = colX(c2)
            return CGRect(x: x1 - 16, y: yy - 18, width: x2 - x1 + 32, height: 36)
        }
    }

    private func highlight(_ it: PlanItem, _ ctx: inout GraphicsContext, marks: inout [() -> Void]) {
        ctx.fill(Path(roundedRect: highlightBox(it), cornerRadius: 9), with: .color(Color(hex: 0xB7C6F3).opacity(0.75)))
    }

    private func tag(_ ctx: inout GraphicsContext, _ x: CGFloat, _ yy: CGFloat, _ t: String) {
        let w = CGFloat(t.count) * 6.6 + 10
        ctx.fill(Path(roundedRect: CGRect(x: x - w / 2, y: yy - 9, width: w, height: 16), cornerRadius: 4), with: .color(Color(hex: 0x0A0A0A)))
        text(&ctx, t, CGPoint(x: x, y: yy - 1), size: 10, color: .white, weight: .semibold, mono: true)
    }

    private func ring(_ ctx: inout GraphicsContext, _ x: CGFloat, _ yy: CGFloat) {
        ctx.stroke(Path(ellipseIn: CGRect(x: x - 7, y: yy - 7, width: 14, height: 14)), with: .color(Color(hex: 0x0A0A0A)), lineWidth: 2)
    }

    private func drawMarks(_ it: PlanItem, _ ctx: inout GraphicsContext) {
        switch it {
        case .wire(let rail, let col):
            let x = colX(col)
            ring(&ctx, x, railY[rail]!); ring(&ctx, x, y("a"))
            tag(&ctx, x + 34, railY[rail]!, rail == .plus ? "+ rail" : "− rail")
            tag(&ctx, x + 24, y("a") + 2, "a\(col)")
        case .battery: break
        case .part(_, let row, let c1, let c2):
            let yy = y(row), x1 = colX(c1), x2 = colX(c2)
            if x2 - x1 < 50 { tag(&ctx, (x1 + x2) / 2, yy + 28, "\(row)\(c1) · \(row)\(c2)") }
            else { ring(&ctx, x1, yy); ring(&ctx, x2, yy); tag(&ctx, x1, yy + 24, "\(row)\(c1)"); tag(&ctx, x2, yy + 24, "\(row)\(c2)") }
        }
    }
}

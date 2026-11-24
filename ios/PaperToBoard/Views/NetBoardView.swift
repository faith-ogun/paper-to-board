/* The breadboard for any circuit, drawn from its layout. A port of src/ui/netboard.ts to SwiftUI's
   Canvas, in the same coordinates as the web (20 between holes, the board 400 high), so the iPhone and
   the web show the same board. Parts on the board are drawn at whatever angle their legs make; boards,
   servos, motors and modules sit below the board, joined by their leads. Real colours: it is a
   physical object. */
import SwiftUI

private let pitch: CGFloat = 20, x0: CGFloat = 110
private func colX(_ c: Int) -> CGFloat { x0 + CGFloat(c - 1) * pitch }
private let rowY: [String: CGFloat] = ["a": 112, "b": 132, "c": 152, "d": 172, "e": 192, "f": 238, "g": 258, "h": 278, "i": 298, "j": 318,
                                       "tp": 46, "tn": 66, "bn": 346, "bp": 370]
private func xy(_ h: Hole) -> CGPoint { CGPoint(x: colX(h.col), y: rowY[h.row] ?? 0) }
private let offY: CGFloat = 430, offW: CGFloat = 132, offH: CGFloat = 70
private func hex(_ h: UInt32, _ o: Double = 1) -> Color { Color(hex: h, opacity: o) }

/// Where an off-board part sits, and the pins its leads leave from.
struct OffBox { let x: CGFloat; let y: CGFloat; let w: CGFloat; let h: CGFloat; let pins: [String]; var inset: CGFloat = 16 }

/// Off-board parts in the order the web places them, left to right below the board.
func offboardBoxes(_ n: Netlist, _ plan: NetPlan) -> [(id: String, box: OffBox)] {
    var out: [(id: String, box: OffBox)] = []
    var x: CGFloat = 90
    for id in plan.offboard {
        guard let p = n.parts.first(where: { $0.id == id }), p.kind != .battery else { continue }
        let pins = plan.items.compactMap { it -> String? in if case .lead(let lid, let pin, _, _, _) = it, lid == id { return pin }; return nil }
        // The web's width, widened on the phone so pin names such as GPIO17 and GPIO18 do not touch.
        let longest = CGFloat(pins.map { min(7, $0.count) }.max() ?? 0)
        let w = max(offW, CGFloat(pins.count) * 26 + 30, CGFloat(pins.count) * (longest * 5.1 + 12) + 20)
        // The first and last pin names stay inside the box.
        out.append((id, OffBox(x: x, y: offY, w: w, h: offH, pins: pins, inset: max(16, longest * 2.55 + 6))))
        x += w + 24
    }
    return out
}

private func anchorOf(_ box: OffBox, _ pin: String) -> CGPoint {
    let i = CGFloat(max(0, box.pins.firstIndex(of: pin) ?? 0))
    let gap = (box.w - 2 * box.inset) / CGFloat(max(1, box.pins.count - 1 == 0 ? 1 : box.pins.count - 1))
    return CGPoint(x: box.x + box.inset + i * gap, y: box.y + 2)
}

private func holeName(_ h: Hole) -> String { isRail(h.row) ? (h.row.hasSuffix("p") ? "+" : "−") + " rail" : h.row + String(h.col) }

/// The holes an item uses, for its highlight and the rings round them.
private func holesOf(_ it: NetItem) -> [Hole] {
    switch it {
    case .part(_, let legs): return legs.map(\.hole)
    case .jump(let a, let b, _): return [a, b]
    case .lead(_, _, let h, _, _): return [h]
    case .chip(_, let col, let pins): return [Hole(row: "e", col: col), Hole(row: "f", col: col + pins / 2 - 1)]
    }
}

struct NetBoardView: View {
    let net: Netlist
    let plan: NetPlan
    /// The current step, or -1 for the finished board.
    let step: Int
    let showAll: Bool
    let locked: Bool

    var body: some View {
        let boxes = offboardBoxes(net, plan)
        let offRight = boxes.map { $0.box.x + $0.box.w }.max() ?? 0
        let fullW = max(colX(plan.cols) + 40, offRight + 20)
        // As on the one-loop board, the view shows the columns in use rather than all thirty, so the
        // holes stay big enough to read on a phone; with no battery drawn, the empty strip on the left goes too.
        let hasBattery = net.parts.contains { $0.kind == .battery && plan.offboard.contains($0.id) }
        let left: CGFloat = hasBattery ? 0 : 64
        let right = min(fullW, max(colX(min(plan.cols, max(plan.maxCol + 4, 14))) + 22, offRight + 20))
        let shownW = right - left, cropped = right < fullW
        let H: CGFloat = boxes.isEmpty ? 400 : offY + offH + 20
        Canvas { ctx, size in
            let k = size.width / shownW
            ctx.scaleBy(x: k, y: k)
            ctx.translateBy(x: -left, y: 0)
            drawBoard(&ctx)
            // The current step's highlight goes under the battery and the boxes below the board, so a
            // lead's highlight never washes out their pin names.
            if !locked && step >= 0 && step < plan.items.count {
                var hl = ctx
                hl.opacity = 0.75
                hl.fill(Path(roundedRect: bounds(plan.items[step], boxes), cornerRadius: 9), with: .color(hex(0xB7C6F3)))
            }
            if let bat = net.parts.first(where: { $0.kind == .battery }), plan.offboard.contains(bat.id) { drawBattery(&ctx, bat) }
            for (id, box) in boxes { drawOffboard(&ctx, id, box) }
            guard !locked else { return }
            for (i, it) in plan.items.enumerated() {
                let future = step >= 0 && i > step
                if future && !showAll { continue }
                var layer = ctx
                layer.opacity = future ? 0.3 : 1
                drawItem(&layer, it, boxes)
            }
            // Part names last, so the jumper wires laid after a part never hide its name.
            for (i, it) in plan.items.enumerated() {
                let future = step >= 0 && i > step
                if future && !showAll { continue }
                guard case .part(let id, let legs) = it else { continue }
                var layer = ctx
                layer.opacity = future ? 0.3 : 1
                drawPartLabel(&layer, id, legs)
            }
            if step >= 0 && step < plan.items.count { drawMarks(&ctx, plan.items[step]) }
        }
        .aspectRatio(shownW / H, contentMode: .fit)
        // The board goes on past the columns shown; it fades out rather than stopping at a cut edge.
        .overlay {
            if cropped {
                GeometryReader { g in
                    LinearGradient(colors: [Ink.cream.opacity(0), Ink.cream], startPoint: .leading, endPoint: .trailing)
                        .frame(width: 28, height: g.size.height * min(1, 404 / H))
                        .offset(x: g.size.width - 28)
                }
                .allowsHitTesting(false)
            }
        }
        .blur(radius: locked ? 2 : 0)
        .opacity(locked ? 0.45 : 1)
        .accessibilityLabel(locked ? "Breadboard, empty until the safety check passes" : "Breadboard layout, step \(step + 1) of \(plan.items.count)")
    }

    // MARK: drawing helpers

    /// Text placed as SVG places it: `baseline` is where the letters sit.
    private func text(_ ctx: inout GraphicsContext, _ s: String, _ x: CGFloat, _ baseline: CGFloat, size: CGFloat, color: Color, weight: Font.Weight = .regular, mono: Bool = false) {
        ctx.draw(Text(s).font(.system(size: size, weight: weight, design: mono ? .monospaced : .default)).foregroundStyle(color),
                 at: CGPoint(x: x, y: baseline - size * 0.35), anchor: .center)
    }

    private func line(_ ctx: inout GraphicsContext, _ a: CGPoint, _ b: CGPoint, _ color: Color, _ w: CGFloat) {
        var p = Path(); p.move(to: a); p.addLine(to: b)
        ctx.stroke(p, with: .color(color), lineWidth: w)
    }

    private func circle(_ c: CGPoint, _ r: CGFloat) -> Path { Path(ellipseIn: CGRect(x: c.x - r, y: c.y - r, width: 2 * r, height: 2 * r)) }

    private func holeSq(_ ctx: inout GraphicsContext, _ x: CGFloat, _ y: CGFloat) {
        ctx.fill(Path(roundedRect: CGRect(x: x - 2.6, y: y - 2.6, width: 5.2, height: 5.2), cornerRadius: 1.2), with: .color(hex(0x77715F)))
    }

    private func pinDot(_ ctx: inout GraphicsContext, _ p: CGPoint) { ctx.fill(circle(p, 2.4), with: .color(hex(0xC3C3C3))) }

    private func tag(_ ctx: inout GraphicsContext, _ x: CGFloat, _ y: CGFloat, _ t: String) {
        let w = CGFloat(t.count) * 6.6 + 10
        ctx.fill(Path(roundedRect: CGRect(x: x - w / 2, y: y - 9, width: w, height: 16), cornerRadius: 4), with: .color(hex(0x0A0A0A)))
        text(&ctx, t, x, y + 3, size: 10, color: .white, weight: .semibold, mono: true)
    }

    private func label(_ ctx: inout GraphicsContext, _ x: CGFloat, _ y: CGFloat, _ t: String) {
        text(&ctx, t, x, y, size: 9.5, color: hex(0x3B382F), weight: .bold, mono: true)
    }

    // MARK: the board

    private func drawBoard(_ ctx: inout GraphicsContext) {
        let cols = plan.cols, right = colX(cols) + 30
        let body = Path(roundedRect: CGRect(x: 78, y: 22, width: right - 78, height: 372), cornerRadius: 10)
        ctx.fill(body, with: .color(hex(0xF6F4EE)))
        ctx.stroke(body, with: .color(hex(0xD7D1C1)), lineWidth: 1)
        let L = colX(1) - 10, R = colX(cols) + 10
        line(&ctx, CGPoint(x: L, y: 34), CGPoint(x: R, y: 34), hex(0xD62828), 2)
        line(&ctx, CGPoint(x: L, y: 78), CGPoint(x: R, y: 78), hex(0x1F63C6), 2)
        line(&ctx, CGPoint(x: L, y: 334), CGPoint(x: R, y: 334), hex(0x1F63C6), 2)
        line(&ctx, CGPoint(x: L, y: 382), CGPoint(x: R, y: 382), hex(0xD62828), 2)
        text(&ctx, "+", 92, 51, size: 14, color: hex(0xD62828), weight: .bold)
        text(&ctx, "−", 92, 71, size: 16, color: hex(0x1F63C6), weight: .bold)
        text(&ctx, "−", 92, 351, size: 16, color: hex(0x1F63C6), weight: .bold)
        text(&ctx, "+", 92, 375, size: 14, color: hex(0xD62828), weight: .bold)
        ctx.fill(Path(CGRect(x: 78, y: 206, width: right - 78, height: 20)), with: .color(hex(0xEBE6DA)))
        let rows = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]
        for k in 1...cols {
            let x = colX(k)
            for y in [46.0, 66, 346, 370] { holeSq(&ctx, x, y) }
            for r in rows { holeSq(&ctx, x, rowY[r]!) }
        }
        for r in rows { text(&ctx, r, x0 - 17, rowY[r]! + 3.5, size: 9.5, color: hex(0x8A8473), mono: true) }
        for k in 1...cols where k == 1 || k % 5 == 0 { text(&ctx, String(k), colX(k), 99, size: 9.5, color: hex(0x8A8473), mono: true) }
    }

    private func drawBattery(_ ctx: inout GraphicsContext, _ bat: NetPart) {
        ctx.fill(Path(roundedRect: CGRect(x: 12, y: 179, width: 50, height: 88), cornerRadius: 7), with: .color(hex(0x26303F)))
        ctx.fill(Path(CGRect(x: 12, y: 200, width: 50, height: 22)), with: .color(hex(0xE8E3D3)))
        text(&ctx, num(bat.volts ?? net.volts, 1) + "V", 37, 216, size: 14, color: hex(0x0A0A0A), weight: .black)
        ctx.fill(Path(roundedRect: CGRect(x: 18, y: 171, width: 14, height: 9), cornerRadius: 2), with: .color(hex(0xC8CCD2)))
        ctx.fill(Path(roundedRect: CGRect(x: 42, y: 171, width: 14, height: 9), cornerRadius: 2), with: .color(hex(0xC8CCD2)))
    }

    private func drawOffboard(_ ctx: inout GraphicsContext, _ id: String, _ box: OffBox) {
        guard let p = net.parts.first(where: { $0.id == id }) else { return }
        let fill: UInt32 = p.kind == .board ? (p.board == .arduino ? 0x1B6AA5 : 0x2A7A3B) : p.kind == .servo ? 0x1F63C6 : p.kind == .motor ? 0x6B7079 : 0x3B3F46
        let name = p.kind == .board ? (p.boardInfo.name == "board" ? (p.value.isEmpty ? p.id : p.value) : p.boardInfo.name) : (p.value.isEmpty ? p.kind.info.name : p.value)
        ctx.fill(Path(roundedRect: CGRect(x: box.x, y: box.y, width: box.w, height: box.h), cornerRadius: 10), with: .color(hex(fill)))
        text(&ctx, String(name.prefix(22)), box.x + box.w / 2, box.y + box.h / 2 + 10, size: 13, color: .white, weight: .heavy)
        for pin in box.pins {
            text(&ctx, String(pin.prefix(7)), anchorOf(box, pin).x, box.y + 14, size: 8.5, color: .white, mono: true)
        }
    }

    // MARK: the items

    private func drawItem(_ ctx: inout GraphicsContext, _ it: NetItem, _ boxes: [(id: String, box: OffBox)]) {
        switch it {
        case .part(let id, let legs): drawPart(&ctx, id, legs)
        case .chip(let id, let col, let pins): drawChip(&ctx, id, col, pins)
        case .jump(let a, let b, let colour): wire(&ctx, xy(a), xy(b), colour)
        case .lead(let id, let pin, let hole, let colour, _):
            let to = xy(hole)
            if let box = boxes.first(where: { $0.id == id })?.box { lead(&ctx, anchorOf(box, pin), to, colour) }
            else { wire(&ctx, pin == "+" ? CGPoint(x: 25, y: 171) : CGPoint(x: 49, y: 171), to, colour) }
        }
    }

    private func drawPart(_ ctx: inout GraphicsContext, _ id: String, _ legs: [Leg]) {
        guard let p = net.parts.first(where: { $0.id == id }) else { return }
        let pts = legs.map { xy($0.hole) }
        if legs.count == 3 {
            let a = pts[0], c = pts[2], mx = (a.x + c.x) / 2, y = a.y
            for q in pts { line(&ctx, q, CGPoint(x: q.x, y: y - 14), hex(0xA7A7A7), 2); pinDot(&ctx, q) }
            let w = c.x - a.x + 24
            switch p.kind {
            case .pot:
                ctx.fill(Path(roundedRect: CGRect(x: a.x - 12, y: y - 40, width: w, height: 28), cornerRadius: 4), with: .color(hex(0x1F63C6)))
                ctx.fill(circle(CGPoint(x: mx, y: y - 26), 9), with: .color(hex(0xF1F1F1)))
                line(&ctx, CGPoint(x: mx, y: y - 34), CGPoint(x: mx, y: y - 26), hex(0x444444), 2)
            case .regulator:
                ctx.fill(Path(roundedRect: CGRect(x: a.x - 12, y: y - 52, width: w, height: 14), cornerRadius: 2), with: .color(hex(0xB9BEC6)))
                ctx.fill(Path(roundedRect: CGRect(x: a.x - 12, y: y - 40, width: w, height: 26), cornerRadius: 2), with: .color(hex(0x1D1D1F)))
            default:
                var body = Path()
                body.move(to: CGPoint(x: a.x - 10, y: y - 14))
                body.addLine(to: CGPoint(x: c.x + 10, y: y - 14))
                body.addLine(to: CGPoint(x: c.x + 10, y: y - 26))
                body.addQuadCurve(to: CGPoint(x: a.x - 10, y: y - 26), control: CGPoint(x: mx, y: y - 46))
                body.closeSubpath()
                ctx.fill(body, with: .color(hex(0x1D1D1F)))
            }
            return
        }
        guard pts.count == 2 else { return }
        let a = pts[0], b = pts[1]
        let mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, len = hypot(b.x - a.x, b.y - a.y), ang = atan2(b.y - a.y, b.x - a.x)
        let kFirst = [.led, .diode, .zener].contains(p.kind) ? legs[0].pin == "K" : p.kind == .ecap ? legs[0].pin == "-" : false
        line(&ctx, a, b, hex(0xA7A7A7), 2.2)
        var g = ctx
        g.translateBy(x: mx, y: my)
        g.rotate(by: .radians(ang))
        body2(&g, p, len, kFirst)
        pinDot(&ctx, a); pinDot(&ctx, b)
        if p.kind == .led, let an = legs.first(where: { $0.pin == "A" }) {
            let q = xy(an.hole)
            text(&ctx, "+", q.x + (q.x <= mx ? -12 : 12), q.y - 8, size: 13, color: hex(0x0A0A0A), weight: .bold)
        }
    }

    /// A part's name: above a three-legged part, above a lying part, beside an upright one, where it
    /// covers no hole and no ring. On a light backing, so a wire passing underneath leaves it readable.
    private func drawPartLabel(_ ctx: inout GraphicsContext, _ id: String, _ legs: [Leg]) {
        guard let p = net.parts.first(where: { $0.id == id }) else { return }
        let pts = legs.map { xy($0.hole) }
        let at: CGPoint
        if pts.count == 3 { at = CGPoint(x: (pts[0].x + pts[2].x) / 2, y: pts[0].y - (p.kind == .regulator ? 58 : 50)) }
        else if pts.count == 2 {
            let a = pts[0], b = pts[1], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
            at = abs(b.y - a.y) > abs(b.x - a.x) ? CGPoint(x: mx + 22, y: my + 3) : CGPoint(x: mx, y: my - 18)
        } else { return }
        let w = CGFloat(p.id.count) * 5.9 + 6
        ctx.fill(Path(roundedRect: CGRect(x: at.x - w / 2, y: at.y - 10, width: w, height: 13), cornerRadius: 3), with: .color(hex(0xF6F4EE, 0.85)))
        label(&ctx, at.x, at.y, p.id)
    }

    /// A two-legged part's body, drawn along the x axis around 0,0 in a context already turned into place.
    private func body2(_ ctx: inout GraphicsContext, _ p: NetPart, _ len: CGFloat, _ kFirst: Bool) {
        let o = CGPoint.zero
        switch p.kind {
        case .ldr:
            ctx.fill(circle(o, 10), with: .color(hex(0xE9C46A)))
            ctx.stroke(circle(o, 10), with: .color(hex(0xB08D2B)), lineWidth: 1)
            var z = Path(); z.move(to: CGPoint(x: -6, y: -3))
            for (x, y) in [(-3.0, 0.0), (0, -3), (3, 0), (6, -3)] { z.addLine(to: CGPoint(x: x, y: y)) }
            ctx.stroke(z, with: .color(hex(0x8A5D00)), lineWidth: 1.4)
        case .thermistor:
            ctx.fill(circle(o, 7), with: .color(hex(0x2A9D4B)))
            ctx.stroke(circle(o, 7), with: .color(hex(0x1D6B33)), lineWidth: 1)
        case .resistor:
            let w = min(44, max(20, len - 14))
            let body = Path(roundedRect: CGRect(x: -w / 2, y: -7, width: w, height: 14), cornerRadius: 7)
            ctx.fill(body, with: .color(hex(0xE7D3A6)))
            ctx.stroke(body, with: .color(hex(0xB49A63)), lineWidth: 1)
            let b = isSet(p.ohms) ? bands(p.ohms!) ?? [] : []
            for (k, at) in [-0.32, -0.18, -0.04, 0.27].enumerated() where k < b.count {
                ctx.fill(Path(CGRect(x: at * w - 2, y: -7, width: 4, height: 14)), with: .color(hex(bandHex[b[k]] ?? 0)))
            }
        case .led:
            let fill = Color(hex: ledHex[p.colour ?? .red] ?? 0xFF3B30), flat: CGFloat = kFirst ? -11.5 : 11.5
            ctx.fill(circle(o, 13), with: .color(fill.opacity(0.55)))
            ctx.fill(circle(o, 10), with: .color(fill))
            ctx.stroke(circle(o, 10), with: .color(.black.opacity(0.28)), lineWidth: 1)
            line(&ctx, CGPoint(x: flat, y: -9), CGPoint(x: flat, y: 9), .black.opacity(0.45), 2)
            ctx.fill(Path(ellipseIn: CGRect(x: -6, y: -8.5, width: 6, height: 9)), with: .color(.white.opacity(0.65)))
        case .diode, .zener:
            let sx: CGFloat = kFirst ? -12 : 8
            ctx.fill(Path(roundedRect: CGRect(x: -16, y: -6, width: 32, height: 12), cornerRadius: 3), with: .color(hex(0x1D1D1F)))
            ctx.fill(Path(CGRect(x: sx, y: -6, width: 4, height: 12)), with: .color(hex(0xC8CCD2)))
        case .capacitor:
            let e = Path(ellipseIn: CGRect(x: -9, y: -8, width: 18, height: 16))
            ctx.fill(e, with: .color(hex(0xE3A64A)))
            ctx.stroke(e, with: .color(hex(0xA8742A)), lineWidth: 1)
        case .ecap:
            let sx: CGFloat = kFirst ? -14 : 8
            ctx.fill(Path(roundedRect: CGRect(x: -14, y: -10, width: 28, height: 20), cornerRadius: 5), with: .color(hex(0x1D3557)))
            ctx.fill(Path(CGRect(x: sx, y: -10, width: 6, height: 20)), with: .color(hex(0xA8B8D0)))
        case .button, .toggle:
            ctx.fill(Path(roundedRect: CGRect(x: -10, y: -10, width: 20, height: 20), cornerRadius: 3), with: .color(hex(0x2F343B)))
            ctx.fill(circle(o, 6), with: .color(hex(0x596069)))
        case .buzzer:
            ctx.fill(circle(o, 13), with: .color(hex(0x111111)))
            ctx.fill(circle(o, 3), with: .color(hex(0x444444)))
        default:
            ctx.fill(Path(roundedRect: CGRect(x: -12, y: -8, width: 24, height: 16), cornerRadius: 3), with: .color(hex(0x596069)))
        }
    }

    private func drawChip(_ ctx: inout GraphicsContext, _ id: String, _ col: Int, _ pins: Int) {
        guard let p = net.parts.first(where: { $0.id == id }) else { return }
        let half = pins / 2
        let x1 = colX(col) - 9, x2 = colX(col + half - 1) + 9, y1 = rowY["e"]! - 4, y2 = rowY["f"]! + 4, cy = (y1 + y2) / 2
        for k in 0..<half {
            let x = colX(col + k)
            ctx.fill(Path(CGRect(x: x - 2, y: rowY["e"]! - 2, width: 4, height: 8)), with: .color(hex(0xC3C3C3)))
            ctx.fill(Path(CGRect(x: x - 2, y: rowY["f"]! - 6, width: 4, height: 8)), with: .color(hex(0xC3C3C3)))
        }
        ctx.fill(Path(roundedRect: CGRect(x: x1, y: y1 + 4, width: x2 - x1, height: y2 - y1 - 8), cornerRadius: 3), with: .color(hex(0x1D1D1F)))
        var notch = Path()
        notch.move(to: CGPoint(x: x1, y: cy - 6))
        notch.addArc(center: CGPoint(x: x1, y: cy), radius: 6, startAngle: .degrees(-90), endAngle: .degrees(90), clockwise: false)
        notch.closeSubpath()
        ctx.fill(notch, with: .color(hex(0x3A3A3A)))
        text(&ctx, p.value.isEmpty ? p.kind.info.name : p.value, (x1 + x2) / 2, cy + 4, size: 10, color: hex(0xE8E8E8), weight: .bold, mono: true)
    }

    /// A jumper wire, arching up between two holes.
    private func wire(_ ctx: inout GraphicsContext, _ a: CGPoint, _ b: CGPoint, _ colour: UInt32) {
        let lift = 18 + min(60, abs(b.x - a.x) * 0.18), top = min(a.y, b.y) - lift
        var p = Path(); p.move(to: a)
        p.addCurve(to: b, control1: CGPoint(x: a.x, y: top), control2: CGPoint(x: b.x, y: top))
        ctx.stroke(p, with: .color(hex(colour == 0xFFFFFF ? 0x9A9A9A : colour)), style: StrokeStyle(lineWidth: 4.6, lineCap: .round))
        ctx.stroke(p, with: .color(.white.opacity(0.35)), lineWidth: 1.3)
        pinDot(&ctx, a); pinDot(&ctx, b)
    }

    /// A lead from a part below the board, rising to its hole.
    private func lead(_ ctx: inout GraphicsContext, _ a: CGPoint, _ b: CGPoint, _ colour: UInt32) {
        let rise = max(40, (a.y - b.y) * 0.45)
        var p = Path(); p.move(to: a)
        p.addCurve(to: b, control1: CGPoint(x: a.x, y: a.y - rise), control2: CGPoint(x: b.x, y: b.y + rise))
        ctx.stroke(p, with: .color(hex(colour == 0xFFFFFF ? 0x9A9A9A : colour, 0.92)), style: StrokeStyle(lineWidth: 4.6, lineCap: .round))
        ctx.stroke(p, with: .color(.white.opacity(0.35)), lineWidth: 1.3)
        pinDot(&ctx, b)
    }

    // MARK: the current step

    private func bounds(_ it: NetItem, _ boxes: [(id: String, box: OffBox)]) -> CGRect {
        var ps = holesOf(it).map(xy)
        if case .lead(let id, let pin, _, _, _) = it {
            if let b = boxes.first(where: { $0.id == id })?.box { ps.append(anchorOf(b, pin)) } else { ps.append(CGPoint(x: 30, y: 220)) }
        }
        let xs = ps.map(\.x), ys = ps.map(\.y)
        let minX = xs.min()!, maxX = xs.max()!, minY = ys.min()!, maxY = ys.max()!
        return CGRect(x: minX - 18, y: minY - 22, width: maxX - minX + 36, height: maxY - minY + 40)
    }

    private func drawMarks(_ ctx: inout GraphicsContext, _ it: NetItem) {
        // A chip's rings go on the two holes its step names (pin 1 and the last pin), not on its corners.
        var holes = holesOf(it)
        if case .chip(_, let col, _) = it { holes = [Hole(row: "e", col: col), Hole(row: "f", col: col)] }
        var placed: [CGRect] = []
        for h in holes {
            let p = xy(h)
            ctx.stroke(circle(p, 7), with: .color(hex(0x0A0A0A)), lineWidth: 2)
        }
        for h in holes {
            let p = xy(h), t = holeName(h), w = CGFloat(t.count) * 6.6 + 10
            // A rail hole's name sits to its right, along the rail, so it does not cover the part rising
            // from it. Neighbouring holes (a transistor's legs, a chip's ends) would put their names on
            // top of each other; each name drops below the last one it would cover.
            var x = p.x, y = p.y + 22
            if isRail(h.row) { x = p.x + 12 + w / 2; y = p.y }
            if case .chip = it, h.row == "e" { y = p.y - 22 }   // above the chip, not on it
            while placed.contains(where: { $0.intersects(CGRect(x: x - w / 2, y: y - 9, width: w, height: 16)) }) { y += 18 }
            placed.append(CGRect(x: x - w / 2, y: y - 9, width: w, height: 16))
            tag(&ctx, x, y, t)
        }
    }
}

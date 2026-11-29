/* The placer and the words, ported from src/engine/place.ts and steps.ts: every leg of every part in
   a numbered breadboard hole, and a plain sentence for each step. Steps are Markdown: **bold** for
   what to pick up, `code` for a hole. */
import Foundation

enum Rail: String, Sendable { case plus = "+", minus = "-" }

enum PlanItem: Equatable, Sendable {
    case wire(Rail, col: Int)
    case part(Part, row: String, c1: Int, c2: Int)
    case battery
}

struct Plan: Equatable, Sendable {
    var items: [PlanItem]
    var maxCol: Int
}

private func span(_ p: Part) -> Int {
    switch p { case .resistor: return 4; case .led: return 1; case .button: return 2 }
}

func place(_ c: Circuit) -> Plan {
    var items: [PlanItem] = [.wire(.plus, col: 5)]
    var col = 5
    for (i, p) in c.chain.enumerated() {
        let s = span(p)
        items.append(.part(p, row: ["b", "c", "d"][i % 3], c1: col, c2: col + s))
        col += s
    }
    items.append(.wire(.minus, col: col))
    items.append(.battery)
    return Plan(items: items, maxCol: col)
}

private func hole(_ h: String) -> String { "`" + h + "`" }

func stepText(_ it: PlanItem, _ c: Circuit) -> String {
    let leds = c.chain.filter(\.isLed).count, btn = c.chain.contains(.button)
    switch it {
    case .wire(.plus, let col):
        return "Take a **red** jumper wire. Put one end in the **+ rail** (the row beside the red line) above column \(col), and the other end in hole \(hole("a\(col)"))."
    case .wire(.minus, let col):
        return "Take a **black** jumper wire. Put one end in hole \(hole("a\(col)")) and the other in the **− rail** (the row beside the blue line) above column \(col)."
    case .part(.resistor(let o, _), let row, let c1, let c2):
        return "Put the **\(fmtOhms(o)) resistor** (bands: \(bandWords(o))) in holes \(hole(row + String(c1))) and \(hole(row + String(c2))). A resistor works either way round."
    case .part(.led(let colour, let forward), let row, let c1, let c2):
        let a = forward ? c1 : c2
        return "Put the **\(colour.rawValue) LED** in holes \(hole(row + String(c1))) and \(hole(row + String(c2))), with its **long leg in \(row)\(a)**. The long leg is the + side, so it faces the battery's +."
    case .part(.button, let row, let c1, let c2):
        return "Put the **push button** in holes \(hole(row + String(c1))) and \(hole(row + String(c2))). This is a two-leg button. Four-leg kit buttons sit across the centre gap, which this version does not lay out yet."
    case .battery:
        let lights = btn ? "Press the button and the LED lights. " : leds > 0 ? (leds > 1 ? "The LEDs should light. " : "The LED should light. ") : ""
        return "Last, connect the \(fmtV(c.volts)) battery: **red lead to the + rail**, **black lead to the − rail**. " + lights + "If anything gets warm, unclip the battery."
    }
}

/// The step without its Markdown, for tests and for speech.
func plain(_ markdown: String) -> String { markdown.replacingOccurrences(of: "**", with: "").replacingOccurrences(of: "`", with: "") }

/// The shopping list: one line per distinct part, plus wires, battery and board.
func partsList(_ c: Circuit) -> [String] {
    var order: [String] = [], counts: [String: Int] = [:], names: [String: String] = [:]
    for p in c.chain {
        let key: String, name: String
        switch p {
        case .resistor(let o, _): key = "r\(o)"; name = fmtOhms(o) + " resistor (" + bandWords(o) + ")"
        case .led(let col, _): key = "l\(col.rawValue)"; name = capitalised(col.rawValue) + " LED"
        case .button: key = "b"; name = "Push button (two legs)"
        }
        if counts[key] == nil { order.append(key); names[key] = name }
        counts[key, default: 0] += 1
    }
    return order.map { k in (counts[k]! > 1 ? "\(counts[k]!) × " : "") + names[k]! }
        + ["Jumper wires: 1 red, 1 black", c.volts == 9 ? "9 V battery with a snap clip" : fmtV(c.volts) + " supply", "Breadboard (half size is enough)"]
}

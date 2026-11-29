/* The shapes the whole app shares. A circuit is one loop: the battery, then the parts in the order
   the current meets them. Plain code reasons about these; the model only produces them. */
import Foundation

enum Part: Equatable, Sendable {
    /// `chosen`: no value was written, so the code chose the right one (Choose.swift).
    case resistor(ohms: Double, chosen: Bool = false)
    case led(colour: LedColour, forward: Bool)
    case button

    var isLed: Bool { if case .led = self { return true }; return false }
    var isResistor: Bool { if case .resistor = self { return true }; return false }
    var ohms: Double { if case .resistor(let o, _) = self { return o }; return 0 }
    var chosen: Bool { if case .resistor(_, let c) = self { return c }; return false }
    var kindName: String {
        switch self {
        case .resistor: return "resistor"
        case .led: return "led"
        case .button: return "button"
        }
    }
}

struct Circuit: Equatable, Sendable {
    var volts: Double
    var chain: [Part]
    static let empty = Circuit(volts: 9, chain: [])
}

/// True when two circuits would build the same board. The counterpart of sameCircuit in src/ai/reading.ts.
func sameCircuit(_ a: Circuit, _ b: Circuit) -> Bool {
    guard abs(a.volts - b.volts) < 0.01, a.chain.count == b.chain.count else { return false }
    return zip(a.chain, b.chain).allSatisfy { p, q in
        switch (p, q) {
        case let (.resistor(x, xc), .resistor(y, yc)):
            // A value the code chose counts as no value written, so a blank read twice is the same reading.
            let x2 = xc || !(x > 0) ? 0 : x, y2 = yc || !(y > 0) ? 0 : y
            return abs(x2 - y2) < 0.5
        case let (.led(c1, f1), .led(c2, f2)): return c1 == c2 && f1 == f2
        case (.button, .button): return true
        default: return false
        }
    }
}

/// One line: "9 V battery, then 390 Ω resistor and red LED, back to the battery".
func describe(_ c: Circuit) -> String {
    let parts = c.chain.map { p -> String in
        switch p {
        case .resistor(let o, _): return fmtOhms(o) + " resistor"
        case .led(let col, let f): return col.rawValue + " LED" + (f ? "" : " (backwards)")
        case .button: return "push button"
        }
    }
    return fmtV(c.volts) + " battery, then " + joinAnd(parts) + ", back to the battery"
}

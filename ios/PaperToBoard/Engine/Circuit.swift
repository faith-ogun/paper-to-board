/* The shapes the whole app shares. A circuit is one loop: the battery, then the parts in the order
   the current meets them. Plain code reasons about these; the model only produces them. */
import Foundation

enum Part: Equatable, Sendable {
    case resistor(ohms: Double)
    case led(colour: LedColour, forward: Bool)
    case button

    var isLed: Bool { if case .led = self { return true }; return false }
    var isResistor: Bool { if case .resistor = self { return true }; return false }
    var ohms: Double { if case .resistor(let o) = self { return o }; return 0 }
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

/// True when two circuits would build the same board.
func sameCircuit(_ a: Circuit, _ b: Circuit) -> Bool {
    guard abs(a.volts - b.volts) < 0.01, a.chain.count == b.chain.count else { return false }
    return zip(a.chain, b.chain).allSatisfy { p, q in
        switch (p, q) {
        case let (.resistor(x), .resistor(y)): return abs(x - y) < 0.5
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
        case .resistor(let o): return fmtOhms(o) + " resistor"
        case .led(let col, let f): return col.rawValue + " LED" + (f ? "" : " (backwards)")
        case .button: return "push button"
        }
    }
    return fmtV(c.volts) + " battery, then " + joinAnd(parts) + ", back to the battery"
}

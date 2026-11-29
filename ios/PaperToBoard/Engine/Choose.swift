/* A resistor drawn with no value, ported from src/engine/choose.ts. The code never guesses a number
   for it. Where the circuit fixes the right size, a resistor in series with LEDs, it chooses that
   size, marks it as chosen, and says so; the person can write or type another. Anywhere else, the
   check asks for the value. */
import Foundation

private let seriesKinds: Set<NetKind> = [.battery, .resistor, .led, .diode, .button, .toggle]

/// The one-loop path: fills one blank resistor beside LEDs. Returns the chosen value, or nil.
@discardableResult
func chooseLoopValue(_ c: inout Circuit) -> Double? {
    let res = c.chain.filter(\.isResistor)
    let blank = c.chain.indices.filter { c.chain[$0].isResistor && !(c.chain[$0].ohms > 0) }
    let leds = c.chain.filter(\.isLed)
    if blank.count != 1 || leds.isEmpty || !(c.volts > 0) { return nil }
    let vf = leds.reduce(0.0) { s, p in if case .led(let col, _) = p { return s + (forwardVolts[col] ?? 2) }; return s }
    let known = res.reduce(0.0) { $0 + ($1.ohms > 0 ? $1.ohms : 0) }
    let want = (c.volts - vf) / targetAmps - known
    if !(want > 0) { return nil }
    let pick = nextE12(max(10, want))
    c.chain[blank[0]] = .resistor(ohms: pick, chosen: true)
    return pick
}

func chosenLoopNote(_ c: Circuit) -> String? {
    guard let r = c.chain.first(where: { $0.isResistor && $0.chosen }) else { return nil }
    return "No value is written beside the resistor, so I chose " + fmtOhms(r.ohms) + ", the right size for " +
        (c.chain.filter(\.isLed).count > 1 ? "these LEDs" : "this LED") + " at " + fmtV(c.volts) +
        ". Write a value beside it if you meant another."
}

/// The netlist path: in a single series loop (every wire joins exactly two legs) powered by one
/// battery, fills one blank resistor beside LEDs. Returns the parts it filled.
@discardableResult
func chooseNetValues(_ n: inout Netlist) -> [NetPart] {
    let bats = n.parts.filter { $0.kind == .battery }
    if bats.count != 1 || n.parts.contains(where: { !seriesKinds.contains($0.kind) }) { return [] }
    if n.nets.isEmpty || n.nets.contains(where: { $0.count != 2 }) { return [] }
    let res = n.parts.filter { $0.kind == .resistor }
    let blank = n.parts.indices.filter { n.parts[$0].kind == .resistor && !((n.parts[$0].ohms ?? 0) > 0) }
    let leds = n.parts.filter { $0.kind == .led }
    if blank.count != 1 || leds.isEmpty { return [] }
    let V = bats[0].volts ?? n.volts
    let vf = leds.reduce(0.0) { $0 + (forwardVolts[$1.colour ?? .red] ?? 2) } + 0.7 * Double(n.parts.filter { $0.kind == .diode }.count)
    let known = res.reduce(0.0) { $0 + (($1.ohms ?? 0) > 0 ? $1.ohms! : 0) }
    let want = (V - vf) / targetAmps - known
    if !(want > 0) { return [] }
    let pick = nextE12(max(10, want))
    n.parts[blank[0]].ohms = pick
    n.parts[blank[0]].chosen = true
    return [n.parts[blank[0]]]
}

func chosenNetNote(_ n: Netlist, _ r: NetPart) -> String {
    let leds = n.parts.filter { $0.kind == .led }.count
    let tap = partName(r).split(separator: " ").first.map(String.init) ?? r.id
    return "No value is written beside " + r.id + ", so I chose " + fmtOhms(r.ohms ?? 0) + ", the right size for " +
        (leds > 1 ? "these LEDs" : "the LED") + ". Write a value beside it, or tap " + tap + " to type another."
}

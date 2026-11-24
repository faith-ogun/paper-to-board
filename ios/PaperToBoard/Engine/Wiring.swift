/* Words for any circuit, ported from src/engine/wiring.ts: what each pin is called in your hand, the
   wiring list, the steps, the parts list and a plain description. Written by code from the netlist,
   so the same drawing always gives the same instructions. Steps are Markdown, as in Place.swift:
   **bold** for what to pick up. */
import Foundation

private let timerPins = ["", "GND", "trigger", "output", "reset", "control", "threshold", "discharge", "VCC"]

/// Leg order for common transistors and regulators, flat face towards you, legs down, left to right.
func legOrder(_ p: NetPart) -> String? {
    let v = p.value.uppercased().filter { !$0.isWhitespace }
    if rxTest(#"BC5[45]\d"#, v) { return "C, B, E" }
    if rxTest("2N2222|PN2222|2N3904|2N3906|2N4401|2N4403", v) { return "E, B, C" }
    if rxTest(#"TIP1[2-4]\d|TIP3\d|TIP4\d"#, v) { return "B, C, E" }
    if rxTest(#"IRF\d|IRLZ|IRL\d|FQP|STP\d"#, v) { return "G, D, S" }
    if rxTest("2N7000", v) { return "S, G, D" }
    if rxTest(#"78\d\d|79\d\d|LM317|1117"#, v) { return rxTest("LM317", v) ? "ADJ, OUT, IN" : rxTest("1117", v) ? "GND, OUT, IN" : "IN, GND, OUT" }
    return nil
}

/// The physical pin of a common op-amp, in the order the web's lookup finds them.
private let opampPins: [(String, [String: Int])] = [
    ("324", ["OUT": 1, "IN-": 2, "IN+": 3, "V+": 4, "V-": 11]),
    ("358", ["OUT": 1, "IN-": 2, "IN+": 3, "V-": 4, "V+": 8]),
    ("741", ["IN-": 2, "IN+": 3, "OUT": 6, "V+": 7, "V-": 4]),
    ("071", ["IN-": 2, "IN+": 3, "OUT": 6, "V+": 7, "V-": 4]),
]

private func opampPin(_ p: NetPart, _ pin: String) -> String {
    let v = p.value.uppercased()
    guard let (_, map) = opampPins.first(where: { v.contains($0.0) }), let k = map[pin] else { return "" }
    return " (pin \(k))"
}

/// What a pin is called when it is in your hand.
func pinLabel(_ p: NetPart, _ pin: String) -> String {
    let who = p.id
    switch p.kind {
    case .battery: return pin == "+" ? "the battery's + (red lead)" : "the battery's − (black lead)"
    case .led: return pin == "A" ? who + "'s long leg (+)" : who + "'s short leg (−)"
    case .diode, .zener: return pin == "A" ? who + "'s plain end" : who + "'s striped end"
    case .ecap: return pin == "+" ? who + "'s long leg (+)" : who + "'s − leg (the striped side)"
    case .pot: return pin == "W" ? who + "'s middle pin" : who + "'s " + (pin == "1" ? "left" : "right") + " pin"
    case .npn, .pnp: return who + "'s " + (["B": "base", "C": "collector", "E": "emitter"][pin] ?? pin) + " (" + pin + ")"
    case .nmos, .pmos: return who + "'s " + (["G": "gate", "D": "drain", "S": "source"][pin] ?? pin) + " (" + pin + ")"
    case .opamp: return who + "'s " + (["IN+": "+ input", "IN-": "− input", "OUT": "output", "V+": "+ supply", "V-": "− supply"][pin] ?? pin) + opampPin(p, pin)
    case .timer555: return who + " pin " + pin + " (" + (Int(pin).flatMap { $0 >= 0 && $0 < timerPins.count ? timerPins[$0] : nil } ?? "") + ")"
    case .regulator: return who + "'s " + pin + " pin"
    case .servo: return pin == "V" ? "the servo's red wire (+)" : pin == "G" ? "the servo's brown or black wire (ground)" : "the servo's orange or yellow wire (signal)"
    case .board:
        let info = p.boardInfo, bp = boardPin(p.board ?? .other, pin)
        let name = info.name == "board" ? (p.value.isEmpty ? who : p.value) : info.name
        return name + " " + bp.name + (bp.phys.map { bp.name != "pin \($0)" ? " (pin \($0))" : "" } ?? "")
    case .module, .logic, .relay, .other: return (p.value.isEmpty ? who : p.value) + " " + pin
    default: return (pin == "1" ? "one leg of " : "the other leg of ") + who
    }
}

struct Wire: Equatable, Sendable { let a: String; let b: String }

private func isPower(_ n: Netlist, _ ref: String) -> Bool {
    guard let p = n.parts.first(where: { $0.id == partOf(ref) }) else { return false }
    if p.kind == .battery { return true }
    if p.kind == .board { return [PinRole.v5, .v3, .vin].contains(boardPin(p.board ?? .other, pinOf(ref)).role) }
    return false
}

/// A stable sort on a yes/no key, false first, as JavaScript's Array.sort keeps ties in order.
private func stablePartition<T>(_ a: [T], _ key: (T) -> Bool) -> [T] { a.filter { !key($0) } + a.filter(key) }

/// One wire per pair of pins that must be joined, power last: each net becomes a chain of wires.
func wires(_ n: Netlist) -> [Wire] {
    var out: [Wire] = []
    for net in n.nets where net.count >= 2 {
        let order = stablePartition(net) { isPower(n, $0) }
        for i in 1..<order.count { out.append(Wire(a: order[i - 1], b: order[i])) }
    }
    return stablePartition(out) { isPower(n, $0.a) || isPower(n, $0.b) }
}

private func part(_ n: Netlist, _ ref: String) -> NetPart? { n.parts.first { $0.id == partOf(ref) } }
private func label(_ n: Netlist, _ ref: String) -> String { part(n, ref).map { pinLabel($0, pinOf(ref)) } ?? ref }

func wireText(_ n: Netlist, _ w: Wire) -> String { label(n, w.a) + " to " + label(n, w.b) }

/// The steps when the circuit is built from the wiring list.
func netSteps(_ n: Netlist) -> [String] {
    let lay = "Lay out the parts: " + joinAnd(n.parts.map(partName)) + ". Keep the power disconnected until the last step."
    var steps = [lay]
    for w in wires(n) {
        let power = isPower(n, w.a) || isPower(n, w.b)
        steps.append((power ? "Power: connect " : "Connect ") + "**" + label(n, w.a) + "** to **" + label(n, w.b) + "**.")
    }
    steps.append("Check every wire against the list once more, then switch on. If anything gets warm or smells, disconnect the power at once.")
    return steps
}

/// True when a number was read: not missing, not zero, not NaN (JavaScript's truthiness).
func isSet(_ x: Double?) -> Bool { if let x, x != 0, !x.isNaN { return true }; return false }

/// The shopping list for any circuit.
func netPartsList(_ n: Netlist) -> [String] {
    var order: [String] = [], counts: [String: Int] = [:]
    for p in n.parts {
        let name: String
        switch p.kind {
        case .resistor: name = isSet(p.ohms) ? fmtOhms(p.ohms!) + " resistor (" + bandWords(p.ohms!) + ")" : "Resistor (value not read)"
        case .led: name = capitalised((p.colour ?? .red).rawValue) + " LED"
        case .battery: name = p.volts == 9 ? "9 V battery with a snap clip" : fmtV(p.volts ?? n.volts) + " battery or supply"
        case .board: name = p.boardInfo.name == "board" ? (p.value.isEmpty ? "Microcontroller board" : p.value) : (p.value.isEmpty ? p.boardInfo.name : p.value)
        default:
            let lo = legOrder(p)
            name = capitalised(valueAndKind(p.value, p.kind.info.name)) + (lo.map { " (legs " + $0 + ", flat face towards you)" } ?? "")
        }
        if counts[name] == nil { order.append(name) }
        counts[name, default: 0] += 1
    }
    return order.map { (counts[$0]! > 1 ? "\(counts[$0]!) × " : "") + $0 }
        + ["Jumper wires: about \(max(2, wires(n).count))", "Breadboard (half size is enough)"]
}

/// A compact description for the explainer prompt.
func describeNet(_ n: Netlist) -> String {
    "Parts: " + n.parts.map(partName).joined(separator: "; ") + ". Connections: " + wires(n).map { wireText(n, $0) }.joined(separator: "; ") + "."
}

/// What the circuit is, in one sentence written by code: its parts, its wires and what powers it.
func netSummary(_ n: Netlist) -> String {
    let kinds = uniq(n.parts.map { $0.kind == .board ? $0.boardInfo.name : $0.kind.info.name })
    let sources = n.parts.filter { $0.kind == .battery || $0.kind == .board }.map { $0.kind == .battery ? "a " + fmtV($0.volts ?? n.volts) + " battery" : "the " + $0.boardInfo.name }
    return "This circuit has \(n.parts.count) parts (" + joinAnd(kinds) + ") joined by \(wires(n).count) wires" + (sources.isEmpty ? "" : ", powered by " + joinAnd(sources)) + "."
}

/// The web page's line under the explainer: the summary, then where to ask for more.
func explainNetText(_ n: Netlist) -> String { netSummary(n) + " Ask for an explanation below for what it does, in your language." }

/// The prompt the web page's explainer sends for any circuit, built from describeNet and the numbers
/// the check worked out. The iPhone app has no explainer yet; this keeps the wording in step for when it does.
func explainNetPrompt(_ n: Netlist, nums: [(String, String)], language: String = "English") -> String {
    "Explain to a complete beginner, in " + language + ", in at most six short sentences, what this circuit does and why each part is there. Circuit: " + describeNet(n) + ". "
        + (nums.isEmpty ? "" : "Worked out by the app: " + nums.map { $0.0 + " " + $0.1 }.joined(separator: ", ") + ". ")
        + "Do not change any values or suggest other parts."
}

/* The breadboard for any circuit, ported from src/engine/netplace.ts. Every leg of every part goes in
   a hole; holes in one five-hole strip are joined inside the board; strips that belong to the same
   wire are joined with jumper wires; the supply sits on the rails; boards, servos, motors and
   batteries stay off the board on leads. Each item placed is one build step, power last.

   A half-size board has 30 columns; a circuit that needs more is laid out on a full-size one (60). */
import Foundation

/// The four rails: top +, top −, bottom +, bottom −. A hole's row is one of these or a to j.
enum NetRail: String, CaseIterable, Sendable { case tp, tn, bp, bn }

struct Hole: Equatable, Hashable, Sendable { var row: String; var col: Int }

func isRail(_ row: String) -> Bool { NetRail(rawValue: row) != nil }

struct Leg: Equatable, Sendable { var pin: String; var hole: Hole }

enum NetItem: Equatable, Sendable {
    case part(id: String, legs: [Leg])
    case chip(id: String, col: Int, pins: Int)
    case jump(a: Hole, b: Hole, colour: UInt32)
    case lead(id: String, pin: String, hole: Hole, colour: UInt32, power: Bool)
}

struct NetPlan: Equatable, Sendable {
    var items: [NetItem]
    var maxCol: Int
    var cols: Int
    var offboard: [String]
    var rails: [NetRail: Int]
}

private let twoLegs: Set<NetKind> = [.resistor, .led, .diode, .zener, .capacitor, .ecap, .button, .toggle, .ldr, .thermistor, .buzzer]
private let threeLegs: Set<NetKind> = [.npn, .pnp, .nmos, .pmos, .pot, .regulator]
private let span: [NetKind: Int] = [.resistor: 4, .ldr: 3, .thermistor: 3, .diode: 4, .zener: 4, .led: 1, .capacitor: 1, .ecap: 1, .button: 2, .toggle: 2, .buzzer: 2]
private let topRows = ["a", "b", "c", "d", "e"], botRows = ["f", "g", "h", "i", "j"]
private let wireColours: [UInt32] = [0xE5B80B, 0x2A9D4B, 0x1F63C6, 0xE07A1F, 0x8E44AD, 0xFFFFFF]
let leadRed: UInt32 = 0xD62828, leadBlack: UInt32 = 0x22262C

/// Pins of a chip in the order it is numbered, when its pins are numbers 1 to n.
func chipPins(_ n: Netlist, _ p: NetPart) -> Int {
    if p.kind == .timer555 { return 8 }
    if p.kind == .opamp { return p.value.contains("324") ? 14 : 8 }
    if p.kind == .logic {
        let nums = n.nets.flatMap { $0 }.filter { partOf($0) == p.id }.map { jsNumber(pinOf($0)) }
        if !nums.isEmpty && nums.allSatisfy({ $0 >= 1 && $0 <= 16 }) { return nums.max()! > 14 ? 16 : 14 }
    }
    return 0
}

/// The pin names of an eight-pin op-amp, by pin number.
let opamp8Pins: [Int: String] = [6: "OUT", 2: "IN-", 3: "IN+", 4: "V-", 7: "V+"]

/// Five holes joined inside the board, one net each.
private final class Strip {
    let col: Int, half: String, net: Int
    var rows: Set<String>
    init(col: Int, half: String, net: Int, rows: Set<String> = []) { self.col = col; self.half = half; self.net = net; self.rows = rows }
}

func placeNet(_ n: Netlist) -> NetPlan {
    var items: [NetItem] = []
    func netOf(_ p: NetPart, _ pin: String) -> Int { netIndex(n, p.id + "." + pin) }

    /* Rails: the main supply on the top pair, a second positive (3V3, a regulator's output) on the bottom. */
    var rails: [NetRail: Int] = [:]
    let bat = n.parts.first { $0.kind == .battery }
    let brd = n.parts.first { $0.kind == .board }
    func roleNet(_ b: NetPart, _ role: PinRole) -> Int {
        guard let r = n.nets.flatMap({ $0 }).first(where: { partOf($0) == b.id && boardPin(b.board ?? .other, pinOf($0)).role == role }) else { return -1 }
        return netIndex(n, r)
    }
    func used(_ k: Int) -> Bool { k >= 0 && n.nets[k].count >= 2 }
    let plus = bat.map { netOf($0, "+") } ?? brd.map { used(roleNet($0, .v5)) ? roleNet($0, .v5) : roleNet($0, .v3) } ?? -1
    let minus = bat.map { netOf($0, "-") } ?? brd.map { roleNet($0, .gnd) } ?? -1
    if used(plus) { rails[.tp] = plus }
    if used(minus) { rails[.tn] = minus }
    let reg = n.parts.first { $0.kind == .regulator }
    let second = reg.map { netOf($0, "OUT") } ?? brd.map { rails[.tp] != roleNet($0, .v3) ? roleNet($0, .v3) : -1 } ?? -1
    if used(second) && second != rails[.tp] { rails[.bp] = second; if let tn = rails[.tn] { rails[.bn] = tn } }
    func railOf(_ k: Int) -> NetRail? {
        if k < 0 { return nil }
        return NetRail.allCases.first { r in rails[r] == k && (r != .bn || rails[.tn] == nil) }
    }

    /* Rail holes: each one used once, the nearest free hole to where it is wanted. The battery's leads
       take column 1. */
    var railUsed: [NetRail: Set<Int>] = [.tp: [], .tn: [], .bp: [], .bn: []]
    if bat != nil { railUsed[.tp]!.insert(1); railUsed[.tn]!.insert(1) }
    func railAt(_ rail: NetRail, _ want: Int) -> Hole {
        for d in 0..<80 {
            for c in d == 0 ? [want] : [want + d, want - d] where c >= 1 && !railUsed[rail]!.contains(c) {
                railUsed[rail]!.insert(c)
                return Hole(row: rail.rawValue, col: c)
            }
        }
        return Hole(row: rail.rawValue, col: want)
    }

    /* Strips: five holes joined inside the board, one net each. */
    var strips: [Strip] = []
    var taken: [String: Set<Int>] = ["top": [], "bot": []]
    func nextFree(_ half: String, _ from: Int = 3) -> Int { var c = from; while taken[half]!.contains(c) { c += 1 }; return c }
    func strip(_ col: Int, _ half: String, _ net: Int) -> Strip {
        taken[half]!.insert(col)
        let s = Strip(col: col, half: half, net: net)
        strips.append(s)
        return s
    }
    func freeRow(_ s: Strip, _ prefer: [String] = []) -> String {
        let rows = s.half == "top" ? topRows : botRows
        return (prefer + rows).first { rows.contains($0) && !s.rows.contains($0) } ?? rows[0]
    }
    func take(_ s: Strip, _ row: String) -> Hole { s.rows.insert(row); return Hole(row: row, col: s.col) }
    /// A strip of this net with room for one more leg, keeping two holes for jumpers.
    func roomy(_ net: Int, _ half: String) -> Strip? { strips.first { $0.net == net && $0.half == half && $0.rows.count < 3 } }

    /* Chips across the centre gap. */
    for p in n.parts {
        let k = chipPins(n, p)
        if k == 0 { continue }
        let half = k / 2, col = max(nextFree("top"), nextFree("bot"))
        for c in col..<(col + half) { taken["top"]!.insert(c); taken["bot"]!.insert(c) }
        items.append(.chip(id: p.id, col: col, pins: k))
        for pin in 1...k {
            let name: String? = p.kind == .opamp && k == 8 ? opamp8Pins[pin] : String(pin)
            let net = name.map { netOf(p, $0) } ?? -1
            let bottom = pin <= half, c = bottom ? col + pin - 1 : col + (k - pin)
            strips.append(Strip(col: c, half: bottom ? "bot" : "top", net: net, rows: [bottom ? "f" : "e"]))
        }
    }

    /* Three-legged parts: three neighbouring strips. */
    for p in n.parts where threeLegs.contains(p.kind) {
        let fallback: [String] = p.kind == .pot ? ["1", "W", "2"] : p.kind == .regulator ? ["IN", "GND", "OUT"] : (p.kind == .npn || p.kind == .pnp) ? ["E", "B", "C"] : ["G", "D", "S"]
        let order = (legOrder(p)?.components(separatedBy: ", ") ?? fallback).map { $0 == "ADJ" ? "GND" : $0 }
        var col = nextFree("top")
        while taken["top"]!.contains(col + 1) || taken["top"]!.contains(col + 2) { col = nextFree("top", col + 1) }
        let legs = order.enumerated().map { i, pin in Leg(pin: pin, hole: take(strip(col + i, "top", netOf(p, pin)), "c")) }
        items.append(.part(id: p.id, legs: legs))
    }

    /* Two-legged parts. */
    var last: Strip? = nil
    for p in n.parts where twoLegs.contains(p.kind) {
        let pins = p.kind.info.pins!
        let n1 = netOf(p, pins[0]), n2 = netOf(p, pins[1])
        let r1 = railOf(n1), r2 = railOf(n2)
        let half = r1 == .bp || r2 == .bp ? "bot" : "top"
        let edge = half == "top" ? "a" : "j"
        if let r1, let r2 {
            let col = nextFree(half)
            taken[half]!.insert(col)
            let h1 = railAt(r1, col), h2 = railAt(r2, col + 1)
            items.append(.part(id: p.id, legs: [Leg(pin: pins[0], hole: h1), Leg(pin: pins[1], hole: h2)]))
            continue
        }
        if let rail = r1 ?? r2 {
            let railPin = r1 != nil ? 0 : 1, other = r1 != nil ? n2 : n1
            let s = roomy(other, half) ?? strip(nextFree(half), half, other)
            let h1 = railAt(rail, s.col), h2 = take(s, freeRow(s, [edge]))
            items.append(.part(id: p.id, legs: [Leg(pin: pins[railPin], hole: h1), Leg(pin: pins[1 - railPin], hole: h2)]))
            last = s
            continue
        }
        let s1: Strip
        if let l = last, l.net == n1, l.half == half, l.rows.count < 3 { s1 = l } else { s1 = roomy(n1, half) ?? strip(nextFree(half), half, n1) }
        var c2 = s1.col + (span[p.kind] ?? 2)
        while taken[half]!.contains(c2) { c2 += 1 }
        let s2 = strip(c2, half, n2)
        let row = (half == "top" ? ["b", "c", "d", "e", "a"] : ["i", "h", "g", "f", "j"]).first { !s1.rows.contains($0) && !s2.rows.contains($0) } ?? freeRow(s1)
        let h1 = take(s1, row), h2 = take(s2, row)
        items.append(.part(id: p.id, legs: [Leg(pin: pins[0], hole: h1), Leg(pin: pins[1], hole: h2)]))
        last = s2
    }

    /* Off the board: batteries, boards, servos, motors, modules and anything with named pins. */
    var offboard: [String] = []
    var leads: [(item: NetItem, power: Bool)] = []
    func colourFor(_ net: Int, _ i: Int) -> UInt32 {
        let r = railOf(net)
        return r == .tp || r == .bp ? leadRed : r == .tn ? leadBlack : wireColours[i % wireColours.count]
    }
    var wireNo = 0
    for p in n.parts {
        if twoLegs.contains(p.kind) || threeLegs.contains(p.kind) || chipPins(n, p) != 0 { continue }
        offboard.append(p.id)
        let pins = uniq(n.nets.flatMap { $0 }.filter { partOf($0) == p.id }.map(pinOf))
        for pin in pins {
            let net = netOf(p, pin)
            if net < 0 || n.nets[net].count < 2 { continue }
            let hole: Hole
            if let rail = railOf(net) { hole = p.kind == .battery ? Hole(row: rail.rawValue, col: 1) : railAt(rail, 2) }
            else {
                let s = strips.first { $0.net == net && $0.rows.count < 5 } ?? strip(nextFree("top"), "top", net)
                hole = take(s, freeRow(s, s.half == "top" ? ["a"] : ["j"]))
            }
            let power = p.kind == .battery || (p.kind == .board && [PinRole.v5, .v3, .vin].contains(boardPin(p.board ?? .other, pin).role))
            let colour: UInt32
            if p.kind == .battery { colour = pin == "+" ? leadRed : leadBlack } else { colour = colourFor(net, wireNo); wireNo += 1 }
            leads.append((.lead(id: p.id, pin: pin, hole: hole, colour: colour, power: power), power))
        }
    }

    /* Jumpers: strips of one wire joined to each other, and to the rail when the wire is a rail. */
    var jumps: [NetItem] = []
    for net in n.nets.indices {
        let mine = strips.filter { $0.net == net }
        if let rail = railOf(net) {
            for s in mine {
                // A strip that already has a leg in the rail is joined through that part; others need a wire.
                let hole = take(s, freeRow(s, s.half == "top" ? ["a"] : ["j"]))
                // A strip on the bottom half joins the bottom rail only when that rail carries the same wire.
                let r: NetRail = s.half == "bot" ? (rails[.bp] == net ? .bp : rails[.bn] == net ? .bn : rail) : rail
                jumps.append(.jump(a: hole, b: railAt(r, s.col), colour: colourFor(net, net)))
            }
            continue
        }
        for i in mine.indices.dropFirst() {
            let a = mine[i - 1], b = mine[i]
            let ha = take(a, freeRow(a)), hb = take(b, freeRow(b))
            jumps.append(.jump(a: ha, b: hb, colour: colourFor(net, wireNo)))
            wireNo += 1
        }
    }
    // Bottom − rail tied to the top − rail when both are used.
    func usesRail(_ r: NetRail) -> Bool {
        (items + jumps + leads.map(\.item)).contains { it in
            switch it {
            case .lead(_, _, let h, _, _): return h.row == r.rawValue
            case .jump(let a, let b, _): return a.row == r.rawValue || b.row == r.rawValue
            case .part(_, let legs): return legs.contains { $0.hole.row == r.rawValue }
            case .chip: return false
            }
        }
    }
    if usesRail(.bn) && rails[.tn] != nil {
        let a = railAt(.tn, 2), b = railAt(.bn, 2)
        jumps.append(.jump(a: a, b: b, colour: leadBlack))
    }

    let ordered = items + jumps + leads.filter { !$0.power }.map(\.item) + leads.filter(\.power).map(\.item)
    let allCols = ordered.flatMap { it -> [Int] in
        switch it {
        case .part(_, let legs): return legs.map(\.hole.col)
        case .chip(_, let col, let pins): return [col + pins / 2 - 1]
        case .jump(let a, let b, _): return [a.col, b.col]
        case .lead(_, _, let h, _, _): return [h.col]
        }
    }
    let maxCol = max(10, allCols.max() ?? 10)
    return NetPlan(items: ordered, maxCol: maxCol, cols: maxCol > 30 ? 60 : 30, offboard: offboard, rails: rails)
}

// MARK: the words for each step

private let colourName: [UInt32: String] = [0xE5B80B: "yellow", 0x2A9D4B: "green", 0x1F63C6: "blue", 0xE07A1F: "orange", 0x8E44AD: "purple",
                                             0xFFFFFF: "white", 0xD62828: "red", 0x22262C: "black"]
private let railName: [String: String] = ["tp": "the top + rail (beside the red line)", "tn": "the top − rail (beside the blue line)", "bp": "the bottom + rail", "bn": "the bottom − rail"]

/// A hole, as the steps name it: a rail in words, a strip hole as `a5`.
private func H(_ h: Hole) -> String { isRail(h.row) ? railName[h.row]! + " at column \(h.col)" : "`" + h.row + String(h.col) + "`" }
private func B(_ s: String) -> String { "**" + s.replacingOccurrences(of: "*", with: "\\*") + "**" }
private func where_(_ h: Hole) -> String { isRail(h.row) ? "the rail" : h.row + String(h.col) }

private func what(_ p: NetPart) -> String {
    switch p.kind {
    case .resistor: return "the " + (isSet(p.ohms) ? fmtOhms(p.ohms!) + " resistor (bands: " + bandWords(p.ohms!) + ")" : "resistor")
    case .led: return "the " + (p.colour ?? .red).rawValue + " LED"
    default:
        return "the " + valueAndKind(p.value, p.kind.info.name)
    }
}

/// One build step, in Markdown: **bold** for what to pick up, `a5` for a hole.
func netStepText(_ n: Netlist, _ it: NetItem) -> String {
    switch it {
    case .jump(let a, let b, let colour):
        return "Take a " + B((colourName[colour] ?? "coloured") + " jumper wire") + " from " + H(a) + " to " + H(b) + "."
    case .chip(let id, let col, let pins):
        guard let p = n.parts.first(where: { $0.id == id }) else { return "" }
        return "Put " + B(p.id) + ", " + what(p) + ", across the centre gap with its notch (or dot) on the left: pin 1 goes in " + H(Hole(row: "f", col: col)) + " and pin \(pins) in " + H(Hole(row: "e", col: col)) + "."
    case .lead(let id, let pin, let hole, _, let power):
        guard let p = n.parts.first(where: { $0.id == id }) else { return "" }
        if p.kind == .battery {
            return (pin == "+" ? "Last, connect the " + fmtV(p.volts ?? n.volts) + " battery: " + B("red lead") + " to " : "And its " + B("black lead") + " to ") + H(hole) + ". If anything gets warm, disconnect it."
        }
        let wire = p.kind == .board && p.board == .pi ? "a female-to-male jumper wire" : "a jumper wire"
        return (power ? "Power: connect " : "Connect ") + B(pinLabel(p, pin)) + " to " + H(hole) + " with " + wire + "."
    case .part(let id, let legs):
        guard let p = n.parts.first(where: { $0.id == id }) else { return "" }
        if legs.count == 3 {
            let lo = legOrder(p)
            let names: [String: String] = p.kind == .pot ? ["1": "left pin", "W": "middle pin", "2": "right pin"]
                : p.kind == .regulator ? ["IN": "IN", "GND": "GND", "OUT": "OUT"]
                : ["B": "base (B)", "C": "collector (C)", "E": "emitter (E)", "G": "gate (G)", "D": "drain (D)", "S": "source (S)"]
            return "Put " + B(p.id) + ", " + what(p) + ", " + (p.kind == .pot ? "knob towards you" : "flat face towards you") + ": "
                + legs.map { (names[$0.pin] ?? $0.pin) + " in " + H($0.hole) }.joined(separator: ", ") + "."
                + (lo != nil || p.kind == .pot ? "" : " Leg order differs between makes, so check its datasheet.")
        }
        guard legs.count == 2 else { return "" }
        let both = H(legs[0].hole) + " and " + H(legs[1].hole)
        switch p.kind {
        case .led:
            let an = legs.first { $0.pin == "A" } ?? legs[0]
            return "Put " + B(p.id) + ", " + what(p) + ", in " + both + ", with its " + B("long leg in " + where_(an.hole)) + ". The long leg is the + side."
        case .diode, .zener:
            let k = legs.first { $0.pin == "K" } ?? legs[1]
            return "Put " + B(p.id) + ", " + what(p) + ", in " + both + ", with its " + B("striped end in " + where_(k.hole)) + "."
        case .ecap:
            let pos = legs.first { $0.pin == "+" } ?? legs[0]
            return "Put " + B(p.id) + ", " + what(p) + ", in " + both + ", with its " + B("long leg (+) in " + where_(pos.hole)) + ". The stripe on its side marks the − leg."
        default:
            return "Put " + B(p.id) + ", " + what(p) + ", in " + both + ". It works either way round."
        }
    }
}

/// All the steps for any circuit, from its layout.
func netPlanSteps(_ n: Netlist, _ plan: NetPlan) -> [String] {
    plan.items.map { netStepText(n, $0) } + ["Check every wire against the drawing once more. If anything gets warm or smells, disconnect the power at once."]
}

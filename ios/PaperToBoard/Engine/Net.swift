/* Any circuit, as a netlist: every part, its pins, and which pins are joined by wire. A port of
   src/engine/net.ts. The one-loop Circuit is the special case the board and steps were first built
   for; a netlist that turns out to be one plain loop is handed back to that path by toChain(), so
   simple drawings look exactly as before.

   The model reads a drawing into this shape; nothing here decides anything. Analyse.swift checks it,
   Wiring.swift says what goes where. */
import Foundation

enum NetKind: String, CaseIterable, Sendable {
    case battery, resistor, led, diode, zener, capacitor, ecap, button
    case toggle = "switch"
    case pot, ldr, thermistor, buzzer, motor, speaker, npn, pnp, nmos, pmos
    case opamp, timer555, regulator, logic, relay, servo, board, module, other
}

enum BoardKind: String, Sendable { case pi, arduino, esp32, pico, microbit, other }

struct NetPart: Sendable {
    var id: String
    var kind: NetKind
    /// The value or name exactly as written: "390", "100uF 16V", "2N2222", "Raspberry Pi".
    var value: String
    var colour: LedColour? = nil
    var ohms: Double? = nil
    var farads: Double? = nil
    /// A capacitor's voltage rating, a regulator's output, a battery's voltage.
    var volts: Double? = nil
    var board: BoardKind? = nil
    /// A resistor with no written value whose value the code chose (see Choose.swift).
    var chosen = false
}

extension NetPart: Equatable {
    /// NaN (a value that could not be read) counts as equal to NaN, as JSON.stringify sees it on the web.
    static func == (a: NetPart, b: NetPart) -> Bool {
        a.id == b.id && a.kind == b.kind && a.value == b.value && a.colour == b.colour && a.board == b.board && a.chosen == b.chosen
            && sameNumber(a.ohms, b.ohms) && sameNumber(a.farads, b.farads) && sameNumber(a.volts, b.volts)
    }
}

private func sameNumber(_ x: Double?, _ y: Double?) -> Bool {
    switch (x, y) {
    case (nil, nil): return true
    case let (a?, b?): return a == b || (a.isNaN && b.isNaN)
    default: return false
    }
}

struct Netlist: Equatable, Sendable {
    /// The main supply voltage.
    var volts: Double
    var parts: [NetPart]
    /// Each net is a list of pin references, "R1.2", "D1.A", "PI.GPIO18".
    var nets: [[String]]
    /// What the model said it could not read.
    var unclear: [String]
}

struct KindInfo: Sendable { let name: String; let pins: [String]?; let prefix: String }

/// Every kind of part: its plain name, its fixed pin names (nil when the pins are labelled on the
/// drawing, as on a Raspberry Pi), and the letter its id usually starts with.
private let kindTable: [NetKind: KindInfo] = [
    .battery: KindInfo(name: "battery", pins: ["+", "-"], prefix: "B"),
    .resistor: KindInfo(name: "resistor", pins: ["1", "2"], prefix: "R"),
    .led: KindInfo(name: "LED", pins: ["A", "K"], prefix: "D"),
    .diode: KindInfo(name: "diode", pins: ["A", "K"], prefix: "D"),
    .zener: KindInfo(name: "Zener diode", pins: ["A", "K"], prefix: "D"),
    .capacitor: KindInfo(name: "capacitor", pins: ["1", "2"], prefix: "C"),
    .ecap: KindInfo(name: "electrolytic capacitor", pins: ["+", "-"], prefix: "C"),
    .button: KindInfo(name: "push button", pins: ["1", "2"], prefix: "S"),
    .toggle: KindInfo(name: "switch", pins: ["1", "2"], prefix: "S"),
    .pot: KindInfo(name: "potentiometer", pins: ["1", "W", "2"], prefix: "RV"),
    .ldr: KindInfo(name: "light-dependent resistor", pins: ["1", "2"], prefix: "R"),
    .thermistor: KindInfo(name: "thermistor", pins: ["1", "2"], prefix: "R"),
    .buzzer: KindInfo(name: "buzzer", pins: ["1", "2"], prefix: "BZ"),
    .motor: KindInfo(name: "DC motor", pins: ["1", "2"], prefix: "M"),
    .speaker: KindInfo(name: "speaker", pins: ["1", "2"], prefix: "LS"),
    .npn: KindInfo(name: "NPN transistor", pins: ["B", "C", "E"], prefix: "Q"),
    .pnp: KindInfo(name: "PNP transistor", pins: ["B", "C", "E"], prefix: "Q"),
    .nmos: KindInfo(name: "N-channel MOSFET", pins: ["G", "D", "S"], prefix: "Q"),
    .pmos: KindInfo(name: "P-channel MOSFET", pins: ["G", "D", "S"], prefix: "Q"),
    .opamp: KindInfo(name: "op-amp", pins: ["IN+", "IN-", "OUT", "V+", "V-"], prefix: "U"),
    .timer555: KindInfo(name: "555 timer", pins: ["1", "2", "3", "4", "5", "6", "7", "8"], prefix: "U"),
    .regulator: KindInfo(name: "voltage regulator", pins: ["IN", "GND", "OUT"], prefix: "U"),
    .logic: KindInfo(name: "logic chip", pins: nil, prefix: "U"),
    .relay: KindInfo(name: "relay", pins: nil, prefix: "K"),
    .servo: KindInfo(name: "servo", pins: ["V", "G", "S"], prefix: "M"),
    .board: KindInfo(name: "board", pins: nil, prefix: "U"),
    .module: KindInfo(name: "module", pins: nil, prefix: "U"),
    .other: KindInfo(name: "part", pins: nil, prefix: "U"),
]

extension NetKind {
    var info: KindInfo { kindTable[self]! }
}

private let kindWords: [String: NetKind] = [
    "battery": .battery, "cell": .battery, "supply": .battery, "power supply": .battery, "psu": .battery, "b": .battery,
    "resistor": .resistor, "r": .resistor, "led": .led, "l": .led, "diode": .diode, "zener": .zener,
    "capacitor": .capacitor, "cap": .capacitor, "c": .capacitor, "ecap": .ecap, "electrolytic": .ecap, "electrolytic capacitor": .ecap,
    "polarised capacitor": .ecap, "polarized capacitor": .ecap,
    "button": .button, "push button": .button, "pushbutton": .button, "switch": .toggle, "toggle": .toggle,
    "pot": .pot, "potentiometer": .pot, "ldr": .ldr, "photoresistor": .ldr, "thermistor": .thermistor,
    "buzzer": .buzzer, "piezo": .buzzer, "motor": .motor, "dc motor": .motor, "speaker": .speaker,
    "npn": .npn, "pnp": .pnp, "transistor": .npn, "nmos": .nmos, "mosfet": .nmos, "n-mosfet": .nmos, "pmos": .pmos, "p-mosfet": .pmos,
    "opamp": .opamp, "op-amp": .opamp, "timer555": .timer555, "555": .timer555, "regulator": .regulator,
    "logic": .logic, "ic": .logic, "chip": .logic, "relay": .relay, "servo": .servo, "board": .board,
    "microcontroller": .board, "arduino": .board, "raspberry pi": .board, "module": .module, "sensor": .module, "other": .other,
]

func kindOf(_ raw: String?) -> NetKind {
    kindWords[(raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()] ?? .other
}

// MARK: regular expressions, as the web writes them

private final class RegexCache: @unchecked Sendable {
    static let shared = RegexCache()
    private var cache: [String: NSRegularExpression] = [:]
    private let lock = NSLock()
    func get(_ pattern: String, _ ci: Bool) -> NSRegularExpression {
        let key = (ci ? "i:" : "s:") + pattern
        lock.lock(); defer { lock.unlock() }
        if let r = cache[key] { return r }
        let r = try! NSRegularExpression(pattern: pattern, options: ci ? [.caseInsensitive] : [])
        cache[key] = r
        return r
    }
}

/// True when the pattern matches anywhere in `s` (JavaScript's `re.test(s)`).
func rxTest(_ pattern: String, _ s: String, ci: Bool = false) -> Bool {
    RegexCache.shared.get(pattern, ci).firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil
}

/// The first match's groups, the whole match first (JavaScript's `s.match(re)`); nil groups did not take part.
func rxMatch(_ pattern: String, _ s: String, ci: Bool = false) -> [String?]? {
    guard let m = RegexCache.shared.get(pattern, ci).firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) else { return nil }
    return (0..<m.numberOfRanges).map { i in Range(m.range(at: i), in: s).map { String(s[$0]) } }
}

/// JavaScript's parseFloat: the longest number at the start of the string, or NaN.
func jsParseFloat(_ s: String) -> Double {
    let t = String(s.drop { $0.isWhitespace })
    guard let m = rxMatch(#"^[+-]?(?:Infinity|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)"#, t), let whole = m[0] else { return .nan }
    if whole.hasSuffix("Infinity") { return whole.hasPrefix("-") ? -.infinity : .infinity }
    return Double(whole) ?? .nan
}

/// JavaScript's Number(string): the whole string as a number, 0 when empty, NaN otherwise.
func jsNumber(_ s: String) -> Double {
    let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
    if t.isEmpty { return 0 }
    guard rxTest(#"^[+-]?(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)$"#, t) else { return .nan }
    return Double(t) ?? .nan
}

/// Which board a written name means.
func boardOf(_ value: String) -> BoardKind {
    let v = value.lowercased()
    if rxTest("pico", v) { return .pico }
    if rxTest(#"raspberry|\bpi\b|rpi"#, v) { return .pi }
    if rxTest("arduino|uno|nano|mega|leonardo", v) { return .arduino }
    if rxTest(#"esp32|esp8266|esp-?\d"#, v) { return .esp32 }
    if rxTest("micro:?bit", v) { return .microbit }
    return .other
}

/// Parses "100uF", "0.1µF", "100n", "10 μF 25V" into farads; 0 when nothing is readable.
func parseFarads(_ raw: String?) -> Double {
    let s = (raw ?? "").replacingOccurrences(of: "µ", with: "u").replacingOccurrences(of: "μ", with: "u").lowercased()
    guard let m = rxMatch(#"(\d+(?:\.\d+)?)\s*([pnum])?\s*f?"#, s), let digits = m[1] else { return 0 }
    let n = jsParseFloat(digits)
    let mult: Double
    switch m[2] {
    case "p": mult = 1e-12
    case "n": mult = 1e-9
    case "u": mult = 1e-6
    case "m": mult = 1e-3
    default: mult = 1e-6
    }
    return n > 0 ? n * mult : 0
}

/// The voltage written beside a value, "16V" in "100uF 16V"; 0 when there is none.
func parseVolts(_ raw: String?) -> Double {
    guard let m = rxMatch(#"(\d+(?:\.\d+)?)\s*v\b"#, raw ?? "", ci: true), let d = m[1] else { return 0 }
    return jsParseFloat(d)
}

// MARK: boards and their pins

struct BoardInfo: Sendable { let name: String; let logic: Double; let pinMaxA: Double; let tolerant5v: Bool }

let boards: [BoardKind: BoardInfo] = [
    .pi: BoardInfo(name: "Raspberry Pi", logic: 3.3, pinMaxA: 0.016, tolerant5v: false),
    .arduino: BoardInfo(name: "Arduino", logic: 5, pinMaxA: 0.02, tolerant5v: true),
    .esp32: BoardInfo(name: "ESP32", logic: 3.3, pinMaxA: 0.02, tolerant5v: false),
    .pico: BoardInfo(name: "Raspberry Pi Pico", logic: 3.3, pinMaxA: 0.012, tolerant5v: false),
    .microbit: BoardInfo(name: "micro:bit", logic: 3.3, pinMaxA: 0.005, tolerant5v: false),
    .other: BoardInfo(name: "board", logic: 5, pinMaxA: 0.02, tolerant5v: true),
]

extension NetPart {
    /// The board this part is, or the general board when it is not one.
    var boardInfo: BoardInfo { boards[board ?? .other]! }
}

/// The Raspberry Pi's 40-pin header, by physical pin number.
private let piHeader: [String] = ["",
    "3V3", "5V", "GPIO2", "5V", "GPIO3", "GND", "GPIO4", "GPIO14", "GND", "GPIO15",
    "GPIO17", "GPIO18", "GPIO27", "GND", "GPIO22", "GPIO23", "3V3", "GPIO24", "GPIO10", "GND",
    "GPIO9", "GPIO25", "GPIO11", "GPIO8", "GND", "GPIO7", "GPIO0", "GPIO1", "GPIO5", "GND",
    "GPIO6", "GPIO12", "GPIO13", "GND", "GPIO19", "GPIO16", "GPIO26", "GPIO20", "GND", "GPIO21"]

enum PinRole: String, Sendable { case gpio, v5 = "5v", v3 = "3v3", gnd, vin, other }

struct BoardPin: Equatable, Sendable { var role: PinRole; var name: String; var phys: Int? = nil }

/// What a written pin label on a board means: "GPIO18", "BCM 18", "pin 12", "D9", "~9", "A0", "5V", "GND".
func boardPin(_ board: BoardKind, _ label: String) -> BoardPin {
    let u = label.uppercased().filter { !$0.isWhitespace }
    if rxTest(#"^(GND|0V|GROUND|VSS|-)$"#, u) { return BoardPin(role: .gnd, name: "GND", phys: board == .pi ? 6 : nil) }
    if rxTest(#"^(\+?5V|5V0|VBUS|VUSB)$"#, u) { return BoardPin(role: .v5, name: "5V", phys: board == .pi ? 2 : nil) }
    if rxTest(#"^(\+?3V3|\+?3\.3V|3V)$"#, u) { return BoardPin(role: .v3, name: "3V3", phys: board == .pi ? 1 : nil) }
    if u == "VIN" { return BoardPin(role: .vin, name: "VIN") }
    switch board {
    case .pi:
        if let m = rxMatch(#"^(?:GPIO|BCM|IO|GP)(\d{1,2})$"#, u), let d = m[1], let k = Int(d) {
            let name = "GPIO\(k)"
            let phys = piHeader.firstIndex(of: name) ?? -1
            return BoardPin(role: .gpio, name: name, phys: phys > 0 ? phys : nil)
        }
        if let m = rxMatch(#"^(?:PIN|P)?(\d{1,2})$"#, u), let d = m[1], let phys = Int(d), phys < piHeader.count, !piHeader[phys].isEmpty {
            let at = piHeader[phys]
            if at.hasPrefix("GPIO") { return BoardPin(role: .gpio, name: at, phys: phys) }
            return BoardPin(role: at == "GND" ? .gnd : at == "5V" ? .v5 : .v3, name: at, phys: phys)
        }
        return BoardPin(role: .other, name: label)
    case .arduino:
        if let m = rxMatch(#"^(?:D|~|PIN)?~?(\d{1,2})$"#, u), let d = m[1], let k = Int(d) { return BoardPin(role: .gpio, name: "pin \(k)") }
        if let m = rxMatch(#"^A(\d)$"#, u), let d = m[1] { return BoardPin(role: .gpio, name: "A" + d) }
        return BoardPin(role: .other, name: label)
    default:
        if rxTest(#"^(?:GPIO|IO|GP|D|P|PIN)?\d{1,2}$"#, u) { return BoardPin(role: .gpio, name: label) }
        return BoardPin(role: .other, name: label)
    }
}

// MARK: what the model sends, made safe

struct ModelNetPart: Sendable { var id: String? = nil; var k: String? = nil; var x: String? = nil; var c: String? = nil }

/// The model's answer before it is trusted: everything optional, as the JSON may have come back.
struct ModelNetlist: Sendable {
    /// Number(v) on the web: a number, or NaN when the model wrote something else.
    var v: Double? = nil
    var parts: [ModelNetPart] = []
    var nets: [[String]] = []
    var u: [String] = []
}

/// JavaScript's String(x) for a JSON value.
private func jsString(_ x: Any?) -> String {
    switch x {
    case nil, is NSNull: return ""
    case let s as String: return s
    case let n as NSNumber:
        if CFGetTypeID(n) == CFBooleanGetTypeID() { return n.boolValue ? "true" : "false" }
        let d = n.doubleValue
        if d == d.rounded(), abs(d) < 1e15 { return String(Int64(d)) }
        return "\(d)"
    default: return "\(x!)"
    }
}

extension ModelNetlist {
    /// From parsed JSON, with the web's tolerance: a missing or wrong-typed field is skipped, not fatal.
    init(json: Any) {
        let d = json as? [String: Any] ?? [:]
        switch d["v"] {
        case let s as String: v = jsNumber(s)
        case let n as NSNumber: v = n.doubleValue
        case nil, is NSNull: v = nil
        default: v = .nan
        }
        parts = (d["parts"] as? [Any] ?? []).compactMap { raw in
            guard let o = raw as? [String: Any] else { return nil }
            return ModelNetPart(id: o["id"].map { jsString($0) }, k: o["k"] as? String,
                                x: o["x"].map { jsString($0) }, c: o["c"].map { jsString($0) })
        }
        nets = (d["nets"] as? [Any] ?? []).compactMap { raw in (raw as? [Any])?.map { jsString($0) } }
        u = (d["u"] as? [Any] ?? []).map { $0 is NSNull ? "null" : jsString($0) }
    }
}

/// Pulls JSON out of a model reply, tolerating code fences and stray prose around it.
func parseModelJSON(_ text: String) throws -> Any {
    var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if let m = rxMatch(#"^```(?:json)?\s*"#, t, ci: true), let f = m[0] { t.removeFirst(f.count) }
    if let m = rxMatch(#"\s*```$"#, t), let f = m[0] { t.removeLast(f.count) }
    if let data = t.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: data) { return o }
    if let a = t.firstIndex(of: "{"), let b = t.lastIndex(of: "}"), a < b, let data = String(t[a...b]).data(using: .utf8) {
        return try JSONSerialization.jsonObject(with: data)
    }
    throw NSError(domain: "PaperToBoard", code: 1, userInfo: [NSLocalizedDescriptionKey: "The model did not answer with JSON"])
}

/// The model's reply, as text, as a Netlist.
func readNetlist(_ text: String) throws -> Netlist { fromNetModel(ModelNetlist(json: try parseModelJSON(text))) }

private func cleanId(_ s: String?) -> String {
    String((s ?? "").filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "+" || $0 == "-") }.prefix(12))
}

/// Normalises a pin name for a part of a known kind; free-labelled parts keep their label.
func canonPin(_ kind: NetKind, _ raw: String) -> String {
    let p = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let pins = kind.info.pins else { return p }
    let u = p.uppercased()
    if pins.contains(u) { return u }
    let alias: [String: String] = [
        "+": "+", "POS": "+", "-": "-", "NEG": "-", "−": "-",
        "ANODE": "A", "CATHODE": "K", "C": "K",
        "BASE": "B", "COLLECTOR": "C", "EMITTER": "E", "GATE": "G", "DRAIN": "D", "SOURCE": "S",
        "WIPER": "W", "VCC": "V", "VDD": "V", "V+": "V", "POWER": "V", "RED": "V", "GND": "G", "GROUND": "G", "BROWN": "G", "BLACK": "G",
        "SIGNAL": "S", "SIG": "S", "PWM": "S", "ORANGE": "S", "YELLOW": "S", "WHITE": "S",
        "INPUT": "IN", "OUTPUT": "OUT", "VIN": "IN", "VOUT": "OUT",
        "IN+": "IN+", "NONINV": "IN+", "IN-": "IN-", "INV": "IN-", "V-": "V-", "VEE": "V-",
    ]
    switch kind {
    case .battery: return ["+", "POS", "POSITIVE", "1"].contains(u) ? "+" : "-"
    case .led, .diode, .zener: return ["A", "ANODE", "+", "1"].contains(u) ? "A" : "K"
    case .ecap: return ["+", "POS", "1"].contains(u) ? "+" : "-"
    case .servo: return alias[u] == "V" ? "V" : (alias[u] == "G" || u == "GND") ? "G" : "S"
    case .opamp: return alias[u] ?? (u == "+" ? "IN+" : u == "-" ? "IN-" : u)
    case .regulator: return ["GND", "G", "2"].contains(u) ? "GND" : ["IN", "I", "1", "VIN"].contains(u) ? "IN" : "OUT"
    default:
        if let a = alias[u], pins.contains(a) { return a }
        return pins.contains(u) ? u : pins[0]
    }
}

/// The first occurrence of each, in order.
func uniq<T: Hashable>(_ a: [T]) -> [T] {
    var seen = Set<T>()
    return a.filter { seen.insert($0).inserted }
}

/// Turns the model's answer into a Netlist the engine can trust: kinds, ids, values and pins cleaned,
/// ground symbols merged into one net, unknown references dropped.
func fromNetModel(_ d: ModelNetlist) -> Netlist {
    let v = d.v ?? .nan
    let volts = v > 0 && v <= 48 ? v : 9
    var parts: [NetPart] = []
    var grounds = Set<String>()
    var used = Set<String>()
    for (i, mp) in d.parts.enumerated() {
        let rawK = (mp.k ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        var id = cleanId(mp.id)
        if id.isEmpty { id = "P\(i + 1)" }
        while used.contains(id) { id += "_" }
        used.insert(id)
        if rawK == "ground" || rawK == "gnd" { grounds.insert(id); continue }
        let kind = kindOf(rawK)
        let value = String((mp.x ?? "").trimmingCharacters(in: .whitespacesAndNewlines).prefix(40))
        var p = NetPart(id: id, kind: kind, value: value)
        if kind == .resistor || kind == .pot { p.ohms = parseOhms(value) }
        if kind == .led {
            let col = [mp.c, mp.x].map { ($0 ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }.compactMap { LedColour(rawValue: $0) }.first
            p.colour = col ?? .red
        }
        if kind == .capacitor || kind == .ecap {
            p.farads = parseFarads(value)
            let r = parseVolts(value)
            if r != 0 && !r.isNaN { p.volts = r }
        }
        if kind == .battery {
            var bv = parseVolts(value)
            if bv == 0 || bv.isNaN { bv = jsParseFloat(value) }
            p.volts = bv > 0 && bv <= 48 ? bv : volts
        }
        if kind == .regulator {
            if let m = rxMatch(#"78(\d\d)"#, value), let dd = m[1] { p.volts = jsNumber(dd) }
            else if rxTest(#"1117|3v3|3\.3"#, value, ci: true) { p.volts = 3.3 }
        }
        if kind == .board { p.board = boardOf(value) }
        parts.append(p)
    }
    let byId = Dictionary(parts.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
    var groundNet: [String] = []
    var nets: [[String]] = []
    for n in d.nets {
        var pins: [String] = []
        var hasGround = false
        for ref in n {
            let s = ref.trimmingCharacters(in: .whitespacesAndNewlines)
            let dot = s.firstIndex(of: ".")
            let split = dot.map { $0 > s.startIndex } ?? false
            let id = cleanId(split ? String(s[..<dot!]) : s)
            let pin = split ? String(s[s.index(after: dot!)...]) : ""
            if grounds.contains(id) { hasGround = true; continue }
            guard let p = byId[id] else { continue }
            let ref2 = p.id + "." + canonPin(p.kind, pin.isEmpty ? "1" : pin)
            if !pins.contains(ref2) { pins.append(ref2) }
        }
        if hasGround { groundNet.append(contentsOf: pins) } else if !pins.isEmpty { nets.append(pins) }
    }
    if !groundNet.isEmpty { nets.append(uniq(groundNet)) }
    let unclear = Array(d.u.map { String($0.prefix(120)) }.filter { !$0.isEmpty }.prefix(8))
    return Netlist(volts: volts, parts: parts, nets: mergeNets(nets), unclear: unclear)
}

/// Joins nets that share a pin: one wire drawn as two pieces is still one wire.
func mergeNets(_ nets: [[String]]) -> [[String]] {
    var out: [[String]] = []
    for n in nets {
        let hits = out.indices.filter { i in out[i].contains { n.contains($0) } }
        let merged = uniq(hits.flatMap { out[$0] } + n)
        for i in hits.reversed() { out.remove(at: i) }
        out.append(merged)
    }
    return out
}

/// The part a reference names: "R1" in "R1.2".
func partOf(_ ref: String) -> String {
    if let dot = ref.firstIndex(of: ".") { return String(ref[..<dot]) }
    return String(ref.dropLast())
}

/// The pin a reference names: "2" in "R1.2".
func pinOf(_ ref: String) -> String {
    if let dot = ref.firstIndex(of: ".") { return String(ref[ref.index(after: dot)...]) }
    return ref
}

/// The net a pin sits on, or -1 when it is not wired to anything.
func netIndex(_ n: Netlist, _ ref: String) -> Int { n.nets.firstIndex { $0.contains(ref) } ?? -1 }

/// The pins of a part: its fixed pins, or for a labelled part every pin the wiring names.
func pinsOf(_ n: Netlist, _ p: NetPart) -> [String] {
    if let fixed = p.kind.info.pins { return fixed }
    return uniq(n.nets.flatMap { $0 }.filter { partOf($0) == p.id }.map(pinOf))
}

/// When the netlist is one plain loop of a battery, resistors, LEDs and buttons, the one-loop
/// Circuit for it, so it gets the original board and steps. Otherwise nil.
func toChain(_ n: Netlist) -> Circuit? {
    let simple: Set<NetKind> = [.battery, .resistor, .led, .button]
    let bats = n.parts.filter { $0.kind == .battery }
    if bats.count != 1 || n.parts.contains(where: { !simple.contains($0.kind) }) { return nil }
    if n.nets.contains(where: { $0.count != 2 }) { return nil }
    let bat = bats[0]
    var chain: [Part] = []
    var seen: Set<String> = [bat.id]
    var at = bat.id + ".+"
    for _ in 0...n.parts.count {
        guard let net = n.nets.first(where: { $0.contains(at) }), let next = net.first(where: { $0 != at }) else { return nil }
        let id = partOf(next), pin = pinOf(next)
        if id == bat.id {
            if pin != "-" { return nil }
            return seen.count == n.parts.count ? Circuit(volts: bat.volts ?? n.volts, chain: chain) : nil
        }
        if seen.contains(id) { return nil }
        seen.insert(id)
        guard let p = n.parts.first(where: { $0.id == id }) else { return nil }
        switch p.kind {
        case .resistor: chain.append(.resistor(ohms: p.ohms ?? 0))
        case .led: chain.append(.led(colour: p.colour ?? .red, forward: pin == "A"))
        default: chain.append(.button)
        }
        guard let other = p.kind.info.pins?.first(where: { $0 != pin }) else { return nil }
        at = id + "." + other
    }
    return nil
}

/// A short human name for a part: "R1 (390 Ω resistor)", "the Raspberry Pi".
func partName(_ p: NetPart) -> String {
    if p.kind == .board { return p.boardInfo.name == "board" ? (p.value.isEmpty ? "the board" : p.value) : p.boardInfo.name }
    let what = p.kind == .led ? (p.colour ?? .red).rawValue + " LED" : p.kind.info.name
    if p.value.isEmpty || p.kind == .led { return p.id + " (" + what + ")" }
    return p.id + " (" + valueAndKind(p.value, what) + ")"
}

/// A value with its kind: "2N2222 NPN transistor", "SG90 servo" (already named), "555 timer" (the value is
/// part of the kind's name).
func valueAndKind(_ value: String, _ kind: String) -> String {
    let v = value.trimmingCharacters(in: .whitespaces), lv = v.lowercased(), lk = kind.lowercased()
    if v.isEmpty { return kind }
    if lk.contains(lv) { return kind }
    if let last = lk.split(separator: " ").last, lv.contains(last) { return v }
    return v + " " + kind
}

/// The circuit with one two-legged part turned round (an LED, a diode, an electrolytic capacitor):
/// its two legs swap wires. Used by the "Turn it round" button; the drawing itself is not changed.
func turnRound(_ n: Netlist, _ id: String) -> Netlist {
    guard let p = n.parts.first(where: { $0.id == id }), let pins = p.kind.info.pins, pins.count == 2 else { return n }
    let a = id + "." + pins[0], b = id + "." + pins[1]
    var out = n
    out.nets = n.nets.map { net in net.map { $0 == a ? b : $0 == b ? a : $0 } }
    return out
}

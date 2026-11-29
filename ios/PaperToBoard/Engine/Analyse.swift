/* The safety check for any circuit, ported from src/engine/analyse.ts. Plain code: the solver's
   numbers where it can stand behind them, and rules for the mistakes beginners make most often where
   numbers cannot reach (a missing base resistor, 5 V on a 3.3 V pin, a motor on a pin, grounds not
   joined). Whatever it cannot judge from a drawing, it says so. The model never takes part in this. */
import Foundation

struct Finding: Sendable {
    let level: Level; let title: String; let detail: String; let parts: [String]
    /// A part drawn the wrong way round: the screen offers to turn it round.
    var flip: String? = nil
    /// The change that puts this right, when plain code can make it safely (see Fix.swift).
    var fix: NetFix? = nil
}

/// One pin of a part a fix adds: its own pin, and a pin already in the circuit it is wired to.
struct FixPin: Hashable, Sendable { let own: String; let ref: String }

/// One change to a netlist, as src/engine/analyse.ts's NetFix. `series` puts a new resistor between a
/// pin and the wire it is on; `add` puts a new part between existing wires; `value` changes a
/// resistor; `join` wires two pins together.
enum NetFix: Hashable, Sendable {
    case flip(id: String)
    case series(at: String, ohms: Double)
    case add(kind: NetKind, value: String, ohms: Double? = nil, pins: [FixPin], across: String? = nil)
    case value(id: String, ohms: Double)
    case join(a: String, b: String)
}

struct NetVerdict {
    var level: Level
    var word: String
    var title: String
    var detail: String
    var findings: [Finding]
    /// The findings to list under the headline: all of them, less the one the headline already gives in full.
    var listed: [Finding] = []
    var nums: [(String, String)]
    /// What the check could not judge, in plain sentences.
    var cannot: [String]
    var notes: [String]
    var solution: Solution
}

private func mA(_ a: Double) -> String { num(abs(a) * 1000, abs(a) < 0.01 ? 1 : 0) + " mA" }
private let unmodelled: Set<NetKind> = [.ldr, .thermistor, .buzzer, .motor, .speaker, .npn, .pnp, .nmos, .pmos, .opamp, .timer555, .logic, .relay, .servo, .module, .other]
private let transistors: Set<NetKind> = [.npn, .pnp, .nmos, .pmos]

func analyse(_ n: Netlist) -> NetVerdict {
    let s = solve(n)
    var f: [Finding] = []
    var cannot: [String] = []
    var notes: [String] = []
    let byId = Dictionary(n.parts.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
    func net(_ p: NetPart, _ pin: String) -> Int { netIndex(n, p.id + "." + pin) }
    func netParts(_ ni: Int) -> [(p: NetPart, pin: String)] {
        ni < 0 ? [] : n.nets[ni].compactMap { r in byId[partOf(r)].map { (p: $0, pin: pinOf(r)) } }
    }
    let boardParts = n.parts.filter { $0.kind == .board }
    let bats = n.parts.filter { $0.kind == .battery }
    func add(_ level: Level, _ title: String, _ detail: String, _ parts: String...) { f.append(Finding(level: level, title: title, detail: detail, parts: parts)) }
    func fixIt(_ fix: NetFix) { f[f.count - 1].fix = fix }
    func boardPinOf(_ b: NetPart, _ pin: String) -> BoardPin { boardPin(b.board ?? .other, pin) }
    func boardNets(_ b: NetPart, _ role: PinRole) -> [Int] {
        n.nets.indices.filter { i in n.nets[i].contains { partOf($0) == b.id && boardPinOf(b, pinOf($0)).role == role } }
    }
    /// The board's GND pin as wired, or its plain GND pin when none is wired.
    func gndRef(_ b: NetPart) -> String {
        let g = boardNets(b, .gnd)
        guard let first = g.first else { return b.id + ".GND" }
        return n.nets[first].first { partOf($0) == b.id } ?? n.nets[first][0]
    }
    /// The one resistor wired in series with a two-legged part: it shares a wire with nothing else.
    func seriesR(_ p: NetPart) -> NetPart? {
        for pin in p.kind.info.pins ?? [] {
            let k = net(p, pin)
            if k < 0 || n.nets[k].count != 2 { continue }
            if let other = byId[partOf(n.nets[k].first { partOf($0) != p.id } ?? "")], other.kind == .resistor, (other.ohms ?? 0) > 0 { return other }
        }
        return nil
    }
    func resize(_ d: NetPart, _ I: Double) {
        guard let r = seriesR(d) else { return }
        let want = nextE12(max(10, abs(I) * r.ohms! / targetAmps))
        if want != r.ohms { fixIt(.value(id: r.id, ohms: want)) }
    }
    func onAnyNet(_ id: String) -> Bool { n.nets.contains { w in w.contains { partOf($0) == id } } }

    if n.parts.isEmpty {
        return NetVerdict(level: .wait, word: "WAITING", title: "Nothing read yet", detail: "Draw or photograph a circuit and the check runs on what is read.",
                          findings: [], nums: [], cannot: [], notes: [], solution: s)
    }

    /* Power */
    let regs = n.parts.filter { $0.kind == .regulator }
    if bats.isEmpty && boardParts.isEmpty && regs.isEmpty { add(.warn, "No power source is drawn", "Add a battery or a supply so the check can work out the currents.") }

    /* Shorts: a source's two sides on one wire, directly or through a switch. */
    func unionBySwitch(_ a: Int, _ b: Int) -> Bool {
        var seen: Set<Int> = [a]
        var queue = [a]
        while let k = queue.popLast() {
            if k == b { return true }
            for p in n.parts where p.kind == .button || p.kind == .toggle {
                let x = net(p, "1"), y = net(p, "2")
                for (u, v) in [(x, y), (y, x)] where u == k && v >= 0 && !seen.contains(v) { seen.insert(v); queue.append(v) }
            }
        }
        return false
    }
    for b in bats {
        let a = net(b, "+"), m = net(b, "-")
        if a >= 0 && a == m { add(.stop, "The battery is shorted", "A wire joins its + and − directly. It pushes as much current as it can, and the wires and battery get hot.", b.id) }
        else if a >= 0 && m >= 0 && unionBySwitch(a, m) { add(.stop, "Closing the switch would short the battery", "With nothing to resist it, the battery pushes as much current as it can through the switch.", b.id) }
    }
    for b in boardParts {
        let g = boardNets(b, .gnd)
        for role in [PinRole.v5, .v3] {
            for k in boardNets(b, role) where g.contains(k) {
                add(.stop, "The " + b.boardInfo.name + "'s " + (role == .v5 ? "5V" : "3V3") + " pin is wired to GND", "That is a short across its power supply. It can shut the board down or damage it.", b.id)
            }
        }
    }

    /* Legs that go nowhere. */
    for p in n.parts {
        guard let pins = p.kind.info.pins else { continue }
        let loose = pins.filter { pin in let k = net(p, pin); return k < 0 || n.nets[k].count < 2 }
        if loose.isEmpty { continue }
        if p.kind == .opamp && loose.allSatisfy({ $0 == "V+" || $0 == "V-" }) {
            notes.append("The op-amp's power pins are not drawn. Most diagrams leave them out, but on the board V+ and V− must be connected.")
            continue
        }
        if p.kind == .timer555 {
            if loose.contains("1") || loose.contains("8") { add(.stop, "The 555 has no power", "Pin 8 goes to + and pin 1 to −. Without both, the chip does nothing.", p.id) }
            if loose.contains("4") {
                add(.warn, "The 555's pin 4 (reset) is not connected", "Tie pin 4 to + or the chip may not run.", p.id)
                if !loose.contains("8") { fixIt(.join(a: p.id + ".4", b: p.id + ".8")) }
            }
            if loose.contains("5") { notes.append("The 555's pin 5 is not connected. That is usual; some designs add a 10 nF capacitor from pin 5 to − for steadier timing.") }
            continue
        }
        if p.kind == .pot && loose.count == 1 { continue }
        if p.kind == .servo { continue }
        if transistors.contains(p.kind) {
            let out = loose.filter { $0 != "B" && $0 != "G" }
            if !out.isEmpty {
                let bipolar = p.kind == .npn || p.kind == .pnp
                add(.warn, partName(p) + ": pin " + out.joined(separator: ", ") + " goes nowhere",
                    "A transistor needs all three legs wired: the " + (bipolar ? "collector to the load and the emitter to " + (p.kind == .npn ? "−" : "+") : "drain to the load and the source to " + (p.kind == .nmos ? "−" : "+")) + ".", p.id)
            }
            continue
        }
        let what = pins.count == 2 ? "one leg" : "pin " + loose.joined(separator: ", ")
        add(.warn, partName(p) + ": " + (loose.count == pins.count ? "not connected" : what + " goes nowhere"), "Every leg must be wired into the circuit, or no current flows through it.", p.id)
    }

    /* LEDs */
    let leds = n.parts.filter { $0.kind == .led }
    for d in leds {
        let a = net(d, "A"), k = net(d, "K")
        if a < 0 || k < 0 { continue }
        if !s.known.contains(d.id) { continue }
        let I = s.amps[d.id] ?? 0, vf = diodeVf(d)
        if s.on.contains(d.id) {
            if I > 0.03 {
                let direct = s.fixed.contains(a) && s.fixed.contains(k)
                let pick = nextE12(max(10, (s.volts[a] - s.volts[k] - vf) / targetAmps))
                add(.stop, direct ? partName(d) + " has no resistor" : "Too much current through " + partName(d) + ": " + mA(I),
                    direct ? "It sits straight across the supply. An LED cannot limit its own current, so it takes far more than the 20 mA it is made for and burns out. Put a resistor in series, about " + fmtOhms(pick) + "."
                        : "LEDs are made for about 20 mA. At " + mA(I) + " it overheats and fails. A bigger resistor in series with it fixes this.", d.id)
                if direct { fixIt(.series(at: d.id + ".A", ohms: pick)) } else { resize(d, I) }
            } else if I > 0.0205 { add(.warn, partName(d) + " runs a little over 20 mA (" + mA(I) + ")", "It will work, but runs hot and will not last as long. A slightly bigger resistor fixes it.", d.id); resize(d, I) }
            else if I < 0.001 { add(.warn, partName(d) + " will be very dim (" + mA(I) + ")", "Under 1 mA an LED barely glows. A smaller resistor gives normal brightness.", d.id); resize(d, I) }
        } else if s.volts[k] - s.volts[a] > 0.5 {
            add(.stop, partName(d) + " is the wrong way round", "An LED only lets current through one way, so it will not light. Its long leg (the flat side of the triangle) should face the + side.", d.id)
            f[f.count - 1].flip = d.id; fixIt(.flip(id: d.id))
        } else if s.fixed.count > 1 {
            add(.warn, partName(d) + " will not light", "There is not enough voltage across it: it needs about " + fmtV(vf) + ".", d.id)
        }
    }
    /* A plain diode pointing against the current. Across a coil (a flyback diode) that is its job,
       and the coil still draws current; but if nothing at all can flow, it blocks the circuit. */
    let drawn = s.sourceAmps.reduce(0.0) { $0 + abs($1.amps) }
    for d in n.parts where d.kind == .diode {
        let a = net(d, "A"), k = net(d, "K")
        if a < 0 || k < 0 || s.on.contains(d.id) || s.uncertain.contains(a) || s.uncertain.contains(k) { continue }
        guard s.volts.indices.contains(a), s.volts.indices.contains(k) else { continue }
        if s.volts[k] - s.volts[a] > 0.5 && drawn < 1e-4 {
            add(.stop, partName(d) + " is the wrong way round", "A diode only lets current through one way, and this one points against it, so no current flows and nothing in the circuit works. Its triangle should point away from the + side. If you meant an LED, draw its two small arrows, or write LED beside it.", d.id)
            f[f.count - 1].flip = d.id; fixIt(.flip(id: d.id))
        }
    }
    /* Two LEDs side by side sharing one resistor: the brighter one takes the current. */
    for i in leds.indices {
        for j in leds.indices where j > i {
            let x = leds[i], y = leds[j]
            if net(x, "A") >= 0 && net(x, "A") == net(y, "A") && net(x, "K") == net(y, "K") {
                add(.warn, partName(x) + " and " + partName(y) + " share one resistor", "LEDs side by side rarely share current evenly; one can take most of it. Give each LED its own resistor.", x.id, y.id)
            }
        }
    }

    /* Resistors */
    for r in n.parts where r.kind == .resistor {
        if !((r.ohms ?? 0) > 0) { add(.warn, partName(r) + " has no value written", "Write its value beside it (for example 390 or 4k7), or tap it above and type it, so the check can work out the currents.", r.id); continue }
        if r.chosen { notes.append(chosenNetNote(n, r)) }
        let P = s.watts[r.id] ?? 0
        if s.known.contains(r.id) && P > kitWatts { add(.stop, partName(r) + " would get hot", "It would turn " + num(P) + " W into heat, more than the 0.25 W a kit resistor can take.", r.id) }
    }

    /* Capacitors */
    for c in n.parts where c.kind == .ecap || c.kind == .capacitor {
        let a = net(c, c.kind == .ecap ? "+" : "1"), b = net(c, c.kind == .ecap ? "-" : "2")
        if a < 0 || b < 0 { continue }
        let certain = !s.uncertain.contains(a) && !s.uncertain.contains(b)
        let across = s.volts[a] - s.volts[b]
        if c.kind == .ecap && certain && across < -0.5 {
            add(.stop, partName(c) + " is the wrong way round", "An electrolytic capacitor must have its + leg on the higher voltage. Backwards, it can swell or burst. The stripe on its side marks the − leg.", c.id)
            f[f.count - 1].flip = c.id; fixIt(.flip(id: c.id))
        }
        let peak = certain ? abs(across) : ([n.volts] + bats.map { $0.volts ?? 0 }).max()!
        if let rated = c.volts, rated != 0, !rated.isNaN, peak > rated {
            add(.stop, partName(c) + " is rated below the voltage it sees", "It is rated " + fmtV(rated) + " and sees about " + fmtV(peak) + ". Use one rated at least " + fmtV((peak * 1.5).rounded(.up)) + ".", c.id)
        }
    }

    /* Boards: pin voltages, pin currents, what a pin may drive. */
    for b in boardParts {
        let info = b.boardInfo
        let gndNets = boardNets(b, .gnd)
        for (ni, wire) in n.nets.enumerated() {
            for r in wire where partOf(r) == b.id {
                let bp = boardPinOf(b, pinOf(r))
                if bp.role != .gpio { continue }
                let label = bp.name + (bp.phys.map { " (pin \($0))" } ?? "")
                let others = netParts(ni).filter { $0.p.id != b.id }
                // 5 V on a 3.3 V pin.
                if !info.tolerant5v {
                    let direct = others.contains { x in
                        (x.p.kind == .battery && x.pin == "+" && (x.p.volts ?? n.volts) > 3.6)
                            || (x.p.kind == .board && [PinRole.v5, .vin].contains(boardPinOf(x.p, x.pin).role))
                            || (x.p.kind == .regulator && x.pin == "OUT" && (x.p.volts ?? 5) > 3.6)
                    }
                    let held = s.fixed.contains(ni) && s.volts[ni] - (gndNets.isEmpty ? 0 : s.volts[gndNets[0]]) > 3.6 && !s.outputs.contains(r)
                    if direct || held {
                        add(.stop, label + " gets more than 3.3 V", "The " + info.name + "'s pins work at 3.3 V and are not made for 5 V. Higher voltage on a pin can damage the board for good. Use a voltage divider or a level shifter.", b.id)
                    }
                }
                // What an output pin drives.
                if let heavy = others.first(where: { [NetKind.motor, .relay, .speaker].contains($0.p.kind) || ($0.p.kind == .servo && $0.pin == "V") }) {
                    add(.stop, label + " is powering " + partName(heavy.p),
                        "A board pin gives a few milliamps; " + (heavy.p.kind == .servo ? "a servo's power wire" : "a " + heavy.p.kind.info.name) + " needs far more. Drive it through a transistor or a driver board, from its own supply.", b.id, heavy.p.id)
                }
                // Inputs with a button and no pull resistor float.
                if let btn = others.first(where: { $0.p.kind == .button || $0.p.kind == .toggle }), !others.contains(where: { $0.p.kind == .resistor || $0.p.kind == .pot }) {
                    add(.warn, label + " floats while " + partName(btn.p) + " is up",
                        "An input pin that is connected to nothing reads random values. Add a 10 kΩ resistor from the pin to GND (or to " + (info.logic == 5 ? "5V" : "3V3") + "), or turn on the board's internal pull-up in your code.", b.id, btn.p.id)
                    if !gndNets.contains(ni) { fixIt(.add(kind: .resistor, value: "10 kΩ", ohms: 10000, pins: [FixPin(own: "1", ref: r), FixPin(own: "2", ref: gndRef(b))])) }
                }
                // Current drawn from an output pin.
                if s.outputs.contains(r), let I = s.sourceAmp(r), abs(I) > info.pinMaxA {
                    let hard = abs(I) > info.pinMaxA * 2 || b.board != .arduino
                    add(hard ? .stop : .warn, label + " would supply " + mA(I), "A " + info.name + " pin should give no more than about " + mA(info.pinMaxA) + ". Raise the resistor, or switch the load with a transistor.", b.id)
                }
            }
        }
        // Grounds: a battery and a board on one circuit must share −/GND.
        for bat in bats {
            let m = net(bat, "-")
            let sharesSomething = onAnyNet(b.id) && m >= 0
            if sharesSomething && !gndNets.isEmpty && !gndNets.contains(m) {
                add(.warn, "The battery's − and the " + info.name + "'s GND are not joined", "With two supplies, the grounds must be wired together, or signals between them have nothing to measure against.", bat.id, b.id)
                fixIt(.join(a: bat.id + ".-", b: gndRef(b)))
            }
        }
        if gndNets.isEmpty && onAnyNet(b.id) {
            add(.warn, "The " + info.name + "'s GND is not connected", "Every circuit a board drives needs a wire back to one of its GND pins.", b.id)
            if bats.count == 1 { fixIt(.join(a: b.id + ".GND", b: bats[0].id + ".-")) }
        }
    }

    /* Servos */
    for sv in n.parts where sv.kind == .servo {
        let v = net(sv, "V"), g = net(sv, "G"), sig = net(sv, "S")
        if v < 0 || g < 0 { add(.stop, partName(sv) + " has no power", "A servo needs its red wire on 4.8 to 6 V and its brown or black wire on ground.", sv.id) }
        else {
            let onPins = netParts(v).filter { $0.p.kind == .board }.map { boardPinOf($0.p, $0.pin).role }
            if onPins.contains(.v3) { add(.warn, partName(sv) + " is powered from 3.3 V", "Most servos want 4.8 to 6 V. On 3.3 V it may twitch or not move at all.", sv.id) }
            else if onPins.contains(.v5) { notes.append("The servo takes its power from the board's 5V pin. A small servo such as an SG90 usually manages; a bigger one can pull the board's supply down as it moves, and needs its own 5 V supply with the grounds joined.") }
        }
        if sig >= 0 && g >= 0, let driver = netParts(sig).first(where: { $0.p.kind == .board }), !boardNets(driver.p, .gnd).contains(g) {
            add(.stop, "The servo's ground is not joined to the " + driver.p.boardInfo.name + "'s GND", "The signal wire needs a shared ground to mean anything. Wire the servo's brown or black wire to a GND pin as well as to its supply's −.", sv.id, driver.p.id)
            fixIt(.join(a: sv.id + ".G", b: gndRef(driver.p)))
        }
    }

    /* Transistors */
    for q in n.parts where transistors.contains(q.kind) {
        let bipolar = q.kind == .npn || q.kind == .pnp
        let ctl = net(q, bipolar ? "B" : "G")
        if ctl < 0 {
            add(.stop, partName(q) + ": the " + (bipolar ? "base" : "gate") + " is not connected", "Without a signal on its " + (bipolar ? "base" : "gate") + " the transistor never switches.", q.id)
            continue
        }
        let here = netParts(ctl).filter { $0.p.id != q.id }
        let hasR = here.contains { $0.p.kind == .resistor || $0.p.kind == .pot }
        if bipolar && !hasR && s.fixed.contains(ctl) {
            add(.stop, partName(q) + " needs a base resistor", "The base is wired straight to a supply or a pin. It would draw as much current as it can and burn out the transistor or the pin. Put about 1 kΩ between the pin and the base.", q.id)
            fixIt(.series(at: q.id + ".B", ohms: 1000))
        }
        if !bipolar && !hasR {
            add(.warn, partName(q) + ": no pull-down on the gate", "A MOSFET gate that floats can switch on by itself while the board starts up. Add a 10 kΩ resistor from the gate to the source.", q.id)
            fixIt(.add(kind: .resistor, value: "10 kΩ", ohms: 10000, pins: [FixPin(own: "1", ref: q.id + ".G"), FixPin(own: "2", ref: q.id + ".S")]))
        }
        // A motor or relay switched by a transistor needs a diode across it.
        let loadNet = net(q, bipolar ? "C" : "D")
        for ld in netParts(loadNet) where ld.p.kind == .motor || ld.p.kind == .relay {
            let ends = (ld.p.kind.info.pins ?? n.nets.flatMap { $0 }.filter { partOf($0) == ld.p.id }.map(pinOf)).map { net(ld.p, $0) }.filter { $0 >= 0 }
            let guarded = n.parts.contains { $0.kind == .diode && ends.contains(net($0, "A")) && ends.contains(net($0, "K")) }
            if !guarded {
                add(.warn, partName(ld.p) + " has no diode across it", "When the transistor switches it off, the coil kicks back a voltage spike that can kill the transistor. Put a diode such as a 1N4007 across it, its stripe towards +.", ld.p.id, q.id)
                // The end on the transistor is the − end when the transistor sits below the load (NPN, N-channel), the + end above it.
                let pins = (ld.p.kind.info.pins ?? n.nets.flatMap { $0 }.filter { partOf($0) == ld.p.id }.map(pinOf)).filter { net(ld.p, $0) >= 0 }
                if let atQ = pins.first(where: { net(ld.p, $0) == loadNet }), let far = pins.first(where: { net(ld.p, $0) != loadNet }) {
                    let low = q.kind == .npn || q.kind == .nmos
                    let (aPin, kPin) = low ? (atQ, far) : (far, atQ)
                    fixIt(.add(kind: .diode, value: "1N4007", pins: [FixPin(own: "A", ref: ld.p.id + "." + aPin), FixPin(own: "K", ref: ld.p.id + "." + kPin)], across: ld.p.id))
                }
            }
        }
    }

    /* Regulators */
    for r in regs {
        let i = net(r, "IN")
        if i >= 0 && s.fixed.contains(i), let rv = r.volts, rv != 0, !rv.isNaN {
            let g = net(r, "GND"), vin = s.volts[i] - (g >= 0 ? s.volts[g] : 0)
            if rxTest(#"78\d\d"#, r.value) && vin < rv + 2 {
                add(.warn, partName(r) + " needs more input voltage", "A " + r.value + " needs about " + fmtV(rv + 2) + " in to give a steady " + fmtV(rv) + " out. It gets " + fmtV(vin) + ".", r.id)
            }
        }
    }

    /* 555 astable: the timing from R1, R2 and C when the usual pattern is drawn. */
    for u in n.parts where u.kind == .timer555 {
        let p8 = net(u, "8"), p7 = net(u, "7"), p6 = net(u, "6"), p2 = net(u, "2"), p1 = net(u, "1")
        if p6 < 0 || p6 != p2 || p7 < 0 { continue }
        func between(_ x: Int, _ y: Int) -> NetPart? {
            n.parts.first { p in p.kind == .resistor && (p.ohms ?? 0) > 0 && ((net(p, "1") == x && net(p, "2") == y) || (net(p, "1") == y && net(p, "2") == x)) }
        }
        let ends = { (p: NetPart) in [net(p, "1"), net(p, "+"), net(p, "2"), net(p, "-")] }
        if let ra = between(p8, p7), let rb = between(p7, p6),
           let c = n.parts.first(where: { ($0.kind == .capacitor || $0.kind == .ecap) && ($0.farads ?? 0) > 0 && ends($0).contains(p6) && ends($0).contains(p1) }) {
            let fHz = 1.44 / ((ra.ohms! + 2 * rb.ohms!) * c.farads!)
            notes.append("The 555 is wired as a flasher (astable). With " + fmtOhms(ra.ohms!) + ", " + fmtOhms(rb.ohms!) + " and " + c.value + " it runs at about "
                         + (fHz >= 1 ? num(fHz, 1) + " times a second" : "once every " + num(1 / fHz, 1) + " seconds") + ": 1.44 ÷ ((R1 + 2 × R2) × C).")
        }
    }

    /* What the check could not judge. */
    let skipped = n.parts.filter { unmodelled.contains($0.kind) }
    if !skipped.isEmpty {
        let kinds = uniq(skipped.map { $0.kind.info.name })
        cannot.append("I check how the " + joinAnd(kinds) + (skipped.count > 1 ? " are" : " is") + " wired, but I do not work out the currents through " + (skipped.count > 1 ? "them" : "it") + " from a drawing.")
    }
    if n.parts.contains(where: { $0.kind == .opamp }) { cannot.append("An op-amp's gain and output depend on its datasheet and feedback; I do not calculate them.") }
    if n.parts.contains(where: { $0.kind == .logic || $0.kind == .module || $0.kind == .other }) { cannot.append("Chips and modules are checked for power and pin voltages only, not for what they do.") }
    if !boardParts.isEmpty { cannot.append("I cannot see your code. Output pins are checked as if switched on (high); inputs as wired.") }
    if !n.unclear.isEmpty { notes.append("The reader was unsure about: " + n.unclear.joined(separator: "; ") + ". Check those parts against your drawing.") }

    /* Numbers the solver can stand behind. */
    var nums: [(String, String)] = []
    for p in n.parts {
        guard s.known.contains(p.id), let I = s.amps[p.id] else { continue }
        if p.kind == .resistor, let o = p.ohms, o > 0 {
            nums.append((p.id + " " + fmtOhms(o), mA(I) + (abs(I) > 0.0005 ? " · " + num(s.watts[p.id] ?? 0, 3) + " W" : "")))
        } else if p.kind == .led {
            nums.append((p.id + " " + (p.colour ?? .red).rawValue + " LED", s.on.contains(p.id) ? mA(I) : "off"))
        }
    }
    for (label, I) in s.sourceAmps {
        let isBat = byId[label]?.kind == .battery
        if isBat || s.outputs.contains(label) {
            let b = byId[partOf(label)]
            let bp = b.flatMap { $0.kind == .board ? boardPin($0.board ?? .other, pinOf(label)) : nil }
            nums.append((isBat ? "From " + label : "From " + (bp.map { $0.name + ($0.phys.map { " (pin \($0))" } ?? "") } ?? label), mA(I)))
        }
    }

    /* The verdict: the worst finding decides. */
    let stops = f.filter { $0.level == .stop }, warns = f.filter { $0.level == .warn }
    let level: Level, word: String, title: String, detail: String
    if let first = stops.first {
        level = .stop; word = "STOP"; title = first.title
        detail = stops.count > 1 ? "\(stops.count) problems to fix before you build. The first is above; all are listed below." : first.detail
    } else if let first = warns.first {
        level = .warn; word = "CHECK"
        title = warns.count > 1 ? "\(warns.count) things to check before you build" : first.title
        detail = warns.count > 1 ? "None of them is dangerous on its own, but each can stop the circuit working." : first.detail
    } else {
        level = .go; word = "GO"; title = "Nothing wrong that I can check"
        detail = nums.isEmpty ? "The wiring follows the rules I know for these parts." : "The currents below are within what each part can take."
    }
    let firstStop = f.firstIndex { $0.level == .stop }
    let listed = stops.count == 1 ? f.enumerated().filter { $0.offset != firstStop }.map(\.element) : (stops.count > 1 || warns.count > 1 ? f : [])
    return NetVerdict(level: level, word: word, title: title, detail: detail, findings: f, listed: listed, nums: nums, cannot: cannot, notes: notes, solution: s)
}

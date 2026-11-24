/* The circuit solver, ported from src/engine/solve.ts: modified nodal analysis, the method circuit
   simulators use, for the parts whose behaviour plain arithmetic can pin down. Batteries, a board's
   power pins and its output pins are voltage sources; resistors, potentiometers and closed switches
   conduct; an LED or diode is either off (open) or on (its forward voltage plus a little resistance),
   found by trying and re-trying; capacitors carry no steady current. Transistors, chips, motors,
   sensors and modules are not modelled: their wires are marked uncertain, and so is anything whose
   voltage depends on them, so no number is shown that the solver cannot stand behind. */
import Foundation

struct Solution {
    /// Voltage of each net against the reference (the battery's − or the board's GND).
    var volts: [Double]
    /// Current through each part, in amps, entering by its first pin (1, A or +).
    var amps: [String: Double]
    /// Heat in each resistor, in watts.
    var watts: [String: Double]
    /// LEDs and diodes found conducting.
    var on: Set<String>
    /// Parts whose numbers the solver can stand behind.
    var known: Set<String>
    /// Nets whose voltage depends on a part the solver does not model.
    var uncertain: Set<Int>
    /// Current drawn from each source, keyed by a label such as "B1" or "PI.GPIO18", in the order found.
    var sourceAmps: [(label: String, amps: Double)]
    /// Nets held at a fixed voltage by a source.
    var fixed: Set<Int>
    /// Output pins treated as switched on, for the note on the page.
    var outputs: [String]

    func sourceAmp(_ label: String) -> Double? { sourceAmps.first { $0.label == label }?.amps }
}

private let rOn = 0.5, rSwitch = 0.05, gMin = 1e-9

func diodeVf(_ p: NetPart) -> Double { p.kind == .led ? forwardVolts[p.colour ?? .red] ?? 2 : 0.7 }

private struct VSrc { let label: String; let a: Int; let b: Int; let v: Double; var part: String? = nil }
private struct Conductor { let id: String; let a: Int; let b: Int; let g: Double; var base: String { id.hasSuffix(":w") ? String(id.dropLast(2)) : id } }
private struct DiodeAt { let p: NetPart; let a: Int; let k: Int; let vf: Double }

/// Solves A x = b by Gaussian elimination with partial pivoting; nil if singular.
func gauss(_ A: [[Double]], _ b: [Double]) -> [Double]? {
    let n = b.count
    var M = A.enumerated().map { i, row in row + [b[i]] }
    for c in 0..<n {
        var p = c
        for r in (c + 1)..<max(c + 1, n) where abs(M[r][c]) > abs(M[p][c]) { p = r }
        if abs(M[p][c]) < 1e-15 { return nil }
        M.swapAt(c, p)
        for r in 0..<n where r != c {
            let f = M[r][c] / M[c][c]
            if f != 0 && !f.isNaN { for k in c...n { M[r][k] -= f * M[c][k] } }
        }
    }
    return M.enumerated().map { i, row in row[n] / row[i] }
}

/// A board's output pins: GPIO pins not wired to a button or switch (those are inputs).
private func isOutput(_ n: Netlist, _ ref: String) -> Bool {
    let ni = netIndex(n, ref)
    if ni < 0 { return false }
    return !n.nets[ni].contains { r in
        guard let p = n.parts.first(where: { $0.id == partOf(r) }) else { return false }
        return p.kind == .button || p.kind == .toggle
    }
}

func solve(_ n: Netlist) -> Solution {
    let N = n.nets.count
    func at(_ p: NetPart, _ pin: String) -> Int { netIndex(n, p.id + "." + pin) }
    var sources: [VSrc] = []
    var outputs: [String] = []
    var unknownTouch = Set<Int>()
    var conductors: [Conductor] = []
    var diodes: [DiodeAt] = []
    var gpios: [VSrc] = []

    for p in n.parts {
        switch p.kind {
        case .battery:
            let a = at(p, "+"), b = at(p, "-")
            if a >= 0 && b >= 0 { sources.append(VSrc(label: p.id, a: a, b: b, v: p.volts ?? n.volts, part: p.id)) }
        case .board:
            let kind = p.board ?? .other, info = p.boardInfo
            let refs = n.nets.flatMap { $0 }.filter { $0.hasPrefix(p.id + ".") }
            let gnd = refs.first { boardPin(kind, String($0.dropFirst(p.id.count + 1))).role == .gnd }
            let g = gnd.map { netIndex(n, $0) } ?? -1
            for r in refs {
                let bp = boardPin(kind, String(r.dropFirst(p.id.count + 1))), ni = netIndex(n, r)
                if g < 0 || ni == g { if bp.role != .gnd { unknownTouch.insert(ni) }; continue }
                if bp.role == .v5 { sources.append(VSrc(label: r, a: ni, b: g, v: 5)) }
                else if bp.role == .v3 { sources.append(VSrc(label: r, a: ni, b: g, v: 3.3)) }
                else if bp.role == .gpio && isOutput(n, r) { gpios.append(VSrc(label: r, a: ni, b: g, v: info.logic)) }
                else if bp.role != .gnd { unknownTouch.insert(ni) }
            }
        case .regulator:
            let i = at(p, "IN"), o = at(p, "OUT"), g = at(p, "GND")
            if o >= 0 && g >= 0, let v = p.volts, v != 0, !v.isNaN { sources.append(VSrc(label: p.id, a: o, b: g, v: v, part: p.id)) }
            else if o >= 0 { unknownTouch.insert(o) }
            if i >= 0 { unknownTouch.insert(i) }
        case .resistor:
            let a = at(p, "1"), b = at(p, "2")
            if a >= 0 && b >= 0 && (p.ohms ?? 0) > 0 { conductors.append(Conductor(id: p.id, a: a, b: b, g: 1 / p.ohms!)) }
            else if a >= 0 && b >= 0 { unknownTouch.insert(a); unknownTouch.insert(b) }
        case .pot:
            let a = at(p, "1"), w = at(p, "W"), b = at(p, "2"), R = p.ohms ?? 0
            if R > 0 && a >= 0 && b >= 0 {
                if w >= 0 {
                    conductors.append(Conductor(id: p.id, a: a, b: w, g: 2 / R))
                    conductors.append(Conductor(id: p.id + ":w", a: w, b: b, g: 2 / R))
                } else { conductors.append(Conductor(id: p.id, a: a, b: b, g: 1 / R)) }
            } else { for x in [a, w, b] where x >= 0 { unknownTouch.insert(x) } }
        case .button, .toggle:
            let a = at(p, "1"), b = at(p, "2")
            if a >= 0 && b >= 0 { conductors.append(Conductor(id: p.id, a: a, b: b, g: 1 / rSwitch)) }
        case .led, .diode, .zener:
            let a = at(p, "A"), k = at(p, "K")
            if a >= 0 && k >= 0 { diodes.append(DiodeAt(p: p, a: a, k: k, vf: diodeVf(p))) }
        case .capacitor, .ecap:
            break
        default:
            for pin in p.kind.info.pins ?? [] { let x = at(p, pin); if x >= 0 { unknownTouch.insert(x) } }
            if p.kind.info.pins == nil {
                for (i, net) in n.nets.enumerated() where net.contains(where: { $0.hasPrefix(p.id + ".") }) { unknownTouch.insert(i) }
            }
        }
    }

    // Output pins last, and only where nothing else already holds the wire: two sources on one wire is a
    // clash the rules report, not something to solve.
    var held = Set(sources.map(\.a))
    for gp in gpios {
        if held.contains(gp.a) { unknownTouch.insert(gp.a); continue }
        sources.append(gp); outputs.append(gp.label); held.insert(gp.a)
    }

    // The reference: the first battery's −, or a board's GND.
    let firstBat = sources.first { s in s.part != nil && n.parts.first(where: { $0.id == s.part })?.kind == .battery }
    let ref = firstBat?.b ?? sources.first?.b ?? 0

    // Nets held by sources: the reference, and anything a chain of sources ties to it.
    var fixed: Set<Int> = [ref]
    var changed = true
    while changed {
        changed = false
        for s in sources {
            if fixed.contains(s.a) && !fixed.contains(s.b) { fixed.insert(s.b); changed = true }
            if fixed.contains(s.b) && !fixed.contains(s.a) { fixed.insert(s.a); changed = true }
        }
    }
    for s in sources { fixed.insert(s.a); fixed.insert(s.b) }

    var on = Set(diodes.map(\.p.id))
    if N == 0 {
        return Solution(volts: [], amps: [:], watts: [:], on: [], known: [], uncertain: [], sourceAmps: [], fixed: fixed, outputs: outputs)
    }
    for _ in 0..<24 {
        var vs = sources
        var extra: [Conductor] = []
        var nodes = N
        for d in diodes where on.contains(d.p.id) {
            let mid = nodes; nodes += 1
            vs.append(VSrc(label: d.p.id, a: d.a, b: mid, v: d.vf, part: d.p.id))
            extra.append(Conductor(id: d.p.id, a: mid, b: d.k, g: 1 / rOn))
        }
        func idx(_ node: Int) -> Int { node == ref ? -1 : node < ref ? node : node - 1 }
        let size = nodes - 1 + vs.count
        var A = Array(repeating: Array(repeating: 0.0, count: max(0, size)), count: max(0, size))
        var b = Array(repeating: 0.0, count: max(0, size))
        for k in 0..<nodes { let i = idx(k); if i >= 0 { A[i][i] += gMin } }
        for c in conductors + extra {
            let i = idx(c.a), j = idx(c.b)
            if i >= 0 { A[i][i] += c.g }
            if j >= 0 { A[j][j] += c.g }
            if i >= 0 && j >= 0 { A[i][j] -= c.g; A[j][i] -= c.g }
        }
        for (m, s) in vs.enumerated() {
            let row = nodes - 1 + m, i = idx(s.a), j = idx(s.b)
            if i >= 0 { A[i][row] += 1; A[row][i] += 1 }
            if j >= 0 { A[j][row] -= 1; A[row][j] -= 1 }
            b[row] = s.v
        }
        guard let x = size > 0 ? gauss(A, b) : [] else { break }
        func V(_ k: Int) -> Double { k == ref ? 0 : x[idx(k)] }
        var flipped = false
        for d in diodes {
            if on.contains(d.p.id) {
                // The source's unknown is the current entering its + side: for an LED, the current it conducts.
                let m = vs.firstIndex { $0.label == d.p.id }!
                if x[nodes - 1 + m] < -1e-9 { on.remove(d.p.id); flipped = true }
            } else if V(d.a) - V(d.k) > d.vf { on.insert(d.p.id); flipped = true }
        }
        if flipped { continue }

        let volts = (0..<N).map(V)
        var amps: [String: Double] = [:], watts: [String: Double] = [:]
        var sourceAmps: [(label: String, amps: Double)] = []
        for c in conductors {
            let i = (volts[c.a] - volts[c.b]) * c.g
            if !c.id.hasSuffix(":w") { amps[c.base] = i }
            watts[c.base, default: 0] += i * i / c.g
        }
        for d in diodes {
            if on.contains(d.p.id) { let m = vs.firstIndex { $0.label == d.p.id }!; amps[d.p.id] = x[nodes - 1 + m] }
            else { amps[d.p.id] = 0 }
        }
        for (m, s) in sources.enumerated() {
            let a = -x[nodes - 1 + m]
            if let k = sourceAmps.firstIndex(where: { $0.label == s.label }) { sourceAmps[k].amps = a } else { sourceAmps.append((s.label, a)) }
        }

        // Uncertainty: nets touched by unmodelled parts, spread through anything that conducts, stopping at fixed nets.
        var uncertain = Set(unknownTouch.filter { !fixed.contains($0) })
        let links = conductors.map { ($0.a, $0.b) } + diodes.map { ($0.a, $0.k) }
        var spreading = true
        while spreading {
            spreading = false
            for (a, b2) in links {
                if uncertain.contains(a) && !fixed.contains(b2) && !uncertain.contains(b2) { uncertain.insert(b2); spreading = true }
                if uncertain.contains(b2) && !fixed.contains(a) && !uncertain.contains(a) { uncertain.insert(a); spreading = true }
            }
        }
        var known = Set<String>()
        for c in conductors where !uncertain.contains(c.a) && !uncertain.contains(c.b) { known.insert(c.base) }
        for d in diodes where !uncertain.contains(d.a) && !uncertain.contains(d.k) { known.insert(d.p.id) }
        // A source's current is known only when everything wired to its + side is known.
        for s in sources {
            let feeds = conductors.filter { $0.a == s.a || $0.b == s.a }.map(\.base) + diodes.filter { $0.a == s.a || $0.k == s.a }.map(\.p.id)
            if uncertain.contains(s.a) || uncertain.contains(s.b) || unknownTouch.contains(s.a) || feeds.contains(where: { !known.contains($0) }) {
                sourceAmps.removeAll { $0.label == s.label }
            }
        }
        return Solution(volts: volts, amps: amps, watts: watts, on: on, known: known, uncertain: uncertain, sourceAmps: sourceAmps, fixed: fixed, outputs: outputs)
    }
    return Solution(volts: Array(repeating: 0, count: N), amps: [:], watts: [:], on: [], known: [], uncertain: Set(0..<N), sourceAmps: [], fixed: fixed, outputs: outputs)
}

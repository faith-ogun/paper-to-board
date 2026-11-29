/* "Fix it for me", ported from src/engine/fix.ts. Plain code applies every fix the safety check names
   (Analyse.swift gives each finding that has one a NetFix), checks again, and repeats until nothing
   fixable is left. The model takes no part: the same rules that found a problem make its fix, so the
   fixed circuit always passes them. What code cannot fix safely (a short, a pin given 5 V, a part with
   a leg going nowhere) is left for the person, and listed. The words are the web's, held to the same
   expected strings by FixTests.swift. */
import Foundation

struct Change: Equatable, Sendable {
    /// What was done, in plain words: "Added R2, a 1 kΩ resistor, between Arduino pin 9 and Q1's base (B)."
    let text: String
    /// The problem it fixes: the finding's title.
    let why: String
    /// The parts this change added or changed.
    let ids: [String]
}

struct Fixed {
    var net: Netlist
    var changes: [Change]
    /// Parts the fixes added, and parts they changed (turned round, a new value), for the diagram.
    var added: [String]
    var changed: [String]
    var verdict: NetVerdict
    /// What is still wrong after every fix code can make.
    var left: [Finding]
}

/// The next free id for a new part of this kind: R2 after R1, D1 when there is no D yet.
func newId(_ n: Netlist, _ kind: NetKind) -> String {
    let pre = kind.info.prefix
    var k = n.parts.reduce(0) { m, p in
        if let x = rxMatch("^" + pre + #"(\d+)$"#, p.id), let d = x[1], let v = Int(d) { return max(m, v) }
        return m
    } + 1
    while n.parts.contains(where: { $0.id == pre + "\(k)" }) { k += 1 }
    return pre + "\(k)"
}

private func partAt(_ n: Netlist, _ ref: String) -> NetPart? { n.parts.first { $0.id == partOf(ref) } }
private func say(_ n: Netlist, _ ref: String) -> String { partAt(n, ref).map { pinLabel($0, pinOf(ref)) } ?? ref }

/// Wires pin `own` of a new part to whatever `ref` is wired to (or straight to `ref` if it is loose).
private func wireTo(_ n: inout Netlist, _ own: String, _ ref: String) {
    let k = netIndex(n, ref)
    if k >= 0 { n.nets[k].append(own) } else { n.nets.append([own, ref]) }
}

/// Which other pin on a wire best names it: a board or battery pin first, as people describe wires by them.
private func namer(_ n: Netlist, _ refs: [String]) -> String? {
    func rank(_ r: String) -> Int { let k = partAt(n, r)?.kind; return k == .board ? 0 : k == .battery ? 1 : 2 }
    guard let best = refs.map(rank).min() else { return nil }
    return refs.first { rank($0) == best }
}

struct AppliedFix { var net: Netlist; var text: String; var added: String? = nil; var changed: String? = nil }

/// Applies one fix to a copy of the netlist, or nil when it no longer fits the circuit.
func applyFix(_ input: Netlist, _ fx: NetFix) -> AppliedFix? {
    var n = input
    switch fx {
    case .flip(let id):
        guard let p = n.parts.first(where: { $0.id == id }) else { return nil }
        return AppliedFix(net: turnRound(n, id), text: "Turned " + partName(p) + " round.", changed: p.id)
    case .series(let at, let ohms):
        let k = netIndex(n, at)
        guard k >= 0 else { return nil }
        let others = n.nets[k].filter { $0 != at }
        guard !others.isEmpty else { return nil }
        let id = newId(n, .resistor)
        n.parts.append(NetPart(id: id, kind: .resistor, value: fmtOhms(ohms), ohms: ohms))
        n.nets[k] = others + [id + ".1"]
        n.nets.append([id + ".2", at])
        return AppliedFix(net: n, text: "Added " + id + ", a " + fmtOhms(ohms) + " resistor, between " + say(n, namer(n, others)!) + " and " + say(n, at) + ".", added: id)
    case .add(let kind, let value, let ohms, let pins, let across):
        guard pins.allSatisfy({ partAt(n, $0.ref) != nil }) else { return nil }
        let id = newId(n, kind)
        var p = NetPart(id: id, kind: kind, value: value)
        if let ohms, ohms != 0, !ohms.isNaN { p.ohms = ohms }
        n.parts.append(p)
        for pin in pins { wireTo(&n, id + "." + pin.own, pin.ref) }
        let what = valueAndKind(value, kind.info.name)
        let acrossPart = across.flatMap { a in n.parts.first { $0.id == a } }
        let ki = netIndex(n, id + ".K")
        let kNet = ki >= 0 ? n.nets[ki] : []
        let kName = namer(n, kNet.filter { partOf($0) != id && partOf($0) != acrossPart?.id })
        let text = acrossPart.map { a in "Added " + id + ", a " + what + ", across " + partName(a) + ", its striped end towards " + (kName.map { say(n, $0) } ?? "the + side") + "." }
            ?? "Added " + id + ", a " + what + ", from " + say(n, pins[0].ref) + " to " + say(n, pins[1].ref) + "."
        return AppliedFix(net: n, text: text, added: id)
    case .value(let id, let ohms):
        guard let i = n.parts.firstIndex(where: { $0.id == id }), n.parts[i].kind == .resistor else { return nil }
        let was = n.parts[i].ohms ?? 0
        n.parts[i].ohms = ohms; n.parts[i].value = fmtOhms(ohms); n.parts[i].chosen = false
        return AppliedFix(net: n, text: "Changed " + id + " from " + fmtOhms(was) + " to " + fmtOhms(ohms) + ".", changed: id)
    case .join(let a, let b):
        guard partAt(n, a) != nil, partAt(n, b) != nil else { return nil }
        let ka = netIndex(n, a), kb = netIndex(n, b)
        if ka >= 0 && ka == kb { return nil }
        if ka < 0 && kb < 0 { n.nets.append([a, b]) }
        else if ka < 0 { n.nets[kb].append(a) }
        else if kb < 0 { n.nets[ka].append(b) }
        else { n.nets[ka].append(contentsOf: n.nets[kb]); n.nets.remove(at: kb) }
        return AppliedFix(net: n, text: "Joined " + say(n, a) + " to " + say(n, b) + ".")
    }
}

/// Every fix code can make, applied one at a time, stops first, each followed by a fresh check.
func fixAll(_ input: Netlist) -> Fixed {
    var n = input
    var changes: [Change] = [], added: [String] = [], changed: [String] = [], tried = Set<NetFix>()
    for _ in 0..<24 {
        let v = analyse(n)
        let ordered = v.findings.filter { $0.level == .stop } + v.findings.filter { $0.level == .warn }
        guard let next = ordered.first(where: { $0.fix != nil && !tried.contains($0.fix!) }), let fx = next.fix else { break }
        tried.insert(fx)
        guard let r = applyFix(n, fx) else { continue }
        n = r.net
        changes.append(Change(text: r.text, why: next.title, ids: [r.added, r.changed].compactMap { $0 }))
        if let a = r.added { added.append(a) }
        if let c = r.changed, !changed.contains(c), !added.contains(c) { changed.append(c) }
    }
    let verdict = analyse(n)
    return Fixed(net: n, changes: changes, added: added, changed: changed, verdict: verdict, left: verdict.findings.filter { $0.level != .go })
}

/// Whether "Fix it for me" has anything to do: a stop or warning that carries a fix.
func canFix(_ v: NetVerdict) -> Bool { v.findings.contains { $0.level != .go && $0.fix != nil } }

// MARK: the netlist as the web's JSON, for the diagram

extension Netlist {
    /// The netlist in the TypeScript `Netlist` shape (src/engine/net.ts), the kinds and boards by their
    /// web names, for the diagram the web's own code draws (Diagram/diagram.js).
    var webJSON: [String: Any] {
        [
            "volts": volts.isFinite ? volts : 0,
            "parts": parts.map { p -> [String: Any] in
                var d: [String: Any] = ["id": p.id, "kind": p.kind.rawValue, "value": p.value]
                if let c = p.colour { d["colour"] = c.rawValue }
                if let o = p.ohms, o.isFinite { d["ohms"] = o }
                if let f = p.farads, f.isFinite { d["farads"] = f }
                if let v = p.volts, v.isFinite { d["volts"] = v }
                if let b = p.board { d["board"] = b.rawValue }
                if p.chosen { d["chosen"] = true }
                return d
            },
            "nets": nets,
            "unclear": unclear,
        ]
    }
}

/// What diagram.html's drawFixed(json) takes: the fixed netlist and the parts to draw in green.
func diagramInput(_ n: Netlist, added: [String], changed: [String]) -> String {
    let d: [String: Any] = ["net": n.webJSON, "added": added, "changed": changed]
    guard let data = try? JSONSerialization.data(withJSONObject: d, options: [.sortedKeys]), let s = String(data: data, encoding: .utf8) else { return "{}" }
    return s
}

/* Electronics facts and small formatting helpers, ported from the web engine (src/engine/units.ts).
   Everything here is deterministic, and the tests in PaperToBoardTests hold it to the web's answers. */
import Foundation

enum LedColour: String, CaseIterable, Codable, Sendable {
    case red, orange, yellow, green, blue, white
}

/// Typical forward voltage of a 5 mm LED, by colour.
let forwardVolts: [LedColour: Double] = [.red: 2.0, .orange: 2.0, .yellow: 2.1, .green: 2.2, .blue: 3.0, .white: 3.0]
let e12: [Double] = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82]
let bandNames = ["black", "brown", "red", "orange", "yellow", "green", "blue", "violet", "grey", "white"]
/// 20 mA: what a standard indicator LED is made for.
let targetAmps = 0.02
/// What a starter-kit resistor can turn into heat.
let kitWatts = 0.25

/// A number with at most `d` decimals and no trailing zeros, as the web's `num` does.
func num(_ x: Double, _ d: Int = 2) -> String {
    guard x.isFinite else { return "?" }
    var s = String(format: "%.\(d)f", x)
    if s.contains(".") {
        while s.hasSuffix("0") { s.removeLast() }
        if s.hasSuffix(".") { s.removeLast() }
    }
    return s == "-0" ? "0" : s
}

func fmtV(_ v: Double) -> String { num(v, 1) + " V" }

func capitalised(_ s: String) -> String { s.prefix(1).uppercased() + s.dropFirst() }

func joinAnd(_ a: [String]) -> String {
    a.count < 2 ? a.joined() : a.dropLast().joined(separator: ", ") + " and " + a.last!
}

/// The next standard (E12) resistor value at or above `ohms`.
func nextE12(_ ohms: Double) -> Double {
    var d = 1.0
    while d <= 1e6 {
        for m in e12 where m * d >= ohms - 1e-9 { return m * d }
        d *= 10
    }
    return ohms.rounded()
}

func fmtOhms(_ n: Double) -> String {
    guard n > 0 else { return "? Ω" }
    if n >= 1e6 { return num(n / 1e6) + " MΩ" }
    if n >= 1e3 { return num(n / 1e3) + " kΩ" }
    return num(n) + " Ω"
}

func shortOhms(_ n: Double) -> String {
    if n >= 1e6 { return num(n / 1e6) + "M" }
    if n >= 1e3 { return num(n / 1e3) + "k" }
    return num(n)
}

private let multiplier: [String: Double] = ["r": 1, "k": 1e3, "m": 1e6]
private let tightCode = try! Regex(#"^(\d+)([rkm])(\d+)$"#)
private let tightValue = try! Regex(#"^(\d*\.?\d+)([rkm]?)$"#)
private let looseCode = try! Regex(#"[^a-z0-9.](\d+)([rkm])(\d+)(?![a-z0-9])"#)
private let looseValue = try! Regex(#"[^a-z0-9.](\d*\.?\d+)\s*([rkm]?)(?![a-z0-9])"#)

private func group(_ m: Regex<AnyRegexOutput>.Match, _ i: Int) -> String { String(m.output[i].substring ?? "") }

/// Reads a resistor value the way people (and models) write them: 390, 390R, 1k, 4k7, 4.7k, 2R2, 1M,
/// "270 Ω", "1,5k", and with words around it: "R1 = 390 Ω", "390 Ω (orange, white, brown)".
func parseOhms(_ raw: String?) -> Double {
    guard let raw else { return .nan }
    var s = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().replacingOccurrences(of: ",", with: ".")
    for word in ["ohms", "ohm", "ω", "Ω", "resistor"] { s = s.replacingOccurrences(of: word, with: "") }
    s = " " + s + " "
    let tight = s.filter { !$0.isWhitespace }
    if let m = tight.wholeMatch(of: tightCode) { return (Double(group(m, 1) + "." + group(m, 3)) ?? .nan) * (multiplier[group(m, 2)] ?? 1) }
    if let m = tight.wholeMatch(of: tightValue) { return (Double(group(m, 1)) ?? .nan) * (multiplier[group(m, 2)] ?? 1) }
    if let m = s.firstMatch(of: looseCode) { return (Double(group(m, 1) + "." + group(m, 3)) ?? .nan) * (multiplier[group(m, 2)] ?? 1) }
    if let m = s.firstMatch(of: looseValue) { return (Double(group(m, 1)) ?? .nan) * (multiplier[group(m, 2)] ?? 1) }
    return .nan
}

/// The LED colour named anywhere in a string, for "red", "Red LED", "D1 (green)".
func parseColour(_ raw: String?, fallback: LedColour = .red) -> LedColour {
    let s = (raw ?? "").lowercased()
    return LedColour.allCases.first { s.contains($0.rawValue) } ?? fallback
}

/// The four colour bands of a 5 % resistor, or nil if the value cannot be shown that way.
func bands(_ n: Double) -> [String]? {
    guard n >= 10 else { return nil }
    var exp = Int(floor(log10(n))) - 1
    var sig = Int((n / pow(10, Double(exp))).rounded())
    if sig >= 100 { sig = Int((Double(sig) / 10).rounded()); exp += 1 }
    guard exp <= 9 else { return nil }
    return [bandNames[sig / 10], bandNames[sig % 10], bandNames[exp], "gold"]
}

func bandWords(_ n: Double) -> String {
    guard let b = bands(n) else { return "see the value printed on it" }
    return b.prefix(3).joined(separator: ", ")
}

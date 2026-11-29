/* The engine's tests, ported case for case from the web app's tests (tests/check.test.ts,
   place.test.ts, units.test.ts), so the iPhone and the web give the same answers. */
import Testing
@testable import PaperToBoard

private func R(_ o: Double) -> Part { .resistor(ohms: o) }
private func L(_ c: LedColour = .red, _ f: Bool = true) -> Part { .led(colour: c, forward: f) }
private func cir(_ v: Double, _ chain: Part...) -> Circuit { Circuit(volts: v, chain: chain) }
private func current(_ c: Circuit) -> String { check(c).nums.first { $0.0 == "Current" }?.1 ?? "" }

@Suite("The twenty drawings, where the check decides") struct TwentyDrawings {
    @Test func d1() { #expect(check(cir(9, R(390), L())).level == .go); #expect(current(cir(9, R(390), L())) == "17.9 mA") }
    @Test func d2() {
        var c = cir(9, L()); let v = check(c)
        #expect(v.level == .stop); #expect(v.title.contains("No resistor")); #expect(v.fix?.label == "Add a 390 Ω resistor")
        v.fix!.apply(&c); #expect(c.chain == [R(390), L()]); #expect(check(c).level == .go)
    }
    @Test func d3() { #expect(check(cir(9, R(270), L(.red), L(.green))).level == .go); #expect(current(cir(9, R(270), L(.red), L(.green))) == "17.8 mA") }
    @Test func d4() { #expect(check(cir(9, R(1000), L(.blue))).level == .go); #expect(current(cir(9, R(1000), L(.blue))) == "6 mA") }
    @Test func d5() { #expect(check(cir(5, R(220), L(.yellow))).level == .go); #expect(current(cir(5, R(220), L(.yellow))) == "13.2 mA") }
    @Test func d6() { let v = check(cir(9, R(4700), L())); #expect(v.level == .go); #expect(v.detail.contains("dimmer")) }
    @Test func d7() { let v = check(cir(9, .button, R(390), L())); #expect(v.level == .go); #expect(v.notes.count == 1) }
    @Test func d8() {
        var c = cir(9, R(390), L(.red, false)); let v = check(c)
        #expect(v.level == .stop); #expect(v.title.contains("wrong way round")); #expect(v.detail.contains("5 V"))
        v.fix!.apply(&c); #expect(check(c).level == .go)
    }
    @Test func d9() {
        var c = cir(9, R(100), L()); let v = check(c)
        #expect(v.level == .stop); #expect(v.title == "Too much current: 70 mA"); #expect(v.fix?.label == "Change it to 390 Ω")
        v.fix!.apply(&c); #expect(check(c).level == .go)
    }
    @Test func d12() { let v = check(cir(9, R(330), L())); #expect(v.level == .warn); #expect(v.title.contains("little over")) }
    @Test func d13() { #expect(current(cir(6, R(1000), L(.white))) == "3 mA") }
    @Test func d14() { #expect(current(cir(9, R(220), R(180), L())) == "17.5 mA"); #expect(check(cir(9, R(220), R(180), L())).fix == nil) }
}

@Suite("The other things the check catches") struct OtherChecks {
    @Test func waiting() { #expect(check(cir(9)).level == .wait) }
    @Test func shortCircuit() { let v = check(cir(9, .button)); #expect(v.level == .stop); #expect(v.title.contains("short")) }
    /// A resistor with no value: asks for it, never stops (the screen chooses one beside an LED first, see ChooseTests.swift).
    @Test func noValue() { let v = check(cir(9, R(.nan), L())); #expect(v.level == .wait); #expect(v.title.contains("value")) }
    @Test func noVoltage() { #expect(check(cir(0, R(390), L())).title == "No supply voltage") }
    @Test func veryDim() { let v = check(cir(9, R(10000), L())); #expect(v.level == .warn); #expect(v.title == "Very dim"); #expect(v.fix?.label == "Change it to 390 Ω") }
    @Test func notEnoughVoltage() { let v = check(cir(3, R(100), L(.blue))); #expect(v.level == .warn); #expect(v.title.contains("Not enough voltage")) }
    @Test func hotAlone() { let v = check(cir(9, R(47))); #expect(v.level == .stop); #expect(v.title.contains("would get hot")) }
    @Test func darkAlone() { let v = check(cir(9, R(1000))); #expect(v.level == .go); #expect(v.title.contains("nothing lights up")) }
    @Test func hotAtSaneCurrent() { let v = check(cir(24, R(1000), L())); #expect(v.level == .stop); #expect(v.title.contains("would get hot")) }
}

@Suite("Placement and steps") struct PlacementAndSteps {
    let c = Circuit(volts: 9, chain: [.resistor(ohms: 390), .led(colour: .red, forward: true)])
    @Test func endToEnd() {
        let p = place(c)
        #expect(p.items == [.wire(.plus, col: 5), .part(.resistor(ohms: 390), row: "b", c1: 5, c2: 9), .part(.led(colour: .red, forward: true), row: "c", c1: 9, c2: 10), .wire(.minus, col: 10), .battery])
        #expect(p.maxCol == 10)
    }
    @Test func neighboursShareColumns() {
        let p = place(Circuit(volts: 9, chain: [.button, .resistor(ohms: 390), .led(colour: .red, forward: true)]))
        let parts: [(String, Int, Int)] = p.items.compactMap { if case .part(_, let r, let a, let b) = $0 { return (r, a, b) }; return nil }
        for i in 1..<parts.count { #expect(parts[i].1 == parts[i - 1].2) }
        #expect(parts.map(\.0) == ["b", "c", "d"])
    }
    @Test func holesAndBands() {
        let p = place(c)
        #expect(plain(stepText(p.items[0], c)).contains("a5"))
        #expect(plain(stepText(p.items[1], c)).contains("orange, white, brown"))
        #expect(plain(stepText(p.items[2], c)).contains("long leg in c9"))
        #expect(plain(stepText(p.items[4], c)).contains("9 V battery"))
    }
    @Test func longLegWhenTurned() {
        let back = Circuit(volts: 9, chain: [.led(colour: .red, forward: false)])
        #expect(plain(stepText(place(back).items[1], back)).contains("long leg in b6"))
    }
    @Test func partsOnce() {
        let two = Circuit(volts: 9, chain: [.resistor(ohms: 390), .led(colour: .red, forward: true), .led(colour: .red, forward: true)])
        #expect(partsList(two)[0] == "390 Ω resistor (orange, white, brown)")
        #expect(partsList(two)[1] == "2 × Red LED")
        #expect(partsList(two).count == 5)
    }
    @Test func oneLine() { #expect(describe(c) == "9 V battery, then 390 Ω resistor and red LED, back to the battery") }
}

@Suite("Units") struct Units {
    @Test(arguments: [("390", 390.0), ("390R", 390), ("390 Ω", 390), ("390 ohm", 390), ("390 ohms", 390), (" 270Ω ", 270),
                      ("1k", 1000), ("1K", 1000), ("4k7", 4700), ("4.7k", 4700), ("4,7k", 4700), ("10 kΩ", 10000), ("0.5k", 500),
                      ("2R2", 2.2), ("1M", 1e6), ("1M2", 1.2e6), ("390 \u{2126}", 390),
                      ("R1 = 390 Ω", 390), ("390 Ω (orange, white, brown)", 390), ("value: 4k7", 4700), ("220Ω 1/4W", 220), ("about 1 kΩ", 1000), ("390 then a red LED", 390)])
    func parses(_ s: String, _ n: Double) { #expect(abs(parseOhms(s) - n) < 1e-6) }
    @Test(arguments: ["abc", "", "k", "R1", "unknown"]) func rejects(_ s: String) { #expect(parseOhms(s).isNaN) }
    @Test func rejectsNil() { #expect(parseOhms(nil).isNaN) }
    @Test func formatting() {
        #expect(fmtOhms(390) == "390 Ω"); #expect(fmtOhms(4700) == "4.7 kΩ"); #expect(fmtOhms(1e6) == "1 MΩ"); #expect(fmtOhms(0) == "? Ω"); #expect(fmtOhms(.nan) == "? Ω")
        #expect(shortOhms(4700) == "4.7k"); #expect(shortOhms(390) == "390"); #expect(shortOhms(2.2e6) == "2.2M")
    }
    @Test func colourBands() {
        #expect(bands(390) == ["orange", "white", "brown", "gold"]); #expect(bands(4700) == ["yellow", "violet", "red", "gold"])
        #expect(bands(1000) == ["brown", "black", "red", "gold"]); #expect(bands(220) == ["red", "red", "brown", "gold"])
        #expect(bands(10) == ["brown", "black", "black", "gold"]); #expect(bands(1e6) == ["brown", "black", "green", "gold"])
        #expect(bands(5) == nil); #expect(bandWords(5) == "see the value printed on it"); #expect(bandWords(390) == "orange, white, brown")
    }
    @Test func e12Up() { #expect(nextE12(350) == 390); #expect(nextE12(390) == 390); #expect(nextE12(1001) == 1200); #expect(nextE12(10) == 10); #expect(nextE12(233) == 270) }
    @Test func colours() {
        #expect(parseColour("green") == .green); #expect(parseColour(" Red LED ") == .red); #expect(parseColour("D1 (blue)") == .blue)
        #expect(parseColour("purple") == .red); #expect(parseColour(nil) == .red); #expect(parseColour("") == .red)
    }
}

/* The tests for any circuit, ported case for case from the web app's tests/net.test.ts,
   netplace.test.ts and cloud-netlists.test.ts, with the same real gemini-3.8-flash answers
   (tests/fixtures/cloud-netlists.json, bundled in this target), so the iPhone and the web give the
   same answers for the same reading. */
import Foundation
import Testing
@testable import PaperToBoard

private final class BundleToken {}

private func P(_ id: String, _ k: String, _ x: String? = nil, c: String? = nil) -> ModelNetPart { ModelNetPart(id: id, k: k, x: x, c: c) }
private func N(_ v: Double? = nil, _ parts: [ModelNetPart], _ nets: [[String]]) -> Netlist { fromNetModel(ModelNetlist(v: v, parts: parts, nets: nets)) }
private func titles(_ n: Netlist) -> [String] { analyse(n).findings.map { $0.level.rawValue + ": " + $0.title } }

private let ledLoopParts = [P("B1", "battery", "9V"), P("R1", "resistor", "390"), P("D1", "led", c: "red")]
private let ledLoop = N(9, ledLoopParts, [["B1.+", "R1.1"], ["R1.2", "D1.A"], ["D1.K", "B1.-"]])

/// The saved cloud answers, as the model sent them.
private func fixture(_ name: String) throws -> Netlist {
    let url = try #require(Bundle(for: BundleToken.self).url(forResource: "cloud-netlists", withExtension: "json"))
    let all = try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    return try readNetlist(try #require(all[name] as? String))
}

@Suite("Reading a netlist") struct ReadingANetlist {
    @Test func cleansKindsPinsAndValues() throws {
        let n = try readNetlist(#"{"v":"5","parts":[{"id":"Q1","k":"NPN","x":"2N2222"},{"id":"C1","k":"electrolytic","x":"100uF 16V"},{"id":"PI","k":"board","x":"Raspberry Pi 4"}],"nets":[["Q1.base","PI.GPIO18"],["C1.pos","Q1.collector"]]}"#)
        #expect(n.volts == 5)
        #expect(n.parts.map(\.kind) == [.npn, .ecap, .board])
        #expect(abs(n.parts[1].farads! - 1e-4) < 1e-9)
        #expect(n.parts[1].volts == 16)
        #expect(n.parts[2].board == .pi)
        #expect(n.nets == [["Q1.B", "PI.GPIO18"], ["C1.+", "Q1.C"]])
    }
    @Test func mergesEveryGroundSymbol() {
        let n = N(9, [P("B1", "battery"), P("G1", "ground"), P("G2", "ground"), P("D1", "led")], [["B1.-", "G1.G"], ["D1.K", "G2.G"]])
        #expect(n.nets == [["B1.-", "D1.K"]])
        #expect(!n.parts.contains { $0.id == "G1" })
    }
    @Test func joinsNetsThatShareAPin() {
        #expect(mergeNets([["a.1", "b.1"], ["c.1", "d.1"], ["b.1", "c.1"]]) == [["a.1", "b.1", "c.1", "d.1"]])
    }
    @Test func dropsUnlistedParts() { #expect(N(nil, [P("R1", "resistor")], [["R1.1", "X9.2"]]).nets == [["R1.1"]]) }
    @Test func readsAReplyInACodeFence() throws {
        let json = #"{"v":9,"parts":[{"id":"B1","k":"battery","x":"9V"},{"id":"R1","k":"resistor","x":"390"},{"id":"D1","k":"led","c":"red"}],"nets":[["B1.+","R1.1"],["R1.2","D1.A"],["D1.K","B1.-"]]}"#
        #expect(try readNetlist("```json\n" + json + "\n```").parts.count == 3)
    }
    @Test func capacitorValues() {
        #expect(abs(parseFarads("100nF") - 1e-7) < 1e-12)
        #expect(abs(parseFarads("0.1µF") - 1e-7) < 1e-12)
        #expect(abs(parseFarads("10 uF 25V") - 1e-5) < 1e-12)
    }
    @Test func raspberryPiAndArduinoPins() {
        #expect(boardPin(.pi, "GPIO18") == BoardPin(role: .gpio, name: "GPIO18", phys: 12))
        #expect(boardPin(.pi, "pin 12") == BoardPin(role: .gpio, name: "GPIO18", phys: 12))
        #expect(boardPin(.pi, "5V").role == .v5)
        #expect(boardPin(.pi, "pin 6").role == .gnd)
        #expect(boardPin(.arduino, "D9") == BoardPin(role: .gpio, name: "pin 9"))
        #expect(boardPin(.arduino, "~10").name == "pin 10")
        #expect(boardPin(.arduino, "A0").role == .gpio)
    }
}

@Suite("One plain loop goes back to the original path") struct BackToTheChain {
    @Test func singleLoop() { #expect(toChain(ledLoop) == Circuit(volts: 9, chain: [.resistor(ohms: 390), .led(colour: .red, forward: true)])) }
    @Test func backwardsLedStaysBackwards() {
        let n = N(9, ledLoopParts, [["B1.+", "R1.1"], ["R1.2", "D1.K"], ["D1.A", "B1.-"]])
        #expect(toChain(n)?.chain[1] == .led(colour: .red, forward: false))
    }
    @Test func refusesABranch() {
        let n = N(9, ledLoopParts + [P("D2", "led", c: "green")], [["B1.+", "R1.1"], ["R1.2", "D1.A", "D2.A"], ["D1.K", "D2.K", "B1.-"]])
        #expect(toChain(n) == nil)
    }
    @Test func refusesOtherParts() { #expect(toChain(N(9, [P("B1", "battery"), P("M1", "motor")], [["B1.+", "M1.1"], ["M1.2", "B1.-"]])) == nil) }
}

@Suite("The solver") struct TheSolver {
    @Test func ledLoopMatchesOhmsLaw() {
        let s = solve(ledLoop)
        #expect(abs(s.amps["D1"]! * 1000 - (9 - 2) / 390 * 1000) < 0.5)
        #expect(s.known.contains("R1"))
    }
    @Test func dividesAVoltage() {
        let s = solve(N(9, [P("B1", "battery"), P("R1", "resistor", "1k"), P("R2", "resistor", "2k")], [["B1.+", "R1.1"], ["R1.2", "R2.1"], ["R2.2", "B1.-"]]))
        #expect(abs(s.volts[1] - 6) < 0.005)
    }
    @Test func twoLedsInParallel() {
        let n = N(5, [P("B1", "battery", "5V"), P("R1", "resistor", "150"), P("R2", "resistor", "100"), P("D1", "led", c: "red"), P("D2", "led", c: "blue")],
                  [["B1.+", "R1.1", "R2.1"], ["R1.2", "D1.A"], ["R2.2", "D2.A"], ["D1.K", "D2.K", "B1.-"]])
        let s = solve(n)
        #expect(abs(s.amps["D1"]! * 1000 - 20) < 0.5)
        #expect(abs(s.amps["D2"]! * 1000 - 20) < 0.5)
        #expect(analyse(n).level == .go)
    }
    @Test func noNumbersThroughATransistor() {
        let n = N(9, [P("B1", "battery"), P("R1", "resistor", "330"), P("D1", "led"), P("Q1", "npn"), P("R2", "resistor", "1k")],
                  [["B1.+", "R1.1", "R2.1"], ["R1.2", "D1.A"], ["D1.K", "Q1.C"], ["R2.2", "Q1.B"], ["Q1.E", "B1.-"]])
        let s = solve(n)
        #expect(!s.known.contains("D1"))
        #expect(!s.known.contains("R1"))
    }
}

@Suite("The check for any circuit") struct TheNetCheck {
    @Test func passesAGoodLedLoop() { #expect(analyse(ledLoop).level == .go) }
    @Test func ledWithNoResistor() {
        #expect(titles(N(9, [P("B1", "battery"), P("D1", "led")], [["B1.+", "D1.A"], ["D1.K", "B1.-"]]))[0].hasPrefix("stop: D1 (red LED) has no resistor"))
    }
    @Test func ledWrongWayRound() {
        #expect(titles(N(9, ledLoopParts, [["B1.+", "R1.1"], ["R1.2", "D1.K"], ["D1.A", "B1.-"]]))[0].contains("wrong way round"))
    }
    @Test func shortedBattery() { #expect(titles(N(9, [P("B1", "battery")], [["B1.+", "B1.-"]]))[0].hasPrefix("stop: The battery is shorted")) }
    @Test func twoLedsShareOneResistor() {
        let t = titles(N(9, [P("B1", "battery"), P("R1", "resistor", "220"), P("D1", "led"), P("D2", "led", c: "green")], [["B1.+", "R1.1"], ["R1.2", "D1.A", "D2.A"], ["D1.K", "D2.K", "B1.-"]]))
        #expect(t.joined(separator: "\n").contains("share one resistor"))
    }
    @Test func raspberryPiDrivesAnLed() {
        let v = analyse(N(5, [P("PI", "board", "Raspberry Pi"), P("R1", "resistor", "330"), P("D1", "led")], [["PI.GPIO18", "R1.1"], ["R1.2", "D1.A"], ["D1.K", "PI.GND"]]))
        #expect(v.level == .go)
        #expect(v.nums.first { $0.0 == "D1 red LED" }?.1 == "3.9 mA")
    }
    @Test func raspberryPiLedWithNoResistor() {
        #expect(titles(N(5, [P("PI", "board", "Raspberry Pi"), P("D1", "led")], [["PI.GPIO18", "D1.A"], ["D1.K", "PI.GND"]])).joined(separator: "\n").contains("stop: D1 (red LED) has no resistor"))
    }
    @Test func fiveVoltsOnAPiPin() {
        let t = titles(N(5, [P("PI", "board", "Raspberry Pi"), P("B1", "battery", "5V"), P("S1", "button")], [["B1.+", "PI.GPIO17"], ["B1.-", "PI.GND"]]))
        #expect(t.joined(separator: "\n").contains("stop: GPIO17 (pin 11) gets more than 3.3 V"))
    }
    @Test func motorOnAPin() {
        #expect(titles(N(5, [P("U1", "board", "Arduino Uno"), P("M1", "motor")], [["U1.D9", "M1.1"], ["M1.2", "U1.GND"]])).joined(separator: "\n").contains("stop: pin 9 is powering M1"))
    }
    @Test func servoGrounds() {
        let ok = analyse(N(5, [P("PI", "board", "Raspberry Pi"), P("M1", "servo", "SG90")], [["PI.5V", "M1.V"], ["PI.GND", "M1.G"], ["PI.GPIO18", "M1.S"]]))
        #expect(ok.findings.filter { $0.level == .stop }.isEmpty)
        #expect(ok.notes.joined(separator: " ").contains("SG90"))
        let bad = titles(N(6, [P("PI", "board", "Raspberry Pi"), P("M1", "servo"), P("B1", "battery", "6V")], [["B1.+", "M1.V"], ["B1.-", "M1.G"], ["PI.GPIO18", "M1.S"], ["PI.GND"]]))
        #expect(bad.joined(separator: "\n").contains("servo's ground is not joined"))
    }
    @Test func baseResistorAndMotorDiode() {
        let t = titles(N(5, [P("U1", "board", "Arduino"), P("Q1", "npn", "2N2222"), P("M1", "motor"), P("B1", "battery", "6V")],
                         [["U1.D3", "Q1.B"], ["B1.+", "M1.1"], ["M1.2", "Q1.C"], ["Q1.E", "B1.-", "U1.GND"]])).joined(separator: "\n")
        #expect(t.contains("stop: Q1 (2N2222 NPN transistor) needs a base resistor"))
        #expect(t.contains("warn: M1 (DC motor) has no diode across it"))
    }
    @Test func inputWithNoPullResistor() {
        #expect(titles(N(5, [P("U1", "board", "Arduino"), P("S1", "button")], [["U1.5V", "S1.1"], ["S1.2", "U1.D2"]])).joined(separator: "\n").contains("floats while S1"))
    }
    @Test func backwardsElectrolytic() {
        let t = titles(N(9, [P("B1", "battery"), P("C1", "ecap", "100uF 16V")], [["B1.+", "C1.-"], ["C1.+", "B1.-"]]))
        #expect(t.joined(separator: "\n").contains("C1 (100uF 16V electrolytic capacitor) is the wrong way round"))
    }
    @Test func flasherTiming() {
        let v = analyse(N(9, [P("B1", "battery"), P("U1", "timer555"), P("R1", "resistor", "1k"), P("R2", "resistor", "10k"), P("C1", "ecap", "10uF")],
                          [["B1.+", "U1.8", "U1.4", "R1.1"], ["R1.2", "R2.1", "U1.7"], ["R2.2", "U1.6", "U1.2", "C1.+"], ["C1.-", "U1.1", "B1.-"]]))
        #expect(v.notes.joined(separator: " ").contains("about 6.9 times a second"))
    }
}

/// Rebuilds what the breadboard joins: holes in one five-hole strip, a rail along its length, jumper
/// wires end to end, and each part's legs to the holes they sit in. Returns the group of every pin.
private func boardGroups(_ n: Netlist, _ plan: NetPlan) -> [String: String] {
    var parent: [String: String] = [:]
    func find(_ x: String) -> String {
        if parent[x] == nil { parent[x] = x }
        let p = parent[x]!
        if p == x { return x }
        let r = find(p); parent[x] = r; return r
    }
    func join(_ a: String, _ b: String) { parent[find(a)] = find(b) }
    func node(_ h: Hole) -> String { isRail(h.row) ? "rail:" + h.row : "strip:\(h.col)" + ("abcde".contains(h.row) ? "top" : "bot") }
    for it in plan.items {
        switch it {
        case .part(let id, let legs): for l in legs { join(id + "." + l.pin, node(l.hole)) }
        case .jump(let a, let b, _): join(node(a), node(b))
        case .lead(let id, let pin, let hole, _, _): join(id + "." + pin, node(hole))
        case .chip(let id, let col, let pins):
            let half = pins / 2
            let p = n.parts.first { $0.id == id }!
            for pin in 1...pins {
                let bottom = pin <= half, c = bottom ? col + pin - 1 : col + (pins - pin)
                let name = p.kind == .opamp ? (opamp8Pins[pin] ?? String(pin)) : String(pin)
                join(id + "." + name, "strip:\(c)" + (bottom ? "bot" : "top"))
            }
        }
    }
    var out: [String: String] = [:]
    for ref in n.nets.flatMap({ $0 }) { out[ref] = find(ref) }
    return out
}

private func expectBuiltRight(_ n: Netlist) {
    let plan = placeNet(n), g = boardGroups(n, plan)
    for net in n.nets where net.count >= 2 {
        #expect(Set(net.map { g[$0] }).count == 1, "net \(net.joined(separator: " ")) is split on the board")
    }
    for i in n.nets.indices {
        for j in n.nets.indices where j > i && n.nets[i].count >= 2 && n.nets[j].count >= 2 {
            #expect(g[n.nets[i][0]] != g[n.nets[j][0]], "nets \(i) and \(j) are shorted on the board")
        }
    }
    var holes: [String] = []
    for it in plan.items {
        switch it {
        case .part(_, let legs): holes += legs.map { $0.hole.row + String($0.hole.col) }
        case .jump(let a, let b, _): holes += [a.row + String(a.col), b.row + String(b.col)]
        case .lead(_, _, let h, _, _): holes.append(h.row + String(h.col))
        case .chip(_, let col, let pins): for k in 0..<(pins / 2) { holes += ["e\(col + k)", "f\(col + k)"] }
        }
    }
    let twice = holes.enumerated().filter { i, h in holes.firstIndex(of: h) != i }.map(\.element)
    #expect(twice.isEmpty, "holes used twice: \(twice)")
    #expect(plan.maxCol <= plan.cols)
    #expect(netPlanSteps(n, plan).count == plan.items.count + 1)
}

@Suite("The breadboard for any circuit joins exactly what the drawing joins") struct NetBoard {
    @Test(arguments: ["pi-led-servo", "arduino-motor", "555-flasher"]) func cloudReadings(_ k: String) throws { expectBuiltRight(try fixture(k)) }
    @Test func twoLedsInParallel() {
        expectBuiltRight(N(5, [P("B1", "battery"), P("R1", "resistor", "150"), P("R2", "resistor", "100"), P("D1", "led"), P("D2", "led", c: "blue")],
                           [["B1.+", "R1.1", "R2.1"], ["R1.2", "D1.A"], ["R2.2", "D2.A"], ["D1.K", "D2.K", "B1.-"]]))
    }
    @Test func dividerIntoAnOpAmp() {
        expectBuiltRight(N(9, [P("B1", "battery"), P("R1", "resistor", "10k"), P("R2", "resistor", "10k"), P("U1", "opamp", "LM358"), P("R3", "resistor", "1k"), P("D1", "led")],
                           [["B1.+", "R1.1", "U1.V+"], ["R1.2", "R2.1", "U1.IN+"], ["R2.2", "B1.-", "U1.V-", "D1.K"], ["U1.OUT", "U1.IN-", "R3.1"], ["R3.2", "D1.A"]]))
    }
    @Test func regulatorFeedingA3V3Rail() {
        expectBuiltRight(N(9, [P("B1", "battery"), P("U1", "regulator", "LD1117 3.3V"), P("C1", "ecap", "10uF"), P("R1", "resistor", "100"), P("D1", "led", c: "green")],
                           [["B1.+", "U1.IN"], ["U1.GND", "B1.-", "C1.-", "D1.K"], ["U1.OUT", "C1.+", "R1.1"], ["R1.2", "D1.A"]]))
    }
    @Test func buttonIntoAnArduino() {
        expectBuiltRight(N(5, [P("U1", "board", "Arduino Uno"), P("S1", "button"), P("R1", "resistor", "10k")], [["U1.5V", "S1.1"], ["S1.2", "U1.D2", "R1.1"], ["R1.2", "U1.GND"]]))
    }
    @Test func potDimmingAnLed() {
        expectBuiltRight(N(9, [P("B1", "battery"), P("RV1", "pot", "10k"), P("R1", "resistor", "330"), P("D1", "led")], [["B1.+", "RV1.1"], ["RV1.W", "R1.1"], ["R1.2", "D1.A"], ["D1.K", "B1.-"]]))
    }
}

@Suite("Real cloud readings of three circuits") struct CloudReadings {
    @Test func piLedServo() throws {
        let v = analyse(try fixture("pi-led-servo"))
        #expect(v.findings.isEmpty)
        #expect(v.level == .go)
        #expect(v.nums.contains { $0 == ("D1 red LED", "3.9 mA") })
        #expect(v.notes.joined(separator: " ").contains("SG90"))
        #expect(v.cannot.joined(separator: " ").contains("servo"))
    }
    @Test func arduinoMotor() throws {
        let n = try fixture("arduino-motor"), v = analyse(n)
        #expect(v.findings.isEmpty)
        #expect(netPartsList(n).contains("2N2222 NPN transistor (legs E, B, C, flat face towards you)"))
    }
    @Test func flasher555() throws {
        let n = try fixture("555-flasher"), v = analyse(n)
        #expect(n.parts.first { $0.id == "D1" }?.colour == .green)
        #expect(v.level == .go)
        #expect(v.notes.joined(separator: " ").contains("about 6.9 times a second"))
        #expect(netSteps(n).count > 8)
    }
}

@Suite("Words for any circuit") struct NetWords {
    @Test func chipStepNamesItsHoles() throws {
        let n = try fixture("555-flasher"), plan = placeNet(n)
        let chip = try #require(plan.items.first { if case .chip = $0 { return true }; return false })
        let t = plain(netStepText(n, chip))
        #expect(t.hasSuffix("across the centre gap with its notch (or dot) on the left: pin 1 goes in f3 and pin 8 in e3."))
    }
    @Test func explainerPromptUsesTheDescription() throws {
        let n = try fixture("pi-led-servo")
        #expect(describeNet(n).hasPrefix("Parts: Raspberry Pi; M1 (SG90 servo); R1 (330 resistor); D1 (red LED). Connections: Raspberry Pi GPIO17 (pin 11) to the servo's orange or yellow wire (signal); "))
        #expect(explainNetPrompt(n, nums: analyse(n).nums).contains("Worked out by the app: R1 330 Ω 3.9 mA · 0.005 W, D1 red LED 3.9 mA, From GPIO18 (pin 12) 3.9 mA."))
        #expect(explainNetText(n).hasPrefix("This circuit has 4 parts (Raspberry Pi, servo, resistor and LED) joined by "))
    }
}

@Suite("Naming parts and listing findings") struct NamingAndListing {
    @Test func doesNotSayAKindTwice() {
        #expect(valueAndKind("555", "555 timer") == "555 timer")
        #expect(valueAndKind("SG90 servo", "servo") == "SG90 servo")
        #expect(valueAndKind("2N2222", "NPN transistor") == "2N2222 NPN transistor")
        #expect(valueAndKind("", "DC motor") == "DC motor")
    }
    @Test func listsTheOtherFindingsUnderASingleStop() {
        let v = analyse(N(5, [P("U1", "board", "Arduino"), P("Q1", "npn", "2N2222"), P("M1", "motor"), P("B1", "battery", "6V")],
                          [["U1.D3", "Q1.B"], ["B1.+", "M1.1"], ["M1.2", "Q1.C"], ["Q1.E", "B1.-", "U1.GND"]]))
        #expect(v.title.contains("needs a base resistor"))
        #expect(v.listed.map(\.title) == ["M1 (DC motor) has no diode across it"])
    }
}

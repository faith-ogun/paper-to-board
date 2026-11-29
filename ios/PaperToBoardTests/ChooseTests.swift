/* A resistor drawn with no value, a plain diode the wrong way round, and turning a part round from the
   whole-circuit check: ported case for case from the web app's tests/choose.test.ts. */
import Testing
@testable import PaperToBoard

private func loop(_ ohms: Double, _ forward: Bool = true) -> Circuit {
    Circuit(volts: 9, chain: [.resistor(ohms: ohms), .led(colour: .red, forward: forward)])
}
private func P(_ id: String, _ k: String, _ x: String? = nil, c: String? = nil) -> ModelNetPart { ModelNetPart(id: id, k: k, x: x, c: c) }
private func N(_ v: Double? = nil, _ parts: [ModelNetPart], _ nets: [[String]]) -> Netlist { fromNetModel(ModelNetlist(v: v, parts: parts, nets: nets)) }

@Suite("A resistor drawn with no value") struct BlankResistor {
    @Test func givenTheRightSizeBesideAnLed() {
        var c = loop(.nan)
        #expect(chooseLoopValue(&c) == 390) // (9 V − 2 V) ÷ 20 mA = 350 Ω, next standard value 390 Ω
        let v = check(c)
        #expect(v.level == .go)
        #expect(v.notes.first?.contains("No value is written beside the resistor, so I chose " + fmtOhms(390)) == true)
    }

    @Test func askedForWhenNothingFixesTheRightSize() {
        var c = Circuit(volts: 9, chain: [.resistor(ohms: .nan)])
        #expect(chooseLoopValue(&c) == nil)
        let v = check(c)
        #expect(v.level == .wait)
        #expect(v.title == "Write the resistor's value")
    }

    @Test func leavesAWrittenValueAlone() {
        var c = loop(1000)
        #expect(chooseLoopValue(&c) == nil)
        #expect(check(c).notes.isEmpty)
    }

    @Test func stillStopsABackwardsLed() {
        var c = loop(.nan, false)
        chooseLoopValue(&c)
        #expect(check(c).level == .stop)
    }

    @Test func chosenCountsAsNoValueWhenComparing() {
        var a = loop(.nan); chooseLoopValue(&a)
        #expect(sameCircuit(a, loop(.nan)))
        #expect(!sameCircuit(a, loop(390)))
    }

    @Test func chosenInAWholeCircuitReadingOfASimpleLoop() {
        var n = N(9, [P("B1", "battery", "9V"), P("R1", "resistor", ""), P("D1", "led", c: "red")], [["B1.+", "R1.1"], ["R1.2", "D1.A"], ["D1.K", "B1.-"]])
        #expect(chooseNetValues(&n).map(\.id) == ["R1"])
        let v = analyse(n)
        #expect(v.level == .go)
        #expect(v.notes.joined(separator: " ").contains("No value is written beside R1, so I chose " + fmtOhms(390)))
    }

    @Test func askedForWhenNotASimpleLoop() {
        var n = N(5, [P("PI", "board", "Raspberry Pi"), P("R1", "resistor", ""), P("D1", "led")], [["PI.GPIO18", "R1.1"], ["R1.2", "D1.A"], ["D1.K", "PI.GND"]])
        #expect(chooseNetValues(&n).isEmpty)
        #expect(analyse(n).findings.map(\.title).contains("R1 (resistor) has no value written"))
    }
}

@Suite("A plain diode the wrong way round") struct BackwardsDiode {
    let parts = [P("B1", "battery", "9V"), P("R1", "resistor", "390"), P("D1", "diode", "")]

    @Test func stopsWhenItBlocksTheOnlyPath() {
        let v = analyse(N(9, parts, [["B1.+", "R1.1"], ["R1.2", "D1.K"], ["D1.A", "B1.-"]]))
        #expect(v.level == .stop)
        let stop = v.findings.first { $0.level == .stop }
        #expect(stop?.title.hasPrefix("D1 ") == true && stop?.title.hasSuffix(" is the wrong way round") == true)
        #expect(stop?.detail.contains("If you meant an LED, draw its two small arrows") == true)
    }

    @Test func fineForwards() {
        let v = analyse(N(9, parts, [["B1.+", "R1.1"], ["R1.2", "D1.A"], ["D1.K", "B1.-"]]))
        #expect(!v.findings.contains { $0.title.contains("wrong way round") })
    }

    @Test func leftAloneAcrossALoadThatStillDrawsCurrent() {
        let v = analyse(N(9, [P("B1", "battery", "9V"), P("R1", "resistor", "1k"), P("D1", "diode", "1N4007")],
                          [["B1.+", "R1.1", "D1.K"], ["R1.2", "D1.A", "B1.-"]]))
        #expect(!v.findings.contains { $0.title.contains("wrong way round") })
    }
}

@Suite("Turning a part round from the whole-circuit check") struct TurningRound {
    let nets = [["B1.+", "R1.1"], ["R1.2", "D1.K"], ["D1.A", "B1.-"]]

    @Test func offeredOnABackwardsLedAndGivesGo() {
        let n = N(9, [P("B1", "battery", "9V"), P("R1", "resistor", "390"), P("D1", "led", c: "red")], nets)
        let v = analyse(n)
        #expect(v.level == .stop)
        #expect(v.findings.first { $0.level == .stop }?.flip == "D1")
        let fixed = turnRound(n, "D1")
        #expect(fixed.nets == [["B1.+", "R1.1"], ["R1.2", "D1.A"], ["D1.K", "B1.-"]])
        #expect(analyse(fixed).level == .go)
        #expect(n.nets[1] == ["R1.2", "D1.K"]) // the original is left as it was
    }

    @Test func offeredOnABackwardsPlainDiodeThatBlocks() {
        let n = N(9, [P("B1", "battery", "9V"), P("R1", "resistor", "390"), P("D1", "diode", "")], nets)
        #expect(analyse(n).findings.first { $0.level == .stop }?.flip == "D1")
        #expect(!analyse(turnRound(n, "D1")).findings.contains { $0.title.contains("wrong way round") })
    }

    @Test func leavesAPartWithMoreThanTwoLegsAlone() {
        let n = N(9, [P("Q1", "npn", "2N2222")], [["Q1.B", "Q1.C"]])
        #expect(turnRound(n, "Q1") == n)
    }
}

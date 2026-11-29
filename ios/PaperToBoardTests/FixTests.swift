/* "Fix it for me", ported case for case from the web app's tests/fix.test.ts with the same expected
   words, so the iPhone and the web describe every change identically. */
import Foundation
import Testing
@testable import PaperToBoard

private func P(_ id: String, _ k: String, _ x: String? = nil, c: String? = nil) -> ModelNetPart { ModelNetPart(id: id, k: k, x: x, c: c) }
private func N(_ v: Double? = nil, _ parts: [ModelNetPart], _ nets: [[String]]) -> Netlist { fromNetModel(ModelNetlist(v: v, parts: parts, nets: nets)) }

/// Drawing 18, as the cloud reads it: an Arduino switching a motor through a transistor, no base resistor, no diode.
private let drawing18 = N(6, [P("U1", "board", "Arduino"), P("Q1", "npn", "2N2222"), P("M1", "motor"), P("B1", "battery", "6V")],
                          [["U1.D9", "Q1.B"], ["U1.GND", "Q1.E"], ["M1.2", "Q1.C"], ["Q1.E", "B1.-"], ["M1.1", "B1.+"]])

private let shorted = N(9, [P("B1", "battery", "9V")], [["B1.+", "B1.-"]])

@Suite("Fix it for me") struct FixItForMe {
    @Test func addsTheBaseResistorAndTheMotorDiodeToDrawing18() throws {
        let before = analyse(drawing18)
        #expect(before.level == .stop)
        #expect(canFix(before))
        let f = fixAll(drawing18)
        #expect(f.verdict.level != .stop)
        #expect(f.left.filter { $0.level == .stop }.isEmpty)
        #expect(f.added == ["R1", "D1"])
        let r = try #require(f.net.parts.first { $0.id == "R1" })
        #expect(r.kind == .resistor)
        #expect(r.ohms == 1000)
        // R1 sits between pin 9 and the base; the base no longer touches pin 9.
        #expect(try #require(f.net.nets.first { $0.contains("Q1.B") }).sorted() == ["Q1.B", "R1.2"])
        #expect(try #require(f.net.nets.first { $0.contains("U1.D9") }).sorted() == ["R1.1", "U1.D9"])
        // D1 across the motor: plain end on the collector side, striped end on the battery's +.
        #expect(try #require(f.net.nets.first { $0.contains("D1.A") }).contains("Q1.C"))
        #expect(try #require(f.net.nets.first { $0.contains("D1.K") }).contains("B1.+"))
        #expect(f.changes.map(\.text) == [
            "Added R1, a 1 kΩ resistor, between Arduino pin 9 and Q1's base (B).",
            "Added D1, a 1N4007 diode, across M1 (DC motor), its striped end towards the battery's + (red lead).",
        ])
        #expect(f.changes[0].why.contains("needs a base resistor"))
        // The fixed circuit goes on a breadboard.
        #expect(placeNet(f.net).items.count > 0)
    }

    @Test func turnsABackwardsLEDRound() {
        let f = fixAll(N(9, [P("B1", "battery", "9V"), P("R1", "resistor", "390"), P("D1", "led", c: "red")], [["B1.+", "R1.1"], ["R1.2", "D1.K"], ["D1.A", "B1.-"]]))
        #expect(f.verdict.level == .go)
        #expect(f.changed == ["D1"])
        #expect(f.changes.first?.text == "Turned D1 (red LED) round.")
    }

    @Test func putsAResistorInFrontOfAnLEDThatHasNone() {
        let f = fixAll(N(9, [P("B1", "battery", "9V"), P("D1", "led", c: "red"), P("D2", "led", c: "green"), P("R1", "resistor", "330")],
                         [["B1.+", "D1.A", "R1.1"], ["D1.K", "B1.-", "D2.K"], ["R1.2", "D2.A"]]))
        #expect(f.added == ["R2"])
        #expect(f.net.parts.first { $0.id == "R2" }?.ohms == 390)
        #expect(f.verdict.findings.filter { $0.level == .stop }.isEmpty)
    }

    @Test func changesAResistorThatLetsTooMuchThrough() {
        let f = fixAll(N(9, [P("B1", "battery", "9V"), P("R1", "resistor", "100"), P("D1", "led", c: "red"), P("U1", "board", "Arduino")],
                         [["B1.+", "R1.1"], ["R1.2", "D1.A"], ["D1.K", "B1.-"]]))
        #expect(f.changes.first?.text == "Changed R1 from 100 Ω to 390 Ω.")
    }

    @Test func addsAPullDownToAButtonInputAndJoinsABoardsGroundToTheBattery() {
        let f = fixAll(N(5, [P("U1", "board", "Arduino"), P("S1", "button"), P("B1", "battery", "5V"), P("R1", "resistor", "220"), P("D1", "led")],
                         [["U1.D2", "S1.1"], ["S1.2", "U1.5V"], ["B1.+", "R1.1"], ["R1.2", "D1.A"], ["D1.K", "B1.-"], ["U1.GND", "U1.GND2"]]))
        let texts = f.changes.map(\.text).joined(separator: "\n")
        #expect(texts.contains("Added R2, a 10 kΩ resistor, from Arduino pin 2 to Arduino GND"))
        #expect(!f.verdict.findings.contains { $0.title.contains("floats") })
    }

    @Test func leavesWhatItCannotFixAndSaysSo() {
        let f = fixAll(shorted)
        #expect(f.changes.isEmpty)
        #expect(f.left.map(\.title).contains("The battery is shorted"))
        #expect(!canFix(analyse(shorted)))
    }

    @Test func neverChangesTheNetlistItWasGiven() {
        let n = drawing18, copy = drawing18
        _ = fixAll(n)
        #expect(n == copy)
    }

    @Test func namesNewPartsAfterTheOnesAlreadyThere() {
        let n = N(9, [P("R1", "resistor"), P("R3", "resistor"), P("RV1", "pot")], [])
        #expect(newId(n, .resistor) == "R4")
        #expect(newId(n, .diode) == "D1")
    }

    /// The diagram gets the netlist in the web's shape: the TypeScript kind and board names.
    @Test func handsTheDiagramTheWebsNames() throws {
        let f = fixAll(drawing18)
        let s = diagramInput(f.net, added: f.added, changed: f.changed)
        let d = try #require(try JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any])
        let net = try #require(d["net"] as? [String: Any])
        let parts = try #require(net["parts"] as? [[String: Any]])
        #expect(parts.map { $0["kind"] as? String } == ["board", "npn", "motor", "battery", "resistor", "diode"])
        #expect(parts[0]["board"] as? String == "arduino")
        #expect(d["added"] as? [String] == ["R1", "D1"])
        #expect((net["nets"] as? [[String]])?.count == f.net.nets.count)
    }
}

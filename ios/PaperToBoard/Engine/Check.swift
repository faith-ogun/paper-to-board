/* The safety check, ported from src/engine/check.ts. Plain arithmetic with Ohm's law. The model
   never takes part in this. */
import Foundation

enum Level: String, Sendable { case go, warn, stop, wait }

struct Fix {
    let label: String
    let apply: (inout Circuit) -> Void
}

struct Verdict {
    var level: Level = .go
    var word: String? = nil
    var title = ""
    var detail = ""
    var maths: [String] = []
    var nums: [(String, String)] = []
    var fix: Fix? = nil
    var notes: [String] = []

    var shownWord: String { word ?? ["go": "GO", "stop": "STOP", "warn": "CHECK", "wait": "WAITING"][level.rawValue]! }
}

func check(_ c: Circuit) -> Verdict {
    var v = verdict(c)
    if let note = chosenLoopNote(c) { v.notes.insert(note, at: 0) }
    return v
}

private func verdict(_ c: Circuit) -> Verdict {
    let V = c.volts, ch = c.chain
    let leds = ch.filter(\.isLed)
    let res = ch.filter(\.isResistor)
    let btn = ch.contains(.button)

    if ch.isEmpty {
        return Verdict(level: .wait, word: "WAITING", title: "Add the parts from your drawing",
                       detail: "Add them in the order the current meets them, starting from the + side of the battery.")
    }
    if !(V > 0) { return Verdict(level: .stop, title: "No supply voltage", detail: "Write the voltage beside the battery so the check can run.") }
    // No value written, and nothing fixes the right size (no LED in the loop, or two blank resistors):
    // ask for it. Never guess a number, and never stop for it.
    if res.contains(where: { !($0.ohms > 0) }) {
        return Verdict(level: .wait, word: "WAITING", title: "Write the resistor's value",
                       detail: "No value is written beside the resistor, so the check cannot work out the current. Write it beside the zigzag, for example 390 or 4k7.")
    }
    if leds.isEmpty && res.isEmpty {
        return Verdict(level: .stop, title: "Pressing the button would short the battery",
                       detail: "With nothing to resist it, the battery pushes as much current as it can. The wires and the battery get hot, and a 9 V battery can burn your fingers.")
    }
    if let i = ch.firstIndex(where: { if case .led(_, false) = $0 { return true }; return false }), case .led(let colour, _) = ch[i] {
        return Verdict(level: .stop, title: "The \(colour.rawValue) LED is the wrong way round",
                       detail: "An LED only lets current through one way, so nothing will light. " + (V > 5 ? fmtV(V) + " backwards is also more than the 5 V most LEDs can take in reverse. " : "") + "Its triangle should point away from the + side.",
                       fix: Fix(label: "Turn it round") { c2 in if case .led(let col, _) = c2.chain[i] { c2.chain[i] = .led(colour: col, forward: true) } })
    }

    let vf = leds.reduce(0.0) { s, p in if case .led(let col, _) = p { return s + (forwardVolts[col] ?? 2.0) }; return s }
    let R = res.reduce(0.0) { $0 + $1.ohms }

    if leds.isEmpty {
        let I = V / R
        let nums = [("Supply", fmtV(V)), ("Resistance", fmtOhms(R)), ("Current", num(I * 1000, 1) + " mA")]
        if let hot = res.first(where: { I * I * $0.ohms > kitWatts }) {
            return Verdict(level: .stop, title: "The \(fmtOhms(hot.ohms)) resistor would get hot",
                           detail: "It would turn \(num(I * I * hot.ohms)) W into heat, more than the 0.25 W a kit resistor can take.",
                           maths: [fmtV(V) + " ÷ " + fmtOhms(R) + " = " + num(I * 1000, 1) + " mA"], nums: nums)
        }
        return Verdict(level: .go, title: "Safe, but nothing lights up", detail: "There is no LED in this loop, so nothing will glow. About \(num(I * 1000, 1)) mA flows.", nums: nums)
    }

    if V <= vf + 0.2 {
        return Verdict(level: .warn, title: "Not enough voltage to light " + (leds.count > 1 ? "these LEDs" : "the LED"),
                       detail: (leds.count > 1 ? "Together the LEDs need" : "The LED needs") + " about " + fmtV(vf) + " before it lights. The supply gives " + fmtV(V) + ".",
                       nums: [("Supply", fmtV(V)), ("LEDs need", fmtV(vf))])
    }

    if R == 0 {
        let need = (V - vf) / targetAmps, pick = nextE12(need), at = ch.firstIndex(where: \.isLed) ?? 0
        return Verdict(level: .stop, title: "No resistor: the LED will burn out",
                       detail: "An LED cannot limit its own current. Straight across " + fmtV(V) + " it takes far more than the 20 mA it is made for, and burns out, often at once.",
                       maths: ["(" + fmtV(V) + " − " + fmtV(vf) + ") ÷ 20 mA = " + String(Int(need.rounded())) + " Ω", "next standard value up: " + fmtOhms(pick)],
                       fix: Fix(label: "Add a " + fmtOhms(pick) + " resistor") { c2 in c2.chain.insert(.resistor(ohms: pick), at: max(0, at)) })
    }

    let I = (V - vf) / R, mA = I * 1000
    let nums = [("Supply", fmtV(V)), (leds.count > 1 ? "LEDs use" : "LED uses", fmtV(vf)), ("Resistance", fmtOhms(R)), ("Current", num(mA, 1) + " mA")]
    let maths = ["(" + fmtV(V) + " − " + fmtV(vf) + ") ÷ " + fmtOhms(R) + " = " + num(mA, 1) + " mA"]
    let need = (V - vf) / targetAmps, pick = nextE12(need)
    let swap: Fix? = res.count == 1 ? Fix(label: "Change it to " + fmtOhms(pick)) { c2 in
        if let k = c2.chain.firstIndex(where: \.isResistor) { c2.chain[k] = .resistor(ohms: pick, chosen: c2.chain[k].chosen) }
    } : nil
    let hot = res.first { I * I * $0.ohms > kitWatts }
    let notes = btn ? ["The LED lights only while the button is pressed."] : []

    if mA > 30 {
        return Verdict(level: .stop, title: "Too much current: " + num(mA, 0) + " mA",
                       detail: "LEDs are made for about 20 mA. At " + num(mA, 0) + " mA it overheats and fails.",
                       maths: maths + ["for 20 mA: (" + fmtV(V) + " − " + fmtV(vf) + ") ÷ 20 mA = " + String(Int(need.rounded())) + " Ω, so " + fmtOhms(pick)],
                       nums: nums, fix: swap, notes: notes)
    }
    if let hot {
        return Verdict(level: .stop, title: "The \(fmtOhms(hot.ohms)) resistor would get hot",
                       detail: "It would turn \(num(I * I * hot.ohms)) W into heat, more than the 0.25 W a kit resistor can take.",
                       maths: maths, nums: nums, notes: notes)
    }
    if mA > 20.5 {
        return Verdict(level: .warn, title: "A little over 20 mA", detail: "It will work, but the LED runs hot and will not last as long. A slightly bigger resistor fixes it.",
                       maths: maths, nums: nums, fix: swap, notes: notes)
    }
    if mA < 1 {
        return Verdict(level: .warn, title: "Very dim", detail: "Under 1 mA the LED will barely glow. Around " + fmtOhms(pick) + " gives normal brightness.",
                       maths: maths, nums: nums, fix: swap, notes: notes)
    }
    let P = I * I * R
    return Verdict(level: .go, title: "Safe to build",
                   detail: "About " + num(mA, 0) + " mA flows, " + (mA < 5 ? "so the LED will be lit but dimmer than usual." : "a normal brightness for an LED.") + " The resistor turns " + num(P) + " W into heat, well under the 0.25 W a kit resistor can take.",
                   maths: maths, nums: nums, notes: notes)
}

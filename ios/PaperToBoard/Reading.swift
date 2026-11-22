/* What the models are asked for: the circuit as one loop, each drawn symbol its own entry with only
   the fields that kind of part has. The same typed answer is asked of Apple's on-device model and of
   Gemini in the cloud through Firebase AI Logic. Version 1 gave every entry a value, a colour and a
   direction, and the on-device model merged a resistor and an LED into one entry (2 of 5 right on
   21 Nov 2026); a kind per entry took it to 4 of 5. The model reads; code decides. */
import FoundationModels

@Generable(description: "What a circuit drawing shows, read as one loop starting at the battery's + terminal")
struct Reading {
    @Guide(description: "The supply voltage written beside the battery, or 9 if none is written")
    var v: Double
    @Guide(description: "One entry for every symbol drawn on the loop, in the order the current meets them from the + terminal. A resistor and an LED are always two separate entries. Empty if only a battery and wire are drawn.")
    var p: [DrawnPart]
    @Guide(description: "True if the wire splits, parts sit side by side, or there are parts other than resistors, LEDs and buttons")
    var m: Bool
}

@Generable(description: "One symbol drawn on the loop")
enum DrawnPart {
    /// A zigzag or a rectangle, with its value exactly as written beside it, for example 390, 1k or 4k7.
    case resistor(value: String)
    /// A triangle with a bar and two small arrows. Its colour if written, otherwise red; forward is true if the triangle points the way the current travels.
    case led(colour: String, forward: Bool)
    /// A switch with a push bar.
    case button
}

let readPrompt = """
This image is an electronic circuit diagram with one loop. It may be hand-drawn, on a whiteboard, \
printed in a book, or a screenshot. Start at the + terminal of the battery (the longer plate, or the \
side marked +), follow the wire, and list every symbol in the order the current meets it until you \
are back at the battery: each resistor, each LED and each button is its own entry. Only list symbols \
that are actually drawn, and copy values exactly as written.
"""

extension Reading {
    /// The model's answer as a circuit the engine can check. Values are parsed by code, never trusted.
    var circuit: Circuit {
        let volts = v > 0 && v <= 48 ? v : 9
        return Circuit(volts: volts, chain: p.map { part in
            switch part {
            case .resistor(let value): return .resistor(ohms: parseOhms(value))
            case .led(let colour, let forward): return .led(colour: parseColour(colour), forward: forward)
            case .button: return .button
            }
        })
    }
}

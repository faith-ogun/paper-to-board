/* What the cloud model is asked when a drawing is more than one loop: the whole circuit as a netlist.
   No Firebase import here, so the engine tests can use it. The model reads; net.ts normalises;
   analyse.ts decides.

   The on-device model keeps its tiny one-loop shape (reading.ts), because that is what it reads well
   and quickly. When it says a drawing is beyond it (a split wire, a part it does not know), or the
   person asks for the cloud, Gemini 3.8 Flash reads the picture at full size into this richer shape. */
import { fromNetModel, type Netlist, type ModelNetlist } from '../engine/net';
import { parseReading } from './reading';

export const NET_KINDS = [
  'battery', 'resistor', 'led', 'diode', 'zener', 'capacitor', 'ecap', 'button', 'switch', 'pot', 'ldr', 'thermistor',
  'buzzer', 'motor', 'speaker', 'npn', 'pnp', 'nmos', 'pmos', 'opamp', 'timer555', 'regulator', 'logic', 'relay',
  'servo', 'board', 'module', 'ground', 'other',
] as const;

export const NET_PROMPT =
  'This picture shows an electronic circuit: a hand sketch, a whiteboard, a textbook figure or a screenshot. Read it as a netlist: every component that is drawn, and which of their pins are joined by wires. ' +
  'Answer with JSON only, of this shape: {"v":<main supply volts>,"parts":[{"id":"R1","k":"resistor","x":"390","c":""}],"nets":[["B1.+","R1.1"]],"u":["anything you could not read"]}. ' +
  'parts: one object per drawn component. id is a short unique label: the one written on the drawing if there is one (R1, D2, Q1), otherwise make one up (R1, R2, D1, C1, Q1, U1, M1, PI). ' +
  'k is one of: ' + NET_KINDS.join(', ') + '. Use "ecap" for an electrolytic or polarised capacitor (one plate curved or marked +), "board" for a microcontroller board such as an Arduino, a Raspberry Pi, an ESP32 or a micro:bit, "module" for any other labelled box with pins, "ground" for each ground symbol. ' +
  'x is the value or name exactly as written beside the part (for example "390", "4k7", "100uF 16V", "2N2222", "BC547", "Raspberry Pi 4", "7805", "74HC00", "SG90"), or "" if nothing is written. c is an LED\'s colour if written, else "". ' +
  'Pin names: battery + and -. resistor, capacitor, button, switch, ldr, thermistor, buzzer, motor, speaker: 1 and 2. led, diode, zener: A (anode, the flat side of the triangle) and K (cathode, the side with the bar). ecap: + and -. pot: 1, W (the wiper, the arrow) and 2. npn and pnp: B, C, E. nmos and pmos: G, D, S. opamp: IN+, IN-, OUT, V+, V-. timer555: its pin numbers 1 to 8. regulator: IN, GND, OUT. servo: V (power, red wire), G (ground) and S (signal). ground: G. board, module, logic, relay and other: the pin label written where the wire meets it, for example GPIO18, 5V, 3V3, GND, D9, A0, VCC, OUT. ' +
  'nets: one list per connected group of wires. Each entry is id.pin, for example "R1.2", "D1.A", "PI.GPIO18", "U1.3". Wires that meet at a dot are joined; wires that cross without a dot are not. Every pin that is wired to something appears in exactly one net. ' +
  'v is the voltage written beside the battery or main supply, or 9 if none is written. ' +
  'Only list what is drawn. Do not invent values or connections. Put anything you could not read clearly into u as a short phrase.';

/** Plain JSON Schema for the netlist; reader.ts builds the SDK form from the same fields. */
export const NET_JSON_SCHEMA = {
  type: 'object',
  properties: {
    v: { type: 'number' },
    parts: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, k: { type: 'string', enum: [...NET_KINDS] }, x: { type: 'string' }, c: { type: 'string' } },
        required: ['id', 'k'],
      },
    },
    nets: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
    u: { type: 'array', items: { type: 'string' } },
  },
  required: ['v', 'parts', 'nets'],
} as const;

/** The model's reply as a Netlist. */
export function readNetlist(text: string): Netlist {
  return fromNetModel(parseReading(text) as unknown as ModelNetlist);
}

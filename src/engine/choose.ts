/* A resistor drawn with no value. The code never guesses a number for it. Where the circuit fixes
   the right size, a resistor in series with LEDs, it chooses that size, marks it as chosen, and
   says so; the person can write or type another. Anywhere else, the check asks for the value. */
import type { Circuit, LedPart, ResistorPart } from './types';
import { partName, type Netlist, type NetPart } from './net';
import { VF, TARGET_AMPS, nextE12, fmtOhms, fmtV } from './units';

const SERIES_KINDS = new Set(['battery', 'resistor', 'led', 'diode', 'button', 'switch']);

/** The one-loop path: fills one blank resistor beside LEDs. Returns the chosen value, or null. */
export function chooseLoopValue(c: Circuit): number | null {
  const res = c.chain.filter((p): p is ResistorPart => p.kind === 'resistor');
  const blank = res.filter((p) => !(p.ohms > 0));
  const leds = c.chain.filter((p): p is LedPart => p.kind === 'led');
  if (blank.length !== 1 || !leds.length || !(c.volts > 0)) return null;
  const vf = leds.reduce((s, p) => s + (VF[p.colour] ?? 2), 0);
  const known = res.reduce((s, p) => s + (p.ohms > 0 ? p.ohms : 0), 0);
  const want = (c.volts - vf) / TARGET_AMPS - known;
  if (!(want > 0)) return null;
  const pick = nextE12(Math.max(10, want));
  blank[0].ohms = pick;
  blank[0].chosen = true;
  return pick;
}

export function chosenLoopNote(c: Circuit): string | null {
  const r = c.chain.find((p): p is ResistorPart => p.kind === 'resistor' && !!p.chosen);
  if (!r) return null;
  return 'No value is written beside the resistor, so I chose ' + fmtOhms(r.ohms) + ', the right size for ' +
    (c.chain.filter((p) => p.kind === 'led').length > 1 ? 'these LEDs' : 'this LED') + ' at ' + fmtV(c.volts) +
    '. Write a value beside it, or tap it above to type another.';
}

/** The netlist path: in a single series loop (every wire joins exactly two legs) powered by one
    battery, fills one blank resistor beside LEDs. Returns the parts it filled. */
export function chooseNetValues(n: Netlist): NetPart[] {
  const bats = n.parts.filter((p) => p.kind === 'battery');
  if (bats.length !== 1 || n.parts.some((p) => !SERIES_KINDS.has(p.kind))) return [];
  if (!n.nets.length || n.nets.some((x) => x.length !== 2)) return [];
  const res = n.parts.filter((p) => p.kind === 'resistor');
  const blank = res.filter((p) => !((p.ohms ?? 0) > 0));
  const leds = n.parts.filter((p) => p.kind === 'led');
  if (blank.length !== 1 || !leds.length) return [];
  const V = bats[0].volts ?? n.volts;
  const vf = leds.reduce((s, p) => s + (VF[p.colour ?? 'red'] ?? 2), 0) + 0.7 * n.parts.filter((p) => p.kind === 'diode').length;
  const known = res.reduce((s, p) => s + ((p.ohms ?? 0) > 0 ? p.ohms! : 0), 0);
  const want = (V - vf) / TARGET_AMPS - known;
  if (!(want > 0)) return [];
  const pick = nextE12(Math.max(10, want));
  blank[0].ohms = pick;
  blank[0].chosen = true;
  return [blank[0]];
}

export function chosenNetNote(n: Netlist, r: NetPart): string {
  const leds = n.parts.filter((p) => p.kind === 'led').length;
  return 'No value is written beside ' + r.id + ', so I chose ' + fmtOhms(r.ohms ?? 0) + ', the right size for ' +
    (leds > 1 ? 'these LEDs' : 'the LED') + '. Write a value beside it, or tap ' + partName(r).split(' ')[0] + ' to type another.';
}

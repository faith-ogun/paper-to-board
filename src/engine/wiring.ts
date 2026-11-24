/* Words for any circuit: what each pin is called in your hand, the wiring list, the steps, the parts
   list and a plain description. Written by code from the netlist, so the same drawing always gives
   the same instructions. */
import { BOARDS, KINDS, boardPin, partOf, pinOf, partName, valueAndKind, type Netlist, type NetPart } from './net';
import { bandWords, cap, fmtOhms, fmtV, joinAnd } from './units';

const TIMER_PINS = ['', 'GND', 'trigger', 'output', 'reset', 'control', 'threshold', 'discharge', 'VCC'];

/** Leg order for common transistors and regulators, flat face towards you, legs down, left to right. */
export function legOrder(p: NetPart): string | null {
  const v = p.value.toUpperCase().replace(/\s+/g, '');
  if (/BC5[45]\d/.test(v)) return 'C, B, E';
  if (/2N2222|PN2222|2N3904|2N3906|2N4401|2N4403/.test(v)) return 'E, B, C';
  if (/TIP1[2-4]\d|TIP3\d|TIP4\d/.test(v)) return 'B, C, E';
  if (/IRF\d|IRLZ|IRL\d|FQP|STP\d/.test(v)) return 'G, D, S';
  if (/2N7000/.test(v)) return 'S, G, D';
  if (/78\d\d|79\d\d|LM317|1117/.test(v)) return /LM317/.test(v) ? 'ADJ, OUT, IN' : /1117/.test(v) ? 'GND, OUT, IN' : 'IN, GND, OUT';
  return null;
}

const opampPin = (p: NetPart, pin: string): string => {
  const v = p.value.toUpperCase();
  const map: Record<string, Record<string, number>> = {
    741: { 'IN-': 2, 'IN+': 3, OUT: 6, 'V+': 7, 'V-': 4 },
    358: { OUT: 1, 'IN-': 2, 'IN+': 3, 'V-': 4, 'V+': 8 },
    324: { OUT: 1, 'IN-': 2, 'IN+': 3, 'V+': 4, 'V-': 11 },
    '071': { 'IN-': 2, 'IN+': 3, OUT: 6, 'V+': 7, 'V-': 4 },
  };
  const key = Object.keys(map).find((k) => v.includes(k));
  return key && map[key][pin] ? ' (pin ' + map[key][pin] + ')' : '';
};

/** What a pin is called when it is in your hand. */
export function pinLabel(p: NetPart, pin: string): string {
  const who = p.id;
  switch (p.kind) {
    case 'battery': return pin === '+' ? 'the battery\'s + (red lead)' : 'the battery\'s − (black lead)';
    case 'led': return pin === 'A' ? who + '\'s long leg (+)' : who + '\'s short leg (−)';
    case 'diode': case 'zener': return pin === 'A' ? who + '\'s plain end' : who + '\'s striped end';
    case 'ecap': return pin === '+' ? who + '\'s long leg (+)' : who + '\'s − leg (the striped side)';
    case 'pot': return pin === 'W' ? who + '\'s middle pin' : who + '\'s ' + (pin === '1' ? 'left' : 'right') + ' pin';
    case 'npn': case 'pnp': return who + '\'s ' + ({ B: 'base', C: 'collector', E: 'emitter' } as Record<string, string>)[pin] + ' (' + pin + ')';
    case 'nmos': case 'pmos': return who + '\'s ' + ({ G: 'gate', D: 'drain', S: 'source' } as Record<string, string>)[pin] + ' (' + pin + ')';
    case 'opamp': return who + '\'s ' + ({ 'IN+': '+ input', 'IN-': '− input', OUT: 'output', 'V+': '+ supply', 'V-': '− supply' } as Record<string, string>)[pin] + opampPin(p, pin);
    case 'timer555': return who + ' pin ' + pin + ' (' + TIMER_PINS[Number(pin)] + ')';
    case 'regulator': return who + '\'s ' + pin + ' pin';
    case 'servo': return pin === 'V' ? 'the servo\'s red wire (+)' : pin === 'G' ? 'the servo\'s brown or black wire (ground)' : 'the servo\'s orange or yellow wire (signal)';
    case 'board': {
      const info = BOARDS[p.board ?? 'other'], bp = boardPin(p.board ?? 'other', pin);
      const name = info.name === 'board' ? (p.value || who) : info.name;
      return name + ' ' + bp.name + (bp.phys && bp.name !== 'pin ' + bp.phys ? ' (pin ' + bp.phys + ')' : '');
    }
    case 'module': case 'logic': case 'relay': case 'other': return (p.value || who) + ' ' + pin;
    default: return (pin === '1' ? 'one leg of ' : 'the other leg of ') + who;
  }
}

export interface Wire { a: string; b: string }

const isPower = (n: Netlist, ref: string): boolean => {
  const p = n.parts.find((x) => x.id === partOf(ref));
  if (!p) return false;
  if (p.kind === 'battery') return true;
  if (p.kind === 'board') return ['5v', '3v3', 'vin'].includes(boardPin(p.board ?? 'other', pinOf(ref)).role);
  return false;
};

/** One wire per pair of pins that must be joined, power last: each net becomes a chain of wires. */
export function wires(n: Netlist): Wire[] {
  const out: Wire[] = [];
  for (const net of n.nets) {
    if (net.length < 2) continue;
    const order = [...net].sort((x, y) => Number(isPower(n, x)) - Number(isPower(n, y)));
    for (let i = 1; i < order.length; i++) out.push({ a: order[i - 1], b: order[i] });
  }
  return out.sort((x, y) => Number(isPower(n, x.a) || isPower(n, x.b)) - Number(isPower(n, y.a) || isPower(n, y.b)));
}

const byId = (n: Netlist, ref: string): NetPart => n.parts.find((p) => p.id === partOf(ref))!;
export const wireText = (n: Netlist, w: Wire): string => pinLabel(byId(n, w.a), pinOf(w.a)) + ' to ' + pinLabel(byId(n, w.b), pinOf(w.b));

/** The steps when the circuit is built from the wiring list. */
export function netSteps(n: Netlist): string[] {
  const ws = wires(n);
  const lay = 'Lay out the parts: ' + joinAnd(n.parts.map((p) => partName(p))) + '. Keep the power disconnected until the last step.';
  const steps = [lay];
  ws.forEach((w) => {
    const power = isPower(n, w.a) || isPower(n, w.b);
    steps.push((power ? 'Power: connect ' : 'Connect ') + '<b>' + esc(pinLabel(byId(n, w.a), pinOf(w.a))) + '</b> to <b>' + esc(pinLabel(byId(n, w.b), pinOf(w.b))) + '</b>.');
  });
  steps.push('Check every wire against the list once more, then switch on. If anything gets warm or smells, disconnect the power at once.');
  return steps;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The shopping list for any circuit. */
export function netPartsList(n: Netlist): string[] {
  const m = new Map<string, { name: string; k: number }>();
  for (const p of n.parts) {
    let name: string;
    switch (p.kind) {
      case 'resistor': name = (p.ohms ? fmtOhms(p.ohms) + ' resistor (' + bandWords(p.ohms) + ')' : 'Resistor (value not read)'); break;
      case 'led': name = cap(p.colour ?? 'red') + ' LED'; break;
      case 'battery': name = (p.volts === 9 ? '9 V battery with a snap clip' : fmtV(p.volts ?? n.volts) + ' battery or supply'); break;
      case 'board': name = BOARDS[p.board ?? 'other'].name === 'board' ? (p.value || 'Microcontroller board') : (p.value || BOARDS[p.board ?? 'other'].name); break;
      default: {
        const lo = legOrder(p);
        name = cap(valueAndKind(p.value, KINDS[p.kind].name)) + (lo ? ' (legs ' + lo + ', flat face towards you)' : '');
      }
    }
    m.set(name, { name, k: (m.get(name)?.k ?? 0) + 1 });
  }
  const wireCount = wires(n).length;
  return [...m.values()].map((x) => (x.k > 1 ? x.k + ' × ' : '') + x.name)
    .concat(['Jumper wires: about ' + Math.max(2, wireCount), 'Breadboard (half size is enough)']);
}

/** A compact description for the explainer prompt. */
export function describeNet(n: Netlist): string {
  const parts = n.parts.map((p) => partName(p)).join('; ');
  const conns = wires(n).map((w) => wireText(n, w)).join('; ');
  return 'Parts: ' + parts + '. Connections: ' + conns + '.';
}

/** What the circuit is, in plain English, written by code. */
export function explainNetText(n: Netlist): string {
  const kinds = [...new Set(n.parts.map((p) => (p.kind === 'board' ? BOARDS[p.board ?? 'other'].name : KINDS[p.kind].name)))];
  const sources = n.parts.filter((p) => p.kind === 'battery' || p.kind === 'board').map((p) => (p.kind === 'battery' ? 'a ' + fmtV(p.volts ?? n.volts) + ' battery' : 'the ' + BOARDS[p.board ?? 'other'].name));
  return 'This circuit has ' + n.parts.length + ' parts (' + joinAnd(kinds) + ') joined by ' + wires(n).length + ' wires' +
    (sources.length ? ', powered by ' + joinAnd(sources) : '') + '. Ask for an explanation below for what it does, in your language.';
}

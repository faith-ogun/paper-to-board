/* The breadboard for any circuit. Every leg of every part goes in a hole; holes in one five-hole
   strip are joined inside the board; strips that belong to the same wire are joined with jumper
   wires; the supply sits on the rails; boards, servos, motors and batteries stay off the board on
   leads. Each item placed is one build step, power last.

   A half-size board has 30 columns; a circuit that needs more is laid out on a full-size one (60). */
import { KINDS, boardPin, netIndex, partOf, pinOf, valueAndKind, type Netlist, type NetPart } from './net';
import { legOrder, pinLabel } from './wiring';
import { bandWords, fmtOhms, fmtV } from './units';

export type Rail = 'tp' | 'tn' | 'bp' | 'bn';
export interface Hole { row: string; col: number }
export type NetItem =
  | { t: 'part'; id: string; legs: { pin: string; hole: Hole }[] }
  | { t: 'chip'; id: string; col: number; pins: number }
  | { t: 'jump'; a: Hole; b: Hole; colour: string }
  | { t: 'lead'; id: string; pin: string; hole: Hole; colour: string; power: boolean };

export interface NetPlan { items: NetItem[]; maxCol: number; cols: number; offboard: string[]; rails: Partial<Record<Rail, number>> }

const TWO = new Set(['resistor', 'led', 'diode', 'zener', 'capacitor', 'ecap', 'button', 'switch', 'ldr', 'thermistor', 'buzzer']);
const THREE = new Set(['npn', 'pnp', 'nmos', 'pmos', 'pot', 'regulator']);
const SPAN: Record<string, number> = { resistor: 4, ldr: 3, thermistor: 3, diode: 4, zener: 4, led: 1, capacitor: 1, ecap: 1, button: 2, switch: 2, buzzer: 2 };
const TOP = ['a', 'b', 'c', 'd', 'e'], BOT = ['f', 'g', 'h', 'i', 'j'];
const WIRE_COLOURS = ['#e5b80b', '#2a9d4b', '#1f63c6', '#e07a1f', '#8e44ad', '#ffffff'];
export const isRail = (row: string): row is Rail => row === 'tp' || row === 'tn' || row === 'bp' || row === 'bn';

/** Pins of a chip in the order it is numbered, when its pins are numbers 1 to n. */
function chipPins(n: Netlist, p: NetPart): number {
  if (p.kind === 'timer555') return 8;
  if (p.kind === 'opamp') return /324/.test(p.value) ? 14 : 8;
  if (p.kind === 'logic') {
    const nums = n.nets.flat().filter((r) => partOf(r) === p.id).map((r) => Number(pinOf(r)));
    if (nums.length && nums.every((x) => x >= 1 && x <= 16)) return Math.max(...nums) > 14 ? 16 : 14;
  }
  return 0;
}
const OPAMP_PINS: Record<string, Record<string, number>> = {
  8: { OUT: 6, 'IN-': 2, 'IN+': 3, 'V-': 4, 'V+': 7 },
};

export function placeNet(n: Netlist): NetPlan {
  const items: NetItem[] = [];
  const netOf = (p: NetPart, pin: string): number => netIndex(n, p.id + '.' + pin);

  /* Rails: the main supply on the top pair, a second positive (3V3, a regulator's output) on the bottom. */
  const rails: Partial<Record<Rail, number>> = {};
  const bat = n.parts.find((p) => p.kind === 'battery');
  const brd = n.parts.find((p) => p.kind === 'board');
  const roleNet = (b: NetPart, role: string): number => {
    const r = n.nets.flat().find((x) => partOf(x) === b.id && boardPin(b.board ?? 'other', pinOf(x)).role === role);
    return r ? netIndex(n, r) : -1;
  };
  const used = (k: number): boolean => k >= 0 && n.nets[k].length >= 2;
  const plus = bat ? netOf(bat, '+') : brd ? (used(roleNet(brd, '5v')) ? roleNet(brd, '5v') : roleNet(brd, '3v3')) : -1;
  const minus = bat ? netOf(bat, '-') : brd ? roleNet(brd, 'gnd') : -1;
  if (used(plus)) rails.tp = plus;
  if (used(minus)) rails.tn = minus;
  const reg = n.parts.find((p) => p.kind === 'regulator');
  const second = reg ? netOf(reg, 'OUT') : brd && rails.tp !== roleNet(brd, '3v3') ? roleNet(brd, '3v3') : -1;
  if (used(second) && second !== rails.tp) { rails.bp = second; if (rails.tn !== undefined) rails.bn = rails.tn; }
  const railOf = (k: number): Rail | null => (k < 0 ? null : (Object.keys(rails) as Rail[]).find((r) => rails[r] === k && (r !== 'bn' || rails.tn === undefined)) ?? null);

  /* Rail holes: each one used once, the nearest free hole to where it is wanted. The battery's leads
     take column 1. */
  const railUsed: Record<Rail, Set<number>> = { tp: new Set(), tn: new Set(), bp: new Set(), bn: new Set() };
  if (bat) { railUsed.tp.add(1); railUsed.tn.add(1); }
  const railAt = (rail: Rail, want: number): Hole => {
    for (let d = 0; d < 80; d++) for (const c of d ? [want + d, want - d] : [want]) {
      if (c >= 1 && !railUsed[rail].has(c)) { railUsed[rail].add(c); return { row: rail, col: c }; }
    }
    return { row: rail, col: want };
  };

  /* Strips: five holes joined inside the board, one net each. */
  interface Strip { col: number; half: 'top' | 'bot'; net: number; rows: Set<string> }
  const strips: Strip[] = [];
  const taken = { top: new Set<number>(), bot: new Set<number>() };
  const nextFree = (half: 'top' | 'bot', from = 3): number => { let c = from; while (taken[half].has(c)) c++; return c; };
  const strip = (col: number, half: 'top' | 'bot', net: number): Strip => { taken[half].add(col); const s: Strip = { col, half, net, rows: new Set() }; strips.push(s); return s; };
  const freeRow = (s: Strip, prefer: string[] = []): string => {
    const rows = s.half === 'top' ? TOP : BOT;
    return [...prefer, ...rows].find((r) => rows.includes(r) && !s.rows.has(r)) ?? rows[0];
  };
  const take = (s: Strip, row: string): Hole => { s.rows.add(row); return { row, col: s.col }; };
  /** A strip of this net with room for one more leg, keeping two holes for jumpers. */
  const roomy = (net: number, half: 'top' | 'bot'): Strip | undefined => strips.find((s) => s.net === net && s.half === half && s.rows.size < 3);

  /* Chips across the centre gap. */
  for (const p of n.parts) {
    const k = chipPins(n, p);
    if (!k) continue;
    const half = k / 2, col = Math.max(nextFree('top'), nextFree('bot'));
    for (let c = col; c < col + half; c++) { taken.top.add(c); taken.bot.add(c); }
    items.push({ t: 'chip', id: p.id, col, pins: k });
    for (let pin = 1; pin <= k; pin++) {
      const name = p.kind === 'opamp' && k === 8 ? Object.keys(OPAMP_PINS[8]).find((x) => OPAMP_PINS[8][x] === pin) : String(pin);
      const net = name ? netOf(p, name) : -1;
      const bottom = pin <= half, c = bottom ? col + pin - 1 : col + (k - pin);
      const s: Strip = { col: c, half: bottom ? 'bot' : 'top', net, rows: new Set([bottom ? 'f' : 'e']) };
      strips.push(s);
    }
  }

  /* Three-legged parts: three neighbouring strips. */
  for (const p of n.parts.filter((x) => THREE.has(x.kind))) {
    const order = (legOrder(p)?.split(', ') ?? (p.kind === 'pot' ? ['1', 'W', '2'] : p.kind === 'regulator' ? ['IN', 'GND', 'OUT'] : p.kind === 'npn' || p.kind === 'pnp' ? ['E', 'B', 'C'] : ['G', 'D', 'S']))
      .map((x) => (x === 'ADJ' ? 'GND' : x));
    let col = nextFree('top');
    while (taken.top.has(col + 1) || taken.top.has(col + 2)) col = nextFree('top', col + 1);
    const legs = order.map((pin, i) => ({ pin, hole: take(strip(col + i, 'top', netOf(p, pin)), 'c') }));
    items.push({ t: 'part', id: p.id, legs });
  }

  /* Two-legged parts. */
  let last: Strip | undefined;
  for (const p of n.parts.filter((x) => TWO.has(x.kind))) {
    const pins = KINDS[p.kind].pins!;
    const [n1, n2] = pins.map((pin) => netOf(p, pin));
    const r1 = railOf(n1), r2 = railOf(n2);
    const half: 'top' | 'bot' = r1 === 'bp' || r2 === 'bp' ? 'bot' : 'top';
    const edge = half === 'top' ? 'a' : 'j';
    if (r1 && r2) {
      const col = nextFree(half);
      taken[half].add(col);
      items.push({ t: 'part', id: p.id, legs: [{ pin: pins[0], hole: railAt(r1, col) }, { pin: pins[1], hole: railAt(r2, col + 1) }] });
      continue;
    }
    if (r1 || r2) {
      const railPin = r1 ? 0 : 1, other = r1 ? n2 : n1;
      const s = roomy(other, half) ?? strip(nextFree(half), half, other);
      const legs = [{ pin: pins[railPin], hole: railAt((r1 ?? r2)!, s.col) }, { pin: pins[1 - railPin], hole: take(s, freeRow(s, [edge])) }];
      items.push({ t: 'part', id: p.id, legs });
      last = s;
      continue;
    }
    const s1 = last && last.net === n1 && last.half === half && last.rows.size < 3 ? last : roomy(n1, half) ?? strip(nextFree(half), half, n1);
    let c2 = s1.col + (SPAN[p.kind] ?? 2);
    while (taken[half].has(c2)) c2++;
    const s2 = strip(c2, half, n2);
    const row = (half === 'top' ? ['b', 'c', 'd', 'e', 'a'] : ['i', 'h', 'g', 'f', 'j']).find((r) => !s1.rows.has(r) && !s2.rows.has(r)) ?? freeRow(s1);
    items.push({ t: 'part', id: p.id, legs: [{ pin: pins[0], hole: take(s1, row) }, { pin: pins[1], hole: take(s2, row) }] });
    last = s2;
  }

  /* Off the board: batteries, boards, servos, motors, modules and anything with named pins. */
  const offboard: string[] = [];
  const leads: NetItem[] = [];
  const colourFor = (net: number, i: number): string => (railOf(net) === 'tp' || railOf(net) === 'bp' ? '#d62828' : railOf(net) === 'tn' ? '#22262c' : WIRE_COLOURS[i % WIRE_COLOURS.length]);
  let wireNo = 0;
  for (const p of n.parts) {
    if (TWO.has(p.kind) || THREE.has(p.kind) || chipPins(n, p)) continue;
    offboard.push(p.id);
    const pins = n.nets.flat().filter((r) => partOf(r) === p.id).map(pinOf);
    for (const pin of [...new Set(pins)]) {
      const net = netOf(p, pin);
      if (net < 0 || n.nets[net].length < 2) continue;
      const rail = railOf(net);
      let hole: Hole;
      if (rail) hole = p.kind === 'battery' ? { row: rail, col: 1 } : railAt(rail, 2);
      else {
        const s = strips.find((x) => x.net === net && x.rows.size < 5) ?? strip(nextFree('top'), 'top', net);
        hole = take(s, freeRow(s, s.half === 'top' ? ['a'] : ['j']));
      }
      const power = p.kind === 'battery' || (p.kind === 'board' && ['5v', '3v3', 'vin'].includes(boardPin(p.board ?? 'other', pin).role));
      leads.push({ t: 'lead', id: p.id, pin, hole, colour: p.kind === 'battery' ? (pin === '+' ? '#d62828' : '#22262c') : colourFor(net, wireNo++), power });
    }
  }

  /* Jumpers: strips of one wire joined to each other, and to the rail when the wire is a rail. */
  const jumps: NetItem[] = [];
  n.nets.forEach((_, net) => {
    const mine = strips.filter((s) => s.net === net);
    const rail = railOf(net);
    if (rail) {
      for (const s of mine) {
        // A strip that already has a leg in the rail is joined through that part; others need a wire.
        const hole = take(s, freeRow(s, s.half === 'top' ? ['a'] : ['j']));
        // A strip on the bottom half joins the bottom rail only when that rail carries the same wire.
        const r: Rail = s.half === 'bot' ? (rails.bp === net ? 'bp' : rails.bn === net ? 'bn' : rail) : rail;
        jumps.push({ t: 'jump', a: hole, b: railAt(r, s.col), colour: colourFor(net, net) });
      }
      return;
    }
    for (let i = 1; i < mine.length; i++) {
      const a = mine[i - 1], b = mine[i];
      jumps.push({ t: 'jump', a: take(a, freeRow(a)), b: take(b, freeRow(b)), colour: colourFor(net, wireNo++) });
    }
  });
  // Bottom − rail tied to the top − rail when both are used.
  const usesRail = (r: Rail): boolean => [...items, ...jumps, ...leads].some((it) => (it.t === 'lead' && it.hole.row === r) || (it.t === 'jump' && (it.a.row === r || it.b.row === r)) || (it.t === 'part' && it.legs.some((l) => l.hole.row === r)));
  if (usesRail('bn') && rails.tn !== undefined) jumps.push({ t: 'jump', a: railAt('tn', 2), b: railAt('bn', 2), colour: '#22262c' });

  const ordered = [...items, ...jumps, ...leads.filter((l) => l.t === 'lead' && !l.power), ...leads.filter((l) => l.t === 'lead' && l.power)];
  const allCols = ordered.flatMap((it) => (it.t === 'part' ? it.legs.map((l) => l.hole.col) : it.t === 'chip' ? [it.col + it.pins / 2 - 1] : it.t === 'jump' ? [it.a.col, it.b.col] : [it.hole.col]));
  const maxCol = Math.max(10, ...allCols);
  return { items: ordered, maxCol, cols: maxCol > 30 ? 60 : 30, offboard, rails };
}

export const partById = (n: Netlist, id: string): NetPart | undefined => n.parts.find((p) => p.id === id);

/* ───────── the words for each step ───────── */

const COLOUR_NAME: Record<string, string> = { '#e5b80b': 'yellow', '#2a9d4b': 'green', '#1f63c6': 'blue', '#e07a1f': 'orange', '#8e44ad': 'purple', '#ffffff': 'white', '#d62828': 'red', '#22262c': 'black' };
const RAIL_NAME: Record<Rail, string> = { tp: 'the top + rail (beside the red line)', tn: 'the top − rail (beside the blue line)', bp: 'the bottom + rail', bn: 'the bottom − rail' };
const H = (h: Hole): string => (isRail(h.row) ? RAIL_NAME[h.row] + ' at column ' + h.col : '<span class="hole">' + h.row + h.col + '</span>');
const B = (s: string): string => '<b>' + s.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</b>';

function what(p: NetPart): string {
  switch (p.kind) {
    case 'resistor': return 'the ' + (p.ohms ? fmtOhms(p.ohms) + ' resistor (bands: ' + bandWords(p.ohms) + ')' : 'resistor');
    case 'led': return 'the ' + (p.colour ?? 'red') + ' LED';
    default: return 'the ' + valueAndKind(p.value, KINDS[p.kind].name);
  }
}

export function netStepHTML(n: Netlist, it: NetItem): string {
  if (it.t === 'jump') return 'Take a ' + B((COLOUR_NAME[it.colour] ?? 'coloured') + ' jumper wire') + ' from ' + H(it.a) + ' to ' + H(it.b) + '.';
  const p = n.parts.find((x) => x.id === it.id)!;
  if (it.t === 'chip') {
    return 'Put ' + B(p.id) + ', ' + what(p) + ', across the centre gap with its notch (or dot) on the left: pin 1 goes in ' + H({ row: 'f', col: it.col }) + ' and pin ' + it.pins + ' in ' + H({ row: 'e', col: it.col }) + '.';
  }
  if (it.t === 'lead') {
    if (p.kind === 'battery') return (it.pin === '+' ? 'Last, connect the ' + fmtV(p.volts ?? n.volts) + ' battery: ' + B('red lead') + ' to ' : 'And its ' + B('black lead') + ' to ') + H(it.hole) + '. If anything gets warm, disconnect it.';
    const wire = p.kind === 'board' ? (p.board === 'pi' ? 'a female-to-male jumper wire' : 'a jumper wire') : 'a jumper wire';
    return (it.power ? 'Power: connect ' : 'Connect ') + B(pinLabel(p, it.pin)) + ' to ' + H(it.hole) + ' with ' + wire + '.';
  }
  const legs = it.legs;
  if (legs.length === 3) {
    const lo = legOrder(p);
    const names: Record<string, string> = p.kind === 'pot' ? { 1: 'left pin', W: 'middle pin', 2: 'right pin' } : p.kind === 'regulator' ? { IN: 'IN', GND: 'GND', OUT: 'OUT' } : { B: 'base (B)', C: 'collector (C)', E: 'emitter (E)', G: 'gate (G)', D: 'drain (D)', S: 'source (S)' };
    return 'Put ' + B(p.id) + ', ' + what(p) + ', ' + (p.kind === 'pot' ? 'knob towards you' : 'flat face towards you') + ': ' + legs.map((l) => names[l.pin] + ' in ' + H(l.hole)).join(', ') + '.' + (lo || p.kind === 'pot' ? '' : ' Leg order differs between makes, so check its datasheet.');
  }
  const [a, b] = legs;
  const both = H(a.hole) + ' and ' + H(b.hole);
  switch (p.kind) {
    case 'led': { const an = legs.find((l) => l.pin === 'A')!; return 'Put ' + B(p.id) + ', ' + what(p) + ', in ' + both + ', with its ' + B('long leg in ' + (isRail(an.hole.row) ? 'the rail' : an.hole.row + an.hole.col)) + '. The long leg is the + side.'; }
    case 'diode': case 'zener': { const k = legs.find((l) => l.pin === 'K')!; return 'Put ' + B(p.id) + ', ' + what(p) + ', in ' + both + ', with its ' + B('striped end in ' + (isRail(k.hole.row) ? 'the rail' : k.hole.row + k.hole.col)) + '.'; }
    case 'ecap': { const pos = legs.find((l) => l.pin === '+')!; return 'Put ' + B(p.id) + ', ' + what(p) + ', in ' + both + ', with its ' + B('long leg (+) in ' + (isRail(pos.hole.row) ? 'the rail' : pos.hole.row + pos.hole.col)) + '. The stripe on its side marks the − leg.'; }
    default: return 'Put ' + B(p.id) + ', ' + what(p) + ', in ' + both + '. It works either way round.';
  }
}

/** All the steps for any circuit, from its layout. */
export function netPlanSteps(n: Netlist, plan: NetPlan): string[] {
  return plan.items.map((it) => netStepHTML(n, it)).concat(['Check every wire against the drawing once more. If anything gets warm or smells, disconnect the power at once.']);
}

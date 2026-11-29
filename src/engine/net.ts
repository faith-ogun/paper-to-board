/* Any circuit, as a netlist: every part, its pins, and which pins are joined by wire. The one-loop
   Circuit in types.ts is the special case the board and steps were first built for; a netlist that
   turns out to be one plain loop is handed back to that path by toChain(), so simple drawings look
   exactly as before.

   The model reads a drawing into this shape; nothing here decides anything. analyse.ts checks it,
   wiring.ts says what goes where. */
import type { Circuit, LedColour, Part } from './types';
import { isLedColour, parseOhms } from './units';

export type NetKind =
  | 'battery' | 'resistor' | 'led' | 'diode' | 'zener' | 'capacitor' | 'ecap' | 'button' | 'switch'
  | 'pot' | 'ldr' | 'thermistor' | 'buzzer' | 'motor' | 'speaker' | 'npn' | 'pnp' | 'nmos' | 'pmos'
  | 'opamp' | 'timer555' | 'regulator' | 'logic' | 'relay' | 'servo' | 'board' | 'module' | 'other';

export type BoardKind = 'pi' | 'arduino' | 'esp32' | 'pico' | 'microbit' | 'other';

export interface NetPart {
  id: string;
  kind: NetKind;
  /** The value or name exactly as written: "390", "100uF 16V", "2N2222", "Raspberry Pi". */
  value: string;
  colour?: LedColour;
  ohms?: number;
  farads?: number;
  /** A capacitor's voltage rating, a regulator's output, a battery's voltage. */
  volts?: number;
  board?: BoardKind;
  /** A resistor with no written value whose value the code chose (see choose.ts). */
  chosen?: boolean;
}

export interface Netlist {
  /** The main supply voltage. */
  volts: number;
  parts: NetPart[];
  /** Each net is a list of pin references, "R1.2", "D1.A", "PI.GPIO18". */
  nets: string[][];
  /** What the model said it could not read. */
  unclear: string[];
}

interface KindInfo { name: string; pins: string[] | null; prefix: string }

/** Every kind of part: its plain name, its fixed pin names (null when the pins are labelled on the
    drawing, as on a Raspberry Pi), and the letter its id usually starts with. */
export const KINDS: Record<NetKind, KindInfo> = {
  battery: { name: 'battery', pins: ['+', '-'], prefix: 'B' },
  resistor: { name: 'resistor', pins: ['1', '2'], prefix: 'R' },
  led: { name: 'LED', pins: ['A', 'K'], prefix: 'D' },
  diode: { name: 'diode', pins: ['A', 'K'], prefix: 'D' },
  zener: { name: 'Zener diode', pins: ['A', 'K'], prefix: 'D' },
  capacitor: { name: 'capacitor', pins: ['1', '2'], prefix: 'C' },
  ecap: { name: 'electrolytic capacitor', pins: ['+', '-'], prefix: 'C' },
  button: { name: 'push button', pins: ['1', '2'], prefix: 'S' },
  switch: { name: 'switch', pins: ['1', '2'], prefix: 'S' },
  pot: { name: 'potentiometer', pins: ['1', 'W', '2'], prefix: 'RV' },
  ldr: { name: 'light-dependent resistor', pins: ['1', '2'], prefix: 'R' },
  thermistor: { name: 'thermistor', pins: ['1', '2'], prefix: 'R' },
  buzzer: { name: 'buzzer', pins: ['1', '2'], prefix: 'BZ' },
  motor: { name: 'DC motor', pins: ['1', '2'], prefix: 'M' },
  speaker: { name: 'speaker', pins: ['1', '2'], prefix: 'LS' },
  npn: { name: 'NPN transistor', pins: ['B', 'C', 'E'], prefix: 'Q' },
  pnp: { name: 'PNP transistor', pins: ['B', 'C', 'E'], prefix: 'Q' },
  nmos: { name: 'N-channel MOSFET', pins: ['G', 'D', 'S'], prefix: 'Q' },
  pmos: { name: 'P-channel MOSFET', pins: ['G', 'D', 'S'], prefix: 'Q' },
  opamp: { name: 'op-amp', pins: ['IN+', 'IN-', 'OUT', 'V+', 'V-'], prefix: 'U' },
  timer555: { name: '555 timer', pins: ['1', '2', '3', '4', '5', '6', '7', '8'], prefix: 'U' },
  regulator: { name: 'voltage regulator', pins: ['IN', 'GND', 'OUT'], prefix: 'U' },
  logic: { name: 'logic chip', pins: null, prefix: 'U' },
  relay: { name: 'relay', pins: null, prefix: 'K' },
  servo: { name: 'servo', pins: ['V', 'G', 'S'], prefix: 'M' },
  board: { name: 'board', pins: null, prefix: 'U' },
  module: { name: 'module', pins: null, prefix: 'U' },
  other: { name: 'part', pins: null, prefix: 'U' },
};

const KIND_WORDS: Record<string, NetKind> = {
  battery: 'battery', cell: 'battery', supply: 'battery', 'power supply': 'battery', psu: 'battery', b: 'battery',
  resistor: 'resistor', r: 'resistor', led: 'led', l: 'led', diode: 'diode', zener: 'zener',
  capacitor: 'capacitor', cap: 'capacitor', c: 'capacitor', ecap: 'ecap', electrolytic: 'ecap', 'electrolytic capacitor': 'ecap', 'polarised capacitor': 'ecap', 'polarized capacitor': 'ecap',
  button: 'button', 'push button': 'button', pushbutton: 'button', switch: 'switch', toggle: 'switch',
  pot: 'pot', potentiometer: 'pot', ldr: 'ldr', photoresistor: 'ldr', thermistor: 'thermistor',
  buzzer: 'buzzer', piezo: 'buzzer', motor: 'motor', 'dc motor': 'motor', speaker: 'speaker',
  npn: 'npn', pnp: 'pnp', transistor: 'npn', nmos: 'nmos', mosfet: 'nmos', 'n-mosfet': 'nmos', pmos: 'pmos', 'p-mosfet': 'pmos',
  opamp: 'opamp', 'op-amp': 'opamp', timer555: 'timer555', '555': 'timer555', regulator: 'regulator',
  logic: 'logic', ic: 'logic', chip: 'logic', relay: 'relay', servo: 'servo', board: 'board',
  microcontroller: 'board', arduino: 'board', 'raspberry pi': 'board', module: 'module', sensor: 'module', other: 'other',
};

export function kindOf(raw: unknown): NetKind {
  const k = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return KIND_WORDS[k] ?? 'other';
}

/** Which board a written name means. */
export function boardOf(value: string): BoardKind {
  const v = value.toLowerCase();
  if (/pico/.test(v)) return 'pico';
  if (/raspberry|\bpi\b|rpi/.test(v)) return 'pi';
  if (/arduino|uno|nano|mega|leonardo/.test(v)) return 'arduino';
  if (/esp32|esp8266|esp-?\d/.test(v)) return 'esp32';
  if (/micro:?bit/.test(v)) return 'microbit';
  return 'other';
}

/** Parses "100uF", "0.1µF", "100n", "10 μF 25V" into farads; 0 when nothing is readable. */
export function parseFarads(raw: unknown): number {
  const s = String(raw ?? '').replace(/µ|μ/g, 'u').toLowerCase();
  const m = s.match(/(\d+(?:\.\d+)?)\s*([pnum])?\s*f?/);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const mult = m[2] === 'p' ? 1e-12 : m[2] === 'n' ? 1e-9 : m[2] === 'u' ? 1e-6 : m[2] === 'm' ? 1e-3 : 1e-6;
  return n > 0 ? n * mult : 0;
}

/** The voltage written beside a value, "16V" in "100uF 16V"; 0 when there is none. */
export function parseVolts(raw: unknown): number {
  const m = String(raw ?? '').match(/(\d+(?:\.\d+)?)\s*v\b/i);
  return m ? parseFloat(m[1]) : 0;
}

/* ───────── boards and their pins ───────── */

export interface BoardInfo { name: string; logic: number; pinMaxA: number; tolerant5v: boolean }
export const BOARDS: Record<BoardKind, BoardInfo> = {
  pi: { name: 'Raspberry Pi', logic: 3.3, pinMaxA: 0.016, tolerant5v: false },
  arduino: { name: 'Arduino', logic: 5, pinMaxA: 0.02, tolerant5v: true },
  esp32: { name: 'ESP32', logic: 3.3, pinMaxA: 0.02, tolerant5v: false },
  pico: { name: 'Raspberry Pi Pico', logic: 3.3, pinMaxA: 0.012, tolerant5v: false },
  microbit: { name: 'micro:bit', logic: 3.3, pinMaxA: 0.005, tolerant5v: false },
  other: { name: 'board', logic: 5, pinMaxA: 0.02, tolerant5v: true },
};

/** The Raspberry Pi's 40-pin header, by physical pin number. */
const PI_HEADER: string[] = ['',
  '3V3', '5V', 'GPIO2', '5V', 'GPIO3', 'GND', 'GPIO4', 'GPIO14', 'GND', 'GPIO15',
  'GPIO17', 'GPIO18', 'GPIO27', 'GND', 'GPIO22', 'GPIO23', '3V3', 'GPIO24', 'GPIO10', 'GND',
  'GPIO9', 'GPIO25', 'GPIO11', 'GPIO8', 'GND', 'GPIO7', 'GPIO0', 'GPIO1', 'GPIO5', 'GND',
  'GPIO6', 'GPIO12', 'GPIO13', 'GND', 'GPIO19', 'GPIO16', 'GPIO26', 'GPIO20', 'GND', 'GPIO21'];

export type PinRole = 'gpio' | '5v' | '3v3' | 'gnd' | 'vin' | 'other';
export interface BoardPin { role: PinRole; name: string; phys?: number }

/** What a written pin label on a board means: "GPIO18", "BCM 18", "pin 12", "D9", "~9", "A0", "5V", "GND". */
export function boardPin(board: BoardKind, label: string): BoardPin {
  const u = label.toUpperCase().replace(/\s+/g, '');
  if (/^(GND|0V|GROUND|VSS|-)$/.test(u)) return { role: 'gnd', name: 'GND', phys: board === 'pi' ? 6 : undefined };
  if (/^(\+?5V|5V0|VBUS|VUSB)$/.test(u)) return { role: '5v', name: '5V', phys: board === 'pi' ? 2 : undefined };
  if (/^(\+?3V3|\+?3\.3V|3V)$/.test(u)) return { role: '3v3', name: '3V3', phys: board === 'pi' ? 1 : undefined };
  if (/^VIN$/.test(u)) return { role: 'vin', name: 'VIN' };
  if (board === 'pi') {
    let m = u.match(/^(?:GPIO|BCM|IO|GP)(\d{1,2})$/);
    if (m) { const name = 'GPIO' + Number(m[1]); const phys = PI_HEADER.indexOf(name); return { role: 'gpio', name, phys: phys > 0 ? phys : undefined }; }
    m = u.match(/^(?:PIN|P)?(\d{1,2})$/);
    if (m) {
      const phys = Number(m[1]), at = PI_HEADER[phys];
      if (at) return at.startsWith('GPIO') ? { role: 'gpio', name: at, phys } : { role: at === 'GND' ? 'gnd' : at === '5V' ? '5v' : '3v3', name: at, phys };
    }
    return { role: 'other', name: label };
  }
  if (board === 'arduino') {
    let m = u.match(/^(?:D|~|PIN)?~?(\d{1,2})$/);
    if (m) return { role: 'gpio', name: 'pin ' + Number(m[1]) };
    m = u.match(/^A(\d)$/);
    if (m) return { role: 'gpio', name: 'A' + m[1] };
    return { role: 'other', name: label };
  }
  if (/^(?:GPIO|IO|GP|D|P|PIN)?\d{1,2}$/.test(u)) return { role: 'gpio', name: label };
  return { role: 'other', name: label };
}

/* ───────── what the model sends, made safe ───────── */

export interface ModelNetPart { id?: string; k?: string; x?: string | number; c?: string }
export interface ModelNetlist { v?: number | string; parts?: ModelNetPart[]; nets?: unknown[]; u?: unknown[] }

const cleanId = (s: unknown): string => String(s ?? '').trim().replace(/\s+/g, '').replace(/[^A-Za-z0-9_+-]/g, '').slice(0, 12);

/** Normalises a pin name for a part of a known kind; free-labelled parts keep their label. */
export function canonPin(kind: NetKind, raw: string): string {
  const pins = KINDS[kind].pins, p = raw.trim();
  if (!pins) return p;
  const u = p.toUpperCase();
  if (pins.includes(u)) return u;
  const alias: Record<string, string> = {
    '+': '+', POS: '+', '-': '-', NEG: '-', '−': '-',
    ANODE: 'A', CATHODE: 'K', C: 'K',
    BASE: 'B', COLLECTOR: 'C', EMITTER: 'E', GATE: 'G', DRAIN: 'D', SOURCE: 'S',
    WIPER: 'W', VCC: 'V', VDD: 'V', 'V+': 'V', POWER: 'V', RED: 'V', GND: 'G', GROUND: 'G', BROWN: 'G', BLACK: 'G', SIGNAL: 'S', SIG: 'S', PWM: 'S', ORANGE: 'S', YELLOW: 'S', WHITE: 'S',
    INPUT: 'IN', OUTPUT: 'OUT', VIN: 'IN', VOUT: 'OUT',
    'IN+': 'IN+', NONINV: 'IN+', 'IN-': 'IN-', INV: 'IN-', 'V-': 'V-', VEE: 'V-',
  };
  if (kind === 'battery') return u === '+' || u === 'POS' || u === 'POSITIVE' || u === '1' ? '+' : '-';
  if (kind === 'led' || kind === 'diode' || kind === 'zener') return u === 'A' || u === 'ANODE' || u === '+' || u === '1' ? 'A' : 'K';
  if (kind === 'ecap') return u === '+' || u === 'POS' || u === '1' ? '+' : '-';
  if (kind === 'servo') return alias[u] === 'V' ? 'V' : alias[u] === 'G' || u === 'GND' ? 'G' : 'S';
  if (kind === 'opamp') return alias[u] ?? (u === '+' ? 'IN+' : u === '-' ? 'IN-' : u);
  if (kind === 'regulator') return u === 'GND' || u === 'G' || u === '2' ? 'GND' : u === 'IN' || u === 'I' || u === '1' || u === 'VIN' ? 'IN' : 'OUT';
  const a = alias[u];
  if (a && pins.includes(a)) return a;
  return pins.includes(u) ? u : pins[0];
}

/** Turns the model's JSON into a Netlist the engine can trust: kinds, ids, values and pins cleaned,
    ground symbols merged into one net, unknown references dropped. */
export function fromNetModel(d: ModelNetlist): Netlist {
  const v = Number(d.v), volts = v > 0 && v <= 48 ? v : 9;
  const parts: NetPart[] = [];
  const grounds = new Set<string>();
  const used = new Set<string>();
  (Array.isArray(d.parts) ? d.parts : []).forEach((mp, i) => {
    if (!mp || typeof mp !== 'object') return;
    const rawK = typeof mp.k === 'string' ? mp.k.trim().toLowerCase() : '';
    let id = cleanId(mp.id) || 'P' + (i + 1);
    while (used.has(id)) id += '_';
    used.add(id);
    if (rawK === 'ground' || rawK === 'gnd') { grounds.add(id); return; }
    const kind = kindOf(rawK), value = String(mp.x ?? '').trim().slice(0, 40);
    const p: NetPart = { id, kind, value };
    if (kind === 'resistor') p.ohms = parseOhms(value);
    if (kind === 'pot') p.ohms = parseOhms(value);
    if (kind === 'led') { const col = [mp.c, mp.x].map((x) => String(x ?? '').trim().toLowerCase()).find(isLedColour); p.colour = col ?? 'red'; }
    if (kind === 'capacitor' || kind === 'ecap') { p.farads = parseFarads(value); const r = parseVolts(value); if (r) p.volts = r; }
    if (kind === 'battery') { const bv = parseVolts(value) || parseFloat(value); p.volts = bv > 0 && bv <= 48 ? bv : volts; }
    if (kind === 'regulator') { const m = value.match(/78(\d\d)/); if (m) p.volts = Number(m[1]); else if (/1117|3v3|3\.3/i.test(value)) p.volts = 3.3; }
    if (kind === 'board') p.board = boardOf(value);
    parts.push(p);
  });
  const byId = new Map(parts.map((p) => [p.id, p]));
  const groundNet: string[] = [];
  const nets: string[][] = [];
  (Array.isArray(d.nets) ? d.nets : []).forEach((n) => {
    if (!Array.isArray(n)) return;
    const pins: string[] = [];
    let hasGround = false;
    n.forEach((ref) => {
      const s = String(ref ?? '').trim();
      const dot = s.indexOf('.');
      const id = cleanId(dot > 0 ? s.slice(0, dot) : s), pin = dot > 0 ? s.slice(dot + 1) : '';
      if (grounds.has(id)) { hasGround = true; return; }
      const p = byId.get(id);
      if (!p) return;
      const ref2 = p.id + '.' + canonPin(p.kind, pin || '1');
      if (!pins.includes(ref2)) pins.push(ref2);
    });
    if (hasGround) groundNet.push(...pins); else if (pins.length) nets.push(pins);
  });
  if (groundNet.length) nets.push([...new Set(groundNet)]);
  const unclear = (Array.isArray(d.u) ? d.u : []).map((x) => String(x).slice(0, 120)).filter(Boolean).slice(0, 8);
  return { volts, parts, nets: mergeNets(nets), unclear };
}

/** Joins nets that share a pin: one wire drawn as two pieces is still one wire. */
export function mergeNets(nets: string[][]): string[][] {
  const out: string[][] = [];
  for (const n of nets) {
    const hits = out.filter((o) => o.some((x) => n.includes(x)));
    const merged = [...new Set([...hits.flat(), ...n])];
    for (const h of hits) out.splice(out.indexOf(h), 1);
    out.push(merged);
  }
  return out;
}

export const partOf = (ref: string): string => ref.slice(0, ref.indexOf('.'));
export const pinOf = (ref: string): string => ref.slice(ref.indexOf('.') + 1);

/** The net a pin sits on, or -1 when it is not wired to anything. */
export function netIndex(n: Netlist, ref: string): number { return n.nets.findIndex((x) => x.includes(ref)); }

/** The pins of a part: its fixed pins, or for a labelled part every pin the wiring names. */
export function pinsOf(n: Netlist, p: NetPart): string[] {
  const fixed = KINDS[p.kind].pins;
  if (fixed) return fixed;
  const seen: string[] = [];
  n.nets.forEach((net) => net.forEach((r) => { if (partOf(r) === p.id && !seen.includes(pinOf(r))) seen.push(pinOf(r)); }));
  return seen;
}

/** When the netlist is one plain loop of a battery, resistors, LEDs and buttons, the one-loop
    Circuit for it, so it gets the original board and steps. Otherwise null. */
export function toChain(n: Netlist): Circuit | null {
  const simple = new Set<NetKind>(['battery', 'resistor', 'led', 'button']);
  const bats = n.parts.filter((p) => p.kind === 'battery');
  if (bats.length !== 1 || n.parts.some((p) => !simple.has(p.kind))) return null;
  if (n.nets.some((net) => net.length !== 2)) return null;
  const bat = bats[0];
  const chain: Part[] = [];
  const seen = new Set<string>([bat.id]);
  let at = bat.id + '.+';
  for (let guard = 0; guard <= n.parts.length; guard++) {
    const net = n.nets.find((x) => x.includes(at));
    if (!net) return null;
    const next = net.find((x) => x !== at)!;
    const id = partOf(next), pin = pinOf(next);
    if (id === bat.id) {
      if (pin !== '-') return null;
      return seen.size === n.parts.length ? { volts: bat.volts ?? n.volts, chain } : null;
    }
    if (seen.has(id)) return null;
    seen.add(id);
    const p = n.parts.find((x) => x.id === id)!;
    if (p.kind === 'resistor') chain.push({ kind: 'resistor', ohms: p.ohms ?? 0 });
    else if (p.kind === 'led') chain.push({ kind: 'led', colour: p.colour ?? 'red', forward: pin === 'A' });
    else chain.push({ kind: 'button' });
    const pins = KINDS[p.kind].pins!;
    at = id + '.' + pins.find((x) => x !== pin);
  }
  return null;
}

/** A value with its kind: "2N2222 NPN transistor", "SG90 servo" (already named), "555 timer" (the value is
    part of the kind's name). */
export function valueAndKind(value: string, kind: string): string {
  const v = value.trim(), lv = v.toLowerCase(), lk = kind.toLowerCase();
  if (!v) return kind;
  if (lk.includes(lv)) return kind;
  if (lv.includes(lk.split(' ').pop()!)) return v;
  return v + ' ' + kind;
}

/** A short human name for a part: "R1 (390 Ω resistor)", "the Raspberry Pi". */
export function partName(p: NetPart): string {
  if (p.kind === 'board') return BOARDS[p.board ?? 'other'].name === 'board' ? (p.value || 'the board') : BOARDS[p.board ?? 'other'].name;
  const what = p.kind === 'led' ? (p.colour ?? 'red') + ' LED' : KINDS[p.kind].name;
  if (!p.value || p.kind === 'led') return p.id + ' (' + what + ')';
  return p.id + ' (' + valueAndKind(p.value, what) + ')';
}

/** The circuit with one two-legged part turned round (an LED, a diode, an electrolytic capacitor):
    its two legs swap wires. Used by the "Turn it round" button; the drawing itself is not changed. */
export function turnRound(n: Netlist, id: string): Netlist {
  const p = n.parts.find((x) => x.id === id);
  const pins = p ? KINDS[p.kind].pins : null;
  if (!p || !pins || pins.length !== 2) return n;
  const [a, b] = pins.map((pin) => id + '.' + pin);
  return { ...n, parts: n.parts.map((x) => ({ ...x })), nets: n.nets.map((net) => net.map((r) => (r === a ? b : r === b ? a : r))) };
}

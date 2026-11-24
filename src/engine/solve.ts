/* The circuit solver: modified nodal analysis, the method circuit simulators use, for the parts whose
   behaviour plain arithmetic can pin down. Batteries, a board's power pins and its output pins are
   voltage sources; resistors, potentiometers and closed switches conduct; an LED or diode is either
   off (open) or on (its forward voltage plus a couple of ohms), found by trying and re-trying;
   capacitors carry no steady current. Transistors, chips, motors, sensors and modules are not
   modelled: their wires are marked uncertain, and so is anything whose voltage depends on them,
   so no number is shown that the solver cannot stand behind. */
import { VF } from './units';
import { BOARDS, KINDS, boardPin, netIndex, type Netlist, type NetPart } from './net';

export interface Solution {
  /** Voltage of each net against the reference (the battery's − or the board's GND). */
  volts: number[];
  /** Current through each part, in amps, entering by its first pin (1, A or +). */
  amps: Map<string, number>;
  /** Heat in each resistor, in watts. */
  watts: Map<string, number>;
  /** LEDs and diodes found conducting. */
  on: Set<string>;
  /** Parts whose numbers the solver can stand behind. */
  known: Set<string>;
  /** Nets whose voltage depends on a part the solver does not model. */
  uncertain: Set<number>;
  /** Current drawn from each source, keyed by a label such as "B1" or "PI.GPIO18". */
  sourceAmps: Map<string, number>;
  /** Nets held at a fixed voltage by a source. */
  fixed: Set<number>;
  /** Output pins treated as switched on, for the note on the page. */
  outputs: string[];
}

const R_ON = 0.5, R_SWITCH = 0.05, GMIN = 1e-9;
export const diodeVf = (p: NetPart): number => (p.kind === 'led' ? VF[p.colour ?? 'red'] ?? 2 : 0.7);

interface VSrc { label: string; a: number; b: number; v: number; part?: string }

/** Solves A x = b by Gaussian elimination with partial pivoting; null if singular. */
export function gauss(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-15) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** A board's output pins: GPIO pins not wired to a button or switch (those are inputs). */
function isOutput(n: Netlist, ref: string): boolean {
  const ni = netIndex(n, ref);
  if (ni < 0) return false;
  return !n.nets[ni].some((r) => { const p = n.parts.find((x) => x.id === r.slice(0, r.indexOf('.'))); return p && (p.kind === 'button' || p.kind === 'switch'); });
}

export function solve(n: Netlist): Solution {
  const N = n.nets.length;
  const at = (p: NetPart, pin: string): number => netIndex(n, p.id + '.' + pin);
  const sources: VSrc[] = [];
  const outputs: string[] = [];
  const unknownTouch = new Set<number>();
  const conductors: { id: string; a: number; b: number; g: number }[] = [];
  const diodes: { p: NetPart; a: number; k: number; vf: number }[] = [];
  const gpios: VSrc[] = [];

  for (const p of n.parts) {
    switch (p.kind) {
      case 'battery': {
        const a = at(p, '+'), b = at(p, '-');
        if (a >= 0 && b >= 0) sources.push({ label: p.id, a, b, v: p.volts ?? n.volts, part: p.id });
        break;
      }
      case 'board': {
        const info = BOARDS[p.board ?? 'other'];
        const refs = n.nets.flat().filter((r) => r.startsWith(p.id + '.'));
        const gnd = refs.map((r) => ({ r, bp: boardPin(p.board ?? 'other', r.slice(p.id.length + 1)) })).find((x) => x.bp.role === 'gnd');
        const g = gnd ? netIndex(n, gnd.r) : -1;
        for (const r of refs) {
          const bp = boardPin(p.board ?? 'other', r.slice(p.id.length + 1)), ni = netIndex(n, r);
          if (g < 0 || ni === g) { if (bp.role !== 'gnd') unknownTouch.add(ni); continue; }
          if (bp.role === '5v') sources.push({ label: r, a: ni, b: g, v: 5 });
          else if (bp.role === '3v3') sources.push({ label: r, a: ni, b: g, v: 3.3 });
          else if (bp.role === 'gpio' && isOutput(n, r)) gpios.push({ label: r, a: ni, b: g, v: info.logic });
          else if (bp.role !== 'gnd') unknownTouch.add(ni);
        }
        break;
      }
      case 'regulator': {
        const i = at(p, 'IN'), o = at(p, 'OUT'), g = at(p, 'GND');
        if (o >= 0 && g >= 0 && p.volts) sources.push({ label: p.id, a: o, b: g, v: p.volts, part: p.id });
        else if (o >= 0) unknownTouch.add(o);
        if (i >= 0) unknownTouch.add(i);
        break;
      }
      case 'resistor': {
        const a = at(p, '1'), b = at(p, '2');
        if (a >= 0 && b >= 0 && (p.ohms ?? 0) > 0) conductors.push({ id: p.id, a, b, g: 1 / p.ohms! });
        else if (a >= 0 && b >= 0) { unknownTouch.add(a); unknownTouch.add(b); }
        break;
      }
      case 'pot': {
        const a = at(p, '1'), w = at(p, 'W'), b = at(p, '2'), R = p.ohms ?? 0;
        if (R > 0 && a >= 0 && b >= 0) {
          if (w >= 0) { conductors.push({ id: p.id, a, b: w, g: 2 / R }); conductors.push({ id: p.id + ':w', a: w, b, g: 2 / R }); }
          else conductors.push({ id: p.id, a, b, g: 1 / R });
        } else [a, w, b].forEach((x) => { if (x >= 0) unknownTouch.add(x); });
        break;
      }
      case 'button': case 'switch': {
        const a = at(p, '1'), b = at(p, '2');
        if (a >= 0 && b >= 0) conductors.push({ id: p.id, a, b, g: 1 / R_SWITCH });
        break;
      }
      case 'led': case 'diode': case 'zener': {
        const a = at(p, 'A'), k = at(p, 'K');
        if (a >= 0 && k >= 0) diodes.push({ p, a, k, vf: diodeVf(p) });
        break;
      }
      case 'capacitor': case 'ecap':
        break;
      default:
        for (const pin of KINDS[p.kind].pins ?? []) { const x = at(p, pin); if (x >= 0) unknownTouch.add(x); }
        if (!KINDS[p.kind].pins) n.nets.forEach((net, i) => { if (net.some((r) => r.startsWith(p.id + '.'))) unknownTouch.add(i); });
    }
  }

  // Output pins last, and only where nothing else already holds the wire: two sources on one wire is a
  // clash the rules report, not something to solve.
  const held = new Set<number>(sources.flatMap((s) => [s.a]));
  for (const gp of gpios) {
    if (held.has(gp.a)) { unknownTouch.add(gp.a); continue; }
    sources.push(gp); outputs.push(gp.label); held.add(gp.a);
  }

  // The reference: the first battery's −, or a board's GND.
  const firstBat = sources.find((s) => s.part && n.parts.find((p) => p.id === s.part)?.kind === 'battery');
  const ref = firstBat ? firstBat.b : sources.length ? sources[0].b : 0;

  // Nets held by sources: the reference, and anything a chain of sources ties to it.
  const fixed = new Set<number>([ref]);
  for (let changed = true; changed;) {
    changed = false;
    for (const s of sources) {
      if (fixed.has(s.a) && !fixed.has(s.b)) { fixed.add(s.b); changed = true; }
      if (fixed.has(s.b) && !fixed.has(s.a)) { fixed.add(s.a); changed = true; }
    }
  }
  sources.forEach((s) => { fixed.add(s.a); fixed.add(s.b); });

  const on = new Set<string>(diodes.map((d) => d.p.id));
  if (!N) return { volts: [], amps: new Map(), watts: new Map(), on: new Set(), known: new Set(), uncertain: new Set(), sourceAmps: new Map(), fixed, outputs };
  let x: number[] | null = null;
  let vs: VSrc[] = [];
  for (let iter = 0; iter < 24; iter++) {
    vs = [...sources];
    const extra: { id: string; a: number; b: number; g: number }[] = [];
    let nodes = N;
    for (const d of diodes) {
      if (!on.has(d.p.id)) continue;
      const mid = nodes++;
      vs.push({ label: d.p.id, a: d.a, b: mid, v: d.vf, part: d.p.id });
      extra.push({ id: d.p.id, a: mid, b: d.k, g: 1 / R_ON });
    }
    const idx = (node: number): number => (node === ref ? -1 : node < ref ? node : node - 1);
    const size = nodes - 1 + vs.length;
    const A = Array.from({ length: size }, () => new Array<number>(size).fill(0));
    const b = new Array<number>(size).fill(0);
    for (let k = 0; k < nodes; k++) { const i = idx(k); if (i >= 0) A[i][i] += GMIN; }
    for (const c of [...conductors, ...extra]) {
      const i = idx(c.a), j = idx(c.b);
      if (i >= 0) A[i][i] += c.g;
      if (j >= 0) A[j][j] += c.g;
      if (i >= 0 && j >= 0) { A[i][j] -= c.g; A[j][i] -= c.g; }
    }
    vs.forEach((s, m) => {
      const row = nodes - 1 + m, i = idx(s.a), j = idx(s.b);
      if (i >= 0) { A[i][row] += 1; A[row][i] += 1; }
      if (j >= 0) { A[j][row] -= 1; A[row][j] -= 1; }
      b[row] = s.v;
    });
    x = size ? gauss(A, b) : [];
    if (!x) break;
    const V = (k: number): number => (k === ref ? 0 : x![idx(k)]);
    let flipped = false;
    for (const d of diodes) {
      if (on.has(d.p.id)) {
        const m = vs.findIndex((s) => s.label === d.p.id);
        // The source's unknown is the current entering its + side: for an LED, the current it conducts.
        const i = x[nodes - 1 + m];
        if (i < -1e-9) { on.delete(d.p.id); flipped = true; }
      } else if (V(d.a) - V(d.k) > d.vf) { on.add(d.p.id); flipped = true; }
    }
    if (!flipped) {
      const volts = Array.from({ length: N }, (_, k) => V(k));
      const amps = new Map<string, number>(), watts = new Map<string, number>(), sourceAmps = new Map<string, number>();
      for (const c of conductors) {
        const id = c.id.replace(/:w$/, ''), i = (volts[c.a] - volts[c.b]) * c.g;
        if (!c.id.endsWith(':w')) amps.set(id, i);
        watts.set(id, (watts.get(id) ?? 0) + i * i / c.g);
      }
      for (const d of diodes) {
        if (on.has(d.p.id)) { const m = vs.findIndex((s) => s.label === d.p.id); amps.set(d.p.id, x[nodes - 1 + m]); }
        else amps.set(d.p.id, 0);
      }
      sources.forEach((s, m) => { sourceAmps.set(s.label, -x![nodes - 1 + m]); });

      // Uncertainty: nets touched by unmodelled parts, spread through anything that conducts, stopping at fixed nets.
      const uncertain = new Set<number>([...unknownTouch].filter((k) => !fixed.has(k)));
      const links = [...conductors.map((c) => [c.a, c.b]), ...diodes.map((d) => [d.a, d.k])];
      for (let changed = true; changed;) {
        changed = false;
        for (const [a, b2] of links) {
          if (uncertain.has(a) && !fixed.has(b2) && !uncertain.has(b2)) { uncertain.add(b2); changed = true; }
          if (uncertain.has(b2) && !fixed.has(a) && !uncertain.has(a)) { uncertain.add(a); changed = true; }
        }
      }
      const known = new Set<string>();
      for (const c of conductors) if (!uncertain.has(c.a) && !uncertain.has(c.b)) known.add(c.id.replace(/:w$/, ''));
      for (const d of diodes) if (!uncertain.has(d.a) && !uncertain.has(d.k)) known.add(d.p.id);
      // A source feeding an uncertain net has an uncertain current.
      // A source's current is known only when everything wired to its + side is known.
      for (const s of sources) {
        const feeds = [...conductors.filter((c) => c.a === s.a || c.b === s.a).map((c) => c.id.replace(/:w$/, '')), ...diodes.filter((d) => d.a === s.a || d.k === s.a).map((d) => d.p.id)];
        if (uncertain.has(s.a) || uncertain.has(s.b) || unknownTouch.has(s.a) || feeds.some((id) => !known.has(id))) sourceAmps.delete(s.label);
      }
      return { volts, amps, watts, on, known, uncertain, sourceAmps, fixed, outputs };
    }
  }
  return { volts: new Array<number>(N).fill(0), amps: new Map(), watts: new Map(), on: new Set(), known: new Set(), uncertain: new Set(Array.from({ length: N }, (_, k) => k)), sourceAmps: new Map(), fixed, outputs };
}

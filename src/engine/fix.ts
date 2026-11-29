/* "Fix it for me". Plain code applies every fix the safety check names (analyse.ts gives each finding
   that has one a NetFix), checks again, and repeats until nothing fixable is left. The model takes no
   part: the same rules that found a problem make its fix, so the fixed circuit always passes them.
   What code cannot fix safely (a short, a pin given 5 V, a part with a leg going nowhere) is left
   for the person, and listed. */
import { analyse, type Finding, type NetFix, type NetVerdict } from './analyse';
import { KINDS, netIndex, partName, partOf, pinOf, turnRound, valueAndKind, type Netlist, type NetKind, type NetPart } from './net';
import { pinLabel } from './wiring';
import { fmtOhms } from './units';

export interface Change {
  /** What was done, in plain words: "Added R2, a 1 kΩ resistor, between Arduino pin 9 and Q1's base (B)." */
  text: string;
  /** The problem it fixes: the finding's title. */
  why: string;
  /** The parts this change added or changed. */
  ids: string[];
}

export interface Fixed {
  net: Netlist;
  changes: Change[];
  /** Parts the fixes added, and parts they changed (turned round, a new value), for the diagram. */
  added: string[];
  changed: string[];
  verdict: NetVerdict;
  /** What is still wrong after every fix code can make. */
  left: Finding[];
}

const clone = (n: Netlist): Netlist => ({ ...n, parts: n.parts.map((p) => ({ ...p })), nets: n.nets.map((x) => [...x]), unclear: [...n.unclear] });

/** The next free id for a new part of this kind: R2 after R1, D1 when there is no D yet. */
export function newId(n: Netlist, kind: NetKind): string {
  const pre = KINDS[kind].prefix, re = new RegExp('^' + pre + '(\\d+)$');
  let k = n.parts.reduce((m, p) => { const x = p.id.match(re); return x ? Math.max(m, Number(x[1])) : m; }, 0) + 1;
  while (n.parts.some((p) => p.id === pre + k)) k++;
  return pre + k;
}

const part = (n: Netlist, ref: string): NetPart | undefined => n.parts.find((p) => p.id === partOf(ref));
const say = (n: Netlist, ref: string): string => { const p = part(n, ref); return p ? pinLabel(p, pinOf(ref)) : ref; };

/** Wires pin `own` of a new part to whatever `ref` is wired to (or straight to `ref` if it is loose). */
function wireTo(n: Netlist, own: string, ref: string): void {
  const k = netIndex(n, ref);
  if (k >= 0) n.nets[k].push(own); else n.nets.push([own, ref]);
}

/** Which other pin on a wire best names it: a board or battery pin first, as people describe wires by them. */
function namer(n: Netlist, refs: string[]): string | undefined {
  const rank = (r: string): number => { const k = part(n, r)?.kind; return k === 'board' ? 0 : k === 'battery' ? 1 : 2; };
  return [...refs].sort((a, b) => rank(a) - rank(b))[0];
}

interface Applied { net: Netlist; text: string; added?: string; changed?: string }

/** Applies one fix to a copy of the netlist, or null when it no longer fits the circuit. */
export function applyFix(input: Netlist, fx: NetFix): Applied | null {
  const n = clone(input);
  switch (fx.do) {
    case 'flip': {
      const p = n.parts.find((x) => x.id === fx.id);
      if (!p) return null;
      return { net: turnRound(n, fx.id), text: 'Turned ' + partName(p) + ' round.', changed: p.id };
    }
    case 'series': {
      const k = netIndex(n, fx.at);
      if (k < 0) return null;
      const others = n.nets[k].filter((r) => r !== fx.at);
      if (!others.length) return null;
      const id = newId(n, 'resistor');
      n.parts.push({ id, kind: 'resistor', value: fmtOhms(fx.ohms), ohms: fx.ohms });
      n.nets[k] = [...others, id + '.1'];
      n.nets.push([id + '.2', fx.at]);
      return { net: n, text: 'Added ' + id + ', a ' + fmtOhms(fx.ohms) + ' resistor, between ' + say(n, namer(n, others)!) + ' and ' + say(n, fx.at) + '.', added: id };
    }
    case 'add': {
      if (fx.pins.some(([, ref]) => !part(n, ref))) return null;
      const id = newId(n, fx.kind);
      n.parts.push({ id, kind: fx.kind, value: fx.value, ...(fx.ohms ? { ohms: fx.ohms } : {}) });
      for (const [own, ref] of fx.pins) wireTo(n, id + '.' + own, ref);
      const what = valueAndKind(fx.value, KINDS[fx.kind].name);
      const across = fx.across ? n.parts.find((p) => p.id === fx.across) : undefined;
      const kNet = n.nets[netIndex(n, id + '.K')] ?? [];
      const kName = namer(n, kNet.filter((r) => partOf(r) !== id && partOf(r) !== across?.id));
      const text = across
        ? 'Added ' + id + ', a ' + what + ', across ' + partName(across) + ', its striped end towards ' + (kName ? say(n, kName) : 'the + side') + '.'
        : 'Added ' + id + ', a ' + what + ', from ' + say(n, fx.pins[0][1]) + ' to ' + say(n, fx.pins[1][1]) + '.';
      return { net: n, text, added: id };
    }
    case 'value': {
      const p = n.parts.find((x) => x.id === fx.id);
      if (!p || p.kind !== 'resistor') return null;
      const was = p.ohms ?? 0;
      p.ohms = fx.ohms; p.value = fmtOhms(fx.ohms); p.chosen = false;
      return { net: n, text: 'Changed ' + p.id + ' from ' + fmtOhms(was) + ' to ' + fmtOhms(fx.ohms) + '.', changed: p.id };
    }
    case 'join': {
      if (!part(n, fx.a) || !part(n, fx.b)) return null;
      const ka = netIndex(n, fx.a), kb = netIndex(n, fx.b);
      if (ka >= 0 && ka === kb) return null;
      if (ka < 0 && kb < 0) n.nets.push([fx.a, fx.b]);
      else if (ka < 0) n.nets[kb].push(fx.a);
      else if (kb < 0) n.nets[ka].push(fx.b);
      else { n.nets[ka].push(...n.nets[kb]); n.nets.splice(kb, 1); }
      return { net: n, text: 'Joined ' + say(n, fx.a) + ' to ' + say(n, fx.b) + '.' };
    }
  }
}

/** Every fix code can make, applied one at a time, stops first, each followed by a fresh check. */
export function fixAll(input: Netlist): Fixed {
  let n = clone(input);
  const changes: Change[] = [], added: string[] = [], changed: string[] = [], tried = new Set<string>();
  for (let guard = 0; guard < 24; guard++) {
    const v = analyse(n);
    const next = [...v.findings.filter((x) => x.level === 'stop'), ...v.findings.filter((x) => x.level === 'warn')]
      .find((x) => x.fix && !tried.has(JSON.stringify(x.fix)));
    if (!next) break;
    tried.add(JSON.stringify(next.fix));
    const r = applyFix(n, next.fix!);
    if (!r) continue;
    n = r.net;
    changes.push({ text: r.text, why: next.title, ids: [r.added, r.changed].filter((x): x is string => !!x) });
    if (r.added) added.push(r.added);
    if (r.changed && !changed.includes(r.changed) && !added.includes(r.changed)) changed.push(r.changed);
  }
  const verdict = analyse(n);
  return { net: n, changes, added, changed, verdict, left: verdict.findings.filter((x) => x.level !== 'go') };
}

/** Whether "Fix it for me" has anything to do: a stop or warning that carries a fix. */
export const canFix = (v: NetVerdict): boolean => v.findings.some((x) => x.level !== 'go' && !!x.fix);

/* Share links: the whole circuit travels inside the URL fragment, so nothing is stored anywhere. */
import type { Circuit, Part } from './types';
import { isLedColour } from './units';
import { fromNetModel, type Netlist } from './net';

type Packed = { v: number; c: (string | number)[][] };

const toB64Url = (s: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64Url = (s: string): string => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)));

export function encode(c: Circuit): string {
  const o: Packed = { v: c.volts, c: c.chain.map((p) => (p.kind === 'resistor' ? ['r', p.ohms] : p.kind === 'led' ? ['l', p.colour, p.forward ? 1 : 0] : ['b'])) };
  return toB64Url(JSON.stringify(o));
}

export function decode(s: string): Circuit | null {
  try {
    const o = JSON.parse(fromB64Url(s)) as Partial<Packed>;
    const chain: Part[] = (Array.isArray(o.c) ? o.c : []).slice(0, 8).map((x): Part => {
      if (x[0] === 'r') return { kind: 'resistor', ohms: Number(x[1]) };
      if (x[0] === 'l') { const col = String(x[1]); return { kind: 'led', colour: isLedColour(col) ? col : 'red', forward: !!x[2] }; }
      return { kind: 'button' };
    });
    const v = Number(o.v);
    return { volts: v > 0 ? v : 9, chain };
  } catch {
    return null;
  }
}

/* Any circuit: the netlist travels the same way, under #n= instead of #c=. */
type PackedNet = { v: number; p: [string, string, string, string?][]; n: string[][] };

export function encodeNet(n: Netlist): string {
  const o: PackedNet = { v: n.volts, p: n.parts.map((p): [string, string, string, string?] => (p.colour ? [p.id, p.kind, p.value, p.colour] : [p.id, p.kind, p.value])), n: n.nets };
  return toB64Url(JSON.stringify(o));
}

export function decodeNet(s: string): Netlist | null {
  try {
    const o = JSON.parse(fromB64Url(s)) as Partial<PackedNet>;
    if (!Array.isArray(o.p) || !Array.isArray(o.n)) return null;
    const parts = o.p.slice(0, 60).map((x) => ({ id: String(x[0]), k: String(x[1]), x: String(x[2] ?? ''), c: x[3] ? String(x[3]) : '' }));
    // The packed pins are already in their clean form; fromNetModel keeps them as they are.
    const n = fromNetModel({ v: o.v, parts, nets: o.n.slice(0, 120) });
    return n.parts.length ? n : null;
  } catch {
    return null;
  }
}

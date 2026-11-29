/* What we ask the model for, and how its answer becomes a Circuit. No Firebase import here, so the
   engine tests can use it. The model proposes; this file normalises; check() decides.

   The answer shape is deliberately tiny. On the device the model writes its answer one token at a
   time at a modest speed, so a compact shape with one-letter keys and no confidence field roughly
   halves the time a read takes (measured 21 Nov 2026). The prompt describes the shape
   without a worked example on purpose: given an example such as a 390 ohm resistor and a red LED, the
   small model repeats it back for a drawing that has no parts at all (seen on 21 Nov). */
import type { Circuit, Part } from '../engine/types';
import { parseOhms, parseColour } from '../engine/units';

export const READ_PROMPT =
  'This is a hand-drawn or printed electronic circuit diagram with one loop. Start at the battery\'s + terminal (the longer plate, or the side marked +), follow the wire, and list every part in the order the current meets it. ' +
  'Answer with compact JSON only, of this shape: {"v":<supply volts as a number>,"p":[<one object per part, in order>],"m":<true or false>}. ' +
  'Each part object has k: "r" for a resistor (a zigzag or a rectangle), "l" for an LED (a triangle with a bar and two small arrows), or "b" for a push button (a switch with a push bar). ' +
  'A resistor also has x: its value exactly as written beside it. An LED also has c: its colour if written, and f: true if its triangle points the way you are travelling, false if it points back. ' +
  'v is the voltage written beside the battery, or 9 if none is written. m is true if the wire splits, parts sit side by side, or there are parts other than resistors, LEDs and buttons. ' +
  'Only list symbols that are actually drawn. A loop with only a battery and wire has "p":[]. Do not invent values.';

/** Plain JSON Schema, the form Chrome's Prompt API takes as a responseConstraint. */
export const READ_JSON_SCHEMA = {
  type: 'object',
  properties: {
    v: { type: 'number' },
    p: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          k: { type: 'string', enum: ['r', 'l', 'b'] },
          x: { type: 'string' },
          c: { type: 'string' },
          f: { type: 'boolean' },
        },
        required: ['k'],
      },
    },
    m: { type: 'boolean' },
  },
  required: ['v', 'p', 'm'],
} as const;

export interface ModelPart { k?: string; x?: string | number; c?: string; f?: boolean }
export interface ModelReading { v?: number | string; p?: ModelPart[]; m?: boolean }

export interface Reading {
  circuit: Circuit;
  /** Kept for the page's wording; the model no longer reports confidence, so this is false. */
  unsure: boolean;
  /** The model saw branches or parts this version does not handle. */
  branches: boolean;
}

/** Pulls JSON out of a model reply, tolerating code fences and stray prose around it. */
export function parseReading(text: string): ModelReading {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(t) as ModelReading; } catch { /* fall through */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1)) as ModelReading;
  throw new Error('The model did not answer with JSON');
}

export function fromModel(d: ModelReading): Reading {
  const v = Number(d.v);
  const volts = v > 0 && v <= 48 ? v : 9;
  const chain: Part[] = (Array.isArray(d.p) ? d.p : []).flatMap((p): Part[] => {
    if (!p || typeof p !== 'object') return [];
    const k = typeof p.k === 'string' ? p.k.trim().toLowerCase() : '';
    if (k === 'r' || k === 'resistor') return [{ kind: 'resistor', ohms: parseOhms(p.x) }];
    if (k === 'l' || k === 'led') return [{ kind: 'led', colour: parseColour(p.c), forward: p.f !== false }];
    if (k === 'b' || k === 'button') return [{ kind: 'button' }];
    return [];
  });
  return { circuit: { volts, chain }, unsure: false, branches: !!d.m };
}

/** True when two circuits would build the same board. */
export function sameCircuit(a: Circuit, b: Circuit): boolean {
  if (Math.abs(a.volts - b.volts) > 0.01 || a.chain.length !== b.chain.length) return false;
  return a.chain.every((p, i) => {
    const q = b.chain[i];
    if (p.kind !== q.kind) return false;
    if (p.kind === 'resistor' && q.kind === 'resistor') {
      // A value the code chose counts as no value written, so a blank read twice is the same reading.
      const x = p.chosen || !(p.ohms > 0) ? 0 : p.ohms, y = q.chosen || !(q.ohms > 0) ? 0 : q.ohms;
      return Math.abs(x - y) < 0.5;
    }
    if (p.kind === 'led' && q.kind === 'led') return p.colour === q.colour && p.forward === q.forward;
    return true;
  });
}

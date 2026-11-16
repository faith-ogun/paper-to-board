/* What we ask the model for, and how its answer becomes a Circuit. No Firebase import here, so the
   engine tests can use it. The model proposes; this file normalises; check() decides. */
import type { Circuit, Part } from '../engine/types';
import { parseOhms, parseColour } from '../engine/units';

export const READ_PROMPT =
  'This image is an electronic circuit diagram (a schematic). It may be hand-drawn, on a whiteboard, printed in a book, or a screenshot. ' +
  'Read it as one loop: start at the + terminal of the battery (the longer plate, or the side marked +), follow the wire, and list every part in the order the current meets it until you are back at the battery. ' +
  'For each part give kind: "resistor" (a zigzag or a rectangle), "led" (a triangle with a bar and two small arrows pointing away), or "button" (a switch with a push bar). ' +
  'For a resistor, copy its value exactly as written, for example "390", "1k", "4k7" or "270 Ω". For an LED, give its colour if it is written (otherwise "red"), and set forward to true if the triangle points the way you are travelling, false if it points back. ' +
  'Give supply_volts as written beside the battery, or 9 if nothing is written. If the loop holds only the battery and wire, parts is an empty list; never add a part that is not drawn. Set other_branches to true if the wire splits anywhere, if parts sit side by side, or if there are parts other than resistors, LEDs and buttons. Set confidence to "low" if the drawing is unclear. ' +
  'Answer with JSON only.';

/** Plain JSON Schema, the form Chrome's Prompt API takes as a responseConstraint. */
export const READ_JSON_SCHEMA = {
  type: 'object',
  properties: {
    supply_volts: { type: 'number' },
    parts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['resistor', 'led', 'button'] },
          value: { type: 'string' },
          colour: { type: 'string' },
          forward: { type: 'boolean' },
        },
        required: ['kind'],
      },
    },
    other_branches: { type: 'boolean' },
    confidence: { type: 'string', enum: ['high', 'low'] },
  },
  required: ['supply_volts', 'parts', 'other_branches', 'confidence'],
} as const;

export interface ModelPart { kind?: string; value?: string | number; colour?: string; forward?: boolean }
export interface ModelReading { supply_volts?: number | string; parts?: ModelPart[]; other_branches?: boolean; confidence?: string }

export interface Reading {
  circuit: Circuit;
  /** The model said it was not sure. */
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
  const v = Number(d.supply_volts);
  const volts = v > 0 && v <= 48 ? v : 9;
  const chain: Part[] = (Array.isArray(d.parts) ? d.parts : []).flatMap((p): Part[] => {
    if (!p || typeof p !== 'object') return [];
    if (p.kind === 'resistor') return [{ kind: 'resistor', ohms: parseOhms(p.value) }];
    if (p.kind === 'led') return [{ kind: 'led', colour: parseColour(p.colour), forward: p.forward !== false }];
    if (p.kind === 'button') return [{ kind: 'button' }];
    return [];
  });
  return { circuit: { volts, chain }, unsure: d.confidence === 'low', branches: !!d.other_branches };
}

/** True when two circuits would build the same board. */
export function sameCircuit(a: Circuit, b: Circuit): boolean {
  if (Math.abs(a.volts - b.volts) > 0.01 || a.chain.length !== b.chain.length) return false;
  return a.chain.every((p, i) => {
    const q = b.chain[i];
    if (p.kind !== q.kind) return false;
    if (p.kind === 'resistor' && q.kind === 'resistor') return Math.abs(p.ohms - q.ohms) < 0.5;
    if (p.kind === 'led' && q.kind === 'led') return p.colour === q.colour && p.forward === q.forward;
    return true;
  });
}

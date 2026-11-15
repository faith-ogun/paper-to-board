import { describe, it, expect } from 'vitest';
import { parseReading, fromModel, sameCircuit, READ_JSON_SCHEMA } from '../src/ai/reading';

describe('parseReading', () => {
  const obj = { supply_volts: 9, parts: [{ kind: 'resistor', value: '390' }], other_branches: false, confidence: 'high' };
  it('takes plain JSON', () => { expect(parseReading(JSON.stringify(obj))).toEqual(obj); });
  it('strips code fences', () => { expect(parseReading('```json\n' + JSON.stringify(obj) + '\n```')).toEqual(obj); });
  it('finds the object inside prose', () => { expect(parseReading('Here you go: ' + JSON.stringify(obj) + ' Hope that helps.')).toEqual(obj); });
  it('throws when there is none', () => { expect(() => parseReading('no idea')).toThrow(); });
});

describe('fromModel normalises what the model says', () => {
  it('parses values, colours and directions', () => {
    const r = fromModel({ supply_volts: '5', parts: [{ kind: 'resistor', value: '4k7' }, { kind: 'led', colour: ' Green ' }, { kind: 'button' }], other_branches: false, confidence: 'high' });
    expect(r.circuit).toEqual({ volts: 5, chain: [{ kind: 'resistor', ohms: 4700 }, { kind: 'led', colour: 'green', forward: true }, { kind: 'button' }] });
    expect(r.unsure).toBe(false); expect(r.branches).toBe(false);
  });
  it('falls back to red, 9 V and forward, and drops unknown parts', () => {
    const r = fromModel({ supply_volts: 120, parts: [{ kind: 'led', colour: 'purple', forward: false }, { kind: 'capacitor' }, null as unknown as { kind: string }], other_branches: true, confidence: 'low' });
    expect(r.circuit).toEqual({ volts: 9, chain: [{ kind: 'led', colour: 'red', forward: false }] });
    expect(r.unsure).toBe(true); expect(r.branches).toBe(true);
  });
  it('keeps an unreadable resistor value as NaN so the check can ask for it', () => {
    expect(fromModel({ parts: [{ kind: 'resistor', value: 'smudge' }] }).circuit.chain[0]).toEqual({ kind: 'resistor', ohms: NaN });
  });
  it('copes with no parts at all', () => { expect(fromModel({}).circuit).toEqual({ volts: 9, chain: [] }); });
});

describe('sameCircuit', () => {
  const a = { volts: 9, chain: [{ kind: 'resistor' as const, ohms: 390 }, { kind: 'led' as const, colour: 'red' as const, forward: true }] };
  it('matches equal circuits', () => { expect(sameCircuit(a, JSON.parse(JSON.stringify(a)))).toBe(true); });
  it('spots a different value, colour, direction or length', () => {
    expect(sameCircuit(a, { ...a, chain: [{ kind: 'resistor', ohms: 330 }, a.chain[1]] })).toBe(false);
    expect(sameCircuit(a, { ...a, chain: [a.chain[0], { kind: 'led', colour: 'green', forward: true }] })).toBe(false);
    expect(sameCircuit(a, { ...a, chain: [a.chain[0], { kind: 'led', colour: 'red', forward: false }] })).toBe(false);
    expect(sameCircuit(a, { ...a, chain: [a.chain[0]] })).toBe(false);
    expect(sameCircuit(a, { ...a, volts: 5 })).toBe(false);
  });
});

describe('the on-device schema', () => {
  it('requires the four top-level fields and only the kind of each part', () => {
    expect(READ_JSON_SCHEMA.required).toEqual(['supply_volts', 'parts', 'other_branches', 'confidence']);
    expect(READ_JSON_SCHEMA.properties.parts.items.required).toEqual(['kind']);
  });
});

import { describe, it, expect } from 'vitest';
import { parseReading, fromModel, sameCircuit, READ_JSON_SCHEMA, READ_PROMPT } from '../src/ai/reading';

describe('parseReading', () => {
  const obj = { v: 9, p: [{ k: 'r', x: '390' }], m: false };
  it('takes plain JSON', () => { expect(parseReading(JSON.stringify(obj))).toEqual(obj); });
  it('strips code fences', () => { expect(parseReading('```json\n' + JSON.stringify(obj) + '\n```')).toEqual(obj); });
  it('finds the object inside prose', () => { expect(parseReading('Here you go: ' + JSON.stringify(obj) + ' Hope that helps.')).toEqual(obj); });
  it('throws when there is none', () => { expect(() => parseReading('no idea')).toThrow(); });
});

describe('fromModel normalises the compact answer', () => {
  it('parses values, colours and directions', () => {
    const r = fromModel({ v: '5', p: [{ k: 'r', x: '4k7' }, { k: 'l', c: ' Green ' }, { k: 'b' }], m: false });
    expect(r.circuit).toEqual({ volts: 5, chain: [{ kind: 'resistor', ohms: 4700 }, { kind: 'led', colour: 'green', forward: true }, { kind: 'button' }] });
    expect(r.branches).toBe(false);
  });
  it('still accepts the long key names a cloud model might use', () => {
    const r = fromModel({ v: 9, p: [{ k: 'resistor', x: 220 }, { k: 'LED', c: 'blue', f: false }], m: true });
    expect(r.circuit.chain).toEqual([{ kind: 'resistor', ohms: 220 }, { kind: 'led', colour: 'blue', forward: false }]);
    expect(r.branches).toBe(true);
  });
  it('falls back to red, 9 V and forward, and drops unknown parts', () => {
    const r = fromModel({ v: 120, p: [{ k: 'l', c: 'purple', f: false }, { k: 'c' }, null as unknown as { k: string }], m: true });
    expect(r.circuit).toEqual({ volts: 9, chain: [{ kind: 'led', colour: 'red', forward: false }] });
  });
  it('keeps an unreadable resistor value as NaN so the check can ask for it', () => {
    expect(fromModel({ p: [{ k: 'r', x: 'smudge' }] }).circuit.chain[0]).toEqual({ kind: 'resistor', ohms: NaN });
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

describe('the on-device schema and prompt', () => {
  it('requires the three top-level fields and only the kind of each part', () => {
    expect(READ_JSON_SCHEMA.required).toEqual(['v', 'p', 'm']);
    expect(READ_JSON_SCHEMA.properties.p.items.required).toEqual(['k']);
  });
  it('describes the compact shape without a worked example that the model could repeat back', () => {
    expect(READ_PROMPT).toContain('"p":[<one object per part, in order>]');
    expect(READ_PROMPT).not.toMatch(/"x":"\d/);
    expect(READ_PROMPT).toContain('"p":[]');
    expect(READ_PROMPT.length).toBeLessThan(1200);
  });
});

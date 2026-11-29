import { describe, it, expect } from 'vitest';
import { fromNetModel, type ModelNetlist } from '../src/engine/net';
import { analyse } from '../src/engine/analyse';
import { fixAll, canFix, newId } from '../src/engine/fix';
import { placeNet } from '../src/engine/netplace';

const N = (d: ModelNetlist) => fromNetModel(d);

/** Drawing 18, as the cloud reads it: an Arduino switching a motor through a transistor, no base resistor, no diode. */
const drawing18: ModelNetlist = {
  v: 6,
  parts: [{ id: 'U1', k: 'board', x: 'Arduino' }, { id: 'Q1', k: 'npn', x: '2N2222' }, { id: 'M1', k: 'motor' }, { id: 'B1', k: 'battery', x: '6V' }],
  nets: [['U1.D9', 'Q1.B'], ['U1.GND', 'Q1.E'], ['M1.2', 'Q1.C'], ['Q1.E', 'B1.-'], ['M1.1', 'B1.+']],
};

describe('Fix it for me', () => {
  it('adds the base resistor and the motor diode to drawing 18, and the check passes', () => {
    const before = analyse(N(drawing18));
    expect(before.level).toBe('stop');
    expect(canFix(before)).toBe(true);
    const f = fixAll(N(drawing18));
    expect(f.verdict.level).not.toBe('stop');
    expect(f.left.filter((x) => x.level === 'stop')).toEqual([]);
    expect(f.added).toEqual(['R1', 'D1']);
    const r = f.net.parts.find((p) => p.id === 'R1')!;
    expect(r.kind).toBe('resistor');
    expect(r.ohms).toBe(1000);
    // R1 sits between pin 9 and the base; the base no longer touches pin 9.
    expect(f.net.nets.find((x) => x.includes('Q1.B'))!.sort()).toEqual(['Q1.B', 'R1.2']);
    expect(f.net.nets.find((x) => x.includes('U1.D9'))!.sort()).toEqual(['R1.1', 'U1.D9']);
    // D1 across the motor: plain end on the collector side, striped end on the battery's +.
    expect(f.net.nets.find((x) => x.includes('D1.A'))).toContain('Q1.C');
    expect(f.net.nets.find((x) => x.includes('D1.K'))).toContain('B1.+');
    expect(f.changes.map((c) => c.text)).toEqual([
      'Added R1, a 1 kΩ resistor, between Arduino pin 9 and Q1\'s base (B).',
      'Added D1, a 1N4007 diode, across M1 (DC motor), its striped end towards the battery\'s + (red lead).',
    ]);
    expect(f.changes[0].why).toMatch(/needs a base resistor/);
    // The fixed circuit goes on a breadboard.
    expect(placeNet(f.net).items.length).toBeGreaterThan(0);
  });

  it('turns a backwards LED round', () => {
    const f = fixAll(N({ v: 9, parts: [{ id: 'B1', k: 'battery', x: '9V' }, { id: 'R1', k: 'resistor', x: '390' }, { id: 'D1', k: 'led', c: 'red' }], nets: [['B1.+', 'R1.1'], ['R1.2', 'D1.K'], ['D1.A', 'B1.-']] }));
    expect(f.verdict.level).toBe('go');
    expect(f.changed).toEqual(['D1']);
    expect(f.changes[0].text).toBe('Turned D1 (red LED) round.');
  });

  it('puts a resistor in front of an LED that has none', () => {
    const f = fixAll(N({ v: 9, parts: [{ id: 'B1', k: 'battery', x: '9V' }, { id: 'D1', k: 'led', c: 'red' }, { id: 'D2', k: 'led', c: 'green' }, { id: 'R1', k: 'resistor', x: '330' }],
      nets: [['B1.+', 'D1.A', 'R1.1'], ['D1.K', 'B1.-', 'D2.K'], ['R1.2', 'D2.A']] }));
    expect(f.added).toEqual(['R2']);
    expect(f.net.parts.find((p) => p.id === 'R2')!.ohms).toBe(390);
    expect(f.verdict.findings.filter((x) => x.level === 'stop')).toEqual([]);
  });

  it('changes a resistor that lets too much through', () => {
    const f = fixAll(N({ v: 9, parts: [{ id: 'B1', k: 'battery', x: '9V' }, { id: 'R1', k: 'resistor', x: '100' }, { id: 'D1', k: 'led', c: 'red' }, { id: 'U1', k: 'board', x: 'Arduino' }],
      nets: [['B1.+', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', 'B1.-']] }));
    expect(f.changes[0].text).toBe('Changed R1 from 100 Ω to 390 Ω.');
  });

  it('adds a pull-down to a button input, and joins a board\'s ground to the battery', () => {
    const f = fixAll(N({ v: 5, parts: [{ id: 'U1', k: 'board', x: 'Arduino' }, { id: 'S1', k: 'button' }, { id: 'B1', k: 'battery', x: '5V' }, { id: 'R1', k: 'resistor', x: '220' }, { id: 'D1', k: 'led' }],
      nets: [['U1.D2', 'S1.1'], ['S1.2', 'U1.5V'], ['B1.+', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', 'B1.-'], ['U1.GND', 'U1.GND2']] }));
    const texts = f.changes.map((c) => c.text).join('\n');
    expect(texts).toMatch(/Added R2, a 10 kΩ resistor, from Arduino pin 2 to Arduino GND/);
    expect(f.verdict.findings.some((x) => /floats/.test(x.title))).toBe(false);
  });

  it('leaves what it cannot fix, and says so', () => {
    const f = fixAll(N({ v: 9, parts: [{ id: 'B1', k: 'battery', x: '9V' }], nets: [['B1.+', 'B1.-']] }));
    expect(f.changes).toEqual([]);
    expect(f.left.map((x) => x.title)).toContain('The battery is shorted');
    expect(canFix(analyse(N({ v: 9, parts: [{ id: 'B1', k: 'battery', x: '9V' }], nets: [['B1.+', 'B1.-']] })))).toBe(false);
  });

  it('never changes the netlist it was given', () => {
    const n = N(drawing18), copy = JSON.stringify(n);
    fixAll(n);
    expect(JSON.stringify(n)).toBe(copy);
  });

  it('names new parts after the ones already there', () => {
    const n = N({ v: 9, parts: [{ id: 'R1', k: 'resistor' }, { id: 'R3', k: 'resistor' }, { id: 'RV1', k: 'pot' }], nets: [] });
    expect(newId(n, 'resistor')).toBe('R4');
    expect(newId(n, 'diode')).toBe('D1');
  });
});

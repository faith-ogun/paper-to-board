import { describe, it, expect } from 'vitest';
import { place } from '../src/engine/place';
import { stepHTML, plain, speakable, partsList, describe as describeCircuit } from '../src/engine/steps';
import type { Circuit } from '../src/engine/types';

const c: Circuit = { volts: 9, chain: [{ kind: 'resistor', ohms: 390 }, { kind: 'led', colour: 'red', forward: true }] };

describe('place', () => {
  it('puts the parts end to end from column 5', () => {
    const p = place(c);
    expect(p.items).toEqual([
      { t: 'wire', pol: '+', col: 5 },
      { t: 'resistor', p: c.chain[0], row: 'b', c1: 5, c2: 9 },
      { t: 'led', p: c.chain[1], row: 'c', c1: 9, c2: 10 },
      { t: 'wire', pol: '-', col: 10 },
      { t: 'battery' },
    ]);
    expect(p.maxCol).toBe(10);
  });
  it('shares columns between neighbours so they are joined', () => {
    const p = place({ volts: 9, chain: [{ kind: 'button' }, { kind: 'resistor', ohms: 390 }, { kind: 'led', colour: 'red', forward: true }] });
    const items = p.items.filter((it) => it.t !== 'wire' && it.t !== 'battery') as { c1: number; c2: number; row: string }[];
    for (let i = 1; i < items.length; i++) expect(items[i].c1).toBe(items[i - 1].c2);
    expect(items.map((it) => it.row)).toEqual(['b', 'c', 'd']);
  });
});

describe('steps', () => {
  it('names holes and bands', () => {
    const p = place(c);
    expect(plain(stepHTML(p.items[0], c))).toContain('a5');
    expect(plain(stepHTML(p.items[1], c))).toContain('orange, white, brown');
    expect(plain(stepHTML(p.items[2], c))).toContain('long leg in c9');
    expect(plain(stepHTML(p.items[4], c))).toContain('9 V battery');
  });
  it('puts the long leg on the + side when the LED is turned round', () => {
    const back: Circuit = { volts: 9, chain: [{ kind: 'led', colour: 'red', forward: false }] };
    expect(plain(stepHTML(place(back).items[1], back))).toContain('long leg in b6');
  });
  it('speaks units out loud', () => {
    expect(speakable('Put the <b>4.7 kΩ resistor</b> in holes <span>b5</span> at 9 V, 20 mA')).toBe('Put the 4.7 kilo-ohm resistor in holes b 5 at 9 volt, 20  milliamps');
  });
  it('lists parts once each, with counts', () => {
    const two: Circuit = { volts: 9, chain: [{ kind: 'resistor', ohms: 390 }, { kind: 'led', colour: 'red', forward: true }, { kind: 'led', colour: 'red', forward: true }] };
    expect(partsList(two)[0]).toBe('390 Ω resistor (orange, white, brown)');
    expect(partsList(two)[1]).toBe('2 × Red LED');
    expect(partsList(two)).toHaveLength(5);
  });
  it('describes a circuit in one line', () => {
    expect(describeCircuit(c)).toBe('9 V battery, then 390 Ω resistor and red LED, back to the battery');
  });
});

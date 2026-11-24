import { describe, it, expect } from 'vitest';
import fixtures from './fixtures/cloud-netlists.json';
import { readNetlist } from '../src/ai/netreading';
import { analyse } from '../src/engine/analyse';
import { netSteps, netPartsList } from '../src/engine/wiring';

const read = (k: keyof typeof fixtures) => readNetlist(fixtures[k]);

describe('real cloud readings of three circuits', () => {
  it('a Raspberry Pi with an LED and a servo passes, with the LED current worked out', () => {
    const v = analyse(read('pi-led-servo'));
    expect(v.findings).toEqual([]);
    expect(v.level).toBe('go');
    expect(v.nums).toContainEqual(['D1 red LED', '3.9 mA']);
    expect(v.notes.join(' ')).toMatch(/SG90/);
    expect(v.cannot.join(' ')).toMatch(/servo/);
  });
  it('an Arduino switching a motor through a transistor, with a diode, passes', () => {
    const n = read('arduino-motor'), v = analyse(n);
    expect(v.findings).toEqual([]);
    expect(netPartsList(n)).toContain('2N2222 NPN transistor (legs E, B, C, flat face towards you)');
  });
  it('a 555 flasher passes and its timing is worked out', () => {
    const n = read('555-flasher'), v = analyse(n);
    expect(n.parts.find((p) => p.id === 'D1')?.colour).toBe('green');
    expect(v.level).toBe('go');
    expect(v.notes.join(' ')).toMatch(/about 6.9 times a second/);
    expect(netSteps(n).length).toBeGreaterThan(8);
  });
});

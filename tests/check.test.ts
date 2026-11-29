import { describe, it, expect } from 'vitest';
import { check } from '../src/engine/check';
import type { Circuit, LedColour, Part } from '../src/engine/types';

const R = (ohms: number): Part => ({ kind: 'resistor', ohms });
const L = (colour: LedColour = 'red', forward = true): Part => ({ kind: 'led', colour, forward });
const B = (): Part => ({ kind: 'button' });
const cir = (volts: number, ...chain: Part[]): Circuit => ({ volts, chain });
const current = (c: Circuit): string => check(c).nums.find((n) => n[0] === 'Current')?.[1] ?? '';

describe('the twenty drawings, where the check decides', () => {
  it('1. 390 Ω and a red LED: go, about 18 mA', () => { const v = check(cir(9, R(390), L())); expect(v.level).toBe('go'); expect(current(cir(9, R(390), L()))).toBe('17.9 mA'); });
  it('2. a red LED with no resistor: stop, and the fix adds 390 Ω', () => {
    const c = cir(9, L()), v = check(c);
    expect(v.level).toBe('stop'); expect(v.title).toMatch(/No resistor/); expect(v.fix?.label).toBe('Add a 390 Ω resistor');
    v.fix!.apply(c); expect(c.chain).toEqual([R(390), L()]); expect(check(c).level).toBe('go');
  });
  it('3. 270 Ω, red and green in a line: go', () => { expect(check(cir(9, R(270), L('red'), L('green'))).level).toBe('go'); expect(current(cir(9, R(270), L('red'), L('green')))).toBe('17.8 mA'); });
  it('4. 1 kΩ and a blue LED: go, 6 mA', () => { expect(check(cir(9, R(1000), L('blue'))).level).toBe('go'); expect(current(cir(9, R(1000), L('blue')))).toBe('6 mA'); });
  it('5. 220 Ω and a yellow LED at 5 V: go', () => { expect(check(cir(5, R(220), L('yellow'))).level).toBe('go'); expect(current(cir(5, R(220), L('yellow')))).toBe('13.2 mA'); });
  it('6. 4k7 and a red LED: go, dim', () => { const v = check(cir(9, R(4700), L())); expect(v.level).toBe('go'); expect(v.detail).toMatch(/dimmer/); });
  it('7. a button, 390 Ω and a red LED: go, with the button note', () => { const v = check(cir(9, B(), R(390), L())); expect(v.level).toBe('go'); expect(v.notes).toHaveLength(1); });
  it('8. the LED drawn backwards: stop, and the fix turns it round', () => {
    const c = cir(9, R(390), L('red', false)), v = check(c);
    expect(v.level).toBe('stop'); expect(v.title).toMatch(/wrong way round/); expect(v.detail).toMatch(/5 V/);
    v.fix!.apply(c); expect(check(c).level).toBe('go');
  });
  it('9. 100 Ω and a red LED: stop, too much current, fix swaps to 390 Ω', () => {
    const c = cir(9, R(100), L()), v = check(c);
    expect(v.level).toBe('stop'); expect(v.title).toBe('Too much current: 70 mA'); expect(v.fix?.label).toBe('Change it to 390 Ω');
    v.fix!.apply(c); expect(check(c).level).toBe('go');
  });
  it('12. 330 Ω and a red LED: a little over 20 mA', () => { const v = check(cir(9, R(330), L())); expect(v.level).toBe('warn'); expect(v.title).toMatch(/little over/); });
  it('13. 1k and a white LED at 6 V: go, 3 mA', () => { expect(current(cir(6, R(1000), L('white')))).toBe('3 mA'); });
  it('14. two resistors add up', () => { expect(current(cir(9, R(220), R(180), L()))).toBe('17.5 mA'); expect(check(cir(9, R(220), R(180), L())).fix).toBeNull(); });
});

describe('the other things the check catches', () => {
  it('nothing yet: waiting', () => { expect(check(cir(9)).level).toBe('wait'); });
  it('a button alone would short the battery', () => { const v = check(cir(9, B())); expect(v.level).toBe('stop'); expect(v.title).toMatch(/short/); });
  it('a resistor with no value: asks for it, never stops (the page chooses one beside an LED first, see choose.test.ts)', () => { const v = check(cir(9, R(NaN), L())); expect(v.level).toBe('wait'); expect(v.title).toMatch(/value/); });
  it('no voltage', () => { expect(check(cir(0, R(390), L())).title).toBe('No supply voltage'); });
  it('very dim under 1 mA', () => { const v = check(cir(9, R(10000), L())); expect(v.level).toBe('warn'); expect(v.title).toBe('Very dim'); expect(v.fix?.label).toBe('Change it to 390 Ω'); });
  it('not enough voltage for a blue LED on 3 V', () => { const v = check(cir(3, R(100), L('blue'))); expect(v.level).toBe('warn'); expect(v.title).toMatch(/Not enough voltage/); });
  it('a resistor alone that would get hot', () => { const v = check(cir(9, R(47))); expect(v.level).toBe('stop'); expect(v.title).toMatch(/would get hot/); });
  it('a resistor alone that is fine, but dark', () => { const v = check(cir(9, R(1000))); expect(v.level).toBe('go'); expect(v.title).toMatch(/nothing lights up/); });
  it('a resistor that overheats even at a sane LED current', () => { const v = check(cir(24, R(1000), L())); expect(v.level).toBe('stop'); expect(v.title).toMatch(/would get hot/); });
  it('never mutates the circuit it was given', () => { const c = cir(9, L()); const before = JSON.stringify(c); check(c); expect(JSON.stringify(c)).toBe(before); });
});

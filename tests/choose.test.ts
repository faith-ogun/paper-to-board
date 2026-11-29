import { describe, it, expect } from 'vitest';
import { check } from '../src/engine/check';
import { chooseLoopValue, chooseNetValues } from '../src/engine/choose';
import { fromNetModel, type ModelNetlist } from '../src/engine/net';
import { analyse } from '../src/engine/analyse';
import { sameCircuit } from '../src/ai/reading';
import type { Circuit } from '../src/engine/types';

const loop = (ohms: number, forward = true): Circuit => ({ volts: 9, chain: [{ kind: 'resistor', ohms }, { kind: 'led', colour: 'red', forward }] });

describe('a resistor drawn with no value', () => {
  it('is given the right size beside an LED, never a guessed number, and says so', () => {
    const c = loop(NaN);
    expect(chooseLoopValue(c)).toBe(390); // (9 V − 2 V) ÷ 20 mA = 350 Ω, next standard value 390 Ω
    const v = check(c);
    expect(v.level).toBe('go');
    expect(v.notes[0]).toMatch(/No value is written beside the resistor, so I chose 390 Ω/);
  });

  it('asks for the value when nothing fixes the right size, and does not stop', () => {
    const c: Circuit = { volts: 9, chain: [{ kind: 'resistor', ohms: NaN }] };
    expect(chooseLoopValue(c)).toBeNull();
    const v = check(c);
    expect(v.level).toBe('wait');
    expect(v.title).toBe('Write the resistor\'s value');
  });

  it('leaves a written value alone', () => {
    const c = loop(1000);
    expect(chooseLoopValue(c)).toBeNull();
    expect(check(c).notes).toEqual([]);
  });

  it('still stops a backwards LED whose resistor was chosen', () => {
    const c = loop(NaN, false);
    chooseLoopValue(c);
    expect(check(c).level).toBe('stop');
  });

  it('counts a chosen value as no value when two reads are compared', () => {
    const a = loop(NaN); chooseLoopValue(a);
    expect(sameCircuit(a, loop(NaN))).toBe(true);
    expect(sameCircuit(a, loop(390))).toBe(false);
  });

  it('is chosen in a whole-circuit reading of a simple loop', () => {
    const n = fromNetModel({ v: 9, parts: [{ id: 'B1', k: 'battery', x: '9V' }, { id: 'R1', k: 'resistor', x: '' }, { id: 'D1', k: 'led', c: 'red' }], nets: [['B1.+', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', 'B1.-']] });
    expect(chooseNetValues(n).map((p) => p.id)).toEqual(['R1']);
    const v = analyse(n);
    expect(v.level).toBe('go');
    expect(v.notes.join(' ')).toMatch(/No value is written beside R1, so I chose 390 Ω/);
  });

  it('is asked for, not chosen, when the circuit is not a simple loop', () => {
    const n = fromNetModel({ v: 5, parts: [{ id: 'PI', k: 'board', x: 'Raspberry Pi' }, { id: 'R1', k: 'resistor', x: '' }, { id: 'D1', k: 'led' }], nets: [['PI.GPIO18', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', 'PI.GND']] });
    expect(chooseNetValues(n)).toEqual([]);
    expect(analyse(n).findings.map((f) => f.title)).toContain('R1 (resistor) has no value written');
  });
});

describe('a plain diode the wrong way round', () => {
  const blocked: ModelNetlist = {
    v: 9,
    parts: [{ id: 'B1', k: 'battery', x: '9V' }, { id: 'R1', k: 'resistor', x: '390' }, { id: 'D1', k: 'diode', x: '' }],
    nets: [['B1.+', 'R1.1'], ['R1.2', 'D1.K'], ['D1.A', 'B1.-']],
  };

  it('stops when it blocks the only path, as a backwards LED does', () => {
    const v = analyse(fromNetModel(blocked));
    expect(v.level).toBe('stop');
    expect(v.findings.find((f) => f.level === 'stop')?.title).toMatch(/D1 .* is the wrong way round/);
    expect(v.findings.find((f) => f.level === 'stop')?.detail).toMatch(/If you meant an LED, draw its two small arrows/);
  });

  it('is fine pointing forwards', () => {
    const v = analyse(fromNetModel({ ...blocked, nets: [['B1.+', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', 'B1.-']] }));
    expect(v.findings.some((f) => f.title.includes('wrong way round'))).toBe(false);
  });

  it('is left alone across a load that still draws current, as a flyback diode is', () => {
    const v = analyse(fromNetModel({
      v: 9,
      parts: [{ id: 'B1', k: 'battery', x: '9V' }, { id: 'R1', k: 'resistor', x: '1k' }, { id: 'D1', k: 'diode', x: '1N4007' }],
      nets: [['B1.+', 'R1.1', 'D1.K'], ['R1.2', 'D1.A', 'B1.-']],
    }));
    expect(v.findings.some((f) => f.title.includes('wrong way round'))).toBe(false);
  });
});

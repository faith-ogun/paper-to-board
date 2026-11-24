import { describe, it, expect } from 'vitest';
import { fromNetModel, toChain, boardPin, parseFarads, mergeNets, type ModelNetlist } from '../src/engine/net';
import { solve } from '../src/engine/solve';
import { analyse } from '../src/engine/analyse';
import { readNetlist } from '../src/ai/netreading';

const N = (d: ModelNetlist) => fromNetModel(d);
const titles = (d: ModelNetlist): string[] => analyse(N(d)).findings.map((f) => f.level + ': ' + f.title);

const ledLoop: ModelNetlist = {
  v: 9,
  parts: [{ id: 'B1', k: 'battery', x: '9V' }, { id: 'R1', k: 'resistor', x: '390' }, { id: 'D1', k: 'led', c: 'red' }],
  nets: [['B1.+', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', 'B1.-']],
};

describe('reading a netlist', () => {
  it('cleans kinds, pins and values', () => {
    const n = N({ v: '5', parts: [{ id: 'Q1', k: 'NPN', x: '2N2222' }, { id: 'C1', k: 'electrolytic', x: '100uF 16V' }, { id: 'PI', k: 'board', x: 'Raspberry Pi 4' }], nets: [['Q1.base', 'PI.GPIO18'], ['C1.pos', 'Q1.collector']] });
    expect(n.parts.map((p) => p.kind)).toEqual(['npn', 'ecap', 'board']);
    expect(n.parts[1].farads).toBeCloseTo(1e-4);
    expect(n.parts[1].volts).toBe(16);
    expect(n.parts[2].board).toBe('pi');
    expect(n.nets).toEqual([['Q1.B', 'PI.GPIO18'], ['C1.+', 'Q1.C']]);
  });
  it('merges every ground symbol into one net', () => {
    const n = N({ v: 9, parts: [{ id: 'B1', k: 'battery' }, { id: 'G1', k: 'ground' }, { id: 'G2', k: 'ground' }, { id: 'D1', k: 'led' }], nets: [['B1.-', 'G1.G'], ['D1.K', 'G2.G']] });
    expect(n.nets).toEqual([['B1.-', 'D1.K']]);
    expect(n.parts.find((p) => p.id === 'G1')).toBeUndefined();
  });
  it('joins nets that share a pin', () => {
    expect(mergeNets([['a.1', 'b.1'], ['c.1', 'd.1'], ['b.1', 'c.1']])).toEqual([['a.1', 'b.1', 'c.1', 'd.1']]);
  });
  it('drops references to parts that were not listed', () => {
    expect(N({ parts: [{ id: 'R1', k: 'resistor' }], nets: [['R1.1', 'X9.2']] }).nets).toEqual([['R1.1']]);
  });
  it('reads a reply with a code fence around it', () => {
    expect(readNetlist('```json\n' + JSON.stringify(ledLoop) + '\n```').parts).toHaveLength(3);
  });
  it('parses capacitor values', () => {
    expect(parseFarads('100nF')).toBeCloseTo(1e-7);
    expect(parseFarads('0.1µF')).toBeCloseTo(1e-7);
    expect(parseFarads('10 uF 25V')).toBeCloseTo(1e-5);
  });
  it('knows Raspberry Pi and Arduino pins', () => {
    expect(boardPin('pi', 'GPIO18')).toEqual({ role: 'gpio', name: 'GPIO18', phys: 12 });
    expect(boardPin('pi', 'pin 12')).toEqual({ role: 'gpio', name: 'GPIO18', phys: 12 });
    expect(boardPin('pi', '5V').role).toBe('5v');
    expect(boardPin('pi', 'pin 6').role).toBe('gnd');
    expect(boardPin('arduino', 'D9')).toEqual({ role: 'gpio', name: 'pin 9' });
    expect(boardPin('arduino', '~10').name).toBe('pin 10');
    expect(boardPin('arduino', 'A0').role).toBe('gpio');
  });
});

describe('one plain loop goes back to the original path', () => {
  it('turns a single loop into a chain', () => {
    expect(toChain(N(ledLoop))).toEqual({ volts: 9, chain: [{ kind: 'resistor', ohms: 390 }, { kind: 'led', colour: 'red', forward: true }] });
  });
  it('keeps a backwards LED backwards', () => {
    const d: ModelNetlist = { ...ledLoop, nets: [['B1.+', 'R1.1'], ['R1.2', 'D1.K'], ['D1.A', 'B1.-']] };
    expect(toChain(N(d))?.chain[1]).toEqual({ kind: 'led', colour: 'red', forward: false });
  });
  it('refuses a circuit with a branch', () => {
    const d: ModelNetlist = { v: 9, parts: [...ledLoop.parts!, { id: 'D2', k: 'led', c: 'green' }], nets: [['B1.+', 'R1.1'], ['R1.2', 'D1.A', 'D2.A'], ['D1.K', 'D2.K', 'B1.-']] };
    expect(toChain(N(d))).toBeNull();
  });
  it('refuses a circuit with other parts', () => {
    expect(toChain(N({ v: 9, parts: [{ id: 'B1', k: 'battery' }, { id: 'M1', k: 'motor' }], nets: [['B1.+', 'M1.1'], ['M1.2', 'B1.-']] }))).toBeNull();
  });
});

describe('the solver', () => {
  it('gives the LED loop the same current as Ohm\'s law', () => {
    const s = solve(N(ledLoop));
    expect(s.amps.get('D1')! * 1000).toBeCloseTo((9 - 2) / 390 * 1000, 0);
    expect(s.known.has('R1')).toBe(true);
  });
  it('divides a voltage', () => {
    const n = N({ v: 9, parts: [{ id: 'B1', k: 'battery' }, { id: 'R1', k: 'resistor', x: '1k' }, { id: 'R2', k: 'resistor', x: '2k' }], nets: [['B1.+', 'R1.1'], ['R1.2', 'R2.1'], ['R2.2', 'B1.-']] });
    const s = solve(n);
    expect(s.volts[1]).toBeCloseTo(6, 2);
  });
  it('lights two LEDs in parallel, each with its own resistor', () => {
    const n = N({ v: 5, parts: [{ id: 'B1', k: 'battery', x: '5V' }, { id: 'R1', k: 'resistor', x: '150' }, { id: 'R2', k: 'resistor', x: '100' }, { id: 'D1', k: 'led', c: 'red' }, { id: 'D2', k: 'led', c: 'blue' }],
      nets: [['B1.+', 'R1.1', 'R2.1'], ['R1.2', 'D1.A'], ['R2.2', 'D2.A'], ['D1.K', 'D2.K', 'B1.-']] });
    const s = solve(n);
    expect(s.amps.get('D1')! * 1000).toBeCloseTo(20, 0);
    expect(s.amps.get('D2')! * 1000).toBeCloseTo(20, 0);
    expect(analyse(n).level).toBe('go');
  });
  it('does not stand behind numbers that run through a transistor', () => {
    const n = N({ v: 9, parts: [{ id: 'B1', k: 'battery' }, { id: 'R1', k: 'resistor', x: '330' }, { id: 'D1', k: 'led' }, { id: 'Q1', k: 'npn' }, { id: 'R2', k: 'resistor', x: '1k' }],
      nets: [['B1.+', 'R1.1', 'R2.1'], ['R1.2', 'D1.A'], ['D1.K', 'Q1.C'], ['R2.2', 'Q1.B'], ['Q1.E', 'B1.-']] });
    const s = solve(n);
    expect(s.known.has('D1')).toBe(false);
    expect(s.known.has('R1')).toBe(false);
  });
});

describe('the check for any circuit', () => {
  it('passes a good LED loop', () => {
    expect(analyse(N(ledLoop)).level).toBe('go');
  });
  it('stops an LED with no resistor', () => {
    expect(titles({ v: 9, parts: [{ id: 'B1', k: 'battery' }, { id: 'D1', k: 'led' }], nets: [['B1.+', 'D1.A'], ['D1.K', 'B1.-']] })[0]).toMatch(/^stop: D1 \(red LED\) has no resistor/);
  });
  it('stops an LED that is the wrong way round', () => {
    expect(titles({ ...ledLoop, nets: [['B1.+', 'R1.1'], ['R1.2', 'D1.K'], ['D1.A', 'B1.-']] })[0]).toMatch(/wrong way round/);
  });
  it('stops a shorted battery', () => {
    expect(titles({ v: 9, parts: [{ id: 'B1', k: 'battery' }], nets: [['B1.+', 'B1.-']] })[0]).toMatch(/^stop: The battery is shorted/);
  });
  it('warns when two LEDs share one resistor', () => {
    expect(titles({ v: 9, parts: [{ id: 'B1', k: 'battery' }, { id: 'R1', k: 'resistor', x: '220' }, { id: 'D1', k: 'led' }, { id: 'D2', k: 'led', c: 'green' }], nets: [['B1.+', 'R1.1'], ['R1.2', 'D1.A', 'D2.A'], ['D1.K', 'D2.K', 'B1.-']] }).join('\n')).toMatch(/share one resistor/);
  });
  it('lets a Raspberry Pi pin drive an LED through a resistor', () => {
    const v = analyse(N({ v: 5, parts: [{ id: 'PI', k: 'board', x: 'Raspberry Pi' }, { id: 'R1', k: 'resistor', x: '330' }, { id: 'D1', k: 'led' }], nets: [['PI.GPIO18', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', 'PI.GND']] }));
    expect(v.level).toBe('go');
    expect(v.nums.find((x) => x[0] === 'D1 red LED')?.[1]).toBe('3.9 mA');
  });
  it('stops a Raspberry Pi pin driving an LED with no resistor', () => {
    expect(titles({ v: 5, parts: [{ id: 'PI', k: 'board', x: 'Raspberry Pi' }, { id: 'D1', k: 'led' }], nets: [['PI.GPIO18', 'D1.A'], ['D1.K', 'PI.GND']] }).join('\n')).toMatch(/stop: D1 \(red LED\) has no resistor/);
  });
  it('stops 5 V on a Raspberry Pi pin', () => {
    expect(titles({ v: 5, parts: [{ id: 'PI', k: 'board', x: 'Raspberry Pi' }, { id: 'B1', k: 'battery', x: '5V' }, { id: 'S1', k: 'button' }], nets: [['B1.+', 'PI.GPIO17'], ['B1.-', 'PI.GND']] }).join('\n')).toMatch(/stop: GPIO17 \(pin 11\) gets more than 3.3 V/);
  });
  it('stops a motor on a pin', () => {
    expect(titles({ v: 5, parts: [{ id: 'U1', k: 'board', x: 'Arduino Uno' }, { id: 'M1', k: 'motor' }], nets: [['U1.D9', 'M1.1'], ['M1.2', 'U1.GND']] }).join('\n')).toMatch(/stop: pin 9 is powering M1/);
  });
  it('accepts a servo on a Pi with grounds joined, and stops one without', () => {
    const ok = analyse(N({ v: 5, parts: [{ id: 'PI', k: 'board', x: 'Raspberry Pi' }, { id: 'M1', k: 'servo', x: 'SG90' }], nets: [['PI.5V', 'M1.V'], ['PI.GND', 'M1.G'], ['PI.GPIO18', 'M1.S']] }));
    expect(ok.findings.filter((x) => x.level === 'stop')).toEqual([]);
    expect(ok.notes.join(' ')).toMatch(/SG90/);
    const bad = titles({ v: 6, parts: [{ id: 'PI', k: 'board', x: 'Raspberry Pi' }, { id: 'M1', k: 'servo' }, { id: 'B1', k: 'battery', x: '6V' }], nets: [['B1.+', 'M1.V'], ['B1.-', 'M1.G'], ['PI.GPIO18', 'M1.S'], ['PI.GND']] });
    expect(bad.join('\n')).toMatch(/servo's ground is not joined/);
  });
  it('wants a base resistor, and a diode across a switched motor', () => {
    const t = titles({ v: 5, parts: [{ id: 'U1', k: 'board', x: 'Arduino' }, { id: 'Q1', k: 'npn', x: '2N2222' }, { id: 'M1', k: 'motor' }, { id: 'B1', k: 'battery', x: '6V' }], nets: [['U1.D3', 'Q1.B'], ['B1.+', 'M1.1'], ['M1.2', 'Q1.C'], ['Q1.E', 'B1.-', 'U1.GND']] }).join('\n');
    expect(t).toMatch(/stop: Q1 \(2N2222 NPN transistor\) needs a base resistor/);
    expect(t).toMatch(/warn: M1 \(DC motor\) has no diode across it/);
  });
  it('warns about an input pin with no pull resistor', () => {
    expect(titles({ v: 5, parts: [{ id: 'U1', k: 'board', x: 'Arduino' }, { id: 'S1', k: 'button' }], nets: [['U1.5V', 'S1.1'], ['S1.2', 'U1.D2']] }).join('\n')).toMatch(/floats while S1/);
  });
  it('stops an electrolytic capacitor that is backwards', () => {
    expect(titles({ v: 9, parts: [{ id: 'B1', k: 'battery' }, { id: 'C1', k: 'ecap', x: '100uF 16V' }], nets: [['B1.+', 'C1.-'], ['C1.+', 'B1.-']] }).join('\n')).toMatch(/C1 \(100uF 16V electrolytic capacitor\) is the wrong way round/);
  });
  it('works out a 555 flasher\'s timing', () => {
    const v = analyse(N({ v: 9, parts: [{ id: 'B1', k: 'battery' }, { id: 'U1', k: 'timer555' }, { id: 'R1', k: 'resistor', x: '1k' }, { id: 'R2', k: 'resistor', x: '10k' }, { id: 'C1', k: 'ecap', x: '10uF' }],
      nets: [['B1.+', 'U1.8', 'U1.4', 'R1.1'], ['R1.2', 'R2.1', 'U1.7'], ['R2.2', 'U1.6', 'U1.2', 'C1.+'], ['C1.-', 'U1.1', 'B1.-']] }));
    expect(v.notes.join(' ')).toMatch(/about 6.9 times a second/);
  });
});

describe('naming parts', () => {
  it('does not say a kind twice', async () => {
    const { valueAndKind } = await import('../src/engine/net');
    expect(valueAndKind('555', '555 timer')).toBe('555 timer');
    expect(valueAndKind('SG90 servo', 'servo')).toBe('SG90 servo');
    expect(valueAndKind('2N2222', 'NPN transistor')).toBe('2N2222 NPN transistor');
    expect(valueAndKind('', 'DC motor')).toBe('DC motor');
  });
  it('lists the other findings under a single stop, not the stop again', () => {
    const v = analyse(N({ v: 5, parts: [{ id: 'U1', k: 'board', x: 'Arduino' }, { id: 'Q1', k: 'npn', x: '2N2222' }, { id: 'M1', k: 'motor' }, { id: 'B1', k: 'battery', x: '6V' }], nets: [['U1.D3', 'Q1.B'], ['B1.+', 'M1.1'], ['M1.2', 'Q1.C'], ['Q1.E', 'B1.-', 'U1.GND']] }));
    expect(v.title).toMatch(/needs a base resistor/);
    expect(v.listed.map((x) => x.title)).toEqual(['M1 (DC motor) has no diode across it']);
  });
});

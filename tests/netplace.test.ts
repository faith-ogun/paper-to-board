import { describe, it, expect } from 'vitest';
import fixtures from './fixtures/cloud-netlists.json';
import { readNetlist } from '../src/ai/netreading';
import { fromNetModel, type Netlist, type ModelNetlist } from '../src/engine/net';
import { placeNet, netPlanSteps, isRail, type Hole, type NetPlan } from '../src/engine/netplace';

/** Rebuilds what the breadboard joins: holes in one five-hole strip, a rail along its length, jumper
    wires end to end, and each part's legs to the holes they sit in. Returns the group of every pin. */
function boardGroups(n: Netlist, plan: NetPlan): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (x: string): string => { if (!parent.has(x)) parent.set(x, x); const p = parent.get(x)!; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  const join = (a: string, b: string): void => { parent.set(find(a), find(b)); };
  const node = (h: Hole): string => (isRail(h.row) ? 'rail:' + h.row : 'strip:' + h.col + (('abcde'.includes(h.row)) ? 'top' : 'bot'));
  for (const it of plan.items) {
    if (it.t === 'part') it.legs.forEach((l) => join(it.id + '.' + l.pin, node(l.hole)));
    if (it.t === 'jump') join(node(it.a), node(it.b));
    if (it.t === 'lead') join(it.id + '.' + it.pin, node(it.hole));
    if (it.t === 'chip') {
      const half = it.pins / 2;
      for (let pin = 1; pin <= it.pins; pin++) {
        const bottom = pin <= half, col = bottom ? it.col + pin - 1 : it.col + (it.pins - pin);
        const p = n.parts.find((x) => x.id === it.id)!;
        const names: Record<number, string> = p.kind === 'opamp' ? { 6: 'OUT', 2: 'IN-', 3: 'IN+', 4: 'V-', 7: 'V+' } : {};
        join(it.id + '.' + (names[pin] ?? String(pin)), 'strip:' + col + (bottom ? 'bot' : 'top'));
      }
    }
  }
  const out = new Map<string, string>();
  for (const ref of n.nets.flat()) out.set(ref, find(ref));
  return out;
}

function expectBuiltRight(n: Netlist): void {
  const plan = placeNet(n), g = boardGroups(n, plan);
  n.nets.forEach((net) => {
    if (net.length < 2) return;
    const groups = new Set(net.map((r) => g.get(r)));
    expect(groups.size, 'net ' + net.join(' ') + ' is split on the board').toBe(1);
  });
  for (let i = 0; i < n.nets.length; i++) for (let j = i + 1; j < n.nets.length; j++) {
    if (n.nets[i].length < 2 || n.nets[j].length < 2) continue;
    expect(g.get(n.nets[i][0]) === g.get(n.nets[j][0]), 'nets ' + i + ' and ' + j + ' are shorted on the board').toBe(false);
  }
  const holes: string[] = [];
  for (const it of plan.items) {
    if (it.t === 'part') it.legs.forEach((l) => holes.push(l.hole.row + l.hole.col));
    if (it.t === 'jump') holes.push(it.a.row + it.a.col, it.b.row + it.b.col);
    if (it.t === 'lead') holes.push(it.hole.row + it.hole.col);
    if (it.t === 'chip') for (let k = 0; k < it.pins / 2; k++) holes.push('e' + (it.col + k), 'f' + (it.col + k));
  }
  const twice = holes.filter((h, i) => holes.indexOf(h) !== i);
  expect(twice, 'holes used twice').toEqual([]);
  expect(plan.maxCol).toBeLessThanOrEqual(plan.cols);
  expect(netPlanSteps(n, plan).length).toBe(plan.items.length + 1);
}

const M = (d: ModelNetlist) => fromNetModel(d);

describe('the breadboard for any circuit joins exactly what the drawing joins', () => {
  for (const k of ['pi-led-servo', 'arduino-motor', '555-flasher'] as const) it(k, () => expectBuiltRight(readNetlist(fixtures[k])));
  it('two LEDs in parallel with their own resistors', () => expectBuiltRight(M({ v: 5, parts: [{ id: 'B1', k: 'battery' }, { id: 'R1', k: 'resistor', x: '150' }, { id: 'R2', k: 'resistor', x: '100' }, { id: 'D1', k: 'led' }, { id: 'D2', k: 'led', c: 'blue' }], nets: [['B1.+', 'R1.1', 'R2.1'], ['R1.2', 'D1.A'], ['R2.2', 'D2.A'], ['D1.K', 'D2.K', 'B1.-']] })));
  it('a voltage divider into an op-amp', () => expectBuiltRight(M({ v: 9, parts: [{ id: 'B1', k: 'battery' }, { id: 'R1', k: 'resistor', x: '10k' }, { id: 'R2', k: 'resistor', x: '10k' }, { id: 'U1', k: 'opamp', x: 'LM358' }, { id: 'R3', k: 'resistor', x: '1k' }, { id: 'D1', k: 'led' }],
    nets: [['B1.+', 'R1.1', 'U1.V+'], ['R1.2', 'R2.1', 'U1.IN+'], ['R2.2', 'B1.-', 'U1.V-', 'D1.K'], ['U1.OUT', 'U1.IN-', 'R3.1'], ['R3.2', 'D1.A']] })));
  it('a regulator feeding a 3.3 V rail', () => expectBuiltRight(M({ v: 9, parts: [{ id: 'B1', k: 'battery' }, { id: 'U1', k: 'regulator', x: 'LD1117 3.3V' }, { id: 'C1', k: 'ecap', x: '10uF' }, { id: 'R1', k: 'resistor', x: '100' }, { id: 'D1', k: 'led', c: 'green' }],
    nets: [['B1.+', 'U1.IN'], ['U1.GND', 'B1.-', 'C1.-', 'D1.K'], ['U1.OUT', 'C1.+', 'R1.1'], ['R1.2', 'D1.A']] })));
  it('a button into an Arduino with a pull-down', () => expectBuiltRight(M({ v: 5, parts: [{ id: 'U1', k: 'board', x: 'Arduino Uno' }, { id: 'S1', k: 'button' }, { id: 'R1', k: 'resistor', x: '10k' }],
    nets: [['U1.5V', 'S1.1'], ['S1.2', 'U1.D2', 'R1.1'], ['R1.2', 'U1.GND']] })));
  it('a potentiometer dimming an LED', () => expectBuiltRight(M({ v: 9, parts: [{ id: 'B1', k: 'battery' }, { id: 'RV1', k: 'pot', x: '10k' }, { id: 'R1', k: 'resistor', x: '330' }, { id: 'D1', k: 'led' }],
    nets: [['B1.+', 'RV1.1'], ['RV1.W', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', 'B1.-']] })));
});

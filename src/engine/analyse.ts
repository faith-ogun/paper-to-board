/* The safety check for any circuit. Plain code: the solver's numbers where it can stand behind them,
   and rules for the mistakes beginners make most often where numbers cannot reach (a missing base
   resistor, 5 V on a 3.3 V pin, a motor on a pin, grounds not joined). Whatever it cannot judge from
   a drawing, it says so. The model never takes part in this. */
import type { Level } from './types';
import { solve, diodeVf, type Solution } from './solve';
import { BOARDS, KINDS, boardPin, netIndex, partOf, pinOf, partName, type Netlist, type NetPart } from './net';
import { TARGET_AMPS, KIT_WATTS, nextE12, fmtOhms, fmtV, num, joinAnd } from './units';
import { chosenNetNote } from './choose';

export interface Finding {
  level: 'stop' | 'warn' | 'go'; title: string; detail: string; parts: string[];
  /** A part drawn the wrong way round: the page offers to turn it round. */
  flip?: string;
  /** The change that puts this right, when plain code can make it safely (see fix.ts). */
  fix?: NetFix;
}

/** One change to a netlist. `series` puts a new resistor between a pin and the wire it is on;
    `add` puts a new part between existing wires (each [its own pin, a pin already in the circuit]);
    `value` changes a resistor; `join` wires two pins together. */
export type NetFix =
  | { do: 'flip'; id: string }
  | { do: 'series'; at: string; ohms: number }
  | { do: 'add'; kind: 'resistor' | 'diode'; value: string; ohms?: number; pins: [string, string][]; across?: string }
  | { do: 'value'; id: string; ohms: number }
  | { do: 'join'; a: string; b: string };

export interface NetVerdict {
  level: Level;
  word: string;
  title: string;
  detail: string;
  findings: Finding[];
  /** The findings to list under the headline: all of them, less the one the headline already gives in full. */
  listed: Finding[];
  nums: [string, string][];
  /** What the check could not judge, in plain sentences. */
  cannot: string[];
  notes: string[];
  solution: Solution;
}

const mA = (a: number): string => num(Math.abs(a) * 1000, Math.abs(a) < 0.01 ? 1 : 0) + ' mA';
const UNMODELLED = new Set(['ldr', 'thermistor', 'buzzer', 'motor', 'speaker', 'npn', 'pnp', 'nmos', 'pmos', 'opamp', 'timer555', 'logic', 'relay', 'servo', 'module', 'other']);

export function analyse(n: Netlist): NetVerdict {
  const s = solve(n);
  const f: Finding[] = [];
  const cannot: string[] = [];
  const notes: string[] = [];
  const byId = new Map(n.parts.map((p) => [p.id, p]));
  const net = (p: NetPart, pin: string): number => netIndex(n, p.id + '.' + pin);
  const netParts = (ni: number): { p: NetPart; pin: string }[] => (ni < 0 ? [] : n.nets[ni].map((r) => ({ p: byId.get(partOf(r))!, pin: pinOf(r) })).filter((x) => x.p));
  const boards = n.parts.filter((p) => p.kind === 'board');
  const bats = n.parts.filter((p) => p.kind === 'battery');
  const add = (level: Finding['level'], title: string, detail: string, ...parts: string[]): void => { f.push({ level, title, detail, parts }); };
  const fixIt = (fix: NetFix): void => { f[f.length - 1].fix = fix; };
  const gndRef = (b: NetPart): string => { const g = boardNets(b, 'gnd'); return g.length ? n.nets[g[0]].find((r) => partOf(r) === b.id) ?? n.nets[g[0]][0] : b.id + '.GND'; };
  /** The one resistor wired in series with a two-legged part: it shares a wire with nothing else. */
  const seriesR = (p: NetPart): NetPart | undefined => {
    for (const pin of KINDS[p.kind].pins ?? []) {
      const k = net(p, pin);
      if (k < 0 || n.nets[k].length !== 2) continue;
      const other = byId.get(partOf(n.nets[k].find((r) => partOf(r) !== p.id) ?? ''));
      if (other && other.kind === 'resistor' && (other.ohms ?? 0) > 0) return other;
    }
    return undefined;
  };
  const resize = (d: NetPart, I: number): void => {
    const r = seriesR(d);
    if (!r) return;
    const want = nextE12(Math.max(10, Math.abs(I) * r.ohms! / TARGET_AMPS));
    if (want !== r.ohms) fixIt({ do: 'value', id: r.id, ohms: want });
  };
  const boardPinOf = (b: NetPart, pin: string) => boardPin(b.board ?? 'other', pin);
  const boardNets = (b: NetPart, role: string): number[] => n.nets.flatMap((x, i) => (x.some((r) => partOf(r) === b.id && boardPinOf(b, pinOf(r)).role === role) ? [i] : []));

  if (!n.parts.length) {
    return { level: 'wait', word: 'WAITING', title: 'Nothing read yet', detail: 'Draw or photograph a circuit and the check runs on what is read.', findings: [], listed: [], nums: [], cannot: [], notes: [], solution: s };
  }

  /* Power */
  const regs = n.parts.filter((p) => p.kind === 'regulator');
  if (!bats.length && !boards.length && !regs.length) add('warn', 'No power source is drawn', 'Add a battery or a supply so the check can work out the currents.');

  /* Shorts: a source's two sides on one wire, directly or through a switch. */
  const unionBySwitch = (a: number, b: number): boolean => {
    const seen = new Set<number>([a]), queue = [a];
    while (queue.length) {
      const k = queue.pop()!;
      if (k === b) return true;
      for (const p of n.parts) {
        if (p.kind !== 'button' && p.kind !== 'switch') continue;
        const x = net(p, '1'), y = net(p, '2');
        for (const [u, v] of [[x, y], [y, x]]) if (u === k && v >= 0 && !seen.has(v)) { seen.add(v); queue.push(v); }
      }
    }
    return false;
  };
  for (const b of bats) {
    const a = net(b, '+'), m = net(b, '-');
    if (a >= 0 && a === m) add('stop', 'The battery is shorted', 'A wire joins its + and − directly. It pushes as much current as it can, and the wires and battery get hot.', b.id);
    else if (a >= 0 && m >= 0 && unionBySwitch(a, m)) add('stop', 'Closing the switch would short the battery', 'With nothing to resist it, the battery pushes as much current as it can through the switch.', b.id);
  }
  for (const b of boards) {
    const g = boardNets(b, 'gnd');
    for (const role of ['5v', '3v3']) for (const k of boardNets(b, role)) if (g.includes(k)) add('stop', 'The ' + BOARDS[b.board ?? 'other'].name + '\'s ' + (role === '5v' ? '5V' : '3V3') + ' pin is wired to GND', 'That is a short across its power supply. It can shut the board down or damage it.', b.id);
  }

  /* Legs that go nowhere. */
  for (const p of n.parts) {
    const pins = KINDS[p.kind].pins;
    if (!pins) continue;
    const loose = pins.filter((pin) => { const k = net(p, pin); return k < 0 || n.nets[k].length < 2; });
    if (!loose.length) continue;
    if (p.kind === 'opamp' && loose.every((x) => x === 'V+' || x === 'V-')) { notes.push('The op-amp\'s power pins are not drawn. Most diagrams leave them out, but on the board V+ and V− must be connected.'); continue; }
    if (p.kind === 'timer555') {
      if (loose.includes('1') || loose.includes('8')) add('stop', 'The 555 has no power', 'Pin 8 goes to + and pin 1 to −. Without both, the chip does nothing.', p.id);
      if (loose.includes('4')) { add('warn', 'The 555\'s pin 4 (reset) is not connected', 'Tie pin 4 to + or the chip may not run.', p.id); if (!loose.includes('8')) fixIt({ do: 'join', a: p.id + '.4', b: p.id + '.8' }); }
      if (loose.includes('5')) notes.push('The 555\'s pin 5 is not connected. That is usual; some designs add a 10 nF capacitor from pin 5 to − for steadier timing.');
      continue;
    }
    if (p.kind === 'pot' && loose.length === 1) continue;
    if (p.kind === 'servo') continue;
    if (['npn', 'pnp', 'nmos', 'pmos'].includes(p.kind)) {
      const out = loose.filter((x) => x !== 'B' && x !== 'G');
      if (out.length) add('warn', partName(p) + ': pin ' + out.join(', ') + ' goes nowhere', 'A transistor needs all three legs wired: the ' + (p.kind === 'npn' || p.kind === 'pnp' ? 'collector to the load and the emitter to ' + (p.kind === 'npn' ? '−' : '+') : 'drain to the load and the source to ' + (p.kind === 'nmos' ? '−' : '+')) + '.', p.id);
      continue;
    }
    const what = pins.length === 2 ? 'one leg' : 'pin ' + loose.join(', ');
    add('warn', partName(p) + ': ' + (loose.length === pins.length ? 'not connected' : what + ' goes nowhere'), 'Every leg must be wired into the circuit, or no current flows through it.', p.id);
  }

  /* LEDs */
  const leds = n.parts.filter((p) => p.kind === 'led');
  for (const d of leds) {
    const a = net(d, 'A'), k = net(d, 'K');
    if (a < 0 || k < 0) continue;
    if (!s.known.has(d.id)) continue;
    const I = s.amps.get(d.id) ?? 0, vf = diodeVf(d);
    if (s.on.has(d.id)) {
      if (I > 0.03) {
        const direct = s.fixed.has(a) && s.fixed.has(k);
        const pick = nextE12(Math.max(10, (s.volts[a] - s.volts[k] - vf) / TARGET_AMPS));
        add('stop', direct ? partName(d) + ' has no resistor' : 'Too much current through ' + partName(d) + ': ' + mA(I),
          direct ? 'It sits straight across the supply. An LED cannot limit its own current, so it takes far more than the 20 mA it is made for and burns out. Put a resistor in series, about ' + fmtOhms(pick) + '.'
            : 'LEDs are made for about 20 mA. At ' + mA(I) + ' it overheats and fails. A bigger resistor in series with it fixes this.', d.id);
        if (direct) fixIt({ do: 'series', at: d.id + '.A', ohms: pick }); else resize(d, I);
      } else if (I > 0.0205) { add('warn', partName(d) + ' runs a little over 20 mA (' + mA(I) + ')', 'It will work, but runs hot and will not last as long. A slightly bigger resistor fixes it.', d.id); resize(d, I); }
      else if (I < 0.001) { add('warn', partName(d) + ' will be very dim (' + mA(I) + ')', 'Under 1 mA an LED barely glows. A smaller resistor gives normal brightness.', d.id); resize(d, I); }
    } else if (s.volts[k] - s.volts[a] > 0.5) {
      add('stop', partName(d) + ' is the wrong way round', 'An LED only lets current through one way, so it will not light. Its long leg (the flat side of the triangle) should face the + side.', d.id);
      f[f.length - 1].flip = d.id; fixIt({ do: 'flip', id: d.id });
    } else if (s.fixed.size > 1) {
      add('warn', partName(d) + ' will not light', 'There is not enough voltage across it: it needs about ' + fmtV(vf) + '.', d.id);
    }
  }
  /* A plain diode pointing against the current. Across a coil (a flyback diode) that is its job,
     and the coil still draws current; but if nothing at all can flow, it blocks the circuit. */
  const drawn = [...s.sourceAmps.values()].reduce((t, x) => t + Math.abs(x), 0);
  for (const d of n.parts.filter((p) => p.kind === 'diode')) {
    const a = net(d, 'A'), k = net(d, 'K');
    if (a < 0 || k < 0 || s.on.has(d.id) || s.uncertain.has(a) || s.uncertain.has(k)) continue;
    if (s.volts[k] - s.volts[a] > 0.5 && drawn < 1e-4) {
      add('stop', partName(d) + ' is the wrong way round', 'A diode only lets current through one way, and this one points against it, so no current flows and nothing in the circuit works. Its triangle should point away from the + side. If you meant an LED, draw its two small arrows, or write LED beside it.', d.id);
      f[f.length - 1].flip = d.id; fixIt({ do: 'flip', id: d.id });
    }
  }
  /* Two LEDs side by side sharing one resistor: the brighter one takes the current. */
  for (let i = 0; i < leds.length; i++) for (let j = i + 1; j < leds.length; j++) {
    const x = leds[i], y = leds[j];
    if (net(x, 'A') >= 0 && net(x, 'A') === net(y, 'A') && net(x, 'K') === net(y, 'K')) add('warn', partName(x) + ' and ' + partName(y) + ' share one resistor', 'LEDs side by side rarely share current evenly; one can take most of it. Give each LED its own resistor.', x.id, y.id);
  }

  /* Resistors */
  for (const r of n.parts.filter((p) => p.kind === 'resistor')) {
    if (!((r.ohms ?? 0) > 0)) { add('warn', partName(r) + ' has no value written', 'Write its value beside it (for example 390 or 4k7), or tap it above and type it, so the check can work out the currents.', r.id); continue; }
    if (r.chosen) notes.push(chosenNetNote(n, r));
    const P = s.watts.get(r.id) ?? 0;
    if (s.known.has(r.id) && P > KIT_WATTS) add('stop', partName(r) + ' would get hot', 'It would turn ' + num(P) + ' W into heat, more than the 0.25 W a kit resistor can take.', r.id);
  }

  /* Capacitors */
  for (const c of n.parts.filter((p) => p.kind === 'ecap' || p.kind === 'capacitor')) {
    const a = net(c, c.kind === 'ecap' ? '+' : '1'), b = net(c, c.kind === 'ecap' ? '-' : '2');
    if (a < 0 || b < 0) continue;
    const certain = !s.uncertain.has(a) && !s.uncertain.has(b);
    const across = s.volts[a] - s.volts[b];
    if (c.kind === 'ecap' && certain && across < -0.5) {
      add('stop', partName(c) + ' is the wrong way round', 'An electrolytic capacitor must have its + leg on the higher voltage. Backwards, it can swell or burst. The stripe on its side marks the − leg.', c.id);
      f[f.length - 1].flip = c.id; fixIt({ do: 'flip', id: c.id });
    }
    const peak = certain ? Math.abs(across) : Math.max(n.volts, ...bats.map((b2) => b2.volts ?? 0));
    if (c.volts && peak > c.volts) add('stop', partName(c) + ' is rated below the voltage it sees', 'It is rated ' + fmtV(c.volts) + ' and sees about ' + fmtV(peak) + '. Use one rated at least ' + fmtV(Math.ceil(peak * 1.5)) + '.', c.id);
  }

  /* Boards: pin voltages, pin currents, what a pin may drive. */
  for (const b of boards) {
    const info = BOARDS[b.board ?? 'other'];
    const gndNets = boardNets(b, 'gnd');
    n.nets.forEach((wire, ni) => {
      for (const r of wire) {
        if (partOf(r) !== b.id) continue;
        const bp = boardPinOf(b, pinOf(r));
        if (bp.role !== 'gpio') continue;
        const label = bp.name + (bp.phys ? ' (pin ' + bp.phys + ')' : '');
        const others = netParts(ni).filter((x) => x.p.id !== b.id);
        // 5 V on a 3.3 V pin.
        if (!info.tolerant5v) {
          const five = others.find((x) => (x.p.kind === 'battery' && x.pin === '+' && (x.p.volts ?? n.volts) > 3.6) || (x.p.kind === 'board' && ['5v', 'vin'].includes(boardPinOf(x.p, x.pin).role)) || (x.p.kind === 'regulator' && x.pin === 'OUT' && (x.p.volts ?? 5) > 3.6))
            ?? (s.fixed.has(ni) && s.volts[ni] - (gndNets.length ? s.volts[gndNets[0]] : 0) > 3.6 && !s.outputs.includes(r) ? { p: b, pin: '' } : undefined);
          if (five) add('stop', label + ' gets more than 3.3 V', 'The ' + info.name + '\'s pins work at 3.3 V and are not made for 5 V. Higher voltage on a pin can damage the board for good. Use a voltage divider or a level shifter.', b.id);
        }
        // What an output pin drives.
        const heavy = others.find((x) => ['motor', 'relay', 'speaker'].includes(x.p.kind) || (x.p.kind === 'servo' && x.pin === 'V'));
        if (heavy) add('stop', label + ' is powering ' + partName(heavy.p), 'A board pin gives a few milliamps; ' + (heavy.p.kind === 'servo' ? 'a servo\'s power wire' : 'a ' + KINDS[heavy.p.kind].name) + ' needs far more. Drive it through a transistor or a driver board, from its own supply.', b.id, heavy.p.id);
        // Inputs with a button and no pull resistor float.
        const btn = others.find((x) => x.p.kind === 'button' || x.p.kind === 'switch');
        if (btn && !others.some((x) => x.p.kind === 'resistor' || x.p.kind === 'pot')) {
          add('warn', label + ' floats while ' + partName(btn.p) + ' is up', 'An input pin that is connected to nothing reads random values. Add a 10 kΩ resistor from the pin to GND (or to ' + (info.logic === 5 ? '5V' : '3V3') + '), or turn on the board\'s internal pull-up in your code.', b.id, btn.p.id);
          if (!gndNets.includes(ni)) fixIt({ do: 'add', kind: 'resistor', value: '10 kΩ', ohms: 10000, pins: [['1', r], ['2', gndRef(b)]] });
        }
        // Current drawn from an output pin.
        const I = s.sourceAmps.get(r);
        if (s.outputs.includes(r) && I !== undefined && Math.abs(I) > info.pinMaxA) {
          const hard = Math.abs(I) > info.pinMaxA * 2 || b.board !== 'arduino';
          add(hard ? 'stop' : 'warn', label + ' would supply ' + mA(I), 'A ' + info.name + ' pin should give no more than about ' + mA(info.pinMaxA) + '. Raise the resistor, or switch the load with a transistor.', b.id);
        }
      }
    });
    // Grounds: a battery and a board on one circuit must share −/GND.
    for (const bat of bats) {
      const m = net(bat, '-');
      const sharesSomething = n.nets.some((w) => w.some((r) => partOf(r) === b.id)) && m >= 0;
      if (sharesSomething && gndNets.length && !gndNets.includes(m)) { add('warn', 'The battery\'s − and the ' + info.name + '\'s GND are not joined', 'With two supplies, the grounds must be wired together, or signals between them have nothing to measure against.', bat.id, b.id); fixIt({ do: 'join', a: bat.id + '.-', b: gndRef(b) }); }
    }
    if (!gndNets.length && n.nets.some((w) => w.some((r) => partOf(r) === b.id))) { add('warn', 'The ' + info.name + '\'s GND is not connected', 'Every circuit a board drives needs a wire back to one of its GND pins.', b.id); if (bats.length === 1) fixIt({ do: 'join', a: b.id + '.GND', b: bats[0].id + '.-' }); }
  }

  /* Servos */
  for (const sv of n.parts.filter((p) => p.kind === 'servo')) {
    const v = net(sv, 'V'), g = net(sv, 'G'), sig = net(sv, 'S');
    if (v < 0 || g < 0) add('stop', partName(sv) + ' has no power', 'A servo needs its red wire on 4.8 to 6 V and its brown or black wire on ground.', sv.id);
    else {
      const onPins = netParts(v).filter((x) => x.p.kind === 'board').map((x) => boardPinOf(x.p, x.pin).role);
      if (onPins.includes('3v3')) add('warn', partName(sv) + ' is powered from 3.3 V', 'Most servos want 4.8 to 6 V. On 3.3 V it may twitch or not move at all.', sv.id);
      else if (onPins.includes('5v')) notes.push('The servo takes its power from the board\'s 5V pin. A small servo such as an SG90 usually manages; a bigger one can pull the board\'s supply down as it moves, and needs its own 5 V supply with the grounds joined.');
    }
    if (sig >= 0 && g >= 0) {
      const driver = netParts(sig).find((x) => x.p.kind === 'board');
      if (driver && !boardNets(driver.p, 'gnd').includes(g)) { add('stop', 'The servo\'s ground is not joined to the ' + BOARDS[driver.p.board ?? 'other'].name + '\'s GND', 'The signal wire needs a shared ground to mean anything. Wire the servo\'s brown or black wire to a GND pin as well as to its supply\'s −.', sv.id, driver.p.id); fixIt({ do: 'join', a: sv.id + '.G', b: gndRef(driver.p) }); }
    }
  }

  /* Transistors */
  for (const q of n.parts.filter((p) => ['npn', 'pnp', 'nmos', 'pmos'].includes(p.kind))) {
    const bipolar = q.kind === 'npn' || q.kind === 'pnp';
    const ctl = net(q, bipolar ? 'B' : 'G');
    if (ctl < 0) { add('stop', partName(q) + ': the ' + (bipolar ? 'base' : 'gate') + ' is not connected', 'Without a signal on its ' + (bipolar ? 'base' : 'gate') + ' the transistor never switches.', q.id); continue; }
    const here = netParts(ctl).filter((x) => x.p.id !== q.id);
    const hasR = here.some((x) => x.p.kind === 'resistor' || x.p.kind === 'pot');
    if (bipolar && !hasR && s.fixed.has(ctl)) { add('stop', partName(q) + ' needs a base resistor', 'The base is wired straight to a supply or a pin. It would draw as much current as it can and burn out the transistor or the pin. Put about 1 kΩ between the pin and the base.', q.id); fixIt({ do: 'series', at: q.id + '.B', ohms: 1000 }); }
    if (!bipolar && !hasR) { add('warn', partName(q) + ': no pull-down on the gate', 'A MOSFET gate that floats can switch on by itself while the board starts up. Add a 10 kΩ resistor from the gate to the source.', q.id); fixIt({ do: 'add', kind: 'resistor', value: '10 kΩ', ohms: 10000, pins: [['1', q.id + '.G'], ['2', q.id + '.S']] }); }
    // A motor or relay switched by a transistor needs a diode across it.
    const loadNet = net(q, bipolar ? 'C' : 'D');
    for (const ld of netParts(loadNet).filter((x) => x.p.kind === 'motor' || x.p.kind === 'relay')) {
      const ends = (KINDS[ld.p.kind].pins ?? n.nets.flat().filter((r) => partOf(r) === ld.p.id).map(pinOf)).map((pin) => net(ld.p, pin)).filter((k) => k >= 0);
      const guarded = n.parts.some((d) => d.kind === 'diode' && ends.includes(net(d, 'A')) && ends.includes(net(d, 'K')));
      if (!guarded) {
        add('warn', partName(ld.p) + ' has no diode across it', 'When the transistor switches it off, the coil kicks back a voltage spike that can kill the transistor. Put a diode such as a 1N4007 across it, its stripe towards +.', ld.p.id, q.id);
        // The end on the transistor is the − end when the transistor sits below the load (NPN, N-channel), the + end above it.
        const pins = (KINDS[ld.p.kind].pins ?? n.nets.flat().filter((r) => partOf(r) === ld.p.id).map(pinOf)).filter((pin) => net(ld.p, pin) >= 0);
        const atQ = pins.find((pin) => net(ld.p, pin) === loadNet), far = pins.find((pin) => net(ld.p, pin) !== loadNet);
        if (atQ && far) {
          const low = q.kind === 'npn' || q.kind === 'nmos';
          const [aPin, kPin] = low ? [atQ, far] : [far, atQ];
          fixIt({ do: 'add', kind: 'diode', value: '1N4007', pins: [['A', ld.p.id + '.' + aPin], ['K', ld.p.id + '.' + kPin]], across: ld.p.id });
        }
      }
    }
  }

  /* Regulators */
  for (const r of regs) {
    const i = net(r, 'IN');
    if (i >= 0 && s.fixed.has(i) && r.volts) {
      const g = net(r, 'GND'), vin = s.volts[i] - (g >= 0 ? s.volts[g] : 0);
      if (/78\d\d/.test(r.value) && vin < r.volts + 2) add('warn', partName(r) + ' needs more input voltage', 'A ' + r.value + ' needs about ' + fmtV(r.volts + 2) + ' in to give a steady ' + fmtV(r.volts) + ' out. It gets ' + fmtV(vin) + '.', r.id);
    }
  }

  /* 555 astable: the timing from R1, R2 and C when the usual pattern is drawn. */
  for (const u of n.parts.filter((p) => p.kind === 'timer555')) {
    const p8 = net(u, '8'), p7 = net(u, '7'), p6 = net(u, '6'), p2 = net(u, '2'), p1 = net(u, '1');
    if (p6 < 0 || p6 !== p2 || p7 < 0) continue;
    const between = (x: number, y: number): NetPart | undefined => n.parts.find((p) => p.kind === 'resistor' && (p.ohms ?? 0) > 0 && ((net(p, '1') === x && net(p, '2') === y) || (net(p, '1') === y && net(p, '2') === x)));
    const ra = between(p8, p7), rb = between(p7, p6);
    const c = n.parts.find((p) => (p.kind === 'capacitor' || p.kind === 'ecap') && (p.farads ?? 0) > 0 && [net(p, '1'), net(p, '+'), net(p, '2'), net(p, '-')].includes(p6) && [net(p, '1'), net(p, '+'), net(p, '2'), net(p, '-')].includes(p1));
    if (ra && rb && c) {
      const fHz = 1.44 / ((ra.ohms! + 2 * rb.ohms!) * c.farads!);
      notes.push('The 555 is wired as a flasher (astable). With ' + fmtOhms(ra.ohms!) + ', ' + fmtOhms(rb.ohms!) + ' and ' + c.value + ' it runs at about ' + (fHz >= 1 ? num(fHz, 1) + ' times a second' : 'once every ' + num(1 / fHz, 1) + ' seconds') + ': 1.44 ÷ ((R1 + 2 × R2) × C).');
    }
  }

  /* What the check could not judge. */
  const skipped = n.parts.filter((p) => UNMODELLED.has(p.kind));
  if (skipped.length) {
    const kinds = [...new Set(skipped.map((p) => KINDS[p.kind].name))];
    cannot.push('I check how the ' + joinAnd(kinds) + (skipped.length > 1 ? ' are' : ' is') + ' wired, but I do not work out the currents through ' + (skipped.length > 1 ? 'them' : 'it') + ' from a drawing.');
  }
  if (n.parts.some((p) => p.kind === 'opamp')) cannot.push('An op-amp\'s gain and output depend on its datasheet and feedback; I do not calculate them.');
  if (n.parts.some((p) => p.kind === 'logic' || p.kind === 'module' || p.kind === 'other')) cannot.push('Chips and modules are checked for power and pin voltages only, not for what they do.');
  if (boards.length) cannot.push('I cannot see your code. Output pins are checked as if switched on (high); inputs as wired.');
  if (n.unclear.length) notes.push('The reader was unsure about: ' + n.unclear.join('; ') + '. Check those parts against your drawing.');

  /* Numbers the solver can stand behind. */
  const nums: [string, string][] = [];
  for (const p of n.parts) {
    if (!s.known.has(p.id)) continue;
    const I = s.amps.get(p.id);
    if (I === undefined) continue;
    if (p.kind === 'resistor' && (p.ohms ?? 0) > 0) nums.push([p.id + ' ' + fmtOhms(p.ohms!), mA(I) + (Math.abs(I) > 0.0005 ? ' · ' + num(s.watts.get(p.id) ?? 0, 3) + ' W' : '')]);
    else if (p.kind === 'led') nums.push([p.id + ' ' + (p.colour ?? 'red') + ' LED', s.on.has(p.id) ? mA(I) : 'off']);
  }
  for (const [label, I] of s.sourceAmps) {
    const isBat = byId.get(label)?.kind === 'battery';
    if (isBat || s.outputs.includes(label)) {
      const b = byId.get(partOf(label));
      const bp = b && b.kind === 'board' ? boardPin(b.board ?? 'other', pinOf(label)) : null;
      nums.push([isBat ? 'From ' + label : 'From ' + (bp ? bp.name + (bp.phys ? ' (pin ' + bp.phys + ')' : '') : label), mA(I)]);
    }
  }

  /* The verdict: the worst finding decides. */
  const stops = f.filter((x) => x.level === 'stop'), warns = f.filter((x) => x.level === 'warn');
  let level: Level, word: string, title: string, detail: string;
  if (stops.length) { level = 'stop'; word = 'STOP'; title = stops[0].title; detail = stops.length > 1 ? stops.length + ' problems to fix before you build. The first is above; all are listed below.' : stops[0].detail; }
  else if (warns.length) { level = 'warn'; word = 'CHECK'; title = warns.length > 1 ? warns.length + ' things to check before you build' : warns[0].title; detail = warns.length > 1 ? 'None of them is dangerous on its own, but each can stop the circuit working.' : warns[0].detail; }
  else { level = 'go'; word = 'GO'; title = 'Nothing wrong that I can check'; detail = nums.length ? 'The currents below are within what each part can take.' : 'The wiring follows the rules I know for these parts.'; }
  const listed = stops.length === 1 ? f.filter((x) => x !== stops[0]) : stops.length > 1 || warns.length > 1 ? f : [];
  return { level, word, title, detail, findings: f, listed, nums, cannot, notes, solution: s };
}

/* The safety check. Plain arithmetic with Ohm's law. The model never takes part in this. */
import type { Circuit, LedPart, ResistorPart, Verdict } from './types';
import { VF, TARGET_AMPS, KIT_WATTS, nextE12, fmtOhms, fmtV, num } from './units';
import { chosenLoopNote } from './choose';

export function check(c: Circuit): Verdict {
  const v = verdict(c), note = chosenLoopNote(c);
  return note ? { ...v, notes: [note, ...v.notes] } : v;
}

function verdict(c: Circuit): Verdict {
  const V = c.volts, ch = c.chain;
  const leds = ch.filter((p): p is LedPart => p.kind === 'led');
  const res = ch.filter((p): p is ResistorPart => p.kind === 'resistor');
  const btn = ch.some((p) => p.kind === 'button');
  const base: Verdict = { level: 'go', title: '', detail: '', maths: [], nums: [], fix: null, notes: [] };

  if (!ch.length) return { ...base, level: 'wait', word: 'WAITING', title: 'Add the parts from your drawing', detail: 'Add them in the order the current meets them, starting from the + side of the battery.' };
  if (!(V > 0)) return { ...base, level: 'stop', title: 'No supply voltage', detail: 'Tap the battery above and type its voltage so the check can run.' };
  const unread = res.find((p) => !(p.ohms > 0));
  // No value written, and nothing fixes the right size (no LED in the loop, or two blank resistors):
  // ask for it. Never guess a number, and never stop for it.
  if (unread) return { ...base, level: 'wait', word: 'WAITING', title: 'Write the resistor\'s value', detail: 'No value is written beside the resistor, so the check cannot work out the current. Write it beside the zigzag (for example 390 or 4k7), or tap the resistor above and type it.' };
  if (!leds.length && !res.length) return { ...base, level: 'stop', title: 'Pressing the button would short the battery', detail: 'With nothing to resist it, the battery pushes as much current as it can. The wires and the battery get hot, and a 9 V battery can burn your fingers.' };

  const rev = leds.find((p) => !p.forward);
  if (rev) {
    const i = ch.indexOf(rev);
    return {
      ...base, level: 'stop', title: 'The ' + rev.colour + ' LED is the wrong way round',
      detail: 'An LED only lets current through one way, so nothing will light. ' + (V > 5 ? fmtV(V) + ' backwards is also more than the 5 V most LEDs can take in reverse. ' : '') + 'Its triangle should point away from the + side.',
      fix: { label: 'Turn it round', apply: (c2) => { const p = c2.chain[i]; if (p.kind === 'led') p.forward = true; } },
    };
  }

  const vf = leds.reduce((s, p) => s + (VF[p.colour] ?? 2.0), 0);
  const R = res.reduce((s, p) => s + p.ohms, 0);

  if (!leds.length) {
    const I = V / R, hot = res.find((p) => I * I * p.ohms > KIT_WATTS);
    const nums: [string, string][] = [['Supply', fmtV(V)], ['Resistance', fmtOhms(R)], ['Current', num(I * 1000, 1) + ' mA']];
    if (hot) return { ...base, level: 'stop', title: 'The ' + fmtOhms(hot.ohms) + ' resistor would get hot', detail: 'It would turn ' + num(I * I * hot.ohms) + ' W into heat, more than the 0.25 W a kit resistor can take.', nums, maths: [fmtV(V) + ' ÷ ' + fmtOhms(R) + ' = ' + num(I * 1000, 1) + ' mA'] };
    return { ...base, title: 'Safe, but nothing lights up', detail: 'There is no LED in this loop, so nothing will glow. About ' + num(I * 1000, 1) + ' mA flows.', nums };
  }

  if (V <= vf + 0.2) return { ...base, level: 'warn', title: 'Not enough voltage to light ' + (leds.length > 1 ? 'these LEDs' : 'the LED'), detail: (leds.length > 1 ? 'Together the LEDs need' : 'The LED needs') + ' about ' + fmtV(vf) + ' before it lights. The supply gives ' + fmtV(V) + '.', nums: [['Supply', fmtV(V)], ['LEDs need', fmtV(vf)]] };

  if (R === 0) {
    const need = (V - vf) / TARGET_AMPS, pick = nextE12(need), at = ch.findIndex((p) => p.kind === 'led');
    return {
      ...base, level: 'stop', title: 'No resistor: the LED will burn out',
      detail: 'An LED cannot limit its own current. Straight across ' + fmtV(V) + ' it takes far more than the 20 mA it is made for, and burns out, often at once.',
      maths: ['(' + fmtV(V) + ' − ' + fmtV(vf) + ') ÷ 20 mA = ' + Math.round(need) + ' Ω', 'next standard value up: ' + fmtOhms(pick)],
      fix: { label: 'Add a ' + fmtOhms(pick) + ' resistor', apply: (c2) => { c2.chain.splice(Math.max(0, at), 0, { kind: 'resistor', ohms: pick }); } },
    };
  }

  const I = (V - vf) / R, mA = I * 1000;
  const nums: [string, string][] = [['Supply', fmtV(V)], [leds.length > 1 ? 'LEDs use' : 'LED uses', fmtV(vf)], ['Resistance', fmtOhms(R)], ['Current', num(mA, 1) + ' mA']];
  const maths = ['(' + fmtV(V) + ' − ' + fmtV(vf) + ') ÷ ' + fmtOhms(R) + ' = ' + num(mA, 1) + ' mA'];
  const need = (V - vf) / TARGET_AMPS, pick = nextE12(need);
  const swap = res.length === 1 ? { label: 'Change it to ' + fmtOhms(pick), apply: (c2: Circuit) => { const p = c2.chain.find((q) => q.kind === 'resistor'); if (p && p.kind === 'resistor') p.ohms = pick; } } : null;
  const hot = res.find((p) => I * I * p.ohms > KIT_WATTS);
  const notes = btn ? ['The LED lights only while the button is pressed.'] : [];

  if (mA > 30) return { ...base, level: 'stop', title: 'Too much current: ' + num(mA, 0) + ' mA', detail: 'LEDs are made for about 20 mA. At ' + num(mA, 0) + ' mA it overheats and fails.', nums, maths: maths.concat(['for 20 mA: (' + fmtV(V) + ' − ' + fmtV(vf) + ') ÷ 20 mA = ' + Math.round(need) + ' Ω, so ' + fmtOhms(pick)]), fix: swap, notes };
  if (hot) return { ...base, level: 'stop', title: 'The ' + fmtOhms(hot.ohms) + ' resistor would get hot', detail: 'It would turn ' + num(I * I * hot.ohms) + ' W into heat, more than the 0.25 W a kit resistor can take.', nums, maths, notes };
  if (mA > 20.5) return { ...base, level: 'warn', title: 'A little over 20 mA', detail: 'It will work, but the LED runs hot and will not last as long. A slightly bigger resistor fixes it.', nums, maths, fix: swap, notes };
  if (mA < 1) return { ...base, level: 'warn', title: 'Very dim', detail: 'Under 1 mA the LED will barely glow. Around ' + fmtOhms(pick) + ' gives normal brightness.', nums, maths, fix: swap, notes };

  const P = I * I * R;
  return {
    ...base, level: 'go', title: 'Safe to build',
    detail: 'About ' + num(mA, 0) + ' mA flows, ' + (mA < 5 ? 'so the LED will be lit but dimmer than usual.' : 'a normal brightness for an LED.') + ' The resistor turns ' + num(P) + ' W into heat, well under the 0.25 W a kit resistor can take.',
    nums, maths, notes,
  };
}

/* Words: the build steps, the spoken form, the parts list and the plain explanation. */
import type { Circuit, PlanItem, Verdict } from './types';
import { VF, fmtOhms, fmtV, bandWords, cap, joinAnd, num } from './units';

const H = (h: string): string => '<span class="hole">' + h + '</span>';

export function stepHTML(it: PlanItem, c: Circuit): string {
  const leds = c.chain.filter((p) => p.kind === 'led').length, btn = c.chain.some((p) => p.kind === 'button');
  switch (it.t) {
    case 'wire':
      return it.pol === '+'
        ? 'Take a <b>red</b> jumper wire. Put one end in the <b>+ rail</b> (the row beside the red line) above column ' + it.col + ', and the other end in hole ' + H('a' + it.col) + '.'
        : 'Take a <b>black</b> jumper wire. Put one end in hole ' + H('a' + it.col) + ' and the other in the <b>− rail</b> (the row beside the blue line) above column ' + it.col + '.';
    case 'resistor':
      return 'Put the <b>' + fmtOhms(it.p.ohms) + ' resistor</b> (bands: ' + bandWords(it.p.ohms) + ') in holes ' + H(it.row + it.c1) + ' and ' + H(it.row + it.c2) + '. A resistor works either way round.';
    case 'led': {
      const a = it.p.forward ? it.c1 : it.c2;
      return 'Put the <b>' + it.p.colour + ' LED</b> in holes ' + H(it.row + it.c1) + ' and ' + H(it.row + it.c2) + ', with its <b>long leg in ' + (it.row + a) + "</b>. The long leg is the + side, so it faces the battery's +.";
    }
    case 'button':
      return 'Put the <b>push button</b> in holes ' + H(it.row + it.c1) + ' and ' + H(it.row + it.c2) + '. This is a two-leg button. Four-leg kit buttons sit across the centre gap, which this version does not lay out yet.';
    case 'battery':
      return 'Last, connect the ' + fmtV(c.volts) + ' battery: <b>red lead to the + rail</b>, <b>black lead to the − rail</b>. ' + (btn ? 'Press the button and the LED lights. ' : leds ? (leds > 1 ? 'The LEDs should light. ' : 'The LED should light. ') : '') + 'If anything gets warm, unclip the battery.';
  }
}

export const plain = (html: string): string => html.replace(/<[^>]+>/g, '');

/** The same step, worded for a screen reader or speech synthesis. */
export function speakable(t: string): string {
  return plain(t)
    .replace(/(\d+(?:\.\d+)?) kΩ/g, '$1 kilo-ohm').replace(/Ω/g, ' ohm').replace(/(\d) V\b/g, '$1 volt')
    .replace(/\b([a-j])(\d{1,2})\b/g, '$1 $2').replace(/\+/g, ' plus ').replace(/−/g, ' minus ').replace(/mA/g, ' milliamps');
}

export const describe = (c: Circuit): string =>
  fmtV(c.volts) + ' battery, then ' + joinAnd(c.chain.map((p) => (p.kind === 'resistor' ? fmtOhms(p.ohms) + ' resistor' : p.kind === 'led' ? p.colour + ' LED' + (p.forward ? '' : ' (backwards)') : 'push button'))) + ', back to the battery';

/** What the circuit does, in plain English, written by code from the numbers. */
export function explainText(c: Circuit, v: Verdict): string {
  if (v.level === 'stop' || v.level === 'wait') return 'Once the safety check passes, this explains what the circuit does and why each part is there.';
  const leds = c.chain.filter((p) => p.kind === 'led'), res = c.chain.filter((p) => p.kind === 'resistor'), btn = c.chain.some((p) => p.kind === 'button');
  const parts = c.chain.map((p) => (p.kind === 'resistor' ? 'the ' + fmtOhms(p.ohms) + ' resistor' : p.kind === 'led' ? 'the ' + p.colour + ' LED' : 'the button'));
  let t = 'Current leaves the + side of the ' + fmtV(c.volts) + ' battery, flows through ' + joinAnd(parts) + ' one after another, and returns to the − side. Everything is in one line, a series circuit, so the same current flows through every part. ';
  if (leds.length && res.length) {
    const I = (c.volts - leds.reduce((s, p) => s + (p.kind === 'led' ? VF[p.colour] : 0), 0)) / res.reduce((s, p) => s + (p.kind === 'resistor' ? p.ohms : 0), 0);
    t += 'The resistor holds that current to about ' + num(I * 1000, 0) + ' mA. An LED cannot limit its own current, which is why the resistor is there.';
  }
  if (btn) t += ' The button opens and closes the loop, so the light is on only while it is pressed.';
  return t;
}

/** The shopping list: one line per distinct part, plus wires, battery and board. */
export function partsList(c: Circuit): string[] {
  const m = new Map<string, { name: string; n: number }>();
  c.chain.forEach((p) => {
    const key = p.kind === 'resistor' ? 'r' + p.ohms : p.kind === 'led' ? 'l' + p.colour : 'b';
    const name = p.kind === 'resistor' ? fmtOhms(p.ohms) + ' resistor (' + bandWords(p.ohms) + ')' : p.kind === 'led' ? cap(p.colour) + ' LED' : 'Push button (two legs)';
    m.set(key, { name, n: (m.get(key)?.n ?? 0) + 1 });
  });
  return [...m.values()].map((x) => (x.n > 1 ? x.n + ' × ' : '') + x.name)
    .concat(['Jumper wires: 1 red, 1 black', c.volts === 9 ? '9 V battery with a snap clip' : fmtV(c.volts) + ' supply', 'Breadboard (half size is enough)']);
}

/* Can Gemini Nano in Chrome tell a backwards LED? A local test page (served by the dev server, never
   built or deployed) that reads drawings with every LED forwards and with one LED backwards, under
   several ways of asking, and counts how often the direction comes back right.

   Open http://localhost:5191/tools/nano-test/direction.html in Chrome with the on-device model,
   then press Run. It talks to Chrome's Prompt API directly, which is what Firebase AI Logic's
   PREFER_ON_DEVICE uses on the device. */
import { EXAMPLES, drawingSVG, svgToPngBlob, type Example } from '../../src/ui/drawings';
import { READ_PROMPT, READ_JSON_SCHEMA, parseReading, fromModel } from '../../src/ai/reading';
import type { Circuit, LedPart } from '../../src/engine/types';

type Ask = { id: string; label: string; prompt: string; schema: object; second?: boolean };

const F_OLD = 'An LED also has c: its colour if written, and f: true if its triangle points the way you are travelling, false if it points back. ';
const F_WALK = 'An LED also has c: its colour if written, and f, its direction. To find f, walk along the wire from the battery\'s + side. When you reach the LED, look at what you meet first: if you meet the flat side of the triangle first and the bar at its point last, f is true; if you meet the bar first, the LED is backwards and f is false. ';
const F_DIR = 'An LED also has c: its colour if written, d: the way the point of its triangle faces on the page ("left", "right", "up" or "down"), and f, its direction. To find f, walk along the wire from the battery\'s + side. When you reach the LED, look at what you meet first: if you meet the flat side of the triangle first and the bar at its point last, f is true; if you meet the bar first, the LED is backwards and f is false. ';

const withF = (f: string): string => { if (!READ_PROMPT.includes(F_OLD)) throw new Error('READ_PROMPT changed: update F_OLD'); return READ_PROMPT.replace(F_OLD, f); };
const schemaWithD = (): object => {
  const s = JSON.parse(JSON.stringify(READ_JSON_SCHEMA));
  const props = s.properties.p.items.properties;
  s.properties.p.items.properties = { k: props.k, x: props.x, c: props.c, d: { type: 'string', enum: ['left', 'right', 'up', 'down'] }, f: props.f };
  return s;
};

const ASKS: Ask[] = [
  { id: 'A', label: 'Now: "the way you are travelling"', prompt: READ_PROMPT, schema: READ_JSON_SCHEMA },
  { id: 'B', label: 'Walk from +: which do you meet first, the flat side or the bar', prompt: withF(F_WALK), schema: READ_JSON_SCHEMA },
  { id: 'C', label: 'B, plus the way the triangle points on the page, said first', prompt: withF(F_DIR), schema: schemaWithD() },
  { id: 'D', label: 'Now, then a second question about each LED only', prompt: READ_PROMPT, schema: READ_JSON_SCHEMA, second: true },
];

const SECOND = (i: number, n: number): string =>
  'This is a hand-drawn circuit with one loop. Walk along the wire from the battery\'s + side (the longer plate, or the side marked +). ' +
  (n > 1 ? 'Look at LED number ' + (i + 1) + ' of ' + n + ' that you reach. ' : 'Look at the LED (a triangle with a bar and two small arrows). ') +
  'Which do you meet first as you walk: the flat side of its triangle, or the bar at the triangle\'s point? Answer with JSON only: {"first":"flat"} or {"first":"bar"}.';
const SECOND_SCHEMA = { type: 'object', properties: { first: { type: 'string', enum: ['flat', 'bar'] } }, required: ['first'] };

/** The drawings: each example forwards, and with its first LED backwards; the biro sketch with three
    different hands (seeds). */
function cases(): { name: string; ex: Example }[] {
  const base: Example[] = [...EXAMPLES, { ...EXAMPLES[0], id: 'biro2', seed: 11 }, { ...EXAMPLES[0], id: 'biro3', seed: 19 }];
  const out: { name: string; ex: Example }[] = [];
  for (const b of base) {
    out.push({ name: b.id + ', forwards', ex: b });
    let flipped = false;
    const chain = b.chain.map((p) => (p.kind === 'led' && !flipped ? ((flipped = true), { ...p, forward: false }) : p));
    out.push({ name: b.id + ', LED backwards', ex: { ...b, chain } });
  }
  return out;
}

const leds = (c: Circuit): boolean[] => c.chain.filter((p): p is LedPart => p.kind === 'led').map((p) => p.forward);

async function session(): Promise<any> {
  const LM = (window as any).LanguageModel;
  if (!LM) throw new Error('No Prompt API in this browser: open this page in Chrome with the on-device model.');
  return LM.create({ expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }], expectedOutputs: [{ type: 'text', languages: ['en'] }] });
}

async function ask(base: any, text: string, image: Blob, schema: object): Promise<string> {
  const s = await base.clone();
  try { return await s.prompt([{ role: 'user', content: [{ type: 'text', value: text }, { type: 'image', value: image }] }], { responseConstraint: schema }); }
  finally { s.destroy?.(); }
}

async function run(): Promise<void> {
  const btn = document.getElementById('run') as HTMLButtonElement, out = document.getElementById('out')!;
  btn.disabled = true;
  const base = await session();
  const list = cases();
  const imgs = await Promise.all(list.map((c) => svgToPngBlob(drawingSVG(c.ex))));
  const tally: Record<string, { right: number; leds: number; whole: number; ms: number[] }> = {};
  const rows: string[] = [];
  for (const a of ASKS) {
    tally[a.id] = { right: 0, leds: 0, whole: 0, ms: [] };
    for (let i = 0; i < list.length; i++) {
      const want = leds(list[i].ex);
      const t0 = performance.now();
      let got: boolean[] = [], note = '';
      try {
        const r = fromModel(parseReading(await ask(base, a.prompt, imgs[i], a.schema)));
        got = leds(r.circuit);
        if (a.second && got.length) {
          for (let j = 0; j < got.length; j++) {
            const ans = JSON.parse(await ask(base, SECOND(j, got.length), imgs[i], SECOND_SCHEMA));
            got[j] = ans.first === 'flat';
          }
        }
        note = r.circuit.chain.map((p) => (p.kind === 'led' ? (p.forward ? 'LED>' : 'LED<') : p.kind === 'resistor' ? 'R' : 'B')).join(' ');
      } catch (e) { note = 'error: ' + (e as Error).message; }
      const ms = performance.now() - t0;
      const ok = want.map((w, k) => got[k] === w);
      tally[a.id].leds += want.length; tally[a.id].right += ok.filter(Boolean).length;
      if (ok.every(Boolean) && got.length === want.length) tally[a.id].whole++;
      tally[a.id].ms.push(ms);
      rows.push('<tr><td>' + a.id + '</td><td>' + list[i].name + '</td><td>' + want.map((w) => (w ? '>' : '<')).join(' ') + '</td><td>' + got.map((w) => (w ? '>' : '<')).join(' ') + '</td><td class="' + (ok.every(Boolean) && got.length === want.length ? 'y">yes' : 'n">no') + '</td><td>' + (ms / 1000).toFixed(1) + ' s</td><td>' + note + '</td></tr>');
      render();
    }
  }
  btn.disabled = false;

  function render(): void {
    const med = (xs: number[]): string => (xs.length ? (xs.slice().sort((p, q) => p - q)[Math.floor(xs.length / 2)] / 1000).toFixed(1) + ' s' : '');
    out.innerHTML = '<h2>Summary</h2><table><tr><th>Way of asking</th><th>LED directions right</th><th>Drawings fully right</th><th>Median time</th></tr>' +
      ASKS.filter((a) => tally[a.id]).map((a) => '<tr><td><b>' + a.id + '</b> ' + a.label + '</td><td>' + tally[a.id].right + ' of ' + tally[a.id].leds + '</td><td>' + tally[a.id].whole + ' of ' + tally[a.id].ms.length + '</td><td>' + med(tally[a.id].ms) + '</td></tr>').join('') +
      '</table><h2>Every read</h2><table><tr><th></th><th>Drawing</th><th>Drawn</th><th>Read</th><th>Right?</th><th>Time</th><th>Parts read</th></tr>' + rows.join('') + '</table>';
  }
}

document.getElementById('run')!.addEventListener('click', () => { run().catch((e) => { document.getElementById('out')!.textContent = String(e); }); });

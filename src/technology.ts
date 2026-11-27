/* The Technology page: how the work is split, which models answer, and the on-device test on the
   four example drawings. Its own entry, so the main page carries none of it. */
import './styles.css';
import { $, esc } from './ui/dom';
import { num } from './engine/units';
import { describe } from './engine/steps';
import { EXAMPLES, drawingSVG, svgToPngBlob } from './ui/drawings';
import { sameCircuit } from './ai/reading';
import { readDrawing } from './ai/reader';
import { configReady, modelName } from './remoteconfig';
import { deviceStatus, warmDevice } from './ai/device';
import { friendly } from './ai/errors';
import { paintEngine } from './ui/engine';
import { appCheckMode } from './firebase';

async function testAll(): Promise<void> {
  const b = $<HTMLButtonElement>('#testAll'), out = $('#testOut');
  b.disabled = true; b.textContent = 'Reading';
  const rows: [string, boolean, number, string, string][] = []; let ok = 0;
  for (const ex of EXAMPLES) {
    try {
      const r = await readDrawing(await svgToPngBlob(drawingSVG(ex)), 'auto'), m = sameCircuit(r.circuit, ex);
      if (m) ok++;
      rows.push([ex.title, m, r.ms, m ? 'as drawn' : describe(r.circuit), r.source === 'on_device' ? 'this computer' : 'cloud']);
    } catch (e) { rows.push([ex.title, false, 0, 'error: ' + friendly(e), '']); }
    out.innerHTML = '<table><thead><tr><th>Drawing</th><th>Right?</th><th>Time</th><th>Where</th><th>What it read</th></tr></thead><tbody>' + rows.map((r) => '<tr><td>' + esc(r[0]) + '</td><td class="' + (r[1] ? 'ok-y">Yes' : 'ok-n">No') + '</td><td class="n">' + num(r[2] / 1000, 1) + ' s</td><td>' + esc(r[4]) + '</td><td>' + esc(r[3]) + '</td></tr>').join('') + '</tbody></table>';
  }
  out.insertAdjacentHTML('afterbegin', '<p><b>' + ok + ' of ' + EXAMPLES.length + ' read correctly.</b></p>');
  b.disabled = false; b.textContent = 'Read all four examples again';
}

/** The iPhone clip plays by itself, unless the visitor has asked for less motion: then it waits
    with its controls showing. */
function calmClip(): void {
  const clip = document.querySelector<HTMLVideoElement>('.iphone-clip video');
  if (!clip || !matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  clip.autoplay = false; clip.pause(); clip.controls = true;
}

async function main(): Promise<void> {
  calmClip();
  // The model names on the page are the ones the app will call: Remote Config's, or the defaults.
  const names = (): void => document.querySelectorAll<HTMLElement>('[data-model]').forEach((el) => { el.textContent = modelName(el.dataset.model === 'read' ? 'read' : 'fallback'); });
  names(); void configReady.then(names);
  $('#appCheck').textContent = appCheckMode === 'debug' ? 'App Check: debug token.' : appCheckMode === 'recaptcha' ? 'App Check: reCAPTCHA Enterprise.' : 'App Check: no provider on this origin.';
  const d = await deviceStatus();
  paintEngine(d);
  if (d === 'available') {
    $('#testNote').hidden = true;
    $('#testBox').hidden = false;
    $('#testAll').onclick = () => void testAll();
    void warmDevice().catch(() => undefined);
  }
}
void main();

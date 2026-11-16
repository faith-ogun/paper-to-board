/* Paper to Board: the page. State, rendering, and the flows that join the engine to the model. */
import './styles.css';
import type { Circuit, Part, Plan, Verdict } from './engine/types';
import { num, fmtV, fmtOhms, shortOhms, bands, parseOhms, LED_COLOURS, LED_HEX, BAND_HEX, cap, clone } from './engine/units';
import { check } from './engine/check';
import { place } from './engine/place';
import { stepHTML, speakable, describe, explainText, partsList } from './engine/steps';
import { encode, decode } from './engine/share';
import { EXAMPLES, drawingSVG, svgToPngBlob, type Example } from './ui/drawings';
import { boardSVG } from './ui/board';
import { $, q, esc, toast, reducedMotion } from './ui/dom';
import { say, canSpeak, stopSpeaking } from './ui/speech';
import { fileToJpeg } from './ui/image';
import { deviceStatus, inFrame, warmDevice, type DeviceStatus } from './ai/device';
import { sameCircuit } from './ai/reading';
import { readDrawing, prepareDeviceModel, type ReadResult } from './ai/reader';
import { explain, LANG_NAME } from './ai/explainer';
import { appCheckMode } from './firebase';
import { SketchView, type Tool } from './ui/sketch';
import { LiveLoop, emptyTally, count, type Tally } from './live';

/* An origin trial token for the Prompt API, if the deployed origin needs one. It has to be in the page
   before anything looks for window.LanguageModel. */
const otToken = import.meta.env.VITE_ORIGIN_TRIAL_TOKEN;
if (otToken) { const m = document.createElement('meta'); m.httpEquiv = 'origin-trial'; m.content = otToken; document.head.appendChild(m); }

/* ───────── state ───────── */
interface SourceInfo { kind: 'example' | 'device' | 'cloud' | 'link' | 'typed' | 'blank'; ms?: number; model?: string; match?: boolean; edited?: boolean; live?: boolean }
type Mode = 'draw' | 'photo';
interface State {
  c: Circuit; src: SourceInfo; step: number; sel: number; showAll: boolean; speak: boolean;
  ex: Example | null; plan: Plan; verdict: Verdict; photo: Blob | null; device: DeviceStatus; deviceText: boolean;
  mode: Mode; tally: Tally;
}
const EMPTY = (): Circuit => ({ volts: 9, chain: [] });
const state: State = {
  c: EMPTY(), src: { kind: 'blank' }, step: 0, sel: -1, showAll: false, speak: false,
  ex: null, plan: place(EMPTY()), verdict: check(EMPTY()), photo: null, device: 'no-api', deviceText: false,
  mode: 'draw', tally: emptyTally(),
};

const msgOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** Model errors, with the one line Faith needs when it is a setup problem rather than the model. */
function friendly(e: unknown): string {
  const m = msgOf(e);
  if (/app ?check|\b40[13]\b|PERMISSION_DENIED|unauthenticated/i.test(m)) return m + ' App Check refused this browser. On localhost, register the debug token printed in the console under App Check in the Firebase console.';
  if (/not been used|SERVICE_DISABLED|API_NOT_ENABLED|not enabled|does not have required permission|serviceusage/i.test(m)) return m + ' Finish the Firebase AI Logic setup in the Firebase console: the AI Logic service agent needs its role on the project.';
  if (/quota|\b429\b|RESOURCE_EXHAUSTED/i.test(m)) return m + ' The free quota is used up for the moment; try again in a minute.';
  return m;
}

/* ───────── the on-device model: is it there? ───────── */
function renderEngine(progress?: number): void {
  const dot = $('#engineDot'), txt = $('#engineText');
  const set = (cls: string, t: string): void => { dot.className = 'dot ' + cls; txt.textContent = t; };
  switch (state.device) {
    case 'available': set('dev', 'On-device model ready: drawings stay on this computer'); break;
    case 'downloading': set('wait', progress != null ? 'Downloading the on-device model: ' + Math.round(progress * 100) + '%' : 'On-device model downloading: the cloud reads until it is done'); break;
    case 'downloadable': set('wait', 'On-device model not downloaded: the cloud reads for now'); break;
    case 'unavailable': set('cloud', state.deviceText ? 'This Chrome\'s on-device model cannot read pictures: the cloud reads drawings' : 'This computer cannot run the on-device model: the cloud reads drawings'); break;
    default: set('cloud', inFrame() ? 'On-device model blocked in this embedded view: the cloud reads drawings' : 'No on-device model in this browser: the cloud reads drawings');
  }
}
function afterEngine(): void {
  const d = state.device;
  $('#dropNote').textContent = d === 'available' ? 'JPEG or PNG. It is read on this computer and never uploaded.'
    : d === 'downloadable' || d === 'downloading' ? 'JPEG or PNG. Until the on-device model is downloaded, Gemini in the cloud reads it through Firebase.'
    : 'JPEG or PNG. This browser has no on-device model, so Gemini in the cloud reads it through Firebase.';
  $('#testBox').hidden = d !== 'available';
  const box = $('#deviceBox');
  box.hidden = d !== 'downloadable';
  if (d === 'downloadable') {
    box.innerHTML = '<p><b>Chrome can read drawings on this computer</b> once its model is downloaded (about 4 GB, once). That is what makes live reading as you draw possible. Until then, drawings go to Gemini in the cloud when you ask.</p><button class="btn primary small" id="dlBtn" type="button">Download the on-device model</button>';
    $('#dlBtn').addEventListener('click', () => void downloadDeviceModel());
  }
  renderLiveIdle(); renderTally();
}
async function downloadDeviceModel(): Promise<void> {
  const b = q<HTMLButtonElement>('#dlBtn');
  if (b) { b.disabled = true; b.textContent = 'Downloading'; }
  state.device = 'downloading'; renderEngine(0);
  try { await prepareDeviceModel((f) => renderEngine(f)); } catch (e) { toast('The download did not finish: ' + msgOf(e)); }
  await detectEngine();
}
async function detectEngine(): Promise<void> {
  state.device = await deviceStatus();
  state.deviceText = state.device === 'unavailable' && (await deviceStatus({ expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] })) === 'available';
  renderEngine(); afterEngine();
  if (state.device !== 'available') return;
  // Load the model now, while the person is still choosing a photo, so the first read is not slow.
  $('#engineDot').className = 'dot wait'; $('#engineText').textContent = 'Loading the on-device model into memory';
  const t0 = performance.now();
  try {
    await warmDevice();
    if (import.meta.env.DEV) console.debug('[device] warm in', Math.round(performance.now() - t0), 'ms');
  } catch (e) { console.warn('[device] warm-up did not finish', e); }
  renderEngine();
  // The model is here and warm: anything already on the paper can be read now, and every pause after.
  live.setEnabled(liveAuto());
  if (!sketch.model.blank && liveAuto()) live.rerun(sketch.model.version);
}

/* ───────── rendering ───────── */
function setCircuit(c: Circuit, src: SourceInfo, keepStep = false): void {
  state.c = c; state.src = src; state.sel = -1;
  if (!keepStep) state.step = 0;
  $('#work').hidden = false; $('#more').hidden = false;
  render();
}
function edited(c: Circuit): void { setCircuit(c, { ...state.src, edited: true }, true); }

function render(): void {
  const c = state.c, v = check(c);
  state.verdict = v; state.plan = place(c);
  if (state.step >= state.plan.items.length) state.step = state.plan.items.length - 1;
  renderSource(); renderChain(); renderEditor(); renderVerdict(v); renderBoard(); renderSteps(); renderParts(); renderExplain(v);
}
/** Everything except the chain and its editor, so a text field being typed in keeps focus. */
function renderAround(i: number): void {
  const c = state.c, v = check(c);
  state.verdict = v; state.plan = place(c);
  renderSource(); renderVerdict(v); renderBoard(); renderSteps(); renderParts(); renderExplain(v);
  const chip = q('#chain button[data-i="' + i + '"]');
  if (chip) { chip.outerHTML = chipHTML(c.chain[i], i); wireChain(); }
}

function renderSource(): void {
  const s = state.src, el = $('#readSrc');
  const matchNote = s.match === true ? ' · same as the drawing' : s.match === false ? ' · differs from the drawing' : '';
  let h = '';
  switch (s.kind) {
    case 'blank': h = '<span class="dot"></span>Nothing read yet'; break;
    case 'example': h = '<span class="dot"></span>Prepared reading'; break;
    case 'device': h = '<span class="dot dev"></span>' + (s.live ? 'Your sketch, read on this computer in ' : 'Read on this computer in ') + num((s.ms ?? 0) / 1000, 1) + ' s' + matchNote; break;
    case 'cloud': h = '<span class="dot cloud"></span>' + (s.live ? 'Your sketch, read by Gemini in the cloud (' : 'Read by Gemini in the cloud (') + esc(s.model ?? '') + ') in ' + num((s.ms ?? 0) / 1000, 1) + ' s' + matchNote; break;
    case 'link': h = '<span class="dot"></span>From a shared link: nothing was uploaded'; break;
    case 'typed': h = '<span class="dot code"></span>Typed in by hand'; break;
  }
  if (s.edited) h += ' · edited by you';
  if (s.kind === 'example') h += ' <button class="btn small" id="readReal" type="button">Read it with the model</button>';
  el.innerHTML = h;
  q('#readReal')?.addEventListener('click', () => void readExampleForReal(state.ex));
}

function chipHTML(p: Part, i: number): string {
  const sel = i === state.sel ? ' sel' : '';
  if (p.kind === 'resistor') {
    const b = bands(p.ohms);
    return '<button class="chip' + sel + '" data-i="' + i + '" type="button" aria-label="Resistor ' + esc(fmtOhms(p.ohms)) + ', tap to edit"><span class="mini-res" aria-hidden="true">' + (b ? b.map((x) => '<i style="background:' + BAND_HEX[x] + '"></i>').join('') : '') + '</span>' + esc(fmtOhms(p.ohms)) + '</button>';
  }
  if (p.kind === 'led') return '<button class="chip' + sel + (p.forward ? '' : ' bad') + '" data-i="' + i + '" type="button" aria-label="' + p.colour + ' LED, ' + (p.forward ? 'pointing forward' : 'backwards') + ', tap to edit"><span class="mini-led" style="background:' + LED_HEX[p.colour] + '" aria-hidden="true"></span>' + cap(p.colour) + ' LED <span class="dir">' + (p.forward ? '▶ forward' : '◀ backwards') + '</span></button>';
  return '<button class="chip' + sel + '" data-i="' + i + '" type="button" aria-label="Push button, tap to edit">Push button</button>';
}
function wireChain(): void {
  $('#chain').querySelectorAll<HTMLButtonElement>('button[data-i]').forEach((b) => {
    b.onclick = () => { const i = Number(b.dataset.i); state.sel = state.sel === i ? -1 : i; renderChain(); renderEditor(); };
  });
}
function renderChain(): void {
  const c = state.c, ar = '<span class="arrow" aria-hidden="true">→</span>';
  let h = '<button class="chip term' + (state.sel === -2 ? ' sel' : '') + '" data-i="-2" type="button" aria-label="Battery ' + esc(fmtV(c.volts)) + ', tap to edit">+ ' + esc(fmtV(c.volts)) + '</button>';
  c.chain.forEach((p, i) => { h += ar + chipHTML(p, i); });
  h += ar + '<span class="chip term end">− back</span>';
  $('#chain').innerHTML = h;
  wireChain();
}

function renderEditor(): void {
  const ed = $('#editor'), c = state.c, i = state.sel;
  if (i === -1) { ed.hidden = true; ed.innerHTML = ''; return; }
  ed.hidden = false;
  if (i === -2) {
    ed.innerHTML = '<label>Battery voltage<input id="edV" type="number" min="1" max="24" step="0.5" value="' + c.volts + '"></label><button class="btn small" id="edDone" type="button">Done</button>';
    $<HTMLInputElement>('#edV').oninput = (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      if (v > 0 && v <= 24) { const c2 = clone(state.c); c2.volts = v; state.c = c2; state.src = { ...state.src, edited: true }; renderAround(-2); const chip = q('#chain button[data-i="-2"]'); if (chip) chip.textContent = '+ ' + fmtV(v); }
    };
  } else {
    const p = c.chain[i];
    let h = '';
    if (p.kind === 'resistor') h += '<label>Value (for example 390 or 4k7)<input id="edR" value="' + esc(p.ohms > 0 ? shortOhms(p.ohms) : '') + '"></label><span class="ok" id="edROk">' + esc(fmtOhms(p.ohms)) + '</span>';
    if (p.kind === 'led') h += '<label>Colour<select id="edC">' + LED_COLOURS.map((x) => '<option' + (x === p.colour ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label><button class="btn small" id="edFlip" type="button">Turn it round</button>';
    h += '<button class="btn small" id="edDel" type="button">Remove</button><button class="btn small" id="edDone" type="button">Done</button>';
    ed.innerHTML = h;
    const upd = (fn: (p: Part) => void): void => { const c2 = clone(state.c); fn(c2.chain[i]); state.c = c2; state.src = { ...state.src, edited: true }; const keep = state.sel; render(); state.sel = keep; renderChain(); };
    const edR = q<HTMLInputElement>('#edR');
    if (edR) edR.oninput = () => {
      const v = parseOhms(edR.value);
      $('#edROk').textContent = v > 0 ? fmtOhms(v) : 'not a value yet';
      if (v > 0) { const c2 = clone(state.c); const r = c2.chain[i]; if (r.kind === 'resistor') r.ohms = v; state.c = c2; state.src = { ...state.src, edited: true }; renderAround(i); }
    };
    const edC = q<HTMLSelectElement>('#edC');
    if (edC) edC.onchange = () => upd((x) => { if (x.kind === 'led') x.colour = edC.value as typeof x.colour; });
    q('#edFlip')?.addEventListener('click', () => upd((x) => { if (x.kind === 'led') x.forward = !x.forward; }));
    $('#edDel').onclick = () => { const c2 = clone(state.c); c2.chain.splice(i, 1); state.sel = -1; edited(c2); };
  }
  $('#edDone').onclick = () => { state.sel = -1; renderChain(); renderEditor(); };
}

function renderVerdict(v: Verdict): void {
  if (v.level === 'wait' && state.mode === 'draw') v = { ...v, title: 'Waiting for your drawing', detail: 'Draw the battery (two plates, the longer one is +), then the parts along the loop: a zigzag for a resistor, a triangle with a bar for an LED. Write values beside them. The check runs after every pause.' };
  const el = $('#verdict'), word = v.word ?? { go: 'GO', stop: 'STOP', warn: 'CHECK', wait: 'WAITING' }[v.level];
  el.className = 'verdict ' + v.level;
  let h = '<h2 class="sec"><span class="num">3</span>Safety check</h2><div class="v-top"><span class="v-word">' + word + '</span><span class="v-title">' + esc(v.title) + '</span></div>';
  if (v.detail) h += '<p class="v-detail">' + esc(v.detail) + '</p>';
  v.notes.forEach((n) => { h += '<p class="v-detail">' + esc(n) + '</p>'; });
  if (v.nums.length) h += '<div class="nums">' + v.nums.map((n) => '<div><b>' + esc(n[1]) + '</b><span>' + esc(n[0]) + '</span></div>').join('') + '</div>';
  if (v.maths.length) h += '<div class="maths">' + v.maths.map((m) => '<span>' + esc(m) + '</span>').join('') + '</div>';
  if (v.fix) h += '<div class="v-fix"><button class="btn primary" id="fixBtn" type="button">' + esc(v.fix.label) + '</button></div>';
  if (v.level !== 'wait') h += '<p class="v-who"><span class="dot code"></span>Checked with Ohm\'s law by plain code. The AI only reads the drawing; it never decides whether a circuit is safe.</p>';
  el.innerHTML = h;
  const fix = v.fix;
  if (fix) $('#fixBtn').onclick = () => { const c2 = clone(state.c); fix.apply(c2); edited(c2); toast('Fixed. The check ran again.'); };
}

function renderBoard(): void {
  const v = state.verdict, locked = v.level === 'stop' || v.level === 'wait';
  const r = boardSVG(state.plan, state.c, state.step, state.showAll, locked);
  const svg = $('#board');
  svg.setAttribute('viewBox', r.viewBox); svg.innerHTML = r.inner; svg.setAttribute('aria-label', r.label);
  $('#lock').hidden = !locked;
  if (locked) $('#lock b').textContent = v.level === 'wait' ? (state.mode === 'draw' ? 'Draw the circuit first' : 'Add the parts first') : 'Fix the drawing first';
}

function renderSteps(): void {
  const plan = state.plan, c = state.c, v = state.verdict, locked = v.level === 'stop' || v.level === 'wait', n = plan.items.length;
  $('#stepCount').textContent = locked ? 'Not yet' : 'Step ' + (state.step + 1) + ' of ' + n;
  $('#stepText').innerHTML = locked ? (v.level === 'wait' ? (state.mode === 'draw' ? 'Draw the circuit on the paper. The steps appear here as the model reads it.' : 'Add the parts from your drawing above, and the steps appear here.') : 'The safety check found a problem with the drawing. Fix it above and the steps appear here.') : stepHTML(plan.items[state.step], c);
  $<HTMLButtonElement>('#prev').disabled = locked || state.step === 0;
  $<HTMLButtonElement>('#next').disabled = locked || state.step >= n - 1;
  $('#next').textContent = state.step >= n - 2 && !locked ? 'Last step' : 'Next step';
  $('#stepList').innerHTML = locked ? '' : plan.items.map((it, i) => '<li class="' + (i === state.step ? 'cur' : i < state.step ? 'done' : '') + '"><button type="button" data-s="' + i + '"><span class="n">' + String(i + 1).padStart(2, '0') + '</span><span>' + stepHTML(it, c) + '</span></button></li>').join('');
  $('#stepList').querySelectorAll<HTMLButtonElement>('button').forEach((b) => { b.onclick = () => go(Number(b.dataset.s)); });
  if (state.speak && !locked) say(speakable(stepHTML(plan.items[state.step], c)));
}
function go(i: number): void { const n = state.plan.items.length; state.step = Math.max(0, Math.min(n - 1, i)); renderBoard(); renderSteps(); }

function renderParts(): void {
  const rows = partsList(state.c), ul = $('#parts');
  ul.innerHTML = rows.map((r, i) => '<li><label><input type="checkbox" data-p="' + i + '"> <span>' + esc(r) + '</span></label></li>').join('');
  const sum = (): void => { const all = ul.querySelectorAll<HTMLInputElement>('input'), got = [...all].filter((x) => x.checked).length; $('#partsSum').textContent = got === all.length ? 'You have everything. Start at step 1.' : 'Tick what you have: ' + got + ' of ' + all.length + '.'; };
  ul.querySelectorAll<HTMLInputElement>('input').forEach((x) => { x.onchange = sum; });
  sum();
}
function renderExplain(v: Verdict): void {
  $('#explain').textContent = explainText(state.c, v);
  $('#explainOut').textContent = ''; $('#explainSrc').textContent = '';
  $<HTMLButtonElement>('#explainBtn').disabled = v.level === 'stop' || v.level === 'wait';
}

/* ───────── the flows ───────── */
function showSheet(html: string): void { const s = $('#sheet'); s.hidden = false; s.innerHTML = html; }
function scanning(on: boolean): void {
  const s = $('#sheet'); let el = s.querySelector('.scan');
  if (on && !el) { el = document.createElement('div'); el.className = 'scan'; s.appendChild(el); }
  if (!on && el) el.remove();
}
function handoff(html: string): void {
  const h = $('#handoff'); h.hidden = !html; h.innerHTML = html;
  h.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => {
    b.onclick = () => { if (b.dataset.act === 'cloud' && state.photo) void readWith(state.photo, 'cloud'); };
  });
}
const sourceOf = (r: ReadResult): SourceInfo => ({ kind: r.source === 'on_device' ? 'device' : 'cloud', ms: r.ms, model: r.model });
const CLOUD_BTN = '<button class="btn primary small" type="button" data-act="cloud">Read it in the cloud</button> <span class="small">This sends the photo to Gemini through Firebase.</span>';

function pickExample(ex: Example): void {
  state.ex = ex; state.photo = null;
  document.querySelectorAll('.ex').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.id === ex.id));
  showSheet(drawingSVG(ex)); handoff('');
  setCircuit({ volts: ex.volts, chain: clone(ex.chain) }, { kind: 'example' });
  $('#work').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
}

async function readExampleForReal(ex: Example | null): Promise<void> {
  if (!ex) return;
  const btn = q<HTMLButtonElement>('#readReal');
  if (btn) { btn.disabled = true; btn.textContent = 'Reading'; }
  scanning(true); handoff('');
  try {
    const blob = await svgToPngBlob(drawingSVG(ex));
    state.photo = blob;
    const r = await readDrawing(blob, 'auto');
    const match = sameCircuit(r.circuit, ex);
    setCircuit(r.circuit, { ...sourceOf(r), match });
    if (!match) handoff('<p><b>The reading differs from the drawing.</b> The drawing says: ' + esc(describe(ex)) + '. The model read: ' + esc(describe(r.circuit)) + '. Tap a part to correct it.</p>' + (r.source === 'on_device' ? '<p>' + CLOUD_BTN + '</p>' : ''));
  } catch (e) {
    handoff('<p><b>The model stopped:</b> ' + esc(friendly(e)) + '</p>'); renderSource();
  } finally { scanning(false); }
}

async function onFile(file: File | undefined): Promise<void> {
  if (!file || !/^image\//.test(file.type)) { toast('That is not a picture. Use a JPEG or PNG.'); return; }
  state.ex = null; document.querySelectorAll('.ex').forEach((b) => b.classList.remove('on'));
  showSheet('<img alt="Your circuit drawing" src="' + URL.createObjectURL(file) + '">');
  $('#work').hidden = false;
  let blob: Blob;
  try { blob = await fileToJpeg(file, 1024); } catch {
    setCircuit(EMPTY(), { kind: 'typed' });
    handoff('<p><b>This picture could not be opened.</b> If it came from an iPhone as HEIC, export it as JPEG first. You can also type the parts in with the buttons above.</p>');
    return;
  }
  state.photo = blob;
  await readWith(blob, 'auto');
}

/** One hybrid read. 'auto' lets Firebase pick the device first; 'cloud' is the person's choice. */
async function readWith(blob: Blob, where: 'auto' | 'cloud'): Promise<void> {
  handoff(''); scanning(true);
  try {
    const r = await readDrawing(blob, where);
    setCircuit(r.circuit, sourceOf(r));
    const beyond = r.branches || r.unsure || !r.circuit.chain.length;
    if (r.source === 'on_device' && beyond) {
      handoff('<p><b>This one is beyond the on-device model.</b> ' + (r.branches ? 'It saw the wire split, parts side by side, or parts other than resistors, LEDs and buttons. ' : '') + (r.unsure ? 'It was not sure of its reading. ' : '') + (!r.circuit.chain.length ? 'It found no parts. ' : '') + 'Below is its best reading; tap a part to correct it, or ask the bigger model.</p><p>' + CLOUD_BTN + '</p>');
    } else if (r.source === 'in_cloud' && r.branches) {
      handoff('<p><b>The cloud model saw more than one loop</b>, or parts this version does not lay out yet. It is listed below as one loop; tap a part to correct it. Branches are the next thing being built.</p>');
    } else if (r.source === 'in_cloud' && !r.circuit.chain.length) {
      handoff('<p><b>No parts were found in this picture.</b> Try a sharper photo, or type the parts in with the buttons above.</p>');
    }
  } catch (e) {
    setCircuit(EMPTY(), { kind: 'typed' });
    if (where === 'auto' && state.device === 'available') handoff('<p><b>The on-device model stopped:</b> ' + esc(friendly(e)) + '</p><p>' + CLOUD_BTN + '</p>');
    else handoff('<p><b>The drawing could not be read:</b> ' + esc(friendly(e)) + ' You can type the parts in with the buttons above.</p>');
  } finally { scanning(false); }
}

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

async function explainIt(): Promise<void> {
  const lang = $<HTMLSelectElement>('#lang').value, out = $('#explainOut'), b = $<HTMLButtonElement>('#explainBtn'), src = $('#explainSrc'), v = state.verdict;
  out.textContent = ''; src.textContent = ''; b.disabled = true;
  const prompt = 'Explain to a complete beginner, in ' + (LANG_NAME[lang] ?? 'English') + ', in at most four short sentences, what this circuit does and why each part is there. Circuit: ' + describe(state.c) + '. ' +
    (v.nums.length ? 'Measured by the app: ' + v.nums.map((n) => n[0] + ' ' + n[1]).join(', ') + '. ' : '') + 'Do not change any values or suggest other parts.';
  try {
    const r = await explain(prompt, lang, (t) => { out.textContent += t; });
    src.innerHTML = r.source === 'on_device' ? '<span class="dot dev"></span>Written on this computer by Gemini Nano' : '<span class="dot cloud"></span>Written by Gemini in the cloud (' + esc(r.model) + ')';
  } catch (e) { out.textContent = 'The model stopped: ' + friendly(e); }
  finally { b.disabled = false; }
}

/* ───────── the live canvas ───────── */
/* Draw, pause, and the sketch is read; the board rebuilds itself. Reads start on their own only when the
   on-device model is there, because only then are they free, private and quick enough to repeat after
   every pause. Without it, the sketch is read when the person asks, and that read goes to the cloud. */
const EXPORT_PX = Math.min(2000, Math.max(256, Number(new URLSearchParams(location.search).get('px')) || 1000));
const paper = $('#paper');
const sketch = new SketchView($<HTMLCanvasElement>('#sketch'), $<HTMLInputElement>('#labelIn'));
const liveAuto = (): boolean => state.mode === 'draw' && state.device === 'available' && !document.hidden;

function strip(cls: string, text: string): void { $('#liveText').innerHTML = '<span class="dot ' + cls + '"></span>' + text; }
function renderTally(): void {
  const t = state.tally;
  $('#tally').innerHTML = '<span>' + t.device + (t.device === 1 ? ' read' : ' reads') + ' on this computer</span><span>' + t.cloud + ' in the cloud</span>' + (t.lastMs ? '<span>last ' + num(t.lastMs / 1000, 1) + ' s</span>' : '');
  $('#liveCloud').hidden = sketch.model.blank;
}
/** What the strip says while the paper is blank: it depends on whether the on-device model is there. */
function renderLiveIdle(): void {
  if (!sketch.model.blank) return;
  switch (state.device) {
    case 'available': strip('dev', 'Draw the battery and the loop. After each pause the model on this computer reads the sketch and the board rebuilds itself.'); break;
    case 'downloadable': strip('wait', 'Download the on-device model above for live reading. Until then, draw, then press Read it in the cloud.'); break;
    case 'downloading': strip('wait', 'Live reading starts when the model has downloaded. Until then, draw, then press Read it in the cloud.'); break;
    default: strip('cloud', 'No on-device model in this browser, so the sketch is read when you ask, by Gemini in the cloud through Firebase.');
  }
}
function applyLive(r: ReadResult, version: number): void {
  state.tally = count(state.tally, r.source, r.ms);
  const changed = !sameCircuit(r.circuit, state.c);
  if (changed) setCircuit(r.circuit, { ...sourceOf(r), live: true });
  else { state.src = { ...sourceOf(r), live: true }; renderSource(); }
  const where = (r.source === 'on_device' ? 'on this computer' : 'in the cloud') + ' in ' + num(r.ms / 1000, 1) + ' s';
  let t = !r.circuit.chain.length ? 'No parts found yet, read ' + where + '. Draw the battery, then the parts along the loop.'
    : changed ? 'Board rebuilt from a read ' + where + '.' : 'Read ' + where + ': the same circuit.';
  if (r.branches) t += ' It saw a split in the wire, or a part it does not know.';
  if (r.unsure) t += ' It was not sure of this reading.';
  if (version !== sketch.model.version && liveAuto()) t += ' Reading again.';
  strip(r.source === 'on_device' ? 'dev' : 'cloud', t);
  renderTally();
}
const live = new LiveLoop<ReadResult>({
  settleMs: 900, minGapMs: 400, busy: () => sketch.drawing,
  run: async () => readDrawing(await sketch.toPng(EXPORT_PX), 'auto'),
  onStart: () => { paper.classList.add('reading'); strip('live dev', 'Reading your sketch on this computer'); },
  onDone: (r, v) => { paper.classList.remove('reading'); applyLive(r, v); },
  onError: (e) => {
    paper.classList.remove('reading');
    state.tally = { ...state.tally, failed: state.tally.failed + 1 };
    strip('cloud', 'The model stopped: ' + esc(friendly(e)) + ' It tries again after your next stroke.');
  },
});
sketch.onChange = (v) => {
  if (sketch.model.blank) {
    live.drop();
    if (state.src.kind !== 'blank') setCircuit(EMPTY(), { kind: 'blank' });
    renderLiveIdle(); renderTally();
    return;
  }
  if (liveAuto()) { live.touch(v); if (!live.isRunning) strip('wait', 'Reads when you pause'); }
  else if (state.device === 'downloadable' || state.device === 'downloading') strip('wait', 'Live reading needs the on-device model. Press Read it in the cloud to have Gemini read this sketch now.');
  else strip('cloud', 'Press Read it in the cloud when you want this sketch read. Without an on-device model every read is a cloud call, so the page waits for you.');
  renderTally();
};
async function liveCloudRead(): Promise<void> {
  if (sketch.model.blank) return;
  const b = $<HTMLButtonElement>('#liveCloud');
  b.disabled = true; paper.classList.add('reading'); strip('live cloud', 'Gemini in the cloud is reading your sketch');
  try { applyLive(await readDrawing(await sketch.toPng(EXPORT_PX), 'cloud'), sketch.model.version); }
  catch (e) { strip('cloud', 'The cloud read stopped: ' + esc(friendly(e))); }
  finally { b.disabled = false; paper.classList.remove('reading'); }
}
function setMode(m: Mode): void {
  state.mode = m;
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  $('#photoPick').hidden = m !== 'photo'; $('#drawNote').hidden = m !== 'draw'; $('#sketchCard').hidden = m !== 'draw';
  if (m === 'draw') {
    $('#sheet').hidden = true; handoff('');
    if (sketch.model.blank) {
      if (state.src.kind !== 'blank') setCircuit(EMPTY(), { kind: 'blank' });
      else { $('#work').hidden = false; $('#more').hidden = false; render(); }
    }
    live.setEnabled(liveAuto());
    if (!sketch.model.blank && liveAuto()) live.rerun(sketch.model.version);
    renderLiveIdle();
  } else {
    live.setEnabled(false);
    $('#sheet').hidden = !(state.ex || state.photo);
    const shown = state.src.kind !== 'blank';
    $('#work').hidden = !shown; $('#more').hidden = !shown;
    if (shown) render();
  }
  renderTally();
}

/* ───────── wiring up ───────── */
/* The hero: the biro example and its finished board, so the promise is visible before anything is drawn. */
{
  const ex = EXAMPLES[0], plan = place(ex), r = boardSVG(plan, ex, -1, true, false);
  $('#heroSketch').innerHTML = drawingSVG(ex);
  const svg = $('#heroBoard'); svg.setAttribute('viewBox', r.viewBox); svg.innerHTML = r.inner;
}
document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => { b.onclick = () => setMode(b.dataset.mode === 'photo' ? 'photo' : 'draw'); });
const toolBtns = document.querySelectorAll<HTMLButtonElement>('[data-tool]');
toolBtns.forEach((b) => {
  b.onclick = () => {
    const t = (b.dataset.tool ?? 'pen') as Tool;
    sketch.setTool(t);
    toolBtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    (['pen', 'label', 'erase'] as Tool[]).forEach((k) => paper.classList.toggle(k, k === t));
  };
});
$('#undo').onclick = () => sketch.undo();
$('#clearSketch').onclick = () => sketch.clear();
$('#liveCloud').onclick = () => void liveCloudRead();
document.addEventListener('visibilitychange', () => live.setEnabled(liveAuto()));
const exWrap = $('#examples');
EXAMPLES.forEach((ex) => {
  const b = document.createElement('button');
  b.className = 'ex'; b.type = 'button'; b.dataset.id = ex.id; b.setAttribute('role', 'listitem');
  b.innerHTML = '<span class="thumb">' + drawingSVG(ex) + '</span><span class="cap"><b>' + esc(ex.title) + '</b><span class="s">' + esc(ex.sub) + '</span></span>';
  b.onclick = () => pickExample(ex);
  exWrap.appendChild(b);
});
const fileInput = $<HTMLInputElement>('#file');
fileInput.onchange = () => { void onFile(fileInput.files?.[0]); fileInput.value = ''; };
const drop = $('#drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => { const f = (e as DragEvent).dataTransfer?.files[0]; if (f) void onFile(f); });
$('#typeIn').onclick = () => { state.ex = null; state.photo = null; document.querySelectorAll('.ex').forEach((b) => b.classList.remove('on')); $('#sheet').hidden = true; handoff(''); setCircuit(EMPTY(), { kind: 'typed' }); $('#work').scrollIntoView({ block: 'start' }); };
document.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) => {
  b.onclick = () => {
    const k = b.dataset.add, c2 = clone(state.c);
    c2.chain.push(k === 'resistor' ? { kind: 'resistor', ohms: 220 } : k === 'led' ? { kind: 'led', colour: 'red', forward: true } : { kind: 'button' });
    edited(c2); state.sel = c2.chain.length - 1; renderChain(); renderEditor();
  };
});
$('#prev').onclick = () => go(state.step - 1);
$('#next').onclick = () => go(state.step + 1);
$<HTMLInputElement>('#showAll').onchange = (e) => { state.showAll = (e.target as HTMLInputElement).checked; renderBoard(); };
const sp = $<HTMLButtonElement>('#speak');
if (!canSpeak()) sp.hidden = true;
sp.onclick = () => { state.speak = !state.speak; sp.setAttribute('aria-pressed', String(state.speak)); if (state.speak) renderSteps(); else stopSpeaking(); };
document.addEventListener('keydown', (e) => {
  if ($('#work').hidden || /input|select|textarea/i.test((e.target as HTMLElement).tagName)) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && state.mode === 'draw') { e.preventDefault(); sketch.undo(); return; }
  if (e.key === 'ArrowRight') go(state.step + 1);
  if (e.key === 'ArrowLeft') go(state.step - 1);
});
$('#copyLink').onclick = async () => {
  const link = location.href.split('#')[0] + '#c=' + encode(state.c);
  try { await navigator.clipboard.writeText(link); toast('Link copied. Anyone who opens it sees this board.'); }
  catch { $('#shareNote').textContent = link; toast('Copy the link shown below the buttons.'); }
};
$('#printBtn').onclick = () => { const was = state.showAll; state.showAll = true; renderBoard(); window.print(); state.showAll = was; renderBoard(); };
$('#testAll').onclick = () => void testAll();
$('#explainBtn').onclick = () => void explainIt();
$('#appCheck').textContent = appCheckMode === 'debug' ? 'App Check: debug token.' : appCheckMode === 'recaptcha' ? 'App Check: reCAPTCHA Enterprise.' : 'App Check: no provider on this origin.';

function loadFromHash(): boolean {
  const m = location.hash.match(/^#c=([A-Za-z0-9_-]+)/);
  if (!m) return false;
  const c = decode(m[1]);
  if (!c) return false;
  setMode('photo');
  $('#sheet').hidden = true; state.ex = null; state.photo = null; handoff(''); setCircuit(c, { kind: 'link' });
  return true;
}
window.addEventListener('hashchange', () => { loadFromHash(); });
void detectEngine();
if (!loadFromHash()) setMode('draw');

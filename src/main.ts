/* Paper to Board: the page. State, rendering, and the flows that join the engine to the model. */
import './styles.css';
import type { Circuit, Part, Plan, Verdict } from './engine/types';
import { num, fmtV, fmtOhms, shortOhms, bands, parseOhms, LED_COLOURS, LED_HEX, BAND_HEX, cap, clone } from './engine/units';
import { check } from './engine/check';
import { chooseLoopValue, chooseNetValues } from './engine/choose';
import { place } from './engine/place';
import { stepHTML, speakable, describe, explainText, partsList } from './engine/steps';
import { encode, decode, encodeNet, decodeNet } from './engine/share';
import { KINDS, partName, turnRound, type Netlist, type NetPart } from './engine/net';
import { analyse, type NetVerdict } from './engine/analyse';
import { fixAll, canFix, type Fixed } from './engine/fix';
import { netPartsList, describeNet, explainNetText, wires, wireText } from './engine/wiring';
import { placeNet, netPlanSteps, type NetPlan } from './engine/netplace';
import { netBoardSVG } from './ui/netboard';
import { EXAMPLES, drawingSVG, svgToPngBlob, type Example } from './ui/drawings';
import { NET_EXAMPLES, type NetExample } from './ui/netexamples';
import { fromNetModel } from './engine/net';
import { boardSVG } from './ui/board';
import { $, q, esc, toast, reducedMotion } from './ui/dom';
import { say, canSpeak, stopSpeaking } from './ui/speech';
import { fileToJpeg } from './ui/image';
import { deviceStatus, warmDevice, type DeviceStatus } from './ai/device';
import { sameCircuit } from './ai/reading';
import { readDrawing, prepareDeviceModel, type ReadResult } from './ai/reader';
import { explain, LANG_NAME } from './ai/explainer';
import { appCheckMode } from './firebase';
import { SketchView, type Tool } from './ui/sketch';
import { LiveLoop, emptyTally, count, type Tally } from './live';
import { CloudCheck } from './cloudcheck';
import { msgOf, friendly } from './ai/errors';
import { paintEngine } from './ui/engine';

/* An origin trial token for the Prompt API, if the deployed origin needs one. It has to be in the page
   before anything looks for window.LanguageModel. */
const otToken = import.meta.env.VITE_ORIGIN_TRIAL_TOKEN;
if (otToken) { const m = document.createElement('meta'); m.httpEquiv = 'origin-trial'; m.content = otToken; document.head.appendChild(m); }

/* ───────── state ───────── */
interface SourceInfo { kind: 'example' | 'device' | 'cloud' | 'link' | 'typed' | 'blank'; ms?: number; model?: string; match?: boolean; edited?: boolean; live?: boolean; /** Fix it for me changed the reading. */ fixed?: boolean }
/** Fix it for me: the reading as it was, and what plain code changed. */
interface FixState { orig: Netlist; src: SourceInfo; res: Fixed; left: string }
type Mode = 'draw' | 'photo';
interface State {
  c: Circuit; src: SourceInfo; step: number; sel: number; showAll: boolean; speak: boolean;
  ex: Example | null; plan: Plan; verdict: Verdict; photo: Blob | null; device: DeviceStatus; deviceText: boolean;
  mode: Mode; tally: Tally;
  /** Any circuit beyond one plain loop, with its check and steps; null on the one-loop path. */
  net: Netlist | null; nv: NetVerdict | null; nsteps: string[]; nplan: NetPlan | null; nex: NetExample | null;
  fix: FixState | null;
}
const EMPTY = (): Circuit => ({ volts: 9, chain: [] });
const state: State = {
  c: EMPTY(), src: { kind: 'blank' }, step: 0, sel: -1, showAll: false, speak: false,
  ex: null, plan: place(EMPTY()), verdict: check(EMPTY()), photo: null, device: 'no-api', deviceText: false,
  mode: 'draw', tally: emptyTally(),
  net: null, nv: null, nsteps: [], nplan: null, nex: null, fix: null,
};

/* ───────── the on-device model: is it there? ───────── */
function renderEngine(progress?: number): void { paintEngine(state.device, { progress, textOnly: state.deviceText }); }
function afterEngine(): void {
  const d = state.device;
  $('#dropNote').textContent = d === 'available' ? 'JPEG or PNG. Gemini in the cloud reads the whole circuit through Firebase; with no connection, the model on this computer reads it.'
    : 'JPEG or PNG. Gemini in the cloud reads the whole circuit through Firebase.';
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
  if (!src.fixed) dropFix();
  state.net = null; state.nv = null;
  chooseLoopValue(c);
  state.c = c; state.src = src; state.sel = -1;
  if (!keepStep) state.step = 0;
  $('#work').hidden = false;
  render();
}
function edited(c: Circuit): void { setCircuit(c, { ...state.src, edited: true }, true); }

/** Any circuit: the netlist path. */
function setNet(n: Netlist, src: SourceInfo, keepStep = false): void {
  if (!src.fixed) dropFix();
  chooseNetValues(n);
  state.net = n; state.src = src; state.sel = -1;
  if (!keepStep) state.step = 0;
  $('#work').hidden = false;
  render();
}
function netEdited(n: Netlist): void { setNet(n, { ...state.src, edited: true }, true); }

function render(): void {
  if (state.net) { renderNet(); return; }
  $('#addrow').hidden = state.mode === 'draw';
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
  if (s.fixed && s.kind !== 'blank') h += ' · fixed by code';
  el.innerHTML = h;
  q('#readReal')?.addEventListener('click', () => { if (state.nex) void readNetExampleForReal(state.nex); else void readExampleForReal(state.ex); });
}

function chipHTML(p: Part, i: number): string {
  const sel = i === state.sel ? ' sel' : '';
  if (p.kind === 'resistor') {
    const b = bands(p.ohms);
    return '<button class="chip' + sel + '" data-i="' + i + '" type="button" aria-label="Resistor ' + esc(fmtOhms(p.ohms)) + ', tap to edit"><span class="mini-res" aria-hidden="true">' + (b ? b.map((x) => '<i style="background:' + BAND_HEX[x] + '"></i>').join('') : '') + '</span>' + esc(fmtOhms(p.ohms)) + (p.chosen ? ' <em class="chosen">chosen</em>' : '') + '</button>';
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
      if (v > 0) { const c2 = clone(state.c); const r = c2.chain[i]; if (r.kind === 'resistor') { r.ohms = v; r.chosen = false; } state.c = c2; state.src = { ...state.src, edited: true }; renderAround(i); }
    };
    const edC = q<HTMLSelectElement>('#edC');
    if (edC) edC.onchange = () => upd((x) => { if (x.kind === 'led') x.colour = edC.value as typeof x.colour; });
    q('#edFlip')?.addEventListener('click', () => upd((x) => { if (x.kind === 'led') x.forward = !x.forward; }));
    $('#edDel').onclick = () => { const c2 = clone(state.c); c2.chain.splice(i, 1); state.sel = -1; edited(c2); };
  }
  $('#edDone').onclick = () => { state.sel = -1; renderChain(); renderEditor(); };
}

/** While you draw, a verdict comes from the live read on this computer; when the pen rests, Gemini in
    the cloud checks the finished drawing and its verdict is the final one. Say so, so a change from
    the live verdict to the final one reads as the plan it is. */
function liveLabel(level: string): string {
  const live = state.mode === 'draw' && state.src.kind === 'device' && state.src.live === true && navigator.onLine && level !== 'wait';
  return live ? '<p class="v-live"><span class="dot dev"></span>Live read on this computer while you draw. When you stop, Gemini in the cloud checks the finished drawing and gives the final verdict.</p>' : '';
}
function renderVerdict(v: Verdict): void {
  if (v.level === 'wait' && state.mode === 'draw' && !state.c.chain.length) v = { ...v, title: 'Waiting for your drawing', detail: 'Draw the battery (two plates, the longer one is +), then the parts along the loop: a zigzag for a resistor, a triangle with a bar for an LED. Write values beside them. The check runs after every pause.' };
  const el = $('#verdict'), word = v.word ?? { go: 'GO', stop: 'STOP', warn: 'CHECK', wait: 'WAITING' }[v.level];
  el.className = 'verdict ' + v.level;
  let h = '<h2 class="sec"><span class="num">3</span>Safety check</h2><div class="v-top"><span class="v-word">' + word + '</span><span class="v-title">' + esc(v.title) + '</span></div>' + liveLabel(v.level);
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
function go(i: number): void {
  const n = state.net ? state.nsteps.length : state.plan.items.length;
  state.step = Math.max(0, Math.min(n - 1, i));
  if (state.net) { renderNetBoard(); renderNetSteps(); } else { renderBoard(); renderSteps(); }
}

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

/* ───────── any circuit ───────── */
const KIND_DOT: Partial<Record<string, string>> = { resistor: '#b49a63', led: '#ff3b30', board: '#2f9e5b', servo: '#1f63c6', motor: '#596069', npn: '#22262c', pnp: '#22262c', nmos: '#22262c', pmos: '#22262c', battery: '#d62828' };
function netChip(p: NetPart, i: number): string {
  const sel = i === state.sel ? ' sel' : '';
  const label = p.kind === 'resistor' ? p.id + ' ' + (p.ohms ? fmtOhms(p.ohms) + (p.chosen ? ' (chosen)' : '') : '?') : p.kind === 'led' ? p.id + ' ' + cap(p.colour ?? 'red') + ' LED' : p.kind === 'board' ? partName(p) : p.kind === 'battery' ? '+ ' + fmtV(p.volts ?? 9) : p.id + ' ' + (p.value || KINDS[p.kind].name);
  const dot = p.kind === 'led' ? LED_HEX[p.colour ?? 'red'] : KIND_DOT[p.kind] ?? '#8a8473';
  const bad = state.nv?.findings.some((f) => f.level === 'stop' && f.parts.includes(p.id)) ? ' bad' : '';
  return '<button class="chip' + sel + bad + '" data-n="' + i + '" type="button" aria-label="' + esc(partName(p)) + ', tap to edit"><span class="mini-led" style="background:' + dot + '" aria-hidden="true"></span>' + esc(label) + '</button>';
}
function renderNetChips(): void {
  const n = state.net!;
  const ws = wires(n);
  $('#chain').innerHTML = '<div class="netparts">' + n.parts.map((p, i) => netChip(p, i)).join('') + '</div>' +
    '<details class="conns"><summary>' + ws.length + ' connections, as read</summary><ol>' + ws.map((w) => '<li>' + esc(wireText(n, w)) + '</li>').join('') + '</ol></details>';
  $('#chain').querySelectorAll<HTMLButtonElement>('button[data-n]').forEach((b) => {
    b.onclick = () => { const i = Number(b.dataset.n); state.sel = state.sel === i ? -1 : i; renderNetChips(); renderNetEditor(); };
  });
}
function renderNetEditor(): void {
  const ed = $('#editor'), n = state.net!, i = state.sel;
  if (i < 0 || !n.parts[i]) { ed.hidden = true; ed.innerHTML = ''; return; }
  const p = n.parts[i];
  ed.hidden = false;
  let h = '<span class="ok">' + esc(partName(p)) + '</span>';
  if (p.kind === 'resistor') h += '<label>Value (for example 390 or 4k7)<input id="edR" value="' + esc(p.ohms ? shortOhms(p.ohms) : '') + '"></label>';
  if (p.kind === 'led') h += '<label>Colour<select id="edC">' + LED_COLOURS.map((x) => '<option' + (x === p.colour ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label>';
  if (p.kind === 'battery') h += '<label>Voltage<input id="edV" type="number" min="1" max="48" step="0.5" value="' + (p.volts ?? n.volts) + '"></label>';
  h += '<button class="btn small" id="edDel" type="button">Remove</button><button class="btn small" id="edDone" type="button">Done</button>';
  ed.innerHTML = h;
  const upd = (fn: (q: NetPart, m: Netlist) => void): void => { const m = clone(state.net!); fn(m.parts[i], m); const keep = state.sel; netEdited(m); state.sel = keep; renderNetChips(); renderNetEditor(); };
  const edR = q<HTMLInputElement>('#edR');
  if (edR) edR.onchange = () => { const v = parseOhms(edR.value); if (v > 0) upd((x) => { x.ohms = v; x.value = shortOhms(v); x.chosen = false; }); };
  const edC = q<HTMLSelectElement>('#edC');
  if (edC) edC.onchange = () => upd((x) => { x.colour = edC.value as NetPart['colour']; });
  const edV = q<HTMLInputElement>('#edV');
  if (edV) edV.onchange = () => { const v = parseFloat(edV.value); if (v > 0 && v <= 48) upd((x, m) => { x.volts = v; m.volts = v; }); };
  $('#edDel').onclick = () => {
    const m = clone(state.net!), id = m.parts[i].id;
    m.parts.splice(i, 1);
    m.nets = m.nets.map((w) => w.filter((r) => !r.startsWith(id + '.'))).filter((w) => w.length);
    state.sel = -1; netEdited(m);
  };
  $('#edDone').onclick = () => { state.sel = -1; renderNetChips(); renderNetEditor(); };
}
function renderNetVerdict(v: NetVerdict): void {
  const el = $('#verdict');
  el.className = 'verdict ' + v.level;
  let h = '<h2 class="sec"><span class="num">3</span>Safety check</h2><div class="v-top"><span class="v-word">' + esc(v.word) + '</span><span class="v-title">' + esc(v.title) + '</span></div>' + liveLabel(v.level);
  if (v.detail) h += '<p class="v-detail">' + esc(v.detail) + '</p>';
  const shown = v.listed;
  if (shown.length) h += '<ul class="findings">' + shown.map((f) => '<li class="f-' + f.level + '"><b>' + esc(f.title) + '</b><span>' + esc(f.detail) + '</span></li>').join('') + '</ul>';
  if (v.nums.length) h += '<div class="nums">' + v.nums.map((x) => '<div><b>' + esc(x[1]) + '</b><span>' + esc(x[0]) + '</span></div>').join('') + '</div>';
  const flips = v.findings.filter((x) => x.level === 'stop' && x.flip).map((x) => x.flip!);
  if (flips.length) h += '<div class="v-fix">' + flips.map((id) => '<button class="btn primary" data-flip="' + esc(id) + '" type="button">' + esc(flips.length > 1 ? 'Turn ' + id + ' round' : 'Turn it round') + '</button>').join(' ') + '</div>';
  if (!state.fix && canFix(v)) h += '<div class="v-fixall"><button class="btn fixall" id="fixAllBtn" type="button">' + WRENCH + 'Fix it for me</button><span>Plain code makes the changes above and draws the fixed circuit beside yours. Your drawing stays as it is.</span></div>';
  v.notes.forEach((x) => { h += '<p class="v-detail">' + esc(x) + '</p>'; });
  if (v.cannot.length) h += '<div class="v-cannot"><b>What I cannot check from a drawing</b>' + v.cannot.map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>';
  if (v.level !== 'wait') h += '<p class="v-who"><span class="dot code"></span>Checked by plain code: a circuit solver for the currents, and rules for the rest. The AI only reads the drawing; it never decides whether a circuit is safe.</p>';
  el.innerHTML = h;
  el.querySelectorAll<HTMLButtonElement>('[data-flip]').forEach((b) => { b.onclick = () => { netEdited(turnRound(state.net!, b.dataset.flip!)); toast('Turned round. The check ran again.'); }; });
  const fb = q<HTMLButtonElement>('#fixAllBtn');
  if (fb) { fb.onclick = () => void fixNow(); void import('./ui/schematic'); }
}

/* ───────── Fix it for me ───────── */
const WRENCH = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-1.3 1.3a4 4 0 0 1-5-5zM14.7 6.3 13 4.6a4 4 0 0 0-5 5L3 14.7 9.3 21l5.1-5.1a4 4 0 0 0 5-5"/></svg>';
const TICK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

/** The person's own drawing, for the left of the comparison: the photo or drawing shown above, or the paper. */
async function ownDrawing(): Promise<string> {
  if (state.mode === 'draw' && !sketch.model.blank) return '<img alt="Your sketch" src="' + URL.createObjectURL(await sketch.toPng(1200, false)) + '">';
  const s = $('#sheet').cloneNode(true) as HTMLElement;
  s.querySelector('.scan')?.remove();
  return s.innerHTML;
}

/** Applies every fix plain code can make, and shows the drawing beside the fixed circuit. */
async function fixNow(): Promise<void> {
  if (!state.net || state.fix) return;
  const res = fixAll(state.net);
  if (!res.changes.length) { toast('Nothing here that code can fix on its own.'); return; }
  state.fix = { orig: state.net, src: state.src, res, left: await ownDrawing() };
  document.body.dataset.fixed = '1';
  state.showAll = false; $<HTMLInputElement>('#showAll').checked = false;
  setNet(res.net, { ...state.src, fixed: true });
  $('#fixCard').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
}
function dropFix(): void {
  if (!state.fix) return;
  state.fix = null;
  delete document.body.dataset.fixed;
  const card = $('#fixCard'); card.hidden = true; card.innerHTML = '';
}
function unfix(): void {
  const f = state.fix;
  if (!f) return;
  dropFix();
  setNet(f.orig, f.src);
  $('#work').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
}
let fixDraw = 0;
async function renderFixCard(): Promise<void> {
  const f = state.fix, card = $('#fixCard');
  if (!f || !state.net || !state.nv) { card.hidden = true; return; }
  const v = state.nv, left = v.findings.filter((x) => x.level !== 'go');
  const after = v.level === 'go' ? 'The check passes now, so the board below is ready to build.'
    : v.level === 'warn' ? 'Nothing dangerous is left. The board below is ready; the safety check lists what is still worth checking.'
      : 'One problem is left that code cannot fix safely, so the board stays locked until you change your drawing.';
  card.hidden = false;
  card.innerHTML = '<div class="card-head"><h2 class="sec"><span class="num fixnum">' + WRENCH + '</span>Fixed for you</h2><button class="btn small" id="unfix" type="button">Back to my drawing</button></div>'
    + '<p class="fix-lede">Plain code made the changes the safety check asked for and drew the circuit again. ' + esc(after) + '</p>'
    + '<div class="fix-cmp"><figure><figcaption>Your drawing</figcaption><div class="pic">' + (f.left || '<span class="small">' + (f.src.kind === 'link' ? 'Opened from a shared link, so there is no drawing to show' : 'Typed in by hand') + '</span>') + '</div></figure>'
    + '<figure class="fixed"><figcaption>Fixed, drawn by code</figcaption><div class="pic" id="fixDia"><span class="small">Drawing the fixed circuit</span></div></figure></div>'
    + '<ul class="fix-list">' + f.res.changes.map((c) => '<li><span class="tick">' + TICK + '</span><b>' + esc(c.text) + '</b><span class="why">Fixes: ' + esc(c.why) + '</span></li>').join('') + '</ul>'
    + (left.some((x) => !x.fix && x.level === 'stop') ? '<div class="fix-left"><b>Still yours to fix</b>' + left.filter((x) => x.level === 'stop').map((x) => '<span>' + esc(x.title) + '</span>').join('') + '</div>' : '');
  $('#unfix').onclick = unfix;
  const ticket = ++fixDraw;
  try {
    const { diagramSVG } = await import('./ui/schematic');
    const svg = await diagramSVG(state.net, { added: f.res.added, changed: f.res.changed });
    if (ticket === fixDraw && q('#fixDia')) $('#fixDia').innerHTML = svg;
  } catch (e) {
    if (ticket === fixDraw && q('#fixDia')) $('#fixDia').innerHTML = '<span class="small">The diagram could not be drawn here (' + esc(msgOf(e)) + '). The changes are listed below, and the board uses them.</span>';
  }
}
function renderNetBoard(): void {
  const v = state.nv!, locked = v.level === 'stop' || v.level === 'wait';
  const plan = state.nplan!, last = state.step >= plan.items.length;
  const r = netBoardSVG(state.net!, plan, last ? -1 : state.step, state.showAll || last, locked);
  const svg = $('#board');
  svg.setAttribute('viewBox', r.viewBox); svg.innerHTML = r.inner; svg.setAttribute('aria-label', r.label);
  $('#lock').hidden = !locked;
  if (locked) $('#lock b').textContent = v.level === 'wait' ? 'Nothing read yet' : 'Fix the drawing first';
}
function renderNetSteps(): void {
  const v = state.nv!, locked = v.level === 'stop' || v.level === 'wait', st = state.nsteps, n = st.length;
  if (state.step >= n) state.step = n - 1;
  $('#stepCount').textContent = locked ? 'Not yet' : 'Step ' + (state.step + 1) + ' of ' + n;
  $('#stepText').innerHTML = locked ? 'The safety check found a problem with the drawing. Fix it above and the steps appear here.' : st[state.step];
  $<HTMLButtonElement>('#prev').disabled = locked || state.step === 0;
  $<HTMLButtonElement>('#next').disabled = locked || state.step >= n - 1;
  $('#next').textContent = state.step >= n - 2 && !locked ? 'Last step' : 'Next step';
  $('#stepList').innerHTML = locked ? '' : st.map((x, i) => '<li class="' + (i === state.step ? 'cur' : i < state.step ? 'done' : '') + '"><button type="button" data-s="' + i + '"><span class="n">' + String(i + 1).padStart(2, '0') + '</span><span>' + x + '</span></button></li>').join('');
  $('#stepList').querySelectorAll<HTMLButtonElement>('button').forEach((b) => { b.onclick = () => go(Number(b.dataset.s)); });
  if (state.speak && !locked) say(speakable(st[state.step]));
}
function renderNet(): void {
  const n = state.net!;
  state.nv = analyse(n); state.nplan = placeNet(n); state.nsteps = netPlanSteps(n, state.nplan);
  $('#addrow').hidden = true;
  renderSource(); renderNetChips(); renderNetEditor(); renderNetVerdict(state.nv); renderNetBoard(); renderNetSteps();
  if (state.fix) void renderFixCard();
  const rows = netPartsList(n), ul = $('#parts');
  ul.innerHTML = rows.map((r, i) => '<li><label><input type="checkbox" data-p="' + i + '"> <span>' + esc(r) + '</span></label></li>').join('');
  const sum = (): void => { const all = ul.querySelectorAll<HTMLInputElement>('input'), got = [...all].filter((x) => x.checked).length; $('#partsSum').textContent = got === all.length ? 'You have everything. Start at step 1.' : 'Tick what you have: ' + got + ' of ' + all.length + '.'; };
  ul.querySelectorAll<HTMLInputElement>('input').forEach((x) => { x.onchange = sum; });
  sum();
  $('#explain').textContent = explainNetText(n);
  $('#explainOut').textContent = ''; $('#explainSrc').textContent = '';
  $<HTMLButtonElement>('#explainBtn').disabled = state.nv.level === 'wait';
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
  state.ex = ex; state.nex = null; state.photo = null;
  document.querySelectorAll('.ex').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.id === ex.id));
  showSheet(drawingSVG(ex)); handoff('');
  setCircuit({ volts: ex.volts, chain: clone(ex.chain) }, { kind: 'example' });
  $('#work').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
}

function pickNetExample(ex: NetExample): void {
  state.ex = null; state.nex = ex; state.photo = null;
  document.querySelectorAll('.ex').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.id === ex.id));
  showSheet(ex.svg); handoff('');
  setNet(fromNetModel(ex.net), { kind: 'example' });
  $('#work').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
}
async function readNetExampleForReal(ex: NetExample): Promise<void> {
  const btn = q<HTMLButtonElement>('#readReal');
  if (btn) { btn.disabled = true; btn.textContent = 'Reading'; }
  try { const blob = await svgToPngBlob(ex.svg); state.photo = blob; await readWith(blob, 'auto'); }
  catch (e) { handoff('<p><b>The model stopped:</b> ' + esc(friendly(e)) + '</p>'); renderSource(); }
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
  state.ex = null; state.nex = null; document.querySelectorAll('.ex').forEach((b) => b.classList.remove('on'));
  showSheet('<img alt="Your circuit drawing" src="' + URL.createObjectURL(file) + '">');
  $('#work').hidden = false;
  let blob: Blob;
  try { blob = await fileToJpeg(file, 1024); } catch {
    setCircuit(EMPTY(), { kind: 'typed' });
    handoff('<p><b>This picture could not be opened.</b> If it came from an iPhone as HEIC, export it as JPEG first. You can also type the parts in with the buttons above.</p>');
    return;
  }
  state.photo = blob;
  // A photo of paper goes to the cloud's whole-circuit read whenever there is a connection: on 21 real
  // photos it read every one right, while a model on the device misread values, missed a backwards LED
  // and never said when a drawing was beyond it (the twenty-drawing test, 26 Nov 2026). With no
  // connection, the model on this computer reads it.
  await readWith(blob, navigator.onLine ? 'cloud' : 'auto', { photo: true });
}

interface ReadOpts {
  /** A photo of paper, not one of the prepared drawings. */
  photo?: boolean;
  /** The cloud failed and this is the device's read instead: never send it back to the cloud. */
  fallback?: string;
}

/** One hybrid read. 'auto' lets Firebase pick the device first; 'cloud' reads the whole circuit in the cloud. */
async function readWith(blob: Blob, where: 'auto' | 'cloud', opts: ReadOpts = {}): Promise<void> {
  handoff(''); scanning(true);
  try {
    const r = await readDrawing(blob, where);
    if (r.net) setNet(r.net, sourceOf(r)); else setCircuit(r.circuit, sourceOf(r));
    const beyond = r.branches || r.unsure || (!r.net && !r.circuit.chain.length);
    if (opts.fallback) {
      handoff('<p><b>The cloud could not read it</b> (' + esc(opts.fallback) + '), so the model on this computer read it instead. Check each part and value against your drawing.</p><p>' + CLOUD_BTN + '</p>');
    } else if (opts.photo && r.source === 'on_device' && !navigator.onLine) {
      handoff('<p><b>Read on this computer, because there is no connection.</b> Photos of paper are read more reliably by Gemini in the cloud, so check each part and value against your drawing, and read it again in the cloud when you are back online.</p><p>' + CLOUD_BTN + '</p>');
    } else if (where === 'auto' && beyond && navigator.onLine) {
      // The hybrid rule: the small reader says this is more than one plain loop, so the bigger model reads
      // the whole circuit, once.
      handoff('<p><b>' + (r.source === 'on_device' ? 'This one is beyond the on-device model' : 'This is more than one plain loop') + '</b>' + (r.branches ? ': it saw the wire split, parts side by side, or parts other than resistors, LEDs and buttons' : ': it found no parts') + ', so Gemini in the cloud is reading the whole circuit now.</p>');
      await readWith(blob, 'cloud');
      return;
    } else if (r.source === 'on_device' && beyond) {
      handoff('<p><b>This one is beyond the on-device model,</b> and there is no connection for the cloud. Below is its best reading as one loop; tap a part to correct it.</p><p>' + CLOUD_BTN + '</p>');
    } else if (r.net && r.net.unclear.length) {
      handoff('<p><b>Read as a whole circuit by Gemini in the cloud.</b> It was unsure about: ' + esc(r.net.unclear.join('; ')) + '. Check those parts against your drawing.</p>');
    } else if (where === 'cloud' && !r.net && !r.circuit.chain.length) {
      handoff('<p><b>No parts were found in this picture.</b> Try a sharper photo, or type the parts in with the buttons above.</p>');
    }
  } catch (e) {
    if (where === 'auto' && navigator.onLine && !opts.fallback) {
      // A first read that fails or does not fit the one-loop shape: the bigger model reads the whole circuit.
      handoff('<p><b>The first read did not work</b> (' + esc(friendly(e)) + '), so Gemini in the cloud is reading the whole circuit now.</p>');
      await readWith(blob, 'cloud', opts);
      return;
    }
    if (where === 'cloud' && opts.photo && state.device === 'available') {
      // The cloud is out of reach (a dropped connection, a refused pass): the device reads it, and says so.
      await readWith(blob, 'auto', { ...opts, fallback: friendly(e) });
      return;
    }
    setCircuit(EMPTY(), { kind: 'typed' });
    if (where === 'auto' && state.device === 'available') handoff('<p><b>The on-device model stopped:</b> ' + esc(friendly(e)) + '</p><p>' + CLOUD_BTN + '</p>');
    else handoff('<p><b>The drawing could not be read:</b> ' + esc(friendly(e)) + ' You can type the parts in with the buttons above.</p>');
  } finally { scanning(false); }
}

async function explainIt(): Promise<void> {
  const lang = $<HTMLSelectElement>('#lang').value, out = $('#explainOut'), b = $<HTMLButtonElement>('#explainBtn'), src = $('#explainSrc'), v = state.verdict;
  out.textContent = ''; src.textContent = ''; b.disabled = true;
  const nums = state.nv ? state.nv.nums : v.nums;
  const prompt = 'Explain to a complete beginner, in ' + (LANG_NAME[lang] ?? 'English') + ', in at most ' + (state.net ? 'six' : 'four') + ' short sentences, what this circuit does and why each part is there. Circuit: ' + (state.net ? describeNet(state.net) : describe(state.c)) + '. ' +
    (nums.length ? 'Worked out by the app: ' + nums.map((n) => n[0] + ' ' + n[1]).join(', ') + '. ' : '') + 'Do not change any values or suggest other parts.';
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
  // The paper was cleared while this read was on its way: it belongs to a drawing that is gone.
  if (sketch.model.blank) { renderLiveIdle(); renderTally(); return; }
  state.tally = count(state.tally, r.source, r.ms);
  const checking = r.source === 'in_cloud' && state.src.kind === 'device' && state.src.live === true;
  // A read of a sketch that has changed since it was exported is a read of a half-drawn circuit. The
  // loop is already about to read the newer one, so count this read and wait for that.
  if (version !== sketch.model.version && liveAuto()) {
    strip(r.source === 'on_device' ? 'dev' : 'cloud', 'Read ' + (r.source === 'on_device' ? 'on this computer' : 'in the cloud') + ' in ' + num(r.ms / 1000, 1) + ' s, but you kept drawing. Reading again.');
    renderTally();
    return;
  }
  if (r.net) chooseNetValues(r.net); // the same value the page chose, so a blank read twice compares equal
  const changed = r.net ? JSON.stringify(r.net) !== JSON.stringify(state.net) : !!state.net || !sameCircuit(r.circuit, state.c);
  if (changed) { if (r.net) setNet(r.net, { ...sourceOf(r), live: true }); else setCircuit(r.circuit, { ...sourceOf(r), live: true }); }
  else { state.src = { ...sourceOf(r), live: true }; renderSource(); if (state.net) renderNetVerdict(state.nv!); else renderVerdict(state.verdict); } // drops the live label once the cloud agrees
  const where = (r.source === 'on_device' ? 'on this computer' : 'in the cloud') + ' in ' + num(r.ms / 1000, 1) + ' s';
  let t = r.net ? (changed ? 'The whole circuit, read ' + where + ': ' + r.net.parts.length + ' parts.' : 'Read ' + where + ': the same circuit.')
    : !r.circuit.chain.length ? 'No parts found yet, read ' + where + '. Draw the battery, then the parts along the loop.'
    : changed ? 'Board rebuilt from a read ' + where + '.' : 'Read ' + where + ': the same circuit.';
  if (checking) {
    const ms = num(r.ms / 1000, 1) + ' s';
    t = !changed ? 'Checked in the cloud in ' + ms + ': Gemini read the same circuit.'
      : r.net ? 'Checked in the cloud in ' + ms + ': Gemini read the whole circuit, ' + r.net.parts.length + ' parts, differently, so its reading is shown.'
      : 'Checked in the cloud in ' + ms + ': Gemini read it differently, so its reading is shown.';
  }
  if (r.branches && !r.net) t += ' It saw a split in the wire, or a part it does not know.';
  if (r.source === 'on_device' && navigator.onLine) t += ' Gemini in the cloud checks it when you pause.';
  strip(r.source === 'on_device' ? 'dev' : 'cloud', t);
  renderTally();
  if (r.source === 'on_device') cloudCheck.schedule(version, r.branches);
}

/* The hybrid rule, acted on: once the pen has rested, Gemini in the cloud checks the sketch the device
   read (src/check.ts says when). */
const cloudCheck = new CloudCheck(
  { now: () => performance.now(), setTimer: (fn, ms) => window.setTimeout(fn, ms), clearTimer: (id) => clearTimeout(id) },
  {
    still: (v) => v === sketch.model.version && !sketch.drawing && !sketch.model.blank && !live.isRunning,
    online: () => navigator.onLine,
    run: (beyond) => void liveCloudRead(beyond ? 'The model on this computer saw a split or a part it does not know, so Gemini in the cloud is reading the whole circuit.' : 'Gemini in the cloud is checking the finished drawing.'),
  },
);
const live = new LiveLoop<ReadResult>({
  settleMs: 900, minGapMs: 400, busy: () => sketch.drawing,
  // On ruled paper when there is no on-device model, since the read then goes to the cloud (sketch.ts says why).
  run: async () => readDrawing(await sketch.toPng(EXPORT_PX, state.device !== 'available'), 'auto'),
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
async function liveCloudRead(reason = 'Gemini in the cloud is reading your sketch'): Promise<void> {
  if (sketch.model.blank) return;
  if (!navigator.onLine) { strip('cloud', 'No internet connection, so the cloud cannot read this sketch. Reads on this computer carry on.'); return; }
  cloudCheck.started();
  const b = $<HTMLButtonElement>('#liveCloud');
  b.disabled = true; paper.classList.add('reading'); strip('live cloud', reason);
  // The version is taken before the read, so a reply about an older sketch is never shown over newer strokes.
  const v = sketch.model.version;
  try { applyLive(await readDrawing(await sketch.toPng(EXPORT_PX, true), 'cloud'), v); }
  catch (e) { strip('cloud', 'The cloud read stopped: ' + esc(friendly(e))); }
  finally { b.disabled = false; paper.classList.remove('reading'); }
}
function setMode(m: Mode): void {
  state.mode = m;
  document.body.dataset.mode = m;
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  $('#photoPick').hidden = m !== 'photo'; $('#drawNote').hidden = m !== 'draw'; $('#sketchCard').hidden = m !== 'draw';
  // On the paper, parts are added by drawing them; the add buttons are for photos and typing.
  $('#addrow').hidden = m === 'draw';
  if (m === 'draw') {
    $('#sheet').hidden = true; handoff('');
    if (sketch.model.blank) {
      if (state.src.kind !== 'blank') setCircuit(EMPTY(), { kind: 'blank' });
      else { $('#work').hidden = false; render(); }
    }
    live.setEnabled(liveAuto());
    if (!sketch.model.blank && liveAuto()) live.rerun(sketch.model.version);
    renderLiveIdle();
  } else {
    live.setEnabled(false);
    $('#sheet').hidden = !(state.ex || state.photo);
    const shown = state.src.kind !== 'blank';
    $('#work').hidden = !shown;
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
/** The bin: start again from scratch. The paper, the reading, the check, the board (and its Finished
    board tick), the steps, the parts ticks, the explanation, the read counts and any cloud check
    waiting to run all go back to how the page first opens. */
function startAgain(): void {
  cloudCheck.cancel();
  live.drop();
  state.showAll = false; $<HTMLInputElement>('#showAll').checked = false;
  state.tally = emptyTally();
  handoff('');
  sketch.clear();
  setCircuit(EMPTY(), { kind: 'blank' });
  renderLiveIdle(); renderTally();
}
$('#clearSketch').onclick = startAgain;
$('#liveCloud').onclick = () => void liveCloudRead();
document.addEventListener('visibilitychange', () => live.setEnabled(liveAuto()));
/* Offline: the on-device path needs no network, so the page keeps working; only the cloud button rests. */
function renderOnline(): void {
  const off = !navigator.onLine;
  $<HTMLButtonElement>('#liveCloud').disabled = off;
  if (off && state.device === 'available') { $('#engineDot').className = 'dot dev'; $('#engineText').textContent = 'Offline: the on-device model reads, nothing leaves this computer'; }
  else renderEngine();
}
window.addEventListener('online', renderOnline);
window.addEventListener('offline', renderOnline);
/* The app shell is cached by a service worker on the public site, so the paper and the on-device read open with no connection after the first visit. */
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('[sw]', e));
const exWrap = $('#examples');
EXAMPLES.forEach((ex) => {
  const b = document.createElement('button');
  b.className = 'ex'; b.type = 'button'; b.dataset.id = ex.id; b.setAttribute('role', 'listitem');
  b.innerHTML = '<span class="thumb">' + drawingSVG(ex) + '</span><span class="cap"><b>' + esc(ex.title) + '</b><span class="s">' + esc(ex.sub) + '</span></span>';
  b.onclick = () => pickExample(ex);
  exWrap.appendChild(b);
});
NET_EXAMPLES.forEach((ex) => {
  const b = document.createElement('button');
  b.className = 'ex'; b.type = 'button'; b.dataset.id = ex.id; b.setAttribute('role', 'listitem');
  b.innerHTML = '<span class="thumb">' + ex.svg + '</span><span class="cap"><b>' + esc(ex.title) + '</b><span class="s">' + esc(ex.sub) + '</span></span>';
  b.onclick = () => pickNetExample(ex);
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
  const link = location.href.split('#')[0] + (state.net ? '#n=' + encodeNet(state.net) : '#c=' + encode(state.c));
  try { await navigator.clipboard.writeText(link); toast('Link copied. Anyone who opens it sees this board.'); }
  catch { $('#shareNote').textContent = link; toast('Copy the link shown below the buttons.'); }
};
$('#printBtn').onclick = () => { const was = state.showAll, draw = (): void => (state.net ? renderNetBoard() : renderBoard()); state.showAll = true; draw(); window.print(); state.showAll = was; draw(); };
$('#explainBtn').onclick = () => void explainIt();
$('#appCheck').textContent = appCheckMode === 'debug' ? 'App Check: debug token.' : appCheckMode === 'recaptcha' ? 'App Check: reCAPTCHA Enterprise.' : 'App Check: no provider on this origin.';

function loadFromHash(): boolean {
  const nm = location.hash.match(/^#n=([A-Za-z0-9_-]+)/);
  const net = nm ? decodeNet(nm[1]) : null;
  if (net) {
    setMode('photo');
    $('#sheet').hidden = true; state.ex = null; state.photo = null; handoff(''); setNet(net, { kind: 'link' });
    return true;
  }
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

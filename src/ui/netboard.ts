/* The breadboard for any circuit, drawn as SVG from its layout. Real colours in both themes: it is a
   physical object. Parts on the board are drawn at whatever angle their legs make; boards, servos,
   motors and modules sit below the board, joined by their leads. */
import { BOARDS, KINDS, type Netlist, type NetPart } from '../engine/net';
import { isRail, type Hole, type NetItem, type NetPlan } from '../engine/netplace';
import { bands, BAND_HEX, LED_HEX, num } from '../engine/units';
import { esc } from './dom';

const PITCH = 20, X0 = 110;
const colX = (c: number): number => X0 + (c - 1) * PITCH;
const ROWY: Record<string, number> = { a: 112, b: 132, c: 152, d: 172, e: 192, f: 238, g: 258, h: 278, i: 298, j: 318, tp: 46, tn: 66, bn: 346, bp: 370 };
const MONO = 'JetBrains Mono,ui-monospace,monospace';
const xy = (h: Hole): [number, number] => [colX(h.col), ROWY[h.row]];
const OFF_Y = 430, OFF_W = 132, OFF_H = 70;

const holeSq = (x: number, y: number): string => '<rect x="' + (x - 2.6) + '" y="' + (y - 2.6) + '" width="5.2" height="5.2" rx="1.2" fill="#77715f"/>';
const pinDot = (x: number, y: number): string => '<circle cx="' + x + '" cy="' + y + '" r="2.4" fill="#c3c3c3"/>';
function tag(x: number, y: number, t: string): string {
  const w = t.length * 6.6 + 10;
  return '<g><rect x="' + (x - w / 2) + '" y="' + (y - 9) + '" width="' + w + '" height="16" rx="4" fill="#0a0a0a"/><text x="' + x + '" y="' + (y + 3) + '" text-anchor="middle" font-family="' + MONO + '" font-size="10" font-weight="600" fill="#fff">' + esc(t) + '</text></g>';
}
const label = (x: number, y: number, t: string): string => '<text x="' + x + '" y="' + y + '" text-anchor="middle" font-family="' + MONO + '" font-size="9.5" font-weight="700" fill="#3b382f">' + esc(t) + '</text>';
const holeName = (h: Hole): string => (isRail(h.row) ? (h.row.endsWith('p') ? '+' : '−') + ' rail' : h.row + h.col);

/** A two-legged part's body, drawn along the x axis around 0,0 and rotated into place. */
function body2(p: NetPart, len: number, kFirst: boolean): string {
  switch (p.kind) {
    case 'resistor': case 'ldr': case 'thermistor': {
      if (p.kind === 'ldr') return '<circle r="10" fill="#e9c46a" stroke="#b08d2b"/><path d="M-6 -3 l3 3 l3 -3 l3 3 l3 -3" fill="none" stroke="#8a5d00" stroke-width="1.4"/>';
      if (p.kind === 'thermistor') return '<circle r="7" fill="#2a9d4b" stroke="#1d6b33"/>';
      const b = p.ohms ? bands(p.ohms) ?? [] : [];
      const w = Math.min(44, Math.max(20, len - 14));
      let s = '<rect x="' + -w / 2 + '" y="-7" width="' + w + '" height="14" rx="7" fill="#e7d3a6" stroke="#b49a63"/>';
      const at = [-0.32, -0.18, -0.04, 0.27];
      at.forEach((o, k) => { if (b[k]) s += '<rect x="' + (o * w - 2) + '" y="-7" width="4" height="14" fill="' + BAND_HEX[b[k]] + '"/>'; });
      return s;
    }
    case 'led': {
      const fill = LED_HEX[p.colour ?? 'red'] ?? '#ff3b30', flat = kFirst ? -11.5 : 11.5;
      return '<circle r="13" fill="' + fill + '" opacity=".55"/><circle r="10" fill="' + fill + '" stroke="rgba(0,0,0,.28)"/><line x1="' + flat + '" y1="-9" x2="' + flat + '" y2="9" stroke="rgba(0,0,0,.45)" stroke-width="2"/><ellipse cx="-3" cy="-4" rx="3" ry="4.5" fill="rgba(255,255,255,.65)"/>';
    }
    case 'diode': case 'zener': {
      const sx = kFirst ? -12 : 8;
      return '<rect x="-16" y="-6" width="32" height="12" rx="3" fill="#1d1d1f"/><rect x="' + sx + '" y="-6" width="4" height="12" fill="#c8ccd2"/>';
    }
    case 'capacitor': return '<ellipse rx="9" ry="8" fill="#e3a64a" stroke="#a8742a"/>';
    case 'ecap': { const sx = kFirst ? -14 : 8; return '<rect x="-14" y="-10" width="28" height="20" rx="5" fill="#1d3557"/><rect x="' + sx + '" y="-10" width="6" height="20" fill="#a8b8d0"/>'; }
    case 'button': case 'switch': return '<rect x="-10" y="-10" width="20" height="20" rx="3" fill="#2f343b"/><circle r="6" fill="#596069"/>';
    case 'buzzer': return '<circle r="13" fill="#111"/><circle r="3" fill="#444"/>';
    default: return '<rect x="-12" y="-8" width="24" height="16" rx="3" fill="#596069"/>';
  }
}

function partSVG(n: Netlist, it: Extract<NetItem, { t: 'part' }>): string {
  const p = n.parts.find((x) => x.id === it.id);
  if (!p) return '';
  const pts = it.legs.map((l) => xy(l.hole));
  let s = '';
  if (it.legs.length === 3) {
    const [a, , c] = pts, mx = (a[0] + c[0]) / 2, y = a[1];
    pts.forEach(([x, yy]) => { s += '<line x1="' + x + '" y1="' + yy + '" x2="' + x + '" y2="' + (y - 14) + '" stroke="#a7a7a7" stroke-width="2"/>' + pinDot(x, yy); });
    if (p.kind === 'pot') s += '<rect x="' + (a[0] - 12) + '" y="' + (y - 40) + '" width="' + (c[0] - a[0] + 24) + '" height="28" rx="4" fill="#1f63c6"/><circle cx="' + mx + '" cy="' + (y - 26) + '" r="9" fill="#f1f1f1"/><line x1="' + mx + '" y1="' + (y - 34) + '" x2="' + mx + '" y2="' + (y - 26) + '" stroke="#444" stroke-width="2"/>';
    else if (p.kind === 'regulator') s += '<rect x="' + (a[0] - 12) + '" y="' + (y - 52) + '" width="' + (c[0] - a[0] + 24) + '" height="14" rx="2" fill="#b9bec6"/><rect x="' + (a[0] - 12) + '" y="' + (y - 40) + '" width="' + (c[0] - a[0] + 24) + '" height="26" rx="2" fill="#1d1d1f"/>';
    else s += '<path d="M' + (a[0] - 10) + ' ' + (y - 14) + ' L' + (c[0] + 10) + ' ' + (y - 14) + ' L' + (c[0] + 10) + ' ' + (y - 26) + ' Q' + mx + ' ' + (y - 46) + ' ' + (a[0] - 10) + ' ' + (y - 26) + ' Z" fill="#1d1d1f"/>';
    return s + label(mx, y - (p.kind === 'regulator' ? 58 : 50), p.id);
  }
  const [[x1, y1], [x2, y2]] = pts;
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, len = Math.hypot(x2 - x1, y2 - y1), ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const kFirst = (p.kind === 'led' || p.kind === 'diode' || p.kind === 'zener') ? it.legs[0].pin === 'K' : p.kind === 'ecap' ? it.legs[0].pin === '-' : false;
  s += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="#a7a7a7" stroke-width="2.2"/>';
  s += '<g transform="translate(' + mx + ' ' + my + ') rotate(' + num(ang, 1) + ')">' + body2(p, len, kFirst) + '</g>';
  s += pinDot(x1, y1) + pinDot(x2, y2);
  if (p.kind === 'led') { const an = it.legs.find((l) => l.pin === 'A')!, [ax, ay] = xy(an.hole); s += '<text x="' + (ax + (ax <= mx ? -12 : 12)) + '" y="' + (ay - 8) + '" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="13" fill="#0a0a0a">+</text>'; }
  return s + label(mx, my - 18, p.id);
}

function chipSVG(n: Netlist, it: Extract<NetItem, { t: 'chip' }>): string {
  const p = n.parts.find((x) => x.id === it.id)!, half = it.pins / 2;
  const x1 = colX(it.col) - 9, x2 = colX(it.col + half - 1) + 9, y1 = ROWY.e - 4, y2 = ROWY.f + 4;
  let s = '';
  for (let k = 0; k < half; k++) { const x = colX(it.col + k); s += '<rect x="' + (x - 2) + '" y="' + (ROWY.e - 2) + '" width="4" height="8" fill="#c3c3c3"/><rect x="' + (x - 2) + '" y="' + (ROWY.f - 6) + '" width="4" height="8" fill="#c3c3c3"/>'; }
  s += '<rect x="' + x1 + '" y="' + (y1 + 4) + '" width="' + (x2 - x1) + '" height="' + (y2 - y1 - 8) + '" rx="3" fill="#1d1d1f"/><path d="M' + x1 + ' ' + ((y1 + y2) / 2 - 6) + ' a6 6 0 0 1 0 12" fill="#3a3a3a"/>';
  s += '<text x="' + ((x1 + x2) / 2) + '" y="' + ((y1 + y2) / 2 + 4) + '" text-anchor="middle" font-family="' + MONO + '" font-size="10" font-weight="700" fill="#e8e8e8">' + esc(p.value || KINDS[p.kind].name) + '</text>';
  return s;
}

function wirePath(a: [number, number], b: [number, number], colour: string): string {
  const [x1, y1] = a, [x2, y2] = b, lift = 18 + Math.min(60, Math.abs(x2 - x1) * 0.18);
  const d = 'M' + x1 + ' ' + y1 + ' C' + x1 + ' ' + (Math.min(y1, y2) - lift) + ' ' + x2 + ' ' + (Math.min(y1, y2) - lift) + ' ' + x2 + ' ' + y2;
  const edge = colour === '#ffffff' ? '#9a9a9a' : colour;
  return '<path d="' + d + '" fill="none" stroke="' + edge + '" stroke-width="4.6" stroke-linecap="round"/><path d="' + d + '" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1.3"/>' + pinDot(x1, y1) + pinDot(x2, y2);
}

/** A lead from a part below the board, rising to its hole. */
function leadPath(a: [number, number], b: [number, number], colour: string): string {
  const [x1, y1] = a, [x2, y2] = b, rise = Math.max(40, (y1 - y2) * 0.45);
  const d = 'M' + x1 + ' ' + y1 + ' C' + x1 + ' ' + (y1 - rise) + ' ' + x2 + ' ' + (y2 + rise) + ' ' + x2 + ' ' + y2;
  const edge = colour === '#ffffff' ? '#9a9a9a' : colour;
  return '<path d="' + d + '" fill="none" stroke="' + edge + '" stroke-width="4.6" stroke-linecap="round" opacity=".92"/><path d="' + d + '" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1.3"/>' + pinDot(x2, y2);
}

/** Where each off-board part sits, and where its leads leave it. */
function offboardBoxes(n: Netlist, plan: NetPlan): Map<string, { x: number; y: number; w: number; h: number; pins: string[] }> {
  const boxes = new Map<string, { x: number; y: number; w: number; h: number; pins: string[] }>();
  let x = 90;
  for (const id of plan.offboard) {
    const p = n.parts.find((q) => q.id === id);
    if (!p || p.kind === 'battery') continue;
    const pins = plan.items.filter((it) => it.t === 'lead' && it.id === id).map((it) => (it as Extract<NetItem, { t: 'lead' }>).pin);
    const w = Math.max(OFF_W, pins.length * 26 + 30);
    boxes.set(id, { x, y: OFF_Y, w, h: OFF_H, pins });
    x += w + 24;
  }
  return boxes;
}

function offboardSVG(n: Netlist, id: string, box: { x: number; y: number; w: number; h: number; pins: string[] }): string {
  const p = n.parts.find((q) => q.id === id)!;
  const fill = p.kind === 'board' ? (p.board === 'arduino' ? '#1b6aa5' : '#2a7a3b') : p.kind === 'servo' ? '#1f63c6' : p.kind === 'motor' ? '#6b7079' : '#3b3f46';
  const name = p.kind === 'board' ? (BOARDS[p.board ?? 'other'].name === 'board' ? p.value || p.id : BOARDS[p.board ?? 'other'].name) : (p.value || KINDS[p.kind].name);
  let s = '<rect x="' + box.x + '" y="' + box.y + '" width="' + box.w + '" height="' + box.h + '" rx="10" fill="' + fill + '"/>';
  s += '<text x="' + (box.x + box.w / 2) + '" y="' + (box.y + box.h / 2 + 10) + '" text-anchor="middle" font-family="Figtree,Arial,sans-serif" font-weight="800" font-size="13" fill="#fff">' + esc(name.slice(0, 22)) + '</text>';
  box.pins.forEach((pin, i) => {
    const px = box.x + 16 + i * ((box.w - 32) / Math.max(1, box.pins.length - 1 || 1));
    s += '<text x="' + px + '" y="' + (box.y + 14) + '" text-anchor="middle" font-family="' + MONO + '" font-size="8.5" fill="#fff">' + esc(pin.slice(0, 7)) + '</text>';
  });
  return s;
}
const anchorOf = (box: { x: number; y: number; w: number; pins: string[] }, pin: string): [number, number] => {
  const i = Math.max(0, box.pins.indexOf(pin));
  return [box.x + 16 + i * ((box.w - 32) / Math.max(1, box.pins.length - 1 || 1)), box.y + 2];
};

function bounds(it: NetItem, boxes: ReturnType<typeof offboardBoxes>): { box: [number, number, number, number]; marks: string } {
  const holes: Hole[] = it.t === 'part' ? it.legs.map((l) => l.hole) : it.t === 'jump' ? [it.a, it.b] : it.t === 'lead' ? [it.hole] : [{ row: 'f', col: it.col }, { row: 'e', col: it.col }];
  const ps = holes.map(xy);
  if (it.t === 'lead') { const b = boxes.get(it.id); if (b) ps.push(anchorOf(b, it.pin)); else ps.push([30, 220]); }
  const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
  const box: [number, number, number, number] = [Math.min(...xs) - 18, Math.min(...ys) - 22, Math.max(...xs) - Math.min(...xs) + 36, Math.max(...ys) - Math.min(...ys) + 40];
  const marks = holes.map((h) => { const [x, y] = xy(h); return '<circle cx="' + x + '" cy="' + y + '" r="7" fill="none" stroke="#0a0a0a" stroke-width="2"/>' + tag(x, y + 22, holeName(h)); }).join('');
  return { box, marks };
}

export interface BoardRender { inner: string; viewBox: string; label: string }

export function netBoardSVG(n: Netlist, plan: NetPlan, step: number, showAll: boolean, locked: boolean): BoardRender {
  const cols = plan.cols, boxes = offboardBoxes(n, plan);
  const offW = [...boxes.values()].reduce((m, b) => Math.max(m, b.x + b.w), 0);
  const W = Math.max(colX(cols) + 40, offW + 20), H = boxes.size ? OFF_Y + OFF_H + 20 : 400;
  let s = '<rect x="78" y="22" width="' + (colX(cols) + 30 - 78) + '" height="372" rx="10" fill="#f6f4ee" stroke="#d7d1c1"/>';
  const L = colX(1) - 10, R = colX(cols) + 10;
  s += '<line x1="' + L + '" y1="34" x2="' + R + '" y2="34" stroke="#d62828" stroke-width="2"/><line x1="' + L + '" y1="78" x2="' + R + '" y2="78" stroke="#1f63c6" stroke-width="2"/>';
  s += '<line x1="' + L + '" y1="334" x2="' + R + '" y2="334" stroke="#1f63c6" stroke-width="2"/><line x1="' + L + '" y1="382" x2="' + R + '" y2="382" stroke="#d62828" stroke-width="2"/>';
  s += '<text x="92" y="51" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="14" fill="#d62828">+</text><text x="92" y="71" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="16" fill="#1f63c6">−</text>';
  s += '<text x="92" y="351" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="16" fill="#1f63c6">−</text><text x="92" y="375" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="14" fill="#d62828">+</text>';
  s += '<rect x="78" y="206" width="' + (colX(cols) + 30 - 78) + '" height="20" fill="#ebe6da"/>';
  for (let k = 1; k <= cols; k++) { const x = colX(k); s += holeSq(x, 46) + holeSq(x, 66) + holeSq(x, 346) + holeSq(x, 370); for (const r of 'abcdefghij') s += holeSq(x, ROWY[r]); }
  for (const r of 'abcdefghij') s += '<text x="' + (X0 - 17) + '" y="' + (ROWY[r] + 3.5) + '" text-anchor="middle" font-family="' + MONO + '" font-size="9.5" fill="#8a8473">' + r + '</text>';
  for (let k = 1; k <= cols; k++) if (k === 1 || k % 5 === 0) s += '<text x="' + colX(k) + '" y="99" text-anchor="middle" font-family="' + MONO + '" font-size="9.5" fill="#8a8473">' + k + '</text>';
  const bat = n.parts.find((p) => p.kind === 'battery');
  if (bat && plan.offboard.includes(bat.id)) {
    s += '<rect x="12" y="179" width="50" height="88" rx="7" fill="#26303f"/><rect x="12" y="200" width="50" height="22" fill="#e8e3d3"/><text x="37" y="216" text-anchor="middle" font-family="Figtree,Arial,sans-serif" font-weight="900" font-size="14" fill="#0a0a0a">' + esc(num(bat.volts ?? n.volts, 1) + 'V') + '</text><rect x="18" y="171" width="14" height="9" rx="2" fill="#c8ccd2"/><rect x="42" y="171" width="14" height="9" rx="2" fill="#c8ccd2"/>';
  }
  for (const [id, box] of boxes) s += offboardSVG(n, id, box);
  let under = '', body = '', over = '';
  if (!locked) plan.items.forEach((it, i) => {
    const cur = i === step, future = step >= 0 && i > step;
    if (future && !showAll) return;
    if (cur) { const b = bounds(it, boxes); under += '<rect class="hl" x="' + b.box[0] + '" y="' + b.box[1] + '" width="' + b.box[2] + '" height="' + b.box[3] + '" rx="9" fill="#b7c6f3"/>'; over += b.marks; }
    let g = '';
    if (it.t === 'part') g = partSVG(n, it);
    else if (it.t === 'chip') g = chipSVG(n, it);
    else if (it.t === 'jump') g = wirePath(xy(it.a), xy(it.b), it.colour);
    else {
      const box = boxes.get(it.id), to = xy(it.hole);
      const from: [number, number] = box ? anchorOf(box, it.pin) : it.pin === '+' ? [25, 171] : [49, 171];
      g = box ? leadPath(from, to, it.colour) : wirePath(from, to, it.colour);
    }
    body += '<g opacity="' + (future ? 0.3 : 1) + '">' + g + '</g>';
  });
  s += under + body + over;
  const steps = plan.items.length;
  return { inner: s, viewBox: '0 0 ' + W + ' ' + H, label: locked ? 'Breadboard, empty until the safety check passes' : 'Breadboard layout, step ' + (step + 1) + ' of ' + steps };
}

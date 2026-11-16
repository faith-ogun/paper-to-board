/* The breadboard, drawn as SVG from the plan. Real colours in both themes: it is a physical object. */
import type { Circuit, Plan, PlanItem } from '../engine/types';
import { bands, BAND_HEX, LED_HEX, num } from '../engine/units';
import { esc } from './dom';

const PITCH = 20, X0 = 110;
const colX = (c: number): number => X0 + (c - 1) * PITCH;
const ROWY: Record<string, number> = { a: 112, b: 132, c: 152, d: 172, e: 192, f: 238, g: 258, h: 278, i: 298, j: 318 };
const RAIL: Record<'+' | '-', number> = { '+': 46, '-': 66 };
const MONO = 'JetBrains Mono,ui-monospace,monospace';

const holeSq = (x: number, y: number): string => '<rect x="' + (x - 2.6) + '" y="' + (y - 2.6) + '" width="5.2" height="5.2" rx="1.2" fill="#77715f"/>';
function tag(x: number, y: number, t: string): string {
  const w = t.length * 6.6 + 10;
  return '<g><rect x="' + (x - w / 2) + '" y="' + (y - 9) + '" width="' + w + '" height="16" rx="4" fill="#0a0a0a"/><text x="' + x + '" y="' + (y + 3) + '" text-anchor="middle" font-family="' + MONO + '" font-size="10" font-weight="600" fill="#fff">' + esc(t) + '</text></g>';
}
const ring = (x: number, y: number): string => '<circle cx="' + x + '" cy="' + y + '" r="7" fill="none" stroke="#0a0a0a" stroke-width="2"/>';

function itemSVG(it: PlanItem, c: Circuit): string {
  if (it.t === 'wire') {
    const x = colX(it.col), y1 = RAIL[it.pol], y2 = ROWY.a, col = it.pol === '+' ? '#d62828' : '#22262c';
    const d = 'M' + x + ' ' + y1 + ' C' + (x - 18) + ' ' + (y1 + 14) + ' ' + (x - 18) + ' ' + (y2 - 14) + ' ' + x + ' ' + y2;
    return '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="5" stroke-linecap="round"/><path d="' + d + '" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1.3"/><circle cx="' + x + '" cy="' + y1 + '" r="2.6" fill="#c3c3c3"/><circle cx="' + x + '" cy="' + y2 + '" r="2.6" fill="#c3c3c3"/>';
  }
  if (it.t === 'battery') {
    const v = esc(num(c.volts, 1) + 'V');
    return '<path d="M26 176C26 112 66 46 ' + colX(1) + ' 46" fill="none" stroke="#d62828" stroke-width="3.2" stroke-linecap="round"/><path d="M50 176C50 124 78 66 ' + colX(1) + ' 66" fill="none" stroke="#22262c" stroke-width="3.2" stroke-linecap="round"/>' +
      '<rect x="18" y="171" width="14" height="9" rx="2" fill="#c8ccd2"/><rect x="42" y="171" width="14" height="9" rx="2" fill="#c8ccd2"/><rect x="12" y="179" width="50" height="88" rx="7" fill="#26303f"/><rect x="12" y="200" width="50" height="22" fill="#e8e3d3"/><text x="37" y="216" text-anchor="middle" font-family="Figtree,Arial,sans-serif" font-weight="900" font-size="14" fill="#0a0a0a">' + v + '</text><text x="25" y="196" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="12" fill="#fff">+</text>';
  }
  const y = ROWY[it.row], x1 = colX(it.c1), x2 = colX(it.c2), xm = (x1 + x2) / 2;
  if (it.t === 'resistor') {
    const b = bands(it.p.ohms) ?? [];
    let s = '<line x1="' + x1 + '" y1="' + y + '" x2="' + x2 + '" y2="' + y + '" stroke="#a7a7a7" stroke-width="2.2"/><rect x="' + (xm - 22) + '" y="' + (y - 7) + '" width="44" height="14" rx="7" fill="#e7d3a6" stroke="#b49a63"/>';
    [-14, -8, -2, 12].forEach((o, k) => { if (b[k]) s += '<rect x="' + (xm + o - 2) + '" y="' + (y - 7) + '" width="4" height="14" fill="' + BAND_HEX[b[k]] + '"/>'; });
    return s + '<circle cx="' + x1 + '" cy="' + y + '" r="2.4" fill="#c3c3c3"/><circle cx="' + x2 + '" cy="' + y + '" r="2.4" fill="#c3c3c3"/>';
  }
  if (it.t === 'led') {
    const fill = LED_HEX[it.p.colour] ?? '#ff3b30', ax = it.p.forward ? x1 : x2, kx = it.p.forward ? x2 : x1, flatX = kx > ax ? xm + 11.5 : xm - 11.5;
    return '<circle cx="' + xm + '" cy="' + y + '" r="13" fill="' + fill + '" opacity=".55"/><circle cx="' + xm + '" cy="' + y + '" r="10" fill="' + fill + '" stroke="rgba(0,0,0,.28)"/>' +
      '<line x1="' + flatX + '" y1="' + (y - 9) + '" x2="' + flatX + '" y2="' + (y + 9) + '" stroke="rgba(0,0,0,.45)" stroke-width="2"/>' +
      '<ellipse cx="' + (xm - 3) + '" cy="' + (y - 4) + '" rx="3" ry="4.5" fill="rgba(255,255,255,.65)"/>' +
      '<text x="' + (ax < kx ? ax - 17 : ax + 17) + '" y="' + (y + 5) + '" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="14" fill="#0a0a0a">+</text>';
  }
  return '<line x1="' + x1 + '" y1="' + y + '" x2="' + x2 + '" y2="' + y + '" stroke="#a7a7a7" stroke-width="2.2"/><rect x="' + (xm - 10) + '" y="' + (y - 10) + '" width="20" height="20" rx="3" fill="#2f343b"/><circle cx="' + xm + '" cy="' + y + '" r="6" fill="#596069"/>';
}

function highlight(it: PlanItem): { under: string; over: string } {
  let box: [number, number, number, number], marks = '';
  if (it.t === 'wire') {
    const x = colX(it.col);
    box = [x - 26, RAIL['+'] - 12, 40, ROWY.a - RAIL['+'] + 24];
    marks = ring(x, RAIL[it.pol]) + ring(x, ROWY.a) + tag(x + 34, RAIL[it.pol], it.pol === '+' ? '+ rail' : '− rail') + tag(x + 24, ROWY.a + 2, 'a' + it.col);
  } else if (it.t === 'battery') {
    box = [6, 32, colX(1) - 6 + 10, 242];
  } else {
    const y = ROWY[it.row], x1 = colX(it.c1), x2 = colX(it.c2);
    box = [x1 - 16, y - 18, x2 - x1 + 32, 36];
    marks = x2 - x1 < 50 ? tag((x1 + x2) / 2, y + 28, it.row + it.c1 + ' · ' + it.row + it.c2) : ring(x1, y) + ring(x2, y) + tag(x1, y + 24, it.row + it.c1) + tag(x2, y + 24, it.row + it.c2);
  }
  return { under: '<rect class="hl" x="' + box[0] + '" y="' + box[1] + '" width="' + box[2] + '" height="' + box[3] + '" rx="9" fill="#b7c6f3"/>', over: marks };
}

export interface BoardRender { inner: string; viewBox: string; label: string }

export function boardSVG(plan: Plan, c: Circuit, step: number, showAll: boolean, locked: boolean): BoardRender {
  const maxCol = Math.min(30, Math.max(plan.maxCol + 5, 15)), W = colX(maxCol) + 22;
  let s = '<defs><linearGradient id="fade" x1="0" x2="1"><stop offset="0" style="stop-color:var(--cream);stop-opacity:0"/><stop offset="1" style="stop-color:var(--cream);stop-opacity:1"/></linearGradient></defs>';
  s += '<rect x="78" y="22" width="' + (colX(30) + 30 - 78) + '" height="372" rx="10" fill="#f6f4ee" stroke="#d7d1c1"/>';
  s += '<line x1="' + (colX(1) - 10) + '" y1="34" x2="' + (colX(30) + 10) + '" y2="34" stroke="#d62828" stroke-width="2"/><line x1="' + (colX(1) - 10) + '" y1="78" x2="' + (colX(30) + 10) + '" y2="78" stroke="#1f63c6" stroke-width="2"/>';
  s += '<line x1="' + (colX(1) - 10) + '" y1="334" x2="' + (colX(30) + 10) + '" y2="334" stroke="#1f63c6" stroke-width="2"/><line x1="' + (colX(1) - 10) + '" y1="382" x2="' + (colX(30) + 10) + '" y2="382" stroke="#d62828" stroke-width="2"/>';
  s += '<text x="92" y="51" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="14" fill="#d62828">+</text><text x="92" y="71" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="16" fill="#1f63c6">−</text>';
  s += '<rect x="78" y="206" width="' + (colX(30) + 30 - 78) + '" height="20" fill="#ebe6da"/>';
  for (let k = 1; k <= 30; k++) { const x = colX(k); s += holeSq(x, 46) + holeSq(x, 66) + holeSq(x, 346) + holeSq(x, 370); for (const r in ROWY) s += holeSq(x, ROWY[r]); }
  for (const r in ROWY) s += '<text x="' + (X0 - 17) + '" y="' + (ROWY[r] + 3.5) + '" text-anchor="middle" font-family="' + MONO + '" font-size="9.5" fill="#8a8473">' + r + '</text>';
  const used = new Set<number>();
  plan.items.forEach((it) => { if (it.t === 'wire') used.add(it.col); else if (it.t !== 'battery') { used.add(it.c1); used.add(it.c2); } });
  for (let k = 1; k <= 30; k++) if (k === 1 || k % 5 === 0 || used.has(k)) s += '<text x="' + colX(k) + '" y="99" text-anchor="middle" font-family="' + MONO + '" font-size="9.5" fill="' + (used.has(k) ? '#3b382f' : '#8a8473') + '" font-weight="' + (used.has(k) ? 700 : 400) + '">' + k + '</text>';
  let under = '', body = '', over = '';
  if (!locked) plan.items.forEach((it, i) => {
    const cur = i === step, future = i > step;
    if (future && !showAll) return;
    if (cur) { const h = highlight(it); under += h.under; over += h.over; }
    body += '<g opacity="' + (future ? 0.3 : 1) + '">' + itemSVG(it, c) + '</g>';
  });
  s += under + body + over + '<rect x="' + (W - 30) + '" y="0" width="30" height="400" fill="url(#fade)"/>';
  return { inner: s, viewBox: '0 0 ' + W + ' 400', label: locked ? 'Breadboard, empty until the safety check passes' : 'Breadboard layout, step ' + (step + 1) + ' of ' + plan.items.length };
}

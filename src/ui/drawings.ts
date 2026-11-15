/* The four example drawings: one renderer, four kinds of paper. Each is a real SVG that can also be
   rendered to a PNG and sent to the model, so the examples double as a warm-up test. */
import type { Circuit, Part } from '../engine/types';
import { esc } from './dom';
import { fmtOhms, shortOhms, num } from '../engine/units';

type StyleName = 'biro' | 'whiteboard' | 'textbook' | 'screen';
interface Style { ink: string; w: number; font: string; fs: number; wobble: number; label: string; iec: boolean; paper: string; numbered?: boolean }

export interface Example extends Circuit {
  id: string;
  style: StyleName;
  title: string;
  sub: string;
  alt: string;
  seed?: number;
  note?: string;
  caption?: string;
  file?: string;
}

const STYLES: Record<StyleName, Style> = {
  biro: { ink: '#1f3c9e', w: 2.3, font: "'Caveat','Comic Sans MS',cursive", fs: 23, wobble: 2.4, label: '#1f3c9e', iec: false, paper: '#fdfdf7' },
  whiteboard: { ink: '#15191e', w: 3.8, font: "'Caveat','Comic Sans MS',cursive", fs: 25, wobble: 3.2, label: '#16794a', iec: true, paper: '#f7f8f6' },
  textbook: { ink: '#111111', w: 1.7, font: "Georgia,'Times New Roman',serif", fs: 13.5, wobble: 0, label: '#111111', iec: true, paper: '#fbfaf6', numbered: true },
  screen: { ink: '#dce3ea', w: 1.8, font: "'JetBrains Mono',ui-monospace,Menlo,monospace", fs: 12, wobble: 0, label: '#9fd3ff', iec: false, paper: '#1d2127', numbered: true },
};
const SLOTS: Record<number, [number, number, number][]> = {
  1: [[200, 60, 0]],
  2: [[140, 60, 0], [260, 60, 0]],
  3: [[140, 60, 0], [260, 60, 0], [340, 135, 90]],
  4: [[140, 60, 0], [260, 60, 0], [340, 135, 90], [260, 210, 180]],
  5: [[140, 60, 0], [260, 60, 0], [340, 135, 90], [260, 210, 180], [140, 210, 180]],
};

function symbol(p: Part, st: Style): string {
  if (p.kind === 'resistor') return st.iec ? '<path d="M-30 0H-18M18 0H30"/><rect x="-18" y="-7.5" width="36" height="15"/>' : '<path d="M-30 0H-18L-15 -8L-9 8L-3 -8L3 8L9 -8L15 8L18 0H30"/>';
  if (p.kind === 'led') {
    const body = '<path d="M-30 0H-9M9 0H30"/><path d="M-9 -10L-9 10L9 0Z"/><path d="M9 -10V10"/><path d="M1 -13L9 -22M9 -22L4 -21.5M9 -22L8.5 -17"/><path d="M8 -9L16 -18M16 -18L11 -17.5M16 -18L15.5 -13"/>';
    return p.forward ? body : '<g transform="rotate(180)">' + body + '</g>';
  }
  return '<path d="M-30 0H-12M12 0H30"/><circle cx="-12" cy="0" r="2.6"/><circle cx="12" cy="0" r="2.6"/><path d="M-13 -9H13M0 -9V-17M-6 -17H6"/>';
}

function label(p: Part, st: Style, n: number): string {
  if (st.numbered) {
    if (p.kind === 'resistor') return 'R' + n + '  ' + (st === STYLES.screen ? shortOhms(p.ohms) : fmtOhms(p.ohms));
    if (p.kind === 'led') return 'D' + n + '  ' + p.colour;
    return 'S' + n;
  }
  if (p.kind === 'resistor') return shortOhms(p.ohms) + (p.ohms < 1000 ? 'Ω' : '');
  if (p.kind === 'led') return st === STYLES.whiteboard ? 'LED (' + p.colour + ')' : p.colour + ' LED';
  return 'push';
}

let uid = 0;

export function drawingSVG(spec: Example): string {
  const st = STYLES[spec.style], id = 'd' + uid++, W = 400, Hh = 270;
  let bg = '', defs = '';
  if (spec.style === 'biro') {
    bg = '<rect width="400" height="270" fill="' + st.paper + '"/>';
    for (let y = 30; y < 270; y += 24) bg += '<line x1="0" y1="' + y + '" x2="400" y2="' + y + '" stroke="#bcd5ef" stroke-width="1"/>';
    bg += '<line x1="34" y1="0" x2="34" y2="270" stroke="#e7a3a3" stroke-width="1.2"/>';
  } else if (spec.style === 'whiteboard') {
    defs += '<linearGradient id="g' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#f1f3f1"/><stop offset="1" stop-color="#e6e9e6"/></linearGradient>';
    bg = '<rect width="400" height="270" fill="url(#g' + id + ')"/><path d="M250 0L330 0L170 270L90 270Z" fill="#ffffff" opacity=".45"/>';
  } else if (spec.style === 'textbook') {
    bg = '<rect width="400" height="270" fill="' + st.paper + '"/>';
  } else {
    defs += '<pattern id="p' + id + '" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".9" fill="#3a414b"/></pattern>';
    bg = '<rect width="400" height="270" fill="' + st.paper + '"/><rect width="400" height="270" fill="url(#p' + id + ')"/><rect width="400" height="22" fill="#2a2f37"/><circle cx="12" cy="11" r="4" fill="#ff5f57"/><circle cx="25" cy="11" r="4" fill="#febc2e"/><circle cx="38" cy="11" r="4" fill="#28c840"/><text x="200" y="15" text-anchor="middle" font-family="' + st.font + '" font-size="10" fill="#9aa4b1">' + esc(spec.file ?? 'circuit.png') + '</text>';
  }
  if (st.wobble) defs += '<filter id="f' + id + '" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="' + (spec.seed ?? 3) + '" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="' + st.wobble + '" xChannelSelector="R" yChannelSelector="G"/></filter>';
  let g = '<path d="M60 128V60H340V210H60V142"/>';
  g += '<path d="M42 128H78"/><path d="M51 142H69" stroke-width="' + st.w * 2.3 + '"/>';
  const slots = SLOTS[Math.min(spec.chain.length, 5)] ?? [];
  const counters: Record<Part['kind'], number> = { resistor: 0, led: 0, button: 0 };
  let texts = '';
  spec.chain.slice(0, 5).forEach((p, i) => {
    const [x, y, a] = slots[i];
    counters[p.kind]++;
    g += '<g transform="translate(' + x + ' ' + y + ') rotate(' + a + ')"><line x1="-30" y1="0" x2="30" y2="0" stroke="' + st.paper + '" stroke-width="' + (st.w + 9) + '"/>' + symbol(p, st) + '</g>';
    const t = esc(label(p, st, counters[p.kind]));
    if (a === 0) texts += '<text x="' + x + '" y="' + (y - 24) + '" text-anchor="middle">' + t + '</text>';
    else if (a === 90) texts += '<text x="' + (x - 20) + '" y="' + (y + 5) + '" text-anchor="end">' + t + '</text>';
    else texts += '<text x="' + x + '" y="' + (y + 34) + '" text-anchor="middle">' + t + '</text>';
  });
  texts += '<text x="' + (st.numbered ? 20 : 26) + '" y="' + (st.numbered ? 138 : 140) + '" text-anchor="middle">' + (st.numbered ? (st === STYLES.screen ? 'V1' : 'B1') : '') + '</text>';
  texts += '<text x="28" y="' + (st.numbered ? 154 : 150) + '" text-anchor="middle">' + esc(num(spec.volts, 1) + (st.numbered ? ' V' : 'V')) + '</text>';
  texts += '<text x="86" y="124" text-anchor="middle" font-size="' + Math.round(st.fs * 0.8) + '">+</text>';
  if (spec.note) texts += '<text x="' + (spec.style === 'whiteboard' ? 200 : 360) + '" y="' + (spec.style === 'whiteboard' ? 146 : 26) + '" text-anchor="middle" transform="rotate(' + (spec.style === 'whiteboard' ? -5 : 0) + ' 200 146)" fill="' + (spec.style === 'whiteboard' ? '#c0392b' : st.label) + '">' + esc(spec.note) + '</text>';
  let capt = '';
  if (spec.caption) capt = '<text x="200" y="254" text-anchor="middle" font-family="' + st.font + '" font-size="12" font-style="italic" fill="#333">' + esc(spec.caption) + '</text>';
  const f = st.wobble ? ' filter="url(#f' + id + ')"' : '';
  return '<svg viewBox="0 0 ' + W + ' ' + Hh + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + esc(spec.alt) + '"><defs>' + defs + '</defs>' + bg +
    '<g' + f + '><g fill="none" stroke="' + st.ink + '" stroke-width="' + st.w + '" stroke-linecap="round" stroke-linejoin="round">' + g + '</g>' +
    '<g font-family="' + st.font + '" font-size="' + st.fs + '" fill="' + st.label + '">' + texts + '</g></g>' + capt + '</svg>';
}

export const EXAMPLES: Example[] = [
  { id: 'biro', style: 'biro', title: 'Biro sketch', sub: 'Exam practice', seed: 4, note: 'Q3 (b)', volts: 9,
    chain: [{ kind: 'resistor', ohms: 390 }, { kind: 'led', colour: 'red', forward: true }],
    alt: 'Hand-drawn in blue biro on lined paper: a 9 V battery, a 390 ohm resistor and a red LED in one loop' },
  { id: 'whiteboard', style: 'whiteboard', title: 'Whiteboard', sub: 'From a class', seed: 7, note: 'will this work??', volts: 9,
    chain: [{ kind: 'led', colour: 'red', forward: true }],
    alt: 'Marker on a whiteboard: a 9 V battery and a red LED, with no resistor, and the note "will this work??"' },
  { id: 'textbook', style: 'textbook', title: 'Textbook figure', sub: 'Two LEDs in series', volts: 9, caption: 'Fig. 4.2  Two LEDs in series share one current-limiting resistor',
    chain: [{ kind: 'resistor', ohms: 270 }, { kind: 'led', colour: 'red', forward: true }, { kind: 'led', colour: 'green', forward: true }],
    alt: 'A printed textbook figure: 9 V battery, 270 ohm resistor, red LED and green LED in series' },
  { id: 'screen', style: 'screen', title: 'Forum screenshot', sub: 'Blue LED, 1 kΩ', volts: 9, file: 'circuit.png',
    chain: [{ kind: 'resistor', ohms: 1000 }, { kind: 'led', colour: 'blue', forward: true }],
    alt: 'A screenshot from a circuit simulator: 9 V source, 1 kilo-ohm resistor and a blue LED' },
];

/** Renders a drawing's SVG to a PNG the model can read, the way a photo of it would arrive. */
export async function svgToPngBlob(svg: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = 1000; cv.height = 675;
    const g = cv.getContext('2d');
    if (!g) throw new Error('No canvas');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
    return await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Could not render the drawing'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

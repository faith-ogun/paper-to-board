/* The drawing surface: a canvas you draw on with a mouse, trackpad, finger or pen, a label tool for
   values that are hard to write by hand, and an export as the PNG the model reads. The on-screen
   canvas is transparent over CSS ruled paper; the export is composited onto plain white so the model
   sees only the ink. */
import { SketchModel, SKETCH_W, SKETCH_H, toSketch, thin, type Point } from '../sketch/model';

export type Tool = 'pen' | 'label' | 'erase';

/** Biro blue, the same ink as the biro example. Thick, so the model still sees it after Chrome shrinks the picture. */
export const INK = '#1f3c9e';
const PEN_W = 7;
const ERASE_W = 44;
// Big, because Chrome shrinks every picture to one size before the model sees it, and small digits go first.
const LABEL_PX = 66;
const LABEL_FONT = "'Caveat', 'Comic Sans MS', cursive";

const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

function inkStyle(g: CanvasRenderingContext2D, erase: boolean): void {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = erase ? ERASE_W : PEN_W;
  g.strokeStyle = INK;
  g.fillStyle = INK;
  g.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
}

/** A whole stroke, smoothed: straight to the first midpoint, a curve through each point, straight to the end. */
function strokePath(g: CanvasRenderingContext2D, pts: Point[], erase: boolean): void {
  g.save();
  inkStyle(g, erase);
  if (pts.length === 1) {
    g.beginPath();
    g.arc(pts[0][0], pts[0][1], g.lineWidth / 2, 0, Math.PI * 2);
    g.fill();
  } else {
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    const m0 = mid(pts[0], pts[1]);
    g.lineTo(m0[0], m0[1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const m = mid(pts[i], pts[i + 1]);
      g.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
    }
    const l = pts[pts.length - 1];
    g.lineTo(l[0], l[1]);
    g.stroke();
  }
  g.restore();
}

/** Only the newest piece of a stroke in progress, so drawing stays cheap however long the stroke gets. */
function strokeTail(g: CanvasRenderingContext2D, pts: Point[], erase: boolean): void {
  const n = pts.length;
  g.save();
  inkStyle(g, erase);
  g.beginPath();
  if (n === 1) {
    g.arc(pts[0][0], pts[0][1], g.lineWidth / 2, 0, Math.PI * 2);
    g.fill();
  } else if (n === 2) {
    const m = mid(pts[0], pts[1]);
    g.moveTo(pts[0][0], pts[0][1]);
    g.lineTo(m[0], m[1]);
    g.stroke();
  } else {
    const a = mid(pts[n - 3], pts[n - 2]), b = mid(pts[n - 2], pts[n - 1]);
    g.moveTo(a[0], a[1]);
    g.quadraticCurveTo(pts[n - 2][0], pts[n - 2][1], b[0], b[1]);
    g.stroke();
  }
  g.restore();
}

export class SketchView {
  readonly model = new SketchModel();
  tool: Tool = 'pen';
  /** True from pen down to pen up. The live loop waits while this is true. */
  drawing = false;
  /** Called after every committed change with the new version. */
  onChange: (version: number) => void = () => {};
  onStrokeStart: () => void = () => {};

  private readonly g: CanvasRenderingContext2D;
  private cur: Point[] | null = null;
  private pointerId: number | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly label: HTMLInputElement) {
    const k = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(SKETCH_W * k);
    canvas.height = Math.round(SKETCH_H * k);
    const g = canvas.getContext('2d');
    if (!g) throw new Error('No canvas');
    this.g = g;
    g.setTransform(k, 0, 0, k, 0, 0);
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    label.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.commitLabel(); }
      if (e.key === 'Escape') { e.preventDefault(); this.closeLabel(); }
    });
    label.addEventListener('blur', () => this.commitLabel());
    // Labels use the handwriting font; redraw once it has arrived so the first label is not in a fallback face.
    if (typeof document.fonts?.load === 'function') void document.fonts.load('700 ' + LABEL_PX + 'px Caveat').then(() => this.redraw(), () => undefined);
  }

  setTool(t: Tool): void {
    this.commitLabel();
    this.tool = t;
  }
  undo(): void {
    this.closeLabel();
    if (this.model.undo()) { this.redraw(); this.onChange(this.model.version); }
  }
  clear(): void {
    this.closeLabel();
    if (this.model.clear()) { this.redraw(); this.onChange(this.model.version); }
  }

  redraw(): void {
    const g = this.g;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.restore();
    for (const it of this.model.items) {
      if (it.kind === 'label') this.drawLabel(it.x, it.y, it.text);
      else strokePath(g, it.pts, it.kind === 'erase');
    }
  }

  /** The picture the model reads, `width` pixels across: the ink on plain white, or on ruled paper.
      The cloud gets ruled paper: on Faith's sketch of two LEDs in series (29 Nov 2026), Gemini 3.8
      Flash read the LEDs' direction right 24 times in 24 on ruled paper, in 2 to 3 s, but only about
      half the time on plain white, and slowly. */
  async toPng(width = SKETCH_W, ruled = false): Promise<Blob> {
    const cv = document.createElement('canvas');
    const k = width / SKETCH_W;
    cv.width = Math.max(1, Math.round(SKETCH_W * k));
    cv.height = Math.max(1, Math.round(SKETCH_H * k));
    const g = cv.getContext('2d');
    if (!g) throw new Error('No canvas');
    g.fillStyle = ruled ? '#FAFAF6' : '#fff';
    g.fillRect(0, 0, cv.width, cv.height);
    if (ruled) {
      g.strokeStyle = '#CFD8F0'; g.lineWidth = 2 * k;
      for (let y = 48; y < SKETCH_H; y += 50) { g.beginPath(); g.moveTo(0, y * k); g.lineTo(cv.width, y * k); g.stroke(); }
      g.strokeStyle = '#ECAAA5';
      g.beginPath(); g.moveTo(62 * k, 0); g.lineTo(62 * k, cv.height); g.stroke();
    }
    g.drawImage(this.canvas, 0, 0, cv.width, cv.height);
    return new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Could not export the sketch'))), 'image/png'));
  }

  private drawLabel(x: number, y: number, text: string): void {
    const g = this.g;
    g.save();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = INK;
    g.font = '700 ' + LABEL_PX + 'px ' + LABEL_FONT;
    g.textBaseline = 'alphabetic';
    g.fillText(text, x, y);
    g.restore();
  }

  private pt(e: PointerEvent): Point { return toSketch(this.canvas.getBoundingClientRect(), e.clientX, e.clientY); }

  private down(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.cur) return;
    const p = this.pt(e);
    if (this.tool === 'label') { this.openLabel(p); return; }
    this.commitLabel();
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* capture is a nicety */ }
    this.pointerId = e.pointerId;
    this.cur = [p];
    this.drawing = true;
    this.onStrokeStart();
    strokeTail(this.g, this.cur, this.tool === 'erase');
  }
  private move(e: PointerEvent): void {
    if (!this.cur || e.pointerId !== this.pointerId) return;
    const p = this.pt(e), l = this.cur[this.cur.length - 1];
    if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 1.5) return;
    this.cur.push(p);
    strokeTail(this.g, this.cur, this.tool === 'erase');
  }
  private up(e: PointerEvent): void {
    if (!this.cur || e.pointerId !== this.pointerId) return;
    try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    const pts = thin(this.cur);
    this.cur = null;
    this.pointerId = null;
    this.drawing = false;
    if (this.model.add({ kind: this.tool === 'erase' ? 'erase' : 'pen', pts })) {
      this.redraw();
      this.onChange(this.model.version);
    }
  }

  private openLabel(p: Point): void {
    this.commitLabel();
    const rect = this.canvas.getBoundingClientRect(), s = rect.width / SKETCH_W;
    const el = this.label;
    el.hidden = false;
    el.value = '';
    el.style.left = p[0] * s + 'px';
    el.style.top = (p[1] - LABEL_PX * 0.78) * s + 'px';
    el.style.fontSize = LABEL_PX * s + 'px';
    el.dataset.x = String(p[0]);
    el.dataset.y = String(p[1]);
    el.focus();
  }
  private commitLabel(): void {
    const el = this.label;
    if (el.hidden) return;
    const text = el.value, x = Number(el.dataset.x), y = Number(el.dataset.y);
    this.closeLabel();
    if (this.model.add({ kind: 'label', x, y, text })) {
      this.redraw();
      this.onChange(this.model.version);
    }
  }
  private closeLabel(): void {
    this.label.hidden = true;
    this.label.value = '';
  }
}

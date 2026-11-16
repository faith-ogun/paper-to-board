/* The sketch as data: pen strokes, rubber strokes and labels in the order they were made, so the
   drawing can be undone, cleared and redrawn, and so the live loop knows when it has changed.
   No DOM here; ui/sketch.ts draws it. */

export type Point = [number, number];
export type Item =
  | { kind: 'pen'; pts: Point[] }
  | { kind: 'erase'; pts: Point[] }
  | { kind: 'label'; x: number; y: number; text: string };

/** The sketch's own coordinate space. The screen canvas and the exported PNG both scale from this. */
export const SKETCH_W = 1000;
export const SKETCH_H = 640;

export class SketchModel {
  items: Item[] = [];
  /** Goes up by one on every committed change. The live loop reads each version at most once. */
  version = 0;

  /** Adds a finished stroke or label. Empty ones are dropped and do not count as a change. */
  add(item: Item): boolean {
    if (item.kind === 'label' ? !item.text.trim() : !item.pts.length) return false;
    this.items.push(item.kind === 'label' ? { ...item, text: item.text.trim() } : item);
    this.version++;
    return true;
  }
  undo(): boolean {
    if (!this.items.length) return false;
    this.items.pop();
    this.version++;
    return true;
  }
  clear(): boolean {
    if (!this.items.length) return false;
    this.items = [];
    this.version++;
    return true;
  }
  /** True when there is nothing a model could read: no ink at all, or only rubber marks. */
  get blank(): boolean { return !this.items.some((i) => i.kind !== 'erase'); }
}

/** Where a pointer on the screen canvas lands in sketch coordinates, clamped to the paper. */
export function toSketch(rect: { left: number; top: number; width: number; height: number }, clientX: number, clientY: number): Point {
  const x = ((clientX - rect.left) / rect.width) * SKETCH_W;
  const y = ((clientY - rect.top) / rect.height) * SKETCH_H;
  return [Math.max(0, Math.min(SKETCH_W, x)), Math.max(0, Math.min(SKETCH_H, y))];
}

/** Drops points closer than `min` to the last kept one, so a wobbly hand does not make a 2000-point stroke. */
export function thin(pts: Point[], min = 1.5): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    const l = out[out.length - 1];
    if (!l || Math.hypot(p[0] - l[0], p[1] - l[1]) >= min) out.push(p);
  }
  return out;
}

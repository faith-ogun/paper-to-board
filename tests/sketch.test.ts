import { describe, it, expect } from 'vitest';
import { SketchModel, toSketch, thin, SKETCH_W, SKETCH_H } from '../src/sketch/model';

describe('SketchModel', () => {
  it('starts blank and counts versions', () => {
    const m = new SketchModel();
    expect(m.blank).toBe(true);
    expect(m.version).toBe(0);
    expect(m.add({ kind: 'pen', pts: [[10, 10], [20, 20]] })).toBe(true);
    expect(m.blank).toBe(false);
    expect(m.version).toBe(1);
  });
  it('drops empty strokes and blank labels without counting a change', () => {
    const m = new SketchModel();
    expect(m.add({ kind: 'pen', pts: [] })).toBe(false);
    expect(m.add({ kind: 'label', x: 1, y: 1, text: '   ' })).toBe(false);
    expect(m.version).toBe(0);
    expect(m.add({ kind: 'label', x: 1, y: 1, text: ' 390 ' })).toBe(true);
    expect(m.items[0]).toEqual({ kind: 'label', x: 1, y: 1, text: '390' });
  });
  it('is blank when only the rubber has been used', () => {
    const m = new SketchModel();
    m.add({ kind: 'erase', pts: [[1, 1]] });
    expect(m.blank).toBe(true);
  });
  it('undoes and clears, each as one change', () => {
    const m = new SketchModel();
    m.add({ kind: 'pen', pts: [[1, 1]] });
    m.add({ kind: 'pen', pts: [[2, 2]] });
    expect(m.undo()).toBe(true);
    expect(m.items).toHaveLength(1);
    expect(m.version).toBe(3);
    expect(m.clear()).toBe(true);
    expect(m.blank).toBe(true);
    expect(m.version).toBe(4);
    expect(m.undo()).toBe(false);
    expect(m.clear()).toBe(false);
    expect(m.version).toBe(4);
  });
});

describe('toSketch', () => {
  const rect = { left: 100, top: 50, width: 500, height: 320 };
  it('maps the screen canvas onto the sketch space', () => {
    expect(toSketch(rect, 100, 50)).toEqual([0, 0]);
    expect(toSketch(rect, 350, 210)).toEqual([SKETCH_W / 2, SKETCH_H / 2]);
    expect(toSketch(rect, 600, 370)).toEqual([SKETCH_W, SKETCH_H]);
  });
  it('clamps a pointer that has left the paper', () => {
    expect(toSketch(rect, 0, 0)).toEqual([0, 0]);
    expect(toSketch(rect, 900, 900)).toEqual([SKETCH_W, SKETCH_H]);
  });
});

describe('thin', () => {
  it('keeps the first point and anything that moved far enough', () => {
    expect(thin([[0, 0], [0.5, 0], [1, 0], [3, 0], [3.5, 0], [10, 0]])).toEqual([[0, 0], [3, 0], [10, 0]]);
  });
  it('leaves a single dot alone', () => { expect(thin([[5, 5]])).toEqual([[5, 5]]); });
});

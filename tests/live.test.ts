import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LiveLoop, emptyTally, count, type LiveOptions } from '../src/live';

function make(extra: Partial<LiveOptions<string>> = {}) {
  const runs: number[] = [], done: [string, number][] = [], errors: unknown[] = [], starts: number[] = [];
  let resolve: ((v: string) => void) | null = null, reject: ((e: unknown) => void) | null = null;
  const loop = new LiveLoop<string>({
    settleMs: 900, minGapMs: 400, now: () => Date.now(),
    run: (v) => { runs.push(v); return new Promise<string>((res, rej) => { resolve = res; reject = rej; }); },
    onStart: (v) => starts.push(v),
    onDone: (r, v) => done.push([r, v]),
    onError: (e) => errors.push(e),
    ...extra,
  });
  const finish = async (r = 'ok'): Promise<void> => { resolve?.(r); resolve = null; await vi.advanceTimersByTimeAsync(0); };
  const fail = async (e: unknown): Promise<void> => { reject?.(e); reject = null; await vi.advanceTimersByTimeAsync(0); };
  return { loop, runs, done, errors, starts, finish, fail };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('LiveLoop', () => {
  it('reads once, after the pen has been still for the settle time', async () => {
    const t = make();
    t.loop.setEnabled(true);
    t.loop.touch(1);
    vi.advanceTimersByTime(899);
    expect(t.runs).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(t.runs).toEqual([1]);
    expect(t.starts).toEqual([1]);
    await t.finish('r1');
    expect(t.done).toEqual([['r1', 1]]);
    expect(t.loop.isRunning).toBe(false);
  });

  it('several strokes before the pause make one read, of the newest version', () => {
    const t = make();
    t.loop.setEnabled(true);
    t.loop.touch(1); vi.advanceTimersByTime(500);
    t.loop.touch(2); vi.advanceTimersByTime(500);
    t.loop.touch(3); vi.advanceTimersByTime(899);
    expect(t.runs).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(t.runs).toEqual([3]);
  });

  it('never runs two reads at once; a change during a read makes exactly one more read after the gap', async () => {
    const t = make();
    t.loop.setEnabled(true);
    t.loop.touch(1); vi.advanceTimersByTime(900);
    expect(t.runs).toEqual([1]);
    t.loop.touch(2); t.loop.touch(3);
    vi.advanceTimersByTime(5000);
    expect(t.runs).toEqual([1]);
    await t.finish('r1');
    vi.advanceTimersByTime(399);
    expect(t.runs).toEqual([1]);
    vi.advanceTimersByTime(1);
    expect(t.runs).toEqual([1, 3]);
    await t.finish('r3');
    vi.advanceTimersByTime(5000);
    expect(t.runs).toEqual([1, 3]);
    expect(t.done).toEqual([['r1', 1], ['r3', 3]]);
  });

  it('waits while a stroke is being drawn', () => {
    let busy = true;
    const t = make({ busy: () => busy });
    t.loop.setEnabled(true);
    t.loop.touch(1);
    vi.advanceTimersByTime(900);
    expect(t.runs).toEqual([]);
    vi.advanceTimersByTime(899);
    expect(t.runs).toEqual([]);
    busy = false;
    vi.advanceTimersByTime(1);
    expect(t.runs).toEqual([1]);
  });

  it('does nothing while disabled and catches up when enabled', () => {
    const t = make();
    t.loop.touch(1);
    vi.advanceTimersByTime(5000);
    expect(t.runs).toEqual([]);
    t.loop.setEnabled(true);
    vi.advanceTimersByTime(900);
    expect(t.runs).toEqual([1]);
  });

  it('does not read the same version twice unless asked to', async () => {
    const t = make();
    t.loop.setEnabled(true);
    t.loop.touch(1); vi.advanceTimersByTime(900);
    await t.finish();
    t.loop.setEnabled(false); t.loop.setEnabled(true);
    vi.advanceTimersByTime(5000);
    expect(t.runs).toEqual([1]);
    t.loop.rerun(1); vi.advanceTimersByTime(900);
    expect(t.runs).toEqual([1, 1]);
  });

  it('drop forgets a pending read', () => {
    const t = make();
    t.loop.setEnabled(true);
    t.loop.touch(1); vi.advanceTimersByTime(500);
    t.loop.drop();
    vi.advanceTimersByTime(5000);
    expect(t.runs).toEqual([]);
  });

  it('reports an error and carries on with the next change', async () => {
    const t = make();
    t.loop.setEnabled(true);
    t.loop.touch(1); vi.advanceTimersByTime(900);
    await t.fail(new Error('no JSON'));
    expect(t.errors).toHaveLength(1);
    expect(t.loop.isRunning).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(t.runs).toEqual([1]);
    t.loop.touch(2); vi.advanceTimersByTime(900);
    expect(t.runs).toEqual([1, 2]);
  });

  it('measures how long a read took', async () => {
    const times: number[] = [];
    const t = make({ onDone: (_r, _v, ms) => times.push(ms) });
    t.loop.setEnabled(true);
    t.loop.touch(1); vi.advanceTimersByTime(900);
    vi.advanceTimersByTime(3200);
    await t.finish('r');
    expect(times).toEqual([3200]);
  });
});

describe('tally', () => {
  it('counts where each read went and how long it took', () => {
    let t = emptyTally();
    t = count(t, 'on_device', 3200);
    t = count(t, 'on_device', 3400);
    t = count(t, 'in_cloud', 1800);
    expect(t).toEqual({ device: 2, cloud: 1, failed: 0, lastMs: 1800, totalMs: 8400 });
  });
});

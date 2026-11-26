import { describe, it, expect } from 'vitest';
import { CloudCheck, type CheckClock } from '../src/cloudcheck';

/** A clock that only moves when told to. */
function fakeClock() {
  let t = 0, next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: CheckClock = {
    now: () => t,
    setTimer: (fn, ms) => { const id = next++; timers.set(id, { at: t + ms, fn }); return id; },
    clearTimer: (id) => { timers.delete(id); },
  };
  const advance = (ms: number) => {
    const end = t + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      t = due[1].at; timers.delete(due[0]); due[1].fn();
    }
    t = end;
  };
  return { clock, advance };
}

function setup(o: { online?: boolean } = {}) {
  const { clock, advance } = fakeClock();
  let version = 1, online = o.online ?? true;
  const runs: boolean[] = [];
  const check = new CloudCheck(clock, { still: (v) => v === version, online: () => online, run: (b) => { runs.push(b); check.started(); } });
  return { check, advance, runs, draw: () => { version++; }, get version() { return version; }, offline: () => { online = false; } };
}

describe('the cloud check of a finished sketch', () => {
  it('checks once the pen has rested for 3 s, and only once', () => {
    const s = setup();
    s.check.schedule(s.version, false);
    s.advance(2_999); expect(s.runs).toEqual([]);
    s.advance(1); expect(s.runs).toEqual([false]);
    s.advance(60_000); expect(s.runs).toEqual([false]);
  });

  it('does not check a sketch that changed while it waited', () => {
    const s = setup();
    s.check.schedule(s.version, false);
    s.advance(1_000); s.draw();
    s.advance(10_000); expect(s.runs).toEqual([]);
  });

  it('holds automatic checks to one every 15 s while you keep drawing', () => {
    const s = setup();
    s.check.schedule(s.version, false); s.advance(3_000);
    expect(s.runs.length).toBe(1);
    // Drawing on: the device reads again at 5 s, and the next check waits until 15 s after the last
    // one started (at 3 s), so at 18 s.
    s.draw(); s.advance(2_000); s.check.schedule(s.version, false);
    s.advance(12_999); expect(s.runs.length).toBe(1);
    s.advance(1); expect(s.runs.length).toBe(2);
  });

  it('checks straight away when the device says the drawing is beyond it', () => {
    const s = setup();
    s.check.schedule(s.version, true);
    s.advance(0); expect(s.runs).toEqual([true]);
  });

  it('a cloud read asked for by hand also resets the gap', () => {
    const s = setup();
    s.check.started();
    s.check.schedule(s.version, false);
    s.advance(14_999); expect(s.runs).toEqual([]);
    s.advance(1); expect(s.runs).toEqual([false]);
  });

  it('never calls the cloud with no connection', () => {
    const s = setup({ online: false });
    s.check.schedule(s.version, true);
    s.advance(60_000); expect(s.runs).toEqual([]);
    expect(s.check.pending).toBe(false);
  });

  it('is scheduled from inside the live loop, while the loop still counts as busy', () => {
    // The page calls schedule() from the loop's hand-over, when "still and idle" is not yet true. The
    // check must wait and ask again when it fires (26 Nov: before this, no check ever started).
    const { clock, advance } = fakeClock();
    let busy = true;
    const runs: boolean[] = [];
    const check = new CloudCheck(clock, { still: () => !busy, online: () => true, run: (b) => runs.push(b) });
    check.schedule(1, false);
    busy = false;
    advance(3_000);
    expect(runs).toEqual([false]);
  });

  it('drops a waiting check if the connection goes', () => {
    const s = setup();
    s.check.schedule(s.version, false);
    s.offline(); s.advance(5_000);
    expect(s.runs).toEqual([]);
  });
});

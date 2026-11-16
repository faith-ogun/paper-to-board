/* The live loop. After each pause in drawing it reads the sketch once, one read at a time, and reads
   again straight away if the sketch changed while the model was busy. Nothing here knows about
   canvases or Firebase: the page passes the read in, which is what lets the timing be tested. */

export interface LiveOptions<T> {
  /** How long the pen must be still before a read starts. */
  settleMs: number;
  /** The least gap between the end of one read and the start of the next. */
  minGapMs: number;
  /** True while a stroke is being drawn; the loop waits for it to end. */
  busy?: () => boolean;
  run: (version: number) => Promise<T>;
  onStart?: (version: number) => void;
  onDone?: (result: T, version: number, ms: number) => void;
  onError?: (error: unknown, version: number) => void;
  now?: () => number;
}

export class LiveLoop<T> {
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The newest version the page has told us about. */
  private latest = -1;
  /** The version the last read started from. Equal to `latest` when there is nothing new to read. */
  private taken = -1;
  private running = false;
  private enabled = false;
  private readonly now: () => number;

  constructor(private readonly o: LiveOptions<T>) {
    this.now = o.now ?? (() => performance.now());
  }

  get isRunning(): boolean { return this.running; }
  get isEnabled(): boolean { return this.enabled; }

  /** The sketch changed: read it once the pen has been still for the settle time. */
  touch(version: number): void {
    this.latest = version;
    this.schedule(this.o.settleMs);
  }
  /** Read this version even if it was read before (the page came back to the canvas, say). */
  rerun(version: number): void {
    this.taken = -1;
    this.touch(version);
  }
  /** Forget what is pending, for example because the paper was cleared. A read in flight finishes but is not repeated. */
  drop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.latest = this.taken;
  }
  /** Off while the canvas is hidden, the device has no model, or the tab is in the background. */
  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) { clearTimeout(this.timer); this.timer = undefined; }
    else if (this.latest !== this.taken) this.schedule(this.o.settleMs);
  }

  private schedule(ms: number): void {
    if (!this.enabled || this.running) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.fire(), ms);
  }
  private async fire(): Promise<void> {
    this.timer = undefined;
    if (!this.enabled || this.running || this.latest === this.taken) return;
    if (this.o.busy?.()) { this.schedule(this.o.settleMs); return; }
    const v = this.latest;
    this.taken = v;
    this.running = true;
    this.o.onStart?.(v);
    const t0 = this.now();
    try {
      const r = await this.o.run(v);
      this.o.onDone?.(r, v, this.now() - t0);
    } catch (e) {
      this.o.onError?.(e, v);
    } finally {
      this.running = false;
      if (this.enabled && this.latest !== this.taken) this.schedule(this.o.minGapMs);
    }
  }
}

/* The running count the page shows beside the paper: how many reads stayed on the computer, how
   many went to the cloud, and how long the last one took. */
export type Source = 'on_device' | 'in_cloud';
export interface Tally { device: number; cloud: number; failed: number; lastMs: number; totalMs: number }
export const emptyTally = (): Tally => ({ device: 0, cloud: 0, failed: 0, lastMs: 0, totalMs: 0 });
export function count(t: Tally, source: Source, ms: number): Tally {
  return { ...t, device: t.device + (source === 'on_device' ? 1 : 0), cloud: t.cloud + (source === 'in_cloud' ? 1 : 0), lastMs: ms, totalMs: t.totalMs + ms };
}

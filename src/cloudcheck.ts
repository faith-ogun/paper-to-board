/* When the cloud checks a sketch the device has read. The model on the computer reads the sketch after
   every pause; once the pen has rested, Gemini in the cloud reads the finished drawing and its reading
   wins where they differ, because on photos of real paper a model on the device misread values and never
   said when a drawing was beyond it (26 Nov 2026, vault/50_Results/The twenty-drawing test, run 1.md).
   When the device says the drawing is beyond it, the check goes as soon as the gap allows. At most one
   automatic cloud read per gap, so the cloud is never called in a loop. Plain logic with its clock and
   timer passed in, so it can be tested. */

export interface CheckClock {
  now(): number;
  setTimer(fn: () => void, ms: number): number;
  clearTimer(id: number): void;
}

export interface CheckHooks {
  /** Whether the sketch read as `version` is still the one on the paper, untouched and idle. */
  still(version: number): boolean;
  online(): boolean;
  /** Runs the cloud read. */
  run(beyond: boolean): void;
}

export class CloudCheck {
  private timer = 0;
  private at = -Infinity;

  constructor(private clock: CheckClock, private hooks: CheckHooks, readonly quietMs = 3_000, readonly gapMs = 15_000) {}

  /** After a read on the device: check the same sketch in the cloud once the pen has rested. Whether the
      sketch is still the same and idle is asked only when the timer fires: this is called from inside
      the live loop's own hand-over, while the loop still counts as busy (seen in Faith's recording of
      26 Nov, when no check ever started). */
  schedule(version: number, beyond: boolean): void {
    this.cancel();
    if (!this.hooks.online()) return;
    const wait = Math.max(beyond ? 0 : this.quietMs, this.gapMs - (this.clock.now() - this.at));
    this.timer = this.clock.setTimer(() => {
      this.timer = 0;
      if (!this.hooks.online() || !this.hooks.still(version)) return;
      this.hooks.run(beyond);
    }, wait);
  }

  /** A cloud read has started, automatic or asked for: the next automatic one waits a full gap. */
  started(): void { this.cancel(); this.at = this.clock.now(); }

  cancel(): void { if (this.timer) this.clock.clearTimer(this.timer); this.timer = 0; }

  get pending(): boolean { return this.timer !== 0; }
}

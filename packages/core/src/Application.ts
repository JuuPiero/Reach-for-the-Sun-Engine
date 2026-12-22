/**
 * Frame time of play mode (RE-style names: DeltaTime, UpTime, FrameCount, TimeScale; the camelCase fields are the legacy
 * aliases and the storage — docs/ai/naming.md).
 */
export const Application = {
  /** Seconds since the previous frame × timeScale (clamped to 0.1 s). */
  deltaTime: 0,
  /** Unscaled frame time. */
  unscaledDeltaTime: 0,
  /** Seconds of play (scaled). */
  time: 0,
  frameCount: 0,
  timeScale: 1,
  get DeltaTime(): number {
    return this.deltaTime;
  },
  get UnscaledDeltaTime(): number {
    return this.unscaledDeltaTime;
  },
  /** Seconds of play (scaled). */
  get UpTime(): number {
    return this.time;
  },
  get FrameCount(): number {
    return this.frameCount;
  },
  get TimeScale(): number {
    return this.timeScale;
  },
  set TimeScale(v: number) {
    this.timeScale = v;
  },
  /** @internal */
  _tick(dt: number): void {
    const d = Math.min(Math.max(dt, 0), 0.1);
    this.unscaledDeltaTime = d;
    this.deltaTime = d * this.timeScale;
    this.time += this.deltaTime;
    this.frameCount++;
  },
  /** @internal new play session. */
  _reset(): void {
    this.deltaTime = this.unscaledDeltaTime = this.time = 0;
    this.frameCount = 0;
    this.timeScale = 1;
  },
};

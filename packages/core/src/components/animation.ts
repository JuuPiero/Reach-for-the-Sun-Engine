import { Application } from '../Application';
import { fireClipEvents, sampleClip, type AnimClipData } from '../AnimClip';
import { Assets } from '../assets';
import { Component } from '../GameObject';
import { field, Types } from '../reflection';

export const ANIM_WRAP = ['Clip', 'Loop', 'Once', 'PingPong'] as const;
export type AnimWrap = (typeof ANIM_WRAP)[number];

/**
 * Plays property animation clips (`.anim.json`, AnimClip.ts) on its object and children: Transform channels and component
 * fields. `clip` plays on start when `playOnStart`; scripts call `play(path?)`, `stop()`, `pause()`, read `time` /
 * `normalizedTime` / `isPlaying`. Clip events call `method(arg)` on the object's components. Edited in the Animation window.
 */
export class Animation extends Component {
  @field({ type: 'asset', assetKind: ['anim.json'] }) clip = '';
  /** More clips `play(path)` can switch to (preloaded with the scene). */
  @field({ type: 'asset', assetKind: ['anim.json'], array: true }) clips: string[] = [];
  playOnStart = true;
  @field({ step: 0.1 }) speed = 1;
  /** Clip = the clip's own loop setting. */
  @field({ type: 'enum', options: ANIM_WRAP }) wrap: AnimWrap = 'Clip';
  /** Current time in the clip (seconds). */
  time = 0;
  /** @internal */ _playing = false;
  /** @internal path of the clip being played (may differ from `clip` after play(path)). */
  _current = '';

  get isPlaying(): boolean {
    return this._playing;
  }
  /** Data of the clip being played (null when not loaded). */
  get currentClip(): AnimClipData | null {
    return Assets.getClip(this._current || this.clip);
  }
  get normalizedTime(): number {
    const c = this.currentClip;
    return c ? this.time / c.length : 0;
  }

  start(): void {
    if (this.playOnStart && this.clip) this.play();
  }

  /** Plays `path` (default: `clip`) from the start. Loads the clip first if needed. */
  play(path?: string): void {
    this._current = path ?? this.clip;
    this.time = 0;
    this._playing = true;
    if (this._current && !Assets.getClip(this._current)) void Assets.loadClip(this._current);
    const c = this.currentClip;
    if (c) sampleClip(c, this.gameObject, 0);
  }
  stop(): void {
    this._playing = false;
    this.time = 0;
  }
  pause(): void {
    this._playing = false;
  }
  resume(): void {
    this._playing = true;
  }
  /** Applies the clip at a time without playing (scripts, editor preview). */
  sample(time: number): void {
    const c = this.currentClip;
    if (c) sampleClip(c, this.gameObject, time);
  }

  update(): void {
    if (!this._playing) return;
    const c = this.currentClip;
    if (!c) return;
    const prev = this.time;
    let t = prev + Application.deltaTime * this.speed;
    const wrap = this.wrap === 'Clip' ? (c.loop ? 'Loop' : 'Once') : this.wrap;
    const L = c.length;
    let fired = false;
    if (wrap === 'Loop' && L > 0 && t > L) {
      fireClipEvents(c, this.gameObject, prev, L);
      fired = true;
      t %= L;
      fireClipEvents(c, this.gameObject, -1e-9, t);
    } else if (wrap === 'Once' && t >= L) {
      t = L;
      this._playing = false;
    }
    if (!fired) fireClipEvents(c, this.gameObject, prev, Math.min(t, L));
    this.time = t;
    // ping-pong plays the clip backwards every other cycle
    const st = wrap === 'PingPong' && L > 0 ? (Math.floor(t / L) % 2 ? L - (t % L) : t % L) : t;
    sampleClip(c, this.gameObject, st);
  }
}

Types.register(Animation, 'Animation', 'component', { menu: 'Animation/Animation', single: true });

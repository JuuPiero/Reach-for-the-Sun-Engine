import { Application } from '../Application';
import { Assets } from '../assets';
import { Component } from '../GameObject';
import { blendWeights, conditionsMet, type FsmBlend, type FsmParameter, type FsmState, type MotionFsmData } from '../MotionFsm';
import { field, Types } from '../reflection';

/**
 * Motion — plays the animation clips of the model drawn by a Mesh component on the same GameObject (RE's motion component).
 * With a MotionFsm (`.fsm.json`) the state machine picks the clip from parameters (`setFloat('speed', 3)`, `setTrigger('jump')`);
 * a state may be a **blend tree** (1D by one parameter, 2D by two) mixing several clips in step. Without an FSM it plays `clip`.
 * Cross-fades blend the outgoing state out over `crossFade` seconds. The renderer samples the clips at the times / weights
 * computed here (`layers`, one entry per clip) and reports the model's clips back (`_setClips`).
 * Runs in play mode; `updateInEdit` also animates it in the editor.
 */
export interface MotionLayer {
  clip: string;
  time: number;
  weight: number;
  speed: number;
  loop: boolean;
}

/** A playing state (one clip or a blend tree) with its own normalized time. */
interface MotionSlot {
  clip: string;
  blend: FsmBlend | null;
  /** Normalized time (0..1 per loop). */
  nt: number;
  speed: number;
  loop: boolean;
  weight: number;
}

export class Motion extends Component {
  @field({ type: 'asset', assetKind: 'fsm.json' }) fsm = '';
  /** Clip played without an FSM (or before it loads). */
  @field({ type: 'string', choices: (m: Motion) => m.clipNames }) clip = '';
  @field({ step: 0.05 }) speed = 1;
  loop = true;
  playOnStart = true;
  /** Default cross-fade, seconds. */
  @field({ min: 0, step: 0.05 }) crossFade = 0.2;
  /** Animate in the editor too. */
  updateInEdit = false;

  /** @internal editor preview bookkeeping (restart when the FSM / clip field changes). */
  _editPreviewFsm: string | null = null;
  /** @internal */ _editPreviewClip: string | null = null;
  /** Clips to draw this frame with their times and weights (outgoing state first, current state last; one entry per clip). */
  readonly layers: MotionLayer[] = [];
  private readonly _slots: MotionSlot[] = [];
  private _fadeTime = 0;
  private _fadeDuration = 0;
  private _clipLengths = new Map<string, number>();
  private _params = new Map<string, number | boolean>();
  private _triggers = new Set<string>();
  private _types = new Map<string, FsmParameter['type']>();
  private _state: FsmState | null = null;
  private _fsmData: MotionFsmData | null = null;
  private _fsmPath = '';
  /** Time in the current state in its lengths (unwrapped: exitTime 1 on a looping state = one full loop). */
  private _stateNorm = 0;

  /** Clip names of the model (filled by the renderer once the model is loaded). */
  get clipNames(): string[] {
    return [...this._clipLengths.keys()];
  }
  /** @internal renderer: the model's clips and their lengths (seconds). */
  _setClips(clips: Map<string, number>): void {
    this._clipLengths = clips;
  }
  clipLength(name: string): number {
    return this._clipLengths.get(name) ?? 0;
  }

  /** Current FSM state name ('' without FSM). */
  get state(): string {
    return this._state?.name ?? '';
  }
  /** Current clip (the strongest clip of the current state). */
  get currentClip(): string {
    const s = this._slots[this._slots.length - 1];
    if (!s) return '';
    if (!s.blend) return s.clip;
    let best = '';
    let bw = -1;
    for (const [c, w] of this.weightsOf(s)) if (w > bw) ((best = c), (bw = w));
    return best;
  }
  /** Normalized time of the current state (0..1 per loop; 1 when a non-looping state ended). */
  get normalizedTime(): number {
    return this._slots[this._slots.length - 1]?.nt ?? 0;
  }
  /** Blend weights of the current state's clips (a single clip = weight 1). */
  get blendWeights(): Map<string, number> {
    const s = this._slots[this._slots.length - 1];
    return s ? new Map(this.weightsOf(s)) : new Map();
  }

  setFloat(name: string, v: number): void {
    this._params.set(name, v);
  }
  setBool(name: string, v: boolean): void {
    this._params.set(name, v);
  }
  setTrigger(name: string): void {
    this._triggers.add(name);
  }
  resetTrigger(name: string): void {
    this._triggers.delete(name);
  }
  getFloat(name: string): number {
    const v = this._params.get(name);
    return typeof v === 'number' ? v : 0;
  }
  getBool(name: string): boolean {
    return this._params.get(name) === true;
  }

  /** Plays a clip, fading from what plays now. */
  play(clip: string, fade = this.crossFade, opts: { speed?: number; loop?: boolean } = {}): void {
    this.playSlot({ clip, blend: null, nt: 0, speed: opts.speed ?? 1, loop: opts.loop ?? this.loop, weight: 1 }, fade);
  }

  private playSlot(slot: MotionSlot, fade: number): void {
    if (fade <= 0 || !this._slots.length) {
      this._slots.length = 0;
      this._slots.push(slot);
      this._fadeDuration = 0;
    } else {
      // keep only the current state as the one fading out
      const cur = this._slots[this._slots.length - 1];
      this._slots.length = 0;
      this._slots.push(cur, slot);
      slot.weight = 0;
      this._fadeTime = 0;
      this._fadeDuration = fade;
    }
    this.output();
  }

  /** Jumps to an FSM state. */
  setState(name: string, fade = this.crossFade): void {
    const s = this._fsmData?.states.find((x) => x.name === name);
    if (!s) return;
    this._state = s;
    this._stateNorm = 0;
    this.playSlot({ clip: s.clip, blend: s.blend?.motions?.length ? s.blend : null, nt: 0, speed: s.speed ?? 1, loop: s.loop ?? true, weight: 1 }, fade);
  }

  start(): void {
    this.restart();
  }

  /** Back to the initial state / clip. */
  restart(): void {
    this._slots.length = 0;
    this.layers.length = 0;
    this._state = null;
    this._fsmData = null;
    this._triggers.clear();
    this.loadFsm();
    const d = this._fsmData as MotionFsmData | null;
    if (d) this.setState(d.initial, 0);
    else if (this.playOnStart && this.clip) this.play(this.clip, 0);
  }

  private loadFsm(): void {
    if (this._fsmPath === this.fsm && this._fsmData) return;
    this._fsmPath = this.fsm;
    this._fsmData = this.fsm ? Assets.getFsm(this.fsm) : null;
    this._types.clear();
    if (this._fsmData)
      for (const p of this._fsmData.parameters) {
        this._types.set(p.name, p.type);
        if (!this._params.has(p.name) && p.type !== 'trigger') this._params.set(p.name, p.value ?? (p.type === 'bool' ? false : 0));
      }
  }

  update(): void {
    this.tick(Application.deltaTime);
  }

  /** Clip weights of a slot (blend trees read the parameters now). */
  private weightsOf(s: MotionSlot): [string, number][] {
    return s.blend ? blendWeights(s.blend, (p) => this.getFloat(p)) : [[s.clip, 1]];
  }
  /** Length of a slot in seconds (blend trees: the weighted mean of their clips, so all clips stay in step). */
  private slotLength(s: MotionSlot): number {
    if (!s.blend) return this.clipLength(s.clip);
    let len = 0;
    for (const [c, w] of this.weightsOf(s)) len += w * this.clipLength(c);
    return len;
  }

  /** Advances by `dt` seconds (play mode: every frame; editor: `updateInEdit`). */
  tick(dt: number): void {
    // an FSM assigned / loaded / edited after start (keeps the current state when it still exists)
    const shared = this.fsm ? Assets.getFsm(this.fsm) : null;
    if (shared && (shared !== this._fsmData || this._fsmPath !== this.fsm)) {
      const was = this._state?.name;
      this._fsmData = null;
      this.loadFsm();
      const d = this._fsmData as MotionFsmData | null;
      if (d) {
        const keep = was && d.states.some((s) => s.name === was);
        this.setState(keep ? was! : d.initial, 0);
      }
    } else if (!this.fsm && this._fsmData) {
      this._fsmData = null;
      this._state = null;
    }
    if (!this._slots.length && !this._fsmData && this.clip && this.playOnStart) this.play(this.clip, 0);
    const k = dt * this.speed;
    for (const s of this._slots) {
      const len = this.slotLength(s);
      if (len <= 0) continue;
      s.nt += (k * s.speed) / len;
      s.nt = s.loop ? s.nt % 1 : Math.min(s.nt, 1);
    }
    if (this._fadeDuration > 0 && this._slots.length > 1) {
      this._fadeTime += dt;
      const w = Math.min(1, this._fadeTime / this._fadeDuration);
      this._slots[this._slots.length - 1].weight = w;
      this._slots[0].weight = 1 - w;
      if (w >= 1) {
        this._slots.splice(0, this._slots.length - 1);
        this._fadeDuration = 0;
      }
    }
    const cur = this._slots[this._slots.length - 1];
    if (cur) {
      const len = this.slotLength(cur) || 1;
      this._stateNorm += (k * cur.speed) / len;
    }
    this.evaluateFsm();
    this.output();
  }

  /** Slots → `layers` (one entry per clip; a clip in both states adds its weights, the stronger one gives the time). */
  private output(): void {
    this.layers.length = 0;
    for (const s of this._slots)
      for (const [clip, bw] of this.weightsOf(s)) {
        const weight = s.weight * bw;
        const time = s.nt * this.clipLength(clip);
        const have = this.layers.find((l) => l.clip === clip);
        if (have) {
          if (weight > have.weight) ((have.time = time), (have.speed = s.speed), (have.loop = s.loop));
          have.weight += weight;
        } else this.layers.push({ clip, time, weight, speed: s.speed, loop: s.loop });
      }
  }

  private evaluateFsm(): void {
    const d = this._fsmData;
    const cur = this._state;
    if (!d || !cur) {
      this._triggers.clear();
      return;
    }
    const stateNorm = this._stateNorm;
    for (const t of d.transitions) {
      if (t.from !== '*' && t.from !== cur.name) continue;
      if (t.to === cur.name && t.from === '*') continue;
      if (t.exitTime !== undefined && t.exitTime !== null && t.exitTime >= 0 && stateNorm < t.exitTime) continue;
      if (!conditionsMet(t, this._params, this._triggers, this._types)) continue;
      for (const c of t.conditions) if (this._types.get(c.param) === 'trigger') this._triggers.delete(c.param);
      this.setState(t.to, t.duration ?? this.crossFade);
      break;
    }
    // unused triggers last one frame
    this._triggers.clear();
  }
}

Types.register(Motion, 'Motion', 'component', { menu: 'Animation/Motion', single: true });

import { Application } from '../Application';
import { Component } from '../GameObject';
import { Color3 } from '../math';
import { field, Types } from '../reflection';

export const BILLBOARD_MODES = ['None', 'Full', 'Upright'] as const;

/**
 * A textured quad in the 3D world (2D characters, decals, pickups, effects): `sprite` image sized by `pixelsPerUnit`, tint +
 * alpha, flips, a sprite sheet (`columns` × `rows` frames, `frame` index from the top-left), billboarding toward the camera
 * (Full, or Upright = turns around Y only) and a draw order among sprites (`sortingOrder`). Drawn by the render module `sprites`.
 */
export class SpriteRenderer extends Component {
  @field({ type: 'asset', assetKind: ['png', 'jpg', 'jpeg', 'webp'] }) sprite = '';
  color = new Color3(1, 1, 1);
  @field({ min: 0, max: 1, step: 0.01 }) alpha = 1;
  flipX = false;
  flipY = false;
  /** Image pixels per world unit (100 = a 100 px image is 1 m wide). */
  @field({ min: 1 }) pixelsPerUnit = 100;
  @field({ type: 'enum', options: BILLBOARD_MODES }) billboard: (typeof BILLBOARD_MODES)[number] = 'None';
  /** Lit by the scene lights (else full brightness). */
  lit = false;
  @field({ type: 'int', header: 'Sprite Sheet', min: 1 }) columns = 1;
  @field({ type: 'int', min: 1 }) rows = 1;
  /** Frame index (left → right, top → bottom). */
  @field({ type: 'int', min: 0 }) frame = 0;
  /** Higher draws over lower (sprites at the same place). */
  @field({ type: 'int' }) sortingOrder = 0;

  get frameCount(): number {
    return Math.max(1, this.columns) * Math.max(1, this.rows);
  }
}

/** Plays frames `from`..`to` of the sprite sheet of the SpriteRenderer on the same object at `fps`. */
export class SpriteAnimator extends Component {
  @field({ min: 0.1 }) fps = 12;
  @field({ type: 'int', min: 0 }) from = 0;
  /** Last frame (-1 = the sheet's last frame). */
  @field({ type: 'int' }) to = -1;
  loop = true;
  playOnStart = true;
  private _time = 0;
  private _playing = false;

  get isPlaying(): boolean {
    return this._playing;
  }
  play(from?: number, to?: number): void {
    if (from !== undefined) this.from = from;
    if (to !== undefined) this.to = to;
    this._time = 0;
    this._playing = true;
  }
  stop(): void {
    this._playing = false;
  }
  start(): void {
    if (this.playOnStart) this.play();
  }
  update(): void {
    const r = this.gameObject.getComponent(SpriteRenderer);
    if (!r || !this._playing) return;
    const last = this.to < 0 ? r.frameCount - 1 : Math.min(this.to, r.frameCount - 1);
    const n = Math.max(1, last - this.from + 1);
    this._time += Application.deltaTime;
    let i = Math.floor(this._time * this.fps);
    if (i >= n) {
      if (this.loop) i %= n;
      else {
        i = n - 1;
        this._playing = false;
      }
    }
    r.frame = this.from + i;
  }
}

Types.register(SpriteRenderer, 'SpriteRenderer', 'component', { menu: 'Render/Sprite Renderer', single: true });
Types.register(SpriteAnimator, 'SpriteAnimator', 'component', { menu: 'Animation/Sprite Animator', single: true });

import { Application } from '../Application';
import { Component } from '../GameObject';
import { Color3, Vector3 } from '../math';
import { field, Types } from '../reflection';

/**
 * Line strips drawn as camera-facing ribbons (render module `lines`).
 * - LineRenderer: a polyline through `positions` (local space unless `useWorldSpace`), width and colour from start to end.
 * - TrailRenderer: the path the object moved along during the last `time` seconds (play mode), fading from start to end.
 */
export class LineRenderer extends Component {
  @field({ type: 'vec3', array: true }) positions: Vector3[] = [new Vector3(0, 0, 0), new Vector3(0, 1, 0)];
  /** Positions are world coordinates (else local to the object). */
  useWorldSpace = false;
  /** Joins the last point to the first. */
  loop = false;
  @field({ header: 'Width', min: 0, step: 0.01 }) startWidth = 0.1;
  @field({ min: 0, step: 0.01 }) endWidth = 0.1;
  @field({ header: 'Colour' }) startColor = new Color3(1, 1, 1);
  endColor = new Color3(1, 1, 1);
  @field({ min: 0, max: 1, step: 0.01 }) startAlpha = 1;
  @field({ min: 0, max: 1, step: 0.01 }) endAlpha = 1;
  /** Additive blending (glowing lines). */
  additive = false;

  get positionCount(): number {
    return this.positions.length;
  }
  set positionCount(n: number) {
    const k = Math.max(0, Math.floor(n));
    while (this.positions.length < k) this.positions.push(this.positions.at(-1)?.clone() ?? new Vector3());
    this.positions.length = k;
  }
  setPosition(i: number, p: Vector3): void {
    if (i >= this.positions.length) this.positionCount = i + 1;
    this.positions[i].copyFrom(p);
  }
  getPosition(i: number): Vector3 {
    return this.positions[i]?.clone() ?? new Vector3();
  }
  setPositions(list: readonly Vector3[]): void {
    this.positions = list.map((p) => p.clone());
  }
}

export class TrailRenderer extends Component {
  /** Seconds a point stays. */
  @field({ min: 0.01, step: 0.05 }) time = 1;
  /** A new point is added after moving this far. */
  @field({ min: 0.001, step: 0.01 }) minVertexDistance = 0.1;
  /** Adds points while true. */
  emitting = true;
  @field({ header: 'Width', min: 0, step: 0.01 }) startWidth = 0.2;
  @field({ min: 0, step: 0.01 }) endWidth = 0;
  @field({ header: 'Colour' }) startColor = new Color3(1, 1, 1);
  endColor = new Color3(1, 1, 1);
  @field({ min: 0, max: 1, step: 0.01 }) startAlpha = 1;
  @field({ min: 0, max: 1, step: 0.01 }) endAlpha = 0;
  additive = false;
  /** @internal world points, newest last (play state, not saved). */
  _points: { p: Vector3; t: number }[] = [];

  /** Removes every point. */
  clear(): void {
    this._points.length = 0;
  }
  /** World points, oldest first (renderer + tools). */
  get points(): readonly Vector3[] {
    return this._points.map((x) => x.p);
  }

  lateUpdate(): void {
    const now = Application.time;
    const pts = this._points;
    let drop = 0;
    while (drop < pts.length && now - pts[drop].t > this.time) drop++;
    if (drop) pts.splice(0, drop);
    if (!this.emitting) return;
    const p = this.transform.position;
    const last = pts.at(-1);
    if (!last || Vector3.Distance(last.p, p) >= this.minVertexDistance) pts.push({ p, t: now });
  }
}

Types.register(LineRenderer, 'LineRenderer', 'component', { menu: 'Effects/Line Renderer', single: true });
Types.register(TrailRenderer, 'TrailRenderer', 'component', { menu: 'Effects/Trail Renderer', single: true });

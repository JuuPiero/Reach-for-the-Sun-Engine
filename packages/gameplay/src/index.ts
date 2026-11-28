// @rs/gameplay — splines and camera rigs (scripts import them from '@rs/gameplay'). Components register themselves when the
// module loads: the editor always loads it, game builds only when the build plan finds one of them (module `gameplay`).
import { Application, Camera, Color3, Component, field, Gizmos, Input, Quaternion, Types, Vector3, type GameObject } from '@rs/core';

// ---- splines ---------------------------------------------------------------------------------------------------------------

/**
 * A curve through `points` (local space): Catmull-Rom (passes through every point) or Linear, open or `closed`. `evaluate(t)` /
 * `tangent(t)` take t in 0..1 along the whole curve (uniform per segment), `evaluateDistance(d)` by distance (arc length table).
 */
export class Spline extends Component {
  @field({ type: 'vec3', array: true }) points: Vector3[] = [new Vector3(-2, 0, 0), new Vector3(0, 0, 2), new Vector3(2, 0, 0)];
  closed = false;
  @field({ type: 'enum', options: ['CatmullRom', 'Linear'] }) mode: 'CatmullRom' | 'Linear' = 'CatmullRom';
  /** Gizmo colour in the editor. */
  color = new Color3(1, 0.85, 0.2);
  private _table: { sig: string; lengths: number[]; total: number } | null = null;

  get segmentCount(): number {
    const n = this.points.length;
    return n < 2 ? 0 : this.closed ? n : n - 1;
  }
  private pt(i: number): Vector3 {
    const n = this.points.length;
    if (this.closed) return this.points[((i % n) + n) % n];
    return this.points[Math.max(0, Math.min(n - 1, i))];
  }
  /** Local point at t (0..1). */
  evaluateLocal(t: number): Vector3 {
    const segs = this.segmentCount;
    if (!segs) return this.points[0]?.clone() ?? Vector3.Zero();
    const u = Math.min(Math.max(t, 0), 1) * segs;
    const i = Math.min(Math.floor(u), segs - 1);
    const f = u - i;
    const p1 = this.pt(i);
    const p2 = this.pt(i + 1);
    if (this.mode === 'Linear') return Vector3.Lerp(p1, p2, f);
    return Vector3.CatmullRom(this.pt(i - 1), p1, p2, this.pt(i + 2), f);
  }
  /** World point at t (0..1). */
  evaluate(t: number): Vector3 {
    return Vector3.TransformCoordinates(this.evaluateLocal(t), this.transform.worldMatrix);
  }
  /** World direction of travel at t (normalized). */
  tangent(t: number): Vector3 {
    const e = 1e-3;
    const a = this.evaluate(Math.max(0, t - e));
    const b = this.evaluate(Math.min(1, t + e));
    const d = b.subtract(a);
    return d.lengthSquared() > 1e-12 ? d.normalize() : Vector3.Forward();
  }
  /** World length (sampled). */
  get length(): number {
    return this.table().total;
  }
  /** t of a distance along the curve (world units). */
  tAtDistance(d: number): number {
    const { lengths, total } = this.table();
    if (total <= 0) return 0;
    const x = Math.min(Math.max(d, 0), total);
    let i = 1;
    while (i < lengths.length && lengths[i] < x) i++;
    const a = lengths[i - 1];
    const b = lengths[i] ?? total;
    return (i - 1 + (b > a ? (x - a) / (b - a) : 0)) / (lengths.length - 1);
  }
  evaluateDistance(d: number): Vector3 {
    return this.evaluate(this.tAtDistance(d));
  }
  /** Nearest t to a world point (sampled, then refined). */
  nearestT(p: Vector3): number {
    let best = 0;
    let bd = Infinity;
    const N = Math.max(32, this.segmentCount * 16);
    for (let i = 0; i <= N; i++) {
      const d = Vector3.DistanceSquared(this.evaluate(i / N), p);
      if (d < bd) (bd = d), (best = i / N);
    }
    return best;
  }
  private table(): { lengths: number[]; total: number } {
    const m = this.transform.worldMatrix.m;
    const sig = `${this.points.map((p) => `${p.x},${p.y},${p.z}`).join(';')}|${this.closed}|${this.mode}|${Array.from(m).join(',')}`;
    if (this._table?.sig === sig) return this._table;
    const N = Math.max(16, this.segmentCount * 24);
    const lengths = [0];
    let prev = this.evaluate(0);
    for (let i = 1; i <= N; i++) {
      const p = this.evaluate(i / N);
      lengths.push(lengths[i - 1] + Vector3.Distance(prev, p));
      prev = p;
    }
    this._table = { sig, lengths, total: lengths[N] };
    return this._table;
  }
  onDrawGizmos(): void {
    Gizmos.color = this.color.clone();
    const N = Math.max(8, this.segmentCount * 16);
    let prev = this.evaluate(0);
    for (let i = 1; i <= N; i++) {
      const p = this.evaluate(i / N);
      Gizmos.drawLine(prev, p);
      prev = p;
    }
  }
  onDrawGizmosSelected(): void {
    Gizmos.color = new Color3(1, 1, 1);
    for (const p of this.points) Gizmos.drawCross(Vector3.TransformCoordinates(p, this.transform.worldMatrix), 0.15);
  }
}

/** Moves its object along a Spline at `speed` (units / s): Loop, PingPong or Once; optionally facing the direction of travel. */
export class SplineFollower extends Component {
  @field({ type: 'gameobject' }) spline: GameObject | null = null;
  @field({ step: 0.1 }) speed = 2;
  @field({ type: 'enum', options: ['Loop', 'PingPong', 'Once'] }) wrap: 'Loop' | 'PingPong' | 'Once' = 'Loop';
  orient = true;
  /** Distance travelled along the spline (world units). */
  distance = 0;
  private _dir = 1;

  update(): void {
    const sp = this.spline?.getComponent(Spline);
    if (!sp) return;
    const L = sp.length;
    if (L <= 0) return;
    this.distance += this.speed * this._dir * Application.deltaTime;
    if (this.wrap === 'Loop') this.distance = ((this.distance % L) + L) % L;
    else if (this.wrap === 'Once') this.distance = Math.min(Math.max(this.distance, 0), L);
    else if (this.distance > L || this.distance < 0) {
      this._dir = -this._dir;
      this.distance = Math.min(Math.max(this.distance, 0), L);
    }
    const t = sp.tAtDistance(this.distance);
    this.transform.position = sp.evaluate(t);
    if (this.orient) {
      const d = sp.tangent(t).scale(this._dir * Math.sign(this.speed || 1));
      this.transform.rotation = Quaternion.FromLookDirectionLH(d, Vector3.Up());
    }
  }
}

// ---- camera rigs -----------------------------------------------------------------------------------------------------------

export const RIG_BODIES = ['Fixed', 'Follow', 'Orbit', 'Dolly'] as const;
export const RIG_AIMS = ['None', 'LookAt'] as const;

/**
 * A virtual camera (Cinemachine-style): it doesn't render; the CameraBrain on the real camera copies the highest-priority
 * enabled one, blending when it changes. Body: Fixed (its own transform), Follow (offset from `follow`, world or target-relative,
 * damped), Orbit (around `follow` at `distance`, mouse / gamepad driven), Dolly (on a Spline track, the nearest point to
 * `follow`). Aim: LookAt (`lookAt`, else `follow`) or None.
 */
export class VirtualCamera extends Component {
  @field({ type: 'int' }) priority = 10;
  @field({ type: 'gameobject' }) follow: GameObject | null = null;
  @field({ type: 'gameobject' }) lookAt: GameObject | null = null;
  @field({ type: 'enum', options: RIG_BODIES, header: 'Body' }) body: (typeof RIG_BODIES)[number] = 'Follow';
  @field({ visibleIf: (v: VirtualCamera) => v.body === 'Follow' }) offset = new Vector3(0, 3, -6);
  /** Follow offset turns with the target. */
  @field({ visibleIf: (v: VirtualCamera) => v.body === 'Follow' }) relativeToTarget = false;
  @field({ min: 0, max: 5, step: 0.05, visibleIf: (v: VirtualCamera) => v.body === 'Follow' || v.body === 'Dolly' }) damping = 0.3;
  @field({ min: 0.1, visibleIf: (v: VirtualCamera) => v.body === 'Orbit' }) distance = 6;
  @field({ visibleIf: (v: VirtualCamera) => v.body === 'Orbit' }) yaw = 0;
  @field({ min: -89, max: 89, visibleIf: (v: VirtualCamera) => v.body === 'Orbit' }) pitch = 20;
  /** Orbit with the mouse (right button held) / right stick. */
  @field({ visibleIf: (v: VirtualCamera) => v.body === 'Orbit' }) orbitInput = true;
  @field({ visibleIf: (v: VirtualCamera) => v.body === 'Orbit' }) orbitSpeed = 0.25;
  @field({ type: 'gameobject', visibleIf: (v: VirtualCamera) => v.body === 'Dolly' }) track: GameObject | null = null;
  @field({ visibleIf: (v: VirtualCamera) => v.body === 'Dolly' }) dollyOffset = new Vector3(0, 0, 0);
  @field({ type: 'enum', options: RIG_AIMS, header: 'Aim' }) aim: (typeof RIG_AIMS)[number] = 'LookAt';
  /** Point aimed at, in the target's space. */
  @field({ visibleIf: (v: VirtualCamera) => v.aim === 'LookAt' }) aimOffset = new Vector3(0, 1, 0);
  @field({ min: 1, max: 179, header: 'Lens' }) fov = 60;

  /** @internal pose computed this frame (world). */
  readonly _pos = new Vector3();
  readonly _rot = new Quaternion();
  private _init = false;

  /** @internal evaluates the rig (the brain calls it for the live cameras). */
  _evaluate(dt: number): void {
    const t = this.transform;
    const tgt = this.follow?.transform ?? null;
    let want = t.position;
    if (this.body === 'Follow' && tgt) {
      const off = this.relativeToTarget ? Vector3.TransformNormal(this.offset, tgt.worldMatrix) : this.offset;
      want = tgt.position.add(off);
    } else if (this.body === 'Orbit' && tgt) {
      if (this.orbitInput) {
        if (Input.getMouseButton(2)) {
          this.yaw += Input.mouseDeltaX * this.orbitSpeed;
          this.pitch = Math.min(89, Math.max(-89, this.pitch + Input.mouseDeltaY * this.orbitSpeed));
        }
        this.yaw += Input.getAxis('RightX') * 120 * dt;
        this.pitch = Math.min(89, Math.max(-89, this.pitch + Input.getAxis('RightY') * 90 * dt));
      }
      const y = (this.yaw * Math.PI) / 180;
      const p = (this.pitch * Math.PI) / 180;
      want = tgt.position.add(new Vector3(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)).scale(this.distance));
    } else if (this.body === 'Dolly') {
      const sp = this.track?.getComponent(Spline);
      if (sp) want = sp.evaluate(tgt ? sp.nearestT(tgt.position) : 0).add(this.dollyOffset);
    }
    const damp = this.body === 'Follow' || this.body === 'Dolly' ? this.damping : 0;
    if (!this._init || damp <= 0 || dt <= 0) this._pos.copyFrom(want);
    else Vector3.LerpToRef(this._pos, want, 1 - Math.exp(-dt / Math.max(1e-3, damp * 0.25)), this._pos);
    this._init = true;
    const look = this.lookAt ?? this.follow;
    if (this.aim === 'LookAt' && look) {
      const at = look.transform.position.add(this.aimOffset);
      const dir = at.subtract(this._pos);
      if (dir.lengthSquared() > 1e-8) Quaternion.FromLookDirectionLHToRef(dir.normalize(), Vector3.Up(), this._rot);
    } else this._rot.copyFrom(t.rotation);
    if (this.body !== 'Fixed') {
      // the virtual camera object shows where it is (editor / gizmos)
      t.position = this._pos.clone();
      t.rotation = this._rot.clone();
    }
  }
  /** Raises this camera above the others (the brain blends to it). */
  moveToTop(): void {
    let max = -Infinity;
    for (const v of VirtualCamera._all) if (v !== this) max = Math.max(max, v.priority);
    if (this.priority <= max) this.priority = max + 1;
  }
  /** @internal */ static readonly _all: VirtualCamera[] = [];
  awake(): void {
    VirtualCamera._all.push(this);
  }
  onDestroy(): void {
    const i = VirtualCamera._all.indexOf(this);
    if (i >= 0) VirtualCamera._all.splice(i, 1);
  }
}

/**
 * On the real Camera: drives it from the live VirtualCamera (highest priority, enabled, active), blending position / rotation /
 * fov over `blendTime` when the live camera changes; `shake(amplitude, seconds)` adds a decaying noise.
 */
export class CameraBrain extends Component {
  @field({ min: 0, step: 0.05 }) blendTime = 0.8;
  private _live: VirtualCamera | null = null;
  private _from: { p: Vector3; r: Quaternion; fov: number } | null = null;
  private _t = 1;
  private _shake = { amp: 0, time: 0, left: 0 };

  get liveCamera(): VirtualCamera | null {
    return this._live;
  }
  get isBlending(): boolean {
    return this._t < 1;
  }
  shake(amplitude = 0.3, seconds = 0.4): void {
    this._shake = { amp: amplitude, time: seconds, left: seconds };
  }

  lateUpdate(): void {
    const dt = Application.deltaTime;
    let best: VirtualCamera | null = null;
    for (const v of VirtualCamera._all) if (v.enabled && v.gameObject.activeInHierarchy && (!best || v.priority > best.priority)) best = v;
    for (const v of VirtualCamera._all) if (v.enabled && v.gameObject.activeInHierarchy) v._evaluate(dt);
    if (!best) return;
    const t = this.transform;
    const cam = this.gameObject.getComponent(Camera);
    if (best !== this._live) {
      if (this._live && this.blendTime > 0) {
        this._from = { p: t.position, r: t.rotation, fov: cam?.fov ?? best.fov };
        this._t = 0;
      }
      this._live = best;
    }
    let p = best._pos.clone();
    let r = best._rot.clone();
    let fov = best.fov;
    if (this._t < 1 && this._from) {
      this._t = Math.min(1, this._t + dt / this.blendTime);
      const k = this._t * this._t * (3 - 2 * this._t); // smoothstep
      p = Vector3.Lerp(this._from.p, p, k);
      r = Quaternion.Slerp(this._from.r, r, k);
      fov = this._from.fov + (fov - this._from.fov) * k;
    }
    if (this._shake.left > 0) {
      this._shake.left -= dt;
      const a = (this._shake.amp * Math.max(0, this._shake.left)) / this._shake.time;
      p.addInPlace(new Vector3((Math.random() * 2 - 1) * a, (Math.random() * 2 - 1) * a, 0).applyRotationQuaternion(r));
    }
    t.position = p;
    t.rotation = r;
    if (cam) cam.fov = fov;
  }
}

Types.register(Spline, 'Spline', 'component', { menu: 'Gameplay/Spline', single: true });
Types.register(SplineFollower, 'SplineFollower', 'component', { menu: 'Gameplay/Spline Follower', single: true });
Types.register(VirtualCamera, 'VirtualCamera', 'component', { menu: 'Camera/Virtual Camera', single: true });
Types.register(CameraBrain, 'CameraBrain', 'component', { menu: 'Camera/Camera Brain', single: true });

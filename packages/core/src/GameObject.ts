import { Matrix, Quaternion, Vector3, eulerDegFromQuat, quatFromEulerDeg } from './math';
import { Debug } from './Debug';
import { Types } from './reflection';
import type { Folder, Scene } from './Scene';

/**
 * GameObject / Transform / Component — RE-style: every GameObject has a Transform (shown as Global / Local in the Inspector,
 * not in its component list), any number of components, flags `updateSelf` (its components update) and `drawSelf` (its renderers
 * draw), and lives in a Folder of a Scene. Children are GameObjects whose Transform has a parent.
 */

let frameStamp = 1;
/** @internal advanced once per frame by the scene: invalidates cached world matrices. */
export function _nextTransformFrame(): void {
  frameStamp++;
}

export class Transform {
  readonly gameObject: GameObject;
  readonly localPosition = new Vector3(0, 0, 0);
  readonly localRotation = new Quaternion(0, 0, 0, 1);
  readonly localScale = new Vector3(1, 1, 1);
  private _parent: Transform | null = null;
  private readonly _children: Transform[] = [];
  private readonly _world = Matrix.Identity();
  private _worldStamp = 0;

  constructor(go: GameObject) {
    this.gameObject = go;
  }

  get parent(): Transform | null {
    return this._parent;
  }
  get children(): readonly Transform[] {
    return this._children;
  }

  /** Re-parents (keeps local values; `keepWorld` keeps the world placement instead). */
  setParent(p: Transform | null, keepWorld = false, index = -1): void {
    if (p === this._parent && index < 0) return;
    for (let q = p; q; q = q._parent) if (q === this) return; // no cycles
    const world = keepWorld ? this.worldMatrix.clone() : null;
    if (this._parent) {
      const i = this._parent._children.indexOf(this);
      if (i >= 0) this._parent._children.splice(i, 1);
    }
    this._parent = p;
    if (p) {
      if (index < 0 || index > p._children.length) p._children.push(this);
      else p._children.splice(index, 0, this);
    }
    if (world) {
      const local = p ? world.multiply(p.worldMatrix.clone().invert()) : world;
      local.decompose(this.localScale, this.localRotation, this.localPosition);
    }
    this._worldStamp = 0;
  }

  /** World matrix (cached for the current frame; call `markDirty()` after changing local values mid-frame). */
  get worldMatrix(): Matrix {
    if (this._worldStamp !== frameStamp) {
      Matrix.ComposeToRef(this.localScale, this.localRotation, this.localPosition, this._world);
      if (this._parent) this._world.multiplyToRef(this._parent.worldMatrix, this._world);
      this._worldStamp = frameStamp;
    }
    return this._world;
  }

  markDirty(): void {
    this._worldStamp = 0;
    for (const c of this._children) c.markDirty();
  }

  get position(): Vector3 {
    return this.worldMatrix.getTranslation();
  }
  set position(v: Vector3) {
    if (!this._parent) this.localPosition.copyFrom(v);
    else Vector3.TransformCoordinatesToRef(v, this._parent.worldMatrix.clone().invert(), this.localPosition);
    this.markDirty();
  }

  get rotation(): Quaternion {
    const q = new Quaternion();
    this.worldMatrix.decompose(undefined, q);
    return q;
  }
  set rotation(q: Quaternion) {
    if (!this._parent) this.localRotation.copyFrom(q);
    else {
      const pq = new Quaternion();
      this._parent.worldMatrix.decompose(undefined, pq);
      Quaternion.InverseToRef(pq, pq);
      pq.multiplyToRef(q, this.localRotation);
    }
    this.markDirty();
  }

  /** Local rotation as Euler angles in degrees. */
  get localEulerAngles(): Vector3 {
    return eulerDegFromQuat(this.localRotation);
  }
  set localEulerAngles(e: Vector3) {
    quatFromEulerDeg(e.x, e.y, e.z, this.localRotation);
    this.markDirty();
  }

  /** World forward (+Z, Babylon's left-handed convention). */
  get forward(): Vector3 {
    return Vector3.TransformNormal(Vector3.Forward(), this.worldMatrix).normalize();
  }
  get right(): Vector3 {
    return Vector3.TransformNormal(Vector3.Right(), this.worldMatrix).normalize();
  }
  get up(): Vector3 {
    return Vector3.TransformNormal(Vector3.Up(), this.worldMatrix).normalize();
  }

  // ---- RE-style names (docs/ai/naming.md); the camelCase members above are the legacy aliases ----
  /** World position (a copy; assign to move). */
  get Position(): Vector3 {
    return this.position;
  }
  set Position(v: Vector3) {
    this.position = v;
  }
  /** World rotation (a copy; assign to turn). */
  get Rotation(): Quaternion {
    return this.rotation;
  }
  set Rotation(q: Quaternion) {
    this.rotation = q;
  }
  /** Local position (the live vector: call `markDirty()` after editing it in place, or assign). */
  get LocalPosition(): Vector3 {
    return this.localPosition;
  }
  set LocalPosition(v: Vector3) {
    this.localPosition.copyFrom(v);
    this.markDirty();
  }
  get LocalRotation(): Quaternion {
    return this.localRotation;
  }
  set LocalRotation(q: Quaternion) {
    this.localRotation.copyFrom(q);
    this.markDirty();
  }
  get LocalScale(): Vector3 {
    return this.localScale;
  }
  set LocalScale(v: Vector3) {
    this.localScale.copyFrom(v);
    this.markDirty();
  }
  /** Local rotation as Euler degrees. */
  get LocalEulerAngle(): Vector3 {
    return this.localEulerAngles;
  }
  set LocalEulerAngle(e: Vector3) {
    this.localEulerAngles = e;
  }
  /** World rotation as Euler degrees. */
  get EulerAngle(): Vector3 {
    return eulerDegFromQuat(this.rotation);
  }
  set EulerAngle(e: Vector3) {
    this.rotation = quatFromEulerDeg(e.x, e.y, e.z);
  }
  get WorldMatrix(): Matrix {
    return this.worldMatrix;
  }
  get LocalMatrix(): Matrix {
    return Matrix.Compose(this.localScale, this.localRotation, this.localPosition);
  }
  /** World right / up / forward axes. */
  get AxisX(): Vector3 {
    return this.right;
  }
  get AxisY(): Vector3 {
    return this.up;
  }
  get AxisZ(): Vector3 {
    return this.forward;
  }
  get Parent(): Transform | null {
    return this._parent;
  }
  /** First child (walk siblings with `Next`). */
  get Child(): Transform | null {
    return this._children[0] ?? null;
  }
  /** Next sibling under the same parent. */
  get Next(): Transform | null {
    const sib = this._parent?._children;
    if (!sib) return null;
    return sib[sib.indexOf(this) + 1] ?? null;
  }
  get Children(): readonly Transform[] {
    return this._children;
  }
  /** Every descendant Transform, depth first (the joints of a model hierarchy). */
  get Joints(): Transform[] {
    const out: Transform[] = [];
    const walk = (t: Transform): void => {
      for (const c of t._children) {
        out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  /** Descendant joint by name (depth first), or null. */
  getJointByName(name: string): Transform | null {
    for (const c of this._children) {
      if (c.gameObject.name === name) return c;
      const r = c.getJointByName(name);
      if (r) return r;
    }
    return null;
  }
  get GameObject(): GameObject {
    return this.gameObject;
  }

  translate(x: number, y: number, z: number, space: 'self' | 'world' = 'self'): void {
    const d = new Vector3(x, y, z);
    if (space === 'self') Vector3.TransformNormalToRef(d, Matrix.FromQuaternionToRef(this.localRotation, new Matrix()), d);
    this.localPosition.addInPlace(d);
    this.markDirty();
  }

  /** Rotates by Euler degrees around local axes. */
  rotate(x: number, y: number, z: number): void {
    const q = quatFromEulerDeg(x, y, z);
    this.localRotation.multiplyInPlace(q);
    this.markDirty();
  }

  lookAt(target: Vector3): void {
    const p = this.position;
    const d = target.subtract(p);
    if (d.lengthSquared() < 1e-12) return;
    const yaw = Math.atan2(d.x, d.z);
    const pitch = -Math.atan2(d.y, Math.hypot(d.x, d.z));
    this.rotation = Quaternion.RotationYawPitchRoll(yaw, pitch, 0);
  }
}

export abstract class Component {
  /** Owner (set when added). */
  gameObject!: GameObject;
  /** @internal */ _enabled = true;
  /** Disabled components don't update (renderers don't draw). In play mode, turning it on / off calls onEnable / onDisable. */
  get enabled(): boolean {
    return this._enabled;
  }
  set enabled(v: boolean) {
    if (v === this._enabled) return;
    this._enabled = v;
    const s = this.gameObject?.scene;
    if (!this._awoken || !s?.playing) return;
    s._setLive(this, v && this.gameObject.activeInHierarchy);
  }
  /** @internal */ _started = false;
  /** @internal */ _awoken = false;
  /** @internal onEnable was called last (enabled and its object active in the hierarchy), not onDisable. */ _enableCalled = false;
  /** @internal */ _destroyCtl: AbortController | null = null;

  /**
   * Aborted when this component is destroyed (its object destroyed, the component removed, the scene ended): pass it to
   * `wait(seconds, signal)` / `fetch` / tweens so async work stops with the object (≈ Unity's destroyCancellationToken).
   */
  get DestroySignal(): AbortSignal {
    this._destroyCtl ??= new AbortController();
    return this._destroyCtl.signal;
  }
  /** @internal the scene destroyed this component. */
  _abortDestroy(): void {
    this._destroyCtl?.abort(new DOMException('Component destroyed', 'AbortError'));
  }

  get transform(): Transform {
    return this.gameObject.transform;
  }
  // ---- RE-style names (docs/ai/naming.md) ----
  get GameObject(): GameObject {
    return this.gameObject;
  }
  get Transform(): Transform {
    return this.gameObject.transform;
  }
  get Enabled(): boolean {
    return this._enabled;
  }
  set Enabled(v: boolean) {
    this.enabled = v;
  }
  get scene(): Scene {
    return this.gameObject.scene!;
  }
  getComponent<T extends Component>(type: abstract new (...a: never[]) => T): T | null {
    return this.gameObject.getComponent(type);
  }

  /** Resolves after `seconds` of play time (`await this.wait(1)`); never resolves if this object is destroyed first. */
  wait(seconds: number, signal?: AbortSignal): Promise<void> {
    const s = this.gameObject?.scene;
    return s ? s.wait(seconds, this, signal) : new Promise(() => {});
  }

  /** Calls `fn` after `seconds` of play time (not if this object is destroyed first). */
  invoke(fn: () => void, seconds: number): void {
    const gen = this._invokeGen;
    void this.wait(seconds).then(() => this._invokeGen === gen && fn());
  }

  /** Calls `fn` after `delay`, then every `interval` seconds of play time, until `cancelInvoke()` or the object is destroyed. */
  invokeRepeating(fn: () => void, delay: number, interval: number): void {
    const gen = this._invokeGen;
    const s = this.gameObject?.scene;
    if (!s) return;
    // scheduled on a fixed grid (start + delay + k · interval): no drift from frame granularity
    let next = s.time + Math.max(0, delay);
    const step = Math.max(1e-4, interval);
    const tick = () =>
      void this.wait(next - s.time).then(() => {
        if (this._invokeGen !== gen) return;
        fn();
        next += step;
        tick();
      });
    tick();
  }

  /**
   * Runs a generator over play frames: `yield` (or `yield null`) = next frame, `yield 0.5` = half a second, `yield promise` = until it
   * settles, `yield* other()` nests. Stops with `stopCoroutine(handle)` / `stopAllCoroutines()` or when the object is destroyed.
   */
  startCoroutine(gen: Generator<unknown, unknown, unknown>): { stopped: boolean } {
    const handle = { stopped: false };
    const all = this._coGen;
    const run = async () => {
      let r = gen.next();
      while (!r.done) {
        if (handle.stopped || this._coGen !== all) return;
        const v = r.value;
        if (typeof v === 'number') await this.wait(v);
        else if (v && typeof (v as Promise<unknown>).then === 'function') await (v as Promise<unknown>);
        else await this.wait(0);
        if (handle.stopped || this._coGen !== all || this.gameObject?.destroyed) return;
        r = gen.next();
      }
    };
    void run();
    return handle;
  }
  stopCoroutine(handle: { stopped: boolean }): void {
    handle.stopped = true;
  }
  stopAllCoroutines(): void {
    this._coGen++;
  }
  /** @internal */ _coGen = 0;

  /** Cancels this component's pending `invoke` / `invokeRepeating` calls. */
  cancelInvoke(): void {
    this._invokeGen++;
  }
  /** @internal bumped by cancelInvoke */ _invokeGen = 0;

  /** Lifecycle (play mode): awake once when created, start before its first update. */
  awake?(): void;
  start?(): void;
  update?(): void;
  lateUpdate?(): void;
  /** Every physics step (Physics.fixedDeltaTime), before the simulation. */
  fixedUpdate?(): void;
  onDestroy?(): void;
  /** Physics callbacks (components of the object that owns the collider / body). */
  onCollisionEnter?(c: import('./Physics').Collision): void;
  onCollisionExit?(c: import('./Physics').Collision): void;
  onTriggerEnter?(other: GameObject): void;
  onTriggerExit?(other: GameObject): void;
  /** Edit mode too: called when a field changed in the Inspector. */
  onValidate?(): void;
  /** Play mode: after awake (when enabled) and whenever `enabled` turns on; onDisable when it turns off or before onDestroy. */
  onEnable?(): void;
  onDisable?(): void;
  /** Mouse over the object's collider (play mode, through Camera.main; see MouseEvents.ts). */
  onMouseEnter?(): void;
  onMouseOver?(): void;
  onMouseExit?(): void;
  onMouseDown?(): void;
  onMouseDrag?(): void;
  onMouseUp?(): void;
  /** Released over the same object it was pressed on. */
  onMouseUpAsButton?(): void;
  /** Pointer handlers (EventSystem.ts): UI elements and collider objects under the pointer, bubbling to ancestors. */
  onPointerEnter?(e: import('./EventSystem').PointerEventData): void;
  onPointerExit?(e: import('./EventSystem').PointerEventData): void;
  onPointerDown?(e: import('./EventSystem').PointerEventData): void;
  onPointerUp?(e: import('./EventSystem').PointerEventData): void;
  onPointerClick?(e: import('./EventSystem').PointerEventData): void;
  onBeginDrag?(e: import('./EventSystem').PointerEventData): void;
  onDrag?(e: import('./EventSystem').PointerEventData): void;
  onEndDrag?(e: import('./EventSystem').PointerEventData): void;
  onScroll?(e: import('./EventSystem').PointerEventData): void;
  /** A Joint of this object broke (force in newtons). */
  onJointBreak?(force: number): void;
  /** Editor only: draw helper lines with `Gizmos` every frame / when the object is selected. */
  onDrawGizmos?(): void;
  onDrawGizmosSelected?(): void;
}

/** Base of gameplay scripts (RE's via.Behavior). Exported Behavior subclasses of project scripts become components. */
export abstract class Behavior extends Component {}

let nextId = 1;

export class GameObject {
  /** Unique within its scene (scene files reference GameObjects by id). */
  id: number;
  name: string;
  tag = '';
  /** Physics layer (0–15, names in Physics.layers): collisions follow the layer matrix, queries filter by layer mask. */
  layer = 0;
  /** Components update (RE's UpdateSelf). */
  updateSelf = true;
  /** Renderers draw (RE's DrawSelf). */
  drawSelf = true;
  readonly transform: Transform;
  readonly components: Component[] = [];
  /** @internal set by Scene / Folder. */ _folder: Folder | null = null;
  /** @internal */ _scene: Scene | null = null;
  /** Prefab file this object is an instance of (set on the instance root only). */
  prefab: string | null = null;
  /** @internal id of the matching object inside the prefab file (every object of an instance; null = added to the instance). */
  _prefabId: number | null = null;
  /** @internal inside an instance: root of a prefab nested in that prefab (its path) */
  _nestedPrefab: string | null = null;
  /** @internal inside an instance: id of the object in the nested prefab's file */
  _nestedPid: number | null = null;
  /** @internal kept when the scene changes (SceneManager.dontDestroyOnLoad; root objects). */
  _dontDestroy = false;
  /** @internal compact JSON of an instance whose prefab could not be loaded (saved back unchanged). */
  _prefabCompact: unknown = null;
  /** @internal */ _destroyed = false;
  /** Bumped when the component list changes (renderers cache by it). */
  componentsVersion = 0;

  constructor(name = 'GameObject', id?: number) {
    this.name = name;
    this.id = id ?? nextId++;
    if (this.id >= nextId) nextId = this.id + 1;
    this.transform = new Transform(this);
  }

  get scene(): Scene | null {
    return this._scene ?? this.parent?.scene ?? null;
  }
  get folder(): Folder | null {
    return this._folder ?? this.parent?.folder ?? null;
  }
  get parent(): GameObject | null {
    return this.transform.parent?.gameObject ?? null;
  }
  get children(): GameObject[] {
    return this.transform.children.map((t) => t.gameObject);
  }
  get destroyed(): boolean {
    return this._destroyed;
  }

  /** Updates and draws (both `updateSelf` and `drawSelf`); setting it turns both on / off, like hiding a menu. */
  get active(): boolean {
    return this.updateSelf && this.drawSelf;
  }
  set active(v: boolean) {
    this.updateSelf = this.drawSelf = v;
  }

  /** Active in the hierarchy: its folders are active and it (and its parents) update. */
  get activeInHierarchy(): boolean {
    for (let g: GameObject | null = this; g; g = g.parent) if (!g.updateSelf) return false;
    const f = this.folder;
    return !f || f.activeInHierarchy;
  }
  get visibleInHierarchy(): boolean {
    for (let g: GameObject | null = this; g; g = g.parent) if (!g.drawSelf) return false;
    const f = this.folder;
    return !f || f.activeInHierarchy;
  }

  addComponent<T extends Component>(type: (new () => T) | string): T {
    const ctor = typeof type === 'string' ? (Types.get(type)?.ctor as (new () => T) | undefined) : type;
    if (!ctor) throw new Error(`Unknown component type '${String(type)}'`);
    const c = new ctor();
    this._attach(c);
    return c;
  }

  /** @internal attaches an instance (deserialization / duplication). */
  _attach(c: Component, index = -1): void {
    c.gameObject = this;
    if (index < 0 || index >= this.components.length) this.components.push(c);
    else this.components.splice(index, 0, c);
    this.componentsVersion++;
    this.scene?._componentAdded(c);
  }

  getComponent<T extends Component>(type: (abstract new (...a: never[]) => T) | string): T | null {
    if (typeof type === 'string') return (this.components.find((c) => Types.nameOf(c.constructor) === type) as T) ?? null;
    return (this.components.find((c) => c instanceof type) as T) ?? null;
  }
  getComponents<T extends Component>(type: abstract new (...a: never[]) => T): T[] {
    return this.components.filter((c) => c instanceof type) as T[];
  }
  getComponentInChildren<T extends Component>(type: abstract new (...a: never[]) => T): T | null {
    const own = this.getComponent(type);
    if (own) return own;
    for (const c of this.children) {
      const r = c.getComponentInChildren(type);
      if (r) return r;
    }
    return null;
  }

  removeComponent(c: Component): void {
    const i = this.components.indexOf(c);
    if (i < 0) return;
    this.scene?._componentRemoved(c);
    this.components.splice(i, 1);
    this.componentsVersion++;
  }

  /** Destroys at the end of the frame (immediately outside play mode). */
  destroy(): void {
    const s = this.scene;
    if (s) s.destroy(this);
    else this._destroyed = true;
  }

  // ---- RE-style names (docs/ai/naming.md); camelCase members are the legacy aliases ----
  get Name(): string {
    return this.name;
  }
  set Name(v: string) {
    this.name = v;
  }
  get Tag(): string {
    return this.tag;
  }
  set Tag(v: string) {
    this.tag = v;
  }
  get Layer(): number {
    return this.layer;
  }
  set Layer(v: number) {
    this.layer = v;
  }
  get UpdateSelf(): boolean {
    return this.updateSelf;
  }
  set UpdateSelf(v: boolean) {
    this.updateSelf = v;
  }
  get DrawSelf(): boolean {
    return this.drawSelf;
  }
  set DrawSelf(v: boolean) {
    this.drawSelf = v;
  }
  /** Effective update state (parents + folders). */
  get Update(): boolean {
    return this.activeInHierarchy;
  }
  /** Effective draw state (parents + folders). */
  get Draw(): boolean {
    return this.visibleInHierarchy;
  }
  get Active(): boolean {
    return this.active;
  }
  set Active(v: boolean) {
    this.active = v;
  }
  get Transform(): Transform {
    return this.transform;
  }
  get Folder(): Folder | null {
    return this.folder;
  }
  get Components(): readonly Component[] {
    return this.components;
  }
  /** False once destroyed. */
  get Valid(): boolean {
    return !this._destroyed;
  }
  /** Adds a component (legacy alias: addComponent). */
  createComponent<T extends Component>(type: (new () => T) | string): T {
    return this.addComponent(type);
  }
  /** Destroys `go` at the end of the frame (immediately outside play mode). */
  static destroy(go: GameObject): void {
    go.destroy();
  }

  /** This object and every descendant, depth first. */
  *selfAndDescendants(): Generator<GameObject> {
    yield this;
    for (const t of this.transform.children) yield* t.gameObject.selfAndDescendants();
  }

  /** Child by name, or by path `Arm/Hand`. */
  find(path: string): GameObject | null {
    let cur: GameObject | null = this;
    for (const part of path.split('/')) {
      cur = cur?.children.find((c) => c.name === part) ?? null;
      if (!cur) return null;
    }
    return cur;
  }
}

/** @internal next free GameObject id (deserialization keeps saved ids). */
export function _reserveIds(maxId: number): void {
  if (maxId >= nextId) nextId = maxId + 1;
}
/** @internal a fresh GameObject id. */
export function _newId(): number {
  return nextId++;
}

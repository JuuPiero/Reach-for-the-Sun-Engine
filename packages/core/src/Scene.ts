import { Application } from './Application';
import { Debug } from './Debug';
import { Behavior, Component, GameObject, _nextTransformFrame } from './GameObject';
import { Input } from './Input';
import { Physics } from './Physics';
import { Profiler } from './Profiler';
import { Types } from './reflection';
import type { SceneTimer, Tween } from './Tween';

/**
 * Folder / Scene — RE-style organisation: a scene is a tree of Folders (each can be switched off as a whole) holding root
 * GameObjects. Play mode runs the components' lifecycle: awake (when created), start (before the first update), update,
 * lateUpdate, onDestroy (destruction is deferred to the end of the frame).
 */
let folderLoader: ((f: Folder) => Promise<void>) | null = null;
/** @internal installed by sceneLoader.ts (serialization would be an import cycle). */
export function _setFolderLoader(f: (folder: Folder) => Promise<void>): void {
  folderLoader = f;
}

export class Folder {
  name: string;
  /** Inactive folders neither update nor draw anything inside (RE's folder activation). */
  active = true;
  readonly folders: Folder[] = [];
  readonly gameObjects: GameObject[] = [];
  parent: Folder | null = null;
  /** @internal */ _scene: Scene | null = null;
  /**
   * Linked scene (RE: a folder streaming a sub-scene): the folder's content lives in that `.scn.json` and is loaded / unloaded
   * at run time (`loadScene` / `unloadScene`, `SceneManager.loadAdditive`). The editor loads it for editing and saves it back.
   */
  scenePath: string | null = null;
  /** Load the linked scene when the scene is loaded (game). Off = scripts load it when needed. */
  autoLoad = true;
  /** @internal the linked content is in the folder. */
  _linkedLoaded = false;
  /** @internal created by SceneManager.loadAdditive (removed again on unload). */
  _additive = false;
  private _loading: Promise<void> | null = null;

  constructor(name = 'Folder') {
    this.name = name;
  }

  get sceneLoaded(): boolean {
    return this._linkedLoaded;
  }
  /** Loads the linked scene's content into this folder (objects start like instantiated ones in play mode). */
  loadScene(): Promise<void> {
    if (!this.scenePath || this._linkedLoaded) return Promise.resolve();
    if (!folderLoader) return Promise.reject(new Error('Folder.loadScene: core not initialised'));
    this._loading ??= folderLoader(this).finally(() => (this._loading = null));
    return this._loading;
  }
  /** Removes the linked content (onDestroy in play mode). */
  unloadScene(): void {
    if (!this.scenePath || !this._linkedLoaded) return;
    const s = this.scene;
    for (const f of [...this.allFolders()]) for (const g of [...f.gameObjects]) (s ? s.destroy(g) : f.remove(g));
    for (const f of [...this.folders]) this.removeFolder(f);
    this._linkedLoaded = false;
    if (s) s.version++;
  }

  get scene(): Scene | null {
    return this._scene ?? this.parent?.scene ?? null;
  }
  get activeInHierarchy(): boolean {
    for (let f: Folder | null = this; f; f = f.parent) if (!f.active) return false;
    return true;
  }
  get path(): string {
    const parts: string[] = [];
    for (let f: Folder | null = this; f && f.parent; f = f.parent) parts.unshift(f.name);
    return parts.join('/');
  }

  addFolder(f: Folder | string, index = -1): Folder {
    const folder = typeof f === 'string' ? new Folder(f) : f;
    folder.parent?.removeFolder(folder);
    folder.parent = this;
    if (index < 0 || index > this.folders.length) this.folders.push(folder);
    else this.folders.splice(index, 0, folder);
    return folder;
  }
  removeFolder(f: Folder): void {
    const i = this.folders.indexOf(f);
    if (i >= 0) this.folders.splice(i, 1);
    f.parent = null;
  }

  /** Adds a root GameObject (detaches it from its parent / previous folder). */
  add(go: GameObject, index = -1): void {
    go.transform.setParent(null);
    go._folder?.remove(go);
    go._folder = this;
    go._scene = this.scene;
    if (index < 0 || index > this.gameObjects.length) this.gameObjects.push(go);
    else this.gameObjects.splice(index, 0, go);
  }
  remove(go: GameObject): void {
    const i = this.gameObjects.indexOf(go);
    if (i >= 0) this.gameObjects.splice(i, 1);
    if (go._folder === this) go._folder = null;
  }

  /** Folder by path below this one (`Enemies/Wave1`). */
  findFolder(path: string): Folder | null {
    let cur: Folder | null = this;
    for (const part of path.split('/').filter(Boolean)) {
      cur = cur?.folders.find((f) => f.name === part) ?? null;
      if (!cur) return null;
    }
    return cur;
  }

  *allFolders(): Generator<Folder> {
    yield this;
    for (const f of this.folders) yield* f.allFolders();
  }

  // ---- RE-style names (docs/ai/naming.md); camelCase members are the legacy aliases ----
  get Name(): string {
    return this.name;
  }
  set Name(v: string) {
    this.name = v;
  }
  get Path(): string {
    return this.path;
  }
  get Active(): boolean {
    return this.active;
  }
  set Active(v: boolean) {
    this.active = v;
  }
  get Parent(): Folder | null {
    return this.parent;
  }
  /** Sub-folders. */
  get Children(): readonly Folder[] {
    return this.folders;
  }
  /** Root GameObjects of this folder. */
  get GameObjects(): readonly GameObject[] {
    return this.gameObjects;
  }
  activate(): void {
    this.active = true;
  }
  deactivate(): void {
    this.active = false;
  }
  /** Folder by path below this one (legacy alias: findFolder). */
  find(path: string): Folder | null {
    return this.findFolder(path);
  }
}

export class Scene {
  name: string;
  /** Project path of the scene file (`Assets/Scenes/Main.scn.json`), null for unsaved scenes. */
  path: string | null = null;
  readonly root: Folder;
  /** Play mode: lifecycle runs. */
  playing = false;
  private readonly _toStart: Component[] = [];
  private readonly _toDestroy: GameObject[] = [];
  private _physicsTime = 0;
  /** Seconds of play in this scene (timers / tweens). */
  time = 0;
  /** Frames stepped in play mode. */
  frameCount = 0;
  /** @internal */ _timers: SceneTimer[] = [];
  /** @internal */ _tweens: Tween[] = [];

  /** Resolves after `seconds` of play time (`owner` destroyed first = never). */
  wait(seconds: number, owner: object | null = null, signal?: AbortSignal): Promise<void> {
    if (!signal) return new Promise((resolve) => this._timers.push({ at: this.time + Math.max(0, seconds), resolve, owner, cancelled: false }));
    // with a signal: rejects with its reason (an AbortError) when it aborts first
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      const t: SceneTimer = { at: this.time + Math.max(0, seconds), resolve: () => (signal.removeEventListener('abort', onAbort), resolve()), owner, cancelled: false };
      const onAbort = () => {
        t.cancelled = true;
        reject(signal.reason);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this._timers.push(t);
    });
  }
  /** Bumped by structural changes (objects / folders added, removed, moved). */
  version = 0;
  /** @internal mouse messages (MouseEvents.ts installs it; no import cycle with Camera). */
  static _mouseHook: ((s: Scene) => void) | null = null;

  constructor(name = 'Scene') {
    this.name = name;
    this.root = new Folder('Root');
    this.root._scene = this;
  }

  /** Every GameObject (root objects and their descendants), folder order. */
  allGameObjects(): GameObject[] {
    const out: GameObject[] = [];
    for (const f of this.root.allFolders()) for (const g of f.gameObjects) for (const d of g.selfAndDescendants()) out.push(d);
    return out;
  }

  findById(id: number): GameObject | null {
    for (const g of this.allGameObjects()) if (g.id === id) return g;
    return null;
  }
  /** First GameObject named `name` (or a `Root/Child` path from a root object). */
  find(name: string): GameObject | null {
    if (name.includes('/')) {
      const [first, ...rest] = name.split('/');
      const root = this.allGameObjects().find((g) => !g.parent && g.name === first);
      return root ? (rest.length ? root.find(rest.join('/')) : root) : null;
    }
    return this.allGameObjects().find((g) => g.name === name) ?? null;
  }
  findWithTag(tag: string): GameObject[] {
    return this.allGameObjects().filter((g) => g.tag === tag);
  }
  /** Every component of a type in the scene. */
  findComponents<T extends Component>(type: abstract new (...a: never[]) => T): T[] {
    const out: T[] = [];
    for (const g of this.allGameObjects()) for (const c of g.components) if (c instanceof type) out.push(c);
    return out;
  }

  /** Creates a GameObject in a folder (default: root folder) or under a parent. */
  createGameObject(name = 'GameObject', where: Folder | GameObject | null = null): GameObject {
    const go = new GameObject(name);
    this.add(go, where);
    return go;
  }

  /** Adds an object (and its children) to the scene: into a folder or under a parent GameObject. */
  add(go: GameObject, where: Folder | GameObject | null = null, index = -1): void {
    if (where instanceof GameObject) {
      go._folder?.remove(go);
      go._folder = null;
      go._scene = null;
      go.transform.setParent(where.transform, false, index);
    } else (where ?? this.root).add(go, index);
    this.version++;
    if (this.playing) for (const d of go.selfAndDescendants()) for (const c of d.components) this._componentAdded(c);
  }

  /** Destroys an object and its children (end of frame in play mode). */
  destroy(go: GameObject): void {
    if (go._destroyed) return;
    if (this.playing) {
      if (!this._toDestroy.includes(go)) this._toDestroy.push(go);
      return;
    }
    this._remove(go);
  }

  private _remove(go: GameObject): void {
    for (const d of [...go.selfAndDescendants()].reverse()) {
      if (this.playing) for (const c of d.components) this._destroyComponent(c);
      d._destroyed = true;
    }
    if (go.parent) go.transform.setParent(null);
    go._folder?.remove(go);
    go._scene = null;
    this.version++;
  }

  /** Lifecycle of a component going away in play: onDisable (when live), onDestroy (when awoken), DestroySignal aborted. */
  private _destroyComponent(c: Component): void {
    this._setLive(c, false);
    if (c._awoken && c.onDestroy) this._call(c, c.onDestroy);
    c._abortDestroy();
  }

  private _call(c: Component, f: () => void): void {
    try {
      f.call(c);
    } catch (e) {
      Debug.exception(e, c);
    }
  }

  /**
   * @internal onEnable / onDisable on changes of "live" = enabled and the object active in the hierarchy (component `enabled`,
   * object update flags, folder activation). Component setters call it at once; activation changes are found at the start of
   * every play frame (`_syncLive`).
   */
  _setLive(c: Component, live: boolean): void {
    if (c._enableCalled === live || !c._awoken) return;
    c._enableCalled = live;
    const f = live ? c.onEnable : c.onDisable;
    if (f) this._call(c, f);
  }
  private _syncLive(): void {
    for (const g of this.allGameObjects()) {
      if (g._destroyed) continue;
      let active: boolean | null = null;
      for (const c of g.components) {
        if (!c._awoken) continue;
        const want = c.enabled && (active ??= g.activeInHierarchy);
        if (want !== c._enableCalled) this._setLive(c, want);
      }
    }
  }

  /** @internal */
  _componentAdded(c: Component): void {
    if (!this.playing) return;
    this._awake(c);
    this._toStart.push(c);
  }
  /** @internal */
  _componentRemoved(c: Component): void {
    if (this.playing) this._destroyComponent(c);
    const i = this._toStart.indexOf(c);
    if (i >= 0) this._toStart.splice(i, 1);
  }

  private _awake(c: Component): void {
    if (c._awoken) return;
    c._awoken = true;
    if (c.awake) this._call(c, c.awake);
    this._setLive(c, c.enabled && c.gameObject.activeInHierarchy);
  }

  /** Enters play mode: every component awakes, then starts on the first frame. */
  begin(): void {
    if (this.playing) return;
    this.playing = true;
    const all = this.allGameObjects().flatMap((g) => g.components);
    for (const c of all) this._awake(c);
    this._toStart.push(...all);
  }

  /** @internal scene switch: takes the objects marked dontDestroyOnLoad out of this scene (no onDestroy), for the next one. */
  _takePersistent(): GameObject[] {
    const out = this.allGameObjects().filter((g) => g._dontDestroy && !g.parent && !g._destroyed);
    for (const g of out) {
      g._folder?.remove(g);
      g._scene = null;
    }
    if (out.length) this.version++;
    return out;
  }

  /** Leaves play mode (onDisable / onDestroy of everything awoken). */
  end(): void {
    if (!this.playing) return;
    for (const g of this.allGameObjects()) for (const c of g.components) this._destroyComponent(c);
    this.playing = false;
    Debug._clearLines();
    this._toStart.length = 0;
    this._toDestroy.length = 0;
    this._physicsTime = 0;
    for (const t of this._tweens) t.kill();
    this._tweens = [];
    this._timers = [];
    Physics.provider?.dispose(this);
  }

  /** One frame (play mode runs the lifecycle; edit mode only refreshes transforms). */
  step(dt: number): void {
    _nextTransformFrame();
    if (!this.playing) return;
    this.frameCount++;
    Application._tick(dt);
    Input._beginFrame();
    Debug._beginFrame();
    this._syncLive();
    const prof = Profiler.enabled;
    const deep = prof && Profiler.deep;
    const runs = (c: Component) => c.enabled && !c.gameObject._destroyed && c.gameObject.activeInHierarchy;
    /** One lifecycle call (exceptions to the Console; per component type timing when profiling deeply). */
    const call = (c: Component, f: () => void, phase: string) => {
      const t0 = deep ? performance.now() : 0;
      try {
        f.call(c);
      } catch (e) {
        Debug.exception(e, c);
      }
      if (deep) Profiler.addTime(Types.nameOf(c.constructor), performance.now() - t0, phase);
    };
    if (prof) Profiler.beginSample('Start');
    if (this._toStart.length) {
      const list = this._toStart.splice(0);
      for (const c of list) {
        if (c._started || c.gameObject._destroyed) continue;
        if (!runs(c)) {
          this._toStart.push(c);
          continue;
        }
        c._started = true;
        if (c.start) call(c, c.start, 'Start');
      }
    }
    if (prof) Profiler.endSample();
    // fixed-rate physics: fixedUpdate, then one simulation step (callbacks fire inside the provider's step)
    Physics._setActiveScene(this);
    const fdt = Physics.fixedDeltaTime;
    this._physicsTime += Application.deltaTime;
    let steps = 0;
    while (this._physicsTime >= fdt && steps < Physics.maxSubSteps) {
      this._physicsTime -= fdt;
      steps++;
      if (prof) Profiler.beginSample('FixedUpdate');
      for (const g of this.allGameObjects()) for (const c of g.components) if (c.fixedUpdate && c._started && runs(c)) call(c, c.fixedUpdate, 'FixedUpdate');
      if (prof) {
        Profiler.endSample();
        Profiler.beginSample('Physics');
      }
      Physics.provider?.step(this, fdt);
      if (prof) Profiler.endSample();
    }
    if (steps === Physics.maxSubSteps) this._physicsTime = Math.min(this._physicsTime, fdt);
    Scene._mouseHook?.(this);
    const all = this.allGameObjects();
    if (prof) Profiler.beginSample('Update');
    for (const g of all) for (const c of g.components) if (c.update && c._started && runs(c)) call(c, c.update, 'Update');
    if (prof) {
      Profiler.endSample();
      Profiler.beginSample('Timers / Tweens');
    }
    // timers (Behavior.wait / invoke) and tweens, in play time
    this.time += Application.deltaTime;
    if (this._timers.length) {
      const now = this.time + 1e-9; // float sums of frame times (0.1 × 8 = 0.7999…)
      const due = this._timers.filter((t) => t.at <= now);
      if (due.length) {
        this._timers = this._timers.filter((t) => t.at > now);
        for (const t of due) {
          const owner = t.owner as { gameObject?: { destroyed: boolean } } | null;
          if (t.cancelled || owner?.gameObject?.destroyed) continue;
          try {
            t.resolve();
          } catch (e) {
            Debug.exception(e);
          }
        }
      }
    }
    if (this._tweens.length) {
      const dt = Application.deltaTime;
      this._tweens = this._tweens.filter((tw) => {
        try {
          return tw._advance(dt);
        } catch (e) {
          Debug.exception(e);
          return false;
        }
      });
    }
    if (prof) {
      Profiler.endSample();
      Profiler.beginSample('LateUpdate');
    }
    for (const g of all) for (const c of g.components) if (c.lateUpdate && c._started && runs(c)) call(c, c.lateUpdate, 'LateUpdate');
    if (prof) Profiler.endSample();
    if (this._toDestroy.length) for (const g of this._toDestroy.splice(0)) this._remove(g);
    if (prof) {
      Profiler.setCounter('Objects', all.length);
      Profiler.setCounter('Physics steps', steps);
    }
    Input._endFrame();
    _nextTransformFrame();
  }

  /** Behaviors in the scene (debugging / tools). */
  get behaviors(): Behavior[] {
    return this.findComponents(Behavior);
  }

  // ---- RE-style names (docs/ai/naming.md); camelCase members are the legacy aliases ----
  get Name(): string {
    return this.name;
  }
  get Path(): string | null {
    return this.path;
  }
  /** Frames stepped in play mode. */
  get FrameCount(): number {
    return this.frameCount;
  }
  /** Seconds of play in this scene (scaled). */
  get Time(): number {
    return this.time;
  }
  get RootFolder(): Folder {
    return this.root;
  }
  /** First GameObject named `name` (or a `Root/Child` path). Legacy alias: find. */
  findGameObject(name: string): GameObject | null {
    return this.find(name);
  }
  /** Every GameObject named `name`. */
  findGameObjects(name: string): GameObject[] {
    return this.allGameObjects().filter((g) => g.name === name);
  }
  /** Legacy alias: findWithTag. */
  findGameObjectsWithTag(tag: string): GameObject[] {
    return this.findWithTag(tag);
  }
}

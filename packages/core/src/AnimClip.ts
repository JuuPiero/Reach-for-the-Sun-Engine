import { Debug } from './Debug';
import type { GameObject } from './GameObject';
import { Color3, Vector3, eulerDegFromQuat, quatFromEulerDeg } from './math';
import { Types } from './reflection';

/**
 * Property animation clips (`.anim.json`): keyframed numbers driving Transform channels and component fields of an object and
 * its children (RE's property motion / Unity's Animation clips). Format (contract):
 * `{ format: 1, kind: 'AnimClip', length, frameRate, loop,
 *    curves: [{ path, property, keys: [[time, value], ...], interp?: 'linear' | 'step' | 'smooth' }],
 *    events: [{ time, method, arg? }] }`
 * - `path`: child names from the animated object ('' = the object itself, 'Arm/Hand').
 * - `property`: `position.x|y|z`, `rotation.x|y|z` (local euler degrees), `scale.x|y|z` (local), `active` (≥ 0.5 = update +
 *   draw on), or `<ComponentType>.<field>` for number / int / boolean fields and `<ComponentType>.<field>.x|y|z|r|g|b` for
 *   Vector3 / Color3 fields (first component of that type on the object).
 * - `smooth` = Catmull-Rom style automatic tangents; booleans and `active` are always stepped.
 * - events call `method(arg)` on the components of the animated object when the time passes `time`.
 */
export type AnimInterp = 'linear' | 'step' | 'smooth';
export interface AnimCurve {
  path: string;
  property: string;
  /** [time, value] pairs sorted by time. */
  keys: [number, number][];
  interp?: AnimInterp;
}
export interface AnimEvent {
  time: number;
  method: string;
  arg?: string;
}
export interface AnimClipData {
  format: number;
  kind: 'AnimClip';
  length: number;
  frameRate: number;
  loop: boolean;
  curves: AnimCurve[];
  events: AnimEvent[];
}

export function newClip(): AnimClipData {
  return { format: 1, kind: 'AnimClip', length: 1, frameRate: 30, loop: true, curves: [], events: [] };
}

/** Fills defaults, sorts keys, drops malformed entries (files written by hand or older tools). */
export function normalizeClip(j: Partial<AnimClipData> | null | undefined): AnimClipData {
  const c = newClip();
  if (!j || typeof j !== 'object') return c;
  c.length = typeof j.length === 'number' && j.length > 0 ? j.length : 1;
  c.frameRate = typeof j.frameRate === 'number' && j.frameRate > 0 ? j.frameRate : 30;
  c.loop = j.loop !== false;
  for (const cv of Array.isArray(j.curves) ? j.curves : []) {
    if (!cv || typeof cv.property !== 'string') continue;
    const keys = (Array.isArray(cv.keys) ? cv.keys : []).filter((k) => Array.isArray(k) && typeof k[0] === 'number' && typeof k[1] === 'number').map((k) => [k[0], k[1]] as [number, number]);
    keys.sort((a, b) => a[0] - b[0]);
    c.curves.push({ path: typeof cv.path === 'string' ? cv.path : '', property: cv.property, keys, interp: cv.interp === 'step' || cv.interp === 'smooth' ? cv.interp : 'linear' });
  }
  for (const e of Array.isArray(j.events) ? j.events : []) if (e && typeof e.method === 'string' && typeof e.time === 'number') c.events.push({ time: e.time, method: e.method, arg: typeof e.arg === 'string' ? e.arg : undefined });
  c.events.sort((a, b) => a.time - b.time);
  return c;
}

/** Value of a curve at time t (clamped to the first / last key). */
export function evaluateCurve(c: AnimCurve, t: number, stepped = false): number {
  const k = c.keys;
  if (!k.length) return 0;
  if (t <= k[0][0]) return k[0][1];
  const last = k[k.length - 1];
  if (t >= last[0]) return last[1];
  let i = 1;
  while (i < k.length && k[i][0] < t) i++;
  const [t0, v0] = k[i - 1];
  const [t1, v1] = k[i];
  if (stepped || c.interp === 'step') return v0;
  const u = (t - t0) / (t1 - t0 || 1);
  if (c.interp !== 'smooth') return v0 + (v1 - v0) * u;
  // cubic Hermite with Catmull-Rom tangents (slopes from the neighbours, flat at the ends)
  const slope = (j: number) => {
    if (j <= 0 || j >= k.length - 1) return 0;
    return (k[j + 1][1] - k[j - 1][1]) / (k[j + 1][0] - k[j - 1][0] || 1);
  };
  const dt = t1 - t0;
  const m0 = slope(i - 1) * dt;
  const m1 = slope(i) * dt;
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * m1;
}

/** Sets or replaces the key at time t (keys within half a frame are the same key). */
export function setKey(c: AnimCurve, t: number, v: number, frameRate = 30): void {
  const eps = 0.5 / frameRate;
  const i = c.keys.findIndex((k) => Math.abs(k[0] - t) < eps);
  if (i >= 0) c.keys[i] = [c.keys[i][0], v];
  else {
    c.keys.push([t, v]);
    c.keys.sort((a, b) => a[0] - b[0]);
  }
}

/** Child of `root` by a slash path of names ('' = root). */
export function findChildPath(root: GameObject, path: string): GameObject | null {
  if (!path) return root;
  let g: GameObject | null = root;
  for (const name of path.split('/')) {
    g = g?.children.find((c) => c.name === name) ?? null;
    if (!g) return null;
  }
  return g;
}
/** Slash path of `go` below `root` ('' = root itself, null = not below it). */
export function childPathOf(root: GameObject, go: GameObject): string | null {
  const names: string[] = [];
  for (let g: GameObject | null = go; g; g = g.parent) {
    if (g === root) return names.reverse().join('/');
    names.push(g.name);
  }
  return null;
}

const AXES: Record<string, number> = { x: 0, y: 1, z: 2, r: 0, g: 1, b: 2 };

/** Reads the current value of a property (editor: tracks, record mode). NaN when it cannot be resolved. */
export function readProperty(go: GameObject, property: string): number {
  const t = go.transform;
  const [head, a, b] = property.split('.');
  if (head === 'position') return t.localPosition.asArray()[AXES[a]] ?? NaN;
  if (head === 'scale') return t.localScale.asArray()[AXES[a]] ?? NaN;
  if (head === 'rotation') return eulerDegFromQuat(t.localRotation).asArray()[AXES[a]] ?? NaN;
  if (head === 'active') return go.updateSelf && go.drawSelf ? 1 : 0;
  const c = go.components.find((x) => Types.nameOf(x.constructor) === head) as unknown as Record<string, unknown> | undefined;
  if (!c) return NaN;
  const v = c[a];
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (b && v instanceof Vector3) return v.asArray()[AXES[b]] ?? NaN;
  if (b && v instanceof Color3) return [v.r, v.g, v.b][AXES[b]] ?? NaN;
  return NaN;
}

/** Whether a property is stepped (booleans, `active`). */
export function isSteppedProperty(go: GameObject | null, property: string): boolean {
  if (property === 'active') return true;
  const [head, a] = property.split('.');
  const c = go?.components.find((x) => Types.nameOf(x.constructor) === head) as unknown as Record<string, unknown> | undefined;
  return typeof c?.[a] === 'boolean';
}

/** Animatable properties of an object (editor: Add Property menu). */
export function animatableProperties(go: GameObject): string[] {
  const out = ['position.x', 'position.y', 'position.z', 'rotation.x', 'rotation.y', 'rotation.z', 'scale.x', 'scale.y', 'scale.z', 'active'];
  for (const c of go.components) {
    const type = Types.nameOf(c.constructor);
    const rec = c as unknown as Record<string, unknown>;
    for (const k of Object.keys(rec)) {
      if (k.startsWith('_') || k === 'gameObject') continue;
      const v = rec[k];
      if (typeof v === 'number' || typeof v === 'boolean') out.push(`${type}.${k}`);
      else if (v instanceof Vector3) out.push(`${type}.${k}.x`, `${type}.${k}.y`, `${type}.${k}.z`);
      else if (v instanceof Color3) out.push(`${type}.${k}.r`, `${type}.${k}.g`, `${type}.${k}.b`);
    }
  }
  return out;
}

/** Applies a clip at time t to `root` and its children. Rotations combine the animated euler axes with the current ones. */
export function sampleClip(clip: AnimClipData, root: GameObject, t: number): void {
  const rot = new Map<GameObject, Vector3>();
  for (const c of clip.curves) {
    if (!c.keys.length) continue;
    const go = findChildPath(root, c.path);
    if (!go) continue;
    const [head, a, b] = c.property.split('.');
    const stepped = head === 'active';
    const v = evaluateCurve(c, t, stepped);
    const tr = go.transform;
    if (head === 'position' || head === 'scale') {
      const vec = head === 'position' ? tr.localPosition : tr.localScale;
      if (a === 'x') vec.x = v;
      else if (a === 'y') vec.y = v;
      else if (a === 'z') vec.z = v;
      tr.markDirty();
      continue;
    }
    if (head === 'rotation') {
      let e = rot.get(go);
      if (!e) rot.set(go, (e = eulerDegFromQuat(tr.localRotation)));
      if (a === 'x') e.x = v;
      else if (a === 'y') e.y = v;
      else if (a === 'z') e.z = v;
      continue;
    }
    if (head === 'active') {
      go.updateSelf = go.drawSelf = v >= 0.5;
      continue;
    }
    const comp = go.components.find((x) => Types.nameOf(x.constructor) === head) as unknown as Record<string, unknown> | undefined;
    if (!comp) continue;
    const cur = comp[a];
    if (typeof cur === 'number') comp[a] = v;
    else if (typeof cur === 'boolean') comp[a] = evaluateCurve(c, t, true) >= 0.5;
    else if (b && cur instanceof Vector3) {
      if (b === 'x') cur.x = v;
      else if (b === 'y') cur.y = v;
      else if (b === 'z') cur.z = v;
    } else if (b && cur instanceof Color3) {
      if (b === 'r') cur.r = v;
      else if (b === 'g') cur.g = v;
      else if (b === 'b') cur.b = v;
    }
  }
  for (const [go, e] of rot) {
    quatFromEulerDeg(e.x, e.y, e.z, go.transform.localRotation);
    go.transform.markDirty();
  }
}

/** Calls the events with from < time ≤ to on the components of `go` (`method(arg)`). */
export function fireClipEvents(clip: AnimClipData, go: GameObject, from: number, to: number): void {
  for (const e of clip.events) {
    if (!(e.time > from && e.time <= to)) continue;
    for (const c of go.components) {
      const f = (c as unknown as Record<string, ((a?: string) => void) | undefined>)[e.method];
      if (typeof f !== 'function' || !c.enabled) continue;
      try {
        f.call(c, e.arg);
      } catch (err) {
        Debug.exception(err, c);
      }
    }
  }
}


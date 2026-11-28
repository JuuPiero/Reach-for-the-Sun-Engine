/**
 * Frame profiler (the editor's Profiler window reads it). Off by default: every call site checks `Profiler.enabled` first, so a
 * game pays one boolean test per marker. While enabled, `Scene.step` times its phases (Start, FixedUpdate, Physics, Update,
 * Timers, LateUpdate, Destroy) and, with `deep`, every component type's update / lateUpdate / fixedUpdate; hosts add Render;
 * scripts add their own samples with `Profiler.beginSample(name)` / `endSample()` (nested). Frames are kept in a ring of
 * `capacity` frames (`frames`, oldest first).
 */
export interface ProfilerSample {
  name: string;
  /** Milliseconds (summed over calls). */
  ms: number;
  calls: number;
  /** Nested samples (script samples, per component type with `deep`). */
  children: ProfilerSample[];
}
export interface ProfilerFrame {
  index: number;
  /** Total frame time, ms (from the previous frame's start). */
  ms: number;
  samples: ProfilerSample[];
  counters: Record<string, number>;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

let current: ProfilerFrame | null = null;
let frameStart = 0;
let frameIndex = 0;
const stack: ProfilerSample[] = [];
const ring: ProfilerFrame[] = [];

function child(list: ProfilerSample[], name: string): ProfilerSample {
  let s = list.find((x) => x.name === name);
  if (!s) list.push((s = { name, ms: 0, calls: 0, children: [] }));
  return s;
}

export const Profiler = {
  /** Record (the editor's Profiler window turns it on). */
  enabled: false,
  /** Per component type timings (more overhead). */
  deep: false,
  /** Frames kept. */
  capacity: 300,

  /** Opens a sample (nested inside the open one). Pair with `endSample()`. */
  beginSample(name: string): void {
    if (!Profiler.enabled || !current) return;
    const list = stack.length ? stack[stack.length - 1].children : current.samples;
    const s = child(list, name);
    s.calls++;
    (s as ProfilerSample & { _t: number })._t = now();
    stack.push(s);
  },
  endSample(): void {
    if (!Profiler.enabled) return;
    const s = stack.pop() as (ProfilerSample & { _t?: number }) | undefined;
    if (s?._t !== undefined) s.ms += now() - s._t;
  },
  /** Adds time measured elsewhere to a top-level (or nested, `parent`) sample. */
  addTime(name: string, ms: number, parent?: string): void {
    if (!Profiler.enabled || !current) return;
    const list = parent ? child(current.samples, parent).children : current.samples;
    const s = child(list, name);
    s.ms += ms;
    s.calls++;
  },
  /** A per-frame counter (objects, draw calls...). */
  setCounter(name: string, value: number): void {
    if (Profiler.enabled && current) current.counters[name] = value;
  },
  /** @internal hosts call it at the start of every frame. */
  _beginFrame(): void {
    if (!Profiler.enabled) {
      current = null;
      return;
    }
    const t = now();
    if (current) {
      current.ms = t - frameStart;
      ring.push(current);
      if (ring.length > Profiler.capacity) ring.splice(0, ring.length - Profiler.capacity);
    }
    stack.length = 0;
    frameStart = t;
    current = { index: frameIndex++, ms: 0, samples: [], counters: {} };
  },
  /** Recorded frames, oldest first (the frame being recorded is not included). */
  get frames(): readonly ProfilerFrame[] {
    return ring;
  },
  clear(): void {
    ring.length = 0;
  },
};

/**
 * MotionFsm — a motion state machine asset (`.fsm.json`, RE's motion FSM role): parameters, states playing a clip, and
 * transitions with conditions. Format (contract):
 * `{ format: 1, kind: 'MotionFsm', initial, parameters: [{ name, type: 'float' | 'bool' | 'trigger', value }],
 *    states: [{ name, clip, speed?, loop?, blend?: { type: "1d" | "2d", param, paramY?, motions: [{ clip, threshold?, x?, y? }] } }],
 *    transitions: [{ from, to, conditions: [{ param, op, value }], exitTime?, duration? }] }`
 * `from: '*'` = any state. `op`: `>` `<` `>=` `<=` `==` `!=` (floats / bools), triggers need no op (consumed when used).
 * `exitTime` (0..1, normalized time of the current clip) gates a transition; `duration` = cross-fade seconds.
 */
export interface FsmParameter {
  name: string;
  type: 'float' | 'bool' | 'trigger';
  value?: number | boolean;
}
export interface FsmState {
  name: string;
  clip: string;
  speed?: number;
  loop?: boolean;
  /** Blend tree: the state mixes these clips instead of playing `clip`. */
  blend?: FsmBlend;
}
/**
 * Blend tree of a state: several clips played in step, weighted by parameters (≈ Unity's blend trees).
 * `1d`: by `param`, linear between the two motions whose `threshold`s surround the value (clamped at the ends).
 * `2d`: by (`param`, `paramY`), freeform: each motion at (`x`, `y`) weighs 1 / distance² (exactly on a point = only it).
 */
export interface FsmBlendMotion {
  clip: string;
  threshold?: number;
  x?: number;
  y?: number;
}
export interface FsmBlend {
  type: '1d' | '2d';
  param: string;
  paramY?: string;
  motions: FsmBlendMotion[];
}

/** Clip weights of a blend tree for the current parameter values (weights sum to 1; zero weights left out). */
export function blendWeights(b: FsmBlend, get: (param: string) => number): [string, number][] {
  const ms = b.motions.filter((m) => m.clip);
  if (!ms.length) return [];
  if (ms.length === 1) return [[ms[0].clip, 1]];
  const out: [string, number][] = [];
  if (b.type === '2d') {
    const px = get(b.param);
    const py = b.paramY ? get(b.paramY) : 0;
    const inv: number[] = [];
    for (const m of ms) {
      const d2 = ((m.x ?? 0) - px) ** 2 + ((m.y ?? 0) - py) ** 2;
      if (d2 < 1e-12) return [[m.clip, 1]];
      inv.push(1 / d2);
    }
    const sum = inv.reduce((a, b2) => a + b2, 0);
    ms.forEach((m, i) => out.push([m.clip, inv[i] / sum]));
    return mergeWeights(out);
  }
  const v = get(b.param);
  const sorted = [...ms].sort((a, c) => (a.threshold ?? 0) - (c.threshold ?? 0));
  if (v <= (sorted[0].threshold ?? 0)) return [[sorted[0].clip, 1]];
  const last = sorted[sorted.length - 1];
  if (v >= (last.threshold ?? 0)) return [[last.clip, 1]];
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i].threshold ?? 0;
    const c = sorted[i + 1].threshold ?? 0;
    if (v >= a && v <= c) {
      const t = c > a ? (v - a) / (c - a) : 0;
      if (t < 1) out.push([sorted[i].clip, 1 - t]);
      if (t > 0) out.push([sorted[i + 1].clip, t]);
      return mergeWeights(out);
    }
  }
  return [[last.clip, 1]];
}

function mergeWeights(list: [string, number][]): [string, number][] {
  const m = new Map<string, number>();
  for (const [c, w] of list) if (w > 0) m.set(c, (m.get(c) ?? 0) + w);
  return [...m];
}
export interface FsmCondition {
  param: string;
  op?: '>' | '<' | '>=' | '<=' | '==' | '!=';
  value?: number | boolean;
}
export interface FsmTransition {
  from: string;
  to: string;
  conditions: FsmCondition[];
  exitTime?: number;
  duration?: number;
}
export interface MotionFsmData {
  format: number;
  kind: 'MotionFsm';
  initial: string;
  parameters: FsmParameter[];
  states: FsmState[];
  transitions: FsmTransition[];
}

export function emptyFsm(): MotionFsmData {
  return { format: 1, kind: 'MotionFsm', initial: 'Idle', parameters: [], states: [{ name: 'Idle', clip: '', loop: true }], transitions: [] };
}

/** Fills missing keys (files written by hand / older versions). */
export function normalizeFsm(j: Partial<MotionFsmData> | null | undefined): MotionFsmData {
  const d = emptyFsm();
  if (!j) return d;
  return {
    format: 1,
    kind: 'MotionFsm',
    initial: j.initial ?? j.states?.[0]?.name ?? d.initial,
    parameters: Array.isArray(j.parameters) ? j.parameters : [],
    states: Array.isArray(j.states) && j.states.length ? j.states : d.states,
    transitions: Array.isArray(j.transitions) ? j.transitions.map((t) => ({ ...t, conditions: Array.isArray(t.conditions) ? t.conditions : [] })) : [],
  };
}

/** Whether a transition's conditions hold for the parameters (triggers: set). */
export function conditionsMet(t: FsmTransition, params: Map<string, number | boolean>, triggers: Set<string>, types: Map<string, FsmParameter['type']>): boolean {
  for (const c of t.conditions) {
    const type = types.get(c.param);
    if (type === 'trigger') {
      if (!triggers.has(c.param)) return false;
      continue;
    }
    const v = params.get(c.param) ?? (type === 'bool' ? false : 0);
    const w = c.value ?? (type === 'bool' ? true : 0);
    const a = typeof v === 'boolean' ? Number(v) : v;
    const b = typeof w === 'boolean' ? Number(w) : w;
    switch (c.op ?? '==') {
      case '>':
        if (!(a > b)) return false;
        break;
      case '<':
        if (!(a < b)) return false;
        break;
      case '>=':
        if (!(a >= b)) return false;
        break;
      case '<=':
        if (!(a <= b)) return false;
        break;
      case '!=':
        if (a === b) return false;
        break;
      default:
        if (a !== b) return false;
    }
  }
  return true;
}

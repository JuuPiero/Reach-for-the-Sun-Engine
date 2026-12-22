import { Vector2, Vector3 } from './math';
import type { Component, GameObject } from './GameObject';
import { Input } from './Input';
import { Physics } from './Physics';
import { Camera } from './components/render';
import { Debug } from './Debug';
import type { Scene } from './Scene';

/**
 * Pointer handlers on UI objects and 3D objects (≈ Unity's EventSystem + IPointer*Handler interfaces, RE-style names): a
 * component that defines any of these methods receives them while playing —
 *   onPointerEnter / onPointerExit / onPointerDown / onPointerUp / onPointerClick / onBeginDrag / onDrag / onEndDrag / onScroll
 * each with a `PointerEventData`. The target under the pointer is the topmost UI element (any UI component, hit-tested by the
 * UI overlay) or else the collider hit by a ray from Camera.main (physics). Events bubble from the hit object to the nearest
 * ancestor that handles them; `data.use()` stops nothing else (all handlers of that object run) but tells later code.
 */
export const POINTER_METHODS = ['onPointerEnter', 'onPointerExit', 'onPointerDown', 'onPointerUp', 'onPointerClick', 'onBeginDrag', 'onDrag', 'onEndDrag', 'onScroll'] as const;
export type PointerMethod = (typeof POINTER_METHODS)[number];

export class PointerEventData {
  /** Pointer position in the game view (CSS px from the top-left). */
  Position = new Vector2(0, 0);
  /** Movement since the last event of this pointer. */
  Delta = new Vector2(0, 0);
  /** Where the press started. */
  PressPosition = new Vector2(0, 0);
  /** 0 left, 1 middle, 2 right. */
  Button = 0;
  /** 1, 2 (double click)… for presses in quick succession on the same object. */
  ClickCount = 0;
  /** Wheel steps (onScroll). */
  ScrollDelta = 0;
  /** Object under the pointer (after bubbling: the receiver of Enter / Exit). */
  PointerEnter: GameObject | null = null;
  /** Object that received the press. */
  PointerPress: GameObject | null = null;
  /** Object being dragged. */
  PointerDrag: GameObject | null = null;
  /** The pointer is over a UI element (else a 3D object or nothing). */
  IsUI = false;
  /** World point of the 3D hit (null over UI). */
  WorldPosition: Vector3 | null = null;
  Dragging = false;
  Used = false;
  use(): void {
    this.Used = true;
  }
}

interface PointerState {
  hover: GameObject | null;
  press: GameObject | null;
  drag: GameObject | null;
  dragging: boolean;
  lastClickAt: number;
  lastClickOn: GameObject | null;
  clicks: number;
  last: Vector2;
  pressAt: Vector2;
}
const states = new WeakMap<Scene, PointerState>();
let uiHitTest: ((x: number, y: number) => GameObject | null) | null = null;
let overUI = false;
let current: GameObject | null = null;
const DRAG_THRESHOLD = 5;

export const EventSystem = {
  /** Pointer events are dispatched (play mode). */
  Enabled: true,
  /** The pointer is over a UI element this frame (scripts skip world clicks then). */
  get IsPointerOverUI(): boolean {
    return overUI;
  },
  /** Object under the pointer this frame (UI first, then 3D), before bubbling. */
  get CurrentPointerObject(): GameObject | null {
    return current;
  },
  /** @internal the UI overlay installs a hit test in game-view coordinates (topmost UI object or null). */
  _setUIHitTest(f: ((x: number, y: number) => GameObject | null) | null): void {
    uiHitTest = f;
  },
};

const handlerOf = (c: Component, m: PointerMethod) => (c as unknown as Record<string, unknown>)[m];
const handlesAny = (go: GameObject) => go.components.some((c) => c.enabled && POINTER_METHODS.some((m) => typeof handlerOf(c, m) === 'function'));
const handles = (go: GameObject, m: PointerMethod) => go.components.some((c) => c.enabled && typeof handlerOf(c, m) === 'function');
/** Nearest object from `go` up the parents that handles `m`. */
function bubble(go: GameObject | null, m: PointerMethod): GameObject | null {
  for (let g = go; g; g = g.parent) if (handles(g, m)) return g;
  return null;
}
function send(go: GameObject | null, m: PointerMethod, data: PointerEventData): void {
  if (!go || go.destroyed) return;
  for (const c of [...go.components]) {
    const f = handlerOf(c, m);
    if (typeof f !== 'function' || !c.enabled || !c._started) continue;
    try {
      (f as (d: PointerEventData) => void).call(c, data);
    } catch (e) {
      Debug.exception(e, c);
    }
  }
}

/** @internal called by Scene.step in play mode (after physics, before update). */
export function dispatchPointerEvents(scene: Scene): void {
  let any = false;
  for (const g of scene.allGameObjects()) if (handlesAny(g)) (any = true);
  const st = states.get(scene) ?? { hover: null, press: null, drag: null, dragging: false, lastClickAt: -1, lastClickOn: null, clicks: 0, last: new Vector2(Input.mouseX, Input.mouseY), pressAt: new Vector2(0, 0) };
  states.set(scene, st);
  // what is under the pointer
  let hit: GameObject | null = null;
  let world: Vector3 | null = null;
  overUI = false;
  if (EventSystem.Enabled && Input.mouseInside) {
    hit = uiHitTest?.(Input.mouseX, Input.mouseY) ?? null;
    overUI = !!hit;
    if (!hit && any) {
      const cam = Camera.main;
      if (cam && Physics.provider) {
        const ray = cam.screenPointToRay(Input.mouseX, Input.mouseY);
        const h = Physics.raycast(ray.origin, ray.direction, cam.far, { triggers: true });
        if (h) {
          hit = h.gameObject;
          world = h.point.clone();
        }
      }
    }
  }
  current = hit;
  if (!any && !st.hover && !st.press && !st.drag) return;
  const data = new PointerEventData();
  data.Position.set(Input.mouseX, Input.mouseY);
  data.Delta.set(Input.mouseX - st.last.x, Input.mouseY - st.last.y);
  st.last.set(Input.mouseX, Input.mouseY);
  data.IsUI = overUI;
  data.WorldPosition = world;
  // enter / exit
  const hover = bubble(hit, 'onPointerEnter') ?? bubble(hit, 'onPointerExit');
  if (hover !== st.hover) {
    data.PointerEnter = st.hover;
    send(st.hover, 'onPointerExit', data);
    st.hover = hover;
    data.PointerEnter = hover;
    send(hover, 'onPointerEnter', data);
  }
  data.PointerEnter = hover;
  // press
  if (Input.getMouseButtonDown(0) && hit) {
    const press = bubble(hit, 'onPointerDown') ?? bubble(hit, 'onPointerClick') ?? bubble(hit, 'onPointerUp');
    st.press = press;
    st.drag = bubble(hit, 'onDrag') ?? bubble(hit, 'onBeginDrag');
    st.dragging = false;
    data.PressPosition.set(Input.mouseX, Input.mouseY);
    st.pressAt.copyFrom(data.PressPosition);
    const now = scene.time;
    st.clicks = press && press === st.lastClickOn && now - st.lastClickAt < 0.35 ? st.clicks + 1 : 1;
    data.ClickCount = st.clicks;
    data.PointerPress = press;
    send(press, 'onPointerDown', data);
  }
  data.PressPosition.copyFrom(st.pressAt);
  data.PointerPress = st.press;
  data.ClickCount = st.clicks;
  // drag
  if (st.drag && Input.getMouseButton(0)) {
    data.PointerDrag = st.drag;
    if (!st.dragging && Vector2.Distance(data.Position, data.PressPosition) >= DRAG_THRESHOLD) {
      st.dragging = true;
      data.Dragging = true;
      send(st.drag, 'onBeginDrag', data);
    }
    if (st.dragging && (data.Delta.x || data.Delta.y)) {
      data.Dragging = true;
      send(st.drag, 'onDrag', data);
    }
  }
  // release
  if (Input.getMouseButtonUp(0) && (st.press || st.drag)) {
    data.PointerDrag = st.drag;
    data.Dragging = st.dragging;
    if (st.press) send(st.press, 'onPointerUp', data);
    const clickOn = bubble(hit, 'onPointerClick');
    if (st.press && clickOn === bubble(st.press, 'onPointerClick') && clickOn && !st.dragging) {
      send(clickOn, 'onPointerClick', data);
      st.lastClickAt = scene.time;
      st.lastClickOn = st.press;
    }
    if (st.dragging && st.drag) send(st.drag, 'onEndDrag', data);
    st.press = st.drag = null;
    st.dragging = false;
  }
  // wheel
  if (Input.wheel && hit) {
    data.ScrollDelta = Input.wheel;
    send(bubble(hit, 'onScroll'), 'onScroll', data);
  }
}

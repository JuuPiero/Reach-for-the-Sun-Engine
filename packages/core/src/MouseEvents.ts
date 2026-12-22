import type { Component, GameObject } from './GameObject';
import { Input } from './Input';
import { Physics } from './Physics';
import { Camera } from './components/render';
import { Debug } from './Debug';
import { Scene } from './Scene';
import { dispatchPointerEvents } from './EventSystem';

/**
 * onMouseEnter / Over / Exit / Down / Drag / Up / UpAsButton on components of the object under the mouse (Unity's OnMouse*
 * messages): a physics ray from Camera.main through the mouse each play frame (after physics, before update). The receiver is
 * the collider's object, or its nearest ancestor with a handler (compound bodies). Costs nothing when no component defines one.
 */
const METHODS = ['onMouseEnter', 'onMouseOver', 'onMouseExit', 'onMouseDown', 'onMouseDrag', 'onMouseUp', 'onMouseUpAsButton'] as const;
type MouseMethod = (typeof METHODS)[number];

interface MouseState {
  hover: GameObject | null;
  pressed: GameObject | null;
}
const states = new WeakMap<Scene, MouseState>();

const handles = (go: GameObject) => go.components.some((c) => c.enabled && METHODS.some((m) => typeof (c as unknown as Record<string, unknown>)[m] === 'function'));

function call(go: GameObject | null, m: MouseMethod): void {
  if (!go || go.destroyed) return;
  for (const c of go.components as Component[]) {
    const f = (c as unknown as Record<string, (() => void) | undefined>)[m];
    if (typeof f !== 'function' || !c.enabled || !c._started) continue;
    try {
      f.call(c);
    } catch (e) {
      Debug.exception(e, c);
    }
  }
}

/** @internal called by Scene.step in play mode. */
export function dispatchMouseEvents(scene: Scene): void {
  let any = false;
  for (const g of scene.allGameObjects()) if (handles(g)) (any = true);
  const st = states.get(scene) ?? { hover: null, pressed: null };
  states.set(scene, st);
  if (!any && !st.hover && !st.pressed) return;
  let target: GameObject | null = null;
  const cam = Camera.main;
  if (cam && Physics.provider && Input.mouseInside) {
    const ray = cam.screenPointToRay(Input.mouseX, Input.mouseY);
    const hit = Physics.raycast(ray.origin, ray.direction, cam.far, { triggers: true });
    for (let g: GameObject | null = hit?.gameObject ?? null; g; g = g.parent)
      if (handles(g)) {
        target = g;
        break;
      }
  }
  if (target !== st.hover) {
    call(st.hover, 'onMouseExit');
    st.hover = target;
    call(target, 'onMouseEnter');
  }
  if (target) call(target, 'onMouseOver');
  if (Input.getMouseButtonDown(0) && target) {
    st.pressed = target;
    call(target, 'onMouseDown');
  }
  if (st.pressed && Input.getMouseButton(0)) call(st.pressed, 'onMouseDrag');
  if (Input.getMouseButtonUp(0) && st.pressed) {
    const p = st.pressed;
    st.pressed = null;
    call(p, 'onMouseUp');
    if (p === target) call(p, 'onMouseUpAsButton');
  }
}

Scene._mouseHook = (s) => {
  dispatchPointerEvents(s);
  dispatchMouseEvents(s);
};

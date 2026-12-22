import test from 'node:test';
import assert from 'node:assert/strict';
import { Application, Behavior, Camera, EventSystem, GameObject, Input, Physics, Scene, SceneManager, Screen, Vector3, type PointerEventData } from '@rs/core';

test('EventSystem: UI hits first, bubbling to the handler, enter / exit / down / up / click / double click / drag / scroll; 3D through physics', () => {
  const scene = new Scene('ev');
  const log: string[] = [];
  class Handler extends Behavior {
    tagName = '';
    onPointerEnter(e: PointerEventData) {
      log.push(`${this.tagName}:enter:${e.IsUI ? 'ui' : '3d'}`);
    }
    onPointerExit() {
      log.push(`${this.tagName}:exit`);
    }
    onPointerDown(e: PointerEventData) {
      log.push(`${this.tagName}:down:${e.ClickCount}`);
    }
    onPointerUp() {
      log.push(`${this.tagName}:up`);
    }
    onPointerClick(e: PointerEventData) {
      log.push(`${this.tagName}:click:${e.ClickCount}`);
    }
    onBeginDrag() {
      log.push(`${this.tagName}:begin`);
    }
    onDrag(e: PointerEventData) {
      log.push(`${this.tagName}:drag:${e.Delta.x}`);
    }
    onEndDrag() {
      log.push(`${this.tagName}:end`);
    }
    onScroll(e: PointerEventData) {
      log.push(`${this.tagName}:scroll:${e.ScrollDelta}`);
    }
  }
  const panel = scene.createGameObject('Panel');
  panel.createComponent(Handler).tagName = 'panel';
  const label = scene.createGameObject('Label', panel); // no handler: events bubble to Panel
  const cam = scene.createGameObject('Cam');
  cam.createComponent(Camera);
  cam.Transform.LocalPosition = new Vector3(0, 0, -10);
  const box = scene.createGameObject('Box');
  box.createComponent(Handler).tagName = 'box';
  Screen._set(800, 600, 1);
  SceneManager._setActive(scene);
  // UI covers x < 100; the 3D box is at the screen centre
  EventSystem._setUIHitTest((x) => (x < 100 ? label : null));
  const old = Physics.provider;
  Physics._install({
    name: 'fake',
    step() {},
    dispose() {},
    raycast(_s, _o, d) {
      return Math.abs(d.x) < 0.05 && Math.abs(d.y) < 0.05 ? { gameObject: box, point: new Vector3(0, 0, 0), normal: new Vector3(0, 0, -1), distance: 10 } : null;
    },
    overlapSphere: () => [],
    moveCharacter: (_s, _g, d) => ({ grounded: false, moved: d }),
    body: () => null,
  } as Parameters<typeof Physics._install>[0]);
  const at = (x: number, y: number) => {
    Input.mouseX = x;
    Input.mouseY = y;
    Input.mouseInside = true;
  };
  const step = () => scene.step(1 / 60);
  try {
    Application._reset();
    scene.begin();
    at(50, 50);
    step();
    assert.deepEqual(log, ['panel:enter:ui']);
    assert.equal(EventSystem.IsPointerOverUI, true);
    assert.equal(EventSystem.CurrentPointerObject, label);
    // click, then a double click
    Input._simulateMouse(0, true);
    step();
    Input._simulateMouse(0, false);
    step();
    Input._simulateMouse(0, true);
    step();
    Input._simulateMouse(0, false);
    step();
    assert.deepEqual(log.slice(1), ['panel:down:1', 'panel:up', 'panel:click:1', 'panel:down:2', 'panel:up', 'panel:click:2']);
    log.length = 0;
    for (let i = 0; i < 30; i++) step(); // past the double-click window
    // drag: no click after a drag
    Input._simulateMouse(0, true);
    step();
    at(60, 50);
    step();
    at(70, 50);
    step();
    Input._simulateMouse(0, false);
    step();
    assert.deepEqual(log, ['panel:down:1', 'panel:begin', 'panel:drag:10', 'panel:drag:10', 'panel:up', 'panel:end']);
    log.length = 0;
    // scroll
    Input.wheel = 2;
    step();
    assert.deepEqual(log, ['panel:scroll:2']);
    log.length = 0;
    // move to the 3D box: exit the panel, enter the box through physics
    at(400, 300);
    step();
    assert.deepEqual(log, ['panel:exit', 'box:enter:3d']);
    assert.equal(EventSystem.IsPointerOverUI, false);
    Input._simulateMouse(0, true);
    step();
    Input._simulateMouse(0, false);
    step();
    assert.deepEqual(log.slice(2), ['box:down:1', 'box:up', 'box:click:1']);
    // press on the box, release elsewhere: no click
    log.length = 0;
    Input._simulateMouse(0, true);
    step();
    at(700, 20);
    Input._simulateMouse(0, false);
    step();
    assert.deepEqual(log, ['box:down:2', 'box:exit', 'box:up']);
    assert.ok(!log.some((x) => x.startsWith('box:click')));
  } finally {
    Physics._install(old);
    EventSystem._setUIHitTest(null);
    scene.end();
    void GameObject;
  }
});

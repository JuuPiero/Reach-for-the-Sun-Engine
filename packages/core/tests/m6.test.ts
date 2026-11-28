import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Application,
  Behavior,
  Camera,
  Color3,
  field,
  GameObject,
  getFields,
  Gizmos,
  LineRenderer,
  readFields,
  Scene,
  TrailRenderer,
  Vector3,
  writeFields,
  type Component,
} from '@rs/core';

const drain = () => new Promise((r) => setImmediate(r));

class Waypoints extends Behavior {
  points = [new Vector3(1, 2, 3)];
  names = ['a', 'b'];
  @field({ type: 'gameobject', array: true }) targets: (GameObject | null)[] = [];
  @field({ type: 'color', array: true }) colors: Color3[] = [];
  @field({ type: 'int', array: true }) empty: number[] = [];
}

test('array fields: inferred and declared, written, read back (GameObject references resolved later), copies are independent', () => {
  const f = getFields(Waypoints);
  const by = (n: string) => f.find((x) => x.name === n)!;
  assert.deepEqual([by('points').type, by('points').array], ['vec3', true]);
  assert.deepEqual([by('names').type, by('names').array], ['string', true]);
  assert.deepEqual([by('targets').type, by('targets').array], ['gameobject', true]);
  assert.deepEqual([by('empty').type, by('empty').array], ['int', true]);
  const w = new Waypoints();
  const t1 = new GameObject('t1');
  w.points.push(new Vector3(4, 5, 6));
  w.targets = [t1, null];
  w.colors = [new Color3(1, 0, 0)];
  const json = writeFields(w);
  assert.deepEqual(json.points, [[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(json.targets, [t1.id, null]);
  assert.deepEqual(json.colors, [[1, 0, 0]]);
  const r = new Waypoints();
  const pending: [number, (g: GameObject | null) => void][] = [];
  readFields(r, JSON.parse(JSON.stringify(json)), (id, set) => pending.push([id, set]));
  assert.equal(r.points.length, 2);
  assert.ok(r.points[1].equals(new Vector3(4, 5, 6)));
  assert.deepEqual(r.names, ['a', 'b']);
  assert.equal(r.targets.length, 2);
  for (const [id, set] of pending) set(id === t1.id ? t1 : null);
  assert.equal(r.targets[0], t1);
  assert.notEqual(r.points, w.points, 'a new array');
});

test('invokeRepeating repeats until cancelInvoke; cancelInvoke also cancels a pending invoke', async () => {
  const scene = new Scene('r');
  const go = new GameObject('g');
  class B extends Behavior {}
  const b = go.addComponent(B);
  scene.add(go);
  scene.begin();
  const hits: string[] = [];
  b.invokeRepeating(() => hits.push(scene.time.toFixed(1)), 0.2, 0.3);
  b.invoke(() => hits.push('once'), 2);
  for (let i = 0; i < 10; i++) {
    scene.step(0.1);
    await drain();
  }
  assert.deepEqual(hits, ['0.2', '0.5', '0.8']);
  b.cancelInvoke();
  for (let i = 0; i < 15; i++) {
    scene.step(0.1);
    await drain();
  }
  assert.deepEqual(hits, ['0.2', '0.5', '0.8'], 'nothing after cancelInvoke');
  scene.end();
});

test('TrailRenderer keeps the last `time` seconds of points spaced by minVertexDistance; LineRenderer position API', () => {
  const scene = new Scene('trail');
  const go = new GameObject('mover');
  const tr = go.addComponent(TrailRenderer);
  tr.time = 0.5;
  tr.minVertexDistance = 0.5;
  scene.add(go);
  Application._reset();
  scene.begin();
  for (let i = 0; i < 20; i++) {
    go.transform.localPosition.x = i * 0.25;
    go.transform.markDirty();
    scene.step(0.05);
  }
  const xs = tr.points.map((p) => p.x);
  assert.ok(xs.length >= 3 && xs.length <= 6, `points ${xs}`);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 0.49, `spacing ${xs}`);
  assert.ok(xs[0] >= 4.75 - 0.5 / 0.05 * 0.25 - 0.01, 'old points expired');
  tr.clear();
  assert.equal(tr.points.length, 0);
  const l = new LineRenderer();
  l.positionCount = 4;
  l.setPosition(3, new Vector3(1, 1, 1));
  l.setPosition(5, new Vector3(2, 0, 0));
  assert.equal(l.positionCount, 6);
  assert.ok(l.getPosition(3).equals(new Vector3(1, 1, 1)));
  scene.end();
});

test('Gizmos collect lines in world space or through a matrix; _clear resets colour / matrix', () => {
  Gizmos._clear();
  Gizmos.color = new Color3(1, 0, 0);
  Gizmos.drawLine(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
  const go = new GameObject('g');
  go.transform.localPosition.set(10, 0, 0);
  Gizmos.matrix = go.transform.worldMatrix;
  Gizmos.drawWireCube(Vector3.Zero(), new Vector3(2, 2, 2));
  const lines = Gizmos._lines;
  assert.equal(lines.length, 1 + 12);
  assert.ok(lines[0].color.equals(new Color3(1, 0, 0)));
  assert.ok(lines.slice(1).every((l) => l.a.x >= 9 && l.a.x <= 11), 'cube drawn around x = 10');
  Gizmos._clear();
  assert.equal(Gizmos._lines.length, 0);
  assert.equal(Gizmos.matrix, null);
});

test('mouse messages: enter / over / down / drag / up / upAsButton / exit through Camera.main and a raycast provider', async () => {
  const { Physics, Input, Screen, SceneManager } = await import('@rs/core');
  const scene = new Scene('mouse');
  const cam = new GameObject('cam');
  cam.addComponent(Camera);
  cam.transform.localPosition.set(0, 0, -10);
  const box = new GameObject('box');
  const log: string[] = [];
  class Clickable extends Behavior {
    onMouseEnter() { log.push('enter'); }
    onMouseExit() { log.push('exit'); }
    onMouseDown() { log.push('down'); }
    onMouseDrag() { log.push('drag'); }
    onMouseUp() { log.push('up'); }
    onMouseUpAsButton() { log.push('click'); }
  }
  box.addComponent(Clickable);
  scene.add(cam);
  scene.add(box);
  Screen._set(800, 600, 1);
  SceneManager._setActive(scene);
  // fake provider: the ray hits `box` when it points at the screen centre
  const old = Physics.provider;
  Physics._install({
    name: 'fake',
    step() {},
    dispose() {},
    raycast(_s, _o, d) {
      return Math.abs(d.x) < 0.05 && Math.abs(d.y) < 0.05 ? { gameObject: box, point: Vector3.Zero(), normal: new Vector3(0, 0, -1), distance: 10 } : null;
    },
    overlapSphere: () => [],
    moveCharacter: (_s, _g, d) => ({ grounded: false, moved: d }),
    body: () => null,
  } as Parameters<typeof Physics._install>[0]);
  try {
    Application._reset();
    scene.begin();
    const at = (x: number, y: number) => {
      Input.mouseX = x;
      Input.mouseY = y;
      Input.mouseInside = true;
    };
    at(10, 10);
    scene.step(1 / 60);
    at(400, 300);
    scene.step(1 / 60);
    assert.deepEqual(log, ['enter']);
    Input._simulateMouse(0, true);
    scene.step(1 / 60);
    scene.step(1 / 60);
    Input._simulateMouse(0, false);
    scene.step(1 / 60);
    assert.deepEqual(log, ['enter', 'down', 'drag', 'drag', 'up', 'click']);
    at(10, 10);
    scene.step(1 / 60);
    assert.equal(log.at(-1), 'exit');
  } finally {
    Physics._install(old);
    scene.end();
  }
  void ({} as Component);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Animation, Application, Assets, Behavior, GameObject, Mesh, Scene, evaluateCurve, normalizeClip, readProperty, sampleClip, setKey, type AnimClipData } from '@rs/core';

const clip = (): AnimClipData =>
  normalizeClip({
    length: 2,
    frameRate: 30,
    loop: true,
    curves: [
      { path: '', property: 'position.x', keys: [[0, 0], [1, 10], [2, 0]] },
      { path: 'Arm', property: 'rotation.z', keys: [[0, 0], [2, 90]] },
      { path: 'Arm', property: 'Mesh.color.r', keys: [[0, 0], [2, 1]] },
      { path: 'Arm', property: 'active', keys: [[0, 1], [1.5, 0]] },
      { path: 'Arm', property: 'Mesh.castShadows', keys: [[0, 1], [1, 0]] },
    ],
    events: [{ time: 0.5, method: 'onHit', arg: 'a' }, { time: 1.5, method: 'onHit', arg: 'b' }],
  });

test('AnimClip: normalize, linear / step / smooth evaluation, setKey merges keys of the same frame', () => {
  const c = normalizeClip({ curves: [{ path: '', property: 'position.y', keys: [[1, 5], [0, 1], ['x' as unknown as number, 2]] }] } as Partial<AnimClipData>);
  assert.deepEqual(c.curves[0].keys, [[0, 1], [1, 5]]);
  assert.equal(c.length, 1);
  const cv = c.curves[0];
  assert.equal(evaluateCurve(cv, 0.5), 3);
  assert.equal(evaluateCurve(cv, -1), 1);
  assert.equal(evaluateCurve(cv, 9), 5);
  cv.interp = 'step';
  assert.equal(evaluateCurve(cv, 0.99), 1);
  cv.interp = 'smooth';
  const s = evaluateCurve(cv, 0.5);
  assert.ok(Math.abs(s - 3) < 1e-9, 'symmetric ends: smooth midpoint = linear midpoint');
  assert.ok(evaluateCurve(cv, 0.1) < 1 + 4 * 0.1, 'flat start tangent eases in');
  setKey(cv, 1.01, 7, 30); // within half a frame of 1
  assert.deepEqual(cv.keys, [[0, 1], [1, 7]]);
  setKey(cv, 0.5, 2, 30);
  assert.deepEqual(cv.keys.map((k) => k[0]), [0, 0.5, 1]);
});

test('sampleClip drives transforms (euler), component fields (vec / colour / boolean) and active of children by path', () => {
  const root = new GameObject('Root');
  const arm = new GameObject('Arm');
  arm.transform.setParent(root.transform);
  const mesh = arm.addComponent(Mesh);
  const c = clip();
  sampleClip(c, root, 1);
  assert.equal(root.transform.localPosition.x, 10);
  assert.ok(Math.abs(readProperty(arm, 'rotation.z') - 45) < 1e-6, `rotation ${readProperty(arm, 'rotation.z')}`);
  assert.ok(Math.abs(mesh.color.r - 0.5) < 1e-9);
  assert.equal(mesh.castShadows, false);
  assert.equal(arm.updateSelf && arm.drawSelf, true);
  sampleClip(c, root, 1.6);
  assert.equal(arm.drawSelf, false, 'active stepped off at 1.5');
});

test('Animation component: plays on start, loops, fires events once per pass, Once stops at the end, PingPong', async () => {
  Assets.setClip('Assets/A.anim.json', clip());
  const hits: string[] = [];
  class Listener extends Behavior {
    onHit(a: string) {
      hits.push(a);
    }
  }
  const scene = new Scene('anim');
  const root = new GameObject('Root');
  const arm = new GameObject('Arm');
  arm.transform.setParent(root.transform);
  arm.addComponent(Mesh);
  root.addComponent(Listener);
  const anim = root.addComponent(Animation);
  anim.clip = 'Assets/A.anim.json';
  scene.add(root);
  Application._reset();
  scene.begin();
  for (let i = 0; i < 30; i++) scene.step(0.1); // 3 s: 1.5 loops
  assert.ok(anim.isPlaying);
  assert.ok(Math.abs(anim.time - 0.9) < 1e-6 || Math.abs(anim.time - 1.0) < 1e-6, `looped time ${anim.time}`);
  assert.deepEqual(hits, ['a', 'b', 'a']);
  anim.wrap = 'Once';
  anim.play();
  for (let i = 0; i < 25; i++) scene.step(0.1);
  assert.equal(anim.isPlaying, false);
  assert.equal(anim.time, 2);
  assert.equal(root.transform.localPosition.x, 0);
  anim.wrap = 'PingPong';
  anim.play();
  for (let i = 0; i < 25; i++) scene.step(0.1); // 2.5 s = backwards at 1.5
  assert.ok(Math.abs(root.transform.localPosition.x - 5) < 1e-6, `ping-pong x ${root.transform.localPosition.x}`);
  scene.end();
});

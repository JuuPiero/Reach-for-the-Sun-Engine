import test from 'node:test';
import assert from 'node:assert/strict';
import { Application, Camera, GameObject, Scene, Vector3 } from '@rs/core';
import { CameraBrain, Spline, SplineFollower, VirtualCamera } from '@rs/gameplay';

test('Spline: passes through its points, world transform, arc length, distance lookup, nearest t, closed loops', () => {
  const g = new GameObject('S');
  g.transform.localPosition.set(10, 0, 0);
  const s = g.addComponent(Spline);
  s.points = [new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(8, 0, 0)];
  assert.ok(s.evaluate(0).equalsWithEpsilon(new Vector3(10, 0, 0), 1e-6));
  assert.ok(s.evaluate(0.5).equalsWithEpsilon(new Vector3(14, 0, 0), 1e-6), 'middle point at t = 0.5');
  assert.ok(s.evaluate(1).equalsWithEpsilon(new Vector3(18, 0, 0), 1e-6));
  assert.ok(Math.abs(s.length - 8) < 1e-3, `length ${s.length}`);
  assert.ok(s.evaluateDistance(2).equalsWithEpsilon(new Vector3(12, 0, 0), 1e-2));
  assert.ok(Math.abs(s.nearestT(new Vector3(16, 3, 0)) - 0.75) < 0.04); // Catmull-Rom end segments are not uniform
  assert.ok(s.tangent(0.3).equalsWithEpsilon(new Vector3(1, 0, 0), 1e-3));
  s.points = [new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(4, 0, 4), new Vector3(0, 0, 4)];
  s.closed = true;
  assert.equal(s.segmentCount, 4);
  assert.ok(s.evaluate(1).equalsWithEpsilon(s.evaluate(0), 1e-6), 'closed loop ends where it starts');
});

test('SplineFollower moves at its speed and ping-pongs; CameraBrain follows the highest-priority virtual camera and blends', () => {
  const scene = new Scene('g');
  const sg = new GameObject('Track');
  const sp = sg.addComponent(Spline);
  sp.mode = 'Linear';
  sp.points = [new Vector3(0, 0, 0), new Vector3(10, 0, 0)];
  scene.add(sg);
  const mover = new GameObject('Mover');
  const f = mover.addComponent(SplineFollower);
  f.spline = sg;
  f.speed = 5;
  f.wrap = 'PingPong';
  scene.add(mover);
  const cam = new GameObject('Main');
  cam.addComponent(Camera);
  const brain = cam.addComponent(CameraBrain);
  brain.blendTime = 1;
  scene.add(cam);
  const a = new GameObject('VA');
  const va = a.addComponent(VirtualCamera);
  va.follow = mover;
  va.offset.set(0, 2, -5);
  va.damping = 0;
  va.priority = 10;
  scene.add(a);
  const b = new GameObject('VB');
  b.transform.localPosition.set(0, 20, 0);
  const vb = b.addComponent(VirtualCamera);
  vb.body = 'Fixed';
  vb.aim = 'None';
  vb.priority = 5;
  scene.add(b);
  Application._reset();
  scene.begin();
  for (let i = 0; i < 60; i++) scene.step(1 / 60); // 1 s: 5 units
  assert.ok(Math.abs(mover.transform.position.x - 5) < 0.2, `mover x ${mover.transform.position.x}`);
  for (let i = 0; i < 90; i++) scene.step(1 / 60); // +1.5 s: to 10 then back to 7.5
  assert.ok(Math.abs(mover.transform.position.x - 7.5) < 0.3, `ping-pong x ${mover.transform.position.x}`);
  assert.equal(brain.liveCamera, va);
  const want = mover.transform.position.add(new Vector3(0, 2, -5));
  assert.ok(cam.transform.position.equalsWithEpsilon(want, 0.15), 'camera at the follow offset');
  // the camera's +Z looks at the target's aim point
  const fwd = Vector3.TransformNormal(Vector3.Forward(), cam.transform.worldMatrix).normalize();
  const toTarget = mover.transform.position.add(va.aimOffset).subtract(cam.transform.position).normalize();
  assert.ok(Vector3.Dot(fwd, toTarget) > 0.99, `camera looks at the target (${Vector3.Dot(fwd, toTarget).toFixed(3)})`);
  vb.moveToTop();
  scene.step(1 / 60);
  assert.equal(brain.liveCamera, vb);
  assert.ok(brain.isBlending, 'blending');
  for (let i = 0; i < 70; i++) scene.step(1 / 60);
  assert.ok(!brain.isBlending && cam.transform.position.equalsWithEpsilon(new Vector3(0, 20, 0), 1e-3), 'blend finished at the fixed camera');
  scene.end();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Application, Behavior, Collider, Joint, RigidBody, Scene, Vector3, type GameObject } from '@rs/core';
import { initPhysics } from '@rs/physics';

function run(s: Scene, seconds: number) {
  for (let t = 0; t < seconds; t += 1 / 60) s.step(1 / 60);
}
function body(s: Scene, name: string, p: Vector3): GameObject {
  const g = s.createGameObject(name);
  g.transform.localPosition.copyFrom(p);
  const c = g.addComponent(Collider);
  c.shape = 'Sphere';
  c.radius = 0.25;
  g.addComponent(RigidBody);
  return g;
}

const breaks: number[] = [];
class BreakProbe extends Behavior {
  onJointBreak(force: number) {
    breaks.push(force);
  }
}

test('joints: ball joint to the world holds a pendulum at its length, hinge stays on its axis, fixed welds two bodies', async () => {
  await initPhysics();
  const s = new Scene();
  // pendulum: anchor 2 m above the bob, attached to the world
  const bob = body(s, 'Bob', new Vector3(2, 3, 0));
  const ball = bob.addComponent(Joint);
  ball.jointType = 'Ball';
  ball.anchor.set(-2, 0, 0); // pivot at (0, 3, 0)
  // hinge around world Z: the bob swings in the XY plane only
  const h = body(s, 'Hinged', new Vector3(10, 3, 1.5));
  const hinge = h.addComponent(Joint);
  hinge.jointType = 'Hinge';
  hinge.anchor.set(0, 1.5, 0);
  hinge.axis.set(0, 0, 1);
  // fixed: B welded to A, A on a ball joint to the world
  const a = body(s, 'A', new Vector3(-5, 3, 0));
  const ja = a.addComponent(Joint);
  ja.jointType = 'Ball';
  ja.anchor.set(0, 1, 0);
  const b = body(s, 'B', new Vector3(-4, 3, 0));
  const jb = b.addComponent(Joint);
  jb.jointType = 'Fixed';
  jb.connectedBody = a;
  Application._reset();
  s.begin();
  run(s, 2);
  const pivot = new Vector3(0, 3, 0);
  const len = Vector3.Distance(bob.transform.position, pivot);
  assert.ok(Math.abs(len - 2) < 0.05, `pendulum length ${len}`);
  assert.ok(bob.transform.position.y < 2.9, `the bob swung down (${bob.transform.position.y})`);
  assert.ok(Math.abs(h.transform.position.z - 1.5) < 0.02, `hinge keeps z (${h.transform.position.z})`);
  const d = Vector3.Distance(a.transform.position, b.transform.position);
  assert.ok(Math.abs(d - 1) < 0.03, `fixed joint keeps the distance (${d})`);
  s.end();
});

test('joints: slider limits, motor drives a hinge, spring pulls back, breakForce breaks + onJointBreak', async () => {
  await initPhysics();
  breaks.length = 0;
  const s = new Scene();
  // slider along X with limits [-0.5, 0.5]: gravity cannot move it, an impulse stops at the limit
  const sl = body(s, 'Slider', new Vector3(0, 5, 0));
  const js = sl.addComponent(Joint);
  js.jointType = 'Slider';
  js.axis.set(1, 0, 0);
  js.useLimits = true;
  js.min = -0.5;
  js.max = 0.5;
  // motorised hinge around Y: spins
  const m = body(s, 'Motor', new Vector3(5, 5, 0));
  m.getComponent(RigidBody)!.useGravity = false;
  const jm = m.addComponent(Joint);
  jm.jointType = 'Hinge';
  jm.axis.set(0, 1, 0);
  jm.useMotor = true;
  jm.motorSpeed = 180;
  jm.motorForce = 100;
  // a weak joint broken by a heavy body
  const heavy = body(s, 'Heavy', new Vector3(10, 5, 0));
  heavy.getComponent(RigidBody)!.mass = 10;
  heavy.addComponent(BreakProbe);
  const jw = heavy.addComponent(Joint);
  jw.jointType = 'Ball';
  jw.anchor.set(0, 1, 0);
  jw.breakForce = 50; // holding 10 kg needs ~98 N
  // spring to the world: rest length 1, starts 3 m away
  const sp = body(s, 'Spring', new Vector3(-5, 5, 0));
  sp.getComponent(RigidBody)!.useGravity = false;
  const jsp = sp.addComponent(Joint);
  jsp.jointType = 'Spring';
  jsp.autoConnectedAnchor = false;
  jsp.connectedAnchor.set(-2, 5, 0);
  jsp.restLength = 1;
  jsp.stiffness = 30;
  jsp.damping = 4;
  Application._reset();
  s.begin();
  s.step(1 / 60);
  sl.getComponent(RigidBody)!.addImpulse(new Vector3(5, 0, 0));
  run(s, 1.5);
  const x = sl.transform.position.x;
  assert.ok(Math.abs(x - 0.5) < 0.05, `slider stopped at the limit (${x})`);
  assert.ok(Math.abs(sl.transform.position.y - 5) < 0.02, `slider kept its height (${sl.transform.position.y})`);
  const av = m.getComponent(RigidBody)!.angularVelocity;
  assert.ok(Math.abs(av.y - Math.PI) < 0.3, `motor spins at ~180°/s (${av.y})`);
  const ds = Vector3.Distance(sp.transform.position, new Vector3(-2, 5, 0));
  assert.ok(Math.abs(ds - 1) < 0.15, `spring settles near its rest length (${ds})`);
  assert.equal(breaks.length, 1, 'onJointBreak once');
  assert.ok(breaks[0] > 50, `break force ${breaks[0]}`);
  assert.ok(jw.broken && !jw.enabled, 'joint disabled after breaking');
  assert.ok(heavy.transform.position.y < 3, 'the heavy body fell');
  s.end();
});

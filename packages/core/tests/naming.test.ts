import test from 'node:test';
import assert from 'node:assert/strict';
import * as rs from '@rs/core';

const { Application, Behavior, GameObject, Scene, SceneManager, Vector3, Quaternion, getFields } = rs;

class Mover extends Behavior {
  speed = 2;
  log: string[] = [];
  start(): void {
    this.log.push('start');
  }
  update(): void {
    const t = this.Transform;
    t.LocalPosition = t.LocalPosition.add(new Vector3(this.speed * Application.DeltaTime, 0, 0));
  }
}

test('RE-style names: GameObject / Transform / Component accessors mirror the legacy members', () => {
  const s = new Scene('S');
  const a = s.createGameObject('Arm');
  const hand = s.createGameObject('Hand', a);
  const finger = s.createGameObject('Finger', hand);
  const b = s.createGameObject('Other', a);
  a.Name = 'Arm2';
  assert.equal(a.name, 'Arm2');
  a.Tag = 'Player';
  a.Layer = 3;
  assert.deepEqual([a.tag, a.layer], ['Player', 3]);
  assert.equal(a.Transform, a.transform);
  assert.equal(a.Folder, s.root);
  assert.equal(s.RootFolder, s.root);
  // tree walking
  assert.equal(a.Transform.Child, hand.transform);
  assert.equal(hand.Transform.Next, b.transform);
  assert.equal(b.Transform.Next, null);
  assert.equal(finger.Transform.Parent, hand.transform);
  assert.deepEqual(a.Transform.Joints.map((t) => t.GameObject.Name), ['Hand', 'Finger', 'Other']);
  assert.equal(a.Transform.getJointByName('Finger'), finger.transform);
  // positions
  a.Transform.LocalPosition = new Vector3(1, 2, 3);
  hand.Transform.LocalPosition = new Vector3(0, 1, 0);
  assert.deepEqual(hand.Transform.Position.asArray(), [1, 3, 3]);
  hand.Transform.Position = new Vector3(5, 5, 5);
  assert.deepEqual(hand.transform.localPosition.asArray(), [4, 3, 2]);
  a.Transform.LocalEulerAngle = new Vector3(0, 90, 0);
  assert.ok(Math.abs(a.Transform.AxisZ.x - 1) < 1e-6);
  assert.ok(Math.abs(hand.Transform.EulerAngle.y - 90) < 1e-4);
  a.Transform.LocalScale = new Vector3(2, 2, 2);
  assert.equal(a.transform.localScale.x, 2);
  a.Transform.LocalRotation = Quaternion.Identity();
  assert.ok(a.Transform.LocalMatrix.equals(a.Transform.WorldMatrix));
  // flags
  a.UpdateSelf = false;
  assert.equal(finger.Update, false);
  assert.equal(finger.Draw, true);
  a.Active = true;
  s.root.deactivate();
  assert.equal(finger.Update, false);
  s.root.activate();
  assert.equal(finger.Update, true);
  // components
  const m = a.createComponent(Mover);
  assert.equal(m.GameObject, a);
  assert.equal(a.Components[0], m);
  assert.equal(a.getComponent(Mover), m);
  m.Enabled = false;
  assert.equal(m.enabled, false);
  // accessors are not serialized fields
  assert.deepEqual(getFields(Mover).map((f) => f.name), ['speed']);
  assert.equal(a.Valid, true);
  GameObject.destroy(a);
  assert.equal(a.Valid, false);
});

test('RE-style names: Scene / Folder / SceneManager / Application', () => {
  const s = new Scene('Level');
  const f = s.root.addFolder('Enemies');
  f.addFolder('Wave1');
  assert.equal(s.root.find('Enemies/Wave1')?.Path, 'Enemies/Wave1');
  assert.deepEqual(s.root.Children.map((x) => x.Name), ['Enemies']);
  const e1 = s.createGameObject('Bat', f);
  s.createGameObject('Bat', f);
  e1.Tag = 'Enemy';
  assert.equal(s.findGameObject('Bat'), e1);
  assert.equal(s.findGameObjects('Bat').length, 2);
  assert.deepEqual(s.findGameObjectsWithTag('Enemy'), [e1]);
  assert.equal(f.GameObjects.length, 2);
  const m = e1.createComponent(Mover);
  SceneManager._setActive(s);
  assert.equal(SceneManager.CurrentScene, s);
  Application._reset();
  s.begin();
  s.step(0.05);
  s.step(0.05);
  assert.equal(s.FrameCount, 2);
  assert.equal(Application.FrameCount, 2);
  assert.ok(Math.abs(Application.UpTime - 0.1) < 1e-9);
  assert.ok(Math.abs(e1.Transform.LocalPosition.x - 0.2) < 1e-9);
  assert.deepEqual(m.log, ['start']);
  Application.TimeScale = 0;
  s.step(0.05);
  assert.equal(Application.DeltaTime, 0);
  s.end();
  Application._reset();
  assert.equal(typeof rs.SceneManager.loadScene, 'function');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Application, Behavior, GameObject, Input, PlayerInput, Scene } from '@rs/core';

test('input: getVector clamps diagonals, rebind the next key, save / load / reset binding overrides', async () => {
  Input.setActions([
    { name: 'Horizontal', negative: ['KeyA'], positive: ['KeyD'] },
    { name: 'Vertical', negative: ['KeyS'], positive: ['KeyW'] },
    { name: 'Jump', keys: ['Space'] },
  ]);
  Input._simulateKey('KeyD', true);
  Input._simulateKey('KeyW', true);
  const v = Input.getVector('Horizontal', 'Vertical');
  assert.ok(Math.abs(Math.hypot(v.x, v.y) - 1) < 1e-9 && v.x > 0.7 && v.y > 0.7);
  Input._simulateKey('KeyD', false);
  Input._simulateKey('KeyW', false);
  Input._endFrame();
  const p = Input.rebind('Jump');
  assert.ok(Input.isRebinding);
  Input._simulateKey('KeyJ', true);
  assert.equal(await p, 'KeyJ');
  assert.ok(!Input.getKey('KeyJ'), 'the rebinding key press is consumed');
  Input._simulateKey('KeyJ', false);
  Input._endFrame();
  Input._simulateKey('KeyJ', true);
  assert.ok(Input.getActionDown('Jump'), 'Jump now on J');
  Input._simulateKey('KeyJ', false);
  Input._endFrame();
  const saved = Input.saveBindings();
  assert.deepEqual(JSON.parse(saved).map((a: { name: string }) => a.name), ['Jump']);
  Input.resetBindings();
  assert.deepEqual(Input.actions.find((a) => a.name === 'Jump')!.keys, ['Space']);
  Input.loadBindings(saved);
  assert.deepEqual(Input.actions.find((a) => a.name === 'Jump')!.keys, ['KeyJ']);
  const esc = Input.rebind('Jump');
  Input._simulateKey('Escape', true);
  assert.equal(await esc, null, 'Escape cancels');
  Input._simulateKey('Escape', false);
  Input._endFrame();
  Input.resetBindings();
});

test('PlayerInput sends onJump / onJumpReleased / onHorizontal(value) to its object', () => {
  Input.setActions([
    { name: 'Horizontal', negative: ['KeyA'], positive: ['KeyD'] },
    { name: 'Jump', keys: ['Space'] },
  ]);
  const log: string[] = [];
  class Hero extends Behavior {
    onJump() {
      log.push('jump');
    }
    onJumpReleased() {
      log.push('released');
    }
    onHorizontal(v: number) {
      log.push(`h ${v}`);
    }
  }
  const scene = new Scene('pi');
  const go = new GameObject('hero');
  go.addComponent(Hero);
  go.addComponent(PlayerInput);
  scene.add(go);
  Application._reset();
  scene.begin();
  scene.step(1 / 60);
  Input._simulateKey('Space', true);
  Input._simulateKey('KeyD', true);
  scene.step(1 / 60);
  scene.step(1 / 60);
  Input._simulateKey('Space', false);
  Input._simulateKey('KeyD', false);
  scene.step(1 / 60);
  assert.deepEqual(log, ['h 1', 'jump', 'h 0', 'released']); // per frame, in the action table's order
  scene.end();
});

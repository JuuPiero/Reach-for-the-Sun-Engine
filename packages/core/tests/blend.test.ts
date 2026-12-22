import test from 'node:test';
import assert from 'node:assert/strict';
import { Assets, blendWeights, GameObject, Motion, normalizeFsm, type FsmBlend } from '@rs/core';

const round = (l: [string, number][]) => l.map(([c, w]) => [c, Math.round(w * 1000) / 1000]);

test('blendWeights: 1D thresholds (clamped ends, linear between), 2D freeform inverse distance', () => {
  const b: FsmBlend = { type: '1d', param: 'speed', motions: [{ clip: 'Run', threshold: 6 }, { clip: 'Idle', threshold: 0 }, { clip: 'Walk', threshold: 2 }] };
  const at = (v: number) => round(blendWeights(b, () => v));
  assert.deepEqual(at(-1), [['Idle', 1]]);
  assert.deepEqual(at(1), [['Idle', 0.5], ['Walk', 0.5]]);
  assert.deepEqual(at(2), [['Walk', 1]]);
  assert.deepEqual(at(5), [['Walk', 0.25], ['Run', 0.75]]);
  assert.deepEqual(at(9), [['Run', 1]]);
  const d: FsmBlend = { type: '2d', param: 'x', paramY: 'y', motions: [{ clip: 'F', x: 0, y: 1 }, { clip: 'B', x: 0, y: -1 }, { clip: 'L', x: -1, y: 0 }, { clip: 'R', x: 1, y: 0 }] };
  const p = { x: 0, y: 1 };
  assert.deepEqual(blendWeights(d, (n) => p[n as 'x' | 'y']), [['F', 1]]);
  p.y = 0.5;
  p.x = 0.5;
  const w = new Map(blendWeights(d, (n) => p[n as 'x' | 'y']));
  assert.ok(Math.abs([...w.values()].reduce((a, b2) => a + b2, 0) - 1) < 1e-9);
  assert.ok(Math.abs(w.get('F')! - w.get('R')!) < 1e-9 && w.get('F')! > w.get('B')!);
});

test('Motion: blend-tree state keeps clips in step, follows the parameter, cross-fades into / out of it', () => {
  const fsm = normalizeFsm({
    initial: 'Move',
    parameters: [{ name: 'speed', type: 'float', value: 0 }, { name: 'jump', type: 'trigger' }],
    states: [
      { name: 'Move', clip: '', blend: { type: '1d', param: 'speed', motions: [{ clip: 'Idle', threshold: 0 }, { clip: 'Walk', threshold: 2 }, { clip: 'Run', threshold: 6 }] } },
      { name: 'Jump', clip: 'Jump', loop: false },
    ],
    transitions: [
      { from: '*', to: 'Jump', conditions: [{ param: 'jump' }], duration: 0.2 },
      { from: 'Jump', to: 'Move', conditions: [], exitTime: 1, duration: 0 },
    ],
  });
  Assets.setFsm('Assets/B.fsm.json', fsm);
  const m = new GameObject('R').addComponent(Motion);
  m.fsm = 'Assets/B.fsm.json';
  m._setClips(new Map([['Idle', 2], ['Walk', 1], ['Run', 0.5], ['Jump', 1]]));
  m.restart();
  assert.deepEqual(m.layers.map((l) => [l.clip, l.weight]), [['Idle', 1]]);
  m.setFloat('speed', 1);
  m.tick(0.3);
  // weighted length = 0.5 × 2 + 0.5 × 1 = 1.5 s → normalized time 0.2, each clip at 0.2 of its own length
  const by = new Map(m.layers.map((l) => [l.clip, l]));
  assert.ok(Math.abs(by.get('Idle')!.weight - 0.5) < 1e-9 && Math.abs(by.get('Walk')!.weight - 0.5) < 1e-9);
  assert.ok(Math.abs(m.normalizedTime - 0.2) < 1e-9);
  assert.ok(Math.abs(by.get('Idle')!.time - 0.4) < 1e-9 && Math.abs(by.get('Walk')!.time - 0.2) < 1e-9);
  assert.equal(m.currentClip, 'Idle');
  m.setFloat('speed', 5);
  m.tick(0.01);
  assert.deepEqual([...m.blendWeights.keys()].sort(), ['Run', 'Walk']);
  assert.equal(m.currentClip, 'Run');
  // into Jump: the blend fades out as a whole
  m.setTrigger('jump');
  m.tick(0.01);
  m.tick(0.1);
  assert.equal(m.state, 'Jump');
  const total = m.layers.reduce((a, l) => a + l.weight, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, JSON.stringify(m.layers));
  assert.ok(m.layers.some((l) => l.clip === 'Jump' && l.weight > 0.4 && l.weight < 0.6));
  m.tick(1);
  assert.equal(m.state, 'Move', 'exit time 1 back to the blend');
  assert.deepEqual(m.layers.map((l) => l.clip).sort(), ['Run', 'Walk']);
});

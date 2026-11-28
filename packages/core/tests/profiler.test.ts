import test from 'node:test';
import assert from 'node:assert/strict';
import { Application, Behavior, GameObject, Profiler, Scene } from '@rs/core';

test('Profiler: off = nothing recorded; on = phases, nested script samples, deep per-type timings, counters, ring capacity', () => {
  class Busy extends Behavior {
    update() {
      Profiler.beginSample('AI');
      Profiler.beginSample('Path');
      const t = performance.now();
      while (performance.now() - t < 1);
      Profiler.endSample();
      Profiler.endSample();
    }
  }
  const scene = new Scene('p');
  const go = new GameObject('g');
  go.addComponent(Busy);
  scene.add(go);
  Application._reset();
  scene.begin();
  Profiler.clear();
  Profiler.enabled = false;
  for (let i = 0; i < 3; i++) {
    Profiler._beginFrame();
    scene.step(1 / 60);
  }
  assert.equal(Profiler.frames.length, 0);
  Profiler.enabled = true;
  Profiler.deep = true;
  Profiler.capacity = 5;
  for (let i = 0; i < 8; i++) {
    Profiler._beginFrame();
    scene.step(1 / 60);
  }
  Profiler._beginFrame();
  const frames = Profiler.frames;
  assert.equal(frames.length, 5, 'ring keeps capacity frames');
  const f = frames[frames.length - 1];
  const names = f.samples.map((s) => s.name);
  for (const n of ['Start', 'Update', 'Timers / Tweens', 'LateUpdate']) assert.ok(names.includes(n), `${n} in ${names}`);
  const upd = f.samples.find((s) => s.name === 'Update')!;
  const ai = upd.children.find((s) => s.name === 'AI');
  assert.ok(ai && ai.children[0]?.name === 'Path' && ai.children[0].ms >= 0.9, 'nested script samples under Update');
  assert.ok(upd.children.some((s) => s.name === 'Busy'), 'deep: per component type under its phase');
  assert.equal(f.counters.Objects, 1);
  assert.ok(f.ms > 0);
  Profiler.enabled = false;
  Profiler.deep = false;
  Profiler.capacity = 300;
  scene.end();
});

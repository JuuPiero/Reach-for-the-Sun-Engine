import test from 'node:test';
import assert from 'node:assert/strict';
import { Application, Behavior, GameObject, Scene, SceneManager, Tween, Vector3 } from '@rs/core';

const drain = () => new Promise((r) => setImmediate(r));
async function steps(scene: Scene, n: number, dt = 0.1) {
  for (let i = 0; i < n; i++) {
    scene.step(dt);
    await drain();
  }
}

test('Tween shortcuts and sequences: move / scale / value, append + join + wait + call in order, loops', async () => {
  const scene = new Scene('tw');
  const go = new GameObject('g');
  scene.add(go);
  SceneManager._setActive(scene);
  Application._reset();
  scene.begin();
  const log: string[] = [];
  let v = 0;
  const seq = Tween.sequence()
    .append(() => Tween.move(go, new Vector3(4, 0, 0), 0.5, { ease: 'linear' }))
    .join(() => Tween.scale(go, 2, 0.5, { ease: 'linear' }))
    .call(() => log.push(`moved ${go.transform.localPosition.x.toFixed(1)} ${go.transform.localScale.x.toFixed(1)}`))
    .wait(0.3)
    .append(() => Tween.value(0, 10, 0.2, (x) => (v = x), { ease: 'linear' }))
    .call(() => log.push(`value ${v.toFixed(1)}`));
  const done = seq.play().then(() => log.push('done'));
  await steps(scene, 3);
  assert.ok(go.transform.localPosition.x > 1 && go.transform.localPosition.x < 4, 'moving');
  assert.ok(go.transform.localScale.x > 1.2, 'joined scale runs at the same time');
  await steps(scene, 15);
  await done;
  assert.deepEqual(log, ['moved 4.0 2.0', 'value 10.0', 'done']);
  scene.end();
});

test('coroutines: frames, seconds, promises, nested generators, stopCoroutine / stopAllCoroutines', async () => {
  const scene = new Scene('co');
  const go = new GameObject('g');
  class Co extends Behavior {}
  const c = go.addComponent(Co);
  scene.add(go);
  Application._reset();
  scene.begin();
  const log: string[] = [];
  function* inner(): Generator<unknown, void, unknown> {
    yield 0.2;
    log.push(`inner ${scene.time.toFixed(1)}`);
  }
  function* main(): Generator<unknown, void, unknown> {
    log.push('start');
    yield null;
    log.push(`frame ${scene.time.toFixed(1)}`);
    yield 0.3;
    log.push(`sec ${scene.time.toFixed(1)}`);
    yield* inner();
    yield Promise.resolve();
    log.push('end');
  }
  c.startCoroutine(main());
  await steps(scene, 10);
  assert.deepEqual(log, ['start', 'frame 0.1', 'sec 0.4', 'inner 0.6', 'end']);
  let n = 0;
  function* forever(): Generator<unknown, void, unknown> {
    for (;;) {
      n++;
      yield null;
    }
  }
  const h = c.startCoroutine(forever());
  await steps(scene, 3);
  c.stopCoroutine(h);
  const k = n;
  await steps(scene, 3);
  assert.equal(n, k, 'stopped');
  c.startCoroutine(forever());
  c.startCoroutine(forever());
  await steps(scene, 2);
  c.stopAllCoroutines();
  const m = n;
  await steps(scene, 3);
  assert.equal(n, m, 'all stopped');
  scene.end();
});

test('@button: script methods become Inspector buttons (after TypeOptions.buttons, base classes first)', async () => {
  const { button, getButtons, Types } = await import('@rs/core');
  class Base extends Behavior {
    @button('Reset All')
    resetAll(): void {}
  }
  class Tool extends Base {
    @button()
    rebuildMesh(): void {}
  }
  Types.register(Tool, 'ButtonTool', 'component', { buttons: [{ label: 'Bake', method: 'bake' }] });
  assert.deepEqual(getButtons(Tool).map((b) => `${b.label}:${b.method}`), ['Bake:bake', 'Reset All:resetAll', 'Rebuild Mesh:rebuildMesh']);
});

test('onEnable / onDisable: after awake, on enabled changes in play, before onDestroy and when play ends', async () => {
  const log: string[] = [];
  class Life extends Behavior {
    awake() {
      log.push('awake');
    }
    onEnable() {
      log.push('enable');
    }
    onDisable() {
      log.push('disable');
    }
    onDestroy() {
      log.push('destroy');
    }
  }
  const scene = new Scene('life');
  const go = new GameObject('g');
  const c = go.addComponent(Life);
  c.enabled = false; // edit mode: no callbacks
  c.enabled = true;
  scene.add(go);
  Application._reset();
  scene.begin();
  c.enabled = false;
  c.enabled = false;
  c.enabled = true;
  scene.destroy(go);
  scene.step(1 / 60);
  assert.deepEqual(log, ['awake', 'enable', 'disable', 'enable', 'disable', 'destroy']);
  const go2 = new GameObject('h');
  scene.add(go2);
  go2.addComponent(Life);
  log.length = 0;
  scene.end();
  assert.deepEqual(log, ['disable', 'destroy']);
});

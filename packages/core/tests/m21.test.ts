import test from 'node:test';
import assert from 'node:assert/strict';
import { Assets, Behavior, Prefab, Resources, Scene, sceneFromJson } from '@rs/core';

const drain = () => new Promise((r) => setImmediate(r));

class Watch extends Behavior {
  log: string[] = [];
  onEnable(): void {
    this.log.push('enable');
  }
  onDisable(): void {
    this.log.push('disable');
  }
  onDestroy(): void {
    this.log.push('destroy');
  }
}

test('onEnable / onDisable follow object and folder activation (next frame) and component enabled (at once)', () => {
  const s = new Scene();
  const f = s.root.addFolder('F');
  const p = s.createGameObject('P', f);
  const c = s.createGameObject('C', p);
  const w = c.createComponent(Watch);
  const off = s.createGameObject('Off', f);
  off.UpdateSelf = false;
  const w2 = off.createComponent(Watch);
  s.begin();
  assert.deepEqual(w.log, ['enable']);
  assert.deepEqual(w2.log, [], 'inactive objects awake without onEnable');
  s.step(0.016);
  p.UpdateSelf = false;
  s.step(0.016);
  assert.deepEqual(w.log, ['enable', 'disable']);
  p.UpdateSelf = true;
  f.deactivate();
  s.step(0.016);
  assert.deepEqual(w.log, ['enable', 'disable'], 'still inactive through the folder');
  f.activate();
  off.UpdateSelf = true;
  s.step(0.016);
  assert.deepEqual(w.log, ['enable', 'disable', 'enable']);
  assert.deepEqual(w2.log, ['enable']);
  w.Enabled = false;
  w.Enabled = true;
  assert.deepEqual(w.log.slice(3), ['disable', 'enable']);
  c.destroy();
  s.step(0.016);
  assert.deepEqual(w.log.slice(5), ['disable', 'destroy']);
  s.end();
  assert.deepEqual(w2.log, ['enable', 'disable', 'destroy']);
});

test('DestroySignal + wait(seconds, signal): aborted waits reject, plain waits stay silent', async () => {
  const s = new Scene();
  const go = s.createGameObject('A');
  const b = go.createComponent(Watch);
  s.begin();
  let resolved = 0;
  let rejected = '';
  b.wait(0.05, b.DestroySignal).then(() => resolved++);
  b.wait(1, b.DestroySignal).then(
    () => resolved++,
    (e: Error) => (rejected = e.name),
  );
  for (let i = 0; i < 5; i++) s.step(0.02);
  await drain();
  assert.equal(resolved, 1);
  go.destroy();
  s.step(0.02);
  await drain();
  assert.equal(rejected, 'AbortError');
  assert.ok(b.DestroySignal.aborted);
  // an already aborted signal rejects at once
  const ctl = new AbortController();
  ctl.abort();
  await assert.rejects(s.wait(1, null, ctl.signal));
  s.end();
});

test('Resources: names without extensions, loadAll by folder, Assets.load by kind (prefab / json / text / other)', async () => {
  const files: Record<string, string> = {
    'Assets/Resources/Enemies/Bat.pfb.json': JSON.stringify({ format: 1, gameObject: { id: 1, name: 'Bat', transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, components: [], children: [] } }),
    'Assets/Resources/Enemies/Wolf.pfb.json': JSON.stringify({ format: 1, gameObject: { id: 1, name: 'Wolf', transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, components: [], children: [] } }),
    'Assets/Resources/Data/levels.json': JSON.stringify({ count: 3 }),
    'Assets/Resources/Text/intro.txt': 'Hello RS',
    'Assets/Resources/Sounds/hit.wav': 'RIFF',
  };
  (globalThis as { fetch: unknown }).fetch = async (url: string) => {
    const p = decodeURIComponent(url.replace(/^\/r\//, ''));
    const ok = p in files;
    return { ok, status: ok ? 200 : 404, json: async () => JSON.parse(files[p]), text: async () => files[p], arrayBuffer: async () => new TextEncoder().encode(files[p]).buffer };
  };
  Assets.baseUrl = '/r/';
  Resources._setPaths([...Object.keys(files), 'Assets/Scripts/X.ts', 'Assets/Other.txt']);
  assert.equal(Resources.Paths.length, 5);
  assert.equal(Resources.pathOf('Enemies/Bat'), 'Assets/Resources/Enemies/Bat.pfb.json');
  assert.equal(Resources.pathOf('Text/intro.txt'), 'Assets/Resources/Text/intro.txt');
  assert.equal(Resources.pathOf('Nope'), null);
  const bat = await Resources.load<Prefab>('Enemies/Bat');
  assert.ok(bat instanceof Prefab && bat.loaded);
  const all = await Resources.loadAll<Prefab>('Enemies');
  assert.deepEqual(all.map((p) => p.path).sort(), ['Assets/Resources/Enemies/Bat.pfb.json', 'Assets/Resources/Enemies/Wolf.pfb.json']);
  assert.deepEqual(await Resources.load('Data/levels'), { count: 3 });
  assert.equal(await Resources.load('Text/intro'), 'Hello RS');
  assert.equal(await Resources.load('Sounds/hit'), 'Assets/Resources/Sounds/hit.wav');
  assert.equal(await Resources.load('Nope'), null);
  assert.equal(await Assets.loadText('Assets/Resources/Text/intro.txt'), 'Hello RS');
  assert.equal(new Uint8Array(await Assets.loadBytes('Assets/Resources/Sounds/hit.wav'))[0], 'R'.charCodeAt(0));
  // a loaded resource prefab instantiates
  const s = await sceneFromJson({ format: 1, root: { name: 'Root', folders: [], gameObjects: [] } }, null);
  const inst = bat!.instantiate(null, null, s);
  assert.equal(inst.Name, 'Bat');
});

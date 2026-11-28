import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeBuildPlan } from '../vite/buildPlan';

/** A throw-away project: files = project-relative path → content (objects are written as JSON). */
function project(files: Record<string, unknown>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-plan-'));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}
const go = (id: number, components: { type: string; fields?: Record<string, unknown> }[], extra: Record<string, unknown> = {}) => ({ id, name: `o${id}`, transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, components, children: [], ...extra });
const scene = (...objects: unknown[]) => ({ format: 1, root: { name: 'Root', folders: [], gameObjects: objects } });

test('build plan: a cube scene ships only its scene, the box shape and its light', () => {
  const root = project({
    'rs.project.json': { name: 'P', startScene: 'Assets/Scenes/A.scn.json' },
    'Assets/Scenes/A.scn.json': scene(go(1, [{ type: 'Mesh', fields: { shape: 'Box' } }]), go(2, [{ type: 'DirectionalLight', fields: { shadows: false } }])),
    'Assets/Scenes/B.scn.json': scene(go(1, [{ type: 'ParticleSystem' }])),
    'Assets/Textures/Unused.png': 'x',
    'Assets/Scripts/Spin.ts': 'export class Spin {}',
  });
  const p = makeBuildPlan(root);
  assert.deepEqual(p.files, ['Assets/Scenes/A.scn.json']);
  assert.deepEqual([...p.modules.keys()].sort(), ['lights/directional', 'shapes/box']);
  assert.deepEqual(p.scripts, []);
  assert.ok(p.excluded.files.includes('Assets/Textures/Unused.png') && p.excluded.files.includes('Assets/Scenes/B.scn.json'));
  assert.ok(p.excluded.modules.includes('physics') && p.excluded.modules.includes('models') && p.excluded.modules.includes('shadows'));
});

test('build plan: references are followed through prefabs, materials, scripts and scene paths', () => {
  const root = project({
    'rs.project.json': { name: 'P', startScene: 'Assets/Scenes/Main.scn.json' },
    'Assets/Scenes/Main.scn.json': scene(
      go(1, [{ type: 'Mesh', fields: { shape: 'Model', model: 'Assets/Models/Hero.gltf' } }, { type: 'Player', fields: { param: 'Assets/Data/Hero.user.json' } }]),
      go(2, [], { prefab: 'Assets/Prefabs/Coin.pfb.json', overrides: { objects: { 2: { 'Mesh#0': { shape: 'Torus' } } } } }),
      go(3, [{ type: 'DirectionalLight' }, { type: 'Environment', fields: { bloom: true } }]),
    ),
    'Assets/Scenes/Next.scn.json': scene(go(1, [{ type: 'UIText' }])),
    'Assets/Prefabs/Coin.pfb.json': { format: 1, gameObject: go(2, [{ type: 'Mesh', fields: { material: 'Assets/Materials/Gold.mat.json' } }, { type: 'Collider', fields: { isTrigger: true } }]) },
    'Assets/Materials/Gold.mat.json': { format: 1, type: 'Material', fields: { texture: 'Assets/Textures/Gold.png' } },
    'Assets/Textures/Gold.png': 'png',
    'Assets/Models/Hero.gltf': { buffers: [{ uri: 'Hero.bin' }], images: [{ uri: 'tex/Hero%20Skin.png' }, { uri: 'data:image/png;base64,AAAA' }] },
    'Assets/Models/Hero.bin': 'bin',
    'Assets/Models/tex/Hero Skin.png': 'png',
    'Assets/Data/Hero.user.json': { format: 1, type: 'HeroParam', fields: { speed: 3 } },
    'Assets/Scripts/Player.ts': "import { Behavior } from '@rs/core';\nexport class Player extends Behavior { next = 'Assets/Scenes/Next.scn.json'; update() { this.getComponent('Health'); Debug.drawLine(); } }",
    'Assets/Scripts/Health.ts': 'export class Health {}',
    'Assets/Scripts/HeroParam.ts': 'export class HeroParam {}',
    'Assets/Scripts/Unused.ts': "export class Unused { s = 'Assets/Sounds/Boom.wav'; }",
    'Assets/Sounds/Boom.wav': 'wav',
  });
  const p = makeBuildPlan(root);
  for (const f of ['Assets/Prefabs/Coin.pfb.json', 'Assets/Materials/Gold.mat.json', 'Assets/Textures/Gold.png', 'Assets/Models/Hero.gltf', 'Assets/Models/Hero.bin', 'Assets/Models/tex/Hero Skin.png', 'Assets/Data/Hero.user.json', 'Assets/Scenes/Next.scn.json'])
    assert.ok(p.files.includes(f), `${f} ships`);
  assert.ok(!p.files.includes('Assets/Sounds/Boom.wav'), 'a path named only by an unused script is left out');
  assert.deepEqual(p.scripts, ['Assets/Scripts/Health.ts', 'Assets/Scripts/HeroParam.ts', 'Assets/Scripts/Player.ts']);
  for (const m of ['models', 'physics', 'environment', 'post', 'shadows', 'ui', 'debugLines', 'shapes/torus', 'lights/directional']) assert.ok(p.modules.has(m), `${m} needed`);
  assert.ok(!p.modules.has('particles'));
  assert.match(p.modules.get('physics')!, /Collider in Assets\/Prefabs\/Coin\.pfb\.json/);
});

test('build plan: Build Settings scenes, include patterns, stripUnused off', () => {
  const root = project({
    'rs.project.json': { name: 'P', startScene: 'Assets/Scenes/A.scn.json', build: { scenes: ['Assets/Scenes/B.scn.json'], include: ['Assets/Levels/'] } },
    'Assets/Scenes/A.scn.json': scene(go(1, [{ type: 'ParticleSystem' }])),
    'Assets/Scenes/B.scn.json': scene(go(1, [{ type: 'Camera' }])),
    'Assets/Levels/L1.json': { level: 1 },
    'Assets/Levels/L2.json': { level: 2 },
  });
  const p = makeBuildPlan(root);
  assert.deepEqual(p.files, ['Assets/Levels/L1.json', 'Assets/Levels/L2.json', 'Assets/Scenes/B.scn.json']);
  assert.ok(!p.modules.has('particles'));
  const all = makeBuildPlan(project({ 'rs.project.json': { name: 'P', build: { stripUnused: false } }, 'Assets/Scenes/Main.scn.json': scene(), 'Assets/X.png': 'x', 'Assets/S.ts': 'export class S {}' }));
  assert.deepEqual(all.files, ['Assets/Scenes/Main.scn.json', 'Assets/X.png']);
  assert.deepEqual(all.scripts, ['Assets/S.ts']);
});

test('build plan: the Demo project', () => {
  const engine = [process.cwd(), path.resolve(process.cwd(), '..')].find((d) => fs.existsSync(path.join(d, 'examples', 'Demo', 'rs.project.json')));
  if (!engine) return;
  const p = makeBuildPlan(path.join(engine, 'examples', 'Demo'));
  assert.ok(p.files.includes('Assets/Scenes/Title.scn.json'), 'Title scene reached through TitleMenu / HUD data');
  assert.ok(p.files.includes('Assets/Models/Robot.glb') && p.files.includes('Assets/Prefabs/Coin.pfb.json'));
  assert.equal(p.scripts.length, 6);
  for (const m of ['physics', 'models', 'particles', 'ui', 'environment']) assert.ok(p.modules.has(m), m);
  assert.deepEqual(p.warnings, []);
});

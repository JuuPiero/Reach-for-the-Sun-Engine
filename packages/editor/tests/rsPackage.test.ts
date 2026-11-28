import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectPackage, importPackage, readPackage, writePackage } from '../server/rsPackage';

test('.rspackage: a prefab exports with its materials, textures and scripts; import reports new / same / conflict / overwritten', () => {
  const demo = [process.cwd(), path.resolve(process.cwd(), '..')].map((d) => path.join(d, 'examples', 'Demo')).find((d) => fs.existsSync(path.join(d, 'rs.project.json')));
  if (!demo) return;
  const files = collectPackage(demo, ['Assets/Prefabs/Coin.pfb.json']);
  assert.ok(files.includes('Assets/Prefabs/Coin.pfb.json'));
  assert.ok(files.includes('Assets/Materials/Gold.mat.json'), `material: ${files}`);
  assert.ok(files.includes('Assets/Scripts/Rotator.ts'), 'script of a component type');
  assert.ok(files.includes('Assets/Textures/Sparkle.png'), 'particle texture');
  assert.ok(!files.includes('Assets/Scenes/Main.scn.json'), 'nothing unrelated');
  const pkg = writePackage(demo, files);
  const read = readPackage(pkg);
  assert.equal(read.length, files.length);
  // into an empty project, then again (same), then with a changed file (conflict / overwrite)
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-pkg-'));
  const first = importPackage(dst, read, true, false);
  assert.ok(first.every((f) => f.status === 'new'));
  assert.ok(fs.existsSync(path.join(dst, 'Assets/Prefabs/Coin.pfb.json')));
  assert.ok(importPackage(dst, read, true, false).every((f) => f.status === 'same'));
  fs.writeFileSync(path.join(dst, 'Assets/Scripts/Rotator.ts'), '// changed');
  const second = importPackage(dst, read, true, false);
  assert.equal(second.find((f) => f.path === 'Assets/Scripts/Rotator.ts')!.status, 'conflict');
  assert.equal(fs.readFileSync(path.join(dst, 'Assets/Scripts/Rotator.ts'), 'utf8'), '// changed', 'conflicts are kept');
  const third = importPackage(dst, read, true, true);
  assert.equal(third.find((f) => f.path === 'Assets/Scripts/Rotator.ts')!.status, 'overwritten');
  assert.notEqual(fs.readFileSync(path.join(dst, 'Assets/Scripts/Rotator.ts'), 'utf8'), '// changed');
  // paths outside Assets/ are ignored
  assert.equal(importPackage(dst, [{ path: '../evil.txt', data: 'eA==' }], true, true).length, 0);
});

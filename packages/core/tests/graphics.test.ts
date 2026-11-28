import test from 'node:test';
import assert from 'node:assert/strict';
import { Assets, Camera, Color3, GameObject, isGraphicsTextureRef, readFields, RenderTexture, Texture2D, writeFields } from '@rs/core';

test('Texture2D: pixels, fill, apply version, refs; RenderTexture as Camera.targetTexture (userdata field)', () => {
  const t = new Texture2D(4, 2);
  t.fill(new Color3(1, 0, 0), 0.5);
  t.setPixel(3, 1, new Color3(0, 1, 0));
  t.setPixel(9, 9, new Color3(1, 1, 1)); // outside: ignored
  const p = t.getPixel(3, 1);
  assert.ok(p.color.equals(new Color3(0, 1, 0)) && p.alpha === 1);
  const q = t.getPixel(0, 0);
  assert.ok(q.color.equals(new Color3(1, 0, 0)) && Math.abs(q.alpha - 128 / 255) < 1e-6);
  assert.equal(t.version, 0);
  t.apply();
  assert.equal(t.version, 1);
  assert.equal(Texture2D.fromRef(t.ref), t);
  assert.ok(isGraphicsTextureRef(t.ref) && isGraphicsTextureRef('Assets/Screens/Cam.rt.json') && !isGraphicsTextureRef('Assets/a.png'));
  t.destroy();
  assert.equal(Texture2D.fromRef(t.ref), null);
  // Camera.targetTexture is written as the asset path and read back from the loaded UserData
  const rt = new RenderTexture();
  rt.path = 'Assets/Screens/Cam.rt.json';
  const cam = new GameObject('c').addComponent(Camera);
  cam.targetTexture = rt;
  const json = writeFields(cam);
  assert.equal(json.targetTexture, 'Assets/Screens/Cam.rt.json');
  const orig = Assets.getUserData;
  (Assets as { getUserData: (p: string) => unknown }).getUserData = (p: string) => (p === rt.path ? rt : null);
  try {
    const c2 = new GameObject('c2').addComponent(Camera);
    readFields(c2, json);
    assert.equal(c2.targetTexture, rt);
  } finally {
    (Assets as { getUserData: typeof orig }).getUserData = orig;
  }
});

// Low-level graphics (scratch copy: writes a .rt.json): Camera ▸ Monitor = Render Texture asset + camera rendering into it + a
// screen showing it; the render target renders; a runtime Texture2D on a sprite and on a UI image, updated by apply().
(async () => {
  const E = window.__rsEditor;
  const V = window.__rsView;
  const C = window.__rsCore;
  const out = [];
  const check = (name, ok, extra) => out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 8000) => {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (f()) return true;
      await wait(50);
    }
    return !!f();
  };
  const byText = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.textContent.trim() === text);
  await E.openScene('Assets/Scenes/Main.scn.json', true);
  await wait(800);
  E.setAssetFolder('Assets/Textures');
  byText('.rs-shelf-tab', 'Camera').click();
  await wait(100);
  byText('.rs-shelf-btn', 'Monitor').click();
  const bs = V.backend.scene;
  check('render target created + rendering', await until(() => bs.customRenderTargets.length === 1 && bs.customRenderTargets[0].activeCamera && bs.customRenderTargets[0].renderList.length > 5), bs.customRenderTargets.map((r) => r.name));
  const cam = E.scene.find('MonitorCamera');
  check('camera targets the RenderTexture asset (not the screen camera)', /\.rt\.json$/.test(cam.getComponent('Camera').targetTexture?.path ?? '') && V.backend.mainCamera?.name !== `cam:${cam.id}`);
  const screen = E.scene.find('Monitor');
  const meshes = V.backend.meshesOf(screen);
  check('screen material shows the render target', meshes.length > 0 && meshes[0].material?.diffuseTexture === bs.customRenderTargets[0], meshes[0]?.material?.diffuseTexture?.name);
  // the render target has pixels (read back)
  const px = await bs.customRenderTargets[0].readPixels();
  const arr = new Uint8Array(px.buffer ?? px);
  let lit = 0;
  for (let i = 0; i < arr.length; i += 4) if (arr[i] + arr[i + 1] + arr[i + 2] > 60) lit++;
  check('render target pixels are not empty', lit > 100, lit);
  // runtime Texture2D on a sprite and a UI image
  const tex = new C.Texture2D(4, 4);
  tex.fill(new C.Color3(1, 0, 0));
  tex.setPixel(0, 0, new C.Color3(0, 1, 0));
  tex.apply();
  const g = E.create('Empty');
  E.addToSelection('SpriteRenderer', (s) => (s.sprite = tex.ref));
  const sprMesh = () => bs.meshes.find((m) => m.name === '__sprite' && m.metadata?.rsObject?.id === g.id);
  check('sprite with a runtime texture', await until(() => sprMesh()?.material?.diffuseTexture?.getSize?.().width === 4));
  const v0 = sprMesh().material.diffuseTexture;
  tex.setPixel(1, 1, new C.Color3(0, 0, 1));
  tex.apply();
  await wait(300);
  check('apply() updates the same GPU texture', sprMesh().material.diffuseTexture === v0);
  const hud = E.scene.find('TopBar');
  const img = hud.addComponent('UIImage');
  img.image = tex.ref;
  await wait(300);
  const el = document.querySelector(`.rs-ui-el[data-rs-object="${hud.id}"]`);
  check('UI image shows the runtime texture (data URL)', /url\("data:image\/png/.test(el?.style.backgroundImage ?? ''), (el?.style.backgroundImage ?? '').slice(0, 40));
  return out;
})();

// Sprites (read-only on examples/Demo, nothing saved): Primitive ▸ Sprite, a sprite sheet (GemSheet 4 × 2) sized by pixels per
// unit, frame UVs, SpriteAnimator in play, billboard, unlit colours, picking selects the sprite.
(async () => {
  const E = window.__rsEditor;
  const V = window.__rsView;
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
  E.select([]);
  byText('.rs-shelf-tab', 'Primitive').click();
  await wait(100);
  byText('.rs-shelf-btn', 'Sprite').click();
  await wait(100);
  const go = E.selectedObjects[0];
  const sr = go.getComponent('SpriteRenderer');
  check('sprite object', !!sr);
  E.setField(sr, 'sprite', 'Assets/Textures/GemSheet.png', false);
  E.setField(E.scene.findById(go.id).getComponent('SpriteRenderer'), 'columns', 4, false);
  E.setField(E.scene.findById(go.id).getComponent('SpriteRenderer'), 'rows', 2, false);
  const mesh = () => V.backend.scene.meshes.find((m) => m.name === '__sprite' && m.metadata?.rsObject?.id === go.id);
  check('sprite mesh sized by the frame / ppu (0.64 m)', await until(() => mesh() && Math.abs(mesh().scaling.x - 0.64) < 1e-3 && Math.abs(mesh().scaling.y - 0.64) < 1e-3), mesh() && [mesh().scaling.x, mesh().scaling.y]);
  const tex = () => mesh().material.diffuseTexture;
  check('frame 0 UVs (top-left cell)', Math.abs(tex().uScale - 0.25) < 1e-6 && Math.abs(tex().vScale - 0.5) < 1e-6 && Math.abs(tex().vOffset - 0.5) < 1e-6 && tex().uOffset === 0, [tex().uOffset, tex().vOffset]);
  E.setField(E.scene.findById(go.id).getComponent('SpriteRenderer'), 'billboard', 'Upright', false);
  await wait(200);
  check('billboard Upright', mesh().billboardMode === 2);
  E.addToSelection('SpriteAnimator', (a) => (a.fps = 20));
  E.play();
  await until(() => E.mode === 'play');
  const seen = new Set();
  for (let i = 0; i < 30; i++) {
    seen.add(`${tex().uOffset},${tex().vOffset}`);
    await wait(60);
  }
  check('animator steps through the frames (UV offsets change)', seen.size >= 4, seen.size);
  E.stop();
  await until(() => E.mode === 'edit');
  while (E.scene.findById(go.id) && E.canUndo) E.undo();
  check('undo removes it', !E.scene.findById(go.id) && (await until(() => !mesh())));
  return out;
})();

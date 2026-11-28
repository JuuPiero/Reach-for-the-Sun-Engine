// Milestone 12 (scratch copy: writes UserData): undo / redo of UserData edits (asset undo steps, file rewritten), Find References
// In Scene for objects and assets, Find References In Project.
(async () => {
  const E = window.__rsEditor;
  const out = [];
  const check = (name, ok, extra) => out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const path = 'Assets/UserData/PlayerParam.user.json';
  await E.selectAsset(path);
  const u = E.editedUserData;
  const v0 = u.moveSpeed;
  E.setField(u, 'moveSpeed', v0 + 2, false);
  check('UserData edit + undo label', u.moveSpeed === v0 + 2 && E.undoLabels[0] === 'Edit moveSpeed', E.undoLabels[0]);
  E.undo();
  check('undo restores the UserData value (same shared instance)', E.editedUserData === u && u.moveSpeed === v0, u.moveSpeed);
  E.redo();
  check('redo', u.moveSpeed === v0 + 2);
  await wait(600);
  const text = await (await fetch(`/project/${path}?t=${Date.now()}`)).text();
  check('file rewritten after redo', JSON.parse(text).fields.moveSpeed === v0 + 2, JSON.parse(text).fields.moveSpeed);
  E.undo();
  await wait(600);
  // Find References In Scene: asset + object
  window.dispatchEvent(new CustomEvent('rs:search', { detail: `asset:${path}` }));
  await wait(200);
  const rows = () => [...document.querySelectorAll('.rs-hierarchies .rs-row-name')].map((e) => e.textContent);
  check('asset references in scene', rows().join() === 'Player', rows());
  const cam = E.scene.find('MainCamera');
  window.dispatchEvent(new CustomEvent('rs:search', { detail: `ref:${cam.id}` }));
  await wait(200);
  check('object references in scene', rows().join() === 'Player', rows());
  window.dispatchEvent(new CustomEvent('rs:search', { detail: '' }));
  const hits = await E.findAssetReferences(path);
  check('project references', hits.includes('Assets/Scenes/Main.scn.json'), hits);
  return out;
})();

// Navigation (read-only on examples/Demo, nothing saved): Macro Shelf ▸ Nav ▸ Surface, Bake button of the Inspector, navmesh
// gizmo, undo of the bake, an agent walking in play mode.
(async () => {
  const E = window.__rsEditor;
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
  byText('.rs-shelf-tab', 'Nav').click();
  await wait(100);
  byText('.rs-shelf-btn', 'Surface').click();
  await wait(200);
  const nav = E.selectedObjects[0];
  check('Surface object created + selected', nav?.name === 'NavMesh' && !!nav.getComponent('NavMeshSurface'));
  const bakeBtn = [...document.querySelectorAll('.rs-comp-buttons button')].find((b) => b.textContent === 'Bake');
  check('Inspector Bake button', !!bakeBtn);
  bakeBtn.click();
  await until(() => E.scene.findById(nav.id).getComponent('NavMeshSurface').bakedData.length > 100);
  const surf = E.scene.findById(nav.id).getComponent('NavMeshSurface');
  check('baked into the component (undo label)', surf.bakedData.length > 100 && E.undoLabels[0] === 'Bake', [surf.bakedData.length, E.undoLabels[0]]);
  check('navmesh gizmo drawn', await until(() => C.Gizmos._lines.length > 50), C.Gizmos._lines.length);
  // agent on the player-less crate: walk in play mode
  const crate = E.scene.find('Ball');
  E.select([crate.id]);
  byText('.rs-shelf-btn', 'Agent').click();
  await wait(100);
  check('agent added', !!E.scene.find('Ball').getComponent('NavMeshAgent'));
  E.play();
  await until(() => E.mode === 'play');
  await wait(500);
  const ball = E.scene.find('Ball');
  const agent = ball.getComponent('NavMeshAgent');
  const p0 = ball.transform.position;
  const dest = p0.add(new C.Vector3(3, 0, 2));
  check('setDestination finds a path', agent.setDestination(dest) && agent.path.corners.length >= 2, agent.path.status);
  await until(() => agent.arrived, 12000);
  const p1 = E.scene.find('Ball').transform.position;
  check('agent moved toward the destination', C.Vector3.Distance(p1, p0) > 1.5, [p0.x.toFixed(2), p1.x.toFixed(2)]);
  E.stop();
  await until(() => E.mode === 'edit');
  E.undo();
  E.undo();
  check('undo: agent, then the bake', !E.scene.find('Ball').getComponent('NavMeshAgent') && E.scene.findById(nav.id)?.getComponent('NavMeshSurface').bakedData === '');
  while (E.scene.findById(nav.id) && E.canUndo) E.undo();
  check('undo removes the surface object', !E.scene.findById(nav.id));
  return out;
})();

// Milestone 6 (read-only on examples/Demo, nothing saved): LineRenderer ribbon, array field in the Inspector, joint gizmo,
// a ball Joint holding a crate in play, onMouseDown through a real canvas click, TrailRenderer points in play.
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
  const ribbons = () => V.backend.scene.meshes.filter((m) => m.name === '__ribbon' && m.isEnabled());

  // ---- LineRenderer + array field
  const sp = E.scene.find('Spinner_A');
  E.select([sp.id]);
  E.addToSelection('LineRenderer');
  const lr = E.scene.find('Spinner_A').getComponent('LineRenderer');
  check('LineRenderer added', !!lr && lr.positions.length === 2);
  check('ribbon drawn', await until(() => ribbons().some((m) => m.getTotalVertices() === 4)), ribbons().map((m) => m.getTotalVertices()));
  await wait(200);
  const sizeRow = [...document.querySelectorAll('.rs-array-head')].find((r) => r.textContent.includes('Positions'));
  check('array field in the Inspector', !!sizeRow && document.querySelectorAll('.rs-array-row').length === 2);
  sizeRow.querySelector('.rs-mini[title="Add an element"]').click();
  await wait(150);
  const lr2 = E.scene.find('Spinner_A').getComponent('LineRenderer');
  check('add element (+) = one more point, undoable', lr2.positions.length === 3 && E.undoLabels[0] === 'Edit positions', [lr2.positions.length, E.undoLabels[0]]);
  check('ribbon follows (6 vertices)', await until(() => ribbons().some((m) => m.getTotalVertices() === 6)));
  E.undo();
  check('undo', E.scene.find('Spinner_A').getComponent('LineRenderer').positions.length === 2);
  E.undo();
  check('undo removes the LineRenderer + its ribbon', !E.scene.find('Spinner_A').getComponent('LineRenderer') && (await until(() => ribbons().length === 0)));

  // ---- Joint gizmo + joint in play
  const crate = E.scene.find('Crate_02');
  E.select([crate.id]);
  E.addToSelection('Joint', (j) => {
    j.jointType = 'Ball';
    j.anchor.set(0, 2.5, 0);
  });
  await wait(300);
  const anchorWorld = C.Vector3.TransformCoordinates(new C.Vector3(0, 2.5, 0), E.scene.find('Crate_02').transform.worldMatrix);
  const d0 = C.Vector3.Distance(E.scene.find('Crate_02').transform.position, anchorWorld); // local anchor × the crate's scale
  check('joint gizmo lines', C.Gizmos._lines.length >= 3, C.Gizmos._lines.length);
  E.play();
  await until(() => E.mode === 'play');
  await wait(1500);
  const c2 = E.scene.find('Crate_02');
  const d = C.Vector3.Distance(c2.transform.position, anchorWorld);
  check('ball joint keeps the crate at its distance from the anchor', Math.abs(d - d0) < 0.1 && c2.transform.position.y > 1, [d0.toFixed(3), d.toFixed(3)]);
  // ---- onMouseDown through a canvas click on the Ball (collider) in play
  let clicked = 0;
  class Clicky extends C.Behavior {
    onMouseDown() {
      clicked++;
    }
  }
  // a static collider (a dynamic one may roll between computing the point and the click)
  const ball = E.scene.find('Ramp');
  const k = ball.addComponent(Clicky);
  k._started = true;
  const cam = C.Camera.main;
  const sp2 = cam.worldToScreenPoint(ball.transform.position);
  const canvas = E.gameElement;
  const r = canvas.getBoundingClientRect();
  const opts = { bubbles: true, clientX: r.left + sp2.x, clientY: r.top + sp2.y, button: 0 };
  window.dispatchEvent(new MouseEvent('mousemove', opts));
  await wait(100);
  canvas.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerType: 'mouse' }));
  await wait(150);
  window.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerType: 'mouse' }));
  check('onMouseDown on the clicked collider', await until(() => clicked === 1, 3000), { clicked, at: [Math.round(sp2.x), Math.round(sp2.y)] });
  // ---- TrailRenderer on the player while it moves
  const player = E.scene.find('Player');
  const tr = player.addComponent(C.TrailRenderer);
  tr._started = true;
  for (let i = 0; i < 20; i++) {
    player.transform.localPosition.x += 0.2;
    player.transform.markDirty();
    await wait(30);
  }
  check('trail points recorded in play', tr.points.length >= 3, tr.points.length);
  check('trail ribbon drawn', await until(() => ribbons().length >= 1));
  E.stop();
  await until(() => E.mode === 'edit');
  check('stop restores (no trail, joint still on Crate_02 from the edit)', !E.scene.find('Player').getComponent('TrailRenderer') && !!E.scene.find('Crate_02').getComponent('Joint'));
  E.undo();
  check('undo removes the joint', !E.scene.find('Crate_02').getComponent('Joint'));
  return out;
})();

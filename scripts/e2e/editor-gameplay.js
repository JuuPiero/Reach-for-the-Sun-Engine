// Splines + camera rigs (read-only on examples/Demo, nothing saved): Common ▸ Spline, spline gizmo, a follower moving along it in
// play, Camera ▸ VCam on the player + Brain on MainCamera: the game camera follows the player through the virtual camera.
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
  E.select([]);
  byText('.rs-shelf-tab', 'Common').click();
  await wait(100);
  byText('.rs-shelf-btn', 'Spline').click();
  await wait(200);
  const spline = E.selectedObjects[0];
  check('Spline object created', spline?.name === 'Spline' && !!spline.getComponent('Spline'));
  check('spline gizmo (curve + selected points)', await until(() => C.Gizmos._lines.length >= 20), C.Gizmos._lines.length);
  // a follower: the Ball moves along the spline in play
  const ball = E.scene.find('Spinner_A');
  E.select([ball.id]);
  E.addToSelection('SplineFollower', (f) => {
    f.spline = E.scene.findById(spline.id);
    f.speed = 3;
  });
  // virtual camera on the player + brain on the main camera
  const player = E.scene.find('Player');
  E.select([player.id]);
  byText('.rs-shelf-tab', 'Camera').click();
  await wait(100);
  byText('.rs-shelf-btn', 'VCam').click();
  await wait(100);
  const vcam = E.selectedObjects[0];
  check('VCam follows the selected object', vcam.getComponent('VirtualCamera')?.follow === E.scene.find('Player'));
  E.select([E.scene.find('MainCamera').id]);
  byText('.rs-shelf-btn', 'Brain').click();
  await wait(100);
  check('Brain on MainCamera', !!E.scene.find('MainCamera').getComponent('CameraBrain'));
  E.play();
  await until(() => E.mode === 'play');
  await wait(1200);
  const s = E.scene.findById(spline.id).getComponent('Spline');
  const f = E.scene.find('Spinner_A').getComponent('SplineFollower');
  const onCurve = C.Vector3.Distance(E.scene.find('Spinner_A').transform.position, s.evaluate(s.tAtDistance(f.distance))) < 1e-3;
  check('follower moves along the spline', f.distance > 1 && onCurve, f.distance);
  const cam = E.scene.find('MainCamera');
  const pl = E.scene.find('Player');
  const want = pl.transform.position.add(E.scene.findById(vcam.id).getComponent('VirtualCamera').offset);
  check('game camera = the virtual camera pose', C.Vector3.Distance(cam.transform.position, want) < 0.5 && cam.getComponent('CameraBrain').liveCamera?.gameObject.id === vcam.id, [cam.transform.position.asArray().map((v) => v.toFixed(2)), want.asArray().map((v) => v.toFixed(2))]);
  E.stop();
  await until(() => E.mode === 'edit');
  while ((E.scene.findById(spline.id) || E.scene.findById(vcam.id)) && E.canUndo) E.undo();
  check('undo removes the test objects', !E.scene.findById(spline.id) && !E.scene.findById(vcam.id) && !E.scene.find('MainCamera').getComponent('CameraBrain'));
  return out;
})();

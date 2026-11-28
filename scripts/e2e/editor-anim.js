// Animation window (scratch copy of examples/Demo: writes a clip file). Add Animation, New Clip, Add Property, keys by the
// track field and by record mode (a field edit at the playhead), preview restores the scene, asset undo, play mode plays the clip.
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
  const q = (s) => document.querySelector(s);
  const btn = (text, root = document) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim().endsWith(text));
  const setNum = async (input, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    input.focus();
    set.call(input, String(v));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    input.blur();
    await wait(120);
  };

  const sp = E.scene.find('Spinner_B');
  const x0 = sp.transform.localPosition.x;
  const sy0 = sp.transform.localScale.y;
  E.select([sp.id]);
  window.dispatchEvent(new Event('rs:animation-window'));
  check('window opens', await until(() => !!q('.rs-anim-window')));
  btn('Add Animation', q('.rs-anim-window')).click();
  check('Add Animation', await until(() => !!E.scene.find('Spinner_B').getComponent('Animation')));
  btn('New Clip', q('.rs-anim-window')).click();
  check('New Clip creates + assigns an asset', await until(() => /Spinner_B(_\d+)?\.anim\.json$/.test(E.scene.find('Spinner_B').getComponent('Animation').clip)));
  const path = E.scene.find('Spinner_B').getComponent('Animation').clip;
  await until(() => !!C.Assets.getClip(path));
  const clip = () => C.Assets.getClip(path);
  // Add Property ▸ (self) ▸ Transform ▸ position.x: a key at 0 with the current value
  btn('Add Property', q('.rs-anim-window')).click();
  await wait(100);
  const item = (label) => [...document.querySelectorAll('.rs-menu-item')].find((m) => m.textContent.trim().startsWith(label));
  item('Spinner_B (self)').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  await wait(80);
  item('Transform').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  await wait(80);
  item('position.x').click();
  await wait(150);
  check('property track added with a key at 0', clip().curves.length === 1 && clip().curves[0].keys.length === 1 && Math.abs(clip().curves[0].keys[0][1] - x0) < 1e-6, clip().curves);
  // scrub to 1 s by clicking the ruler, then type a value in the track field → key at 1 s
  const ruler = q('.rs-anim-ruler');
  const r = ruler.getBoundingClientRect();
  const lanes = q('.rs-anim-lanes');
  const zoom = 180;
  ruler.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: r.left + zoom * 1 - lanes.scrollLeft, clientY: r.top + 5 }));
  window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  await wait(200);
  check('scrub shows the frame + previews', q('.rs-anim-time').textContent.trim().startsWith('30') && E.previewLock, q('.rs-anim-time').textContent);
  await setNum(q('.rs-anim-track:not(.head) input'), x0 + 4);
  check('typed value = key at 1 s', clip().curves[0].keys.length === 2 && Math.abs(clip().curves[0].keys[1][0] - 1) < 1e-6 && Math.abs(clip().curves[0].keys[1][1] - (x0 + 4)) < 1e-6, clip().curves[0].keys);
  check('preview pose applied', await until(() => Math.abs(E.scene.find('Spinner_B').transform.localPosition.x - (x0 + 4)) < 1e-4), E.scene.find('Spinner_B').transform.localPosition.x);
  // record mode: an Inspector-style edit of scale.y at 0.5 s becomes a new track + key
  q('.rs-anim-window .rs-rec').click();
  await wait(100);
  ruler.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: r.left + zoom * 0.5 - lanes.scrollLeft, clientY: r.top + 5 }));
  window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  await wait(200);
  const g = E.scene.find('Spinner_B');
  g.transform.localScale.y = 2.5;
  g.transform.markDirty();
  E.changed();
  await wait(150);
  const sc = clip().curves.find((c) => c.property === 'scale.y');
  check('record mode keys the edited property', !!sc && sc.keys.length === 1 && Math.abs(sc.keys[0][0] - 0.5) < 1e-6 && Math.abs(sc.keys[0][1] - 2.5) < 1e-6, sc);
  check('no scene undo step while previewing', !E.undoLabels.some((l) => l === 'Edit position') && E.undoLabels[0] === 'Record Key', E.undoLabels.slice(0, 4));
  q('.rs-anim-window .rs-rec').click();
  // stop the preview: the scene is back to its edit pose
  const eye = [...q('.rs-anim-window').querySelectorAll('.rs-tool')].find((b) => b.title.startsWith('Preview the clip'));
  if (eye.classList.contains('active')) eye.click();
  await until(() => !E.previewLock);
  check('preview ends = edit pose restored', Math.abs(E.scene.find('Spinner_B').transform.localPosition.x - x0) < 1e-6 && Math.abs(E.scene.find('Spinner_B').transform.localScale.y - sy0) < 1e-6, [E.scene.find('Spinner_B').transform.localPosition.x, E.scene.find('Spinner_B').transform.localScale.y]);
  // asset undo / redo of the recorded key
  E.undo();
  check('undo removes the recorded key', !C.Assets.getClip(path).curves.some((c) => c.property === 'scale.y' && c.keys.length));
  E.redo();
  check('redo brings it back', C.Assets.getClip(path).curves.some((c) => c.property === 'scale.y' && c.keys.length === 1));
  // the file is written
  await wait(600);
  const text = await (await fetch(`/project/${path}?t=${Date.now()}`)).text();
  check('clip file written', JSON.parse(text).curves.length === 2, text.length);
  // play mode: the Animation plays the clip (position.x moves away from x0)
  E.play();
  await until(() => E.mode === 'play');
  await wait(700);
  const px = E.scene.find('Spinner_B').transform.localPosition.x;
  check('clip plays in play mode', Math.abs(px - x0) > 0.5, px);
  E.stop();
  await until(() => E.mode === 'edit');
  check('stop restores', Math.abs(E.scene.find('Spinner_B').transform.localPosition.x - x0) < 1e-6);
  return out;
})();

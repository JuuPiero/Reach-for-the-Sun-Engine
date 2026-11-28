// UI controls + layout (read-only on examples/Demo, nothing saved): create Slider / Toggle / Input / Dropdown / Scroll View from the
// Macro Shelf, a Layout Group stacks children, play mode: the DOM controls drive the components, the scroll view scrolls.
(async () => {
  const E = window.__rsEditor;
  const C = window.__rsCore;
  const out = [];
  const check = (name, ok, extra) => out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 6000) => {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (f()) return true;
      await wait(50);
    }
    return !!f();
  };
  const elOf = (go) => document.querySelector(`.rs-ui-el[data-rs-object="${go.id}"]`);
  E.select([]);
  // a panel with a vertical layout group holding the controls
  const panel = E.create('UIPanel');
  E.addToSelection('UILayoutGroup', (g) => {
    g.controlChildWidth = true;
    g.spacing = 10;
  });
  const kinds = ['UISlider', 'UIToggle', 'UIInputField', 'UIDropdown'];
  const objs = [];
  for (const k of kinds) {
    E.select([panel.id]);
    objs.push(E.create(k));
  }
  check('controls created under the selected panel', objs.every((g) => g.parent === E.scene.findById(panel.id)), objs.map((g) => g.parent?.name));
  await until(() => objs.every((g) => elOf(g)));
  const rects = objs.map((g) => elOf(g).getBoundingClientRect());
  const stacked = rects.every((r, i) => i === 0 || r.top >= rects[i - 1].bottom - 0.5);
  const sameLeft = rects.every((r) => Math.abs(r.left - rects[0].left) < 1);
  check('layout group stacks the children (same left, increasing top)', stacked && sameLeft, rects.map((r) => Math.round(r.top)));
  check('control child width stretches them', rects.every((r) => Math.abs(r.width - rects[0].width) < 1));
  check('DOM controls', !!elOf(objs[0]).querySelector('input[type=range]') && !!elOf(objs[1]).querySelector('.rs-ui-toggle') && !!elOf(objs[2]).querySelector('input.rs-ui-input') && !!elOf(objs[3]).querySelector('select'));
  // scroll view with 8 buttons in its Content (layout group, fit to content)
  E.select([]);
  const sv = E.create('UIScrollView');
  const content = E.scene.findById(sv.id).children[0];
  for (let i = 0; i < 8; i++) {
    E.select([content.id]);
    E.create('UIButton').name = `Item${i}`;
  }
  await wait(300);
  const sEl = elOf(E.scene.findById(sv.id));
  const cEl = elOf(E.scene.findById(content.id));
  check('scroll content grows with its children (fit content)', parseFloat(cEl.style.height) > parseFloat(sEl.style.height), [cEl.style.height, sEl.style.height]);

  // play mode: drive the controls through the DOM
  E.play();
  await until(() => E.mode === 'play');
  await wait(400);
  const g = (o) => E.scene.findById(o.id);
  const slider = elOf(g(objs[0])).querySelector('input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(slider, '0.8');
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  check('slider input sets value', Math.abs(g(objs[0]).getComponent('UISlider').value - 0.8) < 1e-6, g(objs[0]).getComponent('UISlider').value);
  elOf(g(objs[1])).querySelector('.rs-ui-toggle').click();
  check('toggle click', g(objs[1]).getComponent('UIToggle').isOn === true);
  const field = elOf(g(objs[2])).querySelector('input');
  field.focus();
  set.call(field, 'Player One');
  field.dispatchEvent(new Event('input', { bubbles: true }));
  let ended = '';
  g(objs[2]).getComponent('UIInputField').onEndEdit((v) => (ended = v));
  field.dispatchEvent(new Event('change', { bubbles: true }));
  check('input field text + end edit', g(objs[2]).getComponent('UIInputField').text === 'Player One' && ended === 'Player One');
  const sel = elOf(g(objs[3])).querySelector('select');
  sel.value = '2';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  check('dropdown change', g(objs[3]).getComponent('UIDropdown').value === 2 && g(objs[3]).getComponent('UIDropdown').selectedText === 'Option C');
  g(sv).getComponent('UIScrollView').scrollTo(1);
  await wait(300);
  check('scroll view scrolls (scrollTo)', elOf(g(sv)).scrollTop > 10, elOf(g(sv)).scrollTop);
  E.stop();
  await until(() => E.mode === 'edit');
  check('stop restores control values', g(objs[0]).getComponent('UISlider').value === 0.5 && g(objs[1]).getComponent('UIToggle').isOn === false);
  // undo everything created
  while (E.scene.findById(panel.id) || E.scene.findById(sv.id)) {
    if (!E.canUndo) break;
    E.undo();
  }
  check('undo removes the test objects', !E.scene.findById(panel.id) && !E.scene.findById(sv.id));
  return out;
})();

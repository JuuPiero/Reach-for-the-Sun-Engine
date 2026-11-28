// Profiler window + Console (read-only on examples/Demo): Ctrl+7 opens it and records, play mode shows script / physics / render
// samples, Deep adds component types, clicking the chart pauses on a frame, closing stops recording; Console collapse / search /
// stack expansion / object link.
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
  window.dispatchEvent(new KeyboardEvent('keydown', { key: '7', ctrlKey: true, bubbles: true }));
  check('Ctrl+7 opens the Profiler', await until(() => !!q('.rs-prof-window')));
  check('records while open', C.Profiler.enabled && (await until(() => C.Profiler.frames.length > 10)), C.Profiler.frames.length);
  check('edit mode frames have Render', C.Profiler.frames.at(-1).samples.some((s) => s.name === 'Render'));
  [...q('.rs-prof-window').querySelectorAll('label')].find((l) => l.textContent.includes('Deep')).querySelector('input').click();
  E.play();
  await until(() => E.mode === 'play');
  await wait(1500);
  const f = C.Profiler.frames.at(-1);
  const names = f.samples.map((s) => s.name);
  check('play frames: Update / LateUpdate / Physics / Render', ['Update', 'LateUpdate', 'Physics', 'Render'].every((n) => names.includes(n)), names);
  const upd = f.samples.find((s) => s.name === 'Update');
  check('deep: component types under Update', upd.children.some((s) => s.name === 'PlayerController' || s.name === 'Rotator'), upd.children.map((s) => s.name));
  check('counters', f.counters.Objects > 10 && f.counters.Meshes > 0, f.counters);
  await wait(300);
  check('sample tree rows', q('.rs-prof-tree').querySelectorAll('.rs-prof-row').length > 5);
  const cv = q('.rs-prof-chart');
  const r = cv.getBoundingClientRect();
  cv.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: r.right - 6, clientY: r.top + r.height / 2 }));
  await wait(300);
  check('clicking the chart pauses on that frame', !C.Profiler.enabled && /frame \d+/.test(q('.rs-prof-tree .rs-prof-row.head').textContent), q('.rs-prof-tree .rs-prof-row.head').textContent);
  E.stop();
  await until(() => E.mode === 'edit');
  q('.rs-prof-window .rs-frame-btn[title^="Fold"]').click();
  await wait(200);
  check('closing stops recording', !q('.rs-prof-window') && !C.Profiler.enabled);
  // Console
  E.clearLogs();
  for (let i = 0; i < 3; i++) C.Debug.log('same message');
  C.Debug.error('boom\n    at a (x.ts:1)\n    at b (y.ts:2)');
  window.dispatchEvent(new CustomEvent('rs:bottom-tab', { detail: 'console' }));
  await wait(300);
  const lines = () => [...document.querySelectorAll('.rs-console-lines .rs-log')];
  check('console shows the stack first line only', lines().some((l) => l.textContent.includes('boom') && !l.textContent.includes('y.ts')));
  [...document.querySelectorAll('.rs-console-filter')].find((l) => l.textContent.includes('Collapse')).querySelector('input').click();
  await wait(200);
  check('collapse merges identical messages with a count', lines().length === 2 && lines()[0].querySelector('.rs-log-count')?.textContent === '3', lines().map((l) => l.textContent));
  lines().find((l) => l.textContent.includes('boom')).querySelector('.rs-arrow').dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await wait(200);
  check('arrow expands the stack', lines().some((l) => l.textContent.includes('y.ts:2')));
  window.dispatchEvent(new CustomEvent('rs:bottom-tab', { detail: 'assets' }));
  return out;
})();

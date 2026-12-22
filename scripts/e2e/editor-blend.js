// Blend trees (milestone 23, scratch copy of examples/Demo — writes Robot.fsm.json): BT button + Add motion in the FSM editor,
// file saved; a Locomotion blend (Walk → Run by speed) in play drives the Babylon animation group weights of the player's model.
(async () => {
  const E = window.__rsEditor;
  const core = window.__rsCore ?? (await import('/@id/@rs/core'));
  const out = [];
  const check = (name, ok, extra) => out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try {
        if (await f()) return true;
      } catch {}
      await wait(100);
    }
    return false;
  };
  const P = 'Assets/Motions/Robot.fsm.json';
  const fileJson = async () => (await fetch('/project/' + P, { cache: 'no-cache' })).json();
  await E.selectAsset(P);
  await until(() => document.querySelectorAll('.rs-fsm-row').length > 4);
  const walkRow = [...document.querySelectorAll('.rs-fsm-row')].find((r) => r.querySelector('input.rs-text')?.value === 'Walk' || r.querySelector('input')?.value === 'Walk');
  const bt = walkRow && [...walkRow.querySelectorAll('button')].find((b) => b.textContent.trim() === 'BT');
  check('BT button on the Walk state', !!bt);
  bt?.click();
  check('blend editor shown', await until(() => document.querySelector('.rs-fsm-blend[data-state="Walk"]')));
  check('blend saved to the file', await until(async () => (await fileJson()).states.find((s) => s.name === 'Walk').blend?.param === 'speed'));
  document.querySelector('.rs-fsm-blend[data-state="Walk"] button[title="Add motion"]')?.click();
  check('Add motion saved', await until(async () => (await fileJson()).states.find((s) => s.name === 'Walk').blend?.motions.length === 2));
  // a real locomotion blend through the API (undoable asset step), then play
  const d = core.Assets.getFsm(P);
  await E.saveFsm(P, { ...d, states: d.states.map((s) => (s.name === 'Walk' ? { ...s, blend: { type: '1d', param: 'speed', motions: [{ clip: 'Walk', threshold: 1 }, { clip: 'Run', threshold: 7 }] } } : s)) });
  E.play();
  await wait(1200);
  const body = E.scene.find('Player/Body');
  const motion = body.getComponent(core.Motion);
  const ctl = E.scene.find('Player').components.find((c) => 'coins' in c);
  ctl.enabled = false; // the player script would overwrite 'speed'
  motion.setFloat('speed', 4);
  check('blend state entered with two clips', await until(() => motion.state === 'Walk' && motion.layers.length === 2 && motion.layers.every((l) => Math.abs(l.weight - 0.5) < 0.05)), motion.layers.map((l) => `${l.clip}:${l.weight.toFixed(2)}`));
  const groups = () => window.__rsView.backend.scene.animationGroups.filter((g) => g.weight > 0.01).map((g) => `${g.name}:${g.weight.toFixed(2)}`);
  check('renderer weights follow (Walk + Run groups)', await until(() => groups().some((g) => g.startsWith('Walk:0.5')) && groups().some((g) => g.startsWith('Run:0.5'))), groups());
  E.stop();
  await wait(400);
  check('undo the API edit restores the file', await (async () => {
    E.undo();
    return until(async () => !(await fileJson()).states.find((s) => s.name === 'Walk').blend?.motions.some((m) => m.clip === 'Run'));
  })());
  return out;
})();

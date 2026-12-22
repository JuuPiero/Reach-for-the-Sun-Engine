// Checks of editor-events.js after the real clicks; stops play mode.
(async () => {
  const E = window.__rsEditor;
  const core = window.__rsCore ?? (await import('/@id/@rs/core'));
  const log = window.__ptr ?? [];
  const out = [];
  const check = (name, ok, extra) => out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  check('UI element received enter / down / up / click', ['TopBar:enter:ui', 'TopBar:down', 'TopBar:up', 'TopBar:click:ui:none'].every((x) => log.includes(x)), log);
  check('3D object received a click through the physics ray', log.some((x) => /^(Ground|Player):click:3d:world$/.test(x)), log);
  check('UI took precedence (the click on the HUD did not reach the 3D objects first)', log.indexOf('TopBar:click:ui:none') < log.findIndex((x) => x.includes(':click:3d')));
  check('the HUD left the pointer: exit sent', log.includes('TopBar:exit'));
  E.stop();
  await new Promise((r) => setTimeout(r, 500));
  check('stop restores the scene (no probes)', E.mode === 'edit' && !E.scene.allGameObjects().some((g) => g.components.some((c) => c.constructor.name === 'PointerProbe')));
  void core;
  return out;
})();

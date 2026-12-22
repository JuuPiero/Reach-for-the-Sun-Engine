// EventSystem (milestone 22, read-only on examples/Demo): enters play and adds a pointer-handler probe to the HUD's TopBar (UI)
// and to Ground / Player (3D, through physics). Then `dragjs|scripts/e2e/events-ui-point.js` and `dragjs|scripts/e2e/events-3d-point.js`
// click for real, and `evalfile|scripts/e2e/editor-events2.js` checks what the probes received.
(async () => {
  const E = window.__rsEditor;
  const core = window.__rsCore ?? (await import('/@id/@rs/core'));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__ptr = [];
  class PointerProbe extends core.Behavior {
    onPointerEnter(e) { window.__ptr.push(`${this.GameObject.Name}:enter:${e.IsUI ? 'ui' : '3d'}`); }
    onPointerExit() { window.__ptr.push(`${this.GameObject.Name}:exit`); }
    onPointerDown(e) { window.__ptr.push(`${this.GameObject.Name}:down`); }
    onPointerUp() { window.__ptr.push(`${this.GameObject.Name}:up`); }
    onPointerClick(e) { window.__ptr.push(`${this.GameObject.Name}:click:${e.IsUI ? 'ui' : '3d'}:${e.WorldPosition ? 'world' : 'none'}`); }
  }
  E.play();
  await wait(1500);
  for (const n of ['HUD/TopBar', 'Ground', 'Player']) E.scene.find(n)?.createComponent(PointerProbe);
  await wait(500);
  return { mode: E.mode, probes: E.scene.findComponents(PointerProbe).length };
})();

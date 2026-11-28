// The canvas point of the middle handle of the spline being edited (for driver dragjs = a real click there).
(() => {
  const V = window.__rsView;
  const E = window.__rsEditor;
  const bs = V.backend.scene;
  const eng = V.backend.engine;
  const h = bs.meshes.find((m) => m.name === '__splineHandle' && m.metadata?.splinePoint === 1 && m.isEnabled());
  const M = h.getWorldMatrix().constructor;
  const p = h.position.constructor.Project(h.position, M.Identity(), bs.getTransformMatrix(), V.cam.viewport.toGlobal(eng.getRenderWidth(), eng.getRenderHeight()));
  const r = E.gameElement.getBoundingClientRect();
  const s = E.gameElement.clientWidth / eng.getRenderWidth();
  const x = Math.round(r.left + p.x * s);
  const y = Math.round(r.top + p.y * s);
  return [x, y, x, y];
})();

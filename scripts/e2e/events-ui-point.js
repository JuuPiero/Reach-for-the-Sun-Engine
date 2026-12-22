// Centre of the HUD TopBar element (a real click there for EventSystem checks).
(() => {
  const go = window.__rsEditor.scene.find('HUD/TopBar');
  const r = document.querySelector(`.rs-ui-el[data-rs-object="${go.id}"]`).getBoundingClientRect();
  const x = Math.round(r.left + r.width / 2);
  const y = Math.round(r.top + r.height / 2);
  return [x, y, x, y];
})();

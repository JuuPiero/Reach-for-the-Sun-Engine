// A point in the lower middle of the Runtime view (the ground in front of the camera / the player).
(() => {
  const r = document.querySelector('.rs-view-canvas').getBoundingClientRect();
  const x = Math.round(r.left + r.width / 2);
  const y = Math.round(r.top + r.height * 0.7);
  return [x, y, x, y];
})();

// Spline point editing in the Runtime view (read-only on examples/Demo). Run as three driver steps:
//   evalfile|scripts/e2e/editor-spline-edit.js;dragjs|scripts/e2e/spline-handle-point.js;evalfile|scripts/e2e/editor-spline-edit2.js
// (a real mouse click on the handle: synthetic pointer events don't reach the view's picking reliably).
(async () => {
  const E = window.__rsEditor;
  const SE = window.__rsSplineEdit;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const g = E.create('Empty');
  g.name = 'EditSpline';
  E.addToSelection('Spline');
  for (let i = 0; i < 60 && SE.handles() !== 3; i++) await wait(50);
  window.__splineTest = { id: g.id, out: [`${SE.handles() === 3 ? 'PASS' : 'FAIL'} three handles for three points (${SE.handles()})`] };
  return window.__splineTest.out;
})();

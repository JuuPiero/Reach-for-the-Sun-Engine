// Editor scripting (milestone 25, scratch copy — writes Assets/Editor/LevelTools.ts): a script with @menuItem static methods
// gets a Tools menu in the menu bar (live), the item runs on the open scene through EditorContext as one undo step.
(async () => {
  const E = window.__rsEditor;
  const out = [];
  const check = (name, ok, extra) => out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try {
        if (await f()) return true;
      } catch {}
      await wait(150);
    }
    return false;
  };
  const src = `import { EditorContext, Vector3, menuItem } from '@rs/core';

export class LevelTools {
  @menuItem('Tools/Level/Spawn Ring')
  static spawnRing(): void {
    const s = EditorContext.Scene!;
    for (let i = 0; i < 6; i++) {
      const g = s.createGameObject('RingMarker');
      const a = (i / 6) * Math.PI * 2;
      g.Transform.LocalPosition = new Vector3(Math.cos(a) * 3, 0.5, Math.sin(a) * 3);
    }
  }
  @menuItem('Tools/Rename Selection', { validate: 'hasSelection' })
  static rename(): void {
    for (const g of EditorContext.Selection) g.Name = g.Name + '_Tool';
  }
  static hasSelection(): boolean {
    return EditorContext.Selection.length > 0;
  }
}
`;
  await fetch('/__rs/api/file?path=' + encodeURIComponent('Assets/Editor/LevelTools.ts'), { method: 'PUT', body: src });
  const top = () => [...document.querySelectorAll('.rs-menubar-item')].find((m) => m.textContent.trim() === 'Tools');
  check('Tools menu appears after the script compiles', await until(() => top()));
  const before = E.scene.allGameObjects().length;
  top().dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await wait(200);
  const item = (label) => [...document.querySelectorAll('.rs-menu-item')].find((m) => m.querySelector('.rs-menu-label')?.textContent === label);
  check('Rename Selection is disabled without a selection', item('Rename Selection')?.classList.contains('disabled'));
  item('Level').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); // React's onMouseEnter comes from mouseover
  await wait(200);
  item('Spawn Ring')?.click();
  check('menu item ran on the scene', await until(() => E.scene.findGameObjects('RingMarker').length === 6), E.scene.allGameObjects().length - before);
  E.undo();
  check('one undo step removes them', await until(() => E.scene.findGameObjects('RingMarker').length === 0));
  return out;
})();

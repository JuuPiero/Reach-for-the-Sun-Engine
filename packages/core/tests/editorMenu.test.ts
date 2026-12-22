import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorContext, EditorMenu, menuItem, Scene, syncScripts } from '@rs/core';

test('@menuItem: items of exported script classes only, sorted, validate, live reload replaces the owner', () => {
  const log: string[] = [];
  class Tools {
    @menuItem('Tools/Level/Spawn Ring', { priority: 5 })
    static spawn(): void {
      EditorContext.Scene?.createGameObject('Ring');
      log.push('spawn');
    }
    @menuItem('Tools/Clear', { validate: 'canClear' })
    static clear(): void {
      log.push('clear');
    }
    static canClear(): boolean {
      return log.length > 0;
    }
  }
  class Hidden {
    @menuItem('Tools/Hidden')
    static x(): void {}
  }
  void Hidden;
  syncScripts({ 'Assets/Editor/Tools.ts': { Tools } });
  assert.deepEqual(EditorMenu.Items.map((i) => i.path), ['Tools/Clear', 'Tools/Level/Spawn Ring']);
  const [clear, spawn] = EditorMenu.Items;
  assert.equal(EditorMenu.enabled(clear), false);
  const s = new Scene();
  EditorContext.Scene = s;
  EditorMenu.run(spawn);
  assert.ok(s.findGameObject('Ring'));
  assert.equal(EditorMenu.enabled(clear), true);
  // live reload: a new class with the same item replaces the old one
  class Tools2 {
    @menuItem('Tools/Clear')
    static clear2(): void {
      log.push('clear2');
    }
  }
  syncScripts({ 'Assets/Editor/Tools.ts': { Tools: Tools2 } });
  assert.deepEqual(EditorMenu.Items.map((i) => i.method), ['clear2']);
  EditorMenu.run(EditorMenu.Items[0]);
  assert.deepEqual(log, ['spawn', 'clear2']);
  syncScripts({});
  assert.equal(EditorMenu.Items.length, 0);
});

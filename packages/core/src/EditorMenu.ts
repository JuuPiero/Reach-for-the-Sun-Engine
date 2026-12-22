/**
 * Editor scripting: menu items from project scripts (≈ Unity's [MenuItem]). A static method of an exported class decorated with
 * `@menuItem('Tools/Align Selection')` becomes a menu-bar entry in the editor (the first path part is the top menu; a new one is
 * added next to Develop). It runs in edit mode as one undo step; `EditorContext` gives it the open scene and the selection.
 * Classes are tracked by their export (live reload replaces them); nothing here runs in games (the build never calls it).
 */
import type { GameObject } from './GameObject';
import type { Scene } from './Scene';

export interface MenuItemInfo {
  /** `Tools/Sub/Name` */
  path: string;
  owner: Function;
  method: string;
  /** Lower first inside a menu (default 0). */
  priority: number;
  /** Static method name returning false to grey the item out. */
  validate?: string;
  shortcut?: string;
}

const items: MenuItemInfo[] = [];
let current = new WeakSet<Function>();

/** `@menuItem('Tools/Do Thing', { priority, validate: 'canDoThing' })` on a static method. */
export function menuItem(path: string, opts: { priority?: number; validate?: string; shortcut?: string } = {}) {
  return (owner: Function, method: string): void => {
    const i = items.findIndex((x) => x.path === path);
    const info: MenuItemInfo = { path, owner, method, priority: opts.priority ?? 0, validate: opts.validate, shortcut: opts.shortcut };
    if (i >= 0) items[i] = info;
    else items.push(info);
  };
}

/** What a menu item may touch (filled by the editor before each call). */
export const EditorContext = {
  Scene: null as Scene | null,
  /** Selected GameObjects (in selection order). */
  Selection: [] as GameObject[],
  /** Project path of the selected asset, if any. */
  SelectedAsset: null as string | null,
};

export const EditorMenu = {
  /** Menu items of the currently loaded script classes, sorted by menu then priority. */
  get Items(): MenuItemInfo[] {
    return items.filter((x) => current.has(x.owner)).sort((a, b) => a.priority - b.priority || a.path.localeCompare(b.path));
  },
  /** Runs an item's method (errors are thrown to the caller). */
  run(item: MenuItemInfo): unknown {
    return (item.owner as unknown as Record<string, () => unknown>)[item.method]();
  },
  enabled(item: MenuItemInfo): boolean {
    if (!item.validate) return true;
    const f = (item.owner as unknown as Record<string, unknown>)[item.validate];
    return typeof f === 'function' ? !!f.call(item.owner) : true;
  },
  /** @internal scripts.ts: the exported classes of every script module (owners of valid items). */
  _setExports(classes: Iterable<Function>): void {
    current = new WeakSet(classes);
  },
};

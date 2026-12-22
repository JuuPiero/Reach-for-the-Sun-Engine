import { ASSET_EXT, Assets } from './assets';
import { isUserDataPath } from './reflection';
import type { Prefab } from './Prefab';
import type { UserData } from './UserData';

/**
 * Loading by name (≈ Unity's Resources): every file under `Assets/Resources/` always ships with the game (the build plan
 * includes the folder) and its paths are known at run time, so scripts can load assets they never reference by path:
 * `await Resources.load('Enemies/Bat')` → `Assets/Resources/Enemies/Bat.pfb.json` (a Prefab). The extension may be left out.
 * Results by kind: prefab → Prefab, UserData (`.user.json`, `.mat.json`…) → the shared instance, `.json` → parsed JSON,
 * `.txt` / `.csv` / `.md` / `.xml` → string, anything else (images, sounds, models) → its project path (what fields hold).
 */
export const RESOURCES_DIR = 'Assets/Resources/';
let paths: string[] = [];

/** Kind of value an asset path loads as (Assets.load / Resources.load). */
export type LoadedAsset = Prefab | UserData | string | unknown;

export const Resources = {
  /** Every file under Assets/Resources (project paths). */
  get Paths(): readonly string[] {
    return paths;
  },
  /** @internal hosts: the player from `project.resources`, the editor from its file list. */
  _setPaths(list: readonly string[]): void {
    paths = list.filter((p) => p.startsWith(RESOURCES_DIR) && !p.endsWith('.ts')).sort();
  },
  /** Project path of a resource name (`Enemies/Bat` or `Enemies/Bat.pfb.json`), or null. */
  pathOf(name: string): string | null {
    const full = RESOURCES_DIR + name.replace(/^\/+/, '');
    if (paths.includes(full)) return full;
    return paths.find((p) => stripExt(p) === full) ?? null;
  },
  /** Loads a resource by name (see above); null when there is none. */
  async load<T = LoadedAsset>(name: string): Promise<T | null> {
    const p = Resources.pathOf(name);
    return p ? ((await Assets.load(p)) as T) : null;
  },
  /** Loads every resource below a folder (`Enemies` → all of Assets/Resources/Enemies/**). */
  async loadAll<T = LoadedAsset>(folder = ''): Promise<T[]> {
    const pre = RESOURCES_DIR + (folder ? folder.replace(/^\/+|\/+$/g, '') + '/' : '');
    const out = await Promise.all(paths.filter((p) => p.startsWith(pre)).map((p) => Assets.load(p)));
    return out.filter((x) => x != null) as T[];
  },
};

function stripExt(p: string): string {
  for (const e of [ASSET_EXT.scene, ASSET_EXT.prefab, ASSET_EXT.userdata, ASSET_EXT.fsm, ASSET_EXT.anim, ASSET_EXT.material])
    if (p.endsWith(e)) return p.slice(0, -e.length);
  if (isUserDataPath(p)) return p.replace(/(\.[a-z0-9]+)?\.json$/i, '');
  const dot = p.lastIndexOf('.');
  return dot > p.lastIndexOf('/') ? p.slice(0, dot) : p;
}


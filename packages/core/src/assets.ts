import { Debug } from './Debug';
import { isUserDataPath } from './reflection';
import { Prefab } from './Prefab';
import type { PrefabJson, UserDataJson } from './serialization';
import type { UserData } from './UserData';
import { normalizeFsm, type MotionFsmData } from './MotionFsm';
import { normalizeClip, type AnimClipData } from './AnimClip';
import { parseShader, type ShaderDefinition } from './Shader';

/**
 * Project files by path (`Assets/...`, the RE way: references are paths). `baseUrl` is where they are served
 * (editor: `/project/`, builds: `./`). JSON assets are cached; UserData / prefabs are loaded once and shared.
 * Scenes preload every `.user.json` / `.pfb.json` they mention before being built (`preloadReferences`).
 */
const json = new Map<string, Promise<unknown>>();
const userData = new Map<string, UserData>();
const prefabs = new Map<string, Prefab>();
const fsms = new Map<string, MotionFsmData>();
const clips = new Map<string, AnimClipData>();
const texts = new Map<string, Promise<string>>();
const shaders = new Map<string, ShaderDefinition>();
/** Text-asset extensions (Assets.load returns their text). */
export const TEXT_EXT = /\.(txt|csv|tsv|md|xml|yaml|yml)$/i;
let readUserData: ((j: UserDataJson, path: string) => UserData | null) | null = null;

export const ASSET_EXT = {
  scene: '.scn.json',
  prefab: '.pfb.json',
  userdata: '.user.json',
  fsm: '.fsm.json',
  anim: '.anim.json',
  material: '.mat.json',
  shader: '.shader',
} as const;

export const Assets = {
  baseUrl: '',
  /** Optional path → URL resolver tried first (single-file playable builds: blob URLs of embedded files). */
  resolver: null as ((path: string) => string | null) | null,
  url(path: string): string {
    const r = Assets.resolver?.(path);
    if (r) return r;
    return Assets.baseUrl + path.split('/').map(encodeURIComponent).join('/');
  },

  async loadJson<T = unknown>(path: string): Promise<T> {
    let p = json.get(path);
    if (!p) {
      p = fetch(Assets.url(path), { cache: 'no-cache' }).then((r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.json();
      });
      json.set(path, p);
      p.catch(() => json.delete(path));
    }
    return p as Promise<T>;
  },

  /** Text file (TextAsset: `.txt`, `.csv`, `.json` as text…), cached. */
  async loadText(path: string): Promise<string> {
    let p = texts.get(path);
    if (!p) {
      p = fetch(Assets.url(path), { cache: 'no-cache' }).then((r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.text();
      });
      texts.set(path, p);
      p.catch(() => texts.delete(path));
    }
    return p;
  },
  /** Binary file (`.bytes`, `.bin`…) as an ArrayBuffer (not cached: callers keep it). */
  async loadBytes(path: string): Promise<ArrayBuffer> {
    const r = await fetch(Assets.url(path), { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
    return r.arrayBuffer();
  },
  /**
   * Loads any asset by its kind: prefab → Prefab, UserData → shared instance, Motion FSM / clip → data, other `.json` → parsed,
   * text files → string, anything else (images, sounds, models, scenes) → the path itself (what fields hold). Null on errors.
   */
  async load(path: string): Promise<unknown> {
    try {
      if (path.endsWith(ASSET_EXT.prefab)) return await Assets.loadPrefab(path);
      if (isUserDataPath(path)) return await Assets.loadUserData(path);
      if (path.endsWith(ASSET_EXT.fsm)) return await Assets.loadFsm(path);
      if (path.endsWith(ASSET_EXT.anim)) return await Assets.loadClip(path);
      if (path.endsWith(ASSET_EXT.scene)) return path;
      if (path.endsWith(ASSET_EXT.shader)) return await Assets.loadShader(path);
      if (path.endsWith('.json')) return await Assets.loadJson(path);
      if (TEXT_EXT.test(path)) return await Assets.loadText(path);
      if (/\.(bytes|bin)$/i.test(path)) return await Assets.loadBytes(path);
      return path;
    } catch (e) {
      Debug.error(`Assets.load ${path}: ${(e as Error).message}`);
      return null;
    }
  },

  /** Loads a UserData file (shared instance). */
  async loadUserData(path: string): Promise<UserData | null> {
    const have = userData.get(path);
    if (have) return have;
    try {
      const j = await Assets.loadJson<UserDataJson>(path);
      const u = readUserData?.(j, path) ?? null;
      if (u) userData.set(path, u);
      else Debug.warn(`UserData ${path}: unknown type '${j.type}'`);
      return u;
    } catch (e) {
      Debug.error(`UserData ${path}: ${(e as Error).message}`);
      return null;
    }
  },
  getUserData(path: string): UserData | null {
    return userData.get(path) ?? null;
  },
  /** Replaces the shared instance (editor edits / reloads). */
  setUserData(path: string, u: UserData | null): void {
    if (u) userData.set(path, u);
    else userData.delete(path);
  },

  async loadPrefab(path: string): Promise<Prefab | null> {
    const have = prefabs.get(path);
    if (have?.loaded) return have;
    try {
      const j = await Assets.loadJson<PrefabJson>(path);
      const p = have ?? new Prefab(path, null);
      p.data = j;
      prefabs.set(path, p);
      await Assets.preloadReferences(j);
      return p;
    } catch (e) {
      Debug.error(`Prefab ${path}: ${(e as Error).message}`);
      return null;
    }
  },
  getPrefab(path: string): Prefab | null {
    return prefabs.get(path) ?? null;
  },
  /** Reads a prefab file again and swaps its data in one step (instances never see it unloaded). */
  async reloadPrefab(path: string): Promise<Prefab | null> {
    json.delete(path);
    texts.delete(path);
    shaders.delete(path);
    try {
      const j = await Assets.loadJson<PrefabJson>(path);
      await Assets.preloadReferences(j);
      const p = Assets.prefabRef(path);
      p.data = j;
      return p;
    } catch (e) {
      Debug.error(`Prefab ${path}: ${(e as Error).message}`);
      return null;
    }
  },
  /** The shared Prefab object of a path (not loaded yet = `loaded` false; filled by loadPrefab). */
  prefabRef(path: string): Prefab {
    let p = prefabs.get(path);
    if (!p) prefabs.set(path, (p = new Prefab(path, null)));
    return p;
  },

  /** Loads a MotionFsm file (shared, normalized). */
  async loadFsm(path: string): Promise<MotionFsmData | null> {
    const have = fsms.get(path);
    if (have) return have;
    try {
      const d = normalizeFsm(await Assets.loadJson<MotionFsmData>(path));
      fsms.set(path, d);
      return d;
    } catch (e) {
      Debug.error(`MotionFsm ${path}: ${(e as Error).message}`);
      return null;
    }
  },
  getFsm(path: string): MotionFsmData | null {
    return fsms.get(path) ?? null;
  },
  /** Replaces the shared FSM data (editor edits). */
  setFsm(path: string, d: MotionFsmData): void {
    fsms.set(path, d);
  },

  /** Loads an animation clip (shared, normalized). */
  async loadClip(path: string): Promise<AnimClipData | null> {
    const have = clips.get(path);
    if (have) return have;
    try {
      const d = normalizeClip(await Assets.loadJson<AnimClipData>(path));
      clips.set(path, d);
      return d;
    } catch (e) {
      Debug.error(`AnimClip ${path}: ${(e as Error).message}`);
      return null;
    }
  },
  getClip(path: string): AnimClipData | null {
    return clips.get(path) ?? null;
  },
  /** Replaces the shared data of a clip (the editor after an edit). */
  setClip(path: string, d: AnimClipData): void {
    clips.set(path, d);
  },

  /** Loads and parses a custom shader (`.shader`), shared; problems are logged once. */
  async loadShader(path: string): Promise<ShaderDefinition | null> {
    const have = shaders.get(path);
    if (have) return have;
    try {
      const d = parseShader(await Assets.loadText(path));
      for (const e of d.errors) Debug.warn(`Shader ${path}: ${e}`);
      shaders.set(path, d);
      return d;
    } catch (e) {
      Debug.error(`Shader ${path}: ${(e as Error).message}`);
      return null;
    }
  },
  getShader(path: string): ShaderDefinition | null {
    return shaders.get(path) ?? null;
  },

  /** Loads every UserData / prefab / MotionFsm a JSON document mentions (recursively for prefabs). */
  async preloadReferences(doc: unknown): Promise<void> {
    const refs = new Set<string>();
    const walk = (v: unknown) => {
      if (typeof v === 'string') {
        if (isUserDataPath(v) || v.endsWith(ASSET_EXT.prefab) || v.endsWith(ASSET_EXT.fsm) || v.endsWith(ASSET_EXT.anim)) refs.add(v);
      } else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(doc);
    await Promise.all([...refs].map((r) => (isUserDataPath(r) ? Assets.loadUserData(r) : r.endsWith(ASSET_EXT.fsm) ? Assets.loadFsm(r) : r.endsWith(ASSET_EXT.anim) ? Assets.loadClip(r) : Assets.loadPrefab(r))));
  },

  /** Forgets cached files (the editor after a file changed on disk). */
  invalidate(path?: string): void {
    if (!path) {
      json.clear();
      texts.clear();
      shaders.clear();
      fsms.clear();
      clips.clear();
      userData.clear();
      for (const p of prefabs.values()) p.data = null;
      return;
    }
    json.delete(path);
    texts.delete(path);
    shaders.delete(path);
    fsms.delete(path);
    clips.delete(path);
    userData.delete(path);
    const p = prefabs.get(path);
    if (p) p.data = null;
  },

  /** @internal installed by index.ts. */
  _setUserDataReader(f: (j: UserDataJson, path: string) => UserData | null): void {
    readUserData = f;
  },
};

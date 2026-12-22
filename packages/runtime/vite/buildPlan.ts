import fs from 'node:fs';
import path from 'node:path';
import { listAssetFiles, listScripts, readProject } from './project';

/**
 * Build stripping: a game ships only what its scenes need.
 *
 * Starting from the Build Settings scenes (`rs.project.json` → `build.scenes`, default the start scene) plus `build.include`,
 * the plan follows references until nothing new turns up:
 *   scene / prefab / UserData / material / FSM JSON → project paths (`Assets/...`) → more files (glTF buffers / images)
 *   and component / UserData type names → the project scripts defining them → paths, other scripts' class names and engine
 *   features named in those scripts → ...
 * From the shipped content it derives the optional engine modules (render modules of packages/render-babylon/src/modules.ts,
 * the UI overlay, Rapier physics); `virtual:rs/modules` imports only those, so unused Babylon / Rapier code is not bundled.
 * Every decision keeps a reason for the build report.
 */

/** Optional engine modules: render modules (render-babylon), the runtime UI overlay, physics. */
export const MODULE_FILES: Record<string, string> = {
  'shapes/box': 'render-babylon/src/shapes/box.ts',
  'shapes/sphere': 'render-babylon/src/shapes/sphere.ts',
  'shapes/cylinder': 'render-babylon/src/shapes/cylinder.ts',
  'shapes/capsule': 'render-babylon/src/shapes/capsule.ts',
  'shapes/plane': 'render-babylon/src/shapes/plane.ts',
  'shapes/ground': 'render-babylon/src/shapes/ground.ts',
  'shapes/torus': 'render-babylon/src/shapes/torus.ts',
  'lights/directional': 'render-babylon/src/lights/directional.ts',
  'lights/point': 'render-babylon/src/lights/point.ts',
  'lights/spot': 'render-babylon/src/lights/spot.ts',
  'lights/ambient': 'render-babylon/src/lights/ambient.ts',
  models: 'render-babylon/src/models.ts',
  particles: 'render-babylon/src/particles.ts',
  environment: 'render-babylon/src/environment.ts',
  post: 'render-babylon/src/post.ts',
  shadows: 'render-babylon/src/shadows.ts',
  debugLines: 'render-babylon/src/debugLines.ts',
  lines: 'render-babylon/src/lines.ts',
  sprites: 'render-babylon/src/sprites.ts',
  graphics: 'render-babylon/src/graphics.ts',
  shaders: 'render-babylon/src/shaders.ts',
  ui: 'runtime/src/ui.ts',
  navigation: 'navigation/src/index.ts',
  gameplay: 'gameplay/src/index.ts',
};
/** Pseudo-module: Rapier (`virtual:rs/physics`). */
export const PHYSICS_MODULE = 'physics';

export interface BuildSettings {
  /** Scenes of the game (the first one starts unless `startScene` is one of them). Default: [startScene]. */
  scenes?: string[];
  /** Extra files / folders (prefix) / `*` patterns always shipped (assets loaded by computed paths). */
  include?: string[];
  /** false = ship every asset and script (modules are still chosen from the whole project). Default true. */
  stripUnused?: boolean;
}

export interface BuildPlan {
  scenes: string[];
  /** Project-relative files copied into the build (not scripts). */
  files: string[];
  /** Project scripts registered by the game (their imports are bundled by Rollup anyway). */
  scripts: string[];
  /** Optional modules (keys of MODULE_FILES + 'physics'), each with the first reason found. */
  modules: Map<string, string>;
  componentTypes: string[];
  excluded: { files: string[]; scripts: string[]; modules: string[] };
  /** Why each shipped file is in (the first referrer). */
  reasons: Map<string, string>;
  warnings: string[];
  stripUnused: boolean;
}

const SHAPES = ['Box', 'Sphere', 'Cylinder', 'Capsule', 'Plane', 'Ground', 'Torus'];
const GAMEPLAY_TYPES = new Set(['Spline', 'SplineFollower', 'VirtualCamera', 'CameraBrain']);
const UI_TYPES = new Set(['UIText', 'UIImage', 'UIPanel', 'UIButton', 'UISlider', 'UIToggle', 'UIInputField', 'UIDropdown', 'UIScrollView', 'UILayoutGroup']);
const LIGHT_MODULES: Record<string, string> = { DirectionalLight: 'lights/directional', PointLight: 'lights/point', SpotLight: 'lights/spot', AmbientLight: 'lights/ambient' };
const PHYSICS_TYPES = new Set(['Collider', 'RigidBody', 'CharacterController', 'Joint']);
/** Engine features named in shipped scripts (word-based, like PiaEngine's stripping). */
const SCRIPT_FEATURES: [RegExp, string][] = [
  [/\b(RigidBody|Collider|CharacterController|Physics|Joint)\b/, PHYSICS_MODULE],
  [/\b(LineRenderer|TrailRenderer)\b/, 'lines'],
  [/\bSpriteRenderer\b/, 'sprites'],
  [/\b(Texture2D|RenderTexture|targetTexture)\b/, 'graphics'],
  [/\bShader\.setGlobal\w*|\.shader\b/, 'shaders'],
  [/@rs\/navigation|\bNavMesh(Surface|Agent|Obstacle|Modifier)?\b/, 'navigation'],
  [/@rs\/gameplay|\b(Spline|SplineFollower|VirtualCamera|CameraBrain)\b/, 'gameplay'],
  [/\bParticleSystem\b/, 'particles'],
  [/\bEnvironment\b/, 'environment'],
  [/\b(bloom|fxaa)\b/, 'post'],
  [/\bshadows\b/, 'shadows'],
  [/\bDebug\.draw\w*/, 'debugLines'],
  [/\bUI(Text|Image|Panel|Button|Slider|Toggle|InputField|Dropdown|ScrollView|LayoutGroup)\b/, 'ui'],
  [/\.(glb|gltf)\b|['"]Model['"]/, 'models'],
  [/\bDirectionalLight\b/, 'lights/directional'],
  [/\bPointLight\b/, 'lights/point'],
  [/\bSpotLight\b/, 'lights/spot'],
  [/\bAmbientLight\b/, 'lights/ambient'],
];

const readText = (abs: string) => fs.readFileSync(abs, 'utf8').replace(/^﻿/, '');
const JSON_RE = /\.json$/i;

/** Makes the plan of a game build (Node, from the project files). `scenes` overrides Build Settings (CLI --scenes). */
export function makeBuildPlan(root: string, opts: { scenes?: string[] } = {}): BuildPlan {
  const project = readProject(root) as ReturnType<typeof readProject> & { build?: BuildSettings };
  const build: BuildSettings = project.build ?? {};
  const stripUnused = build.stripUnused !== false;
  const all = listAssetFiles(root);
  const allSet = new Set(all);
  const scriptFiles = listScripts(root);
  const warnings: string[] = [];
  // exported classes of each script
  const exportsOf = new Map<string, string[]>();
  const scriptOfClass = new Map<string, string>();
  const sources = new Map<string, string>();
  for (const s of scriptFiles) {
    const src = readText(path.join(root, s));
    sources.set(s, src);
    const names = [...src.matchAll(/export\s+(?:default\s+)?(?:abstract\s+)?class\s+(\w+)/g)].map((m) => m[1]);
    exportsOf.set(s, names);
    for (const n of names) scriptOfClass.set(n, s);
  }

  const scenes = (opts.scenes?.length ? opts.scenes : build.scenes?.length ? build.scenes : [project.startScene]).map((s) => s.replace(/\\/g, '/'));
  const reasons = new Map<string, string>();
  const modules = new Map<string, string>();
  const types = new Set<string>();
  const scripts = new Set<string>();
  const queue: string[] = [];
  const need = (mod: string, why: string) => {
    if (!modules.has(mod)) modules.set(mod, why);
  };
  const ship = (p: string, why: string) => {
    if (reasons.has(p)) return;
    if (!allSet.has(p)) {
      if (!p.endsWith('/')) warnings.push(`${why} references ${p}, which does not exist`);
      return;
    }
    reasons.set(p, why);
    queue.push(p);
  };
  const useScript = (s: string, why: string) => {
    if (scripts.has(s)) return;
    scripts.add(s);
    reasons.set(s, why);
    queue.push(s);
  };
  const useType = (name: string, where: string) => {
    if (types.has(name)) return;
    types.add(name);
    const s = scriptOfClass.get(name);
    if (s) useScript(s, `${name} used by ${where}`);
  };
  /** Path-like strings: exact files, folder prefixes ("Assets/Levels/") and template prefixes. */
  const shipPattern = (p: string, why: string) => {
    if (allSet.has(p)) return ship(p, why);
    const prefix = p.replace(/\*.*$/, '');
    let any = false;
    for (const f of all) if (f.startsWith(prefix) && !f.endsWith('.ts')) (ship(f, why), (any = true));
    if (!any && !p.includes('*')) warnings.push(`${why} references ${p}, which does not exist`);
  };

  for (const s of scenes) ship(s, 'Build Settings scene');
  for (const inc of build.include ?? []) shipPattern(inc.replace(/\\/g, '/'), 'build.include');
  // Assets/Resources/ always ships (Resources.load by name: nothing references those files by path)
  for (const f of all) if (f.startsWith('Assets/Resources/') && !f.endsWith('.ts')) ship(f, 'Resources folder');
  if (!stripUnused) for (const f of all) (f.endsWith('.ts') ? useScript(f, 'stripUnused: false') : ship(f, 'stripUnused: false'));

  // component data → modules (fields missing from the file = class defaults)
  const component = (type: string, fields: Record<string, unknown>, where: string) => {
    useType(type, where);
    const at = `${type} in ${where}`;
    if (PHYSICS_TYPES.has(type)) need(PHYSICS_MODULE, at);
    if (UI_TYPES.has(type)) need('ui', at);
    if (LIGHT_MODULES[type]) need(LIGHT_MODULES[type], at);
    if (type === 'ParticleSystem') need('particles', at);
    if (type === 'LineRenderer' || type === 'TrailRenderer') need('lines', at);
    if (type === 'SpriteRenderer') need('sprites', at);
    if (type.startsWith('NavMesh')) need('navigation', at);
    if (GAMEPLAY_TYPES.has(type)) need('gameplay', at);
    if (type === 'Environment') {
      need('environment', at);
      if (fields.bloom === true || fields.fxaa === true) need('post', `${at} (bloom / FXAA)`);
    }
    if (type === 'DirectionalLight' && (fields.shadows ?? true) === true) need('shadows', `${at} (shadows)`);
    if (type === 'SpotLight' && fields.shadows === true) need('shadows', `${at} (shadows)`);
    if (type === 'Mesh') {
      const shape = typeof fields.shape === 'string' ? fields.shape : 'Box';
      if (shape === 'Model') need('models', at);
      else if (SHAPES.includes(shape)) need(`shapes/${shape.toLowerCase()}`, at);
    }
  };
  const walkJson = (v: unknown, where: string): void => {
    if (typeof v === 'string') {
      if (v.startsWith('Assets/')) ship(v, where);
      return;
    }
    if (Array.isArray(v)) {
      for (const x of v) walkJson(x, where);
      return;
    }
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (typeof o.type === 'string' && (o.fields === undefined || (typeof o.fields === 'object' && o.fields !== null))) component(o.type, (o.fields as Record<string, unknown>) ?? {}, where);
    for (const k in o) {
      // prefab overrides key changed component fields by "Type#rank"
      const ov = /^([A-Za-z_]\w*)#\d+$/.exec(k);
      if (ov && o[k] && typeof o[k] === 'object') component(ov[1], o[k] as Record<string, unknown>, where);
      walkJson(o[k], where);
    }
  };

  while (queue.length) {
    const p = queue.shift()!;
    const abs = path.join(root, p);
    if (p.endsWith('.ts')) {
      const src = sources.get(p) ?? readText(abs);
      // paths: literals, and template / concatenation prefixes ("Assets/Levels/" + n)
      for (const m of src.matchAll(/(['"`])(Assets\/[^'"`$]*)(\$\{)?/g)) {
        const lit = m[2];
        if (m[3] || lit.endsWith('/')) shipPattern(lit + '*', p);
        else shipPattern(lit, p);
      }
      for (const [re, mod] of SCRIPT_FEATURES) if (re.test(src)) need(mod, `${p} names ${re.exec(src)![0]}`);
      for (const m of src.matchAll(/(['"])(Box|Sphere|Cylinder|Capsule|Plane|Ground|Torus)\1/g)) need(`shapes/${m[2].toLowerCase()}`, `${p} names '${m[2]}'`);
      // other scripts' classes named here (getComponent('X'), addComponent(X) through an import...)
      for (const [name, s] of scriptOfClass) if (s !== p && new RegExp(`\\b${name}\\b`).test(src)) useScript(s, `${p} names ${name}`);
      continue;
    }
    if (p.endsWith('.rt.json')) need('graphics', `render texture ${p}`);
    if (p.endsWith('.shader')) {
      need('shaders', `shader ${p}`);
      // default textures of its properties
      for (const m of fs.readFileSync(path.join(root, p), 'utf8').matchAll(/Assets\/[^\s"',]+/g)) shipPattern(m[0], p);
    }
    if (JSON_RE.test(p)) {
      let j: unknown;
      try {
        j = JSON.parse(readText(abs));
      } catch (e) {
        warnings.push(`${p}: ${(e as Error).message}`);
        continue;
      }
      walkJson(j, p);
      // UserData / material files: { format, type, fields }: the type is a UserData class
      if (j && typeof j === 'object' && typeof (j as { type?: unknown }).type === 'string') useType((j as { type: string }).type, p);
      continue;
    }
    if (/\.gltf$/i.test(p)) {
      need('models', p);
      try {
        const g = JSON.parse(readText(abs)) as { buffers?: { uri?: string }[]; images?: { uri?: string }[] };
        for (const r of [...(g.buffers ?? []), ...(g.images ?? [])])
          if (r.uri && !r.uri.startsWith('data:')) ship(path.posix.normalize(path.posix.join(path.posix.dirname(p), decodeURIComponent(r.uri))), p);
      } catch (e) {
        warnings.push(`${p}: ${(e as Error).message}`);
      }
      continue;
    }
    if (/\.glb$/i.test(p)) need('models', p);
  }
  // a Box is the fallback of unknown shapes and of meshes created by code
  need('shapes/box', 'fallback shape');
  if (!stripUnused) for (const s of scriptFiles) useScript(s, 'stripUnused: false');

  const files = [...reasons.keys()].filter((f) => !f.endsWith('.ts') && allSet.has(f)).sort();
  const shippedScripts = scriptFiles.filter((s) => scripts.has(s));
  const optional = [...Object.keys(MODULE_FILES), PHYSICS_MODULE];
  return {
    scenes,
    files,
    scripts: shippedScripts,
    modules,
    componentTypes: [...types].sort(),
    excluded: {
      files: all.filter((f) => !f.endsWith('.ts') && !reasons.has(f)),
      scripts: scriptFiles.filter((s) => !scripts.has(s)),
      modules: optional.filter((m) => !modules.has(m)),
    },
    reasons,
    warnings,
    stripUnused,
  };
}

/** Human-readable build report (printed by the CLI, written next to the build). */
export function formatBuildPlan(plan: BuildPlan, sizes?: { files: Map<string, number>; code?: Map<string, number> }): string {
  const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(2)} MB` : `${(n / 1024).toFixed(1)} KB`);
  const lines: string[] = [];
  lines.push(`Scenes: ${plan.scenes.join(', ')}`);
  const bytes = (f: string) => sizes?.files.get(f) ?? 0;
  const total = plan.files.reduce((n, f) => n + bytes(f), 0);
  lines.push(`Assets shipped: ${plan.files.length}${sizes ? ` (${kb(total)})` : ''}${plan.stripUnused ? '' : ' — stripUnused is off'}`);
  for (const f of plan.files) lines.push(`  + ${f}${sizes ? `  ${kb(bytes(f))}` : ''}  ← ${plan.reasons.get(f)}`);
  if (plan.excluded.files.length) {
    lines.push(`Assets left out (not referenced): ${plan.excluded.files.length}`);
    for (const f of plan.excluded.files) lines.push(`  - ${f}`);
  }
  lines.push(`Scripts: ${plan.scripts.length} registered${plan.excluded.scripts.length ? `, ${plan.excluded.scripts.length} left out (${plan.excluded.scripts.join(', ')})` : ''}`);
  for (const s of plan.scripts) lines.push(`  + ${s}  ← ${plan.reasons.get(s)}`);
  lines.push('Engine modules:');
  for (const [m, why] of plan.modules) lines.push(`  + ${m}  ← ${why}`);
  if (plan.excluded.modules.length) lines.push(`  stripped: ${plan.excluded.modules.join(', ')}`);
  if (sizes?.code?.size) {
    lines.push('Code by origin (minified):');
    for (const [k, n] of [...sizes.code].sort((a, b) => b[1] - a[1])) lines.push(`  ${k.padEnd(28)} ${kb(n)}`);
  }
  for (const w of plan.warnings) lines.push(`⚠ ${w}`);
  return lines.join('\n');
}

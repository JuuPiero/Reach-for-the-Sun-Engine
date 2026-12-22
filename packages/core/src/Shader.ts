import { Color3, Vector3, Vector4 } from './math';

/**
 * Custom shaders (`.shader` text assets, RE-style "material shader" files under the engine's own simple format):
 *
 *   // Wave.shader
 *   @properties
 *   color _Tint = 0.2, 0.6, 1
 *   float _Speed = 2            // range 0 10 (optional, slider)
 *   vector _Offset = 0, 0, 0, 0
 *   texture _MainTex
 *   @vertex                     (optional: the built-in vertex shader gives vUV, vNormalW, vPositionW)
 *   …GLSL with void main()…
 *   @fragment
 *   …GLSL with void main()…
 *
 * GLSL in the WebGL 1 style (`attribute` / `varying` / `gl_FragColor` / `texture2D`, no `#version`: Babylon converts it). Built-in uniforms every shader may use: `world`, `view`, `projection`,
 * `viewProjection`, `worldViewProjection`, `rs_Time` (seconds), `rs_CameraPosition`, `rs_LightDirection` (towards the light),
 * `rs_LightColor`, `rs_AmbientColor`; attributes `position`, `normal`, `uv`. Property uniforms are declared automatically
 * (declaring them again is fine). Any other `uniform` whose name starts with `_` is a **global**: scripts set it for every
 * shader with `Shader.setGlobalFloat('_Wind', 0.5)` & co.
 */
export type ShaderPropertyKind = 'float' | 'color' | 'vector' | 'texture';
export interface ShaderProperty {
  name: string;
  kind: ShaderPropertyKind;
  /** float: number; color: [r, g, b]; vector: [x, y, z, w]; texture: path ('' = white). */
  default: number | number[] | string;
  range?: [number, number];
}
export interface ShaderDefinition {
  properties: ShaderProperty[];
  vertex: string;
  fragment: string;
  /** Uniforms the GLSL declares that are not properties / built-ins (globals). */
  globals: { name: string; type: string }[];
  /** Built-in uniforms the GLSL uses. */
  builtins: string[];
  errors: string[];
}

export const SHADER_BUILTINS = ['world', 'view', 'projection', 'viewProjection', 'worldViewProjection', 'rs_Time', 'rs_CameraPosition', 'rs_LightDirection', 'rs_LightColor', 'rs_AmbientColor'] as const;
const BUILTIN_TYPES: Record<string, string> = { world: 'mat4', view: 'mat4', projection: 'mat4', viewProjection: 'mat4', worldViewProjection: 'mat4', rs_Time: 'float', rs_CameraPosition: 'vec3', rs_LightDirection: 'vec3', rs_LightColor: 'vec3', rs_AmbientColor: 'vec3' };
const GLSL_TYPE: Record<ShaderPropertyKind, string> = { float: 'float', color: 'vec3', vector: 'vec4', texture: 'sampler2D' };

export const DEFAULT_VERTEX = `precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vPositionW;
void main() {
  vec4 p = world * vec4(position, 1.0);
  vPositionW = p.xyz;
  vNormalW = normalize(mat3(world) * normal);
  vUV = uv;
  gl_Position = viewProjection * p;
}`;

const nums = (s: string) =>
  s
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isFinite(n));

/** Parses a `.shader` file (never throws: problems go to `errors`). */
export function parseShader(text: string): ShaderDefinition {
  const errors: string[] = [];
  const sections: Record<string, string[]> = { properties: [], vertex: [], fragment: [] };
  let cur: string | null = null;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = /^\s*@(properties|vertex|fragment)\s*$/.exec(line);
    if (m) {
      cur = m[1];
      continue;
    }
    if (cur) sections[cur].push(line);
  }
  const properties: ShaderProperty[] = [];
  for (const raw of sections.properties) {
    const comment = raw.indexOf('//');
    const line = (comment >= 0 ? raw.slice(0, comment) : raw).trim();
    const note = comment >= 0 ? raw.slice(comment + 2) : '';
    if (!line) continue;
    const pm = /^(float|color|vector|texture)\s+([A-Za-z_]\w*)\s*(?:=\s*(.*))?$/.exec(line);
    if (!pm) {
      errors.push(`property line not understood: '${line}'`);
      continue;
    }
    const kind = pm[1] as ShaderPropertyKind;
    const v = pm[3]?.trim() ?? '';
    const n = nums(v);
    const p: ShaderProperty = {
      name: pm[2],
      kind,
      default: kind === 'float' ? (n[0] ?? 0) : kind === 'color' ? [n[0] ?? 1, n[1] ?? 1, n[2] ?? 1] : kind === 'vector' ? [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0, n[3] ?? 0] : v.replace(/^['"]|['"]$/g, ''),
    };
    const rm = /range\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(note);
    if (rm && kind === 'float') p.range = [+rm[1], +rm[2]];
    properties.push(p);
  }
  const vertex = sections.vertex.join('\n').trim() || DEFAULT_VERTEX;
  const fragment = sections.fragment.join('\n').trim();
  if (!fragment) errors.push('no @fragment section');
  const all = `${vertex}\n${fragment}`;
  const propNames = new Set(properties.map((p) => p.name));
  const globals: { name: string; type: string }[] = [];
  for (const m of all.matchAll(/\buniform\s+(\w+)\s+(\w+)\s*;/g))
    if (!propNames.has(m[2]) && !(m[2] in BUILTIN_TYPES) && m[2].startsWith('_') && !globals.some((g) => g.name === m[2])) globals.push({ name: m[2], type: m[1] });
  const builtins = SHADER_BUILTINS.filter((b) => new RegExp(`\\b${b}\\b`).test(all));
  return { properties, vertex, fragment, globals, builtins, errors };
}

/** Prepends `uniform` lines for the properties / built-ins a stage uses but does not declare (after its precision line). */
export function completeShaderStage(src: string, def: ShaderDefinition): string {
  const lines: string[] = [];
  const declared = (n: string) => new RegExp(`\\buniform\\s+\\w+\\s+${n}\\s*;`).test(src);
  for (const p of def.properties) if (new RegExp(`\\b${p.name}\\b`).test(src) && !declared(p.name)) lines.push(`uniform ${GLSL_TYPE[p.kind]} ${p.name};`);
  for (const b of SHADER_BUILTINS) if (new RegExp(`\\b${b}\\b`).test(src) && !declared(b)) lines.push(`uniform ${BUILTIN_TYPES[b]} ${b};`);
  const head = /precision\s+\w+\s+float\s*;/.test(src) ? '' : 'precision highp float;\n';
  if (!lines.length) return head + src;
  const m = /precision\s+\w+\s+float\s*;\s*\n?/.exec(src);
  if (!m) return head + lines.join('\n') + '\n' + src;
  const at = m.index + m[0].length;
  return src.slice(0, at) + lines.join('\n') + '\n' + src.slice(at);
}

export type ShaderGlobalValue = number | Vector3 | Vector4 | Color3 | string;
const globals = new Map<string, ShaderGlobalValue>();
let globalsVersion = 0;

/** Shader globals (≈ Unity's Shader.SetGlobal*): values for `uniform _Name` declarations that are not material properties. */
export const Shader = {
  setGlobalFloat(name: string, v: number): void {
    setGlobal(name, v);
  },
  setGlobalVector(name: string, v: Vector3 | Vector4): void {
    setGlobal(name, v.clone());
  },
  setGlobalColor(name: string, c: Color3): void {
    setGlobal(name, c.clone());
  },
  /** A texture by project path (or a render texture / runtime texture ref). */
  setGlobalTexture(name: string, path: string): void {
    setGlobal(name, path);
  },
  getGlobal(name: string): ShaderGlobalValue | undefined {
    return globals.get(name);
  },
  /** Bumped whenever a global changes (renderers re-apply then). */
  get GlobalsVersion(): number {
    return globalsVersion;
  },
  /** @internal new play session / tests. */
  _clearGlobals(): void {
    globals.clear();
    globalsVersion++;
  },
};
function setGlobal(name: string, v: ShaderGlobalValue): void {
  globals.set(name, v);
  globalsVersion++;
}

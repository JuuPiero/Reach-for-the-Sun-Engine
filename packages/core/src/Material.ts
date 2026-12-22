import { Color3 } from './math';
import { field, Types } from './reflection';
import { UserData } from './UserData';

export const MATERIAL_BLEND_MODES = ['Opaque', 'Cutout', 'Transparent', 'Additive'] as const;
export type MaterialBlendMode = (typeof MATERIAL_BLEND_MODES)[number];
/** Images, and render textures (a camera's output on a surface). */
const IMAGES = ['png', 'jpg', 'jpeg', 'webp', 'rt.json'];

/**
 * Material asset (`.mat.json`, RE's .mdf material settings): a physically based surface shared by every Mesh that references it
 * (`Mesh.material`). It is a built-in UserData type stored with its own extension, so the Inspector edits it like any UserData
 * and every renderer using it updates live.
 */
export class Material extends UserData {
  @field({ header: 'Surface' }) color = new Color3(1, 1, 1);
  @field({ type: 'asset', assetKind: IMAGES }) texture = '';
  @field({ min: 0, max: 1, step: 0.01 }) metallic = 0;
  @field({ min: 0, max: 1, step: 0.01 }) roughness = 0.6;
  @field({ type: 'asset', assetKind: IMAGES }) normalMap = '';
  @field({ min: 0, max: 3, step: 0.05 }) normalStrength = 1;
  /** Texture repeat (UV scale). */
  @field({ min: 0.01, step: 0.1 }) tiling = 1;
  @field({ header: 'Emission' }) emissive = new Color3(0, 0, 0);
  @field({ min: 0, step: 0.1 }) emissiveIntensity = 1;
  @field({ type: 'asset', assetKind: IMAGES }) emissiveMap = '';
  @field({ type: 'enum', options: MATERIAL_BLEND_MODES, header: 'Rendering' }) blend: MaterialBlendMode = 'Opaque';
  @field({ min: 0, max: 1, step: 0.01 }) opacity = 1;
  /** Cutout: pixels with texture alpha below this are discarded. */
  @field({ min: 0, max: 1, step: 0.01 }) alphaCutoff = 0.5;
  /** No lighting: shows color × texture as is. */
  unlit = false;
  doubleSided = false;
  /** Custom shader (`.shader`): replaces the surface settings above (blend / double sided still apply). */
  @field({ type: 'asset', assetKind: 'shader', header: 'Custom Shader' }) shader = '';
  /** Values of the shader's properties by name (JSON text, edited by the Material inspector / `setFloat` & co). */
  @field({ type: 'string', hidden: true }) shaderValues = '';

  /** @internal parsed shaderValues (cached by text). */
  private _valuesText = '';
  private _values: Record<string, number | number[] | string> = {};
  /** Shader property values (missing = the shader's default). */
  get ShaderValues(): Readonly<Record<string, number | number[] | string>> {
    if (this._valuesText !== this.shaderValues) {
      this._valuesText = this.shaderValues;
      try {
        const v = this.shaderValues ? JSON.parse(this.shaderValues) : {};
        this._values = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
      } catch {
        this._values = {};
      }
    }
    return this._values;
  }
  private setValue(name: string, v: number | number[] | string | undefined): void {
    const next = { ...this.ShaderValues };
    if (v === undefined) delete next[name];
    else next[name] = v;
    this.shaderValues = Object.keys(next).length ? JSON.stringify(next) : '';
  }
  setFloat(name: string, v: number): void {
    this.setValue(name, v);
  }
  setColor(name: string, c: Color3): void {
    this.setValue(name, [c.r, c.g, c.b]);
  }
  setVector(name: string, v: { x: number; y: number; z: number; w?: number }): void {
    this.setValue(name, [v.x, v.y, v.z, v.w ?? 0]);
  }
  setTexture(name: string, path: string): void {
    this.setValue(name, path);
  }
  /** Back to the shader's default value. */
  clearValue(name: string): void {
    this.setValue(name, undefined);
  }
  getValue(name: string): number | number[] | string | undefined {
    return this.ShaderValues[name];
  }
}

Types.register(Material, 'Material', 'userdata', { fileExt: '.mat.json' });

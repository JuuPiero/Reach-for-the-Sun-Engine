import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import type { Mesh as BMesh } from '@babylonjs/core/Meshes/mesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 as BColor3 } from '@babylonjs/core/Maths/math.color';
import { Assets, type Component, type SpriteRenderer } from '@rs/core';
import { RenderModules, type CustomRenderContext } from './modules';

/**
 * SpriteRenderer: a unit plane (child of the object's node) scaled to the image size / pixelsPerUnit, with its own material and
 * a clone of the shared texture (clones share the GPU image; each has its own UV scale / offset for the sheet frame).
 * Billboard modes use Babylon's mesh billboarding (Full = BILLBOARDMODE_ALL, Upright = BILLBOARDMODE_Y).
 */
interface SpriteState {
  mesh: BMesh;
  mat: StandardMaterial;
  path: string;
  base: Texture | null;
  tex: Texture | null;
  /** The texture is this sprite's clone (disposed with it). */
  owned?: boolean;
}

const bases = new Map<string, Texture>();

function baseTexture(path: string, scene: import('@babylonjs/core/scene').Scene): Texture {
  let t = bases.get(path);
  if (!t || t.getScene() !== scene) {
    t = new Texture(Assets.url(path), scene, false, true, Texture.NEAREST_SAMPLINGMODE);
    t.hasAlpha = true;
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
    bases.set(path, t);
  }
  return t;
}

RenderModules.custom.SpriteRenderer = {
  sync(c: Component, state: SpriteState | undefined, ctx: CustomRenderContext): SpriteState {
    const r = c as SpriteRenderer;
    const s =
      state ??
      (() => {
        const mesh = CreatePlane('__sprite', { size: 1, sideOrientation: 2 /* double side */ }, ctx.scene);
        mesh.parent = ctx.node;
        mesh.isPickable = true;
        mesh.metadata = { rsObject: r.gameObject };
        const mat = new StandardMaterial('__spriteMat', ctx.scene);
        mat.specularColor = new BColor3(0, 0, 0);
        mat.backFaceCulling = false;
        mat.useAlphaFromDiffuseTexture = true;
        mesh.material = mat;
        return { mesh, mat, path: '', base: null, tex: null } as SpriteState;
      })();
    s.mesh.setEnabled(ctx.visible);
    if (!ctx.visible) return s;
    if (s.path !== r.sprite) {
      if (s.owned) s.tex?.dispose();
      s.path = r.sprite;
      const runtime = r.sprite.startsWith('runtime:') || r.sprite.endsWith('.rt.json');
      s.base = !r.sprite ? null : runtime ? ((RenderModules.graphics?.resolve(ctx.scene, r.sprite) as Texture | null) ?? null) : baseTexture(r.sprite, ctx.scene);
      // runtime / render textures are used directly (shared UVs), file images get a clone per sprite (own frame UVs)
      s.tex = s.base ? (runtime ? s.base : (s.base.clone() as Texture)) : null;
      s.owned = !runtime;
      s.mat.diffuseTexture = s.tex;
      s.mat.emissiveTexture = null;
    }
    // size: image pixels / ppu (1 × 1 until the image is loaded or without one), one sheet cell
    const size = s.base?.isReady() ? s.base.getBaseSize() : null;
    const cols = Math.max(1, r.columns);
    const rows = Math.max(1, r.rows);
    const w = size ? size.width / cols / r.pixelsPerUnit : 1;
    const h = size ? size.height / rows / r.pixelsPerUnit : 1;
    s.mesh.scaling.set(w * (r.flipX ? -1 : 1), h * (r.flipY ? -1 : 1), 1);
    if (s.tex) {
      const f = Math.max(0, Math.min(cols * rows - 1, Math.floor(r.frame)));
      s.tex.uScale = 1 / cols;
      s.tex.vScale = 1 / rows;
      s.tex.uOffset = (f % cols) / cols;
      s.tex.vOffset = 1 - (Math.floor(f / cols) + 1) / rows; // v runs bottom → top, frames top → bottom
    }
    const m = s.mat;
    if (r.lit) {
      m.disableLighting = false;
      m.diffuseColor.set(r.color.r, r.color.g, r.color.b);
      m.emissiveColor.set(0, 0, 0);
    } else {
      // unlit: the texture through emissive (diffuse black) keeps its colours under any light
      m.disableLighting = true;
      m.diffuseColor.set(0, 0, 0);
      m.emissiveColor.set(r.color.r, r.color.g, r.color.b);
      if (m.emissiveTexture !== s.tex) m.emissiveTexture = s.tex;
    }
    if (r.lit && m.emissiveTexture) m.emissiveTexture = null;
    m.alpha = r.alpha;
    m.transparencyMode = 2; // ALPHABLEND (soft edges); sorted by alphaIndex then distance
    s.mesh.alphaIndex = r.sortingOrder;
    s.mesh.billboardMode = r.billboard === 'Full' ? 7 : r.billboard === 'Upright' ? 2 : 0;
    return s;
  },
  dispose(s: SpriteState): void {
    if (s.owned) s.tex?.dispose();
    s.mesh.dispose();
    s.mat.dispose();
  },
} as (typeof RenderModules.custom)[string];

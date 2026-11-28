import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import type { Camera as BCamera } from '@babylonjs/core/Cameras/camera';
import type { Scene as BScene } from '@babylonjs/core/scene';
import { Assets, Texture2D, type RenderTexture } from '@rs/core';
import { RenderModules } from './modules';

/**
 * Render textures (cameras drawing into a texture) and runtime Texture2D uploads. One RenderTargetTexture per RenderTexture asset
 * and scene; a camera with `targetTexture` renders into it every frame (scene.customRenderTargets, the camera's own layer mask) and
 * is never the screen camera. Material / sprite textures naming a `.rt.json` or a `runtime:` ref resolve here.
 */
interface RttEntry {
  rtt: RenderTargetTexture;
  w: number;
  h: number;
  used: number;
}
interface RawEntry {
  tex: RawTexture;
  version: number;
  used: number;
}
const rtts = new WeakMap<BScene, Map<RenderTexture, RttEntry>>();
const raws = new WeakMap<BScene, Map<string, RawEntry>>();
let frame = 0;

function rttFor(scene: BScene, rt: RenderTexture): RttEntry {
  let m = rtts.get(scene);
  if (!m) rtts.set(scene, (m = new Map()));
  let e = m.get(rt);
  const w = Math.max(16, Math.floor(rt.width));
  const h = Math.max(16, Math.floor(rt.height));
  if (e && (e.w !== w || e.h !== h)) {
    scene.customRenderTargets.splice(scene.customRenderTargets.indexOf(e.rtt), 1);
    e.rtt.dispose();
    e = undefined;
  }
  if (!e) {
    const rtt = new RenderTargetTexture(`rt:${rt.path ?? 'runtime'}`, { width: w, height: h }, scene, false);
    rtt.forceLayerMaskCheck = true;
    scene.customRenderTargets.push(rtt);
    e = { rtt, w, h, used: frame };
    m.set(rt, e);
  }
  e.used = frame;
  return e;
}

RenderModules.graphics = {
  beginFrame(): void {
    frame++;
  },
  /** A camera with a target texture: renders into it (returns true = not a screen camera). */
  cameraTarget(scene: BScene, camera: BCamera, rt: RenderTexture): void {
    const e = rttFor(scene, rt);
    e.rtt.activeCamera = camera;
    e.rtt.clearColor = new Color4(rt.clearColor.r, rt.clearColor.g, rt.clearColor.b, 1);
    // every visible mesh the camera's layer mask accepts (the list is rebuilt each frame: objects come and go)
    // meshes showing this texture are left out (a texture can't be sampled while it is the render target: feedback loop)
    const uses = (m: import('@babylonjs/core/Meshes/abstractMesh').AbstractMesh) => {
      const mat = m.material as { diffuseTexture?: unknown; emissiveTexture?: unknown } | null;
      return mat?.diffuseTexture === e.rtt || mat?.emissiveTexture === e.rtt;
    };
    e.rtt.renderList = scene.meshes.filter((m) => m.isEnabled() && m.isVisible && !uses(m));
  },
  /** Texture of a `.rt.json` / `runtime:` reference (null when it can't be resolved yet). */
  resolve(scene: BScene, path: string): Texture | null {
    if (path.endsWith('.rt.json')) {
      const rt = Assets.getUserData(path) as RenderTexture | null;
      if (!rt) {
        void Assets.loadUserData(path);
        return null;
      }
      return rttFor(scene, rt).rtt;
    }
    const t = Texture2D.fromRef(path);
    if (!t) return null;
    let m = raws.get(scene);
    if (!m) raws.set(scene, (m = new Map()));
    let e = m.get(path);
    if (!e || e.tex.getSize().width !== t.width || e.tex.getSize().height !== t.height) {
      e?.tex.dispose();
      const tex = RawTexture.CreateRGBATexture(new Uint8Array(t.pixels.buffer.slice(0)), t.width, t.height, scene, false, true, t.pointFilter ? Texture.NEAREST_SAMPLINGMODE : Texture.BILINEAR_SAMPLINGMODE);
      tex.hasAlpha = true;
      e = { tex, version: t.version, used: frame };
      m.set(path, e);
    } else if (e.version !== t.version) {
      e.tex.update(new Uint8Array(t.pixels.buffer.slice(0)));
      e.version = t.version;
    }
    e.used = frame;
    return e.tex;
  },
  /** Drops render targets / uploads not used for a while. */
  prune(scene: BScene): void {
    const m = rtts.get(scene);
    if (m)
      for (const [k, e] of m)
        if (frame - e.used > 120) {
          scene.customRenderTargets.splice(scene.customRenderTargets.indexOf(e.rtt), 1);
          e.rtt.dispose();
          m.delete(k);
        }
    const r = raws.get(scene);
    if (r)
      for (const [k, e] of r)
        if (frame - e.used > 120 || !Texture2D.fromRef(k)) {
          e.tex.dispose();
          r.delete(k);
        }
  },
};

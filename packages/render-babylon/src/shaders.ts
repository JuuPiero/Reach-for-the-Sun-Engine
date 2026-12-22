// Custom shader materials (`.shader` assets, core Shader.ts) → Babylon ShaderMaterials. Optional module 'shaders'.
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Vector3 as BVector3, Vector4 as BVector4 } from '@babylonjs/core/Maths/math.vector';
import { Color3 as BColor3 } from '@babylonjs/core/Maths/math.color';
import type { Scene as BScene } from '@babylonjs/core/scene';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { completeShaderStage, Shader, SHADER_BUILTINS, type Material, type ShaderDefinition } from '@rs/core';
import { RenderModules, type ShaderMaterialLike } from './modules';

let seq = 0;
const v3 = new BVector3();
const c3 = new BColor3();

function create(def: ShaderDefinition, scene: BScene, name: string): ShaderMaterialLike {
  const id = `rsShader${++seq}`;
  const vertex = completeShaderStage(def.vertex, def);
  const fragment = completeShaderStage(def.fragment, def);
  const samplers = def.properties.filter((p) => p.kind === 'texture').map((p) => p.name).concat(def.globals.filter((g) => g.type === 'sampler2D').map((g) => g.name));
  const uniforms = [...SHADER_BUILTINS, ...def.properties.filter((p) => p.kind !== 'texture').map((p) => p.name), ...def.globals.filter((g) => g.type !== 'sampler2D').map((g) => g.name)];
  const mat = new ShaderMaterial(name, scene, { vertexSource: vertex, fragmentSource: fragment }, { attributes: ['position', 'normal', 'uv'], uniforms, samplers, needAlphaBlending: false });
  mat.metadata = { rsShader: id };
  // per-draw values that depend on the camera rendering now (several cameras / render targets per frame)
  mat.onBindObservable.add(() => {
    const effect = mat.getEffect();
    const cam = scene.activeCamera;
    if (effect && cam && def.builtins.includes('rs_CameraPosition')) effect.setVector3('rs_CameraPosition', cam.globalPosition);
  });
  return mat as unknown as ShaderMaterialLike;
}

/** Writes property values, globals and the built-in uniforms (once per frame per material). */
function update(like: ShaderMaterialLike, def: ShaderDefinition, m: Material, scene: BScene, texture: (path: string) => Texture): void {
  const mat = like as unknown as ShaderMaterial;
  const values = m.ShaderValues;
  for (const p of def.properties) {
    const v = values[p.name] ?? p.default;
    if (p.kind === 'float') mat.setFloat(p.name, typeof v === 'number' ? v : 0);
    else if (p.kind === 'color') {
      const a = Array.isArray(v) ? v : [1, 1, 1];
      mat.setColor3(p.name, c3.set(a[0] ?? 1, a[1] ?? 1, a[2] ?? 1));
    } else if (p.kind === 'vector') {
      const a = Array.isArray(v) ? v : [0, 0, 0, 0];
      mat.setVector4(p.name, new BVector4(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 0));
    } else mat.setTexture(p.name, texture(typeof v === 'string' ? v : ''));
  }
  for (const g of def.globals) {
    const v = Shader.getGlobal(g.name);
    if (g.type === 'sampler2D') mat.setTexture(g.name, texture(typeof v === 'string' ? v : ''));
    else if (typeof v === 'number') mat.setFloat(g.name, v);
    else if (v && typeof v === 'object') {
      const o = v as unknown as Record<string, number>;
      if ('r' in o) mat.setColor3(g.name, c3.set(o.r, o.g, o.b));
      else if ('w' in o) mat.setVector4(g.name, new BVector4(o.x, o.y, o.z, o.w));
      else mat.setVector3(g.name, v3.set(o.x, o.y, o.z));
    } else if (g.type === 'float') mat.setFloat(g.name, 0);
  }
  if (def.builtins.includes('rs_Time')) mat.setFloat('rs_Time', performance.now() / 1000);
  // main light: the brightest enabled directional light; ambient: hemispheric lights
  if (def.builtins.includes('rs_LightDirection') || def.builtins.includes('rs_LightColor') || def.builtins.includes('rs_AmbientColor')) {
    let sun: DirectionalLight | null = null;
    const amb = new BColor3(0, 0, 0);
    for (const l of scene.lights) {
      if (!l.isEnabled()) continue;
      const cls = l.getClassName();
      if (cls === 'DirectionalLight' && (!sun || l.intensity > sun.intensity)) sun = l as DirectionalLight;
      else if (cls === 'HemisphericLight') amb.addInPlace((l as HemisphericLight).diffuse.scale(l.intensity));
    }
    if (sun) {
      mat.setVector3('rs_LightDirection', sun.direction.normalizeToNew().scaleInPlace(-1));
      mat.setColor3('rs_LightColor', sun.diffuse.scale(sun.intensity));
    } else {
      mat.setVector3('rs_LightDirection', v3.set(0, 1, 0));
      mat.setColor3('rs_LightColor', c3.set(0, 0, 0));
    }
    mat.setColor3('rs_AmbientColor', amb);
  }
  // rendering settings of the Material asset
  mat.backFaceCulling = !m.doubleSided;
  const blend = m.blend === 'Transparent' || m.blend === 'Additive';
  mat.needAlphaBlending = () => blend;
  mat.alphaMode = m.blend === 'Additive' ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;
  mat.alpha = blend ? m.opacity : 1;
  mat.disableDepthWrite = m.blend === 'Additive';
}

RenderModules.shaders = { create, update };

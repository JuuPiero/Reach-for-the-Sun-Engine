import type { Scene as BScene } from '@babylonjs/core/scene';
import type { Mesh as BMesh } from '@babylonjs/core/Meshes/mesh';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import type { Camera as BCamera } from '@babylonjs/core/Cameras/camera';
import type { Color3, Color4 } from '@babylonjs/core/Maths/math';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { IShadowLight } from '@babylonjs/core/Lights/shadowLight';
import type { Light } from '@babylonjs/core/Lights/light';
import type { Component, DebugLine, Environment, Material, ParticleSystem, RenderTexture, ShaderDefinition } from '@rs/core';
import type { Material as BMaterial } from '@babylonjs/core/Materials/material';

/**
 * Optional parts of the Babylon renderer. BabylonBackend itself only knows transforms, StandardMaterial, lights and cameras;
 * everything else is a module that installs itself here when imported:
 *   shapes/<shape>.ts   primitive builders            lights/<kind>.ts  directional / point / spot / ambient lights
 *   models.ts           glTF / GLB (+ animations)
 *   particles.ts        ParticleSystem                environment.ts sky / fog / tone mapping (Environment)
 *   post.ts             bloom / FXAA pipeline         shadows.ts     shadow maps of directional / spot lights
 *   debugLines.ts       Debug.drawLine                picking.ts     ray picking (editor)
 *   sprites.ts          SpriteRenderer (custom renderer)       graphics.ts   render textures, runtime Texture2D
 *   lines.ts            LineRenderer / TrailRenderer (custom renderers: RenderModules.custom[typeName])
 *   shaders.ts          custom shaders of Material assets (.shader → ShaderMaterial)
 * The editor imports all of them (`all.ts`); game builds import only what the build plan found in the shipped content
 * (`virtual:rs/modules`, packages/runtime/vite/buildPlan.ts), so unused Babylon code never reaches the bundle.
 */
export interface ParticleEntryLike {
  ps: { dispose(disposeTexture?: boolean): void };
}
export interface ParticleFrame {
  playing: boolean;
  timeScale: number;
  dt: number;
  texture: (path: string) => Texture | null;
}
export interface EnvironmentLike {
  reflection: Texture | null;
  noPost: boolean;
  sync(env: Environment | null, camera: BCamera, cameraClear: Color3): Color4;
  dispose(): void;
}
export interface PostPipelineLike {
  fxaaEnabled: boolean;
  bloomEnabled: boolean;
  bloomThreshold: number;
  bloomWeight: number;
  bloomKernel: number;
  bloomScale: number;
  imageProcessingEnabled: boolean;
  dispose(): void;
}
/** A Babylon ShaderMaterial made by the shaders module. */
export type ShaderMaterialLike = BMaterial;

export interface ShadowGeneratorLike {
  getShadowMap(): { renderList: AbstractMesh[] | null } | null;
  dispose(): void;
}
export interface DebugLinesLike {
  sync(lines: readonly DebugLine[]): void;
  dispose(): void;
}

/** Per-frame context of a custom component renderer. */
export interface CustomRenderContext {
  scene: BScene;
  node: TransformNode;
  /** The object is drawn (draw flags, component enabled). */
  visible: boolean;
  /** Camera of the previous frame (camera-facing geometry). */
  camera: BCamera | null;
}
/** Draws one component type (lines, trails, package components): state = whatever the renderer keeps per component. */
export interface CustomRenderer<S = unknown> {
  sync(c: Component, state: S | undefined, ctx: CustomRenderContext): S;
  dispose(state: S): void;
}

export interface RenderModuleSet {
  /** Renderers of other component types, by registered type name. */
  custom: Record<string, CustomRenderer>;
  /** Primitive builders by Mesh shape (unit size). */
  shapes: Partial<Record<string, (name: string, scene: BScene) => BMesh>>;
  /** Light factories by RS light kind (lights/<kind>.ts). */
  lights: Partial<Record<'Directional' | 'Point' | 'Spot' | 'Ambient', (name: string, scene: BScene) => Light>>;
  models?: { load(url: string, scene: BScene): Promise<AssetContainer> };
  particles?: { sync(scene: BScene, node: TransformNode, c: ParticleSystem, e: ParticleEntryLike | undefined, visible: boolean, f: ParticleFrame): ParticleEntryLike };
  environment?: new (scene: BScene) => EnvironmentLike;
  post?: { create(scene: BScene, camera: BCamera): PostPipelineLike };
  shadows?: { create(light: IShadowLight): ShadowGeneratorLike };
  debugLines?: new (scene: BScene) => DebugLinesLike;
  picking?: true;
  /** Custom shaders of Material assets (shaders.ts). */
  shaders?: {
    create(def: ShaderDefinition, scene: BScene, name: string): ShaderMaterialLike;
    update(mat: ShaderMaterialLike, def: ShaderDefinition, m: Material, scene: BScene, texture: (path: string) => Texture): void;
  };
  /** Render textures + runtime Texture2D (graphics.ts). */
  graphics?: {
    beginFrame(): void;
    cameraTarget(scene: BScene, camera: BCamera, rt: RenderTexture): void;
    resolve(scene: BScene, path: string): Texture | null;
    prune(scene: BScene): void;
  };
}

export const RenderModules: RenderModuleSet = { shapes: {}, lights: {}, custom: {} };

const warned = new Set<string>();
/** One console warning per missing module (content that needs a module the build left out). */
export function missingModule(name: string, what: string): void {
  if (warned.has(name)) return;
  warned.add(name);
  console.warn(`RS Engine: ${what} needs the '${name}' render module, which is not part of this build`);
}

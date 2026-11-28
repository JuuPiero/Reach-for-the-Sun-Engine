import { Mesh as BMesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 as BColor3, Vector3 as BVector3 } from '@babylonjs/core/Maths/math';
import type { Scene as BScene } from '@babylonjs/core/scene';
import { Vector3, type Color3, type Component, type LineRenderer, type TrailRenderer } from '@rs/core';
import { RenderModules, type CustomRenderContext } from './modules';

/**
 * LineRenderer / TrailRenderer: one ribbon mesh per component, rebuilt every frame facing the camera (two vertices per point,
 * offset along cross(tangent, toCamera)); vertex colours carry the start → end colour and alpha. Buffers are updated in place
 * while the point count stays the same.
 */
interface RibbonState {
  mesh: BMesh;
  mat: StandardMaterial;
  count: number;
  additive: boolean;
}

function material(scene: BScene, additive: boolean): StandardMaterial {
  const m = new StandardMaterial('__ribbon', scene);
  m.disableLighting = true;
  m.emissiveColor = new BColor3(1, 1, 1);
  m.diffuseColor = new BColor3(0, 0, 0);
  m.specularColor = new BColor3(0, 0, 0);
  m.backFaceCulling = false;
  m.alpha = 0.999; // blended: vertex alpha
  if (additive) m.alphaMode = 1; // ALPHA_ADD
  return m;
}

function build(points: BVector3[], loop: boolean, width: (t: number) => number, color: (t: number) => [number, number, number, number], camera: BVector3 | null, out: { positions: number[]; colors: number[]; indices: number[] }): void {
  const n = points.length;
  const pos = out.positions;
  const col = out.colors;
  const idx = out.indices;
  pos.length = col.length = idx.length = 0;
  const pts = loop && n > 2 ? [...points, points[0]] : points;
  const m = pts.length;
  for (let i = 0; i < m; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(m - 1, i + 1)];
    const tangent = next.subtract(prev);
    if (tangent.lengthSquared() < 1e-12) tangent.set(0, 1, 0);
    const view = camera ? camera.subtract(p) : new BVector3(0, 0, -1);
    let side = BVector3.Cross(tangent, view);
    if (side.lengthSquared() < 1e-12) side = BVector3.Cross(tangent, new BVector3(0, 1, 0));
    if (side.lengthSquared() < 1e-12) side = new BVector3(1, 0, 0);
    const t = m > 1 ? i / (m - 1) : 0;
    side.normalize().scaleInPlace(width(t) / 2);
    pos.push(p.x - side.x, p.y - side.y, p.z - side.z, p.x + side.x, p.y + side.y, p.z + side.z);
    const c = color(t);
    col.push(...c, ...c);
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
}

const scratch = { positions: [] as number[], colors: [] as number[], indices: [] as number[] };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const colorRamp = (c0: Color3, c1: Color3, a0: number, a1: number) => (t: number): [number, number, number, number] => [lerp(c0.r, c1.r, t), lerp(c0.g, c1.g, t), lerp(c0.b, c1.b, t), lerp(a0, a1, t)];

function syncRibbon(state: RibbonState | undefined, scene: BScene, points: BVector3[], loop: boolean, width: (t: number) => number, color: (t: number) => [number, number, number, number], additive: boolean, ctx: CustomRenderContext): RibbonState {
  if (state && state.additive !== additive) {
    state.mat.alphaMode = additive ? 1 : 2;
    state.additive = additive;
  }
  const s = state ?? { mesh: new BMesh('__ribbon', scene), mat: material(scene, additive), count: -1, additive };
  if (!state) {
    s.mesh.material = s.mat;
    s.mesh.hasVertexAlpha = true;
    s.mesh.isPickable = false;
    s.mesh.alwaysSelectAsActiveMesh = true; // bounds change every frame
  }
  const visible = ctx.visible && points.length >= 2;
  s.mesh.setEnabled(visible);
  if (!visible) return s;
  const cam = ctx.camera ? ctx.camera.globalPosition : null;
  build(points, loop, width, color, cam, scratch);
  const verts = scratch.positions.length / 3;
  if (verts !== s.count) {
    const vd = new VertexData();
    vd.positions = scratch.positions.slice();
    vd.colors = scratch.colors.slice();
    vd.indices = scratch.indices.slice();
    vd.applyToMesh(s.mesh, true);
    s.count = verts;
  } else {
    s.mesh.updateVerticesData(VertexBuffer.PositionKind, scratch.positions);
    s.mesh.updateVerticesData(VertexBuffer.ColorKind, scratch.colors);
  }
  return s;
}

const dispose = (s: RibbonState) => {
  s.mesh.dispose();
  s.mat.dispose();
};

RenderModules.custom.LineRenderer = {
  sync(c: Component, state: RibbonState | undefined, ctx: CustomRenderContext) {
    const l = c as LineRenderer;
    const m = l.useWorldSpace ? null : l.gameObject.transform.worldMatrix;
    const pts = l.positions.map((p) => (m ? Vector3.TransformCoordinates(p, m) : p.clone()));
    return syncRibbon(state, ctx.scene, pts, l.loop, (t) => lerp(l.startWidth, l.endWidth, t), colorRamp(l.startColor, l.endColor, l.startAlpha, l.endAlpha), l.additive, ctx);
  },
  dispose,
} as typeof RenderModules.custom[string];

RenderModules.custom.TrailRenderer = {
  sync(c: Component, state: RibbonState | undefined, ctx: CustomRenderContext) {
    const tr = c as TrailRenderer;
    // oldest → newest, then the object itself as the head (width / colour: start = head, end = tail)
    const pts = tr._points.map((x) => x.p);
    if (pts.length) pts.push(tr.gameObject.transform.position);
    pts.reverse();
    return syncRibbon(state, ctx.scene, pts, false, (t) => lerp(tr.startWidth, tr.endWidth, t), colorRamp(tr.startColor, tr.endColor, tr.startAlpha, tr.endAlpha), tr.additive, ctx);
  },
  dispose,
} as typeof RenderModules.custom[string];


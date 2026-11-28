import { AudioSource, Camera, Color3, Debug, Gizmos, Joint, PointLight, Screen, SpotLight, Vector3, type Component, type GameObject, type Scene } from '@rs/core';

/**
 * Editor gizmos of one Runtime view frame: built-in helpers of engine components (joints, light ranges, audio distances,
 * camera frustum) and the `onDrawGizmos` / `onDrawGizmosSelected` methods of scripts, all drawn as lines (Gizmos._lines).
 */
export function collectGizmos(scene: Scene, selected: readonly GameObject[]): void {
  Gizmos._clear();
  const sel = new Set<GameObject>();
  for (const g of selected) for (const d of g.selfAndDescendants()) sel.add(d);
  for (const go of scene.allGameObjects()) {
    if (!go.activeInHierarchy) continue;
    const isSel = sel.has(go);
    for (const c of go.components) {
      if (!c.enabled) continue;
      builtin(c, isSel);
      run(c, 'onDrawGizmos');
      if (isSel) run(c, 'onDrawGizmosSelected');
    }
  }
}

function run(c: Component, m: 'onDrawGizmos' | 'onDrawGizmosSelected'): void {
  const f = c[m];
  if (typeof f !== 'function') return;
  Gizmos.color = new Color3(1, 1, 1);
  Gizmos.matrix = null;
  try {
    f.call(c);
  } catch (e) {
    Debug.exception(e, c);
  }
}

const JOINT = new Color3(1, 0.55, 0.15);
const LIGHT = new Color3(1, 0.9, 0.35);
const AUDIO = new Color3(0.4, 0.75, 1);
const CAMERA = new Color3(0.85, 0.85, 0.9);

function builtin(c: Component, selected: boolean): void {
  const t = c.gameObject.transform;
  if (c instanceof Joint) {
    // always visible: anchor, axis, link to the connected body
    Gizmos.color = JOINT.clone();
    const m = t.worldMatrix;
    const a = Vector3.TransformCoordinates(c.anchor, m);
    Gizmos.drawCross(a, 0.15);
    if (c.jointType === 'Hinge' || c.jointType === 'Slider') {
      const ax = Vector3.TransformNormal(c.axis, m).normalize().scale(0.6);
      Gizmos.drawLine(a.subtract(ax), a.add(ax));
      if (c.jointType === 'Hinge') Gizmos.drawWireCircle(a, 0.25, ax, 16);
    }
    const other = c.autoConnectedAnchor ? (c.connectedBody?.transform.position ?? null) : c.connectedBody ? Vector3.TransformCoordinates(c.connectedAnchor, c.connectedBody.transform.worldMatrix) : c.connectedAnchor;
    if (other) Gizmos.drawLine(a, other);
    return;
  }
  if (!selected) return;
  if (c instanceof PointLight) {
    Gizmos.color = LIGHT.clone();
    Gizmos.drawWireSphere(t.position, c.range);
  } else if (c instanceof SpotLight) {
    Gizmos.color = LIGHT.clone();
    const m = t.worldMatrix;
    const p = t.position;
    const r = Math.tan(((c.angle / 2) * Math.PI) / 180) * c.range;
    const end = Vector3.TransformCoordinates(new Vector3(0, 0, c.range), m);
    const fwd = end.subtract(p).normalize();
    Gizmos.drawWireCircle(end, r, fwd, 24);
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) Gizmos.drawLine(p, Vector3.TransformCoordinates(new Vector3(x * r, y * r, c.range), m));
  } else if (c instanceof AudioSource && c.spatial) {
    Gizmos.color = AUDIO.clone();
    Gizmos.drawWireSphere(t.position, c.minDistance);
    Gizmos.color = AUDIO.scale(0.6);
    Gizmos.drawWireSphere(t.position, c.maxDistance, 32);
  } else if (c instanceof Camera) {
    Gizmos.color = CAMERA.clone();
    const m = t.worldMatrix;
    const aspect = Screen.aspect || 16 / 9;
    const corners = (d: number) => {
      const h = Math.tan((c.fov * Math.PI) / 360) * d;
      const w = h * aspect;
      return [new Vector3(-w, -h, d), new Vector3(w, -h, d), new Vector3(w, h, d), new Vector3(-w, h, d)].map((v) => Vector3.TransformCoordinates(v, m));
    };
    const n = corners(c.near);
    const f = corners(Math.min(c.far, 25));
    for (let i = 0; i < 4; i++) {
      Gizmos.drawLine(n[i], n[(i + 1) % 4]);
      Gizmos.drawLine(f[i], f[(i + 1) % 4]);
      Gizmos.drawLine(n[i], f[i]);
    }
  }
}

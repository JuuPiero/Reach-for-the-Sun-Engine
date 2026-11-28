import { Color3, Matrix, Vector3 } from './math';
import type { DebugLine } from './Debug';

/**
 * Editor helper drawing (Unity's Gizmos): call it from a component's `onDrawGizmos()` (every editor frame) or
 * `onDrawGizmosSelected()` (while the object is selected). The editor clears the list each frame, calls the methods and draws
 * the lines over the Runtime view; games never call them. `matrix` transforms the points (e.g. `this.transform.worldMatrix`
 * to draw in local space).
 */
const lines: DebugLine[] = [];
const WHITE = new Color3(1, 1, 1);

function push(a: Vector3, b: Vector3): void {
  const m = Gizmos.matrix;
  lines.push({ a: m ? Vector3.TransformCoordinates(a, m) : a.clone(), b: m ? Vector3.TransformCoordinates(b, m) : b.clone(), color: Gizmos.color.clone(), frame: 0, until: 0, once: true });
}

export const Gizmos = {
  /** Colour of the next lines. */
  color: WHITE.clone(),
  /** Transform applied to the next points (null = world space). */
  matrix: null as Matrix | null,
  drawLine(a: Vector3, b: Vector3): void {
    push(a, b);
  },
  drawRay(origin: Vector3, dir: Vector3): void {
    push(origin, origin.add(dir));
  },
  /** Wire box, `size` = full extents. */
  drawWireCube(center: Vector3, size: Vector3): void {
    const h = size.scale(0.5);
    const c = (x: number, y: number, z: number) => new Vector3(center.x + x * h.x, center.y + y * h.y, center.z + z * h.z);
    for (const s of [-1, 1])
      for (const t of [-1, 1]) {
        push(c(-1, s, t), c(1, s, t));
        push(c(s, -1, t), c(s, 1, t));
        push(c(s, t, -1), c(s, t, 1));
      }
  },
  /** Wire sphere (three great circles). */
  drawWireSphere(center: Vector3, radius: number, segments = 24): void {
    for (let axis = 0; axis < 3; axis++) Gizmos.drawWireCircle(center, radius, axis === 0 ? new Vector3(1, 0, 0) : axis === 1 ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1), segments);
  },
  /** Circle around `normal`. */
  drawWireCircle(center: Vector3, radius: number, normal: Vector3, segments = 24): void {
    const n = normal.normalizeToNew();
    const u = Vector3.Cross(n, Math.abs(n.y) < 0.9 ? Vector3.Up() : Vector3.Right()).normalize().scale(radius);
    const v = Vector3.Cross(n, u);
    let prev = center.add(u);
    for (let i = 1; i <= segments; i++) {
      const t = (i / segments) * Math.PI * 2;
      const p = center.add(u.scale(Math.cos(t))).addInPlace(v.scale(Math.sin(t)));
      push(prev, p);
      prev = p;
    }
  },
  /** Small three-axis cross at a point. */
  drawCross(p: Vector3, size = 0.2): void {
    push(p.add(new Vector3(-size, 0, 0)), p.add(new Vector3(size, 0, 0)));
    push(p.add(new Vector3(0, -size, 0)), p.add(new Vector3(0, size, 0)));
    push(p.add(new Vector3(0, 0, -size)), p.add(new Vector3(0, 0, size)));
  },
  /** @internal lines of this editor frame. */
  get _lines(): readonly DebugLine[] {
    return lines;
  },
  /** @internal start of an editor frame. */
  _clear(): void {
    lines.length = 0;
    Gizmos.color = WHITE.clone();
    Gizmos.matrix = null;
  },
};

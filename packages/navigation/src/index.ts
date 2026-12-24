// @rs/navigation — navmesh bake + agents (RS Engine's navigation package; scripts import it from '@rs/navigation').
// Components register themselves when this module loads: the editor always loads it, game builds only when the build plan finds
// a navigation component in the shipped scenes or a script importing the package.
import { Application, Color3, Component, Debug, field, Gizmos, Mesh, Quaternion, Types, Vector3, type GameObject, type Scene } from '@rs/core';
import { reviveNavMeshData, runBakeJob, type BakeJobInput, type BakeJobOutput } from './bakeJob';
import { bakeInBackground } from './bakeWorker';
import { DEFAULT_COSTS, NavMeshData, PathStatus, closestEdge, findNodePath, nearestNode, pointOnNode, stringPull, walk, type BakeInput, type QueryFilter } from './navmeshCore';

export { NavMeshData, bakeNavMesh, PathStatus } from './navmeshCore';

// ---- NavMesh static API --------------------------------------------------------------------------------------------------

export type NavMeshPathStatus = 'PathComplete' | 'PathPartial' | 'PathInvalid';
/** A path: corners (world positions, start first) and status. */
export class NavMeshPath {
  corners: Vector3[] = [];
  status: NavMeshPathStatus = 'PathInvalid';
  get length(): number {
    let l = 0;
    for (let i = 1; i < this.corners.length; i++) l += Vector3.Distance(this.corners[i], this.corners[i - 1]);
    return l;
  }
}
export interface NavMeshHit {
  hit: boolean;
  position: Vector3;
  normal: Vector3;
  distance: number;
}
interface Instance {
  data: NavMeshData;
  owner: NavMeshSurface;
}
const instances: Instance[] = [];
const v3 = (a: [number, number, number]) => new Vector3(a[0], a[1], a[2]);
const filterOf = (mask: number): QueryFilter => ({ areaMask: mask | 0, costs: DEFAULT_COSTS });

function locate(p: Vector3, maxDistance: number, f: QueryFilter): { inst: Instance; node: number } | null {
  let best: { inst: Instance; node: number; d: number } | null = null;
  for (const inst of instances) {
    const n = nearestNode(inst.data, p.x, p.y, p.z, maxDistance, f);
    if (n < 0) continue;
    const q = pointOnNode(inst.data, n, p.x, p.z);
    const d = Math.hypot(q[0] - p.x, q[1] - p.y, q[2] - p.z);
    if (!best || d < best.d) best = { inst, node: n, d };
  }
  return best;
}

export const NavMesh = {
  allAreas: -1,
  /** Navmeshes currently loaded (enabled surfaces with baked data). */
  get count(): number {
    return instances.length;
  },
  /** Path from a to b over the navmesh (corners via string pulling). Returns false when no path. */
  calculatePath(a: Vector3, b: Vector3, areaMask: number, path: NavMeshPath): boolean {
    path.corners = [];
    path.status = 'PathInvalid';
    const f = filterOf(areaMask);
    const s = locate(a, 4, f);
    if (!s) return false;
    const e = nearestNode(s.inst.data, b.x, b.y, b.z, 1e6, f);
    if (e < 0) return false;
    const r = findNodePath(s.inst.data, s.node, e, f);
    if (r.status === PathStatus.Invalid) return false;
    const start = pointOnNode(s.inst.data, s.node, a.x, a.z);
    const last = r.nodes[r.nodes.length - 1];
    const end = r.status === PathStatus.Complete ? pointOnNode(s.inst.data, last, b.x, b.z) : pointOnNode(s.inst.data, last, s.inst.data.nodeX(last), s.inst.data.nodeZ(last));
    path.corners = stringPull(s.inst.data, r.nodes, start, end, f).map(v3);
    path.status = r.status === PathStatus.Complete ? 'PathComplete' : 'PathPartial';
    return true;
  },
  /** Closest point of the navmesh within maxDistance. */
  samplePosition(p: Vector3, maxDistance: number, areaMask = -1): NavMeshHit {
    const s = locate(p, maxDistance, filterOf(areaMask));
    if (!s) return { hit: false, position: p.clone(), normal: Vector3.Up(), distance: Infinity };
    const q = v3(pointOnNode(s.inst.data, s.node, p.x, p.z));
    return { hit: true, position: q, normal: Vector3.Up(), distance: Vector3.Distance(q, p) };
  },
  /** Walks the surface from a toward b: hit = an edge stopped it before b (position = where). */
  raycast(a: Vector3, b: Vector3, areaMask = -1): NavMeshHit {
    const f = filterOf(areaMask);
    const s = locate(a, 4, f);
    if (!s) return { hit: true, position: a.clone(), normal: Vector3.Up(), distance: 0 };
    const w = walk(s.inst.data, s.node, a.x, a.z, b.x, b.z, f);
    const x = a.x + (b.x - a.x) * w.t;
    const z = a.z + (b.z - a.z) * w.t;
    const q = v3(pointOnNode(s.inst.data, w.node, x, z));
    return { hit: w.t < 1, position: q, normal: Vector3.Up(), distance: Math.hypot(x - a.x, z - a.z) };
  },
  /** Closest navmesh edge (wall) to a point. */
  findClosestEdge(p: Vector3, areaMask = -1): NavMeshHit {
    const f = filterOf(areaMask);
    const s = locate(p, 4, f);
    const e = s ? closestEdge(s.inst.data, s.node, p.x, p.z, f) : null;
    if (!e) return { hit: false, position: p.clone(), normal: Vector3.Up(), distance: Infinity };
    return { hit: true, position: v3(e.point), normal: v3(e.normal), distance: e.distance };
  },
  /** @internal */
  _instances: instances,
};

// ---- bake sources --------------------------------------------------------------------------------------------------------

class Tris {
  pos: number[] = [];
  area: number[] = [];
  add(a: Vector3, b: Vector3, c: Vector3, area: number, center?: Vector3): void {
    if (center) {
      const n = Vector3.Cross(b.subtract(a), c.subtract(a));
      const m = a.add(b).add(c).scale(1 / 3).subtract(center);
      if (Vector3.Dot(n, m) < 0) [b, c] = [c, b];
    }
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.area.push(area);
  }
}
type M = import('@rs/core').Matrix;
const tp = (m: M, x: number, y: number, z: number) => Vector3.TransformCoordinates(new Vector3(x, y, z), m);
function box(t: Tris, m: M, c: Vector3, h: Vector3, area: number): void {
  const p = (sx: number, sy: number, sz: number) => tp(m, c.x + sx * h.x, c.y + sy * h.y, c.z + sz * h.z);
  const v = [p(-1, -1, -1), p(1, -1, -1), p(1, 1, -1), p(-1, 1, -1), p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)];
  const center = tp(m, c.x, c.y, c.z);
  for (const [a, b, cc, d] of [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]]) {
    t.add(v[a], v[b], v[cc], area, center);
    t.add(v[a], v[cc], v[d], area, center);
  }
}
function round(t: Tris, m: M, c: Vector3, r: number, half: number, area: number, flat = false): void {
  const seg = 12;
  const rings: Vector3[][] = [];
  const ring = (y: number, rr: number) => Array.from({ length: seg }, (_, i) => tp(m, c.x + Math.cos((i / seg) * Math.PI * 2) * rr, c.y + y, c.z + Math.sin((i / seg) * Math.PI * 2) * rr));
  if (flat) rings.push(ring(-half, r), ring(half, r));
  else
    for (let k = 0; k <= 6; k++) {
      const phi = (k / 6) * Math.PI;
      const y = -Math.cos(phi) * r + (k <= 3 ? -half : half);
      rings.push(ring(y, Math.sin(phi) * r));
      if (k === 3) rings.push(ring(y + 2 * half, Math.sin(phi) * r));
    }
  const center = tp(m, c.x, c.y, c.z);
  for (let k = 0; k + 1 < rings.length; k++)
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      t.add(rings[k][i], rings[k][j], rings[k + 1][j], area, center);
      t.add(rings[k][i], rings[k + 1][j], rings[k + 1][i], area, center);
    }
  if (flat) {
    const top = tp(m, c.x, c.y + half, c.z);
    for (let i = 0; i < seg; i++) t.add(top, rings[1][i], rings[1][(i + 1) % seg], area, center);
  }
}

/** Triangles of the scene for a bake: colliders (duck-typed, build stripping names no physics class) or Mesh primitives. */
export function collectBakeInput(objects: readonly GameObject[], useColliders: boolean, layerMask: number): BakeInput {
  const t = new Tris();
  for (const go of objects) {
    if (!go.activeInHierarchy || !((layerMask >>> (go.layer & 31)) & 1)) continue;
    if (go.getComponent(NavMeshAgent) || go.getComponent(NavMeshObstacle)) continue;
    const mod = go.getComponent(NavMeshModifier);
    if (mod?.enabled && mod.ignoreFromBuild) continue;
    const area = mod?.enabled && mod.overrideArea ? mod.area : 0;
    const m = go.transform.worldMatrix;
    if (useColliders) {
      for (const c of go.components) {
        const a = c as unknown as Record<string, unknown>;
        if (!c.enabled || a.isTrigger === true || !(a.center instanceof Vector3) || typeof a.friction !== 'number') continue;
        const center = a.center as Vector3;
        const shape = a.shape as string;
        if (shape === 'Box') box(t, m, center, (a.size as Vector3).scale(0.5), area);
        else if (shape === 'Sphere') round(t, m, center, a.radius as number, 0, area);
        else if (shape === 'Capsule') round(t, m, center, a.radius as number, Math.max(0, (a.height as number) / 2 - (a.radius as number)), area);
        else if (shape === 'Cylinder') round(t, m, center, a.radius as number, (a.height as number) / 2, area, true);
      }
    } else {
      const mesh = go.getComponent(Mesh);
      if (!mesh?.enabled || !go.drawSelf) continue;
      const z = Vector3.Zero();
      switch (mesh.shape) {
        case 'Box':
          box(t, m, z, new Vector3(0.5, 0.5, 0.5), area);
          break;
        case 'Ground':
        case 'Plane': {
          const p = (x: number, zz: number) => (mesh.shape === 'Plane' ? tp(m, x, zz, 0) : tp(m, x, 0, zz));
          t.add(p(-0.5, -0.5), p(-0.5, 0.5), p(0.5, 0.5), area);
          t.add(p(-0.5, -0.5), p(0.5, 0.5), p(0.5, -0.5), area);
          break;
        }
        case 'Sphere':
          round(t, m, z, 0.5, 0, area);
          break;
        case 'Capsule':
          round(t, m, z, 0.5, 0.5, area);
          break;
        case 'Cylinder':
          round(t, m, z, 0.5, 0.5, area, true);
          break;
      }
    }
  }
  return { positions: new Float32Array(t.pos), areas: new Uint8Array(t.area) };
}

// ---- components ----------------------------------------------------------------------------------------------------------

/**
 * Bakes and holds a navigation mesh: Bake in the Inspector (saved with the scene), `await bakeAsync()` (in the background) or
 * `buildNavMesh()` (at once: a big level hitches) at run time. Agents walk
 * on every enabled surface. Geometry = colliders (default) or Mesh primitives of the whole scene, or this object's children.
 */
export class NavMeshSurface extends Component {
  @field({ min: 0.01, header: 'Agent' }) agentRadius = 0.4;
  @field({ min: 0.01 }) agentHeight = 1.8;
  @field({ min: 0, max: 60, label: 'Max Slope' }) agentSlope = 45;
  @field({ min: 0, label: 'Step Height' }) agentClimb = 0.35;
  @field({ type: 'enum', options: ['Colliders', 'Meshes'], header: 'Geometry' }) useGeometry: 'Colliders' | 'Meshes' = 'Colliders';
  /** Only this object's children (else the whole scene). */
  childrenOnly = false;
  @field({ type: 'int', label: 'Layer Mask' }) layerMask = -1;
  @field({ min: 0.05, header: 'Advanced', label: 'Voxel Size' }) voxelSize = 0.2;
  @field({ min: 0 }) minRegionArea = 2;
  /** Bake on start when nothing was baked in the editor. */
  bakeOnStart = false;
  /** Draw the navmesh in the Runtime view (editor). */
  showInEditor = true;
  /** Baked data (JSON written by Bake). */
  @field({ hidden: true }) bakedData = '';

  /** @internal */ _data: NavMeshData | null = null;
  private _from = '';
  private _inst: Instance | null = null;
  /** Bumped by everything that replaces the data: a background bake started before is out of date. */
  private _bakeVersion = 0;

  get navMeshData(): NavMeshData | null {
    this.ensure();
    return this._data;
  }

  /** Bakes now (procedural levels at run time). Returns the node count. */
  bake(): number {
    return this.setBaked(runBakeJob(this.bakeJob()));
  }
  /** Run-time rebake (alias). */
  buildNavMesh(): number {
    return this.bake();
  }
  /**
   * Bakes the scene as it is now in a Web Worker: the game keeps running and agents walk on the present navmesh until the new one
   * is there. A later bake (or `clear`) replaces it. Playable builds have no workers: they bake like `bake`. Resolves with the
   * node count.
   */
  async bakeAsync(): Promise<number> {
    const version = ++this._bakeVersion;
    const out = await bakeInBackground(this.bakeJob());
    return version === this._bakeVersion ? this.setBaked(out) : (this._data?.nodeCount ?? 0);
  }

  private bakeJob(): BakeJobInput {
    const scene = this.gameObject.scene as Scene | null;
    const objs = this.childrenOnly ? [...this.gameObject.selfAndDescendants()] : (scene?.allGameObjects() ?? []);
    const input = collectBakeInput(objs, this.useGeometry === 'Colliders', this.layerMask);
    return { input, settings: { cellSize: this.voxelSize, agentRadius: this.agentRadius, agentHeight: this.agentHeight, agentSlope: this.agentSlope, agentClimb: this.agentClimb, minRegionArea: this.minRegionArea } };
  }
  private setBaked(out: BakeJobOutput): number {
    this._bakeVersion++;
    const data = reviveNavMeshData(out.data);
    // agents re-plan when the version changes
    data.version = (this._data?.version ?? -1) + 1;
    this.bakedData = out.json;
    this._from = out.json;
    this._data = data;
    this.register();
    Debug.log(`NavMesh baked: ${data.nodeCount} cells`);
    return data.nodeCount;
  }
  clear(): void {
    this._bakeVersion++;
    this.bakedData = '';
    this._data = null;
    this._from = '';
    this.unregister();
  }

  /** @internal loads the serialized data when it changed (scene load, undo). */
  ensure(): void {
    if (this._from === this.bakedData) return;
    this._from = this.bakedData;
    try {
      this._data = this.bakedData ? NavMeshData.fromJSON(JSON.parse(this.bakedData)) : null;
    } catch {
      this._data = null;
    }
  }
  private register(): void {
    if (!this._data) return this.unregister();
    if (this._inst) this._inst.data = this._data;
    else {
      this._inst = { data: this._data, owner: this };
      instances.push(this._inst);
    }
  }
  private unregister(): void {
    if (!this._inst) return;
    const i = instances.indexOf(this._inst);
    if (i >= 0) instances.splice(i, 1);
    this._inst = null;
  }
  awake(): void {
    this.ensure();
    if (!this._data && this.bakeOnStart) this.bake();
    else this.register();
  }
  update(): void {
    this.ensure();
    if (this.enabled && this.gameObject.activeInHierarchy) this.register();
    else this.unregister();
  }
  onDestroy(): void {
    this._bakeVersion++;
    this.unregister();
  }

  /** Editor: the navmesh outline (edges of the walkable cells) in cyan. */
  onDrawGizmos(): void {
    if (!this.showInEditor) return;
    this.ensure();
    const d = this._data;
    if (!d) return;
    Gizmos.color = new Color3(0.2, 0.85, 1);
    const h = d.cellSize / 2;
    const lift = 0.03;
    for (let n = 0; n < d.nodeCount; n++) {
      if (d.blocked[n]) continue;
      const x = d.nodeX(n);
      const z = d.nodeZ(n);
      const y = d.y[n] + lift;
      // straight directions without a neighbour = boundary edges: +x, +z, -x, -z
      if (d.links[n * 8] < 0) Gizmos.drawLine(new Vector3(x + h, y, z - h), new Vector3(x + h, y, z + h));
      if (d.links[n * 8 + 2] < 0) Gizmos.drawLine(new Vector3(x - h, y, z + h), new Vector3(x + h, y, z + h));
      if (d.links[n * 8 + 4] < 0) Gizmos.drawLine(new Vector3(x - h, y, z - h), new Vector3(x - h, y, z + h));
      if (d.links[n * 8 + 6] < 0) Gizmos.drawLine(new Vector3(x - h, y, z - h), new Vector3(x + h, y, z - h));
    }
  }
}

/** Overrides the area of an object (and its children) for bakes, or leaves it out. */
export class NavMeshModifier extends Component {
  ignoreFromBuild = false;
  overrideArea = false;
  /** 0 Walkable, 1 Not Walkable, 2+ custom. */
  @field({ type: 'int', min: 0, max: 31 }) area = 1;
}

/** Blocks agents: with `carve` it cuts its box out of the navmesh (agents re-plan), else agents steer around it. */
export class NavMeshObstacle extends Component {
  center = new Vector3(0, 0, 0);
  size = new Vector3(1, 1, 1);
  carve = true;
  /** @internal carved nodes per data. */
  _carved: { data: NavMeshData; nodes: number[] } | null = null;
  private _sig = '';

  /** @internal re-carves when it moved (called by agents' update loop through NavMeshObstacle.syncAll). */
  sync(): void {
    const t = this.gameObject.transform;
    const p = Vector3.TransformCoordinates(this.center, t.worldMatrix);
    const s = new Vector3();
    t.worldMatrix.decompose(s);
    const hx = Math.abs(this.size.x * s.x) / 2;
    const hz = Math.abs(this.size.z * s.z) / 2;
    const active = this.enabled && this.carve && this.gameObject.activeInHierarchy;
    const sig = active ? `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)},${hx.toFixed(2)},${hz.toFixed(2)},${instances.length}` : '';
    // the same place, but on a navmesh baked since: carve that one
    const stale = this._carved !== null && !instances.some((i) => i.data === this._carved!.data);
    if (sig === this._sig && !stale) return;
    this._sig = sig;
    this.uncarve();
    if (!active) return;
    for (const inst of instances) {
      const d = inst.data;
      const nodes: number[] = [];
      for (let n = 0; n < d.nodeCount; n++) {
        const x = d.nodeX(n);
        const z = d.nodeZ(n);
        if (Math.abs(x - p.x) <= hx + d.agentRadius && Math.abs(z - p.z) <= hz + d.agentRadius && Math.abs(d.y[n] - p.y) < Math.abs(this.size.y * s.y) / 2 + d.agentHeight) nodes.push(n);
      }
      for (const n of nodes) d.blocked[n]++;
      d.version++;
      this._carved = { data: d, nodes };
      break;
    }
  }
  private uncarve(): void {
    if (!this._carved) return;
    for (const n of this._carved.nodes) if (this._carved.data.blocked[n] > 0) this._carved.data.blocked[n]--;
    this._carved.data.version++;
    this._carved = null;
  }
  lateUpdate(): void {
    this.sync();
  }
  onDestroy(): void {
    this.uncarve();
  }
}

/**
 * Walks its object over the navmesh: `setDestination(p)` finds a path, the agent accelerates toward each corner, turns, brakes
 * near the end (`stoppingDistance`, auto braking), keeps its distance from other agents (simple separation), and re-plans when
 * a carving obstacle changes the navmesh.
 */
export class NavMeshAgent extends Component {
  @field({ min: 0, header: 'Steering' }) speed = 3.5;
  @field({ min: 0, label: 'Angular Speed' }) angularSpeed = 360;
  @field({ min: 0 }) acceleration = 8;
  @field({ min: 0 }) stoppingDistance = 0.1;
  autoBraking = true;
  @field({ min: 0.01, header: 'Avoidance' }) radius = 0.4;
  /** Height of the object's pivot above the navmesh. */
  baseOffset = 0;
  @field({ type: 'int', label: 'Area Mask' }) areaMask = -1;
  updateRotation = true;
  isStopped = false;
  /** Current velocity (world, read-only for scripts). */
  readonly velocity = new Vector3(0, 0, 0);

  private _path = new NavMeshPath();
  private _corner = 1;
  private _dest: Vector3 | null = null;
  private _version = -1;
  /** @internal every enabled agent (separation). */
  static readonly _all: NavMeshAgent[] = [];

  get hasPath(): boolean {
    return this._path.corners.length > 1 && this._corner < this._path.corners.length;
  }
  get path(): NavMeshPath {
    return this._path;
  }
  get destination(): Vector3 {
    return this._dest?.clone() ?? this.transform.position;
  }
  get remainingDistance(): number {
    const c = this._path.corners;
    if (!this.hasPath) return 0;
    const p = this.transform.position;
    let d = Math.hypot(c[this._corner].x - p.x, c[this._corner].z - p.z);
    for (let i = this._corner + 1; i < c.length; i++) d += Vector3.Distance(c[i], c[i - 1]);
    return d;
  }
  /** Whether the agent arrived (no path left, or within stoppingDistance). */
  get arrived(): boolean {
    return !this.hasPath || this.remainingDistance <= this.stoppingDistance;
  }
  get isOnNavMesh(): boolean {
    return NavMesh.samplePosition(this.transform.position, 1, this.areaMask).hit;
  }

  /** Plans a path to `p`; false when the destination is unreachable from here. */
  setDestination(p: Vector3): boolean {
    this._dest = p.clone();
    const ok = NavMesh.calculatePath(this.transform.position, p, this.areaMask, this._path);
    this._corner = 1;
    this._version = NavMesh._instances[0]?.data.version ?? -1;
    return ok;
  }
  resetPath(): void {
    this._path = new NavMeshPath();
    this._dest = null;
    this.velocity.set(0, 0, 0);
  }
  /** Moves to a position (snapped onto the navmesh), dropping the path. */
  warp(p: Vector3): boolean {
    const s = NavMesh.samplePosition(p, 4, this.areaMask);
    if (!s.hit) return false;
    this.transform.position = s.position.add(new Vector3(0, this.baseOffset, 0));
    this.resetPath();
    return true;
  }

  start(): void {
    NavMeshAgent._all.push(this);
  }
  onDestroy(): void {
    const i = NavMeshAgent._all.indexOf(this);
    if (i >= 0) NavMeshAgent._all.splice(i, 1);
  }

  update(): void {
    const dt = Application.deltaTime;
    if (dt <= 0) return;
    // carving changed the navmesh under the path: re-plan
    const ver = NavMesh._instances[0]?.data.version ?? -1;
    if (this._dest && ver !== this._version) this.setDestination(this._dest);
    const t = this.transform;
    const pos = t.position;
    const desired = new Vector3();
    if (this.hasPath && !this.isStopped) {
      const c = this._path.corners;
      let target = c[this._corner];
      // advance past reached corners
      while (this._corner < c.length - 1 && Math.hypot(target.x - pos.x, target.z - pos.z) < Math.max(0.05, this.radius * 0.5)) target = c[++this._corner];
      const to = new Vector3(target.x - pos.x, 0, target.z - pos.z);
      const dist = to.length();
      const remaining = this.remainingDistance;
      if (this._corner === c.length - 1 && remaining <= this.stoppingDistance) {
        this._corner = c.length; // arrived
      } else if (dist > 1e-6) {
        let sp = this.speed;
        // brake: v² = 2 a d
        if (this.autoBraking && this._corner === c.length - 1) sp = Math.min(sp, Math.sqrt(2 * this.acceleration * Math.max(0, remaining - this.stoppingDistance)) + 0.05);
        desired.copyFrom(to.scale(sp / dist));
      }
    }
    // separation from other agents
    for (const o of NavMeshAgent._all) {
      if (o === this || !o.enabled || !o.gameObject.activeInHierarchy) continue;
      const op = o.transform.position;
      const d = new Vector3(pos.x - op.x, 0, pos.z - op.z);
      const min = this.radius + o.radius;
      const l = d.length();
      if (l > 1e-4 && l < min) desired.addInPlace(d.scale(((min - l) / l) * this.speed * 2));
    }
    // acceleration limit
    const dv = desired.subtract(this.velocity);
    const maxDv = this.acceleration * dt * (desired.lengthSquared() < this.velocity.lengthSquared() ? 2 : 1);
    if (dv.length() > maxDv) dv.scaleInPlace(maxDv / dv.length());
    this.velocity.addInPlace(dv);
    if (this.velocity.lengthSquared() < 1e-8) return;
    // move on the surface (stopped by edges)
    const next = pos.add(this.velocity.scale(dt));
    const r = NavMesh.raycast(pos, next, this.areaMask);
    const p = r.hit ? r.position : NavMesh.samplePosition(next, 1, this.areaMask).position;
    t.position = new Vector3(p.x, p.y + this.baseOffset, p.z);
    if (this.updateRotation) {
      const yaw = Math.atan2(this.velocity.x, this.velocity.z);
      const cur = t.rotation;
      const want = Quaternion.RotationYawPitchRoll(yaw, 0, 0);
      const maxStep = (this.angularSpeed * Math.PI) / 180 * dt;
      const angle = 2 * Math.acos(Math.min(1, Math.abs(Quaternion.Dot(cur, want))));
      t.rotation = angle <= maxStep ? want : Quaternion.Slerp(cur, want, maxStep / angle);
    }
  }
}

Types.register(NavMeshSurface, 'NavMeshSurface', 'component', { menu: 'Navigation/NavMesh Surface', single: true, buttons: [{ label: 'Bake', method: 'bakeAsync', tooltip: 'Bake the navmesh from the scene geometry (in the background)' }, { label: 'Clear', method: 'clear' }] });
Types.register(NavMeshAgent, 'NavMeshAgent', 'component', { menu: 'Navigation/NavMesh Agent', single: true });
Types.register(NavMeshObstacle, 'NavMeshObstacle', 'component', { menu: 'Navigation/NavMesh Obstacle', single: true });
Types.register(NavMeshModifier, 'NavMeshModifier', 'component', { menu: 'Navigation/NavMesh Modifier', single: true });

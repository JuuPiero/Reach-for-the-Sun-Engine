/**
 * The navigation mesh itself, engine-free (plain numbers and typed arrays): a 2.5D heightfield like a reduced Recast. The same
 * core as PiaEngine com.pia.ai-navigation (same owner), kept in sync by hand.
 *
 * - **Bake** ({@link bakeNavMesh}): world-space triangles are rasterized into a grid of columns
 *   (cell = `cellSize` on X / Z). Each column keeps the surfaces crossing its center; an up-facing
 *   surface (slope ≤ `agentSlope`) with `agentHeight` of free space above it becomes a **node**.
 *   Nodes of neighbouring columns are **linked** when their heights differ by ≤ `agentClimb`
 *   (8 directions; diagonals only when both straight neighbours are linked: no corner cutting).
 *   Nodes closer than `agentRadius` to an edge are removed (erosion), then islands smaller than
 *   `minRegionArea`.
 * - **Queries**: nearest node / sample position, A* over the nodes (area costs, area mask,
 *   carved nodes skipped), string pulling into straight corners, raycasts along the surface,
 *   closest edge.
 */

/** 8 neighbour directions: dx, dz. Even = straight, odd = diagonal. */
export const DIRS: readonly (readonly [number, number])[] = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
];

/** Area 1 = Not Walkable (Unity's built-in areas: 0 Walkable, 1 Not Walkable, 2 Jump). */
export const NOT_WALKABLE = 1;

export interface BakeSettings {
  cellSize: number;
  agentRadius: number;
  agentHeight: number;
  /** Max slope in degrees. */
  agentSlope: number;
  /** Max step height. */
  agentClimb: number;
  /** Islands smaller than this (m²) are dropped. */
  minRegionArea: number;
  /** Optional bake volume (world AABB); otherwise the triangles' bounds. */
  bounds?: { min: [number, number, number]; max: [number, number, number] };
}

/** Input of a bake: triangles (9 floats each, world space) and an area per triangle. */
export interface BakeInput {
  positions: Float32Array | number[];
  /** Area per triangle (0 walkable, 1 not walkable, 2+ user areas). */
  areas: Uint8Array | number[];
}

/** Baked navigation data (serialized into the NavMeshSurface). */
export class NavMeshData {
  originX = 0;
  originZ = 0;
  cellSize = 0.25;
  width = 0;
  depth = 0;
  agentRadius = 0.5;
  agentHeight = 2;
  agentClimb = 0.4;
  agentSlope = 45;
  /** Node index range of column (x, z) = [colStart[i], colStart[i + 1]), i = x + z * width. */
  colStart = new Uint32Array(1);
  /** Height of each node. */
  y = new Float32Array(0);
  area = new Uint8Array(0);
  /** 8 neighbour node indices per node (-1 = none). */
  links = new Int32Array(0);
  /** Column index of each node. */
  col = new Uint32Array(0);
  /** Carving: > 0 = blocked by that many obstacles (runtime only, not serialized). */
  blocked = new Uint16Array(0);
  /** Bumped whenever carving changes (agents re-check their paths). */
  version = 0;

  get nodeCount(): number {
    return this.y.length;
  }

  /** World X / Z of a node's column center. */
  nodeX(n: number): number {
    return this.originX + ((this.col[n] % this.width) + 0.5) * this.cellSize;
  }
  nodeZ(n: number): number {
    return this.originZ + (Math.floor(this.col[n] / this.width) + 0.5) * this.cellSize;
  }

  /** The column under a world X / Z (-1 outside). */
  columnAt(x: number, z: number): number {
    const cx = Math.floor((x - this.originX) / this.cellSize);
    const cz = Math.floor((z - this.originZ) / this.cellSize);
    if (cx < 0 || cz < 0 || cx >= this.width || cz >= this.depth) return -1;
    return cx + cz * this.width;
  }

  /** Node of a column best matching height `y` (a surface at most `above` higher / `below` lower). */
  nodeInColumn(c: number, y: number, above: number, below: number): number {
    if (c < 0) return -1;
    let best = -1;
    let bestD = Infinity;
    for (let n = this.colStart[c]; n < this.colStart[c + 1]; n++) {
      const d = this.y[n] - y;
      if (d > above || d < -below) continue;
      const ad = Math.abs(d);
      if (ad < bestD) {
        bestD = ad;
        best = n;
      }
    }
    return best;
  }

  /** Surface height at (x, z) on node n, interpolated with its straight neighbours (slopes). */
  heightAt(n: number, x: number, z: number): number {
    const fx = (x - this.nodeX(n)) / this.cellSize;
    const fz = (z - this.nodeZ(n)) / this.cellSize;
    let h = this.y[n];
    const nx = this.links[n * 8 + (fx >= 0 ? 0 : 4)];
    if (nx >= 0) h += (this.y[nx] - this.y[n]) * Math.abs(fx);
    const nz = this.links[n * 8 + (fz >= 0 ? 2 : 6)];
    if (nz >= 0) h += (this.y[nz] - this.y[n]) * Math.abs(fz);
    return h;
  }

  /** Serialized form (compact, base64 typed arrays). */
  toJSON(): object {
    return {
      v: 1,
      origin: [this.originX, this.originZ],
      cell: this.cellSize,
      size: [this.width, this.depth],
      agent: [this.agentRadius, this.agentHeight, this.agentClimb, this.agentSlope],
      // nodes per column (1 byte: at most 255 layers), not the 4-byte starts
      counts: b64(Uint8Array.from({ length: this.width * this.depth }, (_, c) => Math.min(255, this.colStart[c + 1] - this.colStart[c]))),
      y: b64(this.y),
      area: b64(this.area),
    };
  }

  static fromJSON(j: any): NavMeshData | null {
    if (!j || j.v !== 1) return null;
    const d = new NavMeshData();
    [d.originX, d.originZ] = j.origin;
    d.cellSize = j.cell;
    [d.width, d.depth] = j.size;
    [d.agentRadius, d.agentHeight, d.agentClimb, d.agentSlope] = j.agent;
    const counts = new Uint8Array(unb64(j.counts));
    d.colStart = new Uint32Array(counts.length + 1);
    for (let c = 0; c < counts.length; c++) d.colStart[c + 1] = d.colStart[c] + counts[c];
    d.y = new Float32Array(unb64(j.y));
    d.area = new Uint8Array(unb64(j.area));
    d.finish();
    return d;
  }

  /** Columns of nodes, links and carving arrays from colStart / y. */
  finish(): void {
    const n = this.y.length;
    this.col = new Uint32Array(n);
    for (let c = 0; c < this.width * this.depth; c++) for (let i = this.colStart[c]; i < this.colStart[c + 1]; i++) this.col[i] = c;
    this.blocked = new Uint16Array(n);
    this.links = new Int32Array(n * 8).fill(-1);
    const climb = this.agentClimb + 1e-4;
    for (let i = 0; i < n; i++) {
      const c = this.col[i];
      const cx = c % this.width;
      const cz = (c - cx) / this.width;
      for (let d = 0; d < 8; d += 2) {
        const [dx, dz] = DIRS[d];
        const x = cx + dx, z = cz + dz;
        if (x < 0 || z < 0 || x >= this.width || z >= this.depth) continue;
        this.links[i * 8 + d] = this.nodeInColumn(x + z * this.width, this.y[i], climb, climb);
      }
    }
    // diagonals: both straight routes must exist and agree (no cutting corners)
    for (let i = 0; i < n; i++) {
      for (let d = 1; d < 8; d += 2) {
        const a = this.links[i * 8 + d - 1];
        const b = this.links[i * 8 + ((d + 1) & 7)];
        if (a < 0 || b < 0) continue;
        const viaA = this.links[a * 8 + ((d + 1) & 7)];
        const viaB = this.links[b * 8 + d - 1];
        if (viaA >= 0 && viaA === viaB) this.links[i * 8 + d] = viaA;
      }
    }
  }
}

function b64(a: ArrayBufferView): string {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s: string): ArrayBuffer {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

// ------------------------------------------------------------------ bake

/** Max grid columns per side (memory / time guard). */
const MAX_CELLS = 2048;

/** Bakes triangles into navigation data. */
export function bakeNavMesh(input: BakeInput, s: BakeSettings): NavMeshData {
  const pos = input.positions;
  const triCount = Math.floor(pos.length / 9);
  // bounds
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  if (s.bounds) {
    min = [...s.bounds.min];
    max = [...s.bounds.max];
  } else {
    for (let i = 0; i < triCount * 3; i++) for (let k = 0; k < 3; k++) {
      const v = pos[i * 3 + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  const d = new NavMeshData();
  let cell = Math.max(0.01, s.cellSize);
  if (!isFinite(min[0])) {
    d.finish();
    return d;
  }
  while ((max[0] - min[0]) / cell > MAX_CELLS || (max[2] - min[2]) / cell > MAX_CELLS) cell *= 2;
  d.cellSize = cell;
  d.originX = min[0];
  d.originZ = min[2];
  d.width = Math.max(1, Math.ceil((max[0] - min[0]) / cell));
  d.depth = Math.max(1, Math.ceil((max[2] - min[2]) / cell));
  d.agentRadius = s.agentRadius;
  d.agentHeight = s.agentHeight;
  d.agentClimb = s.agentClimb;
  d.agentSlope = s.agentSlope;
  const W = d.width, D = d.depth;

  // 1. rasterize: surfaces per column (height, walkable area or 255 = solid / not walkable)
  const spans: number[][] = new Array(W * D);
  for (let c = 0; c < spans.length; c++) spans[c] = [];
  const minUp = Math.cos((Math.min(89.9, Math.max(0, s.agentSlope)) * Math.PI) / 180);
  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    const ax = pos[o], ay = pos[o + 1], az = pos[o + 2];
    const bx = pos[o + 3], by = pos[o + 4], bz = pos[o + 5];
    const cx = pos[o + 6], cy = pos[o + 7], cz = pos[o + 8];
    // normal
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-12) continue;
    nx /= nl; ny /= nl; nz /= nl;
    const area = input.areas[t] ?? 0;
    const walkable = area !== NOT_WALKABLE && Math.abs(ny) >= minUp && ny > 0;
    // 255 = solid top / steep face, 254 = underside (solid starts going up)
    const tag = walkable ? area : ny < 0 ? 254 : 255;
    // projected area (XZ) — vertical faces cover no column center
    const det = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (Math.abs(det) < 1e-12) continue;
    const x0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - d.originX) / cell - 0.5));
    const x1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx, cx) - d.originX) / cell - 0.5));
    const z0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - d.originZ) / cell - 0.5));
    const z1 = Math.min(D - 1, Math.ceil((Math.max(az, bz, cz) - d.originZ) / cell - 0.5));
    for (let gz = z0; gz <= z1; gz++) {
      const pz = d.originZ + (gz + 0.5) * cell;
      for (let gx = x0; gx <= x1; gx++) {
        const px = d.originX + (gx + 0.5) * cell;
        // barycentric in XZ
        const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / ((bz - cz) * (ax - cx) + (cx - bx) * (az - cz));
        const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / ((bz - cz) * (ax - cx) + (cx - bx) * (az - cz));
        const l3 = 1 - l1 - l2;
        const e = -1e-6;
        if (l1 < e || l2 < e || l3 < e) continue;
        const h = l1 * ay + l2 * by + l3 * cy;
        spans[gx + gz * W].push(h, tag);
      }
    }
  }

  // 2. nodes: walkable surfaces with headroom (nothing in (h + eps, h + agentHeight))
  const colNodes: { y: number; area: number }[][] = new Array(W * D);
  const idx: number[] = [];
  const eps = Math.min(0.05, s.agentClimb * 0.5 + 1e-3);
  for (let c = 0; c < W * D; c++) {
    const list = spans[c];
    const out: { y: number; area: number }[] = [];
    // sort pairs by height (stable insertion sort: a few surfaces per column, no closures in this loop)
    const count = list.length / 2;
    for (let i = 0; i < count; i++) {
      let k = i;
      for (; k > 0 && list[idx[k - 1] * 2] > list[i * 2]; k--) idx[k] = idx[k - 1];
      idx[k] = i;
    }
    for (let k = 0; k < count; k++) {
      const h = list[idx[k] * 2];
      const tag = list[idx[k] * 2 + 1];
      if (tag >= 254) continue;
      // headroom: no surface in (h + eps, h + agentHeight), and no solid starting right at h
      // (the underside of a box standing on the floor: the floor under it is inside the box)
      let free = true;
      for (let m = 0; m < count && free; m++) {
        if (m === k) continue;
        const hm = list[idx[m] * 2];
        const tm = list[idx[m] * 2 + 1];
        if (hm >= h + s.agentHeight) continue;
        if (tm === 254 ? hm >= h - 0.01 : hm > h + eps) free = false;
      }
      if (!free) continue;
      // merge coincident walkable layers
      if (out.length && Math.abs(out[out.length - 1].y - h) <= eps) {
        out[out.length - 1].y = Math.max(out[out.length - 1].y, h);
        continue;
      }
      out.push({ y: h, area: tag });
    }
    colNodes[c] = out;
  }
  fillNodes(d, colNodes);

  // 3. erode by the agent radius (distance to the nearest edge, in cells)
  const r = s.agentRadius / cell;
  if (r > 0) {
    const n = d.nodeCount;
    const dist = new Float32Array(n).fill(Infinity);
    const queue: number[] = [];
    for (let i = 0; i < n; i++) {
      let straight = 0;
      for (let k = 0; k < 8; k += 2) if (d.links[i * 8 + k] >= 0) straight++;
      if (straight < 4) {
        dist[i] = 0;
        queue.push(i);
      }
    }
    // Dijkstra-lite (two passes of relaxation are enough on grids; iterate until stable)
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      for (let k = 0; k < 8; k++) {
        const j = d.links[i * 8 + k];
        if (j < 0) continue;
        const nd = dist[i] + (k & 1 ? Math.SQRT2 : 1);
        if (nd < dist[j] - 1e-6) {
          dist[j] = nd;
          queue.push(j);
        }
      }
    }
    const keep = new Uint8Array(n);
    // the edge node's center lies half a cell inside the edge
    for (let i = 0; i < n; i++) keep[i] = dist[i] + 0.5 >= r - 1e-4 ? 1 : 0;
    rebuild(d, keep);
  }

  // 4. drop small islands
  if (s.minRegionArea > 0) {
    const n = d.nodeCount;
    const region = new Int32Array(n).fill(-1);
    const keep = new Uint8Array(n);
    const minCells = s.minRegionArea / (cell * cell);
    for (let i = 0; i < n; i++) {
      if (region[i] >= 0) continue;
      const stack = [i];
      const members: number[] = [];
      region[i] = i;
      while (stack.length) {
        const a = stack.pop()!;
        members.push(a);
        for (let k = 0; k < 8; k += 2) {
          const b = d.links[a * 8 + k];
          if (b >= 0 && region[b] < 0) {
            region[b] = i;
            stack.push(b);
          }
        }
      }
      if (members.length >= minCells) for (const m of members) keep[m] = 1;
    }
    rebuild(d, keep);
  }
  return d;
}

function fillNodes(d: NavMeshData, cols: { y: number; area: number }[][]): void {
  let total = 0;
  for (const c of cols) total += c.length;
  d.colStart = new Uint32Array(cols.length + 1);
  d.y = new Float32Array(total);
  d.area = new Uint8Array(total);
  let n = 0;
  for (let c = 0; c < cols.length; c++) {
    d.colStart[c] = n;
    for (const node of cols[c]) {
      d.y[n] = node.y;
      d.area[n] = node.area;
      n++;
    }
  }
  d.colStart[cols.length] = n;
  d.finish();
}

function rebuild(d: NavMeshData, keep: Uint8Array): void {
  const cols: { y: number; area: number }[][] = [];
  for (let c = 0; c < d.width * d.depth; c++) {
    const list: { y: number; area: number }[] = [];
    for (let i = d.colStart[c]; i < d.colStart[c + 1]; i++) if (keep[i]) list.push({ y: d.y[i], area: d.area[i] });
    cols.push(list);
  }
  fillNodes(d, cols);
}

// ------------------------------------------------------------------ queries

/** Filter of path queries: which areas may be crossed, at what cost. */
export interface QueryFilter {
  areaMask: number;
  /** Cost multiplier per area (index = area). */
  costs: ArrayLike<number>;
}

export const DEFAULT_COSTS: number[] = Array.from({ length: 32 }, () => 1);

function passable(d: NavMeshData, n: number, f: QueryFilter): boolean {
  return d.blocked[n] === 0 && ((f.areaMask >>> d.area[n]) & 1) === 1;
}

/** Nearest node to a point within `maxDistance` (3D), searching rings of columns. */
export function nearestNode(d: NavMeshData, x: number, y: number, z: number, maxDistance: number, f?: QueryFilter): number {
  if (!d.nodeCount) return -1;
  const cx = Math.floor((x - d.originX) / d.cellSize);
  const cz = Math.floor((z - d.originZ) / d.cellSize);
  const rings = Math.ceil(maxDistance / d.cellSize) + 1;
  let best = -1;
  let bestD = maxDistance * maxDistance;
  for (let r = 0; r <= rings; r++) {
    // a ring can't beat the best once its closest point is farther
    const ringMin = Math.max(0, r - 1) * d.cellSize;
    if (best >= 0 && ringMin * ringMin > bestD) break;
    for (let gz = cz - r; gz <= cz + r; gz++) {
      for (let gx = cx - r; gx <= cx + r; gx++) {
        if (Math.max(Math.abs(gx - cx), Math.abs(gz - cz)) !== r) continue;
        if (gx < 0 || gz < 0 || gx >= d.width || gz >= d.depth) continue;
        const c = gx + gz * d.width;
        for (let n = d.colStart[c]; n < d.colStart[c + 1]; n++) {
          if (f && !passable(d, n, f)) continue;
          // distance to the cell (x / z clamped into it) and the surface
          const px = Math.min(Math.max(x, d.originX + gx * d.cellSize), d.originX + (gx + 1) * d.cellSize);
          const pz = Math.min(Math.max(z, d.originZ + gz * d.cellSize), d.originZ + (gz + 1) * d.cellSize);
          const dd = (px - x) ** 2 + (d.y[n] - y) ** 2 + (pz - z) ** 2;
          if (dd <= bestD) {
            bestD = dd;
            best = n;
          }
        }
      }
    }
  }
  return best;
}

/** A point on node n closest to (x, z) (inside its cell), with the interpolated height. */
export function pointOnNode(d: NavMeshData, n: number, x: number, z: number): [number, number, number] {
  const h = d.cellSize * 0.5 - 1e-4;
  const nx = d.nodeX(n), nz = d.nodeZ(n);
  const px = Math.min(Math.max(x, nx - h), nx + h);
  const pz = Math.min(Math.max(z, nz - h), nz + h);
  return [px, d.heightAt(n, px, pz), pz];
}

export enum PathStatus {
  Complete = 0,
  Partial = 1,
  Invalid = 2,
}

/** A* from node a to node b. Returns the node chain and whether b was reached (else the chain ends at the closest node found). */
export function findNodePath(d: NavMeshData, a: number, b: number, f: QueryFilter, maxIterations = 200000): { nodes: number[]; status: PathStatus } {
  if (a < 0 || b < 0) return { nodes: [], status: PathStatus.Invalid };
  const n = d.nodeCount;
  const g = new Float32Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const bx = d.nodeX(b), bz = d.nodeZ(b), by = d.y[b];
  const hcost = (i: number) => {
    const dx = Math.abs(d.nodeX(i) - bx) / d.cellSize, dz = Math.abs(d.nodeZ(i) - bz) / d.cellSize;
    // octile distance in cells (admissible with a minimum area cost of 1)
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz) + Math.abs(d.y[i] - by) / d.cellSize;
  };
  const heap = new MinHeap();
  g[a] = 0;
  heap.push(a, hcost(a));
  let closest = a;
  let closestH = hcost(a);
  let iter = 0;
  while (heap.size && iter++ < maxIterations) {
    const i = heap.pop();
    if (closed[i]) continue;
    closed[i] = 1;
    if (i === b) break;
    const hi = hcost(i);
    if (hi < closestH) {
      closestH = hi;
      closest = i;
    }
    for (let k = 0; k < 8; k++) {
      const j = d.links[i * 8 + k];
      if (j < 0 || closed[j] || !passable(d, j, f)) continue;
      // a blocked straight neighbour also blocks the diagonal through that corner
      if (k & 1) {
        const s1 = d.links[i * 8 + k - 1], s2 = d.links[i * 8 + ((k + 1) & 7)];
        if (s1 < 0 || s2 < 0 || !passable(d, s1, f) || !passable(d, s2, f)) continue;
      }
      const step = (k & 1 ? Math.SQRT2 : 1) + Math.abs(d.y[j] - d.y[i]) / d.cellSize;
      const cost = (f.costs[d.area[j]] ?? 1) * step;
      const ng = g[i] + cost;
      if (ng < g[j]) {
        g[j] = ng;
        from[j] = i;
        heap.push(j, ng + hcost(j));
      }
    }
  }
  const end = closed[b] ? b : closest;
  const nodes: number[] = [];
  for (let i = end; i >= 0; i = from[i]) nodes.push(i);
  nodes.reverse();
  return { nodes, status: end === b ? PathStatus.Complete : PathStatus.Partial };
}

class MinHeap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size(): number {
    return this.ids.length;
  }
  push(id: number, key: number): void {
    const ids = this.ids, keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p];
      keys[i] = keys[p];
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }
  pop(): number {
    const ids = this.ids, keys = this.keys;
    const top = ids[0];
    const lastId = ids.pop()!, lastKey = keys.pop()!;
    if (ids.length) {
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        let mk = lastKey;
        if (l < ids.length && keys[l] < mk) {
          m = l;
          mk = keys[l];
        }
        if (r < ids.length && keys[r] < mk) m = r;
        if (m === i) break;
        ids[i] = ids[m];
        keys[i] = keys[m];
        i = m;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}

/**
 * Walks the surface from node `a` at (ax, az) toward (bx, bz). Returns the node reached and how far
 * along (0..1) the walk got before leaving the walkable surface (1 = reached).
 */
export function walk(d: NavMeshData, a: number, ax: number, az: number, bx: number, bz: number, f: QueryFilter): { node: number; t: number } {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 1e-9) return { node: a, t: 1 };
  const steps = Math.max(1, Math.ceil(len / (d.cellSize * 0.25)));
  let node = a;
  let col = d.col[a];
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const c = d.columnAt(ax + (bx - ax) * t, az + (bz - az) * t);
    if (c === col) continue;
    if (c < 0) return { node, t: (s - 1) / steps };
    // the step into column c must follow a link (diagonals: both corners open)
    const cx = c % d.width, cz = (c - cx) / d.width;
    const ox = col % d.width, oz = (col - ox) / d.width;
    const dx = cx - ox, dz = cz - oz;
    let next = -1;
    if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
      const k = DIRS.findIndex(([x, z]) => x === dx && z === dz);
      next = d.links[node * 8 + k];
      if (next >= 0 && k & 1) {
        const s1 = d.links[node * 8 + k - 1], s2 = d.links[node * 8 + ((k + 1) & 7)];
        if (s1 < 0 || s2 < 0 || !passable(d, s1, f) || !passable(d, s2, f)) next = -1;
      }
    }
    if (next < 0 || !passable(d, next, f)) return { node, t: (s - 1) / steps };
    node = next;
    col = c;
  }
  return { node, t: 1 };
}

/** Straight corners through a node chain (string pulling with surface line-of-sight tests). */
export function stringPull(d: NavMeshData, nodes: number[], start: [number, number, number], end: [number, number, number], f: QueryFilter): [number, number, number][] {
  const corners: [number, number, number][] = [start];
  if (nodes.length === 0) return corners;
  let cur = 0;
  let cx = start[0], cz = start[2];
  const target = (i: number): [number, number] => (i === nodes.length - 1 ? [end[0], end[2]] : [d.nodeX(nodes[i]), d.nodeZ(nodes[i])]);
  while (cur < nodes.length - 1) {
    // the farthest node visible from the current corner
    let far = cur + 1;
    for (let j = nodes.length - 1; j > cur + 1; j--) {
      const [tx, tz] = target(j);
      const w = walk(d, nodes[cur], cx, cz, tx, tz, f);
      if (w.t >= 1 && w.node === nodes[j]) {
        far = j;
        break;
      }
    }
    const [tx, tz] = target(far);
    cur = far;
    cx = tx;
    cz = tz;
    if (far === nodes.length - 1) break;
    corners.push([tx, d.heightAt(nodes[far], tx, tz), tz]);
  }
  corners.push(end);
  // drop a duplicate start (start == end in one cell)
  if (corners.length === 2 && Math.hypot(end[0] - start[0], end[2] - start[2]) < 1e-6) corners.pop();
  return corners;
}

/** Distance and point of the closest edge (a side of a node without a straight link) near node a. */
export function closestEdge(d: NavMeshData, a: number, x: number, z: number, f: QueryFilter): { node: number; point: [number, number, number]; normal: [number, number, number]; distance: number } | null {
  if (a < 0) return null;
  // BFS outward until edges are found, keep the nearest
  const seen = new Set<number>([a]);
  let frontier = [a];
  let best: { node: number; point: [number, number, number]; normal: [number, number, number]; distance: number } | null = null;
  for (let ring = 0; ring < 256 && frontier.length; ring++) {
    const next: number[] = [];
    for (const n of frontier) {
      const nx = d.nodeX(n), nz = d.nodeZ(n), h = d.cellSize / 2;
      for (let k = 0; k < 8; k += 2) {
        const j = d.links[n * 8 + k];
        if (j >= 0 && passable(d, j, f)) {
          if (!seen.has(j)) {
            seen.add(j);
            next.push(j);
          }
          continue;
        }
        // edge on side k: the segment of the cell border
        const [dx, dz] = DIRS[k];
        let px: number, pz: number;
        if (dx !== 0) {
          px = nx + dx * h;
          pz = Math.min(Math.max(z, nz - h), nz + h);
        } else {
          pz = nz + dz * h;
          px = Math.min(Math.max(x, nx - h), nx + h);
        }
        const dist = Math.hypot(px - x, pz - z);
        if (!best || dist < best.distance) best = { node: n, point: [px, d.heightAt(n, px, pz), pz], normal: [-dx, 0, -dz], distance: dist };
      }
    }
    const found = best as { distance: number } | null;
    if (found && found.distance < (ring + 0.5) * d.cellSize) break;
    frontier = next;
  }
  return best;
}

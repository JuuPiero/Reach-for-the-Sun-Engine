// What a background bake runs, in bake.worker.ts or — where no worker can start (Node, playable builds) — on the calling thread.
// Engine-free like navmeshCore.ts: the worker must not pull in @rs/core.
import { NavMeshData, bakeNavMesh, type BakeInput, type BakeSettings } from './navmeshCore';

export interface BakeJobInput {
  input: BakeInput;
  settings: BakeSettings;
}
export interface BakeJobOutput {
  data: NavMeshData;
  /** its serialized form (NavMeshSurface.bakedData) */
  json: string;
}

export function runBakeJob({ input, settings }: BakeJobInput): BakeJobOutput {
  const data = bakeNavMesh(input, settings);
  return { data, json: JSON.stringify(data.toJSON()) };
}

/** The buffers handed over instead of copied. */
export function bakeBuffers({ data }: BakeJobOutput): Transferable[] {
  return [data.colStart, data.y, data.area, data.links, data.col, data.blocked].map((a) => a.buffer as ArrayBuffer);
}

/** A structured clone loses the class. */
export function reviveNavMeshData(d: NavMeshData): NavMeshData {
  return d instanceof NavMeshData ? d : Object.assign(new NavMeshData(), d);
}

// The page's side of bake.worker.ts: one worker for every background bake, closed after 10 idle seconds.
import { runBakeJob, type BakeJobInput, type BakeJobOutput } from './bakeJob';

/** Written literally: Vite finds the worker file by it; playable builds (one HTML file) replace it by null (rsProjectPlugin.ts). */
let create: (() => Worker) | null = () => new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' });

interface Waiting {
  job: BakeJobInput;
  resolve(out: BakeJobOutput): void;
  reject(e: unknown): void;
}
const waiting = new Map<number, Waiting>();
let worker: Worker | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let nextId = 1;

function stop(): void {
  clearTimeout(idle);
  worker?.terminate();
  worker = null;
}

const here = async (job: BakeJobInput): Promise<BakeJobOutput> => runBakeJob(job);

/** No worker here (blocked, its file missing, or it threw): what waits and everything later is baked on this thread. */
function fail(): void {
  create = null;
  stop();
  const jobs = [...waiting.values()];
  waiting.clear();
  for (const w of jobs) here(w.job).then(w.resolve, w.reject);
}

export function bakeInBackground(job: BakeJobInput): Promise<BakeJobOutput> {
  if (!create || typeof Worker === 'undefined') return here(job);
  clearTimeout(idle);
  try {
    if (!worker) {
      worker = create();
      worker.onmessage = (e: MessageEvent<{ id: number; out: BakeJobOutput }>) => {
        const w = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        if (!waiting.size) idle = setTimeout(stop, 10_000);
        w?.resolve(e.data.out);
      };
      worker.onerror = (e) => {
        e.preventDefault();
        fail();
      };
    }
    const id = nextId++;
    const w = worker;
    return new Promise((resolve, reject) => {
      waiting.set(id, { job, resolve, reject });
      w.postMessage({ id, job });
    });
  } catch {
    fail();
    return here(job);
  }
}

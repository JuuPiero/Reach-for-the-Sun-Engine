import { bakeBuffers, runBakeJob, type BakeJobInput } from './bakeJob';

// a worker only: a page importing this file keeps its own onmessage
if (typeof document === 'undefined') {
  const port = self as unknown as { onmessage: (e: MessageEvent<{ id: number; job: BakeJobInput }>) => void; postMessage(m: unknown, transfer: Transferable[]): void };
  port.onmessage = ({ data: { id, job } }) => {
    const out = runBakeJob(job);
    port.postMessage({ id, out }, bakeBuffers(out));
  };
}

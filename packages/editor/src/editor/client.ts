/** Calls to the editor's dev server (packages/editor/server/projectApi.ts). */
import type { ProjectSettingsJson } from '@rs/core';
export interface FileEntry {
  path: string;
  dir: boolean;
  size: number;
  mtime: number;
}

async function json<T>(r: Response): Promise<T> {
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

const q = (p: string) => encodeURIComponent(p);

export const api = {
  files: async () => (await json<{ files: FileEntry[] }>(await fetch('/__rs/api/files'))).files,
  project: async () => json<ProjectSettingsJson & { name: string; startScene: string; root: string }>(await fetch('/__rs/api/project')),
  readText: async (path: string) => {
    const r = await fetch('/project/' + path.split('/').map(encodeURIComponent).join('/'), { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
    return r.text();
  },
  write: async (path: string, content: string | Blob) => json(await fetch(`/__rs/api/file?path=${q(path)}`, { method: 'PUT', body: content })),
  writeJson: async (path: string, data: unknown) => api.write(path, JSON.stringify(data, null, 2) + '\n'),
  mkdir: async (path: string) => json(await fetch(`/__rs/api/mkdir?path=${q(path)}`, { method: 'POST' })),
  remove: async (path: string) => json(await fetch(`/__rs/api/delete?path=${q(path)}`, { method: 'POST' })),
  rename: async (from: string, to: string) => json(await fetch('/__rs/api/rename', { method: 'POST', body: JSON.stringify({ from, to }) })),
  /** Package of these files / folders + their dependencies: the gzip bytes and the file list. */
  exportPackage: async (paths: string[]) => {
    const r = await fetch('/__rs/api/package/export', { method: 'POST', body: JSON.stringify({ paths }) });
    if (!r.ok) throw new Error(`export: HTTP ${r.status}`);
    return { blob: await r.blob(), files: JSON.parse(decodeURIComponent(r.headers.get('X-Rs-Files') ?? '%5B%5D')) as string[] };
  },
  importPackage: async (data: Blob, apply: boolean, overwrite = false) =>
    (await json<{ files: { path: string; status: 'new' | 'same' | 'conflict' | 'overwritten' }[] }>(await fetch(`/__rs/api/package/import?apply=${apply ? 1 : 0}&overwrite=${overwrite ? 1 : 0}`, { method: 'POST', body: data }))).files,
  build: async () => json<{ ok: boolean; outDir: string; files: { file: string; bytes: number }[]; ms: number; report: string; modules: string[]; stripped: string[]; excludedFiles: number }>(await fetch('/__rs/api/build', { method: 'POST' })),
};

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { listAssetFiles, toPosix } from '../../runtime/vite/project';

/**
 * `.rspackage` (Assets ▸ Export / Import Package, like .unitypackage): gzip of `{ format: 1, kind: 'rspackage', files:
 * [{ path, data }] }` (data = base64). Export takes files / folders and follows their references: `Assets/...` strings in JSON
 * and scripts, relative imports of scripts (`./X` → `X.ts`), glTF buffer / image URIs — so a prefab comes with its materials,
 * textures, scripts and UserData. Import writes files at the same project paths (references are paths): new and identical files
 * are fine, a different existing file is a conflict (kept unless `overwrite`).
 */
export interface PackageFile {
  path: string;
  data: string;
}

export function collectPackage(root: string, roots: string[]): string[] {
  const all = new Set(listAssetFiles(root));
  const out = new Set<string>();
  const queue: string[] = [];
  const add = (p: string) => {
    const n = p.replace(/\\/g, '/');
    if (out.has(n)) return;
    if (all.has(n)) {
      out.add(n);
      queue.push(n);
      return;
    }
    // a folder: everything below it
    for (const f of all) if (f.startsWith(n.endsWith('/') ? n : `${n}/`)) add(f);
  };
  // component / UserData types used by scenes and prefabs live in scripts found by their exported class names
  const scriptOf = new Map<string, string>();
  for (const f of all)
    if (f.endsWith('.ts')) for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/export\s+(?:abstract\s+)?class\s+(\w+)/g)) scriptOf.set(m[1], f);
  roots.forEach(add);
  while (queue.length) {
    const p = queue.shift()!;
    if (!/\.(json|ts|gltf)$/i.test(p)) continue;
    const text = fs.readFileSync(path.join(root, p), 'utf8');
    for (const m of text.matchAll(/["'`](Assets\/[^"'`$\n]+)["'`]/g)) if (all.has(m[1])) add(m[1]);
    if (p.endsWith('.json')) for (const m of text.matchAll(/"type"\s*:\s*"(\w+)"/g)) if (scriptOf.has(m[1])) add(scriptOf.get(m[1])!);
    if (p.endsWith('.ts'))
      for (const m of text.matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(p), m[1]));
        for (const c of [target, `${target}.ts`]) if (all.has(c)) add(c);
      }
    if (p.endsWith('.gltf'))
      for (const m of text.matchAll(/"uri"\s*:\s*"([^"]+)"/g))
        if (!m[1].startsWith('data:')) add(path.posix.normalize(path.posix.join(path.posix.dirname(p), decodeURIComponent(m[1]))));
  }
  return [...out].sort();
}

export function writePackage(root: string, files: string[]): Buffer {
  const pkg = { format: 1, kind: 'rspackage', files: files.map((p) => ({ path: p, data: fs.readFileSync(path.join(root, p)).toString('base64') })) };
  return zlib.gzipSync(Buffer.from(JSON.stringify(pkg)));
}

export function readPackage(buf: Buffer): PackageFile[] {
  const j = JSON.parse(zlib.gunzipSync(buf).toString('utf8')) as { kind?: string; files?: PackageFile[] };
  if (j.kind !== 'rspackage' || !Array.isArray(j.files)) throw new Error('not an .rspackage');
  return j.files.filter((f) => typeof f.path === 'string' && typeof f.data === 'string');
}

/** Status of each file of a package against the project; with `apply`, writes them (conflicts only with `overwrite`). */
export function importPackage(root: string, files: PackageFile[], apply: boolean, overwrite: boolean): { path: string; status: 'new' | 'same' | 'conflict' | 'overwritten' }[] {
  const out: { path: string; status: 'new' | 'same' | 'conflict' | 'overwritten' }[] = [];
  for (const f of files) {
    const rel = toPosix(path.normalize(f.path));
    if (!rel.startsWith('Assets/') || rel.includes('..')) continue;
    const abs = path.join(root, rel);
    const data = Buffer.from(f.data, 'base64');
    let status: 'new' | 'same' | 'conflict' | 'overwritten' = 'new';
    if (fs.existsSync(abs)) status = fs.readFileSync(abs).equals(data) ? 'same' : overwrite ? 'overwritten' : 'conflict';
    if (apply && (status === 'new' || status === 'overwritten')) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, data);
    }
    out.push({ path: rel, status });
  }
  return out;
}

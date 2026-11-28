import fs from 'node:fs';
import path from 'node:path';
import type { InlineConfig } from 'vite';
import { formatBuildPlan, makeBuildPlan, type BuildPlan } from './buildPlan';
import { readProject } from './project';
import { rsProjectPlugin } from './rsProjectPlugin';

export type BuildTarget = 'web' | 'playable';

/**
 * Vite config of a game build: packages/runtime/index.html + the project's scripts → `<project>/Build/Web` (or
 * `Build/Playable` for the single-file target: one JS bundle, Rapier's WASM kept inline).
 */
export function gameBuildConfig(o: { projectRoot: string; engineRoot: string; outDir?: string; plan?: BuildPlan; report?: { code: Map<string, number> }; target?: BuildTarget }): InlineConfig {
  const runtimeDir = path.join(o.engineRoot, 'packages', 'runtime');
  const playable = o.target === 'playable';
  return {
    configFile: false,
    root: runtimeDir,
    base: './',
    logLevel: 'warn',
    plugins: [rsProjectPlugin({ projectRoot: o.projectRoot, engineRoot: o.engineRoot, mode: 'game', plan: o.plan, report: o.report, target: o.target })],
    build: {
      outDir: o.outDir ?? path.join(o.projectRoot, 'Build', playable ? 'Playable' : 'Web'),
      emptyOutDir: true,
      assetsDir: '_rs',
      target: 'es2022',
      chunkSizeWarningLimit: 100_000,
      ...(playable ? { modulePreload: false, cssCodeSplit: false, assetsInlineLimit: 100_000_000, rollupOptions: { output: { inlineDynamicImports: true } } } : {}),
    },
  };
}

export interface BuildResult {
  outDir: string;
  files: { file: string; bytes: number }[];
  plan: BuildPlan;
  /** Build report text (also written to `<project>/Build/build-report.txt`). */
  report: string;
}

const MIME: Record<string, string> = {
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

/**
 * Playable target: folds the build into ONE html file (ad networks, sharing by mail): the JS bundle inlined as a module script,
 * every shipped project file embedded as base64 (`window.__RS_ASSETS`, turned into blob URLs by main.ts through Assets.resolver).
 */
function foldPlayable(projectRoot: string, outDir: string, plan: BuildPlan): string {
  let html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  const assets: Record<string, [string, string]> = {};
  for (const rel of plan.files) assets[rel] = [MIME[path.extname(rel).toLowerCase()] ?? 'application/octet-stream', fs.readFileSync(path.join(projectRoot, rel)).toString('base64')];
  // module scripts → inline (one chunk with inlineDynamicImports)
  html = html.replace(/<script type="module" crossorigin src="\.\/([^"]+)"><\/script>/g, (_m, src: string) => {
    const js = fs.readFileSync(path.join(outDir, src), 'utf8').replace(/<\/script/gi, '<\\/script');
    return `<script type="module">${js}</script>`;
  });
  html = html.replace(/<link rel="stylesheet" crossorigin href="\.\/([^"]+)">/g, (_m, href: string) => `<style>${fs.readFileSync(path.join(outDir, href), 'utf8')}</style>`);
  html = html.replace('<head>', `<head>\n    <script>window.__RS_ASSETS = ${JSON.stringify(assets)};</script>`);
  const name = `${readProject(projectRoot).name.replace(/[^\w.-]+/g, '_') || 'Game'}.html`;
  // only the single file stays
  for (const e of fs.readdirSync(outDir)) fs.rmSync(path.join(outDir, e), { recursive: true, force: true });
  fs.writeFileSync(path.join(outDir, name), html);
  return name;
}

/** Builds the game (only what the Build Settings scenes need, buildPlan.ts); returns the output folder, files and report. */
export async function buildGame(projectRoot: string, engineRoot: string, opts: { scenes?: string[]; target?: BuildTarget } = {}): Promise<BuildResult> {
  const { build } = await import('vite');
  const plan = makeBuildPlan(projectRoot, { scenes: opts.scenes ?? (process.env.RS_SCENES ? process.env.RS_SCENES.split(',') : undefined) });
  const code = new Map<string, number>();
  const cfg = gameBuildConfig({ projectRoot, engineRoot, plan, report: { code }, target: opts.target });
  await build(cfg);
  const outDir = cfg.build!.outDir!;
  if (opts.target === 'playable') foldPlayable(projectRoot, outDir, plan);
  const files: { file: string; bytes: number }[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else files.push({ file: path.relative(outDir, p).split(path.sep).join('/'), bytes: fs.statSync(p).size });
    }
  };
  walk(outDir);
  const wasm = files.filter((f) => f.file.endsWith('.wasm')).reduce((n, f) => n + f.bytes, 0);
  if (wasm) code.set('Rapier physics (WASM file)', wasm);
  const report = formatBuildPlan(plan, { files: new Map(files.map((f) => [f.file, f.bytes])), code });
  try {
    fs.writeFileSync(path.join(path.dirname(outDir), opts.target === 'playable' ? 'build-report-playable.txt' : 'build-report.txt'), report + '\n');
  } catch {
    /* read-only folder: the CLI prints it anyway */
  }
  return { outDir, files, plan, report };
}

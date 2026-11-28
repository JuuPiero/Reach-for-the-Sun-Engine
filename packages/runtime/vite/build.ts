import fs from 'node:fs';
import path from 'node:path';
import type { InlineConfig } from 'vite';
import { formatBuildPlan, makeBuildPlan, type BuildPlan } from './buildPlan';
import { rsProjectPlugin } from './rsProjectPlugin';

/** Vite config of a game build: packages/runtime/index.html + the project's scripts → `<project>/Build/Web`. */
export function gameBuildConfig(o: { projectRoot: string; engineRoot: string; outDir?: string; plan?: BuildPlan; report?: { code: Map<string, number> } }): InlineConfig {
  const runtimeDir = path.join(o.engineRoot, 'packages', 'runtime');
  return {
    configFile: false,
    root: runtimeDir,
    base: './',
    logLevel: 'warn',
    plugins: [rsProjectPlugin({ projectRoot: o.projectRoot, engineRoot: o.engineRoot, mode: 'game', plan: o.plan, report: o.report })],
    build: {
      outDir: o.outDir ?? path.join(o.projectRoot, 'Build', 'Web'),
      emptyOutDir: true,
      assetsDir: '_rs',
      target: 'es2022',
      chunkSizeWarningLimit: 100_000,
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

/** Builds the game (only what the Build Settings scenes need, buildPlan.ts); returns the output folder, files and report. */
export async function buildGame(projectRoot: string, engineRoot: string, opts: { scenes?: string[] } = {}): Promise<BuildResult> {
  const { build } = await import('vite');
  const plan = makeBuildPlan(projectRoot, { scenes: opts.scenes ?? (process.env.RS_SCENES ? process.env.RS_SCENES.split(',') : undefined) });
  const code = new Map<string, number>();
  const cfg = gameBuildConfig({ projectRoot, engineRoot, plan, report: { code } });
  await build(cfg);
  const outDir = cfg.build!.outDir!;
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
    fs.writeFileSync(path.join(path.dirname(outDir), 'build-report.txt'), report + '\n');
  } catch {
    /* read-only folder: the CLI prints it anyway */
  }
  return { outDir, files, plan, report };
}

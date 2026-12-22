// Entry of a packaged game: registers the project's scripts, then plays the start scene on <canvas id="rs-canvas">.
//   ?scene=Assets/Scenes/Other.scn.json   start on another scene
import 'virtual:rs/scripts';
import { project, resources } from 'virtual:rs/project';
import { Application, Assets, Physics, ProjectSettings, Resources } from '@rs/core';
// optional engine modules of this build (render modules, UI overlay): a side-effect import, esbuild drops unused named imports
import 'virtual:rs/modules';
import { modules } from 'virtual:rs/modules';
import { Player } from './Player';

Assets.baseUrl = './';
// single-file (playable) builds embed every shipped file: base64 → blob URLs served through Assets.resolver
const embedded = (window as unknown as { __RS_ASSETS?: Record<string, [string, string]> }).__RS_ASSETS;
if (embedded) {
  const urls = new Map<string, string>();
  for (const [path, [mime, b64]] of Object.entries(embedded)) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    urls.set(path, URL.createObjectURL(new Blob([bytes], { type: mime })));
  }
  Assets.resolver = (p) => urls.get(p) ?? null;
}
ProjectSettings.apply(project);
Resources._setPaths(resources);
const canvas = document.getElementById('rs-canvas') as HTMLCanvasElement;
const player = new Player(canvas, project.name);
const scene = new URLSearchParams(location.search).get('scene') ?? project.startScene;
player.start(scene).then(
  () => document.getElementById('rs-loading')?.remove(),
  (e) => {
    const el = document.getElementById('rs-loading');
    if (el) el.textContent = `Failed to start: ${(e as Error).message}`;
    console.error(e);
  },
);
(window as unknown as { __rs: unknown }).__rs = { player, modules, core: { Physics, Application } };

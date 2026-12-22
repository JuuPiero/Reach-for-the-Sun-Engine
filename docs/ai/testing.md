# Testing RS Engine

## Unit tests
`node scripts/test.mjs [filter]` — bundles `packages/*/tests/*.test.ts` with esbuild (decorators, `@rs/*` → sources, Babylon bundled,
other npm packages external) and runs `node --test`. `packages/physics/tests/physics.test.ts` (Rapier in Node: falling body + collision callback, impulses / gravity off, triggers + raycast + overlap, CharacterController walls / steps / landing); `packages/core/tests/core.test.ts`: Motion FSM, fields, transforms, scene round trip
(folders, flags, references, MissingComponent), clone remapping, play lifecycle, asset preloading + prefab instantiation (fake fetch).

## Headless Chrome driver
Setup once: `cd scripts/e2e; npm install` (puppeteer-core; Chrome via `RS_CHROME` or the usual install paths).
```powershell
node scripts/e2e/driver.mjs http://localhost:5180/ <outPrefix> "wait|1000;evalfile|scripts/e2e/x.js;shot|after"
```
Steps: `wait`, `waitfor|expr`, `shot|name`, `click|css`, `clickxy|x,y`, `rclick`, `dblclick`, `drag|x1,y1,x2,y2` (mouse),
`dragjs|file` (mouse drag between computed points), `dndjs|file` (HTML5 drag & drop), `key`, `hold|Key,ms`,
`holduntil|Key,min,max,expr`, `evalfile|file`. Editor pages: set `RS_E2E_WAITUNTIL=load` (Vite keeps a socket open).
Software WebGL (SwiftShader) runs ~25–40 FPS: wait for states, not fixed times.

## Suites
| What | How |
|---|---|
| Build plan (unit) | `node scripts/test.mjs buildPlan`: reference following (prefabs, materials, glTF URIs, scripts, scene paths, overrides), module decisions, Build Settings / include / stripUnused, the Demo plan |
| Stripped build | `node scripts/rs.mjs build <scratch copy> --scenes <a one-cube scene>` → ~9 files / 1.2 MB, report lists the stripped modules; run it with the driver (no warnings, the cube renders) |
| Game build | `node scripts/rs.mjs build examples/Demo`, `node scripts/e2e/serve.mjs examples/Demo/Build/Web 5301`, driver on `http://localhost:5301/` with `evalfile|scripts/e2e/game-state.js` (scene, objects, coins, player position; hold `KeyW` to move) |
| Editor (read-only) | `RS_NO_OPEN=1 node scripts/rs.mjs editor examples/Demo --port 5310`, `evalfile|scripts/e2e/editor-basic.js` (selection, field edit + undo / redo, create, add component, duplicate, play runs scripts + spawns prefabs, stop restores, folder ops) — nothing is saved |
| Editor (writes files) | on a scratch copy only: `node scripts/rs.mjs create <scratch>`, editor on it, `evalfile|scripts/e2e/editor-files.js` (save, new script → live registration, edited script → scene rebuilt, UserData create / edit saved, prefab create / instantiate, asset rename / delete) |
| Milestone 2 (scratch copy) | `evalfile|scripts/e2e/editor-m2.js`: clips reported to Motion, edit preview, clip drop-down, FSM editor + save, multi-select edit / undo, crate falls in play, FSM running, stop restores; game: `game-state.js` reports motion state / grounded / crates (hold `KeyW`, `key|Space` to jump) |
| Milestone 3 (read-only) | `evalfile|scripts/e2e/editor-m3.js` on examples/Demo: UI overlay + picking + outline, UI creation nests under the selected UI object, HUD in play, Esc pause (timeScale 0) + Resume / Title Screen buttons, SceneManager.load Title ↔ Main, Stop restores; game build: `evalfile|scripts/e2e/game-m3.js` (HUD, pause, Title, Enter, music). Unit: `packages/core/tests/gameplay.test.ts` (timers, tweens, UI button, SaveData, camera rays, SceneManager host) |
| Milestone 4 (read-only) | `evalfile|scripts/e2e/editor-m4.js` on examples/Demo: material references + shared Babylon materials + tiling, inline fields hidden, Material asset inspector + live edit, sky / fog / ACES / FXAA, Environment off, particle edit preview + undo, coin sparkles + burst in play, debug lines; unit: gameplay.test.ts (Material asset + preload, Debug line lifetimes, ParticleSystem states) |
| Mouse | pick `clickxy` on an object, gizmo `drag` along the red arrow, Hierarchies `dndjs` (rows by `.rs-row[data-key="g:<id>"]`), Play button + `holduntil|KeyW` in the view, `scripts/e2e/probe.js` for the state |
| Milestone 5 prefab (scratch copy) | `evalfile|scripts/e2e/editor-m5-prefab.js`: instances, override detection, compact scene file, prefab mode edit / save / back, instances updated with overrides kept, revert + undo, apply, external prefab edit, unpack, spawned instances; `editor-m5-settings.js` (scratch): Project Settings window, layer names, matrix, action add, save to rs.project.json, Inspector layer, matrix in play, raycast mask. Unit: prefab.test.ts, physics layers, input actions / touch / ProjectSettings / dontDestroyOnLoad in gameplay.test.ts. Restart the editor server after changing server-side code (readProject) |
| Linked folders (scratch copy) | `evalfile|scripts/e2e/editor-linked.js`: Props linked + badge + folder Inspector, edit + save writes the sub-scene and only the link in Main, undo, play / stop, unload (file untouched), link another scene + undo, SceneManager.loadAdditive / unloadAdditive in play; unit: gameplay.test.ts linked folders |
| Nested prefabs (scratch copy) | `evalfile|scripts/e2e/editor-nested.js`: create a prefab holding a Coin instance (nested, compact), second instance, edit Coin.pfb → nested coins update, override a nested object + Apply (stays nested), propagation; unit: prefab.test.ts nested test |
| Editor chrome (read-only) | `evalfile|scripts/e2e/editor-ui.js` on examples/Demo at 1920×1080 (`size|1920,1080`): menubar, two-row Macro Shelf, shelf adds components to the selection, Group, collapse / expand, lock = not pickable, Rendering modes, perf overlay, Asset Browser history / badges / type filter |
| Milestone 6 (read-only) | `evalfile|scripts/e2e/editor-m6.js` on examples/Demo: LineRenderer ribbon + array field (+ / undo), joint gizmo, ball joint in play, onMouseDown by a canvas click, trail in play, stop / undo; unit: `packages/physics/tests/joints.test.ts` (ball / hinge / fixed / slider limits / motor / spring / break), `packages/core/tests/m6.test.ts` (arrays, invokeRepeating, trail, Gizmos, mouse messages) |
| Animation window (scratch copy) | `evalfile|scripts/e2e/editor-anim.js` (1920×1080): Add Animation, New Clip (file), Add Property menu, scrub, typed key, preview pose, record mode key, no scene undo while previewing, preview restore, asset undo / redo, file written, plays in play mode; unit: `packages/core/tests/anim.test.ts` |
| UI controls (read-only) | `evalfile|scripts/e2e/editor-ui-controls.js` (1920×1080) on examples/Demo: shelf creation under the selected panel, layout group stacking / child width, DOM controls, scroll content fit, play mode slider / toggle / input / dropdown / scrollTo, stop + undo; unit: `packages/core/tests/ui.test.ts` |
| Profiler + Console (read-only) | `evalfile|scripts/e2e/editor-profiler.js` (1920×1080): Ctrl+7, edit / play samples, Deep, counters, chart click pauses, close stops; Console stack first line, Collapse count, expand; unit: `packages/core/tests/profiler.test.ts` |
| Navigation (read-only) | `evalfile|scripts/e2e/editor-nav.js` (1920×1080) on examples/Demo: shelf Surface, Inspector Bake button (undo label), navmesh gizmo, agent walks in play, undo chain; unit: `packages/navigation/tests/navigation.test.ts` (bake, path around a wall, sample / raycast, round trip, agent arrival, carving re-plan) |
| Splines + camera rigs (read-only) | `evalfile|scripts/e2e/editor-gameplay.js` (1920×1080) on examples/Demo: shelf Spline + gizmo, SplineFollower in play, VCam + Brain drive the game camera, undo; unit: `packages/gameplay/tests/gameplay.test.ts` |
| Milestone 12 (scratch copy) | `evalfile|scripts/e2e/editor-m12.js`: UserData undo / redo + file, references in scene (asset / object) and project; unit: `packages/core/tests/m12.test.ts` (tween sequences, coroutines) |
| Sprites (read-only) | `evalfile|scripts/e2e/editor-sprites.js` (1920×1080) on examples/Demo: shelf Sprite, sheet size / frame UVs, billboard, animator in play, undo. The Showcase scene is rebuilt with `scripts/e2e/build-showcase.js` on a scratch copy (then copied into the Demo) and built with `--scenes Assets/Scenes/Showcase.scn.json` |
| Graphics (scratch copy) | `evalfile|scripts/e2e/editor-graphics.js` (1920×1080): Camera ▸ Monitor (asset written), render target renders + pixels, screen material, runtime Texture2D on a sprite (same GPU texture after apply) and a UI image; unit: `packages/core/tests/graphics.test.ts`; stripped build of a monitor scene ships `graphics` only |
| Playable build | `node scripts/rs.mjs build <scratch copy> --target playable --scenes Assets/Scenes/Showcase.scn.json`, open `file:///…/Build/Playable/Demo.html` with the driver (`RS_E2E_WAITUNTIL=load`): scene runs (sprites animate, clip plays, agents walk) |
| Input (unit) | `packages/core/tests/input.test.ts`: getVector, rebind (consumed key, Escape), save / load / reset bindings, PlayerInput messages |
| Milestone 21 (unit + scratch) | `node scripts/test.mjs m21` (activation onEnable / onDisable, DestroySignal waits, Resources + Assets.load by kind); build a scratch copy with `Assets/Resources/**` + a script calling `Resources.load` → report lists them as "Resources folder", the game loads them |
| Naming (unit) | `node scripts/test.mjs naming`: RE-style accessors (docs/ai/naming.md) |
| Packages (unit + scratch) | `packages/editor/tests/rsPackage.test.ts` (Coin prefab exports its material / script / texture, import statuses, path safety); on a scratch editor (restart it after server changes) `api.exportPackage([...])` + a dry-run import report `same` |
| Spline point editing (read-only) | `evalfile|scripts/e2e/editor-spline-edit.js;dragjs|scripts/e2e/spline-handle-point.js;evalfile|scripts/e2e/editor-spline-edit2.js` (1920×1080): handles, a real click on a handle (synthetic PointerEvents dispatched from page JS do not select in the view), gizmo on the proxy, drag + undo, handles cleared |
| Skinned mesh (read-only) | `evalfile|scripts/e2e/editor-skinned.js` on examples/Demo: Tentacle.glb loads with a 4-bone skeleton, clips reported, edit preview + play move the bones, cross-fade |

Stop the servers you start (kill only your PIDs) and delete scratch projects.

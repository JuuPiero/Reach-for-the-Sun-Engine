# RS Engine architecture

## 1. Core (`packages/core`)
- **Reflection** (`reflection.ts`): `@field(options)` records metadata per prototype; `getFields(ctor)` merges base → derived
  decorated fields with plain public values of a default instance (`new ctor()`), in instance key (declaration) order, cached per
  class. `Types` is the registry of component / UserData classes by name (`Types.register(ctor, name, kind, options, script)`);
  `Types.nameOf(ctor)` is what files store.
- **GameObject / Transform / Component** (`GameObject.ts`): Transform holds local position / rotation (quaternion) / scale, parent
  and children; `worldMatrix` is cached per frame (`_nextTransformFrame`, bumped by `Scene.step`; `markDirty()` after mid-frame
  edits). World setters (`position`, `rotation`) convert through the parent. Components get `gameObject` on attach;
  lifecycle methods are optional (`awake`, `start`, `update`, `lateUpdate`, `onDestroy`, `onValidate`). `Behavior` is the script base.
- **Folder / Scene** (`Scene.ts`): `Scene.root` is a Folder tree; root GameObjects live in folders, children under their parent's
  Transform. `activeInHierarchy` = every parent updates + every folder active; `visibleInHierarchy` uses `drawSelf`. Play:
  `begin()` awakes everything and queues start; `step(dt)` runs start (for runnable components), update, lateUpdate, then deferred
  destroys and `Input._endFrame()`; components added while playing awake immediately and start next frame; `end()` calls onDestroy.
  Script exceptions go to `Debug.exception` (Console) and never stop the loop.
- **Files** (`serialization.ts`, contract): scene `{ format: 1, root: FolderJson }`, prefab `{ format: 1, gameObject }`, UserData
  `{ format: 1, type, fields }`. Field encodings: vec3 / color arrays, GameObject refs = ids resolved after the whole read
  (`ReadContext.pending`), prefab / userdata / asset = paths. `deserializeScene` keeps ids (`_reserveIds`), `cloneGameObject` gives
  fresh ones and remaps references inside the copy. Unknown component types → `MissingComponent { typeName, data }`.
- **Assets** (`assets.ts`): path-addressed, `Assets.baseUrl` prefix (editor `/project/`, games `./`). JSON cache; one shared
  UserData instance per file; `prefabRef(path)` returns the shared Prefab object (loaded later by `loadPrefab`).
  `preloadReferences(json)` loads every `.user.json` / `.pfb.json` string recursively. `sceneLoader.ts` wires UserData reading and
  `Prefab.instantiate` (avoids import cycles) and provides `loadScene(path)` / `sceneFromJson(json, path)`.
- **Scripts** (`scripts.ts`): `syncScripts({ path: module })` registers exported Component / UserData subclasses under their export
  names (menu `Scripts/<Name>`), replacing previous classes of the same name (live reload).

## 2. Renderer (`packages/render-babylon`)
`BabylonBackend(canvas)` owns a Babylon Engine + Scene. `sync(scene, { camera?, defaultLight? })` walks `scene.allGameObjects()`:
one TransformNode per GameObject (local TRS copied, parent set after the walk), Mesh → primitive builders or a glTF instance
(`LoadAssetContainerAsync` cached per path, `instantiateModelsToScene`), StandardMaterial (color, texture + tiling, emissive,
specular), lights (Directional with a PCF ShadowGenerator whose render list = every `castShadows` mesh, Point, Spot, Hemispheric for
AmbientLight), cameras (FreeCamera per Camera component; the first enabled `main` camera of an active object draws the game and gives
the clear colour). Entries not seen in a sync are disposed. `pick(x, y)` maps Babylon meshes back to GameObjects through
`mesh.metadata.rsObject`; `nodeOf` / `meshesOf` serve the editor (gizmos, outlines).

## 3. Runtime + build (`packages/runtime`)
- `rsProjectPlugin` (Vite): aliases `@rs/*`, decorators, `virtual:rs/scripts` (imports every `Assets/**/*.ts`, calls `syncScripts`,
  self-accepts and dispatches `rs:scripts-reloaded`), `virtual:rs/project` (rs.project.json), `/project/<path>` serving in dev,
  watcher → `rs:assets-changed` custom HMR event (new / deleted scripts reload the scripts module); game builds copy the plan's
  files next to `index.html` plus `rs.project.json`.
- Player (`src/Player.ts`): loads the start scene, `begin()`, rAF loop `step → sync → render`, `Input.attach(canvas)`; the UI overlay
  only when `RuntimeModules.ui` is installed (`src/modules.ts`, `src/ui.ts`).
- `vite/build.ts` `gameBuildConfig` / `buildGame` → `<project>/Build/Web` + `Build/build-report.txt`; `vite/cli.ts` = commands of
  `scripts/rs.mjs` (`build --scenes a,b --verbose`, env `RS_SCENES`).

### Playable target
`buildGame(..., { target: 'playable' })` → Vite with `inlineDynamicImports` (one JS), no module preload, Rapier's compat build kept as
is (the WASM-to-file transform is skipped), then `foldPlayable`: the module script and CSS inlined into index.html, every plan file
embedded as `window.__RS_ASSETS = { path: [mime, base64] }` (main.ts turns them into blob URLs and installs `Assets.resolver`), all
other output deleted → `Build/Playable/<Name>.html`. Works from `file://`.
Editor Runtime view: `editor.view.aspect` presets letterbox the *stage* (canvas + UI overlay root) inside the view host.

### 3a. Build stripping (`vite/buildPlan.ts`)
`makeBuildPlan(root, { scenes })` walks from the Build Settings scenes (`build.scenes`, default `startScene`) + `build.include`
(exact files, `Folder/` prefixes, `*` patterns): JSON files → every `Assets/...` string + component `{ type, fields }` objects
(also prefab override keys `Type#n`) + UserData `type`; `.gltf` → buffer / image URIs; scripts (only those whose exported class
is used, or named by another shipped script) → `Assets/...` literals (template / concatenation prefixes ship the whole prefix),
other scripts' class names, engine feature words (`SCRIPT_FEATURES`). Component data decides modules with class defaults for
missing fields (DirectionalLight shadows default on, Mesh shape default Box). Result: files, scripts, `modules` (name → first
reason), exclusions, warnings (missing referenced files); `formatBuildPlan` prints it with sizes and code bytes by origin
(collected in `generateBundle` from `chunk.modules[].renderedLength`, i.e. before minification).
Optional engine modules self-install when imported: render-babylon `modules.ts` (`RenderModules.shapes / lights / models /
particles / environment / post / shadows / debugLines / picking`; the backend calls `missingModule(name, what)` = one warning when
content needs a module the build left out) and runtime `RuntimeModules.ui`. `virtual:rs/modules` imports the plan's modules in
games (all of `MODULE_FILES` in the editor, which imports `render-babylon/src/all.ts` itself); `virtual:rs/physics` is real only
with the `physics` module. Game builds also rewrite Babylon modules (`stripBabylonLazyChunks`): WGSL shader dynamic imports →
`Promise.resolve({})` (games run WebGL), `registerTextureLoader` lines of formats no shipped file has are dropped.
Adding an optional feature: put its Babylon imports in a module that registers into `RenderModules`, add it to `MODULE_FILES`
and to the decisions in `makeBuildPlan` (component data and `SCRIPT_FEATURES`), and to `all.ts`.

## 4. Editor (`packages/editor`)
- Server (`server/start.ts`): Vite dev server rooted at packages/editor with `rsProjectPlugin` (editor mode) + `projectApiPlugin`
  (`/__rs/api/files | project | file (PUT) | mkdir | delete | rename`, writes confined to `Assets/` and `rs.project.json`) +
  `/__rs/api/build`.
- `Editor` (`src/editor/Editor.ts`): open scene, selection (object ids | folder path | asset path), undo / redo stacks of scene
  JSON (`recordUndo(label, coalesce)`), play / pause / step / stop (scene snapshot), asset operations (scripts from a template,
  UserData from a type, scenes, prefabs from objects, instantiate, rename, delete), UserData editing (shared instance, file written
  300 ms after the last change), file-change handling (own writes ignored, external edits invalidate caches), live script reload.
  Events: scene, selection, inspector, mode, files, dirty, log, gizmo (`useEditor(...)` hook).
- UI (`src/ui`): `App` (menu bar, toolbar, CSS-grid layout with splitters saved in localStorage, global shortcuts), `Hierarchies`
  (folder / object tree, update / draw toggles, HTML5 drag & drop with before / into / after zones, inline rename, context menu),
  `MacroShelf` (creation buttons), `RuntimeView` (BabylonBackend + editor FreeCamera: RMB look + WASD/QE fly, MMB pan, wheel dolly,
  Alt+LMB orbit, F focus; GizmoManager move / rotate / scale writing back node TRS on drag; grid + light / camera markers on an
  editor-only layer mask; selection outlines; asset drops), `Inspector` (object header, Add Component menu, Global / Local
  transform, components with enable checkbox / remove, UserData / scene / prefab / script / texture asset inspectors), `fields.tsx`
  (number with scrub / arrows / expressions, vec3, color, enum, asset / prefab / userdata dropdowns with drop targets, GameObject
  references), `AssetBrowser` (folder tree, breadcrumbs, tiles, create menu, favorites, drops: objects → prefab, tiles → move),
  `Console`.

## 5. Physics (`packages/core/src/Physics.ts`, `components/physics.ts`, `packages/physics`)
`Physics` (gravity, fixedDeltaTime 1/60, maxSubSteps 4, raycast / overlapSphere) forwards to the installed `PhysicsProvider`.
`Scene.step` (play) accumulates time and runs per fixed step: `fixedUpdate` of runnable components → `provider.step(scene, dt)`.
`RapierPhysics` keeps one Rapier World per scene: `sync` walks active objects — owner of a body = object with RigidBody /
CharacterController, colliders without one attach to the nearest RigidBody ancestor (compound) or get a fixed body; collider shapes
are computed in the owner's space with |scale| applied to sizes (box size × scale, sphere radius × max scale, capsule / cylinder
radius × max(x, z), height × y); signature strings recreate changed bodies / colliders; kinematic → next kinematic pose, static /
character → setTranslation when the Transform moved. After `world.step(eventQueue)` dynamic poses go back to Transforms (through the
parent), forces / torques reset, collision events become `onCollisionEnter/Exit` (Collision with first solver contact) or
`onTriggerEnter/Exit` (either collider a sensor) on the owners' components. CharacterController.move → `moveCharacter`: Rapier
KinematicCharacterController (slope / autostep / snap to ground, sensors excluded), body teleported, Transform updated, grounded
returned. `dispose(scene)` on `Scene.end`.

## 6. Motion (`components/motion.ts`, `MotionFsm.ts`)
Motion keeps `layers` (clip, time, weight, speed, loop): `play(clip, fade)` keeps the current clip as the outgoing layer and fades
weights over `fade` seconds; `tick(dt)` advances times (wrap / clamp by clip length), fades, then evaluates the FSM: transitions
from the current state or `*` (skipping `* → current`), exitTime against the time in the state in clip lengths (unwrapped),
conditions on parameters (`conditionsMet`), triggers consumed when used and cleared after every evaluation. `.fsm.json` files are
loaded by `Assets.loadFsm` (normalized, shared, preloaded with scenes). Renderer side: `BabylonBackend.syncMotion`. Editor: Motion
`updateInEdit` is ticked by the Runtime view in edit mode (restart when the fsm / clip field changes); FsmEditor (Inspector) edits
parameters / states (renames follow into transitions / initial) / transitions / conditions.
Blend trees (milestone 23): `FsmState.blend = { type: 1d | 2d, param, paramY?, motions: [{ clip, threshold | x, y }] }`; Motion
plays *slots* (one per state: clip or blend, normalized time, fade weight) and flattens them into `layers` every tick
(`output`: one entry per clip, weights = fade × `blendWeights`, a clip in both fading states adds its weights). A blend slot advances
by dt / (weighted mean of its clip lengths) so clips stay in step; exit times use the same normalized time. The renderer is
unchanged (one AnimationGroup per clip, weight + frame from `layers`). FsmEditor: BT toggles a blend, `BlendEditor` rows.

## 7. Gameplay services (milestone 3)
- **Scene switching** (`SceneManager.ts`): `SceneManager._setHost({ load })` is installed by the host — `Player` (game: the load is
  queued and applied between frames: end old scene, `_setActive`, `Application._reset`, begin) and `Editor` (`loadSceneInPlay`:
  same, but Stop deserializes the play snapshot back with the edited scene's path / name). `_setActive` also sets
  `Prefab.activeScene`; `Camera.main` reads `SceneManager.active`. `Screen` (CSS pixels of the game view) is set by the hosts on resize.
- **Timers / tweens** (`Scene.ts`, `Tween.ts`): per-scene lists advanced after `update`, before `lateUpdate`, with scaled time
  (`scene.time`); `Component.wait` / `invoke` push `SceneTimer`s owned by the component (dropped when it is destroyed);
  `Scene.end` kills tweens and drops timers (pending `wait` promises never resolve). Tweens lerp numbers / Vector3 / Color3 fields by
  name and call `target.markDirty?.()` (Transform).
- **Audio** (`Audio.ts`, `components/audio.ts`): one lazy AudioContext (`AudioEngine`), resumed by `Input` on the first key / mouse
  press; buffers cached per path (`invalidate` on file change). AudioSource = buffer source → gain → (panner when spatial) → master;
  `AudioListener` / spatial sources copy world poses every frame (`setPannerPosition` mirrors Z: Babylon / RS is left-handed, WebAudio
  right-handed). Node: everything no-ops without `AudioContext`.
- **UI** (`components/ui.ts` data, `packages/runtime/src/UIRenderer.ts` drawing): DOM overlay, one absolutely positioned div per
  GameObject with UI components, nested under the nearest UI ancestor's div, inside a root of `UI.referenceHeight` (720) CSS px
  scaled to the host. Anchor fractions give left / top (y up). Buttons: `pointerenter/leave` → `_hover`, click → `UIButton.click()`
  only when `interactive()` (game always, editor in play); otherwise `pointerdown` → `onPick` (editor selection, blue outline).
  Display follows `visibleInHierarchy` (`go.active` = update + draw).
- **Input** additions: gamepads polled in `Input._beginFrame` (standard mapping, `GAMEPAD_BUTTONS`), pointer lock on the attached
  element. **SaveData**: localStorage keys `<namespace>:<key>` (namespace = project name; the editor uses `editor:<name>` so play sessions do not touch the game's saves).

## 8. Looks: materials, environment, particles, debug lines (milestone 4)
- **Material** (`core/src/Material.ts`) is a built-in UserData type registered with `fileExt: '.mat.json'` (`userDataExt`,
  `isUserDataPath` in reflection.ts): loading, preloading (`Assets.preloadReferences`), the Inspector (UserData editing, saved
  through `saveUserDataSoon`), field drop-downs (`exts` from the field's `userDataType`) and creation (`createUserData`) all reuse
  the UserData paths. `Mesh.material` is a userdata field; `visibleIf` (new FieldOption) hides the inline surface fields.
- render-babylon `materials.ts` (`MaterialCache`): one StandardMaterial per Material object, refreshed once per sync (`beginFrame` /
  `prune`); metallic / roughness → diffuse scale, specular colour / power (no environment reflections). Textures are cached per
  (path, tiling, alpha) — never set `uScale` on a shared texture. A model keeps its own materials in `MeshEntry.ownMaterials` while
  overridden.
- `environment.ts` (`EnvironmentRenderer`): sky dome = inside-out sphere (`infiniteDistance`, no fog, no depth write) with a 4×256
  DynamicTexture gradient (rows run bottom → top of the sphere) or an equirect texture, as the *emissive texture* with emissiveColor
  black (StandardMaterial adds emissiveColor + emissive texture) and `level` = intensity; scene fog; `imageProcessingConfiguration`
  (tone mapping, exposure, contrast, vignette, applied by materials); `DefaultRenderingPipeline` (bloom / FXAA) only when enabled,
  re-created when the drawn camera changes, `imageProcessingEnabled = false`.
- `particles.ts`: one Babylon ParticleSystem per component, emitter = the GameObject's TransformNode, updated from the component
  every sync (shape / size gradients re-created on signature change). Time: `updateSpeed = timeScale / 60` (Babylon ages particles
  by updateSpeed × frame-time ratio → seconds). Emission: play mode follows `ParticleSystem._emitting` (component update tracks
  duration / loop / bursts), edit mode previews when `simulateInEdit`. Bursts: `manualEmitCount = n` for one frame, then back to −1.
  Dispose with `dispose(false)` — textures are shared (soft dot, cached files).
- Debug lines: `Debug.drawLine` & co push into a frame-scoped list (`_beginFrame` in `Scene.step` drops duration-0 lines of past
  frames and expired timed ones, `_clearLines` on `Scene.end`); `debugLines.ts` draws them as one LineSystem (updated in place
  while the count is unchanged). `SyncOptions.debugLines` (editor true) / `Debug.showLines` (builds, default false).
- `SyncOptions.playing / timeScale / dt`: the editor passes play state (pause → timeScale 0, edit → playing false).

## 9. Prefab instances, layers, project settings (milestone 5)
- **Prefab instances** (serialization.ts): every object of an instance carries `_prefabId` (the id of its object in the prefab
  file, "pid"); the root has `prefab`. Saving an instance root writes it **compactly**: `{ id, name, prefab, transform, components: [],
  children: [], overrides: PrefabOverrides }` — `ids` (pid → scene id, keeps references stable), per-pid `objects` mods (name / tag /
  layer / update / draw / transform of non-root objects; components keyed `Type#n` with changed fields only), `addedComps`,
  `removedComps`, `added` children (full JSON, may be other instances), `removed` pids. Diff base = `canonicalPrefab(data)`
  (the prefab read + written once with every field, cached per data object; nested instances flattened; pids = file ids).
  Loading: `deserializeGameObject` expands compact nodes (`expandInstance`: canonical → scene id space (unknown pids get fresh ids)
  → internal refs remapped → mods applied). A prefab not loaded keeps the compact JSON in `_prefabCompact` and writes it back.
  Full-tree instances (older files, freshly created prefabs) are linked by structure (`linkInstance`). `instanceJson` = new
  instance (pids set) for `Prefab.instantiate`. Objects added to an instance have `_prefabId` null; another instance's root inside
  one is "added" (`ownedBy` = pid set and not a root).
- Editor: `openPrefab` (prefab mode: the prefab's root in its own Scene with file ids, `back` = scene JSON + undo stacks),
  `savePrefab` (flatten write + `Assets.prefabRef(path).data = data`), `closePrefab` (rebuild the scene JSON → expands with the new
  data), `applyPrefab` (instance → prefab ids: own objects keep pids, added get max+1; the instance node in the scene JSON is
  replaced by a clean `{ overrides: { ids } }`), `revertPrefab` (keep only `ids`), `unpackPrefab`, `prefabFileChanged` (external
  edit: serialize scene with the old data, `Assets.reloadPrefab` swaps data atomically, rebuild). Order matters everywhere:
  **serialize with the old prefab data before swapping it**.
- **Layers** (Physics.ts): `GameObject.layer` 0–15 (saved as `layer` when ≠ 0), `Physics.layers` names, `collisionMatrix` (per layer
  mask, symmetric via `setLayerCollision`). Rapier: collision + solver groups `(1 << layer) << 16 | matrix[layer]` (in the collider
  signature so edits recreate colliders), character moves pass the same groups; queries filter by `layerMask` in the predicate
  (default all but layer 1 "Ignore Raycast").
- **ProjectSettings** (core/ProjectSettings.ts): `apply(rs.project.json)` → gravity, fixed step, layers, matrix, Input actions (player
  main.ts and editor init); `capture(base)` → JSON the editor writes (`saveProjectSettings`). The vite `readProject` keeps every key.
- **Input**: actions table (`InputAction`: keys / buttons / mouse or negative / positive / gamepadAxis + invert), touches (first finger
  = mouse button 0), all reset per frame in `_endFrame`.
- **dontDestroyOnLoad**: root objects flagged `_dontDestroy`; hosts call `old._takePersistent()` (removed without onDestroy) before
  `old.end()`, then `SceneManager._carry(keep, next)` after `next.begin()` (already awoken / started components are not restarted).

## 9a. Milestone 6: joints, mouse messages, gizmos, lines, arrays
- **Joint** (core components/physics.ts) → RapierPhysics `syncJoints` after the bodies: impulse joints with parent 1 = the base
  (connected body or one fixed `ground` body per world) and parent 2 = the joint's own body, so limits / motors measure this
  object's motion; anchors / axes converted into each body's unscaled frame (`revoluteWithAxes`, prismatic axis in the base frame,
  fixed frames keep the current relative rotation). Signature = fields + body handles. **Spring** is not a Rapier joint (its spring
  joint did not move bodies here): `applySprings` adds Hooke + damping forces at both anchors before every step. Joint force for
  breaking = m · (a − g) of the jointed body (Rapier exposes no joint impulses), springs report |F|; break → remove, `_broken`,
  `enabled = false`, `onJointBreak(force)`. Removing a body forgets its joint records (Rapier drops the joints itself).
- **Mouse messages** (core MouseEvents.ts, installed as `Scene._mouseHook` to avoid an import cycle with Camera): after physics,
  a ray from Camera.main through Input.mouseX/Y (`Input.mouseInside`) picks the collider object or its nearest ancestor with a
  handler; hover / pressed state per scene. `Input._simulateMouse(button, down)` for tests.
- **Gizmos** (core Gizmos.ts): a frame list cleared + filled by the editor (`editor/src/ui/gizmos.ts collectGizmos`: built-in
  helpers + `onDrawGizmos` / `onDrawGizmosSelected`), drawn through `SyncOptions.extraLines` with the debug lines.
- **Custom component renderers**: `RenderModules.custom[typeName] = { sync(c, state, ctx), dispose(state) }` — the backend calls
  them for every component of that type (`syncCustom`); LineRenderer / TrailRenderer (render-babylon lines.ts) build camera-facing
  ribbons (vertex colours with alpha). TrailRenderer points are component play state (`_points`, lateUpdate).
- **Array fields** (reflection `array`, serialization `elementInfo`): written as JSON arrays of element encodings, read into a new
  array (GameObject references per element through `refs`); `editor.setField` copies arrays element-wise for multi-selection;
  fields.tsx `ArrayField` (size, +, per-element FieldRow with `value` / `onSet`, remove).
- `Component.invokeRepeating` schedules on a grid (`next += interval`), `cancelInvoke` bumps `_invokeGen`; scene timers compare
  with a 1e-9 tolerance (float sums of frame times).

## 9b. Property animation (milestone 7)
- core `AnimClip.ts`: `.anim.json` = `{ format, kind: 'AnimClip', length, frameRate, loop, curves: [{ path, property, keys: [[t, v]],
  interp }], events: [{ time, method, arg }] }` (`normalizeClip` fills defaults, sorts keys). `evaluateCurve` (linear / step /
  smooth = Hermite with Catmull-Rom tangents, flat ends), `sampleClip(clip, root, t)` resolves `path` by child names and the
  property (`position|rotation|scale.<axis>` local, rotation as YXZ euler degrees combined with the current rotation's other axes,
  `active` = update + draw, `<Type>.<field>[.<axis>]` on the first component of that type), `fireClipEvents(from, to]`,
  `readProperty` / `animatableProperties` / `setKey` (keys within half a frame merge) for the editor. Assets: `loadClip` /
  `getClip` / `setClip` (shared data, preloaded like FSMs: `ASSET_EXT.anim`).
- `Animation` component (components/animation.ts): plays `clip` (or `play(path)`), wrap Clip / Loop / Once / PingPong, events
  fired for (prev, t] and across a loop. Animating the *animated object's own* `active` stops its updates (like Unity).
- Editor: **asset undo steps** (`recordAssetUndo(label, key, get, apply, coalesce)`, entries without a scene snapshot; clip edits go
  through `recordClipUndo` + `saveClipSoon` = `Assets.setClip` + write after 300 ms). **Scene preview**
  (`beginScenePreview` / `endScenePreview`, `previewLock`): scene undo + dirty are suspended, the scene is rebuilt from the snapshot
  when the preview ends (Play, Save, scene undo and the window end it; `rs:preview-ended` tells the window).
- `ui/AnimationWindow.tsx`: floating RE-style panel; target = selection or nearest ancestor with an Animation (by id, scenes are
  rebuilt); sampling effect on time / clip changes and after each edit; record mode listens to 'inspector' events and keys every
  tracked property (all objects below the target × `animatableProperties`) whose value differs from what the last sample applied.

## 9c. UI controls and layout (milestone 8)
- core components/ui.ts: `UISlider` / `UIToggle` / `UIInputField` / `UIDropdown` extend an internal `UIValueControl<T>` (script
  handlers + `invokePersistent(owner, target, method, value)`); `UIScrollView` (`_scroll`, `scrollTo` request); `UILayoutGroup`
  (a plain Component, not a UIComponent: it never gives the rectangle). Toggle groups = same `group` among siblings.
- runtime UIRenderer: controls are real DOM elements created per kind (`syncControl`: range input, toggle box, text input, select),
  styled by one injected `<style id="rs-ui-style">` (selectors prefixed `.rs-ui-root input.` to beat the editor's input styles);
  pointer events only when interactive (play). Layout groups compute their children's rectangles when the parent is laid out
  (`laidOut` map; `allGameObjects` is parents-first) and may resize the parent (`fitContent`). Scroll views are `overflow: auto`
  elements (absolutely positioned children give the scroll extent); wheel events stop there.

## 9d. Profiler (milestone 9)
core `Profiler.ts`: off by default (`enabled`); hosts call `Profiler._beginFrame()` first thing every frame (Player, editor
Runtime view) and wrap sync + render in a 'Render' sample; `Scene.step` wraps its phases (Start, FixedUpdate, Physics, Update,
Timers / Tweens, LateUpdate) and with `deep` adds per component type times under the phase (`addTime(Types.nameOf(...), ms,
phase)` via the step's `call` helper); `beginSample` / `endSample` nest under the open sample (a stack); `setCounter`. Frames go
into a ring (`capacity`). Editor ProfilerWindow sets `enabled` while open and recording.

## 9e. Navigation (milestone 10, packages/navigation = @rs/navigation)
- `navmeshCore.ts` = the engine-free grid heightfield navmesh of PiaEngine com.pia.ai-navigation (bake: rasterized columns, links by
  step height, erosion, islands; A*, string pulling, walk / raycast, closest edge; base64 JSON). Keep it in sync with PiaEngine by hand.
- `index.ts`: NavMesh static API over registered instances (one per enabled surface with data), `collectBakeInput` (colliders found
  by duck typing — never name physics classes here: name-based build stripping — or Mesh primitives), NavMeshSurface (baked data =
  hidden string field `bakedData`, decoded lazily by `ensure()`; registers in awake / update; `onDrawGizmos` draws cell boundary
  edges), NavMeshModifier, NavMeshObstacle (carving increments `data.blocked` + `version`; agents re-plan on version change),
  NavMeshAgent (corner following, braking v² = 2ad, separation, acceleration limit, surface raycast to stay on the mesh).
- Background bakes: `NavMeshSurface.bakeAsync()` (Inspector Bake, shelf Bake All) collects on the page and runs `bakeJob.ts` in
  `bake.worker.ts` through `bakeWorker.ts` (one worker, closed after 10 idle s; no worker / an error = the same function on the
  calling thread). The worker imports only `navmeshCore.ts`, never `@rs/core`. The factory `() => new Worker(new URL(…))` is written
  literally: Vite finds the file by it, playable builds replace it by null (rsProjectPlugin `WORKER_FACTORY_RE`). Results are
  versioned (`_bakeVersion`: an older bake arriving late is dropped); new data continues the old `version` so agents re-plan, and
  obstacles carve again when their data left the instances.
- Wiring: alias `@rs/navigation` (rsProjectPlugin, tsconfig, tests use every packages/* automatically), the editor imports it in
  main.tsx, builds through the plan's `navigation` module (component types `NavMesh*`, scripts naming them or importing the package).
- Generic Inspector buttons: `TypeOptions.buttons: [{ label, method }]` (one undo step, edit mode only).

## 9f. Splines and camera rigs (milestone 11, packages/gameplay = @rs/gameplay)
Scene-view point editing (RuntimeView): handles (editor-layer spheres, metadata { splinePoint, splineId }) for the single selected
Spline in edit mode, picked before objects on click; the picked point moves a proxy TransformNode that owns the position gizmo, the
drag writes `inverse(worldMatrix) × proxy` into `points[i]` (undo label "Move Spline Point"); `window.__rsSplineEdit` for tests.
Same wiring as navigation (alias, editor import, build module `gameplay` for types Spline / SplineFollower / VirtualCamera /
CameraBrain or scripts naming them). Spline: Babylon `Vector3.CatmullRom` per segment (ends clamp the neighbours, so end segments
are not uniform), arc-length table cached by a signature of points + world matrix. VirtualCamera keeps a static list; CameraBrain
(lateUpdate) evaluates every active virtual camera (damping = exponential toward the wanted position, aim via
`Quaternion.FromLookDirectionLH`), takes the highest priority, smoothstep-blends position / rotation / fov over `blendTime` from the
pose it had, adds shake noise. Virtual camera objects are moved to their computed pose (visible in the editor while playing).

## 9g. Milestone 12 (asset undo everywhere, coroutines, tween sequences, mixer groups, references)
- UserData edits (`editor.setField` on a UserData) and Motion FSM saves (`saveFsm(path, data, undo = true)`) record asset undo steps
  (keys `ud:<path>:<field>` / `fsm:<path>`, coalesced) whose apply rewrites the shared instance and the file.
- `Component.startCoroutine` drives a generator with `wait` (numbers = seconds, null = next frame) / promises; `_coGen` cancels.
- `Tween.move / rotate / scale / value` + `Sequence` (steps created when they start; join groups wait together; loops).
- `AudioEngine.groupOutput(name)` = a GainNode per mixer group on the master; `AudioSource.group`, `playClip(..., group)`.
- Hierarchies filters `ref:<id>` / `asset:<path>` (component fields, arrays, prefab path); `editor.findAssetReferences(path)` scans
  project JSON / scripts text.

## 9h. Sprites (milestone 13)
core components/sprite.ts (SpriteRenderer data, SpriteAnimator sets `frame`), render-babylon sprites.ts = a custom renderer
(`RenderModules.custom.SpriteRenderer`): a double-sided unit plane under the object's node, scaled to the frame's pixel size / ppu
once the shared base texture (one per path, nearest sampling, clamp) is loaded; each sprite has a texture *clone* (shared GPU image)
for its frame UVs (`vOffset = 1 − (row + 1) / rows`); unlit = texture through emissive with a black diffuse; alpha blend with
`alphaIndex = sortingOrder`; Babylon billboard modes (ALL = 7, Y = 2). Build module `sprites`.
Rotation helper: core `lookRotation(dir)` (yaw / pitch, +Z forward) — Babylon's `Quaternion.FromLookDirectionLH` needs an orthogonal
up vector and gave reversed cameras.

## 9i. Low-level graphics (milestone 14)
core Graphics.ts: `RenderTexture` = built-in UserData type (`.rt.json`, like Material), `Texture2D` (RGBA top-down pixels, `ref` =
`runtime:tex:<n>` registered in a map, `version` bumped by `apply()`, `toDataURL()` for the DOM UI), `isGraphicsTextureRef`.
`Camera.targetTexture` (userdata field). render-babylon graphics.ts (module `graphics`): one RenderTargetTexture per RenderTexture and
scene (recreated when its size changes) in `scene.customRenderTargets`, camera assigned each frame, render list = visible meshes that
don't sample this texture (feedback loop), `forceLayerMaskCheck`; RawTexture per runtime ref (re-uploaded on version change); unused
entries pruned after 120 frames. `MaterialCache.texture` routes `.rt.json` / `runtime:` paths there every frame (white placeholder
while unresolved); sprites use those textures without cloning. Cameras with a target texture are never the screen camera.

## 9j. Input additions (milestone 16)
`Input.setActions` keeps a base copy (`resetBindings`), `saveBindings` = JSON of actions differing from it, `loadBindings`. `rebind`
installs a one-shot key hook consumed by the DOM keydown handler (and `_simulateKey` in tests) before the key reaches `held`.
`PlayerInput` (components/playerInput.ts) polls the action table every update in table order and sends messages to the object's
other components (axis messages only on value changes).

## 9k. Packages and Inspector buttons (milestone 17)
- editor/server/rsPackage.ts: `.rspackage` = gzip JSON `{ format: 1, kind: 'rspackage', files: [{ path, data }] }`; export follows
  `Assets/...` strings, `"type": "<Class>"` → the script exporting that class, relative script imports, glTF URIs; import keeps
  paths (new / same / conflict / overwritten). Routes `POST /__rs/api/package/export | import` (projectApi.ts), client
  `api.exportPackage / importPackage`, `editor.exportPackage(paths)` (download) / `importPackage(blob)` (dry run → confirm overwrite).
- reflection `@button(label?)` method decorator + `getButtons(ctor)` (TypeOptions.buttons first); the Inspector draws them.

## 9l. onEnable / onDisable (milestone 19)
"Live" = `enabled` and the object active in the hierarchy; `Component._enableCalled` remembers which of onEnable / onDisable ran
last and `Scene._setLive(c, live)` calls the other one on a change. The `enabled` setter calls it at once (play mode, after awake);
object update flags and folder activation are plain fields, so `Scene._syncLive()` compares every awoken component at the start of
each play frame (before Start). `_awake` calls onEnable only for live components; removal / destruction / `Scene.end` go through
`_destroyComponent` (onDisable when live, onDestroy when awoken, then `DestroySignal` aborted).

## 9m. Resources, asset loading by kind, cancellation (milestone 21)
- core Resources.ts: `Resources._setPaths(list)` (player: `resources` export of `virtual:rs/project` = plan files under
  `Assets/Resources/`; editor: `refreshFiles`), `pathOf(name)` matches with or without the extension, `load` / `loadAll(folder)` go
  through `Assets.load(path)` (prefab → Prefab, UserData, FSM / clip data, `.json` parsed, `TEXT_EXT` → string, `.bytes` / `.bin` →
  ArrayBuffer, else the path). The build plan always ships `Assets/Resources/**` (not scripts), JSON there is followed as usual.
- `Assets.loadText` (cached, invalidated with the JSON cache) / `loadBytes` (not cached).
- `Component.DestroySignal` (lazy AbortController, aborted by `_destroyComponent`); `Scene.wait(seconds, owner, signal)` with a
  signal rejects with `signal.reason` (AbortError) when it aborts first; without one the old behaviour stays (destroyed owner =
  never settles).

## 10. Linked folders / additive scenes
`Folder.scenePath` + `autoLoad`: the folder's content lives in another `.scn.json`. FolderJson `{ scene, autoLoad?, loaded? }`;
scene files write only the link (`serializeScene`), editor snapshots write the content inline with `loaded: true`
(`serializeScene(s, { inlineLinked: true })` — undo, play snapshot, prefab rebuilds; `deserializeScene` restores it without
fetching). `fillLinkedFolder` reads a scene file into a folder with `ctx.isFree` (keep saved ids unless the scene already uses
them; references follow the JSON ids) and adds objects through `scene.add` (lifecycle in play). `Folder.loadScene` goes through
the loader installed by sceneLoader.ts (also loads nested Auto Load links, never a scene inside itself); `sceneFromJson(j, path,
{ loadAllLinked })` loads Auto Load folders (games) or all (editor). `SceneManager.loadAdditive / unloadAdditive` reuse a linked
folder of that path or make an `_additive` root folder. Editor: `saveScene` also writes every loaded linked folder
(`serializeLinkedFolder`), `linkScene` (Hierarchy drop of a scene asset), `setLinkedLoaded`; a changed linked file reloads the
open scene like a changed scene file.

## 11. Nested prefabs
A prefab file may contain compact instances of other prefabs. `canonicalPrefab(A)` expands them (latest data, cached with
the nested prefabs' data as dependencies — stale when one changes) and annotates the tree: `npf` on a nested root, `npid` = the
object's id in the nested prefab's file; ids the outer file doesn't know yet get deterministic ids (`nestedId(outerRootId, pid)`,
≥ 1e9) so outer pids stay stable across sessions. A scene instance of A owns the nested objects (A pids in `_prefabId`, nested
marks in `_nestedPrefab` / `_nestedPid`; the nested root has no `prefab`), so overrides on them are A-instance overrides.
`serializePrefabTree(root)` writes a prefab file: real instances compact, and objects carrying nested marks compact again
against the nested prefab (`collapseInstance` with `nestedAccess`); Apply then moves every id into A's id space with
`remapJsonIds` (ids, references, override id maps, added children). createPrefab keeps instances inside nested and turns the
source object into a clean instance (same ids). The editor rebuilds the scene on any prefab file change (nesting).

## 12. Sky reflections
`EnvironmentRenderer.reflection` = an equirectangular copy of the sky (gradient drawn top-down into `__skyReflection`, or the sky
image with `EQUIRECTANGULAR_MODE`; separate textures because the dome samples by UV). The backend hands it to `MaterialCache`
at the start of each sync (one frame late); `apply` sets it as `reflectionTexture` on glossy / metallic materials with
per-material `reflectionFresnelParameters` (left = edge, right = facing; metals tinted by their colour) — the texture stays
shared — and lowers metal diffuse while a sky exists.

## 13. EventSystem pointer handlers (milestone 22)
core EventSystem.ts runs from `Scene._mouseHook` (MouseEvents.ts installs `dispatchPointerEvents` + `dispatchMouseEvents`) every
play frame after physics. Target = `uiHitTest(x, y)` (installed by the runtime UIRenderer: the shown `.rs-ui-el` under the point that
comes last in document order — children follow parents —, game-view coordinates turned into client ones through
`Input._element()`), else a physics ray from Camera.main (triggers included). Handlers bubble to the nearest ancestor defining
that method (`bubble`); one `PointerEventData` per frame (RE-style PascalCase members). Click = press and release resolved to the
same click receiver without a drag (5 px threshold); ClickCount counts presses on the same object within 0.35 s of play time.
State per scene in a WeakMap; nothing is ray-cast when no object handles pointer events (UI hit tests still set IsPointerOverUI).
Input listens to `pointerdown` / `pointerup` (not mouse*): Babylon's `preventDefaultOnPointerDown` swallowed the compatibility
mouse events, so real clicks never reached `Input` in the editor's Runtime view (synthetic `mousedown` in old e2e scripts hid it).

## 14. Custom shaders (milestone 24)
- core Shader.ts: `.shader` = text with `@properties` (`float|color|vector|texture name = default  // range a b`), optional
  `@vertex` (default `DEFAULT_VERTEX`: varyings vUV / vNormalW / vPositionW) and `@fragment`, GLSL in Babylon's WebGL 1 style.
  `parseShader` (never throws: `errors`), `completeShaderStage` adds missing `uniform` lines for used properties / built-ins after
  the precision line; `globals` = other `uniform _X` declarations. `Shader.setGlobal*` store values + `GlobalsVersion`.
- Material: `shader` (asset path) + hidden `shaderValues` (JSON text keyed by property name — a plain string so the file format
  needs no new field type); `ShaderValues` caches the parse by text; `setFloat / setColor / setVector / setTexture` rewrite it.
- `Assets.loadShader / getShader` (parsed, shared; invalidated with the text cache). The editor reloads a changed `.shader` file
  (`onFileChanged`), MaterialCache sees a new definition object and rebuilds the ShaderMaterial.
- render-babylon shaders.ts (optional module `shaders`): `create` = ShaderMaterial (attributes position / normal / uv, uniforms =
  built-ins + properties + globals), camera position on bind; `update` once per frame from `MaterialCache.get` (values, globals,
  `rs_Time`, brightest directional light, hemispheric ambient, blend / double-sided of the Material). The StandardMaterial is
  drawn while the shader text loads or when it has errors. Build plan: a shipped `.shader` needs `shaders` (and ships the
  `Assets/...` paths in it); scripts naming `Shader.setGlobal*` or `.shader` too.
- Inspector: `ShaderProperties` section on Material assets with a shader; Asset Browser Create ▸ Shader (`editor.createShader`).

## 15. Editor menu items (milestone 25)
core EditorMenu.ts: `@menuItem(path, opts)` on a static method records `{ path, owner, method }` (same path = replaced: live reload);
`syncScripts` hands every exported function of the script modules to `EditorMenu._setExports`, and `Items` lists only items whose
owner is one of them (deleted / replaced classes disappear). App.tsx merges them into the menu bar at render (`scriptMenuItems`:
path parts → submenus; a top part matching an existing menu appends after a separator, else a new menu before Help);
`editor.runMenuItem` fills `EditorContext` (scene, selected objects, selected asset), records one scene undo step in edit mode,
awaits the method, then `changed(true)`. Game builds ship such scripts only when their classes are used, like any script.

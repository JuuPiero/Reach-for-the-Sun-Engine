# PiaEngine feature parity checklist

The owner wants RS Engine to have every feature of PiaEngine (F:\Workspace\ts\PiaEngine — its README "Đối chiếu với Unity"
table, docs/ai/architecture.md and docs/ai/api are the reference), under RE-style names (`rs.*`) and the RE-like editor look.
Legend: `[x]` done, `[~]` partial (what is missing is said), `[ ]` missing. Keep this file current when a milestone lands.

Status 2026-12-22 (after milestones 20–25): 49 done, 12 partial, 21 missing (2026-11-28 after M6–M19: 44 / 10 / 27). Biggest
remaining core gaps, in a suggested order: 2D physics (+ tilemap), FSM layers / avatar masks, curve editor for clips, material post
effects / Graphics.blit, rich text (SDF) UI, action-map assets / control schemes, engine class tree-shaking inside @rs/core,
custom editor windows, mesh / convex colliders, then the large packages (netcode, ECS, Spine, visual scripting).

## Core / scripting
- [x] GameObject / Component / Transform, Folders, update / draw flags, tags, layers (16)
- [x] RE-style scripting names (PascalCase properties, camelCase methods, legacy aliases kept): docs/ai/naming.md
- [x] Behavior lifecycle: awake / start / update / lateUpdate / fixedUpdate / onDestroy, exceptions to the Console
- [x] onEnable / onDisable for component `enabled` changes, object / folder activation (next frame), awake and destruction
- [x] Fields: number / string / boolean / Vector3 / Color3 / enum / int / userdata / prefab / gameobject / asset, headers, ranges
- [~] Array / list fields of every field type in the Inspector (no nested serializable structs yet)
- [~] Inspector buttons (`TypeOptions.buttons`, `@button` on script methods), `visibleIf` / headers; no groups / custom drawers / custom inspectors yet
- [x] UserData (≈ ScriptableObject) with create menu, shared instance per file
- [x] Timers: `wait` / `invoke` / `invokeRepeating` / `cancelInvoke`, coroutines (`startCoroutine` with generators), `DestroySignal` + `wait(seconds, signal)` cancellation
- [x] Tween (numbers / Vector3 / Color3 fields)
- [~] Tween shortcuts (`Tween.move / rotate / scale / value`) + sequences (append / join / wait / call / loops); no tween component with edit preview
- [x] SaveData (≈ PlayerPrefs, namespaced localStorage)
- [x] Live script reload keeping data, MissingComponent kept on load
- [x] Resources-like loading by name (`Resources.load / loadAll`, `Assets/Resources/` always ships), `Assets.load(path)` by kind
- [x] Text / JSON / binary assets (`Assets.loadText / loadJson / loadBytes`, text files load as strings)
- [~] Editor scripting API: `@menuItem` static methods of project scripts (menu bar, submenus, validate, priority, one undo step, `EditorContext`); no custom windows / IMGUI yet
- [~] `.rspackage` export (with dependencies) / import; engine packages are workspace packages (@rs/navigation, @rs/gameplay) — no npm package manager window yet
- [ ] C# / visual scripting

## Scenes / prefabs
- [x] `.scn.json` scenes, linked folders (sub-scenes), additive load / unload, dontDestroyOnLoad
- [x] Prefabs: instances with overrides, prefab mode, apply / revert / unpack, nested prefabs
- [x] Undo / redo (scene snapshots), multi-select editing
- [x] Undo for asset edits: animation clips, UserData / materials, Motion FSMs (asset undo steps)
- [x] Find references in scene (objects / assets) and in project

## Rendering
- [x] Babylon backend mirroring scenes, primitives, glTF / GLB models, StandardMaterial assets (`.mat.json`), textures + tiling
- [x] Lights: directional (shadows) / point / spot / ambient
- [x] Environment: sky gradient / texture, fog, tone mapping, bloom / FXAA, sky reflections
- [x] Particle system (shape, rate, bursts, size / colour over life)
- [x] Debug.drawLine / drawRay
- [x] Skinned meshes + Motion (clips of the model, cross-fade, FSM)
- [x] Line renderer / trail renderer (camera-facing ribbons, start → end width / colour / alpha)
- [~] Low-level graphics: RenderTexture assets + Camera.targetTexture, runtime Texture2D (materials / sprites / UI); no Graphics.drawMesh / blit / material post effects / GL
- [~] Custom shaders (`.shader` files: properties + GLSL, Material inspector, optional build module) + shader globals (`Shader.setGlobal*`); no shader graph, no shadows / fog in custom shaders
- [ ] GPU instancing control, baked (GPU) animation crowds
- [ ] Reflection / light probes, skybox cubemaps
- [ ] Render pipeline asset with volumes (URP-like), camera stacking
- [~] Sprite rendering: SpriteRenderer (sheets, billboard, lit / unlit, sorting order) + SpriteAnimator; no sprite editor / 9-slice / sorting layers / masks / 2D pipeline
- [ ] Render stats window (draw calls / triangles) — the Runtime view overlay shows meshes / triangles

## Animation
- [x] Model clips driven by Motion, Motion FSM (`.fsm.json`) with parameters / transitions / conditions, FSM editor
- [~] Property animation clips (`.anim.json`, Animation component) + Animation window (dope sheet, record, preview, events, asset undo) — no curve editor / tangent handles yet
- [~] Animator-controller-like: blend-tree states (1D thresholds, 2D freeform) in Motion FSMs + FSM editor; no FSM layers / avatar masks yet
- [ ] Animancer-style code playback API

## Physics
- [x] Rapier: Collider (box / sphere / capsule / cylinder), RigidBody (dynamic / kinematic / static), CharacterController
- [x] Collision / trigger callbacks, raycast / overlapSphere, layers + collision matrix
- [x] Joints: fixed / hinge / ball / slider / spring / rope, limits, motors, break force + onJointBreak
- [ ] Mesh / convex colliders, compound edit-collider handles in the view
- [ ] 2D physics
- [ ] Choice of physics backend (builtin collision-only, cannon, ...)
- [x] Mouse events on colliders (onMouseEnter / Over / Exit / Down / Drag / Up / UpAsButton)

## Audio
- [x] AudioSource / AudioListener, spatial audio, one AudioContext
- [x] playOneShot, mixer groups (`AudioSource.group`, `AudioEngine.setGroupVolume`)

## UI
- [x] DOM overlay UI: Text / Image / Panel / Button, anchors, reference height scaling
- [x] Slider / Toggle (radio groups) / InputField / Dropdown / ScrollView (clipping = the scroll view; no separate Mask component)
- [x] Layout groups (vertical / horizontal / grid), fit content (content size fitter)
- [x] EventSystem pointer handlers on UI and 3D objects (`onPointerEnter / Exit / Down / Up / Click`, drag, scroll; bubbling; `EventSystem.IsPointerOverUI`)
- [ ] Text with rich text / SDF fonts (TextMeshPro-like)
- [ ] HTML/CSS UI documents (UI Toolkit-like)

## Input
- [x] Keys / mouse / gamepad / touch / pointer lock, input actions (Project Settings)
- [~] Rebinding + binding overrides + PlayerInput (Send Messages) + getVector; actions live in Project Settings (no separate action-map assets / control schemes / input debugger)

## Gameplay packages
- [x] Navigation: navmesh bake (colliders / meshes) + agents + carving obstacles + modifiers + NavMesh queries (package @rs/navigation)
- [x] Camera rigs: VirtualCamera (Fixed / Follow / Orbit / Dolly + LookAt) + CameraBrain (priority, blends, shake)
- [x] Splines (Catmull-Rom / linear, closed, arc length, nearest point) + SplineFollower + scene-view point handles (move gizmo, undo)
- [ ] Tilemap
- [ ] Spine
- [ ] Netcode (multiplayer)
- [ ] ECS
- [ ] Dependency injection
- [ ] Job system / workers

## Editor
- [x] RE-style layout after `002.jpg`: menubar + search, toolbar (history drop-downs, Target, layouts), Hierarchies (tools,
      lock, refresh interval), two-row Macro Shelf, Runtime view (View / Rendering, perf overlay), Inspector (UniversalPosition,
      Global / Local / General, component help), Asset Browser (history, Quick Access, filled tiles + status badges)
- [x] Gizmos move / rotate / scale + snap, editor camera, picking, collider wireframes, light / camera icons
- [x] Asset inspectors: UserData, material preview, scene, prefab, script, texture, audio
- [x] Project Settings (physics, layers, matrix, input), Build from the editor
- [x] Gizmos API for scripts (`onDrawGizmos` / `onDrawGizmosSelected`) + built-in gizmos (joints, light ranges, audio distances, camera frustum)
- [x] Profiler window (frame chart, sample tree, deep per component type, counters) + `Profiler.beginSample / endSample`
- [x] Console: click a log to select its object, collapsible stack traces, collapse duplicates, search
- [~] Game view aspect / device presets (letterboxed stage); no device frames / safe areas / DPR simulation
- [ ] AI agent bridge (MCP)
- [ ] Hosted editor

## Build
- [x] Web build, Rapier WASM as a file
- [x] Build stripping by reference + optional engine modules + build report (docs/ai/architecture.md §3a)
- [ ] Engine class tree-shaking inside @rs/core (pure class wrappers like PiaEngine's engineTreeShake.ts; core is ~105 KB)
- [x] Playable single-HTML target (`--target playable`); [ ] build targets from packages
- [ ] Texture / model compression in builds

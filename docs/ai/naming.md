# Scripting API naming (RE-style)

RS Engine's scripting API reads like RE Engine's publicly known scripting conventions (as seen in modding community docs), under
the engine's **own** namespace: `import * as rs from '@rs/core'` → `rs.GameObject`, `rs.Transform`, `rs.SceneManager`. Never the
`via.` namespace, Capcom names, logos or UI art.

## Rules
1. **Properties are PascalCase** (RE's `get_X` / `set_X` pairs become one accessor `X`): `go.Transform`, `t.LocalPosition`,
   `comp.GameObject`, `SceneManager.CurrentScene`, `Application.DeltaTime`.
2. **Methods stay camelCase** (as RE's are): `getComponent`, `createComponent`, `findGameObject`, `findComponents`, `lookAt`,
   `destroy`, `getJointByName`.
3. **Lifecycle methods** of `rs.Behavior` (RE's behaviour callbacks): `awake`, `start`, `update`, `lateUpdate`, `onDestroy`
   (+ `fixedUpdate`, `onEnable` / `onDisable`, physics / mouse messages — engine extras, camelCase like the RE ones).
4. **Old camelCase members are deprecated aliases** for scripts: they keep working forever (old scripts, engine internals use
   them), the docs, README and examples/Demo use the RE names. No `@deprecated` tag in the source (the engine itself uses
   them; the tag would strike through every engine file) — this table is the deprecation record.
5. **File formats do not change.** Scene / prefab / UserData keys and component field names (`Camera.fov`, `Mesh.material`…)
   are serialized keys and stay as they are, so no migration is needed. Component *types* keep their names (`Mesh`, `Motion`,
   `RigidBody`, `Behavior`… already RE-like).
6. New API added from now on follows rules 1–3 directly (the RE name is the primary one; add no camelCase alias).

## Table
| Class | RE-style name (use this) | Legacy alias (deprecated) | Notes |
|---|---|---|---|
| GameObject | `Name` | `name` | |
| | `Tag` | `tag` | |
| | `Layer` | `layer` | 0–15 |
| | `UpdateSelf` / `DrawSelf` | `updateSelf` / `drawSelf` | |
| | `Update` / `Draw` (read-only) | `activeInHierarchy` / `visibleInHierarchy` | effective state (parents + folders) |
| | `Active` | `active` | both flags |
| | `Transform` | `transform` | |
| | `Folder` | `folder` | |
| | `Components` | `components` | read-only list |
| | `Valid` (read-only) | `!destroyed` | |
| | `createComponent(type)` | `addComponent(type)` | |
| | `getComponent(type)` / `getComponents(type)` | (same) | |
| | `destroy()` / static `GameObject.destroy(go)` | `destroy()` | |
| Component / Behavior | `GameObject` | `gameObject` | |
| | `Transform` | `transform` | shortcut for `GameObject.Transform` |
| | `Enabled` | `enabled` | onEnable / onDisable in play |
| Transform | `Position` / `Rotation` | `position` / `rotation` | world, values (copies) |
| | `LocalPosition` / `LocalRotation` / `LocalScale` | `localPosition` / `localRotation` / `localScale` | live objects; setters copy + mark dirty |
| | `EulerAngle` / `LocalEulerAngle` | — / `localEulerAngles` | degrees |
| | `WorldMatrix` / `LocalMatrix` | `worldMatrix` / — | |
| | `AxisX` / `AxisY` / `AxisZ` | `right` / `up` / `forward` | world axes |
| | `Parent` | `parent` | Transform |
| | `Child` (first child) / `Next` (next sibling) | `children[0]` / — | RE-style tree walking |
| | `Children` | `children` | |
| | `Joints` / `getJointByName(name)` | — | every descendant Transform (bones of a model hierarchy) |
| | `GameObject` | `gameObject` | |
| | `setParent(p, keepWorld?)` / `lookAt(target)` / `translate` / `rotate` | (same) | |
| Folder | `Name` / `Path` / `Active` / `Parent` | `name` / `path` / `active` / `parent` | |
| | `Children` (sub-folders) / `GameObjects` | `folders` / `gameObjects` | |
| | `activate()` / `deactivate()` | `active = …` | |
| | `find(path)` | `findFolder(path)` | |
| Scene | `Name` / `Path` / `FrameCount` / `Time` | `name` / `path` / — / `time` | |
| | `findGameObject(name)` / `findGameObjects(name)` | `find(name)` / — | |
| | `findComponents(type)` / `findGameObjectsWithTag(tag)` | (same) / `findWithTag(tag)` | |
| | `createGameObject(name, where)` | (same) | |
| | `RootFolder` | `root` | |
| SceneManager | `CurrentScene` | `active` | |
| | `loadScene(path)` / `loadSceneAdditive(path)` / `unloadSceneAdditive(p)` | `load` / `loadAdditive` / `unloadAdditive` | |
| | `dontDestroyOnLoad(go)` | (same) | |
| Application | `DeltaTime` / `UnscaledDeltaTime` / `UpTime` / `FrameCount` / `TimeScale` | `deltaTime` / `unscaledDeltaTime` / `time` / `frameCount` / `timeScale` | |
| Component | `DestroySignal` (AbortSignal) | — | new (M21) |
| Resources / Assets | `Resources.load(name)` / `loadAll(folder)` / `Paths`, `Assets.load(path)` / `loadText` / `loadBytes` | — | new (M21) |
| EventSystem | `IsPointerOverUI` / `CurrentPointerObject` / `Enabled`; `PointerEventData.Position / Delta / Button / ClickCount / PointerPress / WorldPosition…`; handlers `onPointerEnter / Exit / Down / Up / Click`, `onBeginDrag / onDrag / onEndDrag`, `onScroll` | — | new (M22) |
| Shader / Material | `Shader.setGlobalFloat / Vector / Color / Texture`, `Shader.GlobalsVersion`; `material.setFloat / setColor / setVector / setTexture / getValue / clearValue`, `material.ShaderValues` | — | new (M24) |
| Editor scripting | `@menuItem(path, { priority, validate, shortcut })`, `EditorContext.Scene / Selection / SelectedAsset`, `EditorMenu.Items` | — | new (M25) |

Behaviors written against the old names keep compiling and running; mixing both in one script is fine.

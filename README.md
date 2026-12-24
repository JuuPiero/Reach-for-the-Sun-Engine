# RS Engine (Reach for the Sun)

Game engine chạy trên web, viết bằng TypeScript, quy trình làm việc theo phong cách RE Engine: scene là cây **Folder** chứa
**GameObject**, script là component `rs.Behavior`, dữ liệu tinh chỉnh là **UserData** (`.user.json`), prefab là `.pfb.json`,
scene là `.scn.json`. Hình ảnh vẽ bằng **Babylon.js 9**. Editor chạy trên trình duyệt với bố cục quen thuộc: Hierarchies,
Macro Shelf, Runtime view, Inspector (Global / Local), AssetBrowser, Console.

## Bắt đầu

```powershell
npm install
node scripts/rs.mjs editor examples/Demo     # mở editor cho project mẫu (http://localhost:5180)
node scripts/rs.mjs build examples/Demo      # build game web → examples/Demo/Build/Web (+ Build/build-report.txt)
node scripts/rs.mjs create D:\Games\MyGame   # tạo project mới (chép từ examples/Demo)
```

Project gồm `rs.project.json` (`name`, `startScene`, cài đặt Physics / Input — sửa bằng Edit ▸ Project Settings) và thư mục `Assets/` (scene, script, prefab, UserData, model `.glb`,
texture `.png/.jpg`). Mọi tham chiếu tới asset đều là **đường dẫn trong project** (`Assets/UserData/PlayerParam.user.json`).

## Khái niệm

- **GameObject**: tên, tag, Transform (vị trí / xoay / scale cục bộ, cha – con) và danh sách component. Hai cờ như RE:
  **Update Self** (component có chạy không) và **Draw Self** (có vẽ không).
- **Folder**: nhóm GameObject trong scene; tắt folder là tắt (không chạy, không vẽ) mọi thứ bên trong.
- **Component dựng sẵn**: Mesh (Box / Sphere / Cylinder / Capsule / Plane / Ground / Torus hoặc model glTF; màu, texture,
  tiling, emissive, specular, đổ bóng / nhận bóng), Camera (FOV, near / far, màu nền, Main), DirectionalLight (có bóng),
  PointLight, SpotLight, AmbientLight (ánh sáng bầu trời / mặt đất).
- **Script** (`Assets/**/*.ts`): mỗi class export kế thừa `Behavior` thành một component (menu Add Component ▸ Scripts).
  Vòng đời: `awake` (khi tạo) → `onEnable` → `start` (trước update đầu tiên) → `update` → `lateUpdate` mỗi frame → `onDisable` →
  `onDestroy`; bật / tắt `enabled` khi đang chơi gọi `onEnable` / `onDisable`.
  Field public kiểu số / chuỗi / bool / `Vector3` / `Color3` tự hiện trong Inspector và được lưu; `@field({...})` thêm thông tin
  (khoảng giá trị, enum, header, tham chiếu `userdata` / `prefab` / `gameobject` / `asset`).

```ts
import { Application, Behavior, Input, field, type Prefab } from '@rs/core';
import type { PlayerParam } from './PlayerParam';

export class Player extends Behavior {
  @field({ type: 'userdata', userDataType: 'PlayerParam' }) param: PlayerParam | null = null;
  @field({ type: 'prefab' }) bullet: Prefab | null = null;

  update(): void {
    const speed = this.param?.moveSpeed ?? 5;
    this.Transform.translate(Input.axis('KeyA', 'KeyD') * speed * Application.DeltaTime, 0, 0);
    if (Input.getKeyDown('Space')) this.bullet?.instantiate(this.Transform.Position);
  }
}
```

- **UserData**: class export kế thừa `UserData` (ví dụ `PlayerParam` với `moveSpeed`, `jumpHeight`); tạo file trong AssetBrowser
  (Create ▸ UserData ▸ PlayerParam), chỉnh trong Inspector (tự lưu), gán vào field của component. Mọi component dùng chung
  một bản của mỗi file.
- **Prefab**: kéo một GameObject từ Hierarchies vào AssetBrowser để tạo `.pfb.json` (object đó thành instance của prefab);
  kéo prefab vào Hierarchies / Runtime view để đặt; trong script gọi `prefab.instantiate(vịTrí, folder)`. Xem mục Prefab bên dưới.
- API khác: `Application.DeltaTime / UpTime / TimeScale / FrameCount`, `Input.getKey / getKeyDown / axis / mouseX…`, `Debug.log / warn / error`
  (hiện ở Console), `this.scene.findGameObject('Tên')`, `findGameObjectsWithTag`, `findComponents`, `this.GameObject.destroy()`.

### Quy ước tên API (kiểu RE)
Thuộc tính viết **PascalCase**, phương thức viết **camelCase** (giống quy ước script của RE Engine), trong namespace riêng của
engine (`import * as rs from '@rs/core'` → `rs.GameObject`, `rs.Transform`…):

| Dùng | Thay cho (tên cũ, vẫn chạy) |
|---|---|
| `go.Name`, `go.Tag`, `go.Layer`, `go.UpdateSelf`, `go.DrawSelf`, `go.Transform`, `go.Folder`, `go.Components`, `go.Valid` | `name`, `tag`, `layer`, `updateSelf`, `drawSelf`, `transform`, `folder`, `components`, `!destroyed` |
| `go.createComponent(T)` | `addComponent(T)` |
| `t.Position`, `t.Rotation`, `t.LocalPosition`, `t.LocalRotation`, `t.LocalScale`, `t.LocalEulerAngle`, `t.EulerAngle` | `position`, `rotation`, `localPosition`… |
| `t.Parent`, `t.Child`, `t.Next`, `t.Joints`, `t.getJointByName('Hand')`, `t.AxisX/Y/Z`, `t.WorldMatrix` | `parent`, `children[0]`, `right / up / forward`, `worldMatrix` |
| `this.GameObject`, `this.Transform`, `this.Enabled` | `gameObject`, `transform`, `enabled` |
| `scene.findGameObject(n)`, `findGameObjects(n)`, `findGameObjectsWithTag(t)`, `scene.RootFolder`, `scene.FrameCount` | `find`, `findWithTag`, `root` |
| `folder.activate()` / `deactivate()`, `folder.find('A/B')`, `folder.Children`, `folder.GameObjects` | `active = …`, `findFolder`, `folders`, `gameObjects` |
| `SceneManager.CurrentScene`, `loadScene`, `loadSceneAdditive`, `unloadSceneAdditive` | `active`, `load`, `loadAdditive`, `unloadAdditive` |
| `Application.DeltaTime`, `UnscaledDeltaTime`, `UpTime`, `FrameCount`, `TimeScale` | `deltaTime`, `unscaledDeltaTime`, `time`, `frameCount`, `timeScale` |
| `this.DestroySignal`, `Resources.load(name)`, `Assets.load(path)` | (mới) |

Tên cũ vẫn dùng được (script cũ không phải sửa); file scene / prefab / UserData không đổi. Bảng đầy đủ: `docs/ai/naming.md`.

## Vật lý (Rapier)

- **Collider** (Box / Sphere / Capsule / Cylinder; Center, Size, Radius, Height, Is Trigger, Friction, Restitution): không có
  RigidBody thì là vật tĩnh; collider ở object con của một RigidBody thuộc về body đó (ghép nhiều hình).
- **RigidBody**: Dynamic (mô phỏng) / Kinematic (đi theo Transform — ví dụ khối xoay bằng script vẫn đẩy được vật khác) /
  Static; Mass, Damping, Use Gravity, CCD, khoá xoay theo trục. Script: `velocity`, `addForce`, `addImpulse`, `addTorque`,
  `syncFromTransform()` (sau khi tự dời vật).
- **CharacterController**: capsule di chuyển bằng `move(dịchChuyển)` — trượt theo tường, tự bước lên bậc (Step Offset), không
  leo dốc quá Slope Limit, bám đất; `isGrounded`, `velocity`.
- Callback trên Behavior: `onCollisionEnter / onCollisionExit(collision)` (object kia, điểm, pháp tuyến),
  `onTriggerEnter / onTriggerExit(object)`, `fixedUpdate()` (mỗi bước vật lý, 60 lần / giây).
- Truy vấn: `Physics.raycast(gốc, hướng, khoảngCách, { ignore, triggers, layerMask })`, `Physics.overlapSphere(tâm, bánKính, {…})`,
  `Physics.gravity`.
- **Layer**: mỗi GameObject có một layer (ô chọn cạnh Tag trong Inspector, 16 layer; đặt tên trong Project Settings ▸ Physics).
  Ma trận va chạm quyết định layer nào va chạm / kích trigger với layer nào; truy vấn lọc bằng
  `layerMask: Physics.layerMask('Ground', 'Enemy')` (mặc định bỏ qua layer "Ignore Raycast").
- Bản build chỉ kèm Rapier khi nội dung được ship dùng vật lý (scene / prefab / script nhắc tới Collider, RigidBody,
  CharacterController hoặc Physics) — xem mục Build game. Runtime view vẽ khung dây collider của object đang chọn (xanh lá = vật cản, vàng = trigger); nút **Colliders**
  để hiện tất cả.

- **Joint** (Add Component ▸ Physics ▸ Joint, Macro Shelf ▸ Dynamics ▸ Hinge / Ball / Spring): nối body của object (cần RigidBody
  Dynamic) với **Connected Body** hoặc một điểm cố định trong thế giới. Loại: Fixed (hàn chặt), Hinge (bản lề quanh Axis, giới
  hạn góc Min / Max độ, motor độ / giây), Ball (khớp cầu), Slider (trượt dọc Axis, giới hạn mét, motor m/s), Spring (lò xo về
  Rest Length, Stiffness, Damping), Rope (dây, tối đa Rest Length). Anchor tính theo không gian của object; Connected Anchor tự lấy
  vị trí lúc tạo (hoặc tắt Auto Connected Anchor để tự nhập). Break Force > 0: vượt lực này thì khớp gãy, script nhận
  `onJointBreak(lực)` và component bị tắt (lực ước tính từ chuyển động của body). Runtime view vẽ anchor / trục / đường nối (cam).
- **Chuột trên collider** (khi Play): `onMouseEnter / onMouseOver / onMouseExit / onMouseDown / onMouseDrag / onMouseUp /
  onMouseUpAsButton()` trên script của object có collider (hoặc cha gần nhất có hàm đó) — tia từ Camera.main qua con trỏ.

## Motion (animation)

- **Motion** (đặt cùng object có Mesh dạng Model `.glb`/`.gltf`): phát các clip animation của model, chuyển clip có làm mờ
  (Cross Fade), Speed, Loop. Ô **Clip** là danh sách clip đọc từ model. Bật **Update In Edit** để xem animation ngay trong editor.
- **MotionFsm** (`.fsm.json`, tạo bằng Create ▸ Motion FSM): máy trạng thái — Parameters (float / bool / trigger), States (tên,
  clip, speed, loop), Transitions (từ state / Any State → state, điều kiện theo tham số, Exit Time, thời gian chuyển). Chỉnh trực
  tiếp trong Inspector, tự lưu, object đang chạy nhận thay đổi ngay. Script điều khiển: `motion.setFloat('speed', v)`,
  `setBool('grounded', true)`, `setTrigger('jump')`, `play('Run', 0.2)`, đọc `state`, `currentClip`, `normalizedTime`.
- Demo: robot (model sinh bởi `node scripts/gen-demo-assets.mjs`) có các clip Idle / Walk / Run / Jump; WASD để đi, Shift để
  chạy, Space để nhảy; thùng gỗ / bóng là vật Dynamic, cầu thang và dốc là vật tĩnh, coin là trigger.

- **Skinned mesh**: model glTF / GLB có skin (xương) chạy trực tiếp — Motion điều khiển các clip của nó như model thường (cross-fade,
  FSM). Demo: xúc tu `Assets/Models/Tentacle.glb` (4 xương, clip Idle / Wiggle, tạo bằng `scripts/gen-skinned.mjs`) trong folder Gimmick.
- **Blend tree** (nút **BT** cạnh mỗi state trong editor FSM): state trộn nhiều clip cùng nhịp theo tham số float — **1D** (mỗi clip
  một ngưỡng, ví dụ Idle 0 / Walk 2 / Run 6 theo `speed`) hoặc **2D freeform** (mỗi clip một điểm x / y theo hai tham số, ví dụ đi
  tiến / lùi / ngang). Thời gian các clip được chuẩn hoá nên bước chân khớp nhau; `motion.blendWeights` cho trọng số hiện tại.

## Animation clip (cửa sổ Animation)

- **Clip** `.anim.json` (Create ▸ Animation Clip, hoặc nút New Clip của cửa sổ): các track = đường dẫn object con + thuộc tính
  (`position.x/y/z`, `rotation.x/y/z` độ, `scale.x/y/z`, `active`, field số / bool / Vector3 / Color3 của component, ví dụ
  `Mesh.color.r`, `PointLight.intensity`), mỗi track một danh sách key; nội suy Linear / Smooth / Step; Length, FPS, Loop;
  event (gọi `method(arg)` trên component của object khi thời gian đi qua).
- **Animation** (component): `clip` (+ danh sách `clips`), Play On Start, Speed, Wrap (theo clip / Loop / Once / PingPong).
  Script: `play(path?)`, `stop()`, `pause()`, `resume()`, `sample(t)`, `time`, `normalizedTime`, `isPlaying`.
- **Cửa sổ Animation** (Windows ▸ Animation, Ctrl+6, Macro Shelf ▸ Motion ▸ Anim Win): dope sheet của object đang chọn (hoặc cha
  gần nhất có Animation): chọn clip, New Clip, Add Property (theo object con ▸ nhóm ▸ thuộc tính), thước thời gian (click / kéo
  để tua), Play xem trước (Space), nhảy key trước / sau, **Record** (●: sửa object bằng Inspector / gizmo thì thành key tại vị trí
  đầu đọc), ô giá trị của từng track (gõ = đặt key), ◆ thêm key, kéo key theo thời gian, Delete xoá key đang chọn, Ctrl + lăn
  chuột để zoom, sự kiện (Event). Khi xem trước, scene hiện tư thế của clip; tắt xem trước / Play / Save trả scene về như cũ (thay
  đổi khi xem trước không vào scene). Sửa clip có Undo / Redo (Ctrl+Z) như sửa scene, file ghi sau 300 ms.

## UI: control và layout

- Control (Macro Shelf ▸ UI, Add Component ▸ UI): **UISlider** (value, min / max, Whole Numbers, màu track / fill / handle),
  **UIToggle** (isOn, nhãn, Group = các toggle cùng tên nhóm dưới cùng cha thành nút radio), **UIInputField** (text, placeholder,
  Max Length, Password), **UIDropdown** (danh sách Options, value = chỉ số), **UIScrollView** (vùng cắt + cuộn con: lăn chuột, kéo
  thanh cuộn, `scrollTo(0..1)`; tạo kèm object Content tự cao theo nội dung). Mỗi control có Target + Method (gọi
  `method(giáTrị)` như nút bấm) và API script: `onValueChanged(fn)`, `setValue(v)` / `setOn(b)`, InputField `onEndEdit(fn)`.
  Khi chơi, gõ trong InputField không điều khiển game.
- **UILayoutGroup**: xếp các con UI theo chiều dọc / ngang / lưới (Spacing, Padding, Child Alignment, Control Child Width /
  Height kéo giãn con, Cell Width / Height cho lưới), **Fit Content** = tự đổi cỡ theo nội dung (dùng cho Content của Scroll View).

## Profiler và Console

- **Profiler** (Windows ▸ Profiler, Ctrl+7, Macro Shelf ▸ Profiler): ghi từng frame khi cửa sổ mở (cả edit lẫn play): biểu đồ
  cột theo frame (Scripts / Physics / Render / khác, vạch 60 / 30 fps), bấm một cột để dừng và xem frame đó: cây mẫu đo (ms, %
  frame, số lần gọi) — Start, FixedUpdate, Physics, Update, Timers / Tweens, LateUpdate, Render; **Deep** = thời gian theo từng loại
  component; bộ đếm (object, bước vật lý, mesh, tam giác). Script tự đo: `Profiler.beginSample('AI')` … `Profiler.endSample()`
  (lồng nhau được, không tốn gì khi Profiler tắt — kể cả trong bản build).
- **Console**: Collapse (gộp dòng trùng kèm số lần), ô tìm kiếm, lỗi nhiều dòng (stack) chỉ hiện dòng đầu — bấm mũi tên để mở,
  bấm dòng nhắc tới object để chọn nó.

## Navigation (navmesh)

Gói `@rs/navigation` (script: `import { NavMesh, NavMeshAgent } from '@rs/navigation'`; bản build chỉ kèm khi scene dùng
component navigation hoặc script import gói):

- **NavMeshSurface** (Macro Shelf ▸ Nav ▸ Surface): nút **Bake** trong Inspector nướng navmesh từ collider (mặc định) hoặc Mesh
  primitive của cả scene (hoặc chỉ con của object): Agent Radius / Height, Max Slope, Step Height, Voxel Size, Min Region Area;
  dữ liệu lưu trong scene, Undo được; viền navmesh vẽ màu xanh lơ trong Runtime view.
  Nướng lúc chạy: `await surface.bakeAsync()` (ở nền trong Web Worker, game không khựng, agent vẫn đi trên navmesh cũ cho tới
  khi có bản mới — nút **Bake** cũng dùng cách này) hoặc `buildNavMesh()` (nướng ngay). Bản build playable (một file HTML)
  không chứa được worker nên `bakeAsync()` ở đó vẫn chạy trên luồng chính.
- **NavMeshAgent**: `setDestination(p)` tìm đường (A* + kéo thẳng góc), tăng tốc / quay / phanh (Speed, Angular Speed,
  Acceleration, Stopping Distance, Auto Braking), giữ khoảng cách với agent khác, tự tìm đường lại khi navmesh đổi; `arrived`,
  `remainingDistance`, `path`, `warp(p)`, `resetPath()`, `isStopped`.
- **NavMeshObstacle** (Carve): khoét hộp của nó khỏi navmesh khi Play (agent tìm đường vòng / báo PathPartial).
  **NavMeshModifier**: bỏ object khỏi bake hoặc đổi vùng (Not Walkable…).
- `NavMesh.calculatePath(a, b, NavMesh.allAreas, path)`, `NavMesh.samplePosition(p, maxDist)`, `NavMesh.raycast(a, b)`,
  `NavMesh.findClosestEdge(p)`.

## Spline và camera rig

Gói `@rs/gameplay` (bản build chỉ kèm khi dùng):

- **Spline** (Macro Shelf ▸ Common ▸ Spline): đường cong qua danh sách Points (cục bộ), Catmull-Rom hoặc Linear, Closed; vẽ màu
  vàng trong Runtime view (điểm điều khiển khi chọn). Script: `evaluate(t)`, `tangent(t)`, `length`, `evaluateDistance(d)`,
  `tAtDistance(d)`, `nearestT(p)`. **Sửa điểm trong Runtime view**: chọn object có Spline → mỗi điểm có một chấm vàng, bấm chấm để gắn
  gizmo Move vào điểm đó, kéo để dời (Undo được); chọn object khác thì các chấm biến mất. **SplineFollower**: chạy object dọc spline (Speed, Loop / PingPong / Once, quay theo hướng đi).
- **Camera rig** kiểu Cinemachine: **VirtualCamera** (Priority, Follow / Look At, Body = Fixed / Follow (offset, theo hướng mục
  tiêu, damping) / Orbit (distance, yaw / pitch, chuột phải hoặc cần phải để xoay) / Dolly (chạy trên một Spline, điểm gần mục tiêu
  nhất), Aim = LookAt, FOV) và **CameraBrain** trên camera thật: dùng virtual camera ưu tiên cao nhất, chuyển mượt (Blend Time),
  `brain.shake(biênĐộ, giây)` rung camera, `vcam.moveToTop()`. Macro Shelf ▸ Camera ▸ VCam / Orbit (theo object đang chọn) / Brain.

## Sprite (2D trong thế giới 3D)

- **SpriteRenderer** (Macro Shelf ▸ Primitive ▸ Sprite, hoặc kéo ảnh .png từ Asset Browser thả vào Runtime view — thả lên một sprite
  có sẵn thì đổi ảnh của nó): ảnh có kích thước = pixel / Pixels Per Unit, Color + Alpha, Flip X / Y, Billboard (None / Full /
  Upright = chỉ xoay quanh trục Y), Lit (chịu ánh sáng) hay không, **sprite sheet** (Columns × Rows, Frame từ góc trên trái),
  Sorting Order (sprite chồng nhau).
- **SpriteAnimator**: chạy các frame From..To của sheet với FPS, Loop, Play On Start; `play(from, to)`, `stop()`.
- Ảnh mẫu `Assets/Textures/GemSheet.png` (4 × 2 frame, tạo bằng `node scripts/gen-demo-textures.mjs`).

## Đồ hoạ cấp thấp: Render Texture, Texture2D

- **Render Texture** (`.rt.json`, Create ▸ Render Texture; Width / Height / Clear Color): gán vào **Camera ▸ Target Texture** →
  camera đó vẽ vào texture (không vẽ ra màn hình); dùng file `.rt.json` làm texture của Material / Mesh (màn hình camera an ninh,
  gương, minimap). Macro Shelf ▸ Camera ▸ **Monitor** tạo sẵn: Render Texture + camera + tấm màn hình. Vật đang hiện texture đó
  không được vẽ vào chính nó.
- **Texture2D** (script): `const t = new Texture2D(64, 64); t.fill(màu); t.setPixel(x, y, màu, alpha); t.apply();` rồi dùng
  `t.ref` ở bất cứ chỗ nào nhận đường dẫn ảnh (`material.texture`, `sprite.sprite`, `uiImage.image`); `getPixel`, `destroy()`.
  Hàng điểm ảnh từ trên xuống.
- Bản build chỉ kèm phần này (module `graphics`) khi scene dùng file `.rt.json` hoặc script nhắc `Texture2D` / `RenderTexture`.

## Scene mẫu Showcase

`Assets/Scenes/Showcase.scn.json` gom các tính năng mới: sprite động, spline + vật chạy kèm vệt trail, line laser, cửa bản lề có
motor, cột chạy clip animation (`Assets/Animations/PillarBob.anim.json`), navmesh + 3 agent đi lang thang (script `Wanderer.ts`),
camera orbit (giữ chuột phải để xoay) qua VirtualCamera + CameraBrain. Build riêng: `node scripts/rs.mjs build examples/Demo
--scenes Assets/Scenes/Showcase.scn.json` (26 file / 4,7 MB, bỏ particle / environment / model glTF / post…).

## Line / Trail Renderer

- **LineRenderer**: đường gấp khúc qua danh sách **Positions** (cục bộ, hoặc toạ độ thế giới với Use World Space), Loop, độ rộng
  Start / End Width, màu + alpha từ đầu đến cuối, Additive (phát sáng). Luôn quay về phía camera. Script: `positionCount`,
  `setPosition(i, p)`, `getPosition(i)`, `setPositions(list)`.
- **TrailRenderer**: vệt theo đường object đã đi trong `time` giây (khi Play), điểm mới sau mỗi Min Vertex Distance, rộng / màu /
  alpha từ đầu (object) đến đuôi, `emitting`, `clear()`.
- Macro Shelf ▸ VFX ▸ Line / Trail thêm vào object đang chọn.

## Input: PlayerInput, đổi phím

- **PlayerInput** (Macro Shelf ▸ Common ▸ Input): gửi các action của Project Settings ▸ Input tới script cùng object — nút:
  `onJump()` khi bấm, `onJumpReleased()` khi thả; trục: `onHorizontal(giáTrị)` mỗi khi giá trị đổi. `pad` = tay cầm số mấy (nhiều
  người chơi), `actions` giới hạn danh sách (trống = tất cả).
- `Input.getVector('Horizontal', 'Vertical')` → `{ x, y }` (chéo không nhanh hơn).
- **Đổi phím**: `await Input.rebind('Jump')` — phím bấm tiếp theo thành phím mới (Escape = huỷ, trả về null); `Input.saveBindings()`
  (JSON các action đã đổi, lưu bằng SaveData), `Input.loadBindings(json)`, `Input.resetBindings()`.

## Script: coroutine, tween nâng cao, âm thanh theo nhóm

- **Coroutine**: `this.startCoroutine(function* () { yield; /* frame sau */ yield 0.5; /* nửa giây */ yield fetch(...); yield* khác(); })`
  — `stopCoroutine(handle)`, `stopAllCoroutines()`, tự dừng khi object bị xoá.
- **Tween**: `Tween.move(go, vịTrí, giây)`, `Tween.rotate(go, gócĐộ, giây)`, `Tween.scale(go, 2, giây)`, `Tween.value(từ, đến, giây, v => …)`;
  **chuỗi**: `Tween.sequence().append(() => Tween.move(...)).join(() => Tween.scale(...)).wait(0.3).call(fn).setLoops(2).play()`
  (append = lần lượt, join = chạy cùng bước trước), `kill()`.
- **Nhóm âm thanh** (mixer): AudioSource có `group` (Music, SFX…); `AudioEngine.setGroupVolume('Music', 0.5)` chỉnh cả nhóm.

## Script: mảng, invoke lặp lại, gizmo

- Field mảng: `positions = [new Vector3(...)]` (mảng public có phần tử đầu tự nhận kiểu) hoặc
  `@field({ type: 'gameobject', array: true }) targets: GameObject[] = []` (mọi kiểu field). Inspector: số phần tử, nút +,
  từng phần tử (xoá bằng thùng rác), một lần Undo cho mỗi thay đổi.
- `this.invokeRepeating(fn, delay, interval)` (theo lưới thời gian, không trôi), `this.cancelInvoke()` huỷ cả `invoke` đang chờ.
- `onDrawGizmos()` / `onDrawGizmosSelected()` (chỉ trong editor): vẽ bằng `Gizmos.color`, `Gizmos.matrix`, `drawLine`, `drawRay`,
  `drawWireCube`, `drawWireSphere`, `drawWireCircle`, `drawCross`. Editor tự vẽ: Joint, tầm chiếu Point / Spot light, khoảng
  Min / Max của AudioSource 3D, khung nhìn Camera (khi chọn). Nút icon đèn của Runtime view bật / tắt gizmo.

## Editor

- **Hierarchies**: cây Folder / GameObject (folder chữ xanh đậm, object chữ nghiêng), hai nút bật/tắt Update / Draw ở đầu mỗi
  dòng, mũi tên mở / đóng, tìm kiếm. Kéo thả để đổi cha / đổi folder / sắp xếp (thả vào giữa dòng = làm con, mép trên / dưới =
  chèn trước / sau), F2 hoặc double-click để đổi tên, chuột phải: Create, Rename, Duplicate, Create Prefab, Unparent, Delete.
  Thanh công cụ: chọn cha, làm mới, thu gọn / mở hết, hiện object đang chọn, tạo folder / object, ô **chu kỳ làm mới** khi Play
  (100 ms – 2 s). Cột thứ ba của mỗi dòng là **khoá** (object khoá — và con của nó — không chọn được bằng click trong Runtime view;
  lưu riêng cho editor, không vào file scene). Ô tìm kiếm: tên, hoặc `t:Collider` để lọc theo loại component.
- **Macro Shelf**: hai hàng tab (Common, Primitive, Light, Camera, Collision, Dynamics, Motion, Material, VFX, Env, UI, Sound,
  Asset, Render, Debug, Profiler, Viewer) với nút vuông bấm một lần: tạo object, **thêm component cho các object đang chọn**
  (Collision ▸ Box / Sphere / Capsule / Trigger, Dynamics ▸ Dynamic / Kinematic / Character), Group, đặt object theo camera
  editor (Camera ▸ To View), đổi chế độ vẽ, bật tắt collider / lưới / icon / bảng hiệu năng.
- **Runtime view**: camera editor — giữ chuột phải để nhìn + W/A/S/D/Q/E để bay (lăn chuột khi đang giữ để đổi tốc độ, Shift
  để nhanh), chuột giữa để kéo ngang, lăn chuột để tiến / lùi, Alt + chuột trái để xoay quanh, F để nhìn vào object đang chọn.
  Click để chọn (Ctrl / Shift để chọn thêm), gizmo Move / Rotate / Scale (W / E / R), Local / Global, lưới, viền cam cho object
  đang chọn, icon cho đèn / camera. Thả prefab / model `.glb` từ AssetBrowser vào view để đặt tại điểm chuột.
  View: Default (edit = camera editor, play = camera game) / Editor Camera / Game Camera. Ô **tỉ lệ / thiết bị** (Free Aspect,
  16:9, 9:16, 4:3, 1:1, Phone 390×844 dọc / ngang, Tablet…): khung game (canvas + UI) được thu về đúng tỉ lệ, viền sọc xung quanh. **Rendering**: Default / Wireframe /
  Points / Bounding Boxes / No Post Effects. Thanh công cụ còn có Snap (0,5 m / 15°), icon đèn & camera, collider, UI, chụp ảnh
  view (PNG), **bảng hiệu năng** góc trên trái (FPS, thời gian frame / update / render kèm thanh, số object / mesh / tam giác /
  hạt / xương, bộ nhớ), tắt tiếng, phóng to view.
- **Inspector**: tên, tag, Update / Draw, **Add Component**, Transform **Global** (Position / Rotation / Scale) và **Local**,
  từng component có checkbox bật / tắt, nút xoá, các field (kéo nhãn X/Y/Z để thay đổi nhanh, phím ↑ / ↓ tăng giảm, gõ biểu
  thức `2*3`); **UniversalPosition** (vị trí thế giới) trên cùng, nhóm General (Id, cha, folder, khoá, resetTransform); header
  component có nút **?** (giải thích) và menu ⋮ (Reset, Move Up / Down, Remove). Chọn asset trong AssetBrowser: UserData chỉnh trực tiếp, scene (Open), prefab (Add to Scene), script (các class
  định nghĩa, Open in VS Code), texture (xem trước), material (quả cầu xem trước + chỉnh), âm thanh (Play / Stop, thời lượng).
- **AssetBrowser**: cây thư mục + Favorites, breadcrumb, ô asset có icon màu theo loại (Scene tím, Prefab xanh dương, UserData
  hồng, Script xanh lá, Model, Texture có ảnh thu nhỏ). Create ▸ Folder / Scene / Script / UserData, F2 đổi tên, Del xoá,
  double-click mở (thư mục, scene, script trong VS Code), kéo ô vào thư mục để di chuyển. Thanh trên: Import (chép file từ máy —
  cũng có thể kéo file từ Explorer thả vào), Save All, Back / Forward / Up, đường dẫn dạng `Assets ▸ Scripts ▸`, đổi cỡ ô (lớn /
  nhỏ / danh sách). **Quick Access**: kéo thư mục vào để ghim. Lọc theo loại asset, nút ★ = Favorites, mỗi ô có dấu trạng thái
  (xanh = đã lưu, cam = scene đang mở có thay đổi chưa lưu), chân trang "Total: N Assets".
- **Play** (Ctrl+P) / Pause / Step / Stop: game chạy ngay trong Runtime view; Stop trả scene về như trước khi Play (giống RE,
  thay đổi trong lúc chơi không được giữ). Undo / Redo (Ctrl+Z / Ctrl+Y; mũi tên ▾ cạnh nút = lịch sử, nhảy nhiều bước một lần),
  Duplicate (Ctrl+D), Group (Ctrl+G), Save (Ctrl+S), Save All (Ctrl+Alt+S: scene, sub-scene, UserData đang chờ ghi). Menu:
  File / Edit / View / GameObject / Component / Project / Windows / Develop / Help; ô Layout(…) ở góc phải chọn bố cục cửa sổ.
- **Live coding**: sửa / thêm script là editor nạp lại ngay, component trong scene dùng class mới mà không mất dữ liệu. Script
  lỗi / bị xoá: component thành "missing script" nhưng dữ liệu vẫn được giữ và lưu lại.
- File ▸ **Build Game (Web)**: build ngay từ editor, kết quả ghi ở Console.

- **Chọn nhiều object**: sửa Transform chỉ áp trục vừa đổi cho tất cả (giữ nguyên các trục khác), sửa field của component có ở
  mọi object đã chọn; một lần Undo hoàn tác cả nhóm.
- **Undo cho asset**: sửa UserData / Material trong Inspector, sửa Motion FSM, sửa clip animation đều Undo / Redo được (file
  được ghi lại theo).
- **Gói asset `.rspackage`**: chuột phải asset / thư mục ▸ Export Package… (hoặc Project ▸ Export Package…) tải về một file
  `.rspackage` gồm asset đó và mọi thứ nó tham chiếu (material, texture, script của component, UserData, model glTF…);
  Project ▸ Import Package… chép vào đúng đường dẫn cũ (file đã có giống hệt thì bỏ qua, khác nội dung thì hỏi có ghi đè không).
- **Nút trong Inspector cho script**: `@button('Tạo lại') rebuild() { … }` (import `button` từ '@rs/core') hiện một nút cuối
  component; bấm trong edit mode, Undo được.
- **Tìm tham chiếu**: chuột phải object ▸ Find References In Scene (lọc Hierarchies: `ref:<id>`), chuột phải asset ▸ Find
  References In Scene (`asset:<đường dẫn>`) / In Project (danh sách file nhắc tới asset, in ra Console).
- Scene đang mở bị sửa từ ngoài (editor khác, git…): tự nạp lại nếu chưa có thay đổi chưa lưu, nếu có thì Console cảnh báo
  (File ▸ Reload Scene để lấy bản trên đĩa).
- Giao diện theo phong cách RE Engine: panel xám đậm, viền xanh cho panel đang dùng, tên trong Hierarchies in nghiêng (folder xanh), Macro Shelf dạng tab chữ + nút vuông nhãn xanh; mọi control (menu, ô chọn, checkbox, thanh trượt, ô màu, ô số X/Y/Z) đều tự vẽ.

## Âm thanh

- **AudioSource** (Add Component ▸ Audio): `clip` (wav / mp3 / ogg trong Assets), volume, pitch, loop, Play On Start, Spatial
  (âm 3D, nhỏ dần theo khoảng cách minDistance → maxDistance tính từ AudioListener). Script: `play()`, `stop()`, `pause()`,
  `isPlaying`, `playOneShot(path, volume)` (hiệu ứng ngắn, nhiều cái chồng nhau được).
- **AudioListener**: "tai" của game, thường gắn vào camera (Create ▸ Camera và scene mới tự thêm).
- `AudioEngine.masterVolume`, `AudioEngine.muted`. Trình duyệt chỉ cho phát tiếng sau lần bấm phím / chuột đầu tiên — engine tự
  mở khoá khi đó.

## UI trong game

Component UI (Add Component ▸ UI hoặc tab **UI / Audio** của Macro Shelf) vẽ đè lên game bằng HTML, theo độ phân giải tham chiếu
cao 720 px (tự co giãn theo khung):
- Mọi UI có **Anchor** (TopLeft … BottomRight, Center, Stretch), X / Y (Y hướng lên; Stretch: X / Y = lề), Width / Height,
  Opacity. Object UI con nằm trong khung của object UI cha (tạo UI khi đang chọn một object UI là tạo con của nó).
- **UIText** (text, cỡ chữ, màu, đậm, căn lề, đổ bóng), **UIImage** (ảnh + màu), **UIPanel** (nền, độ trong, bo góc, viền),
  **UIButton** (chữ, màu thường / hover, `interactable`; On Click: chọn object + tên hàm, hoặc trong script
  `button.onClick(() => …)`).
- Ẩn / hiện một menu: `go.active = false / true` (tắt cả Update và Draw).
- Trong editor: UI hiện cả lúc edit (nút **UI** trên thanh Runtime để ẩn), click vào UI để chọn object; nút chỉ bấm được khi Play.

## Scene, thời gian, tween

- `SceneManager.loadScene('Assets/Scenes/Level2.scn.json')`: chuyển scene khi đang chơi (scene cũ kết thúc, scene mới bắt đầu). Trong
  editor, Stop quay về scene đang chỉnh. `SceneManager.CurrentScene`, `SceneManager.onActiveChanged(fn)`.
- `Application.TimeScale` (0 = dừng game, ví dụ menu pause), `Application.UnscaledDeltaTime`.
- Hẹn giờ trong component: `await this.wait(1.5)` (theo thời gian game, dừng khi pause), `this.invoke(() => …, 2)`. Hẹn giờ bị
  huỷ khi scene kết thúc.
- `Tween.to(target, { field: value, … }, duration, { ease: Ease.outBack, delay, repeat: -1, yoyo: true, onComplete })`: tween số,
  Vector3, Color3 của bất kỳ object nào (`Tween.to(transform, { localPosition: new Vector3(0, 3, 0) }, 1)`), `tween.kill()`,
  `await tween.finished`, `Tween.killTweensOf(target)`.
- `SaveData.setNumber('best', 10)`, `getNumber`, `setString` / `getString`, `setObject` / `getObject`, `has`, `delete`, `clear`
  (lưu trong trình duyệt, riêng cho từng project).

## Input bổ sung

- Tay cầm: `Input.getButton('A')` / `getButtonDown` / `getButtonUp` (A, B, X, Y, LB, RB, LT, RT, Back, Start, LS, RS, Up, Down,
  Left, Right, Home), `Input.getAxis('LeftX' | 'LeftY' | 'RightX' | 'RightY' | 'LT' | 'RT')`, `Input.gamepadConnected`,
  `Input.deadZone`.
- Khoá chuột (game góc nhìn thứ nhất): `Input.lockCursor(true)` hoặc `Input.lockOnClick = true`; `Input.cursorLocked`.
- Camera: `Camera.main`, `camera.screenPointToRay(Input.mouseX, Input.mouseY)` (kết hợp `Physics.raycast` để click chọn vật),
  `camera.worldToScreenPoint(p)` (đặt UI theo vị trí 3D).
- **Input actions** (Project Settings ▸ Input): đặt tên cho hành động, gán nhiều phím / nút tay cầm / nút chuột (Button) hoặc
  phím âm / dương + trục tay cầm (Axis). Mặc định có Horizontal, Vertical, Jump, Fire, Submit, Cancel. Script:
  `Input.getAction('Jump')`, `getActionDown`, `getActionUp`, `Input.getActionValue('Horizontal')` (-1..1).
- **Cảm ứng**: `Input.touches` (id, x, y, phase began / moved / ended), `Input.touchCount`; ngón đầu tiên cũng là chuột trái
  (`getMouseButton(0)`, `mouseX / mouseY`) nên game viết cho chuột chạy được trên điện thoại.

## Material

- AssetBrowser ▸ Create ▸ **Material** (hoặc Macro Shelf ▸ Effects ▸ Material) tạo file `.mat.json`. Chọn file để chỉnh trong
  Inspector: màu, texture, Metallic, Roughness, Normal Map (+ độ mạnh), Tiling, Emission (màu, cường độ, texture), Blend (Opaque /
  Cutout / Transparent / Additive), Opacity, Alpha Cutoff, Unlit, Double Sided. Sửa là mọi object dùng material đó đổi ngay.
- Gán cho Mesh qua field **Material** (hoặc kéo file material thả lên object trong Runtime view). Khi có material, các field màu /
  texture riêng của Mesh được ẩn; với model `.glb`, material thay cho material gốc của model (bỏ chọn là trở lại như cũ).
- Script: `mesh.material.color = new Color3(1, 0, 0)` đổi màu cho mọi object dùng chung material đó.
- Khi scene có Environment với bầu trời, vật kim loại / bóng phản chiếu trời (càng Metallic + ít Roughness càng rõ, sáng hơn ở mép).

## Environment (trời, sương mù, hậu kỳ)

Component **Environment** (Macro Shelf ▸ Effects ▸ Environ., mỗi scene một cái):
- Sky: Camera Color (màu nền của camera), Gradient (Top / Horizon / Bottom), Texture (ảnh 360° equirectangular), Sky Intensity.
- Fog: None / Linear (Start, End) / Exponential (Density), Fog Color — nên đặt cùng màu với Horizon.
- Image: Tone Mapping (None / Standard / ACES), Exposure, Contrast, Vignette.
- Post Processing: Bloom (Threshold, Weight), FXAA (khử răng cưa).

## Particle

Component **ParticleSystem** (Macro Shelf ▸ Effects ▸ Particles): Emission (Play On Start, Loop, Duration, Rate / giây, Burst lúc bắt
đầu mỗi chu kỳ, Max Particles), Particle (Lifetime, Speed, Size min–max, End Size, màu + alpha đầu / cuối, Gravity, Spin), Shape
(Point, Sphere, Hemisphere, Cone — hướng lên trục Y của object, Box), Rendering (texture — để trống là chấm tròn mờ, Additive / Alpha,
Local Space). Trong editor particle chạy thử luôn khi edit (tắt bằng **Simulate In Edit**). Script: `ps.play()`, `ps.stop(clear)`,
`ps.emit(30)` (bắn một loạt), `ps.isPlaying`, `ps.particleCount`.

## Sự kiện con trỏ (EventSystem)
Component nào khai báo các hàm sau sẽ nhận sự kiện chuột / chạm khi đang chơi, trên **UI** (mọi object có component UI) lẫn
**object 3D** có collider (tia từ Camera chính):
`onPointerEnter`, `onPointerExit`, `onPointerDown`, `onPointerUp`, `onPointerClick`, `onBeginDrag`, `onDrag`, `onEndDrag`, `onScroll`.
Mỗi hàm nhận `PointerEventData` (`Position`, `Delta`, `PressPosition`, `Button`, `ClickCount` — 2 = nhấp đúp, `ScrollDelta`,
`IsUI`, `WorldPosition` = điểm chạm 3D, `PointerPress`, `PointerDrag`). UI nằm trên được ưu tiên; nếu object bị chạm không có hàm,
sự kiện đi lên object cha gần nhất có hàm. `EventSystem.IsPointerOverUI` cho biết con trỏ đang ở trên UI (để bỏ qua click vào thế giới).

```ts
export class Draggable extends Behavior {
  onDrag(e: PointerEventData): void {
    if (e.WorldPosition) this.Transform.Position = e.WorldPosition;
  }
  onPointerClick(e: PointerEventData): void {
    if (e.ClickCount === 2) Debug.log('nhấp đúp');
  }
}
```

## Mở rộng editor bằng script (menu)
Hàm static có `@menuItem('Tools/Level/Spawn Ring')` trong một class export của script dự án thành mục trên thanh menu (phần đầu
đường dẫn là menu; trùng tên menu có sẵn thì thêm vào cuối menu đó). Mục chạy trên scene đang mở như **một bước Undo**;
`EditorContext.Scene`, `EditorContext.Selection` (object đang chọn), `EditorContext.SelectedAsset` cho biết ngữ cảnh.
Tuỳ chọn: `{ priority, validate: 'tênHàmStatic', shortcut }` (`validate` trả `false` thì mục bị mờ). Script chỉ chứa công cụ editor
không bị đóng gói vào game.

```ts
export class LevelTools {
  @menuItem('Tools/Rename Selection', { validate: 'hasSelection' })
  static rename(): void {
    for (const g of EditorContext.Selection) g.Name += '_Tool';
  }
  static hasSelection(): boolean {
    return EditorContext.Selection.length > 0;
  }
}
```

## Shader tự viết (`.shader`)
AssetBrowser ▸ Create ▸ **Shader** tạo file mẫu. Định dạng: khối `@properties` (mỗi dòng `float|color|vector|texture tên = mặc định`,
thêm `// range 0 10` để có thanh trượt), `@vertex` (không bắt buộc — mặc định cho sẵn `vUV`, `vNormalW`, `vPositionW`) và
`@fragment`, viết GLSL kiểu WebGL 1 (`varying`, `texture2D`, `gl_FragColor`). Biến có sẵn: `rs_Time`, `rs_CameraPosition`,
`rs_LightDirection` / `rs_LightColor` (đèn Directional mạnh nhất), `rs_AmbientColor`, `world`, `viewProjection`…

```glsl
@properties
color _Tint = 1, 0.5, 0.2
float _Speed = 1      // range 0 5
@fragment
varying vec2 vUV;
uniform float _Wind;  // biến toàn cục: Shader.setGlobalFloat('_Wind', 0.3)
void main() { gl_FragColor = vec4(_Tint * (0.5 + 0.5 * sin(rs_Time * _Speed + vUV.x * 10.0 + _Wind)), 1.0); }
```

Gán shader cho Material (mục **Custom Shader** ▸ Shader): Inspector của Material hiện **Shader Properties** để chỉnh giá trị; trong
script `material.setFloat('_Speed', 2)`, `setColor`, `setVector`, `setTexture`. Biến `uniform _Tên` không phải property là biến
toàn cục cho mọi shader: `Shader.setGlobalFloat / setGlobalVector / setGlobalColor / setGlobalTexture`. Blend / Double Sided của
Material vẫn áp dụng; build chỉ đóng gói module shader khi có dùng.

## Vẽ debug

`Debug.drawLine(a, b, color?, duration?)`, `Debug.drawRay(origin, dir, …)`, `Debug.drawBox(center, size, …)`,
`Debug.drawSphere(center, radius, …)`: đường kẻ vẽ đè lên scene (duration 0 = chỉ frame này, gọi mỗi frame). Editor luôn vẽ; game
build chỉ vẽ khi `Debug.showLines = true`.

## Demo

`examples/Demo`: scene **Main** (robot nhặt coin, HUD đếm coin + thời gian + kỷ lục lưu bằng SaveData, Esc / P mở menu pause với
nút Resume / Title Screen, nhạc nền + tiếng nhảy / nhặt coin, bầu trời gradient + sương mù, material cho sàn / thùng / coin vàng,
coin lấp lánh + hiệu ứng nổ hạt khi nhặt, tia debug hướng chạy trong editor) và scene **Title** (camera xoay, nút Start / phím
Enter). Âm thanh / texture do `scripts/gen-demo-sounds.mjs` / `scripts/gen-demo-textures.mjs` tạo ra.

## Prefab

- Instance trong scene **liên kết** với file prefab: scene chỉ lưu phần khác biệt (override). Sửa prefab là mọi instance đổi theo,
  phần đã override vẫn giữ nguyên. Hierarchies tô xanh dương các object thuộc prefab.
- **Prefab Mode**: double-click file prefab (hoặc Open trong Inspector) để sửa riêng prefab; **Save Prefab** (Ctrl+S) ghi file,
  **◀ Back** quay về scene (các instance đã cập nhật). File prefab bị sửa từ bên ngoài cũng tự cập nhật instance.
- Inspector của instance: thanh Prefab với **Open**, **Select**, **Apply** (ghi thay đổi của instance này vào prefab), **Revert**
  (bỏ override), **Unpack** (thành object thường); nhãn "overrides" khi instance khác prefab.
- Override gồm: field của component, tên / tag / layer / Update / Draw / Transform của object con, component thêm / bớt, object
  con thêm / xoá.
- **Prefab lồng nhau**: prefab tạo từ object có chứa instance của prefab khác giữ nguyên instance đó (lưu gọn trong file). Sửa
  prefab bên trong (ví dụ Coin) thì mọi prefab chứa nó và các instance trong scene đều đổi theo; override có thể đặt ở mọi cấp
  (trong file prefab ngoài, hoặc trên instance trong scene); Apply giữ nguyên cấu trúc lồng nhau. Hierarchies đánh dấu `pfb` mờ
  cho gốc của prefab lồng bên trong.

## Project Settings

Edit ▸ **Project Settings…**: General (scene khởi động của game), Physics (trọng lực, bước vật lý, tên 16 layer, ma trận va
chạm), Input (actions). Thay đổi áp dụng ngay trong editor; **Save** ghi vào `rs.project.json` (game build đọc cùng file).

## Scene con / tải thêm scene (additive)

- Một **Folder có thể liên kết tới một file scene khác** (kiểu RE): kéo file `.scn.json` từ AssetBrowser thả vào Hierarchies. Nội
  dung folder nằm trong file đó: editor nạp ra để sửa, Save Scene ghi lại cả file scene con; scene chính chỉ lưu đường liên kết.
  Hierarchies hiện icon scene + nhãn `scn`; Inspector của folder có Auto Load, Load / Unload, Open Scene.
- **Auto Load** (mặc định bật): game nạp nội dung cùng scene. Tắt đi để script tự nạp khi cần: `folder.loadScene()`,
  `folder.unloadScene()`, `folder.sceneLoaded`.
- `await SceneManager.loadSceneAdditive('Assets/Scenes/Ui.scn.json')`: thêm nội dung một scene vào scene đang chơi (vào folder liên kết
  của file đó nếu có, không thì một folder mới), `SceneManager.unloadAdditive(đườngDẫn)` để gỡ. Object mới chạy awake / start
  như object được instantiate; id trùng với object đang có sẽ được cấp id mới.
- Demo: folder Props của Main là scene con `Assets/Scenes/Props.scn.json`.

## Build game (chỉ ship thứ game dùng)

`node scripts/rs.mjs build <project> [--scenes Assets/Scenes/A.scn.json,...] [--verbose]` (hoặc File ▸ Build Game) tạo
`Build/Web`. Bản build **không nhồi nhét thứ không dùng**:

- **Asset**: bắt đầu từ các scene của game (`rs.project.json` → `build.scenes`, mặc định `startScene`; `--scenes` để build thử
  scene khác) rồi lần theo mọi tham chiếu — đường dẫn `Assets/...` trong scene / prefab / UserData / material / FSM, file
  `.bin` / ảnh của model `.gltf`, chuỗi đường dẫn trong script được dùng (kể cả tiền tố như `"Assets/Levels/" + n`). File không
  ai tham chiếu thì không được chép. Asset nạp bằng đường dẫn tính lúc chạy: thêm vào `build.include` (file, thư mục kết thúc bằng
  `/`, hoặc mẫu có `*`). `build.stripUnused: false` = ship mọi thứ như trước.
- **Script**: chỉ đăng ký script có class được scene / prefab / UserData dùng, hoặc được script đã dùng nhắc tên.
- **Engine**: phần tuỳ chọn chỉ vào bundle khi nội dung ship cần: hình khối (Box / Sphere / … từng loại), từng loại đèn, model
  glTF (loader + PBR), particle, Environment (bầu trời / sương mù), post (bloom / FXAA), bóng đổ, Debug.drawLine, UI, Rapier
  (~3 MB WASM). Shader WGSL (WebGPU) và loader texture của định dạng không dùng (.dds / .ktx / .env / .hdr / .exr…) cũng bị bỏ.
- **Báo cáo** (`Build/build-report.txt`, tóm tắt in ra terminal / Console): scene, từng asset được ship kèm lý do (ai tham chiếu),
  asset bị bỏ, script, module engine kèm lý do, module bị bỏ, dung lượng code theo nguồn (Babylon, Rapier, engine, script).

Ví dụ trên máy dev: Demo đầy đủ 305 file / 7,96 MB → 207 file / 7,28 MB (bỏ WGSL + loader thừa, Land.wav không dùng); một scene
chỉ có camera + đèn + hộp: 9 file / 1,22 MB (không Rapier, không loader glTF, không particle / UI / bóng đổ).

### Playable (một file HTML)

`node scripts/rs.mjs build <project> --target playable [--scenes ...]` → `Build/Playable/<Tên>.html`: toàn bộ game trong **một file**
(JS gộp một khối, mọi asset được ship nhúng base64 → blob URL lúc chạy, WASM của Rapier nằm sẵn trong JS) — mở trực tiếp bằng
`file://`, gửi cho mạng quảng cáo playable. Vẫn áp dụng việc bỏ thứ không dùng (Showcase: 5,7 MB vì có vật lý; scene không vật lý
~1,5 MB).

## Tải tài nguyên theo tên (Resources), file text / binary
- Mọi file trong `Assets/Resources/` luôn được đóng gói khi build (không cần scene nào tham chiếu). Trong script:
  `await Resources.load('Enemies/Bat')` → prefab `Assets/Resources/Enemies/Bat.pfb.json` (có thể bỏ đuôi file),
  `Resources.loadAll('Enemies')` → mọi tài nguyên trong thư mục, `Resources.Paths` → danh sách đường dẫn.
- Kết quả theo loại file: prefab → `Prefab`, UserData → bản dùng chung, `.json` → object, `.txt` / `.csv` / `.md` / `.xml` →
  chuỗi, `.bytes` / `.bin` → `ArrayBuffer`, còn lại (ảnh, âm thanh, model) → đường dẫn (giá trị field nhận).
- Theo đường dẫn: `Assets.load(path)` (cùng quy tắc), `Assets.loadText(path)`, `Assets.loadJson(path)`, `Assets.loadBytes(path)`.

## Huỷ việc bất đồng bộ khi object bị huỷ
`this.DestroySignal` là `AbortSignal` bị huỷ khi component bị huỷ (object bị destroy, gỡ component, hết scene):
`await this.wait(2, this.DestroySignal)` ném lỗi `AbortError` nếu object bị huỷ trước; truyền cho `fetch(url, { signal })` cũng được.
`onEnable` / `onDisable` giờ cũng chạy khi bật / tắt object (Update Self) hoặc folder (từ frame kế tiếp).

## Giữ object khi đổi scene

`SceneManager.dontDestroyOnLoad(gameObject)`: object (gốc của nó, cùng các con) chuyển sang scene mới khi `SceneManager.loadScene`,
giữ nguyên trạng thái (không gọi onDestroy / start lại) — ví dụ trình phát nhạc, dữ liệu phiên chơi. Timer / tween của nó trên
scene cũ bị huỷ.

## Giới hạn hiện tại

Chưa có root motion (clip tự di chuyển nhân vật). Material dùng ánh sáng Blinn-Phong: Metallic / Roughness được quy đổi, phản
chiếu môi trường lấy từ bầu trời của Environment (gradient hoặc ảnh 360°) nhưng chưa làm mờ theo Roughness. Game dùng vật lý tải
thêm file `rapier3d.wasm` (~3 MB, nén còn ~1 MB khi server bật gzip / brotli).

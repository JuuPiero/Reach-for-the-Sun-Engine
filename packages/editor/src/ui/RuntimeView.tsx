import { useEffect, useRef, useState } from 'react';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { GizmoManager } from '@babylonjs/core/Gizmos/gizmoManager';
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh as BMesh } from '@babylonjs/core/Meshes/mesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4, Plane, Quaternion, Vector3 } from '@babylonjs/core/Maths/math';
import '@babylonjs/core/Rendering/outlineRenderer';
import { AmbientLight, Camera, CharacterController, Collider, DirectionalLight, Motion, PointLight, SpotLight, type GameObject } from '@rs/core';
import { BabylonBackend } from '@rs/render-babylon';
import { UIRenderer } from '../../../runtime/src/UIRenderer';
import { Application, Assets, AudioEngine, Gizmos, Profiler, Screen, Types } from '@rs/core';
import { collectGizmos } from './gizmos';
import { editor, type RenderMode } from '../editor/Editor';
import { DT_ASSET } from './Hierarchies';
import { useEditor } from './hooks';
import { Icons } from './icons';

const EDITOR_LAYER = 0x10000000;
const CAM_KEY = 'rs.editorCamera';

/** The Runtime view: edit-mode scene view (editor camera, gizmos, grid) and the game view in play mode. */
export function RuntimeView() {
  useEditor('mode', 'gizmo', 'selection');
  const host = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [stats, setStats] = useState<ViewStats | null>(null);
  const [view, setView] = useState<'auto' | 'editor' | 'game'>('auto');
  const viewRef = useRef(view);
  viewRef.current = view;
  const vo = editor.view;
  const [maximized, setMaximized] = useState(false);
  const focusRef = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current!;
    const backend = new BabylonBackend(canvas);
    const bscene = backend.scene;
    editor.gameElement = canvas;
    // ---- in-game UI overlay: buttons work in play mode, clicks select UI objects while editing
    const ui = new UIRenderer(stage.current!, {
      interactive: () => editor.mode === 'play',
      onPick: (go, additive) => editor.select([go.id], additive),
      isSelected: (go) => editor.mode === 'edit' && editor.selection.includes(go.id),
    });
    const updateScreen = () => Screen._set(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1);
    updateScreen();
    // ---- editor camera
    const cam = new FreeCamera('__editorCamera', new Vector3(0, 6, -12), bscene);
    cam.minZ = 0.05;
    cam.maxZ = 5000;
    cam.fov = 1;
    cam.layerMask = 0x0fffffff | EDITOR_LAYER;
    cam.rotationQuaternion = new Quaternion();
    let yaw = 0;
    let pitch = 0.4;
    let pivot = new Vector3(0, 0, 0);
    try {
      const s = JSON.parse(localStorage.getItem(`${CAM_KEY}:${editor.projectRoot}`) ?? 'null');
      if (s) {
        cam.position.set(s.p[0], s.p[1], s.p[2]);
        yaw = s.yaw;
        pitch = s.pitch;
      }
    } catch {
      /* default */
    }
    const applyCam = () => {
      Quaternion.RotationYawPitchRollToRef(yaw, pitch, 0, cam.rotationQuaternion!);
    };
    applyCam();
    const forward = () => Vector3.TransformNormal(Vector3.Forward(), cam.getWorldMatrix()).normalize();
    const saveCam = () => localStorage.setItem(`${CAM_KEY}:${editor.projectRoot}`, JSON.stringify({ p: [cam.position.x, cam.position.y, cam.position.z], yaw, pitch }));
    editor.spawnPoint = () => {
      const f = forward();
      const p = cam.position.add(f.scale(8));
      if (f.y < -0.05) {
        const t = -cam.position.y / f.y;
        if (t > 0 && t < 40) return cam.position.add(f.scale(t));
      }
      return new Vector3(Math.round(p.x * 2) / 2, 0, Math.round(p.z * 2) / 2);
    };
    // ---- grid (editor layer only)
    // two line systems (1 m lines, 10 m lines + axes), plain colours
    const N = 40;
    const minor: Vector3[][] = [];
    const major: Vector3[][] = [];
    // short segments: a long line crossing the camera plane is clipped wrongly by some GPUs / SwiftShader
    for (let i = -N; i <= N; i++) {
      const list = i % 10 === 0 ? major : minor;
      for (let a = -N; a < N; a += 4) {
        list.push([new Vector3(i, 0, a), new Vector3(i, 0, a + 4)]);
        list.push([new Vector3(a, 0, i), new Vector3(a + 4, 0, i)]);
      }
    }
    const grid = new TransformNode('__grid', bscene);
    grid.position.y = 0.004; // above floors at y = 0 (no z-fighting)
    for (const [list, color, alpha] of [
      [minor, new Color3(0.32, 0.34, 0.37), 0.35],
      [major, new Color3(0.45, 0.48, 0.52), 0.6],
    ] as const) {
      const ls = CreateLineSystem('__gridLines', { lines: list as Vector3[][] }, bscene);
      ls.color = color;
      ls.alpha = alpha;
      ls.layerMask = EDITOR_LAYER;
      ls.isPickable = false;
      ls.parent = grid;
    }
    void Color4;
    // ---- light / camera markers (editor layer, pickable)
    const markerMat = new StandardMaterial('__marker', bscene);
    markerMat.emissiveColor = new Color3(1, 0.85, 0.3);
    markerMat.disableLighting = true;
    const camMat = new StandardMaterial('__markerCam', bscene);
    camMat.emissiveColor = new Color3(0.75, 0.8, 0.9);
    camMat.disableLighting = true;
    const markers = new Map<GameObject, BMesh>();
    // collider wireframes
    const wireMat = new StandardMaterial('__wire', bscene);
    wireMat.emissiveColor = new Color3(0.35, 1, 0.45);
    wireMat.disableLighting = true;
    wireMat.wireframe = true;
    const triggerMat = new StandardMaterial('__wireTrigger', bscene);
    triggerMat.emissiveColor = new Color3(1, 0.75, 0.2);
    triggerMat.disableLighting = true;
    triggerMat.wireframe = true;
    const wires = new Map<object, { mesh: BMesh; sig: string }>();
    /** Wire mesh of a collider in world units (`ws` = |world scale| of its object), like the Rapier shape. */
    const wireMesh = (c: Collider | CharacterController, ws: Vector3): BMesh => {
      if (c instanceof CharacterController) return CreateCapsule('__wire', { height: c.height, radius: c.radius, tessellation: 12, subdivisions: 1 }, bscene);
      const maxXZ = Math.max(ws.x, ws.z);
      switch (c.shape) {
        case 'Sphere':
          return CreateSphere('__wire', { diameter: 2 * c.radius * Math.max(ws.x, ws.y, ws.z), segments: 8 }, bscene);
        case 'Capsule':
          return CreateCapsule('__wire', { height: Math.max(c.height * ws.y, 2 * c.radius * maxXZ), radius: c.radius * maxXZ, tessellation: 12, subdivisions: 1 }, bscene);
        case 'Cylinder':
          return CreateCylinder('__wire', { height: c.height * ws.y, diameter: 2 * c.radius * maxXZ, tessellation: 16 }, bscene);
        default:
          return CreateBox('__wire', { width: c.size.x * ws.x, height: c.size.y * ws.y, depth: c.size.z * ws.z }, bscene);
      }
    };
    // ---- gizmos
    const gizmos = new GizmoManager(bscene);
    gizmos.usePointerToAttachGizmos = false;
    gizmos.positionGizmoEnabled = true;
    gizmos.rotationGizmoEnabled = true;
    gizmos.scaleGizmoEnabled = true;
    let dragging = false;
    let attached: GameObject | null = null;
    // ---- spline point editing: handles at the points of a selected Spline; a picked handle takes the move gizmo
    const splineProxy = new TransformNode('__splinePoint', bscene);
    const handleMat = new StandardMaterial('__splineHandle', bscene);
    handleMat.emissiveColor = new Color3(1, 0.85, 0.2);
    handleMat.disableLighting = true;
    const handleSelMat = new StandardMaterial('__splineHandleSel', bscene);
    handleSelMat.emissiveColor = new Color3(0.25, 0.7, 1);
    handleSelMat.disableLighting = true;
    const handles: BMesh[] = [];
    let splineEdit: { id: number; index: number } | null = null;
    const splineOf = (go: GameObject | null) => go?.components.find((c) => Types.nameOf(c.constructor) === 'Spline') as { points: Vector3[] } | undefined;
    (window as unknown as { __rsSplineEdit: unknown }).__rsSplineEdit = {
      get: () => splineEdit,
      select: (id: number, index: number) => (splineEdit = { id, index }),
      handles: () => handles.filter((h) => h.isEnabled()).length,
      proxy: splineProxy,
    };
    const hookGizmo = (g: { onDragStartObservable: { add(f: () => void): unknown }; onDragObservable: { add(f: () => void): unknown }; onDragEndObservable: { add(f: () => void): unknown } } | null) => {
      if (!g) return;
      g.onDragStartObservable.add(() => {
        dragging = true;
        editor.recordUndo(splineEdit && gizmos.gizmos.positionGizmo?.attachedNode === splineProxy ? 'Move Spline Point' : 'Transform');
      });
      g.onDragObservable.add(() => {
        // a spline point follows the proxy (point = inverse(world matrix) × proxy position)
        if (splineEdit && gizmos.gizmos.positionGizmo?.attachedNode === splineProxy) {
          const sgo = editor.scene.findById(splineEdit.id);
          const sp = splineOf(sgo);
          if (sgo && sp && sp.points[splineEdit.index]) {
            Vector3.TransformCoordinatesToRef(splineProxy.position, sgo.transform.worldMatrix.clone().invert(), sp.points[splineEdit.index]);
            editor.changed();
          }
          return;
        }
        const go = attached;
        const node = go ? backend.nodeOf(go) : null;
        if (!go || !node) return;
        go.transform.localPosition.copyFrom(node.position);
        if (node.rotationQuaternion) go.transform.localRotation.copyFrom(node.rotationQuaternion);
        go.transform.localScale.copyFrom(node.scaling);
        go.transform.markDirty();
        editor.changed();
      });
      g.onDragEndObservable.add(() => {
        dragging = false;
      });
    };
    hookGizmo(gizmos.gizmos.positionGizmo);
    hookGizmo(gizmos.gizmos.rotationGizmo);
    hookGizmo(gizmos.gizmos.scaleGizmo);
    const outlined = new Set<AbstractMesh>();

    // ---- input
    const keys = new Set<string>();
    let rmb = false;
    let mmb = false;
    let orbit = false;
    let down: { x: number; y: number } | null = null;
    let speed = 6;
    const usingEditorCam = () => viewRef.current === 'editor' || (viewRef.current === 'auto' && editor.mode === 'edit');
    const onDown = (e: PointerEvent) => {
      canvas.focus();
      if (!usingEditorCam()) return;
      if (e.button === 2) rmb = editor.flying = true;
      else if (e.button === 1) {
        mmb = true;
        e.preventDefault();
      } else if (e.button === 0 && e.altKey) orbit = true;
      else if (e.button === 0) down = { x: e.clientX, y: e.clientY };
      if (rmb || mmb || orbit) canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!usingEditorCam()) return;
      const dx = e.movementX;
      const dy = e.movementY;
      if (rmb) {
        yaw += dx * 0.004;
        pitch = Math.max(-1.55, Math.min(1.55, pitch + dy * 0.004));
        applyCam();
      } else if (orbit) {
        const dist = Vector3.Distance(cam.position, pivot);
        yaw += dx * 0.006;
        pitch = Math.max(-1.55, Math.min(1.55, pitch + dy * 0.006));
        applyCam();
        cam.computeWorldMatrix();
        cam.position.copyFrom(pivot.subtract(forward().scale(dist)));
      } else if (mmb) {
        const m = cam.getWorldMatrix();
        const k = 0.01 * Math.max(1, Vector3.Distance(cam.position, pivot) * 0.15);
        cam.position.addInPlace(Vector3.TransformNormal(new Vector3(-dx * k, dy * k, 0), m));
      }
    };
    const onUp = (e: PointerEvent) => {
      if (e.button === 2) rmb = editor.flying = false;
      if (e.button === 1) mmb = false;
      if (e.button === 0) orbit = false;
      if (e.button === 0 && down && !dragging && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4 && usingEditorCam()) {
        const r = canvas.getBoundingClientRect();
        const sx = backend.engine.getRenderWidth() / (canvas.clientWidth || 1);
        const hh = bscene.pick((e.clientX - r.left) * sx, (e.clientY - r.top) * sx, (m) => handles.includes(m as BMesh) && m.isEnabled(), false, cam);
        const hp = (hh?.pickedMesh?.metadata as { splinePoint?: number; splineId?: number } | undefined) ?? null;
        if (hp && hp.splinePoint !== undefined && hp.splineId !== undefined) {
          splineEdit = { id: hp.splineId, index: hp.splinePoint };
          down = null;
          saveCam();
          return;
        }
        splineEdit = null;
        const go = backend.pick(e.clientX - r.left, e.clientY - r.top, (g) => !editor.isLocked(g)) ?? pickMarker(e.clientX - r.left, e.clientY - r.top);
        editor.select(go ? [go.id] : [], e.ctrlKey || e.shiftKey);
      }
      down = null;
      saveCam();
    };
    const pickMarker = (x: number, y: number): GameObject | null => {
      const sx = backend.engine.getRenderWidth() / (canvas.clientWidth || 1);
      const hit = bscene.pick(x * sx, y * sx, (m) => !!(m.metadata as { marker?: GameObject } | null)?.marker, false, cam);
      return (hit?.pickedMesh?.metadata as { marker?: GameObject } | undefined)?.marker ?? null;
    };
    const onWheel = (e: WheelEvent) => {
      if (!usingEditorCam()) return;
      e.preventDefault();
      if (rmb) {
        speed = Math.max(0.5, Math.min(200, speed * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
        return;
      }
      cam.position.addInPlace(forward().scale((e.deltaY < 0 ? 1 : -1) * Math.max(0.5, Vector3.Distance(cam.position, pivot) * 0.12)));
      saveCam();
    };
    const onKey = (e: KeyboardEvent, isDown: boolean) => {
      if (isDown) keys.add(e.code);
      else keys.delete(e.code);
    };
    const kd = (e: KeyboardEvent) => onKey(e, true);
    const ku = (e: KeyboardEvent) => onKey(e, false);
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', () => keys.clear());
    focusRef.current = () => {
      const go = editor.selectedObjects[0];
      if (!go) return;
      const p = go.transform.position;
      const s = go.transform.worldMatrix.getRow(0)!.length() + 2;
      pivot = p.clone();
      cam.computeWorldMatrix();
      cam.position.copyFrom(p.subtract(forward().scale(Math.max(3, s * 2.5))));
      saveCam();
    };

    // Macro Shelf: Focus / To View
    const onFocusEvt = () => focusRef.current();
    const onAlign = () => {
      const objs = editor.selectedObjects;
      if (!objs.length) return;
      editor.recordUndo('Align To View');
      cam.computeWorldMatrix();
      for (const g of objs) {
        g.transform.position = cam.position.clone();
        g.transform.rotation = cam.rotationQuaternion!.clone();
      }
      editor.changed();
    };
    window.addEventListener('rs:focus', onFocusEvt);
    window.addEventListener('rs:align-to-view', onAlign);

    // ---- prefab / model drops
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes(DT_ASSET)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      const path = e.dataTransfer?.getData(DT_ASSET);
      if (!path) return;
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const sx = backend.engine.getRenderWidth() / (canvas.clientWidth || 1);
      const ray = bscene.createPickingRay((e.clientX - r.left) * sx, (e.clientY - r.top) * sx, null, cam);
      const hit = bscene.pickWithRay(ray, (m) => m.isPickable && m.layerMask !== EDITOR_LAYER);
      let point = hit?.pickedPoint ?? null;
      if (!point) {
        const d = ray.intersectsPlane(Plane.FromPositionAndNormal(Vector3.Zero(), Vector3.Up()));
        point = d !== null && d > 0 ? ray.origin.add(ray.direction.scale(d)) : editor.spawnPoint();
      }
      if (path.endsWith('.mat.json')) {
        // material onto the object under the mouse
        const go = backend.pick(e.clientX - r.left, e.clientY - r.top);
        const mesh = go?.getComponent<import('@rs/core').Mesh>('Mesh');
        if (mesh) void Assets.loadUserData(path).then((u) => u && editor.setField(mesh, 'material', u, false));
      } else if (path.endsWith('.pfb.json')) void editor.instantiatePrefab(path, null, point);
      else if (/\.(glb|gltf)$/i.test(path)) {
        const go = editor.create('Model');
        go.name = path.slice(path.lastIndexOf('/') + 1).replace(/\.\w+$/, '');
        const m = go.getComponent<import('@rs/core').Mesh>('Mesh');
        if (m) m.model = path;
        go.transform.localPosition.copyFrom(point);
        editor.changed(true);
      } else if (/\.(png|jpe?g|webp)$/i.test(path)) {
        // an image onto an object with a SpriteRenderer sets its sprite, else it becomes a new sprite object
        const target = backend.pick(e.clientX - r.left, e.clientY - r.top);
        const sr = target?.getComponent<import('@rs/core').SpriteRenderer>('SpriteRenderer');
        if (sr) editor.setField(sr, 'sprite', path, false);
        else {
          const go = editor.create('Empty');
          go.name = path.slice(path.lastIndexOf('/') + 1).replace(/\.\w+$/, '');
          editor.addToSelection('SpriteRenderer', (c) => void Object.assign(c, { sprite: path }));
          go.transform.localPosition.copyFrom(point.add(new Vector3(0, 0.5, 0)));
          editor.changed(true);
        }
      } else if (path.endsWith('.scn.json')) void editor.openScene(path);
    };
    canvas.addEventListener('dragover', onDragOver);
    canvas.addEventListener('drop', onDrop);

    // ---- frame loop
    let last = performance.now();
    let statT = 0;
    let lastMuted: boolean | null = null;
    let frames = 0;
    let updAcc = 0;
    let rndAcc = 0;
    backend.engine.runRenderLoop(() => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      Profiler._beginFrame();
      const scene = editor.scene;
      if (editor.mode === 'play') scene.step(dt);
      else {
        scene.step(0);
        // Motion "Update in Edit Mode": the editor animates it
        if (editor.mode === 'edit')
          for (const m of scene.findComponents(Motion)) {
            if (!m.updateInEdit || !m.enabled || !m.gameObject.activeInHierarchy) continue;
            if (!m.layers.length || m._editPreviewFsm !== m.fsm || m._editPreviewClip !== m.clip) {
              m._editPreviewFsm = m.fsm;
              m._editPreviewClip = m.clip;
              m.restart();
            }
            m.tick(dt);
          }
      }
      const tUpd = performance.now();
      const editorView = usingEditorCam();
      // fly with RMB held
      if (editorView && rmb) {
        const m = cam.getWorldMatrix();
        const v = new Vector3((keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0), (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0), (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0));
        if (v.lengthSquared() > 0) cam.position.addInPlace(Vector3.TransformNormal(v, m).scale(speed * dt * (keys.has('ShiftLeft') ? 3 : 1)));
      }
      if (Profiler.enabled) Profiler.beginSample('Render');
      // gizmos: built-in helpers + onDrawGizmos(Selected) of scripts (editor camera only)
      if (editorView && editor.view.icons) collectGizmos(scene, editor.selectedObjects);
      else Gizmos._clear();
      backend.sync(scene, {
        camera: editorView ? cam : null,
        extraLines: Gizmos._lines,
        defaultLight: editor.mode === 'edit',
        playing: editor.mode !== 'edit',
        timeScale: editor.mode === 'pause' ? 0 : editor.mode === 'play' ? Application.timeScale : 1,
        dt,
        debugLines: true,
        noPost: editor.view.render === 'nopost',
      });
      // Rendering drop-down
      const rm = editor.view.render;
      bscene.forceWireframe = rm === 'wireframe';
      bscene.forcePointsCloud = rm === 'points';
      bscene.forceShowBoundingBoxes = rm === 'bounds';
      if (lastMuted !== editor.view.muted) {
        lastMuted = AudioEngine.muted = editor.view.muted;
        AudioEngine.applyVolume();
      }
      grid.setEnabled(editorView && editor.view.grid);
      // markers for lights / cameras
      const seen = new Set<GameObject>();
      if (editorView && editor.view.icons)
        for (const go of scene.allGameObjects()) {
          const isCam = !!go.getComponent(Camera);
          const isLight = !!(go.getComponent(DirectionalLight) ?? go.getComponent(PointLight) ?? go.getComponent(SpotLight) ?? go.getComponent(AmbientLight));
          if (!isCam && !isLight) continue;
          const node = backend.nodeOf(go);
          if (!node) continue;
          seen.add(go);
          let mk = markers.get(go);
          if (!mk) {
            mk = isCam ? CreateBox('__mk', { width: 0.5, height: 0.35, depth: 0.7 }, bscene) : CreateSphere('__mk', { diameter: 0.4, segments: 8 }, bscene);
            mk.material = isCam ? camMat : markerMat;
            mk.layerMask = EDITOR_LAYER;
            mk.metadata = { marker: go };
            markers.set(go, mk);
          }
          if (mk.parent !== node) mk.parent = node;
          mk.scaling.set(1 / (go.transform.localScale.x || 1), 1 / (go.transform.localScale.y || 1), 1 / (go.transform.localScale.z || 1));
        }
      for (const [go, mk] of markers)
        if (!seen.has(go)) {
          mk.dispose();
          markers.delete(go);
        }
      // collider wireframes: the selection (and its children), or every collider with "Colliders" on
      const wantWires = new Set<object>();
      if (editorView) {
        const objs = editor.view.colliders ? scene.allGameObjects() : editor.selectedObjects.flatMap((g) => [...g.selfAndDescendants()]);
        for (const go of objs) {
          const node = backend.nodeOf(go);
          if (!node || !go.activeInHierarchy) continue;
          const comps: (Collider | CharacterController)[] = [...go.getComponents(Collider)];
          const cc = go.getComponent(CharacterController);
          if (cc) comps.push(cc);
          for (const c of comps) {
            if (!c.enabled) continue;
            wantWires.add(c);
            const s = go.transform.worldMatrix.clone();
            const ws = new Vector3();
            s.decompose(ws);
            ws.set(Math.abs(ws.x) || 1, Math.abs(ws.y) || 1, Math.abs(ws.z) || 1);
            const sig = c instanceof CharacterController ? `cc|${c.radius}|${c.height}` : `${c.shape}|${c.size.x},${c.size.y},${c.size.z}|${c.radius}|${c.height}|${ws.x.toFixed(3)},${ws.y.toFixed(3)},${ws.z.toFixed(3)}|${c.isTrigger}`;
            let w = wires.get(c);
            if (!w || w.sig !== sig) {
              w?.mesh.dispose();
              const mesh = wireMesh(c, ws);
              mesh.material = c instanceof Collider && c.isTrigger ? triggerMat : wireMat;
              mesh.layerMask = EDITOR_LAYER;
              mesh.isPickable = false;
              w = { mesh, sig };
              wires.set(c, w);
            }
            if (w.mesh.parent !== node) w.mesh.parent = node;
            // sizes are built in world units: undo the node's scale (centres stay in local units, scaled like Rapier does)
            if (c instanceof CharacterController) {
              w.mesh.scaling.set(1 / ws.x, 1 / ws.y, 1 / ws.z);
              w.mesh.position.set(c.center.x / ws.x, c.center.y / ws.y, c.center.z / ws.z);
            } else {
              w.mesh.scaling.set(1 / ws.x, 1 / ws.y, 1 / ws.z);
              w.mesh.position.copyFrom(c.center);
            }
          }
        }
      }
      for (const [c, w] of wires)
        if (!wantWires.has(c)) {
          w.mesh.dispose();
          wires.delete(c);
        }
      // gizmo + outlines on the selection
      const sel = editor.selectedObjects;
      // spline handles of the selected spline (one per point), the edited point owns the move gizmo
      const sgo = editorView && sel.length === 1 && editor.mode === 'edit' ? sel[0] : null;
      const sp = splineOf(sgo);
      if (!sp || (splineEdit && splineEdit.id !== sgo?.id)) splineEdit = null;
      if (splineEdit && sp && splineEdit.index >= sp.points.length) splineEdit = null;
      const pts = sp && sgo ? sp.points.map((p) => Vector3.TransformCoordinates(p, sgo.transform.worldMatrix)) : [];
      while (handles.length < pts.length) {
        const h = CreateSphere('__splineHandle', { diameter: 0.28, segments: 8 }, bscene);
        h.layerMask = EDITOR_LAYER;
        h.renderingGroupId = 1;
        handles.push(h);
      }
      handles.forEach((h, i) => {
        const on = i < pts.length;
        h.setEnabled(on);
        if (!on || !sgo) return;
        h.position.copyFrom(pts[i]);
        h.metadata = { splinePoint: i, splineId: sgo.id };
        h.material = splineEdit?.index === i ? handleSelMat : handleMat;
      });
      if (splineEdit && !dragging) splineProxy.position.copyFrom(pts[splineEdit.index]);
      if (splineEdit) {
        if (gizmos.gizmos.positionGizmo?.attachedNode !== splineProxy) gizmos.attachToNode(splineProxy);
        attached = null;
        gizmos.positionGizmoEnabled = true;
        gizmos.rotationGizmoEnabled = gizmos.scaleGizmoEnabled = false;
      }
      const target = splineEdit ? null : editorView ? (sel[0] ?? null) : null;
      if (splineEdit) {
        /* the proxy keeps the gizmo */
      } else if (target !== attached || gizmos.gizmos.positionGizmo?.attachedNode === splineProxy) {
        attached = target;
        gizmos.attachToNode(target ? backend.nodeOf(target) : null);
      } else if (target && gizmos.gizmos.positionGizmo?.attachedNode !== backend.nodeOf(target)) gizmos.attachToNode(backend.nodeOf(target));
      gizmos.positionGizmoEnabled = (!!target && editor.gizmo === 'move') || !!splineEdit;
      gizmos.rotationGizmoEnabled = !!target && editor.gizmo === 'rotate';
      gizmos.scaleGizmoEnabled = !!target && editor.gizmo === 'scale';
      const local = editor.gizmoSpace === 'local';
      if (gizmos.gizmos.positionGizmo) gizmos.gizmos.positionGizmo.snapDistance = editor.view.snap;
      if (gizmos.gizmos.rotationGizmo) gizmos.gizmos.rotationGizmo.snapDistance = editor.view.snap > 0 ? Math.PI / 12 : 0;
      if (gizmos.gizmos.positionGizmo) gizmos.gizmos.positionGizmo.updateGizmoRotationToMatchAttachedMesh = local;
      if (gizmos.gizmos.rotationGizmo) gizmos.gizmos.rotationGizmo.updateGizmoRotationToMatchAttachedMesh = local;
      const want = new Set<AbstractMesh>();
      if (editorView) for (const g of sel) for (const d of g.selfAndDescendants()) for (const m of backend.meshesOf(d)) want.add(m);
      for (const m of outlined)
        if (!want.has(m)) {
          if (!m.isDisposed()) m.renderOutline = false;
          outlined.delete(m);
        }
      for (const m of want)
        if (!outlined.has(m)) {
          m.renderOutline = true;
          m.outlineColor = new Color3(0.2, 0.68, 1);
          m.outlineWidth = 0.02;
          outlined.add(m);
        }
      backend.render();
      if (Profiler.enabled) {
        Profiler.endSample();
        Profiler.setCounter('Meshes', bscene.getActiveMeshes().length);
        Profiler.setCounter('Triangles', bscene.getActiveIndices() / 3);
      }
      if (wantShot) saveShot(canvas);
      ui.root.style.display = editor.view.ui || editor.mode !== 'edit' ? '' : 'none';
      ui.sync(scene);
      const tEnd = performance.now();
      updAcc += tUpd - now;
      rndAcc += tEnd - tUpd;
      frames++;
      statT += dt;
      if (statT > 0.5 && editor.view.stats) {
        const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        setStats({
          fps: backend.engine.getFps(),
          frame: (statT * 1000) / Math.max(1, frames),
          update: updAcc / Math.max(1, frames),
          render: rndAcc / Math.max(1, frames),
          objects: scene.allGameObjects().length,
          meshes: bscene.getActiveMeshes().length,
          tris: bscene.getActiveIndices() / 3,
          particles: bscene.getActiveParticles(),
          bones: bscene.getActiveBones(),
          heap: mem ? mem.usedJSHeapSize / 1048576 : 0,
          mode: editor.mode,
          loading: backend.pendingLoads,
        });
        statT = 0;
        frames = 0;
        updAcc = rndAcc = 0;
      } else if (statT > 0.5) statT = 0;
    });
    // the stage (canvas + in-game UI) fills the view, or the largest rectangle of the chosen aspect (letterboxed)
    let lastAspect = '';
    const layoutStage = () => {
      const h = host.current!;
      const st = stage.current!;
      const preset = ASPECTS.find((a) => a.id === editor.view.aspect);
      const W = h.clientWidth;
      const H = h.clientHeight;
      let w = W;
      let hh = H;
      if (preset && preset.ratio > 0) {
        if (W / H > preset.ratio) w = Math.round(H * preset.ratio);
        else hh = Math.round(W / preset.ratio);
      }
      Object.assign(st.style, { width: `${w}px`, height: `${hh}px`, left: `${Math.round((W - w) / 2)}px`, top: `${Math.round((H - hh) / 2)}px` });
      backend.resize();
      updateScreen();
    };
    const ro = new ResizeObserver(layoutStage);
    const offAspect = editor.on('gizmo', () => {
      if (editor.view.aspect !== lastAspect) {
        lastAspect = editor.view.aspect;
        layoutStage();
      }
    });
    ro.observe(host.current!);
    (window as unknown as { __rsView: unknown }).__rsView = { backend, cam, gizmos };
    return () => {
      ro.disconnect();
      offAspect();
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('rs:focus', onFocusEvt);
      window.removeEventListener('rs:align-to-view', onAlign);
      gizmos.dispose();
      ui.dispose();
      backend.dispose();
      editor.gameElement = null;
    };
  }, []);

  const tool = (on: boolean, title: string, onClick: () => void, icon: React.ReactNode, cls = 'rs-tool') => (
    <button className={`${cls}${on ? ' active' : ''}`} title={title} onClick={onClick}>
      {icon}
    </button>
  );
  return (
    <div className={`rs-panel rs-runtime${maximized ? ' maximized' : ''}`}>
      <div className="rs-view-bar">
        <span className="rs-view-label">View:</span>
        <select className="rs-view-select" value={view} onChange={(e) => setView(e.target.value as typeof view)} title="Camera that draws the view">
          <option value="auto">Default</option>
          <option value="editor">Editor Camera</option>
          <option value="game">Game Camera</option>
        </select>
        <span className="rs-view-label">Rendering:</span>
        <select className="rs-view-select" value={vo.render} onChange={(e) => editor.setView({ render: e.target.value as RenderMode })} title="Debug rendering mode of the view">
          <option value="default">Default</option>
          <option value="wireframe">Wireframe</option>
          <option value="points">Points</option>
          <option value="bounds">Bounding Boxes</option>
          <option value="nopost">No Post Effects</option>
        </select>
        <select className="rs-view-select" value={vo.aspect} onChange={(e) => editor.setView({ aspect: e.target.value })} title="Game view size: free, an aspect ratio or a device">
          {ASPECTS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
        <span className="rs-sep" />
        {tool(editor.gizmo === 'move', 'Move (W)', () => setGizmo('move'), <Icons.Move size={14} />)}
        {tool(editor.gizmo === 'rotate', 'Rotate (E)', () => setGizmo('rotate'), <Icons.Rotate size={14} />)}
        {tool(editor.gizmo === 'scale', 'Scale (R)', () => setGizmo('scale'), <Icons.Scale size={14} />)}
        {tool(vo.snap > 0, vo.snap > 0 ? `Snap: ${vo.snap} m / 15° (click to turn off)` : 'Snap to 0.5 m / 15°', () => editor.setView({ snap: vo.snap > 0 ? 0 : 0.5 }), <Icons.Magnet size={14} />)}
        <button className={`rs-seg${editor.gizmoSpace === 'local' ? ' active' : ''}`} onClick={() => setSpace('local')}>
          Local
        </button>
        <button className={`rs-seg${editor.gizmoSpace === 'global' ? ' active' : ''}`} onClick={() => setSpace('global')}>
          Global
        </button>
        <span className="rs-sep" />
        {tool(vo.grid, 'Grid', () => editor.setView({ grid: !vo.grid }), <Icons.Grid size={14} />)}
        {tool(vo.icons, 'Light / camera icons', () => editor.setView({ icons: !vo.icons }), <Icons.Bulb2 size={14} />)}
        {tool(vo.colliders, 'Show every collider (selected objects always show theirs)', () => editor.setView({ colliders: !vo.colliders }), <Icons.Collider size={14} />)}
        {tool(vo.ui, 'Show the in-game UI while editing', () => editor.setView({ ui: !vo.ui }), <Icons.Panel size={14} />)}
        {tool(vo.render === 'wireframe', 'Wireframe', () => editor.setView({ render: vo.render === 'wireframe' ? 'default' : 'wireframe' }), <Icons.Wire size={14} />)}
        <span className="rs-sep" />
        {tool(false, 'Focus selection (F)', () => focusRef.current(), <Icons.Focus size={14} />)}
        {tool(false, 'Screenshot (saves a PNG of the view)', () => screenshot(canvasRef.current), <Icons.Photo size={14} />)}
        {tool(vo.stats, 'Performance overlay', () => editor.setView({ stats: !vo.stats }), <Icons.Chart size={14} />)}
        <span className="rs-grow" />
        {tool(vo.muted, vo.muted ? 'Unmute' : 'Mute game audio', () => editor.setView({ muted: !vo.muted }), vo.muted ? <Icons.Mute size={14} /> : <Icons.Speaker size={14} />)}
        {tool(maximized, 'Maximize the view', () => setMaximized(!maximized), <Icons.Fullscreen size={14} />)}
      </div>
      <div className={`rs-view-host${vo.aspect !== 'free' ? ' letterbox' : ''}`} ref={host}>
        <div className="rs-view-stage" ref={stage}>
          <canvas ref={canvasRef} className="rs-view-canvas" tabIndex={0} data-focus-key="F" onKeyDown={(e) => e.code === 'KeyF' && !e.ctrlKey && focusRef.current()} />
        </div>
        {vo.stats && stats ? <StatsOverlay s={stats} /> : null}
        {editor.mode !== 'edit' ? <div className="rs-play-frame" /> : null}
      </div>
    </div>
  );
}

/** Game view presets (aspect = width / height, 0 = free). Devices use their CSS-pixel aspect in portrait / landscape. */
const ASPECTS: { id: string; label: string; ratio: number }[] = [
  { id: 'free', label: 'Free Aspect', ratio: 0 },
  { id: '16:9', label: '16:9 Landscape', ratio: 16 / 9 },
  { id: '9:16', label: '9:16 Portrait', ratio: 9 / 16 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: 'phone-p', label: 'Phone 390×844', ratio: 390 / 844 },
  { id: 'phone-l', label: 'Phone 844×390', ratio: 844 / 390 },
  { id: 'tablet-p', label: 'Tablet 820×1180', ratio: 820 / 1180 },
  { id: 'tablet-l', label: 'Tablet 1180×820', ratio: 1180 / 820 },
];

interface ViewStats {
  fps: number;
  frame: number;
  update: number;
  render: number;
  objects: number;
  meshes: number;
  tris: number;
  particles: number;
  bones: number;
  heap: number;
  mode: string;
  loading: number;
}

/** Performance overlay (top-left of the view): monospaced counters with frame-budget bars. */
function StatsOverlay({ s }: { s: ViewStats }) {
  const bar = (ms: number, color: string) => (
    <span className="rs-stat-bar">
      <span style={{ width: `${Math.min(100, (ms / 16.67) * 100)}%`, background: color }} />
    </span>
  );
  const k = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));
  return (
    <div className="rs-view-stats">
      <div>
        FPS {s.fps.toFixed(1).padStart(5)} FT {s.frame.toFixed(2).padStart(6)}ms {bar(s.frame, s.frame > 17 ? '#e5a33a' : '#3fd36b')} {s.mode.toUpperCase()}
      </div>
      <div>
        Update {s.update.toFixed(2).padStart(6)}ms {bar(s.update, '#3fd36b')}
      </div>
      <div>
        Render {s.render.toFixed(2).padStart(6)}ms {bar(s.render, '#3aa0ff')}
      </div>
      <div>
        Objects {k(s.objects).padStart(5)} Meshes {k(s.meshes).padStart(5)} Tris {k(s.tris).padStart(6)}
      </div>
      <div>
        Particles {k(s.particles).padStart(5)} Bones {k(s.bones).padStart(4)}
        {s.heap ? ` Heap ${s.heap.toFixed(1)}MB` : ''}
        {s.loading ? ` Loading ${s.loading}` : ''}
      </div>
    </div>
  );
}

/** Screenshot request: taken by the frame loop right after a render (the drawing buffer is not preserved). */
let wantShot = false;
function screenshot(canvas: HTMLCanvasElement | null): void {
  if (canvas) wantShot = true;
}
function saveShot(canvas: HTMLCanvasElement): void {
  wantShot = false;
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `${editor.scene.name || 'view'}.png`;
  a.click();
}

function setGizmo(g: 'move' | 'rotate' | 'scale') {
  editor.gizmo = g;
  editor.emit('gizmo');
}
function setSpace(s: 'local' | 'global') {
  editor.gizmoSpace = s;
  editor.emit('gizmo');
}
export { setGizmo };

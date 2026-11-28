// Builds the Demo's Showcase scene through the editor API (run on a scratch copy, then copy Assets/Scenes/Showcase.scn.json and
// Assets/Animations/*.anim.json into examples/Demo): sprites, a spline + follower with a trail, a line, a hinged door with a
// motor, a navmesh with wandering agents, an animation clip, a virtual orbit camera + brain, UI controls.
(async () => {
  const E = window.__rsEditor;
  const C = window.__rsCore;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const V = (x, y, z) => new C.Vector3(x, y, z);
  E.newScene(true);
  await wait(300);
  const s = E.scene;
  const add = (name, folder, setup) => {
    const go = new C.GameObject(name);
    setup(go);
    s.add(go, folder);
    return go;
  };
  const env = s.root.folders[0] ?? s.root.addFolder('Environment');
  const level = s.root.addFolder('Level');
  const fx = s.root.addFolder('Showcase');
  const ui = s.root.addFolder('UI');
  // floor + walls (colliders for physics and the navmesh)
  add('Floor', level, (g) => {
    g.transform.localPosition.set(0, -0.1, 0);
    g.transform.localScale.set(24, 0.2, 24);
    g.addComponent('Mesh').material = null;
    g.getComponent('Mesh').shape = 'Box';
    g.getComponent('Mesh').color.set(0.55, 0.6, 0.66);
    g.addComponent('Collider');
  });
  for (const [x, z, w, d] of [[-4, 3, 6, 0.6], [5, -3, 0.6, 6]])
    add('Wall', level, (g) => {
      g.transform.localPosition.set(x, 1, z);
      g.transform.localScale.set(w, 2, d);
      g.addComponent('Mesh').color.set(0.75, 0.5, 0.35);
      g.addComponent('Collider');
    });
  // spinning gem sprites
  for (let i = 0; i < 5; i++)
    add(`Gem_${i}`, fx, (g) => {
      g.transform.localPosition.set(-6 + i * 3, 1.2, 7);
      const r = g.addComponent('SpriteRenderer');
      Object.assign(r, { sprite: 'Assets/Textures/GemSheet.png', columns: 4, rows: 2, billboard: 'Upright', pixelsPerUnit: 60 });
      const a = g.addComponent('SpriteAnimator');
      a.fps = 10 + i * 2;
    });
  // spline loop + follower with a trail
  const track = add('Track', fx, (g) => {
    g.transform.localPosition.set(0, 0.6, 0);
    const sp = g.addComponent('Spline');
    sp.points = [V(-7, 0, -7), V(0, 1.5, -9), V(7, 0, -7), V(9, 0.8, 0), V(7, 0, 7), V(-7, 0, 7)];
    sp.closed = true;
  });
  add('Runner', fx, (g) => {
    g.addComponent('Mesh').shape = 'Sphere';
    g.getComponent('Mesh').color.set(1, 0.8, 0.2);
    g.transform.localScale.set(0.5, 0.5, 0.5);
    const f = g.addComponent('SplineFollower');
    f.spline = track;
    f.speed = 4;
    const t = g.addComponent('TrailRenderer');
    Object.assign(t, { time: 1.2, startWidth: 0.35, additive: true });
    t.startColor.set(1, 0.7, 0.2);
    t.endColor.set(1, 0.2, 0.1);
  });
  // a glowing line (laser fence)
  add('Laser', fx, (g) => {
    g.transform.localPosition.set(-9, 0.5, -2);
    const l = g.addComponent('LineRenderer');
    l.positions = [V(0, 0, 0), V(0, 1, 2), V(0, 0, 4), V(0, 1, 6)];
    Object.assign(l, { startWidth: 0.08, endWidth: 0.08, additive: true });
    l.startColor.set(0.2, 1, 0.4);
    l.endColor.set(0.2, 0.6, 1);
  });
  // a motorised hinged door
  add('Door', fx, (g) => {
    g.transform.localPosition.set(-1, 1, -1);
    g.transform.localScale.set(2, 2, 0.15);
    g.addComponent('Mesh').color.set(0.3, 0.45, 0.85);
    g.addComponent('Collider');
    const rb = g.addComponent('RigidBody');
    rb.mass = 5;
    const j = g.addComponent('Joint');
    Object.assign(j, { jointType: 'Hinge', useMotor: true, motorSpeed: 60, motorForce: 50 });
    j.anchor.set(-0.5, 0, 0);
    j.axis.set(0, 1, 0);
  });
  // bobbing pillar animated by a clip
  const pillar = add('Pillar', fx, (g) => {
    g.transform.localPosition.set(3, 1, 3);
    g.addComponent('Mesh').shape = 'Cylinder';
    g.getComponent('Mesh').color.set(0.9, 0.3, 0.6);
    g.addComponent('Animation');
  });
  // navmesh + wandering agents
  const nav = add('NavMesh', level, (g) => {
    const n = g.addComponent('NavMeshSurface');
    n.voxelSize = 0.25;
  });
  for (let i = 0; i < 3; i++)
    add(`Wanderer_${i}`, fx, (g) => {
      g.transform.localPosition.set(-2 + i * 2, 0.5, 2);
      g.addComponent('Mesh').shape = 'Capsule';
      g.getComponent('Mesh').color.set(0.2, 0.8 - i * 0.2, 0.4 + i * 0.2);
      g.transform.localScale.set(0.5, 0.5, 0.5);
      const a = g.addComponent('NavMeshAgent');
      Object.assign(a, { speed: 2.5 + i * 0.5, baseOffset: 0.5, radius: 0.35 });
      g.addComponent('Wanderer');
    });
  // camera: orbit virtual camera around the runner + brain on the main camera
  const cam = s.allGameObjects().find((g) => g.getComponent('Camera'));
  cam.addComponent('CameraBrain');
  add('OrbitCam', fx, (g) => {
    const v = g.addComponent('VirtualCamera');
    Object.assign(v, { body: 'Orbit', distance: 16, pitch: 35, yaw: 20, follow: pillar });
  });
  // UI: a slider controlling the runner speed through a persistent call needs a script; show the controls with a label
  add('Hint', ui, (g) => {
    const t = g.addComponent('UIText');
    Object.assign(t, { anchor: 'Top', y: -16, width: 900, height: 40, fontSize: 22, text: 'Showcase: sprites · spline + trail · line · hinge motor · animation clip · navmesh agents · orbit camera (RMB)' });
  });
  void env;
  E.changed(true);
  await wait(300);
  nav.getComponent('NavMeshSurface').bake();
  // the pillar clip: bob + colour pulse
  const clipPath = await E.createClip('Assets/Animations', 'PillarBob');
  const clip = C.Assets.getClip(clipPath);
  Object.assign(clip, { length: 2, loop: true });
  clip.curves.push({ path: '', property: 'position.y', keys: [[0, 1], [1, 2], [2, 1]], interp: 'smooth' });
  clip.curves.push({ path: '', property: 'Mesh.color.b', keys: [[0, 0.6], [1, 1], [2, 0.6]], interp: 'smooth' });
  E.saveClipSoon(clipPath, clip);
  E.scene.findById(pillar.id).getComponent('Animation').clip = clipPath;
  E.changed(true);
  await wait(800);
  window.prompt = () => 'Showcase';
  E.setAssetFolder('Assets/Scenes');
  await E.saveScene(true);
  return { clipPath, objects: E.scene.allGameObjects().length };
})();

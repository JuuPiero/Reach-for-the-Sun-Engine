import test from 'node:test';
import assert from 'node:assert/strict';
import { Application, Collider, GameObject, Scene, Vector3, deserializeScene, serializeScene } from '@rs/core';
import { NavMesh, NavMeshAgent, NavMeshData, NavMeshObstacle, NavMeshPath, NavMeshSurface } from '@rs/navigation';
import { bakeBuffers, runBakeJob, type BakeJobInput } from '../src/bakeJob';

function level(): { scene: Scene; surface: NavMeshSurface } {
  const scene = new Scene('nav');
  const floor = new GameObject('Floor');
  floor.transform.localPosition.set(0, -0.1, 0);
  const fc = floor.addComponent(Collider);
  fc.size.set(12, 0.2, 12);
  scene.add(floor);
  // a wall across the middle with a gap at +x
  const wall = new GameObject('Wall');
  wall.transform.localPosition.set(-1.5, 1, 0);
  wall.addComponent(Collider).size.set(9, 2, 0.4);
  scene.add(wall);
  const nav = new GameObject('NavMesh');
  const surface = nav.addComponent(NavMeshSurface);
  surface.voxelSize = 0.25;
  scene.add(nav);
  return { scene, surface };
}

test('navigation: bake from colliders, path goes around a wall, data survives a scene round trip', () => {
  const { scene, surface } = level();
  const n = surface.bake();
  assert.ok(n > 500, `cells ${n}`);
  const path = new NavMeshPath();
  assert.ok(NavMesh.calculatePath(new Vector3(-3, 0, -3), new Vector3(-3, 0, 3), -1, path));
  assert.equal(path.status, 'PathComplete');
  assert.ok(path.corners.length >= 3, `corners ${path.corners.length}`);
  assert.ok(path.corners.some((c) => c.x > 2.8), 'goes through the gap at +x');
  assert.ok(path.length > 8, `length ${path.length.toFixed(2)} (straight would be 6)`);
  const s = NavMesh.samplePosition(new Vector3(0, 3, 0.05), 5);
  assert.ok(s.hit && Math.abs(s.position.y) < 0.2, 'sample snaps onto the floor');
  const r = NavMesh.raycast(new Vector3(-3, 0, -3), new Vector3(-3, 0, 3));
  assert.ok(r.hit && r.position.z < 0, 'raycast stops at the wall');
  // round trip: the baked data is a field of the surface
  const json = serializeScene(scene);
  surface.clear();
  assert.equal(NavMesh.count, 0);
  const copy = deserializeScene(json, 'copy');
  const s2 = copy.allGameObjects().find((g) => g.name === 'NavMesh')!.getComponent(NavMeshSurface)!;
  assert.ok(s2.navMeshData && s2.navMeshData.nodeCount === n, 'reloaded data');
});

test('navigation: an agent walks to its destination around the wall; a carving obstacle makes it re-plan', () => {
  const { scene, surface } = level();
  surface.bake();
  const a = new GameObject('Agent');
  a.transform.localPosition.set(-3, 0, -3);
  const agent = a.addComponent(NavMeshAgent);
  agent.speed = 4;
  scene.add(a);
  Application._reset();
  scene.begin();
  scene.step(1 / 60);
  assert.ok(agent.setDestination(new Vector3(-3, 0, 3)));
  for (let i = 0; i < 60 * 8 && !agent.arrived; i++) scene.step(1 / 60);
  const p = a.transform.position;
  assert.ok(agent.arrived && Vector3.Distance(p, new Vector3(-3, 0, 3)) < 0.4, `arrived at ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
  // block the gap: the agent going back must find no complete path (partial) — carving bumps the data version
  const block = new GameObject('Block');
  block.transform.localPosition.set(4.5, 1, 0);
  const ob = block.addComponent(NavMeshObstacle);
  ob.size.set(3.2, 2, 1);
  scene.add(block);
  scene.step(1 / 60);
  agent.setDestination(new Vector3(-3, 0, -3));
  assert.equal(agent.path.status, 'PathPartial', 'the gap is carved');
  scene.destroy(block);
  scene.step(1 / 60);
  scene.step(1 / 60);
  assert.equal(agent.path.status, 'PathComplete', 're-planned when the obstacle went away');
  scene.end();
});

test('navigation: baking in the background — the old navmesh answers meanwhile, late results are dropped, agents and carving follow', async () => {
  const { scene, surface } = level();
  surface.bake();
  const expected = surface.bakedData;
  const old = surface.navMeshData!;
  // no worker (Node): the same bake on this thread
  const p = surface.bakeAsync();
  assert.equal(surface.navMeshData, old);
  assert.equal(await p, old.nodeCount);
  assert.notEqual(surface.navMeshData, old);
  assert.equal(surface.bakedData, expected);

  // a worker answering when the test says so
  type Msg = { id: number; job: BakeJobInput };
  const g = globalThis as unknown as { Worker?: unknown };
  const posted: Msg[] = [];
  let worker: { onmessage?: (e: unknown) => void; onerror?: (e: unknown) => void } = {};
  g.Worker = class {
    constructor() {
      worker = this as typeof worker;
    }
    postMessage(m: Msg) {
      posted.push(structuredClone(m));
    }
    terminate() {}
  };
  const answer = (m: Msg) => {
    const out = runBakeJob(m.job);
    worker.onmessage!({ data: structuredClone({ id: m.id, out }, { transfer: bakeBuffers(out) }) });
  };
  try {
    const first = surface.bakeAsync();
    surface.voxelSize = 0.5;
    const second = surface.bakeAsync();
    answer(posted[1]);
    await second;
    const coarse = surface.navMeshData!;
    assert.ok(coarse instanceof NavMeshData && Math.abs(coarse.cellSize - 0.5) < 1e-6);
    answer(posted[0]);
    await first;
    assert.equal(surface.navMeshData, coarse, 'an older bake arriving late changes nothing');
    surface.voxelSize = 0.25;
    const third = surface.bakeAsync();
    surface.clear();
    answer(posted[2]);
    await third;
    assert.equal(surface.bakedData, '', 'cleared meanwhile');

    // in play: an agent on its way re-plans, a standing obstacle carves the new navmesh too
    surface.bake();
    const a = new GameObject('Agent');
    a.transform.localPosition.set(-3, 0, -3);
    const agent = a.addComponent(NavMeshAgent);
    scene.add(a);
    const block = new GameObject('Block');
    block.transform.localPosition.set(4.5, 1, 0);
    block.addComponent(NavMeshObstacle).size.set(3.2, 2, 1);
    scene.add(block);
    Application._reset();
    scene.begin();
    scene.step(1 / 60);
    agent.setDestination(new Vector3(-3, 0, 3));
    assert.equal(agent.path.status, 'PathPartial');
    const corners = agent.path.corners;
    const fourth = surface.bakeAsync();
    worker.onerror!({ preventDefault() {} }); // the worker dies: baked on this thread
    await fourth;
    scene.step(1 / 60);
    scene.step(1 / 60);
    assert.notEqual(agent.path.corners, corners, 're-planned');
    assert.equal(agent.path.status, 'PathPartial', 'the obstacle carves the new navmesh');
    scene.end();
  } finally {
    delete g.Worker;
  }
});

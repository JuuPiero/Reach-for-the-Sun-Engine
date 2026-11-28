import { Behavior, Vector3, field } from '@rs/core';
import { NavMesh, NavMeshAgent } from '@rs/navigation';

/** Walks to random points of the navmesh around its start (NavMeshAgent on the same object). */
export class Wanderer extends Behavior {
  @field({ min: 1, step: 0.5 }) radius = 5;
  @field({ min: 0, step: 0.1 }) pause = 0.5;
  private _home = new Vector3();
  private _waiting = false;

  start(): void {
    this._home = this.transform.position;
    this.next();
  }

  update(): void {
    const agent = this.getComponent(NavMeshAgent);
    if (!agent || this._waiting || !agent.arrived) return;
    this._waiting = true;
    this.invoke(() => {
      this._waiting = false;
      this.next();
    }, this.pause);
  }

  private next(): void {
    const agent = this.getComponent(NavMeshAgent);
    if (!agent) return;
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * this.radius;
    const hit = NavMesh.samplePosition(this._home.add(new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r)), 2);
    if (hit.hit) agent.setDestination(hit.position);
  }
}

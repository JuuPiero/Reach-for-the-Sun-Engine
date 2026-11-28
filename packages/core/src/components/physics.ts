import { Component, type GameObject } from '../GameObject';
import { Vector3 } from '../math';
import { Physics } from '../Physics';
import { field, Types } from '../reflection';

/**
 * Physics components (simulated by the installed provider, `@rs/physics`).
 * - Collider: a shape on the object; with no RigidBody on it or a parent it is static scenery. Colliders of children of a
 *   RigidBody belong to that body (compound).
 * - RigidBody: Dynamic (simulated), Kinematic (moved by its Transform), Static.
 * - CharacterController: a kinematic capsule moved with `move()` (slides along walls, climbs steps, snaps to the ground).
 * Behaviors on the object receive onCollisionEnter / onCollisionExit (Collision) and onTriggerEnter / onTriggerExit (GameObject).
 */

export const COLLIDER_SHAPES = ['Box', 'Sphere', 'Capsule', 'Cylinder'] as const;
export type ColliderShape = (typeof COLLIDER_SHAPES)[number];

export class Collider extends Component {
  @field({ type: 'enum', options: COLLIDER_SHAPES }) shape: ColliderShape = 'Box';
  /** Offset from the object's origin (local space). */
  center = new Vector3(0, 0, 0);
  /** Box size (local, × the object's scale). */
  size = new Vector3(1, 1, 1);
  /** Sphere / capsule / cylinder radius. */
  @field({ min: 0.001, step: 0.05 }) radius = 0.5;
  /** Capsule / cylinder total height (along local Y). */
  @field({ min: 0.001, step: 0.05 }) height = 2;
  /** Reports overlaps (onTriggerEnter / Exit) without blocking. */
  isTrigger = false;
  @field({ min: 0, max: 2, step: 0.05 }) friction = 0.5;
  @field({ min: 0, max: 1, step: 0.05 }) restitution = 0;
}

export const BODY_TYPES = ['Dynamic', 'Kinematic', 'Static'] as const;
export type BodyType = (typeof BODY_TYPES)[number];

export class RigidBody extends Component {
  @field({ type: 'enum', options: BODY_TYPES }) bodyType: BodyType = 'Dynamic';
  @field({ min: 0.001, step: 0.1 }) mass = 1;
  @field({ min: 0, step: 0.01 }) linearDamping = 0;
  @field({ min: 0, step: 0.01 }) angularDamping = 0.05;
  useGravity = true;
  /** Continuous collision detection (fast small bodies). */
  ccd = false;
  @field({ header: 'Constraints' }) freezeRotationX = false;
  freezeRotationY = false;
  freezeRotationZ = false;

  private api() {
    const s = this.gameObject?.scene;
    return s && Physics.provider ? Physics.provider.body(s, this.gameObject) : null;
  }
  get velocity(): Vector3 {
    return this.api()?.getVelocity() ?? Vector3.Zero();
  }
  set velocity(v: Vector3) {
    this.api()?.setVelocity(v);
  }
  get angularVelocity(): Vector3 {
    return this.api()?.getAngularVelocity() ?? Vector3.Zero();
  }
  set angularVelocity(v: Vector3) {
    this.api()?.setAngularVelocity(v);
  }
  addForce(f: Vector3): void {
    this.api()?.addForce(f);
  }
  addImpulse(i: Vector3): void {
    this.api()?.addImpulse(i);
  }
  addTorque(t: Vector3): void {
    this.api()?.addTorque(t);
  }
  /** After moving a dynamic body's Transform from a script: teleport the body there. */
  syncFromTransform(): void {
    this.api()?.syncFromTransform();
  }
  wakeUp(): void {
    this.api()?.wakeUp();
  }
}

export class CharacterController extends Component {
  @field({ min: 0.01, step: 0.05 }) radius = 0.4;
  /** Total capsule height. */
  @field({ min: 0.02, step: 0.05 }) height = 1.8;
  /** Capsule centre relative to the object's origin. */
  center = new Vector3(0, 0.9, 0);
  /** Highest step climbed automatically. */
  @field({ min: 0, step: 0.05 }) stepOffset = 0.3;
  /** Steepest walkable slope, degrees. */
  @field({ min: 0, max: 89 }) slopeLimit = 45;
  /** Gap kept around the capsule. */
  @field({ min: 0.001, step: 0.005 }) skinWidth = 0.02;
  /** @internal */ _grounded = false;
  /** @internal */ readonly _velocity = new Vector3();

  /** On the ground after the last move. */
  get isGrounded(): boolean {
    return this._grounded;
  }
  /** Actual velocity of the last move. */
  get velocity(): Vector3 {
    return this._velocity.clone();
  }

  /** Moves by a world displacement, sliding along obstacles. Returns the actual movement. */
  move(displacement: Vector3): Vector3 {
    const s = this.gameObject?.scene;
    const p = Physics.provider;
    if (!s || !p || !s.playing) {
      this.transform.localPosition.addInPlace(displacement);
      this.transform.markDirty();
      return displacement.clone();
    }
    const r = p.moveCharacter(s, this.gameObject, displacement);
    this._grounded = r.grounded;
    return r.moved;
  }
}

export const JOINT_TYPES = ['Fixed', 'Hinge', 'Ball', 'Slider', 'Spring', 'Rope'] as const;
export type JointType = (typeof JOINT_TYPES)[number];

/**
 * Connects the object's body (it needs a Dynamic RigidBody) to another body (`connectedBody`) or to a fixed point of the world.
 * - Fixed: welded. Hinge: rotates around `axis` (limits in degrees, motor in degrees / s). Ball: rotates freely around the anchor.
 * - Slider: moves along `axis` (limits in metres, motor in m / s). Spring: pulled back to `restLength`. Rope: at most `restLength`.
 * The anchor is in the object's local space; the connected body's anchor is taken from the pose when the joint is created.
 * `breakForce` > 0: the joint breaks above that force (newtons, estimated from the body's motion) — behaviors receive
 * `onJointBreak(force)` and the component is disabled.
 */
export class Joint extends Component {
  @field({ type: 'enum', options: JOINT_TYPES }) jointType: JointType = 'Hinge';
  /** Other body (an object with a RigidBody); none = attached to the world. */
  @field({ type: 'gameobject' }) connectedBody: GameObject | null = null;
  /** Anchor point (local space of this object). */
  anchor = new Vector3(0, 0, 0);
  /** The connected anchor is where the anchor is when the joint is created (else `connectedAnchor`). */
  autoConnectedAnchor = true;
  /** Anchor on the connected body (its local space), or a world point without one. */
  @field({ visibleIf: (j: Joint) => !j.autoConnectedAnchor }) connectedAnchor = new Vector3(0, 0, 0);
  /** Hinge / slider axis (local space). */
  @field({ visibleIf: (j: Joint) => j.jointType === 'Hinge' || j.jointType === 'Slider' }) axis = new Vector3(1, 0, 0);
  /** The two bodies still collide with each other. */
  enableCollision = false;
  @field({ header: 'Limits', visibleIf: (j: Joint) => j.jointType === 'Hinge' || j.jointType === 'Slider' }) useLimits = false;
  @field({ visibleIf: (j: Joint) => j.useLimits && (j.jointType === 'Hinge' || j.jointType === 'Slider') }) min = -45;
  @field({ visibleIf: (j: Joint) => j.useLimits && (j.jointType === 'Hinge' || j.jointType === 'Slider') }) max = 45;
  @field({ header: 'Motor', visibleIf: (j: Joint) => j.jointType === 'Hinge' || j.jointType === 'Slider' }) useMotor = false;
  @field({ visibleIf: (j: Joint) => j.useMotor && (j.jointType === 'Hinge' || j.jointType === 'Slider') }) motorSpeed = 90;
  @field({ min: 0, visibleIf: (j: Joint) => j.useMotor && (j.jointType === 'Hinge' || j.jointType === 'Slider') }) motorForce = 10;
  @field({ header: 'Spring / Rope', min: 0, step: 0.05, visibleIf: (j: Joint) => j.jointType === 'Spring' || j.jointType === 'Rope' }) restLength = 1;
  @field({ min: 0, visibleIf: (j: Joint) => j.jointType === 'Spring' }) stiffness = 20;
  @field({ min: 0, visibleIf: (j: Joint) => j.jointType === 'Spring' }) damping = 1;
  /** 0 = unbreakable. */
  @field({ header: 'Breaking', min: 0 }) breakForce = 0;
  /** @internal set by the provider when the joint broke (play mode). */
  _broken = false;
  /** Last estimated joint force (newtons, play mode). */
  get currentForce(): number {
    return this._force;
  }
  /** @internal */ _force = 0;
  get broken(): boolean {
    return this._broken;
  }
}

Types.register(Collider, 'Collider', 'component', { menu: 'Physics/Collider' });
Types.register(Joint, 'Joint', 'component', { menu: 'Physics/Joint' });
Types.register(RigidBody, 'RigidBody', 'component', { menu: 'Physics/RigidBody', single: true });
Types.register(CharacterController, 'CharacterController', 'component', { menu: 'Physics/CharacterController', single: true });

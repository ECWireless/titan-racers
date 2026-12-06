import type * as pc from "playcanvas";

import { PHYSICS_GROUP, PHYSICS_MASK } from "../physics/collision-groups";
import type {
  AmmoLooseApi,
  AmmoLooseBody,
  AmmoLooseWorld,
  AmmoTransform,
  AmmoVector3,
} from "./course-loose-objects";

// A kart's wheels are raycasts that sense only the ground, so on their own
// a cup or a plate stack lower than the kart's floor passes through a
// tire. Here each tire is also a solid that meets only light loose things,
// moved with the kart through each of Bullet's substeps, as heavy as the
// kart is at its hub, and the kart takes every push its tires take.

type Vec3 = { x: number; y: number; z: number };
type Quaternion = { w: number; x: number; y: number; z: number };

/** The few more Ammo calls the tires make. */
export type KartWheelPusherApi = AmmoLooseApi & {
  addFunction(callback: (world: number, stepSeconds: number) => void, signature: string): number;
};
export type KartWheelPusherWorld = AmmoLooseWorld & {
  setInternalTickCallback(callback: number, worldUserInfo: number, isPreTick: boolean): void;
};
/** The kart's own Ammo body. */
export type AmmoKartBody = {
  activate(force?: boolean): void;
  applyImpulse(impulse: object, relativePosition: object): void;
  getAngularVelocity(): AmmoVector3;
  getLinearVelocity(): AmmoVector3;
  getWorldTransform(): AmmoTransform;
};
/** The kart behind the tires: its body, mass (kg), and principal moments (kg·m²) in its body's frame. */
export type KartWheelPusherKart = { body: AmmoKartBody; inertia: Vec3; mass: number };
type AmmoWheelBody = AmmoLooseBody & {
  setActivationState(state: number): void;
  setMassProps(mass: number, inertia: object): void;
};

// Bullet's DISABLE_DEACTIVATION state and BT_DISABLE_WORLD_GRAVITY flag.
const DISABLE_DEACTIVATION = 4;
const DISABLE_WORLD_GRAVITY = 1;
// A pumped rubber tire gives back about half a hit's closing speed.
const TIRE_RESTITUTION = 0.5;
// Spin is ignored, so a tread's drag would point up the tire's face where a
// rolling tire's points down it: the shape is frictionless and pushes only
// along its face.
const TIRE_FRICTION = 0;
// This Ammo build cannot free a function it was handed, so each Ammo
// instance gets one pre-substep callback, which calls the live tires.
const substepCallbacks = new WeakMap<object, { live: KartWheelPushers | null; pointer: number }>();

/** q·v, into `out`. */
function rotateInto(
  out: Float64Array,
  qw: number,
  qx: number,
  qy: number,
  qz: number,
  x: number,
  y: number,
  z: number,
) {
  // v + 2w(u × v) + 2u × (u × v), for u the quaternion's vector part.
  const cx = qy * z - qz * y;
  const cy = qz * x - qx * z;
  const cz = qx * y - qy * x;
  out[0] = x + 2 * (qw * cx + qy * cz - qz * cy);
  out[1] = y + 2 * (qw * cy + qz * cx - qx * cz);
  out[2] = z + 2 * (qw * cz + qx * cy - qy * cx);
}

/**
 * A kart's tires as cylinders, axis along the axle, that meet only light
 * loose things. Before each of Bullet's substeps each sits at its hub on
 * the kart as the kart is then, moving as that point of the kart moves, so
 * a tire never skips a substep's
 * travel (under 5 cm, see selectKartPhysicsSubsteps) past a thing, and
 * holds no motion of its own across a teleport.
 *
 * Each is a body as heavy as the kart is at its hub, so Bullet shares a
 * hit between the tire and the thing as between the kart and the thing:
 * a thing pinned on a table pushes the tire back rather than the table
 * pushing through it. After each substep, the kart takes the push its
 * tire took, at the hub, and the tire goes back to the kart's motion.
 */
export class KartWheelPushers {
  private readonly allocations: object[] = [];
  private readonly bodies: AmmoWheelBody[];
  private readonly callback: { live: KartWheelPushers | null; pointer: number };
  /** Each hub on the kart, in the kart body's frame: position xyz, rotation wxyz. */
  private readonly hubs: Float64Array;
  /** Each tire's mass, kg: the kart's at its hub (setHub). */
  private readonly masses: Float64Array;
  /** Each tire's hub from the kart's center, and its velocity, as last placed, xyz. */
  private readonly arms: Float64Array;
  // Single precision, as Bullet keeps it, so an untouched tire reads back no push.
  private readonly velocities: Float32Array;
  private readonly arm = new Float64Array(3);
  private readonly zero: InstanceType<AmmoLooseApi["btVector3"]>;
  private readonly transform: AmmoTransform;
  private readonly origin: InstanceType<AmmoLooseApi["btVector3"]>;
  private readonly turn: { setValue(x: number, y: number, z: number, w: number): void };
  private readonly vector: InstanceType<AmmoLooseApi["btVector3"]>;
  private readonly lever: InstanceType<AmmoLooseApi["btVector3"]>;
  // A substep has run since the tires' contacts were last read.
  private pending = false;
  private pushes = 0;

  constructor(
    private readonly ammo: KartWheelPusherApi,
    private readonly world: KartWheelPusherWorld,
    private readonly kart: KartWheelPusherKart,
    wheels: ReadonlyArray<{ radius: number; width: number }>,
  ) {
    // No rotational inertia: a push turns the kart, not the tire.
    const zero = new ammo.btVector3(0, 0, 0);
    this.zero = zero;
    this.bodies = wheels.map(({ radius, width }) => {
      const half = new ammo.btVector3(width / 2, radius, radius);
      const shape = new ammo.btCylinderShapeX(half);
      ammo.destroy(half);
      // No motion state: place() moves it before each substep.
      const info = new ammo.btRigidBodyConstructionInfo(
        kart.mass,
        null as unknown as object,
        shape,
        zero,
      );
      const body = new ammo.btRigidBody(info) as AmmoWheelBody;
      ammo.destroy(info);
      this.allocations.push(shape);
      body.setActivationState(DISABLE_DEACTIVATION);
      body.setFriction(TIRE_FRICTION);
      body.setRestitution(TIRE_RESTITUTION);
      // It falls with the kart, which place() gives it; nothing else pulls it.
      body.setFlags(DISABLE_WORLD_GRAVITY);
      world.addRigidBody(body, PHYSICS_GROUP.kartWheel, PHYSICS_MASK.kartWheel);
      body.setGravity(zero);
      return body;
    });
    this.masses = new Float64Array(wheels.length).fill(kart.mass);
    this.arms = new Float64Array(3 * wheels.length);
    this.velocities = new Float32Array(3 * wheels.length);
    this.hubs = new Float64Array(7 * wheels.length);
    for (let at = 0; at < wheels.length; at += 1) this.hubs[7 * at + 3] = 1;
    this.transform = new ammo.btTransform();
    this.transform.setIdentity();
    this.origin = new ammo.btVector3(0, 0, 0);
    this.turn = new ammo.btQuaternion(0, 0, 0, 1) as typeof this.turn;
    this.vector = new ammo.btVector3(0, 0, 0);
    this.lever = new ammo.btVector3(0, 0, 0);
    // Bullet calls it before each substep; PlayCanvas keeps the after-tick
    // callback for its collision events.
    let callback = substepCallbacks.get(ammo);
    if (!callback) {
      const shared: { live: KartWheelPushers | null; pointer: number } = { live: null, pointer: 0 };
      shared.pointer = ammo.addFunction(() => shared.live?.beforeSubstep(), "vif");
      substepCallbacks.set(ammo, (callback = shared));
    }
    this.callback = callback;
    callback.live = this;
    world.setInternalTickCallback(callback.pointer, 0, true);
  }

  /**
   * Where a wheel's hub sits on the kart this step, in the kart body's
   * frame, turned as its steering turns it, the axle along its x and its
   * rolling direction along −z.
   */
  setHub(index: number, position: Vec3, rotation: Quaternion) {
    // The kart's mass at the hub along a direction n: a push there both
    // moves the kart and turns it, 1/m = 1/M + Σ (r × n)ᵢ² / Iᵢ. The tire
    // takes the lighter of the kart's masses there upward and rolling
    // ahead: a hub out at a corner gives most upward, pitching and rolling
    // the kart.
    const mass = Math.min(
      this.massAlong(position, rotation, 0, 1, 0),
      this.massAlong(position, rotation, 0, 0, -1),
    );
    if (Math.abs(mass - this.masses[index]!) > 0.01 * mass) {
      this.masses[index] = mass;
      this.bodies[index]!.setMassProps(mass, this.zero);
    }
    const at = 7 * index;
    this.hubs[at] = position.x;
    this.hubs[at + 1] = position.y;
    this.hubs[at + 2] = position.z;
    this.hubs[at + 3] = rotation.w;
    this.hubs[at + 4] = rotation.x;
    this.hubs[at + 5] = rotation.y;
    this.hubs[at + 6] = rotation.z;
  }

  /** The kart's mass at a hub along a direction in the hub's frame. */
  private massAlong(position: Vec3, rotation: Quaternion, x: number, y: number, z: number) {
    const { arm, kart } = this;
    rotateInto(arm, rotation.w, rotation.x, rotation.y, rotation.z, x, y, z);
    const cx = position.y * arm[2]! - position.z * arm[1]!;
    const cy = position.z * arm[0]! - position.x * arm[2]!;
    const cz = position.x * arm[1]! - position.y * arm[0]!;
    return (
      1 /
      (1 / kart.mass +
        (cx * cx) / kart.inertia.x +
        (cy * cy) / kart.inertia.y +
        (cz * cz) / kart.inertia.z)
    );
  }

  /** After each fixed step: the kart takes back the last substep's pushes. */
  afterStep() {
    if (this.pending) this.takeBack();
    this.pending = false;
  }

  /** How many tires, and how many pushes they have given the kart, for tests. */
  describe() {
    return { count: this.bodies.length, pushes: this.pushes };
  }

  destroy() {
    this.world.setInternalTickCallback(0, 0, true);
    if (this.callback.live === this) this.callback.live = null;
    for (const body of this.bodies) {
      this.world.removeRigidBody(body);
      this.ammo.destroy(body);
    }
    [
      ...this.allocations,
      this.transform,
      this.origin,
      this.turn,
      this.vector,
      this.lever,
      this.zero,
    ].forEach(
      (allocation) => this.ammo.destroy(allocation),
    );
  }

  /** Bullet's pre-substep callback, through the shared one. */
  beforeSubstep() {
    if (this.pending) this.takeBack();
    this.place();
    this.pending = true;
  }

  /** Each tire at its hub on the kart as it is now, moving as the kart moves there. */
  private place() {
    const kart = this.kart.body;
    const pose = kart.getWorldTransform();
    const o = pose.getOrigin();
    const ox = o.x();
    const oy = o.y();
    const oz = o.z();
    const q = pose.getRotation();
    const qw = q.w();
    const qx = q.x();
    const qy = q.y();
    const qz = q.z();
    const v = kart.getLinearVelocity();
    const vx = v.x();
    const vy = v.y();
    const vz = v.z();
    const w = kart.getAngularVelocity();
    const wx = w.x();
    const wy = w.y();
    const wz = w.z();
    const { arm, arms, bodies, hubs } = this;
    for (let index = 0; index < bodies.length; index += 1) {
      const body = bodies[index]!;
      const at = 7 * index;
      rotateInto(arm, qw, qx, qy, qz, hubs[at]!, hubs[at + 1]!, hubs[at + 2]!);
      const ax = arm[0]!;
      const ay = arm[1]!;
      const az = arm[2]!;
      arms[3 * index] = ax;
      arms[3 * index + 1] = ay;
      arms[3 * index + 2] = az;
      const hw = hubs[at + 3]!;
      const hx = hubs[at + 4]!;
      const hy = hubs[at + 5]!;
      const hz = hubs[at + 6]!;
      this.origin.setValue(ox + ax, oy + ay, oz + az);
      this.turn.setValue(
        qw * hx + qx * hw + qy * hz - qz * hy,
        qw * hy - qx * hz + qy * hw + qz * hx,
        qw * hz + qx * hy - qy * hx + qz * hw,
        qw * hw - qx * hx - qy * hy - qz * hz,
      );
      this.transform.setOrigin(this.origin);
      this.transform.setRotation(this.turn);
      body.setWorldTransform(this.transform);
      body.setInterpolationWorldTransform(this.transform);
      // The kart's velocity at the hub: v + ω × arm.
      const ux = vx + wy * az - wz * ay;
      const uy = vy + wz * ax - wx * az;
      const uz = vz + wx * ay - wy * ax;
      this.velocities[3 * index] = ux;
      this.velocities[3 * index + 1] = uy;
      this.velocities[3 * index + 2] = uz;
      this.vector.setValue(ux, uy, uz);
      body.setLinearVelocity(this.vector);
      body.setInterpolationLinearVelocity(this.vector);
      this.vector.setValue(wx, wy, wz);
      body.setAngularVelocity(this.vector);
      body.setInterpolationAngularVelocity(this.vector);
    }
  }

  /**
   * The kart takes, at each hub, the push its tire took in the substep just
   * run: the tire's mass times the change in its velocity, since nothing
   * but light things touches it.
   */
  private takeBack() {
    const { arms, bodies, masses, velocities } = this;
    let pushed = false;
    for (let index = 0; index < bodies.length; index += 1) {
      const v = bodies[index]!.getLinearVelocity();
      const mass = masses[index]!;
      const jx = mass * (v.x() - velocities[3 * index]!);
      const jy = mass * (v.y() - velocities[3 * index + 1]!);
      const jz = mass * (v.z() - velocities[3 * index + 2]!);
      // Under a micronewton-second is no push, only float rounding.
      if (!(jx * jx + jy * jy + jz * jz > 1e-12)) continue;
      this.vector.setValue(jx, jy, jz);
      this.lever.setValue(arms[3 * index]!, arms[3 * index + 1]!, arms[3 * index + 2]!);
      this.kart.body.applyImpulse(this.vector, this.lever);
      this.pushes += 1;
      pushed = true;
    }
    if (pushed) this.kart.body.activate();
  }
}

/**
 * The tires of a solo race's kart as solids for its light loose things;
 * `wheels` are its tires' sizes, in its wheel order.
 */
export function addKartWheelPushers(
  app: pc.AppBase,
  kart: KartWheelPusherKart,
  wheels: ReadonlyArray<{ radius: number; width: number }>,
) {
  const ammo = (globalThis as typeof globalThis & { Ammo?: KartWheelPusherApi }).Ammo;
  const world = app.systems.rigidbody?.dynamicsWorld as KartWheelPusherWorld | undefined;
  if (!ammo || !world) throw new Error("Ammo is unavailable for kart wheel pushers");
  return new KartWheelPushers(ammo, world, kart, wheels);
}

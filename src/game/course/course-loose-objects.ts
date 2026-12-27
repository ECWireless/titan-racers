import * as pc from "playcanvas";

import { getContactObjectId } from "../audio/race-audio-mapping";
import { PHYSICS_GROUP, PHYSICS_MASK } from "../physics/collision-groups";
import {
  type CourseDocument,
  type CourseObject,
  quaternionFromEulerAngles,
} from "./course-document";
import { type CourseLooseType, getCourseLooseType } from "./course-loose-types";
import {
  ammoTransform,
  carry,
  conjugate,
  multiply,
  type Quaternion,
  rotate,
  type Vec3,
} from "./course-pose";

// Loose things (the course interactables standard): each a dynamic Ammo
// body of its true mass, with the parts attached to it, that a kart shoves
// or sends flying. They rest asleep where authored until something wakes
// them, and stay where they land until the race is reset.

/** A thing's pose: where its object stands, turned as it is. */
export type CourseLoosePose = { position: Vec3; rotation: Quaternion };

/**
 * Whose a thing is on a room's page: at rest and no one's, as in a solo
 * race; this page's own, moving, which also meets rivals' boxes; or a
 * rival's, placed from its reports, which meets only this page's kart and
 * tires and takes no gravity here. A solo race keeps every thing at rest.
 */
type CourseLooseRole = "rest" | "mine" | "theirs";

type LooseShape =
  | { kind: "box"; halfExtents: Vec3 }
  | { kind: "cylinder"; axis: 0 | 1 | 2; height: number; radius: number }
  | { kind: "sphere"; radius: number };

/** One loose thing's body, from its document. */
export type CourseLooseBody = {
  id: string;
  type: CourseLooseType;
  /** Where the body starts: at its colliders' center of volume, turned as its thing. */
  pose: CourseLoosePose;
  /** Its colliders, in the body's frame. */
  shapes: Array<CourseLoosePose & { shape: LooseShape }>;
  /** The thing and its parts as drawn, in the body's frame; the thing first. */
  members: Array<CourseLoosePose & { id: string }>;
};

const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const subtract = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** `pose` seen from `frame`. */
function relative(frame: CourseLoosePose, pose: CourseLoosePose): CourseLoosePose {
  const inverse = conjugate(frame.rotation);
  return {
    position: rotate(inverse, subtract(pose.position, frame.position)),
    rotation: multiply(inverse, pose.rotation),
  };
}

/** A pose given in `frame`, in the world. */
function compose(frame: CourseLoosePose, pose: CourseLoosePose): CourseLoosePose {
  return {
    position: add(frame.position, rotate(frame.rotation, pose.position)),
    rotation: multiply(frame.rotation, pose.rotation),
  };
}

function objectPose(object: CourseObject): CourseLoosePose {
  return {
    position: { ...object.transform.position },
    rotation: quaternionFromEulerAngles(object.transform.rotation),
  };
}

function volume(shape: LooseShape) {
  if (shape.kind === "box") {
    return 8 * shape.halfExtents.x * shape.halfExtents.y * shape.halfExtents.z;
  }
  if (shape.kind === "cylinder") return Math.PI * shape.radius ** 2 * shape.height;
  return (4 / 3) * Math.PI * shape.radius ** 3;
}

/** From no turn toward `turn`, by `share`: near enough for a short ease. */
function nlerpFromIdentity(turn: Quaternion, share: number): Quaternion {
  const sign = turn.w < 0 ? -1 : 1;
  const w = 1 - share + sign * turn.w * share;
  const x = sign * turn.x * share;
  const y = sign * turn.y * share;
  const z = sign * turn.z * share;
  const length = Math.hypot(w, x, y, z);
  return { w: w / length, x: x / length, y: y / length, z: z / length };
}

/** Half the shape's thinnest size: a sphere that fits inside it. */
function inscribedRadius(shape: LooseShape) {
  if (shape.kind === "box") {
    return Math.min(shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z);
  }
  if (shape.kind === "cylinder") return Math.min(shape.radius, shape.height / 2);
  return shape.radius;
}

/**
 * Each loose thing of a course as one body: the thing's collider and its
 * parts', about their center of volume, which stands in for the center of
 * mass. A collider's offset turns with its object but never scales.
 */
export function getCourseLooseBodies(document: CourseDocument): CourseLooseBody[] {
  return document.objects.flatMap((object) => {
    const type = object.loose ? getCourseLooseType(object.loose) : null;
    if (!type) return [];
    const parts = [
      object,
      ...document.objects.filter((part) => part.attachedTo === object.id),
    ];
    const colliders = parts.flatMap((part) => {
      const { collision } = part;
      if (!collision || collision.shape === "arc" || collision.shape === "elbow") {
        return [];
      }
      const shape: LooseShape =
        collision.shape === "box"
          ? { halfExtents: { ...collision.halfExtents }, kind: "box" }
          : collision.shape === "cylinder"
            ? {
                axis: collision.axis,
                height: collision.height,
                kind: "cylinder",
                radius: collision.radius,
              }
            : { kind: "sphere", radius: collision.radius };
      const pose = compose(objectPose(part), {
        position: collision.offset.position,
        rotation: quaternionFromEulerAngles(collision.offset.rotation),
      });
      return [{ ...pose, shape, volume: volume(shape) }];
    });
    const total = colliders.reduce((sum, { volume }) => sum + volume, 0);
    if (total <= 0) return [];
    const center = colliders.reduce(
      (sum, { position, volume }) => ({
        x: sum.x + (position.x * volume) / total,
        y: sum.y + (position.y * volume) / total,
        z: sum.z + (position.z * volume) / total,
      }),
      { x: 0, y: 0, z: 0 },
    );
    const pose = { position: center, rotation: objectPose(object).rotation };
    return [
      {
        id: object.id,
        members: parts.map((part) => ({ id: part.id, ...relative(pose, objectPose(part)) })),
        pose,
        shapes: colliders.map(({ shape, ...collider }) => ({
          shape,
          ...relative(pose, collider),
        })),
        type,
      },
    ];
  });
}

/** The few Ammo calls loose bodies make, so tests can drive real Ammo in Node. */
export type AmmoVector3 = { x(): number; y(): number; z(): number };
type AmmoQuaternion = AmmoVector3 & { w(): number };
export type AmmoTransform = {
  getOrigin(): AmmoVector3;
  getRotation(): AmmoQuaternion;
  setIdentity(): void;
  setOrigin(origin: object): void;
  setRotation(rotation: object): void;
};
type AmmoShape = { calculateLocalInertia(mass: number, inertia: object): void };
export type AmmoLooseBody = {
  activate(force?: boolean): void;
  applyCentralForce(force: object): void;
  forceActivationState(state: number): void;
  getAngularVelocity(): AmmoVector3;
  getLinearVelocity(): AmmoVector3;
  getMotionState(): { setWorldTransform(transform: AmmoTransform): void };
  getWorldTransform(): AmmoTransform;
  isActive(): boolean;
  setAngularVelocity(velocity: object): void;
  setCcdMotionThreshold(distance: number): void;
  setCcdSweptSphereRadius(radius: number): void;
  setFlags(flags: number): void;
  setFriction(friction: number): void;
  setGravity(gravity: object): void;
  setInterpolationAngularVelocity(velocity: object): void;
  setInterpolationLinearVelocity(velocity: object): void;
  setInterpolationWorldTransform(transform: AmmoTransform): void;
  setLinearVelocity(velocity: object): void;
  setActivationState(state: number): void;
  setCenterOfMassTransform(transform: AmmoTransform): void;
  setRestitution(restitution: number): void;
  setRollingFriction(friction: number): void;
  setSleepingThresholds(linear: number, angular: number): void;
  setWorldTransform(transform: AmmoTransform): void;
};
export type AmmoLooseApi = {
  btBoxShape: new (halfExtents: object) => AmmoShape;
  btCompoundShape: new () => AmmoShape & {
    addChildShape(transform: AmmoTransform, shape: AmmoShape): void;
  };
  btCylinderShape: new (halfExtents: object) => AmmoShape;
  btCylinderShapeX: new (halfExtents: object) => AmmoShape;
  btCylinderShapeZ: new (halfExtents: object) => AmmoShape;
  btDefaultMotionState: new (transform: AmmoTransform) => object;
  btQuaternion: new (x: number, y: number, z: number, w: number) => object;
  btRigidBody: new (info: object) => AmmoLooseBody;
  btRigidBodyConstructionInfo: new (
    mass: number,
    motionState: object,
    shape: AmmoShape,
    inertia: object,
  ) => object;
  btSphereShape: new (radius: number) => AmmoShape;
  btTransform: new () => AmmoTransform;
  btVector3: new (x: number, y: number, z: number) => AmmoVector3 & {
    setValue(x: number, y: number, z: number): void;
  };
  destroy(object: object): void;
};
export type AmmoLooseWorld = {
  addRigidBody(body: AmmoLooseBody, group: number, mask: number): void;
  removeRigidBody(body: AmmoLooseBody): void;
};

/** The course's apparent forces per unit mass (rotating-habitat.ts). */
export type CourseLooseField = {
  coriolis(velocity: Vec3): Vec3;
  gravity(position: Vec3): Vec3;
};

// Bullet's ISLAND_SLEEPING activation state and BT_DISABLE_WORLD_GRAVITY flag.
const ISLAND_SLEEPING = 2;
const DISABLE_WORLD_GRAVITY = 1;
// Below these for two seconds, a body sleeps: about a centimeter a second
// for a thing a few centimeters across would still be creeping, so these
// are a slow crawl and a slow turn.
const SLEEP_LINEAR = 0.05;
const SLEEP_ANGULAR = 0.2;
/** A thing this far under the course's lowest ground has left the world. */
export const COURSE_LOOSE_FALL_LIMIT = 5;
/**
 * The heaviest thing a kart's tire shoves, kg: a full pint jug or three
 * dinner plates, two-thirds of a kart. From a 2.5 kg clay pot up, a thing
 * meets only the kart's body.
 */
export const LOOSE_LIGHT_MASS = 1.2;
/**
 * A hit on a thing is heard from this closing speed, m/s: a 3 mm drop. One
 * at rest, sliding, or rolling closes on what it touches far slower.
 */
const LOOSE_HIT_SPEED = 0.25;
/**
 * A change of velocity in one step this large, m/s, which no other hit
 * explains, is this page's kart: its tires' contacts carry no name. Gravity
 * gives a sixth of it, and a light thing shoved at walking pace takes twice it.
 */
const LOOSE_JOLT_SPEED = 0.5;

/** What a thing met, for its sound: the entity its contact names, and how a rival's box moves. */
type CourseLooseMet = { name: string; velocity?: Vec3 };
/** One contact point of a substep, as PlayCanvas reports it: its normal points from b toward a. */
type CourseLooseContact = {
  a: CourseLooseMet;
  b: CourseLooseMet;
  impulse: number;
  normal: Vec3;
  pointA: Vec3;
};
/**
 * One thing's hardest hit in a step, by index, at its closing speed (m/s):
 * on a fixed solid, the ground, or a rival's box; on another thing at least
 * as heavy ("loose"); or by this page's kart, told by its jolt ("kart").
 */
type CourseLooseHit = (
  index: number,
  speed: number,
  met: CourseLooseMet | "loose" | "kart",
) => void;

/**
 * Loose things as Ammo bodies in a dynamics world. Each takes the course's
 * gravity where it is, not the kart's, with world gravity off, since world
 * gravity follows the kart (dynamic-kart-controller.ts). A small round
 * one sweeps a sphere through each step, so a flat-out hit cannot carry it
 * through a table top, a floor, or a wall.
 */
export class CourseLooseWorld {
  private readonly bodies: Array<{
    allocations: object[];
    body: AmmoLooseBody;
    /** Its collision group and mask: a light one meets the kart's tires too. */
    group: number;
    mask: number;
    light: boolean;
    role: CourseLooseRole;
    source: CourseLooseBody;
    /** Awake as the last step began: `before` holds its motion. */
    stirred: boolean;
    /** Out of the world, under the fall limit, until put back. */
    stopped: boolean;
  }>;
  private readonly index: Map<string, number>;
  private readonly vector: InstanceType<AmmoLooseApi["btVector3"]>;
  // Kept for placing: a room places each rival's thing every step.
  private readonly transform: AmmoTransform;
  private readonly turn: { setValue(x: number, y: number, z: number, w: number): void };
  // Gravity is due for every body, not only the awake ones.
  private stale = true;
  /** This page's kart and tires pass through every thing (a room's finisher). */
  private kartPasses = false;
  /** Each thing's center, velocity, and spin as the step began, xyz each; still if asleep. */
  private readonly before: Float64Array;
  /** Something was awake as the step began, so things may hit things. */
  private stirring = false;
  /** Each thing's hardest hit this step: its speed, what it met, and that one's rank. */
  private readonly hitSpeeds: Float64Array;
  private readonly hitMet: Array<CourseLooseMet | "loose" | null>;
  private readonly hitRanks: Float64Array;

  constructor(
    private readonly ammo: AmmoLooseApi,
    private readonly world: AmmoLooseWorld,
    bodies: readonly CourseLooseBody[],
    private readonly field: () => CourseLooseField,
    /** Under this height, a thing has left the world. */
    private readonly fallLimit: number,
    /** How long the physics substep now running is, s: a step may be cut into several. */
    private readonly substep: () => number,
    /** Of ground pieces that overlap, by name, the highest is what shows, and sounds. */
    private readonly rank: (name: string) => number = () => 0,
  ) {
    this.vector = new ammo.btVector3(0, 0, 0);
    this.transform = new ammo.btTransform();
    this.transform.setIdentity();
    this.turn = new ammo.btQuaternion(0, 0, 0, 1) as typeof this.turn;
    this.bodies = bodies.map((source) => this.build(source));
    this.index = new Map(bodies.map(({ id }, at) => [id, at]));
    this.before = new Float64Array(9 * bodies.length);
    this.hitSpeeds = new Float64Array(bodies.length);
    this.hitMet = bodies.map(() => null);
    this.hitRanks = new Float64Array(bodies.length);
    this.reset();
  }

  /** Each thing's document id, in document order. */
  ids() {
    return this.bodies.map(({ source }) => source.id);
  }

  /** The Ammo body of a thing, for naming its contacts. */
  body(id: string) {
    const at = this.index.get(id);
    return at === undefined ? null : this.bodies[at]!.body;
  }

  /** Where a thing's object was authored. */
  authored(id: string): CourseLoosePose | null {
    const at = this.index.get(id);
    if (at === undefined) return null;
    const { source } = this.bodies[at]!;
    return compose(source.pose, source.members[0]!);
  }

  /** A thing's velocity (m/s) and spin (rad/s). */
  getMotion(id: string): { velocity: Vec3; spin: Vec3 } | null {
    const at = this.index.get(id);
    if (at === undefined) return null;
    const { body } = this.bodies[at]!;
    const v = body.getLinearVelocity();
    const w = body.getAngularVelocity();
    return {
      velocity: { x: v.x(), y: v.y(), z: v.z() },
      spin: { x: w.x(), y: w.y(), z: w.z() },
    };
  }

  /** Whether a thing, by index, is awake, asleep, or out of the world. */
  state(index: number): "awake" | "asleep" | "stopped" {
    const { body, stopped } = this.bodies[index]!;
    return stopped ? "stopped" : body.isActive() ? "awake" : "asleep";
  }

  role(index: number) {
    return this.bodies[index]!.role;
  }

  /**
   * Whether a thing, by index, moves faster than a thing may and still
   * fall asleep. One that Bullet only woke, by a kart passing close, does
   * not: it stirs under its own weight, slower than this.
   */
  moving(index: number) {
    const { body } = this.bodies[index]!;
    const v = body.getLinearVelocity();
    if (Math.hypot(v.x(), v.y(), v.z()) > SLEEP_LINEAR) return true;
    const w = body.getAngularVelocity();
    return Math.hypot(w.x(), w.y(), w.z()) > SLEEP_ANGULAR;
  }

  /**
   * Makes a thing this page's, a rival's, or no one's: only what it meets
   * changes, and whether it takes the course's gravity. It stays asleep if
   * it was, and so do its neighbors.
   */
  setRole(id: string, role: CourseLooseRole) {
    const at = this.index.get(id);
    if (at === undefined) return;
    const entry = this.bodies[at]!;
    if (entry.role === role) return;
    const wasTheirs = entry.role === "theirs";
    entry.role = role;
    this.filter(entry);
    if (role === "theirs") {
      this.vector.setValue(0, 0, 0);
      entry.body.setGravity(this.vector);
    } else if (wasTheirs) {
      this.stale = true;
    }
  }

  /** A room's finisher's kart and tires pass through every thing. */
  setKartPasses(passes: boolean) {
    if (this.kartPasses === passes) return;
    this.kartPasses = passes;
    this.bodies.forEach((entry) => this.filter(entry));
  }

  /** Where a thing's object stands now, as its document places it. */
  getPose(id: string): CourseLoosePose | null {
    const at = this.index.get(id);
    if (at === undefined) return null;
    const { body, source } = this.bodies[at]!;
    return compose(this.readPose(body), source.members[0]!);
  }

  /**
   * Puts a thing's object at a pose, moving at `velocity` (m/s) and turning
   * at `spin` (rad/s), or asleep there without a velocity.
   */
  setPose(id: string, pose: CourseLoosePose, velocity?: Vec3, spin?: Vec3) {
    const at = this.index.get(id);
    if (at === undefined) return;
    const entry = this.bodies[at]!;
    const { source } = entry;
    const member = source.members[0]!;
    // The body's pose is the object's, less the object's place on the body.
    const inverse = conjugate(member.rotation);
    const rotation = multiply(pose.rotation, inverse);
    const position = subtract(pose.position, rotate(rotation, member.position));
    this.place(entry, { position, rotation }, velocity ?? null, spin);
  }

  /** Every thing where it was authored, at rest and asleep: a race's start. */
  reset() {
    this.bodies.forEach((entry) => this.place(entry, entry.source.pose, null));
  }

  /**
   * Before each fixed step: the course's gravity and Coriolis push on each
   * awake thing, where it is and as it moves.
   */
  beforeStep() {
    const field = this.field();
    const all = this.stale;
    this.stale = false;
    this.stirring = false;
    const { before } = this;
    for (let at = 0; at < this.bodies.length; at += 1) {
      const entry = this.bodies[at]!;
      const { body, role, source, stopped } = entry;
      const awake = !stopped && body.isActive();
      const b = 9 * at;
      if (awake) {
        this.stirring = entry.stirred = true;
        const v = body.getLinearVelocity();
        before[b + 3] = v.x();
        before[b + 4] = v.y();
        before[b + 5] = v.z();
        const w = body.getAngularVelocity();
        before[b + 6] = w.x();
        before[b + 7] = w.y();
        before[b + 8] = w.z();
      } else {
        if (entry.stirred) before.fill(0, b + 3, b + 9);
        entry.stirred = false;
        if (stopped || !all) continue;
      }
      const origin = body.getWorldTransform().getOrigin();
      before[b] = origin.x();
      before[b + 1] = origin.y();
      before[b + 2] = origin.z();
      // A rival's thing is placed each step, and falls on its owner's page.
      if (role === "theirs") continue;
      const g = field.gravity({ x: before[b]!, y: before[b + 1]!, z: before[b + 2]! });
      this.vector.setValue(g.x, g.y, g.z);
      body.setGravity(this.vector);
      if (!awake) continue;
      const c = field.coriolis({ x: before[b + 3]!, y: before[b + 4]!, z: before[b + 5]! });
      const { mass } = source.type;
      this.vector.setValue(c.x * mass, c.y * mass, c.z * mass);
      body.applyCentralForce(this.vector);
    }
  }

  /**
   * After each fixed step: a thing that has fallen out of the world stops
   * where it is, taken out of the world. Calls `moved` with each thing that
   * may have moved, and its body's pose, and `hit` with each one's hardest
   * hit.
   */
  afterStep(moved?: (index: number, pose: CourseLoosePose) => void, hit?: CourseLooseHit) {
    this.bodies.forEach((entry, at) => {
      const met = this.hitMet[at];
      const speed = this.hitSpeeds[at]!;
      if (speed > 0) {
        this.hitMet[at] = null;
        this.hitSpeeds[at] = 0;
      }
      if (entry.stopped || !entry.body.isActive()) return;
      const pose = this.readPose(entry.body);
      const jolt = speed > 0 || !hit ? 0 : this.jolt(at);
      if (pose.position.y < this.fallLimit) {
        this.stop(entry);
      }
      moved?.(at, pose);
      if (met) hit?.(at, speed, met);
      else if (jolt > LOOSE_JOLT_SPEED) hit?.(at, jolt, "kart");
    });
  }

  /**
   * How fast a point of a thing, by index, moved along `normal` (m/s) as
   * the step began, before the step's hits changed it. The point is one a
   * substep just met, so its arm is from the thing's center as that substep
   * began: from where the step began, a rolling thing's spin over the way
   * it has since gone would read as closing. (The race reads the kart's
   * own contacts once a step, so for those the arm is exact only for the
   * last substep: a thing already spinning can sound a little hard.) Index
   * -1 is what is no thing: a rival's box moves as it was placed, and all
   * else counts as fixed (this page's kart too, whose hits the race hears
   * from its own contacts and from a jolt nothing else explains).
   */
  speedAlong(index: number, point: Vec3, normal: Vec3, met?: CourseLooseMet) {
    if (index < 0) {
      const v = met?.velocity;
      return v ? v.x * normal.x + v.y * normal.y + v.z * normal.z : 0;
    }
    const { before } = this;
    const b = 9 * index;
    const { body } = this.bodies[index]!;
    const center = body.getWorldTransform().getOrigin();
    const moving = body.getLinearVelocity();
    const substep = this.substep();
    const x = point.x - center.x() + moving.x() * substep;
    const y = point.y - center.y() + moving.y() * substep;
    const z = point.z - center.z() + moving.z() * substep;
    const wx = before[b + 6]!;
    const wy = before[b + 7]!;
    const wz = before[b + 8]!;
    return (
      (before[b + 3]! + wy * z - wz * y) * normal.x +
      (before[b + 4]! + wz * x - wx * z) * normal.y +
      (before[b + 5]! + wx * y - wy * x) * normal.z
    );
  }

  /**
   * Hears one contact point: a thing closing on what it touched as the step
   * began is a hit. One with no push is only near, and with every thing
   * asleep as the step began, only the kart can have hit one (afterStep).
   */
  readonly contact = ({ a, b, impulse, normal, pointA }: CourseLooseContact) => {
    if (!this.stirring || !(impulse > 0)) return;
    const first = this.index.get(a.name) ?? -1;
    const second = this.index.get(b.name) ?? -1;
    if (first < 0 && second < 0) return;
    const speed =
      this.speedAlong(second, pointA, normal, b) - this.speedAlong(first, pointA, normal, a);
    if (speed < LOOSE_HIT_SPEED) return;
    if (first < 0 || second < 0) {
      const met = first < 0 ? a : b;
      this.hear(Math.max(first, second), speed, met, this.rank(met.name));
      return;
    }
    // Between two things, it is the lighter one's, and explains the jolt
    // of the heavier.
    const { bodies, hitSpeeds } = this;
    const heavier = bodies[first]!.source.type.mass > bodies[second]!.source.type.mass;
    const other = heavier ? first : second;
    hitSpeeds[other] = Math.max(hitSpeeds[other]!, Number.MIN_VALUE);
    this.hear(heavier ? second : first, speed, "loose", 0);
  };

  /** Keeps a thing's hardest hit; of hits about as hard, the one on what ranks highest. */
  private hear(at: number, speed: number, met: CourseLooseMet | "loose", rank: number) {
    const hardest = this.hitSpeeds[at]!;
    if (speed <= 0.8 * hardest || (speed <= 1.25 * hardest && rank <= this.hitRanks[at]!)) return;
    this.hitSpeeds[at] = speed;
    this.hitMet[at] = met;
    this.hitRanks[at] = rank;
  }

  /** How much the step just run changed a thing's velocity, m/s. */
  private jolt(at: number) {
    const v = this.bodies[at]!.body.getLinearVelocity();
    const b = 9 * at;
    return Math.hypot(
      v.x() - this.before[b + 3]!,
      v.y() - this.before[b + 4]!,
      v.z() - this.before[b + 5]!,
    );
  }

  /** A thing's body's pose, by index, for drawing it. */
  bodyPose(index: number) {
    return this.readPose(this.bodies[index]!.body);
  }

  /** How many things are awake and how many have left the world, for tests. */
  describe() {
    return {
      awake: this.bodies.filter(({ body, stopped }) => !stopped && body.isActive()).length,
      count: this.bodies.length,
      stopped: this.bodies.filter(({ stopped }) => stopped).map(({ source }) => source.id),
    };
  }

  destroy() {
    for (const { allocations, body, stopped } of this.bodies) {
      if (!stopped) this.world.removeRigidBody(body);
      this.ammo.destroy(body);
      allocations.forEach((allocation) => this.ammo.destroy(allocation));
    }
    [this.vector, this.transform, this.turn].forEach((allocation) =>
      this.ammo.destroy(allocation),
    );
  }

  private build(source: CourseLooseBody) {
    const { ammo } = this;
    const allocations: object[] = [];
    const vector = (v: Vec3) => new ammo.btVector3(v.x, v.y, v.z);
    const transform = ({ position, rotation }: CourseLoosePose) =>
      ammoTransform(ammo, position, rotation);
    const primitive = (shape: LooseShape): AmmoShape => {
      let result: AmmoShape;
      if (shape.kind === "sphere") {
        result = new ammo.btSphereShape(shape.radius);
      } else {
        const half =
          shape.kind === "box"
            ? vector(shape.halfExtents)
            : vector(
                shape.axis === 0
                  ? { x: shape.height / 2, y: shape.radius, z: shape.radius }
                  : shape.axis === 1
                    ? { x: shape.radius, y: shape.height / 2, z: shape.radius }
                    : { x: shape.radius, y: shape.radius, z: shape.height / 2 },
              );
        result =
          shape.kind === "box"
            ? new ammo.btBoxShape(half)
            : shape.axis === 0
              ? new ammo.btCylinderShapeX(half)
              : shape.axis === 1
                ? new ammo.btCylinderShape(half)
                : new ammo.btCylinderShapeZ(half);
        ammo.destroy(half);
      }
      allocations.push(result);
      return result;
    };
    // One collider at the body's center is the body's own shape; any other
    // is a compound of its colliders. Only a lone convex shape sweeps.
    const [first] = source.shapes;
    const single =
      source.shapes.length === 1 &&
      Math.hypot(first!.position.x, first!.position.y, first!.position.z) < 1e-9 &&
      Math.abs(first!.rotation.w) > 1 - 1e-12;
    let shape: AmmoShape;
    if (single) {
      shape = primitive(first!.shape);
    } else {
      const compound = new ammo.btCompoundShape();
      allocations.push(compound);
      source.shapes.forEach((child) => {
        const at = transform(child);
        compound.addChildShape(at, primitive(child.shape));
        ammo.destroy(at);
      });
      shape = compound;
    }
    const { mass } = source.type;
    const inertia = new ammo.btVector3(0, 0, 0);
    shape.calculateLocalInertia(mass, inertia);
    const start = transform(source.pose);
    const motionState = new ammo.btDefaultMotionState(start);
    allocations.push(motionState);
    const info = new ammo.btRigidBodyConstructionInfo(mass, motionState, shape, inertia);
    const body = new ammo.btRigidBody(info);
    [inertia, start, info].forEach((allocation) => ammo.destroy(allocation));
    body.setFriction(source.type.friction);
    body.setRestitution(source.type.restitution);
    body.setRollingFriction(source.type.rollingFriction);
    body.setSleepingThresholds(SLEEP_LINEAR, SLEEP_ANGULAR);
    if (single) {
      const radius = inscribedRadius(first!.shape);
      body.setCcdSweptSphereRadius(radius);
      body.setCcdMotionThreshold(0.75 * radius);
    }
    // Its gravity is its own, where it is (beforeStep).
    body.setFlags(DISABLE_WORLD_GRAVITY);
    const light = mass <= LOOSE_LIGHT_MASS;
    const group = light
      ? PHYSICS_GROUP.looseObject | PHYSICS_GROUP.looseLight
      : PHYSICS_GROUP.looseObject;
    const mask = light ? PHYSICS_MASK.looseLight : PHYSICS_MASK.looseObject;
    this.world.addRigidBody(body, group, mask);
    return { allocations, body, group, mask, light, role: "rest" as CourseLooseRole, source, stirred: false, stopped: false };
  }

  /** What a thing meets, by its role. At rest, it is what it meets in a solo race. */
  private maskOf({ light, role }: (typeof this.bodies)[number]) {
    const { kart, kartWheel, rivalKart } = PHYSICS_GROUP;
    let mask =
      role === "theirs"
        ? kart | (light ? kartWheel : 0)
        : (light ? PHYSICS_MASK.looseLight : PHYSICS_MASK.looseObject) |
          (role === "mine" ? rivalKart : 0);
    if (this.kartPasses) mask &= ~(kart | kartWheel);
    return mask;
  }

  /** Puts a thing's new mask in force: Bullet reads it only as a body joins the world. */
  private filter(entry: (typeof this.bodies)[number]) {
    const mask = this.maskOf(entry);
    if (mask === entry.mask) return;
    entry.mask = mask;
    if (entry.stopped) return;
    this.world.removeRigidBody(entry.body);
    this.world.addRigidBody(entry.body, entry.group, mask);
  }

  private place(
    entry: (typeof this.bodies)[number],
    pose: CourseLoosePose,
    velocity: Vec3 | null,
    spin?: Vec3,
  ) {
    const { body } = entry;
    if (entry.stopped) {
      this.world.addRigidBody(body, entry.group, entry.mask);
      entry.stopped = false;
    }
    // Through its center of mass, so Bullet turns its inertia with it.
    const { position, rotation } = pose;
    this.vector.setValue(position.x, position.y, position.z);
    this.turn.setValue(rotation.x, rotation.y, rotation.z, rotation.w);
    this.transform.setOrigin(this.vector);
    this.transform.setRotation(this.turn);
    body.setCenterOfMassTransform(this.transform);
    body.getMotionState().setWorldTransform(this.transform);
    const v = velocity ?? { x: 0, y: 0, z: 0 };
    this.vector.setValue(v.x, v.y, v.z);
    body.setLinearVelocity(this.vector);
    body.setInterpolationLinearVelocity(this.vector);
    const w = (velocity && spin) ?? { x: 0, y: 0, z: 0 };
    this.vector.setValue(w.x, w.y, w.z);
    body.setAngularVelocity(this.vector);
    body.setInterpolationAngularVelocity(this.vector);
    // Asleep, nothing settles where it was put; a touch wakes it.
    body.forceActivationState(ISLAND_SLEEPING);
    if (velocity) body.activate(true);
    // A rival's thing takes no gravity here.
    if (entry.role !== "theirs") this.stale = true;
  }

  private stop(entry: (typeof this.bodies)[number]) {
    const { body } = entry;
    this.vector.setValue(0, 0, 0);
    body.setLinearVelocity(this.vector);
    body.setAngularVelocity(this.vector);
    this.world.removeRigidBody(body);
    entry.stopped = true;
  }

  private readPose(body: AmmoLooseBody): CourseLoosePose {
    const pose = body.getWorldTransform();
    const origin = pose.getOrigin();
    const turn = pose.getRotation();
    return {
      position: { x: origin.x(), y: origin.y(), z: origin.z() },
      rotation: { w: turn.w(), x: turn.x(), y: turn.y(), z: turn.z() },
    };
  }
}

// Bullet's DISABLE_DEACTIVATION state.
const DISABLE_DEACTIVATION = 4;
/**
 * A rival's box is this heavy, kg, so no thing pushes it: a cup bounces off
 * it as off a kart many times its weight, which a 1.8 kg kart nearly is.
 */
const RIVAL_BOX_MASS = 1_000;

/** What a thing's contact with a rival's box names. */
export const COURSE_LOOSE_RIVAL = "course-loose-rival";

/**
 * In a room, another kart's contact box where it is drawn on this page:
 * only this page's own moving things meet it, so they bounce off a rival
 * as off its kart. It moves at the rival's velocity between placings, and
 * nothing turns it or pushes it noticeably.
 */
export class CourseLooseRivalBox {
  private readonly allocations: object[] = [];
  private readonly body: AmmoLooseBody;
  private readonly transform: AmmoTransform;
  private readonly origin: InstanceType<AmmoLooseApi["btVector3"]>;
  private readonly turn: { setValue(x: number, y: number, z: number, w: number): void };
  private readonly vector: InstanceType<AmmoLooseApi["btVector3"]>;
  /** What names its contacts (addCourseLooseObjects), and how it moves. */
  private readonly entity = { name: COURSE_LOOSE_RIVAL, velocity: { x: 0, y: 0, z: 0 } };
  private inWorld = false;

  constructor(
    private readonly ammo: AmmoLooseApi,
    private readonly world: AmmoLooseWorld,
    halfExtents: Vec3,
    material: { friction: number; restitution: number },
  ) {
    const half = new ammo.btVector3(halfExtents.x, halfExtents.y, halfExtents.z);
    const shape = new ammo.btBoxShape(half);
    ammo.destroy(half);
    // No rotational inertia: nothing turns it.
    const zero = new ammo.btVector3(0, 0, 0);
    // No motion state: place() moves it.
    const info = new ammo.btRigidBodyConstructionInfo(
      RIVAL_BOX_MASS,
      null as unknown as object,
      shape,
      zero,
    );
    this.body = new ammo.btRigidBody(info);
    (this.body as AmmoLooseBody & { entity?: object }).entity = this.entity;
    ammo.destroy(info);
    ammo.destroy(zero);
    this.allocations.push(shape);
    this.body.setActivationState(DISABLE_DEACTIVATION);
    this.body.setFriction(material.friction);
    this.body.setRestitution(material.restitution);
    this.body.setFlags(DISABLE_WORLD_GRAVITY);
    this.transform = new ammo.btTransform();
    this.transform.setIdentity();
    this.origin = new ammo.btVector3(0, 0, 0);
    this.turn = new ammo.btQuaternion(0, 0, 0, 1) as typeof this.turn;
    this.vector = new ammo.btVector3(0, 0, 0);
  }

  /** Puts the box's center at `position`, turned as the kart, moving at `velocity`. */
  place(position: Vec3, rotation: Quaternion, velocity: Vec3) {
    if (!this.inWorld) {
      this.world.addRigidBody(this.body, PHYSICS_GROUP.rivalKart, PHYSICS_MASK.rivalKart);
      this.inWorld = true;
    }
    this.origin.setValue(position.x, position.y, position.z);
    this.turn.setValue(rotation.x, rotation.y, rotation.z, rotation.w);
    this.transform.setOrigin(this.origin);
    this.transform.setRotation(this.turn);
    this.body.setWorldTransform(this.transform);
    this.body.setInterpolationWorldTransform(this.transform);
    // Nothing pulls it: it keeps the rival's velocity through the step.
    this.vector.setValue(0, 0, 0);
    this.body.setGravity(this.vector);
    this.body.setAngularVelocity(this.vector);
    this.body.setInterpolationAngularVelocity(this.vector);
    this.vector.setValue(velocity.x, velocity.y, velocity.z);
    this.body.setLinearVelocity(this.vector);
    this.body.setInterpolationLinearVelocity(this.vector);
    this.entity.velocity.x = velocity.x;
    this.entity.velocity.y = velocity.y;
    this.entity.velocity.z = velocity.z;
  }

  /** Out of the world, while its rival isn't drawn or is see-through. */
  remove() {
    if (!this.inWorld) return;
    this.world.removeRigidBody(this.body);
    this.inWorld = false;
  }

  destroy() {
    this.remove();
    this.ammo.destroy(this.body);
    [...this.allocations, this.transform, this.origin, this.turn, this.vector].forEach(
      (allocation) => this.ammo.destroy(allocation),
    );
  }
}

/**
 * The lowest center of a course's drivable ground, m: at or under its
 * lowest top, which is enough for a fall limit meters below it.
 */
function getCourseLowestGround(document: CourseDocument) {
  const heights = document.objects.flatMap((object) =>
    object.collision?.role === "drivable-surface" ? [object.transform.position.y] : [],
  );
  return heights.length > 0 ? Math.min(...heights) : 0;
}

/** A thing placed by a room's record eases there over this long... */
const EASE_SECONDS = 0.1;
/** ...unless it is further than this, when it jumps. */
const EASE_MAX_METERS = 3;

export type CourseLooseObjects = {
  /** Each thing's document id. */
  ids(): string[];
  getPose(id: string): CourseLoosePose | null;
  /** Where a thing's object was authored. */
  authored(id: string): CourseLoosePose | null;
  getMotion(id: string): { velocity: Vec3; spin: Vec3 } | null;
  /**
   * Puts a thing at a pose (see CourseLooseWorld.setPose); `ease` draws it
   * sliding there from where it was drawn, over a tenth of a second.
   */
  setPose(id: string, pose: CourseLoosePose, velocity?: Vec3, spin?: Vec3, ease?: boolean): void;
  setRole(id: string, role: CourseLooseRole): void;
  setKartPasses(passes: boolean): void;
  /** By index, in `ids()` order. */
  state(index: number): ReturnType<CourseLooseWorld["state"]>;
  role(index: number): CourseLooseRole;
  moving(index: number): boolean;
  /** A rival's box, out of the world until placed. */
  addRivalBox(halfExtents: Vec3, material: { friction: number; restitution: number }): CourseLooseRivalBox;
  /** Things and their parts: drawn apart from the static batch. */
  movingIds: ReadonlySet<string>;
  /** Each thing's drawn entity, for drawing them together. */
  roots: readonly pc.Entity[];
  /** Before each fixed step: gravity and Coriolis on each awake thing. */
  beforeStep(): void;
  /**
   * After each fixed step of `seconds`: stops things out of the world, draws
   * them where they are, and calls `moved` with the index of each awake one,
   * and `hit` with each one's hardest hit.
   */
  afterStep(seconds?: number, moved?: (index: number) => void, hit?: CourseLooseHit): void;
  /** See CourseLooseWorld.speedAlong. */
  speedAlong(index: number, point: Vec3, normal: Vec3): number;
  /** Every thing where it was authored, asleep: a race's start. */
  reset(): void;
  describe(): ReturnType<CourseLooseWorld["describe"]>;
  destroy(): void;
};

/**
 * Lets each loose thing of a built course go: the builder's static object
 * and its attached parts become one dynamic body named for the thing, of its
 * type's mass, drawn by an entity that follows it. Null without any.
 */
export function addCourseLooseObjects(
  app: pc.AppBase,
  document: CourseDocument,
  entities: ReadonlyMap<string, pc.Entity>,
  field: () => CourseLooseField,
): CourseLooseObjects | null {
  const bodies = getCourseLooseBodies(document);
  if (bodies.length === 0) return null;
  const ammo = (globalThis as typeof globalThis & { Ammo?: AmmoLooseApi }).Ammo;
  const world = app.systems.rigidbody?.dynamicsWorld as AmmoLooseWorld | undefined;
  if (!ammo || !world) throw new Error("Ammo is unavailable for loose objects");

  const movingIds = new Set<string>();
  const roots = bodies.map((source) => {
    const root = new pc.Entity(source.id);
    const { position, rotation } = source.pose;
    root.setPosition(position.x, position.y, position.z);
    root.setRotation(rotation.x, rotation.y, rotation.z, rotation.w);
    app.root.addChild(root);
    source.members.forEach(({ id }) => {
      const entity = entities.get(id);
      if (!entity) return;
      // A part that never collides has no static body to strip.
      if (entity.rigidbody) entity.removeComponent("rigidbody");
      if (entity.collision) entity.removeComponent("collision");
      entity.tags.remove("obstacle");
      if (id === source.id) entity.name = `${id}-visual`;
      carry(root, entity);
      movingIds.add(id);
    });
    return root;
  });
  // Of overlapping ground pieces, the later authored shows.
  const authoredOrder = new Map(document.objects.map(({ id }, at) => [id, at]));
  const loose = new CourseLooseWorld(
    ammo,
    world,
    bodies,
    field,
    getCourseLowestGround(document) - COURSE_LOOSE_FALL_LIMIT,
    () => app.systems.rigidbody!.fixedTimeStep,
    (name) => authoredOrder.get(getContactObjectId(name)) ?? -1,
  );
  // PlayCanvas names a contact by its body's entity, as it does its own.
  bodies.forEach(({ id }, at) => {
    (loose.body(id) as AmmoLooseBody & { entity?: pc.Entity }).entity = roots[at];
  });
  // PlayCanvas reports every contact point of every substep, for the kart's
  // collision observer; the things' own are heard from the same reports.
  const onContact = loose.contact as (contact: pc.SingleContactResult) => void;
  app.systems.rigidbody!.on("contact", onContact);
  // Things easing to where a room's record put them: how far off each is
  // drawn, fading out.
  const eases = new Map<number, { offset: Vec3; turn: Quaternion; left: number }>();
  const draw = (at: number, { position, rotation }: CourseLoosePose) => {
    const root = roots[at]!;
    const ease = eases.get(at);
    if (ease) {
      const share = ease.left / EASE_SECONDS;
      const turn = nlerpFromIdentity(ease.turn, share);
      const drawn = multiply(turn, rotation);
      root.setPosition(
        position.x + ease.offset.x * share,
        position.y + ease.offset.y * share,
        position.z + ease.offset.z * share,
      );
      root.setRotation(drawn.x, drawn.y, drawn.z, drawn.w);
      return;
    }
    root.setPosition(position.x, position.y, position.z);
    root.setRotation(rotation.x, rotation.y, rotation.z, rotation.w);
  };
  const order = new Map(bodies.map(({ id }, at) => [id, at]));
  const drawAll = () => roots.forEach((_, at) => draw(at, loose.bodyPose(at)));
  let moved: ((index: number) => void) | undefined;
  const drawMoved = (at: number, pose: CourseLoosePose) => {
    draw(at, pose);
    moved?.(at);
  };

  return {
    ids: () => loose.ids(),
    getPose: (id) => loose.getPose(id),
    authored: (id) => loose.authored(id),
    getMotion: (id) => loose.getMotion(id),
    setPose(id, pose, velocity, spin, ease) {
      const at = order.get(id);
      const root = at === undefined ? null : roots[at]!;
      const from = ease && root ? { position: root.getPosition().clone(), rotation: root.getRotation().clone() } : null;
      loose.setPose(id, pose, velocity, spin);
      if (at === undefined) return;
      if (from) {
        const to = loose.bodyPose(at);
        const offset = subtract(from.position, to.position);
        if (Math.hypot(offset.x, offset.y, offset.z) <= EASE_MAX_METERS) {
          eases.set(at, {
            offset,
            turn: multiply(
              { w: from.rotation.w, x: from.rotation.x, y: from.rotation.y, z: from.rotation.z },
              conjugate(to.rotation),
            ),
            left: EASE_SECONDS,
          });
        } else {
          eases.delete(at);
        }
      }
      draw(at, loose.bodyPose(at));
    },
    setRole: (id, role) => loose.setRole(id, role),
    setKartPasses: (passes) => loose.setKartPasses(passes),
    state: (index) => loose.state(index),
    role: (index) => loose.role(index),
    moving: (index) => loose.moving(index),
    addRivalBox: (halfExtents, material) => new CourseLooseRivalBox(ammo, world, halfExtents, material),
    movingIds,
    roots,
    beforeStep: () => loose.beforeStep(),
    speedAlong: (index, point, normal) => loose.speedAlong(index, point, normal),
    afterStep(seconds = 0, onMoved, onHit) {
      moved = onMoved;
      loose.afterStep(drawMoved, onHit);
      moved = undefined;
      if (eases.size === 0) return;
      for (const [at, ease] of eases) {
        ease.left -= seconds;
        if (ease.left <= 0) eases.delete(at);
        draw(at, loose.bodyPose(at));
      }
    },
    reset() {
      loose.reset();
      eases.clear();
      drawAll();
    },
    describe: () => loose.describe(),
    destroy() {
      app.systems.rigidbody?.off("contact", onContact);
      loose.destroy();
      roots.splice(0).forEach((root) => root.destroy());
    },
  };
}

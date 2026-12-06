import * as pc from "playcanvas";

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
    source: CourseLooseBody;
    /** Out of the world, under the fall limit, until put back. */
    stopped: boolean;
  }>;
  private readonly index: Map<string, number>;
  private readonly vector: InstanceType<AmmoLooseApi["btVector3"]>;
  // Gravity is due for every body, not only the awake ones.
  private stale = true;

  constructor(
    private readonly ammo: AmmoLooseApi,
    private readonly world: AmmoLooseWorld,
    bodies: readonly CourseLooseBody[],
    private readonly field: () => CourseLooseField,
    /** Under this height, a thing has left the world. */
    private readonly fallLimit: number,
  ) {
    this.vector = new ammo.btVector3(0, 0, 0);
    this.bodies = bodies.map((source) => this.build(source));
    this.index = new Map(bodies.map(({ id }, at) => [id, at]));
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

  /** Where a thing's object stands now, as its document places it. */
  getPose(id: string): CourseLoosePose | null {
    const at = this.index.get(id);
    if (at === undefined) return null;
    const { body, source } = this.bodies[at]!;
    return compose(this.readPose(body), source.members[0]!);
  }

  /**
   * Puts a thing's object at a pose, moving at `velocity` (m/s) or asleep
   * there without one.
   */
  setPose(id: string, pose: CourseLoosePose, velocity?: Vec3) {
    const at = this.index.get(id);
    if (at === undefined) return;
    const entry = this.bodies[at]!;
    const { source } = entry;
    const member = source.members[0]!;
    // The body's pose is the object's, less the object's place on the body.
    const inverse = conjugate(member.rotation);
    const rotation = multiply(pose.rotation, inverse);
    const position = subtract(pose.position, rotate(rotation, member.position));
    this.place(entry, { position, rotation }, velocity ?? null);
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
    for (const { body, source, stopped } of this.bodies) {
      if (stopped || (!all && !body.isActive())) continue;
      const origin = body.getWorldTransform().getOrigin();
      const g = field.gravity({ x: origin.x(), y: origin.y(), z: origin.z() });
      this.vector.setValue(g.x, g.y, g.z);
      body.setGravity(this.vector);
      if (!body.isActive()) continue;
      const v = body.getLinearVelocity();
      const c = field.coriolis({ x: v.x(), y: v.y(), z: v.z() });
      const { mass } = source.type;
      this.vector.setValue(c.x * mass, c.y * mass, c.z * mass);
      body.applyCentralForce(this.vector);
    }
  }

  /**
   * After each fixed step: a thing that has fallen out of the world stops
   * where it is, taken out of the world. Calls `moved` with each thing that
   * may have moved, and its body's pose.
   */
  afterStep(moved?: (index: number, pose: CourseLoosePose) => void) {
    this.bodies.forEach((entry, at) => {
      if (entry.stopped || !entry.body.isActive()) return;
      const pose = this.readPose(entry.body);
      if (pose.position.y < this.fallLimit) {
        this.stop(entry);
      }
      moved?.(at, pose);
    });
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
    this.ammo.destroy(this.vector);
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
    return { allocations, body, group, mask, source, stopped: false };
  }

  private place(
    entry: (typeof this.bodies)[number],
    pose: CourseLoosePose,
    velocity: Vec3 | null,
  ) {
    const { ammo } = this;
    const { body } = entry;
    if (entry.stopped) {
      this.world.addRigidBody(body, entry.group, entry.mask);
      entry.stopped = false;
    }
    // Through its center of mass, so Bullet turns its inertia with it.
    const at = ammoTransform(ammo, pose.position, pose.rotation);
    body.setCenterOfMassTransform(at);
    body.getMotionState().setWorldTransform(at);
    ammo.destroy(at);
    const v = velocity ?? { x: 0, y: 0, z: 0 };
    this.vector.setValue(v.x, v.y, v.z);
    body.setLinearVelocity(this.vector);
    body.setInterpolationLinearVelocity(this.vector);
    this.vector.setValue(0, 0, 0);
    body.setAngularVelocity(this.vector);
    body.setInterpolationAngularVelocity(this.vector);
    // Asleep, nothing settles where it was put; a touch wakes it.
    body.forceActivationState(ISLAND_SLEEPING);
    if (velocity) body.activate(true);
    this.stale = true;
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

export type CourseLooseObjects = {
  /** Each thing's document id. */
  ids(): string[];
  getPose(id: string): CourseLoosePose | null;
  setPose(id: string, pose: CourseLoosePose, velocity?: Vec3): void;
  /** Things and their parts: drawn apart from the static batch. */
  movingIds: ReadonlySet<string>;
  /** Each thing's drawn entity, for drawing them together. */
  roots: readonly pc.Entity[];
  /** Before each fixed step: gravity and Coriolis on each awake thing. */
  beforeStep(): void;
  /** After each fixed step: stops things out of the world, and draws them where they are. */
  afterStep(): void;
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
  const loose = new CourseLooseWorld(
    ammo,
    world,
    bodies,
    field,
    getCourseLowestGround(document) - COURSE_LOOSE_FALL_LIMIT,
  );
  // PlayCanvas names a contact by its body's entity, as it does its own.
  bodies.forEach(({ id }, at) => {
    (loose.body(id) as AmmoLooseBody & { entity?: pc.Entity }).entity = roots[at];
  });
  const draw = (at: number, { position, rotation }: CourseLoosePose) => {
    const root = roots[at]!;
    root.setPosition(position.x, position.y, position.z);
    root.setRotation(rotation.x, rotation.y, rotation.z, rotation.w);
  };
  const order = new Map(bodies.map(({ id }, at) => [id, at]));
  const drawAll = () => roots.forEach((_, at) => draw(at, loose.bodyPose(at)));

  return {
    ids: () => loose.ids(),
    getPose: (id) => loose.getPose(id),
    setPose(id, pose, velocity) {
      loose.setPose(id, pose, velocity);
      const at = order.get(id);
      if (at !== undefined) draw(at, loose.bodyPose(at));
    },
    movingIds,
    roots,
    beforeStep: () => loose.beforeStep(),
    afterStep: () => loose.afterStep(draw),
    reset() {
      loose.reset();
      drawAll();
    },
    describe: () => loose.describe(),
    destroy: () => loose.destroy(),
  };
}

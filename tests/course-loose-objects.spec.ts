import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { selectKartPhysicsSubsteps } from "../src/game/collision/kart-collision-model";
import { COURSE_ROLLING_FRICTION } from "../src/game/course/build-rough-course";
import {
  type CourseObject,
  LONGERON_CROSSING_DOCUMENT,
  quaternionFromEulerAngles,
} from "../src/game/course/course-document";
import {
  type AmmoLooseApi,
  type AmmoLooseWorld,
  COURSE_LOOSE_FALL_LIMIT,
  CourseLooseWorld,
  getCourseLooseBodies,
  LOOSE_LIGHT_MASS,
} from "../src/game/course/course-loose-objects";
import { multiply, rotate } from "../src/game/course/course-pose";
import {
  type AmmoKartBody,
  KartWheelPushers,
  type KartWheelPusherApi,
  type KartWheelPusherWorld,
} from "../src/game/course/kart-wheel-pushers";
import { PHYSICS_GROUP, PHYSICS_MASK } from "../src/game/physics/collision-groups";
import { createHabitatField } from "../src/game/physics/rotating-habitat";

// Longeron Crossing's loose things on the vendored Ammo build, among the
// course's fixed solids and ground, under its habitat's gravity. The kart is
// the Balanced kart's mass and box, flying level with its chassis 2 cm up.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Ammo = Record<string, any>;
type Vec3 = { x: number; y: number; z: number };
const vendor = join(process.cwd(), "public/vendor/ammo");
const document = LONGERON_CROSSING_DOCUMENT;
const KART = { halfExtents: { x: 0.19, y: 0.0815, z: 0.2325 }, mass: 1.849 } as const;
const STEP = 1 / 120;
const field = createHabitatField(document.enclosure, 9.81);
let ammo: Ammo;
let world: any;
let loose: CourseLooseWorld;
type FixedSolid = CourseObject & {
  collision: Extract<NonNullable<CourseObject["collision"]>, { shape: "box" | "cylinder" }>;
};
let statics: FixedSolid[];

const objectById = (id: string) => document.objects.find((object) => object.id === id)!;
const looseIds = new Set(
  document.objects.flatMap((object) =>
    object.loose ? [object.id] : object.attachedTo ? [object.attachedTo, object.id] : [],
  ),
);

test.beforeAll(async () => {
  const factory = createRequire(__filename)(join(vendor, "ammo.wasm.js"));
  // The glue keeps its module on `this`, which a strict-mode call leaves unset.
  ammo = await factory.call(globalThis, {
    wasmBinary: readFileSync(join(vendor, "ammo.wasm.wasm")),
  });
  world = new ammo.btDiscreteDynamicsWorld(
    new ammo.btCollisionDispatcher(new ammo.btDefaultCollisionConfiguration()),
    new ammo.btDbvtBroadphase(),
    new ammo.btSequentialImpulseConstraintSolver(),
    new ammo.btDefaultCollisionConfiguration(),
  );
  world.setGravity(new ammo.btVector3(0, -9.81, 0));
  // Every fixed box and round of the course, as the builder makes them.
  statics = document.objects.filter(
    (object): object is FixedSolid =>
      !looseIds.has(object.id) &&
      (object.collision?.shape === "box" || object.collision?.shape === "cylinder"),
  );
  for (const object of statics) {
    const { collision } = object;
    expect(collision.offset.position).toEqual({ x: 0, y: 0, z: 0 });
    const shape =
      collision.shape === "box"
        ? new ammo.btBoxShape(
            new ammo.btVector3(collision.halfExtents.x, collision.halfExtents.y, collision.halfExtents.z),
          )
        : new ammo.btCylinderShape(
            new ammo.btVector3(collision.radius, collision.height / 2, collision.radius),
          );
    const ground = collision.role === "drivable-surface";
    const body = rigid(0, shape, object.transform.position, quaternionFromEulerAngles(object.transform.rotation));
    body.setFriction(collision.friction);
    body.setRollingFriction(COURSE_ROLLING_FRICTION);
    world.addRigidBody(
      body,
      ground ? PHYSICS_GROUP.drivableSurface : PHYSICS_GROUP.solidObstacle,
      ground ? PHYSICS_MASK.drivableSurface : PHYSICS_MASK.solidObstacle,
    );
  }
  loose = new CourseLooseWorld(
    ammo as unknown as AmmoLooseApi,
    world as AmmoLooseWorld,
    getCourseLooseBodies(document),
    () => field,
    -0.25 - COURSE_LOOSE_FALL_LIMIT,
  );
});

function rigid(mass: number, shape: any, at: Vec3, rotation = { w: 1, x: 0, y: 0, z: 0 }) {
  const transform = new ammo.btTransform();
  transform.setIdentity();
  transform.setOrigin(new ammo.btVector3(at.x, at.y, at.z));
  transform.setRotation(new ammo.btQuaternion(rotation.x, rotation.y, rotation.z, rotation.w));
  const inertia = new ammo.btVector3(0, 0, 0);
  if (mass > 0) shape.calculateLocalInertia(mass, inertia);
  return new ammo.btRigidBody(
    new ammo.btRigidBodyConstructionInfo(mass, new ammo.btDefaultMotionState(transform), shape, inertia),
  );
}

/** Whether a point lies inside one of the course's fixed solids or its ground. */
function insideStatic(point: Vec3) {
  return statics.find(({ collision, transform }) => {
    const q = quaternionFromEulerAngles(transform.rotation);
    const inverse = { w: q.w, x: -q.x, y: -q.y, z: -q.z };
    const d = rotate(inverse, {
      x: point.x - transform.position.x,
      y: point.y - transform.position.y,
      z: point.z - transform.position.z,
    });
    if (collision.shape === "box") {
      return (
        Math.abs(d.x) < collision.halfExtents.x &&
        Math.abs(d.y) < collision.halfExtents.y &&
        Math.abs(d.z) < collision.halfExtents.z
      );
    }
    return (
      Math.abs(d.y) < collision.height / 2 &&
      Math.hypot(d.x, d.z) < collision.radius
    );
  });
}

const position = (id: string) => loose.getPose(id)!.position;
const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * Steps the world as the race does, its substeps chosen by the kart's
 * speed, watching that no thing's center ever enters a fixed solid.
 */
function run(seconds: number, kart?: any, tires?: KartWheelPushers) {
  const ids = loose.ids();
  for (let step = 0; step < Math.round(seconds / STEP); step += 1) {
    const speed = kart ? Math.hypot(...velocity(kart)) : 0;
    const substeps = selectKartPhysicsSubsteps({
      angularSpeed: 0,
      linearSpeed: speed,
      reach: 0.3,
      stepSeconds: STEP,
    });
    loose.beforeStep();
    world.stepSimulation(STEP, substeps, STEP / substeps);
    tires?.afterStep();
    loose.afterStep((at) => {
      const id = ids[at]!;
      const inside = insideStatic(position(id));
      expect(inside?.id, `${id} inside a solid`).toBeUndefined();
    });
  }
}

function velocity(body: any): [number, number, number] {
  const v = body.getLinearVelocity();
  return [v.x(), v.y(), v.z()];
}

function angular(body: any): [number, number, number] {
  const w = body.getAngularVelocity();
  return [w.x(), w.y(), w.z()];
}

/** A kart flying at `speed` m/s toward a point from `from` meters away along `direction`. */
function launch(target: Vec3, direction: Vec3, speed: number, back = 0.6) {
  const length = Math.hypot(direction.x, direction.y, direction.z);
  const unit = { x: direction.x / length, y: direction.y / length, z: direction.z / length };
  const { x, y, z } = KART.halfExtents;
  const kart = rigid(
    KART.mass,
    new ammo.btBoxShape(new ammo.btVector3(x, y, z)),
    { x: target.x - unit.x * back, y: target.y - unit.y * back, z: target.z - unit.z * back },
    // Its nose along the direction, across the ground.
    { w: Math.cos(Math.atan2(-unit.x, -unit.z) / 2), x: 0, y: Math.sin(Math.atan2(-unit.x, -unit.z) / 2), z: 0 },
  );
  kart.setFriction(0.12);
  kart.setRestitution(0.04);
  kart.setCcdSweptSphereRadius(y);
  kart.setCcdMotionThreshold(0.75 * y);
  // It flies level, free of gravity, like a kart driven along the ground.
  kart.setFlags(1);
  kart.setGravity(new ammo.btVector3(0, 0, 0));
  kart.setAngularFactor(new ammo.btVector3(0, 0, 0));
  world.addRigidBody(kart, PHYSICS_GROUP.kart, PHYSICS_MASK.kart);
  kart.setActivationState(4);
  kart.setLinearVelocity(new ammo.btVector3(unit.x * speed, unit.y * speed, unit.z * speed));
  return kart;
}

/** A thing's top, where a kart's chassis 2 cm up meets it. */
function chassisHeight(id: string) {
  const object = objectById(id);
  const scale = object.visual.shape === "arc" ? { y: 0 } : object.visual.scale;
  return object.transform.position.y - scale.y / 2 + 0.02 + KART.halfExtents.y;
}

test.afterEach(() => {
  loose.reset();
});

test("every thing is its document object, one body each, chairs with their parts", () => {
  const bodies = getCourseLooseBodies(document);
  expect(loose.ids()).toEqual(document.objects.filter((object) => object.loose).map(({ id }) => id));
  const chair = bodies.find(({ id }) => id === "house-chair-1-seat")!;
  expect(chair.shapes).toHaveLength(6);
  expect(chair.members.map(({ id }) => id)).toEqual([
    "house-chair-1-seat",
    "house-chair-1-back",
    ...[1, 2, 3, 4].map((leg) => `house-chair-1-leg-${leg}`),
  ]);
  expect(chair.type.mass).toBe(4.5);
  // At rest, each stands exactly where it was authored.
  for (const id of loose.ids()) {
    const { transform } = objectById(id);
    // Ammo keeps poses in single precision.
    expect(distance(position(id), transform.position), id).toBeLessThan(1e-5);
  }
});

test("things woken where authored rest there, under the habitat's gravity, and sleep again", () => {
  const ids = loose.ids();
  ids.forEach((id) => loose.setPose(id, loose.getPose(id)!, { x: 0, y: 0, z: 0 }));
  expect(loose.describe().awake).toBe(ids.length);
  run(4);
  for (const id of ids) {
    const { transform } = objectById(id);
    // Within 2 mm: nothing settled, slid, or rolled down the floor's slight
    // lean in the habitat (up to 0.6° here, 40 m from its foot).
    expect(distance(position(id), transform.position), id).toBeLessThan(0.002);
  }
  expect(loose.describe().awake).toBe(0);
});

test("a kart at race speed sends a cup flying and only shoves a chair", () => {
  const cup = "hall-crockery-2";
  const cupAt = { ...position(cup) };
  const kart = launch({ ...cupAt, y: chassisHeight(cup) }, { x: -1, y: 0, z: 0 }, 10);
  let fastest = 0;
  for (let step = 0; step < 30; step += 1) {
    run(STEP, kart);
    fastest = Math.max(fastest, Math.hypot(...velocity(loose.body(cup))));
  }
  world.removeRigidBody(kart);
  expect(fastest).toBeGreaterThan(8);
  run(2);
  expect(distance(position(cup), cupAt)).toBeGreaterThan(2);

  const chair = "house-chair-3-seat";
  const chairAt = { ...position(chair) };
  const shove = launch({ ...chairAt, y: chassisHeight("house-chair-3-leg-1") }, { x: 0, y: 0, z: -1 }, 10, 0.7);
  let rise = 0;
  for (let step = 0; step < 30; step += 1) {
    run(STEP, shove);
    rise = Math.max(rise, position(chair).y - chairAt.y);
  }
  world.removeRigidBody(shove);
  // Long enough to stop and then sleep (Bullet waits 2 s at rest).
  run(4);
  // It slides and may tip, but never leaves the floor.
  expect(rise).toBeLessThan(0.15);
  expect(distance(position(chair), chairAt)).toBeGreaterThan(0.1);
  expect(distance(position(chair), chairAt)).toBeLessThan(2);
  expect(loose.describe().awake).toBe(0);
});

test("a chair tipped and reset takes a hit as one never tipped", () => {
  const chair = "house-chair-3-seat";
  const authored = loose.getPose(chair)!;
  const leg = objectById("house-chair-3-leg-1").transform.position;
  /** How the chair moves the instant a 2 N·s blow lands on its leg. */
  const hit = () => {
    const body = loose.body(chair) as any;
    body.applyImpulse(
      new ammo.btVector3(0, 0, -2),
      new ammo.btVector3(leg.x - authored.position.x, leg.y - authored.position.y, leg.z - authored.position.z),
    );
    return [...velocity(body), ...angular(body)];
  };
  loose.reset();
  const untipped = hit();
  // Laid on its back, 30 cm up, and let fall, tumble and settle there.
  const tipped = multiply({ w: Math.SQRT1_2, x: Math.SQRT1_2, y: 0, z: 0 }, authored.rotation);
  loose.setPose(
    chair,
    { position: { ...authored.position, y: authored.position.y + 0.3 }, rotation: tipped },
    { x: 0, y: 0, z: 0 },
  );
  run(1.5);
  expect(loose.getPose(chair)!.position.y).toBeLessThan(authored.position.y - 0.1);
  loose.reset();
  // It moves off and turns just as it did: the blow meets its upright
  // inertia, not the tipped one it last fell with.
  expect(Math.hypot(...untipped.slice(3))).toBeGreaterThan(1);
  expect(hit()).toEqual(untipped.map((v) => expect.closeTo(v, 5)));
});

test("a flat-out hit never carries a small thing through the table top, a floor, or a wall", () => {
  // A kart landing at 17 m/s on a cup on the table, and on a shoe on the
  // floorboards, and a cup hurled at 25 m/s down into the table and into
  // the hall's partition: run() fails the moment a center enters a solid.
  for (const [id, direction] of [
    ["hall-crockery-3", { x: -1, y: -1.2, z: 0 }],
    ["house-hall-shoe-1", { x: 1, y: -1.2, z: 0 }],
  ] as const) {
    const at = position(id);
    const kart = launch({ ...at, y: chassisHeight(id) }, direction, 17);
    run(0.5, kart);
    world.removeRigidBody(kart);
    run(1);
  }
  const cup = "hall-crockery-6";
  const top = position(cup);
  loose.setPose(cup, { ...loose.getPose(cup)!, position: { ...top, y: top.y + 0.5 } }, { x: 0, y: -25, z: 0 });
  run(1);
  expect(position(cup).y).toBeGreaterThan(top.y - 0.05);
  const shoe = "house-shoe-1";
  const at = position(shoe);
  loose.setPose(shoe, { ...loose.getPose(shoe)!, position: { ...at, y: at.y + 0.3 } }, { x: 0, y: 0, z: -25 });
  run(1);
  // It met the living room's south wall and stayed in the room.
  expect(position(shoe).z).toBeLessThan(objectById("house-wall-south").transform.position.z);
});

test("a thing that leaves the world stops; a reset puts every thing back asleep; a pose sticks", () => {
  const ball = "yard-2-ball";
  const authored = loose.getPose(ball)!;
  // Thrown out over the clearing's edge, where this test has no ground.
  loose.setPose(ball, { ...authored, position: { x: 400, y: 1, z: 0 } }, { x: 5, y: 0, z: 0 });
  run(2);
  expect(loose.describe().stopped).toEqual([ball]);
  const stoppedAt = { ...position(ball) };
  expect(stoppedAt.y).toBeLessThan(-0.25 - COURSE_LOOSE_FALL_LIMIT);
  run(1);
  expect(position(ball)).toEqual(stoppedAt);
  // Out of the world: a cup falling right through where it stopped is
  // never pushed out of it (it stops too, a step on, below the limit).
  const cup = "hall-crockery-2";
  loose.setPose(cup, { ...loose.getPose(cup)!, position: stoppedAt }, { x: 0, y: -1, z: 0 });
  run(STEP);
  expect(position(cup).y).toBeLessThan(stoppedAt.y);
  expect(Math.hypot(position(cup).x - stoppedAt.x, position(cup).z - stoppedAt.z)).toBeLessThan(1e-4);
  expect(position(ball)).toEqual(stoppedAt);
  expect(loose.describe().stopped.toSorted()).toEqual([ball, cup].toSorted());

  loose.reset();
  expect(loose.describe()).toMatchObject({ awake: 0, stopped: [] });
  expect(loose.getPose(ball)!.position).toEqual(authored.position);
  run(0.5);
  expect(loose.getPose(ball)).toEqual(authored);

  // Another page's pose: asleep where given, even in the air, or moving.
  const turned = { w: Math.cos(0.3), x: 0, y: Math.sin(0.3), z: 0 };
  const pose = { position: { x: 147, y: 0.5, z: 20 }, rotation: turned };
  loose.setPose(ball, pose);
  run(0.5);
  const placed = loose.getPose(ball)!;
  expect(distance(placed.position, pose.position)).toBeLessThan(1e-6);
  expect(Math.abs(placed.rotation.y - turned.y)).toBeLessThan(1e-6);
  loose.setPose(ball, pose, { x: 0, y: 0, z: 2 });
  run(0.25);
  expect(position(ball).z).toBeGreaterThan(20.3);
  expect(position(ball).y).toBeLessThan(0.5);
});

// The Balanced kart's tires, 58 mm by 40 mm, 0.17 m either side of its
// center and 0.2 m fore and aft, on a kart that touches nothing else.
const TIRE = { radius: 0.058, width: 0.04 } as const;
const HUBS = [-0.17, 0.17].flatMap((x) => [-0.2, 0.2].map((z) => ({ x, y: 0, z })));

/**
 * A kart flying level at `speed` toward −x, its left front tire's hub
 * `back` meters short of `target`, its tires solid; only they touch things.
 */
function tiredKart(target: Vec3, speed: number, back = 0.3) {
  // Turned a quarter about up: its nose (−z) toward −x, its left (−x) toward +z.
  const turn = { w: Math.SQRT1_2, x: 0, y: Math.SQRT1_2, z: 0 };
  const kart = rigid(
    KART.mass,
    new ammo.btBoxShape(new ammo.btVector3(0.1, 0.05, 0.1)),
    { x: target.x + back + 0.2, y: target.y, z: target.z - 0.17 },
    turn,
  );
  kart.setFlags(1);
  kart.setGravity(new ammo.btVector3(0, 0, 0));
  kart.setAngularFactor(new ammo.btVector3(0, 0, 0));
  world.addRigidBody(kart, PHYSICS_GROUP.kart, 0);
  kart.setActivationState(4);
  kart.setLinearVelocity(new ammo.btVector3(-speed, 0, 0));
  const tires = new KartWheelPushers(
    ammo as unknown as KartWheelPusherApi,
    world as KartWheelPusherWorld,
    // It cannot turn, so its mass at every hub is all of it.
    { body: kart as AmmoKartBody, inertia: { x: Infinity, y: Infinity, z: Infinity }, mass: KART.mass },
    HUBS.map(() => TIRE),
  );
  HUBS.forEach((hub, index) => tires.setHub(index, hub, { w: 1, x: 0, y: 0, z: 0 }));
  return {
    kart,
    tires,
    remove() {
      tires.destroy();
      world.removeRigidBody(kart);
    },
  };
}

/** A tire's hub height rolling on what a thing stands on, 2 mm clear. */
function hubOver(id: string) {
  const object = objectById(id);
  const scale = object.visual.shape === "arc" ? { y: 0 } : object.visual.scale;
  return object.transform.position.y - scale.y / 2 + TIRE.radius + 0.002;
}

test("only things of 1.2 kg or less meet the tires", () => {
  const light = getCourseLooseBodies(document)
    .filter(({ type }) => type.mass <= LOOSE_LIGHT_MASS)
    .map(({ id }) => id);
  expect(light).toHaveLength(39);
  expect(light).not.toContain("house-chair-1-seat");
  expect(light).not.toContain("yard-3-pot-5");
  expect(light).toContain("hall-crockery-12");
});

test("a tire at 6 and 17 m/s shoves a cup and a plate stack, never past them or through the table", () => {
  for (const id of ["hall-crockery-2", "hall-crockery-1"]) {
    for (const speed of [6, 17]) {
      loose.reset();
      const at = { ...position(id) };
      const { kart, remove, tires } = tiredKart({ ...at, y: hubOver(id) }, speed);
      let fastest = 0;
      let lowest = at.y;
      for (let step = 0; step < 24; step += 1) {
        run(STEP, kart, tires);
        fastest = Math.max(fastest, Math.hypot(...velocity(loose.body(id))));
        lowest = Math.min(lowest, position(id).y);
      }
      const { pushes } = tires.describe();
      remove();
      const label = `${id} at ${speed} m/s`;
      expect(pushes, label).toBeGreaterThan(0);
      // Shoved ahead as a 1.85 kg kart shoves it, (1 + e)·M / (M + m) of
      // its speed (0.73 for a 0.8 kg stack), never left behind it, and
      // pressed into the 10 cm table top by under a centimeter for a moment,
      // as a stiff contact gives.
      expect(fastest, label).toBeGreaterThan(0.6 * speed);
      expect(position(id).x, label).toBeLessThan(at.x - 0.15);
      expect(lowest, label).toBeGreaterThan(at.y - 0.01);
      run(1);
    }
  }
});

test("the kart takes back what its tire gives a cup", () => {
  const cup = "hall-crockery-2";
  const { mass } = getCourseLooseBodies(document).find(({ id }) => id === cup)!.type;
  const at = { ...position(cup) };
  // From 2 m off, a third of a second out: the front tire meets the cup;
  // the cup is gone before the rear one comes.
  const { kart, remove, tires } = tiredKart({ ...at, y: hubOver(cup) }, 6, 2);
  run(0.3, kart, tires);
  expect(distance(position(cup), at)).toBeLessThan(1e-6);
  run(0.1, kart, tires);
  const [kartX] = velocity(kart);
  const [cupX] = velocity(loose.body(cup));
  remove();
  // The cup goes on along −x with the momentum the kart lost (the table's
  // drag through the shove aside, which the kart pays for too).
  expect(cupX).toBeLessThan(-5);
  const taken = KART.mass * (kartX + 6);
  expect(taken / (-mass * cupX)).toBeGreaterThan(0.99);
  expect(taken / (-mass * cupX)).toBeLessThan(1.2);

  // Flying 6 cm over the table off the ramp's crest at 12 m/s, a tire
  // clips the cup's top and drives it down into the table: the kart hops,
  // and leaves no faster than it came.
  loose.reset();
  const clip = tiredKart({ ...at, y: hubOver(cup) + 0.06 }, 12);
  let rise = 0;
  let fastest = 0;
  for (let step = 0; step < 12; step += 1) {
    run(STEP, clip.kart, clip.tires);
    rise = Math.max(rise, velocity(clip.kart)[1]);
    fastest = Math.max(fastest, Math.hypot(...velocity(clip.kart)));
  }
  clip.remove();
  expect(rise).toBeGreaterThan(0.1);
  expect(fastest).toBeLessThan(12 + 1e-3);
});

test("a kart whose tire shoves a 1.2 kg plate stack along the table loses no more than the stack takes", () => {
  const stack = "hall-crockery-11";
  // The jug behind it stands aside, asleep up out of the way.
  loose.setPose("hall-crockery-12", { position: { x: 0, y: 5, z: 0 }, rotation: { w: 1, x: 0, y: 0, z: 0 } });
  const { mass } = getCourseLooseBodies(document).find(({ id }) => id === stack)!.type;
  const at = { ...position(stack) };
  const { kart, remove, tires } = tiredKart({ ...at, y: hubOver(stack) }, 4);
  let slowest = 4;
  for (let step = 0; step < 60; step += 1) {
    run(STEP, kart, tires);
    slowest = Math.min(slowest, -velocity(kart)[0]);
  }
  const [kartX] = velocity(kart);
  const [stackX] = velocity(loose.body(stack));
  remove();
  const lost = KART.mass * (4 + kartX);
  const gained = -mass * stackX;
  // Glaze on the deck's wood (0.4 × 0.7, as Bullet combines them), under
  // the stack's weight, for the half second.
  const sliding = 0.4 * 0.7 * mass * 9.81 * 0.5;
  // Shoved on ahead (its tire's hub level with the stack's 6 cm top, the
  // flying kart rides up its edge), about a meter, give or take the few
  // centimeters the order of the table's contacts makes.
  expect(position(stack).x).toBeLessThan(at.x - 0.8);
  expect(slowest).toBeGreaterThan(0);
  expect(lost).toBeLessThan(gained + sliding);
});

test("a tire passes a chair's leg and a clay pot untouched", () => {
  for (const [id, through] of [
    ["house-chair-3-seat", "house-chair-3-leg-1"],
    ["yard-3-pot-5", "yard-3-pot-5"],
  ] as const) {
    const at = { ...position(id) };
    const line = objectById(through).transform.position;
    const { kart, remove, tires } = tiredKart({ ...line, y: hubOver(through) }, 6);
    run(0.25, kart, tires);
    const [kartX, kartY, kartZ] = velocity(kart);
    remove();
    expect(distance(position(id), at), id).toBeLessThan(1e-6);
    expect([kartX, kartY, kartZ], id).toEqual([-6, 0, 0].map((v) => expect.closeTo(v, 6)));
  }
});

test("a teleport leaves the tires no motion: a reset beside a cup leaves it be", () => {
  const cup = "hall-crockery-2";
  const at = { ...position(cup) };
  // Flat out 3 m away, then set down, still, with its left front tire 1 cm
  // from the cup's far side.
  const { kart, remove, tires } = tiredKart({ x: at.x + 3, y: hubOver(cup), z: at.z }, 17);
  run(0.05, kart, tires);
  const pose = new ammo.btTransform();
  pose.setIdentity();
  pose.setOrigin(new ammo.btVector3(at.x - 0.04 - TIRE.radius - 0.01 + 0.2, hubOver(cup), at.z - 0.17));
  pose.setRotation(new ammo.btQuaternion(0, Math.SQRT1_2, 0, Math.SQRT1_2));
  kart.setWorldTransform(pose);
  kart.getMotionState().setWorldTransform(pose);
  kart.setLinearVelocity(new ammo.btVector3(0, 0, 0));
  run(0.5, kart, tires);
  remove();
  // The tire's nearness wakes it; it settles where it stands, as any woken
  // thing does (within 2 mm, above), never shoved.
  expect(distance(position(cup), at)).toBeLessThan(0.002);
});

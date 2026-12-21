import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { COURSE_CLEARING_GATE_DOOR } from "../src/game/course/course-clearing";
import {
  type CourseObject,
  FALLS_VIEW_PARK_DOCUMENT,
  LONGERON_CROSSING_DOCUMENT,
} from "../src/game/course/course-document";
import {
  type CourseDoorType,
  getCourseDoorType,
} from "../src/game/course/course-door-types";
import {
  type AmmoDoorApi,
  type AmmoDoorBody,
  type CourseDoorEvent,
  CourseDoorJoint,
  getCourseDoorFrame,
  getDoorSwingWay,
} from "../src/game/course/course-doors";

// Door 4's leaf on the vendored Ammo build, as each worn steel door type
// version hangs it, in its own frame: its tunnel face is local +Z, its hinge
// on the local −X edge, and it opens away from a kart coming from +Z. The
// kart is the Balanced kart's mass and box.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Ammo = Record<string, any>;
const vendor = join(process.cwd(), "public/vendor/ammo");
let ammo: Ammo;
let world: any;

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
});

const doorObject = FALLS_VIEW_PARK_DOCUMENT.objects.find(
  (object) => object.id === "tunnel-door-4",
)!;
// Version 1 has a latch; version 2, door 4's now, has none.
const withLatch = getCourseDoorType({ id: "door.worn-steel", version: 1 })!;
const withoutLatch = getCourseDoorType({ id: "door.worn-steel", version: 2 })!;
/** A door's box collider. */
const colliderOf = (object: CourseObject) =>
  object.collision as Extract<NonNullable<typeof object.collision>, { shape: "box" }>;
const doorCollision = colliderOf(doorObject);
const frame = getCourseDoorFrame(doorObject);
// Longeron Crossing's market hall's south gate, whose front faces the hall.
const gateObject = LONGERON_CROSSING_DOCUMENT.objects.find(
  (object) => object.id === "hall-wicket-south",
)!;
const KART = { halfExtents: [0.19, 0.0815, 0.2325], mass: 1.849 } as const;

function hang(door: any, type: CourseDoorType, hinge = frame) {
  return new CourseDoorJoint(
    ammo as unknown as AmmoDoorApi,
    world,
    door as AmmoDoorBody,
    hinge,
    type,
  );
}

function body(
  mass: number,
  shape: any,
  position: [number, number, number],
  yaw = 0,
) {
  const transform = new ammo.btTransform();
  transform.setIdentity();
  transform.setOrigin(new ammo.btVector3(...position));
  transform.setRotation(new ammo.btQuaternion(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)));
  const inertia = new ammo.btVector3(0, 0, 0);
  shape.calculateLocalInertia(mass, inertia);
  const rigid = new ammo.btRigidBody(
    new ammo.btRigidBodyConstructionInfo(
      mass,
      new ammo.btDefaultMotionState(transform),
      shape,
      inertia,
    ),
  );
  world.addRigidBody(rigid);
  return rigid;
}

/**
 * A door's body (door 4's unless given) as PlayCanvas builds it for a leaf at
 * `leaf`, turned `yaw` about up: its box collider, at the collider's offset
 * from the leaf.
 */
function doorBody(
  leaf: [number, number, number],
  yaw = 0,
  { collision, mass } = { collision: doorCollision, mass: withLatch.mass },
) {
  const { x, y, z } = collision.halfExtents;
  const offset = collision.offset.position;
  return body(
    mass,
    new ammo.btBoxShape(new ammo.btVector3(x, y, z)),
    [
      leaf[0] + offset.x * Math.cos(yaw) + offset.z * Math.sin(yaw),
      leaf[1] + offset.y,
      leaf[2] - offset.x * Math.sin(yaw) + offset.z * Math.cos(yaw),
    ],
    yaw,
  );
}

/** Where a point on the leaf, in the leaf's own frame, is in the world. */
function onLeaf(door: any, point: { x: number; y: number; z: number }) {
  const pose = door.getWorldTransform();
  const at = pose.getOrigin();
  const q = pose.getRotation();
  const offset = doorCollision.offset.position;
  const v = { x: point.x - offset.x, y: point.y - offset.y, z: point.z - offset.z };
  const [w, qx, qy, qz] = [q.w(), q.x(), q.y(), q.z()];
  const cx = qy * v.z - qz * v.y;
  const cy = qz * v.x - qx * v.z;
  const cz = qx * v.y - qy * v.x;
  return {
    x: at.x() + v.x + 2 * (w * cx + qy * cz - qz * cy),
    y: at.y() + v.y + 2 * (w * cy + qz * cx - qx * cz),
    z: at.z() + v.z + 2 * (w * cz + qx * cy - qy * cx),
  };
}

/** A hung door (door 4 unless given), and a kart that drives into it square at `x` across it. */
function scene(type = withLatch, object = doorObject) {
  if (object.visual.shape !== "box") throw new Error(object.id);
  const { scale } = object.visual;
  const collision = colliderOf(object);
  const door = doorBody([0, 0, 0], 0, { collision, mass: type.mass });
  door.setFriction(collision.friction);
  const joint = hang(door, type, getCourseDoorFrame(object));
  // The kart's centre, 15 cm above the leaf's foot.
  const height = 0.15 - scale.y / 2;
  const kart = body(KART.mass, new ammo.btBoxShape(new ammo.btVector3(...KART.halfExtents)), [
    0, height, 5,
  ]);
  kart.setFriction(0.12);
  kart.setRestitution(0.04);
  kart.setActivationState(4);
  // The kart flies level, free of gravity, like a kart driving on the floor.
  kart.setFlags(1);
  kart.setGravity(new ammo.btVector3(0, 0, 0));

  const place = (x: number) => {
    const transform = new ammo.btTransform();
    transform.setIdentity();
    transform.setOrigin(new ammo.btVector3(x, height, scale.z / 2 + KART.halfExtents[2] + 0.05));
    kart.setWorldTransform(transform);
    kart.getMotionState().setWorldTransform(transform);
    kart.setAngularVelocity(new ammo.btVector3(0, 0, 0));
  };
  const run = (
    seconds: number,
    substeps: number,
    drive?: (step: number) => void,
  ): CourseDoorEvent[] => {
    const events: CourseDoorEvent[] = [];
    joint.setSubstepSeconds(1 / 120 / substeps);
    for (let step = 0; step < seconds * 120; step += 1) {
      drive?.(step);
      world.stepSimulation(1 / 120, substeps, 1 / 120 / substeps);
      const event = joint.step(1 / 120);
      if (event) events.push(event);
    }
    return events;
  };
  const hit = (x: number, speed: number, substeps = 4) => {
    place(x);
    kart.setLinearVelocity(new ammo.btVector3(0, 0, -speed));
    return run(1, substeps);
  };
  const remove = () => {
    joint.destroy();
    world.removeRigidBody(door);
    world.removeRigidBody(kart);
  };
  return { door, hit, joint, kart, place, remove, run };
}

test("door 4 is a worn steel door hung on its north edge, opening into the store room", () => {
  expect(getCourseDoorType(doorObject.door!.type)).toBe(withoutLatch);
  expect(withLatch).toEqual({ hingeFriction: 2, latchImpulse: 5.5, mass: 40 });
  // The same leaf on the same hinge, without its latch.
  expect(withoutLatch).toEqual({ hingeFriction: 2, latchImpulse: null, mass: 40 });
  expect(frame).toMatchObject({ axis: 1, stop: Math.PI / 2, width: 1 });
  // The leaf's hinge edge on its back face, in its body's frame: 27.5 mm
  // behind the leaf, where its collider sits.
  expect(frame.hinge.x).toBe(-0.5);
  expect(frame.hinge.z).toBeCloseTo(-0.0225 + 0.0275, 9);
});

test("a door turned on the course hangs shut at rest, with or without its latch", () => {
  for (const type of [withLatch, withoutLatch]) {
    // Door 4 is turned 90° about the habitat's up, as on the course.
    const door = doorBody([78.7275, 1.05, -22], Math.PI / 2);
    const joint = hang(door, type);
    // Only its hinge's friction holds a door without a latch: it stays shut.
    for (let step = 0; step < 5 * 120; step += 1) {
      world.stepSimulation(1 / 120, 1, 1 / 120);
      expect(joint.step(1 / 120)).toBeNull();
    }
    expect(joint.opened).toBe(false);
    expect(Math.abs(joint.openAngle)).toBeLessThan(0.002);
    joint.destroy();
    world.removeRigidBody(door);
  }
});

test("the latch holds a 3.5 m/s square hit and gives to a 5 m/s one at any substep count", () => {
  for (const substeps of [1, 2, 4, 8]) {
    const { hit, joint, remove } = scene();
    hit(0.25, 3.5, substeps);
    expect(joint.opened).toBe(false);
    expect(joint.openAngle).toBeLessThan(0.01);
    const events = hit(0.25, 5, substeps);
    expect(joint.opened).toBe(true);
    expect(events[0]).toMatchObject({ kind: "opened", latch: true });
    remove();
  }
});

test("a push at full drive force, or a hard hit beside the hinge, never opens it", () => {
  const { hit, joint, kart, place, remove, run } = scene();
  place(0.25);
  // The Speed kart's drive force at a standstill is about 34 N.
  run(2, 1, () => kart.applyCentralForce(new ammo.btVector3(0, 0, -34)));
  expect(joint.opened).toBe(false);
  hit(-0.4, 12);
  expect(joint.opened).toBe(false);
  remove();
});

test("a hard hit swings it to its stop, and a reset closes and latches it again", () => {
  const { hit, joint, remove, run } = scene();
  const events = [...hit(0.25, 17), ...run(2, 4)];
  expect(events.map((event) => event.kind)).toEqual(["opened", "stopped"]);
  // It rests within about 15° of its rubber stop, having bounced off it.
  expect(joint.openAngle).toBeGreaterThan(frame.stop - 0.26);

  joint.reset();
  expect(joint.opened).toBe(false);
  expect(joint.openAngle).toBe(0);
  run(0.1, 1);
  expect(Math.abs(joint.openAngle)).toBeLessThan(0.002);
  hit(0.25, 3.5);
  expect(joint.opened).toBe(false);
  remove();
});

test("without a latch, a 3 m/s hit at its middle opens it, reported once", () => {
  const { hit, joint, remove, run } = scene(withoutLatch);
  const events = [...hit(0, 3), ...run(2, 4)];
  expect(events).toEqual([
    { kind: "opened", speed: expect.any(Number), latch: false },
  ]);
  expect(joint.opened).toBe(true);
  // Its hinge's friction stops it about 11° open.
  expect(joint.openAngle).toBeGreaterThan(0.1);
  remove();
});

test("without a latch, a nudge short of opening thuds when knocked back into its frame", () => {
  const { door, hit, joint, place, remove, run } = scene(withoutLatch);
  // Beside the hinge, a slow hit leaves it ajar, short of opening.
  expect(hit(-0.2, 1.5)).toEqual([]);
  expect(joint.openAngle).toBeGreaterThan((0.5 * Math.PI) / 180);
  expect(joint.opened).toBe(false);
  place(3);
  door.setAngularVelocity(new ammo.btVector3(0, -0.5, 0));
  const events = run(0.5, 4);
  expect(events.map(({ kind }) => kind)).toEqual(["stopped"]);
  expect(joint.opened).toBe(false);
  remove();
});

test("without a latch, harder hits swing it wider, and a reset closes it at rest", () => {
  const angles = [1.5, 3, 6, 10].map((speed) => {
    const { hit, joint, remove, run } = scene(withoutLatch);
    hit(0, speed);
    run(1, 4);
    const angle = joint.openAngle;
    remove();
    return angle;
  });
  angles.slice(1).forEach((angle, index) => {
    expect(angle).toBeGreaterThan(angles[index]! + 0.05);
  });

  const { hit, joint, remove, run } = scene(withoutLatch);
  hit(0, 10);
  joint.reset();
  expect(joint.opened).toBe(false);
  expect(joint.openAngle).toBe(0);
  expect(run(1, 1)).toEqual([]);
  expect(Math.abs(joint.openAngle)).toBeLessThan(0.002);
  expect(hit(0, 3)[0]).toMatchObject({ kind: "opened", latch: false });
  remove();
});

// A bare box coasting into the leaf: it shows the leaf rests shut and swings wide. The leaf's mass was set by drives
// in the game, where a throttled kart that stalls against a heavier leaf is swung round with it (see the door type).
test("the market hall's gate rests shut until a kart at 3 m/s or more swings it wide enough to drive through", () => {
  const type = getCourseDoorType(gateObject.door!.type)!;
  expect(type).toEqual({ hingeFriction: 0.3, latchImpulse: null, mass: 3 });
  // Its latch is at −X and its hinges at +X. Across its latch side, and at its middle.
  for (const x of [-0.2, 0]) {
    for (const speed of [3, 6, 10]) {
      const { joint, kart, place, remove, run } = scene(type, gateObject);
      expect(run(2, 1)).toEqual([]);
      expect(Math.abs(joint.openAngle)).toBeLessThan(0.002);
      place(x);
      kart.setLinearVelocity(new ammo.btVector3(0, 0, -speed));
      // A leaf this light may rebound from its stop: what counts is how wide it swung.
      let widest = 0;
      const events = run(3, 4, () => {
        widest = Math.max(widest, joint.openAngle);
      });
      expect(events[0]).toMatchObject({ kind: "opened", latch: false });
      // The widest kart, 0.46 m, clears a 0.82 m leaf's end past 64°.
      expect(widest, `${speed} m/s at ${x}`).toBeGreaterThan((66 * Math.PI) / 180);
      remove();
    }
  }
  // A touch at 1 m/s leaves it ajar, under half open.
  const { hit, joint, remove } = scene(type, gateObject);
  hit(0, 1);
  expect(joint.openAngle).toBeGreaterThan((5 * Math.PI) / 180);
  expect(joint.openAngle).toBeLessThan((45 * Math.PI) / 180);
  remove();
});

for (const [type, latch] of [
  [withLatch, true],
  [withoutLatch, false],
] as const) {
  test(`another page's opening swings it to its stop as it swung there, or sets it at rest (latch: ${latch})`, () => {
    // Turned as on the course, so the hinge's world axis is not the leaf's own.
    const door = doorBody([78.7275, 1.05, -22], Math.PI / 2);
    const joint = hang(door, type);
    // The leaf's hinge edge stays where it is drawn as the leaf turns.
    const edge = { x: -0.5, y: 0.8, z: -0.0225 };
    const hingeEdge = onLeaf(door, edge);
    const stays = () => {
      const now = onLeaf(door, edge);
      expect(
        Math.hypot(now.x - hingeEdge.x, now.y - hingeEdge.y, now.z - hingeEdge.z),
      ).toBeLessThan(0.003);
    };
    const run = (seconds: number) => {
      const events: CourseDoorEvent[] = [];
      for (let step = 0; step < seconds * 120; step += 1) {
        world.stepSimulation(1 / 120, 1, 1 / 120);
        const event = joint.step(1 / 120);
        if (event) events.push(event);
      }
      return events;
    };
    joint.open(3);
    const swing = run(0.05);
    expect(swing[0]).toEqual({ kind: "opened", speed: 3, latch, remote: true });
    expect(joint.opened).toBe(true);
    // Its free edge moves at about the given speed, the hinge holding its pin.
    expect(joint.openAngle).toBeGreaterThan(0.05 * 3 * 0.8);
    expect(joint.openAngle).toBeLessThan(0.05 * 3 * 1.1);
    const events = run(2);
    expect(events.map(({ kind }) => kind)).toContain("stopped");
    expect(joint.openAngle).toBeGreaterThan(frame.stop - 0.26);
    stays();

    joint.reset();
    joint.open(null);
    expect(joint.opened).toBe(true);
    expect(run(0.5)).toEqual([]);
    expect(Math.abs(joint.openAngle - frame.stop)).toBeLessThan(0.02);
    stays();
    // Opened once, it takes no second opening.
    joint.open(3);
    expect(run(0.1)).toEqual([]);
    joint.destroy();
    world.removeRigidBody(door);
  });
}

// Longeron Crossing's orchard gate: a pair of five-bar half gates on the
// clearing's fence, hung to fall open and swinging both ways. Here its east
// leaf in its own frame, leaned in its plane as the course hangs it, under
// the floor's gravity.
const fieldGateObject = LONGERON_CROSSING_DOCUMENT.objects.find((object) => object.id === "orchard-gate-east")!;
const fieldWestObject = LONGERON_CROSSING_DOCUMENT.objects.find((object) => object.id === "orchard-gate-west")!;
const fieldGate = getCourseDoorType(fieldGateObject.door!.type)!;
const fieldFrame = getCourseDoorFrame(fieldGateObject);
// Its latch, set by drives on the course (course-door-types.ts).
const LATCH = 3.6;
// A knock just past its latch, at its meeting end.
const PLUMB_KNOCK = 2.5;

test("the orchard gate is a pair of 4 kg lath half gates on pins through their middles, each swinging both ways to 90°", () => {
  expect(fieldGateObject.door).toEqual({ hinge: "right", opens: "front", stop: 90, type: { id: "door.field-gate", version: 1 } });
  expect(fieldWestObject.door).toEqual({ hinge: "left", opens: "front", stop: 90, type: { id: "door.field-gate", version: 1 } });
  expect(fieldGate).toEqual({ bothWays: true, hingeFriction: 0.1, latchImpulse: LATCH, mass: 4, stopBounce: 0.2, weighted: true });
  // Each hinged on its own post's edge, through the leaf's middle, not on a
  // face; the west leaf mirrors the east.
  const west = getCourseDoorFrame(fieldWestObject);
  expect(fieldFrame).toMatchObject({ axis: 1, stop: Math.PI / 2 });
  expect(west).toMatchObject({ axis: -1, stop: Math.PI / 2 });
  expect(fieldFrame.width).toBeCloseTo(1.795, 9);
  expect(fieldFrame.hinge.x).toBeCloseTo(0.8975, 9);
  expect(west.hinge.x).toBeCloseTo(-0.8975, 9);
  expect(fieldFrame.hinge.z).toBe(0);
  expect(west.hinge.z).toBe(0);
  // Every other door keeps its pin on the face it opens toward.
  expect(getCourseDoorFrame(gateObject).hinge.z).not.toBe(0);
});

function fieldScene(lean: number = COURSE_CLEARING_GATE_DOOR.lean) {
  const collision = colliderOf(fieldGateObject);
  const { x, y, z } = collision.halfExtents;
  // Leaned about its local z, its hinge's top toward the hinge (+x).
  const angle = (-lean * Math.PI) / 180;
  const hingeX = fieldFrame.width / 2;
  const transform = new ammo.btTransform();
  transform.setIdentity();
  transform.setOrigin(new ammo.btVector3(0, 0, 0));
  transform.setRotation(new ammo.btQuaternion(0, 0, Math.sin(angle / 2), Math.cos(angle / 2)));
  const shape = new ammo.btBoxShape(new ammo.btVector3(x, y, z));
  const inertia = new ammo.btVector3(0, 0, 0);
  shape.calculateLocalInertia(fieldGate.mass, inertia);
  const door = new ammo.btRigidBody(
    new ammo.btRigidBodyConstructionInfo(fieldGate.mass, new ammo.btDefaultMotionState(transform), shape, inertia),
  );
  world.addRigidBody(door);
  door.setFriction(collision.friction);
  const joint = hang(door, fieldGate, fieldFrame);
  joint.setGravity({ x: 0, y: -9.81, z: 0 });
  const kart = body(KART.mass, new ammo.btBoxShape(new ammo.btVector3(...KART.halfExtents)), [0, -0.5, 5]);
  kart.setFriction(0.12);
  kart.setRestitution(0.04);
  kart.setActivationState(4);
  kart.setFlags(1);
  kart.setGravity(new ammo.btVector3(0, 0, 0));
  const run = (seconds: number) => {
    const events: CourseDoorEvent[] = [];
    joint.setSubstepSeconds(1 / 480);
    for (let step = 0; step < seconds * 120; step += 1) {
      world.stepSimulation(1 / 120, 4, 1 / 480);
      const event = joint.step(1 / 120);
      if (event) events.push(event);
    }
    return events;
  };
  /** A kart coasting square into the leaf `fromHinge` metres from its hinge, from its front (+z) or back. */
  const hit = (fromHinge: number, speed: number, side: 1 | -1) => {
    const place = new ammo.btTransform();
    place.setIdentity();
    // Its centre 10 cm above the floor, 6 cm above the leaf's foot.
    place.setOrigin(new ammo.btVector3(hingeX - fromHinge, 0.06 - 0.57, side * (0.05 + KART.halfExtents[2] + 0.05)));
    kart.setWorldTransform(place);
    kart.getMotionState().setWorldTransform(place);
    kart.setAngularVelocity(new ammo.btVector3(0, 0, 0));
    kart.setLinearVelocity(new ammo.btVector3(0, 0, -side * speed));
    return run(1);
  };
  const park = () => {
    const away = new ammo.btTransform();
    away.setIdentity();
    away.setOrigin(new ammo.btVector3(0, -0.5, 20));
    kart.setWorldTransform(away);
    kart.getMotionState().setWorldTransform(away);
    kart.setLinearVelocity(new ammo.btVector3(0, 0, 0));
  };
  const remove = () => {
    joint.destroy();
    world.removeRigidBody(door);
    world.removeRigidBody(kart);
  };
  return { hit, joint, park, remove, run };
}

// A box kart here, stiffer than a raced kart's chassis: the drives on the
// course set the latch (course-door-types.ts).
test("a field gate's latch holds a 1.5 m/s box hit anywhere on its leaf and gives to a 5 m/s one near its meeting end, either way", () => {
  for (const side of [1, -1] as const) {
    for (const at of [1.7, 1.3, 0.9, 0.5]) {
      const held = fieldScene();
      expect(held.hit(at, 1.5, side)).toEqual([]);
      expect(held.joint.opened).toBe(false);
      held.remove();
    }
    const { hit, joint, remove } = fieldScene();
    const events = hit(1.3, 5, side);
    expect(events[0]).toMatchObject({ kind: "opened", latch: true });
    // A kart from the front pushes it open backward: a negative angle.
    expect(Math.sign(joint.openAngle)).toBe(-side);
    remove();
  }
});

test("once its latch gives, a field gate falls open by its own weight to its stop either way and stays there", () => {
  for (const side of [1, -1] as const) {
    const { hit, joint, park, remove, run } = fieldScene();
    hit(1.7, 5, side);
    park();
    const events = run(30);
    expect(events.map(({ kind }) => kind)).toContain("stopped");
    expect(Math.abs(joint.openAngle)).toBeGreaterThan(Math.PI / 2 - 0.02);
    run(3);
    expect(Math.abs(joint.openAngle)).toBeGreaterThan(Math.PI / 2 - 0.02);
    expect(Math.sign(joint.openAngle)).toBe(-side);
    // Restart shuts and latches it again.
    joint.reset();
    expect(joint.openAngle).toBe(0);
    expect(run(2)).toEqual([]);
    expect(Math.abs(joint.openAngle)).toBeLessThan(0.002);
    remove();
  }
  // Hung plumb, with no lean, a knock just past its latch swings it on its
  // light pins but leaves it short of its stop.
  const { hit, joint, park, remove, run } = fieldScene(0);
  hit(1.7, PLUMB_KNOCK, 1);
  expect(joint.opened).toBe(true);
  park();
  run(30);
  expect(Math.abs(joint.openAngle)).toBeLessThan(Math.PI / 2 - 0.1);
  remove();
});

test("another page's opener swings a both-ways leaf away from where it came from, and toward its face when that is not known", () => {
  // A leaf at (10, 0, 20) whose opening face looks along +z.
  const at = { x: 10, y: 0.5, z: 20 };
  const face = { x: 0, y: 0, z: 1 };
  // From behind the face (−z of the leaf): it opens toward its face.
  expect(getDoorSwingWay(at, face, { x: 10.4, y: 0.1, z: 17 })).toBe(1);
  // From the side the face looks to: the other way.
  expect(getDoorSwingWay(at, face, { x: 9.2, y: 0.1, z: 23 })).toBe(-1);
  expect(getDoorSwingWay(at, face, undefined)).toBe(1);
  // The face's own way decides, not the course's axes.
  expect(getDoorSwingWay(at, { x: -1, y: 0, z: 0 }, { x: 7, y: 0, z: 20 })).toBe(-1);
  expect(getDoorSwingWay(at, { x: -1, y: 0, z: 0 }, { x: 13, y: 0, z: 20 })).toBe(1);
});

test("another page's opening swings a field gate the way it is told, or sets it at rest on that stop", () => {
  for (const way of [1, -1] as const) {
    const { joint, remove, run } = fieldScene();
    joint.open(2, way);
    expect(run(0.05)[0]).toEqual({ kind: "opened", speed: 2, latch: true, remote: true });
    // It may rebound off its stop; its weight brings it back to rest there.
    run(15);
    expect(joint.openAngle * way).toBeGreaterThan(Math.PI / 2 - 0.02);
    joint.reset();
    joint.open(null, way);
    expect(joint.openAngle).toBe((way * Math.PI) / 2);
    run(1);
    expect(joint.openAngle * way).toBeGreaterThan(Math.PI / 2 - 0.02);
    remove();
  }
});

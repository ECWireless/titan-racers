import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { planHouseRow } from "../src/game/course/course-building-kit-geometry";
import {
  LONGERON_CROSSING_DOCUMENT,
  rotateByEulerAngles,
  serializeCourseDocument,
} from "../src/game/course/course-document";
import { getCourseLooseBodies } from "../src/game/course/course-loose-objects";
import { buildLongeronCrossingBlockout } from "../src/game/course/longeron-crossing-blockout";
import { createRaceSessionConfig } from "../src/game/race/race-course";
import { roomGridStart } from "../src/game/room/room-course";

const document = LONGERON_CROSSING_DOCUMENT;
type CourseObject = (typeof document.objects)[number];

test("is the seed its layout builds", () => {
  const seed = readFileSync(
    path.resolve(__dirname, "../src/game/course/longeron-crossing.v16.json"),
    "utf8",
  );
  // A stale seed means the layout changed without `pnpm course:longeron-crossing`.
  expect(serializeCourseDocument(buildLongeronCrossingBlockout())).toBe(seed);
});

test("recovers and starts on open pavement", () => {
  const boxes = document.objects.filter(
    ({ collision }: CourseObject) => collision && collision.shape === "box",
  );
  const top = ({ transform, visual }: CourseObject) =>
    transform.position.y + ("scale" in visual ? visual.scale.y / 2 : 0);
  const bottom = ({ transform, visual }: CourseObject) =>
    transform.position.y - ("scale" in visual ? visual.scale.y / 2 : 0);
  const cylinders = document.objects.filter(
    ({ collision }: CourseObject) => collision && collision.shape === "cylinder",
  );
  // A tree's trunk gets its collider when the race is built: here it is 0.5 m round the tree's place.
  const trees = document.objects.filter((object: CourseObject) => "park" in object);
  /** How far a point is outside a solid's footprint: a box's in its own frame, or a cylinder's. */
  const outside = ({ collision, transform }: CourseObject, point: { x: number; z: number }) => {
    if (collision?.shape === "cylinder") {
      return Math.hypot(point.x - transform.position.x, point.z - transform.position.z) - collision.radius;
    }
    if (collision?.shape !== "box") return Infinity;
    const yaw = (transform.rotation.y * Math.PI) / 180;
    const dx = point.x - transform.position.x;
    const dz = point.z - transform.position.z;
    const localX = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) - collision.halfExtents.x;
    const localZ = Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) - collision.halfExtents.z;
    return Math.hypot(Math.max(localX, 0), Math.max(localZ, 0)) || Math.max(localX, localZ);
  };
  /** The level surface a kart put down here would stand on: the ground, or a roof. */
  const floorAt = (point: { x: number; y: number; z: number }) =>
    Math.max(
      ...boxes
        .filter(
          (object) =>
            object.collision?.role === "drivable-surface" &&
            object.transform.rotation.x === 0 &&
            object.transform.rotation.z === 0 &&
            top(object) <= point.y + 0.01 &&
            outside(object, point) <= 0,
        )
        .map(top),
    );
  /** Clear space round a point from every upright solid standing at a kart's height there, and from every tree. */
  const clearance = (point: { x: number; y: number; z: number }) =>
    Math.min(
      ...trees.map(({ transform }: CourseObject) => Math.hypot(point.x - transform.position.x, point.z - transform.position.z) - 0.5),
      ...[...boxes, ...cylinders]
        .filter(
          (object) =>
            !(object.collision?.role === "drivable-surface" && top(object) <= point.y + 0.01) &&
            bottom(object) < point.y + 0.3 &&
            top(object) > point.y + 0.01,
        )
        .map((object) => outside(object, point)),
    );
  for (const checkpoint of document.checkpoints) {
    expect(floorAt(checkpoint.recovery.position), checkpoint.id).toBeCloseTo(checkpoint.recovery.position.y, 6);
    expect(clearance(checkpoint.recovery.position), checkpoint.id).toBeGreaterThan(0.5);
    // A recovered kart faces the way its gate is crossed: its nose is its local -z.
    const yaw = (checkpoint.recovery.rotation.y * Math.PI) / 180;
    expect(-Math.sin(yaw) * checkpoint.forward.x - Math.cos(yaw) * checkpoint.forward.z, checkpoint.id).toBeGreaterThan(0.5);
  }
  // A room's four karts start two by two behind the line, inside its ends.
  const { center, forward, halfExtents } = createRaceSessionConfig(document).startGate;
  for (let slot = 0; slot < 4; slot += 1) {
    const start = roomGridStart(document, slot);
    expect(floorAt(start), `grid ${slot + 1}`).toBeCloseTo(start.y, 6);
    expect(clearance(start), `grid ${slot + 1}`).toBeGreaterThan(0.3);
    const dx = start.x - center.x;
    const dz = start.z - center.z;
    expect(dx * forward.x + dz * forward.z, `grid ${slot + 1}`).toBeLessThan(-0.3);
    expect(Math.abs(dx * forward.z - dz * forward.x), `grid ${slot + 1}`).toBeLessThan(halfExtents.x - 0.3);
  }
});

test("lets 53 things come loose, each one body however many parts it has", () => {
  const bodies = getCourseLooseBodies(document);
  expect(bodies).toHaveLength(53);
  // The four chairs carry their backs and legs; nothing else has parts.
  expect(bodies.filter(({ members }) => members.length > 1).map(({ id }) => id)).toEqual(
    [1, 2, 3, 4].map((chair) => `house-chair-${chair}-seat`),
  );
  // The larger clay pots are planted, and stay where they stand.
  const pots = document.objects.filter(({ id }) => /^yard-3-pot-\d+$/.test(id));
  for (const pot of pots) {
    const radius = pot.collision?.shape === "cylinder" ? pot.collision.radius : 0;
    expect(Boolean(pot.loose), pot.id).toBe(radius <= 0.18);
  }
});

test("the ladder leans on the wall from the ground, through neither", () => {
  const object = document.objects.find(({ id }: CourseObject) => id === "lane-ladder")!;
  if (object.visual.shape !== "box") throw new Error("ladder");
  const { position, rotation } = object.transform;
  const { x, y, z } = object.visual.scale;
  const wall = -4.2;
  const corners = [-1, 1].flatMap((sx) =>
    [-1, 1].flatMap((sy) =>
      [-1, 1].map((sz) => {
        const p = rotateByEulerAngles(rotation, { x: (sx * x) / 2, y: (sy * y) / 2, z: (sz * z) / 2 });
        return { y: position.y + p.y, z: position.z + p.z };
      }),
    ),
  );
  const lowest = Math.min(...corners.map((corner) => corner.y));
  const nearest = Math.min(...corners.map((corner) => corner.z));
  expect(lowest).toBeGreaterThanOrEqual(-1e-6);
  expect(lowest).toBeLessThan(0.002);
  expect(nearest).toBeGreaterThanOrEqual(wall - 1e-6);
  expect(nearest).toBeLessThan(wall + 0.002);
  // Leaning 75° to the ground, toward the wall.
  const up = rotateByEulerAngles(rotation, { x: 0, y: 1, z: 0 });
  expect((Math.asin(up.y) * 180) / Math.PI).toBeCloseTo(75, 6);
  expect(up.z).toBeLessThan(0);
});

test("the sprint's stalls stand between the terraces' front doors, each at least 0.7 m clear of a door's centre", () => {
  for (const side of ["north", "south"] as const) {
    const row = `lane-houses-${side}`;
    const terrace = document.objects.find(({ id }: CourseObject) => id === row)!;
    if (terrace.visual.shape !== "box") throw new Error(row);
    const { position, rotation } = terrace.transform;
    // The row's local +x runs east, or west once it is turned 180°.
    const east = Math.round(Math.cos((rotation.y * Math.PI) / 180));
    const doors = planHouseRow(terrace.visual.scale, row).houses.map(
      (house) => position.x + east * (house.start + house.front.door.u),
    );
    const stalls = document.objects.filter(({ id }: CourseObject) => id.startsWith(`lane-stall-${side}-`));
    expect(stalls).toHaveLength(5);
    for (const stall of stalls) {
      if (stall.visual.shape !== "box") throw new Error(stall.id);
      const half = stall.visual.scale.x / 2;
      for (const door of doors) {
        expect(Math.abs(door - stall.transform.position.x) - half, `${stall.id}, door at x ${door.toFixed(2)}`).toBeGreaterThanOrEqual(0.7);
      }
    }
  }
});

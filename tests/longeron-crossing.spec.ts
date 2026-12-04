import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import {
  LONGERON_CROSSING_DOCUMENT,
  serializeCourseDocument,
} from "../src/game/course/course-document";
import { buildLongeronCrossingBlockout } from "../src/game/course/longeron-crossing-blockout";
import { roomGridStart } from "../src/game/room/room-course";

const document = LONGERON_CROSSING_DOCUMENT;
type CourseObject = (typeof document.objects)[number];

test("is the seed its layout builds", () => {
  const seed = readFileSync(
    path.resolve(__dirname, "../src/game/course/longeron-crossing.v13.json"),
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
  /** How far a point is outside a box's footprint, measured in the box's own frame. */
  const outside = ({ collision, transform }: CourseObject, point: { x: number; z: number }) => {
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
  /** Clear space round a point from every solid standing at a kart's height there. */
  const clearance = (point: { x: number; y: number; z: number }) =>
    Math.min(
      ...boxes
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
  for (let slot = 0; slot < 4; slot += 1) {
    const start = roomGridStart(document, slot);
    expect(floorAt({ ...start, y: 0 }), `grid ${slot + 1}`).toBeCloseTo(0, 6);
    expect(clearance({ ...start, y: 0 }), `grid ${slot + 1}`).toBeGreaterThan(0.3);
  }
});

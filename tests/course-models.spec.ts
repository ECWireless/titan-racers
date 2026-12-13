// The modelled objects: their mesh files, and where Longeron Crossing places them.
import { expect, test } from "@playwright/test";

import { growCourseKitGeometry } from "../src/game/course/course-building-kit";
import {
  LONGERON_CROSSING_DOCUMENT,
  rotateByEulerAngles,
  type CourseDocument,
} from "../src/game/course/course-document";
import { COURSE_MODELS, type CourseModel } from "../src/game/course/course-models";
import appleBasket from "../src/game/course/model-meshes/apple-basket.json";
import ladder from "../src/game/course/model-meshes/ladder.json";
import sack from "../src/game/course/model-meshes/sack.json";

const FILES = { sack, "apple-basket": appleBasket, ladder };
const NAMES = Object.keys(COURSE_MODELS) as CourseModel[];
const modelled = (name: CourseModel) =>
  LONGERON_CROSSING_DOCUMENT.objects.find((object) => object.id === `lane-${name}`)!;

test("each model's box and triangles match its mesh file", () => {
  for (const name of NAMES) {
    const file = FILES[name];
    const { size, triangles } = COURSE_MODELS[name];
    expect(file.model, name).toBe(name);
    expect(file.size, name).toEqual([size.x, size.y, size.z]);
    const pieces = Object.values(file.pieces) as Array<{ indices: number[] }>;
    expect(pieces.reduce((sum, piece) => sum + piece.indices.length / 3, 0), name).toBe(file.triangles);
    expect(file.triangles, name).toBe(triangles);
  }
});

test("each placed mesh lies inside its placed box, its triangles facing the way their normals do", () => {
  for (const name of NAMES) {
    const object = modelled(name);
    if (object.visual.shape !== "box") throw new Error(name);
    const document: CourseDocument = { ...LONGERON_CROSSING_DOCUMENT, objects: [object] };
    const kit = growCourseKitGeometry(document, Infinity)!;
    const axes = (["x", "y", "z"] as const).map((axis) =>
      rotateByEulerAngles(object.transform.rotation, { x: 0, y: 0, z: 0, [axis]: 1 }),
    );
    const { position } = object.transform;
    const half = [object.visual.scale.x / 2, object.visual.scale.y / 2, object.visual.scale.z / 2];
    const meshes = [...kit.blocks.flatMap((block) => Object.values(block.meshes)), kit.standIn];
    let vertices = 0;
    for (const { positions, normals, indices } of meshes) {
      // A back face is culled, in the race and in the shadow pass.
      for (let t = 0; t < indices.length; t += 3) {
        const corners = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
        const [a, b, c] = corners.map((i) => [positions[3 * i]!, positions[3 * i + 1]!, positions[3 * i + 2]!]);
        const [u, v] = [[0, 1, 2].map((k) => b![k]! - a![k]!), [0, 1, 2].map((k) => c![k]! - a![k]!)];
        const face = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
        expect(Math.hypot(...face), `${name} triangle ${t / 3}`).toBeGreaterThan(0);
        const along = corners.reduce((sum, i) => sum + face[0]! * normals[3 * i]! + face[1]! * normals[3 * i + 1]! + face[2]! * normals[3 * i + 2]!, 0);
        expect(along, `${name} triangle ${t / 3}`).toBeGreaterThan(0);
      }
      for (let i = 0; i < positions.length; i += 3) {
        const d = { x: positions[i]! - position.x, y: positions[i + 1]! - position.y, z: positions[i + 2]! - position.z };
        axes.forEach((axis, a) => {
          const local = d.x * axis.x + d.y * axis.y + d.z * axis.z;
          expect(Math.abs(local), `${name} axis ${a}`).toBeLessThanOrEqual(half[a]! + 1e-4);
        });
        vertices += 1;
      }
    }
    expect(vertices, name).toBeGreaterThan(0);
    expect(kit.colliders, name).toEqual([]);
  }
});

test("the ladder leans on the wall from the ground, through neither", () => {
  const object = modelled("ladder");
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

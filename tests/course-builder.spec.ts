import { expect, test } from "@playwright/test";
import type { Application, Entity } from "playcanvas";

import {
  buildRoughCourse,
  getCourseFlagsGeometry,
  projectCourseObject,
  type RoughCourseMaterials,
  selectCourseObjectsForBuild,
} from "../src/game/course/build-rough-course";
import { COURSE_FLAG_SIZE } from "../src/game/course/course-visual-policy";
import {
  FALLS_VIEW_PARK_DOCUMENT,
  ROUGH_COURSE_DOCUMENT,
} from "../src/game/course/course-document";
import {
  PHYSICS_GROUP,
  PHYSICS_MASK,
} from "../src/game/physics/collision-groups";

const materials = {} as RoughCourseMaterials;

function findObject(id: string) {
  const object = ROUGH_COURSE_DOCUMENT.objects.find(
    (candidate) => candidate.id === id,
  );

  if (!object) {
    throw new Error(`Missing seed object ${id}`);
  }

  return object;
}

test("projects every seed object without losing authored runtime properties", () => {
  ROUGH_COURSE_DOCUMENT.objects.forEach((object) => {
    const projection = projectCourseObject(object);
    const supportsKart = object.collision?.role === "drivable-surface";

    expect(projection).toEqual({
      availability: object.availability,
      category: object.category,
      collision: object.collision,
      editable: object.editable,
      id: object.id,
      physics: object.collision
        ? {
            friction: object.collision.friction,
            group: supportsKart
              ? PHYSICS_GROUP.drivableSurface
              : PHYSICS_GROUP.solidObstacle,
            mask: supportsKart
              ? PHYSICS_MASK.drivableSurface
              : PHYSICS_MASK.solidObstacle,
            restitution: object.collision.restitution,
            tag: supportsKart ? "drivable-surface" : "obstacle",
          }
        : null,
      transform: object.transform,
      visual: object.visual,
    });
  });
});

test("maps exact box, cylinder, and visual-only branches", () => {
  expect(projectCourseObject(findObject("ground"))).toMatchObject({
    collision: {
      halfExtents: { x: 44, y: 0.05, z: 29.5 },
      offset: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      shape: "box",
    },
    physics: {
      group: PHYSICS_GROUP.drivableSurface,
      mask: PHYSICS_MASK.drivableSurface,
      tag: "drivable-surface",
    },
  });

  expect(projectCourseObject(findObject("obstacle-barrel-a"))).toMatchObject({
    collision: {
      axis: 1,
      height: 0.9,
      offset: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      radius: 0.45,
      shape: "cylinder",
    },
    physics: {
      friction: 0.7,
      group: PHYSICS_GROUP.solidObstacle,
      mask: PHYSICS_MASK.solidObstacle,
      restitution: 0,
      tag: "obstacle",
    },
    visual: {
      material: "obstacleBarrel",
      scale: { x: 0.9, y: 0.9, z: 0.9 },
      shape: "cylinder",
    },
  });

  expect(projectCourseObject(findObject("start-finish-line"))).toMatchObject({
    collision: null,
    physics: null,
    visual: { material: "line", shape: "box" },
  });
});

test("maps arcs to solid obstacles built to size", () => {
  const barrier = FALLS_VIEW_PARK_DOCUMENT.objects.find(
    ({ id }) => id === "tunnel-bend-barrier-outer",
  )!;
  expect(projectCourseObject(barrier)).toMatchObject({
    collision: { role: "solid-obstacle", shape: "arc" },
    physics: {
      friction: 0.7,
      group: PHYSICS_GROUP.solidObstacle,
      mask: PHYSICS_MASK.solidObstacle,
      restitution: 0,
      tag: "obstacle",
    },
    visual: {
      arc: { height: 0.5, innerRadius: 9.25, sweep: 90, width: 0.3 },
      shape: "arc",
    },
  });
});

test("gates collision fixtures without changing standard document order", () => {
  const standardIds = selectCourseObjectsForBuild(
    ROUGH_COURSE_DOCUMENT,
    false,
  ).map((object) => object.id);
  const allIds = selectCourseObjectsForBuild(
    ROUGH_COURSE_DOCUMENT,
    true,
  ).map((object) => object.id);

  expect(standardIds).toEqual(
    ROUGH_COURSE_DOCUMENT.objects
      .filter((object) => object.availability === "standard")
      .map((object) => object.id),
  );
  expect(allIds).toEqual(
    ROUGH_COURSE_DOCUMENT.objects.map((object) => object.id),
  );
  expect(standardIds).not.toContain("collision-response-wall");
  expect(allIds).toContain("collision-response-wall");
});

test("destroys every staged entity when a later course object fails", () => {
  const events: string[] = [];
  const app = {
    root: {
      addChild(entity: Entity) {
        events.push(`attach:${entity.name}`);
      },
    },
  } as unknown as Application;
  let createdCount = 0;

  expect(() =>
    buildRoughCourse(app, {
      createEntity(projection) {
        createdCount += 1;

        if (createdCount === 3) {
          throw new Error("forced mid-build failure");
        }

        events.push(`create:${projection.id}`);
        return {
          destroy() {
            events.push(`destroy:${projection.id}`);
          },
          name: projection.id,
        } as unknown as Entity;
      },
      document: ROUGH_COURSE_DOCUMENT,
      materials,
    }),
  ).toThrow("forced mid-build failure");

  const [first, second] = selectCourseObjectsForBuild(
    ROUGH_COURSE_DOCUMENT,
    false,
  ).map((object) => object.id);
  expect(events).toEqual([
    `create:${first}`,
    `create:${second}`,
    `destroy:${first}`,
    `destroy:${second}`,
  ]);
  expect(events.some((event) => event.startsWith("attach:"))).toBe(false);
});

test("attaches staged entities only after the complete batch succeeds", () => {
  const events: string[] = [];
  const app = {
    root: {
      addChild(entity: Entity) {
        events.push(`attach:${entity.name}`);
      },
    },
  } as unknown as Application;

  const result = buildRoughCourse(app, {
    createEntity(projection) {
      events.push(`create:${projection.id}`);
      return {
        destroy() {
          events.push(`destroy:${projection.id}`);
        },
        name: projection.id,
      } as unknown as Entity;
    },
    document: ROUGH_COURSE_DOCUMENT,
    materials,
  });
  const firstAttachIndex = events.findIndex((event) =>
    event.startsWith("attach:"),
  );

  const built = selectCourseObjectsForBuild(ROUGH_COURSE_DOCUMENT, false);

  expect(result.courseEntities.size).toBe(built.length);
  expect(firstAttachIndex).toBe(built.length);
  expect(events.slice(0, firstAttachIndex)).toEqual(
    built.map((object) => `create:${object.id}`),
  );
  expect(events.some((event) => event.startsWith("destroy:"))).toBe(false);
});

test("lays flags along the world on slabs and along a turned footway's length", () => {
  // A ground slab long in z keeps the world's rows, so a cut grid stays one
  // pavement: its flags' coordinates are world x and z.
  const slab = getCourseFlagsGeometry(
    { position: { x: 10, y: -0.25, z: 4 }, rotation: { x: 0, y: 0, z: 0 } },
    { x: 3, y: 0.5, z: 9 },
    false,
  );
  expect(slab.indices).toHaveLength(36);
  expect(slab.rowUvs[0]).toBeCloseTo(1);
  expect(slab.rowUvs[1]).toBeCloseTo(0);
  for (let vertex = 0; vertex < slab.positions.length / 3; vertex++) {
    expect(slab.uvs[vertex * 2]).toBeCloseTo(10 + slab.positions[vertex * 3]! * 3);
    expect(slab.uvs[vertex * 2 + 1]).toBeCloseTo(4 + slab.positions[vertex * 3 + 2]! * 9);
  }
  // Set in a village's ground, the same slab is its top face, laid the same.
  const top = getCourseFlagsGeometry(
    { position: { x: 10, y: -0.25, z: 4 }, rotation: { x: 0, y: 0, z: 0 } },
    { x: 3, y: 0.5, z: 9 },
    false,
    true,
  );
  expect(top.indices).toHaveLength(6);
  expect(top.positions.filter((_, index) => index % 3 === 1)).toEqual([0.5, 0.5, 0.5, 0.5]);
  expect(top.rowUvs.slice(0, 2)).toEqual(slab.rowUvs.slice(0, 2));
  for (let vertex = 0; vertex < 4; vertex++) {
    expect(top.uvs[vertex * 2]).toBeCloseTo(10 + top.positions[vertex * 3]! * 3);
    expect(top.uvs[vertex * 2 + 1]).toBeCloseTo(4 + top.positions[vertex * 3 + 2]! * 9);
  }
  // A 1.5 m footway, 20 m long in its local z, turned 30°: one face, its rows
  // along its length, and whole flags from its edge.
  const footway = getCourseFlagsGeometry(
    { position: { x: 60, y: 0.002, z: -7.3 }, rotation: { x: 0, y: 30, z: 0 } },
    { x: 1.5, y: 0.004, z: 20 },
    true,
  );
  expect(footway.indices).toHaveLength(6);
  const turn = (30 * Math.PI) / 180;
  expect(footway.rowUvs[0]).toBeCloseTo(Math.sin(turn));
  expect(footway.rowUvs[1]).toBeCloseTo(Math.cos(turn));
  const along = [0, 1, 2, 3].map((vertex) => footway.uvs[vertex * 2]!);
  const across = [0, 1, 2, 3].map((vertex) => footway.uvs[vertex * 2 + 1]!);
  expect(Math.max(...along) - Math.min(...along)).toBeCloseTo(20);
  expect(Math.max(...across) - Math.min(...across)).toBeCloseTo(1.5);
  const edge = Math.min(...across) / COURSE_FLAG_SIZE;
  expect(edge - Math.round(edge)).toBeCloseTo(0);
});

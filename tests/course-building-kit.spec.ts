import { expect, test } from "@playwright/test";

import {
  COURSE_HOUSE_ROW_LIMITS,
  LONGERON_CROSSING_DOCUMENT,
} from "../src/game/course/course-document";
import { getCourseKitGeometry } from "../src/game/course/course-building-kit";
import {
  buildHouseRow,
  buildHouseRowHouse,
  createEmptyKitMeshes,
  KIT_MINERAL_CODE,
  KIT_FINISHES,
  KIT_GRID,
  planHouseRow,
  type KitMeshes,
} from "../src/game/course/course-building-kit-geometry";

// The kit's budget: see PR 8.7 in the implementation plan.
const LANE_TRIANGLES = 25_000;
const HOUSE_TRIANGLES = 1_500;
const STAND_IN_TRIANGLES = 100;
const ROW = { x: 30, y: 5.4, z: 7.2 };

const triangles = (meshes: KitMeshes) =>
  KIT_FINISHES.reduce((sum, finish) => sum + meshes[finish].indices.length / 3, 0);

test("the same seed builds the same row, and another seed another", () => {
  const row = buildHouseRow(ROW, "lane-houses-south");
  expect(buildHouseRow(ROW, "lane-houses-south")).toEqual(row);
  expect(buildHouseRow(ROW, "lane-houses-north").plan.houses).not.toEqual(row.plan.houses);
  for (const finish of KIT_FINISHES) {
    const mesh = row.meshes[finish];
    const corners = mesh.positions.length / 3;
    expect(mesh.normals.length / 3).toBe(corners);
    expect(mesh.colors.length / 4).toBe(corners);
    expect(mesh.uvs.length / 2).toBe(corners);
    expect(mesh.uvs1.length / 2).toBe(corners);
    expect(mesh.indices.every((index) => index < corners)).toBe(true);
    expect(
      [...mesh.positions, ...mesh.normals, ...mesh.colors, ...mesh.uvs, ...mesh.uvs1].every(Number.isFinite),
      finish,
    ).toBe(true);
  }
});

test("houses fill the row on the grid, leaving under a cell of blank wall at its ends", () => {
  for (let cells = 6; cells <= 50; cells++) {
    for (const extra of [0, 0.5, 1.1]) {
      const length = cells * KIT_GRID + extra;
      if (length > 60) continue;
      const plan = planHouseRow({ x: length, y: 5.4, z: 7.2 }, `row-${cells}-${extra}`);
      const widths = plan.houses.map((house) => house.width);
      widths.forEach((width) => expect([3.6, 4.8, 6]).toContain(width));
      const filled = widths.reduce((sum, width) => sum + width, 0);
      expect(length - filled).toBeGreaterThanOrEqual(-1e-6);
      expect(length - filled).toBeLessThan(KIT_GRID);
      // The houses' walls meet end to end, from one end of the row to the other.
      expect(plan.houses[0]!.wall[0]).toBeCloseTo(-length / 2, 6);
      expect(plan.houses.at(-1)!.wall[1]).toBeCloseTo(length / 2, 6);
      plan.houses.slice(1).forEach((house, index) =>
        expect(house.wall[0]).toBeCloseTo(plan.houses[index]!.wall[1], 6),
      );
    }
  }
});

test("no two houses in a 30 m row are alike, and no neighbours share a wash", () => {
  for (let seed = 0; seed < 40; seed++) {
    const { houses } = planHouseRow(ROW, `terrace-${seed}`);
    const looks = houses.map((house) =>
      JSON.stringify([
        house.wash,
        house.width,
        house.doorSide,
        house.front.door.paint,
        house.front.door.newPanel,
        house.front.ground,
        house.front.upstairs,
        house.lamp,
        Boolean(house.repair),
      ]),
    );
    expect(new Set(looks).size, `terrace-${seed}`).toBe(houses.length);
    houses.slice(1).forEach((house, index) =>
      expect(house.wash, `terrace-${seed}`).not.toBe(houses[index]!.wash),
    );
  }
});

test("doors are Steel or Sage about half each, front and back, never three front doors alike in a row", () => {
  const count = { front: 0, back: 0, houses: 0 };
  for (let seed = 0; seed < 100; seed++) {
    const { houses } = planHouseRow(ROW, `doors-${seed}`);
    houses.forEach((house, index) => {
      count.houses += 1;
      if (house.front.door.paint === "sage") count.front += 1;
      if (house.back.door.paint === "sage") count.back += 1;
      if (index >= 2) {
        const run = houses.slice(index - 2, index + 1).map((each) => each.front.door.paint);
        expect(new Set(run).size, `doors-${seed}`).toBe(2);
      }
    });
  }
  for (const sage of [count.front, count.back]) {
    expect(sage / count.houses).toBeGreaterThan(0.4);
    expect(sage / count.houses).toBeLessThan(0.6);
  }
});

test("nothing below 2 m stands more than 0.1 m off the box but the front steps, which alone collide", () => {
  const row = buildHouseRow(ROW, "lane-houses-south");
  const front = ROW.z / 2;
  for (const finish of KIT_FINISHES) {
    const { positions } = row.meshes[finish];
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
      if (y >= 2) continue;
      const outside = Math.max(Math.abs(x) - ROW.x / 2, Math.abs(z) - front, 0);
      // A front step reaches 0.3 m out, and no higher than 0.15 m.
      if (outside > 0.1 + 1e-6) {
        expect(y, `${finish} at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBeLessThanOrEqual(0.15 + 1e-6);
        expect(z).toBeGreaterThan(front);
        expect(z).toBeLessThanOrEqual(front + 0.3 + 1e-6);
      }
    }
  }
  // One step a house, before its front door.
  expect(row.colliders).toHaveLength(row.plan.houses.length);
  row.colliders.forEach(({ center, halfExtents }, index) => {
    const house = row.plan.houses[index]!;
    expect(center[0]).toBeCloseTo(house.start + house.front.door.u, 6);
    expect(center[1] + halfExtents[1]).toBeCloseTo(0.15, 6);
    expect(center[2] - halfExtents[2]).toBeCloseTo(front, 6);
    expect(halfExtents[2] * 2).toBeCloseTo(0.3, 6);
  });
});

test("a row draws every finish, and its stand-in casts", () => {
  const row = buildHouseRow(ROW, "lane-houses-north");
  const codes = new Set<number>();
  const { uvs1 } = row.meshes.mineral;
  for (let i = 0; i < uvs1.length; i += 2) codes.add(Math.floor(uvs1[i]! + 0.0005));
  for (const code of [KIT_MINERAL_CODE.stuccoFront, KIT_MINERAL_CODE.stucco, KIT_MINERAL_CODE.tiles, KIT_MINERAL_CODE.tar, KIT_MINERAL_CODE.concrete]) {
    expect(codes, `finish ${code}`).toContain(code);
  }
  expect(row.meshes.coat.indices.length).toBeGreaterThan(0);
  expect(row.meshes.window.indices.length).toBeGreaterThan(0);
  expect(row.standIn.indices.length).toBeGreaterThan(0);
  expect(row.standIn.positions.length).toBe(row.standIn.normals.length);
});

test("at the smallest size allowed, every window sits inside its wall", () => {
  const { depth, eaves, length } = {
    depth: COURSE_HOUSE_ROW_LIMITS.depth.min,
    eaves: COURSE_HOUSE_ROW_LIMITS.eaves.min,
    length: COURSE_HOUSE_ROW_LIMITS.length.min,
  };
  // The walls stop at the soffit, 0.25 m under the eaves; a gable rises
  // from there at the roof's 36°.
  const soffit = eaves - 0.25;
  const half = depth / 2;
  for (let seed = 0; seed < 20; seed++) {
    const { meshes } = buildHouseRow({ x: length, y: eaves, z: depth }, `small-${seed}`);
    const { normals, positions } = meshes.window;
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
      if (Math.abs(normals[i + 2]!) > 0.9) {
        // A front or back window.
        expect(y, `small-${seed}`).toBeLessThanOrEqual(soffit - 0.05);
        expect(Math.abs(x)).toBeLessThanOrEqual(length / 2);
      } else {
        // A gable window, under the roof's edge.
        expect(y, `small-${seed}`).toBeLessThanOrEqual(soffit + (half - Math.abs(z)) * Math.tan((36 * Math.PI) / 180));
        expect(Math.abs(z)).toBeLessThan(half);
      }
    }
  }
});

test("rows stand in the course turned by their yaw: the south row's steps face the lane", () => {
  const kit = getCourseKitGeometry(LONGERON_CROSSING_DOCUMENT);
  for (const id of ["lane-houses-north", "lane-houses-south"]) {
    const object = LONGERON_CROSSING_DOCUMENT.objects.find((each) => each.id === id)!;
    const steps = kit.colliders.filter((collider) => collider.id === id);
    expect(steps.length).toBeGreaterThan(0);
    const { z } = object.transform.position;
    // 3.6 m from the row's centre to its front, and half a step's depth.
    const facing = z - Math.sign(z) * (3.6 + 0.15);
    for (const step of steps) {
      expect(step.position[2], id).toBeCloseTo(facing, 6);
      expect(step.position[1]).toBeCloseTo(0.075, 6);
    }
  }
});

test("Market Lane's rows keep to the triangle budget, in one block", () => {
  const kit = getCourseKitGeometry(LONGERON_CROSSING_DOCUMENT);
  const lane = kit.blocks.reduce((sum, block) => sum + triangles(block.meshes), 0);
  const standIn = kit.standIn.indices.length / 3;
  const rows = LONGERON_CROSSING_DOCUMENT.objects.filter((object) => object.kit === "house-row");
  expect(rows.map((row) => row.id).sort()).toEqual(["lane-houses-north", "lane-houses-south"]);
  expect(lane).toBeLessThan(LANE_TRIANGLES);
  expect(standIn).toBeLessThan(STAND_IN_TRIANGLES * rows.length);
  // Both sides of the lane in one street block: three draws.
  expect(kit.blocks).toHaveLength(1);
  for (const object of rows) {
    if (object.visual.shape !== "box") continue;
    const row = buildHouseRow(object.visual.scale, object.id);
    expect(row.standIn.indices.length / 3).toBeLessThan(STAND_IN_TRIANGLES);
    row.plan.houses.forEach((_, index) => {
      const house = createEmptyKitMeshes();
      buildHouseRowHouse(row.plan, index, house, []);
      expect(triangles(house)).toBeLessThan(HOUSE_TRIANGLES);
    });
  }
  console.log(
    `Market Lane: ${lane} triangles in the main view (${kit.blocks.length} block${kit.blocks.length === 1 ? "" : "s"}), stand-in ${standIn}`,
  );
});

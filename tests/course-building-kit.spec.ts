import { expect, test } from "@playwright/test";

import {
  COURSE_BUILDING_KIT_LIMITS,
  estimateCourseBuildingKitTriangles,
  LONGERON_CROSSING_DOCUMENT,
  type CourseBuildingKit,
} from "../src/game/course/course-document";
import { getCourseStallAwnings, growCourseKitGeometry } from "../src/game/course/course-building-kit";
import {
  buildHouseRowHouse,
  buildHouseRowShell,
  createEmptyKitMeshes,
  createEmptyKitShadow,
  DOOR,
  KIT_DIAL_SUN,
  KIT_GILT,
  KIT_MINERAL_CODE,
  KIT_FINISHES,
  KIT_GRID,
  planHouseRow,
  type KitCollider,
  type KitMeshData,
  type KitMeshes,
} from "../src/game/course/course-building-kit-geometry";
import {
  buildHall,
  buildLeanTo,
  buildMarketStall,
  buildTurret,
  buildWorkshop,
  KIT_PRODUCE,
  LEAN_FRONT,
  planHall,
  planLeanTo,
  planMarketStall,
  planTurret,
  planWorkshop,
  TURRET_HAND,
  TURRET_HAND_ANGLE,
  TURRET_STRING,
  type KitPiece,
  type LeanToFrontThing,
} from "../src/game/course/course-building-kit-pieces";

// The kit's budget: see PR 8.7 in the implementation plan.
const LANE_TRIANGLES = 25_000;
const HOUSE_TRIANGLES = 1_500;
const STAND_IN_TRIANGLES = 100;
const ROW = { x: 30, y: 5.4, z: 7.2 };

/** A whole house row from its box's size and a seed, as the course grows it house by house. */
function buildHouseRow(size: { x: number; y: number; z: number }, seed: string) {
  const plan = planHouseRow(size, seed);
  const meshes = createEmptyKitMeshes();
  const colliders: KitCollider[] = [];
  const standIn = createEmptyKitShadow();
  plan.houses.forEach((_, index) => buildHouseRowHouse(plan, index, meshes, colliders));
  buildHouseRowShell(plan, meshes, standIn);
  return { plan, meshes, colliders, standIn };
}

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
  for (const code of [KIT_MINERAL_CODE.stucco, KIT_MINERAL_CODE.tiles, KIT_MINERAL_CODE.tar, KIT_MINERAL_CODE.concrete]) {
    expect(codes, `finish ${code}`).toContain(code);
  }
  expect(row.meshes.coat.indices.length).toBeGreaterThan(0);
  expect(row.meshes.window.indices.length).toBeGreaterThan(0);
  expect(row.standIn.indices.length).toBeGreaterThan(0);
  expect(row.standIn.positions.length).toBe(row.standIn.normals.length);
});

test("at the smallest size allowed, every window sits inside its wall", () => {
  const { depth, eaves, length } = {
    depth: COURSE_BUILDING_KIT_LIMITS["house-row"].z.min,
    eaves: COURSE_BUILDING_KIT_LIMITS["house-row"].y.min,
    length: COURSE_BUILDING_KIT_LIMITS["house-row"].x.min,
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
  const kit = growCourseKitGeometry(LONGERON_CROSSING_DOCUMENT, Infinity)!;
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

test("Market Lane's rows, stalls, and modelled objects keep to the triangle budget, in at most two blocks", () => {
  const kit = growCourseKitGeometry(LONGERON_CROSSING_DOCUMENT, Infinity)!;
  const lane = kit.blocks.reduce((sum, block) => sum + triangles(block.meshes), 0);
  const standIn = kit.standIn.indices.length / 3;
  const rows = LONGERON_CROSSING_DOCUMENT.objects.filter((object) => object.kit === "house-row");
  const stalls = LONGERON_CROSSING_DOCUMENT.objects.filter((object) => object.kit === "market-stall");
  expect(rows.map((row) => row.id).sort()).toEqual(["lane-houses-north", "lane-houses-south"]);
  // The modelled objects by the start each cast by a stand-in of at most 160 triangles.
  const models = LONGERON_CROSSING_DOCUMENT.objects.filter((object) => object.model);
  expect(stalls).toHaveLength(16);
  expect(models).toHaveLength(3);
  expect(lane).toBeLessThan(LANE_TRIANGLES);
  expect(standIn).toBeLessThan(STAND_IN_TRIANGLES * rows.length + 20 * stalls.length + 160 * models.length);
  // The lane's east end falls in the next street block: at most five draws.
  const draws = kit.blocks.reduce(
    (sum, block) => sum + KIT_FINISHES.filter((finish) => block.meshes[finish].indices.length > 0).length,
    0,
  );
  expect(kit.blocks.length).toBeLessThanOrEqual(2);
  expect(draws).toBeLessThanOrEqual(5);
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
    `Market Lane: ${lane} triangles in the main view (${kit.blocks.length} blocks, ${draws} draws), stand-in ${standIn}`,
  );
});

// The smaller pieces, each at the size its limit is set for.
type Size = { x: number; y: number; z: number };
type SmallKit = Exclude<CourseBuildingKit, "house-row">;
const PIECES: Array<{
  kit: SmallKit;
  size: Size;
  limit: number;
  build: (size: Size, id: string) => KitPiece;
  /** The piece's costliest plans at a size: every choice its planner can make, at its worst. */
  worst: (size: Size, id: string) => KitPiece[];
}> = [
  { kit: "workshop", size: { x: 14.4, y: 3, z: 7.2 }, limit: 4_000,
    build: (size, id) => buildWorkshop(planWorkshop(size, id)),
    worst: (size, id) => {
      // A door bay first for the lamp, then every bay the costliest of each
      // kind (or every other bay), with a window in every back bay or a vent in
      // every one.
      const plans = [];
      for (const kind of ["doors", "window", "blank"] as const) {
        for (const [backWindow, alternate] of [[true, false], [false, false], [true, true], [false, true]] as const) {
          const plan = planWorkshop(size, id);
          plan.bays = plan.bays.map((_, k) => (k === 0 || (alternate && k % 2 === 0) ? "doors" : kind));
          const leaf = plan.leaves.find((leaves) => leaves.length > 0)![0]!;
          plan.leaves = plan.bays.map((bay) => (bay === "doors" ? [leaf, leaf] : []));
          plan.backWindows = plan.bays.map(() => backWindow);
          plan.vents = { front: plan.bays.map((bay) => bay !== "doors"), back: plan.bays.map(() => !backWindow) };
          plan.lamp = { bay: 0, side: 1 };
          plans.push(buildWorkshop(plan));
        }
      }
      return plans;
    } },
  { kit: "hall", size: { x: 15.4, y: 0.15, z: 10.6 }, limit: 3_000,
    build: (size, id) => buildHall(planHall(size, id)),
    worst: (size, id) => [buildHall(planHall(size, id))] },
  { kit: "turret", size: { x: 2.6, y: 13, z: 2.6 }, limit: 3_000,
    build: (size, id) => buildTurret(planTurret(size, id)),
    worst: (size, id) => [buildTurret(planTurret(size, id))] },
  { kit: "lean-to", size: { x: 4.8, y: 2.7, z: 3.6 }, limit: 3_000,
    build: (size, id) => buildLeanTo(planLeanTo(size, id)),
    worst: (size, id) => {
      // Seven panelled doors; the front two tall pallet stacks, then the
      // narrowest, tallest board stacks, crates three high in what is left.
      const plan = planLeanTo(size, id);
      plan.doors = Array.from({ length: 7 }, (_, k) => ({ ...plan.doors[0]!, panels: true, shift: k * 0.01 }));
      const front: LeanToFrontThing[] = [];
      let u = 0.05;
      const end = size.x - 0.05;
      while (end - u > 0.2) {
        const room = end - u;
        const thing: LeanToFrontThing = front.length < 2 && room >= 1.2
          ? { kind: "pallets", u0: u, u1: u + 1.2, count: 7 }
          : room >= 1.2
            ? { kind: "boards", u0: u, u1: u + 1.2, layers: 7, color: plan.wood }
            : { kind: "crates", u0: u, u1: u + Math.min(room, 0.45), stack: 3, tone: 1 };
        front.push(thing);
        u = thing.u1 + 0.03;
      }
      plan.front = front;
      return [buildLeanTo(plan)];
    } },
  { kit: "market-stall", size: { x: 2.4, y: 0.78, z: 1.2 }, limit: 600,
    build: (size, id) => buildMarketStall(planMarketStall(size, id)),
    worst: (size, id) => {
      // Scalloped, four humps, either support, and the counter's length
      // filled at the closest spacing: two to four display crates (or two
      // sacks' places shown, when a plan has no crates), their kinds
      // stepping by one or two from any first, then sacks open or closed,
      // or crates.
      const plans = [];
      const rests = [
        { kind: "sack" as const, open: null },
        { kind: "sack" as const, open: "apples" as const },
        { kind: "sack" as const, open: "grain" as const },
        { kind: "crate" as const, open: null },
      ];
      for (const supports of ["trestles", "crates"] as const) {
        for (const [shownWidth, most] of [[0.52, 4], [0.42, 2]] as const) {
          for (let shown = 2; shown <= most; shown++) {
            for (const step of [1, 2]) {
              for (const [first] of KIT_PRODUCE.entries()) {
                for (const rest of rests) {
                  const plan = planMarketStall(size, id, "stripes");
                  plan.scalloped = true;
                  plan.supports = supports;
                  plan.humps = Array.from({ length: 4 }, (_, k) => ({ u: 0.2 + k * 0.2, w: 0.5, height: 0.15, radius: 0.3 }));
                  plan.goods = [];
                  for (let u = 0.1; u < size.x - 0.5; ) {
                    const display = plan.goods.length < shown;
                    const { kind, open } = display ? { kind: "display" as const, open: null } : rest;
                    const width = display ? shownWidth : kind === "sack" ? 0.42 : 0.52;
                    if (u + width > size.x - 0.08) break;
                    const produce = KIT_PRODUCE[(first + plan.goods.length * step) % KIT_PRODUCE.length]!;
                    plan.goods.push({ kind, u0: u, u1: u + width, produce, tall: true, open, tone: 1 });
                    u += width + 0.03;
                  }
                  plans.push(buildMarketStall(plan));
                }
              }
            }
          }
        }
      }
      return plans;
    } },
];
const limitsOf = (kit: SmallKit) => {
  const { x, y, z } = COURSE_BUILDING_KIT_LIMITS[kit];
  return [x, y, z] as const;
};
/** A piece's box at the corners of its limits. */
function cornersOf(kit: SmallKit): Size[] {
  const [x, y, z] = limitsOf(kit);
  return [x.min, x.max].flatMap((width) =>
    [y.min, y.max].flatMap((height) =>
      (kit === "turret" ? [width] : [z.min, z.max]).map((depth) => ({ x: width, y: height, z: depth })),
    ),
  );
}

/** Sizes across a piece's limits, from its smallest to its largest. */
function sizesWithin({ kit }: (typeof PIECES)[number]) {
  const [x, y, z] = limitsOf(kit);
  return [0, 0.25, 0.5, 0.75, 1].map((t, k): Size => {
    const along = (range: { min: number; max: number }, shift: number) =>
      range.min + (range.max - range.min) * ((t + shift) % 1.0001);
    const width = along(x, 0);
    return { x: width, y: along(y, k * 0.37), z: kit === "turret" ? width : along(z, k * 0.61) };
  });
}

test("each smaller piece: the same seed builds it the same, another seed differently, in every finish it needs", () => {
  for (const piece of PIECES) {
    const built = piece.build(piece.size, `${piece.kit}-a`);
    expect(piece.build(piece.size, `${piece.kit}-a`), piece.kit).toEqual(built);
    expect(piece.build(piece.size, `${piece.kit}-b`).meshes, piece.kit).not.toEqual(built.meshes);
    expect(built.meshes.mineral.indices.length, piece.kit).toBeGreaterThan(0);
    expect(built.standIn.indices.length, piece.kit).toBeGreaterThan(0);
    expect(built.standIn.positions.length).toBe(built.standIn.normals.length);
    for (const finish of KIT_FINISHES) {
      const mesh = built.meshes[finish];
      const corners = mesh.positions.length / 3;
      expect(mesh.colors.length / 4).toBe(corners);
      expect(mesh.uvs1.length / 2).toBe(corners);
      expect(mesh.indices.every((index) => index < corners)).toBe(true);
      expect([...mesh.positions, ...mesh.normals, ...mesh.colors, ...mesh.uvs, ...mesh.uvs1].every(Number.isFinite), piece.kit).toBe(true);
    }
  }
  // Timber and cloth are mineral finishes: a stall is drawn in that one material.
  const stall = PIECES.find(({ kit }) => kit === "market-stall")!.build({ x: 2.4, y: 0.78, z: 1.2 }, "stall");
  const codes = new Set<number>();
  for (let i = 0; i < stall.meshes.mineral.uvs1.length; i += 2) codes.add(Math.floor(stall.meshes.mineral.uvs1[i]! + 0.0005));
  expect([...codes].sort()).toEqual([KIT_MINERAL_CODE.timber, KIT_MINERAL_CODE.cloth].sort());
});

test("each smaller piece keeps under its triangle limit, and its costliest plans under its estimate at every corner of its limits", () => {
  for (const piece of PIECES) {
    const built = piece.build(piece.size, piece.kit);
    expect(triangles(built.meshes), piece.kit).toBeLessThan(piece.limit);
    const report: string[] = [];
    // At the corners, and along its length in 0.1 m steps at its largest.
    const [x, y, z] = limitsOf(piece.kit);
    const steps = Array.from({ length: Math.round((x.max - x.min) / 0.1) + 1 }, (_, k): Size => {
      const width = Math.min(x.max, x.min + k * 0.1);
      return { x: width, y: y.max, z: piece.kit === "turret" ? width : z.max };
    });
    // A stall's estimate is tightest just where another sack fits along its counter.
    if (piece.kit === "market-stall") steps.push(...[1.95, 2.4, 2.85, 3.3].map((width): Size => ({ x: width, y: y.max, z: z.max })));
    for (const size of [...cornersOf(piece.kit), ...steps]) {
      const estimate = estimateCourseBuildingKitTriangles(piece.kit, size);
      const worst = Math.max(...piece.worst(size, piece.kit).map((each) => triangles(each.meshes)));
      expect(worst, `${piece.kit} ${JSON.stringify(size)}`).toBeLessThanOrEqual(estimate);
      if (!steps.includes(size)) report.push(`${size.x}×${size.y}×${size.z}: ${worst}/${estimate}`);
    }
    // And the planner's own choices, across its sizes, under the estimate too.
    for (const [index, size] of sizesWithin(piece).entries()) {
      for (let seed = 0; seed < 8; seed++) {
        const count = triangles(piece.build(size, `${piece.kit}-${index}-${seed}`).meshes);
        expect(count, `${piece.kit} ${JSON.stringify(size)}`).toBeLessThanOrEqual(estimateCourseBuildingKitTriangles(piece.kit, size));
      }
    }
    console.log(
      `${piece.kit} at ${piece.size.x} × ${piece.size.y} × ${piece.size.z} m: ${triangles(built.meshes)} triangles, stand-in ${built.standIn.indices.length / 3}; worst/estimate ${report.join(", ")}`,
    );
  }
});

/** Turrets from the shortest to the tallest, at the narrowest and the widest. */
const TURRETS = [2.4, 2.6, 3].flatMap((x) => [7, 10, 13].map((y): Size => ({ x, y, z: x })));

test("a turret's dial is centred in its stage, clear of the plinth, the string courses, the posts, and the door", () => {
  for (const size of TURRETS) {
    const at = JSON.stringify(size);
    const plan = planTurret(size, "turret");
    const { shaft, strings, clock, dial, bezel, belfry, soffit } = plan.stages;
    expect(clock, at).toBeCloseTo((strings[0] + TURRET_STRING + strings[1]) / 2, 6);
    expect(clock - bezel - (strings[0] + TURRET_STRING), at).toBeGreaterThan(0.05);
    expect(strings[1] - (clock + bezel), at).toBeGreaterThan(0.05);
    expect(shaft - bezel, at).toBeGreaterThan(0.15);
    expect(strings[0], at).toBeGreaterThan(DOOR.height);
    expect(soffit - belfry, at).toBeGreaterThanOrEqual(0.8 - 1e-6);
    // About 60% of the shaft's width where there is room, and a good size even where there is not.
    if (size.y >= 10) expect(dial / shaft, at).toBeCloseTo(0.6, 6);
    expect(dial, at).toBeGreaterThan(0.5);
    // As built, on the front and the back.
    const { positions, uvs1 } = buildTurret(plan).meshes.mineral;
    for (const face of [1, -1]) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i < positions.length; i += 3) {
        if (Math.floor(uvs1[(i / 3) * 2]!) !== KIT_MINERAL_CODE.dial || positions[i + 2]! * face < 0) continue;
        xs.push(positions[i]!);
        ys.push(positions[i + 1]!);
        // The painted hand's shadow lies under the real hand.
        expect(uvs1[(i / 3) * 2 + 1], at).toBeCloseTo(TURRET_HAND_ANGLE, 6);
      }
      expect((Math.min(...xs) + Math.max(...xs)) / 2, at).toBeCloseTo(0, 6);
      expect((Math.min(...ys) + Math.max(...ys)) / 2, at).toBeCloseTo(clock, 6);
      expect((Math.max(...ys) - Math.min(...ys)) / 2, at).toBeCloseTo(dial, 6);
    }
  }
});

test("a turret's one hand stands just past upright, clockwise as you face it, on both dials and clear of them", () => {
  expect((TURRET_HAND_ANGLE * 180) / Math.PI).toBeGreaterThanOrEqual(11);
  expect((TURRET_HAND_ANGLE * 180) / Math.PI).toBeLessThanOrEqual(14);
  // It passes the painted sun with a gap at least as wide as its blade there.
  const [sin, cos] = [Math.sin(TURRET_HAND_ANGLE), Math.cos(TURRET_HAND_ANGLE)];
  const outline = [1, -1].flatMap((side) => TURRET_HAND.map(([along, half]): [number, number] => [sin * along + cos * side * half, cos * along - sin * side * half]));
  let gap = Infinity;
  for (let k = 0; k + 1 < outline.length; k++) {
    if (k + 1 === TURRET_HAND.length) continue;
    const [a, b] = [outline[k]!, outline[k + 1]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((0 - a[0]) * dx + (KIT_DIAL_SUN.at - a[1]) * dy) / (dx * dx + dy * dy)));
    gap = Math.min(gap, Math.hypot(a[0] + t * dx, a[1] + t * dy - KIT_DIAL_SUN.at) - KIT_DIAL_SUN.reach);
  }
  const passing = KIT_DIAL_SUN.at / cos;
  const index = TURRET_HAND.findIndex(([along]) => along > passing);
  const [[a0, h0], [a1, h1]] = [TURRET_HAND[index - 1]!, TURRET_HAND[index]!];
  expect(gap).toBeGreaterThanOrEqual(2 * (h0 + ((h1 - h0) * (passing - a0)) / (a1 - a0)));
  for (const size of TURRETS) {
    const plan = planTurret(size, "turret");
    const { shaft, clock, dial } = plan.stages;
    const built = buildTurret(plan).meshes;
    const { positions, colors } = built.coat;
    for (const face of [1, -1]) {
      // The dial plate, off the boards.
      let plate = 0;
      for (let i = 0; i < built.mineral.positions.length; i += 3) {
        if (Math.floor(built.mineral.uvs1[(i / 3) * 2]!) !== KIT_MINERAL_CODE.dial || built.mineral.positions[i + 2]! * face < 0) continue;
        plate = built.mineral.positions[i + 2]! * face - shaft;
      }
      let tip = { reach: 0, x: 0, y: 0 };
      let blade = Infinity;
      for (let i = 0; i < positions.length; i += 3) {
        const color = colors.slice((i / 3) * 4, (i / 3) * 4 + 3);
        if (color.some((value, k) => value !== KIT_GILT[k]) || positions[i + 2]! * face < 0) continue;
        // Facing the back's dial, your right is the turret's −x.
        const [x, y] = [positions[i]! * face, positions[i + 1]! - clock];
        const reach = Math.hypot(x, y);
        if (reach > tip.reach) tip = { reach, x, y };
        // The blade, beyond its hub's boss.
        if (reach > 0.2 * dial) blade = Math.min(blade, positions[i + 2]! * face - shaft - plate);
      }
      expect(Math.atan2(tip.x, tip.y), JSON.stringify(size)).toBeCloseTo(TURRET_HAND_ANGLE, 6);
      // Its tip reaches into the chapter ring, its blade a centimetre and more in front of the plate.
      expect(tip.reach / dial).toBeGreaterThan(0.813);
      expect(tip.reach / dial).toBeLessThan(0.943);
      expect(plate).toBeGreaterThan(0.02);
      expect(blade).toBeGreaterThan(0.01);
    }
  }
});

/** Triangles wound against, or square to, any of their corners' normals; triangles with no area have no winding. */
function misWound(mesh: Pick<KitMeshData, "positions" | "normals" | "indices">) {
  const { positions: p, normals: n, indices } = mesh;
  const corner = (i: number) => [p[3 * i]!, p[3 * i + 1]!, p[3 * i + 2]!];
  let count = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!].map(corner) as [number[], number[], number[]];
    const [u, v] = [[0, 1, 2].map((k) => b[k]! - a[k]!), [0, 1, 2].map((k) => c[k]! - a[k]!)];
    const w = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const length = Math.hypot(...w);
    if (length < 1e-9) continue;
    const square = [0, 1, 2].some((k) => {
      const i = indices[t + k]!;
      return (w[0]! * n[3 * i]! + w[1]! * n[3 * i + 1]! + w[2]! * n[3 * i + 2]!) / length < 0.05;
    });
    if (square) count++;
  }
  return count;
}

test("a turret's every triangle faces the way its normals do, at sizes where float noise once turned its tiles' lips", () => {
  for (const size of [...TURRETS, { x: 2.45, y: 9.8, z: 2.45 }, { x: 2.84, y: 8.9, z: 2.84 }, { x: 2.99, y: 10.1, z: 2.99 }]) {
    const { meshes } = buildTurret(planTurret(size, "turret"));
    for (const finish of KIT_FINISHES) expect(misWound(meshes[finish]), `${finish} ${JSON.stringify(size)}`).toBe(0);
  }
});

test("every other piece's triangles face the way their normals do too, its shadow stand-in's as well", () => {
  for (const id of ["a", "b", "c"]) {
    const built: Array<[string, KitPiece]> = [
      ["house row", buildHouseRow(ROW, `row-${id}`)],
      ...PIECES.map((piece): [string, KitPiece] => [piece.kit, piece.build(piece.size, `${piece.kit}-${id}`)]),
    ];
    for (const [kit, { meshes, standIn }] of built) {
      for (const finish of KIT_FINISHES) expect(misWound(meshes[finish]), `${kit} ${finish} ${id}`).toBe(0);
      // The shadow pass culls back faces.
      expect(misWound(standIn), `${kit} stand-in ${id}`).toBe(0);
    }
  }
});

test("a turret keeps inside its box but its cap, whose eaves overhang the boards by a quarter of a metre", () => {
  for (const size of TURRETS) {
    const plan = planTurret(size, "turret");
    const { shaft, soffit } = plan.stages;
    const { meshes } = buildTurret(plan);
    let [low, high, body, eaves] = [Infinity, 0, 0, 0];
    for (const finish of KIT_FINISHES) {
      const { positions } = meshes[finish];
      for (let i = 0; i < positions.length; i += 3) {
        const out = Math.max(Math.abs(positions[i]!), Math.abs(positions[i + 2]!));
        const y = positions[i + 1]!;
        low = Math.min(low, y);
        high = Math.max(high, y);
        if (y < soffit - 0.05) body = Math.max(body, out);
        eaves = Math.max(eaves, out);
      }
    }
    expect(low, JSON.stringify(size)).toBeGreaterThanOrEqual(-1e-6);
    expect(high, JSON.stringify(size)).toBeCloseTo(size.y, 6);
    expect(body, JSON.stringify(size)).toBeLessThanOrEqual(size.x / 2 + 1e-6);
    expect(eaves - shaft).toBeGreaterThan(0.24);
    expect(eaves - shaft).toBeLessThan(0.33);
  }
});

test("a lean-to's front is lined wall to wall: no gap a kart could slip through, at every size", () => {
  // Kart 0.34 m wide: along the front, between the posts, something within
  // 0.25 m of the front plane and below 1 m, with no gap over 0.3 m.
  const corners = cornersOf("lean-to");
  for (const size of corners) {
    for (let seed = 0; seed < 40; seed++) {
      const id = `front-${seed}`;
      const plan = planLeanTo(size, id);
      const { meshes } = buildLeanTo(plan);
      const hx = size.x / 2;
      const hz = size.z / 2;
      const spans: Array<[number, number]> = [];
      for (const thing of plan.front) spans.push([thing.u0 - hx, thing.u1 - hx]);
      // Check against the built triangles: each span's mesh reaches the front.
      const { positions } = meshes.mineral;
      for (const [a, b] of spans) {
        let reach = -Infinity;
        for (let i = 0; i < positions.length; i += 3) {
          const [x, y, z] = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
          if (y < 1 && x >= a - 0.001 && x <= b + 0.001 && z < hz - 0.05) reach = Math.max(reach, z);
        }
        expect(hz - reach, `${id} ${JSON.stringify(size)} at ${a.toFixed(2)}`).toBeLessThanOrEqual(0.25);
      }
      // Between the posts (0.08 m in, 0.08 thick), no gap over 0.3 m.
      const edges = [-hx + 0.12, ...spans.flat(), hx - 0.12];
      for (let k = 0; k + 1 < edges.length; k += 2) {
        expect(edges[k + 1]! - edges[k]!, `${id} ${JSON.stringify(size)} gap at ${edges[k]!.toFixed(2)}`).toBeLessThanOrEqual(0.3);
      }
      expect(LEAN_FRONT).toBeLessThan(0.25);
    }
  }
});

test("nothing of a smaller piece below 2 m stands more than 0.1 m off its box, but a stall's awning over the lane", () => {
  for (const piece of PIECES) {
    for (const [index, size] of sizesWithin(piece).entries()) {
      for (let seed = 0; seed < 6; seed++) {
        const { meshes } = piece.build(size, `${piece.kit}-${index}-${seed}`);
        let worst = { outside: 0, at: "" };
        for (const finish of KIT_FINISHES) {
          const { positions } = meshes[finish];
          for (let i = 0; i < positions.length; i += 3) {
            const [x, y, z] = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
            if (y >= 2) continue;
            // The awning reaches 0.6 m out over the lane, its valance no lower than 1.5 m.
            if (piece.kit === "market-stall" && y >= 1.5 && z > 0) continue;
            const outside = Math.max(Math.abs(x) - size.x / 2, Math.abs(z) - size.z / 2, 0);
            if (outside > worst.outside) worst = { outside, at: `${finish} at ${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}` };
          }
        }
        expect(worst.outside, `${piece.kit} ${worst.at}`).toBeLessThanOrEqual(0.1 + 1e-6);
      }
    }
  }
});

test("a stall's goods stay inside its box, and two to four crates show their produce to the lane", () => {
  const stall = PIECES.find(({ kit }) => kit === "market-stall")!;
  const kinds = new Set<string>();
  for (const size of cornersOf("market-stall")) {
    const plans = [
      ...stall.worst(size, "goods"),
      ...Array.from({ length: 12 }, (_, k) => buildMarketStall(planMarketStall(size, `goods-${k}`))),
    ];
    for (const { meshes } of plans) {
      // Under the counter's cloth (which hangs no lower than 0.37 m), and
      // the real fruit, jars, and bottles wherever they are.
      let proud = 0;
      for (const finish of ["mineral", "coat"] as const) {
        const { positions } = meshes[finish];
        for (let i = 0; i < positions.length; i += 3) {
          if (finish === "mineral" && positions[i + 1]! >= 0.37) continue;
          if (finish === "coat" && positions[i + 1]! >= 1.5) continue;
          proud = Math.max(proud, positions[i + 2]! - size.z / 2, Math.abs(positions[i]!) - size.x / 2);
        }
      }
      expect(proud, JSON.stringify(size)).toBeLessThanOrEqual(0.005);
    }
    for (let k = 0; k < 12; k++) {
      const { goods } = planMarketStall(size, `goods-${k}`);
      const shown = goods.filter((good) => good.kind === "display");
      expect(shown.length).toBeGreaterThanOrEqual(Math.min(2, goods.length));
      expect(shown.length).toBeLessThanOrEqual(4);
      shown.forEach((good, i) => {
        kinds.add(good.produce);
        if (i > 0) expect(good.produce).not.toBe(shown[i - 1]!.produce);
      });
    }
  }
  expect([...kinds].sort()).toEqual([...KIT_PRODUCE].sort());
});

test("no two stalls are alike, and neighbours on Market Lane never share an awning", () => {
  const size = { x: 2.4, y: 0.78, z: 1.2 };
  const looks = new Set(
    Array.from({ length: 16 }, (_, k) => JSON.stringify(buildMarketStall(planMarketStall(size, `stall-${k}`)).meshes.mineral.positions)),
  );
  expect(looks.size).toBe(16);
  // The counter's cloth is never the awning's.
  for (let k = 0; k < 40; k++) {
    const plan = planMarketStall(size, `stall-${k}`);
    expect(plan.counter.kind, `stall-${k}`).not.toBe(plan.awning);
  }
  // On the course, each stall's awning differs from its neighbours' either side.
  const stalls = LONGERON_CROSSING_DOCUMENT.objects.filter((object) => object.kit === "market-stall");
  const awnings = getCourseStallAwnings(LONGERON_CROSSING_DOCUMENT);
  for (const stall of stalls) {
    for (const other of stalls) {
      if (other === stall) continue;
      const apart = Math.hypot(
        other.transform.position.x - stall.transform.position.x,
        other.transform.position.z - stall.transform.position.z,
      );
      if (apart < 3.5) expect(awnings.get(other.id), `${stall.id} and ${other.id}`).not.toBe(awnings.get(stall.id));
    }
  }
});

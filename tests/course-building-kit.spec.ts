import { expect, test } from "@playwright/test";

import {
  COURSE_BUILDING_KIT_LIMITS,
  estimateCourseBuildingKitTriangles,
  LONGERON_CROSSING_DOCUMENT,
  type CourseBuildingKit,
} from "../src/game/course/course-document";
import { KIT_PASSAGE } from "../src/game/course/course-building-kit-passage";
import { loadCourseModelMeshes } from "../src/game/course/course-model-meshes";
import { MARKET_STALL_GOODS } from "../src/game/course/course-models";
import { KIT_TILE_LAPS } from "../src/game/course/course-building-kit-materials";
import {
  getCourseCottageNeighbors,
  getCourseCottageRows,
  getCourseStallAwnings,
  getWorkshopBackDecks,
  growCourseKitGeometry,
} from "../src/game/course/course-building-kit";
import {
  buildCottage,
  getCottageLayout,
  KIT_COTTAGE,
  KIT_OPEN_COTTAGE,
  planCottage,
  type CottageKind,
} from "../src/game/course/course-building-kit-cottage";
import {
  buildHouseRowHouse,
  buildHouseRowShell,
  createEmptyKitMeshes,
  createEmptyKitShadow,
  DOOR,
  EAVES_OVERHANG,
  GABLE_OVERHANG,
  KIT_GILT,
  KIT_MINERAL_CODE,
  KIT_FINISHES,
  KIT_GRID,
  planArchHouse,
  planHouseRow,
  SOFFIT_DROP,
  type KitMeshData,
  type KitMeshes,
} from "../src/game/course/course-building-kit-geometry";
import {
  buildHall,
  buildLeanTo,
  buildMarketStall,
  buildTurret,
  buildWorkshop,
  buildYardWall,
  getWorkshopBackBays,
  getWorkshopBackLampRim,
  KIT_PRODUCE,
  LEAN_FRONT,
  planHall,
  planLeanTo,
  planMarketStall,
  planTurret,
  planWorkshop,
  planYardWall,
  TURRET_STRING,
  WORKSHOP_BACK_LAMP_HEADROOM,
  YARD_COPING,
  type KitPiece,
  type LeanToFrontThing,
} from "../src/game/course/course-building-kit-pieces";

const GOODS = MARKET_STALL_GOODS;
// The kit's budget: see PR 8.7 in the implementation plan. Market Lane
// holds its sprint's two terraces and ten stalls, its weave's two terraces
// and three stalls, and the modelled objects by the start; about half its
// triangles are the stalls' modelled crates and sacks.
const LANE_TRIANGLES = 58_500;
// The back lane and the playground: the arch house, the yard walls, two
// background terraces and lean-tos, and the modelled play equipment, in
// four street blocks.
const BACK_LANE_TRIANGLES = 20_000;
const BACK_LANE_DRAWS = 11;
// The market hall: its roof and clock turret, and the modelled Long Table,
// posts, benches, troughs, gates, lamps, handcarts, and trestles, in two
// street blocks and the roof's own.
const HALL_TRIANGLES = 25_000;
const HALL_DRAWS = 5;
const HOUSE_TRIANGLES = 1_500;
const STAND_IN_TRIANGLES = 100;
const ROW = { x: 30, y: 5.4, z: 7.2 };
/** A turret clock's hand in the afternoon and in the morning, in radians clockwise of noon. */
const HANDS = [22, -50].map((degrees) => (degrees * Math.PI) / 180) as [number, number];

/** A whole house row (or arch house) from its box's size and a seed, as the course grows it house by house. */
function buildHouseRow(size: { x: number; y: number; z: number }, seed: string, arch = false) {
  const plan = arch ? planArchHouse(size, seed) : planHouseRow(size, seed);
  const meshes = createEmptyKitMeshes();
  const standIn = createEmptyKitShadow();
  plan.houses.forEach((_, index) => buildHouseRowHouse(plan, index, meshes));
  buildHouseRowShell(plan, meshes, standIn);
  return { plan, meshes, standIn };
}

const triangles = (meshes: KitMeshes) =>
  KIT_FINISHES.reduce((sum, finish) => sum + meshes[finish].indices.length / 3, 0);

test.beforeAll(() => loadCourseModelMeshes());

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

/** Each front door's step tread in a row's own frame: its concrete faced up at 0.15 m. */
function stepTreads({ positions, normals, uvs1 }: KitMeshData) {
  const treads: Array<[number, number, number]> = [];
  for (let i = 0, k = 0; i < positions.length; i += 3, k += 2) {
    if (Math.floor(uvs1[k]! + 0.0005) !== KIT_MINERAL_CODE.concrete || normals[i + 1]! < 0.99) continue;
    if (Math.abs(positions[i + 1]! - 0.15) < 1e-6) treads.push([positions[i]!, positions[i + 1]!, positions[i + 2]!]);
  }
  return treads;
}

test("nothing below 2 m stands more than 0.1 m off the box, and each front step sits in its doorway, flush with the wall", () => {
  const row = buildHouseRow(ROW, "lane-houses-south");
  const front = ROW.z / 2;
  const doors = row.plan.houses.map((house) => house.start + house.front.door.u);
  for (const finish of KIT_FINISHES) {
    const { positions } = row.meshes[finish];
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
      if (y >= 2) continue;
      const at = `${finish} at ${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}`;
      expect(Math.max(Math.abs(x) - ROW.x / 2, Math.abs(z) - front, 0), at).toBeLessThanOrEqual(0.1 + 1e-6);
      // Below the threshold, nothing at a front door stands out of the wall.
      if (y < 0.15 - 1e-6 && doors.some((door) => Math.abs(x - door) <= 0.6)) {
        expect(z, at).toBeLessThanOrEqual(front + 1e-6);
      }
    }
  }
  // Every front door's tread fills its doorway's foot, 0.3 m deep from the wall's face.
  const treads = stepTreads(row.meshes.mineral);
  doors.forEach((door) => {
    const own = treads.filter(([x]) => Math.abs(x - door) <= DOOR.width / 2 + 1e-6);
    expect(own).toHaveLength(4);
    expect(Math.min(...own.map(([x]) => x))).toBeCloseTo(door - DOOR.width / 2, 6);
    expect(Math.max(...own.map(([x]) => x))).toBeCloseTo(door + DOOR.width / 2, 6);
    expect(Math.min(...own.map(([, , z]) => z))).toBeCloseTo(front - 0.3, 6);
    expect(Math.max(...own.map(([, , z]) => z))).toBeCloseTo(front, 6);
  });
  expect(treads).toHaveLength(4 * doors.length);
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

test("rows stand in the course turned by their yaw: every row's front steps face its lane", () => {
  const kit = growCourseKitGeometry(LONGERON_CROSSING_DOCUMENT, Infinity)!;
  const treads = kit.blocks.flatMap((block) => stepTreads(block.meshes.mineral));
  for (const id of ["lane-houses-north", "lane-houses-south", "weave-houses-north", "weave-houses-south", "end-house"]) {
    const object = LONGERON_CROSSING_DOCUMENT.objects.find((each) => each.id === id)!;
    if (object.visual.shape !== "box") throw new Error(id);
    const { position, rotation } = object.transform;
    const { x: length, z: depth } = object.visual.scale;
    // Each tread in the row's own frame, whose front is local +Z.
    const yaw = (rotation.y * Math.PI) / 180;
    const local = (x: number, z: number) => ({
      along: (x - position.x) * Math.cos(yaw) - (z - position.z) * Math.sin(yaw),
      out: (x - position.x) * Math.sin(yaw) + (z - position.z) * Math.cos(yaw),
    });
    const own = treads
      .map(([x, , z]) => local(x, z))
      .filter(({ along, out }) => Math.abs(along) <= length / 2 && Math.abs(out) <= depth / 2 + 1e-6);
    // An arch house's passage bay has no door.
    const houses = id === "end-house" ? planArchHouse(object.visual.scale, id).houses.filter((house) => !house.passage) : planHouseRow(object.visual.scale, id).houses;
    expect(own, id).toHaveLength(4 * houses.length);
    for (const { out } of own) expect(out, id).toBeGreaterThanOrEqual(depth / 2 - 0.3 - 1e-6);
    // And its lane's centre line lies off its front: the sprint's along z 0, the weave's through (55.9, 7).
    const lane = id.startsWith("lane") ? local(position.x, 0) : local(55.9, 7);
    expect(lane.out, id).toBeGreaterThan(depth / 2);
  }
});

test("models standing out past a block's buildings, beside a block of models alone, draw with that block: the back yards' models leave the house row's block its own box", () => {
  const kit = growCourseKitGeometry(LONGERON_CROSSING_DOCUMENT, Infinity)!;
  const extent = (key: string) => {
    const block = kit.blocks.find((each) => each.key === key)!;
    const xs = Object.values(block.meshes).flatMap(({ positions }) => positions.filter((_, i) => i % 3 === 0));
    return [Math.min(...xs), Math.max(...xs)];
  };
  expect(kit.blocks.map(({ key }) => key).sort()).toEqual(["0:0", "0:1", "0:1:overhead", "1:0", "1:1", "2:0", "2:1", "2:1:indoors", "3:0", "3:1"]);
  // The house row's block ends at the row's back wall; the block south of
  // it at the cottages' fronts; the back yards' models from the patio east
  // draw with the yards' blocks of models alone.
  expect(extent("2:1")[1]).toBeLessThanOrEqual(139.35);
  expect(extent("2:0")[1]).toBeLessThanOrEqual(120.05);
  expect(extent("3:1")[0]).toBeGreaterThanOrEqual(139.45);
  // (The end yard's picket fence starts at the row's back wall, x 139.)
  expect(extent("3:0")[0]).toBeGreaterThanOrEqual(139 - 1e-6);
});

test("a model joins a block of models alone only where that costs no draw, by its tilted box's full reach, and of two as near by where they lie, not the objects' order", () => {
  type Placed = { id: string; like: string; at: [number, number, number]; rotation?: { x: number; y: number; z: number } };
  const objects = (placed: Placed[]) =>
    placed.map(({ id, like, at: [x, y, z], rotation }) => {
      const source = LONGERON_CROSSING_DOCUMENT.objects.find((object) => object.id === like)!;
      return {
        ...structuredClone(source),
        id,
        transform: { position: { x, y, z }, rotation: rotation ?? { x: 0, y: 0, z: 0 } },
      };
    });
  const grown = (placed: Placed[]) => growCourseKitGeometry({ ...LONGERON_CROSSING_DOCUMENT, objects: objects(placed) }, Infinity)!;
  const finishes = (kit: ReturnType<typeof grown>, key: string) => {
    const block = kit.blocks.find((each) => each.key === key);
    return block ? KIT_FINISHES.filter((finish) => block.meshes[finish].indices.length > 0) : [];
  };
  const triangles = (kit: ReturnType<typeof grown>, key: string) => {
    const block = kit.blocks.find((each) => each.key === key);
    return block ? KIT_FINISHES.reduce((sum, finish) => sum + block.meshes[finish].indices.length / 3, 0) : 0;
  };
  // A yard wall in the square about the origin; a sack (mineral) standing
  // out past it, 2.6 m from a rag (coat) alone in the next square east.
  const WALL: Placed = { id: "wall", like: "market-cross-wall", at: [10, 0.7, 0] };
  const SACK: Placed = { id: "sack", like: "lane-sack", at: [28, 0.35, 0] };
  const RAG: Placed = { id: "rag", like: "yard-rail-rag-1", at: [31, 0.17, 0] };
  // The rag's block draws no mineral, so the sack stays with the wall: no new draw.
  const apart = grown([WALL, SACK, RAG]);
  expect(finishes(apart, "1:0")).toEqual(["coat"]);
  expect(finishes(apart, "0:0")).toContain("mineral");
  // With a sack of its own there, the block draws mineral, and it joins.
  const joined = grown([WALL, SACK, RAG, { id: "sack-2", like: "lane-sack", at: [32, 0.35, 3] }]);
  expect(finishes(joined, "1:0").sort()).toEqual(["coat", "mineral"]);
  const sack = triangles(grown([SACK]), "0:0");
  const rag = triangles(grown([RAG]), "1:0");
  expect(triangles(joined, "1:0")).toBe(rag + 2 * sack);

  // A tire swing laid on its side (turned 90° about z) reaches 0.81 m along
  // x, not the 0 m its four corners at mid-height give: 11.9 m from a rag
  // alone in the next square, it joins that rag's block.
  const SWING: Placed = { id: "swing", like: "yard-5-tire-swing", at: [25, 0.4, 0], rotation: { x: 0, y: 0, z: 90 } };
  const reach = 25 + 1.62 / 2 + 11.9 + 0.24 / 2;
  const laid = grown([WALL, SWING, { ...RAG, at: [reach, 0.17, 0] }]);
  expect(triangles(laid, "1:0")).toBe(rag + triangles(grown([SWING]), "0:0"));

  // A sack overlapping a sack alone east of it and one alone north of it
  // (both at no distance) joins the block at lesser x, either way round.
  const corner: Placed[] = [
    { id: "wall", like: "market-cross-wall", at: [10, 0.7, 10] },
    { id: "between", like: "lane-sack", at: [29.7, 0.35, 29.7] },
    { id: "east", like: "lane-sack", at: [30.1, 0.35, 29.7] },
    { id: "north", like: "lane-sack", at: [29.7, 0.35, 30.05] },
  ];
  for (const order of [corner, [corner[0]!, ...corner.slice(1).reverse()]]) {
    const kit = grown(order);
    expect([triangles(kit, "0:1"), triangles(kit, "1:0")], order.map(({ id }) => id).join()).toEqual([2 * sack, sack]);
  }
});

test("Market Lane's rows, stalls, and modelled objects keep to the triangle budget, in at most two blocks", () => {
  // Market Lane alone: its sprint, its weave, and the market cross with its wall.
  const document = {
    ...LONGERON_CROSSING_DOCUMENT,
    objects: LONGERON_CROSSING_DOCUMENT.objects.filter(({ id }) => /^(lane|weave|market)-/.test(id)),
  };
  const kit = growCourseKitGeometry(document, Infinity)!;
  const lane = kit.blocks.reduce((sum, block) => sum + triangles(block.meshes), 0);
  const standIn = kit.standIn.indices.length / 3;
  const rows = document.objects.filter((object) => object.kit === "house-row");
  const stalls = document.objects.filter((object) => object.kit === "market-stall");
  expect(rows.map((row) => row.id).sort()).toEqual(["lane-houses-north", "lane-houses-south", "weave-houses-north", "weave-houses-south"]);
  // The modelled objects by the start each cast by a stand-in of at most 160 triangles.
  const models = document.objects.filter((object) => object.model);
  // Ten along the sprint, and three set end-on in the weave.
  expect(stalls).toHaveLength(13);
  expect(lane).toBeLessThan(LANE_TRIANGLES);
  // Its one yard wall casts by a box.
  expect(standIn).toBeLessThan(STAND_IN_TRIANGLES * rows.length + 20 * stalls.length + 160 * models.length + 10);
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
      buildHouseRowHouse(row.plan, index, house);
      expect(triangles(house)).toBeLessThan(HOUSE_TRIANGLES);
    });
  }
  console.log(
    `Market Lane: ${lane} triangles in the main view (${kit.blocks.length} blocks, ${draws} draws), stand-in ${standIn}`,
  );
});

test("the back lane's and the playground's kit pieces and modelled objects keep to their triangle budget", () => {
  const document = {
    ...LONGERON_CROSSING_DOCUMENT,
    objects: LONGERON_CROSSING_DOCUMENT.objects.filter(({ id }) => /^(end-house|back-lane-|playground-|yards-)/.test(id)),
  };
  const pieces = document.objects.filter((object) => object.kit || object.model);
  expect(pieces.filter((object) => object.kit === "arch-house")).toHaveLength(1);
  expect(pieces.filter((object) => object.kit === "house-row")).toHaveLength(2);
  const kit = growCourseKitGeometry(document, Infinity)!;
  const built = kit.blocks.reduce((sum, block) => sum + triangles(block.meshes), 0);
  const draws = kit.blocks.reduce(
    (sum, block) => sum + KIT_FINISHES.filter((finish) => block.meshes[finish].indices.length > 0).length,
    0,
  );
  expect(built).toBeLessThan(BACK_LANE_TRIANGLES);
  expect(draws).toBeLessThanOrEqual(BACK_LANE_DRAWS);
  console.log(
    `Back lane and playground: ${built} triangles (${kit.blocks.length} blocks, ${draws} draws), stand-in ${kit.standIn.indices.length / 3}`,
  );
});

test("the market hall's kit pieces and modelled objects keep to their triangle budget", () => {
  const document = {
    ...LONGERON_CROSSING_DOCUMENT,
    objects: LONGERON_CROSSING_DOCUMENT.objects.filter(({ id }) => id.startsWith("hall-")),
  };
  const pieces = document.objects.filter((object) => object.kit || object.model);
  expect(pieces.filter((object) => object.kit === "hall")).toHaveLength(1);
  expect(pieces.filter((object) => object.kit === "turret")).toHaveLength(1);
  const kit = growCourseKitGeometry(document, Infinity)!;
  const built = kit.blocks.reduce((sum, block) => sum + triangles(block.meshes), 0);
  const draws = kit.blocks.reduce(
    (sum, block) => sum + KIT_FINISHES.filter((finish) => block.meshes[finish].indices.length > 0).length,
    0,
  );
  expect(built).toBeLessThan(HALL_TRIANGLES);
  expect(draws).toBeLessThanOrEqual(HALL_DRAWS);
  console.log(
    `Market hall: ${built} triangles (${kit.blocks.length} blocks, ${draws} draws), stand-in ${kit.standIn.indices.length / 3}`,
  );
});

test("a house row builds under its estimate, which counts its own plan, at every corner of its limits and along its length", () => {
  const { x, y, z } = COURSE_BUILDING_KIT_LIMITS["house-row"];
  const corners = [x.min, x.max].flatMap((length) => [y.min, y.max].flatMap((eaves) => [z.min, z.max].map((depth): Size => ({ x: length, y: eaves, z: depth }))));
  const steps = Array.from({ length: Math.round((x.max - x.min) / 0.6) + 1 }, (_, k): Size => ({ x: Math.min(x.max, x.min + k * 0.6), y: y.max, z: z.max }));
  const report: string[] = [];
  for (const size of [...corners, ...steps]) {
    // The closest of several rows' margins at each size.
    let closest = { built: 0, estimate: Infinity };
    for (let seed = 0; seed < 8; seed++) {
      const id = `row-${seed}`;
      const built = triangles(buildHouseRow(size, id).meshes);
      const estimate = estimateCourseBuildingKitTriangles("house-row", size, id);
      expect(built, `${id} ${JSON.stringify(size)}`).toBeLessThanOrEqual(estimate);
      if (estimate - built < closest.estimate - closest.built) closest = { built, estimate };
    }
    if (corners.includes(size)) report.push(`${size.x}×${size.y}×${size.z}: ${closest.built}/${closest.estimate}`);
  }
  console.log(`house-row worst/estimate ${report.join(", ")}`);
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
      // kind (or every other bay); the back as planned (a window in every
      // other bay, its two lamps), with a vent in every blank bay left or in
      // none.
      const plans = [];
      for (const kind of ["doors", "window", "blank"] as const) {
        for (const [backVent, alternate] of [[true, false], [false, false], [true, true], [false, true]] as const) {
          const plan = planWorkshop(size, id);
          plan.bays = plan.bays.map((_, k) => (k === 0 || (alternate && k % 2 === 0) ? "doors" : kind));
          const leaf = plan.leaves.find((leaves) => leaves.length > 0)![0]!;
          plan.leaves = plan.bays.map((bay) => (bay === "doors" ? [leaf, leaf] : []));
          plan.vents = {
            front: plan.bays.map((bay) => bay !== "doors"),
            back: plan.bays.map((_, k) => backVent && !plan.backWindows[k] && !plan.backLamps.includes(k)),
          };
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
    build: (size, id) => buildTurret(planTurret(size, id, HANDS[0])),
    worst: (size, id) => [buildTurret(planTurret(size, id, HANDS[0]))] },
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
  // Four modelled display crates fit beneath a 2.4 m counter.
  { kit: "market-stall", size: { x: 2.4, y: 0.78, z: 1.2 }, limit: 3_100,
    build: (size, id) => buildMarketStall(planMarketStall(size, id)),
    worst: (size, id) => {
      // Its own goods (its estimate counts them), scalloped, four humps,
      // either support, and every display crate of each produce in turn.
      const plans = [];
      for (const supports of ["trestles", "crates"] as const) {
        for (const produce of KIT_PRODUCE) {
          const plan = planMarketStall(size, id, "stripes");
          plan.scalloped = true;
          plan.supports = supports;
          plan.humps = Array.from({ length: 4 }, (_, k) => ({ u: 0.2 + k * 0.2, w: 0.5, height: 0.15, radius: 0.3 }));
          plan.goods = plan.goods.map((good) => ({ ...good, produce }));
          plans.push(buildMarketStall(plan));
        }
      }
      return plans;
    } },
  // A yard wall is built whole, the same at every length.
  { kit: "yard-wall", size: { x: 6, y: 1.8, z: 0.2 }, limit: 100,
    build: (size, id) => buildYardWall(planYardWall(size, id)),
    worst: (size, id) => [buildYardWall({ ...planYardWall(size, id), repair: { face: "front", u: 1, v: 1, radius: 0.3 } })] },
  // An arch house's costliest plans are its houses': many seeds of them.
  { kit: "arch-house", size: { x: 14, y: 5.4, z: 7.2 }, limit: 2_500,
    build: (size, id) => buildHouseRow(size, id, true),
    worst: (size, id) => Array.from({ length: 24 }, (_, seed) => buildHouseRow(size, `${id}-${seed}`, true)) },
  // A cottage's costliest plan is its own with no neighbor against either
  // gable, which its estimate counts; the row's are 8.08 m by 19 m.
  ...(["cottage", "open-cottage"] as const).map((kit) => ({
    kit,
    size: { x: 8.08, y: 5.9, z: 19 },
    limit: 2_700,
    build: (size: Size, id: string) => buildCottage(planCottage(kit, size, id)),
    worst: (size: Size, id: string) => [buildCottage(planCottage(kit, size, id))],
  })),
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
    // At the corners, and along its length in 0.3 m steps at its largest.
    const [x, y, z] = limitsOf(piece.kit);
    const steps = Array.from({ length: Math.ceil((x.max - x.min) / 0.3) + 1 }, (_, k): Size => {
      const width = Math.min(x.max, x.min + k * 0.3);
      return { x: width, y: y.max, z: piece.kit === "turret" ? width : z.max };
    });
    // Past 3.6 m a stall stands on middle posts too: the weave's end-on
    // stalls are 4.4 m long.
    if (piece.kit === "market-stall") steps.push(...[3.65, 3.82, 4.4].map((width): Size => ({ x: width, y: y.max, z: z.max })));
    // A lean-to's estimate is tightest at 6.22 m.
    if (piece.kit === "lean-to") steps.push({ x: 6.22, y: y.max, z: z.max });
    for (const size of [...cornersOf(piece.kit), ...steps]) {
      const estimate = estimateCourseBuildingKitTriangles(piece.kit, size, piece.kit);
      const worst = Math.max(...piece.worst(size, piece.kit).map((each) => triangles(each.meshes)));
      expect(worst, `${piece.kit} ${JSON.stringify(size)}`).toBeLessThanOrEqual(estimate);
      if (!steps.includes(size)) report.push(`${size.x}×${size.y}×${size.z}: ${worst}/${estimate}`);
    }
    // And the planner's own choices, across its sizes, under the estimate too.
    for (const [index, size] of sizesWithin(piece).entries()) {
      for (let seed = 0; seed < 8; seed++) {
        const id = `${piece.kit}-${index}-${seed}`;
        const count = triangles(piece.build(size, id).meshes);
        expect(count, `${piece.kit} ${JSON.stringify(size)}`).toBeLessThanOrEqual(estimateCourseBuildingKitTriangles(piece.kit, size, id));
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
    const plan = planTurret(size, "turret", HANDS[0]);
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
        expect(uvs1[(i / 3) * 2 + 1], at).toBeCloseTo(HANDS[0], 6);
      }
      expect((Math.min(...xs) + Math.max(...xs)) / 2, at).toBeCloseTo(0, 6);
      expect((Math.min(...ys) + Math.max(...ys)) / 2, at).toBeCloseTo(clock, 6);
      expect((Math.max(...ys) - Math.min(...ys)) / 2, at).toBeCloseTo(dial, 6);
    }
  }
});

test("a turret's one hand stands at the angle given, clockwise as you face it, on both dials and clear of them", () => {
  for (const [size, hand] of TURRETS.flatMap((size) => HANDS.map((hand) => [size, hand] as const))) {
    const plan = planTurret(size, "turret", hand);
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
      expect(Math.atan2(tip.x, tip.y), JSON.stringify(size)).toBeCloseTo(hand, 6);
      // Its tip reaches into the chapter ring, its blade a centimetre and more in front of the plate.
      expect(tip.reach / dial).toBeGreaterThan(0.813);
      expect(tip.reach / dial).toBeLessThan(0.943);
      expect(plate).toBeGreaterThan(0.02);
      expect(blade).toBeGreaterThan(0.01);
    }
  }
});

test("a course's turret clock tells its time: the hand stands where the sun does, and moves with the mirror", () => {
  const hand = (mirrorAngle: number) => {
    const { enclosure } = LONGERON_CROSSING_DOCUMENT;
    const { blocks } = growCourseKitGeometry({ ...LONGERON_CROSSING_DOCUMENT, enclosure: { ...enclosure, mirrorAngle } }, Infinity)!;
    const angles = new Set<number>();
    for (const { meshes: { mineral: { uvs1 } } } of blocks) {
      for (let i = 0; i < uvs1.length; i += 2) if (Math.floor(uvs1[i]!) === KIT_MINERAL_CODE.dial) angles.add(uvs1[i + 1]!);
    }
    expect(angles.size).toBe(1);
    return ([...angles][0]! * 180) / Math.PI;
  };
  expect(hand(LONGERON_CROSSING_DOCUMENT.enclosure.mirrorAngle)).toBeCloseTo(22, 6);
  expect(hand(45)).toBeCloseTo(0, 6);
  expect(hand(20)).toBeCloseTo(-50, 6);
});

test("a workshop's end wall has a window three quarters of the way to its front unless another workshop stands against it, and its front and back are as they were", () => {
  const document = {
    ...LONGERON_CROSSING_DOCUMENT,
    objects: LONGERON_CROSSING_DOCUMENT.objects.filter(({ id }) => /^workshop-.*-block$/.test(id)),
  };
  // Each end window's pane, by the way it faces, its plane's x, and its middle's z.
  const panes = new Map<string, number[]>();
  for (const { meshes: { window } } of growCourseKitGeometry(document, Infinity)!.blocks) {
    for (let i = 0; i < window.positions.length; i += 3) {
      if (Math.abs(window.normals[i]!) < 0.99) continue;
      const key = `${Math.sign(window.normals[i]!)} ${window.positions[i]!.toFixed(2)}`;
      panes.set(key, [...(panes.get(key) ?? []), window.positions[i + 2]!]);
    }
  }
  const middles = [...panes].map(([key, zs]) => `${key} ${((Math.min(...zs) + Math.max(...zs)) / 2).toFixed(2)}`).sort();
  // The first workshop's west end on the square; the ends either side of the ginnel; the second's east end on
  // the green. The first's two parts stand against each other.
  expect(middles).toEqual(["-1 -2.91 53.40", "-1 42.09 52.80", "1 39.91 52.80", "1 71.91 52.80"]);
  // Away from its ends, a workshop builds the same with its end windows as with its ends against neighbors.
  const size = { x: 14.4, y: 3, z: 7.2 };
  const plan = planWorkshop(size, "workshop");
  const own = buildWorkshop(plan).meshes;
  const against = buildWorkshop(plan, { front: [true, true], back: [true, true] }).meshes;
  const inner = (mesh: KitMeshData) =>
    Array.from({ length: mesh.positions.length / 3 }, (_, k) => k)
      .filter((k) => Math.abs(mesh.positions[k * 3]!) < size.x / 2 - 0.2)
      .map((k) => [
        ...mesh.positions.slice(k * 3, k * 3 + 3),
        ...mesh.normals.slice(k * 3, k * 3 + 3),
        ...mesh.uvs.slice(k * 2, k * 2 + 2),
        ...mesh.uvs1.slice(k * 2, k * 2 + 2),
        ...mesh.colors.slice(k * 4, k * 4 + 4),
      ]);
  for (const finish of KIT_FINISHES) expect(inner(own[finish]), finish).toEqual(inner(against[finish]));
  expect(own.window.indices.length - against.window.indices.length).toBe(12);
});

test("a workshop's back lamps hang well clear of a deck along its back, and a two-bay back has one", () => {
  const { objects } = LONGERON_CROSSING_DOCUMENT;
  const decks = getWorkshopBackDecks(objects);
  const lamps: Record<string, number[]> = {};
  for (const object of objects.filter(({ kit }) => kit === "workshop")) {
    if (object.visual.shape !== "box") throw new Error(object.id);
    const size = object.visual.scale;
    const plan = planWorkshop(size, object.id, decks.get(object.id));
    const rim = getWorkshopBackLampRim(size);
    for (const k of plan.backLamps) {
      expect(rim - (decks.get(object.id)?.[k] ?? 0), `${object.id} lamp ${k}`).toBeGreaterThanOrEqual(WORKSHOP_BACK_LAMP_HEADROOM);
    }
    // Back u runs from the workshop's +x end.
    lamps[object.id] = plan.backLamps.map((k) => +(object.transform.position.x + size.x / 2 - getWorkshopBackBays(size)[k]!).toFixed(1)).sort((a, b) => a - b);
  }
  // A west's back carries the roofs' scaffold deck: one lamp, at its foot,
  // the deck 1.81 m under its rim; the others' backs are clear.
  expect(lamps).toEqual({ "workshop-a-west-block": [-1.1], "workshop-a-east-block": [28.8, 38.4], "workshop-b-block": [55.8, 70.2] });
  expect(planWorkshop({ x: 4.8, y: 3, z: 6 }, "two-bay").backLamps).toEqual([0]);
});

test("a hall's knee braces stand in every post of its long sides, up to the beams over it, and nowhere else", () => {
  const { objects } = LONGERON_CROSSING_DOCUMENT;
  const roof = objects.find(({ kit }) => kit === "hall")!;
  if (roof.visual.shape !== "box") throw new Error(roof.id);
  const { positions } = buildHall(planHall(roof.visual.scale, roof.id)).meshes.mineral;
  const under = roof.transform.position.y - roof.visual.scale.y / 2;
  // Every corner of a brace's foot runs on into its post, and nothing hangs lower.
  const feet: Array<[number, number]> = [];
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1]!;
    expect(y).toBeGreaterThan(-0.9);
    if (y < -0.5) feet.push([positions[i]! + roof.transform.position.x, positions[i + 2]! + roof.transform.position.z]);
  }
  const posts = objects.filter(({ id }) => /^hall-post-(north|south)-/.test(id));
  let braces = 0;
  for (const { id, transform, visual } of posts) {
    if (visual.shape !== "box") throw new Error(id);
    expect(transform.position.y + visual.scale.y / 2, id).toBeCloseTo(under, 6);
    const own = feet.filter(([x, z]) => Math.abs(x - transform.position.x) <= visual.scale.x / 2 && Math.abs(z - transform.position.z) <= visual.scale.z / 2);
    // A brace's four sides meet its foot in two corners each; a corner post has two braces, the rest three.
    expect([16, 24], id).toContain(own.length);
    braces += own.length / 8;
  }
  expect(braces).toBe(3 * posts.length - 4);
  expect(feet).toHaveLength(8 * braces);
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
    const { meshes } = buildTurret(planTurret(size, "turret", HANDS[0]));
    for (const finish of KIT_FINISHES) expect(misWound(meshes[finish]), `${finish} ${JSON.stringify(size)}`).toBe(0);
  }
});

test("every other piece's triangles face the way their normals do too, its shadow stand-in's as well", () => {
  for (const id of ["a", "b", "c"]) {
    const built: Array<[string, KitPiece]> = [
      ["house row", buildHouseRow(ROW, `row-${id}`)],
      ...PIECES.map((piece): [string, KitPiece] => {
        if (piece.kit !== "market-stall") return [piece.kit, piece.build(piece.size, `${piece.kit}-${id}`)];
        // A modelled sack's cloth bends its smoothed normals at its folds
        // past a face's own: course-models.spec.ts holds its faces whole.
        const plan = planMarketStall(piece.size, `${piece.kit}-${id}`);
        return [piece.kit, buildMarketStall({ ...plan, goods: plan.goods.filter((good) => good.kind !== "sack") })];
      }),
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
    const plan = planTurret(size, "turret", HANDS[0]);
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

test("an arch house's passage is open straight through, its walls and soffit on its parts' faces", () => {
  const half = KIT_PASSAGE.width / 2;
  const { height } = KIT_PASSAGE;
  for (const size of [{ x: 12, y: 5.1, z: 6 }, { x: 14, y: 5.4, z: 7.2 }, { x: 20, y: 6, z: 9 }]) {
    for (let seed = 0; seed < 6; seed++) {
      const at = `${JSON.stringify(size)} arch-${seed}`;
      const { meshes } = buildHouseRow(size, `arch-${seed}`, true);
      const walls = { left: [Infinity, -Infinity], right: [Infinity, -Infinity] };
      let soffit = 0;
      for (const finish of KIT_FINISHES) {
        const { positions, normals } = meshes[finish];
        for (let i = 0; i < positions.length; i += 3) {
          const [x, y, z] = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
          // Nothing stands in the passage.
          if (Math.abs(x) < half - 1e-6 && y < height - 1e-6) expect(Math.abs(z), at).toBeGreaterThanOrEqual(size.z / 2 - 1e-6);
          if (finish !== "mineral") continue;
          for (const [side, sign] of [["left", -1], ["right", 1]] as const) {
            if (Math.abs(x - sign * half) < 1e-6 && normals[i]! === -sign && y <= height + 1e-6) {
              walls[side][0] = Math.min(walls[side][0]!, z);
              walls[side][1] = Math.max(walls[side][1]!, z);
            }
          }
          if (Math.abs(y - height) < 1e-6 && normals[i + 1]! === -1 && Math.abs(x) <= half + 1e-6) soffit++;
        }
      }
      // Each wall runs from front to back, and the soffit closes it over.
      for (const side of ["left", "right"] as const) expect(walls[side], at).toEqual([-size.z / 2, size.z / 2]);
      expect(soffit, at).toBeGreaterThan(0);
    }
  }
});

test("a yard wall keeps to its box but its coping, which oversails in its top few centimeters, along x or along z", () => {
  for (const size of [{ x: 6, y: 1.8, z: 0.2 }, { x: 0.5, y: 1, z: 0.15 }, { x: 30, y: 2.4, z: 0.9 }, { x: 0.2, y: 1.8, z: 6 }]) {
    const { meshes, standIn } = buildYardWall(planYardWall(size, "wall"));
    let [low, high, reach] = [Infinity, -Infinity, { x: 0, z: 0 }];
    for (const finish of KIT_FINISHES) {
      const { positions } = meshes[finish];
      for (let i = 0; i < positions.length; i += 3) {
        const [x, y, z] = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
        const out = Math.max(Math.abs(x) - size.x / 2, Math.abs(z) - size.z / 2);
        expect(out, JSON.stringify(size)).toBeLessThanOrEqual((y < size.y - YARD_COPING.bed ? 0 : YARD_COPING.oversail) + 1e-6);
        [low, high] = [Math.min(low, y), Math.max(high, y)];
        reach = { x: Math.max(reach.x, Math.abs(x)), z: Math.max(reach.z, Math.abs(z)) };
      }
    }
    expect(low).toBeCloseTo(0, 6);
    expect(high).toBeCloseTo(size.y, 6);
    // Its length runs to its box's ends, its coping a few centimetres past its faces.
    const [length, thickness] = size.x >= size.z ? [reach.x, reach.z] : [reach.z, reach.x];
    expect(length).toBeCloseTo(Math.max(size.x, size.z) / 2, 6);
    expect(thickness).toBeCloseTo(Math.min(size.x, size.z) / 2 + YARD_COPING.oversail, 6);
    expect(standIn.indices.length / 3).toBe(10);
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
            // A cottage's front step stands out from the wall (its own test below).
            if ((piece.kit === "cottage" || piece.kit === "open-cottage") && y <= 0.15 + 1e-6 && z > size.z / 2) continue;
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
      // the modelled crates' coated fruit, jars, and bottles wherever they are.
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
      expect(shown.length).toBeGreaterThanOrEqual(2);
      expect(shown.length).toBeLessThanOrEqual(4);
      shown.forEach((good, i) => {
        kinds.add(good.produce);
        if (i > 0) expect(good.produce).not.toBe(shown[i - 1]!.produce);
      });
    }
  }
  expect([...kinds].sort()).toEqual([...KIT_PRODUCE].sort());
});

test("each of a stall's modelled crates and sacks keeps to its place, inside the box's front, under the counter, and clear of the posts", () => {
  const { x, y, z } = COURSE_BUILDING_KIT_LIMITS["market-stall"];
  const lengths = Array.from({ length: 5 }, (_, k) => x.min + ((x.max - x.min) * k) / 4);
  let crates = 0;
  let sacks = 0;
  for (const length of lengths) {
    for (const height of [y.min, 0.8, y.max]) {
      for (const depth of [z.min, z.max]) {
        for (let seed = 0; seed < 3; seed++) {
          const size = { x: length, y: height, z: depth };
          const id = `crates-${seed}`;
          const plan = planMarketStall(size, id);
          const [hx, hz] = [size.x / 2, size.z / 2];
          // Each good's own corners: those its build adds to the goods before it.
          const counts = (goods: typeof plan.goods) => {
            const { meshes } = buildMarketStall({ ...plan, goods });
            return { meshes, corners: (["mineral", "coat"] as const).map((finish) => meshes[finish].positions.length) };
          };
          let before = counts([]).corners;
          plan.goods.forEach((good, index) => {
            const { meshes, corners } = counts(plan.goods.slice(0, index + 1));
            const own = { x: [Infinity, -Infinity], y: [Infinity, -Infinity], z: [Infinity, -Infinity] };
            (["mineral", "coat"] as const).forEach((finish, k) => {
              const { positions } = meshes[finish];
              for (let i = before[k]!; i < corners[k]!; i += 3) {
                (["x", "y", "z"] as const).forEach((axis, j) => {
                  own[axis][0] = Math.min(own[axis][0]!, positions[i + j]!);
                  own[axis][1] = Math.max(own[axis][1]!, positions[i + j]!);
                });
              }
            });
            before = corners;
            if (good.kind === "sack") sacks++;
            else crates++;
            const at = `${id} ${JSON.stringify(size)} ${good.kind} ${index}`;
            expect(good.u1 - good.u0, at).toBeCloseTo(good.kind === "sack" ? GOODS.sack : GOODS.crate, 6);
            // Its foremost point, heap and all, inside the box's front face; its back inside the box.
            expect(own.z[1]!, at).toBeLessThanOrEqual(hz);
            expect(own.z[0]!, at).toBeGreaterThanOrEqual(-hz);
            // On the ground and under the counter's boards.
            expect(own.y[0]!, at).toBeGreaterThanOrEqual(-1e-6);
            expect(own.y[1]!, at).toBeLessThan(size.y - 0.035);
            // Within its place and half the gap either side, so clear of its
            // neighbours; inside the end posts, and clear of a middle one.
            expect(own.x[0]!, at).toBeGreaterThanOrEqual(-hx + good.u0 - 0.015);
            expect(own.x[1]!, at).toBeLessThanOrEqual(-hx + good.u1 + 0.015);
            expect(own.x[0]!, at).toBeGreaterThanOrEqual(-hx + 0.07);
            expect(own.x[1]!, at).toBeLessThanOrEqual(hx - 0.07);
            if (size.x > 3.6 + 1e-6) expect(own.x[1]! < -0.035 || own.x[0]! > 0.035, at).toBe(true);
          });
        }
      }
    }
  }
  expect(crates).toBeGreaterThan(250);
  expect(sacks).toBeGreaterThan(60);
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

/** A cottage's sizes: its limits' corners, and the row's. */
const COTTAGE_SIZES: Size[] = [...cornersOf("cottage"), { x: 8.08, y: 5.6, z: 19 }, { x: 8.08, y: 5.7, z: 15 }];

test("a cottage's front step stands out from its door as its layout gives, and nothing else stands out below 2 m but the lamp's, pipe's, and leaves' few centimetres", () => {
  for (const kind of ["cottage", "open-cottage"] as const) {
    for (const size of COTTAGE_SIZES) {
      for (let seed = 0; seed < 12; seed++) {
        const id = `${kind}-${seed}`;
        const at = `${id} ${JSON.stringify(size)}`;
        const { meshes } = buildCottage(planCottage(kind, size, id));
        const { front } = getCottageLayout(kind, size, id);
        expect(front.step.x[1] - front.step.x[0], at).toBeCloseTo(1.1, 6);
        expect(front.step.z, at).toEqual([size.z / 2, size.z / 2 + 0.3]);
        expect(front.step.y, at).toEqual([0, 0.15]);
        // Its tread: four corners at 0.15 m, from the leaf out over the step's span.
        const treads = stepTreads(meshes.mineral).filter(([, , z]) => z > 0);
        expect(treads, at).toHaveLength(4);
        expect(Math.min(...treads.map(([x]) => x)), at).toBeCloseTo(front.step.x[0], 6);
        expect(Math.max(...treads.map(([x]) => x)), at).toBeCloseTo(front.step.x[1], 6);
        expect(Math.max(...treads.map(([, , z]) => z)), at).toBeCloseTo(front.step.z[1], 6);
        // The door's opening is the step's middle.
        expect((front.door[0] + front.door[1]) / 2, at).toBeCloseTo((front.step.x[0] + front.step.x[1]) / 2, 6);
        for (const finish of KIT_FINISHES) {
          const { positions } = meshes[finish];
          for (let i = 0; i < positions.length; i += 3) {
            const [x, y, z] = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
            const out = Math.max(Math.abs(x) - size.x / 2, Math.abs(z) - size.z / 2);
            if (y > 2 || out <= 0.1 + 1e-6) continue;
            // Only the step, inside its box.
            expect(x >= front.step.x[0] - 1e-6 && x <= front.step.x[1] + 1e-6 && y <= 0.15 + 1e-6 && z <= front.step.z[1] + 1e-6, `${finish} ${at} at ${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}`).toBe(true);
          }
        }
      }
    }
  }
});

test("an open cottage's window is open, no pane or wall in it, its leaves open either side; no other window on its ground floor; its back wall only above the lean-to", () => {
  const { window: open, leaf, back } = KIT_OPEN_COTTAGE;
  for (const size of COTTAGE_SIZES) {
    for (let seed = 0; seed < 12; seed++) {
      const id = `open-${seed}`;
      const at = `${id} ${JSON.stringify(size)}`;
      const plan = planCottage("open-cottage", size, id);
      const { meshes } = buildCottage(plan);
      const { front } = getCottageLayout("open-cottage", size, id);
      const [u0, u1] = [open.offset - open.width / 2, open.offset + open.width / 2];
      expect(front.opening![0], at).toBeCloseTo(u0, 9);
      expect(front.opening![1], at).toBeCloseTo(u1, 9);
      expect((front.door[0] + front.door[1]) / 2, at).toBeCloseTo(KIT_OPEN_COTTAGE.door, 6);
      expect(front.windows, at).toEqual([]);
      expect(plan.back.door, at).toBeNull();
      const half = size.z / 2;
      const wrong: string[] = [];
      for (const finish of KIT_FINISHES) {
        const { positions, indices } = meshes[finish];
        const p = (k: number) => [positions[3 * k]!, positions[3 * k + 1]!, positions[3 * k + 2]!] as const;
        for (let t = 0; t < indices.length; t += 3) {
          const corners = [p(indices[t]!), p(indices[t + 1]!), p(indices[t + 2]!)];
          const [cx, cy, cz] = [0, 1, 2].map((axis) => corners.reduce((sum, c) => sum + c[axis]!, 0) / 3) as [number, number, number];
          const where = `${finish} at ${cx.toFixed(2)}, ${cy.toFixed(2)}, ${cz.toFixed(2)}`;
          // Nothing across the opening, from the room's lining out past the leaves.
          const across = cx > u0 + 1e-6 && cx < u1 - 1e-6 && cy > open.sill + 1e-6 && cy < open.head - 1e-6;
          if (across && cz > half - open.wall - 1e-6 && cz < half + leaf.off + leaf.depth + 0.01) wrong.push(`in the opening: ${where}`);
          // Nothing of the back wall below the lean-to's roof, away from the gables.
          if (Math.abs(cx) < size.x / 2 - 0.3 && cz < -half + 0.3 && corners.some(([, y]) => y < back - 1e-6)) wrong.push(`low on the back: ${where}`);
        }
        // No pane on the ground floor, front or gables.
        if (finish === "window") for (let k = 0; k < positions.length / 3; k++) if (p(k)[1] <= 2.5) wrong.push(`a pane at ${p(k).join(", ")}`);
      }
      expect(wrong, at).toEqual([]);
      // The leaves: Steel bars either side of the opening, 4 cm off the wall, 0.75 by 1.3 m.
      const bars = Array.from({ length: meshes.coat.positions.length / 3 }, (_, k) => [meshes.coat.positions[3 * k]!, meshes.coat.positions[3 * k + 1]!, meshes.coat.positions[3 * k + 2]!])
        .filter(([x, y, z]) => z >= half + leaf.off - 1e-6 && z <= half + leaf.off + leaf.depth + 1e-6 && y >= open.sill - 1e-6 && y <= open.sill + leaf.height + 1e-6 && Math.abs(x - open.offset) <= open.width / 2 + leaf.width + 1e-6);
      for (const side of [-1, 1]) {
        const own = bars.filter(([x]) => Math.sign(x - open.offset) === side);
        expect(Math.min(...own.map(([x]) => Math.abs(x - open.offset))), `${at} ${side}`).toBeCloseTo(open.width / 2, 6);
        expect(Math.max(...own.map(([x]) => Math.abs(x - open.offset))), `${at} ${side}`).toBeCloseTo(open.width / 2 + leaf.width, 6);
        expect(Math.min(...own.map(([, y]) => y)), `${at} ${side}`).toBeCloseTo(open.sill, 6);
        expect(Math.max(...own.map(([, y]) => y)), `${at} ${side}`).toBeCloseTo(open.sill + leaf.height, 6);
      }
    }
  }
});

test("a gable another cottage stands against is blind and its roof stops at it; a free one has windows on each floor and in its peak", () => {
  const size = { x: 8.08, y: 5.6, z: 19 };
  for (let seed = 0; seed < 8; seed++) {
    const id = `gable-${seed}`;
    const panes = (adjoined: [boolean, boolean]) => {
      const { window, mineral } = buildCottage(planCottage("cottage", size, id, { adjoined })).meshes;
      const ends = [0, 0];
      for (let k = 0; k < window.positions.length / 3; k += 4) {
        if (Math.abs(window.normals[3 * k]!) > 0.99) ends[window.normals[3 * k]! < 0 ? 0 : 1]! += 1;
      }
      const reach = Math.max(...mineral.positions.filter((_, i) => i % 3 === 0).map(Math.abs));
      return { ends, reach };
    };
    const free = panes([false, false]);
    const count = planCottage("cottage", size, id).gables.map((us) => us.length);
    // Both floors' windows, and the peak's.
    expect(free.ends, id).toEqual(count.map((n) => 2 * n + 1));
    expect(free.reach, id).toBeCloseTo(size.x / 2 + 0.15, 6);
    expect(panes([true, false]).ends[0], id).toBe(0);
    expect(panes([true, true]).ends, id).toEqual([0, 0]);
    // Against both neighbors, nothing reaches past its gables but the ridge's cap, which stops at them too.
    expect(panes([true, true]).reach, id).toBeLessThanOrEqual(size.x / 2 + 1e-6);
  }
});

test("a cottage's eaves are closed at both ends, front and back, free gable or not, from the soffit up to the roof", () => {
  // Whether a coat face at x, facing out along the row (sign), covers the point (y, z).
  const covered = (coat: KitMeshData, x: number, sign: number, y: number, z: number) => {
    const p = (k: number) => [coat.positions[3 * k]!, coat.positions[3 * k + 1]!, coat.positions[3 * k + 2]!] as const;
    for (let t = 0; t < coat.indices.length; t += 3) {
      const [a, b, c] = [p(coat.indices[t]!), p(coat.indices[t + 1]!), p(coat.indices[t + 2]!)];
      if ([a, b, c].some((v) => Math.abs(v[0] - x) > 1e-6)) continue;
      const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
      if (Math.sign(nx) !== sign) continue;
      const side = (u: readonly number[], v: readonly number[]) => (v[1]! - u[1]!) * (z - u[2]!) - (v[2]! - u[2]!) * (y - u[1]!);
      const [d1, d2, d3] = [side(a, b), side(b, c), side(c, a)];
      if ((d1 >= -1e-9 && d2 >= -1e-9 && d3 >= -1e-9) || (d1 <= 1e-9 && d2 <= 1e-9 && d3 <= 1e-9)) return true;
    }
    return false;
  };
  const wrong: string[] = [];
  for (const [kind, size] of [["cottage", { x: 8.08, y: 5.6, z: 19 }], ["open-cottage", { x: 8.08, y: 5.7, z: 15 }]] as const) {
    for (const adjoined of [[false, false], [true, true], [true, false]] as Array<[boolean, boolean]>) {
      const plan = planCottage(kind, size, `eaves-${kind}`, { adjoined });
      const { coat } = buildCottage(plan).meshes;
      const soffit = size.y - SOFFIT_DROP;
      ([0, 1] as const).forEach((end) => {
        const sign = end === 0 ? -1 : 1;
        const x = sign * (size.x / 2 + (adjoined[end] ? 0 : GABLE_OVERHANG));
        for (const side of [-1, 1]) {
          // Across the overhang's middle, just over the soffit and just under the roof.
          const z = side * (size.z / 2 + EAVES_OVERHANG / 2);
          const roof = size.y - (EAVES_OVERHANG / 2) * Math.tan((plan.pitch * Math.PI) / 180);
          for (const y of [soffit + 0.01, (soffit + roof) / 2, roof - 0.01]) {
            if (!covered(coat, x, sign, y, z)) wrong.push(`${kind} ${JSON.stringify(adjoined)} end ${end} side ${side} y ${y.toFixed(3)}`);
          }
        }
      });
    }
  }
  expect(wrong).toEqual([]);
});

test("Longeron's cottages: each gable between two is blind, the row's two ends free, and no neighbors share a wash", () => {
  const ids = ["row-cottage-1", "row-cottage-2", "row-cottage-3", "row-cottage-4", "house-shell"];
  const neighbors = getCourseCottageNeighbors(LONGERON_CROSSING_DOCUMENT.objects);
  // Each one's left gable (local −X) is its north end.
  expect(ids.map((id) => neighbors.get(id))).toEqual([[false, true], [true, true], [true, true], [true, true], [true, false]]);
  // Their places along the row, one apart: washes 2, 3, 0, 1, 2 and front doors Sage and Steel by turns.
  const rows = getCourseCottageRows(LONGERON_CROSSING_DOCUMENT.objects);
  expect(ids.map((id) => rows.get(id)!.wash)).toEqual([2, 3, 0, 1, 2]);
  expect(ids.map((id) => rows.get(id)!.frontPaint)).toEqual(["sage", "steel", "sage", "steel", "sage"]);
  // The row draws in one street block, its right-hand end's: the kids' house's.
  const shell = LONGERON_CROSSING_DOCUMENT.objects.find((object) => object.id === "house-shell")!.transform.position;
  expect(ids.map((id) => rows.get(id)!.end)).toEqual(ids.map(() => ({ x: shell.x, z: shell.z })));
  const kit = growCourseKitGeometry(LONGERON_CROSSING_DOCUMENT, Infinity)!;
  expect(kit.blocks.length).toBeGreaterThan(0);
  const report = ids.map((id) => {
    const object = LONGERON_CROSSING_DOCUMENT.objects.find((each) => each.id === id)!;
    if (object.visual.shape !== "box") throw new Error(id);
    const kind = object.kit as CottageKind;
    const plan = planCottage(kind, object.visual.scale, id, { wash: rows.get(id)!.wash, frontPaint: rows.get(id)!.frontPaint, adjoined: neighbors.get(id) });
    const built = triangles(buildCottage(plan).meshes);
    expect(built, id).toBeLessThanOrEqual(estimateCourseBuildingKitTriangles(kind, object.visual.scale, id));
    return `${id}: ${built} (wash ${plan.wash}, door ${plan.doorSide} ${plan.front.door!.paint}, pitch ${plan.pitch}°)`;
  });
  console.log(`Longeron's cottages: ${report.join("; ")}`);
});

test("a cottage's downpipes both stand at its right-hand gable's end, and its back's door, paint, and windows vary by the seed", () => {
  const size = { x: 8.08, y: 5.6, z: 19 };
  const sides = new Set<string>();
  const paints = new Set<string>();
  const groups = new Set<string>();
  const wrong: string[] = [];
  for (let seed = 0; seed < 64; seed++) {
    const id = `back-${seed}`;
    const plan = planCottage("cottage", size, id);
    // The front's u runs from its left end, the back's from its right: both at local +X, as the stack.
    if (plan.pipes.front !== size.x - KIT_COTTAGE.pipe || plan.pipes.back !== KIT_COTTAGE.pipe) wrong.push(`${id}: pipes ${JSON.stringify(plan.pipes)}`);
    if (getCottageLayout("cottage", size, id).front.pipe !== size.x / 2 - KIT_COTTAGE.pipe) wrong.push(`${id}: layout's pipe`);
    sides.add(plan.back.door!.u < size.x / 2 ? "left" : "right");
    paints.add(plan.back.door!.paint);
    for (const floor of [plan.back.ground, plan.back.upstairs]) {
      const windows = floor.reduce((sum, { count }) => sum + count, 0);
      if (windows < 2 || windows > 3) wrong.push(`${id}: ${windows} windows on a floor`);
      floor.forEach(({ count }) => groups.add(String(count)));
    }
  }
  expect(wrong).toEqual([]);
  expect([[...sides].sort(), [...paints].sort(), [...groups].sort()]).toEqual([["left", "right"], ["sage", "steel"], ["1", "2", "3"]]);
});

test("cottages of different widths side by side, wherever they stand, never share a wash or a front door's paint", () => {
  const template = LONGERON_CROSSING_DOCUMENT.objects.find((object) => object.id === "row-cottage-1")!;
  const wrong: string[] = [];
  for (const [offset, widths] of [[0, [7.2, 9, 7.6, 8.4]], [3.6, [9, 7.2, 9, 7.2]], [4.5 + 1e-12, [9, 9, 7.25, 8.08]]] as const) {
    let z = offset;
    const objects = widths.map((width, k) => {
      const middle = z + width / 2;
      z += width;
      return {
        ...template,
        id: `row-${k}`,
        transform: { ...template.transform, position: { ...template.transform.position, z: middle } },
        visual: { ...template.visual, scale: { x: width, y: 5.6, z: 19 } },
      } as typeof template;
    });
    const rows = getCourseCottageRows(objects);
    const places = objects.map(({ id }) => rows.get(id)!);
    places.slice(1).forEach((place, k) => {
      if (place.place !== places[k]!.place + 1) wrong.push(`${offset}: row-${k + 1}'s place`);
      if (place.wash === places[k]!.wash || place.frontPaint === places[k]!.frontPaint) wrong.push(`${offset}: row-${k + 1} matches row-${k}`);
    });
  }
  expect(wrong).toEqual([]);
});

test("each slope of a cottage's roof is one flat face of lapped tiles, its UVs in metres from the eaves' edge", () => {
  for (const [kind, size] of [["cottage", { x: 8.08, y: 5.6, z: 19 }], ["open-cottage", { x: 8.08, y: 5.7, z: 15 }]] as const) {
    for (const adjoined of [[false, false], [true, true]] as Array<[boolean, boolean]>) {
      const plan = planCottage(kind, size, `roof-${kind}`, { adjoined });
      const { mineral } = buildCottage(plan).meshes;
      const at = (k: number) => [mineral.positions[3 * k]!, mineral.positions[3 * k + 1]!, mineral.positions[3 * k + 2]!];
      const lapped: number[] = [];
      for (let t = 0; t < mineral.indices.length; t += 3) {
        if (Math.floor(mineral.uvs1[2 * mineral.indices[t]!]! + 0.0005) === KIT_MINERAL_CODE.lappedTiles) lapped.push(t);
      }
      const where = `${kind} ${JSON.stringify(adjoined)}`;
      // Two triangles a slope, and no tiles of the old rows' code.
      expect(lapped.length, where).toBe(4);
      expect(mineral.uvs1.some((value, i) => i % 2 === 0 && Math.floor(value + 0.0005) === KIT_MINERAL_CODE.tiles), where).toBe(false);
      const pitch = (plan.pitch * Math.PI) / 180;
      const slope = (size.z / 2 + EAVES_OVERHANG) / Math.cos(pitch);
      for (const side of [1, -1]) {
        const normal = [0, Math.cos(pitch), side * Math.sin(pitch)];
        const mine = lapped.filter((t) => Math.sign(at(mineral.indices[t]!)[2]!) === side);
        expect(mine.length, `${where} ${side}`).toBe(2);
        const corners = mine.flatMap((t) => [0, 1, 2].map((k) => mineral.indices[t + k]!));
        // Flat: every corner on one plane through the eaves' edge, facing the slope's way.
        const edge = [0, size.y - EAVES_OVERHANG * Math.tan(pitch), side * (size.z / 2 + EAVES_OVERHANG)];
        for (const k of corners) {
          const p = at(k);
          expect(p.reduce((sum, value, i) => sum + (value - edge[i]!) * normal[i]!, 0), `${where} ${side}`).toBeCloseTo(0, 6);
          [0, 1, 2].forEach((i) => expect(mineral.normals[3 * k + i]!, `${where} ${side}`).toBeCloseTo(normal[i]!, 3));
          // u along the row, v up the slope from the eaves' edge.
          expect(mineral.uvs[2 * k]!, where).toBeCloseTo(p[0]!, 6);
          const up = Math.hypot(p[1]! - edge[1]!, p[2]! - edge[2]!);
          expect(mineral.uvs[2 * k + 1]!, where).toBeCloseTo(up, 6);
          expect(up, where).toBeLessThanOrEqual(slope + 1e-6);
        }
      }
    }
  }
});

test("the laps' shade across a row of tiles has the mean the shader fades it to, and its filter keeps that mean", () => {
  const { fall, dark, riser, mean } = KIT_TILE_LAPS;
  const f = (t: number) => (1 - fall * t) * (t < riser ? 1 - dark : 1);
  // A fine numerical integral over one row.
  const steps = 200_000;
  let sum = 0;
  for (let i = 0; i < steps; i++) sum += f((i + 0.5) / steps);
  expect(sum / steps).toBeCloseTo(mean, 5);
  // The shader's integral and box filter (kitLapIntegral, kitLaps), as written there.
  const integral = (t: number) => {
    const c = Math.min(t, riser);
    return t - (fall / 2) * t * t - dark * (c - (fall / 2) * c * c);
  };
  const smoothstep = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const laps = (x: number, w: number) => {
    const h = Math.max(w, 1e-3) * 0.5;
    const base = Math.floor(x - h);
    const low = x - h - base;
    const high = x + h - base;
    const boxed = (mean * Math.floor(high) + integral(high - Math.floor(high)) - integral(low)) / (2 * h);
    return boxed + (mean - boxed) * smoothstep(0.25, 0.75, w);
  };
  expect(integral(1)).toBeCloseTo(mean, 12);
  const wrong: string[] = [];
  for (let i = 0; i < 2000; i++) {
    const x = (i / 2000) * 40;
    // Close to, the filter follows the pattern itself away from the riser's edges.
    const t = x - Math.floor(x);
    if (Math.abs(t - riser) > 0.01 && t > 0.01 && t < 0.99 && Math.abs(laps(x, 0.002) - f(t)) > 0.002) wrong.push(`near at ${x}`);
    // A row a pixel or smaller: exactly the mean.
    if (Math.abs(laps(x, 0.75) - mean) > 1e-9 || Math.abs(laps(x, 3.3) - mean) > 1e-9) wrong.push(`far at ${x}`);
  }
  // Averaged along the slope, the filtered shade keeps the mean at every footprint: no jump between near and far.
  for (const w of [0.002, 0.05, 0.2, 0.4, 0.6]) {
    let total = 0;
    const n = 30_000;
    for (let i = 0; i < n; i++) total += laps(((i + 0.5) / n) * 30, w);
    if (Math.abs(total / n - mean) > 2e-3) wrong.push(`the mean at footprint ${w}: ${total / n}`);
  }
  expect(wrong).toEqual([]);
});

test("a row with a cottage staggered back still walks from neighbor to neighbor, every cottage placed, and builds", () => {
  const template = LONGERON_CROSSING_DOCUMENT.objects.find((object) => object.id === "row-cottage-1")!;
  // Unturned 8 × 19 m cottages, the second set 9 m back: still against both its neighbors along half its depth.
  const objects = (
    [
      ["a", 0, 0],
      ["b", 8, 9],
      ["c", 16, 0],
      ["d", 24, 0],
    ] as const
  ).map(([id, x, z]) => ({
    ...template,
    id: `staggered-${id}`,
    transform: { position: { x, y: 2.8, z }, rotation: { x: 0, y: 0, z: 0 } },
    visual: { ...template.visual, scale: { x: 8, y: 5.6, z: 19 } },
  })) as Array<typeof template>;
  const ids = objects.map(({ id }) => id);
  expect(ids.map((id) => getCourseCottageNeighbors(objects).get(id))).toEqual([[false, true], [true, true], [true, true], [true, false]]);
  const rows = getCourseCottageRows(objects);
  const places = ids.map((id) => rows.get(id));
  expect(places.every(Boolean)).toBe(true);
  expect(places.map((place) => place!.place)).toEqual([0, 1, 2, 3]);
  places.slice(1).forEach((place, k) => {
    expect(place!.wash, ids[k + 1]).not.toBe(places[k]!.wash);
    expect(place!.frontPaint, ids[k + 1]).not.toBe(places[k]!.frontPaint);
  });
  expect(() => growCourseKitGeometry({ ...LONGERON_CROSSING_DOCUMENT, objects }, Infinity)).not.toThrow();
  expect(growCourseKitGeometry({ ...LONGERON_CROSSING_DOCUMENT, objects }, Infinity)!.blocks.length).toBeGreaterThan(0);
});

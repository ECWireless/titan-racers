import Module from "node:module";

import { expect, test } from "@playwright/test";

import {
  BACK_ROAD_BEECH,
  BACK_ROAD_FREE_DRIVE,
  BACK_ROAD_HALT,
  crossesBackRoadLine,
  getBackRoad,
  getBackRoadMarkers,
  passedBackRoadMarker,
  type BackRoadSlab,
} from "../src/game/course/course-back-road";
import {
  BACK_ROAD_MEADOW,
  getMeadowPatchGeometry,
  getMeadowSlots,
  meadowCellNearest,
  meadowDensity,
  meadowHeadDensity,
  meadowStandAt,
} from "../src/game/course/course-back-road-meadow";
import { addCourseBackRoad, BACK_ROAD_AHEAD, BACK_ROAD_NEAR } from "../src/game/course/course-back-road-scene";
import { getClearingFloor, getCourseClearingGateLeaves } from "../src/game/course/course-clearing";
import { getCourseModelMesh, loadBackRoadModelMeshes, loadCourseModelMeshes } from "../src/game/course/course-model-meshes";
import { COURSE_MODELS } from "../src/game/course/course-models";
import { getParkShadeTreeTrunk } from "../src/game/course/course-park-geometry";
import { LONGERON_CROSSING_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT } from "../src/game/course/course-document";
import { getCourseLand } from "../src/game/enclosure/course-hill";
import { getRoadTreeCells, getRoadTreeStrips, plantCourseTrees, type RoadTreePlanting } from "../src/game/enclosure/enclosure-structures";
import { parkTree, smoothstep, woodIndex } from "../src/game/enclosure/habitat-land";
import { SHADELESS_MAX, SHADELESS_PARKLAND_GLSL, setShadeless } from "../src/game/enclosure/habitat-glsl";
import { getEnclosureFrame, type Vector3 } from "../src/game/enclosure/island-three";
import { withRace } from "./helpers/course-race";
import { loadPlayCanvasForNode } from "./helpers/node-playcanvas";

const road = getBackRoad(LONGERON_CROSSING_DOCUMENT)!;
const slabs: BackRoadSlab[] = Array.from({ length: road.sliceCount }, (_, index) => road.slice(index).slabs).flat();

const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub = (a: Vector3, b: Vector3) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

// Slabs by where they stand along and across the lane, 4 m cells.
const cells = new Map<string, BackRoadSlab[]>();
const cellOf = (s: number, t: number) => `${Math.floor(s / 4)},${Math.floor(t / 4)}`;
for (const slab of slabs) {
  const { s, t } = road.toRoad(slab.center);
  const key = cellOf(s, t);
  cells.set(key, [...(cells.get(key) ?? []), slab]);
}

/**
 * The heights, along the floor's up there, of the tops of every slab under
 * a road point (within `reach` of their edges), above the road's own grade.
 */
function topsAt(s: number, t: number, reach = 0.01) {
  const ground = road.point(s, t, road.height(s, t));
  const up = road.upAt(s, t);
  const tops: number[] = [];
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      for (const slab of cells.get(`${Math.floor(s / 4) + i},${Math.floor(t / 4) + j}`) ?? []) {
        const offset = sub(ground, slab.center);
        if (Math.abs(dot(offset, slab.right)) > slab.halfExtents.x + reach) continue;
        if (Math.abs(dot(offset, slab.forward)) > slab.halfExtents.z + reach) continue;
        const facing = dot(up, slab.up);
        if (facing < 0.3) continue;
        const top = {
          x: slab.center.x + slab.up.x * slab.halfExtents.y,
          y: slab.center.y + slab.up.y * slab.halfExtents.y,
          z: slab.center.z + slab.up.z * slab.halfExtents.y,
        };
        tops.push(dot(sub(top, ground), slab.up) / facing);
      }
    }
  }
  return tops;
}

test("has no back road on a course with no village", () => {
  expect(getBackRoad(FALLS_VIEW_PARK_DOCUMENT)).toBeNull();
});

test("runs t toward the habitat's sunward axis, s along the lane away from the gate", () => {
  const frame = getEnclosureFrame(LONGERON_CROSSING_DOCUMENT.enclosure);
  for (const s of [20, 300, 600]) {
    const across = sub(road.point(s, 1), road.point(s, -1));
    const along = sub(road.point(s + 1, 0), road.point(s - 1, 0));
    expect(dot(across, frame.sunward) / 2).toBeCloseTo(1, 3);
    // +t is on the left of a kart driving out along +s, toward the halt:
    // up · (along × across) is then positive.
    const up = road.upAt(s, 0);
    const handed = dot(up, {
      x: along.y * across.z - along.z * across.y,
      y: along.z * across.x - along.x * across.z,
      z: along.x * across.y - along.y * across.x,
    });
    expect(handed).toBeGreaterThan(0);
    const back = road.toRoad(road.point(s, 3, 0.5));
    expect(back.s).toBeCloseTo(s, 4);
    expect(back.t).toBeCloseTo(3, 4);
    expect(back.above).toBeCloseTo(0.5, 4);
  }
});

test("joins the clearing's ground on its edge, level with its floor", () => {
  for (let t = -15; t <= 15; t += 0.5) {
    // Just outside the clearing, the road's ground stands, at the floor.
    let s = -20;
    while (Math.hypot(...Object.values(road.clearingAt(s, t))) < 220) s += 0.05;
    const tops = topsAt(s + 0.1, t);
    expect(tops.length, `t ${t}`).toBeGreaterThan(0);
    for (const top of tops) expect(Math.abs(top + road.height(s + 0.1, t)), `t ${t}`).toBeLessThan(0.005);
  }
});

test("steps no more than 5 mm between pieces where karts drive: the lane, its lay-by, and the halt's apron", () => {
  let worst = 0;
  const check = (s: number, t: number) => {
    const tops = topsAt(s, t);
    if (tops.length < 2) return;
    worst = Math.max(worst, Math.max(...tops) - Math.min(...tops));
  };
  for (let s = 0; s < 760; s += 0.23) {
    for (let t = -2.65; t <= 2.65; t += 0.17) check(s, t);
  }
  for (let s = 529; s <= 547; s += 0.23) {
    for (let t = 1.15; t <= 6.15; t += 0.17) check(s, t);
  }
  for (let s = 752.5; s <= 769.5; s += 0.23) {
    for (let t = -7.5; t <= 7.5; t += 0.17) {
      // The dock wall's foot leans with the valley way.
      if (s < road.footR + road.way.slope * t - 0.2) check(s, t);
    }
  }
  expect(worst).toBeLessThan(0.005);
});

test("steps no more than 2 cm between pieces anywhere on its ground, meadow, cut slopes, and the bank round the dock wall's ends too, but at the wall's face", () => {
  let worst = { at: "", step: 0 };
  for (let s = 0; s < 790; s += 0.37) {
    for (let t = -30; t <= 34; t += 0.29) {
      // The dock wall's face, its line leaning with the way.
      const foot = road.footR + road.way.slope * t;
      if (Math.abs(t) <= 15 && Math.abs(s - foot) < 0.6) continue;
      const tops = topsAt(s, t);
      if (tops.length < 2) continue;
      const step = Math.max(...tops) - Math.min(...tops);
      if (step > worst.step) worst = { at: `s ${s.toFixed(1)} t ${t.toFixed(2)} ${road.surfaceAt(s, t)}`, step };
    }
  }
  expect(worst.step, worst.at).toBeLessThan(0.02);
});

test("lays asphalt to the old lane's end, then two concrete tracks in short grass, and meadow beyond", () => {
  expect(road.surfaceAt(30, 0)).toBe("asphalt");
  // A mown verge beside the asphalt, then meadow, from the gate on.
  expect(road.surfaceAt(30, 2.5)).toBe("lawn");
  expect(road.surfaceAt(30, 6)).toBe("meadow");
  for (const s of [100, 300, 650]) {
    expect(road.surfaceAt(s, 0)).toBe("short-grass");
    expect(road.surfaceAt(s, 0.8)).toBe("concrete");
    expect(road.surfaceAt(s, -0.8)).toBe("concrete");
    expect(road.surfaceAt(s, 2)).toBe("short-grass");
    expect(road.surfaceAt(s, -2.5)).toBe("short-grass");
    expect(road.surfaceAt(s, -2.8)).toBe("meadow");
    expect(road.surfaceAt(s, -8)).toBe("meadow");
  }
  expect(road.surfaceAt(540, 4)).toBe("concrete");
  expect(road.surfaceAt(760, 0)).toBe("concrete");
  expect(road.surfaceAt(752, 0)).toBe("short-grass");
});

test("builds nothing until it starts, and a kart starts it only near its gate", () => {
  let touched = 0;
  const app = new Proxy({}, { get: () => (touched += 1) });
  const backRoad = addCourseBackRoad(app as never, LONGERON_CROSSING_DOCUMENT, {
    asphalt: {} as never,
    fence: {} as never,
    kit: () => {
      touched += 1;
      return { coat: {} as never, mineral: {} as never };
    },
    orchardGrass: {} as never,
    surfaceResolver: {} as never,
  })!;
  backRoad.grow(10, { x: 0, y: 0, z: 0 });
  expect(backRoad.started).toBe(false);
  expect(backRoad.road).toBeNull();
  expect(backRoad.timings).toHaveLength(0);
  // Near: on the lane inside the fence within BACK_ROAD_NEAR of the gate,
  // and not from anywhere in the village or on its grid.
  expect(backRoad.nears(road.point(-BACK_ROAD_NEAR + 1, 0))).toBe(true);
  expect(backRoad.nears(road.point(-BACK_ROAD_NEAR - 1, 0))).toBe(false);
  expect(backRoad.nears(LONGERON_CROSSING_DOCUMENT.start.position)).toBe(false);
  for (const object of LONGERON_CROSSING_DOCUMENT.objects) {
    if (object.category === "surface" && Math.hypot(object.transform.position.x, object.transform.position.z) < 150) {
      expect(backRoad.nears(object.transform.position), object.id).toBe(false);
    }
  }
  expect(touched).toBe(0);
});

test("ends a solo race at the orchard's edge, across the road's ground, outward only; a room's race has no line", () => {
  const solo = { room: false };
  // Where the asphalt ends and the tracks begin.
  expect(BACK_ROAD_FREE_DRIVE.line).toBe(62);
  expect(road.surfaceAt(61.9, 0.8)).toBe("asphalt");
  expect(road.surfaceAt(62.1, 0.8)).toBe("concrete");
  expect(crossesBackRoadLine({ s: 61.9, t: 0.8 }, { s: 62.1, t: 0.8 }, solo)).toBe(true);
  // Across the whole band, and not past it.
  expect(crossesBackRoadLine({ s: 61.9, t: -14.9 }, { s: 62.1, t: -14.9 }, solo)).toBe(true);
  expect(crossesBackRoadLine({ s: 61.9, t: 15.5 }, { s: 62.1, t: 15.5 }, solo)).toBe(false);
  // Judged where the move meets the line, not where it ends.
  expect(crossesBackRoadLine({ s: 61.99, t: 14.99 }, { s: 62.03, t: 15.01 }, solo)).toBe(true);
  expect(crossesBackRoadLine({ s: 61.99, t: 15.01 }, { s: 62.03, t: 14.99 }, solo)).toBe(false);
  // Turning back short of it, or coming home across it, ends nothing.
  expect(crossesBackRoadLine({ s: 40, t: 0 }, { s: 39.9, t: 0 }, solo)).toBe(false);
  expect(crossesBackRoadLine({ s: 62.1, t: 0 }, { s: 61.9, t: 0 }, solo)).toBe(false);
  expect(crossesBackRoadLine({ s: 61.9, t: 0.8 }, { s: 62.1, t: 0.8 }, { room: true })).toBe(false);
});

test("sets a free drive's kart at the last road marker it passed, facing the way it went", () => {
  const markers = getBackRoadMarkers(road);
  expect(markers.map(({ s }) => Math.round(s))).toEqual([62, 180, 300, 420, 540, 660, 763]);
  // On the left track's line, the lane's centre at the line and the halt.
  [0, 0.8, 0.8, 0.8, 0.8, 0.8, 0].forEach((t, index) => expect(markers[index]!.t).toBeCloseTo(t, 9));
  for (const { s, t } of markers.slice(1, -1)) expect(road.surfaceAt(s, t)).toBe("concrete");
  // The halt's marker stands on its apron, past the carrier (parked at
  // s 760 ± 1.2 beside the lane) and clear of the dock wall.
  const halt = markers.at(-1)!;
  expect(road.surfaceAt(halt.s, halt.t)).toBe("concrete");
  expect(halt.s).toBeGreaterThan(762);
  expect(halt.s).toBeLessThan(road.footR - 4);

  expect(passedBackRoadMarker(markers, { s: 179.9, t: 0.8 }, { s: 180.1, t: 0.8 })).toMatchObject({ s: 180, way: 1 });
  expect(passedBackRoadMarker(markers, { s: 300.1, t: -1 }, { s: 299.9, t: -1 })).toMatchObject({ s: 300, way: -1 });
  expect(passedBackRoadMarker(markers, { s: 200, t: 0 }, { s: 201, t: 0 })).toBeNull();
  // Off the road's ground, a kart passes nothing.
  expect(passedBackRoadMarker(markers, { s: 179.9, t: 20 }, { s: 180.1, t: 20 })).toBeNull();
  // Back in through the gate: on the lane inside it, facing the village.
  expect(passedBackRoadMarker(markers, { s: 0.1, t: 0.4 }, { s: -0.1, t: 0.4 })).toEqual({ s: -6, t: 0, way: -1 });
  expect(passedBackRoadMarker(markers, { s: -0.1, t: 0.4 }, { s: 0.1, t: 0.4 })).toBeNull();
});

test("files every box in one slice, the one the scene finds its chunk by", () => {
  const filed = Array.from({ length: road.sliceCount }, (_, index) => road.slice(index).boxes.map((box) => [box, index] as const)).flat();
  expect(filed.length).toBe(road.boxes.length);
  for (const [box, index] of filed) expect(road.sliceOfBox(box.s), box.name).toBe(index);
});

test("bars its pipe solid at once, drawn plain, while its models' files load", async () => {
  // As in a worker of its own (course-river-road.spec.ts says why).
  const global = globalThis as { Ammo?: unknown };
  const ammo = global.Ammo;
  delete global.Ammo;
  const engine = await loadPlayCanvasForNode();
  const { addCourseBackRoad: addScene } = await import("../src/game/course/course-back-road-scene");
  const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 1, id: "back-road-spec", removeEventListener: () => undefined, style: {}, width: 1 } as unknown as HTMLCanvasElement;
  const app = new engine.AppBase(canvas);
  const options = new engine.AppOptions();
  options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
  options.componentSystems = [engine.RenderComponentSystem, engine.CollisionComponentSystem, engine.RigidBodyComponentSystem, engine.LightComponentSystem];
  app.init(options);
  try {
    const material = () => new engine.StandardMaterial();
    const scene = addScene(app, LONGERON_CROSSING_DOCUMENT, {
      asphalt: material(),
      // Never come.
      backRoadModels: () => new Promise<void>(() => undefined),
      fence: { mesh: material(), steel: material() },
      kit: () => ({ coat: material(), mineral: material() }),
      orchardGrass: material(),
      surfaceResolver: { addStandaloneSurface: () => undefined } as never,
    })!;
    scene.start();
    const bar = road.boxes.find(({ name }) => name === "back-road-pipe-bar-1")!;
    const kart = road.point(bar.s, 0, road.height(bar.s, 0) + 0.3);
    const plain = () => app.root.find((node) => node.name.endsWith("-bars"));
    for (let k = 0; k < 2000 && plain().length === 0; k++) scene.grow(20, kart);
    expect(app.root.find((node) => node.name.startsWith("course-back-road-pipe-bar-"))).toHaveLength(BACK_ROAD_HALT.pipe.bars.length);
    expect(plain()).toHaveLength(1);
    expect((plain()[0] as import("playcanvas").Entity).render!.meshInstances[0]!.mesh.vertexBuffer.numVertices).toBe(24 * BACK_ROAD_HALT.pipe.bars.length);
    scene.destroy();
  } finally {
    app.destroy();
    if (ammo !== undefined) global.Ammo = ammo;
  }
});

test("works its road out a few milliseconds a frame, but at once for a kart that nears the gate", async () => {
  await withRace(({ makeWorld }) => {
    const begin = () => {
      const world = makeWorld(LONGERON_CROSSING_DOCUMENT);
      world.layGround();
      const scene = world.backRoad!;
      scene.start();
      expect([scene.started, scene.road, scene.mouth, scene.built, scene.trees]).toEqual([true, null, null, false, null]);
      return { scene, world };
    };
    const { scene, world } = begin();
    const away = road.point(-BACK_ROAD_NEAR + 1, 0);
    let frames = 0;
    for (; !scene.road; frames++) scene.grow(0, away);
    expect(frames).toBeGreaterThan(8);
    // The very road worked out in one go.
    const made = scene.road as typeof road;
    expect(made.boxes).toEqual(road.boxes);
    expect(made.slices).toEqual(road.slices);
    expect(made.asphalt()).toEqual(road.asphalt());
    for (let index = 0; index < road.sliceCount; index++) expect(made.slice(index)).toEqual(road.slice(index));
    world.destroy();

    const near = begin();
    near.scene.grow(0, road.point(-BACK_ROAD_AHEAD + 1, 0));
    expect(near.scene.road).not.toBeNull();
    near.world.destroy();
  });
});

test("draws each of its models over its solids: nothing proud of them by over 2 cm where a kart reaches, below 0.4 m", async () => {
  await Promise.all([loadCourseModelMeshes(), loadBackRoadModelMeshes()]);
  // How far a course point lies outside a box, on its worst axis in the box's own frame; negative inside.
  const outside = (box: (typeof road.boxes)[number], p: Vector3) => {
    const d = sub(p, box.center);
    return Math.max(Math.abs(dot(d, box.right)) - box.halfExtents.x, Math.abs(dot(d, box.up)) - box.halfExtents.y, Math.abs(dot(d, box.forward)) - box.halfExtents.z);
  };
  // Each model's solids: hidden boxes in its place; the pipe's ends' are
  // its tube's, which runs on through each headwall and round the screen.
  const SOLIDS: Record<string, RegExp> = {
    fingerpost: /^back-road-fingerpost$/,
    "fruit-carrier": /^back-road-carrier-/,
    "halt-shelter": /^back-road-(shelter|crates)-/,
    "pipe-headwall": /^back-road-(headwall-|pipe-\d)/,
    "pipe-screen": /^back-road-(pipe-bar-|pipe-\d)/,
  };
  expect(road.models.map(({ model }) => model).sort()).toEqual(["fingerpost", "fruit-carrier", "halt-shelter", "pipe-headwall", "pipe-headwall", "pipe-screen"]);
  const worst: string[] = [];
  for (const placed of road.models) {
    const solids = road.boxes.filter((box) => SOLIDS[placed.model]!.test(box.name));
    for (const solid of solids) {
      expect(solid.hidden, solid.name).toBe(true);
      expect(solid.kind, solid.name).toBe(solid.name.startsWith("back-road-pipe-") && !solid.name.includes("bar") ? "drivable" : "solid");
    }
    const { meshes } = getCourseModelMesh(placed.model);
    const lift = COURSE_MODELS[placed.model].size.y / 2;
    let most = -Infinity;
    for (const { positions } of [meshes.mineral, meshes.coat]) {
      for (let i = 0; i < positions.length; i += 3) {
        const [x, y, z] = [positions[i]!, positions[i + 1]! + lift, positions[i + 2]!];
        if (y >= 0.4) continue;
        const p = {
          x: placed.at.x + placed.x.x * x + placed.y.x * y + placed.z.x * z,
          y: placed.at.y + placed.x.y * x + placed.y.y * y + placed.z.y * z,
          z: placed.at.z + placed.x.z * x + placed.y.z * y + placed.z.z * z,
        };
        const out = Math.min(...solids.map((solid) => outside(solid, p)));
        // The screen's frame inside the bore stands up to 3.5 cm off its
        // tube's flat planks, behind its bars, which no kart's nose passes.
        if (placed.model === "pipe-screen" && Math.hypot(x, y - lift) < 0.6 && out <= 0.035) continue;
        most = Math.max(most, out);
      }
    }
    worst.push(`${placed.model} ${(most * 100).toFixed(2)} cm`);
    expect(most, placed.model).toBeGreaterThan(-Infinity);
    expect.soft(most, placed.model).toBeLessThanOrEqual(0.02);
  }
  console.log(`furthest outside its solids below 0.4 m: ${worst.join(", ")}`);
  // The carrier leaves its way under it, 1.44 m wide and 0.30 m high,
  // between its wheels and under its deck.
  const carrier = road.models.find(({ model }) => model === "fruit-carrier")!;
  const parts = road.boxes.filter((box) => box.name.startsWith("back-road-carrier-"));
  for (const along of [-1.1, 0, 1.1]) {
    for (const across of [-0.72, 0, 0.72]) {
      for (const rise of [0.02, 0.15, 0.29]) {
        const p = { x: carrier.at.x + carrier.x.x * across + carrier.y.x * rise + carrier.z.x * along, y: carrier.at.y + carrier.x.y * across + carrier.y.y * rise + carrier.z.y * along, z: carrier.at.z + carrier.x.z * across + carrier.y.z * rise + carrier.z.z * along };
        for (const part of parts) expect(outside(part, p), `${part.name} at ${along}, ${across}, ${rise}`).toBeGreaterThan(0);
      }
    }
  }
  // The gate's modelled leaf fills its door's box, and no more.
  const leaf = getCourseModelMesh("field-gate-leaf").meshes.coat.positions;
  for (const { size } of getCourseClearingGateLeaves(LONGERON_CROSSING_DOCUMENT.enclosure)) {
    (["x", "y", "z"] as const).forEach((axis, k) => {
      let reach = 0;
      for (let i = k; i < leaf.length; i += 3) reach = Math.max(reach, Math.abs(leaf[i]!));
      expect(reach, axis).toBeCloseTo(size[axis] / 2, 3);
    });
  }
});

test("grows its meadow about the kart: dense near, thinning to nothing by 25 m, in one draw of at most 12,000 triangles", () => {
  const M = BACK_ROAD_MEADOW;
  expect(meadowDensity(0)).toBe(M.dense);
  expect(meadowDensity(M.near)).toBe(M.dense);
  expect(meadowDensity(M.gone)).toBe(0);
  for (let d = 0; d < 30; d += 0.25) {
    expect(meadowDensity(d + 0.25)).toBeLessThanOrEqual(meadowDensity(d));
    expect(meadowHeadDensity(d)).toBeLessThanOrEqual(meadowDensity(d));
  }
  // Every cell with slots enough for the densest the meadow can be in it,
  // and every cell the meadow could thicken past its least left in.
  const slots = getMeadowSlots();
  for (const { ci, cj, heads, leaves } of slots) {
    const nearest = meadowCellNearest(ci, cj);
    expect(leaves).toBeGreaterThanOrEqual(meadowDensity(nearest) - 1e-9);
    expect(heads).toBeGreaterThanOrEqual(meadowHeadDensity(nearest) - 1e-9);
  }
  const reach = Math.ceil(M.gone) + 1;
  for (let ci = -reach - 1; ci <= reach + 1; ci++) {
    for (let cj = -reach - 1; cj <= reach + 1; cj++) {
      if (meadowDensity(meadowCellNearest(ci, cj)) >= M.least) expect(slots.some((slot) => slot.ci === ci && slot.cj === cj), `${ci}, ${cj}`).toBe(true);
    }
  }
  const patch = getMeadowPatchGeometry();
  expect(patch.indices.length / 3).toBe(patch.triangles);
  expect(patch.triangles).toBeLessThanOrEqual(M.triangles);
  console.log(`meadow: ${slots.length} cells, ${patch.triangles} triangles, ${patch.positions.length / 3} vertices`);
  // Blades between a hand's height and a kart's roof.
  expect(M.height[0]).toBeGreaterThanOrEqual(0.25);
  expect(M.height[1]).toBeLessThanOrEqual(0.45);
  expect(M.height[1] * M.short).toBeLessThanOrEqual(0.1);
});

test("stands its meadow on meadow only: short on mown grass, none on anything built", () => {
  // The shader's rule, up to the halt's level, against the road's own surfaces.
  for (let s = 0.5; s < 756; s += 3.7) {
    for (let t = -14.5; t <= 14.5; t += 0.23) {
      const surface = road.surfaceAt(s, t);
      const stand = meadowStandAt(s, t);
      if (surface === "meadow") expect(stand, `${s}, ${t}`).toBe(1);
      else if (surface === "concrete" || surface === "asphalt" || surface === "paving") expect(stand, `${s}, ${t}`).toBe(0);
      else expect(stand, `${s}, ${t} ${surface}`).toBe(BACK_ROAD_MEADOW.short);
    }
  }
});

test("stands a trunk solid at the foot of every distant tree on its ground, and none elsewhere", () => {
  // Every tree the distant view plants, with those the road adds, placed
  // on the road; but where the road leaves no room for one.
  const planted = plantCourseTrees(LONGERON_CROSSING_DOCUMENT, null, { ...road.treeRun, added: false });
  const { floor } = getClearingFloor(LONGERON_CROSSING_DOCUMENT.enclosure);
  const { place } = getCourseLand(LONGERON_CROSSING_DOCUMENT);
  const onGround: Array<{ s: number; t: number }> = [];
  for (let i = 0; i < planted.length; i += 8) {
    const { s, t } = road.toRoad(floor(planted[i]! - place.axial, planted[i + 1]! - place.across));
    const cell = [Math.floor(planted[i]! / 30), Math.floor(planted[i + 1]! / 30)];
    if (road.onGround(s, t) && !road.shadeless.some(([x, y]) => x === cell[0] && y === cell[1])) onGround.push({ s, t });
  }
  expect(onGround.length).toBeGreaterThan(0);
  expect(road.trees).toHaveLength(onGround.length);
  // One box each, the course beech's about its trunk and root flare,
  // scaled with the beech drawn there, upright on the road's ground at its
  // foot, from below it to the beech's 3 m up; a tree's, which the chase
  // camera looks past.
  const trunks = road.boxes.filter((item) => item.name.startsWith("back-road-tree-trunk-"));
  expect(trunks).toHaveLength(onGround.length);
  expect(road.beeches).toHaveLength(onGround.length);
  for (const tree of onGround) {
    const at = trunks.filter((item) => {
      const p = road.toRoad(item.center);
      return Math.hypot(p.s - tree.s, p.t - tree.t) < 0.05;
    });
    expect(at).toHaveLength(1);
    const beech = road.beeches.find((each) => Math.hypot(each.s - tree.s, each.t - tree.t) < 1e-6)!;
    expect(beech).toBeDefined();
    const ground = road.height(tree.s, tree.t);
    expect(road.toRoad(beech.at).above).toBeCloseTo(ground - BACK_ROAD_BEECH.sink, 6);
    const trunk = getParkShadeTreeTrunk(BACK_ROAD_BEECH.seed);
    for (const item of at) {
      expect(item.kind).toBe("solid");
      expect(item.tree).toBe(true);
      expect(dot(item.up, road.upAt(tree.s, tree.t))).toBeGreaterThan(0.9999);
      expect(road.toRoad(item.center).above - item.halfExtents.y).toBeLessThan(ground - 0.1);
      expect(road.toRoad(item.center).above + item.halfExtents.y).toBeCloseTo(ground - BACK_ROAD_BEECH.sink + 3 * BACK_ROAD_BEECH.scale, 3);
      expect(item.halfExtents.x).toBeCloseTo(trunk.halfExtents[0] * BACK_ROAD_BEECH.scale, 6);
      expect(item.halfExtents.z).toBeCloseTo(trunk.halfExtents[2] * BACK_ROAD_BEECH.scale, 6);
    }
  }
  // Its ground there is where the view stands the tree's foot.
  for (const tree of road.trees) expect(road.natural(tree.s, tree.t) + tree.rise).toBeCloseTo(road.height(tree.s, tree.t), 6);
});

test("plants trees along the road out to the halt, a strip a step, adding to the load's planting without changing it, and leaves at most 8 single trees' shades with no tree", () => {
  const base = plantCourseTrees(LONGERON_CROSSING_DOCUMENT);
  const all = plantCourseTrees(LONGERON_CROSSING_DOCUMENT, null, { ...road.treeRun, added: false });
  const added = plantCourseTrees(LONGERON_CROSSING_DOCUMENT, null, road.treeRun);
  // The load's planting is untouched: the road's adds to it, in order.
  expect(added.length).toBeGreaterThan(0);
  expect(all.length).toBe(base.length + added.length);
  // Planted a strip at a time, the same trees.
  const { strips } = getRoadTreeStrips(LONGERON_CROSSING_DOCUMENT, road.treeRun, 8);
  const sliced = strips.flatMap((region) => [...plantCourseTrees(LONGERON_CROSSING_DOCUMENT, region, road.treeRun)]);
  expect(new Set(chunked(sliced))).toEqual(new Set(chunked([...added])));
  // Every single tree's shade within 300 m of the road that shows on
  // grass has its tree, or is among the road's shadeless cells.
  const cells: NonNullable<RoadTreePlanting["cells"]> = [];
  plantCourseTrees(LONGERON_CROSSING_DOCUMENT, null, { ...road.treeRun, cells });
  const trees = new Set(chunked([...all]).map((tree) => tree.split(",").slice(0, 2).join(",")));
  const bare = cells.filter((cell) => cell.bare);
  for (const cell of cells.filter((each) => each.planted)) expect(trees.has(`${Math.fround(cell.at[0])},${Math.fround(cell.at[1])}`), cell.cell.join(",")).toBe(true);
  const shadeless = [...road.shadeless, ...bare.map((cell) => cell.cell)];
  console.log(`trees: ${base.length / 8} at load (${added.length / 8} more along the road); shadeless: ${JSON.stringify(shadeless)}`);
  expect(cells.length).toBeGreaterThan(40);
  expect(new Set(shadeless.map((cell) => cell.join(","))).size).toBeLessThanOrEqual(SHADELESS_MAX);
});

test("paints each single tree's shade within 300 m of the road under a tree it draws, and draws no single tree there off its shade", () => {
  // As the road plants them (course-back-road-scene.ts): a strip a step,
  // with the view's own trees, its record of the cells, and those left bare.
  const base = plantCourseTrees(LONGERON_CROSSING_DOCUMENT);
  const { seed, strips } = getRoadTreeStrips(LONGERON_CROSSING_DOCUMENT, road.treeRun, 8);
  const cells: NonNullable<RoadTreePlanting["cells"]> = [];
  const beyond: number[] = [];
  for (const region of strips) {
    const run = { ...road.treeRun, cells: [] as NonNullable<RoadTreePlanting["cells"]> };
    const planted = plantCourseTrees(LONGERON_CROSSING_DOCUMENT, region, run);
    for (let i = 0; i < planted.length; i += 8) {
      const { s, t } = road.toRoadPlan(planted[i]!, planted[i + 1]!);
      if (!road.onGround(s, t)) beyond.push(planted[i]!, planted[i + 1]!);
    }
    cells.push(...run.cells);
  }
  const shadeless = [...road.shadeless, ...cells.filter((cell) => cell.bare).map((cell) => cell.cell)];
  const { box, data } = getRoadTreeCells(strips, seed, cells, shadeless);
  const drawn: Array<[number, number]> = [];
  for (let i = 0; i < base.length; i += 8) drawn.push([base[i]!, base[i + 1]!]);
  for (let i = 0; i < road.addedTrees.length; i += 8) drawn.push([road.addedTrees[i]!, road.addedTrees[i + 1]!]);
  for (let i = 0; i < beyond.length; i += 2) drawn.push([beyond[i]!, beyond[i + 1]!]);
  const left = new Set(shadeless.map((cell) => cell.join(",")));
  // A cell's shade as SHADELESS_PARKLAND_GLSL paints it: from the road's
  // record inside its box; beyond it, from the hashes in single precision,
  // as the land's shader works them out.
  const shadeAt = (cx: number, cy: number): [number, number] | null => {
    if (left.has(`${cx},${cy}`)) return null;
    const x = cx - box[0];
    const y = cy - box[1];
    if (x >= 0 && y >= 0 && x < box[2] && y < box[3]) {
      const k = (y * box[2] + x) * 4;
      return data[k + 2]! > 127 ? [(cx + 0.25 + (0.5 * data[k]!) / 255) * 30, (cy + 0.25 + (0.5 * data[k + 1]!) / 255) * 30] : null;
    }
    const at: [number, number] = [(cx + 0.25 + 0.5 * singleHash(cx + seed, cy + seed)) * 30, (cy + 0.25 + 0.5 * singleHash(cx + 7, cy + 7)) * 30];
    const chance = 0.08 + 0.5 * smoothstep(0.7, 0.9, woodIndex(at[0], at[1], seed));
    return singleHash(cx + 3, cy + 3) <= Math.fround(chance) ? at : null;
  };
  const span = road.treeRun.to - road.treeRun.from;
  const near = (qx: number, qy: number) => {
    const { s, t } = road.toRoadPlan(qx, qy);
    return Math.hypot(Math.max(-s, s - span, 0), t) < 300;
  };
  const xs = drawn.map(([x]) => x);
  const ys = drawn.map(([, y]) => y);
  let checked = 0;
  for (let cx = Math.floor(Math.min(...xs) / 30); cx <= Math.floor(Math.max(...xs) / 30); cx++) {
    for (let cy = Math.floor(Math.min(...ys) / 30); cy <= Math.floor(Math.max(...ys) / 30); cy++) {
      const shade = shadeAt(cx, cy);
      if (shade && near(shade[0], shade[1])) {
        checked++;
        expect(drawn.some(([x, y]) => Math.hypot(x - shade[0], y - shade[1]) < 1), `shade ${cx},${cy} with no tree`).toBe(true);
      }
    }
  }
  // Every single tree drawn near it stands on its own shade.
  for (const [x, y] of drawn) {
    const cell = [Math.floor(x / 30), Math.floor(y / 30)] as const;
    const single = parkTree(cell[0], cell[1], seed);
    if (!single || Math.hypot(single.at[0] - x, single.at[1] - y) > 1e-2 || !near(x, y)) continue;
    const shade = shadeAt(cell[0], cell[1]);
    expect(shade !== null && Math.hypot(shade[0] - x, shade[1] - y) < 1, `tree ${cell.join(",")} off its shade`).toBe(true);
  }
  expect(checked).toBeGreaterThan(40);
});

/** habitat-glsl.ts's hash as a shader works it out, in single precision. */
function singleHash(x: number, y: number) {
  const f = Math.fround;
  const fract = (value: number) => f(value - Math.floor(value));
  const px = fract(f(f(x) * f(0.1031)));
  const py = fract(f(f(y) * f(0.1031)));
  const k = f(33.33);
  const d = f(f(f(px * f(py + k)) + f(py * f(px + k))) + f(px * f(px + k)));
  return fract(f(f(f(px + d) + f(py + d)) * f(px + d)));
}

test("paints no single tree's shade in the road's shadeless cells, and none of the road's code is in a park's shell, with or without the village, and the cells it sets are the road's", async () => {
  // The enclosure view imports its tree images, which a node spec cannot
  // load: stand them in before importing it.
  const extensions = (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions;
  for (const extension of [".jpg", ".png"]) {
    extensions[extension] = (module) => (module.exports = { __esModule: true, default: { src: "" } });
  }
  const { getEnclosureShellPS } = await import("../src/game/enclosure/enclosure-view");
  expect(SHADELESS_PARKLAND_GLSL).toContain("tree *= shaded(treeCell, seed);");
  // The road's code, all of it in a village's own shell, none in a park's,
  // whether or not it sees the village: a park's land draws as it did
  // before the road, its single trees' shade hard-edged, and never discards.
  const roads = ["shadeWander(toTree", "keptTree", "shaded(", "uRoadBand", "uTreeCells", "vRelief"];
  for (const other of [null, "park"] as const) {
    const village = getEnclosureShellPS("village", other);
    for (const code of roads) expect(village).toContain(code);
    expect(village).toContain("if (vRelief > 0.5 && !gl_FrontFacing && uRoadBand.w < 0.5) discard;");
  }
  for (const other of [null, "village"] as const) {
    const park = getEnclosureShellPS("park", other);
    for (const code of roads) expect(park).not.toContain(code);
    expect(park).not.toContain("discard");
    expect(park).toContain("* inside(length(q - treeAt) - 5.0, pixel);");
    // Only the village's orchard, seen from the park, wanders its shades.
    expect(park.includes("float shadeWander(")).toBe(other === "village");
  }
  // What a material is given for the cells, read back as the shader reads it.
  const cells: Array<[number, number]> = [[409, 10], [411, 27], [416, 10]];
  const given = new Map<string, unknown>();
  setShadeless({ setParameter: (name, value) => given.set(name, value) }, 2, cells);
  const list = given.get("uShadeless[0]") as Float32Array;
  const read: string[] = [];
  for (let i = 0; i < list.length; i += 2) if (list[i]! < 1e8) read.push(`${list[i]},${list[i + 1]}`);
  expect(read).toEqual(cells.map((cell) => cell.join(",")));
  expect(given.get("uShadelessSeed")).toBe(2);
  expect(given.get("uShadelessBox")).toEqual([409, 10, 416, 27]);
});

function chunked(data: number[]) {
  const out: string[] = [];
  for (let i = 0; i < data.length; i += 8) out.push(data.slice(i, i + 8).join(","));
  return out;
}

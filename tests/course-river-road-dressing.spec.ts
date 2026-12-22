import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import type { BackRoadBox, BackRoadModel } from "../src/game/course/course-back-road";
import { FALLS_VIEW_PARK_DOCUMENT } from "../src/game/course/course-document";
import { COURSE_MODELS, type RiverRoadModel } from "../src/game/course/course-models";
import { getRiverRoad } from "../src/game/course/course-river-road";
import { RIVER_ROAD_BOARDWALK } from "../src/game/course/course-river-road-plan";
import type { Vector3 } from "../src/game/enclosure/island-three";
import { loadPlayCanvasForNode } from "./helpers/node-playcanvas";

// The river road's dressing in its scene, its models' files loaded (in a
// file of its own: course-river-road.spec.ts's scenes keep them from
// loading).

const PARK = FALLS_VIEW_PARK_DOCUMENT;

const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub = (a: Vector3, b: Vector3) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
/** A course point in a placed model's own frame, from its foot's middle. */
const inModel = ({ at, x, y, z }: BackRoadModel, p: Vector3) => {
  const d = sub(p, at);
  return { x: dot(d, x), y: dot(d, y), z: dot(d, z) };
};
/** A box's eight corners. */
const corners = ({ center, forward, halfExtents, right, up }: BackRoadBox) =>
  [-1, 1].flatMap((i) =>
    [-1, 1].flatMap((j) =>
      [-1, 1].map((k) => ({
        x: center.x + right.x * halfExtents.x * i + up.x * halfExtents.y * j + forward.x * halfExtents.z * k,
        y: center.y + right.y * halfExtents.x * i + up.y * halfExtents.y * j + forward.y * halfExtents.z * k,
        z: center.z + right.z * halfExtents.x * i + up.z * halfExtents.y * j + forward.z * halfExtents.z * k,
      })),
    ),
  );

test("draws its near models and reeds only about the kart, and its gateway and outlet from afar", async () => {
  const before = process.env.NEXT_PUBLIC_RIVER_ROAD;
  process.env.NEXT_PUBLIC_RIVER_ROAD = "1";
  // Without the Ammo another file of the worker's may leave on the global,
  // which would half-wake PlayCanvas's rigid bodies: as in a worker of its own.
  const global = globalThis as { Ammo?: unknown };
  const ammo = global.Ammo;
  delete global.Ammo;
  try {
    const road = getRiverRoad(PARK)!;
    const S = road.stations;
    const engine = await loadPlayCanvasForNode();
    const { addCourseBackRoad } = await import("../src/game/course/course-back-road-scene");
    // The same module the scene loads its models' files into.
    const { getRiverRoadModelMesh } = await import("../src/game/course/course-model-meshes");
    const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 1, id: "river-road-dressing-spec", removeEventListener: () => undefined, style: {}, width: 1 } as unknown as HTMLCanvasElement;
    const app = new engine.AppBase(canvas);
    const options = new engine.AppOptions();
    options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
    options.componentSystems = [engine.RenderComponentSystem, engine.CollisionComponentSystem, engine.RigidBodyComponentSystem, engine.LightComponentSystem];
    app.init(options);
    const material = () => new engine.StandardMaterial();
    const scene = addCourseBackRoad(app, PARK, {
      asphalt: material(),
      kit: () => ({ coat: material(), mineral: material() }),
      orchardGrass: material(),
      surfaceResolver: { addStandaloneSurface: () => undefined } as never,
    })!;
    const at = (s: number) => road.point(s, 0, road.height(s, 0) + 0.3);
    const ahead = (s: number): Vector3 => {
      const [p, q] = [road.point(s, 0), road.point(s + 1, 0)];
      return { x: q.x - p.x, y: q.y - p.y, z: q.z - p.z };
    };
    const s = (S.board + S.landing) / 2;
    scene.settle(at(s));
    // Grown until all of it stands, the model files loading meanwhile.
    for (let k = 0; k < 400 && !scene.built; k++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      for (let j = 0; j < 100 && !scene.built; j++) scene.grow(20, at(s));
    }
    expect(scene.built).toBe(true);
    scene.frame(at(s), ahead(s), at(s - 4), 0);
    const near = app.root.findByName("course-river-road-near-coat") as pc.Entity;
    const reeds = app.root.findByName("course-river-road-reeds-coat") as pc.Entity;
    // On the boardwalk, a run of each is drawn: never all of it.
    for (const drawing of [near, reeds]) {
      expect(drawing.enabled).toBe(true);
      const { mesh } = drawing.render!.meshInstances[0]!;
      expect(mesh.primitive[0]!.count).toBeGreaterThan(0);
      expect(mesh.primitive[0]!.count).toBeLessThan(mesh.indexBuffer[0]!.numIndices);
    }
    // The jetty's and its head's bays, widened to them: their edges, kept
    // 0.1 m square, lie on their solids (from half the walk's width
    // between them out), and their piles keep their round.
    const nearMineral = app.root.findByName("course-river-road-near-mineral") as pc.Entity;
    const { mesh: walks } = nearMineral.render!.meshInstances[0]!;
    const vertexData = new Float32Array(walks.vertexBuffer.storage as ArrayBuffer);
    const stride = walks.vertexBuffer.format.size / 4;
    const positionAt = walks.vertexBuffer.format.elements.find(({ name }) => name === engine.SEMANTIC_POSITION)!.offset / 4;
    let first = 0;
    const widened: Array<{ half: number; vertices: Vector3[] }> = [];
    for (const placed of road.near) {
      const count = getRiverRoadModelMesh(placed.model as RiverRoadModel).meshes.mineral.positions.length / 3;
      if (placed.model === "boardwalk-bay" && placed.scale!.z > 1.001) {
        const vertices = Array.from({ length: count }, (_, v) => {
          const o = (first + v) * stride + positionAt;
          return inModel(placed, { x: vertexData[o]!, y: vertexData[o + 1]!, z: vertexData[o + 2]! });
        });
        widened.push({ half: (placed.scale!.z * COURSE_MODELS["boardwalk-bay"].size.z) / 2 - RIVER_ROAD_BOARDWALK.edge, vertices });
      }
      first += count;
    }
    expect(new Set(widened.map(({ half }) => half.toFixed(3)))).toEqual(new Set(["1.100", "1.200"]));
    for (const { half, vertices } of widened) {
      for (const side of [1, -1]) {
        const edges = vertices.filter(({ y, z }) => y > 0.65 && z * side > 0.5).map(({ z }) => Math.abs(z));
        expect(Math.min(...edges)).toBeCloseTo(half, 3);
        expect(Math.max(...edges)).toBeCloseTo(half + RIVER_ROAD_BOARDWALK.edge, 3);
        const pile = vertices.filter(({ y, z }) => y < 0.4 && z * side > 0.5).map(({ z }) => Math.abs(z));
        expect(Math.max(...pile) - Math.min(...pile)).toBeCloseTo(0.097, 3);
      }
    }
    // Each boat's five solids reach as far as its hull, within a few centimeters.
    const boxes = Array.from({ length: road.sliceCount }, (_, index) => road.slice(index).boxes).flat();
    const boats = road.models.filter(({ model }) => model.startsWith("rowing-boat-"));
    expect(boats).toHaveLength(3);
    for (const [k, boat] of boats.entries()) {
      const { size } = COURSE_MODELS[boat.model];
      const { meshes } = getRiverRoadModelMesh(boat.model as RiverRoadModel);
      const hull = { x: [Infinity, -Infinity], y: [Infinity, -Infinity], z: [Infinity, -Infinity] };
      for (const { positions } of [meshes.coat, meshes.mineral]) {
        for (let i = 0; i < positions.length; i += 3) {
          const p = { x: positions[i]!, y: positions[i + 1]! + size.y / 2, z: positions[i + 2]! };
          for (const axis of ["x", "y", "z"] as const) hull[axis] = [Math.min(hull[axis][0]!, p[axis]), Math.max(hull[axis][1]!, p[axis])];
        }
      }
      const solids = boxes.filter(({ name }) => name.startsWith(`river-road-boat-${k + 1}-`));
      expect(solids).toHaveLength(5);
      const held = { x: [Infinity, -Infinity], y: [Infinity, -Infinity], z: [Infinity, -Infinity] };
      for (const corner of solids.flatMap(corners)) {
        const p = inModel(boat, corner);
        for (const axis of ["x", "y", "z"] as const) held[axis] = [Math.min(held[axis][0]!, p[axis]), Math.max(held[axis][1]!, p[axis])];
      }
      for (const axis of ["x", "y", "z"] as const) {
        for (const end of [0, 1]) expect(Math.abs(held[axis][end]! - hull[axis][end]!), `boat ${k + 1} ${axis}${end}`).toBeLessThan(0.05);
      }
    }
    // Out on the meadow, with no water near, no reeds are drawn; the gateway's posts and the outlet are.
    const meadow = S.gateway + 40;
    scene.frame(at(meadow), ahead(meadow), at(meadow - 4), 1);
    expect(reeds.enabled).toBe(false);
    for (const finish of ["mineral", "coat"]) expect((app.root.findByName(`course-back-road-lawn-${finish}`) as pc.Entity).enabled).toBe(true);
    // The outlet itself among them: the lawn's stone holds every arch's bay whole, and reaches each.
    const lawn = road.models.filter(({ group }) => group === "lawn");
    const outlets = lawn.filter(({ model }) => model === "river-outlet-bay");
    expect(outlets.length).toBeGreaterThan(0);
    const { mesh: stone } = (app.root.findByName("course-back-road-lawn-mineral") as pc.Entity).render!.meshInstances[0]!;
    const vertexCount = (placed: BackRoadModel) => getRiverRoadModelMesh(placed.model as RiverRoadModel).meshes.mineral.positions.length / 3;
    expect(vertexCount(outlets[0]!)).toBeGreaterThan(100);
    expect(stone.vertexBuffer.numVertices).toBe(lawn.reduce((sum, placed) => sum + vertexCount(placed), 0));
    for (const { at: foot } of outlets) expect(stone.aabb.containsPoint(new engine.Vec3(foot.x, foot.y, foot.z))).toBe(true);
    // Far from every near model, the near drawing is off.
    const farAway = Array.from({ length: Math.floor(S.end) }, (_, k) => k).find((k) => {
      const ahead12 = road.point(k + 12, 0);
      return road.near.every(({ at: p }) => Math.hypot(p.x - ahead12.x, p.y - ahead12.y, p.z - ahead12.z) > 40);
    });
    expect(farAway).toBeDefined();
    scene.frame(at(farAway!), ahead(farAway!), at(farAway! - 4), 2);
    expect(near.enabled).toBe(false);
    expect(nearMineral.enabled).toBe(false);
    scene.destroy();
    app.destroy();
  } finally {
    if (ammo !== undefined) global.Ammo = ammo;
    if (before === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
    else process.env.NEXT_PUBLIC_RIVER_ROAD = before;
  }
});

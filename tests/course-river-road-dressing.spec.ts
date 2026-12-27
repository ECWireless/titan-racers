import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { BACK_ROAD_HALT, type BackRoadBox, type BackRoadModel } from "../src/game/course/course-back-road";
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

/**
 * The river road's scene in a headless app (its null device), its models'
 * files loaded by `riverModels` (the scene's own loader if left out), while
 * `run` runs.
 */
async function withDressedScene(
  run: (parts: { app: pc.AppBase; engine: typeof pc; scene: NonNullable<ReturnType<typeof import("../src/game/course/course-back-road-scene").addCourseBackRoad>> }) => Promise<void>,
  riverModels?: () => Promise<void>,
  /** With its water and its beeches, as a race draws them. */
  whole = false,
) {
  const before = process.env.NEXT_PUBLIC_RIVER_ROAD;
  process.env.NEXT_PUBLIC_RIVER_ROAD = "1";
  // As in a worker of its own (the test above says why).
  const global = globalThis as { Ammo?: unknown };
  const ammo = global.Ammo;
  delete global.Ammo;
  try {
    const engine = await loadPlayCanvasForNode();
    const { addCourseBackRoad } = await import("../src/game/course/course-back-road-scene");
    const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 1, id: "river-road-dressing-spec", removeEventListener: () => undefined, style: {}, width: 1 } as unknown as HTMLCanvasElement;
    const app = new engine.AppBase(canvas);
    const options = new engine.AppOptions();
    options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
    options.componentSystems = [engine.RenderComponentSystem, engine.CollisionComponentSystem, engine.RigidBodyComponentSystem, engine.LightComponentSystem];
    app.init(options);
    const material = () => new engine.StandardMaterial();
    const scene = addCourseBackRoad(app, PARK, {
      asphalt: material(),
      fence: { mesh: material(), steel: material() },
      kit: () => ({ coat: material(), mineral: material() }),
      orchardGrass: material(),
      ...(riverModels ? { riverModels } : {}),
      ...(whole ? { riverWater: material, trees: { bark: material(), boughs: material(), crowns: material(), leaves: material() } } : {}),
      surfaceResolver: { addStandaloneSurface: () => undefined } as never,
    })!;
    await run({ app, engine: engine as unknown as typeof pc, scene });
    scene.destroy();
    app.destroy();
  } finally {
    if (ammo !== undefined) global.Ammo = ammo;
    if (before === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
    else process.env.NEXT_PUBLIC_RIVER_ROAD = before;
  }
}

/** Grows a scene until all of it stands, its models' files loading meanwhile. */
async function growAll(scene: { built: boolean; grow(budgetMs: number, kartAt?: Vector3): void }, kart: Vector3) {
  for (let k = 0; k < 400 && !scene.built; k++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    for (let j = 0; j < 100 && !scene.built; j++) scene.grow(20, kart);
  }
  expect(scene.built).toBe(true);
}

test("bars the pipe solid at once, drawn plain, while its model's file loads; then draws its model in their place", async () => {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  await withDressedScene(async ({ app, scene }) => {
    const road = getRiverRoad(PARK)!;
    const s = road.stations.end - 5;
    const kart = road.point(s, 0, road.height(s, 0) + 0.3);
    scene.settle(kart);
    for (let k = 0; k < 2000; k++) scene.grow(20, kart);
    const count = BACK_ROAD_HALT.pipe.bars.length;
    const solids = () => app.root.find((node) => node.name.startsWith("course-river-road-pipe-bar-"));
    // A kart can never drive into the pipe before its bars come, and be shut in by them.
    expect(solids()).toHaveLength(count);
    const plain = () => app.root.find((node) => node.name.endsWith("-bars"));
    expect(plain()).toHaveLength(1);
    expect((plain()[0] as pc.Entity).render!.meshInstances[0]!.mesh.vertexBuffer.numVertices).toBe(24 * count);
    expect(app.root.findByName("course-back-road-end-mineral")).toBeNull();
    open();
    await growAll(scene, kart);
    // Its model drawn, the plain bars gone; their solids as they were.
    expect(app.root.findByName("course-back-road-end-mineral")).not.toBeNull();
    expect(plain()).toEqual([]);
    expect(solids()).toHaveLength(count);
    // The scene's own loader (imported after the scene, as the test above does, so the same module), once let.
  }, () => opened.then(async () => (await import("../src/game/course/course-model-meshes")).loadRiverRoadModelMeshes()));
});

test("keeps what of it is in view onboard within its budget, looking out and home all along it", async () => {
  const { firstPersonVerticalFov } = await import("../src/game/camera/first-person-camera");
  await withDressedScene(async ({ app, engine, scene }) => {
    const road = getRiverRoad(PARK)!;
    const S = road.stations;
    // The kart's ground: the bridge's deck, the boardwalk's, or the road's.
    const floor = (s: number) => (s > S.bridge && s < S.turn ? road.bridge.deckAt(s - S.bridge) : s > S.board && s < S.landing ? Math.max(road.height(s, 0), 0.5) : road.height(s, 0));
    const at = (s: number, over: number) => road.point(s, 0, floor(s) + over);
    scene.settle(at((S.board + S.landing) / 2, 0.3));
    await growAll(scene, at((S.board + S.landing) / 2, 0.3));
    const root = app.root.findByName("course-back-road")!;
    // The onboard camera at its widest across, 90 degrees on a wide screen, its eye 26 cm up, culling as the engine does (by each draw's bounding sphere).
    const aspect = 16 / 9;
    const projection = new engine.Mat4().setPerspective(firstPersonVerticalFov(aspect, 0), aspect, 0.05, 2500);
    const [view, viewProjection, frustum, sphere] = [new engine.Mat4(), new engine.Mat4(), new engine.Frustum(), new engine.BoundingSphere()];
    const worst = { draws: [0, ""] as [number, string], triangles: [0, ""] as [number, string] };
    let seconds = 0;
    for (let s = Math.round(S.gateway) - 20; s < S.end + 6; s += 2) {
      for (const way of [1, -1]) {
        const kart = at(s, 0.3);
        const eye = at(s, 0.26);
        const ahead = at(s + way, 0.26);
        const forward = sub(ahead, eye);
        scene.frame(kart, forward, eye, (seconds += 0.1));
        const up = road.upAt(s, 0);
        view.setLookAt(new engine.Vec3(eye.x, eye.y, eye.z), new engine.Vec3(ahead.x, ahead.y, ahead.z), new engine.Vec3(up.x, up.y, up.z)).invert();
        viewProjection.mul2(projection, view);
        frustum.setFromMat4(viewProjection);
        let [draws, triangles] = [0, 0];
        root.forEach((node) => {
          if (!(node instanceof engine.Entity) || !node.enabled || !node.render?.enabled) return;
          for (const instance of node.render.meshInstances) {
            if (instance.cull) {
              sphere.center.copy(instance.aabb.center);
              sphere.radius = instance.aabb.halfExtents.length();
              if (frustum.containsSphere(sphere) <= 0) continue;
            }
            draws += 1;
            triangles += instance.mesh.primitive[0]!.count / 3;
          }
        });
        const where = `s ${s} ${way > 0 ? "out" : "home"}`;
        if (draws > worst.draws[0]) worst.draws = [draws, where];
        if (triangles > worst.triangles[0]) worst.triangles = [triangles, where];
      }
    }
    // Over the park's start, where none of it shows: at most 20 draws and 20,000 triangles more.
    expect(worst.draws[0], worst.draws[1]).toBeLessThanOrEqual(20);
    expect(worst.triangles[0], worst.triangles[1]).toBeLessThanOrEqual(20_000);
  }, undefined, true);
});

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
      fence: { mesh: material(), steel: material() },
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

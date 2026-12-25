import Module from "node:module";

import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { type CourseDocument, FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import type { CourseSurfaceImages } from "../src/game/course/course-surface-textures";
import { createHabitatField } from "../src/game/physics/rotating-habitat";
import { loadAmmoForNode, startPhysics } from "./helpers/node-ammo";
import { loadPlayCanvasForNode } from "./helpers/node-playcanvas";

// A course as a race builds it (course-world.ts), on an application with no
// screen and the vendored Ammo's world, and without what only a page has: no
// scanned finishes, and a drawing surface that draws nothing, for its signs'
// letters and its trees' leaves. The view of the habitat about it is left out
// but where a test asks for it, and then stands without its trees, whose
// pictures never come.

// Its picture files are a page's to load; here each is only its name.
const extensions = (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }, file: string) => void> })._extensions;
for (const kind of [".jpg", ".png", ".webp"]) extensions[kind] ??= (module, file) => (module.exports = file);

/** A page's canvas, as far as a course draws on one: its pictures come out clear. */
function createClearCanvas() {
  const context = new Proxy<Record<string, unknown>>(
    {
      createLinearGradient: () => ({ addColorStop: () => undefined }),
      createRadialGradient: () => ({ addColorStop: () => undefined }),
      getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4), height, width }),
      measureText: (text: string) => ({ actualBoundingBoxAscent: 45, width: text.length * 30 }),
    },
    { get: (held, key: string) => held[key] ?? (() => undefined), set: () => true },
  );
  return { getContext: () => context, height: 1, width: 1 };
}

/** The scans and the leaves a page fetches, each only an object here; the device takes any for a picture. */
function createPictures(app: pc.Application) {
  (app.graphicsDevice as unknown as { _isBrowserInterface: () => boolean })._isBrowserInterface = () => true;
  (globalThis as { HTMLVideoElement?: unknown }).HTMLVideoElement ??= class {};
  const picture = () => ({ height: 4, width: 4 });
  const pair = { albedo: picture(), surface: picture() };
  const crowns = { levels: [4, 2, 1].map((size) => new Uint8Array(size * size * 4)), size: 4 };
  const leaves = { boughs: { colour: picture(), coverage: picture(), crowns }, colour: picture(), coverage: picture() };
  return new Proxy({ leaves } as unknown as CourseSurfaceImages, { get: (held, name) => (name === "leaves" ? held.leaves : pair) });
}

/** The textures made on a device and not yet released, by name. */
function countTextures(device: pc.GraphicsDevice) {
  const held = new Map<object, string>();
  const maker = device as unknown as { createTextureImpl: (texture: pc.Texture) => { destroy: (...rest: unknown[]) => void } };
  const make = maker.createTextureImpl.bind(device);
  maker.createTextureImpl = (texture) => {
    const made = make(texture);
    const release = made.destroy.bind(made);
    held.set(made, texture.name);
    made.destroy = (...rest) => {
      held.delete(made);
      release(...rest);
    };
    return made;
  };
  return () => [...held.values()].sort();
}

/**
 * What listens to an application, its scene, its layers, and its physics, but
 * for its entities' own components, which go with them, and what waits for
 * the end of the next frame only (counted by `countWaiting`).
 */
function getListeners(app: pc.Application) {
  return [app, app.scene, app.scene.layers, app.systems, app.systems.rigidbody!].map((target) =>
    [...(target as unknown as { _callbacks: Map<string, unknown[]> })._callbacks]
      .filter(([event, all]) => all.length > 0 && !["add", "postrender", "remove", "set:layers"].includes(event))
      .map(([event, all]) => `${event} ${all.length}`)
      .sort(),
  );
}
const countWaiting = (app: pc.Application) => (app as unknown as { _callbacks: Map<string, unknown[]> })._callbacks.get("postrender")?.length ?? 0;

/** A course's entities, and those of them that are solid, in the order they were made. */
function getEntities(app: pc.Application) {
  const names: string[] = [];
  const solids: string[] = [];
  app.root.forEach((node) => {
    names.push(node.name);
    if ((node as pc.Entity).rigidbody) solids.push(node.name);
  });
  return { names, solids };
}

type Batcher = { _batchGroups: Record<number, pc.BatchGroup>; _batchList: pc.Batch[]; _dirtyGroups: number[] };

/** The bodies in an application's physics world, still or moving, whoever made them: their things' names, in the order they were added. */
function countBodies(app: pc.Application) {
  const held = new Map<object, string>();
  const world = app.systems.rigidbody!.dynamicsWorld as unknown as Record<string, (body: object, ...rest: unknown[]) => void>;
  const { addRigidBody, removeRigidBody } = world;
  world.addRigidBody = function (body, ...rest) {
    held.set(body, (body as { entity?: pc.Entity }).entity?.name ?? "none");
    addRigidBody!.call(this, body, ...rest);
  };
  world.removeRigidBody = function (body) {
    held.delete(body);
    removeRigidBody!.call(this, body);
  };
  return () => [...held.values()];
}

type World = ReturnType<typeof import("../src/game/course/course-world").createCourseWorld>;
type Kart = Parameters<World["light"]>[0];
type Setting = {
  app: pc.Application;
  kart: Kart;
  /** Makes a course's world on the application, nothing of it built yet, in place of one whose light it is given. */
  makeWorld: (document: CourseDocument, lightBefore?: World["lightNow"]) => World;
  /** The kart's share of a pipe's light. */
  share: Float32Array;
  /** All that stands on the application, by number and name. */
  takeStock: () => Record<string, unknown> & { entities: string[]; textures: string[] };
  /** The bodies there now, in the order they were added. */
  getBodies: () => string[];
};

/** Names what is in a layer to be drawn, or to cast, that a frame could not draw: its buffers have gone. */
function findUndrawable(app: pc.Application) {
  const { buffers } = app.graphicsDevice as unknown as { buffers: Set<unknown> };
  const bad = new Set<string>();
  for (const layer of app.scene.layers.layerList as (pc.Layer & { shadowCasters: pc.MeshInstance[] })[]) {
    for (const meshInstance of [...layer.meshInstances, ...layer.shadowCasters]) {
      const { material, mesh, node } = meshInstance;
      const { instancingData } = meshInstance as unknown as { instancingData: { vertexBuffer: unknown } | null };
      const needed: unknown[] = [mesh?.vertexBuffer];
      if (mesh?.primitive[0]!.indexed) needed.push(mesh.indexBuffer[0]);
      // Some count their copies with no buffer of their own.
      if (instancingData?.vertexBuffer) needed.push(instancingData.vertexBuffer);
      const drawn = needed.every((buffer) => buffers.has(buffer));
      if (!drawn || !material) bad.add(`${layer.name}: ${node?.name}`);
    }
  }
  return [...bad];
}

/** Runs `run` with a race's application, its kart, and its camera, and no course. */
async function withRace<Result>(
  run: (setting: Setting) => Promise<Result> | Result,
  { parkLater = true, pictures = false, view = false }: { parkLater?: boolean; pictures?: boolean; view?: boolean } = {},
) {
  const global = globalThis as { Ammo?: unknown; Image?: unknown; document?: unknown; window?: unknown };
  const { Ammo: ammoBefore, Image: imageBefore, document: pageBefore, window: windowBefore } = global;
  const { NEXT_PUBLIC_RIVER_ROAD: roadBefore, NEXT_PUBLIC_TEST_WITHOUT_ENCLOSURE: viewBefore } = process.env;
  process.env.NEXT_PUBLIC_TEST_WITHOUT_ENCLOSURE = view ? "0" : "1";
  process.env.NEXT_PUBLIC_RIVER_ROAD = "1";
  const engine = await loadPlayCanvasForNode();
  global.Ammo = await loadAmmoForNode();
  // From the copy of the module that the course below is built with.
  await (await import("../src/game/course/course-model-meshes")).loadCourseModelMeshes();
  const { createCourseWorld } = await import("../src/game/course/course-world");
  const { createCourseTextures } = await import("../src/game/course/course-textures");
  const { createKartPipeShare } = await import("../src/game/course/course-pipe-scene");
  const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 1, id: "course-world-spec", removeEventListener: () => undefined, style: {}, width: 1 } as unknown as HTMLCanvasElement;
  const app = new engine.AppBase(canvas) as pc.Application;
  const options = new engine.AppOptions();
  options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
  const countHeld = countTextures(options.graphicsDevice);
  options.batchManager = engine.BatchManager;
  options.componentSystems = [engine.RenderComponentSystem, engine.ModelComponentSystem, engine.CameraComponentSystem, engine.CollisionComponentSystem, engine.RigidBodyComponentSystem, engine.LightComponentSystem];
  app.init(options);
  startPhysics(app);
  global.document = { createElement: createClearCanvas };
  global.window = { location: { search: "" } };
  // Its trees' pictures never come.
  global.Image = class {
    decode = () => new Promise(() => undefined);
  };
  try {
    const bodies = countBodies(app);
    const camera = new engine.Entity("camera");
    camera.addComponent("camera", { farClip: 500 });
    app.root.addChild(camera);
    // A race's camera draws no sky (applySceneLook), and the engine keeps its
    // plain solids once it has made one of each.
    camera.camera!.layers = camera.camera!.layers.filter((id) => id !== engine.LAYERID_SKYBOX);
    for (const type of ["box", "cylinder", "sphere"]) {
      const solid = new engine.Entity(type);
      solid.addComponent("model", { type });
      solid.destroy();
    }
    const entity = new engine.Entity("kart");
    const finish = new engine.StandardMaterial();
    const batchGroupId = app.batcher.addGroup("kart", true, 1000).id;
    const mesh = engine.Mesh.fromGeometry(app.graphicsDevice, new engine.BoxGeometry());
    entity.addComponent("render", { batchGroupId, meshInstances: [new engine.MeshInstance(mesh, finish)] });
    app.root.addChild(entity);
    const finishes = new Map([["paint", finish]]);
    const share = createKartPipeShare(app.graphicsDevice, finishes.values());
    // The kart draws with copies of its finishes from its first frame on.
    app.batcher.updateAll();
    const kart: Kart = { assemblyFrame: entity, batchGroupId, camera, entity, finishes, visual: entity };
    const textures = createCourseTextures();
    const batcher = app.batcher as unknown as Batcher;
    const device = app.graphicsDevice as unknown as { buffers: Set<unknown> };
    const takeStock = () => ({
      batches: Object.values(batcher._batchGroups).map(({ id, name }) => `${name} ${batcher._batchList.filter((batch) => batch.batchGroupId === id).length}`),
      bodies: bodies().length,
      buffers: device.buffers.size,
      camera: { clears: camera.camera!.clearColorBuffer, farClip: camera.camera!.farClip, layers: camera.camera!.layers.map((id) => app.scene.layers.getLayerById(id)?.name ?? "gone") },
      dirty: batcher._dirtyGroups.length,
      entities: getEntities(app).names,
      kartShare: share[0],
      layers: app.scene.layers.layerList.map((layer) => {
        const { meshInstances, name, shadowCasters } = layer as pc.Layer & { shadowCasters: unknown[] };
        return `${name} ${meshInstances.length} ${shadowCasters.length} ${(layer as unknown as { _lights: unknown[] })._lights.length}`;
      }),
      listeners: getListeners(app),
      // The engine hands what is left on a destroyed finish to its own, which never goes.
      orphans: (app.systems.model!.defaultMaterial as unknown as { meshInstances: Set<unknown> }).meshInstances.size,
      // Every light listens for the device's return until it is destroyed.
      restored: (app.graphicsDevice as unknown as { _callbacks: Map<string, unknown[]> })._callbacks.get("devicerestored")?.length ?? 0,
      textures: countHeld(),
    });
    const surfaceImages = pictures ? createPictures(app) : null;
    const makeWorld: Setting["makeWorld"] = (document, lightBefore) =>
      createCourseWorld(app, document, { drawsKit: true, kitImages: null, modelMeshFailure: null, orchardImages: null, surfaceImages }, {
        covered: () => false,
        habitat: () => createHabitatField(document.enclosure, 9.81),
        includeCollisionFixtures: false,
        keepTexture: textures.keep,
        lightBefore,
        parkLater,
        pipeShare: () => share,
      });
    return await run({ app, getBodies: bodies, kart, makeWorld, share, takeStock });
  } finally {
    const restore = (name: "Ammo" | "Image" | "document" | "window", before: unknown) => {
      if (before === undefined) delete global[name];
      else global[name] = before;
    };
    restore("document", pageBefore);
    restore("window", windowBefore);
    restore("Image", imageBefore);
    app.destroy();
    restore("Ammo", ammoBefore);
    for (const [name, before] of Object.entries({ NEXT_PUBLIC_RIVER_ROAD: roadBefore, NEXT_PUBLIC_TEST_WITHOUT_ENCLOSURE: viewBefore })) {
      if (before === undefined) delete process.env[name];
      else process.env[name] = before;
    }
  }
}

/** Builds a course as a race's loading screen does: at once, then its park a slice at a time. */
function buildWhole(world: World, kart: Kart) {
  world.layGround();
  world.light(kart);
  world.surround(kart);
  for (let slices = 0; !world.grow(1000); slices++) expect(slices).toBeLessThan(2000);
}

/** Builds a course as one is built while a race runs on: a step at a time, `between` them. */
function* buildInSteps(world: World, kart: Kart) {
  yield* world.groundSteps();
  yield* world.surroundSteps(kart);
  yield* world.growSteps();
}

/** Does work a step at a time, looking after each, for at most `most` steps; how many it took, or null if it has more. */
function walk(steps: Generator<string, void>, look: () => void = () => undefined, most = Infinity) {
  for (let count = 0; count < most; count++) {
    if (steps.next().done) return count;
    look();
  }
  return null;
}

/** Starts a course's back road, with its pipe, and builds all of it, its models' files coming as it goes. */
async function buildRoad(world: World) {
  world.backRoad!.start();
  for (let calls = 0; !(world.backRoad!.built && world.pipeInside!.rail); calls++) {
    expect(calls).toBeLessThan(5000);
    world.backRoad!.grow(50);
    await new Promise((resolve) => setTimeout(resolve));
  }
}

// Those a course with no scans and no leaves draws with that every course does.
const KEPT = ["course-water-ripples", "course-world-grain"];
// One texel the land's shaders read before a road's trees stand, kept a device.
const KEPT_LAND = "tree-cells-blank";
// Set to stop a build at each of its thousands of steps, not at one of each kind (over an hour).
const EVERY_STEP = process.env.COURSE_WORLD_EVERY_STEP === "1";
const COURSES = [LONGERON_CROSSING_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT];

for (const document of COURSES) {
  test(`builds ${document.name} a part at a time, and lets go of it`, async () => {
    test.setTimeout(120_000);
    const build = (upTo: "ground" | "park") =>
      withRace(({ app, kart, makeWorld, takeStock }) => {
        const world = makeWorld(document);
        const bare = takeStock();
        const waiting = countWaiting(app);
        // Nothing of it stands until it is asked for.
        expect(world.course.courseEntities.size).toBe(0);
        expect([world.doors, world.loose, world.backRoad, world.trees, world.surfaces]).toEqual([null, null, null, null, null]);
        expect(world.collisionEntityNames.size).toBe(0);

        const { exposure } = app.scene;
        if (upTo === "park") buildWhole(world, kart);
        else world.layGround();
        expect([...world.course.courseEntities.keys()]).toEqual(document.objects.map(({ id }) => id));
        // The road beyond its gate waits for a kart to near it.
        expect(world.backRoad?.road ?? null).toBeNull();
        expect(takeStock().textures.length).toBeGreaterThan(bare.textures.length);
        if (upTo === "park") {
          // A dusk course is exposed brighter than an application stands at first.
          expect(world.lookExposure).toBe(app.scene.exposure);
          expect(world.lookExposure).not.toBe(exposure);
          expect(world.kartAtlases === null).toBe(world.isUnderRoof === null);
          expect(world.grow(0)).toBe(true);
        }
        const entities = getEntities(app);

        world.destroy();
        // The textures every course draws with are the race's.
        const { textures: kept, ...left } = takeStock();
        const { textures: bareTextures, ...none } = bare;
        expect(left).toEqual(none);
        expect(kept.filter((name) => !bareTextures.includes(name))).toEqual(KEPT);
        expect(countWaiting(app)).toBe(waiting);
        // A second goodbye does nothing.
        world.destroy();
        expect(takeStock()).toEqual({ ...left, textures: kept });
        return entities;
      });

    const whole = await build("park");
    expect(await build("park")).toEqual(whole);
    const ground = await build("ground");
    expect(ground.solids.length).toBeGreaterThan(document.objects.length / 2);
    // Its trees stand in the park, not on the ground alone.
    expect(whole.names.length).toBeGreaterThan(ground.names.length);
  });

  test(`${document.name} stands whole from the start with no loading screen`, async () => {
    test.setTimeout(120_000);
    await withRace(({ kart, makeWorld, takeStock }) => {
      const bare = takeStock();
      const world = makeWorld(document);
      world.layGround();
      world.light(kart);
      world.surround(kart);
      expect(world.grow(0)).toBe(true);
      world.destroy();
      expect(takeStock()).toEqual({ ...bare, textures: [...bare.textures, ...KEPT].sort() });
    }, { parkLater: false });
  });

  test(`${document.name}'s road and pipe go with it`, async () => {
    test.setTimeout(120_000);
    await withRace(async ({ kart, makeWorld, share, takeStock }) => {
      const world = makeWorld(document);
      const bare = takeStock();
      buildWhole(world, kart);
      await buildRoad(world);
      expect(takeStock().textures.filter((name) => name === KEPT_LAND)).toHaveLength(1);
      const pipe = world.pipeInside!;
      const { frame } = pipe;
      // Dark, with a kart and the camera well in.
      const at = (z: number) => ({ x: frame!.origin.x + frame!.forward.x * z, y: frame!.origin.y + frame!.forward.y * z, z: frame!.origin.z + frame!.forward.z * z });
      expect(pipe.setKart(at(20))).toBe(true);
      kart.camera.setPosition(at(18).x, at(18).y, at(18).z);
      kart.entity.setPosition(at(20).x, at(20).y, at(20).z);
      for (let frames = 0; frames < 200; frames++) pipe.update(0.016, kart.entity.getPosition(), kart.camera.getPosition().clone().set(0, 0, 0));
      expect(share[0]).toBeLessThan(0.5);
      world.destroy();
      expect(takeStock()).toEqual({ ...bare, textures: [...bare.textures, ...KEPT, KEPT_LAND].sort() });
    });
  });

  test(`${document.name} is made in the same order at once as in steps`, async () => {
    test.setTimeout(120_000);
    const build = (inSteps: boolean) =>
      withRace(({ getBodies, kart, makeWorld, takeStock }) => {
        const world = makeWorld(document);
        if (!inSteps) buildWhole(world, kart);
        else {
          walk(buildInSteps(world, kart), () => {
            // A loose thing may be knocked between any two steps, and heard.
            const { loose, sounds } = world;
            if (loose && sounds.looseSounds.length !== loose.ids().length) throw new Error("A loose thing has no sound yet.");
          });
        }
        const made = { bodies: getBodies(), entities: takeStock().entities };
        world.destroy();
        return made;
      }, { pictures: true });
    const atOnce = await build(false);
    expect(atOnce.bodies.length).toBeGreaterThan(3000);
    expect(await build(true)).toEqual(atOnce);
  });

  test(`${document.name}, let go of at any step, leaves nothing`, async () => {
    test.setTimeout(EVERY_STEP ? 7_200_000 : 300_000);
    await withRace(({ kart, makeWorld, takeStock }) => {
      const bare = { ...takeStock(), textures: [] };
      /** The names of all the steps of a piece of work. */
      const nameSteps = (steps: Generator<string, void>) => [...steps];
      const build = () => {
        const world = makeWorld(document);
        const names = nameSteps(buildInSteps(world, kart));
        return { drops: nameSteps(world.dropSteps()), names, world };
      };
      // The first build also works out what later ones find kept.
      build().world.destroy();
      const { drops, names, world: last } = build();
      last.destroy();
      const { textures } = takeStock();
      /** Where to stop: each step, or the first two and the last of each run of one name, whose others are the same work again. */
      const getStops = (all: string[]) => all.flatMap((name, at) => (EVERY_STEP || name !== all[at - 1] || name !== all[at - 2] || name !== all[at + 1] ? [at] : []));
      const expectNothing = (where: string) => {
        const left = takeStock();
        if (JSON.stringify({ ...left, textures: [] }) !== JSON.stringify(bare)) expect({ ...left, textures: [] }, where).toEqual(bare);
        // The kept textures alone, as many as after a whole build.
        if (left.textures.join() !== textures.join()) expect(left.textures, where).toEqual(textures);
      };
      for (const at of getStops(names)) {
        const world = makeWorld(document);
        const building = buildInSteps(world, kart);
        // Stopped with the step at `at` named, and not done.
        for (let step = 0; step <= at; step++) building.next();
        building.return();
        world.destroy();
        expectNothing(`stopped at step ${at}, ${names[at]}`);
      }
      // And its drop let go of too, with the rest left to `destroy`.
      for (const at of getStops(drops)) {
        const world = makeWorld(document);
        walk(buildInSteps(world, kart));
        const dropping = world.dropSteps();
        for (let step = 0; step <= at; step++) dropping.next();
        dropping.return();
        world.destroy();
        expectNothing(`drop stopped at step ${at}, ${drops[at]}`);
      }
    }, { pictures: true, view: true });
  });
}

test("a course has its road's pipe only where it has a back road", async () => {
  test.setTimeout(120_000);
  await withRace(async ({ kart, makeWorld }) => {
    const { hasBackRoad } = await import("../src/game/course/course-world");
    for (const open of ["1", ""]) {
      process.env.NEXT_PUBLIC_RIVER_ROAD = open;
      for (const document of COURSES) {
        const world = makeWorld(document);
        buildWhole(world, kart);
        expect([Boolean(world.backRoad), Boolean(world.pipeInside)]).toEqual([hasBackRoad(document), hasBackRoad(document)]);
        expect(hasBackRoad(document)).toBe(open === "1" || document === LONGERON_CROSSING_DOCUMENT);
        world.destroy();
      }
    }
  });
});

test("a part that fails to go stops nothing after it", async () => {
  test.setTimeout(120_000);
  await withRace(({ kart, makeWorld, takeStock }) => {
    const bare = takeStock();
    const world = makeWorld(COURSES[0]!);
    buildWhole(world, kart);
    const sound = world.doors!.destroy.bind(world.doors);
    let tries = 0;
    world.doors!.destroy = () => {
      tries += 1;
      sound();
      throw new Error("stuck");
    };
    expect(() => walk(world.dropSteps())).toThrow("stuck");
    // As the race's end lets go of what is left.
    world.destroy();
    expect(tries).toBe(1);
    expect(takeStock()).toEqual({ ...bare, textures: [...bare.textures, ...KEPT].sort() });
  });
});

test("a part that first fails to go as the race ends is told of, and stops nothing after it", async () => {
  test.setTimeout(120_000);
  await withRace(({ kart, makeWorld, takeStock }) => {
    const bare = takeStock();
    const world = makeWorld(COURSES[0]!);
    buildWhole(world, kart);
    const sound = world.doors!.destroy.bind(world.doors);
    world.doors!.destroy = () => {
      sound();
      throw new Error("stuck");
    };
    const told: unknown[][] = [];
    const tell = console.error;
    console.error = (...said: unknown[]) => told.push(said);
    try {
      world.destroy();
    } finally {
      console.error = tell;
    }
    expect(told.map(([, error]) => (error as Error).message)).toEqual(["stuck"]);
    expect(takeStock()).toEqual({ ...bare, textures: [...bare.textures, ...KEPT].sort() });
  });
});

test("a course changed for the other, and back, stands as it was first built", async () => {
  test.setTimeout(300_000);
  await withRace(async ({ app, kart, makeWorld, takeStock }) => {
    const batcher = app.batcher as unknown as Batcher;
    const suns = () => app.root.find((node) => Boolean((node as pc.Entity).light?.type === "directional"), undefined as never).length;
    const copy = () => batcher._batchList.find(({ dynamic, batchGroupId }) => dynamic && batchGroupId === kart.batchGroupId)!.meshInstance.material as pc.StandardMaterial;
    const paint = kart.finishes.get("paint")!;
    const kartLight = (material: pc.StandardMaterial) => ({ ambient: material.ambient.toString(false), atlas: material.envAtlas?.name ?? null, reflectivity: material.reflectivity });
    /** All of it, with the kart where it is, but for the order things were made in. */
    const stand = () => {
      world.lightKart();
      const stock = takeStock();
      expect(stock.textures.filter((name) => name === KEPT_LAND).length).toBeLessThanOrEqual(1);
      return { ...stock, textures: stock.textures.filter((name) => name !== KEPT_LAND), atlas: app.scene.envAtlas?.name, copy: kartLight(copy()), entities: [...(stock.entities as string[])].sort(), exposure: app.scene.exposure, paint: kartLight(paint), sky: app.scene.skyboxIntensity, suns: suns() };
    };
    let world = makeWorld(COURSES[0]!);
    buildWhole(world, kart);
    const first = stand();
    const stands = new Map([[COURSES[0]!, first]]);

    for (let change = 1; change <= 4; change++) {
      // The road and the pipe stand too, as when a kart has driven there.
      if (change > 2) await buildRoad(world);
      const before = world;
      const { exposure } = app.scene;
      let steps = 0;
      const look = () => {
        steps += 1;
        // The engine finds no batch group to merge anew on the next frame.
        if (batcher._dirtyGroups.length > 0) throw new Error(`Step ${steps} left a batch group to the engine.`);
        // And a frame drawn now draws only what still stands.
        if (steps % 5 === 0) expect(findUndrawable(app), `step ${steps} of change ${change}`).toEqual([]);
      };
      const { lookExposure } = before;
      walk(before.dropSteps(), () => {
        look();
        // Nothing of it is read once it begins to go.
        expect([before.backRoad, before.doors, before.loose, before.pipeInside, before.surfaces, before.trees]).toEqual([null, null, null, null, null, null]);
        if (steps % 100 === 0) expect(suns()).toBe(before.lights.size);
      });
      expect(app.scene.exposure).toBe(exposure);
      const document = COURSES[change % 2]!;
      world = makeWorld(document, before.lightNow);
      expect(world.lookExposure).toBe(lookExposure);
      walk(buildInSteps(world, kart), look);
      expect(steps).toBeGreaterThan(1000);
      expect(before.lights.size).toBe(0);
      const now = stand();
      if (!stands.has(document)) stands.set(document, now);
      expect(now, `after ${change}`).toEqual(stands.get(document));
    }
    // The kart's copies are lit as its finishes are, on each course.
    for (const { copy: drawn, paint: made } of stands.values()) expect(drawn).toEqual(made);
    world.destroy();
    expect(kartLight(paint)).toEqual({ ambient: "#ffffff", atlas: null, reflectivity: 1 });
    expect(suns()).toBe(0);
  }, { pictures: true });
});

test("the view of the habitat about a course goes with it", async () => {
  test.setTimeout(300_000);
  await withRace(({ app, kart, makeWorld, takeStock }) => {
    let world = makeWorld(COURSES[1]!);
    const bare = takeStock();
    buildWhole(world, kart);
    // Its detail follows the first frame.
    expect(app.root.findByName("island-three-falls")).toBeNull();
    app.fire("postrender");
    expect(app.root.findByName("island-three-falls")).not.toBeNull();
    const first = takeStock();
    for (let change = 1; change <= 2; change++) {
      const before = world;
      walk(before.dropSteps());
      world = makeWorld(COURSES[(change + 1) % 2]!, before.lightNow);
      walk(buildInSteps(world, kart));
      expect(app.root.findByName("island-three-falls")).not.toBeNull();
    }
    app.fire("postrender");
    const again = takeStock();
    const sorted = (stock: Record<string, unknown>) => ({ ...stock, entities: [...(stock.entities as string[])].sort() });
    expect(sorted(again)).toEqual(sorted(first));
    world.destroy();
    expect(takeStock()).toEqual({ ...bare, textures: [...bare.textures, ...KEPT, KEPT_LAND].sort() });
  }, { view: true });
});

test("a course's sounds, water, and eyes are its own", async () => {
  test.setTimeout(120_000);
  await withRace(async ({ app, kart, makeWorld }) => {
    const [village, park] = COURSES as [CourseDocument, CourseDocument];
    const world = makeWorld(village);
    buildWhole(world, kart);
    expect(world.sounds.looseSounds).toHaveLength(world.loose!.ids().length);
    // By day a village's eyes have nothing to adjust to.
    expect(world.adjustEyes(kart.entity.getPosition())).toBe(1);
    walk(world.dropSteps());
    expect(world.sounds.looseSounds).toHaveLength(0);
    expect(world.adjustEyes(kart.entity.getPosition())).toBe(1);
    const other = makeWorld(park, world.lightNow);
    buildWhole(other, kart);
    expect(other.sounds.courseLooks.size).toBeGreaterThan(0);
    await buildRoad(other);
    // Out on the river road at dusk they open, near its path alone.
    const { road } = other.backRoad!;
    if (road?.kind !== "river") throw new Error("Falls View Park's road is the river's");
    const far = road.point(road.toRoad(road.pipe.inside.origin).s - 20, 0, 0);
    const out = app.root.getPosition().clone().set(far.x, far.y, far.z);
    expect(other.adjustEyes(out)).toBeGreaterThan(1);
    expect(other.lookExposure).toBe(app.scene.exposure);
    other.destroy();
  });
});

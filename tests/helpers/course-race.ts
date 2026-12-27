import Module from "node:module";

import { expect } from "@playwright/test";
import type * as pc from "playcanvas";

import { type CourseDocument, FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../../src/game/course/course-document";
import type { PipeInside } from "../../src/game/course/course-pipe-scene";
import type { CourseParts } from "../../src/game/course/course-parts";
import type { KeepTexture } from "../../src/game/course/course-textures";
import type { CourseSurfaceImages } from "../../src/game/course/course-surface-textures";
import { createHabitatField } from "../../src/game/physics/rotating-habitat";
import type { ShaderLinks } from "../../src/game/render/shader-links";
import { loadAmmoForNode, startPhysics } from "./node-ammo";
import { loadPlayCanvasForNode } from "./node-playcanvas";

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

/** The kit's plaster and the orchard's leaves, the same. */
const createDrawnPictures = () => {
  const picture = () => ({ height: 4, width: 4 }) as HTMLImageElement;
  return { pair: { albedo: picture(), surface: picture() } };
};

/** The textures made on a device and not yet released, by name. */
export function countTextures(device: pc.GraphicsDevice) {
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
export function getListeners(app: pc.Application) {
  return [app, app.scene, app.scene.layers, app.systems, app.systems.rigidbody!].map((target) =>
    [...(target as unknown as { _callbacks: Map<string, unknown[]> })._callbacks]
      .filter(([event, all]) => all.length > 0 && !["add", "postrender", "remove", "set:layers"].includes(event))
      .map(([event, all]) => `${event} ${all.length}`)
      .sort(),
  );
}
export const countWaiting = (app: pc.Application) => (app as unknown as { _callbacks: Map<string, unknown[]> })._callbacks.get("postrender")?.length ?? 0;

/** A course's entities, and those of them that are solid, in the order they were made. */
export function getEntities(app: pc.Application) {
  const names: string[] = [];
  const solids: string[] = [];
  app.root.forEach((node) => {
    names.push(node.name);
    if ((node as pc.Entity).rigidbody) solids.push(node.name);
  });
  return { names, solids };
}

export type Batcher = { _batchGroups: Record<number, pc.BatchGroup>; _batchList: pc.Batch[]; _dirtyGroups: number[] };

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

export type World = ReturnType<typeof import("../../src/game/course/course-world").createCourseWorld>;
export type Kart = Parameters<World["light"]>[0];
export type Setting = {
  app: pc.Application;
  kart: Kart;
  /** Makes a course's world on the application, nothing of it built yet, in place of one whose light it is given. */
  makeWorld: (document: CourseDocument, lightBefore?: World["lightNow"]) => World;
  /** The race's pipe, made when its first back road starts, or as this is first asked. */
  getPipe: () => PipeInside;
  /** What was fetched to build a course from, as a race hands it on. */
  parts: CourseParts;
  /** What lets shaders link while the race goes on, and what keeps the finishes' pictures: the race's own. */
  links: ShaderLinks;
  keepTexture: KeepTexture;
  /** The race's end, for its pipe. */
  dropPipe: () => void;
  /** The kart's share of a pipe's light. */
  share: Float32Array;
  /** All that stands on the application, by number and name. */
  takeStock: () => Record<string, unknown> & { entities: string[]; textures: string[] };
  /** The bodies there now, in the order they were added. */
  getBodies: () => string[];
};

/** Names what is in a layer to be drawn, or to cast, that a frame could not draw: its buffers have gone. */
export function findUndrawable(app: pc.Application) {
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
export async function withRace<Result>(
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
  await (await import("../../src/game/course/course-model-meshes")).loadCourseModelMeshes();
  const { createCourseWorld } = await import("../../src/game/course/course-world");
  const { createShaderLinks } = await import("../../src/game/render/shader-links");
  const { createCourseTextures } = await import("../../src/game/course/course-textures");
  const { createPipeInside } = await import("../../src/game/course/course-pipe-scene");
  const { createKartPipeShare } = await import("../../src/game/course/kart-pipe-light");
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
    const share = createKartPipeShare();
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
    // Set to daylight's own brightness, as a race by day has it.
    let pipe: PipeInside | null = null;
    const getPipe = () => (pipe ??= createPipeInside(app, camera, { daylight: () => 1, dusk: () => 0, kartShare: share }));
    const dropPipe = () => {
      pipe?.destroy();
      pipe = null;
    };
    const links = createShaderLinks(app.graphicsDevice);
    const surfaceImages = pictures ? createPictures(app) : null;
    const drawing = pictures ? createDrawnPictures() : null;
    const parts: CourseParts = { drawsKit: true, kitImages: drawing && { plaster: drawing.pair }, modelMeshFailure: null, orchardImages: drawing && { colour: drawing.pair.albedo, shape: drawing.pair.surface }, surfaceImages };
    const makeWorld: Setting["makeWorld"] = (document, lightBefore) =>
      createCourseWorld(app, document, parts, {
        covered: () => false,
        habitat: () => createHabitatField(document.enclosure, 9.81),
        includeCollisionFixtures: false,
        keepTexture: textures.keep,
        lightBefore,
        parkLater,
        pipe: getPipe,
        shaderLinks: () => links,
      });
    return await run({ app, dropPipe, getBodies: bodies, getPipe, kart, keepTexture: textures.keep, links, makeWorld, parts, share, takeStock });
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
export function buildWhole(world: World, kart: Kart) {
  world.layGround();
  world.light(kart);
  world.surround(kart);
  for (let slices = 0; !world.grow(1000); slices++) expect(slices).toBeLessThan(2000);
}

/** Builds a course as one is built while a race runs on: a step at a time, `between` them. */
export function* buildInSteps(world: World, kart: Kart) {
  yield* world.groundSteps();
  yield* world.surroundSteps(kart);
  yield* world.growSteps();
}

/** Does work a step at a time, looking after each, for at most `most` steps; how many it took, or null if it has more. */
export function walk(steps: Generator<string, void>, look: () => void = () => undefined, most = Infinity) {
  for (let count = 0; count < most; count++) {
    if (steps.next().done) return count;
    look();
  }
  return null;
}

/** Starts a course's back road, with its pipe, and builds all of it, its models' files coming as it goes. */
export async function buildRoad(world: World) {
  world.backRoad!.start();
  for (let calls = 0; !(world.backRoad!.built && world.backRoad!.mouth); calls++) {
    expect(calls).toBeLessThan(5000);
    world.backRoad!.grow(50);
    await new Promise((resolve) => setTimeout(resolve));
  }
}

// Those a course with no scans and no leaves draws with that every course does.
export const KEPT = ["course-water-ripples", "course-world-grain"];
// One texel the land's shaders read before a road's trees stand, kept a device.
export const KEPT_LAND = "tree-cells-blank";
export const COURSES = [LONGERON_CROSSING_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT];

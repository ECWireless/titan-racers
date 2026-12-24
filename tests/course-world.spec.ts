import Module from "node:module";

import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { type CourseDocument, FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { createHabitatField } from "../src/game/physics/rotating-habitat";
import { loadAmmoForNode, startPhysics } from "./helpers/node-ammo";
import { loadPlayCanvasForNode } from "./helpers/node-playcanvas";

// A course as a race builds it (course-world.ts), on an application with no
// screen and the vendored Ammo's world, and without what only a page has: no
// scanned finishes, no enclosure view, and a drawing surface that draws
// nothing, for its signs' letters and its trees' leaves.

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

/** The textures made on a device and not yet released. */
function countTextures(device: pc.GraphicsDevice) {
  const held = new Set<object>();
  const maker = device as unknown as { createTextureImpl: (texture: object) => { destroy: (...rest: unknown[]) => void } };
  const make = maker.createTextureImpl.bind(device);
  maker.createTextureImpl = (texture) => {
    const made = make(texture);
    const release = made.destroy.bind(made);
    held.add(made);
    made.destroy = (...rest) => {
      held.delete(made);
      release(...rest);
    };
    return made;
  };
  return () => held.size;
}

/**
 * What listens to an application and its scene, but for its entities' own
 * components (`set:layers`), which go with it, and what waits for the end of
 * the next frame only.
 */
function getListeners(app: pc.Application) {
  return [app, app.scene].map((target) =>
    [...(target as unknown as { _callbacks: Map<string, unknown[]> })._callbacks]
      .filter(([event, all]) => all.length > 0 && event !== "postrender" && event !== "set:layers")
      .map(([event, all]) => `${event} ${all.length}`)
      .sort(),
  );
}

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

/** Runs `run` with a course's world, nothing of it built yet, on an application of its own. */
async function withCourse<Result>(
  document: CourseDocument,
  run: (parts: {
    app: pc.Application;
    countHeld: () => number;
    kart: Parameters<ReturnType<typeof import("../src/game/course/course-world").createCourseWorld>["light"]>[0];
    world: ReturnType<typeof import("../src/game/course/course-world").createCourseWorld>;
  }) => Result,
) {
  const global = globalThis as { Ammo?: unknown; document?: unknown; window?: unknown };
  const { Ammo: ammoBefore, document: pageBefore, window: windowBefore } = global;
  const { NEXT_PUBLIC_TEST_WITHOUT_ENCLOSURE: viewBefore } = process.env;
  process.env.NEXT_PUBLIC_TEST_WITHOUT_ENCLOSURE = "1";
  const engine = await loadPlayCanvasForNode();
  global.Ammo = await loadAmmoForNode();
  // From the copy of the module that the course below is built with.
  await (await import("../src/game/course/course-model-meshes")).loadCourseModelMeshes();
  const { createCourseWorld } = await import("../src/game/course/course-world");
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
  try {
    const camera = new engine.Entity("camera");
    camera.addComponent("camera");
    app.root.addChild(camera);
    const entity = new engine.Entity("kart");
    app.root.addChild(entity);
    const kart = { assemblyFrame: entity, batchGroupId: app.batcher.addGroup("kart", true, 1).id, camera, entity, finishes: new Map<string, pc.StandardMaterial>(), visual: entity };
    const world = createCourseWorld(app, document, { drawsKit: true, kitImages: null, modelMeshFailure: null, orchardImages: null, surfaceImages: null }, {
      covered: () => false,
      habitat: () => createHabitatField(document.enclosure, 9.81),
      includeCollisionFixtures: false,
      parkLater: true,
      pipeOpen: false,
    });
    return run({ app, countHeld, kart, world });
  } finally {
    if (pageBefore === undefined) delete global.document;
    else global.document = pageBefore;
    if (windowBefore === undefined) delete global.window;
    else global.window = windowBefore;
    app.destroy();
    if (ammoBefore === undefined) delete global.Ammo;
    else global.Ammo = ammoBefore;
    if (viewBefore === undefined) delete process.env.NEXT_PUBLIC_TEST_WITHOUT_ENCLOSURE;
    else process.env.NEXT_PUBLIC_TEST_WITHOUT_ENCLOSURE = viewBefore;
  }
}

for (const document of [LONGERON_CROSSING_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT]) {
  test(`builds ${document.name} a part at a time, and lets go of it`, async () => {
    test.setTimeout(120_000);
    const build = (upTo: "ground" | "park") =>
      withCourse(document, ({ app, countHeld, kart, world }) => {
        const bare = { held: countHeld(), listeners: getListeners(app) };
        // Nothing of it stands until it is asked for.
        expect(world.course.courseEntities.size).toBe(0);
        expect([world.doors, world.loose, world.backRoad, world.trees, world.surfaces]).toEqual([null, null, null, null, null]);
        expect(world.collisionEntityNames.size).toBe(0);

        world.layGround();
        expect([...world.course.courseEntities.keys()]).toEqual(document.objects.map(({ id }) => id));
        // The road beyond its gate waits for a kart to near it.
        expect(world.backRoad?.road ?? null).toBeNull();
        expect(countHeld()).toBeGreaterThan(bare.held);
        if (upTo === "park") {
          world.light(kart);
          expect(world.lookExposure).toBe(app.scene.exposure);
          world.surround(kart);
          expect(world.kartAtlases === null).toBe(world.isUnderRoof === null);
          for (let slices = 0; !world.grow(1000); slices++) expect(slices).toBeLessThan(2000);
          expect(world.grow(0)).toBe(true);
        }
        const entities = getEntities(app);

        world.destroy();
        expect(countHeld()).toBe(bare.held);
        expect(getListeners(app)).toEqual(bare.listeners);
        // A second goodbye does nothing.
        world.destroy();
        return entities;
      });

    const whole = await build("park");
    expect(await build("park")).toEqual(whole);
    const ground = await build("ground");
    expect(ground.solids.length).toBeGreaterThan(document.objects.length / 2);
    // Its trees stand in the park, not on the ground alone.
    expect(whole.names.length).toBeGreaterThan(ground.names.length);
  });
}

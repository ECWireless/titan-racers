import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { finishSteps } from "../src/game/runtime/frame-jobs";
import { loadPlayCanvasForNode } from "./helpers/node-playcanvas";

type Manager = { _batchGroups: Record<number, pc.BatchGroup>; _batchList: pc.Batch[]; _dirtyGroups: number[] };

/** An application with no screen, and `count` things on it in each of two finishes, one in ten of them in no batch. */
async function createThings(count: number) {
  const engine = await loadPlayCanvasForNode();
  const batches = await import("../src/game/course/course-batches");
  const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 1, id: "course-batches-spec", removeEventListener: () => undefined, style: {}, width: 1 } as unknown as HTMLCanvasElement;
  const app = new engine.AppBase(canvas) as pc.Application;
  const options = new engine.AppOptions();
  options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
  options.batchManager = engine.BatchManager;
  options.componentSystems = [engine.RenderComponentSystem, engine.ModelComponentSystem];
  app.init(options);
  const finishes = [new engine.StandardMaterial(), new engine.StandardMaterial()];
  const things = Array.from({ length: count * 2 }, (_, at) => {
    const entity = new engine.Entity(`thing-${at}`);
    if (at % 3 === 0) entity.addComponent("model", { castShadows: at % 4 < 2, type: "box" });
    else entity.addComponent("render", { castShadows: at % 4 < 2, meshInstances: [new engine.MeshInstance(engine.Mesh.fromGeometry(app.graphicsDevice, new engine.BoxGeometry()), finishes[0]!)] });
    (entity.model ?? entity.render)!.meshInstances!.forEach((part) => (part.material = finishes[at % 2]!));
    entity.setPosition(at, 0, 0);
    return entity;
  });
  return { app, batches, engine, manager: app.batcher as unknown as Manager, things };
}
const isBatched = (at: number) => at % 10 !== 0;
const visualOf = (entity: pc.Entity) => (entity.model ?? entity.render)!;

/** What is drawn in the layer of the world, whatever its order: how many triangles, in which finish, casting or not. */
function getDrawn(app: pc.Application, engine: typeof pc) {
  const { meshInstances, shadowCasters } = app.scene.layers.getLayerById(engine.LAYERID_WORLD) as pc.Layer & { shadowCasters: pc.MeshInstance[] };
  const describe = ({ castShadow, mesh }: pc.MeshInstance) => `${mesh.primitive[0]!.count} ${castShadow}`;
  return { casting: shadowCasters.map(describe).sort(), drawn: meshInstances.map(describe).sort() };
}

test("the engine is the one these private members were read in", async () => {
  // On an upgrade: read BatchManager again, and the steps in course-batches.ts against it.
  const { app, batches, engine } = await createThings(1);
  expect(batches.COURSE_BATCHES_ENGINE).toBe(engine.version);
  expect(batches.getMissingBatchManagerParts(app)).toEqual([]);
  app.destroy();
});

for (const dynamic of [false, true]) {
  test(`${dynamic ? "moving" : "still"} things built a batch a step draw as the engine batches them`, async () => {
    const theirs = await createThings(40);
    const group = theirs.app.batcher.addGroup("things", dynamic, Infinity);
    theirs.things.forEach((entity, at) => {
      theirs.app.root.addChild(entity);
      if (isBatched(at)) visualOf(entity).batchGroupId = group.id;
    });
    theirs.app.batcher.updateAll();

    const ours = await createThings(40);
    const { app, engine, manager, things } = ours;
    const batches = ours.batches.createCourseBatches(app);
    const { id } = batches.addGroup("things", dynamic);
    for (const [at, entity] of things.entries()) {
      app.root.addChild(entity);
      batches.hide(entity);
      if (isBatched(at)) visualOf(entity).batchGroupId = id;
      batches.settle();
      // Nothing for the engine to merge on the next frame, and nothing seen of it yet.
      app.batcher.updateAll();
      expect(manager._batchList).toHaveLength(0);
      expect(getDrawn(app, engine).drawn).toEqual([]);
    }
    let steps = 0;
    const building = batches.buildSteps();
    while (!building.next().done) {
      steps += 1;
      expect(manager._batchList.length).toBeLessThanOrEqual(steps);
      expect(manager._dirtyGroups).toEqual([]);
    }
    expect(manager._batchList.length).toBeGreaterThan(2);
    expect(getDrawn(app, engine)).toEqual(getDrawn(theirs.app, theirs.engine));

    // Taken away, nothing is drawn, though the things still stand, and then go.
    const copies = manager._batchList.map(({ meshInstance }) => meshInstance.material);
    finishSteps(batches.dropSteps());
    expect(manager._batchList).toEqual([]);
    expect(manager._batchGroups).toEqual({});
    expect(getDrawn(app, engine).drawn).toHaveLength(things.length - things.filter((_, at) => isBatched(at)).length);
    things.forEach((entity) => entity.destroy());
    expect(getDrawn(app, engine)).toEqual({ casting: [], drawn: [] });
    expect(manager._dirtyGroups).toEqual([]);
    // A moving batch's copy of its finish goes with it; a finish itself does not.
    if (dynamic) expect(copies.every((copy) => copy.variants.size === 0)).toBe(true);
    app.destroy();
    theirs.app.destroy();
  });
}

test("a batch whose making fails part way still goes", async () => {
  const { app, batches: { createCourseBatches }, manager, things } = await createThings(4);
  const batches = createCourseBatches(app);
  const { id } = batches.addGroup("things", true);
  for (const entity of things) {
    app.root.addChild(entity);
    visualOf(entity).batchGroupId = id;
  }
  // A moving batch draws with a copy of its finish, made once the batch is listed.
  visualOf(things[1]!).meshInstances![0]!.material.clone = () => {
    throw new Error("no copy");
  };
  expect(() => finishSteps(batches.buildSteps())).toThrow("no copy");
  expect(manager._batchList.some(({ meshInstance }) => meshInstance === null)).toBe(true);
  finishSteps(batches.dropSteps());
  expect(manager._batchList).toEqual([]);
  expect(manager._batchGroups).toEqual({});
  app.destroy();
});

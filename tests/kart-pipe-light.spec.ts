import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { FALLS_VIEW_PARK_DOCUMENT } from "../src/game/course/course-document";
import { finishSteps } from "../src/game/runtime/frame-jobs";
import { buildInSteps, type Setting, walk, withRace } from "./helpers/course-race";

// The kart's finishes put in a pipe's light on the road to it
// (kart-pipe-light.ts): what is asked for ahead is what it is then drawn
// with, and until then, or where a shader fails, it is drawn as by day.

type Shaded = { _shaderCache: Map<unknown, { shader: pc.Shader }> };
type Making = { createShaderImpl: (shader: pc.Shader) => unknown };

/** A kart of three finishes in a course's light: two its batches draw, in copies, and one a part draws by itself. */
async function withKart(run: (kart: {
  /** Draws it, and gives the shaders it was drawn with, by finish. */
  draw: () => Map<string, pc.Shader[]>;
  /** What each of its materials, its batches' copies too, has of the pipe's: its own chunks, and the kart's share. */
  getLit: () => Record<string, boolean>;
  /** The shaders made since the last call. */
  takeMade: () => pc.Shader[];
  finishes: Map<string, pc.StandardMaterial>;
  setting: Setting;
}) => Promise<void> | void) {
  await withRace(async (setting) => {
    const { app, kart, makeWorld } = setting;
    const engine = await import("playcanvas");
    const finishes = kart.finishes as Map<string, pc.StandardMaterial>;
    for (const [name, batchGroupId] of [["tire", kart.batchGroupId], ["screen", -1]] as const) {
      const finish = new engine.StandardMaterial();
      // Unlike the paint, so it has a shader of its own.
      if (name === "tire") finish.useMetalness = true;
      else finish.useFog = false;
      finishes.set(name, finish);
      const part = new engine.Entity(name);
      const mesh = engine.Mesh.fromGeometry(app.graphicsDevice, new engine.BoxGeometry());
      part.addComponent("render", { batchGroupId, meshInstances: [new engine.MeshInstance(mesh, finish)] });
      kart.visual.addChild(part);
    }
    for (const [name, finish] of finishes) {
      finish.name = name;
      finish.update();
    }
    const made: pc.Shader[] = [];
    const device = app.graphicsDevice as unknown as Making;
    const make = device.createShaderImpl;
    device.createShaderImpl = function (shader) {
      made.push(shader);
      return make.call(this, shader);
    };
    kart.camera.camera!.toneMapping = engine.TONEMAP_NEUTRAL;
    const world = makeWorld(FALLS_VIEW_PARK_DOCUMENT);
    walk(buildInSteps(world, kart));
    app.batcher.generate([kart.batchGroupId]);
    // The engine would make them twice on its first frame (playcanvas-application.ts).
    app.off("prerender", (app as unknown as { _firstBatch: () => void })._firstBatch, app);
    const { getBatchMeshInstances } = await import("../src/game/course/course-interior");
    const getDrawn = () => {
      const own = new Set<pc.Material>(finishes.values());
      const alone = app.scene.layers.getLayerById(engine.LAYERID_WORLD)!.meshInstances.filter(({ material }) => own.has(material));
      return [...getBatchMeshInstances(app, kart.batchGroupId), ...alone];
    };
    await run({
      draw() {
        for (const instance of getDrawn()) instance.cull = false;
        app.render();
        return new Map(getDrawn().map((instance) => [instance.material.name, [...(instance as unknown as Shaded)._shaderCache.values()].map(({ shader }) => shader)]));
      },
      finishes,
      getLit: () => {
        const all = new Map([...[...finishes].map(([name, finish]) => [`own ${name}`, finish] as const), ...getDrawn().map(({ material }) => [`drawn ${material.name}`, material] as const)]);
        return Object.fromEntries([...all].map(([name, material]) => {
          const [chunk, share] = [material.hasShaderChunks && material.shaderChunks.glsl.size > 0, Boolean(material.getParameter("uPipeLight[0]"))];
          expect(chunk).toBe(share);
          return [name, chunk];
        }).sort());
      },
      setting,
      takeMade: () => made.splice(0),
    });
  });
}

const ALL = ["drawn paint", "drawn screen", "drawn tire", "own paint", "own screen", "own tire"];
const lit = (isLit: (name: string) => boolean) => Object.fromEntries(ALL.map((name) => [name, isLit(name)]));

test("the kart's pipe shaders asked for ahead are the very ones it is then drawn with, and until then it is as in any race", async () => {
  test.setTimeout(120_000);
  await withKart(async ({ draw, finishes, getLit, setting: { app, kart, links, share }, takeMade }) => {
    const { kartPipeLightSteps } = await import("../src/game/course/kart-pipe-light");
    const plain = draw();
    expect([...plain.keys()].sort()).toEqual(["paint", "screen", "tire"]);
    expect([...plain.values()].every((shaders) => shaders.length > 0)).toBe(true);
    takeMade();
    const steps = kartPipeLightSteps(app, { batchGroupId: kart.batchGroupId, camera: kart.camera, finishes: finishes.values(), links, share, solidFinish: (part) => part.material });
    let step = steps.next();
    for (; !step.done; step = steps.next()) expect(getLit()).toEqual(lit(() => false));
    const asked = takeMade();
    expect(asked.length).toBeGreaterThanOrEqual(3);
    // A race that never gets to the pipe goes on with what it had.
    expect(getLit()).toEqual(lit(() => false));
    expect(draw()).toEqual(plain);
    expect(takeMade()).toEqual([]);

    // Two at a call, and none twice.
    const light = step.value;
    const counts: number[] = [];
    for (let done = false; !done; ) {
      done = light(2);
      counts.push(Object.values(getLit()).filter(Boolean).length);
    }
    // Five materials in all: the part drawn by itself is in its finish, and is seen here twice.
    expect(counts).toEqual([2, 5, 6]);
    expect(getLit()).toEqual(lit(() => true));
    const drawn = draw();
    expect(takeMade().map(({ name }) => name)).toEqual([]);
    const used = new Set([...drawn.values()].flat());
    expect(asked.filter((shader) => !used.has(shader)).map(({ name }) => name)).toEqual([]);
    for (const [name, shaders] of drawn) expect(shaders.some((shader) => asked.includes(shader)), name).toBe(true);
  });
});

test("a finish whose pipe shader did not link stays as it is by day, its batches with it, and the others are lit", async () => {
  test.setTimeout(120_000);
  for (const broken of ["tire", "screen"]) {
    await withKart(async ({ draw, finishes, getLit, setting: { app, kart, share }, takeMade }) => {
      const { kartPipeLightSteps } = await import("../src/game/course/kart-pipe-light");
      const plain = draw();
      const links = { ahead: (make: () => pc.Shader) => make() };
      const steps = kartPipeLightSteps(app, { batchGroupId: kart.batchGroupId, camera: kart.camera, finishes: finishes.values(), links, share, solidFinish: (part) => part.material });
      // A material a step, in the order they are drawn.
      let step = steps.next();
      for (const name of plain.keys()) {
        takeMade();
        step = steps.next();
        // Linked in their turn since, but that one.
        if (name === broken) for (const shader of takeMade()) shader.failed = true;
      }
      if (!step.done) throw new Error("More of the kart is asked for than is drawn.");
      const light = step.value;
      expect(light(Infinity)).toBe(true);
      expect(getLit()).toEqual(lit((name) => !name.endsWith(broken)));
      const drawn = draw();
      expect(drawn.get(broken)).toEqual(plain.get(broken));
      expect([...drawn.values()].flat().filter(({ failed }) => failed)).toEqual([]);
    });
  }
});

test("a request for the kart's pipe shaders that fails leaves nothing of it held, however often it is tried", async () => {
  test.setTimeout(120_000);
  await withKart(async ({ draw, finishes, setting: { app, kart, links, share, takeStock } }) => {
    const { kartPipeLightSteps } = await import("../src/game/course/kart-pipe-light");
    const { getBatchMeshInstances } = await import("../src/game/course/course-interior");
    draw();
    const counts = () => getBatchMeshInstances(app, kart.batchGroupId).map(({ mesh }) => mesh.refCount);
    const [before, stock] = [counts(), takeStock()];
    const broken = { ahead: () => { throw new Error("no shader"); } };
    const ask = (from: Pick<typeof links, "ahead">) => finishSteps(kartPipeLightSteps(app, { batchGroupId: kart.batchGroupId, camera: kart.camera, finishes: finishes.values(), links: from, share, solidFinish: (part) => part.material }));
    for (let tries = 0; tries < 3; tries++) expect(() => ask(broken)).toThrow("no shader");
    expect(counts()).toEqual(before);
    expect(takeStock()).toEqual(stock);
    expect(ask(links)(Infinity)).toBe(true);
    expect(counts()).toEqual(before);
  });
});

test("a rival drawn in the kart's finishes takes its own share of the light, by shaders asked for ahead", async () => {
  test.setTimeout(120_000);
  await withKart(async ({ draw, finishes, setting: { app, kart, links, share }, takeMade }) => {
    const engine = await import("playcanvas");
    const { createKartPipeShare, kartPipeLightSteps, PIPE_LIGHT } = await import("../src/game/course/kart-pipe-light");
    const { getBatchMeshInstances } = await import("../src/game/course/course-interior");
    // As createGhostKartVisual makes one: in batches of its own, with no shadows.
    const { id } = app.batcher.addGroup("rival", true, Infinity);
    const root = new engine.Entity("rival");
    app.root.addChild(root);
    for (const name of ["paint", "tire"]) {
      const part = new engine.Entity(name);
      const mesh = engine.Mesh.fromGeometry(app.graphicsDevice, new engine.BoxGeometry());
      part.addComponent("render", { batchGroupId: id, castShadows: false, meshInstances: [new engine.MeshInstance(mesh, finishes.get(name)!)], receiveShadows: false });
      root.addChild(part);
    }
    app.batcher.generate([id]);
    draw();
    takeMade();
    const steps = kartPipeLightSteps(app, { batchGroupId: kart.batchGroupId, camera: kart.camera, finishes: finishes.values(), links, rivals: [id], share, solidFinish: (part) => part.material });
    let step = steps.next();
    // Turned see-through and solid again meanwhile, either's batches are others each time.
    while (!step.done) {
      app.batcher.generate([kart.batchGroupId, id]);
      step = steps.next();
    }
    const asked = takeMade();
    const light = step.value;
    root.enabled = false;
    // It comes in sight half-way through, its batches made afresh of finishes lit and not.
    light(1);
    root.enabled = true;
    app.batcher.generate([id]);
    while (!light(1));
    const rival = () => getBatchMeshInstances(app, id);
    expect(rival()).toHaveLength(2);
    for (const { material } of rival()) expect(material.getParameter(PIPE_LIGHT)).toBeTruthy();
    const own = createKartPipeShare();
    own[0] = 0.02;
    share[0] = 0.5;
    for (const instance of rival()) {
      instance.cull = false;
      instance.setParameter(PIPE_LIGHT, own);
    }
    draw();
    expect(takeMade().map(({ name }) => name)).toEqual([]);
    for (const instance of rival()) {
      const used = [...(instance as unknown as Shaded)._shaderCache.values()].map(({ shader }) => shader);
      expect(used.some((shader) => asked.includes(shader))).toBe(true);
      expect((instance.getParameter(PIPE_LIGHT) as unknown as { data: Float32Array }).data[0]).toBeCloseTo(0.02, 6);
      expect((instance.material.getParameter(PIPE_LIGHT) as unknown as { data: Float32Array }).data[0]).toBeCloseTo(0.5, 6);
    }
    root.destroy();
    app.batcher.removeGroup(id);
  });
});

for (const both of [false, true]) {
  test(`${both ? "a kart and its rival" : "a kart"} see-through as the pipe's shaders are asked for ${both ? "are" : "is"} solid in it at once, by those`, async () => {
    test.setTimeout(120_000);
    await withKart(async ({ draw, finishes, getLit, setting: { app, kart, links, share }, takeMade }) => {
      const engine = await import("playcanvas");
      const { kartPipeLightSteps, PIPE_LIGHT } = await import("../src/game/course/kart-pipe-light");
      const { getBatchMeshInstances } = await import("../src/game/course/course-interior");
      const { createSeeThroughSwitch, getSolidFinish } = await import("../src/game/ghost/see-through-switch");
      const { createGhostMaterial } = await import("../src/game/ghost/ghost-kart-visual");
      const { id } = app.batcher.addGroup("rival", true, Infinity);
      const root = new engine.Entity("rival");
      app.root.addChild(root);
      for (const name of finishes.keys()) {
        const part = new engine.Entity(name);
        const mesh = engine.Mesh.fromGeometry(app.graphicsDevice, new engine.BoxGeometry());
        part.addComponent("render", { batchGroupId: id, castShadows: false, meshInstances: [new engine.MeshInstance(mesh, finishes.get(name)!)], receiveShadows: false });
        root.addChild(part);
      }
      const ghost = createGhostMaterial(1);
      const switches = [createSeeThroughSwitch(app, kart.visual, kart.batchGroupId, () => ghost), createSeeThroughSwitch(app, root, id, () => ghost)];
      const batch = () => app.batcher.generate([kart.batchGroupId, id]);
      const drawAll = () => {
        for (const instance of getBatchMeshInstances(app, id)) instance.cull = false;
        draw();
      };
      batch();
      drawAll();
      switches[0]!(true);
      if (both) switches[1]!(true);
      batch();
      drawAll();
      takeMade();
      const steps = kartPipeLightSteps(app, { batchGroupId: kart.batchGroupId, camera: kart.camera, finishes: finishes.values(), links, rivals: [id], share, solidFinish: getSolidFinish });
      let step = steps.next();
      while (!step.done) step = steps.next();
      expect(takeMade().length).toBeGreaterThanOrEqual(3);
      while (!step.value(2));
      // What is drawn see-through is as it was, and in no pipe's light.
      expect(ghost.getParameter(PIPE_LIGHT)).toBeUndefined();
      drawAll();
      takeMade();
      // At the mouth both are solid, in one frame.
      for (const turn of switches) turn(false);
      batch();
      drawAll();
      expect(takeMade().map(({ name }) => name)).toEqual([]);
      expect(getLit()).toEqual(lit(() => true));
      for (const { material } of getBatchMeshInstances(app, id)) expect(material.getParameter(PIPE_LIGHT)).toBeTruthy();
      root.destroy();
      app.batcher.removeGroup(id);
      ghost.destroy();
    });
  });
}

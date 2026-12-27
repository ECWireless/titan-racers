import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";
import type * as Pc from "playcanvas";

import { BACK_ROAD_HALT, getBackRoad } from "../src/game/course/course-back-road";
import { FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import {
  crossesPipe,
  fromOtherMouth,
  fromPipe,
  isBeforeMouth,
  isInBore,
  isMouthFoot,
  lengthenPipe,
  passedPipeMarker,
  passesPipe,
  PIPE_CHANGE,
  PIPE_INSIDE,
  PIPE_SCREEN,
  pipeEnd,
  pipeSolids,
  holdPipeSpeed,
  pipeSpeedLimit,
  pipeSpeedLimitOut,
  swingPipeScreen,
  toPipe,
  turnPipe,
} from "../src/game/course/course-pipe";
import type { addCourseBackRoad } from "../src/game/course/course-back-road-scene";
import type { PipeInside } from "../src/game/course/course-pipe-scene";
import { getRiverRoad } from "../src/game/course/course-river-road";
import { add, type Vector3 } from "../src/game/enclosure/island-three";
import { PHYSICS_GROUP, PHYSICS_MASK } from "../src/game/physics/collision-groups";
import { createGhostPose } from "../src/game/ghost/ghost-playback";
import { OpponentMotion } from "../src/game/room/opponent-motion";
import { createRoadLine, SCREEN_LAPSES_MS } from "../src/game/room/road-line";
import { loadAmmoForNode, startPhysics } from "./helpers/node-ammo";
import { loadPlayCanvasForNode } from "./helpers/node-playcanvas";

// The inside of the pipe between the two courses (course-pipe.ts), in both
// worlds, as numbers and as the race's own scene builds it in the vendored
// Ammo's world; and the rail the chase view rides in it (camera-rail.ts).

const switchBefore = process.env.NEXT_PUBLIC_RIVER_ROAD;
test.beforeAll(() => (process.env.NEXT_PUBLIC_RIVER_ROAD = "1"));
test.afterAll(() => {
  if (switchBefore === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
  else process.env.NEXT_PUBLIC_RIVER_ROAD = switchBefore;
});

const WORLDS = [
  { document: LONGERON_CROSSING_DOCUMENT, name: "the village's lane", way: "back" },
  { document: FALLS_VIEW_PARK_DOCUMENT, name: "the river road", way: "river" },
] as const;
type World = (typeof WORLDS)[number];
const roadOf = ({ document }: World) => getBackRoad(document) ?? getRiverRoad(document)!;
const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z;

test("is one pipe in both worlds: its solids alike to the last, in each one's own frame", () => {
  const [village, river] = WORLDS.map((world) => {
    const { inside } = roadOf(world).pipe;
    return pipeSolids(inside).map(({ center, forward, halfExtents, kind, name, surface, up }) => ({
      center: toPipe(inside, center),
      forward: [dot(forward, inside.right), dot(forward, inside.up), dot(forward, inside.forward)],
      halfExtents,
      kind,
      name,
      surface,
      up: [dot(up, inside.right), dot(up, inside.up), dot(up, inside.forward)],
    }));
  });
  expect(village!.length).toBe(river!.length);
  village!.forEach((one, k) => {
    const other = river![k]!;
    expect([one.name, one.kind, one.surface, one.halfExtents]).toEqual([other.name, other.kind, other.surface, other.halfExtents]);
    const flat = ({ center, forward, up }: typeof one) => [center.x, center.y, center.z, ...forward, ...up];
    flat(one).forEach((value, axis) => expect(Math.abs(value - flat(other)[axis]!), `${one.name} ${axis}`).toBeLessThan(1e-6));
  });
  // 60 m of whole sections, a bed 0.66 m wide 10 cm over the bore's lowest.
  expect(PIPE_INSIDE.sections * PIPE_INSIDE.section).toBeCloseTo(60, 9);
  expect(PIPE_INSIDE.bedHalf).toBeCloseTo(Math.sqrt(PIPE_INSIDE.radius ** 2 - PIPE_INSIDE.bed ** 2), 3);
  expect(PIPE_INSIDE.radius - PIPE_INSIDE.bed).toBeCloseTo(0.1, 9);
});

for (const world of WORLDS) {
  test(`runs in from ${world.name}'s own mouth, on the line of the pipe seen outside`, () => {
    const road = roadOf(world);
    const { inside } = road.pipe;
    const boxes = Array.from({ length: road.sliceCount }, (_, k) => road.slice(k).boxes).flat();
    // Square axes, up away from the ground.
    expect([dot(inside.right, inside.up), dot(inside.up, inside.forward), dot(inside.right, inside.forward)].every((d) => Math.abs(d) < 1e-6)).toBe(true);
    // The sections a camera outside may see lie under the ground, their whole width.
    for (let z = 1; z <= pipeEnd(PIPE_INSIDE.outside); z += 0.5) {
      for (const x of [-0.6, 0, 0.6]) {
        const { above, s, t } = road.toRoad(fromPipe(inside, x, 0.62, z));
        expect(road.height(s, t) - above, `${x}, ${z}`).toBeGreaterThan(0.1);
      }
    }
    const drawn = boxes.filter(({ name }) => /-road-pipe-drawn-\d+$/.test(name));
    expect(drawn).toHaveLength(BACK_ROAD_HALT.pipe.sides);
    for (const { center, forward, halfExtents } of drawn) {
      // Each plank as far off the axis at both its ends, within 2 cm over its 18 m.
      const ends = [-1, 1].map((end) => toPipe(inside, { x: center.x + forward.x * halfExtents.z * end, y: center.y + forward.y * halfExtents.z * end, z: center.z + forward.z * halfExtents.z * end }));
      const off = ends.map(({ x, y }) => Math.hypot(x, y));
      for (const far of off) expect(Math.abs(far - off[0]!)).toBeLessThan(0.1);
      for (const { z } of ends) expect(Math.min(Math.abs(z), Math.abs(z - BACK_ROAD_HALT.pipe.length))).toBeLessThan(0.5);
    }
  });
}

test("meets a kart that comes in off its line with no end but the headwall's", () => {
  const { inside } = roadOf(WORLDS[0]).pipe;
  const boxes = pipeSolids(inside);
  for (const side of [-1, 1]) {
    const sides = boxes.filter(({ name }) => name.includes(side < 0 ? "wall-side-a" : "wall-side-b"));
    // Each length's face at both its ends: [in from the mouth, out from the bed's middle].
    const faces = sides.map(({ center, forward, halfExtents, right, up }) => {
      expect(dot(up, inside.up)).toBeCloseTo(1, 9);
      return [-1, 1].map((end) => {
        const place = toPipe(inside, add(add(center, right, -side * halfExtents.x), forward, end * halfExtents.z));
        return [place.z, side * place.x] as const;
      });
    });
    // From the bore's own width at the ring's face, each on from the last, to past the stop.
    expect(faces[0]![0]![0]).toBeCloseTo(0, 6);
    expect(faces[0]![0]![1]).toBeCloseTo(PIPE_INSIDE.radius, 6);
    expect(faces.at(-1)![1]![0]).toBeCloseTo(pipeEnd(), 6);
    faces.slice(1).forEach(([start], k) => start!.forEach((value, axis) => expect(value).toBeCloseTo(faces[k]![1]![axis]!, 6)));
    // Closing in by less than 8 degrees, and never inside the seen bed.
    for (const [from, to] of faces) {
      expect((from![1] - to![1]) / (to![0] - from![0])).toBeLessThan(Math.tan((8 * Math.PI) / 180));
      expect(to![1]).toBeGreaterThan(PIPE_INSIDE.bedHalf);
    }
  }
  // Nothing else solid stands lower than the sides' tops but the stop.
  for (const { center, name } of boxes.filter(({ kind, name }) => kind === "solid" && !/wall-side|stop/.test(name))) {
    expect(toPipe(inside, center).y, name).toBeGreaterThan(-0.1);
  }
  // The headwall's feet under the bore's curve go: two in each world, its own mouth's.
  for (const world of WORLDS) {
    const road = roadOf(world);
    const feet = Array.from({ length: road.sliceCount }, (_, k) => road.slice(k).boxes).flat().filter(({ name }) => isMouthFoot(name));
    expect(feet).toHaveLength(2);
    for (const { center } of feet) expect(toPipe(road.pipe.inside, center).z).toBeLessThan(PIPE_INSIDE.through);
  }
});

test("stops a kart evenly before its end, and marks where a reset sets it", () => {
  const end = pipeEnd();
  const held = end - PIPE_INSIDE.stop - PIPE_INSIDE.nose;
  expect(pipeSpeedLimit(held, end)).toBe(0);
  // Past it, it is brought back, and gently.
  expect(pipeSpeedLimit(held + 0.01, end)).toBeCloseTo(-0.1, 9);
  expect(pipeSpeedLimit(held + 1, end)).toBe(-1);
  // At top speed's braking it is met about 9 m before.
  expect(pipeSpeedLimit(held - 9, end)).toBeGreaterThan(12);
  expect(pipeSpeedLimit(30, end)).toBeGreaterThan(20);
  expect(passedPipeMarker(2.9, 3.1)).toEqual({ way: 1, z: 3 });
  expect(passedPipeMarker(3.1, 2.9)).toEqual({ way: -1, z: 3 });
  expect(passedPipeMarker(14.9, 15.1)).toEqual({ way: 1, z: 15 });
  expect(passedPipeMarker(15.1, 14.9)).toEqual({ way: -1, z: 15 });
  expect(passedPipeMarker(0, 2)).toBeNull();
  expect(passedPipeMarker(16, 17)).toBeNull();
  // In the bore, and on the ground before the mouth, but not over the bank.
  expect(isInBore({ x: 0, y: -0.4, z: 20 }, end)).toBe(true);
  expect(isInBore({ x: 0, y: 1.2, z: 20 }, end)).toBe(false);
  expect(isBeforeMouth({ x: 0.5, y: -0.4, z: -2 }, false)).toBe(true);
  expect(isBeforeMouth({ x: 0, y: 1.1, z: 5 }, false)).toBe(false);
});

test("takes a kart in by the mouth's ring alone, and keeps it until it is out by it", () => {
  const end = pipeEnd();
  const at = (x: number, y: number, z: number) => ({ x, y, z });
  expect(passesPipe(false, at(0, -0.42, -0.1), at(0, -0.42, 0.1), end)).toBe(true);
  expect(passesPipe(false, at(0.3, -0.42, -0.02), at(0.25, -0.42, 0.2), end)).toBe(true);
  // Beside the ring, over it, and falling through the bore's line past the bank.
  expect(passesPipe(false, at(1.4, -0.42, -0.01), at(0.3, -0.42, 0.1), end)).toBe(false);
  expect(passesPipe(false, at(0, 1.1, 0.3), at(0, 0.6, 0.4), end)).toBe(false);
  expect(passesPipe(false, at(0, 0.8, 30), at(0, 0.5, 30.1), end)).toBe(false);
  expect(passesPipe(true, at(0, -0.42, 30), at(0, -0.42, 30.2), end)).toBe(true);
  expect(passesPipe(true, at(0, -0.42, 0.1), at(0, -0.42, -0.1), end)).toBe(false);
});

test("swings its screen out and up to level, slowly at either end", () => {
  expect(swingPipeScreen(-1)).toBe(0);
  expect(swingPipeScreen(0)).toBe(0);
  expect(swingPipeScreen(PIPE_SCREEN.seconds / 2)).toBeCloseTo(45, 9);
  expect(swingPipeScreen(PIPE_SCREEN.seconds)).toBe(90);
  expect(swingPipeScreen(PIPE_SCREEN.seconds + 5)).toBe(90);
  const step = (at: number) => swingPipeScreen(at + 1 / 60) - swingPipeScreen(at);
  expect(step(0)).toBeLessThan(0.1);
  expect(step(PIPE_SCREEN.seconds - 1 / 60)).toBeLessThan(0.1);
  for (let k = 0; k < PIPE_SCREEN.seconds * 60; k++) expect(step(k / 60)).toBeGreaterThan(0);
});

test("keeps its far end ahead of a kart between two courses, to 120 m, and its near one behind it", () => {
  const { clear, hold, middle, most, sections: more } = PIPE_CHANGE;
  expect(PIPE_INSIDE.section * most).toBeCloseTo(120, 9);
  // Nothing is put on for a kart at the middle, which sees the end as far off as it did.
  expect(lengthenPipe(middle - 2, PIPE_INSIDE.sections)).toBe(PIPE_INSIDE.sections);
  let sections: number = PIPE_INSIDE.sections;
  for (let z: number = middle; z < 115; z += 0.1) {
    const now = lengthenPipe(z, sections);
    expect([0, more]).toContain(now - sections);
    if (now < most) expect(pipeEnd(now) - z).toBeGreaterThanOrEqual(clear);
    // Never so short that the kart is slowed before the last of it is on.
    if (now < most) expect(pipeSpeedLimit(z, pipeEnd(now))).toBeGreaterThan(20);
    sections = now;
  }
  expect(sections).toBe(most);
  expect(pipeSpeedLimit(pipeEnd(most) - PIPE_INSIDE.stop - PIPE_INSIDE.nose, pipeEnd(most))).toBe(0);
  expect(pipeSpeedLimitOut(hold)).toBe(0);
  expect(pipeSpeedLimitOut(hold - 0.01)).toBeCloseTo(-0.1, 9);
  // Only between two courses is the mouth not to be reached.
  expect(holdPipeSpeed(-9, hold, pipeEnd(most), true)).toBeCloseTo(0, 9);
  expect(holdPipeSpeed(-9, hold, pipeEnd(most), false)).toBe(-9);
  expect(holdPipeSpeed(9, hold, pipeEnd(most), true)).toBe(9);
  expect(pipeSpeedLimitOut(hold + 9)).toBeGreaterThan(12);
});

test("turns a place in one course's pipe to the same place in the other's, from its other mouth", () => {
  const [from, to] = WORLDS.map((world) => roadOf(world).pipe.inside) as [ReturnType<typeof roadOf>["pipe"]["inside"], ReturnType<typeof roadOf>["pipe"]["inside"]];
  for (const [one, other] of [[from, to], [to, from]] as const) {
    for (const sections of [PIPE_INSIDE.sections, PIPE_CHANGE.most]) {
      const end = pipeEnd(sections);
      const move = turnPipe(one, other, end);
      const back = turnPipe(other, one, end);
      for (const [x, y, z] of [[0, 0, 0], [0.31, -0.42, 34.7], [-0.2, 0.5, end]] as const) {
        const there = move.point({ ...fromPipe(one, x, y, z) });
        const place = toPipe(other, there);
        expect(Math.hypot(place.x + x, place.y - y, place.z - fromOtherMouth(z, end))).toBeLessThan(1e-9);
        const home = toPipe(one, back.point(there));
        expect(Math.hypot(home.x - x, home.y - y, home.z - z)).toBeLessThan(1e-9);
      }
      // Its joints come where joints were.
      const joint = (z: number) => (z - PIPE_INSIDE.through) / PIPE_INSIDE.section;
      expect(joint(fromOtherMouth(PIPE_INSIDE.through + 3 * PIPE_INSIDE.section, end))).toBeCloseTo(sections - 3, 9);
      // A direction, a spin, and a turn go with it.
      const ahead = move.direction({ ...one.forward });
      expect(dot(ahead, other.forward)).toBeCloseTo(-1, 9);
      expect(dot(move.direction({ ...one.up }), other.up)).toBeCloseTo(1, 9);
      const turned = move.rotation({ w: 1, x: 0, y: 0, z: 0 });
      expect(Math.hypot(turned.w, turned.x, turned.y, turned.z)).toBeCloseTo(1, 9);
      const { w, x, y, z } = turned;
      // What it does to the z axis is what the move does.
      const axis = { x: 2 * (x * z + w * y), y: 2 * (y * z - w * x), z: 1 - 2 * (x * x + y * y) };
      expect(Math.abs(dot(axis, move.direction({ x: 0, y: 0, z: 1 })) - 1)).toBeLessThan(1e-9);
    }
  }
});

/** The road's scene, built whole but for its models' files, which fail, or are as `models` has them; with the pipe's inside if `open`. */
async function withScene(world: World, open: boolean, run: (parts: { app: Pc.AppBase; engine: typeof Pc; pipe: PipeInside | null; scene: NonNullable<ReturnType<typeof addCourseBackRoad>> }) => void | Promise<void>, models = () => Promise.reject<void>(new Error("None here."))) {
  const global = globalThis as { Ammo?: unknown };
  const before = global.Ammo;
  const engine = await loadPlayCanvasForNode();
  global.Ammo = await loadAmmoForNode();
  const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 1, id: "pipe-spec", removeEventListener: () => undefined, style: {}, width: 1 } as unknown as HTMLCanvasElement;
  const app = new engine.AppBase(canvas);
  const options = new engine.AppOptions();
  options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
  options.componentSystems = [engine.CameraComponentSystem, engine.RenderComponentSystem, engine.CollisionComponentSystem, engine.RigidBodyComponentSystem, engine.LightComponentSystem];
  app.init(options);
  startPhysics(app);
  try {
    const { addCourseBackRoad } = await import("../src/game/course/course-back-road-scene");
    const { createPipeInside } = await import("../src/game/course/course-pipe-scene");
    const camera = new engine.Entity();
    camera.addComponent("camera");
    app.root.addChild(camera);
    const material = () => new engine.StandardMaterial();
    const pipe = open ? createPipeInside(app, camera, { daylight: () => 1, dusk: () => 0, kartShare: new Float32Array([1]) }) : null;
    const scene = addCourseBackRoad(app, world.document, {
      asphalt: material(),
      backRoadModels: models,
      fence: { mesh: material(), steel: material() },
      kit: () => ({ coat: material(), mineral: material() }),
      orchardGrass: material(),
      pipe: () => pipe,
      riverModels: models,
      surfaceResolver: { addStandaloneSurface: () => undefined } as never,
    })!;
    scene.start();
    // All of it, or a test's own growing would finish it and seem to build more.
    for (let k = 0, still = 0, steps = 0; k < 20_000 && !scene.built && still < 200; k++) {
      scene.grow(20);
      // One whose models are still to come has no more to do.
      still = scene.timings.length === steps ? still + 1 : 0;
      steps = scene.timings.length;
      if (k % 50 === 0) await new Promise((resolve) => setTimeout(resolve));
    }
    await run({ app, engine, pipe, scene });
    pipe?.destroy();
    scene.destroy();
    expect(app.root.find((node) => Boolean((node as Pc.Entity).rigidbody))).toHaveLength(0);
  } finally {
    app.destroy();
    if (before === undefined) delete global.Ammo;
    else global.Ammo = before;
  }
}

for (const world of WORLDS) {
  test(`${world.name}'s road stands, plain, though its models' files never come, by when a kart coming back needs it`, async () => {
    test.setTimeout(120_000);
    let come = () => {};
    const models = () => new Promise<void>((resolve) => (come = resolve));
    // On the way out: the pipe is laid and drawn, plain, and the rest waits for them.
    await withScene(world, true, async ({ app, pipe, scene }) => {
      expect(scene.mouth!.frame).toBe(pipe!.frame);
      expect(app.root.findByName("course-pipe-sections")).not.toBeNull();
      expect([scene.built, pipe!.modelled]).toEqual([false, false]);
      const { finishSteps } = await import("../src/game/runtime/frame-jobs");
      const { standBackRoadSteps } = await import("../src/game/course/course-back-road-scene");
      // On the way back: waited for so long, and no longer.
      const steps = standBackRoadSteps(scene, 30);
      const begun = performance.now();
      expect([steps.next().done, steps.next().done, scene.built]).toEqual([false, false, false]);
      finishSteps(steps);
      expect(performance.now() - begun).toBeGreaterThan(30);
      expect(scene.built).toBe(true);
      expect(pipe!.modelled).toBe(false);
      // Those that come after all change nothing under the kart.
      const bodies = () => app.root.find((node) => Boolean((node as Pc.Entity).rigidbody)).length;
      const before = bodies();
      come();
      await new Promise((resolve) => setTimeout(resolve));
      for (let k = 0; k < 50; k++) scene.grow(20);
      expect([bodies(), scene.built, pipe!.modelled]).toEqual([before, true, false]);
    }, models);
  });

  test(`stands shut on ${world.name} with no course across: its bars solid, and nothing of its inside there`, async () => {
    test.setTimeout(120_000);
    await withScene(world, false, ({ app }) => {
      const { inside } = roadOf(world).pipe;
      const kart = { filterCollisionGroup: PHYSICS_GROUP.kart, filterCollisionMask: PHYSICS_MASK.kart };
      const hit = app.systems.rigidbody!.raycastFirst(fromPipe(inside, 0, -0.35, -1) as Pc.Vec3, fromPipe(inside, 0, -0.35, 3) as Pc.Vec3, kart);
      expect(hit?.entity.name).toContain("-pipe-bar-");
      expect(app.root.find((node) => /course-pipe|-pipe-(bed|wall|stop|ramp|lip|plate)/.test(node.name))).toHaveLength(0);
    });
  });

  test(`its screen on ${world.name} is up for a rival by when it gets there, slow or fast, going in or coming out, and shuts behind it`, async () => {
    test.setTimeout(120_000);
    await withScene(world, true, ({ app, engine, scene }) => {
      const { inside } = roadOf(world).pipe;
      const line = createRoadLine();
      line.lay(inside);
      const hinge = app.root.findByName("course-back-road-pipe-screen-hinge") as Pc.Entity;
      const turnedBy = () => (2 * Math.acos(Math.min(1, Math.abs(hinge.getLocalRotation().w))) * 180) / Math.PI;
      // The bars, from their foot to near their top, as they hang now.
      const bars = Array.from({ length: 12 }, (_, k) => fromPipe(inside, 0, -0.55 + k * 0.08, -0.05));
      const isInBars = (z: number) => {
        const transform = hinge.getWorldTransform();
        return bars.some((bar) => {
          const at = toPipe(inside, transform.transformPoint(new engine.Vec3(bar.x, bar.y, bar.z)));
          return Math.abs(at.z - z) < 0.3 && at.y < -0.2;
        });
      };
      let now = 5;
      const frame = (isHeld: boolean) => {
        scene.holdScreen(isHeld);
        scene.frame(fromPipe(inside, 0, 0, -4) as Pc.Vec3, inside.forward, fromPipe(inside, 0, 0.3, -6) as Pc.Vec3, (now += 1 / 60));
      };
      frame(false);
      // Shut, a kart at it would be in them.
      expect(isInBars(0)).toBe(true);
      for (const speed of [8, 23]) {
        for (const way of [1, -1]) {
          const name = `${speed} m/s ${way > 0 ? "in" : "out"}`;
          const velocity = { x: inside.forward.x * way * speed, y: inside.forward.y * way * speed, z: inside.forward.z * way * speed };
          let clashes = 0;
          for (let z = -45 * way; z * way < 30; z += (way * speed) / 60) {
            frame(line.opensScreen({ position: fromPipe(inside, 0, -0.42, z), velocity }, 60));
            if (z * way < -40) expect(turnedBy(), name).toBeCloseTo(0, 3);
            if (isInBars(z)) clashes += 1;
          }
          expect(clashes, name).toBe(0);
          for (let k = 0; k < 120; k++) frame(line.opensScreen({ position: fromPipe(inside, 0, -0.42, 30 * way), velocity }, 60));
          expect(turnedBy(), name).toBeCloseTo(0, 3);
        }
      }
      // One on a slow link is heard steadily, its states old as they come: the screen is as far up for it, and does not tremble.
      for (const late of [100, 220, 400, 800]) {
        for (const jitter of [0, 40]) {
          for (const speed of [8, 23]) {
            const name = `${speed} m/s, ${late} ms late, ${jitter} ms of jitter`;
            const velocity = { x: inside.forward.x * speed, y: inside.forward.y * speed, z: inside.forward.z * speed };
            const rival = new OpponentMotion();
            const pose = createGhostPose();
            // The page's own clock is not the room's.
            const pageMs = (roomMs: number) => roomMs + 7_000;
            let [sent, arrives, flips, most] = [0, 0, 0, 0];
            let [last, turned] = [-Infinity, 0];
            let was = false;
            let least = Infinity;
            // Six seconds off as the first is sent, and gone on past for three.
            for (let k = 0; k < 60 * 11; k++) {
              const ms = (k * 1000) / 60;
              for (;;) {
                const at = (sent * 1000) / 30;
                // In the order sent, as one connection brings them.
                arrives = Math.max(arrives, at + late + jitter * Math.sin(sent * 2.4));
                if (arrives > ms) break;
                rival.add({ outOfTouch: false, position: fromPipe(inside, 0, -0.42, speed * (at / 1000 - 6)), reset: false, rotation: { w: 1, x: 0, y: 0, z: 0 }, spin: { x: 0, y: 0, z: 0 }, steerDegrees: 0, t: at * 1000, velocity }, arrives * 1000, pageMs(arrives));
                sent += 1;
              }
              const shown = rival.pose(ms * 1000, 1 / 60, pose);
              const isHeld = shown !== null && line.opensScreen({ position: shown.position, velocity: rival.present(rival.newestUs)!.velocity }, pageMs(ms) - rival.heardAt);
              frame(isHeld);
              if (isHeld !== was) flips += 1;
              was = isHeld;
              most = Math.max(most, turnedBy());
              const z = shown ? toPipe(inside, shown.position).z : -Infinity;
              // The frame before it is under it and the one after: shown by late states it goes in steps.
              if (last < 0 && z >= 0) least = Math.min(least, turned, turnedBy());
              [last, turned] = [z, turnedBy()];
            }
            expect(last, name).toBeGreaterThan(8);
            expect(least, name).toBeGreaterThan(PIPE_SCREEN.turn - 3);
            expect(least, name).toBeLessThanOrEqual(most);
            expect(most, name).toBeCloseTo(PIPE_SCREEN.turn, 1);
            // Opened once, and let go once it is past.
            expect(flips, name).toBe(2);
            expect(turnedBy(), name).toBeCloseTo(0, 3);
          }
        }
      }
      // One whose connection goes as it is under it, drawn there still: it stays up for as long as it may yet be heard, and no longer.
      const stopped = { position: fromPipe(inside, 0, -0.42, 1), velocity: { x: 0, y: 0, z: 0 } };
      for (let k = 0; k < 120; k++) frame(line.opensScreen(stopped, 60));
      expect(turnedBy()).toBeCloseTo(PIPE_SCREEN.turn, 1);
      let silentMs = 0;
      for (; silentMs <= SCREEN_LAPSES_MS; silentMs += 1000 / 60) frame(line.opensScreen(stopped, silentMs));
      expect(turnedBy()).toBeCloseTo(PIPE_SCREEN.turn, 1);
      for (let k = 0; k < 100; k++) frame(line.opensScreen(stopped, (silentMs += 1000 / 60)));
      expect(turnedBy()).toBeCloseTo(0, 3);
    });
  });

  test(`stands behind its screen on ${world.name}: whole, plain without its model, and clear of all else`, async () => {
    test.setTimeout(120_000);
    await withScene(world, true, ({ app, engine, pipe, scene }) => {
      const { inside } = roadOf(world).pipe;
      const at = (x: number, y: number, z: number) => fromPipe(inside, x, y, z) as Pc.Vec3;
      const kart = { filterCollisionGroup: PHYSICS_GROUP.kart, filterCollisionMask: PHYSICS_MASK.kart };
      const wheels = { filterCollisionGroup: PHYSICS_GROUP.wheelProbe, filterCollisionMask: PHYSICS_MASK.wheelSupport };
      const ray = (from: Pc.Vec3, to: Pc.Vec3, by: object) => app.systems.rigidbody!.raycastFirst(from, to, by);
      const own = /course-pipe-(bed|wall|stop)/;
      // Drawn, plain; and laid at this road's own mouth.
      expect(app.root.findByName("course-pipe-sections")).not.toBeNull();
      expect(scene.mouth!.frame).toBe(pipe!.frame);
      // Its gate opened again, or told so by another page, it is not built twice.
      const count = () => app.root.find(() => true).length;
      const before = count();
      scene.start();
      scene.grow(20);
      expect(count()).toBe(before);

      // Its screen is shut: its bars solid, and turned aside by nothing.
      const at0 = (x: number, y: number) => ray(at(x, y, -2), at(x, y, 3), kart)?.entity.name ?? "";
      const hinge = app.root.findByName("course-back-road-pipe-screen-hinge") as Pc.Entity;
      const hung = `course-${world.way}-road-pipe-screen`;
      expect(at0(0, -0.35)).toContain("-pipe-bar-");
      let now = 5;
      const frames = (seconds: number) => {
        for (let k = 0; k < Math.round(seconds * 60); k++) scene.frame(at(0, 0, -4), inside.forward, at(0, 0.3, -6), (now += 1 / 60));
      };
      const openUp = (x = 0) => ray(at(x, 3, -0.7), at(x, -0.3, -0.7), kart);
      frames(1);
      expect(at0(0, -0.35)).toContain("-pipe-bar-");
      expect(hinge.getLocalRotation().w).toBeCloseTo(1, 6);
      // For a rival it swings open, and shut again behind it, and its bars stop this page's kart all the while.
      const turnedBy = () => (2 * Math.acos(Math.min(1, Math.abs(hinge.getLocalRotation().w))) * 180) / Math.PI;
      scene.holdScreen(false);
      frames(0.2);
      expect(turnedBy()).toBeCloseTo(0, 3);
      scene.holdScreen(true);
      frames(PIPE_SCREEN.seconds + 0.3);
      expect(turnedBy()).toBeCloseTo(PIPE_SCREEN.turn, 1);
      expect(at0(0, -0.35)).toContain("-pipe-bar-");
      expect(openUp()?.entity.name ?? "").not.toBe(hung);
      scene.holdScreen(false);
      frames(PIPE_SCREEN.seconds / 2);
      expect(turnedBy()).toBeGreaterThan(20);
      expect(turnedBy()).toBeLessThan(70);
      frames(PIPE_SCREEN.seconds / 2 + 0.2);
      expect(turnedBy()).toBeCloseTo(0, 3);
      expect(at0(0, -0.35)).toContain("-pipe-bar-");
      // Told to open, its bars stop nothing from the first, and it swings out from the bore, about its top.
      scene.openScreen();
      expect(at0(0, -0.35)).not.toContain("-pipe-bar-");
      const foot = toPipe(inside, hinge.getWorldTransform().transformPoint(at(0, -0.55, -0.05)));
      frames(PIPE_SCREEN.seconds / 2);
      const half = toPipe(inside, hinge.getWorldTransform().transformPoint(at(0, -0.55, -0.05)));
      expect(half.z).toBeLessThan(foot.z - 0.5);
      expect(half.y).toBeGreaterThan(foot.y + 0.2);
      expect(openUp()?.entity.name ?? "").not.toBe(hung);
      frames(PIPE_SCREEN.seconds / 2 + 0.1);
      const level = toPipe(inside, hinge.getWorldTransform().transformPoint(at(0, -0.55, -0.05)));
      expect(level.z).toBeLessThan(-1);
      expect(Math.abs(level.y - toPipe(inside, openUp()!.point).y)).toBeLessThan(0.15);
      // Open, it is solid where it hangs, over a kart's way in, and opens no more.
      expect(openUp()!.entity.name).toBe(hung);
      for (const x of [-0.5, 0, 0.5]) {
        expect(openUp(x)?.entity.name, `${x}`).toBe(hung);
        expect(toPipe(inside, openUp(x)!.point).y, `${x}`).toBeGreaterThan(0.5);
        // And from under it, by how high a kart may stand.
        expect(ray(at(x, -0.45, -0.7), at(x, 0.4, -0.7), kart), `under ${x}`).toBeNull();
      }
      scene.openScreen();
      scene.holdScreen(false);
      frames(0.1);
      expect(openUp()!.entity.name).toBe(hung);
      // With no kart at it, what stands is the pipe as seen outside.
      expect(ray(at(0, -0.3, 30), at(0, -0.7, 30), wheels)?.entity.name ?? "").not.toMatch(own);

      // Past the bank, a kart that falls through the bore's line is not in it: nothing stands for it, nor for its view.
      const falls = () => {
        for (const z of [16, 20, 30, 45, 58]) {
          pipe!.setKart(at(0, 3, z));
          for (let y = 3; y > -3; y -= 0.1) {
            expect(pipe!.holdKart(at(0, y, z)), `falling at ${z}`).toBe(false);
            expect(pipe!.rail!.taking).toBe(false);
          }
          pipe!.setKart(at(0, 3, z));
          pipe!.holdKart(at(0, -0.4, z));
          expect(ray(at(0, -0.3, z), at(0, -0.7, z), wheels)?.entity.name ?? "").not.toMatch(own);
        }
      };
      falls();
      // Another kart's daylight there: all of it at a mouth's face, less and less to the middle, and as much from either.
      const shares = [-2, 0, 1, 4, 10, 20, pipe!.end / 2].map((z) => pipe!.getShareAt(at(0, -0.4, z)));
      expect(shares.slice(0, 2)).toEqual([1, 1]);
      shares.slice(2).forEach((share, k) => expect(share).toBeLessThan(shares[k + 1]!));
      expect(shares.at(-1)!).toBeGreaterThan(0);
      expect(shares.at(-1)!).toBeLessThan(0.1);
      expect(pipe!.getShareAt(at(0.2, -0.3, pipe!.end - 10))).toBeCloseTo(shares[4]!, 6);
      pipe!.setKart(at(0, -0.4, 30));
      expect(pipe!.rail!.taking).toBe(true);
      const checkWhole = () => {
        const { end } = pipe!;
        // The bore's middle and out as far as a kart's middle may go, clear from before the mouth to the stop.
        for (const [x, y] of [[0, 0], [0, -0.42], [0.25, -0.42], [-0.25, -0.42], [0.25, -0.25], [-0.25, -0.25], [0, 0.5], [0.3, 0.4], [-0.3, 0.4]] as const) {
          const found = ray(at(x, y, -0.3), at(x, y, end), kart);
          expect(found?.entity.name, `${x}, ${y}`).toMatch(/^course-pipe-stop$/);
          expect(toPipe(inside, found!.point).z).toBeCloseTo(end - PIPE_INSIDE.stop, 1);
        }
        for (let z = 0.6; z < end - PIPE_INSIDE.stop; z += 0.9) {
          // Its bed level and drivable, its wall solid all round.
          for (const x of [-0.3, 0, 0.3]) {
            const bed = ray(at(x, -0.3, z), at(x, -0.7, z), wheels);
            expect(bed?.entity.name, `bed at ${z}`).toMatch(/^course-pipe-bed$/);
            expect(Math.abs(toPipe(inside, bed!.point).y + PIPE_INSIDE.bed)).toBeLessThan(0.002);
          }
          for (let k = 0; k < 16; k++) {
            const angle = (2 * Math.PI * (k + 0.5)) / 16;
            const wall = ray(at(0, 0, z), at(Math.sin(angle), -Math.cos(angle), z), kart);
            expect(wall?.entity.name, `round at ${z}`).toMatch(own);
            const { x, y } = toPipe(inside, wall!.point);
            // Its sides' feet stand a little out of the round while they close in from the mouth.
            expect(Math.hypot(x, y)).toBeLessThan(PIPE_INSIDE.radius + (z < 1.2 ? 0.05 : 0.03));
          }
        }
      };
      checkWhole();
      // A kart a hand off its line meets nothing at the mouth.
      for (const x of [-0.43, 0.43]) expect(ray(at(x, -0.42, -0.3), at(x, -0.42, 1), kart), `mouth at ${x}`).toBeNull();
      // The way in: no step a wheel meets over 1.5 cm, from before its ramp onto the bed.
      let last: number | null = null;
      for (let z = -9.5; z < 1.5; z += 0.02) {
        const ground = ray(at(0, 0.2, z), at(0, -1.2, z), wheels);
        expect(ground, `ground at ${z}`).not.toBeNull();
        const { y } = toPipe(inside, ground!.point);
        if (last !== null) expect(Math.abs(y - last), `step at ${z}`).toBeLessThan(0.015);
        last = y;
      }

      // Three more sections put on ahead of a kart, and taken off.
      pipe!.setSections(PIPE_INSIDE.sections + 3);
      expect(pipe!.end).toBeCloseTo(pipeEnd() + 7.2, 6);
      expect(pipe!.rail!.length).toBe(pipe!.end);
      checkWhole();
      pipe!.setSections(PIPE_INSIDE.sections);
      checkWhole();

      // Gone with the kart, and there again when it comes back.
      const around = () => app.root.find((node) => (node as Pc.Entity).enabled && crossesPipe(node.name.replace(/^course-/, "")) && Boolean((node as Pc.Entity).rigidbody)).length;
      expect(around()).toBe(0);
      pipe!.holdKart(at(0, -0.4, -20));
      expect(around()).toBeGreaterThan(10);
      expect(ray(at(0, 0, 30), at(0, -1, 30), kart)?.entity.name ?? "").not.toMatch(own);
      expect(pipe!.holdKart(at(0, -0.4, -1))).toBe(false);
      expect(pipe!.holdKart(at(0, -0.4, 1))).toBe(true);
      checkWhole();
      // Set down elsewhere from inside, it is out at once.
      expect(pipe!.setKart(at(200, 3, -40))).toBe(false);
      expect(pipe!.rail!.taking).toBe(false);
      falls();

      // Its light follows the kart too, not where the view stands. Each frame here is a second long, so the eye is as open as it is called.
      const view = app.root.find((node) => Boolean((node as Pc.Entity).camera))[0] as Pc.Entity;
      const { farClip } = view.camera!;
      const still = new engine.Vec3();
      const gain = (eye: Pc.Vec3, toward: Pc.Vec3, kartAt: Pc.Vec3) => {
        view.setPosition(eye.x, eye.y, eye.z);
        view.lookAt(toward.x, toward.y, toward.z);
        return pipe!.update(1, kartAt, still);
      };
      // Daylight's for a view on the bore's line past the bank, with a kart that fell there.
      expect(gain(at(0, 0.26, 28), at(0, 0, 60), at(0, -0.4, 30))).toBe(1);
      expect(view.camera!.farClip).toBe(farClip);
      // And for the view of a kart that backs up to the mouth and stops before it: the view is in first.
      pipe!.setKart(at(0, -0.4, -20));
      expect(gain(at(0, 0.26, -17), at(0, 0, -30), at(0, -0.4, -20))).toBe(1);
      pipe!.holdKart(at(0, -0.4, -0.4));
      expect(gain(at(0, 0.26, 1.5), at(0, 0, -5), at(0, -0.4, -0.4))).toBe(1);
      // The pipe's own once the kart is in, and nothing past its end drawn.
      pipe!.holdKart(at(0, -0.4, 1));
      pipe!.holdKart(at(0, -0.4, 10));
      gain(at(0, 0.26, 7), at(0, 0, 60), at(0, -0.4, 10));
      expect(gain(at(0, 0.26, 7), at(0, 0, 60), at(0, -0.4, 10))).toBeGreaterThan(10);
      expect(view.camera!.farClip).toBeLessThan(farClip);
      // Set down outside, daylight's again on the very next frame.
      pipe!.setKart(at(200, 3, -40));
      view.setPosition(at(200, 4, -43).x, at(200, 4, -43).y, at(200, 4, -43).z);
      expect(pipe!.update(1 / 60, at(200, 3, -40), still)).toBe(1);
      expect(view.camera!.farClip).toBe(farClip);
    });
  });
}

test("draws a section plain in the model's own measure", async () => {
  await loadPlayCanvasForNode();
  const { plainPipeSection } = await import("../src/game/course/course-pipe-scene");
  const { size } = JSON.parse(readFileSync("src/game/course/model-meshes/pipe-section.json", "utf8")) as { size: number[] };
  expect(PIPE_INSIDE.section).toBeCloseTo(size[2]!, 6);
  const { indices, positions } = plainPipeSection();
  const along = (axis: number) => Array.from(positions).filter((_, k) => k % 3 === axis);
  const [ys, zs] = [along(1), along(2)];
  expect(Math.min(...ys)).toBeCloseTo(-PIPE_INSIDE.bed - 0.01, 3);
  expect(Math.max(...ys)).toBeCloseTo(PIPE_INSIDE.radius - 0.01, 2);
  expect([Math.min(...zs), Math.max(...zs)]).toEqual([-1.2, 1.2]);
  // Every triangle faces in, toward the axis.
  for (let k = 0; k < indices.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => [0, 1, 2].map((axis) => positions[indices[k + j]! * 3 + axis]!)) as [number[], number[], number[]];
    const [u, v] = [b.map((n, j) => n - a[j]!), c.map((n, j) => n - a[j]!)];
    const [nx, ny] = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!];
    expect(nx * a[0]! + ny * a[1]!, `triangle ${k / 3}`).toBeLessThan(0);
  }
});

test("lights the kart through the engine's own tone mapping, and says so if that has changed", async () => {
  const engine = await loadPlayCanvasForNode();
  const { kartToneMapping } = await import("../src/game/course/kart-pipe-light");
  const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 1, id: "tone", removeEventListener: () => undefined, style: {}, width: 1 } as unknown as HTMLCanvasElement;
  const app = new engine.AppBase(canvas);
  const options = new engine.AppOptions();
  options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
  app.init(options);
  const chunk = engine.ShaderChunks.get(app.graphicsDevice, engine.SHADERLANGUAGE_GLSL).get("tonemappingNeutralPS")!;
  app.destroy();
  const lit = kartToneMapping(chunk)!;
  expect(lit).toContain(chunk);
  // The engine's exposure is read once by the wrapper, and by the chunk only through it.
  expect(lit.indexOf("return getExposure()")).toBeLessThan(lit.indexOf("#define getExposure"));
  expect(kartToneMapping("vec3 toneMap(vec3 color) { return color; }")).toBeNull();
  expect(kartToneMapping(undefined)).toBeNull();
});

test("carries the chase view on a rail inside: straight, behind, with no step at the mouth", async () => {
  const engine = await loadPlayCanvasForNode();
  const { ChaseCamera } = await import("../src/game/camera/chase-camera");
  const camera = new engine.Entity();
  const canvas = { clientHeight: 720, clientWidth: 1280, height: 720, width: 1280 } as HTMLCanvasElement;
  // Walls all about it: on the rail none pulls it in.
  let asked = 0;
  const chase = new ChaseCamera(camera, canvas, (from) => {
    asked += 1;
    return from.z > 0.5 ? { normal: new engine.Vec3(0, 0, 1), point: from.clone() } : null;
  }, 13);
  const line = { forward: { x: 0, y: 0, z: 1 }, height: 0.26, length: 60, origin: { x: 0, y: 0, z: 0 }, reach: 0.6, right: { x: 1, y: 0, z: 0 }, taking: true, up: { x: 0, y: 1, z: 0 } };
  chase.setRail(line);
  const kart = { heading: 0, x: 0, z: -20 };
  const snapshot = (speed: number, lookBehind = false) => ({
    angularVelocity: new engine.Vec3(),
    impact: null,
    level: new engine.Vec3(0, 1, 0),
    linearVelocity: new engine.Vec3(0, 0, speed),
    lookBehind,
    position: new engine.Vec3(kart.x, -0.44, kart.z),
    // Its nose is its local −z: half a turn faces it along the line.
    rotation: new engine.Quat().setFromEulerAngles(0, 180 + kart.heading, 0),
    supportCount: 4,
    up: new engine.Vec3(0, 1, 0),
  });
  chase.snap(snapshot(0));
  const at = camera.getPosition().clone();
  const facing = camera.forward.clone();
  /** Drives it for some seconds, giving the most the view's place across and its direction (degrees) change a frame. */
  const drive = (seconds: number, speed: number, weave = 0, lookBehind = false) => {
    let [across, turned, wide] = [0, 0, 0];
    for (let k = 0; k < seconds * 60; k++) {
      kart.z += speed / 60;
      kart.x = weave * Math.sin(kart.z);
      chase.update(1 / 60, snapshot(speed, lookBehind));
      const now = camera.getPosition();
      across = Math.max(across, Math.hypot(now.x - at.x, now.y - at.y));
      turned = Math.max(turned, (Math.acos(Math.min(1, camera.forward.dot(facing))) * 180) / Math.PI);
      if (now.z > 0) wide = Math.max(wide, Math.hypot(now.x, now.y));
      at.copy(now);
      facing.copy(camera.forward);
    }
    return { across, turned, wide };
  };
  drive(1, 8);
  expect(chase.railWeight).toBe(0);
  const entering = drive(2.2, 8, 0.2);
  expect(chase.railWeight).toBe(1);
  expect(entering.across).toBeLessThan(0.03);
  expect(entering.turned).toBeLessThan(1);
  expect(entering.wide).toBeLessThan(0.5);
  asked = 0;
  const middle = drive(3, 8, 0.25);
  expect(middle.across).toBeLessThan(1e-5);
  expect(middle.turned).toBeLessThan(0.05);
  expect(asked).toBe(0);
  expect(camera.getPosition().y).toBeCloseTo(0.26, 5);
  expect(camera.getPosition().z).toBeLessThan(kart.z - 2);
  // Looking behind: on the same line, on the kart's other side.
  drive(0.5, 8, 0, true);
  expect(camera.getPosition().z).toBeGreaterThan(kart.z + 1);
  expect(Math.hypot(camera.getPosition().x, camera.getPosition().y - 0.26)).toBeLessThan(1e-5);
  drive(0.5, 0);
  // Turned round inside: it comes round to the kart's other side, and stays off the wall.
  kart.heading = 180;
  expect(drive(2, 0).wide).toBeLessThan(0.5);
  expect(camera.getPosition().z).toBeGreaterThan(kart.z + 1);
  // And out: let go with no step.
  const leaving = drive(8, -8);
  expect(chase.railWeight).toBe(0);
  expect(leaving.across).toBeLessThan(0.05);
  expect(leaving.turned).toBeLessThan(1.5);
  // Past close in front of the opening, one side to the other: the walls' hold lets go with no jump, whether or not it may take it.
  for (const [depth, speed] of [[-0.6, 3], [-0.6, 6], [-1, 3], [-0.3, 3]] as const) {
    Object.assign(kart, { heading: 90, x: -5, z: depth });
    chase.snap(snapshot(0));
    at.copy(camera.getPosition());
    let [before, most, change] = [0, 0, 0];
    for (let k = 0; k < (10 / speed) * 60; k++) {
      kart.x += speed / 60;
      line.taking = Math.abs(kart.x) < 2;
      chase.update(1 / 60, { ...snapshot(0), linearVelocity: new engine.Vec3(speed, 0, 0) });
      const step = camera.getPosition().distance(at);
      if (k > 0) change = Math.max(change, Math.abs(step - before));
      most = Math.max(most, step);
      before = step;
      at.copy(camera.getPosition());
    }
    expect(most, `past at ${depth}, ${speed} m/s`).toBeLessThan((speed / 60) * 2);
    expect(change, `past at ${depth}, ${speed} m/s`).toBeLessThan((speed / 60) * 0.7);
  }
  // By the line but not let on, as where a kart falls past the bank, the rail leaves the view alone.
  line.taking = false;
  Object.assign(kart, { heading: 0, x: 0, z: 30 });
  chase.snap(snapshot(0));
  drive(0.5, 8);
  expect(chase.railWeight).toBe(0);
});

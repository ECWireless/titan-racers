import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

// Before any course module: it lets Node read their pictures.
import { buildRoad, buildWhole, COURSES, type Kart, withRace, type World } from "./helpers/course-race";
import type { CourseDocument } from "../src/game/course/course-document";
import { createCourseCrossing, type CrossingCourse, type CrossingRace, getCourseAcross, loadCourseAcross } from "../src/game/course/course-crossing";
import { drawFirstSteps } from "../src/game/course/course-first-drawing";
import { fromPipe, PIPE_CHANGE, PIPE_INSIDE, type PipeFrame, pipeEnd } from "../src/game/course/course-pipe";
import type { Vector3 } from "../src/game/enclosure/island-three";
import { createFrameJobs, NEXT_FRAME, type Steps } from "../src/game/runtime/frame-jobs";
import type { NodeAmmo } from "./helpers/node-ammo";

// A solo race's kart driving through the pipe from one course into the other
// (course-crossing.ts): when each part of it happens, and that nothing of it
// is met, seen, or felt on the way.

/** How near the kart's pipe anything of a course built about it may come, in meters. */
const CLEAR = 5;

type Point = readonly [number, number, number];
const flat = ({ x, y, z }: Vector3): Point => [x, y, z];

/** The least distance from the straight between two points to a triangle: 0 where they cross. */
function awayFromTriangle(from: Point, to: Point, [a, b, c]: readonly [Point, Point, Point]) {
  const sub = (p: Point, q: Point): Point => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const dot = (p: Point, q: Point) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const cross = (p: Point, q: Point): Point => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const along = (p: Point, d: Point, t: number): Point => [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
  const clamp = (t: number) => Math.min(1, Math.max(0, t));
  const normal = cross(sub(b, a), sub(c, a));
  const size = Math.sqrt(dot(normal, normal));
  const isOver = (p: Point) => [[a, b], [b, c], [c, a]].every(([p0, p1]) => dot(cross(sub(p1!, p0!), sub(p, p0!)), normal) >= 0);
  const run = sub(to, from);
  let least = Infinity;
  if (size > 1e-12) {
    const [h0, h1] = [dot(sub(from, a), normal) / size, dot(sub(to, a), normal) / size];
    if (h0 * h1 <= 0 && h0 !== h1 && isOver(along(from, run, h0 / (h0 - h1)))) return 0;
    if (isOver(from)) least = Math.abs(h0);
    if (isOver(to)) least = Math.min(least, Math.abs(h1));
  }
  // Between the straight and each side.
  for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
    const side = sub(q, p);
    const gap = sub(from, p);
    const [rr, ss, rs, rg, sg] = [dot(run, run), dot(side, side), dot(run, side), dot(run, gap), dot(side, gap)];
    const both = rr * ss - rs * rs;
    let t = both > 1e-12 ? clamp((rs * sg - rg * ss) / both) : 0;
    const u = ss > 1e-12 ? clamp((rs * t + sg) / ss) : 0;
    t = clamp((rs * u - rg) / rr);
    const between = sub(along(from, run, t), along(p, side, u));
    least = Math.min(least, Math.sqrt(dot(between, between)));
  }
  return least;
}

/** A distance the straight between two points is at least from all within `half` of a point. */
function atLeastAway(from: Point, to: Point, middle: Point, half: number) {
  const run = to.map((v, k) => v - from[k]!) as [number, number, number];
  const long = run.reduce((sum, v) => sum + v * v, 0);
  const t = Math.min(1, Math.max(0, run.reduce((sum, v, k) => sum + v * (middle[k]! - from[k]!), 0) / long));
  return Math.hypot(...run.map((v, k) => from[k]! + v * t - middle[k]!)) - half;
}

/**
 * All of a course that comes nearer a straight than CLEAR and the bore's own
 * width: its solids, moving or still, and what
 * the race's camera is drawn, by its triangles, each copy of it.
 */
async function findNear(app: pc.Application, camera: pc.Entity, from: Point, to: Point) {
  const { loadPlayCanvasForNode } = await import("./helpers/node-playcanvas");
  const engine = await loadPlayCanvasForNode();
  const ammo = (globalThis as unknown as { Ammo: NodeAmmo }).Ammo;
  const reach = CLEAR + PIPE_INSIDE.radius;
  const near = new Map<string, number>();
  const found = (name: string, away: number) => {
    if (away < reach) near.set(name, Math.min(away, near.get(name) ?? Infinity));
  };
  let solids = 0;
  let drawn = 0;
  // Solids meet one as long as the straight and as wide as the reach.
  const run = new engine.Vec3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const shape = new ammo.btCapsuleShapeZ(reach, run.length());
  const middle = new ammo.btVector3((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2);
  const facing = new engine.Quat().setFromDirections(engine.Vec3.BACK, run.clone().normalize());
  const place = new ammo.btTransform();
  place.setIdentity();
  place.setOrigin(middle);
  place.setRotation(new ammo.btQuaternion(facing.x, facing.y, facing.z, facing.w));
  const probe = new ammo.btGhostObject();
  probe.setCollisionShape(shape);
  probe.setWorldTransform(place);
  const heard = new ammo.ConcreteContactResultCallback();
  const world = app.systems.rigidbody!.dynamicsWorld as unknown as NodeAmmo;
  app.root.forEach((node) => {
    const entity = node as pc.Entity;
    const body = entity.rigidbody && (entity.rigidbody as unknown as { body: NodeAmmo | null }).body;
    if (!body) return;
    solids += 1;
    heard.addSingleResult = () => {
      near.set(`solid ${entity.name}`, 0);
      return 0;
    };
    world.contactPairTest(probe, body, heard);
  });
  for (const id of camera.camera!.layers) {
    const layer = app.scene.layers.getLayerById(id)!;
    for (const instance of layer.meshInstances) {
      const { mesh, node } = instance;
      const name = `${layer.name} ${node.name}`;
      const positions: number[] = [];
      mesh.getPositions(positions);
      const indices: number[] = [];
      if (mesh.primitive[0]!.indexed) mesh.getIndices(indices);
      else for (let k = 0; k < positions.length / 3; k++) indices.push(k);
      const { instancingData } = instance as unknown as { instancingData: { count: number; vertexBuffer: pc.VertexBuffer | null } | null };
      const places = [node.getWorldTransform()];
      if (instancingData?.vertexBuffer) {
        const { vertexBuffer } = instancingData;
        const floats = new Float32Array(vertexBuffer.lock());
        const each = floats.length / vertexBuffer.numVertices;
        // Copies placed by a whole matrix each; any other way is its shader's own.
        if (each !== 16) {
          near.set(`unread copies of ${name} (${each})`, Number.NaN);
          continue;
        }
        const own = places.pop()!;
        for (let k = 0; k < instancingData.count; k++) {
          const at = new engine.Mat4();
          at.data.set(floats.subarray(16 * k, 16 * k + 16));
          places.push(new engine.Mat4().mul2(own, at));
        }
      } else if (instancingData) near.set(`unread copies of ${name}`, Number.NaN);
      const box = mesh.aabb;
      for (const place of places) {
        drawn += 1;
        const middle = flat(place.transformPoint(box.center));
        const scale = place.getScale();
        const half = box.halfExtents.length() * Math.max(scale.x, scale.y, scale.z);
        if (atLeastAway(from, to, middle, half) > reach) continue;
        const points: Point[] = [];
        for (let k = 0; k < positions.length; k += 3) points.push(flat(place.transformPoint(new engine.Vec3(positions[k]!, positions[k + 1]!, positions[k + 2]!))));
        for (let k = 0; k < indices.length; k += 3) found(name, awayFromTriangle(from, to, [points[indices[k]!]!, points[indices[k + 1]!]!, points[indices[k + 2]!]!]));
      }
    }
  }
  return { drawn, near, solids };
}

/** The frame of a course's pipe in its own coordinates. */
async function getFrame(document: CourseDocument): Promise<PipeFrame> {
  const { getBackRoad } = await import("../src/game/course/course-back-road");
  const { getRiverRoad } = await import("../src/game/course/course-river-road");
  return (getBackRoad(document) ?? getRiverRoad(document)!).pipe.inside;
}

for (const [from, to] of [COURSES, [...COURSES].reverse()] as Array<[CourseDocument, CourseDocument]>) {
  test(`${to.name}, built about a kart in ${from.name}'s pipe, comes nowhere near it`, async () => {
    test.setTimeout(600_000);
    await withRace(async ({ app, dropPipe, kart, makeWorld }) => {
      const world: World = makeWorld(to);
      buildWhole(world, kart as Kart);
      await buildRoad(world);
      // As long as it ever is made, and its own drawing out of the way.
      const old = await getFrame(from);
      const own = await getFrame(to);
      dropPipe();
      const { near, ...count } = await findNear(app, kart.camera, flat(fromPipe(old, 0, 0, 0)), flat(fromPipe(old, 0, 0, pipeEnd(PIPE_CHANGE.most))));
      expect(count.solids).toBeGreaterThan(3000);
      expect(count.drawn).toBeGreaterThan(50);
      // Its own mouth's, which are there, are found by the same look.
      const mouth = await findNear(app, kart.camera, flat(fromPipe(own, 0, 0, -6)), flat(fromPipe(own, 0, 0, 0.1)));
      expect([...mouth.near.keys()].some((name) => name.startsWith("solid "))).toBe(true);
      expect([...near]).toEqual([]);
      world.destroy();
    }, { pictures: true, view: true });
  });
}

/** A race with a pipe, as far as its crossings go: a frame's end, fetches answered by hand, and what was done to it. */
function createRace({ arriveAt = 34, build, isSettled = () => true, prepare }: { arriveAt?: number; build?: CrossingRace["build"]; isSettled?: () => boolean; prepare?: CrossingRace["prepare"] } = {}) {
  const listeners = new Set<() => void>();
  const done: string[] = [];
  const asked: { answer: (course: CrossingCourse) => void; refuse: () => void }[] = [];
  const course = (name: string) => ({ document: { name }, parts: {}, revision: null }) as unknown as CrossingCourse;
  const [village, park] = [course("village"), course("park")];
  const jobs = createFrameJobs({ off: (_: string, one: () => void) => listeners.delete(one), on: (_: string, one: () => void) => listeners.add(one) } as never);
  const crossing = createCourseCrossing({
    first: village,
    jobs,
    letGo: () => done.push("let go"),
    load: () => new Promise((answer, refuse) => asked.push({ answer, refuse: () => refuse(new Error("offline")) })),
    race: {
      arrive: () => {
        done.push("arrive");
        return arriveAt;
      },
      build: build ?? function* (to): Steps {
        done.push(`build ${to.document.name}`);
        yield NEXT_FRAME;
        done.push("built");
      },
      fail: (error) => done.push(`fail ${(error as Error).message}`),
      isSettled,
      // Nothing to do, but where a test has it.
      prepare: prepare ?? function* () {},
      uncover: () => done.push("uncover"),
    },
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  return {
    asked,
    crossing,
    done,
    draw: async (frames = 1) => {
      for (let k = 0; k < frames; k++) {
        [...listeners].forEach((listener) => listener());
        await settle();
      }
    },
    jobs,
    park,
    settle,
    village,
  };
}

test("the other course is fetched out on the back road alone, once, and again until it comes", async () => {
  const { asked, crossing, park, settle } = createRace();
  for (let k = 0; k < 100; k++) crossing.frame(1, false, 8);
  expect(asked).toHaveLength(0);
  crossing.frame(1 / 60, true, 8);
  crossing.frame(10, true, 8);
  // One at a time, however long it takes.
  expect(asked).toHaveLength(1);
  expect(crossing.ready).toBe(false);
  // The waits between tries: each longer, and the last again and again.
  for (const wait of [2, 4, 8, 15, 15, 15]) {
    asked.at(-1)!.refuse();
    await settle();
    const before = asked.length;
    crossing.frame(wait - 0.1, true, 8);
    // Off the road the wait stands still.
    crossing.frame(100, false, 8);
    expect(asked).toHaveLength(before);
    crossing.frame(0.2, true, 8);
    expect(asked).toHaveLength(before + 1);
    expect(crossing.ready).toBe(false);
  }
  asked.at(-1)!.answer(park);
  await settle();
  crossing.frame(0, true, 8);
  expect(crossing.ready).toBe(true);
  crossing.frame(100, true, 8);
  expect(asked).toHaveLength(7);
});

test("the course is changed past the pipe's middle, there and back, and never to and fro at it", async () => {
  const { asked, crossing, done, draw, park, settle, village } = createRace();
  const { middle, past } = PIPE_CHANGE;
  crossing.step(null);
  crossing.step(middle + 5);
  // Not without the other, whatever the screen should have stopped.
  expect(crossing.changing).toBe(false);
  crossing.frame(1, true, 8);
  asked[0]!.answer(park);
  await settle();
  crossing.frame(0, true, 8);
  crossing.step(null);
  crossing.step(middle - 0.1);
  expect([crossing.changing, crossing.between]).toEqual([false, false]);
  crossing.step(middle);
  expect([crossing.changing, crossing.between]).toEqual([true, true]);
  // Told again and again on the way, or turned back, it is made once.
  crossing.step(middle + 1);
  crossing.step(middle - 8);
  await draw();
  expect(done).toEqual(["build park"]);
  expect(crossing.here).toBe(village);
  await draw();
  // Between nothing any more, and its mouth not to be seen before a frame has been drawn there.
  expect(done).toEqual(["build park", "built", "arrive"]);
  expect([crossing.changing, crossing.between]).toEqual([true, false]);
  await draw();
  expect(done.splice(0)).toEqual(["build park", "built", "arrive", "uncover"]);
  expect(crossing.changing).toBe(false);
  expect(crossing.here).toBe(park);
  expect(crossing.ready).toBe(true);
  // It came in at 34 m of the other's: that is no way back yet, and `past` farther in is.
  crossing.step(34);
  crossing.step(30);
  crossing.step(34 + past - 0.1);
  expect(crossing.changing).toBe(false);
  crossing.step(34 + past);
  expect(crossing.changing).toBe(true);
  await draw(3);
  expect(done.splice(0)).toEqual(["build village", "built", "arrive", "uncover"]);
  expect(crossing.here).toBe(village);
  // Out by the mouth, the middle is the middle again.
  crossing.step(12);
  crossing.step(null);
  crossing.step(middle);
  await draw(3);
  expect(done).toEqual(["build park", "built", "arrive", "uncover"]);
  // Both are kept: nothing more is fetched.
  crossing.frame(100, true, 8);
  expect(asked).toHaveLength(1);
});

test("the pipe opens once the other course is prepared, on the road alone, and all that was asked of the card is done", async () => {
  let settled = false;
  const steps: string[] = [];
  const { asked, crossing, done, draw, park, settle } = createRace({
    isSettled: () => settled,
    *prepare({ document: { name } }) {
      for (let k = 1; k <= 3; k++) {
        yield "piece";
        steps.push(`${name} ${k}`);
      }
    },
  });
  crossing.frame(1, true, 8);
  asked[0]!.answer(park);
  await settle();
  // One at least each frame that has any time left, however little; none off the road, or with none.
  crossing.frame(1, false, 8);
  crossing.frame(1, true, 0);
  crossing.frame(1, true, -2);
  expect(steps).toEqual([]);
  crossing.frame(1, true, 1e-6);
  crossing.frame(1, true, 1e-6);
  expect(steps).toEqual(["park 1"]);
  crossing.step(PIPE_CHANGE.middle);
  expect([crossing.ready, crossing.changing]).toEqual([false, false]);
  crossing.frame(1, true, 1000);
  expect(steps).toEqual(["park 1", "park 2", "park 3"]);
  crossing.frame(1, true, 1000);
  expect(crossing.ready).toBe(false);
  settled = true;
  crossing.frame(1, true, 1000);
  expect(crossing.ready).toBe(true);
  crossing.step(PIPE_CHANGE.middle);
  await draw(3);
  expect(done.splice(0)).toEqual(["build park", "built", "arrive", "uncover"]);
  // The way back is prepared anew, and the pipe stays open meanwhile, whatever is still to link.
  settled = false;
  steps.length = 0;
  crossing.frame(1, true, 1e-6);
  crossing.frame(1, true, 1e-6);
  expect([steps, crossing.ready]).toEqual([["village 1"], true]);
  // A kart back sooner than that is done has the rest of it done first.
  crossing.step(null);
  crossing.step(PIPE_CHANGE.middle);
  await draw(5);
  expect(steps).toEqual(["village 1", "village 2", "village 3"]);
  expect(done).toEqual(["build village", "built", "arrive", "uncover"]);
});

test("a course that cannot be prepared is tried again on the road, later each time, and let go with the race", async () => {
  const quiet = console.error;
  console.error = () => undefined;
  try {
    let tries = 0;
    let ended = 0;
    const { asked, crossing, park, settle } = createRace({
      *prepare() {
        tries += 1;
        try {
          yield "piece";
          if (tries < 3) throw new Error("broken");
          yield "piece";
        } finally {
          ended += 1;
        }
      },
    });
    crossing.frame(1, true, 8);
    asked[0]!.answer(park);
    await settle();
    crossing.frame(0, true, 1000);
    expect([tries, crossing.ready]).toEqual([1, false]);
    crossing.frame(1.9, true, 1000);
    expect(tries).toBe(1);
    crossing.frame(0.2, true, 1000);
    crossing.frame(3.9, true, 1000);
    expect(tries).toBe(2);
    crossing.frame(0.2, true, 1e-6);
    expect([tries, ended, crossing.ready]).toEqual([3, 2, false]);
    crossing.destroy();
    expect(ended).toBe(3);
    crossing.frame(1, true, 1000);
    expect(crossing.ready).toBe(false);
  } finally {
    console.error = quiet;
  }
});

test("a course that comes after the race has gone, or fails to, is let go", async () => {
  for (const how of ["answer", "refuse"] as const) {
    const { asked, crossing, done, draw, jobs, park, settle } = createRace();
    crossing.frame(1, true, 8);
    // As a Restart or an Exit takes the race down.
    crossing.destroy();
    jobs.destroy();
    asked[0]!.answer(park);
    if (how === "refuse") asked[0]!.refuse();
    await settle();
    expect(crossing.ready).toBe(false);
    crossing.frame(100, true, 8);
    crossing.step(PIPE_CHANGE.middle + 1);
    await draw();
    expect(asked).toHaveLength(1);
    // The pictures it waited for are not left for the next race to wait on.
    expect(done).toEqual(["let go"]);
  }
});

test("a load that never answers fails as any other does, and one that comes after all is taken", async () => {
  const { asked, crossing, done, park, settle, village } = createRace();
  crossing.frame(1, true, 8);
  for (let k = 0; k < 44; k++) crossing.frame(1, true, 8);
  expect([asked.length, done.length]).toEqual([1, 0]);
  // Off the road too, the time goes on.
  crossing.frame(2, false, 8);
  expect(done).toEqual(["let go"]);
  // Its own failure, told of as it is let go, is not counted again.
  asked[0]!.refuse();
  await settle();
  crossing.frame(1.9, true, 8);
  expect(asked).toHaveLength(1);
  crossing.frame(0.2, true, 8);
  expect(asked).toHaveLength(2);
  // It hangs as well, and comes while the third is waited for.
  for (let k = 0; k < 46; k++) crossing.frame(1, true, 8);
  crossing.frame(5, true, 8);
  expect(asked).toHaveLength(3);
  asked[1]!.answer(park);
  await settle();
  crossing.frame(0, true, 8);
  expect(crossing.ready).toBe(true);
  // The third, later still, changes nothing.
  asked[2]!.answer(village);
  await settle();
  crossing.frame(0, true, 8);
  crossing.frame(1000, true, 8);
  expect(asked).toHaveLength(3);
  expect(done).toEqual(["let go", "let go"]);
});

test("pictures let go of are failed, and asked for afresh", async () => {
  const { decodeImage, letGoOfImages } = await import("../src/game/render/decode-image");
  const images: { answer: () => void; src: string }[] = [];
  const before = (globalThis as { Image?: unknown }).Image;
  (globalThis as { Image?: unknown }).Image = class {
    answer = () => undefined as void;
    src = "";
    constructor() {
      images.push(this);
    }
    decode = () => new Promise<void>((resolve) => (this.answer = resolve));
  };
  try {
    const hung = decodeImage("a.jpg");
    letGoOfImages();
    await expect(hung).rejects.toThrow("a.jpg");
    expect(images[0]!.src).toBe("");
    const again = decodeImage("a.jpg");
    images[1]!.answer();
    expect(await again).toBe(images[1]);
    // One that has come is left as it is.
    letGoOfImages();
    expect(images[1]!.src).toBe("a.jpg");
  } finally {
    (globalThis as { Image?: unknown }).Image = before;
  }
});

test("a kart set down begins no change, on whichever side of the middle", async () => {
  // As a kart 35 m in is taken over in a pipe of 30 sections: 37.9 m in, the last marker it passed 45.9 m in.
  const { asked, crossing, done, draw, park, settle } = createRace({ arriveAt: 37.9 });
  const { middle, past } = PIPE_CHANGE;
  crossing.frame(1, true, 8);
  asked[0]!.answer(park);
  await settle();
  crossing.frame(0, true, 8);
  crossing.step(middle);
  // Set down while it changes: nothing of it is begun again.
  crossing.setDown(27);
  await draw(3);
  expect(done.splice(0)).toEqual(["build park", "built", "arrive", "uncover"]);
  // A reset before the first step there, and then at the marker as it stands: on the side it was on, and no change begun.
  const place = crossing.keepSide(37.9, 45.9);
  expect(place).toBeLessThan(37.9 + past);
  crossing.setDown(place);
  for (let k = 0; k < 10; k++) crossing.step(place);
  expect(crossing.changing).toBe(false);
  // Nor does backing up a kart's length from there: the middle is `past` farther in.
  crossing.step(place + 1);
  expect(crossing.changing).toBe(false);
  // Even right past the middle: only driving on from there would.
  crossing.setDown(50);
  crossing.step(50);
  crossing.step(50 + past - 0.1);
  expect(crossing.changing).toBe(false);
  expect(crossing.keepSide(50 + past + 1, 51)).toBeGreaterThan(50 + past);
  crossing.step(50 + past);
  expect(crossing.changing).toBe(true);
  await draw(3);
  // Out of the pipe, the middle is the middle.
  crossing.setDown(null);
  expect(crossing.keepSide(middle - 1, 39)).toBeLessThan(middle);
  crossing.step(middle);
  expect(crossing.changing).toBe(true);
});

test("a build that fails is tried once more, then the race is told; a race gone meanwhile is not", async () => {
  const quiet = console.error;
  console.error = () => undefined;
  try {
    for (const { fails, gone, says } of [
      { fails: 1, gone: false, says: ["build", "build", "arrive", "uncover"] },
      { fails: 2, gone: false, says: ["build", "build", "fail broken"] },
      { fails: 2, gone: true, says: ["build"] },
    ]) {
      const built: string[] = [];
      const race = createRace({
        *build() {
          built.push("build");
          yield "part";
          if (built.length <= fails) throw new Error("broken");
        },
      });
      race.crossing.frame(1, true, 8);
      race.asked[0]!.answer(race.park);
      await race.settle();
      race.crossing.frame(0, true, 8);
      race.crossing.step(PIPE_CHANGE.middle);
      if (gone) {
        // The step that fails is the race's last.
        const drawn = race.draw();
        race.crossing.destroy();
        race.jobs.destroy();
        await drawn;
      }
      await race.draw(6);
      expect([...built, ...race.done]).toEqual(says);
      // Failed for good it stays between the two: nothing begins again.
      race.crossing.step(PIPE_CHANGE.middle + 1);
      expect(built.length).toBe(says.filter((said) => said === "build").length);
    }
  } finally {
    console.error = quiet;
  }
});

test("is only where both courses have a back road, and a server that is down is no answer", async () => {
  const before = process.env.NEXT_PUBLIC_RIVER_ROAD;
  const fetched: string[] = [];
  const { fetch: fetchBefore } = globalThis;
  const [village, park] = COURSES as [CourseDocument, CourseDocument];
  try {
    process.env.NEXT_PUBLIC_RIVER_ROAD = "";
    expect([getCourseAcross(village), getCourseAcross(park)]).toEqual([null, null]);
    process.env.NEXT_PUBLIC_RIVER_ROAD = "1";
    expect([getCourseAcross(village), getCourseAcross(park)]).toEqual([park.courseId, village.courseId]);
    expect(getCourseAcross({ ...village, courseId: "somewhere" } as never)).toBeNull();
    // A server that is down is a failure to be tried again, never a seed in place of what is published.
    globalThis.fetch = (async (url: string) => {
      fetched.push(url);
      return { ok: false, status: 500 };
    }) as never;
    await expect(loadCourseAcross(park.courseId as never, village)).rejects.toThrow("unavailable");
    expect(fetched).toEqual([`/api/courses/${park.courseId}/published`]);
  } finally {
    globalThis.fetch = fetchBefore;
    if (before === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
    else process.env.NEXT_PUBLIC_RIVER_ROAD = before;
  }
});

test("the course across comes at the race's own time of day: as published, as bundled if it never was, and whole or not at all", async () => {
  await withRace(async () => {
    // From the copies of the modules this race is built with.
    const { loadCourseAcross: load } = await import("../src/game/course/course-crossing");
    const global = globalThis as { Image?: unknown };
    const { fetch: fetchBefore } = globalThis;
    const imageBefore = global.Image;
    const quiet = console.error;
    const [village, park] = COURSES as [CourseDocument, CourseDocument];
    const answer = (status: number, body: unknown = {}) => {
      globalThis.fetch = (async () => ({ json: async () => body, ok: status < 400, status })) as never;
    };
    let failing: RegExp | null = null;
    global.Image = class {
      src = "";
      decode = async () => {
        if (failing?.test(this.src)) throw new Error("no picture");
      };
    };
    console.error = () => undefined;
    try {
      const race = { ...village, enclosure: { ...village.enclosure, mirrorAngle: 31 } } as CourseDocument;
      // Never published, and no picture to be had.
      failing = /./;
      answer(404);
      await expect(load(park.courseId as never, race)).rejects.toThrow("picture");
      failing = null;
      const seed = await load(park.courseId as never, race);
      expect(seed.revision).toBeNull();
      expect(seed.document).toEqual({ ...park, enclosure: { ...park.enclosure, mirrorAngle: 31 } });
      expect(seed.parts.surfaceImages).not.toBeNull();
      const published = { ...park, name: "As published" };
      answer(200, { courseId: park.courseId, document: published, publishedAt: new Date(0).toISOString(), revision: 7, schemaVersion: 1 });
      const own = await load(park.courseId as never, race);
      expect([own.revision, own.document.name, own.document.enclosure.mirrorAngle]).toEqual([7, "As published", 31]);
      // A race that ended while its document came asks for no pictures.
      const asked: string[] = [];
      const Decoding = global.Image;
      global.Image = class extends (Decoding as never as new () => { src: string }) {
        constructor() {
          super();
          asked.push("picture");
        }
      } as never;
      await expect(load(park.courseId as never, race, () => false)).rejects.toThrow("no longer wanted");
      expect(asked).toEqual([]);
      global.Image = Decoding;
      // Published since without a way there.
      const { NEXT_PUBLIC_RIVER_ROAD } = process.env;
      process.env.NEXT_PUBLIC_RIVER_ROAD = "";
      await expect(load(park.courseId as never, race)).rejects.toThrow("no back road");
      process.env.NEXT_PUBLIC_RIVER_ROAD = NEXT_PUBLIC_RIVER_ROAD;
    } finally {
      console.error = quiet;
      globalThis.fetch = fetchBefore;
      global.Image = imageBefore;
    }
  });
});

test("a course is drawn once a few meshes a frame, waiting for their shaders, and is as it was after", () => {
  const finishes = Array.from({ length: 20 }, () => ({}) as pc.Material);
  const meshes = Array.from({ length: 60 }, (_, k) => ({ cull: k !== 7, material: finishes[k % 20]! }));
  const waits = [2, 0, 1, 0, 0];
  let shown = 0;
  let each = 0;
  // The card takes three frames more over the last of it.
  let behind = 3;
  let sinceDone = 0;
  const links = { mark: () => () => behind-- <= 0, takeWaited: () => (waits[0]! > 0 ? Boolean(waits[0]!--) : (waits.shift(), false)) };
  const steps = drawFirstSteps({ scene: { layers: { layerList: [{ meshInstances: meshes }] } } }, links, () => (each += 1));
  const seen = new Set<number>();
  let frames = 0;
  for (let step = steps.next(); !step.done; step = steps.next()) {
    expect(step.value).toBe(NEXT_FRAME);
    const now = meshes.flatMap(({ cull }, k) => (cull ? [] : [k])).filter((k) => k !== 7);
    expect(now.length).toBeLessThanOrEqual(24);
    now.forEach((k) => seen.add(k));
    shown = Math.max(shown, now.length);
    frames += 1;
    if (behind < 0) sinceDone += 1;
  }
  expect(behind, "it waited for the card").toBeLessThan(0);
  expect(sinceDone, "and for the race to catch up").toBeGreaterThanOrEqual(5);
  expect(seen.size).toBe(59);
  expect(shown).toBe(24);
  expect(each).toBeGreaterThanOrEqual(frames);
  expect(meshes.filter(({ cull }) => !cull)).toHaveLength(1);
  // Let go of part way, it puts back what it showed.
  const part = drawFirstSteps({ scene: { layers: { layerList: [{ meshInstances: meshes }] } } }, { mark: () => () => true, takeWaited: () => false });
  part.next();
  expect(meshes.filter(({ cull }) => !cull)).toHaveLength(25);
  part.return();
  expect(meshes.filter(({ cull }) => !cull)).toHaveLength(1);
  // For the first time in a race, two finishes new to it a frame.
  const known = new Set<pc.Material>();
  const drawing = drawFirstSteps({ scene: { layers: { layerList: [{ meshInstances: meshes }] } } }, { mark: () => () => true, takeWaited: () => false }, () => undefined, 2);
  while (!drawing.next().done) {
    const now = meshes.filter(({ cull }, k) => !cull && k !== 7).map(({ material }) => material);
    expect(new Set(now.filter((finish) => !known.has(finish))).size).toBeLessThanOrEqual(2);
    now.forEach((finish) => known.add(finish));
  }
  expect(known.size).toBe(20);
});

import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { fromOtherMouth, holdPipeSpeed, passedPipeMarker, PIPE_CHANGE, PIPE_INSIDE, pipeEnd, type PipeFrame, type PipeMarker, toPipe } from "../src/game/course/course-pipe";
import type { Vector3 } from "../src/game/enclosure/island-three";
import { DEFAULT_KART_PHYSICAL_PROFILE } from "../src/game/kart/kart-physical-profile";
import { DEFAULT_KART_STEERING_GEOMETRY } from "../src/game/kart/kart-steering";
import { DEFAULT_TIRE_SURFACE_INTERACTION } from "../src/game/kart/tire-surface-interaction";
import { HABITAT_WORLD_ENVIRONMENT } from "../src/game/physics/world-environment";
import { loadAmmoForNode, startPhysics } from "./helpers/node-ammo";
import { loadPlayCanvasForNode } from "./helpers/node-playcanvas";

// A kart in the pipe between the two courses, taken out of the one's
// coordinates into the other's (kart-course-turn.ts, as the race does it): it,
// its view, and all that goes with it go on as they were, against the same
// drive with no change.

// Once: each load makes new copies of the game's modules, and these share what they know of joined ground.
let engineLoaded: ReturnType<typeof loadPlayCanvasForNode> | null = null;
const getEngine = () => (engineLoaded ??= loadPlayCanvasForNode());

const STEP = 1 / 120;
type Controls = { brake: number; steer: number; throttle: number };
/** One way a kart may be as it is taken into the other course: how it is set down, `z` in and `up` from the bore's axis, and what it is doing. */
type Case = {
  /** It has been taken across once already, and turned round to go back. */
  again?: boolean;
  controls: Controls;
  facing?: 1 | -1;
  /** Held at the pipe's ends each step as between two courses. */
  held?: boolean;
  name: string;
  reset?: boolean;
  /** How fast it goes up, and it is then set down off the bed. */
  rise?: number;
  roof?: boolean;
  sections?: number;
  speed: number;
  steps?: number;
  z?: number;
};
const CASES: Case[] = [
  ...Array.from({ length: 10 }, (_, k) => ({ controls: { brake: 0, steer: 0.03 * (k % 3) - 0.03, throttle: 1 }, name: `at full speed, ${k + 1}`, speed: 18, steps: 60 + k })),
  { controls: { brake: 1, steer: 0, throttle: 0 }, name: "braking", speed: 14, steps: 40 },
  { controls: { brake: 1, steer: 0, throttle: 0 }, name: "reversing", speed: -3 },
  { controls: { brake: 0, steer: 0, throttle: 0 }, name: "stopped", speed: 0 },
  { controls: { brake: 0, steer: 1, throttle: 1 }, name: "steering into the wall", speed: 6 },
  { controls: { brake: 0, steer: 0, throttle: 1 }, facing: -1, name: "turned back", speed: 5 },
  { controls: { brake: 0, steer: 0, throttle: 0 }, name: "on its roof", roof: true, speed: 4 },
  { controls: { brake: 0, steer: 0, throttle: 1 }, name: "reset in the same step", reset: true, speed: 12 },
  { controls: { brake: 0, steer: 0, throttle: 1 }, name: "in the air", rise: 1, speed: 9, steps: 4 },
  { controls: { brake: 0, steer: 0, throttle: 1 }, name: "far into a lengthened pipe", sections: 45, speed: 15, z: 60 },
  { again: true, controls: { brake: 0, steer: 0, throttle: 1 }, name: "going back in the same pipe", speed: 10, z: 30 },
  { again: true, controls: { brake: 0, steer: 0, throttle: 1 }, name: "going back in it lengthened", sections: 45, speed: 10, z: 60 },
];
/** Beside what the kart drives with: its light in each course, first the one it comes from. */
const LIGHT = [0.9, 0.3] as const;

/**
 * A kart with four wheels and its two cameras in a race's pipe, driven some
 * steps, taken into the course across or not (`turned`), and driven on: how
 * it and the view are, step by step from then, all as places in the pipe in
 * from the mouth it came by.
 */
async function driveThrough([from, to]: readonly [PipeFrame, PipeFrame], enclosures: readonly [never, never], one: Case, view: "chase" | "own", turned: boolean) {
  const global = globalThis as { Ammo?: unknown };
  const engine = await getEngine();
  global.Ammo = await loadAmmoForNode();
  const canvas = { addEventListener: () => undefined, clientHeight: 720, clientWidth: 1280, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 720, id: "kart-pipe-turn-spec", removeEventListener: () => undefined, style: {}, width: 1280 } as unknown as HTMLCanvasElement;
  const app = new engine.AppBase(canvas) as pc.Application;
  const options = new engine.AppOptions();
  options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
  options.componentSystems = [engine.CameraComponentSystem, engine.RenderComponentSystem, engine.CollisionComponentSystem, engine.RigidBodyComponentSystem];
  app.init(options);
  startPhysics(app);
  try {
    const { DynamicKartController } = await import("../src/game/kart/dynamic-kart-controller");
    const { ChaseCamera } = await import("../src/game/camera/chase-camera");
    const { FirstPersonCamera } = await import("../src/game/camera/first-person-camera");
    const { createPipeInside } = await import("../src/game/course/course-pipe-scene");
    const { KartContactShadow } = await import("../src/game/kart/kart-contact-shadow");
    const { turnKartAcross } = await import("../src/game/kart/kart-course-turn");
    const { KartSurfaceEffects } = await import("../src/game/kart/kart-surface-effects");
    const { PHYSICS_GROUP, PHYSICS_MASK } = await import("../src/game/physics/collision-groups");
    const camera = new engine.Entity("camera");
    camera.addComponent("camera");
    app.root.addChild(camera);
    const mouth = (frame: PipeFrame) => ({ beyond: new engine.Entity(), frame, friction: 0.8, rollingFriction: 0, shell: new engine.Entity(), surface: "concrete" });
    const pipe = createPipeInside(app, camera, { daylight: () => 1, dusk: () => 0, kartShare: new Float32Array([1]) });
    pipe.lay(mouth(from)).forEach((step) => step());
    pipe.setSections(one.sections ?? PIPE_INSIDE.sections);

    const kart = new engine.Entity("kart");
    kart.addComponent("collision", { halfExtents: new engine.Vec3(0.09, 0.03, 0.2), type: "box" });
    kart.addComponent("rigidbody", { group: PHYSICS_GROUP.kart, mask: PHYSICS_MASK.kart, mass: 2.5, type: "dynamic" });
    app.root.addChild(kart);
    const wheels = [[-0.1, 0.14], [0.1, 0.14], [-0.1, -0.14], [0.1, -0.14]].map(([x, z], k) => {
      const pivot = new engine.Entity(`wheel-${k}`);
      kart.addChild(pivot);
      const at = new engine.Vec3(x!, -0.01, z!);
      return { assemblyPosition: at.clone(), driven: z! > 0, localPosition: at, localSuspensionDirection: new engine.Vec3(0, -1, 0), maximumSuspensionTravel: 0.03, name: `wheel-${k}`, pivot, radius: 0.04, restSuspensionCompression: 0.01, steered: z! < 0, width: 0.03 };
    });
    const surfaceResolver = { resolve: () => ({ collision: { surfaceMaterial: { id: "surface.standard-course", version: 1 } }, name: "bed" }) } as never;
    const controller = new DynamicKartController({
      app,
      assemblyFrame: kart,
      enclosure: enclosures[0],
      environment: HABITAT_WORLD_ENVIRONMENT,
      fallResetY: -1000,
      kart,
      localInertia: { xx: 0.03, xy: 0, xz: 0, yx: 0, yy: 0.04, yz: 0, zx: 0, zy: 0, zz: 0.01 },
      mass: 2.5,
      onFallReset: () => undefined,
      physicalProfile: DEFAULT_KART_PHYSICAL_PROFILE,
      steeringGeometry: DEFAULT_KART_STEERING_GEOMETRY,
      surfaceResolver,
      tireCompound: { id: "tire.reference", version: 1 } as never,
      tireSurfaceInteraction: DEFAULT_TIRE_SURFACE_INTERACTION,
      wheels,
    });
    const chase = new ChaseCamera(camera, canvas, () => null, 13);
    // The kart's own view, on the same camera, once the chase has moved it.
    const own = new FirstPersonCamera(camera, canvas, chase, { front: { x: 0, y: 0.08, z: -0.15 }, rear: { x: 0, y: 0.08, z: 0.15 } });
    // And what else the race has of it: its marks and spray, its shadow, its smoke's light, and where it was.
    const effects = new KartSurfaceEffects(app, wheels, LIGHT[0]);
    const { markLayers, spray } = effects as unknown as { markLayers: { material: pc.StandardMaterial; trails: { positions: Float32Array; sample(wheel: number, point: Vector3, normal: Vector3, halfWidth: number, strength: number): boolean; trails: { point: Vector3 }[] } }[]; spray: { positions: Float32Array; spawn(point: Vector3, normal: Vector3, velocity: Vector3, color: { b: number; g: number; r: number }, size: { length: number; width: number }): boolean } };
    const shadow = new KartContactShadow(app, { centerX: 0, centerZ: 0, contactPlaneY: -0.05, length: 0.4, width: 0.25 });
    const smoke = { level: LIGHT[0] as number, setLightLevel(level: number) { this.level = level; }, turn: () => undefined };
    const presentation = { currentPosition: new engine.Vec3(), currentRotation: new engine.Quat(), previousPosition: new engine.Vec3(), previousRotation: new engine.Quat() };
    const previousRacePosition = new engine.Vec3();
    const impact = { normal: new engine.Vec3() };
    let marker: PipeMarker | null = null;
    let frame = from;
    let flipped = false;
    const reach: [number, number] = [Infinity, -Infinity];
    const setDown = (z: number, y: number, facing: number, roof = false) => {
      const { forward, up } = frame;
      const at = { x: 0, y: 0, z: 0 };
      for (const axis of ["x", "y", "z"] as const) at[axis] = frame.origin[axis] + up[axis] * y + forward[axis] * z;
      const [u, f] = [up, forward].map(({ x, y: h, z: d }) => new engine.Vec3(x, h, d)) as [pc.Vec3, pc.Vec3];
      // Its nose is its own −z.
      const back = f.clone().mulScalar(-facing);
      const over = u.clone().mulScalar(roof ? -1 : 1);
      const side = new engine.Vec3().cross(over, back);
      const turn = new engine.Mat4();
      turn.data.set([side.x, side.y, side.z, 0, over.x, over.y, over.z, 0, back.x, back.y, back.z, 0, 0, 0, 0, 1]);
      kart.rigidbody!.teleport(new engine.Vec3(at.x, at.y, at.z), new engine.Quat().setFromMat4(turn));
    };
    const snapshot = () => {
      const [position, rotation] = [kart.getPosition().clone(), kart.getRotation().clone()];
      return { angularVelocity: kart.rigidbody!.angularVelocity.clone(), impact: null, level: controller.state.localUp.clone(), linearVelocity: kart.rigidbody!.linearVelocity.clone(), lookBehind: false, position, rotation, supportCount: controller.state.supportCount, up: kart.up.clone() };
    };
    // Stepped as a race steps it, with the gravity the controller sets.
    const system = app.systems.rigidbody! as unknown as { fixedTimeStep: number; maxSubSteps: number; onUpdate(seconds: number): void };
    Object.assign(system, { fixedTimeStep: STEP, maxSubSteps: 1 });
    const step = () => {
      controller.update({ ...one.controls, handbrake: 0, reset: false }, STEP);
      system.onUpdate(STEP);
      const now = kart.getPosition();
      pipe.holdKart(now);
      marker = passedPipeMarker(toPipe(frame, previousRacePosition).z, pipe.kartDepth) ?? marker;
      if (one.held) {
        const { forward } = frame;
        const velocity = kart.rigidbody!.linearVelocity;
        const along = velocity.x * forward.x + velocity.y * forward.y + velocity.z * forward.z;
        const over = along - holdPipeSpeed(along, pipe.kartDepth, pipe.end, true);
        if (over !== 0) kart.rigidbody!.linearVelocity = new engine.Vec3(velocity.x - over * forward.x, velocity.y - over * forward.y, velocity.z - over * forward.z);
        reach[0] = Math.min(reach[0], pipe.kartDepth);
        reach[1] = Math.max(reach[1], pipe.kartDepth);
      }
      previousRacePosition.copy(now);
      presentation.previousPosition.copy(presentation.currentPosition);
      presentation.previousRotation.copy(presentation.currentRotation);
      presentation.currentPosition.copy(now);
      presentation.currentRotation.copy(kart.getRotation());
    };
    const place = ({ x, y, z }: Vector3) => {
      const at = toPipe(frame, { x, y, z });
      return flipped ? [-at.x, at.y, fromOtherMouth(at.z, pipe.end)] : [at.x, at.y, at.z];
    };
    const way = ({ x, y, z }: Vector3) => {
      const { forward, right, up } = frame;
      const side = flipped ? -1 : 1;
      return [side * (x * right.x + y * right.y + z * right.z), x * up.x + y * up.y + z * up.z, side * (x * forward.x + y * forward.y + z * forward.z)];
    };
    const turned3 = (rotation: pc.Quat) => [...way(rotation.transformVector(engine.Vec3.FORWARD)), ...way(rotation.transformVector(engine.Vec3.UP))];
    /** All that goes with it, for the moment of the change. */
    const lookAbout = () => ({
      impact: way(impact.normal),
      light: [smoke.level, ...markLayers.map(({ material }) => material.emissiveIntensity)],
      marker: marker && { way: flipped ? -marker.way : marker.way, z: flipped ? fromOtherMouth(marker.z, pipe.end) : marker.z },
      places: [
        presentation.currentPosition,
        presentation.previousPosition,
        previousRacePosition,
        shadow.entity.getPosition(),
        ...markLayers[0]!.trails.trails.map(({ point }) => point),
        new engine.Vec3(markLayers[0]!.trails.positions.slice(0, 3) as unknown as number[]),
        new engine.Vec3(spray.positions.slice(0, 3) as unknown as number[]),
      ].map(place),
      ways: [turned3(presentation.currentRotation), turned3(presentation.previousRotation), turned3(shadow.entity.getRotation())],
    });
    const look = () => ({
      aim: [...way(camera.forward), ...way(camera.up)],
      camera: place(camera.getPosition()),
      heading: [...way(kart.forward), ...way(kart.up)],
      place: place(kart.getPosition()),
      speed: way(kart.rigidbody!.linearVelocity),
      spin: way(kart.rigidbody!.angularVelocity),
      supports: controller.state.supportCount,
      travel: controller.state.wheelTelemetry.map(({ suspensionTravel }) => suspensionTravel),
    });

    setDown(one.z ?? 25, one.rise ? -0.25 : one.roof ? -0.45 : -0.44, one.facing ?? 1, one.roof);
    pipe.setKart(kart.getPosition());
    previousRacePosition.copy(kart.getPosition());
    const { forward, up } = frame;
    const speed = one.speed * (one.facing ?? 1);
    kart.rigidbody!.linearVelocity = new engine.Vec3(forward.x * speed, forward.y * speed, forward.z * speed).add(new engine.Vec3(up.x, up.y, up.z).mulScalar(one.rise ?? 0));
    chase.setRail(pipe.rail);
    chase.snap(snapshot());
    const drawFrame = () => {
      step();
      step();
      chase.update(1 / 60, snapshot());
      if (view === "own") own.update(1 / 60, snapshot());
    };
    const cross = (course: 0 | 1) => {
      const { end, kartDepth } = pipe;
      marker = turnKartAcross(
        { chaseCamera: chase, contactShadow: shadow, controller, driftSmoke: smoke, firstPersonCamera: own, impact, marker, pipe, presentation, previousRacePosition, surfaceEffects: effects },
        { enclosure: enclosures[course], lightLevel: LIGHT[course], mouth: mouth([from, to][course]!), surfaceResolver },
      );
      frame = [from, to][course]!;
      flipped = !flipped;
      expect(pipe.kartDepth).toBeCloseTo(fromOtherMouth(kartDepth, end), 9);
    };
    if (one.again) cross(1);
    for (let k = 0; k < (one.steps ?? 60); k++) drawFrame();
    if (one.reset) {
      setDown(27, -0.44, 1);
      kart.rigidbody!.linearVelocity = engine.Vec3.ZERO;
      kart.rigidbody!.angularVelocity = engine.Vec3.ZERO;
      pipe.setKart(kart.getPosition());
      chase.snap(snapshot());
    }
    // As it is with a knock taken, its tires marking, and a chip in the air.
    const ground = kart.getPosition().clone();
    for (const [k, { pivot }] of wheels.entries()) {
      for (const back of [0.3, 0]) {
        const point = pivot.getPosition().clone();
        markLayers[0]!.trails.sample(k, point.sub(new engine.Vec3(frame.forward.x, frame.forward.y, frame.forward.z).mulScalar(back)), frame.up, 0.015, 1);
      }
    }
    spray.spawn(ground, frame.up, engine.Vec3.ZERO, { b: 1, g: 1, r: 1 }, { length: 0.01, width: 0.01 });
    shadow.update(kart, () => ({ normal: new engine.Vec3(frame.up.x, frame.up.y, frame.up.z), point: ground }), frame.up);
    impact.normal.copy(kart.right);
    const seen = [look()];
    if (turned) cross(one.again ? 0 : 1);
    const about = lookAbout();
    seen.push(look());
    for (let k = 0; k < 30; k++) {
      drawFrame();
      seen.push(look());
    }
    controller.destroy();
    effects.destroy();
    shadow.destroy();
    pipe.destroy();
    return { about, reach, seen };
  } finally {
    app.destroy();
    delete global.Ammo;
  }
}

type Drive = Awaited<ReturnType<typeof driveThrough>>;
type Seen = Drive["seen"][number];
/** How far apart two looks are: lengths in meters, ways in degrees. */
function compare(a: Seen, b: Seen) {
  const gap = (p: number[], q: number[]) => Math.hypot(...p.map((value, k) => value - q[k]!));
  const angle = (p: number[], q: number[]) => (Math.max(gap(p.slice(0, 3), q.slice(0, 3)), gap(p.slice(3), q.slice(3))) * 180) / Math.PI;
  return { aim: angle(a.aim, b.aim), camera: gap(a.camera, b.camera), heading: angle(a.heading, b.heading), place: gap(a.place, b.place), speed: gap(a.speed, b.speed), spin: gap(a.spin, b.spin), supports: Math.abs(a.supports - b.supports), travel: Math.max(...a.travel.map((value, k) => Math.abs(value - b.travel[k]!))) };
}

/** The two courses' ends of the pipe. */
async function getEnds() {
  const { getBackRoad } = await import("../src/game/course/course-back-road");
  const { getRiverRoad } = await import("../src/game/course/course-river-road");
  const riverRoadBefore = process.env.NEXT_PUBLIC_RIVER_ROAD;
  process.env.NEXT_PUBLIC_RIVER_ROAD = "1";
  const ends = [LONGERON_CROSSING_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT].map((document) => ({ enclosure: document.enclosure as never, frame: (getBackRoad(document) ?? getRiverRoad(document)!).pipe.inside }));
  if (riverRoadBefore === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
  else process.env.NEXT_PUBLIC_RIVER_ROAD = riverRoadBefore;
  return ends as [typeof ends[0], typeof ends[0]];
}

/** What goes with the kart is where it was in the pipe, and in the light of the course it is in now. */
function expectCarried(stayed: Drive["about"], crossed: Drive["about"], one: Case) {
  crossed.places.forEach((at, k) => at.forEach((value, axis) => expect(value, `${one.name}: place ${k}`).toBeCloseTo(stayed.places[k]![axis]!, 3)));
  crossed.ways.forEach((way, k) => way.forEach((value, axis) => expect(value, `${one.name}: way ${k}`).toBeCloseTo(stayed.ways[k]![axis]!, 4)));
  crossed.impact.forEach((value, axis) => expect(value, `${one.name}: its knock`).toBeCloseTo(stayed.impact[axis]!, 5));
  const level = LIGHT[one.again ? 0 : 1];
  crossed.light.forEach((value) => expect(value, `${one.name}: its light`).toBeCloseTo(level, 6));
  // The same marker, and the same way along the pipe.
  expect(crossed.marker === null, `${one.name}: its marker`).toBe(stayed.marker === null);
  if (!stayed.marker) return;
  expect(crossed.marker!.way).toBe(stayed.marker.way);
  expect(crossed.marker!.z).toBeCloseTo(stayed.marker.z, 9);
}

test("a kart driven on against the hold between two courses is held where it stops", async () => {
  test.setTimeout(600_000);
  const [village] = await getEnds();
  const throttle = { brake: 0, steer: 0, throttle: 1 };
  const frames = 1.5 * 3600;
  const hold = (one: Pick<Case, "facing" | "speed" | "z">) =>
    driveThrough([village.frame, village.frame], [village.enclosure, village.enclosure], { ...one, controls: throttle, held: true, name: "held", steps: frames }, "chase", false);
  // Turned round, short of the mouth that has nothing behind it.
  const back = await hold({ facing: -1, speed: 8, z: 28 });
  expect(back.reach[0]).toBeGreaterThan(PIPE_CHANGE.hold - 0.05);
  expect(back.seen.at(-1)!.place[2]).toBeGreaterThan(PIPE_CHANGE.hold - 0.03);
  expect(back.seen.at(-1)!.place[2]).toBeLessThan(PIPE_CHANGE.hold + 0.5);
  // And short of the far end.
  const stop = pipeEnd() - PIPE_INSIDE.stop - PIPE_INSIDE.nose;
  const on = await hold({ speed: 12, z: 30 });
  expect(on.reach[1]).toBeLessThan(stop + 0.05);
  expect(on.seen.at(-1)!.place[2]).toBeLessThan(stop + 0.03);
  expect(on.seen.at(-1)!.place[2]).toBeGreaterThan(stop - 0.5);
});

test("a kart taken into the other course feels nothing of it, whatever it is doing", async () => {
  test.setTimeout(600_000);
  const ends = await getEnds();
  for (const [a, b] of [ends, [...ends].reverse()] as [typeof ends[0], typeof ends[0]][]) {
    const worst = { at: {} as Record<string, number>, next: {} as Record<string, number>, later: {} as Record<string, number> };
    for (const one of CASES) for (const view of ["chase", "own"] as const) {
      const drive = (turned: boolean) => driveThrough([a.frame, b.frame], [a.enclosure, b.enclosure], one, view, turned);
      const [{ about: aboutBefore, seen: stayed }, { about, seen: crossed }] = [await drive(false), await drive(true)];
      expectCarried(aboutBefore, about, one);
      if (one.rise) expect(stayed[1]!.supports, one.name).toBe(0);
      if (one.speed >= 10 && !one.reset) expect(about.marker, one.name).not.toBeNull();
      const keep = (into: Record<string, number>, found: Record<string, number>) => Object.entries(found).forEach(([key, value]) => (into[key] = Math.max(into[key] ?? 0, value)));
      keep(worst.at, compare(stayed[1]!, crossed[1]!));
      keep(worst.next, compare(stayed[2]!, crossed[2]!));
      keep(worst.later, compare(stayed.at(-1)!, crossed.at(-1)!));
    }
    // In the change itself, nothing: what single precision leaves of a place a kilometer out.
    for (const key of ["camera", "place", "travel"]) expect(worst.at[key], key).toBeLessThan(1e-4);
    for (const key of ["aim", "heading", "speed", "spin"]) expect(worst.at[key], key).toBeLessThan(1e-4);
    expect(worst.at.supports).toBe(0);
    // Nor in the first frame drawn after it: no step's travel is lost, and no wheel's ground.
    for (const key of ["camera", "place", "travel"]) expect(worst.next[key], key).toBeLessThan(1e-3);
    expect(worst.next.aim).toBeLessThan(0.5);
    expect(worst.next.heading).toBeLessThan(0.5);
    expect(worst.next.speed).toBeLessThan(0.05);
    // Half a second on it is where it would have been, but for what the two courses' gravity differs by there.
    expect(worst.later.place).toBeLessThan(0.05);
  }
});

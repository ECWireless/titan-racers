import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { DEFAULT_KART_PHYSICAL_PROFILE } from "../src/game/kart/kart-physical-profile";
import { DEFAULT_KART_STEERING_GEOMETRY } from "../src/game/kart/kart-steering";
import { DEFAULT_TIRE_SURFACE_INTERACTION } from "../src/game/kart/tire-surface-interaction";
import { createHabitatField } from "../src/game/physics/rotating-habitat";
import { HABITAT_WORLD_ENVIRONMENT } from "../src/game/physics/world-environment";
import { loadAmmoForNode, startPhysics } from "./helpers/node-ammo";
import { loadPlayCanvasForNode } from "./helpers/node-playcanvas";

// What of a kart is set anew when the course under it changes for another:
// the same controller, marks, and smoke go on (arriveAcross in
// solo-time-trial-canvas.tsx). How it is moved there: kart-pipe-turn.spec.ts.

async function createApp() {
  const engine = await loadPlayCanvasForNode();
  const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 1, id: "kart-course-change-spec", removeEventListener: () => undefined, style: {}, width: 1 } as unknown as HTMLCanvasElement;
  const app = new engine.AppBase(canvas) as pc.Application;
  const options = new engine.AppOptions();
  options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
  options.componentSystems = [engine.RenderComponentSystem, engine.CollisionComponentSystem, engine.RigidBodyComponentSystem];
  app.init(options);
  return { app, engine };
}

test("a kart set on another course has its gravity at once, and rides its ground", async () => {
  const global = globalThis as { Ammo?: unknown };
  const { app, engine } = await createApp();
  global.Ammo = await loadAmmoForNode();
  startPhysics(app);
  try {
    const { DynamicKartController } = await import("../src/game/kart/dynamic-kart-controller");
    const { registerDrivableSurfaceSupportShape } = await import("../src/game/physics/drivable-surface-support");
    const { PHYSICS_GROUP, PHYSICS_MASK } = await import("../src/game/physics/collision-groups");
    const ground = new engine.Entity("ground");
    ground.addComponent("collision", { halfExtents: new engine.Vec3(2, 0.5, 2), type: "box" });
    ground.addComponent("rigidbody", { group: PHYSICS_GROUP.drivableSurface, mask: PHYSICS_MASK.drivableSurface, type: "static" });
    registerDrivableSurfaceSupportShape(ground, { angularOffset: engine.Vec3.ZERO, halfExtents: { x: 2, y: 0.5, z: 2 }, linearOffset: engine.Vec3.ZERO, shape: "box" });
    app.root.addChild(ground);
    ground.rigidbody!.teleport(0, -0.5, 0);
    const kart = new engine.Entity("kart");
    kart.addComponent("collision", { halfExtents: new engine.Vec3(0.05, 0.02, 0.1), type: "box" });
    kart.addComponent("rigidbody", { mass: 2, type: "dynamic" });
    app.root.addChild(kart);
    kart.rigidbody!.teleport(0, 0.04, 0);
    const pivot = new engine.Entity("wheel");
    kart.addChild(pivot);
    const heard: string[] = [];
    /** A course's ground, which says when it is asked for. */
    const createGround = (name: string) => ({
      resolve: () => {
        heard.push(name);
        return null;
      },
    }) as never;
    const { enclosure: village } = LONGERON_CROSSING_DOCUMENT;
    const { enclosure: park } = FALLS_VIEW_PARK_DOCUMENT;
    const controller = new DynamicKartController({
      app,
      assemblyFrame: kart,
      enclosure: village,
      environment: HABITAT_WORLD_ENVIRONMENT,
      fallResetY: -5,
      kart,
      localInertia: { xx: 0.01, xy: 0, xz: 0, yx: 0, yy: 0.01, yz: 0, zx: 0, zy: 0, zz: 0.01 },
      mass: 2,
      onFallReset: () => undefined,
      physicalProfile: DEFAULT_KART_PHYSICAL_PROFILE,
      steeringGeometry: DEFAULT_KART_STEERING_GEOMETRY,
      surfaceResolver: createGround("village"),
      tireCompound: { id: "tire.reference", version: 1 } as never,
      tireSurfaceInteraction: DEFAULT_TIRE_SURFACE_INTERACTION,
      wheels: [{ assemblyPosition: new engine.Vec3(), driven: true, localPosition: new engine.Vec3(), localSuspensionDirection: new engine.Vec3(0, -1, 0), maximumSuspensionTravel: 0.06, name: "wheel", pivot, radius: 0.04, restSuspensionCompression: 0.01, steered: true, width: 0.03 }],
    });
    const drive = () => controller.update({ brake: 0, handbrake: 0, reset: false, steer: 0, throttle: 0 }, 1 / 120);
    // Far along, where the two habitats' gravity leans apart.
    const far = { x: 60, y: 0.08, z: 45 };
    const gravityOf = (enclosure: typeof village) => createHabitatField(enclosure, HABITAT_WORLD_ENVIRONMENT.gravity).gravity(far);
    const expectGravity = (enclosure: typeof village) => {
      const { gravity } = app.systems.rigidbody!;
      const { x, y, z } = gravityOf(enclosure);
      [[gravity.x, x], [gravity.y, y], [gravity.z, z]].forEach(([now, own]) => expect(now).toBeCloseTo(own!, 5));
    };
    drive();
    expect([...new Set(heard.splice(0))]).toEqual(["village"]);

    controller.setCourse(park, createGround("park"));
    drive();
    expect([...new Set(heard.splice(0))]).toEqual(["park"]);
    expect(gravityOf(park)).not.toEqual(gravityOf(village));
    kart.rigidbody!.teleport(far.x, far.y, far.z);
    // With no step of the physics between.
    controller.setCourse(village, createGround("village"));
    expectGravity(village);
    controller.setCourse(park, createGround("park"));
    expectGravity(park);
    controller.destroy();
  } finally {
    app.destroy();
    delete global.Ammo;
  }
});

test("a kart's marks and smoke take another course's light", async () => {
  const { app, engine } = await createApp();
  const { KartSurfaceEffects } = await import("../src/game/kart/kart-surface-effects");
  const { KartDriftSmoke } = await import("../src/game/kart/kart-drift-smoke");
  const effects = new KartSurfaceEffects(app, [{ pivot: new engine.Entity("wheel"), width: 0.03 }], 1);
  const marks = () => (effects as unknown as { markLayers: { material: pc.StandardMaterial }[] }).markLayers.map(({ material }) => material.emissiveIntensity);
  expect(marks()).toEqual([1, 1, 1]);
  effects.setLightLevel(0.25);
  expect(marks()).toEqual([0.25, 0.25, 0.25]);
  effects.destroy();

  // Smoke already rising is dimmed by its next step, and is not started anew.
  const smoke = new KartDriftSmoke([], 1);
  const calls: string[] = [];
  const emitter = {
    active: false,
    component: { emitter: { material: { setParameter: (_: string, value: number) => calls.push(`${value}`) } }, play: () => calls.push("play"), stop: () => calls.push("stop") },
    entity: { destroy: () => undefined, setLocalPosition: () => undefined },
    level: 1,
    wheelName: "rear-left",
  };
  (smoke as unknown as { emitters: unknown[] }).emitters.push(emitter);
  const sliding = [{ appliedLateralTireForce: 1000, driven: true, lateralSpeed: 5, longitudinalSpeed: 5, name: "rear-left", supported: true }] as never;
  smoke.update(sliding);
  smoke.setLightLevel(0.25);
  smoke.update(sliding);
  expect(calls).toEqual(["1", "play", "0.25"]);
  smoke.destroy();
  app.destroy();
});

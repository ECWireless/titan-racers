import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { createRigidTurn } from "../src/game/physics/rigid-turn";
import { finishSteps } from "../src/game/runtime/frame-jobs";
import { loadPlayCanvasForNode } from "./helpers/node-playcanvas";

// The tire smoke in the air as a kart is taken into the other course's
// coordinates (KartDriftSmoke's `turn`), against the same smoke with no turn:
// each puff goes on beside the kart from where it was. The engine works its
// puffs out itself here, as it does where the graphics card cannot.

const STEP = 1 / 60;
const MOVE = createRigidTurn(
  { forward: { x: 0, y: 0, z: -1 }, origin: { x: 3, y: 1, z: -2 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } },
  { forward: { x: 0.6, y: 0, z: 0.8 }, origin: { x: -40, y: 7, z: 90 }, right: { x: -0.64, y: 0.6, z: 0.48 }, up: { x: 0.48, y: 0.8, z: -0.36 } },
);
type Emitter = { localSpace: boolean; meshInstance: pc.MeshInstance; numParticles: number; numParticlesPot: number; particleTex: Float32Array };
type Sets = { emitters: Array<{ component: pc.ParticleSystemComponent }>; spare: Array<{ component: pc.ParticleSystemComponent }> | null };
type Puff = { isShown: boolean; life: number; place: { x: number; y: number; z: number } };

/** How many frames a kart smokes before it is taken across, or not, and after. */
const [BEFORE, AFTER] = [40, 50];
/** A smoking kart, taken across or not (`turns`): each frame, the puffs in the air where they are drawn, of the set it smoked with first and of the other, and where the kart is. */
async function smoke(turns: boolean) {
  const engine = await loadPlayCanvasForNode();
  const { KartDriftSmoke } = await import("../src/game/kart/kart-drift-smoke");
  const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 1, id: "kart-smoke-turn-spec", removeEventListener: () => undefined, style: {}, width: 1 } as unknown as HTMLCanvasElement;
  const app = new engine.AppBase(canvas) as pc.Application;
  const options = new engine.AppOptions();
  options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
  options.componentSystems = [engine.CameraComponentSystem, engine.ParticleSystemComponentSystem];
  app.init(options);
  (app.graphicsDevice as unknown as { disableParticleSystem: boolean }).disableParticleSystem = false;
  const { random } = Math;
  // The same puffs each time.
  let seed = 7;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  try {
    const kart = new engine.Entity("kart");
    kart.setPosition(3.2, 1.05, -1);
    app.root.addChild(kart);
    const wheels = ["rear-left", "rear-right"].map((name, k) => {
      const pivot = new engine.Entity(name);
      pivot.setLocalPosition(0.1 - 0.2 * k, 0, 0.14);
      kart.addChild(pivot);
      return { name, pivot };
    });
    const made = new KartDriftSmoke(wheels);
    const drifting = wheels.map(({ name }) => ({ appliedLateralTireForce: 1000, driven: true, lateralSpeed: 1000, name, supported: true }));
    // Before any smoke is drawn, the race asks for the shader of every
    // emitter where the kart is (`askAhead`).
    const askedAhead: pc.MeshInstance[] = [];
    made.askAhead((instance) => askedAhead.push(instance));
    const drawn = (made as unknown as Sets).emitters.map(({ component }) => (component.emitter as unknown as Emitter).meshInstance);
    expect(askedAhead).toHaveLength(wheels.length * 2);
    askedAhead.forEach((instance, k) => expect(instance).toBe(drawn[k]));
    const asked: pc.MeshInstance[] = [];
    finishSteps(made.turnSteps((instance) => asked.push(instance)));
    expect(asked).toHaveLength(1);
    const { emitters: first, spare } = made as unknown as Sets;
    let turned = false;
    const frame = () => {
      made.update(drifting);
      app.fire("frameupdate", STEP * 1000);
      app.systems.fire("update", STEP);
      const { emitters: now } = made as unknown as Sets;
      return [first, spare!].map((set) => set.flatMap(({ component }) => {
        const { localSpace, meshInstance, numParticles, numParticlesPot, particleTex } = component.emitter as unknown as Emitter;
        expect(localSpace).toBe(turned && set !== now);
        return Array.from({ length: numParticles }, (_, id): Puff => {
          const [x, y, z] = particleTex.subarray(id * 4);
          const place = new engine.Vec3(x, y, z);
          // As the engine's shader places it.
          if (localSpace) meshInstance.node.getWorldTransform().transformPoint(place, place);
          return { isShown: particleTex[(numParticlesPot * 2 + id) * 4 + 3]! >= 0, life: particleTex[(numParticlesPot + id) * 4 + 3]!, place };
        });
      }));
    };
    const seen: Array<{ kart: pc.Vec3; puffs: Puff[][] }> = [];
    const see = (frames: number) => {
      for (let k = 0; k < frames; k++) seen.push({ kart: kart.getPosition().clone(), puffs: frame() });
    };
    see(BEFORE);
    if (turns) {
      const [position, rotation] = [kart.getPosition().clone(), kart.getRotation().clone()];
      made.turn(MOVE);
      turned = true;
      kart.setPosition(MOVE.point(position));
      kart.setRotation(MOVE.rotation(rotation));
    }
    see(AFTER);
    made.destroy();
    return seen;
  } finally {
    Math.random = random;
    app.destroy();
  }
}

/** A puff's life, in seconds, and how far it may drift from where it would have, in meters: half the width of the smallest it is by then. */
const [LIFE, DRIFT] = [0.72, 0.03];

test("the smoke in the air as a kart is taken across goes on beside it, each puff turned once, and the wheels smoke on", async () => {
  const [plain, turned] = [await smoke(false), await smoke(true)];
  const { x, y, z } = plain[BEFORE]!.kart;
  const across = MOVE.point({ x, y, z });
  let left = 0;
  let fresh = 0;
  for (let k = 0; k < BEFORE + AFTER; k++) {
    const now = turned[k]!.puffs;
    plain[k]!.puffs[0]!.forEach(({ isShown, life, place }, id) => {
      const puff = now[0]![id]!;
      if (k < BEFORE) expect(puff).toEqual({ isShown, life, place });
      // Those not yet out when it was turned never come.
      if (k < BEFORE || !puff.isShown || puff.life <= 0 || puff.life >= LIFE) return;
      left += 1;
      expect(puff.life).toBeCloseTo(life, 5);
      const meant = MOVE.point({ x: place.x, y: place.y, z: place.z });
      const off = Math.hypot(puff.place.x - meant.x, puff.place.y - meant.y, puff.place.z - meant.z);
      // Where it was, to a millimeter. The engine works out which way it
      // drifts afresh each frame, by how the smoke's frame then lies, so
      // that is not quite the way it went.
      expect(off).toBeLessThan(k === BEFORE ? 0.001 : DRIFT);
    });
    now[1]!.forEach(({ isShown, life, place }) => {
      if (!isShown || life <= 0 || life >= LIFE) return;
      expect(k).toBeGreaterThanOrEqual(BEFORE);
      fresh += 1;
      expect(Math.hypot(place.x - across.x, place.y - across.y, place.z - across.z)).toBeLessThan(0.4);
    });
  }
  expect(left).toBeGreaterThan(200);
  expect(fresh).toBeGreaterThan(200);
  // None of the old are left, and none has come since.
  expect(turned.at(-1)!.puffs[0]!.filter(({ isShown, life }) => isShown && life > 0 && life < LIFE)).toEqual([]);
});

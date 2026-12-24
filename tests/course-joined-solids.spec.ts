import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { type BackRoadSlab, getBackRoad } from "../src/game/course/course-back-road";
import { FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { getRiverRoad } from "../src/game/course/course-river-road";
import type { Vector3 } from "../src/game/enclosure/island-three";
import { PHYSICS_GROUP, PHYSICS_MASK } from "../src/game/physics/collision-groups";
import { loadAmmoForNode, startPhysics } from "./helpers/node-ammo";
import { loadPlayCanvasForNode } from "./helpers/node-playcanvas";

// Each back road's ground and still boxes, thousands, built by the race's own scene
// (course-back-road-scene.ts) in the vendored Ammo's world.

const switchBefore = process.env.NEXT_PUBLIC_RIVER_ROAD;
test.beforeAll(() => (process.env.NEXT_PUBLIC_RIVER_ROAD = "1"));
test.afterAll(() => {
  if (switchBefore === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
  else process.env.NEXT_PUBLIC_RIVER_ROAD = switchBefore;
});

/** The Balanced kart's rear tire, near enough. */
const WHEEL = { halfWidth: 0.0325, radius: 0.0575 } as const;

/** An app with no screen whose rigid bodies have an Ammo world, and the game's modules loaded against it, while `run` runs. */
async function withWorld(run: (parts: { app: pc.AppBase; engine: typeof pc }) => Promise<void>) {
  const global = globalThis as { Ammo?: unknown };
  const before = global.Ammo;
  const engine = await loadPlayCanvasForNode();
  global.Ammo = await loadAmmoForNode();
  const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 1, id: "joined-solids-spec", removeEventListener: () => undefined, style: {}, width: 1 } as unknown as HTMLCanvasElement;
  const app = new engine.AppBase(canvas);
  const options = new engine.AppOptions();
  options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
  options.componentSystems = [engine.RenderComponentSystem, engine.CollisionComponentSystem, engine.RigidBodyComponentSystem, engine.LightComponentSystem];
  app.init(options);
  startPhysics(app);
  try {
    await run({ app, engine });
  } finally {
    app.destroy();
    if (before === undefined) delete global.Ammo;
    else global.Ammo = before;
  }
}

const along = (p: Vector3, d: Vector3, by: number) => ({ x: p.x + d.x * by, y: p.y + d.y * by, z: p.z + d.z * by });
const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z;

for (const { document, edges, limits, most, name } of [
  { document: LONGERON_CROSSING_DOCUMENT, edges: [1.14, 1.5, 2.65], limits: { differs: 80, gained: 450, lost: 10, lostAtPoint: 0, missed: 4, surface: 60, surfaceAtPoint: 3 }, most: 380, name: "the village's lane" },
  { document: FALLS_VIEW_PARK_DOCUMENT, edges: [1.5, 2.26], limits: { differs: 54, gained: 180, lost: 24, lostAtPoint: 0, missed: 0, surface: 6, surfaceAtPoint: 21 }, most: 255, name: "the river road" },
]) {
  test(`stands ${name} in few bodies, all of its ground and boxes solid, each driving and sounding as itself, and takes it all away`, async () => {
    test.setTimeout(120_000);
    await withWorld(async ({ app, engine }) => {
      const { addCourseBackRoad } = await import("../src/game/course/course-back-road-scene");
      const road = getBackRoad(document) ?? getRiverRoad(document)!;
      const slabs: BackRoadSlab[] = [...Array.from({ length: road.sliceCount }, (_, k) => road.slice(k).slabs).flat(), ...road.ring.slices.flatMap((slice) => slice.slabs)];
      const materialOf = new Map<string, string>();
      const material = () => new engine.StandardMaterial();
      const scene = addCourseBackRoad(app, document, {
        asphalt: material(),
        backRoadModels: () => Promise.reject(new Error("None here.")),
        fence: { mesh: material(), steel: material() },
        kit: () => ({ coat: material(), mineral: material() }),
        orchardGrass: material(),
        riverModels: () => Promise.reject(new Error("None here.")),
        surfaceResolver: { addStandaloneSurface: (body: string, { collision }: { collision: { surfaceMaterial?: { id: string } } }) => materialOf.set(body, collision.surfaceMaterial!.id) } as never,
      })!;
      scene.start();
      for (let k = 0; k < 20_000 && !scene.trees; k++) scene.grow(20);
      const bodies = app.root.find((node) => Boolean((node as pc.Entity).rigidbody)) as pc.Entity[];
      expect(slabs.length).toBeGreaterThan(5 * most);
      expect(bodies.length).toBeLessThanOrEqual(most);
      const { getDrivableTop } = await import("../src/game/physics/drivable-surface-support");
      const wheels = { filterCollisionGroup: PHYSICS_GROUP.wheelProbe, filterCollisionMask: PHYSICS_MASK.wheelSupport };
      const materials: Record<string, RegExp> = { asphalt: /standard/, concrete: /standard/, lawn: /lawn/, meadow: /meadow/, paving: /standard/, "short-grass": /short/ };
      const missed = slabs.filter(({ center, halfExtents, surface, up }) => {
        const hits = app.systems.rigidbody!.raycastAll(along(center, up, halfExtents.y + 0.05) as pc.Vec3, along(center, up, halfExtents.y - 0.05) as pc.Vec3, wheels);
        // Within 2 mm of its top (single precision, a kilometer out), or up to a centimeter over it, where a neighbor of its surface laps it.
        return !hits.some(({ entity, hitFraction, point }) => hitFraction > 0.4 && hitFraction < 0.52 && materials[surface]!.test(materialOf.get(getDrivableTop(entity, point)?.surface ?? "") ?? ""));
      });
      // One whose middle another surface laps, a hair over it, is ridden there as that one.
      const lapped = ({ center, halfExtents, surface, up }: BackRoadSlab) => {
        const middle = along(center, up, halfExtents.y);
        return slabs.some((over) => {
          const from = along(middle, over.center, -1);
          const under = over.halfExtents.y - dot(from, over.up);
          return over.surface !== surface && under > 0 && under < 0.002 && Math.abs(dot(from, over.right)) <= over.halfExtents.x && Math.abs(dot(from, over.forward)) <= over.halfExtents.z;
        });
      };
      expect(missed.filter((slab) => !lapped(slab))).toHaveLength(0);
      // Each box stands, too, and a hit on its side is a hit on it by name.
      const { KartCollisionObserver } = await import("../src/game/collision/kart-collision-observer");
      let contact: ((result: unknown) => void) | null = null;
      const kart = new engine.Entity("kart");
      const observer = new KartCollisionObserver({ off: () => undefined, on: (_, listener) => (contact = listener as never) }, kart);
      const boxes = Array.from({ length: road.sliceCount }, (_, k) => road.slice(k).boxes).flat().filter(({ kind, model }) => kind !== "drawn" && !model);
      expect(boxes.length).toBeGreaterThan(40);
      // Nor does a neighbor that laps one stand in for it: the bodies hold as many boxes as the road has, the pipe's bars, solid before their model comes, among them.
      const held = bodies.reduce((sum, { collision }) => sum + (collision!.type === "compound" ? (collision!.shape as { getNumChildShapes(): number }).getNumChildShapes() : 1), 0);
      const bars = bodies.filter((body) => body.name.includes("-pipe-bar-"));
      expect(held).toBe(slabs.length + boxes.length + bars.length);
      for (const box of boxes) {
        const drivable = box.kind === "drivable";
        const top = along(box.center, box.up, box.halfExtents.y);
        const filter = { filterCollisionGroup: PHYSICS_GROUP.kart, filterCollisionMask: PHYSICS_MASK.kart };
        const met = app.systems.rigidbody!.raycastAll(along(top, box.up, 0.1) as pc.Vec3, along(top, box.up, -0.1) as pc.Vec3, filter).filter(({ hitFraction }) => Math.abs(hitFraction - 0.5) < 0.05);
        const names = met.map(({ entity, point }) => {
          observer.beginStep();
          contact!({ a: kart, b: entity, impulse: 1, normal: box.up, pointA: point, pointB: point });
          observer.endStep();
          const { otherEntityName } = observer.lastFrame!.contacts[0]!;
          if (otherEntityName === `course-${box.name}`) expect(entity.tags.has(drivable ? "drivable-surface" : "obstacle"), box.name).toBe(drivable || !box.tree);
          return otherEntityName;
        });
        // A bench's leg meets its seat, and a step the next, face to face: a hit there is on either.
        if (/bench-leg|steps/.test(box.name)) expect(names.filter((name) => !name.startsWith("course-back-road-ground-")), box.name).not.toHaveLength(0);
        else expect(names, box.name).toContain(`course-${box.name}`);
      }
      scene.destroy();
      expect(app.root.find((node) => node.name.startsWith("course-back-road"))).toHaveLength(0);
      const { center, up } = slabs[0]!;
      expect(app.systems.rigidbody!.raycastFirst(along(center, up, 2) as pc.Vec3, along(center, up, -2) as pc.Vec3, wheels)).toBeNull();
    });
  });

  test(`carries a wheel over the whole of ${name}, joined as a race joins it, as over its boxes apart: never let go, on the same surface, at the same height and tilt`, async () => {
    test.setTimeout(240_000);
    await withWorld(async ({ app, engine }) => {
      const { addCourseBackRoad } = await import("../src/game/course/course-back-road-scene");
      const { getDrivableTop, registerDrivableSurfaceSupportShape } = await import("../src/game/physics/drivable-surface-support");
      const { AmmoWheelSweep, requireAmmoDynamicsWorld } = await import("../src/game/runtime/ammo-wheel-sweep");
      const road = getBackRoad(document) ?? getRiverRoad(document)!;
      const slices = Array.from({ length: road.sliceCount }, (_, k) => road.slice(k));
      // All a wheel rides: its slabs, the ring's outside the fence, and its bridge, walks, jetty, and pipe.
      const ridden: BackRoadSlab[] = [
        ...slices.flatMap(({ slabs }) => slabs),
        ...road.ring.slices.flatMap(({ slabs }) => slabs),
        ...slices.flatMap(({ boxes }) => boxes).filter(({ kind, model }) => kind === "drivable" && !model),
      ];
      const wheel = new AmmoWheelSweep(requireAmmoDynamicsWorld(app as pc.Application), WHEEL.radius, WHEEL.halfWidth);
      const turned = ({ forward, right, up }: Pick<BackRoadSlab, "forward" | "right" | "up">) =>
        new engine.Quat().setFromMat4(Object.assign(new engine.Mat4(), { data: new Float32Array([right.x, right.y, right.z, 0, up.x, up.y, up.z, 0, forward.x, forward.y, forward.z, 0, 0, 0, 0, 1]) }));
      // On each, its middle and three places by its edges, each edge in turn, the wheel turned and leaned as a kart's may be.
      let seed = 7;
      const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      const places = ridden.flatMap((box) =>
        [0, 1, 2, 3].map((k) => {
          const edge = (random() < 0.5 ? -1 : 1) * (1 - random() * 0.02);
          const [x, z] = k === 0 ? [0, 0] : k % 2 ? [edge, random() * 2 - 1] : [random() * 2 - 1, edge];
          const on = along(along(along(box.center, box.right, box.halfExtents.x * x!), box.forward, box.halfExtents.z * z!), box.up, box.halfExtents.y);
          const from = along(on, box.up, WHEEL.radius + 0.03);
          const to = along(on, box.up, WHEEL.radius - 0.03);
          const lean = k === 0 ? 0 : 10;
          return {
            from: new engine.Vec3(from.x, from.y, from.z),
            to: new engine.Vec3(to.x, to.y, to.z),
            turn: turned(box).mul(new engine.Quat().setFromEulerAngles((random() - 0.5) * lean, k === 0 ? 0 : random() * 360, (random() - 0.5) * lean)),
          };
        }),
      );
      const surfaceOf = new Map<string, string>();
      const ride = () =>
        places.map(({ from, to, turn }) => {
          const hit = wheel.sweep(from, to, turn);
          const top = hit && getDrivableTop(hit.entity, hit.point);
          return hit && { fraction: hit.fraction, point: hit.point, surface: top && surfaceOf.get(top.surface), up: top?.up };
        });
      const material = () => new engine.StandardMaterial();
      const surfaceResolver = { addStandaloneSurface: (surface: string, { collision }: { collision: { surfaceMaterial?: { id: string } } }) => surfaceOf.set(surface, collision.surfaceMaterial!.id) } as never;
      const scene = addCourseBackRoad(app, document, {
        asphalt: material(),
        backRoadModels: () => Promise.reject(new Error("None here.")),
        fence: { mesh: material(), steel: material() },
        kit: () => ({ coat: material(), mineral: material() }),
        orchardGrass: material(),
        riverModels: () => Promise.reject(new Error("None here.")),
        surfaceResolver,
      })!;
      scene.start();
      for (let k = 0; k < 20_000 && !scene.trees; k++) scene.grow(20);
      // By the seams, where the box met is told from its neighbor: on each box, two places leaned
      // as above, moved so that what the wheel meets is a third of a millimeter inside its edge.
      for (const box of ridden) {
        for (const across of [true, false]) {
          const [axis, half, other, otherHalf] = across ? [box.right, box.halfExtents.x, box.forward, box.halfExtents.z] : [box.forward, box.halfExtents.z, box.right, box.halfExtents.x];
          const side = random() < 0.5 ? -1 : 1;
          const on = along(along(along(box.center, axis, side * half), other, otherHalf * (random() * 1.8 - 0.9)), box.up, box.halfExtents.y);
          const turn = turned(box).mul(new engine.Quat().setFromEulerAngles((random() - 0.5) * 10, random() * 360, (random() - 0.5) * 10));
          const [from, to] = [0.03, -0.03].map((over) => along(on, box.up, WHEEL.radius + over)).map(({ x, y, z }) => new engine.Vec3(x, y, z));
          for (let k = 0; k < 2; k++) {
            const met = wheel.sweep(from!, to!, turn);
            if (!met) break;
            const past = side * (dot(met.point, axis) - dot(box.center, axis)) - half;
            for (const end of [from!, to!]) end.add(along({ x: 0, y: 0, z: 0 }, axis, -side * (past + 0.0003)) as pc.Vec3);
          }
          places.push({ from: from!, to: to!, turn });
        }
      }
      // And along the edges where the ground changes, a surface lapping the next, a kart's wheel every centimeter across them.
      for (let s = road.slices[0]!.s[0] + 3; s < road.slices.at(-1)!.s[1] - 3; s += 1.1) {
        for (const edge of edges) {
          for (let t = edge - 0.05; t < edge + 0.05; t += 0.01) {
            for (const side of [-1, 1]) {
              const at = (s: number, over: number) => road.point(s, side * t, road.height(s, side * t) + over);
              const [here, ahead, above] = [at(s, 0), at(s + 0.01, 0), at(s, 1)];
              const forward = new engine.Vec3(ahead.x - here.x, ahead.y - here.y, ahead.z - here.z).normalize();
              const right = new engine.Vec3().cross(new engine.Vec3(above.x - here.x, above.y - here.y, above.z - here.z), forward).normalize();
              const up = new engine.Vec3().cross(forward, right);
              const [from, to] = [0.03, -0.03].map((over) => along(here, up, WHEEL.radius + over)).map(({ x, y, z }) => new engine.Vec3(x, y, z));
              places.push({ from: from!, to: to!, turn: turned({ forward, right, up }) });
            }
          }
        }
      }
      const together = ride();
      const materialOf = new Map(["asphalt", "concrete", "lawn", "meadow", "paving", "short-grass"].map((surface) => [surface, surfaceOf.get(`course-back-road-${surface}`)!]));
      scene.destroy();
      const root = new engine.Entity("apart");
      app.root.addChild(root);
      ridden.forEach((box, k) => {
        const { center, halfExtents, surface } = box;
        const entity = new engine.Entity(`apart-${k}`);
        entity.setPosition(center.x, center.y, center.z);
        entity.setRotation(turned(box));
        entity.addComponent("collision", { halfExtents: new engine.Vec3(halfExtents.x, halfExtents.y, halfExtents.z), type: "box" });
        entity.addComponent("rigidbody", { group: PHYSICS_GROUP.drivableSurface, mask: PHYSICS_MASK.drivableSurface, type: "static" });
        root.addChild(entity);
        const zero = { x: 0, y: 0, z: 0 };
        registerDrivableSurfaceSupportShape(entity, { angularOffset: zero, halfExtents, linearOffset: zero, shape: "box" });
        surfaceOf.set(entity.name, materialOf.get(surface)!);
      });
      const apart = ride();
      wheel.destroy();
      const counts = { differs: 0, gained: 0, lost: 0, lostAtPoint: 0, missed: 0, surface: 0, surfaceAtPoint: 0 };
      apart.forEach((was, k) => {
        const is = together[k];
        if (!was || !is) {
          if (Boolean(was) !== Boolean(is)) counts.missed += 1;
          return;
        }
        const samePoint = Math.hypot(was.point.x - is.point.x, was.point.y - is.point.y, was.point.z - is.point.z) < 1e-4;
        if (was.up && !is.up) counts[samePoint ? "lostAtPoint" : "lost"] += 1;
        if (!was.up && is.up) counts.gained += 1;
        if (was.up && is.up && was.surface !== is.surface) counts[samePoint ? "surfaceAtPoint" : "surface"] += 1;
        const tilt = was.up && is.up ? dot(was.up, is.up) < Math.cos(Math.PI / 360) : false;
        if (Math.abs(was.fraction - is.fraction) * 0.06 > 0.0002 || tilt) counts.differs += 1;
      });
      // At the point Ammo gives for the boxes apart too, the one met is told
      // (findJoinedPiece): never a carried wheel let go (`lostAtPoint`), and
      // hardly ever another surface (`surfaceAtPoint`): only within a few
      // centimeters of an edge where one slab laps another by a millimeter,
      // the point pressed under the upper one's top onto the covered one's.
      // The rest is Ammo's: where boxes are as near, its sweep comes to one or
      // the other, or to another point along the tread, by the order it tries
      // them in, so a few places are met only one way (`missed`, at the ground's outer edge), carried only
      // one way (`lost`), on the surface at the tread's other side (`surface`),
      // or at 0.2 mm or half a degree's difference (`differs`): each held at
      // twice what it is. A wheel is carried where it was not (`gained`) mostly
      // by the hair more a joined top allows: held a little over what it is.
      for (const [what, most] of Object.entries(limits)) expect(counts[what as keyof typeof counts], `${what} of ${places.length}`).toBeLessThanOrEqual(most);
    });
  });
}

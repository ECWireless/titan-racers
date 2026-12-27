import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { getHabitatLight, VILLAGE_EYE_GAIN } from "../src/game/enclosure/habitat-light";
import { type CourseDocument, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import {
  type Batcher,
  buildInSteps,
  buildRoad,
  buildWhole,
  countWaiting,
  COURSES,
  findUndrawable,
  getEntities,
  KEPT,
  KEPT_LAND,
  walk,
  withRace,
} from "./helpers/course-race";

// Set to stop a build at each of its thousands of steps, not at one of each kind (over an hour).
const EVERY_STEP = process.env.COURSE_WORLD_EVERY_STEP === "1";

for (const document of COURSES) {
  test(`builds ${document.name} a part at a time, and lets go of it`, async () => {
    test.setTimeout(120_000);
    const build = (upTo: "ground" | "park") =>
      withRace(({ app, kart, makeWorld, takeStock }) => {
        const world = makeWorld(document);
        const bare = takeStock();
        const waiting = countWaiting(app);
        // Nothing of it stands until it is asked for.
        expect(world.course.courseEntities.size).toBe(0);
        expect([world.doors, world.loose, world.backRoad, world.trees, world.surfaces]).toEqual([null, null, null, null, null]);
        expect(world.collisionEntityNames.size).toBe(0);

        const { exposure } = app.scene;
        if (upTo === "park") buildWhole(world, kart);
        else world.layGround();
        expect([...world.course.courseEntities.keys()]).toEqual(document.objects.map(({ id }) => id));
        // The road beyond its gate waits for a kart to near it.
        expect(world.backRoad?.road ?? null).toBeNull();
        expect(takeStock().textures.length).toBeGreaterThan(bare.textures.length);
        if (upTo === "park") {
          // A dusk course is exposed brighter than an application stands at first.
          expect(world.lookExposure).toBe(app.scene.exposure);
          expect(world.lookExposure).not.toBe(exposure);
          expect(world.kartAtlases === null).toBe(world.isUnderRoof === null);
          expect(world.grow(0)).toBe(true);
        }
        const entities = getEntities(app);

        world.destroy();
        // The textures every course draws with are the race's.
        const { textures: kept, ...left } = takeStock();
        const { textures: bareTextures, ...none } = bare;
        expect(left).toEqual(none);
        expect(kept.filter((name) => !bareTextures.includes(name))).toEqual(KEPT);
        expect(countWaiting(app)).toBe(waiting);
        // A second goodbye does nothing.
        world.destroy();
        expect(takeStock()).toEqual({ ...left, textures: kept });
        return entities;
      });

    const whole = await build("park");
    expect(await build("park")).toEqual(whole);
    const ground = await build("ground");
    expect(ground.solids.length).toBeGreaterThan(document.objects.length / 2);
    // Its trees stand in the park, not on the ground alone.
    expect(whole.names.length).toBeGreaterThan(ground.names.length);
  });

  test(`${document.name} stands whole from the start with no loading screen`, async () => {
    test.setTimeout(120_000);
    await withRace(({ kart, makeWorld, takeStock }) => {
      const bare = takeStock();
      const world = makeWorld(document);
      world.layGround();
      world.light(kart);
      world.surround(kart);
      expect(world.grow(0)).toBe(true);
      world.destroy();
      expect(takeStock()).toEqual({ ...bare, textures: [...bare.textures, ...KEPT].sort() });
    }, { parkLater: false });
  });

  test(`${document.name}'s road and pipe go with it`, async () => {
    test.setTimeout(120_000);
    await withRace(async ({ app, dropPipe, getPipe, kart, makeWorld, share, takeStock }) => {
      const world = makeWorld(document);
      const bare = takeStock();
      buildWhole(world, kart);
      await buildRoad(world);
      expect(takeStock().textures.filter((name) => name === KEPT_LAND)).toHaveLength(1);
      const pipe = getPipe();
      const { frame } = pipe;
      // Dark, with a kart and the camera well in.
      const at = (z: number) => ({ x: frame!.origin.x + frame!.forward.x * z, y: frame!.origin.y + frame!.forward.y * z, z: frame!.origin.z + frame!.forward.z * z });
      expect(pipe.setKart(at(20))).toBe(true);
      kart.camera.setPosition(at(18).x, at(18).y, at(18).z);
      kart.entity.setPosition(at(20).x, at(20).y, at(20).z);
      for (let frames = 0; frames < 200; frames++) pipe.update(0.016, kart.entity.getPosition(), kart.camera.getPosition().clone().set(0, 0, 0));
      expect(share[0]).toBeLessThan(0.5);
      // The race's own, it outlasts the course.
      pipe.leaveMouth();
      world.destroy();
      expect(app.root.findByName("course-pipe-sections")).not.toBeNull();
      expect(pipe.holdKart(at(21))).toBe(true);
      dropPipe();
      expect(takeStock()).toEqual({ ...bare, textures: [...bare.textures, ...KEPT, KEPT_LAND].sort() });
    });
  });

  test(`${document.name} is made in the same order at once as in steps`, async () => {
    test.setTimeout(120_000);
    const build = (inSteps: boolean) =>
      withRace(({ getBodies, kart, makeWorld, takeStock }) => {
        const world = makeWorld(document);
        if (!inSteps) buildWhole(world, kart);
        else {
          walk(buildInSteps(world, kart), () => {
            // A loose thing may be knocked between any two steps, and heard.
            const { loose, sounds } = world;
            if (loose && sounds.looseSounds.length !== loose.ids().length) throw new Error("A loose thing has no sound yet.");
          });
        }
        const made = { bodies: getBodies(), entities: takeStock().entities };
        world.destroy();
        return made;
      }, { pictures: true });
    const atOnce = await build(false);
    expect(atOnce.bodies.length).toBeGreaterThan(3000);
    expect(await build(true)).toEqual(atOnce);
  });

  test(`${document.name}, let go of at any step, leaves nothing`, async () => {
    test.setTimeout(EVERY_STEP ? 7_200_000 : 300_000);
    await withRace(({ kart, makeWorld, takeStock }) => {
      const bare = { ...takeStock(), textures: [] };
      /** The names of all the steps of a piece of work. */
      const nameSteps = (steps: Generator<string, void>) => [...steps];
      const build = () => {
        const world = makeWorld(document);
        const names = nameSteps(buildInSteps(world, kart));
        return { drops: nameSteps(world.dropSteps()), names, world };
      };
      // The first build also works out what later ones find kept.
      build().world.destroy();
      const { drops, names, world: last } = build();
      last.destroy();
      const { textures } = takeStock();
      /** Where to stop: each step, or the first two and the last of each run of one name, whose others are the same work again. */
      const getStops = (all: string[]) => all.flatMap((name, at) => (EVERY_STEP || name !== all[at - 1] || name !== all[at - 2] || name !== all[at + 1] ? [at] : []));
      const expectNothing = (where: string) => {
        const left = takeStock();
        if (JSON.stringify({ ...left, textures: [] }) !== JSON.stringify(bare)) expect({ ...left, textures: [] }, where).toEqual(bare);
        // The kept textures alone, as many as after a whole build.
        if (left.textures.join() !== textures.join()) expect(left.textures, where).toEqual(textures);
      };
      for (const at of getStops(names)) {
        const world = makeWorld(document);
        const building = buildInSteps(world, kart);
        // Stopped with the step at `at` named, and not done.
        for (let step = 0; step <= at; step++) building.next();
        building.return();
        world.destroy();
        expectNothing(`stopped at step ${at}, ${names[at]}`);
      }
      // And its drop let go of too, with the rest left to `destroy`.
      for (const at of getStops(drops)) {
        const world = makeWorld(document);
        walk(buildInSteps(world, kart));
        const dropping = world.dropSteps();
        for (let step = 0; step <= at; step++) dropping.next();
        dropping.return();
        world.destroy();
        expectNothing(`drop stopped at step ${at}, ${drops[at]}`);
      }
    }, { pictures: true, view: true });
  });
}

test("a course has a back road only where its habitat is given one", async () => {
  test.setTimeout(120_000);
  await withRace(async ({ kart, makeWorld }) => {
    const { hasBackRoad } = await import("../src/game/course/course-world");
    for (const open of ["1", ""]) {
      process.env.NEXT_PUBLIC_RIVER_ROAD = open;
      for (const document of COURSES) {
        const world = makeWorld(document);
        buildWhole(world, kart);
        expect(Boolean(world.backRoad)).toBe(hasBackRoad(document));
        expect(hasBackRoad(document)).toBe(open === "1" || document === LONGERON_CROSSING_DOCUMENT);
        world.destroy();
      }
    }
  });
});

test("a part that fails to go stops nothing after it", async () => {
  test.setTimeout(120_000);
  await withRace(({ kart, makeWorld, takeStock }) => {
    const bare = takeStock();
    const world = makeWorld(COURSES[0]!);
    buildWhole(world, kart);
    const sound = world.doors!.destroy.bind(world.doors);
    let tries = 0;
    world.doors!.destroy = () => {
      tries += 1;
      sound();
      throw new Error("stuck");
    };
    expect(() => walk(world.dropSteps())).toThrow("stuck");
    // As the race's end lets go of what is left.
    world.destroy();
    expect(tries).toBe(1);
    expect(takeStock()).toEqual({ ...bare, textures: [...bare.textures, ...KEPT].sort() });
  });
});

test("a part that first fails to go as the race ends is told of, and stops nothing after it", async () => {
  test.setTimeout(120_000);
  await withRace(({ kart, makeWorld, takeStock }) => {
    const bare = takeStock();
    const world = makeWorld(COURSES[0]!);
    buildWhole(world, kart);
    const sound = world.doors!.destroy.bind(world.doors);
    world.doors!.destroy = () => {
      sound();
      throw new Error("stuck");
    };
    const told: unknown[][] = [];
    const tell = console.error;
    console.error = (...said: unknown[]) => told.push(said);
    try {
      world.destroy();
    } finally {
      console.error = tell;
    }
    expect(told.map(([, error]) => (error as Error).message)).toEqual(["stuck"]);
    expect(takeStock()).toEqual({ ...bare, textures: [...bare.textures, ...KEPT].sort() });
  });
});

test("a course changed for the other, and back, stands as it was first built", async () => {
  test.setTimeout(300_000);
  await withRace(async ({ app, dropPipe, getPipe, kart, makeWorld, takeStock }) => {
    const batcher = app.batcher as unknown as Batcher;
    const suns = () => app.root.find((node) => Boolean((node as pc.Entity).light?.type === "directional"), undefined as never).length;
    const copy = () => batcher._batchList.find(({ dynamic, batchGroupId }) => dynamic && batchGroupId === kart.batchGroupId)!.meshInstance.material as pc.StandardMaterial;
    const paint = kart.finishes.get("paint")!;
    const kartLight = (material: pc.StandardMaterial) => ({ ambient: material.ambient.toString(false), atlas: material.envAtlas?.name ?? null, reflectivity: material.reflectivity });
    /** All of it, with the kart where it is, but for the order things were made in. */
    const stand = () => {
      world.lightKart();
      const stock = takeStock();
      expect(stock.textures.filter((name) => name === KEPT_LAND).length).toBeLessThanOrEqual(1);
      return { ...stock, textures: stock.textures.filter((name) => name !== KEPT_LAND), atlas: app.scene.envAtlas?.name, copy: kartLight(copy()), entities: [...(stock.entities as string[])].sort(), exposure: app.scene.exposure, paint: kartLight(paint), sky: app.scene.skyboxIntensity, suns: suns() };
    };
    let world = makeWorld(COURSES[0]!);
    buildWhole(world, kart);
    const first = stand();
    const stands = new Map([[COURSES[0]!, first]]);

    for (let change = 1; change <= 4; change++) {
      // The road and the pipe stand too, as when a kart has driven there.
      if (change > 2) {
        await buildRoad(world);
        getPipe().leaveMouth();
      }
      const before = world;
      const { exposure } = app.scene;
      let steps = 0;
      const look = () => {
        steps += 1;
        // The engine finds no batch group to merge anew on the next frame.
        if (batcher._dirtyGroups.length > 0) throw new Error(`Step ${steps} left a batch group to the engine.`);
        // And a frame drawn now draws only what still stands.
        if (steps % 5 === 0) expect(findUndrawable(app), `step ${steps} of change ${change}`).toEqual([]);
      };
      const { lookExposure } = before;
      walk(before.dropSteps(), () => {
        look();
        // Nothing of it is read once it begins to go.
        expect([before.backRoad, before.doors, before.loose, before.surfaces, before.trees]).toEqual([null, null, null, null, null]);
        if (steps % 100 === 0) expect(suns()).toBe(before.lights.size);
      });
      // The race's, it is not the course's to take away.
      expect(app.root.findByName("course-pipe-sections") !== null).toBe(change > 2);
      dropPipe();
      expect(app.scene.exposure).toBe(exposure);
      const document = COURSES[change % 2]!;
      world = makeWorld(document, before.lightNow);
      expect(world.lookExposure).toBe(lookExposure);
      // As the race has it now, its eyes used to the pipe's dark.
      app.scene.exposure = 20;
      walk(buildInSteps(world, kart), look);
      expect(app.scene.exposure, "the race's to change, as its eyes do").toBe(20);
      app.scene.exposure = world.lookExposure;
      expect(steps).toBeGreaterThan(1000);
      expect(before.lights.size).toBe(0);
      const now = stand();
      if (!stands.has(document)) stands.set(document, now);
      expect(now, `after ${change}`).toEqual(stands.get(document));
    }
    // The kart's copies are lit as its finishes are, on each course.
    for (const { copy: drawn, paint: made } of stands.values()) expect(drawn).toEqual(made);
    world.destroy();
    expect(kartLight(paint)).toEqual({ ambient: "#ffffff", atlas: null, reflectivity: 1 });
    expect(suns()).toBe(0);
  }, { pictures: true });
});

test("one pipe carried from course to course and back is the same pipe, open to its stop, at each course's own mouth", async () => {
  test.setTimeout(300_000);
  await withRace(async ({ app, getPipe, kart, makeWorld }) => {
    const { fromPipe, PIPE_INSIDE, pipeEnd } = await import("../src/game/course/course-pipe");
    const { PHYSICS_GROUP, PHYSICS_MASK } = await import("../src/game/physics/collision-groups");
    const named = (name: string) => app.root.find((node) => node.name === name, undefined as never) as pc.Entity[];
    const kinds = {
      kart: { filterCollisionGroup: PHYSICS_GROUP.kart, filterCollisionMask: PHYSICS_MASK.kart },
      wheel: { filterCollisionGroup: PHYSICS_GROUP.wheelProbe, filterCollisionMask: PHYSICS_MASK.wheelSupport },
    };
    const pipe = getPipe();
    const at = (x: number, y: number, z: number) => fromPipe(pipe.frame!, x, y, z) as pc.Vec3;
    const hit = (from: pc.Vec3, to: pc.Vec3, by: keyof typeof kinds = "kart") => app.systems.rigidbody!.raycastFirst(from, to, kinds[by])?.entity.name ?? null;
    /** With a kart in it: nothing in the bore from the ring to the stop, and a bed all the way. */
    const expectOpen = (when: string) => {
      const end = pipeEnd(pipe.sections);
      for (const [x, y] of [[0, -0.4], [-0.25, -0.35], [0.25, -0.35], [0, 0.4]] as const) {
        // In short lengths: one of a hundred meters finds a bed it passes 10 cm over.
        let met: string | null = null;
        let z = 0.2;
        for (; !met && z < end; z += 6) met = hit(at(x, y, z), at(x, y, Math.min(z + 6, end)));
        expect([met, z > end - PIPE_INSIDE.stop], `${when}: ${x}, ${y}`).toEqual(["course-pipe-stop", true]);
      }
      for (let z = 0.3; z < end - PIPE_INSIDE.stop; z += 1.3) expect(hit(at(0.1, -0.4, z), at(0.1, -0.6, z), "wheel"), `${when}: ${z}`).toBe("course-pipe-bed");
    };

    let world = makeWorld(COURSES[0]!);
    buildWhole(world, kart);
    await buildRoad(world);
    const drawn = named("course-pipe-sections")[0]!;
    for (let change = 0; change <= 3; change++) {
      const when = `${change} changes`;
      if (change > 0) {
        const before = world;
        // Every other change runs late, and the pipe is lengthened under the kart.
        const sections = change % 2 ? PIPE_INSIDE.sections : 45;
        pipe.leaveMouth();
        walk(before.dropSteps());
        pipe.setSections(sections);
        expectOpen(`${when}, between`);
        world = makeWorld(COURSES[change % 2]!, before.lightNow);
        walk(buildInSteps(world, kart));
        await buildRoad(world);
        // The road that is there already lays no other.
        expect(pipe.frame).not.toBe(world.backRoad!.mouth!.frame);
        pipe.turn(world.backRoad!.mouth!);
        expect(pipe.sections).toBe(sections);
      }
      const { frame, shell } = world.backRoad!.mouth!;
      expect(pipe.frame).toBe(frame);
      expect(named("course-pipe-sections"), when).toEqual([drawn]);
      expect(named("course-pipe-solids"), when).toHaveLength(1);
      expect(named(shell.name), when).toEqual([shell]);
      if (change === 0) expect(pipe.setKart(at(0, -0.44, 31))).toBe(true);
      expect(shell.enabled).toBe(false);
      expectOpen(when);
      // Lengthened there too, and put back.
      const { sections } = pipe;
      for (const count of [45, 25, sections]) {
        pipe.setSections(count);
        expectOpen(`${when}, ${count} sections`);
      }
      // Out by its mouth: the course's own solids stand again, and the inside's do not.
      expect(pipe.setKart(at(0, -0.44, -8))).toBe(false);
      expect([shell.enabled, named("course-pipe-solids")[0]!.enabled], when).toEqual([true, false]);
      expect(hit(at(0, -0.35, 0.6), at(0, -0.35, pipeEnd())) ?? "").not.toMatch(/^course-pipe-/);
      expect(hit(at(0.1, -0.4, 45), at(0.1, -0.6, 45), "wheel") ?? "").not.toMatch(/^course-pipe-/);
      // And in again, for the next.
      expect(pipe.setKart(at(0, -0.44, 31))).toBe(true);
      expect([shell.enabled, named("course-pipe-solids")[0]!.enabled], when).toEqual([false, true]);
    }
    world.destroy();
  });
});

test("the view of the habitat about a course goes with it", async () => {
  test.setTimeout(300_000);
  await withRace(({ app, kart, makeWorld, takeStock }) => {
    let world = makeWorld(COURSES[1]!);
    const bare = takeStock();
    buildWhole(world, kart);
    // Its detail follows the first frame.
    expect(app.root.findByName("island-three-falls")).toBeNull();
    app.fire("postrender");
    expect(app.root.findByName("island-three-falls")).not.toBeNull();
    const first = takeStock();
    for (let change = 1; change <= 2; change++) {
      const before = world;
      walk(before.dropSteps());
      world = makeWorld(COURSES[(change + 1) % 2]!, before.lightNow);
      walk(buildInSteps(world, kart));
      expect(app.root.findByName("island-three-falls")).not.toBeNull();
    }
    app.fire("postrender");
    const again = takeStock();
    const sorted = (stock: Record<string, unknown>) => ({ ...stock, entities: [...(stock.entities as string[])].sort() });
    expect(sorted(again)).toEqual(sorted(first));
    world.destroy();
    expect(takeStock()).toEqual({ ...bare, textures: [...bare.textures, ...KEPT, KEPT_LAND].sort() });
  }, { view: true });
});

test("a course's sounds, water, and eyes are its own", async () => {
  test.setTimeout(120_000);
  await withRace(async ({ app, kart, makeWorld }) => {
    const [village, park] = COURSES as [CourseDocument, CourseDocument];
    const world = makeWorld(village);
    buildWhole(world, kart);
    expect(world.sounds.looseSounds).toHaveLength(world.loose!.ids().length);
    // By day a village's eyes have nothing to adjust to.
    expect(world.adjustEyes(kart.entity.getPosition())).toBe(1);
    walk(world.dropSteps());
    expect(world.sounds.looseSounds).toHaveLength(0);
    expect(world.adjustEyes(kart.entity.getPosition())).toBe(1);
    const other = makeWorld(park, world.lightNow);
    buildWhole(other, kart);
    expect(other.sounds.courseLooks.size).toBeGreaterThan(0);
    await buildRoad(other);
    // Out on the river road at dusk they open, near its path alone.
    const { road } = other.backRoad!;
    if (road?.kind !== "river") throw new Error("Falls View Park's road is the river's");
    const far = road.point(road.toRoad(road.pipe.inside.origin).s - 20, 0, 0);
    const out = app.root.getPosition().clone().set(far.x, far.y, far.z);
    expect(other.adjustEyes(out)).toBeGreaterThan(1);
    expect(other.lookExposure).toBeGreaterThan(0);
    // The park itself is lit by its own lamps, and needs no more.
    expect(other.adjustEyes(app.root.getPosition())).toBe(1);
    other.destroy();
    // The village driven in to at the park's dusk has none: eyes open all over it.
    const { mirrorAngle } = park.enclosure!;
    const dusk = makeWorld({ ...village, enclosure: { ...village.enclosure!, mirrorAngle } });
    buildWhole(dusk, kart);
    expect(dusk.adjustEyes(app.root.getPosition())).toBeCloseTo(VILLAGE_EYE_GAIN, 9);
    dusk.destroy();
  });
});

test("a course's indoor lamps are brightened by what its exposure leaves, and by day light nothing outside", async () => {
  test.setTimeout(120_000);
  await withRace(({ makeWorld }) => {
    const [village, park] = COURSES as [CourseDocument, CourseDocument];
    const at = (document: CourseDocument, { enclosure }: CourseDocument): CourseDocument =>
      ({ ...document, enclosure: { ...document.enclosure!, mirrorAngle: enclosure!.mirrorAngle } });
    /** Each indoor lamp as its race has it: its lens's glow, its light's color, and whether that reaches outdoors. */
    const getLamps = (document: CourseDocument) => {
      const world = makeWorld(document);
      world.layGround();
      const lamps = document.objects.flatMap(({ id, lamp }) => {
        if (lamp !== "household" && lamp !== "tunnel" && lamp !== "work") return [];
        const entity = world.course.courseEntities.get(id)!;
        const { affectDynamic, color } = (entity.findByName(`${id}-light`) as pc.Entity).light!;
        const lens = (entity.findByName(`${id}-lens`) as pc.Entity).render!.meshInstances[0]!.material as pc.StandardMaterial;
        return [{ affectDynamic, color: [color.r, color.g, color.b], glow: lens.emissiveIntensity }];
      });
      world.destroy();
      return lamps;
    };

    const houseByDay = getLamps(village);
    const houseAtDusk = getLamps(at(village, park));
    expect(houseByDay.length).toBeGreaterThan(0);
    const { adaptation } = getHabitatLight(at(village, park).enclosure!);
    houseByDay.forEach(({ affectDynamic, glow }, i) => {
      expect(affectDynamic).toBe(false);
      expect(houseAtDusk[i]!.affectDynamic).toBe(false);
      // The two together are what the exposure and its lamps' own brightening make of them.
      expect((houseAtDusk[i]!.glow * adaptation * VILLAGE_EYE_GAIN) / glow).toBeCloseTo(1, 6);
    });

    const tunnelAtDusk = getLamps(park);
    const tunnelByDay = getLamps(at(park, village));
    expect(tunnelAtDusk).toHaveLength(22);
    tunnelAtDusk.forEach(({ affectDynamic, glow }, i) => {
      expect(affectDynamic).toBe(true);
      expect(tunnelByDay[i]!.affectDynamic).toBe(false);
      expect(tunnelByDay[i]!.glow / glow).toBeCloseTo(48, 6);
    });
    // Whatever its checkpoints put its exposure at: without this one, under 48.
    expect(getLamps({ ...park, checkpoints: park.checkpoints.filter((_, i) => i !== 2) })).toEqual(tunnelAtDusk);
  });
});

test("an orchard's far trees take the light outside once, and leave its brightening to the exposure", async () => {
  await withRace(async ({ app }) => {
    const [village, park] = COURSES as [CourseDocument, CourseDocument];
    const { Texture } = await import("playcanvas");
    const { createOrchardCardFinish } = await import("../src/game/course/course-orchard-scene");
    const image = new Texture(app.graphicsDevice, { height: 4, width: 4 });
    for (const { enclosure } of [village, park]) {
      const document = { ...village, enclosure: { ...village.enclosure!, mirrorAngle: enclosure!.mirrorAngle } };
      const { adaptation, fill } = getHabitatLight(document.enclosure);
      expect(adaptation).toBe(enclosure === village.enclosure ? 1 : 64);
      const finish = createOrchardCardFinish(document, image, image);
      expect((finish.getParameter("courseOrchardFill") as unknown as { data: number[] }).data).toEqual([fill.r, fill.g, fill.b]);
      finish.destroy();
    }
    image.destroy();
  });
});

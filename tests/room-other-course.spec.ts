import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import type { CourseDocument } from "../src/game/course/course-document";
import type { Vector3 } from "../src/game/enclosure/island-three";
import { takeOutBodies } from "../src/game/physics/held-bodies";
import { PageThings } from "../src/game/room/page-things";
import { createRoomDoorsAway, dueRoomDoorOpenings } from "../src/game/room/room-doors";
import { createRoomLooseThings, type LooseRival } from "../src/game/room/room-loose-things";
import { RoomThings } from "../src/game/room/room-things";
import { finishSteps } from "../src/game/runtime/frame-jobs";
import { buildWhole, COURSES, type Setting, withRace, type World } from "./helpers/course-race";

// What a room carries while a page's kart leaves the room's course for the
// other one and comes back: its loose things, its rivals' boxes, and its
// doors, on both courses as a race builds them, in the vendored Ammo's world.

const STEP = 1 / 120;
const NOW = 1_800_000_000_000;
const MATERIAL = { friction: 0.5, restitution: 0.1 };
const looseOf = (course: CourseDocument) => course.objects.filter(({ loose }) => loose);
const stepWorld = (app: pc.Application) => (app.systems.rigidbody!.dynamicsWorld as unknown as { stepSimulation(seconds: number, most: number, each: number): void }).stepSimulation(STEP, 1, STEP);
const apart = (a: { x: number; y: number; z: number }, [x, y, z]: readonly number[]) => Math.hypot(a.x - x!, a.y - y!, a.z - z!);

function createRival(): LooseRival {
  return {
    contact: { halfExtents: { x: 0.19, y: 0.08, z: 0.23 } },
    drawn: { fresh: false, position: { x: 0, y: 0, z: 0 }, rotation: { w: 1, x: 0, y: 0, z: 0 }, shown: false },
    heard: { velocity: { x: 0, y: 0, z: 0 } },
  };
}

type Body = { getWorldTransform(): { getRotation(): Record<"w" | "x" | "y" | "z", () => number> } };

/** One page's things, and what a race does with them each step. */
function openPage({ app, getBodies, kart, makeWorld }: Setting, home: CourseDocument) {
  const book = new PageThings(() => "p1");
  const rival = createRival();
  const numbers = looseOf(home).map(({ id }) => id);
  const things = createRoomLooseThings({ book, numbers, rivalMaterial: MATERIAL, rivals: [rival], shownUs: () => null });
  let world: World;
  return {
    book,
    getBodies,
    numbers,
    rival,
    things,
    get world() {
      return world;
    },
    build(course: CourseDocument) {
      world = makeWorld(course);
      buildWhole(world, kart);
      things.bind(world.loose, course === home);
    },
    /** As the race takes a course away (buildAcross). */
    leave() {
      things.leave();
      finishSteps(takeOutBodies(app.root, null));
      world.destroy();
    },
    step(count = 1) {
      for (let k = 0; k < count; k++) {
        things.beforeStep();
        things.beginTaking(true, false);
        world.loose!.beforeStep();
        stepWorld(app);
        world.loose!.afterStep(STEP, things.woke);
        things.afterStep();
      }
    },
  };
}

for (const home of COURSES) {
  const far = COURSES.find((course) => course !== home)!;

  test(`${home.courseId}: its loose things come to rest as a page leaves, are kept while it is away, and are put right when it is back`, async () => {
    test.setTimeout(240_000);
    await withRace((setting) => {
      const page = openPage(setting, home);
      const { book, numbers, rival, things } = page;
      const starts = looseOf(home).map(({ transform: { position: at } }): [number, number, number] => [at.x, at.y, at.z]);
      const room = new RoomThings();
      page.build(home);
      page.step(5);
      expect(things.report()).toBeUndefined();

      // One this page's kart threw, high enough still to be falling; it takes it by the step.
      const [mine, handed, theirs, seen] = [0, 1, 2, 3];
      const { position, rotation } = page.world.loose!.getPose(numbers[mine]!)!;
      page.world.loose!.setPose(numbers[mine]!, { position: { ...position, y: position.y + 1 }, rotation: { ...rotation } }, { x: 0.5, y: 1, z: 0 }, { x: 0, y: 0, z: 0 });
      page.step(3);
      expect([...book.mine]).toEqual([mine]);
      const flying = things.report()!;
      expect(flying).toHaveLength(1);
      expect(flying[0]!.v).toBeDefined();
      const at = (t: number) => ({ p: flying[0]!.p, t });
      expect(room.report("p1", at(1_000_000), flying, starts, NOW).relay).toHaveLength(1);

      // The rival's box stands where it is drawn.
      rival.drawn.shown = rival.drawn.fresh = true;
      rival.drawn.position = { x: starts[0]![0], y: starts[0]![1] + 4, z: starts[0]![2] };
      const without = page.getBodies().length;
      page.step();
      expect(page.getBodies().length).toBe(without + 1);

      // Leaving, it is at rest where it was, before anything it could fall on goes; the box goes too.
      const left = page.world.loose!.getPose(numbers[mine]!)!.position;
      const where = { x: left.x, y: left.y, z: left.z };
      page.leave();
      expect(page.getBodies()).toEqual([]);
      const last = things.report()!;
      expect(last).toHaveLength(1);
      expect(last[0]!.v).toBeUndefined();
      expect(apart(where, last[0]!.p)).toBeLessThan(0.001);
      const answered = room.report("p1", at(1_100_000), last, starts, NOW + 100);
      expect([answered.relay.length, answered.answers.length, room.list()[0]!.by]).toEqual([1, 0, null]);
      // Said once.
      expect(things.report()).toBeUndefined();

      // In the other course its own things are this page's alone, though their numbers are the same.
      page.build(far);
      const { version } = book;
      const own = looseOf(far)[0]!;
      const stood = page.world.loose!.getPose(own.id)!;
      page.world.loose!.setPose(own.id, { position: { ...stood.position, y: stood.position.y + 0.5 }, rotation: { ...stood.rotation } }, { x: 0.4, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
      page.step(10);
      expect([book.version, things.report()]).toEqual([version, undefined]);
      // A rival there too knocks them here as it does on its own page.
      const other = looseOf(far)[1]!;
      const target = page.world.loose!.getPose(other.id)!.position;
      const was = { x: target.x, y: target.y, z: target.z };
      rival.drawn.shown = true;
      rival.heard.velocity = { x: 3, y: 0, z: 0 };
      for (let k = 0; k < 40; k++) {
        rival.drawn.position = { x: was.x - 0.6 + (3 * k) / 120, y: was.y + 0.02, z: was.z };
        rival.drawn.fresh = true;
        page.step();
      }
      const now = page.world.loose!.getPose(other.id)!.position;
      expect(Math.hypot(now.x - was.x, now.z - was.z)).toBeGreaterThan(0.05);

      // Meanwhile the room speaks of home's: one handed to this page, which it says nothing of; one a rival leaves elsewhere; one a rival still moves.
      const shifted = (i: number, by: number): [number, number, number] => [starts[i]![0] + by, starts[i]![1] + 0.3, starts[i]![2]];
      const upright: [number, number, number, number] = [0, 0, 0, 1];
      book.records([{ by: "p1", i: handed, n: 4, p: shifted(handed, 0.4), q: upright, t: 2_000_000, v: [1, 0, 0], w: [0, 0, 0] }]);
      expect(things.report()).toBeUndefined();
      book.records([{ by: null, i: handed, n: 4, p: shifted(handed, 0.4), q: upright, t: 2_000_000 }]);
      book.relayed("p2", 2_000_000, [{ i: theirs, n: 1, p: shifted(theirs, 1), q: upright, v: [0, 0, 0], w: [0, 0, 0] }]);
      book.records([{ by: null, i: seen, n: 2, p: shifted(seen, 0.7), q: upright, t: 2_000_000 }]);
      page.step(3);

      // Back home: each where the book has it, whoever moved it, and the rest as authored.
      rival.drawn.shown = false;
      page.leave();
      page.build(home);
      page.step();
      const posed = (i: number) => page.world.loose!.getPose(numbers[i]!)!.position;
      expect(apart(posed(mine), last[0]!.p)).toBeLessThan(0.01);
      expect(apart(posed(handed), shifted(handed, 0.4))).toBeLessThan(0.01);
      expect(apart(posed(theirs), shifted(theirs, 1))).toBeLessThan(0.01);
      expect(apart(posed(seen), shifted(seen, 0.7))).toBeLessThan(0.01);
      expect(apart(posed(4), starts[4]!)).toBeLessThan(0.05);
      const roles = numbers.map((id) => page.world.loose!.role(page.world.loose!.ids().indexOf(id)));
      expect(roles.filter((role) => role === "theirs")).toHaveLength(1);
      expect(book.mine.size).toBe(0);
      // And it takes them again.
      const again = page.world.loose!.getPose(numbers[4]!)!;
      page.world.loose!.setPose(numbers[4]!, { position: { ...again.position }, rotation: { ...again.rotation } }, { x: 1, y: 0.5, z: 0 }, { x: 0, y: 0, z: 0 });
      page.step(2);
      expect([...book.mine]).toContain(4);
      things.destroy();
      page.world.destroy();
      setting.dropPipe();
    });
  });

  test(`${home.courseId}: its open doors stand open again when a page is back, its own openings too, each the way it swung`, async () => {
    test.setTimeout(240_000);
    const { Quat: quat, Vec3: vec } = await import("playcanvas");
    await withRace(({ app, dropPipe, kart, makeWorld }) => {
      const ids = home.objects.filter(({ door }) => door).map(({ id }) => id);
      const build = (course: CourseDocument) => {
        const world = makeWorld(course);
        buildWhole(world, kart);
        return world;
      };
      type Turn = { w: number; x: number; y: number; z: number };
      const leaf = (world: World, id: string): Turn => {
        let turn = { w: 1, x: 0, y: 0, z: 0 };
        app.root.forEach((node) => {
          // As Bullet has it: nothing here moves the drawing to it.
          const body = node.name === id && ((node as pc.Entity).rigidbody?.body as Body | undefined);
          if (!body) return;
          const q = body.getWorldTransform().getRotation();
          turn = { w: q.w(), x: q.x(), y: q.y(), z: q.z() };
        });
        return turn;
      };
      const step = (world: World, count: number) => {
        const events = [];
        for (let k = 0; k < count; k++) {
          world.doors!.beforeStep();
          stepWorld(app);
          events.push(...world.doors!.step(STEP));
        }
        return events;
      };
      const opened = new Set(ids);
      const away = createRoomDoorsAway<Vector3>();
      let world = build(home);
      step(world, 5);
      const shut = new Map(ids.map((id) => [id, leaf(world, id)]));
      // Swung open as karts would, all but one: of those that swing both ways, from one side and then from the other.
      const later = ids.at(-1)!;
      const sides = new Map(ids.map((id, k) => [id, k % 2 === 0 ? 1 : -1] as const));
      const swing = (id: string, how: number | null) => {
        const door = home.objects.find((object) => object.id === id)!;
        const { x, y, z } = door.transform.position;
        // From well in front of its opening face, or behind it.
        const front = new quat().setFromEulerAngles(door.transform.rotation.x, door.transform.rotation.y, door.transform.rotation.z).transformVector(new vec(0, 0, (door.door!.opens === "front" ? 1 : -1) * -3 * sides.get(id)!));
        const from = { x: x + front.x, y: y + front.y, z: z + front.z };
        world.doors!.open(id, how, from);
        return from;
      };
      for (const id of ids) if (id !== later) swing(id, 2);
      step(world, 240);
      const stood = new Map(ids.map((id) => [id, leaf(world, id)]));
      if (ids.length > 1) away.leave(world.doors!.ways());
      const from = swing(later, 2);
      step(world, 240);
      if (ids.length === 1) away.leave(world.doors!.ways());
      stood.set(later, leaf(world, later));
      world.destroy();
      world = build(far);
      // None of home's is among the other course's.
      away.reopen(world.doors, opened);
      expect(step(world, 3).filter(({ kind }) => kind === "opened")).toEqual([]);
      world.destroy();
      world = build(home);
      // The last was opened by another while this page was away: heard then, and by the room's records.
      const t = 5_000_000;
      const records = [{ by: "p1", door: ids[0]!, t, w: 1 }, { by: "p2", door: later, t, w: 1 }];
      away.hear(records, t + 200_000, (id, at) => (id === "p2" && at === t ? from : null));
      // Long after, its opener is heard of no more.
      away.hear(records, t + 50_000_000, () => ({ x: 0, y: 0, z: 0 }));
      const mine = new Set(ids.length > 1 ? ids.filter((id) => id !== later) : ids);
      away.reopen(world.doors, mine);
      // Its own never comes by the records; the other's does, long past, so at rest.
      const due = dueRoomDoorOpenings(records, { applied: mine, nowUs: 60_000_000, shownUs: (id) => (id === "p1" ? undefined : null) });
      expect(due.map(({ door, swing }) => [door, swing])).toEqual(ids.length > 1 ? [[later, null]] : []);
      for (const { door } of due) world.doors!.open(door, null, away.openedFrom(door));
      // At rest: nothing to hear, and nothing told to the room again.
      expect(step(world, 10).filter(({ kind }) => kind === "opened")).toEqual([]);
      const between = (a: Turn, b: Turn) => 2 * Math.acos(Math.min(1, Math.abs(a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z)));
      for (const id of ids) {
        const now = leaf(world, id);
        expect(between(now, shut.get(id)!), id).toBeGreaterThan(0.7);
        // On the side it was: the other is three times as far.
        expect(between(now, stood.get(id)!), id).toBeLessThan(0.6);
      }
      // Of the village's field gates, one swung each way.
      const ways = [...world.doors!.ways()].filter(([id]) => /^orchard-gate/.test(id)).map(([, way]) => way);
      expect(ways.sort()).toEqual(home.courseId === "longeron-crossing" ? [-1, 1] : []);
      world.destroy();
      dropPipe();
    });
  });
}

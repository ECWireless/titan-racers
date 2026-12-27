import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { type BodyWorld, holdBodies, takeOutBodies } from "../src/game/physics/held-bodies";
import { finishSteps, type Steps } from "../src/game/runtime/frame-jobs";
import { buildInSteps, COURSES, walk, withRace } from "./helpers/course-race";

// A course's solids kept out of the physics world while it is built
// (held-bodies.ts), on a world that says what was done to it.

const body = (name: string, isStatic = true) => ({ forceActivationState: () => undefined, isStaticObject: () => isStatic, name });
type Body = ReturnType<typeof body>;

class World {
  held: string[] = [];
  said: string[] = [];
  addConstraint(constraint: { name: string }, linked: boolean) {
    this.said.push(`join ${constraint.name} ${linked}`);
  }
  addRigidBody(one: Body, ...groups: number[]) {
    this.held.push(one.name);
    this.said.push(`add ${one.name} ${groups.join(" ")}`);
  }
  removeConstraint(constraint: { name: string }) {
    this.said.push(`part ${constraint.name}`);
  }
  removeRigidBody(one: Body) {
    this.held.splice(this.held.indexOf(one.name), 1);
    this.said.push(`remove ${one.name}`);
  }
  updateSingleAabb(one: Body) {
    this.said.push(`bounds ${one.name}`);
  }
}

test("a course's bodies wait until it stands, then go in in order, the still ones before any that can fall", () => {
  const world = new World();
  const asWorld = world as unknown as BodyWorld;
  const [crate, door, gone, hinge] = [body("crate", false), body("door", false), body("gone"), body("hinge")];
  const floor = Array.from({ length: 200 }, (_, k) => body(`slab ${k}`));
  const held = holdBodies(asWorld);
  function* build(): Steps {
    yield "things";
    asWorld.addRigidBody(crate, 2, 7);
    asWorld.addRigidBody(door, 4, 7);
    asWorld.addConstraint(hinge, true);
    yield "ground";
    for (const slab of floor) asWorld.addRigidBody(slab, 1, 9);
    asWorld.addRigidBody(gone, 1, 9);
    asWorld.updateSingleAabb!(floor[0]!);
    yield "tidy";
    asWorld.removeRigidBody(gone);
  }
  const wall = body("pipe wall");
  for (const step of held.during(build())) {
    // Between its steps the kart's own pipe is put on and taken off as ever.
    if (step === "ground") asWorld.addRigidBody(wall, 1, 1);
    if (step === "tidy") {
      asWorld.updateSingleAabb!(wall);
      asWorld.removeRigidBody(wall);
      // Its things put themselves out and in again meanwhile, and still wait.
      asWorld.removeRigidBody(crate);
      asWorld.addRigidBody(crate, 2, 3);
    }
  }
  expect(world.said.splice(0)).toEqual(["add pipe wall 1 1", "bounds pipe wall", "remove pipe wall"]);
  let steps = 0;
  for (const name of held.addSteps()) {
    // Nothing that can fall before all it rests on is in.
    if (name === "moving bodies") expect(world.held).toHaveLength(200);
    steps += 1;
  }
  expect(steps).toBeGreaterThan(3);
  expect(world.held).toEqual([...floor.map(({ name }) => name), "door", "crate"]);
  expect(world.said.slice(-3)).toEqual(["add door 4 7", "add crate 2 3", "join hinge true"]);
  // The world's own ways again, and nothing of this left on it.
  expect(Object.keys(world).sort()).toEqual(["held", "said"]);
});

test("a building given up leaves nothing in the world, and the next one's go in", () => {
  const world = new World();
  const asWorld = world as unknown as BodyWorld;
  const [old, fresh, latch] = [body("old"), body("new"), body("latch")];
  const held = holdBodies(asWorld);
  const build = function* (one: Body): Steps {
    yield "ground";
    asWorld.addRigidBody(one, 1);
    asWorld.addConstraint(latch, false);
    yield "broken";
    if (one === old) throw new Error("broken");
  };
  expect(() => finishSteps(held.during(build(old)))).toThrow("broken");
  // What the failed one had is taken away as if it had been in.
  asWorld.removeConstraint(latch);
  asWorld.removeRigidBody(old);
  expect(world.said).toEqual([]);
  finishSteps(held.during(build(fresh)));
  finishSteps(held.addSteps());
  expect(world.held).toEqual(["new"]);
  // What it has now goes as any other does.
  asWorld.removeRigidBody(fresh);
  expect(world.held).toEqual([]);
});

test("a course's still bodies go out ahead of it, a few a step, and the pipe's stay", () => {
  type Node = { children: Node[]; name: string; rigidbody?: { disableSimulation(): void; type: string } };
  const out: string[] = [];
  const node = (name: string, type?: string, children: Node[] = []): Node => ({ children, name, ...(type && { rigidbody: { disableSimulation: () => void out.push(name), type } }) });
  const slabs = Array.from({ length: 150 }, (_, k) => node(`slab ${k}`, "static"));
  const pipe = node("pipe", undefined, [node("pipe bed", "static")]);
  const root = node("root", undefined, [node("course", undefined, slabs), node("crate", "dynamic", [node("lid", "static")]), pipe, node("kart", "dynamic")]);
  const each: number[] = [];
  const steps = takeOutBodies(root as unknown as pc.Entity, pipe as unknown as pc.Entity);
  while (!steps.next().done) each.push(out.length);
  expect(out).toEqual([...slabs.map(({ name }) => name), "lid"]);
  expect(each).toEqual([0, 0, 64, 128]);
});

test("a building given up with no other to follow gives the world its own functions back, once or twice over", () => {
  const world = new World();
  const asWorld = world as unknown as BodyWorld;
  const [old, late] = [body("old"), body("late")];
  const own = asWorld.addRigidBody;
  const held = holdBodies(asWorld);
  const building = held.during((function* () {
    yield "ground";
    asWorld.addRigidBody(old, 1);
    yield "more";
  })());
  building.next();
  building.next();
  building.return();
  expect(asWorld.addRigidBody).not.toBe(own);
  held.letGo();
  held.letGo();
  expect(asWorld.addRigidBody).toBe(own);
  expect(Object.keys(world).sort()).toEqual(["held", "said"]);
  // Nothing of it comes in later, and what comes now is not held.
  finishSteps(held.addSteps());
  asWorld.addRigidBody(late, 1);
  expect(world.held).toEqual(["late"]);
  // Another's holding is not undone by the first's letting go again.
  const next = holdBodies(asWorld);
  held.letGo();
  expect(asWorld.addRigidBody).not.toBe(own);
  next.letGo();
  expect(asWorld.addRigidBody).toBe(own);
});

for (const course of COURSES) {
  test(`${course.courseId}'s bodies are as awake put in together as on a fresh load, and one given up can be taken away`, async () => {
    test.setTimeout(180_000);
    type Awake = { isActive(): boolean; isStaticObject(): boolean };
    /** Each solid's name, its kind, and whether it is awake. */
    const look = (app: pc.Application) => {
      const all: string[] = [];
      app.root.forEach((node) => {
        const body = (node as pc.Entity).rigidbody?.body as Awake | undefined;
        if (body) all.push(`${node.name} ${body.isStaticObject() ? "still" : "moving"} ${body.isActive() ? "awake" : "asleep"}`);
      });
      return all;
    };
    const build = (isHeld: boolean) =>
      withRace(({ app, getBodies, kart, makeWorld }) => {
        const world = makeWorld(course);
        if (!isHeld) walk(buildInSteps(world, kart));
        else {
          const held = holdBodies(app.systems.rigidbody!.dynamicsWorld as unknown as BodyWorld);
          finishSteps(held.during(buildInSteps(world, kart)));
          finishSteps(held.addSteps());
        }
        return { bodies: getBodies().length, seen: look(app) };
      });
    const [fresh, held] = [await build(false), await build(true)];
    expect(held).toEqual(fresh);
    expect(fresh.seen.length).toBeGreaterThan(500);
    expect(fresh.seen.filter((one) => one.endsWith("still awake")).length).toBeGreaterThan(500);

    // Its solids never went in, and Bullet is asked to take them out.
    await withRace(({ app, getBodies, kart, makeWorld }) => {
      const physics = app.systems.rigidbody!.dynamicsWorld as unknown as BodyWorld;
      const before = physics.addRigidBody;
      const world = makeWorld(course);
      const held = holdBodies(physics);
      const building = held.during(buildInSteps(world, kart));
      expect(walk(building, undefined, 40)).toBeNull();
      building.return();
      held.letGo();
      world.destroy();
      expect(getBodies()).toEqual([]);
      expect(physics.addRigidBody).toBe(before);
    });
  });
}

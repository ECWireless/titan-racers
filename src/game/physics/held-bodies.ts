import type * as pc from "playcanvas";

import type { Steps } from "../runtime/frame-jobs";

/** Ammo's world, as far as what stands in it is put in and taken out. */
export type BodyWorld = {
  addConstraint(constraint: object, ...rest: unknown[]): void;
  addRigidBody(body: HeldBody, ...rest: unknown[]): void;
  removeConstraint(constraint: object): void;
  removeRigidBody(body: HeldBody): void;
  updateSingleAabb?(body: HeldBody): void;
};
type HeldBody = { forceActivationState(state: number): void; isStaticObject(): boolean };

/** Bullet's own number for a body that is awake (ACTIVE_TAG). */
const AWAKE = 1;

/** How many still bodies are put in between one look at the clock and the next: a quarter of a millisecond's. */
const BODIES_A_STEP = 64;

/**
 * Takes every still body under `root` out of the physics world, but those
 * under `keep`, ahead of the things they are the solids of: a course on its
 * way out costs each step as much as one that stands (holdBodies) until its
 * bodies are gone.
 */
export function* takeOutBodies(root: pc.Entity, keep: pc.Entity | null): Steps {
  yield "old bodies";
  const solids: pc.RigidBodyComponent[] = [];
  const look = (node: pc.GraphNode) => {
    if (node === keep) return;
    const body = (node as pc.Entity).rigidbody;
    if (body?.type === "static") solids.push(body);
    node.children.forEach(look);
  };
  look(root);
  for (let from = 0; from < solids.length; from += BODIES_A_STEP) {
    yield "old bodies";
    for (const body of solids.slice(from, from + BODIES_A_STEP)) body.disableSimulation();
  }
}

/**
 * Keeps the bodies of a course being built out of the physics world until all
 * of it stands. Each physics step works out the bounds of every body there is
 * afresh, near the kart or not, so a course's few thousand cost a kart that
 * is still driving in the other several milliseconds a frame, just when the
 * building wants them.
 *
 * What `during`'s steps put in waits, and is put in by `addSteps`, all in the
 * order it came but that everything still goes before anything that can move:
 * nothing falls before what it rests on is there. What is put in or taken out
 * between those steps (the pipe's own solids about the kart) is not touched.
 *
 * The world's functions are its own again once all is put in, or, when a
 * building is given up with no other to follow, by `letGo`.
 */
export function holdBodies(world: BodyWorld) {
  const { addConstraint, addRigidBody, removeConstraint, removeRigidBody, updateSingleAabb } = world;
  const own = Object.keys(world).filter((name) => name in hold());
  const bodies = new Map<HeldBody, unknown[]>();
  const constraints = new Map<object, unknown[]>();
  // All ever held: what the course takes out and puts in again by itself waits too.
  const known = new Set<object>();
  let holding = false;
  function hold(): BodyWorld {
    return {
      addConstraint(constraint, ...rest) {
        if (!holding && !known.has(constraint)) return addConstraint.call(world, constraint, ...rest);
        known.add(constraint);
        constraints.set(constraint, rest);
      },
      addRigidBody(body, ...rest) {
        if (!holding && !known.has(body)) return addRigidBody.call(world, body, ...rest);
        known.add(body);
        bodies.set(body, rest);
      },
      removeConstraint(constraint) {
        if (!constraints.delete(constraint)) removeConstraint.call(world, constraint);
      },
      removeRigidBody(body) {
        if (!bodies.delete(body)) removeRigidBody.call(world, body);
      },
      // One not yet in has no bounds there to bring up to date.
      updateSingleAabb(body) {
        if (!bodies.has(body)) updateSingleAabb?.call(world, body);
      },
    };
  }
  const before = Object.fromEntries(own.map((name) => [name, world[name as keyof BodyWorld]]));
  Object.assign(world, hold());
  let gone = false;
  /** The world's own functions again, for good, and what is still held forgotten: for a course that will not stand. Done twice, the second does nothing. */
  const letGo = () => {
    if (gone) return;
    gone = true;
    bodies.clear();
    constraints.clear();
    for (const name of Object.keys(hold())) delete world[name as keyof BodyWorld];
    Object.assign(world, before);
    known.clear();
  };

  return {
    /** Puts in all that is held, the still bodies a few a step, and ends the holding. */
    *addSteps(): Steps {
      const still = [...bodies.keys()].filter((body) => body.isStaticObject());
      for (let from = 0; from < still.length; from += BODIES_A_STEP) {
        yield "still bodies";
        for (const body of still.slice(from, from + BODIES_A_STEP)) {
          const given = bodies.get(body);
          // Taken out since.
          if (!given) continue;
          bodies.delete(body);
          addRigidBody.call(world, body, ...given);
          // Bullet puts a still body to sleep as it goes in, and the engine
          // then wakes it, which it did when this one was held.
          body.forceActivationState(AWAKE);
        }
      }
      yield "moving bodies";
      for (const [body, given] of bodies) addRigidBody.call(world, body, ...given);
      for (const [constraint, given] of constraints) addConstraint.call(world, constraint, ...given);
      letGo();
    },
    letGo,
    /** Does a course's building, holding what each of its steps puts in. */
    *during(steps: Steps): Steps {
      try {
        for (;;) {
          holding = true;
          let step: IteratorResult<string, void>;
          try {
            step = steps.next();
          } finally {
            holding = false;
          }
          if (step.done) return;
          yield step.value;
        }
      } finally {
        steps.return();
      }
    },
  };
}

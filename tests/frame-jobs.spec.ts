import { expect, test } from "@playwright/test";

import { createFrameJobs, finishSteps, NEXT_FRAME, type Steps } from "../src/game/runtime/frame-jobs";
import { keepLast } from "../src/game/runtime/keep-last";

/** An application's end-of-frame event, and a clock its work moves on. */
function createFrames() {
  const listeners = new Set<() => void>();
  let time = 0;
  return {
    app: { off: (_: string, listener: () => void) => listeners.delete(listener), on: (_: string, listener: () => void) => listeners.add(listener) } as never,
    draw: () => [...listeners].forEach((listener) => listener()),
    listeners,
    now: () => time,
    work: (milliseconds: number) => (time += milliseconds),
  };
}
const fail = (error: unknown) => {
  throw error;
};

test("work is done a few steps a frame, inside a frame's budget", () => {
  const { app, draw, now, work } = createFrames();
  const jobs = createFrameJobs(app, 8, now);
  const done: number[] = [];
  function* steps(): Steps {
    for (let step = 1; step <= 6; step++) {
      yield "part";
      work(3);
      done.push(step);
    }
  }
  jobs.run(steps(), fail);
  expect(done).toEqual([]);
  expect(jobs.running).toBe(true);
  const frames: number[] = [];
  while (jobs.running) {
    const before = now();
    draw();
    frames.push(now() - before);
  }
  // A third would take each frame past its 8 ms.
  expect(frames).toEqual([6, 6, 6]);
  expect(done).toEqual([1, 2, 3, 4, 5, 6]);
  draw();
  expect(done).toHaveLength(6);
});

test("a step that asks for the next frame waits for it, however little has been done", () => {
  const { app, draw, now } = createFrames();
  const jobs = createFrameJobs(app, 8, now);
  const done: string[] = [];
  function* steps(): Steps {
    yield "shown";
    done.push("shown");
    yield NEXT_FRAME;
    done.push("looked at");
    yield NEXT_FRAME;
    yield "put back";
    done.push("put back");
  }
  jobs.run(steps(), fail);
  draw();
  expect(done).toEqual(["shown"]);
  draw();
  expect(done).toEqual(["shown", "looked at"]);
  draw();
  expect(done).toEqual(["shown", "looked at", "put back"]);
});

test("a step longer than the budget has a frame to itself, once it is known to be", () => {
  const { app, draw, now, work } = createFrames();
  const jobs = createFrameJobs(app, 8, now);
  function* steps(): Steps {
    for (let round = 0; round < 3; round++) {
      yield "short";
      work(1);
      yield "long";
      work(20);
    }
  }
  jobs.run(steps(), fail);
  const frames: number[] = [];
  while (jobs.running) {
    const before = now();
    draw();
    frames.push(now() - before);
  }
  expect(frames).toEqual([21, 1, 20, 1, 20]);
});

test("one piece of work at a time, and none after it is let go of", () => {
  const { app, draw, listeners, now } = createFrames();
  const jobs = createFrameJobs(app, 0, now);
  const seen: string[] = [];
  function* steps(): Steps {
    try {
      yield "first";
      seen.push("first");
      yield "second";
      seen.push("second");
    } finally {
      seen.push("freed");
    }
  }
  jobs.run(steps(), fail);
  expect(() => jobs.run(steps(), fail)).toThrow("one at a time");
  draw();
  draw();
  expect(seen).toEqual(["first"]);
  jobs.destroy();
  expect(seen).toEqual(["first", "freed"]);
  expect(listeners.size).toBe(0);
  jobs.destroy();
});

test("work that fails is reported once, after its frame, and other work may follow", async () => {
  const { app, draw, now } = createFrames();
  const jobs = createFrameJobs(app, 8, now);
  const errors: unknown[] = [];
  function* broken(): Steps {
    yield "part";
    throw new Error("broken");
  }
  jobs.run(broken(), (error) => errors.push((error as Error).message));
  draw();
  draw();
  // Not within the frame: what hears of it may take the application down.
  expect(errors).toEqual([]);
  await Promise.resolve();
  expect(errors).toEqual(["broken"]);
  expect(jobs.running).toBe(false);
  let whole = false;
  function* sound(): Steps {
    yield "part";
    whole = true;
  }
  jobs.run(sound(), fail);
  draw();
  expect(whole).toBe(true);
});

test("a step known to be long is done though the clock moves between readings", () => {
  const { app, draw, now, work } = createFrames();
  const jobs = createFrameJobs(app, 8, () => {
    work(0.1);
    return now();
  });
  let done = 0;
  function* steps(): Steps {
    for (let round = 0; round < 3; round++) {
      yield "long";
      work(20);
      done += 1;
    }
  }
  jobs.run(steps(), fail);
  const seen = [1, 2, 3].map(() => {
    draw();
    return done;
  });
  expect(seen).toEqual([1, 2, 3]);
});

test("a step may let go of all the work, its own with it", () => {
  const { app, draw, listeners, now } = createFrames();
  const jobs = createFrameJobs(app, 8, now);
  const seen: string[] = [];
  function* steps(): Steps {
    try {
      yield "stop";
      jobs.destroy();
      seen.push("rest of its step");
      yield "never";
      seen.push("never");
    } finally {
      seen.push("freed");
    }
  }
  jobs.run(steps(), fail);
  draw();
  draw();
  expect(seen).toEqual(["rest of its step", "freed"]);
  expect(jobs.running).toBe(false);
  expect(listeners.size).toBe(0);
  // And nothing is begun from then on.
  jobs.run(steps(), fail);
  draw();
  expect(jobs.running).toBe(false);
  expect(seen).toHaveLength(2);
});

test("a step may give the work to follow its own, once", async () => {
  const { app, draw, now } = createFrames();
  const jobs = createFrameJobs(app, 0, now);
  const seen: string[] = [];
  function* follower(name: string): Steps {
    yield "part";
    seen.push(name);
  }
  function* first(fails: boolean): Steps {
    yield "hand on";
    jobs.run(follower("second"), fail);
    expect(() => jobs.run(follower("third"), fail)).toThrow("one at a time");
    if (fails) throw new Error("broken");
    yield "rest";
    seen.push("first");
  }
  jobs.run(first(false), fail);
  for (let frame = 0; frame < 8; frame++) draw();
  expect(seen).toEqual(["first", "second"]);
  expect(jobs.running).toBe(false);

  // Not if it fails.
  const errors: string[] = [];
  jobs.run(first(true), (error) => errors.push((error as Error).message));
  for (let frame = 0; frame < 8; frame++) draw();
  await Promise.resolve();
  expect(errors).toEqual(["broken"]);
  expect(seen).toHaveLength(2);
  expect(jobs.running).toBe(false);
});

test("the same steps done at once make the same thing", () => {
  function* steps(): Steps<number> {
    yield "one";
    const inner = yield* (function* (): Steps<number> {
      yield "two";
      return 2;
    })();
    return inner + 1;
  }
  expect(finishSteps(steps())).toBe(3);
});

test("the last few things made are kept, the least lately asked for going first", () => {
  const keep = keepLast<object>(2);
  let made = 0;
  const get = (key: string) => keep(key, () => ({ key, number: ++made }));
  const village = get("village");
  const park = get("park");
  expect(get("village")).toBe(village);
  get("third");
  expect(get("village")).toBe(village);
  expect(get("park")).not.toBe(park);
  expect(made).toBe(4);
});

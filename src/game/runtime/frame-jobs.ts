import type * as pc from "playcanvas";

/**
 * Work cut into steps, so frames can be drawn between them. It gives the name
 * of each step just before doing it, and what it made once all are done. Let
 * go of part way (`return`), it frees whatever it has not yet handed on.
 */
export type Steps<Result = void> = Generator<string, Result, void>;

/** What a piece of work makes. */
export type MadeBy<Work extends (...given: never[]) => Steps<unknown>> =
  ReturnType<Work> extends Steps<infer Made> ? Made : never;

/** Does all of a piece of work at once, as behind a loading screen. */
export function finishSteps<Result>(steps: Steps<Result>): Result {
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

/** Work done a part at a time (keep-last.ts) as steps, each part one of this name. */
export function* named<Made>(name: string, parts: Generator<unknown, Made>): Steps<Made> {
  for (;;) {
    const part = parts.next();
    if (part.done) return part.value;
    yield name;
  }
}

/**
 * Does a piece of work a few steps at a time for whoever has time to spare:
 * `advance` does its next steps for about `budgetMs`, one at least, and
 * leaves one that, going by the last of its name, would not fit. True once
 * all are done. `steps` are those still to do, for one who would do the rest.
 * `onStep` hears how long each took, in milliseconds.
 */
export function sliceSteps(steps: Steps, now: () => number = () => performance.now(), onStep?: (ms: number) => void) {
  const costs = new Map<string, number>();
  let next: string | null = null;
  return {
    advance(budgetMs: number) {
      const start = now();
      for (let first = true; ; ) {
        const began = now();
        if (!first && next !== null && began - start + (costs.get(next) ?? 0) > budgetMs) return false;
        const step = steps.next();
        // The call before the first step only finds its name.
        if (next !== null) {
          const took = now() - began;
          costs.set(next, took);
          onStep?.(took);
          first = false;
        }
        if (step.done) return true;
        next = step.value;
        if (now() - start >= budgetMs) return false;
      }
    },
    steps,
  };
}

/** The name of a step that is not to be done before another frame has been drawn: for one that looks at what drawing did. */
export const NEXT_FRAME = "after a frame";

/** How long a frame's steps may take, in milliseconds, but for one that is longer alone. */
const FRAME_BUDGET_MS = 8;

/**
 * Does long work a few steps a frame, once each frame is drawn (paused ones
 * too), while the race runs on. A step waits for the next frame if, going by
 * the last of its name, it would not fit in what is left of this one's
 * budget; one longer than the whole budget has a frame to itself. One named
 * NEXT_FRAME always waits.
 */
export function createFrameJobs(
  app: Pick<pc.AppBase, "off" | "on">,
  budgetMs = FRAME_BUDGET_MS,
  now: () => number = () => performance.now(),
) {
  type Job = { next: string | null; onError: (error: unknown) => void; steps: Steps };
  let job: Job | null = null;
  // What a step has given to begin once its own work is done.
  let follower: Job | null = null;
  // Whether the job under way is in one of its steps now.
  let inStep = false;
  let destroyed = false;
  const costs = new Map<string, number>();

  const advance = () => {
    if (!job) return;
    const running = job;
    const start = now();
    // The frame's first step is always done, however long it is.
    let first = true;
    try {
      for (;;) {
        const { next: name } = running;
        const began = now();
        if (!first && name !== null && began - start + (costs.get(name) ?? 0) > budgetMs) return;
        inStep = true;
        let step: IteratorResult<string, void>;
        try {
          step = running.steps.next();
        } finally {
          inStep = false;
        }
        // The name before the first is no step's: that call only finds it.
        if (name !== null) {
          costs.set(name, now() - began);
          first = false;
        }
        if (job !== running) {
          // Let go of by its own step, which could not be stopped within it.
          running.steps.return();
          return;
        }
        if (step.done) {
          job = follower;
          follower = null;
          return;
        }
        running.next = step.value;
        if (step.value === NEXT_FRAME) return;
        if (now() - start >= budgetMs) return;
      }
    } catch (error) {
      if (job === running) {
        job = null;
        follower = null;
      }
      // Told once the frame is done: whoever hears may take the application
      // down, and a frame part drawn would go on into what is gone.
      queueMicrotask(() => running.onError(error));
    }
  };
  app.on("postrender", advance);

  return {
    /** Lets go of the work under way (at the end of its step, if one of its own asks), and starts no more. */
    destroy() {
      destroyed = true;
      app.off("postrender", advance);
      const stopped = job;
      job = null;
      follower = null;
      if (!inStep) stopped?.steps.return();
    },
    /** Whether work is under way. */
    get running() {
      return job !== null;
    },
    /**
     * Begins a piece of work, from the next frame on. One at a time, but that
     * a step may give the one to follow its own work, once that is done (and
     * not if it fails). After `destroy`, nothing is begun. A step that fails
     * ends its work, and `onError` hears of it once that frame is over.
     */
    run(steps: Steps, onError: (error: unknown) => void) {
      if (destroyed) return;
      const given = { next: null, onError, steps };
      if (!job) job = given;
      else if (inStep && !follower) follower = given;
      else throw new Error("Frame jobs run one at a time");
    },
  };
}

export type FrameJobs = ReturnType<typeof createFrameJobs>;

import {
  FRAME_BUDGET_HITCH_MS,
  FrameBudgetRecorder,
  type FrameBudgetSample,
  type FrameBudgetSummary,
} from "./frame-budget";

// What `?perf=1` tells of a drive out on a back road, through the pipe, and
// in to the other course: the race's own record (FrameBudgetRecorder) ends as
// its kart takes the road. It is fed each frame drawn and only watches; the
// figures it gives change at a few events, so that showing them costs nothing
// in between.

/** How long after a road begins to be built a frame still counts as on the way to it, in seconds. */
const LEAD_IN_SECONDS = 20;
/** How long a kart's arrival is measured, in seconds. */
export const ARRIVED_SECONDS = 20;
/** Farther along the road than this in one frame, the kart was set down there, not driven, in meters. */
const SET_DOWN = 8;
/** Nearer the pipe's mouth than this, a kart is held up by the shut screen, in meters. */
const AT_MOUTH = 3;
const LONG_FRAMES = 3;

/** A frame drawn, and where the race's kart was as it was. */
export type RoadReadoutFrame = {
  /** The course the kart is on. */
  course: string;
  isFreeDrive: boolean;
  isInPipe: boolean;
  /** Whether the other course is ready, so that the screen across the pipe is free to open. */
  isReady: boolean;
  isRoadStarted: boolean;
  /** Not in a countdown, a pause, or a result. */
  isRunning: boolean;
  /**
   * Where the kart is by the road, once there is one: how far along it from
   * its gate, where along it a race ends, and how far from the pipe's mouth,
   * in meters.
   */
  place: { along: number; isOnRoad: boolean; line: number; toMouth: number } | null;
  sample: FrameBudgetSample;
  sections: number;
};

type Frames = { frames: number; medianMs: number; over50: number; p95Ms: number; worstMs: number };

export type RoadReadoutFigures = {
  arrived: (Pick<FrameBudgetSummary, "drawCalls" | "workMs"> & Frames & { seconds: number }) | null;
  crossing: number;
  /** The page's memory as the road was taken and now, in bytes, where the browser tells. */
  heap: { now: number; start: number } | null;
  /** The road's longest frames, the longest first. */
  longFrames: ReadonlyArray<{ along: number | null; ms: number }>;
  pipe: (Omit<Frames, "frames"> & { heldTo: number | null; seconds: number; sections: number }) | null;
  /** When the other course was ready: how long after the road was taken, where the kart was, and how long it had waited at the shut screen. */
  ready: { along: number; heldSeconds: number; seconds: number } | null;
  road: Frames;
  /** The longest single step of what was built or prepared on the way. */
  stepMaxMs: number;
};

/** Some frames in a row, and the longest of them. */
function createStretch() {
  const recorder = new FrameBudgetRecorder();
  let frames = 0;
  let worst = 0;
  return {
    get frames() {
      return frames;
    },
    record(sample: FrameBudgetSample, frameIntervalMs: number | null) {
      recorder.record({ ...sample, frameIntervalMs });
      frames += 1;
      worst = Math.max(worst, frameIntervalMs ?? 0);
    },
    summarize() {
      const summary = recorder.summarize();
      return {
        drawCalls: summary?.drawCalls ?? { maximum: 0, median: 0 },
        frames,
        medianMs: summary?.frameIntervalMs.median ?? 0,
        over50: summary?.hitches ?? 0,
        p95Ms: summary?.frameIntervalMs.p95 ?? 0,
        workMs: summary?.workMs ?? { median: 0, p95: 0 },
        worstMs: worst,
      };
    },
  };
}

type Crossing = ReturnType<typeof createCrossing>;

function createCrossing(clock: number, heapAtStart: number | null) {
  return {
    arrived: null as { from: number; isWhole: boolean; seconds: number; stretch: ReturnType<typeof createStretch> } | null,
    from: clock,
    heapAtStart,
    heldSeconds: 0,
    longFrames: [] as Array<{ along: number | null; ms: number }>,
    pipe: null as { course: string; from: number; heldTo: number | null; seconds: number; sections: number; stretch: ReturnType<typeof createStretch> } | null,
    ready: null as RoadReadoutFigures["ready"],
    road: createStretch(),
    stepMaxMs: 0,
  };
}

/** One race's record of its kart's crossings. `heap` gives the page's memory in bytes, or null where the browser does not tell. */
export function createRoadReadout({ heap }: { heap: () => number | null }) {
  // The crossing under way, from the road's being taken on; and the one to come,
  // which takes its place once the kart is back in the pipe.
  let now: Crossing | null = null;
  let next: Crossing | null = null;
  let number = 0;
  // One whose arrival was cut short by going back in: shown until the kart is out again.
  let cutShort: { crossing: Crossing; number: number } | null = null;
  // Seconds of the race's own time, without its pauses.
  let clock = 0;
  let wasRunning = false;
  let wasStarted: boolean | null = null;
  let wasShown = false;
  let isInPipe = false;
  // The longest step since the last arrival: the next crossing's, until it begins.
  let stepMaxMs = 0;
  let lowest = Infinity;
  let last = 0;
  let heapNow: number | null = null;

  const onRoad = (crossing: Crossing, { isReady, place, sample }: RoadReadoutFrame, interval: number | null) => {
    crossing.road.record(sample, interval);
    const { longFrames } = crossing;
    if (interval !== null && (longFrames.length < LONG_FRAMES || interval > longFrames[LONG_FRAMES - 1]!.ms)) {
      longFrames.push({ along: place?.along ?? null, ms: interval });
      longFrames.sort((a, b) => b.ms - a.ms);
      longFrames.length = Math.min(longFrames.length, LONG_FRAMES);
    }
    if (crossing.ready) return false;
    if (isReady) {
      crossing.ready = { along: place?.along ?? 0, heldSeconds: crossing.heldSeconds, seconds: clock - crossing.from };
      return true;
    }
    if (place && place.toMouth < AT_MOUTH) crossing.heldSeconds += (interval ?? 0) / 1000;
    return false;
  };
  const take = (crossing: Crossing) => {
    now = crossing;
    next = null;
    number += 1;
    now.stepMaxMs = stepMaxMs;
  };
  /** Follows a kart that has arrived, for its next crossing: from where it was last farthest from the pipe. */
  const followHome = (frame: RoadReadoutFrame, interval: number | null) => {
    const { place } = frame;
    if (!place) return;
    const isHome = place.along <= place.line;
    if (!isHome && !place.isOnRoad) return;
    const at = Math.max(place.along, place.line);
    if (isHome || at < lowest || at - last > SET_DOWN) {
      lowest = at;
      next = null;
    } else {
      next ??= createCrossing(clock, heap());
      onRoad(next, frame, interval);
    }
    last = at;
  };

  const advance = (frame: RoadReadoutFrame, interval: number | null) => {
    if (!now) {
      if (frame.isRoadStarted && wasStarted === false) next = createCrossing(clock, null);
      if (frame.isFreeDrive) {
        const crossing = next ?? createCrossing(clock, null);
        // Its frames count from the road's first step, its time from the race's end.
        crossing.from = clock;
        crossing.heapAtStart = heap();
        take(crossing);
        onRoad(crossing, frame, interval);
        return true;
      }
      if (next && clock - next.from <= LEAD_IN_SECONDS) onRoad(next, frame, interval);
      return false;
    }
    if (frame.isInPipe) {
      const goesIn = now.arrived !== null || !isInPipe;
      if (now.arrived) {
        if (!now.arrived.isWhole) cutShort = { crossing: now, number };
        take(next ?? createCrossing(clock, heap()));
      }
      const crossing: Crossing = now;
      if (goesIn) crossing.pipe = { course: frame.course, from: clock, heldTo: null, seconds: 0, sections: 0, stretch: createStretch() };
      const pipe = crossing.pipe!;
      pipe.stretch.record(frame.sample, interval);
      pipe.seconds = clock - pipe.from;
      pipe.sections = Math.max(pipe.sections, frame.sections);
      return goesIn;
    }
    const wasCutShort = cutShort !== null;
    cutShort = null;
    if (isInPipe && now.pipe && now.pipe.course !== frame.course) {
      now.arrived = { from: clock, isWhole: false, seconds: 0, stretch: createStretch() };
      stepMaxMs = 0;
      lowest = Infinity;
      next = null;
    }
    const { arrived } = now;
    if (!arrived) return onRoad(now, frame, interval) || wasCutShort;
    followHome(frame, interval);
    if (arrived.isWhole) return false;
    const isFirst = arrived.stretch.frames === 0;
    arrived.stretch.record(frame.sample, interval);
    arrived.seconds = clock - arrived.from;
    arrived.isWhole = arrived.seconds >= ARRIVED_SECONDS;
    return isFirst || arrived.isWhole;
  };

  return {
    /** The crossing's figures, once a road has been taken. */
    get figures(): RoadReadoutFigures | null {
      if (!now) return null;
      const { arrived, heapAtStart, longFrames, pipe, ready, road, stepMaxMs: longest } = cutShort?.crossing ?? now;
      return {
        arrived: arrived && { ...arrived.stretch.summarize(), seconds: arrived.seconds },
        crossing: cutShort?.number ?? number,
        heap: heapAtStart === null || heapNow === null ? null : { now: heapNow, start: heapAtStart },
        longFrames: [...longFrames],
        pipe: pipe && { ...pipe.stretch.summarize(), heldTo: pipe.heldTo, seconds: pipe.seconds, sections: pipe.sections },
        ready,
        road: road.summarize(),
        stepMaxMs: longest,
      };
    },
    /**
     * A frame has been drawn. True as something has happened, and the figures
     * are to be shown afresh.
     */
    frame(frame: RoadReadoutFrame) {
      const measured = frame.isRunning && wasRunning ? frame.sample.frameIntervalMs : null;
      wasRunning = frame.isRunning;
      let isShown = false;
      if (frame.isRunning) {
        clock += (measured ?? 0) / 1000;
        isShown = advance(frame, wasShown && measured !== null && measured <= FRAME_BUDGET_HITCH_MS ? null : measured);
        isInPipe = frame.isInPipe;
      }
      wasShown = false;
      wasStarted = frame.isRoadStarted;
      if (isShown) heapNow = heap();
      return isShown;
    },
    /**
     * The readout is being shown afresh, for these figures or for anything
     * else on it. That is the page's work, and falls in the next frame: its
     * length is left out, unless it is longer than that could be.
     */
    shown() {
      wasShown = true;
    },
    /** The kart was held to so many meters a second in the pipe. */
    held(speed: number) {
      if (now?.pipe) now.pipe.heldTo = Math.min(now.pipe.heldTo ?? Infinity, speed);
    },
    /** One step of what is built or prepared for the crossing has been done. */
    step(ms: number) {
      if (now && !now.arrived) now.stepMaxMs = Math.max(now.stepMaxMs, ms);
      else stepMaxMs = Math.max(stepMaxMs, ms);
    },
  };
}

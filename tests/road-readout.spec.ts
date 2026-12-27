import { expect, test } from "@playwright/test";

import { createRoadReadout, type RoadReadoutFrame } from "../src/game/runtime/road-readout";

const LINE = 45;
const MOUTH = 700;

/** Drives a kart by the readout: frames of 20 ms but where a test has it, and how often it was to be shown. */
function drive() {
  let heap = 100;
  const readout = createRoadReadout({ heap: () => heap });
  const at: Omit<RoadReadoutFrame, "sample" | "place"> & { along: number | null } = {
    along: null, course: "village", isFreeDrive: false, isInPipe: false, isReady: false, isRoadStarted: false, isRunning: true, sections: 25,
  };
  let shown = 0;
  const frames = (count: number, change: Partial<typeof at> = {}, ms = 20, step = 0) => {
    Object.assign(at, change);
    for (let i = 0; i < count; i++) {
      if (at.along !== null) at.along += step;
      const { along, ...rest } = at;
      if (
        readout.frame({
          ...rest,
          place: along === null ? null : { along, isOnRoad: true, line: LINE, toMouth: Math.abs(MOUTH - along) },
          sample: { drawCalls: 80, forwardDrawCalls: 60, frameIntervalMs: ms, shadowDrawCalls: 20, shadowMapUpdates: 1, workMs: 5 },
        })
      ) {
        shown += 1;
        readout.shown();
      }
    }
  };
  return { frames, readout, setHeap: (bytes: number) => (heap = bytes), get shown() { return shown; } };
}

/** Out of the village by its road, ready on the way, and in to the park. */
function cross(race: ReturnType<typeof drive>) {
  const { frames, readout } = race;
  frames(100);
  // The road starts to be built, in one long frame.
  readout.step(3.5);
  frames(1, { along: -10, isRoadStarted: true });
  frames(1, {}, 180);
  frames(100, {}, 20, 0.5);
  frames(1, { isFreeDrive: true });
  readout.step(9.25);
  frames(500, {}, 20, 0.5);
  frames(1, {}, 90);
  frames(1, { isReady: true });
  frames(200, {}, 20, 0.5);
  frames(1, { isInPipe: true });
  frames(200, { sections: 35 });
  readout.held(4.5);
  readout.held(6);
  // Built in the pipe, not on the road.
  frames(1, { course: "park", sections: 40 }, 60);
  frames(100);
}

test("tells nothing of a race that never takes the road", () => {
  const race = drive();
  race.frames(500);
  race.frames(500, { along: 20, isRoadStarted: true });
  expect(race.readout.figures).toBeNull();
  expect(race.shown).toBe(0);
});

test("tells of a drive over the road, through the pipe, and in to the other course", () => {
  const race = drive();
  cross(race);
  race.setHeap(160);
  race.frames(1, { along: MOUTH, isInPipe: false });
  race.readout.step(30);
  // Taken, ready, in, and out: at nothing else.
  expect(race.shown).toBe(4);
  const { crossing, longFrames, pipe, ready, road, stepMaxMs } = race.readout.figures!;
  expect(crossing).toBe(1);
  expect(longFrames.map(({ along, ms }) => [ms, along])).toEqual([[180, -10], [90, 290], [20, -10]]);
  expect(road).toMatchObject({ frames: 805, medianMs: 20, over50: 2, p95Ms: 20, worstMs: 180 });
  expect(stepMaxMs).toBe(9.25);
  expect(ready).toMatchObject({ along: 290, heldSeconds: 0 });
  expect(ready!.seconds).toBeCloseTo(10.11, 5);
  expect(pipe).toMatchObject({ heldTo: 4.5, over50: 1, sections: 40, worstMs: 60 });
  expect(pipe!.seconds).toBeCloseTo(6.06, 5);

  // The arrival is told of once it has lasted its twenty seconds.
  race.frames(999, {}, 20, -0.5);
  expect(race.shown).toBe(4);
  race.frames(1, {}, 20, -0.5);
  expect(race.shown).toBe(5);
  expect(race.readout.figures!.arrived).toMatchObject({ drawCalls: { maximum: 80, median: 80 }, medianMs: 20, workMs: { median: 5, p95: 5 } });
  expect(race.readout.figures!.heap).toEqual({ now: 160, start: 100 });
});

test("keeps a finished crossing until the kart is back in the pipe, and then has the next from where it turned", () => {
  for (const home of [200, 1500]) {
    const race = drive();
    cross(race);
    race.frames(1, { along: MOUTH, isInPipe: false });
    race.frames(1100, {}, 20, -home / 1100);
    race.readout.step(7);
    // A reset sets it down farther out, which is no turning back.
    race.frames(1, {}, 20, 60);
    race.frames(20, {}, 20, -0.5);
    race.frames(1, { along: Math.max(MOUTH - home + 50, LINE) });
    race.setHeap(130);
    const { shown } = race;
    race.frames(200, {}, 20, 0.5);
    expect(race.shown).toBe(shown);
    expect(race.readout.figures).toMatchObject({ arrived: { frames: 1001 }, crossing: 1, pipe: { sections: 40 } });
    race.frames(1, { isInPipe: true });
    expect(race.shown).toBe(shown + 1);
    expect(race.readout.figures).toMatchObject({ arrived: null, crossing: 2, heap: { start: 130 }, pipe: { sections: 40 }, ready: { seconds: 0 }, road: { frames: 200 }, stepMaxMs: 7 });
  }
});

test("a kart back in the pipe too soon has its arrival closed early, and shown until it is out again", () => {
  const race = drive();
  cross(race);
  race.frames(1, { along: MOUTH, isInPipe: false });
  race.frames(250, {}, 20, -0.5);
  race.frames(150, {}, 20, 0.5);
  const { shown } = race;
  race.frames(100, { isInPipe: true });
  expect(race.shown).toBe(shown + 1);
  const { arrived, crossing } = race.readout.figures!;
  expect([crossing, arrived!.frames]).toEqual([1, 401]);
  expect(arrived!.seconds).toBeCloseTo(8, 5);
  race.frames(1, { along: MOUTH, course: "village", isInPipe: false });
  expect(race.shown).toBe(shown + 2);
  expect(race.readout.figures).toMatchObject({ arrived: { frames: 1 }, crossing: 2, road: { frames: 150 } });
});

test("tells its figures apart where frames are not all alike", () => {
  const race = drive();
  cross(race);
  race.frames(1, { along: MOUTH, isInPipe: false });
  race.frames(100, {}, 16, -0.1);
  race.frames(40, {}, 30, -0.1);
  race.frames(4, {}, 70, -0.1);
  race.frames(1, {}, 120, -0.1);
  expect(race.readout.figures!.arrived).toMatchObject({ frames: 146, medianMs: 16, over50: 5, p95Ms: 30, worstMs: 120 });
});

test("leaves out the frame the readout is shown in, whatever it is shown for, but not a longer one", () => {
  const { frames, readout } = drive();
  frames(2, { along: LINE, isRoadStarted: true });
  frames(10, { isFreeDrive: true });
  readout.shown();
  frames(1, {}, 45);
  expect(readout.figures!.road.worstMs).toBe(20);
  frames(1, {}, 40);
  expect(readout.figures!.road.worstMs).toBe(40);
  readout.shown();
  frames(1, {}, 60);
  expect(readout.figures!.road.worstMs).toBe(60);
});

test("a kart at the shut screen is held there until the other course is ready", () => {
  const { frames, readout } = drive();
  frames(2, { along: LINE, isRoadStarted: true });
  frames(10, { isFreeDrive: true });
  frames(251, { along: MOUTH - 1 });
  expect(readout.figures!.ready).toBeNull();
  frames(1, { isReady: true });
  expect(readout.figures!.ready!.along).toBe(MOUTH - 1);
  expect(readout.figures!.ready!.heldSeconds).toBeCloseTo(5.02, 5);
});

test("leaves out a pause, and a kart that comes out where it went in stays on its crossing", () => {
  const race = drive();
  race.frames(2, { along: 600, isRoadStarted: true });
  race.frames(100, { isFreeDrive: true });
  race.frames(300, { isRunning: false }, 500);
  race.frames(1, { isRunning: true }, 5000);
  race.frames(50, { isInPipe: true });
  race.frames(100, { isInPipe: false });
  const { arrived, crossing, road } = race.readout.figures!;
  expect([arrived, crossing, road.worstMs]).toEqual([null, 1, 20]);
  race.frames(51, { isInPipe: true });
  expect(race.readout.figures!.pipe!.seconds).toBeCloseTo(1, 5);
});

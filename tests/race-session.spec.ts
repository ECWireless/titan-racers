import { expect, test } from "@playwright/test";

import {
  RESUME_COUNTDOWN_MICROSECONDS,
  RaceSession,
  type RaceCheckpoint,
  type RaceSessionConfig,
} from "../src/game/race/race-session";

function gate(id: string, x: number) {
  return {
    center: { x, y: 1, z: 0 },
    forward: { x: 1, y: 0, z: 0 },
    halfExtents: { x: 0.5, y: 1, z: 2 },
    id,
    worldToLocalRotation: { w: 1, x: 0, y: 0, z: 0 },
  } as const;
}

function checkpoint(id: string, x: number): RaceCheckpoint {
  return {
    gate: gate(id, x),
    id,
    recovery: {
      position: { x, y: 0, z: 0 },
      rotation: { x: 0, y: 90, z: 0 },
    },
  };
}

function config(overrides: Partial<RaceSessionConfig> = {}): RaceSessionConfig {
  return {
    checkpoints: [checkpoint("checkpoint-1", 1), checkpoint("checkpoint-2", 2)],
    countdownSeconds: 3,
    lapCount: 2,
    recoverySeconds: 0.5,
    startGate: gate("start", 3),
    startRecovery: {
      position: { x: 3, y: 0, z: 0 },
      rotation: { x: 0, y: 90, z: 0 },
    },
    ...overrides,
  };
}

function startRace(session: RaceSession) {
  expect(session.markReady()).toBe(true);
  expect(session.startCountdown()).toBe(true);
  session.advanceTime(3);
  expect(session.snapshot.state).toBe("racing");
}

function cross(session: RaceSession, x: number) {
  return session.processMovement(
    { x: x - 0.1, y: 1, z: 0 },
    { x: x + 0.1, y: 1, z: 0 },
  );
}

test.describe("race session", () => {

  test("moves through loading, ready, countdown, racing, and pause", () => {
    const session = new RaceSession(config());

    expect(session.snapshot.state).toBe("loading");
    expect(session.startCountdown()).toBe(false);
    expect(session.markReady()).toBe(true);
    expect(session.startCountdown()).toBe(true);
    session.advanceTime(2.5);
    expect(session.snapshot).toMatchObject({
      countdownRemainingMicroseconds: 500_000,
      elapsedRaceMicroseconds: 0,
      state: "countdown",
    });
    expect(session.pause()).toBe(true);
    session.advanceTime(10);
    expect(session.snapshot.countdownRemainingMicroseconds).toBe(500_000);
    expect(session.resume()).toBe(true);
    session.advanceTime(0.5);
    expect(session.snapshot.state).toBe("racing");
  });

  test("holds a mid-race resume through a short countdown", () => {
    const session = new RaceSession(config());
    startRace(session);
    session.advanceTime(1);
    expect(session.pause()).toBe(true);
    expect(session.resume()).toBe(true);
    expect(session.snapshot).toMatchObject({
      resumableState: "racing",
      resumeCountdownRemainingMicroseconds: RESUME_COUNTDOWN_MICROSECONDS,
      state: "resuming",
    });
    expect(session.acceptsDriving).toBe(false);

    session.advanceTime(1);
    expect(session.snapshot.elapsedRaceMicroseconds).toBe(1_000_000);
    expect(session.pause()).toBe(true);
    expect(session.snapshot).toMatchObject({
      resumableState: "racing",
      state: "paused",
    });
    expect(session.resume()).toBe(true);
    expect(session.snapshot.resumeCountdownRemainingMicroseconds).toBe(
      RESUME_COUNTDOWN_MICROSECONDS,
    );

    session.advanceTime(5);
    expect(session.snapshot).toMatchObject({
      elapsedRaceMicroseconds: 1_000_000,
      resumableState: null,
      resumedAtElapsedMicroseconds: 1_000_000,
      state: "racing",
    });
    expect(session.acceptsDriving).toBe(true);
  });

  test("keeps fixed-step time exact across common render cadences", () => {
    for (const hz of [30, 60, 120]) {
      const session = new RaceSession(config({ countdownSeconds: 1 }));
      expect(session.markReady()).toBe(true);
      expect(session.startCountdown()).toBe(true);
      for (let frame = 0; frame < hz * 2; frame += 1) {
        session.advanceTime(1 / hz);
      }

      expect(session.snapshot).toMatchObject({
        countdownRemainingMicroseconds: 0,
        elapsedRaceMicroseconds: 1_000_000,
        state: "racing",
      });
    }
  });

  test("enforces ordered checkpoints and ignores invalid progression", () => {
    const session = new RaceSession(config());
    startRace(session);

    // Leaving the grid across the start gate is neutral before checkpoint 1.
    expect(cross(session, 3)).toEqual({ kind: "none" });
    expect(cross(session, 2)).toEqual({
      kind: "rejected",
      reason: "out-of-order",
      targetId: "checkpoint-2",
    });
    expect(cross(session, 1)).toEqual({
      checkpointId: "checkpoint-1",
      kind: "checkpoint",
    });
    expect(cross(session, 3)).toEqual({
      kind: "rejected",
      reason: "finish-before-checkpoints",
    });
    expect(cross(session, 1)).toEqual({
      kind: "rejected",
      reason: "repeated",
      targetId: "checkpoint-1",
    });
    expect(session.snapshot).toMatchObject({
      currentLap: 1,
      expectedTargetId: "checkpoint-2",
      recoveryCandidates: [{ id: "checkpoint-1" }, { id: "start" }],
    });
  });

  test("completes two timed laps and freezes the finished result", () => {
    const session = new RaceSession(config());
    startRace(session);

    session.advanceTime(5);
    expect(cross(session, 1).kind).toBe("checkpoint");
    expect(cross(session, 2).kind).toBe("checkpoint");
    expect(cross(session, 3)).toEqual({
      kind: "lap",
      lap: 1,
      lapMicroseconds: 5_000_000,
    });
    session.advanceTime(7.25);
    expect(cross(session, 1).kind).toBe("checkpoint");
    expect(cross(session, 2).kind).toBe("checkpoint");
    expect(cross(session, 3)).toEqual({
      kind: "finished",
      lap: 2,
      lapMicroseconds: 7_250_000,
      totalMicroseconds: 12_250_000,
    });

    session.advanceTime(10);
    expect(session.snapshot).toMatchObject({
      completedLapMicroseconds: [5_000_000, 7_250_000],
      elapsedRaceMicroseconds: 12_250_000,
      expectedTargetId: null,
      state: "finished",
    });
    expect(cross(session, 1)).toEqual({
      kind: "rejected",
      reason: "lifecycle-inactive",
    });
  });

  test("restarts a finished race from a clean countdown", () => {
    const session = new RaceSession(config());
    startRace(session);

    for (let lap = 0; lap < 2; lap += 1) {
      session.advanceTime(5 + lap);
      expect(cross(session, 1).kind).toBe("checkpoint");
      expect(cross(session, 2).kind).toBe("checkpoint");
      expect(cross(session, 3).kind).toBe(lap === 0 ? "lap" : "finished");
    }

    expect(session.restart()).toBe(true);
    expect(session.restart()).toBe(false);
    expect(session.snapshot).toMatchObject({
      activeRecovery: { id: "start" },
      completedLapMicroseconds: [],
      countdownRemainingMicroseconds: 3_000_000,
      currentLap: 1,
      elapsedRaceMicroseconds: 0,
      expectedTargetId: "checkpoint-1",
      recoveryCandidates: [{ id: "start" }],
      state: "countdown",
    });
  });

  test("restarts a paused race, but not a running one", () => {
    const session = new RaceSession(config());
    startRace(session);
    session.advanceTime(5);
    expect(cross(session, 1).kind).toBe("checkpoint");

    expect(session.restart()).toBe(false);
    expect(session.pause()).toBe(true);
    expect(session.restart()).toBe(true);
    expect(session.snapshot).toMatchObject({
      completedLapMicroseconds: [],
      countdownRemainingMicroseconds: 3_000_000,
      elapsedRaceMicroseconds: 0,
      expectedTargetId: "checkpoint-1",
      state: "countdown",
    });
    // Nothing is left to resume.
    expect(session.resume()).toBe(false);
  });

  test("leaves a race for a free drive that counts no gate, until a restart", () => {
    const session = new RaceSession(config());
    expect(session.enterFreeDrive()).toBe(false);
    startRace(session);
    expect(cross(session, 1).kind).toBe("checkpoint");
    expect(session.enterFreeDrive()).toBe(true);
    expect(session.enterFreeDrive()).toBe(false);
    expect(session.snapshot).toMatchObject({ freeDrive: true, state: "racing" });

    // Its lines start and count nothing, the start's included.
    expect(cross(session, 2)).toEqual({ kind: "none" });
    expect(cross(session, 3)).toEqual({ kind: "none" });
    expect(cross(session, 1)).toEqual({ kind: "none" });
    expect(session.snapshot).toMatchObject({
      completedLapMicroseconds: [],
      currentLap: 1,
      expectedTargetId: "checkpoint-2",
    });

    // It drives, pauses, resumes, and recovers as a race does.
    expect(session.acceptsDriving).toBe(true);
    expect(session.requestRecovery()).not.toBeNull();
    session.advanceTime(0.5);
    expect(session.pause()).toBe(true);
    expect(session.resume()).toBe(true);
    session.advanceTime(2);
    expect(session.snapshot).toMatchObject({ freeDrive: true, state: "racing" });

    expect(session.pause()).toBe(true);
    expect(session.restart()).toBe(true);
    expect(session.snapshot).toMatchObject({
      elapsedRaceMicroseconds: 0,
      freeDrive: false,
      state: "countdown",
    });
    session.advanceTime(3);
    expect(cross(session, 1).kind).toBe("checkpoint");
  });

  test("charges recovery time, pauses it, and resumes from the safe transform", () => {
    const session = new RaceSession(config());
    startRace(session);
    expect(cross(session, 1).kind).toBe("checkpoint");

    expect(session.requestRecovery()).toEqual({
      position: { x: 1, y: 0, z: 0 },
      rotation: { x: 0, y: 90, z: 0 },
    });
    expect(session.snapshot.state).toBe("recovering");
    session.advanceTime(0.2);
    expect(session.snapshot.elapsedRaceMicroseconds).toBe(200_000);
    expect(session.pause()).toBe(true);
    session.advanceTime(1);
    expect(session.snapshot.recoveryRemainingMicroseconds).toBe(300_000);
    expect(session.resume()).toBe(true);
    session.advanceTime(2);
    expect(session.snapshot).toMatchObject({
      elapsedRaceMicroseconds: 200_000,
      recoveryRemainingMicroseconds: 300_000,
      resumedAtElapsedMicroseconds: 500_000,
      state: "recovering",
    });
    session.advanceTime(0.3);
    expect(session.snapshot).toMatchObject({
      elapsedRaceMicroseconds: 500_000,
      recoveryRemainingMicroseconds: 0,
      state: "racing",
    });
  });

  test("keeps earlier accepted anchors as ordered recovery fallbacks", () => {
    const session = new RaceSession(config());
    startRace(session);
    expect(cross(session, 1).kind).toBe("checkpoint");
    expect(cross(session, 2).kind).toBe("checkpoint");

    expect(session.snapshot.recoveryCandidates.map(({ id }) => id)).toEqual([
      "checkpoint-2",
      "checkpoint-1",
      "start",
    ]);

    expect(cross(session, 3).kind).toBe("lap");
    expect(session.snapshot.recoveryCandidates.map(({ id }) => id)).toEqual([
      "start",
    ]);
  });

  test("charges explicitly discarded active simulation time", () => {
    const session = new RaceSession(config());
    startRace(session);

    session.advanceTime(0.75);

    expect(session.snapshot.elapsedRaceMicroseconds).toBe(750_000);
  });

  test("charges final-frame discarded time to the finished race and final lap", () => {
    const session = new RaceSession(config());
    startRace(session);

    for (let lap = 0; lap < 2; lap += 1) {
      session.advanceTime(5 + lap);
      expect(cross(session, 1).kind).toBe("checkpoint");
      expect(cross(session, 2).kind).toBe("checkpoint");
      expect(cross(session, 3).kind).toBe(lap === 0 ? "lap" : "finished");
    }

    expect(session.accountFinalFrameDiscardedTime(0.4)).toBe(true);
    expect(session.snapshot).toMatchObject({
      completedLapMicroseconds: [5_000_000, 6_400_000],
      elapsedRaceMicroseconds: 11_400_000,
      state: "finished",
    });
    expect(() => session.accountFinalFrameDiscardedTime(Number.NaN)).toThrow(
      "Race time increments must be finite and non-negative",
    );
  });

  test("catches a late start up to the room's race time", () => {
    const session = new RaceSession(config());
    expect(session.catchUpToRoomTime(-3_000_000)).toBe(0);
    session.markReady();
    session.startCountdown();
    // The countdown starts 1.2 s late, so it begins at -1.8 s.
    expect(session.catchUpToRoomTime(-1_800_000)).toBe(1_200_000);
    expect(session.snapshot.countdownRemainingMicroseconds).toBe(1_800_000);
    // A hitch carries it past the start into racing.
    expect(session.catchUpToRoomTime(250_000)).toBe(2_050_000);
    expect(session.snapshot).toMatchObject({
      elapsedRaceMicroseconds: 250_000,
      state: "racing",
    });
    // It never rewinds.
    expect(session.catchUpToRoomTime(100_000)).toBe(0);
    expect(session.snapshot.elapsedRaceMicroseconds).toBe(250_000);
    expect(() => session.catchUpToRoomTime(Number.NaN)).toThrow();
  });

  test("leaves a frame's jitter alone, then catches up all of it", () => {
    const session = new RaceSession(config());
    startRace(session);
    session.advanceTime(1);
    expect(session.catchUpToRoomTime(1_040_000, 50_000)).toBe(0);
    expect(session.catchUpToRoomTime(1_060_000, 50_000)).toBe(60_000);
    expect(session.snapshot.elapsedRaceMicroseconds).toBe(1_060_000);
  });

  test("keeps the room's race running through a pause and resume", () => {
    const session = new RaceSession(config());
    startRace(session);
    session.advanceTime(2);
    session.pause();
    session.advanceTime(5);
    expect(session.catchUpToRoomTime(7_000_000)).toBe(5_000_000);
    expect(session.snapshot).toMatchObject({
      elapsedRaceMicroseconds: 7_000_000,
      state: "paused",
    });
    session.resume();
    session.advanceTime(1.5);
    expect(session.snapshot.state).toBe("racing");
    // The resume hold counted as room time too.
    expect(session.catchUpToRoomTime(8_500_000)).toBe(1_500_000);
    expect(session.snapshot.elapsedRaceMicroseconds).toBe(8_500_000);
  });

  test("starts the race while paused in the countdown", () => {
    const session = new RaceSession(config());
    session.markReady();
    session.startCountdown();
    session.advanceTime(1);
    session.pause();
    expect(session.catchUpToRoomTime(-1_000_000)).toBe(1_000_000);
    expect(session.snapshot).toMatchObject({
      countdownRemainingMicroseconds: 1_000_000,
      resumableState: "countdown",
    });
    expect(session.catchUpToRoomTime(500_000)).toBe(1_500_000);
    expect(session.snapshot).toMatchObject({
      countdownRemainingMicroseconds: 0,
      elapsedRaceMicroseconds: 500_000,
      resumableState: "racing",
      state: "paused",
    });
    // Racing began without the kart, so it resumes through the hold.
    expect(session.resume()).toBe(true);
    expect(session.snapshot.state).toBe("resuming");
  });

  test("finishes a paused recovery on the room's clock", () => {
    const session = new RaceSession(config());
    startRace(session);
    session.requestRecovery();
    session.advanceTime(0.2);
    session.pause();
    expect(session.catchUpToRoomTime(1_000_000)).toBe(800_000);
    expect(session.snapshot).toMatchObject({
      elapsedRaceMicroseconds: 1_000_000,
      recoveryRemainingMicroseconds: 0,
      resumableState: "racing",
    });
  });
});

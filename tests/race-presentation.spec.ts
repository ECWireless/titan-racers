import { expect, test } from "@playwright/test";

import {
  createLoadingRacePresentationSnapshot,
  createRacePresentationSnapshot,
  formatRaceSpeed,
  formatRaceTime,
  isIncompleteLapRoute,
  racePresentationSnapshotsEqual,
  resolveRaceSpeedUnit,
} from "../src/game/race/race-presentation";
import type {
  RaceProgressionResult,
  RaceSessionSnapshot,
} from "../src/game/race/race-session";

function snapshot(
  overrides: Partial<RaceSessionSnapshot> = {},
): RaceSessionSnapshot {
  return {
    activeRecovery: {
      id: "start",
      transform: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
    },
    completedLapMicroseconds: [],
    countdownRemainingMicroseconds: 3_000_000,
    currentLap: 1,
    elapsedRaceMicroseconds: 0,
    expectedTargetId: "checkpoint-1",
    freeDrive: false,
    lapCount: 2,
    recoveryCandidates: [],
    recoveryRemainingMicroseconds: 0,
    resumableState: null,
    resumeCountdownRemainingMicroseconds: 0,
    resumedAtElapsedMicroseconds: null,
    state: "countdown",
    ...overrides,
  };
}

test.describe("race presentation", () => {

  test("formats deterministic race times without rounding ahead", () => {
    expect(formatRaceTime(0)).toBe("0:00.0");
    expect(formatRaceTime(61_999_999)).toBe("1:01.9");
    expect(formatRaceTime(61_999_999, 3)).toBe("1:01.999");
    expect(formatRaceTime(Number.NaN)).toBe("0:00.0");
  });

  test("formats speed from SI runtime values using locale-derived display units", () => {
    expect(resolveRaceSpeedUnit(["en-US"])).toBe("mph");
    expect(resolveRaceSpeedUnit(["cy-GB"])).toBe("mph");
    expect(resolveRaceSpeedUnit(["en-CA"])).toBe("km/h");
    expect(resolveRaceSpeedUnit(["fr-FR"])).toBe("km/h");
    expect(resolveRaceSpeedUnit(["not_a_locale", "de-DE"])).toBe("km/h");
    expect(resolveRaceSpeedUnit([])).toBe("km/h");

    expect(formatRaceSpeed(10, "mph")).toBe(22);
    expect(formatRaceSpeed(10, "km/h")).toBe(36);
    expect(formatRaceSpeed(-10, "mph")).toBe(22);
    expect(formatRaceSpeed(Number.NaN, "km/h")).toBe(0);
  });

  test("creates a non-authoritative loading state without a race session", () => {
    expect(createLoadingRacePresentationSnapshot()).toEqual({
      announcement: "",
      countdownValue: null,
      cue: null,
      currentLap: 1,
      elapsedTime: "0:00.0",
      fastestLap: null,
      freeDrive: false,
      lapCount: 1,
      lapTimes: [],
      state: "loading",
    });
  });

  test("projects countdown, progress, recovery, and finish states", () => {
    expect(
      createRacePresentationSnapshot(
        snapshot({ countdownRemainingMicroseconds: 2_000_001 }),
      ),
    ).toMatchObject({
      announcement: "Race starts in 3",
      countdownValue: 3,
      cue: "3",
      elapsedTime: "0:00.0",
    });

    const checkpointResult: RaceProgressionResult = {
      checkpointId: "checkpoint-1",
      kind: "checkpoint",
    };
    expect(
      createRacePresentationSnapshot(
        snapshot({
          countdownRemainingMicroseconds: 0,
          elapsedRaceMicroseconds: 1_250_000,
          expectedTargetId: "checkpoint-2",
          state: "racing",
        }),
        checkpointResult,
      ),
    ).toMatchObject({
      announcement: "",
      cue: null,
      elapsedTime: "0:01.2",
    });

    expect(
      createRacePresentationSnapshot(
        snapshot({
          countdownRemainingMicroseconds: 0,
          elapsedRaceMicroseconds: 3_500_000,
          state: "recovering",
        }),
      ),
    ).toMatchObject({
      announcement: "Recovering kart",
      cue: null,
      state: "recovering",
    });

    expect(
      createRacePresentationSnapshot(
        snapshot({
          completedLapMicroseconds: [6_125_000, 5_750_000],
          countdownRemainingMicroseconds: 0,
          currentLap: 2,
          elapsedRaceMicroseconds: 11_875_000,
          expectedTargetId: null,
          state: "finished",
        }),
      ),
    ).toMatchObject({
      announcement: "Race finished in 0:11.875",
      elapsedTime: "0:11.875",
      fastestLap: 1,
      lapTimes: ["0:06.125", "0:05.750"],
      state: "finished",
    });
  });

  test("projects the resume countdown and a Go cue after it", () => {
    expect(
      createRacePresentationSnapshot(
        snapshot({
          countdownRemainingMicroseconds: 0,
          currentLap: 2,
          elapsedRaceMicroseconds: 20_000_000,
          resumableState: "racing",
          resumeCountdownRemainingMicroseconds: 1_000_001,
          state: "resuming",
        }),
      ),
    ).toMatchObject({
      announcement: "Resuming in 3",
      countdownValue: 3,
      cue: "3",
    });
    expect(
      createRacePresentationSnapshot(
        snapshot({
          countdownRemainingMicroseconds: 0,
          resumableState: "racing",
          resumeCountdownRemainingMicroseconds: 400_000,
          state: "resuming",
        }),
      ).cue,
    ).toBe("1");

    const resumed = {
      countdownRemainingMicroseconds: 0,
      currentLap: 2,
      resumedAtElapsedMicroseconds: 20_000_000,
      state: "racing" as const,
    };
    expect(
      createRacePresentationSnapshot(
        snapshot({ ...resumed, elapsedRaceMicroseconds: 20_500_000 }),
      ),
    ).toMatchObject({ announcement: "Go", cue: "Go!" });
    expect(
      createRacePresentationSnapshot(
        snapshot({ ...resumed, elapsedRaceMicroseconds: 22_000_000 }),
      ).cue,
    ).toBeNull();
  });

  test("shows a free drive no clock and no lap cue, and stops redrawing it as the clock runs", () => {
    const freeDrive = {
      countdownRemainingMicroseconds: 0,
      currentLap: 2,
      completedLapMicroseconds: [30_000_000],
      freeDrive: true,
      state: "racing" as const,
    };
    const shown = createRacePresentationSnapshot(
      snapshot({ ...freeDrive, elapsedRaceMicroseconds: 30_500_000 }),
    );
    expect(shown).toMatchObject({
      announcement: "",
      cue: null,
      elapsedTime: "",
      freeDrive: true,
    });
    expect(
      racePresentationSnapshotsEqual(
        shown,
        createRacePresentationSnapshot(
          snapshot({ ...freeDrive, elapsedRaceMicroseconds: 95_000_000 }),
        ),
      ),
    ).toBe(true);
  });

  test("announces a lap that skipped part of the route", () => {
    const skipped: RaceProgressionResult = {
      kind: "rejected",
      reason: "out-of-order",
    };
    expect(isIncompleteLapRoute(skipped)).toBe(true);
    expect(
      isIncompleteLapRoute({ kind: "rejected", reason: "lifecycle-inactive" }),
    ).toBe(false);
    expect(
      createRacePresentationSnapshot(snapshot({ state: "racing" }), skipped)
        .announcement,
    ).toBe("Lap route incomplete");
  });

  test("compares projected values instead of object identity", () => {
    const first = createRacePresentationSnapshot(snapshot());
    const equivalent = createRacePresentationSnapshot(snapshot());
    const changed = createRacePresentationSnapshot(
      snapshot({ countdownRemainingMicroseconds: 1_900_000 }),
    );

    expect(racePresentationSnapshotsEqual(first, equivalent)).toBe(true);
    expect(racePresentationSnapshotsEqual(first, changed)).toBe(false);
  });
});

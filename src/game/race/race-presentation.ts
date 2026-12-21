import {
  RESUME_COUNTDOWN_STEP_MICROSECONDS,
  type RaceProgressionResult,
  type RaceSessionSnapshot,
} from "./race-session";

export type RacePresentationSnapshot = {
  announcement: string;
  countdownValue: number | null;
  cue: string | null;
  currentLap: number;
  elapsedTime: string;
  /** The fastest completed lap's index, once there are two to compare. */
  fastestLap: number | null;
  /** The race was left for a free drive: its lap and clock are not shown. */
  freeDrive: boolean;
  lapCount: number;
  lapTimes: string[];
  state: RaceSessionSnapshot["state"];
};

const MICROSECONDS_PER_SECOND = 1_000_000;
const GO_CUE_MICROSECONDS = 1_200_000;
const LAP_CUE_MICROSECONDS = 1_300_000;
const METERS_PER_SECOND_TO_KILOMETERS_PER_HOUR = 3.6;
const METERS_PER_SECOND_TO_MILES_PER_HOUR = 2.236_936_292_054_4;
const MILES_PER_HOUR_REGIONS = new Set(["GB", "US"]);

export type RaceSpeedUnit = "km/h" | "mph";

export function resolveRaceSpeedUnit(
  locales: readonly string[],
): RaceSpeedUnit {
  for (const locale of locales) {
    try {
      const region = new Intl.Locale(locale).maximize().region;
      if (region) {
        return MILES_PER_HOUR_REGIONS.has(region) ? "mph" : "km/h";
      }
    } catch {
      // Ignore malformed preferences and continue to the next locale.
    }
  }

  return "km/h";
}

export function formatRaceSpeed(
  metersPerSecond: number,
  unit: RaceSpeedUnit,
) {
  const safeSpeed = Number.isFinite(metersPerSecond)
    ? Math.abs(metersPerSecond)
    : 0;
  const conversion =
    unit === "mph"
      ? METERS_PER_SECOND_TO_MILES_PER_HOUR
      : METERS_PER_SECOND_TO_KILOMETERS_PER_HOUR;

  return Math.round(safeSpeed * conversion);
}

export function createLoadingRacePresentationSnapshot(): RacePresentationSnapshot {
  return {
    announcement: "",
    countdownValue: null,
    cue: null,
    currentLap: 1,
    elapsedTime: "0:00.0",
    lapCount: 1,
    fastestLap: null,
    freeDrive: false,
    lapTimes: [],
    state: "loading",
  };
}

export function formatRaceTime(microseconds: number, precision = 1) {
  const safeMicroseconds = Number.isFinite(microseconds)
    ? Math.max(0, Math.floor(microseconds))
    : 0;
  const minutes = Math.floor(safeMicroseconds / (60 * MICROSECONDS_PER_SECOND));
  const seconds = Math.floor(
    (safeMicroseconds % (60 * MICROSECONDS_PER_SECOND)) /
      MICROSECONDS_PER_SECOND,
  );
  const fractionScale = 10 ** precision;
  const fraction = Math.floor(
    ((safeMicroseconds % MICROSECONDS_PER_SECOND) * fractionScale) /
      MICROSECONDS_PER_SECOND,
  );

  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(fraction).padStart(precision, "0")}`;
}

function getCurrentLapMicroseconds(snapshot: RaceSessionSnapshot) {
  const completedTime = snapshot.completedLapMicroseconds.reduce(
    (total, lapTime) => total + lapTime,
    0,
  );

  return Math.max(0, snapshot.elapsedRaceMicroseconds - completedTime);
}

function getCountdownValue(snapshot: RaceSessionSnapshot) {
  if (snapshot.state === "countdown") {
    return Math.max(
      1,
      Math.ceil(
        snapshot.countdownRemainingMicroseconds / MICROSECONDS_PER_SECOND,
      ),
    );
  }
  if (snapshot.state === "resuming") {
    return Math.max(
      1,
      Math.ceil(
        snapshot.resumeCountdownRemainingMicroseconds /
          RESUME_COUNTDOWN_STEP_MICROSECONDS,
      ),
    );
  }

  return null;
}

function showsGoCue(snapshot: RaceSessionSnapshot) {
  if (snapshot.state !== "racing") {
    return false;
  }
  if (snapshot.resumedAtElapsedMicroseconds !== null) {
    return (
      snapshot.elapsedRaceMicroseconds - snapshot.resumedAtElapsedMicroseconds <
      GO_CUE_MICROSECONDS
    );
  }

  return (
    snapshot.currentLap === 1 &&
    snapshot.elapsedRaceMicroseconds < GO_CUE_MICROSECONDS
  );
}

function getCue(snapshot: RaceSessionSnapshot) {
  const countdownValue = getCountdownValue(snapshot);
  if (countdownValue !== null) {
    return String(countdownValue);
  }
  if (showsGoCue(snapshot)) {
    return "Go!";
  }
  if (
    snapshot.state === "racing" &&
    !snapshot.freeDrive &&
    snapshot.currentLap > 1 &&
    getCurrentLapMicroseconds(snapshot) < LAP_CUE_MICROSECONDS
  ) {
    return `Lap ${snapshot.currentLap}`;
  }

  return null;
}

/** A rejected lap that skipped part of the route, which the race announces. */
export function isIncompleteLapRoute(result: RaceProgressionResult) {
  return (
    result.kind === "rejected" &&
    (result.reason === "finish-before-checkpoints" ||
      result.reason === "out-of-order")
  );
}

function getAnnouncement(
  snapshot: RaceSessionSnapshot,
  result: RaceProgressionResult,
) {
  if (snapshot.state === "countdown") {
    return `Race starts in ${getCountdownValue(snapshot)}`;
  }
  if (snapshot.state === "resuming") {
    return `Resuming in ${getCountdownValue(snapshot)}`;
  }
  if (snapshot.state === "recovering") {
    return "Recovering kart";
  }
  if (snapshot.state === "finished") {
    return `Race finished in ${formatRaceTime(snapshot.elapsedRaceMicroseconds, 3)}`;
  }
  if (result.kind === "lap") {
    return `Lap ${snapshot.currentLap} of ${snapshot.lapCount}`;
  }
  if (isIncompleteLapRoute(result)) {
    return "Lap route incomplete";
  }
  if (showsGoCue(snapshot)) {
    return "Go";
  }

  return "";
}

function fastestLapIndex(laps: readonly number[]) {
  if (laps.length < 2) return null;
  return laps.indexOf(Math.min(...laps));
}

export function createRacePresentationSnapshot(
  snapshot: RaceSessionSnapshot,
  result: RaceProgressionResult = { kind: "none" },
): RacePresentationSnapshot {
  return {
    announcement: getAnnouncement(snapshot, result),
    countdownValue: getCountdownValue(snapshot),
    cue: getCue(snapshot),
    currentLap: snapshot.currentLap,
    // A free drive's clock runs on unseen, and does not redraw the race.
    elapsedTime: snapshot.freeDrive
      ? ""
      : formatRaceTime(
          snapshot.elapsedRaceMicroseconds,
          snapshot.state === "finished" ? 3 : 1,
        ),
    fastestLap: fastestLapIndex(snapshot.completedLapMicroseconds),
    freeDrive: snapshot.freeDrive,
    lapCount: snapshot.lapCount,
    lapTimes: snapshot.completedLapMicroseconds.map((lapTime) =>
      formatRaceTime(lapTime, 3),
    ),
    state: snapshot.state,
  };
}

export function racePresentationSnapshotsEqual(
  left: RacePresentationSnapshot,
  right: RacePresentationSnapshot,
) {
  return (
    left.announcement === right.announcement &&
    left.countdownValue === right.countdownValue &&
    left.cue === right.cue &&
    left.currentLap === right.currentLap &&
    left.elapsedTime === right.elapsedTime &&
    left.fastestLap === right.fastestLap &&
    left.freeDrive === right.freeDrive &&
    left.lapCount === right.lapCount &&
    left.state === right.state &&
    left.lapTimes.length === right.lapTimes.length &&
    left.lapTimes.every((lapTime, index) => lapTime === right.lapTimes[index])
  );
}

export const SANDBOX_COURSE_ID = "rough-course";
export const FALLS_VIEW_PARK_COURSE_ID = "falls-view-park";
/** The village course, a blockout until it is dressed and published. */
export const LONGERON_CROSSING_COURSE_ID = "longeron-crossing";

/** Courses with a bundled seed, which admins edit and runs may record. */
export const OFFICIAL_COURSE_IDS = [
  SANDBOX_COURSE_ID,
  FALLS_VIEW_PARK_COURSE_ID,
  LONGERON_CROSSING_COURSE_ID,
] as const;
export type OfficialCourseId = (typeof OFFICIAL_COURSE_IDS)[number];

export function isOfficialCourseId(id: unknown): id is OfficialCourseId {
  return OFFICIAL_COURSE_IDS.includes(id as OfficialCourseId);
}

/**
 * Courses telemetry accepts: the official courses plus the time trial's ID
 * before PR 4.3.4, which clients on an older build still send.
 */
export const TELEMETRY_COURSE_IDS = [
  ...OFFICIAL_COURSE_IDS,
  "agricultural-zone",
] as const;

/**
 * The courses players race, in the order they are offered. The sandbox stays
 * the editor and physics course, and kart test drives use it. Each listed
 * course has a leaderboard; the sandbox never does.
 */
export const RACE_COURSE_IDS = [
  FALLS_VIEW_PARK_COURSE_ID,
  LONGERON_CROSSING_COURSE_ID,
] as const;
export type RaceCourseId = (typeof RACE_COURSE_IDS)[number];

/** The course offered first, and alone when the others cannot be known. */
export const DEFAULT_RACE_COURSE_ID: RaceCourseId = RACE_COURSE_IDS[0];

/**
 * The course a link from before links named one means: Falls View Park, the
 * only course then, whatever is offered first now.
 */
export const LEGACY_LINK_COURSE_ID: RaceCourseId = FALLS_VIEW_PARK_COURSE_ID;

export function isRaceCourseId(id: unknown): id is RaceCourseId {
  return RACE_COURSE_IDS.includes(id as RaceCourseId);
}

/** A course's picture wherever it is chosen, captured from the game. */
export const COURSE_THUMBNAILS: Partial<Record<string, string>> = {
  [FALLS_VIEW_PARK_COURSE_ID]: "/images/courses/falls-view-park.webp",
  [LONGERON_CROSSING_COURSE_ID]: "/images/courses/longeron-crossing.webp",
};

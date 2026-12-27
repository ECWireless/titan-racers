import { type FrameJobs, NEXT_FRAME, sliceSteps, type Steps } from "../runtime/frame-jobs";
import { BUNDLED_COURSE_DOCUMENTS, type CourseDocument } from "./course-document";
import { FALLS_VIEW_PARK_COURSE_ID, LONGERON_CROSSING_COURSE_ID } from "./course-ids";
import { loadBackRoadModelMeshes, loadRiverRoadModelMeshes } from "./course-model-meshes";
import { type CourseParts, loadCourseParts } from "./course-parts";
import { PIPE_CHANGE } from "./course-pipe";
import { hasRiverRoad } from "./course-river-road-plan";
import { hasBackRoad } from "./course-world";
import { CourseNotPublishedError, loadPublishedCourse, type RaceCourse } from "./published-course";

// How a race's kart goes from one course to the other (PR 8.9.3): the
// other course fetched as the kart drives out on the back road, and all of it
// worked out that can be while the first still stands, the screen across the
// pipe opened once that is done, and, past the pipe's middle, the
// one course taken away and the other built while the kart drives on. When
// each happens is decided here; what it does to the race is the race's own
// (solo-time-trial-canvas.tsx), handed in.

/** A course that can be driven in to: its document, its published revision (null for the seed), and all that is fetched to build it. */
export type CrossingCourse = RaceCourse & { parts: CourseParts };

/** How long after each failed fetch the next is tried, in seconds of frames drawn; the last again and again. */
const RETRY_SECONDS = [2, 4, 8, 15] as const;

/**
 * The course at the other end of a course's pipe, by its id; null if it has
 * none, as where either course has no back road.
 */
export function getCourseAcross(document: CourseDocument) {
  const pair = [LONGERON_CROSSING_COURSE_ID, FALLS_VIEW_PARK_COURSE_ID] as const;
  const other = pair.find((id) => id !== document.courseId);
  const isOneOfThem = pair.some((id) => id === document.courseId);
  return isOneOfThem && other && hasBackRoad(document) && hasBackRoad(BUNDLED_COURSE_DOCUMENTS[other]) ? other : null;
}

/**
 * Fetches a course to drive in to: its document as the race's own course
 * came (the published one, or its seed if it has never been published), at
 * the time of day of `sameDayAs`, and every file it and its road are built
 * from. Rejects if any of them fails, a picture included: a course is built
 * without its pictures only when it is the one a race starts on. Rejects
 * too, before its files are asked for, once it is not `isWanted`.
 */
export async function loadCourseAcross(
  courseId: keyof typeof BUNDLED_COURSE_DOCUMENTS,
  sameDayAs: CourseDocument,
  isWanted: () => boolean = () => true,
): Promise<CrossingCourse> {
  const { document: published, revision } = await loadPublishedCourse(courseId).catch((error: unknown): RaceCourse => {
    if (error instanceof CourseNotPublishedError) return { document: BUNDLED_COURSE_DOCUMENTS[courseId], revision: null };
    throw error;
  });
  // A race that has ended asks for no pictures: one that never came would be waited for by the next.
  if (!isWanted()) throw new Error("The course across is no longer wanted.");
  if (!hasBackRoad(published)) throw new Error("The course across has no back road.");
  const { mirrorAngle } = sameDayAs.enclosure;
  const document = { ...published, enclosure: { ...published.enclosure, mirrorAngle } };
  const [parts] = await Promise.all([loadCourseParts(document), hasRiverRoad(document.enclosure) ? loadRiverRoadModelMeshes() : loadBackRoadModelMeshes()]);
  if (parts.modelMeshFailure) throw parts.modelMeshFailure.error;
  const wanting = !parts.surfaceImages || (parts.drawsKit && !parts.kitImages) || (parts.orchardImages === null && !hasRiverRoad(document.enclosure));
  if (wanting) throw new Error("A picture of the course across did not come.");
  return { document, parts, revision };
}

/** How long a load may go without coming, in seconds of frames drawn, before it counts as failed: long enough for a slow phone's. */
const LOAD_SECONDS = 45;

/** How far short of the middle, or past it, a kart is set down that was on that side of it, in meters. */
const SET_DOWN_OFF = 0.5;

/** What a crossing does to the race. */
export type CrossingRace = {
  /**
   * All of the new course stands and has been drawn: the kart, and all that
   * goes with it, is taken into it, at once. How far in from its mouth the
   * kart then is, in meters, or null out of the pipe.
   */
  arrive: () => number | null;
  /**
   * Takes the course the kart came from away and builds the other whole, out
   * of its sight, and draws it. Begun again after a failure, it first takes
   * away whatever the last try left.
   */
  build: (course: CrossingCourse) => Steps;
  /** Whether all that `prepare` asked of the graphics card is done, and the pipe can be seen: until then, and for good if it never can, the screen stays shut. */
  isSettled: () => boolean;
  /** Works out what it can of a course to be built, while the one the kart is on still stands. */
  prepare: (course: CrossingCourse) => Steps;
  /** It cannot be built: the race cannot go on. */
  fail: (error: unknown) => void;
  /** A frame has been drawn in the new course: its mouth may be seen. */
  uncover: () => void;
};

/**
 * One race's crossings, there and back, as often as its kart makes them.
 * The race says each frame whether its kart is out on a back road (`frame`),
 * and each step how deep in the pipe it is (`step`).
 */
export function createCourseCrossing({
  first,
  jobs,
  letGo,
  load,
  onStep,
  race,
}: {
  /** The course the race was started on. */
  first: CrossingCourse;
  jobs: Pick<FrameJobs, "run">;
  /** Fetches the other one (loadCourseAcross). */
  load: () => Promise<CrossingCourse>;
  /** Stops waiting for whatever pictures a load still waits for: the next asks for them afresh. */
  letGo: () => void;
  /** Hears how long each step of preparing out on the road took, in milliseconds. */
  onStep?: (ms: number) => void;
  race: CrossingRace;
}) {
  // The course the kart is on, and the other, once it has been fetched: kept
  // from then on, so the way back waits for nothing.
  let here = first;
  let across: CrossingCourse | null = null;
  // The load now waited for, if any, and for how long it has been.
  let loading: object | null = null;
  let waited = 0;
  let failures = 0;
  let wait = 0;
  let destroyed = false;
  // The working out of the other course, now that it is here: part done, or
  // all; and whether the pipe has been opened for it, once and for all.
  let preparing: ReturnType<typeof sliceSteps> | null = null;
  let prepared = false;
  let opened = false;
  // Between the two courses; and whether the kart has been taken into the new one.
  let changing = false;
  let arrived = false;
  let tries = 0;
  // How far in the change begins.
  let middle: number = PIPE_CHANGE.middle;
  /**
   * A kart put `depth` in, not driven there, is on no way over the middle:
   * that is `past` farther in, if that is deeper, so it is not a kart's
   * length of backing up from where it was set down.
   */
  const putAt = (depth: number | null) => {
    middle = depth === null ? PIPE_CHANGE.middle : Math.max(middle, depth + PIPE_CHANGE.past);
  };
  /** Nothing is said: the screen stays shut, and it is tried again. */
  const waitAgain = () => {
    wait = RETRY_SECONDS[Math.min(failures, RETRY_SECONDS.length - 1)]!;
    failures += 1;
  };
  const failLoad = () => {
    loading = null;
    waitAgain();
  };
  /** Works at the other course for about `budgetMs`, and opens the pipe once it is ready. */
  const prepareFor = (course: CrossingCourse, budgetMs: number) => {
    if (!prepared) {
      try {
        preparing ??= sliceSteps(race.prepare(course), undefined, onStep);
        if (!preparing.advance(budgetMs)) return;
      } catch (error) {
        console.error("Unable to prepare the course across; trying again", error);
        preparing = null;
        waitAgain();
        return;
      }
      preparing = null;
      prepared = true;
    }
    if (race.isSettled()) opened = true;
  };

  function* cross(): Steps {
    const to = across!;
    // A kart that turned round at once has come back sooner than that was done.
    if (!prepared) {
      const { steps } = preparing ?? sliceSteps(race.prepare(to));
      preparing = null;
      yield* steps;
      prepared = true;
    }
    yield* race.build(to);
    yield "handover";
    arrived = true;
    const depth = race.arrive();
    [here, across] = [to, here];
    prepared = false;
    middle = depth === null ? PIPE_CHANGE.middle : Math.max(PIPE_CHANGE.middle, depth + PIPE_CHANGE.past);
    yield NEXT_FRAME;
    race.uncover();
    changing = false;
  }
  const begin = () => {
    tries += 1;
    jobs.run(cross(), (error) => {
      if (destroyed) return;
      // Half-way into the new course there is nothing to go back to.
      if (arrived || tries > 1) race.fail(error);
      else {
        console.error("Unable to build the course across; trying again", error);
        begin();
      }
    });
  };

  return {
    /** Whether the old course is gone or going and the kart is not yet in the new one: nothing of either is near it, and neither mouth is to be reached. */
    get between() {
      return changing && !arrived;
    },
    /** Whether a change is under way. */
    get changing() {
      return changing;
    },
    /** What is fetched too late to matter is let go. */
    destroy() {
      destroyed = true;
      // Or the next race would wait for the same pictures.
      if (loading) letGo();
      loading = null;
      preparing?.steps.return();
      preparing = null;
    },
    /**
     * Each frame drawn, `seconds` after the last: out on the back road, the
     * other course is fetched, and fetched again until it comes, and then
     * prepared, for up to `budgetMs` of the frame, none if it has none left.
     */
    frame(seconds: number, onRoad: boolean, budgetMs: number) {
      if (destroyed) return;
      if (across) {
        if (!onRoad || changing) return;
        wait -= seconds;
        if (wait <= 0 && budgetMs > 0) prepareFor(across, budgetMs);
        return;
      }
      if (loading) {
        waited += seconds;
        // It may never answer at all, which is a failure like any other.
        if (waited > LOAD_SECONDS) {
          failLoad();
          letGo();
        }
        return;
      }
      if (!onRoad) return;
      wait -= seconds;
      if (wait > 0) return;
      const own = (loading = {});
      waited = 0;
      load().then(
        (course) => {
          if (loading === own) loading = null;
          // One given up that comes after all is as good.
          if (destroyed) return;
          across ??= course;
          wait = 0;
          failures = 0;
        },
        () => {
          if (loading === own) failLoad();
        },
      );
    },
    /** The course the kart is on, or going into. */
    get here() {
      return here;
    },
    /** Whether the other course is here and prepared, so the pipe may be driven through: from the first time on, for the rest of the race. */
    get ready() {
      return opened;
    },
    /** Where to set down a kart that is `depth` in, meant for `place`: there, but on the side of the middle it is on. */
    keepSide(depth: number, place: number) {
      return depth < middle ? Math.min(place, middle - SET_DOWN_OFF) : Math.max(place, middle + SET_DOWN_OFF);
    },
    /** The kart has been set down so far in, or out of the pipe (null): that begins no change. */
    setDown(depth: number | null) {
      if (!changing) putAt(depth);
    },
    /** Each step: how far in from the pipe's mouth the kart has gone, in meters, or null out of it. Once it drives past the middle, the change begins. */
    step(depth: number | null) {
      if (changing) return;
      if (depth === null) middle = PIPE_CHANGE.middle;
      else if (depth >= middle && across && opened) {
        changing = true;
        arrived = false;
        tries = 0;
        begin();
      }
    },
  };
}

export type CourseCrossing = ReturnType<typeof createCourseCrossing>;

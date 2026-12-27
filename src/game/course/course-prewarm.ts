import { growCourseHedgeGeometry } from "./course-hedge-geometry";
import { growCourseKitGeometry } from "./course-building-kit";
import { getCourseClearingGround, getCourseClearingLane } from "./course-clearing";
import { growCourseParkGeometry } from "./course-park";
import { getHabitatLight } from "../enclosure/habitat-light";
import { getApprovedEnclosure, sceneLux } from "../enclosure/island-three";
import { type CourseDocument, getCourseInteriorKind } from "./course-document";
import { createCourseInteriorAtlasPixels } from "./course-interior";
import { courseLampLux } from "./course-lamps";
import { getCourseOrchard } from "./course-orchard";
import { loadCourseModelMeshes, needsCourseModelMeshes } from "./course-model-meshes";
import { getCourseSignGlyphs } from "./course-sign";
import { prewarmCourseSurfacePixels } from "./course-surface-materials";
import {
  createNurseryStakeGeometry,
  createNurseryTreeGeometry,
  NURSERY_TREE_VARIANTS,
} from "./course-tree-geometry";

/**
 * Builds the CPU-side parts of a race on this course while the page is
 * otherwise idle, such as the home screen while a kart is chosen: the
 * finishes' pixels, the habitat's light and its environment atlas, a
 * house's rooms' atlas, the planting's and kit buildings' geometry, its
 * clearing's ground, its orchard, and its signs' letters. Each is cached
 * per page, so a race on the same course finds it ready, or part built.
 * Steps run while the page is idle, or, where the browser cannot say
 * (Safari), in short slices with the page free between them, once the
 * player has not touched or typed for half a second; the returned function
 * stops any not yet run. The modelled objects' mesh files, if the course
 * draws any, start loading at once, and the kit's buildings wait for them.
 */
// Where the browser cannot report idle time, how long after the player's
// last touch or key a slice may run.
const QUIET_MS = 500;
// How long the park, hedges, and kit grow in one step, and, where the
// browser cannot report idle time, how long a slice of steps lasts: short
// enough not to delay a tap.
const PARK_SLICE_MS = 8;
// Where the browser cannot report idle time, the page's rest after a
// slice: as long as the slice ran, so steps take about half its time, and
// never less than this, so a frame can draw between.
const REST_MS = 8;

export function prewarmCourseScene(document: CourseDocument) {
  // Whether the mesh files came: null until known. A failed load is
  // reported by the race, which asks for the files again.
  let meshes: boolean | null = needsCourseModelMeshes(document) ? null : false;
  const orchard = () => getCourseOrchard(document.enclosure, document.objects);
  const kit = (budgetMs: number) => growCourseKitGeometry(document, budgetMs) !== null;
  // The kit waits for its files, the rest going on meanwhile.
  const waits = (step: (budgetMs: number) => unknown) => step === kit && meshes === null;
  // A step that returns false has more to do, and runs again. What the
  // race builds before its first frame comes first, as it is short and that
  // frame has the tighter allowance; then what the race takes after it, the
  // kit among them once its files are in.
  const steps: Array<(budgetMs: number) => unknown> = [
    ...prewarmCourseSurfacePixels,
    () => getHabitatLight(document.enclosure, courseLampLux(document)).atlasPixels(),
    // A house's rooms' light, with the light the race gives it; a tunnel's
    // costs little and is left to the race.
    ...(getCourseInteriorKind(document) === "room" ? [() => prewarmRoomAtlas(document)] : []),
    ...Array.from(
      { length: NURSERY_TREE_VARIANTS },
      (_, variant) => () => createNurseryTreeGeometry(variant),
    ),
    createNurseryStakeGeometry,
    () => getCourseClearingGround(document.enclosure, document.objects),
    // The park and the hedges are the longest of these, so each grows a
    // slice a step.
    (budgetMs) => growCourseParkGeometry(document, budgetMs) !== null,
    (budgetMs) => growCourseHedgeGeometry(document, budgetMs) !== null,
    ...(getCourseClearingLane(document.enclosure)
      ? [() => orchard().trees(), () => orchard().cards(), () => orchard().shade()]
      : []),
    ...(meshes === null ? [kit] : []),
    ...(document.objects.some((object) => object.sign !== undefined)
      ? [getCourseSignGlyphs]
      : []),
  ];
  let stopped = false;
  const idle = typeof window.requestIdleCallback === "function";
  let lastInput = -Infinity;
  const onInput = () => {
    lastInput = performance.now();
  };
  const inputs = ["keydown", "pointerdown"] as const;
  const stop = () => {
    stopped = true;
    if (!idle) inputs.forEach((type) => window.removeEventListener(type, onInput, true));
  };
  if (!idle) inputs.forEach((type) => window.addEventListener(type, onInput, true));
  const schedule = (restMs: number) =>
    idle
      ? window.requestIdleCallback(next, { timeout: 1_000 })
      : window.setTimeout(next, restMs);
  const next = (deadline?: IdleDeadline) => {
    if (stopped) return;
    const start = performance.now();
    if (!idle && start - lastInput < QUIET_MS) {
      schedule(lastInput + QUIET_MS - start);
      return;
    }
    // What the slice has left: the browser's idle time where it reports it.
    const left = () =>
      deadline ? deadline.timeRemaining() : PARK_SLICE_MS - (performance.now() - start);
    do {
      const index = steps.findIndex((step) => !waits(step));
      if (index < 0) break;
      if (steps[index]!(Math.min(PARK_SLICE_MS, Math.max(left(), 1))) !== false) {
        steps.splice(index, 1);
      }
    } while (steps.length > 0 && left() > 0);
    if (steps.length === 0) stop();
    // Asleep while only the kit is left, waiting for its files.
    else if (!steps.every(waits)) schedule(Math.max(REST_MS, performance.now() - start));
  };
  if (meshes === null) {
    void loadCourseModelMeshes().then(
      () => true,
      () => false,
    ).then((came) => {
      if (stopped) return;
      // Asleep if only the kit was left: woken now.
      const asleep = steps.every(waits);
      meshes = came;
      // Left to the race if they fail.
      if (!came) steps.splice(steps.indexOf(kit), 1);
      if (steps.length === 0) stop();
      else if (asleep) schedule(0);
    });
  }
  schedule(0);
  return stop;
}

/** A room course's interior atlas pixels, built as its race will ask for them. */
function prewarmRoomAtlas(document: CourseDocument) {
  const definition = getApprovedEnclosure(document.enclosure);
  if (!definition || !document.objects.some((object) => object.indoors)) return;
  const { adaptation, lampsOn } = getHabitatLight(document.enclosure, courseLampLux(document));
  createCourseInteriorAtlasPixels(document, sceneLux(definition), adaptation, lampsOn);
}

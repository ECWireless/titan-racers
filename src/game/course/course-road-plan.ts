import type { Parts } from "../runtime/keep-last";
import { type BackRoad, backRoadSteps } from "./course-back-road";
import type { CourseDocument } from "./course-document";
import { type RiverRoad, riverRoadSteps } from "./course-river-road";
import { hasRiverRoad } from "./course-river-road-plan";

type Road = BackRoad | RiverRoad;

// The road worked out ahead of its laying, if any: one, and all its slices,
// some tens of megabytes of numbers for the village's.
let ahead: { document: CourseDocument; left: Parts<Road | null> | null; road: Road | null } | null = null;

/**
 * Works out a course's back road before there is a scene to lay it in, for
 * up to `budgetMs`: its shape, then every slice of it, most of what laying
 * it costs. True once it is whole; it then waits for `takeRoadAhead`.
 */
export function growRoadAhead(document: CourseDocument, budgetMs: number) {
  if (ahead?.document !== document) ahead = { document, left: workOut(document), road: null };
  const { left } = ahead;
  if (!left) return true;
  const until = performance.now() + budgetMs;
  try {
    for (;;) {
      const part = left.next();
      if (part.done) {
        ahead.left = null;
        ahead.road = part.value;
        return true;
      }
      if (performance.now() >= until) return false;
    }
  } catch (error) {
    // Part done for good: the next to ask begins again.
    ahead = null;
    throw error;
  }
}

/** The road worked out ahead for a course, for the one who lays it: whole, or null. It is let go of here, and each slice as it is asked for. */
export function takeRoadAhead(document: CourseDocument) {
  if (ahead?.document !== document || ahead.left) return null;
  const { road } = ahead;
  ahead = null;
  return road;
}

/** Lets go of whatever is worked out and not taken, as when its race ends. */
export function dropRoadAhead() {
  ahead = null;
}

function* workOut(document: CourseDocument): Parts<Road | null> {
  const road: Road | null = yield* hasRiverRoad(document.enclosure) ? riverRoadSteps(document) : backRoadSteps(document);
  if (!road) return null;
  const made = new Map<number, ReturnType<Road["slice"]>>();
  for (let index = 0; index < road.sliceCount; index++) {
    yield;
    made.set(index, road.slice(index));
  }
  const slice = (index: number) => {
    const found = made.get(index);
    made.delete(index);
    return found ?? road.slice(index);
  };
  return { ...road, slice } as Road;
}

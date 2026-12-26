import type * as pc from "playcanvas";

import { getHabitatLight } from "../enclosure/habitat-light";
import { getApprovedEnclosure, sceneLux } from "../enclosure/island-three";
import type { ShaderLinks } from "../render/shader-links";
import type { Steps } from "../runtime/frame-jobs";
import { growCourseKitGeometry } from "./course-building-kit";
import { getCourseClearingLane, growCourseClearingFence, growCourseClearingGround } from "./course-clearing";
import type { CourseDocument } from "./course-document";
import { growCourseHedgeCutGeometry, growCourseHedgeGeometry } from "./course-hedge-geometry";
import { growCourseInteriorAtlasPixels } from "./course-interior";
import { courseLampLux } from "./course-lamps";
import { growOrchardCards, growOrchardShade, growOrchardTrees } from "./course-orchard";
import { growCourseParkGeometry } from "./course-park";
import type { CourseParts } from "./course-parts";
import { growRoadAhead } from "./course-road-plan";
import { courseShaderSteps } from "./course-shaders-ahead";
import { getCourseSignGlyphs } from "./course-sign";
import type { KeepTexture } from "./course-textures";
import { createNurseryStakeGeometry, createNurseryTreeGeometry, getCourseTreeInstances, NURSERY_TREE_VARIANTS } from "./course-tree-geometry";
import { growCourseBicycleGeometry } from "./course-trees";

/** How long a piece is worked at between one look at the clock and the next, in milliseconds. */
const PART_MS = 1;

/**
 * Does all of a course's building that needs nothing of it to stand: its
 * light, its shapes, its ground and its back road worked out as numbers, and
 * its shaders asked for. A race does it while its kart is out on the road to
 * the course, the other still standing about it, so that in the pipe between
 * them there is only the putting together left. Nothing here goes to the
 * graphics card but the shaders' text; each piece is kept where the course's
 * own building looks for it. What an earlier race has left there takes no
 * time.
 */
export function* prepareCourseSteps(
  app: pc.AppBase,
  { document, parts }: { document: CourseDocument; parts: CourseParts },
  race: { camera: pc.Entity; keepTexture: KeepTexture; links: Pick<ShaderLinks, "ahead"> },
): Steps {
  const { enclosure, objects } = document;
  /** Works at a piece, a millisecond a step, until it is whole. */
  function* piece(name: string, grow: (budgetMs: number) => unknown): Steps {
    do yield `${name} ahead`;
    while ((grow(PART_MS) ?? false) === false);
  }
  // The shapes first, as the shaders are asked for by what they hold, and
  // the shaders next, as they are then linked one by one while the rest is
  // done.
  yield* piece("park", (budgetMs) => growCourseParkGeometry(document, budgetMs));
  yield* piece("hedges", (budgetMs) => growCourseHedgeGeometry(document, budgetMs));
  yield* piece("hedge cuts", (budgetMs) => growCourseHedgeCutGeometry([document], budgetMs));
  if (parts.drawsKit) yield* piece("kit", (budgetMs) => growCourseKitGeometry(document, budgetMs));
  yield* courseShaderSteps(app, document, parts, race);

  const light = getHabitatLight(enclosure, courseLampLux(document));
  yield* piece("habitat light", (budgetMs) => light.growAtlasPixels(budgetMs));
  const definition = getApprovedEnclosure(enclosure);
  if (definition && objects.some((object) => object.indoors)) {
    yield* piece("interior light", (budgetMs) => growCourseInteriorAtlasPixels(document, sceneLux(definition), light.adaptation, light.lampsOn, budgetMs));
  }
  yield* piece("bicycles", (budgetMs) => growCourseBicycleGeometry([document], budgetMs));
  yield* piece("clearing ground", (budgetMs) => growCourseClearingGround(document, budgetMs) !== undefined);
  yield* piece("clearing fence", (budgetMs) => growCourseClearingFence(document, budgetMs));
  if (getCourseTreeInstances(document).length > 0) {
    for (let variant = 0; variant < NURSERY_TREE_VARIANTS; variant++) {
      yield "nursery tree ahead";
      createNurseryTreeGeometry(variant);
    }
    yield "nursery stakes ahead";
    createNurseryStakeGeometry();
  }
  if (getCourseClearingLane(enclosure)) {
    for (const grow of [growOrchardTrees, growOrchardCards, growOrchardShade]) {
      yield* piece("orchard", (budgetMs) => grow([enclosure, objects], budgetMs) !== undefined);
    }
  }
  if (objects.some((object) => object.sign !== undefined)) {
    yield "signs ahead";
    getCourseSignGlyphs();
  }
  yield* piece("road", (budgetMs) => growRoadAhead(document, budgetMs));
}

import type { CourseDocument } from "../course/course-document";
import type { CourseLooseObjects } from "../course/course-loose-objects";
import { getCourseLooseSound, getCourseLooseType } from "../course/course-loose-types";
import {
  getLooseSizeLevel,
  getObjectImpactMaterial,
  type ImpactMaterial,
  LooseAudioGate,
  PARK_IMPACT_MATERIALS,
} from "./race-audio-mapping";

/** What each of a course's objects sounds like, and which loose things it has. */
export function createCourseSounds(
  { objects }: Pick<CourseDocument, "objects">,
  courseLoose: Pick<CourseLooseObjects, "ids" | "movingIds"> | null,
) {
  // What each course object looks like, and how its solid ones sound.
  const courseLooks = new Map<string, string>(
    objects.map((object) => [object.id, object.visual.material]),
  );
  const solidImpactMaterials = new Map<string, ImpactMaterial>();
  // Drivable ground sounds only under a tipped kart: its body tumbling
  // onto it or sliding along it.
  // With its authoring order: where ground pieces overlap, the later one
  // is what shows. (Coarser than the wheels' resolver, which decides per
  // contact point: the kart takes the topmost piece it touches at all.)
  const groundImpactMaterials = new Map<
    string,
    { material: ImpactMaterial; order: number }
  >();
  objects.forEach((object, order) => {
    // Loose things sound of themselves (below).
    if (courseLoose?.movingIds.has(object.id)) return;
    // A park piece's colliders are its own (see course-park.ts).
    if (object.park) {
      solidImpactMaterials.set(object.id, PARK_IMPACT_MATERIALS[object.park]);
    }
    const role = object.collision?.role;
    if (!role) return;
    const material = getObjectImpactMaterial(object);
    if (role === "solid-obstacle") {
      solidImpactMaterials.set(object.id, material);
    } else {
      groundImpactMaterials.set(object.id, { material, order });
    }
  });
  // Each loose thing's own sound, in the order of their bodies, whose
  // contacts carry the things' ids.
  const looseNames = courseLoose?.ids() ?? [];
  const looseOrder = new Map(looseNames.map((id, index) => [id, index]));
  const looseObjects = new Map(
    objects.flatMap(({ id, loose }) => (loose ? [[id, loose] as const] : [])),
  );
  const looseSounds = looseNames.map((id) => {
    const type = looseObjects.get(id)!;
    const { mass } = getCourseLooseType(type)!;
    return { ...getCourseLooseSound(type.id)!, mass, size: getLooseSizeLevel(mass) };
  });
  return {
    courseLooks,
    groundImpactMaterials,
    looseAudioGate: new LooseAudioGate(looseSounds.length),
    looseNames,
    looseOrder,
    looseSounds,
    solidImpactMaterials,
  };
}

export type CourseSounds = ReturnType<typeof createCourseSounds>;

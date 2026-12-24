import { getCourseClearingLane } from "./course-clearing";
import { type CourseDocument, isDrawnByCourseKit } from "./course-document";
import { loadCourseModelMeshes, needsCourseModelMeshes } from "./course-model-meshes";
import { loadCourseOrchardImages } from "./course-orchard-scene";
import { loadCourseKitImages, loadCourseSurfaceImages } from "./course-surface-textures";

/**
 * Everything a course is built from that has to be fetched: its scanned
 * finishes, its orchard's leaves, and its models' files. A model file that
 * fails is handed back, not thrown, so that whoever builds the course can
 * say when it counts.
 */
export async function loadCourseParts(document: CourseDocument) {
  const drawsKit = document.objects.some(isDrawnByCourseKit);
  const [surfaceImages, orchardImages, kitImages, modelMeshFailure] = await Promise.all([
    loadCourseSurfaceImages(),
    getCourseClearingLane(document.enclosure) ? loadCourseOrchardImages() : null,
    drawsKit ? loadCourseKitImages() : null,
    needsCourseModelMeshes(document)
      ? loadCourseModelMeshes().then(() => null, (error: unknown) => ({ error }))
      : null,
  ]);
  return { drawsKit, kitImages, modelMeshFailure, orchardImages, surfaceImages };
}

export type CourseParts = Awaited<ReturnType<typeof loadCourseParts>>;

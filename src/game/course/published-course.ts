import type { CourseDocument } from "./course-document";
import { publishedCourseRuntimeSchema } from "./course-publication";

/** A course to race and its published revision, or null for the seed. */
export type RaceCourse = { document: CourseDocument; revision: number | null };

/** The course has never been published: only its seed can be raced. */
export class CourseNotPublishedError extends Error {}

// Only published revisions can count on the board, so these wait out a
// page busy loading the race; a server that is down still fails at once.
const PUBLISHED_LOAD_TIMEOUT_MS = 10_000;

/** A course as it is published now. */
export async function loadPublishedCourse(courseId: string): Promise<RaceCourse> {
  const response = await fetch(
    `/api/courses/${courseId}/published`,
    {
      cache: "no-store",
      signal: AbortSignal.timeout(PUBLISHED_LOAD_TIMEOUT_MS),
    },
  );
  if (response.status === 404) throw new CourseNotPublishedError("Course never published.");
  if (!response.ok) throw new Error("Published course unavailable.");
  const { document, revision } = publishedCourseRuntimeSchema.parse(
    await response.json(),
  );
  return { document, revision };
}

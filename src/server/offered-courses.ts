import { BUNDLED_COURSE_DOCUMENTS } from "@/game/course/course-document";
import { RACE_COURSE_IDS, type RaceCourseId } from "@/game/course/course-ids";
import type { OfferedCourse } from "@/game/course/offered-courses";
import { loadLatestPublishedRevision } from "@/server/course-repository";

type PublishedCourseLoader = (
  courseId: RaceCourseId,
) => Promise<{ courseName: string } | null>;

/**
 * The listed courses a player is offered, in list order: each one with a
 * published revision. Development builds also offer a course with none, from
 * its bundled seed, and every course when the lookup fails, so a course
 * being built can be raced before it is published.
 */
export async function loadOfferedCourses(
  loadPublished: PublishedCourseLoader = loadLatestPublishedRevision,
  development = process.env.NODE_ENV !== "production",
): Promise<OfferedCourse[]> {
  const results = await Promise.allSettled(
    RACE_COURSE_IDS.map((courseId) => loadPublished(courseId)),
  );
  return RACE_COURSE_IDS.flatMap((courseId, index): OfferedCourse[] => {
    const result = results[index]!;
    if (result.status === "rejected" && !development) throw result.reason;
    const published = result.status === "fulfilled" ? result.value : null;
    if (published) {
      return [{ courseId, name: published.courseName }];
    }
    return development
      ? [{ courseId, name: BUNDLED_COURSE_DOCUMENTS[courseId].name }]
      : [];
  });
}

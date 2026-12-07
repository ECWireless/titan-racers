import { z } from "zod";

import { RACE_COURSE_IDS } from "./course-ids";

/** A course offered to players, by the name it was published under. */
export const offeredCourseSchema = z.strictObject({
  courseId: z.enum(RACE_COURSE_IDS),
  name: z.string().min(1),
});
export type OfferedCourse = z.infer<typeof offeredCourseSchema>;

/** `GET /api/courses`: the offered courses, in the order they are shown. */
const offeredCoursesSchema = z.strictObject({
  courses: z.array(offeredCourseSchema),
});

/** The courses offered to this player, as a page asks the app for them. */
export async function fetchOfferedCourses(): Promise<OfferedCourse[]> {
  const response = await fetch("/api/courses", {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Courses unavailable.");
  return offeredCoursesSchema.parse(await response.json()).courses;
}

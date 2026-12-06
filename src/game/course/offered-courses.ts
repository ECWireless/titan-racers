import { z } from "zod";

import { RACE_COURSE_IDS } from "./course-ids";

/** A course offered to players, by the name it was published under. */
export const offeredCourseSchema = z.strictObject({
  courseId: z.enum(RACE_COURSE_IDS),
  name: z.string().min(1),
});
export type OfferedCourse = z.infer<typeof offeredCourseSchema>;

/** `GET /api/courses`: the offered courses, in the order they are shown. */
export const offeredCoursesSchema = z.strictObject({
  courses: z.array(offeredCourseSchema),
});

import {
  LEGACY_LINK_COURSE_ID,
  isRaceCourseId,
} from "@/game/course/course-ids";
import { exactRacerUsernameSchema } from "@/lib/racer-username";
import { loadRacerStanding } from "@/server/leaderboard";

// A preview that waits longer than this goes out plain rather than late.
const LOOKUP_TIMEOUT_MS = 2_000;

/**
 * The standing a ghost link's preview shows, looked up by its exact
 * username on the link's course (the default course when it names none).
 * Null for any other text, a course that is not listed, a racer with no
 * best, or a lookup that fails or hangs: a preview never fails, it falls
 * back to the plain one.
 */
export async function findGhostLinkStanding(
  racer: unknown,
  course?: unknown,
  loadStanding: typeof loadRacerStanding = loadRacerStanding,
) {
  const username = exactRacerUsernameSchema.safeParse(
    typeof racer === "string" ? racer : "",
  );
  if (!username.success) return null;
  const courseId = course === undefined ? LEGACY_LINK_COURSE_ID : course;
  if (!isRaceCourseId(courseId)) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      loadStanding(courseId, username.data),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), LOOKUP_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

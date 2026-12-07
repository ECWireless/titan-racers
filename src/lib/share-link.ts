/** How copying a link ended. */
export type CopyOutcome = "copied" | "failed";

/** Copies a link, with no message: its preview tells the rest. */
export async function copyLink(url: string): Promise<CopyOutcome> {
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}

/** What to tell the player after copying. */
export function copyNoteFor(outcome: CopyOutcome) {
  return outcome === "copied" ? "Link copied." : "The link couldn't be copied.";
}

/**
 * A racer's ghost link: it races their best on the course's current board.
 * New links always name the course; one without means the default course.
 */
export function ghostLinkPath(username: string, courseId: string) {
  return `/?ghost=${encodeURIComponent(username)}&course=${encodeURIComponent(courseId)}`;
}

export function ghostLinkUrl(username: string, courseId: string) {
  return new URL(ghostLinkPath(username, courseId), window.location.origin)
    .href;
}

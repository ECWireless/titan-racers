import { findGhostLinkStanding } from "@/server/ghost-link-preview";

import { drawSocialCard } from "./card";

/**
 * The picture a shared link shows: a shot from the levee, and for a ghost
 * link (`?racer=<username>&course=<courseId>`), whose ghost it is and the
 * time to beat on that course (the default course when it names none).
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const racer = params.get("racer");
  return drawSocialCard(
    await findGhostLinkStanding(racer, params.get("course") ?? undefined),
    {
      // A racer's card follows their best (and a racer not found may be
      // found soon); the plain card rarely changes.
      "cache-control":
        racer !== null
          ? "public, max-age=300, s-maxage=300"
          : "public, max-age=3600, s-maxage=86400",
    },
  );
}

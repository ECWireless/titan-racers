import { loadOfferedCourses } from "@/server/offered-courses";

const NO_STORE_HEADERS = { "cache-control": "no-store" };

/** The courses a player is offered for a solo race, in the order shown. */
export async function GET() {
  try {
    return Response.json(
      { courses: await loadOfferedCourses() },
      { headers: NO_STORE_HEADERS },
    );
  } catch {
    // The error itself can name database hosts, so it stays out of logs.
    console.error("Offered courses could not be loaded.");
    return Response.json(
      { error: "Courses unavailable." },
      { headers: NO_STORE_HEADERS, status: 503 },
    );
  }
}

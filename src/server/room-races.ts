
import { db } from "@/db/client";
import { roomRaceEntries, roomRaces } from "@/db/schema";
import {
  DEFAULT_RACE_COURSE_ID,
  isRaceCourseId,
} from "@/game/course/course-ids";
import {
  ACCEPTED_PHYSICS_VERSIONS,
  CURRENT_PHYSICS_VERSION,
} from "@/game/physics/physics-version";
import { createRoomCourse } from "@/game/room/room-course";
import {
  ROOM_DOOR_LIMIT,
  ROOM_PROTOCOL,
  ROOM_RACE_LIMIT_MS,
  type RoomJoin,
  type RoomRaceReport,
} from "@/game/room/room-protocol";
import {
  randomRoomPlayerKey,
  ROOM_COURSE_CHECKPOINT_LIMIT,
  roomGuestKey,
  roomKartContact,
  roomPlayerKey,
  RoomTokenTooLongError,
  signRoomCourse,
  signRoomToken,
} from "@/game/room/room-signing";
import {
  loadLatestCoursePublication,
  type PersistedCoursePublication,
  wasCourseRevisionPublished,
} from "@/server/course-repository";
import { wasKartRevisionPublished } from "@/server/kart-repository";
import { loadOfficialKartRoster } from "@/server/official-kart-roster";

/**
 * The app's side of private rooms: it signs who may join which room, and
 * stores each finished race the room server reports. Rooms race official
 * karts on published courses; nothing here touches leaderboards.
 */

export class RoomsUnavailableError extends Error {}

/** A course a room can't race: not listed, never published, or too big. */
export class RoomCourseRefusedError extends Error {}

type CoursePublication = Pick<
  PersistedCoursePublication,
  "courseId" | "document" | "revision"
>;

/**
 * A published course as a room races it, or null if it has more
 * checkpoints or doors than a room's token or signed course carries. (A
 * course document holds no more loose things than a room's does.)
 */
function roomCourseOf({ courseId, document, revision }: CoursePublication) {
  if (
    document.checkpoints.length > ROOM_COURSE_CHECKPOINT_LIMIT ||
    document.objects.filter(({ door }) => door).length > ROOM_DOOR_LIMIT
  ) {
    return null;
  }
  return {
    courseId,
    courseRevision: revision,
    course: createRoomCourse(document),
  };
}

export function roomServerSecret() {
  const secret = process.env.ROOM_SERVER_SECRET?.trim() ?? "";
  if (secret.length < 32) throw new RoomsUnavailableError();
  return secret;
}

/**
 * A join token for one room: a guest's when `user` is null, whose page's
 * seat secret, if it sent one, lets it retake its seat.
 */
export async function issueRoomToken(
  roomCode: string,
  join: RoomJoin,
  user: { id: string; username: string | null } | null,
  seat: string | null = null,
) {
  const secret = roomServerSecret();
  const [publication, roster] = await Promise.all([
    loadLatestCoursePublication(DEFAULT_RACE_COURSE_ID),
    loadOfficialKartRoster(),
  ]).catch(() => {
    // The error itself can name database hosts, so it stays out of logs.
    console.error("Room token lookups failed.");
    throw new RoomsUnavailableError();
  });
  // A bundled roster means the database is out, so no result could be kept.
  // A room opens on the default course; its host may choose another.
  const course = publication && roomCourseOf(publication);
  if (!course || roster.source !== "published" || roster.karts.length === 0) {
    throw new RoomsUnavailableError();
  }
  const fields = {
    protocol: ROOM_PROTOCOL,
    room: roomCode,
    join,
    ...course,
    physicsVersion: CURRENT_PHYSICS_VERSION,
    karts: roster.karts.map(({ runtime }) => ({
      id: runtime.kartId,
      revision: runtime.revision,
      contact: roomKartContact(runtime.resolvedSnapshot),
    })),
    player: {
      key: user
        ? await roomPlayerKey(secret, roomCode, user.id)
        : seat
          ? await roomGuestKey(secret, roomCode, seat)
          : randomRoomPlayerKey(),
      username: user?.username ?? null,
      signedIn: user !== null,
    },
  };
  return signRoomToken(secret, fields).catch((error: unknown) => {
    if (error instanceof RoomTokenTooLongError) {
      throw new RoomsUnavailableError();
    }
    throw error;
  });
}

/**
 * A listed course's latest published revision, signed for one room, which
 * its host sends the room to race it. Rooms race only published courses,
 * even in development, since only their results are stored.
 */
export async function issueRoomCourse(
  roomCode: string,
  courseId: string,
  loadPublication: (
    courseId: string,
  ) => Promise<CoursePublication | null> = loadLatestCoursePublication,
) {
  if (!isRaceCourseId(courseId)) throw new RoomCourseRefusedError();
  const secret = roomServerSecret();
  const publication = await loadPublication(courseId).catch(() => {
    // The error itself can name database hosts, so it stays out of logs.
    console.error("Room course lookup failed.");
    throw new RoomsUnavailableError();
  });
  const course = publication && roomCourseOf(publication);
  if (!course) throw new RoomCourseRefusedError();
  return signRoomCourse(secret, { room: roomCode, ...course }).catch(
    (error: unknown) => {
      if (error instanceof RoomTokenTooLongError) {
        throw new RoomCourseRefusedError();
      }
      throw error;
    },
  );
}

/** Why a report can never be stored; retrying won't change it. */
async function reportProblem(report: RoomRaceReport) {
  if (
    !(ACCEPTED_PHYSICS_VERSIONS as readonly string[]).includes(
      report.physicsVersion,
    )
  ) {
    return "Unknown physics version.";
  }
  if (
    report.endedAt < report.racingAt ||
    // The room's cap, with time for its alarm to run late.
    report.endedAt - report.racingAt > ROOM_RACE_LIMIT_MS + 5 * 60_000
  ) {
    return "Impossible race times.";
  }
  if (report.entries.some(({ place }, index) => place !== index + 1)) {
    return "Places must run from 1.";
  }
  const timed = report.entries.flatMap(({ timeMicroseconds }) =>
    timeMicroseconds === null ? [] : [timeMicroseconds],
  );
  if (
    report.entries
      .slice(0, timed.length)
      .some(({ timeMicroseconds }) => timeMicroseconds === null) ||
    timed.some((time, index) => index > 0 && time < timed[index - 1])
  ) {
    return "Finishers must place first, fastest first.";
  }
  const { courseId, courseRevision } = report;
  if (!(await wasCourseRevisionPublished(courseId, courseRevision))) {
    return "Course revision was never published.";
  }
  for (const { kartId, kartRevision } of report.entries) {
    if (!(await wasKartRevisionPublished(kartId, kartRevision))) {
      return "Kart revision was never published.";
    }
  }
  return null;
}

/** Stores a reported race once; a repeat of the same race changes nothing. */
export async function recordRoomRace(report: RoomRaceReport) {
  const problem = await reportProblem(report);
  if (problem) return { status: "invalid", problem } as const;
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(roomRaces)
      .values({
        id: report.raceId,
        roomCode: report.roomCode,
        courseId: report.courseId,
        courseRevision: report.courseRevision,
        physicsVersion: report.physicsVersion,
        racingAt: new Date(report.racingAt),
        endedAt: new Date(report.endedAt),
        endReason: report.endReason,
      })
      .onConflictDoNothing({ target: roomRaces.id })
      .returning({ id: roomRaces.id });
    if (inserted.length === 0) return { status: "duplicate" } as const;
    await tx.insert(roomRaceEntries).values(
      report.entries.map((entry) => ({ raceId: report.raceId, ...entry })),
    );
    return { status: "stored" } as const;
  });
}

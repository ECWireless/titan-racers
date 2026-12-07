import { z } from "zod";

import { isRoomCode, roomCourseIdSchema } from "@/game/room/room-protocol";
import {
  protectedJsonMutationError,
  readBoundedBody,
} from "@/server/request-guards";
import {
  issueRoomCourse,
  RoomCourseRefusedError,
  RoomsUnavailableError,
} from "@/server/room-races";

type RouteContext = { params: Promise<{ code: string }> };
const courseRequestSchema = z.strictObject({ courseId: roomCourseIdSchema });
const NO_STORE_HEADERS = { "cache-control": "no-store" };

function jsonError(error: string, status: number) {
  return Response.json({ error }, { headers: NO_STORE_HEADERS, status });
}

/**
 * Signs a course for one room, short-lived, which the host's page sends the
 * room to race it: the room server can't read the database. Anyone may ask,
 * as guests host rooms; the room takes it only from its host, in the lobby.
 */
export async function POST(request: Request, context: RouteContext) {
  const mutationError = protectedJsonMutationError(request);
  if (mutationError) return mutationError;
  const { code } = await context.params;
  if (!isRoomCode(code)) return jsonError("Room not found.", 404);
  const { body, tooLarge } = await readBoundedBody(request, 128);
  let parsed;
  try {
    parsed = tooLarge ? null : courseRequestSchema.safeParse(JSON.parse(body));
  } catch {
    parsed = null;
  }
  if (!parsed?.success) {
    return jsonError("Invalid room course request.", 400);
  }
  try {
    const course = await issueRoomCourse(code, parsed.data.courseId);
    return Response.json({ course }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof RoomCourseRefusedError) {
      return jsonError("That course can't be raced in rooms.", 404);
    }
    if (error instanceof RoomsUnavailableError) {
      return jsonError("Rooms are unavailable right now.", 503);
    }
    throw error;
  }
}

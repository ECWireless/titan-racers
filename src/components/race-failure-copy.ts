import type { GameplayRunFailureCode } from "@/game/telemetry/gameplay-run-events";

/**
 * Why a race stopped, as its failure screen tells it: a telemetry failure
 * code, or a crossing between the valley's two courses that could not be
 * made (`course_change_failed`), which telemetry files as
 * `scene_initialization_failed`, the code it allows for it.
 */
export type RaceFailureCode = GameplayRunFailureCode | "course_change_failed";

/** What the failure screen's primary button does: reload the page, start the race again on its first course, or go back to the room. */
export type RaceFailureAction = "reload" | "restart" | "room";

/** The failure screen's words and its primary button, for a solo race or a room's. */
export function getRaceFailureCopy(code: RaceFailureCode | null, { room }: { room: boolean }) {
  if (code === "course_change_failed") {
    return room
      ? {
          action: "room" as RaceFailureAction,
          body: undefined,
          button: "Back to the room",
          heading: "The way through is blocked",
        }
      : { action: "restart" as RaceFailureAction, body: "Start again?", button: "Start again", heading: "The way through is blocked" };
  }
  if (code?.startsWith("webgl_")) {
    return {
      action: "reload" as RaceFailureAction,
      body: "Graphics could not be restored. Reload the app, or return to mode selection.",
      button: "Reload",
      heading: "Unable to continue the race",
    };
  }
  return {
    action: "reload" as RaceFailureAction,
    body: "The kart physics engine could not load. Reload the app, or return to mode selection.",
    button: "Reload",
    heading: "Unable to start the race",
  };
}

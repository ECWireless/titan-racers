import type { GameplayRunFailureCode } from "@/game/telemetry/gameplay-run-events";

/**
 * Why a race stopped, as its failure screen tells it: a telemetry failure
 * code, or a crossing between the valley's two courses that could not be
 * made (`course_change_failed`), which telemetry files as
 * `scene_initialization_failed`, the code it allows for it.
 */
export type RaceFailureCode = GameplayRunFailureCode | "course_change_failed";

/** What the failure screen's primary button does: reload the page, or start the race again on its first course. */
export type RaceFailureAction = "reload" | "restart";

/** The failure screen's words and its primary button. */
export function getRaceFailureCopy(code: RaceFailureCode | null) {
  if (code === "course_change_failed") {
    return { action: "restart" as RaceFailureAction, body: "Start again?", button: "Start again", heading: "The way through is blocked" };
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

/**
 * Why a room's race went on without this page, as its "Race over" dialog
 * tells it: `raceOn`, the race still running; `scene`, how this page's race
 * went ("lost": ready, then it failed for good); `failure`, why it failed, if
 * it said; `disconnected`, the room let this page go.
 */
export function getRoomRaceOverCopy({
  disconnected,
  failure,
  raceOn,
  scene,
}: {
  disconnected: boolean;
  failure: RaceFailureCode | null;
  raceOn: boolean;
  scene: "loading" | "ready" | "failed" | "lost";
}) {
  if (!raceOn) return "The race was called off: not enough racers were ready in time.";
  if (scene !== "loading" && scene !== "ready" && failure === "course_change_failed") {
    return "The race goes on without you: the way through was blocked.";
  }
  if (scene === "lost") return "The race goes on without you: this device's graphics stopped.";
  // A page that sits out once the race is under way is marked as left too.
  if (scene === "failed") return "The race goes on without you: the course couldn't be loaded on this device.";
  if (disconnected) return "You were disconnected too long to finish this race.";
  return "The race started without you: the course took too long to load on this device.";
}

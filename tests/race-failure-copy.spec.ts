// The words a race that cannot go on ends with: its own failure screen, and a
// room's "Race over" dialog when the race goes on without this page.
import { expect, test } from "@playwright/test";

import { getRaceFailureCopy, getRoomRaceOverCopy } from "../src/components/race-failure-copy";

const technical = /physics|engine|load|course|scene|error|fail|graphics/i;

test("a crossing that cannot be made ends on its own screen: start again", () => {
  const copy = getRaceFailureCopy("course_change_failed");
  expect(copy).toEqual({
    action: "restart",
    body: "Start again?",
    button: "Start again",
    heading: "The way through is blocked",
  });
  // Player copy, with no technical words.
  expect(`${copy.heading} ${copy.body} ${copy.button}`).not.toMatch(technical);
  // The others as they were.
  expect(getRaceFailureCopy("physics_load_failed")).toMatchObject({ action: "reload", heading: "Unable to start the race" });
  expect(getRaceFailureCopy("scene_initialization_failed")).toMatchObject({ action: "reload", heading: "Unable to start the race" });
  expect(getRaceFailureCopy("webgl_context_lost")).toMatchObject({ action: "reload", heading: "Unable to continue the race" });
});

test("a room tells why the race went on without this page", () => {
  const room = { disconnected: false, failure: null, raceOn: true } as const;
  // A crossing that could not be made: the way was blocked, not the graphics.
  const blocked = getRoomRaceOverCopy({ ...room, failure: "course_change_failed", scene: "lost" });
  expect(blocked).toBe("The race goes on without you: the way through was blocked.");
  expect(blocked.replace("The race goes on without you: ", "")).not.toMatch(technical);
  // The others as they were.
  expect(getRoomRaceOverCopy({ ...room, failure: "webgl_context_lost", scene: "lost" })).toBe(
    "The race goes on without you: this device's graphics stopped.",
  );
  expect(getRoomRaceOverCopy({ ...room, scene: "lost" })).toBe("The race goes on without you: this device's graphics stopped.");
  expect(getRoomRaceOverCopy({ ...room, scene: "failed" })).toBe(
    "The race goes on without you: the course couldn't be loaded on this device.",
  );
  // Sitting out after the start marks the page as left: it still says why.
  expect(getRoomRaceOverCopy({ ...room, disconnected: true, scene: "failed" })).toBe(
    "The race goes on without you: the course couldn't be loaded on this device.",
  );
  expect(getRoomRaceOverCopy({ ...room, disconnected: true, scene: "ready" })).toBe("You were disconnected too long to finish this race.");
  expect(getRoomRaceOverCopy({ ...room, scene: "loading" })).toBe(
    "The race started without you: the course took too long to load on this device.",
  );
  expect(getRoomRaceOverCopy({ ...room, raceOn: false, scene: "loading" })).toBe(
    "The race was called off: not enough racers were ready in time.",
  );
});

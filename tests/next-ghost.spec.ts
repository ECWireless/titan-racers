import { expect, test } from "@playwright/test";

import type { RaceGhost } from "../src/game/ghost/board-ghost";
import type { DeviceGhost } from "../src/game/ghost/device-ghost";
import { type GhostRace, takeNextGhost } from "../src/game/ghost/next-ghost";

// The ghost the next race has (next-ghost.ts): one chosen in the pause menu,
// a new best, or the one raced before.

const ghost = (timeMicroseconds: number) => ({ timeMicroseconds }) as DeviceGhost;
const best = (kind: RaceGhost["kind"], time: number): RaceGhost => ({ fromDevice: false, ghost: ghost(time), kind });

function next(race: Partial<GhostRace>, setting = "on") {
  const put: unknown[] = [];
  const install = (given: RaceGhost) => {
    put.push(given.kind, given.ghost!.timeMicroseconds);
    return given.kind;
  };
  return { ...takeNextGhost({ chosen: undefined, install, installOwn: (own) => put.push("own", own.timeMicroseconds), kind: "own_best", pending: null, ...race }, () => setting), put };
}

test("the next race keeps its ghost, or takes a new best of yours", () => {
  expect(next({})).toEqual({ followsSetting: false, kind: "own_best", put: [], shown: null });
  expect(next({ pending: ghost(5) })).toEqual({ followsSetting: false, kind: "own_best", put: ["own", 5], shown: null });
  // A racer's, beaten: yours goes by your own setting again.
  expect(next({ kind: "leaderboard_racer", pending: ghost(5) })).toEqual({ followsSetting: true, kind: "own_best", put: ["own", 5], shown: null });
  expect(next({ kind: "leaderboard_racer", pending: ghost(5) }, "off").shown).toBe(false);
});

test("one chosen in the pause menu comes first, unless you have just beaten it", () => {
  const chosen = best("leaderboard_racer", 9);
  // A racer's shows whatever your setting.
  expect(next({ chosen }, "off")).toEqual({ followsSetting: false, kind: "leaderboard_racer", put: ["leaderboard_racer", 9], shown: true });
  expect(next({ chosen, pending: ghost(10) }).put).toEqual(["leaderboard_racer", 9]);
  expect(next({ chosen, pending: ghost(8) }, "off")).toEqual({ followsSetting: true, kind: "own_best", put: ["own_best", 8], shown: false });
});

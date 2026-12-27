import type { Vector3 } from "../enclosure/island-three";
import { COURSE_CLEARING_FENCE } from "./course-clearing";
import type { RiverRoad } from "./course-river-road";

/**
 * Out of the river (PR 8.9.2). A kart whose middle has gone under the river
 * road's water, or below the road's ground off its edge, is held: from that
 * step its page records no ghost sample and sends no room state. Out again
 * within `under` seconds (by driving or drifting out), it goes on as it was.
 * Under for `under` seconds, or below for `below` (on the bank's slope, say,
 * so a hold never lasts long), or sunk `sunk` meters below the water's top
 * (past the river's bed), or fallen off the road's edge or past the way's
 * fence (the road's `fallen`), it is due to be set back on the road beside
 * where it went in, by a plain move: no reset, so the run's recording and the
 * room take it as driving. They take a move no faster than 30 m/s from the
 * last state they had, so the move waits, the kart held still, until it keeps
 * within `pace` of that since the hold began, less `slack` for the little a
 * kart drives between its last state and the hold; and at least `quiet`
 * seconds from the hold's start, so in a room the other pages go longer than
 * their longGapUs (opponent-motion.ts, 0.5 s) without a state from it and
 * snap it to where it is set, never sliding it there. After a second under
 * water it never waits.
 */
export const RIVER_RETURN = {
  below: 2,
  pace: 25,
  quiet: 0.6,
  slack: 1.5,
  sunk: 1.5,
  under: 1,
} as const;

/** What a step knows of the kart: under the river's water, below the road's ground off its edge, sunk past the bed, or fallen. */
export type RiverReturnSeen = { below: boolean; fallen: boolean; sunk: boolean; under: boolean };

/**
 * What a step knows of a kart at a course point on the river road: in the
 * river, below its ground off its edge, sunk, or fallen. Inside the park's
 * fence no hold begins (`holding` false); one begun outside it goes on,
 * though the kart drifts in under the floor.
 */
export function seeRiverReturn(road: Pick<RiverRoad, "fallen" | "isUnderWater" | "onGround" | "toRoad">, position: Vector3, holding: boolean): RiverReturnSeen {
  if (!holding && Math.hypot(position.x, position.z) < COURSE_CLEARING_FENCE.radius) return { below: false, fallen: false, sunk: false, under: false };
  const at = road.toRoad(position);
  const under = road.isUnderWater(position);
  const off = at.s > 0 && !road.onGround(at.s, at.t);
  return { below: under || (off && at.above < -0.3), fallen: road.fallen(at), sunk: off && at.above < -RIVER_RETURN.sunk, under };
}

/**
 * The water return's state through a race (RIVER_RETURN), step by step: a
 * hold from the step a kart goes under or below, and when a move is due.
 */
export function createRiverReturn() {
  let since: number | null = null;
  let entry: Vector3 | null = null;
  let way: 1 | -1 = 1;
  let underSeconds = 0;
  let belowSeconds = 0;
  let due = false;
  let dueSeen = false;
  const clear = () => {
    since = null;
    entry = null;
    underSeconds = 0;
    belowSeconds = 0;
    due = false;
    dueSeen = false;
  };
  return {
    /** Whether the kart is held: no ghost sample is recorded and no room state sent. */
    get holding() {
      return since !== null;
    },
    /** Whether its move is due. */
    get due() {
      return due;
    },
    /** Where it went in, and the way along the road it was going then (+1 out, −1 home). */
    get entry() {
      return entry ? { at: entry, way } : null;
    },
    /**
     * One fixed step of `seconds`, at race time `microseconds`, the kart at
     * `position` going `goingWay` along the road. Returns whether its move
     * is due.
     */
    step(microseconds: number, seconds: number, position: Vector3, seen: RiverReturnSeen, goingWay: 1 | -1) {
      if (since === null) {
        if (!seen.below && !seen.fallen) return false;
        since = microseconds;
        entry = { x: position.x, y: position.y, z: position.z };
        way = goingWay;
      } else if (!due && !seen.below && !seen.fallen) {
        clear();
        return false;
      }
      if (seen.under) underSeconds += seconds;
      belowSeconds += seconds;
      if (underSeconds >= RIVER_RETURN.under - 1e-9 || belowSeconds >= RIVER_RETURN.below - 1e-9 || seen.sunk || seen.fallen) due = true;
      return due;
    },
    /** Whether a plain move to `target` at race time `microseconds` keeps to the checks' pace (RIVER_RETURN). */
    allows(microseconds: number, target: Vector3) {
      if (since === null || !entry) return false;
      const away = Math.hypot(target.x - entry.x, target.y - entry.y, target.z - entry.z);
      const held = (microseconds - since) / 1_000_000;
      return held >= RIVER_RETURN.quiet && away + RIVER_RETURN.slack <= RIVER_RETURN.pace * held;
    },
    /** Whether its move is due and this is the first time this hold it has been asked: once a hold, the page builds the ground where it goes. */
    firstDue() {
      if (!due || dueSeen) return false;
      dueSeen = true;
      return true;
    },
    /** Ends the hold: the kart has been moved, reset, or the race begun again. */
    clear,
  };
}

export type RiverReturn = ReturnType<typeof createRiverReturn>;

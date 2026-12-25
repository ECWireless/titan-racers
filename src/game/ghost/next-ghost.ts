import type { RaceGhost } from "./board-ghost";
import { type DeviceGhost, isRacerGhostKind } from "./device-ghost";

/** A race's ghost, as the next race's takes its place. */
export type GhostRace = {
  /** The best chosen in the pause menu, once it has answered; undefined if none was, or none has yet. */
  chosen: RaceGhost | undefined;
  /** A best of yours, driven since, waiting for the next race. */
  pending: DeviceGhost | null;
  /** Puts a race's ghost on the track, or your best on this device in its place if it cannot be drawn; gives the kind there is then. */
  install: (ghost: RaceGhost) => RaceGhost["kind"];
  /** Puts just this one on the track. */
  installOwn: (ghost: DeviceGhost) => unknown;
  /** The kind on the track now. */
  kind: RaceGhost["kind"];
};

/** What the next race has: the kind of its ghost; whether it shows, if that changes; and whether the pause menu goes back to your own setting. */
export type NextGhost = { followsSetting: boolean; kind: RaceGhost["kind"]; shown: boolean | null };

/**
 * Puts on the ghost of the race a restart begins: one chosen in the pause
 * menu, or a new best, or the one raced before. `setting` is your saved Ghost
 * setting.
 */
export function takeNextGhost({ chosen, install, installOwn, kind, pending }: GhostRace, setting: () => string): NextGhost {
  if (chosen) {
    // Unless a run just finished faster than it, which is raced as a faster run always is.
    const beaten = pending !== null && pending.timeMicroseconds < (chosen.ghost?.timeMicroseconds ?? Infinity);
    const now = install(beaten ? { fromDevice: true, ghost: pending, kind: "own_best" } : chosen);
    // The racer chosen again shows, whatever the saved setting; anything
    // else follows it, and the menu shows it again.
    return { followsSetting: !isRacerGhostKind(now), kind: now, shown: isRacerGhostKind(now) || setting() !== "off" };
  }
  if (!pending) return { followsSetting: false, kind, shown: null };
  installOwn(pending);
  // A beaten racer's ghost made way for your own best, which follows your
  // Ghost setting again, and the menu shows it.
  return { followsSetting: isRacerGhostKind(kind), kind: "own_best", shown: kind !== "own_best" && setting() === "off" ? false : null };
}

import type { RoomSnapshot } from "./room-protocol";

/**
 * The way a leaf opens, as course-doors' `CourseDoorWay`: toward its opening
 * face (1) or the other (−1). Written out here, not imported: the room server
 * is built from this file, and must take in nothing of a course.
 */
type CourseDoorWay = 1 | -1;

export type RoomDoorOpening = NonNullable<RoomSnapshot["race"]>["doors"][number];

/**
 * An opening this far behind is applied at rest: a page that rejoins, or
 * whose opener was drawn far in the past or not at all, finds the door
 * already open.
 */
export const ROOM_DOOR_AT_REST_US = 1_500_000;

/**
 * Which of the room's door openings this page applies now. Another page's
 * opening waits until its opener, as drawn here, reaches the opening's race
 * time, so the hit is seen before the door moves; it then swings as it did
 * there. One long past is applied at rest. This page's own openings were
 * applied as its kart made them, and an applied door is never applied again.
 */
export function dueRoomDoorOpenings(
  openings: readonly RoomDoorOpening[],
  {
    applied,
    nowUs,
    shownUs,
  }: {
    /** Doors already open here. */
    applied: ReadonlySet<string>;
    /** This page's race time now. */
    nowUs: number;
    /**
     * The race time another kart was shown at last frame (null while it
     * isn't drawn here); undefined for this page's own kart.
     */
    shownUs(id: string): number | null | undefined;
  },
): Array<{ by: string; door: string; swing: number | null; t: number }> {
  return openings.flatMap(({ by, door, t, w }) => {
    if (applied.has(door)) return [];
    const shown = shownUs(by);
    if (shown === undefined) return [];
    if (shown !== null && shown >= t) {
      return [{ by, door, swing: shown - t > ROOM_DOOR_AT_REST_US ? null : w, t }];
    }
    return nowUs - t > ROOM_DOOR_AT_REST_US ? [{ by, door, swing: null, t }] : [];
  });
}

/** How long after an opening its opener's page may still be heard to say where it came from, in µs. */
const OPENER_HEARD_US = 1_000_000;

/**
 * How a room's doors stand while this page's kart is in the other course
 * (PR 8.9.3), where the room's course is not built: which way each leaf that
 * swings both ways went, so on its return each stands as on every other page
 * and never across the way another player sees clear.
 */
export function createRoomDoorsAway<Place>() {
  let ways: ReadonlyMap<string, CourseDoorWay> = new Map();
  // Where those opened meanwhile were pushed from: told by their openers' states, kept only a moment.
  const from = new Map<string, Place>();
  return {
    /** The room's course is about to go, its open doors standing so. */
    leave(standing: ReadonlyMap<string, CourseDoorWay>) {
      ways = new Map(standing);
      from.clear();
    },
    /** Each step away: where each opening's opener was coming from, while that is known. */
    hear(openings: readonly RoomDoorOpening[], nowUs: number, cameFrom: (id: string, t: number) => Place | null) {
      for (const { by, door, t } of openings) {
        if (ways.has(door) || nowUs - t > OPENER_HEARD_US) continue;
        const place = cameFrom(by, t);
        if (place) from.set(door, place);
      }
    },
    /** Where the opener of a door opened meanwhile came from, if it was heard. */
    openedFrom(door: string) {
      return from.get(door);
    },
    /**
     * The room's course stands again, built with its doors shut: every one
     * that was open on this page (`applied`) as its kart left it is open once
     * more, at rest, its own openings with the rest, which
     * `dueRoomDoorOpenings` never applies. Those opened meanwhile come by the
     * room's records, as ever.
     */
    reopen(doors: { open(id: string, swing: number | null, way?: CourseDoorWay): void } | null, applied: Iterable<string>) {
      for (const door of applied) doors?.open(door, null, ways.get(door));
    },
  };
}

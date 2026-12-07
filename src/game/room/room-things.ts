import type { RoomThingRecord, RoomThingReport } from "./room-protocol";
import type { RoomCourse } from "./room-signing";
import type { RoomState } from "./room-rules";

/**
 * The room's record of each loose thing (protocol 7). The page whose kart
 * touches a thing takes it: it simulates the thing and reports it on its
 * live states until it comes to rest. The room checks each report for
 * plausibility, keeps one record per thing moved this race, and passes the
 * reports it accepts on with the state. A thing whose owner stops racing or
 * goes quiet is handed to the nearest racer still in touch, or comes to rest.
 * A page learns that a thing is at rest only from its owner's last report of
 * it or from the room's record, never from a state that leaves it out.
 *
 * Free of any transport, and kept in memory only: a room that restarts
 * mid-race forgets its records, and relearns them from pages' takes. Times
 * named `t` are race microseconds; `now` is the room's clock in
 * milliseconds.
 */

/**
 * A taker's kart, or a thing it has moving, is at most this far from the
 * thing it takes, and so is the place it reports the thing at: a kart's
 * length past the thing, and a state's interval of driving.
 */
const ROOM_THING_REACH_METRES = 1.5;
/**
 * A moving thing may be this much of its own recorded speed further on,
 * since the taker saw it a little later than its owner reported it.
 */
const ROOM_THING_LAG_SECONDS = 0.25;
/**
 * No thing moves faster (m/s): twice the kart check's cap, since a light
 * cup leaves a hit faster than the kart that hit it.
 */
const ROOM_THING_SPEED_LIMIT = 60;
/**
 * An owner heard from no accepted live state for this long has gone quiet,
 * and its things are handed on; a thing handed on and not listed by its new
 * owner within this long comes to rest.
 */
export const ROOM_THING_QUIET_MS = 500;
/** An owner's report may land this far past the cap's reach (rounding). */
const ROOM_THING_SLOP_METRES = 0.05;
/**
 * A take's count is at most this far above the record's: counts climb one
 * at a time, a restarted room relearns one within this, and no race is
 * long enough for takes this far apart to reach the wire's limit.
 */
const ROOM_THING_COUNT_JUMP = 1_000;

type Triple = [number, number, number];

type Thing = RoomThingRecord & {
  /** When its owner was last heard for it: taken, reported, or handed it. */
  heardAt: number;
  /** Its owner has listed it at this count (one handed on hasn't yet). */
  listed: boolean;
};

/** A racer a thing may be handed to, at its last accepted state. */
export type RoomThingRacer = { id: string; position: Triple; t: number };

export class RoomThings {
  private readonly things = new Map<number, Thing>();
  /** The numbers of things with an owner, so settling is cheap at rest. */
  private readonly moving = new Set<number>();
  /** When each player's last accepted live state arrived. */
  private readonly heard = new Map<string, number>();

  /** Starts afresh, for a new race. */
  clear() {
    this.things.clear();
    this.moving.clear();
    this.heard.clear();
  }

  /**
   * A kart's accepted live state, at race time `t` with its kart at `p`,
   * and the things it lists. Returns the reports to relay with the state,
   * the records to answer its page with, for reports refused, and the
   * records of things it left out, come to rest, for every page.
   */
  report(
    player: string,
    { t, p }: { t: number; p: Triple },
    listed: readonly RoomThingReport[] | undefined,
    starts: RoomCourse["things"],
    now: number,
  ) {
    this.heard.set(player, now);
    const relay: RoomThingReport[] = [];
    const answers: RoomThingRecord[] = [];
    const rested: RoomThingRecord[] = [];
    const refuse = (i: number) => {
      const thing = this.things.get(i);
      answers.push(
        thing
          ? wire(thing)
          : { i, n: 0, by: null, t: 0, p: starts[i], q: [0, 0, 0, 1] },
      );
    };
    // As the room keeps and sends them, so its own frames stay short.
    const known = (listed ?? [])
      .filter(({ i }) => i < starts.length)
      .map(rounded);
    const owned = known.filter(({ i, n }) => {
      const thing = this.things.get(i);
      return thing?.by === player && n === thing.n;
    });

    // Its own things first, so a take reads where they are now.
    for (const report of owned) {
      const thing = this.things.get(report.i)!;
      // Behind its record: an old report, overtaken.
      if (t <= thing.t) continue;
      // A thing just handed to it began moving on its page when the
      // hand-on arrived, by a clock a little off the old owner's: its first
      // report gets a take's reach.
      const reach =
        (ROOM_THING_SPEED_LIMIT * (t - thing.t)) / 1e6 +
        (thing.listed ? ROOM_THING_SLOP_METRES : ROOM_THING_REACH_METRES);
      if (tooFast(report) || distance(report.p, thing.p) > reach) {
        refuse(report.i);
        continue;
      }
      this.place(thing, player, t, report, now);
      relay.push(report);
    }

    for (const report of known) {
      if (owned.includes(report)) continue;
      const start = starts[report.i];
      const thing = this.things.get(report.i);
      const count = thing?.n ?? 0;
      const at = thing?.p ?? start;
      const reach =
        ROOM_THING_REACH_METRES +
        (thing?.v ? ROOM_THING_LAG_SECONDS * length(thing.v) : 0);
      // From its kart, or from a thing it has moving: a cup takes a plate.
      const near = () =>
        distance(p, at) <= reach ||
        [...this.moving].some((i) => {
          const other = this.things.get(i)!;
          return (
            other.by === player &&
            i !== report.i &&
            distance(other.p, at) <= reach
          );
        });
      if (
        report.n <= count ||
        report.n > count + ROOM_THING_COUNT_JUMP ||
        tooFast(report) ||
        distance(report.p, at) > reach ||
        !near()
      ) {
        refuse(report.i);
        continue;
      }
      const taken: Thing = thing ?? {
        i: report.i,
        n: 0,
        by: null,
        t: 0,
        p: start,
        q: [0, 0, 0, 1],
        heardAt: now,
        listed: false,
      };
      taken.n = report.n;
      this.things.set(report.i, taken);
      this.place(taken, player, t, report, now);
      relay.push(report);
    }

    // A thing it has listed at this count, left out now, has come to rest
    // where it was last reported. The room says so: a page can't tell a
    // thing left out from one whose report the room refused.
    const named = new Set((listed ?? []).map(({ i }) => i));
    for (const i of [...this.moving]) {
      const thing = this.things.get(i)!;
      if (thing.by === player && thing.listed && !named.has(i)) {
        this.rest(thing);
        rested.push(wire(thing));
      }
    }
    return { relay, answers, rested };
  }

  /**
   * Hands on the things of owners no longer among `racers` (finished, left,
   * dropped, or sat out) or gone quiet, and rests a thing handed on that
   * its new owner hasn't listed in time. Returns the records to broadcast.
   */
  settle(racers: readonly RoomThingRacer[], now: number) {
    const changed: RoomThingRecord[] = [];
    for (const i of [...this.moving]) {
      const thing = this.things.get(i)!;
      if (!racers.some(({ id }) => id === thing.by)) {
        changed.push(this.handOn(thing, racers, now));
      } else if (!thing.listed) {
        if (now - thing.heardAt > ROOM_THING_QUIET_MS) {
          this.rest(thing);
          changed.push(wire(thing));
        }
      } else if (
        now - Math.max(thing.heardAt, this.heard.get(thing.by!) ?? -Infinity) >
        ROOM_THING_QUIET_MS
      ) {
        changed.push(this.handOn(thing, racers, now));
      }
    }
    return changed;
  }

  /** Every record this race, for a page rejoining it. */
  list() {
    return [...this.things.values()].map(wire);
  }

  /** A report accepted from its owner: moving on, or at rest, no one's. */
  private place(
    thing: Thing,
    player: string,
    t: number,
    { p, q, v, w }: RoomThingReport,
    now: number,
  ) {
    Object.assign(thing, { t, p, q, heardAt: now, listed: true });
    if (v && w) {
      Object.assign(thing, { by: player, v, w });
      this.moving.add(thing.i);
    } else {
      this.rest(thing);
    }
  }

  private rest(thing: Thing) {
    thing.by = null;
    delete thing.v;
    delete thing.w;
    this.moving.delete(thing.i);
  }

  /**
   * To the nearest racer in touch (heard lately) but its present owner, at
   * the next count, as it was, from that racer's own last state's time, so
   * its next report is later by its own clock; with no one, at rest where
   * it was.
   */
  private handOn(thing: Thing, racers: readonly RoomThingRacer[], now: number) {
    let nearest: RoomThingRacer | null = null;
    for (const racer of racers) {
      const quiet =
        now - (this.heard.get(racer.id) ?? -Infinity) > ROOM_THING_QUIET_MS;
      if (racer.id === thing.by || quiet) continue;
      if (
        !nearest ||
        distance(racer.position, thing.p) < distance(nearest.position, thing.p)
      ) {
        nearest = racer;
      }
    }
    thing.n += 1;
    if (nearest) {
      thing.by = nearest.id;
      thing.t = nearest.t;
      thing.listed = false;
      thing.heardAt = now;
    } else {
      this.rest(thing);
    }
    return wire(thing);
  }
}

/**
 * The racing race's karts a thing may be handed to: loaded, still racing,
 * with a connected seat, at its last accepted state.
 */
export function roomThingRacers({
  race,
  players,
}: Pick<RoomState, "race" | "players">): RoomThingRacer[] {
  if (!race || race.racingAt === null) return [];
  return race.entrants.flatMap((entrant) => {
    const { id, last } = entrant;
    const inTouch =
      entrant.loaded &&
      !entrant.left &&
      entrant.finishMicroseconds === null &&
      players.some((player) => player.id === id && player.awaySince === null);
    if (!inTouch || !last) return [];
    const { x, y, z } = last.position;
    return [{ id, position: [x, y, z], t: last.timeMicroseconds }];
  });
}

/** A record as the wire carries it. */
function wire({ i, n, by, t, p, q, v, w }: Thing): RoomThingRecord {
  return v && w ? { i, n, by, t, p, q, v, w } : { i, n, by, t, p, q };
}

const places = (digits: number) => (value: number) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

/** A report to the millimetre, as kart states are rounded. */
function rounded({ i, n, p, q, v, w }: RoomThingReport): RoomThingReport {
  const at = {
    i,
    n,
    p: p.map(places(3)) as Triple,
    q: q.map(places(4)) as RoomThingReport["q"],
  };
  return v && w
    ? { ...at, v: v.map(places(2)) as Triple, w: w.map(places(2)) as Triple }
    : at;
}

/** Past the cap, by more than rounding its speed adds. */
function tooFast({ v }: RoomThingReport) {
  return v !== undefined && length(v) > ROOM_THING_SPEED_LIMIT + 0.01;
}

function length([x, y, z]: readonly number[]) {
  return Math.hypot(x, y, z);
}

function distance(a: readonly number[], b: readonly number[]) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

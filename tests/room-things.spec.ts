import { expect, test } from "@playwright/test";

import { COURSE_LOOSE_OBJECT_LIMIT } from "../src/game/course/course-document";
import {
  parseClientMessage,
  parseServerMessage,
  ROOM_THING_LIMIT,
  type RoomThingReport,
} from "../src/game/room/room-protocol";
import type { RoomState } from "../src/game/room/room-rules";
import type { RoomCourse } from "../src/game/room/room-signing";
import {
  ROOM_THING_QUIET_MS,
  RoomThings,
  roomThingRacers,
} from "../src/game/room/room-things";
import { kartAt } from "./support/room-course";

// A cup at the start, and two plates further on.
const STARTS: RoomCourse["things"] = [
  [0, 0.05, 0],
  [3, 0.05, 0],
  [4, 0.05, 0],
];
const NOW = 1_800_000_000_000;

type Triple = [number, number, number];
const at = (x: number): Triple => [x, 0.05, 0];

function moving(i: number, n: number, x: number, speed = 2): RoomThingReport {
  return { i, n, p: at(x), q: [0, 0, 0, 1], v: [speed, 0, 0], w: [0, 0, 0] };
}

function still(i: number, n: number, x: number): RoomThingReport {
  return { i, n, p: at(x), q: [0, 0, 0, 1] };
}

/** The room's record of a thing at rest. */
const resting = (i: number, n: number, t: number, x: number) => ({
  ...still(i, n, x),
  by: null,
  t,
});

/** A live state at race time `t`, its kart at `x`, listing `things`. */
function report(
  things: RoomThings,
  player: string,
  t: number,
  x: number,
  listed?: RoomThingReport[],
  now = NOW,
) {
  return things.report(player, { t, p: [x, 0.2, 0] }, listed, STARTS, now);
}

/** The room's record of a thing, as a page reads it. */
function record(things: RoomThings, i: number) {
  return things.list().find((thing) => thing.i === i);
}

/** Each racer heard at `now`, by a live state with no things. */
function hear(things: RoomThings, karts: Array<[string, number]>, now: number) {
  for (const [id, x] of karts) report(things, id, 0, x, undefined, now);
}

/** Racers, each last accepted at race time 90,000. */
const racers = (...karts: Array<[string, number]>) =>
  karts.map(([id, x]) => ({ id, position: [x, 0.2, 0] as Triple, t: 90_000 }));

test.describe("room things", () => {
  test("a take from rest needs the kart in reach; a refusal answers as placed", () => {
    const things = new RoomThings();
    expect(report(things, "p1", 100_000, 5, [moving(0, 1, 0.1)])).toEqual({
      relay: [],
      answers: [{ i: 0, n: 0, by: null, t: 0, p: at(0), q: [0, 0, 0, 1] }],
      rested: [],
    });
    expect(report(things, "p1", 133_000, 0.5, [moving(0, 1, 0.1)])).toEqual({
      relay: [moving(0, 1, 0.1)],
      answers: [],
      rested: [],
    });
    expect(things.list()).toEqual([
      { ...moving(0, 1, 0.1), by: "p1", t: 133_000 },
    ]);
    // A thing past the course's list is no thing at all.
    expect(
      report(things, "p1", 166_000, 0.5, [moving(0, 1, 0.2), moving(3, 1, 0)]),
    ).toEqual({ relay: [moving(0, 1, 0.2)], answers: [], rested: [] });
  });

  test("a thing the taker has moving takes another, and that one a third", () => {
    const things = new RoomThings();
    report(things, "p1", 100_000, -0.5, [moving(0, 1, 0)]);
    // The cup flies on to the first plate, which knocks the second, out of
    // the cup's reach; the kart is 3 m back, out of reach of both.
    const { relay, answers } = report(things, "p1", 200_000, -0.3, [
      moving(1, 1, 3.1),
      moving(2, 1, 4.1),
      moving(0, 1, 2.4, 20),
    ]);
    expect(answers).toEqual([]);
    expect(relay.map(({ i }) => i)).toEqual([0, 1, 2]);
    expect(things.list().map(({ by }) => by)).toEqual(["p1", "p1", "p1"]);
    // Without one, the kart alone is too far.
    const alone = new RoomThings();
    expect(
      report(alone, "p1", 200_000, -0.3, [moving(1, 1, 3.1)]).answers,
    ).toHaveLength(1);
  });

  test("of two takes at one count the first wins; the second hears its record", () => {
    const things = new RoomThings();
    report(things, "p1", 100_000, -0.5, [moving(0, 1, 0)]);
    const second = report(things, "p2", 110_000, 0.5, [moving(0, 1, 0.05)]);
    expect(second.relay).toEqual([]);
    expect(second.answers).toEqual([record(things, 0)]);
    expect(second.answers[0]).toMatchObject({ n: 1, by: "p1", t: 100_000 });
    // A count well above is a take, wherever the count had got to (a room
    // that restarted relearns it), but not one further than a race climbs.
    expect(
      report(things, "p2", 143_000, 0.5, [moving(0, 1_002, 0.1)]).relay,
    ).toEqual([]);
    const later = report(things, "p2", 143_000, 0.5, [moving(0, 7, 0.1)]);
    expect(later.relay).toEqual([moving(0, 7, 0.1)]);
    expect(record(things, 0)).toMatchObject({ n: 7, by: "p2" });
    // The old owner's report at its stale count is answered.
    const stale = report(things, "p1", 166_000, -0.5, [moving(0, 1, 0.1)]);
    expect(stale.answers).toEqual([record(things, 0)]);
  });

  test("an owner's report too fast or too far is refused; one at rest frees it", () => {
    const things = new RoomThings();
    report(things, "p1", 100_000, -0.5, [moving(0, 1, 0)]);
    for (const refused of [moving(0, 1, 0.5, 60.02), moving(0, 1, 6.1)]) {
      // Refused, it still moves: no one is told it came to rest.
      expect(report(things, "p1", 200_000, -0.5, [refused])).toEqual({
        relay: [],
        answers: [record(things, 0)],
        rested: [],
      });
    }
    // One behind its record goes quietly.
    expect(report(things, "p1", 100_000, -0.5, [moving(0, 1, 0)])).toEqual({
      relay: [],
      answers: [],
      rested: [],
    });
    const rest = report(things, "p1", 200_000, -0.5, [still(0, 1, 0.4)]);
    expect(rest.relay).toEqual([still(0, 1, 0.4)]);
    expect(record(things, 0)).toEqual(resting(0, 1, 200_000, 0.4));
  });

  test("a thing its owner leaves out has come to rest where it was, for every page", () => {
    const things = new RoomThings();
    report(things, "p1", 100_000, -0.5, [moving(0, 1, 0.2)]);
    expect(report(things, "p1", 133_000, -0.5).rested).toEqual([
      resting(0, 1, 100_000, 0.2),
    ]);
    expect(record(things, 0)).toEqual(resting(0, 1, 100_000, 0.2));
  });

  test("keeps what it records short: to the millimetre", () => {
    const things = new RoomThings();
    const long = {
      i: 0,
      n: 1,
      p: [0.123456789, 0.05, 0],
      q: [0, 0, 0.123456789, 0.99237],
      v: [1.23456789, 0, 0],
      w: [0, 0, 0.987654321],
    } as RoomThingReport;
    const short = {
      ...long,
      p: [0.123, 0.05, 0],
      q: [0, 0, 0.1235, 0.9924],
      v: [1.23, 0, 0],
      w: [0, 0, 0.99],
    };
    expect(report(things, "p1", 100_000, 0.5, [long]).relay).toEqual([short]);
    expect(things.list()).toEqual([{ ...short, by: "p1", t: 100_000 }]);
    // Every thing a course may carry, moving, at the longest the wire lets
    // a rounded record get, still fits one frame to a page, and one from it.
    const longest = {
      p: [-1_999_999.999, -1_999_999.999, -1_999_999.999],
      q: [-0.5001, -0.5001, -0.5001, -0.5001],
      v: [-59.99, -59.99, -59.99],
      w: [-99.99, -99.99, -99.99],
    };
    const all = Array.from({ length: ROOM_THING_LIMIT }, (_, i) => i);
    expect(
      parseServerMessage(
        JSON.stringify({
          type: "things",
          whole: true,
          things: all.map((i) => ({
            i,
            n: 1_000_000_000,
            by: "p999999",
            t: 599_999_999,
            ...longest,
          })),
        }),
      ),
    ).not.toBeNull();
    expect(
      parseClientMessage(
        JSON.stringify({
          type: "state",
          ...kartAt(599_999_999, -1_999_999.999, {
            g: [-1_999_999.999, -1_999_999.999, -1_999_999.999],
          }),
          things: all.map((i) => ({ i, n: 1_000_000_000, ...longest })),
        }),
      ),
    ).not.toBeNull();
  });

  test("a racer that stops hands its things to the nearest in touch, or rests them", () => {
    const things = new RoomThings();
    report(things, "p1", 100_000, 3.5, [moving(1, 1, 3), moving(2, 1, 4)]);
    hear(things, [["p2", 2], ["p3", 5.5]], NOW);
    // p4 is nearer both, but hasn't been heard lately.
    hear(things, [["p4", 3.5]], NOW - ROOM_THING_QUIET_MS - 1);
    // p1 is no longer among the racers: it finished, left, or dropped.
    const handed = things.settle(
      racers(["p2", 2], ["p3", 5.5], ["p4", 3.5]),
      NOW + 10,
    );
    expect(handed.map(({ i, n, by }) => ({ i, n, by }))).toEqual([
      { i: 1, n: 2, by: "p2" },
      { i: 2, n: 2, by: "p3" },
    ]);
    // As it was, from its new owner's own last state's time.
    expect(handed[0]).toEqual({ ...moving(1, 2, 3), by: "p2", t: 90_000 });
    // With no one racing, they come to rest.
    expect(things.settle([], NOW + 20)).toEqual([
      resting(1, 3, 90_000, 3),
      resting(2, 3, 90_000, 4),
    ]);
  });

  test("a quiet owner's thing is handed on; one never listed then comes to rest", () => {
    const things = new RoomThings();
    report(things, "p1", 100_000, -0.5, [moving(0, 1, 0)]);
    hear(things, [["p2", 1]], NOW + 300);
    const around = racers(["p1", -0.5], ["p2", 1]);
    expect(things.settle(around, NOW + ROOM_THING_QUIET_MS)).toEqual([]);
    expect(things.settle(around, NOW + ROOM_THING_QUIET_MS + 1)).toMatchObject([
      { i: 0, n: 2, by: "p2" },
    ]);
    // p2 races on without listing it.
    hear(things, [["p2", 1]], NOW + 700);
    expect(things.settle(around, NOW + 700)).toEqual([]);
    expect(things.settle(around, NOW + 2 * ROOM_THING_QUIET_MS + 2)).toEqual([
      resting(0, 2, 90_000, 0),
    ]);
    // A handed thing its new owner lists at its count is its own.
    const again = new RoomThings();
    report(again, "p1", 100_000, -0.5, [moving(0, 1, 0)]);
    hear(again, [["p2", 1]], NOW);
    again.settle(racers(["p2", 1]), NOW);
    // p2's clock runs behind p1's: its next state is still later than its
    // own last, which the hand-on counts from. Its first report may be a
    // take's reach past what the cap allows; later ones may not.
    expect(
      report(again, "p2", 95_000, 1, [moving(0, 2, 1.7)], NOW + 33).relay,
    ).toHaveLength(1);
    expect(
      report(again, "p2", 128_000, 1, [moving(0, 2, 4.7)], NOW + 66).relay,
    ).toHaveLength(0);
    expect(again.settle(around, NOW + 400)).toEqual([]);
  });

  test("starts afresh for each race, and lists every record", () => {
    const things = new RoomThings();
    report(things, "p1", 100_000, 3.5, [moving(1, 1, 3), still(2, 1, 4.2)]);
    expect(things.list()).toEqual([
      { ...moving(1, 1, 3), by: "p1", t: 100_000 },
      resting(2, 1, 100_000, 4.2),
    ]);
    things.clear();
    expect(things.list()).toEqual([]);
    expect(
      report(things, "p2", 100_000, 5, [moving(1, 1, 3)]).answers,
    ).toMatchObject([{ i: 1, n: 0 }]);
  });

  test("hands things only to loaded racers still racing with a connected seat", () => {
    const entrant = (id: string, extra: object = {}) => ({
      id,
      loaded: true,
      left: false,
      finishMicroseconds: null,
      last: { timeMicroseconds: 0, position: { x: 1, y: 0.2, z: 0 } },
      ...extra,
    });
    const room = {
      players: ["p1", "p2", "p3", "p4", "p5"].map((id) => ({
        id,
        awaySince: id === "p5" ? NOW : null,
      })),
      race: {
        racingAt: NOW,
        entrants: [
          entrant("p1"),
          entrant("p2", { finishMicroseconds: 1 }),
          entrant("p3", { left: true }),
          entrant("p4", { last: null }),
          entrant("p5"),
        ],
      },
    } as unknown as Pick<RoomState, "race" | "players">;
    expect(roomThingRacers(room)).toEqual([
      { id: "p1", position: [1, 0.2, 0], t: 0 },
    ]);
  });

  test("the wire takes things only on a live state, moving or at rest", () => {
    const state = (things: unknown) =>
      JSON.stringify({ type: "state", ...kartAt(0, 0), things });
    expect(
      parseClientMessage(state([moving(0, 1, 0), still(1, 1, 3)])),
    ).not.toBeNull();
    for (const things of [
      [],
      [{ ...still(0, 1, 0), v: [2, 0, 0] }],
      [moving(0, 1, 0), still(0, 1, 0)],
      [moving(128, 1, 0)],
      [still(0, 0, 0)],
      // A rotation of no length has no turn to give.
      [{ ...still(0, 1, 0), q: [0, 0, 0, 0] }],
    ]) {
      expect(parseClientMessage(state(things)), JSON.stringify(things)).toBeNull();
    }
    const resent = { ...kartAt(0, 0), things: [moving(0, 1, 0)] };
    expect(
      parseClientMessage(JSON.stringify({ type: "states", states: [resent] })),
    ).toBeNull();
    const records = (things: unknown) =>
      JSON.stringify({ type: "things", things });
    expect(parseServerMessage(records([resting(0, 0, 0, 0)]))).not.toBeNull();
    for (const contradiction of [
      [{ ...moving(0, 1, 0), by: null, t: 0 }],
      [{ ...still(0, 1, 0), by: "p1", t: 0 }],
      [{ ...moving(0, 0, 0), by: "p1", t: 0 }],
      [],
    ]) {
      expect(parseServerMessage(records(contradiction))).toBeNull();
    }
  });
});

test("a room can number every loose thing a course may carry", () => {
  expect(COURSE_LOOSE_OBJECT_LIMIT).toBeLessThanOrEqual(ROOM_THING_LIMIT);
});

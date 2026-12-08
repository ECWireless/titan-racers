import { expect, test } from "@playwright/test";

import { PageThings, type PageThingMotion } from "../src/game/room/page-things";
import type { RoomThingRecord, RoomThingReport } from "../src/game/room/room-protocol";

// The page's book of a room race's loose things, as page p1 keeps it.

type Triple = [number, number, number];
const AT: Triple = [1, 0.05, 2];
const STILL: Triple = [0, 0, 0];
const TURN: [number, number, number, number] = [0, 0, 0, 1];

function book() {
  return new PageThings(() => "p1");
}

/** A rival's report of thing `i` at count `n`, moving at `v` from `p`, or at rest without one. */
function report(i: number, n: number, p: Triple = AT, v: Triple | null = [1, 0, 0]): RoomThingReport {
  return v ? { i, n, p, q: TURN, v, w: STILL } : { i, n, p, q: TURN };
}

function motion(): PageThingMotion {
  return { p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0] };
}

/** Thing motion as this page's bodies read it. */
const moving = () => ({ p: [1.00049, 0.05, 2] as Triple, q: TURN, v: [3.004, 0, 120] as Triple, w: STILL });

test("a take raises the count and lists the thing on each state, rounded as the room rounds", () => {
  const things = book();
  const before = things.version;
  things.take(4);
  expect(things.version).toBeGreaterThan(before);
  expect(things.get(4)).toMatchObject({ role: "mine", n: 1, by: "p1", pose: null });
  const listed = { i: 4, n: 1, p: [1, 0.05, 2], q: TURN, v: [3, 0, 99], w: STILL };
  expect(things.report(moving)).toEqual([listed]);
  expect(things.report(moving)).toEqual([listed]);
  // Taking it again changes nothing.
  things.take(4);
  expect(things.get(4)!.n).toBe(1);
  // A rival's thing is taken one count up.
  things.relayed("p2", 1_000, [report(5, 3)]);
  things.take(5);
  expect(things.get(5)).toMatchObject({ role: "mine", n: 4 });
});

test("a thing of this page's at rest is listed once without motion, then no more", () => {
  const things = book();
  things.take(2);
  things.rest(2, [1.2345, 0, 0], TURN);
  expect(things.get(2)).toMatchObject({ role: "rest", n: 1, by: null, pose: { p: [1.2345, 0, 0] } });
  expect(things.report(moving)).toEqual([{ i: 2, n: 1, p: [1.235, 0, 0], q: TURN }]);
  expect(things.report(moving)).toBeUndefined();
});

test("a rival's report above this page's count makes the thing its; one below is stale; one level with a take of this page's wins", () => {
  const things = book();
  things.take(5);
  things.relayed("p2", 1_000, [report(5, 2)]);
  expect(things.get(5)).toMatchObject({ role: "theirs", by: "p2", n: 2 });

  things.relayed("p2", 1_000, [report(0, 1)]);
  things.relayed("p3", 1_000, [report(0, 2)]);
  things.take(0);
  expect(things.get(0)).toMatchObject({ role: "mine", n: 3 });
  // Stale, still in flight.
  things.relayed("p2", 2_000, [report(0, 2)]);
  expect(things.get(0)).toMatchObject({ role: "mine", n: 3 });
  // Level with this page's take: the room heard the rival first.
  things.relayed("p2", 2_000, [report(0, 3)]);
  expect(things.get(0)).toMatchObject({ role: "theirs", by: "p2", n: 3 });
  expect(things.mine.has(0)).toBe(false);
  expect(things.theirs.has(0)).toBe(true);
  // Level with another rival's: stale.
  things.relayed("p3", 3_000, [report(0, 3)]);
  expect(things.get(0)).toMatchObject({ by: "p2", n: 3 });
  // This page's own relayed reports are never a rival's.
  things.relayed("p1", 3_000, [report(0, 9)]);
  expect(things.get(0)).toMatchObject({ by: "p2", n: 3 });
});

test("the room's record wins, whatever the counts", () => {
  const things = book();
  const record = (fields: Partial<RoomThingRecord>): RoomThingRecord =>
    ({ i: 0, n: 1, by: null, t: 5_000, p: AT, q: TURN, ...fields }) as RoomThingRecord;
  // A refused take: back to the room's record, at rest.
  things.take(0);
  things.take(0);
  things.records([record({ n: 3 })]);
  expect(things.get(0)).toMatchObject({ role: "rest", n: 3, pose: { p: AT } });
  // Count 0: where it was authored, whatever the pose says.
  things.records([record({ n: 0 })]);
  expect(things.get(0)).toMatchObject({ role: "rest", n: 0, pose: null });
  // Handed on to this page: its own, placed moving, listed at the count.
  things.records([record({ n: 2, by: "p1", v: [0, 1, 0], w: STILL })]);
  expect(things.get(0)).toMatchObject({ role: "mine", n: 2, pose: { p: AT, v: [0, 1, 0] } });
  expect(things.report(moving)).toMatchObject([{ i: 0, n: 2 }]);
  // Handed to another, even below this page's count: theirs, from one sample.
  things.records([record({ n: 1, by: "p2", v: [2, 0, 0], w: STILL })]);
  expect(things.get(0)).toMatchObject({ role: "theirs", by: "p2", n: 1 });
  const out = motion();
  expect(things.sample(0, 5_000, out)).toBe("move");
  expect(out.v).toEqual([2, 0, 0]);
  expect(things.report(moving)).toBeUndefined();
});

test("a whole list puts every thing not listed back where it was authored", () => {
  const things = book();
  things.take(0);
  things.relayed("p2", 1_000, [report(1, 1)]);
  things.take(2);
  things.records(
    [{ i: 2, n: 4, by: null, t: 1_000, p: AT, q: TURN }],
    true,
  );
  expect(things.get(0)).toMatchObject({ role: "rest", n: 0, pose: null });
  expect(things.get(1)).toMatchObject({ role: "rest", n: 0, pose: null });
  expect(things.get(2)).toMatchObject({ role: "rest", n: 4, pose: { p: AT } });
  expect(things.mine.size + things.theirs.size).toBe(0);
});

test("a rival's thing holds before its first report, is interpolated, carries on a tenth of a second, then rests at its owner's rest", () => {
  const things = book();
  things.relayed("p2", 1_000_000, [report(0, 1, [0, 0, 0], [1, 0, 0])]);
  things.relayed("p2", 1_100_000, [report(0, 1, [0.1, 0, 0], [3, 0, 0])]);
  const out = motion();
  expect(things.sample(0, 900_000, out)).toBe("hold");
  expect(things.sample(0, 1_050_000, out)).toBe("move");
  expect(out.p[0]).toBeCloseTo(0.05, 9);
  expect(out.v[0]).toBeCloseTo(2, 9);
  // Past the newest, on at its velocity for 100 ms, then held still.
  expect(things.sample(0, 1_150_000, out)).toBe("move");
  expect(out.p[0]).toBeCloseTo(0.25, 9);
  expect(out.v[0]).toBe(3);
  expect(things.sample(0, 1_500_000, out)).toBe("move");
  expect(out.p[0]).toBeCloseTo(0.4, 9);
  expect(out.v[0]).toBe(0);
  // Its owner not drawn: at the newest report.
  expect(things.sample(0, null, out)).toBe("move");
  expect(out.p[0]).toBeCloseTo(0.1, 9);
  // Turning: halfway between a quarter turn about up.
  const quarter: [number, number, number, number] = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
  things.relayed("p2", 1_200_000, [{ ...report(0, 1, [0.2, 0, 0]), q: quarter }]);
  things.sample(0, 1_150_000, out);
  expect(out.q[1]).toBeCloseTo(Math.sin(Math.PI / 8), 9);
  // Its owner's rest: once shown there, at rest, no one's.
  things.relayed("p2", 1_300_000, [report(0, 1, [0.3, 0, 0], null)]);
  expect(things.sample(0, 1_250_000, out)).toBe("move");
  expect(things.get(0)!.role).toBe("theirs");
  expect(things.sample(0, 1_300_000, out)).toBe("rest");
  expect(things.get(0)).toMatchObject({ role: "rest", by: null, n: 1, pose: { p: [0.3, 0, 0] } });
  expect(things.theirs.size).toBe(0);
});

test("a rival's reports more than two seconds behind its newest are dropped", () => {
  const things = book();
  for (let t = 0; t <= 3_000_000; t += 100_000) {
    things.relayed("p2", t, [report(0, 1, [t / 1e6, 0, 0])]);
  }
  const out = motion();
  expect(things.sample(0, 500_000, out)).toBe("hold");
  expect(things.sample(0, 1_000_000, out)).toBe("move");
});

test("clear starts the book afresh", () => {
  const things = book();
  things.take(0);
  things.relayed("p2", 1_000, [report(1, 1)]);
  const before = things.version;
  things.clear();
  expect(things.version).toBeGreaterThan(before);
  expect([...things.all().keys()]).toEqual([]);
  expect(things.mine.size + things.theirs.size).toBe(0);
  expect(things.report(moving)).toBeUndefined();
});

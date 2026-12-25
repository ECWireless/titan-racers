import { expect, test } from "@playwright/test";

import { getBackRoad } from "../src/game/course/course-back-road";
import { FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { fromPipe, PIPE_INSIDE, type PipeFrame, pipeEnd, toPipe } from "../src/game/course/course-pipe";
import { getRiverRoad } from "../src/game/course/course-river-road";
import type { Vector3 } from "../src/game/enclosure/island-three";
import { createRoadLine, createPlainMove, isOutOnRoad, KNOCKS_IN_PIPE, type LineMotion, PIPE_LINE, WIRE_PIPE } from "../src/game/room/road-line";
import { createRoomCourse } from "../src/game/room/room-course";
import { ROOM_PROTOCOL } from "../src/game/room/room-protocol";
import { applyRoomEvent, createRoomState, type RoomState } from "../src/game/room/room-rules";
import { OpponentTracks } from "../src/game/room/room-race";
import type { RoomToken } from "../src/game/room/room-signing";
import { TEST_KART_CONTACT } from "./support/room-course";

// Where a room's karts are, in the pipe and in the other course (road-line.ts),
// on both courses' own roads, and what the room's own rules say of every
// place sent.

const switchBefore = process.env.NEXT_PUBLIC_RIVER_ROAD;
test.beforeAll(() => (process.env.NEXT_PUBLIC_RIVER_ROAD = "1"));
test.afterAll(() => {
  if (switchBefore === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
  else process.env.NEXT_PUBLIC_RIVER_ROAD = switchBefore;
});

const COURSES = [LONGERON_CROSSING_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT];
type Course = (typeof COURSES)[number];
const roadOf = (course: Course) => getBackRoad(course) ?? getRiverRoad(course)!;
const across = (course: Course) => COURSES.find((other) => other !== course)!;
/** How high a kart's middle rides over the bed, from the bore's axis. */
const RIDE = -0.44;
const FRAME_US = 33_333;
const apart = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const UPRIGHT = { w: 1, x: 0, y: 0, z: 0 };
const ZERO = { x: 0, y: 0, z: 0 };

/** A road's middle, a meter at a time, from its gate to its mouth. */
function getPath(course: Course) {
  const road = roadOf(course);
  const mouth = road.toRoad(road.pipe.inside.origin).s;
  return [...Array.from({ length: Math.floor(mouth) - 1 }, (_, s) => road.point(s, 0, road.height(s, 0) + 0.06)), fromPipe(road.pipe.inside, 0, RIDE, 0)];
}

/** The room, by its own rules: one kart racing in it, past its first gate, last seen at `from`. */
function openRoom(course: Course, from: Vector3) {
  const token: RoomToken = { expiresAt: 0, version: 1, protocol: ROOM_PROTOCOL, room: "abcde", join: "new", courseId: course.courseId, courseRevision: 1, course: createRoomCourse(course), physicsVersion: "spec", karts: [], player: { key: "k", signedIn: false, username: null } };
  let state: RoomState = createRoomState(token);
  state.players = [{ awaySince: null, id: "p1", kartId: null, karts: [], key: "k", name: "Guest 1", ready: true, signedIn: false }];
  state.race = {
    doors: [],
    entrants: [{ contact: TEST_KART_CONTACT, finishMicroseconds: null, finishedAt: null, gates: 1, id: "p1", kartId: "kart", kartRevision: 1, last: { position: from, timeMicroseconds: 0 }, lastGate: null, left: false, loaded: true, name: "Guest 1", signedIn: false, slot: 0 }],
    firstFinishAt: null,
    id: "race",
    loadDeadline: 0,
    racingAt: 0,
  };
  const said = { gates: 0, refused: 0, sent: 0 };
  return {
    said,
    send(t: number, p: [number, number, number], r = false) {
      const { accepted, state: next } = applyRoomEvent(state, { now: t / 1000, playerId: "p1", state: { p, q: [0, 0, 0, 1], r, s: 0, t, v: [0, 0, 0], w: [0, 0, 0] }, type: "state" });
      said.sent += 1;
      if (!accepted) said.refused += 1;
      said.gates += next.race!.entrants[0]!.gates - state.race!.entrants[0]!.gates;
      state = next;
      return accepted === true;
    },
  };
}

/** One page of a room: its kart, in its own course's coordinates, and in a pipe of its own length. */
function openPage(home: Course, { at }: { at: Vector3 }) {
  const homeFrame = roadOf(home).pipe.inside;
  const farFrame = roadOf(across(home)).pipe.inside;
  const line = createRoadLine();
  line.lay(homeFrame);
  let frame: PipeFrame = homeFrame;
  let sections: number = PIPE_INSIDE.sections;
  let place = at;
  let velocity: Vector3 = ZERO;
  let z: number | null = null;
  return {
    line,
    get all() {
      return pipeEnd(sections) + PIPE_INSIDE.through;
    },
    get place() {
      return place;
    },
    get z() {
      return z;
    },
    /** Drives, or is set down, at a place outside the pipe. */
    putAt(next: Vector3, going: Vector3 = ZERO) {
      place = next;
      velocity = going;
      z = null;
      line.follow(null, pipeEnd(sections));
    },
    /** The same in the pipe, so far in from the mouth in its own course. */
    putIn(depth: number, going = 0) {
      z = depth;
      place = fromPipe(frame, 0, RIDE, depth);
      const { forward } = frame;
      velocity = { x: forward.x * going, y: forward.y * going, z: forward.z * going };
      line.follow(depth, pipeEnd(sections));
    },
    lengthen(count: number) {
      sections = count;
      line.follow(z, pipeEnd(count));
    },
    /** Its course is changed under it, there or back. */
    cross() {
      const back = frame === farFrame;
      z = this.all - z!;
      frame = back ? homeFrame : farFrame;
      line.cross(back ? null : farFrame);
      place = fromPipe(frame, 0, RIDE, z);
      line.follow(z, pipeEnd(sections));
    },
    get kart(): LineMotion {
      return { position: place, rotation: UPRIGHT, spin: ZERO, velocity };
    },
    /** Its place as the wire has it. */
    get sent() {
      const { x, y, z: along } = line.toWire(this.kart).position;
      return [x, y, along].map((value) => Math.round(value * 1000) / 1000) as [number, number, number];
    },
  };
}
type Page = ReturnType<typeof openPage>;

/** Drives a page's kart along a path outside the pipe, or a way in it, at so many m/s, a state sent each thirtieth of a second. */
function createDriver(page: Page, room: ReturnType<typeof openRoom>, speed: number) {
  const step = speed / 30;
  let t = 0;
  let fastest = 0;
  let last = page.sent;
  const send = () => {
    t += FRAME_US;
    const { sent } = page;
    fastest = Math.max(fastest, Math.hypot(...sent.map((value, axis) => value - last[axis]!)) * 30);
    last = sent;
    room.send(t, sent);
  };
  return {
    get fastest() {
      return fastest;
    },
    along(path: Vector3[]) {
      for (const next of path) {
        for (let left = apart(page.place, next); left > step; left = apart(page.place, next)) {
          const { x, y, z } = page.place;
          const part = step / left;
          page.putAt({ x: x + (next.x - x) * part, y: y + (next.y - y) * part, z: z + (next.z - z) * part });
          send();
        }
      }
      page.putAt(path.at(-1)!);
      send();
    },
    /** In the pipe, on to `to`, `at` each step. */
    inPipe(to: number, at: () => void = () => undefined) {
      if (page.z === null) {
        page.putIn(0.05);
        send();
      }
      const way = Math.sign(to - page.z!);
      while ((to - page.z!) * way > step) {
        page.putIn(page.z! + way * step, way * speed);
        at();
        send();
      }
    },
  };
}

for (const home of COURSES) {
  const far = across(home);
  for (const sections of [25, 35, 50]) {
    for (const speed of [8, 23]) {
      test(`${home.courseId}: the room takes every place of a kart out, there, and back, turning round in a pipe of ${sections} at ${speed} m/s`, () => {
        // All the way there and back at speed; the slower only the roads' last 300 m, inside the ten minutes a race may last.
        const last = speed > 10 ? 0 : -300;
        const [out, back] = [getPath(home).slice(last), getPath(far).slice(last)];
        const page = openPage(home, { at: out[0]! });
        const room = openRoom(home, out[0]!);
        const driver = createDriver(page, room, speed);
        const depths: number[] = [];
        const seen = () => {
          depths.push(page.line.depth!);
          // One long joint at a time, as a slow building puts them on.
          if (page.z! > 30 && longer < sections) page.lengthen((longer += 5));
        };
        let longer: number = PIPE_INSIDE.sections;
        driver.along(out);
        // In, back toward the mouth before the handover, and in again.
        driver.inPipe(45, seen);
        driver.inPipe(16, seen);
        driver.inPipe(page.all - 25, seen);
        const before = [page.sent, page.line.depth!] as const;
        page.cross();
        expect(page.line.depth!).toBeCloseTo(before[1], 9);
        page.sent.forEach((value, axis) => expect(Math.abs(value - before[0][axis]!)).toBeLessThan(0.0011));
        // Turned round after it, and on out.
        driver.inPipe(40, seen);
        driver.inPipe(0.05, seen);
        // Never thrown on or back: no step is longer on the line than the kart's own by more than the pipe's own lengthening shares out.
        const steps = depths.slice(1).map((depth, k) => Math.abs(depth - depths[k]!));
        expect(Math.max(...steps)).toBeLessThan((speed / 30) * 1.7);
        if (sections === 25) expect(Math.max(...steps)).toBeLessThan(speed / 30 + 1e-6);
        // The other course's road to its gate, all its objects, and back; then home through the pipe, taken back by the same rules.
        page.lengthen(25);
        longer = 25;
        driver.along([...back].reverse());
        if (speed > 10) driver.along(far.objects.slice(0, 80).map(({ transform }) => transform.position));
        driver.along(back);
        driver.inPipe(38, seen);
        driver.inPipe(20, seen);
        driver.inPipe(page.all - 20, seen);
        page.cross();
        driver.inPipe(0.05, seen);
        page.lengthen(25);
        driver.along([...out].reverse());
        expect(room.said).toEqual({ gates: 0, refused: 0, sent: room.said.sent });
        expect(room.said.sent).toBeGreaterThan(4000);
        // Squeezed, never stretched: nowhere faster than it drives, but for the millimeters.
        expect(driver.fastest).toBeLessThan(speed + 0.2);
      });
    }
  }

  test(`${home.courseId}: home is sent as it is, and every place says which part it is in`, () => {
    const page = openPage(home, { at: ZERO });
    const frame = roadOf(home).pipe.inside;
    for (const place of [...getPath(home).slice(0, -1), ...home.objects.map(({ transform }) => transform.position)]) {
      page.putAt(place, { x: 1, y: 2, z: 3 });
      const { kart } = page;
      // The very same numbers, not only equal ones.
      expect(page.line.toWire(kart)).toBe(kart);
      expect(page.line.onLine(kart)).toBe(kart);
      expect(page.line.fromWire(kart)).toBe(kart);
      expect(toPipe(frame, place).z).toBeLessThan(0);
    }
    page.putIn(20);
    page.cross();
    for (const place of [...getPath(far).slice(0, -1), ...far.objects.map(({ transform }) => transform.position)]) {
      page.putAt(place);
      expect(toPipe(frame, page.line.toWire(page.kart).position).z).toBeGreaterThan(WIRE_PIPE);
    }
  });

  test(`${home.courseId}: two pages see each other where they are, on either side of the handover`, () => {
    /** Where `reader` draws `sender`'s kart, as sent to the millimeter; null if it does not. */
    const draw = (reader: Page, sender: Page) => {
      const { position, rotation, velocity } = sender.line.toWire(sender.kart);
      const [x, y, z] = sender.sent;
      expect(apart(position, { x, y, z })).toBeLessThan(0.001);
      const got = reader.line.fromWire({ position: { x, y, z }, rotation, spin: ZERO, velocity });
      const pose = { position: { ...got.position }, rotation: { ...got.rotation } };
      return reader.line.showHere(pose) ? { ...pose, speed: Math.hypot(got.velocity.x, got.velocity.y, got.velocity.z) } : null;
    };
    const [one, other] = [openPage(home, { at: ZERO }), openPage(home, { at: ZERO })];
    const homeFrame = roadOf(home).pipe.inside;
    for (const [a, b] of [[10, 12.5], [20, 20], [55, 3], [31, 44]] as const) {
      const pair = [openPage(home, { at: ZERO }), openPage(home, { at: ZERO })] as const;
      pair[0].putIn(a, 9);
      pair[1].putIn(b, 9);
      const check = () => {
        for (const [reader, sender] of [[pair[0], pair[1]], [pair[1], pair[0]]] as const) {
          const drawn = draw(reader, sender)!;
          // Through the pipe as the reader has it: the gap is the true one.
          expect(Math.abs(apart(drawn.position, reader.place) - Math.abs(a - b))).toBeLessThan(0.01);
          expect(drawn.speed).toBeCloseTo(9, 1);
        }
      };
      check();
      pair[0].cross();
      check();
      // Turned with the pipe: a kart that faces as it did faces the other way about in the other's coordinates.
      const turned = draw(pair[0], pair[1])!.rotation;
      expect(Math.hypot(turned.w, turned.x, turned.y, turned.z)).toBeCloseTo(1, 6);
      pair[1].cross();
      check();
    }
    // One stays home, the other goes: seen as far in as the bore is, and no more; and back.
    one.putAt(getPath(home).at(-20)!);
    other.putIn(8);
    expect(apart(draw(one, other)!.position, other.place)).toBeLessThan(0.01);
    other.putIn(14);
    expect(draw(one, other)).toBeNull();
    expect(draw(other, one)).not.toBeNull();
    other.cross();
    expect(draw(other, one)).toBeNull();
    other.putAt(getPath(far).at(-20)!);
    expect([draw(one, other), draw(other, one)]).toEqual([null, null]);
    // Both there: rigidly, a kilometer from home, to the millimeter.
    one.putIn(20);
    one.cross();
    one.putAt(getPath(far).at(-23)!);
    expect(apart(draw(one, other)!.position, other.place)).toBeLessThan(0.002);
    // A push on the line is the same push here.
    const push = one.line.turnHere({ x: 1, y: 2, z: 3 });
    expect(Math.hypot(push.x, push.y, push.z)).toBeCloseTo(Math.hypot(1, 2, 3), 9);
    // In a pipe one page has lengthened, the other's kart is still ahead of it, or behind, and never past an end.
    const [long, short] = [openPage(home, { at: ZERO }), openPage(home, { at: ZERO })];
    long.putIn(33);
    long.lengthen(50);
    long.putIn(80);
    for (const depth of [2, 30, 58]) {
      short.putIn(depth);
      const drawn = toPipe(homeFrame, draw(long, short)!.position).z;
      expect(drawn).toBeGreaterThan(0);
      expect(drawn).toBeLessThan(long.all);
      expect(Math.sign(drawn - 80)).toBe(Math.sign(depth - long.line.depth!));
    }
  });
}

test("the depth carried is right after a reset, a righting, a push back, and a page that starts again", () => {
  const home = COURSES[0]!;
  const page = openPage(home, { at: ZERO });
  page.putIn(33);
  page.lengthen(50);
  page.putIn(70);
  const { depth } = page.line;
  const share = (z: number) => (z >= 70 ? depth! + ((z - 70) * (PIPE_LINE - depth!)) / (page.all - 70) : (depth! * z) / 70);
  // Righted where it is, it is where it was.
  page.putIn(70);
  expect(page.line.depth).toBeCloseTo(depth!, 9);
  // Pushed back a little, and on again, it comes back to the same place but for the lengthening's share of the way.
  page.putIn(69.8);
  expect(page.line.depth).toBeCloseTo(share(69.8), 9);
  page.putIn(70);
  expect(Math.abs(page.line.depth! - depth!)).toBeLessThan(0.15);
  // Set down at a marker farther back: in between, in proportion, so where every other page has it is where it draws them.
  const { depth: at } = page.line;
  page.putIn(51);
  expect(page.line.depth).toBeCloseTo((at! * 51) / 70, 9);
  // Backed right out it is at the mouth, and in again in a pipe of the usual length it is where it is.
  page.putIn(0.01);
  expect(page.line.depth!).toBeLessThan(0.01);
  page.putAt(getPath(home).at(-3)!);
  expect(page.line.depth).toBeNull();
  page.lengthen(25);
  page.putIn(12);
  expect(page.line.depth).toBeCloseTo(12, 9);
  // Taken home by a reset from the pipe, it is home.
  page.putAt(getPath(home)[3]!);
  expect(page.sent).toEqual(Object.values(getPath(home)[3]!).map((value) => Math.round(value * 1000) / 1000));
  // A page that starts again sits the race out (room-play.tsx) and keeps no depth: a new line has none, and needs none to read the others.
  const again = createRoadLine();
  expect(again.depth).toBeNull();
  again.lay(roadOf(home).pipe.inside);
  page.putIn(9);
  const drawn = again.fromWire(page.line.toWire(page.kart));
  expect(again.showHere(drawn)).toBe(true);
  expect(apart(drawn.position, page.place)).toBeLessThan(0.001);
});

test("a kart reset in the other course waits for the room's pace, and one reset home does not", () => {
  const [home, far] = [COURSES[0]!, COURSES[1]!];
  const path = getPath(far);
  const page = openPage(home, { at: ZERO });
  page.putIn(30);
  page.cross();
  page.putAt(path[900]!);
  const room = openRoom(home, { x: page.sent[0], y: page.sent[1], z: page.sent[2] });
  const move = createPlainMove();
  expect(move.waiting).toBe(false);
  expect(move.allows(FRAME_US, page.sent)).toBe(true);
  room.send(FRAME_US, page.sent);
  move.begin({ p: page.sent, t: FRAME_US });
  page.putAt(path[850]!);
  expect(room.send(2 * FRAME_US, page.sent)).toBe(false);
  let t = 2 * FRAME_US;
  while (!move.allows(t, page.sent)) {
    expect(move.waiting).toBe(true);
    t += FRAME_US;
  }
  expect(t / 1e6).toBeGreaterThan(0.6);
  expect(t / 1e6).toBeLessThan(50 / 25 + 0.3);
  expect(move.waiting).toBe(false);
  expect(room.send(t, page.sent)).toBe(true);
  // Close by, it still goes unheard long enough for the others to set it there and not slide it.
  move.begin({ p: page.sent, t });
  expect(move.allows(t + 550_000, page.sent)).toBe(false);
  expect(move.allows(t + 650_000, page.sent)).toBe(true);
  // Home, to the race's own point, it goes at once as a reset.
  const { recovery } = createRoomCourse(home).checkpoints[0]!;
  const { x, y, z } = recovery.position;
  expect(room.send(t + FRAME_US, [x, y, z], true)).toBe(true);
  // Nothing sent yet, nothing to wait for.
  move.begin(null);
  expect(move.waiting).toBe(false);
});

test("a room's kart is out on the road past the line, until it comes back over it", () => {
  const rule = { gate: { half: 2, inside: -1, s: 0 }, half: 3, line: 45 };
  const at = (s: number, t = 0) => ({ s, t });
  expect(isOutOnRoad(false, at(44), at(44.9), rule)).toBe(false);
  expect(isOutOnRoad(false, at(44.9), at(45.1), rule)).toBe(true);
  expect(isOutOnRoad(false, at(44.9, 9), at(45.1, 9), rule)).toBe(false);
  expect(isOutOnRoad(true, at(700), at(701), rule)).toBe(true);
  expect(isOutOnRoad(true, at(45.1), at(44.9), rule)).toBe(false);
});

test("opponents' states go on the line as they arrive, and home's as they came", () => {
  const home = COURSES[0]!;
  const sender = openPage(home, { at: ZERO });
  const reader = openPage(home, { at: ZERO });
  const tracks = new OpponentTracks();
  tracks.road = reader.line;
  const send = (t: number) => {
    const { velocity } = sender.line.toWire(sender.kart);
    tracks.add({ from: "p2", p: sender.sent, q: [0, 0, 0, 1], r: false, s: 0, t, type: "state", v: [velocity.x, velocity.y, velocity.z], w: [0, 0, 0] }, t);
  };
  // In at 10 m/s: a tenth of a second on, the estimate is a meter on, not a third of one, nor three.
  sender.putIn(12, 10);
  send(1_000_000);
  const body = tracks.estimate("p2")!.present(1_100_000)!;
  expect(toPipe(roadOf(home).pipe.inside, body.position).z).toBeCloseTo(13, 2);
  const [last] = getPath(home).slice(-9);
  sender.putAt(last!);
  send(1_200_000);
  expect(tracks.estimate("p2")!.present(2e9) && tracks.estimate("p2")!.newestUs).toBe(1_200_000);
  // Karts in the pipe pass through each other, in one place to change.
  expect(KNOCKS_IN_PIPE).toBe(false);
});

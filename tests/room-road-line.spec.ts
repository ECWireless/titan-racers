import { expect, test } from "@playwright/test";

import { getBackRoad } from "../src/game/course/course-back-road";
import { FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { fromPipe, PIPE_INSIDE, type PipeFrame, pipeEnd, toPipe, turnPipe } from "../src/game/course/course-pipe";
import { getRiverRoad } from "../src/game/course/course-river-road";
import { add, cross, scaled, type Vector3 } from "../src/game/enclosure/island-three";
import { createRoadLine, createPlainMove, isOutOnRoad, KNOCKS_IN_PIPE, type LineMotion, PIPE_LINE, WIRE_PIPE } from "../src/game/room/road-line";
import { contactEntrants, type RoomContact, RoomContacts } from "../src/game/room/room-contacts";
import { createRoomCourse } from "../src/game/room/room-course";
import { ROOM_PROTOCOL } from "../src/game/room/room-protocol";
import { applyRoomEvent, createRoomState, type RoomKartState, type RoomState } from "../src/game/room/room-rules";
import { OpponentTracks } from "../src/game/room/room-race";
import { roomContactShape, type RoomToken } from "../src/game/room/room-signing";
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
type Quaternion = LineMotion["rotation"];
/** A direction, in a pipe's own axes: across it, up, and in. */
const alongPipe = ({ forward, right, up }: PipeFrame, v: Vector3) => [right, up, forward].map((axis) => v.x * axis.x + v.y * axis.y + v.z * axis.z);
/** A vector turned by a quaternion. */
const turned = ({ w, x, y, z }: Quaternion, v: Vector3) => {
  const q = { x, y, z };
  const once = cross(q, v);
  return add(add(v, once, 2 * w), cross(q, once), 2);
};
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
  // Not level, nor straight along the pipe, and turning: each way it is taken shows.
  const lean = Math.hypot(0.9, 0.1, 0.3, 0.2);
  let rotation: Quaternion = { w: 0.9 / lean, x: 0.1 / lean, y: 0.3 / lean, z: 0.2 / lean };
  let spin: Vector3 = { x: 0.4, y: -1.1, z: 0.7 };
  return {
    line,
    get frame() {
      return frame;
    },
    /** Whether it is on the other course. */
    get isAcross() {
      return frame === farFrame;
    },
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
      // As the canvas turns the kart with the pipe about it.
      const move = turnPipe(frame, back ? homeFrame : farFrame, pipeEnd(sections));
      velocity = move.direction({ ...velocity });
      spin = move.direction({ ...spin });
      rotation = move.rotation({ ...rotation });
      z = this.all - z!;
      frame = back ? homeFrame : farFrame;
      line.cross(back ? null : farFrame);
      place = fromPipe(frame, 0, RIDE, z);
      line.follow(z, pipeEnd(sections));
    },
    /** Set down where it is: what it sees in the pipe is there at once. */
    settle: () => line.settle(),
    get kart(): LineMotion {
      return { position: place, rotation, spin, velocity };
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
      const { position, rotation, spin, velocity } = sender.line.toWire(sender.kart);
      const [x, y, z] = sender.sent;
      expect(apart(position, { x, y, z })).toBeLessThan(0.001);
      const got = reader.line.fromWire({ position: { x, y, z }, rotation, spin, velocity });
      const pose = { position: { ...got.position }, rotation: { ...got.rotation } };
      // Its motion, on the line, in the reader's own coordinates.
      const motion = { spin: reader.line.turnHere({ ...got.spin }), velocity: reader.line.turnHere({ ...got.velocity }) };
      return reader.line.showHere(pose) ? { ...pose, ...motion, speed: Math.hypot(got.velocity.x, got.velocity.y, got.velocity.z) } : null;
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
          // The same way about in the pipe for both: its nose, its roof, its going, its spin, and a push given it.
          const flip = reader.isAcross === sender.isAcross ? 1 : -1;
          const agree = (here: Vector3, there: Vector3) => {
            const [a, b] = [alongPipe(reader.frame, here), alongPipe(sender.frame, there)];
            [flip * b[0]!, b[1]!, flip * b[2]!].forEach((value, k) => expect(Math.abs(a[k]! - value)).toBeLessThan(0.02));
          };
          for (const axis of [{ x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }]) agree(turned(drawn.rotation, axis), turned(sender.kart.rotation, axis));
          agree(drawn.velocity, sender.kart.velocity);
          agree(drawn.spin, sender.kart.spin);
          const push = { x: 3, y: 1, z: -2 };
          agree(reader.line.turnHere({ ...push }), sender.line.turnHere({ ...push }));
        }
      };
      check();
      pair[0].cross();
      check();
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
    // In a pipe one page has lengthened, the other's kart is still ahead of it, or behind, and never past an end.
    const [long, short] = [openPage(home, { at: ZERO }), openPage(home, { at: ZERO })];
    long.putIn(33);
    long.lengthen(50);
    long.putIn(80);
    long.settle();
    for (const depth of [2, 30, 58]) {
      short.putIn(depth);
      const drawn = toPipe(homeFrame, draw(long, short)!.position).z;
      expect(drawn).toBeGreaterThan(0);
      expect(drawn).toBeLessThan(long.all);
      expect(Math.sign(drawn - 80)).toBe(Math.sign(depth - long.line.depth!));
    }
  });
}

for (const home of COURSES) {
  const far = across(home);

  test(`${home.courseId}: a kart on the ground beside either mouth is on the course it is on, past the mouth's face too`, () => {
    const [stays, goes, other] = [openPage(home, { at: ZERO }), openPage(home, { at: ZERO }), openPage(home, { at: ZERO })];
    for (const page of [goes, other]) {
      page.putIn(20);
      page.cross();
    }
    goes.putAt(getPath(far).at(-9)!);
    stays.putAt(getPath(home).at(-9)!);
    const show = (reader: Page, sender: Page) => {
      const got = reader.line.fromWire({ ...sender.line.toWire(sender.kart) });
      const pose = { position: { ...got.position }, rotation: { ...got.rotation } };
      const where = reader.line.showHere(pose);
      return where && { gone: apart(pose.position, sender.place), where };
    };
    let looked = 0;
    for (const x of [-12, -9, -5, -2, -0.9, 0.9, 2, 5, 9, 12]) {
      for (const y of [-1, RIDE, 0.6]) {
        for (const z of [-1, -0.3, 0, 0.3, 0.7, 1, 2.4]) {
          // Across, to one there and to one at home.
          other.putAt(fromPipe(other.frame, x, y, z));
          expect(show(goes, other)).toEqual({ gone: expect.closeTo(0, 2), where: "open" });
          expect(show(stays, other)).toBeNull();
          // At home, to the same two.
          const neighbor = openPage(home, { at: fromPipe(stays.frame, x, y, z) });
          expect(show(stays, neighbor)).toEqual({ gone: 0, where: "open" });
          expect(show(goes, neighbor)).toBeNull();
          looked += 1;
        }
      }
    }
    expect(looked).toBe(210);
  });

  test(`${home.courseId}: a rival standing in the pipe is drawn standing, though this page's pipe is made longer and shorter`, () => {
    const [reader, rival] = [openPage(home, { at: ZERO }), openPage(home, { at: ZERO })];
    const speed = 10;
    const depthOf = () => {
      const got = reader.line.fromWire(rival.line.toWire(rival.kart));
      const pose = { position: { ...got.position }, rotation: { ...got.rotation } };
      return reader.line.showHere(pose) ? toPipe(reader.frame, pose.position).z : null;
    };
    let shown: number | null = null;
    let most = 0;
    /** One frame: at most this far from where it was drawn the last. */
    const frame = () => {
      reader.line.settle(1 / 60);
      const next = depthOf();
      if (shown !== null && next !== null) most = Math.max(most, Math.abs(next - shown));
      shown = next;
    };
    rival.putIn(35);
    for (let z = 5; z < 34; z += speed / 60) {
      reader.putIn(z, speed);
      // A slow building puts five more sections on ahead of it.
      if (z > 30 && reader.all < 61) reader.lengthen(30);
      frame();
    }
    expect(reader.all).toBeGreaterThan(72);
    expect(most).toBeGreaterThan(0);
    // 1.9 m at once before; now a third of what this kart itself goes in a frame.
    expect(most).toBeLessThan(0.07);
    for (let k = 0; k < 600; k++) frame();
    // And it comes to rest where the pipe's length has it.
    const { all, z } = reader;
    expect(shown!).toBeCloseTo(z! + ((35 - reader.line.depth!) * (all - z!)) / (PIPE_LINE - reader.line.depth!), 2);

    // Back out by the mouth in a pipe still long, which is shorter again behind it: the rival stands 8 m in.
    rival.putIn(8);
    for (let at = 20; at > 0; at -= speed / 60) reader.putIn(at, -speed);
    reader.putIn(0.02);
    reader.settle();
    [shown, most] = [null, 0];
    frame();
    expect(shown!).toBeGreaterThan(9);
    reader.putAt(getPath(home).at(-3)!);
    reader.lengthen(25);
    for (let k = 0; k < 900; k++) frame();
    expect(most).toBeLessThan(0.02);
    expect(shown!).toBeCloseTo(8, 2);
  });

  test(`${home.courseId}: a rival at a mouth is drawn at it, going in or out, however lately this page's pipe was made longer or shorter`, () => {
    /** How far in from the reader's own mouth a rival is drawn, that is in its course's end of the pipe or before it. */
    const show = (reader: Page, rival: Page) => {
      const got = reader.line.fromWire(rival.line.toWire(rival.kart));
      const pose = { position: { ...got.position }, rotation: { ...got.rotation } };
      return reader.line.showHere(pose) && toPipe(reader.frame, pose.position).z;
    };
    const goTo = (rival: Page, z: number) => (z < 0 ? rival.putAt(fromPipe(rival.frame, 0, RIDE, z)) : rival.putIn(z));
    const cases: Array<{ name: string; ready: () => Page; isAcross: boolean }> = [
      // Twelve meters put on at the middle, and the course changed in the same step: 42.9 m from the new mouth, 30.9 on the line.
      { name: "lengthened, and across", isAcross: true, ready: () => {
        const reader = openPage(home, { at: ZERO });
        reader.putIn(30, 9);
        reader.settle();
        reader.lengthen(30);
        reader.cross();
        expect(reader.z).toBeCloseTo(42.9, 6);
        expect(PIPE_LINE - reader.line.depth!).toBeCloseTo(30.9, 6);
        return reader;
      } },
      // Out by a mouth, the pipe left behind it as long as any again.
      { name: "out, and shorter behind", isAcross: false, ready: () => {
        const reader = openPage(home, { at: ZERO });
        reader.lengthen(50);
        reader.putIn(40, -9);
        for (let z = 40; z > 0.02; z -= 0.15) reader.putIn(z, -9);
        reader.settle();
        reader.putAt(fromPipe(reader.frame, 0, RIDE, -2));
        reader.lengthen(25);
        return reader;
      } },
      // The same before it is out: a meter in, a kart that turns round there.
      { name: "a meter in, and longer ahead", isAcross: false, ready: () => {
        const reader = openPage(home, { at: ZERO });
        reader.putIn(1, 9);
        reader.settle();
        reader.lengthen(50);
        return reader;
      } },
    ];
    for (const { isAcross, name, ready } of cases) {
      const rival = openPage(home, { at: ZERO });
      if (isAcross) {
        rival.putIn(35);
        rival.cross();
      }
      // At rest a hand either side of the mouth's face, at every moment of the easing.
      const waits = ready();
      let steps = 0;
      for (let k = 0; k < 360; k++) {
        waits.line.settle(1 / 60);
        goTo(rival, -0.02);
        const before = show(waits, rival)!;
        goTo(rival, 0.02);
        steps = Math.max(steps, Math.abs(show(waits, rival)! - before));
      }
      expect(steps, name).toBeLessThan(0.15);
      // Driven through it each way, begun at each of those moments: no frame shows it going four times its own pace.
      for (const way of [1, -1]) {
        for (let from = 0; from < 240; from += 12) {
          const reader = ready();
          for (let k = 0; k < from; k++) reader.line.settle(1 / 60);
          let [last, most, seen] = [null as number | null, 0, 0];
          for (let z = -4 * way; Math.abs(z) <= 4; z += (way * 9) / 60) {
            reader.line.settle(1 / 60);
            goTo(rival, z);
            const at = show(reader, rival)!;
            if (last !== null) most = Math.max(most, Math.abs(at - last));
            last = at;
            seen += 1;
          }
          expect(seen).toBeGreaterThan(50);
          expect(most, `${name}, ${way > 0 ? "in" : "out"} from ${from}`).toBeLessThan((4 * 9) / 60);
        }
      }
    }
  });

  test(`${home.courseId}: a rival opens the screen by its place, or its pace toward it, and not once it has gone silent`, () => {
    const page = openPage(home, { at: ZERO });
    const { frame } = page;
    const opens = (x: number, z: number, speed = 0, silent = 0) => {
      const { forward } = frame;
      return page.line.opensScreen({ position: fromPipe(frame, x, RIDE, z), velocity: { x: forward.x * speed, y: forward.y * speed, z: forward.z * speed } }, silent * 1e3);
    };
    // By its place: close before it, and in it; not beside it, nor farther.
    expect([-9, -7, 0, 7, 9].map((z) => opens(0, z))).toEqual([false, true, true, true, false]);
    expect([-3, 3].map((x) => opens(x, 0))).toEqual([false, false]);
    // By its pace: a second and a half from it, whichever way it comes, and not going away from it.
    for (const speed of [8, 23]) {
      expect(opens(0, -speed * 1.4, speed)).toBe(true);
      expect(opens(0, speed * 1.4, -speed)).toBe(true);
      expect(opens(0, -speed * 1.6, speed)).toBe(false);
      expect(opens(0, speed * 1.6, -speed)).toBe(false);
      expect(opens(0, -speed * 1.4, -speed)).toBe(false);
      expect(opens(0, speed * 1.4, speed)).toBe(false);
    }
    // Nothing received from it for a second: it is opened for no more.
    expect(opens(0, 1, 0, 0.99)).toBe(true);
    expect(opens(0, 1, 0, 1.01)).toBe(false);
    expect(opens(0, -20, 23, 1.01)).toBe(false);
    // Nor is there a screen to open before the road is worked out.
    expect(createRoadLine().opensScreen({ position: frame.origin, velocity: ZERO }, 0)).toBe(false);
  });

  test(`${home.courseId}: one leaving as another comes back, in pipes of different lengths, pass at the same place on both pages, and the room takes both`, () => {
    const [goes, returns] = [openPage(home, { at: ZERO }), openPage(home, { at: ZERO })];
    returns.putIn(35);
    returns.cross();
    const speed = 9;
    const [near, beyond] = [fromPipe(goes.frame, 0, RIDE, -10), fromPipe(returns.frame, 0, RIDE, -10)];
    goes.putAt(near);
    returns.putAt(beyond);
    returns.lengthen(25);
    const rooms = [openRoom(home, near), openRoom(home, { x: returns.sent[0], y: returns.sent[1], z: returns.sent[2] })];
    const place = (page: Page, z: number) => {
      // Past its change of course it counts from the other mouth.
      if (z < 0) page.putAt(fromPipe(page.frame, 0, RIDE, z), scaled(page.frame.forward, speed));
      else page.putIn(z, speed);
    };
    /** Where a page draws another's kart, and itself, along its own pipe. */
    const look = (reader: Page, sender: Page) => {
      const got = reader.line.fromWire(sender.line.toWire(sender.kart));
      expect(apart(got.position, sender.line.onLine(sender.kart).position)).toBeLessThan(0.001);
      const pose = { position: { ...got.position }, rotation: { ...got.rotation } };
      return reader.line.showHere(pose) && toPipe(reader.frame, pose.position).z - toPipe(reader.frame, reader.place).z;
    };
    const turned = new Map<Page, number>();
    let [passed, both] = [0, 0];
    const drive = (page: Page, longest: number, along: number) => {
      const out = turned.get(page);
      if (out !== undefined) {
        // On out by the other mouth, in what is left of its own pipe.
        const left = out - along;
        if (left > 0) page.putIn(left, -speed);
        else page.putAt(fromPipe(page.frame, 0, RIDE, left), scaled(page.frame.forward, -speed));
        return;
      }
      place(page, along);
      if (along > 30 && page.all < pipeEnd(longest)) page.lengthen(longest);
      if (along > 38) {
        turned.set(page, page.all);
        page.cross();
      }
    };
    let before: number | null = null;
    for (let n = 1; n < 340; n++) {
      const t = n * FRAME_US;
      const along = -10 + (speed * t) / 1e6;
      drive(goes, 45, along);
      drive(returns, 30, along);
      [goes, returns].forEach((page, k) => rooms[k]!.send(t, page.sent));
      // Who is nearer home on the line, and the same as either page sees it.
      const depth = (page: Page) => toPipe(roadOf(home).pipe.inside, page.line.onLine(page.kart).position).z;
      const ahead = depth(returns) - depth(goes);
      if (before !== null && before > 0 && ahead <= 0) passed += 1;
      before = ahead;
      goes.line.settle(1 / 30);
      returns.line.settle(1 / 30);
      const [seenByOne, seenByOther] = [look(goes, returns), look(returns, goes)];
      if (seenByOne === null || seenByOther === null || Math.abs(ahead) < 0.05) continue;
      both += 1;
      expect(Math.sign(seenByOne as number), `at ${t}`).toBe(Math.sign(ahead) * (goes.isAcross ? -1 : 1));
      expect(Math.sign(seenByOther as number), `at ${t}`).toBe(-Math.sign(ahead) * (returns.isAcross ? -1 : 1));
    }
    expect(passed).toBe(1);
    expect(both).toBeGreaterThan(100);
    expect([goes.isAcross, returns.isAcross]).toEqual([true, false]);
    expect(rooms.map(({ said }) => said.refused)).toEqual([0, 0]);
  });

  test(`${home.courseId}: reset again and again across and in the pipe, and gone silent between, a kart is taken by the room wherever it is next sent`, () => {
    const path = getPath(far);
    const page = openPage(home, { at: ZERO });
    page.putIn(35);
    page.cross();
    page.putAt(path.at(-30)!);
    const room = openRoom(home, { x: page.sent[0], y: page.sent[1], z: page.sent[2] });
    const other = openPage(home, { at: path[0]! });
    const move = createPlainMove();
    let t = 0;
    let last: { p: readonly number[]; t: number } | null = null;
    let waited = 0;
    /** So many states' time where it is, sent as the canvas sends them. */
    const stand = (states: number) => {
      for (let k = 0; k < states; k++) {
        t += FRAME_US;
        if (!move.allows(t, page.sent)) {
          waited += 1;
          continue;
        }
        expect(room.send(t, page.sent), `at ${t}`).toBe(true);
        last = { p: page.sent, t };
        // Where another page, at home, has it on the line.
        const { velocity } = page.kart;
        const got = other.line.fromWire({ ...page.kart, position: { x: page.sent[0], y: page.sent[1], z: page.sent[2] }, velocity });
        expect(apart(got.position, page.line.onLine(page.kart).position)).toBeLessThan(0.004);
      }
    };
    const reset = (to: () => void) => {
      to();
      move.begin(last);
    };
    stand(5);
    for (let round = 0; round < 4; round++) {
      // Twice over before the first was sent, and farther.
      reset(() => page.putAt(path.at(-60)!));
      stand(4);
      reset(() => page.putAt(path.at(-90 - round)!));
      stand(120);
      expect(move.waiting).toBe(false);
      // Its connection gone for three seconds as it drives on, then back.
      page.putAt(path.at(-50)!);
      t += 3e6;
      stand(3);
      page.putAt(path.at(-20)!);
      t += 2e6;
      stand(3);
      // In the pipe it is set down where it was, once and again.
      page.putAt(fromPipe(page.frame, 0, RIDE, 0));
      t += 1.5e6;
      stand(1);
      for (let z = 0.2; z < 27; z += 0.28) {
        page.putIn(z);
        stand(1);
      }
      for (const z of [26.98, 26.98]) {
        reset(() => page.putIn(z));
        stand(30);
      }
      expect(move.waiting).toBe(false);
      for (let z = 26.9; z > 0.3; z -= 0.28) {
        page.putIn(z);
        stand(1);
      }
      page.putAt(path.at(-30)!);
      t += 2e6;
      stand(3);
    }
    expect(waited).toBeGreaterThan(40);
    expect(room.said.refused).toBe(0);
  });

  test(`${home.courseId}: two karts driven through the pipe, one passing through the other, are taken by the room, which finds no knock between them`, () => {
    // The second behind by this, and ahead by as much when they are out; late by turns, and one's clock a little ahead.
    const gap = 1.2;
    const speed = 9;
    const drive = (flagged: boolean) => {
      const token: RoomToken = { expiresAt: 0, version: 1, protocol: ROOM_PROTOCOL, room: "abcde", join: "new", courseId: home.courseId, courseRevision: 1, course: createRoomCourse(home), physicsVersion: "spec", karts: [], player: { key: "k", signedIn: false, username: null } };
      let state: RoomState = createRoomState(token);
      // Straight in by the one mouth, and out by the other.
      const [near, beyond] = [home, far].map((course) => Array.from({ length: 30 }, (_, k) => fromPipe(roadOf(course).pipe.inside, 0, RIDE, -k))) as [Vector3[], Vector3[]];
      near.reverse();
      const entrants = ["p1", "p2"].map((id, slot) => ({ contact: TEST_KART_CONTACT, finishMicroseconds: null, finishedAt: null, gates: 1, id, kartId: "kart", kartRevision: 1, last: { position: near[0]!, timeMicroseconds: 0 }, lastGate: null, left: false, loaded: true, name: id, signedIn: false, slot }));
      state.race = { doors: [], entrants, firstFinishAt: null, id: "race", loadDeadline: 0, racingAt: 0 };
      const contacts = new RoomContacts();
      const knocks: RoomContact[] = [];
      let refused = 0;
      let sent = 0;
      const pages = entrants.map(() => openPage(home, { at: near[0]! }));
      // Each its own handover, and its own way along: on the road in, in the pipe, and on the other's road.
      const handover = [33, 41];
      const place = (page: Page, crossesAt: number, along: number) => {
        const lead = near.length - 1;
        const on = (path: Vector3[], at: number) => add(path[Math.floor(at)]!, add(path[Math.min(path.length - 1, Math.floor(at) + 1)]!, path[Math.floor(at)]!, -1), at % 1);
        const headed = (from: Vector3, to: Vector3) => scaled(add(to, from, -1), speed / Math.max(apart(from, to), 1e-6));
        if (along < lead) page.putAt(on(near, along), headed(near[Math.floor(along)]!, near[Math.floor(along) + 1]!));
        else if (along < lead + PIPE_LINE) {
          const depth = along - lead;
          if (page.isAcross) page.putIn(PIPE_LINE - depth, -speed);
          else {
            page.putIn(depth, speed);
            if (depth > crossesAt) page.cross();
          }
        } else page.putAt(on(beyond, Math.min(beyond.length - 1.01, along - lead - PIPE_LINE)), headed(beyond[1]!, beyond[2]!));
      };
      const arrivals: Array<{ at: number; k: number; t: number }> = [];
      // In the order they were sent, as one connection brings them.
      let late = 0;
      for (let n = 1; n < 390; n++) {
        const t = n * FRAME_US;
        late = Math.max(late, t + 20_000 + 30_000 * (n % 3));
        arrivals.push({ at: late, k: 0, t }, { at: t - 40_000, k: 1, t: t + 7_000 });
      }
      arrivals.sort((a, b) => a.at - b.at);
      for (const { at, k, t } of arrivals) {
        const page = pages[k]!;
        // Outside they are far enough apart to be let be.
        const lead = (speed * t) / 1e6;
        const passed = Math.min(1, Math.max(0, (lead - near.length - 5) / (PIPE_LINE - 10)));
        place(page, handover[k]!, Math.max(0.01, lead - gap * k * (1 - 2 * passed)));
        const { rotation, spin, velocity } = page.line.toWire(page.kart);
        const message: RoomKartState = { p: page.sent, q: [rotation.x, rotation.y, rotation.z, rotation.w], r: false, s: 0, t, v: [velocity.x, velocity.y, velocity.z], w: [spin.x, spin.y, spin.z], ...(flagged && page.z !== null ? { o: true } : {}) };
        const { accepted, state: next } = applyRoomEvent(state, { now: at / 1000, playerId: `p${k + 1}`, state: message, type: "state" });
        sent += 1;
        if (!accepted) {
          refused += 1;
          continue;
        }
        state = next;
        const others = contactEntrants(state).filter(({ id }) => id !== `p${k + 1}`);
        const kart = (id: string) => ({ id, shape: roomContactShape(TEST_KART_CONTACT) });
        knocks.push(...contacts.live(kart(`p${k + 1}`), message, Math.max(0, at), others.map(({ id }) => kart(id))));
      }
      return { ends: pages.map((page) => page.isAcross && page.z === null), knocks: knocks.length, refused, sent };
    };
    expect(drive(true)).toEqual({ ends: [true, true], knocks: 0, refused: 0, sent: 778 });
    // Were they in touch in there, the room would find one: so they are not.
    expect(drive(false).knocks).toBeGreaterThan(0);
  });
}

test("a rival's states that came before this page had worked its road out are put on the line once it has", () => {
  const home = COURSES[0]!;
  const sender = openPage(home, { at: ZERO });
  sender.putIn(20, 5);
  sender.cross();
  sender.putAt(getPath(across(home)).at(-30)!);
  const tracks = new OpponentTracks();
  const line = createRoadLine();
  tracks.followRoad(line);
  const { velocity } = sender.line.toWire(sender.kart);
  const send = (from: string, p: [number, number, number], t: number) => tracks.add({ from, p, q: [0, 0, 0, 1], r: false, s: 0, t, type: "state", v: [velocity.x, velocity.y, velocity.z], w: [0, 0, 0] }, t);
  const { x, y, z } = getPath(home)[3]!;
  send("p2", sender.sent, 1_000_000);
  send("p3", [x, y, z], 1_000_000);
  const at = (id: string) => tracks.estimate(id)!.present(1_000_000)!.position;
  // As it came: taken for a place past home's own bank.
  expect(line.showHere({ position: at("p2"), rotation: { ...UPRIGHT } })).toBe("open");
  line.lay(roadOf(home).pipe.inside);
  tracks.followRoad(line);
  expect(line.showHere({ position: at("p2"), rotation: { ...UPRIGHT } })).toBeNull();
  expect(apart(at("p2"), sender.line.onLine(sender.kart).position)).toBeLessThan(0.002);
  expect(at("p3")).toEqual({ x, y, z });
  // Once only, and what comes after is on it as it comes.
  tracks.followRoad(line);
  send("p2", sender.sent, 1_033_000);
  expect(apart(at("p2"), sender.line.onLine(sender.kart).position)).toBeLessThan(0.05);
});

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
  expect(again.showHere(drawn)).toBe("pipe");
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
  tracks.followRoad(reader.line);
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

import { expect, test } from "@playwright/test";

import { crossesBackRoadLine, passedBackRoadMarker } from "../src/game/course/course-back-road";
import { FALLS_VIEW_PARK_DOCUMENT } from "../src/game/course/course-document";
import { getRiverRoad, isOutsideParkWalls, RIVER_ROAD } from "../src/game/course/course-river-road";
import {
  chooseLampLights,
  type LampLightHold,
  RIVER_ROAD_EYES,
  RIVER_ROAD_LAMP,
  riverRoadEyeGain,
  riverRoadLampLight,
  riverRoadLanternGlow,
} from "../src/game/course/course-river-road-lamps";
import { vergeLawnShare } from "../src/game/course/course-river-road-materials";
import { createRiverReturn, RIVER_RETURN, seeRiverReturn } from "../src/game/course/course-river-road-return";
import { COURSE_CLEARING_FENCE } from "../src/game/course/course-clearing";
import { OPPONENT_MOTION } from "../src/game/room/opponent-motion";
import { getHabitatLight } from "../src/game/enclosure/habitat-light";
import type { Vector3 } from "../src/game/enclosure/island-three";
import { decodeGhostTrace, encodeGhostTrace, GhostRecorder } from "../src/game/ghost/ghost-trace";
import { createRaceSessionConfig } from "../src/game/race/race-course";
import type { DirectedRaceGate } from "../src/game/race/race-gate";
import { RaceSession } from "../src/game/race/race-session";
import { verifyRaceRecording } from "../src/game/race/race-verification";
import { createRoomCourse } from "../src/game/room/room-course";
import { ROOM_PROTOCOL, ROOM_START_DELAY_MS } from "../src/game/room/room-protocol";
import { applyRoomEvent, createRoomState, type RoomEvent, type RoomKartState, type RoomState } from "../src/game/room/room-rules";
import type { RoomToken } from "../src/game/room/room-signing";
import { TEST_KART_CONTACT } from "./support/room-course";

const PARK = FALLS_VIEW_PARK_DOCUMENT;

function withSwitch<T>(make: () => T) {
  const before = process.env.NEXT_PUBLIC_RIVER_ROAD;
  process.env.NEXT_PUBLIC_RIVER_ROAD = "1";
  try {
    return make();
  } finally {
    if (before === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
    else process.env.NEXT_PUBLIC_RIVER_ROAD = before;
  }
}

const road = withSwitch(() => getRiverRoad(PARK))!;
const S = road.stations;
const rule = road.freeDrive;

test("ends a solo race 45 m past the gateway, outward only; a room's race has no line", () => {
  const solo = { room: false };
  expect(rule.line).toBeCloseTo(214.2, 1);
  expect(crossesBackRoadLine({ s: rule.line - 0.1, t: 0 }, { s: rule.line + 0.1, t: 0 }, solo, rule)).toBe(true);
  expect(crossesBackRoadLine({ s: rule.line - 0.1, t: -13 }, { s: rule.line + 0.1, t: -13 }, solo, rule)).toBe(true);
  expect(crossesBackRoadLine({ s: rule.line - 0.1, t: 14 }, { s: rule.line + 0.1, t: 14 }, solo, rule)).toBe(false);
  expect(crossesBackRoadLine({ s: rule.line + 0.1, t: 0 }, { s: rule.line - 0.1, t: 0 }, solo, rule)).toBe(false);
  expect(crossesBackRoadLine({ s: rule.line - 0.1, t: 0 }, { s: rule.line + 0.1, t: 0 }, { room: true }, rule)).toBe(false);
});

test("sets a free drive's kart at the last of the road's ten markers it passed, and back in through the gateway", () => {
  // The layout's, to its drawing's half meter.
  const layout = [214.2, 309.2, 404.2, 512.7, 622.5, 735.5, 850.5, 962.2, 1071.4, 1184.9];
  expect(rule.markers).toHaveLength(layout.length);
  rule.markers.forEach(({ s }, k) => expect(Math.abs(s - layout[k]!), `marker ${k}`).toBeLessThan(0.5));
  for (const { s, t } of rule.markers) {
    expect(t).toBe(0);
    expect(road.onGround(s, t), `marker at ${s}`).toBe(true);
  }
  const [, second, third] = rule.markers;
  expect(passedBackRoadMarker(rule.markers, { s: second!.s - 0.1, t: 0.5 }, { s: second!.s + 0.1, t: 0.5 }, rule)).toMatchObject({ s: second!.s, way: 1 });
  expect(passedBackRoadMarker(rule.markers, { s: third!.s + 0.1, t: -1 }, { s: third!.s - 0.1, t: -1 }, rule)).toMatchObject({ s: third!.s, way: -1 });
  // Back in through the gateway: on the service track 6 m inside it, facing the park.
  expect(passedBackRoadMarker(rule.markers, { s: S.gateway + 0.1, t: 0.3 }, { s: S.gateway - 0.1, t: 0.3 }, rule)).toEqual({ s: S.gateway - 6, t: 0, way: -1 });
  expect(passedBackRoadMarker(rule.markers, { s: S.gateway - 0.1, t: 0.3 }, { s: S.gateway + 0.1, t: 0.3 }, rule)).toBeNull();
  // Past the gateway's posts, a kart passes no gate.
  expect(passedBackRoadMarker(rule.markers, { s: S.gateway + 0.1, t: 6 }, { s: S.gateway - 0.1, t: 6 }, rule)).toBeNull();
  // The inside place is still out past the park's walls, on the road's ground.
  expect(road.onGround(S.gateway - 6, 0)).toBe(true);
  expect(isOutsideParkWalls(PARK.enclosure, road.point(S.gateway - 6, 0))).toBe(true);
});

/** A place in the river beside road distance `s`, its kart's middle `depth` under the water's top, and where it is set back. */
function inRiver(s: number, side: 1 | -1, depth = 0.4) {
  for (let t = 0; t < 60; t += 0.25) {
    if (road.onGround(s, side * t)) continue;
    const at = road.point(s, side * t, -depth);
    if (road.isUnderWater(at)) {
      // Half a meter on, well into the water.
      return road.point(s, side * (t + 0.5), -depth);
    }
  }
  throw new Error(`No river beside s ${s}.`);
}

test("sets a kart out of the river on the path beside where it went in, outside the park's walls", () => {
  for (const s of [430, 480, 560, 700, 880, 940, 1000, 1100]) {
    const entry = inRiver(s, s < S.bridge ? -1 : 1);
    const back = road.returnPlace(entry);
    expect(Math.abs(back.s - s), `from s ${s}`).toBeLessThan(6);
    expect(back.t).toBe(0);
  }
  // Wherever a kart can drive off the ground into the water, both depths,
  // to the road's end: set back near enough that, after a second under
  // water, its move keeps to the checks' pace at once (RIVER_RETURN).
  const most = RIVER_RETURN.pace * RIVER_RETURN.under - RIVER_RETURN.slack;
  expect(most).toBeCloseTo(23.5, 6);
  let sampled = 0;
  for (let s = 420; s <= S.end + 2; s += 1) {
    const side = s < S.bridge ? -1 : 1;
    // Off the ground's edge here: into the water, or off the band (a fall).
    let edge = 0;
    while (road.onGround(s, side * edge)) edge += 0.25;
    for (const depth of [0.4, 1.1]) {
      // Down the river's edge, 1 in 3 from the bank's top.
      const water = Array.from({ length: 11 }, (_, k) => edge + k * 0.25).find((t) => road.isUnderWater(road.point(s, side * t, -depth)));
      if (water === undefined) continue;
      const entry = road.point(s, side * (water + 0.5), -depth);
      const back = road.returnPlace(entry);
      const there = road.point(back.s, back.t, road.height(back.s, back.t));
      // On its ground, or on the bridge's deck.
      expect(road.onGround(back.s, back.t) || (back.s > S.bridge && back.s < S.turn && back.t === 0), `from s ${s}`).toBe(true);
      expect(isOutsideParkWalls(PARK.enclosure, there)).toBe(true);
      expect(Math.hypot(there.x - entry.x, there.y - entry.y, there.z - entry.z), `from s ${s}, ${depth} m down`).toBeLessThan(most);
      sampled += 1;
    }
  }
  expect(sampled).toBeGreaterThan(1400);
});

test("holds a kart under water, lets it drive out within a second, and moves it no faster than the checks allow", () => {
  const place = { x: 0, y: 0, z: 0 };
  const under = { below: true, fallen: false, sunk: false, under: true };
  const out = { below: false, fallen: false, sunk: false, under: false };
  const ret = createRiverReturn();
  let us = 0;
  const step = (seen: typeof under) => ret.step((us += 1e6 / 120), 1 / 120, place, seen, 1);
  for (let k = 0; k < 108; k++) expect(step(under)).toBe(false);
  expect(ret.holding).toBe(true);
  expect(step(out)).toBe(false);
  expect(ret.holding).toBe(false);
  for (let k = 0; k < 119; k++) expect(step(under)).toBe(false);
  expect(step(under)).toBe(true);
  // Due, but a move waits until it keeps to the pace.
  const far = { x: RIVER_RETURN.pace, y: 0, z: 0 };
  expect(ret.allows(us, far)).toBe(false);
  expect(ret.allows(us + 1e6 * (1 + RIVER_RETURN.slack / RIVER_RETURN.pace), far)).toBe(true);
  ret.clear();
  // Even a short move waits out the room's long gap, so other pages snap it, not slide it.
  expect(RIVER_RETURN.quiet * 1e6).toBeGreaterThan(OPPONENT_MOTION.longGapUs);
  const held = us;
  expect(step({ ...under, sunk: true })).toBe(true);
  expect(ret.allows(held + 1e6 / 120 + 1e6 * (RIVER_RETURN.quiet - 0.01), place)).toBe(false);
  expect(ret.allows(held + 1e6 / 120 + 1e6 * RIVER_RETURN.quiet, place)).toBe(true);
  ret.clear();
  // Sunk past the bed or fallen off the edge: due at once.
  expect(step({ ...under, sunk: true })).toBe(true);
  ret.clear();
  // Below the edge but out of the water (on the bank's slope): due in two seconds.
  const bank = { ...out, below: true };
  for (let k = 0; k < 239; k++) expect(step(bank)).toBe(false);
  expect(step(bank)).toBe(true);
  // The page builds the ground where it goes once a hold, the first step it is due, though the move then waits.
  expect([ret.firstDue(), ret.firstDue(), step(bank), ret.firstDue()]).toEqual([true, false, true, false]);
  ret.clear();
  expect(ret.firstDue()).toBe(false);
  expect(step({ ...under, sunk: true })).toBe(true);
  expect(ret.firstDue()).toBe(true);
});

test("keeps a hold begun out past the fence while the kart drifts in under the floor, and begins none inside it", () => {
  // Off the band's edge beside the service track, inside the fence's ring, well under the floor.
  const s = S.gateway - 20;
  const fallen = road.point(s, -(RIVER_ROAD.band + 2), -4);
  expect(Math.hypot(fallen.x, fallen.z)).toBeLessThan(COURSE_CLEARING_FENCE.radius);
  expect(seeRiverReturn(road, fallen, false)).toEqual({ below: false, fallen: false, sunk: false, under: false });
  expect(seeRiverReturn(road, fallen, true)).toMatchObject({ below: true, fallen: true, sunk: true });
  // So a kart that fell just outside the fence and drifts in is still set back.
  const ret = createRiverReturn();
  const outside = road.point(S.gateway + 20, -(RIVER_ROAD.band + 1), -0.5);
  expect(Math.hypot(outside.x, outside.z)).toBeGreaterThan(COURSE_CLEARING_FENCE.radius);
  expect(ret.step(0, STEP, outside, seeRiverReturn(road, outside, ret.holding), 1)).toBe(false);
  expect(ret.holding).toBe(true);
  expect(ret.step(1e6 * STEP, STEP, fallen, seeRiverReturn(road, fallen, ret.holding), 1)).toBe(true);
});

/**
 * A journey: from the start, out to the river at `s` (or, with `fall`, off
 * the band's right edge there), held, set back, then round every gate to
 * the finish.
 */
function journey(s: number, from?: Vector3, fall = false) {
  const config = createRaceSessionConfig(PARK);
  const entry = fall ? road.point(s, -(RIVER_ROAD.band + 1), 0) : inRiver(s, 1);
  const start = from ?? { ...config.startRecovery.position, y: config.startRecovery.position.y + 0.1 };
  const through = (gate: DirectedRaceGate) =>
    [-2, 2].map((offset) => ({
      x: gate.center.x + gate.forward.x * offset,
      y: gate.center.y - gate.halfExtents.y + 0.1,
      z: gate.center.z + gate.forward.z * offset,
    }));
  const lap = [...config.checkpoints.map(({ gate }) => gate), config.startGate].flatMap(through);
  // Out along the road: in at its gateway, along its path's middle, then off its edge into the river.
  const out: Vector3[] = [];
  // Its ground, the bridge's deck, or the boardwalk's.
  const floor = (at: number) => (at > S.bridge && at < S.turn ? road.bridge.deckAt(at - S.bridge) : at > S.board && at < S.landing ? Math.max(road.height(at, 0), 0.5) : road.height(at, 0));
  for (let at = S.gateway - 6; at < s; at += 2) out.push(road.point(at, 0, floor(at) + 0.1));
  out.push(entry);
  return { config, entry, laps: [...lap, ...lap], out, start };
}

/** Steps toward `goal` at `speed` for one step's `seconds`; returns whether it got there. */
function toward(position: Vector3, goal: Vector3, speed: number, seconds: number) {
  const gap = Math.hypot(goal.x - position.x, goal.y - position.y, goal.z - position.z);
  const travel = speed * seconds;
  if (gap <= travel) {
    Object.assign(position, goal);
    return true;
  }
  for (const axis of ["x", "y", "z"] as const) position[axis] += ((goal[axis] - position[axis]) * travel) / gap;
  return false;
}

const STEP = 1 / 120;

/**
 * Drives the journey as a page does, step by step at 20 m/s: the water
 * return held over the river, the kart drifting under it, then set back.
 * `each` hears every step: its race time, the kart's place, whether it
 * is held, whether it was just set back, and the place before a step that
 * crossed a gate.
 */
function drive(s: number, each: (us: number, position: Vector3, holding: boolean, moved: boolean, crossedFrom: Vector3 | null) => void, from?: Vector3, fall = false) {
  const { config, entry, laps, out, start } = journey(s, from, fall);
  let outLeg = 0;
  let falling = false;
  let wentIn: Vector3 | null = null;
  const session = new RaceSession(config);
  session.markReady();
  session.startCountdown();
  const ret = createRiverReturn();
  const position = { ...start };
  let previous = { ...position };
  let leg = -1;
  let moved = false;
  let back: Vector3 | null = null;
  for (let k = 0; k < 120 * 900; k++) {
    session.advanceTime(STEP);
    moved = false;
    if (session.lifecycleState === "racing") {
      if (leg < 0) {
        // Out to the river, then sinking slowly in it; or off the band's edge, and falling.
        falling ||= fall && outLeg === out.length - 1 && Math.hypot(position.x - entry.x, position.y - entry.y, position.z - entry.z) < 1e-6;
        if (falling) {
          const { s: along, t } = road.toRoad(position);
          const up = road.upAt(along, t);
          for (const axis of ["x", "y", "z"] as const) position[axis] -= up[axis] * 6 * STEP;
        }
        else if (!ret.holding) {
          if (toward(position, out[outLeg]!, 20, STEP)) outLeg = Math.min(outLeg + 1, out.length - 1);
        } else position.y -= 0.2 * STEP;
        const due = ret.step(session.raceMicroseconds, STEP, position, seeRiverReturn(road, position, ret.holding), 1);
        wentIn ??= ret.entry?.at ?? null;
        if (due) {
          const place = road.returnPlace(ret.entry!.at);
          const target = road.point(place.s, place.t, road.height(place.s, place.t) + 0.1);
          if (ret.allows(session.raceMicroseconds, target)) {
            ret.clear();
            Object.assign(position, target);
            previous = { ...position };
            back = { ...target };
            moved = true;
            falling = false;
            leg = 0;
          }
        }
      } else if (toward(position, laps[leg % laps.length]!, 20, STEP)) leg += 1;
    }
    let finished = false;
    let crossed = false;
    if (session.acceptsDriving) {
      const result = session.processMovement(previous, position);
      crossed = result.kind === "checkpoint" || result.kind === "lap" || result.kind === "finished";
      finished = result.kind === "finished";
    }
    if (session.lifecycleState === "racing" || crossed || finished) each(session.raceMicroseconds, position, ret.holding, moved, crossed ? previous : null);
    previous = { ...position };
    if (finished) return { back: back!, config, entry, session, wentIn: wentIn! };
  }
  throw new Error("The journey never finished.");
}

test("the run check's own steps take a kart held in the river and set back as driving, as a room's race meets them (a solo race ends at its line first)", () => {
  // Past the solo line, where only a room's race goes (a solo race's free
  // drive records nothing): the room checks each step as the run check does
  // (checkRaceStep), so the whole run check passing proves its steps do.
  for (const s of [480, 940]) {
    expect(s).toBeGreaterThan(rule.line);
    const recorder = new GhostRecorder();
    let held = 0;
    const result = drive(s, (us, position, holding, _moved, crossedFrom) => {
      if (holding) {
        held += 1;
        return;
      }
      recorder.recordStep(us, position, { w: 1, x: 0, y: 0, z: 0 }, 0, crossedFrom !== null);
    });
    expect(held).toBeGreaterThanOrEqual(119);
    // It went in where it was meant to, off the road's edge, and came out beside it.
    expect(Math.hypot(result.wentIn.x - result.entry.x, result.wentIn.z - result.entry.z)).toBeLessThan(4);
    expect(Math.hypot(result.back.x - result.wentIn.x, result.back.z - result.wentIn.z)).toBeLessThan(15);
    const samples = decodeGhostTrace(encodeGhostTrace(recorder.finish()!));
    expect(verifyRaceRecording(result.config, samples)).toMatchObject({ verified: true });
  }
});

test("a solo run that falls off the road's edge short of its free drive is set back and still passes the run check", () => {
  // A solo race's free drive begins at its line, 214 m along: the river lies
  // beyond it, so a race can only fall off the band's edge before then.
  for (const s of [190, 210]) {
    expect(s).toBeLessThan(rule.line);
    const recorder = new GhostRecorder();
    let held = 0;
    let fell = false;
    const result = drive(
      s,
      (us, position, holding, _moved, crossedFrom) => {
        if (holding) {
          held += 1;
          fell ||= seeRiverReturn(road, position, true).fallen;
          return;
        }
        recorder.recordStep(us, position, { w: 1, x: 0, y: 0, z: 0 }, 0, crossedFrom !== null);
      },
      undefined,
      true,
    );
    // Held from below the edge until it had fallen, and until the move kept to the pace.
    expect(fell).toBe(true);
    expect(held).toBeGreaterThanOrEqual(Math.floor(RIVER_RETURN.quiet * 120));
    expect(Math.hypot(result.wentIn.x - result.entry.x, result.wentIn.z - result.entry.z)).toBeLessThan(4);
    expect(road.toRoad(result.back).s).toBeCloseTo(s, 0);
    const samples = decodeGhostTrace(encodeGhostTrace(recorder.finish()!));
    expect(verifyRaceRecording(result.config, samples)).toMatchObject({ verified: true });
  }
});

test("in a room, the move out of the river is taken as driving, a reset there is refused, and the race goes on to its finish", () => {
  const course = createRoomCourse(PARK);
  const token = (key: string): RoomToken => ({
    version: 1,
    protocol: ROOM_PROTOCOL,
    room: "abcde",
    join: "link",
    expiresAt: 1,
    courseId: "falls-view-park",
    courseRevision: 11,
    course,
    physicsVersion: "support-heave-v1",
    karts: [{ id: "kestrel", revision: 3, contact: TEST_KART_CONTACT }],
    player: { key: key.padEnd(43, "x"), username: null, signedIn: false },
  });
  const run = (state: RoomState, event: RoomEvent) => applyRoomEvent(state, event);
  const raceId = "00000000-0000-4000-8000-000000000001";
  // Two racers (a room's least): p1 drives into the river, p2 waits on the grid.
  let state = createRoomState(token("a"));
  for (const id of ["1", "2"]) {
    state = run(state, { type: "join", now: 1_000, token: token(`k${id}`) }).state;
    state = run(state, { type: "choose_kart", now: 1_000, playerId: `p${id}`, kartId: "kestrel" }).state;
  }
  state = run(state, { type: "start", now: 2_000, playerId: "p1", raceId }).state;
  for (const id of ["1", "2"]) state = run(state, { type: "loaded", now: 3_000, playerId: `p${id}`, raceId }).state;
  expect(state.race?.racingAt).not.toBeNull();
  const racingAt = 3_000 + ROOM_START_DELAY_MS;
  const kartState = (us: number, p: Vector3, extra: Partial<RoomKartState> = {}): RoomKartState => ({
    t: Math.round(us),
    p: [p.x, p.y, p.z],
    q: [0, 0, 0, 1],
    v: [0, 0, 0],
    w: [0, 0, 0],
    s: 0,
    r: false,
    ...extra,
  });
  const send = (us: number, p: Vector3, extra: Partial<RoomKartState> = {}): { accepted?: boolean; state: RoomState } =>
    run(state, { type: "state", now: racingAt + us / 1000 + 50, playerId: "p1", state: kartState(us, p, extra) });

  // The room's first state must be near the kart's grid slot: it starts there.
  const grid = course.grid[0]!;
  let lastSent = -Infinity;
  let refused = 0;
  let movedResult: { accepted?: boolean } | null = null;
  const seen: { resetThere: { accepted?: boolean } | null } = { resetThere: null };
  let held = 0;
  const result = drive(
    940,
    (us, position, holding, moved, crossedFrom) => {
      if (holding) {
        held += 1;
        return;
      }
      if (moved) {
        // The same step flagged a reset is refused: the move is no reset.
        seen.resetThere = send(us, position, { r: true });
        movedResult = send(us, position);
      }
      const due = moved || crossedFrom !== null || us - lastSent >= 1e6 / 30 - 1;
      if (!due) return;
      const outcome = moved ? movedResult! : send(us, position, crossedFrom ? { g: [crossedFrom.x, crossedFrom.y, crossedFrom.z] } : {});
      if (outcome.accepted) state = (outcome as { state: RoomState }).state;
      else refused += 1;
      lastSent = us;
    },
    { x: grid.x, y: grid.y + 0.1, z: grid.z },
  );
  expect(held).toBeGreaterThanOrEqual(119);
  expect(movedResult).toMatchObject({ accepted: true });
  expect(seen.resetThere).not.toBeNull();
  expect(seen.resetThere!.accepted).toBeUndefined();
  expect(refused).toBe(0);
  const entrant = state.race!.entrants[0]!;
  expect(entrant.finishMicroseconds).not.toBeNull();
  expect(entrant.finishMicroseconds!).toBeCloseTo(result.session.raceMicroseconds, -5);
});

test("puts the lamps out by day, and lights them at dusk", () => {
  const dusk = getHabitatLight(PARK.enclosure);
  const day = getHabitatLight({ ...PARK.enclosure, mirrorAngle: 70 });
  expect(dusk.lampsOn).toBe(1);
  expect(day.lampsOn).toBe(0);
  const lux = 1;
  expect(riverRoadLampLight(lux * day.lampsOn)).toEqual([0, 0, 0]);
  expect(riverRoadLanternGlow(day.lampsOn, 77)).toBe(0);
  expect(Math.min(...riverRoadLampLight(lux * dusk.lampsOn))).toBeGreaterThan(0);
  expect(riverRoadLanternGlow(dusk.lampsOn, 77)).toBeGreaterThan(0);
  // On screen at the eyes' full gain a lantern glows, short of white.
  expect(riverRoadLanternGlow(dusk.lampsOn, 77) * 77 * RIVER_ROAD_EYES.gain).toBeLessThan(1.5);
  // The eyes' adjustment is nothing by day, and eases from the corner to its gain at dusk.
  for (const s of [0, RIVER_ROAD_EYES.from, 200, RIVER_ROAD_EYES.to, 900]) expect(riverRoadEyeGain(s, day.lampsOn)).toBe(1);
  expect(riverRoadEyeGain(RIVER_ROAD_EYES.from, 1)).toBe(1);
  expect(riverRoadEyeGain(RIVER_ROAD_EYES.to, 1)).toBeCloseTo(RIVER_ROAD_EYES.gain, 9);
  expect(riverRoadEyeGain(900, 1)).toBeCloseTo(RIVER_ROAD_EYES.gain, 9);
  // The verge's green: at dusk as it always was, by day nearly the meadow's own.
  expect(vergeLawnShare(dusk.lampsOn)).toBe(0.65);
  expect(vergeLawnShare(day.lampsOn)).toBeLessThan(0.2);
  // Lamps stand all along the road, ordered, the bridge's one low on its rail.
  expect(road.lamps.length).toBeGreaterThanOrEqual(39);
  const ordered = road.lamps.map(({ s }) => s);
  expect(ordered).toEqual([...ordered].sort((a, b) => a - b));
  expect(road.lamps.filter(({ low }) => low)).toHaveLength(1);
  expect(Math.abs(road.lamps[0]!.s - 95.8)).toBeLessThan(0.5);
  // Each post but the bridge's stands solid, 2.2 m beside the path's middle (the corner's on the lawn aside).
  const posts = Array.from({ length: road.sliceCount }, (_, k) => road.slice(k).boxes).flat().filter(({ name }) => name.startsWith("river-road-lamp-"));
  const owned = road.boxes.filter(({ name }) => name.startsWith("river-road-lamp-"));
  expect(owned).toHaveLength(road.lamps.length - 1);
  expect(posts.length).toBeLessThanOrEqual(owned.length);
  for (const lamp of road.lamps.slice(1)) if (!lamp.low) expect(Math.abs(Math.abs(lamp.t) - RIVER_ROAD_LAMP.apart)).toBeLessThan(0.05);
});

test("moves its few real lights to the lamps nearest the kart, fading, never more of them, the rest painted", () => {
  const heads = road.lamps.map(({ foot, s, t }) => road.point(s, t, foot + 2.1));
  const held: LampLightHold[] = Array.from({ length: RIVER_ROAD_LAMP.lights }, () => ({ lamp: -1, weight: 0 }));
  let painted: Float32Array = new Float32Array(heads.length);
  // Whatever is wrong at any step along the road (expect is too slow to call for each).
  const wrong = new Set<string>();
  for (let s = 150; s < 1200; s += 0.2) {
    const kart = road.point(s, 0, 0.3);
    painted = chooseLampLights(heads, kart, held, 1 / 60, painted);
    if (held.length !== RIVER_ROAD_LAMP.lights) wrong.add("the lights' count changed");
    for (const { lamp, weight } of held) {
      if (lamp < 0) continue;
      if (!(weight > 0)) wrong.add("a held light with no weight");
      if (Math.abs(painted[lamp]! + weight - 1) > 1e-6) wrong.add("a lamp's light and paint not adding to one");
    }
    painted.forEach((share, k) => {
      if (!(share >= 0 && share <= 1)) wrong.add("a painted share out of 0 to 1");
      if (share < 1 && !held.some(({ lamp }) => lamp === k)) wrong.add("a lamp short of its paint with no light");
    });
    // The lamp nearest the kart is lit, at least in part, once the kart has gone a little way.
    if (s > 160) {
      let nearest = 0;
      heads.forEach((head, k) => {
        if (Math.hypot(head.x - kart.x, head.y - kart.y, head.z - kart.z) < Math.hypot(heads[nearest]!.x - kart.x, heads[nearest]!.y - kart.y, heads[nearest]!.z - kart.z)) nearest = k;
      });
      if (!held.some(({ lamp }) => lamp === nearest)) wrong.add(`the nearest lamp unlit at s ${s.toFixed(1)}`);
    }
  }
  expect([...wrong]).toEqual([]);
  // Stopped by a lamp, the nearest one is lit fully once a light has faded off another and in on it.
  const lamp = road.lamps[10]!;
  const kart = road.point(lamp.s, 0, 0.3);
  for (let k = 0; k < Math.ceil((2 * RIVER_ROAD_LAMP.fade) / (1 / 60)) + 1; k++) painted = chooseLampLights(heads, kart, held, 1 / 60, painted);
  expect(painted[10]).toBe(0);
});

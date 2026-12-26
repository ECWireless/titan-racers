import Module from "node:module";

import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { BACK_ROAD_HALT, type BackRoadBox, type BackRoadGeometry, type BackRoadSlab, getBackRoad } from "../src/game/course/course-back-road";
import { addCourseBackRoad, BACK_ROAD_AHEAD } from "../src/game/course/course-back-road-scene";
import { COURSE_CLEARING_FENCE, getCourseClearingFence } from "../src/game/course/course-clearing";
import { FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { getRiverRoad, isOutsideParkWalls, RIVER_ROAD } from "../src/game/course/course-river-road";
import { riverRoadLampHead } from "../src/game/course/course-river-road-lamps";
import {
  hasRiverRoad,
  isRiverRoadOpen,
  RIVER_ROAD_BOARDWALK,
  RIVER_ROAD_BRIDGE,
  RIVER_ROAD_END,
  RIVER_ROAD_GATEWAY,
  RIVER_ROAD_LANDING,
  RIVER_ROAD_OUTLET,
} from "../src/game/course/course-river-road-plan";
import { getValleyPlace } from "../src/game/enclosure/course-sites";
import { CLEARING_RADIUS } from "../src/game/enclosure/habitat-land";
import type { Vector3 } from "../src/game/enclosure/island-three";
import { PHYSICS_GROUP, PHYSICS_MASK } from "../src/game/physics/collision-groups";
import { loadAmmoForNode, startPhysics } from "./helpers/node-ammo";
import { loadPlayCanvasForNode } from "./helpers/node-playcanvas";

const PARK = FALLS_VIEW_PARK_DOCUMENT;
const VILLAGE = LONGERON_CROSSING_DOCUMENT;

/** What `make` gives with the build's switch set to `value` (unset if undefined). */
function withSwitch<T>(value: string | undefined, make: () => T) {
  const before = process.env.NEXT_PUBLIC_RIVER_ROAD;
  if (value === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
  else process.env.NEXT_PUBLIC_RIVER_ROAD = value;
  try {
    return make();
  } finally {
    if (before === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
    else process.env.NEXT_PUBLIC_RIVER_ROAD = before;
  }
}

const road = withSwitch("1", () => getRiverRoad(PARK))!;
const S = road.stations;
const built = Array.from({ length: road.sliceCount }, (_, index) => road.slice(index));
const slabs: BackRoadSlab[] = built.flatMap((slice) => slice.slabs);
/** What stands on the road, its trees' trunks aside. */
const things: BackRoadBox[] = built.flatMap((slice) => slice.boxes).filter((box) => !box.tree);

const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub = (a: Vector3, b: Vector3) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** Pieces by the 4 m squares of course x and z each may reach. */
function bySquare(pieces: readonly BackRoadSlab[]) {
  const squares = new Map<string, BackRoadSlab[]>();
  for (const slab of pieces) {
    const reach = Math.hypot(slab.halfExtents.x, slab.halfExtents.z);
    for (let x = Math.floor((slab.center.x - reach) / 4); x <= (slab.center.x + reach) / 4; x++) {
      for (let z = Math.floor((slab.center.z - reach) / 4); z <= (slab.center.z + reach) / 4; z++) {
        const key = `${x},${z}`;
        const there = squares.get(key);
        if (there) there.push(slab);
        else squares.set(key, [slab]);
      }
    }
  }
  return squares;
}
const ground = bySquare(slabs);
/** The ground and every deck and edge a wheel rides. */
const ridden = bySquare([...slabs, ...things.filter(({ kind }) => kind === "drivable")]);

/** The topmost piece at a road place: its top's height over the floor, and its surface. Null where there is none. */
function topAt(s: number, t: number, squares = ground) {
  const p = road.point(s, t);
  const up = road.upAt(s, t);
  let best: { h: number; surface: string } | null = null;
  for (const slab of squares.get(`${Math.floor(p.x / 4)},${Math.floor(p.z / 4)}`) ?? []) {
    const { center, forward, halfExtents, right, up: normal } = slab;
    const top = { x: center.x + normal.x * halfExtents.y, y: center.y + normal.y * halfExtents.y, z: center.z + normal.z * halfExtents.y };
    const h = dot(sub(top, p), normal) / dot(up, normal);
    const off = sub({ x: p.x + up.x * h, y: p.y + up.y * h, z: p.z + up.z * h }, center);
    if (Math.abs(dot(off, right)) > halfExtents.x + 0.005 || Math.abs(dot(off, forward)) > halfExtents.z + 0.005) continue;
    if (!best || h > best.h) best = { h, surface: slab.surface };
  }
  return best;
}

const cross = (a: Vector3, b: Vector3) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** The drawn ground's triangles (its grass and the end's stone), by the 2 m squares of course x and z each may reach. */
const drawnTriangles = (() => {
  const squares = new Map<string, Array<[Vector3, Vector3, Vector3]>>();
  const add = (geometry: BackRoadGeometry) => {
    const at = (i: number) => ({ x: geometry.positions[i * 3]!, y: geometry.positions[i * 3 + 1]!, z: geometry.positions[i * 3 + 2]! });
    for (let k = 0; k < geometry.indices.length; k += 3) {
      const triangle: [Vector3, Vector3, Vector3] = [at(geometry.indices[k]!), at(geometry.indices[k + 1]!), at(geometry.indices[k + 2]!)];
      const [xs, zs] = [triangle.map((p) => p.x), triangle.map((p) => p.z)];
      for (let x = Math.floor(Math.min(...xs) / 2); x <= Math.max(...xs) / 2; x++) {
        for (let z = Math.floor(Math.min(...zs) / 2); z <= Math.max(...zs) / 2; z++) {
          const key = `${x},${z}`;
          const there = squares.get(key);
          if (there) there.push(triangle);
          else squares.set(key, [triangle]);
        }
      }
    }
  };
  for (const { drawn } of built) for (const geometry of [drawn.grass, drawn.built]) add(geometry);
  return squares;
})();

/** The drawn ground's top at a road place, over the floor: the highest of its triangles there. Null where none is drawn. */
function drawnAt(s: number, t: number) {
  const p = road.point(s, t);
  const up = road.upAt(s, t);
  let best: number | null = null;
  for (const [a, b, c] of drawnTriangles.get(`${Math.floor(p.x / 2)},${Math.floor(p.z / 2)}`) ?? []) {
    const [e1, e2] = [sub(b, a), sub(c, a)];
    const h = cross(up, e2);
    const det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const w = sub(p, a);
    const u = dot(w, h) / det;
    const q = cross(w, e1);
    const v = dot(up, q) / det;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    const along = dot(e2, q) / det;
    if (best === null || along > best) best = along;
  }
  return best;
}

/** Whether a box drawn on the road (a deck, the stone about the pipe) covers a road place, the ground under it unseen. */
const shownBoxes = built.flatMap((slice) => slice.boxes).filter((box) => !box.hidden);
function underBox(s: number, t: number) {
  const p = road.point(s, t);
  const up = road.upAt(s, t);
  return shownBoxes.some(({ center, forward, halfExtents, right, up: normal }) => {
    const d = sub(p, center);
    if (Math.abs(d.x) > 6 || Math.abs(d.z) > 6) return false;
    const across = (axis: Vector3) => dot(d, axis) - (dot(up, axis) * dot(d, normal)) / dot(up, normal);
    return Math.abs(across(right)) < halfExtents.x + 0.05 && Math.abs(across(forward)) < halfExtents.z + 0.05;
  });
}

test("lets nothing of the road through while its switch is unset, or anything but 1", async () => {
  // The enclosure view imports its tree images, which a node spec cannot
  // load: stand them in before importing it.
  const extensions = (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions;
  for (const extension of [".jpg", ".png"]) {
    extensions[extension] = (module) => (module.exports = { __esModule: true, default: { src: "" } });
  }
  const { getEnclosureShellPS, getEnclosureShellVS } = await import("../src/game/enclosure/enclosure-view");
  for (const value of [undefined, "", "0", "true"]) {
    withSwitch(value, () => {
      expect(isRiverRoadOpen()).toBe(false);
      expect(hasRiverRoad(PARK.enclosure)).toBe(false);
      expect(getRiverRoad(PARK)).toBeNull();
      // No scene of it: no app is ever touched.
      expect(addCourseBackRoad(null as unknown as pc.AppBase, PARK, {} as never)).toBeNull();
      // The park's fence is whole: every post and panel of it, no gap, no timber.
      const fence = getCourseClearingFence(PARK.enclosure, PARK.objects)!;
      const spans = Math.round((2 * Math.PI * COURSE_CLEARING_FENCE.radius) / COURSE_CLEARING_FENCE.postSpacing / 2);
      expect(fence.colliders).toHaveLength(spans);
      expect(fence.panels.indices).toHaveLength(spans * 2 * 6);
      expect(fence.posts.indices).toHaveLength(spans * 2 * 5 * 6);
      expect([fence.gate, fence.gateLeaves, fence.gatePosts]).toEqual([null, [], []]);
    });
  }
  // The land's shader without the road has none of its text, and with it has.
  for (const other of [null, "village"] as const) {
    expect(getEnclosureShellPS("park", other)).not.toContain("riverRoadCanopy");
    expect(getEnclosureShellPS("park", other, true)).toContain("canopyKeep(c.x, c.y) * riverRoadCanopy(q, l)");
  }
  // Nor does a park at its own dusk paint the village it sees; by day it does.
  expect(getEnclosureShellPS("park", "village", true)).not.toContain("villageGround");
  expect(getEnclosureShellPS("park", "village", true, true)).toContain("albedo = villageGround(albedo, otherOffset, pixel)");
  expect(getEnclosureShellVS()).not.toContain("riverRoadCanopy");
  expect(getEnclosureShellVS(true)).toContain("canopyKeep(c.x, c.y) * riverRoadCanopy(q, l)");
  // The village has none of it either way.
  withSwitch("1", () => {
    expect(hasRiverRoad(PARK.enclosure)).toBe(true);
    expect(hasRiverRoad(VILLAGE.enclosure)).toBe(false);
    expect(getRiverRoad({ ...VILLAGE })).toBeNull();
  });
  const fences = [undefined, "1"].map((value) => withSwitch(value, () => getCourseClearingFence(VILLAGE.enclosure, VILLAGE.objects)));
  expect(fences[1]).toEqual(fences[0]);
});

test("opens the fence square across the path, between two solid timber posts", () => {
  const fence = withSwitch("1", () => getCourseClearingFence(PARK.enclosure, PARK.objects))!;
  const { height, post, spacing } = RIVER_ROAD_GATEWAY;
  const posts = fence.gatePosts.map(({ center }) => road.toRoad(center)).sort((a, b) => a.t - b.t);
  expect(posts).toHaveLength(2);
  posts.forEach(({ above, s, t }, k) => {
    expect(Math.abs(s - S.gateway)).toBeLessThan(0.05);
    expect(Math.abs(t - (k === 0 ? -1 : 1) * (spacing / 2))).toBeLessThan(0.05);
    expect(above).toBeCloseTo(height / 2, 2);
  });
  // The steel comes to the posts and no nearer the path: nothing stands between them.
  const inGap = fence.colliders.filter(({ center, halfExtents, right }) =>
    Array.from({ length: 21 }, (_, k) => (k / 10 - 1) * halfExtents.x)
      .map((along) => road.toRoad({ x: center.x + right.x * along, y: center.y + right.y * along, z: center.z + right.z * along }))
      .some(({ s, t }) => Math.abs(s - S.gateway) < 3 && Math.abs(t) < spacing / 2 - post),
  );
  expect(inGap).toEqual([]);
  // The rest of the ring still stands: a gap of a few meters, not more.
  const steel = fence.colliders.reduce((sum, { halfExtents }) => sum + 2 * halfExtents.x, 0);
  expect(2 * Math.PI * COURSE_CLEARING_FENCE.radius - steel).toBeLessThan(spacing + 1);
});

test("finds a place on the road and puts it back, through its square turn and the wood's bends", () => {
  let worst = 0;
  for (let s = 8; s <= S.end + 3; s += 0.37) {
    for (const t of [-11.8, -6, -1, 0, 2, 4.8, 12]) {
      // Past the square turn's own middle a point has no one place.
      if (t > 4.9 && s > S.turn - 6 && s < S.open + 6) continue;
      if (t > 4.9 && s > 435 && s < 500) continue;
      const at = road.toRoad(road.point(s, t, 0.3));
      worst = Math.max(worst, Math.abs(at.s - s), Math.abs(at.t - t), Math.abs(at.above - 0.3));
    }
  }
  expect(worst).toBeLessThan(1e-4);
  // A kart's own path, a little left or right of the middle: s goes on by
  // about as far as it moved, never back or away.
  const jumps: string[] = [];
  for (const t of [-2, 0, 2]) {
    let before = road.toRoad(road.point(-1, t));
    let from = road.point(-1, t);
    for (let s = -0.9; s < S.end; s += 0.1) {
      const to = road.point(s, t);
      const now = road.toRoad(to);
      const moved = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
      // On a bend's inside a kart passes less ground than the middle does.
      if (now.s <= before.s || now.s - before.s > moved * 1.7 + 1e-3 || Math.abs(now.t - before.t) > 1e-3) jumps.push(`s ${s.toFixed(1)} t ${t}`);
      before = now;
      from = to;
    }
  }
  expect(jumps, jumps.slice(0, 5).join("; ")).toEqual([]);
});

test("lies flush: every wheel's place has ground within 5 mm of the road's own, and drives as its place does", () => {
  const off: string[] = [];
  const wrong: string[] = [];
  let checked = 0;
  for (let s = S.gateway + 4; s < S.end + 4; s += 0.63) {
    // The bridge's span is open; so is the inside of the square turn.
    if (s > S.bridge + 1.5 && s < S.turn - 1.5) continue;
    for (let t = -13.3; t <= 13.3; t += 0.53) {
      if (s > S.turn - 1.5 && s < S.open + 1 && t > 5.4) continue;
      const { a, s: z } = road.clearingAt(s, t);
      if (Math.hypot(a, z) < CLEARING_RADIUS + 1) continue;
      const want = road.height(s, t);
      // Under water nothing drives.
      if (want < -0.05) continue;
      // The stone about the pipe stands up sheer.
      const pipe = Math.hypot(...road.toPipe(...road.planAt(s, t)).map((at, k) => (k === 0 ? Math.max(0, Math.abs(at) - 1.5) : Math.max(0, -at)))) < 0.05;
      if (pipe) continue;
      // A little more where the river's edge, 1 in 3 itself, turns to meet the slopes down to the mud.
      const end = Math.min(Math.abs(s - S.board), Math.abs(s - S.landing));
      const within = end < 6 && t > 1.6 ? 0.007 : 0.005;
      checked += 1;
      const top = topAt(s, t);
      if (!top || Math.abs(top.h - want) > within) off.push(`s ${s.toFixed(1)} t ${t.toFixed(2)}: ${top ? (top.h - want).toFixed(4) : "none"}`);
      const surface = road.surfaceAt(s, t);
      // Not at the very edge between two, where a wheel stands on both, nor past the bridge's end, which it covers.
      const atEdge = [-0.15, 0.15].some((by) => road.surfaceAt(s, t + by) !== surface) || Math.abs(s - S.bridge) < 1.5;
      if (top && end > 3.5 && !atEdge && Math.abs(t) < 5 && top.surface !== surface) wrong.push(`s ${s.toFixed(1)} t ${t.toFixed(2)}: ${top.surface}, not ${surface}`);
    }
  }
  expect(checked).toBeGreaterThan(50_000);
  expect(off, off.slice(0, 5).join("; ")).toEqual([]);
  expect(wrong, wrong.slice(0, 5).join("; ")).toEqual([]);
  // Path, mown grass, and tall meadow by how far across; mud and all, the boardwalk's ground is not path.
  expect([0, 1.2, -2, 2, 3, -13].map((t) => road.surfaceAt(300, t))).toEqual(["paving", "paving", "short-grass", "short-grass", "meadow", "meadow"]);
  expect(road.surfaceAt((S.board + S.landing) / 2, 0)).toBe("meadow");
});

test("draws its ground where its pieces lie, within a centimeter, folding where they do", () => {
  // Where the boardwalk's landing end and the bank's fall from its land
  // side meet across a drawn quad, and where the meadow's rising bank meets
  // the flat: once drawn 20 cm and 8.7 cm over the pieces.
  for (const [s, t] of [[S.landing - 0.6, -2.6], [386.615, -5.92]] as const) {
    expect(Math.abs(drawnAt(s, t)! - topAt(s, t)!.h), `s ${s} t ${t}`).toBeLessThan(0.01);
  }
  const off: string[] = [];
  let checked = 0;
  for (let s = S.gateway + 4; s < S.end + 8; s += 0.25) {
    if (s > S.bridge - 0.5 && s < S.turn + 0.5) continue;
    for (let t = -13.3; t <= 30; t += 0.1325) {
      // Under water a kart drowns; it never sees the bed.
      if (road.height(s, t) < -0.02) continue;
      const [drawn, top] = [drawnAt(s, t), topAt(s, t)];
      if (drawn === null || !top) continue;
      checked += 1;
      if (Math.abs(drawn - top.h) <= 0.01 || underBox(s, t)) continue;
      // Where the pieces themselves step, at the end's seam with the path's ground, the drawn ground takes one side.
      const across = [-0.06, 0.06].map((by) => topAt(s, t + by)?.h ?? top.h);
      if (across.some((h) => Math.abs(h - top.h) > 0.01)) continue;
      off.push(`s ${s.toFixed(2)} t ${t.toFixed(2)}: drawn ${(drawn - top.h).toFixed(3)} off`);
    }
  }
  expect(checked).toBeGreaterThan(500_000);
  expect(off, off.slice(0, 5).join("; ")).toEqual([]);
});

test("rides the valley's way's ramps on paving as it is drawn, with no step at either crest", () => {
  const { way } = RIVER_ROAD_END;
  const run = way.level * way.ramp;
  const wrong: string[] = [];
  // On its paving, and on the grassy sides falling from it, a meter past its
  // edges: there, where they stand above the land and off the headwall's stone
  // (its model's), within a centimeter at the crests' bends.
  const half = BACK_ROAD_HALT.wayWidth / 2;
  for (const b of [way.b - half - 1, way.b - 4, way.b, way.b + 4, way.b + half + 1]) {
    const side = Math.abs(b - way.b) > half;
    for (let a = way.a[0] - run + 0.3; a < way.a[1] + run - 0.3; a += 0.05) {
      const { s, t } = road.toPlace(...road.fromEnd(a, b));
      const [drawn, top] = [drawnAt(s, t), topAt(s, t)];
      if (side && (!top || top.h < 0.05 || Math.abs(a) < BACK_ROAD_HALT.headwall.width / 2 + 0.05)) continue;
      if (drawn === null || !top || Math.abs(drawn - top.h) > (side ? 0.01 : 0.005)) wrong.push(`a ${a.toFixed(2)} b ${b}: drawn ${drawn?.toFixed(3)}, solid ${top?.h.toFixed(3)}`);
    }
  }
  expect(wrong, wrong.slice(0, 5).join("; ")).toEqual([]);
  // The crests themselves, once 5 cm under the drawn paving.
  for (const a of [way.a[0] - 0.01, way.a[1] + 0.01]) {
    const { s, t } = road.toPlace(...road.fromEnd(a, way.b));
    expect(topAt(s, t)!.h).toBeCloseTo(way.level, 2);
  }
});

test("builds every box once, in the slice the scene finds its chunk by", () => {
  expect(things.length + built.flatMap((slice) => slice.boxes).filter((box) => box.tree).length).toBe(road.boxes.length);
  built.forEach(({ boxes }, index) => {
    for (const box of boxes) expect(road.sliceOfBox(box.s), box.name).toBe(index);
  });
  // The planks drawn only far are in chunks drawn far.
  expect(road.boxes.filter((box) => box.lod === "far").every((box) => road.sliceOfBox(box.s) >= 0)).toBe(true);
});

test("joins the clearing with no step, and climbs its bank no steeper than 1 in 12", () => {
  // Along the track and out over the lawn's edge, the way a kart goes.
  const wrong: string[] = [];
  for (const t of [-0.7, 0, 0.7]) {
    let before: number | null = null;
    for (let s = 1; s < S.gateway + 30; s += 0.05) {
      const top = topAt(s, t);
      // The lawn it lies on is flat strips on the floor's curve, within a few millimeters of it.
      const step = before === null || !top ? 0 : Math.abs(top.h - before);
      if (top?.surface !== "paving" || Math.abs(top.h) > 0.0066 || step > 0.005) wrong.push(`s ${s.toFixed(2)} t ${t}: ${top?.surface} ${top?.h.toFixed(4)}, a step of ${step.toFixed(4)}`);
      before = top?.h ?? null;
    }
  }
  expect(wrong, wrong.slice(0, 5).join("; ")).toEqual([]);
  for (let s = S.gateway + 8; s < S.end; s += 2) {
    if (s > S.bridge - 0.6 && s < S.turn + 0.1) continue;
    if (s > S.board - 0.6 && s < S.landing + 0.1) continue;
    expect(Math.abs(road.height(s + 0.5, 0) - road.height(s, 0)) / 0.5).toBeLessThan(1 / 12);
  }
  expect(road.height(S.bridge - 1, 0)).toBeCloseTo(RIVER_ROAD.bank, 3);
  expect(road.height(S.turn + 2, 0)).toBeCloseTo(RIVER_ROAD.bank, 3);
});

test("has nothing in a race's way: it starts only for a kart out past the walls, and then keeps well ahead of it", () => {
  // Every start place of the park is inside its walls, and the drain's mouth is not.
  for (const { transform } of PARK.objects) {
    if (Math.hypot(transform.position.x, transform.position.z) < 40) expect(isOutsideParkWalls(PARK.enclosure, transform.position)).toBe(false);
  }
  const mouth = road.point(8, 0);
  expect(isOutsideParkWalls(PARK.enclosure, mouth)).toBe(true);
  // Made without an app: nothing is made of it before it starts.
  const touched: string[] = [];
  const app = new Proxy({}, { get: (_, key) => (touched.push(String(key)), undefined) }) as pc.AppBase;
  const scene = withSwitch("1", () => addCourseBackRoad(app, PARK, { asphalt: null, kit: () => touched.push("kit"), orchardGrass: null, surfaceResolver: null } as never))!;
  expect(scene.nears({ x: 0, z: 0 })).toBe(false);
  expect(scene.nears(mouth)).toBe(true);
  // An opponent out there starts it too, on a page whose own kart stays in
  // the park; never one in the park, nor on a village's road.
  expect(scene.opponentNears({ x: 0, z: 0 })).toBe(false);
  expect(scene.opponentNears(mouth)).toBe(true);
  const village = addCourseBackRoad(app, LONGERON_CROSSING_DOCUMENT, { asphalt: null, kit: () => touched.push("kit"), orchardGrass: null, surfaceResolver: null } as never)!;
  const lane = getBackRoad(LONGERON_CROSSING_DOCUMENT)!;
  for (const s of [-10, 0, 100]) expect(village.opponentNears(lane.point(s, 0))).toBe(false);
  expect(scene.started).toBe(false);
  expect(scene.road).toBeNull();
  scene.grow(3, { x: 0, y: 0, z: 0 });
  expect(touched).toEqual([]);
  // Every place a wheel could touch within BACK_ROAD_AHEAD is on a slice
  // counted as that near, wherever along the path it is.
  const near = (s: number, t: number) => {
    const kart = road.point(s, t);
    return new Set(Array.from({ length: road.sliceCount }, (_, k) => k).filter((k) => road.awayFrom(k, kart) < BACK_ROAD_AHEAD));
  };
  const bySlice = Array.from({ length: road.sliceCount }, (_, k) => road.slice(k).slabs);
  for (const s of [150, 260, 395, 470, 520, 640, 735, 900, 1000, 1150]) {
    const kart = road.point(s, 0);
    const counted = near(s, 0);
    bySlice.forEach((pieces, k) => {
      const reached = pieces.some(({ center }) => Math.hypot(center.x - kart.x, center.y - kart.y, center.z - kart.z) < BACK_ROAD_AHEAD);
      if (reached) expect(counted.has(k), `slice ${k} from s ${s}`).toBe(true);
    });
  }
});

test("stands trees clear of its path, solid where a kart can reach them", () => {
  // The lamps' posts are looked past as trunks are, but are no trees.
  const trunks = built.flatMap((slice) => slice.boxes).filter(({ name, tree }) => tree && !name.startsWith("river-road-lamp-"));
  expect(trunks.length).toBeGreaterThanOrEqual(road.trees.length + road.beeches.length);
  for (const { center, kind } of trunks) {
    expect(kind).toBe("solid");
    const { s, t } = road.toRoad(center);
    expect(Math.abs(t)).toBeGreaterThan(RIVER_ROAD.mown);
    expect(road.onGround(s, t)).toBe(true);
  }
  for (const tree of road.trees) {
    expect(trunks.some(({ center }) => Math.hypot(road.toRoad(center).s - tree.s, road.toRoad(center).t - tree.t) < 0.05)).toBe(true);
  }
  expect(road.beeches).toHaveLength(8);
});

test("carries a wheel over the bridge, the boardwalk, and the jetty with no step over 5 mm", () => {
  /** Drives a wheel along a line of road places a centimeter at a time: how far its ground jumps from its own steepest slope. */
  const drive = (name: string, places: Array<[s: number, t: number]>, steepest: number) => {
    const wrong: string[] = [];
    let before: number | null = null;
    for (const [s, t] of places) {
      const top = topAt(s, t, ridden);
      const step = before === null || !top ? 0 : Math.abs(top.h - before) - 0.01 * steepest;
      if (!top || step > 0.005) wrong.push(`${name} s ${s.toFixed(2)} t ${t.toFixed(2)}: ${top ? `a step of ${step.toFixed(4)} to ${top.h.toFixed(3)}` : "nothing"}`);
      before = top?.h ?? null;
    }
    expect(places.length).toBeGreaterThan(100);
    expect(wrong, wrong.slice(0, 5).join("; ")).toEqual([]);
  };
  const line = (from: number, to: number, t: number) => Array.from({ length: Math.round((to - from) / 0.01) }, (_, k): [number, number] => [from + k * 0.01, t]);
  // The bridge's straight line, from the bank to the turn; and its crown, 2.5 m up, no steeper than 13%.
  for (const t of [-0.85, 0, 0.85]) drive("bridge", line(S.bridge - 6, S.turn, t), 0.13);
  const crown = topAt((S.bridge + S.turn - 0.5) / 2, 0, ridden)!;
  expect(crown.h).toBeCloseTo(RIVER_ROAD.bank + RIVER_ROAD_BRIDGE.rise, 1);
  // The boardwalk, on to it, round its two bends, and off.
  for (const t of [-0.6, 0, 0.6]) drive("boardwalk", line(S.board - 5, S.landing + 5, t), 0);
  // Out from the path over the bank and along the jetty, and round its head.
  const plan = (points: Array<[number, number]>) => {
    const out: Array<[number, number]> = [];
    for (let k = 0; k < points.length - 1; k++) {
      const [[x0, z0], [x1, z1]] = [points[k]!, points[k + 1]!];
      const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.01);
      for (let j = 0; j < n; j++) {
        const { s, t } = road.toPlace(x0 + ((x1 - x0) * j) / n, z0 + ((z1 - z0) * j) / n);
        out.push([s, t]);
      }
    }
    return out;
  };
  const L = RIVER_ROAD_LANDING;
  const edge = road.planAt(road.toPlace(L.x, 129.9).s, 0)[1] - 4.5;
  drive("jetty", plan([[L.x, edge + 5], [L.x, edge - 10.3], [L.head.x[0] + 0.4, edge - 10.3], [L.head.x[1] - 0.4, edge - 10.3]]), 0);
  // Each deck is held in between its edges, and those are what the plan says (their drawing, a hair inside the bays, aside).
  const edges = things.filter(({ kind, name }) => kind !== "drawn" && /river-road-boardwalk-\d-edge/.test(name));
  expect(edges.length).toBeGreaterThan(20);
  for (const { halfExtents } of edges) expect(halfExtents.x * 2).toBeCloseTo(RIVER_ROAD_BOARDWALK.edge, 5);
});

test("dresses the road with its models: the bridge's railing, the walks' bays, a lantern on every lamp, its boats, its outlet and its gateway", () => {
  const near = (model: string) => road.near.filter((placed) => placed.model === model);
  const placed = (model: string) => road.models.filter((each) => each.model === model);
  // Drawn near the kart in order along the road, so the near run is one stretch of them.
  for (let k = 1; k < road.near.length; k++) expect(road.near[k]!.s).toBeGreaterThanOrEqual(road.near[k - 1]!.s);
  for (let k = 1; k < road.reeds.length; k++) expect(road.reeds[k]!.s).toBeGreaterThanOrEqual(road.reeds[k - 1]!.s);
  // A railing bay each 2.2 m (or a little less) along both sides of the bridge.
  const rails = near("bridge-rail-bay");
  expect(rails.length).toBe(2 * Math.ceil(road.bridge.long / 2.2 - 1e-9));
  for (const { scale } of rails) expect(scale!.x).toBeLessThanOrEqual(1.01);
  // Each stretched to its sloped run, so they meet end to end: every bay's
  // end on the next one's, but each side's first and last.
  const ends = rails.flatMap(({ at, scale, x }) => [-1, 1].map((sign) => ({ x: at.x + x.x * 1.1 * scale!.x * sign, y: at.y + x.y * 1.1 * scale!.x * sign, z: at.z + x.z * 1.1 * scale!.x * sign })));
  const apart = ends.map((p, i) => Math.min(...ends.filter((_, j) => j !== i).map((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z))));
  for (const gap of apart) expect(gap < 1e-3 || gap > 0.5, `${gap}`).toBe(true);
  expect(apart.filter((gap) => gap > 0.5)).toHaveLength(4);
  // Bays along the boardwalk and the jetty, each about 2.6 m long.
  const bays = near("boardwalk-bay");
  expect(bays.length).toBeGreaterThan(30);
  for (const { scale } of bays) expect(Math.abs(scale!.x - 1)).toBeLessThan(0.25);
  // Every lamp a lantern, its glass where the models leave room for it.
  expect(near("path-lamp").length + near("path-lamp-low").length).toBe(road.lamps.length);
  expect(near("path-lamp-low")).toHaveLength(road.lamps.filter(({ low }) => low).length);
  expect(riverRoadLampHead(false)).toBeCloseTo(2.25, 6);
  expect(riverRoadLampHead(true)).toBeCloseTo(0.4, 6);
  // Its three boats in their colors, each held by its own five solids.
  expect(road.models.filter(({ model }) => model.startsWith("rowing-boat-")).map(({ model }) => model)).toEqual(["rowing-boat-teal", "rowing-boat-ochre", "rowing-boat-teal"]);
  for (const k of [1, 2, 3]) {
    const solids = things.filter(({ name }) => name.startsWith(`river-road-boat-${k}-`));
    expect(solids, `boat ${k}`).toHaveLength(5);
    for (const solid of solids) expect(solid.model).toMatch(/^rowing-boat-/);
  }
  // A bay of the outlet to each arch, and the gateway's two posts, turned the same way.
  expect(placed("river-outlet-bay")).toHaveLength(Math.round((2 * RIVER_ROAD_OUTLET.half - 6) / RIVER_ROAD_OUTLET.apart));
  const posts = placed("gateway-post");
  expect(posts).toHaveLength(2);
  expect(dot(posts[0]!.x, posts[1]!.x)).toBeCloseTo(1, 6);
  expect(placed("life-ring-post")).toHaveLength(1);
});

test("sets its reeds at the river's edge, off the path and its decks, and its meadow stands on nothing built", () => {
  expect(road.reeds.length).toBeGreaterThan(60);
  for (const { at, model } of road.reeds) {
    expect(model).toMatch(/^reeds-[abc]$/);
    const { s, t } = road.toRoad(at);
    if (s > S.bridge - 4 && s < S.end) expect(Math.abs(t), `reed at ${s.toFixed(1)}`).toBeGreaterThan(RIVER_ROAD.path);
    if (s > S.board && s < S.landing) expect(Math.abs(t)).toBeGreaterThan(RIVER_ROAD_BOARDWALK.width / 2 + RIVER_ROAD_BOARDWALK.edge);
    // None in the outlet's arches.
    const [x, z] = road.planAt(s, t);
    expect(x >= RIVER_ROAD_OUTLET.front + 4 || Math.abs(z - RIVER_ROAD_OUTLET.z) >= RIVER_ROAD_OUTLET.half + 1).toBe(true);
  }
  // No blade on the path, the bridge's ends, the boardwalk, or anything off the road's ground; tall on its meadow.
  for (let s = S.gateway + 2; s < S.end - 50; s += 1.7) expect(road.meadowStand(s, 0), `${s}`).toBe(0);
  // A blade stands as its nearest of the meadow's nodes, a meter apart, and
  // never inside the clearing's fence (as the blades' shader keeps them):
  // none on the service track inside the park, or on the path's width.
  const node = (s: number, t: number) => {
    const { a, s: along } = road.clearingAt(s, t);
    return Math.hypot(a, along) < COURSE_CLEARING_FENCE.radius + 0.3 ? 0 : road.meadowStand(Math.round(s), Math.round(t));
  };
  for (let s = road.meadowFrom; s < S.gateway + 2; s += 0.7) for (let t = -RIVER_ROAD.track; t <= RIVER_ROAD.track; t += 0.1) expect(node(s, t), `${s} ${t}`).toBe(0);
  for (let s = S.gateway + 2; s < S.end - 50; s += 1.7) for (let t = -RIVER_ROAD.path; t <= RIVER_ROAD.path; t += 0.25) expect(node(s, t), `${s} ${t}`).toBe(0);
  for (let s = S.board; s < S.landing; s += 1.3) expect(road.meadowStand(s, RIVER_ROAD_BOARDWALK.width / 2)).toBe(0);
  let tall = 0;
  for (let s = S.gateway + 10; s < S.bridge - 10; s += 2) for (const t of [6, 10, 14]) tall += road.meadowStand(s, t) === 1 ? 1 : 0;
  expect(tall).toBeGreaterThan(20);
});

test("walls the bridge in with one smooth face each side, to the height of its rails", () => {
  for (const side of ["left", "right"]) {
    const walls = things.filter(({ kind, name }) => kind === "solid" && name.startsWith(`river-road-bridge-wall-${side}`));
    // Every face lies in one plane, a meter from the middle; end to end they reach the whole span, from the deck to the rail.
    const faces = walls.flatMap(({ center, forward, halfExtents, right }) =>
      [-1, 1].map((end) => {
        const inward = side === "left" ? -1 : 1;
        const face = { x: center.x + right.x * halfExtents.x * inward + forward.x * halfExtents.z * end, y: center.y + right.y * halfExtents.x * inward + forward.y * halfExtents.z * end, z: center.z + right.z * halfExtents.x * inward + forward.z * halfExtents.z * end };
        const { s, t } = road.toRoad(face);
        const [x, z] = road.planAt(s, t);
        const [[x0, z0], [x1, z1]] = [road.bridge.at(0), road.bridge.at(road.bridge.long)];
        const [ux, uz] = [(x1 - x0) / road.bridge.long, (z1 - z0) / road.bridge.long];
        return { off: (x - x0) * uz - (z - z0) * ux, u: (x - x0) * ux + (z - z0) * uz };
      }),
    );
    for (const { off } of faces) expect(Math.abs(off - ((side === "left" ? 1 : -1) * RIVER_ROAD_BRIDGE.width) / 2)).toBeLessThan(0.002);
    const along = faces.map(({ u }) => u).sort((a, b) => a - b);
    expect(along[along.length - 1]! - along[0]!).toBeGreaterThan(road.bridge.long - 0.3);
    // Each length laps the next: no gap between them.
    const lengths = walls.map((_, k) => [faces[2 * k]!.u, faces[2 * k + 1]!.u] as const).sort((a, b) => a[0] - b[0]);
    for (let k = 1; k < lengths.length; k++) expect(lengths[k]![0]).toBeLessThan(lengths[k - 1]![1]);
  }
});

test("is under water in the river from bank to bank, and nowhere on its ground or its decks", () => {
  const under = (x: number, z: number, h: number) => {
    const { s, t } = road.toPlace(x, z);
    return road.isUnderWater(road.point(s, t, h));
  };
  // Across the river at the bridge, x 400: from its park bank at 64.0 to its near one at 110.4.
  for (const z of [65, 80, 109]) expect([0.05, -0.05, -1].map((h) => under(400, z, h))).toEqual([false, true, true]);
  for (const z of [63, 111.5]) expect(under(400, z, -0.05)).toBe(false);
  expect([210, 1400].map((x) => under(x, 90, -0.1))).toEqual([false, false]);
  expect(under(1330, 100, -0.1)).toBe(true);
  // Dry wherever a wheel rides above the floor, but in the channel's skin.
  for (let s = S.gateway; s < S.end; s += 3.1) {
    for (const t of [-6, 0, 2]) {
      const top = topAt(s, t, ridden);
      if (top && top.h > 0.004) expect(road.isUnderWater(road.point(s, t, top.h)), `s ${s} t ${t}`).toBe(false);
    }
  }
  const { channel } = RIVER_ROAD_END;
  for (const b of [-1, -13, -30]) {
    const [x, z] = road.fromEnd(0, b);
    const { s, t } = road.toPlace(x, z);
    const floor = topAt(s, t)!.h;
    // Under three centimeters: a wheel splashes, and a kart's middle, higher, never drowns.
    expect([0, channel.skin - 0.004, 0.035].map((h) => under(x, z, floor + h))).toEqual([true, true, false]);
  }
  // How far it is heard: nothing over it, and across the ground from it.
  const at = road.toPlace(400, 90);
  expect(road.waterDistance(road.point(at.s, at.t, 0))).toBe(0);
  const off = road.toPlace(400, 50);
  expect(road.waterDistance(road.point(off.s, off.t, 0))).toBeCloseTo(14, 0);
  // Drawn at the floor's level all along, every face up.
  const water = road.water();
  expect(water.positions.length).toBe(water.normals.length);
  for (let k = 0; k < water.indices.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((n) => {
      const first = water.indices[k + n]! * 3;
      return { x: water.positions[first]!, y: water.positions[first + 1]!, z: water.positions[first + 2]! };
    }) as [Vector3, Vector3, Vector3];
    const [p, q] = [sub(b, a), sub(c, a)];
    const n = { x: p.y * q.z - p.z * q.y, y: p.z * q.x - p.x * q.z, z: p.x * q.y - p.y * q.x };
    const up = { x: water.normals[water.indices[k]! * 3]!, y: water.normals[water.indices[k]! * 3 + 1]!, z: water.normals[water.indices[k]! * 3 + 2]! };
    expect(dot(n, up)).toBeGreaterThan(0);
  }
});

test("shares one pipe with the village's road: its bore, its length, and its line through the bank", () => {
  const village = getBackRoad(VILLAGE)!;
  const [here, there] = [getValleyPlace(PARK.enclosure), getValleyPlace(VILLAGE.enclosure)];
  /** A village road place in the park's plan. */
  const toPlan = (s: number, t: number) => {
    const at = village.clearingAt(s, t);
    return [here.axial - (there.axial + at.a), there.across + at.s - here.across] as const;
  };
  // The village's planks, drawn from mouth to mouth, and the river road's.
  const middleOf = (points: ReadonlyArray<readonly [number, number]>) => [0, 1].map((k) => points.reduce((sum, p) => sum + p[k]! / points.length, 0)) as [number, number];
  const theirs = Array.from({ length: village.sliceCount }, (_, index) => village.slice(index).boxes).flat().filter(({ name }) => name.startsWith("back-road-pipe-drawn-"));
  const ours = things.filter(({ name }) => name.startsWith("river-road-pipe-drawn-"));
  expect([theirs.length, ours.length]).toEqual([BACK_ROAD_HALT.pipe.sides, BACK_ROAD_HALT.pipe.sides]);
  const endsOf = (boxes: readonly BackRoadBox[], inPlan: (point: Vector3) => readonly [number, number]) =>
    [-1, 1].map((end) =>
      middleOf(boxes.map(({ center, forward, halfExtents }) => inPlan({ x: center.x + forward.x * halfExtents.z * end, y: center.y + forward.y * halfExtents.z * end, z: center.z + forward.z * halfExtents.z * end }))),
    );
  const fromVillage = endsOf(theirs, (point) => {
    const { s, t } = village.toRoad(point);
    return toPlan(s, t);
  });
  const fromRiver = endsOf(ours, (point) => {
    const { s, t } = road.toRoad(point);
    return road.planAt(s, t);
  });
  // The village's runs from its halt to the river, the river road's from the river to the halt.
  for (const [a, b] of [[fromVillage[0]!, fromRiver[1]!], [fromVillage[1]!, fromRiver[0]!]] as const) expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.02);
  for (const [name, boxes] of [["village", theirs], ["river", ours]] as const) {
    expect(boxes.every(({ halfExtents }) => Math.abs(halfExtents.z * 2 - BACK_ROAD_HALT.pipe.length) < 1e-6), name).toBe(true);
  }
  // One bore, its floor one height above the habitat's: the lowest plank's inside face.
  const floorOf = (boxes: readonly BackRoadBox[], above: (point: Vector3) => number) =>
    Math.min(...boxes.map(({ center, halfExtents, up }) => above({ x: center.x + up.x * halfExtents.y, y: center.y + up.y * halfExtents.y, z: center.z + up.z * halfExtents.y })));
  const [low, lowThere] = [floorOf(ours, (p) => road.toRoad(p).above), floorOf(theirs, (p) => village.toRoad(p).above)];
  expect(low).toBeCloseTo(RIVER_ROAD_END.floor, 3);
  expect(Math.abs(low - lowThere)).toBeLessThan(0.005);
  // Its bars are shut and solid, and its far end closed.
  expect(things.filter(({ kind, name }) => kind === "solid" && name.startsWith("river-road-pipe-bar-"))).toHaveLength(BACK_ROAD_HALT.pipe.bars.length);
  expect(things.some(({ kind, name }) => kind === "solid" && name === "river-road-pipe-end")).toBe(true);
});

/**
 * PlayCanvas's own module in a node spec (loadPlayCanvasForNode), and the
 * road's scene and materials loaded against it, and an app with no screen
 * (its null device) with the systems the scene uses; with `physics`, in a
 * world of the vendored Ammo's.
 */
async function headless(physics = false) {
  // Without the Ammo another file of the worker's may leave on the global,
  // which would half-wake PlayCanvas's rigid bodies: as in a worker of its
  // own, until the app is destroyed.
  const global = globalThis as { Ammo?: unknown };
  const ammo = global.Ammo;
  delete global.Ammo;
  const engine = await loadPlayCanvasForNode();
  const { addCourseBackRoad: addScene } = await import("../src/game/course/course-back-road-scene");
  const { createRiverRoadMaterials } = await import("../src/game/course/course-river-road-materials");
  const canvas = { addEventListener: () => undefined, getBoundingClientRect: () => ({ height: 1, width: 1 }), height: 1, id: "river-road-spec", removeEventListener: () => undefined, style: {}, width: 1 } as unknown as HTMLCanvasElement;
  const app = new engine.AppBase(canvas);
  const options = new engine.AppOptions();
  options.graphicsDevice = new engine.NullGraphicsDevice(canvas);
  options.componentSystems = [engine.RenderComponentSystem, engine.CollisionComponentSystem, engine.RigidBodyComponentSystem, engine.LightComponentSystem];
  app.init(options);
  if (physics) {
    global.Ammo = await loadAmmoForNode();
    startPhysics(app);
  }
  const destroy = app.destroy.bind(app);
  app.destroy = () => {
    destroy();
    delete global.Ammo;
    if (ammo !== undefined) global.Ammo = ammo;
  };
  return { addScene, app, createRiverRoadMaterials, engine };
}

type RoadScene = NonNullable<ReturnType<typeof addCourseBackRoad>>;

/** The river road's scene in a headless app, its models' files failing to load (as offline), while `run` runs. */
async function withRoadScene(run: (app: pc.AppBase, scene: RoadScene) => Promise<void>, riverModels: () => Promise<void> = () => Promise.reject(new Error("No model files offline.")), physics = false) {
  const before = process.env.NEXT_PUBLIC_RIVER_ROAD;
  process.env.NEXT_PUBLIC_RIVER_ROAD = "1";
  const extensions = (Module as unknown as { _extensions: Record<string, (module: unknown, file: string) => void> })._extensions;
  const json = extensions[".json"]!;
  extensions[".json"] = (module, file) => {
    if (file.includes("model-meshes")) throw new Error("No model files offline.");
    json(module, file);
  };
  try {
    const { addScene, app, engine } = await headless(physics);
    const material = () => new engine.StandardMaterial();
    const scene = addScene(app, PARK, {
      asphalt: material(),
      fence: { mesh: material(), steel: material() },
      kit: () => ({ coat: material(), mineral: material() }),
      orchardGrass: material(),
      // Failing even where another file of the worker's has loaded them.
      riverModels,
      surfaceResolver: { addStandaloneSurface: () => undefined } as never,
    })!;
    await run(app, scene);
    scene.destroy();
    app.destroy();
  } finally {
    extensions[".json"] = json;
    if (before === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
    else process.env.NEXT_PUBLIC_RIVER_ROAD = before;
  }
}

/** Grows a scene until all of it stands. */
function growAll(scene: RoadScene, kart: Vector3) {
  for (let k = 0; k < 20_000 && !scene.built; k++) scene.grow(20, kart);
  expect(scene.built).toBe(true);
}

test("builds at once all the ground within reach of a kart set down far along it, then shows only what is near, the pipe barred though its model never loads", async () => {
  await withRoadScene(async (app, scene) => {
    const s = 1145;
    const kart = road.point(s, 0, road.height(s, 0) + 0.3);
    const forward = sub(road.point(s + 1, 0), road.point(s, 0));
    scene.settle(kart);
    // Every slice whose ground lies within BACK_ROAD_AHEAD stands, all its pieces solid: not only the nearest.
    const near = Array.from({ length: road.sliceCount }, (_, k) => k).filter((k) => road.awayFrom(k, kart) < BACK_ROAD_AHEAD);
    expect(near.length).toBeGreaterThan(3);
    const wheels = { filterCollisionGroup: PHYSICS_GROUP.wheelProbe, filterCollisionMask: PHYSICS_MASK.wheelSupport };
    for (const k of near) {
      for (const { center, halfExtents, up } of road.slice(k).slabs) {
        // Its top, or a neighbor's lapping it by under a centimeter: enough here, where a slice's
        // slabs come all together or not at all; course-joined-solids.spec.ts counts them.
        const at = (h: number) => ({ x: center.x + up.x * (halfExtents.y + h), y: center.y + up.y * (halfExtents.y + h), z: center.z + up.z * (halfExtents.y + h) });
        const hits = app.systems.rigidbody!.raycastAll(at(0.05) as pc.Vec3, at(-0.05) as pc.Vec3, wheels);
        expect(hits.some(({ hitFraction }) => hitFraction > 0.4 && hitFraction < 0.52), `slice ${k}`).toBe(true);
      }
    }
    // The model files have failed by now.
    await new Promise((resolve) => setTimeout(resolve, 0));
    scene.frame(kart, forward, kart, 0);
    growAll(scene, kart);
    // The kart has not moved, yet what is shown is chosen again for the meshes made since: the park's end of the road is off.
    scene.frame(kart, forward, kart, 1);
    const first = app.root.findByName("course-back-road-grass-2") as pc.Entity;
    expect(first).not.toBeNull();
    expect(first.enabled).toBe(false);
    expect(scene.hidden).toBeGreaterThan(0);
    // The pipe's bars, made with the road's end before its model failed, are drawn plain and solid.
    const bars = BACK_ROAD_HALT.pipe.bars.map((_, k) => app.root.findByName(`course-river-road-pipe-bar-${k + 1}`));
    expect(bars.every(Boolean)).toBe(true);
    const drawn = app.root.find((node) => node.name.endsWith("-bars"));
    expect(drawn).toHaveLength(1);
    expect((drawn[0] as pc.Entity).render!.meshInstances[0]!.mesh.vertexBuffer.numVertices).toBe(24 * BACK_ROAD_HALT.pipe.bars.length);
  }, undefined, true);
});

test("bars the pipe with plain solid bars when its model fails before the road's end is built", async () => {
  await withRoadScene(async (app, scene) => {
    const kart = road.point(300, 0, road.height(300, 0) + 0.3);
    scene.settle(kart);
    await new Promise((resolve) => setTimeout(resolve, 0));
    growAll(scene, kart);
    const bars = BACK_ROAD_HALT.pipe.bars.map((_, k) => app.root.findByName(`course-river-road-pipe-bar-${k + 1}`));
    expect(bars.every(Boolean)).toBe(true);
    // Drawn with the end's own chunk: its mesh has a vertex at each corner of each bar.
    const slice = built.findIndex(({ boxes }) => boxes.some(({ name }) => name.startsWith("river-road-pipe-bar-")));
    const end = built[slice]!.boxes.filter(({ name }) => name.startsWith("river-road-pipe-bar-"));
    expect(end).toHaveLength(BACK_ROAD_HALT.pipe.bars.length);
    expect(app.root.find((node) => node.name.endsWith("-bars"))).toEqual([]);
    const chunk = app.root.findByName(`course-back-road-${road.chunkOf[slice]! + 1}`) as pc.Entity;
    const positions: number[] = [];
    chunk.render!.meshInstances[0]!.mesh.getPositions(positions);
    for (const { center, forward, halfExtents, right, up } of end) {
      const corner = add3(add3(add3(center, right, halfExtents.x), up, halfExtents.y), forward, halfExtents.z);
      let nearest = Infinity;
      for (let i = 0; i < positions.length; i += 3) nearest = Math.min(nearest, Math.hypot(positions[i]! - corner.x, positions[i + 1]! - corner.y, positions[i + 2]! - corner.z));
      expect(nearest).toBeLessThan(1e-3);
    }
  });
});

test("does nothing when its models' files fail or come after it is gone", async () => {
  const failures: unknown[] = [];
  const heard = (reason: unknown) => failures.push(reason);
  process.on("unhandledRejection", heard);
  try {
    for (const fails of [true, false]) {
      let settle!: () => void;
      const load = new Promise<void>((resolve, reject) => (settle = fails ? () => reject(new Error("No model files offline.")) : resolve));
      let names: string[] = [];
      await withRoadScene(async (app, scene) => {
        const kart = road.point(1145, 0, road.height(1145, 0) + 0.3);
        scene.settle(kart);
        for (let k = 0; k < 300; k++) scene.grow(20, kart);
        scene.destroy();
        names = app.root.children.map((node) => node.name);
        settle();
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(app.root.children.map((node) => node.name)).toEqual(names);
      }, () => load);
    }
    expect(failures).toEqual([]);
  } finally {
    process.off("unhandledRejection", heard);
  }
});

test("fades the ground into the water's color below it, never above it", async () => {
  const { app, createRiverRoadMaterials } = await headless();
  const shaders = withSwitch("1", () => createRiverRoadMaterials(PARK, app.graphicsDevice).map((material) => material.shaderChunks.glsl.get("diffusePS") ?? ""));
  expect(shaders.join("")).toContain("WATER");
  // A smoothstep's edges in order, each from its low to its high.
  const reversed = shaders.flatMap((text) => [...text.matchAll(/smoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g)].filter(([, a, b]) => Number(a) >= Number(b)).map(([call]) => call));
  expect(reversed).toEqual([]);
  app.destroy();
});

const add3 = (a: Vector3, b: Vector3, by: number) => ({ x: a.x + b.x * by, y: a.y + b.y * by, z: a.z + b.z * by });

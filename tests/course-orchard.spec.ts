import { createHash } from "node:crypto";
import Module from "node:module";

import { expect, test } from "@playwright/test";

import {
  COURSE_CLEARING_FENCE,
  COURSE_CLEARING_GATE,
  COURSE_CLEARING_GATE_DOOR,
  COURSE_CLEARING_LANE_SURFACE,
  COURSE_CLEARING_SURFACE,
  getClearingFloor,
  getClearingFootprint,
  getClearingGround,
  getCourseClearingFence,
  getCourseClearingGateLeaves,
  getCourseClearingGround,
  getCourseClearingLane,
  getCourseClearingPieceSurface,
} from "../src/game/course/course-clearing";
import {
  courseDocumentSchema,
  FALLS_VIEW_PARK_DOCUMENT,
  LONGERON_CROSSING_DOCUMENT,
  ROUGH_COURSE_DOCUMENT,
  rotateByEulerAngles,
} from "../src/game/course/course-document";
import {
  COURSE_ORCHARD,
  COURSE_ORCHARD_TRUNK,
  getCourseOrchard,
  getCourseOrchardCards,
  getCourseOrchardLane,
  getCourseOrchardShade,
  getCourseOrchardTrees,
  getCourseOrchardTrunks,
} from "../src/game/course/course-orchard";
import { createTreeInstances } from "../src/game/enclosure/enclosure-structures";
import { CLEARING_RADIUS, hash, ORCHARD, ORCHARD_LANE_ASPHALT } from "../src/game/enclosure/habitat-land";
import { ORCHARD_GLSL } from "../src/game/enclosure/orchard-glsl";
import { COURSE_ASPHALT_COLOR } from "../src/game/course/course-visual-policy";
import { getHabitatLight } from "../src/game/enclosure/habitat-light";
import { getEnclosureFrame } from "../src/game/enclosure/island-three";
import appleTree from "../src/game/course/tree-textures/apple-tree.json";

const village = LONGERON_CROSSING_DOCUMENT;
const enclosure = village.enclosure;
const lane = getCourseClearingLane(enclosure)!;
const trees = getCourseOrchardTrees(enclosure, village.objects);
const sha = (data: ArrayBufferView | string) =>
  createHash("sha256")
    .update(typeof data === "string" ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength))
    .digest("hex")
    .slice(0, 16);

test("plants a village's orchard in straight rows along its lane, on its spacing", () => {
  expect(trees.length).toBeGreaterThan(3000);
  const { jitter } = COURSE_ORCHARD;
  const d = lane.direction;
  const n = { a: -d.s, s: d.a };
  // Rows every 8 m across, the lane midway between two; trees every 5.5 m
  // along them, within their planting jitter.
  const worst = { along: 0, jitter: 0, row: 0 };
  for (const tree of trees) {
    worst.row = Math.max(worst.row, Math.abs((tree.row / ORCHARD.rowSpacing - 0.5) % 1));
    worst.along = Math.max(worst.along, Math.abs((tree.along / ORCHARD.treeSpacing - 0.5) % 1));
    const a = lane.start.a + n.a * tree.row + d.a * tree.along;
    const s = lane.start.s + n.s * tree.row + d.s * tree.along;
    worst.jitter = Math.max(worst.jitter, Math.abs(tree.a - a), Math.abs(tree.s - s));
  }
  expect(worst.row).toBeLessThan(1e-9);
  expect(worst.along).toBeLessThan(1e-9);
  expect(worst.jitter).toBeLessThanOrEqual(jitter);
  // The rows run along the lane: square to the footprint's south edge, the
  // way the back street runs.
  expect(lane.start).toEqual({ a: 155.9, s: expect.closeTo(-70, 2) });
  expect(Math.abs(d.a)).toBeLessThan(1e-9);
  expect(d.s).toBe(-1);
  // Neighbours in a row are never the same baked tree seen the same way,
  // and both trees, both ways, are planted.
  const looks = new Set<string>();
  let repeats = 0;
  for (const [index, tree] of trees.entries()) {
    looks.add(`${tree.kind}${tree.mirror}`);
    const next = trees[index + 1];
    if (next?.row === tree.row && next.along - tree.along < ORCHARD.treeSpacing * 1.5) {
      if (next.kind === tree.kind && next.mirror === tree.mirror) repeats++;
    }
  }
  expect(repeats).toBe(0);
  expect(looks.size).toBe(4);
});

/**
 * How near a village's orchard trees, near and inside its footprint, stand
 * to what it has built (bark to plan box) and to its own trees (centres),
 * measured where the trees are drawn: the clearing frame's floor at each
 * tree's (a, s), whatever the course's heading.
 */
function orchardClearance(document: typeof village) {
  const footprint = getClearingFootprint(document.enclosure)!;
  const { footprintMargin } = COURSE_ORCHARD;
  const { floor } = getClearingFloor(document.enclosure);
  const outdoors = document.objects.filter((object) => !object.indoors);
  const built = outdoors.filter((object) => !object.park);
  const own = outdoors.filter((object) => object.park);
  // The plan distance from a point to an object's box, turned with it.
  const toBox = (object: (typeof built)[number], x: number, z: number) => {
    const { position, rotation } = object.transform;
    const [hx, hz] = "scale" in object.visual
      ? [object.visual.scale.x / 2, object.visual.scale.z / 2]
      : [object.visual.arc.innerRadius + object.visual.arc.width, object.visual.arc.innerRadius + object.visual.arc.width];
    const turn = (rotation.y * Math.PI) / 180;
    const dx = x - position.x;
    const dz = z - position.z;
    const lx = dx * Math.cos(turn) - dz * Math.sin(turn);
    const lz = dx * Math.sin(turn) + dz * Math.cos(turn);
    return Math.hypot(Math.max(Math.abs(lx) - hx, 0), Math.max(Math.abs(lz) - hz, 0));
  };
  let nearBark = Infinity;
  let nearOwn = Infinity;
  let near = 0;
  for (const tree of getCourseOrchardTrees(document.enclosure, document.objects)) {
    const outside = Math.max(footprint.a[0] - tree.a, tree.a - footprint.a[1], footprint.s[0] - tree.s, tree.s - footprint.s[1]);
    if (outside >= footprintMargin) continue;
    near++;
    const { x, z } = floor(tree.a, tree.s);
    for (const object of built) nearBark = Math.min(nearBark, toBox(object, x, z) - COURSE_ORCHARD_TRUNK.radius);
    for (const object of own) nearOwn = Math.min(nearOwn, Math.hypot(x - object.transform.position.x, z - object.transform.position.z));
  }
  return { near, nearBark, nearOwn };
}

test("paints a whole crown's shade wherever an orchard tree stands outside the fence, and none where none does", () => {
  // The rule orchardCrowns (orchard-glsl.ts) paints up close by: a tree's
  // own jittered place, beyond the fence and within the orchard's edge. Its
  // jitter's two hashes, of the tree's row and step, are these, as the
  // shader's own text works them.
  const JITTER_HASHES = [
    [7.31, 3.7, 3.13, 1.9],
    [5.17, 9.1, 7.77, 4.3],
  ] as const;
  for (const [rowTimes, rowPlus, stepTimes, stepPlus] of JITTER_HASHES) {
    expect(ORCHARD_GLSL).toContain(`hash(vec2(tree.x * ${rowTimes} + ${rowPlus}, tree.y * ${stepTimes} + ${stepPlus}))`);
  }
  const jitterHash = (k: 0 | 1, row: number, step: number) => {
    const [rowTimes, rowPlus, stepTimes, stepPlus] = JITTER_HASHES[k];
    return hash(row * rowTimes + rowPlus, step * stepTimes + stepPlus);
  };
  const { beyondFence, jitter } = COURSE_ORCHARD;
  const d = lane.direction;
  const n = { a: -d.s, s: d.a };
  const painted = new Set<string>();
  const reach = Math.ceil((ORCHARD.outer + Math.hypot(lane.start.a, lane.start.s)) / ORCHARD.rowSpacing);
  const steps = Math.ceil((ORCHARD.outer + Math.hypot(lane.start.a, lane.start.s)) / ORCHARD.treeSpacing);
  for (let row = -reach; row <= reach; row++) {
    for (let step = -steps; step <= steps; step++) {
      const across = (row + 0.5) * ORCHARD.rowSpacing;
      const along = (step + 0.5) * ORCHARD.treeSpacing;
      const a = lane.start.a + n.a * across + d.a * along + jitter * (2 * jitterHash(0, row, step) - 1);
      const s = lane.start.s + n.s * across + d.s * along + jitter * (2 * jitterHash(1, row, step) - 1);
      const r = Math.hypot(a, s);
      if (r >= beyondFence && r <= ORCHARD.outer) painted.add(`${row},${step}`);
    }
  }
  const outside = trees.filter((tree) => Math.hypot(tree.a, tree.s) >= beyondFence);
  const planted = new Set(
    outside.map((tree) => `${Math.round(tree.row / ORCHARD.rowSpacing - 0.5)},${Math.round(tree.along / ORCHARD.treeSpacing - 0.5)}`),
  );
  expect(outside.length).toBeGreaterThan(1000);
  // Every tree outside the fence has its shade.
  expect([...planted].filter((cell) => !painted.has(cell))).toEqual([]);
  // And no shade without its tree: the same cells exactly, the village's
  // own clearances and the ring's ends included.
  expect(painted.size).toBe(planted.size);
});

test("keeps the orchard clear of what the village has built and laid, its own trees, its lane, its headland, and the fence", () => {
  const footprint = getClearingFootprint(enclosure)!;
  const { beyondFence, footprintMargin, headland, keepClear, parkClear } = COURSE_ORCHARD;
  let inHeadland = 0;
  let farthest = 0;
  let nearestRow = Infinity;
  for (const tree of trees) {
    const outside = Math.max(
      footprint.a[0] - tree.a,
      tree.a - footprint.a[1],
      footprint.s[0] - tree.s,
      tree.s - footprint.s[1],
    );
    expect(Number.isFinite(outside)).toBe(true);
    const r = Math.hypot(tree.a, tree.s);
    if (r > COURSE_CLEARING_FENCE.radius - headland && r < beyondFence) inHeadland++;
    farthest = Math.max(farthest, r);
    nearestRow = Math.min(nearestRow, Math.abs(tree.row));
  }
  // Nearer the footprint than the rows' margin, and inside it, a tree's
  // bark keeps clear of everything built or laid, and its centre of the
  // course's trees.
  const { near, nearBark, nearOwn } = orchardClearance(village);
  expect(near).toBe(267);
  expect(nearBark).toBeGreaterThanOrEqual(keepClear);
  expect(nearOwn).toBeGreaterThanOrEqual(parkClear);
  expect(inHeadland).toBe(0);
  expect(farthest).toBeLessThanOrEqual(ORCHARD.outer);
  // No row on the lane: trunks stand at least 2.5 m off its edge.
  expect(nearestRow).toBeGreaterThanOrEqual(lane.width / 2 + 2.5);
  // Those inside the fence have trunks that stop a kart.
  expect(getCourseOrchardTrunks(trees)).toHaveLength(2762);
  // The rows past the margin are exactly as they were before the orchard
  // came in over the footprint.
  const far = trees.filter(
    (tree) =>
      Math.max(footprint.a[0] - tree.a, tree.a - footprint.a[1], footprint.s[0] - tree.s, tree.s - footprint.s[1]) >=
      footprintMargin,
  );
  expect(far).toHaveLength(3912);
  expect(sha(new Float64Array(far.flatMap((tree) => [tree.a, tree.s, tree.row, tree.along, tree.scale, tree.yaw, tree.kind, tree.mirror ? 1 : 0])))).toBe(
    "71117c5ab408ee4c",
  );
  // The course's own trees, and everything else of it, stand in the
  // footprint, so the margin clears them all; all but the field gate's
  // leaf, which hangs on the fence across the lane, where no row stands.
  const { frame } = getClearingFloor(enclosure);
  const { max, min } = enclosure.clearing!.footprint;
  const outside = village.objects.filter(({ transform: { position: { x, z } } }) => {
    const a = x * frame.sunward.x + z * frame.sunward.z;
    return a < footprint.a[0] - 1e-6 || a > footprint.a[1] + 1e-6 || x < min.x || x > max.x || z < min.z || z > max.z;
  });
  expect(outside.map(({ id }) => id)).toEqual(COURSE_CLEARING_GATE_DOOR.leaves.map(({ id }) => id));
});

for (const heading of [0, 90, 180, -90]) {
  test(`keeps the orchard clear of what the village has built, turned to heading ${heading}`, () => {
    const turned = { ...village, enclosure: { ...enclosure, placement: { ...enclosure.placement, heading } } };
    const { near, nearBark, nearOwn } = orchardClearance(turned);
    expect(near).toBeGreaterThan(100);
    expect(nearBark).toBeGreaterThanOrEqual(COURSE_ORCHARD.keepClear);
    expect(nearOwn).toBeGreaterThanOrEqual(COURSE_ORCHARD.parkClear);
  });
}

test("keeps the orchard's lookup to the footprint, however large a box", () => {
  const vast = { ...village.objects.find(({ id }) => id === "playground-sandpit")!, id: "vast" };
  const huge = { ...vast, visual: { ...vast.visual, scale: { x: 10_000, y: 0.1, z: 10_000 } } as typeof vast.visual };
  const started = performance.now();
  const covered = getCourseOrchardTrees(enclosure, [...village.objects, huge]);
  expect(performance.now() - started).toBeLessThan(2_000);
  // Nothing stands near the footprint under it; the rows past the margin do.
  expect(covered.length).toBe(trees.length - orchardClearance(village).near);
});

test("draws every tree as three crossed cards, a little over 25k triangles, each standing on the ground", () => {
  const cards = getCourseOrchardCards(enclosure, trees);
  expect(cards.indices.length / 3).toBe(trees.length * 6);
  expect(cards.indices.length / 3).toBeLessThan(26_000);
  // A card's foot stands on the ground beneath its tree: over the verge and
  // the footprint, the grass graded to the course's level.
  const { ground: groundAt } = getClearingGround(enclosure);
  const { up } = getClearingFloor(enclosure);
  const { foot, span } = appleTree;
  let off = 0;
  trees.forEach((tree, index) => {
    const base = groundAt(tree.a, tree.s);
    const u = up(tree.a, tree.s);
    const lift = -foot * span * tree.scale;
    // The card's first corner sits `lift` along the up from its base, half
    // its width along the card; its midpoint with the second corner is on
    // the trunk's line.
    const v = index * 3 * 4 * 3;
    const mid = [0, 1, 2].map((k) => (cards.positions[v + k]! + cards.positions[v + 3 + k]!) / 2);
    const expected = [base.x + u.x * lift, base.y + u.y * lift, base.z + u.z * lift];
    off = Math.max(off, ...mid.map((value, k) => Math.abs(value - expected[k]!)));
  });
  expect(off).toBeLessThan(1e-3);
  // Each triangle winds counter-clockwise seen from its vertex normal, the
  // engine's front face, so the cards' shader lights the side facing the
  // viewer; and colours stay within the 0-1 the engine clamps them to.
  let backward = 0;
  const p = (vertex: number) => [0, 1, 2].map((k) => cards.positions[vertex * 3 + k]!);
  for (let t = 0; t < cards.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => p(cards.indices[t + k]!));
    const u = b!.map((value, k) => value - a![k]!);
    const v = c!.map((value, k) => value - a![k]!);
    const facing = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const n = cards.indices[t]! * 3;
    if (facing[0]! * cards.normals[n]! + facing[1]! * cards.normals[n + 1]! + facing[2]! * cards.normals[n + 2]! <= 0) {
      backward++;
    }
  }
  expect(backward).toBe(0);
  expect(cards.colors.reduce((top, value) => Math.max(top, value), 0)).toBeLessThanOrEqual(1);
});

test("runs the lane from the village's back street, square out, through the gate", () => {
  // It leaves the footprint's south edge on the back street's line.
  expect(enclosure.clearing!.lane).toEqual({ x: 155.9, z: 70 });
  const at = lane.at(lane.toFence);
  expect(Math.hypot(at.a, at.s)).toBeCloseTo(COURSE_CLEARING_FENCE.radius, 9);
  expect(Math.hypot(lane.at(lane.toEdge).a, lane.at(lane.toEdge).s)).toBeCloseTo(CLEARING_RADIUS, 9);
  // Its strip follows the line from the footprint's edge to the clearing's.
  const strip = getCourseOrchardLane(enclosure)!;
  const { frame, radius } = getClearingFloor(enclosure);
  let farthest = 0;
  let widest = 0;
  let leaning = 1;
  for (let i = 0; i < strip.positions.length; i += 3) {
    const p = { x: strip.positions[i]!, y: 0, z: strip.positions[i + 2]! };
    const a = p.x * frame.sunward.x + p.z * frame.sunward.z;
    const s = radius * Math.asin((p.x * frame.spinward.x + p.z * frame.spinward.z) / radius);
    widest = Math.max(widest, Math.abs(a - lane.start.a));
    farthest = Math.max(farthest, lane.start.s - s);
    leaning = Math.min(leaning, strip.normals[i + 1]!);
  }
  expect(widest).toBeLessThan(lane.width / 2 + 0.06);
  expect(leaning).toBeGreaterThan(0.99);
  expect(farthest).toBeCloseTo(lane.toEdge, 1);
  // Past the clearing's edge the land paints it in the race's asphalt.
  ORCHARD_LANE_ASPHALT.forEach((value, k) => expect(value).toBeCloseTo(COURSE_ASPHALT_COLOR[k]! ** 2.2, 3));
  // The back street runs on flat to the footprint's edge, as wide as the
  // strip, which starts level with its top over the verge graded to meet it:
  // no step for a kart or the eye.
  const flat = village.objects.find((object) => object.id === "back-street-lane")!;
  const { halfExtents } = flat.collision as { halfExtents: { x: number; y: number; z: number } };
  expect(flat.transform.rotation).toEqual({ x: 0, y: 0, z: 0 });
  expect(flat.transform.position.y + halfExtents.y).toBeCloseTo(0, 9);
  expect(flat.transform.position.z + halfExtents.z).toBeCloseTo(70, 9);
  expect(halfExtents.x * 2).toBeCloseTo(lane.width, 9);
  expect(flat.transform.position.x).toBeCloseTo(lane.start.a, 9);
  expect(strip.positions[1]!).toBeCloseTo(0, 4);
  expect(strip.positions[4]!).toBeCloseTo(0, 4);
  // And exactly as wide: its worn edges wander only once it leaves the street.
  const edges = [0, 3]
    .map((i) => strip.positions[i]! * frame.sunward.x + strip.positions[i + 2]! * frame.sunward.z)
    .sort((p, q) => p - q);
  expect(edges[0]!).toBeCloseTo(flat.transform.position.x - halfExtents.x, 6);
  expect(edges[1]!).toBeCloseTo(flat.transform.position.x + halfExtents.x, 6);
  // It is cut into the yard, not laid over it: paving beneath a lane is
  // drawn over it from far up the lane.
  const span = (object: (typeof village.objects)[number], axis: "x" | "z") => {
    const half = (object.collision as { halfExtents: { x: number; z: number } }).halfExtents[axis];
    return [object.transform.position[axis] - half, object.transform.position[axis] + half] as const;
  };
  const under = village.objects.filter(
    (object) =>
      object !== flat &&
      object.category === "surface" &&
      object.collision?.shape === "box" &&
      (["x", "z"] as const).every((axis) => span(object, axis)[0] < span(flat, axis)[1] - 1e-6 && span(object, axis)[1] > span(flat, axis)[0] + 1e-6),
  );
  expect(under.map((object) => object.id)).toEqual([]);

  // The gate stands square across it, its middle on the fence's circle;
  // the steel fence comes to its timber posts in straight runs, and no
  // steel post or mesh stands in the lane or in the leaf's swing either way.
  const fence = getCourseClearingFence(enclosure)!;
  const half = COURSE_CLEARING_GATE.postSpacing / 2;
  expect(half - COURSE_CLEARING_GATE.post / 2).toBeGreaterThan(lane.width / 2);
  const gateFrame = (x: number, z: number) => {
    const a = x * frame.sunward.x + z * frame.sunward.z;
    const s = radius * Math.asin((x * frame.spinward.x + z * frame.spinward.z) / radius);
    const d = { a: a - at.a, s: s - at.s };
    // Across the lane, toward its hinge post on the left looking out, and
    // along it, out.
    return { u: -d.a * lane.direction.s + d.s * lane.direction.a, v: d.a * lane.direction.a + d.s * lane.direction.s };
  };
  // The leaf turns on its hinge post's inner side and sweeps its whole
  // length either way.
  const pivot = half - COURSE_CLEARING_GATE.post / 2 - 0.04;
  const reach = pivot * 2;
  const inTheWay = ({ u, v }: { u: number; v: number }) =>
    (Math.abs(u) < lane.width / 2 && Math.abs(v) < 10) || (u < pivot && Math.hypot(u - pivot, v) < reach + 0.05);
  const near = (geometry: { positions: number[] }) => {
    const points: { u: number; v: number }[] = [];
    for (let i = 0; i < geometry.positions.length; i += 3) {
      const point = gateFrame(geometry.positions[i]!, geometry.positions[i + 2]!);
      if (Math.hypot(point.u, point.v) < 20) points.push(point);
    }
    return points;
  };
  for (const geometry of [fence.panels, fence.posts]) {
    const points = near(geometry);
    expect(points.length).toBeGreaterThan(0);
    expect(points.filter(inTheWay)).toEqual([]);
  }
  // Each mesh panel near the gate meets another at each end, or a timber
  // post's middle, and none is longer than a run may be.
  const ends: { u: number; v: number }[][] = [];
  for (let quad = 0; quad < fence.panels.positions.length / 12; quad++) {
    const corner = (k: number) => gateFrame(fence.panels.positions[quad * 12 + k * 3]!, fence.panels.positions[quad * 12 + k * 3 + 2]!);
    const panel = [corner(0), corner(1)];
    if (panel.some((end) => Math.hypot(end.u, end.v) < 12)) ends.push(panel);
  }
  const posts = [{ u: -half, v: 0 }, { u: half, v: 0 }];
  for (const panel of ends) {
    expect(Math.hypot(panel[1]!.u - panel[0]!.u, panel[1]!.v - panel[0]!.v)).toBeLessThan(COURSE_CLEARING_FENCE.gateRun + 1e-6);
    for (const end of panel) {
      const meets = (point: { u: number; v: number }) => Math.hypot(point.u - end.u, point.v - end.v) < 0.02;
      const others = ends.filter((other) => other !== panel && other.some(meets)).length;
      if (posts.some(meets)) expect(others).toBe(0);
      else if (Math.hypot(end.u, end.v) < 11) expect(others).toBe(1);
    }
  }
  for (const post of posts) expect(ends.filter((panel) => panel.some((end) => Math.hypot(post.u - end.u, post.v - end.v) < 0.02))).toHaveLength(1);
  expect(fence.gate!.indices.length).toBeGreaterThan(0);
  // Every mesh panel, all the way round, has a solid behind its middle:
  // no panel is only drawn.
  const dot = (p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }) => p.x * q.x + p.y * q.y + p.z * q.z;
  const open: number[] = [];
  for (let quad = 0; quad < fence.panels.positions.length / 12; quad++) {
    const at = (k: number, axis: number) => fence.panels.positions[quad * 12 + k * 3 + axis]!;
    const middle = { x: (at(0, 0) + at(1, 0)) / 2, y: (at(0, 1) + at(1, 1)) / 2, z: (at(0, 2) + at(1, 2)) / 2 };
    const behind = fence.colliders.some((piece) => {
      const from = { x: middle.x - piece.center.x, y: middle.y - piece.center.y, z: middle.z - piece.center.z };
      return Math.abs(dot(from, piece.right)) < piece.halfExtents.x + 1e-3 && Math.abs(dot(from, piece.forward)) < 0.1;
    });
    if (!behind) open.push(quad);
  }
  expect(open).toEqual([]);
  // Away from the gate the fence's colliders are a park's; beside it they
  // follow the mesh, and one closes the shut gate from post to post.
  const park = { ...enclosure, clearing: { footprint: enclosure.clearing!.footprint } };
  const key = (piece: object) => JSON.stringify(piece);
  const parkColliders = getCourseClearingFence(park)!.colliders;
  const kept = new Set(fence.colliders.map(key));
  const away = parkColliders.filter((piece) => Math.hypot(gateFrame(piece.center.x, piece.center.z).u, gateFrame(piece.center.x, piece.center.z).v) > 12);
  expect(away.length).toBeGreaterThan(parkColliders.length - 10);
  expect(away.filter((piece) => !kept.has(key(piece)))).toEqual([]);
  const across = fence.colliders.filter((piece) => Math.hypot(gateFrame(piece.center.x, piece.center.z).u, gateFrame(piece.center.x, piece.center.z).v) < 0.1);
  expect(across).toHaveLength(1);
  expect(across[0]!.halfExtents.x).toBeCloseTo(half, 2);
});

test("Longeron Crossing hangs its field gate as a pair of doors square across the lane where the drawn gate stood, and the fence's solids meet its timber posts", () => {
  const leaves = getCourseClearingGateLeaves(enclosure);
  const gates = COURSE_CLEARING_GATE_DOOR.leaves.map(({ id }) => village.objects.find((object) => object.id === id)!);
  // The last two objects, west leaf then east.
  expect(village.objects.slice(-2)).toEqual(gates);
  const crossing = lane.at(lane.toFence);
  const plumb = getClearingFloor(enclosure).up(crossing.a, crossing.s);
  const frameAxes = getClearingFloor(enclosure).frame;
  const middle = getClearingFloor(enclosure).floor(crossing.a, crossing.s);
  const dot = (p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }) => p.x * q.x + p.y * q.y + p.z * q.z;
  const out = { x: lane.direction.a * frameAxes.sunward.x + lane.direction.s * frameAxes.spinward.x, y: 0, z: lane.direction.a * frameAxes.sunward.z + lane.direction.s * frameAxes.spinward.z };
  const hung = getCourseClearingFence(enclosure, village.objects)!;
  const half = 1.795 / 2;
  gates.forEach((gate, index) => {
    const leaf = leaves[index]!;
    const side = COURSE_CLEARING_GATE_DOOR.leaves[index]!.side;
    expect(gate.door).toEqual({ hinge: side > 0 ? "right" : "left", opens: "front", stop: 90, type: COURSE_CLEARING_GATE_DOOR.type });
    expect(gate.visual).toEqual({ material: "timber", scale: { x: 1.795, y: 1.14, z: 0.1 }, shape: "box" });
    // Where the habitat stands it, worked out by the generator.
    for (const axis of ["x", "y", "z"] as const) {
      expect(gate.transform.position[axis]).toBeCloseTo(leaf.position[axis], 5);
      expect(gate.transform.rotation[axis]).toBeCloseTo(leaf.rotation[axis], 5);
    }
    // Local +x runs east, toward the falls; its front, local +z, faces out
    // along the lane, square across it; its hinge line leans from the
    // floor's plumb by its lean, its top toward its own post.
    const right = rotateByEulerAngles(gate.transform.rotation, { x: 1, y: 0, z: 0 });
    const hinge = rotateByEulerAngles(gate.transform.rotation, { x: 0, y: 1, z: 0 });
    const front = rotateByEulerAngles(gate.transform.rotation, { x: 0, y: 0, z: 1 });
    expect(right.x).toBeGreaterThan(0.6);
    expect(dot(front, out)).toBeGreaterThan(0.999);
    expect((Math.acos(dot(hinge, plumb)) * 180) / Math.PI).toBeCloseTo(COURSE_CLEARING_GATE_DOOR.lean, 3);
    expect(dot(plumb, right)).toBeCloseTo(-side * Math.sin((COURSE_CLEARING_GATE_DOOR.lean * Math.PI) / 180), 4);
    // Its meeting end on the lane's middle, 1.5 cm from it; its hinge end
    // 4 cm clear of its post's face.
    const centre = dot({ x: gate.transform.position.x - middle.x, y: gate.transform.position.y - middle.y, z: gate.transform.position.z - middle.z }, right);
    // (Read along its leaned axis, within a centimetre.)
    expect(Math.abs(centre + side * half - side * (COURSE_CLEARING_GATE.postSpacing / 2 - COURSE_CLEARING_GATE.post / 2 - 0.04))).toBeLessThan(0.01);
    expect(Math.abs(Math.abs(centre) - half - COURSE_CLEARING_GATE_DOOR.gap / 2)).toBeLessThan(0.01);
    // Drawn apart, inside its door's box.
    const drawn = hung.gateLeaves.find(({ id }) => id === gate.id)!.geometry;
    for (let i = 0; i < drawn.positions.length; i += 3) {
      const d = {
        x: drawn.positions[i]! - gate.transform.position.x,
        y: drawn.positions[i + 1]! - gate.transform.position.y,
        z: drawn.positions[i + 2]! - gate.transform.position.z,
      };
      // The box leans with its hinge; the timber is drawn plumb, so its
      // corners stand within a centimetre of it.
      expect(Math.abs(dot(d, right))).toBeLessThan(half + 0.01);
      expect(Math.abs(dot(d, hinge))).toBeLessThan(0.57 + 0.02);
      expect(Math.abs(dot(d, front))).toBeLessThan(0.0525 + 1e-6);
    }
  });

  // An older revision, without the doors, keeps the pair drawn shut, closed
  // by one solid from post to post.
  const older = getCourseClearingFence(enclosure, village.objects.filter((object) => !gates.includes(object)))!;
  expect(older).toEqual(getCourseClearingFence(enclosure));
  expect(older.gateLeaves).toEqual([]);
  expect(older.gatePosts).toEqual([]);
  // Hung, both leaves are drawn apart, the same timber.
  expect(hung.gate!.indices.length + hung.gateLeaves.reduce((sum, { geometry }) => sum + geometry.indices.length, 0)).toBe(
    older.gate!.indices.length,
  );
  // Its two posts are solid, where they are drawn, 3.9 m apart, square
  // across the lane either side of its middle.
  expect(hung.gatePosts).toHaveLength(2);
  const [one, two] = hung.gatePosts.map((post) => post.center);
  expect(Math.hypot(one!.x - two!.x, one!.y - two!.y, one!.z - two!.z)).toBeCloseTo(COURSE_CLEARING_GATE.postSpacing, 6);
  expect(Math.abs((one!.x - two!.x) * out.x + (one!.z - two!.z) * out.z)).toBeLessThan(1e-6);
  // The fence's colliders are the shut gate's, but for its solid across.
  const key = (piece: object) => JSON.stringify(piece);
  const kept = new Set(hung.colliders.map(key));
  const gone = older.colliders.filter((piece) => !kept.has(key(piece)));
  expect(hung.colliders).toHaveLength(older.colliders.length - 1);
  expect(gone).toHaveLength(1);
  expect(Math.hypot(gone[0]!.center.x - middle.x, gone[0]!.center.z - middle.z)).toBeLessThan(0.05);
  // No steel solid reaches in between the posts.
  const reach = COURSE_CLEARING_GATE.postSpacing / 2 - COURSE_CLEARING_GATE.post / 2;
  for (const piece of hung.colliders) {
    // The nearest point of its centre line, across the floor, to the
    // gate's middle.
    const toMiddle = { x: middle.x - piece.center.x, z: middle.z - piece.center.z };
    const along = Math.max(-piece.halfExtents.x, Math.min(piece.halfExtents.x, toMiddle.x * piece.right.x + toMiddle.z * piece.right.z));
    const nearest = Math.hypot(toMiddle.x - piece.right.x * along, toMiddle.z - piece.right.z * along);
    expect(nearest).toBeGreaterThan(reach - 0.02);
  }
});

test("the lane drives as asphalt from the village's edge out through the gate to the clearing's edge, lawn either side", () => {
  const ground = getCourseClearingGround(enclosure, village.objects)!;
  const graded = getClearingGround(enclosure);
  // The clearing piece a kart standing at (a, s) on the ground drives on.
  const under = (a: number, s: number) => {
    const point = graded.ground(a, s);
    return ground.pieces.find((piece) => {
      const d = { x: point.x - piece.center.x, y: point.y - piece.center.y, z: point.z - piece.center.z };
      const along = (axis: { x: number; y: number; z: number }) => d.x * axis.x + d.y * axis.y + d.z * axis.z;
      return (
        Math.abs(along(piece.right)) <= piece.halfExtents.x + 1e-6 &&
        Math.abs(along(piece.forward)) <= piece.halfExtents.z + 1e-6 &&
        Math.abs(along(piece.up) - piece.halfExtents.y) < 0.02
      );
    });
  };
  const marketLane = village.objects.find((object) => object.id === "lane-east-1")!.collision!;
  expect(COURSE_CLEARING_LANE_SURFACE).toEqual({
    friction: marketLane.friction,
    restitution: marketLane.restitution,
    surfaceMaterial: marketLane.surfaceMaterial,
  });
  let asphalt = 0;
  for (let t = 0.05; t < lane.toEdge - 0.3; t += 0.5) {
    const at = lane.at(t);
    for (const across of [-1.45, 0, 1.45]) {
      const piece = under(at.a + across, at.s);
      expect(piece, `${t} m out, ${across} m across`).toBeDefined();
      expect(getCourseClearingPieceSurface(piece!), `${t} m out, ${across} m across`).toBe(COURSE_CLEARING_LANE_SURFACE);
      asphalt++;
    }
    // Lawn either side, up to where the clearing's curved edge cuts in.
    for (const across of t < lane.toEdge - 2 ? [-1.6, 1.6] : []) {
      expect(getCourseClearingPieceSurface(under(at.a + across, at.s)!)).toBe(COURSE_CLEARING_SURFACE);
    }
  }
  expect(asphalt).toBeGreaterThan(3 * 160);
  // A park's clearing has no lane.
  const park = getCourseClearingGround(FALLS_VIEW_PARK_DOCUMENT.enclosure, FALLS_VIEW_PARK_DOCUMENT.objects)!;
  expect(park.pieces.some((piece) => piece.lane)).toBe(false);
});

test("validates a lane: a village's only, on a footprint edge clear of its corners", () => {
  const withClearing = (clearing: object) => ({
    ...structuredClone(village),
    enclosure: { ...village.enclosure, clearing: { ...village.enclosure.clearing!, ...clearing } },
  });
  expect(courseDocumentSchema.safeParse(withClearing({})).success).toBe(true);
  expect(courseDocumentSchema.safeParse(withClearing({ lane: { x: -31.6, z: 30 } })).success).toBe(true);
  expect(courseDocumentSchema.safeParse(withClearing({ setting: "park" })).success).toBe(false);
  expect(courseDocumentSchema.safeParse(withClearing({ lane: { x: 155.9, z: 60 } })).success).toBe(false);
  expect(courseDocumentSchema.safeParse(withClearing({ lane: { x: 168, z: 70 } })).success).toBe(false);
  expect(courseDocumentSchema.safeParse(withClearing({ lane: undefined })).success).toBe(true);
});

// Pinned from before the orchard: a park's light and its trees beyond the
// clearing stay exactly as they were.
const PARKS = [
  {
    atlas: "8f95e2ad979383a2",
    document: FALLS_VIEW_PARK_DOCUMENT,
    fill: { b: 0.0026000085625121527, g: 0.0028870681736467146, r: 0.0030178731872851387 },
    trees: { count: 2376, hash: "98487239507f3f0d" },
  },
  {
    atlas: "6156ae0f66509c0e",
    document: ROUGH_COURSE_DOCUMENT,
    fill: { b: 0.13541319661346096, g: 0.14954901022201197, r: 0.15147540664392425 },
    trees: { count: 2814, hash: "e1e9e7dd39b4b3c3" },
  },
];

test("leaves a park's light and trees exactly as they were", () => {
  for (const park of PARKS) {
    const parkEnclosure = park.document.enclosure;
    expect(getCourseOrchardTrees(parkEnclosure, park.document.objects)).toEqual([]);
    expect(getCourseOrchardLane(parkEnclosure)).toBeNull();
    const light = getHabitatLight(parkEnclosure);
    expect(sha(light.atlasPixels())).toBe(park.atlas);
    expect(light.fill).toEqual(park.fill);
    const frame = getEnclosureFrame(parkEnclosure);
    const { radius, valleyCount } = frame.definition;
    const spacing = 360 / valleyCount;
    const { axial, azimuth } = parkEnclosure.placement;
    const valley = Math.round(azimuth / spacing);
    const seed = (((valley % valleyCount) + valleyCount) % valleyCount) + 1;
    const clearing = { across: (azimuth - valley * spacing) * (Math.PI / 180) * radius, axial };
    const halfWidth = (spacing / 4) * (Math.PI / 180) * radius;
    const instances = createTreeInstances(clearing, seed, halfWidth);
    expect(instances.length / 8).toBe(park.trees.count);
    expect(sha(instances)).toBe(park.trees.hash);
  }
});

test("a shell shader carries only its courses' clearings", async () => {
  // The enclosure view imports its tree images, which a node spec cannot
  // load: stand them in before importing it.
  const extensions = (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions;
  for (const extension of [".jpg", ".png"]) {
    extensions[extension] = (module) => (module.exports = { __esModule: true, default: { src: "" } });
  }
  const { getEnclosureShellPS } = await import("../src/game/enclosure/enclosure-view");
  const MAIN = "void main(void) {";
  // A park with no other course: its own clearing, once, and nothing of
  // the orchard or another course.
  const park = getEnclosureShellPS("park", null);
  expect(park.split(MAIN)).toHaveLength(2);
  expect(park.split("parkClearing(")).toHaveLength(3);
  expect(park).not.toContain("orchard(");
  expect(park).not.toContain("otherOffset");
  expect(park).not.toContain("#define OTHER_COURSE");
  // A village alone paints its orchard in place of the park's clearing.
  const village = getEnclosureShellPS("village", null);
  expect(village).toContain("albedo = orchard(albedo, offset, pixel, l.road, uLane, uLaneRoad);");
  expect(village).not.toContain("parkClearing(");
  expect(village).not.toContain("#define OTHER_COURSE");
  for (const own of ["park", "village"] as const) {
    for (const other of ["park", "village"] as const) {
      const seen = getEnclosureShellPS(own, other);
      // The other course adds its ground (OTHER_COURSE), its clearing's
      // paint, and its lane for a village.
      expect(seen).toContain("#define OTHER_COURSE");
      expect(seen.includes("uOtherLane"), `${own} seeing a ${other}`).toBe(other === "village");
      expect(seen).toContain(
        other === "park"
          ? "albedo = parkClearing(albedo, otherOffset, pixel, l, q, seed);"
          : "albedo = orchard(albedo, otherOffset, pixel, l.road, uOtherLane, uOtherLaneRoad);",
      );
    }
  }
});

test("keeps an orchard worked out once for an equal course, and afresh for a changed one", () => {
  const warm = getCourseOrchard(enclosure, village.objects);
  const ahead = { cards: warm.cards(), shade: warm.shade(), trees: warm.trees() };
  expect(ahead.trees).toEqual(trees);
  expect(ahead.shade).toEqual(getCourseOrchardShade(enclosure, trees));
  expect(ahead.cards).toEqual(getCourseOrchardCards(enclosure, trees));
  // The race's copy of the course, equal in content, finds the same.
  const copy = structuredClone(village);
  const race = getCourseOrchard(copy.enclosure, copy.objects);
  expect(race.trees()).toBe(ahead.trees);
  expect(race.shade()).toBe(ahead.shade);
  expect(race.cards()).toBe(ahead.cards);
  // A course changed anywhere is worked out again.
  const moved = structuredClone(village);
  moved.objects[0]!.transform.position.x += 1;
  expect(getCourseOrchard(moved.enclosure, moved.objects).trees()).not.toBe(ahead.trees);
});

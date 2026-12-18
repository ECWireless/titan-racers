import { createHash } from "node:crypto";
import Module from "node:module";

import { expect, test } from "@playwright/test";

import {
  COURSE_CLEARING_FENCE,
  COURSE_CLEARING_GATE,
  getClearingFloor,
  getClearingFootprint,
  getClearingGround,
  getCourseClearingFence,
  getCourseClearingLane,
} from "../src/game/course/course-clearing";
import {
  courseDocumentSchema,
  FALLS_VIEW_PARK_DOCUMENT,
  LONGERON_CROSSING_DOCUMENT,
  ROUGH_COURSE_DOCUMENT,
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
import { CLEARING_RADIUS, ORCHARD, ORCHARD_LANE_ASPHALT } from "../src/game/enclosure/habitat-land";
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
  // footprint, so the margin clears them all.
  const { frame } = getClearingFloor(enclosure);
  const { max, min } = enclosure.clearing!.footprint;
  const outside = village.objects.filter(({ transform: { position: { x, z } } }) => {
    const a = x * frame.sunward.x + z * frame.sunward.z;
    return a < footprint.a[0] - 1e-6 || a > footprint.a[1] + 1e-6 || x < min.x || x > max.x || z < min.z || z > max.z;
  });
  expect(outside.map(({ id }) => id)).toEqual([]);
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

  // The gate stands across it: no mesh panel or steel post within its
  // posts, which stand either side of the lane.
  const fence = getCourseClearingFence(enclosure)!;
  const crossing = Math.atan2(at.s, at.a);
  const half = COURSE_CLEARING_GATE.postSpacing / 2;
  expect(half - COURSE_CLEARING_GATE.post / 2).toBeGreaterThan(lane.width / 2);
  const angleOf = (x: number, z: number) => {
    const a = x * frame.sunward.x + z * frame.sunward.z;
    const s = radius * Math.asin((x * frame.spinward.x + z * frame.spinward.z) / radius);
    return Math.atan2(s, a);
  };
  // A steel post just outside may stand within the gate's own post. Points
  // up a post lean in toward the axis, so their angle about it reads a few
  // centimetres in.
  for (const [geometry, clear] of [[fence.panels, half], [fence.posts, half - COURSE_CLEARING_FENCE.post / 2]] as const) {
    let closest = Infinity;
    for (let i = 0; i < geometry.positions.length; i += 3) {
      const offset = (angleOf(geometry.positions[i]!, geometry.positions[i + 2]!) - crossing) * COURSE_CLEARING_FENCE.radius;
      closest = Math.min(closest, Math.abs(offset));
    }
    expect(closest).toBeGreaterThan(clear - 0.05);
  }
  expect(fence.gate!.indices.length).toBeGreaterThan(0);
  // The fence's colliders are as they were: whole, across the gate too.
  const park = { ...enclosure, clearing: { footprint: enclosure.clearing!.footprint } };
  expect(fence.colliders).toEqual(getCourseClearingFence(park)!.colliders);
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

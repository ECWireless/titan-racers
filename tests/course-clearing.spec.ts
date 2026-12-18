import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import {
  COURSE_CLEARING_FENCE,
  COURSE_CLEARING_GROUND,
  COURSE_CLEARING_VERGE,
  COURSE_VILLAGE_GRASS_SINK,
  getClearingFloor,
  getClearingFootprint,
  getClearingGround,
  getCourseClearingFence,
  getCourseClearingGround,
} from "../src/game/course/course-clearing";
import {
  FALLS_VIEW_PARK_DOCUMENT,
  LONGERON_CROSSING_DOCUMENT,
  parseCourseDocument,
  ROUGH_COURSE_DOCUMENT,
} from "../src/game/course/course-document";
import { CLEARING_RADIUS } from "../src/game/enclosure/habitat-land";
import { getEnclosureFrame, type Vector3 } from "../src/game/enclosure/island-three";

const enclosure = FALLS_VIEW_PARK_DOCUMENT.enclosure;
const ground = getCourseClearingGround(enclosure, FALLS_VIEW_PARK_DOCUMENT.objects)!;
const frame = getEnclosureFrame(enclosure);
const { radius } = frame.definition;
const { axial, azimuth } = enclosure.placement;
const footprint = enclosure.clearing!.footprint;

const sub = (a: Vector3, b: Vector3) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z;
const along = (p: Vector3, axis: Vector3, s: number) => ({
  x: p.x + axis.x * s,
  y: p.y + axis.y * s,
  z: p.z + axis.z * s,
});
const axisOrigin = frame.point(axial, azimuth, 0);
const sunward = sub(frame.point(axial + 1, azimuth, 0), axisOrigin);
const fromAxis = (p: Vector3) => {
  const offset = sub(p, axisOrigin);
  const radial = sub(offset, along({ x: 0, y: 0, z: 0 }, sunward, dot(offset, sunward)));
  return Math.sqrt(dot(radial, radial));
};
const floor = (a: number, s: number) =>
  frame.point(axial + a, azimuth + ((s / radius) * 180) / Math.PI, radius);
const inFootprint = (p: Vector3, margin = 0) =>
  p.x > footprint.min.x + margin &&
  p.x < footprint.max.x - margin &&
  p.z > footprint.min.z + margin &&
  p.z < footprint.max.z - margin;
// A chord across a strip stands at most its sagitta off the floor.
const SAGITTA = COURSE_CLEARING_GROUND.stripWidth ** 2 / (8 * radius);
const tops = ground.pieces.map((piece) => along(piece.center, piece.up, piece.halfExtents.y));

test("leaves courses without a clearing as they were", () => {
  expect(getCourseClearingGround(ROUGH_COURSE_DOCUMENT.enclosure, ROUGH_COURSE_DOCUMENT.objects)).toBeNull();
  expect(getCourseClearingFence(ROUGH_COURSE_DOCUMENT.enclosure)).toBeNull();
});

test("draws the clearing on the habitat floor, facing the axis, out to its edge", () => {
  for (let i = 0; i < ground.positions.length; i += 3) {
    const p = { x: ground.positions[i]!, y: ground.positions[i + 1]!, z: ground.positions[i + 2]! };
    expect(Math.abs(fromAxis(p) - radius)).toBeLessThan(1e-6);
    const across = radius * Math.asin(dot(sub(p, axisOrigin), frame.outward(azimuth + 90)) / radius);
    expect(Math.hypot(dot(p, sunward), across)).toBeLessThan(CLEARING_RADIUS + 1e-6);
    expect(inFootprint(p, 1e-6)).toBe(false);
  }
  for (let i = 0; i < ground.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => {
      const v = ground.indices[i + k]! * 3;
      return { x: ground.positions[v]!, y: ground.positions[v + 1]!, z: ground.positions[v + 2]! };
    });
    const ab = sub(b!, a!);
    const ac = sub(c!, a!);
    const normal = { x: ab.y * ac.z - ab.z * ac.y, y: ab.z * ac.x - ab.x * ac.z, z: ab.x * ac.y - ab.y * ac.x };
    if (dot(normal, normal) < 1e-12) continue;
    expect(dot(normal, sub(axisOrigin, a!))).toBeGreaterThan(0);
  }
});

test("lays slabs whose tops are chords of the floor, within its pieces' limits", () => {
  for (const [index, piece] of ground.pieces.entries()) {
    const { forward, halfExtents, right } = piece;
    expect(2 * halfExtents.x).toBeLessThanOrEqual(COURSE_CLEARING_GROUND.pieceLength + 1e-6);
    expect(2 * halfExtents.z).toBeLessThanOrEqual(COURSE_CLEARING_GROUND.stripWidth + 1e-6);
    for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const corner = along(along(tops[index]!, right, x! * halfExtents.x), forward, z! * halfExtents.z);
      expect(Math.abs(fromAxis(corner) - radius)).toBeLessThan(1e-6);
      expect(inFootprint(corner, 1e-6)).toBe(false);
    }
    expect(radius - fromAxis(tops[index]!)).toBeLessThan(SAGITTA);
  }
});

test("supports the floor everywhere in the clearing outside the park", () => {
  for (let a = -CLEARING_RADIUS; a <= CLEARING_RADIUS; a += 2.5) {
    for (let s = -CLEARING_RADIUS; s <= CLEARING_RADIUS; s += 2.5) {
      if (Math.hypot(a, s) > CLEARING_RADIUS - 5) continue;
      const point = floor(a, s);
      if (inFootprint(point, -0.01)) continue;
      const supported = ground.pieces.some((piece, index) => {
        const offset = sub(point, tops[index]!);
        return (
          Math.abs(dot(offset, piece.right)) <= piece.halfExtents.x + 1e-6 &&
          Math.abs(dot(offset, piece.forward)) <= piece.halfExtents.z + 1e-6 &&
          Math.abs(dot(offset, piece.up)) < SAGITTA
        );
      });
      expect(supported, `floor at a=${a}, s=${s}`).toBe(true);
    }
  }
});

test("closes the clearing with a fence standing on the floor", () => {
  const fence = getCourseClearingFence(enclosure)!;
  const { colliders, panels } = fence;
  const corner = (
    piece: (typeof colliders)[number],
    x: number,
    y: number,
    z: number,
  ) =>
    along(
      along(along(piece.center, piece.right, x * piece.halfExtents.x), piece.up, y * piece.halfExtents.y),
      piece.forward,
      z * piece.halfExtents.z,
    );
  const local = (piece: (typeof colliders)[number], point: Vector3) => {
    const offset = sub(point, piece.center);
    return [dot(offset, piece.right), dot(offset, piece.up), dot(offset, piece.forward)];
  };
  // Each collider stands on the floor from end to end, and meets the next
  // one along its centreline, so no gap opens between them.
  colliders.forEach((piece, index) => {
    for (const x of [-1, 1]) {
      expect(Math.abs(fromAxis(corner(piece, x, -1, 0)) - radius)).toBeLessThan(1e-6);
    }
    const next = colliders[(index + 1) % colliders.length]!;
    const gap = sub(corner(piece, 1, -1, 0), corner(next, -1, -1, 0));
    expect(Math.sqrt(dot(gap, gap))).toBeLessThan(1e-6);
  });
  // Every mesh panel lies within a collider.
  for (let quad = 0; quad < panels.positions.length / 12; quad++) {
    const points = [0, 1, 2, 3].map((k) => {
      const v = quad * 12 + k * 3;
      return { x: panels.positions[v]!, y: panels.positions[v + 1]!, z: panels.positions[v + 2]! };
    });
    const holder = colliders[Math.floor(quad / COURSE_CLEARING_FENCE.colliderPanels)]!;
    for (const point of points) {
      const [x, y, z] = local(holder, point);
      expect(Math.abs(x!)).toBeLessThanOrEqual(holder.halfExtents.x + 1e-6);
      expect(Math.abs(y!)).toBeLessThanOrEqual(holder.halfExtents.y + 1e-6);
      expect(Math.abs(z!)).toBeLessThanOrEqual(holder.halfExtents.z);
    }
  }
  // The fence stands clear of the park.
  for (const x of [footprint.min.x, footprint.max.x]) {
    for (const z of [footprint.min.z, footprint.max.z]) {
      expect(Math.hypot(x, z)).toBeLessThan(COURSE_CLEARING_FENCE.radius - 10);
    }
  }
});

test("leaves Falls View Park's clearing exactly as it was", () => {
  // Pinned from before a village's grass came in over its footprint.
  const sha = (data: ArrayBufferView) =>
    createHash("sha256").update(Buffer.from(data.buffer, data.byteOffset, data.byteLength)).digest("hex").slice(0, 16);
  const pieces = ground.pieces.flatMap((piece) =>
    [piece.center, piece.forward, piece.halfExtents, piece.right, piece.up].flatMap(({ x, y, z }) => [x, y, z]),
  );
  expect(ground.pieces).toHaveLength(678);
  expect(ground.pieces.some((piece) => piece.inFootprint)).toBe(false);
  expect(sha(new Float64Array(ground.positions))).toBe("918e09c5f499f0d5");
  expect(sha(new Uint32Array(ground.indices))).toBe("b7892812d3948ac4");
  expect(sha(new Float64Array(ground.normals))).toBe("957fd863af782cf9");
  expect(sha(new Float64Array(ground.uvs))).toBe("3d9f21c010e199b7");
  expect(sha(new Float64Array(pieces))).toBe("57ca2bacfab50b7f");
});

type CourseObject = (typeof LONGERON_CROSSING_DOCUMENT.objects)[number];

/**
 * The tops of a course's drivable colliders over (x, z): what a kart stands
 * on there (boxes turned only about up, by their colliders, not visuals).
 */
function drivableAt(objects: readonly CourseObject[], x: number, z: number) {
  const tops: number[] = [];
  for (const object of objects) {
    const collision = object.collision;
    if (collision?.role !== "drivable-surface" || collision.shape !== "box") continue;
    const { position, rotation } = object.transform;
    if (rotation.x !== 0 || rotation.z !== 0) continue;
    if (Object.values(collision.offset.rotation).some((angle) => angle !== 0)) continue;
    const turn = (rotation.y * Math.PI) / 180;
    const { x: ox, y: oy, z: oz } = collision.offset.position;
    const dx = x - (position.x + ox * Math.cos(turn) + oz * Math.sin(turn));
    const dz = z - (position.z - ox * Math.sin(turn) + oz * Math.cos(turn));
    const lx = dx * Math.cos(turn) - dz * Math.sin(turn);
    const lz = dx * Math.sin(turn) + dz * Math.cos(turn);
    if (Math.abs(lx) <= collision.halfExtents.x + 1e-6 && Math.abs(lz) <= collision.halfExtents.z + 1e-6) {
      tops.push(position.y + oy + collision.halfExtents.y);
    }
  }
  return tops;
}

/** A village's grass slabs inside its footprint, as plan rectangles (course coordinates). */
function villageGrass(ground: NonNullable<ReturnType<typeof getCourseClearingGround>>) {
  return ground.pieces
    .filter((piece) => piece.inFootprint)
    .map((piece) => ({
      x: [piece.center.x - piece.halfExtents.x, piece.center.x + piece.halfExtents.x] as const,
      z: [piece.center.z - piece.halfExtents.z, piece.center.z + piece.halfExtents.z] as const,
    }));
}
const onAny = (rects: ReturnType<typeof villageGrass>, x: number, z: number, margin = 0) =>
  rects.some((rect) => x >= rect.x[0] - margin && x <= rect.x[1] + margin && z >= rect.z[0] - margin && z <= rect.z[1] + margin);

/** Longeron Crossing turned to another heading square to the axis, its course as it is. */
const turned = (heading: number) => ({
  ...LONGERON_CROSSING_DOCUMENT,
  enclosure: { ...LONGERON_CROSSING_DOCUMENT.enclosure, placement: { ...LONGERON_CROSSING_DOCUMENT.enclosure.placement, heading } },
});

for (const heading of [-90, 0, 90, 180]) {
  test(`lays a village's grass over its footprint just below its paving, wherever the course leaves the ground open (heading ${heading})`, () => {
    const village = turned(heading);
    const graded = getCourseClearingGround(village.enclosure, village.objects)!;
    const { max, min } = village.enclosure.clearing!.footprint;
    const tolerance = 1e-6;
    const inside = graded.pieces.filter((piece) => piece.inFootprint);
    expect(inside.length).toBeGreaterThan(0);
    for (const piece of inside) {
      // Level and square to the axes, its top just below the paving.
      expect(piece.up).toEqual({ x: 0, y: 1, z: 0 });
      expect(piece.right).toEqual({ x: 1, y: 0, z: 0 });
      expect(piece.center.y + piece.halfExtents.y).toBeCloseTo(-COURSE_VILLAGE_GRASS_SINK, 9);
      expect(2 * Math.max(piece.halfExtents.x, piece.halfExtents.z)).toBeLessThanOrEqual(COURSE_CLEARING_GROUND.pieceLength + tolerance);
    }
    const rects = villageGrass(graded);
    // Inside the footprint, and never over ground sunk below it (the
    // playground's sandpit).
    for (const rect of rects) {
      expect(rect.x[0]).toBeGreaterThanOrEqual(min.x - 1e-3);
      expect(rect.x[1]).toBeLessThanOrEqual(max.x + 1e-3);
      expect(rect.z[0]).toBeGreaterThanOrEqual(min.z - 1e-3);
      expect(rect.z[1]).toBeLessThanOrEqual(max.z + 1e-3);
      for (const x of [rect.x[0] + 0.01, (rect.x[0] + rect.x[1]) / 2, rect.x[1] - 0.01]) {
        for (const z of [rect.z[0] + 0.01, (rect.z[0] + rect.z[1]) / 2, rect.z[1] - 0.01]) {
          const below = drivableAt(village.objects, x, z).filter((top) => top < -COURSE_VILLAGE_GRASS_SINK - 1e-4 && top > -0.5);
          expect(below, `under the grass at ${x}, ${z}`).toEqual([]);
        }
      }
    }
    // Every metre of the footprint is carried, by the course's own ground or
    // by the grass: no hole to see through or fall into.
    let grass = 0;
    for (let x = min.x + 0.5; x < max.x; x += 1) {
      for (let z = min.z + 0.5; z < max.z; z += 1) {
        const onGrass = onAny(rects, x, z);
        const onGround = drivableAt(village.objects, x, z).some((top) => top > -0.5 && top <= 0.01);
        expect(onGrass || onGround, `carried at ${x}, ${z}`).toBe(true);
        if (onGrass && !onGround) grass++;
      }
    }
    expect(grass).toBeGreaterThan(5_000);
    // Its mesh lies on the slabs' tops, each triangle over a slab.
    const inPlan = (x: number, z: number) => x > min.x + tolerance && x < max.x - tolerance && z > min.z + tolerance && z < max.z - tolerance;
    for (let i = 0; i < graded.positions.length; i += 3) {
      const [x, y, z] = [graded.positions[i]!, graded.positions[i + 1]!, graded.positions[i + 2]!];
      if (inPlan(x, z)) expect(y).toBeCloseTo(-COURSE_VILLAGE_GRASS_SINK, 9);
    }
    for (let t = 0; t < graded.indices.length; t += 3) {
      const corners = [0, 1, 2].map((k) => graded.indices[t + k]! * 3);
      const x = corners.reduce((sum, v) => sum + graded.positions[v]!, 0) / 3;
      const z = corners.reduce((sum, v) => sum + graded.positions[v + 2]!, 0) / 3;
      if (!corners.every((v) => inPlan(graded.positions[v]!, graded.positions[v + 2]!) || Math.abs(graded.positions[v + 1]! + COURSE_VILLAGE_GRASS_SINK) < 1e-9)) continue;
      if (!inPlan(x, z)) continue;
      expect(onAny(rects, x, z, 1e-6), `slab under the grass at ${x}, ${z}`).toBe(true);
    }
  });
}

test("keeps a course's clearing ground warm across separately parsed copies of it", () => {
  for (const file of ["falls-view-park.v16.json", "longeron-crossing.v16.json"]) {
    const read = () => parseCourseDocument(JSON.parse(readFileSync(path.join("src/game/course", file), "utf8")));
    const [one, two] = [read(), read()];
    expect(one.objects).not.toBe(two.objects);
    const first = getCourseClearingGround(one.enclosure, one.objects);
    expect(getCourseClearingGround(two.enclosure, two.objects), file).toBe(first);
    // The bundled document finds it too, as the home screen's warm-up does.
    const bundled = file.startsWith("falls") ? FALLS_VIEW_PARK_DOCUMENT : LONGERON_CROSSING_DOCUMENT;
    expect(getCourseClearingGround(bundled.enclosure, bundled.objects), file).toBe(first);
  }
});

test("lays a village's grass by the colliders a kart stands on, cut clear of ground sunk below it", () => {
  const village = LONGERON_CROSSING_DOCUMENT;
  const base = village.objects.find(({ id }) => id === "playground-sandpit")!;
  // A drivable box at (x, z), turned `yaw`, its collider `w` by `d` with its top at `top`, drawn `visual` across.
  const box = (id: string, x: number, z: number, w: number, d: number, top: number, yaw = 0, visual = w): CourseObject => ({
    ...base,
    id,
    collision: { ...base.collision!, halfExtents: { x: w / 2, y: 0.05, z: d / 2 } } as CourseObject["collision"],
    transform: { position: { x, y: top - 0.05, z }, rotation: { x: 0, y: yaw, z: 0 } },
    visual: { ...base.visual, scale: { x: visual, y: 0.1, z: visual } } as CourseObject["visual"],
  });
  const objects = [
    // Level ground over part of a cell: the rest of it is still grassed.
    box("partial", 10.3, 10.3, 1.4, 1.4, 0),
    // A 2 m collider drawn 12 m across: grass all round the collider.
    box("small-collider", 60, 40, 2, 2, 0, 0, 12),
    // A small sunk patch: grass right up to its edges.
    box("sunk-square", 100.5, 30.5, 1, 1, -0.2),
    // A sunk box turned 30°: no grass inside its outline, grass just outside it.
    box("sunk-turned", 140, 50, 3, 2, -0.2, 30),
  ];
  const ground = getCourseClearingGround(village.enclosure, objects)!;
  const rects = villageGrass(ground);
  const carried = (x: number, z: number) => onAny(rects, x, z) || drivableAt(objects, x, z).some((top) => top > -0.5);
  const grassOver = (x: number, z: number) => onAny(rects, x, z, -1e-6);
  // Partly covered: carried everywhere around it, by grass beside it.
  for (const [x, z] of [[9.4, 9.4], [11.2, 11.2], [10.3, 12], [12, 10.3]] as const) expect(grassOver(x, z), `partial ${x}, ${z}`).toBe(true);
  // A small collider: grass from just outside it, under the rest of its visual.
  for (const [x, z] of [[61.05, 40], [60, 38.95], [65, 45], [55, 35]] as const) expect(grassOver(x, z), `small collider ${x}, ${z}`).toBe(true);
  // The square sunk patch: none over it, grass 2 cm from its edges.
  for (const [x, z] of [[100.5, 30.5], [100.05, 30.05], [100.95, 30.95]] as const) expect(grassOver(x, z), `sunk square ${x}, ${z}`).toBe(false);
  for (const [x, z] of [[99.98, 30.5], [101.02, 30.5], [100.5, 29.98], [100.5, 31.02]] as const) expect(grassOver(x, z), `beside sunk square ${x}, ${z}`).toBe(true);
  // The turned sunk box: none inside its outline, grass from within 0.2 m outside it.
  const cos = Math.cos((30 * Math.PI) / 180);
  const sin = Math.sin((30 * Math.PI) / 180);
  const at = (lx: number, lz: number) => [140 + lx * cos + lz * sin, 50 - lx * sin + lz * cos] as const;
  for (let lx = -1.45; lx <= 1.45; lx += 0.29) {
    for (let lz = -0.95; lz <= 0.95; lz += 0.19) {
      const [x, z] = at(lx, lz);
      expect(grassOver(x, z), `inside turned ${lx}, ${lz}`).toBe(false);
    }
  }
  for (let t = -1; t <= 1; t += 0.1) {
    for (const [lx, lz] of [[t * 1.5, 1.2], [t * 1.5, -1.2], [1.7, t], [-1.7, t]] as const) {
      const [x, z] = at(lx, lz);
      expect(grassOver(x, z), `beside turned ${lx}, ${lz}`).toBe(true);
    }
  }
  // Everywhere else in the footprint, carried (but for the band, within
  // 0.2 m of the turned outline, where its grass stops short of it).
  const nearTurned = (x: number, z: number) => {
    const dx = x - 140;
    const dz = z - 50;
    return Math.abs(dx * cos - dz * sin) < 1.7 && Math.abs(dx * sin + dz * cos) < 1.2;
  };
  const { max, min } = village.enclosure.clearing!.footprint;
  for (let x = min.x + 0.5; x < max.x; x += 2) {
    for (let z = min.z + 0.5; z < max.z; z += 2) {
      if (!nearTurned(x, z)) expect(carried(x, z), `carried at ${x}, ${z}`).toBe(true);
    }
  }
});

test("grades a village's verge from just below the course's level to the floor", () => {
  const village = LONGERON_CROSSING_DOCUMENT.enclosure;
  const { ground, lift } = getClearingGround(village);
  const floorAt = getClearingFloor(village).floor;
  const { a: [a0, a1], s: [s0, s1] } = getClearingFootprint(village)!;
  const { width } = COURSE_CLEARING_VERGE;
  // Rays straight out from each side, and fanned out from each corner.
  const rays: [number, number, number, number][] = [];
  for (let k = 0; k <= 20; k++) {
    const a = a0 + ((a1 - a0) * k) / 20;
    const s = s0 + ((s1 - s0) * k) / 20;
    rays.push([a, s0, 0, -1], [a, s1, 0, 1], [a0, s, -1, 0], [a1, s, 1, 0]);
  }
  for (let k = 0; k <= 8; k++) {
    const turn = (k / 8) * (Math.PI / 2);
    const [c, d] = [Math.cos(turn), Math.sin(turn)];
    rays.push([a1, s1, c, d], [a0, s1, -c, d], [a0, s0, -c, -d], [a1, s0, c, -d]);
  }
  let level = 0;
  let farthest = 0;
  let rising = 0;
  for (const [a, s, da, ds] of rays) {
    // Just below the course's ground at the footprint's edge...
    level = Math.max(level, Math.abs(ground(a, s).y + COURSE_VILLAGE_GRASS_SINK));
    // ...on the floor's own curve at the verge's outer end and beyond...
    for (const d of [width, width + 2]) {
      const [x, z] = [a + da * d, s + ds * d];
      farthest = Math.max(farthest, Math.abs(ground(x, z).y - floorAt(x, z).y));
    }
    // ...and easing monotonically between.
    let before = Math.abs(lift(a, s));
    for (let d = 0.05; d <= width; d += 0.05) {
      const now = Math.abs(lift(a + da * d, s + ds * d));
      rising = Math.max(rising, now - before);
      before = now;
    }
  }
  expect(level).toBeLessThan(1e-9);
  expect(farthest).toBe(0);
  expect(rising).toBeLessThanOrEqual(1e-12);
  // A park's ground is its floor.
  const park = getClearingGround(enclosure);
  expect(park.ground(40, -60)).toEqual(floor(40, -60));

  // The drawn grass lies on the grade, and the slabs carry a kart across it
  // with no step: along lines across each side and a corner, from the
  // course's own ground or the grass inside the footprint out over the
  // verge, the tops under a wheel never step more than 5 mm off the grade's
  // own rise in 2 cm.
  const graded = getCourseClearingGround(village, LONGERON_CROSSING_DOCUMENT.objects)!;
  const { frame, radius: villageRadius } = getClearingFloor(village);
  for (let i = 0; i < graded.positions.length; i += 3) {
    const [x, y, z] = [graded.positions[i]!, graded.positions[i + 1]!, graded.positions[i + 2]!];
    const a = x * frame.sunward.x + z * frame.sunward.z;
    const s = villageRadius * Math.asin((x * frame.spinward.x + z * frame.spinward.z) / villageRadius);
    expect(Math.abs(ground(a, s).y - y)).toBeLessThan(1e-6);
  }
  const slabs = graded.pieces.map((piece) => ({ piece, top: along(piece.center, piece.up, piece.halfExtents.y) }));
  const height = (x: number, z: number) => {
    let best = Math.max(-Infinity, ...drivableAt(LONGERON_CROSSING_DOCUMENT.objects, x, z).filter((top) => top >= -0.05 && top <= 0.01));
    for (const { piece, top } of slabs) {
      const y = top.y - (piece.up.x * (x - top.x) + piece.up.z * (z - top.z)) / piece.up.y;
      const offset = sub({ x, y, z }, top);
      if (
        Math.abs(dot(offset, piece.right)) <= piece.halfExtents.x + 1e-4 &&
        Math.abs(dot(offset, piece.forward)) <= piece.halfExtents.z + 1e-4
      ) {
        best = Math.max(best, y);
      }
    }
    return best;
  };
  for (const [from, to] of [
    [[60, s0 + 2], [60, s0 - width - 2]],
    [[60, s1 - 2], [60, s1 + width + 2]],
    [[a0 + 2, 10], [a0 - width - 2, 10]],
    [[a1 - 2, -60], [a1 + width + 2, -60]],
    [[a1 - 2, s0 + 2], [a1 + 7, s0 - 7]],
  ] as const) {
    let previous = NaN;
    let previousGround = NaN;
    const steps = Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.02);
    for (let k = 0; k <= steps; k++) {
      const point = ground(from[0] + ((to[0] - from[0]) * k) / steps, from[1] + ((to[1] - from[1]) * k) / steps);
      const y = height(point.x, point.z);
      expect(y, `supported at ${point.x}, ${point.z}`).toBeGreaterThan(-Infinity);
      if (!Number.isNaN(previous)) {
        expect(Math.abs(y - previous - (point.y - previousGround)), `at ${point.x}, ${point.z}`).toBeLessThan(0.005);
      }
      previous = y;
      previousGround = point.y;
    }
  }
});

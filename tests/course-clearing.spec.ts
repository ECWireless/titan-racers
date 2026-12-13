import { expect, test } from "@playwright/test";

import {
  COURSE_CLEARING_FENCE,
  COURSE_CLEARING_GROUND,
  COURSE_CLEARING_VERGE,
  getClearingFloor,
  getClearingFootprint,
  getClearingGround,
  getCourseClearingFence,
  getCourseClearingGround,
} from "../src/game/course/course-clearing";
import {
  FALLS_VIEW_PARK_DOCUMENT,
  LONGERON_CROSSING_DOCUMENT,
  ROUGH_COURSE_DOCUMENT,
} from "../src/game/course/course-document";
import { CLEARING_RADIUS } from "../src/game/enclosure/habitat-land";
import { getEnclosureFrame, type Vector3 } from "../src/game/enclosure/island-three";

const enclosure = FALLS_VIEW_PARK_DOCUMENT.enclosure;
const ground = getCourseClearingGround(enclosure)!;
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
  expect(getCourseClearingGround(ROUGH_COURSE_DOCUMENT.enclosure)).toBeNull();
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

test("grades a village's verge from the course's level to the floor", () => {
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
    // Level with the course's ground at the footprint's edge...
    level = Math.max(level, Math.abs(ground(a, s).y));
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
  // with no step: along lines across each side and a corner, the slabs' tops
  // never step more than 5 mm off the grade's own rise in 2 cm.
  const graded = getCourseClearingGround(village)!;
  const { frame, radius: villageRadius } = getClearingFloor(village);
  for (let i = 0; i < graded.positions.length; i += 3) {
    const [x, y, z] = [graded.positions[i]!, graded.positions[i + 1]!, graded.positions[i + 2]!];
    const a = x * frame.sunward.x + z * frame.sunward.z;
    const s = villageRadius * Math.asin((x * frame.spinward.x + z * frame.spinward.z) / villageRadius);
    expect(Math.abs(ground(a, s).y - y)).toBeLessThan(1e-6);
  }
  const slabs = graded.pieces.map((piece) => ({ piece, top: along(piece.center, piece.up, piece.halfExtents.y) }));
  const height = (x: number, z: number) => {
    let best = -Infinity;
    const { max, min } = village.clearing!.footprint;
    if (x >= min.x && x <= max.x && z >= min.z && z <= max.z) best = 0;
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

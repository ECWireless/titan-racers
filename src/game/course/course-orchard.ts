import { CLEARING_RADIUS, hash, ORCHARD, valueNoise } from "../enclosure/habitat-land";
import { add, cross } from "../enclosure/island-three";
import {
  COURSE_CLEARING_FENCE,
  COURSE_CLEARING_VERGE,
  getClearingFloor,
  getClearingGround,
  getClearingFootprint,
  getClearingUv,
  getCourseClearingLane,
} from "./course-clearing";
import type { CourseDocument } from "./course-document";
import appleTree from "./tree-textures/apple-tree.json";

/**
 * A village's orchard, in its clearing around the footprint: apple trees in
 * straight rows along its lane (ORCHARD in habitat-land.ts), the lane between
 * two rows. Trunks stand `footprintMargin` clear of the footprint (and of
 * the course's own trees, all inside it); inside the fence a headland
 * `headland` deep is left unplanted, and beyond it they start again past
 * the clearing's edge, out to the orchard's. Trees stand within `jitter` of
 * their places, as planted, and grow from `scale[0]` to `scale[1]` of the
 * baked trees' size.
 */
export const COURSE_ORCHARD = {
  footprintMargin: 9,
  headland: 8,
  jitter: 0.15,
  scale: [0.88, 1.1],
  beyondFence: CLEARING_RADIUS + 1,
} as const;

/** The baked trees, side by side in one image, each `span` metres square. */
const KINDS = appleTree.seeds.length;

export type CourseOrchardTree = {
  /** Clearing coordinates: metres sunward and spinward of its centre. */
  a: number;
  s: number;
  /** Across and along the rows, from the lane's start. */
  row: number;
  along: number;
  scale: number;
  yaw: number;
  /** Which baked tree it is, and whether it is seen mirrored. */
  kind: number;
  mirror: boolean;
};

/** A village's orchard trees; none for a park or a village without a lane. */
export function getCourseOrchardTrees(enclosure: CourseDocument["enclosure"]): CourseOrchardTree[] {
  const lane = getCourseClearingLane(enclosure);
  const footprint = getClearingFootprint(enclosure);
  if (!lane || !footprint) return [];
  const { footprintMargin, headland, jitter, scale, beyondFence } = COURSE_ORCHARD;
  const { outer, rowSpacing, treeSpacing } = ORCHARD;
  const d = lane.direction;
  // Across the rows, to the lane's left.
  const n = { a: -d.s, s: d.a };
  const inside = COURSE_CLEARING_FENCE.radius - headland;
  const trees: CourseOrchardTree[] = [];
  const reach = Math.ceil(outer / rowSpacing) + Math.ceil(Math.hypot(lane.start.a, lane.start.s) / rowSpacing);
  const steps = Math.ceil((outer + Math.hypot(lane.start.a, lane.start.s)) / treeSpacing);
  for (let row = -reach; row <= reach; row++) {
    // The lane runs midway between rows 0 and -1.
    const across = (row + 0.5) * rowSpacing;
    // Each tree is one of the baked trees, mirrored or not, never the same
    // pair as the place before it in its row.
    let look = Math.floor(hash(row * 2.39, 0.61) * KINDS * 2);
    for (let step = -steps; step <= steps; step++) {
      const along = (step + 0.5) * treeSpacing;
      look = (look + 1 + Math.floor(hash(row * 4.41 + step * 0.83, step * 6.29 - row * 1.37) * (KINDS * 2 - 1))) % (KINDS * 2);
      const r1 = hash(row * 7.31 + 3.7, step * 3.13 + 1.9);
      const r2 = hash(row * 5.17 + 9.1, step * 7.77 + 4.3);
      const a = lane.start.a + n.a * across + d.a * along + jitter * (2 * r1 - 1);
      const s = lane.start.s + n.s * across + d.s * along + jitter * (2 * r2 - 1);
      const r = Math.hypot(a, s);
      if (r > outer) continue;
      if (r > inside && r < beyondFence) continue;
      const outside = Math.max(
        footprint.a[0] - a,
        a - footprint.a[1],
        footprint.s[0] - s,
        s - footprint.s[1],
      );
      if (outside < footprintMargin) continue;
      const r3 = hash(row * 1.91 + step * 0.37, step * 2.71 - row * 0.53);
      const r4 = hash(row * 3.33 - step * 1.17, row * 0.71 + step * 4.07);
      trees.push({
        a,
        along,
        kind: look % KINDS,
        mirror: look >= KINDS,
        row: across,
        s,
        scale: scale[0] + (scale[1] - scale[0]) * r3,
        yaw: r4 * Math.PI * 2,
      });
    }
  }
  return trees;
}

/** The orchard's trees inside the fence, whose trunks stop a kart. */
export function getCourseOrchardTrunks(trees: readonly CourseOrchardTree[]) {
  return trees.filter((tree) => Math.hypot(tree.a, tree.s) < COURSE_CLEARING_FENCE.radius);
}

/** The orchard's cards, in course coordinates, ready to upload as one mesh. */
export type CourseOrchardCards = {
  colors: Float32Array;
  indices: Uint32Array;
  normals: Float32Array;
  positions: Float32Array;
  uvs: Float32Array;
};

/** Cards a tree is drawn with, crossing at its trunk. */
const CARDS = 3;

/**
 * Each tree as three upright cards crossing at its trunk, 60° apart, each
 * showing its baked tree, every other one mirrored (colour alpha 0), so its
 * crown reads as a crown from any side; each stops at the bake's highest
 * leaf. Each card's normal is its front, cross(up, its right), and its
 * triangles wind to face it: the cards' material rebuilds the crown's own
 * normals from the shape image about it. Colours, at most 1 as the engine
 * clamps them, tint each tree a little and shade each crown darker toward
 * its foot, as it shades itself.
 */
export function getCourseOrchardCards(
  enclosure: CourseDocument["enclosure"],
  trees = getCourseOrchardTrees(enclosure),
): CourseOrchardCards {
  const { floor, frame, up } = getClearingFloor(enclosure);
  const { sunward } = frame;
  const vertices = trees.length * CARDS * 4;
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const uvs = new Float32Array(vertices * 2);
  const colors = new Float32Array(vertices * 4);
  const indices = new Uint32Array(trees.length * CARDS * 6);
  const { foot, span, top } = appleTree;
  let vertex = 0;
  let index = 0;
  const corners = [[-1, 0], [1, 0], [1, 1], [-1, 1]] as const;
  for (const tree of trees) {
    const base = floor(tree.a, tree.s);
    const u = up(tree.a, tree.s);
    // Level axes at the tree, square to its up: the floor's up never leans
    // along the axis, so sunward is level everywhere.
    const e1 = sunward;
    const e2 = cross(e1, u);
    const size = span * tree.scale;
    const low = -foot * size;
    const high = low + (1 - top) * size;
    const tint = 0.88 + 0.12 * hash(tree.a * 1.7, tree.s * 2.3);
    const warm = 0.06 * (hash(tree.s * 1.3, tree.a * 0.7) - 0.5);
    for (let card = 0; card < CARDS; card++) {
      const angle = tree.yaw + (card * Math.PI) / CARDS;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const rx = e1.x * cos + e2.x * sin;
      const ry = e1.y * cos + e2.y * sin;
      const rz = e1.z * cos + e2.z * sin;
      // cross(up, right)
      const nx = u.y * rz - u.z * ry;
      const ny = u.z * rx - u.x * rz;
      const nz = u.x * ry - u.y * rx;
      const mirrored = (card % 2 === 1) !== tree.mirror;
      const first = vertex;
      for (const [x, y] of corners) {
        const half = (x * size) / 2;
        const lift = y ? high : low;
        const p = vertex * 3;
        positions[p] = base.x + rx * half + u.x * lift;
        positions[p + 1] = base.y + ry * half + u.y * lift;
        positions[p + 2] = base.z + rz * half + u.z * lift;
        normals[p] = nx;
        normals[p + 1] = ny;
        normals[p + 2] = nz;
        const t = vertex * 2;
        uvs[t] = (tree.kind + (mirrored ? (1 - x) / 2 : (x + 1) / 2)) / KINDS;
        // Images upload top row first, at v = 0.
        uvs[t + 1] = y ? top : 1;
        const c = vertex * 4;
        const shade = tint * (y ? 1 : 0.75);
        colors[c] = (shade * (1 + warm)) / 1.03;
        colors[c + 1] = shade / 1.03;
        colors[c + 2] = (shade * (1 - warm)) / 1.03;
        colors[c + 3] = mirrored ? 0 : 1;
        vertex++;
      }
      // Counter-clockwise seen from the front, the engine's front face.
      indices[index] = first;
      indices[index + 1] = first + 2;
      indices[index + 2] = first + 1;
      indices[index + 3] = first;
      indices[index + 4] = first + 3;
      indices[index + 5] = first + 2;
      index += 6;
    }
  }
  return { colors, indices, normals, positions, uvs };
}

/** The lane's asphalt, in course coordinates: one strip over the floor. */
export type CourseOrchardGeometry = { indices: number[]; normals: number[]; positions: number[]; uvs: number[] };

/**
 * How far the lane stands proud of the grass, and how far apart its
 * sections are: the verge's own pieces, so over the verge the lane follows
 * the grass's chords exactly.
 */
const LANE_LIFT = 0.01;
const LANE_SECTION = COURSE_CLEARING_VERGE.width / COURSE_CLEARING_VERGE.pieces;

/**
 * The lane over the clearing's floor, from the footprint's edge to the
 * clearing's edge (beyond it, the land is painted with it). Its edges
 * wander a few centimetres, as a lane's worn edges do, so they never draw
 * as ruled lines.
 */
export function getCourseOrchardLane(enclosure: CourseDocument["enclosure"]): CourseOrchardGeometry | null {
  const lane = getCourseClearingLane(enclosure);
  if (!lane) return null;
  const { ground, normal: up } = getClearingGround(enclosure);
  const n = { a: -lane.direction.s, s: lane.direction.a };
  const geometry: CourseOrchardGeometry = { indices: [], normals: [], positions: [], uvs: [] };
  const sections = Math.ceil(lane.toEdge / LANE_SECTION);
  for (let section = 0; section <= sections; section++) {
    const t = Math.min(section * LANE_SECTION, lane.toEdge);
    const centre = lane.at(t);
    for (const side of [-1, 1]) {
      // It starts level with the village's own lane, and as wide, at the
      // footprint's edge, where the verge is graded to meet it.
      const start = Math.min(1, t / LANE_SECTION);
      // Smooth, over a few metres, so the edges curve rather than zigzag.
      const wander = 0.1 * (valueNoise(t / 3.5 + side * 17.3, side * 5.1) - 0.5) * start;
      const offset = side * (lane.width / 2 + wander);
      const a = centre.a + n.a * offset;
      const s = centre.s + n.s * offset;
      const normal = up(a, s);
      const lift = LANE_LIFT * start;
      const point = add(ground(a, s), normal, lift);
      geometry.positions.push(point.x, point.y, point.z);
      geometry.normals.push(normal.x, normal.y, normal.z);
      geometry.uvs.push(0, 0);
    }
    if (section > 0) {
      const first = (section - 1) * 2;
      geometry.indices.push(first, first + 1, first + 3, first, first + 3, first + 2);
    }
  }
  // Wound to face up.
  const [ax, ay, az] = geometry.positions;
  const b = geometry.positions.slice(3, 6);
  const c = geometry.positions.slice(9, 12);
  const facing = cross(
    { x: b[0]! - ax!, y: b[1]! - ay!, z: b[2]! - az! },
    { x: c[0]! - ax!, y: c[1]! - ay!, z: c[2]! - az! },
  );
  if (facing.y < 0) {
    for (let k = 0; k < geometry.indices.length; k += 3) {
      const swap = geometry.indices[k + 1]!;
      geometry.indices[k + 1] = geometry.indices[k + 2]!;
      geometry.indices[k + 2] = swap;
    }
  }
  return geometry;
}

/** The orchard grass's shade image: this many texels square, over the clearing. */
export const COURSE_ORCHARD_SHADE_SIZE = 512;
/** Each crown's shade on the grass, out to this radius (m), and at most this dark. */
const SHADE = { depth: 0.5, radius: 2.9 } as const;

/**
 * The orchard's shade on its grass, for an ambient-occlusion image laid over
 * the clearing (getClearingUv): soft pools under each crown, deepest at the
 * trunk, one channel; texels span 0.86 m, so pools blur at their edges.
 */
export function getCourseOrchardShade(
  enclosure: CourseDocument["enclosure"],
  trees = getCourseOrchardTrees(enclosure),
) {
  const size = COURSE_ORCHARD_SHADE_SIZE;
  const light = new Float32Array(size * size).fill(1);
  const texel = (2 * CLEARING_RADIUS) / size;
  for (const tree of trees) {
    if (Math.hypot(tree.a, tree.s) > CLEARING_RADIUS) continue;
    const [u, v] = getClearingUv(tree.a, tree.s);
    const cx = u * size - 0.5;
    const cy = v * size - 0.5;
    const radius = (SHADE.radius * tree.scale) / texel;
    for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
      for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const t2 = ((x - cx) * (x - cx) + (y - cy) * (y - cy)) / (radius * radius);
        if (t2 >= 1) continue;
        const shade = SHADE.depth * (1 - t2) * (1 - t2);
        light[y * size + x]! *= 1 - shade;
      }
    }
  }
  // A plain loop: Uint8Array.from's mapping callback is many times slower.
  const bytes = new Uint8Array(light.length);
  for (let i = 0; i < light.length; i++) bytes[i] = Math.round(light[i]! * 255);
  return bytes;
}


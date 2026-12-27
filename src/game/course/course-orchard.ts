import { CLEARING_RADIUS, hash, ORCHARD, valueNoise } from "../enclosure/habitat-land";
import { add, cross } from "../enclosure/island-three";
import {
  COURSE_CLEARING_FENCE,
  COURSE_CLEARING_VERGE,
  COURSE_VILLAGE_GRASS_SINK,
  getClearingFloor,
  getClearingGround,
  getClearingFootprint,
  getClearingUv,
  getCourseClearingLane,
} from "./course-clearing";
import { finishParts, growLast, type Parts } from "../runtime/keep-last";
import type { CourseDocument } from "./course-document";
import appleTree from "./tree-textures/apple-tree.json";

/**
 * A village's orchard, in its clearing around the footprint and over its
 * open ground: apple trees in straight rows along its lane (ORCHARD in
 * habitat-land.ts), the lane between two rows. `footprintMargin` or more
 * clear of the footprint every tree in the rows stands; nearer it, and
 * inside it, a tree stands only where its bark is `keepClear` clear of
 * everything the village has built or laid, and `parkClear` from the
 * centre of each of the course's own trees. Inside the fence a headland
 * `headland` deep is left unplanted, and beyond it they start again past
 * the clearing's edge, out to the orchard's. Trees stand within `jitter` of
 * their places, as planted, and grow from `scale[0]` to `scale[1]` of the
 * baked trees' size.
 */
export const COURSE_ORCHARD = {
  footprintMargin: 9,
  keepClear: 3,
  parkClear: 4,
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

/**
 * The trunk every orchard tree inside the fence collides as: a cylinder from
 * the grass up past its fork, as thick as a grown trunk at its foot.
 */
export const COURSE_ORCHARD_TRUNK = { height: 1.2, radius: 0.14 } as const;

/**
 * How near a point (course coordinates) comes to the village's objects'
 * plan boxes, and to its own trees' centres, both within `reach`: a lookup
 * over a coarse grid of their boxes, kept to `bounds` (the only ground it
 * is asked about), however large a box is. Park objects (trees, benches,
 * beds) count as points at their centres, which is near enough for the
 * spacing between trees it keeps (Longeron's are all trees).
 */
function getVillageClearance(
  objects: CourseDocument["objects"],
  reach: number,
  bounds: { x: [number, number]; z: [number, number] },
) {
  const cell = 10;
  const boxes: Array<{ cos: number; sin: number; x: number; z: number; hx: number; hz: number }> = [];
  const trees: Array<{ x: number; z: number }> = [];
  const grid = new Map<string, number[]>();
  const key = (i: number, j: number) => `${i},${j}`;
  const [i0, i1] = bounds.x.map((x) => Math.floor(x / cell));
  const [j0, j1] = bounds.z.map((z) => Math.floor(z / cell));
  for (const object of objects) {
    if (object.indoors) continue;
    const { position, rotation } = object.transform;
    if (object.park) {
      trees.push({ x: position.x, z: position.z });
      continue;
    }
    // An arc by the square about its whole circle.
    const { visual } = object;
    const [hx, hz] = "scale" in visual
      ? [visual.scale.x / 2, visual.scale.z / 2]
      : [visual.arc.innerRadius + visual.arc.width, visual.arc.innerRadius + visual.arc.width];
    const angle = (rotation.y * Math.PI) / 180;
    const box = { cos: Math.cos(angle), sin: Math.sin(angle), x: position.x, z: position.z, hx, hz };
    const r = Math.hypot(box.hx, box.hz) + reach;
    for (let i = Math.max(i0!, Math.floor((box.x - r) / cell)); i <= Math.min(i1!, Math.floor((box.x + r) / cell)); i++) {
      for (let j = Math.max(j0!, Math.floor((box.z - r) / cell)); j <= Math.min(j1!, Math.floor((box.z + r) / cell)); j++) {
        const list = grid.get(key(i, j)) ?? [];
        list.push(boxes.length);
        grid.set(key(i, j), list);
      }
    }
    boxes.push(box);
  }
  return {
    /** The distance to the nearest box, or `reach` when none is nearer. */
    toBuilt(x: number, z: number) {
      let nearest = reach;
      for (const index of grid.get(key(Math.floor(x / cell), Math.floor(z / cell))) ?? []) {
        const box = boxes[index]!;
        const dx = x - box.x;
        const dz = z - box.z;
        // Into the box's own axes (a turn of rotation.y about up).
        const lx = dx * box.cos - dz * box.sin;
        const lz = dx * box.sin + dz * box.cos;
        const ex = Math.max(Math.abs(lx) - box.hx, 0);
        const ez = Math.max(Math.abs(lz) - box.hz, 0);
        nearest = Math.min(nearest, Math.hypot(ex, ez));
      }
      return nearest;
    },
    toTree(x: number, z: number) {
      return trees.reduce((nearest, tree) => Math.min(nearest, Math.hypot(x - tree.x, z - tree.z)), Infinity);
    },
  };
}

/**
 * A village's orchard trees, among the course's `objects`; none for a park
 * or a village without a lane.
 */
export function getCourseOrchardTrees(...orchard: Orchard) {
  return finishParts(plantOrchard(...orchard));
}

function* plantOrchard(...[enclosure, objects]: Orchard): Parts<CourseOrchardTree[]> {
  const lane = getCourseClearingLane(enclosure);
  const footprint = getClearingFootprint(enclosure);
  if (!lane || !footprint) return [];
  const { footprintMargin, keepClear, parkClear, headland, jitter, scale, beyondFence } = COURSE_ORCHARD;
  const { floor } = getClearingFloor(enclosure);
  // Clear of what is built by `keepClear` at the bark, not the trunk's centre.
  const builtClear = keepClear + COURSE_ORCHARD_TRUNK.radius;
  // Asked about only within the margin of the footprint (a metre spare for
  // the floor's curve between clearing and course coordinates).
  const { max, min } = enclosure.clearing!.footprint;
  const spare = footprintMargin + 1;
  const clearance = getVillageClearance(objects, builtClear, {
    x: [min.x - spare, max.x + spare],
    z: [min.z - spare, max.z + spare],
  });
  const { outer, rowSpacing, treeSpacing } = ORCHARD;
  const d = lane.direction;
  // Across the rows, to the lane's left.
  const n = { a: -d.s, s: d.a };
  const inside = COURSE_CLEARING_FENCE.radius - headland;
  const trees: CourseOrchardTree[] = [];
  const reach = Math.ceil(outer / rowSpacing) + Math.ceil(Math.hypot(lane.start.a, lane.start.s) / rowSpacing);
  const steps = Math.ceil((outer + Math.hypot(lane.start.a, lane.start.s)) / treeSpacing);
  for (let row = -reach; row <= reach; row++) {
    yield;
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
      if (outside < footprintMargin) {
        // Course coordinates, from the clearing's frame (any heading).
        const { x, z } = floor(a, s);
        if (clearance.toBuilt(x, z) < builtClear || clearance.toTree(x, z) < parkClear) continue;
      }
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

type Orchard = [enclosure: CourseDocument["enclosure"], objects: CourseDocument["objects"]];
const orchardKey = (...orchard: Orchard) => JSON.stringify(orchard);
/** Its trees, their cards, and their shade, each for up to a given time: undefined until it is whole. */
export const growOrchardTrees = growLast(1, { grow: plantOrchard, key: orchardKey });
export const growOrchardCards = growLast(1, {
  *grow(...orchard: Orchard) {
    const [enclosure] = orchard;
    const trees = growOrchardTrees(orchard)!;
    yield;
    return yield* layOrchardCards(enclosure, trees);
  },
  key: orchardKey,
});
export const growOrchardShade = growLast(1, {
  *grow(...orchard: Orchard) {
    const [enclosure] = orchard;
    const trees = growOrchardTrees(orchard)!;
    yield;
    return yield* paintOrchardShade(enclosure, trees);
  },
  key: orchardKey,
});

/**
 * A course's orchard, its trees, their shade, and their cards, each worked
 * out once per page when first asked for, and kept for the last course
 * asked about: home's warm-up fills them while a kart is chosen, and the
 * race finds them ready, or works out what is left. Keyed by content, so
 * an equal course from elsewhere shares them; callers never change them.
 */
export function getCourseOrchard(...orchard: Orchard) {
  return {
    cards: () => growOrchardCards(orchard)!,
    shade: () => growOrchardShade(orchard)!,
    trees: () => growOrchardTrees(orchard)!,
  };
}

/** Trees worked out, carded, or shaded between pauses. */
const ORCHARD_TREES_A_PART = 40;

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
export function getCourseOrchardCards(...laid: Parameters<typeof layOrchardCards>) {
  return finishParts(layOrchardCards(...laid));
}

function* layOrchardCards(
  enclosure: CourseDocument["enclosure"],
  trees: readonly CourseOrchardTree[],
): Parts<CourseOrchardCards> {
  const { frame, up } = getClearingFloor(enclosure);
  // Each stands on the ground: the floor, or over a village's verge and
  // footprint the grass graded to its level.
  const { ground: floor } = getClearingGround(enclosure);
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
  for (const [at, tree] of trees.entries()) {
    if (at % ORCHARD_TREES_A_PART === 0) yield;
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
      // At the footprint's edge it meets the village's lane at its level,
      // the grass there a little below (COURSE_VILLAGE_GRASS_SINK).
      const lift = LANE_LIFT * start + COURSE_VILLAGE_GRASS_SINK * (1 - start);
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
export function getCourseOrchardShade(...painted: Parameters<typeof paintOrchardShade>) {
  return finishParts(paintOrchardShade(...painted));
}

function* paintOrchardShade(
  enclosure: CourseDocument["enclosure"],
  trees: readonly CourseOrchardTree[],
): Parts<Uint8Array> {
  const size = COURSE_ORCHARD_SHADE_SIZE;
  const light = new Float32Array(size * size).fill(1);
  const texel = (2 * CLEARING_RADIUS) / size;
  for (const [at, tree] of trees.entries()) {
    if (at % ORCHARD_TREES_A_PART === 0) yield;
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
  yield;
  // A plain loop: Uint8Array.from's mapping callback is many times slower.
  const bytes = new Uint8Array(light.length);
  for (let i = 0; i < light.length; i++) bytes[i] = Math.round(light[i]! * 255);
  return bytes;
}


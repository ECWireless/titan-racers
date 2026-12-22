// The back road's meadow (PR 8.9.1): tall seeding grass beside its lane,
// drawn as real blades only near the kart, in one draw that follows it
// (course-back-road-scene.ts draws it). Every blade belongs to a square
// metre of the road's ground, a cell (`s`, `t` rounded down), and is the
// `k`th blade of its cell: where it stands in the cell, how tall it is,
// and which way it leans come from a hash of its cell and `k`, so a blade
// stays where it is however the patch moves over it. The patch is a fixed
// set of slots, cells about the kart's own and a number of blades in each;
// a cell's blades thin with its distance from the kart, each shrinking
// away as the meadow's density there falls below its index, so no ring
// shows and nothing pops. Its leaves are single tapered blades, its seeding
// stems a stalk and a head; on mown grass they stand a hand high at most,
// and on what is built none stands at all. No PlayCanvas here, so tests
// read it.

import { BACK_ROAD, BACK_ROAD_FITTINGS } from "./course-back-road";

/**
 * The meadow's density and blades: `dense` blades a square metre out to
 * `near` metres from the kart, thinning as (1 − smoothstep(near, gone))^`fall`
 * to none by `gone`; seeding stems one in `headEvery` of them, out to
 * `headReach`; cells whose nearest density is below `least` are left out.
 * Blades `height` metres tall (knee-high to a person, over a kart's roof),
 * `width` across at the foot; on mown grass `short` of that.
 */
export const BACK_ROAD_MEADOW = {
  dense: 24,
  fall: 6,
  gone: 25,
  headEvery: 1 / 0.07,
  headReach: 9,
  height: [0.25, 0.45] as const,
  least: 0.05,
  near: 5,
  short: 0.22,
  /** At most this many triangles, in one draw. */
  triangles: 12_000,
  width: [0.012, 0.022] as const,
} as const;

/** A meadow's density and blades, as BACK_ROAD_MEADOW. */
export type Meadow = {
  readonly [K in keyof typeof BACK_ROAD_MEADOW]: (typeof BACK_ROAD_MEADOW)[K] extends number ? number : readonly [number, number];
};

/**
 * The river road's tall grass (PR 8.9.2), the village's blades in a far
 * smaller patch: as dense at the kart's feet, gone by a few metres, so the
 * meadow beside the path reads tall where the kart is and the ground's own
 * paint carries it beyond.
 */
export const RIVER_ROAD_MEADOW: Meadow = {
  ...BACK_ROAD_MEADOW,
  dense: 16,
  fall: 3,
  gone: 9,
  headReach: 5,
  near: 2.5,
  triangles: 3_000,
};

/** Triangles in a leaf (one tapered blade) and a seeding stem (its stalk and its head's two). */
export const MEADOW_LEAF_TRIANGLES = 1;
export const MEADOW_HEAD_TRIANGLES = 3;

const smoothstep = (from: number, to: number, x: number) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Blades a square metre at `distance` metres from the kart. */
export function meadowDensity(distance: number, M: Meadow = BACK_ROAD_MEADOW) {
  return M.dense * (1 - smoothstep(M.near, M.gone, distance)) ** M.fall;
}

/** Seeding stems a square metre at `distance` metres from the kart. */
export function meadowHeadDensity(distance: number, M: Meadow = BACK_ROAD_MEADOW) {
  return distance < M.headReach ? meadowDensity(distance, M) / M.headEvery : 0;
}

/**
 * The nearest a cell `ci`, `cj` cells from the kart's own can be to the
 * kart, which stands anywhere in its own cell.
 */
export function meadowCellNearest(ci: number, cj: number) {
  return Math.hypot(Math.max(0, Math.abs(ci) - 1), Math.max(0, Math.abs(cj) - 1));
}

/**
 * The patch's slots: each cell about the kart's (`ci` along s, `cj` along
 * t) with leaves and seeding stems enough for the densest the meadow can be
 * there, so a blade the meadow keeps is always drawn.
 */
export function getMeadowSlots(M: Meadow = BACK_ROAD_MEADOW) {
  const reach = Math.ceil(M.gone) + 1;
  const cells: Array<{ ci: number; cj: number; heads: number; leaves: number }> = [];
  for (let ci = -reach; ci <= reach; ci++) {
    for (let cj = -reach; cj <= reach; cj++) {
      const nearest = meadowCellNearest(ci, cj);
      const density = meadowDensity(nearest, M);
      if (density < M.least) continue;
      cells.push({ ci, cj, heads: Math.ceil(meadowHeadDensity(nearest, M) - 1e-9), leaves: Math.ceil(density - 1e-9) });
    }
  }
  return cells;
}

/**
 * The patch's mesh: per vertex, its slot (position: `ci`, `k`, `cj`) and
 * its part of its blade (colour: rise from foot to tip, 0 to 1 up a leaf
 * or a stalk and 1 to 2 up a head; side, −1 to 1 across it; 1 for a
 * seeding stem; 0). The vertex shader places and shapes it.
 */
export function getMeadowPatchGeometry(M: Meadow = BACK_ROAD_MEADOW) {
  const slots = getMeadowSlots(M);
  let leaves = 0;
  let heads = 0;
  for (const slot of slots) {
    leaves += slot.leaves;
    heads += slot.heads;
  }
  // Typed from the start, sized exactly: it is built while a kart drives.
  const vertices = leaves * 3 + heads * 7;
  const positions = new Float32Array(vertices * 3);
  const colors = new Float32Array(vertices * 4);
  const indices = new Uint16Array(leaves * 3 + heads * 9);
  let next = 0;
  let index = 0;
  const vertex = (ci: number, k: number, cj: number, rise: number, side: number, head: number) => {
    positions[next * 3] = ci;
    positions[next * 3 + 1] = k;
    positions[next * 3 + 2] = cj;
    colors[next * 4] = rise;
    colors[next * 4 + 1] = side;
    colors[next * 4 + 2] = head;
    return next++;
  };
  for (const { ci, cj, heads: stems, leaves: blades } of slots) {
    for (let k = 0; k < blades; k++) {
      indices[index++] = vertex(ci, k, cj, 0, -1, 0);
      indices[index++] = vertex(ci, k, cj, 0, 1, 0);
      indices[index++] = vertex(ci, k, cj, 1, 0, 0);
    }
    for (let k = 0; k < stems; k++) {
      // Its stalk, and its head's two triangles.
      indices[index++] = vertex(ci, k, cj, 0, -1, 1);
      indices[index++] = vertex(ci, k, cj, 0, 1, 1);
      indices[index++] = vertex(ci, k, cj, 1, 0, 1);
      const head = [vertex(ci, k, cj, 1, 0, 1), vertex(ci, k, cj, 1.5, 1, 1), vertex(ci, k, cj, 2, 0, 1), vertex(ci, k, cj, 1.5, -1, 1)];
      for (const corner of [0, 1, 2, 0, 2, 3]) indices[index++] = head[corner]!;
    }
  }
  return { colors, indices, positions, triangles: leaves * MEADOW_LEAF_TRIANGLES + heads * MEADOW_HEAD_TRIANGLES };
}

/**
 * How tall the meadow stands at a point of the road in front of the halt
 * (s below BACK_ROAD.levelAt; elsewhere the scene reads the road's own
 * surfaces): 1 on meadow, `short` on the mown verge, the grass between the
 * tracks and the old lane's lawn, and 0 on anything built (asphalt, the
 * tracks, the lay-by, the drain's channel). The shader's rule
 * (MEADOW_SURFACE_GLSL) is the same.
 */
export function meadowStandAt(s: number, t: number) {
  const R = BACK_ROAD;
  const F = BACK_ROAD_FITTINGS;
  const side = Math.abs(t);
  if (s < R.asphaltTo) return side <= R.asphaltHalf ? 0 : side <= R.asphaltHalf + R.verge ? BACK_ROAD_MEADOW.short : 1;
  if (s >= F.layBy.s[0] && s <= F.layBy.s[1] && t >= F.layBy.t[0] && t <= F.layBy.t[1]) return 0;
  if (s >= F.drain.from && t >= F.drain.t[0] && t <= F.drain.t[1]) return 0;
  if (side >= R.tracks[0] && side <= R.tracks[1]) return 0;
  return side <= R.mown ? BACK_ROAD_MEADOW.short : 1;
}

const float = (value: number) => (Number.isInteger(value) ? `${value}.0` : `${value}`);

/** meadowStandAt in GLSL, for s in [0, BACK_ROAD.levelAt). */
export const MEADOW_SURFACE_GLSL = /* glsl */ `
float meadowStandAt(float s, float t) {
  float side = abs(t);
  if (s < ${float(BACK_ROAD.asphaltTo)}) return side <= ${float(BACK_ROAD.asphaltHalf)} ? 0.0 : side <= ${float(BACK_ROAD.asphaltHalf + BACK_ROAD.verge)} ? ${float(BACK_ROAD_MEADOW.short)} : 1.0;
  if (s >= ${float(BACK_ROAD_FITTINGS.layBy.s[0])} && s <= ${float(BACK_ROAD_FITTINGS.layBy.s[1])} && t >= ${float(BACK_ROAD_FITTINGS.layBy.t[0])} && t <= ${float(BACK_ROAD_FITTINGS.layBy.t[1])}) return 0.0;
  if (s >= ${float(BACK_ROAD_FITTINGS.drain.from)} && t >= ${float(BACK_ROAD_FITTINGS.drain.t[0])} && t <= ${float(BACK_ROAD_FITTINGS.drain.t[1])}) return 0.0;
  if (side >= ${float(BACK_ROAD.tracks[0])} && side <= ${float(BACK_ROAD.tracks[1])}) return 0.0;
  return side <= ${float(BACK_ROAD.mown)} ? ${float(BACK_ROAD_MEADOW.short)} : 1.0;
}
`;

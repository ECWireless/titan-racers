import type { Vector3 } from "../enclosure/island-three";
import { RIVER_ROAD_END, RIVER_ROAD_WATER } from "./course-river-road-plan";

/** The river road's water as it is drawn: one mesh, for `riverWater` (course-surface-materials.ts). */
export type RiverRoadWater = {
  /** Each point's depth (meters), and its share of the whole at the far end: 1, thinning to 0. */
  colors: number[];
  indices: number[];
  normals: number[];
  positions: number[];
  /** Meters: u downstream, v across, as the course's water has them. */
  uvs: number[];
};

/**
 * The river's top, drawn on the floor's curve from inside the outlet's
 * arches to well past the road's end, bank to bank, its last stretch
 * thinning away into the river the land paints: rows across it, closer
 * together where the near bank bends at the boardwalk, with a column where
 * it is deepest. A skin of it runs in the channel from the
 * pipe. `edges` gives its two banks at x.
 */
export function buildRiverRoadWater({ edges, fall, fromEnd, floorAt, point, up }: {
  edges: (x: number) => { far: number; near: number };
  /** Its bed falls 1 in this from each edge. */
  fall: number;
  floorAt: (b: number) => number;
  fromEnd: (a: number, b: number) => [number, number];
  point: (x: number, z: number, h?: number) => Vector3;
  up: (x: number, z: number) => Vector3;
}): RiverRoadWater {
  const W = RIVER_ROAD_WATER;
  const out: RiverRoadWater = { colors: [], indices: [], normals: [], positions: [], uvs: [] };
  const vertex = (x: number, z: number, h: number, u: number, v: number, depth: number, share: number) => {
    const p = point(x, z, h);
    const n = up(x, z);
    out.positions.push(p.x, p.y, p.z);
    out.normals.push(n.x, n.y, n.z);
    out.uvs.push(u, v);
    out.colors.push(depth, share, 0, 1);
  };
  const rows: number[] = [W.from, 217];
  // The near bank bends beside the boardwalk (its edge moves with the path there).
  const bends = [750, 930] as const;
  while (rows[rows.length - 1]! < W.to - 1e-6) {
    const x = rows[rows.length - 1]!;
    rows.push(Math.min(W.to, x + (x > bends[0] && x < bends[1] ? 2 : 12)));
  }
  // Its depth falls evenly from each edge, which its shading takes
  // between points as it is, so a point at each edge and where it is
  // deepest is all it needs across, and one between, so its middle keeps
  // within 3 cm of the floor's curve.
  const deep = [0, 1.2] as const;
  const middles = 2;
  rows.forEach((x, row) => {
    const { far, near } = edges(x);
    const across = [
      ...deep.map((h) => [far + h * fall, h] as const),
      ...Array.from({ length: middles - 1 }, (_, k) => [far + 1.2 * fall + ((near - far - 2.4 * fall) * (k + 1)) / middles, 1.2] as const),
      ...[...deep].reverse().map((h) => [near - h * fall, h] as const),
    ];
    const share = Math.min(1, (W.to - x) / W.fade);
    for (const [z, depth] of across) vertex(x, z, 0, x, z, depth, share);
    if (row === 0) return;
    const n = across.length;
    for (let k = 0; k < n - 1; k++) {
      const [a, b] = [(row - 1) * n + k, row * n + k];
      // Wound to face up: x away, z to the south.
      out.indices.push(a, a + 1, b + 1, a, b + 1, b);
    }
  });
  // The skin in the channel, out from the pipe's ring to the river.
  const { channel: C } = RIVER_ROAD_END;
  const stops = [C.floor[0]![0], C.floor[1]![0], -13, C.floor[2]![0], -28, -35.4];
  const first = out.positions.length / 3;
  stops.forEach((b, row) => {
    const half = C.half + C.skin * C.side - 0.005;
    for (const a of [-half, 0, half]) vertex(...fromEnd(a, b), floorAt(b) + C.skin, -b, a, 0.12, 1);
    if (row === 0) return;
    for (let k = 0; k < 2; k++) {
      const [p, q] = [first + (row - 1) * 3 + k, first + row * 3 + k];
      out.indices.push(p, p + 1, q + 1, p, q + 1, q);
    }
  });
  return out;
}

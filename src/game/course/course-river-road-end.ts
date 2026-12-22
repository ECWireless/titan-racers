import type { BackRoadSurface } from "./course-back-road";
import { BACK_ROAD_HALT } from "./course-back-road";
import { RIVER_ROAD_END } from "./course-river-road-plan";

/** A place in a flat plan, in meters: the road's x and z, or the end's own `a` and `b`. */
export type PlanPoint = readonly [number, number];
/** A piece's four corners with their heights, as `slabOver` takes them (course-river-road.ts). */
export type Corners = Array<[number, number, number]>;

/**
 * The corners of a flat piece whose one edge runs from `p` to `q` and which
 * reaches `width` from it, on the side `toward` lies, over `plane`: square
 * to that edge on the plane itself, so its box ends exactly at it. Where two
 * slopes meet in a ridge, a piece laid so on each side, reaching down from
 * the ridge, never stands over the other.
 */
export function layFrom(p: PlanPoint, q: PlanPoint, toward: PlanPoint, width: number, plane: (x: number, z: number) => number): Corners {
  const run = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const [dx, dz] = [(q[0] - p[0]) / run, (q[1] - p[1]) / run];
  const side = Math.sign((toward[0] - p[0]) * -dz + (toward[1] - p[1]) * dx) || 1;
  const [nx, nz] = [-dz * side, dx * side];
  const [mx, mz] = [(p[0] + q[0]) / 2 + nx * 0.2, (p[1] + q[1]) / 2 + nz * 0.2];
  const e = 0.02;
  const gd = (plane(mx + dx * e, mz + dz * e) - plane(mx - dx * e, mz - dz * e)) / (2 * e);
  const gn = (plane(mx + nx * e, mz + nz * e) - plane(mx - nx * e, mz - nz * e)) / (2 * e);
  const k = (-gd * gn) / (1 + gd * gd);
  const [ex, ez] = [nx + k * dx, nz + k * dz];
  const h = plane(mx, mz);
  const at = (x: number, z: number): [number, number, number] => {
    const [ox, oz] = [x - mx, z - mz];
    return [x, z, h + gd * (ox * dx + oz * dz) + gn * (ox * nx + oz * nz)];
  };
  return [at(p[0], p[1]), at(p[0] + ex * width, p[1] + ez * width), at(q[0], q[1]), at(q[0] + ex * width, q[1] + ez * width)];
}

/** A flat piece of the end's ground, its corners in the pipe's frame. */
export type EndPiece = { corners: Corners; depth?: number; surface: BackRoadSurface };

/** A point of a drawn sheet, in the pipe's frame. */
export type EndCorner = { a: number; b: number };

/** How far over the floor the valley's way's paving ends (getRiverRoadEnd). */
const WAY_LIP = 0.1;

/**
 * The ground at the river road's end (RIVER_ROAD_END), in the pipe's own
 * frame: the channel from the pipe's mouth to the river, the paved slope
 * into it from the path, the bank's level top about them, and the valley's
 * way on its bank. `slope` is the river's edge's height at a place, falling
 * into the water; `bank` the bank's top; `deep` the bed.
 */
export function getRiverRoadEnd(slope: (a: number, b: number) => number, { bank, deep }: { bank: number; deep: number }) {
  const E = RIVER_ROAD_END;
  const { channel: C, paved, way } = E;
  const { bankSlope, wayWidth } = BACK_ROAD_HALT;
  const [p0, p1] = paved.b;
  const half = wayWidth / 2;
  /** Half the stone about the pipe under the way: the headwall's width. */
  const stone = BACK_ROAD_HALT.headwall.width / 2;

  const floorAt = (b: number) => {
    const stops = C.floor;
    if (b >= stops[0]![0]) return stops[0]![1];
    for (let k = 1; k < stops.length; k++) {
      const [b0, h0] = stops[k - 1]!;
      const [b1, h1] = stops[k]!;
      if (b >= b1) return h0 + ((h1 - h0) * (b - b0)) / (b1 - b0);
    }
    return stops[stops.length - 1]![1];
  };
  const sideAt = (a: number, b: number) => floorAt(b) + Math.max(0, Math.abs(a) - C.half) / C.side;
  const low = floorAt((p0 + p1) / 2);
  /** The channel's floor lies level from here to here, the paved slope's banks and all. */
  const [f1, f0] = [C.floor[1]![0], C.floor[2]![0]];
  /** The paved slope, carried on past its edges. */
  const slab = (a: number) => bank - ((bank - low) * (a - paved.from)) / (-C.half - paved.from);
  const pavedAt = (a: number, b: number) => (a > -C.half ? Infinity : slab(a) + Math.max(0, p0 - b, b - p1) / C.side);
  const topAt = (a: number) => bank * Math.min(1, Math.max(0, (E.edge + E.fall - a) / E.fall));
  // The way's paving runs down to the land at each end, but stops `WAY_LIP`
  // over the floor there and ends square: the land's coarse drawing stands
  // up to about 9 cm over the floor's curve between its points, and the
  // paving would sink under it, ending in points.
  const levelAt = (a: number) => {
    const level = Math.min(way.level, (a - way.a[0]) / way.ramp + way.level, (way.a[1] - a) / way.ramp + way.level);
    return level < 0 ? level : Math.max(level, WAY_LIP);
  };
  /**
   * The way's top along it: on each ramp straight between its ends'
   * heights, as its paving is drawn (`stones`) and laid (`pieces`), the lip
   * at its foot raising the whole line; `levelAt` elsewhere. Its sides fall
   * from it, drawn and solid alike.
   */
  const run = way.level * way.ramp;
  const wayTopAt = (a: number) => {
    const [w0, w1] = way.a;
    const ramp = a > w0 - run && a < w0 ? [w0 - run, w0] : a > w1 && a < w1 + run ? [w1, w1 + run] : null;
    if (!ramp) return levelAt(a);
    const [a0, a1] = ramp as [number, number];
    return levelAt(a0) + ((a - a0) * (levelAt(a1) - levelAt(a0))) / (a1 - a0);
  };
  const slopeOfWay = (a: number, b: number) => wayTopAt(a) - Math.max(0, Math.abs(b - way.b) - half) / bankSlope;
  /** The way's bank: level out to the pipe's mouths over the stone about it. */
  const wayAt = (a: number, b: number) => (Math.abs(a) < stone && b > 0 && b < BACK_ROAD_HALT.pipe.length ? way.level : slopeOfWay(a, b));
  /** The ground, before the way's bank is raised on it. */
  const groundAt = (a: number, b: number) => Math.max(-deep, Math.min(topAt(a), slope(a, b), sideAt(a, b), pavedAt(a, b)));

  /** Where `over` falls through 0 along b, between `from` (above it) and `to`. */
  const findB = (over: (b: number) => number, from: number, to: number) => {
    let [lo, hi] = [from, to];
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (over(mid) > 0) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  /** Where the river's edge stands `h` high at `a`. */
  const edgeAt = (a: number, h: number) => findB((b) => slope(a, b) - h, -20, -60);
  const brinkAt = (a: number) => edgeAt(a, topAt(a));
  /** Half the channel's width where its sides meet the bank's top. */
  const openAt = (b: number) => C.half + (bank - floorAt(b)) * C.side;
  // The channel's mouth on the river, on each side: where its side, the
  // bank's top, and the river's edge meet, and where its floor meets the edge.
  const mouthOf = (side: 1 | -1) => {
    const b = findB((at) => slope(side * openAt(at), at) - bank, -20, -60);
    return { foot: [side * C.half, findB((at) => slope(side * C.half, at) - floorAt(at), -20, -60)] as PlanPoint, top: [side * openAt(b), b] as PlanPoint };
  };
  const mouths = { left: mouthOf(-1), right: mouthOf(1) };
  /** The paved slope's side banks: how far past its edges they reach at `a`, up to the bank's top. */
  const wedge = (a: number) => Math.max(0, (bank - slab(a)) * C.side);
  const wedgeOpen = C.half + (bank - low) * C.side;
  const corner = wedge(-wedgeOpen);

  const pieces = (): EndPiece[] => {
    const out: EndPiece[] = [];
    const flatTo = 3.2;
    const add = (surface: BackRoadSurface, corners: Corners, depth?: number) => out.push({ corners, surface, ...(depth === undefined ? {} : { depth }) });
    /** A piece from an edge, in runs short enough to lie on the floor's curve. */
    const from = (surface: BackRoadSurface, p: PlanPoint, q: PlanPoint, toward: PlanPoint, width: number, plane: (a: number, b: number) => number) => {
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 6));
      const at = (k: number): PlanPoint => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n];
      for (let k = 0; k < n; k++) add(surface, layFrom(at(k), at(k + 1), toward, width, plane));
    };
    /** A rectangle of ground, in squares at most 6 m along b. */
    const tile = (surface: BackRoadSurface, [a0, a1]: PlanPoint, [b0, b1]: PlanPoint, plane: (a: number, b: number) => number, depth?: number) => {
      const n = Math.max(1, Math.ceil((b1 - b0) / 6));
      for (let k = 0; k < n; k++) {
        const [c0, c1] = [b0 + ((b1 - b0) * k) / n, b0 + ((b1 - b0) * (k + 1)) / n];
        add(surface, [[a0, c0, plane(a0, c0)], [a1, c0, plane(a1, c0)], [a0, c1, plane(a0, c1)], [a1, c1, plane(a1, c1)]], depth);
      }
    };
    const level = () => bank;
    // The channel: its floor, from the river's edge to the pipe's ring.
    const stops = C.floor.map(([b]) => b).reverse();
    const { left, right } = mouths;
    const river = Math.max(left.foot[1], right.foot[1]);
    from("concrete", left.foot, right.foot, [0, 0], 0.8, (_a, b) => floorAt(b));
    for (let k = 0; k < stops.length - 1; k++) tile("concrete", [-C.half, C.half], [k === 0 ? river : stops[k]!, stops[k + 1]!], (_a, b) => floorAt(b));
    tile("concrete", [-C.half, C.half], [stops[stops.length - 1]!, 0], (_a, b) => floorAt(b));
    // Its sides, each down from where it leaves the bank's top; none on the
    // path's side along the paved slope, which runs down to its floor.
    const rise = (side: 1 | -1) => (a: number, b: number) => floorAt(b) + (side * a - C.half) / C.side;
    const wide = (b: number) => (openAt(b) - C.half) * 1.02 + 0.03;
    const sideRun = (side: 1 | -1, b0: number, b1: number) =>
      from("concrete", [side * openAt(b0), b0], [side * openAt(b1), b1], [0, (b0 + b1) / 2], wide(Math.min(b0, b1)), rise(side));
    sideRun(1, right.top[1], f0);
    sideRun(1, f0, f1);
    sideRun(1, f1, 0);
    sideRun(-1, left.top[1], p0 - corner);
    sideRun(-1, p1 + corner, 0);
    for (const side of [1, -1] as const) {
      const { foot, top } = side > 0 ? right : left;
      // The ridge where its side meets the river's edge.
      from("concrete", top, foot, [0, top[1] + 1], 1.1, rise(side));
      from("short-grass", top, foot, [side * 6, foot[1] - 1], 1.8, slope);
    }
    // The river's edge going on down across its mouth, from its floor.
    const lip = Math.min(floorAt(left.foot[1]), floorAt(right.foot[1])) + 0.002;
    from("short-grass", [-3, edgeAt(-3, lip)], [3, edgeAt(3, lip)], [0, river - 5], 3.6, slope);
    // The paved slope, and its two low banks.
    tile("paving", [paved.from, -C.half], [p0, p1], (a) => slab(a));
    for (const [edge, way] of [[p0, -1], [p1, 1]] as const) {
      const lean = (a: number, b: number) => slab(a) + ((b - edge) * way) / C.side;
      const tip: PlanPoint = [-wedgeOpen, edge + way * corner];
      from("paving", [paved.from, edge], tip, [-4, edge - way], 0.8, lean);
      from("paving", tip, [-C.half, edge], [-3, edge], 0.6, lean);
      from("concrete", tip, [-C.half, edge], [0, edge + way], 0.6, rise(-1));
      // The bank's top along each.
      from("meadow", [paved.from, edge], tip, [-5, edge + way * 3], 2.4, level);
    }
    // The bank's top: beside the path, and either side of the channel.
    const joined = E_JOIN - 2;
    tile("meadow", [joined, paved.from], [p0 - 1, p1 + 1], level);
    tile("meadow", [joined, -openAt(-30)], [brinkAt(joined) + 7, p0 - corner - 0.01], level);
    tile("meadow", [joined, -openAt(p1)], [p1 + corner + 0.01, flatTo], level);
    const strip = (side: 1 | -1, b0: number, b1: number, reach = 4.5) => from("meadow", [side * openAt(b0), b0], [side * openAt(b1), b1], [side * 9, (b0 + b1) / 2], reach, level);
    strip(-1, left.top[1], p0 - corner);
    strip(-1, p1 + corner, 0);
    // Beyond the channel the river's brink leans in to it: strips narrow into
    // the corner, each only as far as the brink lets it reach.
    for (const reach of [4.5, 1.4, 0.4, 0.1]) strip(1, brinkAt(right.top[0] + reach), reach > 4 ? f0 : -28, reach);
    strip(1, f0, f1);
    strip(1, f1, 0, 3.6);
    // Over the hairline where those two, a hair askew, meet.
    from("meadow", [openAt(f1 - 0.2), f1 - 0.2], [openAt(f1 + 0.2), f1 + 0.2], [9, f1], 3.4, level);
    for (const side of [1, -1]) tile("meadow", [Math.min(side * stone, side * 5), Math.max(side * stone, side * 5)], [-0.4, flatTo], level);
    tile("meadow", [3.6, E.edge], [brinkAt(E.edge) + 0.02, flatTo], level);
    tile("meadow", [E.edge, E.edge + E.fall], [brinkAt(E.edge) + 0.02, flatTo], (a) => (bank * (E.edge + E.fall - a)) / E.fall);
    tile("meadow", [E.edge + E.fall, E.edge + E.fall + 3], [brinkAt(E.edge + E.fall) + 0.6, flatTo], () => 0);
    // Along the river: the bank's top to its brink, and the edge falling away.
    const brink = (a0: number, a1: number, top: (a: number, b: number) => number, reach: number, past = 0) => {
      const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 4));
      for (let k = 0; k < n; k++) {
        const [c0, c1] = [a0 + ((a1 - a0) * k) / n, a0 + ((a1 - a0) * (k + 1)) / n];
        const [p, q]: [PlanPoint, PlanPoint] = [[c0, brinkAt(c0)], [c1, brinkAt(c1)]];
        add("meadow", layFrom(p, q, [c0, 0], reach, top));
        const [q1]: [PlanPoint] = [[c1 + past, q[1] + (past * (q[1] - p[1])) / (c1 - c0)]];
        add("short-grass", layFrom(p, q1, [c0, -80], (bank + deep) * C.side, slope));
      }
    };
    brink(joined, left.top[0], level, 7.4);
    for (const reach of [3, 0.9, 0.25]) brink(right.top[0] + 0.19 * reach, E.edge, level, reach);
    brink(right.top[0], E.edge, level, 0.06);
    brink(E.edge, E.edge + E.fall, (a) => (bank * (E.edge + E.fall - a)) / E.fall, 3, 0.6);
    brink(E.edge + E.fall, E.edge + E.fall + 3, () => 0, 3);

    // The way on its bank: its paving, level over the pipe and falling to
    // the land at each end; its sides, down into the ground; none beside
    // the pipe's stone on the river's side, or the village's.
    const [w0, w1] = way.a;
    const thin = 0.25;
    const over = stone;
    for (const [a0, a1] of [[w0 - run, w0], [w0, -over], [over, w1], [w1, w1 + run]] as const) {
      tile("paving", [a0, a1], [way.b - half, way.b + half], wayTopAt);
      for (const side of [-1, 1]) {
        const edge = way.b + side * half;
        const fall = (a: number, b: number) => wayTopAt(a) - ((b - edge) * side) / bankSlope;
        const from0 = Math.max(a0, w0 - run);
        const deepest = (Math.max(wayTopAt(a0), wayTopAt(a1)) + 0.12) * bankSlope;
        const n = Math.max(1, Math.ceil((a1 - a0) / 9));
        for (let k = 0; k < n; k++) {
          const [c0, c1] = [from0 + ((a1 - from0) * k) / n, from0 + ((a1 - from0) * (k + 1)) / n];
          add("short-grass", layFrom([c0, edge], [c1, edge], [c0, edge + side * 5], deepest, fall));
        }
      }
    }
    tile("paving", [-over, over], [way.b - half, way.b + half], () => way.level, thin);
    tile("short-grass", [-over, over], [0, way.b - half], () => way.level, thin);
    tile("short-grass", [-over, over], [way.b + half, 18], () => way.level, thin);
    return out;
  };

  /**
   * What of it is drawn as grass, as sheets between lines of points, each
   * line as long as the next; `share` of the land's own paint at `a`.
   */
  const sheets = () => {
    const at = (a: number, b: number): EndCorner => ({ a, b });
    const bed = -0.9;
    const { left, right } = mouths;
    // From the river's bed up its edge and over the bank's top, on each side of the channel.
    const upTo = (columns: number[], [topA, topB]: PlanPoint, [footA, footB]: PlanPoint, last: "left" | "right") => {
      const add = (line: EndCorner[], end: EndCorner) => (last === "left" ? [...line, end] : [end, ...line]);
      return [
        add(columns.map((a) => at(a, edgeAt(a, bed))), at(footA, edgeAt(footA, bed))),
        add(columns.map((a) => at(a, edgeAt(a, 0))), at(footA, footB)),
        add(columns.map((a) => at(a, brinkAt(a))), at(topA, topB)),
      ];
    };
    const leftColumns = [E_JOIN, -8, -5];
    const rightColumns = [5, E.edge, E.edge + E.fall / 2, E.edge + E.fall, E.edge + E.fall + 3];
    const row = (columns: number[], b: number, side: 1 | -1, open = openAt(b)) => {
      const line = columns.map((a) => at(a, b));
      return side < 0 ? [...line, at(-open, b)] : [at(open, b), ...line];
    };
    const flatTo = 3.2;
    return [
      // The river's side of the paved slope.
      [...upTo(leftColumns, left.top, left.foot, "left"), row(leftColumns, -28, -1), row(leftColumns, -23, -1), [...leftColumns, -wedgeOpen].map((a) => at(a, p0 - (a <= paved.from ? 0 : wedge(a))))],
      // Beside its top.
      [[at(E_JOIN, p0), at(paved.from, p0)], [at(E_JOIN, p1), at(paved.from, p1)]],
      // From it to the way.
      [[...leftColumns, -wedgeOpen].map((a) => at(a, p1 + (a <= paved.from ? 0 : wedge(a)))), row(leftColumns, -3.5, -1), row(leftColumns, -0.4, -1), row(leftColumns, 0, -1, stone), row(leftColumns, flatTo, -1, stone)],
      // The far side of the channel.
      [...upTo(rightColumns, right.top, right.foot, "right"), row(rightColumns, -28, 1), row(rightColumns, f0, 1), row(rightColumns, (f0 + f1) / 2, 1), row(rightColumns, f1, 1), row(rightColumns, -0.4, 1), row(rightColumns, 0, 1, stone), row(rightColumns, flatTo, 1, stone)],
      // The bed at the channel's mouth.
      [[at(left.foot[0], edgeAt(left.foot[0], bed)), at(right.foot[0], edgeAt(right.foot[0], bed))], [at(...left.foot), at(...right.foot)]],
    ];
  };
  /** The way's two grassy sides, drawn, from its paving's edges into the ground. */
  const bankSheets = () => {
    const [w0, w1] = way.a;
    const rows = [w0 - run, w0 - run / 2, w0, w0 / 2 - 6, -7, -stone];
    const others = [stone, 7, w1, w1 + run / 2, w1 + run];
    return [-1, 1].flatMap((side) =>
      [rows, others].map((line) =>
        line.map((a) => {
          const edge = way.b + side * half;
          const foot = (wayTopAt(a) + 0.05) * bankSlope;
          return [0, 0.5, 1].map((share) => ({ a, b: edge + side * foot * share }));
        }),
      ),
    );
  };
  /** Its stone, drawn: each a flat four-cornered face (its corners in order round it), of the channel or the way. */
  const stones = () => {
    const out: Array<{ corners: Corners; kind: "channel" | "paving" }> = [];
    const face = (kind: "channel" | "paving", plane: (a: number, b: number) => number, ...corners: PlanPoint[]) => out.push({ corners: corners.map(([a, b]) => [a, b, plane(a, b)]), kind });
    const { left, right } = mouths;
    const floor = (_a: number, b: number) => floorAt(b);
    const bs = [-28, f0, (f0 + f1) / 2, f1, C.floor[0]![0], 0];
    face("channel", floor, left.foot, right.foot, [C.half, bs[0]!], [-C.half, bs[0]!]);
    for (let k = 0; k < bs.length - 1; k++) face("channel", floor, [-C.half, bs[k]!], [C.half, bs[k]!], [C.half, bs[k + 1]!], [-C.half, bs[k + 1]!]);
    const riseAt = (a: number, b: number) => floorAt(b) + (Math.abs(a) - C.half) / C.side;
    const side = (sign: 1 | -1, points: number[]) => {
      for (let k = 0; k < points.length - 1; k++) {
        const [b0, b1] = [points[k]!, points[k + 1]!];
        face("channel", riseAt, [sign * C.half, b0], [sign * openAt(b0), b0], [sign * openAt(b1), b1], [sign * C.half, b1]);
      }
    };
    for (const [sign, mouth] of [[-1, left], [1, right]] as const) face("channel", riseAt, mouth.foot, mouth.top, [sign * openAt(bs[0]!), bs[0]!], [sign * C.half, bs[0]!]);
    side(1, bs);
    side(-1, [bs[0]!, p0 - corner]);
    face("channel", riseAt, [-C.half, p0 - corner], [-wedgeOpen, p0 - corner], [-wedgeOpen, p0 - corner], [-C.half, p0]);
    face("channel", riseAt, [-C.half, p1], [-wedgeOpen, p1 + corner], [-wedgeOpen, p1 + corner], [-C.half, p1 + corner]);
    side(-1, [p1 + corner, C.floor[0]![0], 0]);
    const middle = (p0 + p1) / 2;
    face("paving", (a) => slab(a), [paved.from, p0], [-C.half, p0], [-C.half, middle], [paved.from, middle]);
    face("paving", (a) => slab(a), [paved.from, middle], [-C.half, middle], [-C.half, p1], [paved.from, p1]);
    for (const [edge, sign] of [[p0, -1], [p1, 1]] as const) {
      const lean = (a: number, b: number) => slab(a) + ((b - edge) * sign) / C.side;
      face("paving", lean, [paved.from, edge], [-C.half, edge], [-wedgeOpen, edge + sign * corner], [-wedgeOpen, edge + sign * corner]);
    }
    const [w0, w1] = way.a;
    const ends = [w0 - run, w0, 0, w1, w1 + run];
    const [b0, b1] = [way.b - half, way.b + half];
    for (let k = 0; k < ends.length - 1; k++) {
      face("paving", levelAt, [ends[k]!, b0], [ends[k + 1]!, b0], [ends[k + 1]!, way.b], [ends[k]!, way.b]);
      face("paving", levelAt, [ends[k]!, way.b], [ends[k + 1]!, way.b], [ends[k + 1]!, b1], [ends[k]!, b1]);
    }
    // Its square ends, each a steep bevel down into the land.
    for (const [end, out] of [[w0 - run, -1], [w1 + run, 1]] as const) {
      const bevel = (a: number) => WAY_LIP - (Math.abs(a - end) / 0.25) * (WAY_LIP + 0.05);
      face("paving", bevel, [end, b1], [end + out * 0.25, b1], [end + out * 0.25, b0], [end, b0]);
    }
    return out;
  };

  const waySurface = (b: number): BackRoadSurface => (Math.abs(b - way.b) <= half ? "paving" : "short-grass");
  const surfaceOf = (a: number, b: number): BackRoadSurface => {
    if (wayAt(a, b) > groundAt(a, b)) return waySurface(b);
    const cut = Math.min(sideAt(a, b), pavedAt(a, b));
    if (cut < Math.min(topAt(a), slope(a, b))) return sideAt(a, b) <= pavedAt(a, b) ? "concrete" : "paving";
    return slope(a, b) < topAt(a) ? "short-grass" : "meadow";
  };
  /** Whether the end's own ground lies at a place: the bank's top about the channel, or the way and its sides. */
  const holds = (a: number, b: number) =>
    (a >= E_JOIN && a <= E.edge + E.fall + 3 && b <= way.b && slope(a, b) > -deep) || (wayAt(a, b) > -0.05 && b >= 2);

  return { bankAt: slopeOfWay, bankSheets, floorAt, groundAt, holds, pieces, sheets, stones, surfaceOf, wayAt, waySurface };
}

/** The end's ground begins at this `a`, where the path's own rows leave off. */
export const E_JOIN = -11;

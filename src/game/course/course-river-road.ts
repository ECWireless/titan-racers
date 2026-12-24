import { type CourseSite, getValleyPlace } from "../enclosure/course-sites";
import { plantCourseTrees, plantTree, type RoadTreePlanting } from "../enclosure/enclosure-structures";
import { CLEARING_RADIUS, riverAcross, riverHalfWidth } from "../enclosure/habitat-land";
import { add, cross, dot, scaled, type Vector3 } from "../enclosure/island-three";
import { BACK_ROAD_FALL_DEPTH } from "../physics/rotating-habitat";
import {
  BACK_ROAD_COLORS,
  BACK_ROAD_FINISH_CODES,
  BACK_ROAD_FINISH_SEED,
  BACK_ROAD_HALT,
  type BackRoadBeech,
  type BackRoadBox,
  type BackRoadFreeDriveRule,
  type BackRoadGeometry,
  type BackRoadModel,
  type BackRoadSlab,
  type BackRoadSurface,
} from "./course-back-road";
import { RIVER_ROAD_MEADOW } from "./course-back-road-meadow";
import { COURSE_CLEARING_FENCE, COURSE_CLEARING_GROUND, getClearingFloor, getClearingFootprint } from "./course-clearing";
import type { CourseDocument } from "./course-document";
import { hashString, random } from "./course-math";
import { getParkShadeTreeTrunk } from "./course-park-geometry";
import { isInBore, pipeEnd, toPipe } from "./course-pipe";
import { buildRiverRoadThings } from "./course-river-road-built";
import { type Corners, E_JOIN, getRiverRoadEnd, layFrom, type PlanPoint } from "./course-river-road-end";
import { getRiverRoadLampPlaces, RIVER_ROAD_LAMP } from "./course-river-road-lamps";
import {
  hasRiverRoad,
  RIVER_ROAD_BOARDWALK,
  RIVER_ROAD_BRIDGE,
  RIVER_ROAD_END,
  RIVER_ROAD_FREE_DRIVE,
  RIVER_ROAD_GATEWAY,
  RIVER_ROAD_LANDING,
  RIVER_ROAD_OUTLET,
  RIVER_ROAD_PLAN,
  RIVER_ROAD_WATER,
} from "./course-river-road-plan";
import { buildRiverRoadWater } from "./course-river-road-water";
import { layWayFence, PAST_WAY_FENCE } from "./course-way-fence";

/**
 * The river road's cross-section and its stretches (course-river-road-plan.ts
 * has its line), in meters. `t` runs across the path, positive to the left
 * of a kart driving out from the park; after the bridge the river is on
 * that side.
 */
export const RIVER_ROAD = {
  /** The bank beside the river: its top above the floor (the water's level). */
  bank: 0.5,
  /**
   * The bank's top is level to `shoulder` either side of the path and falls
   * to the land at the band's edge; on the river's side it is level to the
   * water's edge, but past `wide[0]` (at the road's end, where the river
   * leaves it), where it falls to the land by `wide[1]`.
   */
  shoulder: 3.2,
  wide: [22, 29],
  /** Real ground out to here either side. */
  band: 13.5,
  /** The river's edge falls 1 in `fall` to this deep under water. */
  fall: 3,
  deep: 1.2,
  /** The bank rises 1 in `rise` along the path before the bridge, done `level` before it. */
  rise: 48,
  level: 7,
  /** Half the path's width, half the service track's, and the mown grass's outer edge. */
  path: 1.25,
  track: 0.9,
  mown: 2.25,
  /** Under the boardwalk the ground is mud this far below the bank's top. */
  mud: 0.4,
  /** Where the water's edge comes near the path, it keeps this far from its middle to the bank's brink. */
  brink: 1.6,
  /** The river's bed is drawn this deep, where the water over it is as dark as the land's own. */
  bed: 0.9,
  /** Past the plan's end the bank's top runs on this far, under the way's bank, then falls to the land 1 in `endFall`. */
  end: 3,
  endFall: 14,
} as const;

/** Half the boardwalk's width across its edges' outer faces. */
const RIVER_ROAD_BOARDWALK_HALF = RIVER_ROAD_BOARDWALK.width / 2 + RIVER_ROAD_BOARDWALK.edge;

/** A kart out of the water is set back no farther than `reach` across from where it went in, `inset` in from the ground's edge, if the path's middle is farther (returnPlace). */
const RETURN = { inset: 2, reach: 18 } as const;
/** The path's sampled line: a point every `STEP` meters, in blocks for the nearest-point search. */
const STEP = 0.5;
const BLOCK = 16;
/** The line is smoothed over about this far (meters), so its parts join with no kink. */
const SMOOTH = 1.2;
/** How far the line runs on, straight, past each end. */
const RUN_ON = 14;

// What lies over what, in meters: the path stands a hair over the mown grass,
// that over the meadow, and that over the bank's own pieces beneath, so
// where pieces overlap a wheel always meets the right one; none is a step
// a kart could feel. Over the clearing's lawn the path lies `lawn` above it.
const LIFT = { lawn: 0.0025, meadow: 0, mown: 0.001, path: 0.002, under: -0.0015 } as const;
/** A piece's depth. */
const DEPTH = 0.5;
/** Rows of pieces: at most this long, and turning at most this much (radians). */
const ROW = { length: 6, turn: 0.1 } as const;
const SLICE_LENGTH = 9;
/** Where the distant view's trees are looked for about it: in the plan's x and z, a few strips of x at a time. */
const TREES_NEAR = { across: [-120, 260], along: [215, 1190], strips: 10 } as const;

const sub = (a: Vector3, b: Vector3) => add(a, b, -1);
const length = (a: Vector3) => Math.hypot(a.x, a.y, a.z);
const unit = (a: Vector3) => scaled(a, 1 / length(a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, from: number, to: number) => Math.min(Math.max(x, from), to);

type Plan = [x: number, z: number];

/** A smooth curve through points, as the layout draws it: 24 steps a span. */
function spline(points: readonly Plan[]): Plan[] {
  const ends = (p: Plan, q: Plan): Plan => [2 * p[0] - q[0], 2 * p[1] - q[1]];
  const all = [ends(points[0]!, points[1]!), ...points, ends(points[points.length - 1]!, points[points.length - 2]!)];
  const out: Plan[] = [];
  for (let i = 1; i < all.length - 2; i++) {
    const [p0, p1, p2, p3] = [all[i - 1]!, all[i]!, all[i + 1]!, all[i + 2]!];
    for (let k = 0; k < 24; k++) {
      const t = k / 24;
      const at = (c: 0 | 1) =>
        0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t ** 3);
      out.push([at(0), at(1)]);
    }
  }
  return [...out, points[points.length - 1]!];
}

/** Points every `step` along a polyline, from its start. */
function resample(points: readonly Plan[], step: number): Plan[] {
  const out: Plan[] = [];
  let owed = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [p, q] = [points[i]!, points[i + 1]!];
    const run = Math.hypot(q[0] - p[0], q[1] - p[1]);
    while (owed < run) {
      out.push([lerp(p[0], q[0], owed / run), lerp(p[1], q[1], owed / run)]);
      owed += step;
    }
    owed -= run;
  }
  return out;
}

/**
 * The path's frame, in plan: `s` meters along the line down its middle and
 * `t` across it, square to the line there, positive to the left going out.
 * `at` gives the line's point and direction; `find` the place (s, t) of a
 * plan point: the nearest point of the line, looked for over blocks of it,
 * each passed over when all of it lies farther than one already found, then
 * solved for exactly, so `at` and `find` agree to rounding. That holds
 * wherever a point has one nearest place on the line: inside a bend, short
 * of the bend's middle.
 */
function createPathFrame(line: Plan[]) {
  const count = line.length;
  const x = Float64Array.from(line, (p) => p[0]);
  const z = Float64Array.from(line, (p) => p[1]);
  const dx = new Float64Array(count);
  const dz = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const [a, b] = [Math.max(i - 1, 0), Math.min(i + 1, count - 1)];
    const run = Math.hypot(x[b]! - x[a]!, z[b]! - z[a]!);
    dx[i] = (x[b]! - x[a]!) / run;
    dz[i] = (z[b]! - z[a]!) / run;
  }
  const blocks = Math.ceil(count / BLOCK);
  const bx = new Float64Array(blocks);
  const bz = new Float64Array(blocks);
  const br = new Float64Array(blocks);
  for (let b = 0; b < blocks; b++) {
    const [from, to] = [b * BLOCK, Math.min((b + 1) * BLOCK, count) - 1];
    bx[b] = (x[from]! + x[to]!) / 2;
    bz[b] = (z[from]! + z[to]!) / 2;
    for (let i = from; i <= to; i++) br[b] = Math.max(br[b]!, Math.sqrt((x[i]! - bx[b]!) ** 2 + (z[i]! - bz[b]!) ** 2));
  }
  // The line at sample `i + u`: past either end it runs on straight.
  const place = { x: 0, z: 0, dx: 0, dz: 0 };
  const sample = (at: number) => {
    const i = clamp(Math.floor(at), 0, count - 2);
    const u = at - i;
    const k = clamp(u, 0, 1);
    let [tx, tz] = [lerp(dx[i]!, dx[i + 1]!, k), lerp(dz[i]!, dz[i + 1]!, k)];
    const run = Math.sqrt(tx * tx + tz * tz);
    tx /= run;
    tz /= run;
    const past = (u - k) * STEP;
    place.x = lerp(x[i]!, x[i + 1]!, k) + tx * past;
    place.z = lerp(z[i]!, z[i + 1]!, k) + tz * past;
    place.dx = tx;
    place.dz = tz;
    return place;
  };
  /** Into `out`: the sample place of a plan point, and how far it lies to the left there. */
  const find = (px: number, pz: number, out: { s: number; t: number }) => {
    // The nearest block's middle first, so most others are passed over.
    let first = 0;
    let least = Infinity;
    for (let b = 0; b < blocks; b++) {
      const d = (px - bx[b]!) ** 2 + (pz - bz[b]!) ** 2;
      if (d < least) {
        least = d;
        first = b;
      }
    }
    let best = Infinity;
    let at = 0;
    for (let k = -1; k < blocks; k++) {
      const b = k < 0 ? first : k;
      if (k === first) continue;
      const reach = Math.sqrt((px - bx[b]!) ** 2 + (pz - bz[b]!) ** 2) - br[b]!;
      if (reach > 0 && reach * reach > best) continue;
      const to = Math.min((b + 1) * BLOCK, count);
      for (let i = b * BLOCK; i < to; i++) {
        const d = (px - x[i]!) ** 2 + (pz - z[i]!) ** 2;
        if (d < best) {
          best = d;
          at = i;
        }
      }
    }
    // How far along the line's direction at `where` the point lies ahead of it: none at its place.
    const ahead = (where: number) => {
      const p = sample(where);
      return (px - p.x) * p.dx + (pz - p.z) * p.dz;
    };
    if (at === 0 || at === count - 1) {
      const over = ahead(at);
      if (at === 0 ? over < 0 : over > 0) at += over / STEP;
    }
    if (at >= 0 && at <= count - 1) {
      let [lo, hi] = [Math.max(at - 1, 0), Math.min(at + 1, count - 1)];
      let [flo, fhi] = [ahead(lo), ahead(hi)];
      if (flo > 0 && fhi < 0) {
        // The secant's root, held between the two samples.
        for (let k = 0; k < 12; k++) {
          const mid = lo + ((hi - lo) * flo) / (flo - fhi);
          const f = ahead(mid);
          at = mid;
          if (Math.abs(f) < 1e-9) break;
          if (f > 0) {
            lo = mid;
            flo = f;
            fhi *= 0.5;
          } else {
            hi = mid;
            fhi = f;
            flo *= 0.5;
          }
        }
      } else at = flo <= 0 ? lo : hi;
    }
    const p = sample(at);
    out.s = at * STEP;
    out.t = (px - p.x) * p.dz - (pz - p.z) * p.dx;
    return out;
  };
  return { find, sample };
}

type RiverRoadCourse = Pick<CourseDocument, "enclosure"> & Pick<CourseSite, "courseId">;

/** A new empty geometry. */
const emptyGeometry = (): BackRoadGeometry => ({ colors: [], indices: [], normals: [], positions: [], uvs: [], uvs1: [] });

/** Whether a course position is out on the clearing's lawn, past the park's walls. */
export function isOutsideParkWalls(enclosure: CourseDocument["enclosure"], { x, z }: { x: number; z: number }) {
  const footprint = getClearingFootprint(enclosure);
  return footprint !== null && (-x < footprint.a[0] || -x > footprint.a[1] || z < footprint.s[0] || z > footprint.s[1]);
}

/**
 * The river road, Falls View Park's half of the back road, worked out from
 * the habitat and the approved plan (course-river-road-plan.ts): a worn
 * service track from the storm drain along the foot of the park's wall and
 * over the lawn to a gateway in its fence; a path of firm gravel over the
 * meadow; the span of a bridge, left open; the far bank, a wood, wet ground
 * under a boardwalk, and an open bank to the valley's way. It has the
 * village's road's own shape (getBackRoad), so one builder makes both
 * (course-back-road-scene.ts): a frame of `s` along the path's middle and
 * `t` across it (left positive), its ground in pieces and in drawn slices,
 * and its trees. Null for a course without it, or while it is closed.
 *
 * The land out there is bare and flat at the habitat's floor, so every
 * height is the road's own: none over the meadow, then a low bank beside
 * the river. All its ground is flat pieces, their edges laid along each
 * brink, so pieces meet with no step.
 */
export function getRiverRoad(course: RiverRoadCourse) {
  if (!hasRiverRoad(course.enclosure)) return null;
  const steps = riverRoadSteps(course);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * The working out of the river road (getRiverRoad), stopping between steps
 * of a millisecond or two, so a race can spread it over its frames
 * (course-back-road-scene.ts).
 */
export function* riverRoadSteps(course: RiverRoadCourse) {
  const enclosure = course.enclosure;
  const R = RIVER_ROAD;
  const { floor, frame, radius, up } = getClearingFloor(enclosure);
  const valley = getValleyPlace(enclosure);
  const seed = valley.valley + 1;
  const site: CourseSite = { courseId: course.courseId, enclosure };

  // The plan's x runs away from the sunward cap, its z round the floor: a
  // plan point (x, z) is the clearing's (−x, z).
  const point = (x: number, z: number, h = 0) => add(floor(-x, z), up(-x, z), h);
  const river = (x: number) => riverAcross(valley.axial - x, seed) - valley.across;
  const half = (x: number) => riverHalfWidth(valley.axial - x, seed);
  /** The river's two banks across the plan: the park's side, and the far side, which the path follows. */
  const parkBank = (x: number) => river(x) - half(x);
  const nearBank = (x: number) => river(x) + half(x);

  // The line down the path's middle: the plan's parts end to end, run on
  // straight at both ends, and smoothed a little.
  const raw: Plan[] = [];
  const named: Partial<Record<(typeof RIVER_ROAD_PLAN.parts)[number]["name"], Plan>> = {};
  for (const part of RIVER_ROAD_PLAN.parts) {
    const points = part.points.map((p): Plan => ("bank" in p ? [p.bank[0], nearBank(p.bank[0]) + p.bank[1]] : [p[0], p[1]]));
    named[part.name] ??= points[0]!;
    raw.push(...(part.straight ? points : spline(points)));
  }
  const last = raw[raw.length - 1]!;
  const beyond = (p: Plan, q: Plan): Plan => {
    const run = Math.hypot(p[0] - q[0], p[1] - q[1]);
    return [p[0] + ((p[0] - q[0]) / run) * RUN_ON, p[1] + ((p[1] - q[1]) / run) * RUN_ON];
  };
  yield;
  const whole = resample([beyond(raw[0]!, raw[1]!), ...raw, beyond(last, raw[raw.length - 3]!)], STEP);
  const reach = Math.ceil((3 * SMOOTH) / STEP);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, k) => Math.exp(-0.5 * (((k - reach) * STEP) / SMOOTH) ** 2));
  const total = weights.reduce((sum, w) => sum + w, 0);
  const smooth = whole.map((p, i): Plan => {
    if (i < reach || i >= whole.length - reach) return p;
    let [px, pz] = [0, 0];
    for (let k = -reach; k <= reach; k++) {
      px += (whole[i + k]![0] * weights[k + reach]!) / total;
      pz += (whole[i + k]![1] * weights[k + reach]!) / total;
    }
    return [px, pz];
  });
  yield;
  const path = createPathFrame(resample(smooth, STEP));
  const found = { s: 0, t: 0 };
  const start = path.find(raw[0]![0], raw[0]![1], found).s;
  /** The road place of a plan point. */
  const toPlace = (x: number, z: number, out: { s: number; t: number } = { s: 0, t: 0 }) => {
    path.find(x, z, out);
    out.s -= start;
    return out;
  };
  /** The plan point of a road place. */
  const planAt = (s: number, t: number): Plan => {
    const p = path.sample((s + start) / STEP);
    return [p.x + p.dz * t, p.z - p.dx * t];
  };
  yield;
  const station = (name: keyof typeof named) => toPlace(...named[name]!).s;
  const S = {
    board: station("board"),
    bridge: station("bridge"),
    end: toPlace(...last).s,
    gateway: station("meadow"),
    landing: station("landing"),
    last: station("last"),
    open: station("open"),
    turn: station("turn"),
    wood: station("wood"),
  };
  const level = S.bridge - R.level;
  const endFrom = S.end + R.end;
  const midRiver = (S.bridge + S.turn) / 2;

  // Where the path comes near the water, or out over it on the boardwalk,
  // the bank's edge goes with it: how far the water's edge is moved from
  // the river's own bank there, by x.
  const shiftFrom = planAt(S.board - 40, 0)[0];
  const shiftTo = planAt(S.landing + 40, 0)[0];
  const shifts = new Float64Array(Math.ceil((shiftTo - shiftFrom) / 0.5) + 2);
  for (let s = S.board - 42, k = 0; k < shifts.length; s += 0.1) {
    const [x, z] = planAt(s, 0);
    while (k < shifts.length && x >= shiftFrom + k * 0.5) {
      shifts[k] = Math.min(0, z - nearBank(x) - R.brink - R.bank * R.fall);
      k += 1;
    }
  }
  const shift = (x: number) => {
    const at = (x - shiftFrom) / 0.5;
    if (at <= 0 || at >= shifts.length - 1) return 0;
    const k = Math.floor(at);
    return lerp(shifts[k]!, shifts[k + 1]!, at - k);
  };
  /** The river's edge's slope, as a height at any plan point: 0 at the water's edge. */
  const slopeAt = (x: number, z: number, far: boolean) => (far ? z - nearBank(x) - shift(x) : parkBank(x) - z) / R.fall;

  // The road's end (course-river-road-end.ts), in the pipe's own frame.
  const pipeWay = (() => {
    const [[mx, mz], [bx, bz]] = [RIVER_ROAD_END.mouth, RIVER_ROAD_END.back];
    const run = Math.hypot(bx - mx, bz - mz);
    return { x: (bx - mx) / run, z: (bz - mz) / run };
  })();
  /** The plan point of a place in the pipe's frame, and back. */
  const fromEnd = (a: number, b: number): Plan => [
    RIVER_ROAD_END.mouth[0] + a * pipeWay.z + b * pipeWay.x,
    RIVER_ROAD_END.mouth[1] - a * pipeWay.x + b * pipeWay.z,
  ];
  const toEnd = (x: number, z: number): Plan => {
    const [dx, dz] = [x - RIVER_ROAD_END.mouth[0], z - RIVER_ROAD_END.mouth[1]];
    return [dx * pipeWay.z - dz * pipeWay.x, dx * pipeWay.x + dz * pipeWay.z];
  };
  const ending = getRiverRoadEnd((a, b) => slopeAt(...fromEnd(a, b), true), { bank: R.bank, deep: R.deep });

  /** How much of the bank's height the ground keeps at `t` across it (below 0 past the band). */
  const across = (t: number, far: boolean) => {
    const [from, to] = far && t > 0 ? R.wide : [R.shoulder, R.band];
    return Math.min(1, (to - Math.abs(t)) / (to - from));
  };
  /** The bank's top, before the river's edge cuts it: sloped at each end, below the floor past them. */
  const bankAt = (s: number, t: number) => {
    const far = s > midRiver;
    return R.bank * across(t, far) - (far ? Math.max(0, s - endFrom) / R.endFall : Math.max(0, level - s) / R.rise);
  };
  /** How far the ground under the boardwalk lies below the bank, falling 1 in 3 from its ends and its land side. */
  const dropAt = (s: number, t: number) =>
    s < S.board - 3 || s > S.landing + 3 ? 0 : Math.max(0, Math.min(R.mud, pastBreak(S.board, 1, s, t) / R.fall, pastBreak(S.landing, -1, s, t) / R.fall, (t + R.shoulder) / R.fall));
  // At each of its ends the path bends, so there the fall is measured
  // straight out from the end, square to the path at it: one flat slope.
  const breaks = new Map([S.board, S.landing].map((at) => [at, { ...path.sample((at + start) / STEP) }]));
  const pastBreak = (at: number, way: 1 | -1, s: number, t: number) => {
    if (Math.abs(s - at) > 3) return (s - at) * way;
    const from = breaks.get(at)!;
    const [x, z] = planAt(s, t);
    return ((x - from.x) * from.dx + (z - from.z) * from.dz) * way;
  };

  /** The ground's top, before the river's edge cuts it. */
  const topAt = (s: number, t: number) => Math.max(0, bankAt(s, t)) - dropAt(s, t);
  /** From here on the road's end may lie beside the path. */
  const endNear = S.end - 80;

  /** The ground's height above the floor at a road place, before the way's bank is raised on it. */
  const groundAt = (s: number, t: number) => {
    const [x, z] = planAt(s, t);
    if (s > endNear) {
      const [a, b] = toEnd(x, z);
      if (a > E_JOIN) return ending.groundAt(a, b);
    }
    return Math.max(-R.deep, Math.min(topAt(s, t), slopeAt(x, z, s > midRiver)));
  };
  /** The ground's height above the floor at a road place: the way's bank and all. */
  const height = (s: number, t: number) => {
    const ground = groundAt(s, t);
    if (s < endNear) return ground;
    const [a, b] = toEnd(...planAt(s, t));
    return b > 0 ? Math.max(ground, ending.wayAt(a, b)) : ground;
  };

  /** Where `over` falls through 0 between `from`, where it is above it, and `to`, where it is not. */
  const crossing = (over: (at: number) => number, from: number, to: number) => {
    let [lo, hi, above, below] = [from, to, over(from), over(to)];
    if (above <= 0) return from;
    for (let k = 0; k < 40 && Math.abs(hi - lo) > 1e-5; k++) {
      // The straight line's guess, and the middle every third time.
      const at = k % 3 === 2 ? (lo + hi) / 2 : lo + ((hi - lo) * above) / (above - below);
      const now = over(at);
      if (now > 0) {
        lo = at;
        above = now;
        below *= 0.5;
      } else {
        hi = at;
        below = now;
        above *= 0.5;
      }
      if (Math.abs(now) < 1e-6) return at;
    }
    return (lo + hi) / 2;
  };
  // The brink: where the bank's top meets the river's edge, along the path's
  // left after the bridge. At a road distance, how far left it lies, and
  // how far the water does.
  const brinkAt = (s: number) => {
    const over = (t: number) => {
      const [x, z] = planAt(s, t);
      return slopeAt(x, z, true) - topAt(s, t);
    };
    const most = R.wide[1];
    return over(most) > 0 ? most : crossing(over, 0, most);
  };
  const brinks = new Map<number, number>();
  /** How far left the drawn ground's flat part ends at `s`: at the brink, or inside the square turn at its middle. */
  const brink = (s: number) => {
    let kept = brinks.get(s);
    if (kept === undefined) brinks.set(s, (kept = s < S.open ? 5.5 : Math.min(brinkAt(s), s > endNear ? joinAt(s) : Infinity)));
    return kept;
  };
  /** How far left of the path at `s` its own ground gives way to the end's (E_JOIN), which lies straight across. */
  const joinAt = (s: number) => {
    const over = (t: number) => E_JOIN - toEnd(...planAt(s, t))[0];
    return over(R.wide[1]) > 0 ? R.wide[1] : crossing(over, 0, R.wide[1]);
  };

  /**
   * The path's place where a line at `t` meets the brink across the path's
   * end at the bridge, near `s`, and the water beyond it, going out by `way`.
   */
  const acrossEnds = (t: number, s: number, far: boolean, way: 1 | -1) => {
    const slope = (at: number) => slopeAt(...planAt(at, t), far);
    const [near, out] = [s - way * 2, s + way * 9];
    return { brink: crossing((at) => slope(at) - Math.max(0, bankAt(at, t)), near, out), bed: crossing((at) => slope(at) + R.bed, near, out), water: crossing(slope, near, out) };
  };

  // Where the brink passes from the path's ground to the end's.
  const joinFrom = crossing((s) => joinAt(s) - brinkAt(s), S.end - 60, S.end - 10);

  yield;
  // The clearing's lawn, strip by strip as its pieces are laid
  // (buildClearingGround): each strip is flat between its two edges on the
  // floor, so it stands a hair over the floor's curve between them.
  const footprint = getClearingFootprint(enclosure)!;
  const strips = (() => {
    const { stripWidth } = COURSE_CLEARING_GROUND;
    const stops = [-CLEARING_RADIUS, footprint.s[0], footprint.s[1], CLEARING_RADIUS];
    const out: number[] = [];
    for (let k = 0; k < 3; k++) {
      const [from, to] = [stops[k]!, stops[k + 1]!];
      const n = Math.ceil((to - from) / stripWidth - 1e-9);
      for (let i = 0; i < n; i++) out.push(from + ((to - from) * i) / n);
    }
    return [...out, CLEARING_RADIUS];
  })();
  const stripOf = (z: number) => {
    let k = 0;
    while (k < strips.length - 2 && z >= strips[k + 1]!) k++;
    return k;
  };
  /** A strip's flat top above the floor at `z`, carried on past its edges. */
  const lawnAt = (strip: number, z: number) => ((z - strips[strip]!) * (strips[strip + 1]! - z)) / (2 * radius);
  const chord = (z: number) => Math.sqrt(Math.max(CLEARING_RADIUS ** 2 - z * z, 0));
  /** How far a plan point lies outside the drawn lawn's edge, on the road's side of the park. */
  const pastLawn = (x: number, z: number) => {
    const k = stripOf(z);
    const [z0, z1] = [strips[k]!, strips[k + 1]!];
    return x - lerp(chord(z0), chord(z1), (z - z0) / (z1 - z0));
  };
  /** Where a line at `t` across the path leaves the drawn lawn. */
  const lawnEnds = (t: number) => {
    return crossing((s) => -pastLawn(...planAt(s, t)), S.gateway - 25, S.gateway + 25);
  };
  // The lawn's slabs reach a little past its drawn edge: the path lies over them until here.
  const offLawn = lawnEnds(0) + 2;
  // The band's first row: under the lawn, whose slabs lie over it there.
  const bandFrom = Math.min(lawnEnds(-R.band), lawnEnds(R.band)) - 4;
  // The landing's gravel apron, along the path and across it.
  const apron = {
    from: toPlace(RIVER_ROAD_LANDING.apron[0], nearBank(RIVER_ROAD_LANDING.apron[0]) + 4.5).s,
    left: RIVER_ROAD_LANDING.apronT[1],
    right: RIVER_ROAD_LANDING.apronT[0],
    to: toPlace(RIVER_ROAD_LANDING.apron[1], nearBank(RIVER_ROAD_LANDING.apron[1]) + 4.5).s,
  };
  const trackHalf = (s: number) => lerp(R.track, R.path, clamp((s - S.gateway + 8) / 8, 0, 1));

  /** What a road place is driven as. */
  const surfaceAt = (s: number, t: number): BackRoadSurface => {
    const [x, z] = planAt(s, t);
    if (s < offLawn && pastLawn(x, z) < 0) return Math.abs(t) <= trackHalf(s) ? "paving" : "lawn";
    const far = s > midRiver;
    if (s > endNear) {
      const [a, b] = toEnd(x, z);
      if (a > E_JOIN && t > R.path) return ending.surfaceOf(a, b);
      if (ending.wayAt(a, b) > Math.max(0, bankAt(s, t))) return ending.waySurface(b);
    }
    if (slopeAt(x, z, far) < topAt(s, t)) return "short-grass";
    if (s > apron.from && s < apron.to && t > apron.right && t < apron.left) return "paving";
    if (s > S.board && s < S.landing) return "meadow";
    return Math.abs(t) <= R.path ? "paving" : Math.abs(t) <= R.mown ? "short-grass" : "meadow";
  };

  // The rows its pieces are laid in, along the path: short where it bends.
  const rowsBetween = (from: number, to: number, most: number = ROW.length, stops: readonly number[] = [], turn: number = ROW.turn) => {
    const out = [from];
    const ends = [...stops.filter((stop) => stop > from + 0.05 && stop < to - 0.05), to];
    for (const end of ends) {
      while (out[out.length - 1]! < end - 1e-6) {
        const s0 = out[out.length - 1]!;
        const p = path.sample((s0 + start) / STEP);
        const [dx, dz] = [p.dx, p.dz];
        let s1 = s0 + 0.5;
        while (s1 < end && s1 - s0 < most) {
          const q = path.sample((s1 + 0.25 + start) / STEP);
          if (Math.abs(Math.atan2(dx * q.dz - dz * q.dx, dx * q.dx + dz * q.dz)) > turn) break;
          s1 += 0.25;
        }
        // No sliver of a row before an end.
        out.push(end - s1 < 0.4 ? end : s1);
      }
    }
    return out;
  };

  type Piece = { s: number; slab: () => BackRoadSlab };
  const pieces: Piece[] = [];
  /**
   * A flat piece over four plan corners with their heights, in order: two at
   * its start, two at its end, the first of each pair on the same side; it
   * covers all four.
   */
  const slabOver = (corners: Corners, surface: BackRoadSurface, depth: number = DEPTH): BackRoadSlab => {
    const [p00, p01, p10, p11] = corners.map(([x, z, h]) => point(x, z, h)) as [Vector3, Vector3, Vector3, Vector3];
    let normal = cross(sub(p11, p00), sub(p10, p01));
    const [x, z] = corners[0]!;
    normal = scaled(normal, (dot(normal, up(-x, z)) < 0 ? -1 : 1) / length(normal));
    const along = sub(add(p10, p11), add(p00, p01));
    const right = unit(sub(along, scaled(normal, dot(along, normal))));
    const forward = cross(right, normal);
    const middle = scaled(add(add(p00, p01), add(p10, p11)), 0.25);
    const r = [p00, p01, p10, p11].map((p) => dot(sub(p, middle), right));
    const f = [p00, p01, p10, p11].map((p) => dot(sub(p, middle), forward));
    const [r0, r1] = [Math.min(...r), Math.max(...r)];
    const [f0, f1] = [Math.min(...f), Math.max(...f)];
    return {
      center: add(add(add(middle, right, (r0 + r1) / 2), forward, (f0 + f1) / 2), normal, -depth / 2),
      forward,
      halfExtents: { x: (r1 - r0) / 2, y: depth / 2, z: (f1 - f0) / 2 },
      right,
      surface,
      up: normal,
    };
  };
  /**
   * A piece of the path's own rows: from `s0` to `s1`, `t0` to `t1`, on the
   * plane `at` gives. One that ends at a `ridge`, past which the ground
   * falls away, is square to the path there, and runs on a little at its
   * other end instead, over ground level with it.
   */
  const lay = (s0: number, s1: number, t0: number, t1: number, at: (s: number, t: number, z: number) => number, surface: BackRoadSurface, lift: number, ridge?: "end" | "start") => {
    if (t1 - t0 < 0.02 || s1 - s0 < 0.02) return;
    pieces.push({
      s: (s0 + s1) / 2,
      slab: () => {
        const edge = ridge === "end" ? s1 : s0;
        const p = ridge && { ...path.sample((edge + start) / STEP) };
        const corner = (s: number, t: number): [number, number, number] => {
          let [x, z] = planAt(p ? edge : s, t);
          if (p) [x, z] = [x + p.dx * (s - edge), z + p.dz * (s - edge)];
          return [x, z, at(s, t, z) + lift];
        };
        const [from, to] = [ridge === "end" ? s0 - 0.3 : s0, ridge === "start" ? s1 + 0.3 : s1];
        return slabOver([corner(from, t0), corner(from, t1), corner(to, t0), corner(to, t1)], surface);
      },
    });
  };
  /** Columns of meadow from `t0` to `t1`, none much wider than 6 m, so none stands off the floor's curve. */
  const meadow = (s0: number, s1: number, t0: number, t1: number, at: (s: number, t: number) => number, lift: number = LIFT.meadow) => {
    const n = Math.max(1, Math.ceil((t1 - t0) / 6 - 1e-6));
    for (let k = 0; k < n; k++) lay(s0, s1, lerp(t0, t1, k / n), lerp(t0, t1, (k + 1) / n), at, "meadow", lift);
  };
  /** The path and the mown grass either side of it, that on the left only as far as `left`. */
  const pathRow = (s0: number, s1: number, at: (s: number, t: number) => number, left: number = R.mown) => {
    lay(s0, s1, -R.path, R.path, at, "paving", LIFT.path);
    lay(s0, s1, -R.mown, -R.path, at, "short-grass", LIFT.mown);
    lay(s0, s1, R.path, Math.min(R.mown, left), at, "short-grass", LIFT.mown);
  };
  const flat = () => 0;
  const rowPairs = (rows: number[]) => rows.slice(1).map((to, k) => [rows[k]!, to] as const);

  // The service track and the path's first meters, over the lawn: each piece
  // on its lawn strip's own plane, a new one where the path crosses to the next.
  const TRACK_FROM = -1.1;
  const crossings: number[] = [];
  for (let s = TRACK_FROM; s < offLawn; s += 0.25) if (stripOf(planAt(s, 0)[1]) !== stripOf(planAt(s + 0.25, 0)[1])) crossings.push(s + 0.125);
  const trackRows = rowsBetween(TRACK_FROM, offLawn, 4, crossings);
  for (const [s0, s1] of rowPairs(trackRows)) {
    const strip = stripOf(planAt((s0 + s1) / 2, 0)[1]);
    const w = trackHalf((s0 + s1) / 2);
    lay(s0, s1, -w, w, (_s, _t, z) => lawnAt(strip, z), "paving", LIFT.lawn);
  }

  yield;
  // The meadow, from under the clearing's lawn to the river: flat on the
  // floor, then the bank rising over it to the bridge.
  const bankFrom = level - R.bank * R.rise;
  const bridgeFrom = Math.min(...[-R.band, -8, -3, -1.3, 0, 1.3, 3, 8, R.band].map((t) => acrossEnds(t, S.bridge, false, 1).brink)) - 0.04;
  const parkRows = rowsBetween(bandFrom, bridgeFrom, ROW.length, [offLawn, bankFrom, level]);
  for (const [s0, s1] of rowPairs(parkRows)) {
    // Beneath the lawn, which must win wherever it lies.
    const lift = s0 < offLawn + 12 ? LIFT.under : LIFT.meadow;
    if (s0 < level) {
      meadow(s0, s1, -R.band, -R.mown + 0.1, flat, lift);
      meadow(s0, s1, R.mown - 0.1, R.band, flat, lift);
      if (s0 >= offLawn - 1e-6) pathRow(s0, s1, flat);
      else {
        // The path here is the track's, over the lawn; its mown grass begins past it.
        meadow(s0, s1, -R.path, R.path, flat, lift);
        for (const side of [-1, 1]) lay(s0, s1, Math.min(side * R.path, side * R.mown), Math.max(side * R.path, side * R.mown), flat, "short-grass", LIFT.under + LIFT.mown);
      }
    }
    if (s0 < bankFrom - 1e-6) continue;
    for (const side of [-1, 1]) {
      const at = (from: number, to: number) => meadow(s0, s1, Math.min(side * from, side * to), Math.max(side * from, side * to), bankAt);
      at(R.mown - 0.1, R.shoulder);
      at(R.shoulder, R.band);
    }
    pathRow(s0, s1, bankAt);
  }

  yield;
  // The far bank: from the water's edge at the bridge's far end, round the
  // square turn, on beside the river to the boardwalk, and from its other
  // end to the road's.
  const farFrom = Math.max(...[-1, 0, 5.4].map((t) => acrossEnds(t, S.turn, true, -1).brink)) + 0.06;
  /** Rows cut in halves until the brink moves little across each. */
  const byBrink = ([s0, s1]: readonly [number, number]): Array<readonly [number, number]> =>
    s1 - s0 > 0.6 && Math.abs(brink(s1 - 1e-3) - brink(s0 + 1e-3)) > (s0 > joinFrom - 0.01 ? 0.25 : 1.2) ? [[s0, (s0 + s1) / 2] as const, [(s0 + s1) / 2, s1] as const].flatMap(byBrink) : [[s0, s1]];
  yield;
  const farRows: Array<readonly [number, number]> = [];
  for (const rows of [
    rowsBetween(farFrom, S.board, ROW.length, [S.open, S.board - 1]),
    rowsBetween(S.landing, S.end - 55, ROW.length, [S.landing + 1, apron.from, apron.to]),
    // Shorter where the path turns from the river, as its ground reaches far out on the bend's outer side.
    rowsBetween(S.end - 55, endFrom, ROW.length, [joinFrom], ROW.turn / 2),
  ]) {
    yield;
    let cut = 0;
    for (const row of rowPairs(rows)) {
      farRows.push(...byBrink(row));
      if (++cut % 40 === 0) yield;
    }
  }
  let laid = 0;
  for (const [s0, s1] of farRows) {
    if (++laid % 40 === 0) yield;
    const ridge = Math.abs(s1 - S.board) < 1e-6 ? "end" : Math.abs(s0 - S.landing) < 1e-6 ? "start" : undefined;
    const row = (t0: number, t1: number, surface: BackRoadSurface, lift: number) => lay(s0, s1, t0, t1, bankAt, surface, lift, ridge);
    const outer = (R.band + R.shoulder) / 2;
    row(-R.band, -outer, "meadow", LIFT.meadow);
    row(-outer, -R.shoulder, "meadow", LIFT.meadow);
    row(-R.shoulder, -R.mown + 0.1, "meadow", LIFT.meadow);
    row(-R.mown, -R.path, "short-grass", LIFT.mown);
    row(-R.path, R.path, "paving", LIFT.path);
    if (s0 > apron.from - 0.01 && s1 < apron.to + 0.01) {
      row(apron.right, -R.path, "paving", LIFT.path);
      row(R.path, apron.left, "paving", LIFT.path);
    }
    // To the brink on the left, which leans with the river: short of it, where the brink's own pieces lie.
    const edge = Math.min(brink(s0 + 1e-3), brink((s0 + s1) / 2), brink(s1 - 1e-3)) - 0.04;
    row(R.path, Math.min(R.mown, edge), "short-grass", LIFT.mown);
    const stops = [R.mown - 0.1, Math.min(edge, R.wide[0]), Math.min(edge, R.wide[1])];
    for (let k = 0; k < 2; k++) {
      const [t0, t1] = [stops[k]!, stops[k + 1]!];
      const n = Math.max(1, Math.ceil((t1 - t0) / 6 - 1e-6));
      for (let j = 0; j < n; j++) row(lerp(t0, t1, j / n), lerp(t0, t1, (j + 1) / n), "meadow", LIFT.meadow);
    }
  }
  yield;
  // The road's end: the bank falls to the land, which runs on a little.
  {
    const to = endFrom + R.bank * R.endFall;
    // To where the end's own ground begins on its left.
    const outer = (R.band + R.shoulder) / 2;
    const stops = [-R.band, -outer, -R.shoulder, joinAt(endFrom) + 0.3];
    for (let k = 0; k < stops.length - 1; k++) lay(endFrom, to, stops[k]!, stops[k + 1]!, bankAt, "meadow", LIFT.meadow);
    meadow(endFrom, to, -R.band, stops[3]!, flat, LIFT.under);
    pathRow(endFrom, to, bankAt, joinAt(endFrom));
  }

  yield;
  // Under the boardwalk: the bank goes on along its land side; from its
  // brink there, and from each end, the ground falls to the mud.
  const boardRows = rowPairs(rowsBetween(S.board, S.landing, 5, [], 0.03));
  const dropRun = R.mud * R.fall;
  const mudAt = (s: number, t: number) => bankAt(s, t) - R.mud;
  for (const [s0, s1] of boardRows) {
    const outer = (R.band + R.shoulder) / 2;
    lay(s0, s1, -R.band, -outer, bankAt, "meadow", LIFT.meadow);
    lay(s0, s1, -outer, -R.shoulder, bankAt, "meadow", LIFT.meadow);
    lay(s0, s1, -R.shoulder, -R.shoulder + dropRun + 0.3, (s, t) => R.bank - (t + R.shoulder) / R.fall, "meadow", LIFT.meadow);
    const edge = Math.min(brink(s0 + 1e-3), brink((s0 + s1) / 2), brink(s1 - 1e-3)) - 0.04;
    lay(s0, s1, -R.shoulder + dropRun - 0.3, edge, mudAt, "meadow", LIFT.meadow);
  }
  for (const [from, side] of [[S.board, 1], [S.landing, -1]] as const) {
    const to = from + side * dropRun;
    const down = (s: number) => R.bank - ((s - from) * side) / R.fall;
    lay(Math.min(from, to), Math.max(from, to), -R.shoulder, brink(from) - 0.04, down, "meadow", LIFT.meadow, side > 0 ? "start" : "end");
  }

  yield;
  // The brinks: along each, a strip of the bank's top on the land's side and
  // the river's edge falling away on the other, each laid square to it on
  // its own slope (layFrom), in short pieces, so neither runs over the other.
  type Brink = { far: boolean; h: number; s: number; t: number; x: number; z: number };
  // At the boardwalk's ends the bank's top breaks: at each, the ground
  // falls 1 in `fall` to the mud.
  const ridges = [S.board, S.board + dropRun, S.landing - dropRun, S.landing];
  const onRidge = (node: Brink, at: number) => node.far && Math.abs(node.s - at) < 1e-6;
  /** How far along the road a place of the end is built with it: by the path, before it, or at its very end. */
  const endPlace = (a: number, b: number) => clamp(toPlace(...fromEnd(a, b)).s, S.end - 45, endFrom - 0.1);
  const place = (corners: () => Corners, surface: BackRoadSurface, s: number, depth?: number) => pieces.push({ s, slab: () => slabOver(corners(), surface, depth) });
  /** A piece's corners (layFrom), a hair under the path's own rows, worked out when its slice is built. */
  const under = (...of: Parameters<typeof layFrom>) => (): Corners => layFrom(...of).map(([x, z, h]) => [x, z, h + LIFT.under]);
  const layBrink = (nodes: Brink[]) => {
    const edgeOf = (far: boolean) => (x: number, z: number) => slopeAt(x, z, far);
    for (let k = 0; k < nodes.length - 1; k++) {
      const [p, q] = [nodes[k]!, nodes[k + 1]!];
      const run = Math.hypot(q.x - p.x, q.z - p.z);
      const [ux, uz] = [(q.x - p.x) / run, (q.z - p.z) / run];
      const s = (p.s + q.s) / 2;
      const [mx, mz] = [(p.x + q.x) / 2, (p.z + q.z) / 2];
      // Toward the land, and toward the water.
      const land = p.far ? 1 : -1;
      const inland: PlanPoint = [mx - uz * land * 3, mz + ux * land * 3];
      const water: PlanPoint = [mx + uz * land * 3, mz - ux * land * 3];
      const top = (x: number, z: number) => {
        const at = toPlace(x, z);
        const end = s < ridges[1]! ? ([S.board, 1] as const) : s > ridges[2]! ? ([S.landing, -1] as const) : null;
        const drop = p.far && s > S.board && s < S.landing ? (end ? Math.max(0, Math.min(R.mud, pastBreak(end[0], end[1], at.s, at.t) / R.fall)) : R.mud) : 0;
        return (p.far ? bankAt(at.s, at.t) : Math.max(0, bankAt(at.s, at.t))) - drop;
      };
      const falls = p.far && ((s > S.board && s < ridges[1]!) || (s > ridges[2]! && s < S.landing));
      const wet = p.far && s > S.board && s < S.landing;
      /** From `a` past its start to `b` past its end, along it. */
      const along = (a: number, b: number): [PlanPoint, PlanPoint] => [[p.x - ux * a, p.z - uz * a], [q.x + ux * b, q.z + uz * b]];
      const surface: BackRoadSurface = p.far && !wet && p.s > S.open && Math.min(p.t, q.t) < R.mown + 0.2 ? "short-grass" : "meadow";
      const deep = (Math.max(p.h, q.h) + R.deep) * R.fall;
      if (falls) {
        // The break itself, where the falling ground and the river's edge
        // meet on a slant: each reaches down from it, no farther.
        place(under(...along(0.05, 0.05), inland, 1.3, plainly(top, mx, mz, inland)), "meadow", s);
        place(under(...along(0.05, 0.05), water, 1.3, edgeOf(true)), "short-grass", s);
        // Below it the river's edge runs straight on, from the mud's height down.
        const low = [p, q].map((node): PlanPoint => {
          const by = (slopeAt(node.x, node.z, true) - (R.bank - R.mud)) * R.fall;
          return [node.x, node.z - by];
        });
        const past = (node: PlanPoint, by: number): PlanPoint => [node[0] + ux * by, node[1] + uz * by];
        place(under(past(low[0]!, -0.6), past(low[1]!, 0.6), water, (R.bank - R.mud + R.deep) * R.fall, edgeOf(true)), "short-grass", s);
        continue;
      }
      // At a break, a piece of the bank's top ends short by as much as it
      // would lean out over the falling ground; a narrow one runs to it.
      const breaks = [S.board, S.landing].map((at, side) => (side === 0 ? onRidge(q, at) : onRidge(p, at)));
      if (breaks[0] || breaks[1]) {
        const square = path.sample(((breaks[0] ? q.s : p.s) + start) / STEP);
        const lean = Math.abs(ux * square.dz - uz * square.dx);
        const short = 0.5 * lean + 0.002;
        place(under(...along(breaks[1] ? -short : 0, breaks[0] ? -short : 0), inland, 0.5, top), surface, s);
        place(under(...along(0, 0), inland, 0.1, top), surface, s);
      } else place(under(...along(p.far ? 0 : 0.05, p.far ? 0 : 0.05), inland, wet ? 2.2 : 2.5, top), surface, s);
      // The river's edge's pieces run on a little past each point, over
      // ground level with them, so none opens from the next where it bends.
      place(under(...along(breaks[1] ? 0 : 0.15, breaks[0] ? 0 : 0.15), water, deep, edgeOf(p.far)), "short-grass", s);
    }
  };
  /** `of`'s plane at a place, carried on: its height there and its slopes. */
  const plainly = (of: (x: number, z: number) => number, x: number, z: number, toward: PlanPoint) => {
    const e = 0.02;
    // A little in from the edge, where it holds on every side.
    const [ox, oz] = [x + (toward[0] - x) * 0.02, z + (toward[1] - z) * 0.02];
    const h = of(ox, oz);
    const [gx, gz] = [(of(ox + e, oz) - of(ox - e, oz)) / (2 * e), (of(ox, oz + e) - of(ox, oz - e)) / (2 * e)];
    return (px: number, pz: number) => h + gx * (px - ox) + gz * (pz - oz);
  };
  const brinkNode = (s: number, t: number, far: boolean): Brink => {
    const [x, z] = planAt(s, t);
    return { far, h: clamp(topAt(s, t), 0, R.bank), s, t, x, z };
  };
  /** A brink's points thinned to those its bends need, each run within 4 mm of straight and 5 m long. */
  const thinned = (nodes: Brink[], keep: ReadonlySet<Brink>) => {
    const out = [nodes[0]!];
    let from = 0;
    for (let j = 1; j < nodes.length; j++) {
      const p = nodes[from]!;
      const next = nodes[j + 1];
      const run = next && Math.sqrt((next.x - p.x) ** 2 + (next.z - p.z) ** 2);
      const bent =
        !next || !run || run > 5 || keep.has(nodes[j]!) ||
        nodes.slice(from + 1, j + 1).some((m) => {
          const [ux, uz] = [(next.x - p.x) / run, (next.z - p.z) / run];
          const u = ((m.x - p.x) * ux + (m.z - p.z) * uz) / run;
          return Math.abs((m.x - p.x) * uz - (m.z - p.z) * ux) > 0.004 || Math.abs(m.h - lerp(p.h, next.h, u)) > 0.002;
        });
      if (!bent) continue;
      out.push(nodes[j]!);
      from = j;
    }
    return out;
  };
  const between = (stops: readonly number[], most: number) =>
    stops.flatMap((stop, k) => {
      const next = stops[k + 1];
      if (next === undefined) return [stop];
      const n = Math.ceil((next - stop) / most);
      return Array.from({ length: n }, (_, j) => lerp(stop, next, j / n));
    });
  const parkBrink = between([-R.band, -R.shoulder, R.shoulder, R.band], 5).map((t) => brinkNode(acrossEnds(t, S.bridge, false, 1).brink, t, false));
  // The far bank's: across the bridge's end, then beside the path to where the river leaves it.
  const turnBrink = between([-R.band, -R.shoulder, 5.2], 5).map((t) => brinkNode(acrossEnds(t, S.turn, true, -1).brink, t, true));
  yield;
  const beside: Brink[] = [];
  const kept = new Set<Brink>();
  // Where, along the brink, the ground is down to the mud.
  const muddy = ([[S.board, 1], [S.landing, -1]] as const).map(([at, way]) => {
    const short = (s: number) => dropRun - pastBreak(at, way, s, brinkAt(s));
    return crossing(short, at, at + way * 2.6);
  });
  ridges.splice(1, 2, muddy[0]!, muddy[1]!);
  for (let s = S.open + 0.2; ; ) {
    if (beside.length % 60 === 59) yield;
    const node = brinkNode(s, brinkAt(s), true);
    if ([...ridges, joinFrom].some((stop) => Math.abs(stop - s) < 1e-9)) kept.add(node);
    beside.push(node);
    // The end's own ground has the rest.
    if (s >= joinFrom) break;
    const next = Math.min(joinFrom, s + (node.t > R.band ? 0.3 : s > S.board - 6 && s < S.landing + 6 ? 0.5 : 1));
    s = ridges.find((stop) => stop > s + 1e-6 && stop < next) ?? next;
  }
  const farBrink = [...turnBrink, ...thinned(beside, kept)];
  yield;
  layBrink(parkBrink);
  layBrink(farBrink);
  yield;
  // The road's end: the ground about the pipe's channel, and the way on its bank.
  yield;
  for (const { corners, depth, surface } of ending.pieces()) {
    const [a, b] = [0, 1].map((k) => corners.reduce((sum, corner) => sum + corner[k]! / 4, 0)) as [number, number];
    place(() => corners.map(([ca, cb, h]) => [...fromEnd(ca, cb), h]), surface, endPlace(a, b), depth);
  }

  yield;
  // Slices: a run of the path each, with the pieces that stand on it, so
  // each is small enough to build within a frame.
  const from = TRACK_FROM;
  const to = endFrom + R.bank * R.endFall;
  const stretches: Array<[number, number]> = [
    ...[[from, offLawn], [offLawn, S.bridge], [S.bridge, midRiver], [midRiver, S.turn], [S.turn, S.board], [S.board, S.landing], [S.landing, to]].flatMap(
      ([a, b]) => {
        const n = Math.max(1, Math.round((b! - a!) / SLICE_LENGTH));
        return Array.from({ length: n }, (_, k): [number, number] => [lerp(a!, b!, k / n), lerp(a!, b!, (k + 1) / n)]);
      },
    ),
  ];
  const sliceAt = (s: number) => {
    let [lo, hi] = [0, stretches.length - 1];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (stretches[mid]![0] <= s) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  /** The slice whose boxes take a box at road distance `s` (−1 for none): as `slice` gives them, and as the scene finds a box's chunk. */
  const sliceOfBox = (s: number) => {
    const k = sliceAt(s);
    return s >= stretches[k]![0] && s < stretches[k]![1] ? k : -1;
  };
  const bySlice: Piece[][] = stretches.map(() => []);
  for (const piece of pieces) bySlice[sliceAt(piece.s)]!.push(piece);
  const chunkEnds = [offLawn, midRiver, (S.turn + S.wood) / 2 + 45, S.wood + 115, S.board, S.landing, (S.landing + to) / 2];
  const chunkOf = stretches.map(([a, b]) => chunkEnds.filter((end) => (a + b) / 2 > end).length);
  const slices = stretches.map((s) => ({ boxes: true, s }));

  // What is drawn: the path's own rows, their edges laid along the brink
  // and the water's edge, each corner's shade across the ground's slope.
  // Each corner carries its place and its height for the ground's material
  // (course-back-road-scene.ts): t, s, the height, and how muddy it is.
  // On the end's ground `mud` tells the material how much of the land's own
  // paint it takes there instead: −1 for none, −2 for all; and 3 less on
  // the way's bank, where no path runs.
  type Corner = { at?: Vector3; h: number; mud: number; normal?: Vector3; s: number; t: number };
  const slopeNormal = (s: number, t: number) => {
    const e = 0.4;
    const [x, z] = planAt(s, t);
    const p = path.sample((s + start) / STEP);
    const [tx, tz] = [p.dx, p.dz];
    const ds = (groundAt(s + e, t) - groundAt(s - e, t)) / (2 * e);
    const dt = (groundAt(s, t + e) - groundAt(s, t - e)) / (2 * e);
    // The slope along x and z, then the floor's up leaned back from it.
    return leanBack(x, z, ds * tx + dt * tz, ds * tz - dt * tx);
  };
  /** The floor's up at a plan point, leaned back from a slope of `gx` along x and `gz` along z. */
  const leanBack = (x: number, z: number, gx: number, gz: number) => {
    const u = up(-x, z);
    const e1 = unit(sub(point(x + 0.5, z), point(x - 0.5, z)));
    const e2 = unit(sub(point(x, z + 0.5), point(x, z - 0.5)));
    return unit(sub(sub(u, scaled(e1, gx)), scaled(e2, gz)));
  };
  const push = (into: BackRoadGeometry, corner: Corner, normal: Vector3) => {
    const p = corner.at ?? point(...planAt(corner.s, corner.t), corner.h);
    into.positions.push(p.x, p.y, p.z);
    into.normals.push(normal.x, normal.y, normal.z);
    into.colors.push(corner.t, corner.s, corner.h, corner.mud);
    into.uvs.push(0, 0);
    return into.positions.length / 3 - 1;
  };
  /**
   * A drawn sheet between lines of corners, each line as long as the next;
   * empty faces left out. Given the ground's height (`fit`), each quad is
   * split along the diagonal nearer it at the quad's middle, so where two
   * slopes meet across a quad the fold runs where they do.
   */
  const sheet = (into: BackRoadGeometry, lines: Corner[][], fit?: (s: number, t: number) => number) => {
    let before: number[] = [];
    lines.forEach((line, k) => {
      const now = line.map((corner) => push(into, corner, corner.normal ?? slopeNormal(corner.s, corner.t)));
      if (k > 0) {
        for (let j = 0; j < line.length - 1; j++) {
          const corners = [lines[k - 1]![j]!, lines[k - 1]![j + 1]!, line[j + 1]!, line[j]!];
          const quad = corners.map((c) => planAt(c.s, c.t));
          const index = [before[j]!, before[j + 1]!, now[j + 1]!, now[j]!];
          let across = false;
          if (fit) {
            const want = fit(corners.reduce((sum, c) => sum + c.s / 4, 0), corners.reduce((sum, c) => sum + c.t / 4, 0));
            const [h0, h1, h2, h3] = corners.map((c) => c.h) as [number, number, number, number];
            across = Math.abs((h1 + h3) / 2 - want) < Math.abs((h0 + h2) / 2 - want) - 1e-4;
          }
          for (const [a, b, c] of across ? ([[0, 1, 3], [1, 2, 3]] as const) : ([[0, 1, 2], [0, 2, 3]] as const)) {
            const [pa, pb, pc] = [quad[a]!, quad[b]!, quad[c]!];
            // Its area in plan, seen from above: none where two edges meet.
            const area = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pc[0] - pa[0]) * (pb[1] - pa[1]);
            if (Math.abs(area) < 1e-3) continue;
            into.indices.push(...(area < 0 ? [index[a]!, index[b]!, index[c]!] : [index[a]!, index[c]!, index[b]!]));
          }
        }
      }
      before = now;
    });
  };
  const corner = (s: number, t: number): Corner => {
    const mud = s > S.board && s < S.landing ? dropAt(s, t) / R.mud : 0;
    return { h: groundAt(s, t), mud, s, t };
  };
  const waterAt = (s: number, flatTo: number) => {
    // From the brink down to the water's own level.
    return groundAt(s, flatTo + 4) > 0 ? flatTo : crossing((t) => groundAt(s, t), flatTo, flatTo + 4);
  };
  /** On down the river's edge from the water's, under it, as far as its bed is drawn (`water` where there is none). */
  const bedAt = (s: number, water: number) => (groundAt(s, water) > 0.01 ? water : crossing((t) => groundAt(s, t) + R.bed, water, water + 5));
  // The ground's columns from the lawn to the bridge.
  const meadowColumns = [-R.band, -8.3, -R.shoulder, 0, R.shoulder, 8.3, R.band];
  // Where the rising bank meets the flat meadow, a straight line across
  // the outer columns from the shoulder at `bankFrom` to the band's edge at
  // `level`: how far across it lies at `s`, and where along it lies at `t`.
  const creaseOf = (s: number) => R.band - ((R.band - R.shoulder) * (level - s)) / (R.rise * R.bank);
  const creaseAt = (t: number) => level - (R.rise * R.bank * (R.band - t)) / (R.band - R.shoulder);
  /**
   * The meadow's columns at `s`, with a point on that line each side
   * between each pair of the outer columns (on one of them where it lies
   * outside), so the drawn ground folds along it as the pieces do.
   */
  const creased = (s: number) => {
    const at = creaseOf(s);
    const [outer, inner] = [clamp(at, 8.3, R.band), clamp(at, R.shoulder, 8.3)];
    return [-R.band, -outer, -8.3, -inner, -R.shoulder, 0, R.shoulder, inner, 8.3, outer, R.band];
  };
  /** Where they begin on a row at `s`: none of it on the lawn. */
  const meadowStart = (s: number, column: number) => corner(Math.max(s, lawnEnds(column)), column);
  /** A corner on the edge those columns draw at `s`, so a sheet with others meets it with no hairline. */
  const onMeadowEdge = (s: number, t: number): Corner => {
    const j = Math.max(1, meadowColumns.findIndex((column) => column >= t));
    const [left, right] = [meadowColumns[j - 1]!, meadowColumns[j]!];
    const [a, b] = [meadowStart(s, left), meadowStart(s, right)];
    const [p, q] = [a, b].map((end) => point(...planAt(end.s, end.t), end.h));
    const share = (t - left) / (right - left);
    return { ...corner(a.s + (b.s - a.s) * share, t), at: add(p!, scaled(sub(q!, p!), share)) };
  };
  /**
   * The road's end, drawn with its last slices: its ground and the way's
   * grassy bank in the ground's own material, and its stone, the channel's
   * and the way's, in the kit's.
   */
  const drawEnd = (index: number, into: BackRoadGeometry, built: BackRoadGeometry) => {
    const part = stretches.length - 1 - index;
    if (part > 2) return;
    const cornerOf = (a: number, b: number, of: (a: number, b: number) => number, mud: number): Corner => {
      const [x, z] = fromEnd(a, b);
      const e = 0.3;
      const [ga, gb] = [(of(a + e, b) - of(a - e, b)) / (2 * e), (of(a, b + e) - of(a, b - e)) / (2 * e)];
      const h = of(a, b);
      return { ...toPlace(x, z), at: point(x, z, h), h, mud, normal: leanBack(x, z, ga * pipeWay.z + gb * pipeWay.x, gb * pipeWay.z - ga * pipeWay.x) };
    };
    const flatEdge = RIVER_ROAD_END.edge + RIVER_ROAD_END.fall;
    if (part === 2) {
      for (const lines of ending.sheets()) {
        sheet(into, lines.map((line) => line.map(({ a, b }) => cornerOf(a, b, ending.groundAt, -1 - clamp((a - RIVER_ROAD_END.edge - 2) / (flatEdge - RIVER_ROAD_END.edge - 2), 0, 1)))));
      }
      // Where the path's rows leave off beside the river, slanting from the end's.
      const [row, line] = [brinkAt(joinFrom), waterAt(joinFrom, brinkAt(joinFrom))];
      const [low] = ending.sheets();
      const own = [row, line, bedAt(joinFrom, line)].map((t) => corner(joinFrom, t));
      sheet(into, [own, [low![2]![0]!, low![1]![0]!, low![0]![0]!].map(({ a, b }) => cornerOf(a, b, ending.groundAt, -1))]);
    } else if (part === 1) {
      // The land's own paint where the way runs down to it, and along its foot.
      const [w0, w1] = RIVER_ROAD_END.way.a;
      const run = RIVER_ROAD_END.way.level * RIVER_ROAD_END.way.ramp;
      for (const lines of ending.bankSheets()) {
        sheet(
          into,
          lines.map((line) => line.map(({ a, b }, k) => cornerOf(a, b, ending.bankAt, -4 - Math.max(0.4 * k, clamp(1.4 * Math.max(w0 - a, a - w1) / run, 0, 1))))),
        );
      }
    } else {
      for (const { corners, kind } of ending.stones()) {
        const points = corners.map(([a, b, h]) => point(...fromEnd(a, b), h));
        let normal = unit(cross(sub(points[2]!, points[0]!), sub(points[1]!, points[3]!)));
        const u = up(-fromEnd(corners[0]![0], corners[0]![1])[0], fromEnd(corners[0]![0], corners[0]![1])[1]);
        const turned = dot(normal, u) < 0;
        if (turned) normal = scaled(normal, -1);
        const first = built.positions.length / 3;
        points.forEach((p, k) => {
          const [a, b] = corners[k]!;
          built.positions.push(p.x, p.y, p.z);
          built.normals.push(normal.x, normal.y, normal.z);
          built.colors.push(...BACK_ROAD_COLORS[kind], kind === "channel" ? 0.85 : 1);
          // The channel's precast lengths, a joint a meter along it; the way's paving, its joints across it.
          built.uvs.push(...(kind === "channel" ? [b, a] : [a, b]));
          built.uvs1.push(BACK_ROAD_FINISH_CODES.concrete + BACK_ROAD_FINISH_SEED, (kind === "channel" ? 1 : 4) * 100);
        });
        for (const face of [[0, 1, 2], [0, 2, 3]] as const) {
          const [p, q, r] = face.map((k) => points[k]!) as [Vector3, Vector3, Vector3];
          const n = cross(sub(q, p), sub(r, p));
          if (length(n) < 1e-6) continue;
          built.indices.push(...(dot(n, normal) > 0 ? [first + face[0], first + face[1], first + face[2]] : [first + face[0], first + face[2], first + face[1]]));
        }
      }
    }
  };
  const drawStrip = (index: number, into: BackRoadGeometry, over: BackRoadGeometry, built: BackRoadGeometry) => {
    const [a, b] = stretches[index]!;
    if (b <= offLawn + 1e-6) {
      // The worn track over the lawn, its soft edges past its driven width.
      const rows = rowsBetween(a, b, 3, crossings);
      sheet(
        over,
        rows.map((s) =>
          [-1.9, -0.6, 0.6, 1.9].map((t) => {
            // A little past the lawn's edge, over the ground that begins under it.
            const at = Math.min(s, lawnEnds(t) + 0.3);
            const z = planAt(at, t)[1];
            return { h: lawnAt(stripOf(z), z) + LIFT.lawn, mud: 0, s: at, t };
          }),
        ),
      );
    }
    if (index === firstBand) {
      const columns = [-10, -6, -1.6, 1.6, 6, 10, ...meadowColumns].sort((p, q) => p - q);
      const next = stretches[index]![0];
      // From just under the lawn's drawn edge out to the first full row.
      const ends = columns.map((t) => lawnEnds(t) - 0.3);
      sheet(into, [ends.map((s, j) => corner(s, columns[j]!)), columns.map((t) => onMeadowEdge(next, t))]);
    }
    if (a < offLawn - 1e-6) return;
    if (b <= S.bridge + 1e-6) {
      const rows = rowsBetween(a, b, 5, [bankFrom, creaseAt(8.3), level]);
      const lines = rows.map((s) => creased(s).map((t) => meadowStart(s, t)));
      if (Math.abs(b - S.bridge) < 1e-6) {
        const columns = creased(b);
        const ends = columns.map((t) => acrossEnds(t, S.bridge, false, 1));
        lines.push(columns.map((t, j) => corner(Math.max(ends[j]!.brink, b), t)));
        lines.push(columns.map((t, j) => ({ ...corner(Math.max(ends[j]!.water, b), t), h: 0 })));
        lines.push(columns.map((t) => corner(acrossEnds(t, S.bridge, false, 1).bed, t)));
      }
      sheet(into, lines);
      return;
    }
    if (b <= S.turn + 1e-6) {
      if (Math.abs(b - S.turn) > 1e-6) return;
      // The bridge's far end: from the water up to the bank, to the turn.
      const columns = [-R.band, -8.3, -R.shoulder, 0, 2.75, 5.5];
      const ends = columns.map((t) => acrossEnds(t, S.turn, true, -1));
      sheet(into, [
        columns.map((t, j) => corner(ends[j]!.bed, t)),
        columns.map((t, j) => ({ ...corner(ends[j]!.water, t), h: 0 })),
        columns.map((t, j) => corner(ends[j]!.brink, t)),
        columns.map((t) => corner(S.turn, t)),
      ]);
      return;
    }
    if (a >= S.board - 1e-6 && b <= S.landing + 1e-6) {
      // Short rows, turning little, as the boardwalk bends tightly: its pieces' own.
      const rows = alongBrink(rowsBetween(a, b, 2.5, [S.board + dropRun, S.landing - dropRun], 0.03));
      const ridge = new Map([[S.board + dropRun, [S.board, 1] as const], [S.landing - dropRun, [S.landing, -1] as const]]);
      sheet(
        into,
        rows.map((s) => {
          const edge = brink(s);
          const water = waterAt(s, edge);
          const columns = [-R.band, -8.3, -R.shoulder, -R.shoulder + dropRun, 0, edge, water, bedAt(s, water)];
          // Where the ground is down to the mud from an end, along a line square to the path at the end, as the pieces are.
          const end = [...ridge].find(([at]) => Math.abs(at - s) < 1e-6)?.[1];
          if (!end) return columns.map((t) => corner(s, t));
          const onRidge = (t: number) => {
            let at = s;
            for (let k = 0; k < 3; k++) at -= (pastBreak(end[0], end[1], at, t) - dropRun) * end[1];
            return at;
          };
          // The brink where that line meets it, and the water and the bed beside it there.
          let [at, brinkThere] = [s, edge];
          for (let k = 0; k < 3; k++) brinkThere = brinkAt((at = onRidge(brinkThere)));
          const waterThere = waterAt(at, brinkThere);
          return [...columns.slice(0, 5).map((t) => corner(onRidge(t), t)), ...[brinkThere, waterThere, bedAt(at, waterThere)].map((t) => corner(at, t))];
        }),
        groundAt,
      );
      return;
    }
    drawEnd(index, into, built);
    // Past the path's end the way's bank covers the ground.
    if (a > endFrom - 0.01) return;
    // A row where the bank begins to fall to the land; and more where the brink bends, so the drawn edge keeps to it.
    const rows = alongBrink(rowsBetween(a, b, 5, [S.open, joinFrom, endFrom]));
    const lines = rows.map((s) => {
      const edge = s <= S.open + 1e-6 ? 5.5 : brink(s);
      const line = [-R.band, -8.3, -R.shoulder, 0, Math.min(edge, R.mown), Math.min(edge, R.wide[0]), edge];
      const water = s <= S.open + 1e-6 ? edge : waterAt(s, edge);
      return [...line, water, s <= S.open + 1e-6 ? edge : bedAt(s, water)].map((t) => corner(s, t));
    });
    // Where the turn's rows end and the bank's begin, the ground opens to the brink.
    const opens = rows.findIndex((s) => Math.abs(s - S.open) < 1e-6);
    if (opens < 0) sheet(into, lines);
    else {
      const edge = brinkAt(S.open + 0.01);
      const wide = [...lines[opens]!.slice(0, 5), corner(S.open, Math.min(edge, R.wide[0])), corner(S.open, edge), corner(S.open, waterAt(S.open, edge)), corner(S.open, bedAt(S.open, waterAt(S.open, edge)))];
      sheet(into, lines.slice(0, opens + 1));
      sheet(into, [wide, ...lines.slice(opens + 1)]);
    }
  };
  const waterLine = (s: number) => waterAt(s, brink(s));
  /** Rows cut in halves until the brink's drawn line between them, and the water's, keep within 2 cm of each: a third of that in height, on the river's edge. */
  const alongBrink = (rows: number[]): number[] => {
    const out = [rows[0]!];
    const cut = (s0: number, s1: number): number[] => {
      const mid = (s0 + s1) / 2;
      // At a quarter, the middle, and three quarters, as a line may bend both ways between.
      const off = (line: (s: number) => number) => [0.25, 0.5, 0.75].some((u) => Math.abs(line(lerp(s0, s1, u)) - lerp(line(s0), line(s1), u)) > 0.02);
      const bends = s0 > S.open + 1e-6 && s1 - s0 > 0.3 && (off(brink) || off(waterLine));
      return bends ? [...cut(s0, mid), ...cut(mid, s1)] : [s1];
    };
    for (let k = 1; k < rows.length; k++) out.push(...cut(rows[k - 1]!, rows[k]!));
    return out;
  };
  // The first slice drawn as the road's own ground, past the lawn.
  const firstBand = stretches.findIndex(([a]) => a >= offLawn - 1e-6);

  yield;
  // Its trees. Each distant tree on its ground stands on it, its trunk a
  // solid; one too near the path is left out. Its own are the plan's: the
  // big ones the course's beeches, the rest trees of the distant view's own.
  const trees: Array<{ at: [number, number]; rise: number; s: number; t: number }> = [];
  const cleared: Array<[number, number]> = [];
  const added: number[] = [];
  const beeches: BackRoadBeech[] = [];
  const ownBoxes: Array<BackRoadBox & { s: number }> = [];
  const onGround = (s: number, t: number) =>
    (s > endNear && ending.holds(...toEnd(...planAt(s, t)))) ||
    (s >= bandFrom && s <= to && !(s > S.bridge + 3 && s < S.turn - 3) && t >= -R.band && t <= (s > midRiver ? Math.min(R.wide[1], brink(Math.round(s))) : R.band));
  const trunk = (name: string, s: number, t: number, girth: number, tall: number): BackRoadBox & { s: number } => {
    const [x, z] = planAt(s, t);
    const u = up(-x, z);
    const right = unit(sub(point(x + 0.5, z), point(x - 0.5, z)));
    return {
      center: point(x, z, height(s, t) + tall / 2),
      color: [0.1, 0.08, 0.06],
      finish: "timber",
      forward: cross(right, u),
      halfExtents: { x: girth, y: tall / 2, z: girth },
      hidden: true,
      kind: "solid",
      name: `back-road-tree-trunk-${name}`,
      right,
      s,
      surface: "concrete",
      tree: true,
      up: u,
    };
  };
  const plant = (kind: "park" | "wood", x: number, off: number) => {
    const z = nearBank(x) + off;
    const { s, t } = toPlace(x, z);
    const on = onGround(s, t);
    const instance = plantTree(valley.axial - x, valley.across + z, kind);
    instance[6] = on ? height(s, t) : 0;
    added.push(...instance);
    if (on) ownBoxes.push(trunk(`own-${added.length / 8}`, s, t, 0.018 * instance[2]!, 3));
  };
  for (const [x, off] of RIVER_ROAD_PLAN.trees.fill) plant("wood", x, off);
  for (const [x, off] of RIVER_ROAD_PLAN.trees.bare) plant("park", x, off);
  RIVER_ROAD_PLAN.trees.big.forEach(([x, off], index) => {
    const z = nearBank(x) + off;
    const { s, t } = toPlace(x, z);
    // Three trees' shapes, turned and sized apart, so no two look the same.
    const grown = [1, 7, 9][index % 3]!;
    const scale = [1.24, 1.1, 1.32, 1.16, 1.28, 1.12, 1.2, 1.3][index]!;
    const yaw = index * 2.4;
    const y = up(-x, z);
    const e1 = unit(sub(point(x + 0.5, z), point(x - 0.5, z)));
    const e2 = cross(e1, y);
    const front = add(scaled(e1, Math.cos(yaw)), e2, Math.sin(yaw));
    beeches.push({ at: point(x, z, height(s, t) - 0.05), s, scale, seed: grown, t, tree: [valley.axial - x, valley.across + z], x: cross(y, front), y, z: front });
    const solid = getParkShadeTreeTrunk(grown);
    ownBoxes.push(trunk(`big-${index + 1}`, s, t, solid.halfExtents[0] * scale, 2 * solid.halfExtents[1] * scale));
  });
  // The distant view's own trees about it, found by its own rules, a
  // stretch of the valley at a time; and its record of the single trees'
  // cells there, so the land and the road's ground paint a shade only under
  // a tree that stands (getRoadTreeCells).
  const treeCells: NonNullable<RoadTreePlanting["cells"]> = [];
  const reachAcross = [valley.across + TREES_NEAR.across[0], valley.across + TREES_NEAR.across[1]] as const;
  const treeStrips = Array.from({ length: TREES_NEAR.strips }, (_, k) => {
    const [x0, x1] = [k, k + 1].map((at) => lerp(TREES_NEAR.along[0], TREES_NEAR.along[1], at / TREES_NEAR.strips)) as [number, number];
    return { across: reachAcross, axial: [valley.axial - x1 + 1e-6, valley.axial - x0] as const };
  });
  for (const strip of treeStrips) {
    yield;
    const planted = plantCourseTrees(site, strip, { added: false, cells: treeCells, from: 0, to: 0 });
    for (let i = 0; i < planted.length; i += 8) {
      const at: [number, number] = [planted[i]!, planted[i + 1]!];
      const { s, t } = toPlace(valley.axial - at[0], at[1] - valley.across);
      if (!onGround(s, t)) continue;
      if (Math.abs(t) < R.mown + 0.6 && !(s > S.board && s < S.landing)) {
        cleared.push(at);
        continue;
      }
      trees.push({ at, rise: height(s, t), s, t });
      ownBoxes.push(trunk(`${Math.round(s * 10)}-${Math.round(t * 10)}`, s, t, 0.018 * planted[i + 2]!, 3));
    }
  }

  yield;
  // What stands on it and over the river (course-river-road-built.ts).
  const things = yield* buildRiverRoadThings({
    fromEnd,
    lawnEnd: offLawn,
    nearBank,
    placeOf: (x, z) => {
      const { s } = toPlace(x, z);
      return s > S.end - 45 ? endPlace(...toEnd(x, z)) : clamp(s, from, to - 0.1);
    },
    point,
    up: (x, z) => up(-x, z),
  });
  ownBoxes.push(...things.boxes);

  yield;
  /** The way's bank's foot on the level ground about the pipe, along `b`. */
  const wayFoot = RIVER_ROAD_END.way.b - BACK_ROAD_HALT.wayWidth / 2 - (RIVER_ROAD_END.way.level - R.bank) * BACK_ROAD_HALT.bankSlope;
  // The way's fence: from the pipe's stone past the channel, and from its
  // other side to the steps and on from them past the path.
  const wayFence = (() => {
    const { fence, steps } = RIVER_ROAD_END;
    const half = COURSE_CLEARING_FENCE.post / 2;
    const foot = wayFoot - fence.before;
    const stone = BACK_ROAD_HALT.headwall.width / 2 + half;
    const [near, far] = [1, -1].map((side) => steps.a + side * (steps.width / 2 + half));
    const lines: PlanPoint[][] = [
      [[stone, foot], ...fence.channel],
      [[-stone, foot], [near!, foot]],
      [[far!, foot], ...fence.path],
    ];
    return layWayFence("river-road-way-fence", endPlace(0, 0), lines, ([a, b]) => {
      const [x, z] = fromEnd(a, b);
      const { s, t } = toPlace(x, z);
      return { base: point(x, z, height(s, t)), up: up(-x, z) };
    });
  })();
  ownBoxes.push(...wayFence.boxes);

  yield;
  // A course point's place on the road.
  const axis = frame.point(enclosure.placement.axial, enclosure.placement.azimuth, 0);
  const { spinward, sunward } = frame;
  const inPlan = (x: number, y: number, z: number) => {
    const [vx, vy, vz] = [x - axis.x, y - axis.y, z - axis.z];
    const a = vx * sunward.x + vy * sunward.y + vz * sunward.z;
    const wx = vx - sunward.x * a;
    const wy = vy - sunward.y * a;
    const wz = vz - sunward.z * a;
    planned.x = -a;
    planned.z = radius * Math.atan2(wx * spinward.x + wy * spinward.y + wz * spinward.z, -wy);
    planned.above = radius - Math.hypot(wx, wy, wz);
    return planned;
  };
  const planned = { above: 0, x: 0, z: 0 };
  const toRoadInto = (x: number, y: number, z: number, out: { above: number; s: number; t: number }) => {
    const at = inPlan(x, y, z);
    toPlace(at.x, at.z, out);
    out.above = at.above;
    return out;
  };
  /**
   * Whether a place in the pipe's plan is past the way's fence, by
   * PAST_WAY_FENCE: over the bank's foot along the whole of the way, or,
   * between the stone's sides, over its face.
   */
  const pastFence = (a: number, b: number) => {
    const { way } = RIVER_ROAD_END;
    // The way's length and its ramps', and a little over at each end.
    const run = way.level * way.ramp + 2;
    const line = Math.abs(a) < BACK_ROAD_HALT.headwall.width / 2 ? 0 : wayFoot;
    return a > way.a[0] - run && a < way.a[1] + run && b > line + PAST_WAY_FENCE;
  };
  /** How far outside the river a plan point lies, across it and past its ends: 0 on it. */
  const offRiver = (x: number, z: number) =>
    Math.hypot(Math.max(0, parkBank(x) - z, z - nearBank(x) - shift(x)), Math.max(0, RIVER_ROAD_WATER.from - x, x - RIVER_ROAD_WATER.to));
  /** The channel's skin of water, above the floor at a plan point: none outside it. */
  const skinAt = (x: number, z: number) => {
    const [a, b] = toEnd(x, z);
    const { channel: C } = RIVER_ROAD_END;
    const inside = b < C.floor[0]![0] && b > -37 && Math.abs(a) < C.half + C.skin * C.side;
    return inside ? ending.floorAt(b) + C.skin : -Infinity;
  };
  // Its path lamps (course-river-road-lamps.ts), each standing on the
  // ground beside the path, the bridge's on its rail, and their solids.
  const lamps = getRiverRoadLampPlaces(S).map((lamp) => {
    const [x, z] = lamp.at ?? planAt(lamp.s, lamp.t);
    const place = lamp.at ? toPlace(x, z) : { s: lamp.s, t: lamp.t };
    const onBridge = place.s > S.bridge && place.s < S.turn;
    const foot = onBridge
      ? things.bridge.deckAt((x - things.bridge.at(0)[0]) * things.bridge.along[0] + (z - things.bridge.at(0)[1]) * things.bridge.along[1]) + RIVER_ROAD_BRIDGE.rail
      : place.s < offLawn && pastLawn(x, z) < 0
        ? lawnAt(stripOf(z), z)
        : height(place.s, place.t);
    return { at: [x, z] as [number, number], foot, low: onBridge, s: place.s, t: place.t };
  }).sort((a, b) => a.s - b.s);
  for (const [k, lamp] of lamps.entries()) {
    if (lamp.low) continue;
    const tall = RIVER_ROAD_LAMP.post.height;
    const box = trunk(`lamp-${k + 1}`, lamp.s, lamp.t, RIVER_ROAD_LAMP.solid / 2, tall);
    ownBoxes.push({ ...box, center: point(...lamp.at, lamp.foot + tall / 2), color: [0.02, 0.02, 0.02], name: `river-road-lamp-${k + 1}` });
  }

  /** A model's axes at a plan point: `x` along a plan direction, level on the floor, `y` its up, `z` across, right-handed. */
  const axesAt = (x: number, z: number, along: readonly [number, number]) => {
    const y = up(-x, z);
    const ahead = sub(point(x + along[0] * 0.5, z + along[1] * 0.5), point(x - along[0] * 0.5, z - along[1] * 0.5));
    const ex = unit(sub(ahead, scaled(y, dot(ahead, y))));
    return { x: ex, y, z: cross(ex, y) };
  };
  /** The path's direction at a road distance, in plan. */
  const alongAt = (s: number): [number, number] => {
    const [p, q] = [planAt(s - 0.5, 0), planAt(s + 0.5, 0)];
    const run = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [(q[0] - p[0]) / run, (q[1] - p[1]) / run];
  };
  // Each lamp's model (path-lamp, or the bridge's path-lamp-low), its
  // glowing glass the lamps' own mesh (course-river-road-lamps.ts), square
  // to the path; drawn near the kart, over the plain post that mesh keeps.
  const lampModels = lamps.map(({ at: [x, z], foot, low, s }): BackRoadModel => ({
    at: point(x, z, foot),
    group: "near",
    model: low ? "path-lamp-low" : "path-lamp",
    s,
    ...axesAt(x, z, alongAt(Number.isNaN(s) ? 0 : s)),
  }));
  const near = [...things.near, ...lampModels].sort((a, b) => a.s - b.s);

  // Its reeds (reeds-a, -b, -c): clumps at the river's edge, where a person
  // would see them, a few together and turned any way: along the bank
  // beside the path from the turn to the road's end, closer along the
  // boardwalk's outer side, out over its mud, either side of the jetty, and
  // below the bridge's ends. None on the path, on a deck, by a boat, or in
  // the outlet's arches.
  const nextReed = random(hashString("river-road:reeds"));
  const reeds: BackRoadModel[] = [];
  const L = RIVER_ROAD_LANDING;
  const boatsAt = L.boats.map(({ at: [x, off] }) => [x, nearBank(x) + off] as const);
  const jettyEdge = nearBank(L.x);
  const waterEdge = (x: number) => nearBank(x) + shift(x);
  /** A clump at a plan point, its root at the water's line there or on the ground it stands on, if it may stand there. */
  const reed = (x: number, z: number, park = false) => {
    const place = toPlace(x, z);
    if (Math.abs(place.t) < R.path + 0.7 && place.s > S.bridge - 4 && place.s < S.end) return;
    if (place.s > S.board - 1 && place.s < S.landing + 1 && Math.abs(place.t) < RIVER_ROAD_BOARDWALK_HALF + 0.55) return;
    if (boatsAt.some(([bx, bz]) => Math.hypot(x - bx, z - bz) < 2.6)) return;
    if (x < RIVER_ROAD_OUTLET.front + 4 && Math.abs(z - RIVER_ROAD_OUTLET.z) < RIVER_ROAD_OUTLET.half + 1) return;
    if (Math.abs(x - L.x) < 1.7 && z < jettyEdge + 2.6 && z > jettyEdge - L.head.out[1] - 0.6) return;
    if (x > L.head.x[0] - 0.6 && x < L.head.x[1] + 0.6 && z < jettyEdge - L.head.out[0] + 0.6 && z > jettyEdge - L.head.out[1] - 0.6) return;
    const slope = park ? (parkBank(x) - z) / R.fall : (z - waterEdge(x)) / R.fall;
    const h = onGround(place.s, place.t) ? height(place.s, place.t) : slope;
    if (h < -0.35 || h > 0.3) return;
    const pick = nextReed();
    const yaw = nextReed() * 2 * Math.PI;
    const along: [number, number] = [Math.cos(yaw), Math.sin(yaw)];
    reeds.push({
      at: point(x, z, Math.max(h, -0.25)),
      group: "reeds",
      model: pick < 0.4 ? "reeds-a" : pick < 0.7 ? "reeds-b" : "reeds-c",
      s: Number.isFinite(place.s) ? place.s : 0,
      ...axesAt(x, z, along),
    });
  };
  /** A few clumps about a plan point, each `spread` from it at most. */
  const cluster = (x: number, z: number, count: number, spread: number, park = false) => {
    for (let k = 0; k < count; k++) reed(x + (nextReed() - 0.5) * 2 * spread, z + (nextReed() - 0.5) * spread, park);
  };
  // Along the bank beside the path: a cluster every 8 to 16 m at the water's line.
  for (let x = planAt(S.open, 0)[0]; x < planAt(S.end - 60, 0)[0]; x += 8 + 8 * nextReed()) {
    const { s } = toPlace(x, waterEdge(x));
    if (s > S.board - 2 && s < S.landing + 2) continue;
    cluster(x, waterEdge(x) - 0.2 + 0.5 * nextReed(), 1 + Math.floor(nextReed() * 2.6), 1.2);
  }
  // Along the boardwalk's outer side, over its mud, and a few on its land side.
  for (let s = S.board + 3; s < S.landing - 2; s += 6 + 5 * nextReed()) {
    const t = RIVER_ROAD_BOARDWALK_HALF + 0.65 + nextReed() * 1.6;
    cluster(...planAt(s, t), 1 + Math.floor(nextReed() * 2.2), 0.8);
    if (nextReed() < 0.35) cluster(...planAt(s + 2, -(RIVER_ROAD_BOARDWALK_HALF + 0.7 + nextReed() * 0.9)), 1, 0.4);
  }
  // Either side of the jetty, where it leaves the bank.
  for (const side of [1, -1]) cluster(L.x + side * (2.2 + nextReed() * 1.4), jettyEdge - 0.3, 3, 1.1);
  // Below the bridge's ends, either side of it.
  const [bridgeStart, bridgeEnd] = RIVER_ROAD_PLAN.parts.find(({ name }) => name === "bridge")!.points as ReadonlyArray<readonly [number, number]>;
  for (const side of [1, -1]) {
    cluster(bridgeStart![0] + side * (2 + nextReed() * 1.5), parkBank(bridgeStart![0]) + 0.2, 2, 0.9, true);
    cluster(bridgeEnd![0] + side * (2 + nextReed() * 1.5), waterEdge(bridgeEnd![0]) - 0.2, 2, 0.9);
  }
  reeds.sort((a, b) => a.s - b.s);

  // Points of each slice's middle line, for how far a kart is from its ground.
  const middles = stretches.map(([a, b]) => [a, (a + b) / 2, b].map((s) => point(...planAt(s, 0))));
  const reachOf = stretches.map(([, b]) => (b > S.end - 50 ? 56 : b > S.end - 110 ? R.wide[1] : b > S.wood - 60 && b < S.board ? 19 : R.band) + 2.5);

  return {
    kind: "river" as const,
    stations: S,
    /**
     * Its free drive: a solo race ends 45 m past the gateway, going out, on
     * the road's ground; a reset goes to the last of its markers passed, on
     * the path's middle; one back in through the gateway goes to the
     * service track just inside it, facing the park.
     */
    freeDrive: {
      gate: { half: RIVER_ROAD_GATEWAY.spacing / 2 + 0.2, inside: S.gateway - RIVER_ROAD_FREE_DRIVE.inside, s: S.gateway },
      half: R.band,
      line: S.gateway + RIVER_ROAD_FREE_DRIVE.line,
      markers: RIVER_ROAD_FREE_DRIVE.markers(S).map((s) => ({ s, t: 0 })),
    } satisfies BackRoadFreeDriveRule,
    /** Its path lamps, in order along it: each one's plan point, its foot's height above the floor, and whether it is the bridge's low one on its rail. */
    lamps,
    toRoad: (position: Vector3) => toRoadInto(position.x, position.y, position.z, { above: 0, s: 0, t: 0 }),
    toRoadInto,
    /** The place of a plan point (course x, and z round the floor), and back. */
    toPlace,
    planAt,
    point: (s: number, t: number, h = 0) => point(...planAt(s, t), h),
    upAt: (s: number, t: number) => {
      const [x, z] = planAt(s, t);
      return up(-x, z);
    },
    clearingAt: (s: number, t: number) => {
      const [x, z] = planAt(s, t);
      return { a: -x, s: z };
    },
    /** A distant tree's place (axial, across) on the road. */
    toRoadPlan: (qx: number, qy: number) => toPlace(valley.axial - qx, qy - valley.across),
    height,
    drawnHeight: height,
    surfaceAt,
    onGround,
    /**
     * Whether a kart at a road place has gone off its edge and fallen: past
     * its band, and BACK_ROAD_FALL_DEPTH below its ground. One past the
     * way's fence, and not in the pipe under it, counts as fallen too,
     * wherever it is there: on the bank or the stone about the pipe, on the
     * way, or off its far side.
     */
    fallen: ({ above, s, t }: { above: number; s: number; t: number }) => {
      if (s <= 0) return false;
      if (!onGround(s, t) && above < -BACK_ROAD_FALL_DEPTH) return true;
      const [x, z] = planAt(s, t);
      return pastFence(...toEnd(x, z)) && !isInBore(toPipe(things.pipeInside, point(x, z, above)), pipeEnd());
    },
    /**
     * How far a slice's ground is from a kart, at its nearest: less than
     * nothing over it. The scene builds the nearest first, by this, and all
     * within BACK_ROAD_AHEAD before the frame goes on.
     */
    awayFrom: (index: number, at: Vector3) => {
      const [p, q, r] = middles[index]!;
      const toSegment = (a: Vector3, b: Vector3) => {
        const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
        const u = clamp(((at.x - a.x) * dx + (at.y - a.y) * dy + (at.z - a.z) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
        return Math.hypot(at.x - a.x - dx * u, at.y - a.y - dy * u, at.z - a.z - dz * u);
      };
      return Math.min(toSegment(p!, q!), toSegment(q!, r!)) - reachOf[index]!;
    },
    ring: { drawn: emptyGeometry(), gapsLawn: emptyGeometry(), gapsMeadow: emptyGeometry(), liftAt: () => 0, slices: [] as Array<{ key: number; slabs: BackRoadSlab[] }> },
    asphalt: () => null,
    bench: null,
    models: things.models,
    /** The models drawn only near the kart, in order along it: the bridge's railing, the walks' bays, and the lamps. */
    near,
    /** Its reeds, in order along it, drawn only near the kart. */
    reeds,
    /**
     * How tall the meadow's blades stand at a road place (course-back-road-
     * meadow.ts): fully on the tall grass, `short` on the mown verges and
     * the river's grassy edge, and none on the path, on anything built,
     * within a meter or so of the water, under the boardwalk or the bridge's
     * ends, or by the boat on the bank.
     */
    meadowStand: (s: number, t: number) => {
      if (!onGround(s, t)) return 0;
      if (s > S.bridge - 2 && s < S.turn + 2 && Math.abs(t) < 1.6) return 0;
      if (s > S.board - 2 && s < S.landing + 2 && (Math.abs(t) < RIVER_ROAD_BOARDWALK_HALF + 0.6 || dropAt(s, t) > 0.005)) return 0;
      const [x, z] = planAt(s, t);
      if (offRiver(x, z) < 1.2) return 0;
      if (L.boats.some(({ bank }, k) => bank && Math.hypot(x - boatsAt[k]![0], z - boatsAt[k]![1]) < 2.4)) return 0;
      const surface = surfaceAt(s, t);
      return surface === "meadow" ? 1 : surface === "short-grass" || surface === "lawn" ? RIVER_ROAD_MEADOW.short : 0;
    },
    /** Where along it its meadow may stand (meters). */
    meadowFrom: Math.floor(from),
    meadowTo: Math.ceil(to),
    /** The boat landing's gravel: from where to where along the path, and across it. */
    apron,
    /** The footbridge: `at` a place `u` along it and `t` to its left, in plan, and its deck's top there. */
    bridge: things.bridge,
    /** The plan point of a place in the pipe's frame at the road's end (RIVER_ROAD_END), and back. */
    fromEnd,
    toPipe: toEnd,
    /** The pipe under the valley's way: the frame of its longer inside (course-pipe.ts). */
    pipe: { inside: things.pipeInside },
    /** The river's top, to be drawn. */
    water: () => buildRiverRoadWater({ edges: (x) => ({ far: parkBank(x), near: nearBank(x) + shift(x) }), fall: R.fall, floorAt: ending.floorAt, fromEnd, point, up: (x, z) => up(-x, z) }),
    /** Whether a course point is under the river, or under the skin of water in the pipe's channel. */
    isUnderWater: ({ x, y, z }: Vector3) => {
      const at = inPlan(x, y, z);
      if (at.above > 0.5 || at.above < -5) return false;
      return (at.above < 0 && offRiver(at.x, at.z) === 0) || at.above < skinAt(at.x, at.z);
    },
    /**
     * Where a kart that went into the river, or off the road's edge, at a
     * course point is set back (course-river-road-return.ts): the path's
     * middle beside it, on whatever holds it there (its ground, the
     * bridge's deck, the boardwalk; beside the jetty, its landing). Where it
     * went in more than `reach` across from the middle (by the road's end,
     * where the river leaves the path), the nearest of the road's ground on
     * its line across that is within `reach` of it, or nearer the middle,
     * `inset` in from that ground's edge: so a move is never too far to
     * keep to the checks' pace once it is due. Never past the way's fence.
     */
    returnPlace: ({ x, y, z }: Vector3) => {
      const at = toRoadInto(x, y, z, { above: 0, s: 0, t: 0 });
      const s = clamp(at.s, offLawn + 1, S.end - 3);
      const side = at.t < 0 ? -1 : 1;
      const dry = (t: number) => onGround(s, side * t) && height(s, side * t) > 0.05 && !pastFence(...toEnd(...planAt(s, side * t)));
      let t = Math.max(0, Math.abs(at.t) - RETURN.reach);
      while (t > 0 && !(dry(t) && dry(t + RETURN.inset))) t = Math.max(0, t - 0.25);
      return { s, t: side * t };
    },
    /** Meters from a course point to the river's top. */
    waterDistance: ({ x, y, z }: Vector3) => {
      const at = inPlan(x, y, z);
      return Math.hypot(offRiver(at.x, at.z), Math.max(0, at.above));
    },
    beeches,
    /** The distant trees its path leaves no room for. */
    cleared,
    /** The trees it adds to the distant view, as its instances. */
    addedTrees: new Float32Array(added),
    /** The distant view's trees on its ground. */
    trees,
    /** The single trees' cells about it, over `strips` of the valley, in the valleys of `seed`. */
    treeCells: { cells: treeCells, seed, strips: treeStrips },
    boxes: ownBoxes,
    /** The fence along the way's bank, drawn; its solids are among `boxes`. */
    wayFence: wayFence.fence,
    chunkOf,
    chunkCount: Math.max(...chunkOf) + 1,
    slices,
    sliceCount: slices.length,
    sliceOfBox,
    slice: (index: number) => {
      const grass = emptyGeometry();
      const gives = emptyGeometry();
      const built = emptyGeometry();
      drawStrip(index, grass, gives, built);
      const boxes = ownBoxes.filter((box) => sliceOfBox(box.s) === index);
      return { boxes, drawn: { built, gives, grass, orchard: emptyGeometry() }, slabs: bySlice[index]!.map((piece) => piece.slab()) };
    },
  };
}

export type RiverRoad = NonNullable<ReturnType<typeof getRiverRoad>>;

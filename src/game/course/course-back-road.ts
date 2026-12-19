import { getCourseLand, getDrawnCourseLand } from "../enclosure/course-hill";
import type { CourseSite } from "../enclosure/course-sites";
import {
  CLEARING_RADIUS,
  roadAcross,
  smoothstep,
  valueNoise,
} from "../enclosure/habitat-land";
import { add, cross, dot, scaled, type Vector3 } from "../enclosure/island-three";
import {
  COURSE_CLEARING_GROUND,
  COURSE_CLEARING_VERGE,
  COURSE_CLEARING_FENCE,
  getClearingFloor,
  getClearingFootprint,
  getCourseClearingLane,
} from "./course-clearing";
import type { CourseDocument } from "./course-document";

// The back road (PR 8.9): a village's lane on past its orchard's gate, over
// the land's hills to a halt on the valley's way, and under the way's bank
// in a drain pipe. Nothing of it is in a course document: it is worked out
// from the habitat, as the clearing is, so a published course gains it with
// no new revision. Its frame: `s` is metres along the lane past the gate
// (the gate is s 0; the lane runs dead straight), `t` metres to the lane's
// left looking out (at Longeron Crossing, toward the falls, +x), and
// heights `h` metres above the bare floor, along the floor's own up there.

/**
 * The road's ground, to the approved layout (PR 8.9.1):
 * - its own grade (`grade`): the natural hill along the lane to where it
 *   must leave it (no later than `hillTo`),
 *   then a run down no steeper than `maxGrade` to the halt's level, the
 *   natural ground's on the lane's line at the bank's foot, reached at
 *   `levelAt` and held to the bank;
 * - `level` metres either side of its centre line at that grade, easing
 *   back to the natural hill over `blend` more (`band`);
 * - asphalt `asphaltHalf` either side to `asphaltTo`, then two concrete
 *   tracks (`tracks`, from its centre) with mown grass between them and to
 *   `mown`, and meadow grass beyond; the mown lawn beside the old lane
 *   gives way to the hill's mown grass along `lawnGives`.
 */
export const BACK_ROAD = {
  asphaltHalf: 1.5,
  asphaltTo: 62,
  lawnGives: [58, 66] as const,
  blend: 12,
  foot: { least: 30, radius: 140 },
  hillTo: 700,
  level: 3,
  levelAt: 756,
  maxCut: 3,
  maxGrade: 0.23,
  mown: 2.65,
  tracks: [0.45, 1.15] as const,
  verge: 1.5,
} as const;

/**
 * The fittings along the road, in its frame. Drain bars: timber across the
 * tracks, `width` wide, flush (drawn `proud` above them), `skew` degrees
 * off square, running `overhang` past the tracks' outer edges. The crest's lay-by,
 * level with the left track, its bench (the village's model) and a
 * fingerpost behind it. The drain: an open channel down the lane's left
 * side from `from`, and along the apron's left edge.
 */
export const BACK_ROAD_FITTINGS = {
  bars: { at: [640, 665, 690, 715], overhang: 0.3, proud: 0.005, skew: 20, width: 0.1 },
  bench: { s: 537, t: 7.2 },
  drain: { apronT: [9.4, 10] as const, depth: 0.08, from: 560, t: [3.1, 3.7] as const },
  layBy: { s: [529, 547] as const, t: [1.15, 6.15] as const },
  post: { height: 2.25, s: 546, size: 0.12, t: 7.2 },
} as const;

/**
 * The halt where the lane meets the valley's way: its concrete apron from
 * `levelAt` to the bank's foot across `apron`; the way `wayWidth` wide and
 * `wayRise` above the natural ground at its centre line, on a bank whose
 * sides fall 1 in `bankSlope`, with real ground for it across `bankT`; the
 * dock wall `wall` thick along the bank's foot across `wallT`, the bank
 * falling 1 in `endSlope` round each of its ends (its tip rounded over
 * `endRound`); walkers'
 * steps at `steps.t`; the forebay where the drain widens, from `forebay.from`;
 * and the pipe under the bank, its bore `pipe.bore`, `pipe.length` long, its
 * floor `pipe.above` over the natural ground at the river side's bank foot,
 * crossing the way's centre line near `pipe.t`, with a headwall at each
 * mouth and a screen of `pipe.bars` bars shut across the halt's.
 */
export const BACK_ROAD_HALT = {
  apron: [-8, 10] as const,
  bankSlope: 2,
  bankT: [-30, 34] as const,
  endRound: 1,
  endSlope: 2,
  forebay: { from: 760, side: 3, width: 1.5 },
  headwall: { above: 0.45, thickness: 0.4, width: 2.8 },
  pipe: { above: 0.25, bars: 5, bore: 1.2, length: 18, sides: 12, wall: 0.08 },
  steps: { riser: 0.17, t: -6, tread: 0.28, width: 1.5 },
  wall: 0.3,
  wallT: [-15, 15] as const,
  wayRise: 1.5,
  wayWidth: 10,
} as const;

/**
 * The free drive (PR 8.9.1). A solo race whose kart crosses `line` outward,
 * across the lane at the orchard's edge where the asphalt ends and the
 * tracks begin, and within `half` of its centre (the road's real ground),
 * ends quietly into a free drive; rooms have no line. In the free drive a
 * reset sets the kart at the last of the road's `markers` it passed, on the
 * left track's line (`track`, or the lane's centre where there are no
 * tracks), facing the way it was going along the lane then; the halt's
 * marker stands mid-apron, on the lane's centre. A kart that has come back
 * in through the gate is set on the lane `inside` metres within it, facing
 * the village.
 */
export const BACK_ROAD_FREE_DRIVE = {
  half: BACK_ROAD.level + BACK_ROAD.blend,
  inside: 6,
  line: BACK_ROAD.asphaltTo,
  markers: [62, 180, 300, 420, 540, 660] as const,
  track: (BACK_ROAD.tracks[0] + BACK_ROAD.tracks[1]) / 2,
} as const;

/** A place on the road where a kart is set down, and the way it faces: +1 out along the lane, −1 home. */
export type BackRoadMarker = { s: number; t: number; way: 1 | -1 };

/** A point in the road's frame, as `toRoad` gives it. */
type RoadPlace = { s: number; t: number };

/**
 * The road's markers, from the gate out: those of BACK_ROAD_FREE_DRIVE, and
 * the halt's, mid-way across its apron from the lane's level to the bank's
 * foot (`footR`).
 */
export function getBackRoadMarkers(road: { footR: number }) {
  const F = BACK_ROAD_FREE_DRIVE;
  const halt = (BACK_ROAD.levelAt + road.footR) / 2;
  return [
    ...F.markers.map((s) => ({ s, t: s > BACK_ROAD.asphaltTo ? F.track : 0 })),
    { s: halt, t: 0 },
  ];
}

/**
 * Whether a kart's move from `from` to `to` crosses the free drive's line
 * outward, on the road's ground. A room's race has no line: a kart on the
 * road there is a racer who has not finished.
 */
export function crossesBackRoadLine(from: RoadPlace, to: RoadPlace, { room }: { room: boolean }) {
  const { half, line } = BACK_ROAD_FREE_DRIVE;
  return !room && from.s < line && to.s >= line && Math.abs(acrossAt(from, to, line)) <= half;
}

/** How far across the lane a move from `from` to `to` is where it passes `s`. */
function acrossAt(from: RoadPlace, to: RoadPlace, s: number) {
  return to.s === from.s ? to.t : from.t + ((to.t - from.t) * (s - from.s)) / (to.s - from.s);
}

/**
 * The marker a kart's move from `from` to `to` passes, on the road's ground,
 * facing the way it went; the place inside the gate, facing the village,
 * when it passes in through the gate; null when it passes none.
 */
export function passedBackRoadMarker(
  markers: readonly RoadPlace[],
  from: RoadPlace,
  to: RoadPlace,
): BackRoadMarker | null {
  const { half, inside } = BACK_ROAD_FREE_DRIVE;
  const onGround = (s: number) => Math.abs(acrossAt(from, to, s)) <= half;
  if (from.s >= 0 && to.s < 0) return onGround(0) ? { s: -inside, t: 0, way: -1 } : null;
  // Of several passed in one move (never, at a kart's speed), the farthest along it.
  let passed: BackRoadMarker | null = null;
  for (const marker of markers) {
    if (!onGround(marker.s)) continue;
    if (from.s < marker.s && to.s >= marker.s) passed = { ...marker, way: 1 };
    else if (from.s >= marker.s && to.s < marker.s && passed === null) passed = { ...marker, way: -1 };
  }
  return passed;
}

/** What a piece of the road's ground is driven as, and how it is drawn. */
export type BackRoadSurface =
  | "asphalt"
  | "concrete"
  | "lawn"
  | "meadow"
  | "paving"
  | "short-grass";

/** A slab of the road's ground: its centre, half-extents, and axes, as the clearing's. */
export type BackRoadSlab = {
  center: Vector3;
  forward: Vector3;
  halfExtents: Vector3;
  right: Vector3;
  surface: BackRoadSurface;
  up: Vector3;
};

/**
 * A plain solid shape along the road: a box, drawn in an honest colour
 * (linear, its gloss in `gloss`), and `drivable` (wheels ride it), `solid`
 * (karts hit it), or only drawn.
 */
export type BackRoadBox = BackRoadSlab & {
  color: readonly [number, number, number];
  gloss: number;
  /** A solid only, drawn by a model in its place. */
  hidden?: true;
  kind: "drawn" | "drivable" | "solid";
  name: string;
};

export type BackRoadGeometry = {
  colors: number[];
  indices: number[];
  normals: number[];
  positions: number[];
  uvs: number[];
};

const sub = (a: Vector3, b: Vector3) => add(a, b, -1);
const length = (a: Vector3) => Math.hypot(a.x, a.y, a.z);
const unit = (a: Vector3) => scaled(a, 1 / length(a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, from: number, to: number) => Math.min(Math.max(x, from), to);
/** The higher of two heights, rounded over `k` metres where they meet. */
const roundedMax = (a: number, b: number, k = 0.3) => {
  if (k <= 0) return Math.max(a, b);
  const w = clamp(0.5 + (0.5 * (a - b)) / k, 0, 1);
  return lerp(b, a, w) + k * w * (1 - w);
};

/** Even steps from `from` to `to`, at most `step` apart, stopping at each of `stops`. */
function breaks(from: number, to: number, step: number, stops: readonly number[]) {
  const fixed = [...new Set([from, ...stops.filter((stop) => stop > from && stop < to), to])].sort((a, b) => a - b);
  return fixed.flatMap((start, index) => {
    if (index === fixed.length - 1) return [start];
    const end = fixed[index + 1]!;
    const count = Math.ceil((end - start) / step - 1e-9);
    return Array.from({ length: count }, (_, k) => start + ((end - start) * k) / count);
  });
}

// Linear albedos and glosses. Grass follows the land's own (habitat-glsl.ts).
/** The tracks' concrete, linear; the land paints the lane's tracks in it from afar. */
export const BACK_ROAD_TRACK_COLOR = [0.3, 0.29, 0.27] as const;
/**
 * How the mown verge either side of the lane tints the meadow's grass: a
 * little paler, as shorter grass is. The land paints it so from afar, and
 * the road's grass, which takes the land's own paint, underfoot.
 */
export const BACK_ROAD_MOWN = [1.16, 1.14, 1.06] as const;

const COLORS = {
  apron: [0.36, 0.33, 0.28],
  block: [0.22, 0.21, 0.19],
  cap: [0.16, 0.15, 0.14],
  carrier: [0.11, 0.14, 0.1],
  concrete: BACK_ROAD_TRACK_COLOR,
  crate: [0.21, 0.13, 0.06],
  iron: [0.025, 0.025, 0.028],
  load: [0.16, 0.05, 0.03],
  paving: [0.2, 0.19, 0.17],
  pipe: [0.035, 0.035, 0.035],
  shelter: [0.6, 0.5, 0.36],
  stucco: [0.56, 0.53, 0.47],
  tar: [0.015, 0.015, 0.017],
  timber: [0.13, 0.09, 0.055],
  tyre: [0.03, 0.03, 0.03],
} as const satisfies Record<string, readonly [number, number, number]>;
/** How far a slab's top may stand off the ground it lies on, m (the 2 cm rule halved, less a margin). */
const FIT = 0.008;

type Row = { columns: readonly number[]; from: number; to: number };

/**
 * The back road of a village course, worked out from its habitat: null for
 * a course whose clearing has no lane, or whose lane meets no valley way.
 * Its ground and fittings come in slices, nearest the gate first (`slice`),
 * each small enough to build within a frame, so the race builds them only
 * once the gate opens; `chunks` groups slices for drawing.
 */
export function getBackRoad(course: Pick<CourseDocument, "enclosure"> & Pick<CourseSite, "courseId">) {
  const enclosure = course.enclosure;
  const lane = getCourseClearingLane(enclosure);
  if (!lane || !enclosure.clearing) return null;
  const land = getCourseLand({ courseId: course.courseId, enclosure });
  const { floor, up } = getClearingFloor(enclosure);
  const across = { a: -lane.direction.s, s: lane.direction.a };
  /** Clearing coordinates of a road point. */
  const clearingAt = (s: number, t: number) => {
    const centre = lane.at(lane.toFence + s);
    return { a: centre.a + across.a * t, s: centre.s + across.s * t };
  };
  // The land's height is costly, and pieces share corners: it is kept.
  const naturalKept = new Map<string, number>();
  const natural = (s: number, t: number) => {
    const key = `${s.toFixed(4)},${t.toFixed(4)}`;
    let kept = naturalKept.get(key);
    if (kept === undefined) {
      const c = clearingAt(s, t);
      kept = land.height(...land.at(c.a, c.s));
      naturalKept.set(key, kept);
    }
    return kept;
  };
  /** A road point in course coordinates, `h` above the floor. */
  const point = (s: number, t: number, h = 0) => {
    const c = clearingAt(s, t);
    return add(floor(c.a, c.s), up(c.a, c.s), h);
  };
  const upAt = (s: number, t: number) => {
    const c = clearingAt(s, t);
    return up(c.a, c.s);
  };

  // The valley's way: where the lane's line, and lines either side, meet
  // its centre (roadAcross), as s = wayS + waySlope · t.
  const wayOffset = (s: number, t: number) => {
    const c = clearingAt(s, t);
    const [x, y] = land.at(c.a, c.s);
    return y - roadAcross(x, land.seed);
  };
  const crossing = (t: number) => {
    let from = 0;
    const sign = Math.sign(wayOffset(0, t));
    for (let s = 10; s < 3_000; s += 10) {
      if (Math.sign(wayOffset(s, t)) !== sign) {
        let [lo, hi] = [from, s];
        for (let k = 0; k < 40; k++) {
          const mid = (lo + hi) / 2;
          if (Math.sign(wayOffset(mid, t)) === sign) lo = mid;
          else hi = mid;
        }
        return (lo + hi) / 2;
      }
      from = s;
    }
    return null;
  };
  const wayS = crossing(0);
  const wayLeft = crossing(20);
  const wayRight = crossing(-20);
  if (wayS === null || wayLeft === null || wayRight === null) return null;
  const waySlope = (wayLeft - wayRight) / 40;
  const H = BACK_ROAD_HALT;
  const stretch = Math.hypot(1, waySlope);
  // Rows near the bank lie along it: r = s − skew(r) · t.
  const footR = wayS - (H.wayWidth / 2 + H.wayRise * H.bankSlope) * stretch;
  const riverFootR = wayS + (H.wayWidth / 2 + H.wayRise * H.bankSlope) * stretch;
  /** Signed metres from the way's centre line, square to it (+ toward the river). */
  const fromWay = (s: number, t: number) => (s - (wayS + waySlope * t)) / stretch;
  const wayLevels = new Map<number, number>();
  const wayLevel = (t: number) => {
    let level = wayLevels.get(t);
    if (level === undefined) wayLevels.set(t, (level = natural(wayS + waySlope * t, t) + H.wayRise));
    return level;
  };
  const haltLevel = natural(footR, 0);

  // The lane's own grade: the natural hill to where it leaves it
  // (`departure`), then down to the halt's level by levelAt: its slope eased
  // onto a held grade over a crest eased like the foot (at least
  // `foot.least` metres, `foot.radius` in radius), held, and eased off to
  // level along a foot at least `foot.least` metres long and `foot.radius`
  // in radius.
  // It leaves the hill as late as it can while the held grade stays within
  // maxGrade and its cutting within maxCut.
  const R = BACK_ROAD;
  const runStep = 0.05;
  // The hill along the lane, smoothed over `smoothing` metres either side:
  // the land's own creases (one at s 369 turns 6% in 2 m) would throw a
  // kart off the ground; a lane's builders would have eased them.
  const smoothing = 12;
  const hillSamples: number[] = [];
  for (let s = -smoothing; s <= R.hillTo + smoothing + 1; s += 1) hillSamples.push(natural(Math.max(s, 0), 0));
  const hillSum = [0];
  for (const value of hillSamples) hillSum.push(hillSum[hillSum.length - 1]! + value);
  const smoothAt = (k: number) => (hillSum[k + 2 * smoothing + 1]! - hillSum[k]!) / (2 * smoothing + 1);
  const hill = (s: number) => {
    if (s <= 0) return 0;
    const x = Math.min(s, R.hillTo);
    const k = Math.floor(x);
    return lerp(smoothAt(k), smoothAt(k + 1), x - k);
  };
  const plan = (from: number) => {
    const start = hill(from);
    const startSlope = hill(from + 0.5) - hill(from - 0.5);
    const drop = start - haltLevel;
    const span = R.levelAt - from;
    let foot: number = R.foot.least;
    let ease: number = R.foot.least;
    let held = 0;
    for (let k = 0; k < 12; k++) {
      held = -(drop + (startSlope / 2) * ease) / (span - ease / 2 - foot / 2);
      foot = Math.max(R.foot.least, R.foot.radius * Math.abs(held));
      ease = Math.max(R.foot.least, R.foot.radius * Math.abs(held - startSlope));
    }
    // The crest only steepens onto the held grade (no dip before it).
    if (!(held <= startSlope) || -held > R.maxGrade || span - ease - foot < 0) return null;
    const slopeAt = (s: number) => {
      const x = s - from;
      if (x < ease) return lerp(startSlope, held, x / ease);
      if (x < span - foot) return held;
      return lerp(held, 0, (x - (span - foot)) / foot);
    };
    const run: number[] = [start];
    for (let x = runStep; x <= span + 1e-9; x += runStep) {
      const s = from + x;
      run.push(run[run.length - 1]! + ((slopeAt(s - runStep) + slopeAt(s)) / 2) * runStep);
    }
    // Any drop left by the integration's rounding is spread over the run.
    const runError = run[run.length - 1]! - haltLevel;
    if (Math.abs(runError) > 0.05) return null;
    const at = (s: number) => {
      const x = (s - from) / runStep;
      const k = Math.min(Math.floor(x), run.length - 2);
      return lerp(run[k]!, run[k + 1]!, x - k) - runError * ((s - from) / span);
    };
    for (let s = from; s < R.levelAt; s += 1) if (natural(s, 0) - at(s) > R.maxCut) return null;
    return { at, foot, from, held };
  };
  const chosen = (() => {
    for (let from = R.hillTo; from > R.hillTo - 300; from -= 1) {
      const found = plan(from);
      if (found) return found;
    }
    throw new Error("No grade down to the halt keeps within its limits");
  })();
  const departure = chosen.from;
  const grade = (s: number) => {
    if (s <= departure) return hill(s);
    if (s >= R.levelAt) return haltLevel;
    return chosen.at(s);
  };

  // Ground kept at the lane's grade: the lane, the lay-by, the drain's
  // edge, and the apron. Rectangles in (s, t).
  const F = BACK_ROAD_FITTINGS;
  const levelRects: Array<{ s: [number, number]; t: [number, number] }> = [
    { s: [-1e4, footR], t: [-R.level, R.level] },
    { s: [F.layBy.s[0], F.layBy.s[1]], t: [F.layBy.t[0], F.layBy.t[1]] },
    { s: [F.drain.from, R.levelAt], t: [R.level, F.drain.t[1] + 0.3] },
    { s: [R.levelAt, footR], t: [H.apron[0], H.apron[1]] },
  ];
  const toLevel = (s: number, t: number) =>
    Math.min(
      ...levelRects.map((rect) =>
        Math.hypot(Math.max(rect.s[0] - s, 0, s - rect.s[1]), Math.max(rect.t[0] - t, 0, t - rect.t[1])),
      ),
    );
  const channels: Array<{ s: [number, number]; t: readonly [number, number] }> = [
    { s: [F.drain.from, R.levelAt], t: F.drain.t },
    { s: [R.levelAt, R.levelAt + (F.drain.t[1] - F.drain.t[0])], t: [F.drain.t[0], F.drain.apronT[1]] },
    { s: [R.levelAt, H.forebay.from], t: F.drain.apronT },
  ];

  // The pipe: square to the bank, through its foot at the forebay's middle.
  const forebayT = (F.drain.apronT[0] + F.drain.apronT[1]) / 2;
  const pipeAlong = { s: 1 / stretch, t: -waySlope / stretch };
  const mouthS = footR + waySlope * forebayT;
  // How far along the pipe from its halt mouth its axis crosses the river
  // side's bank foot.
  const toRiverFoot = (riverFootR - footR) / (pipeAlong.s - waySlope * pipeAlong.t);
  const pipeFloor = natural(mouthS + pipeAlong.s * toRiverFoot, forebayT + pipeAlong.t * toRiverFoot) + H.pipe.above;
  const pipeAt = (along: number) => ({ s: mouthS + pipeAlong.s * along, t: forebayT + pipeAlong.t * along });
  /** Metres along the pipe from its halt mouth, and square across it, of a road point. */
  const inPipe = (s: number, t: number) => {
    const ds = s - mouthS;
    const dt = t - forebayT;
    return { across: -ds * pipeAlong.t + dt * pipeAlong.s, along: ds * pipeAlong.s + dt * pipeAlong.t };
  };
  const apothem = H.pipe.bore / 2;
  const pipeOuterTop = pipeFloor + H.pipe.bore + H.pipe.wall;
  const forebayFloor = (s: number) =>
    lerp(haltLevel - F.drain.depth, pipeFloor, clamp((s - H.forebay.from) / (mouthS - H.forebay.from), 0, 1));

  /** The ground's height at a road point, by the rules above; `null` where there is none. */
  const height = (s: number, t: number) => {
    const g = grade(Math.min(s, footR));
    const n = natural(s, t);
    let h = g + (n - g) * smoothstep(0, R.blend, toLevel(s, t));
    if (channels.some((rect) => s > rect.s[0] && s < rect.s[1] && t > rect.t[0] && t < rect.t[1])) {
      h -= F.drain.depth;
    }
    if (s > H.forebay.from && s < footR + waySlope * t + 1e-6) {
      h = Math.min(h, forebayFloor(s) + Math.max(0, Math.abs(t - forebayT) - H.forebay.width / 2) / H.forebay.side);
    }
    const d = fromWay(s, t);
    const halfWay = H.wayWidth / 2;
    const top = wayLevel(t);
    const bankFoot = halfWay + H.wayRise * H.bankSlope;
    if (Math.abs(d) <= halfWay) return top;
    if (d > halfWay && d <= bankFoot + 1e-6) return Math.max(h, top - (d - halfWay) / H.bankSlope);
    if (d < -halfWay) {
      // On the halt's side the dock wall holds the bank's top up to the
      // way's level; past each end of the wall the bank's earth falls away
      // round the end as a cone, 1 in `endSlope` (its tip rounded over
      // `endRound`, as a heap of earth is), into the bank's side and onto
      // the ground before it, so there is no cliff but the wall's face.
      // Where two slopes meet they round into each other: a crease across
      // the pieces laid over it would step between them.
      const fromEdge = -halfWay - d;
      const footAt = H.wayRise * H.bankSlope;
      const beyond = Math.max(H.wallT[0] - t, t - H.wallT[1]);
      const fall = (reach: number) => (Math.hypot(reach, H.endRound) - H.endRound) / H.endSlope;
      const side = top - fromEdge / H.bankSlope;
      // Well past the ends, the bank's foot is a row's edge again, and
      // meets the ground in a plain crease.
      const round = 0.3 * (1 - smoothstep(5, 8, beyond));
      if (fromEdge <= footAt + 1e-6) {
        if (beyond <= 0) return top;
        return roundedMax(h, Math.min(top, roundedMax(side, top - fall(beyond))), round);
      }
      // Before the foot, the cone round the wall's end (and past the end,
      // the bank's side, carried on below the ground, so the two agree
      // along the foot).
      const cone = top - fall(Math.hypot(fromEdge - footAt, beyond));
      return roundedMax(h, beyond > 0 ? roundedMax(side, cone) : cone, round);
    }
    return h;
  };

  const surfaceAt = (s: number, t: number): BackRoadSurface => {
    const d = fromWay(s, t);
    const halfWay = H.wayWidth / 2;
    if (Math.abs(d) <= halfWay) return "paving";
    if (d < -halfWay && d > -halfWay - H.wayRise * H.bankSlope) {
      return t >= H.wallT[0] && t <= H.wallT[1] ? "short-grass" : "meadow";
    }
    if (d > halfWay) return "meadow";
    if (channels.some((rect) => s > rect.s[0] && s < rect.s[1] && t > rect.t[0] && t < rect.t[1])) return "concrete";
    if (s > H.forebay.from && Math.abs(t - forebayT) < H.forebay.width / 2 + 0.8) return "concrete";
    if (s >= R.levelAt && t >= H.apron[0] && t <= H.apron[1]) return "concrete";
    if (s >= F.layBy.s[0] && s <= F.layBy.s[1] && t >= F.layBy.t[0] && t <= F.layBy.t[1]) return "concrete";
    const side = Math.abs(t);
    // Beside the old lane's asphalt, a mown verge, and the meadow beyond it
    // from the gate on, as along the tracks.
    if (s < R.asphaltTo) return side <= R.asphaltHalf ? "asphalt" : side <= R.asphaltHalf + R.verge ? "lawn" : "meadow";
    if (side >= R.tracks[0] && side <= R.tracks[1]) return "concrete";
    return side <= R.mown ? "short-grass" : "meadow";
  };

  // The grid: rows across the lane, columns along it. Columns stop at every
  // edge the surfaces and steps follow; near the halt they reach across the
  // bank's real ground. Rows are long over the flat, shorter over the hill,
  // shorter still down the run and at the bank, where they turn to lie
  // along it, so its foot, its top, and the way's edges are rows' edges.
  const columns = [-15, -10, -6, -3, -2.65, -1.5, -1.15, -0.45, 0.45, 1.15, 1.5, 2.65, 3, 3.1, 3.7, 4, 6.15, 10, 15];
  const wide = [
    ...new Set([
      ...columns,
      H.bankT[0], -25, -20, -17, -12, H.apron[0], 7.65, 8.95, 9.4, 10, 10.45, 11.75, 13.5, 17, 20, 22, 25, 30, H.bankT[1],
      // Close about the dock wall's ends, where the bank's earth rounds them.
      ...[-1, 1].flatMap((side) => [-4, -3, -2, -1, -0.5, 0.5, 1, 2, 3, 4, 5, 6, 7].map((k) => (side < 0 ? H.wallT[0] - k : H.wallT[1] + k))),
    ]),
  ].sort((a, b) => a - b);
  // The clearing's ground reaches the lane's band where the clearing's
  // edge crosses it: rows start behind the farthest-back crossing.
  const footprint = getClearingFootprint(enclosure)!;
  const vergeWidth = COURSE_CLEARING_VERGE.width;
  const stripBreaks = breaks(-CLEARING_RADIUS, CLEARING_RADIUS, COURSE_CLEARING_GROUND.stripWidth, [
    footprint.s[0], footprint.s[1], footprint.s[0] - vergeWidth, footprint.s[1] + vergeWidth,
  ]);
  const hillFrom = (() => {
    for (let s = 0; s < R.hillTo; s += 1) if (natural(s, 0) > 1e-4 || natural(s, -15) > 1e-4 || natural(s, 15) > 1e-4) return s;
    return R.hillTo;
  })();
  const firstRow = Math.floor(
    Math.min(...[-15, 15].map((t) => {
      // Where |clearing point| = CLEARING_RADIUS along this column, nearest the gate.
      for (let s = -60; s < 60; s += 0.5) {
        const c = clearingAt(s, t);
        if (Math.hypot(c.a, c.s) >= CLEARING_RADIUS) return s;
      }
      return 0;
    })) - 1,
  );
  const wideFrom = R.levelAt - R.blend;
  const skewFrom = H.forebay.from;
  const rowBreaks = [
    ...breaks(firstRow, hillFrom, 10, [R.lawnGives[0], R.asphaltTo, R.lawnGives[1]]),
    ...breaks(hillFrom, departure, 4, [F.layBy.s[0] - 2, F.layBy.s[0], F.layBy.s[0] + 2, F.layBy.s[1], F.drain.from]).slice(1),
    ...breaks(departure, R.levelAt, 2, [wideFrom]).slice(1),
    ...breaks(R.levelAt, skewFrom, 0.6, [R.levelAt + (F.drain.t[1] - F.drain.t[0])]).slice(1),
    ...breaks(skewFrom, footR, 0.75, []).slice(1),
    ...breaks(footR, riverFootR, 1, [wayS - (H.wayWidth / 2) * stretch, wayS, wayS + (H.wayWidth / 2) * stretch]).slice(1),
  ];
  /** How far a row line leans along the bank: s = r + skew(r) · t. */
  const skew = (r: number) => waySlope * smoothstep(skewFrom, footR, r);
  const rows: Row[] = rowBreaks.slice(0, -1).map((from, index) => ({
    columns: from >= wideFrom - 1e-6 ? wide : columns,
    from,
    to: rowBreaks[index + 1]!,
  }));

  /** The clearing's ground's edge along a column, as its strips' chords lay it (buildClearingGround). */
  const clearingEdge = (t: number) => {
    let best = -Infinity;
    for (let k = 0; k < stripBreaks.length - 1; k++) {
      const [s0, s1] = [stripBreaks[k]!, stripBreaks[k + 1]!];
      const reach = (s: number) => Math.sqrt(Math.max(CLEARING_RADIUS ** 2 - s * s, 0));
      // The chord from (±reach(s0), s0) to (±reach(s1), s1), on the lane's side.
      for (const sign of [-1, 1]) {
        const p0 = { a: sign * reach(s0), s: s0 };
        const p1 = { a: sign * reach(s1), s: s1 };
        // Intersect with the column's line, clearingAt(·, t).
        const o = clearingAt(0, t);
        const d = lane.direction;
        const ex = p1.a - p0.a;
        const ey = p1.s - p0.s;
        const det = d.a * -ey - d.s * -ex;
        if (Math.abs(det) < 1e-12) continue;
        const rx = p0.a - o.a;
        const ry = p0.s - o.s;
        const along = (rx * -ey - ry * -ex) / det;
        const u = (d.a * ry - d.s * rx) / det;
        if (u < -1e-9 || u > 1 + 1e-9) continue;
        const sAt = along;
        // The edge nearest the gate going out: the largest crossing that is
        // still the clearing's outer edge ahead of the gate's line.
        if (sAt > best && sAt < 80) best = sAt;
      }
    }
    return best;
  };
  const edgeByColumn = new Map(wide.map((t) => [t, clearingEdge(t)]));
  const edgeAt = (t: number) => edgeByColumn.get(t) ?? clearingEdge(t);

  // The road's slices: a few rows each, nearest the gate first, and the
  // rows of each drawn chunk.
  // A row too wide for one slice (at the halt, across the bank) is built
  // in parts, a run of its columns each; only its first part carries the
  // boxes standing there.
  const SLICE_PIECES = 18;
  const slices: Array<{ boxes: boolean; columns?: [number, number]; rows: number[]; s: [number, number] }> = [];
  {
    let current: number[] = [];
    let count = 0;
    rows.forEach((row, index) => {
      const pieces = row.columns.length - 1;
      if (pieces > 2 * SLICE_PIECES) {
        if (current.length > 0) {
          slices.push({ boxes: true, rows: current, s: [rows[current[0]!]!.from, row.from] });
          current = [];
          count = 0;
        }
        const parts = Math.ceil(pieces / SLICE_PIECES);
        for (let part = 0; part < parts; part++) {
          const columns: [number, number] = [Math.floor((part * pieces) / parts), Math.floor(((part + 1) * pieces) / parts)];
          slices.push({ boxes: part === 0, columns, rows: [index], s: [row.from, row.to] });
        }
        return;
      }
      current.push(index);
      count += row.columns.length - 1;
      if (count >= SLICE_PIECES) {
        slices.push({ boxes: true, rows: current, s: [rows[current[0]!]!.from, row.to] });
        current = [];
        count = 0;
      }
    });
    if (current.length > 0) slices.push({ boxes: true, rows: current, s: [rows[current[0]!]!.from, rows[current[current.length - 1]!]!.to] });
  }
  const CHUNK_LENGTH = 120;
  const chunkOf = slices.map((slice) => Math.floor(Math.max(slice.s[0] - firstRow, 0) / CHUNK_LENGTH));

  // Corner heights, each piece's own (taken just inside it, so a step
  // along its edge, as at a channel's side or the dock wall, falls between
  // neighbours, not across a piece).
  const inset = 1e-3;
  const cornerOf = (row: Row, column: number, rEnd: 0 | 1, cEnd: 0 | 1) => {
    const t0 = row.columns[column]!;
    const t1 = row.columns[column + 1]!;
    const t = cEnd ? t1 : t0;
    const r = rEnd ? row.to : row.from;
    let s = r + skew(r) * t;
    // At the clearing's edge, the row begins on its chord.
    const edge = edgeAt(t);
    s = Math.max(s, Math.min(edge, row.to + skew(row.to) * t));
    // Only near the drain and at the halt does the ground step.
    if (!(r >= F.drain.from - 0.01 && (Math.abs(t) <= R.level + 1.01 || r >= R.levelAt - 0.01))) {
      return { h: heightAt(s, t), s, t };
    }
    const ts = t + (cEnd ? -inset : inset);
    const rs = r + (rEnd ? -inset : inset);
    const ss = Math.max(rs + skew(rs) * ts, Math.min(edge, row.to + skew(row.to) * ts) + (rEnd ? 0 : inset));
    return { h: height(ss, ts), s, t };
  };

  // The land as its race draws it (on its relief mesh's flat faces, which
  // stand off the hills it follows), at road points, kept.
  const drawnLand = getDrawnCourseLand({ courseId: course.courseId, enclosure });
  const drawnKept = new Map<string, number>();
  const drawnAt = (s: number, t: number) => {
    const key = `${s.toFixed(4)},${t.toFixed(4)}`;
    let kept = drawnKept.get(key);
    if (kept === undefined) {
      const c = clearingAt(s, t);
      drawnKept.set(key, (kept = drawnLand(c.a, c.s)));
    }
    return kept;
  };
  /**
   * Where the land drawn beyond an outer edge of the road (from corner `a`
   * to `b`) stands above its ground, a strip up from the edge to it, in the
   * land's paint and lit as the ground is, so no gap opens between them.
   */
  const skirt = (into: BackRoadGeometry, a: { h: number; s: number; t: number }, b: { h: number; s: number; t: number }) => {
    const [ta, tb] = [drawnAt(a.s, a.t) + 0.02, drawnAt(b.s, b.t) + 0.02];
    if (ta < a.h + 0.01 && tb < b.h + 0.01) return;
    const quad = [point(a.s, a.t, a.h), point(b.s, b.t, b.h), point(b.s, b.t, Math.max(tb, b.h)), point(a.s, a.t, Math.max(ta, a.h))];
    const first = into.positions.length / 3;
    quad.forEach((q, k) => {
      const n = upAt(k === 0 || k === 3 ? a.s : b.s, k === 0 || k === 3 ? a.t : b.t);
      into.positions.push(q.x, q.y, q.z);
      into.normals.push(n.x, n.y, n.z);
      into.colors.push(1, 1, 1, 0.05);
      into.uvs.push(0, 0);
    });
    into.indices.push(first, first + 1, first + 2, first, first + 2, first + 3, first, first + 2, first + 1, first, first + 3, first + 2);
  };

  // Heights at shared corners, kept.
  const heightsKept = new Map<string, number>();
  const heightAt = (s: number, t: number) => {
    const key = `${s.toFixed(4)},${t.toFixed(4)}`;
    let kept = heightsKept.get(key);
    if (kept === undefined) heightsKept.set(key, (kept = height(s, t)));
    return kept;
  };
  /**
   * A corner's shading normal, across its grid neighbours: the row lines
   * either side (`line` is its row line's index) and the columns either
   * side, whose heights the pieces around it share.
   */
  const gridNormal = (line: number, columnsOf: readonly number[], column: number) => {
    const t = columnsOf[column]!;
    const lineS = (index: number, at: number) => {
      const r = rowBreaks[Math.min(Math.max(index, 0), rowBreaks.length - 1)]!;
      return r + skew(r) * at;
    };
    const s = lineS(line, t);
    const before = lineS(line - 1, t);
    const after = lineS(line + 1, t);
    const left = columnsOf[Math.min(column + 1, columnsOf.length - 1)]!;
    const right = columnsOf[Math.max(column - 1, 0)]!;
    const sLeft = lineS(line, left);
    const sRight = lineS(line, right);
    const ds = sub(point(after, t, heightAt(after, t)), point(before, t, heightAt(before, t)));
    const dt = sub(point(sLeft, left, heightAt(sLeft, left)), point(sRight, right, heightAt(sRight, right)));
    let normal = unit(cross(ds, dt));
    if (dot(normal, upAt(s, t)) < 0) normal = scaled(normal, -1);
    return normal;
  };

  /** Whether a piece's plan meets the pipe, between its mouths. */
  const overPipe = (s: number, t: number, halfS: number, halfT: number) => {
    const at = inPipe(s, t);
    const reach = apothem + H.pipe.wall + Math.hypot(halfS, halfT);
    return Math.abs(at.across) < reach && at.along > -0.5 && at.along < H.pipe.length + 0.5;
  };

  // The road's grass (short, meadow, and lawn) is painted by its material
  // from the land's own paint (course-back-road-scene.ts); the rest in
  // its own colour.
  const colorOf = (surface: BackRoadSurface, s: number, t: number): [number, number, number] => {
    switch (surface) {
      case "asphalt":
        return [0.0932, 0.1122, 0.126];
      case "concrete":
        // The apron a little warmer and paler than the tracks, so their ends read.
        return s >= R.levelAt && t >= H.apron[0] && t <= H.apron[1] ? [...COLORS.apron] : [...COLORS.concrete];
      case "paving":
        return [...COLORS.paving];
      default:
        return [1, 1, 1];
    }
  };
  // Each drawn corner's place, shading normal, and UV, kept: pieces share
  // corners.
  const verticesKept = new Map<string, { n: Vector3; p: Vector3; uv: [number, number] }>();
  const vertexOf = (c: { h: number; s: number; t: number }, normal: () => Vector3) => {
    const key = `${c.s.toFixed(4)},${c.t.toFixed(4)},${c.h.toFixed(4)}`;
    let kept = verticesKept.get(key);
    if (!kept) {
      const cl = clearingAt(c.s, c.t);
      kept = {
        n: normal(),
        p: point(c.s, c.t, c.h),
        uv: [0.5 + cl.a / (2 * CLEARING_RADIUS), 0.5 - cl.s / (2 * CLEARING_RADIUS)],
      };
      verticesKept.set(key, kept);
    }
    return kept;
  };

  const slabOf = (p00: Vector3, p10: Vector3, p01: Vector3, p11: Vector3, depth: number) => {
    // As a village's graded pieces: the plane across its diagonals, square
    // axes in it, and its edges' mean lengths.
    const alongEdge = add(sub(p10, p00), sub(p11, p01));
    let normal = cross(sub(p01, p10), sub(p11, p00));
    const upHint = upAt(0, 0);
    normal = scaled(normal, (dot(normal, upHint) < 0 ? -1 : 1) / length(normal));
    const inPlane = sub(alongEdge, scaled(normal, dot(alongEdge, normal)));
    const right = unit(inPlane);
    const forward = cross(right, normal);
    const top = scaled(add(add(p00, p10), add(p01, p11)), 0.25);
    return {
      center: sub(top, scaled(normal, depth / 2)),
      forward,
      halfExtents: {
        x: length(alongEdge) / 4,
        y: depth / 2,
        z: length(add(sub(p01, p00), sub(p11, p10))) / 4,
      },
      right,
      up: normal,
    };
  };

  // Boxes along the road. `at` is the box's footprint centre on the ground
  // (s, t), `base` its foot's height above the floor, `size` (along s,
  // across t, up), `yaw` degrees from the road's +s toward +t; `tilt`
  // stands it square to the ground's slope rather than plumb.
  const boxes: Array<BackRoadBox & { s: number }> = [];
  const groundNormal = (s: number, t: number) => {
    const e = 0.05;
    const ds = sub(point(s + e, t, height(s + e, t)), point(s - e, t, height(s - e, t)));
    const dt = sub(point(s, t + e, height(s, t + e)), point(s, t - e, height(s, t - e)));
    let normal = unit(cross(ds, dt));
    if (dot(normal, upAt(s, t)) < 0) normal = scaled(normal, -1);
    return normal;
  };
  const box = (
    name: string,
    at: { s: number; t: number },
    base: number,
    size: [number, number, number],
    color: readonly [number, number, number],
    kind: BackRoadBox["kind"],
    options: { gloss?: number; hidden?: true; tilt?: boolean; yaw?: number; surface?: BackRoadSurface } = {},
  ) => {
    const yaw = ((options.yaw ?? 0) * Math.PI) / 180;
    const e = 0.05;
    const alongS = unit(sub(point(at.s + e, at.t), point(at.s - e, at.t)));
    const alongT = unit(sub(point(at.s, at.t + e), point(at.s, at.t - e)));
    let boxUp = options.tilt ? groundNormal(at.s, at.t) : upAt(at.s, at.t);
    let forward = add(scaled(alongS, Math.cos(yaw)), alongT, Math.sin(yaw));
    forward = unit(sub(forward, scaled(boxUp, dot(forward, boxUp))));
    let right = cross(boxUp, forward);
    // Keep the frame right-handed as the clearing's slabs are (x right, y up, z forward).
    if (dot(cross(right, boxUp), forward) < 0) right = scaled(right, -1);
    boxUp = unit(boxUp);
    const foot = point(at.s, at.t, base);
    boxes.push({
      center: add(foot, boxUp, size[2] / 2),
      color,
      forward,
      gloss: options.gloss ?? 0.2,
      halfExtents: { x: size[1] / 2, y: size[2] / 2, z: size[0] / 2 },
      ...(options.hidden ? { hidden: true as const } : {}),
      kind,
      name,
      right,
      s: at.s,
      surface: options.surface ?? "concrete",
      up: boxUp,
    });
  };

  // Drain bars, set flush into the tracks: scenery, a dark strip of timber
  // across the lane level with the ground (drawn `proud` over it, so the
  // two never flicker), with no solid of its own. Even 2 cm proud and
  // chamfered, a bar turned a kart at speed off its line.
  const barLength = (2 * (R.tracks[1] + F.bars.overhang)) / Math.cos((F.bars.skew * Math.PI) / 180);
  F.bars.at.forEach((s, index) => {
    const depth = 0.03;
    box(`back-road-drain-bar-${index + 1}`, { s, t: 0 }, height(s, 0) - depth, [F.bars.width, barLength, depth + F.bars.proud], COLORS.timber, "drawn", {
      tilt: true,
      yaw: F.bars.skew,
    });
  });

  // The bench's solids, as the village's (longeron-crossing-blockout.ts):
  // its seat, high enough to drive under, and its two legs. Its model
  // draws them.
  {
    const seatTop = 0.45;
    const seatUnder = 0.35;
    const base = height(F.bench.s, F.bench.t);
    box("back-road-bench-seat", { s: F.bench.s, t: F.bench.t }, base + seatUnder, [0.3, 1.8, seatTop - seatUnder], COLORS.timber, "solid", { hidden: true });
    for (const side of [-1, 1]) {
      box(`back-road-bench-leg-${side > 0 ? 1 : 2}`, { s: F.bench.s, t: F.bench.t + side * 0.85 }, base, [0.3, 0.1, seatUnder], COLORS.timber, "solid", { hidden: true });
    }
  }

  // The fingerpost: a plain post until its model comes.
  box("back-road-fingerpost", { s: F.post.s, t: F.post.t }, height(F.post.s, F.post.t), [F.post.size, F.post.size, F.post.height], COLORS.timber, "solid");

  // The halt. The apron is ground; the rest stands on it or on the bank.
  const along = (s: number, t: number) => ({ s, t });
  const wallRun = { s: waySlope / stretch, t: 1 / stretch };
  const wallYaw = (Math.atan2(wallRun.t, wallRun.s) * 180) / Math.PI;
  // The wall in short lengths, each up to the way's level behind it, as
  // the bank's top follows the way.
  const wallPart = (name: string, from: number, to: number) => {
    const count = Math.ceil((to - from) / 1.5);
    for (let k = 0; k < count; k++) {
      const middle = from + ((to - from) * (k + 0.5)) / count;
      const s = footR + waySlope * middle + (H.wall / 2) * (1 / stretch);
      const t = middle - (H.wall / 2) * (waySlope / stretch);
      const base = haltLevel - 0.3;
      const level = wayLevel(middle);
      const run = ((to - from) / count) * stretch;
      box(`${name}-${k + 1}`, along(s, t), base, [run, H.wall, level - base], COLORS.stucco, "solid", { yaw: wallYaw });
      // Its darker cap, a little proud of both faces.
      box(`${name}-${k + 1}-cap`, along(s, t), level, [run, H.wall + 0.06, 0.06], COLORS.cap, "drawn", { yaw: wallYaw });
    }
  };
  const headHalf = H.headwall.width / 2;
  wallPart("back-road-dock-wall-1", H.wallT[0], forebayT - headHalf * stretch);
  wallPart("back-road-dock-wall-2", forebayT + headHalf * stretch, H.wallT[1]);
  // Walkers' steps, up the wall's face from the apron.
  {
    const rise = wayLevel(H.steps.t) - haltLevel;
    const count = Math.max(1, Math.round(rise / H.steps.riser));
    for (let k = 1; k <= count; k++) {
      const depth = (count - k + 1) * H.steps.tread;
      const s = footR + waySlope * H.steps.t - (depth / 2) / stretch;
      const t = H.steps.t + (depth / 2) * (waySlope / stretch);
      box(`back-road-steps-${k}`, along(s, t), haltLevel - 0.1, [depth, H.steps.width, 0.1 + (rise * k) / count], COLORS.stucco, "solid", {
        yaw: wallYaw - 90,
      });
    }
  }
  // The shelter: posts, a boarded back, a flat roof, and its crates (its
  // model's solids: +x is the road's +s, +z its +t).
  {
    const centre = { s: 759.5, t: -5.85 };
    const at = (x: number, z: number) => along(centre.s + x, centre.t + z);
    for (const x of [-3.3, 0, 3.3]) {
      for (const z of [-1.45, 1.45]) {
        box(`back-road-shelter-post-${x}-${z}`, at(x, z), haltLevel - 0.05, [0.14, 0.14, 2.05], COLORS.shelter, "solid");
      }
    }
    box("back-road-shelter-back", at(0, -1.47), haltLevel - 0.05, [6.74, 0.1, 2.05], COLORS.shelter, "solid");
    box("back-road-shelter-roof", at(0, 0), haltLevel + 2.2, [7.4, 3.8, 0.08], COLORS.tar, "drawn");
    const crate = (name: string, x: [number, number], z: [number, number], y: [number, number], yaw = 0) =>
      box(name, at((x[0] + x[1]) / 2, (z[0] + z[1]) / 2), haltLevel + y[0] - (y[0] === 0 ? 0.02 : 0), [x[1] - x[0], z[1] - z[0], y[1] - y[0] + (y[0] === 0 ? 0.02 : 0)], COLORS.crate, "solid", { yaw });
    crate("back-road-crates-1", [0.6, 3], [-1.38, -0.48], [0, 0.9]);
    crate("back-road-crates-2", [-0.7, 0.5], [-1.38, -0.78], [0, 0.45]);
    crate("back-road-crates-3", [-3, -1.8], [0.5, 1.4], [0, 0.45]);
    crate("back-road-crates-4", [-2.7, -2.1], [0.6, 1.2], [0.45, 0.9], 20);
  }
  // The fruit carrier, parked on the apron beside the shelter, clear of
  // the tracks' lines, facing home (its +z is the road's −s; its +x the
  // road's −t).
  {
    const centre = { s: 760, t: -2.6 };
    const at = (x: number, z: number) => along(centre.s - z, centre.t - x);
    for (const x of [-0.8, 0.8]) {
      for (const z of [-0.8, 0.8]) {
        box(`back-road-carrier-wheel-${x}-${z}`, at(x, z), haltLevel - 0.02, [0.36, 0.16, 0.38], COLORS.tyre, "solid");
      }
    }
    box("back-road-carrier-deck", at(0, 0), haltLevel + 0.3, [2.4, 1.9, 0.2], COLORS.carrier, "solid");
    box("back-road-carrier-load", at(0, 0), haltLevel + 0.5, [2.1, 1.7, 0.55], COLORS.load, "solid");
  }
  // The pipe: a 12-sided tube of planks, dark inside, its floor flat; a
  // headwall at each mouth, and bars shut across the halt's.
  const pipeFrame = (alongPipe: number, across: number, rise: number) => {
    const { s, t } = pipeAt(alongPipe);
    const sideways = { s: -pipeAlong.t, t: pipeAlong.s };
    return { s: s + sideways.s * across, t: t + sideways.t * across, h: pipeFloor + rise };
  };
  const pipeYaw = (Math.atan2(pipeAlong.t, pipeAlong.s) * 180) / Math.PI;
  {
    const sides = H.pipe.sides;
    const plank = 2 * apothem * Math.tan(Math.PI / sides);
    for (let k = 0; k < sides; k++) {
      const angle = -Math.PI / 2 + (2 * Math.PI * k) / sides;
      const radius = apothem + H.pipe.wall / 2;
      const across = Math.cos(angle) * radius;
      const rise = apothem + Math.sin(angle) * radius;
      const at = pipeFrame(H.pipe.length / 2, across, rise);
      // A plank turned about the pipe's axis: drawn as a box whose up is
      // the plank's inward normal, tilted by its angle.
      boxes.push({
        ...tubePlank(at, angle),
        color: COLORS.pipe,
        gloss: 0.1,
        kind: "drivable",
        name: `back-road-pipe-${k + 1}`,
        s: at.s,
        surface: "concrete",
      });
    }
    function tubePlank(at: { s: number; t: number; h: number }, angle: number) {
      const e = 0.05;
      const alongS = unit(sub(point(at.s + e, at.t), point(at.s - e, at.t)));
      const alongT = unit(sub(point(at.s, at.t + e), point(at.s, at.t - e)));
      const floorUp = upAt(at.s, at.t);
      const axis = unit(add(scaled(alongS, pipeAlong.s), alongT, pipeAlong.t));
      const sideways = cross(floorUp, axis);
      // Inward normal of the plank at this angle.
      const inward = unit(add(scaled(sideways, -Math.cos(angle)), floorUp, -Math.sin(angle)));
      const right = cross(inward, axis);
      return {
        center: point(at.s, at.t, at.h),
        forward: axis,
        halfExtents: { x: plank / 2 + 0.01, y: H.pipe.wall / 2, z: H.pipe.length / 2 },
        right,
        up: inward,
      };
    }
    // The headwalls: blocks either side of the bore and over it.
    const top = H.pipe.bore + H.pipe.wall + H.headwall.above;
    for (const [end, alongPipe] of [["halt", -H.headwall.thickness / 2], ["river", H.pipe.length + H.headwall.thickness / 2]] as const) {
      for (const side of [-1, 1]) {
        const width = headHalf - apothem;
        const at = pipeFrame(alongPipe, side * (apothem + width / 2), 0);
        box(`back-road-headwall-${end}-${side > 0 ? "left" : "right"}`, at, pipeFloor - 0.3, [H.headwall.thickness, width, top + 0.3], COLORS.block, "solid", { yaw: pipeYaw });
      }
      const over = pipeFrame(alongPipe, 0, 0);
      box(`back-road-headwall-${end}-over`, over, pipeFloor + H.pipe.bore, [H.headwall.thickness, 2 * apothem, top - H.pipe.bore], COLORS.block, "solid", { yaw: pipeYaw });
    }
    // The screen across the halt's mouth.
    for (let k = 0; k < H.pipe.bars; k++) {
      const across = (k - (H.pipe.bars - 1) / 2) * ((2 * apothem) / H.pipe.bars);
      const at = pipeFrame(-H.headwall.thickness - 0.05, across, 0);
      box(`back-road-pipe-bar-${k + 1}`, at, pipeFloor - 0.05, [0.04, 0.04, H.pipe.bore + 0.1], COLORS.iron, "solid", { gloss: 0.3, yaw: pipeYaw });
    }
  }

  /** The bench's place: its seat's middle, facing +s (the model's own front, +z, turned to it). */
  const bench = {
    at: point(F.bench.s, F.bench.t, height(F.bench.s, F.bench.t)),
    forward: unit(sub(point(F.bench.s + 0.05, F.bench.t), point(F.bench.s - 0.05, F.bench.t))),
    left: unit(sub(point(F.bench.s, F.bench.t + 0.05), point(F.bench.s, F.bench.t - 0.05))),
    up: upAt(F.bench.s, F.bench.t),
  };

  /**
   * One slice of the road: its ground's slabs and drawn top (with sides
   * where neighbours step), and the boxes standing on it. Its top is drawn
   * in four parts: paving, concrete, and asphalt in their own colours
   * (`meadow`, in the kit's coat); grass in the land's own paint (`grass`);
   * the lawn by the old lane (`orchard`, with UVs over the clearing as its
   * grass is, for the orchard's grass to draw it); and where that lawn
   * gives way, the land's paint again just over it (`gives`).
   */
  const slice = (index: number) => {
    const { columns: columnRange, rows: rowIndices } = slices[index]!;
    const slabs: BackRoadSlab[] = [];
    const drawn = { gives: emptyGeometry(), grass: emptyGeometry(), meadow: emptyGeometry(), orchard: emptyGeometry() };
    const tops = new Map<string, { h: [number, number, number, number] }>();
    for (const rowIndex of rowIndices) {
      const row = rows[rowIndex]!;
      const [firstColumn, endColumn] = columnRange ?? [0, row.columns.length - 1];
      for (let column = firstColumn; column < endColumn; column++) {
        const c00 = cornerOf(row, column, 0, 0);
        const c10 = cornerOf(row, column, 0, 1);
        const c01 = cornerOf(row, column, 1, 0);
        const c11 = cornerOf(row, column, 1, 1);
        if (c01.s - c00.s < 1e-3 && c11.s - c10.s < 1e-3) continue;
        const sMid = (c00.s + c10.s + c01.s + c11.s) / 4;
        const tMid = (c00.t + c10.t) / 2;
        let depth: number = COURSE_CLEARING_GROUND.depth;
        const halfS = Math.max(c01.s - c00.s, c11.s - c10.s) / 2;
        const halfT = (c10.t - c00.t) / 2;
        const lowest = Math.min(c00.h, c10.h, c01.h, c11.h);
        if (overPipe(sMid, tMid, halfS, halfT)) {
          // Over the pipe the ground is thin; where the bank falls below
          // its crown, there is only the pipe.
          if (lowest < pipeOuterTop + 0.05) continue;
          depth = Math.min(depth, lowest - pipeOuterTop - 0.01);
        }
        const surface = surfaceAt(sMid, tMid);
        const v = [
          vertexOf(c00, () => gridNormal(rowIndex, row.columns, column)),
          vertexOf(c10, () => gridNormal(rowIndex, row.columns, column + 1)),
          vertexOf(c01, () => gridNormal(rowIndex + 1, row.columns, column)),
          vertexOf(c11, () => gridNormal(rowIndex + 1, row.columns, column + 1)),
        ];
        const p = v.map((vertex) => vertex.p) as [Vector3, Vector3, Vector3, Vector3];
        // A piece the clearing's edge cuts across slantwise is a box all the
        // same: its back reaches under the clearing's ground to the edge's
        // nearer end, so no gap opens behind its slanted edge. (Drawn, it
        // keeps its slant.)
        const back = Math.min(c00.s, c10.s);
        const [b00, b10] =
          sMid < R.asphaltTo && Math.abs(c00.s - c10.s) > 0.05
            ? [point(back, c00.t, c00.h), point(back, c10.t, c10.h)]
            : [p[0], p[1]];
        // A piece whose ground twists or bows more than a flat slab can
        // follow within `FIT` is laid as k × k smaller slabs on the ground
        // itself, so no two neighbours step more than about twice that.
        const smooth = !(row.from >= F.drain.from - 0.01 && (Math.abs(tMid) <= R.level + 1.01 || row.from >= R.levelAt - 0.01));
        let k = 1;
        if (smooth && b00 === p[0] && Math.abs(c00.s - c10.s) < 1e-6 && Math.abs(c01.s - c11.s) < 1e-6) {
          const [s0, s1, t0, t1] = [c00.s, c01.s, c00.t, c10.t];
          const sm = (s0 + s1) / 2;
          const tm = (t0 + t1) / 2;
          const twist = Math.abs(c00.h + c11.h - c10.h - c01.h);
          const bow = Math.max(
            Math.abs(heightAt(sm, t0) - (c00.h + c01.h) / 2),
            Math.abs(heightAt(sm, t1) - (c10.h + c11.h) / 2),
            Math.abs(heightAt(s0, tm) - (c00.h + c10.h) / 2),
            Math.abs(heightAt(s1, tm) - (c01.h + c11.h) / 2),
          );
          k = Math.min(8, Math.max(1, Math.ceil(Math.sqrt((twist / 4 + bow) / FIT))));
          if (k > 1) {
            const at = (i: number, j: number) => {
              const ss = lerp(s0, s1, i / k);
              const tt = lerp(t0, t1, j / k);
              return point(ss, tt, heightAt(ss, tt));
            };
            for (let i = 0; i < k; i++) {
              for (let j = 0; j < k; j++) {
                slabs.push({ ...slabOf(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1), depth), surface });
              }
            }
          }
        } else if (b00 === p[0] && row.from >= R.levelAt - 0.01 && Math.min(...H.wallT.map((end) => Math.abs(tMid - end))) < 8) {
          // Round the dock wall's ends, where pieces lean along the bank and
          // the ground steps at their edges, the same, its smaller slabs
          // laid across the piece's own corners, and the ground sampled just
          // inside it.
          const sMid0 = (c00.s + c10.s + c01.s + c11.s) / 4;
          const sample = (i: number, j: number) => {
            const [u, w] = [j / k, i / k];
            let s = lerp(lerp(c00.s, c10.s, u), lerp(c01.s, c11.s, u), w);
            let t = lerp(c00.t, c10.t, u);
            // Points on its edges are drawn a millimetre in.
            if (u === 0 || u === 1 || w === 0 || w === 1) {
              const off = Math.hypot(sMid0 - s, tMid - t) || 1;
              s += ((sMid0 - s) / off) * inset;
              t += ((tMid - t) / off) * inset;
            }
            return { h: height(s, t), s, t };
          };
          k = 2;
          const mid = sample(1, 1);
          const edges = [sample(0, 1), sample(1, 0), sample(1, 2), sample(2, 1)];
          const twist = Math.abs(c00.h + c11.h - c10.h - c01.h);
          const bow = Math.max(
            Math.abs(mid.h - (c00.h + c10.h + c01.h + c11.h) / 4),
            Math.abs(edges[0]!.h - (c00.h + c10.h) / 2),
            Math.abs(edges[1]!.h - (c00.h + c01.h) / 2),
            Math.abs(edges[2]!.h - (c10.h + c11.h) / 2),
            Math.abs(edges[3]!.h - (c01.h + c11.h) / 2),
          );
          k = Math.min(4, Math.max(1, Math.ceil(Math.sqrt((twist / 4 + bow) / FIT))));
          if (k > 1) {
            const at = (i: number, j: number) => {
              const c = sample(i, j);
              return point(c.s, c.t, c.h);
            };
            for (let i = 0; i < k; i++) {
              for (let j = 0; j < k; j++) {
                slabs.push({ ...slabOf(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1), depth), surface });
              }
            }
          }
        }
        if (k === 1) slabs.push({ ...slabOf(b00, b10, p[2], p[3], depth), surface });
        tops.set(`${rowIndex}:${column}`, { h: [c00.h, c10.h, c01.h, c11.h] });
        // Grass is drawn in the land's own paint (`grass`), but the mown
        // lawn by the old lane, drawn as the orchard's lawn inside the fence
        // (`orchard`) until it gives way to it along `lawnGives`, where the
        // land's paint lies just over it in growing patches (`gives`).
        const grassy = surface === "short-grass" || surface === "meadow" || surface === "lawn";
        const lawn = grassy && surface !== "meadow" && sMid < R.lawnGives[1];
        const target = !grassy ? drawn.meadow : lawn ? drawn.orchard : drawn.grass;
        const gloss = surface === "concrete" || surface === "paving" ? 0.12 : 0.05;
        const lay = (into: BackRoadGeometry, lift: number) => {
          const first = into.positions.length / 3;
          ([[c00, v[0]!], [c01, v[2]!], [c11, v[3]!], [c10, v[1]!]] as const).forEach(([c, vertex]) => {
            into.positions.push(vertex.p.x + vertex.n.x * lift, vertex.p.y + vertex.n.y * lift, vertex.p.z + vertex.n.z * lift);
            into.normals.push(vertex.n.x, vertex.n.y, vertex.n.z);
            const color = colorOf(surface, c.s, c.t);
            into.colors.push(color[0], color[1], color[2], gloss);
            into.uvs.push(...vertex.uv);
          });
          wind(into, first, p[0], p[2], p[3], upAt(sMid, tMid));
        };
        lay(target, 0);
        if (lawn && sMid >= R.lawnGives[0]) lay(drawn.gives, 0.003);
        // Sides where this piece steps from the one before it in its row,
        // or the row before it (in this slice or the last).
        const sideTo = (other: { h: [number, number, number, number] } | undefined, a: [typeof c00, typeof c00], mine: [number, number], theirs: [number, number]) => {
          if (!other) return;
          const [ha, hb] = theirs.map((i) => other.h[i]!) as [number, number];
          const [ma, mb] = mine.map((i) => [c00, c10, c01, c11][i]!.h) as [number, number];
          if (Math.abs(ha - ma) < 0.005 && Math.abs(hb - mb) < 0.005) return;
          // The dock wall's face is the wall's own: a side there would lie
          // in its plane and flicker through it.
          const onFace = (c: typeof c00) =>
            Math.abs(fromWay(c.s, c.t) + H.wayWidth / 2 + H.wayRise * H.bankSlope) < 0.01 && c.t >= H.wallT[0] - 0.01 && c.t <= H.wallT[1] + 0.01;
          if (onFace(a[0]) && onFace(a[1])) return;
          const quad = [
            point(a[0].s, a[0].t, ma), point(a[1].s, a[1].t, mb), point(a[1].s, a[1].t, hb), point(a[0].s, a[0].t, ha),
          ] as const;
          const firstSide = target.positions.length / 3;
          const facing = unit(cross(sub(quad[1], quad[0]), upAt(a[0].s, a[0].t)));
          quad.forEach((q) => {
            target.positions.push(q.x, q.y, q.z);
            target.normals.push(facing.x, facing.y, facing.z);
            target.colors.push(...COLORS.concrete, 0.1);
            target.uvs.push(0, 0);
          });
          target.indices.push(firstSide, firstSide + 1, firstSide + 2, firstSide, firstSide + 2, firstSide + 3);
          target.indices.push(firstSide, firstSide + 2, firstSide + 1, firstSide, firstSide + 3, firstSide + 2);
        };
        const known = (key: string) => tops.get(key) ?? previousTops.get(key);
        if (column > 0) sideTo(known(`${rowIndex}:${column - 1}`), [c00, c01], [0, 2], [1, 3]);
        const before = rows[rowIndex - 1];
        if (before && before.columns === row.columns) sideTo(known(`${rowIndex - 1}:${column}`), [c00, c10], [0, 1], [2, 3]);
        // Its outer edges, where the land drawn beside them stands higher.
        if (column === 0) skirt(drawn.grass, c00, c01);
        if (column === row.columns.length - 2) skirt(drawn.grass, c11, c10);
        if (rowIndex === rows.length - 1) skirt(drawn.grass, c01, c11);
        if (before && before.columns !== row.columns && (c00.t >= before.columns[before.columns.length - 1]! || c10.t <= before.columns[0]!)) {
          skirt(drawn.grass, c10, c00);
        }
      }
    }
    // Kept for the next slices: this row's and the one before it.
    const lastRow = rowIndices[rowIndices.length - 1]!;
    for (const key of [...previousTops.keys()]) if (Number(key.split(":")[0]) < lastRow - 1) previousTops.delete(key);
    tops.forEach((value, key) => previousTops.set(key, value));
    if (!slices[index]!.boxes) return { boxes: [], drawn, slabs };
    const later = slices.slice(index + 1).find((other) => other.boxes);
    const sliceBoxes = boxes.filter((item) => {
      const from = slices[index]!.s[0];
      const to = later ? later.s[0] : Infinity;
      return item.s >= (index === 0 ? -Infinity : from) && item.s < to;
    });
    return { boxes: sliceBoxes, drawn, slabs };
  };
  // The top heights of the last rows built, for the next slices' sides.
  const previousTops = new Map<string, { h: [number, number, number, number] }>();

  /**
   * The lane's asphalt on from the clearing's edge to `asphaltTo`, drawn as
   * the orchard lane is inside it (getCourseOrchardLane): a strip lifted a
   * centimetre over the ground, its edges wandering on with the same noise,
   * so the two meet without a seam.
   */
  const asphalt = () => {
    const geometry = emptyGeometry();
    const startS = lane.toEdge - lane.toFence;
    const section = COURSE_CLEARING_VERGE.width / COURSE_CLEARING_VERGE.pieces;
    const count = Math.ceil((R.asphaltTo - startS) / section);
    for (let k = 0; k <= count; k++) {
      const s = Math.min(startS + k * section, R.asphaltTo);
      const along = lane.toFence + s;
      for (const side of [-1, 1]) {
        const wander = 0.1 * (valueNoise(along / 3.5 + side * 17.3, side * 5.1) - 0.5);
        const t = side * (lane.width / 2 + wander);
        const at = point(s, t, height(s, t) + 0.01);
        const n = upAt(s, t);
        geometry.positions.push(at.x, at.y, at.z);
        geometry.normals.push(n.x, n.y, n.z);
        geometry.colors.push(1, 1, 1, 1);
        geometry.uvs.push(0, 0);
      }
      if (k > 0) {
        const first = (k - 1) * 2;
        const p = (i: number) => ({ x: geometry.positions[i * 3]!, y: geometry.positions[i * 3 + 1]!, z: geometry.positions[i * 3 + 2]! });
        const facing = dot(cross(sub(p(first + 1), p(first)), sub(p(first + 3), p(first))), upAt(s, 0));
        geometry.indices.push(...(facing >= 0 ? [first, first + 1, first + 3, first, first + 3, first + 2] : [first, first + 3, first + 1, first, first + 2, first + 3]));
      }
    }
    return geometry;
  };

  // A course point's place in the road's frame, from the habitat's
  // cylinder: metres along and across the lane, and above the floor.
  const placement = enclosure.placement;
  const axisPoint = getClearingFloor(enclosure).frame.point(placement.axial, placement.azimuth, 0);
  const frame = getClearingFloor(enclosure).frame;
  const radius = frame.definition.radius;
  const gate = lane.at(lane.toFence);
  const toRoad = (position: Vector3) => {
    const v = sub(position, axisPoint);
    const a = dot(v, frame.sunward);
    const w = sub(v, scaled(frame.sunward, a));
    const around = Math.atan2(dot(w, frame.spinward), -w.y);
    const rel = { a: a - gate.a, s: radius * around - gate.s };
    return {
      above: radius - length(w),
      s: rel.a * lane.direction.a + rel.s * lane.direction.s,
      t: rel.a * across.a + rel.s * across.s,
    };
  };

  // The ring of the clearing's ground outside its fence, out to the
  // clearing's edge: tall meadow grass all round, but where the lane and
  // its verges cross it. Laid as thin slabs just over the clearing's own
  // lawn (which stays beneath it, so there is never a hole), with the road,
  // since only a kart through the gate can reach it.
  const ring = (() => {
    const inner = COURSE_CLEARING_FENCE.radius;
    const outer = CLEARING_RADIUS + 0.5;
    const count = Math.ceil((2 * Math.PI * outer) / 5);
    const keepClear = R.asphaltHalf + R.verge;
    const gate = clearingAt(0, 0);
    const lift = 0.02;
    const segments: Array<{ key: number; slab: BackRoadSlab; corners: Vector3[]; normal: Vector3 }> = [];
    for (let k = 0; k < count; k++) {
      const angles = [(2 * Math.PI * k) / count, (2 * Math.PI * (k + 1)) / count];
      const corners2 = [inner, outer].flatMap((r) => angles.map((angle) => ({ a: r * Math.cos(angle), s: r * Math.sin(angle) })));
      // Clear of the lane and its verges, where the lane crosses the ring.
      const nearLane = corners2.some((c) => {
        const along = (c.a - lane.start.a) * lane.direction.a + (c.s - lane.start.s) * lane.direction.s;
        const off = (c.a - lane.start.a) * across.a + (c.s - lane.start.s) * across.s;
        return along > 0 && Math.abs(off) < keepClear;
      });
      if (nearLane) continue;
      const mid = { a: (corners2[0]!.a + corners2[3]!.a) / 2, s: (corners2[0]!.s + corners2[3]!.s) / 2 };
      const n = up(mid.a, mid.s);
      const p = corners2.map((c) => add(floor(c.a, c.s), scaled(up(c.a, c.s), lift)));
      // Order p00 (inner, first), p10 (inner, second), p01 (outer, first), p11 (outer, second).
      const slab = { ...slabOf(p[0]!, p[1]!, p[2]!, p[3]!, 0.1), surface: "meadow" as const };
      segments.push({ corners: [p[0]!, p[2]!, p[3]!, p[1]!], key: Math.hypot(mid.a - gate.a, mid.s - gate.s), normal: n, slab });
    }
    segments.sort((x, y) => x.key - y.key);
    const drawn = emptyGeometry();
    for (const segment of segments) {
      const first = drawn.positions.length / 3;
      for (const corner of segment.corners) {
        drawn.positions.push(corner.x, corner.y, corner.z);
        drawn.normals.push(segment.normal.x, segment.normal.y, segment.normal.z);
        drawn.colors.push(1, 1, 1, 0.05);
        drawn.uvs.push(0, 0);
      }
      wind(drawn, first, segment.corners[0]!, segment.corners[1]!, segment.corners[2]!, segment.normal);
    }
    const slices: Array<{ key: number; slabs: BackRoadSlab[] }> = [];
    for (let k = 0; k < segments.length; k += 18) {
      const group = segments.slice(k, k + 18);
      slices.push({ key: group[0]!.key, slabs: group.map((segment) => segment.slab) });
    }
    return { drawn, slices };
  })();

  return {
    ring,
    asphalt,
    toRoad,
    /** The bench's place, for the village's bench model. */
    bench,
    boxes,
    chunkOf,
    /** Which chunk each slice draws in, and how many chunks there are. */
    chunkCount: Math.max(...chunkOf) + 1,
    clearingAt,
    footR,
    grade,
    haltLevel,
    height,
    natural,
    pipe: { floor: pipeFloor, length: H.pipe.length, mouth: { s: mouthS, t: forebayT } },
    point,
    rows,
    slice,
    sliceCount: slices.length,
    slices,
    surfaceAt,
    upAt,
    way: { level: wayLevel, s: wayS, slope: waySlope },
    /** The run down to the halt: its held slope, its foot's length, where it starts. */
    run: { departure, foot: chosen.foot, held: chosen.held },
  };
}

export type BackRoad = NonNullable<ReturnType<typeof getBackRoad>>;

function emptyGeometry(): BackRoadGeometry {
  return { colors: [], indices: [], normals: [], positions: [], uvs: [] };
}

/** Indices for the quad just pushed (its four corners in order), wound to face `up`. */
function wind(target: BackRoadGeometry, first: number, p0: Vector3, p1: Vector3, p2: Vector3, up: Vector3) {
  const facing = dot(cross(sub(p1, p0), sub(p2, p0)), up);
  target.indices.push(
    ...(facing >= 0
      ? [first, first + 1, first + 2, first, first + 2, first + 3]
      : [first, first + 2, first + 1, first, first + 3, first + 2]),
  );
}

/** A box's drawn faces, in its colour, appended to `target`. */
export function addBackRoadBox(target: BackRoadGeometry, item: BackRoadBox) {
  const { center, forward, halfExtents, right, up } = item;
  const corner = (x: number, y: number, z: number) =>
    add(add(add(center, right, x * halfExtents.x), up, y * halfExtents.y), forward, z * halfExtents.z);
  const faces: Array<[Vector3, Array<[number, number, number]>]> = [
    [up, [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]]],
    [scaled(up, -1), [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]],
    [right, [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]],
    [scaled(right, -1), [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]],
    [forward, [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
    [scaled(forward, -1), [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]]],
  ];
  for (const [normal, corners] of faces) {
    const first = target.positions.length / 3;
    const points = corners.map(([x, y, z]) => corner(x, y, z));
    points.forEach((p) => {
      target.positions.push(p.x, p.y, p.z);
      target.normals.push(normal.x, normal.y, normal.z);
      target.colors.push(item.color[0], item.color[1], item.color[2], item.gloss);
      target.uvs.push(0, 0);
    });
    wind(target, first, points[0]!, points[1]!, points[2]!, normal);
  }
}

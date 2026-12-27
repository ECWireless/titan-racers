import { getCourseLand, getDrawnCourseLand } from "../enclosure/course-hill";
import type { CourseSite } from "../enclosure/course-sites";
import { getRoadTreeStrips, plantCourseTrees, type RoadTreePlanting } from "../enclosure/enclosure-structures";
import {
  CLEARING_RADIUS,
  parkTree,
  roadAcross,
  smoothstep,
  valueNoise,
} from "../enclosure/habitat-land";
import { add, cross, dot, scaled, type Vector3 } from "../enclosure/island-three";
import { finishParts } from "../runtime/keep-last";
import {
  COURSE_CLEARING_GROUND,
  COURSE_CLEARING_VERGE,
  COURSE_CLEARING_FENCE,
  COURSE_CLEARING_GATE,
  getClearingFloor,
  getClearingFootprint,
  getCourseClearingLane,
} from "./course-clearing";
import { BACK_ROAD_FALL_DEPTH } from "../physics/rotating-habitat";
import { CONCRETE, KIT_MINERAL_CODE, linear } from "./course-building-kit-geometry";
import type { CourseDocument } from "./course-document";
import { COURSE_MODELS, type CourseModel } from "./course-models";
import { getParkShadeTreeTrunk } from "./course-park-geometry";
import { isInBore, layPipe, pipeEnd, type PipeFrame, toPipe } from "./course-pipe";
import { layWayFence, PAST_WAY_FENCE } from "./course-way-fence";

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
 * The fittings along the road, in its frame. Drain bars: squared oak across
 * the tracks, `width` wide, flush (drawn `proud` above them), `skew` degrees
 * off square, from `overhang` past the right track's outer edge to `short`
 * of the drain's near edge, crossing the lane's middle at each of `at`; a
 * wet gully `gully` wide along each one's uphill face. The crest's lay-by,
 * level with the left track, its bench (the village's model) and a
 * fingerpost behind it. The drain: an open channel down the lane's left
 * side from `from`, and along the apron's left edge.
 */
export const BACK_ROAD_FITTINGS = {
  bars: { at: [640, 665, 690, 715], gully: 0.15, overhang: 0.12, proud: 0.005, short: 0.015, skew: 20, width: 0.12 },
  bench: { s: 537, t: 7.2 },
  drain: { apronT: [9.4, 10] as const, depth: 0.08, from: 560, t: [3.1, 3.7] as const },
  layBy: { s: [529, 547] as const, t: [1.15, 6.15] as const },
  post: { height: 2.25, s: 546, size: 0.12, t: 7.2 },
} as const;

/**
 * A distant tree on the road's ground, drawn once the road stands as the
 * course's own beech (buildParkShadeTree): grown from `seed`, `scale` times
 * its 10.5 m, its front `yaw` degrees from the lane's way out toward its
 * left, its foot `sink` into the ground.
 */
export const BACK_ROAD_BEECH = { scale: 1.43, seed: 7, sink: 0.15, yaw: 0 } as const;

/**
 * The halt where the lane meets the valley's way: its concrete apron from
 * `levelAt` to the bank's foot across `apron`; the way `wayWidth` wide and
 * `wayRise` above the natural ground at its centre line, on a bank whose
 * sides fall 1 in `bankSlope`, with real ground for it across `bankT`; the
 * dock wall `wall` thick along the bank's foot across `wallT`, the bank
 * falling 1 in `endSlope` round each of its ends (its tip rounded over
 * `endRound`); walkers'
 * steps at `steps.t`; the forebay where the drain widens, from `forebay.from`;
 * and the pipe under the bank, its bore `pipe.bore` across the flats of its
 * `pipe.sides` sides, `pipe.length` long, its floor `pipe.above` over the
 * natural ground at the river side's bank foot, crossing the way's centre
 * line near `pipe.t`. A headwall stands at each mouth (its model's box, the
 * bore's ring `headwall.ring` proud of its face), and a screen of upright
 * round bars, `pipe.bar` across at `pipe.bars` from the bore's middle, is
 * shut across the halt's, `pipe.screen` in front of the ring (its model's
 * box `pipe.screenDepth` deep). The way's fence (course-way-fence.ts)
 * stands `fence.before` the bank's foot, from the dock wall to each edge of
 * the bank's real ground; about each end of the wall it goes out round the
 * foot of the earth heaped there, in `fence.bays` bays that keep
 * `fence.clear` of the wall's end, each to a post against the wall's face.
 */
export const BACK_ROAD_HALT = {
  apron: [-8, 10] as const,
  bankSlope: 2,
  bankT: [-30, 34] as const,
  endRound: 1,
  endSlope: 2,
  fence: { bays: 4, before: 0.03, clear: 3.05 },
  forebay: { from: 760, side: 3, width: 1.5 },
  headwall: {
    height: COURSE_MODELS["pipe-headwall"].size.y,
    ring: 0.05,
    thickness: COURSE_MODELS["pipe-headwall"].size.z,
    width: COURSE_MODELS["pipe-headwall"].size.x,
  },
  pipe: {
    above: 0.25,
    bar: 0.02,
    bars: [-0.4, -0.2, 0, 0.2, 0.4],
    bore: 1.2,
    length: 18,
    screen: 0.03,
    screenDepth: COURSE_MODELS["pipe-screen"].size.z,
    sides: 24,
    wall: 0.08,
  },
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
export type RoadPlace = { s: number; t: number };

/**
 * A half of the back road's free drive, in its own frame: the `line` a solo
 * race ends at going out, how far across the road (`half`) a move counts as
 * on its ground, the places a reset returns to, and the `gate` back in:
 * where the road passes through it, how far across that counts, and the
 * place just inside it a kart that comes back in is set, facing home.
 */
export type BackRoadFreeDriveRule = {
  gate: { half: number; inside: number; s: number };
  half: number;
  line: number;
  markers: ReadonlyArray<RoadPlace>;
};

/**
 * The village's free drive: BACK_ROAD_FREE_DRIVE's line and markers, and
 * the halt's marker, mid-way across its apron from the lane's level to the
 * bank's foot (`footR`).
 */
export function getBackRoadFreeDrive(road: { footR: number }): BackRoadFreeDriveRule {
  const { half, inside, line } = BACK_ROAD_FREE_DRIVE;
  return { gate: { half, inside: -inside, s: 0 }, half, line, markers: getBackRoadMarkers(road) };
}

/** The village's free drive, before the road is worked out: all but its markers. */
const VILLAGE_FREE_DRIVE: Omit<BackRoadFreeDriveRule, "markers"> = {
  gate: { half: BACK_ROAD_FREE_DRIVE.half, inside: -BACK_ROAD_FREE_DRIVE.inside, s: 0 },
  half: BACK_ROAD_FREE_DRIVE.half,
  line: BACK_ROAD_FREE_DRIVE.line,
};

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
 * road there is a racer who has not finished. The village's line unless
 * another half's `rule` is given.
 */
export function crossesBackRoadLine(
  from: RoadPlace,
  to: RoadPlace,
  { room }: { room: boolean },
  rule: Omit<BackRoadFreeDriveRule, "markers"> = VILLAGE_FREE_DRIVE,
) {
  const { half, line } = rule;
  return !room && from.s < line && to.s >= line && Math.abs(acrossAt(from, to, line)) <= half;
}

/** How far across the lane a move from `from` to `to` is where it passes `s`. */
function acrossAt(from: RoadPlace, to: RoadPlace, s: number) {
  return to.s === from.s ? to.t : from.t + ((to.t - from.t) * (s - from.s)) / (to.s - from.s);
}

/**
 * The marker a kart's move from `from` to `to` passes, on the road's ground,
 * facing the way it went; the place inside the gate, facing home, when it
 * passes in through the gate; null when it passes none. The village's gate
 * unless another half's `rule` is given.
 */
export function passedBackRoadMarker(
  markers: readonly RoadPlace[],
  from: RoadPlace,
  to: RoadPlace,
  rule: Omit<BackRoadFreeDriveRule, "markers"> = VILLAGE_FREE_DRIVE,
): BackRoadMarker | null {
  const { gate, half } = rule;
  const onGround = (s: number, reach = half) => Math.abs(acrossAt(from, to, s)) <= reach;
  if (from.s >= gate.s && to.s < gate.s) return onGround(gate.s, gate.half) ? { s: gate.inside, t: 0, way: -1 } : null;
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
 * The kit's mineral finishes the road's built things are drawn in
 * (course-building-kit-materials.ts): cast or precast concrete, a wall's
 * stucco, or sawn timber.
 */
export type BackRoadFinish = "concrete" | "stucco" | "timber";

/**
 * A plain solid shape along the road: a box, drawn in one of the kit's
 * mineral finishes tinted an honest colour (linear), and `drivable` (wheels
 * ride it), `solid` (karts hit it), or only drawn. Its faces' UVs are
 * metres, u along its length (its forward axis, or across it on its ends),
 * from `u0`; concrete shows a joint every `units` metres along u.
 */
export type BackRoadBox = BackRoadSlab & {
  color: readonly [number, number, number];
  finish: BackRoadFinish;
  /**
   * The faces drawn, by bit: its top 1, bottom 2, right 4, left 8, front
   * 16, back 32; all when left out. Faces no one sees (a plank's ends
   * against its neighbors') cost triangles for nothing.
   */
  faces?: number;
  /** A solid only, drawn by a model in its place. */
  hidden?: true;
  kind: "drawn" | "drivable" | "solid";
  /**
   * Drawn only near (planks, posts) or only far (a plain deck for them),
   * as the river road's scene draws its stretch's near or far drawing;
   * always when left out.
   */
  lod?: "far" | "near";
  /** The model that draws it, which it stands or falls with. */
  model?: CourseModel;
  name: string;
  /** A tree's trunk, which the chase camera looks past, as a course tree's. */
  tree?: true;
  u0?: number;
  units?: number;
};

/**
 * A beech the road draws in a distant tree's place (BACK_ROAD_BEECH): its
 * foot's middle (`at`), its upright frame as a model's, its seed and scale,
 * its place on the road, and the distant tree's (axial, across) it stands
 * in for.
 */
export type BackRoadBeech = {
  at: Vector3;
  s: number;
  scale: number;
  seed: number;
  t: number;
  tree: [number, number];
  x: Vector3;
  y: Vector3;
  z: Vector3;
};

/**
 * A modelled object the road draws (course-models.ts): its foot's middle,
 * on the ground, and its axes in course coordinates (`x`, `y` up, `z` its
 * front), right-handed as its mesh is; the stretch of road it stands by (`s`),
 * and the group it is drawn in: the crest's or the halt's; on the river
 * road, the landing's, the end's, or the lawn's (its gateway and outlet),
 * or those drawn only near the kart (`near`, and its reeds). A bay laid end
 * to end may be stretched along x and across z (`scale`) to fit its run;
 * stretched across with `keep`, all of it past `keep` either side of its
 * middle (its edges and piles) keeps its size and only moves out to its
 * new width, and what is inside stretches to meet it (stretchModelAcross).
 */
export type BackRoadModel = {
  at: Vector3;
  group: "crest" | "end" | "halt" | "landing" | "lawn" | "near" | "reeds";
  model: CourseModel;
  s: number;
  scale?: { keep?: number; x: number; z: number };
  x: Vector3;
  y: Vector3;
  z: Vector3;
};

/**
 * Where a placed model's point `z` across it lands, its model `half` wide
 * either side, stretched across by `scale` (BackRoadModel's): and how much
 * that part of it is stretched, to squeeze its normals by.
 */
export function stretchModelAcross(z: number, half: number, scale: BackRoadModel["scale"]) {
  const by = scale?.z ?? 1;
  const keep = scale?.keep;
  if (keep === undefined) return { stretch: by, z: z * by };
  // Every part past `keep` moves out by the width added each side.
  const added = (by - 1) * half;
  if (Math.abs(z) > keep) return { stretch: 1, z: z + Math.sign(z) * added };
  const stretch = (keep + added) / keep;
  return { stretch, z: z * stretch };
}

/**
 * Drawn geometry: per vertex its place, normal, colour (linear, and its
 * alpha: the coat's gloss, or the mineral finishes' baked shade), and UVs,
 * the kit's two streams (`uvs1` empty where both are `uvs`).
 */
export type BackRoadGeometry = {
  colors: number[];
  indices: number[];
  normals: number[];
  positions: number[];
  uvs: number[];
  uvs1: number[];
};

/**
 * A drain bar across the lane: its middle line crosses the lane's middle at
 * `s0` and runs along `d` (s, t a metre of it), `up` square to it up the
 * lane; its top reaches `half` either side of that line, from `from` across
 * the lane to `end`, and its gully `gully` farther up from it, out to `to`.
 * `sRange`: the road distances both reach.
 */
type BarCut = {
  d: { s: number; t: number };
  end: number;
  from: number;
  gully: number;
  half: number;
  s0: number;
  sRange: [number, number];
  to: number;
  up: { s: number; t: number };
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

// Tints for the kit's mineral finishes, which take their colour from the
// tint and their grain from the kit's scans. The apron's cast concrete a
// little warmer and paler than the tracks, so their ends read; the dock
// wall in the village's buff wash under the kit's own concrete cap; the
// channel's precast units darker with the wet; the pipe's bore near black.
export const BACK_ROAD_COLORS = {
  apron: [0.29, 0.27, 0.23],
  cap: CONCRETE,
  channel: [0.2, 0.19, 0.17],
  concrete: BACK_ROAD_TRACK_COLOR,
  paving: [0.24, 0.22, 0.2],
  pipe: [0.03, 0.03, 0.03],
  stucco: linear("#d6cbb4"),
  timber: [0.11, 0.085, 0.06],
} as const satisfies Record<string, readonly [number, number, number]>;

/** Each finish's code for the kit's mineral shader (KIT_MINERAL_CODE). */
export const BACK_ROAD_FINISH_CODES: Record<BackRoadFinish, number> = {
  concrete: KIT_MINERAL_CODE.concrete,
  stucco: KIT_MINERAL_CODE.stucco,
  timber: KIT_MINERAL_CODE.timber,
};
/** The road's seed in its finishes' codes: one for all of it (the kit's seeds vary only a house's tones). */
export const BACK_ROAD_FINISH_SEED = 0.37;
/**
 * The concrete tracks, cast in bays `bay` metres long, each its own tone;
 * a soft shade `edge` metres in from each edge, where the grass's fringe
 * overhangs it (`fringe` metres, course-back-road-scene.ts).
 */
export const BACK_ROAD_TRACKS = { bay: 2.4, edge: 0.05, fringe: 0.06 } as const;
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
export function getBackRoad(course: BackRoadCourse) {
  return finishParts(backRoadSteps(course));
}

type BackRoadCourse = Pick<CourseDocument, "enclosure"> & Pick<CourseSite, "courseId">;

/** The working out of the back road (getBackRoad), stopping between steps of a few milliseconds, as the river road's does (riverRoadSteps). */
export function* backRoadSteps(course: BackRoadCourse) {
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
  yield;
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
  yield;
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
  yield;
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
  /**
   * The slice whose boxes take a box (or a dressing) at road distance `s`:
   * the last of those carrying boxes that starts at or before it, the first
   * taking all before it; as `slice` gives them, and as the scene finds a
   * box's chunk.
   */
  const boxSlices = slices.flatMap((slice, index) => (slice.boxes ? [index] : []));
  const sliceOfBox = (s: number) => {
    let [lo, hi] = [0, boxSlices.length - 1];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (slices[boxSlices[mid]!]!.s[0] <= s) lo = mid;
      else hi = mid - 1;
    }
    return boxSlices[lo] ?? -1;
  };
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

  /** Whether a road point is across the road's band: its own ground there, the land's relief beyond. */
  const inBand = (s: number, t: number) =>
    s >= R.levelAt - R.blend ? t >= H.bankT[0] && t <= H.bankT[1] : Math.abs(t) <= R.level + R.blend;
  const onRoadGround = (s: number, t: number) => s >= firstRow && s <= riverFootR && inBand(s, t);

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
  // from the land's own paint (course-back-road-scene.ts); what is built,
  // in the kit's mineral finishes: its tint, its UVs in metres with u along
  // the run of its joints, and its joints' spacing (0 for none). The
  // asphalt beneath the old lane's own strip; the way's paving, its joints
  // across it; the channel's and forebay's precast units; the apron's cast
  // slabs, mottled as concrete weathers; the lay-by cast in bays as the
  // tracks are (whose bays are drawn apart, each its own tone).
  const inChannel = (s: number, t: number) =>
    channels.some((rect) => s > rect.s[0] && s < rect.s[1] && t > rect.t[0] && t < rect.t[1]) ||
    (s > H.forebay.from && Math.abs(t - forebayT) < H.forebay.width / 2 + 0.8);
  const builtOf = (surface: BackRoadSurface, s: number, t: number, sMid: number, tMid: number) => {
    if (surface === "asphalt") return { color: [0.0932, 0.1122, 0.126], u: s, units: 0, v: t };
    if (surface === "paving") return { color: [...BACK_ROAD_COLORS.paving], u: t, units: 4, v: s };
    if (inChannel(sMid, tMid)) return { color: [...BACK_ROAD_COLORS.channel], u: s, units: 1, v: t };
    // A shade under its tint, as the tracks' bays are: the kit's concrete lights brighter close to.
    const mottle = 0.8 + 0.16 * valueNoise(s / 5 + 3.1, t / 5 + 7.7);
    if (sMid >= R.levelAt) return { color: BACK_ROAD_COLORS.apron.map((c) => c * mottle), u: s, units: 3, v: t };
    return { color: BACK_ROAD_COLORS.concrete.map((c) => c * mottle), u: s, units: BACK_ROAD_TRACKS.bay, v: t };
  };
  /** Whether a piece of the given surface, at its middle, is a track's concrete (drawn in bays). */
  const isTrack = (surface: BackRoadSurface, sMid: number, tMid: number) =>
    surface === "concrete" && sMid >= R.asphaltTo && sMid < R.levelAt && !inChannel(sMid, tMid) &&
    Math.abs(tMid) > R.tracks[0] && Math.abs(tMid) < R.tracks[1];
  /** A track bay's tone: most a little lighter or darker, one in nine a paler repair, a few greened by lichen. */
  const bayTint = (bay: number, side: number): [number, number, number] => {
    const draw = (k: number) => {
      const x = Math.sin(bay * 12.9898 + side * 78.233 + k * 37.719) * 43758.5453;
      return x - Math.floor(x);
    };
    // A shade under the land's far paint of them: the kit's concrete lights brighter close to.
    const tone = 0.84 + 0.1 * draw(0);
    const [r, g, b] = BACK_ROAD_COLORS.concrete;
    if (draw(1) < 0.11) return [r * 0.98, g * 0.97, b * 0.93];
    if (draw(2) < 0.14) return [r * tone * 0.98, g * tone, b * tone * 0.94];
    return [r * tone, g * tone, b * tone];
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
  // Drawn things not boxes, each with the road distance it stands at, drawn with its slice's boxes.
  const dressings: Array<{ geometry: BackRoadGeometry; s: number }> = [];
  // Each drain bar's place, which its slice's ground is cut about (cutUnderBars).
  const barCuts: BarCut[] = [];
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
    options: { finish?: BackRoadFinish; hidden?: true; tilt?: boolean; u0?: number; units?: number; yaw?: number; surface?: BackRoadSurface } = {},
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
      finish: options.finish ?? "concrete",
      forward,
      halfExtents: { x: size[1] / 2, y: size[2] / 2, z: size[0] / 2 },
      ...(options.hidden ? { hidden: true as const } : {}),
      kind,
      name,
      right,
      s: at.s,
      surface: options.surface ?? "concrete",
      ...(options.u0 !== undefined ? { u0: options.u0 } : {}),
      ...(options.units !== undefined ? { units: options.units } : {}),
      up: boxUp,
    });
  };

  // The modelled objects, and their solids: each solid a box in its
  // model's own frame (x, y up from its foot, z its front), turned and set
  // down as the model is drawn, so a kart is stopped by what it sees.
  const models: BackRoadModel[] = [];
  /**
   * Stands `model` with its foot's middle at (s, t), `h` above the floor,
   * plumb, its front (+z) toward `front` (a direction in the road's s, t).
   */
  const placeModel = (model: CourseModel, group: BackRoadModel["group"], at: { s: number; t: number }, h: number, front: { s: number; t: number }) => {
    const e = 0.05;
    const y = upAt(at.s, at.t);
    const toward = sub(point(at.s + e * front.s, at.t + e * front.t), point(at.s - e * front.s, at.t - e * front.t));
    const z = unit(sub(toward, scaled(y, dot(toward, y))));
    const placed = { at: point(at.s, at.t, h), group, model, s: at.s, x: cross(y, z), y, z };
    models.push(placed);
    return placed;
  };
  /** A solid of a placed model, from `low` to `high` in its frame. */
  const modelSolid = (name: string, placed: BackRoadModel, low: [number, number, number], high: [number, number, number], kind: BackRoadBox["kind"] = "solid") => {
    const middle = [0, 1, 2].map((k) => (low[k]! + high[k]!) / 2) as [number, number, number];
    boxes.push({
      center: add(add(add(placed.at, placed.x, middle[0]), placed.y, middle[1]), placed.z, middle[2]),
      color: BACK_ROAD_COLORS.concrete,
      finish: "concrete",
      forward: placed.z,
      halfExtents: { x: (high[0] - low[0]) / 2, y: (high[1] - low[1]) / 2, z: (high[2] - low[2]) / 2 },
      hidden: true,
      kind,
      model: placed.model,
      name,
      right: placed.x,
      s: placed.s,
      surface: "concrete",
      up: placed.y,
    });
  };

  // Drain bars, scenery set flush into the tracks and the grass, with no
  // solid and no bump: even 2 cm proud and chamfered, a bar turned a kart
  // at speed off its line. Each a squared timber along the ground, skewed
  // so it falls to the drain, its ends cut along the lane: from just past
  // the right track to just short of the drain's near edge, so its end
  // stands clear of the drain's wall. Weathered oak as the fingerpost's,
  // its grain along it, paler where wheels cross the tracks; a dark steel
  // pin near each end, flush in its top. The ground under it is left out
  // (cutUnderBars), so its top, `proud` of the ground, lies over nothing
  // drawn; along its uphill face the ground itself is the wet gully that
  // feeds it; and a stone is set in the drain where the gully spills.
  {
    const B = F.bars;
    const OAK = linear("#bcb5a6");
    const CUT = linear("#deceb5");
    const STEEL = [0.025, 0.027, 0.03] as const;
    const barCode = BACK_ROAD_FINISH_CODES.timber + BACK_ROAD_FINISH_SEED;
    const concreteCode = BACK_ROAD_FINISH_CODES.concrete + BACK_ROAD_FINISH_SEED;
    const [tFrom, tTo] = [-(R.tracks[1] + B.overhang), F.drain.t[0]];
    const tEnd = tTo - B.short;
    // The runs it crosses: grass, a track, grass, a track, grass.
    const edges = [tFrom, -R.tracks[1], -R.tracks[0], R.tracks[0], R.tracks[1], tEnd];
    const runs = edges.slice(0, -1).map((from, k) => ({ from, to: edges[k + 1]! }));
    const stepsOf = (from: number, to: number, most: number) => {
      const n = Math.max(1, Math.ceil((to - from) / most));
      return Array.from({ length: n + 1 }, (_, k) => from + ((to - from) * k) / n);
    };
    type Corner = { code: number; color: readonly number[]; n: Vector3; p: Vector3; units: number; uv: readonly [number, number] };
    const quad = (into: BackRoadGeometry, corners: Corner[]) => {
      const first = into.positions.length / 3;
      for (const { code, color, n, p, units, uv } of corners) {
        into.positions.push(p.x, p.y, p.z);
        into.normals.push(n.x, n.y, n.z);
        into.colors.push(color[0]!, color[1]!, color[2]!, 1);
        into.uvs.push(uv[0], uv[1]);
        into.uvs1.push(code, units);
      }
      wind(into, first, corners[0]!.p, corners[1]!.p, corners[2]!.p, corners[0]!.n);
    };
    const hash = (x: number) => {
      const v = Math.sin(x * 127.1 + 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    const half = B.width / 2;
    const depth = 0.03;
    // A pin's head, `pin` either side of the bar's middle line and as far along it.
    const pin = 0.011;
    for (const [index, s0] of B.at.entries()) {
      yield;
      const geometry = emptyGeometry();
      // Its way across (`d`) falls toward the drain; `up` is square to it, up the lane.
      const downhill = Math.sign(height(s0 - 1, 0) - height(s0 + 1, 0)) || 1;
      const angle = (B.skew * Math.PI) / 180;
      const d = { s: downhill * Math.sin(angle), t: Math.cos(angle) };
      const up = { s: -downhill * Math.cos(angle), t: Math.sin(angle) };
      // The point `o` metres off its middle line toward `up` where it reaches `t` across the lane.
      const at = (t: number, o: number) => {
        const along = (t - o * up.t) / d.t;
        return { along, s: s0 + along * d.s + o * up.s, t };
      };
      const corner = (t: number, o: number, lift: number) => {
        const c = at(t, o);
        return { ...c, p: point(c.s, c.t, height(c.s, c.t) + lift) };
      };
      const reach = [tFrom, tTo].flatMap((t) => [-half, half + B.gully].map((o) => at(t, o).s));
      barCuts.push({ d, end: tEnd, from: tFrom, gully: B.gully, half, s0, sRange: [Math.min(...reach), Math.max(...reach)], to: tTo, up });
      const tone = 0.9 + 0.12 * hash(index + 1);
      const oak = (t: number) => {
        const side = Math.abs(t);
        const crossed = side > R.tracks[0] && side < R.tracks[1] ? Math.sin((Math.PI * (side - R.tracks[0])) / (R.tracks[1] - R.tracks[0])) : 0;
        const w = 0.6 * crossed;
        return OAK.map((c, k) => (c * 0.6 * (1 - w) + CUT[k]! * 0.78 * w) * tone);
      };
      const middle = at((tFrom + tEnd) / 2, 0);
      const across = unit(sub(point(middle.s + 0.05 * up.s, middle.t + 0.05 * up.t), point(middle.s - 0.05 * up.s, middle.t - 0.05 * up.t)));
      const lane = unit(sub(point(s0, 0.05), point(s0, -0.05)));
      // Its top, a pin's head flush in it near each end, and its two long
      // faces, down to `depth` under the ground.
      const pins = [tFrom + 0.14 * d.t, tEnd - 0.14 * d.t].map((t) => [t - pin * d.t, t + pin * d.t] as const);
      const ts = [...new Set([...runs.flatMap((run) => stepsOf(run.from, run.to, 0.2)), ...pins.flat()])].sort((x, y) => x - y);
      for (let k = 0; k < ts.length - 1; k++) {
        const [ta, tb] = [ts[k]!, ts[k + 1]!];
        const pinned = pins.some(([p0, p1]) => (ta + tb) / 2 > p0 && (ta + tb) / 2 < p1);
        const strips = pinned ? [-half, -pin, pin, half] : [-half, half];
        for (let j = 0; j < strips.length - 1; j++) {
          const [o0, o1] = [strips[j]!, strips[j + 1]!];
          const steel = pinned && j === 1;
          const top = [corner(ta, o0, B.proud), corner(tb, o0, B.proud), corner(tb, o1, B.proud), corner(ta, o1, B.proud)];
          quad(geometry, top.map((c, m) => ({ code: steel ? concreteCode : barCode, color: steel ? STEEL : oak(c.t), n: groundNormal(c.s, c.t), p: c.p, units: 0, uv: [c.along, m < 2 ? o0 : o1] as const })));
        }
        for (const side of [-1, 1]) {
          const face = [corner(ta, side * half, -depth), corner(tb, side * half, -depth), corner(tb, side * half, B.proud), corner(ta, side * half, B.proud)];
          const n = scaled(across, side);
          quad(geometry, face.map((c, j) => ({ code: barCode, color: oak(c.t).map((v) => v * 0.8), n, p: c.p, units: 0, uv: [c.along, j < 2 ? -depth : B.proud] as const })));
        }
      }
      // Its ends.
      for (const [t, side] of [[tFrom, -1], [tEnd, 1]] as const) {
        const face = [corner(t, -half, -depth), corner(t, half, -depth), corner(t, half, B.proud), corner(t, -half, B.proud)];
        const n = scaled(lane, side);
        quad(geometry, face.map((c, j) => ({ code: barCode, color: oak(t).map((v) => v * 0.8), n, p: c.p, units: 0, uv: [j === 0 || j === 3 ? -half : half, j < 2 ? -depth : B.proud] as const })));
      }
      dressings.push({ geometry, s: s0 });
      // The stone where the gully spills, set in the drain's edge.
      const spill = at(tTo, half + B.gully / 2);
      const stoneT = F.drain.t[0] + 0.065;
      box(`back-road-drain-stone-${index + 1}`, { s: spill.s, t: stoneT }, height(spill.s, stoneT), [0.16, 0.13, F.drain.depth + 0.006], [0.2, 0.19, 0.175], "drawn", {
        yaw: 8 + 30 * hash(index + 9),
      });
    }
  }

  // The bench's solids, as the village's (longeron-crossing-blockout.ts):
  // its seat, high enough to drive under, and its two legs. Its model
  // draws them.
  {
    const seatTop = 0.45;
    const seatUnder = 0.35;
    const base = height(F.bench.s, F.bench.t);
    box("back-road-bench-seat", { s: F.bench.s, t: F.bench.t }, base + seatUnder, [0.3, 1.8, seatTop - seatUnder], BACK_ROAD_COLORS.timber, "solid", { hidden: true });
    for (const side of [-1, 1]) {
      box(`back-road-bench-leg-${side > 0 ? 1 : 2}`, { s: F.bench.s, t: F.bench.t + side * 0.85 }, base, [0.3, 0.1, seatUnder], BACK_ROAD_COLORS.timber, "solid", { hidden: true });
    }
  }

  // The fingerpost: its lettered face (−x) toward the lane, its upper arm
  // (+z) pointing on along it, to the park. Its solid is its post.
  {
    const post = placeModel("fingerpost", "crest", { s: F.post.s, t: F.post.t }, height(F.post.s, F.post.t), { s: 1, t: 0 });
    const half = F.post.size / 2;
    modelSolid("back-road-fingerpost", post, [-half, -0.1, -half], [half, F.post.height, half]);
  }

  // The distant view's trees that stand on the road's ground (its band, as
  // `drawnHeight` draws it), found by the view's own planting rules over
  // the band's reach alone: each stood on that ground (its foot's `rise`
  // above the hills, which the view takes) and drawn, once the road
  // stands, as the course's beech (BACK_ROAD_BEECH, among `beeches`),
  // upright, its solid the course beech's about its trunk, scaled with it.
  // Those the road adds along it (plantCourseTrees with its `run`) stand
  // so too, appended to the view's trees (`addedTrees`, each one's rise in
  // place); except where the road leaves no room for one: on the halt's
  // ground, on ground it built or reshaped, or within 3 m of its solids.
  // A single tree's cell there is `shadeless`: the land paints no shade.
  const trees: Array<{ at: [number, number]; rise: number; s: number; t: number }> = [];
  const beeches: BackRoadBeech[] = [];
  const run: RoadTreePlanting = { added: true, from: lane.toFence, to: lane.toFence + footR };
  const addedTrees: number[] = [];
  const shadeless: Array<[number, number]> = [];
  yield;
  {
    const gate0 = clearingAt(0, 0);
    const toRoadPlan = (qx: number, qy: number) => {
      const a = qx - land.place.axial - gate0.a;
      const b = qy - land.place.across - gate0.s;
      return { s: a * lane.direction.a + b * lane.direction.s, t: a * across.a + b * across.s };
    };
    const corners = [firstRow, riverFootR].flatMap((s) => [H.bankT[0], H.bankT[1]].map((t) => land.at(clearingAt(s, t).a, clearingAt(s, t).s)));
    const region = {
      across: [Math.min(...corners.map((q) => q[1])), Math.max(...corners.map((q) => q[1]))] as const,
      axial: [Math.min(...corners.map((q) => q[0])), Math.max(...corners.map((q) => q[0]))] as const,
    };
    const site = { courseId: course.courseId, enclosure };
    const { seed } = getRoadTreeStrips(site, run, 1);
    const solids = boxes.slice();
    const reshaped = (s: number, t: number) =>
      [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([ds, dt]) => Math.abs(height(s + ds!, t + dt!) - natural(s + ds!, t + dt!)) > 0.05);
    const nearSolid = (s: number, t: number) => {
      const p = point(s, t);
      return solids.some((solid) => {
        const d = sub(p, solid.center);
        return Math.max(Math.abs(dot(d, solid.right)) - solid.halfExtents.x, Math.abs(dot(d, solid.forward)) - solid.halfExtents.z) < 3;
      });
    };
    const stand = (planted: Float32Array, added: boolean) => {
      for (let i = 0; i < planted.length; i += 8) {
        const [qx, qy] = [planted[i]!, planted[i + 1]!];
        const { s, t } = toRoadPlan(qx, qy);
        if (!onRoadGround(s, t)) continue;
        if (added && (s >= R.levelAt - R.blend || reshaped(s, t) || nearSolid(s, t))) {
          const cell: [number, number] = [Math.floor(qx / 30), Math.floor(qy / 30)];
          const single = parkTree(cell[0], cell[1], seed);
          if (single && Math.abs(single.at[0] - qx) < 1e-3 && Math.abs(single.at[1] - qy) < 1e-3) shadeless.push(cell);
          continue;
        }
        const ground = height(s, t);
        const rise = ground - natural(s, t);
        trees.push({ at: [qx, qy], rise, s, t });
        if (added) addedTrees.push(...planted.subarray(i, i + 6), rise, planted[i + 7]!);
        const { scale, seed: grown, sink, yaw } = BACK_ROAD_BEECH;
        const angle = (yaw * Math.PI) / 180;
        const y = upAt(s, t);
        const e = 0.05;
        const front = { s: Math.cos(angle), t: Math.sin(angle) };
        const toward = sub(point(s + e * front.s, t + e * front.t), point(s - e * front.s, t - e * front.t));
        const z = unit(sub(toward, scaled(y, dot(toward, y))));
        const beech = { at: point(s, t, ground - sink), s, scale, seed: grown, t, tree: [qx, qy] as [number, number], x: cross(y, z), y, z };
        beeches.push(beech);
        const trunk = getParkShadeTreeTrunk(grown);
        boxes.push({
          center: add(beech.at, y, trunk.center[1] * scale),
          color: BACK_ROAD_COLORS.timber,
          finish: "timber",
          forward: z,
          halfExtents: { x: trunk.halfExtents[0] * scale, y: trunk.halfExtents[1] * scale, z: trunk.halfExtents[2] * scale },
          hidden: true,
          kind: "solid",
          name: `back-road-tree-trunk-${trees.length}`,
          right: beech.x,
          s,
          surface: "concrete",
          tree: true,
          up: y,
        });
      }
    };
    stand(plantCourseTrees(site, region), false);
    stand(plantCourseTrees(site, region, run), true);
  }

  // The halt. The apron is ground; the rest stands on it or on the bank.
  const along = (s: number, t: number) => ({ s, t });
  const wallRun = { s: waySlope / stretch, t: 1 / stretch };
  const wallYaw = (Math.atan2(wallRun.t, wallRun.s) * 180) / Math.PI;
  // The wall in short lengths, each up to the way's level behind it, as
  // the bank's top follows the way: stucco over block, its foot set below
  // the apron (so the wash's painted tar band, KIT_TAR_BAND up from u's
  // foot, stays buried), under a precast concrete cap a little proud of
  // both faces. UVs run on along the wall from end to end.
  const wallPart = (name: string, from: number, to: number) => {
    const count = Math.ceil((to - from) / 1.5);
    for (let k = 0; k < count; k++) {
      const middle = from + ((to - from) * (k + 0.5)) / count;
      const s = footR + waySlope * middle + (H.wall / 2) * (1 / stretch);
      const t = middle - (H.wall / 2) * (waySlope / stretch);
      const base = haltLevel - 0.3;
      const level = wayLevel(middle);
      const run = ((to - from) / count) * stretch;
      const u0 = (middle - H.wallT[0]) * stretch - run / 2 + 0.3;
      box(`${name}-${k + 1}`, along(s, t), base, [run, H.wall, level - base], BACK_ROAD_COLORS.stucco, "solid", { finish: "stucco", u0, yaw: wallYaw });
      box(`${name}-${k + 1}-cap`, along(s, t), level, [run, H.wall + 0.06, 0.06], BACK_ROAD_COLORS.cap, "drawn", { u0, units: 1, yaw: wallYaw });
    }
  };
  const headHalf = H.headwall.width / 2;
  wallPart("back-road-dock-wall-1", H.wallT[0], forebayT - headHalf * stretch);
  wallPart("back-road-dock-wall-2", forebayT + headHalf * stretch, H.wallT[1]);
  // Walkers' steps, up the wall's face from the apron: cast concrete.
  {
    const rise = wayLevel(H.steps.t) - haltLevel;
    const count = Math.max(1, Math.round(rise / H.steps.riser));
    for (let k = 1; k <= count; k++) {
      const depth = (count - k + 1) * H.steps.tread;
      const s = footR + waySlope * H.steps.t - (depth / 2) / stretch;
      const t = H.steps.t + (depth / 2) * (waySlope / stretch);
      box(`back-road-steps-${k}`, along(s, t), haltLevel - 0.1, [depth, H.steps.width, 0.1 + (rise * k) / count], BACK_ROAD_COLORS.apron, "solid", {
        yaw: wallYaw - 90,
      });
    }
  }
  // The shelter, its open front (+z) toward the lane, its long side along
  // it: its six posts, its boarded back, its broom, and its crates are solids.
  {
    const shelter = placeModel("halt-shelter", "halt", { s: 759.5, t: -5.85 }, haltLevel, { s: 0, t: 1 });
    for (const x of [-3.3, 0, 3.3]) {
      for (const z of [-1.45, 1.45]) {
        modelSolid(`back-road-shelter-post-${x}-${z}`, shelter, [x - 0.07, -0.05, z - 0.07], [x + 0.07, 2, z + 0.07]);
        // Its stone plinth, a little wider than the post, a hand high.
        modelSolid(`back-road-shelter-plinth-${x}-${z}`, shelter, [x - 0.085, -0.05, z - 0.105], [x + 0.085, 0.12, z + 0.095]);
      }
    }
    modelSolid("back-road-shelter-back", shelter, [-3.37, -0.05, -1.52], [3.37, 2, -1.36]);
    // The broom against the back's west end: its head on the apron, and
    // the foot of its handle, as high as a kart reaches.
    modelSolid("back-road-shelter-broom-head", shelter, [-3.075, -0.02, -1.302], [-2.745, 0.205, -1.234]);
    modelSolid("back-road-shelter-broom-handle", shelter, [-2.945, 0.2, -1.293], [-2.897, 0.4, -1.257]);
    const crates: Array<[[number, number], [number, number], [number, number]]> = [
      [[0.6, 3], [0, 0.9], [-1.38, -0.48]],
      [[-0.7, 0.5], [0, 0.45], [-1.38, -0.78]],
      [[-3, -1.8], [0, 0.45], [0.5, 1.4]],
      [[-2.7, -2.1], [0.45, 0.9], [0.6, 1.2]],
    ];
    crates.forEach(([x, y, z], index) =>
      modelSolid(`back-road-crates-${index + 1}`, shelter, [x[0], y[0] === 0 ? -0.02 : y[0], z[0]], [x[1], y[1], z[1]]),
    );
  }
  // The fruit carrier, parked on the apron beside the shelter, clear of
  // the tracks' lines, facing home (its front, +z, toward −s). Its four
  // wheels, its deck, and its load are solids, leaving the way under its
  // deck between its wheels that a kart drives through.
  {
    const carrier = placeModel("fruit-carrier", "halt", { s: 760, t: -2.6 }, haltLevel, { s: -1, t: 0 });
    for (const x of [-0.8, 0.8]) {
      for (const z of [-0.8, 0.8]) {
        modelSolid(`back-road-carrier-wheel-${x}-${z}`, carrier, [x - 0.08, -0.02, z - 0.18], [x + 0.08, 0.36, z + 0.18]);
      }
    }
    modelSolid("back-road-carrier-deck", carrier, [-0.95, 0.3, -1.2], [0.95, 0.5, 1.2]);
    modelSolid("back-road-carrier-load", carrier, [-0.85, 0.5, -1.05], [0.85, 1.05, 1.05]);
  }
  // The pipe: a tube of `sides` planks, dark inside, its floor flat. Its
  // planks are drawn from mouth to mouth and drive on through each
  // headwall's ring (its model draws the bore there); each headwall is
  // solid about the tube; the screen's bars are shut across the halt's.
  const pipeFrame = (alongPipe: number, across: number, rise: number) => {
    const { s, t } = pipeAt(alongPipe);
    const sideways = { s: -pipeAlong.t, t: pipeAlong.s };
    return { s: s + sideways.s * across, t: t + sideways.t * across, h: pipeFloor + rise };
  };
  /** The frame its longer inside is laid in, from the halt's mouth (course-pipe.ts). */
  let pipeInside: PipeFrame;
  {
    const sides = H.pipe.sides;
    const plank = 2 * apothem * Math.tan(Math.PI / sides);
    const reach = H.headwall.thickness + H.headwall.ring;
    for (let k = 0; k < sides; k++) {
      const angle = -Math.PI / 2 + (2 * Math.PI * k) / sides;
      const radius = apothem + H.pipe.wall / 2;
      const across = Math.cos(angle) * radius;
      const rise = apothem + Math.sin(angle) * radius;
      // A plank turned about the pipe's axis: drawn as a box whose up is
      // the plank's inward normal, tilted by its angle.
      const drawn = pipeFrame(H.pipe.length / 2, across, rise);
      boxes.push({ ...tubePlank(drawn, angle, H.pipe.length), color: BACK_ROAD_COLORS.pipe, finish: "concrete", kind: "drawn", name: `back-road-pipe-drawn-${k + 1}`, s: drawn.s, surface: "concrete" });
      // Its solid runs on through both headwalls, and at the halt's end on
      // round the screen's frame too.
      const screenReach = H.pipe.screen + H.pipe.screenDepth;
      const solid = pipeFrame(H.pipe.length / 2 - screenReach / 2, across, rise);
      boxes.push({ ...tubePlank(solid, angle, H.pipe.length + 2 * reach + screenReach), color: BACK_ROAD_COLORS.pipe, finish: "concrete", hidden: true, kind: "drivable", name: `back-road-pipe-${k + 1}`, s: solid.s, surface: "concrete" });
    }
    function tubePlank(at: { s: number; t: number; h: number }, angle: number, long: number) {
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
        halfExtents: { x: plank / 2 + 0.01, y: H.pipe.wall / 2, z: long / 2 },
        right,
        up: inward,
      };
    }
    // The headwalls, their open face (+z) away from the bank: solid either
    // side of the tube and over it, from below the ground to the top.
    const T = H.headwall.thickness;
    for (const [end, alongPipe, front] of [["halt", -T / 2, -1], ["river", H.pipe.length + T / 2, 1]] as const) {
      const at = pipeFrame(alongPipe, 0, 0);
      const wall = placeModel("pipe-headwall", "halt", at, at.h, { s: front * pipeAlong.s, t: front * pipeAlong.t });
      if (end === "halt") {
        // Behind this headwall, along the line of the planks: the floor's plank faces up.
        const { forward, up } = boxes.find(({ name }) => name === "back-road-pipe-drawn-1")!;
        pipeInside = layPipe({ foot: wall.at, forward, thickness: T, up, wallUp: wall.y });
      }
      for (const side of [-1, 1]) {
        const x: [number, number] = side < 0 ? [-headHalf, -apothem] : [apothem, headHalf];
        modelSolid(`back-road-headwall-${end}-${side > 0 ? "left" : "right"}`, wall, [x[0], -0.3, -T / 2], [x[1], H.headwall.height, T / 2]);
      }
      modelSolid(`back-road-headwall-${end}-over`, wall, [-apothem, H.pipe.bore, -T / 2], [apothem, H.headwall.height, T / 2]);
      // Its face's feet below the tube's sides, under the bore's curve.
      const footX = 0.7 * apothem;
      for (const side of [-1, 1]) {
        const x: [number, number] = side < 0 ? [-apothem, -footX] : [footX, apothem];
        modelSolid(`back-road-headwall-${end}-${side > 0 ? "left" : "right"}-foot`, wall, [x[0], -0.3, -T / 2], [x[1], apothem - Math.sqrt(apothem * apothem - footX * footX), T / 2]);
      }
    }
    // The screen, shut across the halt's mouth, in front of the ring: its
    // model's box centred on the bore; each bar's solid as long as the
    // bore allows at its place, as deep as the screen.
    const screenAt = pipeFrame(-(T + H.headwall.ring + H.pipe.screen + H.pipe.screenDepth / 2), 0, 0);
    const size = COURSE_MODELS["pipe-screen"].size;
    const screen = placeModel("pipe-screen", "halt", screenAt, screenAt.h + apothem - size.y / 2, { s: -pipeAlong.s, t: -pipeAlong.t });
    H.pipe.bars.forEach((x, index) => {
      const half = Math.sqrt(apothem * apothem - x * x);
      const middle = size.y / 2;
      modelSolid(`back-road-pipe-bar-${index + 1}`, screen, [x - H.pipe.bar / 2, middle - half, -H.pipe.screenDepth / 2], [x + H.pipe.bar / 2, middle + half, H.pipe.screenDepth / 2]);
    });
  }

  yield;
  // The way's fence, either side of the dock wall, in the bank's own plan:
  // across the road, and square out from the bank's foot.
  const wayFence = (() => {
    const { bays, before, clear } = H.fence;
    const out = clear / Math.cos(Math.PI / bays / 2);
    const lines = [0, 1].map((end) => {
      const side = end === 0 ? -1 : 1;
      const round = Array.from({ length: bays + 1 }, (_, k): [number, number] => {
        const turn = (Math.PI * k) / bays;
        return [H.wallT[end]! - side * out * Math.cos(turn), -before - out * Math.sin(turn)];
      });
      return [...round, [H.bankT[end]!, -before] as [number, number]];
    });
    return layWayFence("back-road-way-fence", footR - 1, lines, ([t, d]) => {
      const s = footR + waySlope * t + d * stretch;
      return { base: point(s, t, height(s, t)), up: upAt(s, t) };
    });
  })();
  boxes.push(...wayFence.boxes);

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
   * grass is, for the orchard's grass to draw it); and the land's paint
   * again just over all that lawn (`gives`), for its crowns' shade and
   * where it gives way.
   */
  /**
   * A track's piece in its bays: cut across at every `bay` metres along the
   * lane, each bay its own vertices and tone, and along `edge` in from
   * each side, where it is shaded softly under the grass's fringe. Its
   * places and normals are the piece's corners' (`c` and `v`: 00, 10, 01,
   * 11), interpolated, so it lies exactly where the piece's own top would.
   */
  const layBays = (
    into: BackRoadGeometry,
    c: ReadonlyArray<{ s: number; t: number }>,
    v: ReadonlyArray<{ n: Vector3; p: Vector3 }>,
    facing: Vector3,
  ) => {
    const [s0, s1, t0, t1] = [c[0]!.s, c[2]!.s, c[0]!.t, c[1]!.t];
    const { bay, edge } = BACK_ROAD_TRACKS;
    const cuts = [s0];
    for (let k = Math.floor(s0 / bay) + 1; k * bay < s1 - 1e-6; k++) cuts.push(k * bay);
    cuts.push(s1);
    const across = [t0, t0 + Math.sign(t1 - t0) * edge, t1 - Math.sign(t1 - t0) * edge, t1];
    const side = Math.sign(t0 + t1);
    const at = (s: number, t: number) => {
      const u = (s - s0) / (s1 - s0);
      const w = (t - t0) / (t1 - t0);
      const blend = (a: Vector3, b: Vector3, c2: Vector3, d: Vector3) =>
        add(scaled(add(scaled(a, 1 - w), b, w), 1 - u), add(scaled(c2, 1 - w), d, w), u);
      return { n: unit(blend(v[0]!.n, v[1]!.n, v[2]!.n, v[3]!.n)), p: blend(v[0]!.p, v[1]!.p, v[2]!.p, v[3]!.p) };
    };
    for (let k = 0; k < cuts.length - 1; k++) {
      const [sa, sb] = [cuts[k]!, cuts[k + 1]!];
      const tint = bayTint(Math.floor((sa + sb) / 2 / bay), side);
      const first = into.positions.length / 3;
      for (const s of [sa, sb]) {
        across.forEach((t, j) => {
          const { n, p } = at(s, t);
          into.positions.push(p.x, p.y, p.z);
          into.normals.push(n.x, n.y, n.z);
          into.colors.push(...tint, j === 0 || j === 3 ? 0.8 : 1);
          into.uvs.push(s, t);
          into.uvs1.push(BACK_ROAD_FINISH_CODES.concrete + BACK_ROAD_FINISH_SEED, bay * 100);
        });
      }
      for (let j = 0; j < 3; j++) {
        const quad = [first + j, first + 4 + j, first + 5 + j, first + 1 + j];
        const corner = (i: number) => ({ x: into.positions[3 * i]!, y: into.positions[3 * i + 1]!, z: into.positions[3 * i + 2]! });
        const up = dot(cross(sub(corner(quad[1]!), corner(quad[0]!)), sub(corner(quad[2]!), corner(quad[0]!))), facing) >= 0;
        into.indices.push(...(up ? [quad[0]!, quad[1]!, quad[2]!, quad[0]!, quad[2]!, quad[3]!] : [quad[0]!, quad[2]!, quad[1]!, quad[0]!, quad[3]!, quad[2]!]));
      }
    }
  };
  /**
   * Short grass's fringe over a track's edge, from `a` to `b` along it,
   * reaching `fringe` metres across the track (`into`: −1 toward −t),
   * lifted just over it; its grass's material ragged it
   * (course-back-road-scene.ts). Lit with the grass's own edge normals.
   */
  const fringe = (into: BackRoadGeometry, a: { s: number; t: number; h: number }, b: { s: number; t: number; h: number }, toward: number, na: Vector3, nb: Vector3, facing: Vector3) => {
    const lift = 0.005;
    const reach = toward * BACK_ROAD_TRACKS.fringe;
    // It starts a little back over its grass, so no sliver of the track
    // shows under its lifted edge from low down.
    const back = -toward * 0.03;
    const corners = [
      [a.s, a.t + back, heightAt(a.s, a.t + back), na], [b.s, b.t + back, heightAt(b.s, b.t + back), nb],
      [b.s, b.t + reach, heightAt(b.s, b.t + reach), nb], [a.s, a.t + reach, heightAt(a.s, a.t + reach), na],
    ] as const;
    const first = into.positions.length / 3;
    const placed = corners.map(([s, t, h, n], k) => {
      const q = add(point(s, t, h), n, lift);
      into.positions.push(q.x, q.y, q.z);
      into.normals.push(n.x, n.y, n.z);
      // Its alpha 1 plus how far over the track it reaches there (behind
      // its edge, negative), for its material to fray it by.
      into.colors.push(1, 1, 1, 1 + (k < 2 ? -0.03 : BACK_ROAD_TRACKS.fringe));
      into.uvs.push(0, 0);
      return q;
    });
    wind(into, first, placed[0]!, placed[1]!, placed[2]!, facing);
  };

  /**
   * Cuts a slice's ground (`built`, its tracks; `grass`) about the drain
   * bars standing over it (`from` to `to` along the lane): what lies under
   * a bar's top is left out, and what lies under its gully becomes the
   * gully, the track's own concrete damp and darker, the grass bare earth,
   * wet at the bar and drier uphill. So nothing drawn lies a hair under a
   * bar or its gully, where the two flickered through each other. Faces are
   * clipped in the road's frame, each new corner on its face's own edge,
   * so the ground keeps its shape and no seam opens.
   */
  const cutUnderBars = (built: BackRoadGeometry, grass: BackRoadGeometry, from: number, to: number) => {
    const cuts = barCuts.filter((cut) => cut.sRange[1] > from - 1 && cut.sRange[0] < to + 1);
    if (cuts.length === 0) return;
    const EARTH = { dry: [0.085, 0.07, 0.048], wet: [0.04, 0.032, 0.024] } as const;
    const concreteCode = BACK_ROAD_FINISH_CODES.concrete + BACK_ROAD_FINISH_SEED;
    // A corner: its weights on its face's three corners, and its road point.
    type Corner = { s: number; t: number; w: [number, number, number] };
    type Cut = (typeof cuts)[number];
    // Its offset up the lane from a bar's middle line.
    const offset = (cut: Cut, c: { s: number; t: number }) =>
      (cut.d.s * c.t - cut.d.t * (c.s - cut.s0)) / (cut.d.s * cut.up.t - cut.up.s * cut.d.t);
    // Splits a convex polygon where `f` changes sign: [f <= 0, f > 0].
    const split = (polygon: Corner[], f: (c: Corner) => number): [Corner[], Corner[]] => {
      const inside: Corner[] = [];
      const outside: Corner[] = [];
      polygon.forEach((a, k) => {
        const b = polygon[(k + 1) % polygon.length]!;
        const [fa, fb] = [f(a), f(b)];
        (fa <= 0 ? inside : outside).push(a);
        if ((fa <= 0) !== (fb <= 0)) {
          const u = fa / (fa - fb);
          const c: Corner = {
            s: lerp(a.s, b.s, u),
            t: lerp(a.t, b.t, u),
            w: [lerp(a.w[0], b.w[0], u), lerp(a.w[1], b.w[1], u), lerp(a.w[2], b.w[2], u)],
          };
          inside.push(c);
          outside.push(c);
        }
      });
      return [inside.length >= 3 ? inside : [], outside.length >= 3 ? outside : []];
    };
    // A polygon's part inside every one of `bounds` (each inside where <= 0), and its parts outside.
    const within = (polygon: Corner[], bounds: Array<(c: Corner) => number>) => {
      const outside: Corner[][] = [];
      let rest = polygon;
      for (const bound of bounds) {
        const [inside, out] = split(rest, bound);
        if (out.length > 0) outside.push(out);
        rest = inside;
        if (rest.length === 0) break;
      }
      return { inside: rest, outside };
    };
    const area = (polygon: Corner[]) =>
      Math.abs(polygon.reduce((sum, a, k) => {
        const b = polygon[(k + 1) % polygon.length]!;
        return sum + a.s * b.t - b.s * a.t;
      }, 0)) / 2;
    for (const g of [built, grass]) {
      const ofGrass = g === grass;
      const road: Array<{ s: number; t: number }> = [];
      const roadOf = (i: number) => (road[i] ??= toRoad({ x: g.positions[3 * i]!, y: g.positions[3 * i + 1]!, z: g.positions[3 * i + 2]! }));
      const stream = (values: number[], size: number, at: [number, number, number], w: [number, number, number]) =>
        Array.from({ length: size }, (_, k) => values[at[0] * size + k]! * w[0] + values[at[1] * size + k]! * w[1] + values[at[2] * size + k]! * w[2]);
      // A corner of face `at`, as `g`'s own (or, for grass turned gully, the tracks') vertex.
      const emit = (into: BackRoadGeometry, at: [number, number, number], c: Corner, gully: number | null) => {
        const p = stream(g.positions, 3, at, c.w);
        const n = unit(((v) => ({ x: v[0]!, y: v[1]!, z: v[2]! }))(stream(g.normals, 3, at, c.w)));
        into.positions.push(p[0]!, p[1]!, p[2]!);
        into.normals.push(n.x, n.y, n.z);
        const color = stream(g.colors, 4, at, c.w);
        if (gully === null) {
          into.colors.push(...color);
          into.uvs.push(...stream(g.uvs, 2, at, c.w));
          if (g.uvs1.length > 0) into.uvs1.push(...stream(g.uvs1, 2, at, c.w));
        } else if (!ofGrass) {
          const damp = 0.4 + 0.6 * gully ** 1.5;
          into.colors.push(color[0]! * damp, color[1]! * damp, color[2]! * damp, color[3]!);
          into.uvs.push(...stream(g.uvs, 2, at, c.w));
          into.uvs1.push(...stream(g.uvs1, 2, at, c.w));
        } else {
          const w = gully ** 0.8;
          into.colors.push(...EARTH.wet.map((v, j) => v * (1 - w) + EARTH.dry[j]! * w), 1);
          into.uvs.push(c.s, c.t);
          into.uvs1.push(concreteCode, 0);
        }
        return into.positions.length / 3 - 1;
      };
      const indices = g.indices.splice(0, g.indices.length);
      for (let i = 0; i < indices.length; i += 3) {
        const at = [indices[i]!, indices[i + 1]!, indices[i + 2]!] as [number, number, number];
        const keep = () => g.indices.push(...at);
        const corners = at.map(roadOf);
        const sMin = Math.min(...corners.map((c) => c.s));
        const sMax = Math.max(...corners.map((c) => c.s));
        const near = cuts.filter((cut) => sMax > cut.sRange[0] && sMin < cut.sRange[1]);
        if (near.length === 0) {
          keep();
          continue;
        }
        // Only faces lying along the ground: a step's side stands across it.
        const p = at.map((k) => ({ x: g.positions[3 * k]!, y: g.positions[3 * k + 1]!, z: g.positions[3 * k + 2]! }));
        const facing = cross(sub(p[1]!, p[0]!), sub(p[2]!, p[0]!));
        if (Math.abs(dot(unit(facing), upAt(corners[0]!.s, corners[0]!.t))) < 0.7) {
          keep();
          continue;
        }
        // Short grass's fringe, lifted over a track's edge, is left out of a gully too.
        const fringe = ofGrass && at.some((k) => g.colors[4 * k + 3]! > 0.5);
        let kept: Corner[][] = [corners.map((c, k) => ({ s: c.s, t: c.t, w: [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0] }))];
        const gullies: Array<{ cut: Cut; polygon: Corner[] }> = [];
        let touched = false;
        for (const cut of near) {
          const o = (c: Corner) => offset(cut, c);
          const next: Corner[][] = [];
          for (const polygon of kept) {
            const bar = within(polygon, [(c) => cut.from - c.t, (c) => c.t - cut.end, (c) => -cut.half - o(c), (c) => o(c) - cut.half]);
            if (bar.inside.length > 0) touched = true;
            for (const rest of bar.outside) {
              const gully = within(rest, [(c) => cut.from - c.t, (c) => c.t - cut.to, (c) => cut.half - o(c), (c) => o(c) - cut.half - cut.gully]);
              if (gully.inside.length > 0) {
                touched = true;
                gullies.push({ cut, polygon: gully.inside });
              }
              next.push(...gully.outside);
            }
          }
          kept = next;
        }
        if (!touched) {
          keep();
          continue;
        }
        const lay = (into: BackRoadGeometry, polygon: Corner[], gully: (c: Corner) => number | null) => {
          if (area(polygon) < 1e-8) return;
          const placed = polygon.map((c) => emit(into, at, c, gully(c)));
          for (let k = 1; k + 1 < placed.length; k++) into.indices.push(placed[0]!, placed[k]!, placed[k + 1]!);
        };
        kept.forEach((polygon) => lay(g, polygon, () => null));
        if (fringe) continue;
        for (const { cut, polygon } of gullies) {
          // In strips across it, so its damp fades as it should between them.
          const toQ = (c: Corner) => Math.min(1, Math.max(0, (offset(cut, c) - cut.half) / cut.gully));
          let rest = polygon;
          for (const q of [0.25, 0.5, 0.75]) {
            const [inside, outside] = split(rest, (c) => toQ(c) - q);
            if (inside.length > 0) lay(built, inside, toQ);
            rest = outside;
            if (rest.length === 0) break;
          }
          if (rest.length > 0) lay(built, rest, toQ);
        }
      }
    }
  };

  const slice = (index: number) => {
    const { columns: columnRange, rows: rowIndices } = slices[index]!;
    const slabs: BackRoadSlab[] = [];
    const drawn = { built: emptyGeometry(), gives: emptyGeometry(), grass: emptyGeometry(), orchard: emptyGeometry() };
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
        // A piece reaching out in front of the halt's headwall is the
        // forebay's own floor, laid in full: its back lies under the
        // headwall, so no gap opens at the headwall's foot.
        const beforeHeadwall = inPipe(sMid, tMid).along - Math.hypot(halfS, halfT) < -H.headwall.thickness;
        if (overPipe(sMid, tMid, halfS, halfT) && !beforeHeadwall) {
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
        // land's paint lies just over it in growing patches (`gives`); short
        // of there, the same lies over it for the orchard's crowns' shade.
        const grassy = surface === "short-grass" || surface === "meadow" || surface === "lawn";
        const lawn = grassy && surface !== "meadow" && sMid < R.lawnGives[1];
        const target = !grassy ? drawn.built : lawn ? drawn.orchard : drawn.grass;
        const lay = (into: BackRoadGeometry, lift: number) => {
          const first = into.positions.length / 3;
          ([[c00, v[0]!], [c01, v[2]!], [c11, v[3]!], [c10, v[1]!]] as const).forEach(([c, vertex]) => {
            into.positions.push(vertex.p.x + vertex.n.x * lift, vertex.p.y + vertex.n.y * lift, vertex.p.z + vertex.n.z * lift);
            into.normals.push(vertex.n.x, vertex.n.y, vertex.n.z);
            if (into === drawn.built) {
              const built = builtOf(surface, c.s, c.t, sMid, tMid);
              into.colors.push(built.color[0]!, built.color[1]!, built.color[2]!, 1);
              into.uvs.push(built.u, built.v);
              into.uvs1.push(BACK_ROAD_FINISH_CODES.concrete + BACK_ROAD_FINISH_SEED, built.units * 100);
            } else {
              into.colors.push(1, 1, 1, 0.05);
              into.uvs.push(...vertex.uv);
            }
          });
          wind(into, first, p[0], p[2], p[3], upAt(sMid, tMid));
        };
        if (isTrack(surface, sMid, tMid)) layBays(drawn.built, [c00, c10, c01, c11], v, upAt(sMid, tMid));
        else lay(target, 0);
        if (lawn) lay(drawn.gives, 0.003);
        // Where short grass meets a track, its fringe over the track's edge.
        if (surface === "short-grass" && !lawn && sMid >= R.asphaltTo && sMid < R.levelAt) {
          for (const [edge, into] of [[0, -1], [1, 1]] as const) {
            const te = edge ? c10.t : c00.t;
            if (!R.tracks.some((track) => Math.abs(Math.abs(te) - track) < 1e-6)) continue;
            const ends = edge ? [c10, c11] : [c00, c01];
            const normals = edge ? [v[1]!.n, v[3]!.n] : [v[0]!.n, v[2]!.n];
            fringe(drawn.grass, ends[0]!, ends[1]!, into, normals[0]!, normals[1]!, upAt(sMid, tMid));
          }
        }
        // Sides where this piece steps from the one before it in its row,
        // or the row before it (in this slice or the last).
        const sideTo = (other: { h: [number, number, number, number] } | undefined, a: [typeof c00, typeof c00], mine: [number, number], theirs: [number, number], asGround = false) => {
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
          // Lit as the ground it closes a crack in, or as the step it is.
          const facing = asGround ? upAt(a[0].s, a[0].t) : unit(cross(sub(quad[1], quad[0]), upAt(a[0].s, a[0].t)));
          const run = Math.hypot(a[1].s - a[0].s, a[1].t - a[0].t);
          quad.forEach((q, k) => {
            target.positions.push(q.x, q.y, q.z);
            target.normals.push(facing.x, facing.y, facing.z);
            if (target === drawn.built) {
              target.colors.push(...BACK_ROAD_COLORS.channel, 0.85);
              target.uvs.push(a[0].s + a[0].t + (k === 1 || k === 2 ? run : 0), k < 2 ? 0 : 0.1);
              target.uvs1.push(BACK_ROAD_FINISH_CODES.concrete + BACK_ROAD_FINISH_SEED, 0);
            } else {
              target.colors.push(1, 1, 1, 0.05);
              target.uvs.push(0, 0);
            }
          });
          target.indices.push(firstSide, firstSide + 1, firstSide + 2, firstSide, firstSide + 2, firstSide + 3);
          target.indices.push(firstSide, firstSide + 2, firstSide + 1, firstSide, firstSide + 3, firstSide + 2);
        };
        const known = (key: string) => tops.get(key) ?? previousTops.get(key);
        if (column > 0) sideTo(known(`${rowIndex}:${column - 1}`), [c00, c01], [0, 2], [1, 3]);
        const before = rows[rowIndex - 1];
        if (before && before.columns === row.columns) sideTo(known(`${rowIndex - 1}:${column}`), [c00, c10], [0, 1], [2, 3]);
        // Where the band widens, its finer columns follow the ground's curve
        // across an edge the row before lays straight between its own: the
        // side between them closes the sliver.
        if (before && before.columns !== row.columns && c00.t >= before.columns[0]! - 1e-6 && c10.t <= before.columns[before.columns.length - 1]! + 1e-6) {
          const chordAt = (t: number) => {
            const k = Math.min(Math.max(before.columns.findIndex((edge) => edge > t + 1e-6) - 1, 0), before.columns.length - 2);
            const piece = known(`${rowIndex - 1}:${k}`);
            if (!piece) return null;
            const [t0, t1] = [before.columns[k]!, before.columns[k + 1]!];
            return piece.h[2] + ((piece.h[3] - piece.h[2]) * (t - t0)) / (t1 - t0);
          };
          const [ha, hb] = [chordAt(c00.t), chordAt(c10.t)];
          if (ha !== null && hb !== null) sideTo({ h: [0, 0, ha, hb] }, [c00, c10], [0, 1], [2, 3], true);
        }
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
    cutUnderBars(drawn.built, drawn.grass, slices[index]!.s[0], slices[index]!.s[1]);
    if (!slices[index]!.boxes) return { boxes: [], drawn, slabs };
    const ours = (item: { s: number }) => sliceOfBox(item.s) === index;
    const sliceBoxes = boxes.filter(ours);
    for (const { geometry } of dressings.filter(ours)) appendGeometry(drawn.built, geometry);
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

  /**
   * As `toRoad`, written into `out` (s, t, and height above the floor),
   * making nothing: for what moves with the kart every frame.
   */
  const toRoadInto = (x: number, y: number, z: number, out: { above: number; s: number; t: number }) => {
    const vx = x - axisPoint.x;
    const vy = y - axisPoint.y;
    const vz = z - axisPoint.z;
    const { spinward, sunward } = frame;
    const a = vx * sunward.x + vy * sunward.y + vz * sunward.z;
    const wx = vx - sunward.x * a;
    const wy = vy - sunward.y * a;
    const wz = vz - sunward.z * a;
    const around = Math.atan2(wx * spinward.x + wy * spinward.y + wz * spinward.z, -wy);
    const ra = a - gate.a;
    const rs = radius * around - gate.s;
    out.above = radius - Math.hypot(wx, wy, wz);
    out.s = ra * lane.direction.a + rs * lane.direction.s;
    out.t = ra * across.a + rs * across.s;
    return out;
  };

  yield;
  // The ring of the clearing's ground outside its fence, out to the
  // clearing's edge: tall meadow grass all round, but where the lane and
  // its verges cross it. Laid as thin slabs just over the clearing's own
  // lawn (which stays beneath it, so there is never a hole), with the road,
  // since only a kart through the gate can reach it. Where the lane leaves
  // a gap in it, the gap is drawn just under the asphalt in narrow pieces:
  // beyond the lane's verges, in the ring's own paint (`gapsMeadow`), so
  // the meadow meets the lawn by the lane along its verge with no step;
  // over the verges, and in the corners the gate's slanted panels close off,
  // only the orchard's crowns' shade on the lawn (`gapsLawn`), so the first
  // row's shade is whole and no meadow stands inside the fence.
  const ring = (() => {
    const inner = COURSE_CLEARING_FENCE.radius;
    const outer = CLEARING_RADIUS + 0.5;
    const count = Math.ceil((2 * Math.PI * outer) / 5);
    const keepClear = R.asphaltHalf + R.verge;
    const gate = clearingAt(0, 0);
    const lift = 0.02;
    // Clear of the clearing's lawn at the fence, down to just over the
    // road's own ground where it lies over that at the clearing's edge, so
    // the two meet with no step for the grass's paint to catch.
    const edgeLift = 0.003;
    const liftOf = (r: number, from: number) => from + (edgeLift - from) * Math.min(Math.max((r - inner) / (outer - inner), 0), 1);
    const segments: Array<{ key: number; slab: BackRoadSlab; corners: Vector3[]; normal: Vector3 }> = [];
    // Beside the gate the fence leaves out its steel posts (as
    // getCourseClearingFence does), and its panels run from the gate's
    // posts to the nearest kept ones on the ring's edge, across the lane at
    // a slant: what they close off outside that edge is the clearing's own.
    const insideGateWings = (() => {
      const F = COURSE_CLEARING_FENCE;
      const G = COURSE_CLEARING_GATE;
      const reach = G.postSpacing / 2 + G.post / 2 + F.gateClear;
      const plan = (c: { a: number; s: number }) => {
        const d = { a: c.a - gate.a, s: c.s - gate.s };
        return { s: d.a * lane.direction.a + d.s * lane.direction.s, t: d.a * across.a + d.s * across.s };
      };
      const count = F.colliderPanels * Math.round((2 * Math.PI * F.radius) / F.postSpacing / F.colliderPanels);
      const kept = Array.from({ length: count }, (_, k) => plan({ a: F.radius * Math.cos((2 * Math.PI * k) / count), s: F.radius * Math.sin((2 * Math.PI * k) / count) }))
        .filter((p) => !(Math.abs(p.t) < reach && Math.abs(p.s) < 2 * reach));
      const nearest = (side: number) =>
        kept.filter((p) => Math.sign(p.t) === side).reduce((best, p) => (Math.hypot(p.s, p.t) < Math.hypot(best.s, best.t) ? p : best));
      const wings = [nearest(1), { s: 0, t: G.postSpacing / 2 }, { s: 0, t: -G.postSpacing / 2 }, nearest(-1)];
      return (c: { a: number; s: number }) => {
        const p = plan(c);
        let inside = false;
        for (let i = 0, j = wings.length - 1; i < wings.length; j = i++) {
          const [u, v] = [wings[i]!, wings[j]!];
          if (u.t > p.t !== v.t > p.t && p.s < ((v.s - u.s) * (p.t - u.t)) / (v.t - u.t) + u.s) inside = !inside;
        }
        return inside;
      };
    })();
    const gapsMeadow = emptyGeometry();
    const gapsLawn = emptyGeometry();
    const gapSegments = new Set<number>();
    // Under the asphalt, whose edges wander a few centimetres in from its half width.
    const underAsphalt = R.asphaltHalf - 0.06;
    const planOf = (c: { a: number; s: number }) => {
      const d = { a: c.a - gate.a, s: c.s - gate.s };
      return { s: d.a * lane.direction.a + d.s * lane.direction.s, t: d.a * across.a + d.s * across.s };
    };
    // The part of a plan outline on one side of t = at (sign 1: t >= at; -1: t <= at).
    const clipAcross = (outline: Array<{ s: number; t: number }>, at: number, sign: 1 | -1) => {
      if (!Number.isFinite(at)) return outline;
      const kept: Array<{ s: number; t: number }> = [];
      outline.forEach((p, k) => {
        const q = outline[(k + 1) % outline.length]!;
        const pin = sign * (p.t - at) >= 0;
        const qin = sign * (q.t - at) >= 0;
        if (pin) kept.push(p);
        if (pin !== qin) {
          const u = (at - p.t) / (q.t - p.t);
          kept.push({ s: p.s + (q.s - p.s) * u, t: at });
        }
      });
      return kept;
    };
    // A gap's piece, a fan over its plan outline, just over the floor.
    const layGap = (into: BackRoadGeometry, outline: Array<{ s: number; t: number }>, normal: Vector3) => {
      const first = into.positions.length / 3;
      const placed = outline.map(({ s, t }) => {
        const c = clearingAt(s, t);
        return add(floor(c.a, c.s), scaled(up(c.a, c.s), liftOf(Math.hypot(c.a, c.s), 0.006)));
      });
      for (const corner of placed) {
        into.positions.push(corner.x, corner.y, corner.z);
        into.normals.push(normal.x, normal.y, normal.z);
        into.colors.push(1, 1, 1, 0.05);
        into.uvs.push(0, 0);
      }
      const facing = dot(cross(sub(placed[1]!, placed[0]!), sub(placed[2]!, placed[0]!)), normal) >= 0;
      for (let k = 1; k + 1 < placed.length; k++) into.indices.push(...(facing ? [first, first + k, first + k + 1] : [first, first + k + 1, first + k]));
    };
    for (let k = 0; k < count; k++) {
      const angles = [(2 * Math.PI * k) / count, (2 * Math.PI * (k + 1)) / count];
      const corners2 = [inner, outer].flatMap((r) => angles.map((angle) => ({ a: r * Math.cos(angle), s: r * Math.sin(angle) })));
      // Clear of the lane and its verges, where the lane crosses the ring.
      const nearLane = corners2.some((c) => {
        const along = (c.a - lane.start.a) * lane.direction.a + (c.s - lane.start.s) * lane.direction.s;
        const off = (c.a - lane.start.a) * across.a + (c.s - lane.start.s) * across.s;
        return along > 0 && Math.abs(off) < keepClear;
      });
      const mid = { a: (corners2[0]!.a + corners2[3]!.a) / 2, s: (corners2[0]!.s + corners2[3]!.s) / 2 };
      const n = up(mid.a, mid.s);
      if (nearLane) {
        gapSegments.add(k);
        const PIECES = 16;
        for (let piece = 0; piece < PIECES; piece++) {
          const turns = [0, 1].map((e) => angles[0]! + ((angles[1]! - angles[0]!) * (piece + e)) / PIECES);
          const c2 = [inner, outer].flatMap((r) => turns.map((angle) => ({ a: r * Math.cos(angle), s: r * Math.sin(angle) })));
          const centre = { a: (c2[0]!.a + c2[3]!.a) / 2, s: (c2[0]!.s + c2[3]!.s) / 2 };
          // Its corners in the road's plan, in order round it.
          const outline = [c2[0]!, c2[1]!, c2[3]!, c2[2]!].map((c) => planOf(c));
          if (insideGateWings(centre)) {
            layGap(gapsLawn, outline, n);
            continue;
          }
          // Cut along the verge's edges: its mown verge over the lawn, the
          // meadow's paint beyond, nothing under the asphalt (which is laid
          // over it).
          for (const [from, to, into] of [
            [-Infinity, -keepClear, gapsMeadow],
            [-keepClear, -underAsphalt, gapsLawn],
            [underAsphalt, keepClear, gapsLawn],
            [keepClear, Infinity, gapsMeadow],
          ] as const) {
            const part = clipAcross(clipAcross(outline, from, 1), to, -1);
            if (part.length >= 3) layGap(into, part, n);
          }
        }
        continue;
      }
      const p = corners2.map((c) => add(floor(c.a, c.s), scaled(up(c.a, c.s), liftOf(Math.hypot(c.a, c.s), lift))));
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
    /**
     * How far over the floor the ring is drawn at a road point (s, t): its
     * slabs' lift, or its gaps' pieces', and 0 off it; the meadow's blades
     * stand on it.
     */
    const liftAt = (s: number, t: number) => {
      const c = clearingAt(s, t);
      const r = Math.hypot(c.a, c.s);
      if (r < inner || r > outer) return 0;
      const turn = Math.atan2(c.s, c.a);
      const k = Math.floor((((turn / (2 * Math.PI)) % 1) + 1) % 1 * count);
      return liftOf(r, gapSegments.has(k) ? 0.006 : lift);
    };
    return { drawn, gapsLawn, gapsMeadow, liftAt, slices };
  })();

  /** Whether a kart at a road place is past the way's fence, over the bank's foot by PAST_WAY_FENCE, and not in the pipe under it. */
  const pastFence = ({ above, s, t }: { above: number; s: number; t: number }) =>
    (s - footR - waySlope * t) / stretch > PAST_WAY_FENCE && !isInBore(toPipe(pipeInside, point(s, t, above)), pipeEnd());

  return {
    /** Which of the two halves of the back road it is: the village's lane, or the park's river road (course-river-road.ts). */
    kind: "lane" as const,
    /** Its free drive: the line, its markers, and its gate (getBackRoadFreeDrive). */
    freeDrive: getBackRoadFreeDrive({ footR }),
    ring,
    asphalt,
    toRoad,
    /**
     * Whether a kart at a road place has gone off its edge and fallen:
     * BACK_ROAD_FALL_DEPTH below its ground, past its band's edge (and the
     * banks', at the halt), where there is none. One past the way's fence
     * counts as fallen too, wherever it is there: on the bank or the dock,
     * on the way, or off its far side.
     */
    fallen: (at: { above: number; s: number; t: number }) => {
      const { above, s, t } = at;
      return (Math.abs(t) > 15 && (s < 740 || t < -30 || t > 34) && s > 0 && s < 800 && above < height(s, t) - BACK_ROAD_FALL_DEPTH) || pastFence(at);
    },
    /** The bench's place, for the village's bench model. */
    bench,
    /** The modelled objects it draws, each over solids of its own among `boxes`. */
    models,
    /** The beeches it draws in its distant trees' places, each one's solid among `boxes`. */
    beeches,
    /**
     * The ground's height at a road point as it is drawn: the road's own
     * across its band, the land's relief mesh beyond it.
     */
    drawnHeight: (s: number, t: number) => (inBand(s, t) ? height(s, t) : drawnAt(s, t)),
    /** Whether a road point is on the road's own ground: in its band, from its first row to its last. */
    onGround: onRoadGround,
    /**
     * Where the distant view leaves its relief off once the road is built:
     * across `BACK_ROAD.level + blend` either side until `halt`, then
     * across the halt's banks (`BACK_ROAD_HALT.bankT`), from the first row
     * clear of the clearing's edge to the nearest end of its last, slanted
     * row. Short of `first` and past `end` its ground lies at the land's own
     * level, and the relief under it fills the corners its rows' chords
     * leave at the clearing's edge and beside the river.
     */
    band: (() => {
      const edge = Math.max(...rows[0]!.columns.map(edgeAt));
      const first = rows.find((row) => row.from >= edge)?.from ?? firstRow;
      const end = Math.min(...[H.bankT[0], H.bankT[1]].map((t) => riverFootR + skew(riverFootR) * t));
      return { end, first, halt: R.levelAt - R.blend };
    })(),
    /**
     * The trees it adds along it (createTreeInstances with `run`), as the
     * view's instances: those on its ground, each stood on it; the rest
     * are planted beyond it in turn (course-back-road-scene.ts).
     */
    addedTrees: new Float32Array(addedTrees),
    /** The single trees' cells it leaves no room for: the land paints none of their shade. */
    shadeless,
    /** Its run along the lane, for its trees (createTreeInstances). */
    treeRun: run,
    /** Turns a valley point (axial, across) into a road point. */
    toRoadPlan: (qx: number, qy: number) => {
      const gate0 = clearingAt(0, 0);
      const a = qx - land.place.axial - gate0.a;
      const b = qy - land.place.across - gate0.s;
      return { s: a * lane.direction.a + b * lane.direction.s, t: a * across.a + b * across.s };
    },
    /**
     * The distant view's trees standing on its ground: each one's place in
     * the valley (axial, across), its foot's rise above the hills there, and
     * its place on the road. Each one's trunk is a solid among `boxes`.
     */
    trees,
    toRoadInto,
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
    pipe: { floor: pipeFloor, inside: pipeInside!, length: H.pipe.length, mouth: { s: mouthS, t: forebayT } },
    point,
    rows,
    slice,
    sliceCount: slices.length,
    sliceOfBox,
    slices,
    surfaceAt,
    upAt,
    way: { level: wayLevel, s: wayS, slope: waySlope },
    /** The fence along the way's bank, drawn; its solids are among `boxes`. */
    wayFence: wayFence.fence,
    /** The run down to the halt: its held slope, its foot's length, where it starts. */
    run: { departure, foot: chosen.foot, held: chosen.held },
  };
}

export type BackRoad = NonNullable<ReturnType<typeof getBackRoad>>;

/** Appends `source` to `target`. */
function appendGeometry(target: BackRoadGeometry, source: BackRoadGeometry) {
  const first = target.positions.length / 3;
  target.positions.push(...source.positions);
  target.normals.push(...source.normals);
  target.colors.push(...source.colors);
  target.uvs.push(...source.uvs);
  target.uvs1.push(...source.uvs1);
  for (const index of source.indices) target.indices.push(index + first);
}

function emptyGeometry(): BackRoadGeometry {
  return { colors: [], indices: [], normals: [], positions: [], uvs: [], uvs1: [] };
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

/**
 * A box's drawn faces in its finish (BackRoadBox), appended to `target`:
 * UVs in metres, u along its length on its long faces and across it on
 * its ends, v up its sides (from its foot, below the stucco's painted
 * band) or across its top.
 */
export function addBackRoadBox(target: BackRoadGeometry, item: BackRoadBox) {
  const { center, forward, halfExtents, right, up } = item;
  const corner = (x: number, y: number, z: number) =>
    add(add(add(center, right, x * halfExtents.x), up, y * halfExtents.y), forward, z * halfExtents.z);
  const [hx, hy, hz] = [halfExtents.x, halfExtents.y, halfExtents.z];
  const u0 = item.u0 ?? 0;
  // The stucco's painted tar band runs KIT_TAR_BAND up from v 0: its faces start above it.
  const v0 = item.finish === "stucco" ? 1 : 0;
  // Each face: its normal, its corners, and each corner's UV from its local (x, y, z).
  const faces: Array<[Vector3, Array<[number, number, number]>, (x: number, y: number, z: number) => [number, number]]> = [
    [up, [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]], (x, _y, z) => [u0 + (z + 1) * hz, (x + 1) * hx]],
    [scaled(up, -1), [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], (x, _y, z) => [u0 + (z + 1) * hz, (x + 1) * hx]],
    [right, [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]], (_x, y, z) => [u0 + (z + 1) * hz, v0 + (y + 1) * hy]],
    [scaled(right, -1), [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], (_x, y, z) => [u0 + (z + 1) * hz, v0 + (y + 1) * hy]],
    [forward, [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], (x, y) => [u0 + (x + 1) * hx, v0 + (y + 1) * hy]],
    [scaled(forward, -1), [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]], (x, y) => [u0 + (x + 1) * hx, v0 + (y + 1) * hy]],
  ];
  const code = BACK_ROAD_FINISH_CODES[item.finish] + BACK_ROAD_FINISH_SEED;
  const units = item.finish === "concrete" ? (item.units ?? 0) * 100 : 0;
  faces.forEach(([normal, corners, uvOf], face) => {
    if (item.faces !== undefined && (item.faces & (1 << face)) === 0) return;
    const first = target.positions.length / 3;
    const points = corners.map(([x, y, z]) => corner(x, y, z));
    points.forEach((p, k) => {
      const [x, y, z] = corners[k]!;
      target.positions.push(p.x, p.y, p.z);
      target.normals.push(normal.x, normal.y, normal.z);
      // A little shade on its underside, as the kit bakes it.
      target.colors.push(item.color[0], item.color[1], item.color[2], face === 1 ? 0.7 : 1);
      target.uvs.push(...uvOf(x, y, z));
      target.uvs1.push(code, units);
    });
    wind(target, first, points[0]!, points[1]!, points[2]!, normal);
  });
}

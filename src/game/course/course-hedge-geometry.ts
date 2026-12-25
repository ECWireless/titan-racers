// Clipped hedges, built at real size in metres. A hedge is a row of privet
// (Ligustrum ovalifolium, 3–6 cm leaves) cut by hand: its faces lean in
// toward a narrower top, its shoulders are round, and its faces and top
// wander a few centimetres along its length. Its leaves are boughs
// (leaf-boughs-colour.jpg) set through the outer 20 cm, over a dark core
// that stands for the shaded twigs inside. Its upright boughs stop a ragged
// few centimetres above the ground, and the lowest hang their leaves down to
// it. Everything here is plain geometry; course-trees.ts draws the boughs
// and the course draws the core.
import { type CourseMeshGeometry, createCourseMeshBuilder } from "./course-bevel";
import {
  COURSE_LOW_HEDGE_HEIGHT,
  type CourseDocument,
  type CourseObject,
  type CoursePrimitiveObject,
  getCourseHedgeSprayCounts,
  rotateCourseDirection,
} from "./course-document";
import { add, cross, hashString, normalize, scale } from "./course-math";
import { addLeafCard, type TreeMeshData } from "./course-tree-geometry";
import { growLast, type Parts } from "../runtime/keep-last";

type Vec3 = [number, number, number];
type Size = { x: number; y: number; z: number };

/** A bough carries the leaves of this many of the hedge's counted sprays (one on a low hedge). */
export const HEDGE_SPRAYS_PER_BOUGH = 2;
// Privet's dark, slightly glossy green, multiplying the scanned leaves'.
const HEDGE_TINT: Vec3 = [0.72, 0.9, 0.52];
/** How far a bough's corner may stand out of the clipped face, in metres. */
const HEDGE_SHOOT = 0.06;
/** How far up a full-size hedge's side its boughs hang down, in metres. */
const HEDGE_SKIRT = 0.4;
/** How much of a hanging bough's length may lie below the hedge's foot. */
const HEDGE_SKIRT_DEPTH = 0.35;
/** How far inside the face a hanging bough keeps below the foot, in metres. */
const HEDGE_SKIRT_INSET = 0.02;
/** The share of a hedge's boughs that are shoots, grown since its last cut. */
const HEDGE_SHOOTS = 0.12;
// A privet leaf stands out from its twig and tips its face to the sky, on a
// hedge's side as on its top: so a side's leaves are lit as if they faced
// this far upward, and the core behind them stays in their shade.
const HEDGE_SKYWARD = 0.8;

/**
 * A hedge lower than this, in metres, is seen close, from a kart a metre or
 * two off, over its whole height: a bough carries one spray, not two, at
 * 0.7 of the size, its boughs hang to the ground with no bare band at its
 * foot, and its core is drawn in the boughs' leaves (course-surface-
 * materials.ts), so a gap shows leaves deeper in, not a dark wall.
 */
export const LOW_HEDGE_HEIGHT = COURSE_LOW_HEDGE_HEIGHT;
/** A low hedge's bough size beside a tall one's. */
const LOW_HEDGE_CARD = 0.7;
/**
 * A low hedge's sides also carry a course of boughs along their foot, one
 * every this many metres, so that the lowest leaves reach the ground (or a
 * raised box's cut underside) all along: a bough set at random near the
 * foot is pushed up off it, leaving a band of bare core.
 */
const LOW_HEDGE_FOOT_COURSE = 0.18;
/**
 * A low hedge, seen close, has depth: its outer sprays stand proud, as
 * shoots grown since the last cut (this share of its boughs, their tips up
 * to this far past the clipped face), and lighter than those further in,
 * which are darker by depth than a tall hedge's.
 */
const LOW_HEDGE_SHOOTS = 0.3;
const LOW_HEDGE_SHOOT = 0.08;
/**
 * A raised box's cut underside (over a slot) is ragged: half its foot
 * course hangs a fringe below the cut by up to this much, in metres.
 */
const LOW_HEDGE_FRINGE = 0.065;
/**
 * A low hedge, seen close and at a slant, is drawn this many sprays deep
 * for each counted spray, so its core shows only in its gaps.
 */
const LOW_HEDGE_LAYERS = 1.6;
/**
 * Sprays to a square metre on a low hedge's cut end (a slot's side), and
 * how far they may stand proud of the cut, in metres.
 */
const LOW_HEDGE_CUT_SPRAYS = 240;
const LOW_HEDGE_CUT_PROUD = 0.04;
/** Sprays to a square metre under a low raised box's cut underside. */
const LOW_HEDGE_UNDER = 140;
/**
 * How far a bough may reach past an end where its hedge runs on into the
 * box it meets (above a slot's cut, or all the way down), in metres: into
 * the joint, so that no bare strip shows where the boxes meet.
 */
const HEDGE_JOIN_REACH = 0.12;

/** Whether a hedge box, or the hedge it joins, is low (LOW_HEDGE_HEIGHT). */
export function isLowCourseHedge(size: Size, join?: CourseHedgeJoin) {
  return (join ? join.height : size.y) < LOW_HEDGE_HEIGHT;
}

/**
 * A low hedge's core side's normal, tipped to the sky as its boughs' are
 * (HEDGE_SKYWARD), so the leaves drawn on it are lit as theirs are.
 */
const skyward = (normal: Vec3): Vec3 => normalize(add(normal, [0, HEDGE_SKYWARD, 0]));

/** Boughs set between one look at the clock and the next. */
const HEDGE_BOUGHS_PER_STEP = 64;

export function isCourseHedge(
  object: CourseObject,
): object is CoursePrimitiveObject {
  return object.visual.material === "hedge" && object.visual.shape === "box";
}

/** How far a cut end's dark inside sits back from the cut, in metres. */
const HEDGE_CUT_SETBACK = 0.02;
/** How far a cut underside or end keeps in from the clipped face, in metres. */
const HEDGE_CUT_INSET = 0.03;

/**
 * How a hedge box meets the hedge boxes it touches. Unturned hedge boxes of
 * the same thickness, clipped to the same height, whose ends meet along
 * their length grow as one hedge (where two hedges of different heights
 * meet, each keeps its own round end):
 * each end that meets another is cut flat, with no round end and no boughs
 * on it, and the hedge's face wanders across the join as along one box. A
 * box whose foot stands above the others' (one over a slot cut through a
 * hedge's foot) takes the whole hedge's form, leaning as it does at that
 * height, and is cut flat underneath. Where the box it meets stops short of
 * an end's foot, that end shows its cut: the dark inside and its cut stems.
 * A hedge that meets no other is drawn as it always was.
 */
export type CourseHedgeJoin = {
  /** How high above its foot its foot's hedge stands: 0 unless raised. */
  drop: number;
  /**
   * For its +X, -X, +Z, and -Z ends: null where it meets no hedge, else how
   * far up from its foot its cut shows (0 where the other box covers it).
   */
  ends: [number | null, number | null, number | null, number | null];
  /** The whole hedge's height, from the lowest foot to the highest top. */
  height: number;
  /** Its box's centre in the world, so the face wanders across joins. */
  offset: Vec3;
  /** The whole hedge's seed. */
  seed: number;
};

export function getCourseHedgeJoins(
  hedges: CoursePrimitiveObject[],
): Map<string, CourseHedgeJoin> {
  // Ends meet within a tenth of a millimeter: a layout's sums (a box's
  // middle plus half its length) round off far finer than that.
  const EPSILON = 1e-4;
  type Box = { id: string; low: Vec3; high: Vec3; long: 0 | 2 };
  const boxes: Box[] = hedges
    .filter(({ transform: { rotation } }) => rotation.x === 0 && rotation.y === 0 && rotation.z === 0)
    .map(({ id, transform: { position }, visual: { scale } }) => ({
      high: [position.x + scale.x / 2, position.y + scale.y / 2, position.z + scale.z / 2],
      id,
      long: scale.x >= scale.z ? 0 : 2,
      low: [position.x - scale.x / 2, position.y - scale.y / 2, position.z - scale.z / 2],
    }));
  const parent = new Map(boxes.map(({ id }) => [id, id]));
  const root = (id: string): string => {
    const up = parent.get(id)!;
    return up === id ? id : root(up);
  };
  const ends = new Map<string, CourseHedgeJoin["ends"]>();
  for (const a of boxes) {
    for (const b of boxes) {
      if (a === b || a.long !== b.long) continue;
      const along = a.long;
      const across = 2 - along;
      // Their ends meet: a's far end on b's near end, the same thickness,
      // and their heights overlap.
      if (Math.abs(a.high[along] - b.low[along]) > EPSILON) continue;
      if (Math.abs(a.low[across] - b.low[across]) > EPSILON || Math.abs(a.high[across] - b.high[across]) > EPSILON) continue;
      if (Math.abs(a.high[1] - b.high[1]) > EPSILON) continue;
      parent.set(root(a.id), root(b.id));
      // a's +long end and b's -long end; each shows its cut below the other's foot.
      for (const [box, other, end] of [[a, b, along === 0 ? 0 : 2], [b, a, along === 0 ? 1 : 3]] as const) {
        const list = ends.get(box.id) ?? [null, null, null, null];
        const shows = Math.max(0, other.low[1] - box.low[1]);
        list[end] = list[end] === null ? shows : Math.min(list[end]!, shows);
        ends.set(box.id, list);
      }
    }
  }
  const joins = new Map<string, CourseHedgeJoin>();
  for (const box of boxes) {
    const list = ends.get(box.id);
    if (!list) continue;
    const group = boxes.filter(({ id }) => ends.has(id) && root(id) === root(box.id));
    const foot = Math.min(...group.map(({ low }) => low[1]));
    const top = Math.max(...group.map(({ high }) => high[1]));
    joins.set(box.id, {
      drop: box.low[1] - foot,
      ends: list,
      height: top - foot,
      offset: [0, 1, 2].map((axis) => (box.low[axis]! + box.high[axis]!) / 2) as Vec3,
      seed: hashString(group.map(({ id }) => id).sort()[0]!),
    });
  }
  return joins;
}

/**
 * A hedge's form inside its box: how far each face leans in by the top,
 * the radius of its shoulders and ends, how far its faces wander, how far
 * back its core sits, and how large its boughs are beside a full-size
 * hedge's. A hedge too low or thin for the full form gets a smaller one.
 */
function getHedgeForm(size: Size) {
  const thin = Math.min(size.x, size.z);
  const small = Math.min(thin, size.y);
  // The core stands behind the boughs' whole depth, however thin the hedge:
  // a bough set behind it would never show.
  const core = Math.min(0.2, thin / 3);
  const lean = Math.min(0.15, thin * 0.125);
  return {
    boughs: Math.min(1, thin / 0.6, size.y / 1),
    core: {
      side: core,
      // Its top keeps some width, and stays narrower than its foot.
      shoulder: Math.min(core * 1.3, thin / 2 - lean - Math.min(0.04, thin / 8)),
      top: Math.min(0.26, size.y * 0.2),
    },
    lean,
    relief: Math.min(1, small / 1.2),
    round: Math.min(0.3, small * 0.25),
  };
}

// Smooth noise over a plane, 0 to 1, the same for a seed every time.
function createNoise(seed: number) {
  const corner = (x: number, y: number) => {
    let hash = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
    hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
  };
  return (x: number, y: number) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = corner(x0, y0);
    const b = corner(x0 + 1, y0);
    const c = corner(x0, y0 + 1);
    const d = corner(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

function createRandom(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * The clipped surface of a hedge about its box's centre: how far a point
 * is outside it (negative inside), and which way is out from there.
 */
function createHedgeSurface(size: Size, seed: number, join?: CourseHedgeJoin) {
  const half: Vec3 = [size.x / 2, size.y / 2, size.z / 2];
  const low = isLowCourseHedge(size, join);
  const height = join ? join.height : size.y;
  const drop = join ? join.drop : 0;
  const { lean, relief, round } = getHedgeForm({ ...size, y: height });
  const noise = createNoise(seed);
  const long = size.x >= size.z ? 0 : 2;
  const across = 2 - long;
  // A joined box reads its noise in the world, so its face runs on unbroken.
  const shift: Vec3 = join ? join.offset : [0, 0, 0];
  /** Lighter and darker stretches, a few metres long. */
  const patch = (point: Vec3) =>
    noise((point[long] + shift[long]) * 0.27 + 91.7, (point[1] + shift[1]) * 0.45 + (point[across] < 0 ? 7.3 : 0));
  /**
   * How far the face and the top sit back from the box about a point, and
   * how far above the ground the leaves stop there.
   */
  const reliefAt = (point: Vec3) => {
    const along = point[long] + shift[long];
    const side = point[across] < 0 ? 17.3 : 0;
    return {
      // The face wanders, and swells a little at each plant, 0.8 m apart.
      face:
        relief *
        (0.01 +
          0.06 * noise(along * 0.45 + side, (point[1] + shift[1]) * 0.8) +
          0.012 * (1 - Math.cos(along * 7.854 + side))),
      // A raised box is cut flat underneath, its leaves to the cut.
      // A low hedge's leaves come down to the ground all along.
      skirt: drop > 0 || low ? 0 : relief * (0.02 + 0.1 * noise(along * 1.3 + side, 77.7)),
      // A low hedge's top also rises and dips at each plant's crown, so
      // the line where the sun leaves its shaded face is never straight.
      top: relief * (0.01 + 0.06 * noise(along * 0.33, 41.5) + (low ? 0.08 * noise(along * 2.3, 63.1) : 0)),
    };
  };
  // Written by each measure, and read before the next.
  const normal: Vec3 = [0, 1, 0];
  // Which ends meet another hedge, in join.ends' order.
  const runsOn = [0, 1, 2, 3].map((end) => join !== undefined && join.ends[end] !== null);
  /** The distance, with `normal` left pointing out from the point. */
  const measure = (point: Vec3, { face, top }: { face: number; top: number }) => {
    const up = Math.min(1, Math.max(0, (point[1] + half[1] + drop) / height));
    const back = lean * up + face + round;
    // An end that meets another hedge runs on, without a round end.
    const qx = runsOn[point[0] < 0 ? 1 : 0] ? -1e9 : Math.abs(point[0]) - (half[0] - back);
    const qy = point[1] - (half[1] - top - round);
    const qz = runsOn[point[2] < 0 ? 3 : 2] ? -1e9 : Math.abs(point[2]) - (half[2] - back);
    const ox = Math.max(qx, 0);
    const oy = Math.max(qy, 0);
    const oz = Math.max(qz, 0);
    const length = Math.sqrt(ox * ox + oy * oy + oz * oz);
    const deepest = Math.max(qx, qy, qz);
    const sx = point[0] < 0 ? -1 : 1;
    const sz = point[2] < 0 ? -1 : 1;
    if (length > 1e-6) {
      normal[0] = (sx * ox) / length;
      normal[1] = oy / length;
      normal[2] = (sz * oz) / length;
    } else {
      normal[0] = qx === deepest && qy !== deepest ? sx : 0;
      normal[1] = qy === deepest ? 1 : 0;
      normal[2] = qz === deepest && qy !== deepest && qx !== deepest ? sz : 0;
    }
    return length + Math.min(deepest, 0) - round;
  };
  return { drop, half, measure, normal, patch, reliefAt };
}

/**
 * A hedge's dark core, for the unit box its entity scales by `size`: its
 * four leaning sides, its top, and its foot, set back behind the boughs.
 * It casts the hedge's shadow.
 */
export function createCourseHedgeCoreGeometry(size: Size, join?: CourseHedgeJoin): CourseMeshGeometry {
  if (isLowCourseHedge(size, join)) return createLowHedgeCoreGeometry(size, join);
  if (join) return createJoinedHedgeCoreGeometry(size, join);
  const { core, lean } = getHedgeForm(size);
  const side = isLowCourseHedge(size) ? skyward : (normal: Vec3) => normal;
  const { geometry, polygon } = createCourseMeshBuilder(size);
  const low = -size.y / 2;
  const high = size.y / 2 - core.top;
  const foot: [number, number] = [size.x / 2 - core.side, size.z / 2 - core.side];
  const head: [number, number] = [
    size.x / 2 - lean - core.shoulder,
    size.z / 2 - lean - core.shoulder,
  ];
  const corner = (x: number, z: number, top: boolean): Vec3 =>
    top ? [x * head[0], high, z * head[1]] : [x * foot[0], low, z * foot[1]];
  const rise = high - low;
  for (const sign of [-1, 1]) {
    polygon(
      [corner(sign, -1, false), corner(sign, 1, false), corner(sign, 1, true), corner(sign, -1, true)],
      side(normalize([sign * rise, foot[0] - head[0], 0])),
    );
    polygon(
      [corner(-1, sign, false), corner(1, sign, false), corner(1, sign, true), corner(-1, sign, true)],
      side(normalize([0, foot[1] - head[1], sign * rise])),
    );
  }
  polygon(
    [corner(-1, -1, true), corner(1, -1, true), corner(1, 1, true), corner(-1, 1, true)],
    [0, 1, 0],
  );
  // Its foot shows when a hedge is tilted or stands over an edge.
  polygon(
    [corner(-1, -1, false), corner(1, -1, false), corner(1, 1, false), corner(-1, 1, false)],
    [0, -1, 0],
  );
  return geometry;
}

/**
 * How far apart a low hedge core's sections are along it, in metres: under
 * its boughs, a few to each plant (0.8 m apart) are plenty. It casts the
 * hedge's shadow, so each of its triangles is drawn in every shadow cascade
 * too.
 */
const LOW_HEDGE_CORE_STEP = 0.7;
/** How far a low hedge core's sides swell and sink, and its ridge rises and dips. */
const LOW_HEDGE_CORE_SWELL = 0.04;
const LOW_HEDGE_CORE_RIDGE = 0.06;
/**
 * A low raised box (over a slot) is seen straight through from the slot's
 * approach, against the open ground beyond, where its leaves alone never
 * close: alpha-to-coverage drops the same samples in every layer of them.
 * So its core reaches nearly to its cut, stopping this far above it, in
 * metres, and drawing in there by this share of its width, behind its foot
 * course; and between its ends it stands this much higher than its
 * neighbours', in metres, still well under its clipped top.
 */
const LOW_HEDGE_CORE_LIFT = 0.03;
const LOW_HEDGE_CORE_TUCK = 0.5;
const LOW_HEDGE_CORE_CROWN = 0.08;
/** The most a low raised box's core ridge rises over its crown, in metres. */
const LOW_HEDGE_CORE_CROWN_RISE = 0.02;

/**
 * A low hedge's core, alone or joined: as a tall one's, but lofted along
 * its length in sections LOW_HEDGE_CORE_STEP apart, each section its two
 * leaning sides and a narrow top chamfered in from them, its sides
 * swelling and sinking a few centimetres and its top rising and dipping, so
 * that seen at a slant, or with its edge against the light, it is never one
 * flat plane with a straight top. It wanders by the world's position, so a
 * joined hedge runs on unbroken across its boxes. It is closed at an end
 * that meets no other box, and at one that shows its cut, behind the cut
 * stems (createCourseHedgeCutGeometry); a box over a slot is closed
 * underneath, just above its cut stems. Its foot on the ground is never
 * seen, and is left open.
 */
function createLowHedgeCoreGeometry(size: Size, join?: CourseHedgeJoin): CourseMeshGeometry {
  const height = join ? join.height : size.y;
  const drop = join ? join.drop : 0;
  const { core, lean } = getHedgeForm({ ...size, y: height });
  const { geometry, polygon } = createCourseMeshBuilder(size);
  const half: Vec3 = [size.x / 2, size.y / 2, size.z / 2];
  const long = size.x >= size.z ? 0 : 2;
  const across = 2 - long;
  const noise = createNoise(join ? join.seed ^ 0x6c8e9cf5 : 0x2f6a9d13);
  const shift: Vec3 = join ? join.offset : [0, 0, 0];
  // A box over a slot's core stops just short of its cut, behind its
  // lowest boughs, which hang to the cut in front of the light under it.
  const low = -half[1] + (drop > 0 ? LOW_HEDGE_CORE_LIFT : 0);
  const high = half[1] - core.top;
  const head = lean + core.shoulder;
  // From the whole hedge's foot to the core's top, it draws in from its
  // foot's inset to its head's.
  const inset = (y: number) => core.side + ((head - core.side) * (y + half[1] + drop)) / (height - core.top);
  const width = (y: number) => half[across] - inset(y);
  const ends = long === 0 ? ([1, 0] as const) : ([3, 2] as const);
  const endInset = (end: number, y: number) => {
    const shows = join ? join.ends[end] : null;
    if (shows === null || shows === undefined) return inset(y);
    return shows > 0 ? HEDGE_CUT_SETBACK : 0;
  };
  const chamfer = Math.min(0.06, width(high) * 0.6);
  // The ring of a section: up one side, over the top, down the other.
  const ring: Array<{ side: -1 | 1; top: boolean }> = [
    { side: -1, top: false },
    { side: -1, top: true },
    { side: 1, top: true },
    { side: 1, top: false },
  ];
  // A raised box's at half the step, so its crown spans all but the ends.
  const sections = Math.max(1, Math.round(size[long === 0 ? "x" : "z"] / (drop > 0 ? LOW_HEDGE_CORE_STEP / 2 : LOW_HEDGE_CORE_STEP)));
  const grid: Vec3[][] = [];
  for (let index = 0; index <= sections; index++) {
    const t = index / sections;
    // A raised box's crown, between its ends, where it meets its
    // neighbours' cores at their height.
    const crown = drop > 0 && index > 0 && index < sections ? LOW_HEDGE_CORE_CROWN : 0;
    grid.push(
      ring.map(({ side, top }) => {
        const level = top ? high + crown : low;
        const from = endInset(ends[0], level);
        const to = endInset(ends[1], level);
        const u = -half[long] + from + t * (2 * half[long] - from - to);
        const along = (u + shift[long]) / 0.6;
        const point: Vec3 = [0, 0, 0];
        point[long] = u;
        if (top) {
          // The top's two edges, chamfered in from the sides.
          const rise = LOW_HEDGE_CORE_RIDGE * (2 * noise(along * 0.8, 23.9) - 1);
          point[across] = side * (width(high) - chamfer) * (0.75 + 0.5 * noise(along, side > 0 ? 5.1 : 9.7));
          point[1] = high + crown + Math.max(-core.top * 0.5, drop > 0 ? Math.min(LOW_HEDGE_CORE_CROWN_RISE, rise) : rise);
        } else {
          const swell =
            Math.min(LOW_HEDGE_CORE_SWELL, 0.6 * width(low)) * (2 * noise(along + (side > 0 ? 31.7 : 0), 3.3) - 1);
          // A box over a slot draws in along its cut, behind the boughs at
          // its foot: by a share of its width there, never past its middle,
          // or its sides would cross and face inward, and it would vanish.
          point[across] = side * (width(low) + swell) * (drop > 0 ? 1 - LOW_HEDGE_CORE_TUCK : 1);
          point[1] = low;
        }
        return point;
      }),
    );
  }
  // Each face's normal, out from the core's middle and, on its sides,
  // tipped to the sky.
  const middle = (low + high) / 2;
  for (let index = 0; index < sections; index++) {
    for (let corner = 0; corner < ring.length - 1; corner++) {
      const points = [grid[index]![corner]!, grid[index + 1]![corner]!, grid[index + 1]![corner + 1]!, grid[index]![corner + 1]!];
      const [a, b, , d] = points as [Vec3, Vec3, Vec3, Vec3];
      const n = normalize(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]));
      const out: Vec3 = [0, 0, 0];
      out[across] = a[across] + d[across];
      out[1] = a[1] + d[1] - 2 * middle;
      const facing = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? scale(n, -1) : n;
      polygon(points, corner === 1 ? facing : skyward(facing));
    }
    if (drop > 0) {
      polygon([grid[index]![0]!, grid[index]![3]!, grid[index + 1]![3]!, grid[index + 1]![0]!], [0, -1, 0]);
    }
  }
  // An end that meets no other box, or shows its cut, closed on its section.
  for (const [end, index, sign] of [[ends[0], 0, -1], [ends[1], sections, 1]] as const) {
    const shows = join ? join.ends[end] : null;
    if (shows !== null && shows !== undefined && shows <= 0) continue;
    const section = grid[index]!;
    const centre: Vec3 = [0, 0, 0];
    for (const point of section) for (let axis = 0; axis < 3; axis++) centre[axis] += point[axis]! / section.length;
    const out: Vec3 = [0, 0, 0];
    out[long] = sign;
    for (let corner = 0; corner < section.length; corner++) {
      polygon([centre, section[corner]!, section[(corner + 1) % section.length]!], skyward(out));
    }
  }
  return geometry;
}

/**
 * A joined hedge box's core: as a lone box's, but leaning as the whole
 * hedge does at its height, running to each end that meets another box,
 * set back a little at an end that shows its cut, with the cut stems on
 * that end, and, raised, cut flat underneath out to near its faces.
 */
function createJoinedHedgeCoreGeometry(size: Size, join: CourseHedgeJoin): CourseMeshGeometry {
  const { core, lean } = getHedgeForm({ ...size, y: join.height });
  const { geometry, polygon } = createCourseMeshBuilder(size);
  const half: Vec3 = [size.x / 2, size.y / 2, size.z / 2];
  const low = -half[1];
  const high = half[1] - core.top;
  // From the whole hedge's foot to the core's top, the core draws in from
  // its foot's inset to its head's.
  const rise = join.height - core.top;
  const head: [number, number] = [lean + core.shoulder, lean + core.shoulder];
  const inset = (axis: 0 | 1, y: number) =>
    core.side + ((head[axis] - core.side) * (y + half[1] + join.drop)) / rise;
  // Each end's inset at a height: none where it meets another box, a little
  // where it shows its cut, else the core's own.
  const endInset = (end: number, y: number) => {
    const shows = join.ends[end];
    if (shows === null || shows === undefined) return inset(end < 2 ? 0 : 1, y);
    return shows > 0 ? HEDGE_CUT_SETBACK : 0;
  };
  const corner = (sx: -1 | 1, sz: -1 | 1, y: number): Vec3 => [
    sx * (half[0] - endInset(sx > 0 ? 0 : 1, y)),
    y,
    sz * (half[2] - endInset(sz > 0 ? 2 : 3, y)),
  ];
  const face = (points: Vec3[], out: Vec3) => polygon(points, out);
  const normalOf = (a: Vec3, b: Vec3, c: Vec3, hint: Vec3): Vec3 => {
    const n = normalize(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
    return n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] < 0 ? scale(n, -1) : n;
  };
  const ends: Array<[number, Vec3, Vec3[]]> = [
    [0, [1, 0, 0], [corner(1, -1, low), corner(1, 1, low), corner(1, 1, high), corner(1, -1, high)]],
    [1, [-1, 0, 0], [corner(-1, -1, low), corner(-1, 1, low), corner(-1, 1, high), corner(-1, -1, high)]],
    [2, [0, 0, 1], [corner(-1, 1, low), corner(1, 1, low), corner(1, 1, high), corner(-1, 1, high)]],
    [3, [0, 0, -1], [corner(-1, -1, low), corner(1, -1, low), corner(1, -1, high), corner(-1, -1, high)]],
  ];
  const side = isLowCourseHedge(size, join) ? skyward : (normal: Vec3) => normal;
  for (const [end, hint, points] of ends) {
    // An end that meets another box along its whole height is inside it,
    // and one that shows its cut is closed by the cut's own dark inside
    // (createCourseHedgeCutGeometry).
    if (join.ends[end] !== null) continue;
    face(points, side(normalOf(points[0]!, points[1]!, points[2]!, hint)));
  }
  face([corner(-1, -1, high), corner(1, -1, high), corner(1, 1, high), corner(-1, 1, high)], [0, 1, 0]);
  // A raised box is cut flat underneath: its cut's dark inside and stems
  // are drawn with its cut ends' (createCourseHedgeCutGeometry).
  if (join.drop === 0) {
    face([corner(-1, -1, low), corner(1, -1, low), corner(1, 1, low), corner(-1, 1, low)], [0, -1, 0]);
  }
  return geometry;
}

/**
 * A cut end's frame about its box's centre: a point at a depth behind the
 * cut, a height, and a place across it; the cut's outward normal; the top
 * of the cut (its other box's foot); and its half-width at a height, kept
 * in from the clipped faces.
 */
function getHedgeCut(half: Vec3, lean: number, join: CourseHedgeJoin, end: 0 | 1 | 2 | 3) {
  const axis = end < 2 ? 0 : 2;
  const other = 2 - axis;
  const sign = end % 2 ? -1 : 1;
  const low = -half[1];
  const top = low + join.ends[end]!;
  const width = (y: number) => half[other] - lean * ((y + half[1] + join.drop) / join.height) - HEDGE_CUT_INSET;
  const at = (depth: number, y: number, across: number): Vec3 => {
    const point: Vec3 = [0, y, 0];
    point[axis] = sign * (half[axis] - depth);
    point[other] = across;
    return point;
  };
  const out: Vec3 = [0, 0, 0];
  out[axis] = sign;
  return { at, axis, low, other, out, sign, top, width };
}

// Linear albedo of a cut privet stem's sawn end, a grayed cream-buff, and
// of its bark, a dark gray-brown.
const HEDGE_CUT_WOOD: Vec3 = [0.5, 0.43, 0.3];
const HEDGE_CUT_BARK: Vec3 = [0.06, 0.05, 0.035];
// Linear albedo of a tall hedge's dark inside behind the stems: its core's.
// A low hedge's core closes its cut itself, in its leaves.
const HEDGE_CUT_INSIDE: Vec3 = [0.017, 0.024, 0.009];

/**
 * The stems the shears cut through where a joined hedge shows its cut, in
 * world space, coloured per vertex in linear albedo: each a short length of
 * stem lying in the cut, from the dark inside to the cut, its bark at its
 * sides and its sawn wood, pale, flush with the cut, over the dark inside,
 * set back from the cut and out to near the faces. Most are thin; a few
 * are old stems thick enough to see from a kart a few metres off. Empty
 * for a course whose hedges meet no other.
 */
export const createCourseHedgeCutGeometry = (document: CourseDocument) => growCourseHedgeCutGeometry([document])!;

/** The same, for up to a given time: undefined until all are cut. The last two courses' are kept. */
export const growCourseHedgeCutGeometry = growLast(2, {
  grow: cutCourseHedges,
  key: (document: CourseDocument) => JSON.stringify(document.objects.filter(isCourseHedge)),
});

function* cutCourseHedges(document: CourseDocument): Parts<TreeMeshData> {
  const mesh: TreeMeshData = { colors: [], indices: [], normals: [], positions: [], uvs: [] };
  const hedges = document.objects.filter(isCourseHedge);
  const joins = getCourseHedgeJoins(hedges);
  const quad = (points: Vec3[], normal: Vec3, color: Vec3) => {
    const first = mesh.positions.length / 3;
    for (const point of points) {
      mesh.positions.push(...point);
      mesh.normals.push(...normal);
      mesh.uvs!.push(0, 0);
      mesh.colors!.push(...color, 1);
    }
    for (let index = 1; index < points.length - 1; index++) mesh.indices.push(first, first + index, first + index + 1);
  };
  for (const object of hedges) {
    const join = joins.get(object.id);
    if (!join) continue;
    yield;
    const size = object.visual.scale;
    const half: Vec3 = [size.x / 2, size.y / 2, size.z / 2];
    const { lean } = getHedgeForm({ ...size, y: join.height });
    const lowHedge = isLowCourseHedge(size, join);
    const origin: Vec3 = [object.transform.position.x, object.transform.position.y, object.transform.position.z];
    for (const end of [0, 1, 2, 3] as const) {
      const shows = join.ends[end];
      if (!shows) continue;
      const { at, other, out, low, top, width } = getHedgeCut(half, lean, join, end);
      const world = (point: Vec3): Vec3 => [point[0] + origin[0], point[1] + origin[1], point[2] + origin[2]];
      if (!lowHedge) {
        quad(
          [at(HEDGE_CUT_SETBACK, low, -width(low)), at(HEDGE_CUT_SETBACK, low, width(low)), at(HEDGE_CUT_SETBACK, top, width(top)), at(HEDGE_CUT_SETBACK, top, -width(top))].map(world),
          out,
          HEDGE_CUT_INSIDE,
        );
      }
      const random = createRandom(join.seed ^ (0x5bd1e995 + end));
      const area = shows * 2 * width(low);
      // About 45 thin stems to a square metre of cut, and four old ones.
      const thin = Math.round(45 * area);
      for (let index = 0; index < thin + 4; index++) {
        const old = index >= thin;
        const thick = old ? 0.02 + 0.012 * random() : 0.006 + 0.008 * random();
        // A stem cut along its length shows a long sliver; one cut across, a
        // short oval: privet stems rise and lean out, so most are long.
        const length = thick * (old ? 1.6 + 1.6 * random() : 2 + 5 * random());
        const tilt = (random() - 0.5) * 1.2;
        const y = low + thick + random() * Math.max(0, shows - 2 * thick - length * Math.cos(tilt));
        const room = width(y) - thick - 0.01;
        if (room <= 0) continue;
        const across = (random() * 2 - 1) * room;
        const tipY = Math.min(top - thick, y + Math.cos(tilt) * length);
        const tipAcross = Math.max(-room, Math.min(room, across + Math.sin(tilt) * length));
        const run: [number, number] = [tipAcross - across, tipY - y];
        const span = Math.hypot(run[0], run[1]) || 1;
        const side: [number, number] = [(run[1] / span) * (thick / 2), (-run[0] / span) * (thick / 2)];
        // Its outline: a sliver with blunt, cut ends.
        const outline: Array<[number, number]> = [
          [across - side[0] * 0.6, y - side[1] * 0.6 - (run[1] / span) * thick * 0.3],
          [across + side[0] * 0.6, y + side[1] * 0.6 - (run[1] / span) * thick * 0.3],
          [across + side[0], y + side[1]],
          [tipAcross + side[0], tipY + side[1]],
          [tipAcross + side[0] * 0.6, tipY + side[1] * 0.6 + (run[1] / span) * thick * 0.3],
          [tipAcross - side[0] * 0.6, tipY - side[1] * 0.6 + (run[1] / span) * thick * 0.3],
          [tipAcross - side[0], tipY - side[1]],
          [across - side[0], y - side[1]],
        ];
        const ring = (depth: number) => outline.map(([a, h]) => world(at(depth, h, a)));
        const front = ring(0.001);
        const back = ring(HEDGE_CUT_SETBACK);
        // The sawn wood, a little lighter or darker stem to stem.
        const tone = 0.85 + 0.3 * random();
        quad(front, out, HEDGE_CUT_WOOD.map((value) => value * tone) as Vec3);
        for (let corner = 0; corner < outline.length; corner++) {
          const next = (corner + 1) % outline.length;
          const [a0, h0] = outline[corner]!;
          const [a1, h1] = outline[next]!;
          const normal: Vec3 = [0, 0, 0];
          const length = Math.hypot(a1 - a0, h1 - h0) || 1;
          normal[other] = (h1 - h0) / length;
          normal[1] = -(a1 - a0) / length;
          quad([back[corner]!, front[corner]!, front[next]!, back[next]!], normal, HEDGE_CUT_BARK);
        }
      }
    }
    // A raised box's cut underside (the roof of a slot), seen from below:
    // the dark twigs inside, set back from the cut, the stems the shears
    // cut across showing their pale ends flush with it, and some twigs
    // lying along it.
    if (join.drop > 0) {
      const world = (point: Vec3): Vec3 => [point[0] + origin[0], point[1] + origin[1], point[2] + origin[2]];
      const low = -half[1];
      const reach = (axis: 0 | 2) => {
        const shows = join.ends[axis === 0 ? 0 : 2];
        return shows === null ? half[axis] - lean * (join.drop / join.height) - HEDGE_CUT_INSET : half[axis];
      };
      const [rx, rz] = [reach(0), reach(2)];
      const at = (depth: number, x: number, z: number): Vec3 => world([x, low + depth, z]);
      if (!lowHedge) {
        quad([at(HEDGE_CUT_SETBACK, -rx, -rz), at(HEDGE_CUT_SETBACK, rx, -rz), at(HEDGE_CUT_SETBACK, rx, rz), at(HEDGE_CUT_SETBACK, -rx, rz)], [0, -1, 0], HEDGE_CUT_INSIDE);
      }
      const random = createRandom(join.seed ^ 0x2c1b3c6d);
      const area = 4 * rx * rz;
      // Cut across: about 60 stem ends to a square metre, four of them old;
      // and about 25 twigs lying along the cut.
      const ends = Math.round(60 * area);
      const twigs = Math.round(25 * area);
      for (let index = 0; index < ends + 4 + twigs; index++) {
        const twig = index >= ends + 4;
        const thick = index >= ends && !twig ? 0.02 + 0.012 * random() : twig ? 0.004 + 0.004 * random() : 0.006 + 0.008 * random();
        const length = twig ? 0.06 + 0.12 * random() : thick * (1 + 1.5 * random() * random());
        const turn = random() * Math.PI;
        const run: [number, number] = [Math.cos(turn) * length, Math.sin(turn) * length];
        const roomX = rx - length - thick - 0.01;
        const roomZ = rz - length - thick - 0.01;
        if (roomX <= 0 || roomZ <= 0) continue;
        const x = (random() * 2 - 1) * roomX;
        const z = (random() * 2 - 1) * roomZ;
        const side: [number, number] = [(-run[1] / length) * (thick / 2), (run[0] / length) * (thick / 2)];
        // An outline about its length, from one end to the other.
        const outline: Array<[number, number]> = [
          [x - side[0], z - side[1]],
          [x + side[0], z + side[1]],
          [x + run[0] + side[0], z + run[1] + side[1]],
          [x + run[0] - side[0], z + run[1] - side[1]],
        ];
        const depth = twig ? 0.004 + 0.012 * random() : 0.001;
        const front = outline.map(([a, b]) => at(depth, a, b));
        const back = outline.map(([a, b]) => at(HEDGE_CUT_SETBACK, a, b));
        const tone = 0.85 + 0.3 * random();
        quad(front, [0, -1, 0], (twig ? HEDGE_CUT_BARK.map((value) => value * 1.6) : HEDGE_CUT_WOOD).map((value) => value * tone) as Vec3);
        for (let corner = 0; corner < 4; corner++) {
          const next = (corner + 1) % 4;
          const [a0, b0] = outline[corner]!;
          const [a1, b1] = outline[next]!;
          const length = Math.hypot(a1 - a0, b1 - b0) || 1;
          quad([back[corner]!, front[corner]!, front[next]!, back[next]!], [(b1 - b0) / length, 0, -(a1 - a0) / length], HEDGE_CUT_BARK);
        }
      }
    }
  }
  return mesh;
}

/**
 * Every hedge's boughs, in world space: most lying over its clipped faces
 * and top like shingles, at every depth of the outer 20 cm, and some
 * reaching out of them as the shoots grown since its last cut. Built once
 * per page for the last two courses asked for, at once if they are not yet
 * whole; callers read it and never change it.
 */
export function createCourseHedgeGeometry(document: CourseDocument) {
  return growCourseHedgeGeometry(document, Infinity)!;
}

/**
 * Builds more of a course's hedge boughs, for up to `budgetMs`, and
 * returns them once every bough is set: null until then. A race grows
 * them this way behind its loading screen, and home's warm-up before it.
 * The last two courses' hedges asked for keep their progress.
 */
export function growCourseHedgeGeometry(document: CourseDocument, budgetMs: number) {
  return growHedges([document], budgetMs) ?? null;
}

const growHedges = growLast(2, {
  *grow(document: CourseDocument) {
    const leaves: TreeMeshData = { colors: [], indices: [], normals: [], positions: [], uvs: [] };
    yield* buildCourseHedgeGeometry(document.objects.filter(isCourseHedge), leaves);
    return leaves;
  },
  key: (document) => JSON.stringify(document.objects.filter(isCourseHedge)),
});

// Pauses every few boughs; `leaves` is whole only once it returns.
function* buildCourseHedgeGeometry(
  hedges: CoursePrimitiveObject[],
  leaves: TreeMeshData,
) {
  let set = 0;
  const joins = getCourseHedgeJoins(hedges);
  for (const object of hedges) {
    const join = joins.get(object.id);
    const seed = hashString(object.id);
    const random = createRandom(seed);
    const size = object.visual.scale;
    const { drop, half, measure, normal, patch, reliefAt } = createHedgeSurface(size, join ? join.seed : seed, join);
    const { boughs: fit, lean } = getHedgeForm(join ? { ...size, y: join.height } : size);
    const low = isLowCourseHedge(size, join);
    const spraysPerBough = low ? 1 : HEDGE_SPRAYS_PER_BOUGH;
    const cardScale = low ? LOW_HEDGE_CARD : 1;
    // The ends cut flat where it meets another box: no boughs on them, and
    // none reaching past them.
    const cut = join ? join.ends.map((end) => end !== null) : [false, false, false, false];
    const anyCut = cut.some(Boolean);
    const shootReach = (low ? LOW_HEDGE_SHOOT : HEDGE_SHOOT) * fit;
    // Each face's outward normal and the two axes spanning it, in the order
    // getCourseHedgeSprayCounts counts them.
    const faces: Array<[Vec3, Vec3, Vec3]> = [
      [[1, 0, 0], [0, 0, 1], [0, 1, 0]],
      [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
      [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
      [[0, 0, -1], [1, 0, 0], [0, 1, 0]],
      [[0, 1, 0], [1, 0, 0], [0, 0, 1]],
    ];
    const first = leaves.positions.length;
    const counts = getCourseHedgeSprayCounts(size);
    for (const [face, [facing, u, v]] of faces.entries()) {
      if (cut[face]) continue;
      const extent = (axis: Vec3) =>
        2 * (axis[0] * half[0] + axis[1] * half[1] + axis[2] * half[2]);
      const boughs = Math.round((counts[face]! / spraysPerBough) * (low ? LOW_HEDGE_LAYERS : 1));
      // A raised box's, along its cut, three times as close.
      const course =
        low && facing[1] === 0
          ? Math.round(extent(u) / (drop > 0 ? LOW_HEDGE_FOOT_COURSE / 3 : LOW_HEDGE_FOOT_COURSE))
          : 0;
      // Each bough by a plain function, which the engine optimizes as a
      // generator's own body is not.
      const growBough = (index: number) => {
        // A place on the box's face, brought in to the clipped surface; a
        // foot course's a step along its foot, a little above it.
        const step = index - boughs;
        const across = random();
        const upward = random();
        let at = add(
          [facing[0] * half[0], facing[1] * half[1], facing[2] * half[2]],
          step < 0
            ? add(scale(u, (across - 0.5) * extent(u)), scale(v, (upward - 0.5) * extent(v)))
            : add(
                scale(u, ((step + 0.2 + 0.6 * across) / course - 0.5) * extent(u)),
                scale(v, -half[1] + 0.06 * upward),
              ),
        );
        // The face wanders slowly, so one reading serves the whole bough.
        const relief = reliefAt(at);
        const floor = -half[1] + relief.skirt;
        for (let step = 0; step < 3; step++) {
          at = add(at, scale(normal, -measure(at, relief)));
        }
        measure(at, relief);
        const out: Vec3 = [normal[0], normal[1], normal[2]];
        // A direction along the surface: any way on top, mostly upward on
        // a side, as privet grows, and downward at a side's foot, where the
        // lowest boughs hang their leaves to the ground.
        const turn = random() * Math.PI * 2;
        const top = Math.abs(out[1]) > 0.9;
        const reference: Vec3 = top ? [1, 0, 0] : [0, 1, 0];
        const right = normalize(cross(reference, out));
        const rise = cross(out, right);
        // A low raised box's lowest boughs hang too, their leaves down to its
        // cut, so that no bare band shows along its foot.
        const hangs = !top && (drop === 0 || low) && at[1] - floor < HEDGE_SKIRT * fit;
        // A raised box's foot course grows up from its cut underside, and
        // every other bough of it hangs a ragged fringe a little below it.
        const rooted = step >= 0 && drop > 0 && step % 2 === 0;
        const fringe = step >= 0 && drop > 0 && step % 2 === 1;
        const drip = fringe ? LOW_HEDGE_FRINGE * (0.3 + 0.7 * random()) : 0;
        const along = normalize(
          rooted
            ? add(scale(right, 0.4 * Math.cos(turn)), rise)
            : add(
                add(scale(right, Math.cos(turn)), scale(rise, Math.sin(turn))),
                scale(rise, top ? 0 : hangs || fringe ? -1.6 : 0.7),
              ),
        );
        const shoot = !hangs && !rooted && !fringe && random() < (low ? LOW_HEDGE_SHOOTS : HEDGE_SHOOTS);
        let card = cardScale * fit * (shoot ? 0.3 + 0.2 * random() : 0.5 + 0.3 * random());
        // A raised box's foot course is of smaller sprays, lying close along
        // its face, so that they stay at its foot.
        const close = step >= 0 && drop > 0;
        if (close) card *= 0.6;
        let up: Vec3;
        let foot: Vec3;
        if (shoot) {
          // A shoot, standing out of the face with its tip just past it.
          up = normalize(
            add(add(out, scale(along, 0.3 + 0.5 * random())), [0, 0.35, 0]),
          );
          foot = add(
            add(at, scale(out, shootReach * random())),
            scale(up, -card),
          );
        } else {
          // A shingle, tipped out of the face a little, at any depth.
          // A low hedge's stand further out, so they still show where its
          // face is seen at a slant.
          up = normalize(add(along, scale(out, close ? 0.1 : low ? 0.25 + 0.5 * random() : 0.1 + 0.3 * random())));
          const depth = fit * (close ? 0.01 + 0.04 * random() * random() : 0.02 + 0.16 * random() * random());
          foot = add(add(at, scale(out, -depth)), scale(up, rooted ? 0 : -card / 2));
        }
        const spin = random() * Math.PI * 2;
        const wide = normalize(
          cross(up, add(out, [Math.cos(spin) * 0.4, 0, Math.sin(spin) * 0.4])),
        );
        // Keep the whole card within the clipped face and above its skirt:
        // move it by its corner furthest out, and make it smaller if it
        // still does not fit. A hanging bough's tip may reach into the
        // ground, which hides it, so that its leaves meet the ground.
        for (let attempt = 0; attempt < 24; attempt++) {
          const rest = hangs
            ? drop > 0
              ? floor - LOW_HEDGE_FRINGE / 2
              : floor - HEDGE_SKIRT_DEPTH * card
            : floor - drip;
          let worst = 1e-4;
          let shift: Vec3 | undefined;
          for (let corner = 0; corner < 4; corner++) {
            const end = card * (corner >> 1);
            const side = (corner % 2 ? card : -card) / 2;
            const point: Vec3 = [
              foot[0] + up[0] * end + wide[0] * side,
              foot[1] + up[1] * end + wide[1] * side,
              foot[2] + up[2] * end + wide[2] * side,
            ];
            // Below the foot a bough keeps inside the face, so that it
            // never trails down the side of a planter the hedge stands in.
            const over =
              measure(point, relief) - (point[1] < floor ? -HEDGE_SKIRT_INSET : shootReach);
            if (over > worst) {
              worst = over;
              shift = scale(normal, -worst);
            }
            if (rest - point[1] > worst) {
              worst = rest - point[1];
              shift = [0, worst, 0];
            }
            for (let end = 0; end < 4 && anyCut; end++) {
              if (!cut[end]) continue;
              const axis = end < 2 ? 0 : 2;
              const sign = end % 2 ? -1 : 1;
              // It keeps behind a cut that shows; where the hedge runs on
              // it may reach a little into the joint.
              const runsOn = point[1] + half[1] >= join!.ends[end]! + 0.02;
              const past = sign * point[axis] - half[axis] - (runsOn ? HEDGE_JOIN_REACH : 0);
              if (past > worst) {
                worst = past;
                shift = [0, 0, 0];
                shift[axis] = -sign * past;
              }
            }
          }
          if (!shift) break;
          foot = add(foot, shift);
          if (attempt % 3 === 2) card *= 0.8;
        }
        const flat = normalize(cross(wide, up));
        const front = scale(
          flat,
          flat[0] * out[0] + flat[1] * out[1] + flat[2] * out[2] < 0 ? -1 : 1,
        );
        const vary = low ? 0.75 + 0.45 * random() : 0.9 + 0.2 * random();
        const inside = low ? 0.3 : 0.5;
        const hue: Vec3 = [0.94 + 0.12 * random(), 1, 0.9 + 0.2 * random()];
        // A low hedge's sprays face every way, more of them up the higher
        // they grow: some along its shoulder catch a sun behind it, and in
        // shade each takes a little more or less of the sky than the next.
        const tilt: Vec3 = low
          ? (() => {
              const heading = random() * Math.PI * 2;
              const lift = random() * smooth(0.3, 1, (at[1] + half[1] + drop) / (join ? join.height : size.y));
              return [0.3 * Math.cos(heading), 0.3 * (random() - 0.5) + 0.6 * lift, 0.3 * Math.sin(heading)];
            })()
          : [0, 0, 0];
        // A low hedge's many small boughs read the surface once, at their
        // middle, and take each corner's depth from it along its normal.
        const centre = low ? add(foot, scale(up, card / 2)) : foot;
        const middle = low ? measure(centre, relief) : 0;
        const surface: Vec3 = [normal[0], normal[1], normal[2]];
        const lowNormal = low
          ? normalize(add(add(add(scale(surface, 0.65), scale(front, 0.35)), tilt), [0, HEDGE_SKYWARD, 0]))
          : surface;
        const lowPatch = low ? 0.86 + 0.24 * patch(centre) : 0;
        addLeafCard(
          leaves,
          foot,
          up,
          wide,
          card,
          Math.floor(random() * 4),
          low
            ? (point) => {
                const distance =
                  middle +
                  (point[0] - centre[0]) * surface[0] +
                  (point[1] - centre[1]) * surface[1] +
                  (point[2] - centre[2]) * surface[2];
                const shade =
                  (inside + (1 - inside) * smooth(-0.2 * fit, 0.02, distance)) *
                  (0.78 + 0.22 * smooth(0, 1.6, point[1] + half[1] + drop)) *
                  lowPatch *
                  vary;
                return {
                  normal: lowNormal,
                  occlusion: [HEDGE_TINT[0] * hue[0] * shade, HEDGE_TINT[1] * hue[1] * shade, HEDGE_TINT[2] * hue[2] * shade],
                };
              }
            : (point) => {
            const distance = measure(point, relief);
            // Light reaches the face, less so its foot, and little inside.
            const shade =
              (inside + (1 - inside) * smooth(-0.2 * fit, 0.02, distance)) *
              (0.78 + 0.22 * smooth(0, 1.6, point[1] + half[1] + drop)) *
              (0.86 + 0.24 * patch(point)) *
              vary;
            return {
              normal: normalize(
                add(add(add(scale(normal, 0.65), scale(front, 0.35)), tilt), [0, HEDGE_SKYWARD, 0]),
              ),
              occlusion: HEDGE_TINT.map(
                (value, axis) => value * hue[axis]! * shade,
              ) as Vec3,
            };
          },
        );
      };
      for (let index = 0; index < boughs + course; index++) {
        growBough(index);
        if (++set % HEDGE_BOUGHS_PER_STEP === 0) yield;
      }
    }
    // The rest by a plain function too.
    const finish = () => {
      // A low raised box's cut underside grows a short ragged fringe: small
      // sprays lying under the cut, their tips dropping a few centimetres
      // below it (LOW_HEDGE_FRINGE), the rest of their leaves at the cut.
      if (low && drop > 0) {
        const under = createRandom(seed ^ 0x51ab3c27);
        const rim = lean * (drop / (join ? join.height : size.y)) + 0.05;
        const span: [number, number] = [half[0], half[2] - rim];
        const count = Math.round(LOW_HEDGE_UNDER * 4 * span[0] * span[1]);
        for (let index = 0; index < count && span[1] > 0; index++) {
          const card = LOW_HEDGE_CARD * fit * (0.25 + 0.15 * under());
          const turn = under() * Math.PI * 2;
          const droop = (0.02 + LOW_HEDGE_FRINGE * under()) / card;
          const up = normalize([Math.cos(turn), -droop, Math.sin(turn)]);
          const wide = normalize(cross(up, [0, -1, 0]));
          // Its whole card under the cut and between its ends.
          const room = (axis: 0 | 2) =>
            Math.max(0, span[axis === 0 ? 0 : 1] - (Math.abs(up[axis]) + Math.abs(wide[axis]) / 2) * card);
          const foot: Vec3 = [
            (under() * 2 - 1) * room(0) - (up[0] * card) / 2,
            -half[1] + 0.015,
            (under() * 2 - 1) * room(2) - (up[2] * card) / 2,
          ];
          const outward = foot[2] < 0 ? -1 : 1;
          const tone = 0.45 * (0.8 + 0.4 * under());
          addLeafCard(leaves, foot, up, wide, card, Math.floor(under() * 4), () => ({
            normal: normalize([0, HEDGE_SKYWARD - 0.5, outward * 0.9]),
            occlusion: HEDGE_TINT.map((value) => value * tone) as Vec3,
          }));
        }
      }
      // A low hedge's cut end (a slot's side) is leafy too: smaller sprays
      // than its faces', thinner, standing a few centimetres proud of the cut
      // (LOW_HEDGE_CUT_PROUD), the cut stems showing between them.
      if (low && join) {
        const sides = createRandom(seed ^ 0x3d9e71b5);
        for (const [end, shows] of join.ends.entries()) {
          if (shows === null || shows <= 0) continue;
          const axis = end < 2 ? 0 : 2;
          const other = 2 - axis;
          const sign = end % 2 ? -1 : 1;
          const out: Vec3 = [0, 0, 0];
          out[axis] = sign;
          const floor = -half[1];
          const reach = (y: number) => half[other] - lean * ((y + half[1] + drop) / join.height) - 0.04;
          const count = Math.round(LOW_HEDGE_CUT_SPRAYS * shows * 2 * reach(floor + shows / 2));
          for (let index = 0; index < count; index++) {
            let card = LOW_HEDGE_CARD * fit * (0.25 + 0.15 * sides());
            const sideways: Vec3 = [0, 0, 0];
            sideways[other] = (sides() - 0.5) * 0.8;
            // Some hang, their leaves down to the ground at the cut's foot.
            const hangs = sides() < 0.3;
            const up = normalize(add(add([0, hangs ? -0.8 : 0.8, 0], scale(out, 0.2 + 0.3 * sides())), sideways));
            const spin = sides() * Math.PI * 2;
            const wide = normalize(cross(up, add(out, [Math.cos(spin) * 0.4, 0, Math.sin(spin) * 0.4])));
            const y = floor - 0.02 + sides() * Math.max(0, shows - 0.02) * (hangs ? 0.5 : 1);
            let foot: Vec3 = [0, y - card * (hangs ? -0.6 : 0.3), 0];
            foot[axis] = sign * (half[axis] - (0.005 + 0.03 * sides()));
            foot[other] = (sides() * 2 - 1) * reach(y) * 0.85;
            // Kept to the cut's face, a few centimetres proud of it at most,
            // and between the ground and the box over the slot.
            for (let attempt = 0; attempt < 9; attempt++) {
              let worst = 1e-4;
              let shift: Vec3 | undefined;
              for (let corner = 0; corner < 4; corner++) {
                const end = card * (corner >> 1);
                const side = (corner % 2 ? card : -card) / 2;
                const point = add(add(foot, scale(up, end)), scale(wide, side));
                const past = sign * point[axis] - half[axis] - LOW_HEDGE_CUT_PROUD;
                if (past > worst) {
                  worst = past;
                  shift = scale(out, -past);
                }
                const wider = Math.abs(point[other]) - reach(point[1]) - 0.02;
                if (wider > worst) {
                  worst = wider;
                  shift = [0, 0, 0];
                  shift[other] = -Math.sign(point[other]) * wider;
                }
                // Their feet may go into the ground, which hides them, so
              // that leaves meet the ground all along the cut.
              for (const beyond of [floor - 0.08 - point[1], point[1] - (floor + shows + 0.06)]) {
                  if (beyond <= worst) continue;
                  worst = beyond;
                  shift = [0, point[1] < floor ? beyond : -beyond, 0];
                }
              }
              if (!shift) break;
              foot = add(foot, shift);
              if (attempt % 3 === 2) card *= 0.8;
            }
            const tone = (0.7 + 0.3 * sides()) * (0.75 + 0.45 * sides());
            const hue: Vec3 = [0.94 + 0.12 * sides(), 1, 0.9 + 0.2 * sides()];
            addLeafCard(leaves, foot, up, wide, card, Math.floor(sides() * 4), () => ({
              normal: normalize(add(scale(out, 0.8), [0, HEDGE_SKYWARD, 0])),
              occlusion: HEDGE_TINT.map((value, k) => value * hue[k]! * tone) as Vec3,
            }));
          }
        }
      }
      // From the hedge's own frame, about its box's centre, to the world.
      const { position, rotation } = object.transform;
      const turned = (local: Vec3): Vec3 => {
        const world = rotateCourseDirection(
          { x: local[0], y: local[1], z: local[2] },
          { x: 0, y: 0, z: 0 },
          rotation,
        );
        return [world.x, world.y, world.z];
      };
      // The box's axes in the world: a point or normal is a sum of them.
      const axes = [turned([1, 0, 0]), turned([0, 1, 0]), turned([0, 0, 1])];
      const origin = [position.x, position.y, position.z];
      for (const [values, offset] of [
        [leaves.positions, origin],
        [leaves.normals, [0, 0, 0]],
      ] as const) {
        for (let index = first; index < values.length; index += 3) {
          const x = values[index]!;
          const y = values[index + 1]!;
          const z = values[index + 2]!;
          for (let axis = 0; axis < 3; axis++) {
            values[index + axis] =
              x * axes[0]![axis]! + y * axes[1]![axis]! + z * axes[2]![axis]! + offset[axis]!;
          }
        }
      }
    };
    finish();
  }
}

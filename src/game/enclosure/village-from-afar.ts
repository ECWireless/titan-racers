import {
  BUNDLED_COURSE_DOCUMENTS,
  type CourseDocument,
  isCoursePrimitiveObject,
} from "../course/course-document";
import { planCottage } from "../course/course-building-kit-cottage";
import { HOUSE_ROW_PITCH_TAN, KIT_TAR, linear } from "../course/course-building-kit-geometry";
import { COURSE_ASPHALT_COLOR, COURSE_LAWN_COLOR } from "../course/course-visual-policy";
import { type CourseSite, getOtherCourseSite, getValleyPlace } from "./course-sites";
import { hash, ORCHARD } from "./habitat-land";
import { getEnclosureLight } from "./habitat-light";
import { getEnclosureFrame } from "./island-three";
import { getVillageLane } from "./village-orchard";
import type { Parts } from "../runtime/keep-last";

// A village seen by day from the valley's other course, 1.2 km and more
// away: its houses as plain blocks in the view's own drawing of buildings,
// and its streets, greens, and trees painted on its ground. All of it is
// read from the village's own course, so it stands where its race has it.
// At dusk the village is dark ground and street lamps instead
// (distant-lights.ts), as Falls View Park's own races have it.

/** The site's course as its bundled seed has it (COURSE_SITES are pinned to it), or null. */
export function getSiteDocument({ courseId }: CourseSite): CourseDocument | null {
  return Object.values(BUNDLED_COURSE_DOCUMENTS).find((document) => document.courseId === courseId) ?? null;
}

/** The village a course sees across its valley by day, or null. */
export function getVillageByDay(course: CourseSite) {
  const other = getOtherCourseSite(course);
  return other && getVillageLane(other.enclosure) && getEnclosureLight(course.enclosure).lampsOn <= 0 ? other : null;
}

const HOUSES = ["house-row", "arch-house", "cottage", "open-cottage"];
const FLAT_ROOFED = ["workshop", "hall"];
// The view's slate, its rendered walls' brightness here (pale washes, about
// twice the towns'), a hall's shade under its open roof, and slate again as
// that brightness, for a pitched roof's sides.
const SLATE = 2;
const WALLS = 2.1;
const OPEN = 0.7;
const SLATE_SIDES = 0.26;
/** A pitched roof is drawn in steps about this high. */
const ROOF_STEP = 1.8;

const primitivesOf = (document: CourseDocument) => document.objects.filter(isCoursePrimitiveObject);
type Placed = ReturnType<typeof primitivesOf>[number];

/** A thing's own x and z directions, turned about up as it is. */
function directionsOf({ transform }: Placed) {
  const turn = (transform.rotation.y * Math.PI) / 180;
  return { x: { x: Math.cos(turn), z: -Math.sin(turn) }, z: { x: Math.sin(turn), z: Math.cos(turn) } };
}

/** Its houses, workshops, and hall, as `growBuildingInstances` gives a town's. */
export function createVillageHouses(site: CourseSite) {
  const document = getSiteDocument(site);
  const blocks: number[] = [];
  if (!document) return new Float32Array(blocks);
  const { sunward, spinward } = getEnclosureFrame(site.enclosure);
  const { across, axial } = getValleyPlace(site.enclosure);
  const lift = site.enclosure.placement.height ?? 0;
  for (const object of primitivesOf(document)) {
    const kit = object.kit ?? "";
    const pitched = HOUSES.includes(kit);
    if (!pitched && !FLAT_ROOFED.includes(kit)) continue;
    const { position } = object.transform;
    const { scale } = object.visual;
    const top = position.y + scale.y / 2 + lift;
    const own = directionsOf(object);
    const seed = hash(position.x, position.z);
    // The view's blocks stand square to the valley. One turned off that is
    // drawn as a line of square ones instead.
    const along = own.x.x * sunward.x + own.x.z * sunward.z;
    const isSquare = Math.min(Math.abs(along), 1 - Math.abs(along)) < 0.02;
    const count = isSquare ? 1 : Math.max(1, Math.round(scale.x / scale.z));
    const block = (height: number, depth: number, brightness: number) => {
      for (let i = 0; i < count; i++) {
        const from = ((i + 0.5) / count - 0.5) * scale.x;
        const x = position.x + own.x.x * from;
        const z = position.z + own.x.z * from;
        const halves = [scale.x / count / 2, depth / 2] as const;
        const [a, s] = isSquare && Math.abs(along) < 0.5 ? [halves[1], halves[0]] : halves;
        blocks.push(axial + x * sunward.x + z * sunward.z, across + x * spinward.x + z * spinward.z, height, seed, a, s, SLATE, brightness);
      }
    };
    block(top, scale.z, kit === "hall" ? OPEN : WALLS * (0.9 + 0.2 * seed));
    if (!pitched) continue;
    // Its ridge runs along its front.
    const tan = kit === "cottage" || kit === "open-cottage"
      ? Math.tan((planCottage(kit, scale, object.id).pitch * Math.PI) / 180)
      : HOUSE_ROW_PITCH_TAN;
    const rise = (scale.z / 2) * tan;
    const steps = Math.max(1, Math.round(rise / ROOF_STEP));
    for (let step = 0; step < steps; step++) {
      block(top + (rise * (step + 1)) / steps, scale.z * (1 - (step + 0.5) / steps), SLATE_SIDES);
    }
  }
  return new Float32Array(blocks);
}

// Its ground's colors from afar, linear: the finishes' own.
const PAINT: Partial<Record<Placed["visual"]["material"], readonly number[]>> = {
  asphalt: COURSE_ASPHALT_COLOR.map((value) => value ** 2.2),
  brick: linear("#8e6e64"),
  concrete: linear("#8e8d88"),
  earth: linear("#8a7d6e"),
  flagstone: linear("#a59d8c"),
  lawn: linear(COURSE_LAWN_COLOR),
  obstacleBlock: linear("#8a8a87"),
};
/** How many things are painted at a time. */
const THINGS_A_PART = 20;
/** Too small a thing to paint, in square meters. */
const LEAST_PAINTED = 4;
/** The painting's size, about a meter a pixel of a village's footprint. */
export const VILLAGE_PAINT_SIZE = { height: 128, width: 256 } as const;

/**
 * Its ground inside its footprint seen from above, as sRGB pixels, x along
 * a row and z down them: its streets and yards, roofs, and trees' crowns
 * over its orchard's grass, with how much of the grass each covers in alpha;
 * a few things a part.
 */
export function* growVillageGround(site: CourseSite): Parts<Uint8Array> {
  const { height, width } = VILLAGE_PAINT_SIZE;
  const pixels = new Uint8Array(width * height * 4);
  const encode = (value: number) => Math.round(255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055));
  const grass = ORCHARD.grass.map(encode);
  for (let i = 0; i < pixels.length; i += 4) pixels.set(grass, i);
  const document = getSiteDocument(site);
  const footprint = site.enclosure.clearing?.footprint;
  if (!document || !footprint) return pixels;
  const { max, min } = footprint;
  const step = { x: (max.x - min.x) / width, z: (max.z - min.z) / height };
  const paint = (object: Placed, color: readonly number[], round = false) => {
    const painted = [...color.map(encode), 255];
    const { position } = object.transform;
    const own = directionsOf(object);
    const half = { x: object.visual.scale.x / 2, z: object.visual.scale.z / 2 };
    const reach = Math.hypot(half.x, half.z);
    const range = (at: number, from: number, size: number, count: number) =>
      [Math.max(0, Math.floor((at - reach - from) / size)), Math.min(count - 1, Math.ceil((at + reach - from) / size))] as const;
    const [left, right] = range(position.x, min.x, step.x, width);
    const [near, far] = range(position.z, min.z, step.z, height);
    for (let row = near; row <= far; row++) {
      for (let column = left; column <= right; column++) {
        const x = min.x + (column + 0.5) * step.x - position.x;
        const z = min.z + (row + 0.5) * step.z - position.z;
        const u = (x * own.x.x + z * own.x.z) / half.x;
        const v = (x * own.z.x + z * own.z.z) / half.z;
        if (round ? u * u + v * v <= 1 : Math.abs(u) <= 1 && Math.abs(v) <= 1) pixels.set(painted, (row * width + column) * 4);
      }
    }
  };
  yield;
  const objects = primitivesOf(document);
  const isGround = ({ category, transform, visual }: Placed) =>
    (category === "surface" || category === "marker") && visual.shape === "box" && visual.scale.x * visual.scale.z >= LEAST_PAINTED && transform.position.y + visual.scale.y / 2 < 0.2;
  // As they lie: ground, then what is laid on it.
  const ground = objects.filter(isGround);
  const trees = objects.filter(({ park }) => park?.endsWith("-tree"));
  const roofs = objects.filter(({ kit }) => kit && [...HOUSES, ...FLAT_ROOFED].includes(kit));
  const layers = [
    ...["surface", "marker"].map((layer) => ({ things: ground.filter(({ category }) => category === layer) })),
    { color: ORCHARD.crown, round: true, things: trees },
    { color: KIT_TAR, things: roofs },
  ] as Array<{ color?: readonly number[]; round?: boolean; things: Placed[] }>;
  let done = 0;
  for (const { color, round, things } of layers) {
    for (const object of things) {
      const shown = color ?? PAINT[object.visual.material];
      if (shown) paint(object, shown, round);
      if (++done % THINGS_A_PART === 0) yield;
    }
  }
  return pixels;
}

import { CLEARING_RADIUS, ORCHARD_LANE_WIDTH } from "../enclosure/habitat-land";
import {
  add,
  cross,
  dot,
  getEnclosureFrame,
  scaled,
  type Vector3,
} from "../enclosure/island-three";
import { getVillageLane } from "../enclosure/village-orchard";
import { growLast } from "../runtime/keep-last";
import type { CourseDocument } from "./course-document";
import { hasRiverRoad, RIVER_ROAD_GATEWAY } from "./course-river-road-plan";

/**
 * The habitat floor around a course in its clearing, out to the clearing's
 * edge, cut into flat pieces: strips across the curve at most `stripWidth`
 * wide (their chords sag at most 3.1 mm from the floor), cut along the axis
 * into pieces at most `pieceLength` long (long drivable pieces jitter wheel
 * contacts), each a slab `depth` deep. The mesh is the slabs' tops; at the
 * edge the slabs run a little past it, under ground the fence closes off.
 */
export const COURSE_CLEARING_GROUND = {
  depth: 0.5,
  pieceLength: 20,
  stripWidth: 10,
} as const;

/** The clearing is mown lawn, as the park's own ground is. */
export const COURSE_CLEARING_SURFACE = {
  friction: 0.7,
  restitution: 0,
  surfaceMaterial: { id: "surface.lawn-grass", version: 1 },
} as const;

/**
 * A village's grass inside its footprint, where it is not built on or
 * paved: kept short, as the village's own lawns are, and driven as they
 * are.
 */
export const COURSE_VILLAGE_GRASS_SURFACE = {
  friction: 0.7,
  restitution: 0,
  surfaceMaterial: { id: "surface.short-grass", version: 1 },
} as const;

/**
 * A village's lane, from its footprint's edge out through the gate to the
 * clearing's edge, is asphalt, driven as the village's own Market Lane is.
 */
export const COURSE_CLEARING_LANE_SURFACE = {
  friction: 0.7,
  restitution: 0,
  surfaceMaterial: { id: "surface.standard-course", version: 1 },
} as const;

/**
 * What a clearing slab is driven on: inside a village's footprint its short
 * grass (COURSE_VILLAGE_GRASS_SURFACE), under its lane asphalt
 * (COURSE_CLEARING_LANE_SURFACE), elsewhere the clearing's lawn.
 */
export function getCourseClearingPieceSurface(piece: { inFootprint?: true; lane?: true }) {
  return piece.inFootprint ? COURSE_VILLAGE_GRASS_SURFACE : piece.lane ? COURSE_CLEARING_LANE_SURFACE : COURSE_CLEARING_SURFACE;
}

/**
 * How far a village's grass lies below its paving (y = 0), inside the
 * footprint and at its edge: paving always draws over it and always meets
 * a wheel first. Under a kart's wheel the step is nothing.
 */
export const COURSE_VILLAGE_GRASS_SINK = 0.005;

/**
 * A village's grass inside its footprint is cut into cells about this big
 * (metres, along the axis and across it); a cell wholly under the course's
 * own level ground is left out, and runs of cells along the axis share a
 * slab at most `COURSE_CLEARING_GROUND.pieceLength` long.
 */
const FOOTPRINT_CELL = 5;

/** A slab of ground: its centre, half-extents, and local axes. */
type CourseClearingPiece = {
  center: Vector3;
  forward: Vector3;
  halfExtents: Vector3;
  /** A village's grass inside its footprint: short grass (COURSE_VILLAGE_GRASS_SURFACE). */
  inFootprint?: true;
  /** Under a village's lane, outside its footprint: asphalt (COURSE_CLEARING_LANE_SURFACE). */
  lane?: true;
  right: Vector3;
  up: Vector3;
};

const sub = (a: Vector3, b: Vector3) => add(a, b, -1);
const length = (a: Vector3) => Math.hypot(a.x, a.y, a.z);

/**
 * Even steps from `from` to `to`, at most `step` apart, that also stop at
 * each of `stops` between them.
 */
function breaks(from: number, to: number, step: number, stops: number[]) {
  const fixed = [from, ...stops.filter((stop) => stop > from && stop < to), to]
    .sort((a, b) => a - b);
  return fixed.flatMap((start, index) => {
    if (index === fixed.length - 1) return [start];
    const end = fixed[index + 1]!;
    const count = Math.ceil((end - start) / step - 1e-9);
    return Array.from({ length: count }, (_, k) => start + ((end - start) * k) / count);
  });
}

/**
 * The habitat floor in clearing coordinates (a, s): metres along the axis,
 * sunward, and around the floor, spinward, from the clearing's centre at
 * the placement; and the floor's up there, toward the axis.
 */
export function getClearingFloor(enclosure: CourseDocument["enclosure"]) {
  const frame = getEnclosureFrame(enclosure);
  const { radius } = frame.definition;
  const { axial, azimuth } = enclosure.placement;
  const floor = (a: number, s: number) =>
    frame.point(axial + a, azimuth + ((s / radius) * 180) / Math.PI, radius);
  const up = (a: number, s: number) => {
    const toAxis = sub(frame.point(axial + a, azimuth, 0), floor(a, s));
    return scaled(toAxis, 1 / length(toAxis));
  };
  return { floor, frame, radius, up };
}

/** A clearing point's UV in an image laid square over the whole clearing. */
export function getClearingUv(a: number, s: number): [number, number] {
  return [0.5 + a / (2 * CLEARING_RADIUS), 0.5 - s / (2 * CLEARING_RADIUS)];
}

/**
 * A village's verge: its grass graded from the course's level at the
 * footprint's edge to the habitat floor's own curve `width` metres out, as
 * people who built the village would have graded it, cut into `pieces`
 * across (their chords sag at most about 3.4 mm off the grade), and in its
 * east and west verges, whose grade twists along the edge with the floor's
 * height there, into strips at most `eastWest` long.
 */
export const COURSE_CLEARING_VERGE = { eastWest: 5, pieces: 10, width: 8 } as const;

/**
 * The ground of a course's clearing, in clearing coordinates: the habitat
 * floor, except round a village, whose verge lifts or lowers it straight up
 * or down to just below the course's level (y = -COURSE_VILLAGE_GRASS_SINK)
 * at the footprint's edge, easing smoothly to nothing
 * `COURSE_CLEARING_VERGE.width` out (no crease at either end; corners
 * rounded by distance to the footprint), and holds it there over the
 * footprint. A park's ground is its floor, unchanged. `normal` is the
 * ground's up, toward the axis.
 */
export function getClearingGround(enclosure: CourseDocument["enclosure"]) {
  const { floor } = getClearingFloor(enclosure);
  const footprint = enclosure.clearing?.setting === "village" ? getClearingFootprint(enclosure) : null;
  const lift = (a: number, s: number) => {
    if (!footprint) return 0;
    const edgeA = Math.min(Math.max(a, footprint.a[0]), footprint.a[1]);
    const edgeS = Math.min(Math.max(s, footprint.s[0]), footprint.s[1]);
    const t = Math.hypot(a - edgeA, s - edgeS) / COURSE_CLEARING_VERGE.width;
    if (t >= 1) return 0;
    return (-floor(edgeA, edgeS).y - COURSE_VILLAGE_GRASS_SINK) * (1 - t * t * (3 - 2 * t));
  };
  const ground = (a: number, s: number): Vector3 => {
    const point = floor(a, s);
    const by = lift(a, s);
    return by === 0 ? point : { ...point, y: point.y + by };
  };
  const normal = (a: number, s: number) => {
    const e = 0.01;
    const da = sub(ground(a + e, s), ground(a - e, s));
    const ds = sub(ground(a, s + e), ground(a, s - e));
    const up = cross(ds, da);
    return scaled(up, (up.y < 0 ? -1 : 1) / length(up));
  };
  return { ground, lift, normal };
}

/** A clearing's footprint in clearing coordinates. */
export function getClearingFootprint(enclosure: CourseDocument["enclosure"]) {
  if (!enclosure.clearing) return null;
  const { frame, radius } = getClearingFloor(enclosure);
  const { max, min } = enclosure.clearing.footprint;
  const corners = [min.x, max.x].flatMap((x) => [min.z, max.z].map((z) => ({ x, y: 0, z })));
  const a = corners.map((corner) => dot(corner, frame.sunward));
  const s = corners.map((corner) => radius * Math.asin(dot(corner, frame.spinward) / radius));
  return { a: [Math.min(...a), Math.max(...a)], s: [Math.min(...s), Math.max(...s)] } as const;
}

/**
 * A village's lane, in clearing coordinates: from the point on its
 * footprint's edge it leaves at, straight out square to that edge, through
 * the fence at its gate, and on to the valley road. `toFence` and `toEdge`
 * are how far along it the fence and the clearing's edge stand. Null for a
 * clearing without one.
 */
export function getCourseClearingLane(enclosure: CourseDocument["enclosure"]) {
  const lane = getVillageLane(enclosure);
  if (!lane) return null;
  const { direction, start } = lane;
  // Where |start + t·direction| reaches a radius, ahead.
  const reach = (to: number) => {
    const b = start.a * direction.a + start.s * direction.s;
    const c = start.a * start.a + start.s * start.s - to * to;
    return -b + Math.sqrt(b * b - c);
  };
  const at = (t: number) => ({ a: start.a + direction.a * t, s: start.s + direction.s * t });
  return {
    at,
    direction,
    start,
    toEdge: reach(CLEARING_RADIUS),
    toFence: reach(COURSE_CLEARING_FENCE.radius),
    width: ORCHARD_LANE_WIDTH,
  };
}

/**
 * The field gate where a village's lane passes its fence: a pair of cedar
 * lath hurdle gates, of the market hall's wicket gates' make, closed, 3.66 m
 * wide between square posts 3.9 m apart, the bottom lath a few centimetres
 * off the lane so it plainly bars a kart's way. Each leaf is two stiles,
 * `stile` metres across the leaf by through it, and five laths and a brace,
 * each `lath` tall by thick.
 */
export const COURSE_CLEARING_GATE = {
  bottom: 0.04,
  lath: [0.055, 0.012],
  post: 0.2,
  postHeight: 1.4,
  postSpacing: 3.9,
  stile: [0.045, 0.035],
  top: 1.18,
} as const;

/**
 * The field gate hung as doors, as a course's document may place them (from
 * Longeron Crossing's PR 8.9 revision): a pair of cedar lath half gates
 * (door.field-gate), each leaf the door of its `id`, hung on its own post
 * (`side`: -1 the post toward -x, west; 1 toward +x, east, the falls), the
 * two meeting `gap` apart on the lane's centre line. Each swings both ways
 * to a stop at `stop` degrees, lying along its own side of the lane. They
 * are hung to fall open, as old field gates are: each hinge line leans
 * `lean` degrees from plumb, its top away from its leaf's meeting end, so
 * shut is the leaf's high point and, once its latch gives, it swings on
 * open by its own weight and rests on its stop. Open square, a meeting end
 * has dropped 1.8 m × sin(lean), about 16 mm, so the leaves hang `rise`
 * metres higher than the drawn shut gate's and keep clear of the lane
 * through their whole swing. Each leaf's solid is `thickness` deep, as thin
 * as a solid may be, centred on its laths, which it swings either way.
 */
export const COURSE_CLEARING_GATE_DOOR = {
  gap: 0.03,
  leaves: [
    { id: "orchard-gate-west", side: -1 },
    { id: "orchard-gate-east", side: 1 },
  ],
  lean: 0.5,
  rise: 0.01,
  stop: 90,
  thickness: 0.1,
  type: { id: "door.field-gate", version: 1 },
} as const;

/** Whether `id` is one of a clearing's gate leaves hung as doors. */
export function isCourseClearingGateDoor(id: string) {
  return COURSE_CLEARING_GATE_DOOR.leaves.some((leaf) => leaf.id === id);
}

/** Whether a course's objects hang its clearing's gate as doors: both leaves. */
export function hasCourseClearingGateDoor(objects: readonly Pick<CourseDocument["objects"][number], "door" | "id">[] | undefined) {
  return COURSE_CLEARING_GATE_DOOR.leaves.every(
    (leaf) =>
      objects?.some((object) => object.id === leaf.id && object.door?.type.id === COURSE_CLEARING_GATE_DOOR.type.id) ?? false,
  );
}

/**
 * Where a village's lane passes its fence, in clearing coordinates (a, s):
 * the gate's `middle`, where the lane's centre line crosses the fence's
 * circle; `out`, along the lane away from the village; `across`, square
 * across the lane to its left looking out (toward the falls, +x, at
 * Longeron Crossing); and its two posts' middles, the `hinge` post to the
 * left and the `latch` post to the right, `postSpacing` apart. A grower
 * hangs a gate square across the lane and brings the fence to it. Null for
 * a clearing without a lane.
 */
function getGateLayout(enclosure: CourseDocument["enclosure"]) {
  const lane = getCourseClearingLane(enclosure);
  if (!lane) return null;
  const middle = lane.at(lane.toFence);
  const out = lane.direction;
  const across = { a: -out.s, s: out.a };
  const half = COURSE_CLEARING_GATE.postSpacing / 2;
  const post = (sign: number) => ({ a: middle.a + across.a * half * sign, s: middle.s + across.s * half * sign });
  const { post: size, postSpacing: spacing } = COURSE_CLEARING_GATE;
  return { across, hinge: post(1), latch: post(-1), middle, out, reach: spacing / 2 + size / 2 + COURSE_CLEARING_FENCE.gateClear };
}

/**
 * The gateway the river road leaves Falls View Park's clearing by, in the
 * same shape as a village's gate, with no gate in it (RIVER_ROAD_GATEWAY).
 * Null for any other clearing, and while the road is closed. The plan's x
 * runs against the clearing's `a`.
 */
function getGatewayLayout(enclosure: CourseDocument["enclosure"]) {
  if (!hasRiverRoad(enclosure)) return null;
  const g = RIVER_ROAD_GATEWAY;
  const middle = { a: -g.middle[0], s: g.middle[1] };
  const out = { a: -g.out[0], s: g.out[1] };
  const across = { a: -out.s, s: out.a };
  const post = (sign: number) => ({ a: middle.a + (across.a * g.spacing * sign) / 2, s: middle.s + (across.s * g.spacing * sign) / 2 });
  return { across, hinge: post(1), latch: post(-1), middle, out, reach: g.spacing / 2 + g.post / 2 + g.clear };
}

// Two, one for each of the courses a back road joins.
const growGround = growLast(2, {
  grow: (enclosure: CourseDocument["enclosure"], objects: CourseDocument["objects"]) =>
    buildClearingGround(enclosure, isVillageClearing(enclosure) ? getFootprintGround(enclosure, objects) : null),
  key: (enclosure, objects) =>
    isVillageClearing(enclosure) ? `${JSON.stringify(enclosure)}|${JSON.stringify(getFootprintGround(enclosure, objects))}` : JSON.stringify(enclosure),
});
const isVillageClearing = (enclosure: CourseDocument["enclosure"]) => enclosure.clearing?.setting === "village";

/**
 * The floor of a course's clearing, from the habitat model: the colliding
 * slabs, and the mesh of their tops clipped to the clearing's edge, in
 * course coordinates. Outside the footprint, all of it; inside a village's,
 * its grass where the course's own `objects` leave the ground open (none
 * for a park, whose course lies on its floor). Null for a course without a
 * clearing. Built once per page for the last two grounds asked for (a village's
 * takes tens of milliseconds), so the home screen can warm it; callers read
 * it and never change it. It is keyed on content, not identity: a park's on
 * its enclosure alone, a village's on its enclosure and the ground its
 * objects lay (getFootprintGround), so a race's freshly parsed copy of a
 * course finds what home warmed for the bundled one.
 */
export function getCourseClearingGround(
  enclosure: CourseDocument["enclosure"],
  objects: CourseDocument["objects"],
) {
  return growGround([enclosure, objects])!;
}

/** The same, for up to `budgetMs`: undefined until it is whole. */
export const growCourseClearingGround = ({ enclosure, objects }: Pick<CourseDocument, "enclosure" | "objects">, budgetMs: number) => growGround([enclosure, objects], budgetMs);

/** A rectangle of the clearing, in clearing coordinates (a along, s around). */
type ClearingRect = { a: [number, number]; s: [number, number] };

/**
 * Ground sunk below a village's grass, which the grass must never cover:
 * its outline's bounds, and, for one turned off the axes, the outline
 * itself (its corners in order, in clearing coordinates).
 */
type SunkGround = ClearingRect & { outline?: [number, number][] };

/**
 * The course's own ground inside a village's footprint, in clearing
 * coordinates, as the colliders a kart stands on (not their visuals): its
 * drivable boxes turned only about up, `level` those square to the axes
 * whose tops lie within a few centimetres of the course's level (the grass
 * is left out wholly beneath them), `sunk` any whose tops lie below the
 * grass (it is laid only outside their outlines). Ground sunk half a metre
 * or more, tilted ground, and a collider turned within its object are not
 * read: the grass runs over them. A sunk box turned off the axes is costly,
 * some hundreds of grass pieces about its edge; keep sunk ground square to
 * the village.
 */
function getFootprintGround(enclosure: CourseDocument["enclosure"], objects: CourseDocument["objects"]) {
  const { frame, radius } = getClearingFloor(enclosure);
  const toClearing = (x: number, z: number): [number, number] => {
    const point = { x, y: 0, z };
    return [dot(point, frame.sunward), radius * Math.asin(dot(point, frame.spinward) / radius)];
  };
  const level: ClearingRect[] = [];
  const sunk: SunkGround[] = [];
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  for (const object of objects) {
    const collision = object.collision;
    if (collision?.role !== "drivable-surface" || collision.shape !== "box") continue;
    const { position, rotation } = object.transform;
    const { offset } = collision;
    if (Math.abs(rotation.x) > 1e-9 || Math.abs(rotation.z) > 1e-9) continue;
    if (Math.abs(offset.rotation.x) > 1e-9 || Math.abs(offset.rotation.y) > 1e-9 || Math.abs(offset.rotation.z) > 1e-9) continue;
    const half = collision.halfExtents;
    const angle = (rotation.y * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // A turn of rotation.y about up: local (x, z) to course (x cos + z sin, -x sin + z cos).
    const turn = (x: number, z: number): [number, number] => [x * cos + z * sin, -x * sin + z * cos];
    const [ox, oz] = turn(offset.position.x, offset.position.z);
    const centre = { x: position.x + ox, z: position.z + oz };
    const top = position.y + offset.position.y + half.y;
    const sunken = top < -COURSE_VILLAGE_GRASS_SINK - 1e-4 && top > -0.5;
    if (!sunken && !(top >= -0.05 && top <= 0.01)) continue;
    const outline = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, k]) => {
      const [dx, dz] = turn(i * half.x, k * half.z);
      const [a, s] = toClearing(centre.x + dx, centre.z + dz);
      return [round(a), round(s)] as [number, number];
    });
    const as = outline.map(([a]) => a);
    const ss = outline.map(([, s]) => s);
    const bounds: ClearingRect = { a: [Math.min(...as), Math.max(...as)], s: [Math.min(...ss), Math.max(...ss)] };
    const square = Math.abs(Math.sin(2 * angle)) < 1e-9;
    if (sunken) sunk.push(square ? bounds : { ...bounds, outline });
    else if (square) level.push(bounds);
  }
  return { level, sunk };
}

/**
 * A village's lane outside its footprint, in clearing coordinates: as wide
 * as the lane, from the footprint's edge to well past the clearing's edge;
 * `alongS` when it runs around the floor, across the axis. Null without one.
 */
function getClearingLaneRect(enclosure: CourseDocument["enclosure"]) {
  const lane = getCourseClearingLane(enclosure);
  if (!lane) return null;
  const { direction, start, width } = lane;
  // Strips run on past the clearing's edge, so the lane does too.
  const end = lane.at(lane.toEdge + CLEARING_RADIUS);
  const alongS = Math.abs(direction.a) < 1e-9;
  const span = (from: number, to: number): [number, number] => [Math.min(from, to), Math.max(from, to)];
  return {
    a: alongS ? span(start.a - width / 2, start.a + width / 2) : span(start.a, end.a),
    alongS,
    s: alongS ? span(start.s, end.s) : span(start.s - width / 2, start.s + width / 2),
  };
}

/** Whether `rects` together cover `cell` wholly. */
function covers(rects: readonly ClearingRect[], cell: ClearingRect) {
  const tolerance = 1e-6;
  const near = rects.filter(
    (rect) => rect.a[0] < cell.a[1] && rect.a[1] > cell.a[0] && rect.s[0] < cell.s[1] && rect.s[1] > cell.s[0],
  );
  if (near.length === 0) return false;
  const cuts = (axis: "a" | "s") =>
    [...new Set([cell[axis][0], cell[axis][1], ...near.flatMap((rect) => rect[axis])])]
      .filter((value) => value >= cell[axis][0] && value <= cell[axis][1])
      .sort((a, b) => a - b);
  const as = cuts("a");
  const ss = cuts("s");
  for (let i = 0; i < as.length - 1; i++) {
    if (as[i + 1]! - as[i]! < tolerance) continue;
    const a = (as[i]! + as[i + 1]!) / 2;
    for (let j = 0; j < ss.length - 1; j++) {
      if (ss[j + 1]! - ss[j]! < tolerance) continue;
      const s = (ss[j]! + ss[j + 1]!) / 2;
      if (!near.some((rect) => a > rect.a[0] - tolerance && a < rect.a[1] + tolerance && s > rect.s[0] - tolerance && s < rect.s[1] + tolerance)) {
        return false;
      }
    }
  }
  return true;
}

/** A rectangle's corners, in order. */
const cornersOf = (rect: ClearingRect): [number, number][] => [
  [rect.a[0], rect.s[0]], [rect.a[1], rect.s[0]], [rect.a[1], rect.s[1]], [rect.a[0], rect.s[1]],
];

/** Whether a convex outline and a rectangle share any area (no separating axis). */
function outlineMeets(outline: readonly [number, number][], rect: ClearingRect) {
  const tolerance = 1e-6;
  const box = cornersOf(rect);
  const axes: [number, number][] = [[1, 0], [0, 1]];
  outline.forEach(([a, s], i) => {
    const [na, ns] = outline[(i + 1) % outline.length]!;
    axes.push([-(ns - s), na - a]);
  });
  return axes.every(([u, v]) => {
    const along = (points: readonly [number, number][]) => points.map(([a, s]) => a * u + s * v);
    const one = along(outline);
    const two = along(box);
    const scale = Math.hypot(u, v);
    return Math.min(Math.max(...one), Math.max(...two)) - Math.max(Math.min(...one), Math.min(...two)) > tolerance * scale;
  });
}

/** Whether a convex outline holds a rectangle wholly. */
function outlineHolds(outline: readonly [number, number][], rect: ClearingRect) {
  const turn = outline.reduce((sum, [a, s], i) => {
    const [na, ns] = outline[(i + 1) % outline.length]!;
    return sum + (a * ns - na * s);
  }, 0);
  return cornersOf(rect).every(([pa, ps]) =>
    outline.every(([a, s], i) => {
      const [na, ns] = outline[(i + 1) % outline.length]!;
      return Math.sign(turn) * ((na - a) * (ps - s) - (ns - s) * (pa - a)) >= -1e-9;
    }),
  );
}

/** Whether sunk ground shares any area with a rectangle. */
const sunkMeets = (sunk: SunkGround, rect: ClearingRect) =>
  sunk.a[0] < rect.a[1] - 1e-6 && sunk.a[1] > rect.a[0] + 1e-6 && sunk.s[0] < rect.s[1] - 1e-6 && sunk.s[1] > rect.s[0] + 1e-6 &&
  (!sunk.outline || outlineMeets(sunk.outline, rect));

/** Whether sunk ground holds a rectangle wholly. */
const sunkHolds = (sunk: SunkGround, rect: ClearingRect) =>
  sunk.outline
    ? outlineHolds(sunk.outline, rect)
    : sunk.a[0] <= rect.a[0] + 1e-6 && sunk.a[1] >= rect.a[1] - 1e-6 && sunk.s[0] <= rect.s[0] + 1e-6 && sunk.s[1] >= rect.s[1] - 1e-6;

/**
 * Where a turned outline of sunk ground crosses a cell, the cell is halved
 * and halved again down to this size (metres), and grass laid only in the
 * parts wholly outside it: the grass stops within this of its true edge.
 */
const SUNK_EDGE = 0.125;

/**
 * The parts of `cell` to lay grass on, clear of every sunk outline: cut at a
 * square outline's bounds, halved about a turned one down to SUNK_EDGE.
 */
function clearOfSunk(cell: ClearingRect, sunk: readonly SunkGround[]): ClearingRect[] {
  const near = sunk.filter((item) => sunkMeets(item, cell));
  if (near.length === 0) return [cell];
  if (near.some((item) => sunkHolds(item, cell))) return [];
  const within = (axis: "a" | "s") =>
    [...new Set(near.filter((item) => !item.outline).flatMap((item) => item[axis]))]
      .filter((value) => value > cell[axis][0] + 1e-6 && value < cell[axis][1] - 1e-6);
  let cutsA = within("a");
  let cutsS = within("s");
  if (cutsA.length === 0 && cutsS.length === 0) {
    // Only turned outlines cross it.
    const wide = cell.a[1] - cell.a[0] > SUNK_EDGE + 1e-9;
    const deep = cell.s[1] - cell.s[0] > SUNK_EDGE + 1e-9;
    if (!wide && !deep) return [];
    cutsA = wide ? [(cell.a[0] + cell.a[1]) / 2] : [];
    cutsS = deep ? [(cell.s[0] + cell.s[1]) / 2] : [];
  }
  const as = [cell.a[0], ...cutsA.sort((x, y) => x - y), cell.a[1]];
  const ss = [cell.s[0], ...cutsS.sort((x, y) => x - y), cell.s[1]];
  return as.slice(1).flatMap((aTo, i) =>
    ss.slice(1).flatMap((sTo, j) => clearOfSunk({ a: [as[i]!, aTo], s: [ss[j]!, sTo] }, near)),
  );
}

/** It pauses after each strip across the clearing. */
function* buildClearingGround(
  enclosure: CourseDocument["enclosure"],
  footprintGround: ReturnType<typeof getFootprintGround> | null,
) {
  if (!enclosure.clearing) return null;
  const { ground: floor, normal } = getClearingGround(enclosure);
  const footprint = getClearingFootprint(enclosure)!;
  const [a0, a1] = footprint.a;
  const [s0, s1] = footprint.s;

  const { depth, pieceLength, stripWidth } = COURSE_CLEARING_GROUND;
  // A village's orchard shades its grass through an image over the
  // clearing, in its UVs.
  const village = enclosure.clearing.setting === "village";
  const verge = COURSE_CLEARING_VERGE;
  const { width } = verge;
  const edge = CLEARING_RADIUS;
  const reach = (s: number) => Math.sqrt(Math.max(edge * edge - s * s, 0));
  // A village's lane is cut out of the floor along its edges, so the slabs
  // beneath it drive as asphalt.
  const lane = village ? getClearingLaneRect(enclosure) : null;
  const acrossBreaks = breaks(-edge, edge, stripWidth, [
    s0, s1, ...(village ? [s0 - width, s1 + width] : []), ...(lane && !lane.alongS ? lane.s : []),
  ]);
  // Shared along-axis breaks, so neighbouring strips meet vertex to vertex.
  const alongBreaks = breaks(-edge, edge, pieceLength, [
    a0, a1, ...(village ? [a0 - width, a1 + width] : []), ...(lane?.alongS ? lane.a : []),
  ]);
  // A village's verge is cut finely: across the axis in its east and west
  // verges, in every strip beside the footprint; and its pieces beside the
  // footprint are cut into narrower strips (below). Where a cut piece meets
  // an uncut one the grass is the floor itself, so the seam lies on it.
  const vergeBreaks = village
    ? [a0 - width, a1].flatMap((from) =>
        Array.from({ length: verge.pieces + 1 }, (_, k) => from + (width * k) / verge.pieces),
      )
    : [];

  const pieces: CourseClearingPiece[] = [];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const tolerance = 1e-6;

  const addPiece = (aFrom: number, aTo: number, sFrom: number, sTo: number) => {
    const underLane =
      lane !== null &&
      aFrom >= lane.a[0] - tolerance && aTo <= lane.a[1] + tolerance &&
      sFrom >= lane.s[0] - tolerance && sTo <= lane.s[1] + tolerance;
    const p00 = floor(aFrom, sFrom);
    const p10 = floor(aTo, sFrom);
    const p01 = floor(aFrom, sTo);
    const p11 = floor(aTo, sTo);
    let right = scaled(sub(p10, p00), 1 / length(sub(p10, p00)));
    const forward = scaled(sub(p01, p00), 1 / length(sub(p01, p00)));
    let up = cross(forward, right);
    // Up faces the axis; flip the frame to keep it right-handed.
    if (up.y < 0) {
      right = scaled(right, -1);
      up = scaled(up, -1);
    }
    const top = scaled(
      { x: p00.x + p10.x + p01.x + p11.x, y: p00.y + p10.y + p01.y + p11.y, z: p00.z + p10.z + p01.z + p11.z },
      0.25,
    );
    if (village) {
      // A graded piece's edges are not square, nor its corners in a plane:
      // its slab takes the plane across its diagonals, square axes in it,
      // and its edges' mean lengths.
      const alongEdge = add(sub(p10, p00), sub(p11, p01));
      let normal = cross(sub(p01, p10), sub(p11, p00));
      normal = scaled(normal, (normal.y < 0 ? -1 : 1) / length(normal));
      const inPlane = sub(alongEdge, scaled(normal, dot(alongEdge, normal)));
      const slabRight = scaled(inPlane, 1 / length(inPlane));
      const slabForward = cross(slabRight, normal);
      pieces.push({
        center: sub(top, scaled(normal, depth / 2)),
        forward: slabForward,
        halfExtents: {
          x: length(alongEdge) / 4,
          y: depth / 2,
          z: length(add(sub(p01, p00), sub(p11, p10))) / 4,
        },
        ...(underLane ? { lane: true as const } : {}),
        right: slabRight,
        up: normal,
      });
    } else {
      pieces.push({
        center: sub(top, scaled(up, depth / 2)),
        forward,
        halfExtents: {
          x: length(sub(p10, p00)) / 2,
          y: depth / 2,
          z: length(sub(p01, p00)) / 2,
        },
        right,
        up,
      });
    }

    // The top face, clipped along each edge to the clearing.
    const clip = (a: number, s: number) =>
      floor(Math.min(Math.max(a, -reach(s)), reach(s)), s);
    const corners: [number, number][] = [[aFrom, sFrom], [aFrom, sTo], [aTo, sTo], [aTo, sFrom]];
    const first = positions.length / 3;
    corners.forEach(([a, s]) => {
      const point = clip(a, s);
      positions.push(point.x, point.y, point.z);
      if (village) {
        // Shaded smooth over the verge's grade.
        const clipped = Math.min(Math.max(a, -reach(s)), reach(s));
        const smooth = normal(clipped, s);
        normals.push(smooth.x, smooth.y, smooth.z);
        uvs.push(...getClearingUv(clipped, s));
      } else {
        normals.push(up.x, up.y, up.z);
        uvs.push(0, 0);
      }
    });
    // Clipping keeps the corners' order, so the full quad sets the winding.
    const facing = dot(cross(sub(p01, p00), sub(p11, p00)), up);
    indices.push(
      ...(facing >= 0
        ? [first, first + 1, first + 2, first, first + 2, first + 3]
        : [first, first + 2, first + 1, first, first + 3, first + 2]),
    );
  };

  for (let strip = 0; strip < acrossBreaks.length - 1; strip++) {
    yield;
    const sFrom = acrossBreaks[strip]!;
    const sTo = acrossBreaks[strip + 1]!;
    // The strip's slabs reach as far as its nearer edge does; its mesh
    // follows the edge of the clearing.
    const stripReach = reach(sFrom < 0 && sTo > 0 ? 0 : Math.min(Math.abs(sFrom), Math.abs(sTo)));
    const inFootprintS = sFrom >= s0 - tolerance && sTo <= s1 + tolerance;
    // The north and south verges, and the strips between them.
    const northSouth = village && (Math.abs(sFrom - (s0 - width)) < tolerance || Math.abs(sFrom - s1) < tolerance);
    const beside = northSouth || (village && inFootprintS);
    const stripBreaks = beside ? [...new Set([...alongBreaks, ...vergeBreaks])].sort((a, b) => a - b) : alongBreaks;
    const along = [
      -stripReach,
      ...stripBreaks.filter((a) => a > -stripReach && a < stripReach),
      stripReach,
    ];
    for (let piece = 0; piece < along.length - 1; piece++) {
      const aFrom = along[piece]!;
      const aTo = along[piece + 1]!;
      if (aTo - aFrom < tolerance) continue;
      if (inFootprintS && aFrom >= a0 - tolerance && aTo <= a1 + tolerance) continue;
      // Beside the footprint, the north and south verges' grade is cut
      // into its pieces across; the east and west verges' into strips at
      // most `eastWest` wide, as their grade twists along the edge.
      const besideA = aFrom >= a0 - width - tolerance && aTo <= a1 + width + tolerance;
      const cuts = !beside || !besideA ? 1 : northSouth ? verge.pieces : Math.ceil((sTo - sFrom) / verge.eastWest - 1e-9);
      for (let cut = 0; cut < cuts; cut++) {
        addPiece(aFrom, aTo, sFrom + ((sTo - sFrom) * cut) / cuts, sFrom + ((sTo - sFrom) * (cut + 1)) / cuts);
      }
    }
  }

  // A village's own grass, over its footprint: level just below its paving
  // (getClearingGround), in cells sharing the verge's corners along the
  // footprint's edges, each left out where the course's level ground covers
  // it wholly, and cut clear of any ground sunk below it. Course
  // coordinates come from the clearing's frame, so any heading square to
  // the axis lays it right.
  if (village && footprintGround) {
    const { level, sunk } = footprintGround;
    const split = (cuts: number[], from: number, to: number) =>
      cuts
        .filter((value) => value >= from - tolerance && value <= to + tolerance)
        .flatMap((value, index, kept) => {
          if (index === kept.length - 1) return [value];
          const next = kept[index + 1]!;
          const count = Math.max(1, Math.round((next - value) / FOOTPRINT_CELL));
          return Array.from({ length: count }, (_, k) => value + ((next - value) * k) / count);
        });
    const cellA = split(alongBreaks, a0, a1);
    const cellS = split(acrossBreaks, s0, s1);
    // A slab under a level rectangle of grass, square to the course's axes.
    const addSlab = (rect: ClearingRect) => {
      const corners = cornersOf(rect).map(([a, s]) => floor(a, s));
      const xs = corners.map((point) => point.x);
      const zs = corners.map((point) => point.z);
      const x: [number, number] = [Math.min(...xs), Math.max(...xs)];
      const z: [number, number] = [Math.min(...zs), Math.max(...zs)];
      const top = floor((rect.a[0] + rect.a[1]) / 2, (rect.s[0] + rect.s[1]) / 2);
      pieces.push({
        center: { x: (x[0] + x[1]) / 2, y: top.y - depth / 2, z: (z[0] + z[1]) / 2 },
        forward: { x: 0, y: 0, z: 1 },
        halfExtents: { x: (x[1] - x[0]) / 2, y: depth / 2, z: (z[1] - z[0]) / 2 },
        inFootprint: true,
        right: { x: 1, y: 0, z: 0 },
        up: { x: 0, y: 1, z: 0 },
      });
    };
    // Its top face.
    const addTop = (rect: ClearingRect) => {
      const first = positions.length / 3;
      const corners: [number, number][] = [[rect.a[0], rect.s[0]], [rect.a[0], rect.s[1]], [rect.a[1], rect.s[1]], [rect.a[1], rect.s[0]]];
      for (const [a, s] of corners) {
        const point = floor(a, s);
        positions.push(point.x, point.y, point.z);
        normals.push(0, 1, 0);
        uvs.push(...getClearingUv(a, s));
      }
      const p00 = floor(rect.a[0], rect.s[0]);
      const p01 = floor(rect.a[0], rect.s[1]);
      const p11 = floor(rect.a[1], rect.s[1]);
      const facing = cross(sub(p01, p00), sub(p11, p00)).y;
      indices.push(
        ...(facing >= 0
          ? [first, first + 1, first + 2, first, first + 2, first + 3]
          : [first, first + 2, first + 1, first, first + 3, first + 2]),
      );
    };
    for (let row = 0; row < cellS.length - 1; row++) {
      yield;
      const sFrom = cellS[row]!;
      const sTo = cellS[row + 1]!;
      let run: number | null = null;
      const close = (end: number) => {
        if (run === null) return;
        addSlab({ a: [cellA[run]!, cellA[end]!], s: [sFrom, sTo] });
        run = null;
      };
      for (let column = 0; column < cellA.length - 1; column++) {
        const aFrom = cellA[column]!;
        const aTo = cellA[column + 1]!;
        const cell: ClearingRect = { a: [aFrom, aTo], s: [sFrom, sTo] };
        if (covers(level, cell)) {
          close(column);
          continue;
        }
        if (sunk.some((item) => sunkMeets(item, cell))) {
          // Cut clear of the sunk ground, each part its own slab.
          close(column);
          for (const part of clearOfSunk(cell, sunk)) {
            if (covers(level, part)) continue;
            addSlab(part);
            addTop(part);
          }
          continue;
        }
        if (run !== null && aTo - cellA[run]! > pieceLength + tolerance) close(column);
        run ??= column;
        addTop(cell);
      }
      close(cellA.length - 1);
    }
  }

  return { indices, normals, pieces, positions, uvs };
}

/**
 * The park fence ringing the clearing inside its belt of trees: galvanised
 * weld-mesh panels between square posts, standing plumb to the floor.
 * Colliders span `colliderPanels` panels each, as thick as the thinnest
 * solid obstacle, from the floor to the posts' tops.
 */
export const COURSE_CLEARING_FENCE = {
  colliderPanels: 2,
  colliderThickness: 0.1,
  // Beside a gate, steel posts stand at least `gateClear` beyond its timber
  // posts across the lane, and a straight run of mesh to a timber post
  // longer than `gateRun` has a steel post in it.
  gateClear: 0.3,
  gateRun: 3.5,
  // Panels stand clear of the grass.
  panelBottom: 0.05,
  panelTop: 1.2,
  post: 0.06,
  postHeight: 1.25,
  postSpacing: 2.5,
  radius: 215,
} as const;

/** The weld mesh's repeat: 200 mm square, wires 50 mm apart across it. */
export const COURSE_FENCE_MESH = { cells: 4, size: 0.2, texels: 128, wire: 3 } as const;

/**
 * The weld mesh's coverage over one repeat: vertical wires every 50 mm and
 * one horizontal wire along its top, each about 4.7 mm thick.
 */
export function getCourseFenceMeshCoverage() {
  const { cells, texels, wire } = COURSE_FENCE_MESH;
  const pixels = new Uint8Array(texels * texels * 4);
  const cell = texels / cells;
  for (let y = 0; y < texels; y++) {
    for (let x = 0; x < texels; x++) {
      const on = x % cell < wire || y < wire ? 255 : 0;
      pixels.set([on, on, on, 255], (y * texels + x) * 4);
    }
  }
  return pixels;
}

export type CourseClearingGeometry = { indices: number[]; normals: number[]; positions: number[]; uvs: number[] };
const geometry = (): CourseClearingGeometry => ({ indices: [], normals: [], positions: [], uvs: [] });

/** A planar quad, wound to face `normal`, with its own UVs. */
function addQuad(
  target: CourseClearingGeometry,
  corners: [Vector3, Vector3, Vector3, Vector3],
  normal: Vector3,
  uvs: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]],
) {
  const first = target.positions.length / 3;
  corners.forEach((corner, index) => {
    target.positions.push(corner.x, corner.y, corner.z);
    target.normals.push(normal.x, normal.y, normal.z);
    target.uvs.push(...uvs[index]!);
  });
  const facing = dot(cross(sub(corners[1], corners[0]), sub(corners[2], corners[0])), normal);
  target.indices.push(
    ...(facing >= 0
      ? [first, first + 1, first + 2, first, first + 2, first + 3]
      : [first, first + 2, first + 1, first, first + 3, first + 2]),
  );
}

/** Where a fence's post stands: its foot, and the way up there. */
export type FenceStation = { base: Vector3; up: Vector3 };

/**
 * A fence of COURSE_CLEARING_FENCE's make, begun with nothing in it: its
 * square steel posts and weld-mesh panels, each added to one geometry, and
 * its solids. The clearing's own, and the one at the foot of the valley's
 * way (course-way-fence.ts).
 */
export function startCourseFence() {
  const fence = COURSE_CLEARING_FENCE;
  const at = (p: Vector3, direction: Vector3, distance: number) => add(p, scaled(direction, distance));
  const posts = geometry();
  const panels = geometry();
  const colliders: CourseClearingPiece[] = [];
  const steelPost = (base: Vector3, postUp: Vector3, along: Vector3) => {
    // A square post, its faces along and across the fence.
    const tangent = scaled(along, 1 / length(along));
    const across = cross(tangent, postUp);
    const half = fence.post / 2;
    const corner = (x: number, z: number, height: number) => at(at(at(base, tangent, x), across, z), postUp, height);
    const sides: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    sides.forEach(([x0, z0], side) => {
      const [x1, z1] = sides[(side + 1) % 4]!;
      const normal = scaled(add(scaled(tangent, x0 + x1), scaled(across, z0 + z1)), 0.5);
      addQuad(
        posts,
        [
          corner(x0 * half, z0 * half, 0),
          corner(x1 * half, z1 * half, 0),
          corner(x1 * half, z1 * half, fence.postHeight),
          corner(x0 * half, z0 * half, fence.postHeight),
        ],
        normal,
      );
    });
    addQuad(
      posts,
      [
        corner(-half, -half, fence.postHeight),
        corner(half, -half, fence.postHeight),
        corner(half, half, fence.postHeight),
        corner(-half, half, fence.postHeight),
      ],
      postUp,
    );
  };
  const repeat = COURSE_FENCE_MESH.size;
  const panel = (from: FenceStation, to: FenceStation, offset = 0) => {
    // The mesh panel between two posts, its UVs in mesh repeats down from
    // its top wire.
    const span = length(sub(to.base, from.base));
    const normal = cross(scaled(sub(to.base, from.base), 1 / span), from.up);
    const height = (fence.panelTop - fence.panelBottom) / repeat;
    addQuad(
      panels,
      [
        at(from.base, from.up, fence.panelBottom),
        at(to.base, to.up, fence.panelBottom),
        at(to.base, to.up, fence.panelTop),
        at(from.base, from.up, fence.panelTop),
      ],
      normal,
      [
        [offset / repeat, height],
        [(offset + span) / repeat, height],
        [(offset + span) / repeat, 0],
        [offset / repeat, 0],
      ],
    );
  };
  /** A solid from one post to another, from `sunk` under their feet to their tops. */
  const collider = (from: FenceStation, to: FenceStation, sunk = 0) => {
    const chord = sub(to.base, from.base);
    const right = scaled(chord, 1 / length(chord));
    const middleUp = add(from.up, to.up);
    const colliderUp = sub(middleUp, scaled(right, dot(middleUp, right)));
    const unitUp = scaled(colliderUp, 1 / length(colliderUp));
    colliders.push({
      center: at(at(from.base, chord, 0.5), unitUp, (fence.postHeight - sunk) / 2),
      forward: cross(right, unitUp),
      halfExtents: {
        x: length(chord) / 2,
        y: (fence.postHeight + sunk) / 2,
        z: fence.colliderThickness / 2,
      },
      right,
      up: unitUp,
    });
  };
  return { collider, colliders, panel, panels, posts, steelPost };
}

/**
 * A course's clearing fence, from the habitat model: its posts' and mesh
 * panels' geometry, in course coordinates, and its colliders. Null for a
 * course without a clearing. A village's gate stands square across its
 * lane (getGateLayout); the steel posts that would stand within its reach
 * are left out, and the mesh comes to the gate's posts from the nearest
 * steel posts clear of them in straight runs, a steel post in any run
 * longer than `gateRun`. Where a course's `objects` hang the gate as a door
 * (hasCourseClearingGateDoor), its leaf is drawn apart, to swing with the
 * door, and its posts are solids; otherwise the gate is drawn shut and one
 * collider closes it from post to post. Falls View Park's gateway, once the
 * river road is open (getGatewayLayout), is made the same way: two timber
 * posts, both solids, and nothing between them.
 */
export function getCourseClearingFence(
  enclosure: CourseDocument["enclosure"],
  objects?: readonly Pick<CourseDocument["objects"][number], "door" | "id">[],
) {
  return growFence([enclosure, objects, hasRiverRoad(enclosure)])!.fence;
}

/** The same, for up to `budgetMs`: undefined until it is whole. The last two courses' are kept. */
export const growCourseClearingFence = ({ enclosure, objects }: Pick<CourseDocument, "enclosure" | "objects">, budgetMs: number) =>
  growFence([enclosure, objects, hasRiverRoad(enclosure)], budgetMs);

type FenceObjects = Parameters<typeof getCourseClearingFence>[1];
const growFence = growLast(2, {
  *grow(...[enclosure, objects]: [CourseDocument["enclosure"], FenceObjects, boolean]) {
    return { fence: yield* buildClearingFence(enclosure, objects) };
  },
  // `roaded`: with the river road open, or not.
  key: (enclosure, objects, roaded) => JSON.stringify([enclosure, hasCourseClearingGateDoor(objects), roaded]),
});

/** How many of the fence's posts stand between pauses. */
const FENCE_POSTS_A_PART = 40;

/** It pauses after every few posts. */
function* buildClearingFence(
  enclosure: CourseDocument["enclosure"],
  objects: readonly Pick<CourseDocument["objects"][number], "door" | "id">[] | undefined,
) {
  if (!enclosure.clearing) return null;
  const { floor, up } = getClearingFloor(enclosure);
  const fence = COURSE_CLEARING_FENCE;
  // An even count, so colliders span whole pairs of panels.
  const count =
    fence.colliderPanels *
    Math.round((2 * Math.PI * fence.radius) / fence.postSpacing / fence.colliderPanels);
  const step = (2 * Math.PI) / count;
  const point = (angle: number) => ({ a: fence.radius * Math.cos(angle), s: fence.radius * Math.sin(angle) });
  const ground = (p: { a: number; s: number }) => ({ base: floor(p.a, p.s), up: up(p.a, p.s) });
  yield;
  const stations = Array.from({ length: count }, (_, index) => ground(point((2 * Math.PI * index) / count)));
  const wrap = (index: number) => ((index % count) + count) % count;
  const station = (index: number) => stations[wrap(index)]!;

  const { collider, colliders, panel, panels, posts, steelPost } = startCourseFence();
  const gateway = getGatewayLayout(enclosure);
  const gate = gateway ?? getGateLayout(enclosure);
  const hung = gate !== null && hasCourseClearingGateDoor(objects);
  // The steel posts left out for the gate lie strictly between `skipFrom`,
  // the last kept on its latch side, and `skipTo`, the first kept on its
  // hinge side: kept posts stand beyond its timber posts across the lane,
  // clear of the lane and of the leaf's swing either way.
  let skipFrom = 0;
  let skipTo = 0;
  if (gate) {
    const { reach } = gate;
    const near = (index: number) => {
      const p = point((2 * Math.PI * index) / count);
      const d = { a: p.a - gate.middle.a, s: p.s - gate.middle.s };
      const u = d.a * gate.across.a + d.s * gate.across.s;
      const v = d.a * gate.out.a + d.s * gate.out.s;
      return Math.abs(u) < reach && Math.abs(v) < 2 * reach;
    };
    skipTo = Math.ceil(Math.atan2(gate.middle.s, gate.middle.a) / step);
    while (near(skipTo)) skipTo++;
    skipFrom = skipTo - 1;
    while (near(skipFrom)) skipFrom--;
  }
  const fromGate = (index: number) => wrap(index - skipFrom);
  const skipped = (index: number) => gate !== null && fromGate(index) > 0 && fromGate(index) < skipTo - skipFrom;
  // The panel from a post to the next is left out across the gate.
  const panelSkipped = (index: number) => gate !== null && fromGate(index) < skipTo - skipFrom;

  for (const [index, { base, up: postUp }] of stations.entries()) {
    if (index % FENCE_POSTS_A_PART === 0) yield;
    if (index % fence.colliderPanels === 0) {
      // A collider spans `colliderPanels` panels, or beside the gate each
      // panel that stands: also where the span's first post is left out
      // and a panel after it stands.
      const spans = Array.from({ length: fence.colliderPanels }, (_, k) => index + k);
      if (spans.every((k) => !panelSkipped(k))) collider({ base, up: postUp }, station(index + fence.colliderPanels));
      else spans.filter((k) => !panelSkipped(k)).forEach((k) => collider(station(k), station(k + 1)));
    }
    if (skipped(index)) continue;
    const next = station(index + 1);
    steelPost(base, postUp, sub(next.base, station(index - 1).base));
    if (!panelSkipped(index)) panel({ base, up: postUp }, next);
  }
  yield;

  if (gate) {
    // Straight runs of mesh from the kept steel posts to the gate's posts,
    // with a steel post in any run longer than `gateRun`.
    const run = (from: { a: number; s: number }, to: { a: number; s: number }) => {
      const pieces = Math.ceil(Math.hypot(to.a - from.a, to.s - from.s) / fence.gateRun - 1e-9);
      const stops = Array.from({ length: pieces + 1 }, (_, k) =>
        ground({ a: from.a + ((to.a - from.a) * k) / pieces, s: from.s + ((to.s - from.s) * k) / pieces }),
      );
      let offset = 0;
      for (let k = 0; k < pieces; k++) {
        if (k > 0) steelPost(stops[k]!.base, stops[k]!.up, sub(stops[k + 1]!.base, stops[k - 1]!.base));
        panel(stops[k]!, stops[k + 1]!, offset);
        collider(stops[k]!, stops[k + 1]!);
        offset += length(sub(stops[k + 1]!.base, stops[k]!.base));
      }
    };
    run(point((2 * Math.PI * skipFrom) / count), gate.latch);
    run(gate.hinge, point((2 * Math.PI * skipTo) / count));
    // A gate only drawn, shut, is closed by one solid from post to post.
    if (!hung && !gateway) collider(ground(gate.latch), ground(gate.hinge));
  }
  const timber = gateway
    ? getGatewayGeometry(getGateFrame(enclosure, gateway))
    : gate ? getGateGeometry(getGateFrame(enclosure, gate), hung) : null;
  return {
    colliders,
    gate: timber?.timber ?? null,
    /** A hung gate's leaves, shut, each to swing with its door; none if not hung. */
    gateLeaves: timber?.leaves ?? [],
    /** A hung gate's posts' solids, or the gateway's; none if not hung. */
    gatePosts: timber?.posts ?? [],
    panels,
    posts,
  };
}

/**
 * The gate's frame: its middle on the floor, its up, `tangent` along it
 * from its latch post toward its hinge post, level, and `across` it, out
 * along the lane; `local` places a point given along, up, and across.
 */
function getGateFrame(
  enclosure: CourseDocument["enclosure"],
  gate: NonNullable<ReturnType<typeof getGateLayout>>,
) {
  const { floor, up: upAt } = getClearingFloor(enclosure);
  const base = floor(gate.middle.a, gate.middle.s);
  const up = upAt(gate.middle.a, gate.middle.s);
  const towards = sub(floor(gate.hinge.a, gate.hinge.s), floor(gate.latch.a, gate.latch.s));
  const level = sub(towards, scaled(up, dot(towards, up)));
  const tangent = scaled(level, 1 / length(level));
  const across = cross(tangent, up);
  const local = (x: number, y: number, z: number) =>
    add(add(add(base, scaled(tangent, x)), scaled(up, y)), scaled(across, z));
  return { across, base, local, tangent, up };
}

/**
 * The field gate's two leaves, shut, in the gate's frame, west then east:
 * each's heel (hinge) and head (meeting) stiles' middles along it, its
 * `middle`, `width` wide over both stiles, `bottom` to `top` up. Each hangs
 * a little clear of its post, and the two meet `gap` apart on the lane's
 * centre line. Hung leaves (COURSE_CLEARING_GATE_DOOR) hang higher by their
 * rise.
 */
function getGateLeaves(hung: boolean) {
  const g = COURSE_CLEARING_GATE;
  const lift = hung ? COURSE_CLEARING_GATE_DOOR.rise : 0;
  return COURSE_CLEARING_GATE_DOOR.leaves.map(({ id, side }) => {
    // The leaf's outer edges: 4 cm clear of its post, and half the gap from
    // the lane's centre line.
    const outer = side * (g.postSpacing / 2 - g.post / 2 - 0.04);
    const inner = side * (COURSE_CLEARING_GATE_DOOR.gap / 2);
    const heel = outer - (side * g.stile[0]) / 2;
    const head = inner + (side * g.stile[0]) / 2;
    return {
      bottom: g.bottom + lift,
      head,
      heel,
      id,
      middle: (outer + inner) / 2,
      side,
      top: g.top + lift,
      width: Math.abs(outer - inner),
    };
  });
}

/**
 * Lays beams in a gate's frame: each centred at (x, y, z) about the gate's
 * middle, `long` along its grain at `angle` from level, `tall` across it in
 * the gate's plane, and `deep` through it.
 */
function createGateBeam({ across, local, tangent, up }: ReturnType<typeof getGateFrame>) {
  return (target: CourseClearingGeometry, x: number, y: number, angle: number, long: number, tall: number, deep: number, z = 0) => {
    const u = [Math.cos(angle), Math.sin(angle)];
    const v = [-Math.sin(angle), Math.cos(angle)];
    const point = (along: number, upward: number, through: number) =>
      local(x + u[0]! * along + v[0]! * upward, y + u[1]! * along + v[1]! * upward, z + through);
    const direction = (along: number, upward: number, through: number) =>
      add(add(scaled(tangent, u[0]! * along + v[0]! * upward), scaled(up, u[1]! * along + v[1]! * upward)), scaled(across, through));
    const [l, t, d] = [long / 2, tall / 2, deep / 2];
    const side = (normal: Vector3, corners: [Vector3, Vector3, Vector3, Vector3], width: number, height: number) =>
      addQuad(target, corners, normal, [[0, 0], [width, 0], [width, height], [0, height]]);
    // Faces along the grain: front, back, top, and bottom.
    side(direction(0, 0, 1), [point(-l, -t, d), point(l, -t, d), point(l, t, d), point(-l, t, d)], long, tall);
    side(direction(0, 0, -1), [point(-l, -t, -d), point(l, -t, -d), point(l, t, -d), point(-l, t, -d)], long, tall);
    side(direction(0, 1, 0), [point(-l, t, -d), point(l, t, -d), point(l, t, d), point(-l, t, d)], long, deep);
    side(direction(0, -1, 0), [point(-l, -t, -d), point(l, -t, -d), point(l, -t, d), point(-l, -t, d)], long, deep);
    // End grain.
    side(direction(-1, 0, 0), [point(-l, -t, -d), point(-l, t, -d), point(-l, t, d), point(-l, -t, d)], tall, deep);
    side(direction(1, 0, 0), [point(l, -t, -d), point(l, t, -d), point(l, t, d), point(l, -t, d)], tall, deep);
  };
}

/**
 * The river road's gateway: its two square timber posts, set into the
 * ground, and their solids. Each is drawn plain, `drawn` square and up to
 * `drawnTop`, inside the modelled post the road draws over it
 * (gateway-post: its wood 0.12 m square, its lead cap from 1.32 m), so the
 * plain one shows only from beyond where the model is drawn.
 */
function getGatewayGeometry(frame: ReturnType<typeof getGateFrame>) {
  const { height, post, spacing } = RIVER_ROAD_GATEWAY;
  const [drawn, drawnTop] = [0.11, 1.33];
  const timber = geometry();
  const beam = createGateBeam(frame);
  const posts = [-spacing / 2, spacing / 2].map((x): CourseClearingPiece => {
    beam(timber, x, (drawnTop - 0.1) / 2, Math.PI / 2, drawnTop + 0.1, drawn, drawn);
    return {
      center: frame.local(x, height / 2, 0),
      forward: frame.across,
      halfExtents: { x: post / 2, y: height / 2, z: post / 2 },
      right: frame.tangent,
      up: frame.up,
    };
  });
  return { leaves: [], posts, timber };
}

/**
 * The field gate's timber, in course coordinates: its two posts, and its
 * pair of half gates, each of five laths across a heel and a head stile,
 * braced from the foot of its heel to the top of its head, so the two
 * braces rise toward the middle. UVs are metres, u along each piece's
 * grain. A gate only drawn is one mesh, the pair shut. A gate hung as doors
 * (COURSE_CLEARING_GATE_DOOR) draws each leaf apart, and its posts are
 * solids.
 */
function getGateGeometry(frame: ReturnType<typeof getGateFrame>, hung: boolean) {
  const g = COURSE_CLEARING_GATE;
  const { across, local, tangent, up } = frame;
  const timber = geometry();
  const beam = createGateBeam(frame);
  const half = g.postSpacing / 2;
  const upright = Math.PI / 2;
  // Posts, set into the ground.
  for (const x of [-half, half]) beam(timber, x, g.postHeight / 2 - 0.05, upright, g.postHeight + 0.1, g.post, g.post);
  const leaves = getGateLeaves(hung).map((span) => {
    const leaf = hung ? geometry() : timber;
    const { head, heel, middle, width } = span;
    const stileLength = span.top - span.bottom;
    for (const x of [heel, head]) beam(leaf, x, (span.top + span.bottom) / 2, upright, stileLength, g.stile[0], g.stile[1]);
    // Five laths evenly spaced, the bottom one to the top one, nailed
    // across the stiles' fronts.
    const low = span.bottom + g.lath[0] / 2;
    const high = span.top - g.lath[0] / 2;
    for (let k = 0; k < 5; k++) beam(leaf, middle, low + ((high - low) * k) / 4, 0, width, g.lath[0], g.lath[1], (g.stile[1] + g.lath[1]) / 2);
    // The brace, from the heel's foot up to the head's top, nailed across
    // the stiles' backs.
    const rise = span.top - span.bottom - 0.2;
    const run = Math.abs(head - heel) - g.stile[0];
    const brace = Math.atan2(rise, run) * (heel > head ? -1 : 1);
    beam(leaf, middle, (span.top + span.bottom) / 2, brace, Math.hypot(rise, run), g.lath[0], g.lath[1], -(g.stile[1] + g.lath[1]) / 2);
    return { geometry: leaf, id: span.id };
  });

  // A hung gate's posts are square solids from the floor to their tops.
  const posts: CourseClearingPiece[] = hung
    ? [-half, half].map((x) => ({
        center: local(x, g.postHeight / 2, 0),
        forward: across,
        halfExtents: { x: g.post / 2, y: g.postHeight / 2, z: g.post / 2 },
        right: tangent,
        up,
      }))
    : [];
  return { leaves: hung ? leaves : [], posts, timber };
}

/**
 * Turns about the course's axes as Euler angles, in degrees, as course
 * documents and PlayCanvas give them, from a turned frame's unit axes.
 */
function eulerFromAxes(x: Vector3, y: Vector3, z: Vector3) {
  const degrees = 180 / Math.PI;
  return {
    x: Math.atan2(y.z, z.z) * degrees,
    y: Math.asin(Math.max(-1, Math.min(1, -x.z))) * degrees,
    z: Math.atan2(x.y, x.x) * degrees,
  };
}

/**
 * Where a course's document hangs its clearing's gate as doors
 * (COURSE_CLEARING_GATE_DOOR), west leaf then east: each leaf's box, the
 * size of the leaf's outline (its solid, as thick as a solid must be),
 * centred on the shut leaf, in course coordinates, turned as the habitat
 * stands it there, plumb to the floor and square across the lane, then
 * leaned in its own plane, its top toward its hinge. Local +x runs east, so
 * the east leaf hangs on its local +x edge (hinge "right") and the west on
 * its local -x edge (hinge "left"); its front, local +z, faces out along the
 * lane. Empty for a clearing without a gate.
 */
export function getCourseClearingGateLeaves(enclosure: CourseDocument["enclosure"]) {
  const gate = getGateLayout(enclosure);
  if (!gate) return [];
  const frame = getGateFrame(enclosure, gate);
  return getGateLeaves(true).map((span) => {
    const lean = (span.side * COURSE_CLEARING_GATE_DOOR.lean * Math.PI) / 180;
    const x = add(scaled(frame.tangent, Math.cos(lean)), scaled(frame.up, -Math.sin(lean)));
    const y = add(scaled(frame.up, Math.cos(lean)), scaled(frame.tangent, Math.sin(lean)));
    return {
      hinge: span.side > 0 ? ("right" as const) : ("left" as const),
      id: span.id,
      position: frame.local(span.middle, (span.bottom + span.top) / 2, 0),
      rotation: eulerFromAxes(x, y, frame.across),
      size: { x: span.width, y: span.top - span.bottom, z: COURSE_CLEARING_GATE_DOOR.thickness },
    };
  });
}

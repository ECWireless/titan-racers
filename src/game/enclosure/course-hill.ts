import { type CourseSite, getOtherCourseSite, getValleyPlace } from "./course-sites";
import { FLAT_AROUND_COURSE, hillHeight, smoothstep, VALE_BETWEEN_COURSES } from "./habitat-land";
import { getEnclosureFrame } from "./island-three";
import { getVillageLane } from "./village-orchard";

/**
 * The land around a course on the CPU, as its race draws it: the valley's
 * seed, the clearing's place in the valley, the other course of the valley
 * if any (as `otherSpan`, its offset from this clearing, which the land
 * shader takes as uOtherSpan), and the hills' height above the floor at a
 * valley point q (axial, across), flattened around the courses as
 * coursesKeep in the GLSL flattens them. `at` turns clearing coordinates
 * (a, s: metres along the axis and around the floor from the clearing's
 * centre) into q. tests/course-hill.spec.ts holds it to the shader.
 */
export function getCourseLand(course: CourseSite) {
  const { enclosure } = course;
  const { definition } = getEnclosureFrame(enclosure);
  const place = getValleyPlace(enclosure);
  const seed = place.valley + 1;
  const other = getOtherCourseSite(course);
  const otherPlace = other && getValleyPlace(other.enclosure);
  const otherSpan: [number, number] | null = otherPlace
    ? [otherPlace.axial - place.axial, otherPlace.across - place.across]
    : null;
  // keepAround in the GLSL: the fraction low of the hills' height out to
  // from, all of it beyond to.
  const keepAround = (dx: number, dy: number, low: number, from: number, to: number) =>
    low + (1 - low) * smoothstep(from, to, Math.max(Math.hypot(dx, dy), 1));
  const keep = (qx: number, qy: number) => {
    const ox = qx - place.axial;
    const oy = qy - place.across;
    let kept = keepAround(ox, oy, 0, FLAT_AROUND_COURSE.from, FLAT_AROUND_COURSE.to);
    if (otherSpan) {
      const [sx, sy] = otherSpan;
      kept = Math.min(kept, keepAround(ox - sx, oy - sy, 0, FLAT_AROUND_COURSE.from, FLAT_AROUND_COURSE.to));
      const along = Math.min(Math.max((ox * sx + oy * sy) / (sx * sx + sy * sy), 0), 1);
      kept = Math.min(
        kept,
        keepAround(
          ox - along * sx,
          oy - along * sy,
          VALE_BETWEEN_COURSES.keep,
          VALE_BETWEEN_COURSES.from,
          VALE_BETWEEN_COURSES.to,
        ),
      );
    }
    return kept;
  };
  return {
    at: (a: number, s: number): [number, number] => [place.axial + a, place.across + s],
    height: (qx: number, qy: number) => hillHeight(qx, qy, seed, keep(qx, qy), definition),
    keep,
    otherSpan,
    place,
    seed,
  };
}

/**
 * The course valley's relief mesh: rows close together near the course,
 * spreading with distance (`nearest` apart even where the land is flat
 * along the axis, for the hills rise around the floor from the clearing
 * too), and columns as wide as the shell's. A village's lane runs on as a
 * road over the hills (course-back-road.ts), whose ground must meet the
 * drawn land: there the rows by the course stand `road` apart, and each
 * column on the lane's side of it, out to `degrees` around the floor, is
 * split in `split`. A park's mesh has neither. Its rows' axials and
 * columns' azimuths, as enclosure-view lays the land over them.
 */
export const COURSE_RELIEF_ROW = { flat: 100, nearest: 25, road: 25, spread: 0.035 };
export const COURSE_RELIEF_SEGMENT_DEGREES = 0.75;
export const COURSE_RELIEF_NEAR = { behind: 1, degrees: 15, split: 2 };

export function getCourseReliefGrid(enclosure: CourseSite["enclosure"]) {
  const { length, valleyCount } = getEnclosureFrame(enclosure).definition;
  const halfLength = length / 2;
  const spacing = 360 / valleyCount;
  const { axial, azimuth } = enclosure.placement;
  const centre = Math.round(azimuth / spacing) * spacing;
  // As steps() lays them, from one edge of the valley's strip to the other.
  const stripWidth = spacing / 2;
  const [start, end] = [centre - stripWidth / 2, centre + stripWidth / 2];
  const count = Math.max(1, Math.round(Math.abs(end - start) / COURSE_RELIEF_SEGMENT_DEGREES));
  const coarse = Array.from({ length: count + 1 }, (_, i) => start + ((end - start) * i) / count);
  // Where a village's lane runs on over the hills, each column is split
  // in COURSE_RELIEF_NEAR.split: on the lane's side of the course (both
  // sides for a lane that runs along the axis).
  const lane = getVillageLane(enclosure);
  const side = lane ? Math.sign(lane.direction.s) : 0;
  const azimuths = coarse.flatMap((at, i) => {
    const next = coarse[i + 1];
    if (next === undefined) return [at];
    const offset = (at + next) / 2 - azimuth;
    const along = side === 0 ? Math.abs(offset) : offset * side;
    const near = lane !== null && along > -COURSE_RELIEF_NEAR.behind && along < COURSE_RELIEF_NEAR.degrees;
    const split = near ? COURSE_RELIEF_NEAR.split : 1;
    return Array.from({ length: split }, (_, k) => at + ((next - at) * k) / split);
  });
  const flat = lane ? COURSE_RELIEF_ROW.road : COURSE_RELIEF_ROW.flat;
  const rows = (direction: number) => {
    const found: number[] = [];
    const end = direction > 0 ? halfLength - axial : halfLength + axial;
    let distance = 0;
    while (distance < end) {
      found.push(axial + direction * distance);
      distance +=
        distance < FLAT_AROUND_COURSE.from - flat
          ? flat
          : Math.max(COURSE_RELIEF_ROW.nearest, COURSE_RELIEF_ROW.spread * distance);
    }
    found.push(direction * halfLength);
    return found;
  };
  return { axials: [...rows(-1).reverse(), ...rows(1).slice(1)], azimuths };
}

/**
 * The land's height above the floor as its race draws it, at clearing
 * coordinates (a, s): on the flat faces of its relief mesh, which lie a
 * little off the hills between the mesh's points (getCourseLand's height
 * at each), and inside the floor's curve. Without the woods' canopy, which
 * the land's shader raises over its woods from TREES.canopyFrom out: a road
 * that ran through woods would need it here too (Longeron Crossing's lane
 * crosses none).
 */
export function getDrawnCourseLand(course: CourseSite) {
  const { enclosure } = course;
  const frame = getEnclosureFrame(enclosure);
  const { radius } = frame.definition;
  const { axial, azimuth } = enclosure.placement;
  const land = getCourseLand(course);
  const { axials, azimuths } = getCourseReliefGrid(enclosure);
  const below = (values: number[], value: number) => {
    let low = 0;
    let high = values.length - 2;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (values[middle]! <= value) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  // The mesh's points, kept as they are asked for (the hills are costly).
  const vertices = new Map<number, Vector3>();
  const vertex = (row: number, column: number) => {
    const key = row * azimuths.length + column;
    let kept = vertices.get(key);
    if (!kept) {
      const [rowAxial, columnAzimuth] = [axials[row]!, azimuths[column]!];
      const height = land.height(...land.at(rowAxial - axial, ((columnAzimuth - azimuth) * Math.PI * radius) / 180));
      vertices.set(key, (kept = frame.point(rowAxial, columnAzimuth, radius - height)));
    }
    return kept;
  };
  return (a: number, s: number) => {
    const atAxial = axial + a;
    const atAzimuth = azimuth + (s / radius) * (180 / Math.PI);
    const row = below(axials, atAxial);
    const column = below(azimuths, atAzimuth);
    const u = (atAzimuth - azimuths[column]!) / (azimuths[column + 1]! - azimuths[column]!);
    const v = (atAxial - axials[row]!) / (axials[row + 1]! - axials[row]!);
    // Each quad is two faces either side of its (row, column + 1) to
    // (row + 1, column) diagonal (MeshBuilder.grid).
    const corners = u + v <= 1
      ? [vertex(row, column), vertex(row + 1, column), vertex(row, column + 1)]
      : [vertex(row, column + 1), vertex(row + 1, column), vertex(row + 1, column + 1)];
    const [p0, p1, p2] = corners as [Vector3, Vector3, Vector3];
    const e1 = { x: p1.x - p0.x, y: p1.y - p0.y, z: p1.z - p0.z };
    const e2 = { x: p2.x - p0.x, y: p2.y - p0.y, z: p2.z - p0.z };
    const n = { x: e1.y * e2.z - e1.z * e2.y, y: e1.z * e2.x - e1.x * e2.z, z: e1.x * e2.y - e1.y * e2.x };
    // Where the line out from the axis through the point meets that face.
    const origin = frame.point(atAxial, atAzimuth, 0);
    const out = frame.point(atAxial, atAzimuth, 1);
    const d = { x: out.x - origin.x, y: out.y - origin.y, z: out.z - origin.z };
    const reach = (n.x * (p0.x - origin.x) + n.y * (p0.y - origin.y) + n.z * (p0.z - origin.z)) / (n.x * d.x + n.y * d.y + n.z * d.z);
    return radius - reach;
  };
}

type Vector3 = { x: number; y: number; z: number };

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
import type { CourseDocument } from "./course-document";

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

/** A slab of ground: its centre, half-extents, and local axes. */
type CourseClearingPiece = {
  center: Vector3;
  forward: Vector3;
  halfExtents: Vector3;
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
 * or down to the course's level (y = 0) at the footprint's edge, easing
 * smoothly to nothing `COURSE_CLEARING_VERGE.width` out (no crease at
 * either end; corners rounded by distance to the footprint). A park's ground
 * is its floor, unchanged. `normal` is the ground's up, toward the axis.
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
    return -floor(edgeA, edgeS).y * (1 - t * t * (3 - 2 * t));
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
 * The field gate where a village's lane passes its fence: a five-bar timber
 * gate, closed, 3.66 m wide between square posts 3.9 m apart, its bottom
 * rail a few centimetres off the lane so it plainly bars a kart's way.
 */
export const COURSE_CLEARING_GATE = {
  bottom: 0.04,
  post: 0.2,
  postHeight: 1.4,
  postSpacing: 3.9,
  rail: [0.09, 0.035],
  stile: [0.1, 0.07],
  top: 1.18,
  topRail: [0.1, 0.07],
} as const;

/** The gate's angular span on the fence, in radians about the centre. */
function getGateSpan(enclosure: CourseDocument["enclosure"]) {
  const lane = getCourseClearingLane(enclosure);
  if (!lane) return null;
  const crossing = lane.at(lane.toFence);
  const centre = Math.atan2(crossing.s, crossing.a);
  const half = COURSE_CLEARING_GATE.postSpacing / 2 / COURSE_CLEARING_FENCE.radius;
  return { centre, from: centre - half, to: centre + half };
}

let cachedGround: { key: string; ground: ReturnType<typeof buildClearingGround> } | undefined;

/**
 * The floor of a course's clearing outside its footprint, from the habitat
 * model: the colliding slabs, and the mesh of their tops clipped to the
 * clearing's edge, in course coordinates. Null for a course without one.
 * Built once per page for the last enclosure asked for (a village's takes
 * tens of milliseconds), so the home screen can warm it; callers read it
 * and never change it.
 */
export function getCourseClearingGround(enclosure: CourseDocument["enclosure"]) {
  const key = JSON.stringify(enclosure);
  if (cachedGround?.key !== key) cachedGround = { key, ground: buildClearingGround(enclosure) };
  return cachedGround.ground;
}

function buildClearingGround(enclosure: CourseDocument["enclosure"]) {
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
  const acrossBreaks = breaks(-edge, edge, stripWidth, [s0, s1, ...(village ? [s0 - width, s1 + width] : [])]);
  // Shared along-axis breaks, so neighbouring strips meet vertex to vertex.
  const alongBreaks = breaks(-edge, edge, pieceLength, [a0, a1, ...(village ? [a0 - width, a1 + width] : [])]);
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

/**
 * A course's clearing fence, from the habitat model: its posts' and mesh
 * panels' geometry, in course coordinates, and its colliders. Null for a
 * course without a clearing.
 */
export function getCourseClearingFence(enclosure: CourseDocument["enclosure"]) {
  if (!enclosure.clearing) return null;
  const { floor, up } = getClearingFloor(enclosure);
  const fence = COURSE_CLEARING_FENCE;
  // An even count, so colliders span whole pairs of panels.
  const count =
    fence.colliderPanels *
    Math.round((2 * Math.PI * fence.radius) / fence.postSpacing / fence.colliderPanels);
  const stations = Array.from({ length: count }, (_, index) => {
    const angle = (2 * Math.PI * index) / count;
    const a = fence.radius * Math.cos(angle);
    const s = fence.radius * Math.sin(angle);
    return { base: floor(a, s), up: up(a, s) };
  });
  const station = (index: number) => stations[index % count]!;
  const at = (point: Vector3, direction: Vector3, distance: number) =>
    add(point, scaled(direction, distance));

  const posts = geometry();
  const panels = geometry();
  const colliders: CourseClearingPiece[] = [];
  // A village's lane passes through a gate: no mesh or posts across it,
  // though its colliders stay whole, as the gate is shut.
  const gate = getGateSpan(enclosure);
  const turn = (angle: number) => {
    const offset = (angle - (gate?.centre ?? 0)) % (2 * Math.PI);
    return offset > Math.PI ? offset - 2 * Math.PI : offset <= -Math.PI ? offset + 2 * Math.PI : offset;
  };
  const gateHalf = gate ? gate.to - gate.centre : 0;
  const onFence = (angle: number) => {
    const a = fence.radius * Math.cos(angle);
    const s = fence.radius * Math.sin(angle);
    return { base: floor(a, s), up: up(a, s) };
  };
  const repeat = COURSE_FENCE_MESH.size;
  const panel = (from: { base: Vector3; up: Vector3 }, to: { base: Vector3; up: Vector3 }, offset = 0) => {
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
  const step = (2 * Math.PI) / count;
  stations.forEach(({ base, up: postUp }, index) => {
    const next = station(index + 1);
    const angle = turn(index * step);
    const inGate = gate !== null && Math.abs(angle) < gateHalf;
    if (!inGate) {
      // A square post, its faces along and across the fence.
      const along = sub(next.base, station(index + count - 1).base);
      const tangent = scaled(along, 1 / length(along));
      const across = cross(tangent, postUp);
      const half = fence.post / 2;
      const corner = (x: number, z: number, height: number) =>
        at(at(at(base, tangent, x), across, z), postUp, height);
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
    }

    // The panel to the next post, or what of it lies either side of the
    // gate: mesh from a steel post to the gate's own.
    const end = angle + step;
    if (!gate || end <= -gateHalf || angle >= gateHalf) {
      panel({ base, up: postUp }, next);
    } else {
      if (angle < -gateHalf) panel({ base, up: postUp }, onFence(gate.from));
      if (end > gateHalf) {
        const from = onFence(gate.to);
        panel(from, next, length(sub(from.base, base)));
      }
    }

    if (index % fence.colliderPanels === 0) {
      const end = station(index + fence.colliderPanels);
      const chord = sub(end.base, base);
      const right = scaled(chord, 1 / length(chord));
      const middleUp = add(postUp, end.up);
      const colliderUp = sub(middleUp, scaled(right, dot(middleUp, right)));
      const unitUp = scaled(colliderUp, 1 / length(colliderUp));
      colliders.push({
        center: at(at(base, chord, 0.5), unitUp, fence.postHeight / 2),
        forward: cross(right, unitUp),
        halfExtents: {
          x: length(chord) / 2,
          y: fence.postHeight / 2,
          z: fence.colliderThickness / 2,
        },
        right,
        up: unitUp,
      });
    }
  });
  return { colliders, gate: gate ? getGateGeometry(onFence, gate) : null, panels, posts };
}

/**
 * The field gate's timber, in course coordinates: its two posts, and its
 * leaf of five rails between a heel and a head stile, braced from the foot
 * of the heel to the head of the latch end. UVs are metres, u along each
 * piece's grain.
 */
function getGateGeometry(
  onFence: (angle: number) => { base: Vector3; up: Vector3 },
  gate: { centre: number; from: number; to: number },
) {
  const g = COURSE_CLEARING_GATE;
  const { base, up } = onFence(gate.centre);
  const towards = sub(onFence(gate.to).base, onFence(gate.from).base);
  const tangent = scaled(towards, 1 / length(towards));
  const across = cross(tangent, up);
  const local = (x: number, y: number, z: number) =>
    add(add(add(base, scaled(tangent, x)), scaled(up, y)), scaled(across, z));
  const timber = geometry();
  // A beam centred at (x, y, z) about the gate's middle, `long` along its
  // grain at `angle` from level, `tall` across it in the gate's plane, and
  // `deep` through it.
  const beam = (x: number, y: number, angle: number, long: number, tall: number, deep: number, z = 0) => {
    const u = [Math.cos(angle), Math.sin(angle)];
    const v = [-Math.sin(angle), Math.cos(angle)];
    const point = (along: number, upward: number, through: number) =>
      local(x + u[0]! * along + v[0]! * upward, y + u[1]! * along + v[1]! * upward, z + through);
    const direction = (along: number, upward: number, through: number) =>
      add(add(scaled(tangent, u[0]! * along + v[0]! * upward), scaled(up, u[1]! * along + v[1]! * upward)), scaled(across, through));
    const [l, t, d] = [long / 2, tall / 2, deep / 2];
    const side = (normal: Vector3, corners: [Vector3, Vector3, Vector3, Vector3], width: number, height: number) =>
      addQuad(timber, corners, normal, [[0, 0], [width, 0], [width, height], [0, height]]);
    // Faces along the grain: front, back, top, and bottom.
    side(direction(0, 0, 1), [point(-l, -t, d), point(l, -t, d), point(l, t, d), point(-l, t, d)], long, tall);
    side(direction(0, 0, -1), [point(-l, -t, -d), point(l, -t, -d), point(l, t, -d), point(-l, t, -d)], long, tall);
    side(direction(0, 1, 0), [point(-l, t, -d), point(l, t, -d), point(l, t, d), point(-l, t, d)], long, deep);
    side(direction(0, -1, 0), [point(-l, -t, -d), point(l, -t, -d), point(l, -t, d), point(-l, -t, d)], long, deep);
    // End grain.
    side(direction(-1, 0, 0), [point(-l, -t, -d), point(-l, t, -d), point(-l, t, d), point(-l, -t, d)], tall, deep);
    side(direction(1, 0, 0), [point(l, -t, -d), point(l, t, -d), point(l, t, d), point(l, -t, d)], tall, deep);
  };
  const half = g.postSpacing / 2;
  const upright = Math.PI / 2;
  // Posts, set into the ground.
  for (const x of [-half, half]) beam(x, g.postHeight / 2 - 0.05, upright, g.postHeight + 0.1, g.post, g.post);
  // The leaf hangs a little clear of each post.
  const heel = -half + g.post / 2 + 0.04 + g.stile[0] / 2;
  const head = half - g.post / 2 - 0.04 - g.stile[0] / 2;
  const stileLength = g.top - g.bottom;
  for (const x of [heel, head]) beam(x, (g.top + g.bottom) / 2, upright, stileLength, g.stile[0], g.stile[1]);
  const railLength = head - heel + g.stile[0];
  // Five rails evenly spaced: the bottom, three between, and the top.
  const low = g.bottom + g.rail[0] / 2;
  const high = g.top - g.topRail[0] / 2;
  for (let k = 0; k < 4; k++) {
    beam((heel + head) / 2, low + ((high - low) * k) / 4, 0, railLength, g.rail[0], g.rail[1]);
  }
  beam((heel + head) / 2, high, 0, railLength, g.topRail[0], g.topRail[1]);
  // The brace, in compression, from the heel's foot to the head's top,
  // bolted across the rails' inner face.
  const rise = g.top - g.bottom - 0.2;
  const run = head - heel - g.stile[0];
  beam((heel + head) / 2, (g.top + g.bottom) / 2, Math.atan2(rise, run), Math.hypot(rise, run), g.rail[0], g.rail[1], -g.rail[1]);
  return timber;
}

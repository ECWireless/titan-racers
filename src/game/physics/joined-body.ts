import type * as pc from "playcanvas";

import type { Position3 } from "../contracts";

/** One box of a still body joined from many (course-joined-solids.ts), in course space. */
export type JoinedPiece = Readonly<{
  center: Position3;
  forward: Position3;
  halfExtents: Position3;
  /** What it is, where a hit on it is told from one on the rest. */
  name?: string;
  right: Position3;
  /** The surface wheels on its top drive on, by its name (CourseSurfaceResolver). */
  surface?: string;
  up: Position3;
}>;

/**
 * How far under a joined box's top a wheel's hit still counts as on it, in
 * meters: the millimeter a body of one box allows (drivable-surface-support.ts),
 * which Ammo's hits do come to, and a twentieth more, for a point a kilometer
 * out is known to no better in single precision.
 */
const TOP_FACE_TOLERANCE_METERS = 0.00105;

/**
 * How much farther than the nearest box one may be, and its top still be what
 * was met: Ammo finds a point to about a millimeter, so where two boxes meet,
 * a hit on one's top may lie nearer its neighbor's side.
 */
const TOP_REACH_METERS = 0.002;

/**
 * How far under a box's top a point on it may come, in meters: a kart presses
 * its wheels that far in, down to the top of a box this one laps over.
 */
const TOP_PRESS_METERS = 0.0015;

/** How near a top a point is on it exactly, in meters: about what single precision leaves of one hundreds of meters out. */
const TOP_ROUNDING_METERS = 0.00002;

const joinedPieces = new WeakMap<pc.Entity, JoinedPiece[]>();

export function addJoinedPiece(entity: pc.Entity, piece: JoinedPiece) {
  const pieces = joinedPieces.get(entity);
  if (pieces) pieces.push(piece);
  else joinedPieces.set(entity, [piece]);
}

/**
 * The box of a joined body that a sweep or a contact met at `worldPoint`,
 * which Ammo does not say: the one whose surface the point lies on, the
 * nearest to it; but where the point is on the top of another as near,
 * that one, for a wheel is carried by tops alone (`onTop`). Of boxes that
 * lap there, it is the one whose top the point is on exactly, as Ammo puts
 * most; or if it is pressed under, the highest, though it be nearer a covered
 * one's top. Null for a body that is not joined.
 */
export function findJoinedPiece(
  entity: pc.Entity,
  worldPoint: Position3,
): { onTop: boolean; piece: JoinedPiece } | null {
  const pieces = joinedPieces.get(entity);
  if (!pieces) return null;
  let met: JoinedPiece | null = null;
  let nearest = Infinity;
  let top: JoinedPiece | null = null;
  let nearestTop = Infinity;
  // Of the boxes within whose sides the point is, the one it is on exactly, or the highest there.
  let lapping: JoinedPiece | null = null;
  let lappingOver = Infinity;
  for (const piece of pieces) {
    const { center, forward, halfExtents, right, up } = piece;
    const x = worldPoint.x - center.x;
    const y = worldPoint.y - center.y;
    const z = worldPoint.z - center.z;
    const height = x * up.x + y * up.y + z * up.z;
    const overX = Math.abs(x * right.x + y * right.y + z * right.z) - halfExtents.x;
    const overY = Math.abs(height) - halfExtents.y;
    const overZ = Math.abs(x * forward.x + y * forward.y + z * forward.z) - halfExtents.z;
    const outX = Math.max(overX, 0);
    const outY = Math.max(overY, 0);
    const outZ = Math.max(overZ, 0);
    const outside = Math.sqrt(outX * outX + outY * outY + outZ * outZ);
    const away = outside > 0 ? outside : -Math.max(overX, overY, overZ);
    if (away < nearest) {
      nearest = away;
      met = piece;
    }
    if (height <= 0 || overY < -TOP_PRESS_METERS) continue;
    if (overY >= -TOP_FACE_TOLERANCE_METERS && away < nearestTop) {
      nearestTop = away;
      top = piece;
    }
    const over = Math.abs(overY) <= TOP_ROUNDING_METERS ? -1 : overY;
    if (overX <= TOP_ROUNDING_METERS && overZ <= TOP_ROUNDING_METERS && over < lappingOver) {
      lappingOver = over;
      lapping = piece;
    }
  }
  if (top && nearestTop <= nearest + TOP_REACH_METERS) return { onTop: true, piece: lapping ?? top };
  return met && { onTop: false, piece: met };
}

import type { Vector3 } from "../enclosure/island-three";

type Quaternion = { w: number; x: number; y: number; z: number };

/**
 * One rigid move of everything a race keeps in course coordinates, made when
 * its kart goes from one course's coordinates to another's: each function
 * turns what it is given, in place, and gives it back. Worked out in double
 * precision, so a kart a kilometer from either origin lands where it was to
 * well under a millimeter.
 */
export type RigidTurn = {
  /** A direction, a velocity, or a spin. */
  direction<V extends Vector3>(vector: V): V;
  /** A place. */
  point<V extends Vector3>(place: V): V;
  /** A turn held in the old coordinates. */
  rotation<Q extends Quaternion>(rotation: Q): Q;
};

type Axes = { forward: Vector3; origin: Vector3; right: Vector3; up: Vector3 };

/** The move that takes `from`'s origin and axes (square, of unit length) to `to`'s. */
export function createRigidTurn(from: Axes, to: Axes): RigidTurn {
  const direction = <V extends Vector3>(vector: V) => {
    const along = ({ x, y, z }: Vector3) => vector.x * x + vector.y * y + vector.z * z;
    const [r, u, f] = [along(from.right), along(from.up), along(from.forward)];
    vector.x = to.right.x * r + to.up.x * u + to.forward.x * f;
    vector.y = to.right.y * r + to.up.y * u + to.forward.y * f;
    vector.z = to.right.z * r + to.up.z * u + to.forward.z * f;
    return vector;
  };
  // Its own turn as a quaternion, from where it takes the three axes.
  const [x, y, z] = [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }].map(direction) as [Vector3, Vector3, Vector3];
  const turn = toQuaternion(x, y, z);
  return {
    direction,
    point(place) {
      place.x -= from.origin.x;
      place.y -= from.origin.y;
      place.z -= from.origin.z;
      direction(place);
      place.x += to.origin.x;
      place.y += to.origin.y;
      place.z += to.origin.z;
      return place;
    },
    rotation(rotation) {
      const { w, x: qx, y: qy, z: qz } = rotation;
      rotation.w = turn.w * w - turn.x * qx - turn.y * qy - turn.z * qz;
      rotation.x = turn.w * qx + turn.x * w + turn.y * qz - turn.z * qy;
      rotation.y = turn.w * qy - turn.x * qz + turn.y * w + turn.z * qx;
      rotation.z = turn.w * qz + turn.x * qy - turn.y * qx + turn.z * w;
      return rotation;
    },
  };
}

/** The quaternion of a turn that takes the three axes to `x`, `y`, and `z`: worked out from its largest part, so it holds for a half turn too. */
function toQuaternion(x: Vector3, y: Vector3, z: Vector3): Quaternion {
  const parts = [1 + x.x + y.y + z.z, 1 + x.x - y.y - z.z, 1 - x.x + y.y - z.z, 1 - x.x - y.y + z.z];
  const most = parts.indexOf(Math.max(...parts));
  const s = 2 * Math.sqrt(parts[most]!);
  if (most === 0) return { w: s / 4, x: (y.z - z.y) / s, y: (z.x - x.z) / s, z: (x.y - y.x) / s };
  if (most === 1) return { w: (y.z - z.y) / s, x: s / 4, y: (y.x + x.y) / s, z: (z.x + x.z) / s };
  if (most === 2) return { w: (z.x - x.z) / s, x: (y.x + x.y) / s, y: s / 4, z: (z.y + y.z) / s };
  return { w: (x.y - y.x) / s, x: (z.x + x.z) / s, y: (z.y + y.z) / s, z: s / 4 };
}

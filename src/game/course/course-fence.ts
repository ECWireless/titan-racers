// A village's close-board fence, drawn in the `fence` finish: its boarded
// runs, its posts, its capping, and a gate's leaves, each a plain box the
// finish's shader dresses (course-surface-materials.ts, FENCE_ALBEDO). The
// pieces share one finish, so they draw in one batch; each piece's mesh
// tells the shader what it is in its second UVs, which every vertex of the
// piece carries alike: x, the piece's kind (FENCE_PIECE_CODE), and y, 1 when
// its length runs along world z, else 0. No PlayCanvas import, so the
// geometry is tested apart from a browser.
import type { CourseMeshGeometry } from "./course-bevel";

type Vec3 = { x: number; y: number; z: number };

/**
 * A fence piece's kind, by its size: an upright post at most 15 cm across
 * either way; a capping rail at most 6 cm deep; a gate's leaf, upright and
 * under 2 m long; and the rest, boarded runs of fence.
 */
export type CourseFencePiece = "run" | "post" | "capping" | "leaf";

/** Each kind's code in the shader's second UVs. */
export const FENCE_PIECE_CODE: Record<CourseFencePiece, number> = { run: 0, post: 1, capping: 2, leaf: 3 };

/** A post's widest side; a capping's greatest depth; a leaf's greatest length. */
export const FENCE_PIECE_LIMITS = { post: 0.15, capping: 0.06, leaf: 2 } as const;

/** A fence box's world extents across x and z, turned about y by its yaw in degrees. */
function horizontalExtents(scale: Vec3, yaw: number) {
  const [cos, sin] = [Math.abs(Math.cos((yaw * Math.PI) / 180)), Math.abs(Math.sin((yaw * Math.PI) / 180))];
  return { x: cos * scale.x + sin * scale.z, z: sin * scale.x + cos * scale.z };
}

/** What a fence box is, by its size (CourseFencePiece). */
export function getCourseFencePiece(scale: Vec3): CourseFencePiece {
  if (scale.x <= FENCE_PIECE_LIMITS.post && scale.z <= FENCE_PIECE_LIMITS.post && scale.y > FENCE_PIECE_LIMITS.post) return "post";
  if (scale.y <= FENCE_PIECE_LIMITS.capping) return "capping";
  return Math.max(scale.x, scale.z) < FENCE_PIECE_LIMITS.leaf ? "leaf" : "run";
}

// A unit box's faces: each outward normal, then two edges whose cross
// product it is, so its triangles wind outward (as build-rough-course.ts's).
const FACES = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
] as const;

/**
 * A fence box, unit-sized for its entity to scale, with the engine box's
 * streams (positions, normals, two UV sets) so it batches with the rest of
 * its finish. Its first UVs are the unit face's corners, as the engine's
 * are; its second say what the piece is (see above). The shader draws from
 * world positions, so the piece's size and place need no UVs of their own.
 */
export function createCourseFenceGeometry(scale: Vec3, rotation: Vec3): CourseMeshGeometry & { uvs1: number[] } {
  const piece = getCourseFencePiece(scale);
  const extents = horizontalExtents(scale, rotation.y);
  const alongZ = extents.z > extents.x ? 1 : 0;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const uvs1: number[] = [];
  const indices: number[] = [];
  for (const [normal, a, b] of FACES) {
    const first = positions.length / 3;
    for (const [s, t] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ] as const) {
      for (let axis = 0; axis < 3; axis++) positions.push(normal[axis]! * 0.5 + a[axis]! * s + b[axis]! * t);
      normals.push(...normal);
      uvs.push(s + 0.5, t + 0.5);
      uvs1.push(FENCE_PIECE_CODE[piece], alongZ);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  return { indices, normals, positions, uvs, uvs1 };
}

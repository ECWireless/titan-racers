import type * as pc from "playcanvas";

// Pose arithmetic shared by a course's moving pieces (doors, loose things).

export type Vec3 = { x: number; y: number; z: number };
export type Quaternion = { w: number; x: number; y: number; z: number };

/** a·b: b's turn, then a's. */
export function multiply(a: Quaternion, b: Quaternion): Quaternion {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

export const conjugate = ({ w, x, y, z }: Quaternion): Quaternion => ({ w, x: -x, y: -y, z: -z });

/** v turned by q. */
export function rotate({ w, x, y, z }: Quaternion, v: Vec3): Vec3 {
  // v + 2w(u × v) + 2u × (u × v), for u the quaternion's vector part.
  const cx = y * v.z - z * v.y;
  const cy = z * v.x - x * v.z;
  const cz = x * v.y - y * v.x;
  return {
    x: v.x + 2 * (w * cx + y * cz - z * cy),
    y: v.y + 2 * (w * cy + z * cx - x * cz),
    z: v.z + 2 * (w * cz + x * cy - y * cx),
  };
}

/** The few Ammo constructors an Ammo transform takes. */
type AmmoTransformApi<T> = {
  btQuaternion: new (x: number, y: number, z: number, w: number) => object;
  btTransform: new () => T;
  btVector3: new (x: number, y: number, z: number) => object;
  destroy(object: object): void;
};

/** A new Ammo transform at a pose; the caller destroys it. */
export function ammoTransform<
  T extends { setIdentity(): void; setOrigin(origin: object): void; setRotation(rotation: object): void },
>(ammo: AmmoTransformApi<T>, origin: Vec3, rotation: Quaternion): T {
  const result = new ammo.btTransform();
  const vector = new ammo.btVector3(origin.x, origin.y, origin.z);
  const quaternion = new ammo.btQuaternion(rotation.x, rotation.y, rotation.z, rotation.w);
  result.setIdentity();
  result.setOrigin(vector);
  result.setRotation(quaternion);
  ammo.destroy(vector);
  ammo.destroy(quaternion);
  return result;
}

/**
 * Moves an entity under a body, keeping its world pose. PlayCanvas's
 * reparent keeps the local pose; a carried part keeps its world pose, and
 * its own scale under the unscaled body.
 */
export function carry(body: pc.Entity, entity: pc.Entity) {
  const position = entity.getPosition().clone();
  const rotation = entity.getRotation().clone();
  entity.reparent(body);
  entity.setPosition(position);
  entity.setRotation(rotation);
}

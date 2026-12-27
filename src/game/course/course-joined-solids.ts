import * as pc from "playcanvas";

import { addJoinedPiece, type JoinedPiece } from "../physics/joined-body";
import { finishSteps, type Steps } from "../runtime/frame-jobs";

type AmmoShape = object;
type AmmoVector3 = { setValue(x: number, y: number, z: number): void };
type AmmoTransform = {
  setIdentity(): void;
  setOrigin(origin: AmmoVector3): void;
  setRotation(rotation: AmmoQuaternion): void;
};
type AmmoQuaternion = { setValue(x: number, y: number, z: number, w: number): void };
type AmmoJoinApi = {
  btBoxShape: new (halfExtents: AmmoVector3) => AmmoShape;
  btQuaternion: new (x: number, y: number, z: number, w: number) => AmmoQuaternion;
  btTransform: new () => AmmoTransform;
  btVector3: new (x: number, y: number, z: number) => AmmoVector3;
  destroy(allocation: object): void;
};
type AmmoJoinWorld = { updateSingleAabb(body: object): void };

/** What a body's boxes have in common: how it feels, what meets it, and what it is called. */
export type JoinedBodyKind = Readonly<{
  friction: number;
  group: number;
  mask: number;
  name: string;
  rollingFriction: number;
  /** What the chase camera knows it by; none for what it looks past. */
  tag: "drivable-surface" | "obstacle" | null;
}>;

/**
 * How many boxes a body holds at most. A wheel's sweep tries every box of
 * each body whose bounds it meets, about a microsecond each on a desktop.
 */
const MOST_BOXES = 64;

/**
 * Still boxes joined into a few bodies. The physics library works out every
 * body's bounds at each step, still ones too, so with a body a box a road's
 * thousands of them cost each step more than all else in the course; a
 * joined body costs a step what one box does. Friction, what meets it, and
 * the camera's tag are a body's, so only boxes alike in those may share one.
 *
 * Boxes may be added at any time, and hold karts from that moment.
 */
export function createJoinedSolids(app: pc.AppBase, root: pc.Entity) {
  // The body each key's next box goes in, and every body.
  const open = new Map<string, { count: number; entity: pc.Entity; origin: pc.Vec3 }>();
  const bodies: pc.Entity[] = [];
  const boxes: AmmoShape[] = [];
  const axes = new pc.Mat4();
  const rotation = new pc.Quat();
  // Null where the physics library is not loaded (a node spec's scene).
  const ammo = (globalThis as typeof globalThis & { Ammo?: AmmoJoinApi }).Ammo ?? null;
  let scratch = ammo && {
    quaternion: new ammo.btQuaternion(0, 0, 0, 1),
    transform: new ammo.btTransform(),
    vector: new ammo.btVector3(0, 0, 0),
  };

  /** Adds a box to a body's shape, set from the body's origin. */
  const addBox = (entity: pc.Entity, origin: pc.Vec3, { center, forward, halfExtents, right, up }: JoinedPiece) => {
    if (!ammo || !scratch) return;
    const { quaternion, transform, vector } = scratch;
    vector.setValue(halfExtents.x, halfExtents.y, halfExtents.z);
    const box = new ammo.btBoxShape(vector);
    boxes.push(box);
    axes.data.set([right.x, right.y, right.z, 0, up.x, up.y, up.z, 0, forward.x, forward.y, forward.z, 0, 0, 0, 0, 1]);
    rotation.setFromMat4(axes);
    quaternion.setValue(rotation.x, rotation.y, rotation.z, rotation.w);
    vector.setValue(center.x - origin.x, center.y - origin.y, center.z - origin.z);
    transform.setIdentity();
    transform.setOrigin(vector);
    transform.setRotation(quaternion);
    (entity.collision!.shape as { addChildShape(transform: AmmoTransform, shape: AmmoShape): void }).addChildShape(transform, box);
  };

  return {
    /**
     * Adds a box to the body of its `key`, or to a new one of the `kind` it
     * gives, named then. Boxes of one key are alike in kind, and lie near
     * each other: a wheel's sweep tries all of them.
     */
    add(piece: JoinedPiece, key: string, kind: () => JoinedBodyKind) {
      const joined = open.get(key);
      if (joined && joined.count < MOST_BOXES) {
        joined.count += 1;
        addBox(joined.entity, joined.origin, piece);
        addJoinedPiece(joined.entity, piece);
        // Its bounds now, not at the next step: a wheel may ask for the box before then.
        const body = joined.entity.rigidbody?.body as object | undefined;
        if (body) (app.systems.rigidbody!.dynamicsWorld as unknown as AmmoJoinWorld).updateSingleAabb(body);
        return;
      }
      const { friction, group, mask, name, rollingFriction, tag } = kind();
      const entity = new pc.Entity(name);
      // A whole meter, which single precision keeps exactly.
      const origin = new pc.Vec3(Math.round(piece.center.x), Math.round(piece.center.y), Math.round(piece.center.z));
      entity.setPosition(origin);
      if (tag) entity.tags.add(tag);
      // In the scene before its shape is made: PlayCanvas makes a compound's anew, empty, when it is put in.
      root.addChild(entity);
      entity.addComponent("collision", { type: "compound" });
      addBox(entity, origin, piece);
      addJoinedPiece(entity, piece);
      entity.addComponent("rigidbody", { friction, group, mask, restitution: 0, rollingFriction, type: pc.BODYTYPE_STATIC });
      open.set(key, { count: 1, entity, origin });
      bodies.push(entity);
    },
    /** Takes all of it away, a body a step; nothing may be added from then on. */
    *dropSteps(): Steps {
      open.clear();
      // Each body and its joined shape first, then the boxes it was joined from.
      while (bodies.length > 0) {
        yield "drop joined body";
        bodies.pop()!.destroy();
      }
      if (!ammo || !scratch) return;
      while (boxes.length > 0) {
        yield "drop joined boxes";
        for (const box of boxes.splice(-MOST_BOXES)) ammo.destroy(box);
      }
      for (const allocation of Object.values(scratch)) ammo.destroy(allocation);
      scratch = null;
    },
    destroy() {
      finishSteps(this.dropSteps());
    },
  };
}

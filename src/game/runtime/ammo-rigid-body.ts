import type * as pc from "playcanvas";

import type { Position3 } from "../contracts";
import type { RigidTurn } from "../physics/rigid-turn";

type AmmoRigidBody = {
  getWorldTransform: () => AmmoTransform;
  setCenterOfMassTransform: (transform: AmmoTransform) => void;
  setCcdMotionThreshold: (threshold: number) => void;
  setCcdSweptSphereRadius: (radius: number) => void;
  setMassProps: (mass: number, inertia: AmmoVector3) => void;
  updateInertiaTensor: () => void;
};

export type RigidBodyCcdConfig = {
  motionThreshold: number;
  sweptSphereRadius: number;
};

const ccdConfigurations = new WeakMap<pc.Entity, RigidBodyCcdConfig>();

type AmmoVector3 = object;
type AmmoPlace = { setValue(...parts: number[]): void; w(): number; x(): number; y(): number; z(): number };
type AmmoTransform = {
  getOrigin(): AmmoPlace;
  getRotation(): AmmoPlace;
  setRotation(rotation: AmmoPlace): void;
};

type AmmoApi = {
  btVector3: new (x: number, y: number, z: number) => AmmoVector3;
  destroy: (allocation: AmmoVector3) => void;
};

export function calculateBoxInertia(
  mass: number,
  dimensions: Position3,
): Position3 {
  const factor = mass / 12;

  return {
    x: factor * (dimensions.y ** 2 + dimensions.z ** 2),
    y: factor * (dimensions.x ** 2 + dimensions.z ** 2),
    z: factor * (dimensions.x ** 2 + dimensions.y ** 2),
  };
}

export function setExplicitRigidBodyInertia(
  entity: pc.Entity,
  mass: number,
  inertia: Position3,
) {
  const rigidBody = entity.rigidbody;
  const body = rigidBody?.body as AmmoRigidBody | undefined;
  const ammo = (globalThis as typeof globalThis & { Ammo?: AmmoApi }).Ammo;

  if (!rigidBody || !body || !ammo) {
    throw new Error(
      `Entity ${entity.name} requires an initialized Ammo rigid body`,
    );
  }

  // Ammo allocations are not garbage-collected. This adapter owns and destroys
  // the temporary vector before returning; no Ammo object escapes this boundary.
  const ammoInertia = new ammo.btVector3(inertia.x, inertia.y, inertia.z);

  try {
    body.setMassProps(mass, ammoInertia);
    body.updateInertiaTensor();
    rigidBody.activate();
  } finally {
    ammo.destroy(ammoInertia);
  }
}

export function configureRigidBodyCcd(
  entity: pc.Entity,
  configuration: RigidBodyCcdConfig,
) {
  const rigidBody = entity.rigidbody;
  const body = rigidBody?.body as AmmoRigidBody | undefined;

  if (!rigidBody || !body) {
    throw new Error(
      `Entity ${entity.name} requires an initialized Ammo rigid body`,
    );
  }

  if (
    !Number.isFinite(configuration.motionThreshold) ||
    configuration.motionThreshold < 0 ||
    !Number.isFinite(configuration.sweptSphereRadius) ||
    configuration.sweptSphereRadius <= 0
  ) {
    throw new Error(
      "CCD configuration requires a non-negative threshold and positive radius",
    );
  }

  body.setCcdMotionThreshold(configuration.motionThreshold);
  body.setCcdSweptSphereRadius(configuration.sweptSphereRadius);
  rigidBody.activate();
  ccdConfigurations.set(entity, { ...configuration });
}

/**
 * Moves a moving body, with its speeds, by one rigid turn, as if it had
 * always been there. Not by `teleport`: an entity is drawn a step behind its
 * body, so setting the body where the entity is takes a step's travel off it.
 */
export function turnRigidBody(entity: pc.Entity, { direction, point, rotation }: RigidTurn) {
  const rigidBody = entity.rigidbody;
  const body = rigidBody?.body as AmmoRigidBody | undefined;

  if (!rigidBody || !body) {
    throw new Error(
      `Entity ${entity.name} requires an initialized Ammo rigid body`,
    );
  }

  const velocity = direction(rigidBody.linearVelocity.clone());
  const spin = direction(rigidBody.angularVelocity.clone());
  const transform = body.getWorldTransform();
  const origin = transform.getOrigin();
  const at = point({ x: origin.x(), y: origin.y(), z: origin.z() });
  const facing = transform.getRotation();
  const turned = rotation({ w: facing.w(), x: facing.x(), y: facing.y(), z: facing.z() });
  origin.setValue(at.x, at.y, at.z);
  facing.setValue(turned.x, turned.y, turned.z, turned.w);
  transform.setRotation(facing);
  rigidBody.linearVelocity = velocity;
  rigidBody.angularVelocity = spin;
  // Its inertia turned with it too, and what it is drawn from.
  body.setCenterOfMassTransform(transform);
  entity.setPosition(point(entity.getPosition().clone()));
  entity.setRotation(rotation(entity.getRotation().clone()));
  rigidBody.activate();
}

export function getRigidBodyCcdConfiguration(entity: pc.Entity) {
  const configuration = ccdConfigurations.get(entity);

  return configuration ? { ...configuration } : null;
}

import * as pc from "playcanvas";

import type {
  DrivingInput,
  KartController,
  KartControllerState,
} from "../contracts";
import type { WorldEnvironment } from "../physics/world-environment";
import type { RigidTurn } from "../physics/rigid-turn";
import {
  createHabitatField,
  hasFallenOut,
  getLevelRotation,
  type HabitatField,
} from "../physics/rotating-habitat";
import type { CourseEnclosure } from "../enclosure/island-three";
import type { CourseSurfaceResolver } from "../course/course-surface-resolver";
import { getDrivableTop } from "../physics/drivable-surface-support";
import {
  allocateDriveForce,
  getRequestedDriveForce,
} from "./kart-drive-model";
import {
  getAerodynamicDragForce,
  getRollingResistanceForce,
} from "./kart-coasting-model";
import {
  allocateServiceBrakeForce,
  BRAKE_REVERSE_TRANSITION_SPEED,
  getRequestedBrakingForce,
} from "./kart-brake-model";
import { getSuspensionLoad } from "./kart-suspension-model";
import {
  getGroundedHeaveDampingImpulse,
  getGroundedRollDampingLocalTorqueImpulse,
} from "./kart-grounded-roll-damping";
import {
  getRestSettlingLocalTorqueImpulse,
  isRestSettlingEligible,
} from "./kart-rest-settling";
import {
  getAckermannWheelSteerAngle,
  getActualTurnRadius,
  getGeometricTurnRadius,
  getMaximumSteerAngle,
  getSteeringResponseRate,
  type KartSteeringGeometry,
} from "./kart-steering";
import {
  getLoadDerivedCorneringStiffness,
  getLoadSensitiveGripCoefficient,
  getRequestedLateralTireForce,
  getTireGripCoefficient,
  getTireSlipAngle,
  TRAILING_AXLE_GRIP_SAFETY_RATIO,
} from "./kart-tire-model";
import type { KartPhysicalProfile } from "./kart-physical-profile";
import type { KartInertiaTensor } from "./kart-principal-axes";
import {
  resolveTireSurfaceInteraction,
  type SurfaceMaterialReference,
  type TireCompoundReference,
  type TireSurfaceInteractionProfile,
} from "./tire-surface-interaction";
import { turnRigidBody } from "../runtime/ammo-rigid-body";
import {
  AmmoWheelSweep,
  requireAmmoDynamicsWorld,
} from "../runtime/ammo-wheel-sweep";

export type DynamicWheel = {
  assemblyPosition: pc.Vec3;
  driven: boolean;
  localPosition: pc.Vec3;
  localSuspensionDirection: pc.Vec3;
  maximumSuspensionTravel: number;
  name: string;
  pivot: pc.Entity;
  radius: number;
  restSuspensionCompression: number;
  steered: boolean;
  width: number;
};

type DynamicKartControllerOptions = {
  app: pc.Application;
  assemblyFrame: pc.Entity;
  enclosure: CourseEnclosure;
  environment: WorldEnvironment;
  fallResetY: number;
  kart: pc.Entity;
  localInertia: KartInertiaTensor;
  mass: number;
  onFallReset: () => void;
  physicalProfile: KartPhysicalProfile;
  steeringGeometry: KartSteeringGeometry;
  /** The kart's tires, for surfaces other than pavement. */
  tireCompound: TireCompoundReference;
  /** The kart's tires on pavement. */
  tireSurfaceInteraction: TireSurfaceInteractionProfile;
  surfaceResolver: CourseSurfaceResolver;
  wheels: readonly DynamicWheel[];
};

type SupportedWheelForceState = {
  handbrakeForce: number;
  lateralForce: number;
  longitudinalForce: number;
  maximumTireForce: number;
  relativePoint: pc.Vec3;
  telemetry: DynamicWheelTelemetry;
  wheel: DynamicWheel;
  wheelForward: pc.Vec3;
  wheelRight: pc.Vec3;
};

const MINIMUM_WHEEL_SUPPORT_ALIGNMENT = 0.25;

export type DynamicKartControllerState = KartControllerState & {
  actualTurnRadius: number | null;
  geometricTurnRadius: number | null;
  /** Habitat gravity at the center of mass, m/s². */
  localGravity: number;
  /** Unit up at the center of mass: toward the habitat axis. */
  localUp: pc.Vec3;
  maximumSteerAngle: number;
  supportCount: number;
  supportEntityNames: string[];
  supportedWheelNames: string[];
  wheelTelemetry: DynamicWheelTelemetry[];
  yawRate: number;
};

export type DynamicWheelTelemetry = {
  appliedLateralTireForce: number;
  appliedTireForce: number;
  assemblyHubY: number;
  driven: boolean;
  gripCoefficient: number;
  contactNormal: pc.Vec3 | null;
  /** World point on the drivable surface under the wheel. Presentation only. */
  contactPoint: pc.Vec3 | null;
  lateralSpeed: number;
  /**
   * Braking on the wheel exceeds its tire's grip, so a real wheel would stop
   * turning. Presentation only.
   */
  locked: boolean;
  longitudinalSpeed: number;
  name: string;
  surfaceName: string | null;
  surfaceMaterial: SurfaceMaterialReference | null;
  suspensionCompression: number;
  suspensionLoad: number;
  suspensionTravel: number;
  sweepFraction: number | null;
  slipAngle: number;
  steerAngle: number;
  supported: boolean;
  tireForceUtilization: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function approachValue(current: number, target: number, maxDelta: number) {
  if (current < target) {
    return Math.min(current + maxDelta, target);
  }

  return Math.max(current - maxDelta, target);
}

function requireRigidBody(entity: pc.Entity) {
  const rigidBody = entity.rigidbody;

  if (!rigidBody) {
    throw new Error(`Entity ${entity.name} requires a rigid-body component`);
  }

  return rigidBody;
}

export class DynamicKartController implements KartController {
  readonly state: DynamicKartControllerState = {
    actualTurnRadius: null,
    geometricTurnRadius: null,
    localGravity: 0,
    localUp: new pc.Vec3(0, 1, 0),
    maximumSteerAngle: 0,
    speed: 0,
    steerAngle: 0,
    supportCount: 0,
    supportEntityNames: [],
    supportedWheelNames: [],
    verticalVelocity: 0,
    wheelTelemetry: [],
    yawRate: 0,
  };

  private physicalProfile: KartPhysicalProfile;
  private environment: WorldEnvironment;
  // The course the kart is on (setCourse).
  private enclosure!: CourseEnclosure;
  private habitatField!: HabitatField;
  private surfaceResolver!: CourseSurfaceResolver;
  private readonly localGravityVector = new pc.Vec3(0, -9.81, 0);
  private tireSurfaceInteraction: TireSurfaceInteractionProfile;
  private readonly drivenWheelCount: number;
  private readonly steeringCenterX: number;
  private readonly wheelSweeps = new Map<string, AmmoWheelSweep>();
  private destroyed = false;

  constructor(private readonly options: DynamicKartControllerOptions) {
    this.physicalProfile = options.physicalProfile;
    this.environment = options.environment;
    this.tireSurfaceInteraction = options.tireSurfaceInteraction;
    this.drivenWheelCount = options.wheels.filter(
      (wheel) => wheel.driven,
    ).length;
    const steeredWheels = options.wheels.filter((wheel) => wheel.steered);
    this.steeringCenterX =
      steeredWheels.reduce(
        (total, wheel) => total + wheel.assemblyPosition.x,
        0,
      ) / steeredWheels.length;

    if (this.drivenWheelCount === 0) {
      throw new Error("Dynamic kart requires at least one driven wheel");
    }
    if (steeredWheels.length === 0) {
      throw new Error("Dynamic kart requires at least one steered wheel");
    }

    const dynamicsWorld = requireAmmoDynamicsWorld(options.app);
    for (const wheel of options.wheels) {
      this.wheelSweeps.set(
        wheel.name,
        new AmmoWheelSweep(
          dynamicsWorld,
          wheel.radius,
          wheel.width * 0.5,
        ),
      );
    }
    this.setCourse(options.enclosure, options.surfaceResolver);
  }

  /** Puts the kart on a course: its habitat, whose gravity acts at once, and its ground. */
  setCourse(enclosure: CourseEnclosure, surfaceResolver: CourseSurfaceResolver) {
    this.enclosure = enclosure;
    this.surfaceResolver = surfaceResolver;
    this.setEnvironment(this.environment);
  }

  /**
   * Moves the kart, just as it is, into another course's coordinates: its
   * place, its speeds, and what it knows of its wheels' ground (setCourse
   * gives it that course's own).
   */
  turn(move: RigidTurn) {
    const { direction, point } = move;
    turnRigidBody(this.options.kart, move);
    direction(this.state.localUp);
    for (const { contactNormal, contactPoint } of this.state.wheelTelemetry) {
      if (contactNormal) direction(contactNormal);
      if (contactPoint) point(contactPoint);
    }
  }

  get habitat() {
    return this.habitatField;
  }

  destroy() {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.wheelSweeps.forEach((sweep) => sweep.destroy());
    this.wheelSweeps.clear();
  }

  reset() {
    const rigidBody = requireRigidBody(this.options.kart);

    rigidBody.linearVelocity = pc.Vec3.ZERO;
    rigidBody.angularVelocity = pc.Vec3.ZERO;
    rigidBody.activate();
    this.state.actualTurnRadius = null;
    this.state.speed = 0;
    this.state.supportCount = 0;
    this.state.geometricTurnRadius = null;
    this.state.supportEntityNames = [];
    this.state.supportedWheelNames = [];
    this.state.verticalVelocity = 0;
    this.state.wheelTelemetry = [];
    this.state.yawRate = 0;
    this.state.maximumSteerAngle = getMaximumSteerAngle(
      0,
      this.physicalProfile.steering,
      this.tireSurfaceInteraction,
      this.state.localGravity,
      this.options.steeringGeometry,
    );
    this.setSteerAngle(0);
  }

  setPhysicalProfile(profile: KartPhysicalProfile) {
    this.physicalProfile = profile;
  }

  setEnvironment(environment: WorldEnvironment) {
    this.environment = environment;
    this.habitatField = createHabitatField(
      this.enclosure,
      environment.gravity,
    );
    this.applyHabitatGravity(this.options.kart.getPosition());
  }

  setTireSurfaceInteraction(interaction: TireSurfaceInteractionProfile) {
    this.tireSurfaceInteraction = interaction;
  }

  update(input: DrivingInput, deltaSeconds: number) {
    if (this.destroyed) {
      throw new Error("Cannot update a destroyed dynamic kart controller");
    }

    const { kart } = this.options;
    const rigidBody = requireRigidBody(kart);
    const bodyPosition = kart.getPosition();

    if (
      hasFallenOut(this.habitatField, bodyPosition, this.options.fallResetY)
    ) {
      this.options.onFallReset();
      return;
    }

    const bodyForward = this.options.assemblyFrame.forward.clone().normalize();
    const bodyUp = this.options.assemblyFrame.up.clone().normalize();
    const suspensionDirection = bodyUp.clone().mulScalar(-1);
    const linearVelocity = rigidBody.linearVelocity.clone();
    const angularVelocity = rigidBody.angularVelocity.clone();
    const chassisForwardSpeed = linearVelocity.dot(bodyForward);
    const localUp = this.applyHabitatGravity(bodyPosition);
    const coriolis = this.habitatField.coriolis(linearVelocity);
    rigidBody.applyForce(
      coriolis.x * this.options.mass,
      coriolis.y * this.options.mass,
      coriolis.z * this.options.mass,
    );
    // Tires feel gravity plus Coriolis along up: more spinward, less
    // anti-spinward, nothing once the kart floats free.
    const supportGravity = Math.max(
      0,
      this.state.localGravity -
        (localUp.x * coriolis.x + localUp.y * coriolis.y + localUp.z * coriolis.z),
    );
    const planarVelocity = linearVelocity
      .clone()
      .sub(localUp.clone().mulScalar(linearVelocity.dot(localUp)));
    const planarSpeed = planarVelocity.length();
    if (planarSpeed > 0) {
      const aerodynamicDragForce = getAerodynamicDragForce(
        planarSpeed,
        this.physicalProfile.aerodynamics.dragArea,
        this.environment.airDensity,
      );
      rigidBody.applyForce(
        planarVelocity.mulScalar(-aerodynamicDragForce / planarSpeed),
      );
    }
    const maximumSteerAngle = getMaximumSteerAngle(
      chassisForwardSpeed,
      this.physicalProfile.steering,
      this.tireSurfaceInteraction,
      supportGravity,
      this.options.steeringGeometry,
    );
    this.state.maximumSteerAngle = maximumSteerAngle;

    this.setSteerAngle(
      approachValue(
        this.state.steerAngle,
        input.steer * maximumSteerAngle,
        getSteeringResponseRate(maximumSteerAngle) * deltaSeconds,
      ),
    );

    let supportCount = 0;
    const supportEntityNames: string[] = [];
    const supportedWheelNames: string[] = [];
    const supportedWheelForceStates: SupportedWheelForceState[] = [];
    const wheelTelemetry: DynamicWheelTelemetry[] = [];
    const worldTransform = kart.getWorldTransform();
    const brakingForwardMotion =
      input.brake > 0 &&
      chassisForwardSpeed > BRAKE_REVERSE_TRANSITION_SPEED;
    const handbrakingMotion =
      input.handbrake > 0 &&
      Math.abs(chassisForwardSpeed) > BRAKE_REVERSE_TRANSITION_SPEED;
    for (const wheel of this.options.wheels) {
      const telemetry: DynamicWheelTelemetry = {
        appliedLateralTireForce: 0,
        appliedTireForce: 0,
        assemblyHubY:
          wheel.assemblyPosition.y - wheel.restSuspensionCompression,
        driven: wheel.driven,
        gripCoefficient: 0,
        contactNormal: null,
        contactPoint: null,
        lateralSpeed: 0,
        locked: false,
        longitudinalSpeed: 0,
        name: wheel.name,
        surfaceName: null,
        surfaceMaterial: null,
        suspensionCompression: 0,
        suspensionLoad: 0,
        suspensionTravel: wheel.maximumSuspensionTravel,
        slipAngle: 0,
        steerAngle: 0,
        supported: false,
        sweepFraction: null,
        tireForceUtilization: 0,
      };

      wheelTelemetry.push(telemetry);
      const maximumCompressionPosition = wheel.localPosition
        .clone()
        .sub(
          wheel.localSuspensionDirection
            .clone()
            .mulScalar(
              wheel.maximumSuspensionTravel -
                wheel.restSuspensionCompression,
            ),
        );
      const queryStart = worldTransform.transformPoint(
        maximumCompressionPosition,
      );
      const queryTravel = wheel.maximumSuspensionTravel;
      const queryEnd = queryStart
        .clone()
        .add(suspensionDirection.clone().mulScalar(queryTravel));
      const steerAngle = this.getWheelSteerAngle(wheel);
      telemetry.steerAngle = steerAngle;
      const sweepRotation = new pc.Quat().mul2(
        this.options.assemblyFrame.getRotation(),
        new pc.Quat().setFromEulerAngles(0, steerAngle, 0),
      );
      const wheelSweep = this.wheelSweeps.get(wheel.name);
      if (!wheelSweep) {
        throw new Error(`Missing wheel sweep for "${wheel.name}"`);
      }
      const hit = wheelSweep.sweep(queryStart, queryEnd, sweepRotation);

      if (!hit) {
        continue;
      }

      const suspensionTravel = clamp(
        hit.fraction * queryTravel,
        0,
        wheel.maximumSuspensionTravel,
      );
      const compression = Math.max(
        wheel.maximumSuspensionTravel - suspensionTravel,
        0,
      );
      telemetry.surfaceName = hit.entity.name;
      telemetry.assemblyHubY =
        wheel.assemblyPosition.y +
        compression -
        wheel.restSuspensionCompression;
      telemetry.suspensionCompression = compression;
      telemetry.suspensionTravel = suspensionTravel;
      telemetry.sweepFraction = hit.fraction;

      if (compression <= 0) {
        continue;
      }

      const top = getDrivableTop(hit.entity, hit.point);
      if (!top) {
        // Stable authored support axes prevent finite-wheel edge normals from
        // manufacturing suspension spikes, but only an actual top/cap hit may
        // opt into that replacement. Primitive sides and undersides remain
        // non-drivable.
        continue;
      }
      const contactNormal = top.up;

      // Demo drivable primitives expose their intended top face through the
      // entity transform, and joined ground through its boxes'. Ammo's
      // finite-cylinder sweep normal can come from a wheel edge even on a flat
      // box, so use the authored support axis for boxes, ramps, and cylinder
      // caps; their side faces are non-supporting.
      if (contactNormal.dot(suspensionDirection) > 0) {
        // Drivable support is one-sided. Ammo can alternate the normal of a
        // thin box when a finite sweep begins close to its top face, so orient
        // that normal against the downward suspension sweep before using it.
        contactNormal.mulScalar(-1);
      }
      telemetry.contactNormal = contactNormal.clone();
      if (contactNormal.dot(bodyUp) <= MINIMUM_WHEEL_SUPPORT_ALIGNMENT) {
        // Convex sweeps can report the back face of a thin surface when the
        // wheel starts close to it. A surface facing with/away from suspension
        // travel cannot physically carry the kart and must not apply force.
        continue;
      }
      const wheelCenter = new pc.Vec3().lerp(
        queryStart,
        queryEnd,
        hit.fraction,
      );
      const stableContactPoint = wheelCenter
        .clone()
        .sub(contactNormal.clone().mulScalar(wheel.radius));
      telemetry.contactPoint = stableContactPoint.clone();
      const surface = this.surfaceResolver.resolve(
        top.surface, hit.point, contactNormal,
      );
      const material = surface?.collision.surfaceMaterial;
      telemetry.surfaceMaterial = material ?? null;
      telemetry.surfaceName = surface?.name ?? hit.entity.name;
      // Preserve the standard-surface development fixture and steering policy;
      // only explicitly authored other surfaces replace the contact interaction.
      const interaction =
        material && material.id !== "surface.standard-course"
          ? resolveTireSurfaceInteraction(material, this.options.tireCompound)
          : this.tireSurfaceInteraction;
      const relativePoint = stableContactPoint.sub(bodyPosition);
      const angularPointVelocity = new pc.Vec3().cross(
        angularVelocity,
        relativePoint,
      );
      const pointVelocity = linearVelocity.clone().add(angularPointVelocity);
      // A damper reacts to motion along its strut. Using the contact normal
      // here lets a tilted/edge normal turn forward travel into false damper
      // compression and manufacture a destabilizing suspension-load spike.
      const suspensionSpeed = pointVelocity.dot(bodyUp);
      const suspensionLoad = getSuspensionLoad(
        compression,
        suspensionSpeed,
        this.physicalProfile.suspension,
      );

      if (suspensionLoad <= 0) {
        continue;
      }

      telemetry.supported = true;
      telemetry.suspensionLoad = suspensionLoad;
      supportCount += 1;
      supportEntityNames.push(hit.entity.name);
      supportedWheelNames.push(wheel.name);
      rigidBody.applyForce(
        contactNormal.clone().mulScalar(suspensionLoad),
        relativePoint,
      );

      const wheelForward = this.getWheelForward(
        bodyForward,
        contactNormal,
        steerAngle,
      );
      const wheelRight = new pc.Vec3()
        .cross(wheelForward, contactNormal)
        .normalize();
      const longitudinalSpeed = pointVelocity.dot(wheelForward);
      const lateralSpeed = pointVelocity.dot(wheelRight);

      telemetry.longitudinalSpeed = longitudinalSpeed;
      telemetry.lateralSpeed = lateralSpeed;
      const slipAngle = getTireSlipAngle(longitudinalSpeed, lateralSpeed);
      const gripCoefficient = getTireGripCoefficient(
        slipAngle,
        interaction,
      );
      const movingInReverse =
        chassisForwardSpeed < -BRAKE_REVERSE_TRANSITION_SPEED;
      const wheelIsOnTrailingAxle = movingInReverse
        ? wheel.steered
        : !wheel.steered;
      const gripSafetyRatio = wheelIsOnTrailingAxle
        ? TRAILING_AXLE_GRIP_SAFETY_RATIO
        : 1;
      const referenceWheelLoad =
        (this.options.mass * this.environment.gravity) /
        this.options.wheels.length;
      const effectiveGripCoefficient = getLoadSensitiveGripCoefficient(
        gripCoefficient * gripSafetyRatio,
        suspensionLoad,
        referenceWheelLoad,
      );
      const effectivePeakGripCoefficient = getLoadSensitiveGripCoefficient(
        interaction.peakGripCoefficient * gripSafetyRatio,
        suspensionLoad,
        referenceWheelLoad,
      );
      const maximumTireForce = suspensionLoad * effectiveGripCoefficient;
      telemetry.slipAngle = slipAngle;
      telemetry.gripCoefficient = effectiveGripCoefficient;
      // This wheel's share of gravity along the support: its load scaled by
      // the slope under it, split along its travel and its right axis.
      const gravityIntoSupport = -this.localGravityVector.dot(contactNormal);
      const loadPerGravity =
        gravityIntoSupport > 1e-6 ? suspensionLoad / gravityIntoSupport : 0;
      // A driven wheel resists the net push, not gravity alone, so the
      // longitudinal hold only applies without throttle.
      const gravityPull =
        input.throttle === 0
          ? loadPerGravity * this.localGravityVector.dot(wheelForward)
          : 0;
      const lateralGravityPull =
        loadPerGravity * this.localGravityVector.dot(wheelRight);
      let longitudinalForce = getRollingResistanceForce(
        longitudinalSpeed,
        suspensionLoad,
        interaction.rollingResistanceCoefficient,
        gravityPull,
      );

      let handbrakeForce = 0;
      if (
        handbrakingMotion &&
        wheel.driven &&
        Math.abs(longitudinalSpeed) > BRAKE_REVERSE_TRANSITION_SPEED
      ) {
        handbrakeForce =
          getRequestedBrakingForce(
            input.handbrake,
            this.physicalProfile.brakes.maximumHandbrakeForce,
          ) / this.drivenWheelCount;
        longitudinalForce += -Math.sign(longitudinalSpeed) * handbrakeForce;
      }

      const lateralForce = getRequestedLateralTireForce(
        slipAngle,
        longitudinalSpeed,
        lateralSpeed,
        getLoadDerivedCorneringStiffness(
          effectivePeakGripCoefficient,
          suspensionLoad,
          interaction.peakSlipAngleDegrees,
        ),
        this.options.mass / this.options.wheels.length,
        lateralGravityPull,
      );

      // Standing stems drag the wheel's travel over the ground, whatever
      // its tire's grip (surface.meadow-grass).
      const stemDrag = interaction.stemDragCoefficient ?? 0;
      if (stemDrag > 0) {
        const travel = pointVelocity
          .clone()
          .sub(contactNormal.clone().mulScalar(pointVelocity.dot(contactNormal)));
        rigidBody.applyForce(travel.mulScalar(-stemDrag * suspensionLoad), relativePoint);
      }

      supportedWheelForceStates.push({
        handbrakeForce,
        lateralForce,
        longitudinalForce,
        maximumTireForce,
        relativePoint,
        telemetry,
        wheel,
        wheelForward,
        wheelRight,
      });
    }

    const requestedDriveForce =
      input.throttle !== 0 &&
      // Input sources may deliberately overlap positive drive and braking.
      // Reverse still waits for forward motion to stop.
      (!brakingForwardMotion || input.throttle > 0)
        ? getRequestedDriveForce(
            input.throttle,
            chassisForwardSpeed,
            this.physicalProfile.drivetrain,
            input.handbrake,
          )
        : 0;
    const allocatedDriveForces = allocateDriveForce(
      requestedDriveForce,
      supportedWheelForceStates.map(({ maximumTireForce, wheel }) =>
        wheel.driven ? maximumTireForce : 0,
      ),
      this.drivenWheelCount,
    );
    const allocatedServiceBrakeForces = allocateServiceBrakeForce(
      brakingForwardMotion
        ? getRequestedBrakingForce(
            input.brake,
            this.physicalProfile.brakes.maximumServiceBrakeForce,
          )
        : 0,
      supportedWheelForceStates.map(
        ({ telemetry }) => telemetry.suspensionLoad,
      ),
    );

    supportedWheelForceStates.forEach((wheelState, index) => {
      const {
        handbrakeForce,
        lateralForce,
        maximumTireForce,
        relativePoint,
        telemetry,
        wheelForward,
        wheelRight,
      } = wheelState;
      const longitudinalForce =
        wheelState.longitudinalForce +
        allocatedDriveForces[index] -
        Math.sign(telemetry.longitudinalSpeed) *
          allocatedServiceBrakeForces[index];
      const longitudinalTireForce = wheelForward
        .clone()
        .mulScalar(longitudinalForce);
      const lateralTireForce = wheelRight.clone().mulScalar(lateralForce);
      const tireForce = longitudinalTireForce.clone().add(lateralTireForce);
      const requestedTireForce = tireForce.length();

      if (requestedTireForce > maximumTireForce) {
        const forceScale = maximumTireForce / requestedTireForce;
        longitudinalTireForce.mulScalar(forceScale);
        lateralTireForce.mulScalar(forceScale);
        tireForce.mulScalar(forceScale);
      }

      telemetry.locked =
        handbrakeForce + allocatedServiceBrakeForces[index] > maximumTireForce;
      telemetry.appliedLateralTireForce = lateralTireForce.dot(wheelRight);
      telemetry.appliedTireForce = tireForce.length();
      telemetry.tireForceUtilization =
        maximumTireForce > 0
          ? Math.min(requestedTireForce / maximumTireForce, 1)
          : 0;
      rigidBody.applyForce(longitudinalTireForce, relativePoint);
      rigidBody.applyForce(lateralTireForce, relativePoint);
    });

    this.state.speed = chassisForwardSpeed;
    this.state.yawRate = angularVelocity.dot(bodyUp);
    this.state.geometricTurnRadius = getGeometricTurnRadius(
      this.state.steerAngle,
      this.options.steeringGeometry.wheelbase,
    );
    this.state.actualTurnRadius = getActualTurnRadius(
      chassisForwardSpeed,
      this.state.yawRate,
    );
    this.state.supportCount = supportCount;
    this.state.supportEntityNames = supportEntityNames;
    this.state.supportedWheelNames = supportedWheelNames;
    this.state.verticalVelocity = linearVelocity.dot(localUp);
    this.state.wheelTelemetry = wheelTelemetry;
  }

  postUpdate(input: DrivingInput, deltaSeconds: number) {
    const rigidBody = requireRigidBody(this.options.kart);
    const linearVelocity = rigidBody.linearVelocity.clone();
    const angularVelocity = rigidBody.angularVelocity.clone();
    const localUp = this.state.localUp;
    const levelRotation = getLevelRotation(localUp);
    const levelLinearVelocity = new pc.Quat(
      levelRotation.x,
      levelRotation.y,
      levelRotation.z,
      levelRotation.w,
    ).transformVector(linearVelocity);

    const hasDrivingInput =
      input.brake !== 0 ||
      input.handbrake !== 0 ||
      input.steer !== 0 ||
      input.throttle !== 0;
    const isRestingWithoutInput = isRestSettlingEligible(
      levelLinearVelocity,
      angularVelocity,
      this.state.supportCount === this.options.wheels.length,
      hasDrivingInput,
    );
    const rotation = this.options.assemblyFrame.getRotation();
    const localAngularVelocity = rotation
      .clone()
      .invert()
      .transformVector(angularVelocity);
    const localRollDampingImpulse =
      getGroundedRollDampingLocalTorqueImpulse(
        localAngularVelocity,
        this.options.localInertia,
        this.state.supportCount,
        deltaSeconds,
      );
    const worldRollDampingImpulse = rotation.transformVector(
      new pc.Vec3(
        localRollDampingImpulse.x,
        localRollDampingImpulse.y,
        localRollDampingImpulse.z,
      ),
    );
    rigidBody.applyTorqueImpulse(
      worldRollDampingImpulse.x,
      worldRollDampingImpulse.y,
      worldRollDampingImpulse.z,
    );
    const heaveDampingImpulse = getGroundedHeaveDampingImpulse(
      linearVelocity,
      this.state.wheelTelemetry.flatMap((wheel) =>
        wheel.supported && wheel.contactNormal ? [wheel.contactNormal] : [],
      ),
      this.options.assemblyFrame.up,
      this.options.mass,
      deltaSeconds,
    );
    rigidBody.applyImpulse(
      new pc.Vec3(
        heaveDampingImpulse.x,
        heaveDampingImpulse.y,
        heaveDampingImpulse.z,
      ),
    );

    if (isRestingWithoutInput) {
      // Finite wheel sweeps can alternate between coplanar course primitives at
      // rest. Settle only that low-energy grounded regime; any input, impact,
      // vertical motion, or larger rotation releases this policy immediately.
      const localTorqueImpulse = getRestSettlingLocalTorqueImpulse(
        localAngularVelocity,
        this.options.localInertia,
        deltaSeconds,
      );
      const worldTorqueImpulse = rotation.transformVector(
        new pc.Vec3(
          localTorqueImpulse.x,
          localTorqueImpulse.y,
          localTorqueImpulse.z,
        ),
      );
      rigidBody.applyTorqueImpulse(
        worldTorqueImpulse.x,
        worldTorqueImpulse.y,
        worldTorqueImpulse.z,
      );
    }

    const observedLinearVelocity = rigidBody.linearVelocity.clone();
    const observedAngularVelocity = rigidBody.angularVelocity.clone();
    const bodyForward = this.options.assemblyFrame.forward.clone().normalize();
    const bodyUp = this.options.assemblyFrame.up.clone().normalize();
    this.state.speed = observedLinearVelocity.dot(bodyForward);
    this.state.verticalVelocity = observedLinearVelocity.dot(localUp);
    this.state.yawRate = observedAngularVelocity.dot(bodyUp);
    this.state.geometricTurnRadius = getGeometricTurnRadius(
      this.state.steerAngle,
      this.options.steeringGeometry.wheelbase,
    );
    this.state.actualTurnRadius = getActualTurnRadius(
      this.state.speed,
      this.state.yawRate,
    );
  }

  /**
   * Points the solver's gravity at the habitat field for this position and
   * records local up. Course doors take no world gravity (course-doors.ts),
   * so world gravity is the kart's alone.
   */
  private applyHabitatGravity(position: pc.Vec3) {
    const gravity = this.habitatField.gravity(position);
    const up = this.habitatField.up(position);
    this.options.app.systems.rigidbody?.gravity.set(
      gravity.x,
      gravity.y,
      gravity.z,
    );
    this.localGravityVector.set(gravity.x, gravity.y, gravity.z);
    this.state.localGravity = this.localGravityVector.length();
    return this.state.localUp.set(up.x, up.y, up.z);
  }

  private getWheelForward(
    bodyForward: pc.Vec3,
    contactNormal: pc.Vec3,
    steerAngle: number,
  ) {
    const steeringRotation = new pc.Quat().setFromAxisAngle(
      contactNormal,
      steerAngle,
    );
    const steeredForward = steeringRotation.transformVector(bodyForward);
    const normalComponent = contactNormal
      .clone()
      .mulScalar(steeredForward.dot(contactNormal));

    return steeredForward.sub(normalComponent).normalize();
  }

  private setSteerAngle(steerAngle: number) {
    this.state.steerAngle = steerAngle;

    this.options.wheels.forEach((wheel) => {
      if (wheel.steered) {
        wheel.pivot.setLocalEulerAngles(
          0,
          this.getWheelSteerAngle(wheel),
          0,
        );
      }
    });
  }

  private getWheelSteerAngle(wheel: DynamicWheel) {
    if (!wheel.steered) {
      return 0;
    }

    return getAckermannWheelSteerAngle(
      this.state.steerAngle,
      wheel.assemblyPosition.x - this.steeringCenterX,
      this.options.steeringGeometry,
    );
  }
}

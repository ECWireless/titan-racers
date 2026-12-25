import * as pc from "playcanvas";

import type { Position3 } from "../contracts";
import { scaleReferenceKartLength } from "../kart/kart-reference-construction";
import type { RigidTurn } from "../physics/rigid-turn";
import { CameraRail, type CameraRailLine } from "./camera-rail";

const DESKTOP_SETTINGS = {
  distance: scaleReferenceKartLength(7.5),
  fov: 45,
  height: scaleReferenceKartLength(3),
  lookAhead: scaleReferenceKartLength(2),
  maximumFov: 51,
  maximumLookAhead: scaleReferenceKartLength(4.2),
};

const MOBILE_SETTINGS = {
  distance: scaleReferenceKartLength(8.5),
  fov: 58,
  height: scaleReferenceKartLength(4.2),
  lookAhead: scaleReferenceKartLength(2.8),
  maximumFov: 63,
  maximumLookAhead: scaleReferenceKartLength(5),
};

const DEFAULT_MAXIMUM_SPEED = 17;
const MOTION_HEADING_WEIGHT = 0.48;
const MOTION_HEADING_MINIMUM_SPEED = 1.2;
const REVERSE_FRAMING_MINIMUM_SPEED = 0.5;
const SLIP_MINIMUM_SPEED = 2;
const MAXIMUM_SLIP_DEGREES = 42;
const MAXIMUM_SLIP_OFFSET = scaleReferenceKartLength(0.8);
const POSITION_SHARPNESS = 5.5;
const OBSTRUCTED_POSITION_SHARPNESS = 24;
const LOOK_SHARPNESS = 8;
const VELOCITY_SHARPNESS = 5;
const FOV_SHARPNESS = 4;
const AIRBORNE_SHARPNESS = 7;
const AIRBORNE_VERTICAL_LAG = 0.65;
const STABILIZATION_ANGULAR_SPEED_START = 2.5;
const STABILIZATION_ANGULAR_SPEED_FULL = 7;
const STABILIZATION_UPRIGHT_START = 0.7;
const STABILIZATION_UPRIGHT_FULL = 0.1;
const STABILIZATION_ENGAGE_SHARPNESS = 10;
const STABILIZATION_RELEASE_SHARPNESS = 2.4;
const NORMAL_HEADING_SLEW_RADIANS_PER_SECOND = (450 * Math.PI) / 180;
const STABILIZED_HEADING_SLEW_RADIANS_PER_SECOND = (25 * Math.PI) / 180;
const STABILIZED_LOOK_AHEAD_RATIO = 0.35;
const CAMERA_PIVOT_HEIGHT = scaleReferenceKartLength(0.65);
const OBSTRUCTION_MARGIN = scaleReferenceKartLength(0.28);
const IMPACT_MINIMUM_APPROACH_SPEED = 3.5;
const IMPACT_MAXIMUM_APPROACH_SPEED = 13;
const IMPACT_MAXIMUM_OFFSET = scaleReferenceKartLength(0.22);
const IMPACT_DECAY_SHARPNESS = 9;
const IMPACT_COOLDOWN_SECONDS = 0.16;

type CameraSettings = {
  distance: number;
  fov: number;
  height: number;
  lookAhead: number;
  maximumFov: number;
  maximumLookAhead: number;
};

export type ChaseCameraImpact = {
  approachSpeed: number;
  id: number;
  normal: Position3;
};

export type ChaseCameraSnapshot = {
  angularVelocity: pc.Vec3;
  impact: ChaseCameraImpact | null;
  linearVelocity: pc.Vec3;
  /** The player holds look behind: the shot cuts to face back. */
  lookBehind: boolean;
  position: pc.Vec3;
  rotation: pc.Quat;
  supportCount: number;
  /** Habitat up at the kart. */
  up: pc.Vec3;
  /**
   * The up its headings turn about: course +Y on a course, as courses have
   * always been raced, and the floor's own up out on the back road
   * (getRaceUp). Course +Y when absent.
   */
  level?: pc.Vec3;
};

export type ChaseCameraObstruction = {
  normal: pc.Vec3;
  point: pc.Vec3;
};

export type ChaseCameraDiagnostics = {
  airborneBlend: number;
  angularSpeed: number;
  cameraPosition: Position3;
  chaseHeading: Position3;
  desiredPosition: Position3;
  fov: number;
  forwardSpeed: number;
  impactOffset: Position3;
  lookingBehind: boolean;
  lookTarget: Position3;
  maximumSpeed: number;
  obstructed: boolean;
  obstructionDistance: number | null;
  planarSpeed: number;
  signedSlipDegrees: number;
  snapCount: number;
  stabilizationBlend: number;
  trailingDistance: number;
  uprightness: number;
};

export type ObstructionQuery = (
  pivot: pc.Vec3,
  desiredPosition: pc.Vec3,
) => ChaseCameraObstruction | null;

export function smoothFactor(sharpness: number, deltaSeconds: number) {
  return 1 - Math.exp(-sharpness * Math.max(deltaSeconds, 0));
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum);
}

function lerp(start: number, end: number, amount: number) {
  return start + (end - start) * amount;
}

export function calculateCameraStabilizationTarget(
  uprightness: number,
  angularSpeed: number,
) {
  const tiltInstability = clamp(
    (STABILIZATION_UPRIGHT_START - uprightness) /
      (STABILIZATION_UPRIGHT_START - STABILIZATION_UPRIGHT_FULL),
    0,
    1,
  );
  const spinInstability = clamp(
    (angularSpeed - STABILIZATION_ANGULAR_SPEED_START) /
      (STABILIZATION_ANGULAR_SPEED_FULL -
        STABILIZATION_ANGULAR_SPEED_START),
    0,
    1,
  );

  return Math.max(tiltInstability, spinInstability);
}

export function calculatePlanarHeadingStep(
  current: Position3,
  target: Position3,
  maximumRadians: number,
) {
  const currentYaw = Math.atan2(current.x, -current.z);
  const targetYaw = Math.atan2(target.x, -target.z);
  const delta = Math.atan2(
    Math.sin(targetYaw - currentYaw),
    Math.cos(targetYaw - currentYaw),
  );

  return clamp(delta, -Math.max(maximumRadians, 0), Math.max(maximumRadians, 0));
}

export function smoothCameraStabilizationBlend(
  current: number,
  target: number,
  deltaSeconds: number,
) {
  return lerp(
    current,
    target,
    smoothFactor(
      target > current
        ? STABILIZATION_ENGAGE_SHARPNESS
        : STABILIZATION_RELEASE_SHARPNESS,
      deltaSeconds,
    ),
  );
}

export function calculateSignedSlipDegrees(
  forward: Position3,
  velocity: Position3,
  minimumSpeed = SLIP_MINIMUM_SPEED,
) {
  const forwardLength = Math.hypot(forward.x, forward.z);
  const speed = Math.hypot(velocity.x, velocity.z);

  if (forwardLength <= Number.EPSILON || speed < minimumSpeed) {
    return 0;
  }

  const forwardX = forward.x / forwardLength;
  const forwardZ = forward.z / forwardLength;
  const velocityX = velocity.x / speed;
  const velocityZ = velocity.z / speed;
  const crossY = forwardZ * velocityX - forwardX * velocityZ;
  const dot = forwardX * velocityX + forwardZ * velocityZ;

  // Reverse is deliberately orientation-led. Treating backward travel as
  // roughly 180 degrees of slip makes tiny lateral changes alternate between
  // positive and negative angles, which swings the camera across the kart.
  if (dot <= 0) {
    return 0;
  }

  return (Math.atan2(crossY, dot) * 180) / Math.PI;
}

export function calculateImpactStrength(approachSpeed: number) {
  return clamp(
    (approachSpeed - IMPACT_MINIMUM_APPROACH_SPEED) /
      (IMPACT_MAXIMUM_APPROACH_SPEED - IMPACT_MINIMUM_APPROACH_SPEED),
    0,
    1,
  );
}

export function selectStrongerImpact(
  pending: ChaseCameraImpact | null,
  candidate: ChaseCameraImpact,
) {
  return !pending || candidate.approachSpeed > pending.approachSpeed
    ? candidate
    : pending;
}

export class ChaseCamera {
  private readonly smoothedPosition = new pc.Vec3();
  private readonly smoothedLookTarget = new pc.Vec3();
  private readonly smoothedVelocity = new pc.Vec3();
  private readonly desiredPosition = new pc.Vec3();
  private readonly desiredLookTarget = new pc.Vec3();
  private readonly kartForward = new pc.Vec3();
  private readonly kartUp = new pc.Vec3();
  private readonly chaseHeading = new pc.Vec3();
  private readonly desiredChaseHeading = new pc.Vec3();
  private readonly stabilizedHeading = new pc.Vec3();
  private readonly velocityHeading = new pc.Vec3();
  private readonly kartRight = new pc.Vec3();
  private readonly cameraPivot = new pc.Vec3();
  private readonly impactOffset = new pc.Vec3();
  private readonly desiredImpactOffset = new pc.Vec3();
  private readonly correctedPosition = new pc.Vec3();
  private readonly trackedPosition = new pc.Vec3();
  private readonly kartTravel = new pc.Vec3();
  // The rear shot, shown while looking behind. The forward shot keeps
  // following underneath, so letting go cuts straight to it, settled.
  private readonly rearPosition = new pc.Vec3();
  private readonly rearLookTarget = new pc.Vec3();
  private readonly scaledHeading = new pc.Vec3();
  private readonly scaledRight = new pc.Vec3();
  private readonly scaledUp = new pc.Vec3();
  private readonly pivotToHit = new pc.Vec3();
  private readonly desiredDirection = new pc.Vec3();
  private smoothedFov = DESKTOP_SETTINGS.fov;
  private airborneBlend = 0;
  private lastImpactId = -1;
  private impactCooldown = 0;
  private snapCount = 0;
  private planarSpeed = 0;
  private forwardSpeed = 0;
  private signedSlipDegrees = 0;
  private obstructed = false;
  private obstructionDistance: number | null = null;
  private stabilizationBlend = 0;
  private lookingBehind = false;
  private slipOffset = 0;
  private angularSpeed = 0;
  private uprightness = 1;
  private readonly up = new pc.Vec3(0, 1, 0);
  // The ground plane headings lie in: its two axes, exactly course x and z
  // while the level is course +Y, so a course's shots are as they were.
  private readonly level = new pc.Vec3(0, 1, 0);
  private readonly east = new pc.Vec3(1, 0, 0);
  private readonly north = new pc.Vec3(0, 0, 1);
  private readonly planarScratch = new pc.Vec3();
  // The rail it rides in the back roads' pipe, and what that follows.
  private rail: CameraRail | null = null;
  private readonly trackedRotation = new pc.Quat();

  constructor(
    private readonly camera: pc.Entity,
    private readonly canvas: HTMLCanvasElement,
    private readonly queryObstruction: ObstructionQuery = () => null,
    private maximumSpeed = DEFAULT_MAXIMUM_SPEED,
  ) {}

  /** Counts snaps, so a camera following this one knows to snap too. */
  get snaps() {
    return this.snapCount;
  }

  /**
   * Gives it a rail (camera-rail.ts) that takes over from the chase view
   * inside the walls about it, where nothing then pulls the view in; null
   * takes it away.
   */
  setRail(line: CameraRailLine | null) {
    this.rail = line && new CameraRail(line);
  }

  /**
   * Everything it holds, and the camera, moved with the kart into another
   * course's coordinates, so the shot stays as it is. `rail`: the line its
   * rail goes over to there, and how long the two are together (CameraRail).
   */
  turn({ direction, point, rotation }: RigidTurn, rail: { length: number; line: CameraRailLine } | null) {
    for (const place of [
      this.smoothedPosition,
      this.smoothedLookTarget,
      this.desiredPosition,
      this.desiredLookTarget,
      this.cameraPivot,
      this.correctedPosition,
      this.trackedPosition,
      this.rearPosition,
      this.rearLookTarget,
    ]) point(place);
    for (const vector of [
      this.smoothedVelocity,
      this.kartForward,
      this.kartUp,
      this.kartRight,
      this.chaseHeading,
      this.desiredChaseHeading,
      this.stabilizedHeading,
      this.velocityHeading,
      this.impactOffset,
      this.desiredImpactOffset,
      this.up,
      this.level,
      this.east,
      this.north,
    ]) direction(vector);
    rotation(this.trackedRotation);
    this.camera.setPosition(point(this.camera.getPosition().clone()));
    this.camera.setRotation(rotation(this.camera.getRotation().clone()));
    if (rail) this.rail?.turn(rail.line, rail.length);
  }

  /** How far a rail has taken over from the chase view, 0 to 1. */
  get railWeight() {
    return this.rail?.weight ?? 0;
  }

  /** The current hit nudge, world metres; read only. */
  get impactNudge(): Readonly<pc.Vec3> {
    return this.impactOffset;
  }

  /** Smoothed ground speed as a share of top speed, 0–1. */
  get speedRatio() {
    return clamp(this.planarSpeed / this.maximumSpeed, 0, 1);
  }

  /** The widest view the camera opens to at speed, degrees. */
  get maximumFov() {
    return this.getSettings().maximumFov;
  }

  setMaximumSpeed(maximumSpeed: number) {
    this.maximumSpeed = Math.max(maximumSpeed, Number.EPSILON);
  }

  snap(snapshot: ChaseCameraSnapshot) {
    const settings = this.getSettings();

    this.lookingBehind = snapshot.lookBehind;
    this.smoothedVelocity.copy(snapshot.linearVelocity);
    this.airborneBlend = snapshot.supportCount === 0 ? 1 : 0;
    this.impactOffset.set(0, 0, 0);
    this.desiredImpactOffset.set(0, 0, 0);
    this.impactCooldown = 0;
    this.lastImpactId = snapshot.impact?.id ?? -1;
    this.updateMotionState(snapshot);
    this.stabilizationBlend = calculateCameraStabilizationTarget(
      this.uprightness,
      this.angularSpeed,
    );
    this.initializeChaseHeading();
    this.updateDesiredState(snapshot, settings, 0);
    this.resolveObstruction();
    this.smoothedPosition.copy(this.correctedPosition);
    this.smoothedLookTarget.copy(this.desiredLookTarget);
    this.smoothedFov = this.getDesiredFov(settings);
    this.snapCount += 1;
    this.enforceReverseFraming(settings);
    if (this.lookingBehind) this.updateRearShot(snapshot, settings, null);
    this.applyCameraTransform(0);
  }

  /** Cuts to the forward shot at once, as when a race pauses. */
  lookForward() {
    this.lookingBehind = false;
    this.applyCameraTransform(0);
  }

  update(deltaSeconds: number, snapshot: ChaseCameraSnapshot) {
    // Looking behind and back again are cuts, not swings.
    const cutBehind = snapshot.lookBehind && !this.lookingBehind;
    this.lookingBehind = snapshot.lookBehind;
    const frameSeconds = clamp(deltaSeconds, 0, 0.1);
    const settings = this.getSettings();

    this.smoothedVelocity.lerp(
      this.smoothedVelocity,
      snapshot.linearVelocity,
      smoothFactor(VELOCITY_SHARPNESS, frameSeconds),
    );
    this.airborneBlend = lerp(
      this.airborneBlend,
      snapshot.supportCount === 0 ? 1 : 0,
      smoothFactor(AIRBORNE_SHARPNESS, frameSeconds),
    );
    this.updateMotionState(snapshot);
    const stabilizationTarget = calculateCameraStabilizationTarget(
      this.uprightness,
      this.angularSpeed,
    );
    this.stabilizationBlend = smoothCameraStabilizationBlend(
      this.stabilizationBlend,
      stabilizationTarget,
      frameSeconds,
    );
    this.impactCooldown = Math.max(this.impactCooldown - frameSeconds, 0);
    this.consumeImpact(snapshot.impact);
    this.kartTravel.copy(snapshot.position).sub(this.trackedPosition);
    this.updateDesiredState(snapshot, settings, frameSeconds);
    this.resolveObstruction();

    this.impactOffset.lerp(
      this.impactOffset,
      this.desiredImpactOffset,
      smoothFactor(IMPACT_DECAY_SHARPNESS, frameSeconds),
    );
    this.desiredImpactOffset.mulScalar(
      Math.exp(-IMPACT_DECAY_SHARPNESS * frameSeconds),
    );
    this.correctedPosition.add(this.impactOffset);

    this.smoothedPosition.lerp(
      this.smoothedPosition,
      this.correctedPosition,
      smoothFactor(
        this.obstructed ? OBSTRUCTED_POSITION_SHARPNESS : POSITION_SHARPNESS,
        frameSeconds,
      ),
    );
    this.smoothedLookTarget.lerp(
      this.smoothedLookTarget,
      this.desiredLookTarget,
      smoothFactor(LOOK_SHARPNESS, frameSeconds),
    );
    this.smoothedFov = lerp(
      this.smoothedFov,
      this.getDesiredFov(settings),
      smoothFactor(FOV_SHARPNESS, frameSeconds),
    );
    this.enforceReverseFraming(settings);
    if (this.lookingBehind) {
      this.updateRearShot(snapshot, settings, cutBehind ? null : frameSeconds);
    }
    this.applyCameraTransform(frameSeconds);
  }

  // The rear shot mirrors the chase: ahead of the kart, looking back past it
  // without the forward look-ahead's growth. `frameSeconds` null places it
  // at once.
  private updateRearShot(
    snapshot: ChaseCameraSnapshot,
    settings: CameraSettings,
    frameSeconds: number | null,
  ) {
    this.composeShot(snapshot, settings, -1, -settings.lookAhead);
    this.resolveObstruction();
    this.correctedPosition.add(this.impactOffset);
    if (frameSeconds === null) {
      this.rearPosition.copy(this.correctedPosition);
      this.rearLookTarget.copy(this.desiredLookTarget);
    } else {
      // Ahead of a kart driving at it, a lagging camera would be caught up.
      // The rear shot moves with the kart across the ground at once; its
      // offset from the kart (walls, sway) and bumps still smooth out.
      this.kartTravel.sub(
        this.scaledUp.copy(this.up).mulScalar(this.kartTravel.dot(this.up)),
      );
      this.rearPosition.add(this.kartTravel).lerp(
        this.rearPosition,
        this.correctedPosition,
        smoothFactor(
          this.obstructed ? OBSTRUCTED_POSITION_SHARPNESS : POSITION_SHARPNESS,
          frameSeconds,
        ),
      );
      this.rearLookTarget.add(this.kartTravel).lerp(
        this.rearLookTarget,
        this.desiredLookTarget,
        smoothFactor(LOOK_SHARPNESS, frameSeconds),
      );
    }
    // Carried toward a wall the kart drives or turns at, the rear shot could
    // pass through it before the lerp caught up: check where it ends up.
    this.holdShortOfObstruction(this.rearPosition);
  }

  getTrackedPosition() {
    return this.trackedPosition.clone();
  }

  getDiagnostics(): ChaseCameraDiagnostics {
    return {
      airborneBlend: this.airborneBlend,
      angularSpeed: this.angularSpeed,
      cameraPosition: copyPosition(
        this.lookingBehind ? this.rearPosition : this.smoothedPosition,
      ),
      chaseHeading: copyPosition(this.chaseHeading),
      desiredPosition: copyPosition(this.desiredPosition),
      fov: this.smoothedFov,
      forwardSpeed: this.forwardSpeed,
      impactOffset: copyPosition(this.impactOffset),
      lookingBehind: this.lookingBehind,
      lookTarget: copyPosition(
        this.lookingBehind ? this.rearLookTarget : this.smoothedLookTarget,
      ),
      maximumSpeed: this.maximumSpeed,
      obstructed: this.obstructed,
      obstructionDistance: this.obstructionDistance,
      planarSpeed: this.planarSpeed,
      signedSlipDegrees: this.signedSlipDegrees,
      snapCount: this.snapCount,
      stabilizationBlend: this.stabilizationBlend,
      trailingDistance: this.calculateTrailingDistance(),
      uprightness: this.uprightness,
    };
  }

  /**
   * Sets the ground plane from the snapshot's level: its axes the course's
   * x and z turned by the shortest rotation from +Y to the level, exactly
   * x and z while the level is +Y.
   */
  private updateLevel(snapshot: ChaseCameraSnapshot) {
    const level = snapshot.level ?? pc.Vec3.UP;
    if (level.x === this.level.x && level.y === this.level.y && level.z === this.level.z) return;
    this.level.copy(level);
    if (level.x === 0 && level.z === 0 && level.y > 0) {
      this.east.set(1, 0, 0);
      this.north.set(0, 0, 1);
      return;
    }
    // R = I + [k]x + [k]x² / (1 + c), k = Y × level, c = Y · level.
    const { x, y, z } = level;
    const turn = (vx: number, vy: number, vz: number, out: pc.Vec3) => {
      const kx = z;
      const kz = -x;
      // k × v, and k × (k × v), with k = (z, 0, -x).
      const cx = 0 * vz - kz * vy;
      const cy = kz * vx - kx * vz;
      const cz = kx * vy - 0 * vx;
      const ccx = 0 * cz - kz * cy;
      const ccy = kz * cx - kx * cz;
      const ccz = kx * cy - 0 * cx;
      const scale = 1 / (1 + y);
      out.set(vx + cx + ccx * scale, vy + cy + ccy * scale, vz + cz + ccz * scale).normalize();
    };
    turn(1, 0, 0, this.east);
    turn(0, 0, 1, this.north);
  }

  /** A vector's components along the ground plane's axes, as (x, 0, z). */
  private planar(vector: pc.Vec3, out: pc.Vec3) {
    return out.set(vector.dot(this.east), 0, vector.dot(this.north));
  }

  /** The vector of ground-plane components (x, z), in the course. */
  private fromPlanar(x: number, z: number, out: pc.Vec3) {
    return out.set(
      this.east.x * x + this.north.x * z,
      this.east.y * x + this.north.y * z,
      this.east.z * x + this.north.z * z,
    );
  }

  private updateMotionState(snapshot: ChaseCameraSnapshot) {
    this.updateLevel(snapshot);
    snapshot.rotation.transformVector(pc.Vec3.FORWARD, this.kartForward);
    this.trackedRotation.copy(snapshot.rotation);
    this.up.copy(snapshot.up);
    snapshot.rotation.transformVector(pc.Vec3.UP, this.kartUp);
    this.uprightness = clamp(this.kartUp.dot(this.up), -1, 1);
    this.angularSpeed = snapshot.angularVelocity.length();

    this.planar(this.kartForward, this.planarScratch);
    this.fromPlanar(this.planarScratch.x, this.planarScratch.z, this.kartForward);
    if (this.kartForward.lengthSq() > Number.EPSILON) {
      this.kartForward.normalize();
    }

    const velocity = this.planar(this.smoothedVelocity, this.planarScratch);
    this.planarSpeed = Math.hypot(velocity.x, velocity.z);
    if (this.planarSpeed >= MOTION_HEADING_MINIMUM_SPEED) {
      this.fromPlanar(velocity.x, velocity.z, this.velocityHeading).normalize();
    }
  }

  private initializeChaseHeading() {
    if (this.kartForward.lengthSq() > Number.EPSILON) {
      this.chaseHeading.copy(this.kartForward);
    } else if (this.planarSpeed >= MOTION_HEADING_MINIMUM_SPEED) {
      this.chaseHeading.copy(this.velocityHeading);
    } else {
      this.fromPlanar(0, -1, this.chaseHeading);
    }

    this.updateDesiredHeading();
    this.chaseHeading.copy(this.desiredChaseHeading);
  }

  private updateDesiredHeading() {
    if (this.kartForward.lengthSq() <= Number.EPSILON) {
      this.kartForward.copy(this.chaseHeading);
    }
    const orientationForwardSpeed =
      this.smoothedVelocity.dot(this.kartForward);
    this.desiredChaseHeading.copy(this.kartForward);

    if (
      this.planarSpeed >= MOTION_HEADING_MINIMUM_SPEED &&
      orientationForwardSpeed > 0
    ) {
      const motionWeight =
        MOTION_HEADING_WEIGHT *
        clamp((this.planarSpeed - MOTION_HEADING_MINIMUM_SPEED) / 6, 0, 1);
      this.desiredChaseHeading
        .lerp(this.kartForward, this.velocityHeading, motionWeight)
        .normalize();
    }

    this.stabilizedHeading.copy(
      this.planarSpeed >= MOTION_HEADING_MINIMUM_SPEED &&
        this.smoothedVelocity.dot(this.chaseHeading) > 0
        ? this.velocityHeading
        : this.chaseHeading,
    );
    const blended = blendPlanarHeadings(
      this.planar(this.desiredChaseHeading, new pc.Vec3()),
      this.planar(this.stabilizedHeading, this.planarScratch),
      this.stabilizationBlend,
      this.planarScratch,
    );
    this.fromPlanar(blended.x, blended.z, this.desiredChaseHeading);
  }

  private updateDesiredState(
    snapshot: ChaseCameraSnapshot,
    settings: CameraSettings,
    frameSeconds: number,
  ) {
    this.trackedPosition.copy(snapshot.position);
    this.updateDesiredHeading();
    const maximumHeadingStep =
      lerp(
        NORMAL_HEADING_SLEW_RADIANS_PER_SECOND,
        STABILIZED_HEADING_SLEW_RADIANS_PER_SECOND,
        this.stabilizationBlend,
      ) * frameSeconds;
    const chase = this.planar(this.chaseHeading, new pc.Vec3());
    const headingStep = calculatePlanarHeadingStep(
      chase,
      this.planar(this.desiredChaseHeading, this.planarScratch),
      maximumHeadingStep,
    );
    const nextYaw = Math.atan2(chase.x, -chase.z) + headingStep;
    this.fromPlanar(Math.sin(nextYaw), -Math.cos(nextYaw), this.chaseHeading);
    this.forwardSpeed = this.smoothedVelocity.dot(this.chaseHeading);

    this.kartRight.cross(this.level, this.chaseHeading).normalize();
    this.signedSlipDegrees = clamp(
      calculateSignedSlipDegrees(
        this.planar(this.kartForward, new pc.Vec3()),
        this.planar(this.smoothedVelocity, this.planarScratch),
      ),
      -MAXIMUM_SLIP_DEGREES,
      MAXIMUM_SLIP_DEGREES,
    );
    this.slipOffset =
      (this.signedSlipDegrees / MAXIMUM_SLIP_DEGREES) *
      MAXIMUM_SLIP_OFFSET *
      (1 - this.stabilizationBlend);
    const speedRatio = this.speedRatio;
    this.composeShot(
      snapshot,
      settings,
      1,
      lerp(settings.lookAhead, settings.maximumLookAhead, speedRatio) *
        lerp(1, STABILIZED_LOOK_AHEAD_RATIO, this.stabilizationBlend),
    );
  }

  // `facing` 1 is the chase, behind the kart; -1 mirrors it ahead.
  private composeShot(
    snapshot: ChaseCameraSnapshot,
    settings: CameraSettings,
    facing: 1 | -1,
    lookAhead: number,
  ) {
    const slipOffset = this.slipOffset;
    this.desiredPosition
      .copy(snapshot.position)
      .sub(
        this.scaledHeading
          .copy(this.chaseHeading)
          .mulScalar(facing * settings.distance),
      );
    this.desiredPosition.add(
      this.scaledUp
        .copy(this.up)
        .mulScalar(settings.height + this.airborneBlend * AIRBORNE_VERTICAL_LAG),
    );
    this.desiredPosition.add(
      this.scaledRight.copy(this.kartRight).mulScalar(slipOffset),
    );

    this.desiredLookTarget
      .copy(snapshot.position)
      .add(this.scaledHeading.copy(this.chaseHeading).mulScalar(lookAhead));
    this.desiredLookTarget.add(this.scaledUp.copy(this.up).mulScalar(0.45));
    this.desiredLookTarget.add(
      this.scaledRight.copy(this.kartRight).mulScalar(slipOffset * 0.65),
    );
  }

  private resolveObstruction() {
    this.cameraPivot.copy(this.trackedPosition);
    this.cameraPivot.add(
      this.scaledUp.copy(this.up).mulScalar(CAMERA_PIVOT_HEIGHT),
    );
    const obstruction = this.findObstruction(this.desiredPosition);

    this.correctedPosition.copy(this.desiredPosition);
    this.obstructed = obstruction !== null;
    this.obstructionDistance = null;

    if (!obstruction) {
      return;
    }

    const hitDistance = this.pivotToHit
      .copy(obstruction.point)
      .sub(this.cameraPivot)
      .length();
    const correctedDistance = Math.max(hitDistance - OBSTRUCTION_MARGIN, 0);
    this.desiredDirection
      .copy(this.desiredPosition)
      .sub(this.cameraPivot)
      .normalize();

    this.correctedPosition
      .copy(this.cameraPivot)
      .add(this.desiredDirection.mulScalar(correctedDistance));
    this.obstructionDistance = correctedDistance;
  }

  /** What stands between the pivot and a place for the view; on a rail, nothing does. */
  private findObstruction(position: pc.Vec3) {
    return this.rail?.railed ? null : this.queryObstruction(this.cameraPivot, position);
  }

  // Probes the margin past `position`, so a wall just beyond it holds it
  // the margin short, as one it has crossed does.
  private holdShortOfObstruction(position: pc.Vec3) {
    this.desiredDirection.copy(position).sub(this.cameraPivot);
    const reach = this.desiredDirection.length();
    if (reach < Number.EPSILON) return;
    this.desiredDirection.mulScalar(1 / reach);
    this.pivotToHit
      .copy(this.desiredDirection)
      .mulScalar(reach + OBSTRUCTION_MARGIN)
      .add(this.cameraPivot);
    const obstruction = this.findObstruction(this.pivotToHit);
    if (!obstruction) return;
    const hitDistance = this.pivotToHit
      .copy(obstruction.point)
      .sub(this.cameraPivot)
      .length();
    const heldDistance = Math.max(hitDistance - OBSTRUCTION_MARGIN, 0);
    if (heldDistance >= reach) return;
    position
      .copy(this.cameraPivot)
      .add(this.desiredDirection.mulScalar(heldDistance));
    this.obstructed = true;
    this.obstructionDistance = Math.min(
      this.obstructionDistance ?? heldDistance,
      heldDistance,
    );
  }

  private calculateTrailingDistance() {
    const trailing = this.planar(
      this.planarScratch.copy(this.trackedPosition).sub(this.smoothedPosition),
      new pc.Vec3(),
    );
    const heading = this.planar(this.chaseHeading, this.planarScratch);
    return trailing.x * heading.x + trailing.z * heading.z;
  }

  private enforceReverseFraming(settings: CameraSettings) {
    // Forward smoothing leaves the camera farther behind. In reverse it creates
    // the opposite error: at speed, the kart can catch and cross the camera
    // plane. Correct only that unsafe longitudinal lag so reverse remains
    // orientation-led. A real obstruction remains authoritative.
    if (
      this.obstructed ||
      this.forwardSpeed >= -REVERSE_FRAMING_MINIMUM_SPEED
    ) {
      return;
    }

    const correction = settings.distance - this.calculateTrailingDistance();

    if (correction > 0) {
      this.smoothedPosition.sub(
        this.scaledHeading.copy(this.chaseHeading).mulScalar(correction),
      );
    }
  }

  private consumeImpact(impact: ChaseCameraImpact | null) {
    if (!impact || impact.id === this.lastImpactId) {
      return;
    }

    this.lastImpactId = impact.id;
    const strength = calculateImpactStrength(impact.approachSpeed);

    if (strength <= 0 || this.impactCooldown > 0) {
      return;
    }

    const normal = this.planarScratch.set(impact.normal.x, impact.normal.y, impact.normal.z);
    const rise = Math.max(normal.dot(this.level), 0) * 0.3;
    this.planar(normal, normal);
    this.fromPlanar(normal.x, normal.z, this.desiredImpactOffset);
    this.desiredImpactOffset.add(this.planarScratch.copy(this.level).mulScalar(rise));
    if (this.desiredImpactOffset.lengthSq() > Number.EPSILON) {
      this.desiredImpactOffset
        .normalize()
        .mulScalar(strength * IMPACT_MAXIMUM_OFFSET);
    }
    this.impactCooldown = IMPACT_COOLDOWN_SECONDS;
  }

  private applyCameraTransform(frameSeconds: number) {
    const cameraComponent = this.camera.camera;

    if (cameraComponent) {
      cameraComponent.fov = this.smoothedFov;
    }

    this.camera.setPosition(
      this.lookingBehind ? this.rearPosition : this.smoothedPosition,
    );
    this.camera.lookAt(
      this.lookingBehind ? this.rearLookTarget : this.smoothedLookTarget,
      this.up,
    );
    this.rail?.apply(frameSeconds, this.camera, {
      distance: this.getSettings().distance,
      lookBehind: this.lookingBehind,
      position: this.trackedPosition,
      rotation: this.trackedRotation,
      snaps: this.snapCount,
    });
  }

  private getDesiredFov(settings: CameraSettings) {
    return lerp(
      settings.fov,
      settings.maximumFov,
      this.speedRatio,
    );
  }

  private getSettings() {
    return this.canvas.clientHeight > this.canvas.clientWidth * 1.15
      ? MOBILE_SETTINGS
      : DESKTOP_SETTINGS;
  }
}

function copyPosition(vector: pc.Vec3): Position3 {
  return { x: vector.x, y: vector.y, z: vector.z };
}

function blendPlanarHeadings(
  start: pc.Vec3,
  end: pc.Vec3,
  amount: number,
  result: pc.Vec3,
) {
  const startYaw = Math.atan2(start.x, -start.z);
  const delta = calculatePlanarHeadingStep(start, end, Math.PI);
  const yaw = startYaw + delta * clamp(amount, 0, 1);

  return result.set(Math.sin(yaw), 0, -Math.cos(yaw));
}

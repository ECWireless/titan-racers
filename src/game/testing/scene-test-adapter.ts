import * as pc from "playcanvas";

import type { CourseTestObstacleId, Position3 } from "../contracts";
import type {
  KartDevelopmentValueMetadata,
  KartDevelopmentValues,
} from "../kart/kart-development-values";
import type { RaceAudioDebugState } from "../audio/race-audio";
import type { ChaseCameraDiagnostics } from "../camera/chase-camera";
import type {
  RaceProgressionResult,
  RaceSessionSnapshot,
} from "../race/race-session";

type CanvasPoint = { x: number; y: number } | null;

export type CollisionDebugState = {
  barrelCollisionAxis: number | null;
  courseDoors: Array<{
    id: string;
    lampLit: boolean;
    opened: boolean;
    openAngle: number;
  }>;
  /** Each loose thing, in document order: where its object stands now. */
  courseLoose: Array<{
    id: string;
    position: Position3;
    rotation: { w: number; x: number; y: number; z: number };
    role: "rest" | "mine" | "theirs";
    state: "awake" | "asleep" | "stopped";
  }>;
  barrelCollisionHeight: number | null;
  barrelCollisionRadius: number | null;
  barrelMaterialMapped: boolean;
  barrelPhysicsFriction: number | null;
  barrelPhysicsGroup: number | null;
  barrelPhysicsMask: number | null;
  barrelPhysicsRestitution: number | null;
  courseEntityCount: number;
  directionalLightCount: number;
  groundCollisionHalfExtentX: number | null;
  groundCollisionOffsetY: number | null;
  groundCollisionShape: string | null;
  groundIsDrivable: boolean;
  obstacleAInteractionRadius: number | null;
  obstacleAX: number | null;
  obstacleBlocksKart: boolean;
  obstacleCount: number;
  rampCount: number;
  startClear: boolean;
  startLineHasCollision: boolean;
  startLineHasRigidBody: boolean;
  startLineVisualCenterY: number | null;
  startLineVisualThickness: number | null;
  sunCastsShadows: boolean | null;
  sunDirection: Position3 | null;
  sunLinearColor: { b: number; g: number; r: number } | null;
  sunShadowResolution: number | null;
};

export type CameraDebugState = ChaseCameraDiagnostics & {
  /** The onboard view shows, not the chase. */
  firstPerson: boolean;
  nearClip: number;
  /** Where the race camera is drawn from, either view. */
  shownPosition: Position3;
};

export type KartDebugState = {
  actualTurnRadius: number | null;
  angularVelocity: Position3;
  angularSpeed: number;
  chassisClearance: number;
  driftSmokeLevels: Record<string, number>;
  driftSmokeWheelNames: string[];
  forward: Position3;
  geometricTurnRadius: number | null;
  isOverGround: boolean;
  linearVelocity: Position3;
  maximumLateralSpeed: number;
  maximumSlipAngle: number;
  maximumSteerAngle: number;
  maximumTireForceUtilization: number;
  maxForwardSpeed: number;
  manualRightingCooldownSeconds: number;
  manualRightingCount: number;
  rotation: { w: number; x: number; y: number; z: number };
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  speed: number;
  steerAngle: number;
  supportCount: number;
  supportEntityNames: string[];
  supportedWheelNames: string[];
  saturatedTireCount: number;
  developmentValueMetadata: Record<
    keyof KartDevelopmentValues,
    KartDevelopmentValueMetadata
  >;
  developmentValues: KartDevelopmentValues;
  /** Habitat gravity at the center of mass, m/s². */
  localGravity: number;
  up: Position3;
  verticalVelocity: number;
  wheelHubYs: Record<string, number>;
  wheelContactNormals: Record<string, Position3 | null>;
  wheelSurfaceMaterials: Record<string, { id: string; version: number } | null>;
  wheelLateralForces: Record<string, number>;
  wheelLateralScrubPowers: Record<string, number>;
  wheelLoads: Record<string, number>;
  wheelSlipAngles: Record<string, number>;
  wheelSteerAngles: Record<string, number>;
  wheelSweepFractions: Record<string, number | null>;
  wheelTireForceUtilizations: Record<string, number>;
  x: number;
  y: number;
  z: number;
  yawRate: number;
};

export type KartDebugPose = {
  angularVelocity?: Position3;
  ccdEnabled?: boolean;
  linearVelocity?: Position3;
  position: Position3;
  rotation: Position3;
};

/** The light a set of kart meshes takes: each distinct value among them. */
type KartLightingSample = {
  environments: Array<"habitat" | "interior" | "other">;
  lightChannels: Array<"indoor" | "outdoor" | "other">;
};

/** Null on a course without an inside. */
export type KartLightingDebugState = {
  batched: KartLightingSample;
  original: KartLightingSample;
} | null;

export type KartVisualDebugState = {
  component: Position3 | null;
  primitive: Position3 | null;
};

export type PresentationDebugState = {
  cameraTrackedPosition: Position3;
  physicsPosition: Position3;
  visualPosition: Position3;
};

export type RaceDebugState = RaceSessionSnapshot & {
  lastProgressionResult: RaceProgressionResult;
  /** In a room: this kart's contacts, and whether it's out of touch. */
  roomContacts?: {
    touchingSteps: number;
    fills: number;
    ownSeeThrough: boolean;
  };
};

export type SuspensionDebugState = {
  maximumCompression: number;
  maximumSupportedWheels: number;
  minimumChassisClearance: number;
  minimumSupportedWheels: number;
};

export type CollisionResponseDebugState = {
  ccdMotionThreshold: number | null;
  ccdSweptSphereRadius: number | null;
  contactedEntityNames: string[];
  impactFrameCount: number;
  maximumAngularSpeedAfterImpact: number;
  maximumApproachSpeed: number;
  maximumImpulse: number;
  maximumPhysicsSubsteps: number;
  postLinearVelocity: Position3;
  preLinearVelocity: Position3;
};

export type SceneTestApi = {
  /** Null where the browser has no Web Audio. */
  getAudioDebugState: () => RaceAudioDebugState | null;
  getCameraDebugState: () => CameraDebugState;
  getCollisionDebugState: () => CollisionDebugState;
  getCollisionResponseDebugState: () => CollisionResponseDebugState;
  /**
   * The ghost being raced: its finish time, and whether it is drawn now;
   * and how many course and kart parts are batched twice.
   */
  getGhostDebugState: () => {
    batchedTwice: number;
    finishMicroseconds: number | null;
    visible: boolean;
  };
  /** The last finished race's ghost, base64-encoded, or null. */
  getGhostRecording: () => string | null;
  getKartDebugState: () => KartDebugState;
  getKartLightingDebugState: () => KartLightingDebugState;
  getKartScreenPoint: () => CanvasPoint;
  getKartVisualDebugState: () => KartVisualDebugState;
  getPresentationDebugState: () => PresentationDebugState;
  getRaceDebugState: () => RaceDebugState;
  getSuspensionDebugState: () => SuspensionDebugState;
  /** Whether every batch was replaced. */
  rebuildKartBatches: () => boolean;
  requestRaceRecovery: () => void;
  resetKart: () => void;
  setCourseObjectDebugTransform: (
    objectId: CourseTestObstacleId,
    transform: { position?: Position3; rotation?: Position3 },
  ) => void;
  setKartDebugPose: (pose: KartDebugPose) => void;
  setKartDebugAngularVelocity: (angularVelocity: Position3) => void;
  setKartDevelopmentValues: (values: Partial<KartDevelopmentValues>) => void;
  setRaceDebugMovement: (
    previousPosition: Position3,
    currentPosition: Position3,
    preserveMotion?: boolean,
  ) => void;
  setSimulationPaused: (paused: boolean) => void;
  /** Stops drawing frames, so a test can step several pages at once. */
  setRenderingSuspended: (suspended: boolean) => void;
  setStartPosition: (position: Pick<Position3, "x" | "z">) => void;
  stepSimulation: (steps: number) => void;
  stepSimulationWithKartSamples: (steps: number) => KartDebugState[];
};

export function describeKartLighting(
  meshInstances: readonly pc.MeshInstance[],
  atlases: { habitat: pc.Texture; interior: pc.Texture },
): KartLightingSample {
  const distinct = <T extends string>(values: T[]) =>
    [...new Set(values)].sort();
  return {
    environments: distinct(
      meshInstances.map(({ material }) => {
        const atlas =
          material instanceof pc.StandardMaterial ? material.envAtlas : null;
        return atlas === atlases.interior
          ? "interior"
          : atlas === atlases.habitat
            ? "habitat"
            : "other";
      }),
    ),
    lightChannels: distinct(
      meshInstances.map(({ mask }) =>
        mask === pc.MASK_AFFECT_LIGHTMAPPED
          ? "indoor"
          : mask === pc.MASK_AFFECT_DYNAMIC
            ? "outdoor"
            : "other",
      ),
    ),
  };
}

export function attachSceneTestAdapter(
  canvas: HTMLCanvasElement,
  api: SceneTestApi,
) {
  const listeners: Array<[string, EventListener]> = [
    [
      "getAudioDebugState",
      ((
        event: CustomEvent<{
          respond: (state: RaceAudioDebugState | null) => void;
        }>,
      ) => {
        event.detail.respond(api.getAudioDebugState());
      }) as EventListener,
    ],
    [
      "getCameraDebugState",
      ((
        event: CustomEvent<{
          respond: (state: CameraDebugState) => void;
        }>,
      ) => {
        event.detail.respond(api.getCameraDebugState());
      }) as EventListener,
    ],
    [
      "getCollisionDebugState",
      ((
        event: CustomEvent<{
          respond: (state: CollisionDebugState) => void;
        }>,
      ) => {
        event.detail.respond(api.getCollisionDebugState());
      }) as EventListener,
    ],
    [
      "getCollisionResponseDebugState",
      ((
        event: CustomEvent<{
          respond: (state: CollisionResponseDebugState) => void;
        }>,
      ) => {
        event.detail.respond(api.getCollisionResponseDebugState());
      }) as EventListener,
    ],
    [
      "getKartDebugState",
      ((
        event: CustomEvent<{
          respond: (state: KartDebugState) => void;
        }>,
      ) => {
        event.detail.respond(api.getKartDebugState());
      }) as EventListener,
    ],
    [
      "getKartLightingDebugState",
      ((
        event: CustomEvent<{
          respond: (state: KartLightingDebugState) => void;
        }>,
      ) => {
        event.detail.respond(api.getKartLightingDebugState());
      }) as EventListener,
    ],
    [
      "getKartScreenPoint",
      ((
        event: CustomEvent<{
          respond: (point: CanvasPoint) => void;
        }>,
      ) => {
        event.detail.respond(api.getKartScreenPoint());
      }) as EventListener,
    ],
    [
      "getKartVisualDebugState",
      ((
        event: CustomEvent<{
          respond: (state: KartVisualDebugState) => void;
        }>,
      ) => {
        event.detail.respond(api.getKartVisualDebugState());
      }) as EventListener,
    ],
    [
      "getPresentationDebugState",
      ((
        event: CustomEvent<{
          respond: (state: PresentationDebugState) => void;
        }>,
      ) => {
        event.detail.respond(api.getPresentationDebugState());
      }) as EventListener,
    ],
    [
      "getGhostDebugState",
      ((
        event: CustomEvent<{
          respond: (state: ReturnType<SceneTestApi["getGhostDebugState"]>) => void;
        }>,
      ) => {
        event.detail.respond(api.getGhostDebugState());
      }) as EventListener,
    ],
    [
      "getGhostRecording",
      ((event: CustomEvent<{ respond: (ghost: string | null) => void }>) => {
        event.detail.respond(api.getGhostRecording());
      }) as EventListener,
    ],
    [
      "getRaceDebugState",
      ((
        event: CustomEvent<{
          respond: (state: RaceDebugState) => void;
        }>,
      ) => {
        event.detail.respond(api.getRaceDebugState());
      }) as EventListener,
    ],
    [
      "getSuspensionDebugState",
      ((
        event: CustomEvent<{
          respond: (state: SuspensionDebugState) => void;
        }>,
      ) => {
        event.detail.respond(api.getSuspensionDebugState());
      }) as EventListener,
    ],
    [
      "rebuildKartBatches",
      ((event: CustomEvent<{ respond: (rebuilt: boolean) => void }>) => {
        event.detail.respond(api.rebuildKartBatches());
      }) as EventListener,
    ],
    [
      "requestRaceRecovery",
      (() => {
        api.requestRaceRecovery();
      }) as EventListener,
    ],
    [
      "resetKart",
      (() => {
        api.resetKart();
      }) as EventListener,
    ],
    [
      "setRaceDebugMovement",
      ((
        event: CustomEvent<{
          currentPosition: Position3;
          preserveMotion?: boolean;
          previousPosition: Position3;
        }>,
      ) => {
        api.setRaceDebugMovement(
          event.detail.previousPosition,
          event.detail.currentPosition,
          event.detail.preserveMotion,
        );
      }) as EventListener,
    ],
    [
      "setSimulationPaused",
      ((event: CustomEvent<{ paused: boolean }>) => {
        api.setSimulationPaused(event.detail.paused);
      }) as EventListener,
    ],
    [
      "setRenderingSuspended",
      ((event: CustomEvent<{ suspended: boolean }>) => {
        api.setRenderingSuspended(event.detail.suspended);
      }) as EventListener,
    ],
    [
      "stepSimulation",
      ((event: CustomEvent<{ steps: number }>) => {
        api.stepSimulation(event.detail.steps);
      }) as EventListener,
    ],
    [
      "stepSimulationWithKartSamples",
      ((
        event: CustomEvent<{
          respond: (states: KartDebugState[]) => void;
          steps: number;
        }>,
      ) => {
        event.detail.respond(
          api.stepSimulationWithKartSamples(event.detail.steps),
        );
      }) as EventListener,
    ],
    [
      "setKartDebugAngularVelocity",
      ((event: CustomEvent<{ angularVelocity: Position3 }>) => {
        api.setKartDebugAngularVelocity(event.detail.angularVelocity);
      }) as EventListener,
    ],
    [
      "setKartDebugPose",
      ((event: CustomEvent<{ pose: KartDebugPose }>) => {
        api.setKartDebugPose(event.detail.pose);
      }) as EventListener,
    ],
    [
      "setKartDevelopmentValues",
      ((event: CustomEvent<{ values: Partial<KartDevelopmentValues> }>) => {
        api.setKartDevelopmentValues(event.detail.values);
      }) as EventListener,
    ],
    [
      "setStartPosition",
      ((event: CustomEvent<{ position: Pick<Position3, "x" | "z"> }>) => {
        api.setStartPosition(event.detail.position);
      }) as EventListener,
    ],
    [
      "setCourseObjectDebugTransform",
      ((
        event: CustomEvent<{
          objectId: CourseTestObstacleId;
          transform: { position?: Position3; rotation?: Position3 };
        }>,
      ) => {
        api.setCourseObjectDebugTransform(
          event.detail.objectId,
          event.detail.transform,
        );
      }) as EventListener,
    ],
  ];

  listeners.forEach(([eventName, listener]) => {
    canvas.addEventListener(eventName, listener);
  });

  return () => {
    listeners.forEach(([eventName, listener]) => {
      canvas.removeEventListener(eventName, listener);
    });
  };
}

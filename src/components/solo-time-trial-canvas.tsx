"use client";

import * as pc from "playcanvas";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  type CourseLoadTimings,
  FrameBudgetOverlay,
  type FrameBudgetReport,
} from "@/components/frame-budget-overlay";
import { KartStatsDrawer } from "@/components/kart-stats-drawer";
import {
  type RunStanding,
  RunStandingSummary,
} from "@/components/run-standing";
import {
  FirstPersonToggle,
  GhostSetting,
  type GhostSettingChoice,
  SoundToggle,
  VolumeControl,
} from "@/components/setting-switch";
import { copyLink, ghostLinkUrl, copyNoteFor } from "@/lib/share-link";
import type {
  CourseTestObstacleId,
  DrivingInput,
  Position3,
} from "@/game/contracts";
import {
  KartCollisionObserver,
  type KartCollisionContact,
} from "@/game/collision/kart-collision-observer";
import {
  createRaceAudio,
  raceAudioAwaitsGesture,
  readSoundOn,
  endRaceAudio,
  unlockRaceAudio,
  type RaceAudio,
} from "@/game/audio/race-audio";
import {
  approachIndoors,
  getStreamLevel,
} from "@/game/audio/ambience-mapping";
import {
  getAudioSurface,
  getAudioWheel,
  getBodyScrapeLevel,
  getContactObjectId,
  getLooseDistanceLevel,
  getLooseSizeLevel,
  getLooseStrength,
  getMotorAudioState,
  getRaceCue,
  ImpactAudioGate,
  LandingAudioDetector,
  LooseAudioGate,
  getObjectImpactMaterial,
  PARK_IMPACT_MATERIALS,
  resolveImpactMaterial,
  SILENT_MOTOR,
  TIPPED_UPRIGHTNESS,
  type AudioWheel,
  type ImpactMaterial,
  type LooseStruck,
} from "@/game/audio/race-audio-mapping";
import {
  DEFAULT_KART_COLLISION_CONSTRUCTION,
  deriveKartCcdConfiguration,
  KART_COLLISION_SOLVER_POLICY,
  selectKartPhysicsSubsteps,
} from "@/game/collision/kart-collision-model";
import {
  calculateImpactStrength,
  ChaseCamera,
  selectStrongerImpact,
  type ChaseCameraImpact,
  type ChaseCameraSnapshot,
  type ObstructionQuery,
} from "@/game/camera/chase-camera";
import {
  collectKartBoxes,
  findFirstPersonMounts,
  FIRST_PERSON_NEAR_CLIP,
  FirstPersonCamera,
} from "@/game/camera/first-person-camera";
import { readFirstPersonView } from "@/game/camera/first-person-setting";
import {
  buildCourseLighting,
  ENCLOSURE_SUN_ID,
  projectCourseLighting,
} from "@/game/course/build-course-lighting";
import {
  addCourseClearing,
  buildRoughCourse,
} from "@/game/course/build-rough-course";
import { getCourseMovingModels } from "@/game/course/course-moving-models";
import { addCourseStaticShadow } from "@/game/course/course-static-shadow";
import {
  createCourseInteriorAtlas,
  createCourseInteriorTest,
  createKartInteriorLighting,
  countPartsBatchedTwice,
  getBatchMeshInstances,
} from "@/game/course/course-interior";
import { createCourseSurfaceMaterials } from "@/game/course/course-surface-materials";
import { getCourseBrickWear } from "@/game/course/course-visual-policy";
import {
  getCourseWaterDistance,
  getCourseWaterVolumes,
  isUnderCourseWater,
} from "@/game/course/course-water";
import { joinCourseBatchGroup } from "@/game/course/course-batch-groups";
import {
  drawsCourseIndoorModels,
  loadCourseModelMeshes,
  needsCourseModelMeshes,
} from "@/game/course/course-model-meshes";
import { loadCourseKitImages, loadCourseSurfaceImages } from "@/game/course/course-surface-textures";
import {
  getCourseClearingLane,
  hasCourseClearingGateDoor,
  isCourseClearingGateDoor,
} from "@/game/course/course-clearing";
import {
  type BackRoadMarker,
  crossesBackRoadLine,
  passedBackRoadMarker,
} from "@/game/course/course-back-road";
import { addCourseBackRoad } from "@/game/course/course-back-road-scene";
import {
  fromPipe,
  passedPipeMarker,
  PIPE_INSIDE,
  PIPE_START_BEFORE,
  type PipeMarker,
  pipeSpeedLimit,
  readPipeSwitch,
  toPipe,
} from "@/game/course/course-pipe";
import { createPipeInside, type PipeInside } from "@/game/course/course-pipe-scene";
import { riverRoadEyeGain } from "@/game/course/course-river-road-lamps";
import { hasRiverRoad } from "@/game/course/course-river-road-plan";
import { isOutsideParkWalls } from "@/game/course/course-river-road";
import { createRiverReturn, seeRiverReturn } from "@/game/course/course-river-road-return";
import { addCourseOrchard, loadCourseOrchardImages } from "@/game/course/course-orchard-scene";
import {
  type CourseDocument,
  getCourseInteriorKind,
  getCourseStartTransform,
  isDrawnByCourseKit,
  ROUGH_COURSE_DOCUMENT,
} from "@/game/course/course-document";
import {
  createEnclosureView,
  drawsEnclosure,
} from "@/game/enclosure/enclosure-view";
import { getHabitatLight } from "@/game/enclosure/habitat-light";
import { getApprovedEnclosure, sceneLux } from "@/game/enclosure/island-three";
import { addCourseDoors } from "@/game/course/course-doors";
import {
  addCourseLooseObjects,
  COURSE_LOOSE_RIVAL,
} from "@/game/course/course-loose-objects";
import { getCourseLooseSound, getCourseLooseType } from "@/game/course/course-loose-types";
import {
  addKartWheelPushers,
  type AmmoKartBody,
} from "@/game/course/kart-wheel-pushers";
import { addCourseLamps, courseLampLux } from "@/game/course/course-lamps";
import {
  addCourseTrees,
  createCourseTreeMaterials,
} from "@/game/course/course-trees";
import { PlayerInputManager } from "@/game/input/player-input-manager";
import { isEditableKeyboardTarget } from "@/game/input/keyboard-input";
import { useControllerMenuNavigation } from "@/game/input/use-controller-menu-navigation";
import {
  HeardMotion,
  remoteMotorState,
  type RemoteMotorState,
  remoteVoiceMix,
} from "@/game/audio/remote-motor-voice";
import { playUiSound } from "@/game/audio/ui-sounds";
import {
  normalizeTouchJoystick,
  type TouchButtonAction,
} from "@/game/input/touch-input";
import {
  DynamicKartController,
  type DynamicWheel,
} from "@/game/kart/dynamic-kart-controller";
import {
  getLateralScrubPower,
  KartDriftSmoke,
} from "@/game/kart/kart-drift-smoke";
import {
  KART_SURFACE_EFFECT_POLICY,
  KartSurfaceEffects,
} from "@/game/kart/kart-surface-effects";
import {
  getKartContactFootprint,
  KartContactShadow,
  type KartContactShadowGround,
} from "@/game/kart/kart-contact-shadow";
import {
  getManualRightingAxis,
  getManualRightingCaptureLocalTorqueImpulse,
  getManualRightingGeometry,
  getManualRightingHullLiftClearance,
  getManualRightingLiftImpulse,
  getManualRightingLocalTorqueImpulse,
  getManualRightingTorqueScale,
  KART_MANUAL_RIGHTING_POLICY,
} from "@/game/kart/kart-righting";
import {
  applyKartDevelopmentOverrides,
  createKartDevelopmentValues,
  KART_DEVELOPMENT_VALUE_METADATA,
  resolveKartDevelopmentValues,
  type KartDevelopmentValues,
} from "@/game/kart/kart-development-values";
import type { KartAssemblyDocument } from "@/game/kart/kart-assembly-document";
import {
  createKartAssemblyVisual,
  getRenderedKartColor,
  type KartWheelVisual,
  poseKartWheelVisual,
} from "@/game/kart/kart-assembly-visual";
import { createBalancedKartDocument } from "@/game/kart/balanced-kart-document";
import { getApprovedKartComponent } from "@/game/kart/kart-component-registry";
import type { KartPartFinish } from "@/game/kart/kart-part-visual-geometry";
import {
  createKartVisualMaterial,
  setKartWheelSweeps,
} from "@/game/kart/kart-visual-material";
import {
  getWheelShutterSeconds,
  getWheelSpinRate,
  type WheelSpinContact,
} from "@/game/kart/kart-wheel-spin";
import {
  deriveKartSnapshot,
  type PersistedResolvedKartSnapshot,
  type ResolvedKartWheelStation,
} from "@/game/kart/kart-derivation";
import {
  deriveKartPrincipalAxes,
  type KartInertiaTensor,
} from "@/game/kart/kart-principal-axes";
import {
  scaleReferenceKartLength,
  type KartReferenceVector,
} from "@/game/kart/kart-reference-construction";
import { PHYSICS_GROUP, PHYSICS_MASK } from "@/game/physics/collision-groups";
import {
  COURSE_LEVEL_REACH,
  getLevelRotation,
  getRaceUp,
} from "@/game/physics/rotating-habitat";
import {
  createPlayCanvasRuntime,
  loadAmmoPhysics,
} from "@/game/runtime/playcanvas-application";
import {
  configureRigidBodyCcd,
  getRigidBodyCcdConfiguration,
  setExplicitRigidBodyInertia,
} from "@/game/runtime/ammo-rigid-body";
import {
  applySceneLook,
  applyShadowPolicy,
  EXPOSURE,
  getNearShadowCascadeReach,
  steadyShadowFit,
} from "@/game/render/scene-look";
import { FrameBudgetRecorder } from "@/game/runtime/frame-budget";
import { createRaceSessionConfig } from "@/game/race/race-course";
import { holdRun } from "@/game/race/held-run";
import { CURRENT_PHYSICS_VERSION } from "@/game/physics/physics-version";
import {
  encodeRunRecording,
  requestRunTicket,
  type RunTicketOutcome,
  submitRun,
} from "@/game/race/run-submission";
import {
  createLoadingRacePresentationSnapshot,
  createRacePresentationSnapshot,
  isIncompleteLapRoute,
  formatRaceSpeed,
  racePresentationSnapshotsEqual,
  resolveRaceSpeedUnit,
  type RacePresentationSnapshot,
  type RaceSpeedUnit,
} from "@/game/race/race-presentation";
import {
  RaceSession,
  type RaceProgressionResult,
  type RaceTransform,
} from "@/game/race/race-session";
import {
  attachSceneTestAdapter,
  describeKartLighting,
} from "@/game/testing/scene-test-adapter";
import {
  type BoardGhost,
  type DeviceGhost,
  forgetDeviceGhost,
  type GhostChoice,
  type GhostKart,
  type GhostSetting as GhostSettingValue,
  isRacerGhostKind,
  keepDeviceGhostIfBest,
  readDeviceGhost,
  readGhostSetting,
  subscribeGhostSetting,
} from "@/game/ghost/device-ghost";
import {
  boardGhostOrDeviceBest,
  fetchRaceGhost,
  type RaceGhost,
} from "@/game/ghost/board-ghost";
import {
  createGhostKartVisual,
  createGhostMaterial,
  createSeeThroughSwitch,
  type GhostKartVisual,
} from "@/game/ghost/ghost-kart-visual";
import { createGhostPose, GhostPlayback } from "@/game/ghost/ghost-playback";
import { kartContactShape } from "@/game/room/kart-contact";
import { isOwnKartOutOfTouch, PageContacts } from "@/game/room/page-contacts";
import type { PageThingMotion } from "@/game/room/page-things";
import { ROOM_CONTACT } from "@/game/room/room-contacts";
import { roomGridStart } from "@/game/room/room-course";
import { dueRoomDoorOpenings } from "@/game/room/room-doors";
import {
  ROOM_DOOR_SWING_LIMIT,
  ROOM_RACE_LIMIT_MS,
  type RoomClientMessage,
} from "@/game/room/room-protocol";
import {
  type CanvasRoom,
  ROOM_CATCH_UP_US,
  ROOM_STATE_INTERVAL_MS,
} from "@/game/room/room-race";
import { DEFAULT_FIXED_STEP_SECONDS } from "@/game/runtime/fixed-step-clock";
import {
  encodeGhostTrace,
  GhostRecorder,
  type GhostSample,
  ghostTraceToBase64,
} from "@/game/ghost/ghost-trace";
import {
  GameplayRunTelemetry,
  type GameplayRaceIdentity,
  httpGameplayTelemetrySink,
  type GameplayRunFailureCode,
} from "@/game/telemetry/gameplay-run-events";

const DEFAULT_BALANCED_KART_DOCUMENT = createBalancedKartDocument();
const KART_RESET_FALL_Y = -10;
/** How far the race camera sees, metres: the back road's other course and beyond. */
const RACE_CAMERA_FAR_CLIP = 2_500;
const KART_TAP_MAX_DURATION_MS = 300;
const KART_TAP_MAX_MOVEMENT_PX = 12;

function subscribeToRaceSpeedUnit() {
  return () => {};
}

function getBrowserRaceSpeedUnit() {
  return resolveRaceSpeedUnit(navigator.languages);
}

function getServerRaceSpeedUnit(): RaceSpeedUnit {
  return "km/h";
}
const NEUTRAL_DRIVING_INPUT: DrivingInput = {
  brake: 0,
  handbrake: 0,
  reset: false,
  steer: 0,
  throttle: 0,
};

function toPcVector(vector: KartReferenceVector) {
  return new pc.Vec3(vector.x, vector.y, vector.z);
}

function toFixedStep(value: number) {
  const roundedValue = Number(value.toFixed(2));

  return Object.is(roundedValue, -0) ? 0 : roundedValue;
}

function getKartPhysicsLocalPosition(
  position: pc.Vec3,
  centerOfMass: Readonly<KartReferenceVector>,
  assemblyToPrincipalRotation: pc.Quat,
) {
  return assemblyToPrincipalRotation.transformVector(
    position.sub(toPcVector(centerOfMass)),
  );
}

function getKartPhysicsLocalRotation(
  authoredEulerAngles: pc.Vec3,
  assemblyToPrincipalRotation: pc.Quat,
) {
  return new pc.Quat().mul2(
    assemblyToPrincipalRotation,
    new pc.Quat().setFromEulerAngles(
      authoredEulerAngles.x,
      authoredEulerAngles.y,
      authoredEulerAngles.z,
    ),
  );
}

function getKartPhysicsRotation(
  assemblyRotation: pc.Quat,
  principalToAssemblyRotation: pc.Quat,
) {
  return new pc.Quat().mul2(
    assemblyRotation,
    principalToAssemblyRotation,
  );
}

function getKartRootPosition(
  chassisPosition: pc.Vec3,
  rotation: pc.Quat,
  centerOfMass: Readonly<KartReferenceVector>,
) {
  return chassisPosition.add(
    rotation.transformVector(toPcVector(centerOfMass)),
  );
}

const ENABLE_SCENE_TEST_HOOKS = process.env.NODE_ENV !== "production";
// How long the park grows at a time behind the loading screen, at least:
// it leaves the screen's own picture most of each frame.
const PARK_SLICE_MS = 8;
// How long the park waits for a frame to be drawn before going on without.
const PARK_FRAME_WAIT_MS = 1_000;

type SceneInitializationTestControl = {
  contextRestoreTimeoutMs?: number;
  forcePostRuntimeFailure?: boolean;
  forceRaceSessionFailure?: boolean;
  runtimeDestroyCount?: number;
};

function getSceneInitializationTestControl() {
  if (!ENABLE_SCENE_TEST_HOOKS) {
    return undefined;
  }

  return (
    globalThis as typeof globalThis & {
      __TITAN_RACERS_SCENE_TEST__?: SceneInitializationTestControl;
    }
  ).__TITAN_RACERS_SCENE_TEST__;
}

type SoloTimeTrialCanvasProps = {
  courseDocument?: CourseDocument;
  /** The course's published revision; null or omitted for a bundled seed. */
  courseRevision?: number | null;
  /** Race your best ghost on this device and keep a new best. */
  ghosts?: boolean;
  /** A ghost from the board, raced instead of your best on this device. */
  boardGhost?: BoardGhost | null;
  /**
   * The username of a ghost link's or leaderboard row's racer, whose ghost
   * `boardGhost` is: the pause menu offers them first for the whole race.
   */
  ghostRacer?: string | null;
  includeCollisionFixtures?: boolean;
  kartDocument?: KartAssemblyDocument;
  /** The kart's published revision; null or omitted for a bundled kart. */
  kartRevision?: number | null;
  kartSnapshot?: PersistedResolvedKartSnapshot;
  /** Times from the loading screen, shown on the `?perf=1` readout. */
  loadTimings?: CourseLoadTimings;
  /**
   * A loading screen covers the race: it hides its own loader and holds the
   * countdown until this turns false.
   */
  covered?: boolean;
  onExit: () => void;
  /**
   * Called once the scene is ready to start, or has failed to load; and
   * once more, with false, if a ready scene later fails for good (its
   * graphics lost and not restored).
   */
  onLoaded?: (ready: boolean) => void;
  /**
   * Receives the `?perf=1` report as the race unmounts, for a page that
   * shows it after the race is gone (a room's results replace the race).
   */
  onFrameBudgetReport?: (report: FrameBudgetReport) => void;
  /** Receives the race's own exit, which records it, while mounted. */
  exitRef?: RefObject<(() => void) | null>;
  recordTelemetry?: boolean;
  sessionLabel?: string;
  /** Submit a logged-in racer's runs for the leaderboard. */
  submitsRuns?: boolean;
  /** Test readout of height above the habitat floor and local gravity. */
  showHabitatReadout?: boolean;
  /**
   * Races a private room: its clock starts and keeps the race, opponents
   * are drawn, and the room shows the results. Fixed for the mount.
   */
  room?: CanvasRoom;
};
type SoloSceneControls = {
  clearInput: () => void;
  pressTouchButton: (pointerId: number, action: TouchButtonAction) => void;
  releaseTouch: (pointerId: number) => void;
  requestKartTapRighting: (clientX: number, clientY: number) => boolean;
  requestTouchReset: () => void;
  restartRace: () => boolean;
  /** Hides the ghost at once; a paused race draws no pose updates. */
  hideGhost: () => void;
  /** Shows the ghost again where it was, for the same reason. */
  showGhost: () => void;
  setKartDevelopmentValues: (values: Partial<KartDevelopmentValues>) => void;
  setTouchJoystick: (pointerId: number, x: number, y: number) => void;
  setPaused: (paused: boolean) => void;
};
type KartTapCandidate = {
  pointerId: number;
  startedAt: number;
  startX: number;
  startY: number;
};

const TOUCH_KEYBOARD_POINTER_IDS: Record<TouchButtonAction, number> = {
  accelerate: -1,
  brakeReverse: -2,
  lookBehind: -4,
};
const TOUCH_KEYBOARD_JOYSTICK_POINTER_ID = -3;
const TOUCH_BUTTON_CLASSES: Record<TouchButtonAction, string> = {
  accelerate: "race-touch-pedal race-touch-accelerator",
  brakeReverse: "race-touch-pedal race-touch-brake",
  lookBehind: "race-touch-utility race-touch-look-behind",
};

function LookBehindIcon() {
  // A rear-view mirror with an arrow pointing back.
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <rect height="9" rx="4.5" width="18" x="3" y="5" />
      <path d="M12 14v4M9 18h6M15 9.5H9m2-2-2 2 2 2" />
    </svg>
  );
}

function ResetIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M6.3 7.2A7 7 0 1 1 5 14" />
      <path d="M6.3 3.8v3.4H2.9" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M8 6v12M16 6v12" />
    </svg>
  );
}

function AcceleratorIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M9.5 3.5h5l1.7 17h-8.4l1.7-17Z" />
      <path d="M10.2 8h4M9.7 12h4.6M9.3 16h5.4" />
    </svg>
  );
}

function BrakeIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <rect height="12" rx="3" width="18" x="3" y="6" />
      <path d="M7 10h10M7 14h10" />
    </svg>
  );
}

function setTouchButtonPresentation(
  elements: Partial<Record<TouchButtonAction, HTMLButtonElement>>,
  action: TouchButtonAction,
  active: boolean,
) {
  elements[action]?.setAttribute("aria-pressed", String(active));
}

function clearTouchButtonPresentation(
  elements: Partial<Record<TouchButtonAction, HTMLButtonElement>>,
) {
  setTouchButtonPresentation(elements, "accelerate", false);
  setTouchButtonPresentation(elements, "brakeReverse", false);
  setTouchButtonPresentation(elements, "lookBehind", false);
}

function setTouchJoystickPresentation(
  joystickElement: HTMLDivElement | null,
  knob: HTMLSpanElement | null,
  x: number,
  y: number,
) {
  const rawMagnitude = Math.hypot(x, y);
  const clampedScale = rawMagnitude > 1 ? 1 / rawMagnitude : 1;
  const visualX = Number.isFinite(x) ? x * clampedScale : 0;
  const visualY = Number.isFinite(y) ? y * clampedScale : 0;
  const joystick = normalizeTouchJoystick(x, y);
  if (joystickElement) {
    joystickElement.dataset.active = String(
      joystick.x !== 0 || joystick.y !== 0,
    );
    joystickElement.dataset.steer = String(Number(joystick.x.toFixed(2)));
    joystickElement.dataset.throttle = String(Number((-joystick.y).toFixed(2)));
  }
  if (knob) {
    const maximumTravel = joystickElement
      ? Math.max((joystickElement.clientWidth - knob.offsetWidth) / 2, 0)
      : 0;
    knob.style.transform = `translate(-50%, -50%) translate(${visualX * maximumTravel}px, ${visualY * maximumTravel}px)`;
  }
}

/** The finishing state is sent again this much later. */
const ROOM_FINISH_REPEAT_MS = 500;
/** Opponents further than this from the camera cast no shadow. */
const OPPONENT_SHADOW_METRES = 40;
/**
 * Room left for a kart's shadow to fall away from it, as off a jump: only
 * this far inside the sun's near cascade does the kart cast into no other.
 */
const KART_SHADOW_REACH_METRES = 4;
/** A kart's tire can shove a loose thing whose middle is within this of the kart's. */
const LOOSE_KART_REACH_METRES = 1.5;

type RoomKartStateMessage = Extract<RoomClientMessage, { type: "state" }>;

export function SoloTimeTrialCanvas({
  courseDocument = ROUGH_COURSE_DOCUMENT,
  courseRevision = null,
  ghosts = false,
  boardGhost = null,
  ghostRacer = null,
  includeCollisionFixtures = false,
  kartDocument = DEFAULT_BALANCED_KART_DOCUMENT,
  kartRevision = null,
  exitRef,
  kartSnapshot,
  loadTimings,
  covered = false,
  onExit,
  onLoaded,
  onFrameBudgetReport,
  recordTelemetry = true,
  sessionLabel,
  showHabitatReadout = false,
  submitsRuns = false,
  room,
}: SoloTimeTrialCanvasProps) {
  const COURSE_DOCUMENT = courseDocument;
  const [ROOM] = useState(room ?? null);
  const raceIdentity = useMemo<GameplayRaceIdentity>(
    () => ({
      courseId: courseDocument.courseId,
      courseRevision,
      kartId: kartDocument.kartId,
      kartRevision,
    }),
    [courseDocument.courseId, courseRevision, kartDocument.kartId, kartRevision],
  );
  // Read by the scene's restart, which outlives a render.
  const raceIdentityRef = useRef(raceIdentity);
  useEffect(() => {
    raceIdentityRef.current = raceIdentity;
  }, [raceIdentity]);
  // Races mount only after a click, so reading storage here is safe.
  // The board's ghost if one was loaded, else your best on this device.
  const [
    {
      fromDevice: initialGhostFromDevice,
      ghost: initialGhost,
      kind: initialGhostKind,
    },
  ] = useState(
    (): RaceGhost =>
      boardGhost || ghosts
        ? boardGhostOrDeviceBest(
            boardGhost,
            courseDocument.courseId,
            courseRevision,
          )
        : { fromDevice: true, ghost: null, kind: "own_best" },
  );
  // A racer's ghost picked from a link or the board shows even if the
  // setting was Off; the pause menu can still hide it.
  const [ghostOn, setGhostOn] = useState(
    () =>
      readGhostSetting() !== "off" ||
      (boardGhost !== null && isRacerGhostKind(boardGhost.kind)),
  );
  const ghostOnRef = useRef(ghostOn);
  useEffect(() => {
    ghostOnRef.current = ghostOn;
  }, [ghostOn]);
  const ghostSetting = useSyncExternalStore<GhostSettingValue>(
    subscribeGhostSetting,
    readGhostSetting,
    () => "course_best",
  );
  // The kind of ghost being raced, which the pause menu's setting compares.
  const [runningGhostKind, setRunningGhostKind] =
    useState<RaceGhost["kind"]>(initialGhostKind);
  // A race from a ghost link or a leaderboard row: that racer's ghost, which
  // the pause menu offers as its own choice for the whole race.
  const [linkedGhost] = useState<BoardGhost | null>(() =>
    ghostRacer !== null && boardGhost && isRacerGhostKind(boardGhost.kind)
      ? boardGhost
      : null,
  );
  // Whether the pause menu shows the racer chosen rather than the saved
  // setting; it starts chosen.
  const [racerChosen, setRacerChosen] = useState(linkedGhost !== null);
  // The other best, or the racer again, chosen in the pause menu: a best is
  // fetched now (undefined until it answers); either is raced from the next
  // Restart or Race again.
  const nextGhostRef = useRef<{
    boardGhost: BoardGhost | null | undefined;
    choice: GhostChoice | "racer";
  } | null>(null);
  const [nextGhostChoice, setNextGhostChoice] = useState<
    GhostChoice | "racer" | null
  >(null);
  const ghostChoiceShown: GhostSettingChoice = racerChosen
    ? "racer"
    : ghostSetting;
  const kartRuntime = useMemo(() => {
    const snapshot = kartSnapshot ?? deriveKartSnapshot(kartDocument);
    const inertiaTensor: KartInertiaTensor =
      snapshot.massProperties.inertiaTensor;
    const principalAxes = deriveKartPrincipalAxes(inertiaTensor);
    const principalToAssemblyRotation = new pc.Quat(
      principalAxes.principalToAssemblyRotation.x,
      principalAxes.principalToAssemblyRotation.y,
      principalAxes.principalToAssemblyRotation.z,
      principalAxes.principalToAssemblyRotation.w,
    );
    const assemblyToPrincipalRotation =
      principalToAssemblyRotation.clone().invert();
    const contactPlaneY =
      (
        snapshot.geometry
          .wheelStations as readonly ResolvedKartWheelStation[]
      ).reduce(
        (sum, wheel) => sum + wheel.position.y - wheel.radius,
        0,
      ) / snapshot.geometry.wheelStations.length;
    const centerOfMass = snapshot.massProperties.centerOfMass;
    const dimensions = snapshot.geometry.dimensions;
    const clearanceDatumHeight = Math.min(
      ...snapshot.geometry.collisionCompound.map((primitive) =>
        primitive.shape === "box"
          ? primitive.transform.position.y - primitive.size.y / 2
          : primitive.transform.position.y -
            (primitive.axis === "y" ? primitive.height / 2 : primitive.radius),
      ),
    );

    return {
      ccdConfiguration: deriveKartCcdConfiguration({
        smallestRelevantCrossSection:
          snapshot.geometry.smallestRelevantCrossSection,
      }),
      centerOfMass,
      collisionRadius: Math.hypot(dimensions.x, dimensions.y, dimensions.z) / 2,
      clearanceDatumHeight,
      developmentValues: createKartDevelopmentValues(
        snapshot.physicalProfile,
        snapshot.registryReferences.tireCompound,
      ),
      datumHeight: contactPlaneY === 0 ? 0 : -contactPlaneY,
      dimensions,
      document: kartDocument,
      geometryOffset: {
        x: -centerOfMass.x,
        y: -centerOfMass.y,
        z: -centerOfMass.z,
      },
      assemblyToPrincipalRotation,
      inertiaTensor,
      principalInertia: new pc.Vec3(
        principalAxes.principalMoments.x,
        principalAxes.principalMoments.y,
        principalAxes.principalMoments.z,
      ),
      principalToAssemblyRotation,
      manualRightingGeometry: {
        ...getManualRightingGeometry(dimensions.z),
        // Collision box corners (cylinders by their bounds) relative to the
        // center of mass, in assembly axes, including the wheel guard.
        hullPoints: [
          ...snapshot.geometry.collisionCompound,
          ...("wheelGuard" in snapshot.geometry
            ? [{ ...snapshot.geometry.wheelGuard, shape: "box" as const }]
            : []),
        ].flatMap((primitive) => {
          const halfExtents =
            primitive.shape === "box"
              ? toPcVector(primitive.size).mulScalar(0.5)
              : new pc.Vec3(
                  primitive.axis === "x" ? primitive.height / 2 : primitive.radius,
                  primitive.axis === "y" ? primitive.height / 2 : primitive.radius,
                  primitive.axis === "z" ? primitive.height / 2 : primitive.radius,
                );
          const { position, rotationDegrees } = primitive.transform;
          const rotation = new pc.Quat().setFromEulerAngles(
            rotationDegrees.x,
            rotationDegrees.y,
            rotationDegrees.z,
          );
          return [-1, 1].flatMap((sx) =>
            [-1, 1].flatMap((sy) =>
              [-1, 1].map((sz) => {
                const point = rotation
                  .transformVector(
                    new pc.Vec3(
                      sx * halfExtents.x,
                      sy * halfExtents.y,
                      sz * halfExtents.z,
                    ),
                  )
                  .add(toPcVector(position))
                  .sub(toPcVector(centerOfMass));
                return { x: point.x, y: point.y, z: point.z };
              }),
            ),
          );
        }),
      },
      mass: snapshot.massProperties.totalMass,
      rootHeight: centerOfMass.y - contactPlaneY,
      snapshot,
      steeringGeometry: {
        centerOfMassHeight: centerOfMass.y - contactPlaneY,
        trackWidth: snapshot.geometry.trackWidth,
        wheelbase: snapshot.geometry.wheelbase,
      },
    };
  }, [kartDocument, kartSnapshot]);
  const {
    ccdConfiguration: KART_CCD_CONFIGURATION,
    assemblyToPrincipalRotation: KART_ASSEMBLY_TO_PRINCIPAL_ROTATION,
    centerOfMass: KART_CENTER_OF_MASS_OFFSET,
    clearanceDatumHeight: KART_CLEARANCE_DATUM_HEIGHT,
    collisionRadius: KART_COLLISION_RADIUS,
    developmentValues: INITIAL_KART_DEVELOPMENT_VALUES,
    datumHeight: KART_DATUM_HEIGHT,
    geometryOffset: KART_GEOMETRY_OFFSET,
    inertiaTensor: KART_INERTIA_TENSOR,
    manualRightingGeometry: KART_MANUAL_RIGHTING_GEOMETRY,
    mass: KART_MASS,
    principalInertia: KART_PRINCIPAL_INERTIA,
    principalToAssemblyRotation: KART_PRINCIPAL_TO_ASSEMBLY_ROTATION,
    rootHeight: KART_ROOT_HEIGHT,
    snapshot: KART_SNAPSHOT,
    steeringGeometry: KART_STEERING_GEOMETRY,
  } = kartRuntime;
  const { START_POSITION, START_ROTATION } = useMemo(() => {
    const startTransform = getCourseStartTransform(COURSE_DOCUMENT);
    // A room's karts line up two by two behind the start.
    const start = ROOM
      ? roomGridStart(COURSE_DOCUMENT, ROOM.slot)
      : startTransform.position;
    return {
      START_POSITION: new pc.Vec3(start.x, start.y, start.z),
      START_ROTATION: new pc.Vec3(
        startTransform.rotation.x,
        startTransform.rotation.y,
        startTransform.rotation.z,
      ),
    };
  }, [COURSE_DOCUMENT, ROOM]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const finishMenuRef = useRef<HTMLDivElement | null>(null);
  const restartButtonRef = useRef<HTMLButtonElement | null>(null);
  const pauseMenuRef = useRef<HTMLDivElement | null>(null);
  const resumeButtonRef = useRef<HTMLButtonElement | null>(null);
  const sceneApiRef = useRef<SoloSceneControls | null>(null);
  const raceAudioRef = useRef<RaceAudio | null>(null);
  const raceAudioActiveRef = useRef(false);
  const statusMenuRef = useRef<HTMLDivElement | null>(null);
  const countdownHeldRef = useRef(covered);
  const startCountdownRef = useRef<(() => void) | null>(null);
  const onLoadedRef = useRef(onLoaded);
  // What `onLoaded` last said: nothing yet, ready, or failed.
  const loadedReportedRef = useRef<boolean | null>(null);
  const touchButtonElementsRef = useRef<
    Partial<Record<TouchButtonAction, HTMLButtonElement>>
  >({});
  const touchJoystickElementRef = useRef<HTMLDivElement | null>(null);
  const touchJoystickKnobRef = useRef<HTMLSpanElement | null>(null);
  const touchJoystickPointerRef = useRef<number | null>(null);
  const kartTapCandidateRef = useRef<KartTapCandidate | null>(null);
  const gameplayTelemetryStartedRef = useRef(false);
  // The current run's ticket request, if its result can count, and which run
  // it is, so a late standing never lands on a later run's result.
  const runTicketRef = useRef<Promise<RunTicketOutcome | null> | null>(null);
  const runNumberRef = useRef(0);
  const [runStanding, setRunStanding] = useState<RunStanding | null>(null);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const [gameplayTelemetry] = useState(
    () =>
      new GameplayRunTelemetry(
        recordTelemetry ? httpGameplayTelemetrySink : () => {},
      ),
  );
  const [driveCursorHidden, setDriveCursorHidden] = useState(false);
  const [gamePaused, setGamePaused] = useState(false);
  // Races mount only after a click, so this never renders on the server.
  const [soundOn, setSoundOn] = useState(readSoundOn);
  const [firstPersonOn, setFirstPersonOn] = useState(readFirstPersonView);
  const firstPersonOnRef = useRef(firstPersonOn);
  useEffect(() => {
    firstPersonOnRef.current = firstPersonOn;
  }, [firstPersonOn]);
  const soundOnRef = useRef(soundOn);
  const [kartDynamicsOpen, setKartDynamicsOpen] = useState(false);
  const [raceSpeed, setRaceSpeed] = useState(0);
  const [habitatReadout, setHabitatReadout] = useState<{
    altitude: number;
    gravity: number;
  } | null>(null);
  const raceSpeedUnit = useSyncExternalStore(
    subscribeToRaceSpeedUnit,
    getBrowserRaceSpeedUnit,
    getServerRaceSpeedUnit,
  );
  const raceSpeedUnitRef = useRef<RaceSpeedUnit>("km/h");
  const displayedRaceSpeedRef = useRef(0);
  // Session-only test overrides survive scene re-initialization; the derived
  // snapshot remains the exact baseline for every value not overridden.
  const kartDevelopmentOverridesRef = useRef<Partial<KartDevelopmentValues>>(
    {},
  );
  const [racePresentation, setRacePresentation] =
    useState<RacePresentationSnapshot>(createLoadingRacePresentationSnapshot);
  const [sceneStatus, setSceneStatus] = useState<
    "initializing" | "ready" | "context_lost" | "failed"
  >("initializing");
  const [sceneFailureCode, setSceneFailureCode] =
    useState<GameplayRunFailureCode | null>(null);
  const [frameBudgetReport, setFrameBudgetReport] =
    useState<FrameBudgetReport | null>(null);

  useControllerMenuNavigation({
    containerRef: pauseMenuRef,
    enabled: gamePaused && sceneStatus === "ready",
    onBack: resumeRace,
    onMenu: () => {
      playUiSound("back");
      resumeRace();
    },
  });
  useControllerMenuNavigation({
    containerRef: finishMenuRef,
    // A room shows its own results.
    enabled: racePresentation.state === "finished" && !ROOM,
    onBack: exitRace,
  });
  useControllerMenuNavigation({
    containerRef: statusMenuRef,
    enabled: sceneStatus !== "ready" && !covered,
    onBack: exitRace,
  });

  useEffect(() => {
    onLoadedRef.current = onLoaded;
  }, [onLoaded]);

  const onFrameBudgetReportRef = useRef(onFrameBudgetReport);
  useEffect(() => {
    onFrameBudgetReportRef.current = onFrameBudgetReport;
  }, [onFrameBudgetReport]);

  useEffect(() => {
    if (sceneStatus === "initializing") return;
    if (loadedReportedRef.current === null) {
      loadedReportedRef.current = sceneStatus === "ready";
      onLoadedRef.current?.(loadedReportedRef.current);
    } else if (loadedReportedRef.current && sceneStatus === "failed") {
      loadedReportedRef.current = false;
      onLoadedRef.current?.(false);
    }
  }, [sceneStatus]);

  useEffect(() => {
    countdownHeldRef.current = covered;
    // A room's countdown waits for the room's clock as well (below).
    if (!covered && !ROOM) startCountdownRef.current?.();
  }, [covered, ROOM]);

  // Sound runs only while the race is on screen and unpaused. The race audio
  // also follows page focus and visibility itself, finish screen included.
  useEffect(() => {
    raceAudioActiveRef.current =
      sceneStatus === "ready" && !gamePaused && !covered;
    soundOnRef.current = soundOn;
    raceAudioRef.current?.setSoundOn(soundOn);
    raceAudioRef.current?.setActive(raceAudioActiveRef.current);
    // A load that fails before its audio exists leaves the start click's
    // context running.
    if (sceneStatus === "failed") endRaceAudio();
  }, [covered, gamePaused, sceneStatus, soundOn]);

  useEffect(() => {
    if (!gameplayTelemetryStartedRef.current) {
      gameplayTelemetryStartedRef.current = true;
      gameplayTelemetry.start(raceIdentityRef.current, {
        ghost: initialGhost && ghostOnRef.current ? initialGhostKind : "none",
      });
      if (submitsRuns) {
        runTicketRef.current = requestRunTicket(raceIdentityRef.current);
      }
    }
  }, [gameplayTelemetry, initialGhost, initialGhostKind, submitsRuns]);

  useEffect(() => {
    raceSpeedUnitRef.current = raceSpeedUnit;
    displayedRaceSpeedRef.current = -1;
  }, [raceSpeedUnit]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.code !== "Escape" ||
        event.repeat ||
        sceneStatus !== "ready" ||
        !gamePaused
      ) {
        return;
      }

      event.preventDefault();
      unlockRaceAudio(soundOnRef.current);
      playUiSound("back");
      sceneApiRef.current?.setPaused(false);
      setGamePaused(false);
      setDriveCursorHidden(true);
      requestAnimationFrame(() => canvasRef.current?.focus());
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [gamePaused, sceneStatus]);

  useEffect(() => {
    if (gamePaused && sceneStatus === "ready") {
      requestAnimationFrame(() => resumeButtonRef.current?.focus());
    }
  }, [gamePaused, sceneStatus]);

  useEffect(() => {
    if (racePresentation.state !== "finished") {
      return;
    }

    requestAnimationFrame(() => restartButtonRef.current?.focus());
  }, [racePresentation.state]);

  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas) {
      return;
    }

    const activeCanvas = canvas;
    const mountedAt = performance.now();
    const sceneTestControl = getSceneInitializationTestControl();
    let cancelled = false;
    let activeRuntime: ReturnType<typeof createPlayCanvasRuntime> | null = null;
    let contextRestoreTimeoutId: number | null = null;

    const initializeScene = async () => {
      // The race waits for the scanned finishes so they never pop in.
      const drawsKit = COURSE_DOCUMENT.objects.some(isDrawnByCourseKit);
      const [, courseSurfaceImages, orchardImages, kitImages, modelMeshFailure] = await Promise.all([
        loadAmmoPhysics(),
        loadCourseSurfaceImages(),
        getCourseClearingLane(COURSE_DOCUMENT.enclosure) ? loadCourseOrchardImages() : null,
        drawsKit ? loadCourseKitImages() : null,
        needsCourseModelMeshes(COURSE_DOCUMENT)
          ? loadCourseModelMeshes().then(() => null, (error: unknown) => ({ error }))
          : null,
      ]);
      const loadedAt = performance.now();

      if (cancelled) {
        return;
      }

      const runtime = createPlayCanvasRuntime(activeCanvas);
      activeRuntime = runtime;
      runtime.initialize();

      // Thrown once the runtime stands: a failure before then is reported as
      // the physics engine's.
      if (modelMeshFailure) throw modelMeshFailure.error;

      if (sceneTestControl?.forcePostRuntimeFailure) {
        throw new Error("Forced post-runtime scene initialization failure");
      }

      const { app } = runtime;
      const rigidBodySystem = app.systems.rigidbody;

      if (!rigidBodySystem) {
        throw new Error("PlayCanvas rigid-body system is unavailable");
      }
      const activeRigidBodySystem = rigidBodySystem;
      let activeDevelopmentValues = applyKartDevelopmentOverrides(
        INITIAL_KART_DEVELOPMENT_VALUES,
        kartDevelopmentOverridesRef.current,
      );
      let activeDynamics = resolveKartDevelopmentValues(
        activeDevelopmentValues,
      );

      activeCanvas.focus();

      if (sceneTestControl?.forceRaceSessionFailure) {
        throw new Error("Forced race-session initialization failure");
      }

      const raceSession = new RaceSession(
        createRaceSessionConfig(COURSE_DOCUMENT),
      );
      let raceStartReported = false;
      const ghostRecorder = new GhostRecorder();
      const ghostAssemblyRotation = new pc.Quat();
      // A room hears that a reset teleported the kart.
      let roomResetPending = false;
      // The last finished race's recording.
      let finishedGhostTrace: GhostSample[] | null = null;
      let lastRaceProgressionResult: RaceProgressionResult = { kind: "none" };
      let lastRaceAnnouncementResult: RaceProgressionResult = { kind: "none" };
      let lastRacePresentation = createRacePresentationSnapshot(
        raceSession.snapshot,
        lastRaceAnnouncementResult,
      );

      function publishRacePresentation() {
        const nextPresentation = createRacePresentationSnapshot(
          raceSession.snapshot,
          lastRaceAnnouncementResult,
        );

        if (
          racePresentationSnapshotsEqual(lastRacePresentation, nextPresentation)
        ) {
          return;
        }

        const cue = getRaceCue(lastRacePresentation, nextPresentation);
        if (cue) raceAudioRef.current?.playCue(cue);
        // Render updates stop while paused and through the resume countdown,
        // so the motor and tires are closed here, by race state.
        raceAudioRef.current?.setContinuousVoices(
          nextPresentation.state !== "paused" &&
            nextPresentation.state !== "resuming",
        );
        lastRacePresentation = nextPresentation;
        setRacePresentation(nextPresentation);
      }

      const kartVisualMaterials = new Map<string, pc.StandardMaterial>();
      // One material per finish, so the kart batches into few draws.
      const getKartVisualMaterial = (finish: KartPartFinish) => {
        const existing = kartVisualMaterials.get(finish);
        if (existing) return existing;
        const material = createKartVisualMaterial(finish);
        kartVisualMaterials.set(finish, material);
        return material;
      };
      runtime.addCleanup(() =>
        kartVisualMaterials.forEach((material) => material.destroy()),
      );
      const habitatLight = getHabitatLight(
        COURSE_DOCUMENT.enclosure,
        courseLampLux(COURSE_DOCUMENT),
      );
      // Indoor objects are lit as a lit interior surrounds them, not by the
      // habitat; the kart follows them in under a roof.
      const enclosureDefinition = getApprovedEnclosure(
        COURSE_DOCUMENT.enclosure,
      );
      const interiorAtlas =
        enclosureDefinition &&
        COURSE_DOCUMENT.objects.some((object) => object.indoors)
          ? createCourseInteriorAtlas(
              app.graphicsDevice,
              COURSE_DOCUMENT,
              sceneLux(enclosureDefinition),
              habitatLight.adaptation,
            )
          : null;
      if (interiorAtlas) runtime.addCleanup(() => interiorAtlas.destroy());
      const courseSurfaces = createCourseSurfaceMaterials(
        app.graphicsDevice,
        interiorAtlas
          ? { adaptation: habitatLight.adaptation, atlas: interiorAtlas }
          : undefined,
      );
      runtime.addCleanup(() => courseSurfaces.destroy());
      courseSurfaces.wearBricks(getCourseBrickWear(COURSE_DOCUMENT));
      // A model standing indoors (a laid table's crockery, a kitchen chair)
      // draws in the kit's indoor finishes, in the room's light; only a
      // course with one makes them.
      const indoorKit = drawsCourseIndoorModels(COURSE_DOCUMENT)
        ? courseSurfaces.indoorKitMaterials()
        : null;
      if (courseSurfaceImages) courseSurfaces.useScans(courseSurfaceImages);
      if (kitImages) courseSurfaces.useKitScans(kitImages);
      const courseWater = getCourseWaterVolumes(COURSE_DOCUMENT);
      const obstacleBarrelMaterial = courseSurfaces.materials.obstacleBarrel;

      function createChildCollisionBox(
        parent: pc.Entity,
        name: string,
        position: pc.Vec3,
        halfExtents: pc.Vec3,
        rotation = new pc.Quat(),
      ) {
        const entity = new pc.Entity(name);

        entity.setLocalPosition(position);
        entity.setLocalRotation(rotation);
        entity.addComponent("collision", {
          halfExtents,
          type: "box",
        });
        parent.addChild(entity);

        return entity;
      }

      function createChildCollisionCylinder(
        parent: pc.Entity,
        name: string,
        position: pc.Vec3,
        rotation: pc.Quat,
        axis: number,
        height: number,
        radius: number,
      ) {
        const entity = new pc.Entity(name);

        entity.setLocalPosition(position);
        entity.setLocalRotation(rotation);
        entity.addComponent("collision", {
          axis,
          height,
          radius,
          type: "cylinder",
        });
        parent.addChild(entity);

        return entity;
      }

      const {
        cameraFixtureEntities,
        collisionFixtureEntities,
        collisionObstacles,
        courseEntities,
        obstacleEntities,
        rampEntities,
        surfaceResolver,
      } = buildRoughCourse(app, {
        indoorMaterials: courseSurfaces.indoorMaterials,
        materials: courseSurfaces.materials,
        movingCoat: (indoors) =>
          (indoors ? indoorKit?.coat : undefined) ?? courseSurfaces.kitMaterials().coat,
        posters: courseSurfaces.posters,
        signs: courseSurfaces.signs,
        topFaces: courseSurfaces.topFaces,
        document: COURSE_DOCUMENT,
        includeCollisionFixtures:
          includeCollisionFixtures ||
          (ENABLE_SCENE_TEST_HOOKS &&
            new URLSearchParams(window.location.search).has(
              "collision-fixtures",
            )),
      });

      runtime.addCleanup(
        addCourseLamps(courseEntities, COURSE_DOCUMENT, {
          lampsOn: habitatLight.lampsOn,
          steel: courseSurfaces.materials.steel,
          tunnelLampsOn: true,
        }),
      );
      // Doors swing on their hinges, so they and the parts and lamps they
      // carry stay out of the static batch.
      // A weighted door (a field gate hung to fall open) takes the
      // habitat's gravity where it hangs.
      const courseDoors = addCourseDoors(app, COURSE_DOCUMENT, courseEntities, () => kartController.habitat);
      if (courseDoors) runtime.addCleanup(() => courseDoors.destroy());
      // In a room, the doors open on this page, by its own kart or as the
      // room's records say another's did.
      const roomDoorsOpen = new Set<string>();
      // Loose things move, so they and their parts stay out of the static
      // batch. They take the course's gravity where they are. In a room
      // they are shared through the room (page-things.ts, below).
      const courseLoose = addCourseLooseObjects(
        app,
        COURSE_DOCUMENT,
        courseEntities,
        () => kartController.habitat,
      );
      if (courseLoose) runtime.addCleanup(() => courseLoose.destroy());
      const treeMaterials = createCourseTreeMaterials(
        app.graphicsDevice,
        courseSurfaceImages?.leaves ?? null,
      );
      runtime.addCleanup(() => treeMaterials.destroy());
      // Low hedges' cores are drawn in their boughs' leaves.
      if (treeMaterials.boughs) {
        courseSurfaces.useHedgeLeaves(treeMaterials.boughs.diffuseMap!, treeMaterials.boughs.opacityMap!);
      }
      // Behind a loading screen the park grows after the first frame
      // (below). With none, it would be seen arriving, so it is built now.
      const parkLater = countdownHeldRef.current;
      const trees = addCourseTrees(app, COURSE_DOCUMENT, {
        colliders: true,
        indoorKit,
        kit: drawsKit ? courseSurfaces.kitMaterials() : undefined,
        materials: treeMaterials,
        parkLater,
        surfaces: courseSurfaces.materials,
      });
      runtime.addCleanup(() => trees.destroy());

      // Static course visuals batch by finish. Authored entities and colliders
      // remain intact; the test-adapter barrels stay movable, and the editor
      // keeps separate meshes for live editing.
      const courseBatch = app.batcher.addGroup(
        "course-static",
        false,
        Number.POSITIVE_INFINITY,
      );
      courseEntities.forEach((entity, id) => {
        if (obstacleEntities.has(id as CourseTestObstacleId)) return;
        if (courseDoors?.movingIds.has(id)) return;
        if (courseLoose?.movingIds.has(id)) return;
        // A kit building's box keeps only its collision.
        joinCourseBatchGroup(entity, courseBatch.id);
      });
      // Loose things draw in one moving batch per finish, as the kart does,
      // rather than one draw each. A gate drawn as its model wears the same
      // coat, so its leaf draws with them. Which leaves are drawn as models
      // is decided as buildRoughCourse decides it, attached parts and all.
      const { placements: movingPlacements } = getCourseMovingModels(COURSE_DOCUMENT.objects);
      const modelledLeaves = COURSE_DOCUMENT.objects.flatMap((object) => {
        const leaf =
          object.door && courseDoors?.movingIds.has(object.id) && movingPlacements.has(object.id)
            ? courseEntities.get(object.id)
            : undefined;
        return leaf ? [leaf] : [];
      });
      const looseBatch =
        courseLoose || modelledLeaves.length > 0
          ? app.batcher.addGroup("course-loose", true, Number.POSITIVE_INFINITY)
          : null;
      // A chair drawn as its model leaves its back's and legs' boxes out:
      // the batcher would draw them, hidden or not.
      [...(courseLoose?.roots ?? []), ...modelledLeaves].forEach((root) => joinCourseBatchGroup(root, looseBatch!.id));
      // The habitat floor around the course, in its clearing, and its
      // fence; the ground and posts batch with the course's finishes.
      // A village's clearing is an orchard: its grass, lane, and gate are
      // laid with the clearing; its trees and their shade grow later.
      const orchard = addCourseOrchard(app, COURSE_DOCUMENT, {
        grass: courseSurfaces.materials.orchardGrass,
        images: orchardImages,
      });
      if (orchard) {
        runtime.addCleanup(() => orchard.destroy());
        // With no loading screen, it stands from the start, as the park does.
        if (!parkLater) orchard.grow();
      }
      const clearing = addCourseClearing(app, COURSE_DOCUMENT, {
        asphalt: courseSurfaces.materials.asphalt,
        lawn: orchard ? courseSurfaces.materials.orchardGrass : courseSurfaces.materials.baseLawn,
        leafCoat: hasCourseClearingGateDoor(COURSE_DOCUMENT.objects) && drawsKit ? courseSurfaces.kitMaterials().coat : undefined,
        steel: courseSurfaces.materials.steel,
        surfaceResolver,
        timber: courseSurfaces.materials.timber,
      });
      if (clearing) {
        runtime.addCleanup(() => clearing.destroy());
        // A gate hung as doors swings its two five-bar leaves.
        clearing.gateLeaves.forEach(({ entity, id }) => courseDoors?.dress(id, entity));
        clearing.batched.forEach((entity) => {
          if (entity.render) entity.render.batchGroupId = courseBatch.id;
        });
        // A village's floor slabs grow with the park; with no loading
        // screen, they stand from the start, as the park does.
        if (!parkLater) clearing.grow();
      }
      // A village's back road, beyond its field gate: nothing of it until
      // a kart nears the gate (or the gate gives), then a few slices a
      // frame, nearest first, so nothing is left to do at the hit. Falls
      // View Park's half, the river road, once it is open: nothing until a
      // kart is out past the park's walls.
      // The pipe between the two roads, open only for QA in a solo race.
      const pipeSwitch = ROOM ? { open: false, start: false } : readPipeSwitch();
      let pipeInside: PipeInside | null = null;
      const backRoad =
        clearing && (hasCourseClearingGateDoor(COURSE_DOCUMENT.objects) || hasRiverRoad(COURSE_DOCUMENT.enclosure))
          ? addCourseBackRoad(app, COURSE_DOCUMENT, {
              asphalt: courseSurfaces.materials.asphalt,
              fence: clearing.fence,
              kit: () => courseSurfaces.kitMaterials(),
              orchardGrass: courseSurfaces.materials.orchardGrass,
              pipe: () => pipeInside,
              riverWater: () => courseSurfaces.riverWater(),
              lamps: enclosureDefinition
                ? { exposure: EXPOSURE * habitatLight.adaptation, lux: sceneLux(enclosureDefinition), on: habitatLight.lampsOn }
                : undefined,
              surfaceResolver,
              trees: treeMaterials,
            })
          : null;
      if (backRoad) runtime.addCleanup(() => backRoad.destroy());
      // The course's own water, and the river beside the river road once it stands.
      const river = () => (backRoad?.road?.kind === "river" ? backRoad.road : null);
      const isUnderWater = (point: { x: number; y: number; z: number }) =>
        isUnderCourseWater(courseWater, point) || (river()?.isUnderWater(point) ?? false);
      const getWaterDistance = (point: { x: number; y: number; z: number }) =>
        Math.min(getCourseWaterDistance(courseWater, point), river()?.waterDistance(point) ?? Infinity);
      // Behind the loading screen, from the second frame on, one batch a
      // frame is drawn (and cast) wherever it stands, so its shaders compile
      // then, a frame's worth at a time, and not all at once on the first
      // frame or when the kart first sees it: the course's indoor batches,
      // lit only by its own lamps and atlas (their lamps' lenses among
      // them); the house's own finishes in daylight, its glass among them,
      // and its back yards' fences, flagstones, and clay pavers; the low
      // hedges' leafy cores;
      // and the loose things, a batch a finish (those indoors in the kit's
      // indoor coat). The kit's own draws, its indoor ones too, are left to
      // the kit's first frame, which draws them all (course-trees.ts), so
      // each has one owner; so are the hedges' leaves and cut stems and the
      // park's finishes, to theirs. PlayCanvas 2.20 builds
      // each frame's batches in `render` after `prerender` and before
      // culling, which the scene's `precull` begins, so they are taken as
      // built; an unculled caster casts too.
      if (COURSE_DOCUMENT.objects.some((object) => object.indoors)) {
        const { brick, clayTile, fence, flagstone, glass, hedgeLeafy, paint, plaster } = courseSurfaces.materials;
        const houseFinishes = new Set<pc.Material>([brick, clayTile, fence, flagstone, glass, hedgeLeafy, paint, plaster]);
        const candidates = () => [
          ...getBatchMeshInstances(app, courseBatch.id).filter(
            (meshInstance) =>
              meshInstance.mask === pc.MASK_AFFECT_LIGHTMAPPED ||
              houseFinishes.has(meshInstance.material),
          ),
          ...(looseBatch ? getBatchMeshInstances(app, looseBatch.id) : []),
        ];
        const warmed = new Set<string>();
        const key = (meshInstance: pc.MeshInstance) => `${meshInstance.material.id}:${meshInstance.mask}`;
        let warmThisFrame = false;
        const nextFrame = () => (warmThisFrame = true);
        const warmNext = () => {
          if (!warmThisFrame) return;
          warmThisFrame = false;
          const next = candidates().find(
            (meshInstance) => meshInstance.cull && !warmed.has(key(meshInstance)),
          );
          if (!next) {
            stopWarming();
            return;
          }
          warmed.add(key(next));
          next.cull = false;
          app.once("postrender", () => (next.cull = true));
        };
        const stopWarming = () => {
          app.off("prerender", nextFrame);
          app.scene.off("precull", warmNext);
        };
        app.once("postrender", () => {
          app.on("prerender", nextFrame);
          app.scene.on("precull", warmNext);
        });
        runtime.addCleanup(stopWarming);
      }
      // Under a sun that casts shadows, the still course casts as one mesh
      // (course-static-shadow.ts), not once per finish in each cascade.
      if (projectCourseLighting(COURSE_DOCUMENT).directionalLights.some((light) => light.shadows)) {
        const stillVisuals: (pc.RenderComponent | pc.ModelComponent)[] = [];
        const collect = (node: pc.GraphNode) => {
          const visual = (node as pc.Entity).render ?? (node as pc.Entity).model;
          if (visual?.batchGroupId === courseBatch.id) stillVisuals.push(visual);
        };
        courseEntities.forEach((entity) => entity.forEach(collect));
        clearing?.batched.forEach(collect);
        const staticShadow = addCourseStaticShadow(app, stillVisuals);
        if (staticShadow) runtime.addCleanup(() => staticShadow.destroy());
      }

      function syncObstacleCollision(
        id: CourseTestObstacleId,
        position: pc.Vec3,
      ) {
        const collisionObstacle = collisionObstacles.find(
          (obstacle) => obstacle.id === id,
        );

        if (!collisionObstacle) {
          return;
        }

        collisionObstacle.x = position.x;
        collisionObstacle.z = position.z;
      }

      const kart = new pc.Entity("box-kart");
      const initialAssemblyRotation = new pc.Quat().setFromEulerAngles(
        START_ROTATION.x,
        START_ROTATION.y,
        START_ROTATION.z,
      );
      const initialKartRotation = getKartPhysicsRotation(
        initialAssemblyRotation,
        KART_PRINCIPAL_TO_ASSEMBLY_ROTATION,
      );
      kart.setPosition(
        getKartRootPosition(
          new pc.Vec3(
            START_POSITION.x,
            START_POSITION.y + KART_DATUM_HEIGHT,
            START_POSITION.z,
          ),
          initialAssemblyRotation,
          KART_CENTER_OF_MASS_OFFSET,
        ),
      );
      kart.setRotation(initialKartRotation);
      kart.addComponent("collision", { type: "compound" });
      app.root.addChild(kart);
      const kartAssemblyFrame = new pc.Entity("kart-assembly-frame");
      kartAssemblyFrame.setLocalRotation(
        KART_ASSEMBLY_TO_PRINCIPAL_ROTATION,
      );
      kart.addChild(kartAssemblyFrame);
      const {
        instanceRoots: kartInstanceRoots,
        root: kartVisual,
        wheels: kartWheelVisuals,
      } = createKartAssemblyVisual(
        kartRuntime.document,
        getKartVisualMaterial,
        app.graphicsDevice,
      );
      // One dynamic batch per shared material: parts keep their own moving
      // entities, but the kart draws once per material in each pass.
      const kartBatchGroup = app.batcher.addGroup(
        "kart",
        true,
        Number.POSITIVE_INFINITY,
      );
      kartVisual.forEach((node) => {
        if (node instanceof pc.Entity && node.render) {
          node.render.batchGroupId = kartBatchGroup.id;
        }
      });

      kartAssemblyFrame.addChild(kartVisual);

      // The ghost being raced, and a new best waiting for the next race.
      // Made on first use, once the scene look has set the exposure.
      let ghostMaterial: pc.StandardMaterial | null = null;
      // In a room, a kart out of touch is drawn in it too: see-through, and
      // never confused with a ghost, which rooms don't show.
      const getSeeThroughMaterial = () =>
        (ghostMaterial ??= createGhostMaterial(app.scene.exposure));
      let activeGhost: DeviceGhost | null = null;
      let ghostPlayback: GhostPlayback | null = null;
      let ghostVisual: GhostKartVisual | null = null;
      // The kart `ghostVisual` was built for, so a later best of the same
      // kart only swaps the path.
      let ghostVisualKart: GhostKart | null = null;
      let pendingGhost: DeviceGhost | null = null;
      // Racing a faster run of your own makes the ghost your best.
      let activeGhostKind = initialGhostKind;
      let lastGhostTimeMicroseconds = 0;
      const ghostPose = createGhostPose();
      const installGhost = (ghost: DeviceGhost): boolean => {
        if (ghostVisual && ghostVisualKart === ghost.kart) {
          activeGhost = ghost;
          ghostPlayback = new GhostPlayback(ghost.samples);
          lastGhostTimeMicroseconds = 0;
          return true;
        }
        ghostVisual?.destroy();
        ghostVisual = null;
        ghostVisualKart = null;
        ghostPlayback = null;
        activeGhost = null;
        try {
          ghostMaterial ??= createGhostMaterial(app.scene.exposure);
          ghostVisual = createGhostKartVisual(app, ghost.kart, ghostMaterial);
          ghostVisualKart = ghost.kart;
          ghostPlayback = new GhostPlayback(ghost.samples);
          activeGhost = ghost;
        } catch {
          // A stored kart this build cannot draw: race without a ghost.
          ghostVisual?.destroy();
          ghostVisual = null;
        }
        lastGhostTimeMicroseconds = 0;
        return activeGhost !== null;
      };
      // A race's ghost, falling back as a race start does: a device best
      // this build cannot draw is forgotten, and a board ghost it cannot
      // draw makes way for the device's.
      const installRaceGhost = ({ fromDevice, ghost, kind }: RaceGhost) => {
        activeGhostKind = kind;
        if (!ghost) {
          ghostVisual?.destroy();
          ghostVisual = null;
          ghostVisualKart = null;
          ghostPlayback = null;
          activeGhost = null;
          lastGhostTimeMicroseconds = 0;
          return;
        }
        if (installGhost(ghost)) return;
        if (fromDevice) {
          forgetDeviceGhost(ghost.courseId, ghost.courseRevision);
          return;
        }
        const deviceGhost = readDeviceGhost(ghost.courseId, ghost.courseRevision);
        if (deviceGhost && installGhost(deviceGhost)) {
          activeGhostKind = "own_best";
        }
      };
      // Nearly on top of the kart (as on the grid), the ghost would fight
      // it for the same pixels and shimmer; touching or overlapping karts
      // cross instead, which reads fine. It fades out there and back in a
      // little further away, so a close race does not make it blink.
      const ghostFadeDistance = 0.25 * kartRuntime.dimensions.z;
      const ghostShowDistance = 0.35 * kartRuntime.dimensions.z;
      // On board, a kart passing through this one would fill the lens: it
      // fades within 0.6 kart lengths of the lens.
      const lensFadeDistance = 0.6 * kartRuntime.dimensions.z;
      const lensShowDistance = 0.75 * kartRuntime.dimensions.z;
      // Opponents faded at the lens, see-through ones only.
      const lensFadedOpponents = new Set<string>();
      let ghostFaded = false;
      runtime.addCleanup(() => {
        ghostVisual?.destroy();
        ghostMaterial?.destroy();
      });
      // A room's opponents, in their own karts and without physics: they
      // pass through each other, and this kart answers its own contacts
      // with them (page-contacts.ts). Out of touch, each is see-through.
      const opponentVisuals = (ROOM?.opponents ?? []).flatMap(
        ({ id, kart: opponentKart, footprint, noLoadSpeed, contact }) => {
          try {
            return [
              {
                id,
                footprint,
                noLoadSpeed,
                contact,
                heard: new HeardMotion(),
                // Where its contact box was drawn last frame, for its
                // solid box among this page's loose things; `fresh` until
                // the next step places the box there.
                drawn: {
                  shown: false,
                  fresh: false,
                  position: { x: 0, y: 0, z: 0 },
                  rotation: { w: 1, x: 0, y: 0, z: 0 },
                },
                visual: createGhostKartVisual(
                  app,
                  opponentKart,
                  getKartVisualMaterial,
                  getSeeThroughMaterial,
                ),
              },
            ];
          } catch {
            // A kart this build cannot draw races unseen.
            return [];
          }
        },
      );
      const opponentPose = createGhostPose();
      const drawnTurn = new pc.Quat();
      const drawnCenter = new pc.Vec3();
      let lastOpponentFrameAt: number | null = null;
      const opponentAudio = new Map<string, RemoteMotorState>();
      const heardCamera = new HeardMotion();
      const listener = {
        position: heardCamera.position,
        right: new pc.Vec3(),
        velocity: heardCamera.velocity,
      };
      runtime.addCleanup(() => {
        for (const { visual } of opponentVisuals) visual.destroy();
      });
      // This kart's contacts with opponents it can draw; out of touch, it's
      // drawn as they are.
      const pageContacts = ROOM
        ? new PageContacts(kartContactShape(KART_SNAPSHOT))
        : null;
      const setKartSeeThrough = ROOM
        ? createSeeThroughSwitch(
            app,
            kartVisual,
            kartBatchGroup.id,
            getSeeThroughMaterial,
          )
        : () => undefined;
      // Its shader is built under the loading screen, on a frame with this
      // kart see-through; opponents draw in the same.
      let seeThroughWarmFrames = ROOM ? 2 : 0;
      // This kart was teleported, or its states went silent too long, since
      // the last contact step: it passes through until clear.
      let kartGhostPending = false;
      // This step's touches, for the impact sound after it.
      const kartTouches: Array<{ id: string; closingSpeed: number }> = [];
      const currentGhostKart: GhostKart = {
        centerOfMass: { ...KART_CENTER_OF_MASS_OFFSET },
        document: kartRuntime.document,
        wheels: (
          KART_SNAPSHOT.geometry
            .wheelStations as readonly ResolvedKartWheelStation[]
        ).map(({ id, radius, steered }) => ({ id, radius, steered })),
      };
      const currentStartPosition = START_POSITION.clone();
      const currentStartRotation = START_ROTATION.clone();

      KART_SNAPSHOT.geometry.collisionCompound.forEach((primitive) => {
        const position = getKartPhysicsLocalPosition(
          toPcVector(primitive.transform.position),
          KART_CENTER_OF_MASS_OFFSET,
          KART_ASSEMBLY_TO_PRINCIPAL_ROTATION,
        );
        const rotation = getKartPhysicsLocalRotation(
          toPcVector(primitive.transform.rotationDegrees),
          KART_ASSEMBLY_TO_PRINCIPAL_ROTATION,
        );
        if (primitive.shape === "box") {
          createChildCollisionBox(
            kart,
            `${primitive.id}-collision`,
            position,
            toPcVector(primitive.size).mulScalar(0.5),
            rotation,
          );
        } else {
          createChildCollisionCylinder(
            kart,
            `${primitive.id}-collision`,
            position,
            rotation,
            { x: 0, y: 1, z: 2 }[primitive.axis],
            primitive.height,
            primitive.radius,
          );
        }
      });
      if ("wheelGuard" in KART_SNAPSHOT.geometry) {
        const { wheelGuard } = KART_SNAPSHOT.geometry;
        createChildCollisionBox(
          kart,
          "wheel-guard-collision",
          getKartPhysicsLocalPosition(
            toPcVector(wheelGuard.transform.position),
            KART_CENTER_OF_MASS_OFFSET,
            KART_ASSEMBLY_TO_PRINCIPAL_ROTATION,
          ),
          toPcVector(wheelGuard.size).mulScalar(0.5),
          getKartPhysicsLocalRotation(
            toPcVector(wheelGuard.transform.rotationDegrees),
            KART_ASSEMBLY_TO_PRINCIPAL_ROTATION,
          ),
        );
      }

      const dynamicWheels: DynamicWheel[] = [];
      const wheelPresentations: Array<{
        currentHubY: number;
        previousHubY: number;
        /** Rolling angle (rad) and rate (rad/s), positive rolling forward. */
        currentSpinAngle: number;
        previousSpinAngle: number;
        currentSpinRate: number;
        previousSpinRate: number;
        radius: number;
        visual: KartWheelVisual;
        wheelName: string;
      }> = [];
      const initialHubY =
        (
          KART_SNAPSHOT.geometry
            .wheelStations as readonly ResolvedKartWheelStation[]
        ).reduce((sum, station) => sum + station.position.y, 0) /
        KART_SNAPSHOT.geometry.wheelStations.length;

      const kartWheelVisualById = new Map(
        kartWheelVisuals.map((wheel) => [wheel.instanceId, wheel]),
      );
      KART_SNAPSHOT.geometry.wheelStations.forEach((station) => {
        const { driven, steered } = station;
        const name = station.id.replace(/^wheel-/, "");
        const wheelVisual = kartWheelVisualById.get(station.id);
        if (!wheelVisual) {
          throw new Error(`Kart wheel ${station.id} has no visual.`);
        }
        const visualLocalPosition = toPcVector(station.position);
        const localPosition = getKartPhysicsLocalPosition(
          visualLocalPosition.clone(),
          KART_CENTER_OF_MASS_OFFSET,
          KART_ASSEMBLY_TO_PRINCIPAL_ROTATION,
        );

        dynamicWheels.push({
          assemblyPosition: visualLocalPosition.clone(),
          driven,
          localPosition,
          localSuspensionDirection:
            KART_ASSEMBLY_TO_PRINCIPAL_ROTATION.transformVector(
              new pc.Vec3(0, -1, 0),
            ),
          maximumSuspensionTravel: station.suspension.maximumWheelTravel,
          name,
          pivot: wheelVisual.pivot,
          radius: station.radius,
          restSuspensionCompression: station.suspension.restWheelCompression,
          steered,
          width: station.width,
        });
        wheelPresentations.push({
          currentHubY: initialHubY,
          previousHubY: initialHubY,
          currentSpinAngle: 0,
          previousSpinAngle: 0,
          currentSpinRate: 0,
          previousSpinRate: 0,
          radius: station.radius,
          visual: wheelVisual,
          wheelName: name,
        });
      });

      kart.addComponent("rigidbody", {
        angularDamping: KART_COLLISION_SOLVER_POLICY.angularDamping,
        friction:
          DEFAULT_KART_COLLISION_CONSTRUCTION.bodyContactMaterial.friction,
        group: PHYSICS_GROUP.kart,
        linearDamping: 0,
        mask: PHYSICS_MASK.kart,
        mass: KART_MASS,
        restitution:
          DEFAULT_KART_COLLISION_CONSTRUCTION.bodyContactMaterial.restitution,
        type: pc.BODYTYPE_DYNAMIC,
      });
      setExplicitRigidBodyInertia(kart, KART_MASS, KART_PRINCIPAL_INERTIA);
      configureRigidBodyCcd(kart, KART_CCD_CONFIGURATION);

      const kartPresentation = {
        currentPosition: kart.getPosition().clone(),
        currentRotation: kart.getRotation().clone(),
        previousPosition: kart.getPosition().clone(),
        previousRotation: kart.getRotation().clone(),
      };
      const previousRacePosition = kart.getPosition().clone();
      const interpolatedKartPosition = new pc.Vec3();
      const interpolatedKartVisualPosition = new pc.Vec3();
      const interpolatedKartRotation = new pc.Quat();
      const interpolatedKartAssemblyRotation = new pc.Quat();
      const kartGeometryOffset = new pc.Vec3(
        KART_GEOMETRY_OFFSET.x,
        KART_GEOMETRY_OFFSET.y,
        KART_GEOMETRY_OFFSET.z,
      );

      function captureKartPresentationState() {
        kartPresentation.previousPosition.copy(
          kartPresentation.currentPosition,
        );
        kartPresentation.previousRotation.copy(
          kartPresentation.currentRotation,
        );
        kartPresentation.currentPosition.copy(kart.getPosition());
        kartPresentation.currentRotation.copy(kart.getRotation());
      }

      function snapKartPresentationState() {
        kartPresentation.currentPosition.copy(kart.getPosition());
        kartPresentation.currentRotation.copy(kart.getRotation());
        kartPresentation.previousPosition.copy(
          kartPresentation.currentPosition,
        );
        kartPresentation.previousRotation.copy(
          kartPresentation.currentRotation,
        );
        kartVisual.setLocalPosition(kartGeometryOffset);
        kartVisual.setLocalRotation(pc.Quat.IDENTITY);
        wheelPresentations.forEach((wheel) => {
          wheel.currentHubY = initialHubY;
          wheel.previousHubY = initialHubY;
          wheel.previousSpinAngle = wheel.currentSpinAngle;
          wheel.currentSpinRate = 0;
          wheel.previousSpinRate = 0;
        });
      }

      const camera = new pc.Entity();
      camera.addComponent("camera", {
        clearColor: new pc.Color(0.52, 0.7, 0.86),
        // The other course stands 1.7 km off along the back road, and the
        // road reaches farther: past PlayCanvas's default 1,000 m. Depth
        // precision near the kart is the near clip's, which this keeps.
        farClip: RACE_CAMERA_FAR_CLIP,
      });
      app.root.addChild(camera);
      // Course walls and ground between a point on the kart and a camera.
      const queryCameraObstruction: ObstructionQuery = (
        pivot,
        desiredPosition,
      ) => {
        const hit = rigidBodySystem.raycastFirst(pivot, desiredPosition, {
          filterCollisionGroup: PHYSICS_GROUP.kart,
          filterCollisionMask: PHYSICS_MASK.kart,
          filterCallback: (entity: pc.Entity) =>
            entity !== kart &&
            (entity.tags.has("obstacle") ||
              entity.tags.has("drivable-surface")),
        });

        return hit
          ? {
              normal: hit.normal.clone(),
              point: hit.point.clone(),
            }
          : null;
      };
      const chaseCamera = new ChaseCamera(
        camera,
        activeCanvas,
        queryCameraObstruction,
        activeDynamics.kart.drivetrain.noLoadSpeed,
      );
      const firstPersonCamera = new FirstPersonCamera(
        camera,
        activeCanvas,
        chaseCamera,
        findFirstPersonMounts(collectKartBoxes(kartVisual)),
        queryCameraObstruction,
      );
      const chaseNearClip = camera.camera!.nearClip;
      // The onboard view showed at the last camera update. A switch made
      // in the pause menu takes effect when updates resume.
      let onboardShown = false;
      steadyShadowFit(camera.camera!, () =>
        onboardShown ? firstPersonCamera.maximumFov : chaseCamera.maximumFov,
      );
      // After the chase has placed itself, the onboard view takes over when
      // it's on and the kart isn't tumbling.
      function showCamera(frameSeconds: number, snapshot: ChaseCameraSnapshot) {
        if (firstPersonOnRef.current) {
          firstPersonCamera.update(frameSeconds, snapshot);
        } else {
          firstPersonCamera.reset();
        }
        onboardShown = firstPersonOnRef.current && firstPersonCamera.onboard;
        camera.camera!.nearClip = onboardShown
          ? FIRST_PERSON_NEAR_CLIP
          : chaseNearClip;
      }
      // Resets, recovery, and teleports, paused or not.
      function snapCameras(snapshot: ChaseCameraSnapshot) {
        chaseCamera.snap(snapshot);
        showCamera(0, snapshot);
      }
      let kartTapRightingRequested = false;
      let manualRightingCapturePending = false;
      let manualRightingCooldownSeconds = 0;
      let manualRightingCount = 0;
      let manualRightingSettling = false;
      let manualRightingSettlingRemainingSeconds = 0;

      const lightingEntities = buildCourseLighting(app, {
        document: COURSE_DOCUMENT,
      });
      lightingEntities.forEach((entity) => {
        if (entity.light?.castShadows) applyShadowPolicy(entity.light);
      });
      // The kart's own shadow falls beside it, a few meters from the camera,
      // where only the sun's near cascade is read; so it is drawn into that
      // one, not every one. A view from far off returns it to them all.
      // Batches copy no cascade mask when built, so theirs is set each frame.
      const sunLight = lightingEntities.get(ENCLOSURE_SUN_ID)?.light;
      const castKartShadow = () => {
        if (!sunLight?.castShadows) return;
        const reach =
          getNearShadowCascadeReach(sunLight, camera.camera!) -
          KART_SHADOW_REACH_METRES;
        const cascades =
          camera.getPosition().distance(kartAssemblyFrame.getPosition()) < reach
            ? pc.SHADOW_CASCADE_0
            : pc.SHADOW_CASCADE_ALL;
        for (const meshInstance of getBatchMeshInstances(app, kartBatchGroup.id)) {
          meshInstance.shadowCascadeMask = cascades;
        }
      };
      runtime.onRender(castKartShadow);
      runtime.addCleanup(applySceneLook(app, camera.camera!, habitatLight));
      // The exposure the look sets, which the river road's eyes ease up from.
      const lookExposure = app.scene.exposure;
      // How many times brighter than that the river road's eyes have it now.
      let eyeGain = 1;
      if (backRoad && pipeSwitch.open) {
        const inside = createPipeInside(app, camera, {
          daylight: () => EXPOSURE / (lookExposure * eyeGain),
          dusk: habitatLight.lampsOn,
          kartFinishes: kartVisualMaterials.values(),
        });
        runtime.addCleanup(() => inside.destroy());
        pipeInside = inside;
      }
      if (initialGhost) {
        installRaceGhost({
          fromDevice: initialGhostFromDevice,
          ghost: initialGhost,
          kind: initialGhostKind,
        });
        if (activeGhostKind !== initialGhostKind) {
          setRunningGhostKind(activeGhostKind);
          // A racer's ghost this build cannot draw left your best instead.
          setRacerChosen(false);
        }
      }
      const isUnderRoof = createCourseInteriorTest(COURSE_DOCUMENT);
      // Its indoors is a tunnel's or a house's rooms: lit and heard as one.
      const courseInteriorKind = getCourseInteriorKind(COURSE_DOCUMENT);
      const habitatAtlas = app.scene.envAtlas;
      if (interiorAtlas && isUnderRoof && habitatAtlas) {
        const setKartIndoors = createKartInteriorLighting(app, {
          adaptation: habitatLight.adaptation,
          batchGroupId: kartBatchGroup.id,
          habitatAtlas,
          interiorAtlas,
          materials: [...kartVisualMaterials.values()],
          root: kartVisual,
        });
        // While the loading screen still covers it, its first frames light
        // it both ways once, so crossing a portal compiles nothing mid-race.
        let warmFrames = 2;
        runtime.onRender(() => {
          let indoors = isUnderRoof(kart.getPosition());
          if (warmFrames > 0) {
            if (warmFrames === 1 && countdownHeldRef.current) {
              indoors = !indoors;
            }
            warmFrames -= 1;
          }
          setKartIndoors(indoors);
        });
      }
      if (drawsEnclosure()) {
        runtime.addCleanup(
          createEnclosureView(
            app,
            camera,
            COURSE_DOCUMENT,
            habitatLight,
            // Trees on the back road's ground stand on it once it has started;
            // once its ground stands, the hills give way to it, its trees
            // join the rest, and no shade is painted where it left no tree.
            {
              backRoad: () => {
                const trees = backRoad?.trees;
                const road = backRoad?.road;
                // The river road's ground lies on the land, which gives way to it nowhere.
                return trees && road ? { ...trees, band: road.kind === "lane" ? road.band : null } : null;
              },
              treeFeet: () => backRoad?.road?.trees ?? null,
              // Its beeches take their trees' places.
              beeches: () => backRoad?.beeches ?? [],
            },
          ),
        );
      }

      let driftSmoke: KartDriftSmoke | null = null;
      let surfaceEffects: KartSurfaceEffects | null = null;
      // Simulated time not yet shown by the surface effects; it stops while
      // the race is paused.
      let pendingSurfaceEffectSeconds = 0;
      let inputManager: PlayerInputManager | null = null;

      function editStaticRigidBody(
        entity: pc.Entity,
        editTransform: () => void,
      ) {
        if (entity.rigidbody) {
          entity.rigidbody.enabled = false;
        }

        editTransform();

        if (entity.rigidbody) {
          entity.rigidbody.enabled = true;
        }
      }

      function setCourseObjectDebugTransform(
        objectId: CourseTestObstacleId,
        transform: { position?: Position3; rotation?: Position3 },
      ) {
        const entity = obstacleEntities.get(objectId);
        if (!entity) {
          return;
        }

        editStaticRigidBody(entity, () => {
          if (transform.position) {
            entity.setPosition(
              transform.position.x,
              transform.position.y,
              transform.position.z,
            );
          }
          if (transform.rotation) {
            entity.setEulerAngles(
              transform.rotation.x,
              transform.rotation.y,
              transform.rotation.z,
            );
          }
        });

        if (transform.position) {
          syncObstacleCollision(
            objectId,
            new pc.Vec3(
              transform.position.x,
              transform.position.y,
              transform.position.z,
            ),
          );
        }
      }

      function resetKart() {
        const resetAssemblyRotation = new pc.Quat().setFromEulerAngles(
          currentStartRotation.x,
          currentStartRotation.y,
          currentStartRotation.z,
        );
        const resetPosition = getKartRootPosition(
          new pc.Vec3(
            currentStartPosition.x,
            currentStartPosition.y + KART_DATUM_HEIGHT,
            currentStartPosition.z,
          ),
          resetAssemblyRotation,
          KART_CENTER_OF_MASS_OFFSET,
        );

        kart.rigidbody?.teleport(
          resetPosition,
          getKartPhysicsRotation(
            resetAssemblyRotation,
            KART_PRINCIPAL_TO_ASSEMBLY_ROTATION,
          ),
        );
        if (kart.rigidbody) {
          kart.rigidbody.linearVelocity = new pc.Vec3();
          kart.rigidbody.angularVelocity = new pc.Vec3();
          kart.rigidbody.activate();
        }
        kartController.reset();
        manualRightingCapturePending = false;
        manualRightingSettling = false;
        manualRightingSettlingRemainingSeconds = 0;
        driftSmoke?.stop();
        surfaceEffects?.clear();
        snapKartPresentationState();
        previousRacePosition.copy(kart.getPosition());
        setDownAtPipe();
        latestCameraImpact = null;
        inputManager?.clear();
        snapCameras(getChaseCameraSnapshot(dynamicWheels.length));
        activeCanvas.focus();
      }

      function findSupportedRecoveryTransform(transform: RaceTransform) {
        const rayStart = new pc.Vec3(
          transform.position.x,
          transform.position.y + 2,
          transform.position.z,
        );
        const rayEnd = new pc.Vec3(
          transform.position.x,
          transform.position.y - 2,
          transform.position.z,
        );
        const hit = activeRigidBodySystem.raycastFirst(rayStart, rayEnd, {
          filterCollisionGroup: PHYSICS_GROUP.kart,
          filterCollisionMask: PHYSICS_MASK.kart,
          filterCallback: (entity: pc.Entity) =>
            entity !== kart && entity.tags.has("drivable-surface"),
        });

        if (!hit) {
          return null;
        }

        return {
          position: {
            x: transform.position.x,
            y: hit.point.y,
            z: transform.position.z,
          },
          rotation: { ...transform.rotation },
        } satisfies RaceTransform;
      }

      function hasManualRightingSupport() {
        const position = kart.getPosition();
        const { localUp } = kartController.state;
        const rayStart = position
          .clone()
          .add(
            localUp
              .clone()
              .mulScalar(KART_MANUAL_RIGHTING_GEOMETRY.supportProbeStart),
          );
        const rayEnd = position
          .clone()
          .add(
            localUp
              .clone()
              .mulScalar(-KART_MANUAL_RIGHTING_GEOMETRY.supportProbeDistance),
          );
        const hit = activeRigidBodySystem.raycastFirst(rayStart, rayEnd, {
          filterCollisionGroup: PHYSICS_GROUP.kart,
          filterCollisionMask: PHYSICS_MASK.kart,
          filterCallback: (entity: pc.Entity) =>
            entity !== kart && entity.tags.has("drivable-surface"),
        });

        return hit !== null;
      }

      function requestManualKartRighting() {
        const rigidBody = kart.rigidbody;
        if (!rigidBody) {
          return false;
        }
        // Righting policy is written for a Y-up world: run it in the level
        // frame, where habitat up is +Y, and turn its axis back.
        const { localGravity, localUp } = kartController.state;
        const level = getLevelRotation(localUp);
        const levelRotation = new pc.Quat(level.x, level.y, level.z, level.w);
        const levelUp = levelRotation.transformVector(kartAssemblyFrame.up);
        const levelAxis = getManualRightingAxis(
          levelUp,
          levelRotation.transformVector(kartAssemblyFrame.forward),
        );
        if (!levelAxis || !hasManualRightingSupport()) {
          return false;
        }
        if (manualRightingCooldownSeconds > 0) {
          return true;
        }

        const torqueScale = getManualRightingTorqueScale(levelUp) ?? 1;
        const axis = levelRotation
          .clone()
          .invert()
          .transformVector(new pc.Vec3(levelAxis.x, levelAxis.y, levelAxis.z));
        const inverseRotation = kartAssemblyFrame.getRotation().clone().invert();
        const localAxis = inverseRotation.transformVector(axis);
        const liftClearanceHeight = Math.max(
          KART_MANUAL_RIGHTING_GEOMETRY.liftClearanceHeight,
          getManualRightingHullLiftClearance(
            KART_MANUAL_RIGHTING_GEOMETRY.hullPoints,
            localAxis,
            inverseRotation.transformVector(localUp),
            KART_MANUAL_RIGHTING_POLICY.contactTorqueAllowance * torqueScale,
          ),
        );
        const localTorqueImpulse = getManualRightingLocalTorqueImpulse(
          KART_INERTIA_TENSOR,
          localAxis,
          localGravity,
          liftClearanceHeight,
          torqueScale,
        );
        const worldTorqueImpulse = kartAssemblyFrame
          .getRotation()
          .transformVector(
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
        rigidBody.applyImpulse(
          localUp
            .clone()
            .mulScalar(
              getManualRightingLiftImpulse(
                KART_MASS,
                localGravity,
                liftClearanceHeight,
              ),
            ),
        );
        rigidBody.activate();
        manualRightingCapturePending = true;
        manualRightingSettling = false;
        manualRightingSettlingRemainingSeconds =
          KART_MANUAL_RIGHTING_POLICY.uprightSettlingMaximumSeconds;
        manualRightingCooldownSeconds =
          KART_MANUAL_RIGHTING_POLICY.cooldownSeconds;
        manualRightingCount += 1;
        gameplayTelemetry.recordRecovery();
        return true;
      }

      function captureManualRightingAtUprightApex() {
        const rigidBody = kart.rigidbody;
        if (
          !rigidBody ||
          !manualRightingCapturePending ||
          manualRightingSettlingRemainingSeconds <= 0
        ) {
          return;
        }

        const angularVelocity = rigidBody.angularVelocity.clone();
        const { localUp } = kartController.state;
        const uprightness = kartAssemblyFrame.up.dot(localUp);
        const upwardAlignmentRate = new pc.Vec3()
          .cross(angularVelocity, kartAssemblyFrame.up)
          .dot(localUp);
        if (!manualRightingSettling) {
          if (
            uprightness < KART_MANUAL_RIGHTING_POLICY.captureMinimumUpY ||
            upwardAlignmentRate > 0
          ) {
            return;
          }
          manualRightingSettling = true;
        }

        const rotation = kartAssemblyFrame.getRotation();
        const inverseRotation = rotation.clone().invert();
        const localAngularVelocity =
          inverseRotation.transformVector(angularVelocity);
        const alignmentAxis = new pc.Vec3().cross(
          kartAssemblyFrame.up,
          localUp,
        );
        const alignmentSin = Math.min(1, alignmentAxis.length());
        const alignmentAngle = Math.acos(Math.min(1, Math.max(-1, uprightness)));
        const targetAngularVelocity =
          alignmentSin > 1e-6
            ? alignmentAxis
                .normalize()
                .mulScalar(
                  alignmentAngle /
                    KART_MANUAL_RIGHTING_POLICY.uprightSettlingSeconds,
                )
            : new pc.Vec3();
        const targetLocalAngularVelocity = inverseRotation.transformVector(
          targetAngularVelocity,
        );
        const localTorqueImpulse = getManualRightingCaptureLocalTorqueImpulse(
          KART_INERTIA_TENSOR,
          localAngularVelocity,
          targetLocalAngularVelocity,
        );
        const worldTorqueImpulse = rotation.transformVector(
          new pc.Vec3(
            localTorqueImpulse.x,
            localTorqueImpulse.y,
            localTorqueImpulse.z,
          ),
        );

        rigidBody.applyTorqueImpulse(worldTorqueImpulse);
        rigidBody.activate();
        if (
          kartController.state.supportCount === dynamicWheels.length &&
          uprightness > 0.9
        ) {
          manualRightingCapturePending = false;
          manualRightingSettling = false;
          manualRightingSettlingRemainingSeconds = 0;
        }
      }

      // A solo race left on the back road for a free drive: the road's
      // markers, and the last one its kart passed (null in a race).
      let backRoadMarkers: ReadonlyArray<{ s: number; t: number }> | null = null;
      let freeDriveMarker: BackRoadMarker | null = null;
      // The last of the pipe's own markers it passed, while it is in the pipe.
      let pipeMarker: PipeMarker | null = null;
      let kartInPipe = false;
      // Whether `?pipe=open,start` has yet to set the kart down before the pipe.
      let pipeStartDue = pipeSwitch.start;
      let pipeRailed = false;

      /**
       * A kart set down on the back road at (s, t), facing `way` along it
       * (+1 out, −1 home), tilted to the ground there: on the ground the
       * road works out (the clearing's floor inside the gate), found exactly
       * by a ray along its up from `over` above it to 1.5 m below; on the
       * river road from over its bridge's crown, so it finds the deck.
       */
      function getBackRoadPose(s: number, t: number, way: 1 | -1, over = 1.5) {
        const road = backRoad!.road!;
        const up = road.upAt(s, t);
        const upVector = new pc.Vec3(up.x, up.y, up.z);
        const expected = s >= 0 ? road.height(s, t) : 0;
        const above = road.point(s, t, expected + over);
        const below = road.point(s, t, expected - 1.5);
        const hit = activeRigidBodySystem.raycastFirst(
          new pc.Vec3(above.x, above.y, above.z),
          new pc.Vec3(below.x, below.y, below.z),
          {
            filterCollisionGroup: PHYSICS_GROUP.kart,
            filterCollisionMask: PHYSICS_MASK.kart,
            filterCallback: (entity: pc.Entity) =>
              entity !== kart && entity.tags.has("drivable-surface"),
          },
        );
        const fallback = road.point(s, t, expected);
        const ground = hit?.point ?? new pc.Vec3(fallback.x, fallback.y, fallback.z);
        const ahead = road.point(s + way, t, expected);
        const here = road.point(s, t, expected);
        return getStandingPose(ground, upVector, new pc.Vec3(ahead.x - here.x, ahead.y - here.y, ahead.z - here.z));
      }

      /** A kart standing at a point of the ground, whose up is `up`, facing as nearly along `ahead` as that lets it. */
      function getStandingPose(ground: pc.Vec3, up: pc.Vec3, ahead: pc.Vec3) {
        // Square to the ground's up.
        const forward = ahead.clone().sub(up.clone().mulScalar(ahead.dot(up))).normalize();
        const right = new pc.Vec3().cross(forward, up).normalize();
        // The kart's nose is its local −z.
        const basis = new pc.Mat4();
        basis.data.set([
          right.x, right.y, right.z, 0,
          up.x, up.y, up.z, 0,
          -forward.x, -forward.y, -forward.z, 0,
          0, 0, 0, 1,
        ]);
        return {
          datum: ground.clone().add(up.clone().mulScalar(KART_DATUM_HEIGHT)),
          ground,
          rotation: new pc.Quat().setFromMat4(basis),
        };
      }

      /** On the pipe's bed, at its marker `z` meters in, facing `way` along it (+1 in, −1 out). */
      function getPipePose({ way, z }: PipeMarker) {
        const frame = pipeInside!.frame!;
        const ground = fromPipe(frame, 0, -PIPE_INSIDE.bed, z);
        const { forward, up } = frame;
        return getStandingPose(
          new pc.Vec3(ground.x, ground.y, ground.z),
          new pc.Vec3(up.x, up.y, up.z),
          new pc.Vec3(forward.x, forward.y, forward.z).mulScalar(way),
        );
      }

      /** Tells the pipe the kart has been set down where it is: its solids and its light are right there at once. */
      function setDownAtPipe() {
        kartInPipe = pipeInside?.setKart(kart.getPosition()) ?? false;
        if (!kartInPipe) pipeMarker = null;
      }

      /**
       * `?pipe=open,start` (readPipeSwitch): builds the road, the race
       * waiting at its start line, then leaves the race for a free drive
       * and sets the kart down on the road before the pipe, facing along it.
       */
      function startAtPipe() {
        backRoad!.start();
        backRoad!.grow(12);
        const road = backRoad!.road;
        const frame = pipeInside!.frame;
        if (!road || !frame || !backRoad!.built) return;
        pipeStartDue = false;
        enterFreeDrive();
        const s = road.toRoad(frame.origin).s - PIPE_START_BEFORE;
        const passed = backRoadMarkers?.filter((marker) => marker.s <= s).at(-1);
        if (passed) freeDriveMarker = { ...passed, way: 1 };
        // Its wheels on the slope there, so it runs straight.
        const { ground } = getBackRoadPose(s, 0, 1);
        const along = getBackRoadPose(s + 0.4, 0, 1).ground.clone().sub(ground);
        const { x, y, z } = road.upAt(s, 0);
        const side = new pc.Vec3().cross(along, new pc.Vec3(x, y, z));
        const up = new pc.Vec3().cross(side, along).normalize();
        setKartDown(getStandingPose(ground, up, along));
      }

      /**
       * In a free drive, a recovered kart is set at the last road marker it
       * passed, or the pipe's own while it is in the pipe, facing the way it
       * was going along the road then; null in a
       * race (a room's included), where the course's own recovery points
       * serve.
       */
      function getBackRoadRecovery() {
        const road = backRoad?.road;
        if (!road || !raceSession.isFreeDrive || !freeDriveMarker) return null;
        if (pipeMarker) return getPipePose(pipeMarker);
        const { s, t, way } = freeDriveMarker;
        return getBackRoadPose(s, t, way, road.kind === "river" ? 4.5 : 1.5);
      }

      // Out of the river road's water (course-river-road-return.ts): a kart
      // under it, fallen off the road's edge, or past the way's fence, held,
      // then set back beside where it went in by a plain move.
      const riverReturn = createRiverReturn();
      /** The way a kart is going along the river road: +1 out, −1 home. */
      const riverWay = (): 1 | -1 => {
        const road = river();
        const velocity = kart.rigidbody?.linearVelocity;
        if (!road || !velocity) return 1;
        const { s, t } = road.toRoad(kart.getPosition());
        const here = road.point(s, t);
        const ahead = road.point(s + 1, t);
        return velocity.x * (ahead.x - here.x) + velocity.y * (ahead.y - here.y) + velocity.z * (ahead.z - here.z) < 0 ? -1 : 1;
      };
      /** What the water return needs to know of a kart at `position` (seeRiverReturn). */
      const riverSeen = (position: pc.Vec3) => {
        const road = river();
        return road ? seeRiverReturn(road, position, riverReturn.holding) : { below: false, fallen: false, sunk: false, under: false };
      };
      /**
       * One step of the water return: once a move is due and keeps to the
       * checks' pace, the kart is set on the path's middle beside where it
       * went in (its bridge, boardwalk, or the landing beside its jetty),
       * upright and at rest, facing the way it was going, as a reset sets
       * it, but with no reset: its recording and the room take it as a
       * move. Until then it is held still where it is.
       */
      function stepRiverReturn(seconds: number) {
        const road = river();
        if (!road || !raceSession.acceptsDriving) {
          riverReturn.clear();
          return;
        }
        const position = kart.getPosition();
        if (!riverReturn.step(raceSession.raceMicroseconds, seconds, position, riverSeen(position), riverWay())) return;
        const { at, way } = riverReturn.entry!;
        const { s, t } = road.returnPlace(at);
        // The ground there built at once, the first step the move is due: not again each step it waits.
        if (riverReturn.firstDue()) backRoad?.settle(road.point(s, t, road.height(s, t)));
        const pose = getBackRoadPose(s, t, way, Math.max(0, 0.5 - road.height(s, t)) + 4);
        // A free drive keeps no recording, and has no room.
        if (!raceSession.isFreeDrive && !riverReturn.allows(raceSession.raceMicroseconds, pose.datum)) {
          kart.rigidbody?.teleport(position, kart.getRotation());
          if (kart.rigidbody) {
            kart.rigidbody.linearVelocity = pc.Vec3.ZERO;
            kart.rigidbody.angularVelocity = pc.Vec3.ZERO;
          }
          return;
        }
        riverReturn.clear();
        // The room and the other pages put it out of touch for the move, as
        // after a reset: it passes through until clear of them, here too.
        kartGhostPending = true;
        setKartDown(pose);
      }

      /** Sets the kart down at a pose (a datum and its turn), at rest, and the views with it. */
      function setKartDown({ datum, rotation }: { datum: pc.Vec3; rotation: pc.Quat }) {
        kart.rigidbody?.teleport(
          getKartRootPosition(datum, rotation, KART_CENTER_OF_MASS_OFFSET),
          getKartPhysicsRotation(rotation, KART_PRINCIPAL_TO_ASSEMBLY_ROTATION),
        );
        if (kart.rigidbody) {
          kart.rigidbody.linearVelocity = new pc.Vec3();
          kart.rigidbody.angularVelocity = new pc.Vec3();
          kart.rigidbody.activate();
        }
        kartController.reset();
        manualRightingCapturePending = false;
        manualRightingSettling = false;
        manualRightingSettlingRemainingSeconds = 0;
        driftSmoke?.stop();
        resetSuspensionMetrics();
        resetCollisionMetrics();
        snapKartPresentationState();
        previousRacePosition.copy(kart.getPosition());
        setDownAtPipe();
        latestCameraImpact = null;
        snapCameras(getChaseCameraSnapshot(dynamicWheels.length));
      }

      /**
       * Ends a solo race quietly into a free drive: nothing shows or
       * sounds. The run is recorded as a race the player left (it ends as
       * exited, and its ticket is never used); the ghost goes, and the
       * line's marker is the first a reset returns to.
       */
      function enterFreeDrive() {
        const road = backRoad?.road;
        if (!road || !raceSession.enterFreeDrive()) return;
        gameplayTelemetry.exit();
        runTicketRef.current = null;
        backRoadMarkers ??= road.freeDrive.markers;
        freeDriveMarker = { ...backRoadMarkers[0]!, way: 1 };
        lastRaceAnnouncementResult = { kind: "none" };
        ghostVisual?.update(null, 0);
      }

      function requestRaceRecovery() {
        const sessionSnapshot = raceSession.snapshot;
        const requestedTransform = raceSession.requestRecovery();

        if (!requestedTransform) {
          if (
            sessionSnapshot.state === "loading" ||
            sessionSnapshot.state === "ready" ||
            sessionSnapshot.state === "countdown"
          ) {
            resetKart();
            clearTouchPresentation();
            return true;
          }

          return false;
        }

        gameplayTelemetry.recordRecovery();

        lastRaceAnnouncementResult = { kind: "none" };

        const candidates = sessionSnapshot.recoveryCandidates;
        const recoveryTransform =
          candidates
            .map(({ transform }) => findSupportedRecoveryTransform(transform))
            .find((transform) => transform !== null) ??
          candidates.at(-1)?.transform ??
          requestedTransform;
        const onRoad = getBackRoadRecovery();
        const resetAssemblyRotation =
          onRoad?.rotation ??
          new pc.Quat().setFromEulerAngles(
            recoveryTransform.rotation.x,
            recoveryTransform.rotation.y,
            recoveryTransform.rotation.z,
          );
        const resetPosition = getKartRootPosition(
          onRoad?.datum ??
            new pc.Vec3(
              recoveryTransform.position.x,
              recoveryTransform.position.y + KART_DATUM_HEIGHT,
              recoveryTransform.position.z,
            ),
          resetAssemblyRotation,
          KART_CENTER_OF_MASS_OFFSET,
        );

        kart.rigidbody?.teleport(
          resetPosition,
          getKartPhysicsRotation(
            resetAssemblyRotation,
            KART_PRINCIPAL_TO_ASSEMBLY_ROTATION,
          ),
        );
        if (kart.rigidbody) {
          kart.rigidbody.linearVelocity = new pc.Vec3();
          kart.rigidbody.angularVelocity = new pc.Vec3();
          kart.rigidbody.activate();
        }
        kartController.reset();
        ghostRecorder.markReset();
        riverReturn.clear();
        roomResetPending = true;
        kartGhostPending = true;
        manualRightingCapturePending = false;
        manualRightingSettling = false;
        manualRightingSettlingRemainingSeconds = 0;
        driftSmoke?.stop();
        resetSuspensionMetrics();
        resetCollisionMetrics();
        snapKartPresentationState();
        previousRacePosition.copy(kart.getPosition());
        if (sceneReady) backRoad?.settle(kart.getPosition());
        setDownAtPipe();
        latestCameraImpact = null;
        inputManager?.clear();
        clearTouchPresentation();
        snapCameras(getChaseCameraSnapshot(dynamicWheels.length));
        activeCanvas.focus();
        return true;
      }

      function requestPlayerRecovery() {
        if (raceSession.acceptsDriving && requestManualKartRighting()) {
          return true;
        }

        return requestRaceRecovery();
      }

      function requestKartTapRighting(clientX: number, clientY: number) {
        if (!camera.camera || !raceSession.acceptsDriving) {
          return false;
        }
        const rect = activeCanvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return false;
        }
        const screenX =
          (clientX - rect.left) * (activeCanvas.width / rect.width);
        const screenY =
          (clientY - rect.top) * (activeCanvas.height / rect.height);
        const rayStart = camera.camera.screenToWorld(
          screenX,
          screenY,
          camera.camera.nearClip,
        );
        const rayEnd = camera.camera.screenToWorld(
          screenX,
          screenY,
          camera.camera.farClip,
        );
        const hit = activeRigidBodySystem.raycastFirst(rayStart, rayEnd, {
          filterCollisionGroup: PHYSICS_GROUP.drivableSurface,
          filterCollisionMask: PHYSICS_GROUP.kart,
          filterCallback: (entity: pc.Entity) =>
            entity === kart || entity.isDescendantOf(kart),
        });

        if (!hit) {
          return false;
        }
        kartTapRightingRequested = true;
        return true;
      }

      function setSceneStartPosition(
        nextStartPosition: Pick<Position3, "x" | "z">,
      ) {
        currentStartPosition.set(
          nextStartPosition.x,
          currentStartPosition.y,
          nextStartPosition.z,
        );
      }

      function collidesWithObstacle(position: pc.Vec3) {
        return collisionObstacles.some((obstacle) => {
          const distance = Math.hypot(
            position.x - obstacle.x,
            position.z - obstacle.z,
          );

          return distance < KART_COLLISION_RADIUS + obstacle.radius;
        });
      }

      const kartController = new DynamicKartController({
        app,
        assemblyFrame: kartAssemblyFrame,
        enclosure: COURSE_DOCUMENT.enclosure,
        environment: activeDynamics.environment,
        fallResetY: KART_RESET_FALL_Y,
        kart,
        localInertia: KART_INERTIA_TENSOR,
        mass: KART_MASS,
        onFallReset: requestRaceRecovery,
        physicalProfile: activeDynamics.kart,
        steeringGeometry: KART_STEERING_GEOMETRY,
        tireCompound: KART_SNAPSHOT.registryReferences.tireCompound,
        tireSurfaceInteraction: activeDynamics.tireSurfaceInteraction,
        surfaceResolver,
        wheels: dynamicWheels,
      });
      runtime.addCleanup(() => kartController.destroy());
      // Where there are loose things, the tires are solids that shove the
      // light ones; the wheels' raycasts sense only the ground.
      const wheelPushers = courseLoose
        ? addKartWheelPushers(
            app,
            {
              body: kart.rigidbody!.body as unknown as AmmoKartBody,
              inertia: KART_PRINCIPAL_INERTIA,
              mass: KART_MASS,
            },
            dynamicWheels,
          )
        : null;
      if (wheelPushers) runtime.addCleanup(() => wheelPushers.destroy());
      const wheelHub = new pc.Vec3();
      const wheelDrop = new pc.Vec3();
      const wheelSteer = new pc.Quat();
      const wheelTurn = new pc.Quat();
      // Each tire at its hub, as this step's suspension and steering put
      // it, in the kart body's frame.
      function placeWheelPushers() {
        if (!wheelPushers) return;
        const telemetry = kartController.state.wheelTelemetry;
        for (let index = 0; index < dynamicWheels.length; index += 1) {
          const wheel = dynamicWheels[index]!;
          const hubY =
            telemetry[index]?.assemblyHubY ??
            wheel.assemblyPosition.y - wheel.restSuspensionCompression;
          wheelDrop
            .copy(wheel.localSuspensionDirection)
            .mulScalar(hubY - wheel.assemblyPosition.y);
          wheelHub.copy(wheel.localPosition).sub(wheelDrop);
          wheelSteer.setFromEulerAngles(0, telemetry[index]?.steerAngle ?? 0, 0);
          wheelTurn.mul2(KART_ASSEMBLY_TO_PRINCIPAL_ROTATION, wheelSteer);
          wheelPushers.setHub(index, wheelHub, wheelTurn);
        }
      }
      driftSmoke = new KartDriftSmoke(dynamicWheels, habitatLight.lightLevel);
      const activeDriftSmoke = driftSmoke;
      runtime.addCleanup(() => activeDriftSmoke.destroy());
      surfaceEffects = new KartSurfaceEffects(
        app,
        dynamicWheels,
        habitatLight.lightLevel,
      );
      const activeSurfaceEffects = surfaceEffects;
      runtime.addCleanup(() => activeSurfaceEffects.destroy());
      const contactShadow = new KartContactShadow(
        app,
        getKartContactFootprint(KART_SNAPSHOT.geometry.wheelStations),
      );
      runtime.addCleanup(() => contactShadow.destroy());
      // Opponents darken the ground beneath them as this kart does, laid
      // under each one's drawn pose.
      const opponentShadows = opponentVisuals.map(
        ({ footprint }) => new KartContactShadow(app, footprint),
      );
      runtime.addCleanup(() => {
        for (const shadow of opponentShadows) shadow.destroy();
      });
      // The wheel-probe filter reaches only drivable surfaces, so the engine
      // can take its closest-hit path without a per-frame filter callback.
      const groundProbeOptions = {
        filterCollisionGroup: PHYSICS_GROUP.wheelProbe,
        filterCollisionMask: PHYSICS_MASK.wheelSupport,
      };
      const findGroundBelowKart: KartContactShadowGround = (from, to) => {
        const hit = activeRigidBodySystem.raycastFirst(
          from,
          to,
          groundProbeOptions,
        );
        return hit ? { normal: hit.normal, point: hit.point } : null;
      };
      const collisionObserver = new KartCollisionObserver(
        rigidBodySystem,
        kart,
      );
      runtime.addCleanup(() => collisionObserver.destroy());
      // The audio graph is built after the scene's first frame, not here:
      // on iPhone, building it during the scene build cost the first frame
      // about 60 ms of render (A/B against no race audio, 230 vs 172 ms).
      let raceAudio: RaceAudio | null = null;
      let raceAudioCreated = false;
      const ensureRaceAudio = () => {
        if (!raceAudioCreated) {
          raceAudioCreated = true;
          raceAudio = createRaceAudio(soundOnRef.current);
          raceAudioRef.current = raceAudio;
          // A scene rebuilt while already ready gets no fresh status change.
          raceAudio?.setActive(raceAudioActiveRef.current);
        }
        return raceAudio;
      };
      // Just after the scene's first drawn frame, while the loading screen
      // holds. A countdown that starts sooner builds it itself.
      let raceAudioScheduled = false;
      runtime.onFrameSample(() => {
        if (raceAudioScheduled) return;
        raceAudioScheduled = true;
        const timer = window.setTimeout(() => ensureRaceAudio()?.prepare(), 0);
        runtime.addCleanup(() => window.clearTimeout(timer));
      });
      // What each course object looks like, and how its solid ones sound.
      const courseLooks = new Map<string, string>(
        COURSE_DOCUMENT.objects.map((object) => [
          object.id,
          object.visual.material,
        ]),
      );
      const solidImpactMaterials = new Map<string, ImpactMaterial>();
      // Drivable ground sounds only under a tipped kart: its body tumbling
      // onto it or sliding along it.
      // With its authoring order: where ground pieces overlap, the later one
      // is what shows. (Coarser than the wheels' resolver, which decides per
      // contact point: the kart takes the topmost piece it touches at all.)
      const groundImpactMaterials = new Map<
        string,
        { material: ImpactMaterial; order: number }
      >();
      COURSE_DOCUMENT.objects.forEach((object, order) => {
        // Loose things sound of themselves (below).
        if (courseLoose?.movingIds.has(object.id)) return;
        // A park piece's colliders are its own (see course-park.ts).
        if (object.park) {
          solidImpactMaterials.set(
            object.id,
            PARK_IMPACT_MATERIALS[object.park],
          );
        }
        const role = object.collision?.role;
        if (!role) return;
        const material = getObjectImpactMaterial(object);
        if (role === "solid-obstacle") {
          solidImpactMaterials.set(object.id, material);
        } else {
          groundImpactMaterials.set(object.id, { material, order });
        }
      });
      // A floor-like contact faces up within about 30°, which keeps the
      // course's steepest drivable pieces (28°) and drops the edges at seams.
      const FLOOR_CONTACT_UP = 0.85;
      let bodyScrapeLevel = 0;
      let bodyScrapeHard = false;
      const impactAudioGate = new ImpactAudioGate();
      // The kart's hits on loose things, judged apart: a cup must not hush
      // the wall hit a moment later.
      const looseImpactAudioGate = new ImpactAudioGate();
      // Each loose thing's own sound, in the order of their bodies, whose
      // contacts carry the things' ids.
      const looseNames = courseLoose?.ids() ?? [];
      const looseOrder = new Map(looseNames.map((id, index) => [id, index]));
      const looseObjects = new Map(
        COURSE_DOCUMENT.objects.flatMap(({ id, loose }) =>
          loose ? [[id, loose] as const] : [],
        ),
      );
      const looseSounds = looseNames.map((id) => {
        const type = looseObjects.get(id)!;
        const { mass } = getCourseLooseType(type)!;
        return { ...getCourseLooseSound(type.id)!, mass, size: getLooseSizeLevel(mass) };
      });
      const looseAudioGate = new LooseAudioGate(looseSounds.length);
      // Things this step's kart jolted, by index: how fast, m/s. A tire's
      // contacts reach no observer, so this is how its hits are heard.
      const looseJolts = new Map<number, number>();
      const playLooseHit = (
        index: number,
        strength: number,
        struck: LooseStruck,
        reach = 1,
      ) => {
        const { mass, material, pieces, size } = looseSounds[index]!;
        raceAudio?.playLooseHit({
          level: size * reach,
          mass,
          material,
          pieces,
          strength,
          struck,
        });
      };
      // A loose thing hits something that is not this kart: heard from where
      // it is, whatever the race is doing.
      const hearLooseHit: Parameters<
        NonNullable<typeof courseLoose>["afterStep"]
      >[2] = (index, speed, met) => {
        if (!raceAudio || met === kart) return;
        const away = courseLoose!.roots[index]!
          .getPosition()
          .distance(kart.getPosition());
        if (met === "kart") {
          // A jolt nothing explains is the kart's tire only within its
          // reach: further off, one thing knocked another within the step.
          if (away < LOOSE_KART_REACH_METRES) looseJolts.set(index, speed);
          return;
        }
        const reach = getLooseDistanceLevel(away);
        const strength = looseAudioGate.admit(
          index,
          speed,
          reach * looseSounds[index]!.size,
        );
        if (strength === null) return;
        playLooseHit(
          index,
          strength,
          met === "loose"
            ? null
            : met.name === COURSE_LOOSE_RIVAL
              ? "kart"
              : (resolveImpactMaterial(met.name, solidImpactMaterials) ??
                // Off the course's objects, the habitat floor is turf.
                groundImpactMaterials.get(getContactObjectId(met.name))
                  ?.material ??
                "soft"),
          reach,
        );
      };
      const landingAudioDetector = new LandingAudioDetector();
      // Objects touched this step and last, swapped each step, so scraping
      // along a wall (even across an arc's boxes) is told from a fresh hit.
      let touchedObjects = new Set<string>();
      let previouslyTouchedObjects = new Set<string>();
      const noContacts: readonly KartCollisionContact[] = [];
      const getWheelAudioSurface = (
        wheel: (typeof kartController.state.wheelTelemetry)[number],
      ) =>
        wheel.supported
          ? getAudioSurface(
              wheel.surfaceMaterial?.id ?? null,
              wheel.surfaceName ? courseLooks.get(wheel.surfaceName) : undefined,
              wheel.contactPoint
                ? isUnderWater(wheel.contactPoint)
                : false,
            )
          : null;
      // Impacts and landings, read once per fixed step from physics results.
      const captureAudioEvents = (stepSeconds: number) => {
        if (!raceAudio) return;
        // The grid hold, a restart, and a recovery teleport are not flights
        // or hits.
        const raceState = raceSession.snapshot.state;
        if (raceState === "countdown" || raceState === "recovering") {
          impactAudioGate.reset();
          looseImpactAudioGate.reset();
          landingAudioDetector.reset();
          touchedObjects.clear();
          previouslyTouchedObjects.clear();
          looseJolts.clear();
          bodyScrapeLevel = 0;
          return;
        }
        const up = kartController.state.localUp;
        // On its side or back, the body's hits on the ground and its slide
        // along it sound; upright, a chassis touching down is a landing.
        const uprightness = kartAssemblyFrame.up.dot(up);
        const tipped = uprightness < TIPPED_UPRIGHTNESS;
        let groundContact = false;
        impactAudioGate.advance(stepSeconds);
        looseImpactAudioGate.advance(stepSeconds);
        [previouslyTouchedObjects, touchedObjects] = [
          touchedObjects,
          previouslyTouchedObjects,
        ];
        touchedObjects.clear();
        // The hardest fresh hit and the hardest continuing contact, judged
        // apart, so a scrape cannot hide a new hit elsewhere.
        let freshSpeed = 0;
        let freshMaterial: ImpactMaterial | null = null;
        let continuingSpeed = 0;
        let continuingMaterial: ImpactMaterial | null = null;
        const consider = (
          objectId: string,
          approachSpeed: number,
          material: ImpactMaterial,
        ) => {
          touchedObjects.add(objectId);
          if (!previouslyTouchedObjects.has(objectId)) {
            if (approachSpeed > freshSpeed) {
              freshSpeed = approachSpeed;
              freshMaterial = material;
            }
          } else if (approachSpeed > continuingSpeed) {
            continuingSpeed = approachSpeed;
            continuingMaterial = material;
          }
        };
        // The same of loose things, each by its index.
        let freshLooseSpeed = 0;
        let freshLoose = -1;
        let continuingLooseSpeed = 0;
        let continuingLoose = -1;
        const considerLoose = (loose: number, approachSpeed: number) => {
          const objectId = looseNames[loose]!;
          touchedObjects.add(objectId);
          if (!previouslyTouchedObjects.has(objectId)) {
            if (approachSpeed > freshLooseSpeed) {
              freshLooseSpeed = approachSpeed;
              freshLoose = loose;
            }
          } else if (approachSpeed > continuingLooseSpeed) {
            continuingLooseSpeed = approachSpeed;
            continuingLoose = loose;
          }
        };
        // A tipped kart's ground contacts count as one surface: the topmost
        // authored piece under it, off the course's objects (the habitat
        // floor) turf, hit at the hardest approach among them.
        let groundSpeed = 0;
        let groundOrder = -1;
        let groundHit: ImpactMaterial = "soft";
        for (const contact of collisionObserver.lastFrame?.contacts ??
          noContacts) {
          // A loose thing is hit only as hard as the kart gains on it, and
          // only if pushed. A kart resting on a chair or a cushion is not on
          // the ground.
          const loose = looseOrder.get(contact.otherEntityName);
          if (loose !== undefined) {
            if (contact.impulse > 0) {
              considerLoose(
                loose,
                contact.approachSpeed +
                  courseLoose!.speedAlong(loose, contact.point, contact.normal),
              );
            }
            continue;
          }
          const material = resolveImpactMaterial(
            contact.otherEntityName,
            solidImpactMaterials,
          );
          if (material) {
            consider(
              getContactObjectId(contact.otherEntityName),
              contact.approachSpeed,
              material,
            );
            continue;
          }
          const { normal } = contact;
          if (
            !tipped ||
            normal.x * up.x + normal.y * up.y + normal.z * up.z <=
              FLOOR_CONTACT_UP
          ) {
            continue;
          }
          groundContact = true;
          groundSpeed = Math.max(groundSpeed, contact.approachSpeed);
          const ground = groundImpactMaterials.get(
            getContactObjectId(contact.otherEntityName),
          );
          if (ground && ground.order > groundOrder) {
            groundOrder = ground.order;
            groundHit = ground.material;
          }
        }
        if (groundContact) {
          bodyScrapeHard = groundHit !== "soft";
          // Not a course object id, so it can never merge with one.
          consider("\u0000ground", groundSpeed, groundHit);
        }
        if (looseJolts.size > 0) {
          for (const [loose, speed] of looseJolts) considerLoose(loose, speed);
          looseJolts.clear();
        }
        // Another kart, chassis plate on chassis plate.
        for (const { id, closingSpeed } of kartTouches) {
          consider(`\u0000kart:${id}`, closingSpeed, "metal");
        }
        const fresh = freshMaterial
          ? impactAudioGate.admit(freshSpeed, true)
          : null;
        if (freshMaterial && fresh !== null) {
          raceAudio.playImpact(fresh, freshMaterial);
        } else if (continuingMaterial) {
          const harder = impactAudioGate.admit(continuingSpeed, false);
          if (harder !== null) raceAudio.playImpact(harder, continuingMaterial);
        }
        if (
          freshLoose >= 0 &&
          looseImpactAudioGate.admit(freshLooseSpeed, true) !== null
        ) {
          playLooseHit(freshLoose, getLooseStrength(freshLooseSpeed), "kart");
        } else if (
          continuingLoose >= 0 &&
          looseImpactAudioGate.admit(continuingLooseSpeed, false) !== null
        ) {
          playLooseHit(
            continuingLoose,
            getLooseStrength(continuingLooseSpeed),
            "kart",
          );
        }

        const velocity = kart.rigidbody?.linearVelocity;
        const along = velocity ? velocity.dot(up) : 0;
        bodyScrapeLevel = getBodyScrapeLevel(
          uprightness,
          groundContact,
          velocity
            ? Math.hypot(
                velocity.x - up.x * along,
                velocity.y - up.y * along,
                velocity.z - up.z * along,
              )
            : 0,
        );
        const landing = landingAudioDetector.step(
          kartController.state.supportCount,
          velocity ? -velocity.dot(kartController.state.localUp) : 0,
          stepSeconds,
        );
        if (landing !== null) {
          // The most loaded wheel decides, so a landing half in the stream
          // sounds like whichever side took the weight.
          let heaviest: (typeof kartController.state.wheelTelemetry)[number] | null =
            null;
          for (const wheel of kartController.state.wheelTelemetry) {
            if (
              wheel.supported &&
              (!heaviest || wheel.suspensionLoad > heaviest.suspensionLoad)
            ) {
              heaviest = wheel;
            }
          }
          raceAudio.playLanding(
            landing,
            (heaviest && getWheelAudioSurface(heaviest)) ?? "asphalt",
          );
        }
      };
      runtime.addCleanup(() => {
        // Nothing can create it after the scene is gone.
        raceAudioCreated = true;
        raceAudio?.dispose();
        if (raceAudioRef.current === raceAudio) raceAudioRef.current = null;
      });
      let cameraImpactId = 0;
      let latestCameraImpact: ChaseCameraImpact | null = null;
      const shadowUp = new pc.Vec3(0, 1, 0);
      const chaseCameraSnapshot: ChaseCameraSnapshot = {
        angularVelocity: new pc.Vec3(),
        impact: null,
        level: new pc.Vec3(0, 1, 0),
        linearVelocity: new pc.Vec3(),
        lookBehind: false,
        position: new pc.Vec3(),
        rotation: new pc.Quat(),
        supportCount: 0,
        up: kartController.state.localUp,
      };
      const suspensionMetrics = {
        maximumCompression: 0,
        maximumSupportedWheels: 0,
        minimumChassisClearance: Number.POSITIVE_INFINITY,
        minimumSupportedWheels: dynamicWheels.length,
      };
      const collisionEntityNames = new Set([
        ...cameraFixtureEntities.map((entity) => entity.name),
        ...collisionFixtureEntities.map((entity) => entity.name),
        ...obstacleEntities.keys(),
      ]);
      const collisionMetrics = {
        contactedEntityNames: new Set<string>(),
        impactFrameCount: 0,
        maximumAngularSpeedAfterImpact: 0,
        maximumApproachSpeed: 0,
        maximumImpulse: 0,
        maximumPhysicsSubsteps: 1,
        postLinearVelocity: { x: 0, y: 0, z: 0 },
        preLinearVelocity: { x: 0, y: 0, z: 0 },
      };

      function resetSuspensionMetrics() {
        suspensionMetrics.maximumCompression = 0;
        suspensionMetrics.maximumSupportedWheels = 0;
        suspensionMetrics.minimumChassisClearance = Number.POSITIVE_INFINITY;
        suspensionMetrics.minimumSupportedWheels = dynamicWheels.length;
      }

      function resetCollisionMetrics() {
        collisionMetrics.contactedEntityNames.clear();
        collisionMetrics.impactFrameCount = 0;
        collisionMetrics.maximumAngularSpeedAfterImpact = 0;
        collisionMetrics.maximumApproachSpeed = 0;
        collisionMetrics.maximumImpulse = 0;
        collisionMetrics.maximumPhysicsSubsteps = 1;
        collisionMetrics.postLinearVelocity = { x: 0, y: 0, z: 0 };
        collisionMetrics.preLinearVelocity = { x: 0, y: 0, z: 0 };
      }

      function captureCameraImpact() {
        const solidContacts = collisionObserver.lastFrame?.contacts.filter(
          (contact) => collisionEntityNames.has(contact.otherEntityName),
        );

        if (!solidContacts || solidContacts.length === 0) {
          return;
        }

        const strongestContact = solidContacts.reduce((strongest, contact) =>
          contact.approachSpeed > strongest.approachSpeed ? contact : strongest,
        );

        if (calculateImpactStrength(strongestContact.approachSpeed) <= 0) {
          return;
        }

        cameraImpactId += 1;
        latestCameraImpact = selectStrongerImpact(latestCameraImpact, {
          approachSpeed: strongestContact.approachSpeed,
          id: cameraImpactId,
          normal: strongestContact.normal,
        });
      }

      function getChaseCameraSnapshot(
        supportCount = kartController.state.supportCount,
      ): ChaseCameraSnapshot {
        chaseCameraSnapshot.impact = latestCameraImpact;
        chaseCameraSnapshot.lookBehind = inputManager?.lookingBehind ?? false;
        chaseCameraSnapshot.angularVelocity.copy(
          kart.rigidbody?.angularVelocity ?? pc.Vec3.ZERO,
        );
        chaseCameraSnapshot.linearVelocity.copy(
          kart.rigidbody?.linearVelocity ?? pc.Vec3.ZERO,
        );
        chaseCameraSnapshot.position.copy(kartVisual.getPosition());
        chaseCameraSnapshot.rotation.copy(kartVisual.getRotation());
        chaseCameraSnapshot.supportCount = supportCount;
        // Course +Y on a course, the floor's own up out on the back road.
        getRaceUp(
          kartController.habitat,
          chaseCameraSnapshot.position,
          chaseCameraSnapshot.level!,
        );

        return chaseCameraSnapshot;
      }

      function captureCollisionMetrics() {
        const frame = collisionObserver.lastFrame;
        const solidContacts = frame?.contacts.filter((contact) =>
          collisionEntityNames.has(contact.otherEntityName),
        );

        if (!frame || !solidContacts || solidContacts.length === 0) {
          return;
        }

        collisionMetrics.impactFrameCount += 1;
        solidContacts.forEach((contact) => {
          collisionMetrics.contactedEntityNames.add(contact.otherEntityName);
          collisionMetrics.maximumApproachSpeed = Math.max(
            collisionMetrics.maximumApproachSpeed,
            contact.approachSpeed,
          );
          collisionMetrics.maximumImpulse = Math.max(
            collisionMetrics.maximumImpulse,
            contact.impulse,
          );
        });
        collisionMetrics.maximumAngularSpeedAfterImpact = Math.max(
          collisionMetrics.maximumAngularSpeedAfterImpact,
          Math.hypot(
            frame.postAngularVelocity.x,
            frame.postAngularVelocity.y,
            frame.postAngularVelocity.z,
          ),
        );
        collisionMetrics.preLinearVelocity = { ...frame.preLinearVelocity };
        collisionMetrics.postLinearVelocity = { ...frame.postLinearVelocity };
      }

      const wheelSpinContact: WheelSpinContact = {
        locked: false,
        longitudinalSpeed: 0,
        radius: 1,
        supported: false,
      };
      function captureWheelPresentationState(stepSeconds: number) {
        const telemetryByName = new Map(
          kartController.state.wheelTelemetry.map((wheel) => [
            wheel.name,
            wheel,
          ]),
        );

        wheelPresentations.forEach((wheel) => {
          const telemetry = telemetryByName.get(wheel.wheelName);
          wheel.previousHubY = wheel.currentHubY;
          wheel.currentHubY = telemetry?.assemblyHubY ?? initialHubY;
          // Keep the angle small so float precision holds over a long race.
          const turns = Math.floor(wheel.currentSpinAngle / (2 * Math.PI));
          wheel.previousSpinAngle =
            wheel.currentSpinAngle - turns * 2 * Math.PI;
          wheel.previousSpinRate = wheel.currentSpinRate;
          wheelSpinContact.locked = telemetry?.locked ?? false;
          wheelSpinContact.longitudinalSpeed =
            telemetry?.longitudinalSpeed ?? 0;
          wheelSpinContact.radius = wheel.radius;
          wheelSpinContact.supported = telemetry?.supported ?? false;
          wheel.currentSpinRate = getWheelSpinRate(
            wheelSpinContact,
            wheel.previousSpinRate,
            stepSeconds,
          );
          wheel.currentSpinAngle =
            wheel.previousSpinAngle + wheel.currentSpinRate * stepSeconds;
        });
      }

      const wheelSweeps: number[] = [];
      function renderWheelPresentation(
        accumulatorFraction: number,
        frameSeconds: number,
      ) {
        const shutterSeconds = getWheelShutterSeconds(frameSeconds);
        wheelPresentations.forEach((wheel) => {
          const { axleSign, spin, spinIndex } = wheel.visual;
          poseKartWheelVisual(
            wheel.visual,
            pc.math.lerp(
              wheel.previousHubY,
              wheel.currentHubY,
              accumulatorFraction,
            ),
          );
          // Rolling forward turns a wheel backward about the assembly's +X
          // (forward is -Z, up +Y).
          const angle = pc.math.lerp(
            wheel.previousSpinAngle,
            wheel.currentSpinAngle,
            accumulatorFraction,
          );
          spin.setLocalEulerAngles((-angle * 180) / Math.PI, 0, 0);
          const rate = pc.math.lerp(
            wheel.previousSpinRate,
            wheel.currentSpinRate,
            accumulatorFraction,
          );
          wheelSweeps[spinIndex] = -axleSign * rate * shutterSeconds;
        });
        kartVisualMaterials.forEach((material) =>
          setKartWheelSweeps(material, wheelSweeps),
        );
      }

      function setSceneKartDevelopmentValues(
        nextValues: Partial<KartDevelopmentValues>,
      ) {
        kartDevelopmentOverridesRef.current = {
          ...kartDevelopmentOverridesRef.current,
          ...nextValues,
        };
        activeDevelopmentValues = applyKartDevelopmentOverrides(
          INITIAL_KART_DEVELOPMENT_VALUES,
          kartDevelopmentOverridesRef.current,
        );
        activeDynamics = resolveKartDevelopmentValues(activeDevelopmentValues);
        kartController.setPhysicalProfile(activeDynamics.kart);
        kartController.setEnvironment(activeDynamics.environment);
        kartController.setTireSurfaceInteraction(
          activeDynamics.tireSurfaceInteraction,
        );
        chaseCamera.setMaximumSpeed(activeDynamics.kart.drivetrain.noLoadSpeed);
      }

      const getGamepads = () => navigator.getGamepads?.() ?? [];
      inputManager = new PlayerInputManager(window, getGamepads, (family) =>
        gameplayTelemetry.recordInputFamily(family),
      );
      inputManager.attach();
      runtime.addCleanup(() => inputManager.detach());
      const clearTouchPresentation = () => {
        touchJoystickPointerRef.current = null;
        clearTouchButtonPresentation(touchButtonElementsRef.current);
        setTouchJoystickPresentation(
          touchJoystickElementRef.current,
          touchJoystickKnobRef.current,
          0,
          0,
        );
      };

      // Physics stays frozen through the resume countdown; this loop advances
      // it on wall-clock time and hands control back at "Go".
      let resumeCountdownFrameId: number | null = null;
      let resumeCountdownTimestamp: number | null = null;
      const stopResumeCountdown = () => {
        if (resumeCountdownFrameId !== null) {
          cancelAnimationFrame(resumeCountdownFrameId);
          resumeCountdownFrameId = null;
        }
      };
      runtime.addCleanup(stopResumeCountdown);
      const runResumeCountdown = (timestamp: number) => {
        resumeCountdownFrameId = null;
        if (raceSession.snapshot.state !== "resuming") {
          return;
        }

        const elapsedSeconds =
          resumeCountdownTimestamp === null
            ? 0
            : Math.min((timestamp - resumeCountdownTimestamp) / 1000, 0.1);
        resumeCountdownTimestamp = timestamp;

        if (inputManager.sample().pauseRequested) {
          setScenePaused(true);
          clearTouchPresentation();
          setKartDynamicsOpen(false);
          playUiSound("confirm");
          setGamePaused(true);
          setDriveCursorHidden(false);
          return;
        }

        raceSession.advanceTime(elapsedSeconds);
        if (raceSession.snapshot.state !== "resuming") {
          previousRacePosition.copy(kart.getPosition());
          runtime.setPaused(false);
          publishRacePresentation();
          return;
        }

        publishRacePresentation();
        resumeCountdownFrameId = requestAnimationFrame(runResumeCountdown);
      };

      const setScenePaused = (paused: boolean) => {
        const changed = paused ? raceSession.pause() : raceSession.resume();
        if (!changed) {
          return false;
        }
        if (paused) {
          driftSmoke?.stop();
          stopResumeCountdown();
        }
        inputManager.setEnabled(false);
        // A paused race draws no camera updates: cut forward first.
        chaseCamera.lookForward();
        if (onboardShown) {
          firstPersonCamera.lookForward(chaseCameraSnapshot.up);
        }
        previousRacePosition.copy(kart.getPosition());
        const resuming = raceSession.snapshot.state === "resuming";
        runtime.setPaused(paused || resuming);
        if (!paused) {
          queueMicrotask(() => inputManager.setEnabled(true));
        }
        if (resuming) {
          lastRaceAnnouncementResult = { kind: "none" };
          resumeCountdownTimestamp = null;
          resumeCountdownFrameId = requestAnimationFrame(runResumeCountdown);
        }
        publishRacePresentation();
        return changed;
      };

      const pauseForInterruption = () => {
        inputManager.clear();
        clearTouchPresentation();
        if (!setScenePaused(true)) {
          return false;
        }
        gameplayTelemetry.recordAutomaticPause();
        setKartDynamicsOpen(false);
        setGamePaused(true);
        setDriveCursorHidden(false);
        publishRacePresentation();
        return true;
      };

      runtime.listen(window, "blur", pauseForInterruption);
      runtime.listen(document, "visibilitychange", () => {
        if (!document.hidden) {
          return;
        }
        pauseForInterruption();
        gameplayTelemetry.flushRuntimeHealth();
      });
      runtime.listen(window, "resize", () => runtime.resizeCanvas());
      runtime.listen(window, "orientationchange", () => runtime.resizeCanvas());

      // Set once the race has reported ready: until then the page is still
      // loading, behind its loading screen.
      let sceneReady = false;
      // Another page has opened the back road's gate, or an opponent is out on
      // the river road: the road is to start.
      let backRoadDue = false;
      const failGraphicsRuntime = (failureCode: GameplayRunFailureCode) => {
        if (contextRestoreTimeoutId !== null) {
          window.clearTimeout(contextRestoreTimeoutId);
          contextRestoreTimeoutId = null;
        }
        gameplayTelemetry.fail(
          sceneReady ? "runtime_failed" : "load_failed",
          failureCode,
        );
        runtime.destroy();
        activeRuntime = null;
        sceneApiRef.current = null;
        setSceneFailureCode(failureCode);
        setSceneStatus("failed");
        setGamePaused(false);
        setDriveCursorHidden(false);
      };

      runtime.listen<WebGLContextEvent>(
        activeCanvas,
        "webglcontextlost",
        () => {
          pauseForInterruption();
          runtime.setRenderingSuspended(true);
          // A race still loading stays behind its loading screen.
          if (sceneReady) setSceneStatus("context_lost");
          setDriveCursorHidden(false);
          contextRestoreTimeoutId = window.setTimeout(
            () => failGraphicsRuntime("webgl_context_lost"),
            sceneTestControl?.contextRestoreTimeoutMs ?? 10_000,
          );
        },
      );
      runtime.listen<WebGLContextEvent>(
        activeCanvas,
        "webglcontextrestored",
        () => {
          if (contextRestoreTimeoutId !== null) {
            window.clearTimeout(contextRestoreTimeoutId);
            contextRestoreTimeoutId = null;
          }
          try {
            runtime.restoreRendering();
            if (sceneReady) setSceneStatus("ready");
          } catch {
            failGraphicsRuntime("webgl_context_restore_failed");
          }
        },
      );
      runtime.addCleanup(() => {
        if (contextRestoreTimeoutId !== null) {
          window.clearTimeout(contextRestoreTimeoutId);
          contextRestoreTimeoutId = null;
        }
      });

      sceneApiRef.current = {
        clearInput: () => inputManager.clear(),
        pressTouchButton: (pointerId, action) =>
          inputManager.pressTouchButton(pointerId, action),
        releaseTouch: (pointerId) => inputManager.releaseTouch(pointerId),
        requestKartTapRighting,
        requestTouchReset: () => inputManager.requestTouchReset(),
        hideGhost: () => ghostVisual?.update(null, 0),
        // A free drive has no ghost.
        showGhost: () =>
          raceSession.isFreeDrive
            ? undefined
            : ghostVisual?.update(
                ghostPlayback?.sample(lastGhostTimeMicroseconds, ghostPose) ??
                  null,
                0,
                ghostFaded,
              ),
        restartRace: () => {
          // A restart from the pause menu leaves its run unfinished.
          const abandoned = raceSession.snapshot.state !== "finished";
          if (!raceSession.restart()) {
            return false;
          }
          if (abandoned) gameplayTelemetry.exit();

          const nextGhost = nextGhostRef.current;
          if (nextGhost && nextGhost.boardGhost !== undefined) {
            // The best chosen in the pause menu, unless a run just finished
            // faster than it, which is raced as a faster run always is.
            nextGhostRef.current = null;
            setNextGhostChoice(null);
            const { courseId, courseRevision } = raceIdentityRef.current;
            const chosen = boardGhostOrDeviceBest(
              nextGhost.boardGhost,
              courseId,
              courseRevision,
            );
            installRaceGhost(
              pendingGhost &&
                pendingGhost.timeMicroseconds <
                  (chosen.ghost?.timeMicroseconds ?? Infinity)
                ? { fromDevice: true, ghost: pendingGhost, kind: "own_best" }
                : chosen,
            );
            pendingGhost = null;
            // The racer chosen again shows, whatever the saved setting;
            // anything else follows it, and the menu shows it again.
            const racerRunning = isRacerGhostKind(activeGhostKind);
            if (!racerRunning) setRacerChosen(false);
            const on = racerRunning || readGhostSetting() !== "off";
            ghostOnRef.current = on;
            setGhostOn(on);
          } else if (pendingGhost) {
            installGhost(pendingGhost);
            pendingGhost = null;
            // A beaten racer's ghost made way for your own best, which
            // follows your Ghost setting again, and the menu shows it.
            if (activeGhostKind !== "own_best" && readGhostSetting() === "off") {
              ghostOnRef.current = false;
              setGhostOn(false);
            }
            if (isRacerGhostKind(activeGhostKind)) setRacerChosen(false);
            activeGhostKind = "own_best";
          }
          setRunningGhostKind(activeGhostKind);
          gameplayTelemetry.start(raceIdentityRef.current, {
            ghost: activeGhost && ghostOnRef.current ? activeGhostKind : "none",
            raceAgain: !abandoned,
          });
          if (submitsRuns) {
            runTicketRef.current = requestRunTicket(raceIdentityRef.current);
          }
          runNumberRef.current += 1;
          setRunStanding(null);
          setCopyNote(null);
          gameplayTelemetry.markRuntimeLoaded();
          ghostRecorder.reset();
          riverReturn.clear();
          freeDriveMarker = null;
          raceStartReported = false;
          lastRaceProgressionResult = { kind: "none" };
          lastRaceAnnouncementResult = { kind: "none" };
          // Every race starts with its doors shut; a kart's own reset leaves
          // them as they are.
          courseDoors?.reset();
          roomDoorsOpen.clear();
          // Loose things too go back where they were authored.
          courseLoose?.reset();
          resetKart();
          runtime.setPaused(false);
          setGamePaused(false);
          inputManager.setEnabled(true);
          previousRacePosition.copy(kart.getPosition());
          publishRacePresentation();
          return true;
        },
        setKartDevelopmentValues: (nextValues) =>
          setSceneKartDevelopmentValues(nextValues),
        setTouchJoystick: (pointerId, x, y) =>
          inputManager.setTouchJoystick(pointerId, x, y),
        setPaused: (paused) => {
          setScenePaused(paused);
        },
      };

      const getCollisionDebugState = () => {
        const firstObstacle = collisionObstacles[0];
        const obstacleA = collisionObstacles.find(
          (obstacle) => obstacle.id === "obstacle-barrel-a",
        );
        const obstacleAEntity = obstacleEntities.get("obstacle-barrel-a");
        const ground = courseEntities.get("ground");
        const sun = lightingEntities.get(ENCLOSURE_SUN_ID);
        const startFinishLine = courseEntities.get("start-finish-line");

        return {
          backRoad: backRoad
            ? {
                built: backRoad.built,
                drawn: backRoad.drawn,
                exposure: app.scene.exposure,
                hidden: backRoad.hidden,
                lampLights: backRoad.lampLights,
                riverReturn: { due: riverReturn.due, holding: riverReturn.holding },
                meshTimings: [...backRoad.meshTimings],
                slices: backRoad.timings.length,
                started: backRoad.started,
                timingKinds: [...backRoad.timingKinds],
                timings: [...backRoad.timings],
              }
            : null,
          barrelCollisionAxis: obstacleAEntity?.collision?.axis ?? null,
          barrelCollisionHeight: obstacleAEntity?.collision?.height ?? null,
          barrelCollisionRadius: obstacleAEntity?.collision?.radius ?? null,
          barrelMaterialMapped:
            obstacleAEntity?.model?.meshInstances?.[0]?.material ===
            obstacleBarrelMaterial,
          barrelPhysicsFriction: obstacleAEntity?.rigidbody?.friction ?? null,
          barrelPhysicsGroup: obstacleAEntity?.rigidbody?.group ?? null,
          barrelPhysicsMask: obstacleAEntity?.rigidbody?.mask ?? null,
          barrelPhysicsRestitution:
            obstacleAEntity?.rigidbody?.restitution ?? null,
          courseDoors: courseDoors?.describe() ?? [],
          courseLoose:
            courseLoose?.ids().map((id, index) => ({
              id,
              ...courseLoose.getPose(id)!,
              role: courseLoose.role(index),
              state: courseLoose.state(index),
            })) ?? [],
          courseEntityCount: courseEntities.size,
          coursePark: {
            colliders: trees.root.children.filter((child) =>
              /^park-.*-collision-\d+$/.test(child.name),
            ).length,
            draws: trees.root.children.filter((child) =>
              child.name.startsWith("course-park-"),
            ).length,
          },
          directionalLightCount: lightingEntities.size,
          groundCollisionHalfExtentX: ground?.collision?.halfExtents?.x ?? null,
          groundCollisionOffsetY: ground?.collision?.linearOffset?.y ?? null,
          groundCollisionShape: ground?.collision?.type ?? null,
          groundIsDrivable: ground?.tags.has("drivable-surface") ?? false,
          sunCastsShadows: sun?.light?.castShadows ?? null,
          // The light the engine renders, linearised as it does: intensities
          // below 1 apply before linearising, others after.
          sunLinearColor: sun?.light
            ? (() => {
                const { color, intensity } = sun.light;
                const linear = (channel: number) =>
                  intensity >= 1
                    ? channel ** 2.2 * intensity
                    : (channel * intensity) ** 2.2;
                return {
                  b: linear(color.b),
                  g: linear(color.g),
                  r: linear(color.r),
                };
              })()
            : null,
          // A directional light shines down its -Y, so +Y points at the sun.
          sunDirection: sun
            ? { x: sun.up.x, y: sun.up.y, z: sun.up.z }
            : null,
          sunShadowResolution: sun?.light?.shadowResolution ?? null,
          obstacleAInteractionRadius: obstacleA?.radius ?? null,
          obstacleAX: obstacleA ? toFixedStep(obstacleA.x) : null,
          obstacleBlocksKart: firstObstacle
            ? collidesWithObstacle(
                new pc.Vec3(firstObstacle.x, 0, firstObstacle.z),
              )
            : false,
          obstacleCount: collisionObstacles.length,
          rampCount: rampEntities.length,
          startClear: !collidesWithObstacle(currentStartPosition),
          startLineHasCollision: Boolean(startFinishLine?.collision),
          startLineHasRigidBody: Boolean(startFinishLine?.rigidbody),
          startLineVisualCenterY: startFinishLine?.getPosition().y ?? null,
          startLineVisualThickness: startFinishLine?.getLocalScale().y ?? null,
        };
      };

      const getKartDebugState = () => {
        const kartPosition = kart.getPosition();
        const kartRotation = kartAssemblyFrame.getEulerAngles();
        const kartOrientation = kartAssemblyFrame.getRotation();
        const angularVelocity = kart.rigidbody?.angularVelocity ?? pc.Vec3.ZERO;
        const linearVelocity = kart.rigidbody?.linearVelocity ?? pc.Vec3.ZERO;
        const angularSpeed = angularVelocity.length();
        const supportCount = kartController.state.supportCount;
        const maximumLateralSpeed = Math.max(
          0,
          ...kartController.state.wheelTelemetry.map((wheel) =>
            Math.abs(wheel.lateralSpeed),
          ),
        );
        const maximumSlipAngle = Math.max(
          0,
          ...kartController.state.wheelTelemetry.map(
            (wheel) => wheel.slipAngle,
          ),
        );
        const maximumTireForceUtilization = Math.max(
          0,
          ...kartController.state.wheelTelemetry.map(
            (wheel) => wheel.tireForceUtilization,
          ),
        );

        return {
          actualTurnRadius:
            kartController.state.actualTurnRadius === null
              ? null
              : toFixedStep(kartController.state.actualTurnRadius),
          angularSpeed: toFixedStep(angularSpeed),
          angularVelocity: {
            x: toFixedStep(angularVelocity.x),
            y: toFixedStep(angularVelocity.y),
            z: toFixedStep(angularVelocity.z),
          },
          chassisClearance: Number(
            (kartVisual.getPosition().y + KART_CLEARANCE_DATUM_HEIGHT).toFixed(
              4,
            ),
          ),
          driftSmokeLevels: driftSmoke?.levelsByWheel ?? {},
          forward: {
            x: toFixedStep(kartAssemblyFrame.forward.x),
            y: toFixedStep(kartAssemblyFrame.forward.y),
            z: toFixedStep(kartAssemblyFrame.forward.z),
          },
          geometricTurnRadius:
            kartController.state.geometricTurnRadius === null
              ? null
              : toFixedStep(kartController.state.geometricTurnRadius),
          isOverGround: supportCount !== 0,
          linearVelocity: {
            x: toFixedStep(linearVelocity.x),
            y: toFixedStep(linearVelocity.y),
            z: toFixedStep(linearVelocity.z),
          },
          maximumLateralSpeed: toFixedStep(maximumLateralSpeed),
          maximumSteerAngle: toFixedStep(
            kartController.state.maximumSteerAngle,
          ),
          maximumSlipAngle: toFixedStep(maximumSlipAngle),
          maximumTireForceUtilization: toFixedStep(maximumTireForceUtilization),
          maxForwardSpeed: toFixedStep(
            activeDynamics.kart.drivetrain.noLoadSpeed,
          ),
          manualRightingCooldownSeconds: toFixedStep(
            manualRightingCooldownSeconds,
          ),
          manualRightingCount,
          // Euler angles lose meaning near 90° yaw; compare orientations here.
          rotation: {
            w: Number(kartOrientation.w.toFixed(6)),
            x: Number(kartOrientation.x.toFixed(6)),
            y: Number(kartOrientation.y.toFixed(6)),
            z: Number(kartOrientation.z.toFixed(6)),
          },
          rotationX: toFixedStep(kartRotation.x),
          rotationY: toFixedStep(kartRotation.y),
          rotationZ: toFixedStep(kartRotation.z),
          speed: toFixedStep(kartController.state.speed),
          steerAngle: toFixedStep(kartController.state.steerAngle),
          driftSmokeWheelNames: driftSmoke?.activeWheelNames ?? [],
          supportCount,
          supportEntityNames: [...kartController.state.supportEntityNames],
          supportedWheelNames: [...kartController.state.supportedWheelNames],
          saturatedTireCount: kartController.state.wheelTelemetry.filter(
            (wheel) => wheel.tireForceUtilization >= 0.995,
          ).length,
          developmentValueMetadata: KART_DEVELOPMENT_VALUE_METADATA,
          developmentValues: { ...activeDevelopmentValues },
          localGravity: toFixedStep(kartController.state.localGravity),
          up: {
            x: toFixedStep(kartAssemblyFrame.up.x),
            y: toFixedStep(kartAssemblyFrame.up.y),
            z: toFixedStep(kartAssemblyFrame.up.z),
          },
          verticalVelocity: toFixedStep(kartController.state.verticalVelocity),
          wheelHubYs: Object.fromEntries(
            kartController.state.wheelTelemetry.map((wheel) => [
              wheel.name,
              toFixedStep(wheel.assemblyHubY),
            ]),
          ),
          wheelContactNormals: Object.fromEntries(
            kartController.state.wheelTelemetry.map((wheel) => [
              wheel.name,
              wheel.contactNormal
                ? {
                    x: toFixedStep(wheel.contactNormal.x),
                    y: toFixedStep(wheel.contactNormal.y),
                    z: toFixedStep(wheel.contactNormal.z),
                  }
                : null,
            ]),
          ),
          wheelSurfaceMaterials: Object.fromEntries(
            kartController.state.wheelTelemetry.map((wheel) => [wheel.name, wheel.surfaceMaterial]),
          ),
          wheelLateralForces: Object.fromEntries(
            kartController.state.wheelTelemetry.map((wheel) => [
              wheel.name,
              toFixedStep(wheel.appliedLateralTireForce),
            ]),
          ),
          wheelLateralScrubPowers: Object.fromEntries(
            kartController.state.wheelTelemetry.map((wheel) => [
              wheel.name,
              toFixedStep(getLateralScrubPower(wheel)),
            ]),
          ),
          wheelSlipAngles: Object.fromEntries(
            kartController.state.wheelTelemetry.map((wheel) => [
              wheel.name,
              toFixedStep(wheel.slipAngle),
            ]),
          ),
          wheelSteerAngles: Object.fromEntries(
            kartController.state.wheelTelemetry.map((wheel) => [
              wheel.name,
              toFixedStep(wheel.steerAngle),
            ]),
          ),
          wheelLoads: Object.fromEntries(
            kartController.state.wheelTelemetry.map((wheel) => [
              wheel.name,
              toFixedStep(wheel.suspensionLoad),
            ]),
          ),
          wheelSweepFractions: Object.fromEntries(
            kartController.state.wheelTelemetry.map((wheel) => [
              wheel.name,
              wheel.sweepFraction === null
                ? null
                : toFixedStep(wheel.sweepFraction),
            ]),
          ),
          wheelTireForceUtilizations: Object.fromEntries(
            kartController.state.wheelTelemetry.map((wheel) => [
              wheel.name,
              toFixedStep(wheel.tireForceUtilization),
            ]),
          ),
          yawRate: toFixedStep(kartController.state.yawRate),
          x: toFixedStep(kartPosition.x),
          y: toFixedStep(kartPosition.y),
          z: toFixedStep(kartPosition.z),
        };
      };

      const getCollisionResponseDebugState = () => {
        const ccdConfiguration = getRigidBodyCcdConfiguration(kart);

        return {
          ccdMotionThreshold: ccdConfiguration
            ? toFixedStep(ccdConfiguration.motionThreshold)
            : null,
          ccdSweptSphereRadius: ccdConfiguration
            ? toFixedStep(ccdConfiguration.sweptSphereRadius)
            : null,
          contactedEntityNames: [...collisionMetrics.contactedEntityNames],
          impactFrameCount: collisionMetrics.impactFrameCount,
          maximumAngularSpeedAfterImpact: toFixedStep(
            collisionMetrics.maximumAngularSpeedAfterImpact,
          ),
          maximumApproachSpeed: toFixedStep(
            collisionMetrics.maximumApproachSpeed,
          ),
          maximumImpulse: toFixedStep(collisionMetrics.maximumImpulse),
          maximumPhysicsSubsteps: collisionMetrics.maximumPhysicsSubsteps,
          postLinearVelocity: {
            x: toFixedStep(collisionMetrics.postLinearVelocity.x),
            y: toFixedStep(collisionMetrics.postLinearVelocity.y),
            z: toFixedStep(collisionMetrics.postLinearVelocity.z),
          },
          preLinearVelocity: {
            x: toFixedStep(collisionMetrics.preLinearVelocity.x),
            y: toFixedStep(collisionMetrics.preLinearVelocity.y),
            z: toFixedStep(collisionMetrics.preLinearVelocity.z),
          },
        };
      };

      const getPresentationDebugState = () => {
        const physicsPosition = kart.getPosition();
        const visualPosition = kartVisual.getPosition();
        const cameraTrackedPosition = chaseCamera.getTrackedPosition();

        return {
          cameraTrackedPosition: {
            x: toFixedStep(cameraTrackedPosition.x),
            y: toFixedStep(cameraTrackedPosition.y),
            z: toFixedStep(cameraTrackedPosition.z),
          },
          physicsPosition: {
            x: toFixedStep(physicsPosition.x),
            y: toFixedStep(physicsPosition.y),
            z: toFixedStep(physicsPosition.z),
          },
          visualPosition: {
            x: toFixedStep(visualPosition.x),
            y: toFixedStep(visualPosition.y),
            z: toFixedStep(visualPosition.z),
          },
        };
      };

      const getSuspensionDebugState = () => ({
        maximumCompression: toFixedStep(suspensionMetrics.maximumCompression),
        maximumSupportedWheels: suspensionMetrics.maximumSupportedWheels,
        minimumChassisClearance: Number.isFinite(
          suspensionMetrics.minimumChassisClearance,
        )
          ? Number(suspensionMetrics.minimumChassisClearance.toFixed(4))
          : 0,
        minimumSupportedWheels: suspensionMetrics.minimumSupportedWheels,
      });

      const setKartDebugPose = (pose: {
        angularVelocity?: Position3;
        ccdEnabled?: boolean;
        linearVelocity?: Position3;
        position: Position3;
        rotation: Position3;
      }) => {
        kart.rigidbody?.teleport(
          new pc.Vec3(pose.position.x, pose.position.y, pose.position.z),
          getKartPhysicsRotation(
            new pc.Quat().setFromEulerAngles(
              pose.rotation.x,
              pose.rotation.y,
              pose.rotation.z,
            ),
            KART_PRINCIPAL_TO_ASSEMBLY_ROTATION,
          ),
        );
        kartController.reset();
        manualRightingCapturePending = false;
        manualRightingSettling = false;
        manualRightingSettlingRemainingSeconds = 0;
        driftSmoke?.stop();
        resetSuspensionMetrics();
        resetCollisionMetrics();
        latestCameraImpact = null;

        configureRigidBodyCcd(kart, {
          ...KART_CCD_CONFIGURATION,
          motionThreshold:
            pose.ccdEnabled === false
              ? 0
              : KART_CCD_CONFIGURATION.motionThreshold,
        });

        if (kart.rigidbody && pose.linearVelocity) {
          kart.rigidbody.linearVelocity = new pc.Vec3(
            pose.linearVelocity.x,
            pose.linearVelocity.y,
            pose.linearVelocity.z,
          );
        }

        if (kart.rigidbody && pose.angularVelocity) {
          kart.rigidbody.angularVelocity = new pc.Vec3(
            pose.angularVelocity.x,
            pose.angularVelocity.y,
            pose.angularVelocity.z,
          );
        }

        snapKartPresentationState();
        previousRacePosition.copy(kart.getPosition());
        riverReturn.clear();
        snapCameras(
          getChaseCameraSnapshot(
            pose.position.y > KART_ROOT_HEIGHT + scaleReferenceKartLength(0.5)
              ? 0
              : dynamicWheels.length,
          ),
        );
        // A paused frame runs no render listeners: the back road's meadow and hiding follow the pose here.
        // Set down on the river road, it finds the ground about it there at once.
        if (sceneReady) backRoad?.settle(kart.getPosition());
        setDownAtPipe();
        if (backRoad?.started) backRoad.frame(kartVisual.getPosition(), kartVisual.forward, camera.getPosition(), performance.now() / 1000);
      };

      const setKartDebugAngularVelocity = (angularVelocity: Position3) => {
        if (kart.rigidbody) {
          kart.rigidbody.angularVelocity = new pc.Vec3(
            angularVelocity.x,
            angularVelocity.y,
            angularVelocity.z,
          );
        }
      };

      const setRaceDebugMovement = (
        previousPosition: Position3,
        currentPosition: Position3,
        preserveMotion = false,
      ) => {
        previousRacePosition.set(
          previousPosition.x,
          previousPosition.y,
          previousPosition.z,
        );
        kart.rigidbody?.teleport(
          new pc.Vec3(currentPosition.x, currentPosition.y, currentPosition.z),
          kart.getRotation(),
        );
        if (kart.rigidbody && !preserveMotion) {
          kart.rigidbody.linearVelocity = new pc.Vec3();
          kart.rigidbody.angularVelocity = new pc.Vec3();
          kart.rigidbody.activate();
        }
        if (!preserveMotion) {
          kartController.reset();
          driftSmoke?.stop();
        }
        snapKartPresentationState();
      };

      const getKartScreenPoint = () => {
        if (!camera.camera) {
          return null;
        }
        const rect = activeCanvas.getBoundingClientRect();
        const screenPosition = camera.camera.worldToScreen(
          kartVisual.getPosition(),
        );
        return {
          x: screenPosition.x / (activeCanvas.width / rect.width),
          y: screenPosition.y / (activeCanvas.height / rect.height),
        };
      };

      function getRenderedColor(
        entity: pc.Entity | undefined,
      ): Position3 | null {
        const hex = entity ? getRenderedKartColor(entity) : null;
        if (!hex) return null;
        const color = new pc.Color().fromString(hex);
        return { x: color.r, y: color.g, z: color.b };
      }

      const getKartVisualDebugState = () => {
        const [primitive] = kartRuntime.document.primitiveInstances;
        const component = kartRuntime.document.componentInstances.find(
          (instance) => {
            const definition = getApprovedKartComponent(instance.definition);
            return (
              definition &&
              definition.category !== "suspension" &&
              definition.category !== "wheel-tire"
            );
          },
        );
        return {
          primitive: getRenderedColor(
            primitive ? kartInstanceRoots.get(primitive.id) : undefined,
          ),
          component: getRenderedColor(
            component ? kartInstanceRoots.get(component.id) : undefined,
          ),
        };
      };

      const detachSceneTestAdapter = ENABLE_SCENE_TEST_HOOKS
        ? attachSceneTestAdapter(activeCanvas, {
            getAudioDebugState: () => raceAudio?.getDebugState() ?? null,
            getCameraDebugState: () => {
              const shown = camera.getPosition();
              return {
                ...chaseCamera.getDiagnostics(),
                firstPerson: onboardShown,
                nearClip: camera.camera!.nearClip,
                shownPosition: { x: shown.x, y: shown.y, z: shown.z },
              };
            },
            getCollisionDebugState,
            getCollisionResponseDebugState,
            getKartDebugState,
            getKartLightingDebugState: () => {
              if (!interiorAtlas || !isUnderRoof || !habitatAtlas) return null;
              const atlases = {
                habitat: habitatAtlas,
                interior: interiorAtlas,
              };
              return {
                batched: describeKartLighting(
                  getBatchMeshInstances(app, kartBatchGroup.id),
                  atlases,
                ),
                original: describeKartLighting(
                  kartVisual
                    .find((node) => Boolean((node as pc.Entity).render))
                    .flatMap(
                      (node) => (node as pc.Entity).render!.meshInstances,
                    ),
                  atlases,
                ),
              };
            },
            getKartScreenPoint,
            getKartVisualDebugState,
            getPresentationDebugState,
            getGhostDebugState: () => ({
              // A ghost shown before the first frame once doubled every
              // batch (withoutFirstBatch, playcanvas-application.ts).
              batchedTwice: countPartsBatchedTwice(app, [
                courseBatch.id,
                kartBatchGroup.id,
              ]),
              finishMicroseconds: ghostPlayback?.finishMicroseconds ?? null,
              visible: ghostVisual?.visible() ?? false,
            }),
            getGhostRecording: () =>
              finishedGhostTrace
                ? ghostTraceToBase64(encodeGhostTrace(finishedGhostTrace))
                : null,
            getRaceDebugState: () => ({
              ...raceSession.snapshot,
              lastProgressionResult: lastRaceProgressionResult,
              ...(pageContacts && {
                roomContacts: {
                  ...pageContacts.stats,
                  ownSeeThrough: pageContacts.ownSeeThrough,
                },
              }),
            }),
            getSuspensionDebugState,
            rebuildKartBatches: () => {
              const before = new Set(
                getBatchMeshInstances(app, kartBatchGroup.id),
              );
              app.batcher.generate([kartBatchGroup.id]);
              return getBatchMeshInstances(app, kartBatchGroup.id).every(
                (meshInstance) => !before.has(meshInstance),
              );
            },
            requestRaceRecovery,
            resetKart,
            setCourseObjectDebugTransform,
            setKartDebugAngularVelocity,
            setKartDebugPose,
            setKartDevelopmentValues: setSceneKartDevelopmentValues,
            setRaceDebugMovement,
            setSimulationPaused: (paused) => runtime.setPaused(paused),
            setRenderingSuspended: (suspended) =>
              runtime.setRenderingSuspended(suspended),
            setStartPosition: setSceneStartPosition,
            stepSimulation: (steps) => runtime.stepFixed(steps),
            stepSimulationWithKartSamples: (steps) =>
              runtime.stepFixed(steps, getKartDebugState),
          })
        : () => undefined;
      runtime.addCleanup(detachSceneTestAdapter);

      snapCameras(getChaseCameraSnapshot(dynamicWheels.length));

      let latestRequestedDrivingInput =
        inputManager.sampleDrivingInput().driving;
      let latestDrivingInput = latestRequestedDrivingInput;
      let pauseAfterFixedStep = false;
      let raceFinishedThisFrame = false;

      const kartCollisionReach = Math.max(
        ...KART_MANUAL_RIGHTING_GEOMETRY.hullPoints.map((point) =>
          Math.hypot(point.x, point.y, point.z),
        ),
      );
      runtime.setPhysicsSubsteps((stepSeconds) => {
        const body = kart.rigidbody;
        const substeps = body
          ? selectKartPhysicsSubsteps({
              angularSpeed: body.angularVelocity.length(),
              linearSpeed: body.linearVelocity.length(),
              reach: kartCollisionReach,
              stepSeconds,
            })
          : 1;
        collisionMetrics.maximumPhysicsSubsteps = Math.max(
          collisionMetrics.maximumPhysicsSubsteps,
          substeps,
        );
        courseDoors?.setSubstepSeconds(stepSeconds / substeps);
        return substeps;
      });

      // Each step, before physics, this kart answers its touches with the
      // room's opponents at once, and takes the push of a room record of
      // one it missed. A push changes only velocity and spin, so the step's
      // own contacts with the course still hold.
      const contactRotation = new pc.Quat();
      // The slowest step's contacts, for `?perf=1`.
      let contactStepMaxMs = 0;
      // When the last step ran: a long pause between (a pause, or a hitch)
      // left this kart silent to every other page, so it passes through
      // until clear, as they and the room treat it.
      let lastContactStepAt: number | null = null;
      const stepKartContacts = (dt: number) => {
        kartTouches.length = 0;
        const steppedAt = performance.now();
        if (
          lastContactStepAt !== null &&
          steppedAt - lastContactStepAt > ROOM_CONTACT.lateUs / 1_000
        ) {
          kartGhostPending = true;
        }
        lastContactStepAt = steppedAt;
        const body = kart.rigidbody;
        if (!ROOM || !pageContacts || !body) return;
        const lifecycle = raceSession.lifecycleState;
        if (
          lifecycle !== "racing" &&
          lifecycle !== "recovering" &&
          lifecycle !== "finished"
        ) {
          return;
        }
        // The race clock has already moved on to this step's end.
        const atUs = raceSession.raceMicroseconds - Math.round(dt * 1_000_000);
        const reset = kartGhostPending || lifecycle === "recovering";
        kartGhostPending = false;
        const position = kart.getPosition();
        contactRotation.mul2(
          kart.getRotation(),
          KART_ASSEMBLY_TO_PRINCIPAL_ROTATION,
        );
        const { linearVelocity: velocity, angularVelocity: spin } = body;
        const startedAt = performance.now();
        const opponents = opponentVisuals.flatMap(({ id, contact }) => {
          const estimate = ROOM.opponentEstimate(id);
          return estimate ? [{ id, shape: contact, estimate }] : [];
        });
        const { impulse, turn, touches } = pageContacts.step({
          atUs,
          stepSeconds: dt,
          body: {
            position: { x: position.x, y: position.y, z: position.z },
            rotation: {
              x: contactRotation.x,
              y: contactRotation.y,
              z: contactRotation.z,
              w: contactRotation.w,
            },
            velocity: { x: velocity.x, y: velocity.y, z: velocity.z },
            spin: { x: spin.x, y: spin.y, z: spin.z },
          },
          out: isOwnKartOutOfTouch(lifecycle, ROOM.outOfTouch(), riverReturn.holding),
          reset,
          opponents,
        });
        contactStepMaxMs = Math.max(
          contactStepMaxMs,
          performance.now() - startedAt,
        );
        for (const record of ROOM.takeContacts()) {
          const push = pageContacts.fill(
            record,
            atUs,
            opponents.find(({ id }) => id === record.with),
          );
          if (!push) continue;
          impulse.x += push.impulse.x;
          impulse.y += push.impulse.y;
          impulse.z += push.impulse.z;
          turn.x += push.turn.x;
          turn.y += push.turn.y;
          turn.z += push.turn.z;
          touches.push({ id: record.with, closingSpeed: push.closingSpeed });
        }
        if (touches.length === 0) return;
        body.applyImpulse(impulse.x, impulse.y, impulse.z);
        body.applyTorqueImpulse(turn.x, turn.y, turn.z);
        kartTouches.push(...touches);
      };

      // In a room, loose things are shared (page-things.ts): this page moves
      // the ones its kart touches and reports them on its states; a rival's
      // are placed each step from its reports, as late as its kart is drawn;
      // and each rival drawn here is a solid box that this page's own moving
      // things bounce off. A thing's number is its place among the course's
      // loose objects, in the document's order, as the room's course has it.
      const roomThings = ROOM && courseLoose ? ROOM.things : null;
      const looseIds = courseLoose?.ids() ?? [];
      const thingIds = roomThings
        ? COURSE_DOCUMENT.objects.flatMap((object) =>
            object.loose ? [object.id] : [],
          )
        : [];
      // A number's body, by its index among the bodies (-1: none), and back.
      const thingIndex = thingIds.map((id) => looseIds.indexOf(id));
      const looseNumbers = looseIds.map((id) => thingIds.indexOf(id));
      // The book's change each thing last had applied, and the book's.
      const thingApplied = thingIds.map(() => 0);
      let thingsVersion = -1;
      // Rivals' things just theirs, to ease onto their first placing.
      const thingsEasing = new Set<number>();
      // Each rival's thing's velocity as placed, to tell a touch after the step.
      const thingPlacedVelocity = new Float64Array(3 * thingIds.length);
      const thingMotion: PageThingMotion = {
        p: [0, 0, 0],
        q: [0, 0, 0, 1],
        v: [0, 0, 0],
        w: [0, 0, 0],
      };
      const thingPose = {
        position: { x: 0, y: 0, z: 0 },
        rotation: { w: 1, x: 0, y: 0, z: 0 },
      };
      const thingVelocity = { x: 0, y: 0, z: 0 };
      const thingSpin = { x: 0, y: 0, z: 0 };
      const rivalBoxes = roomThings
        ? opponentVisuals.map(({ contact }) =>
            courseLoose!.addRivalBox(
              contact.halfExtents,
              DEFAULT_KART_COLLISION_CONSTRUCTION.bodyContactMaterial,
            ),
          )
        : [];
      runtime.addCleanup(() => {
        for (const box of rivalBoxes) box.destroy();
      });
      const wirePose = ({ p, q }: { p: number[]; q: number[] }) => ({
        position: { x: p[0]!, y: p[1]!, z: p[2]! },
        rotation: { x: q[0]!, y: q[1]!, z: q[2]!, w: q[3]! },
      });
      const wireVector = (value: number[]) => ({
        x: value[0]!,
        y: value[1]!,
        z: value[2]!,
      });
      // Each change in the book, once: whose each thing is, and where a
      // record or a rest put it. A room's race mounts its own canvas, which
      // starts by applying whatever the book already holds.
      const applyRoomThings = () => {
        if (!roomThings || roomThings.version === thingsVersion) return;
        thingsVersion = roomThings.version;
        for (const [i, thing] of roomThings.all()) {
          const id = thingIds[i];
          if (!id || thingIndex[i]! < 0 || thingApplied[i] === thing.change) {
            continue;
          }
          thingApplied[i] = thing.change;
          courseLoose!.setRole(id, thing.role);
          const { pose } = thing;
          if (thing.role === "theirs") {
            thingsEasing.add(i);
          } else if (thing.role === "rest") {
            const at = pose ? wirePose(pose) : courseLoose!.authored(id)!;
            courseLoose!.setPose(id, at, undefined, undefined, true);
          } else if (pose?.v && pose.w) {
            courseLoose!.setPose(
              id,
              wirePose(pose),
              wireVector(pose.v),
              wireVector(pose.w),
              true,
            );
          }
        }
      };
      // Before each step: every rival's thing where its owner is drawn
      // (or, its owner not drawn, its newest report), and every rival's box.
      const stepRoomThings = () => {
        if (!roomThings || !courseLoose) return;
        applyRoomThings();
        if (roomThings.theirs.size > 0) {
          for (const i of roomThings.theirs) {
            const id = thingIds[i];
            if (!id || thingIndex[i]! < 0) continue;
            const owner = roomThings.get(i)!.by!;
            const shown = ROOM!.opponentEstimate(owner)?.shownUs ?? null;
            const sampled = roomThings.sample(i, shown, thingMotion);
            if (sampled === "rest") continue;
            if (sampled === "hold") {
              // Before its first report it stays where it is, still.
              thingVelocity.x = thingVelocity.y = thingVelocity.z = 0;
              thingSpin.x = thingSpin.y = thingSpin.z = 0;
              courseLoose.setPose(
                id,
                courseLoose.getPose(id)!,
                thingVelocity,
                thingSpin,
              );
            } else {
              const { p, q, v, w } = thingMotion;
              thingPose.position.x = p[0];
              thingPose.position.y = p[1];
              thingPose.position.z = p[2];
              thingPose.rotation.x = q[0];
              thingPose.rotation.y = q[1];
              thingPose.rotation.z = q[2];
              thingPose.rotation.w = q[3];
              thingVelocity.x = v[0];
              thingVelocity.y = v[1];
              thingVelocity.z = v[2];
              thingSpin.x = w[0];
              thingSpin.y = w[1];
              thingSpin.z = w[2];
              courseLoose.setPose(
                id,
                thingPose,
                thingVelocity,
                thingSpin,
                thingsEasing.delete(i),
              );
            }
            thingPlacedVelocity[3 * i] = thingVelocity.x;
            thingPlacedVelocity[3 * i + 1] = thingVelocity.y;
            thingPlacedVelocity[3 * i + 2] = thingVelocity.z;
          }
          // Rests the samples reached.
          applyRoomThings();
        }
        for (let index = 0; index < rivalBoxes.length; index += 1) {
          const { drawn, heard } = opponentVisuals[index]!;
          const box = rivalBoxes[index]!;
          if (!drawn.shown) {
            box.remove();
          } else if (drawn.fresh) {
            drawn.fresh = false;
            box.place(drawn.position, drawn.rotation, heard.velocity);
          }
        }
      };
      // While racing, this page takes each thing at rest that its kart, a
      // tire, or one of its own moving things set moving, as `roomThingWoke`
      // finds them through the step. Awake is not enough: Bullet wakes a
      // thing whose bounds a passing kart's only overlap, and that near
      // miss must not take it from a rival who hits it.
      let roomThingsTaking = false;
      const roomThingWoke = roomThings
        ? (index: number) => {
            const i = looseNumbers[index]!;
            if (
              roomThingsTaking &&
              i >= 0 &&
              courseLoose!.role(index) === "rest" &&
              courseLoose!.moving(index)
            ) {
              roomThings.take(i);
            }
          }
        : undefined;
      const beforeRoomThingsStep = () => {
        const lifecycle = raceSession.lifecycleState;
        roomThingsTaking = lifecycle === "racing" || lifecycle === "recovering";
        // A finished kart moves nothing more: the room hands its things on.
        courseLoose?.setKartPasses(roomThings !== null && lifecycle === "finished");
      };
      // After each step, while racing: a rival's thing whose velocity this
      // step changed was touched by this kart or a tire (nothing else meets
      // it here), so this page takes it; one of its own that fell asleep or
      // left the world has come to rest.
      const afterRoomThingsStep = () => {
        if (!roomThings || !courseLoose || !roomThingsTaking) return;
        if (roomThings.theirs.size > 0) {
          for (const i of roomThings.theirs) {
            const id = thingIds[i];
            const at = thingIndex[i];
            if (!id || at === undefined || at < 0) continue;
            if (courseLoose.state(at) !== "awake") continue;
            const { velocity } = courseLoose.getMotion(id)!;
            if (
              Math.abs(velocity.x - thingPlacedVelocity[3 * i]!) > 0.01 ||
              Math.abs(velocity.y - thingPlacedVelocity[3 * i + 1]!) > 0.01 ||
              Math.abs(velocity.z - thingPlacedVelocity[3 * i + 2]!) > 0.01
            ) {
              roomThings.take(i);
            }
          }
        }
        if (roomThings.mine.size > 0) {
          for (const i of roomThings.mine) {
            const id = thingIds[i];
            const at = thingIndex[i];
            if (!id || at === undefined || at < 0) continue;
            if (courseLoose.state(at) === "awake") continue;
            const { position: p, rotation: q } = courseLoose.getPose(id)!;
            roomThings.rest(i, [p.x, p.y, p.z], [q.x, q.y, q.z, q.w]);
          }
        }
      };
      // This page's own things, as they stand now, for its next state.
      const roomThingReport = roomThings
        ? () =>
            roomThings.report((i) => {
              const id = thingIds[i];
              const pose = id ? courseLoose!.getPose(id) : null;
              const motion = id ? courseLoose!.getMotion(id) : null;
              if (!pose || !motion) return null;
              const { position: p, rotation: q } = pose;
              const { velocity: v, spin: w } = motion;
              return {
                p: [p.x, p.y, p.z],
                q: [q.x, q.y, q.z, q.w],
                v: [v.x, v.y, v.z],
                w: [w.x, w.y, w.z],
              };
            })
        : null;

      /**
       * One step of a kart at the pipe, once it has moved: the solids right
       * for where it is now, the marker it passed, and, toward the far end,
       * its pace eased down to a stop.
       */
      const stepPipe = (position: pc.Vec3) => {
        kartInPipe = pipeInside?.holdKart(position) ?? false;
        if (!pipeInside?.frame || !kartInPipe) {
          pipeMarker = null;
          return;
        }
        const { end, frame, kartDepth } = pipeInside;
        pipeMarker = passedPipeMarker(toPipe(frame, previousRacePosition).z, kartDepth) ?? pipeMarker;
        if (kart.rigidbody) {
          const { forward } = frame;
          const velocity = kart.rigidbody.linearVelocity;
          const over = velocity.x * forward.x + velocity.y * forward.y + velocity.z * forward.z - pipeSpeedLimit(kartDepth, end);
          if (over > 0) {
            kart.rigidbody.linearVelocity = new pc.Vec3(
              velocity.x - over * forward.x,
              velocity.y - over * forward.y,
              velocity.z - over * forward.z,
            );
          }
        }
      };

      runtime.onFixedStep((dt) => {
        collisionObserver.beginStep();
        manualRightingCooldownSeconds = Math.max(
          0,
          manualRightingCooldownSeconds - dt,
        );
        manualRightingSettlingRemainingSeconds = Math.max(
          0,
          manualRightingSettlingRemainingSeconds - dt,
        );
        if (manualRightingSettlingRemainingSeconds === 0) {
          manualRightingCapturePending = false;
          manualRightingSettling = false;
        }

        // Gate touch drifts on travel speed so a deep slide, where forward
        // speed falls toward zero, does not release the pull-back handbrake.
        // Travel only counts as reverse when it is clearly backward.
        const travelSpeed = kart.rigidbody?.linearVelocity.length() ?? 0;
        const sample = inputManager.sampleDrivingInput(
          (kartController.state.speed < -0.5 * travelSpeed
            ? -travelSpeed
            : travelSpeed) / activeDynamics.kart.drivetrain.noLoadSpeed,
          dt,
        );
        latestRequestedDrivingInput = sample.driving;
        // A race held behind its loading screen cannot pause yet; pausing
        // would disable input with nothing to turn it back on.
        pauseAfterFixedStep =
          sample.actions.pauseRequested &&
          raceSession.snapshot.state !== "ready" &&
          raceSession.snapshot.state !== "finished";
        raceSession.advanceTime(dt);
        if (!raceStartReported && raceSession.snapshot.state === "racing") {
          raceStartReported = true;
          gameplayTelemetry.markRaceStarted();
        }

        if (pauseAfterFixedStep) {
          inputManager.setEnabled(false);
          clearTouchPresentation();
        }

        if (kartTapRightingRequested) {
          kartTapRightingRequested = false;
          requestManualKartRighting();
        }

        if (sample.actions.resetRequested) {
          inputManager.endLookBehind();
          setTouchButtonPresentation(
            touchButtonElementsRef.current,
            "lookBehind",
            false,
          );
          requestPlayerRecovery();
        }

        latestDrivingInput =
          raceSession.acceptsDriving && !pauseAfterFixedStep
            ? sample.driving
            : NEUTRAL_DRIVING_INPUT;
        kartController.update(latestDrivingInput, dt);
        stepKartContacts(dt);
        stepRoomThings();
        beforeRoomThingsStep();
        courseLoose?.beforeStep();
        courseDoors?.beforeStep();
        placeWheelPushers();
      });

      // A room checks every state against the one before, as the run check
      // does a recording, so each is one fixed step's pose, and a step that
      // crosses a gate goes with where the kart was the step before.
      const roomRotation = new pc.Quat();
      const roundTo = (value: number, places: number) =>
        Math.round(value * 10 ** places) / 10 ** places;
      const roomPoint = ({ x, y, z }: Position3): [number, number, number] => [
        roundTo(x, 3),
        roundTo(y, 3),
        roundTo(z, 3),
      ];
      const clampSpeed = (value: number) =>
        roundTo(Math.min(99, Math.max(-99, value)), 2);
      // The room wants a step between states, so one goes only after a
      // step: a paused kart sends nothing.
      let roomStepsSinceState = 0;
      let lastRoomStateMicroseconds = -Infinity;
      // The finish's state waits for its final time, at frame end.
      let roomFinishState: RoomKartStateMessage | null = null;
      // It goes once more a moment later: if the room refused it (it ran
      // ahead of the clock, say), no later state would show the line
      // crossed. The room ignores a repeat once the kart has finished.
      let roomFinishRepeat: { state: RoomKartStateMessage; at: number } | null =
        null;
      const roomKartState = (
        t: number,
        gateFrom?: Position3,
      ): RoomKartStateMessage => {
        roomRotation.mul2(kart.getRotation(), KART_ASSEMBLY_TO_PRINCIPAL_ROTATION);
        const velocity = kart.rigidbody?.linearVelocity ?? pc.Vec3.ZERO;
        const spin = kart.rigidbody?.angularVelocity ?? pc.Vec3.ZERO;
        const state: RoomKartStateMessage = {
          type: "state",
          t,
          p: roomPoint(kart.getPosition()),
          q: [
            roundTo(roomRotation.x, 4),
            roundTo(roomRotation.y, 4),
            roundTo(roomRotation.z, 4),
            roundTo(roomRotation.w, 4),
          ],
          v: [
            clampSpeed(velocity.x),
            clampSpeed(velocity.y),
            clampSpeed(velocity.z),
          ],
          // Radians a second, held within the same range.
          w: [clampSpeed(spin.x), clampSpeed(spin.y), clampSpeed(spin.z)],
          s: roundTo(kartController.state.steerAngle, 1),
          // Recovery holds the kart off the gates; a reset waits for the
          // next regular state.
          r: !gateFrom && roomResetPending,
        };
        if (gateFrom) state.g = roomPoint(gateFrom);
        else roomResetPending = false;
        // Out of touch here (too slow to answer in time, recovering,
        // finished, or not yet clear after one of those): out of touch
        // everywhere.
        if (
          ROOM?.outOfTouch() ||
          raceSession.lifecycleState !== "racing" ||
          pageContacts?.ownSeeThrough
        ) {
          state.o = true;
        }
        return state;
      };
      const sendRoomState = (state: RoomKartStateMessage) => {
        // States this far apart (a pause, or a long hitch caught up) put it
        // out of touch to the room and every other page, as the room judges
        // a kart's own gaps; so it is here too, until clear.
        if (
          Number.isFinite(lastRoomStateMicroseconds) &&
          state.t - lastRoomStateMicroseconds > ROOM_CONTACT.lateUs
        ) {
          kartGhostPending = true;
        }
        roomStepsSinceState = 0;
        lastRoomStateMicroseconds = state.t;
        // With the things this page moves, kept off the state itself, so
        // the finish's repeat goes without them.
        const things = roomThingReport?.();
        ROOM?.send(things ? { ...state, things } : state);
      };

      runtime.onPostFixedStep((dt) => {
        collisionObserver.endStep();
        looseAudioGate.advance(dt);
        courseLoose?.afterStep(dt, roomThingWoke, hearLooseHit);
        afterRoomThingsStep();
        wheelPushers?.afterStep();
        captureCollisionMetrics();
        captureCameraImpact();
        // In a room, another page's opening waits until its opener is seen
        // reaching the door, then swings it as it swung there; one long
        // past opens it at rest (room-doors.ts).
        if (ROOM && courseDoors) {
          const due = dueRoomDoorOpenings(ROOM.doorOpenings(), {
            applied: roomDoorsOpen,
            nowUs: raceSession.raceMicroseconds,
            shownUs: (id) =>
              id === ROOM.you
                ? undefined
                : (ROOM.opponentEstimate(id)?.shownUs ?? null),
          });
          // A gate that swings both ways swings away from where its opener
          // was coming from at the opening; with no word of that (a page
          // that joined since), toward its opening face.
          for (const { by, door, swing, t } of due) {
            const opener = ROOM.opponentEstimate(by)?.cameFrom(t);
            courseDoors.open(door, swing, opener ?? undefined);
            // The back road is built on every page once its gate opens,
            // here from the frame the opening is applied, even at rest;
            // but never before the race is ready (a page that rejoins is
            // told of an old opening while it is still loading).
            if (isCourseClearingGateDoor(door)) backRoadDue = true;
            roomDoorsOpen.add(door);
          }
        }
        // A door's latch and stops sound from where it is, fading with
        // distance from the kart; a door with no latch opens without a
        // clack. One this kart opened goes to the room.
        for (const event of courseDoors?.step(dt) ?? []) {
          if (event.kind === "opened" && isCourseClearingGateDoor(event.id)) {
            backRoad?.start();
          }
          if (
            ROOM &&
            event.kind === "opened" &&
            !event.remote &&
            !roomDoorsOpen.has(event.id)
          ) {
            roomDoorsOpen.add(event.id);
            ROOM.send({
              type: "open",
              door: event.id,
              t: raceSession.raceMicroseconds,
              w: Math.min(
                ROOM_DOOR_SWING_LIMIT,
                Math.round(event.speed * 100) / 100,
              ),
            });
          }
          if (event.kind === "opened" && !event.latch) continue;
          const kartPosition = kart.getPosition();
          const distance = Math.hypot(
            event.position.x - kartPosition.x,
            event.position.y - kartPosition.y,
            event.position.z - kartPosition.z,
          );
          const reach = Math.min(1, 3 / Math.max(distance, 1));
          raceAudio?.playDoor(
            event.kind === "opened" ? "latch" : "stop",
            (event.kind === "opened" ? 0.7 : Math.min(1, event.speed / 2)) * reach,
          );
        }

        kartController.postUpdate(latestDrivingInput, dt);
        roomStepsSinceState += 1;
        captureManualRightingAtUprightApex();
        captureAudioEvents(dt);

        const currentRacePosition = kart.getPosition();
        let crossedGate = false;
        if (raceSession.acceptsDriving) {
          const progressionResult = raceSession.processMovement(
            {
              x: previousRacePosition.x,
              y: previousRacePosition.y,
              z: previousRacePosition.z,
            },
            {
              x: currentRacePosition.x,
              y: currentRacePosition.y,
              z: currentRacePosition.z,
            },
          );
          lastRaceProgressionResult = progressionResult;
          if (progressionResult.kind !== "none") {
            lastRaceAnnouncementResult = progressionResult;
          }
          if (isIncompleteLapRoute(progressionResult)) {
            raceAudio?.playCue("lap-rejected");
          }
          crossedGate =
            progressionResult.kind === "checkpoint" ||
            progressionResult.kind === "lap" ||
            progressionResult.kind === "finished";
          if (ROOM && crossedGate) {
            const state = roomKartState(
              raceSession.raceMicroseconds,
              previousRacePosition,
            );
            if (progressionResult.kind === "finished") {
              // A finished kart touches nothing more.
              state.o = true;
              roomFinishState = state;
            } else {
              sendRoomState(state);
            }
          }
          if (lastRaceProgressionResult.kind === "finished") {
            raceFinishedThisFrame = true;
            inputManager.setEnabled(false);
            clearTouchPresentation();
            setKartDynamicsOpen(false);
            setDriveCursorHidden(false);
          }
        }
        // Record while race time runs, and the step that finished it. A
        // room race keeps no recording: it makes no ghost and no run.
        const finishedThisStep =
          crossedGate && lastRaceProgressionResult.kind === "finished";
        const lifecycle = raceSession.lifecycleState;
        if (
          !ROOM &&
          !raceSession.isFreeDrive &&
          // Held under the river's water, it records nothing (course-river-road-return.ts).
          !riverReturn.holding &&
          (lifecycle === "racing" ||
            lifecycle === "recovering" ||
            finishedThisStep)
        ) {
          ghostRecorder.recordStep(
            raceSession.raceMicroseconds,
            currentRacePosition,
            ghostAssemblyRotation.mul2(
              kart.getRotation(),
              KART_ASSEMBLY_TO_PRINCIPAL_ROTATION,
            ),
            kartController.state.steerAngle,
            crossedGate,
          );
          if (finishedThisStep) finishedGhostTrace = ghostRecorder.finish();
        }
        // On the back road in a solo race: across the line at the orchard's
        // edge the race ends into a free drive, whose resets then go to the
        // last road marker passed. A room's race has no line.
        // The same past the river road's line, 45 m beyond its gateway.
        const road = backRoad?.road;
        stepPipe(currentRacePosition);
        if (road && !ROOM && !kartInPipe && raceSession.acceptsDriving) {
          const from = road.toRoad(previousRacePosition);
          const to = road.toRoad(currentRacePosition);
          if (!raceSession.isFreeDrive) {
            if (crossesBackRoadLine(from, to, { room: false }, road.freeDrive)) enterFreeDrive();
          } else if (backRoadMarkers) {
            freeDriveMarker =
              passedBackRoadMarker(backRoadMarkers, from, to, road.freeDrive) ?? freeDriveMarker;
          }
        }
        previousRacePosition.copy(currentRacePosition);
        // A 1:10 kart whose centre of mass goes under the course's water is
        // drowned, as a real one would be; recover it as if the player had
        // reset. The river road's river keeps it a second, then sets it back.
        // In the pipe it is under the ground, but in no water.
        if (kartInPipe) {
          riverReturn.clear();
        } else if (
          raceSession.acceptsDriving &&
          isUnderCourseWater(courseWater, currentRacePosition)
        ) {
          requestRaceRecovery();
        } else {
          stepRiverReturn(dt);
        }

        if (pauseAfterFixedStep) {
          const paused = raceSession.pause();
          pauseAfterFixedStep = false;
          if (paused) {
            runtime.requestPauseAtFixedStepBoundary();
            setKartDynamicsOpen(false);
            // The player's own pause (Escape, P, Start) opens with a sound.
            playUiSound("confirm");
            setGamePaused(true);
            setDriveCursorHidden(false);
          }
        }

        const raceState = raceSession.snapshot.state;
        pendingSurfaceEffectSeconds += dt;
        driftSmoke?.update(kartController.state.wheelTelemetry, {
          countdownThrottle:
            raceState === "countdown"
              ? Math.max(latestRequestedDrivingInput.throttle, 0)
              : 0,
        });

        publishRacePresentation();
      });

      runtime.onDiscardedTime((discardedSeconds) => {
        if (raceFinishedThisFrame) {
          raceSession.accountFinalFrameDiscardedTime(discardedSeconds);
        } else {
          raceSession.advanceTime(discardedSeconds);
        }
        gameplayTelemetry.recordDiscardedTime(discardedSeconds);
      });

      if (ROOM) {
        const room = ROOM;
        const countdownMicroseconds =
          raceSession.snapshot.countdownRemainingMicroseconds;
        // The race clock advances by frame timestamps; reading the room's
        // at the same moment keeps this frame's own work from counting
        // twice.
        const frameTime = () =>
          (document.timeline.currentTime as number | null) ??
          performance.now();
        let lastRoomStateAt = -Infinity;
        runtime.onFrameEnd(() => {
          const roomTime = room.raceMicroseconds(frameTime());
          if (roomTime === null) return;
          // The countdown runs toward the room's start, once uncovered.
          if (startCountdownRef.current) {
            if (countdownHeldRef.current || roomTime < -countdownMicroseconds) {
              return;
            }
            startCountdownRef.current();
          }
          // A late start, a stall, or a pause is charged as race time, so
          // this race clock reads the room's.
          if (raceSession.catchUpToRoomTime(roomTime, ROOM_CATCH_UP_US) > 0) {
            publishRacePresentation();
          }
          // The finishing state is the last, timed as the result is: with
          // any stall in its frame.
          if (raceSession.lifecycleState === "finished") {
            if (roomFinishState) {
              roomFinishState.t = Math.min(
                raceSession.snapshot.elapsedRaceMicroseconds,
                ROOM_RACE_LIMIT_MS * 1_000,
              );
              sendRoomState(roomFinishState);
              roomFinishRepeat = {
                state: roomFinishState,
                at: performance.now() + ROOM_FINISH_REPEAT_MS,
              };
              roomFinishState = null;
            } else if (
              roomFinishRepeat &&
              performance.now() >= roomFinishRepeat.at
            ) {
              room.send(roomFinishRepeat.state);
              roomFinishRepeat = null;
            }
            return;
          }
          const now = performance.now();
          const t = raceSession.raceMicroseconds;
          if (
            now - lastRoomStateAt < ROOM_STATE_INTERVAL_MS ||
            roomStepsSinceState === 0 ||
            // Held under the river's water, it sends nothing until it is
            // set back (course-river-road-return.ts).
            riverReturn.holding ||
            // The countdown holds race time at zero.
            t <= lastRoomStateMicroseconds ||
            t > ROOM_RACE_LIMIT_MS * 1_000
          ) {
            return;
          }
          // Kept on the interval's grid, so frame timing doesn't slow it,
          // without a burst after a stall.
          lastRoomStateAt = Math.max(
            lastRoomStateAt + ROOM_STATE_INTERVAL_MS,
            now - ROOM_STATE_INTERVAL_MS / 2,
          );
          sendRoomState(roomKartState(t));
        });
      }

      runtime.onFrameEnd(() => {
        if (!raceFinishedThisFrame) {
          return;
        }
        raceFinishedThisFrame = false;
        // A stall in the finishing frame is charged to the result after the
        // finishing step was recorded; the ghost ends on the official time.
        const finalSample = finishedGhostTrace?.at(-1);
        if (finalSample) {
          finalSample.timeMicroseconds =
            raceSession.snapshot.elapsedRaceMicroseconds;
        }
        const bestMicroseconds =
          (pendingGhost ?? activeGhost)?.timeMicroseconds ?? Infinity;
        if (ghosts && finishedGhostTrace && finalSample) {
          const { courseId, courseRevision } = raceIdentityRef.current;
          const finished: DeviceGhost = {
            courseId,
            courseRevision,
            kart: currentGhostKart,
            samples: finishedGhostTrace,
            timeMicroseconds: finalSample.timeMicroseconds,
          };
          // A run faster than the ghost is raced next, even if storage
          // refuses it.
          if (finished.timeMicroseconds < bestMicroseconds) {
            pendingGhost = finished;
          }
          // The device keeps its own best whichever ghost was raced; saved
          // after the finish frame, which it would otherwise lengthen.
          window.setTimeout(() => keepDeviceGhostIfBest(finished), 0);
        }
        // Each ticket is submitted once, after the finish frame.
        const runTicket = runTicketRef.current;
        runTicketRef.current = null;
        if (runTicket && finishedGhostTrace) {
          const recording = finishedGhostTrace;
          const raceTime = raceSession.snapshot.elapsedRaceMicroseconds;
          const runNumber = runNumberRef.current;
          const show = (standing: RunStanding) => {
            if (runNumberRef.current === runNumber) setRunStanding(standing);
          };
          window.setTimeout(() => {
            void runTicket.then(async (outcome) => {
              if (!outcome) return;
              if ("reason" in outcome) {
                // Held on this device until they sign in and have a
                // username, unless a faster run is already waiting.
                const { courseId, courseRevision } = raceIdentityRef.current;
                const held = holdRun({
                  board: `${courseId}:${courseRevision}:${CURRENT_PHYSICS_VERSION}`,
                  courseId,
                  expiresAt: outcome.expiresAt,
                  recording: encodeRunRecording(recording),
                  ticket: outcome.ticket,
                  timeMicroseconds: raceTime,
                });
                if (held) {
                  show({
                    expiresAt: held.expiresAt,
                    heldTimeMicroseconds:
                      held.ticket === outcome.ticket
                        ? null
                        : held.timeMicroseconds,
                    reason: outcome.reason,
                    status: "held",
                  });
                }
                return;
              }
              show({ status: "pending" });
              show(
                (await submitRun(outcome.ticket, recording)) ?? {
                  status: "failed",
                },
              );
            });
          }, 0);
        }
        gameplayTelemetry.complete(
          Math.round(raceSession.snapshot.elapsedRaceMicroseconds / 1_000),
        );
        publishRacePresentation();
      });

      let displayedHabitatReadout = { altitude: Number.NaN, gravity: Number.NaN };
      let motorAudio = SILENT_MOTOR;
      let indoorAudio = 0;
      // Reused every frame; the race audio copies it only for its debug state.
      const audioWheels: AudioWheel[] = [];
      runtime.onRender(({ accumulatorFraction, frameSeconds }) => {
        if (raceAudio) {
          const raceState = raceSession.snapshot.state;
          const held = raceState === "countdown";
          motorAudio = getMotorAudioState({
            brake: latestDrivingInput.brake,
            deltaSeconds: frameSeconds,
            forwardSpeed: kartController.state.speed,
            handbrake: latestDrivingInput.handbrake,
            held,
            noLoadSpeed: activeDynamics.kart.drivetrain.noLoadSpeed,
            previousMotorSpeed: motorAudio.motorSpeed,
            throttle: held
              ? latestRequestedDrivingInput.throttle
              : latestDrivingInput.throttle,
            wheels: kartController.state.wheelTelemetry,
          });
          raceAudio.updateMotor(motorAudio);
          const wheels = kartController.state.wheelTelemetry;
          const restWheelLoad =
            ((kart.rigidbody?.mass ?? 0) * kartController.state.localGravity) /
            Math.max(wheels.length, 1);
          audioWheels.length = wheels.length;
          for (let index = 0; index < audioWheels.length; index += 1) {
            audioWheels[index] = getAudioWheel(
              wheels[index],
              getWheelAudioSurface(wheels[index]),
              restWheelLoad,
              KART_SURFACE_EFFECT_POLICY.marks.asphalt.scrubOnsetWatts,
              KART_SURFACE_EFFECT_POLICY.markScrubFullWatts,
              audioWheels[index],
            );
          }
          raceAudio.updateWheels(audioWheels);
          raceAudio.updateBodyScrape(bodyScrapeLevel, bodyScrapeHard);
          indoorAudio = approachIndoors(
            indoorAudio,
            isUnderRoof?.(kart.getPosition()) ?? false,
            frameSeconds,
          );
          raceAudio.updateAmbience(
            indoorAudio,
            getStreamLevel(
              getWaterDistance(kart.getPosition()),
            ),
            courseInteriorKind,
          );
        }
        interpolatedKartPosition.lerp(
          kartPresentation.previousPosition,
          kartPresentation.currentPosition,
          accumulatorFraction,
        );
        interpolatedKartRotation.slerp(
          kartPresentation.previousRotation,
          kartPresentation.currentRotation,
          accumulatorFraction,
        );
        interpolatedKartAssemblyRotation.mul2(
          interpolatedKartRotation,
          KART_ASSEMBLY_TO_PRINCIPAL_ROTATION,
        );
        interpolatedKartAssemblyRotation.transformVector(
          kartGeometryOffset,
          interpolatedKartVisualPosition,
        );
        interpolatedKartVisualPosition.add(interpolatedKartPosition);
        kartVisual.setPosition(interpolatedKartVisualPosition);
        kartVisual.setRotation(interpolatedKartAssemblyRotation);
        renderWheelPresentation(accumulatorFraction, frameSeconds);
        // The camera first, so the ghost and opponents fade by the view
        // that will show.
        const cameraSnapshot = getChaseCameraSnapshot();
        chaseCamera.update(frameSeconds, cameraSnapshot);
        showCamera(frameSeconds, cameraSnapshot);
        if (ghostVisual && ghostPlayback && !raceSession.isFreeDrive) {
          // The kart is drawn between its last two steps; draw the ghost
          // at the same moment of race time. A stopped clock (paused,
          // finished) holds it still a step back.
          const lifecycle = raceSession.lifecycleState;
          const clockRunning =
            lifecycle === "racing" || lifecycle === "recovering";
          const ghostTime = Math.max(
            0,
            raceSession.raceMicroseconds -
              (clockRunning ? 1 - accumulatorFraction : 1) *
                DEFAULT_FIXED_STEP_SECONDS *
                1_000_000,
          );
          const pose = ghostOnRef.current
            ? ghostPlayback.sample(ghostTime, ghostPose)
            : null;
          if (pose) {
            // On board, it fades as it passes the lens instead.
            const lens = onboardShown;
            const from = lens ? camera.getPosition() : interpolatedKartPosition;
            const gap = Math.hypot(
              pose.position.x - from.x,
              pose.position.y - from.y,
              pose.position.z - from.z,
            );
            if (gap < (lens ? lensFadeDistance : ghostFadeDistance)) {
              ghostFaded = true;
            } else if (gap > (lens ? lensShowDistance : ghostShowDistance)) {
              ghostFaded = false;
            }
          }
          ghostVisual.update(
            pose,
            Math.max(0, ghostTime - lastGhostTimeMicroseconds) / 1_000_000,
            ghostFaded,
          );
          lastGhostTimeMicroseconds = ghostTime;
        }
        // Under the loading screen, this kart is drawn once see-through and
        // once solid, so neither builds a shader mid-race.
        const warmingSeeThrough =
          seeThroughWarmFrames > 0 && countdownHeldRef.current;
        if (!countdownHeldRef.current) seeThroughWarmFrames = 0;
        setKartSeeThrough(
          warmingSeeThrough
            ? seeThroughWarmFrames === 2
            : (pageContacts?.ownSeeThrough ?? false),
        );
        if (ROOM && opponentVisuals.length > 0) {
          // Each is drawn a little in the past, as its states' lateness
          // needs (opponent-motion.ts), but near this kart at the present,
          // at the moment of race time this kart is drawn at (or the
          // room's, once this kart's clock stops). The runtime caps a
          // frame's seconds for physics; opponents keep to the clock
          // through a hitch.
          const now =
            (document.timeline.currentTime as number | null) ??
            performance.now();
          const opponentSeconds =
            lastOpponentFrameAt === null
              ? frameSeconds
              : Math.max(0, now - lastOpponentFrameAt) / 1_000;
          lastOpponentFrameAt = now;
          const roomTime = ROOM.raceMicroseconds(now);
          const lifecycle = raceSession.lifecycleState;
          const near =
            roomTime === null
              ? undefined
              : {
                  atUs:
                    lifecycle === "racing" || lifecycle === "recovering"
                      ? raceSession.raceMicroseconds -
                        (1 - accumulatorFraction) *
                          DEFAULT_FIXED_STEP_SECONDS *
                          1_000_000
                      : roomTime,
                  viewer: interpolatedKartPosition,
                };
          // Heard from the camera, as placed this frame.
          const cameraPosition = camera.getPosition();
          heardCamera.follow(cameraPosition, opponentSeconds);
          listener.right.copy(camera.right);
          opponentAudio.clear();
          for (const [index, opponent] of opponentVisuals.entries()) {
            const shadow = opponentShadows[index];
            const pose =
              roomTime === null
                ? null
                : ROOM.opponentPose(
                    opponent.id,
                    roomTime,
                    opponentSeconds,
                    opponentPose,
                    near,
                  );
            const seeThrough = pageContacts?.seeThrough(opponent.id) ?? false;
            opponent.visual.setSeeThrough(seeThrough);
            const { drawn } = opponent;
            drawn.shown = pose !== null && !seeThrough;
            if (pose && drawn.shown) {
              // Its box's center, from its center of mass in its own axes.
              drawnTurn.set(
                pose.rotation.x,
                pose.rotation.y,
                pose.rotation.z,
                pose.rotation.w,
              );
              drawnTurn.transformVector(
                drawnCenter.set(
                  opponent.contact.center.x,
                  opponent.contact.center.y,
                  opponent.contact.center.z,
                ),
                drawnCenter,
              );
              drawn.position.x = pose.position.x + drawnCenter.x;
              drawn.position.y = pose.position.y + drawnCenter.y;
              drawn.position.z = pose.position.z + drawnCenter.z;
              Object.assign(drawn.rotation, pose.rotation);
              drawn.fresh = true;
            }
            if (pose && seeThrough && onboardShown) {
              const gap = Math.hypot(
                pose.position.x - cameraPosition.x,
                pose.position.y - cameraPosition.y,
                pose.position.z - cameraPosition.z,
              );
              if (gap < lensFadeDistance) lensFadedOpponents.add(opponent.id);
              else if (gap > lensShowDistance) {
                lensFadedOpponents.delete(opponent.id);
              }
            } else {
              lensFadedOpponents.delete(opponent.id);
            }
            opponent.visual.update(
              pose,
              opponentSeconds,
              lensFadedOpponents.has(opponent.id),
            );
            if (!pose) {
              shadow.entity.enabled = false;
              opponent.heard.lose();
              continue;
            }
            // An opponent out on the river road starts it here too, so it is
            // drawn on ground, not over the river (once the race is ready, below).
            if (backRoad && !backRoad.started && backRoad.opponentNears(pose.position)) backRoadDue = true;
            const { position } = pose;
            // Too far to see, its shadow needs no ground found.
            const shadowed =
              Math.hypot(
                position.x - cameraPosition.x,
                position.y - cameraPosition.y,
                position.z - cameraPosition.z,
              ) < OPPONENT_SHADOW_METRES;
            if (shadowed) {
              shadow.update(
                opponent.visual.node,
                findGroundBelowKart,
                getRaceUp(kartController.habitat, position, shadowUp),
              );
            } else {
              shadow.entity.enabled = false;
            }
            const { heard } = opponent;
            heard.follow(position, opponentSeconds, pose.speed);
            opponentAudio.set(
              opponent.id,
              remoteMotorState(
                pose.speed,
                heard.acceleration,
                opponent.noLoadSpeed,
                remoteVoiceMix(listener, heard.position, heard.velocity),
              ),
            );
          }
          raceAudioRef.current?.updateOpponents(opponentAudio);
        }
        if (warmingSeeThrough) seeThroughWarmFrames -= 1;
        // The back road starts as this kart nears its gate, or once
        // another page has opened it (or, the river road, an opponent is out
        // on it), and only when the race is ready;
        // then its next slices, a few milliseconds' worth a frame.
        if (pipeStartDue && pipeInside && sceneReady && raceSession.acceptsDriving) startAtPipe();
        if (backRoad && !backRoad.started && sceneReady && (backRoadDue || backRoad.nears(kart.getPosition()))) backRoad.start();
        if (backRoad?.started) {
          const kartPosition = kart.getPosition();
          backRoad.grow(3, kartPosition);
          // Its meadow about the kart as drawn, and what the hill hides from it.
          backRoad.frame(kartVisual.getPosition(), kartVisual.forward, camera.getPosition(), performance.now() / 1000);
          // Off the back road's edge, or past the way's fence: put back once
          // 3 m below its ground, or at once.
          const road = backRoad.road;
          // The chase view takes to the pipe's rail once the pipe is laid.
          if (pipeInside?.rail && !pipeRailed) {
            pipeRailed = true;
            chaseCamera.setRail(pipeInside.rail);
          }
          // Not in the pipe, which runs on under it.
          if (road && !kartInPipe && raceSession.acceptsDriving && Math.hypot(kartPosition.x, kartPosition.z) > COURSE_LEVEL_REACH.from) {
            // The river road's own: set back beside it (stepRiverReturn).
            if (road.kind === "lane" && road.fallen(road.toRoad(kartPosition))) requestRaceRecovery();
          }
        }
        // Out on the river road at dusk eyes adjust, by place (RIVER_ROAD_EYES):
        // on this page only, near its path, and the ghost with them.
        {
          const road = river();
          let gain = 1;
          if (road && isOutsideParkWalls(COURSE_DOCUMENT.enclosure, kartVisual.getPosition())) {
            const { s, t } = road.toRoad(kartVisual.getPosition());
            const near = 1 - Math.min(1, Math.max(0, (Math.abs(t) - 25) / 35));
            gain = 1 + (riverRoadEyeGain(s, habitatLight.lampsOn) - 1) * near;
          }
          eyeGain = gain;
          // In the pipe they adjust to the dark.
          if (pipeInside) gain *= pipeInside.update(frameSeconds, kartVisual.getPosition(), kart.rigidbody?.linearVelocity ?? pc.Vec3.ZERO);
          const exposure = lookExposure * gain;
          if (Math.abs(app.scene.exposure - exposure) > 1e-4) {
            app.scene.exposure = exposure;
            if (ghostMaterial) {
              ghostMaterial.emissiveIntensity = 1 / exposure;
              ghostMaterial.update();
            }
          }
        }
        contactShadow.update(
          kartVisual,
          findGroundBelowKart,
          getRaceUp(kartController.habitat, kartVisual.getPosition(), shadowUp),
        );

        const { habitat } = kartController;
        activeSurfaceEffects.setHabitat(
          habitat.gravity(interpolatedKartPosition),
          habitat.spin,
        );
        activeSurfaceEffects.update(
          pendingSurfaceEffectSeconds,
          kartController.state.wheelTelemetry,
          kart.rigidbody?.linearVelocity ?? pc.Vec3.ZERO,
          camera,
        );
        pendingSurfaceEffectSeconds = 0;
        const nextDisplayedSpeed = formatRaceSpeed(
          kartController.state.speed,
          raceSpeedUnitRef.current,
        );
        if (nextDisplayedSpeed !== displayedRaceSpeedRef.current) {
          displayedRaceSpeedRef.current = nextDisplayedSpeed;
          setRaceSpeed(nextDisplayedSpeed);
        }
        if (showHabitatReadout && kartController.habitat.spinRate > 0) {
          // Gravity is ω² r, so it also gives the distance from the axis.
          const { localGravity } = kartController.state;
          const { spinRate } = kartController.habitat;
          const floorGravity = activeDynamics.environment.gravity;
          const floorRadius = floorGravity / spinRate ** 2;
          const altitude = Math.round(
            floorRadius - localGravity / spinRate ** 2,
          );
          const gravity = Math.round((localGravity / floorGravity) * 1_000);
          if (
            altitude !== displayedHabitatReadout.altitude ||
            gravity !== displayedHabitatReadout.gravity
          ) {
            displayedHabitatReadout = { altitude, gravity };
            setHabitatReadout(displayedHabitatReadout);
          }
        }
        latestCameraImpact = null;
        publishRacePresentation();
      });

      app.on("update", (stepSeconds: number) => {
        courseSurfaces.advanceWater(stepSeconds);
        captureKartPresentationState();
        captureWheelPresentationState(stepSeconds);
        suspensionMetrics.maximumCompression = Math.max(
          suspensionMetrics.maximumCompression,
          ...kartController.state.wheelTelemetry.map(
            (wheel) => wheel.suspensionCompression,
          ),
        );
        suspensionMetrics.maximumSupportedWheels = Math.max(
          suspensionMetrics.maximumSupportedWheels,
          kartController.state.supportCount,
        );
        suspensionMetrics.minimumSupportedWheels = Math.min(
          suspensionMetrics.minimumSupportedWheels,
          kartController.state.supportCount,
        );
        suspensionMetrics.minimumChassisClearance = Math.min(
          suspensionMetrics.minimumChassisClearance,
          kartVisual.getPosition().y + KART_CLEARANCE_DATUM_HEIGHT,
        );
      });

      if (new URLSearchParams(window.location.search).get("perf") === "1") {
        observeFrameBudget();
      }

      // Samples only the racing state, so countdowns, pauses, and results
      // never count against the budget. A new countdown starts a new run.
      // The report publishes only on state changes so the overlay's own
      // React work never lands inside a measured frame.
      function observeFrameBudget() {
        const recorder = new FrameBudgetRecorder();
        let firstFrameMs: number | null = null;
        let previousState = raceSession.snapshot.state;
        let previousRecorded = false;
        const report = (recording: boolean): FrameBudgetReport => ({
          backBuffer: {
            height: app.graphicsDevice.height,
            width: app.graphicsDevice.width,
          },
          firstFrameMs,
          recording,
          startup: { buildMs: startedAt - loadedAt, waitMs: loadedAt - mountedAt },
          summary: recording ? null : recorder.summarize(),
          opponents: ROOM?.opponentStats(),
          contacts: pageContacts
            ? { ...pageContacts.stats, maxStepMs: contactStepMaxMs }
            : undefined,
        });
        const publish = (recording: boolean) =>
          setFrameBudgetReport(report(recording));
        // A room can end the race before this kart finishes; what it
        // recorded goes to the page as the race unmounts, once it drew.
        runtime.addCleanup(() => {
          if (firstFrameMs !== null) {
            onFrameBudgetReportRef.current?.(report(false));
          }
        });
        runtime.onFrameSample((sample) => {
          firstFrameMs ??= performance.now() - mountedAt;
          const { state } = raceSession.snapshot;
          if (state === "countdown" && previousState !== "countdown") {
            recorder.reset();
          }
          const recording = state === "racing";
          if (recording) {
            recorder.record({
              ...sample,
              frameIntervalMs: previousRecorded ? sample.frameIntervalMs : null,
            });
          }
          if (state !== previousState) publish(recording);
          previousState = state;
          previousRecorded = recording;
        });
      }

      raceSession.markReady();
      publishRacePresentation();
      const startedAt = performance.now();
      runtime.start();
      setSceneFailureCode(null);
      // The park takes longer to grow than the rest of the course takes to
      // build, so behind a loading screen it grows once the first frame is
      // drawn, a few milliseconds at a time with the page free to draw
      // between. The race is ready a frame after it joins, so its upload
      // and its shaders' compiling are over too, unseen.
      // A hidden page draws no frames and slows its timers, so there the
      // park is built at once and neither frame is waited for. Where the
      // page is slow to draw, a slice lasts half as long as the wait for
      // it, so the park takes a share of the time and not a frame a piece.
      let parkTimer = 0;
      let parkSliceEnded = performance.now();
      const growPark = () => {
        app.off("postrender", startPark);
        try {
          const budget = document.hidden
            ? Infinity
            : Math.max(PARK_SLICE_MS, (performance.now() - parkSliceEnded) / 2);
          // The orchard grows alongside it, a step a slice and more in
          // what the slice has left.
          const sliceStart = performance.now();
          const parkStands = trees.growPark(budget);
          const orchardStands =
            orchard?.grow(budget - (performance.now() - sliceStart)) ?? true;
          // Then the village's floor slabs, in what is left: all stand
          // before the race is ready, as the trunks' colliders do.
          const stands =
            parkStands &&
            orchardStands &&
            (clearing?.grow(budget - (performance.now() - sliceStart)) ?? true);
          parkSliceEnded = performance.now();
          if (!stands) {
            parkTimer = window.setTimeout(growPark);
          } else if (document.hidden) {
            announceUndrawn();
          } else {
            app.once("postrender", announceReady);
            parkTimer = window.setTimeout(announceUndrawn, PARK_FRAME_WAIT_MS);
          }
        } catch (error) {
          console.error("Unable to build the course's park", error);
          failGraphicsRuntime("scene_initialization_failed");
        }
      };
      // Ready without a drawn frame, but not while the graphics context
      // is lost: its return draws that frame, or its timeout fails the load.
      const announceUndrawn = () => {
        if (contextRestoreTimeoutId === null) announceReady();
        else {
          parkTimer = window.setTimeout(announceUndrawn, PARK_FRAME_WAIT_MS);
        }
      };
      const startPark = () => {
        window.clearTimeout(parkTimer);
        parkSliceEnded = performance.now();
        parkTimer = window.setTimeout(growPark);
      };
      if (parkLater) {
        app.once("postrender", startPark);
        parkTimer = window.setTimeout(growPark, PARK_FRAME_WAIT_MS);
      }
      runtime.addCleanup(() => {
        app.off("postrender", startPark);
        app.off("postrender", announceReady);
        window.clearTimeout(parkTimer);
      });
      const announceReady = () => {
        if (sceneReady) return;
        sceneReady = true;
        app.off("postrender", announceReady);
        window.clearTimeout(parkTimer);
        setSceneStatus("ready");
        gameplayTelemetry.markRuntimeLoaded();
        // A loading screen holds the countdown until it lifts; the scene
        // renders behind it meanwhile, so its first frame is already done.
        startCountdownRef.current = () => {
          startCountdownRef.current = null;
          // A context lost behind the loading screen could not pause the
          // race before its countdown. Nor could a page hidden while loading
          // whose sound now waits for a tap: its countdown would be silent.
          const interrupted =
            document.hidden ||
            !document.hasFocus() ||
            contextRestoreTimeoutId !== null ||
            (soundOnRef.current && raceAudioAwaitsGesture());
          // The countdown starts only once the race is ready and uncovered, so
          // open its sound now: React's own update can land a frame or more
          // later, after the first tick has played into silence.
          if (!interrupted) {
            raceAudioActiveRef.current = true;
            ensureRaceAudio()?.setActive(true);
          }
          raceSession.startCountdown();
          publishRacePresentation();
          activeCanvas.dataset.sceneReady = "true";
          activeCanvas.focus();
          setDriveCursorHidden(true);
          if (interrupted) {
            pauseForInterruption();
            gameplayTelemetry.flushRuntimeHealth();
          }
        };
        if (!countdownHeldRef.current && !ROOM) startCountdownRef.current();
      };
      if (!parkLater) announceReady();
      runtime.addCleanup(() => {
        startCountdownRef.current = null;
        delete activeCanvas.dataset.sceneReady;
      });
    };

    void initializeScene().catch((error: unknown) => {
      const failedRuntime = activeRuntime;

      failedRuntime?.destroy();
      activeRuntime = null;
      sceneApiRef.current = null;

      if (failedRuntime && sceneTestControl) {
        sceneTestControl.runtimeDestroyCount =
          (sceneTestControl.runtimeDestroyCount ?? 0) + 1;
      }

      if (!cancelled) {
        console.error("Unable to initialize the PlayCanvas scene", error);
        gameplayTelemetry.fail(
          "load_failed",
          failedRuntime ? "scene_initialization_failed" : "physics_load_failed",
        );
        setSceneFailureCode(
          failedRuntime ? "scene_initialization_failed" : "physics_load_failed",
        );
        setSceneStatus("failed");
      }
    });

    return () => {
      cancelled = true;
      sceneApiRef.current = null;
      activeRuntime?.destroy();
    };
  }, [
    COURSE_DOCUMENT,
    ROOM,
    START_POSITION,
    START_ROTATION,
    INITIAL_KART_DEVELOPMENT_VALUES,
    KART_ASSEMBLY_TO_PRINCIPAL_ROTATION,
    KART_CCD_CONFIGURATION,
    KART_CENTER_OF_MASS_OFFSET,
    KART_CLEARANCE_DATUM_HEIGHT,
    KART_COLLISION_RADIUS,
    KART_DATUM_HEIGHT,
    KART_GEOMETRY_OFFSET,
    KART_INERTIA_TENSOR,
    KART_MANUAL_RIGHTING_GEOMETRY,
    KART_MASS,
    KART_PRINCIPAL_INERTIA,
    KART_PRINCIPAL_TO_ASSEMBLY_ROTATION,
    KART_ROOT_HEIGHT,
    KART_SNAPSHOT,
    KART_STEERING_GEOMETRY,
    gameplayTelemetry,
    ghosts,
    includeCollisionFixtures,
    initialGhost,
    initialGhostFromDevice,
    initialGhostKind,
    kartRuntime,
    showHabitatReadout,
    submitsRuns,
  ]);

  const updateKartDynamicsOpen = useCallback((open: boolean) => {
    setKartDynamicsOpen(open);
    if (!open) {
      requestAnimationFrame(() => canvasRef.current?.focus());
      return;
    }
    sceneApiRef.current?.clearInput();
    touchJoystickPointerRef.current = null;
    clearTouchButtonPresentation(touchButtonElementsRef.current);
    setTouchJoystickPresentation(
      touchJoystickElementRef.current,
      touchJoystickKnobRef.current,
      0,
      0,
    );
  }, []);

  useEffect(() => {
    const toggleKartDynamics = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyT" ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        isEditableKeyboardTarget(event.target) ||
        gamePaused ||
        racePresentation.state === "finished" ||
        sceneStatus !== "ready"
      ) {
        return;
      }

      event.preventDefault();
      updateKartDynamicsOpen(!kartDynamicsOpen);
    };

    window.addEventListener("keydown", toggleKartDynamics);
    return () => window.removeEventListener("keydown", toggleKartDynamics);
  }, [
    gamePaused,
    kartDynamicsOpen,
    racePresentation.state,
    sceneStatus,
    updateKartDynamicsOpen,
  ]);

  function pauseRace() {
    sceneApiRef.current?.setPaused(true);
    touchJoystickPointerRef.current = null;
    clearTouchButtonPresentation(touchButtonElementsRef.current);
    setTouchJoystickPresentation(
      touchJoystickElementRef.current,
      touchJoystickKnobRef.current,
      0,
      0,
    );
    setKartDynamicsOpen(false);
    setGamePaused(true);
    setDriveCursorHidden(false);
  }

  function exitRace() {
    gameplayTelemetry.exit();
    onExit();
  }

  useEffect(() => {
    if (!exitRef) return;
    exitRef.current = exitRace;
    return () => {
      exitRef.current = null;
    };
  });

  function pressTouchControl(
    event: ReactPointerEvent<HTMLButtonElement>,
    action: TouchButtonAction,
  ) {
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic browser tests may not create an active native pointer stream.
      // The adapter still receives the same semantic press and release events.
    }
    sceneApiRef.current?.pressTouchButton(event.pointerId, action);
    setTouchButtonPresentation(touchButtonElementsRef.current, action, true);
  }

  function releaseTouchControl(
    event: ReactPointerEvent<HTMLButtonElement>,
    action: TouchButtonAction,
  ) {
    sceneApiRef.current?.releaseTouch(event.pointerId);
    setTouchButtonPresentation(touchButtonElementsRef.current, action, false);
  }

  function pressTouchControlFromKeyboard(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    action: TouchButtonAction,
  ) {
    if ((event.key !== " " && event.key !== "Enter") || event.repeat) {
      return;
    }
    event.preventDefault();
    sceneApiRef.current?.pressTouchButton(
      TOUCH_KEYBOARD_POINTER_IDS[action],
      action,
    );
    setTouchButtonPresentation(touchButtonElementsRef.current, action, true);
  }

  function releaseTouchControlFromKeyboard(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    action: TouchButtonAction,
  ) {
    if (event.key !== " " && event.key !== "Enter") {
      return;
    }
    event.preventDefault();
    sceneApiRef.current?.releaseTouch(TOUCH_KEYBOARD_POINTER_IDS[action]);
    setTouchButtonPresentation(touchButtonElementsRef.current, action, false);
  }

  function blurTouchControl(action: TouchButtonAction) {
    sceneApiRef.current?.releaseTouch(TOUCH_KEYBOARD_POINTER_IDS[action]);
    setTouchButtonPresentation(touchButtonElementsRef.current, action, false);
  }

  function updateTouchJoystick(pointerId: number, x: number, y: number) {
    sceneApiRef.current?.setTouchJoystick(pointerId, x, y);
    setTouchJoystickPresentation(
      touchJoystickElementRef.current,
      touchJoystickKnobRef.current,
      x,
      y,
    );
  }

  function getTouchJoystickFromPointer(
    event: ReactPointerEvent<HTMLDivElement>,
  ) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const maximumTravel = bounds.width * 0.3;
    if (maximumTravel <= 0) {
      return { x: 0, y: 0 };
    }
    const centerX = bounds.left + bounds.width / 2;
    const centerY = bounds.top + bounds.height / 2;
    return {
      x: (event.clientX - centerX) / maximumTravel,
      y: (event.clientY - centerY) / maximumTravel,
    };
  }

  function pressTouchJoystick(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    touchJoystickPointerRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic browser tests may not create an active native pointer stream.
    }
    const value = getTouchJoystickFromPointer(event);
    updateTouchJoystick(event.pointerId, value.x, value.y);
  }

  function moveTouchJoystick(event: ReactPointerEvent<HTMLDivElement>) {
    if (touchJoystickPointerRef.current !== event.pointerId) {
      return;
    }
    event.preventDefault();
    const value = getTouchJoystickFromPointer(event);
    updateTouchJoystick(event.pointerId, value.x, value.y);
  }

  function releaseTouchJoystick(event: ReactPointerEvent<HTMLDivElement>) {
    if (touchJoystickPointerRef.current !== event.pointerId) {
      return;
    }
    sceneApiRef.current?.releaseTouch(event.pointerId);
    touchJoystickPointerRef.current = null;
    setTouchJoystickPresentation(
      touchJoystickElementRef.current,
      touchJoystickKnobRef.current,
      0,
      0,
    );
  }

  function pressTouchJoystickFromKeyboard(
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) {
    if (
      !["ArrowDown", "ArrowLeft", "ArrowRight", "ArrowUp"].includes(
        event.key,
      ) ||
      event.repeat
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const value = {
      ArrowDown: { x: 0, y: 1 },
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
    }[event.key];
    if (value) {
      updateTouchJoystick(TOUCH_KEYBOARD_JOYSTICK_POINTER_ID, value.x, value.y);
    }
  }

  function releaseTouchJoystickFromKeyboard(
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) {
    if (
      !["ArrowDown", "ArrowLeft", "ArrowRight", "ArrowUp"].includes(event.key)
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    sceneApiRef.current?.releaseTouch(TOUCH_KEYBOARD_JOYSTICK_POINTER_ID);
    setTouchJoystickPresentation(
      touchJoystickElementRef.current,
      touchJoystickKnobRef.current,
      0,
      0,
    );
  }

  function blurTouchJoystick() {
    sceneApiRef.current?.releaseTouch(TOUCH_KEYBOARD_JOYSTICK_POINTER_ID);
    if (touchJoystickPointerRef.current !== null) {
      return;
    }
    setTouchJoystickPresentation(
      touchJoystickElementRef.current,
      touchJoystickKnobRef.current,
      0,
      0,
    );
  }

  function resetTouchKart() {
    sceneApiRef.current?.requestTouchReset();
    touchJoystickPointerRef.current = null;
    clearTouchButtonPresentation(touchButtonElementsRef.current);
    setTouchJoystickPresentation(
      touchJoystickElementRef.current,
      touchJoystickKnobRef.current,
      0,
      0,
    );
  }

  function beginKartTap(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.pointerType !== "touch" || event.button !== 0) {
      return;
    }

    kartTapCandidateRef.current = {
      pointerId: event.pointerId,
      startedAt: event.timeStamp,
      startX: event.clientX,
      startY: event.clientY,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer fixtures can still exercise the bounded tap path.
    }
  }

  function moveRacePointer(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (
      !gamePaused &&
      racePresentation.state !== "finished" &&
      sceneStatus === "ready"
    ) {
      setDriveCursorHidden(true);
    }

    const candidate = kartTapCandidateRef.current;
    if (
      candidate?.pointerId === event.pointerId &&
      Math.hypot(
        event.clientX - candidate.startX,
        event.clientY - candidate.startY,
      ) > KART_TAP_MAX_MOVEMENT_PX
    ) {
      kartTapCandidateRef.current = null;
    }
  }

  function cancelKartTap(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (kartTapCandidateRef.current?.pointerId === event.pointerId) {
      kartTapCandidateRef.current = null;
    }
  }

  function finishKartTap(event: ReactPointerEvent<HTMLCanvasElement>) {
    const candidate = kartTapCandidateRef.current;
    if (candidate?.pointerId !== event.pointerId) {
      return;
    }
    kartTapCandidateRef.current = null;
    const duration = event.timeStamp - candidate.startedAt;
    const movement = Math.hypot(
      event.clientX - candidate.startX,
      event.clientY - candidate.startY,
    );

    if (
      duration < 0 ||
      duration > KART_TAP_MAX_DURATION_MS ||
      movement > KART_TAP_MAX_MOVEMENT_PX
    ) {
      return;
    }

    sceneApiRef.current?.requestKartTapRighting(event.clientX, event.clientY);
  }

  function resumeRace() {
    // Inside the gesture, which iPhone Safari needs to resume sound.
    unlockRaceAudio(soundOn);
    sceneApiRef.current?.setPaused(false);
    setGamePaused(false);
    setDriveCursorHidden(true);
    requestAnimationFrame(() => canvasRef.current?.focus());
  }

  // A signed-in racer's new best is a ghost others can race from a link
  // that follows their best; no other result has one to share.
  const ghostLinkUsername =
    runStanding?.status === "verified" && runStanding.personalBest.improved
      ? runStanding.username
      : null;

  async function copyGhostLink(username: string) {
    // Cleared first, so a repeated note is announced again.
    setCopyNote(null);
    const outcome = await copyLink(
      ghostLinkUrl(username, raceIdentityRef.current.courseId),
    );
    if (outcome === "copied") gameplayTelemetry.markShared();
    setCopyNote(copyNoteFor(outcome));
  }

  // The pause menu's Ghost setting. Off hides the ghost at once, as does
  // showing the ghost being raced (a linked racer's too); another ghost is
  // raced from the next restart, a best once fetched, and the running ghost
  // stays meanwhile.
  function changeGhostSetting(setting: GhostSettingChoice) {
    const show = (on: boolean) => {
      ghostOnRef.current = on;
      setGhostOn(on);
      if (on) sceneApiRef.current?.showGhost();
      else sceneApiRef.current?.hideGhost();
    };
    setRacerChosen(setting === "racer");
    if (setting === "off") {
      // Off is saved, so the racer waiting for the next restart is dropped;
      // a best waiting keeps its place.
      if (nextGhostRef.current?.choice === "racer") {
        nextGhostRef.current = null;
        setNextGhostChoice(null);
      }
      show(false);
      return;
    }
    const running = isRacerGhostKind(runningGhostKind)
      ? "racer"
      : runningGhostKind;
    if (setting === running) {
      nextGhostRef.current = null;
      setNextGhostChoice(null);
      show(true);
      return;
    }
    // Already on its way.
    if (nextGhostRef.current?.choice === setting) return;
    if (setting === "racer") {
      if (!linkedGhost) return;
      nextGhostRef.current = { boardGhost: linkedGhost, choice: "racer" };
      setNextGhostChoice("racer");
      return;
    }
    const next: NonNullable<typeof nextGhostRef.current> = {
      boardGhost: undefined,
      choice: setting,
    };
    nextGhostRef.current = next;
    setNextGhostChoice(setting);
    void fetchRaceGhost(
      raceIdentityRef.current.courseId,
      raceIdentityRef.current.courseRevision,
      setting,
    ).then((boardGhost) => {
      next.boardGhost = boardGhost;
    });
  }

  function restartRace() {
    // Inside the gesture, which iPhone Safari needs to resume sound.
    unlockRaceAudio(soundOn);
    if (!sceneApiRef.current?.restartRace()) {
      return;
    }

    setGamePaused(false);
    setDriveCursorHidden(true);
    requestAnimationFrame(() => canvasRef.current?.focus());
  }

  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") {
      return;
    }
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        "button:not(:disabled), a[href]",
      ),
    );
    const first = buttons[0];
    const last = buttons.at(-1);
    if (!first || !last) {
      return;
    }
    if (event.shiftKey && window.document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && window.document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const componentVisualColor =
    kartDocument.componentInstances.find((instance) => {
      const definition = getApprovedKartComponent(instance.definition);
      return (
        definition &&
        definition.category !== "suspension" &&
        definition.category !== "wheel-tire"
      );
    })?.visualColor ?? "";
  const suspensionVisualColor =
    kartDocument.componentInstances.find(
      (instance) =>
        getApprovedKartComponent(instance.definition)?.category ===
        "suspension",
    )?.visualColor ?? "";
  const wheelVisualColor =
    kartDocument.componentInstances.find(
      (instance) =>
        getApprovedKartComponent(instance.definition)?.category ===
        "wheel-tire",
    )?.visualColor ?? "";

  return (
    <main className="race-screen fixed inset-0 z-50 bg-black">
      <canvas
        aria-keyshortcuts={
          !gamePaused &&
          racePresentation.state !== "finished" &&
          sceneStatus === "ready"
            ? "T"
            : undefined
        }
        ref={canvasRef}
        id="application"
        onContextMenu={(event) => event.preventDefault()}
        data-collision-fixtures={includeCollisionFixtures ? "true" : "false"}
        data-course-document-id={COURSE_DOCUMENT.courseId}
        data-course-document-name={COURSE_DOCUMENT.name}
        data-kart-accent-color={kartDocument.visualIdentity.accentColor}
        data-kart-component-color={componentVisualColor}
        data-kart-component-count={kartDocument.componentInstances.length}
        data-kart-document-name={kartDocument.name}
        data-kart-primary-color={kartDocument.visualIdentity.primaryColor}
        data-kart-primitive-count={kartDocument.primitiveInstances.length}
        data-kart-suspension-color={suspensionVisualColor}
        data-kart-wheel-color={wheelVisualColor}
        data-testid="solo-time-trial-canvas"
        aria-label={
          ROOM
            ? "Multiplayer race"
            : sessionLabel
              ? `Solo Time Trial race: ${sessionLabel}`
              : "Solo Time Trial race"
        }
        inert={
          gamePaused ||
          racePresentation.state === "finished" ||
          sceneStatus !== "ready"
        }
        tabIndex={0}
        className={`block h-[100dvh] w-[100dvw] touch-none ${
          driveCursorHidden &&
          !gamePaused &&
          racePresentation.state !== "finished" &&
          sceneStatus === "ready"
            ? "cursor-none"
            : "cursor-default"
        }`}
        onBlur={() => setDriveCursorHidden(false)}
        onLostPointerCapture={cancelKartTap}
        onPointerCancel={cancelKartTap}
        onPointerDown={beginKartTap}
        onFocus={() => {
          setDriveCursorHidden(
            !gamePaused &&
              racePresentation.state !== "finished" &&
              sceneStatus === "ready",
          );
        }}
        onPointerEnter={() => {
          setDriveCursorHidden(
            !gamePaused &&
              racePresentation.state !== "finished" &&
              sceneStatus === "ready",
          );
        }}
        onPointerLeave={() => setDriveCursorHidden(false)}
        onPointerMove={moveRacePointer}
        onPointerUp={finishKartTap}
      />
      {sceneStatus === "ready" ? (
        <>
          {frameBudgetReport ? (
            <FrameBudgetOverlay
              loadTimings={loadTimings}
              report={frameBudgetReport}
            />
          ) : null}
          {sessionLabel ? (
            <p className="pointer-events-none absolute right-3 top-3 z-20 border border-titan-hazard/50 bg-black/80 px-3 py-2 font-mono text-[0.65rem] font-bold uppercase tracking-[0.12em] text-titan-hazard">
              {sessionLabel}
            </p>
          ) : null}
          {showHabitatReadout && habitatReadout ? (
            <p
              className="pointer-events-none absolute right-3 top-24 z-20 border border-titan-steel/50 bg-black/80 px-3 py-2 font-mono text-[0.65rem] font-bold tracking-[0.12em] text-titan-ice"
              data-testid="habitat-readout"
            >
              ALT {habitatReadout.altitude.toLocaleString()} m ·{" "}
              {(habitatReadout.gravity / 1_000).toFixed(3)} g
            </p>
          ) : null}
          {kartDynamicsOpen &&
          !gamePaused &&
          racePresentation.state !== "finished" ? (
            <KartStatsDrawer
              onClose={() => updateKartDynamicsOpen(false)}
              snapshot={KART_SNAPSHOT}
            />
          ) : null}
          {racePresentation.state !== "finished" ? (
            <section
              aria-label="Race status"
              className="race-status-hud pointer-events-none absolute inset-x-0 top-0 z-10 font-mono text-titan-ice"
            >
              {/* A free drive shows no lap or clock: only the speed. */}
              {racePresentation.freeDrive ? null : (
              <div className="race-status-cluster">
                <div className="race-status-lap">
                  <span>Lap</span>
                  <strong>
                    <b>
                      {String(racePresentation.currentLap).padStart(2, "0")}
                    </b>
                    <i>/</i>
                    <small>
                      {String(racePresentation.lapCount).padStart(2, "0")}
                    </small>
                  </strong>
                </div>
                <span aria-hidden="true" className="race-status-divider" />
                <div className="race-status-time">
                  <span>Race time</span>
                  <time
                    dateTime={`PT${racePresentation.elapsedTime.replace(":", "M")}S`}
                  >
                    {racePresentation.elapsedTime}
                  </time>
                </div>
              </div>
              )}
              <div
                aria-label={`Speed ${raceSpeed} ${raceSpeedUnit}`}
                className="race-status-speed"
              >
                <span>Speed</span>
                <output data-testid="race-speed">
                  {raceSpeed}
                  <small>{raceSpeedUnit}</small>
                </output>
              </div>
            </section>
          ) : null}
          <p
            aria-atomic="true"
            aria-live="polite"
            className="sr-only"
            role="status"
          >
            {racePresentation.announcement}
          </p>
          {!gamePaused && racePresentation.cue ? (
            <div
              aria-hidden="true"
              className="race-lifecycle-cue pointer-events-none absolute inset-0 z-10 grid place-items-center font-sans font-bold uppercase text-titan-ice"
            >
              <span
                className={
                  racePresentation.cue === "Go!"
                    ? "race-lifecycle-cue-motion race-lifecycle-cue-go"
                    : racePresentation.cue.startsWith("Lap ")
                      ? "race-lifecycle-cue-motion race-lifecycle-cue-lap"
                      : undefined
                }
              >
                {racePresentation.cue}
              </span>
            </div>
          ) : null}
          {gamePaused ? (
            <div
              aria-labelledby="pause-dialog-title"
              aria-modal="true"
              className="absolute inset-0 z-30 grid place-items-center overflow-y-auto bg-titan-black/72 [place-items:safe_center] px-6 py-4 text-center font-mono text-titan-ice backdrop-blur-sm"
              role="dialog"
              onKeyDown={handleDialogKeyDown}
            >
              <div
                className="grid w-full max-w-sm gap-5 border border-titan-ice/20 bg-titan-black/94 p-7 shadow-[0_24px_90px_rgb(0_0_0/0.6)]"
                ref={pauseMenuRef}
              >
                <div className="grid gap-2">
                  <p
                    className="font-sans text-5xl font-bold uppercase leading-none tracking-[-0.01em]"
                    id="pause-dialog-title"
                  >
                    Paused
                  </p>
                  <p className="text-sm text-titan-ice/70">
                    {ROOM
                      ? "The race goes on while you're paused"
                      : "Resume when you're ready"}
                  </p>
                </div>
                <div className="grid gap-3">
                  <button
                    type="button"
                    className="titan-button titan-button-primary"
                    data-controller-default="true"
                    ref={resumeButtonRef}
                    onClick={resumeRace}
                  >
                    Resume
                  </button>
                  {/* A room's race runs on its own clock. */}
                  {ROOM ? null : (
                    <button
                      type="button"
                      className="titan-button titan-button-secondary"
                      data-ui-sound="start"
                      onClick={restartRace}
                    >
                      Restart
                    </button>
                  )}
                  <SoundToggle on={soundOn} onChange={setSoundOn} />
                  <VolumeControl />
                  <FirstPersonToggle
                    on={firstPersonOn}
                    onChange={setFirstPersonOn}
                  />
                  {ghosts ? (
                    <GhostSetting
                      note={
                        nextGhostChoice !== null &&
                        ghostChoiceShown === nextGhostChoice
                          ? "Changes at the next restart."
                          : null
                      }
                      racer={linkedGhost ? ghostRacer : null}
                      setting={ghostChoiceShown}
                      onChange={changeGhostSetting}
                    />
                  ) : null}
                  <button
                    type="button"
                    className="titan-button titan-button-secondary"
                    onClick={exitRace}
                  >
                    {ROOM ? "Leave room" : "Exit"}
                  </button>
                </div>
              </div>
            </div>
          ) : null}
          {racePresentation.state === "finished" && !ROOM ? (
            <div
              aria-labelledby="finish-dialog-title"
              aria-modal="true"
              className="absolute inset-0 z-30 grid place-items-center overflow-y-auto bg-titan-black/76 px-6 py-4 text-center font-mono text-titan-ice backdrop-blur-sm"
              role="dialog"
              onKeyDown={handleDialogKeyDown}
            >
              <div
                className="grid w-full max-w-sm gap-5 border border-titan-hazard/50 bg-titan-black/96 p-7 shadow-[0_24px_90px_rgb(0_0_0/0.7)]"
                ref={finishMenuRef}
              >
                <div className="grid gap-2">
                  <p
                    className="text-xs font-bold uppercase tracking-[0.2em] text-titan-hazard"
                    id="finish-dialog-title"
                  >
                    Finish
                  </p>
                  <p className="font-sans text-5xl font-bold tabular-nums leading-none tracking-[-0.02em] min-[375px]:text-6xl">
                    {racePresentation.elapsedTime}
                  </p>
                  <p className="text-xs uppercase tracking-[0.16em] text-titan-ice/60">
                    {kartDocument.name}
                  </p>
                </div>
                <ol
                  aria-label="Lap times"
                  className="grid gap-2 border-y border-titan-ice/15 py-3 text-sm"
                >
                  {racePresentation.lapTimes.map((lapTime, index) => (
                    <li
                      className="flex items-center justify-between gap-4"
                      key={`${index + 1}-${lapTime}`}
                    >
                      <span className="uppercase tracking-[0.12em] text-titan-ice/60">
                        Lap {index + 1}
                        {index === racePresentation.fastestLap ? (
                          <span className="ml-2 text-titan-hazard">
                            · Fastest
                          </span>
                        ) : null}
                      </span>
                      <span
                        className={`font-bold tabular-nums ${
                          index === racePresentation.fastestLap
                            ? "text-titan-hazard"
                            : ""
                        }`}
                      >
                        {lapTime}
                      </span>
                    </li>
                  ))}
                </ol>
                <RunStandingSummary
                  courseId={courseDocument.courseId}
                  standing={runStanding}
                />
                <div className="grid gap-3">
                  <button
                    type="button"
                    className="titan-button titan-button-primary"
                    data-controller-default="true"
                    data-ui-sound="start"
                    ref={restartButtonRef}
                    onClick={restartRace}
                  >
                    Race again
                  </button>
                  {ghostLinkUsername ? (
                    <button
                      type="button"
                      className="titan-button titan-button-secondary"
                      onClick={() => void copyGhostLink(ghostLinkUsername)}
                    >
                      Copy link
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="titan-button titan-button-secondary"
                    onClick={exitRace}
                  >
                    Exit
                  </button>
                  <p
                    className={
                      copyNote
                        ? "text-center font-mono text-xs text-titan-ice/76"
                        : "sr-only"
                    }
                    aria-live="polite"
                  >
                    {copyNote}
                  </p>
                </div>
              </div>
            </div>
          ) : null}
          {!gamePaused && racePresentation.state !== "finished" ? (
            <>
              <button
                aria-label="Reset kart"
                className="race-touch-reset race-touch-utility absolute left-[max(0.75rem,env(safe-area-inset-left))] top-[max(0.75rem,env(safe-area-inset-top))] z-20"
                type="button"
                onClick={resetTouchKart}
              >
                <ResetIcon />
              </button>
              <button
                aria-label="Pause race"
                className="race-pause-button race-touch-utility absolute right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))] z-20"
                type="button"
                onClick={pauseRace}
              >
                <PauseIcon />
              </button>
              {!kartDynamicsOpen ? (
                <div
                  aria-label="Touch driving controls"
                  // Driving, not menus: no menu sounds.
                  data-ui-sound="off"
                  className="race-touch-controls absolute inset-x-0 bottom-0 z-20 justify-between px-[max(1rem,env(safe-area-inset-left))] pb-[max(1rem,env(safe-area-inset-bottom))] pr-[max(1rem,env(safe-area-inset-right))]"
                  role="group"
                >
                  <div
                    aria-describedby="touch-joystick-instructions"
                    aria-label="Drive joystick"
                    aria-roledescription="two-axis joystick"
                    className="race-touch-joystick"
                    data-active="false"
                    data-steer="0"
                    data-throttle="0"
                    onBlur={blurTouchJoystick}
                    onContextMenu={(event) => event.preventDefault()}
                    onKeyDown={pressTouchJoystickFromKeyboard}
                    onKeyUp={releaseTouchJoystickFromKeyboard}
                    onLostPointerCapture={releaseTouchJoystick}
                    onPointerCancel={releaseTouchJoystick}
                    onPointerDown={pressTouchJoystick}
                    onPointerMove={moveTouchJoystick}
                    onPointerUp={releaseTouchJoystick}
                    role="group"
                    ref={touchJoystickElementRef}
                    tabIndex={0}
                  >
                    <span className="sr-only" id="touch-joystick-instructions">
                      Drag up to accelerate, down to brake or reverse, and left
                      or right to steer. Touch gestures only: while moving
                      forward, hold Brake / Reverse and steer strongly, or at
                      speed drag down and to one side, to progressively
                      request rear braking. Tire grip determines whether the
                      kart slides. Arrow keys provide the basic joystick
                      directions only.
                    </span>
                    <span
                      aria-hidden="true"
                      className="race-touch-joystick-directions"
                    >
                      <span className="race-touch-joystick-up">↑</span>
                      <span className="race-touch-joystick-right">→</span>
                      <span className="race-touch-joystick-down">↓</span>
                      <span className="race-touch-joystick-left">←</span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="race-touch-joystick-knob"
                      ref={touchJoystickKnobRef}
                      style={{
                        transform: "translate(-50%, -50%) translate(0, 0)",
                      }}
                    >
                      <span />
                    </span>
                  </div>
                  <div className="race-touch-pedals">
                    {(
                      [
                        ["lookBehind", "Look behind"],
                        ["brakeReverse", "Brake / Reverse"],
                        ["accelerate", "Accelerate"],
                      ] as const
                    ).map(([action, label]) => (
                      <button
                        key={action}
                        aria-label={label}
                        aria-pressed="false"
                        className={`race-touch-action ${TOUCH_BUTTON_CLASSES[action]}`}
                        ref={(element) => {
                          if (element) {
                            touchButtonElementsRef.current[action] = element;
                          } else {
                            delete touchButtonElementsRef.current[action];
                          }
                        }}
                        type="button"
                        onBlur={() => blurTouchControl(action)}
                        onContextMenu={(event) => event.preventDefault()}
                        onKeyDown={(event) =>
                          pressTouchControlFromKeyboard(event, action)
                        }
                        onKeyUp={(event) =>
                          releaseTouchControlFromKeyboard(event, action)
                        }
                        onLostPointerCapture={(event) =>
                          releaseTouchControl(event, action)
                        }
                        onPointerCancel={(event) =>
                          releaseTouchControl(event, action)
                        }
                        onPointerDown={(event) =>
                          pressTouchControl(event, action)
                        }
                        onPointerUp={(event) =>
                          releaseTouchControl(event, action)
                        }
                      >
                        {action === "accelerate" ? (
                          <AcceleratorIcon />
                        ) : action === "brakeReverse" ? (
                          <BrakeIcon />
                        ) : (
                          <LookBehindIcon />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              <div className="pointer-events-none absolute bottom-4 right-4 z-10 hidden font-mono text-[0.68rem] font-bold uppercase tracking-[0.14em] text-titan-ice/55 lg:block">
                C · Look behind&nbsp;&nbsp; T · Stats&nbsp;&nbsp; Esc · Pause
              </div>
            </>
          ) : null}
        </>
      ) : covered && sceneStatus === "initializing" ? null : (
        <div className="absolute inset-0 z-20 grid place-items-center bg-titan-black/88 px-6 text-center font-mono text-titan-ice">
          {/* Both branches render the same unkeyed menu element, so the
              controller menu hook stays attached across status changes. */}
          {sceneStatus === "initializing" ? (
            <div
              className="race-loader grid justify-items-center gap-6"
              ref={statusMenuRef}
            >
              <div className="race-loader-track" aria-hidden="true">
                <div className="race-loader-sweep" />
              </div>
              <p className="sr-only" role="status" aria-live="polite">
                Loading race…
              </p>
              <button
                type="button"
                className="race-loader-exit min-h-11 px-4 text-[0.68rem] font-bold uppercase tracking-[0.14em] text-titan-ice/55 transition hover:text-titan-ice focus-visible:text-titan-ice"
                data-controller-default="true"
                onClick={exitRace}
              >
                Exit
              </button>
            </div>
          ) : (
            <div
              className="grid max-w-md gap-4 border border-titan-ice/20 bg-titan-black p-6 shadow-[0_20px_70px_rgb(0_0_0/0.5)]"
              ref={statusMenuRef}
            >
              {sceneStatus === "context_lost" ? (
                <div className="grid gap-3" role="status" aria-live="polite">
                  <p className="text-2xl font-bold uppercase leading-none text-titan-hazard">
                    Restoring graphics
                  </p>
                  <p className="text-sm text-titan-ice/78">
                    The race is safely paused while the browser restores the
                    graphics context.
                  </p>
                </div>
              ) : (
                <div className="grid gap-3" role="alert" aria-live="assertive">
                  <p className="text-2xl font-bold uppercase leading-none text-titan-hazard">
                    {sceneFailureCode?.startsWith("webgl_")
                      ? "Unable to continue the race"
                      : "Unable to start the race"}
                  </p>
                  <p className="text-sm text-titan-ice/78">
                    {sceneFailureCode?.startsWith("webgl_")
                      ? "Graphics could not be restored. Reload the app, or return to mode selection."
                      : "The kart physics engine could not load. Reload the app, or return to mode selection."}
                  </p>
                </div>
              )}
              <div className="flex flex-wrap justify-center gap-3">
                {sceneStatus === "failed" ? (
                  <button
                    type="button"
                    className="titan-button titan-button-primary"
                    data-controller-default="true"
                    onClick={() => window.location.reload()}
                  >
                    Reload
                  </button>
                ) : null}
                <button
                  type="button"
                  className="titan-button titan-button-secondary"
                  data-controller-default={
                    sceneStatus !== "failed" ? "true" : undefined
                  }
                  onClick={exitRace}
                >
                  Exit
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
}

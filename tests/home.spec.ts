import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  chooseCourse,
  chooseKart,
  chosenKart,
  startSoloRace,
} from "./helpers/home-flow";

import {
  FALLS_VIEW_PARK_DOCUMENT,
  getCourseStartTransform,
  LONGERON_CROSSING_DOCUMENT,
  ROUGH_COURSE_DOCUMENT,
} from "../src/game/course/course-document";
import {
  getCourseWaterVolumes,
  isUnderCourseWater,
} from "../src/game/course/course-water";
import { deriveKartCcdConfiguration } from "../src/game/collision/kart-collision-model";
import { createKartDevelopmentValues } from "../src/game/kart/kart-development-values";
import { DEFAULT_TIRE_SURFACE_INTERACTION } from "../src/game/kart/tire-surface-interaction";
import { createBalancedKartDocument } from "../src/game/kart/balanced-kart-document";
import { createHandlingKartDocument } from "../src/game/kart/handling-kart-document";
import { createSpeedKartDocument } from "../src/game/kart/speed-kart-document";
import {
  deriveKartSnapshot,
  type ResolvedKartSnapshot,
} from "../src/game/kart/kart-derivation";
import {
  REFERENCE_KART_MASS_SCALE,
  scaleReferenceKartLength,
} from "../src/game/kart/kart-reference-construction";
import {
  decodeGhostTrace,
  encodeGhostTrace,
  ghostTraceFromBase64,
  ghostTraceToBase64,
} from "../src/game/ghost/ghost-trace";
import type { RaceAudioDebugState } from "../src/game/audio/race-audio";
import type {
  KartDebugState,
  KartLightingDebugState,
  RaceDebugState,
} from "../src/game/testing/scene-test-adapter";
import { DEFAULT_FIXED_STEP_SECONDS } from "../src/game/runtime/fixed-step-clock";
import { CURRENT_PHYSICS_VERSION } from "../src/game/physics/physics-version";

import {
  PHYSICS_GROUP,
  PHYSICS_MASK,
} from "../src/game/physics/collision-groups";

const BALANCED_KART_DOCUMENT = createBalancedKartDocument();
const BALANCED_KART_SNAPSHOT = deriveKartSnapshot(BALANCED_KART_DOCUMENT);
const HANDLING_KART_DOCUMENT = createHandlingKartDocument();
const HANDLING_KART_SNAPSHOT = deriveKartSnapshot(HANDLING_KART_DOCUMENT);
const SPEED_KART_DOCUMENT = createSpeedKartDocument();
const SPEED_KART_SNAPSHOT = deriveKartSnapshot(SPEED_KART_DOCUMENT);
const BALANCED_KART_DEVELOPMENT_VALUES = createKartDevelopmentValues(
  BALANCED_KART_SNAPSHOT.physicalProfile,
  BALANCED_KART_SNAPSHOT.registryReferences.tireCompound,
);
const BALANCED_KART_CONTACT_PLANE_Y =
  BALANCED_KART_SNAPSHOT.geometry.wheelStations.reduce(
    (sum, wheel) => sum + wheel.position.y - wheel.radius,
    0,
  ) / BALANCED_KART_SNAPSHOT.geometry.wheelStations.length;
const BALANCED_KART_UPRIGHT_ROOT_HEIGHT =
  BALANCED_KART_SNAPSHOT.massProperties.centerOfMass.y -
  BALANCED_KART_CONTACT_PLANE_Y;
const BALANCED_KART_CCD_CONFIGURATION = deriveKartCcdConfiguration({
  smallestRelevantCrossSection:
    BALANCED_KART_SNAPSHOT.geometry.smallestRelevantCrossSection,
});
// The kart's leading collision face, including the derived wheel guard.
function getBalancedCollisionHalfExtent(axis: "x" | "z") {
  const { wheelGuard } = BALANCED_KART_SNAPSHOT.geometry;
  return Math.max(
    Math.abs(wheelGuard.transform.position[axis]) + wheelGuard.size[axis] / 2,
    ...BALANCED_KART_SNAPSHOT.geometry.collisionCompound.map((primitive) => {
      const geometryHalfExtent =
        primitive.shape === "box"
          ? primitive.size[axis] / 2
          : primitive.axis === axis
            ? primitive.height / 2
            : primitive.radius;
      return Math.abs(primitive.transform.position[axis]) + geometryHalfExtent;
    }),
  );
}
const BALANCED_KART_COLLISION_HALF_EXTENT_Z =
  getBalancedCollisionHalfExtent("z");
const CCD_THIN_WALL_NEAR_FACE_X = -32.95;
const CCD_THIN_WALL_APPROACH_SPEED = 20.4;
const CCD_THIN_WALL_APPROACH_CENTER_X =
  CCD_THIN_WALL_NEAR_FACE_X + BALANCED_KART_COLLISION_HALF_EXTENT_Z;
// Fast steps are substepped so no kart point travels more than 5 cm per
// substep; contact overlap stays within that margin at any start offset.
const CCD_THIN_WALL_MAXIMUM_CONTACT_PENETRATION = 0.05;
const CCD_THIN_WALL_MAXIMUM_FLOOR_SINK = 0.05;
const CCD_THIN_WALL_START_OFFSETS = 5;
// Keep the established runtime-fixture coordinate name while sourcing it from
// the authored default rather than the removed transitional construction.
const REFERENCE_KART_UPRIGHT_ROOT_HEIGHT = BALANCED_KART_UPRIGHT_ROOT_HEIGHT;

/** Degrees between an orientation and a pure yaw about +Y. */
function angleFromYawDegrees(
  rotation: { w: number; x: number; y: number; z: number },
  yawDegrees: number,
) {
  const half = (yawDegrees * Math.PI) / 360;
  const [c, s] = [Math.cos(half), Math.sin(half)];
  // conjugate(yaw) * rotation
  const w = c * rotation.w + s * rotation.y;
  const x = c * rotation.x - s * rotation.z;
  const y = c * rotation.y - s * rotation.w;
  const z = c * rotation.z + s * rotation.x;
  return (2 * Math.atan2(Math.hypot(x, y, z), Math.abs(w)) * 180) / Math.PI;
}

async function waitForSceneReady(canvas: Locator) {
  await expect(canvas).toHaveAttribute("data-scene-ready", "true");
}

async function setStandardTestGamepad(
  page: Page,
  {
    axes = [0, 0, 0, 0],
    buttons: buttonValues = {},
  }: {
    axes?: number[];
    buttons?: Record<number, number>;
  } = {},
) {
  await page.evaluate(
    ({ axes: nextAxes, buttonValues: nextButtonValues }) => {
      const buttons = Array.from({ length: 17 }, (_, index) => {
        const value = nextButtonValues[index] ?? 0;
        return { pressed: value > 0, touched: value > 0, value };
      });
      const testWindow = window as typeof window & {
        __TR_GAMEPADS__?: Gamepad[];
      };
      testWindow.__TR_GAMEPADS__ = [
        {
          axes: nextAxes,
          buttons,
          connected: true,
          id: "Automated standard controller",
          index: 0,
          mapping: "standard",
          timestamp: performance.now(),
        } as unknown as Gamepad,
      ];
    },
    { axes, buttonValues },
  );
}

// Release on the browser's focus event so slow WebGL frames cannot turn one
// intended D-pad press into a held navigation repeat before the test observes it.
async function focusWithStandardTestGamepadButton(
  target: Locator,
  index: number,
) {
  await target.evaluate(
    (element, buttonIndex) =>
      new Promise<void>((resolve) => {
        const buttons = (
          window as typeof window & { __TR_GAMEPADS__?: Gamepad[] }
        ).__TR_GAMEPADS__?.[0]?.buttons as GamepadButton[] | undefined;
        if (!buttons) throw new Error("Missing test gamepad");
        element.addEventListener(
          "focus",
          () => {
            buttons[buttonIndex] = { pressed: false, touched: false, value: 0 };
            resolve();
          },
          { once: true },
        );
        buttons[buttonIndex] = { pressed: true, touched: true, value: 1 };
      }),
    index,
  );
}

async function installStandardGamepadFixture(page: Page) {
  await page.addInitScript(() => {
    const testWindow = window as typeof window & {
      __TR_GAMEPADS__?: Gamepad[];
    };
    testWindow.__TR_GAMEPADS__ = [];
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => testWindow.__TR_GAMEPADS__ ?? [],
    });
  });
}

async function disconnectStandardTestGamepad(page: Page) {
  await page.evaluate(() => {
    const testWindow = window as typeof window & {
      __TR_GAMEPADS__?: Gamepad[];
    };
    testWindow.__TR_GAMEPADS__ = [];
    window.dispatchEvent(new Event("gamepaddisconnected"));
  });
}

async function getKartScreenPoint(canvas: Locator) {
  await waitForSceneReady(canvas);
  return canvas.evaluate(
    (element) =>
      new Promise<{ x: number; y: number } | null>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("getKartScreenPoint", {
            detail: { respond: resolve },
          }),
        );
      }),
  );
}

async function getCollisionDebugState(canvas: Locator) {
  await waitForSceneReady(canvas);

  return canvas.evaluate(
    (element) =>
      new Promise<{
        barrelCollisionAxis: number | null;
        barrelCollisionHeight: number | null;
        barrelCollisionRadius: number | null;
        barrelMaterialMapped: boolean;
        barrelPhysicsFriction: number | null;
        barrelPhysicsGroup: number | null;
        barrelPhysicsMask: number | null;
        barrelPhysicsRestitution: number | null;
        courseDoors: Array<{
          id: string;
          lampLit: boolean;
          opened: boolean;
          openAngle: number;
        }>;
        courseEntityCount: number;
        coursePark: { colliders: number; draws: number };
        directionalLightCount: number;
        groundCollisionHalfExtentX: number | null;
        groundCollisionOffsetY: number | null;
        groundCollisionShape: string | null;
        groundIsDrivable: boolean;
        sunCastsShadows: boolean | null;
        sunDirection: { x: number; y: number; z: number } | null;
        sunLinearColor: { b: number; g: number; r: number } | null;
        sunShadowResolution: number | null;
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
      }>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("getCollisionDebugState", {
            detail: {
              respond: resolve,
            },
          }),
        );
      }),
  );
}

async function getCameraDebugState(canvas: Locator) {
  await waitForSceneReady(canvas);

  return canvas.evaluate(
    (element) =>
      new Promise<{
        airborneBlend: number;
        angularSpeed: number;
        cameraPosition: { x: number; y: number; z: number };
        chaseHeading: { x: number; y: number; z: number };
        desiredPosition: { x: number; y: number; z: number };
        fov: number;
        forwardSpeed: number;
        firstPerson: boolean;
        impactOffset: { x: number; y: number; z: number };
        lookingBehind: boolean;
        lookTarget: { x: number; y: number; z: number };
        maximumSpeed: number;
        obstructed: boolean;
        obstructionDistance: number | null;
        nearClip: number;
        planarSpeed: number;
        shownPosition: { x: number; y: number; z: number };
        signedSlipDegrees: number;
        snapCount: number;
        stabilizationBlend: number;
        trailingDistance: number;
        uprightness: number;
      }>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("getCameraDebugState", {
            detail: { respond: resolve },
          }),
        );
      }),
  );
}

async function getCollisionResponseDebugState(canvas: Locator) {
  await waitForSceneReady(canvas);

  return canvas.evaluate(
    (element) =>
      new Promise<{
        ccdMotionThreshold: number | null;
        ccdSweptSphereRadius: number | null;
        contactedEntityNames: string[];
        impactFrameCount: number;
        maximumAngularSpeedAfterImpact: number;
        maximumApproachSpeed: number;
        maximumImpulse: number;
        maximumPhysicsSubsteps: number;
        postLinearVelocity: { x: number; y: number; z: number };
        preLinearVelocity: { x: number; y: number; z: number };
      }>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("getCollisionResponseDebugState", {
            detail: { respond: resolve },
          }),
        );
      }),
  );
}

async function getAudioDebugState(canvas: Locator) {
  return canvas.evaluate(
    (element) =>
      new Promise<RaceAudioDebugState | null>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("getAudioDebugState", {
            detail: { respond: resolve },
          }),
        );
      }),
  );
}

async function getKartDebugState(canvas: Locator) {
  await waitForSceneReady(canvas);

  return canvas.evaluate(
    (element) =>
      new Promise<KartDebugState>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("getKartDebugState", {
            detail: {
              respond: resolve,
            },
          }),
        );
      }),
  );
}

async function getKartLightingDebugState(canvas: Locator) {
  await waitForSceneReady(canvas);

  return canvas.evaluate(
    (element) =>
      new Promise<KartLightingDebugState>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("getKartLightingDebugState", {
            detail: { respond: resolve },
          }),
        );
      }),
  );
}

async function rebuildKartBatches(canvas: Locator) {
  await waitForSceneReady(canvas);

  return canvas.evaluate(
    (element) =>
      new Promise<boolean>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("rebuildKartBatches", {
            detail: { respond: resolve },
          }),
        );
      }),
  );
}

async function getPresentationDebugState(canvas: Locator) {
  await waitForSceneReady(canvas);

  return canvas.evaluate(
    (element) =>
      new Promise<{
        cameraTrackedPosition: { x: number; y: number; z: number };
        physicsPosition: { x: number; y: number; z: number };
        visualPosition: { x: number; y: number; z: number };
      }>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("getPresentationDebugState", {
            detail: { respond: resolve },
          }),
        );
      }),
  );
}

async function getGhostDebugState(canvas: Locator) {
  await waitForSceneReady(canvas);

  return canvas.evaluate(
    (element) =>
      new Promise<{
        batchedTwice: number;
        finishMicroseconds: number | null;
        visible: boolean;
      }>(
        (resolve) => {
          element.dispatchEvent(
            new CustomEvent("getGhostDebugState", {
              detail: { respond: resolve },
            }),
          );
        },
      ),
  );
}

async function getGhostRecording(canvas: Locator) {
  await waitForSceneReady(canvas);

  return canvas.evaluate(
    (element) =>
      new Promise<string | null>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("getGhostRecording", {
            detail: { respond: resolve },
          }),
        );
      }),
  );
}

async function getRaceDebugState(canvas: Locator) {
  await waitForSceneReady(canvas);

  return canvas.evaluate(
    (element) =>
      new Promise<RaceDebugState>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("getRaceDebugState", {
            detail: { respond: resolve },
          }),
        );
      }),
  );
}

async function setRaceDebugMovement(
  canvas: Locator,
  previousPosition: { x: number; y: number; z: number },
  currentPosition: { x: number; y: number; z: number },
  preserveMotion = false,
) {
  await waitForSceneReady(canvas);
  await canvas.evaluate(
    (element, movement) => {
      element.dispatchEvent(
        new CustomEvent("setRaceDebugMovement", { detail: movement }),
      );
    },
    { currentPosition, preserveMotion, previousPosition },
  );
}

async function requestRaceRecovery(canvas: Locator) {
  await waitForSceneReady(canvas);
  await canvas.evaluate((element) => {
    element.dispatchEvent(new CustomEvent("requestRaceRecovery"));
  });
}

async function setKartDebugPose(
  canvas: Locator,
  pose: {
    angularVelocity?: { x: number; y: number; z: number };
    ccdEnabled?: boolean;
    linearVelocity?: { x: number; y: number; z: number };
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number };
  },
) {
  await waitForSceneReady(canvas);

  await canvas.evaluate((element, requestedPose) => {
    element.dispatchEvent(
      new CustomEvent("setKartDebugPose", {
        detail: {
          pose: requestedPose,
        },
      }),
    );
  }, pose);
}

async function setSimulationPaused(canvas: Locator, paused: boolean) {
  await waitForSceneReady(canvas);
  await canvas.evaluate((element, requestedPaused) => {
    element.dispatchEvent(
      new CustomEvent("setSimulationPaused", {
        detail: { paused: requestedPaused },
      }),
    );
  }, paused);
}

// Pauses the race from inside the page the moment its scene reports ready,
// before its first frame. Slow software-WebGL frames otherwise let the
// countdown run out before a test's own pause request arrives. Also records
// whether a loading screen still covered the race then.
async function pauseSimulationWhenSceneReady(page: Page) {
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const canvas = document.querySelector(
        "[data-testid='solo-time-trial-canvas'][data-scene-ready='true']",
      );
      if (!canvas) return;
      observer.disconnect();
      (window as { coveredAtSceneReady?: boolean }).coveredAtSceneReady =
        document.querySelector(
          "[data-testid='course-loading-screen']:not([data-leaving='true'])",
        ) !== null;
      canvas.dispatchEvent(
        new CustomEvent("setSimulationPaused", { detail: { paused: true } }),
      );
    });
    observer.observe(document.body, {
      attributeFilter: ["data-scene-ready"],
      subtree: true,
    });
  });
}

async function resetKart(canvas: Locator) {
  await waitForSceneReady(canvas);
  await canvas.evaluate((element) => {
    element.dispatchEvent(new CustomEvent("resetKart"));
  });
}

async function stepSimulation(canvas: Locator, steps = 1) {
  await canvas.evaluate((element, requestedSteps) => {
    element.dispatchEvent(
      new CustomEvent("stepSimulation", {
        detail: { steps: requestedSteps },
      }),
    );
  }, steps);
}

async function stepSimulationWithKartSamples(canvas: Locator, steps: number) {
  return canvas.evaluate(
    (element, requestedSteps) =>
      new Promise<KartDebugState[]>((resolve) => {
        element.dispatchEvent(
          new CustomEvent("stepSimulationWithKartSamples", {
            detail: { respond: resolve, steps: requestedSteps },
          }),
        );
      }),
    steps,
  );
}

async function advanceRaceToRacing(canvas: Locator) {
  await setSimulationPaused(canvas, true);
  const countdown = await getRaceDebugState(canvas);
  const steps =
    Math.ceil(
      countdown.countdownRemainingMicroseconds /
        (DEFAULT_FIXED_STEP_SECONDS * 1_000_000),
    ) + 1;

  await stepSimulation(canvas, steps);
  // Software WebGL steps a full course's countdown slowly.
  await expect
    .poll(async () => (await getRaceDebugState(canvas)).state, {
      timeout: 30_000,
    })
    .toBe("racing");
}

async function crossRaceTarget(
  canvas: Locator,
  target: {
    forward: { x: number; y: number; z: number };
    position: { x: number; y: number; z: number };
  },
  offset = { x: 0, y: 0, z: 0 },
  preserveMotion = false,
) {
  await setRaceDebugMovement(
    canvas,
    {
      x: target.position.x + offset.x - target.forward.x,
      y: target.position.y + offset.y - target.forward.y,
      z: target.position.z + offset.z - target.forward.z,
    },
    {
      x: target.position.x + offset.x + target.forward.x,
      y: target.position.y + offset.y + target.forward.y,
      z: target.position.z + offset.z + target.forward.z,
    },
    preserveMotion,
  );
  await stepSimulation(canvas);
  return getRaceDebugState(canvas);
}

async function useBundledCourse(page: Page, document = ROUGH_COURSE_DOCUMENT) {
  await page.route(`**/api/courses/${document.courseId}/published`, async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        courseId: document.courseId,
        document,
        publishedAt: new Date("2026-07-12T00:05:00.000Z").toISOString(),
        revision: 1,
        schemaVersion: 4,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
}

async function useBundledBalancedKart(
  page: Page,
  thumbnailAvailable = false,
) {
  await page.route("**/api/karts/official", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        karts: [
          {
            assemblerCredit: "Titan Racers",
            runtime: {
              derivationVersion: BALANCED_KART_SNAPSHOT.derivationVersion,
              document: BALANCED_KART_DOCUMENT,
              kartId: BALANCED_KART_DOCUMENT.kartId,
              publishedAt: new Date("2026-07-25T00:05:00.000Z").toISOString(),
              resolvedSnapshot: BALANCED_KART_SNAPSHOT,
              resolvedSnapshotHash: "a".repeat(64),
              revision: 1,
              schemaVersion: BALANCED_KART_DOCUMENT.schemaVersion,
              thumbnailAvailable,
            },
          },
        ],
        source: "published",
      }),
      contentType: "application/json",
      status: 200,
    });
  });
}

async function useBundledHandlingKart(page: Page) {
  await page.unroute("**/api/karts/official");
  await page.route("**/api/karts/official", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        karts: [
          {
            assemblerCredit: "Titan Racers",
            runtime: {
              derivationVersion: HANDLING_KART_SNAPSHOT.derivationVersion,
              document: HANDLING_KART_DOCUMENT,
              kartId: HANDLING_KART_DOCUMENT.kartId,
              publishedAt: new Date("2026-07-25T00:05:00.000Z").toISOString(),
              resolvedSnapshot: HANDLING_KART_SNAPSHOT,
              resolvedSnapshotHash: "f".repeat(64),
              revision: 1,
              schemaVersion: HANDLING_KART_DOCUMENT.schemaVersion,
              thumbnailAvailable: false,
            },
          },
        ],
        source: "published",
      }),
      contentType: "application/json",
      status: 200,
    });
  });
}

async function usePublishedBalancedAndSpeedKarts(page: Page) {
  return routePublishedBalancedAndSpeedKartsWithThumbnails(page, {});
}

async function routePublishedBalancedAndSpeedKartsWithThumbnails(
  page: Page,
  {
    balanced = false,
    speed = false,
  }: { balanced?: boolean; speed?: boolean },
) {
  await page.route("**/api/karts/official", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        karts: [
          {
            assemblerCredit: "Balanced Assembler",
            runtime: {
              derivationVersion: BALANCED_KART_SNAPSHOT.derivationVersion,
              document: BALANCED_KART_DOCUMENT,
              kartId: BALANCED_KART_DOCUMENT.kartId,
              publishedAt: "2026-07-25T00:05:00.000Z",
              resolvedSnapshot: BALANCED_KART_SNAPSHOT,
              resolvedSnapshotHash: "d".repeat(64),
              revision: 2,
              schemaVersion: BALANCED_KART_DOCUMENT.schemaVersion,
              thumbnailAvailable: balanced,
            },
          },
          {
            assemblerCredit: "Speed Assembler",
            runtime: {
              derivationVersion: SPEED_KART_SNAPSHOT.derivationVersion,
              document: SPEED_KART_DOCUMENT,
              kartId: SPEED_KART_DOCUMENT.kartId,
              publishedAt: "2026-07-25T00:10:00.000Z",
              resolvedSnapshot: SPEED_KART_SNAPSHOT,
              resolvedSnapshotHash: "e".repeat(64),
              revision: 3,
              schemaVersion: SPEED_KART_DOCUMENT.schemaVersion,
              thumbnailAvailable: speed,
            },
          },
        ],
        source: "published",
      }),
      contentType: "application/json",
      status: 200,
    });
  });
}

async function delayNextKartThumbnailEncoding(page: Page, delayMs: number) {
  await page.addInitScript(
    ({ height, width, waitMs }) => {
      const originalToBlob = HTMLCanvasElement.prototype.toBlob;
      let delayed = false;
      HTMLCanvasElement.prototype.toBlob = function (
        callback,
        type,
        quality,
      ) {
        if (!delayed && this.height === height && this.width === width) {
          delayed = true;
          setTimeout(() => {
            Reflect.apply(originalToBlob, this, [callback, type, quality]);
          }, waitMs);
          return;
        }
        Reflect.apply(originalToBlob, this, [callback, type, quality]);
      };
    },
    {
      height: 360,
      waitMs: delayMs,
      width: 640,
    },
  );
}

test.describe("home screen", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeEach(async ({ page }) => {
    await Promise.all([
      useBundledCourse(page),
      useBundledCourse(page, FALLS_VIEW_PARK_DOCUMENT),
      // The courses offered as a development build offers them: Falls View
      // Park published, and Longeron Crossing from its seed.
      page.route("**/api/courses", (route) =>
        route.fulfill({
          json: {
            courses: [
              {
                courseId: FALLS_VIEW_PARK_DOCUMENT.courseId,
                name: FALLS_VIEW_PARK_DOCUMENT.name,
              },
              {
                courseId: LONGERON_CROSSING_DOCUMENT.courseId,
                name: LONGERON_CROSSING_DOCUMENT.name,
              },
            ],
          },
        }),
      ),
      page.route(
        `**/api/courses/${LONGERON_CROSSING_DOCUMENT.courseId}/published`,
        (route) => route.fulfill({ json: { error: "Not found." }, status: 404 }),
      ),
      useBundledBalancedKart(page),
      // Races get no run ticket unless a test gives them one, and the
      // board has no ghosts.
      page.route("**/api/runs/tickets", (route) =>
        route.fulfill({ json: { reason: "not-eligible", ticket: null } }),
      ),
      page.route("**/api/leaderboards/*/ghost?*", (route) =>
        route.fulfill({ json: { ghost: null } }),
      ),
    ]);
  });

  test("steps from the first screen through course and kart, and back", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page.getByAltText("Titan Racers")).toBeVisible();
    await expect(page.getByRole("button", { exact: true, name: "Time Trial" })).toBeVisible();
    const utilityMenu = page.getByRole("button", {
      name: "Open utility menu",
    });
    await expect(utilityMenu).toBeVisible();
    await expect(utilityMenu).toHaveAttribute("aria-expanded", "false");
    await expect(
      page.getByRole("link", { name: "Course Editor" }),
    ).toHaveCount(0);
    await utilityMenu.click();
    await expect(
      page.getByRole("button", { name: "Close utility menu" }),
    ).toHaveAttribute("aria-expanded", "true");
    await expect(
      page.getByRole("link", { name: "Course Editor" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Kart Builder" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Profile" })).toBeVisible();
    await expect(page.locator("#home-utility-menu").getByRole("link", { exact: true, name: "Leaderboard" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Telemetry" })).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
    await page.keyboard.press("Escape");
    await expect(utilityMenu).toBeFocused();
    await expect(
      page.getByRole("link", { name: "Course Editor" }),
    ).toHaveCount(0);

    await expect(
      page.getByRole("main").getByRole("link", { name: "Leaderboard" }),
    ).toHaveAttribute("href", "/leaderboard");

    // A time trial leads through the course to the kart, which starts it.
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    const courseTitle = page.getByRole("heading", {
      name: "Choose your course",
    });
    const kartTitle = page.getByRole("heading", { name: "Choose your kart" });
    await expect(courseTitle).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Race setup" }).getByRole("listitem"),
    ).toHaveText([/Course/, /Kart/]);
    await chooseCourse(page);
    await expect(kartTitle).toBeVisible();
    await expect(chosenKart(page)).toBeFocused();
    await expect(
      page.getByRole("list", { name: "Race setup" }),
    ).toContainText("Falls View Park");
    await expect(page.getByRole("button", { name: "Start race" })).toHaveCount(0);

    // Back, the browser's back, and Escape each go back a step.
    await page.getByRole("button", { name: "Back" }).click();
    await expect(courseTitle).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { exact: true, name: "Time Trial" }),
    ).toBeFocused();
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await chooseCourse(page);
    await page.goBack();
    await expect(courseTitle).toBeVisible();

    // Escape closing the menu on a later step leaves the step as it is.
    await utilityMenu.click();
    await page.keyboard.press("Escape");
    await expect(utilityMenu).toBeFocused();
    await expect(courseTitle).toBeVisible();

    // Back from the leaderboard reopens the step, with its course, and
    // back still walks the steps before it.
    await chooseCourse(page, "Longeron Crossing");
    await expect(kartTitle).toBeVisible();
    await utilityMenu.click();
    await page
      .locator("#home-utility-menu")
      .getByRole("link", { exact: true, name: "Leaderboard" })
      .click();
    await expect(page).toHaveURL(/\/leaderboard$/);
    await page.goBack();
    await expect(kartTitle).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Race setup" }),
    ).toContainText("Longeron Crossing");
    await page.goBack();
    await expect(courseTitle).toBeVisible();
    await page.goBack();
    await expect(
      page.getByRole("button", { exact: true, name: "Time Trial" }),
    ).toBeVisible();

    // A leaderboard row's Race opens on the kart, a step past the first.
    await page.goto("/?ghost=quick_racer&from=leaderboard");
    await expect(kartTitle).toBeVisible();
    await page.goBack();
    await expect(
      page.getByRole("button", { exact: true, name: "Time Trial" }),
    ).toBeVisible();

    // While the karts load, Escape still goes back.
    await page.route("**/api/karts/official", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 4_000));
      await route.fallback();
    });
    await page.goto("/");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await chooseCourse(page);
    await expect(kartTitle).toBeVisible();
    await expect(
      page.getByRole("group", { name: "Official kart selection" }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(courseTitle).toBeVisible();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("offers each course, and races the one chosen once a kart is picked", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "The course flow only needs to run once.",
    );
    await page.goto("/");
    await expect(
      page.getByRole("button", { exact: true, name: "Time Trial" }),
    ).toContainText("Pick a course and a kart");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    const courses = page
      .getByRole("group", { name: "Course selection" })
      .getByRole("button");
    await expect(courses).toHaveText([/Falls View Park/, /Longeron Crossing/]);
    await expect(courses.first()).toHaveAttribute("aria-pressed", "true");
    await expect(courses.first()).toBeFocused();
    await chooseCourse(page, "Longeron Crossing");
    await expect(
      page.getByRole("list", { name: "Race setup" }),
    ).toContainText("Longeron Crossing");
    await page.evaluate(() => {
      (window as { __titanUiSounds?: string[] }).__titanUiSounds = [];
    });
    await chooseKart(page);
    await expect(page.getByTestId("solo-time-trial-canvas")).toHaveAttribute(
      "data-course-document-id",
      LONGERON_CROSSING_DOCUMENT.courseId,
      { timeout: 30_000 },
    );
    // The kart that starts the race sounds as a start, and only that.
    expect(
      await page.evaluate(
        () => (window as { __titanUiSounds?: string[] }).__titanUiSounds,
      ),
    ).toEqual(["start"]);

    // Leaving the race returns to the kart, the course still chosen.
    await page.goBack();
    await expect(chosenKart(page)).toBeFocused();
    await page.goBack();
    await expect(
      courses.filter({ hasText: "Longeron Crossing" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  test("offers the first course alone when the courses cannot be loaded", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "The course fallback only needs to run once.",
    );
    await page.route("**/api/courses", (route) => route.fulfill({ status: 503 }));
    await page.goto("/");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await expect(
      page.getByRole("group", { name: "Course selection" }).getByRole("button"),
    ).toHaveText([/Falls View Park/]);
  });

  test("a reopened kart step waits for the courses on offer", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "The reopened step only needs to run once.",
    );
    await page.goto("/");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await chooseCourse(page, "Longeron Crossing");
    const karts = page.getByRole("group", { name: "Official kart selection" });
    await expect(karts).toBeVisible();

    // Reloaded on the kart step, with Longeron Crossing no longer offered:
    // no kart can start a race until the courses answer, and then the race
    // is on a course that is offered.
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route("**/api/courses", async (route) => {
      await held;
      await route.fulfill({
        json: {
          courses: [
            {
              courseId: FALLS_VIEW_PARK_DOCUMENT.courseId,
              name: FALLS_VIEW_PARK_DOCUMENT.name,
            },
          ],
        },
      });
    });
    await page.reload();
    await expect(page.getByText("Loading official karts…")).toBeVisible();
    await expect(karts).toHaveCount(0);
    answer();
    await expect(karts).toBeVisible();
    await expect(page.getByText(LONGERON_CROSSING_DOCUMENT.name)).toHaveCount(0);
    await expect(
      page.getByText(FALLS_VIEW_PARK_DOCUMENT.name).first(),
    ).toBeVisible();
  });

  test("a ghost link races that racer on its course, past the course step", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(240_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "A linked course only needs racing once.",
    );
    const { start } = LONGERON_CROSSING_DOCUMENT;
    const samples = [0, 70_000_000].map((timeMicroseconds) => ({
      gate: false,
      position: start.position,
      reset: false,
      rotation: { w: 1, x: 0, y: 0, z: 0 },
      steerDegrees: 0,
      timeMicroseconds,
    }));
    const friendBest = {
      courseId: LONGERON_CROSSING_DOCUMENT.courseId,
      courseRevision: 1,
      kart: {
        centerOfMass: BALANCED_KART_SNAPSHOT.massProperties.centerOfMass,
        document: BALANCED_KART_DOCUMENT,
        wheels: BALANCED_KART_SNAPSHOT.geometry.wheelStations.map(
          ({ id, radius, steered }) => ({ id, radius, steered }),
        ),
      },
      timeMicroseconds: 70_000_000,
      trace: ghostTraceToBase64(encodeGhostTrace(samples)),
    };
    await page.route(
      `**/api/courses/${LONGERON_CROSSING_DOCUMENT.courseId}/published`,
      (route) =>
        route.fulfill({
          json: {
            courseId: LONGERON_CROSSING_DOCUMENT.courseId,
            document: LONGERON_CROSSING_DOCUMENT,
            publishedAt: new Date("2026-12-01T00:00:00.000Z").toISOString(),
            revision: 1,
            schemaVersion: 4,
          },
        }),
    );
    const racerAsked: string[] = [];
    await page.route("**/api/leaderboards/*/ghost?*", (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("best") === "racer") {
        racerAsked.push(url.pathname);
      }
      return route.fulfill({
        json: {
          ghost:
            url.pathname.includes(LONGERON_CROSSING_DOCUMENT.courseId) &&
            url.searchParams.get("racer") === "fast_friend"
              ? friendBest
              : null,
        },
      });
    });

    // A link naming no course still means Falls View Park.
    await page.goto("/?ghost=fast_friend");
    await expect(
      page.getByText(
        `@fast_friend has no time on ${FALLS_VIEW_PARK_DOCUMENT.name} yet, so you'll race the course best.`,
      ),
    ).toBeVisible();

    // From a board's Race button it opens on the kart, where the note
    // shows instead.
    await page.goto("/?ghost=fast_friend&from=leaderboard");
    await expect(
      page.getByRole("heading", { name: "Choose your kart" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        `@fast_friend has no time on ${FALLS_VIEW_PARK_DOCUMENT.name} yet, so you'll race the course best.`,
      ),
    ).toBeVisible();
    // A board's Race button for Longeron Crossing opens on the kart too,
    // with that course set.
    await page.goto(
      `/?ghost=fast_friend&course=${LONGERON_CROSSING_DOCUMENT.courseId}&from=leaderboard`,
    );
    await expect(
      page.getByRole("heading", { name: "Choose your kart" }),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Race setup" }),
    ).toContainText("Longeron Crossing");

    // One naming Longeron Crossing offers their best there, and opens on
    // the kart with the course set.
    await page.goto(
      `/?ghost=fast_friend&course=${LONGERON_CROSSING_DOCUMENT.courseId}`,
    );
    const challenge = page.getByRole("button", {
      exact: true,
      name: "Race @fast_friend's ghost",
    });
    await expect(challenge).toContainText(
      `Their best on ${LONGERON_CROSSING_DOCUMENT.name}: 1:10.000`,
    );
    await challenge.click();
    await expect(
      page.getByRole("heading", { name: "Choose your kart" }),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Race setup" }),
    ).toContainText("Longeron Crossing");
    await chooseKart(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toHaveAttribute(
      "data-course-document-id",
      LONGERON_CROSSING_DOCUMENT.courseId,
      { timeout: 30_000 },
    );
    await expect(canvas).toHaveAttribute("data-scene-ready", "true", {
      timeout: 120_000,
    });
    expect((await getGhostDebugState(canvas)).finishMicroseconds).toBe(
      70_000_000,
    );
    // Each of the four visits asked for the racer's best on its own course.
    expect(racerAsked).toEqual([
      "/api/leaderboards/falls-view-park/ghost",
      "/api/leaderboards/falls-view-park/ghost",
      "/api/leaderboards/longeron-crossing/ghost",
      "/api/leaderboards/longeron-crossing/ghost",
    ]);
  });

  test("a ghost link to a course not on offer opens plain home", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "The refused link only needs checking once.",
    );
    const racerAsked: string[] = [];
    await page.route("**/api/leaderboards/*/ghost?*", (route) => {
      racerAsked.push(new URL(route.request().url()).pathname);
      return route.fulfill({ json: { ghost: null } });
    });
    const note = page.getByText("This link's course can't be raced yet.");
    const timeTrial = page.getByRole("button", {
      exact: true,
      name: "Time Trial",
    });

    // A course that is not listed is never asked about.
    await page.goto("/?ghost=quick_racer&course=no-such-course&from=leaderboard");
    await expect(note).toBeVisible();
    await expect(timeTrial).toBeVisible();
    await expect(page.getByRole("button", { name: /^Race @/ })).toHaveCount(0);
    expect(racerAsked).toEqual([]);

    // A listed course not offered to this player is refused once the
    // offered courses answer, even from a leaderboard row.
    await page.route("**/api/courses", (route) =>
      route.fulfill({
        json: {
          courses: [
            {
              courseId: FALLS_VIEW_PARK_DOCUMENT.courseId,
              name: FALLS_VIEW_PARK_DOCUMENT.name,
            },
          ],
        },
      }),
    );
    await page.goto(
      `/?ghost=quick_racer&course=${LONGERON_CROSSING_DOCUMENT.courseId}&from=leaderboard`,
    );
    await expect(note).toBeVisible();
    await expect(timeTrial).toBeVisible();
    await expect(page.getByRole("button", { name: /^Race @/ })).toHaveCount(0);
    await timeTrial.click();
    await expect(
      page.getByRole("group", { name: "Course selection" }).getByRole("button"),
    ).toHaveText([/Falls View Park/]);
  });

  test("keeps the Ghost setting from home's menu on this device", async ({
    page,
  }) => {
    await page.goto("/");
    const openGhost = async () => {
      await page.getByRole("button", { name: "Open utility menu" }).click();
      return page
        .locator("#home-utility-menu")
        .getByRole("radiogroup", { name: "Ghost" });
    };
    let ghost = await openGhost();
    const checked = () =>
      ghost.locator('[role="radio"][aria-checked="true"]');
    await expect(ghost.getByRole("radio")).toHaveText([
      "Course best",
      "Your best",
      "Off",
    ]);
    await expect(checked()).toHaveText("Course best");
    // One Tab stop, on the choice; arrows move it along.
    await expect(ghost.getByRole("radio", { name: "Your best" })).toHaveAttribute(
      "tabindex",
      "-1",
    );
    await ghost.getByRole("radio", { name: "Your best" }).click();
    await expect(checked()).toHaveText("Your best");
    await page.keyboard.press("ArrowRight");
    await expect(checked()).toHaveText("Off");
    await expect(ghost.getByRole("radio", { name: "Off" })).toBeFocused();
    const box = await ghost.getByRole("radio", { name: "Off" }).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);

    // Each choice outlasts a reload.
    for (const choice of ["Off", "Course best", "Your best"]) {
      await ghost.getByRole("radio", { name: choice }).click();
      await page.reload();
      ghost = await openGhost();
      await expect(checked()).toHaveText(choice);
    }
  });

  test("Multiplayer creates a room or joins one by its code", async ({
    page,
  }) => {
    await page.goto("/");
    // The first screen's three, in order.
    await expect(
      page.getByRole("main").locator(".home-menu-item"),
    ).toHaveText([/Time Trial/, /Multiplayer/, /Leaderboard/]);
    await page.getByRole("button", { exact: true, name: "Multiplayer" }).click();
    await expect(
      page.getByRole("heading", { name: "Multiplayer" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Create room/ })).toBeFocused();

    // A code is typed in either case; one that can't be a code goes nowhere,
    // as does one with a character too many.
    const code = page.getByLabel("Join with a code");
    for (const wrong of ["AB1CD", "Ab2cD7"]) {
      await code.fill(wrong);
      await page.getByRole("button", { exact: true, name: "Join" }).click();
      await expect(code).toHaveAccessibleDescription(
        "That isn't a room code. Check it and try again.",
      );
    }
    // Escape from the field goes back, as from the step's choices.
    await code.press("Escape");
    await page.getByRole("button", { exact: true, name: "Multiplayer" }).click();
    await code.fill(" Ab2 cD ");
    await code.press("Enter");
    // The room checks someone is in it before letting this page in.
    await expect(page).toHaveURL(/\/room\/ab2cd\?join=code$/);

    // Back comes back to the step, as does a reload, and back again to the
    // first screen.
    await page.goBack();
    await expect(page.getByRole("button", { name: /Create room/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: /Create room/ })).toBeFocused();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { exact: true, name: "Multiplayer" }).click();
    await page.getByRole("button", { name: /Create room/ }).click();
    // A new room, which the room checks no one is using.
    await expect(page).toHaveURL(/\/room\/[a-z2-9]{5}\?join=new$/);
  });

  test("plays menu sounds, keeps one volume, and goes quiet with Sound effects off", async ({
    page,
  }) => {
    await page.goto("/");
    const sounds = () =>
      page.evaluate(
        () => (window as { __titanUiSounds?: string[] }).__titanUiSounds ?? [],
      );
    // A first click on no control starts sound and makes none. Moves are
    // skipped until the audio runs, then sound; once one does, start over.
    await page.mouse.click(4, 300);
    expect(await sounds()).toEqual([]);
    let down = true;
    await expect
      .poll(async () => {
        await page.keyboard.press(down ? "ArrowDown" : "ArrowUp");
        down = !down;
        return (await sounds()).length;
      })
      .toBeGreaterThan(0);
    await page.evaluate(() => {
      (window as { __titanUiSounds?: string[] }).__titanUiSounds = [];
    });
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await expect.poll(sounds).toEqual(["confirm"]);
    await page.keyboard.press("Escape");
    await expect.poll(sounds).toEqual(["confirm", "back"]);
    await page.keyboard.press("ArrowDown");
    await expect.poll(sounds).toEqual(["confirm", "back", "move"]);

    // One volume for race and menu sound, in tenths, kept on the device
    // beside the switch.
    await page.getByRole("button", { name: "Open utility menu" }).click();
    const volume = page.getByRole("group", { name: "Volume" });
    await expect(volume.getByRole("status")).toHaveText("100%");
    await volume.getByRole("button", { name: "Lower volume" }).click();
    await volume.getByRole("button", { name: "Lower volume" }).click();
    await expect(volume.getByRole("status")).toHaveText("80%");
    expect(
      await page.evaluate(() =>
        JSON.parse(window.localStorage.getItem("titan-racers.sound.v1") ?? "null"),
      ),
    ).toEqual({ effects: true, volume: 0.8 });
    await expect.poll(async () => (await sounds()).slice(-2)).toEqual([
      "toggle",
      "toggle",
    ]);

    // With Sound effects off, the menus are silent.
    await page.getByRole("switch", { name: "Sound effects" }).click();
    const quietFrom = (await sounds()).length;
    await page.keyboard.press("Escape");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await expect(
      page.getByRole("heading", { name: "Choose your course" }),
    ).toBeVisible();
    expect((await sounds()).length).toBe(quietFrom);
    expect(
      await page.evaluate(() =>
        JSON.parse(window.localStorage.getItem("titan-racers.sound.v1") ?? "null"),
      ),
    ).toEqual({ effects: false, volume: 0.8 });
  });

  test("offers Sign out while signed in, else Sign in", async ({ page }) => {
    let signedIn = true;
    await page.route("**/api/auth/get-session", (route) =>
      route.fulfill({
        json: signedIn ? { session: { id: "session" }, user: { id: "racer" } } : null,
      }),
    );
    await page.route("**/api/auth/sign-out", (route) => {
      signedIn = false;
      return route.fulfill({ json: { success: true } });
    });
    // An admin also gets the dashboard.
    await page.route("**/api/admin", (route) =>
      route.fulfill({ json: { admin: true } }),
    );
    await page.goto("/");

    const utilityMenu = page.getByRole("button", { name: "Open utility menu" });
    await utilityMenu.click();
    await expect(page.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "href",
      "/admin",
    );
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(utilityMenu).toBeFocused();
    expect(signedIn).toBe(false);
    await utilityMenu.click();
    // Signing in returns to home, not the profile.
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2F",
    );
    await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Dashboard" })).toHaveCount(0);
  });

  test("renews the session on each visit and asks before signing out a racer kept only in this browser", async ({
    page,
  }) => {
    let sessionChecks = 0;
    let signOuts = 0;
    let loginMethods: unknown[] = [{ id: "google", kind: "google", label: "Google" }];
    let profileChecks = 0;
    let sessionGate: Promise<void> | null = null;
    let openSessionGate = () => {};
    await page.route("**/api/auth/get-session", async (route) => {
      sessionChecks += 1;
      if (sessionGate) await sessionGate;
      return route.fulfill({
        json: { session: { id: "session" }, user: { id: "racer", isAnonymous: true } },
      });
    });
    await page.route("**/api/admin", (route) => route.fulfill({ json: { admin: false } }));
    await page.route("**/api/profile", (route) => {
      profileChecks += 1;
      return route.fulfill({
        json: { loginMethods, status: "complete", username: "nova_racer" },
      });
    });
    await page.route("**/api/auth/sign-out", (route) => {
      signOuts += 1;
      return route.fulfill({ json: { success: true } });
    });
    await page.goto("/");
    await expect.poll(() => sessionChecks).toBe(1);

    // A racer who started here but added Google signs out straight away.
    const utilityMenu = page.getByRole("button", { name: "Open utility menu" });
    await utilityMenu.click();
    await expect.poll(() => profileChecks).toBe(1);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(utilityMenu).toBeFocused();
    expect(signOuts).toBe(1);

    // Reopened after another tab switched to a racer kept only here: no
    // Sign out is offered until the menu has checked again.
    loginMethods = [];
    sessionGate = new Promise((resolve) => (openSessionGate = resolve));
    await utilityMenu.click();
    await expect.poll(() => sessionChecks).toBe(3);
    await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
    sessionGate = null;
    openSessionGate();
    await page.getByRole("button", { name: "Sign out" }).click();
    const confirm = page.getByRole("group", { name: /Sign out and lose this account/ });
    await expect(confirm.getByRole("button", { name: "Keep racing" })).toBeFocused();
    await confirm.getByRole("button", { name: "Keep racing" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sign out" })).toBeFocused();
    expect(signOuts).toBe(1);

    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("button", { name: "Sign out anyway" }).click();
    await expect(utilityMenu).toBeFocused();
    expect(signOuts).toBe(2);
  });

  test("selects and races only currently published official karts", async ({
    page,
  }) => {
    await usePublishedBalancedAndSpeedKarts(page);

    await page.goto("/");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await chooseCourse(page);
    const selection = page.getByRole("group", {
      name: "Official kart selection",
    });
    const balanced = selection
      .getByRole("button")
      .filter({ hasText: "Balanced Kart" });
    const speed = selection
      .getByRole("button")
      .filter({ hasText: "Speed Kart" });

    await expect(balanced).toContainText("Assembled by Balanced Assembler");
    await expect(speed).toContainText("Assembled by Speed Assembler");
    await expect(selection).not.toContainText("Handling Kart");
    await expect(
      balanced.locator('[data-kart-thumbnail-source="generated"]'),
    ).toBeVisible();
    await expect(
      speed.locator('[data-kart-thumbnail-source="generated"]'),
    ).toBeVisible();
    await expect(balanced).toHaveAttribute("aria-pressed", "true");
    await speed.click();
    await expect(page.getByTestId("solo-time-trial-canvas")).toHaveAttribute(
      "data-kart-document-name",
      "Speed Kart",
      { timeout: 30_000 },
    );
    // Leaving the race returns to the kart step, the kart raced chosen.
    await page.goBack();
    await expect(speed).toHaveAttribute("aria-pressed", "true");
    await expect(speed).toBeFocused();
  });

  test("selects and races a published kart with a controller", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile",
      "Controller desktop fixture.",
    );

    await installStandardGamepadFixture(page);
    await usePublishedBalancedAndSpeedKarts(page);
    await page.goto("/");
    await expect(
      page.locator('[data-controller-menu-ready="true"]'),
    ).toHaveCount(1);
    const press = async (button: number) => {
      await setStandardTestGamepad(page);
      await page.waitForTimeout(50);
      await setStandardTestGamepad(page, { buttons: { [button]: 1 } });
      await page.waitForTimeout(50);
      // Released at once, so a slow frame cannot hold it into a repeat.
      await setStandardTestGamepad(page);
    };

    // Confirm takes Time Trial, which is focused first.
    await press(0);
    // The chosen course's card is focused; confirm takes it.
    await expect(
      page
        .getByRole("group", { name: "Course selection" })
        .getByRole("button", { name: /Falls View Park/ }),
    ).toBeFocused();
    await press(0);
    const speed = page
      .getByRole("group", { name: "Official kart selection" })
      .getByRole("button")
      .filter({ hasText: "Speed Kart" });
    await expect(speed).toBeVisible();
    // Back returns a step, and confirm comes forward again.
    await press(1);
    await expect(
      page.getByRole("heading", { name: "Choose your course" }),
    ).toBeVisible();
    await press(0);
    await press(15);
    await expect(speed).toBeFocused();
    // Confirming a kart starts the race.
    await press(0);

    // A first race's setup can hold the page for seconds under software
    // WebGL.
    await expect(page.getByTestId("solo-time-trial-canvas")).toHaveAttribute(
      "data-kart-document-name",
      "Speed Kart",
      { timeout: 30_000 },
    );
  });

  test("does not restore intentionally unpublished official karts", async ({
    page,
  }) => {
    await page.route("**/api/karts/official", async (route) => {
      await route.fulfill({
        body: JSON.stringify({ karts: [], source: "published" }),
        contentType: "application/json",
        status: 200,
      });
    });

    await page.goto("/");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await expect(
      page.getByText("No official karts are currently published."),
    ).toBeVisible();
    await expect(
      page.getByRole("group", { name: "Official kart selection" }),
    ).toHaveCount(0);
  });

  test("opens the full-screen solo time trial canvas", async ({
    page,
  }, testInfo) => {
    // The course is loaded before the tap, and a test draws no loading
    // screen to wait for, so the race builds its scene inside the click.
    // Under software WebGL that holds the page some ten seconds longer.
    testInfo.setTimeout(90_000);
    const browserErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") browserErrors.push(message.text());
    });
    page.on("pageerror", (error) => browserErrors.push(error.message));
    await page.goto("/");

    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toBeVisible();

    const box = await canvas.boundingBox();
    const viewport = page.viewportSize();

    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    expect(Math.round(box?.width ?? 0)).toBe(viewport?.width);
    expect(Math.round(box?.height ?? 0)).toBe(viewport?.height);

    // Back leaves the race for the kart, and back again reaches the course.
    await page.goBack();
    await expect(canvas).toHaveCount(0);
    await expect(chosenKart(page)).toBeFocused();
    await page.goBack();
    await expect(
      page.getByRole("heading", { name: "Choose your course" }),
    ).toBeVisible();
    expect(browserErrors).toEqual([]);
  });

  test("keeps a late thumbnail fallback isolated from race startup", async ({
    page,
  }) => {
    const browserErrors: string[] = [];
    let requestedRevision: string | null = null;
    page.on("console", (message) => {
      if (message.type() === "error") browserErrors.push(message.text());
    });
    page.on("pageerror", (error) => browserErrors.push(error.message));
    await delayNextKartThumbnailEncoding(page, 500);
    await routePublishedBalancedAndSpeedKartsWithThumbnails(page, {
      balanced: true,
    });
    await page.route(
      "**/api/karts/balanced-kart/thumbnail?revision=2",
      async (route) => {
        requestedRevision = new URL(route.request().url()).searchParams.get(
          "revision",
        );
        await new Promise((resolve) => setTimeout(resolve, 150));
        await route.abort("failed");
      },
    );

    await page.goto("/");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await chooseCourse(page);
    await expect(
      page.locator('[data-kart-thumbnail-source="persisted"]').first(),
    ).toBeVisible();
    await expect(
      page.locator('[data-kart-thumbnail-source="rendering"]').first(),
    ).toBeVisible();
    await expect.poll(() => requestedRevision).toBe("2");
    await chooseKart(page);
    await expect(page.getByTestId("solo-time-trial-canvas")).toBeVisible({
      timeout: 30_000,
    });
    expect(browserErrors.join("\n")).not.toMatch(
      /syncHierarchy|__destroy__|Unable to render kart thumbnail/,
    );
  });

  test("releases a thumbnail pause when home unmounts during queue drain", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "Client-navigation lifecycle coverage only needs one browser fixture.",
    );
    // Long enough to outlast the steps to the race.
    await delayNextKartThumbnailEncoding(page, 2_000);
    // Bundled karts have no stored images, so every card renders locally.
    await page.route("**/api/karts/official", (route) =>
      route.fulfill({ status: 503 }),
    );
    await page.goto("/");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await chooseCourse(page);
    await expect(
      page.locator('[data-kart-thumbnail-source="rendering"]').first(),
    ).toBeVisible();
    // Leaves while the race waits for the picture being drawn.
    await chooseKart(page);
    await page.getByRole("button", { name: "Open utility menu" }).click();
    await page.getByRole("link", { name: "Profile" }).click();
    await expect(page).toHaveURL(/\/profile$/);

    // Back reopens the kart step it left from.
    await page.goBack();
    await expect(page).toHaveURL("/");
    await expect(
      page.getByRole("heading", { name: "Choose your kart" }),
    ).toBeVisible();
    // Queued local renders drain one PlayCanvas application at a time.
    await expect(
      page.locator('[data-kart-thumbnail-source="generated"]').first(),
    ).toBeVisible({ timeout: 15_000 });
  });

  test("shows locale-aware speed in the race HUD", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "The browser speed readout only needs one rendered locale fixture.",
    );
    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await setSimulationPaused(canvas, true);
    const kart = await getKartDebugState(canvas);
    await setKartDebugPose(canvas, {
      linearVelocity: {
        x: kart.forward.x * 10,
        y: 0,
        z: kart.forward.z * 10,
      },
      position: { x: kart.x, y: kart.y, z: kart.z },
      rotation: {
        x: kart.rotationX,
        y: kart.rotationY,
        z: kart.rotationZ,
      },
    });
    await stepSimulation(canvas);

    await expect(page.getByTestId("race-speed")).toHaveText("22mph");
    await expect(
      page.getByLabel("Speed 22 mph", { exact: true }),
    ).toBeVisible();
  });

  test("races Falls View Park as the solo course through two laps", async ({
    page,
  }, testInfo) => {
    // Software WebGL renders every stepped frame on the CPU, under all of
    // the course's floodlights and through the tunnel's berm; a small
    // viewport keeps it quick.
    testInfo.setTimeout(300_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "Solo course progression only needs to run once.",
    );
    await page.setViewportSize({ height: 270, width: 480 });
    const requested: string[] = [];
    await page.route("**/api/courses/*/published", async (route) => {
      requested.push(new URL(route.request().url()).pathname);
      await route.fulfill({
        body: JSON.stringify({ error: "Published course not found." }),
        contentType: "application/json",
        status: 404,
      });
    });

    await page.goto("/");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await waitForSceneReady(canvas);

    // Unpublished, it falls back to the bundled seed: asked for when the
    // course was chosen, and again at the tap.
    expect(requested).toEqual([
      "/api/courses/falls-view-park/published",
      "/api/courses/falls-view-park/published",
    ]);
    await expect(canvas).toHaveAttribute(
      "data-course-document-id",
      "falls-view-park",
    );
    // With no loading screen the park is built before the first frame.
    expect((await getCollisionDebugState(canvas)).coursePark).toEqual({
      colliders: 155,
      draws: 7,
    });

    await advanceRaceToRacing(canvas);
    const { checkpoints, start } = FALLS_VIEW_PARK_DOCUMENT;
    const startYaw = (start.rotation.y * Math.PI) / 180;
    const startTarget = {
      forward: { x: -Math.sin(startYaw), y: 0, z: -Math.cos(startYaw) },
      position: {
        ...start.position,
        y: start.position.y + start.gateHalfExtents.y,
      },
    };
    let race = await getRaceDebugState(canvas);
    for (let lap = 1; lap <= 2; lap += 1) {
      for (const checkpoint of checkpoints) {
        race = await crossRaceTarget(canvas, checkpoint);
        expect(race.lastProgressionResult).toEqual({
          checkpointId: checkpoint.id,
          kind: "checkpoint",
        });
      }
      race = await crossRaceTarget(canvas, startTarget);
    }
    expect(race).toMatchObject({
      lastProgressionResult: { kind: "finished", lap: 2 },
      state: "finished",
    });
    await expect(page.getByRole("dialog", { name: "Finish" })).toBeVisible();
  });

  test("switches the kart between outdoor and indoor light at each portal", async ({
    page,
  }, testInfo) => {
    // Software WebGL renders every stepped frame on the CPU; a small
    // viewport keeps it quick.
    testInfo.setTimeout(600_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "Kart lighting only needs to run once.",
    );
    await page.setViewportSize({ height: 270, width: 480 });
    await page.route("**/api/courses/*/published", async (route) => {
      await route.fulfill({
        body: JSON.stringify({ error: "Published course not found." }),
        contentType: "application/json",
        status: 404,
      });
    });
    await page.goto("/");
    await startSoloRace(page);
    let canvas = page.getByTestId("solo-time-trial-canvas");
    await advanceRaceToRacing(canvas);

    const indoors = { environments: ["interior"], lightChannels: ["indoor"] };
    const outdoors = { environments: ["habitat"], lightChannels: ["outdoor"] };
    // Both the kart's own meshes and the batches it draws with.
    const expectKartLight = async (light: typeof indoors) => {
      const state = await getKartLightingDebugState(canvas);
      expect(state?.original).toMatchObject(light);
      expect(state?.batched).toMatchObject(light);
    };
    const placeKart = async ([x, z]: readonly [number, number]) => {
      await setKartDebugPose(canvas, {
        position: { x, y: 0.15, z },
        rotation: { x: 0, y: 0, z: 0 },
      });
      await stepSimulation(canvas);
    };
    // Either side of the tunnel's west portal (x = 10) and north one
    // (z = -10), and the culvert's mouth (z = 20.5) and outlet (z = 37).
    const crossPortals = async () => {
      for (const [inside, outside] of [
        [
          [14, -45],
          [6, -45],
        ],
        [
          [81, -14],
          [81, -6],
        ],
        [
          [59, 23],
          [59, 18.5],
        ],
        [
          [59, 34],
          [59, 39],
        ],
      ] as const) {
        await placeKart(outside);
        await expectKartLight(outdoors);
        await placeKart(inside);
        await expectKartLight(indoors);
      }
    };

    // The grid is indoors.
    await expectKartLight(indoors);
    await crossPortals();

    // A reset from outdoors returns to the grid.
    await placeKart([81, -6]);
    await resetKart(canvas);
    await stepSimulation(canvas);
    await expectKartLight(indoors);

    // Recovery from indoors returns to the tunnel exit, outdoors.
    const [tunnelExit] = FALLS_VIEW_PARK_DOCUMENT.checkpoints;
    expect(tunnelExit.id).toBe("checkpoint-tunnel-exit");
    await crossRaceTarget(canvas, tunnelExit);
    await placeKart([30, -45]);
    await expectKartLight(indoors);
    await requestRaceRecovery(canvas);
    await stepSimulation(canvas);
    await expectKartLight(outdoors);

    // Batches rebuilt indoors take indoor light too.
    await placeKart([30, -45]);
    expect(await rebuildKartBatches(canvas)).toBe(true);
    await stepSimulation(canvas);
    await expectKartLight(indoors);

    // So does a new race, which builds its scene again.
    await setSimulationPaused(canvas, false);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Exit", exact: true }).click();
    await chosenKart(page).click();
    canvas = page.getByTestId("solo-time-trial-canvas");
    // Falls View Park loads slowly under software WebGL.
    await expect(canvas).toHaveAttribute("data-scene-ready", "true", {
      timeout: 120_000,
    });
    await advanceRaceToRacing(canvas);
    await expectKartLight(indoors);
    await crossPortals();
  });

  test("opens tunnel door 4 to a hard hit and lights its store room", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(300_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "The door's hinge only needs to run once.",
    );
    await page.setViewportSize({ height: 270, width: 480 });
    await page.route("**/api/courses/*/published", (route) =>
      route.fulfill({ status: 404 }),
    );
    await page.goto("/");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await advanceRaceToRacing(canvas);
    await setSimulationPaused(canvas, true);
    expect((await getCollisionDebugState(canvas)).courseDoors).toEqual([
      { id: "tunnel-door-4", lampLit: false, opened: false, openAngle: 0 },
    ]);

    // Square on, 0.75 m from its hinge, at 10 m/s: across the north
    // tunnel from its far wall.
    const kart = await getKartDebugState(canvas);
    await setKartDebugPose(canvas, {
      linearVelocity: { x: -10, y: 0, z: 0 },
      position: { x: 79.2, y: kart.y, z: -22.25 },
      rotation: { x: 0, y: 90, z: 0 },
    });
    await stepSimulation(canvas, 120);
    const [door] = (await getCollisionDebugState(canvas)).courseDoors;
    expect(door).toMatchObject({ lampLit: true, opened: true });
    expect(door.openAngle).toBeGreaterThan(0.2);

    // The kart's own reset leaves it open; Restart shuts it.
    await canvas.evaluate((element) =>
      element.dispatchEvent(new CustomEvent("requestRaceRecovery")),
    );
    await stepSimulation(canvas, 120);
    expect((await getCollisionDebugState(canvas)).courseDoors[0]).toMatchObject({
      lampLit: true,
      opened: true,
    });
    await page
      .locator(".race-pause-button")
      .evaluate((button: HTMLButtonElement) => button.click());
    // Held still in the same task, so no frame runs out the new countdown.
    await page
      .getByRole("dialog", { name: "Paused" })
      .getByRole("button", { name: "Restart" })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        document
          .querySelector('[data-testid="solo-time-trial-canvas"]')!
          .dispatchEvent(
            new CustomEvent("setSimulationPaused", { detail: { paused: true } }),
          );
      });
    expect((await getCollisionDebugState(canvas)).courseDoors).toEqual([
      { id: "tunnel-door-4", lampLit: false, opened: false, openAngle: 0 },
    ]);
  });

  test("recovers a kart that drives into Falls View Park's stream", async ({
    page,
  }, testInfo) => {
    // Software WebGL renders every stepped frame on the CPU; a small
    // viewport keeps it quick.
    testInfo.setTimeout(300_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "Drowning only needs to run once.",
    );
    await page.setViewportSize({ height: 270, width: 480 });
    await page.route("**/api/courses/*/published", async (route) => {
      await route.fulfill({
        body: JSON.stringify({ error: "Published course not found." }),
        contentType: "application/json",
        status: 404,
      });
    });
    await page.goto("/");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await advanceRaceToRacing(canvas);

    // On the stream's bed, under 0.3 m of water, a 1:10 kart is drowned.
    await setKartDebugPose(canvas, {
      position: { x: 20, y: 1.45, z: 24.6 },
      rotation: { x: 0, y: 90, z: 0 },
    });
    await stepSimulation(canvas);
    expect(await getRaceDebugState(canvas)).toMatchObject({
      activeRecovery: { id: FALLS_VIEW_PARK_DOCUMENT.start.id },
      state: "recovering",
    });
    const water = getCourseWaterVolumes(FALLS_VIEW_PARK_DOCUMENT);
    const kart = await getKartDebugState(canvas);
    expect(isUnderCourseWater(water, { x: kart.x, y: kart.y, z: kart.z })).toBe(false);
  });

  test("drives on the habitat floor of Falls View Park's clearing, inside its fence", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(300_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "The clearing's floor only needs to run once.",
    );
    await page.setViewportSize({ height: 270, width: 480 });
    await page.route("**/api/courses/*/published", async (route) => {
      await route.fulfill({
        body: JSON.stringify({ error: "Published course not found." }),
        contentType: "application/json",
        status: 404,
      });
    });
    await page.goto("/");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await advanceRaceToRacing(canvas);

    // Outside the west wall, out toward the falls, and across the curve
    // where the floor has risen about 3 m and tilted 2.6°.
    const radius = 4_000;
    const height = FALLS_VIEW_PARK_DOCUMENT.enclosure.placement.height;
    const floorYAt = (z: number) => radius - height - Math.sqrt(radius ** 2 - z ** 2);
    for (const { x, z } of [
      { x: -80, z: 25 },
      { x: -200, z: 0 },
      { x: 20, z: -180 },
    ]) {
      // The floor faces the axis, so it leans back toward z = 0.
      const tilt = -Math.asin(z / radius);
      const floorY = floorYAt(z);
      await setKartDebugPose(canvas, {
        position: { x, y: floorY + 0.1, z },
        rotation: { x: (tilt * 180) / Math.PI, y: 90, z: 0 },
      });
      await stepSimulation(canvas, 240);
      const kart = await getKartDebugState(canvas);
      const evidence = JSON.stringify({ x, z, kart: [kart.x, kart.y, kart.z], up: kart.up });
      expect(kart.supportCount, evidence).toBe(4);
      expect(
        kart.supportEntityNames.every((name) => name.startsWith("course-clearing-ground-")),
        evidence,
      ).toBe(true);
      for (const material of Object.values(kart.wheelSurfaceMaterials)) {
        expect(material).toEqual({ id: "surface.lawn-grass", version: 1 });
      }
      // Upright on the floor, square to the habitat's local up.
      expect(kart.up.y * Math.cos(tilt) + kart.up.z * Math.sin(tilt), evidence).toBeGreaterThan(0.999);
      expect(Math.abs(kart.y - floorY), evidence).toBeLessThan(0.2);
      expect(kart.speed, evidence).toBeLessThan(0.05);
    }

    // Driven at the park fence, out toward the falls, the kart stops at it.
    await setKartDebugPose(canvas, {
      linearVelocity: { x: -10, y: 0, z: 0 },
      position: { x: -205, y: floorYAt(0) + 0.1, z: 0 },
      rotation: { x: 0, y: 90, z: 0 },
    });
    await stepSimulation(canvas, 240);
    const stopped = await getKartDebugState(canvas);
    const fenceEvidence = JSON.stringify([stopped.x, stopped.y, stopped.z, stopped.speed]);
    // At rest against the fence's inner face (214.95 m out), not in it.
    expect(stopped.x, fenceEvidence).toBeGreaterThan(-214.8);
    expect(stopped.x, fenceEvidence).toBeLessThan(-213.5);
    expect(stopped.speed, fenceEvidence).toBeLessThan(0.1);
  });

  test("launches the slowest and fastest karts off the levee kicker onto the crest", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(400_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "The kicker only needs to run once.",
    );
    await page.setViewportSize({ height: 270, width: 480 });
    await page.route("**/api/courses/*/published", (route) =>
      route.fulfill({ json: { error: "Published course not found." }, status: 404 }),
    );
    // The bundled roster has every official kart.
    await page.route("**/api/karts/official", (route) =>
      route.fulfill({ status: 503 }),
    );
    const kicker = FALLS_VIEW_PARK_DOCUMENT.objects.find(
      ({ id }) => id === "levee-kicker",
    )!;
    const crestTop = 3;
    const ride = async (
      canvas: Locator,
      from: { x: number; z: number },
      yaw: number,
      speed: number,
      seconds: number,
    ) => {
      const radians = (yaw * Math.PI) / 180;
      const forward = { x: -Math.sin(radians), z: -Math.cos(radians) };
      await setKartDebugPose(canvas, {
        // No spin carried over from the run before.
        angularVelocity: { x: 0, y: 0, z: 0 },
        linearVelocity: { x: forward.x * speed, y: 0, z: forward.z * speed },
        position: { x: from.x, y: crestTop + 0.08, z: from.z },
        rotation: { x: 0, y: yaw, z: 0 },
      });
      await page.keyboard.down("ArrowUp");
      try {
        return await stepSimulationWithKartSamples(
          canvas,
          Math.ceil(seconds / DEFAULT_FIXED_STEP_SECONDS),
        );
      } finally {
        await page.keyboard.up("ArrowUp");
      }
    };
    const evidence = (samples: KartDebugState[]) =>
      JSON.stringify(
        samples
          .filter((_, index) => index % 12 === 0)
          .map((s) => [s.x.toFixed(2), s.y.toFixed(2), s.z.toFixed(2), s.speed.toFixed(1), s.supportCount, s.up.y.toFixed(2)]),
      );
    // Never through the fence (its rails stand at z 30.6) or past the wall,
    // nor down off the levee, and back on the crest's asphalt at the end,
    // upright on its wheels, clear of the kerb (inner face at z 30.75).
    const expectOnCrest = (samples: KartDebugState[], onWheels = true) => {
      const proof = evidence(samples);
      for (const { y, z } of samples) {
        expect(z, proof).toBeGreaterThan(30.6);
        expect(z, proof).toBeLessThan(35.25);
        expect(y, proof).toBeGreaterThan(crestTop - 0.05);
      }
      const end = samples.at(-1)!;
      expect(end.z, proof).toBeGreaterThan(30.75 + 0.15);
      expect(end.y, proof).toBeLessThan(crestTop + 0.25);
      if (!onWheels) return;
      expect(end.up.y, proof).toBeGreaterThan(0.9);
      expect(end.supportCount, proof).toBeGreaterThanOrEqual(3);
    };
    // The sheet is 0.8 m long: its toe meets the asphalt, its lip in the air.
    const toeX = kicker.transform.position.x + 0.4;
    const lipX = toeX - 0.8;
    const runUpX = toeX + 4;

    // Measured from the hairpin with the throttle held: the Speed Kart
    // reaches the kicker at 13 m/s. The Handling Kart's 8.1 m/s was its top
    // speed on the 8:1 gearbox; on the 5:1 it arrives faster, not yet
    // measured.
    for (const [kart, speed, minimumRise] of [
      ["Handling Kart", 8.1, 0.1],
      ["Speed Kart", 13, 0.25],
    ] as const) {
      await page.goto("/");
      await startSoloRace(page, kart);
      const canvas = page.getByTestId("solo-time-trial-canvas");
      await advanceRaceToRacing(canvas);
      await canvas.click();

      // Straight over it: on at the flush toe without a bump, off the lip
      // into the air, and down upright on the crest, still driving.
      const straight = await ride(canvas, { x: runUpX, z: kicker.transform.position.z }, 90, speed, 1.6);
      const proof = evidence(straight);
      const onRamp = straight.filter(({ x }) => x > lipX);
      expect(Math.min(...onRamp.map((s) => s.speed)), proof).toBeGreaterThan(speed - 0.3);
      const restY = straight[30]!.y;
      const fromToe = straight.filter(({ x }) => x < toeX);
      expect(Math.max(...fromToe.map(({ y }) => y)) - restY, proof).toBeGreaterThan(minimumRise);
      const takeoff = straight.findIndex(({ supportCount, x }) => x < lipX && supportCount === 0);
      const landing = straight.findIndex((s, index) => index > takeoff && s.supportCount >= 3);
      expect(takeoff, proof).toBeGreaterThan(0);
      expect(landing - takeoff, proof).toBeGreaterThan(18);
      expect(Math.min(...straight.map(({ up }) => up.y)), proof).toBeGreaterThan(0.5);
      expectOnCrest(straight);
      const end = straight.at(-1)!;
      expect(end.up.y, proof).toBeGreaterThan(0.95);
      expect(end.supportCount, proof).toBeGreaterThanOrEqual(3);
      expect(end.speed, proof).toBeGreaterThan(speed * 0.7);

      if (kart === "Speed Kart") {
        // Off the kicker at an angle, 10° and 25° off the crest's line,
        // toward the fence (right) and toward the wall (left): the kart
        // comes down on the crest, whether or not it reaches either side.
        // How it tumbles off a barrier is chaotic, so it may land on its
        // back, for the player to right.
        const kickerZ = kicker.transform.position.z;
        for (const [yaw, z] of [
          [80, kickerZ + 0.75],
          [65, kickerZ + 1.87],
          [100, kickerZ - 0.75],
          [115, kickerZ - 1.87],
        ] as const) {
          const yawed = await ride(canvas, { x: runUpX, z }, yaw, speed, 2.4);
          expect(yawed.some(({ supportCount }) => supportCount === 0), evidence(yawed)).toBe(true);
          expectOnCrest(yawed, false);
        }

        // Driven across it side-on, it crosses the sheet without a fling
        // and settles on its wheels.
        const across = await ride(canvas, { x: toeX - 0.5, z: kickerZ + 1.9 }, 0, 5, 1.6);
        expect(Math.min(...across.map(({ z }) => z)), evidence(across)).toBeLessThan(kickerZ - 0.6);
        expect(Math.max(...across.map(({ y }) => y)), evidence(across)).toBeLessThan(crestTop + 0.6);
        expectOnCrest(across);
      }
    }
  });

  test("drives the widest official kart out through the storm drain and back, up the berm, and off it", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(300_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "The storm drain only needs to run once.",
    );
    await useBundledHandlingKart(page);
    await page.setViewportSize({ height: 270, width: 480 });
    await page.route("**/api/courses/*/published", async (route) => {
      await route.fulfill({
        body: JSON.stringify({ error: "Published course not found." }),
        contentType: "application/json",
        status: 404,
      });
    });
    await page.goto("/");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await advanceRaceToRacing(canvas);
    await canvas.click();

    const floorY = (z: number) => 4_000 - 0.9 - Math.sqrt(4_000 ** 2 - z ** 2);
    const drive = async (
      from: { x: number; y: number; z: number },
      yaw: number,
      seconds: number,
    ) => {
      await setKartDebugPose(canvas, {
        position: { x: from.x, y: from.y + 0.1, z: from.z },
        rotation: { x: 0, y: yaw, z: 0 },
      });
      await stepSimulation(canvas, 60);
      await page.keyboard.down("ArrowUp");
      try {
        return await stepSimulationWithKartSamples(
          canvas,
          Math.ceil(seconds / DEFAULT_FIXED_STEP_SECONDS),
        );
      } finally {
        await page.keyboard.up("ArrowUp");
      }
    };
    const expectUpright = (samples: KartDebugState[]) =>
      expect(Math.min(...samples.map(({ up }) => up.y))).toBeGreaterThan(0.9);

    // Out from the narrow lawn behind the tunnel's berm, through the drain
    // in the north wall and down its chute onto the floor of the clearing.
    const out = await drive({ x: 50, y: 0, z: -59 }, 0, 4);
    const outside = out.at(-1)!;
    const outEvidence = JSON.stringify([outside.x, outside.y, outside.z, outside.supportEntityNames]);
    expect(outside.z, outEvidence).toBeLessThan(-66);
    expect(Math.abs(outside.y - floorY(outside.z)), outEvidence).toBeLessThan(0.2);
    expect(outside.supportCount, outEvidence).toBeGreaterThanOrEqual(3);
    expectUpright(out);

    // And back up the chute and in, onto the park's lawn.
    const back = await drive({ x: 50, y: floorY(-72), z: -72 }, 180, 4);
    const inIndex = back.findIndex(({ z }) => z > -60.5);
    const inside = back[inIndex];
    const backEvidence = JSON.stringify(back.at(-1));
    expect(inside, backEvidence).toBeDefined();
    expect(Math.abs(inside!.y), backEvidence).toBeLessThan(0.15);
    expectUpright(back.slice(0, inIndex + 1));

    // The gate opens the park's lawn: the kart climbs the 1:2 grass bank of
    // the berm over its tunnel on its wheels, upright, until the long
    // grass's grip runs out from a short run-up.
    const berm = await drive({ x: 46.8, y: 0, z: -60.5 }, 180, 3);
    const bermEvidence = JSON.stringify(berm.filter((_, i) => i % 30 === 0).map((s) => [s.z.toFixed(1), s.y.toFixed(2), s.up.y.toFixed(2), s.supportCount]));
    const climb = berm.filter(({ y }) => y > 0.45);
    expect(climb.length, bermEvidence).toBeGreaterThan(30);
    expect(climb.every(({ supportCount }) => supportCount >= 3), bermEvidence).toBe(true);
    expect(
      climb.every(({ supportEntityNames }) => supportEntityNames.some((name) => name.startsWith("tunnel-berm-"))),
      bermEvidence,
    ).toBe(true);
    expect(Math.min(...climb.map(({ up }) => up.y)), bermEvidence).toBeGreaterThan(0.85);

    // Along the crest, across a joint between its pieces, the ride stays
    // smooth; the portal's headwall stands flush, so the kart drives off
    // the end and drops to the return lane in front of the tunnel.
    const drop = await drive({ x: 40, y: 4.6, z: -45.45 }, 90, 7);
    const landed = drop.at(-1)!;
    const dropEvidence = JSON.stringify([landed.x, landed.y, landed.z, landed.supportEntityNames]);
    const crest = drop.slice(30).filter(({ x }) => x > 10.5);
    expect(Math.min(...crest.map(({ x }) => x)), dropEvidence).toBeLessThan(26);
    // A piece joint may miss a wheel for a step, never a bounce.
    expect(crest.every(({ supportCount }) => supportCount >= 2), dropEvidence).toBe(true);
    expect(Math.max(...crest.map(({ verticalVelocity }) => Math.abs(verticalVelocity))), dropEvidence).toBeLessThan(0.15);
    expect(landed.x, dropEvidence).toBeLessThan(9.5);
    expect(landed.y, dropEvidence).toBeLessThan(0.5);
  });

  test("constructs guest racing from the published course revision", async ({
    page,
  }) => {
    const publishedDocument = structuredClone(ROUGH_COURSE_DOCUMENT);
    // Noon puts the sun overhead, unlike the bundled seed.
    publishedDocument.enclosure.mirrorAngle = 45;
    await page.route("**/api/courses/rough-course/published", async (route) => {
      await route.fulfill({
        body: JSON.stringify({
          courseId: "rough-course",
          document: publishedDocument,
          publishedAt: new Date("2026-07-12T00:05:00.000Z").toISOString(),
          revision: 3,
          schemaVersion: 4,
        }),
        contentType: "application/json",
        status: 200,
      });
    });

    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    const state = await getCollisionDebugState(canvas);
    expect(state.sunDirection?.y).toBeCloseTo(1);
  });

  test("loads the published course and its ghost when the course is chosen", async ({
    page,
  }) => {
    const asked: string[] = [];
    await page.route("**/api/courses/*/published", (route) => {
      const courseId = new URL(route.request().url()).pathname.split("/")[3]!;
      asked.push(courseId);
      return courseId === LONGERON_CROSSING_DOCUMENT.courseId
        ? route.fulfill({
            json: {
              courseId,
              document: LONGERON_CROSSING_DOCUMENT,
              publishedAt: new Date("2026-12-01T00:00:00.000Z").toISOString(),
              revision: 2,
              schemaVersion: 4,
            },
          })
        : route.fulfill({ json: { error: "Not found." }, status: 404 });
    });
    const ghostsAsked: string[] = [];
    await page.route("**/api/leaderboards/*/ghost?*", (route) => {
      const url = new URL(route.request().url());
      ghostsAsked.push(`${url.pathname.split("/")[3]} ${url.searchParams.get("best")}`);
      return route.fulfill({ json: { ghost: null } });
    });

    await page.goto("/");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await chooseCourse(page, LONGERON_CROSSING_DOCUMENT.name);
    // Asked for as the course is chosen, and its ghost once its revision is
    // known, before any kart is tapped.
    await expect
      .poll(() => ghostsAsked)
      .toEqual([`${LONGERON_CROSSING_DOCUMENT.courseId} course`]);
    expect(asked.filter((id) => id === LONGERON_CROSSING_DOCUMENT.courseId)).toHaveLength(1);
    await chooseKart(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toHaveAttribute(
      "data-course-document-id",
      LONGERON_CROSSING_DOCUMENT.courseId,
      { timeout: 30_000 },
    );
    // The tap asked for neither again.
    expect(asked.filter((id) => id === LONGERON_CROSSING_DOCUMENT.courseId)).toHaveLength(1);
    expect(ghostsAsked).toHaveLength(1);
  });

  test("asks again at the tap for a published course that failed when chosen", async ({
    page,
  }) => {
    const publishedDocument = structuredClone(ROUGH_COURSE_DOCUMENT);
    // Noon puts the sun overhead, unlike the bundled seed.
    publishedDocument.enclosure.mirrorAngle = 45;
    let asked = 0;
    await page.route("**/api/courses/rough-course/published", (route) => {
      asked += 1;
      // The server is down when the course is chosen, and back by the tap.
      return asked === 1
        ? route.fulfill({ json: { error: "Unavailable." }, status: 503 })
        : route.fulfill({
            json: {
              courseId: "rough-course",
              document: publishedDocument,
              publishedAt: new Date("2026-07-12T00:05:00.000Z").toISOString(),
              revision: 3,
              schemaVersion: 4,
            },
          });
    });

    await page.goto("/?sandbox-course");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await chooseCourse(page);
    await expect.poll(() => asked).toBe(1);
    await chooseKart(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    const state = await getCollisionDebugState(canvas);
    expect(asked).toBe(2);
    expect(state.sunDirection?.y).toBeCloseTo(1);
  });

  test("races the ghost of a Ghost setting changed after the course was chosen", async ({
    page,
  }) => {
    await page.route(
      `**/api/courses/${FALLS_VIEW_PARK_DOCUMENT.courseId}/published`,
      (route) =>
        route.fulfill({
          json: {
            courseId: FALLS_VIEW_PARK_DOCUMENT.courseId,
            document: FALLS_VIEW_PARK_DOCUMENT,
            publishedAt: new Date("2026-12-01T00:00:00.000Z").toISOString(),
            revision: 2,
            schemaVersion: 4,
          },
        }),
    );
    const ghostsAsked: string[] = [];
    await page.route("**/api/leaderboards/*/ghost?*", (route) => {
      ghostsAsked.push(new URL(route.request().url()).searchParams.get("best")!);
      return route.fulfill({ json: { ghost: null } });
    });

    // The course is chosen, and its ghost asked for.
    await page.goto("/");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await chooseCourse(page);
    await expect.poll(() => ghostsAsked).toEqual(["course"]);
    await page.getByRole("button", { name: "Open utility menu" }).click();
    await page
      .locator("#home-utility-menu")
      .getByRole("radiogroup", { name: "Ghost" })
      .getByRole("radio", { name: "Your best" })
      .click();
    await page.getByRole("button", { name: "Close utility menu" }).click();
    await chooseKart(page);
    await expect(page.getByTestId("solo-time-trial-canvas")).toBeAttached({
      timeout: 30_000,
    });
    // The race waited for your best, asked for at the tap.
    expect(ghostsAsked).toEqual(["course", "mine"]);
  });

  test("constructs guest racing from the published kart revision", async ({
    page,
  }) => {
    const publishedDocument = structuredClone(BALANCED_KART_DOCUMENT);
    const publishedSnapshot = structuredClone(
      BALANCED_KART_SNAPSHOT,
    ) as unknown as ResolvedKartSnapshot;
    publishedDocument.visualIdentity.primaryColor = "#125599";
    publishedDocument.componentInstances[0].visualColor = "#c83b32";
    publishedSnapshot.physicalProfile.drivetrain.maximumDriveForce = 12.345;
    publishedSnapshot.physicalProfile.drivetrain.noLoadSpeed = 9.876;
    await page.route("**/api/karts/official", async (route) => {
      await route.fulfill({
        body: JSON.stringify({
          karts: [
            {
              assemblerCredit: "Published Assembler",
              runtime: {
                derivationVersion: publishedSnapshot.derivationVersion,
                document: publishedDocument,
                kartId: publishedDocument.kartId,
                publishedAt: new Date(
                  "2026-07-25T00:05:00.000Z",
                ).toISOString(),
                resolvedSnapshot: publishedSnapshot,
                resolvedSnapshotHash: "b".repeat(64),
                revision: 4,
                schemaVersion: publishedDocument.schemaVersion,
              },
            },
          ],
          source: "published",
        }),
        contentType: "application/json",
        status: 200,
      });
    });

    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toHaveAttribute("data-kart-primary-color", "#125599");
    await expect(canvas).toHaveAttribute(
      "data-kart-component-color",
      "#c83b32",
    );
    await waitForSceneReady(canvas);
    const kartState = await getKartDebugState(canvas);
    expect(kartState.developmentValues.maximumDriveForce).toBe(12.345);
    expect(kartState.maxForwardSpeed).toBe(9.88);
  });

  test("uses the bundled roster when the official roster is unavailable", async ({
    page,
  }) => {
    await page.route("**/api/karts/official", async (route) => {
      await route.fulfill({
        body: JSON.stringify({ error: "Official kart roster unavailable." }),
        contentType: "application/json",
        status: 503,
      });
    });

    await page.goto("/");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toHaveAttribute(
      "data-kart-primary-color",
      BALANCED_KART_DOCUMENT.visualIdentity.primaryColor,
    );
    await expect(canvas).toHaveAttribute(
      "data-kart-document-name",
      BALANCED_KART_DOCUMENT.name,
    );
  });

  test("returns to the bundled course when a later publication fetch fails", async ({
    page,
  }) => {
    const publishedDocument = structuredClone(ROUGH_COURSE_DOCUMENT);
    // Noon puts the sun overhead, unlike the bundled seed.
    publishedDocument.enclosure.mirrorAngle = 45;
    let requestCount = 0;
    await page.route("**/api/courses/rough-course/published", async (route) => {
      requestCount += 1;
      if (requestCount > 1) {
        await route.fulfill({
          body: JSON.stringify({ error: "Published course not found." }),
          contentType: "application/json",
          status: 404,
        });
        return;
      }
      await route.fulfill({
        body: JSON.stringify({
          courseId: "rough-course",
          document: publishedDocument,
          publishedAt: new Date("2026-07-12T00:05:00.000Z").toISOString(),
          revision: 3,
          schemaVersion: 4,
        }),
        contentType: "application/json",
        status: 200,
      });
    });

    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    let canvas = page.getByTestId("solo-time-trial-canvas");
    let state = await getCollisionDebugState(canvas);
    expect(state.sunDirection?.y).toBeCloseTo(1);

    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Exit", exact: true }).click();
    await chosenKart(page).click();
    canvas = page.getByTestId("solo-time-trial-canvas");
    state = await getCollisionDebugState(canvas);
    expect(state.sunDirection?.y).toBeCloseTo(Math.cos((52 * Math.PI) / 180));
    expect(requestCount).toBe(2);
  });

  test("shows an accessible error and reloads after kart physics cannot load", async ({
    page,
  }) => {
    await installStandardGamepadFixture(page);
    await page.route("**/vendor/ammo/**", (route) => route.abort());
    await page.goto("/");
    await startSoloRace(page);

    await expect(
      page.getByRole("alert").filter({ hasText: "Unable to start the race" }),
    ).toBeVisible();
    await page.unroute("**/vendor/ammo/**");
    await expect(
      page.locator('[data-controller-menu-ready="true"]'),
    ).toHaveCount(1);
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 0: 1 } });
    // Reload reopens the race's mode.
    const startRace = chosenKart(page);
    await expect(startRace).toBeVisible();
    await setStandardTestGamepad(page);
    await expect(
      page.locator('[data-controller-menu-ready="true"]'),
    ).toHaveCount(1);
    await startRace.click();
    await expect(page.getByTestId("solo-time-trial-canvas")).toHaveAttribute(
      "data-scene-ready",
      "true",
      { timeout: 15_000 },
    );
  });

  test("can exit safely while kart physics is still loading", async ({
    page,
  }) => {
    let releaseRequest: () => void = () => undefined;
    const blockedRequest = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });
    const pageErrors: Error[] = [];

    page.on("pageerror", (error) => pageErrors.push(error));
    await installStandardGamepadFixture(page);
    await page.route("**/vendor/ammo/**", async (route) => {
      await blockedRequest;
      await route.abort();
    });
    await page.goto("/");
    await startSoloRace(page);

    await expect(page.getByRole("status")).toHaveText("Loading race…");
    await expect(
      page.locator('[data-controller-menu-ready="true"]'),
    ).toHaveCount(1);
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 0: 1 } });
    await expect(chosenKart(page)).toBeVisible();
    await setStandardTestGamepad(page);

    releaseRequest();
    await page.unrouteAll({ behavior: "wait" });
    expect(pageErrors).toEqual([]);
  });

  test("exits a failed race with controller focus or back", async ({
    page,
  }) => {
    await installStandardGamepadFixture(page);
    await page.route("**/vendor/ammo/**", (route) => route.abort());
    await page.goto("/");
    await startSoloRace(page);

    const failedAlert = page
      .getByRole("alert")
      .filter({ hasText: "Unable to start the race" });
    await expect(failedAlert).toBeVisible();
    await expect(
      page.locator('[data-controller-menu-ready="true"]'),
    ).toHaveCount(1);
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 13: 1 } });
    const exit = page.getByRole("button", { name: "Exit" });
    await expect(exit).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 0: 1 } });
    await expect(chosenKart(page)).toBeVisible();

    // A reload reopens the step it was on.
    await page.reload();
    const startRace = chosenKart(page);
    await expect(startRace).toBeVisible();
    await setStandardTestGamepad(page);
    await startRace.click();
    await expect(failedAlert).toBeVisible();
    await expect(
      page.locator('[data-controller-menu-ready="true"]'),
    ).toHaveCount(1);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 1: 1 } });
    await expect(chosenKart(page)).toBeVisible();
  });

  test("destroys the runtime when scene setup fails after initialization", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (
        window as typeof window & {
          __TITAN_RACERS_SCENE_TEST__?: {
            forcePostRuntimeFailure: boolean;
            runtimeDestroyCount: number;
          };
        }
      ).__TITAN_RACERS_SCENE_TEST__ = {
        forcePostRuntimeFailure: true,
        runtimeDestroyCount: 0,
      };
    });
    await page.goto("/");
    await startSoloRace(page);

    await expect(
      page.getByRole("alert").filter({ hasText: "Unable to start the race" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              window as typeof window & {
                __TITAN_RACERS_SCENE_TEST__?: {
                  runtimeDestroyCount?: number;
                };
              }
            ).__TITAN_RACERS_SCENE_TEST__?.runtimeDestroyCount ?? 0,
        ),
      )
      .toBe(1);
  });

  test("shows a controlled failure when race-session setup throws", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (
        window as typeof window & {
          __TITAN_RACERS_SCENE_TEST__?: {
            forceRaceSessionFailure: boolean;
            runtimeDestroyCount: number;
          };
        }
      ).__TITAN_RACERS_SCENE_TEST__ = {
        forceRaceSessionFailure: true,
        runtimeDestroyCount: 0,
      };
    });
    await page.goto("/");
    await startSoloRace(page);

    await expect(
      page.getByRole("alert").filter({ hasText: "Unable to start the race" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              window as typeof window & {
                __TITAN_RACERS_SCENE_TEST__?: {
                  runtimeDestroyCount?: number;
                };
              }
            ).__TITAN_RACERS_SCENE_TEST__?.runtimeDestroyCount ?? 0,
        ),
      )
      .toBe(1);
  });

  test("runs the deterministic two-lap race lifecycle through ordered gates", async ({
    page,
  }, testInfo) => {
    // Software WebGL renders every stepped frame on the CPU, and the textured
    // sandbox course roughly doubles that cost on test hosts.
    testInfo.setTimeout(240_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "Race progression integration only needs to run once.",
    );

    await installStandardGamepadFixture(page);
    // A racer's ticket and the finished run's submission.
    await page.route("**/api/runs/tickets", (route) =>
      route.fulfill({ json: { ticket: "test-ticket" } }),
    );
    let submitted: unknown = null;
    await page.route("**/api/runs", async (route) => {
      submitted = route.request().postDataJSON();
      await route.fulfill({
        json: {
          entries: 5,
          personalBest: { improved: true, timeMicroseconds: 61_234_000 },
          rank: 2,
          status: "verified",
          username: "quick_racer",
        },
      });
    });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await setSimulationPaused(canvas, true);
    await resetKart(canvas);
    const initialKart = await getKartDebugState(canvas);
    await advanceRaceToRacing(canvas);
    const raceStatus = page.getByRole("region", { name: "Race status" });
    const raceAnnouncement = page.locator(
      "p[role='status'][aria-live='polite']",
    );
    await expect(raceStatus).toContainText("Lap01/02");
    await expect(raceStatus).not.toContainText("Gates");

    const startYaw = (ROUGH_COURSE_DOCUMENT.start.rotation.y * Math.PI) / 180;
    const startTarget = {
      forward: { x: -Math.sin(startYaw), y: 0, z: -Math.cos(startYaw) },
      position: {
        x: ROUGH_COURSE_DOCUMENT.start.position.x,
        y:
          ROUGH_COURSE_DOCUMENT.start.position.y +
          ROUGH_COURSE_DOCUMENT.start.gateHalfExtents.y,
        z: ROUGH_COURSE_DOCUMENT.start.position.z,
      },
    };
    const checkpoints = ROUGH_COURSE_DOCUMENT.checkpoints;
    const checkpointOffsets = [
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 0, z: -1 },
      { x: -1, y: 0, z: 0 },
    ];

    let race = await getRaceDebugState(canvas);
    for (let lap = 1; lap <= 2; lap += 1) {
      for (const [index, checkpoint] of checkpoints.entries()) {
        race = await crossRaceTarget(
          canvas,
          checkpoint,
          checkpointOffsets[index],
        );
        expect(race.lastProgressionResult).toEqual({
          checkpointId: checkpoint.id,
          kind: "checkpoint",
        });
      }
      race = await crossRaceTarget(canvas, startTarget);
      if (lap === 1) {
        expect(race).toMatchObject({
          currentLap: 2,
          lastProgressionResult: { kind: "lap", lap: 1 },
        });
        await expect(raceStatus).toContainText("Lap02/02");
        await expect(raceAnnouncement).toHaveText("Lap 2 of 2");
      }
    }
    expect(race).toMatchObject({
      completedLapMicroseconds: [expect.any(Number), expect.any(Number)],
      lastProgressionResult: { kind: "finished", lap: 2 },
      state: "finished",
    });

    const finishDialog = page.getByRole("dialog", { name: "Finish" });
    await expect(finishDialog).toBeVisible();
    await expect(raceAnnouncement).toHaveText(/^Race finished in 0:/);

    // The race's ghost samples each gate crossing and ends on the result.
    const recording = await getGhostRecording(canvas);
    expect(recording).not.toBeNull();
    const ghost = decodeGhostTrace(ghostTraceFromBase64(recording!));
    expect(ghost.filter(({ gate }) => gate)).toHaveLength(
      2 * (checkpoints.length + 1),
    );
    expect(ghost.at(-1)).toMatchObject({
      gate: true,
      timeMicroseconds: race.elapsedRaceMicroseconds,
    });
    // The run submits that recording with its own ticket, once finished.
    await expect
      .poll(() => submitted)
      .toEqual({ recording, ticket: "test-ticket" });
    // The result shows the server's standing for the run.
    const standing = finishDialog.getByRole("status");
    await expect(standing).toContainText("Board rank2 of 5");
    await expect(standing).toContainText("Personal best1:01.234New");
    await expect(standing).toContainText("Silver");
    await expect(
      standing.getByRole("link", { name: "View leaderboard" }),
    ).toHaveAttribute("href", "/leaderboard?course=rough-course");
    await expect(finishDialog.getByRole("listitem")).toHaveCount(2);
    await expect(
      finishDialog.getByRole("listitem").filter({ hasText: "Fastest" }),
    ).toHaveCount(1);
    await expect(finishDialog).toContainText("Balanced Kart");
    await expect(
      finishDialog.getByRole("button", { name: "Race again" }),
    ).toBeFocused();
    await expect(
      finishDialog.locator('[data-controller-menu-ready="true"]'),
    ).toHaveCount(1);
    // A new best copies the link to the racer's ghost, and only the link.
    await finishDialog.getByRole("button", { name: "Copy link" }).click();
    await expect(finishDialog).toContainText("Link copied.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
      /^https?:\/\/[^/]+\/\?ghost=quick_racer&course=rough-course$/,
    );
    await finishDialog.getByRole("button", { name: "Race again" }).focus();
    await setSimulationPaused(canvas, false);
    await setStandardTestGamepad(page, { buttons: { 0: 1 } });
    await expect(finishDialog).not.toBeVisible();
    await expect
      .poll(async () => (await getRaceDebugState(canvas)).state)
      .toBe("countdown");
    // Race again races the best just set.
    expect((await getGhostDebugState(canvas)).finishMicroseconds).toBe(
      race.elapsedRaceMicroseconds,
    );
    await expect(raceStatus).toContainText("Lap01/02");
    await expect(canvas).toBeFocused();

    const restartedKart = await getKartDebugState(canvas);
    expect(Math.abs(restartedKart.speed)).toBeLessThan(0.05);
    expect(restartedKart.angularSpeed).toBeLessThan(0.02);
    expect(Math.abs(restartedKart.x - initialKart.x)).toBeLessThan(
      scaleReferenceKartLength(0.1),
    );
    expect(Math.abs(restartedKart.z - initialKart.z)).toBeLessThan(
      scaleReferenceKartLength(0.1),
    );
  });

  test("keeps a guest's finished run and asks them to sign in", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(240_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "The guest result only needs to run once.",
    );
    await page.setViewportSize({ height: 270, width: 480 });
    await page.route("**/api/runs/tickets", (route) =>
      route.fulfill({ json: { reason: "login", ticket: "guest-ticket" } }),
    );
    let submissions = 0;
    await page.route("**/api/runs", async (route) => {
      submissions += 1;
      await route.fulfill({ json: {}, status: 401 });
    });
    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await setSimulationPaused(canvas, true);
    await advanceRaceToRacing(canvas);
    const { checkpoints, start } = ROUGH_COURSE_DOCUMENT;
    const startYaw = (start.rotation.y * Math.PI) / 180;
    const startTarget = {
      forward: { x: -Math.sin(startYaw), y: 0, z: -Math.cos(startYaw) },
      position: {
        ...start.position,
        y: start.position.y + start.gateHalfExtents.y,
      },
    };
    const offsets = [
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 0, z: -1 },
      { x: -1, y: 0, z: 0 },
    ];
    for (let lap = 1; lap <= 2; lap += 1) {
      for (const [index, checkpoint] of checkpoints.entries()) {
        await crossRaceTarget(canvas, checkpoint, offsets[index]);
      }
      await crossRaceTarget(canvas, startTarget);
    }

    const finishDialog = page.getByRole("dialog", { name: "Finish" });
    const standing = finishDialog.getByRole("status");
    await expect(standing).toContainText(
      "Sign in to put this time on the leaderboard.",
    );
    await expect(standing).toContainText(/Kept until \d{1,2}:\d{2}/);
    await expect(standing.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2Fleaderboard%3Fcourse%3Drough-course",
    );
    // Instead of signing in, a guest can continue anonymously.
    await page.route("**/api/auth/sign-in/anonymous", (route) =>
      route.fulfill({ body: "{}", contentType: "application/json" }),
    );
    // A guest has no ghost to share, so no link to copy.
    await expect(
      finishDialog.getByRole("button", { name: "Copy link" }),
    ).toHaveCount(0);
    // The run waits on this device with its ticket and recording, unsent.
    const recording = await getGhostRecording(canvas);
    const race = await getRaceDebugState(canvas);
    const held = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("titan-racers.held-run.v1") ?? "null"),
    );
    expect(held).toMatchObject({
      recording,
      ticket: "guest-ticket",
      timeMicroseconds: race.elapsedRaceMicroseconds,
    });
    expect(held.expiresAt).toBeGreaterThan(Date.now() + 25 * 60 * 1_000);
    expect(submissions).toBe(0);
    await standing.getByRole("button", { name: "Continue anonymously" }).click();
    await expect(page).toHaveURL(
      /\/onboarding\?returnTo=%2Fleaderboard%3Fcourse%3Drough-course$/,
    );
  });

  test("races the course best or your own, hidden on the kart and by its setting", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(420_000);
    test.skip(testInfo.project.name !== "desktop", "Ghost playback only needs to run once.");
    await page.setViewportSize({ height: 270, width: 480 });
    await page.goto("/");
    await startSoloRace(page);
    let canvas = page.getByTestId("solo-time-trial-canvas");
    // Falls View Park loads slowly under software WebGL.
    await expect(canvas).toHaveAttribute("data-scene-ready", "true", {
      timeout: 120_000,
    });
    await setSimulationPaused(canvas, true);
    const grid = await getKartDebugState(canvas);

    // A best that waits on the grid for the whole race, stored on this
    // device for the published revision the race loads.
    const samples = [0, 100_000_000].map((timeMicroseconds) => ({
      gate: false,
      position: { x: grid.x, y: grid.y, z: grid.z },
      reset: false,
      rotation: grid.rotation,
      steerDegrees: 0,
      timeMicroseconds,
    }));
    const record = {
      courseId: FALLS_VIEW_PARK_DOCUMENT.courseId,
      courseRevision: 1,
      kart: {
        centerOfMass: BALANCED_KART_SNAPSHOT.massProperties.centerOfMass,
        document: BALANCED_KART_DOCUMENT,
        wheels: BALANCED_KART_SNAPSHOT.geometry.wheelStations.map(
          ({ id, radius, steered }) => ({ id, radius, steered }),
        ),
      },
      timeMicroseconds: 100_000_000,
      trace: ghostTraceToBase64(encodeGhostTrace(samples)),
    };
    await page.evaluate(
      ([key, value]) => window.localStorage.setItem(key, value),
      [
        `titan-racers.ghost.v1:${FALLS_VIEW_PARK_DOCUMENT.courseId}:1:${CURRENT_PHYSICS_VERSION}`,
        JSON.stringify(record),
      ],
    );
    // The board's course best, a faster 90 s, races by default.
    const courseBest = {
      ...record,
      timeMicroseconds: 90_000_000,
      trace: ghostTraceToBase64(
        encodeGhostTrace(
          samples.map((sample, index) =>
            index === 1 ? { ...sample, timeMicroseconds: 90_000_000 } : sample,
          ),
        ),
      ),
    };
    // A friend's best from a ghost link, a faster 80 s.
    const friendBest = {
      ...record,
      timeMicroseconds: 80_000_000,
      trace: ghostTraceToBase64(
        encodeGhostTrace(
          samples.map((sample, index) =>
            index === 1 ? { ...sample, timeMicroseconds: 80_000_000 } : sample,
          ),
        ),
      ),
    };
    await page.route("**/api/leaderboards/falls-view-park/ghost?*", (route) => {
      const query = new URL(route.request().url()).searchParams;
      return route.fulfill({
        json: {
          ghost:
            query.get("best") === "course"
              ? courseBest
              : query.get("best") === "racer" &&
                  query.get("racer") === "fast_friend"
                ? friendBest
                : null,
        },
      });
    });
    // A fresh visit: a reload (or the same address again) reopens the mode.
    await page.goto("about:blank");
    await page.goto("/");
    await startSoloRace(page);
    canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toHaveAttribute("data-scene-ready", "true", {
      timeout: 120_000,
    });
    // Shown (faded) on the grid before the first frame, it doubles no batch.
    expect(await getGhostDebugState(canvas)).toMatchObject({
      batchedTwice: 0,
      finishMicroseconds: 90_000_000,
    });

    // Choosing your own best in the pause menu races this device's from
    // the next restart; the course best runs until then.
    await page.keyboard.press("Escape");
    const pausedGhost = page
      .getByRole("dialog", { name: "Paused" })
      .getByRole("radiogroup", { name: "Ghost" });
    await expect(
      pausedGhost.getByRole("radio", { name: "Course best" }),
    ).toHaveAttribute("aria-checked", "true");
    const ownBestAsked = page.waitForResponse((response) =>
      response.url().includes("best=mine"),
    );
    await pausedGhost.getByRole("radio", { name: "Your best" }).click();
    await ownBestAsked;
    await expect(pausedGhost).toContainText("Changes at the next restart.");
    expect((await getGhostDebugState(canvas)).finishMicroseconds).toBe(
      90_000_000,
    );
    await page.getByRole("button", { name: "Restart" }).click();
    await setSimulationPaused(canvas, true);
    expect((await getGhostDebugState(canvas)).finishMicroseconds).toBe(
      100_000_000,
    );
    await stepSimulation(canvas, 3);
    // On the kart it would fight it for the same pixels.
    expect(await getGhostDebugState(canvas)).toMatchObject({
      finishMicroseconds: 100_000_000,
      visible: false,
    });

    await setKartDebugPose(canvas, {
      position: {
        x: grid.x - grid.forward.x,
        y: grid.y + 0.05,
        z: grid.z - grid.forward.z,
      },
      rotation: { x: 0, y: grid.rotationY, z: 0 },
    });
    await stepSimulation(canvas, 1);
    expect((await getGhostDebugState(canvas)).visible).toBe(true);

    // Off hides it at once, though the race is paused.
    await page.keyboard.press("Escape");
    await stepSimulation(canvas, 1);
    await expect(
      pausedGhost.getByRole("radio", { name: "Your best" }),
    ).toHaveAttribute("aria-checked", "true");
    await pausedGhost.getByRole("radio", { name: "Off" }).click();
    await expect(
      pausedGhost.getByRole("radio", { name: "Off" }),
    ).toHaveAttribute("aria-checked", "true");
    expect((await getGhostDebugState(canvas)).visible).toBe(false);

    // A ghost link offers and races that racer's best, shown even though
    // the setting is Off. The link names the course, so the kart starts
    // the race.
    await page.goto(
      `/?ghost=fast_friend&course=${FALLS_VIEW_PARK_DOCUMENT.courseId}`,
    );
    await page
      .getByRole("button", { exact: true, name: "Race @fast_friend's ghost" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Choose your kart" }),
    ).toBeVisible();
    await page
      .getByRole("group", { name: "Official kart selection" })
      .getByRole("button")
      .first()
      .click();
    canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toHaveAttribute("data-scene-ready", "true", {
      timeout: 120_000,
    });
    expect((await getGhostDebugState(canvas)).finishMicroseconds).toBe(
      80_000_000,
    );
    // Clear of the kart, the racer's ghost shows though the setting is Off.
    await setSimulationPaused(canvas, true);
    await setKartDebugPose(canvas, {
      position: {
        x: grid.x - grid.forward.x,
        y: grid.y + 0.05,
        z: grid.z - grid.forward.z,
      },
      rotation: { x: 0, y: grid.rotationY, z: 0 },
    });
    await stepSimulation(canvas, 1);
    expect((await getGhostDebugState(canvas)).visible).toBe(true);
    // The pause menu offers the racer first, chosen though the setting is
    // Off. Off hides their ghost, and choosing them again shows it.
    await page.keyboard.press("Escape");
    await stepSimulation(canvas, 1);
    const racerChoice = pausedGhost.getByRole("radio", { name: "@fast_friend" });
    await expect(pausedGhost.getByRole("radio")).toHaveText([
      "@fast_friend",
      "Course best",
      "Your best",
      "Off",
    ]);
    await expect(racerChoice).toHaveAttribute("aria-checked", "true");
    await pausedGhost.getByRole("radio", { name: "Off" }).click();
    expect((await getGhostDebugState(canvas)).visible).toBe(false);
    await racerChoice.click();
    await expect(racerChoice).toHaveAttribute("aria-checked", "true");
    expect((await getGhostDebugState(canvas)).visible).toBe(true);
    // A best chosen is saved and raced from the next restart, and choosing
    // the racer again before it calls that off.
    await pausedGhost.getByRole("radio", { name: "Your best" }).click();
    await expect(pausedGhost).toContainText("Changes at the next restart.");
    await racerChoice.click();
    await expect(pausedGhost).not.toContainText("Changes at the next restart.");
    const courseBestAsked = page.waitForResponse((response) =>
      response.url().includes("best=course"),
    );
    await pausedGhost.getByRole("radio", { name: "Course best" }).click();
    await courseBestAsked;
    await expect(pausedGhost).toContainText("Changes at the next restart.");
    expect((await getGhostDebugState(canvas)).finishMicroseconds).toBe(
      80_000_000,
    );
    await page.getByRole("button", { name: "Restart" }).click();
    await setSimulationPaused(canvas, true);
    expect((await getGhostDebugState(canvas)).finishMicroseconds).toBe(
      90_000_000,
    );
    // The racer is still offered after it; Off is saved again for the
    // notes below.
    await page.keyboard.press("Escape");
    await stepSimulation(canvas, 1);
    await expect(
      pausedGhost.getByRole("radio", { name: "Course best" }),
    ).toHaveAttribute("aria-checked", "true");
    await expect(racerChoice).toHaveAttribute("aria-checked", "false");
    await pausedGhost.getByRole("radio", { name: "Off" }).click();

    // A racer with no time there is not offered, and the note says the
    // setting left Off races without a ghost.
    await page.goto("/?ghost=slow_friend");
    await expect(
      page.getByText(
        `@slow_friend has no time on ${FALLS_VIEW_PARK_DOCUMENT.name} yet, so you'll race without a ghost.`,
      ),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Race @/ })).toHaveCount(0);

    // The course is published again after a ghost link opens: the race
    // races their best on the new board.
    await page.goto("/?ghost=fast_friend");
    await expect(
      page.getByRole("button", { name: /Race @fast_friend's ghost/ }),
    ).toContainText(`Their best on ${FALLS_VIEW_PARK_DOCUMENT.name}: 1:20.000`);
    await page.route(
      `**/api/courses/${FALLS_VIEW_PARK_DOCUMENT.courseId}/published`,
      (route) =>
        route.fulfill({
          json: {
            courseId: FALLS_VIEW_PARK_DOCUMENT.courseId,
            document: FALLS_VIEW_PARK_DOCUMENT,
            publishedAt: new Date("2026-11-03T00:00:00.000Z").toISOString(),
            revision: 2,
            schemaVersion: 4,
          },
        }),
    );
    await page.route("**/api/leaderboards/falls-view-park/ghost?*", (route) => {
      const query = new URL(route.request().url()).searchParams;
      return route.fulfill({
        json: {
          ghost:
            query.get("best") === "racer" &&
            query.get("racer") === "fast_friend"
              ? { ...friendBest, courseRevision: 2 }
              : null,
        },
      });
    });
    await page
      .getByRole("button", { exact: true, name: "Race @fast_friend's ghost" })
      .click();
    await page
      .getByRole("group", { name: "Official kart selection" })
      .getByRole("button")
      .first()
      .click();
    canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toHaveAttribute("data-scene-ready", "true", {
      timeout: 120_000,
    });
    // (Falling back, with the setting Off, would race no ghost.)
    expect((await getGhostDebugState(canvas)).finishMicroseconds).toBe(
      80_000_000,
    );
  });

  test("keeps the rough-race HUD clear of mobile utilities", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "Mobile HUD layout only.");
    await page.setViewportSize({ height: 700, width: 350 });
    await page.goto("/?sandbox-course");
    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await setSimulationPaused(canvas, true);
    const raceStatus = page.getByRole("region", { name: "Race status" });
    const cluster = raceStatus.locator(".race-status-cluster");
    const reset = page.getByRole("button", { name: "Reset kart" });
    const pause = page.getByRole("button", { name: "Pause race" });

    await expect(raceStatus).toContainText("Lap01/02");
    await expect(raceStatus).toContainText("Race time0:00.0");
    await expect(raceStatus).not.toContainText("Gates");
    await expect(page.locator(".race-lifecycle-cue span")).toHaveText(
      /^[123]$/,
    );

    const [clusterBox, resetBox, pauseBox] = await Promise.all([
      cluster.boundingBox(),
      reset.boundingBox(),
      pause.boundingBox(),
    ]);
    expect(clusterBox).not.toBeNull();
    expect(resetBox).not.toBeNull();
    expect(pauseBox).not.toBeNull();
    expect((resetBox?.x ?? 0) + (resetBox?.width ?? 0)).toBeLessThanOrEqual(
      clusterBox?.x ?? 0,
    );
    expect((clusterBox?.x ?? 0) + (clusterBox?.width ?? 0)).toBeLessThanOrEqual(
      pauseBox?.x ?? 0,
    );
  });

  test("recovers a tumbled kart upright at Longeron Crossing's reset point", async ({
    page,
  }, testInfo) => {
    // Loading Longeron Crossing and stepping its race to the first
    // checkpoint takes close to two minutes here.
    testInfo.setTimeout(240_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "Race recovery integration only needs to run once.",
    );

    await page.goto("/");
    await pauseSimulationWhenSceneReady(page);
    await startSoloRace(page, undefined, "Longeron Crossing");
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toHaveAttribute(
      "data-course-document-id",
      LONGERON_CROSSING_DOCUMENT.courseId,
    );
    await advanceRaceToRacing(canvas);

    const firstCheckpoint = LONGERON_CROSSING_DOCUMENT.checkpoints[0];
    await crossRaceTarget(canvas, firstCheckpoint);
    // Upside down and tumbling, beside the course.
    await setKartDebugPose(canvas, {
      angularVelocity: { x: 3, y: 2, z: 1 },
      linearVelocity: { x: 5, y: -2, z: 4 },
      position: {
        x: firstCheckpoint.recovery.position.x + 4,
        y: firstCheckpoint.recovery.position.y + 3,
        z: firstCheckpoint.recovery.position.z + 4,
      },
      rotation: { x: 170, y: 20, z: -10 },
    });
    await requestRaceRecovery(canvas);

    expect(await getRaceDebugState(canvas)).toMatchObject({
      activeRecovery: { id: firstCheckpoint.id },
      state: "recovering",
    });
    const recovered = await getKartDebugState(canvas);
    expect(recovered).toMatchObject({ angularSpeed: 0, speed: 0 });
    // The kart's up, from its rotation: 1 when upright.
    const upY = ({ rotation: { x, z } }: { rotation: { x: number; z: number } }) =>
      1 - 2 * (x * x + z * z);
    // Upright, facing the reset point's way, at the reset point.
    expect(upY(recovered)).toBeGreaterThan(0.999);
    const recoveryYaw = (firstCheckpoint.recovery.rotation.y * Math.PI) / 180;
    expect(recovered.forward.x).toBeCloseTo(-Math.sin(recoveryYaw), 1);
    expect(recovered.forward.z).toBeCloseTo(-Math.cos(recoveryYaw), 1);
    const presentation = await getPresentationDebugState(canvas);
    expect(presentation.visualPosition.x).toBeCloseTo(
      firstCheckpoint.recovery.position.x,
    );
    expect(presentation.visualPosition.z).toBeCloseTo(
      firstCheckpoint.recovery.position.z,
    );

    // The recovery ends with the kart still upright, racing again.
    await stepSimulation(canvas, 120);
    expect((await getRaceDebugState(canvas)).state).toBe("racing");
    expect(upY(await getKartDebugState(canvas))).toBeGreaterThan(0.95);
  });

  test("recovers at the latest supported checkpoint and pauses stabilization", async ({
    page,
  }, testInfo) => {
    // Software WebGL renders every stepped frame on the CPU; see the two-lap
    // lifecycle test.
    testInfo.setTimeout(120_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "Race recovery integration only needs to run once.",
    );

    await page.goto("/?sandbox-course");
    await pauseSimulationWhenSceneReady(page);
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");

    expect(await getRaceDebugState(canvas)).toMatchObject({
      state: "countdown",
    });
    await setKartDebugPose(canvas, {
      angularVelocity: { x: 3, y: 2, z: 1 },
      linearVelocity: { x: 5, y: -2, z: 4 },
      position: { x: -12, y: -20, z: 5 },
      rotation: { x: 15, y: 20, z: -10 },
    });
    await requestRaceRecovery(canvas);

    const preRaceReset = await getPresentationDebugState(canvas);
    // Start recovery returns to the spawn behind the gate.
    const spawn = getCourseStartTransform(ROUGH_COURSE_DOCUMENT).position;
    expect(preRaceReset.visualPosition.x).toBeCloseTo(spawn.x);
    expect(preRaceReset.visualPosition.z).toBeCloseTo(spawn.z);
    expect(await getRaceDebugState(canvas)).toMatchObject({
      state: "countdown",
    });

    await advanceRaceToRacing(canvas);

    const firstCheckpoint = ROUGH_COURSE_DOCUMENT.checkpoints[0];
    await crossRaceTarget(canvas, firstCheckpoint);
    await setKartDebugPose(canvas, {
      angularVelocity: { x: 3, y: 2, z: 1 },
      linearVelocity: { x: 5, y: -2, z: 4 },
      position: { x: -12, y: 4, z: 5 },
      rotation: { x: 15, y: 20, z: -10 },
    });
    await requestRaceRecovery(canvas);
    await requestRaceRecovery(canvas);

    const recovering = await getRaceDebugState(canvas);
    const recoveredKart = await getKartDebugState(canvas);
    const presentation = await getPresentationDebugState(canvas);
    expect(recovering).toMatchObject({
      activeRecovery: { id: firstCheckpoint.id },
      expectedTargetId: ROUGH_COURSE_DOCUMENT.checkpoints[1].id,
      recoveryRemainingMicroseconds: 500_000,
      state: "recovering",
    });
    expect(recoveredKart).toMatchObject({
      angularSpeed: 0,
      speed: 0,
      verticalVelocity: 0,
    });
    const recoveryYaw =
      (firstCheckpoint.recovery.rotation.y * Math.PI) / 180;
    expect(recoveredKart.forward.x).toBeCloseTo(-Math.sin(recoveryYaw), 1);
    expect(recoveredKart.forward.z).toBeCloseTo(-Math.cos(recoveryYaw), 1);
    expect(presentation.visualPosition.x).toBeCloseTo(
      firstCheckpoint.recovery.position.x,
    );
    expect(presentation.visualPosition.z).toBeCloseTo(
      firstCheckpoint.recovery.position.z,
    );
    expect(presentation.cameraTrackedPosition).toEqual(
      presentation.visualPosition,
    );

    await stepSimulation(canvas, 10);
    const beforePause = await getRaceDebugState(canvas);
    await page
      .locator(".race-pause-button")
      .evaluate((button: HTMLButtonElement) => button.click());
    await expect(page.getByRole("dialog", { name: "Paused" })).toBeVisible();
    expect(await getRaceDebugState(canvas)).toMatchObject({
      recoveryRemainingMicroseconds: beforePause.recoveryRemainingMicroseconds,
      resumableState: "recovering",
      state: "paused",
    });
    await stepSimulation(canvas, 20);
    expect(
      (await getRaceDebugState(canvas)).recoveryRemainingMicroseconds,
    ).toBe(beforePause.recoveryRemainingMicroseconds);

    await page.getByRole("button", { name: "Resume" }).click();
    const resuming = await getRaceDebugState(canvas);
    expect(resuming).toMatchObject({
      elapsedRaceMicroseconds: beforePause.elapsedRaceMicroseconds,
      resumableState: "recovering",
      state: "resuming",
    });
    await expect(page.locator(".race-lifecycle-cue")).toBeVisible();
    await expect
      .poll(async () => (await getRaceDebugState(canvas)).state)
      .not.toBe("resuming");
    await setSimulationPaused(canvas, true);
    await stepSimulation(canvas, 40);
    const recovered = await getRaceDebugState(canvas);
    expect(recovered).toMatchObject({
      expectedTargetId: ROUGH_COURSE_DOCUMENT.checkpoints[1].id,
      recoveryRemainingMicroseconds: 0,
      state: "racing",
    });
    expect(recovered.elapsedRaceMicroseconds).toBeGreaterThan(
      beforePause.elapsedRaceMicroseconds,
    );
  });

  test("holds the Island Three loading screen before the countdown", async ({
    page,
  }, testInfo) => {
    // Software WebGL draws the exterior and the enclosure slowly; a small
    // viewport keeps it quick.
    testInfo.setTimeout(120_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "The loading screen flow only needs to run once.",
    );
    await page.setViewportSize({ height: 270, width: 480 });
    // The course asked for as it is chosen is unpublished, so each tap asks
    // again, and its answer waits until the test lets it go: the race is
    // still loading meanwhile.
    let asked = 0;
    let answerHeld = () => {};
    await page.route("**/api/courses/*/published", async (route) => {
      asked += 1;
      if (asked > 1) {
        await new Promise<void>((resolve) => {
          answerHeld = resolve;
        });
      }
      await route.fulfill({ json: { error: "Not found." }, status: 404 });
    });
    await page.goto("/?enclosure");
    await page.getByRole("button", { exact: true, name: "Time Trial" }).click();
    await chooseCourse(page);
    const solo = chosenKart(page);
    const cover = page.getByTestId("course-loading-screen");
    await expect.poll(() => asked).toBe(1);

    await solo.click();
    await expect(cover.getByRole("status")).toHaveText("Loading race…");
    // Next's dev indicator covers the corner Exit sits in, so use the keyboard.
    await cover.getByRole("button", { name: "Exit" }).press("Enter");
    await expect(cover).toHaveCount(0);
    answerHeld();
    await expect(solo).not.toHaveAttribute("aria-disabled", "true");

    await pauseSimulationWhenSceneReady(page);
    await solo.click();
    const startedAt = Date.now();
    await expect(cover).toBeVisible();
    // The same cover stays up as the race mounts beneath it: remounting it
    // would restart its view of the habitat.
    await cover.evaluate((element) => {
      element.dataset.firstCover = "true";
    });
    await expect.poll(() => asked).toBe(3);
    answerHeld();
    await expect(page.getByTestId("solo-time-trial-canvas")).toBeAttached();
    await expect(cover).toHaveAttribute("data-first-cover", "true");
    await expect(cover).toHaveCount(0, { timeout: 90_000 });
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(2_500);
    expect(
      await page.evaluate(
        () => (window as { coveredAtSceneReady?: boolean }).coveredAtSceneReady,
      ),
    ).toBe(false);
    expect(
      await getRaceDebugState(page.getByTestId("solo-time-trial-canvas")),
    ).toMatchObject({ state: "countdown" });
    // Behind the cover the park grew after the first frame, and it stands
    // before the countdown.
    expect(
      (await getCollisionDebugState(page.getByTestId("solo-time-trial-canvas")))
        .coursePark,
    ).toEqual({ colliders: 155, draws: 7 });
  });

  test("keeps the mobile solo canvas sized and kart centered", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "mobile",
      "Mobile rendering path only.",
    );

    await page.goto("/?sandbox-course");

    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toBeVisible();

    const box = await canvas.boundingBox();
    const viewport = page.viewportSize();

    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    expect(Math.round(box?.width ?? 0)).toBe(viewport?.width);
    expect(Math.round(box?.height ?? 0)).toBe(viewport?.height);

    const canvasSize = await canvas.evaluate((element) => {
      const htmlCanvas = element as HTMLCanvasElement;

      return {
        clientHeight: htmlCanvas.clientHeight,
        clientWidth: htmlCanvas.clientWidth,
        height: htmlCanvas.height,
        width: htmlCanvas.width,
      };
    });

    expect(canvasSize.clientWidth).toBe(viewport?.width);
    expect(canvasSize.clientHeight).toBe(viewport?.height);
    expect(canvasSize.width).toBeGreaterThan(0);
    expect(canvasSize.height).toBeGreaterThan(0);

    const kartPoint = await getKartScreenPoint(canvas);

    expect(kartPoint).not.toBeNull();
    expect(Math.abs((kartPoint?.x ?? 0) - (box?.width ?? 0) / 2)).toBeLessThan(
      (box?.width ?? 0) * 0.12,
    );
    expect(kartPoint?.y ?? 0).toBeGreaterThan((box?.height ?? 0) * 0.35);
    expect(kartPoint?.y ?? 0).toBeLessThan((box?.height ?? 0) * 0.78);
  });

  test("accelerates the solo kart through the tuned movement controller", async ({
    page,
  }) => {
    await page.goto("/?sandbox-course");

    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toBeVisible();

    await expect
      .poll(async () => getKartDebugState(canvas))
      .toMatchObject({ supportCount: 4 });
    const startState = await getKartDebugState(canvas);

    await canvas.click();
    await page.keyboard.down("ArrowUp");

    try {
      await expect
        .poll(async () => {
          const state = await getKartDebugState(canvas);

          return state.speed;
        })
        .toBeGreaterThan(startState.speed);
      await expect
        .poll(async () => {
          const state = await getKartDebugState(canvas);

          return Math.hypot(state.x - startState.x, state.z - startState.z);
        })
        .toBeGreaterThan(scaleReferenceKartLength(0.75));
    } finally {
      await page.keyboard.up("ArrowUp");
    }

    const movedState = await getKartDebugState(canvas);
    expect(movedState.speed).toBeGreaterThan(startState.speed);
    expect(Math.abs(movedState.y - startState.y)).toBeLessThan(
      scaleReferenceKartLength(0.1),
    );
    expect(Math.abs(movedState.verticalVelocity)).toBeLessThan(0.5);
    expect(
      Math.hypot(movedState.x - startState.x, movedState.z - startState.z),
    ).toBeGreaterThan(scaleReferenceKartLength(0.75));

    await page.keyboard.press("r");
    await expect
      .poll(async () => {
        const state = await getKartDebugState(canvas);
        return Math.hypot(state.x - startState.x, state.z - startState.z);
      })
      .toBeLessThan(scaleReferenceKartLength(0.1));
  });

  test("resolves split grass contacts per tire and coasts shorter on turf, then lawn", async ({
    page,
  }) => {
    // Software WebGL renders every stepped frame on the CPU; see the two-lap
    // lifecycle test.
    test.setTimeout(90_000);
    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await advanceRaceToRacing(canvas);
    const pose = (z: number) => ({
      position: { x: 10, y: BALANCED_KART_UPRIGHT_ROOT_HEIGHT, z },
      rotation: { x: 0, y: 90, z: 0 },
    });
    await setKartDebugPose(canvas, pose(20));
    await stepSimulation(canvas, 30);
    const split = await getKartDebugState(canvas);
    expect(split.supportCount).toBe(4);
    expect(split.wheelSurfaceMaterials).toEqual({
      "front-left": { id: "surface.short-grass", version: 1 },
      "rear-left": { id: "surface.short-grass", version: 1 },
      "front-right": { id: "surface.standard-course", version: 1 },
      "rear-right": { id: "surface.standard-course", version: 1 },
    });
    const coastSpeeds: number[] = [];
    for (const z of [18, 21, 25]) {
      await setKartDebugPose(canvas, pose(z));
      await stepSimulation(canvas, 30);
      const settled = await getKartDebugState(canvas);
      await setKartDebugPose(canvas, {
        position: { x: settled.x, y: settled.y, z: settled.z },
        rotation: { x: 0, y: 90, z: 0 },
        linearVelocity: { x: -2, y: 0, z: 0 },
      });
      await stepSimulation(canvas, 60);
      coastSpeeds.push((await getKartDebugState(canvas)).speed);
    }
    expect(coastSpeeds[0] - coastSpeeds[1]).toBeGreaterThan(0.15);
    expect(coastSpeeds[1] - coastSpeeds[2]).toBeGreaterThan(0.15);
    await setKartDebugPose(canvas, {
      ...pose(22),
      position: { x: 10, y: 3, z: 22 },
    });
    await stepSimulation(canvas);
    const airborne = await getKartDebugState(canvas);
    expect(airborne.supportCount).toBe(0);
    expect(Object.values(airborne.wheelSurfaceMaterials)).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  test("keeps the Handling Kart drivable through launch", async ({
    page,
  }) => {
    await useBundledHandlingKart(page);
    await page.goto("/?sandbox-course");
    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await advanceRaceToRacing(canvas);
    await canvas.click();
    await page.keyboard.down("ArrowUp");

    let samples: KartDebugState[] = [];
    try {
      samples = await stepSimulationWithKartSamples(
        canvas,
        Math.ceil(2 / DEFAULT_FIXED_STEP_SECONDS),
      );
    } finally {
      await page.keyboard.up("ArrowUp");
    }

    const minimumUpY = Math.min(...samples.map(({ up }) => up.y));
    let currentAirborneSteps = 0;
    let maximumAirborneSteps = 0;
    for (const { supportCount } of samples) {
      currentAirborneSteps = supportCount === 0 ? currentAirborneSteps + 1 : 0;
      maximumAirborneSteps = Math.max(
        maximumAirborneSteps,
        currentAirborneSteps,
      );
    }
    const maximumAngularSpeed = Math.max(
      ...samples.map(({ angularSpeed }) => angularSpeed),
    );
    const supportedStepRatio =
      samples.filter(({ supportCount }) => supportCount >= 2).length /
      samples.length;
    const finalState = samples.at(-1);
    const evidence = JSON.stringify({
      finalState,
      maximumAirborneSteps,
      maximumAngularSpeed,
      minimumUpY,
      supportedStepRatio,
    });

    expect(finalState?.speed, evidence).toBeGreaterThan(1);
    expect(finalState?.supportCount, evidence).toBeGreaterThanOrEqual(2);
    expect(minimumUpY, evidence).toBeGreaterThan(0.85);
    expect(supportedStepRatio, evidence).toBeGreaterThan(0.9);
    expect(maximumAirborneSteps, evidence).toBeLessThan(
      Math.ceil(0.1 / DEFAULT_FIXED_STEP_SECONDS),
    );
    expect(maximumAngularSpeed, evidence).toBeLessThan(5);
  });

  test("corners the Handling Kart harder on its soft tires", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await useBundledHandlingKart(page);
    await page.goto("/?sandbox-course");
    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await advanceRaceToRacing(canvas);
    await canvas.click();
    const start = await getKartDebugState(canvas);
    // Half a second of full lock from 3 m/s on the start's pavement.
    const corner = async () => {
      await setKartDebugPose(canvas, {
        linearVelocity: {
          x: start.forward.x * 3,
          y: 0,
          z: start.forward.z * 3,
        },
        position: { x: start.x, y: start.y, z: start.z },
        rotation: { x: 0, y: start.rotationY, z: 0 },
      });
      await page.keyboard.down("ArrowLeft");
      try {
        const samples = await stepSimulationWithKartSamples(
          canvas,
          Math.ceil(0.5 / DEFAULT_FIXED_STEP_SECONDS),
        );
        const settled = samples.slice(Math.floor(samples.length / 2));
        expect(
          settled.every(({ wheelSurfaceMaterials }) =>
            Object.values(wheelSurfaceMaterials).every(
              (material) => material?.id === "surface.standard-course",
            ),
          ),
        ).toBe(true);
        expect(Math.min(...settled.map(({ supportCount }) => supportCount)))
          .toBe(4);
        return (
          settled.reduce(
            (sum, { linearVelocity, yawRate }) =>
              sum +
              Math.abs(yawRate) * Math.hypot(linearVelocity.x, linearVelocity.z),
            0,
          ) / settled.length
        );
      } finally {
        await page.keyboard.up("ArrowLeft");
      }
    };

    const soft = await corner();
    // The same kart on standard rubber's pavement values.
    await canvas.evaluate((element, standardRubber) =>
      element.dispatchEvent(
        new CustomEvent("setKartDevelopmentValues", {
          detail: {
            values: {
              peakGripCoefficient: standardRubber.peakGripCoefficient,
              rollingResistanceCoefficient:
                standardRubber.rollingResistanceCoefficient,
              slidingGripCoefficient: standardRubber.slidingGripCoefficient,
            },
          },
        }),
      ),
      { ...DEFAULT_TIRE_SURFACE_INTERACTION },
    );
    const standard = await corner();

    expect(
      HANDLING_KART_SNAPSHOT.registryReferences.tireCompound.id,
    ).toBe("tire-compound.soft-rubber");
    // Both runs turned: a still kart would make the ratio meaningless.
    expect(standard, JSON.stringify({ soft, standard })).toBeGreaterThan(3);
    expect(soft / standard, JSON.stringify({ soft, standard })).toBeGreaterThan(
      1.15,
    );
    expect(soft / standard).toBeLessThan(1.6);
  });

  test("steers the front wheels while turning the solo kart", async ({
    page,
  }) => {
    await page.goto("/?sandbox-course");

    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toBeVisible();

    const startState = await getKartDebugState(canvas);

    await canvas.click();
    await page.keyboard.down("ArrowUp");
    await page.keyboard.down("ArrowLeft");

    let turnedState = await getKartDebugState(canvas);

    try {
      await expect
        .poll(async () => {
          turnedState = await getKartDebugState(canvas);

          return turnedState.steerAngle;
        })
        .toBeGreaterThan(0);
      await expect
        .poll(async () => {
          turnedState = await getKartDebugState(canvas);

          return Math.hypot(
            turnedState.x - startState.x,
            turnedState.z - startState.z,
          );
        })
        .toBeGreaterThan(0.5);
    } finally {
      await page.keyboard.up("ArrowLeft");
      await page.keyboard.up("ArrowUp");
    }

    expect(turnedState.steerAngle).toBeGreaterThan(0);
    expect(turnedState.steerAngle).toBeLessThanOrEqual(
      BALANCED_KART_SNAPSHOT.physicalProfile.steering.maximumCenterAngle,
    );
    expect(
      Math.hypot(turnedState.x - startState.x, turnedState.z - startState.z),
    ).toBeGreaterThan(0.5);
  });

  test("brakes before engaging reverse", async ({ page }) => {
    await page.goto("/?sandbox-course");

    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await waitForSceneReady(canvas);
    await canvas.click();
    await page.keyboard.down("ArrowUp");

    try {
      await expect
        .poll(async () => (await getKartDebugState(canvas)).speed)
        .toBeGreaterThan(2);
    } finally {
      await page.keyboard.up("ArrowUp");
    }

    const preBrakingLoads = (await getKartDebugState(canvas)).wheelLoads;
    const preBrakingFrontMinusRear =
      (preBrakingLoads["front-left"] ?? 0) +
      (preBrakingLoads["front-right"] ?? 0) -
      (preBrakingLoads["rear-left"] ?? 0) -
      (preBrakingLoads["rear-right"] ?? 0);

    await page.keyboard.down("ArrowDown");

    try {
      await expect
        .poll(async () => {
          const { wheelLoads } = await getKartDebugState(canvas);
          const frontLoad =
            (wheelLoads["front-left"] ?? 0) + (wheelLoads["front-right"] ?? 0);
          const rearLoad =
            (wheelLoads["rear-left"] ?? 0) + (wheelLoads["rear-right"] ?? 0);

          return frontLoad - rearLoad - preBrakingFrontMinusRear;
        })
        .toBeGreaterThan(40 * REFERENCE_KART_MASS_SCALE);
      await expect
        .poll(async () => (await getKartDebugState(canvas)).speed)
        .toBeLessThan(0.5);
      await expect
        .poll(async () => (await getKartDebugState(canvas)).speed)
        .toBeLessThan(-0.4);
    } finally {
      await page.keyboard.up("ArrowDown");
    }
  });

  test("shows derived construction, runtime behavior, and practical stats while testing", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(60_000);
    await page.goto("/?sandbox-course");
    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    const touchControls = page.getByRole("group", {
      name: "Touch driving controls",
    });
    if (testInfo.project.name === "mobile") {
      await expect(touchControls).toBeVisible();
    }
    await expect(
      page.getByRole("button", { name: "Kart stats" }),
    ).toHaveCount(0);
    await expect(canvas).toHaveAttribute("aria-keyshortcuts", "T");
    const tuningHint = page.getByText(/T · Stats/);
    if (testInfo.project.name === "desktop") {
      await expect(tuningHint).toBeVisible();
    } else {
      await expect(tuningHint).toBeHidden();
    }
    await waitForSceneReady(canvas);
    await canvas.focus();
    await page.keyboard.press("t");

    const drawer = page.getByRole("region", {
      name: "Kart stats",
    });
    const close = page.getByRole("button", { name: "Close" });
    await expect(drawer).toBeVisible();
    await expect(close).toBeFocused();
    await expect(
      drawer.getByRole("button", { name: /Derived construction/ }),
    ).toBeVisible();
    await expect(
      drawer.getByRole("button", { name: /Derived runtime behavior/ }),
    ).toBeVisible();
    await expect(
      drawer.getByRole("button", { name: /Practical stats/ }),
    ).toBeVisible();
    await expect(drawer).toContainText(
      `${BALANCED_KART_SNAPSHOT.massProperties.totalMass.toFixed(3)} kg`,
    );
    await expect(drawer).toContainText(
      `${BALANCED_KART_SNAPSHOT.physicalProfile.drivetrain.maximumDriveForce.toFixed(2)} N`,
    );
    for (const [label, value] of Object.entries(
      BALANCED_KART_SNAPSHOT.playerStats,
    )) {
      const stat = drawer.getByText(label, { exact: true }).locator("..");
      await expect(stat).toBeVisible();
      await expect(stat.getByText(`${value}/100`, { exact: true })).toBeVisible();
    }
    await expect(drawer).not.toContainText("Movement");
    await expect(drawer).not.toContainText("They cannot be overridden here.");
    await expect(drawer.locator('button[aria-label^="Explain "]')).toHaveCount(
      0,
    );
    if (testInfo.project.name === "mobile") {
      await expect(touchControls).toBeHidden();
    }
    await expect(page.getByRole("dialog", { name: "Paused" })).toHaveCount(0);
    const bounds = await drawer.boundingBox();
    const viewport = page.viewportSize();
    expect(bounds).not.toBeNull();
    expect(viewport).not.toBeNull();
    expect(bounds?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect(bounds?.y ?? -1).toBeGreaterThanOrEqual(0);
    expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(
      viewport?.width ?? 0,
    );
    expect((bounds?.y ?? 0) + (bounds?.height ?? 0)).toBeLessThanOrEqual(
      viewport?.height ?? 0,
    );

    await expect((await getKartDebugState(canvas)).developmentValues).toEqual(
      BALANCED_KART_DEVELOPMENT_VALUES,
    );

    await close.click();
    await expect(drawer).toHaveCount(0);
    await expect(canvas).toBeFocused();
    await expect(
      page.getByRole("button", { name: "Kart stats" }),
    ).toHaveCount(0);
    if (testInfo.project.name === "mobile") {
      await expect(touchControls).toBeVisible();
    }

    await setSimulationPaused(canvas, false);
    await page.keyboard.press("t");
    await expect(drawer).toBeVisible();
    await page.keyboard.press("t");
    await expect(drawer).toHaveCount(0);
    await expect(canvas).toBeFocused();
    await page.keyboard.press("t");
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Paused" })).toBeVisible();
    await expect(drawer).toHaveCount(0);
    await expect(canvas).not.toHaveAttribute("aria-keyshortcuts");
    await page.getByRole("button", { name: "Resume" }).click();
    await expect(drawer).toHaveCount(0);
    await expect(canvas).toHaveAttribute("aria-keyshortcuts", "T");
    if (testInfo.project.name === "mobile") {
      await expect(touchControls).toBeVisible();
    }
  });

  test("resets an upside-down kart with orientation and momentum cleared", async ({
    page,
  }) => {
    await page.goto("/?sandbox-course");

    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toBeVisible();
    await advanceRaceToRacing(canvas);
    await setKartDebugPose(canvas, {
      angularVelocity: { x: 2, y: 1, z: 3 },
      linearVelocity: { x: 4, y: -8, z: 2 },
      position: { x: 38, y: -10.1, z: 8 },
      rotation: { x: 0, y: 0, z: 180 },
    });

    const fallingState = await getKartDebugState(canvas);

    expect(fallingState.isOverGround).toBe(false);
    expect(Math.abs(fallingState.rotationZ)).toBeGreaterThan(170);
    expect(fallingState.angularSpeed).toBeGreaterThan(1);

    await stepSimulation(canvas);

    const resetState = await getKartDebugState(canvas);

    expect(resetState.x).toBeCloseTo(
      getCourseStartTransform(ROUGH_COURSE_DOCUMENT).position.x +
        BALANCED_KART_SNAPSHOT.massProperties.centerOfMass.z,
      2,
    );
    // The page reports the kart's height to the nearest centimeter, so a
    // centimeter is the finest this can hold: the upright height sits just
    // under a half centimeter (0.0649), where a hair's rise rounds up.
    expect(
      Math.abs(resetState.y - BALANCED_KART_UPRIGHT_ROOT_HEIGHT),
    ).toBeLessThan(0.01);
    expect(resetState.z).toBeCloseTo(0, 2);
    // Euler angles are degenerate at 90° yaw, so compare quaternions.
    expect(angleFromYawDegrees(resetState.rotation, 90)).toBeLessThan(0.05);
    expect(Math.abs(resetState.verticalVelocity)).toBeLessThanOrEqual(
      resetState.developmentValues.gravity * DEFAULT_FIXED_STEP_SECONDS + 0.01,
    );
    expect(resetState.angularSpeed).toBeLessThan(0.05);
    // A floor course feels its habitat's full floor gravity.
    expect(resetState.localGravity).toBeCloseTo(9.81, 2);
  });

  test("physically rights an upside-down kart in place across supported input", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(60_000);
    await page.goto("/?sandbox-course");
    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await advanceRaceToRacing(canvas);
    await setSimulationPaused(canvas, true);
    await setKartDebugPose(canvas, {
      angularVelocity: { x: 0, y: 0, z: 0 },
      linearVelocity: { x: scaleReferenceKartLength(0.8), y: 0, z: 0 },
      position: {
        x: 4,
        y: scaleReferenceKartLength(0.46),
        z: 0,
      },
      rotation: { x: 0, y: 90, z: 180 },
    });
    await stepSimulation(canvas, 5);

    const inverted = await getKartDebugState(canvas);
    expect(inverted.up.y).toBeLessThan(-0.8);
    expect(inverted.manualRightingCount).toBe(0);
    expect(await getRaceDebugState(canvas)).toMatchObject({ state: "racing" });

    if (testInfo.project.name === "mobile") {
      const kartPoint = await getKartScreenPoint(canvas);
      const canvasBounds = await canvas.boundingBox();
      const tap = {
        button: 0,
        clientX: (canvasBounds?.x ?? 0) + (kartPoint?.x ?? 0),
        clientY: (canvasBounds?.y ?? 0) + (kartPoint?.y ?? 0),
        isPrimary: false,
        pointerId: 32,
        pointerType: "touch",
      };
      await canvas.dispatchEvent("pointerdown", tap);
      await canvas.dispatchEvent("pointerup", tap);
    } else {
      await canvas.focus();
      await page.keyboard.press("r");
    }

    await stepSimulation(canvas);
    const impulseState = await getKartDebugState(canvas);
    expect(impulseState.manualRightingCount).toBe(1);
    expect(impulseState.manualRightingCooldownSeconds).toBeGreaterThan(0);
    expect(impulseState.angularSpeed).toBeGreaterThan(0.2);
    expect(impulseState.up.y).toBeLessThan(0);
    expect(impulseState.x).toBeCloseTo(inverted.x, 0);
    expect(impulseState.z).toBeCloseTo(inverted.z, 0);
    expect(await getRaceDebugState(canvas)).toMatchObject({ state: "racing" });

    const rightingSamples = await stepSimulationWithKartSamples(canvas, 600);
    const upright = rightingSamples.find(
      (sample) => sample.up.y > 0.7 && sample.supportCount > 0,
    );
    expect(upright).toBeDefined();
    const settledUpright = rightingSamples.at(-1);
    expect(settledUpright?.up.y).toBeGreaterThan(0.7);
    expect(settledUpright?.supportCount).toBeGreaterThan(0);
    expect(Math.abs((upright?.x ?? 0) - inverted.x)).toBeLessThan(
      scaleReferenceKartLength(2),
    );
    expect(Math.abs((upright?.z ?? 0) - inverted.z)).toBeLessThan(
      scaleReferenceKartLength(2),
    );
    expect(await getRaceDebugState(canvas)).toMatchObject({ state: "racing" });

    if (testInfo.project.name === "desktop") {
      await setKartDebugPose(canvas, {
        angularVelocity: { x: 0, y: 0, z: 0 },
        linearVelocity: { x: 0, y: 0, z: 0 },
        position: {
          x: 4,
          y: REFERENCE_KART_UPRIGHT_ROOT_HEIGHT,
          z: 0,
        },
        rotation: { x: 0, y: 90, z: 0 },
      });
      await stepSimulation(canvas, 2);
      await page.keyboard.press("r");
      await stepSimulation(canvas);
      expect((await getKartDebugState(canvas)).manualRightingCount).toBe(1);
      expect(await getRaceDebugState(canvas)).toMatchObject({
        state: "recovering",
      });
    }
  });

  test("preserves airborne rotation and lands without an upright snap", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/?sandbox-course");

    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await setSimulationPaused(canvas, true);
    await setKartDebugPose(canvas, {
      angularVelocity: { x: 0, y: 0, z: 2 },
      linearVelocity: { x: 0, y: 0, z: 0 },
      position: { x: 0, y: 2, z: 8 },
      rotation: { x: 0, y: 0, z: 15 },
    });

    const launchState = await getKartDebugState(canvas);

    await stepSimulation(canvas, 6);

    const airborneState = await getKartDebugState(canvas);

    expect(airborneState.supportCount).toBe(0);
    expect(airborneState.y).toBeLessThan(launchState.y);
    expect(
      Math.abs(airborneState.rotationZ - launchState.rotationZ),
    ).toBeGreaterThan(4.5);

    const landingSamples = await stepSimulationWithKartSamples(canvas, 300);
    const landedState = landingSamples.at(-1)!;
    const maximumUpStep = Math.max(
      ...landingSamples
        .slice(1)
        .map((state, index) =>
          Math.abs(state.up.y - landingSamples[index].up.y),
        ),
    );

    expect(landedState.y).toBeLessThan(1);
    expect(Math.abs(landedState.verticalVelocity)).toBeLessThan(0.05);
    expect(landedState.angularSpeed).toBeLessThan(0.05);
    expect(maximumUpStep).toBeLessThan(0.35);
    expect(Math.abs(landedState.up.y)).toBeGreaterThan(0.9);
    if (landedState.up.y > 0) {
      expect(Math.abs(landedState.rotationZ)).toBeLessThan(10);
    } else {
      expect(Math.abs(landedState.rotationZ)).toBeGreaterThan(170);
    }
  });

  test("corrects the chase camera against the visible wall and releases it", async ({
    page,
  }) => {
    await page.goto("/?sandbox-course");
    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await setSimulationPaused(canvas, true);
    await setKartDebugPose(canvas, {
      position: { x: 0, y: REFERENCE_KART_UPRIGHT_ROOT_HEIGHT, z: -16.5 },
      rotation: { x: 0, y: 180, z: 0 },
    });

    const obstructedCamera = await getCameraDebugState(canvas);

    expect(obstructedCamera.obstructed).toBe(true);
    expect(obstructedCamera.obstructionDistance).not.toBeNull();
    expect(obstructedCamera.obstructionDistance).toBeLessThan(6);

    await setKartDebugPose(canvas, {
      position: { x: 0, y: REFERENCE_KART_UPRIGHT_ROOT_HEIGHT, z: -7 },
      rotation: { x: 0, y: 180, z: 0 },
    });

    const clearCamera = await getCameraDebugState(canvas);

    expect(clearCamera.obstructed).toBe(false);
    expect(clearCamera.obstructionDistance).toBeNull();
    expect(clearCamera.snapCount).toBeGreaterThan(obstructedCamera.snapCount);

    await setKartDebugPose(canvas, {
      position: { x: 0, y: REFERENCE_KART_UPRIGHT_ROOT_HEIGHT, z: -17 },
      rotation: { x: 0, y: 180, z: 0 },
    });

    const closeCamera = await getCameraDebugState(canvas);

    expect(closeCamera.obstructed).toBe(true);
    expect(closeCamera.obstructionDistance).not.toBeNull();
    expect(closeCamera.obstructionDistance).toBeGreaterThanOrEqual(0);
    expect(closeCamera.obstructionDistance).toBeLessThan(1);
  });

  test("cuts to the rear view while look behind is held, and back", async ({
    page,
  }, testInfo) => {
    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    // Positive while the camera faces back along the chase heading.
    const facingBack = async () => {
      const camera = await getCameraDebugState(canvas);
      return {
        facing: Math.sign(
          (camera.cameraPosition.x - camera.lookTarget.x) *
            camera.chaseHeading.x +
            (camera.cameraPosition.z - camera.lookTarget.z) *
              camera.chaseHeading.z,
        ),
        lookingBehind: camera.lookingBehind,
      };
    };
    expect(await facingBack()).toEqual({ facing: -1, lookingBehind: false });

    const mobile = testInfo.project.name === "mobile";
    const button = page.getByRole("button", { name: "Look behind" });
    if (mobile) {
      const bounds = await button.boundingBox();
      expect(bounds?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(bounds?.height ?? 0).toBeGreaterThanOrEqual(44);
      await button.dispatchEvent("pointerdown", {
        buttons: 1,
        pointerId: 31,
        pointerType: "touch",
      });
      await expect(button).toHaveAttribute("aria-pressed", "true");
    } else {
      await expect(button).toBeHidden();
      await page.keyboard.down("KeyC");
    }
    await expect
      .poll(facingBack)
      .toEqual({ facing: 1, lookingBehind: true });

    if (mobile) {
      await button.dispatchEvent("pointerup", {
        pointerId: 31,
        pointerType: "touch",
      });
    } else {
      await page.keyboard.up("KeyC");
    }
    await expect
      .poll(facingBack)
      .toEqual({ facing: -1, lookingBehind: false });
    if (mobile) return;

    // Pausing while it's held cuts forward before the race freezes.
    await page.keyboard.down("KeyC");
    await expect
      .poll(facingBack)
      .toEqual({ facing: 1, lookingBehind: true });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    expect(await facingBack()).toEqual({ facing: -1, lookingBehind: false });
    await page.keyboard.up("KeyC");
  });

  test("races from the onboard camera when First-person view is on, and back to the chase when switched off", async ({
    page,
  }) => {
    await page.goto("/?sandbox-course");
    await page.getByRole("button", { name: "Open utility menu" }).click();
    await page.getByRole("switch", { name: "First-person view" }).click();
    expect(
      await page.evaluate(() =>
        window.localStorage.getItem("titan-racers.first-person.v1"),
      ),
    ).toBe("on");
    await page.keyboard.press("Escape");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    const lensGap = async () => {
      const [camera, { visualPosition: kart }] = await Promise.all([
        getCameraDebugState(canvas),
        getPresentationDebugState(canvas),
      ]);
      return {
        firstPerson: camera.firstPerson,
        gap: Math.hypot(
          camera.shownPosition.x - kart.x,
          camera.shownPosition.y - kart.y,
          camera.shownPosition.z - kart.z,
        ),
        nearClip: camera.nearClip,
      };
    };
    await expect
      .poll(async () => (await lensGap()).firstPerson, { timeout: 15_000 })
      .toBe(true);
    const onboard = await lensGap();
    expect(onboard.nearClip).toBeCloseTo(0.01, 5);
    // On the kart, where the chase sits metres back.
    expect(onboard.gap).toBeLessThan(0.45);

    await page.keyboard.press("Escape");
    const toggle = page.getByRole("switch", { name: "First-person view" });
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(
      await page.evaluate(() =>
        window.localStorage.getItem("titan-racers.first-person.v1"),
      ),
    ).toBe("off");
    await page.getByRole("button", { name: "Resume" }).click();
    // The switch shows once the resume countdown hands back to the race.
    await expect
      .poll(async () => (await lensGap()).firstPerson, { timeout: 15_000 })
      .toBe(false);
    const chase = await lensGap();
    expect(chase.nearClip).toBeCloseTo(0.1, 5);
    expect(chase.gap).toBeGreaterThan(1);
  });

  test("registers course collision and lighting setup", async ({ page }) => {
    await page.route("**/api/courses/rough-course/published", async (route) => {
      await route.fulfill({
        body: JSON.stringify({ error: "Published course not found." }),
        contentType: "application/json",
        status: 404,
      });
    });
    await page.goto("/?sandbox-course");

    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    const collisionState = await getCollisionDebugState(canvas);

    expect(collisionState.barrelCollisionAxis).toBe(1);
    expect(collisionState.barrelCollisionHeight).toBe(0.9);
    expect(collisionState.barrelCollisionRadius).toBe(0.45);
    expect(collisionState.barrelMaterialMapped).toBe(true);
    expect(collisionState.barrelPhysicsFriction).toBe(0.7);
    expect(collisionState.barrelPhysicsGroup).toBe(PHYSICS_GROUP.solidObstacle);
    expect(collisionState.barrelPhysicsMask).toBe(PHYSICS_MASK.solidObstacle);
    expect(collisionState.barrelPhysicsRestitution).toBe(0);
    expect(collisionState.courseEntityCount).toBe(127);
    expect(collisionState.directionalLightCount).toBe(1);
    // The sun renders at the enclosure's sunlight, linear red, green, blue.
    expect(collisionState.sunLinearColor?.r).toBeCloseTo(0.78, 2);
    expect(collisionState.sunLinearColor?.g).toBeCloseTo(0.91 * 0.78, 2);
    expect(collisionState.sunLinearColor?.b).toBeCloseTo(0.78 * 0.78, 2);
    // The rough course keeps its accepted key-light direction.
    const [pitch, yaw] = [52, 38].map((degrees) => (degrees * Math.PI) / 180);
    expect(collisionState.sunDirection?.x).toBeCloseTo(
      Math.sin(pitch) * Math.sin(yaw),
    );
    expect(collisionState.sunDirection?.y).toBeCloseTo(Math.cos(pitch));
    expect(collisionState.sunDirection?.z).toBeCloseTo(
      Math.sin(pitch) * Math.cos(yaw),
    );
    expect(collisionState.sunCastsShadows).toBe(true);
    expect(collisionState.sunShadowResolution).toBe(2048);
    expect(collisionState.groundCollisionShape).toBe("box");
    expect(collisionState.groundCollisionHalfExtentX).toBe(44);
    expect(collisionState.groundCollisionOffsetY).toBe(0);
    expect(collisionState.groundIsDrivable).toBe(true);
    expect(collisionState.obstacleAInteractionRadius).toBe(0.9);
    expect(collisionState.obstacleCount).toBe(2);
    expect(collisionState.rampCount).toBe(8);
    expect(collisionState.obstacleBlocksKart).toBe(true);
    expect(collisionState.startClear).toBe(true);
    expect(collisionState.startLineHasCollision).toBe(false);
    expect(collisionState.startLineHasRigidBody).toBe(false);
    expect(collisionState.startLineVisualCenterY).toBeCloseTo(-0.001);
    expect(collisionState.startLineVisualThickness).toBeCloseTo(0.002);
  });

  for (const surface of ["grass", "standard"] as const) {
    test(`bounds thin-barrier penetration above top speed on ${surface} at any step offset`, async ({
      page,
    }) => {
      // The shipped course is grass; standard ground stays as a second case.
      const course = structuredClone(ROUGH_COURSE_DOCUMENT);
      if (surface === "standard") {
        course.objects.find((object) => object.id === "ground")!
          .collision!.surfaceMaterial = {
          id: "surface.standard-course",
          version: 1,
        };
      }
      await useBundledCourse(page, course);
      await page.goto("/?sandbox-course&collision-fixtures");
      await startSoloRace(page);

      const canvas = page.getByTestId("solo-time-trial-canvas");
      await setSimulationPaused(canvas, true);

      const stepTravel =
        CCD_THIN_WALL_APPROACH_SPEED * DEFAULT_FIXED_STEP_SECONDS;
      for (let offset = 0; offset < CCD_THIN_WALL_START_OFFSETS; offset += 1) {
        const startX = -29.5 + (offset / CCD_THIN_WALL_START_OFFSETS) * stepTravel;
        await setKartDebugPose(canvas, {
          angularVelocity: { x: 0, y: 0, z: 0 },
          linearVelocity: { x: -CCD_THIN_WALL_APPROACH_SPEED, y: 0, z: 0 },
          position: { x: startX, y: REFERENCE_KART_UPRIGHT_ROOT_HEIGHT, z: 24 },
          rotation: { x: 0, y: 90, z: 0 },
        });
        const samples = await stepSimulationWithKartSamples(canvas, 30);
        const collision = await getCollisionResponseDebugState(canvas);
        const minimumX = Math.min(...samples.map((sample) => sample.x));
        const minimumY = Math.min(...samples.map((sample) => sample.y));
        const context = `${surface} start x=${startX.toFixed(3)}`;

        expect(collision.ccdMotionThreshold, context).toBeCloseTo(
          BALANCED_KART_CCD_CONFIGURATION.motionThreshold,
          2,
        );
        expect(collision.ccdSweptSphereRadius, context).toBeCloseTo(
          BALANCED_KART_CCD_CONFIGURATION.sweptSphereRadius,
          2,
        );
        expect(collision.contactedEntityNames, context).toContain(
          "collision-ccd-thin-wall",
        );
        expect(collision.maximumApproachSpeed, context).toBeGreaterThan(
          BALANCED_KART_DEVELOPMENT_VALUES.maxForwardSpeed,
        );
        expect(collision.maximumPhysicsSubsteps, context).toBeGreaterThan(1);
        // The leading face stays within a fixed margin of the near face at
        // every step, so it never nears the far face.
        expect(minimumX, context).toBeGreaterThan(
          CCD_THIN_WALL_APPROACH_CENTER_X -
            CCD_THIN_WALL_MAXIMUM_CONTACT_PENETRATION,
        );
        // The wall pushes the kart back, not down into the floor.
        expect(minimumY, context).toBeGreaterThan(
          REFERENCE_KART_UPRIGHT_ROOT_HEIGHT -
            CCD_THIN_WALL_MAXIMUM_FLOOR_SINK,
        );
      }
    });
  }

  // A flat course is a chord of the habitat floor, so 50 m across the spin
  // gravity leans 0.7° downhill. Asphalt's rolling resistance (0.025) outweighs
  // that 1.25% grade, so a parked kart stays put however it faces.
  for (const [facing, yaw] of [
    ["spinward", 128],
    ["sunward", 38],
  ] as const) {
    test(`holds a parked kart still on a slight habitat slope facing ${facing}`, async ({
      page,
    }) => {
      const course = structuredClone(ROUGH_COURSE_DOCUMENT);
      course.objects.find((object) => object.id === "ground")!
        .collision!.surfaceMaterial = {
        id: "surface.standard-course",
        version: 1,
      };
      await useBundledCourse(page, course);
      await page.goto("/?sandbox-course");
      await startSoloRace(page);

      const canvas = page.getByTestId("solo-time-trial-canvas");
      await setSimulationPaused(canvas, true);
      await setKartDebugPose(canvas, {
        angularVelocity: { x: 0, y: 0, z: 0 },
        linearVelocity: { x: 0, y: 0, z: 0 },
        position: { x: -40, y: REFERENCE_KART_UPRIGHT_ROOT_HEIGHT, z: 30 },
        rotation: { x: 0, y: yaw, z: 0 },
      });
      await stepSimulation(canvas, 120);
      const settled = await getKartDebugState(canvas);
      await stepSimulation(canvas, 360);
      const parked = await getKartDebugState(canvas);

      expect(parked.supportCount).toBe(4);
      expect(
        Math.hypot(parked.x - settled.x, parked.z - settled.z),
      ).toBeLessThan(0.01);
    });
  }

  test("rests on the axis-ramp pad in weak gravity", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "The test ramp only needs one project.",
    );
    // 500 m from the axis the pad feels 1/8 of floor gravity.
    await useBundledCourse(page);
    await page.goto("/?axisRamp=3500");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await setSimulationPaused(canvas, true);
    await stepSimulation(canvas, 240);
    const padded = await getKartDebugState(canvas);
    await stepSimulation(canvas, 240);
    const rested = await getKartDebugState(canvas);
    expect(padded.localGravity).toBeCloseTo((9.81 * 500) / 4_000, 2);
    expect(rested.supportCount).toBe(4);
    expect(Math.hypot(rested.x - padded.x, rested.z - padded.z)).toBeLessThan(
      0.01,
    );
    await expect(page.getByTestId("habitat-readout")).toHaveText(
      "ALT 3,500 m · 0.125 g",
    );
  });

  test("restarts a race from the pause menu with a fresh countdown", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(60_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "The pause menu's restart only needs one run.",
    );
    await page.addInitScript(() => {
      (
        window as typeof window & { __TITAN_RACERS_TELEMETRY_TEST__?: boolean }
      ).__TITAN_RACERS_TELEMETRY_TEST__ = true;
    });
    const telemetryEvents: Array<Record<string, unknown>> = [];
    await page.route("**/api/telemetry/gameplay-runs", async (route) => {
      telemetryEvents.push(route.request().postDataJSON());
      await route.fulfill({ status: 202 });
    });
    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await advanceRaceToRacing(canvas);
    await stepSimulation(canvas, 120);

    await page
      .locator(".race-pause-button")
      .evaluate((button: HTMLButtonElement) => button.click());
    const dialog = page.getByRole("dialog", { name: "Paused" });
    // Held still in the same task, so no frame runs out the new countdown.
    await dialog
      .getByRole("button", { name: "Restart" })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        document
          .querySelector('[data-testid="solo-time-trial-canvas"]')!
          .dispatchEvent(
            new CustomEvent("setSimulationPaused", { detail: { paused: true } }),
          );
      });
    await expect(dialog).not.toBeVisible();
    await expect(canvas).toBeFocused();
    expect(await getRaceDebugState(canvas)).toMatchObject({
      elapsedRaceMicroseconds: 0,
      resumableState: null,
      state: "countdown",
    });
    // The left run ends as exited, and the new one is not a Race again.
    await expect
      .poll(() =>
        telemetryEvents
          .filter(({ type }) => type === "run_ended" || type === "run_started")
          .map(({ outcome, raceAgain, type }) => ({ outcome, raceAgain, type })),
      )
      .toEqual([
        { outcome: undefined, raceAgain: false, type: "run_started" },
        { outcome: "exited", raceAgain: undefined, type: "run_ended" },
        { outcome: undefined, raceAgain: false, type: "run_started" },
      ]);
  });

  test("pauses and resumes from the mobile race HUD", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "Mobile pause control only.");
    await page.setViewportSize({ height: 800, width: 1280 });

    await page.goto("/?sandbox-course");
    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toHaveAccessibleName("Solo Time Trial race");
    const pause = page.getByRole("button", { name: "Pause race" });
    await expect(pause).toBeVisible();
    const pauseBounds = await pause.boundingBox();
    expect(pauseBounds).not.toBeNull();
    expect(
      (pauseBounds?.x ?? 0) + (pauseBounds?.width ?? 0),
    ).toBeLessThanOrEqual(1280);
    await pause.click();
    const dialog = page.getByRole("dialog", { name: "Paused" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Resume when you're ready");
    const resume = dialog.getByRole("button", { name: "Resume" });
    const exit = dialog.getByRole("button", { name: "Exit" });
    await expect(resume).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(exit).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(resume).toBeFocused();

    await resume.click();
    await expect(page.getByText("Paused", { exact: true })).not.toBeVisible();
    await expect(canvas).toBeFocused();
    await expect(pause).toBeVisible();
  });

  test("recovers a lost WebGL context into an explicit pause and preserves resize state", async ({
    page,
  }, testInfo) => {
    // Software WebGL draws the enclosure at dusk slowly, so each in-page
    // query waits seconds for the main thread.
    testInfo.setTimeout(180_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "Graphics-context recovery only needs one Chromium coverage path.",
    );

    await page.goto("/?enclosure");
    await startSoloRace(page);
    // The enclosure brings the loading screen, which holds the countdown.
    await expect(page.getByTestId("course-loading-screen")).toHaveCount(0, {
      timeout: 60_000,
    });
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await waitForSceneReady(canvas);

    const contextLossSupported = await canvas.evaluate((element) => {
      const context = (element as HTMLCanvasElement).getContext("webgl2");
      const extension = context?.getExtension("WEBGL_lose_context");
      if (!extension) {
        return false;
      }
      (
        window as typeof window & {
          __TR_WEBGL_LOSE_CONTEXT__?: WEBGL_lose_context;
        }
      ).__TR_WEBGL_LOSE_CONTEXT__ = extension;
      extension.loseContext();
      return true;
    });
    test.skip(!contextLossSupported, "WEBGL_lose_context is unavailable.");

    await expect(
      page.getByText("Restoring graphics", { exact: true }),
    ).toBeVisible();
    await page.evaluate(() => {
      (
        window as typeof window & {
          __TR_WEBGL_LOSE_CONTEXT__?: WEBGL_lose_context;
        }
      ).__TR_WEBGL_LOSE_CONTEXT__?.restoreContext();
    });

    const pauseDialog = page.getByRole("dialog", { name: "Paused" });
    await expect(pauseDialog).toBeVisible();
    await expect
      .poll(async () => (await getRaceDebugState(canvas)).state, {
        timeout: 60_000,
      })
      .toBe("paused");

    await page.setViewportSize({ height: 700, width: 900 });
    await expect
      .poll(
        () =>
          canvas.evaluate((element) => ({
            clientHeight: (element as HTMLCanvasElement).clientHeight,
            clientWidth: (element as HTMLCanvasElement).clientWidth,
            height: (element as HTMLCanvasElement).height,
            width: (element as HTMLCanvasElement).width,
          })),
        { timeout: 60_000 },
      )
      .toEqual({
        clientHeight: 700,
        clientWidth: 900,
        height: 700,
        width: 900,
      });
    expect((await getRaceDebugState(canvas)).state).toBe("paused");

    await pauseDialog.getByRole("button", { name: "Resume" }).click();
    await expect(pauseDialog).not.toBeVisible();
  });

  test("falls back to reload or exit when a lost WebGL context does not restore", async ({
    page,
  }, testInfo) => {
    // Software WebGL draws the enclosure at dusk slowly; see the test above.
    testInfo.setTimeout(120_000);
    test.skip(
      testInfo.project.name !== "desktop",
      "Graphics-context failure only needs one Chromium coverage path.",
    );
    const telemetryEvents: unknown[] = [];
    await page.addInitScript(() => {
      (
        window as typeof window & {
          __TITAN_RACERS_SCENE_TEST__?: {
            contextRestoreTimeoutMs: number;
          };
          __TITAN_RACERS_TELEMETRY_TEST__?: boolean;
        }
      ).__TITAN_RACERS_SCENE_TEST__ = { contextRestoreTimeoutMs: 50 };
      (
        window as typeof window & {
          __TITAN_RACERS_TELEMETRY_TEST__?: boolean;
        }
      ).__TITAN_RACERS_TELEMETRY_TEST__ = true;
    });
    await page.route("**/api/telemetry/gameplay-runs", async (route) => {
      telemetryEvents.push(route.request().postDataJSON());
      await route.fulfill({ status: 202 });
    });

    await page.goto("/?enclosure");
    await startSoloRace(page);
    // The enclosure brings the loading screen, which holds the countdown.
    await expect(page.getByTestId("course-loading-screen")).toHaveCount(0, {
      timeout: 60_000,
    });
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await waitForSceneReady(canvas);
    const contextLossSupported = await canvas.evaluate((element) => {
      const extension = (element as HTMLCanvasElement)
        .getContext("webgl2")
        ?.getExtension("WEBGL_lose_context");
      extension?.loseContext();
      return Boolean(extension);
    });
    test.skip(!contextLossSupported, "WEBGL_lose_context is unavailable.");

    const failedAlert = page
      .getByRole("alert")
      .filter({ hasText: "Unable to continue the race" });
    await expect(failedAlert).toBeVisible();
    await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Exit" })).toBeVisible();
    await expect(canvas).not.toHaveAttribute("data-scene-ready", "true");
    await expect
      .poll(() =>
        telemetryEvents.find(
          (event) =>
            typeof event === "object" &&
            event !== null &&
            "outcome" in event &&
            event.outcome === "runtime_failed",
        ),
      )
      .toMatchObject({
        failureCode: "webgl_context_lost",
        outcome: "runtime_failed",
        type: "run_ended",
      });
  });

  test("keeps the drive cursor hidden and restores it while paused", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile",
      "Touch viewports do not expose a persistent mouse cursor.",
    );

    await page.goto("/");
    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await waitForSceneReady(canvas);
    await canvas.focus();
    await expect(canvas).toHaveCSS("cursor", "none");
    await expect(page.locator(".race-pause-button")).toBeHidden();

    await page.mouse.move(520, 320);
    await expect(canvas).toHaveCSS("cursor", "none");
    await page.keyboard.press("Escape");
    await expect(page.getByText("Paused", { exact: true })).toBeVisible();
    await expect(canvas).toHaveCSS("cursor", "default");
    await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expect(page.getByText("Paused", { exact: true })).not.toBeVisible();
    await expect(canvas).toHaveCSS("cursor", "none");
    await page.waitForTimeout(250);
    await expect(page.getByText("Paused", { exact: true })).not.toBeVisible();
  });

  test("plays race sound only while racing and remembers the sound switch", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile",
      "The sound lifecycle does not depend on the viewport.",
    );
    // Two race loads, before and after a reload, and a resume countdown.
    test.setTimeout(90_000);

    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await waitForSceneReady(canvas);
    const audio = () => getAudioDebugState(canvas);

    await expect.poll(async () => (await audio())?.contextState).toBe("running");
    await expect.poll(async () => (await audio())?.cues[0]).toBe("count-3");
    // Asphalt plays the recorded loop once it loads, and the ambience
    // loops load; the sandbox is all outdoors, with no stream in range.
    await expect.poll(async () => (await audio())?.recordedAsphalt).toBe(true);
    await expect.poll(async () => (await audio())?.ambience).toEqual({
      habitatBed: true,
      indoors: 0,
      stream: 0,
      streamLoaded: true,
      tunnelTone: true,
    });
    expect((await audio())?.wheels.map(({ surface }) => surface)).toEqual([
      "asphalt",
      "asphalt",
      "asphalt",
      "asphalt",
    ]);
    // Throttle on the grid spins the held kart's wheels, so the motor revs.
    await canvas.focus();
    await page.keyboard.down("ArrowUp");
    await expect
      .poll(async () => (await audio())?.motor.motorSpeed ?? 0)
      .toBeGreaterThan(0.3);
    await page.keyboard.up("ArrowUp");

    // Pause mid-race, so Resume runs the resume countdown, not the start's.
    await expect
      .poll(async () => (await getRaceDebugState(canvas)).state, {
        timeout: 10_000,
      })
      .toBe("racing");
    const menuSounds = () =>
      page.evaluate(
        () => (window as { __titanUiSounds?: string[] }).__titanUiSounds ?? [],
      );
    const soundsBeforePause = (await menuSounds()).length;
    await page.keyboard.press("Escape");
    const pauseDialog = page.getByRole("dialog", { name: "Paused" });
    await expect(pauseDialog).toBeVisible();
    // The pause menu opens with a menu sound.
    await expect
      .poll(async () => (await menuSounds()).slice(soundsBeforePause))
      .toEqual(["confirm"]);
    // Paused, sound goes silent but keeps running, so the resume countdown's
    // first tick is not late.
    await expect.poll(async () => (await audio())?.audible).toBe(false);
    expect(await audio()).toMatchObject({
      continuousVoices: false,
      contextState: "running",
    });

    // Resume's click restarts sound at once, with its menu sound, but the
    // frozen kart's motor and tires stay closed through the resume countdown
    // and open at Go.
    await pauseDialog.getByRole("button", { name: "Resume" }).click();
    expect((await audio())?.continuousVoices).toBe(false);
    expect((await getRaceDebugState(canvas)).state).toBe("resuming");
    expect((await menuSounds()).slice(soundsBeforePause)).toEqual([
      "confirm",
      "confirm",
    ]);
    await expect.poll(async () => (await audio())?.audible).toBe(true);
    await expect
      .poll(async () => (await audio())?.continuousVoices, { timeout: 5_000 })
      .toBe(true);
    expect((await getRaceDebugState(canvas)).state).toBe("racing");

    await canvas.focus();
    await page.keyboard.press("Escape");
    await expect(pauseDialog).toBeVisible();
    const soundEffects = pauseDialog.getByRole("switch", {
      name: "Sound effects",
    });
    await expect(soundEffects).toHaveAttribute("aria-checked", "true");
    await soundEffects.click();
    await expect(soundEffects).toHaveAttribute("aria-checked", "false");
    await pauseDialog.getByRole("button", { name: "Resume" }).click();
    await expect(pauseDialog).toHaveCount(0);
    await page.waitForTimeout(250);
    expect(await audio()).toMatchObject({
      active: true,
      contextState: "suspended",
      muted: true,
    });

    // Saved on this device: the home menu shows it off, and a new race
    // starts silent. A fresh visit: a reload would reopen the mode.
    await page.goto("about:blank");
    await page.goto("/?sandbox-course");
    await page.getByRole("button", { name: "Open utility menu" }).click();
    await expect(
      page.getByRole("switch", { name: "Sound effects" }),
    ).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Escape");
    await startSoloRace(page);
    await waitForSceneReady(canvas);
    await expect.poll(async () => (await audio())?.active).toBe(true);
    expect(await audio()).toMatchObject({
      contextState: "suspended",
      muted: true,
    });
    await canvas.focus();
    await page.keyboard.press("Escape");
    await expect(
      pauseDialog.getByRole("switch", { name: "Sound effects" }),
    ).toHaveAttribute("aria-checked", "false");
    await expect(
      pauseDialog.getByRole("group", { name: "Volume" }),
    ).toBeVisible();
  });

  test("keeps sound off after the page hides until a tap brings it back", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile",
      "The sound lifecycle does not depend on the viewport.",
    );
    test.setTimeout(60_000);
    const setHidden = (hidden: boolean) =>
      page.evaluate((hidden) => {
        Object.defineProperty(document, "hidden", {
          configurable: true,
          get: () => hidden,
        });
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          get: () => (hidden ? "hidden" : "visible"),
        });
        // Coming back, iPhone Safari sends focus before the page is visible.
        if (!hidden) window.dispatchEvent(new Event("focus"));
        document.dispatchEvent(new Event("visibilitychange"));
        if (hidden) window.dispatchEvent(new Event("blur"));
      }, hidden);

    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    // A quick app switch while the race loads, over before the scene listens
    // for one: the race must still open paused, or its countdown would play
    // into silence until the first tap.
    await setHidden(true);
    await setHidden(false);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await waitForSceneReady(canvas);
    const audio = () => getAudioDebugState(canvas);
    const pauseDialog = page.getByRole("dialog", { name: "Paused" });
    await expect(pauseDialog).toBeVisible({ timeout: 10_000 });

    // No resume until a gesture: on iPhone, one tried while the page comes
    // back is refused and leaves the context silent for good.
    await expect.poll(async () => (await audio())?.contextState).toBe(
      "suspended",
    );
    await page.waitForTimeout(500);
    expect((await audio())?.contextState).toBe("suspended");

    await pauseDialog.getByRole("button", { name: "Resume" }).click();
    await expect.poll(async () => (await audio())?.contextState).toBe("running");
    await expect.poll(async () => (await audio())?.audible).toBe(true);
  });

  test("sounds a wall hit by what the wall is made of", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile",
      "Impact sound does not depend on the viewport.",
    );

    await page.goto("/?sandbox-course&collision-fixtures");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await waitForSceneReady(canvas);
    await expect
      .poll(async () => (await getRaceDebugState(canvas)).state, {
        timeout: 10_000,
      })
      .toBe("racing");
    await expect
      .poll(async () => (await getAudioDebugState(canvas))?.contextState)
      .toBe("running");

    // Into the cast-concrete thin wall, square on: about 4 m/s after rolling
    // across the turf, a firm tap.
    await setSimulationPaused(canvas, true);
    await setKartDebugPose(canvas, {
      angularVelocity: { x: 0, y: 0, z: 0 },
      linearVelocity: { x: -6, y: 0, z: 0 },
      position: { x: -29.5, y: REFERENCE_KART_UPRIGHT_ROOT_HEIGHT, z: 24 },
      rotation: { x: 0, y: 90, z: 0 },
    });
    await stepSimulation(canvas, 150);

    const impacts = (await getAudioDebugState(canvas))?.impacts ?? [];
    expect(impacts).toHaveLength(1);
    expect(impacts[0].material).toBe("concrete");
    expect(impacts[0].strength).toBeGreaterThan(0.2);
    expect(impacts[0].strength).toBeLessThan(0.45);
  });

  test("sounds a kart tumbling onto its back and sliding on it", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile",
      "Tumble sound does not depend on the viewport.",
    );

    await page.goto("/?sandbox-course");
    await startSoloRace(page);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await waitForSceneReady(canvas);
    await expect
      .poll(async () => (await getRaceDebugState(canvas)).state, {
        timeout: 10_000,
      })
      .toBe("racing");
    await expect
      .poll(async () => (await getAudioDebugState(canvas))?.contextState)
      .toBe("running");

    // Upside down just above the turf, sliding at 5 m/s: it drops onto its
    // back, then slides on it.
    await setSimulationPaused(canvas, true);
    await setKartDebugPose(canvas, {
      angularVelocity: { x: 0, y: 0, z: 0 },
      linearVelocity: { x: 5, y: 0, z: 0 },
      position: { x: 0, y: 0.35, z: 10 },
      rotation: { x: 180, y: 90, z: 0 },
    });
    await stepSimulation(canvas, 30);

    // The turf here lies over the asphalt straight; the topmost authored
    // piece decides, as it does for the wheels.
    const audio = await getAudioDebugState(canvas);
    expect(audio?.impacts.map(({ material }) => material)).toContain("soft");
    expect(audio?.bodyScrape ?? 0).toBeGreaterThan(0.2);
    expect(audio?.bodyScrapeHard).toBe(false);
  });

  test("drives continuously in two axes with the touch joystick and accessible pedals", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "Touch controls only.");

    await page.goto("/?sandbox-course");
    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await waitForSceneReady(canvas);
    await expect
      .poll(async () => getKartDebugState(canvas))
      .toMatchObject({ supportCount: 4 });

    // Holding anywhere on the race selects nothing, opens no menu, and
    // zooms nothing.
    expect(
      await canvas.evaluate((element) => {
        const screen = getComputedStyle(element.closest(".race-screen")!);
        return {
          canvasTouchAction: getComputedStyle(element).touchAction,
          menuShown: element.dispatchEvent(
            new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
          ),
          touchAction: screen.touchAction,
          userSelect: screen.userSelect,
        };
      }),
    ).toEqual({
      canvasTouchAction: "none",
      menuShown: false,
      touchAction: "manipulation",
      userSelect: "none",
    });

    const accelerate = page.getByRole("button", { name: "Accelerate" });
    const joystick = page.getByRole("group", { name: "Drive joystick" });
    const brake = page.getByRole("button", { name: "Brake / Reverse" });
    const reset = page.getByRole("button", { name: "Reset kart" });
    await expect(joystick).toHaveAccessibleDescription(/Touch gestures only:/);
    for (const control of [accelerate, joystick, brake, reset]) {
      const bounds = await control.boundingBox();
      expect(bounds?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(bounds?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    const start = await getKartDebugState(canvas);
    const joystickBounds = await joystick.boundingBox();
    const centerX = (joystickBounds?.x ?? 0) + (joystickBounds?.width ?? 0) / 2;
    const centerY =
      (joystickBounds?.y ?? 0) + (joystickBounds?.height ?? 0) / 2;
    const travel = (joystickBounds?.width ?? 0) * 0.3;
    const forwardVelocity = async () => {
      const state = await getKartDebugState(canvas);
      return (
        state.linearVelocity.x * state.forward.x +
        state.linearVelocity.y * state.forward.y +
        state.linearVelocity.z * state.forward.z
      );
    };

    await joystick.dispatchEvent("pointerdown", {
      buttons: 1,
      clientX: centerX + travel * 0.54,
      clientY: centerY - travel * 0.54,
      pointerId: 11,
      pointerType: "touch",
    });
    await expect(joystick).toHaveAttribute("data-active", "true");
    await expect
      .poll(async () => (await getKartDebugState(canvas)).speed)
      .toBeGreaterThan(start.speed + 0.5);
    await expect
      .poll(async () => Math.abs((await getKartDebugState(canvas)).steerAngle))
      .toBeGreaterThan(1);
    await joystick.dispatchEvent("pointerup", {
      pointerId: 11,
      pointerType: "touch",
    });
    await expect(joystick).toHaveAttribute("data-active", "false");
    await expect(joystick).toHaveAttribute("data-throttle", "0");

    await joystick.dispatchEvent("pointerdown", {
      buttons: 1,
      clientX: centerX - travel * 0.54,
      clientY: centerY,
      pointerId: 12,
      pointerType: "touch",
    });
    await expect(joystick).toHaveAttribute("data-steer", "-0.3");
    await joystick.dispatchEvent("pointercancel", {
      pointerId: 12,
      pointerType: "touch",
    });
    await expect(joystick).toHaveAttribute("data-steer", "0");

    await reset.click();
    await joystick.dispatchEvent("pointerdown", {
      buttons: 1,
      clientX: centerX,
      clientY: centerY + travel * 1.2,
      pointerId: 13,
      pointerType: "touch",
    });
    await expect(joystick).toHaveAttribute("data-throttle", "-1");
    await expect.poll(forwardVelocity).toBeLessThan(-0.5);
    await joystick.dispatchEvent("pointercancel", {
      pointerId: 13,
      pointerType: "touch",
    });

    await accelerate.focus();
    await page.keyboard.down("Space");
    await expect(accelerate).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.up("Space");
    await expect(accelerate).toHaveAttribute("aria-pressed", "false");
    await joystick.focus();
    await page.keyboard.down("ArrowLeft");
    await expect(joystick).toHaveAttribute("data-steer", "-1");
    await page.keyboard.up("ArrowLeft");

    await page.setViewportSize({ height: 450, width: 900 });
    const landscapeJoystick = await joystick.boundingBox();
    const landscapeAccelerate = await accelerate.boundingBox();
    expect(
      (landscapeJoystick?.y ?? 0) + (landscapeJoystick?.height ?? 0),
    ).toBeLessThanOrEqual(450);
    expect(
      (landscapeJoystick?.x ?? 0) + (landscapeJoystick?.width ?? 0),
    ).toBeLessThan(landscapeAccelerate?.x ?? 900);
  });

  test("drives and pauses with a standard-mapped controller snapshot", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile",
      "Controller desktop fixture.",
    );

    await installStandardGamepadFixture(page);
    await page.goto("/?sandbox-course");
    await startSoloRace(page);

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await waitForSceneReady(canvas);
    await expect
      .poll(async () => getKartDebugState(canvas))
      .toMatchObject({ supportCount: 4 });
    const start = await getKartDebugState(canvas);

    await setStandardTestGamepad(page, {
      axes: [0.55, 0, 0, 0],
      buttons: { 7: 1 },
    });
    await expect
      .poll(async () => (await getKartDebugState(canvas)).speed)
      .toBeGreaterThan(start.speed + 0.5);
    await expect
      .poll(async () => Math.abs((await getKartDebugState(canvas)).steerAngle))
      .toBeGreaterThan(1);

    await setStandardTestGamepad(page, { buttons: { 0: 1 } });
    await expect
      .poll(async () => {
        const state = await getKartDebugState(canvas);
        return Math.hypot(state.x - start.x, state.z - start.z);
      })
      .toBeLessThan(0.1);

    await setStandardTestGamepad(page);
    await page.waitForTimeout(100);
    await setStandardTestGamepad(page, { buttons: { 9: 1 } });
    const pauseDialog = page.getByRole("dialog", { name: "Paused" });
    await expect(pauseDialog).toBeVisible();
    await pauseDialog.getByRole("button", { name: "Resume" }).click();
    await page.waitForTimeout(250);
    await expect(pauseDialog).not.toBeVisible();
  });

  test("opens protected editors from the home screen with a controller", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile",
      "Controller desktop fixture.",
    );

    await installStandardGamepadFixture(page);
    await page.goto("/");
    const home = page.locator('[data-controller-menu-ready="true"]');
    await expect(home).toHaveCount(1);
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 12: 1 } });
    const menuButton = page.getByRole("button", { name: "Open utility menu" });
    await expect(menuButton).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 0: 1 } });
    await expect(
      page.getByRole("button", { name: "Close utility menu" }),
    ).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 1: 1 } });
    await expect(
      page.getByRole("button", { name: "Open utility menu" }),
    ).toBeFocused();
    await expect(
      page.getByRole("link", { name: "Course Editor" }),
    ).toHaveCount(0);
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 0: 1 } });
    await expect(
      page.getByRole("button", { name: "Close utility menu" }),
    ).toBeFocused();
    const courseEditor = page.getByRole("link", { name: "Course Editor" });
    const kartBuilder = page.getByRole("link", { name: "Kart Builder" });
    const profile = page.getByRole("link", { name: "Profile" });
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 13: 1 } });
    await expect(page.locator("#home-utility-menu").getByRole("link", { exact: true, name: "Leaderboard" })).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 13: 1 } });
    await expect(profile).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 13: 1 } });
    await expect(kartBuilder).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 13: 1 } });
    await expect(courseEditor).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await expect(home).toHaveAttribute("data-controller-navigation", "true");
    await expect(courseEditor).toHaveCSS("cursor", "none");

    await page.mouse.move(4, 4);
    await expect(home).toHaveAttribute(
      "data-controller-pointer-active",
      "true",
    );
    await expect(home).not.toHaveAttribute(
      "data-controller-pointer-active",
      "true",
      { timeout: 2_000 },
    );

    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(home).not.toHaveAttribute(
      "data-controller-navigation",
      "true",
    );
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 12: 1 } });
    await expect(kartBuilder).toBeFocused();
    await expect(home).toHaveAttribute("data-controller-navigation", "true");
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await disconnectStandardTestGamepad(page);
    await expect(home).not.toHaveAttribute(
      "data-controller-navigation",
      "true",
    );
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 13: 1 } });
    await expect(courseEditor).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 0: 1 } });
    await expect(page).toHaveURL(/\/admin\/courses$/);
  });

  test("requires neutral controller input after pointer ownership", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "mobile",
      "Controller desktop fixture.",
    );

    await installStandardGamepadFixture(page);
    await page.goto("/");
    const home = page.locator('[data-controller-menu-ready="true"]');
    await expect(home).toHaveCount(1);
    await page.getByRole("button", { name: "Open utility menu" }).click();
    const courseEditor = page.getByRole("link", { name: "Course Editor" });
    const kartBuilder = page.getByRole("link", { name: "Kart Builder" });
    await courseEditor.focus();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);

    await courseEditor.evaluate((element) => {
      const testWindow = window as typeof window & {
        __TR_GAMEPADS__?: Gamepad[];
      };
      const gamepad = testWindow.__TR_GAMEPADS__?.[0];
      if (!gamepad) throw new Error("Expected a standard test gamepad.");
      const buttons = [...gamepad.buttons] as Array<{
        pressed: boolean;
        touched: boolean;
        value: number;
      }>;
      buttons[12] = { pressed: true, touched: true, value: 1 };
      testWindow.__TR_GAMEPADS__ = [{ ...gamepad, buttons } as Gamepad];
      element.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerType: "mouse",
        }),
      );
    });

    await expect(home).not.toHaveAttribute(
      "data-controller-navigation",
      "true",
    );
    await page.waitForTimeout(500);
    await expect(courseEditor).toBeFocused();

    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 12: 1 } });
    await expect(kartBuilder).toBeFocused();
  });

  test("navigates guest menus end-to-end with a standard controller snapshot", async ({
    page,
  }, testInfo) => {
    // Each held D-pad move waits out the menu's repeat delay, and the pause
    // menu's Ghost choices add stops.
    testInfo.setTimeout(60_000);
    test.skip(
      testInfo.project.name === "mobile",
      "Controller desktop fixture.",
    );

    await installStandardGamepadFixture(page);
    // The light sandbox keeps the race's menus responsive under software
    // WebGL; the course itself is not under test.
    await page.goto("/?sandbox-course");
    await expect(
      page.locator('[data-controller-menu-ready="true"]'),
    ).toHaveCount(1);
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);

    // Confirm takes Time Trial, then each step opens on its choice: the
    // course, then the kart, which starts the race.
    const confirm = async () => {
      await setStandardTestGamepad(page, { buttons: { 0: 1 } });
      await page.waitForTimeout(50);
      await setStandardTestGamepad(page);
      await page.waitForTimeout(50);
    };
    await confirm();
    for (const next of [
      page.getByRole("group", { name: "Course selection" }).getByRole("button"),
      page.getByRole("group", { name: "Official kart selection" }).getByRole("button"),
    ]) {
      await expect(next).toBeFocused();
      await confirm();
    }

    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toBeVisible();
    await setStandardTestGamepad(page);
    await waitForSceneReady(canvas);
    await page.waitForTimeout(50);

    const pauseDialog = page.getByRole("dialog", { name: "Paused" });
    const resume = pauseDialog.getByRole("button", { name: "Resume" });
    const exit = pauseDialog.getByRole("button", { name: "Exit" });

    await setStandardTestGamepad(page, { buttons: { 9: 1 } });
    await expect(pauseDialog).toBeVisible();
    await expect(
      pauseDialog.locator('[data-controller-menu-ready="true"]'),
    ).toHaveCount(1);
    await expect(resume).toHaveCSS("outline-style", "solid");
    await expect(resume).toHaveCSS("outline-width", "2px");
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);

    // The Ghost setting's choices are menu items, chosen by confirm.
    const yourBest = pauseDialog.getByRole("radio", { name: "Your best" });
    await focusWithStandardTestGamepadButton(yourBest, 13);
    await expect(yourBest).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 0: 1 } });
    await expect(yourBest).toHaveAttribute("aria-checked", "true");
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);

    await focusWithStandardTestGamepadButton(exit, 13);
    await expect(exit).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await focusWithStandardTestGamepadButton(resume, 13);
    await expect(resume).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 0: 1 } });
    await expect(pauseDialog).not.toBeVisible();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(100);

    await setStandardTestGamepad(page, { buttons: { 9: 1 } });
    await expect(pauseDialog).toBeVisible();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 1: 1 } });
    await expect(pauseDialog).not.toBeVisible();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(100);

    await setStandardTestGamepad(page, { buttons: { 9: 1 } });
    await expect(pauseDialog).toBeVisible();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await focusWithStandardTestGamepadButton(exit, 13);
    await expect(exit).toBeFocused();
    await setStandardTestGamepad(page);
    await page.waitForTimeout(50);
    await setStandardTestGamepad(page, { buttons: { 0: 1 } });
    // Exit returns to the kart step, the kart raced focused.
    await expect(chosenKart(page)).toBeFocused();
  });

});

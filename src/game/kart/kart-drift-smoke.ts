import * as pc from "playcanvas";

import type { RigidTurn } from "../physics/rigid-turn";
import type { Steps } from "../runtime/frame-jobs";
import type { DynamicWheelTelemetry } from "./dynamic-kart-controller";
import {
  REFERENCE_KART_MASS_SCALE,
  scaleReferenceKartLength,
} from "./kart-reference-construction";

const DRIFT_SMOKE_PARTICLE_LIFETIME = 0.72;
const DRIFT_SMOKE_PARTICLE_COUNT = 8;
const DRIFT_SMOKE_LOCAL_Y = scaleReferenceKartLength(-0.18);
const DRIFT_SMOKE_LOCAL_Z = scaleReferenceKartLength(0.08);
const COUNTDOWN_SMOKE_LOCAL_Y = scaleReferenceKartLength(0.45);
const COUNTDOWN_SMOKE_LOCAL_Z = scaleReferenceKartLength(0.35);

/** Shared presentation policy. These values do not alter tire forces or grip. */
export const KART_TIRE_SMOKE_POLICY = Object.freeze({
  countdownThrottleOnset: 0.35,
  heavyAlpha: 0.2,
  heavyTailAlpha: 0.13,
  lateralScrubPowerFullWatts: 770 * REFERENCE_KART_MASS_SCALE,
  lateralScrubPowerOnsetWatts: 165 * REFERENCE_KART_MASS_SCALE,
  lightAlpha: 0.24,
  lightTailAlpha: 0.15,
  releaseThresholdRatio: 0.75,
  // Smoke is a stylized screen-readable cue, not miniature solid geometry.
  // Its positions use construction scale, while particle size shrinks less
  // aggressively so the plume remains legible behind the RC kart.
  visualLinearScale: 0.5,
});

export type KartTireSmokePolicy = typeof KART_TIRE_SMOKE_POLICY;

type TireSmokeWheelSample = Pick<
  DynamicWheelTelemetry,
  | "appliedLateralTireForce"
  | "driven"
  | "lateralSpeed"
  | "name"
  | "supported"
>;

export type TireSmokeIntent = {
  countdownThrottle: number;
};

const NEUTRAL_TIRE_SMOKE_INTENT: TireSmokeIntent = {
  countdownThrottle: 0,
};

type DriftSmokeWheelMount = {
  name: string;
  pivot: pc.Entity;
};

type DriftSmokeEmitter = {
  active: boolean;
  component: pc.ParticleSystemComponent;
  entity: pc.Entity;
  level: 1 | 2;
  wheelName: string;
};

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum);
}

function smoothstep(value: number) {
  const clamped = clamp(value, 0, 1);
  return clamped * clamped * (3 - 2 * clamped);
}

export function getLateralScrubPower(
  wheel: Pick<TireSmokeWheelSample, "appliedLateralTireForce" | "lateralSpeed">,
) {
  return (
    Math.abs(wheel.appliedLateralTireForce) * Math.abs(wheel.lateralSpeed)
  );
}

export function getDriftSmokeLevel(
  wheel: TireSmokeWheelSample,
  previousLevel = 0,
  policy: KartTireSmokePolicy = KART_TIRE_SMOKE_POLICY,
) {
  if (!wheel.name.startsWith("rear") || !wheel.supported) {
    return 0;
  }

  const releaseThreshold =
    policy.lateralScrubPowerOnsetWatts * policy.releaseThresholdRatio;
  const activationThreshold =
    previousLevel > 0
      ? releaseThreshold
      : policy.lateralScrubPowerOnsetWatts;
  const scrubPower = getLateralScrubPower(wheel);

  if (scrubPower < activationThreshold) {
    return 0;
  }

  const densityProgress =
    (scrubPower - releaseThreshold) /
    (policy.lateralScrubPowerFullWatts - releaseThreshold);

  return 2 * smoothstep(densityProgress);
}

export function getCountdownSmokeLevel(
  wheel: TireSmokeWheelSample,
  throttleDemand: number,
  wasActive = false,
  policy: KartTireSmokePolicy = KART_TIRE_SMOKE_POLICY,
) {
  if (!wheel.name.startsWith("rear") || !wheel.driven || !wheel.supported) {
    return 0;
  }

  const minimumThrottle = wasActive
    ? policy.countdownThrottleOnset * policy.releaseThresholdRatio
    : policy.countdownThrottleOnset;

  return throttleDemand >= minimumThrottle ? 2 : 0;
}

export function getTireSmokeLevel(
  wheel: TireSmokeWheelSample,
  intent: TireSmokeIntent = NEUTRAL_TIRE_SMOKE_INTENT,
  previousLevel = 0,
  policy: KartTireSmokePolicy = KART_TIRE_SMOKE_POLICY,
) {
  return Math.max(
    getDriftSmokeLevel(wheel, previousLevel, policy),
    getCountdownSmokeLevel(
      wheel,
      intent.countdownThrottle,
      previousLevel > 0,
      policy,
    ),
  );
}

export function shouldEmitDriftSmoke(
  wheel: TireSmokeWheelSample,
  wasActive = false,
  policy: KartTireSmokePolicy = KART_TIRE_SMOKE_POLICY,
) {
  return getDriftSmokeLevel(wheel, wasActive ? 1 : 0, policy) > 0;
}

function createSmokeEmitter(
  mount: DriftSmokeWheelMount,
  level: 1 | 2,
): DriftSmokeEmitter {
  const layerName = level === 1 ? "light" : "heavy";
  const entity = new pc.Entity(`kart-drift-smoke-${layerName}-${mount.name}`);
  entity.setLocalPosition(0, DRIFT_SMOKE_LOCAL_Y, DRIFT_SMOKE_LOCAL_Z);
  mount.pivot.addChild(entity);

  const alphaGraph = new pc.Curve([
    0,
    0,
    0.12,
    level === 1
      ? KART_TIRE_SMOKE_POLICY.lightAlpha
      : KART_TIRE_SMOKE_POLICY.heavyAlpha,
    0.58,
    level === 1
      ? KART_TIRE_SMOKE_POLICY.lightTailAlpha
      : KART_TIRE_SMOKE_POLICY.heavyTailAlpha,
    1,
    0,
  ]);
  alphaGraph.type = pc.CURVE_SMOOTHSTEP;

  const colorGraph = new pc.CurveSet([
    [0, 0.62, 1, 0.74],
    [0, 0.64, 1, 0.76],
    [0, 0.66, 1, 0.78],
  ]);
  colorGraph.type = pc.CURVE_LINEAR;

  const scaleGraph = new pc.Curve([
    0,
    0.12 * KART_TIRE_SMOKE_POLICY.visualLinearScale,
    0.35,
    0.26 * KART_TIRE_SMOKE_POLICY.visualLinearScale,
    1,
    (level === 1 ? 0.48 : 0.55) *
      KART_TIRE_SMOKE_POLICY.visualLinearScale,
  ]);
  scaleGraph.type = pc.CURVE_SMOOTHSTEP;

  const velocityGraph = new pc.CurveSet([
    [0, 0, 1, 0],
    [
      0,
      scaleReferenceKartLength(0.1),
      1,
      scaleReferenceKartLength(0.34),
    ],
    [0, 0, 1, 0],
  ]);
  velocityGraph.type = pc.CURVE_SMOOTHSTEP;

  const rateAtFullIntensity = level === 1 ? 0.09 : 0.075;
  const rate2AtFullIntensity = level === 1 ? 0.13 : 0.105;
  entity.addComponent("particlesystem", {
    alphaGraph,
    autoPlay: false,
    blendType: pc.BLEND_NORMAL,
    colorGraph,
    depthSoftening: 0,
    depthWrite: false,
    emitterRadius: scaleReferenceKartLength(0.035),
    emitterShape: pc.EMITTERSHAPE_SPHERE,
    initialVelocity: scaleReferenceKartLength(0.11),
    lifetime: DRIFT_SMOKE_PARTICLE_LIFETIME,
    lighting: false,
    localSpace: false,
    loop: true,
    numParticles: DRIFT_SMOKE_PARTICLE_COUNT,
    rate: rateAtFullIntensity,
    rate2: rate2AtFullIntensity,
    scaleGraph,
    sort: pc.PARTICLESORT_NONE,
    velocityGraph,
  });

  const component = entity.particlesystem;
  if (!component) {
    entity.destroy();
    throw new Error(`Unable to create drift smoke for ${mount.name}`);
  }
  component.stop();

  return {
    active: false,
    component,
    entity,
    level,
    wheelName: mount.name,
  };
}

function getEmitterIntensity(level: number, layer: 1 | 2) {
  return layer === 1 ? clamp(level, 0, 1) : clamp(level - 1, 0, 1);
}

/** `lightLevel` dims the smoke, which is unlit, with the course's light. */
function setEmitterIntensity(
  emitter: DriftSmokeEmitter,
  intensity: number,
  lightLevel: number,
) {
  const shouldEmit = intensity > 0;

  if (shouldEmit) {
    // ParticleSystemComponent rate/intensity setters rebuild and reset the
    // emitter. Updating either every fixed step prevents particles from ever
    // aging into view. Keep the authored full-density rate stable and vary the
    // renderer's color multiplier instead, which preserves continuous visual
    // intensity without restarting simulation.
    // The colour graph is stored as sRGB, so light scales here, after it
    // is linearised.
    emitter.component.emitter?.material?.setParameter(
      "colorMult",
      intensity * lightLevel,
    );
  }

  if (shouldEmit === emitter.active) {
    return;
  }

  if (shouldEmit) {
    emitter.component.play();
  } else {
    // Stopping emission leaves already-emitted particles to fade naturally.
    emitter.component.stop();
  }
  emitter.active = shouldEmit;
}

/** One of the engine's emitters, by what is changed on it to draw its smoke turned. */
type DrawnEmitter = { localSpace: boolean; material: pc.Material; meshInstance: pc.MeshInstance };
const getDrawnEmitter = ({ component }: DriftSmokeEmitter) => component.emitter as unknown as DrawnEmitter;

/**
 * Has an emitter's smoke drawn as `frame` lies: where the kart was before it
 * was turned, for smoke left behind there. Null for where it is, as ever.
 * Its places are the graphics card's own, so only their drawing is turned.
 */
function setSmokeFrame(emitter: DriftSmokeEmitter, frame: pc.Entity | null) {
  const drawn = getDrawnEmitter(emitter);
  drawn.localSpace = frame !== null;
  drawn.meshInstance.node = frame ?? emitter.entity;
  // Its bounds are about the kart, and the smoke may not be.
  drawn.meshInstance.cull = frame === null;
  drawn.material.clearVariants();
}

export class KartDriftSmoke {
  private emitters: DriftSmokeEmitter[];
  /** A second set, which takes over where the kart is turned, and the first in its turn. */
  private spare: DriftSmokeEmitter[] | null = null;
  /** How the smoke left behind by a turn lies now. */
  private readonly left = new pc.Entity("kart-drift-smoke-left");
  private readonly currentLevels = new Map<string, number>();
  private countdownLifted = false;

  private lightLevel = 1;

  constructor(private readonly wheels: readonly DriftSmokeWheelMount[], lightLevel = 1) {
    this.setLightLevel(lightLevel);
    this.emitters = wheels.flatMap((wheel) => [
      createSmokeEmitter(wheel, 1),
      createSmokeEmitter(wheel, 2),
    ]);
  }

  /** The course's light relative to a low sun's (at most 1); smoke out now takes it as its next step sets it. */
  setLightLevel(lightLevel: number) {
    this.lightLevel = lightLevel;
  }

  get activeWheelNames() {
    return [...this.currentLevels]
      .filter(([, level]) => level > 0)
      .map(([wheelName]) => wheelName);
  }

  get levelsByWheel() {
    return Object.fromEntries(
      [...this.currentLevels].filter(([, level]) => level > 0),
    );
  }

  /**
   * Asks, by `ask`, for the shader the smoke is drawn with where the kart
   * is, before any is drawn: by drifting, or at the countdown. Both levels
   * of every wheel draw with the one shader; each is asked, so none has to
   * look it up as it first draws.
   */
  askAhead(ask: (instance: pc.MeshInstance) => void) {
    this.emitters.forEach((emitter) => ask(getDrawnEmitter(emitter).meshInstance));
  }

  /**
   * Makes ready for the kart to be turned (`turn`), an emitter a step: a
   * second set of them, and, asked for by `ask`, the shader that draws smoke
   * left behind.
   */
  *turnSteps(ask: (instance: pc.MeshInstance) => void): Steps {
    if (this.spare) return;
    const spare: DriftSmokeEmitter[] = [];
    try {
      for (const wheel of this.wheels) {
        for (const level of [1, 2] as const) {
          yield "drift smoke ahead";
          spare.push(createSmokeEmitter(wheel, level));
        }
      }
      yield "drift smoke ahead";
      const [first] = spare;
      if (first) {
        setSmokeFrame(first, this.left);
        ask(getDrawnEmitter(first).meshInstance);
        setSmokeFrame(first, null);
      }
      this.spare = spare;
    } finally {
      if (this.spare !== spare) spare.forEach((emitter) => emitter.entity.destroy());
    }
  }

  /**
   * The kart is turned, and all about it: the smoke in the air hangs where
   * it was beside it and fades as it would have, and the wheels go on
   * smoking from the other set. Before `turnSteps` it is left behind.
   */
  turn(move: RigidTurn) {
    const left = this.emitters;
    if (!this.spare) return;
    const { x, y, z } = move.point({ x: 0, y: 0, z: 0 });
    const turned = move.rotation({ w: 1, x: 0, y: 0, z: 0 });
    this.left.setPosition(x, y, z);
    this.left.setRotation(new pc.Quat(turned.x, turned.y, turned.z, turned.w));
    // It is in no scene, which would work this out for it.
    this.left.getWorldTransform();
    left.forEach((emitter) => {
      setEmitterIntensity(emitter, 0, this.lightLevel);
      setSmokeFrame(emitter, this.left);
    });
    this.spare.forEach((emitter) => setSmokeFrame(emitter, null));
    this.emitters = this.spare;
    this.spare = left;
  }

  destroy() {
    [...this.emitters, ...(this.spare ?? [])].forEach((emitter) => emitter.entity.destroy());
    this.emitters.length = 0;
    this.spare = null;
    this.left.destroy();
    this.currentLevels.clear();
  }

  stop() {
    this.emitters.forEach((emitter) => setEmitterIntensity(emitter, 0, this.lightLevel));
    this.currentLevels.clear();
  }

  update(
    wheelTelemetry: readonly TireSmokeWheelSample[],
    intent: TireSmokeIntent = NEUTRAL_TIRE_SMOKE_INTENT,
  ) {
    const countdownLifted = intent.countdownThrottle > 0;
    if (countdownLifted !== this.countdownLifted) {
      this.countdownLifted = countdownLifted;
      this.emitters.forEach((emitter) =>
        emitter.entity.setLocalPosition(
          0,
          countdownLifted ? COUNTDOWN_SMOKE_LOCAL_Y : DRIFT_SMOKE_LOCAL_Y,
          countdownLifted ? COUNTDOWN_SMOKE_LOCAL_Z : DRIFT_SMOKE_LOCAL_Z,
        ),
      );
    }

    const telemetryByName = new Map(
      wheelTelemetry.map((wheel) => [wheel.name, wheel]),
    );
    const nextLevels = new Map(
      [...telemetryByName].map(([wheelName, telemetry]) => [
        wheelName,
        getTireSmokeLevel(
          telemetry,
          intent,
          this.currentLevels.get(wheelName) ?? 0,
        ),
      ]),
    );

    this.currentLevels.clear();
    nextLevels.forEach((level, wheelName) => {
      if (level > 0) {
        this.currentLevels.set(wheelName, level);
      }
    });
    this.emitters.forEach((emitter) =>
      setEmitterIntensity(
        emitter,
        getEmitterIntensity(
          nextLevels.get(emitter.wheelName) ?? 0,
          emitter.level,
        ),
        this.lightLevel,
      ),
    );
  }
}

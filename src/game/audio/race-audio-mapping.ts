import type { CourseBuildingKit, CourseObject } from "../course/course-document";
import type { CourseModel, SolidCourseModel } from "../course/course-models";

/**
 * Turns kart state into sound parameters. Pure and presentation only: it reads
 * physics results and never feeds anything back into them.
 */

export type MotorAudioState = {
  /** 0–1.1: motor speed over its no-load speed. */
  motorSpeed: number;
  /** 0–1: drive the ESC is asked for. */
  throttle: number;
  /** 0–1. */
  brake: number;
  /** 0–1: motor force used over the force available. */
  load: number;
  reversing: boolean;
};

export const SILENT_MOTOR: MotorAudioState = Object.freeze({
  brake: 0,
  load: 0,
  motorSpeed: 0,
  reversing: false,
  throttle: 0,
});

type MotorAudioWheel = {
  driven: boolean;
  locked: boolean;
  longitudinalSpeed: number;
  supported: boolean;
};

export type MotorAudioInput = {
  brake: number;
  /** Seconds since the previous call. */
  deltaSeconds: number;
  /** Signed speed along the kart's heading, m/s. */
  forwardSpeed: number;
  handbrake: number;
  /**
   * The kart is held on the grid, so throttle spins its driven wheels in
   * place, as the countdown burnout smoke shows.
   */
  held: boolean;
  noLoadSpeed: number;
  previousMotorSpeed: number;
  /** -1–1; negative drives backward. */
  throttle: number;
  wheels: readonly MotorAudioWheel[];
};

/** Seconds for a free-spinning motor to reach its target speed, to 1/e. */
const FREE_SPIN_UP_SECONDS = 0.12;
const FREE_SPIN_DOWN_SECONDS = 0.5;
/**
 * Seconds for grip to pull wheels spinning faster than the ground (after the
 * grid hold, or a landing under throttle) back to rolling speed, to 1/e.
 */
const GRIP_RECOVERY_SECONDS = 0.2;
/** Motor speed above rolling speed that counts as wheelspin. */
const WHEELSPIN_MARGIN = 0.05;

function clamp(value: number, minimum: number, maximum: number) {
  return Number.isFinite(value)
    ? Math.min(Math.max(value, minimum), maximum)
    : minimum;
}

/**
 * The motor turns with its driven wheels. On the ground they roll with the
 * kart (a locked wheel stops the motor), and wheelspin recovers to rolling
 * speed over a short grip time. With no driven wheel on the ground, or the
 * kart held on the grid, the unloaded motor spins toward its no-load speed at
 * the given throttle and coasts down on release.
 *
 * Load follows the drive model: throttle times the share of no-load speed
 * left, as in `getRequestedDriveForce`. The handbrake works as a clutch.
 */
export function getMotorAudioState(input: MotorAudioInput): MotorAudioState {
  const clutch = 1 - clamp(input.handbrake, 0, 1);
  const drive = clamp(input.throttle, -1, 1) * clutch;
  const throttle = Math.abs(drive);
  const brake = clamp(input.brake, 0, 1);
  const reversing = drive < 0;
  const noLoadSpeed = input.noLoadSpeed > 0 ? input.noLoadSpeed : 1;
  const previous = clamp(input.previousMotorSpeed, 0, 1.1);
  const deltaSeconds = Math.max(input.deltaSeconds, 0);

  let groundWheelCount = 0;
  let rollingSum = 0;
  let locked = false;
  for (const wheel of input.wheels) {
    if (!wheel.driven || !wheel.supported) continue;
    groundWheelCount += 1;
    if (wheel.locked) locked = true;
    else rollingSum += Math.abs(wheel.longitudinalSpeed);
  }

  if (groundWheelCount > 0 && !input.held) {
    const rolling = clamp(rollingSum / groundWheelCount / noLoadSpeed, 0, 1.1);
    const motorSpeed =
      !locked && previous - rolling > WHEELSPIN_MARGIN
        ? rolling +
          (previous - rolling) * Math.exp(-deltaSeconds / GRIP_RECOVERY_SECONDS)
        : rolling;
    const speedInDriveDirection = reversing
      ? -input.forwardSpeed
      : input.forwardSpeed;
    return {
      brake,
      load:
        throttle *
        clamp(1 - Math.max(speedInDriveDirection, 0) / noLoadSpeed, 0, 1),
      motorSpeed,
      reversing,
      throttle,
    };
  }

  const timeConstant =
    throttle > previous ? FREE_SPIN_UP_SECONDS : FREE_SPIN_DOWN_SECONDS;
  const motorSpeed =
    throttle + (previous - throttle) * Math.exp(-deltaSeconds / timeConstant);
  // Spinning tires against the grid's grip load the motor; spinning freely
  // in the air only takes current to speed the wheels up.
  const load = input.held
    ? throttle * 0.6
    : throttle * clamp((throttle - motorSpeed) * 4, 0, 1);
  return {
    brake,
    load: clamp(load, 0, 1),
    motorSpeed: clamp(motorSpeed, 0, 1.1),
    reversing,
    throttle,
  };
}

export type AudioSurface =
  "asphalt" | "concrete" | "grass" | "gravel" | "water";
/** `ceramic` is fired clay: glazed stoneware, and terracotta. */
export type ImpactMaterial = "ceramic" | "concrete" | "metal" | "wood" | "soft";
export type RaceCue =
  | "count-1"
  | "count-2"
  | "count-3"
  | "go"
  | "final-lap"
  | "finish"
  | "lap-rejected";

const GRASS_SURFACE_IDS = new Set([
  "surface.lawn-grass",
  "surface.meadow-grass",
  "surface.short-grass",
]);
const SAND_SURFACE_ID = "surface.sand";
const CONCRETE_LOOKS = new Set(["brick", "clayTile", "concrete", "fence", "flagstone", "kerb", "obstacleBlock", "timber"]);
const GRAVEL_LOOKS = new Set(["earth", "gravel", "mulch", "sand"]);

/**
 * What a tire rolls on, by how the ground looks and grips. Water wins when
 * the contact is under a course water volume. Timber decks and quarry tiles
 * sound like smooth concrete, and sand under any finish like loose gravel;
 * anything unknown sounds like asphalt.
 */
export function getAudioSurface(
  physicsSurfaceId: string | null,
  look: string | undefined,
  underWater: boolean,
): AudioSurface {
  if (underWater) return "water";
  if (physicsSurfaceId && GRASS_SURFACE_IDS.has(physicsSurfaceId)) {
    return "grass";
  }
  if (physicsSurfaceId === SAND_SURFACE_ID) return "gravel";
  if (look && GRAVEL_LOOKS.has(look)) return "gravel";
  if (look && CONCRETE_LOOKS.has(look)) return "concrete";
  return "asphalt";
}

const IMPACT_MATERIALS: Readonly<Record<string, ImpactMaterial>> = {
  // Clay pavers, a floor's quarry tiles, and a wall's plaster are as hard
  // as concrete.
  brick: "concrete",
  clayTile: "concrete",
  earth: "soft",
  // A yard's board fence knocks as timber does; its flagstones are stone.
  fence: "wood",
  flagstone: "concrete",
  // Glass never collides; were it struck, it would ring hard and brittle.
  glass: "ceramic",
  gravel: "soft",
  ground: "soft",
  hedge: "soft",
  lawn: "soft",
  mulch: "soft",
  obstacleBarrel: "metal",
  // Painted woodwork: a skirting board, a frame, a glazing bar.
  paint: "wood",
  plaster: "concrete",
  ramp: "metal",
  sand: "soft",
  steel: "metal",
  timber: "wood",
  verge: "soft",
};

/** What a course object sounds like when hit, by how it looks. */
export function getImpactMaterial(look: string): ImpactMaterial {
  return IMPACT_MATERIALS[look] ?? "concrete";
}

/** What a kart hits of a park piece: a bench's steel legs, a bin's slats, a
 * trunk, a shrub's stems, or a bed's kerb. */
export const PARK_IMPACT_MATERIALS: Record<
  NonNullable<CourseObject["park"]>,
  ImpactMaterial
> = {
  bench: "metal",
  bin: "wood",
  "shade-tree": "wood",
  "ornamental-tree": "wood",
  "apple-tree": "wood",
  shrub: "soft",
  "flower-bed": "concrete",
};

/**
 * What a kart hits of a kit building: the timber of a stall, lean-to,
 * turret, or hall; a house row's, workshop's, or yard wall's stucco and
 * concrete, and a cottage's. An arch house or an open cottage never
 * collides: its parts sound as their finish.
 */
export const BUILDING_KIT_IMPACT_MATERIALS: Record<CourseBuildingKit, ImpactMaterial> = {
  "house-row": "concrete",
  workshop: "concrete",
  hall: "wood",
  turret: "wood",
  "lean-to": "wood",
  "market-stall": "wood",
  "yard-wall": "concrete",
  "arch-house": "concrete",
  cottage: "concrete",
  "open-cottage": "concrete",
};

/**
 * What a kart hits of a modelled object: a sack's cloth, the timber of a
 * basket, ladder, crate, shed, post, handcart, or gate, of a timber stack,
 * a roof bed, or a water tank's stand, a phone's, wheelbarrow's, or solar
 * panel's metal, the market cross's concrete or the trough's stone, a stair
 * head's or rooflight's walling as a workshop's, a pile of soil sacks packed
 * hard as a block, crockery's or an umbrella crock's stoneware, the timber
 * of a juice press, a stack of lugs, a potting bench, or a skittle, or a
 * flower border's edging stones, a toy box's or a kitchen chair's wood, a
 * clog's carved sole, a shoe's or a boot's rubber and canvas. A model that
 * is not solid is never hit: a frame's parts sound as the boxes they are.
 */
const MODEL_IMPACT_MATERIALS: Record<SolidCourseModel, ImpactMaterial> = {
  sack: "soft",
  "sack-apples": "soft",
  "sack-grain": "soft",
  "sack-tied": "soft",
  "apple-basket": "wood",
  ladder: "wood",
  "apple-crate": "wood",
  "crate-bottles": "wood",
  "crate-empty": "wood",
  "crate-green-apples": "wood",
  "crate-jars": "wood",
  "crate-pears": "wood",
  "crate-red-apples": "wood",
  phone: "metal",
  "market-cross": "concrete",
  "games-shed": "wood",
  "sorting-crates": "wood",
  "hall-post": "wood",
  handcart: "wood",
  "folded-trestles": "wood",
  "wicket-gate": "wood",
  "wicket-jamb": "wood",
  "crock-cup": "ceramic",
  "crock-jug": "ceramic",
  "crock-bowl": "ceramic",
  "crock-teapot": "ceramic",
  "crock-plates-2": "ceramic",
  "crock-plates-3": "ceramic",
  "stone-trough": "concrete",
  "timber-stack": "wood",
  "sack-pile": "concrete",
  wheelbarrow: "metal",
  "solar-panel": "metal",
  "water-tank": "wood",
  rooflight: "concrete",
  "roof-bed": "wood",
  "roof-bed-empty": "wood",
  "stair-head": "concrete",
  "juice-press": "wood",
  "lug-stack": "wood",
  "potting-bench": "wood",
  skittle: "wood",
  "flower-border-a": "concrete",
  "flower-border-b": "concrete",
  "toy-box": "wood",
  "kitchen-chair": "wood",
  shoe: "soft",
  boot: "soft",
  // A clog's carved sole knocks; a walking boot is leather and rubber.
  clog: "wood",
  "walking-boot": "soft",
  "umbrella-crock": "ceramic",
  // The kids' crash pad and cushions are soft; a seed pot's thin clay wall
  // knocks; the small galvanized can rings.
  "mattress-stop": "soft",
  cushion: "soft",
  "nursery-pot": "ceramic",
  "watering-can": "metal",
  // The paved yard's empty terracotta pots, the play yard's wooden wagon,
  // and its rubber ball.
  "clay-pot-28": "ceramic",
  "clay-pot-30": "ceramic",
  "clay-pot-32": "ceramic",
  "clay-pot-34": "ceramic",
  "clay-pot-36": "ceramic",
  "toy-wagon": "wood",
  "play-ball": "soft",
};

/**
 * What a course object sounds like when hit: a kit building by its piece, a
 * modelled object by its model, anything else by its look.
 */
export function getObjectImpactMaterial(object: {
  kit?: string;
  model?: CourseModel;
  visual: { material: string };
}): ImpactMaterial {
  return (
    BUILDING_KIT_IMPACT_MATERIALS[object.kit as CourseBuildingKit] ??
    (object.model ? MODEL_IMPACT_MATERIALS[object.model as SolidCourseModel] : undefined) ??
    getImpactMaterial(object.visual.material)
  );
}

export type AudioWheel = {
  /** 0–1 vertical load: about 0.25 at rest, about 1 on a hard landing. */
  load: number;
  locked: boolean;
  /** 0–1: from the tire-mark onset to a fully committed slide. */
  scrub: number;
  /** Contact-patch speed, m/s. */
  speed: number;
  supported: boolean;
  surface: AudioSurface | null;
};

/**
 * One wheel's sound inputs. Scrub uses the tire marks' lateral scrub power,
 * so sliding starts to sound where marks start to show.
 */
export function getAudioWheel(
  wheel: {
    appliedLateralTireForce: number;
    lateralSpeed: number;
    locked: boolean;
    longitudinalSpeed: number;
    suspensionLoad: number;
    supported: boolean;
  },
  surface: AudioSurface | null,
  restWheelLoad: number,
  scrubOnsetWatts: number,
  scrubFullWatts: number,
  // Filled in place when given, so per-frame updates allocate nothing.
  target: AudioWheel = {
    load: 0,
    locked: false,
    scrub: 0,
    speed: 0,
    supported: false,
    surface: null,
  },
): AudioWheel {
  if (!wheel.supported || surface === null) {
    target.load = 0;
    target.locked = false;
    target.scrub = 0;
    target.speed = 0;
    target.supported = false;
    target.surface = null;
    return target;
  }
  // The tire marks' lateral scrub power (`getLateralScrubPower`).
  const scrubPower =
    Math.abs(wheel.appliedLateralTireForce) * Math.abs(wheel.lateralSpeed);
  target.load = clamp(
    wheel.suspensionLoad / (4 * Math.max(restWheelLoad, 1e-6)),
    0,
    1,
  );
  target.locked = wheel.locked;
  target.scrub = clamp(
    (scrubPower - scrubOnsetWatts) / (scrubFullWatts - scrubOnsetWatts),
    0,
    1,
  );
  target.speed = Math.hypot(wheel.longitudinalSpeed, wheel.lateralSpeed);
  target.supported = true;
  target.surface = surface;
  return target;
}

/** Approach speed of a full-strength hit, m/s; 4.2 m/s is a firm tap (0.3). */
const IMPACT_FULL_APPROACH_SPEED = 14;
/** Below this the chassis is resting or sliding along, not hitting. */
const IMPACT_MINIMUM_APPROACH_SPEED = 0.5;
/** A wall scrape's repeated contacts sound as one hit within this window. */
const IMPACT_REPEAT_SECONDS = 0.12;

/**
 * Turns contact approach speeds into impact sounds: 0.05 a light brush, 0.3
 * a firm tap, 1 head-on at top speed. A contact that carries on from the
 * last step (scraping along a wall) plays again only when clearly harder,
 * and so does a new one inside the repeat window.
 */
export class ImpactAudioGate {
  private sinceLast = Number.POSITIVE_INFINITY;
  private lastStrength = 0;

  advance(seconds: number) {
    this.sinceLast += seconds;
  }

  /** The strength to play, or null to stay silent. */
  admit(approachSpeed: number, newContact: boolean) {
    if (!(approachSpeed >= IMPACT_MINIMUM_APPROACH_SPEED)) return null;
    const strength = clamp(approachSpeed / IMPACT_FULL_APPROACH_SPEED, 0, 1);
    const repeat = !newContact || this.sinceLast < IMPACT_REPEAT_SECONDS;
    if (repeat && strength < this.lastStrength * 1.5) return null;
    this.sinceLast = 0;
    this.lastStrength = strength;
    return strength;
  }

  reset() {
    this.sinceLast = Number.POSITIVE_INFINITY;
    this.lastStrength = 0;
  }
}

/** What a loose thing hit: a surface, a kart, or another loose thing, null. */
export type LooseStruck = ImpactMaterial | "kart" | null;

/**
 * How much a hit on a loose thing sounds of the thing itself and of what it
 * hit, 0–1, and how much of the thing's brightness the contact lets through,
 * Hz. Stone rings the thing out; timber knocks louder than what lands on it;
 * turf only muffles it. Two things sound as the one given, the lighter.
 */
export function getLooseLayers(thing: ImpactMaterial, struck: LooseStruck) {
  const layers = LOOSE_LAYERS[struck ?? "loose"];
  // Cloth and rubber never excite a hard surface much.
  return thing === "soft" ? { ...layers, struck: layers.struck * 0.4 } : layers;
}

const LOOSE_LAYERS: Record<
  ImpactMaterial | "kart" | "loose",
  { brightness: number; struck: number; thing: number }
> = {
  ceramic: { brightness: 14000, struck: 0.6, thing: 0.9 },
  concrete: { brightness: 14000, struck: 0.3, thing: 1 },
  kart: { brightness: 9000, struck: 0.5, thing: 1 },
  loose: { brightness: 14000, struck: 0, thing: 1 },
  metal: { brightness: 11000, struck: 0.6, thing: 0.7 },
  soft: { brightness: 900, struck: 0, thing: 0.45 },
  wood: { brightness: 4000, struck: 0.8, thing: 0.4 },
};

/** Closing speed of a loose thing's full-strength hit, m/s: a 1.8 m drop. */
const LOOSE_FULL_SPEED = 6;

/** How hard a hit on a loose thing is, 0–1, at a closing speed in m/s. */
export function getLooseStrength(closingSpeed: number) {
  return clamp(closingSpeed / LOOSE_FULL_SPEED, 0, 1);
}

/** A loose thing is heard full within this of the kart, m, and not at all past the next. */
const LOOSE_NEAR_METERS = 3;
const LOOSE_FAR_METERS = 15;

/** How loud a thing of `mass` kg is for its size, beside a 1.2 kg jug's 1. */
export function getLooseSizeLevel(mass: number) {
  return clamp(Math.cbrt(mass / 1.2), 0.5, 1.3);
}

/** How loud a loose thing's hit is from the kart, 0–1, `distance` m away. */
export function getLooseDistanceLevel(distance: number) {
  return (
    Math.min(1, LOOSE_NEAR_METERS / Math.max(distance, 1e-6)) *
    clamp((LOOSE_FAR_METERS - distance) / (LOOSE_FAR_METERS / 3), 0, 1)
  );
}

/** A thing's hits this close together sound as one, unless clearly harder. */
const LOOSE_REPEAT_SECONDS = 0.15;
/** At most this many hits start, over all the things, in any span this long. */
const LOOSE_VOICES = 6;
const LOOSE_VOICE_SECONDS = 0.25;
/** A hit fainter than this is not worth a voice. */
const LOOSE_FAINTEST = 0.01;

/**
 * Turns loose things' hits into sounds. At rest, sliding, or rolling, a
 * thing closes on nothing, so it never gets here; a hit that does plays
 * unless the same thing just sounded about as hard, or enough things are
 * sounding already.
 */
export class LooseAudioGate {
  private time = 0;
  private readonly times: Float64Array;
  private readonly strengths: Float64Array;
  /** When the last few hits played, the oldest at `next`. */
  private readonly voices = new Float64Array(LOOSE_VOICES).fill(-Infinity);
  private next = 0;

  constructor(things: number) {
    this.times = new Float64Array(things).fill(-Infinity);
    this.strengths = new Float64Array(things);
  }

  advance(seconds: number) {
    this.time += seconds;
  }

  /**
   * The strength to play a thing's hit at, by index, its closing speed
   * (m/s), and how loud it is for its size and distance; null for silence.
   */
  admit(index: number, closingSpeed: number, level: number) {
    const strength = getLooseStrength(closingSpeed);
    if (!(strength * level >= LOOSE_FAINTEST)) return null;
    const repeat = this.time - this.times[index]! < LOOSE_REPEAT_SECONDS;
    if (repeat && strength < this.strengths[index]! * 1.5) return null;
    if (this.time - this.voices[this.next]! < LOOSE_VOICE_SECONDS) return null;
    this.times[index] = this.time;
    this.strengths[index] = strength;
    this.voices[this.next] = this.time;
    this.next = (this.next + 1) % LOOSE_VOICES;
    return strength;
  }
}

/** Downward speed of a landing from about a 1 m drop in habitat gravity. */
const LANDING_FULL_SPEED = 4.5;
/** Shorter flights are bumps the suspension already hides. */
const LANDING_MINIMUM_AIRBORNE_SECONDS = 0.1;

/**
 * Detects a landing: no wheel on the ground for long enough, then any. The
 * strength follows the downward speed just before touchdown.
 */
export class LandingAudioDetector {
  private airborneSeconds = 0;
  private downwardSpeed = 0;

  /** Returns a landing strength on the step a flight ends, else null. */
  step(supportCount: number, downwardSpeed: number, seconds: number) {
    if (supportCount === 0) {
      this.airborneSeconds += seconds;
      this.downwardSpeed = downwardSpeed;
      return null;
    }
    const landed = this.airborneSeconds >= LANDING_MINIMUM_AIRBORNE_SECONDS;
    this.airborneSeconds = 0;
    if (!landed) return null;
    const strength = clamp(this.downwardSpeed / LANDING_FULL_SPEED, 0, 1);
    return strength >= 0.05 ? strength : null;
  }

  reset() {
    this.airborneSeconds = 0;
    this.downwardSpeed = 0;
  }
}

type CueSnapshot = {
  countdownValue: number | null;
  /** The cue shown on screen, such as "Go!". */
  cue: string | null;
  currentLap: number;
  lapCount: number;
  state: string;
};

/**
 * The cue a race presentation change calls for: each countdown or resume
 * tick, Go whenever the screen shows it, the final lap, and the finish.
 */
export function getRaceCue(
  previous: CueSnapshot,
  next: CueSnapshot,
): RaceCue | null {
  if (
    next.countdownValue !== null &&
    (next.countdownValue !== previous.countdownValue ||
      next.state !== previous.state)
  ) {
    return `count-${clamp(next.countdownValue, 1, 3)}` as RaceCue;
  }
  if (next.cue === "Go!" && previous.cue !== "Go!") return "go";
  if (
    next.state === "racing" &&
    next.currentLap > previous.currentLap &&
    next.currentLap === next.lapCount &&
    next.lapCount > 1
  ) {
    return "final-lap";
  }
  if (next.state === "finished" && previous.state !== "finished") {
    return "finish";
  }
  return null;
}

/** The course object a collider belongs to: arc and elbow walls name their
 * collision boxes `<id>-collision-<n>`. */
export function getContactObjectId(entityName: string) {
  return /^(.*)-collision(?:-\d+)?$/.exec(entityName)?.[1] ?? entityName;
}

/**
 * The material of whatever a chassis contact names: a solid course object, a
 * tree, a parked bicycle, the clearing's steel fence or its like by the
 * valley's way, the clearing's gate's timber
 * posts, the river road's railing, lamps, outlet, posts, boats and life
 * ring, or the inside of the pipe between the roads. Null for anything else, such as drivable ground: an upright chassis
 * bottoming out there is a landing, and only a tipped kart's body sounds on
 * it (see the race canvas).
 */
export function resolveImpactMaterial(
  entityName: string,
  solidMaterials: ReadonlyMap<string, ImpactMaterial>,
): ImpactMaterial | null {
  const solid = solidMaterials.get(getContactObjectId(entityName));
  if (solid) return solid;
  // Trees, and a clearing's field gate's timber posts.
  if (entityName.startsWith("course-tree-collider-") || entityName.startsWith("course-clearing-gate-post-")) return "wood";
  if (
    entityName.startsWith("course-bicycle-collider-") ||
    entityName.startsWith("course-clearing-fence-") ||
    /^course-(back|river)-road-way-fence-/.test(entityName)
  ) {
    return "metal";
  }
  // The river road's: its footbridge's railing and its lamps iron, its
  // outlet's walls concrete, and its walks' and jetty's posts, its boats,
  // its life ring and its post, and its bench timber.
  if (/^course-river-road-(bridge-wall|lamp)-/.test(entityName)) return "metal";
  if (entityName.startsWith("course-river-road-outlet-")) return "concrete";
  if (/^course-river-road-((boat|bench)-|ring(-post)?$|(boardwalk|jetty)-.*-post-)/.test(entityName)) return "wood";
  // The bed, wall, and roof of the pipe between the two courses.
  if (/^course-(back|river)-road-pipe-(bed$|wall-)/.test(entityName)) return "concrete";
  // The walks' and the jetty's edge timbers: drivable, so a kart can climb
  // them, but a kart striking one strikes timber.
  if (/^course-river-road-(boardwalk-.*-edge-|jetty-edge-|jetty-head-(near|far|west|east)(-\d+)*$)/.test(entityName)) return "wood";
  return null;
}

/** Uprightness (the body's up · the habitat's up) below which it is tipped. */
export const TIPPED_UPRIGHTNESS = 0.5;
/** Slide speed for a full body scrape, m/s. */
const FULL_SCRAPE_SPEED = 6;

/**
 * How hard a tipped kart's body scrapes along the ground: by the speed it
 * slides across the contact, 0 when upright or off the ground.
 */
export function getBodyScrapeLevel(
  uprightness: number,
  groundContact: boolean,
  slideSpeed: number,
) {
  if (!groundContact || !(uprightness < TIPPED_UPRIGHTNESS)) return 0;
  if (!(slideSpeed > 0.3)) return 0;
  return Math.min(1, slideSpeed / FULL_SCRAPE_SPEED) ** 0.8;
}

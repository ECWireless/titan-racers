import * as pc from "playcanvas";

import {
  getApprovedEnclosure,
  NEUTRAL_WHITE,
  WARM_WHITE,
  sceneLux,
} from "../enclosure/island-three";
import { keepCourseVisualIndoors } from "./build-rough-course";
import { getCourseIndoorRoofFrames, roomEyeGain, tunnelEyeGain } from "./course-interior";
import {
  COURSE_INDOOR_LAMP_KINDS,
  type CourseDocument,
  type CourseLampKind,
  type CourseObject,
  type CoursePrimitiveObject,
  isCoursePrimitiveObject,
} from "./course-document";

// A sports floodlight, about 250,000 cd: a circuit is lit to over 1,000 lux.
const LAMP_CANDELA = 250_000;
const LAMP_TINT = NEUTRAL_WHITE;
// A short arm carries the floodlight's housing and downward lens.
const ARM = { length: 0.6, thickness: 0.12 };
const HOUSING = { x: 0.7, y: 0.18, z: 0.7 };
const LENS = { x: 0.62, y: 0.02, z: 0.62 };
// PlayCanvas's inverse-square falloff lights at 16 / (d² + 1).
const FALLOFF_SCALE = 16;
// Floodlights spread wide; beyond 80 m their light is negligible.
const SPOT = { inner: 50, outer: 75, range: 80 };

// A tunnel's LED luminaire, about 27,000 lm: 8,600 cd straight down, fading
// out between 40° and 80° from straight down, so its pools overlap along a
// lit road.
const TUNNEL_LAMP = { candela: 8_600, inner: 40, outer: 80, range: 12 };
// Its lens fills most of the housing's underside.
const TUNNEL_LENS = { x: 0.92, y: 0.01, z: 0.78 };
// The youth's battery LED work light, about 4,700 lm from a near-Lambertian
// panel (Φ/π ≈ 1,500 cd). Hung every few metres along a low culvert, a string
// of them lights its floor about as brightly as the floodlit track outside.
const WORK_LAMP = { candela: 1_500, inner: 40, outer: 80, range: 6 };
const WORK_LENS = { x: 0.85, y: 0.005, z: 0.8 };
// A house's ceiling fitting or pendant, about 1,000 lm of warm white: a wide
// soft pool straight down, about 250 cd, fading out between 50° and 85°
// from straight down. Its opal lens fills most of the fitting's underside.
// Unshadowed, it reaches every indoor surface within its cone and 5 m,
// through partitions too. The engine's softened inverse-square falloff
// (16 / (d² + 1), above) under-lights anything nearer than about a metre:
// the kitchen table's top, 0.85 m under the pendant, takes about 146 lux
// where a point source would give about 350.
const HOUSEHOLD_LAMP = { candela: 250, inner: 50, outer: 85, range: 5 };
const HOUSEHOLD_LENS = { x: 0.88, y: 0.01, z: 0.88 };
// A household pendant, hung clear of its ceiling over a table: the lamp
// casts no shadow, so its light would reach the floor and a kart under the
// table's top as if the top were not there. Its reach stops short of them
// instead (PENDANT_REACH): past the top, 0.84 m below its lens, and the
// crockery on it, and short of a kart's roof under the top (1.24 m and
// more) and the floor (1.59 m). The engine's falloff window then dims the
// top too (to 0.6 at its middle), so the pendant burns brighter
// (PENDANT_CANDELA): its pool on the table's middle as bright as it was
// before its reach was cut, about four times the living room lamp's pool
// on its floor directly beneath, 2.3 m down, and as bright as that pool at
// about 0.65 m along the top, out by the cups. Its deep enamel shade keeps it
// within 60° of straight down. The top's shadow, at no cost in draws. To
// be settled on renders.
export const PENDANT_CANDELA = 420;
export const PENDANT_REACH = 1.22;
const PENDANT_LAMP = { candela: PENDANT_CANDELA, inner: 35, outer: 60, range: PENDANT_REACH };
/** A household ceiling fitting's or pendant's candela, as the race lights it. */
export const HOUSEHOLD_CANDELA = HOUSEHOLD_LAMP.candela;
export const HOUSEHOLD_REACH = HOUSEHOLD_LAMP.range;
/**
 * What a downward lamp of `candela` and reach `range` puts on a level
 * surface `distance` away along its beam, in the engine's units, as
 * PlayCanvas's inverse-square falloff does: 16 / (d² + 1), windowed to 0
 * at its range (FALLOFF_SCALE undoes the 16).
 */
export function lampIlluminance(candela: number, range: number, distance: number) {
  const square = distance * distance;
  const window = Math.max(0, 1 - (square / (range * range)) ** 2) ** 2;
  return (candela / (square + 1)) * window;
}
/** How far below its ceiling a household lamp's top hangs to be a pendant. */
const PENDANT_DROP = 0.1;
// The household lamp's colour: its bulb's warm white itself (WARM_WHITE,
// about 3000 K), linear at unit luminance. The lead chose it by driving the
// rooms under three warmths, from one two thirds of the way to neutral (an
// eye fully adjusted to the lamps) to this, the warmest; the rooms read as
// lamp-lit homes in it, and it stays well warmer than the daylight at the
// rooms' ends.
const HOUSEHOLD_TINT = WARM_WHITE;
const INDOOR_LAMPS = {
  household: { lens: HOUSEHOLD_LENS, spot: HOUSEHOLD_LAMP, tint: HOUSEHOLD_TINT },
  tunnel: { lens: TUNNEL_LENS, spot: TUNNEL_LAMP, tint: LAMP_TINT },
  work: { lens: WORK_LENS, spot: WORK_LAMP, tint: LAMP_TINT },
} as const;

// Lamps stand on boxes or cylinders, never arcs.
function isLamp(kind: CourseLampKind) {
  return (object: CourseObject): object is CoursePrimitiveObject =>
    object.lamp === kind && isCoursePrimitiveObject(object);
}
const isFloodlight = isLamp("floodlight");

/** A lens glowing with a lamp's light spread over its area. */
export function createLensMaterial(
  candela: number,
  area: number,
  lux: number,
  tint: readonly number[] = LAMP_TINT,
) {
  const lens = new pc.StandardMaterial();
  lens.diffuse = new pc.Color(0, 0, 0);
  const [r, g, b] = tint;
  const peak = Math.max(...tint);
  lens.emissive = new pc.Color(r / peak, g / peak, b / peak).gamma();
  lens.emissiveIntensity = (candela / area) * Math.PI * lux * peak;
  lens.update();
  return lens;
}

/**
 * A lamp's downward spot light at real brightness. Intensity 1 keeps the
 * engine's colour linear; the colour carries the light, since lower
 * intensities are applied before linearising.
 */
function addSpotLight(
  parent: pc.Entity,
  name: string,
  position: [number, number, number],
  spot: { candela: number; inner: number; outer: number; range: number },
  lux: number,
  reachesIndoors: boolean,
  tint: readonly number[] = LAMP_TINT,
  reachesOutdoors = true,
) {
  const light = new pc.Entity(name);
  light.setLocalPosition(...position);
  const linear = tint.map(
    (channel) => (channel * spot.candela * lux) / FALLOFF_SCALE,
  ) as [number, number, number];
  light.addComponent("light", {
    // Indoor objects take only lights that reach indoors.
    affectDynamic: reachesOutdoors,
    affectLightmapped: reachesIndoors,
    castShadows: false,
    color: new pc.Color(...linear).gamma(),
    falloffMode: pc.LIGHTFALLOFF_INVERSESQUARED,
    innerConeAngle: spot.inner,
    intensity: 1,
    outerConeAngle: spot.outer,
    range: spot.range,
    type: "spot",
  });
  parent.addChild(light);
}

/**
 * The mean illuminance, in lux, the course's floodlights put on its track
 * while on: at its start and checkpoints, from each lamp's top straight down
 * within its cone, counting full intensity out to the cone's edge. Eyes
 * adjust to it.
 */
export function courseLampLux(document: CourseDocument) {
  const lamps = document.objects.filter(isFloodlight);
  const points = [
    document.start.position,
    ...document.checkpoints.map((checkpoint) => checkpoint.recovery.position),
  ];
  if (lamps.length === 0) return 0;
  const cosOuter = Math.cos((SPOT.outer * Math.PI) / 180);
  const total = points.reduce(
    (sum, point) =>
      sum +
      lamps.reduce((lux, lamp) => {
        const { position } = lamp.transform;
        const x = position.x - point.x;
        const y = position.y + lamp.visual.scale.y / 2 - point.y;
        const z = position.z - point.z;
        const distanceSquared = x * x + y * y + z * z;
        const cosine = y / Math.sqrt(distanceSquared);
        return cosine < cosOuter
          ? lux
          : lux + (LAMP_CANDELA * cosine) / distanceSquared;
      }, 0),
    0,
  );
  return total / points.length;
}

/**
 * Adds an arm, luminaire, and downward spot light to each outdoor
 * floodlight or street lamp object, at the top of its mast and reaching along its local
 * -Z. Lamps shine at real brightness, scaled by how far the habitat's lamps
 * are on, so they are dark by day and their pools show only once the habitat
 * is dim. They cast no shadows. Indoor lamps light too when
 * `tunnelLampsOn`, brightened for the eye by what the race's `adaptation`
 * leaves (roomEyeGain, tunnelEyeGain).
 * Returns a cleanup for the lens materials.
 */
export function addCourseLamps(
  entities: ReadonlyMap<string, pc.Entity>,
  document: CourseDocument,
  {
    adaptation = 1,
    lampsOn,
    steel,
    tunnelLampsOn = false,
  }: { adaptation?: number; lampsOn: number; steel: pc.Material; tunnelLampsOn?: boolean },
) {
  const definition = getApprovedEnclosure(document.enclosure);
  if (!definition) return () => {};
  const releaseIndoorLamps = addIndoorLamps(entities, document, {
    adaptation,
    lampsOn,
    lux: tunnelLampsOn ? sceneLux(definition) : 0,
  });
  const lamps = document.objects.filter(
    (object): object is CoursePrimitiveObject =>
      (object.lamp === "floodlight" || object.lamp === "street") &&
      isCoursePrimitiveObject(object),
  );
  if (lamps.length === 0) return releaseIndoorLamps;

  // Scene illuminance of the lamp, per candela at 1 m, while it is on.
  const lux = sceneLux(definition) * lampsOn;
  const streetHousing = { x: 0.28, y: 0.07, z: 0.6 };
  const streetLens = { x: 0.24, y: 0.01, z: 0.5 };
  const lens = createLensMaterial(LAMP_CANDELA, LENS.x * LENS.z, lux);
  const streetMaterial = createLensMaterial(
    1_000,
    streetLens.x * streetLens.z,
    lux,
    WARM_WHITE,
  );

  lamps.forEach((object) => {
    const mast = entities.get(object.id);
    if (!mast) return;
    const street = object.lamp === "street";
    const arm = street ? { length: 0.8, thickness: 0.06 } : ARM;
    const housing = street ? streetHousing : HOUSING;
    const lensSize = street ? streetLens : LENS;
    const { x, y, z } = object.visual.scale;
    // The mast is scaled to its visual size; the head undoes it.
    const head = new pc.Entity(`${object.id}-head`);
    head.setLocalPosition(0, 0.5, 0);
    head.setLocalScale(1 / x, 1 / y, 1 / z);
    mast.addChild(head);

    const box = (
      name: string,
      material: pc.Material,
      size: { x: number; y: number; z: number },
      position: [number, number, number],
    ) => {
      const part = new pc.Entity(`${object.id}-${name}`);
      part.addComponent("render", { material, type: "box" });
      part.setLocalPosition(...position);
      part.setLocalScale(size.x, size.y, size.z);
      head.addChild(part);
    };
    box("arm", steel, { x: arm.thickness, y: arm.thickness, z: arm.length }, [
      0,
      -arm.thickness / 2,
      -arm.length / 2,
    ]);
    box("housing", steel, housing, [0, -housing.y / 2, -arm.length]);
    box("lens", street ? streetMaterial : lens, lensSize, [
      0,
      -housing.y - lensSize.y / 2,
      -arm.length,
    ]);

    if (lampsOn <= 0) return;
    addSpotLight(
      head,
      `${object.id}-light`,
      [0, -housing.y - lensSize.y, -arm.length],
      street
        ? { candela: 1_000, inner: 40, outer: 80, range: 24 }
        : { candela: LAMP_CANDELA, ...SPOT },
      lux,
      false,
      street ? WARM_WHITE : LAMP_TINT,
    );
  });

  return () => {
    lens.destroy();
    streetMaterial.destroy();
    releaseIndoorLamps();
  };
}

/**
 * Adds a glowing lens and a downward spot light under each indoor lamp
 * object, which is the luminaire's housing: a box's lens is a slab, a
 * cylinder's a disc. Tunnel and work lamps light both the inside and,
 * through a portal, the outside. A household lamp lights only indoor
 * surfaces (its mask parts indoors from outdoors, not room from room), and
 * is drawn as the eye adjusted to the rooms sees it (roomEyeGain),
 * which an eye outdoors is not. A tunnel's are too while the
 * habitat's lamps are off, so then they light nothing outside, where real
 * lamps would not show in daylight. All burn day and night; `lux` is the scene light per lux, or 0 to show them off. Returns a
 * cleanup for the lens materials.
 */
function addIndoorLamps(
  entities: ReadonlyMap<string, pc.Entity>,
  document: CourseDocument,
  { adaptation, lampsOn, lux }: { adaptation: number; lampsOn: number; lux: number },
) {
  const lenses = new Map<string, pc.StandardMaterial>();
  const lamps = COURSE_INDOOR_LAMP_KINDS.flatMap((kind) =>
    document.objects.filter(isLamp(kind)).map((object) => ({ kind, object })),
  );
  // The indoor roofs, to tell a pendant from a ceiling fitting: how far the
  // lamp's top hangs below the nearest underside above it, in each roof's
  // own frame (as createCourseInteriorTest tells indoors).
  const roofs = getCourseIndoorRoofFrames(document);
  const isPendant = (lamp: CoursePrimitiveObject) => {
    const { position } = lamp.transform;
    const top = { x: position.x, y: position.y + lamp.visual.scale.y / 2, z: position.z };
    const gaps = roofs.flatMap(({ scale, local }) => {
      const at = local(top);
      const inside = Math.abs(at.x) <= scale.x / 2 && Math.abs(at.z) <= scale.z / 2;
      const gap = -scale.y / 2 - at.y;
      return inside && gap >= -1e-6 ? [gap] : [];
    });
    return gaps.length > 0 && Math.min(...gaps) > PENDANT_DROP;
  };
  lamps.forEach(({ kind, object }) => {
    const { lens: lensShare } = INDOOR_LAMPS[kind];
    const room = kind === "household";
    const spot = room && isPendant(object) ? PENDANT_LAMP : INDOOR_LAMPS[kind].spot;
    const { tint } = INDOOR_LAMPS[kind];
    const lampLux = lux * (room ? roomEyeGain(adaptation) : tunnelEyeGain(adaptation, lampsOn));
    const round = object.visual.shape === "cylinder";
    const housing = entities.get(object.id);
    if (!housing) return;
    const { x, y, z } = object.visual.scale;
    // The housing is scaled to its visual size; the lens's frame undoes it.
    const underside = new pc.Entity(`${object.id}-underside`);
    underside.setLocalPosition(0, -0.5, 0);
    underside.setLocalScale(1 / x, 1 / y, 1 / z);
    housing.addChild(underside);

    const size = {
      x: x * lensShare.x,
      y: lensShare.y,
      z: z * lensShare.z,
    };
    const area = round ? (Math.PI * size.x * size.z) / 4 : size.x * size.z;
    const key = `${kind}:${spot.candela}:${round ? "disc" : "slab"}:${size.x}:${size.z}`;
    let material = lenses.get(key);
    if (!material) {
      material = createLensMaterial(spot.candela, area, lampLux, tint);
      lenses.set(key, material);
    }
    const lens = new pc.Entity(`${object.id}-lens`);
    lens.addComponent("render", { material, type: round ? "cylinder" : "box" });
    lens.setLocalPosition(0, -size.y / 2, 0);
    lens.setLocalScale(size.x, size.y, size.z);
    underside.addChild(lens);
    // Indoor lamps always stand indoors.
    keepCourseVisualIndoors(lens);

    if (lux <= 0) return;
    addSpotLight(
      underside,
      `${object.id}-light`,
      [0, -size.y, 0],
      spot,
      lampLux,
      true,
      tint,
      !room && lampsOn > 0,
    );
  });
  return () => lenses.forEach((material) => material.destroy());
}

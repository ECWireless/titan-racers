import * as pc from "playcanvas";

import { villageEyeGain } from "../enclosure/habitat-light";
import { NEUTRAL_WHITE } from "../enclosure/island-three";
import {
  ENVIRONMENT_ATLAS_SIZE,
  growDirectionalEnvironmentAtlasPixels,
  growEnvironmentAtlasPixels,
  type LinearColor,
} from "../render/habitat-environment-atlas";
import { applyAdaptedEnvironmentAtlas } from "../render/scene-look";
import { finishParts, growLast, type Parts } from "../runtime/keep-last";
import {
  type CourseDocument,
  getCourseInteriorKind,
  getCourseRoomAxis,
  isCoursePrimitiveObject,
  rotateCourseDirection,
} from "./course-document";

export { getCourseRoomAxis };

/**
 * Light a lamp-lit service tunnel's surfaces give back, as luminous exitance
 * (lm/m², reflectance × illuminance): asphalt under about 420 lux, concrete
 * walls under about 300, and a ceiling lit by their bounce. It lights the
 * inside indirectly; the tunnel's lamps light it directly.
 */
export const COURSE_INTERIOR_EXITANCE = {
  ceiling: 45,
  floor: 70,
  walls: 137,
} as const;

// Seen from the kart, the floor fills the view below the horizon and the
// ceiling above about 57°, a 4.5 m road under a 3.6 m roof.
const FLOOR_SINE = Math.sin((-2.5 * Math.PI) / 180);
const CEILING_SINE = Math.sin((57 * Math.PI) / 180);

/**
 * The tunnel's environment as a lit tunnel would surround a kart: floor,
 * walls, and ceiling by elevation, in scene units and brightened by the
 * race's adaptation, as the habitat's atlas is stored.
 */
export function createCourseTunnelAtlasPixels(
  sceneUnitsPerLux: number,
  adaptation: number,
) {
  return finishParts(growTunnelAtlasPixels(sceneUnitsPerLux, adaptation));
}

function growTunnelAtlasPixels(sceneUnitsPerLux: number, adaptation: number): Parts<Uint8Array> {
  const radiance = (exitance: number) =>
    (exitance / Math.PI) * sceneUnitsPerLux * adaptation;
  const [r, g, b] = NEUTRAL_WHITE;
  return growEnvironmentAtlasPixels((sine) => {
    const value = radiance(
      sine < FLOOR_SINE
        ? COURSE_INTERIOR_EXITANCE.floor
        : sine < CEILING_SINE
          ? COURSE_INTERIOR_EXITANCE.walls
          : COURSE_INTERIOR_EXITANCE.ceiling,
    );
    return { b: b * value, g: g * value, r: r * value };
  });
}

/**
 * A room's light, as a row house's ground floor by day surrounds a kart in
 * it: its own plastered walls and ceiling and its timber floor, lit by its
 * warm household lamps and by daylight bounced in at its ends, and the
 * daylight itself, seen through the window at one end and the open doors at
 * the other. A row house is lit from its front and back only, between party
 * walls.
 */
export const COURSE_ROOM_LIGHT = {
  /**
   * Light the room's surfaces give back, as luminous exitance (lm/m²):
   * plaster walls (about 75%) under about 150 lux of lamplight and bounced
   * daylight, and the ceiling lit by their bounce alone. The floor's 110 is
   * an authored approximation of a daylit floor, not a reflectance worked
   * through: begun at 60 (timber, about 20%, under the lamps' pools), it
   * was raised on the renders because the floor's band is also what lights
   * a ceiling, which sees the floor and the walls' lower parts, and at 60
   * the ceilings read dim brown.
   */
  exitance: { ceiling: 90, floor: 110, walls: 110 },
  /**
   * The view out of a window or open door on a house's shaded side by day:
   * a lit garden, a fence, and sky beyond, as a soft-edged patch toward each
   * end of the house, a little above the horizon. Begun at 1,000 cd/m²;
   * settled on the renders at 650, which lights a wall facing an end about
   * twice (2.0–2.1 times) as brightly as a side wall rather than nearly
   * three.
   * That brightness is the adapted eye's, lighting the room's matte
   * surfaces. A glossy surface mirrors the view out as the race itself draws
   * it through the window, with no eye factor: `mirrored`, the habitat's
   * light on a level view in open shade, about 17,000 lux at Longeron
   * Crossing by day (0.124 scene units, as `ROOM_EYE_ADAPTATION` works out).
   * Mirrored at the adapted level, the patch was some 26 times brighter than
   * the window shows, and bleached the kart's glossy paint toward white.
   */
  daylight: { elevation: 8, luminance: 650, mirrored: 17_000, radius: 22 },
  /** Seen from a kart, the floor fills the view below about 8° down, and the ceiling above about 40° up. */
  floorElevation: -8,
  ceilingElevation: 40,
  /** How many degrees each boundary between floor, walls, and ceiling is softened over. */
  blend: 6,
} as const;

/**
 * The eye's adaptation indoors. A room is drawn as an eye adjusted to it
 * sees it, not as the race's outdoor exposure would show it, near black: its
 * light (the room's atlas and its household lamps together) is drawn this
 * many times brighter. The exposure never moves. Worked from the code's own
 * numbers at Longeron Crossing by day (adaptation 1, 7.17e-6 scene units a
 * lux): its habitat lights a white wall in open shade with about 17,000 lux
 * (0.124 scene units, measured over the habitat's radiance), and the room
 * above lights a side wall in mid-room with about 129–132 lux of its own
 * light and 10–20 more from its lamps, a ratio of about 115–130. (The first
 * reckoning, with the walls' bounce alone at 108 lux, gave about 150.)
 * Settled on the renders at 220: there the plaster in mid-room displays as
 * bright as the row's rendered fronts in shade outside the window, where
 * 150 left it a dim, murky tan.
 */
export const ROOM_EYE_ADAPTATION = 220;

/**
 * The same in a tunnel, driven in to by day: its lamps are a real tunnel's,
 * which only dusk's exposure shows. Falls View Park's own dusk brightens the
 * picture about 48 times, and its tunnel was lit under that, so by day it is
 * brightened 48 times instead and reads the same.
 */
export const TUNNEL_EYE_ADAPTATION = 48;

/**
 * How many times brighter than real a room is drawn for the eye, where the
 * race's own exposure is already up by `adaptation` (1 by day): what is left
 * of the brightening after that, and never less than none. By day it has all
 * its 220, and at a village's dusk about 2.
 */
export function roomEyeGain(adaptation: number) {
  return Math.max(1, ROOM_EYE_ADAPTATION / (adaptation * villageEyeGain(adaptation)));
}

/**
 * The same for a tunnel: exactly none while the habitat's lamps are on, however
 * far a course's own lamps leave the exposure up, as a tunnel is lit for
 * dusk; and what is left of its 48 while they are off.
 */
export function tunnelEyeGain(adaptation: number, lampsOn: number) {
  return lampsOn > 0 ? 1 : Math.max(1, TUNNEL_EYE_ADAPTATION / adaptation);
}

// Light colours, linear at unit luminance: the daylight seen out of a house
// on its shaded side, near 6,500 K (sRGB's own white); and the bounce off
// its walls, ceiling, and floor under its warm-white lamps and the daylight,
// warmer, nearer 5,000 K. The lead chose this bounce, with the lamps at their
// bulbs' own warm white (course-lamps.ts), by driving the rooms under three
// warmths, from near 6,000 K to this, the warmest.
const DAYLIGHT_WHITE = [1, 1, 1] as const;
const ROOM_BOUNCE = [1.11, 1.0, 0.82] as const;

/**
 * The light arriving from a world direction in a room whose ends lie along
 * `axis`, in scene units, brightened by the eye's adaptation indoors and the
 * race's adaptation, as the habitat's atlas is stored. By the island's
 * convention a luminance of one cd/m² is π lux of scene light. The daylight
 * at its ends fades with the light outside, which the race's adaptation makes
 * up for: 1 / `adaptation` of a full day's.
 */
export function createCourseRoomRadiance(
  axis: { x: number; z: number },
  sceneUnitsPerLux: number,
  adaptation: number,
  seen: "lit" | "mirrored" = "lit",
) {
  const light = COURSE_ROOM_LIGHT;
  const scale = Math.PI * sceneUnitsPerLux * roomEyeGain(adaptation) * adaptation;
  const dayScale = Math.PI * sceneUnitsPerLux * ROOM_EYE_ADAPTATION;
  const sine = (degrees: number) => Math.sin((degrees * Math.PI) / 180);
  const step = (from: number, to: number, value: number) => {
    const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
    return t * t * (3 - 2 * t);
  };
  const luminance = (exitance: number) => exitance / Math.PI;
  const tinted = (tint: readonly number[], value: number): LinearColor => ({
    b: tint[2]! * value,
    g: tint[1]! * value,
    r: tint[0]! * value,
  });
  const floor = tinted(ROOM_BOUNCE, luminance(light.exitance.floor));
  const walls = tinted(ROOM_BOUNCE, luminance(light.exitance.walls));
  const ceiling = tinted(ROOM_BOUNCE, luminance(light.exitance.ceiling));
  const mix = (a: LinearColor, b: LinearColor, t: number): LinearColor => ({
    b: a.b + (b.b - a.b) * t,
    g: a.g + (b.g - a.g) * t,
    r: a.r + (b.r - a.r) * t,
  });
  const half = light.blend / 2;
  const elevation = Math.cos((light.daylight.elevation * Math.PI) / 180);
  const ends = [1, -1].map((end) => ({
    x: end * axis.x * elevation,
    y: sine(light.daylight.elevation),
    z: end * axis.z * elevation,
  }));
  const radius = (light.daylight.radius * Math.PI) / 180;
  const mirroredDay = light.daylight.mirrored * sceneUnitsPerLux;
  return (direction: { x: number; y: number; z: number }): LinearColor => {
    const y = direction.y;
    const surfaces = mix(
      mix(floor, walls, step(sine(light.floorElevation - half), sine(light.floorElevation + half), y)),
      ceiling,
      step(sine(light.ceilingElevation - half), sine(light.ceilingElevation + half), y),
    );
    // Each end's daylight: full over its middle, its edge soft.
    const daylight = ends.reduce((sum, end) => {
      const cosine = direction.x * end.x + direction.y * end.y + direction.z * end.z;
      const angle = Math.acos(Math.min(1, Math.max(-1, cosine)));
      return sum + (1 - step(radius * 0.5, radius, angle));
    }, 0);
    const day = tinted(DAYLIGHT_WHITE, daylight * (seen === "lit" ? light.daylight.luminance * dayScale : mirroredDay));
    const shown = 1 - Math.min(1, daylight);
    return {
      b: surfaces.b * shown * scale + day.b,
      g: surfaces.g * shown * scale + day.g,
      r: surfaces.r * shown * scale + day.r,
    };
  };
}

/**
 * The interior's environment atlas pixels for a course: a room's light by
 * direction, along its roof's axis, if its indoors is rooms; otherwise the
 * tunnel's by elevation. A room's take a tenth of a second or more to build,
 * so the last two are kept, by axis and light, for the race to find ready when
 * the home screen built them (course-prewarm.ts).
 */
export function createCourseInteriorAtlasPixels(
  document: CourseDocument,
  sceneUnitsPerLux: number,
  adaptation: number,
  lampsOn: number,
) {
  return growCourseInteriorAtlasPixels(document, sceneUnitsPerLux, adaptation, lampsOn, Infinity)!;
}

/** The same for up to `budgetMs`; undefined until they are all built. */
export function growCourseInteriorAtlasPixels(
  document: CourseDocument,
  sceneUnitsPerLux: number,
  adaptation: number,
  lampsOn: number,
  budgetMs: number,
) {
  const axis = getCourseInteriorKind(document) === "room" ? getCourseRoomAxis(document) : null;
  return growInteriorPixels([axis?.x ?? null, axis?.z ?? null, sceneUnitsPerLux, adaptation, lampsOn], budgetMs);
}
// Two, one for each of the courses a back road joins.
const growInteriorPixels = growLast<[x: number | null, z: number | null, lux: number, adaptation: number, lampsOn: number], Uint8Array>(
  2,
  {
    grow: (x, z, sceneUnitsPerLux, adaptation, lampsOn) =>
      x === null || z === null
        ? growTunnelAtlasPixels(sceneUnitsPerLux * tunnelEyeGain(adaptation, lampsOn), adaptation)
        : growDirectionalEnvironmentAtlasPixels(
            createCourseRoomRadiance({ x, z }, sceneUnitsPerLux, adaptation),
            createCourseRoomRadiance({ x, z }, sceneUnitsPerLux, adaptation, "mirrored"),
          ),
    key: (...source) => source.join(":"),
  },
);

/**
 * The interior's environment: a room's or a tunnel's (above), in scene units
 * and brightened by the race's adaptation, as the habitat's atlas is stored.
 * Materials that use it scale it back with `applyAdaptedEnvironmentAtlas`
 * (scene-look.ts).
 */
export function createCourseInteriorAtlas(
  device: pc.GraphicsDevice,
  document: CourseDocument,
  sceneUnitsPerLux: number,
  adaptation: number,
  lampsOn: number,
) {
  const pixels = createCourseInteriorAtlasPixels(document, sceneUnitsPerLux, adaptation, lampsOn);
  return new pc.Texture(device, {
    addressU: pc.ADDRESS_CLAMP_TO_EDGE,
    addressV: pc.ADDRESS_CLAMP_TO_EDGE,
    format: pc.PIXELFORMAT_RGBA8,
    height: ENVIRONMENT_ATLAS_SIZE,
    levels: [pixels],
    mipmaps: false,
    name: "course-interior-atlas",
    projection: pc.TEXTUREPROJECTION_EQUIRECT,
    type: pc.TEXTURETYPE_RGBP,
    width: ENVIRONMENT_ATLAS_SIZE,
  });
}

/**
 * The course's overhead indoor objects (a tunnel's or a house's roof, always
 * a box), each with its local axes in the world, found once, and a point's
 * coordinates in its frame: its offset's projections onto those axes.
 */
export function getCourseIndoorRoofFrames(document: CourseDocument) {
  const level = { x: 0, y: 0, z: 0 };
  return document.objects
    .filter(isCoursePrimitiveObject)
    .filter((object) => object.overhead && object.indoors)
    .map(({ transform: { position, rotation }, visual: { scale } }) => {
      const axis = (x: number, y: number, z: number) =>
        rotateCourseDirection({ x, y, z }, level, rotation);
      const x = axis(1, 0, 0);
      const y = axis(0, 1, 0);
      const z = axis(0, 0, 1);
      return {
        scale,
        local(point: { x: number; y: number; z: number }) {
          const dx = point.x - position.x;
          const dy = point.y - position.y;
          const dz = point.z - position.z;
          const along = (axis: typeof x) => dx * axis.x + dy * axis.y + dz * axis.z;
          return { x: along(x), y: along(y), z: along(z) };
        },
      };
    });
}

/**
 * Whether a point is indoors: beneath one of the course's overhead indoor
 * objects (a tunnel's roof, always a box). Null when the course has none.
 */
export function createCourseInteriorTest(document: CourseDocument) {
  const roofs = getCourseIndoorRoofFrames(document);
  if (roofs.length === 0) return null;
  return (point: { x: number; y: number; z: number }) =>
    roofs.some(({ scale, local }) => {
      const at = local(point);
      return Math.abs(at.x) <= scale.x / 2 && Math.abs(at.z) <= scale.z / 2 && at.y < -scale.y / 2;
    });
}

/**
 * Moves a race kart between outdoor and indoor light. Its finishes hold
 * the habitat's atlas themselves, as a material atlas scaled back by the
 * adaptation, so crossing a portal only swaps a texture, and its mesh instances take light from outdoor or indoor lights
 * by mask. Dynamic batches clone their materials and copy masks when built,
 * so both the originals and any current batches change. `release` puts the
 * kart's finishes back as they were, in the scene's own light.
 */
export function createKartInteriorLighting(
  app: pc.AppBase,
  {
    adaptation,
    batchGroupId,
    habitatAtlas,
    interiorAtlas,
    materials,
    root,
  }: {
    adaptation: number;
    batchGroupId: number;
    habitatAtlas: pc.Texture;
    interiorAtlas: pc.Texture;
    materials: readonly pc.StandardMaterial[];
    root: pc.Entity;
  },
) {
  // The kart's own finishes, and the copies any batch of it draws in now.
  const getFinishes = () => [
    ...materials,
    ...getBatchMeshInstances(app, batchGroupId).flatMap(({ material }) =>
      material instanceof pc.StandardMaterial ? [material] : [],
    ),
  ];
  getFinishes().forEach((material) =>
    applyAdaptedEnvironmentAtlas(material, habitatAtlas, adaptation),
  );
  const setMask = (mask: number) => {
    root.forEach((node) =>
      (node as pc.Entity).render?.meshInstances.forEach((meshInstance) => {
        meshInstance.mask = mask;
      }),
    );
    // Rebuilding the batch instead would hitch each portal.
    getBatchMeshInstances(app, batchGroupId).forEach((meshInstance) => {
      meshInstance.mask = mask;
    });
  };
  let current: boolean | null = null;
  return {
    release() {
      setMask(pc.MASK_AFFECT_DYNAMIC);
      getFinishes().forEach((material) => {
        material.envAtlas = null;
        // As a finish is made.
        material.ambient = new pc.Color(1, 1, 1);
        material.reflectivity = 1;
        material.update();
      });
    },
    setIndoors(indoors: boolean) {
      if (indoors === current) return;
      current = indoors;
      setMask(indoors ? pc.MASK_AFFECT_LIGHTMAPPED : pc.MASK_AFFECT_DYNAMIC);
      getFinishes().forEach((material) => {
        material.envAtlas = indoors ? interiorAtlas : habitatAtlas;
        material.update();
      });
    },
  };
}

/** A batch group's current batches. */
export function getBatches(app: pc.AppBase, batchGroupId: number) {
  // PlayCanvas 2.20.6 types `getBatches` as private; re-verify it on an
  // engine upgrade.
  const batcher = app.batcher as unknown as {
    getBatches(id: number): readonly pc.Batch[];
  };
  return batcher.getBatches(batchGroupId);
}

/** The mesh instances a batch group currently draws with. */
export function getBatchMeshInstances(app: pc.AppBase, batchGroupId: number) {
  return getBatches(app, batchGroupId).map(({ meshInstance }) => meshInstance);
}

/** For tests: parts in more than one of these groups' batches, drawn twice. */
export function countPartsBatchedTwice(
  app: pc.AppBase,
  batchGroupIds: readonly number[],
) {
  const batched = new Set<pc.MeshInstance>();
  let twice = 0;
  for (const id of batchGroupIds) {
    for (const { origMeshInstances } of getBatches(app, id)) {
      for (const part of origMeshInstances) {
        if (batched.has(part)) twice += 1;
        batched.add(part);
      }
    }
  }
  return twice;
}

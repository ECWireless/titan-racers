import { z } from "zod";

import {
  getApprovedEnclosure,
  getEnclosurePlacementIssues,
  ISLAND_THREE_ENCLOSURE,
  MIRROR_ANGLE_LIMITS,
} from "../enclosure/island-three";
import { getApprovedSurfaceMaterial } from "../kart/kart-material-registry";
import { COURSE_ARC_MAXIMUM_WIDTH_RATIO } from "./course-arc";
import { estimateCottageTriangles } from "./course-building-kit-cottage";
import { houseRowRoof, planHouseRow } from "./course-building-kit-geometry";
import { KIT_PASSAGE } from "./course-building-kit-passage";
import { getCourseDoorType } from "./course-door-types";
import { getCourseLooseType } from "./course-loose-types";
import { BACK_ROAD_MODELS, COURSE_MODELS, planMarketStallGoods, RIVER_ROAD_OWN_MODELS, type CourseModel } from "./course-models";
import { getCourseAttachedParts, getCourseMovingModel } from "./course-moving-models";
import { getCoursePoster } from "./course-posters";
import { isVillageLantern, VILLAGE_LANTERN_GLASS_TRIANGLES } from "./course-village-lamps";
import fallsViewParkDocumentJson from "./falls-view-park.v16.json";
import type { OfficialCourseId } from "./course-ids";
import longeronCrossingDocumentJson from "./longeron-crossing.v16.json";
import roughCourseDocumentJson from "./rough-course.v16.json";

export const courseIdSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const finiteVectorSchema = z.strictObject({
  x: z.number().finite().min(-10_000).max(10_000),
  y: z.number().finite().min(-10_000).max(10_000),
  z: z.number().finite().min(-10_000).max(10_000),
});

const colorSchema = z.strictObject({
  b: z.number().finite().min(0).max(1),
  g: z.number().finite().min(0).max(1),
  r: z.number().finite().min(0).max(1),
});

const positiveVectorSchema = z.strictObject({
  x: z.number().finite().positive().max(10_000),
  y: z.number().finite().positive().max(10_000),
  z: z.number().finite().positive().max(10_000),
});

const transformSchema = z.strictObject({
  position: finiteVectorSchema,
  rotation: finiteVectorSchema,
});

const visualSchema = z.strictObject({
  material: z.enum([
    "asphalt",
    "hazard",
    "steel",
    "ground",
    "lawn",
    "line",
    "obstacleBarrel",
    "obstacleBlock",
    "ramp",
    "verge",
  ]),
  scale: positiveVectorSchema,
  shape: z.enum(["box", "cylinder"]),
});

const collisionBaseSchema = z.strictObject({
  friction: z.number().finite().min(0).max(2),
  offset: transformSchema,
  restitution: z.number().finite().min(0).max(1),
  role: z.enum(["drivable-surface", "solid-obstacle"]),
});

const boxCollisionSchema = collisionBaseSchema.extend({
  halfExtents: positiveVectorSchema,
  shape: z.literal("box"),
});

const cylinderCollisionSchema = collisionBaseSchema.extend({
  axis: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  height: z.number().finite().positive().max(10_000),
  radius: z.number().finite().positive().max(10_000),
  shape: z.literal("cylinder"),
});

const courseObjectV2Schema = z.strictObject({
  availability: z.enum(["standard", "collision-test"]),
  category: z.enum(["surface", "obstacle", "feature", "fixture", "marker"]),
  editable: z.boolean(),
  id: courseIdSchema,
  label: z.string().trim().min(1).max(80).optional(),
  transform: transformSchema,
  visual: visualSchema,
  collision: z
    .discriminatedUnion("shape", [boxCollisionSchema, cylinderCollisionSchema])
    .nullable(),
});

const surfaceMaterialSchema = z
  .strictObject({
    id: z.string().max(80),
    version: z.number().int().positive(),
  })
  .refine((reference) => Boolean(getApprovedSurfaceMaterial(reference)), {
    message: "Unsupported surface material version",
  });

const courseObjectSchema = courseObjectV2Schema.extend({
  collision: z
    .discriminatedUnion("shape", [
      boxCollisionSchema.extend({ surfaceMaterial: surfaceMaterialSchema }),
      cylinderCollisionSchema.extend({
        surfaceMaterial: surfaceMaterialSchema,
      }),
    ])
    .nullable(),
});

// An arc sweeps a rectangular section about its object's origin; see
// course-arc.ts. Its outer edge stays within the course's ±200 m.
const arcSchema = z
  .strictObject({
    height: z.number().finite().positive().max(100),
    innerRadius: z.number().finite().min(0.05).max(200),
    sweep: z.number().finite().positive().max(360),
    width: z.number().finite().min(0.1).max(100),
  })
  .refine((arc) => arc.innerRadius + arc.width <= 200, {
    message: "An arc's outer radius is at most 200 m",
    path: ["width"],
  })
  .refine(
    (arc) => arc.width <= COURSE_ARC_MAXIMUM_WIDTH_RATIO * arc.innerRadius,
    {
      message: `An arc is at most ${COURSE_ARC_MAXIMUM_WIDTH_RATIO} times as wide as its inner radius`,
      path: ["width"],
    },
  );

const arcVisualSchema = z.strictObject({
  arc: arcSchema,
  material: visualSchema.shape.material,
  shape: z.literal("arc"),
});

// Arcs collide only as walls: their boxes never support a kart.
const arcCollisionSchema = z.strictObject({
  friction: collisionBaseSchema.shape.friction,
  restitution: collisionBaseSchema.shape.restitution,
  role: z.literal("solid-obstacle"),
  shape: z.literal("arc"),
  surfaceMaterial: surfaceMaterialSchema,
});

const courseStartV1Schema = transformSchema.extend({
  id: courseIdSchema,
});

const courseStartSchema = courseStartV1Schema.extend({
  gateHalfExtents: positiveVectorSchema,
});

const checkpointV1Schema = transformSchema.extend({
  halfExtents: positiveVectorSchema,
  id: courseIdSchema,
  order: z.number().int().positive(),
});

const checkpointSchema = checkpointV1Schema.extend({
  forward: finiteVectorSchema,
  recovery: transformSchema,
});

const ambientLightSchema = z.strictObject({
  color: colorSchema,
  intensity: z.number().finite().min(0).max(4),
});

const directionalLightSchema = z.strictObject({
  color: colorSchema,
  id: courseIdSchema,
  intensity: z.number().finite().min(0).max(8),
  rotation: finiteVectorSchema,
  shadowQuality: z.enum(["off", "low", "medium", "high"]),
});

const lightingSchema = z.strictObject({
  ambient: ambientLightSchema,
  directionalLights: z.array(directionalLightSchema).min(1).max(2),
});

export const COURSE_CHECKPOINT_LIMIT = 256;
/** Course lamps each add a light, so a course has at most this many floodlights. */
export const COURSE_LAMP_LIMIT = 12;
// Courses before schema version seven had at most this many floodlights.
const LEGACY_COURSE_LAMP_LIMIT = 8;
/** Planted beds' trees are drawn and collide, so a course has at most this many. */
export const COURSE_TREE_LIMIT = 2_000;
/**
 * Indoor lamps (tunnel luminaires and, from schema version eight, the
 * youth's work lights) light only indoor objects, and share their own limit.
 */
export const COURSE_INDOOR_LAMP_LIMIT = 24;
// Courses before schema version eight had at most this many tunnel lamps,
// and before version twelve at most the second.
const LEGACY_COURSE_INDOOR_LAMP_LIMIT = 16;
const V8_COURSE_INDOOR_LAMP_LIMIT = 20;
export const COURSE_STREET_LAMP_LIMIT = 8;
// A course's footprint stays this close to its placement, inside the
// clearing's fence.
const COURSE_CLEARING_FOOTPRINT_REACH = 200;
export type CourseLampKind = "floodlight" | "tunnel" | "work" | "street" | "household";
/**
 * Indoor lamps light only indoor objects (their mask parts indoors from
 * outdoors, not one room or tunnel from another): a tunnel's luminaires, the
 * youth's work lights, and, from version sixteen's first room, a house's own
 * household fittings. All three share the indoor lamp limit.
 */
export const COURSE_INDOOR_LAMP_KINDS = ["tunnel", "work", "household"] as const;
/** The bicycles a course can park. */
export const COURSE_BICYCLES = ["hardtail", "bmx"] as const;
export type CourseBicycle = (typeof COURSE_BICYCLES)[number];
/** Equipment drawn around or in place of an object (course-kits.ts). */
export const COURSE_KITS = ["crowd-barrier", "elbow", "handwheel"] as const;
/**
 * From version fifteen, the Old Valley's building kit: a box naming its
 * piece, drawn as that building in the box's place (course-building-kit.ts).
 * The yard wall, the arch house, and the long cottage (whole, or open on
 * its ground floor) came with version sixteen's first course; no stored
 * version-fifteen document names any of them.
 */
export const COURSE_BUILDING_KITS = [
  "house-row",
  "workshop",
  "hall",
  "turret",
  "lean-to",
  "market-stall",
  "yard-wall",
  "arch-house",
  "cottage",
  "open-cottage",
] as const;
export type CourseBuildingKit = (typeof COURSE_BUILDING_KITS)[number];
/**
 * Each kit piece's box, in metres, by axis, with how its size is named:
 * a house row's length, eaves height, and depth; a workshop's height is to
 * its roof's top; a hall's box is its roof slab; a turret is square in
 * plan (x = z), its height to its finial's top; a lean-to's height is its
 * roof's high back edge; a market stall's box is its counter; a yard
 * wall's is the wall to its coping's top, its length along whichever of x
 * and z is the longer; an arch house's is a house row's; a cottage's (or
 * an open cottage's) is its front's length, its eaves height, and its
 * depth from front to back.
 */
export const COURSE_BUILDING_KIT_LIMITS = {
  "house-row": { name: "A house row", axes: "length, eaves height, and depth", x: { min: 7.2, max: 60 }, y: { min: 5.1, max: 6 }, z: { min: 6, max: 9 } },
  workshop: { name: "A workshop", axes: "length, height, and depth", x: { min: 4.8, max: 36 }, y: { min: 2.4, max: 3.6 }, z: { min: 4.8, max: 13 } },
  hall: { name: "A hall's roof", axes: "length, thickness, and depth", x: { min: 4.8, max: 36 }, y: { min: 0.15, max: 0.3 }, z: { min: 4.8, max: 14.4 } },
  turret: { name: "A turret", axes: "width, height, and width again", x: { min: 2.4, max: 3 }, y: { min: 7, max: 13 }, z: { min: 2.4, max: 3 } },
  "lean-to": { name: "A lean-to", axes: "length, height, and depth", x: { min: 2.4, max: 7.2 }, y: { min: 2.4, max: 3 }, z: { min: 2.4, max: 4.8 } },
  "market-stall": { name: "A market stall", axes: "length, counter height, and depth", x: { min: 1.8, max: 4.5 }, y: { min: 0.7, max: 0.9 }, z: { min: 0.9, max: 1.5 } },
  "yard-wall": { name: "A yard wall", axes: "length, height, and thickness", x: { min: 0.5, max: 30 }, y: { min: 1, max: 2.4 }, z: { min: 0.15, max: 0.9 } },
  "arch-house": { name: "An arch house", axes: "length, eaves height, and depth", x: { min: 12, max: 20 }, y: { min: 5.1, max: 6 }, z: { min: 6, max: 9 } },
  cottage: { name: "A cottage", axes: "front, eaves height, and depth", x: { min: 7.2, max: 9 }, y: { min: 5.1, max: 6.2 }, z: { min: 12, max: 20 } },
  "open-cottage": { name: "An open cottage", axes: "front, eaves height, and depth", x: { min: 7.2, max: 9 }, y: { min: 5.1, max: 6.2 }, z: { min: 12, max: 20 } },
} as const satisfies Record<CourseBuildingKit, { name: string; axes: string; x: Range; y: Range; z: Range }>;
type Range = { readonly min: number; readonly max: number };
/**
 * The kit is drawn in detail. A course's kit pieces together stay under
 * this many triangles, each counted by its estimate below.
 */
export const COURSE_BUILDING_KIT_TRIANGLE_LIMIT = 280_000;
/**
 * The costliest modelled display crate's triangles, and its block's two:
 * a crate of each produce a stall shows (KIT_PRODUCE).
 */
const STALL_DISPLAY_CRATE =
  Math.max(
    ...(["crate-red-apples", "crate-pears", "crate-jars", "crate-green-apples", "crate-bottles"] as const).map(
      (model) => COURSE_MODELS[model].triangles,
    ),
  ) + 2;
/**
 * A kit piece's triangles in the main view at most, from its kind, box,
 * and ID: a house row by its houses and roof, and a stall by its frame
 * and the goods beneath its counter, each from its plan (which its ID
 * seeds); a workshop by its bays and end windows; a hall's roof by its
 * bay lines; a lean-to by its length; a turret and a yard wall whole; an
 * arch house by the houses either side of its passage; a cottage by its
 * plan, as though no neighbor stood against either gable. Each bounds the
 * piece's costliest plan at its size, or a row's or stall's own plan
 * however its other choices fall (tests/course-building-kit.spec.ts).
 */
export function estimateCourseBuildingKitTriangles(
  kit: CourseBuildingKit,
  size: { x: number; y: number; z: number },
  id: string,
) {
  switch (kit) {
    case "house-row": {
      // Each house's walls, doors, windows, and vent by its width, its
      // lamp, and up to five replaced tiles above a repair; each shared
      // wall's downpipes and vent stack; then the roof's rows of tiles,
      // its ridge, eaves, and verges, the gable walls, and their windows,
      // with a dozen spare for the sliver of wall a row's length can cut
      // where two windows' edges all but meet.
      const plan = planHouseRow(size, id);
      const houses = plan.houses.reduce(
        (sum, house) =>
          sum + (house.width < 4 ? 604 : house.width < 5 ? 618 : 662) + (house.lamp ? 90 : 0) + (house.repair ? 20 : 0),
        0,
      );
      const pipes = [...plan.pipes.front, ...plan.pipes.back].filter(Boolean).length;
      const gableWindows = plan.gableWindows.filter(Boolean).length;
      return houses + 68 * pipes + 64 * (plan.houses.length - 1) + 124 + 8 * houseRowRoof(size.z).rows + 24 * gableWindows;
    }
    case "workshop":
      // Its bays, a window in each end wall, and its front's lamp and its
      // back's two (at most). Its worst case comes within a few triangles of
      // 380 at three bays, so it allows 40 more to stay a bound.
      return 420 + 140 * Math.ceil(size.x / 2.4);
    case "hall":
      // Its beams, and three knee braces at each post of its long sides.
      return 60 + 80 * Math.ceil(size.x / 2.4) + 8 * Math.ceil(size.z / 2.4);
    case "turret":
      return 2_900;
    case "lean-to":
      return 450 + 125 * size.x;
    case "yard-wall":
      return 60;
    case "arch-house":
      // A house to every 3.6 m at most of each side of its passage.
      return 600 + 850 * 2 * Math.floor((size.x - KIT_PASSAGE.width) / 2 / 3.6 + 1e-6);
    case "cottage":
    case "open-cottage":
      return estimateCottageTriangles(kit, size, id);
    case "market-stall": {
      // Its frame and cloths, then the modelled goods beneath its counter:
      // a display crate as the costliest produce's, on its block, since
      // the produce follows the awning, which a neighbor's can change.
      const goods = planMarketStallGoods(size, id).goods.reduce(
        (sum, good) =>
          sum +
          (good.kind === "display"
            ? STALL_DISPLAY_CRATE
            : good.kind === "crate"
              ? COURSE_MODELS["crate-empty"].triangles * (good.tall ? 2 : 1)
              : COURSE_MODELS[good.open ? (`sack-${good.open}` as const) : "sack-tied"].triangles),
        0,
      );
      return 240 + 20 * size.x + goods;
    }
  }
}
export function countCourseLamps(
  document: { objects: { lamp?: string }[] },
  kind: CourseLampKind,
) {
  return document.objects.filter((object) => object.lamp === kind).length;
}
export function countCourseIndoorLamps(document: { objects: { lamp?: string }[] }) {
  return COURSE_INDOOR_LAMP_KINDS.reduce(
    (total, kind) => total + countCourseLamps(document, kind),
    0,
  );
}
// Courses before schema version five opened their mirrors at most this far.
const LEGACY_MIRROR_ANGLE_MAX = 85;

const courseDocumentBaseSchema = z.strictObject({
  courseId: courseIdSchema,
  lighting: lightingSchema,
  name: z.string().trim().min(1).max(120),
  objects: z.array(courseObjectV2Schema).min(1).max(5_000),
  units: z.literal("meters"),
});

type DocumentIdentityShape = {
  checkpoints: Array<{ id: string; order: number }>;
  lighting?: { directionalLights: Array<{ id: string }> };
  objects: Array<{ id: string }>;
  start: { id: string };
};

function validateDocumentIdentityAndOrder(
  document: DocumentIdentityShape,
  context: z.RefinementCtx,
) {
  const seenIds = new Map<string, (string | number)[]>();
  const registerId = (id: string, path: (string | number)[]) => {
    const firstPath = seenIds.get(id);

    if (firstPath) {
      context.addIssue({
        code: "custom",
        message: `Duplicate stable ID "${id}"; first declared at ${firstPath.join(".")}`,
        path,
      });
      return;
    }

    seenIds.set(id, path);
  };

  registerId(document.start.id, ["start", "id"]);
  document.objects.forEach((object, index) =>
    registerId(object.id, ["objects", index, "id"]),
  );
  document.checkpoints.forEach((checkpoint, index) => {
    registerId(checkpoint.id, ["checkpoints", index, "id"]);

    const expectedOrder = index + 1;
    if (checkpoint.order !== expectedOrder) {
      context.addIssue({
        code: "custom",
        message: `Checkpoint order must be contiguous and match array order; expected ${expectedOrder}`,
        path: ["checkpoints", index, "order"],
      });
    }
  });

  document.lighting?.directionalLights.forEach((light, index) =>
    registerId(light.id, ["lighting", "directionalLights", index, "id"]),
  );
}

export const courseDocumentV1Schema = courseDocumentBaseSchema
  .extend({
    checkpoints: z.array(checkpointV1Schema).min(1).max(COURSE_CHECKPOINT_LIMIT),
    schemaVersion: z.literal(1),
    start: courseStartV1Schema,
  })
  .superRefine(validateDocumentIdentityAndOrder);

const courseDocumentV2BaseSchema = courseDocumentBaseSchema.extend({
  checkpoints: z.array(checkpointSchema).min(1).max(COURSE_CHECKPOINT_LIMIT),
  schemaVersion: z.literal(2),
  start: courseStartSchema,
});

function validateCourseRoute(
  document: Omit<DocumentIdentityShape, "checkpoints"> & {
    checkpoints: Array<{
      forward: { x: number; y: number; z: number };
      id: string;
      order: number;
    }>;
  },
  context: z.RefinementCtx,
) {
  validateDocumentIdentityAndOrder(document, context);

  document.checkpoints.forEach((checkpoint, index) => {
    const forwardLength = Math.hypot(
      checkpoint.forward.x,
      checkpoint.forward.y,
      checkpoint.forward.z,
    );

    if (Math.abs(forwardLength - 1) > 1e-6) {
      context.addIssue({
        code: "custom",
        message: "Checkpoint forward direction must be normalized",
        path: ["checkpoints", index, "forward"],
      });
    }
  });
}

const courseDocumentV2Schema =
  courseDocumentV2BaseSchema.superRefine(validateCourseRoute);

const courseDocumentV3BaseSchema = courseDocumentV2BaseSchema.extend({
  objects: z.array(courseObjectSchema).min(1).max(5_000),
  schemaVersion: z.literal(3),
  // The kart spawns this far behind the start gate, along its heading.
  start: courseStartSchema.extend({
    spawnDistance: z.number().finite().min(0).max(10),
  }),
});

const courseDocumentV3Schema =
  courseDocumentV3BaseSchema.superRefine(validateCourseRoute);

const enclosureObjectSchema = (mirrorAngleMax: number) =>
  z.strictObject({
    id: z.string().max(80),
    mirrorAngle: z
      .number()
      .finite()
      .min(MIRROR_ANGLE_LIMITS.min)
      .max(mirrorAngleMax),
    placement: z.strictObject({
      axial: z.number().finite(),
      azimuth: z.number().finite().min(0).lt(360),
      heading: z.number().finite().min(-180).max(180),
      height: z.number().finite().min(0),
    }),
    version: z.number().int().positive(),
  });

function validateEnclosure(
  enclosure: z.infer<ReturnType<typeof enclosureObjectSchema>>,
  context: z.RefinementCtx,
) {
  const definition = getApprovedEnclosure(enclosure);
  if (!definition) {
    context.addIssue({
      code: "custom",
      message: "Unsupported enclosure",
      path: ["id"],
    });
    return;
  }
  getEnclosurePlacementIssues(definition, enclosure.placement).forEach(
    ({ message, path }) =>
      context.addIssue({ code: "custom", message, path: ["placement", path] }),
  );
}

const enclosureSchema = (mirrorAngleMax: number) =>
  enclosureObjectSchema(mirrorAngleMax).superRefine(validateEnclosure);

const footprintCornerSchema = z.strictObject({
  x: z.number().finite(),
  z: z.number().finite(),
});

const clearingFootprintSchema = z.strictObject({
  max: footprintCornerSchema,
  min: footprintCornerSchema,
});

// Version ten lets a course stand in its habitat clearing: outside its
// footprint, out to the clearing's fence, the habitat floor is drawn and
// drivable (course-clearing.ts). Version fifteen adds the clearing's
// setting: a village's ground (asphalt, paving, roofs, some grass) lights
// its walls from below in place of a park's lawn (habitat-light.ts), and an
// orchard stands around it, crossed by its lane (course-orchard.ts).
const clearingEnclosureSchema = <Clearing extends z.ZodType<{ footprint: z.infer<typeof clearingFootprintSchema> }>>(
  clearing: Clearing,
) =>
  enclosureObjectSchema(MIRROR_ANGLE_LIMITS.max)
    .extend({ clearing: clearing.optional() })
    .superRefine((enclosure, context) => {
    validateEnclosure(enclosure, context);
    if (!enclosure.clearing) return;
    const { max, min } = enclosure.clearing.footprint;
    if (!(min.x < max.x && min.z < max.z)) {
      context.addIssue({
        code: "custom",
        message: "A clearing footprint's minimum must lie below its maximum",
        path: ["clearing", "footprint"],
      });
    }
    // The floor runs straight along the axis and curves around it, so a
    // footprint square to the axis meets it along straight edges.
    if (enclosure.placement.heading % 90 !== 0) {
      context.addIssue({
        code: "custom",
        message: "A course in a clearing must be turned square to the axis",
        path: ["placement", "heading"],
      });
    }
    if (
      [min.x, max.x].some((x) =>
        [min.z, max.z].some(
          (z) => Math.hypot(x, z) > COURSE_CLEARING_FOOTPRINT_REACH,
        ),
      )
    ) {
      context.addIssue({
        code: "custom",
        message: `A clearing footprint must lie within ${COURSE_CLEARING_FOOTPRINT_REACH} m of the placement`,
        path: ["clearing", "footprint"],
      });
    }
  });

const enclosureV10Schema = clearingEnclosureSchema(
  z.strictObject({ footprint: clearingFootprintSchema }),
);
// A village's lane leaves its footprint at a point on one of its edges,
// square to that edge, for the valley road (course-clearing.ts). It stands
// clear of the corners by the lane's width.
const COURSE_CLEARING_LANE_CORNER = 3;
const enclosureV15Schema = clearingEnclosureSchema(
  z
    .strictObject({
      footprint: clearingFootprintSchema,
      // What stands around the course; absent means a park.
      setting: z.enum(["park", "village"]).optional(),
      lane: footprintCornerSchema.optional(),
    })
    .superRefine((clearing, context) => {
      if (!clearing.lane) return;
      if (clearing.setting !== "village") {
        context.addIssue({ code: "custom", message: "Only a village has a lane", path: ["lane"] });
      }
      const { max, min } = clearing.footprint;
      const { x, z } = clearing.lane;
      const within = (value: number, from: number, to: number) =>
        value >= from + COURSE_CLEARING_LANE_CORNER && value <= to - COURSE_CLEARING_LANE_CORNER;
      const onEdge =
        ((x === min.x || x === max.x) && within(z, min.z, max.z)) ||
        ((z === min.z || z === max.z) && within(x, min.x, max.x));
      if (!onEdge) {
        context.addIssue({
          code: "custom",
          message: "A lane must leave from a footprint edge, clear of its corners",
          path: ["lane"],
        });
      }
    }),
);

// Version four places the course in its habitat enclosure, whose sunlight
// replaces authored directional lights.
const courseDocumentV4BaseSchema = courseDocumentV3BaseSchema
  .omit({ lighting: true })
  .extend({
    enclosure: enclosureSchema(LEGACY_MIRROR_ANGLE_MAX),
    schemaVersion: z.literal(4),
  });

const courseDocumentV4Schema =
  courseDocumentV4BaseSchema.superRefine(validateCourseRoute);

// Version five adds course lamps, a light on a full-size mast, and lets a
// mirror open fully for night.
const courseDocumentV5BaseSchema = courseDocumentV4BaseSchema.extend({
  enclosure: enclosureSchema(MIRROR_ANGLE_LIMITS.max),
  objects: courseDocumentV3BaseSchema.shape.objects.element
    .extend({
      // A floodlight: its luminaire and light stand on top of the object,
      // reaching along its local -Z.
      lamp: z.literal("floodlight").optional(),
    })
    .array()
    .min(1)
    .max(5_000),
  schemaVersion: z.literal(5),
});

const courseDocumentV5Schema = courseDocumentV5BaseSchema.superRefine(
  (document, context) => {
    validateCourseRoute(document, context);
    if (countCourseLamps(document, "floodlight") > LEGACY_COURSE_LAMP_LIMIT) {
      context.addIssue({
        code: "custom",
        message: `A course has at most ${LEGACY_COURSE_LAMP_LIMIT} lamps`,
        path: ["objects"],
      });
    }
  },
);

// Version six adds indoor objects, lit only by tunnel lamps and an interior
// environment, overhead objects the editor can cut away, tunnel lamps, and
// smooth arcs.
const courseDocumentV6BaseSchema = courseDocumentV5BaseSchema.extend({
  objects: courseDocumentV3BaseSchema.shape.objects.element
    .extend({
      collision: z
        .discriminatedUnion("shape", [
          ...courseObjectSchema.shape.collision.unwrap().options,
          arcCollisionSchema,
        ])
        .nullable(),
      indoors: z.literal(true).optional(),
      // A tunnel lamp's luminaire and light hang beneath the object.
      lamp: z.enum(["floodlight", "tunnel"]).optional(),
      overhead: z.literal(true).optional(),
      visual: z.discriminatedUnion("shape", [visualSchema, arcVisualSchema]),
    })
    .array()
    .min(1)
    .max(5_000),
  schemaVersion: z.literal(6),
});

function validateCourseObjectsV6(
  document: Omit<Parameters<typeof validateCourseRoute>[0], "objects"> & {
    objects: Array<{
      id: string;
      collision: { role: string; shape: string } | null;
      indoors?: true;
      lamp?: CourseLampKind;
      overhead?: true;
      visual: { shape: string };
    }>;
  },
  context: z.RefinementCtx,
  lampLimit: number,
  indoorLampLimit: number,
  outdoorOverheadSupport = false,
) {
  validateCourseRoute(document, context);
  if (countCourseLamps(document, "floodlight") > lampLimit) {
    context.addIssue({
      code: "custom",
      message: `A course has at most ${lampLimit} floodlights`,
      path: ["objects"],
    });
  }
  if (countCourseIndoorLamps(document) > indoorLampLimit) {
    context.addIssue({
      code: "custom",
      message: `A course has at most ${indoorLampLimit} indoor lamps`,
      path: ["objects"],
    });
  }
  document.objects.forEach((object, index) => {
    if (
      object.lamp &&
      (COURSE_INDOOR_LAMP_KINDS as readonly string[]).includes(object.lamp) !==
        Boolean(object.indoors)
    ) {
      context.addIssue({
        code: "custom",
        message: "Tunnel, work, and household lamps stand indoors, and floodlights and street lamps outdoors",
        path: ["objects", index, "indoors"],
      });
    }
    // A drivable roof would catch karts and checkpoint recovery above it.
    // From version ten, outdoor earthworks over a roof (a berm) may support
    // karts, the overhead flag only marking them for the editor's cut-away;
    // an indoor roof still never does.
    if (
      object.overhead &&
      (object.indoors || !outdoorOverheadSupport) &&
      object.collision?.role === "drivable-surface"
    ) {
      context.addIssue({
        code: "custom",
        message: "Overhead objects collide only as solid obstacles",
        path: ["objects", index, "collision", "role"],
      });
    }
    if (
      object.collision &&
      (object.collision.shape === "arc") !== (object.visual.shape === "arc")
    ) {
      context.addIssue({
        code: "custom",
        message: "Arcs collide as arcs, and only arcs do",
        path: ["objects", index, "collision", "shape"],
      });
    }
    // The race finds a kart indoors beneath an indoor roof's rectangle.
    if (object.overhead && object.indoors && object.visual.shape !== "box") {
      context.addIssue({
        code: "custom",
        message: "Indoor roofs are boxes",
        path: ["objects", index, "visual", "shape"],
      });
    }
    if (object.lamp && object.visual.shape === "arc") {
      context.addIssue({
        code: "custom",
        message: "Lamps stand on boxes or cylinders",
        path: ["objects", index, "visual", "shape"],
      });
    }
  });
}

const courseDocumentV6Schema = courseDocumentV6BaseSchema.superRefine(
  (document, context) =>
    validateCourseObjectsV6(
      document,
      context,
      LEGACY_COURSE_LAMP_LIMIT,
      LEGACY_COURSE_INDOOR_LAMP_LIMIT,
    ),
);

// Version seven adds the nursery's finishes, planted beds of young trees,
// and twelve floodlights.
const visualMaterialV7Schema = z.enum([
  ...visualSchema.shape.material.options,
  "hedge",
  "mulch",
  "timber",
]);

// A planted bed: young trees stand on its top in rows along its local X,
// `along` apart, the rows `across` apart along its local Z.
const plantingSchema = z.strictObject({
  across: z.number().finite().min(0.5).max(20),
  along: z.number().finite().min(0.5).max(20),
});

/** A planted bed's trees: how many along its rows, and how many rows. */
export function getCoursePlantingGrid(object: {
  planting?: { across: number; along: number };
  visual: { scale?: { x: number; z: number }; shape: string };
}) {
  const { planting, visual } = object;
  if (!planting || !visual.scale) return { across: 0, along: 0 };
  // A sliver over whole rows still fits them: 4.8 / 0.8 is 5.999….
  const fit = (size: number, spacing: number) =>
    Math.max(1, Math.floor(size / spacing + 1e-6));
  return {
    across: fit(visual.scale.z, planting.across),
    along: fit(visual.scale.x, planting.along),
  };
}

export function countCourseTrees(document: {
  objects: Parameters<typeof getCoursePlantingGrid>[0][];
}) {
  return document.objects.reduce((total, object) => {
    const grid = getCoursePlantingGrid(object);
    return total + grid.across * grid.along;
  }, 0);
}

// A clipped hedge's sides and top carry leaf sprays by area, which
// course-hedge-geometry.ts draws as boughs.
const HEDGE_SPRAYS_PER_SQUARE_METRE = 24;
/** Hedge leaves are drawn, so a course has at most this many sprays. */
export const COURSE_HEDGE_SPRAY_LIMIT = 40_000;

/** A hedge box's sprays on its +X, -X, +Z, and -Z sides and its top. */
export function getCourseHedgeSprayCounts(size: { x: number; y: number; z: number }) {
  return [
    size.z * size.y,
    size.z * size.y,
    size.x * size.y,
    size.x * size.y,
    size.x * size.z,
  ].map((area) => Math.round(area * HEDGE_SPRAYS_PER_SQUARE_METRE));
}

/**
 * A hedge box lower than this, in metres, is a low hedge, drawn closer and
 * fuller (course-hedge-geometry.ts).
 */
export const COURSE_LOW_HEDGE_HEIGHT = 1.5;
/**
 * A low hedge box's sprays as tall ones' in the limit: a tall hedge draws a
 * bough for every two sprays, a low one about 1.8 (1.6 for its faces and
 * top, the rest its foot course and its cuts' sprays, as Longeron
 * Crossing's hedges draw them), so each counts 3.6 times over.
 */
const LOW_HEDGE_SPRAY_WEIGHT = 3.6;

/**
 * A course's hedge sprays for the limit: a tall hedge's as counted, a low
 * one's weighted by the boughs it draws.
 */
export function countCourseHedgeSprays(
  document: {
    objects: Array<{ visual: { material: string; scale?: { x: number; y: number; z: number }; shape: string } }>;
  },
  lowWeight = LOW_HEDGE_SPRAY_WEIGHT,
) {
  return Math.round(
    document.objects.reduce(
      (total, { visual }) =>
        visual.material === "hedge" && visual.shape === "box" && visual.scale
          ? total +
            getCourseHedgeSprayCounts(visual.scale).reduce((sum, count) => sum + count, 0) *
              (visual.scale.y < COURSE_LOW_HEDGE_HEIGHT ? lowWeight : 1)
          : total,
      0,
    ),
  );
}

/**
 * Refuses a course whose hedges would draw more than the limit allows, low
 * ones weighted. Asked when a revision is saved, not when one is read: a
 * stored revision is read by the count it was saved under, every hedge as a
 * tall one, so it loads as it always did.
 */
export function assertCourseHedgesWithinLimit(document: Parameters<typeof countCourseHedgeSprays>[0]) {
  if (countCourseHedgeSprays(document) > COURSE_HEDGE_SPRAY_LIMIT) {
    throw new z.ZodError([
      { code: "custom", message: "A course's hedges are too large", path: ["objects"] },
    ]);
  }
}

const courseDocumentV7BaseSchema = courseDocumentV6BaseSchema
  .extend({
    objects: courseDocumentV6BaseSchema.shape.objects.element
      .extend({
        planting: plantingSchema.optional(),
        visual: z.discriminatedUnion("shape", [
          visualSchema.extend({ material: visualMaterialV7Schema }),
          arcVisualSchema.extend({ material: visualMaterialV7Schema }),
        ]),
      })
      .array()
      .min(1)
      .max(5_000),
    schemaVersion: z.literal(7),
  });

function validateCourseObjectsV7(
  document: Omit<Parameters<typeof validateCourseObjectsV6>[0], "objects"> & {
    objects: Array<
      Parameters<typeof validateCourseObjectsV6>[0]["objects"][number] & {
        planting?: { across: number; along: number };
        visual: {
          material: string;
          scale?: { x: number; y: number; z: number };
          shape: string;
        };
      }
    >;
  },
  context: z.RefinementCtx,
  indoorLampLimit = LEGACY_COURSE_INDOOR_LAMP_LIMIT,
  outdoorOverheadSupport = false,
) {
  validateCourseObjectsV6(
    document,
    context,
    COURSE_LAMP_LIMIT,
    indoorLampLimit,
    outdoorOverheadSupport,
  );
  if (countCourseTrees(document) > COURSE_TREE_LIMIT) {
    context.addIssue({
      code: "custom",
      message: `A course has at most ${COURSE_TREE_LIMIT} trees`,
      path: ["objects"],
    });
  }
  // Counted as stored revisions always were; a save weighs low hedges too
  // (assertCourseHedgesWithinLimit).
  if (countCourseHedgeSprays(document, 1) > COURSE_HEDGE_SPRAY_LIMIT) {
    context.addIssue({
      code: "custom",
      message: "A course's hedges are too large",
      path: ["objects"],
    });
  }
  document.objects.forEach((object, index) => {
    // Trees stand outdoors on a bed's flat top.
    if (
      object.planting &&
      (object.visual.shape !== "box" ||
        object.indoors ||
        object.overhead ||
        object.lamp)
    ) {
      context.addIssue({
        code: "custom",
        message: "Trees grow on outdoor boxes that are not lamps or roofs",
        path: ["objects", index, "planting"],
      });
    }
    // Hedges are outdoor boxes, which their leaves cover.
    if (
      object.visual.material === "hedge" &&
      (object.visual.shape !== "box" ||
        object.indoors ||
        object.overhead ||
        object.lamp)
    ) {
      context.addIssue({
        code: "custom",
        message: "Hedges are outdoor boxes that are not lamps or roofs",
        path: ["objects", index, "visual", "material"],
      });
    }
  });
}

const courseDocumentV7Schema = courseDocumentV7BaseSchema.superRefine(
  (document, context) => validateCourseObjectsV7(document, context),
);

// Version eight adds water, its river-gravel bed, brushed concrete, the
// youth's work lights, and their parked bicycles. Work lights are battery
// LED lamps they bring for places the park never lit, such as a culvert,
// with room for twenty indoor lamps.
const visualMaterialV8Schema = z.enum([
  ...visualMaterialV7Schema.options,
  "concrete",
  "gravel",
  "water",
]);

const courseDocumentV8BaseSchema = courseDocumentV7BaseSchema
  .extend({
    objects: courseDocumentV7BaseSchema.shape.objects.element
      .extend({
        // A parked bicycle stands centred in its box, on its floor.
        bicycle: z.enum(COURSE_BICYCLES).optional(),
        lamp: z.enum(["floodlight", "tunnel", "work"]).optional(),
        visual: z.discriminatedUnion("shape", [
          visualSchema.extend({ material: visualMaterialV8Schema }),
          arcVisualSchema.extend({ material: visualMaterialV8Schema }),
        ]),
      })
      .array()
      .min(1)
      .max(5_000),
    schemaVersion: z.literal(8),
  });

const courseDocumentV9BaseSchema = courseDocumentV8BaseSchema.extend({
  schemaVersion: z.literal(9),
  objects: courseDocumentV8BaseSchema.shape.objects.element
    .extend({
      lamp: z.enum(["floodlight", "tunnel", "work", "street"]).optional(),
    })
    .array()
    .min(1)
    .max(5_000),
});

function validateCourseObjectsV8(
  document: Omit<z.infer<typeof courseDocumentV9BaseSchema>, "schemaVersion">,
  context: z.RefinementCtx,
  outdoorOverheadSupport = false,
  indoorLampLimit = V8_COURSE_INDOOR_LAMP_LIMIT,
) {
  validateCourseObjectsV7(
    document,
    context,
    indoorLampLimit,
    outdoorOverheadSupport,
  );
  document.objects.forEach((object, index) => {
    // Water is a level box of open water under the sky: its top is the
    // surface and its volume the water a kart can drown in. Karts pass
    // through it to the bed beneath, which collides.
    if (
      object.visual.material === "water" &&
      (object.visual.shape !== "box" ||
        object.collision !== null ||
        object.indoors ||
        object.overhead ||
        object.lamp ||
        object.planting)
    ) {
      context.addIssue({
        code: "custom",
        message:
          "Water is an outdoor box without collision that is not a lamp, roof, or bed",
        path: ["objects", index, "visual", "material"],
      });
    }
    // A bicycle's box is upright, outdoors, and never collides: in a race
    // the bicycle collides as its own shape.
    if (
      object.bicycle &&
      (object.visual.shape !== "box" ||
        object.visual.material === "water" ||
        object.visual.material === "hedge" ||
        object.collision !== null ||
        object.transform.rotation.x !== 0 ||
        object.transform.rotation.z !== 0 ||
        object.indoors ||
        object.overhead ||
        object.lamp ||
        object.planting)
    ) {
      context.addIssue({
        code: "custom",
        message:
          "A bicycle is an upright outdoor box without collision that is not a lamp, roof, bed, hedge, or water",
        path: ["objects", index, "bicycle"],
      });
    }
  });
}

const courseDocumentV8Schema = courseDocumentV8BaseSchema.superRefine(
  validateCourseObjectsV8,
);

// Park street lamps have their own bounded outdoor light budget.
function validateCourseObjectsV9(
  document: Omit<z.infer<typeof courseDocumentV9BaseSchema>, "schemaVersion">,
  context: z.RefinementCtx,
  outdoorOverheadSupport = false,
  indoorLampLimit = V8_COURSE_INDOOR_LAMP_LIMIT,
) {
  validateCourseObjectsV8(
    document,
    context,
    outdoorOverheadSupport,
    indoorLampLimit,
  );
  if (countCourseLamps(document, "street") > COURSE_STREET_LAMP_LIMIT) {
    context.addIssue({
      code: "custom",
      message: `A course has at most ${COURSE_STREET_LAMP_LIMIT} street lamps`,
      path: ["objects"],
    });
  }
  document.objects.forEach((object, index) => {
    if (
      object.lamp === "street" &&
      (object.visual.shape !== "cylinder" || object.overhead)
    ) {
      context.addIssue({
        code: "custom",
        message: "Street lamps stand on outdoor cylinder columns, never roofs",
        path: ["objects", index, "lamp"],
      });
    }
  });
}

const courseDocumentV9Schema = courseDocumentV9BaseSchema.superRefine(
  validateCourseObjectsV9,
);

const courseDocumentV10BaseSchema = courseDocumentV9BaseSchema.extend({
  enclosure: enclosureV10Schema,
  schemaVersion: z.literal(10),
});

const courseDocumentV10Schema = courseDocumentV10BaseSchema.superRefine(
  (document, context) => validateCourseObjectsV9(document, context, true),
);

// Whether a rotation keeps local up straight up, however its Euler angles
// read: the editor reads a yaw past ±90° back as (180, 180 − y, 180).
function isUpright(rotation: { x: number; y: number; z: number }) {
  return rotateByEulerAngles(rotation, { x: 0, y: 1, z: 0 }).y > 1 - 1e-9;
}

/**
 * A door hangs within this of upright, degrees: out on a clearing's curved
 * floor, a gate plumb to the habitat leans from the course's up, and a field
 * gate's hinge may lean a degree or so from plumb, as it is hung to swing.
 */
const COURSE_DOOR_LEAN_LIMIT = 5;
function isHungUpright(rotation: { x: number; y: number; z: number }) {
  return rotateByEulerAngles(rotation, { x: 0, y: 1, z: 0 }).y >= Math.cos((COURSE_DOOR_LEAN_LIMIT * Math.PI) / 180);
}

// Version eleven adds kits: equipment drawn around or in place of an
// object. A crowd barrier is its kick plank, which collides for the whole
// panel; the barrier's steel frame stands on the plank's base, as long as the
// plank. A handwheel is a valve's wheel, drawn in place of its round: rim,
// hub, and four spokes. An elbow is a pipe's 90° long-radius bend, drawn in
// place of a uniform round as wide as the pipe.
// It also adds the `kerb` finish: sidewalk-grade concrete, lighter than the
// cast concrete of walls and tunnels; `bevel`, the width in metres of a
// chamfer along a solid's edges; `sign`, lettering painted on a thin box's
// local +Z face; and elbow collision, an elbow colliding as its bend.
const visualMaterialV11Schema = z.enum([...visualMaterialV8Schema.options, "kerb"]);
const COURSE_BEVEL_MAXIMUM = 0.05;
const COURSE_SIGN_MAXIMUM_LENGTH = 12;
// Letters, digits, spaces, full stops, and hyphens, starting and ending with
// one that is not a space.
const COURSE_SIGN_PATTERN = /^[A-Za-z0-9.-](?:[A-Za-z0-9 .-]*[A-Za-z0-9.-])?$/;
// A sign is painted on a face, so it is at most this thick.
const COURSE_SIGN_MAXIMUM_THICKNESS = 0.01;
// An elbow collides only as a wall, along its bend (course-kits.ts), and
// only up to this wide, within which its collision follows the pipe drawn.
const elbowCollisionSchema = arcCollisionSchema.extend({ shape: z.literal("elbow") });
const COURSE_ELBOW_COLLISION_MAXIMUM_DIAMETER = 2;
const primitiveVisualV11Schema = visualSchema.extend({
  bevel: z.number().finite().positive().max(COURSE_BEVEL_MAXIMUM).optional(),
  material: visualMaterialV11Schema,
});
// Finishes that tile a surface or are not a solid's: a chamfer would groove
// every joint, or has nothing to cut. Timber keeps its grain's own mesh.
const UNBEVELLED_FINISHES = new Set<string>([
  "asphalt",
  "concrete",
  "earth",
  "gravel",
  "ground",
  "hazard",
  "hedge",
  "lawn",
  "line",
  "mulch",
  "sand",
  "timber",
  "verge",
  "water",
  "clayTile",
  "fence",
  "flagstone",
  "brick",
]);

const courseDocumentV11BaseSchema = courseDocumentV10BaseSchema.extend({
  objects: courseDocumentV10BaseSchema.shape.objects.element
    .extend({
      collision: z
        .discriminatedUnion("shape", [
          ...courseDocumentV10BaseSchema.shape.objects.element.shape.collision.unwrap()
            .options,
          elbowCollisionSchema,
        ])
        .nullable(),
      kit: z.enum(COURSE_KITS).optional(),
      sign: z
        .string()
        // Long text stops here, before the pattern reads it.
        .max(COURSE_SIGN_MAXIMUM_LENGTH, { abort: true })
        .regex(COURSE_SIGN_PATTERN)
        .optional(),
      visual: z.discriminatedUnion("shape", [
        primitiveVisualV11Schema,
        arcVisualSchema.extend({ material: visualMaterialV11Schema }),
      ]),
    })
    .array()
    .min(1)
    .max(5_000),
  schemaVersion: z.literal(11),
});

function validateCourseObjectsV11(
  document: Omit<z.infer<typeof courseDocumentV11BaseSchema>, "schemaVersion">,
  context: z.RefinementCtx,
  indoorLampLimit = V8_COURSE_INDOOR_LAMP_LIMIT,
) {
  // The earlier rules read no finish that version eleven adds.
  validateCourseObjectsV9(
    document as unknown as Parameters<typeof validateCourseObjectsV9>[0],
    context,
    true,
    indoorLampLimit,
  );
  document.objects.forEach((object, index) => {
    if (
      object.kit === "crowd-barrier" &&
      (object.visual.shape !== "box" ||
        object.visual.material === "water" ||
        object.visual.material === "hedge" ||
        !isUpright(object.transform.rotation) ||
        object.overhead ||
        object.lamp ||
        object.planting ||
        object.bicycle)
    ) {
      context.addIssue({
        code: "custom",
        message:
          "A crowd barrier is an upright box that is not a lamp, roof, bed, bicycle, hedge, or water",
        path: ["objects", index, "kit"],
      });
    }
    const { visual } = object;
    const free =
      !object.overhead && !object.lamp && !object.planting && !object.bicycle;
    const plain = !object.collision && free;
    if (
      object.kit === "elbow" &&
      (visual.shape !== "cylinder" ||
        visual.scale.x !== visual.scale.z ||
        visual.scale.x !== visual.scale.y ||
        UNBEVELLED_FINISHES.has(visual.material) ||
        !free ||
        (object.collision !== null && object.collision.shape !== "elbow"))
    ) {
      context.addIssue({
        code: "custom",
        message:
          "An elbow is a uniform cylinder, as wide as its pipe, of a solid's finish, colliding as its bend or not at all",
        path: ["objects", index, "kit"],
      });
    }
    if (
      object.collision?.shape === "elbow" &&
      (object.kit !== "elbow" ||
        visual.shape === "arc" ||
        visual.scale.x > COURSE_ELBOW_COLLISION_MAXIMUM_DIAMETER)
    ) {
      context.addIssue({
        code: "custom",
        message: `Only an elbow at most ${COURSE_ELBOW_COLLISION_MAXIMUM_DIAMETER} m across collides as an elbow`,
        path: ["objects", index, "collision"],
      });
    }
    if (
      object.kit === "handwheel" &&
      (visual.shape !== "cylinder" ||
        visual.scale.x !== visual.scale.z ||
        UNBEVELLED_FINISHES.has(visual.material) ||
        !plain)
    ) {
      context.addIssue({
        code: "custom",
        message:
          "A handwheel is a round cylinder, without collision, of a solid's finish",
        path: ["objects", index, "kit"],
      });
    }
    if (
      object.sign !== undefined &&
      (visual.shape !== "box" ||
        visual.scale.z > COURSE_SIGN_MAXIMUM_THICKNESS ||
        visual.material === "water" ||
        visual.material === "hedge" ||
        object.kit ||
        visual.bevel ||
        !plain)
    ) {
      context.addIssue({
        code: "custom",
        message: `A sign is a box at most ${COURSE_SIGN_MAXIMUM_THICKNESS * 1000} mm thick along its local Z, without collision, kit, or bevel`,
        path: ["objects", index, "sign"],
      });
    }
    if (
      visual.shape !== "arc" &&
      visual.bevel &&
      (UNBEVELLED_FINISHES.has(visual.material) ||
        object.kit ||
        object.bicycle ||
        (visual.shape === "cylinder" && visual.scale.x !== visual.scale.z))
    ) {
      context.addIssue({
        code: "custom",
        message:
          "A bevel is cut on a solid's box or round cylinder, not a surface, timber, kit, or bicycle",
        path: ["objects", index, "visual", "bevel"],
      });
    }
  });
}

const courseDocumentV11Schema = courseDocumentV11BaseSchema.superRefine(
  (document, context) => validateCourseObjectsV11(document, context),
);

// Version twelve adds doors, the parts they carry, and 24 indoor lamps. A
// door is an upright box hung on a hinge along its local −X (left) or +X
// (right) edge and held shut by its hinge's friction and any latch, of a
// versioned door type (course-door-types.ts). It swings toward its local +Z (front) or −Z (back)
// face up to its stop, and may name an indoor lamp that stays dark until it
// opens. A part attached to a door moves with it and never collides.
// "Upright" is within a few degrees (isHungUpright): a gate on a clearing's
// fence stands plumb to the habitat's curved floor, which leans from the
// course's up there.
// It also adds posters: a versioned print (course-posters.ts) on a thin
// box's local +Z face, in the print's shape.
const coursePosterSchema = z
  .strictObject({
    id: z.string().max(80),
    version: z.number().int().positive(),
  })
  .refine((reference) => Boolean(getCoursePoster(reference)), {
    message: "Unsupported poster version",
  });
// A print fills its board, so the board keeps the print's shape this nearly.
const COURSE_POSTER_SHAPE_TOLERANCE = 0.02;
const courseDoorSchema = z.strictObject({
  hinge: z.enum(["left", "right"]),
  lamp: courseIdSchema.optional(),
  opens: z.enum(["front", "back"]),
  // Bullet's hinge angle wraps at ±180°, so a stop stays clear of it.
  stop: z.number().finite().min(10).max(170),
  type: z
    .strictObject({
      id: z.string().max(80),
      version: z.number().int().positive(),
    })
    .refine((reference) => Boolean(getCourseDoorType(reference)), {
      message: "Unsupported door type version",
    }),
});

const courseDocumentV12BaseSchema = courseDocumentV11BaseSchema
  .extend({
    objects: courseDocumentV11BaseSchema.shape.objects.element
      .extend({
        attachedTo: courseIdSchema.optional(),
        door: courseDoorSchema.optional(),
        poster: coursePosterSchema.optional(),
      })
      .array()
      .min(1)
      .max(5_000),
    schemaVersion: z.literal(12),
  });
function validateCourseObjectsV12(
  document: Omit<z.infer<typeof courseDocumentV12BaseSchema>, "schemaVersion">,
  context: z.RefinementCtx,
  // From version fourteen a part may join a loose thing (checked there).
  isLoose: (id: string) => boolean = () => false,
) {
  validateCourseObjectsV11(document, context, COURSE_INDOOR_LAMP_LIMIT);
  const objects = new Map(document.objects.map((object) => [object.id, object]));
  const switchedLamps = new Set<string>();
  document.objects.forEach((object, index) => {
    const { door, visual } = object;
    if (
      door &&
      (visual.shape !== "box" ||
        object.collision?.shape !== "box" ||
        object.collision.role !== "solid-obstacle" ||
        Object.values(object.collision.offset.rotation).some((angle) => angle !== 0) ||
        !isHungUpright(object.transform.rotation) ||
        object.attachedTo ||
        object.overhead ||
        object.lamp ||
        object.planting ||
        object.bicycle ||
        object.kit ||
        object.sign !== undefined)
    ) {
      context.addIssue({
        code: "custom",
        message:
          "A door is a box upright within 5°, colliding as an unturned solid box, and is not attached, a lamp, roof, bed, bicycle, kit, or sign",
        path: ["objects", index, "door"],
      });
    }
    if (door?.lamp !== undefined) {
      const lamp = objects.get(door.lamp);
      if (
        !lamp?.lamp ||
        !(COURSE_INDOOR_LAMP_KINDS as readonly string[]).includes(lamp.lamp) ||
        switchedLamps.has(door.lamp)
      ) {
        context.addIssue({
          code: "custom",
          message: "A door switches an indoor lamp that no other door does",
          path: ["objects", index, "door", "lamp"],
        });
      }
      switchedLamps.add(door.lamp);
    }
    if (
      object.attachedTo !== undefined &&
      !isLoose(object.attachedTo) &&
      (!objects.get(object.attachedTo)?.door ||
        object.collision !== null ||
        object.overhead ||
        object.lamp ||
        object.planting ||
        object.bicycle)
    ) {
      context.addIssue({
        code: "custom",
        message:
          "A part is attached to a door, and never collides or is a lamp, roof, bed, or bicycle",
        path: ["objects", index, "attachedTo"],
      });
    }
    const print = object.poster && getCoursePoster(object.poster);
    if (
      print &&
      (visual.shape !== "box" ||
        visual.scale.z > COURSE_SIGN_MAXIMUM_THICKNESS ||
        Math.abs(
          (visual.scale.x / visual.scale.y) * (print.height / print.width) - 1,
        ) > COURSE_POSTER_SHAPE_TOLERANCE ||
        object.collision !== null ||
        visual.bevel ||
        door ||
        object.overhead ||
        object.lamp ||
        object.planting ||
        object.bicycle ||
        object.kit ||
        object.sign !== undefined)
    ) {
      context.addIssue({
        code: "custom",
        message: `A poster is a box in its print's shape, at most ${COURSE_SIGN_MAXIMUM_THICKNESS * 1000} mm thick along its local Z, that never collides and is nothing else`,
        path: ["objects", index, "poster"],
      });
    }
  });
}

const courseDocumentV12Schema = courseDocumentV12BaseSchema.superRefine(
  validateCourseObjectsV12,
);

// Version thirteen adds a park's furniture and planting. Each piece is a
// box of its real size, which a race draws as the piece, standing on the
// box's base (see course-park-geometry.ts).
const COURSE_PARK_KINDS = [
  "bench",
  "bin",
  "shade-tree",
  "ornamental-tree",
  "apple-tree",
  "shrub",
  "flower-bed",
] as const;
/** Each piece's box, in metres. */
export const COURSE_PARK_SIZES = {
  bench: { x: 1.8, y: 0.86, z: 0.65 },
  bin: { x: 0.56, y: 0.92, z: 0.56 },
  "shade-tree": { x: 7.8, y: 10.5, z: 7.8 },
  "ornamental-tree": { x: 3.8, y: 4.8, z: 3.8 },
  "apple-tree": { x: 3.8, y: 3.7, z: 3.8 },
  shrub: { x: 1.5, y: 1.15, z: 1.5 },
  "flower-bed": { x: 2.4, y: 0.7, z: 1.1 },
} as const;
const courseDocumentV13BaseSchema = courseDocumentV12BaseSchema.extend({
  schemaVersion: z.literal(13),
  objects: courseDocumentV12BaseSchema.shape.objects.element
    .extend({ park: z.enum(COURSE_PARK_KINDS).optional() })
    .array()
    .min(1)
    .max(5_000),
});

function validateCourseObjectsV13(
  document: Omit<z.infer<typeof courseDocumentV13BaseSchema>, "schemaVersion">,
  context: z.RefinementCtx,
  isLoose?: (id: string) => boolean,
) {
  validateCourseObjectsV12(document, context, isLoose);
  document.objects.forEach((object, index) => {
    if (!object.park) return;
    const { visual, park } = object;
    if (
      visual.shape !== "box" ||
      !isUpright(object.transform.rotation) ||
      object.collision !== null ||
      object.indoors ||
      object.overhead ||
      object.lamp ||
      object.planting ||
      object.bicycle ||
      object.kit ||
      object.door ||
      object.attachedTo ||
      object.sign !== undefined ||
      object.poster ||
      ["hedge", "water", "line", "hazard"].includes(visual.material) ||
      visual.bevel
    ) {
      context.addIssue({
        code: "custom",
        message:
          "A park piece is an upright outdoor box without collision that is nothing else, and not bevelled, a hedge, water, or road paint",
        path: ["objects", index, "park"],
      });
      return;
    }
    const size = COURSE_PARK_SIZES[park];
    if (
      (["x", "y", "z"] as const).some(
        (axis) => Math.abs(visual.scale[axis] - size[axis]) > 1e-6,
      )
    ) {
      context.addIssue({
        code: "custom",
        message: "A park piece's box is its real size",
        path: ["objects", index, "visual", "scale"],
      });
    }
  });
}

const courseDocumentV13Schema = courseDocumentV13BaseSchema.superRefine(
  (document, context) => validateCourseObjectsV13(document, context),
);

// Version fourteen adds loose things a kart knocks about, and spheres. A
// loose object is a solid of a versioned loose type (course-loose-types.ts):
// in a solo race it is one rigid body with the parts attached to it, which
// may collide as part of it, weighing the type's mass in all. A sphere is
// a round ball, drawn and colliding at its radius.
/**
 * Each loose thing is a body a kart may wake, so a course has at most this
 * many; a room numbers each of them (ROOM_THING_LIMIT).
 */
export const COURSE_LOOSE_OBJECT_LIMIT = 128;
const courseLooseSchema = z
  .strictObject({
    id: z.string().max(80),
    version: z.number().int().positive(),
  })
  .refine((reference) => Boolean(getCourseLooseType(reference)), {
    message: "Unsupported loose type version",
  });
const sphereCollisionSchema = collisionBaseSchema
  .omit({ role: true })
  .extend({
    radius: z.number().finite().positive().max(10_000),
    // A ball is never driven on.
    role: z.literal("solid-obstacle"),
    shape: z.literal("sphere"),
    surfaceMaterial: surfaceMaterialSchema,
  });
const primitiveVisualV14Schema = primitiveVisualV11Schema.extend({
  shape: z.enum(["box", "cylinder", "sphere"]),
});
// Finishes a sphere cannot take: grain laid along a box or round, a
// hedge's boughs, and open water.
const UNROUNDED_FINISHES = new Set<string>(["hedge", "timber", "water"]);

const courseDocumentV14BaseSchema = courseDocumentV13BaseSchema.extend({
  schemaVersion: z.literal(14),
  objects: courseDocumentV13BaseSchema.shape.objects.element
    .extend({
      collision: z
        .discriminatedUnion("shape", [
          ...courseDocumentV13BaseSchema.shape.objects.element.shape.collision.unwrap()
            .options,
          sphereCollisionSchema,
        ])
        .nullable(),
      loose: courseLooseSchema.optional(),
      visual: z.discriminatedUnion("shape", [
        primitiveVisualV14Schema,
        arcVisualSchema.extend({ material: visualMaterialV11Schema }),
      ]),
    })
    .array()
    .min(1)
    .max(5_000),
});

function validateCourseObjectsV14(
  document: Omit<z.infer<typeof courseDocumentV14BaseSchema>, "schemaVersion">,
  context: z.RefinementCtx,
) {
  const objects = new Map(document.objects.map((object) => [object.id, object]));
  const isLoose = (id: string) => Boolean(objects.get(id)?.loose);
  // The earlier rules read no shape that version fourteen adds.
  validateCourseObjectsV13(
    document as unknown as Parameters<typeof validateCourseObjectsV13>[0],
    context,
    isLoose,
  );
  if (
    document.objects.filter((object) => object.loose).length >
    COURSE_LOOSE_OBJECT_LIMIT
  ) {
    context.addIssue({
      code: "custom",
      message: `A course has at most ${COURSE_LOOSE_OBJECT_LIMIT} loose things`,
      path: ["objects"],
    });
  }
  document.objects.forEach((object, index) => {
    const { collision, visual } = object;
    // Something else besides: none of these moves with a loose body.
    const special =
      object.overhead ||
      object.lamp ||
      object.planting ||
      object.bicycle ||
      object.kit ||
      object.door ||
      object.park ||
      object.sign !== undefined ||
      object.poster;
    if (
      visual.shape === "sphere" &&
      (visual.scale.x !== visual.scale.y ||
        visual.scale.x !== visual.scale.z ||
        visual.bevel ||
        UNROUNDED_FINISHES.has(visual.material) ||
        special)
    ) {
      context.addIssue({
        code: "custom",
        message:
          "A sphere is round, unbeveled, not timber, a hedge, or water, and nothing else",
        path: ["objects", index, "visual"],
      });
    }
    // A collision-test fixture stays out of a race's build, so it never
    // comes loose, nor is part of a thing that does.
    if (
      object.loose &&
      (object.availability !== "standard" ||
        !collision ||
        collision.role !== "solid-obstacle" ||
        collision.shape === "arc" ||
        collision.shape === "elbow" ||
        visual.shape === "arc" ||
        visual.material === "water" ||
        visual.material === "hedge" ||
        object.attachedTo !== undefined ||
        special)
    ) {
      context.addIssue({
        code: "custom",
        message:
          "A loose thing is standard, collides as a solid box, cylinder, or sphere, is not attached, and is nothing else",
        path: ["objects", index, "loose"],
      });
    }
    if (object.attachedTo === undefined || !isLoose(object.attachedTo)) return;
    // A part of a loose thing moves with it, and may collide as part of it.
    if (
      object.loose ||
      object.availability !== "standard" ||
      (collision &&
        (collision.role !== "solid-obstacle" ||
          collision.shape === "arc" ||
          collision.shape === "elbow")) ||
      visual.shape === "arc" ||
      special
    ) {
      context.addIssue({
        code: "custom",
        message:
          "A loose thing's part is standard, collides as a solid box, cylinder, or sphere, or not at all, and is nothing else",
        path: ["objects", index, "attachedTo"],
      });
    }
  });
}

const courseDocumentV14Schema = courseDocumentV14BaseSchema.superRefine(
  (document, context) => validateCourseObjectsV14(document, context),
);

// Version fifteen adds the Old Valley's building kit: `kit: "house-row"`
// (or a workshop, hall roof, turret, lean-to, or market stall) marks an
// upright outdoor box as that building at its real size, its front toward
// its local +Z. A race and the editor draw the building in the box's
// place; the box keeps its collision, which is the box itself, solid.
const courseDocumentV15BaseSchema = courseDocumentV14BaseSchema.extend({
  schemaVersion: z.literal(15),
  enclosure: enclosureV15Schema,
  objects: courseDocumentV14BaseSchema.shape.objects.element
    .extend({
      kit: z.enum([...COURSE_KITS, ...COURSE_BUILDING_KITS]).optional(),
    })
    .array()
    .min(1)
    .max(5_000),
});

/** Whether an object is drawn as a building of the kit in its box's place. */
export function isCourseBuildingKit(object: { kit?: string }) {
  return (COURSE_BUILDING_KITS as readonly string[]).includes(object.kit ?? "");
}

/** Whether the kit draws an object in its box's place: a kit building, or a modelled object. */
export function isDrawnByCourseKit(object: { kit?: string; model?: string }) {
  return isCourseBuildingKit(object) || object.model !== undefined;
}

type CourseObjectV15 = z.infer<typeof courseDocumentV15BaseSchema>["objects"][number];

/** Whether an object collides as its own box: solid, or, if `driven`, perhaps driven on. */
function collidesAsItsBox({ visual, collision }: CourseObjectV15, driven = false) {
  return (
    visual.shape === "box" &&
    collision?.shape === "box" &&
    (driven || collision.role === "solid-obstacle") &&
    (["x", "y", "z"] as const).every(
      (axis) =>
        Math.abs(collision.halfExtents[axis] - visual.scale[axis] / 2) <= 1e-6 &&
        collision.offset.position[axis] === 0 &&
        collision.offset.rotation[axis] === 0,
    )
  );
}

/**
 * Whether an object is an upright round post colliding as itself, solid:
 * a cylinder as wide across X as across Z, its collider that cylinder
 * standing on its local Y.
 */
function collidesAsItsPost({ visual, collision, transform }: CourseObjectV15) {
  return (
    visual.shape === "cylinder" &&
    collision?.shape === "cylinder" &&
    collision.axis === 1 &&
    collision.role === "solid-obstacle" &&
    isUpright(transform.rotation) &&
    Math.abs(visual.scale.x - visual.scale.z) <= 1e-6 &&
    Math.abs(collision.radius - visual.scale.x / 2) <= 1e-6 &&
    Math.abs(collision.height - visual.scale.y) <= 1e-6 &&
    (["x", "y", "z"] as const).every(
      (axis) => collision.offset.position[axis] === 0 && collision.offset.rotation[axis] === 0,
    )
  );
}

/** A standard outdoor box that is nothing else, of any finish, however it collides. */
const isBareOutdoorBox = (object: CourseObjectV15) => object.visual.shape === "box" && isBareOutdoorObject(object);

/** A standard outdoor object that is nothing else, of any shape and finish, however it collides. */
function isBareOutdoorObject(object: CourseObjectV15) {
  return (
    object.availability === "standard" &&
    !object.indoors &&
    !object.lamp &&
    !object.planting &&
    !object.bicycle &&
    !object.door &&
    !object.park &&
    !object.loose &&
    object.attachedTo === undefined &&
    object.sign === undefined &&
    !object.poster
  );
}

/** A standard outdoor box that is nothing else, of a plain finish, however it collides. */
const isPlainBox = (object: CourseObjectV15) =>
  isBareOutdoorBox(object) && !["hedge", "water", "line", "hazard", "timber"].includes(object.visual.material);

/**
 * Version fifteen's rules. The kit's estimated triangles, with the given
 * others (version sixteen's modelled objects), stay under the kit's limit.
 */
function validateCourseObjectsV15(
  document: Omit<z.infer<typeof courseDocumentV15BaseSchema>, "schemaVersion">,
  context: z.RefinementCtx,
  otherTriangles = 0,
) {
  // The earlier rules read no kit that version fifteen adds.
  validateCourseObjectsV14(
    document as unknown as Parameters<typeof validateCourseObjectsV14>[0],
    context,
  );
  let triangles = otherTriangles;
  document.objects.forEach((object, index) => {
    if (!isCourseBuildingKit(object)) return;
    const kit = object.kit as CourseBuildingKit;
    const { visual } = object;
    if (
      visual.shape !== "box" ||
      !isPlainBox(object) ||
      // An arch house or an open cottage does not collide: its solid walls are parts.
      !(kit === "arch-house" || kit === "open-cottage" ? object.collision === null : collidesAsItsBox(object)) ||
      !isUpright(object.transform.rotation) ||
      // A hall's roof alone may stand overhead.
      (object.overhead && kit !== "hall")
    ) {
      context.addIssue({
        code: "custom",
        message:
          "A building of the kit is a standard, upright outdoor box, colliding as that solid box (an arch house or an open cottage not at all: its solid walls are parts), that is nothing else: not loose, a door, lamp, sign, or park piece, and not overhead unless it is a hall's roof",
        path: ["objects", index, "kit"],
      });
      return;
    }
    const limits = COURSE_BUILDING_KIT_LIMITS[kit];
    const range = (axis: "x" | "y" | "z") => `${limits[axis].min}–${limits[axis].max} m`;
    // A yard wall runs along its box's longer side.
    const { x, y, z } = visual.scale;
    const scale = kit === "yard-wall" && z > x ? { x: z, y, z: x } : visual.scale;
    if (
      (["x", "y", "z"] as const).some(
        (axis) =>
          scale[axis] < limits[axis].min - 1e-6 ||
          scale[axis] > limits[axis].max + 1e-6,
      ) ||
      (kit === "turret" && Math.abs(visual.scale.x - visual.scale.z) > 1e-6)
    ) {
      context.addIssue({
        code: "custom",
        message: `${limits.name}'s box is its ${limits.axes} (${range("x")}, ${range("y")}, ${range("z")})${kit === "turret" ? ", square in plan" : ""}`,
        path: ["objects", index, "visual", "scale"],
      });
      return;
    }
    // Counted only at a size the kit builds: the count plans the piece.
    triangles += estimateCourseBuildingKitTriangles(kit, visual.scale, object.id);
  });
  if (triangles > COURSE_BUILDING_KIT_TRIANGLE_LIMIT) {
    context.addIssue({
      code: "custom",
      message: `A course's kit buildings and modelled objects are drawn in at most ${COURSE_BUILDING_KIT_TRIANGLE_LIMIT.toLocaleString("en-US")} triangles in all, by their estimates`,
      path: ["objects"],
    });
  }
}

/**
 * The triangles of the mesh an object is drawn as: the model it names, or
 * its loose or door type's (course-moving-models.ts), indoors or out, which
 * counts as a placed one does though it is drawn apart. A loose thing with
 * parts attached (a chair's back and legs on its seat) is matched with them.
 */
function estimateCourseModelTriangles(object: CourseObject, attached: readonly CourseObject[] = []) {
  const model = object.model ?? getCourseMovingModel(object, attached);
  if (!model) return 0;
  return COURSE_MODELS[model].triangles + (isVillageLantern(model) ? VILLAGE_LANTERN_GLASS_TRIANGLES : 0);
}

/**
 * A valid course object's triangles toward the kit's limit: its kit
 * piece's estimate and its model's mesh. A loose thing's attached parts,
 * if it has any, are given with it: its model may draw them too.
 */
export function estimateCourseObjectTriangles(object: CourseObject, attached: readonly CourseObject[] = []) {
  return (
    (isCourseBuildingKit(object) && object.visual.shape === "box"
      ? estimateCourseBuildingKitTriangles(object.kit as CourseBuildingKit, object.visual.scale, object.id)
      : 0) + estimateCourseModelTriangles(object, attached)
  );
}

const courseDocumentV15Schema = courseDocumentV15BaseSchema.superRefine(
  (document, context) => validateCourseObjectsV15(document, context),
);

// Version sixteen adds modelled objects: `model: "sack"` (or an apple
// basket or a ladder) marks an outdoor box of the model's real size as that
// object (course-models.ts): upright if its model only stands, at any
// rotation otherwise. A race and the editor draw its committed mesh in the
// box's place, with the kit; the box keeps its collision, which is the box
// itself, solid, unless the model is not solid (a climbing frame a kart
// drives through, or a gate flush in a wall): then the box is upright and
// does not collide, and a frame's solids are parts. It also adds two level
// ground finishes: a playground's beaten earth and a sandpit's play sand. And
// `part: true` marks a box another piece draws whole, solid (an arch
// house's walls, say) or driven on (a deck of table tops), or an upright
// round post a modelled object draws, solid (a square's round stone seat):
// a race and the editor do not draw it, and it casts no shadow, but it
// collides, sounds, and travels in rooms as the plain box or post it is.
// It also adds a house's indoor finishes: smooth wall plaster, painted
// woodwork, and quarry tiles; and glass, a glazed opening's pane. A modelled
// object, frame, or prop may stand indoors. And two of a village's back
// yards: a close-board fence (its runs, posts, capping, and gate leaves, by
// their sizes: course-fence.ts) and sandstone flagstones; and clay pavers
// laid in herringbone.
const visualMaterialV16Schema = z.enum([
  ...visualMaterialV11Schema.options,
  "earth",
  "sand",
  "plaster",
  "paint",
  "clayTile",
  "glass",
  "fence",
  "flagstone",
  "brick",
]);
const courseDocumentV16BaseSchema = courseDocumentV15BaseSchema.extend({
  schemaVersion: z.literal(16),
  objects: courseDocumentV15BaseSchema.shape.objects.element
    .extend({
      // A household lamp is a house's ceiling fitting or pendant: the race
      // hangs its opal lens and its light beneath it.
      lamp: z.enum(["floodlight", "tunnel", "work", "street", "household"]).optional(),
      // The back road's and the river road's own models are no course's to
      // place: their files load with the road, not with a course.
      model: z
        .enum(Object.keys(COURSE_MODELS).filter((model) => !([...BACK_ROAD_MODELS, ...RIVER_ROAD_OWN_MODELS] as readonly string[]).includes(model)) as [CourseModel, ...CourseModel[]])
        .optional(),
      part: z.literal(true).optional(),
      visual: z.discriminatedUnion("shape", [
        primitiveVisualV14Schema.extend({ material: visualMaterialV16Schema }),
        arcVisualSchema.extend({ material: visualMaterialV16Schema }),
      ]),
    })
    .array()
    .min(1)
    .max(5_000),
});

export const courseDocumentSchema = courseDocumentV16BaseSchema.superRefine(
  (document, context) => {
    // A modelled object's mesh counts toward the kit's triangles.
    const attachedParts = getCourseAttachedParts(document.objects as CourseObject[]);
    const modelTriangles = document.objects.reduce(
      (sum, object) => sum + estimateCourseModelTriangles(object as CourseObject, attachedParts.get(object.id)),
      0,
    );
    // The earlier rules read no model or finish that version sixteen adds.
    validateCourseObjectsV15(
      document as unknown as Parameters<typeof validateCourseObjectsV15>[0],
      context,
      modelTriangles,
    );
    document.objects.forEach((object, index) => {
      if (!object.model) return;
      const model = COURSE_MODELS[object.model];
      const { size, standing } = model;
      // A frame or a prop does not collide: a frame's solids are parts.
      const solid = !("solid" in model && model.solid === false);
      // From version sixteen's furnished rooms, it may stand indoors, lit
      // by the room's light (course-trees.ts draws it in the kit's indoor
      // finishes); otherwise as outdoors.
      const box = { ...object, indoors: undefined } as unknown as CourseObjectV15;
      const { visual } = object;
      if (
        visual.shape !== "box" ||
        visual.bevel ||
        !isPlainBox(box) ||
        (solid ? !collidesAsItsBox(box) : object.collision !== null) ||
        ((standing || !solid) && !isUpright(object.transform.rotation)) ||
        object.overhead ||
        object.kit ||
        (["x", "y", "z"] as const).some((axis) => Math.abs(visual.scale[axis] - size[axis]) > 1e-6)
      ) {
        context.addIssue({
          code: "custom",
          message: solid
            ? `A modelled object is a standard box of its model's size (${size.x} × ${size.y} × ${size.z} m)${standing ? ", upright" : ""}, outdoors or indoors, colliding as that solid box, that is nothing else: not bevelled, a kit piece, loose, a door, lamp, sign, or park piece, and not overhead`
            : `A modelled frame or prop is a standard, upright box of its model's size (${size.x} × ${size.y} × ${size.z} m), outdoors or indoors, with no collision, that is nothing else: not bevelled, a kit piece, loose, a door, lamp, sign, or park piece, and not overhead`,
          path: ["objects", index, "model"],
        });
      }
    });
    // One interior atlas lights a course's indoors, as a tunnel's or as a
    // room's (getCourseInteriorKind), so its indoor lamps are of one kind.
    const household = document.objects.some((object) => object.lamp === "household");
    if (household && document.objects.some((object) => object.lamp === "tunnel" || object.lamp === "work")) {
      context.addIssue({
        code: "custom",
        message:
          "A course's indoor lamps are all household lamps, lighting rooms, or all tunnel and work lamps: never both",
        path: ["objects"],
      });
    }
    // A room's light runs along its indoor roof's long side; household
    // lamps without such a roof would have no room to light.
    if (household && !getCourseRoomAxis(document)) {
      context.addIssue({
        code: "custom",
        message: "A course with household lamps has a level indoor roof over its rooms: an overhead, indoor box",
        path: ["objects"],
      });
    }
    // Glass is a pane in a glazed opening, seen from both sides: a
    // standard outdoor box with no collision that is nothing else. It never
    // collides, casts no shadow, and is never indoors or a roof.
    document.objects.forEach((object, index) => {
      if (object.visual.material !== "glass") return;
      if (
        object.visual.shape !== "box" ||
        object.visual.bevel ||
        object.collision !== null ||
        !isBareOutdoorObject(object as unknown as CourseObjectV15) ||
        object.overhead ||
        object.planting ||
        object.kit ||
        object.model ||
        object.part
      ) {
        context.addIssue({
          code: "custom",
          message: "Glass is a standard outdoor box without collision that is nothing else: not a roof, bevelled, a kit piece, modelled object, part, loose, a door, lamp, sign, poster, park piece, bicycle, or planting",
          path: ["objects", index, "visual", "material"],
        });
      }
    });
    // A close-board fence's pieces are boxes: its finish reads each one's
    // kind from the mesh a box is built with (course-fence.ts), which no
    // other shape carries.
    document.objects.forEach((object, index) => {
      if (object.visual.material !== "fence" || object.visual.shape === "box") return;
      context.addIssue({
        code: "custom",
        message: "A close-board fence's run, post, capping, or gate leaf is a box",
        path: ["objects", index, "visual", "shape"],
      });
    });
    document.objects.forEach((object, index) => {
      if (!object.part) return;
      const part = object as unknown as CourseObjectV15;
      if (
        object.visual.shape === "arc" ||
        object.visual.bevel ||
        !isBareOutdoorObject(part) ||
        ["hedge", "water", "line", "hazard"].includes(object.visual.material) ||
        !(collidesAsItsBox(part, true) || collidesAsItsPost(part)) ||
        object.kit ||
        object.model
      ) {
        context.addIssue({
          code: "custom",
          message:
            "A part is a standard outdoor box of a solid's finish, upright or tilted, colliding as that box, solid or driven on, or an upright round post colliding as itself, solid, that is nothing else: not bevelled, a kit piece, modelled object, loose, a door, lamp, sign, park piece, bicycle, or planting",
          path: ["objects", index, "part"],
        });
      }
    });
  },
);

/**
 * How a course's indoors is lit: as rooms, by a house's own household lamps
 * and the daylight at its ends, when it has a household lamp; otherwise as a
 * lamp-lit tunnel.
 */
export type CourseInteriorKind = "room" | "tunnel";
export function getCourseInteriorKind(document: { objects: readonly { lamp?: string }[] }): CourseInteriorKind {
  return document.objects.some((object) => object.lamp === "household") ? "room" : "tunnel";
}

/**
 * The long horizontal axis of a course's indoor roof (its overhead indoor
 * boxes), as a unit vector in plan: the largest roof's longer side, turned
 * as it is. A row house's front and back lie at its ends. Null with no
 * roof, or when that side stands upright.
 */
export function getCourseRoomAxis(document: {
  objects: readonly {
    indoors?: boolean;
    overhead?: boolean;
    transform: { rotation: { x: number; y: number; z: number } };
    visual: { shape: string; scale?: { x: number; y: number; z: number } };
  }[];
}) {
  let largest: (typeof document.objects)[number] | null = null;
  let largestArea = -1;
  for (const object of document.objects) {
    const { scale } = object.visual;
    if (!object.overhead || !object.indoors || object.visual.shape === "arc" || !scale) continue;
    if (scale.x * scale.z > largestArea) {
      largest = object;
      largestArea = scale.x * scale.z;
    }
  }
  if (!largest) return null;
  const scale = largest.visual.scale!;
  const side = rotateCourseDirection(
    scale.x >= scale.z ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: 0 },
    largest.transform.rotation,
  );
  const length = Math.hypot(side.x, side.z);
  return length > 0.5 ? { x: side.x / length, z: side.z / length } : null;
}

export type CourseDocumentV1 = z.infer<typeof courseDocumentV1Schema>;
type CourseDocumentV3 = z.infer<typeof courseDocumentV3Schema>;
type CourseDocumentV4 = z.infer<typeof courseDocumentV4Schema>;
export type CourseDocument = z.infer<typeof courseDocumentSchema>;
export type CourseObject = CourseDocument["objects"][number];
export type CourseVisualMaterial = CourseObject["visual"]["material"];
/** A box or cylinder, scaled from a unit primitive; arcs are built to size. */
export type CoursePrimitiveObject = CourseObject & {
  collision: Exclude<CourseObject["collision"], { shape: "arc" }>;
  visual: Exclude<CourseObject["visual"], { shape: "arc" }>;
};

export function isCoursePrimitiveObject(
  object: CourseObject,
): object is CoursePrimitiveObject {
  return object.visual.shape !== "arc" && object.collision?.shape !== "arc";
}

/**
 * Whether a cylinder must stay round across local X and Z: a handwheel, an
 * elbow, and a bevelled cylinder, whose chamfer runs at one width around it.
 */
export function isCourseRoundCylinder(object: CourseObject) {
  return (
    object.visual.shape === "cylinder" &&
    (object.kit === "handwheel" ||
      object.kit === "elbow" ||
      Boolean(object.visual.bevel))
  );
}

const DEFAULT_START_GATE_HALF_EXTENTS = {
  x: 4,
  y: 1.5,
  z: 0.4,
} as const;

function normalizeDirection(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
) {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const z = to.z - from.z;
  const length = Math.hypot(x, y, z);

  if (length <= 1e-9) {
    throw new Error("Course route anchors must not occupy the same position");
  }

  return { x: x / length, y: y / length, z: z / length };
}

/** PlayCanvas's Euler convention (degrees), without the engine. */
export function quaternionFromEulerAngles(rotation: {
  x: number;
  y: number;
  z: number;
}) {
  const halfToRadians = Math.PI / 360;
  const ex = rotation.x * halfToRadians;
  const ey = rotation.y * halfToRadians;
  const ez = rotation.z * halfToRadians;
  const sx = Math.sin(ex);
  const cx = Math.cos(ex);
  const sy = Math.sin(ey);
  const cy = Math.cos(ey);
  const sz = Math.sin(ez);
  const cz = Math.cos(ez);
  return {
    w: cx * cy * cz + sx * sy * sz,
    x: sx * cy * cz - cx * sy * sz,
    y: cx * sy * cz + sx * cy * sz,
    z: cx * cy * sz - sx * sy * cz,
  };
}

function rotateByQuaternion(
  quaternion: { w: number; x: number; y: number; z: number },
  vector: { x: number; y: number; z: number },
) {
  const tx = 2 * (quaternion.y * vector.z - quaternion.z * vector.y);
  const ty = 2 * (quaternion.z * vector.x - quaternion.x * vector.z);
  const tz = 2 * (quaternion.x * vector.y - quaternion.y * vector.x);

  return {
    x:
      vector.x +
      quaternion.w * tx +
      (quaternion.y * tz - quaternion.z * ty),
    y:
      vector.y +
      quaternion.w * ty +
      (quaternion.z * tx - quaternion.x * tz),
    z:
      vector.z +
      quaternion.w * tz +
      (quaternion.x * ty - quaternion.y * tx),
  };
}

function cleanDirectionComponent(value: number) {
  if (Math.abs(value) <= 1e-12) {
    return 0;
  }

  if (Math.abs(Math.abs(value) - 1) <= 1e-12) {
    return Math.sign(value);
  }

  return value;
}

export function rotateByEulerAngles(
  rotation: { x: number; y: number; z: number },
  vector: { x: number; y: number; z: number },
) {
  return rotateByQuaternion(quaternionFromEulerAngles(rotation), vector);
}

export function rotateCourseDirection(
  direction: { x: number; y: number; z: number },
  previousRotation: { x: number; y: number; z: number },
  nextRotation: { x: number; y: number; z: number },
) {
  const previousQuaternion = quaternionFromEulerAngles(previousRotation);
  const localDirection = rotateByQuaternion(
    {
      w: previousQuaternion.w,
      x: -previousQuaternion.x,
      y: -previousQuaternion.y,
      z: -previousQuaternion.z,
    },
    direction,
  );
  const nextDirection = rotateByEulerAngles(nextRotation, localDirection);

  return {
    x: cleanDirectionComponent(nextDirection.x),
    y: cleanDirectionComponent(nextDirection.y),
    z: cleanDirectionComponent(nextDirection.z),
  };
}

function alignCheckpointForwardToGate(
  checkpoint: {
    rotation: { x: number; y: number; z: number };
  },
  directionHint: { x: number; y: number; z: number },
) {
  const localAxes = [
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 1 },
  ];
  const selected = localAxes
    .map((axis) => {
      const worldAxis = rotateByEulerAngles(checkpoint.rotation, axis);
      const alignment =
        worldAxis.x * directionHint.x +
        worldAxis.y * directionHint.y +
        worldAxis.z * directionHint.z;
      return { alignment, worldAxis };
    })
    .sort(
      (left, right) =>
        Math.abs(right.alignment) - Math.abs(left.alignment),
    )[0]!;

  const sign = selected.alignment < 0 ? -1 : 1;

  return {
    x: cleanDirectionComponent(selected.worldAxis.x * sign),
    y: cleanDirectionComponent(selected.worldAxis.y * sign),
    z: cleanDirectionComponent(selected.worldAxis.z * sign),
  };
}

function yawForDirection(direction: { x: number; z: number }) {
  if (Math.hypot(direction.x, direction.z) <= 1e-9) {
    throw new Error("Course recovery direction must have a horizontal component");
  }

  return (Math.atan2(-direction.x, -direction.z) * 180) / Math.PI;
}

export function migrateCourseDocumentV1(input: unknown): CourseDocument {
  const document = courseDocumentV1Schema.parse(input);
  const startGateCenter = {
    x: document.start.position.x,
    y: document.start.position.y + DEFAULT_START_GATE_HALF_EXTENTS.y,
    z: document.start.position.z,
  };

  return parseCourseDocument({
    ...document,
    checkpoints: document.checkpoints.map((checkpoint, index) => {
      const previousPosition =
        index === 0
          ? startGateCenter
          : document.checkpoints[index - 1].position;
      const nextPosition =
        index === document.checkpoints.length - 1
          ? startGateCenter
          : document.checkpoints[index + 1].position;
      const departureDirection = normalizeDirection(
        checkpoint.position,
        nextPosition,
      );
      const routeDirection =
        document.checkpoints.length === 1
          ? normalizeDirection(startGateCenter, checkpoint.position)
          : normalizeDirection(previousPosition, nextPosition);

      return {
        ...checkpoint,
        forward: alignCheckpointForwardToGate(checkpoint, routeDirection),
        recovery: {
          position: {
            x: checkpoint.position.x,
            y: checkpoint.position.y - checkpoint.halfExtents.y,
            z: checkpoint.position.z,
          },
          rotation: {
            x: 0,
            y: yawForDirection(departureDirection),
            z: 0,
          },
        },
      };
    }),
    schemaVersion: 2,
    start: {
      ...document.start,
      gateHalfExtents: { ...DEFAULT_START_GATE_HALF_EXTENTS },
    },
  });
}

function hasSchemaVersion(input: unknown, version: number) {
  return (
    Boolean(input) &&
    typeof input === "object" &&
    "schemaVersion" in (input as object) &&
    (input as { schemaVersion: unknown }).schemaVersion === version
  );
}

function alignCheckpoints<
  T extends {
    forward: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number };
  },
>(checkpoints: T[]) {
  return checkpoints.map((checkpoint) => ({
    ...checkpoint,
    forward: alignCheckpointForwardToGate(checkpoint, checkpoint.forward),
  }));
}

function parseCourseDocumentV3(input: unknown): CourseDocumentV3 {
  const isVersionTwo = hasSchemaVersion(input, 2);
  const document = isVersionTwo
    ? courseDocumentV2Schema.parse(input)
    : courseDocumentV3Schema.parse(input);

  return courseDocumentV3Schema.parse({
    ...document,
    schemaVersion: 3,
    start: isVersionTwo ? { ...document.start, spawnDistance: 0 } : document.start,
    objects: isVersionTwo
      ? document.objects.map((object) => ({
          ...object,
          collision: object.collision
            ? {
                ...object.collision,
                surfaceMaterial: { id: "surface.standard-course", version: 1 },
              }
            : null,
        }))
      : document.objects,
    checkpoints: alignCheckpoints(document.checkpoints),
  });
}

const roundHundredth = (value: number) => Math.round(value * 100) / 100 || 0;

/**
 * Places a pre-enclosure course at the middle of the first valley, turned
 * and timed so the habitat sun shines from its old key light's direction.
 * It uses the evening side, the sun's image toward the anti-sun cap, whose
 * light reaches the middle of the habitat for elevations above about 27°
 * (see `getEnclosureFrame`). Other lights and ambient color are dropped.
 */
function upgradeCourseDocumentV3({
  lighting,
  ...document
}: CourseDocumentV3): CourseDocumentV4 {
  const keyLight = lighting.directionalLights[0]!;
  const lightDirection = rotateByEulerAngles(keyLight.rotation, {
    x: 0,
    y: -1,
    z: 0,
  });
  const elevation =
    (Math.asin(Math.max(-1, Math.min(1, -lightDirection.y))) * 180) / Math.PI;
  const horizontal = Math.hypot(lightDirection.x, lightDirection.z);

  return {
    ...document,
    enclosure: {
      ...ISLAND_THREE_ENCLOSURE,
      mirrorAngle: Math.min(
        LEGACY_MIRROR_ANGLE_MAX,
        Math.max(45, roundHundredth(90 - elevation / 2)),
      ),
      placement: {
        axial: 0,
        azimuth: 0,
        // The rays run toward the sunward cap.
        heading:
          horizontal > 1e-9
            ? roundHundredth(
                (Math.atan2(-lightDirection.x, -lightDirection.z) * 180) /
                  Math.PI,
              )
            : 0,
        height: 0,
      },
    },
    schemaVersion: 4,
  };
}

export function parseCourseDocument(input: unknown): CourseDocument {
  if (hasSchemaVersion(input, 1)) {
    return migrateCourseDocumentV1(input);
  }

  if (hasSchemaVersion(input, 2) || hasSchemaVersion(input, 3)) {
    return parseCourseDocument(
      upgradeCourseDocumentV3(parseCourseDocumentV3(input)),
    );
  }

  if (hasSchemaVersion(input, 4)) {
    return parseCourseDocument({
      ...courseDocumentV4Schema.parse(input),
      schemaVersion: 5,
    });
  }

  // Versions five and six upgrade unchanged.
  if (hasSchemaVersion(input, 5)) {
    return parseCourseDocument({
      ...courseDocumentV5Schema.parse(input),
      schemaVersion: 6,
    });
  }

  if (hasSchemaVersion(input, 6)) {
    return parseCourseDocument({
      ...courseDocumentV6Schema.parse(input),
      schemaVersion: 7,
    });
  }

  // Versions seven and eight upgrade unchanged to the current schema.
  if (hasSchemaVersion(input, 7)) {
    return parseCourseDocument({
      ...courseDocumentV7Schema.parse(input),
      schemaVersion: 8,
    });
  }

  // Versions eight and nine upgrade unchanged.
  if (hasSchemaVersion(input, 8)) {
    return parseCourseDocument({ ...courseDocumentV8Schema.parse(input), schemaVersion: 9 });
  }

  if (hasSchemaVersion(input, 9)) {
    return parseCourseDocument({ ...courseDocumentV9Schema.parse(input), schemaVersion: 10 });
  }

  // Version ten upgrades to eleven, and eleven to twelve, unchanged.
  if (hasSchemaVersion(input, 10)) {
    return parseCourseDocument({ ...courseDocumentV10Schema.parse(input), schemaVersion: 11 });
  }

  if (hasSchemaVersion(input, 11)) {
    return parseCourseDocument({ ...courseDocumentV11Schema.parse(input), schemaVersion: 12 });
  }

  if (hasSchemaVersion(input, 12)) {
    return parseCourseDocument({
      ...courseDocumentV12Schema.parse(input),
      schemaVersion: 13,
    });
  }

  // Version thirteen upgrades unchanged, and fourteen and fifteen too.
  if (hasSchemaVersion(input, 13)) {
    return parseCourseDocument({
      ...courseDocumentV13Schema.parse(input),
      schemaVersion: 14,
    });
  }

  if (hasSchemaVersion(input, 14)) {
    return parseCourseDocument({
      ...courseDocumentV14Schema.parse(input),
      schemaVersion: 15,
    });
  }

  if (hasSchemaVersion(input, 15)) {
    return parseCourseDocument({
      ...courseDocumentV15Schema.parse(input),
      schemaVersion: 16,
    });
  }

  const document = courseDocumentSchema.parse(input);
  const checkpoints = alignCheckpoints(document.checkpoints);
  // Aligned checkpoints are validated again, unless aligning changed none.
  return JSON.stringify(checkpoints) === JSON.stringify(document.checkpoints)
    ? document
    : courseDocumentSchema.parse({ ...document, checkpoints });
}

/** The kart spawn: behind the start gate (local +z) by the authored distance. */
export function getCourseStartTransform(document: CourseDocument) {
  const { position, rotation, spawnDistance } = document.start;
  const back = rotateByEulerAngles(rotation, { x: 0, y: 0, z: spawnDistance });
  return {
    position: {
      x: position.x + back.x,
      y: position.y + back.y,
      z: position.z + back.z,
    },
    rotation: { ...rotation },
  };
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonValue);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([leftKey], [rightKey]) =>
          leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0,
        )
        .map(([key, childValue]) => [key, sortJsonValue(childValue)]),
    );
  }

  return value;
}

export function serializeCourseDocument(input: unknown) {
  return `${JSON.stringify(sortJsonValue(parseCourseDocument(input)), null, 2)}\n`;
}

export const ROUGH_COURSE_DOCUMENT = parseCourseDocument(
  roughCourseDocumentJson,
);

export const FALLS_VIEW_PARK_DOCUMENT = parseCourseDocument(
  fallsViewParkDocumentJson,
);

export const LONGERON_CROSSING_DOCUMENT = parseCourseDocument(
  longeronCrossingDocumentJson,
);

/** Validated source seeds, used when no publication is available. */
export const BUNDLED_COURSE_DOCUMENTS: Record<OfficialCourseId, CourseDocument> =
  {
    "falls-view-park": FALLS_VIEW_PARK_DOCUMENT,
    "longeron-crossing": LONGERON_CROSSING_DOCUMENT,
    "rough-course": ROUGH_COURSE_DOCUMENT,
  };

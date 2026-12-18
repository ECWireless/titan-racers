import type { CourseDocument, CourseVisualMaterial } from "./course-document";

export const COURSE_ASPHALT_COLOR = [0.34, 0.37, 0.39] as const;
export const COURSE_TURF_COLOR = "#65735a";
// Uncut lawn: darker and denser than the clipped turf.
export const COURSE_LAWN_COLOR = "#56644b";
// Cut blades are not shaded by their neighbours, so clippings take each
// grass colour without its scan's baked occlusion (about 85%).
export const COURSE_TURF_CLIPPING_COLOR = "#6d7c61";
export const COURSE_LAWN_CLIPPING_COLOR = "#5d6c51";
// Play sand, lying in a sandpit or thrown from it by a wheel.
export const COURSE_SAND_SPRAY_COLOR = "#b5a384";
export const COURSE_BASE_GROUND_OBJECT_ID = "ground";
export const COURSE_EDITOR_CAMERA_NEAR_CLIP = 0.5;

// Surfaces and markings are drawn at their shared collision top, so coplanar
// layers are ordered by depth bias instead of height. Each layer draws over
// the ones before it; the base ground has no bias and draws under them all.
// Verge turf edges the asphalt from beneath; infield turf and lawn draw over it.
// Tire marks lie on the road, its paint, and grass; the kart's contact shadow
// lies on top of every course layer.
const COURSE_SURFACE_LAYERS = [
  "verge",
  "asphalt",
  "ground",
  "lawn",
  "line",
  "tireMark",
  "contactShadow",
] as const;
const COURSE_SURFACE_OVERLAY_MAX_THICKNESS = 0.01;
const COURSE_SURFACE_LAYER_DEPTH_BIAS_STEP = -1;
// The slope term pulls a layer toward the camera by `step × layer` pixels'
// worth of its own depth change, which on ground seen low and far is metres.
// Any solid shallower than about `step × layer × distance / focal length` in
// front of it, such as a ramp's thin toe or low side, is drawn over. A
// quarter pixel a layer still outruns the rasterizer's sub-pixel error
// between coplanar layers.
const COURSE_SURFACE_LAYER_SLOPE_DEPTH_BIAS_STEP = -0.25;

export type CourseSurfaceLayer = (typeof COURSE_SURFACE_LAYERS)[number];

export function getCourseSurfaceLayerDepthBias(layer: CourseSurfaceLayer) {
  return (
    (COURSE_SURFACE_LAYERS.indexOf(layer) + 1) *
    COURSE_SURFACE_LAYER_DEPTH_BIAS_STEP
  );
}

export function getCourseSurfaceLayerSlopeDepthBias(
  layer: CourseSurfaceLayer,
) {
  return (
    (COURSE_SURFACE_LAYERS.indexOf(layer) + 1) *
    COURSE_SURFACE_LAYER_SLOPE_DEPTH_BIAS_STEP
  );
}

/**
 * A village's own grass lies a few millimetres below its paving
 * (COURSE_VILLAGE_GRASS_SINK) and is drawn one layer's step beneath the base
 * ground as well, so the paving draws over it from any distance and angle.
 */
export const COURSE_VILLAGE_GRASS_DEPTH_BIAS = -COURSE_SURFACE_LAYER_DEPTH_BIAS_STEP;
export const COURSE_VILLAGE_GRASS_SLOPE_DEPTH_BIAS = -COURSE_SURFACE_LAYER_SLOPE_DEPTH_BIAS_STEP;

function getCourseSurfaceLayer(
  material: CourseVisualMaterial,
  objectId: string,
): CourseSurfaceLayer | null {
  if (material === "asphalt" || material === "verge") return material;
  // Paving edges the road from beneath, as verge turf does; a playground's
  // earth lies level with its paving, and a floor's tiles as paving does.
  if (material === "concrete" || material === "earth" || material === "clayTile") return "verge";
  // Soil spread in a thin layer, such as a bed's top, lies on the earth.
  if (material === "mulch") return "ground";
  if (material === "ground" || material === "lawn") {
    return isCourseBaseGround(material, objectId) ? null : material;
  }
  return material === "line" || material === "hazard" ? "line" : null;
}

// A thin, level layer only ever shows its top face. Drawing just that face
// keeps the slope-scaled layer bias from pulling its hidden side faces through
// the layers above it as dark seams. Arcs, which have no scale, never do.
export function drawsCourseTopFaceOnly(object: {
  id: string;
  transform: { rotation: { x: number; z: number } };
  visual: { material: CourseVisualMaterial; scale?: { y: number } };
}) {
  return (
    getCourseSurfaceLayer(object.visual.material, object.id) !== null &&
    object.visual.scale !== undefined &&
    object.visual.scale.y <= COURSE_SURFACE_OVERLAY_MAX_THICKNESS &&
    object.transform.rotation.x === 0 &&
    object.transform.rotation.z === 0
  );
}

/**
 * Whether a village's ground slab draws only its top face: a level surface
 * outdoors whose top is the ground. A village's ground is laid in slabs
 * side by side, and their hidden sides, drawn, show along every joint as a
 * dotted line, through whatever is laid over them.
 */
export function drawsCourseGroundTopOnly(
  object: {
    category: string;
    indoors?: true;
    transform: { position: { y: number }; rotation: { x: number; z: number } };
    visual: { bevel?: number; scale?: { y: number }; shape: string };
  },
  village: boolean,
) {
  return (
    village &&
    object.category === "surface" &&
    object.visual.shape === "box" &&
    object.visual.scale !== undefined &&
    Math.abs(object.transform.position.y + object.visual.scale.y / 2) <= 0.001 &&
    !object.visual.bevel &&
    !object.indoors &&
    object.transform.rotation.x === 0 &&
    object.transform.rotation.z === 0
  );
}

/** The side of a precast paving flag, in meters. */
export const COURSE_FLAG_SIZE = 0.6;

/**
 * Whether a village's paved ground draws as precast flags: a level, plain
 * concrete box outdoors that stands on the ground or in it, solid or a thin
 * layer. A park's concrete, a floor raised inside a building, and tilted,
 * bevelled, lettered, or kit pieces keep the plain finish.
 */
export function drawsCourseFlags(
  object: {
    indoors?: true;
    kit?: string;
    poster?: unknown;
    sign?: unknown;
    transform: { position: { y: number }; rotation: { x: number; z: number } };
    visual: { bevel?: number; material: CourseVisualMaterial; scale?: { y: number }; shape: string };
  },
  village: boolean,
) {
  return (
    village &&
    object.visual.material === "concrete" &&
    object.visual.shape === "box" &&
    object.visual.scale !== undefined &&
    object.transform.position.y - object.visual.scale.y / 2 <= 0.001 &&
    !object.visual.bevel &&
    !object.indoors &&
    object.kit === undefined &&
    object.sign === undefined &&
    object.poster === undefined &&
    object.transform.rotation.x === 0 &&
    object.transform.rotation.z === 0
  );
}

/**
 * Whether grass draws with no layer bias: the base ground beneath every
 * layer, and solid earthworks such as a berm. The bias only orders thin
 * coplanar layers; on a large slope seen edge-on it would pull the earth
 * through the walls in front of it.
 */
export function drawsCourseGrassUnlayered(object: {
  id: string;
  transform: { rotation: { x: number; z: number } };
  visual: { material: CourseVisualMaterial; scale?: { y: number } };
}) {
  const { material } = object.visual;
  return (
    isCourseBaseGround(material, object.id) ||
    ((material === "ground" || material === "lawn" || material === "verge") &&
      !drawsCourseTopFaceOnly(object))
  );
}

/**
 * Whether asphalt draws with no layer bias: a solid deck, such as a levee's
 * road or a ramp, rather than a thin layer on the ground. As with earthworks,
 * the bias would pull its side faces through the walls beside it.
 */
export function drawsCourseAsphaltUnlayered(object: {
  id: string;
  transform: { rotation: { x: number; z: number } };
  visual: { material: CourseVisualMaterial; scale?: { y: number } };
}) {
  return (
    object.visual.material === "asphalt" && !drawsCourseTopFaceOnly(object)
  );
}

export function isCourseBaseGround(
  material: CourseVisualMaterial,
  objectId: string,
) {
  return (
    (material === "ground" || material === "lawn") &&
    objectId === COURSE_BASE_GROUND_OBJECT_ID
  );
}

/**
 * Where feet have worn a course's pavers paler: down the middle of its
 * longest paved path, a drivable brick box turned square to the axes and at
 * least three times as long as it is wide, for its whole length. A course
 * with no such path has no worn line.
 */
export type CourseBrickWear = {
  /** The line's middle across the path (z for a path along x, else x). */
  across: number;
  alongZ: boolean;
  from: number;
  to: number;
};
export function getCourseBrickWear(document: CourseDocument): CourseBrickWear | null {
  let best: { line: CourseBrickWear; length: number } | null = null;
  for (const object of document.objects) {
    const visual = object.visual;
    if (!visual || visual.material !== "brick" || visual.shape !== "box") continue;
    if (object.collision?.role !== "drivable-surface") continue;
    const { rotation, position } = object.transform;
    if (Math.abs(rotation.x) + Math.abs(rotation.y) + Math.abs(rotation.z) > 1e-6) continue;
    const { x: width, z: depth } = visual.scale;
    const length = Math.max(width, depth);
    if (length < 3 * Math.min(width, depth) || (best && best.length >= length)) continue;
    const alongZ = depth > width;
    const middle = alongZ ? position.z : position.x;
    best = {
      length,
      line: {
        across: alongZ ? position.x : position.z,
        alongZ,
        from: middle - length / 2,
        to: middle + length / 2,
      },
    };
  }
  return best?.line ?? null;
}

import * as pc from "playcanvas";

import {
  addStructures,
  createBoxMesh,
  createInstanceBuffer,
  createBillboardMesh,
  createWaterfallMesh,
  frameShade,
  getBlankTreeCells,
  growBuildingInstances,
  growCourseTrees,
  MeshBuilder,
  steps,
} from "./enclosure-structures";
import {
  CYLINDER_GLSL,
  glslFloat,
  glslVec3,
  HABITAT_COURSE_GLSL,
  HABITAT_LAND_GLSL,
  HABITAT_MIRROR_GLSL,
  HABITAT_PARKLAND_GLSL,
  HABITAT_PATTERN_GLSL,
  SHADE_WANDER_GLSL,
  SHADELESS_PARKLAND_GLSL,
  setShadeless,
} from "./habitat-glsl";
import {
  PARK,
  RENDER_ALBEDO,
  roadAcross,
} from "./habitat-land";
import {
  AEROSOL_EXTINCTION,
  type HabitatLight,
  RAYLEIGH_EXTINCTION,
} from "./habitat-light";
import {
  getEnclosureFrame,
  NEUTRAL_WHITE,
  sceneLux,
} from "./island-three";
import { getVillageLane } from "./village-orchard";
import { type CourseSite, getOtherCourseSite, getValleyPlace } from "./course-sites";
import {
  CONIFER_SPECIES,
  TREE_CROWN_SHADE,
  TREE_FOOT,
  TREE_SPECIES,
  TREE_VIEWS,
} from "./tree-billboards";
import { loadTreeImages, type TreeImages } from "./tree-images";
import { createDistantLights } from "./distant-lights";
import { createVillageHouses, getVillageByDay, growVillageGround, VILLAGE_PAINT_SIZE } from "./village-from-afar";
import { getCourseLand, getCourseReliefGrid } from "./course-hill";
import { ORCHARD_GLSL } from "./orchard-glsl";
import type { KeepTexture } from "../course/course-textures";
import { named, type Steps } from "../runtime/frame-jobs";
import { hasRiverRoad, RIVER_ROAD_CANOPY, RIVER_SHORE_GLSL, RIVER_SHORE_NEAR } from "../course/course-river-road-plan";
import { BACK_ROAD, BACK_ROAD_HALT } from "../course/course-back-road";

// The falls are floodlit at dusk like a landmark, to about this many lux.
const FALLS_FLOODLIGHT_LUX = 300;

// Island Three draws in its own pass, before the course, so the course keeps
// its own depth range and draws on top. Within the pass, everything inside
// the shell tests depth: the course valley's relief, the frames and
// structures, and the trees and buildings. The rest of the shell (the other
// floors, caps, and window glass) is convex around the camera, so every pixel
// sees exactly one shell surface; it draws last with its depth pinned to the
// far plane, behind everything inside it.
const NEAR_CLIP = 1;
const FAR_CLIP = 80_000;
// Clip-space depth of the far-pinned shell: behind anything inside it, all
// within about 33 km (0.99996 at most), yet far enough from 1 that GPUs'
// rounding and 24-bit depth buffers never clip it or flicker.
const SHELL_DEPTH = 0.99999;
const AXIAL_SEGMENTS = 4;
const FLOOR_SEGMENT_DEGREES = 0.5;
const WINDOW_SEGMENT_DEGREES = 2;
const CAP_RING_COUNT = 6;
const RING_FRAME_SPACING = 1_000;
const RING_SEGMENT_DEGREES = 5;
const LONGERON_SPACING_DEGREES = 10;
// Frames are sized to read from kilometres away, not to the sources' panes.
const FRAME = { depth: 40, width: 30 };
// Frame steel's grey: a channel's sides, and its face toward the habitat.
const FRAME_SHADE = { inner: 90, side: 65 };
const SILL = { depth: 60, width: 60 };

type Vector3 = { x: number; y: number; z: number };

// The shell, glass, and frames. The course valley's relief vertices rise by
// the land's height; the convex rest of the shell, and the glass, pin to the
// far plane.
const SHELL_VS = /* glsl */ `
attribute vec3 vertex_position;
uniform mat4 matrix_model;
uniform mat4 matrix_viewProjection;
varying vec3 vWorld;
#ifdef STRUCTURE
attribute vec4 vertex_color;
attribute vec3 vertex_normal;
varying vec3 vColor;
varying float vKind;
varying vec3 vNormal;
#endif
#ifdef RELIEF
attribute float vertex_relief;
#ifdef ROAD_RELIEF
varying float vRelief;
#endif
${CYLINDER_GLSL}
${HABITAT_PATTERN_GLSL}
${HABITAT_LAND_GLSL}
${HABITAT_COURSE_GLSL}
#endif
void main(void) {
  vec4 world = matrix_model * vec4(vertex_position, 1.0);
#ifdef RELIEF
  if (vertex_relief > 0.5) {
    vec3 c = cylinderCoordinates(world.xyz);
    float valley = floor(c.y / VALLEY_SPACING + 0.5);
    float seed = mod(valley, 3.0) + 1.0;
    vec2 q = vec2(c.x, radians(c.y - valley * VALLEY_SPACING) * RADIUS);
    float height = landRelief(landAt(q, seed), q, seed, coursesKeep(c.x, c.y), canopyKeep(c.x, c.y)).x;
    world.xyz -= outwardAt(c.y) * height;
  }
#endif
  vWorld = world.xyz;
#ifdef ROAD_RELIEF
  vRelief = vertex_relief;
#endif
#ifdef STRUCTURE
  vColor = vertex_color.rgb;
  vKind = vertex_color.a;
  vNormal = vertex_normal;
#endif
  gl_Position = matrix_viewProjection * world;
#ifdef RELIEF
  if (vertex_relief < 0.5) gl_Position.z = gl_Position.w * SHELL_DEPTH;
#endif
#ifdef FAR
  gl_Position.z = gl_Position.w * SHELL_DEPTH;
#endif
}
`;

// Buildings, instanced in the course valley and standing on its hills: per
// instance, (axial, across, height, seed) and a shape.
const INSTANCED_VS = /* glsl */ `
attribute vec4 vertex_position;
attribute vec3 vertex_normal;
attribute vec4 aPlace;
attribute vec4 aShape;
uniform mat4 matrix_viewProjection;
// The valley's centre azimuth and land seed.
uniform vec2 uValley;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vAlbedo;
${CYLINDER_GLSL}
${HABITAT_PATTERN_GLSL}
${HABITAT_LAND_GLSL}
${HABITAT_COURSE_GLSL}
const vec3 RENDER = ${glslVec3(RENDER_ALBEDO)};

void main(void) {
  vec2 q = aPlace.xy;
  float azimuth = uValley.x + degrees(q.y / RADIUS);
  vec3 outward = outwardAt(azimuth);
  vec3 up = -outward;
  vec3 across = cross(up, uSunward);
  float ground = hillHeight(q, uValley.y, coursesKeep(q.x, azimuth));
  vec3 base = uAxisMid + uSunward * q.x + outward * (RADIUS - ground);
  float height = aPlace.z;
  // Walls and a flat roof on the building's lot.
  vec3 local = vec3(vertex_position.x * aShape.x, mix(-3.0, height, vertex_position.y),
    vertex_position.z * aShape.y);
  float roof = aShape.z;
  vAlbedo = vertex_position.w > 2.5 ? (roof < 0.5 ? TILE : roof < 1.5 ? PALE : SLATE)
    : RENDER * aShape.w;
  vec3 world = base + uSunward * local.x + up * local.y + across * local.z;
  vWorld = world;
  vNormal = uSunward * vertex_normal.x + up * vertex_normal.y + across * vertex_normal.z;
  gl_Position = matrix_viewProjection * vec4(world, 1.0);
}
`;

// Distant lights (see createDistantLights): per instance, (axial, across,
// height above the ground, candela) and (linear colour, valley index), on
// the hills in the course valley. Each is a disc facing the camera at least
// a pixel wide that spreads its light, so a far lamp keeps its total light.
const LIGHTS_VS = /* glsl */ `
attribute vec4 vertex_position;
attribute vec4 aPlace;
attribute vec4 aShape;
uniform mat4 matrix_viewProjection;
uniform vec3 view_position;
uniform vec2 uValley;
// Radians per pixel at the view's centre.
uniform float uPixelAngle;
varying vec3 vWorld;
varying vec2 vCorner;
varying vec4 vLight;
${CYLINDER_GLSL}
${HABITAT_PATTERN_GLSL}
${HABITAT_LAND_GLSL}
${HABITAT_COURSE_GLSL}
const float LAMP_RADIUS = 0.3;

void main(void) {
  vec2 q = aPlace.xy;
  float centre = aShape.w * VALLEY_SPACING;
  float azimuth = centre + degrees(q.y / RADIUS);
  vec3 outward = outwardAt(azimuth);
  // Only the course valley's land rises in geometry.
  float ground = abs(mod(centre - uValley.x + 180.0, 360.0) - 180.0) < 0.5
    ? hillHeight(q, uValley.y, coursesKeep(q.x, azimuth))
    : 0.0;
  vec3 at = uAxisMid + uSunward * q.x + outward * (RADIUS - ground - aPlace.z);
  vec3 facing = normalize(view_position - at);
  vec3 right = normalize(cross(facing, abs(facing.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 up = cross(right, facing);
  float size = max(LAMP_RADIUS, distance(view_position, at) * uPixelAngle);
  // A lamp stands in front of the steel it hangs on.
  at += facing * max(4.0, size);
  vCorner = vec2(vertex_position.x, vertex_position.y * 2.0 - 1.0);
  vWorld = at + (right * vCorner.x + up * vCorner.y) * size;
  // The disc's (1 - rho^2)^2 profile covers pi size^2 / 3.
  vLight = vec4(aShape.rgb, aPlace.w / (1.0471976 * size * size));
  gl_Position = matrix_viewProjection * vec4(vWorld, 1.0);
}
`;

const LIGHTS_PS = /* glsl */ `
varying vec2 vCorner;
varying vec4 vLight;

void main(void) {
  float rho2 = dot(vCorner, vCorner);
  if (rho2 >= 1.0) discard;
  vec3 transmit = exp(
    -(uRayleighExtinction + AEROSOL_TINT * uAerosolExtinction) * length(vWorld - view_position)
  );
  vec3 light = vLight.rgb * vLight.a * (1.0 - rho2) * (1.0 - rho2) * uCandela * transmit;
  // Added after tone mapping and gamma, which slightly brightens faint
  // edges over a lit background; there is no linear target to add in.
  gl_FragColor = finish(light);
}
`;

// Trees, instanced in the course valley as billboards of baked species
// that turn about their own up to face the camera: per instance, (axial,
// across, height, seed) and (billboard side, species, its foot's rise above
// the hills, shade).
const TREE_VS = /* glsl */ `
attribute vec4 vertex_position;
attribute vec4 aPlace;
attribute vec4 aShape;
uniform mat4 matrix_viewProjection;
uniform vec3 view_position;
// The valley's centre azimuth and land seed.
uniform vec2 uValley;
varying vec3 vWorld;
varying vec4 vUv;
varying float vBlend;
varying vec3 vRight;
varying vec3 vUp;
varying vec3 vFacing;
varying vec2 vTree;
${CYLINDER_GLSL}
${HABITAT_PATTERN_GLSL}
${HABITAT_LAND_GLSL}
${HABITAT_COURSE_GLSL}
const float VIEWS = ${glslFloat(TREE_VIEWS)};
const float SPECIES = ${glslFloat(TREE_SPECIES.length)};
const float CONIFER = ${glslFloat(CONIFER_SPECIES)};
const float FOOT = ${glslFloat(TREE_FOOT)};

void main(void) {
  vec2 q = aPlace.xy;
  float azimuth = uValley.x + degrees(q.y / RADIUS);
  vec3 outward = outwardAt(azimuth);
  vec3 up = -outward;
  vec3 across = cross(up, uSunward);
  float ground = hillHeight(q, uValley.y, coursesKeep(q.x, azimuth));
  vec3 base = uAxisMid + uSunward * q.x + outward * (RADIUS - ground);
  vec3 toEye = view_position - base;
  vec3 level = toEye - up * dot(toEye, up);
  vec3 facing = dot(level, level) > 1e-6 ? normalize(level) : across;
  vec3 right = cross(up, facing);
  // The baked view is a square a little wider than the tree's span; the
  // billboard keeps only the tree's height of it, sunk half a metre so the
  // trunk meets sloping ground: the hills', or a back road's own where it
  // stands on that (its rise).
  float height = aPlace.z;
  float side = aShape.x;
  float tall = min(side, 1.04 * height);
  vec3 world = base + right * (vertex_position.x * 0.5 * side)
    + up * (vertex_position.y * tall - 0.5 + aShape.z);
  // The direction to the camera in the tree's own frame, turned by its
  // seed, picks the two nearest of its baked views.
  float yaw = aPlace.w * 6.2831853;
  vec3 front = cos(yaw) * uSunward + sin(yaw) * across;
  float view = mod(atan(dot(facing, cross(up, front)), dot(facing, front)) / 6.2831853 * VIEWS, VIEWS);
  float first = floor(view);
  vBlend = view - first;
  // Atlas rows run down the image, species by species, each tree's foot
  // raised above the bottom of its cell.
  vec2 inCell = vec2(0.5 + 0.5 * vertex_position.x,
    1.0 - FOOT - vertex_position.y * tall / side);
  float row = aShape.y;
  vUv = vec4(
    (vec2(first, row) + inCell) / vec2(VIEWS, SPECIES),
    (vec2(mod(first + 1.0, VIEWS), row) + inCell) / vec2(VIEWS, SPECIES)
  );
  vRight = right;
  vUp = up;
  vFacing = facing;
  // x: the crown's shade on its leaves, with firs, which bake pale,
  // darkened toward the woods' needles. y: how high up the tree, for the
  // light deep in a crown.
  vTree = vec2(${glslFloat(TREE_CROWN_SHADE)} * aShape.w * (abs(row - CONIFER) < 0.5 ? 0.7 : 1.0),
    min(vertex_position.y * tall / height, 1.0));
  vWorld = world;
  gl_Position = matrix_viewProjection * vec4(world, 1.0);
}
`;

// Sunlight and half-pressure air shared by every enclosure surface.
const COMMON_PS = /* glsl */ `
#include "gammaPS"
#include "tonemappingPS"
uniform vec3 view_position;
uniform vec3 uSunDirection;
uniform vec3 uSunColor;
uniform vec3 uRayleighExtinction;
uniform float uAerosolExtinction;
varying vec3 vWorld;
${CYLINDER_GLSL}

// Moisture and dust scatter nearly evenly across colours.
const vec3 AEROSOL_TINT = vec3(0.95, 1.0, 1.05);
// Brightness of sunlit air relative to the sunlight itself, and its glow
// toward the sun's image.
uniform float uAirGlow;
uniform float uSunGlow;
// The habitat's own diffuse light on its surfaces.
uniform vec3 uFill;
// Scene radiance of one cd/m² of lamplight while the lamps are on.
uniform float uCandela;
${HABITAT_MIRROR_GLSL}

// Pixel footprint in metres, along the axis and around it.
vec2 footprint(vec3 position) {
  vec3 fromAxis = position - uAxisMid;
  float axial = dot(fromAxis, uSunward);
  return vec2(fwidth(axial), length(fwidth(fromAxis - axial * uSunward)));
}

${HABITAT_PATTERN_GLSL}
// Air glows with scattered sunlight, brightest toward the sun's image while
// the course stands in the mirror's beam.
vec3 throughAir(vec3 color, vec3 toSurface) {
  float distance = length(toSurface);
  vec3 transmit = exp(
    -(uRayleighExtinction + AEROSOL_TINT * uAerosolExtinction) * distance
  );
  float toSun = max(dot(toSurface / distance, uSunDirection), 0.0);
  vec3 airLight = uSunColor * (uAirGlow + uSunGlow * pow(toSun, 32.0));
  return color * transmit + airLight * (1.0 - transmit);
}

vec4 finish(vec3 color) {
  return vec4(gammaCorrectOutput(toneMap(color)), 1.0);
}
`;

// A village's back road, once built: where along it the relief is left to
// the road's own ground (from beyond the clearing's edge, where its band
// widens to the halt's banks, short of the river; w set once it stands), in
// the road's frame (course-back-road.ts, `band`).
const ROAD_BAND_GLSL = /* glsl */ `
uniform vec4 uRoadBand;
const float ROAD_BAND_HALF = ${glslFloat(BACK_ROAD.level + BACK_ROAD.blend)};
const vec2 ROAD_BAND_BANKS = vec2(${glslFloat(BACK_ROAD_HALT.bankT[0])}, ${glslFloat(BACK_ROAD_HALT.bankT[1])});
bool onRoadBand(vec2 offset) {
  if (uRoadBand.w < 0.5) return false;
  vec2 rel = offset - uLane.xy;
  float b = dot(uLane.xy, uLane.zw);
  float fence = -b + sqrt(max(b * b - dot(uLane.xy, uLane.xy) + LANE_FENCE * LANE_FENCE, 0.0));
  float s = dot(rel, uLane.zw) - fence;
  float t = dot(rel, vec2(-uLane.w, uLane.z));
  if (s < uRoadBand.x || s > uRoadBand.z) return false;
  return s >= uRoadBand.y ? t >= ROAD_BAND_BANKS.x && t <= ROAD_BAND_BANKS.y : abs(t) <= ROAD_BAND_HALF;
}
`;

// A park's clearing: mown lawn, ringed by a belt of trees except where
// water or the road crosses it.
const PARK_CLEARING_GLSL = /* glsl */ `
vec3 parkClearing(vec3 albedo, vec2 offset, float pixel, Land l, vec2 q, float seed) {
  float fromCentre = length(offset);
  albedo = mix(albedo, LAWN, inside(fromCentre - CLEARING_RADIUS, pixel + 40.0));
  if (fromCentre < CLEARING_RADIUS + BELT_INSET + BELT_DEPTH + pixel) {
    float open = smoothstep(12.0, 25.0, nearerWater(q, seed, l.river, l.riverHalfWidth, l.lake).x)
      * smoothstep(8.0, 14.0, abs(l.road));
    albedo = mix(albedo, FOREST, beltCover(offset, pixel) * open);
  }
  return albedo;
}
`;

type ClearingSetting = "park" | "village";

// Beside Falls View Park's river road, once it is open, the land's painted
// woods rise no canopy (RIVER_ROAD_CANOPY): over the drawn land's wide
// spacing it would stand as a smooth green hill beside the path, and as one
// behind the far bank across the river from it. The trees there are the
// road's own and the distant view's.
const RIVER_ROAD_CANOPY_GLSL = /* glsl */ `
float riverRoadCanopy(vec2 q, Land l) {
  float beyond = uClearing.x - q.x;
  float along = smoothstep(${glslFloat(RIVER_ROAD_CANOPY.along[0] - RIVER_ROAD_CANOPY.fade)}, ${glslFloat(RIVER_ROAD_CANOPY.along[0])}, beyond)
    * (1.0 - smoothstep(${glslFloat(RIVER_ROAD_CANOPY.along[1])}, ${glslFloat(RIVER_ROAD_CANOPY.along[1] + RIVER_ROAD_CANOPY.fade)}, beyond));
  float inland = abs(l.river) - l.riverHalfWidth;
  return 1.0 - along * (1.0 - smoothstep(${glslFloat(RIVER_ROAD_CANOPY.from)}, ${glslFloat(RIVER_ROAD_CANOPY.to)}, inland));
}
`;

// By day a village seen from the valley's other course has its streets,
// yards, and trees painted within its footprint (village-from-afar.ts), its
// orchard closed up about it: the
// painting's place in the village's own x and z, and those from the clearing's
// (axial, across).
const VILLAGE_PAINT_GLSL = /* glsl */ `
uniform sampler2D uVillagePaint;
uniform vec4 uVillageAxes;
uniform vec4 uVillageFootprint;
// Seen low from so far, an orchard's rows close up: this much is crowns.
const float ORCHARD_CLOSED = 0.72;
vec3 villageGround(vec3 albedo, vec2 offset, float pixel) {
  vec2 at = (vec2(dot(offset, uVillageAxes.xy), dot(offset, uVillageAxes.zw)) - uVillageFootprint.xy) / uVillageFootprint.zw;
  vec4 paint = texture2D(uVillagePaint, at);
  vec2 beyond = (abs(at - 0.5) - 0.5) * uVillageFootprint.zw;
  float outside = max(beyond.x, beyond.y);
  // Its own race stands the orchard's trees right up to the houses.
  albedo = mix(albedo, mix(ORCHARD_GRASS, ORCHARD_CROWN, ORCHARD_CLOSED),
    inside(length(offset) - ORCHARD_OUTER, pixel) * (1.0 - inside(outside - 6.0, pixel)));
  return mix(albedo, paint.rgb, paint.a * inside(outside, pixel));
}
`;

/** Replaces `from` in a shader's text, which must hold it. */
function swapText(text: string, from: string, to: string) {
  if (!text.includes(from)) throw new Error("The river road's land no longer matches the land's shader text");
  return text.replace(from, () => to);
}

/** The shell's vertex source: the land's, or that of Falls View Park with its river road (RIVER_ROAD_CANOPY). */
export function getEnclosureShellVS(riverRoad = false) {
  if (!riverRoad) return SHELL_VS;
  return swapText(
    swapText(SHELL_VS, `${HABITAT_COURSE_GLSL}\n`, `${HABITAT_COURSE_GLSL}\n${RIVER_ROAD_CANOPY_GLSL}\n`),
    "float height = landRelief(landAt(q, seed), q, seed, coursesKeep(c.x, c.y), canopyKeep(c.x, c.y)).x;",
    "Land l = landAt(q, seed);\n    float height = landRelief(l, q, seed, coursesKeep(c.x, c.y), canopyKeep(c.x, c.y) * riverRoadCanopy(q, l)).x;",
  );
}

/**
 * The shell's fragment source, carrying only what its course and the other
 * course of its valley need: the course's own clearing (a park's lawn and
 * belt, or a village's orchard and lane), and the other's clearing, painted
 * as its own race paints it, where the land's lamps stop as they do at the
 * course's own. Without another course it paints no other clearing. With
 * its `riverRoad` open, a park's paints no canopy beside it and, as a
 * village's, each single tree's shade only where its tree stands. With
 * `paintsVillage`, the village it sees has its streets (VILLAGE_PAINT_GLSL).
 */
export function getEnclosureShellPS(own: ClearingSetting, other: ClearingSetting | null, riverRoad = false, paintsVillage = false) {
  const uses = (setting: ClearingSetting) => own === setting || other === setting;
  const clearing = (setting: ClearingSetting, offset: string, lane: string) =>
    setting === "park"
      ? `    albedo = parkClearing(albedo, ${offset}, pixel, l, q, seed);\n`
      : `    albedo = orchard(albedo, ${offset}, pixel, l.road, ${lane}, ${lane}Road);\n`;
  // A village's land, or a park's with a road, paints no shade where its back road leaves no tree.
  const roaded = own === "village" || riverRoad;
  const painted = roaded ? HABITAT_LAND_GLSL.replace(HABITAT_PARKLAND_GLSL, SHADELESS_PARKLAND_GLSL) : HABITAT_LAND_GLSL;
  // Near the river road the land's river has a ragged, gravelly edge, as the road's own ground has.
  const land = riverRoad
    ? swapText(
        swapText(painted, "Land landAt(vec2 q, float seed) {", `${RIVER_SHORE_GLSL}\nLand landAt(vec2 q, float seed) {`),
        "  color = mix(color, SHORE, shore);\n",
        `  float shoreNear = (1.0 - smoothstep(${glslFloat(RIVER_SHORE_NEAR[0])}, ${glslFloat(RIVER_SHORE_NEAR[1])}, distance(vWorld, view_position)))
    * (1.0 - inside(l.lake.x - 10.0, pixel));
  color = mix(mix(color, SHORE, shore), riverShore(color, q, abs(l.river) - l.riverHalfWidth), shoreNear);\n`,
      )
    : painted;
  return /* glsl */ `
${other ? "#define OTHER_COURSE\n" : ""}${land}
${HABITAT_COURSE_GLSL}
${uses("park") ? PARK_CLEARING_GLSL : ""}${
    // A village's land carries its shades' wandering edge; a park's view of
    // the village's orchard brings it with the orchard.
    uses("village") ? `${roaded ? "" : SHADE_WANDER_GLSL}${ORCHARD_GLSL}` : ""
  }${riverRoad ? RIVER_ROAD_CANOPY_GLSL : ""}${paintsVillage ? VILLAGE_PAINT_GLSL : ""}${
    own === "village" ? `uniform vec4 uLane;\nuniform float uLaneRoad;\n${ROAD_BAND_GLSL}` : ""
  }${other === "village" ? "uniform vec4 uOtherLane;\nuniform float uOtherLaneRoad;\n" : ""}${own === "village" ? "varying float vRelief;\n" : ""}
void main(void) {
${
  own === "village"
    ? `  // The land's relief is seen from above. Its rows face the axis
  // (MeshBuilder.grid winds them so). Until a back road stands, nothing
  // looks at it from below; once it does, the road's own ground replaces
  // it across the road's band, and beside the band, from down in the
  // road's cutting, its underside is the hill standing above the bank.
  if (vRelief > 0.5 && !gl_FrontFacing && uRoadBand.w < 0.5) discard;
`
    : ""
}  vec3 c = cylinderCoordinates(vWorld);
  vec2 f = footprint(vWorld);
  vec3 albedo;
  vec3 normal;
  float lamps = 0.0;
  if (abs(c.x) > HALF_LENGTH - 1.0) {
    albedo = endCap(c.z, c.y, f.y);
    normal = -sign(c.x) * uSunward;
  } else {
    float valley = floor(c.y / VALLEY_SPACING + 0.5);
    float seed = mod(valley, 3.0) + 1.0;
    vec2 q = vec2(c.x, radians(c.y - valley * VALLEY_SPACING) * RADIUS);
    Land l = landAt(q, seed);
    albedo = landColor(l, q, f, seed);
    vec2 offset = fromClearing(c.x, c.y);
    float pixel = max(f.x, f.y);
    float fromCentre = length(offset);
${own === "village" ? "    if (vRelief > 0.5 && onRoadBand(offset)) discard;\n" : ""}${clearing(own, "offset", "uLane")}${
  other
    ? `    // The other course's clearing, painted as its own race paints it.
    vec2 otherOffset = offset - uOtherSpan;
${clearing(other, "otherOffset", "uOtherLane")}${paintsVillage ? "    albedo = villageGround(albedo, otherOffset, pixel);\n" : ""}`
    : ""
}    // Relief shades every valley; the course valley's also rises.
    // The canopy's edges shade it only while wider than a few pixels.
    float canopy = canopyKeep(c.x, c.y)${riverRoad ? " * riverRoadCanopy(q, l)" : ""} * (1.0 - smoothstep(4.0, 12.0, pixel));
    vec3 relief = landRelief(l, q, seed, coursesKeep(c.x, c.y), canopy);
    vec3 up = -outwardAt(c.y);
    normal = normalize(up - relief.y * uSunward - relief.z * cross(up, uSunward));
    // Lamps near the course are its own, on full-size masts.
    lamps = lampLight(l, q, pixel, seed)
      * smoothstep(0.0, 100.0, fromCentre - CLEARING_RADIUS - BELT_INSET - BELT_DEPTH);
${
  other
    ? `    lamps *= smoothstep(0.0, 100.0, length(otherOffset) - CLEARING_RADIUS - BELT_INSET - BELT_DEPTH);
`
    : ""
}  }
  float sunLight = sunlit(vWorld, normal, max(f.x, f.y));
  vec3 color = albedo * (uSunColor * sunLight + uFill) + LAMP_TINT * uCandela * lamps;
  gl_FragColor = finish(throughAir(color, vWorld - view_position));
}
`;
}

const WINDOW_PS = /* glsl */ `

// The sun's brightness relative to its light.
const float SUN_RADIANCE = 60.0;

// Mullions are frame steel facing the habitat, lit like the frames by its
// fill light, so at dusk they stay as dark as the frames.
const vec3 MULLION = vec3(${glslFloat(FRAME_SHADE.inner / 255)});

// What a view ray sees beyond the glass: a mirror, the sun in it, or space.
vec3 beyond(vec3 origin, vec3 direction, float pixelAngle) {
  float nearest = 1e9;
  vec3 color = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    vec3 normal = uMirrorNormal[i];
    float facing = dot(direction, normal);
    float hitDistance = dot(uMirrorHinge[i] - origin, normal) / facing;
    if (hitDistance <= 0.0 || hitDistance >= nearest) continue;
    vec3 hit = origin + direction * hitDistance - uMirrorHinge[i];
    float along = dot(hit, uMirrorAlong[i]);
    float across = abs(dot(hit, uMirrorAcross[i]));
    if (along < 0.0 || along > uMirrorSize.x || across > uMirrorSize.y) continue;
    nearest = hitDistance;
    if (facing > 0.0) {
      color = vec3(0.01);
      continue;
    }
    // Dusty mirror film scatters some sunlight; panel seams and an edge
    // frame give it structure.
    vec3 reflected = reflect(direction, normal);
    float toSun = dot(reflected, uSunward);
    // From Saturn the sun is narrower than a pixel, so it shows as an
    // overexposed point at least a pixel wide.
    float sunAngle = toSun > 0.0 ? length(cross(reflected, uSunward)) : 1.0;
    float sunDisc = inside(
      sunAngle - max(SUN_ANGULAR_RADIUS, pixelAngle),
      pixelAngle
    );
    float pixel = (length(origin - view_position) + hitDistance) * pixelAngle / -facing;
    float seams = max(
      lattice(along, 6.0, 1000.0, pixel),
      lattice(across, 6.0, 500.0, pixel)
    );
    float edge = min(uMirrorSize.y - across, min(along, uMirrorSize.x - along));
    color = uSunColor * (0.18 * (1.0 - 0.7 * seams) + SUN_RADIANCE * sunDisc
      + 0.8 * pow(max(toSun, 0.0), 3000.0));
    color = mix(color, uSunColor * 0.6, inside(edge - 80.0, pixel));
  }
  return color;
}

void main(void) {
  vec3 c = cylinderCoordinates(vWorld);
  float arc = radians(c.y) * RADIUS;
  vec2 f = footprint(vWorld);
  vec3 toGlass = vWorld - view_position;
  vec3 direction = normalize(toGlass);
  vec3 color = beyond(vWorld, direction, length(fwidth(direction))) * 0.9;
  // Panes between the frames, in thin mullions that fade once sub-pixel.
  float mullions = max(
    lattice(c.x, 4.0, 250.0, f.x),
    lattice(arc, 4.0, RADIUS * radians(2.5), f.y)
  );
  color = mix(color, MULLION * uFill, mullions);
  gl_FragColor = finish(throughAir(color, toGlass));
}
`;

// Frames and structures. Frames' inner faces see only the habitat's light;
// the outer faces take the sunlight. Structures take both, and planted
// ground varies in patches.
const FRAME_PS = /* glsl */ `
varying vec3 vColor;
varying float vKind;
varying vec3 vNormal;

void main(void) {
  vec3 albedo = vColor;
  float pixel = max(length(fwidth(vWorld)), 1.0);
  if (vKind > 0.75) {
    vec3 c = cylinderCoordinates(vWorld);
    albedo *= 0.7 + 0.6 * valueNoise(vec2(radians(c.y) * c.z, c.x + c.z) / 60.0);
  } else if (vKind > 0.6) {
    // Granite like Yosemite's: faint strata, long dark streaks where water
    // has run down it, and moss in patches. Arc is measured at the floor's
    // radius, so the streaks run straight up the cap toward the axis; adding
    // the axial distance textures the gorge's sides, where arc is constant.
    vec3 c = cylinderCoordinates(vWorld);
    float arc = radians(c.y) * RADIUS + c.x;
    float strata = valueNoise(vec2(arc / 120.0, c.z / 30.0));
    float streaks = smoothstep(0.45, 0.85, valueNoise(vec2(arc / 14.0, c.z / 350.0)))
      * smoothstep(0.3, 0.6, valueNoise(vec2(arc / 60.0, c.z / 120.0)));
    albedo *= (0.75 + 0.5 * strata) * (1.0 - 0.6 * streaks);
    // Moss holds to ledges, in bands across the face.
    float moss = smoothstep(0.66, 0.82, valueNoise(vec2(arc / 110.0, c.z / 18.0) + 9.0));
    albedo = mix(albedo, vec3(0.035, 0.05, 0.025), 0.7 * moss);
  }
  float sun = vKind > 0.25 ? sunlit(vWorld, normalize(vNormal), pixel) : 0.0;
  vec3 color = albedo * (uSunColor * sun + uFill);
  gl_FragColor = finish(throughAir(color, vWorld - view_position));
}
`;

// The falls: world positions, with flow (see createWaterfallMesh); spray
// puffs turn about the falls' up to face the camera.
const FALLS_VS = /* glsl */ `
attribute vec3 vertex_position;
attribute vec4 aFlow;
uniform mat4 matrix_viewProjection;
uniform vec3 view_position;
uniform vec3 uFallsUp;
varying vec3 vWorld;
varying vec4 vFlow;

void main(void) {
  vec3 world = vertex_position;
  if (aFlow.z > 1.5) {
    vec3 right = normalize(cross(uFallsUp, view_position - world));
    world += (right * aFlow.x + uFallsUp * 0.7 * aFlow.y) * 0.5 * aFlow.w;
  }
  vWorld = world;
  vFlow = aFlow;
  gl_Position = matrix_viewProjection * vec4(world, 1.0);
}
`;

const FALLS_PS = /* glsl */ `
uniform float uTime;
uniform float uFallTime;
uniform vec3 uFallsUp;
// Floodlights on the falls at dusk, as scene light.
uniform vec3 uFallsFloodlight;
varying vec4 vFlow;
// White water and spray, and the clear water at the lip.
const vec3 FOAM = vec3(0.66, 0.69, 0.71);
const vec3 CLEAR = vec3(0.3, 0.38, 0.4);

void main(void) {
  float pixel = max(length(fwidth(vWorld)), 0.25);
  float alpha;
  vec3 albedo = FOAM;
  if (vFlow.z < 1.5) {
    // Sheets and veils: patterns fixed in fall time move at the water's own
    // speed. A clear, smooth sheet at the lip breaks into strands, then
    // froth; fine strands fade to their mean once narrower than a pixel.
    float fall = vFlow.y / uFallTime;
    float age = vFlow.y - uTime;
    float seed = vFlow.w * 13.7;
    float fine = 1.0 - smoothstep(0.3, 0.8, fwidth(vFlow.x * 16.0));
    float strands = 0.6 * valueNoise(vec2(vFlow.x * 6.0 + seed, age * 0.9))
      + 0.4 * mix(0.5, valueNoise(vec2(vFlow.x * 16.0 + seed, age * 2.2)), fine);
    float edge = 1.0 - smoothstep(0.6, 1.0, abs(vFlow.x));
    if (vFlow.z < 0.5) {
      float broken = smoothstep(0.04, 0.25, fall);
      float threshold = mix(0.0, 0.5, broken) - 0.15 * fall;
      alpha = edge * smoothstep(threshold, threshold + 0.25, strands)
        * mix(0.95, 0.75, fall) * (1.0 - 0.25 * vFlow.w);
      albedo = mix(CLEAR, FOAM, broken) * (0.8 + 0.4 * strands);
    } else {
      alpha = 0.4 * edge * smoothstep(0.05, 0.3, fall) * smoothstep(0.35, 0.8, strands);
    }
  } else {
    // Spray puffs, billowing up, densest at their hearts.
    float billow = 0.6 * valueNoise(vFlow.xy * 1.6 + vec2(vFlow.w, -uTime * 0.07))
      + 0.4 * valueNoise(vFlow.xy * 3.7 + vec2(-vFlow.w, -uTime * 0.13));
    alpha = 0.5 * (1.0 - smoothstep(0.2, 1.0, length(vFlow.xy))) * (0.3 + 1.0 * billow);
  }
  // Lit from the valley side, as the cliff face is.
  vec3 facing = normalize(uFallsUp - uSunward);
  vec3 color = albedo * (uSunColor * sunlit(vWorld, facing, pixel) + uFill + uFallsFloodlight);
  gl_FragColor = vec4(finish(throughAir(color, vWorld - view_position)).rgb, clamp(alpha, 0.0, 1.0));
}
`;

const INSTANCED_PS = /* glsl */ `
varying vec3 vNormal;
varying vec3 vAlbedo;

void main(void) {
  vec3 normal = normalize(vNormal);
  float pixel = max(length(fwidth(vWorld)), 0.25);
  vec3 color = vAlbedo * (uSunColor * sunlit(vWorld, normal, pixel) + uFill);
  gl_FragColor = finish(throughAir(color, vWorld - view_position));
}
`;

const TREE_PS = /* glsl */ `
// Colour, and the shape: view-space normal x and y, and leaf coverage.
uniform sampler2D uTreeColour;
uniform sampler2D uTreeShape;
varying vec4 vUv;
varying float vBlend;
varying vec3 vRight;
varying vec3 vUp;
varying vec3 vFacing;
varying vec2 vTree;
// Leaves pass on some of the sunlight on the far side of a crown.
const float LEAF_TRANSMISSION = 0.2;

void main(void) {
  float pixel = max(length(fwidth(vWorld)), 0.25);
  vec3 shape = mix(texture2D(uTreeShape, vUv.xy).rgb, texture2D(uTreeShape, vUv.zw).rgb, vBlend);
  if (shape.b < 0.35) discard;
  // The baked normals all face the camera.
  vec2 n = shape.rg * 2.0 - 1.0;
  vec3 normal = normalize(vRight * n.x + vUp * n.y
    + vFacing * sqrt(max(1.0 - dot(n, n), 0.0)));
  vec3 albedo = mix(texture2D(uTreeColour, vUv.xy).rgb, texture2D(uTreeColour, vUv.zw).rgb, vBlend);
  float sun = sunlit(vWorld, normal, pixel)
    + LEAF_TRANSMISSION * sunlit(vWorld, -normal, pixel);
  // The habitat's fill reaches less of a crown's lower, inner leaves.
  vec3 color = albedo * vTree.x * (uSunColor * sun + uFill * (0.5 + 0.5 * vTree.y));
  gl_FragColor = finish(throughAir(color, vWorld - view_position));
}
`;

function createMaterial(
  name: string,
  vertex: string,
  fragment: string,
  constants: Record<string, number>,
  options: {
    attributes?: Record<string, string>;
    defines?: string[];
  } = {},
) {
  const constantDefines = Object.entries(constants)
    .map(([key, value]) => `#define ${key} ${glslFloat(value)}\n`)
    .join("");
  const defines = (options.defines ?? [])
    .map((define) => `#define ${define}\n`)
    .join("");
  const material = new pc.ShaderMaterial({
    attributes: {
      vertex_position: pc.SEMANTIC_POSITION,
      ...options.attributes,
    },
    fragmentGLSL: constantDefines + COMMON_PS + fragment,
    uniqueName: `enclosure-${name}`,
    vertexGLSL: constantDefines + defines + vertex,
  });
  material.cull = pc.CULLFACE_NONE;
  return material;
}

/** What the shell about a course is drawn in, its land's paint and all, before it is told where anything lies. */
export function createShellMaterial(course: CourseSite) {
  const { enclosure } = course;
  const { length, radius, valleyCount } = getEnclosureFrame(enclosure).definition;
  const constants = {
    HALF_LENGTH: length / 2,
    RADIUS: radius,
    SHELL_DEPTH,
    VALLEY_SPACING: 360 / valleyCount,
  };
  const lane = getVillageLane(enclosure);
  const riverRoad = hasRiverRoad(enclosure);
  const other = getOtherCourseSite(course);
  const otherSetting = other ? (getVillageLane(other.enclosure) ? "village" : "park") : null;
  const paintsVillage = getVillageByDay(course) !== null;
  return createMaterial(
    `${lane ? "shell-village" : riverRoad ? "shell-river-road" : "shell"}${otherSetting ? `-sees-${otherSetting}${paintsVillage ? "-by-day" : ""}` : ""}`,
    getEnclosureShellVS(riverRoad),
    getEnclosureShellPS(lane ? "village" : "park", otherSetting, riverRoad, paintsVillage),
    constants,
    {
      attributes: { vertex_relief: pc.SEMANTIC_ATTR8 },
      // A village's relief tells its fragments apart, for its back road; a
      // park's land, a single opaque draw, never discards.
      defines: ["RELIEF", ...(lane ? ["ROAD_RELIEF"] : []), ...(other ? ["OTHER_COURSE"] : [])],
    },
  );
}

/**
 * Whether to draw Island Three, inside the race or outside on the loading
 * screen. Playwright renders WebGL on the CPU, where its per-pixel shading
 * costs hundreds of milliseconds a frame, so its server leaves the enclosure
 * out unless a test asks for it with `?enclosure`.
 */
export function drawsEnclosure() {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.NEXT_PUBLIC_TEST_WITHOUT_ENCLOSURE !== "1" ||
    new URLSearchParams(window.location.search).has("enclosure")
  );
}

/**
 * Draws the course's Island Three enclosure behind everything else, from a
 * camera that follows the race camera with its own clip range. Its
 * structures, trees, and buildings take tens of milliseconds to lay out, so
 * they are left to `detailSteps`, once the rest is drawn: a race loading does
 * them after its first frame, usually behind the loading screen. Let go of
 * part way, it leaves nothing.
 */
export function* enclosureViewSteps(
  app: pc.AppBase,
  raceCamera: pc.Entity,
  course: CourseSite,
  habitat: HabitatLight,
  {
    treeFeet,
    backRoad,
    beeches,
    keep,
  }: {
    /** Where its trees' textures are kept, if not its own to release. */
    keep?: KeepTexture;
    /**
     * Where a back road stands trees on its own ground: each
     * tree's place in the valley and its foot's rise above the hills, once
     * the road has worked them out (course-back-road.ts).
     */
    treeFeet?: () => ReadonlyArray<{ at: readonly [number, number]; rise: number }> | null;
    /**
     * A course's back road, once its ground stands (course-back-road.ts,
     * course-river-road.ts): its own ground along it (`band`), where the
     * relief is left to it (null where it lies on the land); the
     * trees it adds, as instances to append; and the single trees' cells,
     * in the valleys of `seed`, it leaves with no tree, so no shade; and
     * its record of all its single trees' cells (getRoadTreeCells), so each
     * shade lies under its tree.
     */
    backRoad?: () => {
      band: { first: number; halt: number; end: number } | null;
      added: Float32Array;
      seed: number;
      shadeless: ReadonlyArray<readonly [number, number]>;
      treeCells: { box: readonly [number, number, number, number]; texture: pc.Texture };
    } | null;
    /**
     * The trees (each one's place in the valley) a back road draws as its
     * own beeches, from the frame each is drawn: both drawings leave them out.
     */
    beeches?: () => ReadonlyArray<readonly [number, number]>;
  } = {},
) {
  const { enclosure } = course;
  const frame = getEnclosureFrame(enclosure);
  const { length, radius, valleyCount } = frame.definition;
  const halfLength = length / 2;
  const spacing = 360 / valleyCount;
  const stripWidth = spacing / 2;
  const valleyCentres = Array.from({ length: valleyCount }, (_, k) => k * spacing);
  const device = app.graphicsDevice;
  const { axial, azimuth } = enclosure.placement;
  const courseValley = Math.round(azimuth / spacing);
  const courseValleyCentre = courseValley * spacing;
  const courseSeed = (((courseValley % valleyCount) + valleyCount) % valleyCount) + 1;
  const toRadians = Math.PI / 180;
  const clearing = {
    across: (azimuth - courseValleyCentre) * toRadians * radius,
    axial,
  };

  yield "distant land";
  const shell = new MeshBuilder();
  const glass = new MeshBuilder();
  const frames = new MeshBuilder();
  const axials = steps(-halfLength, halfLength, length / AXIAL_SEGMENTS);
  const capRadii = steps(0, radius, radius / CAP_RING_COUNT);
  const capSectors = (azimuths: number[]) =>
    [-halfLength, halfLength].forEach((capAxial) =>
      shell.grid(capRadii.length - 1, azimuths.length - 1, (row, column) =>
        frame.point(capAxial, azimuths[column]!, capRadii[row]!),
      ),
    );

  // The course valley's floor rises with its relief. Its rows crowd near
  // the course, and its rims meet the caps' sectors point for point, so no
  // cracks open between them.
  const { axials: reliefAxials, azimuths: reliefAzimuths } = getCourseReliefGrid(enclosure);
  yield* named("distant land", shell.growGrid(
    reliefAxials.length - 1,
    reliefAzimuths.length - 1,
    (row, column) => frame.point(reliefAxials[row]!, reliefAzimuths[column]!, radius),
    1,
    (row, column) =>
      Math.hypot(
        reliefAxials[row]! - axial,
        (reliefAzimuths[column]! - azimuth) * toRadians * radius,
      ),
  ));
  yield "distant land";
  capSectors(reliefAzimuths);

  for (const centre of valleyCentres) {
    yield "distant valley";
    const floor = steps(centre - stripWidth / 2, centre + stripWidth / 2, FLOOR_SEGMENT_DEGREES);
    if (centre !== (((courseValleyCentre % 360) + 360) % 360)) {
      shell.grid(axials.length - 1, floor.length - 1, (row, column) =>
        frame.point(axials[row]!, floor[column]!, radius),
      );
      capSectors(floor);
    }
    const window = steps(centre + stripWidth / 2, centre + 1.5 * stripWidth, WINDOW_SEGMENT_DEGREES);
    glass.grid(axials.length - 1, window.length - 1, (row, column) =>
      frame.point(axials[row]!, window[column]!, radius),
    );
    capSectors(window);
  }

  // Frames carry the windows' pressure load: heavy sills along each window
  // edge, lighter longerons along its length, and ring frames across it.
  // Each is an open channel of three faces, its outer side on the glass.
  const frameBeam = (
    path: { axial: number; azimuth: number }[],
    side: (at: { axial: number; azimuth: number }) => Vector3,
    { depth, width }: { depth: number; width: number },
  ) => {
    const corners = path.map((at) => {
      const outer = frame.point(at.axial, at.azimuth, radius);
      const inner = frame.point(at.axial, at.azimuth, radius - depth);
      const offset = side(at);
      const shift = (point: Vector3, scale: number) => ({
        x: point.x + offset.x * scale,
        y: point.y + offset.y * scale,
        z: point.z + offset.z * scale,
      });
      return [
        shift(outer, -width / 2),
        shift(inner, -width / 2),
        shift(inner, width / 2),
        shift(outer, width / 2),
      ];
    });
    frames.strip(corners.map((c) => [c[0]!, c[1]!]), frameShade(FRAME_SHADE.side));
    frames.strip(corners.map((c) => [c[1]!, c[2]!]), frameShade(FRAME_SHADE.inner));
    frames.strip(corners.map((c) => [c[2]!, c[3]!]), frameShade(FRAME_SHADE.side));
  };
  const across = (at: { azimuth: number }) => frame.outward(at.azimuth + 90);
  const along = () => frame.sunward;
  for (const centre of valleyCentres) {
    yield "distant frames";
    const start = centre + stripWidth / 2;
    const longeron = (at: number, size: typeof FRAME) =>
      frameBeam(
        [
          { axial: -halfLength, azimuth: at },
          { axial: halfLength, azimuth: at },
        ],
        across,
        size,
      );
    longeron(start, SILL);
    longeron(start + stripWidth, SILL);
    steps(start, start + stripWidth, LONGERON_SPACING_DEGREES)
      .slice(1, -1)
      .forEach((at) => longeron(at, FRAME));
    const ringEnd = halfLength - FRAME.width / 2;
    steps(-ringEnd, ringEnd, RING_FRAME_SPACING).forEach((ringAxial) =>
      frameBeam(
        steps(start, start + stripWidth, RING_SEGMENT_DEGREES).map((at) => ({
          axial: ringAxial,
          azimuth: at,
        })),
        along,
        FRAME,
      ),
    );
  }

  // A village seen by day shows its streets and houses; never at dusk, so
  // never in a race that starts at the park.
  const villageByDay = getVillageByDay(course);
  const villagePixels = villageByDay && (yield* named("distant village", growVillageGround(villageByDay)));
  yield "distant view";
  const constants = {
    HALF_LENGTH: halfLength,
    RADIUS: radius,
    SHELL_DEPTH,
    VALLEY_SPACING: spacing,
  };
  // A village's clearing is an orchard, its lane running on to the road.
  const lane = getVillageLane(enclosure);
  // Falls View Park's river road runs out into this view as a village's back road does.
  const riverRoad = hasRiverRoad(enclosure);
  const roaded = lane !== null || riverRoad;
  // The other course of the valley shows in its own clearing.
  const other = getOtherCourseSite(course);
  const otherLane = other && getVillageLane(other.enclosure);
  const otherPlace = other && getValleyPlace(other.enclosure);
  const { otherSpan } = getCourseLand(course);
  // Shaders that stand things on the land know of the other course's ground.
  const otherDefines = other ? ["OTHER_COURSE"] : [];
  const seesOther = other ? "-sees-other" : "";
  const shellMaterial = createShellMaterial(course);
  const setLane = (name: string, at: { across: number; axial: number }, villageLane: typeof lane) => {
    if (!villageLane) return;
    const { direction, start } = villageLane;
    shellMaterial.setParameter(name, [start.a, start.s, direction.a, direction.s]);
    shellMaterial.setParameter(
      `${name}Road`,
      Math.sign(at.across + start.s - roadAcross(at.axial + start.a, courseSeed)),
    );
  };
  setLane("uLane", clearing, lane);
  if (lane) shellMaterial.setParameter("uRoadBand", [0, 0, 0, 0]);
  if (roaded) {
    setShadeless(shellMaterial, courseSeed, [], getBlankTreeCells(device));
  }
  if (otherPlace) setLane("uOtherLane", otherPlace, otherLane);
  let villagePaint: pc.Texture | null = null;
  if (villageByDay && villagePixels) {
    const { max, min } = villageByDay.enclosure.clearing!.footprint;
    const { spinward, sunward } = getEnclosureFrame(villageByDay.enclosure);
    villagePaint = new pc.Texture(device, {
      ...VILLAGE_PAINT_SIZE,
      addressU: pc.ADDRESS_CLAMP_TO_EDGE,
      addressV: pc.ADDRESS_CLAMP_TO_EDGE,
      anisotropy: 4,
      format: pc.PIXELFORMAT_SRGBA8,
      levels: [villagePixels],
      minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
      mipmaps: true,
      name: "island-three-village",
    });
    shellMaterial.setParameter("uVillagePaint", villagePaint);
    shellMaterial.setParameter("uVillageAxes", [sunward.x, spinward.x, sunward.z, spinward.z]);
    shellMaterial.setParameter("uVillageFootprint", [min.x, min.z, max.x - min.x, max.z - min.z]);
  }
  const glassMaterial = createMaterial("glass", SHELL_VS, WINDOW_PS, constants, {
    defines: ["FAR"],
  });
  const frameMaterial = createMaterial("frame", SHELL_VS, FRAME_PS, constants, {
    attributes: {
      vertex_color: pc.SEMANTIC_COLOR,
      vertex_normal: pc.SEMANTIC_NORMAL,
    },
    defines: ["STRUCTURE"],
  });
  const instancedMaterial = createMaterial(
    `instanced${seesOther}`,
    INSTANCED_VS,
    INSTANCED_PS,
    constants,
    {
      attributes: {
        aPlace: pc.SEMANTIC_ATTR12,
        aShape: pc.SEMANTIC_ATTR13,
        vertex_normal: pc.SEMANTIC_NORMAL,
      },
      defines: otherDefines,
    },
  );
  const treeMaterial = createMaterial(`tree${seesOther}`, TREE_VS, TREE_PS, constants, {
    attributes: { aPlace: pc.SEMANTIC_ATTR12, aShape: pc.SEMANTIC_ATTR13 },
    defines: otherDefines,
  });
  const fallsMaterial = createMaterial("falls", FALLS_VS, FALLS_PS, constants, {
    attributes: { aFlow: pc.SEMANTIC_ATTR9 },
  });
  fallsMaterial.blendType = pc.BLEND_NORMAL;
  fallsMaterial.depthWrite = false;
  const lightsMaterial = createMaterial(`lights${seesOther}`, LIGHTS_VS, LIGHTS_PS, constants, {
    attributes: { aPlace: pc.SEMANTIC_ATTR12, aShape: pc.SEMANTIC_ATTR13 },
    defines: otherDefines,
  });
  lightsMaterial.blendType = pc.BLEND_ADDITIVE;
  lightsMaterial.depthWrite = false;
  glassMaterial.depthWrite = false;
  // A back road runs out among the hills and trees of this view,
  // which the race draws over whatever of its own is nearer or not. So
  // where the view shows a tree, its fragments mark the stencil 1, and the
  // buildings and land drawn after them clear it to 0 where they stand in
  // front of one; the race keeps the mark (raceView keeps its stencil) and
  // draws the trees again over it (raceTrees), sorted by depth among its
  // own things. A park with no road out has a view that draws as it always has.
  if (roaded) {
    const mark = (ref: number) => new pc.StencilParameters({ func: pc.FUNC_ALWAYS, ref, zpass: pc.STENCILOP_REPLACE });
    treeMaterial.stencilFront = treeMaterial.stencilBack = mark(1);
    instancedMaterial.stencilFront = instancedMaterial.stencilBack = mark(0);
    shellMaterial.stencilFront = shellMaterial.stencilBack = mark(0);
    // The falls and the distant lights, drawn over a tree, clear it too, so
    // the race's copy never covers a lamp or the falls in front of one.
    fallsMaterial.stencilFront = fallsMaterial.stencilBack = mark(0);
    lightsMaterial.stencilFront = lightsMaterial.stencilBack = mark(0);
  }
  const materials = [
    shellMaterial,
    glassMaterial,
    frameMaterial,
    instancedMaterial,
    treeMaterial,
    fallsMaterial,
    lightsMaterial,
  ];

  const sun = frame.sunDirection();
  const { color, intensity } = frame.definition.sunlight;
  const axisMid = frame.point(0, 0, 0);
  const vec = ({ x, y, z }: Vector3) => [x, y, z];
  const shared: Record<string, number[]> = {
    uAxisMid: vec(axisMid),
    uOutward0: vec(frame.outward(0)),
    uOutward90: vec(frame.outward(90)),
    uSunColor: [color.r * intensity, color.g * intensity, color.b * intensity],
    uSunDirection: vec(sun),
    uSunward: vec(frame.sunward),
  };
  const mirrorArray = (key: "across" | "along" | "hinge" | "normal" | "toSun") =>
    new Float32Array(frame.mirrors.flatMap((mirror) => vec(mirror[key])));
  const [{ halfWidth, length: mirrorLength }] = frame.mirrors;
  materials.forEach((material) => {
    Object.entries(shared).forEach(([name, value]) =>
      material.setParameter(name, value),
    );
    material.setParameter("uRayleighExtinction", [...RAYLEIGH_EXTINCTION]);
    material.setParameter("uAerosolExtinction", AEROSOL_EXTINCTION);
    material.setParameter("uAirGlow", habitat.airGlow);
    material.setParameter(
      "uCandela",
      habitat.lampsOn * Math.PI * sceneLux(frame.definition),
    );
    material.setParameter("uSunGlow", habitat.sunGlow);
    const { b, g, r } = habitat.fill;
    material.setParameter("uFill", [r, g, b]);
    material.setParameter("uMirrorHinge[0]", mirrorArray("hinge"));
    material.setParameter("uMirrorNormal[0]", mirrorArray("normal"));
    material.setParameter("uMirrorAlong[0]", mirrorArray("along"));
    material.setParameter("uMirrorAcross[0]", mirrorArray("across"));
    material.setParameter("uMirrorToSun[0]", mirrorArray("toSun"));
    material.setParameter("uMirrorSize", [mirrorLength, halfWidth]);
    material.setParameter("uClearing", [axial, azimuth]);
    // The CPU's copy of the hills (course-hill.ts) takes the same span.
    if (otherSpan) material.setParameter("uOtherSpan", otherSpan);
  });
  instancedMaterial.setParameter("uValley", [courseValleyCentre, courseSeed]);
  treeMaterial.setParameter("uValley", [courseValleyCentre, courseSeed]);
  lightsMaterial.setParameter("uValley", [courseValleyCentre, courseSeed]);
  // The falls are lit to about FALLS_FLOODLIGHT_LUX, in neutral white.
  const floodlight = habitat.lampsOn * FALLS_FLOODLIGHT_LUX * sceneLux(frame.definition);
  fallsMaterial.setParameter(
    "uFallsFloodlight",
    NEUTRAL_WHITE.map((channel) => channel * floodlight),
  );

  const layer = new pc.Layer({
    name: "Island Three",
    opaqueSortMode: pc.SORTMODE_MANUAL,
    // The falls, then the lights added over them.
    transparentSortMode: pc.SORTMODE_MANUAL,
  });
  app.scene.layers.insert(layer, 0);
  // Nearer things draw first, so the depth test spares the land shader the
  // pixels they hide: frames and structures, trees, and buildings, then the
  // relief and far-pinned shell, then the glass.
  const meshes: pc.Mesh[] = [];
  const instanceOf = (mesh: pc.Mesh, material: pc.Material, drawOrder: number) => {
    meshes.push(mesh);
    const instance = new pc.MeshInstance(mesh, material);
    instance.drawOrder = drawOrder;
    instance.cull = false;
    return instance;
  };
  // The frames' builder keeps its geometry for the structures to join.
  const frameInstance = instanceOf(frames.build(device, true), frameMaterial, 0);
  const entity = new pc.Entity("island-three");
  entity.addComponent("render", {
    castShadows: false,
    layers: [layer.id],
    meshInstances: [
      frameInstance,
      instanceOf(shell.build(device), shellMaterial, 4),
      instanceOf(glass.build(device), glassMaterial, 5),
    ],
    receiveShadows: false,
  });
  app.root.addChild(entity);

  const instanceBuffers: pc.VertexBuffer[] = [];
  const textures: pc.Texture[] = villagePaint ? [villagePaint] : [];
  const detail = new pc.Entity("island-three-detail");
  const forest = new pc.Entity("island-three-trees");
  const waterfall = new pc.Entity("island-three-falls");
  const lights = new pc.Entity("island-three-lights");
  const raceForest = new pc.Entity("island-three-trees-again");
  let raceTrees: pc.MeshInstance | null = null;
  let forestTrees: pc.MeshInstance | null = null;
  // The trees' instances, and whether the back road's feet are set in them.
  let feet: { buffer: pc.VertexBuffer; data: Float32Array; stood: boolean } | null = null;
  let disposed = false;
  const instancedOf = (data: Float32Array, mesh: pc.Mesh, material: pc.Material, drawOrder: number) => {
    const instance = instanceOf(mesh, material, drawOrder);
    const buffer = createInstanceBuffer(device, data);
    instanceBuffers.push(buffer);
    instance.setInstancing(buffer);
    return instance;
  };
  const addTrees = (trees: Float32Array, images: TreeImages) => {
    const [colour, shape] = (["colour", "shape"] as const).map((name) => {
      const make = () => {
        const texture = new pc.Texture(device, {
          addressU: pc.ADDRESS_CLAMP_TO_EDGE,
          addressV: pc.ADDRESS_CLAMP_TO_EDGE,
          anisotropy: 1,
          format: name === "colour" ? pc.PIXELFORMAT_SRGBA8 : pc.PIXELFORMAT_RGBA8,
          magFilter: pc.FILTER_LINEAR,
          minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
          mipmaps: true,
          name: `island-three-tree-${name}`,
        });
        texture.setSource(images[name]);
        return texture;
      };
      if (keep) return keep(`island-three-tree-${name}`, make);
      const texture = make();
      textures.push(texture);
      return texture;
    });
    treeMaterial.setParameter("uTreeColour", colour!);
    treeMaterial.setParameter("uTreeShape", shape!);
    const instance = instancedOf(trees, createBillboardMesh(device), treeMaterial, 1);
    forestTrees = instance;
    forest.addComponent("render", {
      castShadows: false,
      layers: [layer.id],
      meshInstances: [instance],
      receiveShadows: false,
    });
    app.root.addChild(forest);
    if (!roaded) return;
    // The trees again, in the race's own pass, only where this view showed
    // one (the stencil's mark): the same mesh, instances, and shader, so
    // the same pixels, now hidden by the race's nearer things and hiding
    // its farther ones. Only while the race camera is out past the
    // orchard, where the road runs among them: a race in the village
    // draws nothing more.
    const copy = treeMaterial.clone();
    copy.stencilFront = copy.stencilBack = new pc.StencilParameters({ func: pc.FUNC_EQUAL, ref: 1, writeMask: 0 });
    materials.push(copy);
    feet = { buffer: instance.instancingData!.vertexBuffer!, data: trees, stood: false };
    const again = new pc.MeshInstance(instance.mesh, copy);
    again.cull = false;
    again.setInstancing(feet.buffer);
    again.visible = false;
    raceTrees = again;
    raceForest.addComponent("render", { castShadows: false, meshInstances: [again], receiveShadows: false });
    app.root.addChild(raceForest);
  };
  function* detailSteps(): Steps {
    yield "distant structures";
    yield* named("distant structures", addStructures(frames, frame));
    yield "distant structures' mesh";
    const framesOnly = frameInstance.mesh;
    frameInstance.mesh = frames.build(device);
    meshes.splice(meshes.indexOf(framesOnly), 1, frameInstance.mesh);
    framesOnly.destroy();
    yield "distant buildings";
    let buildings = yield* named(
      "distant buildings",
      growBuildingInstances(clearing, courseSeed, halfLength),
    );
    yield "distant buildings";
    if (villageByDay) buildings = new Float32Array([...buildings, ...createVillageHouses(villageByDay)]);
    detail.addComponent("render", {
      castShadows: false,
      layers: [layer.id],
      meshInstances:
        buildings.length > 0
          ? [instancedOf(buildings, createBoxMesh(device), instancedMaterial, 2)]
          : [],
      receiveShadows: false,
    });
    app.root.addChild(detail);
    yield "distant falls";
    const falls = createWaterfallMesh(device, frame, spacing * (PARK.seed - 1));
    fallsMaterial.setParameter("uFallTime", falls.fallTime);
    fallsMaterial.setParameter("uFallsUp", [falls.up.x, falls.up.y, falls.up.z]);
    waterfall.addComponent("render", {
      castShadows: false,
      layers: [layer.id],
      meshInstances: [instanceOf(falls.mesh, fallsMaterial, 6)],
      receiveShadows: false,
    });
    app.root.addChild(waterfall);
    if (habitat.lampsOn > 0) {
      yield "distant lights";
      lights.addComponent("render", {
        castShadows: false,
        layers: [layer.id],
        meshInstances: [
          instancedOf(createDistantLights(other), createBillboardMesh(device), lightsMaterial, 7),
        ],
        receiveShadows: false,
      });
      app.root.addChild(lights);
    }
    yield "distant trees";
    // Lay the trees out now, so their atlases arriving costs only an upload.
    const trees = yield* named("distant trees", growCourseTrees(course));
    if (trees.length === 0) return;
    void loadTreeImages().then((images) => {
      if (images && !disposed) addTrees(trees, images);
    });
  }

  const raceView = raceCamera.camera!;
  const view = new pc.Entity("island-three-camera");
  view.addComponent("camera", {
    clearColor: new pc.Color(0, 0, 0),
    farClip: FAR_CLIP,
    fov: raceView.fov,
    layers: [layer.id],
    nearClip: NEAR_CLIP,
    priority: raceView.priority - 1,
  });
  view.camera!.gammaCorrection = raceView.gammaCorrection;
  view.camera!.toneMapping = raceView.toneMapping;
  raceCamera.addChild(view);
  raceView.clearColorBuffer = false;
  if (roaded) raceView.clearStencilBuffer = false;
  // The clearing's centre, and how far out the race camera must be for the
  // trees to draw again (every tree stands beyond the orchard).
  const clearingCentre = frame.point(axial, azimuth, radius);
  const TREES_AGAIN_BEYOND = 200;
  const followFov = () => {
    view.camera!.fov = raceView.fov;
    lightsMaterial.setParameter(
      "uPixelAngle",
      (2 * Math.tan((raceView.fov * Math.PI) / 360)) / Math.max(device.height, 1),
    );
    if (raceTrees) {
      const at = raceCamera.getPosition();
      raceTrees.visible =
        Math.hypot(at.x - clearingCentre.x, at.y - clearingCentre.y, at.z - clearingCentre.z) > TREES_AGAIN_BEYOND;
    }
    if (feet && !feet.stood) standTrees(feet);
    if (roaded && !roadDone) {
      const road = backRoad?.();
      if (road) {
        roadDone = true;
        const { band, seed, shadeless, treeCells } = road;
        if (band) shellMaterial.setParameter("uRoadBand", [band.first, band.halt, band.end, 1]);
        setShadeless(shellMaterial, seed, shadeless, treeCells);
        roadTrees = road.added;
      }
    }
    // Its trees join the rest once those are planted and stood.
    if (roadTrees && feet?.stood && forestTrees && raceTrees) {
      if (roadTrees.length > 0) {
        const data = new Float32Array(feet.data.length + roadTrees.length);
        data.set(feet.data);
        data.set(roadTrees, feet.data.length);
        const buffer = createInstanceBuffer(device, data);
        instanceBuffers.push(buffer);
        forestTrees.setInstancing(buffer);
        raceTrees.setInstancing(buffer);
        feet = { buffer, data, stood: true };
      }
      roadTrees = null;
    }
    // The trees a back road has drawn as beeches since, gone from this
    // frame: no height and no width, so nothing to draw.
    const taken = beeches?.();
    if (taken && taken.length > treesTaken && feet?.stood && roadTrees === null) {
      const { data } = feet;
      for (const [x, y] of taken.slice(treesTaken)) {
        for (let i = 0; i < data.length; i += 8) {
          if (Math.abs(data[i]! - x) < 1e-3 && Math.abs(data[i + 1]! - y) < 1e-3) {
            data[i + 2] = 0;
            data[i + 4] = 0;
          }
        }
      }
      feet.buffer.setData(data.buffer as ArrayBuffer);
      treesTaken = taken.length;
    }
  };
  let roadTrees: Float32Array | null = null;
  let roadDone = false;
  let treesTaken = 0;
  // Trees on a back road's ground stand on it, in both drawings: each one's
  // rise, written once the road has worked them out.
  const standTrees = (found: NonNullable<typeof feet>) => {
    const stood = treeFeet?.();
    if (!stood) return;
    found.stood = true;
    if (stood.length === 0) return;
    const { data } = found;
    for (let i = 0; i < data.length; i += 8) {
      const foot = stood.find(({ at }) => Math.abs(at[0] - data[i]!) < 1e-3 && Math.abs(at[1] - data[i + 1]!) < 1e-3);
      if (foot) data[i + 6] = foot.rise;
    }
    found.buffer.setData(data.buffer as ArrayBuffer);
  };
  app.on("prerender", followFov);
  // The falls' water and mist flow on the app's clock, paused or not; the
  // clock wraps hourly, when their pattern jumps once.
  let fallsTime = 0;
  const flowFalls = (dt: number) => {
    fallsTime = (fallsTime + dt) % 3600;
    fallsMaterial.setParameter("uTime", fallsTime);
  };
  app.on("update", flowFalls);

  const destroy = () => {
    app.off("prerender", followFov);
    app.off("update", flowFalls);
    disposed = true;
    raceView.clearColorBuffer = true;
    raceView.clearStencilBuffer = true;
    view.destroy();
    raceForest.destroy();
    detail.destroy();
    forest.destroy();
    waterfall.destroy();
    lights.destroy();
    entity.destroy();
    app.scene?.layers.remove(layer);
    meshes.forEach((mesh) => mesh.destroy());
    instanceBuffers.forEach((buffer) => buffer.destroy());
    textures.forEach((texture) => texture.destroy());
    materials.forEach((material) => material.destroy());
  };
  return { destroy, detailSteps };
}

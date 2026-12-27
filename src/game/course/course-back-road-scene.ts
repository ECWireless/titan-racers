import * as pc from "playcanvas";

import { type ImpactMaterial, resolveImpactMaterial } from "../audio/race-audio-mapping";
import {
  CYLINDER_GLSL,
  glslFloat,
  HABITAT_COURSE_GLSL,
  HABITAT_PATTERN_GLSL,
  SHADELESS_PARKLAND_GLSL,
  setShadeless,
} from "../enclosure/habitat-glsl";
import { getRoadTreeCells, getRoadTreeStrips, plantCourseTrees, type RoadTreePlanting } from "../enclosure/enclosure-structures";
import { add, cross, type Vector3 } from "../enclosure/island-three";
import { ORCHARD_GLSL } from "../enclosure/orchard-glsl";
import { PHYSICS_GROUP, PHYSICS_MASK } from "../physics/collision-groups";
import { createShaderLinks, type ShaderLinks } from "../render/shader-links";
import { registerDrivableSurfaceSupportShape } from "../physics/drivable-surface-support";
import type { JoinedPiece } from "../physics/joined-body";
import { finishSteps, type Steps } from "../runtime/frame-jobs";
import type { Parts } from "../runtime/keep-last";
import { COURSE_ROLLING_FRICTION } from "./build-rough-course";
import {
  addBackRoadBox,
  type BackRoad,
  BACK_ROAD,
  BACK_ROAD_FITTINGS,
  BACK_ROAD_TRACKS,
  type BackRoadBeech,
  type BackRoadBox,
  type BackRoadGeometry,
  type BackRoadModel,
  type BackRoadSlab,
  type BackRoadSurface,
  backRoadSteps,
  stretchModelAcross,
} from "./course-back-road";
import { BACK_ROAD_MEADOW, getMeadowPatchGeometry, type Meadow, MEADOW_SURFACE_GLSL, RIVER_ROAD_MEADOW } from "./course-back-road-meadow";
import {
  COURSE_CLEARING_FENCE,
  type CourseClearingGeometry,
  COURSE_CLEARING_LANE_SURFACE,
  COURSE_CLEARING_SURFACE,
  COURSE_VILLAGE_GRASS_SURFACE,
  isCourseClearingGateDoor,
} from "./course-clearing";
import type { CourseDocument } from "./course-document";
import { dropChildren } from "./course-drop";
import { createJoinedSolids, type JoinedBodyKind } from "./course-joined-solids";
import {
  areCourseModelMeshesLoaded,
  getCourseModelMesh,
  isBackRoadModel,
  getRiverRoadModelMesh,
  loadBackRoadModelMeshes,
  loadCourseModelMeshes,
  loadRiverRoadModelMeshes,
} from "./course-model-meshes";
import { COURSE_MODELS, type CourseModel, type RiverRoadModel } from "./course-models";
import { crossesPipe, fromPipe, isMouthFoot, PIPE_INSIDE, PIPE_SCREEN, pipeDrainPlate, pipeWayIn, swingPipeScreen, toPipe } from "./course-pipe";
import type { PipeInside, PipeMouth } from "./course-pipe-scene";
import { getLandPaint } from "./course-land-paint";
import {
  buildRiverRoadLampGeometry,
  chooseLampLights,
  createRiverRoadLampMaterial,
  type LampLightHold,
  RIVER_ROAD_LAMP,
  RIVER_ROAD_LAMP_MOST,
  type RiverRoadLamp,
  riverRoadLampHead,
  riverRoadLampLight,
} from "./course-river-road-lamps";
import { createRiverRoadMaterials } from "./course-river-road-materials";
import { hasRiverRoad } from "./course-river-road-plan";
import { isOutsideParkWalls, type RiverRoad, riverRoadSteps } from "./course-river-road";
import { takeRoadAhead } from "./course-road-plan";
import { buildParkShadeTree, growParkShadeTree } from "./course-park-geometry";
import type { CourseSurfaceResolver } from "./course-surface-resolver";
import { createMesh as createTreeMesh, type CourseTreeMaterials } from "./course-trees";

/** Meadow grass beyond the road's mown strip, which bogs a kart down. */
export const COURSE_MEADOW_SURFACE = {
  friction: 0.7,
  restitution: 0,
  surfaceMaterial: { id: "surface.meadow-grass", version: 1 },
} as const;

/** No solids of the course's own: the road's sound by their names (resolveImpactMaterial). */
const NO_SOLIDS: ReadonlyMap<string, ImpactMaterial> = new Map();

/** How each surface of the road drives: paving and concrete as the village's smooth asphalt. */
const PHYSICS: Record<BackRoadSurface, { friction: number; restitution: number; surfaceMaterial: { id: string; version: number } }> = {
  asphalt: COURSE_CLEARING_LANE_SURFACE,
  concrete: COURSE_CLEARING_LANE_SURFACE,
  lawn: COURSE_CLEARING_SURFACE,
  meadow: COURSE_MEADOW_SURFACE,
  paving: COURSE_CLEARING_LANE_SURFACE,
  "short-grass": COURSE_VILLAGE_GRASS_SURFACE,
};

// The road's grass in the land's own paint, worked out per pixel by the
// land's own shader text (habitat-glsl.ts, and the orchard's lane in
// enclosure-view.ts): the hill's meadow, the orchard's grass near the gate,
// and the paler mown verge either side of the lane, as the land paints them
// from afar. It is lit as the course is (the habitat's sun, with its
// shadows, and its fill), which is the land's own light, and has no gloss,
// as the land has none; so the two meet with no seam at any time of day.
// Over the lawn by the old lane (BACK_ROAD_LAWN_GIVES) it lies just over the
// lawn, the two mixing finely across a band along a gently wandering line
// where the lawn gives way to it, so the change is soft and clean; short of
// that, only the orchard's crowns' shade over the lawn is drawn. Short grass
// beside a track reaches over its edge in a ragged fringe (BACK_ROAD_FRINGE),
// which, once it is thinner than a pixel, gives way to the track's own edge.
const GRASS_ALBEDO = /* glsl */ `
${CYLINDER_GLSL}
${HABITAT_PATTERN_GLSL}
${SHADELESS_PARKLAND_GLSL}
${HABITAT_COURSE_GLSL}
${ORCHARD_GLSL}
uniform vec4 uLane;
uniform float uLaneRoad;
#ifdef BACK_ROAD_LAWN_GIVES
uniform vec2 uLawnGives;
#endif
// A road point (s, t) from a clearing offset, as course-back-road.ts lays it.
vec2 roadAt(vec2 offset) {
  vec2 rel = offset - uLane.xy;
  float b = dot(uLane.xy, uLane.zw);
  float fence = -b + sqrt(max(b * b - dot(uLane.xy, uLane.xy) + LANE_FENCE * LANE_FENCE, 0.0));
  return vec2(dot(rel, uLane.zw) - fence, dot(rel, vec2(-uLane.w, uLane.z)));
}
void getAlbedo() {
  vec3 c = cylinderCoordinates(vPositionW);
  vec3 fromAxis = vPositionW - uAxisMid;
  float axial = dot(fromAxis, uSunward);
  vec2 f = vec2(fwidth(axial), length(fwidth(fromAxis - axial * uSunward)));
  float valley = floor(c.y / VALLEY_SPACING + 0.5);
  float seed = mod(valley, 3.0) + 1.0;
  vec2 q = vec2(c.x, radians(c.y - valley * VALLEY_SPACING) * RADIUS);
  // The woods and fine variation as landAt finds them.
  float wood = valueNoiseGradient(q / 520.0 + seed * 9.0).x
    + 0.45 * valueNoiseGradient(q / 150.0 + seed).x;
  float fine = valueNoise(q / 160.0 + seed);
  vec2 offset = fromClearing(c.x, c.y);
  float road = q.y - roadAcross(q.x, seed);
  vec2 lane = roadAt(offset);
  dAlbedo = orchard(parkland(q, f, seed, fine, wood), offset, max(f.x, f.y), road, uLane, uLaneRoad);
#ifdef BACK_ROAD_LAWN_GIVES
  // Across the whole band but its last metre each end, about a line that wanders a metre.
  float wander = (valueNoise(vec2(lane.y * 0.3, 5.0)) - 0.5) * 2.0;
  float middle = 0.5 * (uLawnGives.x + uLawnGives.y);
  float reach = 0.5 * (uLawnGives.y - uLawnGives.x) - 1.0;
  if (valueNoise(lane * 24.0 + 11.0) > smoothstep(middle - reach, middle + reach, lane.x + wander)) {
    // Where the lawn shows through, the orchard's crowns' shade laid over
    // it, as the land paints it over the meadow beside: the same colour,
    // as dense, with the same soft edge.
    if (orchardShade <= 0.0) discard;
    dAlbedo = ORCHARD_CROWN;
    litArgs_opacity = orchardShade;
  }
#endif
#ifdef BACK_ROAD_FRINGE
  // A fringe's vertices carry how far over its track they reach (their
  // alpha less 1); the rest of the grass's alpha is well under 1.
  if (vVertexColor.a > 0.5) {
    float into = vVertexColor.a - 1.0;
    float footprint = length(fwidth(lane));
    // Tufts a few centimetres apart along the edge, in longer runs.
    float side = step(0.0, lane.y) + 2.0 * step(LANE_TRACKS.x + LANE_TRACKS.y, 2.0 * abs(lane.y));
    float ragged = 0.35 * valueNoise(vec2(lane.x * 4.0, side * 7.0)) + 0.65 * valueNoise(vec2(lane.x * 33.0, side * 7.0 + 3.0));
    if (into > FRINGE * (0.15 + 0.85 * ragged) * (1.0 - smoothstep(0.015, 0.05, footprint))) discard;
  }
#endif
}
`;

/**
 * The material the road's grass is drawn in (GRASS_ALBEDO), for a village
 * course: `gives` for where the old lane's lawn gives way to it.
 */
export function createBackRoadGrassMaterial(document: CourseDocument, gives: boolean, device: pc.GraphicsDevice) {
  const paint = getLandPaint(document);
  const material = new pc.StandardMaterial();
  material.diffuse = new pc.Color(1, 1, 1);
  material.useMetalness = false;
  material.specular = new pc.Color(0, 0, 0);
  material.gloss = 0;
  material.fresnelModel = pc.FRESNEL_NONE;
  // Its vertex colours reach its shader only to mark a fringe (GRASS_ALBEDO).
  material.diffuseVertexColor = !gives;
  // Over the lawn, the crowns' shade is laid on it in part (GRASS_ALBEDO).
  if (gives) material.blendType = pc.BLEND_NORMAL;
  material.shaderChunks.version = "2.20";
  material.shaderChunks.glsl.set(
    "diffusePS",
    `${gives ? "#define BACK_ROAD_LAWN_GIVES\n" : "#define BACK_ROAD_FRINGE\n"}${paint.defines}#define FRINGE ${glslFloat(BACK_ROAD_TRACKS.fringe)}\n#define TRACKS_END ${glslFloat(BACK_ROAD.levelAt)}\n${GRASS_ALBEDO}`,
  );
  paint.apply(material, device);
  if (gives) material.setParameter("uLawnGives", [...BACK_ROAD.lawnGives]);
  material.update();
  return material;
}

/**
 * The meadow's ground about the kart (course-back-road-meadow.ts), a
 * texture `MEADOW_WINDOW` nodes square, a node a metre of road: each its
 * course position, and how tall the meadow stands there (−1 where its
 * ground is not yet known).
 */
const MEADOW_WINDOW = 64;
/** The road's ground the meadow may stand on: `s` and `t` ranges, a node a metre. */
const MEADOW_GRID = { s: [-40, 800] as const, t: [-30, 30] as const };

// The meadow's blades, placed and shaped in the vertex shader from their
// slots (course-back-road-meadow.ts): each on its cell's ground, read from
// the window about the kart, tall where the meadow stands, thinning with
// distance from the kart, lying down under it and stooping out of the
// chase camera's sight of it, swaying in the habitat's breeze. Each takes
// the land's own paint at its foot, paler and yellower toward its tip; a
// seeding head is straw. Lit as the ground it stands on. The village's
// meadow (BACK_ROAD_MEADOW) stands by its lane's own rule in front of the
// halt, and takes the orchard's paint near the clearing; the river road's
// (RIVER_ROAD_MEADOW, `river`) stands by its ground's nodes alone, on the
// parkland's paint.
const meadowVertex = (M: Meadow, river: boolean) => /* glsl */ `
${CYLINDER_GLSL}
${HABITAT_PATTERN_GLSL}
${SHADELESS_PARKLAND_GLSL}
${HABITAT_COURSE_GLSL}
${ORCHARD_GLSL}
${MEADOW_SURFACE_GLSL}
uniform vec4 uLane;
uniform float uLaneRoad;
uniform highp sampler2D uMeadowGround;
// The window's first node (s, t), and the kart's place on the road.
uniform vec4 uMeadowWindow;
// The kart's heading along the road (s, t), and the chase camera's place.
uniform vec4 uMeadowKart;
uniform float uMeadowTime;
varying vec3 vMeadowColor;
vec3 meadowUp;

float meadowHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
vec4 meadowNode(vec2 at) {
  ivec2 i = ivec2(clamp(at, vec2(0.0), vec2(${glslFloat(MEADOW_WINDOW - 1)})));
  return texelFetch(uMeadowGround, ivec2(i.y, i.x), 0);
}
vec3 meadowPaint(vec3 p) {
  vec3 c = cylinderCoordinates(p);
  float valley = floor(c.y / VALLEY_SPACING + 0.5);
  float seed = mod(valley, 3.0) + 1.0;
  vec2 q = vec2(c.x, radians(c.y - valley * VALLEY_SPACING) * RADIUS);
  float wood = valueNoiseGradient(q / 520.0 + seed * 9.0).x + 0.45 * valueNoiseGradient(q / 150.0 + seed).x;
  float fine = valueNoise(q / 160.0 + seed);
  float road = q.y - roadAcross(q.x, seed);
  return ${river ? "parkland(q, vec2(0.05), seed, fine, wood)" : "orchard(parkland(q, vec2(0.05), seed, fine, wood), fromClearing(c.x, c.y), 0.05, road, uLane, uLaneRoad)"};
}
vec3 meadowPlace() {
  vec3 slot = vertex_position.xyz;
  vec4 part = vertex_color;
  float head = part.z;
  vec2 kart = uMeadowWindow.zw;
  vec2 cell = floor(kart) + slot.xz;
  float key = slot.y * 2.0 + head;
  vec4 draw = vec4(
    meadowHash(vec3(cell, key)),
    meadowHash(vec3(cell + 17.3, key)),
    meadowHash(vec3(cell - 9.1, key + 0.5)),
    meadowHash(vec3(cell * 1.7 + 3.0, key + 31.0)));
  vec2 root = cell + draw.xy;
  // Thinning: each blade shrinks away as the density falls below its index.
  float d = length(root - kart);
  float density = ${glslFloat(M.dense)} * pow(1.0 - smoothstep(${glslFloat(M.near)}, ${glslFloat(M.gone)}, d), ${glslFloat(M.fall)});
  float owed = head > 0.5 ? (d < ${glslFloat(M.headReach)} ? density / ${glslFloat(M.headEvery)} : 0.0) : density;
  float grow = clamp(owed - slot.y, 0.0, 1.0);
  // Its ground: the window's nodes about it.
  vec2 local = root - uMeadowWindow.xy;
  vec2 i0 = floor(local);
  vec2 f = local - i0;
  vec4 a = meadowNode(i0);
  vec4 b = meadowNode(i0 + vec2(1.0, 0.0));
  vec4 c = meadowNode(i0 + vec2(0.0, 1.0));
  vec4 e = meadowNode(i0 + vec2(1.0, 1.0));
  float stand = ${river ? "" : `root.x >= 0.0 && root.x < ${glslFloat(BACK_ROAD.levelAt)}
    ? meadowStandAt(root.x, root.y)
    : `}(f.x < 0.5 ? (f.y < 0.5 ? a.w : c.w) : (f.y < 0.5 ? b.w : e.w));
  if (min(min(a.w, b.w), min(c.w, e.w)) < 0.0) stand = 0.0;
  stand = max(stand, 0.0);
  vec3 ground = mix(mix(a.xyz, c.xyz, f.y), mix(b.xyz, e.xyz, f.y), f.x);
  // None inside the clearing's fence, where the lane's own rule reaches.
  vec3 onCylinder = cylinderCoordinates(ground);
  if (length(fromClearing(onCylinder.x, onCylinder.y)) < ${glslFloat(COURSE_CLEARING_FENCE.radius + 0.3)}) stand = 0.0;
  vec3 alongS = mix(b.xyz - a.xyz, e.xyz - c.xyz, f.y);
  vec3 alongT = mix(c.xyz - a.xyz, e.xyz - b.xyz, f.x);
  meadowUp = normalize(cross(alongS, alongT));
  alongS = normalize(alongS);
  alongT = cross(meadowUp, alongS);
  // Under the kart it lies down, pressed out from it; in the chase
  // camera's sight of the kart it stoops.
  vec2 rel = root - kart;
  vec2 ahead = uMeadowKart.xy;
  float under = length(vec2(dot(rel, vec2(-ahead.y, ahead.x)) / 0.34, dot(rel, ahead) / 0.42));
  float lie = 1.0 - smoothstep(0.85, 1.5, under);
  vec2 sight = kart - uMeadowKart.zw;
  float u = clamp(dot(root - uMeadowKart.zw, sight) / max(dot(sight, sight), 1.0e-4), 0.0, 1.0);
  float stoop = (1.0 - smoothstep(0.2, 0.45, length(root - uMeadowKart.zw - sight * u))) * step(0.03, u) * step(u, 0.98);
  float tall = mix(${glslFloat(M.height[0])}, ${glslFloat(M.height[1])}, draw.z) * stand;
  tall *= mix(1.0, 0.12, lie) * mix(1.0, 0.35, stoop) * grow;
  float angle = draw.w * 6.2832;
  vec3 broad = cos(angle) * alongS + sin(angle) * alongT;
  float lean = 0.12 + 0.22 * fract(draw.x * 7.0 + draw.y * 3.0);
  vec3 leanTo = cos(angle * 1.7 + 1.0) * alongS + sin(angle * 1.7 + 1.0) * alongT;
  float phase = uMeadowTime * 1.6 + dot(root, vec2(0.31, 0.17));
  vec3 wind = (0.8 * alongT + 0.6 * alongS) * (0.07 * sin(phase) + 0.03 * sin(phase * 2.3 + draw.z * 6.0));
  vec3 press = (rel.x * alongS + rel.y * alongT) / max(length(rel), 0.05) * lie * 0.9;
  float rise = part.x;
  float side = part.y;
  float up;
  float width;
  if (head < 0.5) {
    up = rise;
    width = mix(${glslFloat(M.width[0])}, ${glslFloat(M.width[1])}, draw.z) * (1.0 - rise);
  } else {
    up = rise <= 1.0 ? 0.8 * rise : 0.8 + 0.2 * (rise - 1.0);
    width = rise <= 1.0 ? 0.007 * (1.0 - rise) : 0.03 * (1.0 - abs(rise - 1.5) * 2.0);
  }
  width *= step(0.001, tall);
  vec3 bend = leanTo * lean + wind + press;
  vec3 place = ground + broad * side * width * 0.5 + (meadowUp * up + bend * up * up) * tall;
  // The land's paint at its foot, a little darker there; paler and
  // yellower up it; straw at a seeding head.
  vec3 foot = meadowPaint(ground);
  vec3 tip = foot * vec3(1.45, 1.38, 0.85) + vec3(0.025, 0.02, 0.0);
  vec3 straw = vec3(0.2, 0.16, 0.07);
  vMeadowColor = head < 0.5 ? mix(foot * 0.85, tip, up) : mix(foot * 0.9, mix(tip, straw, 0.7), smoothstep(0.3, 0.85, up));
  return place;
}
vec4 getPosition() {
  dModelMatrix = getModelMatrix();
  dPositionW = meadowPlace();
  return matrix_viewProjection * vec4(dPositionW, 1.0);
}
vec3 getWorldPosition() {
  return dPositionW;
}
`;

/** The meadow's blades' material (meadowVertex), lit as the ground is, both sides drawn. */
export function createMeadowMaterial(document: CourseDocument, ground: pc.Texture, river: boolean) {
  const paint = getLandPaint(document);
  const material = new pc.StandardMaterial();
  material.diffuse = new pc.Color(1, 1, 1);
  material.diffuseVertexColor = true;
  material.useMetalness = false;
  material.specular = new pc.Color(0, 0, 0);
  material.gloss = 0;
  material.fresnelModel = pc.FRESNEL_NONE;
  material.cull = pc.CULLFACE_NONE;
  material.shaderChunks.version = "2.20";
  material.shaderChunks.glsl.set("transformVS", `${paint.defines}${meadowVertex(river ? RIVER_ROAD_MEADOW : BACK_ROAD_MEADOW, river)}`);
  material.shaderChunks.glsl.set("normalVS", "mat3 dNormalMatrix;\nvec3 getNormal() {\n  dNormalMatrix = mat3(1.0);\n  return meadowUp;\n}\n");
  material.shaderChunks.glsl.set("diffusePS", "varying vec3 vMeadowColor;\nvoid getAlbedo() {\n  dAlbedo = vMeadowColor;\n}\n");
  paint.apply(material, ground.device);
  material.setParameter("uMeadowGround", ground);
  material.update();
  return material;
}

/**
 * Ground ahead of a kart on the road is built at once, whatever the
 * frame's budget, until it reaches this far ahead of it (metres along the
 * lane): a kart never reaches ground not yet built.
 */
export const BACK_ROAD_AHEAD = 40;

/**
 * The tiles the road's ground and still boxes are joined into bodies by
 * (createJoinedSolids), in meters. Every body costs each physics step, and
 * every box of a body whose bounds a wheel's sweep meets costs the sweep, so
 * the tiles are set for the least of the two together: a strip `middle`
 * either side of the road's line, one out to `beside`, and past that, where
 * karts seldom are, strips `acrossFar` wide, each `along` long in turn; and
 * `solids` long for what only a kart's body meets. As measured, the road
 * then adds about a tenth to its course's physics, but up to a sixth while
 * a kart drives the river road, whose park costs little to begin with:
 * smaller tiles cost the steps more, larger ones the sweeps.
 */
const BACK_ROAD_TILE = { acrossFar: 48, along: [24, 16, 64], beside: 16, middle: 1, solids: 128 } as const;

/**
 * How near its gate a kart inside the fence starts the road (metres): a
 * few seconds short of the gate at any kart's speed, and well clear of the
 * village, so a race that never leaves it builds nothing.
 */
export const BACK_ROAD_NEAR = 55;
/**
 * How near a kart sees the river road (meters): its ground and its beeches
 * are drawn within it, no more than a line and a few pixels tall beyond, so
 * a race in the park draws none of it; and so that, with all else in view,
 * no more than its budget's 20 draws are (course-river-road-dressing.spec.ts).
 */
const RIVER_ROAD_SEEN = 300;
/**
 * How near a kart sees the river road's planks and walks' posts drawn
 * (meters, from the nearest of its stretch); beyond, its bridge, walks, and
 * jetty are drawn with plain decks (BackRoadBox's `lod`). The jetty reaches
 * 25 m from the path: none of it is drawn plain within 40 m of a kart.
 */
const RIVER_ROAD_DETAIL = 70;
/**
 * How far from the park's middle a kart finds the river road worked out,
 * whatever the frame's budget: short of the fence (215 m), beyond which
 * the road's own ground is all there is. A kart driving out has it seconds
 * before.
 */
const RIVER_ROAD_MADE = 150;
/**
 * The river road's beeches are drawn this many to a mesh: two, so those of
 * a mesh's trees near a kart (or far) are always one run of its triangles.
 */
const RIVER_ROAD_BEECHES = 2;
/**
 * How near a kart sees the river road's beeches drawn whole (meters, from
 * the nearer of a pair); beyond, each is drawn for afar (buildParkShadeTree's
 * `far`), its crown as wide in fewer, larger leaf cards. The chase camera
 * is behind the kart, so no nearer to them.
 */
const RIVER_ROAD_BEECH_NEAR = 40;
/**
 * How near the river road's near models are drawn (meters): those within
 * `reach` of a point `ahead` of the kart, where the chase camera looks, so
 * 40 m ahead but only 8 m behind; and its reeds, within less. As little as
 * that, so the boardwalk's bays, its lanterns, and the reeds about it, with
 * all else in view, stay within the road's budget of 20,000 triangles.
 */
const RIVER_ROAD_NEAR = { ahead: 16, reach: 24 } as const;
const RIVER_ROAD_REEDS = { ahead: 12, reach: 16 } as const;
/** How many vertices of the near models a step writes, at most and a model more. */
const NEAR_STEP_VERTICES = 4000;
/** How many steps the road's added trees are planted in (createTreeInstances). */
const ROAD_TREE_STRIPS = 8;

/**
 * A course's half of the back road in the race: Falls View Park's river
 * road (course-river-road.ts), once it is open, or a village's
 * (course-back-road.ts), which this describes: nothing
 * until `start`, when a kart nears its gate (`nears`) or the gate opens;
 * then its slices, nearest the gate first, a few each frame within
 * `grow`'s budget, and always far enough ahead of the kart. Each drawn chunk appears once its slices
 * stand; its models once their mesh files have loaded; its meadow's ground
 * a few rows a frame, nearest the kart first. `frame` moves the meadow with
 * the kart and turns off what a kart cannot see past the hill's crest.
 * Null for a course with no back road.
 *
 * The river road is built by the same steps, with less to it: it starts
 * once a kart is out on the lawn past the park's walls, is worked out over
 * a few dozen frames (riverRoadSteps), and then, as it bends, each slice
 * nearest the kart is next. It has no hill to hide it, so what lies beyond
 * RIVER_ROAD_SEEN is not drawn.
 */
export function addCourseBackRoad(
  app: pc.AppBase,
  document: CourseDocument,
  {
    asphalt,
    backRoadModels = loadBackRoadModelMeshes,
    fence,
    kit,
    lamps: lampLight,
    orchardGrass,
    pipe: openedPipe,
    riverModels = loadRiverRoadModelMeshes,
    riverWater,
    shaderLinks,
    surfaceResolver,
    trees,
  }: {
    asphalt: pc.Material;
    /** Loads a village's road's own models' files (loadBackRoadModelMeshes); a test's may never come. */
    backRoadModels?: () => Promise<void>;
    /** The clearing's fence's steel and its weld mesh (addCourseClearing), which draw the way's fence too. */
    fence: { mesh: pc.Material; steel: pc.Material };
    /** The river road's lamps: scene light per lux (sceneLux), how far the habitat's lamps are on (0 by day), and the race's exposure before the eyes adjust. */
    lamps?: { exposure: number; lux: number; on: number };
    /** The kit's coat and mineral finishes, asked for only once it starts. */
    kit: () => { coat: pc.Material; mineral: pc.Material };
    orchardGrass: pc.Material;
    /**
     * The race's pipe between the two roads (course-pipe-scene.ts), asked for
     * only once it starts: laid with this road if it is the race's first.
     * Null where no course lies across, so the pipe is shut for good: then
     * it is short, and closed at its far end.
     */
    pipe?: () => PipeInside | null;
    /** Loads the river road's models' files (loadRiverRoadModelMeshes); a test's may fail, as offline. */
    riverModels?: () => Promise<void>;
    /** The river road's water (createCourseSurfaceMaterials), asked for only once it starts. */
    riverWater?: () => pc.Material;
    /** Lets its shaders link while the race goes on (createShaderLinks), asked for only once it starts; else its own. */
    shaderLinks?: () => ShaderLinks;
    surfaceResolver: CourseSurfaceResolver;
    /** The course trees' finishes its beeches are drawn in, as the park's (course-trees.ts). */
    trees?: Pick<CourseTreeMaterials, "bark" | "boughs" | "crowns" | "leaves">;
  },
) {
  const river = hasRiverRoad(document.enclosure);
  if (!river && document.enclosure.clearing?.setting !== "village") return null;
  let road: BackRoad | RiverRoad | null | undefined;
  // The village's road, with all that it alone has (a lane's meadow, its
  // hill, and its models); and the working out of either, while it lasts.
  let lane: BackRoad | null = null;
  let making: Parts<BackRoad | RiverRoad | null> | null = null;
  // The single trees' cells no shade is painted in, once found.
  const shadeless: {
    cells: Array<[number, number]>;
    seed: number;
    treeCells: { box: [number, number, number, number]; texture: pc.Texture } | null;
  } = { cells: [], seed: -1, treeCells: null };
  let root: pc.Entity | null = null;
  // The slices still to build, in order along the road.
  let due: number[] = [];
  // A chunk's `built` is drawn near; `builtFar`, with plain decks for its
  // planks (BackRoadBox's `lod`), is drawn instead beyond RIVER_ROAD_DETAIL,
  // if it has any (`far`).
  let chunks: Array<{
    /** What crosses the pipe's inside, drawn apart while the pipe is open (crossesPipe). */
    across: BackRoadGeometry[];
    /** The pipe's bars' plain look, while their model is not drawn (standsWithoutFile). */
    bars: BackRoadGeometry;
    built: BackRoadGeometry[];
    builtFar: BackRoadGeometry[];
    entities: pc.Entity[];
    far: { far: pc.Entity | null; near: pc.Entity | null } | null;
    gives: BackRoadGeometry[];
    grass: BackRoadGeometry[];
    orchard: BackRoadGeometry[];
    left: number;
    s: [number, number];
  }> = [];
  const meshes: pc.Mesh[] = [];
  const timings: number[] = [];
  // What each timed step was (`slice 12`, `bodies`, `ring 3`).
  const timingKinds: string[] = [];
  // The river's finish; its mesh, one for all of it, is a step of its own.
  let water: pc.Material | null = null;
  let waterDue = river;
  let waterMade: BackRoadGeometry | null = null;
  // The river road's path lamps (course-river-road-lamps.ts): drawn first
  // once it is worked out, all in one mesh; a few real lights made with
  // them, never more or fewer, moved to those nearest the kart; and each
  // lamp's place for its painted pool on the ground (s, t, its lantern's
  // height, its painted share), with the time `frame` last moved them.
  let lampsDue = false;
  let lampMaterial: pc.StandardMaterial | null = null;
  let lampHeads: RiverRoadLamp["head"][] = [];
  const lampLights: Array<{ entity: pc.Entity; hold: LampLightHold }> = [];
  const lampPools = new Float32Array(RIVER_ROAD_LAMP_MOST * 4);
  let lampPainted = new Float32Array(0);
  // Each lamp's share of a full lamp's light: the bridge's low one less (RIVER_ROAD_LAMP.lowLight).
  let lampDim = new Float32Array(0);
  let lampSeconds = Number.NaN;
  let lampColor: pc.Color | null = null;
  let coat: pc.Material;
  let mineral: pc.Material;
  // The grass's own materials, made once it starts, and the meadow's.
  const grass: pc.StandardMaterial[] = [];
  // Its meshes take new shaders: the grass's, which hold the land's whole
  // paint, and new variants of the village's own for its meshes. They link
  // while the race goes on (shader-links.ts), and until each has, the land's
  // own paint shows there, the same ground from as far off as a kart can be.
  const drawnWith: pc.Material[] = [];
  let links: ShaderLinks | null = null;
  let ownLinks: ShaderLinks | null = null;
  const linkUnseen = (finishes: readonly pc.Material[]) => {
    drawnWith.push(...finishes);
    links!.add(finishes);
  };
  // The race's pipe, from its start on, where it is open; and this road's own mouth of it.
  let pipe: PipeInside | null = null;
  let mouth: PipeMouth | null = null;
  // The middle of its gate, from the gate's own leaves.
  const leaves = document.objects.filter((object) => isCourseClearingGateDoor(object.id));
  const gate = leaves.length > 0
    ? { x: leaves.reduce((sum, leaf) => sum + leaf.transform.position.x, 0) / leaves.length, z: leaves.reduce((sum, leaf) => sum + leaf.transform.position.z, 0) / leaves.length }
    : null;
  const zero = { x: 0, y: 0, z: 0 };
  const surfaces = new Map(
    Object.entries(PHYSICS).map(([surface, physics]) => [
      surface,
      {
        center: zero,
        collision: {
          ...physics,
          halfExtents: zero,
          offset: { position: zero, rotation: zero },
          role: "drivable-surface",
          shape: "box",
        },
        forward: { x: 0, y: 0, z: 1 },
        name: "course-back-road",
        normal: { x: 0, y: 1, z: 0 },
        right: { x: 1, y: 0, z: 0 },
      } as const,
    ]),
  );
  // Its ground's slabs and still boxes, joined into a few bodies.
  let joined: ReturnType<typeof createJoinedSolids> | null = null;
  let groundBodies = 0;
  const pieceAt = { above: 0, s: 0, t: 0 };
  const tileOf = ({ center }: BackRoadSlab) => {
    const { acrossFar, along, beside, middle } = BACK_ROAD_TILE;
    const { s, t } = road!.toRoadInto(center.x, center.y, center.z, pieceAt);
    const out = Math.abs(t);
    // 0 down the middle, then 1, 2... out to one side and -1, -2... to the other.
    const strip = out < middle ? 0 : Math.sign(t) * (out < beside ? 1 : 2 + Math.floor((out - beside) / acrossFar));
    return `${strip} ${Math.floor(s / along[Math.min(Math.abs(strip), 2)]!)}`;
  };
  /** What a body of its is: ground wheels ride, driven as its `surface`; or a solid (one of a `tree` the camera looks past). */
  const bodyKind = (name: string, { surface, tree }: { surface: BackRoadSurface; tree?: true }, drivable: boolean): JoinedBodyKind => ({
    friction: drivable ? PHYSICS[surface].friction : 0.6,
    group: drivable ? PHYSICS_GROUP.drivableSurface : PHYSICS_GROUP.solidObstacle,
    mask: drivable ? PHYSICS_MASK.drivableSurface : PHYSICS_MASK.solidObstacle,
    name,
    rollingFriction: COURSE_ROLLING_FRICTION,
    // The chase camera keeps clear of what is tagged, and looks past trees.
    tag: drivable ? "drivable-surface" : tree ? null : "obstacle",
  });
  /** The name a surface of the road's goes by with the resolver, wherever it lies. */
  const surfaceName = (surface: BackRoadSurface) => `course-back-road-${surface}`;
  const addSlab = (slab: BackRoadSlab) => {
    const { center, forward, halfExtents, right, surface, up } = slab;
    addGround({ center, forward, halfExtents, right, surface: surfaceName(surface), up }, slab, null);
  };
  /** Joins a box wheels ride with those near it, whatever its surface: a body's friction is one for all, and a wheel drives on the box it meets. */
  const addGround = (piece: JoinedPiece, item: BackRoadSlab, impact: ImpactMaterial | null) =>
    joined!.add(piece, `ground ${PHYSICS[item.surface].friction} ${impact} ${tileOf(item)}`, () =>
      bodyKind(impact ? piece.name! : `course-back-road-ground-${++groundBodies}`, item, true));
  /**
   * A still box of its: joined with those near it that a kart drives, hits,
   * and hears alike, each keeping its own name for a hit (JoinedPiece). Some
   * of the pipe's stand alone (standsAlone).
   */
  const addBoxSolid = (item: BackRoadBox) => {
    if (pipe && crossesPipe(item.name)) return addAlone(item, shell!);
    if (standsAlone(item)) return addAlone(item, screen && standsWithoutFile(item) ? screen.shut : root!);
    const name = `course-${item.name}`;
    const { center, forward, halfExtents, right, surface, up } = item;
    const impact = resolveImpactMaterial(name, NO_SOLIDS);
    if (item.kind === "drivable") return addGround({ center, forward, halfExtents, name, right, surface: surfaceName(surface), up }, item, impact);
    const { s } = road!.toRoadInto(center.x, center.y, center.z, pieceAt);
    joined!.add({ center, forward, halfExtents, name, right, up }, `${item.tree ? "tree" : "solid"} ${impact} ${Math.floor(s / BACK_ROAD_TILE.solids)}`, () =>
      bodyKind(name, item, false));
  };
  /**
   * What of the pipe is not joined: its screen's bars, for the screen to
   * move, and the planks round its inside, each tilted 15 degrees against
   * the next, where a wheel must know just which it met.
   */
  const standsAlone = (item: BackRoadBox) => standsWithoutFile(item) || /^(river|back)-road-pipe-(plank-)?\d+$/.test(item.name);
  // Made on first use: nothing of the road is made before it starts.
  let axes: pc.Mat4;
  let rotation: pc.Quat;
  /** A still box with a body of its own. */
  const addAlone = (item: BackRoadBox, parent = root!) => {
    const { center, forward, halfExtents, right, up } = item;
    const drivable = item.kind === "drivable";
    const { friction, group, mask, name, rollingFriction, tag } = bodyKind(`course-${item.name}`, item, drivable);
    const entity = new pc.Entity(name);
    axes.data.set([right.x, right.y, right.z, 0, up.x, up.y, up.z, 0, forward.x, forward.y, forward.z, 0, 0, 0, 0, 1]);
    entity.setPosition(center.x, center.y, center.z);
    entity.setRotation(rotation.setFromMat4(axes));
    if (tag) entity.tags.add(tag);
    entity.addComponent("collision", { halfExtents: new pc.Vec3(halfExtents.x, halfExtents.y, halfExtents.z), type: "box" });
    entity.addComponent("rigidbody", { friction, group, mask, restitution: 0, rollingFriction, type: pc.BODYTYPE_STATIC });
    parent.addChild(entity);
    if (!drivable) return;
    registerDrivableSurfaceSupportShape(entity, { angularOffset: zero, halfExtents, linearOffset: zero, shape: "box" });
    surfaceResolver.addStandaloneSurface(name, surfaces.get(item.surface)!);
  };
  /**
   * One part of the way's fence, in the clearing's fence's own streams, so
   * its shaders draw it. It casts no shadow, which would cost two more draw
   * calls by day for its posts' thin lines on the grass.
   */
  const addFenceMesh = (name: string, geometry: CourseClearingGeometry, material: pc.Material) => {
    const mesh = new pc.Mesh(app.graphicsDevice);
    mesh.setPositions(geometry.positions);
    mesh.setNormals(geometry.normals);
    mesh.setUvs(0, geometry.uvs);
    mesh.setUvs(1, geometry.uvs);
    mesh.setIndices(geometry.indices);
    mesh.update();
    meshes.push(mesh);
    const entity = new pc.Entity(name);
    entity.addComponent("render", { castShadows: false, meshInstances: [new pc.MeshInstance(mesh, material)] });
    root!.addChild(entity);
    return entity;
  };
  /** A mesh of the given parts, in the kit's streams, drawn as an entity of the road's; null if empty. */
  const addMesh = (name: string, parts: BackRoadGeometry[], material: pc.Material, castShadows = false, parent = root!) => {
    const merged: BackRoadGeometry = { colors: [], indices: [], normals: [], positions: [], uvs: [], uvs1: [] };
    for (const part of parts) {
      const offset = merged.positions.length / 3;
      merged.positions.push(...part.positions);
      merged.normals.push(...part.normals);
      merged.colors.push(...part.colors);
      merged.uvs.push(...part.uvs);
      merged.uvs1.push(...(part.uvs1.length === part.uvs.length ? part.uvs1 : part.uvs));
      merged.indices.push(...part.indices.map((index) => index + offset));
    }
    if (merged.indices.length === 0) return null;
    const mesh = new pc.Mesh(app.graphicsDevice);
    mesh.setPositions(merged.positions);
    mesh.setNormals(merged.normals);
    mesh.setColors(merged.colors);
    // The kit's streams, so the kit's own materials draw it unchanged.
    mesh.setUvs(0, merged.uvs);
    mesh.setUvs(1, merged.uvs1);
    mesh.setIndices(merged.indices);
    mesh.update();
    meshes.push(mesh);
    const entity = new pc.Entity(name);
    entity.addComponent("render", { castShadows, meshInstances: [new pc.MeshInstance(mesh, material)] });
    parent.addChild(entity);
    return entity;
  };

  /**
   * A group of the road's models (the crest's or the halt's), merged by
   * kit finish, each set where the road stands it (BackRoadModel), in the
   * kit's finishes, casting its own shadow.
   */
  const addModels = (group: BackRoadModel["group"], finish: "coat" | "mineral") => {
    const placed: BackRoadModel[] = road!.models.filter((model) => model.group === group);
    if (group === "crest") {
      const { at, forward, up } = lane!.bench;
      const right = { x: up.y * forward.z - up.z * forward.y, y: up.z * forward.x - up.x * forward.z, z: up.x * forward.y - up.y * forward.x };
      placed.unshift({ at, group, model: "bench", s: BACK_ROAD_BENCH_S, x: right, y: up, z: forward });
    }
    let kept = modelEntities.find((models) => models.group === group);
    if (!kept) {
      kept = { entities: [], group, s: group === "crest" ? [BACK_ROAD_BENCH_S - 10, BACK_ROAD_BENCH_S + 10] : group === "halt" ? [BACK_ROAD.levelAt, lane!.footR + 25] : [placed[0]!.s, placed[0]!.s] };
      modelEntities.push(kept);
    }
    const material = finish === "mineral" ? mineral : coat;
    let screenDrawn = false;
    {
      const parts: BackRoadGeometry[] = [];
      // With the pipe open, what stands across its inside: the headwall on its other side.
      const across: BackRoadGeometry[] = [];
      // And its screen, which swings.
      const hung: BackRoadGeometry[] = [];
      for (const { at, model, x, y, z } of placed) {
        // The road's own models only once their files have come; the
        // village's bench either way, as its solids stand either way.
        if (waitsForFile(model)) continue;
        if (model === "pipe-screen") screenDrawn = true;
        const source = (river ? getRiverRoadModelMesh(model as RiverRoadModel) : getCourseModelMesh(model)).meshes[finish];
        if (source.indices.length === 0) continue;
        const lift = COURSE_MODELS[model].size.y / 2;
        const positions: number[] = [];
        const normals: number[] = [];
        for (let i = 0; i < source.positions.length; i += 3) {
          const [px, py, pz] = [source.positions[i]!, source.positions[i + 1]! + lift, source.positions[i + 2]!];
          positions.push(at.x + x.x * px + y.x * py + z.x * pz, at.y + x.y * px + y.y * py + z.y * pz, at.z + x.z * px + y.z * py + z.z * pz);
          const [nx, ny, nz] = [source.normals[i]!, source.normals[i + 1]!, source.normals[i + 2]!];
          normals.push(x.x * nx + y.x * ny + z.x * nz, x.y * nx + y.y * ny + z.y * nz, x.z * nx + y.z * ny + z.z * nz);
        }
        const far = pipe && model === "pipe-headwall" && toPipe(road!.pipe.inside, at).z > PIPE_INSIDE.through;
        (far ? across : pipe && model === "pipe-screen" ? hung : parts).push({ colors: source.colors, indices: source.indices, normals, positions, uvs: source.uvs, uvs1: source.uvs1 });
      }
      if (pipe && across.length > 0) addMesh(`course-back-road-${group}-${finish}-across-pipe`, across, material, true, beyond!);
      for (const entity of [
        addMesh(`course-back-road-${group}-${finish}`, parts, material, true),
        addMesh(`course-back-road-${group}-${finish}-screen`, hung, material, true, screen?.hinge),
      ]) if (entity) kept.entities.push(entity);
    }
    if (screenDrawn && !barsModelled) dropPlainBars();
    shown.s = Number.NaN;
  };
  const modelEntities: Array<{ entities: pc.Entity[]; group: BackRoadModel["group"]; s: [number, number] }> = [];
  // Each group's models drawn a finish a step.
  const modelsDue: Array<[BackRoadModel["group"], "coat" | "mineral"]> = [];

  // The river road's models drawn only near the kart (RiverRoad's `near`:
  // the bridge's railing, the walks' bays and the lamps; and its `reeds`):
  // a mesh a list and finish, each model's triangles one run of it in
  // order along the road, written some thousands of vertices a step
  // (NEAR_STEP_VERTICES) into its vertex buffer's data, sized at the
  // first, then uploaded in a step of its own. Each frame
  // it draws only the run of its models within `reach` of a point `ahead`
  // of the kart, where the chase camera looks (its primitive's base and
  // count): so the railing and the bays show as the kart nears them, and
  // their plain stand-ins (course-river-road-built.ts) from afar.
  const nearDrawings: Array<{ ahead: number; entity: pc.Entity; models: readonly BackRoadModel[]; reach: number; starts: Uint32Array }> = [];
  const nearDue: Array<Iterator<void, void>> = [];
  // What the near drawings' last step did, for its timing.
  let nearStep = "";
  function* drawNear(list: "near" | "reeds", finish: "coat" | "mineral", reach: number, ahead: number): Generator<void, void> {
    nearStep = `${list} ${finish} writing`;
    const models = (road as RiverRoad)[list];
    const sources = models.map(({ model }) => getRiverRoadModelMesh(model as RiverRoadModel).meshes[finish]);
    let vertices = 0;
    let count = 0;
    for (const source of sources) {
      vertices += source.positions.length / 3;
      count += source.indices.length;
    }
    if (count === 0) return;
    // Written straight into its vertex buffer's own layout, so the last
    // step only uploads it.
    const device = app.graphicsDevice;
    const format = new pc.VertexFormat(device, [
      { components: 3, semantic: pc.SEMANTIC_POSITION, type: pc.TYPE_FLOAT32 },
      { components: 3, semantic: pc.SEMANTIC_NORMAL, type: pc.TYPE_FLOAT32 },
      { components: 4, semantic: pc.SEMANTIC_COLOR, type: pc.TYPE_FLOAT32 },
      { components: 2, semantic: pc.SEMANTIC_TEXCOORD0, type: pc.TYPE_FLOAT32 },
      { components: 2, semantic: pc.SEMANTIC_TEXCOORD1, type: pc.TYPE_FLOAT32 },
    ]);
    const stride = format.size / 4;
    const offsetOf = (semantic: string) => format.elements.find(({ name }) => name === semantic)!.offset / 4;
    const [P, N, C, U, V] = [pc.SEMANTIC_POSITION, pc.SEMANTIC_NORMAL, pc.SEMANTIC_COLOR, pc.SEMANTIC_TEXCOORD0, pc.SEMANTIC_TEXCOORD1].map(offsetOf) as [number, number, number, number, number];
    const data = new Float32Array(vertices * stride);
    const indices = vertices > 0xffff ? new Uint32Array(count) : new Uint16Array(count);
    const starts = new Uint32Array(models.length + 1);
    const low = new pc.Vec3(Infinity, Infinity, Infinity);
    const high = new pc.Vec3(-Infinity, -Infinity, -Infinity);
    yield;
    let next = 0;
    let index = 0;
    // Vertices written since the last step ended.
    let written = 0;
    for (const [k, { at, model, scale, x, y, z }] of models.entries()) {
      starts[k] = index;
      const source = sources[k]!;
      const { colors, normals: from, positions: points, uvs } = source;
      const uvs1 = source.uvs1.length === uvs.length ? source.uvs1 : uvs;
      const { size } = COURSE_MODELS[model];
      const lift = size.y / 2;
      const sx = scale?.x ?? 1;
      const first = next;
      const added = points.length / 3;
      for (let v = 0; v < added; v++) {
        const [i, o] = [v * 3, (first + v) * stride];
        const px = points[i]! * sx;
        const py = points[i + 1]! + lift;
        const across = stretchModelAcross(points[i + 2]!, size.z / 2, scale);
        const pz = across.z;
        const wx = at.x + x.x * px + y.x * py + z.x * pz;
        const wy = at.y + x.y * px + y.y * py + z.y * pz;
        const wz = at.z + x.z * px + y.z * py + z.z * pz;
        data[o + P] = wx;
        data[o + P + 1] = wy;
        data[o + P + 2] = wz;
        if (wx < low.x) low.x = wx;
        if (wy < low.y) low.y = wy;
        if (wz < low.z) low.z = wz;
        if (wx > high.x) high.x = wx;
        if (wy > high.y) high.y = wy;
        if (wz > high.z) high.z = wz;
        // A stretched model's normals, squeezed the other way.
        let nx = from[i]! / sx;
        let ny = from[i + 1]!;
        let nz = from[i + 2]! / across.stretch;
        const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= length;
        ny /= length;
        nz /= length;
        data[o + N] = x.x * nx + y.x * ny + z.x * nz;
        data[o + N + 1] = x.y * nx + y.y * ny + z.y * nz;
        data[o + N + 2] = x.z * nx + y.z * ny + z.z * nz;
        for (let c = 0; c < 4; c++) data[o + C + c] = colors[v * 4 + c]!;
        data[o + U] = uvs[v * 2]!;
        data[o + U + 1] = uvs[v * 2 + 1]!;
        data[o + V] = uvs1[v * 2]!;
        data[o + V + 1] = uvs1[v * 2 + 1]!;
      }
      next += added;
      for (const at of source.indices) indices[index++] = first + at;
      // A step ends after a few thousand vertices.
      written += added;
      if (written >= NEAR_STEP_VERTICES) {
        written = 0;
        yield;
      }
    }
    starts[models.length] = index;
    yield;
    nearStep = `${list} ${finish} mesh`;
    const mesh = new pc.Mesh(device);
    mesh.vertexBuffer = new pc.VertexBuffer(device, format, vertices, { data: data.buffer });
    mesh.indexBuffer[0] = new pc.IndexBuffer(device, indices instanceof Uint32Array ? pc.INDEXFORMAT_UINT32 : pc.INDEXFORMAT_UINT16, count, pc.BUFFER_STATIC, indices.buffer);
    Object.assign(mesh.primitive[0]!, { base: 0, baseVertex: 0, count, indexed: true, type: pc.PRIMITIVE_TRIANGLES });
    const bounds = new pc.BoundingBox();
    bounds.setMinMax(low, high);
    mesh.aabb = bounds;
    meshes.push(mesh);
    const entity = new pc.Entity(`course-river-road-${list}-${finish}`);
    entity.addComponent("render", { castShadows: list === "near", meshInstances: [new pc.MeshInstance(mesh, finish === "mineral" ? mineral : coat)] });
    entity.enabled = false;
    root!.addChild(entity);
    nearDrawings.push({ ahead, entity, models, reach, starts });
    nearSeen.x = Number.NaN;
  }
  const buildNear = () => {
    const started = performance.now();
    if (nearDue[0]!.next().done) nearDue.shift();
    timings.push(performance.now() - started);
    timingKinds.push(`near models ${nearStep}`);
  };
  // Where the near models were last chosen from, and the kart's heading then.
  const nearSeen = { x: Number.NaN, y: 0, z: 0, fx: 0, fz: 0 };
  /** Draws each near drawing's run of models within its reach of the point ahead of the kart. */
  const showNear = (kartAt: { x: number; y: number; z: number }, kartForward: { x: number; y: number; z: number }) => {
    if (nearDrawings.length === 0) return;
    const level = Math.hypot(kartForward.x, kartForward.z) || 1;
    const [fx, fz] = [kartForward.x / level, kartForward.z / level];
    const moved = Math.hypot(kartAt.x - nearSeen.x, kartAt.y - nearSeen.y, kartAt.z - nearSeen.z);
    if (moved < 1 && fx * nearSeen.fx + fz * nearSeen.fz > 0.97) return;
    Object.assign(nearSeen, { fx, fz, x: kartAt.x, y: kartAt.y, z: kartAt.z });
    for (const { ahead, entity, models, reach, starts } of nearDrawings) {
      const [cx, cy, cz] = [kartAt.x + fx * ahead, kartAt.y, kartAt.z + fz * ahead];
      let [first, last] = [-1, -1];
      for (let k = 0; k < models.length; k++) {
        const { at } = models[k]!;
        if ((at.x - cx) ** 2 + (at.y - cy) ** 2 + (at.z - cz) ** 2 > reach * reach) continue;
        if (first < 0) first = k;
        last = k;
      }
      // Off, too, where its run has no triangles (lanterns in the other finish only): a draw of nothing.
      const count = first < 0 ? 0 : starts[last + 1]! - starts[first]!;
      entity.enabled = count > 0;
      if (count === 0) continue;
      const primitive = entity.render!.meshInstances[0]!.mesh.primitive[0]!;
      primitive.base = starts[first]!;
      primitive.count = count;
    }
  };

  // Its beeches (BackRoadBeech), once its ground stands and its trees are
  // planted: each grown in a step, then drawn a finish a step as the park
  // draws it (bark, boughs and leaves in the course trees' own materials,
  // whose shaders the village's green has linked; its wood and boughs
  // casting shadows), shown whole from the step its last finish is drawn.
  // The hill hides them by their crowns' points; the distant view leaves
  // each one's tree out from the frame it shows (`beeches`).
  const beechesDue: Array<() => void> = [];
  // Its crowns' boughs: the course's crowns (createCourseTreeMaterials),
  // the park's shade trees' too, each kept spray drawn whole; the plain
  // boughs if the page could not make them.
  const crownMaterial = (finish: "bark" | "boughs" | "leaves") => (finish === "boughs" ? (trees!.crowns ?? trees!.boughs!) : trees![finish]!);
  const beechEntities: pc.Entity[] = [];
  const beechesShown: Array<[number, number]> = [];
  // Each of the river road's groups: its middle, its near and far
  // drawings, its trees, and where each tree's triangles lie in each
  // drawing's mesh (first index, count), so a group one of whose trees is
  // near draws that one near and the other far.
  const beechGroups: Array<{
    at: { x: number; y: number; z: number };
    entities: pc.Entity[];
    far: pc.Entity[];
    trees: Array<{ x: number; y: number; z: number }>;
  }> = [];
  const beechSpans = new Map<pc.Entity, Array<[number, number]>>();
  // And all the river road's beeches drawn afar in one mesh a finish, in
  // order along the road (their spans in beechSpans): the far trees ahead
  // of the kart, one run of them unless the kart is in the wood, are drawn
  // from it, a draw a finish, not two a group; those behind it, from their
  // groups' own, which the camera's view leaves out (a run of one mesh
  // cannot be left out in part).
  const beechesAfar: pc.Entity[] = [];
  /** Beeches' meshes of one finish, grown near or afar (`grown`), merged; with where each tree's triangles lie in it (first index, count). Null if it has none. */
  const mergeBeeches = (list: readonly BackRoadBeech[], grown: Map<number, ReturnType<typeof buildParkShadeTree>>, finish: "bark" | "boughs" | "leaves") => {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const spans: Array<[number, number]> = [];
    list.forEach(({ at, scale, seed, x, y, z }) => {
      const source = grown.get(seed)!.meshes[finish];
      const first = positions.length / 3;
      spans.push([indices.length, source.indices.length]);
      for (let i = 0; i < source.positions.length; i += 3) {
        const [px, py, pz] = [source.positions[i]! * scale, source.positions[i + 1]! * scale, source.positions[i + 2]! * scale];
        positions.push(at.x + x.x * px + y.x * py + z.x * pz, at.y + x.y * px + y.y * py + z.y * pz, at.z + x.z * px + y.z * py + z.z * pz);
        const [nx, ny, nz] = [source.normals[i]!, source.normals[i + 1]!, source.normals[i + 2]!];
        normals.push(x.x * nx + y.x * ny + z.x * nz, x.y * nx + y.y * ny + z.y * nz, x.z * nx + y.z * ny + z.z * nz);
      }
      for (const uv of source.uvs ?? []) uvs.push(uv);
      for (const color of source.colors ?? []) colors.push(color);
      for (const at of source.indices) indices.push(first + at);
    });
    if (indices.length === 0) return null;
    const mesh = createTreeMesh(app.graphicsDevice, {
      ...grown.get(list[0]!.seed)!.meshes[finish],
      ...(colors.length > 0 ? { colors } : {}),
      ...(uvs.length > 0 ? { uvs } : {}),
      indices,
      normals,
      positions,
    });
    meshes.push(mesh);
    return { mesh, spans };
  };
  /** A beeches' drawing of one finish, its mesh made by mergeBeeches, off until shown. */
  const addBeechEntity = (name: string, mesh: pc.Mesh, finish: "bark" | "boughs" | "leaves") => {
    const entity = new pc.Entity(name);
    entity.addComponent("render", { castShadows: finish !== "leaves", meshInstances: [new pc.MeshInstance(mesh, crownMaterial(finish))] });
    entity.enabled = false;
    root!.addChild(entity);
    return entity;
  };
  const queueBeeches = () => {
    // The village's a mesh a finish each, for its hill hides them one by
    // one; the river road's, which stand together in its wood, in groups.
    const size = river ? RIVER_ROAD_BEECHES : 1;
    const groups = Array.from({ length: Math.ceil(road!.beeches.length / size) }, (_, k) => road!.beeches.slice(k * size, (k + 1) * size));
    // Beeches of one seed are one tree, grown once (and the river road's
    // once more for afar).
    const bySeed = new Map<number, ReturnType<typeof buildParkShadeTree>>();
    const farBySeed = new Map<number, ReturnType<typeof buildParkShadeTree>>();
    const finishes = (["bark", "boughs", "leaves"] as const).filter((finish) => trees![finish]);
    for (const [index, group] of groups.entries()) {
      const drawn: pc.Entity[] = [];
      const farDrawn: pc.Entity[] = [];
      for (const { seed } of group) {
        if (bySeed.has(seed)) continue;
        bySeed.set(seed, null!);
        if (river) {
          // Grown a few lobes a step (growParkShadeTree), each step put back first until it is whole.
          for (const [grown, far] of [[bySeed, false], [farBySeed, true]] as const) {
            const growing = growParkShadeTree(seed, far);
            const grow = () => {
              beechStep = "growing";
              const step = growing.next();
              if (step.done) grown.set(seed, step.value);
              else beechesDue.unshift(grow);
            };
            beechesDue.push(grow);
          }
        } else
          beechesDue.push(() => {
            beechStep = "growing";
            bySeed.set(seed, buildParkShadeTree(seed));
          });
      }
      const steps = finishes.flatMap((finish) => (river ? [[finish, false], [finish, true]] : [[finish, false]]) as Array<[typeof finish, boolean]>);
      steps.forEach(([finish, afar], k) =>
        beechesDue.push(() => {
          beechStep = "drawing";
          const merged = mergeBeeches(group, afar ? farBySeed : bySeed, finish);
          if (merged) {
            const entity = addBeechEntity(`course-back-road-beech-${index + 1}-${finish}${afar ? "-far" : ""}`, merged.mesh, finish);
            beechSpans.set(entity, merged.spans);
            (afar ? farDrawn : drawn).push(entity);
          }
          if (k < steps.length - 1) return;
          // Whole: shown, its tree gone from the distant view, and the hill
          // looked at again before this frame draws.
          // (The river road's are shown by how near they are, showRiverRoad.)
          if (!river) drawn.forEach((entity) => (entity.enabled = true));
          beechEntities.push(...drawn);
          const sum = group.reduce((so, { at }) => add(so, at), { x: 0, y: 0, z: 0 });
          beechGroups.push({ at: { x: sum.x / group.length, y: sum.y / group.length, z: sum.z / group.length }, entities: drawn, far: farDrawn, trees: group.map(({ at }) => at) });
          // The river road's stand where the distant view has no tree.
          if (!river) beechesShown.push(...group.map((beech) => beech.tree));
          shown.s = Number.NaN;
        }),
      );
    }
    // The river road's, all afar, a finish a step once every group is drawn.
    if (!river) return;
    for (const finish of finishes) {
      beechesDue.push(() => {
        beechStep = "drawing afar";
        const merged = mergeBeeches(road!.beeches, farBySeed, finish);
        if (!merged) return;
        const entity = addBeechEntity(`course-back-road-beeches-far-${finish}`, merged.mesh, finish);
        beechSpans.set(entity, merged.spans);
        beechesAfar.push(entity);
        shown.s = Number.NaN;
      });
    }
  };
  // What the last beech step did, for its timing's label.
  let beechStep = "growing";
  const buildBeech = () => {
    const started = performance.now();
    beechesDue.shift()!();
    timings.push(performance.now() - started);
    timingKinds.push(`beeches ${beechStep}`);
  };

  const buildSlice = (index: number) => {
    const started = performance.now();
    const { boxes, drawn, slabs } = road!.slice(index);
    const at = road!.slices[index]!.s[0];
    for (const slab of slabs) pending.push({ at, body: () => addSlab(slab), slice: index });
    const shapes: BackRoadGeometry = { colors: [], indices: [], normals: [], positions: [], uvs: [], uvs1: [] };
    const shapesFar: BackRoadGeometry = { colors: [], indices: [], normals: [], positions: [], uvs: [], uvs1: [] };
    const shapesAcross = emptyGeometry();
    const chunk = chunks[road!.chunkOf[index]!]!;
    const standing: readonly BackRoadBox[] = pipe ? openPipe(boxes, index) : boxes;
    standing.forEach((item: BackRoadBox) => {
      const body = { at, body: () => addBoxSolid(item), slice: index };
      // A road model's solids wait for its file, and go if it never comes:
      // but for the pipe's bars, solid at once, so no kart is ever shut in
      // the pipe when they come; drawn plain from their boxes until their
      // screen's model is drawn (a mesh of their own, swapped for it), or
      // with their chunk's own if its file has already failed.
      const bar = standsWithoutFile(item);
      const waits = item.model !== undefined && waitsForFile(item.model) && !bar;
      if (item.kind !== "drawn" && !waits) pending.push(body);
      else if (item.kind !== "drawn" && roadModels === "loading") held.push({ ...body, item });
      if (bar && !barsModelled) addBackRoadBox(roadModels === "failed" && !screen ? shapes : chunk.bars, item);
      if (item.hidden) return;
      if (pipe && crossesPipe(item.name)) return addBackRoadBox(shapesAcross, item);
      if (item.lod !== "far") addBackRoadBox(shapes, item);
      if (item.lod !== "near" && chunk.far) addBackRoadBox(shapesFar, item);
    });
    chunk.across.push(shapesAcross);
    chunk.built.push(drawn.built, shapes);
    if (chunk.far) chunk.builtFar.push(drawn.built, shapesFar);
    chunk.orchard.push(drawn.orchard);
    chunk.grass.push(drawn.grass);
    chunk.gives.push(drawn.gives);
    chunk.left -= 1;
    timings.push(performance.now() - started);
    timingKinds.push(`slice ${index}`);
    // A finished chunk's meshes are their own steps, from the next turn.
    if (chunk.left === 0) meshesDue.push([road!.chunkOf[index]!, 0]);
  };
  /**
   * A slice's boxes with the pipe open: without the feet a kart coming in
   * off its line would meet;
   * the short pipe's planks drawn back from its bore, dark behind the
   * sections that line it; and, in its mouth's own slice, the way in.
   */
  const openPipe = (boxes: readonly BackRoadBox[], index: number) => {
    const { inside } = road!.pipe;
    const back = 0.03;
    const kept = boxes
      .filter((item) => !isMouthFoot(item.name))
      .map((item) =>
        /-road-pipe-drawn-\d+$/.test(item.name)
          ? { ...item, center: add(item.center, item.up, -back / 2), halfExtents: { ...item.halfExtents, y: item.halfExtents.y - back / 2 } }
          : item);
    const mouth = road!.toRoad(inside.origin).s;
    if (road!.sliceOfBox(mouth) !== index) return kept;
    const groundAt = (z: number) => {
      const { above, s, t } = road!.toRoad(fromPipe(inside, 0, 0, z));
      return road!.height(s, t) - above;
    };
    return [...kept, ...pipeWayIn(inside, river ? "river" : "back", groundAt), ...(lane ? [pipeDrainPlate(lane)] : [])];
  };
  // What stands across the pipe's inside, and what is drawn across it, on this side (PipeMouth).
  let shell: pc.Entity | null = null;
  let beyond: pc.Entity | null = null;
  // The screen across the pipe's mouth, where it can open: its bars' solids
  // while it is shut; all that is drawn of it, turned about its top edge; and
  // the solid it is once it hangs open.
  let screen: { hinge: pc.Entity; hung: pc.Entity; shut: pc.Entity; turn: (degrees: number) => void } | null = null;
  // How long it has been opening, in seconds; null while it has never been opened.
  let swung: number | null = null;
  // Whether it is open to this page's kart, for good; and, until it is,
  // whether it is held open for a rival's, which this page's cannot follow in.
  let isOpen = false;
  let isHeld = false;
  const hangScreen = () => {
    const model: BackRoadModel = road!.models.find(({ model }) => model === "pipe-screen")!;
    const bar = road!.boxes.find(standsWithoutFile)!;
    const { size } = COURSE_MODELS["pipe-screen"];
    // Its own axes: across, up, and out of the mouth.
    const { at, x: right, y: up, z: out } = model;
    const top = add(at, up, size.y);
    const [hinge, hung, shut] = ["hinge", "hung", "shut"].map((name) => new pc.Entity(`course-back-road-pipe-screen-${name}`)) as [pc.Entity, pc.Entity, pc.Entity];
    for (const entity of [hinge, hung, shut]) root!.addChild(entity);
    hung.enabled = false;
    addAlone({ ...bar, center: add(top, out, size.y / 2), forward: out, halfExtents: { x: size.x / 2, y: size.z / 2, z: size.y / 2 }, name: `${river ? "river" : "back"}-road-pipe-screen`, right, up }, hung);
    // From hanging down to standing straight out.
    const axis = cross({ x: -up.x, y: -up.y, z: -up.z }, out);
    const axle = new pc.Vec3(axis.x, axis.y, axis.z);
    const from = new pc.Vec3(top.x, top.y, top.z);
    const turned = new pc.Quat();
    screen = {
      hinge,
      hung,
      shut,
      turn(degrees) {
        turned.setFromAxisAngle(axle, degrees);
        hinge.setLocalRotation(turned);
        // What hangs on it is drawn in course coordinates, so it turns about the top edge there.
        hinge.setLocalPosition(turned.transformVector(from).mulScalar(-1).add(from));
      },
    };
    swingScreen(0);
  };
  /**
   * Moves the screen on, if it is opening, or shutting again behind a rival.
   * Opened to this page's kart, its bars stop nothing from the first, and it
   * is solid again where it comes to hang.
   */
  const swingScreen = (seconds: number) => {
    if (swung === null || !screen || screen.hung.enabled) return;
    const opening = isOpen || isHeld;
    swung = opening ? swung + seconds : Math.max(0, Math.min(swung, PIPE_SCREEN.seconds) - seconds);
    screen.shut.enabled = !isOpen;
    screen.turn(swingPipeScreen(swung));
    screen.hung.enabled = isOpen && swung >= PIPE_SCREEN.seconds;
    // Shut again, it hangs still.
    if (!opening && swung === 0) swung = null;
  };
  // When `frame` last moved it.
  let screenSeconds = Number.NaN;
  // The steps that lay the pipe's inside, if this road is the race's first; and whether its model is still to be drawn.
  let pipeDue: Array<() => void> = [];
  let pipeModelDue = false;
  const setOutPipe = () => {
    if (!pipe || !road) return;
    mouth = {
      beyond: beyond!,
      frame: road.pipe.inside,
      friction: PHYSICS.concrete.friction,
      rollingFriction: COURSE_ROLLING_FRICTION,
      shell: shell!,
      surface: surfaceName("concrete"),
    };
    hangScreen();
    pipeModelDue = !pipe.modelled;
    if (!pipe.frame) pipeDue = pipe.lay(mouth);
  };
  const buildPipe = () => {
    const started = performance.now();
    if (pipeDue.length > 0) pipeDue.shift()!();
    else {
      pipeModelDue = false;
      if (roadModels === "loaded") pipe!.useModel((river ? getRiverRoadModelMesh("pipe-section") : getCourseModelMesh("pipe-section")).meshes.mineral);
    }
    timings.push(performance.now() - started);
    timingKinds.push("pipe");
  };
  const meshesDue: Array<[number, number]> = [];
  // A chunk's meshes are a step each (its built things', its orchard lawn's
  // and the lawn giving way, its grass's, the way's fence's), so none takes a frame's budget.
  const buildMeshes = ([number, part]: [number, number]) => {
    const started = performance.now();
    if (number < 0) {
      addMesh("course-back-road-ring", [road!.ring.drawn, road!.ring.gapsMeadow], grass[0]!);
      addMesh("course-back-road-ring-gaps", [road!.ring.gapsLawn], grass[1]!);
      meshTimings.push(performance.now() - started);
      return;
    }
    const chunk = chunks[number]!;
    const keep = (entity: pc.Entity | null) => {
      if (entity) chunk.entities.push(entity);
      return entity;
    };
    if (part === 0) {
      const near = keep(addMesh(`course-back-road-${number + 1}`, chunk.built, mineral));
      if (chunk.far) {
        const far = keep(addMesh(`course-back-road-${number + 1}-far`, chunk.builtFar, mineral));
        chunk.far = { far, near };
      }
      if (pipe) addMesh(`course-back-road-${number + 1}-across-pipe`, chunk.across, mineral, false, beyond!);
      // The pipe's plain bars, unless their screen's model is drawn already.
      const bars = barsModelled ? null : keep(addMesh(`course-back-road-${number + 1}-bars`, [chunk.bars], mineral, false, screen?.hinge));
      if (bars) plainBars.push(bars);
      chunk.across = [];
      chunk.built = [];
      chunk.builtFar = [];
      chunk.bars = emptyGeometry();
      meshesDue.unshift([number, 1]);
    } else if (part === 1) {
      keep(addMesh(`course-back-road-orchard-${number + 1}`, chunk.orchard, orchardGrass));
      keep(addMesh(`course-back-road-lawn-gives-${number + 1}`, chunk.gives, grass[1]!));
      chunk.orchard = [];
      chunk.gives = [];
      meshesDue.unshift([number, 2]);
    } else if (part === 2) {
      keep(addMesh(`course-back-road-grass-${number + 1}`, chunk.grass, grass[0]!));
      chunk.grass = [];
      if (road!.chunkOf[road!.sliceOfBox(road!.wayFence.s)] === number) meshesDue.unshift([number, 3]);
    } else {
      // The way's fence, shown and hidden with the chunk its solids stand in.
      const { panels, posts } = road!.wayFence;
      keep(addFenceMesh("course-back-road-way-fence-posts", posts, fence.steel));
      keep(addFenceMesh("course-back-road-way-fence-mesh", panels, fence.mesh));
    }
    // What is shown is chosen again for the new meshes, though the kart has not moved.
    shown.s = Number.NaN;
    meshTimings.push(performance.now() - started);
  };
  const meshTimings: number[] = [];
  // The ring outside the fence: its slices among the road's, by distance
  // from the gate; drawn as one mesh once it all stands.
  let nextRing = 0;
  // The ground's slabs and the boxes' bodies waiting to be added, a batch a
  // step; each with the road distance it stands at, and its slice.
  const pending: Array<{ at: number; body: () => void; slice: number }> = [];
  // The road's own models' files (BACK_ROAD_MODELS), loaded once it starts,
  // and the solids of those models held until they come.
  let roadModels: "loading" | "loaded" | "failed" = "loading";
  const held: Array<(typeof pending)[number] & { item: BackRoadBox }> = [];
  /**
   * Whether a model's solid stands at once, drawn plain from its box until
   * the model is, and for good if its file never comes: the pipe's bars
   * (the river road's, and the village's at the halt), so the pipe is
   * never left open, nor a kart in it shut in.
   */
  const standsWithoutFile = (item: BackRoadBox) => item.name.startsWith("river-road-pipe-bar-") || item.name.startsWith("back-road-pipe-bar-");
  // Whether the bars' screen's model is drawn; until then, the meshes of their plain look.
  let barsModelled = false;
  const plainBars: pc.Entity[] = [];
  /** Their screen's model drawn: the bars' plain look goes, their solids stay. */
  const dropPlainBars = () => {
    barsModelled = true;
    for (const entity of plainBars.splice(0)) {
      for (const chunk of chunks) {
        const at = chunk.entities.indexOf(entity);
        if (at >= 0) chunk.entities.splice(at, 1);
      }
      const mesh = entity.render!.meshInstances[0]!.mesh;
      entity.destroy();
      meshes.splice(meshes.indexOf(mesh), 1);
      mesh.destroy();
    }
  };
  /** Whether a model's file, one of the road's own, has not come: all the river road's are. */
  const waitsForFile = (model: CourseModel) => (river || isBackRoadModel(model)) && roadModels !== "loaded";
  /**
   * Loads the road's own models' files; their solids join with them. If they
   * fail, neither is there, never a wall no one can see (but for the bars,
   * which stand drawn plain). Nothing is done once the scene is destroyed.
   */
  const loadRoadModels = (load: Promise<void>) => {
    const own = root;
    void load.then(
      () => {
        // Too late for a road that stands without them.
        if (!own || root !== own || roadModels !== "loading") return;
        roadModels = "loaded";
        pending.push(...held.splice(0));
        pending.sort((a, b) => a.at - b.at);
      },
      () => {
        if (own && root === own) goWithoutModels();
      },
    );
  };
  /** The road stands with what it has, for good: its models' files failed, or are waited for no longer. */
  const goWithoutModels = () => {
    if (roadModels !== "loading") return;
    roadModels = "failed";
    held.length = 0;
  };
  const BODY_BATCH = 20;
  const BODY_BUDGET = 2.5;
  const addPending = () => {
    const started = performance.now();
    // At most a batch, and no more once BODY_BUDGET has gone (a drain
    // bar's few bodies cost far more than plain slabs).
    const batch: typeof pending = [];
    while (pending.length > 0 && batch.length < BODY_BATCH && (batch.length === 0 || performance.now() - started < BODY_BUDGET)) {
      const waiting = pending.shift()!;
      waiting.body();
      batch.push(waiting);
    }
    timings.push(performance.now() - started);
    timingKinds.push(`bodies at ${batch[0]?.at.toFixed(0)}`);
  };
  const buildRing = (index: number) => {
    const started = performance.now();
    road!.ring.slices[index]!.slabs.forEach(addSlab);
    timings.push(performance.now() - started);
    timingKinds.push(`ring ${index}`);
    // Its mesh is a step of its own, after its last slice.
    if (index === road!.ring.slices.length - 1) meshesDue.push([-1, 0]);
  };
  const buildWater = () => {
    const started = performance.now();
    // Worked out in one step, made a mesh in the next.
    if (!waterMade && water && road?.kind === "river") {
      const made = road.water();
      waterMade = { ...made, uvs1: made.uvs };
    } else {
      if (waterMade) addMesh("course-river-road-water", [waterMade], water!);
      waterMade = null;
      waterDue = false;
    }
    timings.push(performance.now() - started);
    timingKinds.push("water");
  };
  // The lamps are two steps: their drawing, then their real lights.
  let lampsDrawn = false;
  const buildLamps = () => {
    const started = performance.now();
    const on = lampLight?.on ?? 0;
    const lighting = lampsDrawn;
    if (road?.kind !== "river" || !lampMaterial) lampsDue = false;
    else if (!lampsDrawn) {
      const placed: RiverRoadLamp[] = road.lamps.slice(0, RIVER_ROAD_LAMP_MOST).map(({ foot, low, s, t }) => {
        const up = road!.upAt(s, t);
        const headHeight = foot + riverRoadLampHead(low);
        return { foot: road!.point(s, t, foot), head: road!.point(s, t, headHeight), headHeight, low, s, t, up };
      });
      addMesh("course-river-road-lamps", [buildRiverRoadLampGeometry(placed)], lampMaterial);
      lampHeads = placed.map((lamp) => lamp.head);
      lampPainted = new Float32Array(placed.length).fill(1);
      lampDim = Float32Array.from(placed, (lamp) => (lamp.low ? RIVER_ROAD_LAMP.lowLight : 1));
      placed.forEach((lamp, k) => lampPools.set([lamp.s, lamp.t, lamp.headHeight, lampDim[k]!], k * 4));
      const ground = grass[0]!;
      ground.setParameter("uLamps[0]", lampPools);
      ground.setParameter("uLampCount", placed.length);
      ground.setParameter("uLampLight", [...riverRoadLampLight((lampLight?.lux ?? 0) * on), on > 0 ? RIVER_ROAD_LAMP.range : 0]);
      lampsDrawn = true;
      // By day the lamps are off, and no light is made.
      if (on <= 0) lampsDue = false;
    } else {
      lampsDue = false;
      for (let k = 0; k < RIVER_ROAD_LAMP.lights; k++) {
        const entity = new pc.Entity(`course-river-road-lamp-light-${k + 1}`);
        entity.addComponent("light", {
          affectDynamic: true,
          affectLightmapped: false,
          castShadows: false,
          color: new pc.Color(0, 0, 0),
          falloffMode: pc.LIGHTFALLOFF_INVERSESQUARED,
          intensity: 1,
          range: RIVER_ROAD_LAMP.range,
          type: "omni",
        });
        root!.addChild(entity);
        lampLights.push({ entity, hold: { lamp: -1, weight: 0 } });
      }
    }
    timings.push(performance.now() - started);
    timingKinds.push(lighting ? "lamps lights" : "lamps");
  };
  /** Moves the lamps' real lights to those nearest the kart, fading, and paints the rest's pools. */
  const moveLampLights = (kartAt: { x: number; y: number; z: number }, seconds: number) => {
    if (lampLights.length === 0) return;
    const step = Number.isNaN(lampSeconds) ? 0 : Math.min(Math.max(seconds - lampSeconds, 0), 0.1);
    lampSeconds = seconds;
    chooseLampLights(lampHeads, kartAt, lampLights.map(({ hold }) => hold), step, lampPainted);
    const light = riverRoadLampLight((lampLight?.lux ?? 0) * (lampLight?.on ?? 0));
    for (const { entity, hold } of lampLights) {
      const share = hold.lamp >= 0 ? hold.weight * lampDim[hold.lamp]! : 0;
      if (hold.lamp >= 0) {
        const at = lampHeads[hold.lamp]!;
        entity.setPosition(at.x, at.y, at.z);
      }
      lampColor ??= new pc.Color();
      lampColor.set(light[0] * share, light[1] * share, light[2] * share);
      entity.light!.color = lampColor.gamma();
    }
    lampPainted.forEach((share, k) => (lampPools[k * 4 + 3] = share * lampDim[k]!));
    grass[0]!.setParameter("uLamps[0]", lampPools);
  };
  const buildModels = () => {
    const started = performance.now();
    const [group, finish] = modelsDue.shift()!;
    addModels(group, finish);
    timings.push(performance.now() - started);
    timingKinds.push(`models ${group} ${finish}`);
  };

  // The meadow (course-back-road-meadow.ts): its ground, a node a metre
  // over its grid (the village's MEADOW_GRID; the river road's from its
  // start to its end, as wide), worked out a few rows a step, nearest the
  // kart first; each node its course position, its height above the
  // floor, and how tall the meadow stands there.
  let grid: { s: readonly [number, number]; t: readonly [number, number] } = MEADOW_GRID;
  let gridS = MEADOW_GRID.s[1] - MEADOW_GRID.s[0] + 1;
  const gridT = MEADOW_GRID.t[1] - MEADOW_GRID.t[0] + 1;
  let gridPlace: Float32Array;
  let gridHeight: Float32Array;
  let gridStand: Float32Array;
  let gridRows: Uint8Array;
  let gridLeft = river ? 0 : gridS;
  /** Sets out the meadow's grid, its ground all still to be worked out. */
  const setOutGrid = (from: number, to: number) => {
    grid = { s: [from, to], t: MEADOW_GRID.t };
    gridS = to - from + 1;
    gridPlace = new Float32Array(gridS * gridT * 3);
    gridHeight = new Float32Array(gridS * gridT);
    gridStand = new Float32Array(gridS * gridT);
    gridRows = new Uint8Array(gridS);
    gridLeft = gridS;
  };
  // Bumped as rows are worked out, so the window takes them.
  let gridVersion = 0;
  const fenceReach = COURSE_CLEARING_FENCE.radius + 0.3;
  const buildGridRow = (row: number) => {
    const s = grid.s[0] + row;
    for (let column = 0; column < gridT; column++) {
      const t = grid.t[0] + column;
      const index = row * gridT + column;
      if (road?.kind === "river") {
        const h = road.drawnHeight(s, t);
        const p = road.point(s, t, h);
        gridPlace.set([p.x, p.y, p.z], index * 3);
        gridHeight[index] = h;
        gridStand[index] = road.meadowStand(s, t);
        continue;
      }
      // On the ring, its blades stand on its drawn top.
      const h = lane!.drawnHeight(s, t) + lane!.ring.liftAt(s, t);
      const p = lane!.point(s, t, h);
      gridPlace.set([p.x, p.y, p.z], index * 3);
      gridHeight[index] = h;
      const c = lane!.clearingAt(s, t);
      let stand = 1;
      if (Math.hypot(c.a, c.s) < fenceReach) stand = 0;
      else if (s >= BACK_ROAD.levelAt - BACK_ROAD.blend || Math.abs(t) <= BACK_ROAD.level + BACK_ROAD.blend) {
        const surface = lane!.surfaceAt(s, t);
        stand = surface === "meadow" ? 1 : surface === "lawn" ? BACK_ROAD_MEADOW.short : 0;
        if (surface === "short-grass" && s < BACK_ROAD.levelAt) stand = BACK_ROAD_MEADOW.short;
      }
      gridStand[index] = stand;
    }
    gridRows[row] = 1;
    gridLeft -= 1;
    gridVersion += 1;
  };
  /** Works out the meadow's next rows, nearest `nearS` first, while `budgetMs` lasts (one at least). */
  const growGrid = (budgetMs: number, nearS: number | null) => {
    if (gridLeft === 0) return;
    const started = performance.now();
    // Kept on the grid: a kart still in the village is short of its first row, and the search must reach its last.
    const centre = nearS === null ? 0 : Math.min(gridS - 1, Math.max(0, Math.round(nearS) - grid.s[0]));
    do {
      let row = -1;
      for (let reach = 0; reach < gridS && row < 0; reach++) {
        for (const candidate of [centre + reach, centre - reach]) {
          if (candidate >= 0 && candidate < gridS && gridRows[candidate] === 0) {
            row = candidate;
            break;
          }
        }
      }
      if (row < 0) break;
      buildGridRow(row);
    } while (gridLeft > 0 && performance.now() - started < budgetMs);
    timings.push(performance.now() - started);
    timingKinds.push("meadow");
  };
  // The meadow's draw, and the window of its ground about the kart.
  let meadow: { entity: pc.Entity; material: pc.StandardMaterial; texture: pc.Texture; texels: Float32Array } | null = null;
  const windowAt = { inPipe: false, s: Number.NaN, t: Number.NaN, version: -1 };
  const meadowWindow = new Float32Array(4);
  const meadowKart = new Float32Array(4);
  const here = { above: 0, s: 0, t: 0 };
  const ahead = { above: 0, s: 0, t: 0 };
  const seen = { above: 0, s: 0, t: 0 };
  const buildMeadow = () => {
    const started = performance.now();
    const texture = new pc.Texture(app.graphicsDevice, {
      addressU: pc.ADDRESS_CLAMP_TO_EDGE,
      addressV: pc.ADDRESS_CLAMP_TO_EDGE,
      format: pc.PIXELFORMAT_RGBA32F,
      height: MEADOW_WINDOW,
      magFilter: pc.FILTER_NEAREST,
      minFilter: pc.FILTER_NEAREST,
      mipmaps: false,
      name: "course-back-road-meadow-ground",
      width: MEADOW_WINDOW,
    });
    const texels = texture.lock() as Float32Array;
    texels.fill(-1);
    texture.unlock();
    const material = createMeadowMaterial(document, texture, river);
    linkUnseen([material]);
    const patch = getMeadowPatchGeometry(river ? RIVER_ROAD_MEADOW : BACK_ROAD_MEADOW);
    const mesh = new pc.Mesh(app.graphicsDevice);
    mesh.setPositions(patch.positions);
    // Its normals are the ground's, found in the shader; these only ask for lighting.
    const normals = new Float32Array(patch.positions.length);
    for (let index = 1; index < normals.length; index += 3) normals[index] = 1;
    mesh.setNormals(normals);
    mesh.setColors(patch.colors);
    mesh.setIndices(patch.indices);
    mesh.update();
    meshes.push(mesh);
    const instance = new pc.MeshInstance(mesh, material);
    // Its blades are placed in the shader, about the kart: never culled by its own bounds.
    instance.cull = false;
    const entity = new pc.Entity("course-back-road-meadow");
    entity.addComponent("render", { castShadows: false, meshInstances: [instance], receiveShadows: true });
    entity.enabled = false;
    root!.addChild(entity);
    meadow = { entity, material, texture, texels: texture.lock() as Float32Array };
    setShadeless(material, shadeless.seed, shadeless.cells, shadeless.treeCells);
    texture.unlock();
    timings.push(performance.now() - started);
    timingKinds.push("meadow patch");
  };
  let meadowDue = false;
  // The trees it adds beyond its own ground, planted a strip a step
  // (ROAD_TREE_STRIPS), and with those on its ground (`addedTrees`) handed
  // to the distant view once all stand; and the single trees' cells it
  // leaves with no tree (its own, and those within ROAD_TREES.near of it
  // where none sensibly stands), whose shade neither its grass nor the
  // land paints.
  let treeStrips: Array<{ axial: readonly [number, number]; across: readonly [number, number] }> = [];
  const treesBeyond: number[] = [];
  const bareCells: Array<[number, number]> = [];
  const treeCells: NonNullable<RoadTreePlanting["cells"]> = [];
  let plantedStrips: typeof treeStrips = [];
  let roadTrees: {
    added: Float32Array;
    seed: number;
    shadeless: Array<[number, number]>;
    treeCells: { box: [number, number, number, number]; texture: pc.Texture };
  } | null = null;
  /** A road's record of the single trees' cells (getRoadTreeCells), as the texture its shaders read. */
  const createTreeCells = ({ box, data }: ReturnType<typeof getRoadTreeCells>) => ({
    box,
    texture: new pc.Texture(app.graphicsDevice, {
      addressU: pc.ADDRESS_CLAMP_TO_EDGE,
      addressV: pc.ADDRESS_CLAMP_TO_EDGE,
      format: pc.PIXELFORMAT_RGBA8,
      height: box[3],
      levels: [data],
      magFilter: pc.FILTER_NEAREST,
      minFilter: pc.FILTER_NEAREST,
      mipmaps: false,
      name: "course-back-road-tree-cells",
      width: box[2],
    }),
  });
  const plantTrees = (region: (typeof treeStrips)[number]) => {
    const started = performance.now();
    const run = { ...lane!.treeRun, cells: [] as NonNullable<RoadTreePlanting["cells"]> };
    const planted = plantCourseTrees(document, region, run);
    for (let i = 0; i < planted.length; i += 8) {
      const { s, t } = lane!.toRoadPlan(planted[i]!, planted[i + 1]!);
      if (!lane!.onGround(s, t)) treesBeyond.push(...planted.subarray(i, i + 8));
    }
    for (const each of run.cells) {
      treeCells.push(each);
      if (each.bare) bareCells.push(each.cell);
    }
    if (treeStrips.length === 0) {
      const cells = [...lane!.shadeless, ...bareCells].filter(
        (cell, k, all) => all.findIndex((other) => other[0] === cell[0] && other[1] === cell[1]) === k,
      );
      shadeless.cells = cells;
      // Its record of the single trees' cells, so each shade lies under its tree.
      const kept = createTreeCells(getRoadTreeCells(plantedStrips, shadeless.seed, treeCells, cells));
      shadeless.treeCells = kept;
      for (const material of grass) setShadeless(material, shadeless.seed, cells, shadeless.treeCells);
      if (meadow) setShadeless(meadow.material, shadeless.seed, cells, shadeless.treeCells);
      const added = new Float32Array(lane!.addedTrees.length + treesBeyond.length);
      added.set(lane!.addedTrees);
      added.set(treesBeyond, lane!.addedTrees.length);
      roadTrees = { added, seed: shadeless.seed, shadeless: cells, treeCells: kept };
    }
    timings.push(performance.now() - started);
    timingKinds.push("trees");
  };
  /** Fills the window about road node (s, t) from the meadow's ground. */
  const fillWindow = (s: number, t: number) => {
    const { texels, texture } = meadow!;
    const inPipe = pipe?.cameraIn ?? false;
    // Where the pipe's inside is drawn no blade stands across it: to a camera
    // in it, all along, as it runs on over the meadow; to one outside, just
    // behind its mouth, where one stands between the channel and the bank.
    const [wide, deep] = inPipe ? [1.5, pipe!.end + 2] : [1.1, 1.2];
    const isOverPipe = (ground: Vector3) => {
      const { x, z } = toPipe(road!.pipe.inside, ground, ground);
      return Math.abs(x) < wide && z > 0 && z < deep;
    };
    texture.lock();
    for (let y = 0; y < MEADOW_WINDOW; y++) {
      const row = s + y - grid.s[0];
      for (let x = 0; x < MEADOW_WINDOW; x++) {
        const column = t + x - grid.t[0];
        const texel = (y * MEADOW_WINDOW + x) * 4;
        if (row < 0 || row >= gridS || column < 0 || column >= gridT || gridRows[row] === 0) {
          texels[texel + 3] = -1;
          continue;
        }
        const index = row * gridT + column;
        texels[texel] = gridPlace[index * 3]!;
        texels[texel + 1] = gridPlace[index * 3 + 1]!;
        texels[texel + 2] = gridPlace[index * 3 + 2]!;
        const across = pipe !== null && isOverPipe({ x: texels[texel]!, y: texels[texel + 1]!, z: texels[texel + 2]! });
        texels[texel + 3] = across ? 0 : gridStand[index]!;
      }
    }
    texture.unlock();
    windowAt.inPipe = inPipe;
    windowAt.s = s;
    windowAt.t = t;
    windowAt.version = gridVersion;
  };

  /** Moves the meadow with the kart (its course position and heading) and the chase camera, and sways it. */
  const moveMeadow = (kartAt: { x: number; y: number; z: number }, kartForward: { x: number; y: number; z: number }, cameraAt: { x: number; y: number; z: number }, seconds: number) => {
    road!.toRoadInto(kartAt.x, kartAt.y, kartAt.z, here);
    if (meadow) {
      const onRoad = here.s > grid.s[0] + 5 && here.s < grid.s[1] - 5 && Math.abs(here.t) < grid.t[1] + 10;
      meadow.entity.enabled = onRoad;
      if (onRoad) {
        const cellS = Math.floor(here.s);
        const cellT = Math.floor(here.t);
        const half = MEADOW_WINDOW / 2;
        if (Number.isNaN(windowAt.s) || Math.abs(cellS - (windowAt.s + half)) > 3 || Math.abs(cellT - (windowAt.t + half)) > 3) fillWindow(cellS - half, cellT - half);
        else if (windowAt.version !== gridVersion || windowAt.inPipe !== (pipe?.cameraIn ?? false)) fillWindow(windowAt.s, windowAt.t);
        road!.toRoadInto(kartAt.x + kartForward.x * 0.5, kartAt.y + kartForward.y * 0.5, kartAt.z + kartForward.z * 0.5, ahead);
        road!.toRoadInto(cameraAt.x, cameraAt.y, cameraAt.z, seen);
        const ds = ahead.s - here.s;
        const dt = ahead.t - here.t;
        const heading = Math.hypot(ds, dt) || 1;
        meadowWindow[0] = windowAt.s;
        meadowWindow[1] = windowAt.t;
        meadowWindow[2] = here.s;
        meadowWindow[3] = here.t;
        meadowKart[0] = ds / heading;
        meadowKart[1] = dt / heading;
        meadowKart[2] = seen.s;
        meadowKart[3] = seen.t;
        meadow.material.setParameter("uMeadowWindow", meadowWindow);
        meadow.material.setParameter("uMeadowKart", meadowKart);
        meadow.material.setParameter("uMeadowTime", seconds % 1000);
      }
    }
  };

  // What a kart cannot see: a chunk wholly beyond the hill from the
  // kart's eye. The hill along the road is the lowest of the meadow's
  // ground across it at each row; a chunk is hidden when, from a point
  // 2 m over the kart, every sight line to points 4 m over its highest
  // ground passes at least half a metre below the hill somewhere between.
  const HIDE = { eye: 2, margin: 0.5, over: 4, step: 2 };
  let hill: { at: Float32Array; up: Float32Array; s: number[] } | null = null;
  let targets: Array<{ at: Float32Array; s: number[] }> = [];
  const shown = { s: Number.NaN, t: Number.NaN };
  const buildHill = () => {
    const started = performance.now();
    const rows: number[] = [];
    for (let s = MEADOW_GRID.s[0]; s <= MEADOW_GRID.s[1]; s += HIDE.step) rows.push(s);
    const at = new Float32Array(rows.length * 3);
    const up = new Float32Array(rows.length * 3);
    rows.forEach((s, k) => {
      const row = s - MEADOW_GRID.s[0];
      let lowest = 0;
      for (let column = 1; column < gridT; column++) if (gridHeight[row * gridT + column]! < gridHeight[row * gridT + lowest]!) lowest = column;
      at.set(gridPlace.subarray((row * gridT + lowest) * 3, (row * gridT + lowest) * 3 + 3), k * 3);
      const u = lane!.upAt(s, 0);
      up.set([u.x, u.y, u.z], k * 3);
    });
    hill = { at, s: rows, up };
    // Each chunk's points to see: along it every 4 m, over its highest ground.
    const pointsOf = (from: number, to: number) => {
      const s: number[] = [];
      for (let x = Math.max(from, MEADOW_GRID.s[0]); x <= Math.min(to, MEADOW_GRID.s[1]); x += 4) s.push(x);
      const points = new Float32Array(s.length * 3);
      s.forEach((x, k) => {
        const row = Math.round(x) - MEADOW_GRID.s[0];
        let highest = 0;
        for (let column = 1; column < gridT; column++) if (gridHeight[row * gridT + column]! > gridHeight[row * gridT + highest]!) highest = column;
        const p = lane!.point(x, MEADOW_GRID.t[0] + highest, gridHeight[row * gridT + highest]! + HIDE.over);
        points.set([p.x, p.y, p.z], k * 3);
      });
      return { at: points, s };
    };
    // A beech's: the top of its crown, and its crown's widest round.
    const crowns = lane!.beeches.flatMap(({ at, scale, x, y, z }) =>
      [[0, 10.4, 0], [3.75, 6.75, 0], [-3.75, 6.75, 0], [0, 6.75, 3.75], [0, 6.75, -3.75]].map(([px, py, pz]) =>
        add(add(add(at, x, px! * scale), y, py! * scale), z, pz! * scale),
      ),
    );
    const beechTarget = { at: new Float32Array(crowns.flatMap((p) => [p.x, p.y, p.z])), s: crowns.map((p) => lane!.toRoad(p).s) };
    targets = [...chunks.map((chunk) => pointsOf(chunk.s[0], chunk.s[1])), beechTarget, ...modelEntities.map((models) => pointsOf(models.s[0], models.s[1]))];
    timings.push(performance.now() - started);
    timingKinds.push("hill");
  };
  /** Whether the hill hides `target`'s points from an eye at (x, y, z), road distance `eyeS`. */
  const hidden = (target: { at: Float32Array; s: number[] }, x: number, y: number, z: number, eyeS: number) => {
    const { at, s: rows, up } = hill!;
    for (let k = 0; k < target.s.length; k++) {
      const [cx, cy, cz] = [target.at[k * 3]!, target.at[k * 3 + 1]!, target.at[k * 3 + 2]!];
      const ts = target.s[k]!;
      const [from, to] = eyeS < ts ? [eyeS + 3, ts - 3] : [ts + 3, eyeS - 3];
      let blocked = false;
      const dx = cx - x;
      const dy = cy - y;
      const dz = cz - z;
      const length2 = dx * dx + dy * dy + dz * dz;
      for (let r = 0; r < rows.length && !blocked; r++) {
        if (rows[r]! < from || rows[r]! > to) continue;
        const [ox, oy, oz] = [at[r * 3]!, at[r * 3 + 1]!, at[r * 3 + 2]!];
        const u = Math.min(Math.max(((ox - x) * dx + (oy - y) * dy + (oz - z) * dz) / length2, 0), 1);
        const above = (ox - x - dx * u) * up[r * 3]! + (oy - y - dy * u) * up[r * 3 + 1]! + (oz - z - dz * u) * up[r * 3 + 2]!;
        if (above > HIDE.margin) blocked = true;
      }
      if (!blocked) return false;
    }
    return true;
  };

  /** Sets out a road's slices to be built, and the chunks they are drawn in. */
  const setOut = (found: BackRoad | RiverRoad) => {
    due = Array.from({ length: found.sliceCount }, (_, index) => index);
    // Those with a far drawing: any of whose boxes is drawn only far.
    const drawnFar = new Set(found.boxes.filter((box) => box.lod === "far").map((box) => found.chunkOf[found.sliceOfBox(box.s)]));
    chunks = Array.from({ length: found.chunkCount }, (_, k) => ({
      across: [],
      bars: emptyGeometry(),
      built: [],
      builtFar: [],
      entities: [],
      far: drawnFar.has(k) ? { far: null, near: null } : null,
      gives: [],
      grass: [],
      left: 0,
      orchard: [],
      s: [Infinity, -Infinity] as [number, number],
    }));
    found.chunkOf.forEach((chunk, index) => {
      const c = chunks[chunk]!;
      c.left += 1;
      c.s = [Math.min(c.s[0], found.slices[index]!.s[0]), Math.max(c.s[1], found.slices[index]!.s[1])];
    });
    setOutPipe();
  };
  /** Sets the village's road out to be built, and lays its asphalt. */
  const setOutLane = (found: BackRoad | null) => {
    road = lane = found;
    ({ coat, mineral } = kit());
    if (!found) return;
    grass.push(createBackRoadGrassMaterial(document, false, app.graphicsDevice), createBackRoadGrassMaterial(document, true, app.graphicsDevice));
    linkUnseen([...grass, asphalt, coat, mineral, orchardGrass, fence.mesh, fence.steel]);
    ({ seed: shadeless.seed, strips: treeStrips } = getRoadTreeStrips(document, found.treeRun, ROAD_TREE_STRIPS));
    plantedStrips = [...treeStrips];
    setOut(found);
    addMesh("course-back-road-asphalt", [found.asphalt()], asphalt);
    modelsDue.push(["crest", "mineral"], ["crest", "coat"], ["halt", "mineral"], ["halt", "coat"]);
    // The models' mesh files: the village's kit has loaded them; if not, they load now and are drawn once they have.
    if (!areCourseModelMeshesLoaded()) void loadCourseModelMeshes().catch(() => undefined);
    loadRoadModels(backRoadModels());
    gridPlace = new Float32Array(gridS * gridT * 3);
    gridHeight = new Float32Array(gridS * gridT);
    gridStand = new Float32Array(gridS * gridT);
    gridRows = new Uint8Array(gridS);
    meadowDue = true;
    if (trees) queueBeeches();
  };
  /** Sets the river road out to be built, with its record of the single trees' cells about it. */
  const setOutRiverRoad = (found: RiverRoad) => {
    road = found;
    setOut(found);
    setOutGrid(found.meadowFrom, found.meadowTo);
    meadowDue = true;
    lampsDue = true;
    const { cells, seed, strips } = found.treeCells;
    // A tree its path leaves no room for goes, and its shade with it.
    const bare = cells.filter(({ at }) => found.cleared.some((tree) => tree[0] === at[0] && tree[1] === at[1])).map(({ cell }) => cell);
    beechesShown.push(...found.cleared);
    const kept = createTreeCells(getRoadTreeCells(strips, seed, cells, bare));
    Object.assign(shadeless, { cells: bare, seed, treeCells: kept });
    for (const material of grass) setShadeless(material, seed, bare, kept);
    // The track widens to the path over its last meters.
    grass[1]!.setParameter("uGateway", [found.stations.gateway - 8, found.stations.gateway]);
    grass[0]!.setParameter("uApron", [found.apron.from, found.apron.to, found.apron.right, found.apron.left]);
    roadTrees = { added: found.addedTrees, seed, shadeless: bare, treeCells: kept };
    if (trees) queueBeeches();
  };
  /**
   * Works out the road, a step or a few a frame within its budget, or at once
   * for a kart set down beyond RIVER_ROAD_MADE, or already within
   * BACK_ROAD_AHEAD of the lane's gate; then sets it out to be built.
   */
  const makeRoad = (begun: number, budgetMs: number, kartAt?: { x: number; z: number }) => {
    const now =
      kartAt !== undefined &&
      (river ? Math.hypot(kartAt.x, kartAt.z) > RIVER_ROAD_MADE : gate !== null && Math.hypot(kartAt.x - gate.x, kartAt.z - gate.z) < BACK_ROAD_AHEAD);
    let last = 0;
    do {
      const stepBegun = performance.now();
      const step = making!.next();
      last = performance.now() - stepBegun;
      if (!step.done) {
        timings.push(last);
        timingKinds.push("working out");
        continue;
      }
      making = null;
      if (step.value?.kind === "river") setOutRiverRoad(step.value);
      else setOutLane(step.value);
      // Its last step, and the setting out that follows it at once.
      timings.push(performance.now() - stepBegun);
      timingKinds.push("working out");
    } while (making && (now || performance.now() - begun + last < budgetMs));
  };
  // Draws what of the river road the kart is near enough to see, looked at
  // again each time it has moved 2 m (or turned).
  const seenFrom = { x: Number.NaN, y: 0, z: 0, fx: 0, fz: 0 };
  const showRiverRoad = (found: RiverRoad, kartAt: { x: number; y: number; z: number }, kartForward: { x: number; y: number; z: number }) => {
    const off = (at: { x: number; y: number; z: number }) => Math.hypot(at.x - kartAt.x, at.y - kartAt.y, at.z - kartAt.z);
    if (Number.isNaN(shown.s)) seenFrom.x = Number.NaN;
    // Looked at again, too, once the kart has turned (25 degrees), for which beeches are ahead of it.
    const level = Math.hypot(kartForward.x, kartForward.z) || 1;
    const [fx, fz] = [kartForward.x / level, kartForward.z / level];
    if (off(seenFrom) < 2 && fx * seenFrom.fx + fz * seenFrom.fz > 0.9) return;
    Object.assign(seenFrom, { fx, fz, x: kartAt.x, y: kartAt.y, z: kartAt.z });
    shown.s = 0;
    chunks.forEach(({ entities, far }, chunk) => {
      let nearest = Infinity;
      found.chunkOf.forEach((of, slice) => {
        if (of === chunk) nearest = Math.min(nearest, found.awayFrom(slice, kartAt));
      });
      for (const entity of entities) entity.enabled = nearest < RIVER_ROAD_SEEN;
      if (far?.near && far.far) {
        far.near.enabled = nearest < RIVER_ROAD_DETAIL;
        far.far.enabled = nearest >= RIVER_ROAD_DETAIL && nearest < RIVER_ROAD_SEEN;
      }
    });
    // A group of models is drawn while the nearest of them is in sight.
    for (const { entities, group } of modelEntities) {
      let nearest = Infinity;
      for (const model of found.models) if (model.group === group) nearest = Math.min(nearest, off(model.at));
      for (const entity of entities) entity.enabled = nearest < RIVER_ROAD_SEEN;
    }
    // Each tree drawn near or afar; the far ones in sight and ahead of the
    // kart from the drawing of all of them afar, if one run of it.
    const near: boolean[] = [];
    const ahead: boolean[] = [];
    const seen: boolean[] = [];
    for (const { at, trees } of beechGroups) {
      for (const tree of trees) {
        near.push(off(tree) < RIVER_ROAD_BEECH_NEAR);
        ahead.push((tree.x - kartAt.x) * kartForward.x + (tree.z - kartAt.z) * kartForward.z > 0);
        seen.push(off(at) < RIVER_ROAD_SEEN);
      }
    }
    const run = near.flatMap((isNear, i) => (!isNear && seen[i] && ahead[i] ? [i] : []));
    const together = beechesAfar.length > 0 && run.length > 0 && run[run.length - 1]! - run[0]! === run.length - 1;
    /** Shows the run of `entity`'s trees (the first of which is tree `first`) that `wanted` picks: one run, of a pair or of all. */
    const show = (entity: pc.Entity, first: number, wanted: (i: number) => boolean) => {
      const picked = (beechSpans.get(entity) ?? []).filter((_, k) => wanted(first + k));
      entity.enabled = picked.length > 0;
      if (!entity.enabled) return;
      const primitive = entity.render!.meshInstances[0]!.mesh.primitive[0]!;
      primitive.base = Math.min(...picked.map(([at]) => at));
      primitive.count = picked.reduce((sum, [, count]) => sum + count, 0);
    };
    let first = 0;
    for (const { entities, far, trees } of beechGroups) {
      for (const entity of entities) show(entity, first, (i) => near[i]!);
      for (const entity of far) show(entity, first, (i) => !near[i] && seen[i]! && !(together && ahead[i]));
      first += trees.length;
    }
    for (const entity of beechesAfar) show(entity, 0, (i) => together && !near[i] && seen[i]! && ahead[i]!);
  };

  return {
    /** Whether its building has begun. */
    get started() {
      return root !== null;
    },
    /** Whether a kart at a course position is near enough its gate to start it; or, in the park, is out past its walls. */
    nears(kartAt: { x: number; z: number }) {
      if (river) return isOutsideParkWalls(document.enclosure, kartAt);
      return gate !== null && Math.hypot(kartAt.x - gate.x, kartAt.z - gate.z) < BACK_ROAD_NEAR;
    },
    /**
     * Whether an opponent at a course position starts it on this page: the
     * river road's, once one is out past the park's walls, so it never drives
     * over nothing drawn though this page's kart stays in the park. A village's
     * starts by its gate's opening, which every page hears.
     */
    opponentNears(opponentAt: { x: number; z: number }) {
      return river && isOutsideParkWalls(document.enclosure, opponentAt);
    },
    goWithoutModels,
    /** Whether all of it stands: its ground, its models (once their files load), and its meadow's ground. */
    get built() {
      return (
        road !== undefined && road !== null && due.length === 0 && nextRing >= road.ring.slices.length && meshesDue.length === 0 &&
        pending.length === 0 && roadTrees !== null && beechesDue.length === 0 &&
        !waterDue && !lampsDue && pipeDue.length === 0 && !(pipeModelDue && roadModels !== "loading") &&
        (river ? (modelsDue.length === 0 && nearDue.length === 0) || roadModels === "failed" : ((modelsDue.length === 0 || !areCourseModelMeshesLoaded()) && roadModels !== "loading" && gridLeft === 0 && meadow !== null && hill !== null))
      );
    },
    /** How many of its drawn meshes the hill, or their distance, hides from the kart now. */
    get hidden() {
      return [...chunks.flatMap((chunk) => chunk.entities), ...beechEntities, ...modelEntities.flatMap((models) => models.entities)].filter((entity) => !entity.enabled).length;
    },
    /** For tests: each of its meshes drawn last frame (in view), and its triangles. */
    get drawn() {
      const out: Array<[string, number]> = [];
      root?.forEach((node) => {
        if (!(node instanceof pc.Entity) || !node.enabled || !node.render) return;
        const seen = node.render.meshInstances.filter((instance) => instance.visibleThisFrame);
        if (seen.length > 0) out.push([node.name, seen.reduce((sum, instance) => sum + (instance.mesh.primitive[0]?.count ?? 0) / 3, 0)]);
      });
      return out;
    },
    /** The real lights on the river road's lamps now: each one's lamp (−1 for none) and how far it is faded in. */
    get lampLights() {
      return lampLights.map(({ hold }) => ({ ...hold }));
    },
    /**
     * Once its ground stands, drawn, and its trees are planted: the trees
     * it adds, as the distant view's instances, and the single trees'
     * cells it leaves without shade.
     */
    get trees() {
      const ground =
        road !== undefined && road !== null && due.length === 0 && nextRing >= road.ring.slices.length && meshesDue.length === 0 && pending.length === 0;
      return ground ? roadTrees : null;
    },
    /**
     * The distant trees (axial, across) whose places its beeches have taken,
     * from the step that drew them: the distant view leaves them out.
     */
    beeches: beechesShown as ReadonlyArray<readonly [number, number]>,
    /** The road's frame and shape, once started (null if the course has none). */
    get road() {
      return road ?? null;
    },
    /** Each slice's build time so far, ms. */
    timings,
    /** What each of `timings` was. */
    timingKinds,
    /** Each finished chunk's mesh build time, ms. */
    meshTimings,
    /**
     * Begins it: its shape is worked out, and all of it built, in `grow`.
     */
    start() {
      if (root) return;
      axes = new pc.Mat4();
      rotation = new pc.Quat();
      root = new pc.Entity("course-back-road");
      app.root.addChild(root);
      joined = createJoinedSolids(app, root);
      links = shaderLinks?.() ?? (ownLinks = createShaderLinks(app.graphicsDevice));
      pipe = openedPipe?.() ?? null;
      if (pipe) {
        shell = new pc.Entity("course-pipe-shell");
        beyond = new pc.Entity("course-pipe-beyond");
        root.addChild(shell);
        root.addChild(beyond);
      }
      surfaces.forEach((surface, kind) => surfaceResolver.addStandaloneSurface(surfaceName(kind as BackRoadSurface), surface));
      if (river) {
        const ahead = takeRoadAhead(document) as RiverRoad | null;
        making = ahead ? handOver(ahead) : riverRoadSteps(document);
        grass.push(...createRiverRoadMaterials(document, app.graphicsDevice));
        ({ coat, mineral } = kit());
        water = riverWater?.() ?? null;
        lampMaterial = createRiverRoadLampMaterial(lampLight?.on ?? 0, lampLight?.exposure ?? 1);
        linkUnseen([...grass, coat, mineral, lampMaterial, fence.mesh, fence.steel, ...(water ? [water] : [])]);
        modelsDue.push(["landing", "mineral"], ["landing", "coat"], ["lawn", "mineral"], ["lawn", "coat"], ["end", "mineral"], ["end", "coat"]);
        nearDue.push(
          drawNear("near", "coat", RIVER_ROAD_NEAR.reach, RIVER_ROAD_NEAR.ahead),
          drawNear("near", "mineral", RIVER_ROAD_NEAR.reach, RIVER_ROAD_NEAR.ahead),
          drawNear("reeds", "coat", RIVER_ROAD_REEDS.reach, RIVER_ROAD_REEDS.ahead),
        );
        loadRoadModels(riverModels());
        return;
      }
      const ahead = takeRoadAhead(document) as BackRoad | null;
      making = ahead ? handOver(ahead) : thenRest(backRoadSteps(document));
    },
    /**
     * Builds its next slices while `budgetMs` lasts (at least one a call),
     * and always on until the ground stands BACK_ROAD_AHEAD past `kartAt`, a
     * kart's course position; and its meadow's ground, a row at least.
     */
    grow(budgetMs: number, kartAt?: { x: number; y: number; z: number }) {
      const begun = performance.now();
      if (making) makeRoad(begun, budgetMs, kartAt);
      if (!road) return;
      const place = kartAt ? road.toRoadInto(kartAt.x, kartAt.y, kartAt.z, here) : null;
      const ring = road.ring.slices;
      const modelsReady = () => modelsDue.length > 0 && (river || areCourseModelMeshesLoaded()) && roadModels !== "loading";
      const nearReady = () => nearDue.length > 0 && roadModels === "loaded";
      const pipeReady = () => pipeDue.length > 0 || (pipeModelDue && roadModels !== "loading");
      const left = () =>
        pipeReady() || lampsDue || due.length > 0 || nextRing < ring.length || meshesDue.length > 0 || pending.length > 0 || modelsReady() || nearReady() || meadowDue || waterDue || treeStrips.length > 0 || beechesDue.length > 0;
      if (left()) {
        const ahead = place ? place.s + BACK_ROAD_AHEAD : -Infinity;
        const ringAhead = place ? Math.hypot(place.s, place.t) + BACK_ROAD_AHEAD : -Infinity;
        // The river road's next slice is the one nearest the kart, wherever
        // along it that lies.
        const away = road.kind === "river" && kartAt ? road.awayFrom : null;
        // All the slices within BACK_ROAD_AHEAD go first, nearest first, and their bodies before any others.
        const near = away ? nearSlices(road.sliceCount, (slice) => away(slice, kartAt!)) : null;
        const nearBodiesFirst = () => {
          if (near) pending.splice(0, pending.length, ...pending.filter(({ slice }) => near.has(slice)), ...pending.filter(({ slice }) => !near.has(slice)));
        };
        if (away) nearFirst(due, (slice) => away(slice, kartAt!));
        nearBodiesFirst();
        const needed = (slice: number, at: number) => (near ? near.has(slice) : at < ahead);
        const roadNeeded = () => due.length > 0 && needed(due[0]!, road!.slices[due[0]!]!.s[0]);
        const ringNeeded = () => nextRing < ring.length && ring[nextRing]!.key < ringAhead;
        const toMouth = pipe && kartAt ? toPipe(road.pipe.inside, kartAt) : null;
        const pipeNeeded = () => pipeDue.length > 0 && toMouth !== null && Math.hypot(toMouth.x, toMouth.y, toMouth.z) < BACK_ROAD_AHEAD;
        const bodiesNeeded = () => pending.length > 0 && needed(pending[0]!.slice, pending[0]!.at);
        let last = 0;
        // One step a call at least, and another only while the last one's
        // time still fits the budget; ground the kart nears always.
        do {
          const stepBegun = performance.now();
          const roadKey = due.length > 0 ? road.slices[due[0]!]!.s[0] - road.slices[0]!.s[0] : Infinity;
          const ringKey = nextRing < ring.length ? ring[nextRing]!.key : Infinity;
          if (lampsDue) buildLamps();
          else if (pending.length > 0) addPending();
          else if (ringNeeded() && (!roadNeeded() || ringKey < roadKey)) buildRing(nextRing++);
          else if (roadNeeded()) {
            buildSlice(due.shift()!);
            nearBodiesFirst();
          }
          else if (pipeNeeded() || (pipeReady() && due.length === 0)) buildPipe();
          else if (waterDue) buildWater();
          else if (meshesDue.length > 0) buildMeshes(meshesDue.shift()!);
          else if (meadowDue) {
            meadowDue = false;
            buildMeadow();
          } else if (ringKey < roadKey) buildRing(nextRing++);
          else if (due.length > 0) buildSlice(due.shift()!);
          else if (treeStrips.length > 0) plantTrees(treeStrips.shift()!);
          else if (nearReady()) buildNear();
          else if (beechesDue.length > 0) buildBeech();
          else if (modelsReady()) buildModels();
          last = performance.now() - stepBegun;
        } while (left() && (bodiesNeeded() || pipeNeeded() || roadNeeded() || ringNeeded() || performance.now() - begun + last < budgetMs));
      }
      if (gridLeft > 0) growGrid(Math.max(0.3, budgetMs - (performance.now() - begun)), place ? place.s : null);
      else if (lane && !hill && !left()) buildHill();
    },
    /**
     * For a kart set down at a course position (a reset, or a debug pose):
     * the river road's ground about it, built at once if it stands out
     * there, so it never falls through ground not yet built.
     */
    settle(kartAt: { x: number; y: number; z: number }) {
      if (!river) return;
      if (!root && this.nears(kartAt)) this.start();
      if (root) this.grow(0, kartAt);
    },
    /**
     * Each frame, once started: moves the meadow with the kart (its course
     * position and heading) and the chase camera, sways it, and turns off
     * the road's chunks and models the hill hides from the kart.
     */
    frame(kartAt: { x: number; y: number; z: number }, kartForward: { x: number; y: number; z: number }, cameraAt: { x: number; y: number; z: number }, seconds: number) {
      if (!road) return;
      swingScreen(Number.isNaN(screenSeconds) ? 0 : Math.min(0.1, Math.max(0, seconds - screenSeconds)));
      screenSeconds = seconds;
      if (road.kind === "river") {
        showRiverRoad(road, kartAt, kartForward);
        showNear(kartAt, kartForward);
        moveLampLights(kartAt, seconds);
        moveMeadow(kartAt, kartForward, cameraAt, seconds);
        return;
      }
      moveMeadow(kartAt, kartForward, cameraAt, seconds);
      // What the hill hides, looked at again each time the kart has moved 2 m.
      if (hill && (Number.isNaN(shown.s) || Math.hypot(here.s - shown.s, here.t - shown.t) > 2)) {
        shown.s = here.s;
        shown.t = here.t;
        const u = road.upAt(Math.min(Math.max(here.s, MEADOW_GRID.s[0]), MEADOW_GRID.s[1]), 0);
        const [ex, ey, ez] = [kartAt.x + u.x * HIDE.eye, kartAt.y + u.y * HIDE.eye, kartAt.z + u.z * HIDE.eye];
        const groups = [...chunks.map((chunk) => chunk.entities), beechEntities, ...modelEntities.map((models) => models.entities)];
        groups.forEach((entities, k) => {
          const target = targets[k];
          const show = !target || !hidden(target, ex, ey, ez, here.s);
          for (const entity of entities) entity.enabled = show;
        });
      }
    },
    /** This side's mouth of the pipe, once it is worked out, where the pipe is open. */
    get mouth() {
      return mouth;
    },
    /**
     * Opens the screen across the pipe, where it can open: from now on
     * (PIPE_SCREEN), or `atOnce` for a kart that comes out by it.
     */
    openScreen(atOnce = false) {
      if (isOpen && !atOnce) return;
      isOpen = true;
      swung = atOnce ? PIPE_SCREEN.seconds : (swung ?? 0);
      swingScreen(0);
    },
    /**
     * Holds it open for a rival going through, or lets it shut again: only
     * its drawing, for its bars stop this page's kart until `openScreen`.
     */
    holdScreen(open: boolean) {
      isHeld = open;
      if (open) swung ??= 0;
    },
    /** Takes it all away, a few things a frame: nothing of it may be asked for from then on. */
    *dropSteps(): Steps {
      links?.remove(drawnWith);
      ownLinks?.destroy();
      links = ownLinks = null;
      if (joined) yield* joined.dropSteps();
      joined = null;
      if (root) yield* dropChildren(root);
      yield "drop road finishes";
      root?.destroy();
      root = null;
      meshes.forEach((mesh) => mesh.destroy());
      meshes.length = 0;
      grass.forEach((material) => material.destroy());
      grass.length = 0;
      lampMaterial?.destroy();
      lampMaterial = null;
      lampLights.length = 0;
      if (meadow) {
        meadow.material.destroy();
        meadow.texture.destroy();
        meadow = null;
      }
      shadeless.treeCells?.texture.destroy();
      shadeless.treeCells = null;
    },
    destroy() {
      finishSteps(this.dropSteps());
    },
  };
}

/** The slices whose ground lies within BACK_ROAD_AHEAD of a kart, by `away` (RiverRoad's `awayFrom`). */
function nearSlices(count: number, away: (slice: number) => number) {
  const near = new Set<number>();
  for (let slice = 0; slice < count; slice++) if (away(slice) < BACK_ROAD_AHEAD) near.add(slice);
  return near;
}

/** Puts every one of `items` within BACK_ROAD_AHEAD by `of` first, nearest first; then the least of the rest, the others left in their order. */
function nearFirst(items: number[], of: (item: number) => number) {
  const at = new Map(items.map((item) => [item, of(item)]));
  const near = items.filter((item) => at.get(item)! < BACK_ROAD_AHEAD).sort((p, q) => at.get(p)! - at.get(q)!);
  const far = items.filter((item) => at.get(item)! >= BACK_ROAD_AHEAD);
  sortNearest(far, (item) => at.get(item)!);
  items.splice(0, items.length, ...near, ...far);
}

/** Puts the least of `items` by `of` first, the rest left in their order. */
function sortNearest(items: number[], of: (item: number) => number) {
  let first = 0;
  let least = Infinity;
  items.forEach((item, k) => {
    const at = of(item);
    if (at >= least) return;
    least = at;
    first = k;
  });
  if (first > 0) items.unshift(...items.splice(first, 1));
}

/** How long a road a kart is about to come out on waits for its models' files, in milliseconds, before it stands without them. */
const MODELS_WAIT_MS = 10_000;

/**
 * Builds a whole back road, a step at a time, its screen open already: for a
 * kart in the pipe, with nowhere else to go. So it is never waited for
 * without end: its models' files, asked for when the kart first drove out by
 * it if this is its way back, may never come.
 */
export function* standBackRoadSteps(road: NonNullable<ReturnType<typeof addCourseBackRoad>>, waitMs = MODELS_WAIT_MS): Steps {
  const begun = performance.now();
  road.openScreen(true);
  road.start();
  while (!road.built) {
    yield "back road";
    if (performance.now() - begun > waitMs) road.goWithoutModels();
    // One part of it.
    road.grow(0);
  }
}

/** A road worked out already, as one whose working out is done at its first step. */
function* handOver<Road>(road: Road): Parts<Road> {
  return road;
}

/** A road's working out, with what is done with it left for another step. */
function* thenRest<Road>(steps: Parts<Road>): Parts<Road> {
  const road = yield* steps;
  yield;
  return road;
}

/** A mesh's parts with nothing in them yet. */
function emptyGeometry(): BackRoadGeometry {
  return { colors: [], indices: [], normals: [], positions: [], uvs: [], uvs1: [] };
}

/** The bench's road distance, for the crest's models. */
const BACK_ROAD_BENCH_S = BACK_ROAD_FITTINGS.bench.s;

import * as pc from "playcanvas";

import {
  CYLINDER_GLSL,
  glslFloat,
  HABITAT_COURSE_GLSL,
  HABITAT_PATTERN_GLSL,
  SHADELESS_PARKLAND_GLSL,
  setShadeless,
} from "../enclosure/habitat-glsl";
import { getBlankTreeCells, getRoadTreeCells, getRoadTreeStrips, plantCourseTrees, type RoadTreePlanting } from "../enclosure/enclosure-structures";
import { roadAcross } from "../enclosure/habitat-land";
import { add, getEnclosureFrame } from "../enclosure/island-three";
import { ORCHARD_GLSL } from "../enclosure/orchard-glsl";
import { getVillageLane } from "../enclosure/village-orchard";
import { PHYSICS_GROUP, PHYSICS_MASK } from "../physics/collision-groups";
import { registerDrivableSurfaceSupportShape } from "../physics/drivable-surface-support";
import { COURSE_ROLLING_FRICTION } from "./build-rough-course";
import {
  addBackRoadBox,
  BACK_ROAD,
  BACK_ROAD_FITTINGS,
  BACK_ROAD_TRACKS,
  type BackRoadBox,
  type BackRoadGeometry,
  type BackRoadModel,
  type BackRoadSlab,
  type BackRoadSurface,
  getBackRoad,
} from "./course-back-road";
import { BACK_ROAD_MEADOW, getMeadowPatchGeometry, MEADOW_SURFACE_GLSL } from "./course-back-road-meadow";
import {
  COURSE_CLEARING_FENCE,
  COURSE_CLEARING_LANE_SURFACE,
  COURSE_CLEARING_SURFACE,
  COURSE_VILLAGE_GRASS_SURFACE,
  isCourseClearingGateDoor,
} from "./course-clearing";
import type { CourseDocument } from "./course-document";
import {
  areCourseModelMeshesLoaded,
  getCourseModelMesh,
  isBackRoadModel,
  loadBackRoadModelMeshes,
  loadCourseModelMeshes,
} from "./course-model-meshes";
import { COURSE_MODELS } from "./course-models";
import { buildParkShadeTree } from "./course-park-geometry";
import type { CourseSurfaceResolver } from "./course-surface-resolver";
import { createMesh as createTreeMesh, type CourseTreeMaterials } from "./course-trees";

/** Meadow grass beyond the road's mown strip, which bogs a kart down. */
export const COURSE_MEADOW_SURFACE = {
  friction: 0.7,
  restitution: 0,
  surfaceMaterial: { id: "surface.meadow-grass", version: 1 },
} as const;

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
 * The land's paint where a village course stands: its defines and the
 * uniforms its shader text reads (habitat-glsl.ts, orchard-glsl.ts).
 */
function getLandPaint(document: CourseDocument) {
  const enclosure = document.enclosure;
  const frame = getEnclosureFrame(enclosure);
  const { radius, valleyCount } = frame.definition;
  const spacing = 360 / valleyCount;
  const { axial, azimuth } = enclosure.placement;
  const valley = Math.round(azimuth / spacing);
  const seed = (((valley % valleyCount) + valleyCount) % valleyCount) + 1;
  const across = ((azimuth - valley * spacing) * Math.PI * radius) / 180;
  const defines = `#define LANE_UNPAINTED\n#define RADIUS ${glslFloat(radius)}\n#define VALLEY_SPACING ${glslFloat(spacing)}\n`;
  const apply = (material: pc.Material, device: pc.GraphicsDevice) => {
    const vector = ({ x, y, z }: { x: number; y: number; z: number }) => [x, y, z];
    material.setParameter("uAxisMid", vector(frame.point(0, 0, 0)));
    material.setParameter("uSunward", vector(frame.sunward));
    material.setParameter("uOutward0", vector(frame.outward(0)));
    material.setParameter("uOutward90", vector(frame.outward(90)));
    material.setParameter("uClearing", [axial, azimuth]);
    setShadeless(material, seed, [], getBlankTreeCells(device));
    const lane = getVillageLane(enclosure);
    if (lane) {
      material.setParameter("uLane", [lane.start.a, lane.start.s, lane.direction.a, lane.direction.s]);
      material.setParameter("uLaneRoad", Math.sign(across + lane.start.s - roadAcross(axial + lane.start.a, seed)));
    }
  };
  return { apply, defines };
}

/**
 * The material the road's grass is drawn in (GRASS_ALBEDO), for a village
 * course: `gives` for where the old lane's lawn gives way to it.
 */
function createBackRoadGrassMaterial(document: CourseDocument, gives: boolean, device: pc.GraphicsDevice) {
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
// seeding head is straw. Lit as the ground it stands on.
const MEADOW_VERTEX = /* glsl */ `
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
  return orchard(parkland(q, vec2(0.05), seed, fine, wood), fromClearing(c.x, c.y), 0.05, road, uLane, uLaneRoad);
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
  float density = ${glslFloat(BACK_ROAD_MEADOW.dense)} * pow(1.0 - smoothstep(${glslFloat(BACK_ROAD_MEADOW.near)}, ${glslFloat(BACK_ROAD_MEADOW.gone)}, d), ${glslFloat(BACK_ROAD_MEADOW.fall)});
  float owed = head > 0.5 ? (d < ${glslFloat(BACK_ROAD_MEADOW.headReach)} ? density / ${glslFloat(BACK_ROAD_MEADOW.headEvery)} : 0.0) : density;
  float grow = clamp(owed - slot.y, 0.0, 1.0);
  // Its ground: the window's nodes about it.
  vec2 local = root - uMeadowWindow.xy;
  vec2 i0 = floor(local);
  vec2 f = local - i0;
  vec4 a = meadowNode(i0);
  vec4 b = meadowNode(i0 + vec2(1.0, 0.0));
  vec4 c = meadowNode(i0 + vec2(0.0, 1.0));
  vec4 e = meadowNode(i0 + vec2(1.0, 1.0));
  float stand = root.x >= 0.0 && root.x < ${glslFloat(BACK_ROAD.levelAt)}
    ? meadowStandAt(root.x, root.y)
    : (f.x < 0.5 ? (f.y < 0.5 ? a.w : c.w) : (f.y < 0.5 ? b.w : e.w));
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
  float tall = mix(${glslFloat(BACK_ROAD_MEADOW.height[0])}, ${glslFloat(BACK_ROAD_MEADOW.height[1])}, draw.z) * stand;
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
    width = mix(${glslFloat(BACK_ROAD_MEADOW.width[0])}, ${glslFloat(BACK_ROAD_MEADOW.width[1])}, draw.z) * (1.0 - rise);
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

/** The meadow's blades' material (MEADOW_VERTEX), lit as the ground is, both sides drawn. */
function createMeadowMaterial(document: CourseDocument, ground: pc.Texture) {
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
  material.shaderChunks.glsl.set("transformVS", `${paint.defines}${MEADOW_VERTEX}`);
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
 * How near its gate a kart inside the fence starts the road (metres): a
 * few seconds short of the gate at any kart's speed, and well clear of the
 * village, so a race that never leaves it builds nothing.
 */
export const BACK_ROAD_NEAR = 55;
/** How many steps the road's added trees are planted in (createTreeInstances). */
const ROAD_TREE_STRIPS = 8;

/**
 * A village course's back road in the race (course-back-road.ts): nothing
 * until `start`, when a kart nears its gate (`nears`) or the gate opens;
 * then its slices, nearest the gate first, a few each frame within
 * `grow`'s budget, and always far enough ahead of the kart. Each drawn chunk appears once its slices
 * stand; its models once their mesh files have loaded; its meadow's ground
 * a few rows a frame, nearest the kart first. `frame` moves the meadow with
 * the kart and turns off what a kart cannot see past the hill's crest.
 * Null for a course with no back road.
 */
export function addCourseBackRoad(
  app: pc.AppBase,
  document: CourseDocument,
  {
    asphalt,
    kit,
    orchardGrass,
    surfaceResolver,
    trees,
  }: {
    asphalt: pc.Material;
    /** The kit's coat and mineral finishes, asked for only once it starts. */
    kit: () => { coat: pc.Material; mineral: pc.Material };
    orchardGrass: pc.Material;
    surfaceResolver: CourseSurfaceResolver;
    /** The course trees' finishes its beeches are drawn in, as the park's (course-trees.ts). */
    trees?: Pick<CourseTreeMaterials, "bark" | "boughs" | "crowns" | "leaves">;
  },
) {
  if (document.enclosure.clearing?.setting !== "village") return null;
  let road: ReturnType<typeof getBackRoad> | undefined;
  // The single trees' cells no shade is painted in, once found.
  const shadeless: {
    cells: Array<[number, number]>;
    seed: number;
    treeCells: { box: [number, number, number, number]; texture: pc.Texture } | null;
  } = { cells: [], seed: -1, treeCells: null };
  let root: pc.Entity | null = null;
  let next = 0;
  let chunks: Array<{ built: BackRoadGeometry[]; entities: pc.Entity[]; gives: BackRoadGeometry[]; grass: BackRoadGeometry[]; orchard: BackRoadGeometry[]; left: number; s: [number, number] }> = [];
  const meshes: pc.Mesh[] = [];
  const timings: number[] = [];
  // What each timed step was (`slice 12`, `bodies`, `ring 3`).
  const timingKinds: string[] = [];
  let coat: pc.Material;
  let mineral: pc.Material;
  // The grass's own materials, made once it starts, and the meadow's.
  const grass: pc.StandardMaterial[] = [];
  // Its meshes take new shaders: the grass's, which hold the land's whole
  // paint, and new variants of the village's own for its meshes. Waiting
  // for one to link stops the race for a third of a second on a desktop.
  // The device can go on without it (setShader's asyncCompile, which the
  // engine's forward pass never asks for): until a shader of the road's
  // has linked its draws are skipped, and the land's own paint shows
  // there, the same ground from as far off as a kart can be.
  const drawnWith: pc.Material[] = [];
  const isRoadShader = (shader: pc.Shader) => drawnWith.some((material) => [...material.variants.values()].includes(shader));
  // Puts the device's own setShader back.
  let linkSeen: (() => void) | null = null;
  const linkUnseen = () => {
    const device = app.graphicsDevice as pc.GraphicsDevice & { setShader(shader: pc.Shader, asyncCompile?: boolean): void };
    const setShader = device.setShader;
    device.setShader = function (shader: pc.Shader, asyncCompile?: boolean) {
      return setShader.call(this, shader, asyncCompile || (!shader.ready && isRoadShader(shader)));
    };
    linkSeen = () => (device.setShader = setShader);
  };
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
  // Made on first use: nothing of the road is made before it starts.
  let axes: pc.Mat4;
  let rotation: pc.Quat;
  const addBody = (name: string, item: BackRoadSlab & { tree?: true }, drivable: boolean) => {
    const { center, forward, halfExtents, right, up } = item;
    const entity = new pc.Entity(name);
    axes.data.set([right.x, right.y, right.z, 0, up.x, up.y, up.z, 0, forward.x, forward.y, forward.z, 0, 0, 0, 0, 1]);
    entity.setPosition(center.x, center.y, center.z);
    entity.setRotation(rotation.setFromMat4(axes));
    // The chase camera keeps clear of what is tagged, and looks past trees.
    if (drivable || !item.tree) entity.tags.add(drivable ? "drivable-surface" : "obstacle");
    entity.addComponent("collision", { halfExtents: new pc.Vec3(halfExtents.x, halfExtents.y, halfExtents.z), type: "box" });
    const physics = PHYSICS[item.surface];
    entity.addComponent("rigidbody", {
      friction: drivable ? physics.friction : 0.6,
      group: drivable ? PHYSICS_GROUP.drivableSurface : PHYSICS_GROUP.solidObstacle,
      mask: drivable ? PHYSICS_MASK.drivableSurface : PHYSICS_MASK.solidObstacle,
      restitution: 0,
      rollingFriction: COURSE_ROLLING_FRICTION,
      type: pc.BODYTYPE_STATIC,
    });
    root!.addChild(entity);
    if (drivable) {
      registerDrivableSurfaceSupportShape(entity, { angularOffset: zero, halfExtents, linearOffset: zero, shape: "box" });
      surfaceResolver.addStandaloneSurface(name, surfaces.get(item.surface)!);
    }
  };
  /** A mesh of the given parts, in the kit's streams, drawn as an entity of the road's; null if empty. */
  const addMesh = (name: string, parts: BackRoadGeometry[], material: pc.Material, castShadows = false) => {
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
    root!.addChild(entity);
    return entity;
  };

  /**
   * A group of the road's models (the crest's or the halt's), merged by
   * kit finish, each set where the road stands it (BackRoadModel), in the
   * kit's finishes, casting its own shadow.
   */
  const addModels = (group: BackRoadModel["group"], finish: "coat" | "mineral") => {
    const placed = road!.models.filter((model) => model.group === group);
    if (group === "crest") {
      const { at, forward, up } = road!.bench;
      const right = { x: up.y * forward.z - up.z * forward.y, y: up.z * forward.x - up.x * forward.z, z: up.x * forward.y - up.y * forward.x };
      placed.unshift({ at, group, model: "bench", s: BACK_ROAD_BENCH_S, x: right, y: up, z: forward });
    }
    let kept = modelEntities.find((models) => models.group === group);
    if (!kept) {
      kept = { entities: [], group, s: group === "crest" ? [BACK_ROAD_BENCH_S - 10, BACK_ROAD_BENCH_S + 10] : [BACK_ROAD.levelAt, road!.footR + 25] };
      modelEntities.push(kept);
    }
    const material = finish === "mineral" ? mineral : coat;
    {
      const parts: BackRoadGeometry[] = [];
      for (const { at, model, x, y, z } of placed) {
        // The road's own models only once their files have come; the
        // village's bench either way, as its solids stand either way.
        if (isBackRoadModel(model) && roadModels !== "loaded") continue;
        const source = getCourseModelMesh(model).meshes[finish];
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
        parts.push({ colors: source.colors, indices: source.indices, normals, positions, uvs: source.uvs, uvs1: source.uvs1 });
      }
      const entity = addMesh(`course-back-road-${group}-${finish}`, parts, material, true);
      if (entity) kept.entities.push(entity);
    }
  };
  const modelEntities: Array<{ entities: pc.Entity[]; group: BackRoadModel["group"]; s: [number, number] }> = [];
  // Each group's models drawn a finish a step.
  const modelsDue: Array<[BackRoadModel["group"], "coat" | "mineral"]> = [];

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
  const queueBeeches = () => {
    for (const [index, beech] of road!.beeches.entries()) {
      const { at, scale, x, y, z } = beech;
      let grown: ReturnType<typeof buildParkShadeTree>;
      const drawn: pc.Entity[] = [];
      beechesDue.push(() => (grown = buildParkShadeTree(beech.seed)));
      const finishes = (["bark", "boughs", "leaves"] as const).filter((finish) => trees![finish]);
      finishes.forEach((finish, k) =>
        beechesDue.push(() => {
          const source = grown.meshes[finish];
          if (source.indices.length > 0) {
            const positions: number[] = [];
            const normals: number[] = [];
            for (let i = 0; i < source.positions.length; i += 3) {
              const [px, py, pz] = [source.positions[i]! * scale, source.positions[i + 1]! * scale, source.positions[i + 2]! * scale];
              positions.push(at.x + x.x * px + y.x * py + z.x * pz, at.y + x.y * px + y.y * py + z.y * pz, at.z + x.z * px + y.z * py + z.z * pz);
              const [nx, ny, nz] = [source.normals[i]!, source.normals[i + 1]!, source.normals[i + 2]!];
              normals.push(x.x * nx + y.x * ny + z.x * nz, x.y * nx + y.y * ny + z.y * nz, x.z * nx + y.z * ny + z.z * nz);
            }
            const mesh = createTreeMesh(app.graphicsDevice, { ...source, normals, positions });
            meshes.push(mesh);
            const entity = new pc.Entity(`course-back-road-beech-${index + 1}-${finish}`);
            entity.addComponent("render", { castShadows: finish !== "leaves", meshInstances: [new pc.MeshInstance(mesh, crownMaterial(finish))] });
            entity.enabled = false;
            root!.addChild(entity);
            drawn.push(entity);
          }
          if (k < finishes.length - 1) return;
          // Whole: shown, its tree gone from the distant view, and the hill
          // looked at again before this frame draws.
          drawn.forEach((entity) => (entity.enabled = true));
          beechEntities.push(...drawn);
          beechesShown.push(beech.tree);
          shown.s = Number.NaN;
        }),
      );
    }
  };
  const buildBeech = () => {
    const started = performance.now();
    beechesDue.shift()!();
    timings.push(performance.now() - started);
    timingKinds.push("beeches");
  };

  const buildSlice = (index: number) => {
    const started = performance.now();
    const { boxes, drawn, slabs } = road!.slice(index);
    const at = road!.slices[index]!.s[0];
    slabs.forEach((slab, k) => pending.push({ at, body: () => addBody(`course-back-road-ground-${index + 1}-${k + 1}`, slab, true) }));
    const shapes: BackRoadGeometry = { colors: [], indices: [], normals: [], positions: [], uvs: [], uvs1: [] };
    boxes.forEach((item: BackRoadBox) => {
      const body = { at, body: () => addBody(`course-${item.name}`, item, item.kind === "drivable") };
      // A road model's solids wait for its file, and go if it never comes.
      const waits = item.model !== undefined && isBackRoadModel(item.model) && roadModels !== "loaded";
      if (item.kind !== "drawn" && !waits) pending.push(body);
      else if (item.kind !== "drawn" && roadModels === "loading") held.push(body);
      if (!item.hidden) addBackRoadBox(shapes, item);
    });
    const chunk = chunks[road!.chunkOf[index]!]!;
    chunk.built.push(drawn.built, shapes);
    chunk.orchard.push(drawn.orchard);
    chunk.grass.push(drawn.grass);
    chunk.gives.push(drawn.gives);
    chunk.left -= 1;
    timings.push(performance.now() - started);
    timingKinds.push(`slice ${index}`);
    // A finished chunk's meshes are their own steps, from the next turn.
    if (chunk.left === 0) meshesDue.push([road!.chunkOf[index]!, 0]);
  };
  const meshesDue: Array<[number, number]> = [];
  // A chunk's meshes are a step each (its built things', its orchard lawn's
  // and the lawn giving way, its grass's last), so none takes a frame's budget.
  const buildMeshes = ([number, part]: [number, number]) => {
    const started = performance.now();
    if (number < 0) {
      addMesh("course-back-road-ring", [road!.ring.drawn, road!.ring.gapsMeadow], grass[0]!);
      addMesh("course-back-road-ring-gaps", [road!.ring.gapsLawn], grass[1]!);
      meshTimings.push(performance.now() - started);
      return;
    }
    const chunk = chunks[number]!;
    const keep = (entity: pc.Entity | null) => entity && chunk.entities.push(entity);
    if (part === 0) {
      keep(addMesh(`course-back-road-${number + 1}`, chunk.built, mineral));
      chunk.built = [];
      meshesDue.unshift([number, 1]);
    } else if (part === 1) {
      keep(addMesh(`course-back-road-orchard-${number + 1}`, chunk.orchard, orchardGrass));
      keep(addMesh(`course-back-road-lawn-gives-${number + 1}`, chunk.gives, grass[1]!));
      chunk.orchard = [];
      chunk.gives = [];
      meshesDue.unshift([number, 2]);
    } else {
      keep(addMesh(`course-back-road-grass-${number + 1}`, chunk.grass, grass[0]!));
      chunk.grass = [];
    }
    meshTimings.push(performance.now() - started);
  };
  const meshTimings: number[] = [];
  // The ring outside the fence: its slices among the road's, by distance
  // from the gate; drawn as one mesh once it all stands.
  let nextRing = 0;
  // Bodies waiting to be added, a batch a step (adding one costs about a
  // tenth of a millisecond); each with the road distance it stands at.
  const pending: Array<{ at: number; body: () => void }> = [];
  // The road's own models' files (BACK_ROAD_MODELS), loaded once it starts,
  // and the solids of those models held until they come.
  let roadModels: "loading" | "loaded" | "failed" = "loading";
  const held: typeof pending = [];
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
    road!.ring.slices[index]!.slabs.forEach((slab, k) => addBody(`course-back-road-ring-${index + 1}-${k + 1}`, slab, true));
    timings.push(performance.now() - started);
    timingKinds.push(`ring ${index}`);
    // Its mesh is a step of its own, after its last slice.
    if (index === road!.ring.slices.length - 1) meshesDue.push([-1, 0]);
  };
  const buildModels = () => {
    const started = performance.now();
    const [group, finish] = modelsDue.shift()!;
    addModels(group, finish);
    timings.push(performance.now() - started);
    timingKinds.push(`models ${group} ${finish}`);
  };

  // The meadow (course-back-road-meadow.ts): its ground, a node a metre
  // over MEADOW_GRID, worked out a few rows a step, nearest the kart
  // first; each node its course position, its height above the floor, and
  // how tall the meadow stands there.
  const gridS = MEADOW_GRID.s[1] - MEADOW_GRID.s[0] + 1;
  const gridT = MEADOW_GRID.t[1] - MEADOW_GRID.t[0] + 1;
  let gridPlace: Float32Array;
  let gridHeight: Float32Array;
  let gridStand: Float32Array;
  let gridRows: Uint8Array;
  let gridLeft = gridS;
  // Bumped as rows are worked out, so the window takes them.
  let gridVersion = 0;
  const fenceReach = COURSE_CLEARING_FENCE.radius + 0.3;
  const buildGridRow = (row: number) => {
    const s = MEADOW_GRID.s[0] + row;
    for (let column = 0; column < gridT; column++) {
      const t = MEADOW_GRID.t[0] + column;
      const index = row * gridT + column;
      // On the ring, its blades stand on its drawn top.
      const h = road!.drawnHeight(s, t) + road!.ring.liftAt(s, t);
      const p = road!.point(s, t, h);
      gridPlace.set([p.x, p.y, p.z], index * 3);
      gridHeight[index] = h;
      const c = road!.clearingAt(s, t);
      let stand = 1;
      if (Math.hypot(c.a, c.s) < fenceReach) stand = 0;
      else if (s >= BACK_ROAD.levelAt - BACK_ROAD.blend || Math.abs(t) <= BACK_ROAD.level + BACK_ROAD.blend) {
        const surface = road!.surfaceAt(s, t);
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
    const centre = nearS === null ? 0 : Math.min(gridS - 1, Math.max(0, Math.round(nearS) - MEADOW_GRID.s[0]));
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
  const windowAt = { s: Number.NaN, t: Number.NaN, version: -1 };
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
    const material = createMeadowMaterial(document, texture);
    drawnWith.push(material);
    const patch = getMeadowPatchGeometry();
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
  const plantTrees = (region: (typeof treeStrips)[number]) => {
    const started = performance.now();
    const run = { ...road!.treeRun, cells: [] as NonNullable<RoadTreePlanting["cells"]> };
    const planted = plantCourseTrees(document, region, run);
    for (let i = 0; i < planted.length; i += 8) {
      const { s, t } = road!.toRoadPlan(planted[i]!, planted[i + 1]!);
      if (!road!.onGround(s, t)) treesBeyond.push(...planted.subarray(i, i + 8));
    }
    for (const each of run.cells) {
      treeCells.push(each);
      if (each.bare) bareCells.push(each.cell);
    }
    if (treeStrips.length === 0) {
      const cells = [...road!.shadeless, ...bareCells].filter(
        (cell, k, all) => all.findIndex((other) => other[0] === cell[0] && other[1] === cell[1]) === k,
      );
      shadeless.cells = cells;
      // Its record of the single trees' cells, so each shade lies under its tree.
      const { box, data } = getRoadTreeCells(plantedStrips, shadeless.seed, treeCells, cells);
      const texture = new pc.Texture(app.graphicsDevice, {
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
      });
      shadeless.treeCells = { box, texture };
      for (const material of grass) setShadeless(material, shadeless.seed, cells, shadeless.treeCells);
      if (meadow) setShadeless(meadow.material, shadeless.seed, cells, shadeless.treeCells);
      const added = new Float32Array(road!.addedTrees.length + treesBeyond.length);
      added.set(road!.addedTrees);
      added.set(treesBeyond, road!.addedTrees.length);
      roadTrees = { added, seed: shadeless.seed, shadeless: cells, treeCells: { box, texture } };
    }
    timings.push(performance.now() - started);
    timingKinds.push("trees");
  };
  /** Fills the window about road node (s, t) from the meadow's ground. */
  const fillWindow = (s: number, t: number) => {
    const { texels, texture } = meadow!;
    texture.lock();
    for (let y = 0; y < MEADOW_WINDOW; y++) {
      const row = s + y - MEADOW_GRID.s[0];
      for (let x = 0; x < MEADOW_WINDOW; x++) {
        const column = t + x - MEADOW_GRID.t[0];
        const texel = (y * MEADOW_WINDOW + x) * 4;
        if (row < 0 || row >= gridS || column < 0 || column >= gridT || gridRows[row] === 0) {
          texels[texel + 3] = -1;
          continue;
        }
        const index = row * gridT + column;
        texels[texel] = gridPlace[index * 3]!;
        texels[texel + 1] = gridPlace[index * 3 + 1]!;
        texels[texel + 2] = gridPlace[index * 3 + 2]!;
        texels[texel + 3] = gridStand[index]!;
      }
    }
    texture.unlock();
    windowAt.s = s;
    windowAt.t = t;
    windowAt.version = gridVersion;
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
      const u = road!.upAt(s, 0);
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
        const p = road!.point(x, MEADOW_GRID.t[0] + highest, gridHeight[row * gridT + highest]! + HIDE.over);
        points.set([p.x, p.y, p.z], k * 3);
      });
      return { at: points, s };
    };
    // A beech's: the top of its crown, and its crown's widest round.
    const crowns = road!.beeches.flatMap(({ at, scale, x, y, z }) =>
      [[0, 10.4, 0], [3.75, 6.75, 0], [-3.75, 6.75, 0], [0, 6.75, 3.75], [0, 6.75, -3.75]].map(([px, py, pz]) =>
        add(add(add(at, x, px! * scale), y, py! * scale), z, pz! * scale),
      ),
    );
    const beechTarget = { at: new Float32Array(crowns.flatMap((p) => [p.x, p.y, p.z])), s: crowns.map((p) => road!.toRoad(p).s) };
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

  return {
    /** Whether its building has begun. */
    get started() {
      return root !== null;
    },
    /** Whether a kart at a course position is near enough its gate to start it. */
    nears(kartAt: { x: number; z: number }) {
      return gate !== null && Math.hypot(kartAt.x - gate.x, kartAt.z - gate.z) < BACK_ROAD_NEAR;
    },
    /** Whether all of it stands: its ground, its models (once their files load), and its meadow's ground. */
    get built() {
      return (
        road !== undefined && road !== null && next >= road.sliceCount && nextRing >= road.ring.slices.length && meshesDue.length === 0 &&
        pending.length === 0 && (modelsDue.length === 0 || !areCourseModelMeshesLoaded()) && roadModels !== "loading" && gridLeft === 0 && meadow !== null && hill !== null &&
        roadTrees !== null && beechesDue.length === 0
      );
    },
    /** How many of its drawn meshes the hill hides from the kart now. */
    get hidden() {
      return [...chunks.flatMap((chunk) => chunk.entities), ...beechEntities, ...modelEntities.flatMap((models) => models.entities)].filter((entity) => !entity.enabled).length;
    },
    /**
     * Once its ground stands, drawn, and its trees are planted: the trees
     * it adds, as the distant view's instances, and the single trees'
     * cells it leaves without shade.
     */
    get trees() {
      const ground =
        road !== undefined && road !== null && next >= road.sliceCount && nextRing >= road.ring.slices.length && meshesDue.length === 0 && pending.length === 0;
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
     * Begins it: works out its shape (a few milliseconds) and lays its
     * asphalt, the rest to follow in `grow`.
     */
    start() {
      if (root) return;
      road = getBackRoad(document);
      ({ coat, mineral } = kit());
      axes = new pc.Mat4();
      rotation = new pc.Quat();
      root = new pc.Entity("course-back-road");
      app.root.addChild(root);
      if (!road) return;
      grass.push(createBackRoadGrassMaterial(document, false, app.graphicsDevice), createBackRoadGrassMaterial(document, true, app.graphicsDevice));
      drawnWith.push(...grass, asphalt, coat, mineral, orchardGrass);
      linkUnseen();
      ({ seed: shadeless.seed, strips: treeStrips } = getRoadTreeStrips(document, road.treeRun, ROAD_TREE_STRIPS));
      plantedStrips = [...treeStrips];
      chunks = Array.from({ length: road.chunkCount }, () => ({ built: [], entities: [], gives: [], grass: [], left: 0, orchard: [], s: [Infinity, -Infinity] as [number, number] }));
      road.chunkOf.forEach((chunk, index) => {
        const c = chunks[chunk]!;
        c.left += 1;
        c.s = [Math.min(c.s[0], road!.slices[index]!.s[0]), Math.max(c.s[1], road!.slices[index]!.s[1])];
      });
      addMesh("course-back-road-asphalt", [road.asphalt()], asphalt);
      modelsDue.push(["crest", "mineral"], ["crest", "coat"], ["halt", "mineral"], ["halt", "coat"]);
      // The models' mesh files: the village's kit has loaded them; if not, they load now and are drawn once they have.
      if (!areCourseModelMeshesLoaded()) void loadCourseModelMeshes().catch(() => undefined);
      // The road's own load now, and their solids join with them; if they
      // fail, neither is there, never a wall no one can see.
      void loadBackRoadModelMeshes().then(
        () => {
          roadModels = "loaded";
          pending.push(...held.splice(0));
          pending.sort((a, b) => a.at - b.at);
        },
        () => {
          roadModels = "failed";
          held.length = 0;
        },
      );
      gridPlace = new Float32Array(gridS * gridT * 3);
      gridHeight = new Float32Array(gridS * gridT);
      gridStand = new Float32Array(gridS * gridT);
      gridRows = new Uint8Array(gridS);
      meadowDue = true;
      if (trees) queueBeeches();
    },
    /**
     * Builds its next slices while `budgetMs` lasts (at least one a call),
     * and always on until the ground stands BACK_ROAD_AHEAD past `kartAt`, a
     * kart's course position; and its meadow's ground, a row at least.
     */
    grow(budgetMs: number, kartAt?: { x: number; y: number; z: number }) {
      if (!road) return;
      const begun = performance.now();
      const place = kartAt ? road.toRoadInto(kartAt.x, kartAt.y, kartAt.z, here) : null;
      const ring = road.ring.slices;
      const modelsReady = () => modelsDue.length > 0 && areCourseModelMeshesLoaded() && roadModels !== "loading";
      const left = () =>
        next < road!.sliceCount || nextRing < ring.length || meshesDue.length > 0 || pending.length > 0 || modelsReady() || meadowDue || treeStrips.length > 0 || beechesDue.length > 0;
      if (left()) {
        const ahead = place ? place.s + BACK_ROAD_AHEAD : -Infinity;
        const ringAhead = place ? Math.hypot(place.s, place.t) + BACK_ROAD_AHEAD : -Infinity;
        const roadNeeded = () => next < road!.sliceCount && road!.slices[next]!.s[0] < ahead;
        const ringNeeded = () => nextRing < ring.length && ring[nextRing]!.key < ringAhead;
        const bodiesNeeded = () => pending.length > 0 && pending[0]!.at < ahead;
        let last = 0;
        // One step a call at least, and another only while the last one's
        // time still fits the budget; ground the kart nears always.
        do {
          const stepBegun = performance.now();
          const roadKey = next < road.sliceCount ? road.slices[next]!.s[0] - road.slices[0]!.s[0] : Infinity;
          const ringKey = nextRing < ring.length ? ring[nextRing]!.key : Infinity;
          if (pending.length > 0) addPending();
          else if (ringNeeded() && (!roadNeeded() || ringKey < roadKey)) buildRing(nextRing++);
          else if (roadNeeded()) buildSlice(next++);
          else if (meshesDue.length > 0) buildMeshes(meshesDue.shift()!);
          else if (meadowDue) {
            meadowDue = false;
            buildMeadow();
          } else if (ringKey < roadKey) buildRing(nextRing++);
          else if (next < road.sliceCount) buildSlice(next++);
          else if (treeStrips.length > 0) plantTrees(treeStrips.shift()!);
          else if (beechesDue.length > 0) buildBeech();
          else if (modelsReady()) buildModels();
          last = performance.now() - stepBegun;
        } while (left() && (bodiesNeeded() || roadNeeded() || ringNeeded() || performance.now() - begun + last < budgetMs));
      }
      if (gridLeft > 0) growGrid(Math.max(0.3, budgetMs - (performance.now() - begun)), place ? place.s : null);
      else if (!hill && !left()) buildHill();
    },
    /**
     * Each frame, once started: moves the meadow with the kart (its course
     * position and heading) and the chase camera, sways it, and turns off
     * the road's chunks and models the hill hides from the kart.
     */
    frame(kartAt: { x: number; y: number; z: number }, kartForward: { x: number; y: number; z: number }, cameraAt: { x: number; y: number; z: number }, seconds: number) {
      if (!road) return;
      road.toRoadInto(kartAt.x, kartAt.y, kartAt.z, here);
      if (meadow) {
        const onRoad = here.s > MEADOW_GRID.s[0] + 5 && here.s < MEADOW_GRID.s[1] - 5 && Math.abs(here.t) < MEADOW_GRID.t[1] + 10;
        meadow.entity.enabled = onRoad;
        if (onRoad) {
          const cellS = Math.floor(here.s);
          const cellT = Math.floor(here.t);
          const half = MEADOW_WINDOW / 2;
          if (Number.isNaN(windowAt.s) || Math.abs(cellS - (windowAt.s + half)) > 3 || Math.abs(cellT - (windowAt.t + half)) > 3) fillWindow(cellS - half, cellT - half);
          else if (windowAt.version !== gridVersion) fillWindow(windowAt.s, windowAt.t);
          road.toRoadInto(kartAt.x + kartForward.x * 0.5, kartAt.y + kartForward.y * 0.5, kartAt.z + kartForward.z * 0.5, ahead);
          road.toRoadInto(cameraAt.x, cameraAt.y, cameraAt.z, seen);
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
    destroy() {
      linkSeen?.();
      linkSeen = null;
      root?.destroy();
      root = null;
      meshes.forEach((mesh) => mesh.destroy());
      meshes.length = 0;
      grass.forEach((material) => material.destroy());
      grass.length = 0;
      if (meadow) {
        meadow.material.destroy();
        meadow.texture.destroy();
        meadow = null;
      }
      shadeless.treeCells?.texture.destroy();
      shadeless.treeCells = null;
    },
  };
}

/** The bench's road distance, for the crest's models. */
const BACK_ROAD_BENCH_S = BACK_ROAD_FITTINGS.bench.s;

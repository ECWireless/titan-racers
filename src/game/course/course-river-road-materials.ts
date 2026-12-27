import * as pc from "playcanvas";

import {
  CYLINDER_GLSL,
  glslFloat,
  HABITAT_COURSE_GLSL,
  HABITAT_PATTERN_GLSL,
  SHADELESS_PARKLAND_GLSL,
} from "../enclosure/habitat-glsl";
import { getEnclosureLight } from "../enclosure/habitat-light";
import type { CourseDocument } from "./course-document";
import { getLandPaint } from "./course-land-paint";
import { RIVER_ROAD } from "./course-river-road";
import { RIVER_ROAD_LAMP_MOST, RIVER_ROAD_LAMP_POOLS_GLSL } from "./course-river-road-lamps";
import { RIVER_SHORE_GLSL } from "./course-river-road-plan";
import { getCourseSurfaceLayerDepthBias, getCourseSurfaceLayerSlopeDepthBias } from "./course-visual-policy";

const R = RIVER_ROAD;

// The river road's ground, worked out per pixel from each point's place on
// the road (its vertices' colors: t across the path, s along it, its height
// over the floor, and how much it is the boardwalk's mud). Its outer edge
// takes the land's own paint by the land's own shader text
// (habitat-glsl.ts, and enclosure-view.ts for the lawn about the clearing,
// its belt, and the river's shore), so the two meet with no seam at any
// time of day, as the village's road does; it is lit as the course is, with
// no gloss. In from there it is tall meadow in tufts, then grass mown short
// beside a path of pale, firm gravel, each edge ragged by a few centimeters.
// By the river the bank's grass gives way to damp earth at the water.
// Detail finer than a pixel fades to its mean.
const PATH_GLSL = /* glsl */ `
// A place on the road for its patterns, in meters small enough for single
// precision: they start again only in the river, under the bridge, and
// under the boardwalk, and run on unbroken from the track to the path.
vec2 roadPlace(float t, float s) { return vec2(t, mod(s + 64.0, 500.0)); }
// The path's gravel: pale and firm, with stones a centimeter or two across
// and broad, faint patches where feet and wheels have packed it.
const vec3 RIVER_GRAVEL = vec3(0.245, 0.222, 0.178);
vec3 riverGravel(vec2 at, float pixel) {
  float broad = valueNoise(at * 0.9 + 3.0);
  float stones = mix(valueNoise(at * 70.0), 0.5, smoothstep(0.006, 0.02, pixel));
  float grit = mix(valueNoise(at * 23.0 + 9.0), 0.5, smoothstep(0.02, 0.06, pixel));
  return RIVER_GRAVEL * (0.86 + 0.28 * broad) * (0.72 + 0.34 * stones + 0.22 * grit);
}
// How far an edge along the path wanders in or out at \`s\`, on its own side.
float riverEdge(float s, float side, float pixel) {
  float fine = mix(valueNoise(vec2(s * 9.0, side * 7.0)), 0.5, smoothstep(0.05, 0.16, pixel));
  return 0.18 * (valueNoise(vec2(s * 0.3, side * 5.0 + 1.0)) - 0.5) + 0.07 * (fine - 0.5);
}
`;

/**
 * How far the short grass beside the path goes toward the park's lawn, whose
 * green is bluer: two thirds at dusk, which hides the step to the meadow, and
 * little by day, which does not.
 */
export const VERGE_LAWN = { day: 0.12, dusk: 0.65 } as const;
export const vergeLawnShare = (lampsOn: number) => VERGE_LAWN.day * (1 - lampsOn) + VERGE_LAWN.dusk * lampsOn;

const groundAlbedo = (lampsOn: number) => /* glsl */ `
${CYLINDER_GLSL}
${HABITAT_PATTERN_GLSL}
${SHADELESS_PARKLAND_GLSL}
${HABITAT_COURSE_GLSL}
${PATH_GLSL}
${RIVER_SHORE_GLSL}
// As the land's own (HABITAT_LAND_GLSL).
const vec3 LAWN = vec3(0.093, 0.127, 0.071);
const vec3 WATER = vec3(0.02, 0.04, 0.055);
float riverOffset(vec2 q, float seed) {
  return q.y - 600.0 * sin(q.x / 2900.0 + seed) - 260.0 * sin(q.x / 1100.0 + 2.0 * seed);
}
const vec3 DAMP = vec3(0.075, 0.064, 0.042);
const vec3 MUD = vec3(0.05, 0.043, 0.032);

// The boat landing's gravel: from where to where along the path, and from how far right of it to how far left.
uniform vec4 uApron;

void getAlbedo() {
  vec3 c = cylinderCoordinates(vPositionW);
  vec3 fromAxis = vPositionW - uAxisMid;
  float axial = dot(fromAxis, uSunward);
  vec2 f = vec2(fwidth(axial), length(fwidth(fromAxis - axial * uSunward)));
  float pixel = max(f.x, f.y);
  float valley = floor(c.y / VALLEY_SPACING + 0.5);
  float seed = mod(valley, 3.0) + 1.0;
  vec2 q = vec2(c.x, radians(c.y - valley * VALLEY_SPACING) * RADIUS);
  float wood = valueNoiseGradient(q / 520.0 + seed * 9.0).x
    + 0.45 * valueNoiseGradient(q / 150.0 + seed).x;
  float fine = valueNoise(q / 160.0 + seed);
  vec3 grass = parkland(q, f, seed, fine, wood);
  // The lawn and the belt about the clearing, as the land paints them.
  vec2 offset = fromClearing(c.x, c.y);
  float bank = abs(riverOffset(q, seed)) - 26.0 - 10.0 * sin(q.x / 1700.0 + seed);
  float fromCenter = length(offset);
  grass = mix(grass, LAWN, inside(fromCenter - CLEARING_RADIUS, pixel + 40.0));
  if (fromCenter < CLEARING_RADIUS + BELT_INSET + BELT_DEPTH + pixel) {
    grass = mix(grass, FOREST, beltCover(offset, pixel)
      * smoothstep(12.0, 25.0, bank) * smoothstep(8.0, 14.0, abs(q.y - roadAcross(q.x, seed))));
  }
  // The river's edge as the land paints it here (enclosure-view.ts).
  vec3 land = riverShore(grass, q, bank);

  float t = vVertexColor.r;
  float s = vVertexColor.g;
  float height = vVertexColor.b;
  // Its fourth: how muddy, or at the road's end, how much of the land's
  // own paint (below −0.5: −1 for none to −2 for all, and 3 less on the
  // way's bank, where no path runs).
  float kind = vVertexColor.a;
  float mud = max(kind, 0.0);
  float ending = step(kind, -0.5);
  float onBank = step(kind, -3.5);
  vec2 at = roadPlace(t, s);
  float side = step(0.0, t);
  float across = length(vec2(dFdx(t), dFdy(t)));

  // Tall grass: tufts a hand across, dark between them, in broader drifts.
  float drift = valueNoise(at * 0.45 + 7.0);
  float tuft = mix(valueNoise(at * 7.0), 0.5, smoothstep(0.05, 0.2, pixel));
  float blade = mix(valueNoise(vec2(at.x * 38.0, at.y * 31.0)), 0.5, smoothstep(0.01, 0.035, pixel));
  vec3 color = grass * (0.82 + 0.36 * drift) * (0.62 + 0.5 * tuft + 0.26 * blade);
  color = mix(color, color * vec3(1.35, 1.2, 0.85), 0.55 * smoothstep(0.55, 0.85, drift) * tuft);

  // The river's edge: damp earth from a hand over the water down, darkest at it.
  float wet = height + 0.1 * (valueNoise(at * 2.3) - 0.5) + 0.05 * (tuft - 0.5);
  float damp = 1.0 - smoothstep(0.1, 0.24, wet);
  // Only beside the water: the flat land out past the band has no height either.
  damp *= max(1.0 - smoothstep(1.0, 3.0, bank), mud);
  color = mix(color, DAMP * (0.75 + 0.5 * tuft) * mix(1.0, 0.6, 1.0 - smoothstep(0.0, 0.08, wet)), damp);
  // At the water and under it, wet gravel, as dark by its bed's end as the land's own water.
  float stony = (1.0 - smoothstep(-0.02, 0.09, wet)) * step(bank, 3.0) * (1.0 - smoothstep(0.02, 0.4, mud));
  color = mix(color, WET_GRAVEL * (0.7 + 0.6 * mix(valueNoise(at * 26.0), 0.5, smoothstep(0.02, 0.06, pixel))), stony);
  color = mix(color, WATER, 1.0 - smoothstep(-0.8, -0.05, height));
  color = mix(color, MUD * (0.8 + 0.5 * tuft), smoothstep(0.35, 0.75, mud + 0.3 * (tuft - 0.5)));

  // Out to the band's edges, the land's own.
  float outer = t > ${glslFloat(R.band)} || (t > 0.0 && bank < 14.0) ? ${glslFloat(R.wide[1])} : ${glslFloat(R.band)};
  float landward = mix(smoothstep(outer - 5.0, outer - 1.0, abs(t)), clamp(-1.0 - kind - 3.0 * onBank, 0.0, 1.0), ending);
  color = mix(color, land, landward * smoothstep(-0.25, 0.0, height));
  // At the clearing's edge the lawn's grass goes on into the meadow over a few meters.
  float inward = 1.0 - landward;
  color = mix(color, LAWN * (0.62 + 0.5 * tuft + 0.26 * blade),
    inward * (1.0 - smoothstep(CLEARING_RADIUS - 1.0, CLEARING_RADIUS + 9.0, fromCenter + 3.0 * (drift - 0.5))));

  // The mown grass, and the path's gravel over it: none on the boardwalk's mud.
  float edge = riverEdge(s, side, across);
  float open = (1.0 - step(0.02, mud)) * (1.0 - onBank);
  float mown = inside(abs(t) - ${glslFloat(R.mown)} - 1.4 * edge, max(across, 0.14)) * open;
  vec3 shortGrass = mix(grass, LAWN, ${glslFloat(vergeLawnShare(lampsOn))}) * (0.84 + 0.2 * tuft + 0.16 * blade);
  color = mix(color, shortGrass, mown);
  // At the boat landing the path widens to its apron, in over a couple of meters at each end.
  float landing = smoothstep(uApron.x - 1.5, uApron.x + 1.0, s) * (1.0 - smoothstep(uApron.y - 1.0, uApron.y + 1.5, s));
  float reach = mix(${glslFloat(R.path)}, t < 0.0 ? -uApron.z : uApron.w, landing);
  float gravel = inside(abs(t) - reach - edge, max(across, 0.05)) * open;
  color = mix(color, riverGravel(at, pixel), gravel);
  dAlbedo = color;
}
`;

// The worn service track and the path's first meters, laid over the
// clearing's lawn: the same gravel, its edges thinning into the grass, with
// grass showing through it in patches between the wheels.
const TRACK_ALBEDO = /* glsl */ `
${HABITAT_PATTERN_GLSL}
${PATH_GLSL}
uniform vec2 uGateway;
void getAlbedo() {
  float t = vVertexColor.r;
  float s = vVertexColor.g;
  vec2 at = roadPlace(t, s);
  float pixel = max(length(vec2(dFdx(at.x), dFdy(at.x))), length(vec2(dFdx(at.y), dFdy(at.y))));
  float across = length(vec2(dFdx(t), dFdy(t)));
  float path = clamp((s - uGateway.x) / (uGateway.y - uGateway.x), 0.0, 1.0);
  float width = mix(${glslFloat(R.track)}, ${glslFloat(R.path)}, path);
  float edge = riverEdge(s, step(0.0, t), across);
  float soft = mix(0.42, 0.08, path);
  float cover = 1.0 - smoothstep(-soft, 0.5 * soft + across, abs(t) - width - 1.3 * edge);
  // Its grass: along the middle and in patches, less by the gateway.
  float worn = valueNoise(at * vec2(2.6, 1.1) + 21.0) + 0.35 * (valueNoise(at * 19.0) - 0.5);
  cover *= 1.0 - (1.0 - 0.8 * path) * 0.6 * smoothstep(0.62, 0.84, worn);
  dAlbedo = riverGravel(at, pixel) * mix(0.92, 1.0, path);
  litArgs_opacity = cover * smoothstep(-1.1, 1.5, s);
}
`;

/** A road surface of the river road's: lit as the ground is, with no gloss, its color its shader's own. */
function createSurface(document: CourseDocument, device: pc.GraphicsDevice, albedo: string) {
  const paint = getLandPaint(document);
  const material = new pc.StandardMaterial();
  material.diffuse = new pc.Color(1, 1, 1);
  material.useMetalness = false;
  material.specular = new pc.Color(0, 0, 0);
  material.gloss = 0;
  material.fresnelModel = pc.FRESNEL_NONE;
  // Its vertex colors carry each point's place to its shader.
  material.diffuseVertexColor = true;
  material.shaderChunks.version = "2.20";
  material.shaderChunks.glsl.set("diffusePS", `${paint.defines}${albedo}`);
  paint.apply(material, device);
  return material;
}

/**
 * What the river road is drawn in (course-back-road-scene.ts): its ground,
 * and the worn track over the clearing's lawn, blended over it.
 */
export function createRiverRoadMaterials(document: CourseDocument, device: pc.GraphicsDevice) {
  const ground = createSurface(document, device, groundAlbedo(getEnclosureLight(document.enclosure).lampsOn));
  // The path lamps' pools where no real light is (RIVER_ROAD_LAMP_POOLS_GLSL): none until its lamps stand.
  ground.shaderChunks.glsl.set("emissivePS", RIVER_ROAD_LAMP_POOLS_GLSL);
  ground.setParameter("uLamps[0]", new Float32Array(RIVER_ROAD_LAMP_MOST * 4));
  ground.setParameter("uLampCount", 0);
  ground.setParameter("uLampLight", [0, 0, 0, 0]);
  // Set once the road is worked out.
  ground.setParameter("uApron", [0, 0, 0, 0]);
  ground.update();
  const track = createSurface(document, device, TRACK_ALBEDO);
  track.blendType = pc.BLEND_NORMAL;
  track.depthWrite = false;
  // Flush with the lawn, so drawn over it by depth bias, as the course's own layers are.
  track.depthBias = getCourseSurfaceLayerDepthBias("line");
  track.slopeDepthBias = getCourseSurfaceLayerSlopeDepthBias("line");
  // From where to where along it it widens to the path: set once the road is worked out.
  track.setParameter("uGateway", [0, 1]);
  track.update();
  return [ground, track] as const;
}

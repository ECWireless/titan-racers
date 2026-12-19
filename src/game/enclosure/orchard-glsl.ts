import { BACK_ROAD, BACK_ROAD_MOWN, BACK_ROAD_TRACK_COLOR } from "../course/course-back-road";
import { COURSE_CLEARING_FENCE } from "../course/course-clearing";
import { glslFloat, glslVec3 } from "./habitat-glsl";
import { ORCHARD, ORCHARD_LANE_ASPHALT, ORCHARD_LANE_WIDTH } from "./habitat-land";

// A village's clearing is an orchard (ORCHARD in habitat-land.ts): long
// grass out to its edge, rows of crowns along its lane beyond the clearing,
// where its course's own trees stand on them and they read as their shade,
// and the lane on to the valley road. The race draws the clearing itself.
// The lane is its start and direction in clearing coordinates; laneRoad,
// which side of the valley road it starts on. The back road's grass paints
// itself with it too (course-back-road-scene.ts).
export const ORCHARD_GLSL = /* glsl */ `
const vec3 ORCHARD_GRASS = ${glslVec3(ORCHARD.grass)};
const vec3 ORCHARD_CROWN = ${glslVec3(ORCHARD.crown)};
const float ORCHARD_OUTER = ${glslFloat(ORCHARD.outer)};
const float ORCHARD_COVER = ${glslFloat(ORCHARD.cover)};
const vec2 ORCHARD_SPACING = vec2(${glslFloat(ORCHARD.rowSpacing)}, ${glslFloat(ORCHARD.treeSpacing)});
const float LANE_HALF = ${glslFloat(ORCHARD_LANE_WIDTH / 2)};
const vec3 LANE_ASPHALT = ${glslVec3(ORCHARD_LANE_ASPHALT)};
const float LANE_FENCE = ${glslFloat(COURSE_CLEARING_FENCE.radius)};
const float LANE_PAVED = ${glslFloat(BACK_ROAD.asphaltTo)};
const vec2 LANE_TRACKS = vec2(${glslFloat(BACK_ROAD.tracks[0])}, ${glslFloat(BACK_ROAD.tracks[1])});
const vec3 LANE_CONCRETE = ${glslVec3(BACK_ROAD_TRACK_COLOR)};
// The mown verge either side of it, out to LANE_VERGE.x from the middle
// beside the tracks and LANE_VERGE.y beside the asphalt, shorter and paler
// than the meadow (its grass by LANE_MOWN).
const vec2 LANE_VERGE = vec2(${glslFloat(BACK_ROAD.mown)}, ${glslFloat(ORCHARD_LANE_WIDTH / 2 + BACK_ROAD.verge)});
const vec3 LANE_MOWN = ${glslVec3(BACK_ROAD_MOWN)};

vec3 orchard(vec3 albedo, vec2 offset, float pixel, float road, vec4 lane, float laneRoad) {
  float r = length(offset);
  vec2 rel = offset - lane.xy;
  float across = dot(rel, vec2(-lane.w, lane.z));
  // Beyond its trees only its lane and verges are left to paint.
  if (r > ORCHARD_OUTER + 10.0 + pixel && abs(across) > LANE_VERGE.y + pixel) return albedo;
  albedo = mix(albedo, ORCHARD_GRASS, inside(r - ORCHARD_OUTER - 4.0, pixel + 10.0));
  float along = dot(rel, lane.zw);
  // Trees stand midway between whole steps across and along the rows.
  vec2 local = (fract(vec2(across, along) / ORCHARD_SPACING) - 0.5) * ORCHARD_SPACING;
  float crown = inside(length(local) - 2.3, pixel);
  // Once rows are a few pixels apart they blend to their mean cover, so
  // they never shimmer.
  float cover = mix(crown, ORCHARD_COVER, smoothstep(1.0, 3.0, pixel));
  float planted = inside(CLEARING_RADIUS + 1.0 - r, pixel) * inside(r - ORCHARD_OUTER, pixel);
  albedo = mix(albedo, ORCHARD_CROWN, cover * planted);
  // The lane ends at its own valley's road: other valleys have their own.
  float lanePaint = band(across, LANE_HALF, pixel) * step(0.0, along)
    * step(CLEARING_RADIUS - 6.0, r) * smoothstep(2.0, 6.0, road * laneRoad)
    * step(abs(offset.y), 2.0 * VALLEY_HALF_WIDTH);
  // The race's asphalt where it hands the lane on at the clearing's edge,
  // easing to the valley's roads by the time it meets them.
  // Past its asphalt (LANE_PAVED on from the fence), the back road's two
  // pale concrete tracks, to its valley's way.
  float b = dot(lane.xy, lane.zw);
  float fence = -b + sqrt(max(b * b - dot(lane.xy, lane.xy) + LANE_FENCE * LANE_FENCE, 0.0));
  float paved = step(along, fence + LANE_PAVED);
  float tracks = band(abs(across) - 0.5 * (LANE_TRACKS.x + LANE_TRACKS.y), 0.5 * (LANE_TRACKS.y - LANE_TRACKS.x), pixel);
  float verge = band(across, mix(LANE_VERGE.x, LANE_VERGE.y, paved), pixel) * step(fence, along)
    * smoothstep(2.0, 6.0, road * laneRoad) * step(abs(offset.y), 2.0 * VALLEY_HALF_WIDTH);
  albedo *= mix(vec3(1.0), LANE_MOWN, verge);
#ifdef LANE_UNPAINTED
  // The back road's own grass: its tracks and asphalt are built, not painted.
  return albedo;
#endif
  return mix(albedo, mix(LANE_CONCRETE, LANE_ASPHALT, paved), lanePaint * mix(tracks, 1.0, paved));
}
`;

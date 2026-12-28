import * as pc from "playcanvas";

import type {
  CourseTopFaceMeshes,
  RoughCourseMaterials,
} from "./build-rough-course";
import {
  COURSE_ASPHALT_COLOR,
  COURSE_FLAG_SIZE,
  COURSE_LAWN_COLOR,
  COURSE_SAND_SPRAY_COLOR,
  COURSE_TURF_COLOR,
  COURSE_VILLAGE_GRASS_DEPTH_BIAS,
  COURSE_VILLAGE_GRASS_SLOPE_DEPTH_BIAS,
  getCourseSurfaceLayerDepthBias,
  getCourseSurfaceLayerSlopeDepthBias,
  type CourseBrickWear,
  type CourseSurfaceLayer,
} from "./course-visual-policy";
import {
  COURSE_SCANNED_SURFACES,
  type CourseScannedSurface,
  type CourseKitImages,
  type CourseSurfaceImages,
} from "./course-surface-textures";
import type { CourseVisualMaterial } from "./course-document";
import {
  createCourseKitIndoorMaterials,
  createCourseKitMaterials,
  GLASS_FRESNEL,
  type CourseKitIndoorMaterials,
  type CourseKitMaterials,
  type CourseKitScans,
} from "./course-building-kit-materials";
import { getCoursePoster, type CoursePosterReference } from "./course-posters";
import { getCourseSignGlyphs } from "./course-sign";
import type { KeepTexture } from "./course-textures";
import { COURSE_WATER_FLOW_SPEED } from "./course-water";
import { applyAdaptedEnvironmentAtlas } from "../render/scene-look";
import { finishSteps, type Steps } from "../runtime/frame-jobs";

// Retained CPU pixels are shared by page mounts and re-upload after context
// restoration. GPU textures belong to one scene and are released with it.
let grainPixels: Uint8Array | undefined;
const GRAIN_SIZE = 512;

/** The finishes' CPU-side pixels, built ahead of a race once per page. */
export const prewarmCourseSurfacePixels = [getGrainPixels, getRipplePixels];

function getGrainPixels() {
  if (grainPixels) return grainPixels;
  const pixels = new Uint8Array(GRAIN_SIZE * GRAIN_SIZE * 4);
  let seed = 72491;
  for (let y = 0; y < GRAIN_SIZE; y++) {
    for (let x = 0; x < GRAIN_SIZE; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const offset = (y * GRAIN_SIZE + x) * 4;
      // Fine aggregate and a seamless, broad variation occupy separate channels.
      pixels[offset] = 145 + (seed >>> 25) * 0.8;
      pixels[offset + 1] = 186 + 18 * Math.sin(x * Math.PI * 2 / GRAIN_SIZE)
        * Math.cos(y * Math.PI * 4 / GRAIN_SIZE)
        + 12 * Math.sin((x + y) * Math.PI * 6 / GRAIN_SIZE);
      pixels[offset + 2] = 186;
      pixels[offset + 3] = 255;
    }
  }
  grainPixels = pixels;
  return pixels;
}

// All finishes use the same program. Coordinates depend only on world position,
// so overlapped caps/straights and editor transforms never reveal UV seams.
const SURFACE_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
void getAlbedo() {
    vec2 world = vPositionW.xz;
    float grain = texture2D(courseGrain, world / 1.8).r;
    float broad = texture2D(courseGrain, mat2(0.8, -0.6, 0.6, 0.8) * world / 48.0).g;
    float variation = (grain - 0.25) * courseFinish.x + (broad - 0.5) * courseFinish.y;
    float mowing = sin(world.y * 1.5707963) * courseFinish.z;
    dAlbedo = material_diffuse * (1.0 + variation + mowing);
}
`;

// A low hedge's core, seen close through the gaps between its boughs, drawn
// in the boughs' own leaves (leaf-boughs-colour.jpg, its 2 × 2 atlas over
// 0.8 m, about a bough's size on a low hedge) laid by world position on
// each face: the nearer leaves, and where they leave a gap two layers
// further in, each turned, smaller, and darker, and where all three leave
// one, the atlas's own olive ground, darker still. material_diffuse is the
// boughs' tint at the core's depth, so the core is the boughs' colour in
// their shade. courseHedgeLeafy x: metres the atlas spans, y: the second
// layer's shade (the third's is its square), z: the gaps'.
const HEDGE_LEAFY_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseHedgeLeaves;
uniform sampler2D courseHedgeCover;
uniform vec3 courseHedgeLeafy;
vec3 courseHedgeLayer(vec2 uv, vec3 under, float shade) {
    float cover = smoothstep(0.2, 0.6, texture2D(courseHedgeCover, uv).r);
    return mix(under, texture2D(courseHedgeLeaves, uv).rgb * shade, cover);
}
void getAlbedo() {
    vec3 facing = abs(dVertexNormalW);
    // Image rows run down from its top, so world up is -v on the sides.
    vec2 at = facing.y > 0.9
        ? vPositionW.xz
        : facing.x > facing.z ? vec2(vPositionW.z, -vPositionW.y) : vec2(vPositionW.x, -vPositionW.y);
    vec2 near = at / courseHedgeLeafy.x;
    vec2 deep = mat2(0.8, -0.6, 0.6, 0.8) * near * 1.3 + vec2(0.37, 0.21);
    vec2 deepest = mat2(0.64, 0.77, -0.77, 0.64) * near * 1.7 + vec2(0.71, 0.53);
    // The deepest layer and the gaps it leaves are the same leaves, read
    // once: the layer's shade where it covers, the gaps' where it does not.
    float deepestCover = smoothstep(0.2, 0.6, texture2D(courseHedgeCover, deepest).r);
    vec3 under = texture2D(courseHedgeLeaves, deepest).rgb
        * mix(courseHedgeLeafy.z, courseHedgeLeafy.y * courseHedgeLeafy.y, deepestCover);
    under = courseHedgeLayer(deep, under, courseHedgeLeafy.y);
    dAlbedo = material_diffuse * courseHedgeLayer(near, under, 1.0);
}
`;

// Water ripples at real size: a seamless 1 m tile of capillary and small
// gravity ripples, 5–12 cm long with the same steepness, stored as normals.
// Integer wave counts per tile keep it seamless; mipmaps average it out at a
// distance.
let ripplePixels: Uint8Array | undefined;
const RIPPLE_SIZE = 128;
const RIPPLE_WAVES = 24;
const RIPPLE_SLOPE = 0.035;

function getRipplePixels() {
  if (ripplePixels) return ripplePixels;
  let seed = 90127;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const waves = Array.from({ length: RIPPLE_WAVES }, () => {
    const cycles = 8 + random() * 12;
    const angle = random() * Math.PI * 2;
    const kx = Math.round(cycles * Math.cos(angle));
    const ky = Math.round(cycles * Math.sin(angle));
    const k = Math.hypot(kx, ky);
    const phase = random() * Math.PI * 2;
    // cos(a + b) from per-row and per-column tables, rather than a cosine
    // per texel.
    const table = (cycles: number, offset: number) => {
      const angles = Array.from(
        { length: RIPPLE_SIZE },
        (_, index) => (2 * Math.PI * cycles * index) / RIPPLE_SIZE + offset,
      );
      return { cos: angles.map(Math.cos), sin: angles.map(Math.sin) };
    };
    // Every wave is equally steep, whatever its length.
    return { dx: kx / k, dy: ky / k, x: table(kx, phase), y: table(ky, 0) };
  });
  const pixels = new Uint8Array(RIPPLE_SIZE * RIPPLE_SIZE * 4);
  for (let y = 0; y < RIPPLE_SIZE; y++) {
    for (let x = 0; x < RIPPLE_SIZE; x++) {
      let dx = 0;
      let dy = 0;
      for (const wave of waves) {
        const slope =
          RIPPLE_SLOPE *
          (wave.x.cos[x]! * wave.y.cos[y]! - wave.x.sin[x]! * wave.y.sin[y]!);
        dx += slope * wave.dx;
        dy += slope * wave.dy;
      }
      const length = Math.hypot(dx, dy, 1);
      const offset = (y * RIPPLE_SIZE + x) * 4;
      pixels[offset] = Math.round((0.5 - dx / length / 2) * 255);
      pixels[offset + 1] = Math.round((0.5 - dy / length / 2) * 255);
      pixels[offset + 2] = Math.round((0.5 + 0.5 / length) * 255);
      pixels[offset + 3] = 255;
    }
  }
  ripplePixels = pixels;
  return pixels;
}

// The ripple tile drifts downstream (u) with the surface, once at its own
// 1 m size and once four times larger, turned by a 3-4-5 angle, and half as
// steep, for longer swells, so the two never line up into a visible repeat.
// Each layer's drift is in metres; the turned layer repeats every 20 m.
const WATER_RIPPLE_LAYERS = { broad: 4, broadRepeat: 20, fine: 1 };
const WATER_NORMAL = `
uniform vec2 courseWaterFlow;
void getNormal() {
    vec2 uv = {STD_NORMAL_TEXTURE_UV};
    vec3 fine = texture2D({STD_NORMAL_TEXTURE_NAME},
        (uv - vec2(courseWaterFlow.x, 0.0)) / ${WATER_RIPPLE_LAYERS.fine.toFixed(1)}).xyz * 2.0 - 1.0;
    mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
    vec3 broad = texture2D({STD_NORMAL_TEXTURE_NAME},
        turn * (uv - vec2(courseWaterFlow.y, 0.0)) / ${WATER_RIPPLE_LAYERS.broad.toFixed(1)}).xyz * 2.0 - 1.0;
    // Slopes add; the turned layer's turn back into the surface's frame.
    vec2 slope = fine.xy / max(fine.z, 0.2)
        + 0.5 * (transpose(turn) * broad.xy) / max(broad.z, 0.2);
    dNormalW = normalize(dTBN * vec3(slope, 1.0));
}
`;

// Clear water seen from above: the bed shows through the light the surface
// does not reflect, less what the water absorbs and what the bed loses to
// being wet, and the surface adds its reflection (Fresnel-weighted already)
// and the faint blue-green the water scatters back in place of what it
// absorbed. The bed's share follows the stream's level surface, not each
// ripple: the ripples show in the reflection itself, and at grazing views
// their Fresnel term would otherwise speckle the bed.
const WATER_COMBINE = `
// x: the water's own transmission, y: the wet bed's darkening.
uniform vec2 courseWaterTransmission;
// The stream bed's colour, linear.
uniform vec3 courseWaterBedAlbedo;
float courseWaterBed;
vec3 combineColor(vec3 albedo, vec3 sheenSpecularity, float clearcoatSpecularity) {
    float facing = clamp(dot(dVertexNormalW, dViewDirW), 0.0, 1.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    courseWaterBed = (1.0 - fresnel)
        * courseWaterTransmission.x * courseWaterTransmission.y;
    vec3 surface = (1.0 - fresnel) * (1.0 - courseWaterTransmission.x)
        * albedo * dDiffuseLight;
#ifdef LIT_SPECULAR
    surface += dSpecularLight;
#endif
#ifdef LIT_REFLECTIONS
    surface += dReflection.rgb * dReflection.a;
#endif
    return surface;
}
`;
// Blending mixes the water's colour over the bed by its alpha, on the
// gamma-encoded screen. The alpha passes the bed's share; the colour is what
// makes the mix come out as the surface's light added to the bed's share,
// for a bed of the stream bed's colour in the light that reaches the water.
// Where even a full colour cannot reach that, as at a bright glint, the alpha
// rises and the glint covers the bed, as it does on real water.
const WATER_END = `
    vec3 waterSurface = combineColor(litArgs_albedo, litArgs_sheen_specularity, litArgs_clearcoat_specularity)
        + litArgs_emission;
    vec3 waterBedLight = courseWaterBedAlbedo * dDiffuseLight;
    vec3 waterSeen = gammaCorrectOutput(toneMap(addFog(
        waterSurface + courseWaterBed * waterBedLight)));
    vec3 waterBed = gammaCorrectOutput(toneMap(addFog(waterBedLight)));
    // The most the colour can add, and, in dim light, where the tone curve's
    // toe dims the bed's share below its encoded share, the least.
    vec3 waterNeed = (waterSeen - waterBed) / max(1.0 - waterBed, 0.001);
    vec3 waterShare = waterSeen / max(waterBed, 0.001);
    float courseWaterAlpha = clamp(max(max(
        1.0 - pow(courseWaterBed, 1.0 / 2.2),
        max(waterNeed.r, max(waterNeed.g, waterNeed.b))),
        1.0 - min(waterShare.r, min(waterShare.g, waterShare.b))), 0.001, 1.0);
    gl_FragColor.rgb = clamp(
        (waterSeen - (1.0 - courseWaterAlpha) * waterBed) / courseWaterAlpha,
        0.0, 1.0);
`;
// The same for the river, whose points carry their depth (vVertexColor.r):
// what passes through the water, and the bed beneath it, darken with depth.
// Its shares, too: thin at the bank, thinning at its far end
// (vVertexColor.g), and gone by the time the eye is far off, where the
// land's own painted river is the same to see.
const DEEP_WATER_SEEN = [150, 270] as const;
const DEEP_WATER_COMBINE = `vec2 deepWaterTransmission;
vec3 deepWaterBedAlbedo;
${WATER_COMBINE.replace("float courseWaterBed;", "float courseWaterBed;\nvoid getDeepWater() {\n    float deep = smoothstep(0.0, 0.85, vVertexColor.r);\n    deepWaterTransmission = vec2(mix(courseWaterTransmission.x, 0.06, deep), courseWaterTransmission.y);\n    deepWaterBedAlbedo = mix(vec3(0.12, 0.108, 0.082), vec3(0.02, 0.04, 0.055), deep);\n}")
  .replace("float facing =", "getDeepWater();\n    float facing =")
  .replace("* courseWaterTransmission.x * courseWaterTransmission.y;", "* deepWaterTransmission.x * deepWaterTransmission.y;")
  .replace("(1.0 - courseWaterTransmission.x)", "(1.0 - deepWaterTransmission.x)")}`;
const DEEP_WATER_END = `${WATER_END.replace("courseWaterBedAlbedo * dDiffuseLight", "deepWaterBedAlbedo * dDiffuseLight")}
    courseWaterAlpha *= smoothstep(0.0, 0.05, vVertexColor.r) * vVertexColor.g
        * (1.0 - smoothstep(${DEEP_WATER_SEEN[0].toFixed(1)}, ${DEEP_WATER_SEEN[1].toFixed(1)}, distance(vPositionW, view_position)));
`;
// Reads the alpha the water's end chunk sets just before it in main.
const WATER_OUTPUT_ALPHA = `
gl_FragColor.a = courseWaterAlpha;
`;
// How much of a pane's reflection is added on the gamma-encoded screen.
// Adding there overstates a faint reflection against a bright background,
// so it may be less than one.
const GLASS_REFLECTION_SHARE = 1.0;
// A window pane's colour and alpha: its body (the tint it scatters back) at
// its opacity, and its reflection added in full, with what is behind dimmed
// by as much as the reflection covers. Normal blending then gives the body
// at its opacity plus the reflection, over the rest of what is behind.
// Only the body takes fog (no course has any): fogging the reflection as a
// colour of its own would add the fog's colour a second time.
const GLASS_END = `
    vec3 glassBody = gammaCorrectOutput(toneMap(addFog(litArgs_albedo * dDiffuseLight + litArgs_emission)));
    vec3 glassShine = vec3(0.0);
#ifdef LIT_SPECULAR
    glassShine += dSpecularLight;
#endif
#ifdef LIT_REFLECTIONS
    glassShine += dReflection.rgb * dReflection.a;
#endif
    vec3 glassReflection = gammaCorrectOutput(toneMap(glassShine)) * ${GLASS_REFLECTION_SHARE.toFixed(3)};
    float courseGlassAlpha = clamp(
        litArgs_opacity + max(glassReflection.r, max(glassReflection.g, glassReflection.b)), 0.001, 1.0);
    gl_FragColor.rgb = clamp((glassBody * litArgs_opacity + glassReflection) / courseGlassAlpha, 0.0, 1.0);
`;
// Reads the alpha the glass's end chunk sets just before it in main.
const GLASS_OUTPUT_ALPHA = `
gl_FragColor.a = courseGlassAlpha;
`;
// The share of the bed's light clear water passes down through a 0.3 m
// stream and back up: it takes about a quarter of the red and almost none of
// the green and blue, applied here as one share weighted by brightness, with
// the scattered blue-green giving the tint. Water filling a wet surface's
// pores lets less of its light back out, so a submerged bed shows about 70%
// as bright as it is dry.
const WATER_TRANSMISSION = [0.93, 0.7];
// Clean river gravel of pale granite and limestone, a light, cool grey.
const GRAVEL_COLOR = "#a4a7a7";

// Scanned finishes (CC0 ambientCG scans, see docs/visual-identity.md). The
// albedo image stores each texel's colour as a quarter of its ratio to the
// scan's mean, so the finish keeps the palette's average colour while the scan
// supplies variation. The surface image packs the OpenGL normal's x and y
// with roughness.
const SCANNED_SURFACE_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
uniform sampler2D courseScanAlbedo;
uniform sampler2D courseScanSurface;
// x: texture repeats per metre, y: normal strength, z: share of the scan's
// own hue kept, w: the scan's mean roughness.
uniform vec4 courseScan;
vec4 courseScanSample;
// Mowing stripes: alternate 2 m bands lean +x and -x. A band looks lighter
// when its blades lean away from the viewer and darker when they lean toward.
float getMowingStripe(vec2 world) {
    float horizontal = length(dViewDirW.xz);
    if (courseFinish.z == 0.0 || horizontal < 0.001) return 0.0;
    float lean = clamp(sin(world.y * 1.5707963) * 6.0, -1.0, 1.0);
    return -lean * dViewDirW.x / horizontal * courseFinish.z;
}
void getAlbedo() {
    vec2 world = vPositionW.xz;
    vec2 uv = world * courseScan.x;
    vec3 ratio = texture2D(courseScanAlbedo, uv).rgb * 4.0;
    courseScanSample = texture2D(courseScanSurface, uv);
    float broad = texture2D(courseGrain, mat2(0.8, -0.6, 0.6, 0.8) * world / 48.0).g;
    // Brightness follows the scan; hue keeps only a share of its variation so
    // dim channels are not amplified into speckle.
    float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
    vec3 tint = mix(vec3(1.0), ratio / max(brightness, 0.002), courseScan.z);
    dAlbedo = material_diffuse * brightness * tint
        * (1.0 + (broad - 0.5) * courseFinish.y + getMowingStripe(world));
}
`;

const SCANNED_SURFACE_NORMAL = `
void getNormal() {
    vec2 slope = (courseScanSample.rg * 2.0 - 1.0) * courseScan.y;
    float up = sqrt(max(0.0, 1.0 - dot(slope, slope)));
    // Texture u follows world +x and the image's up (OpenGL green) world -z,
    // laid onto the face: a ramp's relief tilts with it. Only faces turned
    // up, at most about 25 degrees from level, carry the scan's relief.
    vec3 n = dVertexNormalW;
    vec3 across = normalize(vec3(1.0, 0.0, 0.0) - n * n.x);
    vec3 along = normalize(vec3(0.0, 0.0, 1.0) - n * n.z);
    dNormalW = n.y > 0.9
        ? normalize(across * slope.x + n * up - along * slope.y)
        : n;
}
`;

// Walls, posts, and frames stand any way up, so a triplanar finish takes the
// scan along each axis a face turns toward, blended where it turns between
// them; on walls the image's up is world up. Formwork and coating marks show
// on a cast or sprayed side; a top is trowelled or settles smooth, so faces
// turned up or down keep only part of the scan's variation and relief.
const TRIPLANAR_SURFACE_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
uniform sampler2D courseScanAlbedo;
uniform sampler2D courseScanSurface;
uniform vec4 courseScan;
// Faces turned up or down: their own scan (or the sides'), x: repeats per
// metre, y: normal strength, z: share of its variation kept, w: its mean
// roughness. courseGrime darkens walls with grime at ground level.
uniform sampler2D courseScanTopAlbedo;
uniform sampler2D courseScanTopSurface;
uniform vec4 courseScanTop;
uniform float courseGrime;
vec3 courseScanWeights;
vec4 courseScanX;
vec4 courseScanY;
vec4 courseScanZ;
vec4 courseScanSample;
void getAlbedo() {
    vec3 facing = pow(abs(dVertexNormalW), vec3(4.0));
    courseScanWeights = facing / (facing.x + facing.y + facing.z);
    vec3 at = vPositionW * courseScan.x;
    // Image rows run down from its top, so world up is -v on the sides.
    vec2 side = vec2(at.z, -at.y);
    vec2 front = vec2(at.x, -at.y);
    vec2 above = vPositionW.xz * courseScanTop.x;
    vec3 top = mix(vec3(1.0), texture2D(courseScanTopAlbedo, above).rgb * 4.0, courseScanTop.z);
    vec3 ratio = texture2D(courseScanAlbedo, side).rgb * 4.0 * courseScanWeights.x
        + top * courseScanWeights.y
        + texture2D(courseScanAlbedo, front).rgb * 4.0 * courseScanWeights.z;
    courseScanX = texture2D(courseScanSurface, side);
    courseScanY = texture2D(courseScanTopSurface, above);
    // The top's roughness, rescaled to the sides' mean so one gloss serves both.
    courseScanY.b = 1.0 - (1.0 - courseScanY.b) * (1.0 - courseScan.w) / max(1.0 - courseScanTop.w, 0.05);
    courseScanZ = texture2D(courseScanSurface, front);
    courseScanSample = courseScanX * courseScanWeights.x
        + courseScanY * courseScanWeights.y + courseScanZ * courseScanWeights.z;
    float broad = texture2D(courseGrain, mat2(0.8, -0.6, 0.6, 0.8) * vPositionW.xz / 48.0).g;
    float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
    vec3 tint = mix(vec3(1.0), ratio / max(brightness, 0.002), courseScan.z);
    float grime = 1.0 - courseGrime * (1.0 - smoothstep(0.0, 0.6, vPositionW.y));
    dAlbedo = material_diffuse * brightness * tint * grime * (1.0 + (broad - 0.5) * courseFinish.y);
}
`;

// Each plane's relief tilts the face along that plane's image axes.
const TRIPLANAR_SURFACE_NORMAL = `
void getNormal() {
    vec2 x = (courseScanX.rg * 2.0 - 1.0) * courseScan.y;
    vec2 y = (courseScanY.rg * 2.0 - 1.0) * courseScanTop.y;
    vec2 z = (courseScanZ.rg * 2.0 - 1.0) * courseScan.y;
    dNormalW = normalize(dVertexNormalW
        + courseScanWeights.x * vec3(0.0, x.y, x.x)
        + courseScanWeights.y * vec3(y.x, 0.0, -y.y)
        + courseScanWeights.z * vec3(z.x, z.y, 0.0));
}
`;

// Road paint: the asphalt's grain shows through it, darker in its pits, on
// faces turned up only; painted boards and kerb sides stay plain.
const PAINT_SURFACE_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseScanAlbedo;
uniform sampler2D courseScanSurface;
uniform vec4 courseScan;
vec4 courseScanSample;
void getAlbedo() {
    vec2 uv = vPositionW.xz * courseScan.x;
    float road = smoothstep(0.8, 0.95, dVertexNormalW.y);
    float brightness = dot(texture2D(courseScanAlbedo, uv).rgb * 4.0, vec3(0.2126, 0.7152, 0.0722));
    courseScanSample = mix(vec4(0.5, 0.5, courseScan.w, 1.0), texture2D(courseScanSurface, uv), road);
    // Paint fills the pores between the stones only partly: they show dark.
    float pits = 0.7 * (1.0 - smoothstep(0.35, 0.8, brightness));
    dAlbedo = material_diffuse * mix(1.0, mix(1.0, brightness, 0.5) * (1.0 - pits), road);
}
`;

// Sawn timber: its mesh's UVs are metres with u along each piece's grain,
// where the wood scan's grain runs. The normal map's UVs give the shader
// those UVs and a tangent frame from them; the map itself is never sampled.
const GRAIN_SURFACE_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
uniform sampler2D courseScanAlbedo;
uniform sampler2D courseScanSurface;
uniform vec4 courseScan;
vec4 courseScanSample;
void getAlbedo() {
    vec2 uv = {STD_NORMAL_TEXTURE_UV} * courseScan.x;
    vec3 ratio = texture2D(courseScanAlbedo, uv).rgb * 4.0;
    courseScanSample = texture2D(courseScanSurface, uv);
    float broad = texture2D(courseGrain, mat2(0.8, -0.6, 0.6, 0.8) * vPositionW.xz / 48.0).g;
    float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
    vec3 tint = mix(vec3(1.0), ratio / max(brightness, 0.002), courseScan.z);
    dAlbedo = material_diffuse * brightness * tint * (1.0 + (broad - 0.5) * courseFinish.y);
}
`;

// The scan's relief, in the frame of the UVs: x along the grain, and the
// image's up (OpenGL green) toward falling v.
const GRAIN_SURFACE_NORMAL = `
void getNormal() {
    vec2 slope = (courseScanSample.rg * 2.0 - 1.0) * courseScan.y;
    dNormalW = normalize(dTBN * vec3(slope, sqrt(max(0.0, 1.0 - dot(slope, slope)))));
}
`;

// A village's precast paving flags, 0.6 m square, in rows offset by half a
// flag, over the smooth concrete scan. The mesh's first UVs are the flags'
// coordinates in meters (x along the rows, y across them) and its second
// the rows' direction on the ground (build-rough-course.ts). Each flag takes
// its own tone, and about one in twelve is a paler replacement; joints are
// 8 mm, darker, and the arrises either side lean into them. Joints and
// arrises are box-filtered over the pixel's footprint and fade into the
// flags' mean once a joint is thinner than a pixel, and flag tones once a
// flag is a few pixels long, so the far field reads as calm paving. The
// constants keep the paving's mean at the finish's color. Faces turned up
// only.
const FLAG = {
  arris: 0.005,
  // How much darker a joint is.
  dark: 0.35,
  joint: 0.008,
  // A replacement's brightness over its neighbors'.
  pale: 1.12,
  replaced: 11 / 12,
  size: COURSE_FLAG_SIZE,
  // The arris's slope.
  slope: 0.5,
  // Each flag's tone, either side of its mean.
  spread: 0.06,
};
const FLAG_JOINT_SHARE = FLAG.joint / FLAG.size;
const FLAG_MEAN_TONE =
  1 / (1 - FLAG.dark * (2 * FLAG_JOINT_SHARE - FLAG_JOINT_SHARE ** 2));
const FLAG_BASE_TONE = (FLAG_MEAN_TONE * 12) / (11 + FLAG.pale);
const glsl = (value: number) => value.toFixed(6);

// A house's plain indoor finishes, drawn on whichever axis plane a face
// lies closest to, so walls and ceilings take the grain as floors do. The
// first variation is a fine grain a few millimetres across; the second, a
// trowel's or a brush's mottle: the fine grain's noise drawn tens of
// centimetres across.
const PLAIN_TRIPLANAR_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
void getAlbedo() {
    vec3 facing = abs(dVertexNormalW);
    vec2 world = facing.y > max(facing.x, facing.z)
        ? vPositionW.xz
        : facing.x > facing.z ? vPositionW.zy : vPositionW.xy;
    float grain = texture2D(courseGrain, world / 1.8).r;
    float mottle = texture2D(courseGrain, world / 40.0 + 0.37).r * 0.6
        + texture2D(courseGrain, mat2(0.8, -0.6, 0.6, 0.8) * world / 110.0 + 0.71).r * 0.4;
    float variation = (grain - 0.57) * courseFinish.x + (mottle - 0.57) * courseFinish.y;
    dAlbedo = material_diffuse * (1.0 + variation);
}
`;

// Wall plaster, hand-trowelled: the kit's scanned plaster (its stucco's,
// course-building-kit-materials.ts) on whichever axis plane a face lies
// closest to, its tone kept in part (coursePlaster.z) and its fine relief
// shown; and over it the trowel's broad, soft undulations, a few tens of
// centimetres across, which tilt the face so the light falls unevenly across
// a wall. Each is faded to flat as it shrinks toward a pixel, so a wall seen
// from across the room or at a grazing angle neither swims nor shimmers.
// courseFinish: x, the fine grain's share; y, the trowel's tilt; z, how
// much paler faces turned down (a ceiling) are, as a ceiling is skimmed.
const PLASTER_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
uniform sampler2D coursePlasterAlbedo;
uniform sampler2D coursePlasterSurface;
// x: repeats per metre, y: relief, z: share of the scan's tone kept, w: its mean roughness.
uniform vec4 coursePlaster;
vec4 coursePlasterSample;
vec3 coursePlasterTilt;
float coursePlasterHash(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1030));
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x);
}
// Value noise and its gradient, for a smooth height and its slope at once.
vec3 coursePlasterNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 w = f * f * (3.0 - 2.0 * f);
    vec2 dw = 6.0 * f * (1.0 - f);
    float a = coursePlasterHash(i);
    float b = coursePlasterHash(i + vec2(1.0, 0.0));
    float c = coursePlasterHash(i + vec2(0.0, 1.0));
    float d = coursePlasterHash(i + vec2(1.0, 1.0));
    float k = a - b - c + d;
    return vec3(a + (b - a) * w.x + (c - a) * w.y + k * w.x * w.y, dw * (vec2(b - a, c - a) + k * w.yx));
}
// The trowelled coat's slope, in units of its tilt: two octaves of its
// height, about 45 cm and 17 cm across, the finer turned against the walls.
vec2 coursePlasterTrowel(vec2 p) {
    const mat2 TURN = mat2(0.8, -0.6, 0.6, 0.8);
    vec2 broad = coursePlasterNoise(p / 0.45 + 3.7).yz / 0.45;
    vec2 fine = transpose(TURN) * coursePlasterNoise(TURN * p / 0.17 + 11.3).yz * (0.45 / 0.17);
    return broad + fine;
}
void getAlbedo() {
    vec3 normal = dVertexNormalW;
    vec3 facing = abs(normal);
    // The face's plane and its two axes in the world.
    vec3 u;
    vec3 v;
    if (facing.y > max(facing.x, facing.z)) {
        u = vec3(1.0, 0.0, 0.0);
        v = vec3(0.0, 0.0, 1.0);
    } else if (facing.x > facing.z) {
        u = vec3(0.0, 0.0, 1.0);
        v = vec3(0.0, 1.0, 0.0);
    } else {
        u = vec3(1.0, 0.0, 0.0);
        v = vec3(0.0, 1.0, 0.0);
    }
    vec2 world = vec2(dot(vPositionW, u), dot(vPositionW, v));
    vec2 footprint = max(fwidth(world), vec2(0.00001));
    float pixel = max(footprint.x, footprint.y);
    // The scan, its rows running down the wall.
    vec2 at = vec2(world.x, -world.y) * coursePlaster.x;
    vec3 ratio = texture2D(coursePlasterAlbedo, at).rgb * 4.0;
    coursePlasterSample = texture2D(coursePlasterSurface, at);
    float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
    float grain = texture2D(courseGrain, world / 1.8).r;
    // The trowel's slope, fading out as its finer octave nears a pixel and
    // gone before the broader does.
    float fade = 1.0 - smoothstep(0.02, 0.12, pixel);
    vec2 slope = coursePlasterTrowel(world) * courseFinish.y * fade;
    // The scan's own relief, in the same frame, fading as its texels do.
    vec2 relief = (coursePlasterSample.rg * 2.0 - 1.0) * vec2(1.0, -1.0) * coursePlaster.y
        * (1.0 - smoothstep(0.004, 0.02, pixel));
    coursePlasterTilt = (u * (slope.x + relief.x) + v * (slope.y + relief.y));
    float ceiling = step(0.5, -normal.y) * courseFinish.z;
    dAlbedo = material_diffuse * mix(1.0, brightness, coursePlaster.z)
        * (1.0 + (grain - 0.57) * courseFinish.x) * (1.0 + ceiling);
}
`;

const PLASTER_NORMAL = `
void getNormal() {
    dNormalW = normalize(dVertexNormalW + coursePlasterTilt - dVertexNormalW * dot(coursePlasterTilt, dVertexNormalW));
}
`;

// The plaster keeps its gloss on average; the scan only varies it.
const PLASTER_GLOSS = `
uniform float material_gloss;
void getGlossiness() {
    float relative = (1.0 - coursePlasterSample.b) / max(1.0 - coursePlaster.w, 0.05);
    dGlossiness = clamp(material_gloss * relative, 0.0, 1.0) + 0.0000001;
}
`;

/**
 * The kit's plaster scan as wall plaster lays it: metres a repeat, its
 * relief, the share of its tone kept, and its packed roughness's mean
 * (course-building-kit-materials.ts's PLASTER: 1.5 m, 0.79). Laid smaller
 * and its tone and relief softened, as a room's trowelled coat is finer and
 * smoother than a house's render outside.
 */
const WALL_PLASTER = { metres: 1.2, normal: 0.35, tone: 0.35, roughness: 0.79 } as const;

/** Quarry tiles: square, laid in a grid along the course's axes, in metres. */
const CLAY_TILE = { joint: 0.006, size: 0.15 } as const;

// Quarry tiles laid in a square grid on the face's plane, each its own tone
// of the fired clay, with darker grout joints. Each joint is box-filtered
// over the pixel's footprint, so one thinner than a pixel is averaged rather
// than sampled; and as a tile shrinks toward a pixel (its footprint from a
// quarter to over half a tile) joints and tones fade to their mean, so a
// floor seen far off and low is one even tone instead of a ringing grid.
const CLAY_TILE_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
float courseTileHash(vec2 id) {
    vec3 p = fract(id.xyx * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
}
void getAlbedo() {
    vec3 facing = abs(dVertexNormalW);
    vec2 world = facing.y > max(facing.x, facing.z)
        ? vPositionW.xz
        : facing.x > facing.z ? vPositionW.zy : vPositionW.xy;
    vec2 cell = world / ${glsl(CLAY_TILE.size)};
    vec2 id = floor(cell);
    // Distance to the nearest joint's centre line, in metres.
    vec2 edge = (0.5 - abs(cell - id - 0.5)) * ${glsl(CLAY_TILE.size)};
    vec2 footprint = max(fwidth(world), vec2(0.00001));
    vec2 reach = 0.5 * footprint;
    vec2 joint = max(min(edge + reach, vec2(${glsl(CLAY_TILE.joint / 2)}))
        - max(edge - reach, vec2(${glsl(-CLAY_TILE.joint / 2)})), 0.0) / footprint;
    float far = smoothstep(${glsl(CLAY_TILE.size * 0.25)}, ${glsl(CLAY_TILE.size * 0.6)}, max(footprint.x, footprint.y));
    joint = mix(joint, vec2(${glsl(CLAY_TILE.joint / CLAY_TILE.size)}), far);
    float covered = joint.x + joint.y - joint.x * joint.y;
    float tone = 1.0 + (courseTileHash(id) - 0.5) * 0.16;
    tone = mix(tone, 1.0, far);
    float grain = texture2D(courseGrain, world / 1.8).r;
    dAlbedo = material_diffuse * tone * (1.0 + (grain - 0.57) * courseFinish.x) * (1.0 - 0.32 * covered);
}
`;
// A village's close-board fence (course-fence.ts): feather-edge boards, each
// showing about 10 cm of its face, nailed upright on a gravel board 15 cm
// deep, between posts, under a capping rail; a gate's leaf, boarded the same
// way, braced by three ledges. Each piece's mesh says what it is (its second
// UVs: its kind, and whether its length runs along z). Drawn from world
// positions on each face's own plane: along the piece and up it (on a level
// face, across it). The wood scan's grain runs up a board or a post and
// along the gravel board, ledges, and capping, each board taking its own
// piece of the scan and its own tone, about one in fourteen a paler, warmer
// replacement. A feather-edge board's face leans from its thin edge out to
// its thick one, which casts a dark line on the next board; the line, the
// gravel board's butt joints, and the shadow under the boards' feet and each
// ledge are box-filtered over the pixel's footprint and, with each board's
// tone and hue, fade to their mean once a board is a few pixels wide, as the
// clay tiles' joints and tones do. Rain
// streaks run down the boards, and their feet are darker where it splashes.
// Sizes in metres.
const FENCE_BOARDS = {
  board: 0.1,
  // How far each joint between boards wanders, as a share of a board.
  wander: 0.3,
  // The dark line under a board's thick edge, and how dark it is.
  shadow: 0.006,
  dark: 0.5,
  // Each board's tone, either side of its mean; the replacements' share and tone.
  spread: 0.09,
  fresh: 1 / 14,
  freshTone: 1.12,
  // A board's lean, as its face's slope.
  lean: 0.12,
  gravel: 0.15,
  gravelLength: 1.8,
  gravelTone: 0.78,
  ledges: [0.18, 0.74, 1.3],
  ledge: 0.12,
  post: 0.84,
  capping: 0.9,
  endGrain: 0.62,
  // How much darker a board is at its foot, where rain splashes it.
  splash: 0.14,
} as const;
// The boards' mean tone and hue, which each board's fades to far off:
// thirteen in fourteen weathered (tone 1 on average, hue between the two
// weathered hues), one a paler, warmer replacement.
const FENCE_FRESH_HUE = [1.04, 1.0, 0.93] as const;
const FENCE_WEATHERED_HUE = [0.98 / 2 + 1.02 / 2, 1.0, 1.02 / 2 + 0.97 / 2] as const;
const FENCE_BOARD_MEAN = {
  tone: 1 - FENCE_BOARDS.fresh + FENCE_BOARDS.fresh * FENCE_BOARDS.freshTone,
  hue: FENCE_WEATHERED_HUE.map((weathered, channel) => weathered * (1 - FENCE_BOARDS.fresh) + FENCE_FRESH_HUE[channel]! * FENCE_BOARDS.fresh),
} as const;
const FENCE_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
uniform sampler2D courseScanAlbedo;
uniform sampler2D courseScanSurface;
uniform vec4 courseScan;
vec4 courseScanSample;
// The scan's axes on the face, in the world (u along the grain), and a
// board's lean.
vec3 courseBoardU;
vec3 courseBoardV;
vec3 courseBoardLean;
float courseBoardHash(vec2 id) {
    vec3 p = fract(id.xyx * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
}
// The share of a pixel, footprint wide and edge from a line's centre, that
// a line width wide covers.
float courseLineCover(float edge, float footprint, float width) {
    float reach = 0.5 * footprint;
    return max(min(edge + reach, width * 0.5) - max(edge - reach, -width * 0.5), 0.0) / footprint;
}
// Where the joint after board k lies along the fence.
float courseBoardJoint(float k) {
    return (k + ${glsl(FENCE_BOARDS.wander)} * (courseBoardHash(vec2(k, 1.7)) - 0.5)) * ${glsl(FENCE_BOARDS.board)};
}
void getAlbedo() {
    vec2 piece = {STD_DIFFUSEDETAIL_TEXTURE_UV};
    float kind = floor(piece.x + 0.5);
    vec3 n = dVertexNormalW;
    vec3 facing = abs(n);
    bool level = facing.y > max(facing.x, facing.z);
    vec3 along = (level ? piece.y > 0.5 : facing.x > facing.z) ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    vec3 up = level ? along.zyx : vec3(0.0, 1.0, 0.0);
    float s = dot(vPositionW, along);
    float t = dot(vPositionW, up);
    vec2 footprint = max(fwidth(vec2(s, t)), vec2(0.00001));
    // A board's or a line's detail fades as a board shrinks to a few pixels.
    float far = smoothstep(${glsl(FENCE_BOARDS.board * 0.25)}, ${glsl(FENCE_BOARDS.board * 0.6)}, max(footprint.x, footprint.y));
    float tone = 1.0;
    vec3 hue = vec3(1.0);
    float shade = 0.0;
    bool upright = true;
    float shift = 0.0;
    courseBoardLean = vec3(0.0);
    if (kind == 1.0) {
        // A post: its grain up its sides, end grain on its top.
        tone = level ? ${glsl(FENCE_BOARDS.post * FENCE_BOARDS.endGrain)} : ${glsl(FENCE_BOARDS.post)};
    } else if (kind == 2.0 || level) {
        // The capping, and a run's or a leaf's top: grain along it.
        upright = false;
        tone = kind == 2.0 ? ${glsl(FENCE_BOARDS.capping)} : 1.0;
    } else if (kind == 0.0 && t < ${glsl(FENCE_BOARDS.gravel)}) {
        // The gravel board, in lengths butted end to end, damp and darker.
        upright = false;
        float stretch = floor(s / ${glsl(FENCE_BOARDS.gravelLength)});
        tone = ${glsl(FENCE_BOARDS.gravelTone)} * (1.0 + (courseBoardHash(vec2(stretch, 5.1)) - 0.5) * 0.1);
        hue = vec3(0.97, 1.0, 0.95);
        shift = courseBoardHash(vec2(stretch, 2.3)) * 5.0;
        float butt = abs(s - (stretch + 0.5) * ${glsl(FENCE_BOARDS.gravelLength)});
        shade = courseLineCover(${glsl(FENCE_BOARDS.gravelLength / 2)} - butt, footprint.x, ${glsl(FENCE_BOARDS.shadow)});
        // The boards' feet overhang it and shade its top.
        shade += courseLineCover(${glsl(FENCE_BOARDS.gravel)} - t, footprint.y, ${glsl(FENCE_BOARDS.shadow * 2)});
        shade = mix(shade, ${glsl(FENCE_BOARDS.shadow / FENCE_BOARDS.gravel)}, far);
    } else {
        // The boards: which one this is, between its wandering joints.
        float k = floor(s / ${glsl(FENCE_BOARDS.board)});
        float board = s < courseBoardJoint(k) ? k - 1.0 : s >= courseBoardJoint(k + 1.0) ? k + 1.0 : k;
        float start = courseBoardJoint(board);
        float end = courseBoardJoint(board + 1.0);
        float across = clamp((s - start) / (end - start), 0.0, 1.0);
        float h = courseBoardHash(vec2(board, 9.3));
        bool fresh = h > ${glsl(1 - FENCE_BOARDS.fresh)};
        tone = fresh
            ? ${glsl(FENCE_BOARDS.freshTone)}
            : 1.0 + (h / ${glsl(1 - FENCE_BOARDS.fresh)} - 0.5) * ${glsl(2 * FENCE_BOARDS.spread)};
        hue = fresh
            ? vec3(${FENCE_FRESH_HUE.map(glsl).join(", ")})
            : mix(vec3(0.98, 1.0, 1.02), vec3(1.02, 1.0, 0.97), courseBoardHash(vec2(board, 4.1)));
        // A board's tone and hue fade to the boards' mean as it shrinks to a
        // few pixels, as its joint does, so a fence far off or seen along its
        // length is one even tone rather than shimmering boards.
        tone = mix(tone, ${glsl(FENCE_BOARD_MEAN.tone)}, far);
        hue = mix(hue, vec3(${FENCE_BOARD_MEAN.hue.map(glsl).join(", ")}), far);
        // Paler toward its thick edge, which catches the light.
        tone *= mix(0.95 + 0.07 * across, 0.985, far);
        shift = courseBoardHash(vec2(board, 2.9)) * 5.0;
        shade = mix(courseLineCover(min(s - start, end - s), footprint.x, ${glsl(FENCE_BOARDS.shadow)}),
            ${glsl(FENCE_BOARDS.shadow / FENCE_BOARDS.board)}, far);
        courseBoardLean = -along * ${glsl(FENCE_BOARDS.lean)} * (1.0 - far);
        if (kind == 3.0) {
            // A leaf's ledges, grain along them, each shading the boards under it.
            ${FENCE_BOARDS.ledges
              .map(
                (foot) => `
            if (t >= ${glsl(foot)} && t < ${glsl(foot + FENCE_BOARDS.ledge)}) {
                upright = false;
                tone = ${glsl(0.93 * (1 + (((foot * 7.3) % 1) - 0.5) * 0.1))};
                shift = ${glsl((foot * 13.7) % 5)};
                shade = 0.0;
                courseBoardLean = vec3(0.0);
            }
            shade += courseLineCover(t - ${glsl(foot - FENCE_BOARDS.shadow)}, footprint.y, ${glsl(FENCE_BOARDS.shadow * 2)}) * (1.0 - far);`,
              )
              .join("")}
        }
    }
    courseBoardU = upright ? up : along;
    courseBoardV = upright ? along : up;
    vec2 grainUv = (upright ? vec2(t, s + shift) : vec2(s + shift, t)) * courseScan.x;
    // Each board's own piece of the scan jumps at its joints, so the scan is
    // sampled with the gradients of the unshifted coordinates: a pixel on a
    // joint takes the same mip as its neighbors, not the smallest.
    vec2 gradX = dFdx(vec2(s, t)) * courseScan.x;
    vec2 gradY = dFdy(vec2(s, t)) * courseScan.x;
    if (upright) {
        gradX = gradX.yx;
        gradY = gradY.yx;
    }
    vec3 ratio = texture2DGrad(courseScanAlbedo, grainUv, gradX, gradY).rgb * 4.0;
    courseScanSample = texture2DGrad(courseScanSurface, grainUv, gradX, gradY);
    float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
    vec3 tint = mix(vec3(1.0), ratio / max(brightness, 0.002), courseScan.z);
    // Rain streaks, a centimetre or two across and tens long, and broad
    // weathering metres across.
    float streak = texture2D(courseGrain, vec2(s / 7.7, vPositionW.y / 200.0)).r;
    float broad = texture2D(courseGrain, mat2(0.8, -0.6, 0.6, 0.8) * vec2(s, vPositionW.y) / 6.0).g;
    float splash = 1.0 - ${glsl(FENCE_BOARDS.splash)} * (1.0 - smoothstep(0.0, 0.5, vPositionW.y));
    dAlbedo = material_diffuse * brightness * tint * hue * tone * splash
        * (1.0 + (streak - 0.57) * courseFinish.x) * (1.0 + (broad - 0.5) * courseFinish.y)
        * (1.0 - ${glsl(FENCE_BOARDS.dark)} * min(shade, 1.0));
}
`;

// The scan's relief on the face, x along its grain and the image's up
// (OpenGL green) toward falling v, as the other finishes lay it, and a
// feather-edge board's lean.
const FENCE_NORMAL = `
void getNormal() {
    vec2 slope = (courseScanSample.rg * 2.0 - 1.0) * courseScan.y;
    vec3 tilt = courseBoardU * slope.x - courseBoardV * slope.y + courseBoardLean;
    dNormalW = normalize(dVertexNormalW + tilt - dVertexNormalW * dot(tilt, dVertexNormalW));
}
`;

// Sandstone flagstones, laid in courses: rectangles of the stone's gray-buff,
// in courses 45, 60, and 75 cm wide (each 1.8 m band of three in its own
// order) running along z, each course cut into flags 30 to 60 cm long, about
// one in four left 90 cm whole, the course's joints set off from its
// neighbors'. Every course and flag comes from a hash of where it lies, so no
// pattern repeats. Each flag takes its own tone between gray and buff; the
// joints, 12 mm, are dark with old soil and, here and there, moss, and the
// arrises either side lean into them. Joints and arrises are box-filtered
// and fade into their mean once thinner than a pixel, and the flags' tones
// once a flag is a few pixels across. The stone's grain is the smooth
// concrete scan, twice, at two sizes and turns, so its repeat never shows.
// Faces turned up only. The courses are laid from the village's back wall
// line (x 139, where Longeron Crossing's patios and paved yard meet their
// houses), so each begins with a whole course at the house and is cut, if at
// all, at its far edge, as a laid patio is; the bands still repeat every
// 1.8 m from there across the world, and every hash is still by world cell.
const FLAGSTONES = {
  start: 139,
  band: 0.45 + 0.6 + 0.75,
  courses: [0.45, 0.6, 0.75],
  cell: 0.9,
  shortest: 0.3,
  whole: 0.25,
  joint: 0.012,
  arris: 0.006,
  slope: 0.4,
  // Each flag's tone, either side of its mean, and its hue, gray to buff.
  spread: 0.09,
  gray: [0.97, 1.0, 1.03],
  buff: [1.05, 1.0, 0.9],
  // How dark a joint's soil is, and the moss in it (linear albedo).
  jointDark: 0.4,
  moss: [0.075, 0.095, 0.04],
  mossShare: 0.7,
  // A flag's rim, darker within a few centimetres of its joints.
  rim: 0.04,
  rimDark: 0.08,
} as const;
const FLAGSTONE_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
uniform sampler2D courseScanAlbedo;
uniform sampler2D courseScanSurface;
uniform vec4 courseScan;
vec4 courseScanSample;
// The arrises' lean toward the nearest joints, along world x and z.
vec2 courseStoneTilt;
float courseStoneHash(vec2 id) {
    vec3 p = fract(id.xyx * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
}
void getAlbedo() {
    const mat2 TURN_A = mat2(0.8, -0.6, 0.6, 0.8);
    const mat2 TURN_B = mat2(0.28, 0.96, -0.96, 0.28);
    const vec3 LUMINANCE = vec3(0.2126, 0.7152, 0.0722);
    vec2 world = vPositionW.xz;
    // The course, across x, in bands from the wall line.
    float laid = world.x - ${glsl(FLAGSTONES.start)};
    float band = floor(laid / ${glsl(FLAGSTONES.band)});
    // (The order's hash is seeded so that the patios, 2.6 m deep, end in a
    // course cut to 0.35 m at the lawn, not a 5 cm sliver.)
    float order = floor(courseStoneHash(vec2(band, 11.0)) * 6.0);
    vec3 a = vec3(${FLAGSTONES.courses.map(glsl).join(", ")});
    vec3 widths = order < 1.0 ? a.xyz : order < 2.0 ? a.xzy : order < 3.0 ? a.yxz : order < 4.0 ? a.yzx : order < 5.0 ? a.zxy : a.zyx;
    float x = laid - band * ${glsl(FLAGSTONES.band)};
    float course = x < widths.x ? 0.0 : x < widths.x + widths.y ? 1.0 : 2.0;
    float start = course == 0.0 ? 0.0 : course == 1.0 ? widths.x : widths.x + widths.y;
    float width = course == 0.0 ? widths.x : course == 1.0 ? widths.y : widths.z;
    float line = band * 3.0 + course;
    // The flag, along z: cells set off along each course, each cut once or left whole.
    float run = world.y + courseStoneHash(vec2(line, 3.0)) * ${glsl(FLAGSTONES.cell)};
    float cell = floor(run / ${glsl(FLAGSTONES.cell)});
    float inCell = run - cell * ${glsl(FLAGSTONES.cell)};
    float h = courseStoneHash(vec2(line, cell));
    float cut = h < ${glsl(FLAGSTONES.whole)}
        ? ${glsl(FLAGSTONES.cell)}
        : ${glsl(FLAGSTONES.shortest)} + (h - ${glsl(FLAGSTONES.whole)}) / ${glsl(1 - FLAGSTONES.whole)} * ${glsl(FLAGSTONES.cell - 2 * FLAGSTONES.shortest)};
    float second = step(cut, inCell);
    float from = second * cut;
    float to = mix(cut, ${glsl(FLAGSTONES.cell)}, second);
    vec2 id = vec2(line, cell * 2.0 + second);
    vec2 within = vec2((x - start) / width, (inCell - from) / (to - from));
    // Distance to the flag's nearest joints' center lines, in meters.
    vec2 edge = vec2(min(x - start, start + width - x), min(inCell - from, to - inCell));
    vec2 footprint = max(fwidth(world), vec2(0.00001));
    vec2 reach = 0.5 * footprint;
    vec2 joint = max(min(edge + reach, vec2(${glsl(FLAGSTONES.joint / 2)}))
        - max(edge - reach, vec2(${glsl(-FLAGSTONES.joint / 2)})), 0.0) / footprint;
    vec2 arris = max(min(edge + reach, vec2(${glsl(FLAGSTONES.joint / 2 + FLAGSTONES.arris)}))
        - max(edge - reach, vec2(${glsl(-FLAGSTONES.joint / 2 - FLAGSTONES.arris)})), 0.0) / footprint - joint;
    float far = smoothstep(${glsl(FLAGSTONES.joint)}, ${glsl(3 * FLAGSTONES.joint)}, max(footprint.x, footprint.y));
    // The joints' mean share: a course is 0.6 m wide, a flag 0.51 m long, on average.
    joint = mix(joint, vec2(${glsl(FLAGSTONES.joint / 0.6)}, ${glsl(FLAGSTONES.joint / 0.514)}), far);
    float covered = joint.x + joint.y - joint.x * joint.y;
    float tiny = smoothstep(0.1, 0.25, max(footprint.x, footprint.y));
    float tone = mix(1.0 + (courseStoneHash(id + 0.5) - 0.5) * ${glsl(2 * FLAGSTONES.spread)}, 1.0, tiny);
    vec3 gray = vec3(${FLAGSTONES.gray.map(glsl).join(", ")});
    vec3 buff = vec3(${FLAGSTONES.buff.map(glsl).join(", ")});
    vec3 hue = mix(mix(gray, buff, courseStoneHash(id + 7.3)), mix(gray, buff, 0.5), tiny);
    float rim = 1.0 - ${glsl(FLAGSTONES.rimDark)} * (1.0 - smoothstep(0.0, ${glsl(FLAGSTONES.rim)}, min(edge.x, edge.y))) * (1.0 - far);
    vec2 uv = TURN_A * world * courseScan.x;
    vec3 ratio = texture2D(courseScanAlbedo, uv).rgb * 4.0;
    vec3 coarse = texture2D(courseScanAlbedo, TURN_B * world * courseScan.x * 0.37 + 0.5).rgb * 4.0;
    courseScanSample = texture2D(courseScanSurface, uv);
    float brightness = dot(mix(ratio, coarse, 0.4), LUMINANCE);
    vec3 tint = mix(vec3(1.0), ratio / max(dot(ratio, LUMINANCE), 0.002), courseScan.z);
    float broad = texture2D(courseGrain, TURN_A * world / 48.0).g;
    vec3 stone = material_diffuse * brightness * tint * hue * tone * rim * (1.0 + (broad - 0.5) * courseFinish.y);
    // Moss, in blotches a hand or two across, in some of the joints.
    float blotch = texture2D(courseGrain, world / 40.0).r * 0.5 + texture2D(courseGrain, TURN_B * world / 97.0 + 0.3).r * 0.5;
    float moss = smoothstep(0.58, 0.72, blotch) * ${glsl(FLAGSTONES.mossShare)};
    vec3 soil = mix(material_diffuse * ${glsl(FLAGSTONES.jointDark)}, vec3(${FLAGSTONES.moss.map(glsl).join(", ")}), moss);
    float face = smoothstep(0.8, 0.95, dVertexNormalW.y);
    dAlbedo = mix(stone, soil, covered * face);
    courseStoneTilt = sign(within - 0.5) * arris * (1.0 - far) * ${glsl(FLAGSTONES.slope)} * face;
}
`;

// The scan's relief, turned back from the first sample's turn, and the
// arrises' lean, on faces turned up.
const FLAGSTONE_NORMAL = `
void getNormal() {
    vec2 scan = (courseScanSample.rg * 2.0 - 1.0) * courseScan.y;
    vec2 slope = scan.x * vec2(0.8, 0.6) - scan.y * vec2(-0.6, 0.8) + courseStoneTilt;
    float up = sqrt(max(0.0, 1.0 - dot(slope, slope)));
    vec3 n = dVertexNormalW;
    dNormalW = n.y > 0.9 ? normalize(vec3(slope.x, 0.0, slope.y) + n * up) : n;
}
`;

// Clay pavers, 215 × 102.5 mm, laid in herringbone at 45° to x (so its
// zigzags run along x), on sand with 10 mm sand-filled joints: twice a
// paver's width and a joint make its length, as herringbone needs. The
// pattern is the 2 × 1 herringbone tiling, in units of a paver's width and a
// joint: a paver lying along a, its corner at (i + 2j, i - 2j), and one
// lying along b, at (i + 2j, i - 2j + 1). Each takes its own tone from a hash
// of which it is: brick red to rust brown, about one in eight darker, all
// grayed, as old clay is. The joints are box-filtered and fade into their
// mean once thinner than a pixel, and the pavers' tones once a paver is a
// few pixels across, so it cannot shimmer. The clay's grain is the smooth
// concrete scan, as the flagstones'. Down the middle of a course's long
// paved path (getCourseBrickWear finds it, Longeron Crossing's end-yard path
// at z 11) feet have worn the pavers paler; a course without one has none.
// Faces turned up only.
const BRICKS = {
  unit: 0.1125,
  joint: 0.01,
  arris: 0.004,
  slope: 0.35,
  // Each paver's tone either side of its mean, its hue between brick red
  // and rust brown, and the darker ones.
  spread: 0.08,
  red: [1.04, 0.97, 0.98],
  brown: [1.0, 0.99, 0.91],
  darkShare: 0.12,
  dark: 0.8,
  // The joints' sand, a dull buff (linear albedo), and old soil in them.
  sand: [0.27, 0.23, 0.165],
  // The worn line: its half width, and how much paler and grayer the
  // pavers are on it. Where it runs comes from the course.
  wear: { half: 0.55, pale: 0.14, gray: 0.35 },
} as const;
const BRICK_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
uniform sampler2D courseScanAlbedo;
uniform sampler2D courseScanSurface;
uniform vec4 courseScan;
// The worn line: its middle across the path, whether it runs along z (1) or
// x (0), and where along it starts and ends; all zero, none.
uniform vec4 courseBrickWear;
vec4 courseScanSample;
// The arrises' lean toward the nearest joints, along world x and z.
vec2 courseStoneTilt;
float courseStoneHash(vec2 id) {
    vec3 p = fract(id.xyx * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
}
void getAlbedo() {
    const mat2 TURN_A = mat2(0.8, -0.6, 0.6, 0.8);
    const mat2 TURN_B = mat2(0.28, 0.96, -0.96, 0.28);
    const vec3 LUMINANCE = vec3(0.2126, 0.7152, 0.0722);
    const float UNIT = ${glsl(BRICKS.unit)};
    vec2 world = vPositionW.xz;
    // The pattern's axes, a and b, at 45° either side of x, in meters.
    vec2 ab = vec2(dot(world, vec2(0.70710678, -0.70710678)), dot(world, vec2(0.70710678, 0.70710678)));
    vec2 g = ab / UNIT;
    float fa = floor(g.x);
    float fb = floor(g.y);
    // Which paver: one along a if its row's run covers the point, else one along b.
    vec2 id;
    vec2 local;
    vec2 size;
    if (mod(g.x - fb, 4.0) < 2.0) {
        float j = floor((g.x - fb) / 4.0);
        id = vec2(fb + 2.0 * j, j);
        local = vec2(g.x - fb - 4.0 * j, g.y - fb);
        size = vec2(2.0, 1.0);
    } else {
        float r = g.y - fa - 1.0;
        float j = ceil(-r / 4.0);
        id = vec2(fa - 2.0 * j + 0.5, j + 0.5);
        local = vec2(g.x - fa, r + 4.0 * j);
        size = vec2(1.0, 2.0);
    }
    // Distance to the paver's nearest joints' center lines, in meters, along a and b.
    vec2 edge = min(local, size - local) * UNIT;
    vec2 footprint = max(fwidth(ab), vec2(0.00001));
    vec2 reach = 0.5 * footprint;
    vec2 joint = max(min(edge + reach, vec2(${glsl(BRICKS.joint / 2)}))
        - max(edge - reach, vec2(${glsl(-BRICKS.joint / 2)})), 0.0) / footprint;
    vec2 arris = max(min(edge + reach, vec2(${glsl(BRICKS.joint / 2 + BRICKS.arris)}))
        - max(edge - reach, vec2(${glsl(-BRICKS.joint / 2 - BRICKS.arris)})), 0.0) / footprint - joint;
    float widest = max(footprint.x, footprint.y);
    float far = smoothstep(${glsl(BRICKS.joint)}, ${glsl(3 * BRICKS.joint)}, widest);
    // The joints' mean share along each axis, over pavers both ways.
    joint = mix(joint, vec2(${glsl((0.75 * BRICKS.joint) / BRICKS.unit)}), far);
    float covered = joint.x + joint.y - joint.x * joint.y;
    float tiny = smoothstep(0.015, 0.05, widest);
    float h = courseStoneHash(id + 0.5);
    float dark = mix(h < ${glsl(BRICKS.darkShare)} ? ${glsl(BRICKS.dark)} : 1.0, ${glsl(1 - BRICKS.darkShare * (1 - BRICKS.dark))}, tiny);
    float tone = mix(1.0 + (courseStoneHash(id + 2.7) - 0.5) * ${glsl(2 * BRICKS.spread)}, 1.0, tiny) * dark;
    vec3 red = vec3(${BRICKS.red.map(glsl).join(", ")});
    vec3 brown = vec3(${BRICKS.brown.map(glsl).join(", ")});
    vec3 hue = mix(mix(red, brown, courseStoneHash(id + 7.3)), mix(red, brown, 0.5), tiny);
    vec2 uv = TURN_A * world * courseScan.x;
    vec3 ratio = texture2D(courseScanAlbedo, uv).rgb * 4.0;
    vec3 coarse = texture2D(courseScanAlbedo, TURN_B * world * courseScan.x * 0.37 + 0.5).rgb * 4.0;
    courseScanSample = texture2D(courseScanSurface, uv);
    float brightness = dot(mix(ratio, coarse, 0.4), LUMINANCE);
    vec3 tint = mix(vec3(1.0), ratio / max(dot(ratio, LUMINANCE), 0.002), courseScan.z);
    float broad = texture2D(courseGrain, TURN_A * world / 48.0).g;
    vec3 clay = material_diffuse * brightness * tint * hue * tone * (1.0 + (broad - 0.5) * courseFinish.y);
    // Worn paler and grayer down the path's middle.
    float across = courseBrickWear.y > 0.5 ? world.x : world.y;
    float along = courseBrickWear.y > 0.5 ? world.y : world.x;
    // An unset line (start and end both zero) wears nothing, even at the origin.
    float worn = step(courseBrickWear.z + 1e-4, courseBrickWear.w)
        * step(courseBrickWear.z, along) * step(along, courseBrickWear.w)
        * (1.0 - smoothstep(0.2, ${glsl(BRICKS.wear.half)}, abs(across - courseBrickWear.x)));
    clay = mix(clay, vec3(dot(clay, LUMINANCE)), worn * ${glsl(BRICKS.wear.gray)}) * (1.0 + worn * ${glsl(BRICKS.wear.pale)});
    float face = smoothstep(0.8, 0.95, dVertexNormalW.y);
    dAlbedo = mix(clay, vec3(${BRICKS.sand.map(glsl).join(", ")}), covered * face);
    // The lean, from the pattern's axes back to x and z.
    vec2 lean = sign(local - 0.5 * size) * arris * (1.0 - far) * ${glsl(BRICKS.slope)} * face;
    courseStoneTilt = vec2(lean.x + lean.y, lean.y - lean.x) * 0.70710678;
}
`;

const FLAGS_SURFACE_ALBEDO = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
uniform sampler2D courseScanAlbedo;
uniform sampler2D courseScanSurface;
uniform vec4 courseScan;
vec4 courseScanSample;
// The arrises' slope toward the nearest joints, along and across the rows.
vec2 courseFlagTilt;
float courseFlagHash(vec2 id) {
    vec3 p = fract(id.xyx * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
}
void getAlbedo() {
    vec2 flag = {STD_DIFFUSE_TEXTURE_UV};
    vec2 uv = flag * courseScan.x;
    vec3 ratio = texture2D(courseScanAlbedo, uv).rgb * 4.0;
    courseScanSample = texture2D(courseScanSurface, uv);
    float broad = texture2D(courseGrain, mat2(0.8, -0.6, 0.6, 0.8) * vPositionW.xz / 48.0).g;
    float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
    vec3 tint = mix(vec3(1.0), ratio / max(brightness, 0.002), courseScan.z);
    // Stretcher bond: each row is offset by half a flag.
    vec2 cell = flag / ${glsl(FLAG.size)};
    float row = floor(cell.y);
    cell.x += 0.5 * mod(row, 2.0);
    vec2 id = vec2(floor(cell.x), row);
    vec2 within = cell - id;
    // Distance to the nearest joint's center line, in meters.
    vec2 edge = (0.5 - abs(within - 0.5)) * ${glsl(FLAG.size)};
    // The pixel's footprint in meters, along and across the rows.
    vec2 footprint = max(fwidth(flag), vec2(0.00001));
    vec2 reach = 0.5 * footprint;
    vec2 visible = 1.0 - smoothstep(vec2(${glsl(FLAG.joint)}), vec2(${glsl(3 * FLAG.joint)}), footprint);
    // The share of the pixel each joint, and each pair of arrises, covers.
    vec2 joint = max(min(edge + reach, vec2(${glsl(FLAG.joint / 2)}))
        - max(edge - reach, vec2(${glsl(-FLAG.joint / 2)})), 0.0) / footprint;
    vec2 arris = max(min(edge + reach, vec2(${glsl(FLAG.joint / 2 + FLAG.arris)}))
        - max(edge - reach, vec2(${glsl(-FLAG.joint / 2 - FLAG.arris)})), 0.0) / footprint - joint;
    joint = mix(vec2(${glsl(FLAG_JOINT_SHARE)}), joint, visible);
    float covered = joint.x + joint.y - joint.x * joint.y;
    float face = smoothstep(0.8, 0.95, dVertexNormalW.y);
    courseFlagTilt = sign(within - 0.5) * arris * visible * ${glsl(FLAG.slope)} * face;
    float tone = courseFlagHash(id);
    tone = tone < ${glsl(FLAG.replaced)}
        ? 1.0 + (tone / ${glsl(FLAG.replaced)} - 0.5) * ${glsl(FLAG.spread)}
        : ${glsl(FLAG.pale)};
    tone = mix(tone * ${glsl(FLAG_BASE_TONE)}, ${glsl(FLAG_MEAN_TONE)},
        smoothstep(${glsl(FLAG.size / 4)}, ${glsl(FLAG.size / 2)}, max(footprint.x, footprint.y)));
    float flags = mix(1.0, tone * (1.0 - ${glsl(FLAG.dark)} * covered), face);
    dAlbedo = material_diffuse * brightness * tint * flags * (1.0 + (broad - 0.5) * courseFinish.y);
}
`;

// The scan's relief (x along the rows, the image's up toward falling y, as
// the top-down finishes lay it) and the arrises' lean, turned onto the
// ground by the rows' direction.
const FLAGS_SURFACE_NORMAL = `
void getNormal() {
    vec2 scan = (courseScanSample.rg * 2.0 - 1.0) * courseScan.y;
    vec2 slope = vec2(scan.x, -scan.y) + courseFlagTilt;
    float up = sqrt(max(0.0, 1.0 - dot(slope, slope)));
    vec2 rows = {STD_DIFFUSEDETAIL_TEXTURE_UV};
    vec3 n = dVertexNormalW;
    dNormalW = n.y > 0.9
        ? normalize(vec3(rows.x, 0.0, rows.y) * slope.x + vec3(-rows.y, 0.0, rows.x) * slope.y + n * up)
        : n;
}
`;

// A playground's level ground, drawn from above in world space, so the
// floor's strips show one continuous ground with no seams at their edges.
// Each layer is turned off the world's axes, and sized so that no repeat
// lines up with another or with the floor's half-meter squares.
//
// Beaten earth (`earth`): warm ochre-brown, compacted and fairly smooth.
// The soil scan gives it fine grit, its variation softened because the
// earth is trodden flat; broad patches a few meters across are paler and
// smoother where feet have polished it, darker and looser elsewhere; and
// small stones lie scattered through it, each a few texels of the gravel
// scan. Matte.
const EARTH_COLOR = "#8a7d6e";
const FENCE_COLOR = "#8a8479";
const FLAGSTONE_COLOR = "#a59d8c";
const BRICK_COLOR = "#8e6e64";
const EARTH_STONE_COLOR = "#8f8676";
const EARTH = {
  // The share of the soil scan's variation kept where the earth lies loose
  // and where it is polished.
  grit: { loose: 0.8, polished: 0.35 },
  // How much paler the polished patches are, and darker the loose earth.
  pale: 0.1,
  dark: 0.08,
  // The share of the soil's relief, and of its roughness, left where it is
  // polished.
  polishedRelief: 0.4,
  polishedRoughness: 0.9,
  // Stones: where the world grain's fine noise (texels this far apart, in
  // meters) rises through this band, which covers about 1% of the ground.
  // Once a stone is smaller than a pixel, the ground takes that share of
  // stone color instead.
  stone: { from: 0.82, share: 0.011, spacing: 0.025, to: 0.88 },
};
// A sandpit's play sand (`sand`): pale and warm, soft and matte, its fine
// grain the asphalt scan's aggregate drawn small and faint, with no
// pebbles. Play leaves dimples and scuffs a few decimeters across: the
// soil scan's relief, drawn ten times its size and three and a half.
const SAND = {
  // The share of the fine grain's variation kept.
  grain: 0.3,
  // Broad paler and darker patches either side of the mean, and how much
  // the dimples darken the sand around them.
  patches: 0.4,
  shade: 0.14,
  // Where it was last dug the sand is damp from below: darker and browner,
  // over about a third of the pit.
  damp: [0.8, 0.76, 0.68],
  // The smaller scuffs' relief, as a share of the dimples'.
  scuffs: 0.6,
};
const GROUND_COMMON = `
uniform vec3 material_diffuse;
uniform sampler2D courseGrain;
uniform vec3 courseFinish;
uniform sampler2D courseScanAlbedo;
uniform sampler2D courseScanSurface;
uniform vec4 courseScan;
// A second scan: x repeats per metre, y normal strength, z share of its
// hue kept, w its mean roughness.
uniform sampler2D courseScanSecondAlbedo;
uniform sampler2D courseScanSecondSurface;
uniform vec4 courseScanSecond;
vec4 courseScanSample;
// The ground's relief, as its slope along world x and z.
vec2 courseGroundSlope;
// Two turns, by a 3-4-5 and a 7-24-25 triangle's angles.
const mat2 courseTurnA = mat2(0.8, -0.6, 0.6, 0.8);
const mat2 courseTurnB = mat2(0.28, 0.96, -0.96, 0.28);
const vec3 courseLuminance = vec3(0.2126, 0.7152, 0.0722);
// A sample's relief turned back into the world: x along the image's u, and
// the image's up (OpenGL green) toward falling v.
vec2 courseWorldSlope(vec4 surface, float strength, mat2 turn) {
    vec2 slope = (surface.rg * 2.0 - 1.0) * strength;
    return slope.x * vec2(turn[0][0], turn[1][0]) - slope.y * vec2(turn[0][1], turn[1][1]);
}
float courseBroad(vec2 world) {
    return texture2D(courseGrain, courseTurnA * world / 48.0).g;
}
`;
const EARTH_SURFACE_ALBEDO = `${GROUND_COMMON}
uniform vec3 courseEarthStone;
void getAlbedo() {
    vec2 world = vPositionW.xz;
    // Two smooth layers of the world grain, 9 m and 4.3 m across: their
    // sum is about 0.98 at its median, 0.85 to 1.12 between its tenths.
    float field = texture2D(courseGrain, courseTurnA * world / 9.0).g
        + texture2D(courseGrain, courseTurnB * world / 4.3 + vec2(0.37, 0.71)).g;
    float polish = smoothstep(0.99, 1.1, field);
    float tone = mix(${glsl(1 - EARTH.dark)}, ${glsl(1 + EARTH.pale)}, smoothstep(0.88, 1.1, field));
    // The grit, from the soil scan, and once more at 2.3 times its size,
    // so its repeat never shows.
    vec2 uv = courseTurnA * world * courseScan.x;
    vec3 ratio = texture2D(courseScanAlbedo, uv).rgb * 4.0;
    vec3 coarse = texture2D(courseScanAlbedo, courseTurnB * world * courseScan.x * 0.43).rgb * 4.0;
    courseScanSample = texture2D(courseScanSurface, uv);
    float brightness = dot(mix(ratio, coarse, 0.35), courseLuminance);
    vec3 tint = mix(vec3(1.0), ratio / max(dot(ratio, courseLuminance), 0.002), courseScan.z);
    float grit = 1.0 + (brightness - 1.0) * mix(${glsl(EARTH.grit.loose)}, ${glsl(EARTH.grit.polished)}, polish);
    vec3 earth = material_diffuse * grit * tint * tone * (1.0 + (courseBroad(world) - 0.5) * courseFinish.y);
    // The stones, in the grain's fine noise.
    float noise = texture2D(courseGrain, courseTurnB * world / ${glsl(GRAIN_SIZE * EARTH.stone.spacing)}).r;
    float footprint = max(fwidth(world.x), fwidth(world.y));
    float stone = mix(smoothstep(${glsl(EARTH.stone.from)}, ${glsl(EARTH.stone.to)}, noise), ${glsl(EARTH.stone.share)},
        smoothstep(${glsl(EARTH.stone.spacing / 2)}, ${glsl(EARTH.stone.spacing * 2)}, footprint));
    vec2 stoneUv = courseTurnB * world * courseScanSecond.x;
    vec3 pebbles = texture2D(courseScanSecondAlbedo, stoneUv).rgb * 4.0;
    vec4 pebbleSurface = texture2D(courseScanSecondSurface, stoneUv);
    float pebbleBrightness = dot(pebbles, courseLuminance);
    vec3 stones = courseEarthStone * pebbleBrightness
        * mix(vec3(1.0), pebbles / max(pebbleBrightness, 0.002), courseScanSecond.z);
    dAlbedo = mix(earth, stones, stone);
    courseGroundSlope = mix(
        courseWorldSlope(courseScanSample, courseScan.y * mix(1.0, ${glsl(EARTH.polishedRelief)}, polish), courseTurnA),
        courseWorldSlope(pebbleSurface, courseScanSecond.y, courseTurnB),
        stone);
    courseScanSample.b *= mix(1.0, ${glsl(EARTH.polishedRoughness)}, polish);
    courseScanSample = mix(courseScanSample, pebbleSurface, stone);
}
`;
const SAND_SURFACE_ALBEDO = `${GROUND_COMMON}
void getAlbedo() {
    vec2 world = vPositionW.xz;
    vec2 uv = courseTurnA * world * courseScan.x;
    courseScanSample = texture2D(courseScanSurface, uv);
    float grain = 1.0 + (dot(texture2D(courseScanAlbedo, uv).rgb * 4.0, courseLuminance) - 1.0) * ${glsl(SAND.grain)};
    // Dimples, and smaller scuffs, from the second scan's relief.
    vec2 dimpleUv = courseTurnB * world * courseScanSecond.x;
    vec2 scuffUv = courseTurnA * world * courseScanSecond.x * 2.9;
    float shade = dot(texture2D(courseScanSecondAlbedo, dimpleUv).rgb * 4.0, courseLuminance);
    // One smooth layer of the world grain, 2.6 m across, about 0.49 at its mean.
    float field = texture2D(courseGrain, courseTurnB * world / 2.6).g;
    float tone = 1.0 + (field - 0.49) * ${glsl(SAND.patches)} + (shade - 1.0) * ${glsl(SAND.shade)};
    vec3 damp = mix(vec3(1.0), vec3(${SAND.damp.map(glsl).join(", ")}), smoothstep(0.53, 0.6, field));
    dAlbedo = material_diffuse * damp * grain * tone * (1.0 + (courseBroad(world) - 0.5) * courseFinish.y);
    courseGroundSlope = courseWorldSlope(courseScanSample, courseScan.y, courseTurnA)
        + courseWorldSlope(texture2D(courseScanSecondSurface, dimpleUv), courseScanSecond.y, courseTurnB)
        + courseWorldSlope(texture2D(courseScanSecondSurface, scuffUv), courseScanSecond.y * ${glsl(SAND.scuffs)}, courseTurnA);
}
`;
// Only faces turned up carry the ground's relief.
const GROUND_SURFACE_NORMAL = `
void getNormal() {
    vec2 slope = courseGroundSlope;
    float up = sqrt(max(0.0, 1.0 - dot(slope, slope)));
    vec3 n = dVertexNormalW;
    dNormalW = n.y > 0.9 ? normalize(vec3(slope.x, 0.0, slope.y) + n * up) : n;
}
`;

// Each finish keeps its tuned gloss on average; the scan's roughness only
// varies it, because scanned roughness levels differ between sources.
const SCANNED_SURFACE_GLOSS = `
uniform float material_gloss;
void getGlossiness() {
    float relative = (1.0 - courseScanSample.b) / max(1.0 - courseScan.w, 0.05);
    dGlossiness = clamp(material_gloss * relative, 0.0, 1.0) + 0.0000001;
}
`;

type ScannedFinish =
  | "asphalt"
  | "brick"
  | "castConcrete"
  | "concrete"
  | "earth"
  | "fence"
  | "flags"
  | "flagstone"
  | "gravel"
  | "kerb"
  | "lawn"
  | "mulch"
  | "paint"
  | "sand"
  | "steel"
  | "timber"
  | "turf";

type ScanLayer = {
  image: CourseScannedSurface;
  metres: number;
  normal: number;
  // Mean of the packed surface image's blue channel.
  roughness: number;
};

const SCANNED_SURFACES: Record<
  ScannedFinish,
  ScanLayer & {
    // How the scan is laid: from above, along each axis, along a timber
    // piece's grain, as road paint, as paving flags, as a playground's
    // earth or sand, as a close-board fence's boards, as flagstones, or as
    // clay pavers in herringbone.
    projection: "boards" | "bricks" | "earth" | "flags" | "flagstones" | "grain" | "paint" | "sand" | "top" | "triplanar";
    tint: number;
    // Earth's stones, or sand's dimples: a second scan, keeping this share
    // of its hue.
    second?: ScanLayer & { tint: number };
    // A triplanar finish's faces turned up or down: their own scan, keeping
    // its whole variation; without one, a softened share of the sides'.
    top?: ScanLayer;
    // How much darker a triplanar finish is at ground level, from grime.
    grime?: number;
  }
> = {
  asphalt: { image: "asphalt", projection: "top", metres: 2.2, normal: 1, tint: 0.12, roughness: 0.612 },
  // Fired clay's fine sandy face, from the smooth concrete's pressed face
  // drawn smaller than the flagstones'.
  brick: { image: "smoothConcrete", projection: "bricks", metres: 0.7, normal: 0.6, tint: 0.12, roughness: 0.627 },
  // Cast-in-place concrete poured against 1.2 m formwork panels: tunnels,
  // retaining walls, and fill.
  castConcrete: { image: "castConcrete", projection: "triplanar", metres: 4.8, normal: 0.6, tint: 0.12, roughness: 0.692, grime: 0.12 },
  // A coarse broom finish, its ridges about 2 cm apart, brushed across the
  // nursery's lanes.
  concrete: { image: "concrete", projection: "top", metres: 2, normal: 0.6, tint: 0.12, roughness: 0.608 },
  // Beaten earth: the soil scan's grit at 1.13 m, keeping a little of its
  // hue, and pebbles from the gravel scan, at 0.47 m, as its stones.
  earth: {
    image: "soil",
    projection: "earth",
    metres: 1.13,
    normal: 0.7,
    tint: 0.1,
    roughness: 0.669,
    second: { image: "gravel", metres: 0.47, normal: 0.8, roughness: 0.56, tint: 0.35 },
  },
  // A close-board fence's sawn softwood, the timber's scan up each board.
  fence: { image: "wood", projection: "boards", metres: 0.6, normal: 0.6, tint: 0.15, roughness: 0.405 },
  // Sandstone's fine, even grain, from the smooth concrete's pressed face.
  flagstone: { image: "smoothConcrete", projection: "flagstones", metres: 1.1, normal: 0.5, tint: 0.12, roughness: 0.627 },
  // Precast flags' smooth pressed faces, laid along each piece's rows.
  flags: { image: "smoothConcrete", projection: "flags", metres: 1, normal: 0.5, tint: 0.12, roughness: 0.627 },
  // Rounded river pebbles a few centimetres across, on a 0.5 m scan; their
  // mixed greys keep more of the scan's hue.
  gravel: { image: "gravel", projection: "top", metres: 0.5, normal: 1, tint: 0.35, roughness: 0.56 },
  // Sidewalk-grade kerbs: smooth formed faces under a broom-finished top.
  kerb: {
    image: "smoothConcrete",
    projection: "triplanar",
    metres: 1,
    normal: 0.5,
    tint: 0.12,
    roughness: 0.627,
    top: { image: "concrete", metres: 2, normal: 0.6, roughness: 0.608 },
  },
  lawn: { image: "lawn", projection: "top", metres: 1.4, normal: 1, tint: 0.35, roughness: 0.544 },
  // The nursery beds' composted soil, with bark and twigs a few centimetres
  // long through it, on a 1 m scan, the same on a bed's top and on its sides
  // where no edging covers them.
  mulch: {
    image: "soil",
    projection: "triplanar",
    metres: 1,
    normal: 1,
    tint: 0.35,
    roughness: 0.669,
    top: { image: "soil", metres: 1, normal: 1, roughness: 0.669 },
  },
  // Road paint over the asphalt's scan.
  paint: { image: "asphalt", projection: "paint", metres: 2.2, normal: 0.9, tint: 0, roughness: 0.612 },
  // Play sand: the asphalt scan's aggregate at a third of its size for its
  // grain, and the soil scan's relief, ten times its size, for dimples.
  sand: {
    image: "asphalt",
    projection: "sand",
    metres: 0.7,
    normal: 0.25,
    tint: 0,
    roughness: 0.612,
    second: { image: "soil", metres: 10, normal: 0.7, roughness: 0.669, tint: 0 },
  },
  // Powder-coated or painted steel's fine orange peel, on a 512² scan
  // (about 1 mm a texel).
  steel: { image: "steel", projection: "triplanar", metres: 0.6, normal: 0.5, tint: 0, roughness: 0.298 },
  // Rough-sawn softwood's open grain, on a 512² scan (about 1 mm a texel),
  // weathered: the finish keeps little of the fresh wood's warm hue.
  timber: { image: "wood", projection: "grain", metres: 0.6, normal: 0.6, tint: 0.15, roughness: 0.405 },
  // A 1.4 m scan drawn smaller, so its blades read as clipped.
  turf: { image: "turf", projection: "top", metres: 0.8, normal: 0.8, tint: 0.35, roughness: 0.263 },
};

const SCANNED_CHUNKS = {
  boards: { diffusePS: FENCE_ALBEDO, normalMapPS: FENCE_NORMAL },
  bricks: { diffusePS: BRICK_ALBEDO, normalMapPS: FLAGSTONE_NORMAL },
  flagstones: { diffusePS: FLAGSTONE_ALBEDO, normalMapPS: FLAGSTONE_NORMAL },
  earth: { diffusePS: EARTH_SURFACE_ALBEDO, normalMapPS: GROUND_SURFACE_NORMAL },
  flags: { diffusePS: FLAGS_SURFACE_ALBEDO, normalMapPS: FLAGS_SURFACE_NORMAL },
  grain: { diffusePS: GRAIN_SURFACE_ALBEDO, normalMapPS: GRAIN_SURFACE_NORMAL },
  paint: { diffusePS: PAINT_SURFACE_ALBEDO, normalMapPS: SCANNED_SURFACE_NORMAL },
  sand: { diffusePS: SAND_SURFACE_ALBEDO, normalMapPS: GROUND_SURFACE_NORMAL },
  top: { diffusePS: SCANNED_SURFACE_ALBEDO, normalMapPS: SCANNED_SURFACE_NORMAL },
  triplanar: { diffusePS: TRIPLANAR_SURFACE_ALBEDO, normalMapPS: TRIPLANAR_SURFACE_NORMAL },
};

/**
 * Shared race/editor finishes. Given an interior's light, a second set of the
 * same finishes for indoor objects takes its environment instead of the
 * habitat's. The caller must destroy the returned bundle, and any textures it
 * gives a place to be kept in (`keep`), which are then not the bundle's.
 */
export function createCourseSurfaceMaterials(
  device: pc.GraphicsDevice,
  interior?: { adaptation: number; atlas: pc.Texture },
  keep?: KeepTexture,
  /** The course's lamps are on at its hour: its kit can glow (createCourseKitMaterials). */
  kitLamps = false,
) {
  // Its own textures, but for those kept for it.
  const ownTextures: pc.Texture[] = [];
  const own = (texture: pc.Texture) => {
    ownTextures.push(texture);
    return texture;
  };
  const shared: KeepTexture = keep ?? ((_, make) => own(make()));
  const grain = shared("course-world-grain", () => new pc.Texture(device, {
    name: "course-world-grain",
    width: GRAIN_SIZE,
    height: GRAIN_SIZE,
    format: pc.PIXELFORMAT_SRGBA8,
    levels: [getGrainPixels()],
    mipmaps: true,
    minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
    magFilter: pc.FILTER_LINEAR,
    // The grain is fine noise, so anisotropic filtering adds little detail at
    // grazing angles for its texture bandwidth.
    anisotropy: 1,
    addressU: pc.ADDRESS_REPEAT,
    addressV: pc.ADDRESS_REPEAT,
  }));
  const ripples = shared("course-water-ripples", () => new pc.Texture(device, {
    name: "course-water-ripples",
    width: RIPPLE_SIZE,
    height: RIPPLE_SIZE,
    format: pc.PIXELFORMAT_RGBA8,
    levels: [getRipplePixels()],
    mipmaps: true,
    minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
    magFilter: pc.FILTER_LINEAR,
    // The chase camera sees water at grazing angles, where ripples stretch.
    anisotropy: 4,
    addressU: pc.ADDRESS_REPEAT,
    addressV: pc.ADDRESS_REPEAT,
  }));
  // Clear stream water: its surface reflects as water does (index 1.333, so
  // 2% straight down, rising toward grazing views), and where it does not,
  // the bed shows through. Its diffuse colour is the blue-green it scatters
  // back.
  const water = () => {
    const material = new pc.StandardMaterial();
    material.diffuse = new pc.Color(0.02, 0.18, 0.2).gamma();
    material.blendType = pc.BLEND_NORMAL;
    material.depthWrite = false;
    material.useMetalness = true;
    material.metalness = 0;
    material.refractionIndex = 1 / 1.333;
    material.gloss = 0.94;
    // The ripple chunk replaces the normal map's sampling; setting the map
    // gives the shader its UVs and a tangent frame from them.
    material.normalMap = ripples;
    material.shaderChunks.version = "2.20";
    material.shaderChunks.glsl.set("normalMapPS", WATER_NORMAL);
    material.shaderChunks.glsl.set("combinePS", WATER_COMBINE);
    material.shaderChunks.glsl.set("endPS", WATER_END);
    material.shaderChunks.glsl.set("outputAlphaPS", WATER_OUTPUT_ALPHA);
    material.setParameter("courseWaterFlow", [0, 0]);
    material.setParameter("courseWaterTransmission", WATER_TRANSMISSION);
    const bed = new pc.Color().fromString(GRAVEL_COLOR).linear();
    material.setParameter("courseWaterBedAlbedo", [bed.r, bed.g, bed.b]);
    material.update();
    return material;
  };
  // Falls View Park's river (course-river-road-water.ts), in the same finish
  // but for its depth, which each point of it carries: clear over the
  // gravel at its edge, and as dark as the land paints the river within a
  // meter or so, so the two match where it ends, far off, and at its end.
  // Its edge, a hand's breadth of it, thins to nothing at the bank.
  const deepWater = () => {
    const material = water();
    material.diffuse = new pc.Color(0.03, 0.06, 0.075).gamma();
    material.diffuseVertexColor = true;
    // Its points' colors are depths, not tints.
    material.shaderChunks.glsl.set("diffusePS", "uniform vec3 material_diffuse;\nvoid getAlbedo() {\n  dAlbedo = material_diffuse;\n}\n");
    material.shaderChunks.glsl.set("combinePS", DEEP_WATER_COMBINE);
    material.shaderChunks.glsl.set("endPS", DEEP_WATER_END);
    material.update();
    return material;
  };
  const finish = (
    color: pc.Color,
    gloss: number,
    variation: [number, number, number],
    layer?: CourseSurfaceLayer,
    scanned?: ScannedFinish,
  ) => {
    const material = new pc.StandardMaterial();
    material.diffuse = color;
    material.useMetalness = true;
    material.metalness = 0;
    material.gloss = gloss;
    material.depthBias = layer ? getCourseSurfaceLayerDepthBias(layer) : 0;
    material.slopeDepthBias = layer
      ? getCourseSurfaceLayerSlopeDepthBias(layer)
      : 0;
    material.shaderChunks.version = "2.20";
    material.shaderChunks.glsl.set("diffusePS", SURFACE_ALBEDO);
    material.setParameter("courseGrain", grain);
    material.setParameter("courseFinish", variation);
    material.update();
    if (scanned) scannedMaterials.push([material, scanned]);
    return material;
  };
  // Drawn beneath the base ground (a village's grass under its paving).
  const underlay = (material: pc.StandardMaterial) => {
    material.depthBias = COURSE_VILLAGE_GRASS_DEPTH_BIAS;
    material.slopeDepthBias = COURSE_VILLAGE_GRASS_SLOPE_DEPTH_BIAS;
    material.update();
    return material;
  };
  // Pavers start with no worn line; wearBricks lays the course's.
  const unworn = (material: pc.StandardMaterial) => {
    material.setParameter("courseBrickWear", [0, 0, 0, 0]);
    return material;
  };
  const scannedMaterials: Array<[pc.StandardMaterial, ScannedFinish]> = [];
  const hex = (color: string) => new pc.Color().fromString(color);
  const turf = () => hex(COURSE_TURF_COLOR);
  // Uncut lawn has stronger broad patches and no stripes.
  const lawn = () => hex(COURSE_LAWN_COLOR);
  // The flags' maps are never sampled: they give the shader the mesh's two
  // UV sets (the flags' coordinates and their rows' direction).
  const flags = () => {
    const material = finish(hex("#a89f90"), 0.16, [0.3, 0.2, 0], "verge", "flags");
    material.diffuseMap = grain;
    material.diffuseDetailMap = grain;
    material.diffuseDetailMapUv = 1;
    material.update();
    return material;
  };
  // A close-board fence's pieces: their second UVs say what each is
  // (course-fence.ts), so its map is never sampled.
  const fence = () => {
    const material = finish(hex(FENCE_COLOR), 0.12, [0.25, 0.2, 0], undefined, "fence");
    material.diffuseMap = grain;
    material.diffuseDetailMap = grain;
    material.diffuseDetailMapUv = 1;
    material.update();
    return material;
  };
  // A playground's beaten earth, its stones' color set apart.
  const earth = (layer?: CourseSurfaceLayer) => {
    const material = finish(hex(EARTH_COLOR), 0.08, [0.35, 0.3, 0], layer, "earth");
    const stone = hex(EARTH_STONE_COLOR).linear();
    material.setParameter("courseEarthStone", [stone.r, stone.g, stone.b]);
    return material;
  };
  // Play sand, about 40%.
  const sand = () => finish(hex(COURSE_SAND_SPRAY_COLOR), 0.05, [0.12, 0.2, 0], undefined, "sand");
  // The nursery beds' moist, dark brown soil (about 5%), and the same soil
  // spread in a thin layer, such as a bed's top.
  const soil = (layer?: CourseSurfaceLayer) => finish(hex("#4d4136"), 0.06, [0.7, 0.35, 0], layer, "mulch");
  // A house's code-built finishes, on every face's own plane.
  const plain = (color: pc.Color, gloss: number, variation: [number, number, number]) => {
    const material = finish(color, gloss, variation);
    material.shaderChunks.glsl.set("diffusePS", PLAIN_TRIPLANAR_ALBEDO);
    material.update();
    return material;
  };
  const clayTile = () => {
    const material = finish(hex("#8f7a6e"), 0.24, [0.06, 0, 0], "verge");
    material.shaderChunks.glsl.set("diffusePS", CLAY_TILE_ALBEDO);
    material.update();
    return material;
  };
  // The plaster's scan is the kit's (useKitScans); until it comes, and on a
  // course without it, flat stand-ins: its mean tone, and a level surface.
  const flatPlaster = {
    albedo: new pc.Texture(device, {
      name: "course-plaster-flat-albedo",
      width: 1,
      height: 1,
      format: pc.PIXELFORMAT_SRGBA8,
      levels: [new Uint8Array([137, 137, 137, 255])],
      mipmaps: false,
    }),
    surface: new pc.Texture(device, {
      name: "course-plaster-flat-surface",
      width: 1,
      height: 1,
      format: pc.PIXELFORMAT_RGBA8,
      levels: [new Uint8Array([128, 128, 201, 255])],
      mipmaps: false,
    }),
  };
  const plaster = () => {
    const material = finish(hex("#ead9b6"), 0.1, [0.04, 0.035, 0.05]);
    material.shaderChunks.glsl.set("diffusePS", PLASTER_ALBEDO);
    material.shaderChunks.glsl.set("normalMapPS", PLASTER_NORMAL);
    material.shaderChunks.glsl.set("glossPS", PLASTER_GLOSS);
    material.setParameter("coursePlaster", [1 / WALL_PLASTER.metres, WALL_PLASTER.normal, WALL_PLASTER.tone, WALL_PLASTER.roughness]);
    material.setParameter("coursePlasterAlbedo", flatPlaster.albedo);
    material.setParameter("coursePlasterSurface", flatPlaster.surface);
    material.update();
    return material;
  };
  // Window glass, about 4 mm float glass, as a pane in a glazed opening,
  // seen from either side of its thin box (each side's far face culled). A
  // real pane passes most light, scatters back a faint tint, and reflects
  // about 8% head-on (4% from each face), rising steeply toward grazing
  // views. Here: a light cool tint at 16% opacity, and that reflection, set
  // as a linear specular colour (the engine reads it as sRGB, so converted)
  // with GLASS_FRESNEL's rise. Normal blending scales the whole colour by
  // the alpha, reflection included, which would leave a sixth of it, so the
  // glass's own ending (GLASS_END) adds the reflection in full and dims what
  // is behind by as much as it covers; GLASS_REFLECTION_SHARE is how much of
  // it is added on the gamma-encoded screen. Not modelled: refraction, the
  // second face's double image, and sorting among the panes in their one
  // batch. Blended, it writes no depth and casts no shadow.
  const glass = () => {
    const material = new pc.StandardMaterial();
    material.name = "course-glass";
    material.diffuse = hex("#b9cdcf");
    material.opacity = 0.16;
    material.blendType = pc.BLEND_NORMAL;
    material.depthWrite = false;
    material.useMetalness = false;
    material.specular = new pc.Color(0.076, 0.08, 0.085).gamma();
    material.gloss = 0.95;
    material.shaderChunks.version = "2.20";
    material.shaderChunks.glsl.set("fresnelSchlickPS", GLASS_FRESNEL);
    material.shaderChunks.glsl.set("endPS", GLASS_END);
    material.shaderChunks.glsl.set("outputAlphaPS", GLASS_OUTPUT_ALPHA);
    material.update();
    return material;
  };
  const createFinishes = (): RoughCourseMaterials => ({
    asphalt: finish(new pc.Color(...COURSE_ASPHALT_COLOR), 0.18, [0.65, 0.28, 0], "asphalt", "asphalt"),
    baseAsphalt: finish(new pc.Color(...COURSE_ASPHALT_COLOR), 0.18, [0.65, 0.28, 0], undefined, "asphalt"),
    baseGround: finish(turf(), 0.08, [0.45, 0.3, 0.035], undefined, "turf"),
    baseLawn: finish(lawn(), 0.05, [0.55, 0.42, 0], undefined, "lawn"),
    ground: finish(turf(), 0.08, [0.45, 0.3, 0.035], "ground", "turf"),
    lawn: finish(lawn(), 0.05, [0.55, 0.42, 0], "lawn", "lawn"),
    // A village orchard's grass: the lawn's scan, left long, so paler and
    // drier, in broader patches (ORCHARD.grass in habitat-land.ts). It is
    // the village's own grass too, under its paving.
    orchardGrass: underlay(finish(hex("#66704f"), 0.05, [0.65, 0.45, 0], undefined, "lawn")),
    verge: finish(turf(), 0.08, [0.45, 0.3, 0.035], "verge", "turf"),
    line: finish(hex("#e8e3d7"), 0.27, [0.12, 0.04, 0], "line", "paint"),
    hazard: finish(hex("#ffbd59"), 0.27, [0.12, 0.04, 0], "line", "paint"),
    steel: finish(hex("#34404a"), 0.32, [0.08, 0.04, 0], undefined, "steel"),
    // Painted steel: pipes, cabinets, and valves.
    obstacleBarrel: finish(hex("#bd482d"), 0.3, [0.12, 0.08, 0], undefined, "steel"),
    // Cast concrete, a neutral mid grey (about 25% reflectance), grimier at
    // ground level.
    obstacleBlock: finish(hex("#8a8a87"), 0.16, [0.3, 0.16, 0], undefined, "castConcrete"),
    // Sidewalk concrete, weathered to a light buff grey (about 35%).
    kerb: finish(hex("#a9a395"), 0.16, [0.3, 0.16, 0], undefined, "kerb"),
    ramp: finish(hex("#54646b"), 0.26, [0.25, 0.12, 0], undefined, "steel"),
    // The nursery: weathered treated softwood, its beds' soil, and the
    // shaded inside of a clipped hedge, behind its leaves.
    timber: finish(hex("#857661"), 0.14, [0.3, 0.18, 0], undefined, "timber"),
    mulch: soil(),
    mulchLayer: soil("ground"),
    hedge: finish(hex("#232b18"), 0.08, [0.35, 0.25, 0]),
    // A low hedge's core: the hedge's until the boughs' leaves arrive
    // (useHedgeLeaves), then drawn in them.
    hedgeLeafy: finish(hex("#232b18"), 0.08, [0.35, 0.25, 0]),
    // A working nursery's brushed-concrete trolley lanes, weathered to about
    // 30% reflectance.
    concrete: finish(hex("#8e8d88"), 0.16, [0.3, 0.2, 0], "verge", "concrete"),
    // The stream's bed of clean river gravel, under the water.
    gravel: finish(hex(GRAVEL_COLOR), 0.2, [0.2, 0.1, 0], undefined, "gravel"),
    // A village's footways and squares, in precast flags (Flag, about 35%),
    // edging the road from beneath as the plain paving does.
    flags: flags(),
    // Solid earth, and earth in a thin layer on the ground, level with its
    // paving; and a sandpit's sand.
    earth: earth(),
    earthLayer: earth("verge"),
    sand: sand(),
    water: water(),
    // A house's wall plaster, a warm cream (about 70%), matt, trowelled by
    // hand: the soft, broad unevenness of its coat shows in how the light
    // falls across it. A ceiling, skimmed, is a little paler.
    plaster: plaster(),
    // Painted woodwork in Steel: skirting, frames, glazing bars, and doors,
    // in a satin finish.
    paint: plain(hex("#34404a"), 0.42, [0.03, 0.06, 0]),
    // Quarry tiles, 15 cm square, a dull, weathered clay brown (about 20%),
    // waxed to a dull sheen; set by its displayed colour, since the warm sun
    // and the race's saturation push any redder clay to salmon. Laid on a
    // floor as a thin layer, as paving is.
    clayTile: clayTile(),
    // A glazed opening's pane.
    glass: glass(),
    // A village's close-board fence, its softwood weathered to a silvered
    // gray-brown (about 25%), its posts darker, its gravel board damp.
    fence: fence(),
    // Sandstone flagstones, a gray-buff (about 35%), each its own tone.
    flagstone: finish(hex(FLAGSTONE_COLOR), 0.14, [0.3, 0.2, 0], undefined, "flagstone"),
    // Old clay pavers in herringbone, a grayed brick red (about 20%), each
    // its own tone.
    brick: unworn(finish(hex(BRICK_COLOR), 0.12, [0.3, 0.2, 0], undefined, "brick")),
  });
  const materials = createFinishes();
  const indoorMaterials = interior ? createFinishes() : null;
  if (indoorMaterials && interior) {
    Object.values(indoorMaterials).forEach((material) =>
      applyAdaptedEnvironmentAtlas(
        material,
        interior.atlas,
        interior.adaptation,
      ),
    );
  }
  const topFaces = {
    box: createTopFaceMesh(device, "box"),
    cylinder: createTopFaceMesh(device, "cylinder"),
  } satisfies CourseTopFaceMeshes;
  // Signs' lettering: each finish's paint, plain, cut out by the letters'
  // coverage. Made when a course first letters a sign in it.
  let signLetters: pc.Texture | undefined;
  const signMaterials = new Map<string, pc.StandardMaterial>();
  const signs = {
    glyphs: getCourseSignGlyphs,
    material(finish: CourseVisualMaterial, indoors: boolean) {
      const key = `${finish}:${indoors && interior ? "indoor" : "outdoor"}`;
      const cached = signMaterials.get(key);
      if (cached) return cached;
      if (!signLetters) {
        const glyphs = getCourseSignGlyphs();
        signLetters = new pc.Texture(device, {
          name: "course-sign-letters",
          width: glyphs.width,
          height: glyphs.height,
          format: pc.PIXELFORMAT_R8,
          levels: [glyphs.pixels],
          mipmaps: true,
          minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
          magFilter: pc.FILTER_LINEAR,
          addressU: pc.ADDRESS_CLAMP_TO_EDGE,
          addressV: pc.ADDRESS_CLAMP_TO_EDGE,
        });
      }
      const base = (indoors && indoorMaterials ? indoorMaterials : materials)[finish];
      const material = new pc.StandardMaterial();
      material.diffuse = base.diffuse.clone();
      material.useMetalness = true;
      material.metalness = 0;
      material.gloss = base.gloss;
      material.opacityMap = signLetters;
      material.opacityMapChannel = "r";
      // With multisampling, strokes fade over their edge rather than step;
      // a low cut keeps thin strokes at a distance for coverage to soften.
      material.alphaTest = 0.25;
      material.alphaToCoverage = true;
      // Lettering stands 3 mm proud of its board; at a distance that is
      // under one depth step, so it is drawn a step and a quarter-pixel
      // slope toward the camera, as a course's paint layers are.
      material.depthBias = -1;
      material.slopeDepthBias = -0.25;
      if (indoors && interior) {
        applyAdaptedEnvironmentAtlas(material, interior.atlas, interior.adaptation);
      }
      material.update();
      signMaterials.set(key, material);
      return material;
    },
  };
  // Posters' prints: each drawn once, on first use, into its own texture,
  // on matt paper. A print's colours are sRGB, as the canvas draws them.
  const posterMaterials = new Map<string, pc.StandardMaterial>();
  const posterPrints = new Map<string, pc.Texture>();
  const printed = (print: pc.Texture, indoors: boolean) => {
    const material = new pc.StandardMaterial();
    material.diffuseMap = print;
    material.useMetalness = true;
    material.metalness = 0;
    material.gloss = 0.2;
    // The print lies on its box's face, as a sign's letters stand on it.
    material.depthBias = -1;
    material.slopeDepthBias = -0.25;
    if (indoors && interior) {
      applyAdaptedEnvironmentAtlas(material, interior.atlas, interior.adaptation);
    }
    material.update();
    return material;
  };
  const posters = {
    material(reference: CoursePosterReference, indoors: boolean) {
      const name = `${reference.id}@${reference.version}`;
      const key = `${name}:${indoors && interior ? "indoor" : "outdoor"}`;
      const cached = posterMaterials.get(key);
      if (cached) return cached;
      let print = posterPrints.get(name);
      if (!print) {
        const poster = getCoursePoster(reference)!;
        const canvas = document.createElement("canvas");
        canvas.width = poster.width;
        canvas.height = poster.height;
        poster.draw(canvas.getContext("2d")!, poster.width, poster.height);
        print = new pc.Texture(device, {
          name: `course-poster-${name}`,
          format: pc.PIXELFORMAT_SRGBA8,
          mipmaps: true,
          minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
          magFilter: pc.FILTER_LINEAR,
          addressU: pc.ADDRESS_CLAMP_TO_EDGE,
          addressV: pc.ADDRESS_CLAMP_TO_EDGE,
        });
        print.setSource(canvas);
        posterPrints.set(name, print);
      }
      const material = printed(print, indoors);
      posterMaterials.set(key, material);
      return material;
    },
  };
  const scanTexture = (name: string, source: HTMLImageElement, format: number) => {
    const result = new pc.Texture(device, {
      name,
      format,
      mipmaps: true,
      minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
      magFilter: pc.FILTER_LINEAR,
      // Anisotropic filtering added little at the chase camera's angle.
      anisotropy: 1,
      addressU: pc.ADDRESS_REPEAT,
      addressV: pc.ADDRESS_REPEAT,
    });
    result.setSource(source);
    return result;
  };
  const sharedScan = (...scan: Parameters<typeof scanTexture>) => shared(scan[0], () => scanTexture(...scan));
  // The Old Valley kit's buildings, made only for a course that draws them,
  // and the scans they sample as each arrives; and its indoor copies, only
  // for a course that draws a model indoors.
  let kit: CourseKitMaterials | undefined;
  let indoorKit: CourseKitIndoorMaterials | undefined;
  const kitScans: Partial<CourseKitScans> = {};
  let scansUsed = false;
  let waterSeconds = 0;
  let river: pc.StandardMaterial | undefined;
  return {
    /** Moves the water's ripples downstream by a frame's time. */
    advanceWater(seconds: number) {
      waterSeconds += seconds;
      const drift = waterSeconds * COURSE_WATER_FLOW_SPEED;
      // Wrapped where each layer repeats, so the drift keeps its precision.
      const flow = [
        drift % WATER_RIPPLE_LAYERS.fine,
        // Longer swells ride a little slower than the surface.
        (drift * 0.8) % WATER_RIPPLE_LAYERS.broadRepeat,
      ];
      [materials, indoorMaterials].forEach((finishes) =>
        finishes?.water.setParameter("courseWaterFlow", flow),
      );
      river?.setParameter("courseWaterFlow", flow);
    },
    /** The river road's water, made on first use. */
    riverWater() {
      river ??= deepWater();
      return river;
    },
    indoorMaterials,
    /** The kit's materials, made on first use. */
    kitMaterials() {
      if (!kit) {
        kit = createCourseKitMaterials(device, kitLamps);
        kit.useScans(kitScans);
      }
      return kit;
    },
    /**
     * The kit's mineral and coat as models indoors take them, in the
     * interior's light, made on first use; null with no interior.
     */
    indoorKitMaterials() {
      if (!interior) return null;
      if (!indoorKit) {
        indoorKit = createCourseKitIndoorMaterials(device, interior);
        indoorKit.useScans(kitScans);
      }
      return indoorKit;
    },
    materials,
    posters,
    /** What any poster is drawn in, given its print; the caller destroys it. */
    printed,
    signs,
    topFaces,
    /**
     * Switches the scanned finishes (asphalt, cast and brushed concrete,
     * kerbs, paving flags, flagstones, clay pavers, gravel, turf, lawn, soil, earth,
     * sand, steel, timber, a board fence, and road paint) to their scans. Until then (or if the scans never load)
     * they keep the code-built grain.
     */
    /**
     * Draws low hedges' cores in the boughs' leaf atlas and its coverage
     * (the trees' own textures, shared): lit and tinted as the boughs are
     * at the core's depth.
     */
    useHedgeLeaves(colour: pc.Texture, coverage: pc.Texture) {
      for (const finishes of [materials, indoorMaterials]) {
        if (!finishes) continue;
        const material = finishes.hedgeLeafy;
        material.shaderChunks.glsl.set("diffusePS", HEDGE_LEAFY_ALBEDO);
        // The boughs' tint (LEAF_TINT by HEDGE_TINT, linear) as deep in as
        // the core stands, where the innermost boughs are (about 0.3 of the
        // outer boughs' light), so it reads as depth behind them in sun and
        // shade alike; matt, so a low sun does not wash it pale. Set as sRGB.
        material.diffuse = new pc.Color(0.2, 0.28, 0.11).gamma();
        material.gloss = 0.05;
        // The sky reaches into its gaps half as well as onto the outer
        // leaves, so in shade, too, the gaps read as depth.
        material.ambient = new pc.Color(0.5, 0.5, 0.5).gamma();
        material.setParameter("courseHedgeLeaves", colour);
        material.setParameter("courseHedgeCover", coverage);
        material.setParameter("courseHedgeLeafy", [0.8, 0.7, 0.4]);
        material.update();
      }
    },
    /** Lays the pavers' worn line where the course has one (getCourseBrickWear, in course-visual-policy). */
    wearBricks(line: CourseBrickWear | null) {
      for (const finishes of [materials, indoorMaterials]) {
        if (!finishes) continue;
        finishes.brick.setParameter(
          "courseBrickWear",
          line ? [line.across, line.alongZ ? 1 : 0, line.from, line.to] : [0, 0, 0, 0],
        );
      }
    },
    useScans(images: CourseSurfaceImages) {
      if (scansUsed) return;
      scansUsed = true;
      const scans = COURSE_SCANNED_SURFACES.map(
        (surface) => [surface, images[surface]] as const,
      );
      const textures = Object.fromEntries(
        scans.map(([surface, image]) => [
          surface,
          {
            albedo: sharedScan(`course-${surface}-albedo`, image.albedo, pc.PIXELFORMAT_SRGBA8),
            surface: sharedScan(`course-${surface}-surface`, image.surface, pc.PIXELFORMAT_RGBA8),
          },
        ]),
      ) as Record<CourseScannedSurface, { albedo: pc.Texture; surface: pc.Texture }>;
      for (const [material, finish] of scannedMaterials) {
        const scan = SCANNED_SURFACES[finish];
        const chunks = SCANNED_CHUNKS[scan.projection];
        material.shaderChunks.glsl.set("diffusePS", chunks.diffusePS);
        material.shaderChunks.glsl.set("normalMapPS", chunks.normalMapPS);
        material.shaderChunks.glsl.set("glossPS", SCANNED_SURFACE_GLOSS);
        material.setParameter("courseScanAlbedo", textures[scan.image].albedo);
        material.setParameter("courseScanSurface", textures[scan.image].surface);
        if (scan.projection === "grain") {
          material.normalMap = textures[scan.image].surface;
        }
        if (scan.projection === "triplanar") {
          const top = scan.top ?? { ...scan, normal: scan.normal * 0.4 };
          material.setParameter("courseScanTopAlbedo", textures[top.image].albedo);
          material.setParameter("courseScanTopSurface", textures[top.image].surface);
          material.setParameter("courseScanTop", [
            1 / top.metres,
            top.normal,
            scan.top ? 1 : 0.35,
            top.roughness,
          ]);
          material.setParameter("courseGrime", scan.grime ?? 0);
        }
        if (scan.second) {
          material.setParameter("courseScanSecondAlbedo", textures[scan.second.image].albedo);
          material.setParameter("courseScanSecondSurface", textures[scan.second.image].surface);
          material.setParameter("courseScanSecond", [
            1 / scan.second.metres,
            scan.second.normal,
            scan.second.tint,
            scan.second.roughness,
          ]);
        }
        material.setParameter("courseScan", [
          1 / scan.metres,
          scan.normal,
          scan.tint,
          scan.roughness,
        ]);
        material.update();
      }
      Object.assign(kitScans, {
        asphalt: textures.asphalt,
        smoothConcrete: textures.smoothConcrete,
        wood: textures.wood,
        soil: textures.soil,
      });
      kit?.useScans(kitScans);
      indoorKit?.useScans(kitScans);
    },
    /**
     * Switches the kit's plaster, and the house's wall plaster, to its scan;
     * until then they stay flat.
     */
    useKitScans(images: CourseKitImages) {
      if (kitScans.plaster) return;
      kitScans.plaster = {
        albedo: own(scanTexture("course-plaster-albedo", images.plaster.albedo, pc.PIXELFORMAT_SRGBA8)),
        surface: own(scanTexture("course-plaster-surface", images.plaster.surface, pc.PIXELFORMAT_RGBA8)),
      };
      kit?.useScans(kitScans);
      indoorKit?.useScans(kitScans);
      for (const finishes of [materials, indoorMaterials]) {
        if (!finishes) continue;
        finishes.plaster.setParameter("coursePlasterAlbedo", kitScans.plaster.albedo);
        finishes.plaster.setParameter("coursePlasterSurface", kitScans.plaster.surface);
        finishes.plaster.update();
      }
    },
    /** Lets go of it all, a finish or a texture a step, once nothing is drawn in them. */
    *dropSteps(): Steps {
      yield "drop kit finishes";
      river?.destroy();
      kit?.destroy();
      indoorKit?.destroy();
      const finishes = [
        ...[materials, indoorMaterials].flatMap((made) => Object.values(made ?? {})),
        ...signMaterials.values(),
        ...posterMaterials.values(),
      ];
      for (const material of finishes) {
        yield "drop finish";
        material.destroy();
      }
      Object.values(topFaces).forEach(releaseTopFaceMesh);
      for (const texture of [flatPlaster.albedo, flatPlaster.surface, signLetters, ...posterPrints.values(), ...ownTextures]) {
        yield "drop texture";
        texture?.destroy();
      }
    },
    destroy() {
      finishSteps(this.dropSteps());
    },
  };
}

const TOP_FACE_DISC_SEGMENTS = 48;

// The upward face of a unit box or cylinder, scaled by the object's visual.
function createTopFaceMesh(
  device: pc.GraphicsDevice,
  shape: keyof CourseTopFaceMeshes,
) {
  const positions: number[] = [];
  const indices: number[] = [];
  if (shape === "box") {
    positions.push(-0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5);
    indices.push(0, 2, 1, 0, 3, 2);
  } else {
    positions.push(0, 0.5, 0);
    for (let segment = 0; segment < TOP_FACE_DISC_SEGMENTS; segment++) {
      const angle = (segment / TOP_FACE_DISC_SEGMENTS) * Math.PI * 2;
      positions.push(Math.cos(angle) * 0.5, 0.5, Math.sin(angle) * 0.5);
      indices.push(0, ((segment + 1) % TOP_FACE_DISC_SEGMENTS) + 1, segment + 1);
    }
  }
  // The top of the engine's own primitive, UVs and all: with its streams a
  // top face joins its finish's static batch of boxes and shares their
  // shader, and a finish with a grain runs it as that box's top would.
  const uvs: number[] = [];
  for (let at = 0; at < positions.length; at += 3) {
    const x = positions[at]!;
    const z = positions[at + 2]!;
    if (shape === "box") uvs.push(x + 0.5, z + 0.5);
    else uvs.push(0.5 - x, 0.5 - z);
  }
  const mesh = new pc.Mesh(device);
  mesh.setPositions(positions);
  mesh.setNormals(positions.map((_, index) => (index % 3 === 1 ? 1 : 0)));
  mesh.setUvs(0, uvs);
  mesh.setUvs(1, uvs);
  mesh.setIndices(indices);
  mesh.update();
  // Mesh instances free a mesh when its count reaches zero. The bundle holds
  // one reference so editor rebuilds can reuse the shared mesh.
  mesh.incRefCount();
  return mesh;
}

// Instances still in the scene release the mesh when they are destroyed.
function releaseTopFaceMesh(mesh: pc.Mesh) {
  mesh.decRefCount();
  if (mesh.refCount < 1) mesh.destroy();
}

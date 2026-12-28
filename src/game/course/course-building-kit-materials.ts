import * as pc from "playcanvas";

import { applyAdaptedEnvironmentAtlas } from "../render/scene-look";
import {
  KIT_DIAL_SUN,
  KIT_FELT_LAP,
  KIT_GILT,
  KIT_STEEL,
  KIT_TAR,
  KIT_TAR_BAND,
  KIT_TILE,
  TILE_LIP,
} from "./course-building-kit-geometry";

// The Old Valley kit's materials (course-building-kit-geometry.ts describes the
// vertex data each reads). Surfaces draw their own detail from a few
// vertex attributes: the tar band, stucco repairs, the joints
// between houses, the roof tiles' joints and tones, felt's laps, timber's
// boards, cloth's stripes, and each window's frame and bars. Lines are filtered by their screen-space footprint on
// continuous coordinates, and fade to their mean where they would shrink
// below a pixel, so they neither crawl nor alias.

/** Scans the kit samples, as course-surface-materials.ts uploads them. */
export type CourseKitScans = Record<
  "plaster" | "asphalt" | "smoothConcrete" | "wood" | "soil",
  { albedo: pc.Texture; surface: pc.Texture }
>;

// Each scan's size on the surface, how strongly its relief shows, and its
// packed roughness's mean (docs/visual-identity.md, "Surface Scans"). The
// plaster is ambientCG's Plaster001 (CC0), its 1K set halved to 512 px and
// packed like the others.
const PLASTER = { metres: 1.5, normal: 0.55, roughness: 0.79 };
const GRIT = { metres: 0.55, normal: 0.6, roughness: 0.612 };
const CONCRETE = { metres: 1, normal: 0.5, roughness: 0.627 };
// The course's own sawn timber scan, as course-surface-materials.ts lays it.
const WOOD = { metres: 0.6, normal: 0.6, roughness: 0.405, tint: 0.15 };
// Garden soil (KIT_MINERAL_CODE.soil): the course's bed soil scan (Ground048,
// the nursery beds' and the beaten earth's), laid by world position. Drawn
// at 0.5 m rather than the beds' 1 m, so its bark and twigs shrink to the
// crumbs of raked fine tilth, its 512 texels about 1 mm each: a kart's eye
// 0.4 m up sees soil 1.5 m off at about 1.5 mm a pixel across and 6 mm
// along its view, so the crumbs hold there and blur to their mean no
// closer. A second, coarser look at 2.3 times its size and turned keeps the
// repeat from showing on a bed's top. It keeps half the scan's own hue, a
// little warmer than the nursery beds' soil, so turned earth reads richer
// than the trodden path beside it; its relief whole, and the gloss of
// moist, freshly turned earth.
const SOIL = { metres: 0.5, normal: 1, roughness: 0.669, tint: 0.5, coarse: 0.43, gloss: 0.08 };
/** How metal gold leaf is: nearly wholly. */
const GILT_METAL = 0.85;

/** A number as a GLSL float literal. */
const float = (value: number) => (Number.isInteger(value) ? `${value}.0` : `${value}`);

/**
 * A slope of lapped tiles drawn as one face (KIT_MINERAL_CODE.lappedTiles):
 * each row's shade, as the house row's tiles have it in geometry, falls
 * from 1 at its lower, proud edge by `fall` to its upper edge under the
 * next row; its riser's shadow, `riser` of a row (the lip's 16 mm in a
 * 0.3 m row), darkens its foot by `dark`. Across a row, t from 0 to 1 up
 * the slope, the shade is f(t) = (1 − fall·t)(1 − dark·[t < riser]), whose
 * mean over a row is 1 − fall/2 − dark·(riser − fall·riser²/2).
 */
export const KIT_TILE_LAPS = (() => {
  const fall = 0.22;
  const dark = 0.45;
  const riser = TILE_LIP / KIT_TILE.row;
  return { fall, dark, riser, mean: 1 - fall / 2 - dark * (riser - (fall * riser * riser) / 2) };
})();

// Finishes by code (KIT_MINERAL_CODE): 1 stucco, 2 tar tiles, 3 plain
// tar, 4 concrete, 5 felt, 6 timber, 7 cloth, 8 the turret clock's dial,
// 9 a whole slope of lapped tar tiles (code 2's tiles and the rows' laps),
// 10 garden soil. Code 9 takes the tar's branch with 2, 3, and 5; soil is
// tested first, so it never reaches the tar's; the dial is the last.
const MINERAL_ALBEDO = `
uniform sampler2D kitPlasterAlbedo;
uniform sampler2D kitPlasterSurface;
uniform sampler2D kitGritAlbedo;
uniform sampler2D kitGritSurface;
uniform sampler2D kitConcreteAlbedo;
uniform sampler2D kitConcreteSurface;
uniform sampler2D kitWoodAlbedo;
uniform sampler2D kitWoodSurface;
uniform sampler2D kitSoilAlbedo;
uniform sampler2D kitSoilSurface;
// Repeats per metre of the plaster, the tar's grit, the concrete, and the wood.
uniform vec4 kitScanScale;
// Each scan's relief strength and mean roughness.
uniform vec4 kitScanNormal;
uniform vec4 kitScanRoughness;
// The tar's linear colour.
uniform vec3 kitTar;
float kitCode;
float kitSeed;
vec4 kitSurface;
float kitRelief;
float kitRoughnessMean;
float kitGloss;
// Gilt on the turret's dial is gold leaf: metal.
float kitMetal;
// Soil's relief, laid by world position, as a tilt of the face's own
// normal in world space.
vec3 kitSoilTilt;
// Two turns, by a 3-4-5 and a 7-24-25 triangle's angles, as the course's
// ground turns its scans.
const mat2 kitTurnA = mat2(0.8, -0.6, 0.6, 0.8);
const mat2 kitTurnB = mat2(0.28, 0.96, -0.96, 0.28);

float kitHash(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1030));
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x);
}
float kitNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(kitHash(i), kitHash(i + vec2(1.0, 0.0)), f.x),
        mix(kitHash(i + vec2(0.0, 1.0)), kitHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// A line of half-width \`halfWidth\` at distance \`d\`, a pixel soft, fading to
// its mean cover \`mean\` where it is thinner than a pixel.
float kitLine(float d, float halfWidth, float pixel, float mean) {
    float cover = 1.0 - smoothstep(halfWidth - pixel, halfWidth + pixel, d);
    return mix(cover, mean, smoothstep(halfWidth, halfWidth * 4.0, pixel));
}
// A band from \`low\` to \`high\`, averaged over a pixel \`foot\` wide: crisp
// close to, and its true mean where it is thinner than the pixel.
float kitBand(float x, float low, float high, float foot) {
    return clamp((x - low) / foot + 0.5, 0.0, 1.0) - clamp((x - high) / foot + 0.5, 0.0, 1.0);
}
// The laps' shade across rows of tiles (KIT_TILE_LAPS), at x rows up the
// slope: G is f's integral over a row from its foot to t. The shade is f
// box-filtered over the pixel's footprint w (in rows) exactly, from G, so a
// riser thinner than a pixel is averaged rather than sampled; and as a row
// shrinks toward a pixel (w from 0.25 to 0.75 of a row) it fades to f's
// exact mean, so far off a slope is one even tone, the near pattern's
// average.
float kitLapIntegral(float t) {
    float c = min(t, ${float(KIT_TILE_LAPS.riser)});
    return t - ${float(KIT_TILE_LAPS.fall / 2)} * t * t - ${float(KIT_TILE_LAPS.dark)} * (c - ${float(KIT_TILE_LAPS.fall / 2)} * c * c);
}
float kitLaps(float x, float w) {
    float h = max(w, 1.0e-3) * 0.5;
    float base = floor(x - h);
    float low = x - h - base;
    float high = x + h - base;
    float boxed = (${float(KIT_TILE_LAPS.mean)} * floor(high) + kitLapIntegral(fract(high)) - kitLapIntegral(low)) / (2.0 * h);
    return mix(boxed, ${float(KIT_TILE_LAPS.mean)}, smoothstep(0.25, 0.75, w));
}
// A pixel's width along \`d\`, from how the surface's coordinates change across it.
float kitFoot(vec2 d, vec2 dx, vec2 dy) {
    return max(abs(dot(d, dx)) + abs(dot(d, dy)), 1.0e-5);
}
vec3 kitVertexColor() {
    #ifdef STD_DIFFUSE_VERTEX
    return vVertexColor.rgb;
    #else
    return vec3(1.0);
    #endif
}

void getAlbedo() {
    kitCode = floor(vUv1.x + 0.0005);
    kitMetal = 0.0;
    // Interpolation leaves the seed a hair off constant across a face, and
    // a hash would magnify that pixel to pixel: round it first.
    kitSeed = floor((vUv1.x - kitCode) * 4096.0 + 0.5) / 4096.0;
    vec2 uv = vUv0;
    vec3 tint = kitVertexColor();
    vec2 pixel = fwidth(uv);
    if (kitCode > 9.5) {
        // Garden soil, raked: the bed soil scan laid by world position, so
        // a model's faces need no UVs for it and neighbouring beds run on
        // without a seam. Faces turned up take it from above, turned, with
        // a coarser look over it; sides take it from the two planes they
        // face, as the course's triplanar finishes do.
        vec3 facing = pow(abs(dVertexNormalW), vec3(4.0));
        vec3 w = facing / (facing.x + facing.y + facing.z);
        vec3 at = vPositionW * ${float(1 / SOIL.metres)};
        // Image rows run down from its top, so world up is -v on the sides.
        vec2 side = vec2(at.z, -at.y);
        vec2 front = vec2(at.x, -at.y);
        vec2 above = kitTurnA * at.xz;
        vec4 sideSurface = texture2D(kitSoilSurface, side);
        vec4 aboveSurface = texture2D(kitSoilSurface, above);
        vec4 frontSurface = texture2D(kitSoilSurface, front);
        vec3 coarse = texture2D(kitSoilAlbedo, kitTurnB * at.xz * ${float(SOIL.coarse)} + vec2(0.37, 0.71)).rgb * 4.0;
        vec3 top = mix(texture2D(kitSoilAlbedo, above).rgb * 4.0, coarse, 0.35);
        vec3 ratio = texture2D(kitSoilAlbedo, side).rgb * 4.0 * w.x
            + top * w.y
            + texture2D(kitSoilAlbedo, front).rgb * 4.0 * w.z;
        kitSurface = sideSurface * w.x + aboveSurface * w.y + frontSurface * w.z;
        float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
        vec3 hue = mix(vec3(1.0), ratio / max(brightness, 0.002), ${float(SOIL.tint)});
        dAlbedo = tint * brightness * hue;
        // Each plane's relief tilts the face along that plane's image axes:
        // x along the image's u, its up (OpenGL green) toward falling v.
        vec2 x = (sideSurface.rg * 2.0 - 1.0) * ${float(SOIL.normal)};
        vec2 y = (aboveSurface.rg * 2.0 - 1.0) * ${float(SOIL.normal)};
        vec2 z = (frontSurface.rg * 2.0 - 1.0) * ${float(SOIL.normal)};
        vec2 yWorld = y.x * vec2(kitTurnA[0][0], kitTurnA[1][0]) - y.y * vec2(kitTurnA[0][1], kitTurnA[1][1]);
        kitSoilTilt = w.x * vec3(0.0, x.y, x.x) + w.y * vec3(yWorld.x, 0.0, yWorld.y) + w.z * vec3(z.x, z.y, 0.0);
        kitRelief = 0.0;
        kitRoughnessMean = ${float(SOIL.roughness)};
        kitGloss = ${float(SOIL.gloss)};
    } else if (kitCode < 1.5) {
        // Stucco: the wash over the plaster scan, laid on the wall.
        vec2 at = vec2(uv.x, -uv.y) * kitScanScale.x;
        vec3 ratio = texture2D(kitPlasterAlbedo, at).rgb * 4.0;
        kitSurface = texture2D(kitPlasterSurface, at);
        float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
        vec3 wall = tint * mix(1.0, brightness, 0.8);
        // A faint broad mottle, as a hand-floated render dries.
        wall *= 1.0 + (kitNoise(uv * 0.9 + kitSeed * 41.0) - 0.5) * 0.05;
        kitRelief = kitScanNormal.x;
        kitRoughnessMean = kitScanRoughness.x;
        kitGloss = 0.12;
        // One repair: a paler, smoother patch with an irregular edge.
        if (vUv1.y > 0.5) {
            float radius = floor(vUv1.y / 1.0e6 + 1.0e-4);
            float rest = vUv1.y - radius * 1.0e6;
            float cu = floor(rest / 1000.0 + 1.0e-4);
            vec2 centre = vec2(cu, rest - cu * 1000.0) / 100.0;
            radius *= 0.05;
            vec2 offset = (uv - centre) / vec2(1.0, 0.85);
            float edge = length(offset)
                + (kitNoise(uv * 3.1 + kitSeed * 7.0) - 0.5) * radius * 0.7
                + (kitNoise(uv * 9.0) - 0.5) * radius * 0.18;
            float patchCover = 1.0 - smoothstep(radius - pixel.x, radius + pixel.x, edge);
            wall = mix(wall, tint * mix(1.0, brightness, 0.4) * 1.09 + vec3(0.012), patchCover);
            kitRelief *= 1.0 - 0.5 * patchCover;
        }
        // The joint where this house's wall meets its neighbour's.
        float joint = kitLine(uv.x, 0.006, pixel.x, 0.0);
        wall *= 1.0 - 0.07 * joint;
        // The tar band along the foot of every wall, painted.
        float band = 1.0 - smoothstep(${float(KIT_TAR_BAND)} - pixel.y * 0.5, ${float(KIT_TAR_BAND)} + pixel.y * 0.5, uv.y);
        vec3 tar = kitTar * mix(1.0, brightness, 0.6);
        dAlbedo = mix(wall, tar, band);
        kitGloss = mix(kitGloss, 0.22, band);
    } else if (kitCode < 3.5 || (kitCode > 4.5 && kitCode < 5.5) || kitCode > 8.5) {
        // Tar: matte, over the asphalt scan's grit at a fine scale.
        vec2 at = uv * kitScanScale.y;
        vec3 ratio = texture2D(kitGritAlbedo, at).rgb * 4.0;
        kitSurface = texture2D(kitGritSurface, at);
        float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
        vec3 tar = tint * mix(1.0, brightness, 0.55);
        kitRelief = kitScanNormal.y;
        kitRoughnessMean = kitScanRoughness.y;
        kitGloss = 0.16;
        if (kitCode < 2.5 || kitCode > 8.5) {
            // Lapped tiles in rows, each row staggered by half a tile:
            // their joints, and each tile's own tone.
            float row = floor(uv.y / ${float(KIT_TILE.row)});
            float x = uv.x + mod(row, 2.0) * ${float(KIT_TILE.width / 2)};
            float column = floor(x / ${float(KIT_TILE.width)});
            float joint = kitLine(abs(fract(x / ${float(KIT_TILE.width)} + 0.5) - 0.5) * ${float(KIT_TILE.width)}, 0.0045, pixel.x, 0.009 / ${float(KIT_TILE.width)});
            float far = smoothstep(0.03, 0.09, max(pixel.x, pixel.y));
            float tone = 1.0 + (kitHash(vec2(column, row) + kitSeed * 13.0) - 0.5) * 0.16;
            // About one tile in a hundred and fifty patched with a blacker one.
            tone = mix(tone, 0.64, step(0.9935, kitHash(vec2(column * 1.7 + 5.0, row * 0.61 + 2.0))));
            tar *= mix(tone, 1.0, far) * (1.0 - 0.55 * joint);
            // A whole slope as one face: the rows' laps too, over the larger
            // of the pixel's footprints along u and v, so a grazing view
            // cannot alias them either way.
            if (kitCode > 8.5) tar *= kitLaps(uv.y / ${float(KIT_TILE.row)}, max(pixel.x, pixel.y) / ${float(KIT_TILE.row)});
        } else if (kitCode > 4.5) {
            // Felt in strips across u, each its own tone, each lapping the
            // next: a soft shade along the lap rather than a line, and a
            // broad weathered mottle. Each seam is filtered over the pixel's
            // footprint, and far off the strips' tones fade to their mean.
            float seam = floor(uv.x / ${float(KIT_FELT_LAP)} + 0.5);
            float into = uv.x - seam * ${float(KIT_FELT_LAP)};
            float across = smoothstep(-pixel.x, pixel.x, into);
            float tone = 1.0 + (mix(
                kitHash(vec2((seam - 1.0) * 3.1 + 1.0, kitSeed * 29.0)),
                kitHash(vec2(seam * 3.1 + 1.0, kitSeed * 29.0)),
                across) - 0.5) * 0.16;
            tone = mix(tone, 1.0, smoothstep(0.08, 0.25, pixel.x));
            float lap = (1.0 - smoothstep(0.0, 0.07, into)) * across;
            float lip = smoothstep(0.0, 0.012, into) * (1.0 - smoothstep(0.012, 0.035, into));
            float shade = 1.0 - 0.1 * lap * (1.0 - smoothstep(0.02, 0.08, pixel.x)) + 0.03 * lip * (1.0 - smoothstep(0.006, 0.02, pixel.x));
            tar *= tone * shade * (1.0 + (kitNoise(uv * 0.6 + kitSeed * 17.0) - 0.5) * 0.08);
            kitGloss = 0.12;
        }
        dAlbedo = tar;
    } else if (kitCode < 4.5) {
        // Concrete: the kerb's colour and scan.
        vec2 at = uv * kitScanScale.z;
        vec3 ratio = texture2D(kitConcreteAlbedo, at).rgb * 4.0;
        kitSurface = texture2D(kitConcreteSurface, at);
        float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
        dAlbedo = tint * mix(1.0, brightness, 0.8);
        // Precast units laid end to end, as a coping is: UV1 y their length
        // in centimetres along u, each joint a fine dark line.
        if (vUv1.y > 0.5) {
            float unitLength = vUv1.y / 100.0;
            float d = abs(fract(uv.x / unitLength + 0.5) - 0.5) * unitLength;
            dAlbedo *= 1.0 - 0.45 * kitLine(d, 0.004, pixel.x, 0.008 / unitLength);
        }
        kitRelief = kitScanNormal.z;
        kitRoughnessMean = kitScanRoughness.z;
        kitGloss = 0.16;
    } else if (kitCode < 6.5) {
        // Timber over the course's wood scan, the grain along u, as the
        // course's own timber finish draws it but tinted per vertex. UV1 y
        // is its boards' width across the grain: each board its own tone
        // and its own stretch of the scan, with a soft joint between;
        // painted boards keep a little of the grain under their paint;
        // slats have gaps between, shaded no deeper than 45%.
        float board = vUv1.y;
        float paint = step(9.5, board) * (1.0 - step(19.5, board));
        float slats = step(19.5, board);
        board -= paint * 10.0 + slats * 20.0;
        float row = board > 0.001 ? floor(uv.y / board) : 0.0;
        float rowHash = kitHash(vec2(row * 1.37 + 2.0, kitSeed * 97.0 + 1.0));
        vec2 at = vec2(uv.x + rowHash * 7.0, uv.y) * kitScanScale.w;
        vec3 ratio = texture2D(kitWoodAlbedo, at).rgb * 4.0;
        kitSurface = texture2D(kitWoodSurface, at);
        float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
        vec3 grain = mix(vec3(1.0), ratio / max(brightness, 0.002), ${float(WOOD.tint)});
        vec3 wood = tint * mix(1.0, brightness, mix(1.0, 0.3, paint)) * mix(grain, vec3(1.0), paint);
        kitRelief = kitScanNormal.w * mix(1.0, 0.4, paint);
        kitRoughnessMean = kitScanRoughness.w;
        kitGloss = mix(0.14, 0.3, paint);
        if (board > 0.001) {
            wood *= 1.0 + (rowHash - 0.5) * mix(0.16, 0.05, paint);
            float d = abs(fract(uv.y / board + 0.5) - 0.5) * board;
            float halfWidth = mix(0.0025, 0.009, slats);
            float joint = kitLine(d, halfWidth, pixel.y, halfWidth * 2.0 / board);
            wood *= 1.0 - mix(0.28, 0.45, slats) * joint;
        }
        dAlbedo = wood;
    } else if (kitCode < 7.5) {
        // Cloth: matte canvas, its tooth from the plaster scan at a fine
        // scale, sun-faded in broad patches; Ice stripes, apples, pears,
        // burlap, or grain where UV1 y says so.
        vec2 at = uv * 2.6;
        vec3 ratio = texture2D(kitPlasterAlbedo, at).rgb * 4.0;
        kitSurface = texture2D(kitPlasterSurface, at);
        float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
        float pattern = floor(vUv1.y / 1000.0 + 0.0005);
        float value = vUv1.y - pattern * 1000.0;
        vec3 cloth = tint;
        kitRelief = 0.2;
        kitRoughnessMean = kitScanRoughness.x;
        kitGloss = 0.06;
        if (pattern > 4.5) {
            // Burlap: a soft weave, warp and weft, fading to its mean far
            // off; or grain, pale and speckled.
            if (pattern < 5.5) {
                vec2 w = abs(fract(uv / 0.008) - 0.5) * 2.0;
                float weave = (1.0 - smoothstep(0.55, 0.95, w.x)) * 0.5 + (1.0 - smoothstep(0.55, 0.95, w.y)) * 0.5;
                cloth *= mix(0.82 + 0.22 * weave, 0.93, smoothstep(0.002, 0.006, max(pixel.x, pixel.y)));
                kitRelief = 0.45;
            } else {
                float speck = kitHash(floor(uv / 0.006));
                cloth *= mix(0.85 + 0.3 * speck, 1.0, smoothstep(0.003, 0.009, max(pixel.x, pixel.y)));
            }
        } else if (pattern > 0.5 && pattern < 1.5) {
            float width = value / 100.0;
            float d = abs(fract(uv.x / (2.0 * width)) - 0.5) * 2.0 * width;
            float edge = width * 0.5;
            float stripe = smoothstep(edge - pixel.x, edge + pixel.x, d);
            cloth = mix(cloth, vec3(0.88, 0.85, 0.8), stripe);
        } else if (pattern > 1.5) {
            // Round things in a crate, packed: apples red or yellow-green,
            // with shadow between; their mean where too small. Pears in
            // taller cells, narrowing to their stalks.
            bool pears = pattern > 3.5;
            float size = pears ? 0.07 : 0.075;
            vec2 cell = uv / (pears ? vec2(size, size * 1.35) : vec2(size));
            vec2 id = floor(cell);
            vec2 jitter = (vec2(kitHash(id + 3.1), kitHash(id + 7.7)) - 0.5) * 0.25;
            vec2 off = (fract(cell) - 0.5 - jitter) * size;
            float r = size * 0.44;
            if (pears) off.x *= 1.0 + 0.6 * smoothstep(-0.2, 0.5, off.y / r);
            float d = length(off);
            float cover = 1.0 - smoothstep(r - pixel.x, r + pixel.x, d);
            float dome = sqrt(max(0.0, 1.0 - (d * d) / (r * r)));
            vec3 thing;
            vec3 mean;
            if (pears) {
                thing = mix(vec3(0.5, 0.45, 0.12), vec3(0.42, 0.42, 0.1), kitHash(id * 2.3 + kitSeed));
                float shine = 1.0 - smoothstep(r * 0.08, r * 0.45, length(off - vec2(-0.2, 0.0) * r));
                thing *= 0.55 + 0.45 * dome + 0.2 * shine;
                mean = vec3(0.46, 0.43, 0.11) * 0.6;
            } else {
                float red = step(kitHash(id * 1.7 + kitSeed * 31.0), value / 100.0);
                thing = mix(vec3(0.26, 0.48, 0.07), vec3(0.42, 0.05, 0.03), red);
                float shine = 1.0 - smoothstep(r * 0.08, r * 0.45, length(off - vec2(-0.2, 0.3) * r));
                thing *= 0.55 + 0.45 * dome + 0.25 * shine;
                mean = mix(vec3(0.26, 0.48, 0.07), vec3(0.42, 0.05, 0.03), value / 100.0) * 0.6;
            }
            cloth = mix(mix(tint * 0.3, thing, cover), mean, smoothstep(r * 0.3, r * 0.8, pixel.x));
            kitGloss = 0.3;
        }
        dAlbedo = cloth * mix(1.0, brightness, 0.25) * (1.0 + (kitNoise(uv * 0.8 + kitSeed * 23.0) - 0.5) * 0.1);
    } else {
        // The turret clock's dial, as a signwriter paints it on boards: a
        // twenty-four hour face, noon at the top, Ice by day over Tar by
        // night. uv is the disc's own, −1 to 1. Every edge is averaged over
        // its pixel, so the fine rings settle to their mean far off.
        vec2 dx = dFdx(uv);
        vec2 dy = dFdy(uv);
        float r = length(uv);
        vec2 radial = uv / max(r, 1.0e-3);
        float footR = kitFoot(radial, dx, dy);
        float footY = kitFoot(vec2(0.0, 1.0), dx, dy);
        float foot = max(kitFoot(vec2(1.0, 0.0), dx, dy), footY);
        vec3 gilt = vec3(${KIT_GILT.map((value) => value.toFixed(4)).join(", ")});
        float day = clamp(uv.y / footY + 0.5, 0.0, 1.0);
        // The chapter ring, between two fine rings.
        float marks = kitBand(r, 0.8, 0.813, footR) + kitBand(r, 0.943, 0.956, footR);
        // A baton at every hour, longer, wider, and tapered at the quarters.
        const float HOUR = 0.2617994;
        float angle = atan(uv.x, uv.y);
        float hour = floor(angle / HOUR + 0.5);
        vec2 along = vec2(sin(hour * HOUR), cos(hour * HOUR));
        vec2 across = vec2(along.y, -along.x);
        vec2 q = vec2(dot(uv, across), dot(uv, along));
        bool quarter = abs(fract(hour / 6.0 + 0.5) - 0.5) < 0.01;
        vec2 span = quarter ? vec2(0.74, 0.928) : vec2(0.832, 0.924);
        float halfWidth = quarter ? mix(0.015, 0.031, clamp((q.y - span.x) / (span.y - span.x), 0.0, 1.0)) : 0.0145;
        float baton = kitBand(q.x, -halfWidth, halfWidth, kitFoot(across, dx, dy)) * kitBand(q.y, span.x, span.y, kitFoot(along, dx, dy));
        marks = max(marks, baton);
        // The batons at dawn and dusk lie along the halves' edge: all gilt.
        float gold = abs(along.y) < 0.01 ? baton : 0.0;
        // A dot at every half hour.
        float halfHour = (floor(angle / HOUR) + 0.5) * HOUR;
        float dotAt = length(uv - 0.878 * vec2(sin(halfHour), cos(halfHour)));
        marks = max(marks, clamp((0.0115 - dotAt) / foot + 0.5, 0.0, 1.0) * min(1.0, 0.0004 / (foot * foot)));
        // Noon's sun: a disc and twelve short tapered rays.
        const vec3 SUN = vec3(${float(KIT_DIAL_SUN.at)}, ${float(KIT_DIAL_SUN.disc)}, ${float(KIT_DIAL_SUN.reach)});
        vec2 sunAt = uv - vec2(0.0, SUN.x);
        float sunR = length(sunAt);
        gold = max(gold, clamp((SUN.y - sunR) / foot + 0.5, 0.0, 1.0));
        float ray = abs(fract(atan(sunAt.x, sunAt.y) / 6.2831853 * 12.0 + 0.5) - 0.5) * 0.5235988 * sunR;
        float rayFoot = SUN.y + 0.009;
        float rays = clamp((0.012 * (1.0 - (sunR - rayFoot) / (SUN.z - rayFoot)) - ray) / foot + 0.5, 0.0, 1.0);
        rays = mix(rays, 0.28, smoothstep(0.012, 0.03, foot));
        gold = max(gold, rays * kitBand(sunR, rayFoot, SUN.z, foot));
        // Midnight's crescent moon, the sun's match below.
        vec2 moonAt = uv + vec2(0.0, SUN.x);
        float moon = max(length(moonAt) - SUN.z, SUN.z * 0.83 - length(moonAt - SUN.z * vec2(0.42, 0.2)));
        gold = max(gold, clamp(-moon / foot + 0.5, 0.0, 1.0));
        // The gilt band where day meets night, about 3 cm, as a signwriter
        // lines it; once it is thinner than a few pixels it fades, as the
        // fine rings do, leaving the halves' own soft edge.
        float band = kitBand(uv.y, -0.019, 0.019, footY) * kitBand(r, -1.0, 0.8, footR);
        gold = max(gold, band * (1.0 - smoothstep(0.012, 0.04, footY)));
        // Old paint over the boards' grain: the Ice creamed and mottled.
        vec2 grainAt = uv.yx * 0.72 * kitScanScale.w;
        kitSurface = texture2D(kitWoodSurface, grainAt);
        float brightness = dot(texture2D(kitWoodAlbedo, grainAt).rgb * 4.0, vec3(0.2126, 0.7152, 0.0722));
        float mottle = kitNoise(uv * 2.3 + kitSeed * 37.0) * 0.65 + kitNoise(uv * 7.0 + kitSeed * 11.0) * 0.35;
        vec3 ice = tint * mix(vec3(0.97, 0.96, 0.93), vec3(0.88, 0.84, 0.74), clamp(mottle * 0.6 + 0.3 * r * r * r, 0.0, 1.0));
        vec3 night = kitTar * mix(0.62, 0.95, mottle);
        vec3 paint = mix(night, ice, day);
        paint = mix(paint, mix(gilt, kitTar * 0.35, day), marks);
        paint = mix(paint, gilt * mix(1.0, 0.82, day), gold);
        paint *= mix(1.0, brightness, 0.06);
        // Soft shade in under the bezel, which stands 5.5 cm proud of the
        // plate: a narrow crescent below its top, as open sky is cut off
        // there, and under the hand, whose blade stands 1.3 cm off it.
        float under = smoothstep(0.9, 1.03, length(uv + vec2(0.0, 0.04)));
        paint *= (1.0 - 0.28 * under) * (1.0 - 0.12 * smoothstep(0.94, 1.0, r));
        vec2 handUp = vec2(sin(vUv1.y), cos(vUv1.y));
        vec2 below = uv + vec2(0.0, 0.03);
        float handAt = length(below - handUp * clamp(dot(below, handUp), -0.2, 0.84));
        float boss = 1.0 - smoothstep(0.07, 0.15, length(below));
        paint *= 1.0 - 0.26 * max(boss, 1.0 - smoothstep(0.008, 0.052, handAt));
        dAlbedo = paint;
        kitRelief = kitScanNormal.w * 0.2;
        kitRoughnessMean = kitScanRoughness.w;
        // The gilt is leaf, so it shows the sky even in shade.
        float leaf = max(gold, marks * (1.0 - day));
        kitMetal = leaf * ${float(GILT_METAL)};
        kitGloss = mix(0.26, 0.7, leaf);
    }
}
`;

// The scans' relief, tilted in the frame of the surface's metres; stucco
// samples its scan with v flipped, so its relief's v flips too. Soil is
// laid by world position, so its relief tilts the face's normal in the world.
const MINERAL_NORMAL = `
void getNormal() {
    if (kitCode > 9.5) {
        // Only the tilt across the face: on a ridge's slope the part along
        // the face's own normal would light one side harder than the other.
        dNormalW = normalize(dVertexNormalW + kitSoilTilt - dVertexNormalW * dot(kitSoilTilt, dVertexNormalW));
        return;
    }
    vec2 slope = (kitSurface.rg * 2.0 - 1.0) * kitRelief;
    if (kitCode < 1.5) slope.y = -slope.y;
    dNormalW = normalize(dTBN * vec3(slope, 1.0));
}
`;

// Only the dial's gilt is metal.
const MINERAL_METALNESS = `
void getMetalness() {
    dMetalness = kitMetal;
}
`;

// Coated parts are metal where UV1 x says so: the turret clock's gilt.
const COAT_METALNESS = `
void getMetalness() {
    dMetalness = step(0.5, vUv1.x) * ${float(GILT_METAL)};
}
`;

// Each finish keeps its gloss on average; the scan only varies it.
const MINERAL_GLOSS = `
void getGlossiness() {
    float relative = (1.0 - kitSurface.b) / max(1.0 - kitRoughnessMean, 0.05);
    dGlossiness = clamp(kitGloss * relative, 0.0, 1.0) + 0.0000001;
}
`;

// A coated part marked to glow (UV1 y, its share of a lit lamp's glow:
// a lantern's panes, a bulb, a shade's lining) glows warm at dusk, as bright
// as kitLampGlow says (course-village-lamps.ts); by day that is nothing.
const COAT_EMISSION = `
uniform vec3 kitLampGlow;
void getEmission() {
    dEmission = kitLampGlow * vUv1.y;
}
`;

// Coated parts: each vertex's alpha is its finish's gloss.
const COAT_GLOSS = `
void getGlossiness() {
    #ifdef STD_DIFFUSE_VERTEX
    dGlossiness = vVertexColor.a + 0.0000001;
    #else
    dGlossiness = 0.4;
    #endif
}
`;

// A window pane, one quad: its frame and 3 × 3 bars in Steel-painted
// aluminium over dark glass that reflects the habitat, each pane's normal
// tilted a hair by its seed. Behind the glass hangs what a household
// hangs: a net curtain, a roller blind part drawn, curtains drawn back, or
// nothing, chosen per window and leaning toward its house's choice. The
// fabric hangs 12 cm behind the glass, found along the view ray so the bars
// slide against it, and is lit as a pale cloth just behind the glass (about
// 0.6 of the wall's light). The vertex colour carries the pane's width
// and height in metres and a tone of its own; UV1's x is its house's seed,
// its y 1 where the room is lit at dusk (course-building-kit-geometry.ts):
// then the room glows warm through what hangs there (kitRoomLight, drawn by
// WINDOW_EMISSION), each pane a little brighter or dimmer.
const WINDOW_ALBEDO = `
uniform vec3 kitBars;
float kitBar;
vec3 kitRoomLight;
float kitPaneSeed;
float kitPaneKey;
float kitWindowHash(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1030));
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x);
}
float kitWindowLine(float d, float halfWidth, float pixel, float mean) {
    float cover = 1.0 - smoothstep(halfWidth - pixel, halfWidth + pixel, d);
    return mix(cover, mean, smoothstep(halfWidth, halfWidth * 4.0, pixel));
}
// Soft vertical folds of a period in metres: 0 in a fold's hollow, 1 on its
// crest, settling to their mean where they shrink below a pixel.
float kitFolds(float x, float period, float pixel, float seed) {
    float wobble = sin(x * 2.3 + seed * 40.0) * 0.6 + sin(x * 5.1 + seed * 13.0) * 0.3;
    float fold = 0.5 + 0.5 * sin(x * 6.2832 / period + wobble);
    return mix(fold, 0.5, smoothstep(period * 0.15, period * 0.45, pixel));
}
void getAlbedo() {
    #ifdef STD_DIFFUSE_VERTEX
    vec3 pane = vVertexColor.rgb;
    #else
    vec3 pane = vec3(0.9, 1.35, 0.5);
    #endif
    // Interpolation leaves these a hair off constant across the quad, and a
    // hash would magnify that pixel to pixel: round them first.
    kitPaneSeed = floor(vUv1.x * 4096.0 + 0.5) / 4096.0;
    kitPaneKey = kitWindowHash(vec2(floor(pane.z * 1024.0 + 0.5) + 3.0, floor(kitPaneSeed * 4096.0) + 7.0));
    vec2 size = pane.xy;
    vec2 m = vUv0 * size;
    vec2 pixel = fwidth(m);
    // The frame: 5 cm round the opening.
    vec2 edge = min(m, size - m);
    float frameCover = 1.0 - smoothstep(0.05 - pixel.x, 0.05 + pixel.x, min(edge.x, edge.y));
    // Two bars each way between the frame's inner edges, 2.2 cm wide.
    vec2 inner = size - 0.1;
    vec2 cell = (m - 0.05) / inner * 3.0;
    vec2 toBar = abs(fract(cell + 0.5) - 0.5) * inner / 3.0;
    vec2 inside = step(vec2(0.5), cell) * step(cell, vec2(2.5));
    float bars = max(
        kitWindowLine(toBar.x, 0.011, pixel.x, 0.022 * 2.0 / inner.x) * inside.x,
        kitWindowLine(toBar.y, 0.011, pixel.y, 0.022 * 2.0 / inner.y) * inside.y);
    kitBar = max(frameCover, bars);
    // Darker where the reveal shades the pane.
    float recess = mix(0.55, 1.0, smoothstep(0.0, 0.12, min(edge.x, edge.y)));
    // Less so on cloth hanging back from the opening, which the room lights too.
    float clothRecess = mix(0.8, 1.0, smoothstep(0.0, 0.1, min(edge.x, edge.y)));

    // The view ray in the pane's frame: x along the wall, y up, z into the room.
    vec3 normal = normalize(dVertexNormalW);
    vec3 across = normalize(cross(vec3(0.0, 1.0, 0.0), normal));
    vec3 ray = -dViewDirW;
    vec3 r = vec3(dot(ray, across), ray.y, max(dot(ray, -normal), 0.05));

    // A shallow room behind each pane, found along the view ray (interior
    // mapping): a back wall and side walls at a mid tone, a darker floor,
    // and a paler ceiling, lit from the window and dimming with depth;
    // each room its own depth and tone.
    float depth = mix(2.4, 4.2, kitWindowHash(vec2(kitPaneKey * 23.0, 4.0)));
    vec3 o = vec3(m, 0.0);
    vec2 low = vec2(-0.9, -0.95);
    vec2 high = vec2(size.x + 0.9, size.y + 0.75);
    vec2 toWall = (mix(low, high, step(vec2(0.0), r.xy)) - o.xy) / r.xy;
    float tBack = depth / r.z;
    float t = min(min(toWall.x, toWall.y), tBack);
    vec3 hit = o + r * t;
    float tone = pane.z;
    vec3 wallTone = mix(vec3(0.46, 0.42, 0.35), vec3(0.66, 0.64, 0.58), tone);
    vec3 room = t == tBack ? wallTone
        : t == toWall.y ? (r.y < 0.0 ? vec3(0.2, 0.15, 0.11) : wallTone * 1.15)
        : wallTone * 0.8;
    room *= mix(1.0, 0.4, clamp(hit.z / depth, 0.0, 1.0));
    vec3 behind = room * 0.65;

    // What hangs 12 cm behind the glass.
    vec2 q = m + r.xy / r.z * 0.12;
    vec2 qPixel = fwidth(q);
    float houseChoice = kitWindowHash(vec2(kitPaneSeed * 71.0, 5.0));
    float ownChoice = kitWindowHash(vec2(kitPaneKey * 43.0, 9.0));
    float choice = kitWindowHash(vec2(kitPaneKey * 29.0, 11.0)) < 0.6 ? houseChoice : ownChoice;
    float shade = kitWindowHash(vec2(kitPaneKey * 61.0, 15.0));
    vec3 fabric = vec3(0.0);
    float cover = 0.0;
    // How much of a lit room's light comes through the cloth.
    float through = 0.0;
    if (choice < 0.2) {
        // Nothing: the room shows.
    } else if (choice < 0.47) {
        // A net curtain across the whole pane: pale, thin, softly folded.
        float folds = kitFolds(q.x, 0.075, qPixel.x, kitPaneKey);
        fabric = mix(vec3(0.78, 0.77, 0.72), vec3(0.82, 0.8, 0.76), shade) * (0.84 + 0.16 * folds);
        cover = 0.62 + 0.18 * folds;
        through = 0.9;
        // Its weighted hem, a little denser.
        cover = mix(cover, 0.9, 1.0 - smoothstep(0.03 - qPixel.y, 0.03 + qPixel.y, q.y - 0.04));
    } else if (choice < 0.74) {
        // A roller blind, drawn down part of the way, with a darker bar at
        // its foot.
        float drawn = mix(0.2, 0.7, kitWindowHash(vec2(kitPaneKey * 17.0, 13.0)));
        float foot = size.y * (1.0 - drawn);
        cover = smoothstep(foot - qPixel.y, foot + qPixel.y, q.y);
        through = 0.55;
        fabric = shade < 0.5 ? vec3(0.66, 0.6, 0.48) : vec3(0.76, 0.74, 0.68);
        fabric *= 0.96 + 0.04 * kitFolds(q.y, 0.05, qPixel.y, kitPaneKey);
        float bar = kitWindowLine(abs(q.y - foot - 0.012), 0.012, qPixel.y, 0.0);
        fabric = mix(fabric, fabric * 0.45, bar);
    } else {
        // Curtains drawn back to the sides.
        float left = mix(0.15, 0.25, kitWindowHash(vec2(kitPaneKey * 7.0, 17.0))) * size.x;
        float right = mix(0.15, 0.25, kitWindowHash(vec2(kitPaneKey * 11.0, 19.0))) * size.x;
        cover = 1.0 - smoothstep(left - qPixel.x, left + qPixel.x, q.x);
        cover = max(cover, smoothstep(size.x - right - qPixel.x, size.x - right + qPixel.x, q.x));
        float folds = kitFolds(q.x, 0.09, qPixel.x, kitPaneKey + 0.37);
        vec3 cloth = shade < 0.3 ? vec3(0.78, 0.74, 0.64)
            : shade < 0.55 ? vec3(0.66, 0.7, 0.62)
            : shade < 0.8 ? vec3(0.76, 0.64, 0.6)
            : vec3(0.64, 0.68, 0.72);
        fabric = cloth * (0.7 + 0.3 * folds);
        cover *= 0.97;
        through = 0.3;
    }
    kitRoomLight = mix(room, fabric * through, cover) * (1.0 - kitBar)
        * mix(0.65, 1.0, kitWindowHash(vec2(kitPaneKey * 53.0, 21.0)));
    // Cloth just behind the glass takes about 0.6 of the wall's light.
    float shading = mix(recess, clothRecess, cover);
    behind = mix(behind, fabric * 0.6, cover);
    dAlbedo = mix(behind * shading, kitBars * recess, kitBar);
}
`;

const WINDOW_EMISSION = `
uniform vec3 kitRoomGlow;
void getEmission() {
    dEmission = kitRoomGlow * step(0.5, vUv1.y) * kitRoomLight;
}
`;

const WINDOW_NORMAL = `
void getNormal() {
    vec3 n = normalize(dVertexNormalW);
    vec3 across = normalize(cross(vec3(0.0, 1.0, 0.0), n));
    // Each pane leans a hair its own way, so neighbours catch the valley
    // differently; the bars stay true.
    vec2 lean = (vec2(kitWindowHash(vec2(kitPaneKey * 91.0, 1.0)), kitWindowHash(vec2(kitPaneKey * 37.0, 2.0))) - 0.5) * 0.05;
    dNormalW = normalize(n + (across * lean.x + vec3(0.0, lean.y, 0.0)) * (1.0 - kitBar));
}
`;

// The engine's Schlick term (PlayCanvas 2.20 `fresnelSchlickPS`) rises
// at grazing angles only to the specularity itself, so a dielectric's 4%
// never grows. Glass does: toward its gloss squared as the view grazes it,
// as the engine's own clear coat does. Re-verify on any engine upgrade.
export const GLASS_FRESNEL = `
float pow5(float x) {
    float x2 = x * x;
    return x2 * x2 * x;
}
vec3 getFresnel(float cosTheta, float gloss, vec3 specularity) {
    float fresnel = pow5(1.0 - saturate(cosTheta));
    return specularity + (max(vec3(gloss * gloss), specularity) - specularity) * fresnel;
}
float getFresnelCC(float cosTheta) {
    float fresnel = pow5(1.0 - saturate(cosTheta));
    return 0.04 + (1.0 - 0.04) * fresnel;
}
`;

const WINDOW_GLOSS = `
void getGlossiness() {
    dGlossiness = mix(0.96, 0.45, kitBar) + 0.0000001;
}
`;

// A flat stand-in for each scan: its mean colour (a quarter, as packed) and
// a level surface at its mean roughness. Albedo is sRGB, as the scans are;
// the surface (normal and roughness) stays linear.
function createFlatScans(device: pc.GraphicsDevice) {
  const flat = (name: string, format: number, r: number, g: number, b: number) =>
    new pc.Texture(device, {
      name,
      width: 1,
      height: 1,
      format,
      levels: [new Uint8Array([r, g, b, 255])],
      mipmaps: false,
    });
  return {
    albedo: flat("course-kit-flat-albedo", pc.PIXELFORMAT_SRGBA8, 137, 137, 137),
    surface: flat("course-kit-flat-surface", pc.PIXELFORMAT_RGBA8, 128, 128, 190),
  };
}

/**
 * The kit's mineral finishes (stucco, tar, concrete, timber, cloth, the
 * dial, soil), with a way to bind the scans they sample; until then, and
 * for any scan that fails, the flat stand-ins.
 */
function createMineralMaterial(flats: ReturnType<typeof createFlatScans>, name: string) {
  const mineral = new pc.StandardMaterial();
  mineral.name = name;
  mineral.diffuseVertexColor = true;
  mineral.aoVertexColor = true;
  mineral.aoVertexColorChannel = "a";
  mineral.useMetalness = true;
  mineral.metalness = 0;
  mineral.gloss = 0.15;
  (mineral as pc.StandardMaterial & { forceUv1: boolean }).forceUv1 = true;
  // The normal map's UVs give the shader UV0 and a tangent frame from them.
  mineral.normalMap = flats.surface;
  mineral.shaderChunks.version = "2.20";
  mineral.shaderChunks.glsl.set("diffusePS", MINERAL_ALBEDO);
  mineral.shaderChunks.glsl.set("normalMapPS", MINERAL_NORMAL);
  mineral.shaderChunks.glsl.set("glossPS", MINERAL_GLOSS);
  mineral.shaderChunks.glsl.set("metalnessPS", MINERAL_METALNESS);
  mineral.setParameter("kitScanScale", [1 / PLASTER.metres, 1 / GRIT.metres, 1 / CONCRETE.metres, 1 / WOOD.metres]);
  mineral.setParameter("kitScanNormal", [PLASTER.normal, GRIT.normal, CONCRETE.normal, WOOD.normal]);
  mineral.setParameter("kitScanRoughness", [PLASTER.roughness, GRIT.roughness, CONCRETE.roughness, WOOD.roughness]);
  mineral.setParameter("kitTar", KIT_TAR);
  const bindScans = (scans: Partial<CourseKitScans> | null) => {
    mineral.setParameter("kitPlasterAlbedo", scans?.plaster?.albedo ?? flats.albedo);
    mineral.setParameter("kitPlasterSurface", scans?.plaster?.surface ?? flats.surface);
    mineral.setParameter("kitGritAlbedo", scans?.asphalt?.albedo ?? flats.albedo);
    mineral.setParameter("kitGritSurface", scans?.asphalt?.surface ?? flats.surface);
    mineral.setParameter("kitConcreteAlbedo", scans?.smoothConcrete?.albedo ?? flats.albedo);
    mineral.setParameter("kitConcreteSurface", scans?.smoothConcrete?.surface ?? flats.surface);
    mineral.setParameter("kitWoodAlbedo", scans?.wood?.albedo ?? flats.albedo);
    mineral.setParameter("kitWoodSurface", scans?.wood?.surface ?? flats.surface);
    mineral.setParameter("kitSoilAlbedo", scans?.soil?.albedo ?? flats.albedo);
    mineral.setParameter("kitSoilSurface", scans?.soil?.surface ?? flats.surface);
  };
  bindScans(null);
  mineral.update();
  return { bindScans, mineral };
}

/**
 * The kit's coated parts: each vertex's colour, its alpha the finish's gloss;
 * with `lamps` (a course lit at dusk), the glow of its parts marked lit.
 */
function createCoatMaterial(name: string, lamps = false) {
  const coat = new pc.StandardMaterial();
  coat.name = name;
  coat.diffuseVertexColor = true;
  coat.useMetalness = true;
  coat.metalness = 0;
  coat.gloss = 0.4;
  coat.shaderChunks.version = "2.20";
  (coat as pc.StandardMaterial & { forceUv1: boolean }).forceUv1 = true;
  coat.shaderChunks.glsl.set("glossPS", COAT_GLOSS);
  coat.shaderChunks.glsl.set("metalnessPS", COAT_METALNESS);
  if (lamps) {
    coat.shaderChunks.glsl.set("emissivePS", COAT_EMISSION);
    coat.setParameter("kitLampGlow", [0, 0, 0]);
  }
  coat.update();
  return coat;
}

/**
 * The kit's three materials, and the plain one its shadow stand-in casts
 * with. They sample the scans once `useScans` gives them; until then (or
 * for any scan that fails) a flat grey stands in. With `lamps` (a course
 * whose lamps are on at its hour), its coat and windows can glow
 * (`lightLamps`); without, their shaders are the day's alone. The caller
 * destroys them.
 */
export function createCourseKitMaterials(
  device: pc.GraphicsDevice,
  lamps = false,
) {
  const flats = createFlatScans(device);
  const { bindScans, mineral } = createMineralMaterial(flats, "course-kit-mineral");
  const coat = createCoatMaterial("course-kit-coat", lamps);

  const window = new pc.StandardMaterial();
  window.name = "course-kit-window";
  window.diffuseVertexColor = true;
  window.useMetalness = true;
  window.metalness = 0;
  window.gloss = 0.96;
  (window as pc.StandardMaterial & { forceUv1: boolean }).forceUv1 = true;
  window.normalMap = flats.surface;
  window.shaderChunks.version = "2.20";
  window.shaderChunks.glsl.set("diffusePS", WINDOW_ALBEDO);
  window.shaderChunks.glsl.set("normalMapPS", WINDOW_NORMAL);
  window.shaderChunks.glsl.set("glossPS", WINDOW_GLOSS);
  window.shaderChunks.glsl.set("fresnelSchlickPS", GLASS_FRESNEL);
  window.setParameter("kitBars", KIT_STEEL);
  if (lamps) {
    window.shaderChunks.glsl.set("emissivePS", WINDOW_EMISSION);
    window.setParameter("kitRoomGlow", [0, 0, 0]);
  }
  window.update();

  // The stand-in only casts: it is never drawn in the main view.
  const shadow = new pc.StandardMaterial();
  shadow.name = "course-kit-shadow";
  shadow.update();

  return {
    coat,
    mineral,
    shadow,
    window,
    /** Switches the mineral finishes to the scans given; the rest stay flat. */
    useScans(scans: Partial<CourseKitScans>) {
      bindScans(scans);
      mineral.update();
    },
    /**
     * Lights the lamps at the habitat's hour (getVillageLampLevels): the
     * glow of coat marked fully lit, and of a lit room; nothing by day.
     */
    lightLamps({ glass, room }: { glass: readonly number[]; room: readonly number[] }) {
      coat.setParameter("kitLampGlow", [...glass]);
      window.setParameter("kitRoomGlow", [...room]);
    },
    destroy() {
      [coat, mineral, shadow, window].forEach((material) => material.destroy());
      flats.albedo.destroy();
      flats.surface.destroy();
    },
  };
}

export type CourseKitMaterials = ReturnType<typeof createCourseKitMaterials>;

/**
 * Indoor copies of the kit's mineral and coat, for models standing in a
 * house's rooms: lit by the interior's environment (`atlas`, stored as the
 * habitat's is, brightened by the race's `adaptation`) and, through their
 * mesh instances' indoor mask, only by lights that reach indoors (its
 * household lamps), never the sun. A model's baked shading (the mineral's
 * vertex alpha, the coat's darkened colour) still multiplies the room's
 * ambient light, as outdoors it does the sky's. The caller destroys them.
 */
export function createCourseKitIndoorMaterials(
  device: pc.GraphicsDevice,
  { adaptation, atlas }: { adaptation: number; atlas: pc.Texture },
) {
  const flats = createFlatScans(device);
  const { bindScans, mineral } = createMineralMaterial(flats, "course-kit-mineral-indoors");
  const coat = createCoatMaterial("course-kit-coat-indoors");
  applyAdaptedEnvironmentAtlas(mineral, atlas, adaptation);
  applyAdaptedEnvironmentAtlas(coat, atlas, adaptation);
  return {
    coat,
    mineral,
    /** Switches the mineral finishes to the scans given; the rest stay flat. */
    useScans(scans: Partial<CourseKitScans>) {
      bindScans(scans);
      mineral.update();
    },
    destroy() {
      [coat, mineral].forEach((material) => material.destroy());
      flats.albedo.destroy();
      flats.surface.destroy();
    },
  };
}

export type CourseKitIndoorMaterials = ReturnType<typeof createCourseKitIndoorMaterials>;

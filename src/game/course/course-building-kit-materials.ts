import * as pc from "playcanvas";

import {
  KIT_STEEL,
  KIT_TAR,
  KIT_TAR_BAND,
  KIT_TILE,
} from "./course-building-kit-geometry";

// The Old Valley kit's materials (course-building-kit-geometry.ts describes the
// vertex data each reads). Surfaces draw their own detail from a few
// vertex attributes: the tar band, its scuffs, stucco repairs, the joints
// between houses, the roof tiles' joints and tones, and each window's
// frame and bars. Lines are filtered by their screen-space footprint on
// continuous coordinates, and fade to their mean where they would shrink
// below a pixel, so they neither crawl nor alias.

/** Scans the kit samples, as course-surface-materials.ts uploads them. */
export type CourseKitScans = Record<
  "plaster" | "asphalt" | "smoothConcrete",
  { albedo: pc.Texture; surface: pc.Texture }
>;

// Each scan's size on the surface, how strongly its relief shows, and its
// packed roughness's mean (docs/visual-identity.md, "Surface Scans"). The
// plaster is ambientCG's Plaster001 (CC0), its 1K set halved to 512 px and
// packed like the others.
const PLASTER = { metres: 1.5, normal: 0.55, roughness: 0.79 };
const GRIT = { metres: 0.55, normal: 0.6, roughness: 0.612 };
const CONCRETE = { metres: 1, normal: 0.5, roughness: 0.627 };

/** A number as a GLSL float literal. */
const float = (value: number) => (Number.isInteger(value) ? `${value}.0` : `${value}`);

// Finishes by code (KIT_MINERAL_CODE): 0 front stucco, 1 other stucco,
// 2 tar tiles, 3 plain tar, 4 concrete.
const MINERAL_ALBEDO = `
uniform sampler2D kitPlasterAlbedo;
uniform sampler2D kitPlasterSurface;
uniform sampler2D kitGritAlbedo;
uniform sampler2D kitGritSurface;
uniform sampler2D kitConcreteAlbedo;
uniform sampler2D kitConcreteSurface;
// Repeats per metre of the plaster, the tar's grit, and the concrete.
uniform vec3 kitScanScale;
// Each scan's relief strength and mean roughness.
uniform vec3 kitScanNormal;
uniform vec3 kitScanRoughness;
// The tar's linear colour.
uniform vec3 kitTar;
float kitCode;
float kitSeed;
vec4 kitSurface;
float kitRelief;
float kitRoughnessMean;
float kitGloss;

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
vec3 kitVertexColor() {
    #ifdef STD_DIFFUSE_VERTEX
    return vVertexColor.rgb;
    #else
    return vec3(1.0);
    #endif
}

void getAlbedo() {
    kitCode = floor(vUv1.x + 0.0005);
    // Interpolation leaves the seed a hair off constant across a face, and
    // a hash would magnify that pixel to pixel: round it first.
    kitSeed = floor((vUv1.x - kitCode) * 4096.0 + 0.5) / 4096.0;
    vec2 uv = vUv0;
    vec3 tint = kitVertexColor();
    vec2 pixel = fwidth(uv);
    if (kitCode < 1.5) {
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
        if (kitCode < 0.5) {
            // Scuffs on the front, long, broken, and near level about
            // 0.3 m up, where handcart hubs and pedals catch it.
            float scuff = 0.0;
            for (int k = 0; k < 3; k++) {
                float fk = float(k);
                float centreV = 0.22 + fk * 0.055 + (kitHash(vec2(fk, kitSeed * 97.0)) - 0.5) * 0.03
                    + sin(uv.x * (0.31 + fk * 0.11) + kitSeed * 20.0) * 0.006;
                float width = 0.0035 + kitHash(vec2(fk + 3.0, kitSeed * 53.0)) * 0.004;
                float run = smoothstep(0.52, 0.62, kitNoise(vec2(uv.x * (1.3 + fk * 0.4) + fk * 17.0 + kitSeed * 31.0, fk)));
                float grain = 0.6 + 0.4 * kitNoise(vec2(uv.x * 24.0, fk * 5.0 + uv.y * 60.0));
                scuff = max(scuff, kitLine(abs(uv.y - centreV), width, pixel.y, 0.25 * width / 0.01) * run * grain);
            }
            // Clear of the wall's edges, where downpipes stand.
            scuff *= smoothstep(0.12, 0.35, uv.x);
            tar = mix(tar, tint * 0.72, scuff * 0.75);
        }
        dAlbedo = mix(wall, tar, band);
        kitGloss = mix(kitGloss, 0.22, band);
    } else if (kitCode < 3.5) {
        // Tar: matte, over the asphalt scan's grit at a fine scale.
        vec2 at = uv * kitScanScale.y;
        vec3 ratio = texture2D(kitGritAlbedo, at).rgb * 4.0;
        kitSurface = texture2D(kitGritSurface, at);
        float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
        vec3 tar = tint * mix(1.0, brightness, 0.55);
        kitRelief = kitScanNormal.y;
        kitRoughnessMean = kitScanRoughness.y;
        kitGloss = 0.16;
        if (kitCode < 2.5) {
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
        }
        dAlbedo = tar;
    } else {
        // Concrete: the kerb's colour and scan.
        vec2 at = uv * kitScanScale.z;
        vec3 ratio = texture2D(kitConcreteAlbedo, at).rgb * 4.0;
        kitSurface = texture2D(kitConcreteSurface, at);
        float brightness = dot(ratio, vec3(0.2126, 0.7152, 0.0722));
        dAlbedo = tint * mix(1.0, brightness, 0.8);
        kitRelief = kitScanNormal.z;
        kitRoughnessMean = kitScanRoughness.z;
        kitGloss = 0.16;
    }
}
`;

// The scans' relief, tilted in the frame of the surface's metres; stucco
// samples its scan with v flipped, so its relief's v flips too.
const MINERAL_NORMAL = `
void getNormal() {
    vec2 slope = (kitSurface.rg * 2.0 - 1.0) * kitRelief;
    if (kitCode < 1.5) slope.y = -slope.y;
    dNormalW = normalize(dTBN * vec3(slope, 1.0));
}
`;

// Each finish keeps its gloss on average; the scan only varies it.
const MINERAL_GLOSS = `
void getGlossiness() {
    float relative = (1.0 - kitSurface.b) / max(1.0 - kitRoughnessMean, 0.05);
    dGlossiness = clamp(kitGloss * relative, 0.0, 1.0) + 0.0000001;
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
// and height in metres and a tone of its own; UV1's x is its house's seed.
const WINDOW_ALBEDO = `
uniform vec3 kitBars;
float kitBar;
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
    if (choice < 0.2) {
        // Nothing: the room shows.
    } else if (choice < 0.47) {
        // A net curtain across the whole pane: pale, thin, softly folded.
        float folds = kitFolds(q.x, 0.075, qPixel.x, kitPaneKey);
        fabric = mix(vec3(0.78, 0.77, 0.72), vec3(0.82, 0.8, 0.76), shade) * (0.84 + 0.16 * folds);
        cover = 0.62 + 0.18 * folds;
        // Its weighted hem, a little denser.
        cover = mix(cover, 0.9, 1.0 - smoothstep(0.03 - qPixel.y, 0.03 + qPixel.y, q.y - 0.04));
    } else if (choice < 0.74) {
        // A roller blind, drawn down part of the way, with a darker bar at
        // its foot.
        float drawn = mix(0.2, 0.7, kitWindowHash(vec2(kitPaneKey * 17.0, 13.0)));
        float foot = size.y * (1.0 - drawn);
        cover = smoothstep(foot - qPixel.y, foot + qPixel.y, q.y);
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
    }
    // Cloth just behind the glass takes about 0.6 of the wall's light.
    float shading = mix(recess, clothRecess, cover);
    behind = mix(behind, fabric * 0.6, cover);
    dAlbedo = mix(behind * shading, kitBars * recess, kitBar);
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
const WINDOW_FRESNEL = `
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

/**
 * The kit's three materials, and the plain one its shadow stand-in casts
 * with. They sample the scans once `useScans` gives them; until then a
 * flat grey stands in. The caller destroys them.
 */
export function createCourseKitMaterials(
  device: pc.GraphicsDevice,
) {
  // A flat stand-in for each scan: its mean colour (a quarter, as packed)
  // and a level surface at its mean roughness.
  // Albedo is sRGB, as the scans are; the surface (normal and roughness)
  // stays linear.
  const flat = (name: string, format: number, r: number, g: number, b: number) =>
    new pc.Texture(device, {
      name,
      width: 1,
      height: 1,
      format,
      levels: [new Uint8Array([r, g, b, 255])],
      mipmaps: false,
    });
  const flatAlbedo = flat("course-kit-flat-albedo", pc.PIXELFORMAT_SRGBA8, 137, 137, 137);
  const flatSurface = flat("course-kit-flat-surface", pc.PIXELFORMAT_RGBA8, 128, 128, 190);

  const mineral = new pc.StandardMaterial();
  mineral.name = "course-kit-mineral";
  mineral.diffuseVertexColor = true;
  mineral.aoVertexColor = true;
  mineral.aoVertexColorChannel = "a";
  mineral.useMetalness = true;
  mineral.metalness = 0;
  mineral.gloss = 0.15;
  (mineral as pc.StandardMaterial & { forceUv1: boolean }).forceUv1 = true;
  // The normal map's UVs give the shader UV0 and a tangent frame from them.
  mineral.normalMap = flatSurface;
  mineral.shaderChunks.version = "2.20";
  mineral.shaderChunks.glsl.set("diffusePS", MINERAL_ALBEDO);
  mineral.shaderChunks.glsl.set("normalMapPS", MINERAL_NORMAL);
  mineral.shaderChunks.glsl.set("glossPS", MINERAL_GLOSS);
  mineral.setParameter("kitScanScale", [1 / PLASTER.metres, 1 / GRIT.metres, 1 / CONCRETE.metres]);
  mineral.setParameter("kitScanNormal", [PLASTER.normal, GRIT.normal, CONCRETE.normal]);
  mineral.setParameter("kitScanRoughness", [PLASTER.roughness, GRIT.roughness, CONCRETE.roughness]);
  mineral.setParameter("kitTar", KIT_TAR);
  const bindScans = (scans: CourseKitScans | null) => {
    mineral.setParameter("kitPlasterAlbedo", scans?.plaster.albedo ?? flatAlbedo);
    mineral.setParameter("kitPlasterSurface", scans?.plaster.surface ?? flatSurface);
    mineral.setParameter("kitGritAlbedo", scans?.asphalt.albedo ?? flatAlbedo);
    mineral.setParameter("kitGritSurface", scans?.asphalt.surface ?? flatSurface);
    mineral.setParameter("kitConcreteAlbedo", scans?.smoothConcrete.albedo ?? flatAlbedo);
    mineral.setParameter("kitConcreteSurface", scans?.smoothConcrete.surface ?? flatSurface);
  };
  bindScans(null);
  mineral.update();

  const coat = new pc.StandardMaterial();
  coat.name = "course-kit-coat";
  coat.diffuseVertexColor = true;
  coat.useMetalness = true;
  coat.metalness = 0;
  coat.gloss = 0.4;
  coat.shaderChunks.version = "2.20";
  coat.shaderChunks.glsl.set("glossPS", COAT_GLOSS);
  coat.update();

  const window = new pc.StandardMaterial();
  window.name = "course-kit-window";
  window.diffuseVertexColor = true;
  window.useMetalness = true;
  window.metalness = 0;
  window.gloss = 0.96;
  (window as pc.StandardMaterial & { forceUv1: boolean }).forceUv1 = true;
  window.normalMap = flatSurface;
  window.shaderChunks.version = "2.20";
  window.shaderChunks.glsl.set("diffusePS", WINDOW_ALBEDO);
  window.shaderChunks.glsl.set("normalMapPS", WINDOW_NORMAL);
  window.shaderChunks.glsl.set("glossPS", WINDOW_GLOSS);
  window.shaderChunks.glsl.set("fresnelSchlickPS", WINDOW_FRESNEL);
  window.setParameter("kitBars", KIT_STEEL);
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
    /** Switches the mineral finishes to their scans. */
    useScans(scans: CourseKitScans) {
      bindScans(scans);
      mineral.update();
    },
    destroy() {
      [coat, mineral, shadow, window].forEach((material) => material.destroy());
      flatAlbedo.destroy();
      flatSurface.destroy();
    },
  };
}

export type CourseKitMaterials = ReturnType<typeof createCourseKitMaterials>;

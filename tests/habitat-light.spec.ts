import { expect, test } from "@playwright/test";

import {
  FALLS_VIEW_PARK_DOCUMENT,
  LONGERON_CROSSING_DOCUMENT,
  ROUGH_COURSE_DOCUMENT,
} from "../src/game/course/course-document";
import { courseLampLux } from "../src/game/course/course-lamps";
import { getHabitatLight } from "../src/game/enclosure/habitat-light";
import { getEnclosureFrame } from "../src/game/enclosure/island-three";
import {
  createDirectionalEnvironmentAtlasPixels,
  createEnvironmentAtlasPixels,
  ENVIRONMENT_ATLAS_SIZE,
} from "../src/game/render/habitat-environment-atlas";

// Falls View Park's placement in a low evening sun.
const sunlit = { ...FALLS_VIEW_PARK_DOCUMENT.enclosure, mirrorAngle: 80 };
// The far half of the valley, beyond the mirror's band.
const shaded = {
  ...sunlit,
  placement: { ...sunlit.placement, axial: -8_000 },
};
const down = { x: 0, y: -1, z: 0 };

function luminance({ b, g, r }: { b: number; g: number; r: number }) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Linear red of an RGBP-encoded atlas texel. */
function atlasRed(pixels: Uint8Array, column: number, row: number) {
  const index = (row * ENVIRONMENT_ATLAS_SIZE + column) * 4;
  const scale = 8 - (pixels[index + 3]! / 255) * 7;
  return ((pixels[index]! / 255) * scale) ** 2;
}

test("lights a course from the enclosure around it", () => {
  const light = getHabitatLight(sunlit);
  const sun = getEnclosureFrame(sunlit).sunDirection();
  // As high above the opposite horizon.
  const awayFromSun = { x: -sun.x, y: sun.y, z: -sun.z };

  // The haze glows toward the sun's image, low over the anti-sun cap.
  expect(luminance(light.radiance(sun))).toBeGreaterThan(
    2 * luminance(light.radiance(awayFromSun)),
  );
  expect(light.sunGlow).toBeGreaterThan(0);
  // The fill light is the habitat's own: far dimmer than the sunlight.
  expect(luminance(light.fill)).toBeGreaterThan(0.05);
  expect(luminance(light.fill)).toBeLessThan(0.3);
});

test("dims the floor and the haze glow outside the mirror's band", () => {
  const lit = getHabitatLight(sunlit);
  const dark = getHabitatLight(shaded);

  expect(luminance(dark.radiance(down))).toBeLessThan(
    0.5 * luminance(lit.radiance(down)),
  );
  expect(dark.sunGlow).toBe(0);
});

test("darkens toward night as the mirror opens, adapting and lighting lamps at dusk", () => {
  const at = (mirrorAngle: number) => ({ ...sunlit, mirrorAngle });
  expect(getEnclosureFrame(at(45)).daylight()).toBeCloseTo(1, 1);
  expect(getEnclosureFrame(at(90)).daylight()).toBeCloseTo(0, 6);

  const day = getHabitatLight(at(70));
  expect(day).toMatchObject({ adaptation: 1, lampsOn: 0, lightLevel: 1 });
  const dusk = getHabitatLight(at(89.5));
  expect(dusk.airGlow).toBeLessThan(day.airGlow / 20);
  expect(dusk.adaptation).toBeGreaterThan(4);
  expect(dusk.lampsOn).toBe(1);
  expect(dusk.lightLevel).toBeLessThan(0.05);

  // Falls View Park's floodlights light its track like a lit circuit, and
  // eyes adjust to them rather than to the dim valley.
  const trackLux = courseLampLux(FALLS_VIEW_PARK_DOCUMENT);
  expect(trackLux).toBeGreaterThan(300);
  expect(trackLux).toBeLessThan(3000);
  const floodlit = getHabitatLight(FALLS_VIEW_PARK_DOCUMENT.enclosure, trackLux);
  expect(floodlit.adaptation).toBeLessThan(dusk.adaptation);

  // The Starter Course's afternoon keeps its accepted haze, unadapted.
  const starter = getHabitatLight(ROUGH_COURSE_DOCUMENT.enclosure);
  expect(starter.airGlow).toBeCloseTo(0.4, 2);
  expect(starter).toMatchObject({ adaptation: 1, lampsOn: 0 });
});

/** Cosine-weighted mean light arriving from below the horizon. */
function lightFromBelow(light: ReturnType<typeof getHabitatLight>) {
  const sum = { b: 0, g: 0, r: 0 };
  let total = 0;
  for (let i = 0; i < 16; i += 1) {
    const elevation = -((i + 0.5) / 16) * (Math.PI / 2);
    const weight = Math.cos(elevation);
    for (let j = 0; j < 32; j += 1) {
      const azimuth = ((j + 0.5) / 32) * Math.PI * 2;
      const color = light.radiance({
        x: Math.cos(elevation) * Math.sin(azimuth),
        y: Math.sin(elevation),
        z: Math.cos(elevation) * Math.cos(azimuth),
      });
      sum.b += color.b * weight;
      sum.g += color.g * weight;
      sum.r += color.r * weight;
      total += weight;
    }
  }
  return { b: sum.b / total, g: sum.g / total, r: sum.r / total };
}

test("a village's ground lights its walls from below near neutral; a park's lawn does not", () => {
  const enclosure = LONGERON_CROSSING_DOCUMENT.enclosure;
  expect(enclosure.clearing?.setting).toBe("village");
  const park = { ...enclosure, clearing: { footprint: enclosure.clearing!.footprint } };
  const village = lightFromBelow(getHabitatLight(enclosure));
  const lawn = lightFromBelow(getHabitatLight(park));
  // Sunlight is warm in itself (blue 0.857 of green): the ground below
  // should add little tint of its own to it.
  const { color } = getEnclosureFrame(enclosure).definition.sunlight;
  const sunTint = color.b / color.g;
  expect(village.b / village.g / sunTint).toBeGreaterThan(0.85);
  expect(lawn.b / lawn.g / sunTint).toBeLessThan(0.7);
  // The village's ground is paler than a lawn, so lights a wall more.
  expect(luminance(village)).toBeGreaterThan(luminance(lawn));

  // A park, named or not, is lit exactly as before the setting existed;
  // so is the habitat's own fill light above.
  for (const base of [FALLS_VIEW_PARK_DOCUMENT.enclosure, sunlit]) {
    const named = { ...base, clearing: { ...base.clearing!, setting: "park" as const } };
    expect(getHabitatLight(named).atlasPixels()).toEqual(getHabitatLight(base).atlasPixels());
  }
  // Fill comes from above, where a village's own ground never shows; its
  // orchard only swaps the horizon's belt of trees for lower, nearer rows.
  const fill = getHabitatLight(enclosure).fill;
  const parkFill = getHabitatLight(park).fill;
  for (const channel of ["r", "g", "b"] as const) {
    expect(Math.abs(fill[channel] / parkFill[channel] - 1)).toBeLessThan(0.01);
  }
});

test("only the ground inside a village's footprint is the village's, at every heading", () => {
  const blueness = ({ b, g }: { b: number; g: number }) => b / g;
  for (const heading of [-90, 0, 90, 180]) {
    const base = LONGERON_CROSSING_DOCUMENT.enclosure;
    const enclosure = { ...base, placement: { ...base.placement, heading } };
    const frame = getEnclosureFrame(enclosure);
    const { radius } = frame.definition;
    const light = getHabitatLight(enclosure);
    // The view from 1 m over the course's origin toward the floor under a
    // course point, as the habitat light traces it.
    const toward = (x: number, z: number) => {
      const p = { x, y: 0, z };
      const along = p.x * frame.sunward.x + p.z * frame.sunward.z;
      const across = p.x * frame.spinward.x + p.z * frame.spinward.z;
      const floor = frame.point(
        enclosure.placement.axial + along,
        enclosure.placement.azimuth + (Math.asin(across / radius) * 180) / Math.PI,
        radius,
      );
      const ray = { x: floor.x, y: floor.y - 1, z: floor.z };
      const length = Math.hypot(ray.x, ray.y, ray.z);
      return light.radiance({ x: ray.x / length, y: ray.y / length, z: ray.z / length });
    };
    // Either side of the footprint's edges (x -31.6 to 170, z -20 to 70),
    // all inside the clearing's lawn.
    const probes: Array<[[number, number], [number, number]]> = [
      [[160, 0], [185, 0]],
      [[-15, 0], [-40, 0]],
      [[0, 60], [0, 85]],
      [[0, -12], [0, -35]],
    ];
    for (const [inside, outside] of probes) {
      const at = `heading ${heading}, ${inside} / ${outside}`;
      expect(blueness(toward(...inside)), at).toBeGreaterThan(blueness(toward(...outside)) * 1.25);
    }
  }
});

test("builds the elevation-only atlas from directional light", () => {
  const colorAtElevation = (sine: number) => ({
    b: 0.2 + 0.2 * sine,
    g: 0.3 + 0.1 * sine,
    r: 0.4 - 0.1 * sine,
  });
  const expected = createEnvironmentAtlasPixels(colorAtElevation);
  const actual = createDirectionalEnvironmentAtlasPixels((direction) =>
    colorAtElevation(direction.y),
  );

  let largest = 0;
  for (let i = 0; i < expected.length; i += 1) {
    largest = Math.max(largest, Math.abs(expected[i]! - actual[i]!));
  }
  expect(largest).toBeLessThanOrEqual(2);
});

test("stores directional light where the engine looks it up", () => {
  // Light only from world +X. Atlas lookups mirror X, so world +X sits at
  // u = 0.25 and world -X at u = 0.75 in the 64×32 ambient block at
  // (128, 384), whose texels inset by a one-texel seam.
  const pixels = createDirectionalEnvironmentAtlasPixels((direction) => {
    const value = Math.max(direction.x, 0);
    return { b: value, g: value, r: value };
  });
  const row = 384 + 16;
  const column = (u: number) => Math.floor(128 + 1 + u * 62);

  expect(atlasRed(pixels, column(0.25), row)).toBeGreaterThan(0.5);
  expect(atlasRed(pixels, column(0.75), row)).toBeLessThan(0.05);
});

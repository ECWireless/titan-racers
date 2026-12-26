import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  createCourseInteriorAtlasPixels,
  createCourseInteriorTest,
  createCourseRoomRadiance,
  createCourseTunnelAtlasPixels,
  getCourseRoomAxis,
  ROOM_EYE_ADAPTATION,
  roomEyeGain,
  TUNNEL_EYE_ADAPTATION,
  tunnelEyeGain,
} from "../src/game/course/course-interior";
import { courseLampLux } from "../src/game/course/course-lamps";
import { getHabitatLight, VILLAGE_EYE_GAIN, villageEyeGain } from "../src/game/enclosure/habitat-light";
import {
  FALLS_VIEW_PARK_DOCUMENT,
  LONGERON_CROSSING_DOCUMENT,
  ROUGH_COURSE_DOCUMENT,
} from "../src/game/course/course-document";

test("finds a kart indoors only beneath the tunnel's roof", () => {
  const isIndoors = createCourseInteriorTest(FALLS_VIEW_PARK_DOCUMENT)!;
  const at = (x: number, y: number, z: number) => isIndoors({ x, y, z });

  // The grid, the junction chamber (beneath its chamfered strip too), and
  // the north leg.
  expect(at(30, 0.15, -45)).toBe(true);
  expect(at(80, 0.15, -44)).toBe(true);
  expect(at(77.5, 0.15, -41.5)).toBe(true);
  expect(at(81, 0.15, -20)).toBe(true);
  // Either side of each portal plane.
  expect(at(10.05, 0.15, -45)).toBe(true);
  expect(at(9.95, 0.15, -45)).toBe(false);
  expect(at(81, 0.15, -10.05)).toBe(true);
  expect(at(81, 0.15, -9.95)).toBe(false);
  // Out on the course, and up on the berm above the roof.
  expect(at(81, 0.15, 0)).toBe(false);
  expect(at(30, 4.7, -45)).toBe(false);

  // A course without a roof has no inside.
  expect(createCourseInteriorTest(ROUGH_COURSE_DOCUMENT)).toBeNull();
});

test("lights a house's rooms brighter and cooler toward its ends than its sides", () => {
  const axis = getCourseRoomAxis(LONGERON_CROSSING_DOCUMENT)!;
  // The row house runs east to west, its window and back doors at its ends.
  expect(Math.abs(axis.x)).toBeCloseTo(1, 6);
  expect(axis.z).toBeCloseTo(0, 6);
  const radiance = createCourseRoomRadiance(axis, 1, 1);
  const level = (color: { b: number; g: number; r: number }) => 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
  const warmth = (color: { b: number; r: number }) => color.r / color.b;
  const up = Math.sin((8 * Math.PI) / 180);
  const across = Math.cos((8 * Math.PI) / 180);
  for (const end of [1, -1]) {
    const toEnd = radiance({ x: end * axis.x * across, y: up, z: end * axis.z * across });
    const toSide = radiance({ x: -end * axis.z * across, y: up, z: end * axis.x * across });
    expect(level(toEnd)).toBeGreaterThan(3 * level(toSide));
    expect(warmth(toEnd)).toBeLessThan(warmth(toSide));
  }
  // Glossy surfaces mirror the view out as the window shows it, without the
  // eye's factor: far dimmer than the patch that lights matte surfaces, and
  // the room's own surfaces mirror as they are lit.
  const mirrored = createCourseRoomRadiance(axis, 1, 1, "mirrored");
  const endOn = { x: axis.x * across, y: up, z: axis.z * across };
  expect(level(mirrored(endOn))).toBeLessThan(level(radiance(endOn)) / 10);
  expect(mirrored({ x: 0, y: -1, z: 0 })).toEqual(radiance({ x: 0, y: -1, z: 0 }));
  // The floor gives back no more than the walls, and a tunnel course keeps
  // its tunnel's light.
  expect(level(radiance({ x: 0, y: -1, z: 0 }))).toBeLessThanOrEqual(level(radiance({ x: 0, y: 0.2, z: 1 })));
  expect(getCourseRoomAxis(FALLS_VIEW_PARK_DOCUMENT)).not.toBeNull();
  expect(createCourseInteriorAtlasPixels(FALLS_VIEW_PARK_DOCUMENT, 0.01, 50, 1)).toEqual(
    createCourseTunnelAtlasPixels(0.01, 50),
  );
  expect(createCourseInteriorAtlasPixels(LONGERON_CROSSING_DOCUMENT, 0.01, 1, 0)).not.toEqual(
    createCourseTunnelAtlasPixels(0.01, 1),
  );
});

test("takes a room's axis from its largest indoor roof, turned as it is", () => {
  const document = structuredClone(LONGERON_CROSSING_DOCUMENT);
  const ceiling = document.objects.find(({ id }) => id === "house-lining-ceiling")!;
  ceiling.transform.rotation = { x: 0, y: 90, z: 0 };
  const turned = getCourseRoomAxis(document)!;
  expect(turned.x).toBeCloseTo(0, 6);
  expect(Math.abs(turned.z)).toBeCloseTo(1, 6);
  ceiling.transform.rotation = { x: 0, y: 30, z: 0 };
  const thirty = getCourseRoomAxis(document)!;
  expect(Math.abs(thirty.x)).toBeCloseTo(Math.cos(Math.PI / 6), 6);
  expect(Math.abs(thirty.z)).toBeCloseTo(0.5, 6);
  expect(getCourseRoomAxis(ROUGH_COURSE_DOCUMENT)).toBeNull();
});

test("draws a tunnel's light exactly as before", () => {
  // Hashes of the tunnel atlas's pixels taken from the code before rooms.
  const hash = (pixels: Uint8Array) => createHash("sha256").update(pixels).digest("hex");
  expect(hash(createCourseTunnelAtlasPixels(0.01, 1))).toBe(
    "aa526c0ec9f83ffd768b2dc4c608390416205d9fe9fde9e0b18377087e6aad68",
  );
  expect(hash(createCourseTunnelAtlasPixels(0.00137, 3.2))).toBe(
    "00bd11c24e7d3ecf17dabf445a652bb72e6d7b9ec285d41b1947514bbdfa7b9b",
  );
});

test("brightens an interior for the eye by what the exposure has not already", () => {
  const adaptationAt = (document: typeof LONGERON_CROSSING_DOCUMENT, mirrorAngle: number) =>
    getHabitatLight({ ...document.enclosure!, mirrorAngle }, courseLampLux(document)).adaptation;
  const day = LONGERON_CROSSING_DOCUMENT.enclosure!.mirrorAngle;
  const dusk = FALLS_VIEW_PARK_DOCUMENT.enclosure!.mirrorAngle;
  // Each course at its own time of day is as it was before it could be
  // driven in to at the other's: the house its whole 220, the tunnel none.
  const villageDay = adaptationAt(LONGERON_CROSSING_DOCUMENT, day);
  const parkDusk = adaptationAt(FALLS_VIEW_PARK_DOCUMENT, dusk);
  expect(villageDay).toBe(1);
  expect(villageEyeGain(villageDay)).toBe(1);
  expect(roomEyeGain(villageDay)).toBe(ROOM_EYE_ADAPTATION);
  expect(tunnelEyeGain(parkDusk, 1)).toBe(1);
  // At the other's, what is left of it: on screen, the same brightness.
  const villageDusk = adaptationAt(LONGERON_CROSSING_DOCUMENT, dusk);
  expect(villageEyeGain(villageDusk)).toBeCloseTo(VILLAGE_EYE_GAIN, 9);
  expect(roomEyeGain(villageDusk) * villageDusk * VILLAGE_EYE_GAIN).toBeCloseTo(ROOM_EYE_ADAPTATION, 6);
  expect(tunnelEyeGain(adaptationAt(FALLS_VIEW_PARK_DOCUMENT, day), 0)).toBe(TUNNEL_EYE_ADAPTATION);
  expect(TUNNEL_EYE_ADAPTATION / parkDusk).toBeCloseTo(1, 1);
  // Never dimmer than real.
  expect(roomEyeGain(1e4)).toBe(1);
  expect(tunnelEyeGain(1e4, 0)).toBe(1);
});

test("a park's own dusk leaves its tunnel's light alone, whatever its checkpoints put its exposure at", () => {
  for (const [i] of FALLS_VIEW_PARK_DOCUMENT.checkpoints.entries()) {
    const document = { ...FALLS_VIEW_PARK_DOCUMENT, checkpoints: FALLS_VIEW_PARK_DOCUMENT.checkpoints.filter((_, at) => at !== i) };
    const { adaptation, lampsOn } = getHabitatLight(document.enclosure!, courseLampLux(document));
    // Two of them leave the exposure under the tunnel's own 48.
    if (i === 2 || i === 3) expect(adaptation).toBeLessThan(TUNNEL_EYE_ADAPTATION - 0.5);
    expect(tunnelEyeGain(adaptation, lampsOn)).toBe(1);
    expect(createCourseInteriorAtlasPixels(document, 0.01, adaptation, lampsOn)).toEqual(
      createCourseTunnelAtlasPixels(0.01, adaptation),
    );
  }
});

test("a village's own day is not brightened by anything standing in it", () => {
  // Its lamps are off by day, so not even a park's floodlights count toward its exposure.
  const { adaptation, lampsOn } = getHabitatLight(
    LONGERON_CROSSING_DOCUMENT.enclosure!,
    100 * courseLampLux(FALLS_VIEW_PARK_DOCUMENT),
  );
  expect([adaptation, lampsOn]).toEqual([1, 0]);
  expect(roomEyeGain(adaptation)).toBe(ROOM_EYE_ADAPTATION);
});

test("a room's daylight at its ends fades with the light outside", () => {
  const axis = getCourseRoomAxis(LONGERON_CROSSING_DOCUMENT)!;
  const endOn = { x: axis.x * Math.cos(0.14), y: Math.sin(0.14), z: axis.z * Math.cos(0.14) };
  for (const seen of ["lit", "mirrored"] as const) {
    // Stored brightened by the adaptation, which the finishes take off again.
    const day = createCourseRoomRadiance(axis, 1, 1, seen)(endOn).g;
    const dusk = createCourseRoomRadiance(axis, 1, 64, seen)(endOn).g / 64;
    expect(dusk).toBeCloseTo(day / 64, 6);
  }
});

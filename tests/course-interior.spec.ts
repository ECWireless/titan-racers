import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  createCourseInteriorAtlasPixels,
  createCourseInteriorTest,
  createCourseRoomRadiance,
  createCourseTunnelAtlasPixels,
  getCourseRoomAxis,
} from "../src/game/course/course-interior";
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
  expect(createCourseInteriorAtlasPixels(FALLS_VIEW_PARK_DOCUMENT, 0.01, 1)).toEqual(
    createCourseTunnelAtlasPixels(0.01, 1),
  );
  expect(createCourseInteriorAtlasPixels(LONGERON_CROSSING_DOCUMENT, 0.01, 1)).not.toEqual(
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

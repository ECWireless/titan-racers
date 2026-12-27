import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import {
  FALLS_VIEW_PARK_DOCUMENT,
  LONGERON_CROSSING_DOCUMENT,
  ROUGH_COURSE_DOCUMENT,
} from "../src/game/course/course-document";
import { COURSE_SITES, getOtherCourseSite, getValleyPlace } from "../src/game/enclosure/course-sites";
import { createDistantLights } from "../src/game/enclosure/distant-lights";
import { createTreeInstances } from "../src/game/enclosure/enclosure-structures";
import { waterEdge } from "../src/game/enclosure/habitat-land";
import { getEnclosureFrame } from "../src/game/enclosure/island-three";
import {
  createVillageHouses,
  getVillageByDay,
  growVillageGround,
  VILLAGE_PAINT_SIZE,
} from "../src/game/enclosure/village-from-afar";
import { finishParts } from "../src/game/runtime/keep-last";
import { getVillageLane } from "../src/game/enclosure/village-orchard";

const [park, village] = COURSE_SITES as [(typeof COURSE_SITES)[number], (typeof COURSE_SITES)[number]];

test("keeps each course's site as its seed places it", () => {
  const seeds = ["falls-view-park", "longeron-crossing"].map((courseId) =>
    JSON.parse(readFileSync(`src/game/course/${courseId}.v16.json`, "utf8")),
  );
  expect(COURSE_SITES).toEqual(seeds.map(({ courseId, enclosure }) => ({ courseId, enclosure })));
});

test("finds the other course of a valley, and none for a course alone in its own", () => {
  expect(getOtherCourseSite(FALLS_VIEW_PARK_DOCUMENT)?.courseId).toBe("longeron-crossing");
  expect(getOtherCourseSite(LONGERON_CROSSING_DOCUMENT)?.courseId).toBe("falls-view-park");
  // The Starter Course has its valley to itself.
  expect(getOtherCourseSite(ROUGH_COURSE_DOCUMENT)).toBeNull();
  // A course moved far off its own site never finds that site as another's.
  const moved = {
    courseId: park.courseId,
    enclosure: { ...park.enclosure, placement: { ...park.enclosure.placement, azimuth: 98 } },
  };
  expect(getOtherCourseSite(moved)?.courseId).toBe("longeron-crossing");
  expect(getOtherCourseSite({ ...moved, courseId: "a-copy" })?.courseId).toBe("falls-view-park");
  // Nor does a course find one whose flat ground would meet its own.
  const near = {
    courseId: "a-copy",
    enclosure: {
      ...park.enclosure,
      placement: { ...village.enclosure.placement, axial: 12_900 },
    },
  };
  expect(getOtherCourseSite(near)).toBeNull();
});

test("places a site in its valley, either side of the turn's seam", () => {
  const at = (azimuth: number) =>
    getValleyPlace({ ...park.enclosure, placement: { ...park.enclosure.placement, azimuth } });
  const radius = getEnclosureFrame(park.enclosure).definition.radius;
  expect(getValleyPlace(village.enclosure)).toEqual({
    across: expect.closeTo((15.8 * Math.PI * radius) / 180, 6),
    axial: 12_200,
    valley: 1,
  });
  // 355° and 5° are the same valley, 10° apart across its centre line.
  expect(at(355).valley).toBe(0);
  expect(at(5).valley).toBe(0);
  expect(at(5).across - at(355).across).toBeCloseTo((10 * Math.PI * radius) / 180, 6);
});

test("plants the other park's ring of trees, after the course's own trees", () => {
  const own = getValleyPlace(village.enclosure);
  const other = getValleyPlace(park.enclosure);
  const { radius, valleyCount } = getEnclosureFrame(village.enclosure).definition;
  const halfWidth = (360 / valleyCount / 4) * (Math.PI / 180) * radius;
  const lane = getVillageLane(village.enclosure);
  const alone = createTreeInstances(own, 2, halfWidth, lane);
  const seeing = createTreeInstances(own, 2, halfWidth, lane, other);
  expect(Array.from(seeing.subarray(0, alone.length))).toEqual(Array.from(alone));
  const added = Array.from(seeing.subarray(alone.length));
  expect(added.length / 8).toBeGreaterThan(100);
  // The ring seen from afar is the park's own: its race plants its belt
  // first, tree for tree the same.
  const parkOwn = createTreeInstances(other, 2, halfWidth);
  expect(added).toEqual(Array.from(parkOwn.subarray(0, added.length)));
});

test("lights a park's own floodlights and street lamps seen from the valley's other course", () => {
  const base = createDistantLights();
  const lights = createDistantLights(park);
  expect(Array.from(lights.subarray(0, base.length))).toEqual(Array.from(base));
  const masts = FALLS_VIEW_PARK_DOCUMENT.objects.filter(({ lamp }) => lamp === "floodlight" || lamp === "street");
  expect(masts).toHaveLength(18);
  expect((lights.length - base.length) / 8).toBe(masts.length);
  const centre = getValleyPlace(park.enclosure);
  const frame = getEnclosureFrame(park.enclosure);
  masts.forEach((mast, i) => {
    const [axial, across, height, , , , , valley] = Array.from(lights.subarray(base.length + i * 8));
    const a = axial! - centre.axial;
    const s = across! - centre.across;
    expect(valley).toBe(centre.valley);
    expect(a * frame.sunward.x + s * frame.spinward.x).toBeCloseTo(mast.transform.position.x, 2);
    expect(a * frame.sunward.z + s * frame.spinward.z).toBeCloseTo(mast.transform.position.z, 2);
    expect(height!).toBeGreaterThan(5);
  });
});

test("builds and paints a village seen by day where its own course has it, and never at the park's own dusk", () => {
  // A race that starts at the park, at its dusk, has none of it.
  expect(getVillageByDay(park)).toBeNull();
  expect(getVillageByDay(village)).toBeNull();
  const byDay = { ...park, enclosure: { ...park.enclosure, mirrorAngle: village.enclosure.mirrorAngle } };
  expect(getVillageByDay(byDay)?.courseId).toBe(village.courseId);

  const centre = getValleyPlace(village.enclosure);
  const frame = getEnclosureFrame(village.enclosure);
  const { max, min } = village.enclosure.clearing!.footprint;
  const blocks = createVillageHouses(village);
  expect(blocks.length % 8).toBe(0);
  expect(blocks.length / 8).toBeGreaterThan(30);
  // Ten triangles each: a few hundred in all.
  expect((blocks.length / 8) * 10).toBeLessThan(900);
  for (let i = 0; i < blocks.length; i += 8) {
    const [axial, across, height, , halfAxial, halfAcross] = Array.from(blocks.subarray(i, i + 8));
    const a = axial! - centre.axial;
    const s = across! - centre.across;
    const x = a * frame.sunward.x + s * frame.spinward.x;
    const z = a * frame.sunward.z + s * frame.spinward.z;
    expect(x).toBeGreaterThan(min.x);
    expect(x).toBeLessThan(max.x);
    expect(z).toBeGreaterThan(min.z);
    expect(z).toBeLessThan(max.z);
    expect(height!).toBeGreaterThan(2);
    expect(height!).toBeLessThan(15);
    expect(Math.min(halfAxial!, halfAcross!)).toBeGreaterThan(0.5);
  }

  // Its painting: the back street's asphalt, a house's roof, and grass left as it is.
  const pixels = finishParts(growVillageGround(village));
  const { height, width } = VILLAGE_PAINT_SIZE;
  const at = (x: number, z: number) => {
    const column = Math.floor(((x - min.x) / (max.x - min.x)) * width);
    const row = Math.floor(((z - min.z) / (max.z - min.z)) * height);
    return Array.from(pixels.subarray((row * width + column) * 4, (row * width + column) * 4 + 4));
  };
  const street = at(155.9, 20);
  const roof = at(83, -7.8);
  expect(street[3]).toBe(255);
  expect(roof[3]).toBe(255);
  expect(roof).not.toEqual(street);
  expect(at(163, 20)[3]).toBe(0);
});

test("lights a village's streets seen from the valley's other course", () => {
  const base = createDistantLights();
  const lights = createDistantLights(village);
  expect(Array.from(lights.subarray(0, base.length))).toEqual(Array.from(base));
  const added = (lights.length - base.length) / 8;
  expect(added).toBeGreaterThan(10);
  const centre = getValleyPlace(village.enclosure);
  const frame = getEnclosureFrame(village.enclosure);
  const { max, min } = village.enclosure.clearing!.footprint;
  for (let i = base.length; i < lights.length; i += 8) {
    const [axial, across, , , , , , valley] = Array.from(lights.subarray(i, i + 8));
    expect(valley).toBe(centre.valley);
    // Back to the village's own x and z: within its footprint, on dry land.
    const a = axial! - centre.axial;
    const s = across! - centre.across;
    const x = a * frame.sunward.x + s * frame.spinward.x;
    const z = a * frame.sunward.z + s * frame.spinward.z;
    expect(x).toBeGreaterThan(min.x);
    expect(x).toBeLessThan(max.x);
    expect(z).toBeGreaterThan(min.z);
    expect(z).toBeLessThan(max.z);
    expect(waterEdge(axial!, across!, valley! + 1)).toBeGreaterThan(0);
  }
});

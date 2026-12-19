import { expect, test } from "@playwright/test";

import {
  BACK_ROAD_FREE_DRIVE,
  crossesBackRoadLine,
  getBackRoad,
  getBackRoadMarkers,
  passedBackRoadMarker,
  type BackRoadSlab,
} from "../src/game/course/course-back-road";
import { addCourseBackRoad, BACK_ROAD_NEAR } from "../src/game/course/course-back-road-scene";
import { LONGERON_CROSSING_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT } from "../src/game/course/course-document";
import { getEnclosureFrame, type Vector3 } from "../src/game/enclosure/island-three";

const road = getBackRoad(LONGERON_CROSSING_DOCUMENT)!;
const slabs: BackRoadSlab[] = Array.from({ length: road.sliceCount }, (_, index) => road.slice(index).slabs).flat();

const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub = (a: Vector3, b: Vector3) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

// Slabs by where they stand along and across the lane, 4 m cells.
const cells = new Map<string, BackRoadSlab[]>();
const cellOf = (s: number, t: number) => `${Math.floor(s / 4)},${Math.floor(t / 4)}`;
for (const slab of slabs) {
  const { s, t } = road.toRoad(slab.center);
  const key = cellOf(s, t);
  cells.set(key, [...(cells.get(key) ?? []), slab]);
}

/**
 * The heights, along the floor's up there, of the tops of every slab under
 * a road point (within `reach` of their edges), above the road's own grade.
 */
function topsAt(s: number, t: number, reach = 0.01) {
  const ground = road.point(s, t, road.height(s, t));
  const up = road.upAt(s, t);
  const tops: number[] = [];
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      for (const slab of cells.get(`${Math.floor(s / 4) + i},${Math.floor(t / 4) + j}`) ?? []) {
        const offset = sub(ground, slab.center);
        if (Math.abs(dot(offset, slab.right)) > slab.halfExtents.x + reach) continue;
        if (Math.abs(dot(offset, slab.forward)) > slab.halfExtents.z + reach) continue;
        const facing = dot(up, slab.up);
        if (facing < 0.3) continue;
        const top = {
          x: slab.center.x + slab.up.x * slab.halfExtents.y,
          y: slab.center.y + slab.up.y * slab.halfExtents.y,
          z: slab.center.z + slab.up.z * slab.halfExtents.y,
        };
        tops.push(dot(sub(top, ground), slab.up) / facing);
      }
    }
  }
  return tops;
}

test("has no back road on a course with no village", () => {
  expect(getBackRoad(FALLS_VIEW_PARK_DOCUMENT)).toBeNull();
});

test("runs t toward the habitat's sunward axis, s along the lane away from the gate", () => {
  const frame = getEnclosureFrame(LONGERON_CROSSING_DOCUMENT.enclosure);
  for (const s of [20, 300, 600]) {
    const across = sub(road.point(s, 1), road.point(s, -1));
    const along = sub(road.point(s + 1, 0), road.point(s - 1, 0));
    expect(dot(across, frame.sunward) / 2).toBeCloseTo(1, 3);
    // +t is on the left of a kart driving out along +s, toward the halt:
    // up · (along × across) is then positive.
    const up = road.upAt(s, 0);
    const handed = dot(up, {
      x: along.y * across.z - along.z * across.y,
      y: along.z * across.x - along.x * across.z,
      z: along.x * across.y - along.y * across.x,
    });
    expect(handed).toBeGreaterThan(0);
    const back = road.toRoad(road.point(s, 3, 0.5));
    expect(back.s).toBeCloseTo(s, 4);
    expect(back.t).toBeCloseTo(3, 4);
    expect(back.above).toBeCloseTo(0.5, 4);
  }
});

test("joins the clearing's ground on its edge, level with its floor", () => {
  for (let t = -15; t <= 15; t += 0.5) {
    // Just outside the clearing, the road's ground stands, at the floor.
    let s = -20;
    while (Math.hypot(...Object.values(road.clearingAt(s, t))) < 220) s += 0.05;
    const tops = topsAt(s + 0.1, t);
    expect(tops.length, `t ${t}`).toBeGreaterThan(0);
    for (const top of tops) expect(Math.abs(top + road.height(s + 0.1, t)), `t ${t}`).toBeLessThan(0.005);
  }
});

test("steps no more than 5 mm between pieces where karts drive: the lane, its lay-by, and the halt's apron", () => {
  let worst = 0;
  const check = (s: number, t: number) => {
    const tops = topsAt(s, t);
    if (tops.length < 2) return;
    worst = Math.max(worst, Math.max(...tops) - Math.min(...tops));
  };
  for (let s = 0; s < 760; s += 0.23) {
    for (let t = -2.65; t <= 2.65; t += 0.17) check(s, t);
  }
  for (let s = 529; s <= 547; s += 0.23) {
    for (let t = 1.15; t <= 6.15; t += 0.17) check(s, t);
  }
  for (let s = 752.5; s <= 769.5; s += 0.23) {
    for (let t = -7.5; t <= 7.5; t += 0.17) {
      // The dock wall's foot leans with the valley way.
      if (s < road.footR + road.way.slope * t - 0.2) check(s, t);
    }
  }
  expect(worst).toBeLessThan(0.005);
});

test("steps no more than 2 cm between pieces anywhere on its ground, meadow, cut slopes, and the bank round the dock wall's ends too, but at the wall's face", () => {
  let worst = { at: "", step: 0 };
  for (let s = 0; s < 790; s += 0.37) {
    for (let t = -30; t <= 34; t += 0.29) {
      // The dock wall's face, its line leaning with the way.
      const foot = road.footR + road.way.slope * t;
      if (Math.abs(t) <= 15 && Math.abs(s - foot) < 0.6) continue;
      const tops = topsAt(s, t);
      if (tops.length < 2) continue;
      const step = Math.max(...tops) - Math.min(...tops);
      if (step > worst.step) worst = { at: `s ${s.toFixed(1)} t ${t.toFixed(2)} ${road.surfaceAt(s, t)}`, step };
    }
  }
  expect(worst.step, worst.at).toBeLessThan(0.02);
});

test("lays asphalt to the old lane's end, then two concrete tracks in short grass, and meadow beyond", () => {
  expect(road.surfaceAt(30, 0)).toBe("asphalt");
  // A mown verge beside the asphalt, then meadow, from the gate on.
  expect(road.surfaceAt(30, 2.5)).toBe("lawn");
  expect(road.surfaceAt(30, 6)).toBe("meadow");
  for (const s of [100, 300, 650]) {
    expect(road.surfaceAt(s, 0)).toBe("short-grass");
    expect(road.surfaceAt(s, 0.8)).toBe("concrete");
    expect(road.surfaceAt(s, -0.8)).toBe("concrete");
    expect(road.surfaceAt(s, 2)).toBe("short-grass");
    expect(road.surfaceAt(s, -2.5)).toBe("short-grass");
    expect(road.surfaceAt(s, -2.8)).toBe("meadow");
    expect(road.surfaceAt(s, -8)).toBe("meadow");
  }
  expect(road.surfaceAt(540, 4)).toBe("concrete");
  expect(road.surfaceAt(760, 0)).toBe("concrete");
  expect(road.surfaceAt(752, 0)).toBe("short-grass");
});

test("builds nothing until it starts, and a kart starts it only near its gate", () => {
  let touched = 0;
  const app = new Proxy({}, { get: () => (touched += 1) });
  const backRoad = addCourseBackRoad(app as never, LONGERON_CROSSING_DOCUMENT, {
    asphalt: {} as never,
    kit: () => {
      touched += 1;
      return { coat: {} as never, mineral: {} as never };
    },
    orchardGrass: {} as never,
    surfaceResolver: {} as never,
  })!;
  backRoad.grow(10, { x: 0, y: 0, z: 0 });
  expect(backRoad.started).toBe(false);
  expect(backRoad.road).toBeNull();
  expect(backRoad.timings).toHaveLength(0);
  // Near: on the lane inside the fence within BACK_ROAD_NEAR of the gate,
  // and not from anywhere in the village or on its grid.
  expect(backRoad.nears(road.point(-BACK_ROAD_NEAR + 1, 0))).toBe(true);
  expect(backRoad.nears(road.point(-BACK_ROAD_NEAR - 1, 0))).toBe(false);
  expect(backRoad.nears(LONGERON_CROSSING_DOCUMENT.start.position)).toBe(false);
  for (const object of LONGERON_CROSSING_DOCUMENT.objects) {
    if (object.category === "surface" && Math.hypot(object.transform.position.x, object.transform.position.z) < 150) {
      expect(backRoad.nears(object.transform.position), object.id).toBe(false);
    }
  }
  expect(touched).toBe(0);
});

test("ends a solo race at the orchard's edge, across the road's ground, outward only; a room's race has no line", () => {
  const solo = { room: false };
  // Where the asphalt ends and the tracks begin.
  expect(BACK_ROAD_FREE_DRIVE.line).toBe(62);
  expect(road.surfaceAt(61.9, 0.8)).toBe("asphalt");
  expect(road.surfaceAt(62.1, 0.8)).toBe("concrete");
  expect(crossesBackRoadLine({ s: 61.9, t: 0.8 }, { s: 62.1, t: 0.8 }, solo)).toBe(true);
  // Across the whole band, and not past it.
  expect(crossesBackRoadLine({ s: 61.9, t: -14.9 }, { s: 62.1, t: -14.9 }, solo)).toBe(true);
  expect(crossesBackRoadLine({ s: 61.9, t: 15.5 }, { s: 62.1, t: 15.5 }, solo)).toBe(false);
  // Judged where the move meets the line, not where it ends.
  expect(crossesBackRoadLine({ s: 61.99, t: 14.99 }, { s: 62.03, t: 15.01 }, solo)).toBe(true);
  expect(crossesBackRoadLine({ s: 61.99, t: 15.01 }, { s: 62.03, t: 14.99 }, solo)).toBe(false);
  // Turning back short of it, or coming home across it, ends nothing.
  expect(crossesBackRoadLine({ s: 40, t: 0 }, { s: 39.9, t: 0 }, solo)).toBe(false);
  expect(crossesBackRoadLine({ s: 62.1, t: 0 }, { s: 61.9, t: 0 }, solo)).toBe(false);
  expect(crossesBackRoadLine({ s: 61.9, t: 0.8 }, { s: 62.1, t: 0.8 }, { room: true })).toBe(false);
});

test("sets a free drive's kart at the last road marker it passed, facing the way it went", () => {
  const markers = getBackRoadMarkers(road);
  expect(markers.map(({ s }) => Math.round(s))).toEqual([62, 180, 300, 420, 540, 660, 763]);
  // On the left track's line, the lane's centre at the line and the halt.
  [0, 0.8, 0.8, 0.8, 0.8, 0.8, 0].forEach((t, index) => expect(markers[index]!.t).toBeCloseTo(t, 9));
  for (const { s, t } of markers.slice(1, -1)) expect(road.surfaceAt(s, t)).toBe("concrete");
  // The halt's marker stands on its apron, past the carrier (parked at
  // s 760 ± 1.2 beside the lane) and clear of the dock wall.
  const halt = markers.at(-1)!;
  expect(road.surfaceAt(halt.s, halt.t)).toBe("concrete");
  expect(halt.s).toBeGreaterThan(762);
  expect(halt.s).toBeLessThan(road.footR - 4);

  expect(passedBackRoadMarker(markers, { s: 179.9, t: 0.8 }, { s: 180.1, t: 0.8 })).toMatchObject({ s: 180, way: 1 });
  expect(passedBackRoadMarker(markers, { s: 300.1, t: -1 }, { s: 299.9, t: -1 })).toMatchObject({ s: 300, way: -1 });
  expect(passedBackRoadMarker(markers, { s: 200, t: 0 }, { s: 201, t: 0 })).toBeNull();
  // Off the road's ground, a kart passes nothing.
  expect(passedBackRoadMarker(markers, { s: 179.9, t: 20 }, { s: 180.1, t: 20 })).toBeNull();
  // Back in through the gate: on the lane inside it, facing the village.
  expect(passedBackRoadMarker(markers, { s: 0.1, t: 0.4 }, { s: -0.1, t: 0.4 })).toEqual({ s: -6, t: 0, way: -1 });
  expect(passedBackRoadMarker(markers, { s: -0.1, t: 0.4 }, { s: 0.1, t: 0.4 })).toBeNull();
});

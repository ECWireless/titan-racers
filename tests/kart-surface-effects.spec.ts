import { expect, test } from "@playwright/test";

import {
  getSprayRate,
  getTireMarkStrength,
  SprayPool,
  KART_SURFACE_EFFECT_POLICY,
  TireMarkTrails,
} from "../src/game/kart/kart-surface-effects";
import { createRigidTurn } from "../src/game/physics/rigid-turn";

const policy = KART_SURFACE_EFFECT_POLICY;
const UP = { x: 0, y: 1, z: 0 };
const asphalt = { id: "surface.standard-course", version: 1 };
const turf = { id: "surface.short-grass", version: 1 };
const lawn = { id: "surface.lawn-grass", version: 1 };
const sand = { id: "surface.sand", version: 1 };

function wheel(scrubWatts: number, surfaceMaterial = asphalt) {
  return {
    appliedLateralTireForce: scrubWatts,
    lateralSpeed: 1,
    longitudinalSpeed: 8,
    supported: true,
    surfaceMaterial,
  };
}

test("marks follow sideways scrub on the surface they belong to", () => {
  const onset = policy.marks.asphalt.scrubOnsetWatts;
  expect(getTireMarkStrength(wheel(onset * 0.9), "asphalt")).toBe(0);
  // A strip already being laid continues a little below the onset.
  expect(
    getTireMarkStrength(wheel(onset * 0.9), "asphalt", true),
  ).toBeGreaterThan(0);
  const partial = getTireMarkStrength(wheel(onset * 1.5), "asphalt");
  expect(partial).toBeGreaterThan(0);
  expect(partial).toBeLessThan(1);
  expect(
    getTireMarkStrength(wheel(policy.markScrubFullWatts * 2), "asphalt"),
  ).toBe(1);
  // Grass scuffs only where tires slide on turf or lawn.
  expect(
    getTireMarkStrength(wheel(policy.markScrubFullWatts, turf), "asphalt"),
  ).toBe(0);
  expect(
    getTireMarkStrength(wheel(policy.markScrubFullWatts, lawn), "grass"),
  ).toBe(1);
  expect(
    getTireMarkStrength(
      wheel(policy.marks.grass.scrubOnsetWatts * 0.9, turf),
      "grass",
    ),
  ).toBe(0);
  expect(getTireMarkStrength(wheel(policy.markScrubFullWatts), "grass")).toBe(
    0,
  );
  expect(
    getTireMarkStrength(
      { ...wheel(policy.markScrubFullWatts), supported: false },
      "asphalt",
    ),
  ).toBe(0);
  // Sand takes neither rubber nor torn turf. A wheel presses its own track
  // into it wherever it rolls, sliding or not.
  for (const surface of ["asphalt", "grass"] as const) {
    expect(
      getTireMarkStrength(wheel(policy.markScrubFullWatts, sand), surface),
    ).toBe(0);
  }
  expect(getTireMarkStrength(wheel(0, sand), "sand")).toBe(1);
  expect(getTireMarkStrength(wheel(0, lawn), "sand")).toBe(0);
  expect(
    getTireMarkStrength({ ...wheel(0, sand), supported: false }, "sand"),
  ).toBe(0);
});

test("spray comes only from grass and sand, sparse when rolling and more under slip", () => {
  expect(getSprayRate(wheel(0))).toBe(0);
  const rolling = getSprayRate(wheel(0, turf));
  expect(rolling).toBeGreaterThan(0);
  expect(rolling).toBeLessThanOrEqual(policy.sprayRollingRate);
  expect(
    getSprayRate(wheel(policy.markScrubFullWatts, lawn)),
  ).toBeGreaterThan(rolling);
  expect(getSprayRate(wheel(0, sand))).toBe(rolling);
});

test("a strip shares edges between quads and restarts after a teleport", () => {
  const trails = new TireMarkTrails(1, "asphalt");
  const sample = (x: number) =>
    trails.sample(0, { x, y: 0, z: 0 }, UP, 0.02, 1);

  expect(sample(0)).toBe(false); // starts the strip
  expect(sample(0.05)).toBe(false); // shorter than a segment
  expect(sample(0.2)).toBe(true);
  expect(sample(0.4)).toBe(true);
  // The second quad starts on the first quad's end edge.
  expect([...trails.positions.slice(12, 18)]).toEqual([
    ...trails.positions.slice(6, 12),
  ]);
  expect(sample(5)).toBe(false); // a jump starts a new strip
  expect(sample(5.2)).toBe(true);
});

test("marks last for the race and fade only before the pool recycles them", () => {
  const { capacity, maxOpacity } = policy.marks.asphalt;
  const trails = new TireMarkTrails(1, "asphalt");
  for (let index = 0; index <= capacity * 0.5; index++) {
    trails.sample(0, { x: index * 0.2, y: 0, z: 0 }, UP, 0.02, 1);
  }
  // A half-full pool keeps every mark at full strength.
  expect(trails.getAlpha(0)).toBeCloseTo(maxOpacity);

  for (let index = capacity * 0.5; index <= capacity * 1.5; index++) {
    trails.sample(0, { x: index * 0.2, y: 0, z: 0 }, UP, 0.02, 1);
  }
  const alphas = Array.from({ length: capacity }, (_, slot) =>
    trails.getAlpha(slot),
  );
  expect(Math.max(...alphas)).toBeCloseTo(maxOpacity);
  // The next slot to be overwritten is already invisible.
  expect(Math.min(...alphas)).toBe(0);

  trails.clear();
  expect(trails.isEmpty).toBe(true);
  expect(trails.getAlpha(0)).toBe(0);
});

test("spray stays within the pool, keeps each particle's size, and lands back on its surface", () => {
  const pool = new SprayPool();
  const color = { r: 0.4, g: 0.45, b: 0.35 };
  for (let index = 0; index < policy.sprayCapacity + 5; index++) {
    // Blades and sand flecks by turns; the blades barely hop, so land first.
    const blade = index % 2 === 0;
    pool.spawn(
      { x: 0, y: 0, z: 0 },
      UP,
      { x: 0, y: blade ? 0.5 : 1.5, z: 0 },
      color,
      blade ? policy.clippingSize : policy.sandFleckSize,
    );
  }
  expect(pool.count).toBe(policy.sprayCapacity);

  let seconds = 0;
  let flecksAlone = false;
  while (pool.count > 0 && seconds < 2) {
    pool.step(1 / 120);
    seconds += 1 / 120;
    expect(pool.positions[1]).toBeGreaterThanOrEqual(-0.02);
    if (pool.count === policy.sprayCapacity / 2) {
      const { length, width } = policy.sandFleckSize;
      const flecks = Array.from({ length: pool.count }, () => [length, width]);
      expect([...pool.sizes.slice(0, pool.count * 2)]).toEqual(
        [...new Float32Array(flecks.flat())],
      );
      flecksAlone = true;
    }
  }
  expect(flecksAlone).toBe(true);
  // A 1.5 m/s toss under real gravity and drag lands before its lifetime ends.
  expect(seconds).toBeLessThan(policy.sprayLifetimeSeconds);
  expect(pool.count).toBe(0);
});

test("marks and spray go with the ground they lie on into another course's coordinates", () => {
  // Half a turn about the vertical, and off by some way.
  const flat = { forward: { x: 0, y: 0, z: 1 }, origin: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: UP };
  const move = createRigidTurn(flat, { forward: { x: 0, y: 0, z: -1 }, origin: { x: 100, y: 5, z: 40 }, right: { x: -1, y: 0, z: 0 }, up: UP });
  const trails = new TireMarkTrails(1, "asphalt");
  const lay = (x: number) => trails.sample(0, x < 1 ? { x, y: 0, z: 0 } : { x: 100 - (x - 1), y: 5, z: 40 }, UP, 0.02, 1);
  lay(0);
  lay(0.2);
  const [x, y, z] = trails.positions;
  trails.turn(move);
  expect([...trails.positions.slice(0, 3)]).toEqual([Math.fround(100 - x), Math.fround(5 + y), Math.fround(40 - z)]);
  // The strip goes on from where it was, with no break.
  expect(lay(1.4)).toBe(true);
  [...trails.positions.slice(12, 18)].forEach((value, k) => expect(value).toBeCloseTo(trails.positions[6 + k], 4));

  const [stayed, turned] = [new SprayPool(), new SprayPool()];
  for (const pool of [stayed, turned]) pool.spawn({ x: 0.1, y: 0, z: 0.2 }, UP, { x: 1, y: 1.5, z: 0 }, { r: 0.4, g: 0.4, b: 0.3 }, policy.sandFleckSize);
  stayed.step(1 / 120);
  turned.step(1 / 120);
  turned.turn(move);
  let steps = 0;
  for (; stayed.count > 0; steps++) {
    expect(turned.count).toBe(1);
    [100 - stayed.positions[0], 5 + stayed.positions[1], 40 - stayed.positions[2]].forEach((value, k) => expect(turned.positions[k]).toBeCloseTo(value, 3));
    stayed.step(1 / 120);
    turned.step(1 / 120);
  }
  // It lands with the other, on the ground 5 m up.
  expect(steps).toBeGreaterThan(5);
  expect(turned.count).toBe(0);
});

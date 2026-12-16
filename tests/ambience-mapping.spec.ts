import { expect, test } from "@playwright/test";

import {
  approachIndoors,
  getAmbienceMix,
  getStreamLevel,
  STREAM_SILENT_METRES,
} from "../src/game/audio/ambience-mapping";

test.describe("ambience mapping", () => {
  test("crossfades into and out of the tunnel instead of cutting", () => {
    let indoors = 0;
    indoors = approachIndoors(indoors, true, 1 / 60);
    expect(indoors).toBeGreaterThan(0);
    expect(indoors).toBeLessThan(0.1);

    indoors = approachIndoors(0, true, 0.35);
    expect(indoors).toBeCloseTo(1 - Math.exp(-1), 6);
    expect(approachIndoors(1, true, 5)).toBe(1);
    expect(approachIndoors(1, false, 0.35)).toBeCloseTo(Math.exp(-1), 6);
    // It lands exactly, rather than approaching for seconds.
    expect(approachIndoors(0.9995, true, 1 / 60)).toBe(1);
  });

  test("mixes a tunnel exactly as before: equal-power beds and the full echo", () => {
    for (const indoors of [0, 0.25, 0.5, 0.9, 1]) {
      const mix = getAmbienceMix(indoors);
      expect(mix).toEqual(getAmbienceMix(indoors, "tunnel"));
      expect(mix.habitatBed).toBeCloseTo(Math.sqrt(1 - indoors), 12);
      expect(mix.tunnelTone).toBeCloseTo(Math.sqrt(indoors), 12);
      expect(mix.echo).toBeCloseTo(indoors * 0.22, 12);
    }
  });

  test("mixes a house's rooms with no hum, the bed at half, and a touch of echo", () => {
    expect(getAmbienceMix(0, "room")).toEqual({ echo: 0, habitatBed: 1, tunnelTone: 0 });
    const inside = getAmbienceMix(1, "room");
    expect(inside.tunnelTone).toBe(0);
    expect(inside.habitatBed).toBeCloseTo(0.5, 12);
    expect(inside.echo).toBeCloseTo(getAmbienceMix(1).echo / 4, 12);
    const halfway = getAmbienceMix(0.5, "room");
    expect(halfway.tunnelTone).toBe(0);
    expect(halfway.habitatBed).toBeCloseTo(0.75, 12);
  });

  test("plays the stream fully at the bank, fading with distance to silence", () => {
    expect(getStreamLevel(0)).toBe(1);
    expect(getStreamLevel(3)).toBe(1);
    expect(getStreamLevel(6)).toBeCloseTo(0.5, 6);
    expect(getStreamLevel(12)).toBeCloseTo(0.25, 6);
    expect(getStreamLevel(STREAM_SILENT_METRES - 1)).toBeGreaterThan(0);
    expect(getStreamLevel(STREAM_SILENT_METRES)).toBe(0);
    expect(getStreamLevel(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

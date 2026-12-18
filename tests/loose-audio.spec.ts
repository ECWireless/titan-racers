import { expect, test } from "@playwright/test";

import {
  getLooseDistanceLevel,
  getLooseLayers,
  getLooseSizeLevel,
  LooseAudioGate,
} from "../src/game/audio/race-audio-mapping";
import { COURSE_LOOSE_TYPE_IDS, getCourseLooseSound } from "../src/game/course/course-loose-types";

test.describe("loose things' sounds", () => {
  test("every loose type has a material, and all the crockery and clay pots are ceramic", () => {
    const ceramic = COURSE_LOOSE_TYPE_IDS.filter((id) => {
      const sound = getCourseLooseSound(id);
      expect(sound, id).not.toBeNull();
      return sound!.material === "ceramic";
    });
    expect(ceramic.sort()).toEqual([
      "loose.bowl",
      "loose.clay-pot-medium",
      "loose.clay-pot-small",
      "loose.clay-pot-wide",
      "loose.cup",
      "loose.jug",
      "loose.nursery-pot",
      "loose.plates-2",
      "loose.plates-3",
      "loose.teapot",
    ]);
  });

  test("a plate knocks on timber, rings on concrete, and is muffled by turf", () => {
    const timber = getLooseLayers("ceramic", "wood");
    const concrete = getLooseLayers("ceramic", "concrete");
    expect(timber.struck).toBeGreaterThan(timber.thing);
    expect(timber.thing).toBeGreaterThan(0);
    expect(concrete.thing).toBeGreaterThan(concrete.struck);
    expect(concrete.brightness).toBeGreaterThan(timber.brightness);
    const turf = getLooseLayers("ceramic", "soft");
    expect(turf.struck).toBe(0);
    expect(turf.brightness).toBeLessThan(timber.brightness);
    // Two things sound only as the lighter, which is the one given.
    expect(getLooseLayers("ceramic", null)).toMatchObject({ struck: 0, thing: 1 });
    // A ball knocks less out of a table than a plate does.
    expect(getLooseLayers("soft", "wood").struck).toBeLessThan(timber.struck);
  });

  test("a cup is quieter than a jug, and silent from 15 m", () => {
    expect(getLooseSizeLevel(0.3)).toBeLessThan(getLooseSizeLevel(1.2));
    expect(getLooseDistanceLevel(0)).toBe(1);
    expect(getLooseDistanceLevel(6)).toBeCloseTo(0.5, 6);
    expect(getLooseDistanceLevel(15)).toBe(0);
  });

  test("plays fresh hits, a few a second for each thing and a handful over all", () => {
    const gate = new LooseAudioGate(20);
    expect(gate.admit(0, 0, 1)).toBeNull(); // at rest, or sliding
    expect(gate.admit(0, 3, 0)).toBeNull(); // out of earshot
    expect(gate.admit(0, 3, 1)).toBeCloseTo(0.5, 6);
    // A rattle's next knock, at once: only if clearly harder.
    gate.advance(1 / 120);
    expect(gate.admit(0, 3, 1)).toBeNull();
    expect(gate.admit(0, 6, 1)).toBe(1);
    gate.advance(0.5);
    expect(gate.admit(0, 1, 1)).not.toBeNull();

    // Seventeen pieces landing together are six sounds, then six more.
    gate.advance(1);
    const land = () =>
      Array.from({ length: 17 }, (_, index) => gate.admit(index, 4, 1)).filter(
        (strength) => strength !== null,
      ).length;
    expect(land()).toBe(6);
    gate.advance(0.1);
    expect(land()).toBe(0);
    gate.advance(0.2);
    expect(land()).toBe(6);
  });
});

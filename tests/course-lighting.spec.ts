import { expect, test } from "@playwright/test";
import type { Application, CameraComponent, Entity, LightComponent } from "playcanvas";

import {
  buildCourseLighting,
  projectCourseLighting,
} from "../src/game/course/build-course-lighting";
import { FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT, ROUGH_COURSE_DOCUMENT } from "../src/game/course/course-document";
import { getNearShadowCascadeReach } from "../src/game/render/scene-look";

test("projects the enclosure sun from the course's mirror angle", () => {
  const [sun] = projectCourseLighting(ROUGH_COURSE_DOCUMENT).directionalLights;

  // The rough course's placement keeps its accepted key-light direction.
  expect(sun).toMatchObject({
    color: { b: 0.78, g: 0.91, r: 1 },
    id: "enclosure-sun",
    intensity: 0.78,
    shadows: {
      bias: 0.005,
      cascadeBlend: 0.2,
      cascades: 2,
      distance: 60,
      resolution: 2048,
    },
  });
  expect(sun.rotation.x).toBeCloseTo(52, 6);
  expect(sun.rotation.y).toBeCloseTo(38, 6);

  const noon = structuredClone(ROUGH_COURSE_DOCUMENT);
  noon.enclosure.mirrorAngle = 45;
  const [noonSun] = projectCourseLighting(noon).directionalLights;
  expect(noonSun.rotation.x).toBeCloseTo(0, 6);
});

test("the sun's near shadow cascade alone is read to 13 m from the race's camera", () => {
  const [sun] = projectCourseLighting(ROUGH_COURSE_DOCUMENT).directionalLights;
  // The engine's default split, halfway between even and logarithmic.
  const light = {
    cascadeBlend: sun.shadows!.cascadeBlend,
    cascadeDistribution: 0.5,
    numCascades: sun.shadows!.cascades,
    shadowDistance: sun.shadows!.distance,
  } as LightComponent;
  const camera = { farClip: 1000, nearClip: 0.1 } as CameraComponent;

  // Splits at 16.25 m, and blends into the far cascade over its last fifth.
  expect(getNearShadowCascadeReach(light, camera)).toBeCloseTo(13, 1);
  // One cascade is read at every distance.
  expect(getNearShadowCascadeReach({ ...light, numCascades: 1 } as LightComponent, camera)).toBe(
    Number.POSITIVE_INFINITY,
  );
});

test("turns a directional light's rays away from the sun's image", () => {
  const document = structuredClone(ROUGH_COURSE_DOCUMENT);
  document.enclosure.mirrorAngle = 80;
  document.enclosure.placement.axial = 8_000;
  document.enclosure.placement.azimuth = 10;
  const [sun] = projectCourseLighting(document).directionalLights;
  // PlayCanvas applies X then Y, turning -Y onto this ray.
  const [x, y] = [sun.rotation.x, sun.rotation.y].map(
    (degrees) => (degrees * Math.PI) / 180,
  );
  const ray = {
    x: -Math.sin(x) * Math.sin(y),
    y: -Math.cos(x),
    z: -Math.sin(x) * Math.cos(y),
  };
  // Evening: the sun's image sits low toward the anti-sun cap, so its rays
  // run down and toward the sunward cap.
  const heading = (document.enclosure.placement.heading * Math.PI) / 180;
  const sunward = { x: -Math.sin(heading), z: -Math.cos(heading) };
  expect(ray.x * sunward.x + ray.z * sunward.z).toBeGreaterThan(0.9);
  expect(ray.y).toBeLessThan(0);
});

test("leaves a course unlit where its mirror's light does not reach", () => {
  const document = structuredClone(ROUGH_COURSE_DOCUMENT);
  // An 80° mirror lights only the valley's sunward end.
  document.enclosure.mirrorAngle = 80;
  expect(projectCourseLighting(document).directionalLights).toEqual([]);
});

test("attaches nothing when the sun cannot be created", () => {
  const attached: string[] = [];
  const app = {
    root: { addChild: (entity: Entity) => attached.push(entity.name) },
  } as unknown as Application;

  expect(() =>
    buildCourseLighting(app, {
      createEntity() {
        throw new Error("forced light failure");
      },
      document: ROUGH_COURSE_DOCUMENT,
    }),
  ).toThrow("forced light failure");
  expect(attached).toEqual([]);

  const entities = buildCourseLighting(app, {
    createEntity: (projection) =>
      ({ name: projection.id }) as unknown as Entity,
    document: ROUGH_COURSE_DOCUMENT,
  });
  expect([...entities.keys()]).toEqual(["enclosure-sun"]);
  expect(attached).toEqual(["enclosure-sun"]);
});


test("street lamps leave the floodlight exposure key unchanged", async () => {
  const { courseLampLux } = await import("../src/game/course/course-lamps");
  const document = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
  const key = courseLampLux(document);
  expect(key).toBeGreaterThan(0);
  document.objects = document.objects.filter((o) => o.lamp !== "street");
  expect(courseLampLux(document)).toBe(key);
  document.objects = document.objects.filter((o) => o.lamp !== "floodlight");
  expect(courseLampLux(document)).toBe(0);
});

test("Longeron Crossing's kitchen pendant lights its table as brightly as the living room lamp lights its floor, and nothing under the top", async () => {
  const { HOUSEHOLD_CANDELA, HOUSEHOLD_REACH, lampIlluminance, PENDANT_CANDELA, PENDANT_REACH } = await import("../src/game/course/course-lamps");
  const byId = (id: string) => LONGERON_CROSSING_DOCUMENT.objects.find((object) => object.id === id)!;
  const underside = (id: string) => {
    const { transform, visual } = byId(id);
    // Its lens hangs 1 cm beneath it.
    return transform.position.y - (visual.shape === "arc" ? 0 : visual.scale.y) / 2 - 0.01;
  };
  const top = (id: string) => {
    const { transform, visual } = byId(id);
    return transform.position.y + (visual.shape === "arc" ? 0 : visual.scale.y) / 2;
  };
  const FLOOR = 0.15;
  const pendant = underside("house-lamp-kitchen");
  const table = top("house-kitchen-table-top");
  const living = lampIlluminance(HOUSEHOLD_CANDELA, HOUSEHOLD_REACH, underside("house-lamp-living-room") - FLOOR);
  const onTable = (along: number) => lampIlluminance(PENDANT_CANDELA, PENDANT_REACH, Math.hypot(pendant - table, along));
  console.log(`living room floor beneath its lamp: ${living.toFixed(1)}; kitchen table's middle: ${onTable(0).toFixed(1)}, 0.45 m along: ${onTable(0.45).toFixed(1)}, 0.65 m along: ${onTable(0.65).toFixed(1)}`);
  // Its middle plainly brighter than that floor; as bright out by the cups.
  expect(onTable(0)).toBeGreaterThan(2 * living);
  expect(onTable(0.65)).toBeGreaterThanOrEqual(0.95 * living);
  // Nothing on the floor, or on the roof of a kart (19 cm tall at most) beneath the top.
  expect(lampIlluminance(PENDANT_CANDELA, PENDANT_REACH, pendant - FLOOR)).toBe(0);
  expect(lampIlluminance(PENDANT_CANDELA, PENDANT_REACH, pendant - (FLOOR + 0.19))).toBe(0);
});

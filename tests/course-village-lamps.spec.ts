// Longeron Crossing's lamps at dusk (PR 8.10): its seven lanterns, which
// fixtures are lit, the light pools they lay, the lit windows, and the
// screen a crossing that cannot be made ends on.
import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";

import { getRaceFailureCopy } from "../src/components/race-failure-copy";
import { growCourseKitGeometry } from "../src/game/course/course-building-kit";
import { LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { getPoolGeometry, POOL_PROUD } from "../src/game/course/course-light-pools";
import { loadCourseModelMeshes } from "../src/game/course/course-model-meshes";
import { COURSE_MODELS } from "../src/game/course/course-models";
import { getVillageLampLevels, kitLitShare, VILLAGE_LANTERNS } from "../src/game/course/course-village-lamps";

test.beforeAll(() => loadCourseModelMeshes());

const objects = new Map(LONGERON_CROSSING_DOCUMENT.objects.map((object) => [object.id, object]));
const radians = (degrees: number) => (degrees * Math.PI) / 180;
/** A point given in an object's own frame (turned about y), in the course's. */
const inCourse = (id: string, [u, y, v]: readonly number[]) => {
  const { position, rotation } = objects.get(id)!.transform;
  const [cos, sin] = [Math.cos(radians(rotation.y)), Math.sin(radians(rotation.y))];
  return [position.x + u! * cos + v! * sin, position.y + y!, position.z - u! * sin + v! * cos];
};
/** An object's box size; every object these tests read is a box. */
const sizeOf = (id: string) => {
  const { visual } = objects.get(id)!;
  if (!("scale" in visual)) throw new Error(`${id} is not a box`);
  return visual.scale;
};
/** A lantern's fixing: its mesh's middle less its offset, turned with it. */
const fixing = (id: string) => {
  const model = objects.get(id)!.model as keyof typeof VILLAGE_LANTERNS;
  return inCourse(id, VILLAGE_LANTERNS[model].offset.map((value) => -value));
};

test("the lanterns are the modeller's, each at its fixing against its wall, wall top, beam, or ground", () => {
  // The modeller's boxes: a published model's size never changes.
  expect(COURSE_MODELS["lantern-wall"].size).toEqual({ x: 0.24, y: 0.62, z: 0.6 });
  expect(COURSE_MODELS["lantern-post"].size).toEqual({ x: 0.3, y: 3.34, z: 0.7 });
  expect(COURSE_MODELS["lantern-standard"].size).toEqual({ x: 0.24, y: 0.85, z: 0.4 });
  expect(COURSE_MODELS["lantern-hung"].size).toEqual({ x: 0.2, y: 0.8, z: 0.2 });
  const lanterns = LONGERON_CROSSING_DOCUMENT.objects.filter((object) => object.model?.startsWith("lantern-"));
  expect(lanterns.map(({ id, model }) => `${id} ${model}`).sort()).toEqual([
    "lantern-arch lantern-wall",
    "lantern-back-lane lantern-standard",
    "lantern-crate-store lantern-hung",
    "lantern-green lantern-post",
    "lantern-lane-corner lantern-wall",
    "lantern-market-cross lantern-post",
    "lantern-street-mouth lantern-post",
  ]);
  for (const lantern of lanterns) {
    expect(lantern.collision, lantern.id).toBeNull();
    expect(sizeOf(lantern.id), lantern.id).toEqual(COURSE_MODELS[lantern.model!].size);
  }
  // Posts on the ground at their plan places.
  for (const [id, x, z] of [["lantern-market-cross", 65.9, -5.2], ["lantern-green", 101.8, 53.7], ["lantern-street-mouth", 152.6, 56.5]] as const) {
    const [fx, fy, fz] = fixing(id);
    expect([fx, fy, fz].map((value) => +value!.toFixed(3)), id).toEqual([x, 0, z]);
  }
  // The arch's on the end house's front, beside its passage (house-local
  // x −1.5 to 1.5); the corner's on the north terrace's east gable.
  const arch = fixing("lantern-arch");
  const house = objects.get("end-house")!;
  const yaw = radians(house.transform.rotation.y);
  const [dx, dz] = [arch[0]! - house.transform.position.x, arch[2]! - house.transform.position.z];
  expect(dx * Math.sin(yaw) + dz * Math.cos(yaw)).toBeCloseTo(sizeOf("end-house").z / 2, 4);
  expect(dx * Math.cos(yaw) - dz * Math.sin(yaw)).toBeCloseTo(-1.95, 4);
  const terrace = objects.get("lane-houses-north")!;
  expect(fixing("lantern-lane-corner")[0]).toBeCloseTo(terrace.transform.position.x + sizeOf("lane-houses-north").x / 2, 4);
  // The standard's base on its yard wall's top.
  const wall = objects.get("back-lane-wall-2-left")!;
  expect(fixing("lantern-back-lane")[1]).toBeCloseTo(wall.transform.position.y + sizeOf("back-lane-wall-2-left").y / 2, 4);
  // The hung one under the store's roof, south of the stock stacked under it.
  const hook = fixing("lantern-crate-store");
  const lugs = objects.get("store-stack-lugs")!;
  expect(hook[2]! - 0.1).toBeGreaterThan(lugs.transform.position.z + sizeOf("store-stack-lugs").z / 2);
});

test("a kart meets a post's stone foot and oak post and a hung lantern's box, and nothing of a wall lantern or a standard", () => {
  const parts = (id: string) =>
    LONGERON_CROSSING_DOCUMENT.objects
      .filter((object) => object.id.startsWith(`${id}-`))
      .map((object) => ({ finish: object.visual.material, id: object.id, role: object.collision?.role, size: sizeOf(object.id), y: object.transform.position.y }));
  for (const id of ["lantern-market-cross", "lantern-green", "lantern-street-mouth"]) {
    expect(parts(id)).toEqual([
      { finish: "kerb", id: `${id}-foot`, role: "solid-obstacle", size: { x: 0.3, y: 0.3, z: 0.3 }, y: 0.15 },
      { finish: "timber", id: `${id}-post`, role: "solid-obstacle", size: { x: 0.14, y: 3, z: 0.14 }, y: 1.8 },
    ]);
  }
  const [hung] = parts("lantern-crate-store");
  expect(hung).toMatchObject({ finish: "steel", role: "solid-obstacle", size: { x: 0.25, y: 0.42, z: 0.25 } });
  expect(hung!.y).toBeCloseTo(fixing("lantern-crate-store")[1]! - 0.59, 5);
  for (const id of ["lantern-arch", "lantern-lane-corner", "lantern-back-lane"]) expect(parts(id)).toEqual([]);
});

/** The plan's lit fixtures (the PR 8.10 plan's table of existing fixtures): each house, cottage, and workshop lamp by its shade's place, and the hall's five pendants. */
const LIT_SHADES = [
  [44.21, 10.21], [74, -3.91], [82.55, -3.91], [94.8, 3.91], [76.8, 3.91], [-23.71, 41.8], [-23.71, 36.25], [51.93, 4.76], [60.76, -0.34],
  [48.49, 27.55], [119.71, 43.45], [29.95, 56.29], [0.15, 56.29], [71.35, 56.29], [-1.1, 45.31], [70.2, 42.91], [55.8, 42.91],
];

test("the lit fixtures are the plan's, all seven lanterns among them, and no other", () => {
  const { lights } = growCourseKitGeometry(LONGERON_CROSSING_DOCUMENT, Infinity)!;
  const shades = lights.filter((light) => light.kind === "shade").map(({ at }) => [+at[0].toFixed(2), +at[2].toFixed(2)]);
  expect(shades.sort()).toEqual([...LIT_SHADES].sort());
  expect(lights.filter((light) => light.kind === "pendant").map(({ at }) => +at[0].toFixed(1))).toEqual([-7.6, -2.8, 2, 6.8, 11.6]);
  expect(lights.filter((light) => light.kind === "lantern")).toHaveLength(7);
  expect(lights.every((light) => light.pool)).toBe(true);
});

test("no lit window lights a pool over a branch the race does not take", () => {
  const { lights } = growCourseKitGeometry(LONGERON_CROSSING_DOCUMENT, Infinity)!;
  const windows = lights.filter((light) => light.kind === "window");
  expect(windows.length).toBeGreaterThan(20);
  const near = (x: number, z0: number, z1: number) => windows.filter(({ at }) => Math.abs(at[0] - x) < 0.5 && at[2] >= z0 && at[2] <= z1);
  // The cottages' forecourt path (their fronts, x 120), the square's south
  // and north parts (the west terrace's houses 0 and 4), and the alley
  // behind workshop A east (its back, z 42.9).
  expect(near(120, 10, 42)).toEqual([]);
  expect(near(-24, 45.5, 47.5)).toEqual([]);
  expect(near(-24, 25, 29.9)).toEqual([]);
  expect(windows.filter(({ at }) => Math.abs(at[2] - 43) < 0.5 && at[0] > 20 && at[0] < 37)).toEqual([]);
  // Each lights from its ground floor, outward.
  for (const window of windows) {
    expect(window.at[1]).toBeLessThan(2);
    expect(Math.hypot(...window.out!)).toBeCloseTo(1, 5);
  }
});

test("the pools: one on the ground under each lit lamp, a scallop on each wall lamp's wall, each lying just proud of what it lights", () => {
  const { lights } = growCourseKitGeometry(LONGERON_CROSSING_DOCUMENT, Infinity)!;
  const pools = getPoolGeometry(LONGERON_CROSSING_DOCUMENT, lights);
  const lamps = lights.filter((light) => light.kind !== "window");
  const wallLamps = lamps.filter((light) => light.wall);
  expect(pools.quads.ground).toBe(lamps.length);
  expect(pools.quads.scallop).toBe(wallLamps.length);
  expect(pools.quads.window).toBe(lights.length - lamps.length);
  // The Long Table under the pendants, and the ramps under two more.
  expect(pools.quads.raised).toBeGreaterThanOrEqual(5);
  // A few hundred triangles in all: one draw.
  expect(pools.indices.length / 3).toBeLessThan(500);
  for (let k = 0; k < pools.positions.length / 3; k++) {
    const [x, y, z] = pools.positions.slice(3 * k, 3 * k + 3) as [number, number, number];
    const normal = pools.normals.slice(3 * k, 3 * k + 3) as [number, number, number];
    if (normal[1] === 1 && y < 0.1) {
      // On the ground, whose tops lie at 0 to 8 mm.
      expect(y).toBeGreaterThanOrEqual(POOL_PROUD);
      expect(y).toBeLessThanOrEqual(POOL_PROUD + 0.008 + 1e-6);
    } else if (Math.abs(normal[1]) < 1e-6) {
      // On its wall, 1.5 cm out from it.
      const lamp = wallLamps.find(({ out, wall }) => Math.hypot(out![0] - normal[0], out![2] - normal[2]) < 1e-6 && Math.abs((x - wall![0]) * normal[0] + (z - wall![2]) * normal[2] - POOL_PROUD) < 1e-6);
      expect(lamp, `${x}, ${y}, ${z}`).toBeDefined();
    }
  }
});

test("by day nothing glows and no pool is lit; at dusk the glass and rooms glow warm and the pools light", () => {
  const fill = { b: 0.0028, g: 0.0032, r: 0.0034 };
  const day = getVillageLampLevels({ exposure: 1.6, eyeGain: 1, fill, lampsOn: 0, lux: 7.2e-6 });
  expect([...day.glass, ...day.room, ...day.pool]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const dusk = getVillageLampLevels({ exposure: 1.6 * 64, eyeGain: 1.6, fill, lampsOn: 1, lux: 7.2e-6 });
  // Warm: red the most, blue the least.
  for (const glow of [dusk.glass, dusk.room, dusk.pool]) expect(glow[0] > glow[1] && glow[1] > glow[2] && glow[2] > 0).toBe(true);
});

test("the windows are chosen as before by day: only whether a room is lit at dusk is new, a third to a half of each house's", () => {
  const { blocks } = growCourseKitGeometry(LONGERON_CROSSING_DOCUMENT, Infinity)!;
  const hash = createHash("sha256");
  let [panes, lit] = [0, 0];
  for (const block of [...blocks].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    const window = block.meshes.window;
    hash.update(block.key);
    hash.update(
      JSON.stringify([
        window.positions.map((v) => v.toFixed(4)),
        window.normals.map((v) => v.toFixed(4)),
        window.colors.map((v) => v.toFixed(5)),
        window.uvs,
        window.uvs1.filter((_, i) => i % 2 === 0).map((v) => v.toFixed(6)),
        window.indices,
      ]),
    );
    for (let i = 1; i < window.uvs1.length; i += 8) {
      expect([0, 1]).toContain(window.uvs1[i]);
      panes += 1;
      lit += window.uvs1[i]!;
    }
  }
  // The windows' geometry, sizes, tones, and seeds before the lit rooms (PR 8.10).
  expect(hash.digest("hex")).toBe("655b45af7078f928e1aeb7157827365cf0cc6a077e5d1dbc01fd36e0c2df12ef");
  expect(panes).toBe(284);
  expect(lit / panes).toBeGreaterThan(0.25);
  expect(lit / panes).toBeLessThan(0.55);
  expect([kitLitShare(0), kitLitShare(1)]).toEqual([0.33, 0.5]);
});

test("a crossing that cannot be made ends on its own screen: start again solo, back to the room in one", () => {
  expect(getRaceFailureCopy("course_change_failed", { room: false })).toEqual({
    action: "restart",
    body: "Start again?",
    button: "Start again",
    heading: "The way through is blocked",
  });
  const room = getRaceFailureCopy("course_change_failed", { room: true });
  // In a room, the heading and its button say it all.
  expect(room).toEqual({ action: "room", button: "Back to the room", heading: "The way through is blocked" });
  // Player copy, with no technical words.
  for (const copy of [getRaceFailureCopy("course_change_failed", { room: false }), room]) {
    expect(`${copy.heading} ${copy.body ?? ""} ${copy.button}`).not.toMatch(/physics|engine|load|course|scene|error|fail|graphics/i);
  }
  // The others as they were.
  expect(getRaceFailureCopy("physics_load_failed", { room: false })).toMatchObject({ action: "reload", heading: "Unable to start the race" });
  expect(getRaceFailureCopy("scene_initialization_failed", { room: true })).toMatchObject({ action: "reload", heading: "Unable to start the race" });
  expect(getRaceFailureCopy("webgl_context_lost", { room: false })).toMatchObject({ action: "reload", heading: "Unable to continue the race" });
});

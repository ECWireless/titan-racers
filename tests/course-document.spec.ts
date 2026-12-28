import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import {
  COURSE_BUILDING_KIT_LIMITS,
  COURSE_BUILDING_KIT_TRIANGLE_LIMIT,
  COURSE_HEDGE_SPRAY_LIMIT,
  estimateCourseBuildingKitTriangles,
  estimateCourseObjectTriangles,
  COURSE_INDOOR_LAMP_LIMIT,
  COURSE_LAMP_LIMIT,
  COURSE_STREET_LAMP_LIMIT,
  COURSE_TREE_LIMIT,
  countCourseHedgeSprays,
  countCourseIndoorLamps,
  countCourseTrees,
  type CourseDocument,
  courseDocumentSchema,
  type CourseObject,
  FALLS_VIEW_PARK_DOCUMENT,
  getCourseInteriorKind,
  getCourseStartTransform,
  LONGERON_CROSSING_DOCUMENT,
  isCourseBuildingKit,
  isCoursePrimitiveObject,
  parseCourseDocument,
  rotateCourseDirection,
  ROUGH_COURSE_DOCUMENT,
  serializeCourseDocument,
} from "../src/game/course/course-document";
import { BACK_ROAD_MODELS, COURSE_MODELS, RIVER_ROAD_OWN_MODELS } from "../src/game/course/course-models";
import { createOfficialKartRosterDocuments } from "../src/game/kart/official-kart-roster";
import { deriveKartSnapshot } from "../src/game/kart/kart-derivation";
import {
  COURSE_THINNEST_SOLID_OBSTACLE,
  getCrowdBarrierCollisionBox,
  getCrowdBarrierFrameBoxes,
} from "../src/game/course/course-kits";
import { KART_SUBSTEP_POLICY } from "../src/game/collision/kart-collision-model";
import { COURSE_EDITOR_OBJECT_LIMIT } from "../src/game/editor/course-editor-document";
import { getCourseAttachedParts } from "../src/game/course/course-moving-models";
import {
  getCourseWaterVolumes,
  isUnderCourseWater,
} from "../src/game/course/course-water";

function cloneSeed() {
  return structuredClone(ROUGH_COURSE_DOCUMENT);
}

// Falls View Park as a version-eleven course could hold it: its door 4
// carrying nothing and not hung, its store room dark (within 20 indoor
// lamps), and nothing in it loose.
function versionElevenFallsViewPark() {
  const document = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
  // The store room's lamps and poster are version twelve's.
  document.objects = document.objects.filter(
    (object) =>
      object.park === undefined &&
      object.poster === undefined &&
      !(object.lamp && object.id.startsWith("tunnel-store-room-")),
  );
  for (const object of document.objects) {
    delete object.door;
    delete object.attachedTo;
    delete object.loose;
  }
  return document;
}

// A course object as a version before sixteen could hold it: earth and
// sand, a house's plaster, paint, and quarry tiles, a pane's glass, and a
// yard's board fence, flagstones, and clay pavers, drawn in an earlier
// finish, and a household lamp's fitting unlit.
function downgradeGroundFinish(object: CourseObject) {
  if (object.visual.material === "earth") object.visual.material = "kerb";
  if (object.visual.material === "sand") object.visual.material = "line";
  if (object.visual.material === "plaster") object.visual.material = "obstacleBlock";
  if (object.visual.material === "paint") object.visual.material = "steel";
  if (object.visual.material === "clayTile") object.visual.material = "concrete";
  if (object.visual.material === "glass") object.visual.material = "steel";
  if (object.visual.material === "fence") object.visual.material = "timber";
  if (object.visual.material === "flagstone") object.visual.material = "obstacleBlock";
  if (object.visual.material === "brick") object.visual.material = "obstacleBlock";
  if (object.lamp === "household") delete object.lamp;
}

// Falls View Park as a version-ten course could hold it: no kits, and its
// kerbs in the walls' concrete.
function versionTenFallsViewPark() {
  const document = versionElevenFallsViewPark();
  document.objects = document.objects.filter((object) => object.sign === undefined);
  for (const object of document.objects) {
    delete object.kit;
    if (object.collision?.shape === "elbow") object.collision = null;
    if (object.visual.shape !== "arc") delete object.visual.bevel;
    if (object.visual.material === "kerb") object.visual.material = "obstacleBlock";
  }
  return document;
}

// Falls View Park as a version-nine course could hold it: not in its
// clearing, and its berm over the tunnel never supporting a kart.
function versionNineFallsViewPark() {
  const document = versionTenFallsViewPark();
  delete document.enclosure.clearing;
  for (const object of document.objects) {
    if (object.overhead && object.collision?.role === "drivable-surface") {
      object.collision = null;
    }
  }
  return document;
}

// Falls View Park as a version-seven course could hold it: no water, work
// lights, or bicycles, turf where its lanes are concrete, and block where
// its stream bed is gravel.
function versionSevenFallsViewPark() {
  const document = versionNineFallsViewPark();
  document.objects = document.objects.filter(
    (object) =>
      object.visual.material !== "water" &&
      object.lamp !== "street" &&
      object.lamp !== "work" &&
      !object.bicycle,
  );
  for (const object of document.objects) {
    if (object.visual.material === "concrete") object.visual.material = "verge";
    if (object.visual.material === "gravel")
      object.visual.material = "obstacleBlock";
  }
  return document;
}

// Falls View Park as a version-six course could hold it: no nursery
// finishes or beds, and eight floodlights.
function versionSixFallsViewPark() {
  const document = versionSevenFallsViewPark();
  let floodlights = 0;
  document.objects = document.objects.filter(
    (object) =>
      !object.planting &&
      !["hedge", "mulch", "timber"].includes(object.visual.material) &&
      (object.lamp !== "floodlight" || ++floodlights <= 8),
  );
  return document;
}

// The rough course's authored lights before it moved into Island Three.
const LEGACY_LIGHTING = {
  ambient: { color: { b: 0.46, g: 0.39, r: 0.34 }, intensity: 1 },
  directionalLights: [
    {
      color: { b: 0.78, g: 0.91, r: 1 },
      id: "warm-key-light",
      intensity: 0.78,
      rotation: { x: 52, y: 38, z: 0 },
      shadowQuality: "medium",
    },
    {
      color: { b: 0.9, g: 0.68, r: 0.55 },
      id: "cool-fill-light",
      intensity: 0.32,
      rotation: { x: 28, y: -132, z: 0 },
      shadowQuality: "off",
    },
  ],
};

function createVersionThreeSeed() {
  const document: Partial<ReturnType<typeof cloneSeed>> = cloneSeed();
  delete document.enclosure;
  return {
    ...(document as Omit<ReturnType<typeof cloneSeed>, "enclosure">),
    lighting: structuredClone(LEGACY_LIGHTING),
    schemaVersion: 3 as const,
  };
}

function createVersionTwoSeed() {
  const document = createVersionThreeSeed();
  const start: Partial<typeof document.start> = { ...document.start };
  delete start.spawnDistance;
  return {
    ...document,
    schemaVersion: 2 as const,
    start,
    objects: document.objects.map((object) => {
      if (!object.collision) return object;
      const collision = { ...object.collision } as Partial<
        typeof object.collision
      >;
      delete collision.surfaceMaterial;
      return { ...object, collision };
    }),
  };
}

function createVersionOneSeed() {
  const document = createVersionTwoSeed();
  const start = {
    id: document.start.id,
    position: document.start.position,
    rotation: document.start.rotation,
  };

  return {
    ...document,
    checkpoints: document.checkpoints.map((checkpoint) => ({
      halfExtents: checkpoint.halfExtents,
      id: checkpoint.id,
      order: checkpoint.order,
      position: checkpoint.position,
      rotation: checkpoint.rotation,
    })),
    schemaVersion: 1 as const,
    start,
  };
}

function findObject(id: string) {
  return ROUGH_COURSE_DOCUMENT.objects
    .filter(isCoursePrimitiveObject)
    .find((object) => object.id === id);
}

/** Longeron Crossing's estimated triangles, a loose thing's model measured with what is attached to it. */
const estimateLongeronTriangles = () => {
  const attached = getCourseAttachedParts(LONGERON_CROSSING_DOCUMENT.objects);
  return LONGERON_CROSSING_DOCUMENT.objects.reduce((sum, object) => sum + estimateCourseObjectTriangles(object, attached.get(object.id)), 0);
};

test("parses the versioned rough course with stable IDs and ordered checkpoints", () => {
  expect(ROUGH_COURSE_DOCUMENT.schemaVersion).toBe(16);
  expect(ROUGH_COURSE_DOCUMENT.units).toBe("meters");
  expect(ROUGH_COURSE_DOCUMENT.start.id).toBe("start-position");
  expect(ROUGH_COURSE_DOCUMENT.checkpoints).toHaveLength(3);
  expect(
    ROUGH_COURSE_DOCUMENT.checkpoints.map((checkpoint) => checkpoint.order),
  ).toEqual([1, 2, 3]);
  // Gates reach from the infield 4 m out into the grass beyond the lane.
  expect(ROUGH_COURSE_DOCUMENT.start.gateHalfExtents).toEqual({
    x: 8,
    y: 1.5,
    z: 0.4,
  });
  expect(
    ROUGH_COURSE_DOCUMENT.checkpoints.map((checkpoint) => checkpoint.forward),
  ).toEqual([
    { x: 0, y: 0, z: 1 },
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 0, z: -1 },
  ]);
  for (const checkpoint of ROUGH_COURSE_DOCUMENT.checkpoints) {
    expect(
      Math.hypot(
        checkpoint.forward.x,
        checkpoint.forward.y,
        checkpoint.forward.z,
      ),
    ).toBeCloseTo(1, 8);
    expect(checkpoint.recovery.position.y).toBe(0);
  }

  const ids = [
    ROUGH_COURSE_DOCUMENT.start.id,
    ...ROUGH_COURSE_DOCUMENT.checkpoints.map((checkpoint) => checkpoint.id),
    ...ROUGH_COURSE_DOCUMENT.objects.map((object) => object.id),
  ];

  expect(new Set(ids).size).toBe(ids.length);
});

test("keeps the primitive catalog bounded and collision geometry explicit", () => {
  expect(
    new Set(ROUGH_COURSE_DOCUMENT.objects.map((object) => object.visual.shape)),
  ).toEqual(new Set(["box", "cylinder"]));

  const barrel = findObject("obstacle-barrel-a");
  const ramp = findObject("ramp-super-tall");

  expect(barrel?.editable).toBe(true);
  expect(barrel?.collision).toMatchObject({
    height: 0.9,
    radius: 0.45,
    role: "solid-obstacle",
    shape: "cylinder",
  });
  expect(ramp?.editable).toBe(true);
  expect(ramp?.collision).toMatchObject({
    halfExtents: { x: 4, y: 0.225, z: 1.8 },
    role: "drivable-surface",
    shape: "box",
  });
});

test("places the rough course in Island Three where its old key light shone", () => {
  expect(ROUGH_COURSE_DOCUMENT.enclosure).toEqual({
    id: "enclosure.island-three",
    mirrorAngle: 71,
    placement: { axial: 0, azimuth: 0, heading: 38, height: 0 },
    version: 1,
  });
  expect(parseCourseDocument(createVersionThreeSeed())).toEqual(
    ROUGH_COURSE_DOCUMENT,
  );
});

test("rejects enclosures and placements outside the approved habitat", () => {
  const cases: Array<
    [(document: ReturnType<typeof cloneSeed>) => void, (string | number)[]]
  > = [
    [(document) => (document.enclosure.version = 2), ["enclosure", "id"]],
    [
      (document) => (document.enclosure.id = "enclosure.island-one"),
      ["enclosure", "id"],
    ],
    [
      (document) => (document.enclosure.placement.azimuth = 60),
      ["enclosure", "placement", "azimuth"],
    ],
    [
      (document) => (document.enclosure.placement.azimuth = 360),
      ["enclosure", "placement", "azimuth"],
    ],
    [
      (document) => (document.enclosure.placement.axial = -14_900),
      ["enclosure", "placement", "axial"],
    ],
    [
      (document) => (document.enclosure.placement.height = 3_950),
      ["enclosure", "placement", "height"],
    ],
    [
      (document) => (document.enclosure.mirrorAngle = 90.5),
      ["enclosure", "mirrorAngle"],
    ],
  ];

  for (const [mutate, path] of cases) {
    const input = cloneSeed();
    mutate(input);
    const result = courseDocumentSchema.safeParse(input);
    expect(result.success, path.join(".")).toBe(false);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({ path }),
    );
  }

  const otherValley = cloneSeed();
  otherValley.enclosure.placement.azimuth = 268;
  expect(courseDocumentSchema.safeParse(otherValley).success).toBe(true);
});

test("adds course lamps and night mirrors from schema version five", () => {
  // Falls View Park races at deep dusk under its lamps.
  expect(FALLS_VIEW_PARK_DOCUMENT.enclosure.mirrorAngle).toBe(89.5);
  expect(
    FALLS_VIEW_PARK_DOCUMENT.objects.filter(
      (object) => object.lamp === "floodlight",
    ),
  ).toHaveLength(12);

  // Version four upgrades unchanged, but keeps its 85° mirrors and no lamps.
  expect(parseCourseDocument({ ...cloneSeed(), schemaVersion: 4 })).toEqual(
    ROUGH_COURSE_DOCUMENT,
  );
  const night = cloneSeed();
  night.enclosure.mirrorAngle = 90;
  expect(courseDocumentSchema.safeParse(night).success).toBe(true);
  expect(() => parseCourseDocument({ ...night, schemaVersion: 4 })).toThrow();
  const lampsInVersionFour = {
    ...versionSixFallsViewPark(),
    enclosure: { ...FALLS_VIEW_PARK_DOCUMENT.enclosure, mirrorAngle: 80 },
    schemaVersion: 4,
  };
  expect(() => parseCourseDocument(lampsInVersionFour)).toThrow();

  // Versions five and six hold eight floodlights; seven holds twelve.
  const withLamps = (count: number) => {
    const document = versionSixFallsViewPark();
    const mast = document.objects.find((object) => object.lamp === "floodlight")!;
    for (let index = 8; index < count; index++) {
      document.objects.push({ ...structuredClone(mast), id: `lamp-extra-${index}` });
    }
    return document;
  };
  expect(courseDocumentSchema.safeParse(withLamps(COURSE_LAMP_LIMIT)).success).toBe(true);
  expect(
    courseDocumentSchema.safeParse(withLamps(COURSE_LAMP_LIMIT + 1)).error?.issues,
  ).toContainEqual(expect.objectContaining({ path: ["objects"] }));
  expect(() => parseCourseDocument({ ...withLamps(9), schemaVersion: 6 })).toThrow();
});

test("adds indoor objects, overhead objects, and tunnel lamps from schema version six", () => {
  // Version five upgrades unchanged, but has no tunnel lamps, indoors or arcs.
  const outdoors = versionSixFallsViewPark();
  outdoors.objects = outdoors.objects
    .filter(isCoursePrimitiveObject)
    .filter((object) => object.lamp !== "tunnel");
  outdoors.objects.forEach((object) => {
    delete object.indoors;
    delete object.overhead;
  });
  const versionFive = { ...outdoors, schemaVersion: 5 };
  expect(parseCourseDocument(versionFive)).toEqual(outdoors);
  const indoorsInVersionFive = structuredClone(versionFive);
  Object.assign(indoorsInVersionFive.objects[0]!, { indoors: true });
  expect(() => parseCourseDocument(indoorsInVersionFive)).toThrow();

  const mast = FALLS_VIEW_PARK_DOCUMENT.objects.find(
    (object) => object.lamp === "floodlight",
  )!;
  const tunnelLamp = (index: number) => ({
    ...structuredClone(mast),
    collision: null,
    id: `tunnel-lamp-${index}`,
    indoors: true as const,
    lamp: "tunnel" as const,
  });
  // The seed's own indoor lamps make way for a full set of tunnel lamps.
  const tunnel = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
  tunnel.objects = tunnel.objects.filter(
    (object) => object.lamp !== "tunnel" && object.lamp !== "work",
  );
  tunnel.objects.forEach((object) => delete object.door?.lamp);
  tunnel.objects.push(
    ...Array.from({ length: COURSE_INDOOR_LAMP_LIMIT }, (_, index) => tunnelLamp(index)),
    {
      ...structuredClone(tunnel.objects[0]!),
      collision: null,
      id: "tunnel-roof",
      indoors: true,
      overhead: true,
    },
  );
  // Tunnel lamps have their own limit beside the eight floodlights.
  expect(parseCourseDocument(tunnel)).toEqual(tunnel);
  expect(
    parseCourseDocument(JSON.parse(serializeCourseDocument(tunnel))),
  ).toEqual(tunnel);

  const issuePath = (document: CourseDocument) =>
    courseDocumentSchema
      .safeParse(document)
      .error?.issues.map(({ path }) => path);
  const extraTunnelLamp = structuredClone(tunnel);
  extraTunnelLamp.objects.push(tunnelLamp(COURSE_INDOOR_LAMP_LIMIT));
  expect(
    courseDocumentSchema.safeParse(extraTunnelLamp).error?.issues,
  ).toContainEqual(
    expect.objectContaining({
      message: expect.stringContaining("indoor lamps"),
      path: ["objects"],
    }),
  );

  const outdoorTunnelLamp = structuredClone(tunnel);
  const lampIndex = outdoorTunnelLamp.objects.findIndex(
    (object) => object.lamp === "tunnel",
  );
  delete outdoorTunnelLamp.objects[lampIndex]!.indoors;
  expect(issuePath(outdoorTunnelLamp)).toContainEqual([
    "objects",
    lampIndex,
    "indoors",
  ]);

  const indoorFloodlight = structuredClone(tunnel);
  const mastIndex = indoorFloodlight.objects.findIndex(
    (object) => object.lamp === "floodlight",
  );
  indoorFloodlight.objects[mastIndex]!.indoors = true;
  expect(issuePath(indoorFloodlight)).toContainEqual([
    "objects",
    mastIndex,
    "indoors",
  ]);

  // A drivable roof would catch karts and checkpoint recovery above it.
  const drivableRoof = structuredClone(tunnel);
  const roof = drivableRoof.objects.at(-1)!;
  roof.collision = structuredClone(tunnel.objects[0]!.collision);
  expect(roof.collision?.role).toBe("drivable-surface");
  expect(issuePath(drivableRoof)).toContainEqual([
    "objects",
    drivableRoof.objects.length - 1,
    "collision",
    "role",
  ]);
});

test("preserves the accepted camera fixtures and ramp placement", () => {
  const largeWall = findObject("camera-test-large-wall");
  const cornerWall = findObject("camera-test-corner-wall");
  const ramp = findObject("ramp-super-tall");

  expect(largeWall?.visual.scale.x).toBeGreaterThanOrEqual(12);
  expect(largeWall?.visual.scale.y).toBeGreaterThanOrEqual(4);
  expect(cornerWall?.visual.scale.z).toBeGreaterThanOrEqual(4);
  expect(cornerWall?.transform.position.x).toBeCloseTo(
    (largeWall?.visual.scale.x ?? 0) * 0.5 -
      (cornerWall?.visual.scale.x ?? 0) * 0.5,
  );

  const angle = Math.abs(ramp?.transform.rotation.z ?? 0) * (Math.PI / 180);
  const halfLength = (ramp?.visual.scale.x ?? 0) * 0.5;
  const halfThickness = (ramp?.visual.scale.y ?? 0) * 0.5;
  const entryTop =
    (ramp?.transform.position.y ?? 0) -
    Math.sin(angle) * halfLength +
    Math.cos(angle) * halfThickness;
  const entryX =
    (ramp?.transform.position.x ?? 0) - Math.cos(angle) * halfLength;
  const ground = findObject("ground");
  const groundWestEdge =
    (ground?.transform.position.x ?? 0) - (ground?.visual.scale.x ?? 0) * 0.5;
  const runwayLength = entryX - groundWestEdge;
  const lapOuterEdgeZ = 20;

  // The tall jump is a sandbox feature beside the lap, not on it.
  expect(
    (ramp?.transform.position.z ?? 0) - (ramp?.visual.scale.z ?? 0) * 0.5,
  ).toBeGreaterThan(lapOuterEdgeZ);
  expect(ramp?.transform.rotation.z).toBeGreaterThan(0);
  // A raised entry lip taller than the wheel radius stops karts dead.
  expect(entryTop).toBeLessThanOrEqual(0);
  expect(entryTop).toBeGreaterThan(-0.005);
  expect(runwayLength).toBeGreaterThan(16);
});

test("keeps the expanded ground approximately 1.5 times its original area", () => {
  const ground = findObject("ground");
  const originalArea = 72 * 48;
  const expandedArea =
    (ground?.visual.scale.x ?? 0) * (ground?.visual.scale.z ?? 0);

  expect(expandedArea / originalArea).toBeCloseTo(1.5, 1);
});

test("adds smooth arcs in schema version six", () => {
  const barrier = FALLS_VIEW_PARK_DOCUMENT.objects.find(
    ({ id }) => id === "tunnel-bend-barrier-inner",
  )!;
  expect(barrier.visual).toEqual({
    arc: { height: 0.5, innerRadius: 4.45, sweep: 90, width: 0.3 },
    material: "obstacleBlock",
    shape: "arc",
  });
  expect(barrier.collision).toMatchObject({
    role: "solid-obstacle",
    shape: "arc",
  });

  const withArc = (change: (object: Record<string, unknown>) => void) => {
    const document = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
    const object = document.objects.find(({ id }) => id === barrier.id)!;
    change(object as unknown as Record<string, unknown>);
    return courseDocumentSchema.safeParse(document).error?.issues ?? [];
  };
  const index = FALLS_VIEW_PARK_DOCUMENT.objects.indexOf(barrier);
  expect(withArc(() => {})).toEqual([]);
  // Arcs collide as arcs, and only as walls.
  expect(
    withArc((object) => {
      object.collision = structuredClone(
        FALLS_VIEW_PARK_DOCUMENT.objects.find(
          ({ id }) => id === "tunnel-pipe-bay",
        )!.collision,
      );
    }),
  ).toContainEqual(
    expect.objectContaining({
      path: ["objects", index, "collision", "shape"],
    }),
  );
  expect(
    withArc((object) => {
      (object.collision as { role: string }).role = "drivable-surface";
    }),
  ).not.toEqual([]);
  expect(
    withArc((object) => {
      object.lamp = "tunnel";
    }),
  ).toContainEqual(
    expect.objectContaining({ path: ["objects", index, "visual", "shape"] }),
  );
  expect(
    withArc((object) => {
      (object.visual as { arc: { width: number } }).arc.width = 196;
    }),
  ).toContainEqual(
    expect.objectContaining({
      message: "An arc's outer radius is at most 200 m",
    }),
  );
  expect(
    withArc((object) => {
      Object.assign((object.visual as { arc: object }).arc, {
        innerRadius: 0.05,
        width: 1,
      });
    }),
  ).toContainEqual(
    expect.objectContaining({
      message: "An arc is at most 16 times as wide as its inner radius",
      path: ["objects", index, "visual", "arc", "width"],
    }),
  );
  // The race finds karts beneath box roofs only.
  expect(
    withArc((object) => {
      object.overhead = true;
    }),
  ).toContainEqual(
    expect.objectContaining({
      message: "Indoor roofs are boxes",
      path: ["objects", index, "visual", "shape"],
    }),
  );
  // A box cannot collide as an arc either.
  const boxAsArc = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
  boxAsArc.objects[0]!.collision = structuredClone(barrier.collision);
  expect(courseDocumentSchema.safeParse(boxAsArc).success).toBe(false);
  // Version five has no arcs: without its other version-six fields, the
  // seed fails as version five only while it keeps them.
  const versionFive = versionSixFallsViewPark();
  versionFive.objects = versionFive.objects.filter(
    (object) => object.lamp !== "tunnel",
  );
  versionFive.objects.forEach((object) => {
    delete object.indoors;
    delete object.overhead;
  });
  expect(() =>
    parseCourseDocument({ ...versionFive, schemaVersion: 5 }),
  ).toThrow();
  versionFive.objects = versionFive.objects.filter(isCoursePrimitiveObject);
  expect(() =>
    parseCourseDocument({ ...versionFive, schemaVersion: 5 }),
  ).not.toThrow();
});

test("draws every drivable surface at its collision top", () => {
  const surfaces = [ROUGH_COURSE_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT].flatMap(
    (document) =>
      document.objects
        .filter(isCoursePrimitiveObject)
        .filter((object) => object.collision?.role === "drivable-surface"),
  );

  expect(surfaces.length).toBeGreaterThan(0);
  for (const object of surfaces) {
    const collision = object.collision!;
    // Elbows collide only as walls, and spheres only as solids.
    if (collision.shape === "elbow" || collision.shape === "sphere") continue;
    const rotation = collision.offset.rotation;
    const collisionHalfHeight =
      collision.shape === "box"
        ? collision.halfExtents.y
        : collision.height * 0.5;

    // Both tops share the entity's local up axis, so tilted ramps compare too.
    expect([rotation.x, rotation.y, rotation.z], object.id).toEqual([0, 0, 0]);
    if (collision.shape === "cylinder")
      expect(collision.axis, object.id).toBe(1);
    expect(
      Math.abs(
        object.visual.scale.y * 0.5 -
          (collision.offset.position.y + collisionHalfHeight),
      ),
      object.id,
    ).toBeLessThanOrEqual(0.001);
  }
});

test("rests every visual-only marking on the drivable surface beneath it", () => {
  for (const document of [ROUGH_COURSE_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT]) {
    expectMarkingsRestOnSurfaces(document);
  }
});

function expectMarkingsRestOnSurfaces(document: CourseDocument) {
  const surfaces = document.objects
    .filter(isCoursePrimitiveObject)
    .filter(
      (object) =>
        object.collision?.role === "drivable-surface" &&
        // Earthworks over a roof lie above it, never beneath a marking.
        !object.overhead &&
        object.transform.rotation.x === 0 &&
        object.transform.rotation.z === 0,
    );
  const markings = document.objects
    .filter(isCoursePrimitiveObject)
    .filter((object) => object.category === "marker");

  expect(markings.length).toBeGreaterThan(0);
  for (const marking of markings) {
    const { position } = marking.transform;
    const top = position.y + marking.visual.scale.y * 0.5;
    const supportTops = surfaces
      .filter((surface) => {
        const yaw = (surface.transform.rotation.y * Math.PI) / 180;
        const dx = position.x - surface.transform.position.x;
        const dz = position.z - surface.transform.position.z;
        const localX = dx * Math.cos(yaw) - dz * Math.sin(yaw);
        const localZ = dx * Math.sin(yaw) + dz * Math.cos(yaw);
        const { x, z } = surface.visual.scale;
        return surface.visual.shape === "box"
          ? Math.abs(localX) <= x * 0.5 && Math.abs(localZ) <= z * 0.5
          : Math.hypot(localX / x, localZ / z) <= 0.5;
      })
      .map(
        (surface) =>
          surface.transform.position.y + surface.visual.scale.y * 0.5,
      );

    // A marking rests on the highest surface beneath it, not a buried one.
    expect(marking.collision, marking.id).toBeNull();
    expect(
      Math.abs(top - Math.max(...supportTops)),
      marking.id,
    ).toBeLessThanOrEqual(0.001);
  }
}

test("keeps every start and recovery pose clear of solid obstacles and water", async () => {
  const engine = await import("playcanvas/build/playcanvas/src/index.js");
  for (const document of [ROUGH_COURSE_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT]) {
    const poses = [
      { id: document.start.id, ...document.start.position },
      ...document.checkpoints.map(({ id, recovery }) => ({
        id,
        ...recovery.position,
      })),
    ];
    // A kart recovered into water would drown again at once.
    const water = getCourseWaterVolumes(document);
    for (const pose of poses) {
      expect(
        isUnderCourseWater(water, { ...pose, y: pose.y + 0.15 }),
        `${pose.id} under water`,
      ).toBe(false);
    }
    for (const object of document.objects) {
      const { collision, visual } = object;
      if (collision?.shape === "arc" && visual.shape === "arc") {
        for (const pose of poses) {
          const local = toObjectFrame(engine, object, { ...pose, y: pose.y + 0.15 });
          const radius = Math.hypot(local.x, local.z);
          const angle =
            (Math.atan2(-local.z, local.x) + 2 * Math.PI) % (2 * Math.PI);
          const { height, innerRadius, sweep, width } = visual.arc;
          const inside =
            radius >= innerRadius &&
            radius <= innerRadius + width &&
            local.y >= 0 &&
            local.y <= height &&
            angle <= (sweep * Math.PI) / 180;
          expect(inside, `${pose.id} inside ${object.id}`).toBe(false);
        }
        continue;
      }
      if (collision?.role !== "solid-obstacle" || collision.shape !== "box") {
        continue;
      }
      for (const pose of poses) {
        // A kart's body sits just above its pose.
        const local = toObjectFrame(engine, object, { ...pose, y: pose.y + 0.15 });
        const inside = (["x", "y", "z"] as const).every(
          (axis) =>
            Math.abs(local[axis] - collision.offset.position[axis]) <
            collision.halfExtents[axis],
        );
        expect(inside, `${pose.id} inside ${object.id}`).toBe(false);
      }
    }
  }
});

function toObjectFrame(
  engine: Pick<typeof pc, "Quat" | "Vec3">,
  object: CourseDocument["objects"][number],
  point: { x: number; y: number; z: number },
) {
  const { position, rotation } = object.transform;
  const local = new engine.Quat()
    .setFromEulerAngles(rotation.x, rotation.y, rotation.z)
    .invert()
    .transformVector(
      new engine.Vec3(
        point.x - position.x,
        point.y - position.y,
        point.z - position.z,
      ),
    );
  return { x: local.x, y: local.y, z: local.z };
}

test("validates doors, the lamps they switch, and the parts they carry", () => {
  const index = (id: string) =>
    FALLS_VIEW_PARK_DOCUMENT.objects.findIndex((object) => object.id === id);
  const door = index("tunnel-door-4");
  const handle = index("tunnel-door-4-handle");
  const lintel = index("tunnel-door-4-lintel");
  const issuePaths = (edit: (document: CourseDocument) => void) => {
    const document = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
    edit(document);
    return courseDocumentSchema
      .safeParse(document)
      .error?.issues.map(({ path }) => path);
  };

  expect(issuePaths(() => {})).toBeUndefined();
  // The latched first version stays valid for the revisions that race it.
  expect(
    issuePaths((document) => (document.objects[door]!.door!.type.version = 1)),
  ).toBeUndefined();
  expect(
    issuePaths((document) => (document.objects[door]!.door!.type.version = 3)),
  ).toContainEqual(["objects", door, "door", "type"]);
  expect(
    issuePaths((document) => (document.objects[door]!.door!.type.id = "door.oak")),
  ).toContainEqual(["objects", door, "door", "type"]);
  expect(
    issuePaths((document) => (document.objects[door]!.collision = null)),
  ).toContainEqual(["objects", door, "door"]);
  expect(
    issuePaths(
      (document) => (document.objects[door]!.door!.lamp = "tunnel-door-4-lintel"),
    ),
  ).toContainEqual(["objects", door, "door", "lamp"]);
  expect(
    issuePaths(
      (document) => (document.objects[handle]!.attachedTo = "tunnel-door-4-lintel"),
    ),
  ).toContainEqual(["objects", handle, "attachedTo"]);
  expect(
    issuePaths((document) => {
      document.objects[handle]!.collision = structuredClone(
        document.objects[lintel]!.collision,
      );
    }),
  ).toContainEqual(["objects", handle, "attachedTo"]);
  // Version eleven has no doors, and a version-eleven course, with its
  // kits, signs, and elbows, upgrades unchanged.
  expect(() =>
    parseCourseDocument({ ...FALLS_VIEW_PARK_DOCUMENT, schemaVersion: 11 }),
  ).toThrow();
  const legacy = versionElevenFallsViewPark();
  expect(parseCourseDocument({ ...legacy, schemaVersion: 11 })).toEqual(legacy);
});

test("validates posters: a known print on a thin board of its shape", () => {
  const poster = FALLS_VIEW_PARK_DOCUMENT.objects.findIndex(
    (object) => object.id === "tunnel-store-room-poster",
  );
  const issuePaths = (edit: (object: CourseDocument["objects"][number]) => void) => {
    const document = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
    edit(document.objects[poster]!);
    return courseDocumentSchema
      .safeParse(document)
      .error?.issues.map(({ path }) => path);
  };

  expect(FALLS_VIEW_PARK_DOCUMENT.objects[poster]!.poster).toEqual({
    id: "poster.lucky-lady",
    version: 1,
  });
  expect(issuePaths(() => {})).toBeUndefined();
  expect(issuePaths((object) => (object.poster!.version = 2))).toContainEqual([
    "objects",
    poster,
    "poster",
  ]);
  for (const edit of [
    (object: CourseDocument["objects"][number]) => {
      if (object.visual.shape !== "arc") object.visual.scale.x = 0.841;
    },
    (object: CourseDocument["objects"][number]) => {
      if (object.visual.shape !== "arc") object.visual.scale.z = 0.02;
    },
    (object: CourseDocument["objects"][number]) => (object.sign = "A1"),
  ]) {
    expect(issuePaths(edit)).toContainEqual(["objects", poster, "poster"]);
  }
});

test("serializes the seeds deterministically and round trips without changes", () => {
  for (const seed of ["rough-course.v16.json", "falls-view-park.v16.json"]) {
    const source = readFileSync(
      join(process.cwd(), "src/game/course", seed),
      "utf8",
    );
    const document = parseCourseDocument(JSON.parse(source));

    expect(serializeCourseDocument(document)).toBe(source);
    expect(parseCourseDocument(JSON.parse(source))).toEqual(document);
  }
  expect(serializeCourseDocument(ROUGH_COURSE_DOCUMENT)).toBe(
    readFileSync(
      join(process.cwd(), "src/game/course/rough-course.v16.json"),
      "utf8",
    ),
  );
});

test("normalizes version-one course data without mutating the stored input", () => {
  const input = createVersionOneSeed();
  const storedInput = structuredClone(input);
  const normalized = parseCourseDocument(input);

  // Version one derives recovery poses and the start gate; the seed authors
  // lane-following recoveries and a wider start gate instead.
  const withoutDerived = (document: typeof ROUGH_COURSE_DOCUMENT) => ({
    ...document,
    objects: document.objects.map((object) => ({
      ...object,
      collision: object.collision
        ? { ...object.collision, surfaceMaterial: null }
        : null,
    })),
    checkpoints: document.checkpoints.map((checkpoint) => ({
      ...checkpoint,
      recovery: null,
    })),
    start: { ...document.start, gateHalfExtents: null, spawnDistance: null },
  });

  expect(input).toEqual(storedInput);
  expect(normalized.start.spawnDistance).toBe(0);
  expect(withoutDerived(normalized)).toEqual(
    withoutDerived(ROUGH_COURSE_DOCUMENT),
  );
  expect(normalized.schemaVersion).toBe(16);
});

test("normalizes a valid one-checkpoint version-one course", () => {
  const input = createVersionOneSeed();
  input.checkpoints = [input.checkpoints[0]];
  const storedInput = structuredClone(input);

  const normalized = parseCourseDocument(input);

  expect(input).toEqual(storedInput);
  expect(normalized.checkpoints).toHaveLength(1);
  expect(normalized.checkpoints[0]).toMatchObject({
    forward: { x: -1, y: 0, z: 0 },
    recovery: { position: { x: -28, y: 0, z: 8 } },
  });
  // A lone checkpoint's recovery faces back toward the start.
  expect(normalized.checkpoints[0].recovery.rotation.y).toBeCloseTo(
    (Math.atan2(-28, 8) * 180) / Math.PI,
  );
});

test("aligns legacy diagonal version-two directions to the full gate face", () => {
  const input = createVersionTwoSeed();
  const diagonal = Math.SQRT1_2;
  input.checkpoints[0].forward = { x: -diagonal, y: 0, z: diagonal };
  const storedInput = structuredClone(input);

  const normalized = parseCourseDocument(input);

  expect(input).toEqual(storedInput);
  expect(normalized.checkpoints[0].forward).toEqual({ x: 0, y: 0, z: 1 });
});

test("rejects non-normalized checkpoint directions", () => {
  const input = cloneSeed();
  input.checkpoints[0].forward.x = -2;

  const result = courseDocumentSchema.safeParse(input);

  expect(result.success).toBe(false);
  expect(result.error?.issues).toContainEqual(
    expect.objectContaining({
      message: "Checkpoint forward direction must be normalized",
      path: ["checkpoints", 0, "forward"],
    }),
  );
});

test("rejects unknown fields with an exact path", () => {
  const input = cloneSeed() as typeof ROUGH_COURSE_DOCUMENT & {
    engineEntityGuid?: string;
  };
  input.engineEntityGuid = "runtime-only";

  const result = courseDocumentSchema.safeParse(input);

  expect(result.success).toBe(false);
  expect(result.error?.issues).toContainEqual(
    expect.objectContaining({
      code: "unrecognized_keys",
      keys: ["engineEntityGuid"],
      path: [],
    }),
  );
});

test("rejects duplicate stable IDs across document sections", () => {
  const input = cloneSeed();
  input.checkpoints[0].id = input.start.id;

  const result = courseDocumentSchema.safeParse(input);

  expect(result.success).toBe(false);
  expect(result.error?.issues).toContainEqual(
    expect.objectContaining({
      message: expect.stringContaining("Duplicate stable ID"),
      path: ["checkpoints", 0, "id"],
    }),
  );
});

test("rejects non-contiguous checkpoint order", () => {
  const input = cloneSeed();
  input.checkpoints[2].order = 8;

  const result = courseDocumentSchema.safeParse(input);

  expect(result.success).toBe(false);
  expect(result.error?.issues).toContainEqual(
    expect.objectContaining({
      message: expect.stringContaining("expected 3"),
      path: ["checkpoints", 2, "order"],
    }),
  );
});

test("rejects non-positive primitive dimensions", () => {
  const input = cloneSeed();
  const ground = input.objects[0]!;
  if (ground.visual.shape === "arc") throw new Error("Expected a box");
  ground.visual.scale.x = 0;

  const result = courseDocumentSchema.safeParse(input);

  expect(result.success).toBe(false);
  expect(result.error?.issues).toContainEqual(
    expect.objectContaining({
      path: ["objects", 0, "visual", "scale", "x"],
    }),
  );
});

test("preserves a complete non-yaw start transform for runtime consumption", () => {
  const input = cloneSeed();
  input.start.position = { x: 3, y: 1.25, z: -4 };
  input.start.rotation = { x: 8, y: 123, z: -6 };
  input.start.spawnDistance = 0;
  const document = parseCourseDocument(input);

  expect(getCourseStartTransform(document)).toEqual({
    position: { x: 3, y: 1.25, z: -4 },
    rotation: { x: 8, y: 123, z: -6 },
  });
});

test("spawns the seed kart behind the start gate along its heading", () => {
  const spawn = getCourseStartTransform(ROUGH_COURSE_DOCUMENT);
  const gate = ROUGH_COURSE_DOCUMENT.start;

  // The seed start faces -x, so behind the gate is +x.
  expect(gate.rotation).toEqual({ x: 0, y: 90, z: 0 });
  expect(spawn.position.x - gate.position.x).toBeCloseTo(gate.spawnDistance);
  expect(spawn.position.z).toBeCloseTo(gate.position.z);
  expect(gate.spawnDistance).toBeGreaterThan(0);
});

test("rejects oversized cylinder collision dimensions at exact paths", () => {
  const oversizedRadius = cloneSeed();
  const radiusCollision = oversizedRadius.objects.find(
    (object) => object.id === "obstacle-barrel-a",
  )?.collision;

  if (radiusCollision?.shape !== "cylinder") {
    throw new Error("Expected the seed barrel to use cylinder collision");
  }

  radiusCollision.radius = 10_001;
  const radiusResult = courseDocumentSchema.safeParse(oversizedRadius);

  expect(radiusResult.success).toBe(false);
  expect(radiusResult.error?.issues).toContainEqual(
    expect.objectContaining({
      path: [
        "objects",
        oversizedRadius.objects.findIndex(
          (object) => object.id === "obstacle-barrel-a",
        ),
        "collision",
        "radius",
      ],
    }),
  );

  const oversizedHeight = cloneSeed();
  const heightCollision = oversizedHeight.objects.find(
    (object) => object.id === "obstacle-barrel-a",
  )?.collision;

  if (heightCollision?.shape !== "cylinder") {
    throw new Error("Expected the seed barrel to use cylinder collision");
  }

  heightCollision.height = 10_001;
  const heightResult = courseDocumentSchema.safeParse(oversizedHeight);

  expect(heightResult.success).toBe(false);
  expect(heightResult.error?.issues).toContainEqual(
    expect.objectContaining({
      path: [
        "objects",
        oversizedHeight.objects.findIndex(
          (object) => object.id === "obstacle-barrel-a",
        ),
        "collision",
        "height",
      ],
    }),
  );
});

test("normalizes v2 to standard surfaces without inferring physics from visuals", () => {
  const input = createVersionTwoSeed();
  const stored = structuredClone(input);
  const normalized = parseCourseDocument(input);
  expect(normalized.schemaVersion).toBe(16);
  // Legacy karts keep spawning on the start gate.
  expect(normalized.start.spawnDistance).toBe(0);
  for (const object of normalized.objects) {
    if (object.collision)
      expect(object.collision.surfaceMaterial).toEqual({
        id: "surface.standard-course",
        version: 1,
      });
  }
  expect(input).toEqual(stored);
  expect(
    parseCourseDocument(JSON.parse(serializeCourseDocument(input))),
  ).toEqual(normalized);
});

test("rejects missing and unsupported v3 surface identities", () => {
  for (const surfaceMaterial of [
    undefined,
    { id: "surface.short-grass", version: 99 },
    { id: "ground", version: 1 },
  ]) {
    const input = cloneSeed();
    Object.assign(input.objects[0].collision!, { surfaceMaterial });
    expect(courseDocumentSchema.safeParse(input).success).toBe(false);
  }
});

test("adds the nursery's finishes and planted beds in schema version seven", () => {
  // Version six upgrades unchanged.
  const versionSix = versionSixFallsViewPark();
  expect(parseCourseDocument({ ...versionSix, schemaVersion: 6 })).toEqual(
    versionSix,
  );

  const block = FALLS_VIEW_PARK_DOCUMENT.objects
    .filter(isCoursePrimitiveObject)
    .find((object) => object.collision?.role === "solid-obstacle" && !object.lamp && !object.indoors && !object.overhead)!;
  const bed = {
    ...structuredClone(block),
    id: "nursery-bed",
    planting: { across: 1.5, along: 1.2 },
    visual: { material: "mulch" as const, scale: { x: 6, y: 0.2, z: 6 }, shape: "box" as const },
  };
  const planted = structuredClone(versionSix);
  planted.objects.push(bed, {
    ...structuredClone(block),
    id: "nursery-hedge",
    visual: { material: "hedge", scale: { x: 1.2, y: 2.4, z: 6 }, shape: "box" },
  });
  expect(parseCourseDocument(planted)).toEqual(planted);
  expect(
    parseCourseDocument(JSON.parse(serializeCourseDocument(planted))),
  ).toEqual(planted);
  // Rows of five 1.2 m apart, four rows 1.5 m apart.
  expect(countCourseTrees(planted)).toBe(20);
  // The new finishes and planting are version seven's.
  expect(() => parseCourseDocument({ ...planted, schemaVersion: 6 })).toThrow();

  const issuePath = (document: CourseDocument) =>
    courseDocumentSchema
      .safeParse(document)
      .error?.issues.map(({ path }) => path);
  const index = planted.objects.length - 2;
  for (const mutate of [
    (object: CourseDocument["objects"][number]) => (object.lamp = "floodlight"),
    (object: CourseDocument["objects"][number]) => (object.indoors = true),
    (object: CourseDocument["objects"][number]) => (object.overhead = true),
    (object: CourseDocument["objects"][number]) =>
      (object.visual = { ...bed.visual, shape: "cylinder" }),
  ]) {
    const invalid = structuredClone(planted);
    mutate(invalid.objects[index]!);
    expect(issuePath(invalid)).toContainEqual(["objects", index, "planting"]);
  }

  // A course holds at most two thousand trees.
  const crowded = structuredClone(planted);
  crowded.objects[index]!.planting = { across: 0.5, along: 0.5 };
  crowded.objects[index]!.visual = {
    ...bed.visual,
    scale: { x: 30, y: 0.2, z: 20 },
  };
  expect(countCourseTrees(crowded)).toBeGreaterThan(COURSE_TREE_LIMIT);
  expect(issuePath(crowded)).toContainEqual(["objects"]);

  // Hedges are outdoor boxes, and their leaves are bounded.
  const hedgeIndex = planted.objects.length - 1;
  const indoorHedge = structuredClone(planted);
  indoorHedge.objects[hedgeIndex]!.indoors = true;
  expect(issuePath(indoorHedge)).toContainEqual([
    "objects",
    hedgeIndex,
    "visual",
    "material",
  ]);
  const vastHedge = structuredClone(planted);
  vastHedge.objects[hedgeIndex]!.visual = {
    material: "hedge",
    scale: { x: 1.2, y: 5, z: 300 },
    shape: "box",
  };
  expect(countCourseHedgeSprays(vastHedge)).toBeGreaterThan(COURSE_HEDGE_SPRAY_LIMIT);
  expect(issuePath(vastHedge)).toContainEqual(["objects"]);
});

test("adds water and work lights in schema version eight", () => {
  // Version seven upgrades unchanged.
  const versionSeven = versionSevenFallsViewPark();
  expect(parseCourseDocument({ ...versionSeven, schemaVersion: 7 })).toEqual(versionSeven);

  const housing = versionTenFallsViewPark().objects.find(
    (object) => object.lamp === "tunnel",
  )!;
  const workLight = (index: number) => ({
    ...structuredClone(housing),
    id: `work-light-${index}`,
    lamp: "work" as const,
  });
  const water = {
    ...structuredClone(housing),
    collision: null,
    id: "test-water",
    visual: { material: "water" as const, scale: { x: 6, y: 0.3, z: 3 }, shape: "box" as const },
  };
  delete water.indoors;
  delete water.lamp;
  // Falls View Park without its own water and work lights, given new ones.
  const wet = versionSevenFallsViewPark();
  wet.objects.push(workLight(1), water);
  expect(parseCourseDocument(wet)).toEqual(wet);
  expect(parseCourseDocument(JSON.parse(serializeCourseDocument(wet)))).toEqual(wet);
  // Water and work lights are version eight's.
  expect(() => parseCourseDocument({ ...wet, schemaVersion: 7 })).toThrow();

  const issuePath = (document: CourseDocument) =>
    courseDocumentSchema
      .safeParse(document)
      .error?.issues.map(({ path }) => path);

  // Work lights stand indoors, and share the tunnel lamps' limit.
  const outdoorWorkLight = structuredClone(wet);
  const lightIndex = wet.objects.length - 2;
  delete outdoorWorkLight.objects[lightIndex]!.indoors;
  expect(issuePath(outdoorWorkLight)).toContainEqual(["objects", lightIndex, "indoors"]);
  const crowded = versionSevenFallsViewPark();
  const indoorLamps = countCourseIndoorLamps(crowded);
  crowded.objects.push(
    ...Array.from({ length: COURSE_INDOOR_LAMP_LIMIT - indoorLamps }, (_, index) =>
      workLight(index),
    ),
  );
  expect(courseDocumentSchema.safeParse(crowded).success).toBe(true);
  crowded.objects.push(workLight(99));
  expect(issuePath(crowded)).toContainEqual(["objects"]);
  // Version eight makes room for twenty indoor lamps; earlier versions keep
  // sixteen.
  const seventeen = versionSevenFallsViewPark();
  seventeen.objects.push(
    ...Array.from({ length: 17 - countCourseIndoorLamps(seventeen) }, (_, index) => ({
      ...structuredClone(housing),
      id: `extra-tunnel-lamp-${index}`,
    })),
  );
  expect(parseCourseDocument(seventeen)).toEqual(seventeen);
  expect(() => parseCourseDocument({ ...seventeen, schemaVersion: 7 })).toThrow(
    "16 indoor lamps",
  );
  const versionSix = versionSixFallsViewPark();
  versionSix.objects.push(...seventeen.objects.filter(({ id }) => id.startsWith("extra-tunnel-lamp-")));
  expect(countCourseIndoorLamps(versionSix)).toBe(17);
  expect(() => parseCourseDocument({ ...versionSix, schemaVersion: 6 })).toThrow(
    "16 indoor lamps",
  );

  // Water is an outdoor box that never collides.
  const waterIndex = wet.objects.length - 1;
  for (const mutate of [
    (object: CourseDocument["objects"][number]) =>
      (object.collision = structuredClone(
        FALLS_VIEW_PARK_DOCUMENT.objects.find(({ collision }) => collision?.shape === "box")!
          .collision,
      )),
    (object: CourseDocument["objects"][number]) => (object.indoors = true),
    (object: CourseDocument["objects"][number]) => (object.overhead = true),
    (object: CourseDocument["objects"][number]) =>
      (object.visual = { ...water.visual, shape: "cylinder" }),
  ]) {
    const invalid = structuredClone(wet);
    mutate(invalid.objects[waterIndex]!);
    expect(issuePath(invalid)).toContainEqual(["objects", waterIndex, "visual", "material"]);
  }
});

test("parks bicycles only in schema version eight, as upright boxes", () => {
  const bicycles = FALLS_VIEW_PARK_DOCUMENT.objects.filter(
    (object) => object.bicycle,
  );
  expect(bicycles.map(({ bicycle }) => bicycle).sort()).toEqual([
    "bmx",
    "hardtail",
  ]);

  // Bicycles are version eight's.
  const versionSeven = versionSevenFallsViewPark();
  const parked = structuredClone(versionSeven);
  parked.objects.push(structuredClone(bicycles[0]!));
  expect(parseCourseDocument(parked)).toEqual(parked);
  expect(() => parseCourseDocument({ ...parked, schemaVersion: 7 })).toThrow();

  // A bicycle is an upright outdoor box, which itself never collides.
  const index = parked.objects.length - 1;
  const wall = FALLS_VIEW_PARK_DOCUMENT.objects.find(
    ({ collision }) => collision?.shape === "box",
  )!;
  for (const mutate of [
    (object: CourseDocument["objects"][number]) =>
      (object.collision = structuredClone(wall.collision)),
    (object: CourseDocument["objects"][number]) =>
      (object.transform.rotation.z = 10),
    (object: CourseDocument["objects"][number]) => (object.indoors = true),
    (object: CourseDocument["objects"][number]) => (object.lamp = "floodlight"),
    (object: CourseDocument["objects"][number]) =>
      (object.visual.material = "hedge"),
  ]) {
    const invalid = structuredClone(parked);
    mutate(invalid.objects[index]!);
    expect(
      courseDocumentSchema
        .safeParse(invalid)
        .error?.issues.map(({ path }) => path),
    ).toContainEqual(["objects", index, "bicycle"]);
  }
});


test("upgrades v8 unchanged and bounds outdoor street lamps in v9", () => {
  const legacy = versionNineFallsViewPark();
  legacy.objects = legacy.objects.filter((o) => o.lamp !== "street");
  expect(parseCourseDocument({ ...legacy, schemaVersion: 8 })).toEqual(legacy);
  const street = FALLS_VIEW_PARK_DOCUMENT.objects.find(
    (o) => o.lamp === "street",
  )!;
  expect(() =>
    parseCourseDocument({ ...versionNineFallsViewPark(), schemaVersion: 8 }),
  ).toThrow();
  const full = structuredClone(legacy);
  for (let i = 0; i < COURSE_STREET_LAMP_LIMIT; i++)
    full.objects.push({ ...structuredClone(street), id: `street-${i}` });
  expect(parseCourseDocument(full)).toEqual(full);
  expect(() =>
    parseCourseDocument({
      ...full,
      objects: [...full.objects, { ...street, id: "street-extra" }],
    }),
  ).toThrow("8 street lamps");
  for (const change of [
    { indoors: true },
    { overhead: true },
    { visual: { ...street.visual, shape: "box" } },
  ]) {
    expect(() =>
      parseCourseDocument({
        ...legacy,
        objects: [...legacy.objects, { ...street, ...change }],
      }),
    ).toThrow();
  }
});


test("connects both return-turn kerbs to the downhill and return straight", () => {
  for (const [side, start, end] of [
    ["outer", [-49, -47.325], [-58.325, -38]],
    ["inner", [-49, -42.675], [-53.675, -38]],
  ] as const) {
    const object = FALLS_VIEW_PARK_DOCUMENT.objects.find(
      (o) => o.id === `return-turn-kerb-${side}`,
    )!;
    if (object.visual.shape !== "arc")
      throw new Error("Expected a curved kerb");
    const { innerRadius, width, sweep } = object.visual.arc;
    const radius = innerRadius + width / 2;
    for (const [angle, expected] of [
      [0, start],
      [sweep, end],
    ] as const) {
      const radians = (angle * Math.PI) / 180;
      const offset = rotateCourseDirection(
        { x: radius * Math.cos(radians), y: 0, z: -radius * Math.sin(radians) },
        { x: 0, y: 0, z: 0 },
        object.transform.rotation,
      );
      expect(object.transform.position.x + offset.x).toBeCloseTo(
        expected[0],
        5,
      );
      expect(object.transform.position.z + offset.z).toBeCloseTo(
        expected[1],
        5,
      );
    }
  }
});

test("meets the downhill's kerbs flush with the walls and barriers beside them", () => {
  const find = (id: string) =>
    FALLS_VIEW_PARK_DOCUMENT.objects.find((object) => object.id === id)!;
  // A corner of an object's collision box, in the world's plan.
  const corner = (object: CourseObject, along: 1 | -1, across: 1 | -1) => {
    if (object.collision?.shape !== "box") throw new Error("Expected a box");
    const { halfExtents, offset } = object.collision;
    expect(offset.rotation).toEqual({ x: 0, y: 0, z: 0 });
    const local = {
      x: offset.position.x + along * halfExtents.x,
      y: 0,
      z: offset.position.z + across * halfExtents.z,
    };
    const turned = rotateCourseDirection(
      local,
      { x: 0, y: 0, z: 0 },
      object.transform.rotation,
    );
    return {
      x: object.transform.position.x + turned.x,
      z: object.transform.position.z + turned.z,
    };
  };

  type Point = { x: number; z: number };
  // How far a point lies from the line through a and b.
  const offLine = (point: Point, a: Point, b: Point) =>
    Math.abs(
      (b.x - a.x) * (point.z - a.z) - (b.z - a.z) * (point.x - a.x),
    ) / Math.hypot(b.x - a.x, b.z - a.z);

  // Each crowd barrier's road face ends on its return-turn kerb's road
  // corner, where the kerb ends.
  for (const [barrierId, kerbId, face, edge] of [
    ["downhill-barrier-east-27-plank", "return-turn-kerb-inner", -1, 1],
    ["downhill-barrier-west-26-plank", "return-turn-kerb-outer", 1, 0],
  ] as const) {
    const kerb = find(kerbId);
    if (kerb.visual.shape !== "arc") throw new Error("Expected a curved kerb");
    // It collides as drawn, within the arc's collision tolerance.
    expect(kerb.collision).toMatchObject({ role: "solid-obstacle", shape: "arc" });
    const { innerRadius, sweep, width } = kerb.visual.arc;
    const radius = innerRadius + edge * width;
    const end = rotateCourseDirection(
      {
        x: radius * Math.cos((sweep * Math.PI) / 180),
        y: 0,
        z: -radius * Math.sin((sweep * Math.PI) / 180),
      },
      { x: 0, y: 0, z: 0 },
      kerb.transform.rotation,
    );
    const kerbCorner = {
      x: kerb.transform.position.x + end.x,
      z: kerb.transform.position.z + end.z,
    };
    const barrier = find(barrierId);
    const tip = corner(barrier, 1, face);
    expect(
      offLine(kerbCorner, corner(barrier, -1, face), tip),
      barrierId,
    ).toBeLessThan(0.001);
    expect(
      Math.hypot(tip.x - kerbCorner.x, tip.z - kerbCorner.z),
      barrierId,
    ).toBeLessThan(0.002);
  }
  // Nothing joins them.
  expect(
    FALLS_VIEW_PARK_DOCUMENT.objects.filter(({ id }) =>
      /^return-turn-(join|seal)-/.test(id),
    ),
  ).toEqual([]);

  // Each first kerb leaving the stream bridge runs its road face from its
  // wall's road corner to the next kerb's.
  for (const [side, face] of [
    ["left", 1],
    ["right", -1],
  ] as const) {
    const kerb = find(`downhill-kerb-${side}-1`);
    const north = corner(kerb, face, 1);
    const south = corner(kerb, face, -1);
    const wall = corner(find(`stream-bridge-wall-${side[0]}`), 1, face);
    const next = corner(find(`downhill-kerb-${side}-2`), face, 1);
    for (const [label, point] of [
      ["wall", wall],
      ["kerb 2", next],
    ] as const) {
      expect(offLine(point, north, south), `${side} ${label}`).toBeLessThan(
        0.001,
      );
    }
    // It reaches a little under the wall's end and into kerb 2: no gap,
    // and no tail standing out past kerb 2's face.
    expect(north.z - wall.z, side).toBeGreaterThan(0);
    expect(north.z - wall.z, side).toBeLessThan(0.03);
    expect(next.z - south.z, side).toBeGreaterThan(0);
    expect(next.z - south.z, side).toBeLessThan(0.03);
  }
});

test("upgrades v9 unchanged and places a course in its clearing in v10", () => {
  const legacy = versionNineFallsViewPark();
  expect(parseCourseDocument({ ...legacy, schemaVersion: 9 })).toEqual(legacy);
  expect(() =>
    parseCourseDocument({ ...FALLS_VIEW_PARK_DOCUMENT, schemaVersion: 9 }),
  ).toThrow();

  // Falls View Park's footprint is its perimeter walls' outer faces.
  const walls = FALLS_VIEW_PARK_DOCUMENT.objects.filter((o) =>
    o.id.startsWith("perimeter-wall-"),
  );
  const faces = walls.flatMap(({ transform: { position }, visual }) =>
    visual.shape === "arc"
      ? []
      : [
          { x: position.x - visual.scale.x / 2, z: position.z - visual.scale.z / 2 },
          { x: position.x + visual.scale.x / 2, z: position.z + visual.scale.z / 2 },
        ],
  );
  expect(FALLS_VIEW_PARK_DOCUMENT.enclosure.clearing?.footprint).toEqual({
    max: { x: Math.max(...faces.map((f) => f.x)), z: Math.max(...faces.map((f) => f.z)) },
    min: { x: Math.min(...faces.map((f) => f.x)), z: Math.min(...faces.map((f) => f.z)) },
  });

  // The walls retain the park down to the floor, which lies at most
  // 0.9 m below its ground.
  for (const wall of walls) {
    const bottom = wall.transform.position.y - (wall.visual.shape === "arc" ? 0 : wall.visual.scale.y / 2);
    expect(bottom).toBeLessThan(-FALLS_VIEW_PARK_DOCUMENT.enclosure.placement.height);
  }

  const issues = (change: (document: typeof legacy) => void) => {
    const document = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
    change(document);
    return courseDocumentSchema.safeParse(document).error?.issues ?? [];
  };
  expect(issues(() => {})).toEqual([]);
  expect(
    issues((document) => {
      document.enclosure.clearing!.footprint.min.x = 150;
    }),
  ).toContainEqual(expect.objectContaining({ path: ["enclosure", "clearing", "footprint"] }));
  expect(
    issues((document) => {
      document.enclosure.clearing!.footprint.max.z = 190;
    }),
  ).toContainEqual(expect.objectContaining({ path: ["enclosure", "clearing", "footprint"] }));
  expect(
    issues((document) => {
      document.enclosure.placement.heading = 45;
    }),
  ).toContainEqual(expect.objectContaining({ path: ["enclosure", "placement", "heading"] }));

  // Outdoor earthworks over a roof may support karts from version ten;
  // an indoor roof never does.
  const berm = FALLS_VIEW_PARK_DOCUMENT.objects.findIndex(
    (o) => o.overhead && !o.indoors && o.collision?.role === "drivable-surface",
  );
  expect(berm).toBeGreaterThanOrEqual(0);
  expect(() =>
    parseCourseDocument({
      ...versionNineFallsViewPark(),
      objects: versionTenFallsViewPark().objects,
      schemaVersion: 9,
    }),
  ).toThrow("Overhead objects collide only as solid obstacles");
  expect(
    issues((document) => {
      document.objects[berm]!.indoors = true;
    }),
  ).toContainEqual(expect.objectContaining({ path: ["objects", berm, "collision", "role"] }));
});

test("upgrades v10 unchanged and draws each crowd barrier as one kit in v11", () => {
  const legacy = versionTenFallsViewPark();
  expect(parseCourseDocument({ ...legacy, schemaVersion: 10 })).toEqual(legacy);
  expect(() =>
    parseCourseDocument({ ...FALLS_VIEW_PARK_DOCUMENT, schemaVersion: 10 }),
  ).toThrow();
  // Version eleven also adds the kerb finish.
  const kerbs = FALLS_VIEW_PARK_DOCUMENT.objects.filter((o) => o.visual.material === "kerb");
  expect(kerbs.length).toBeGreaterThan(0);
  const legacyKerb = versionTenFallsViewPark();
  legacyKerb.objects.find((o) => o.id === kerbs[0]!.id)!.visual.material = "kerb";
  expect(() => parseCourseDocument({ ...legacyKerb, schemaVersion: 10 })).toThrow();

  // Each panel is its kick plank, which collides as the panel its frame
  // fills, as deep as the thinnest solid obstacle kart physics allows, with
  // its frame drawn about it.
  expect(COURSE_THINNEST_SOLID_OBSTACLE).toBe(2 * KART_SUBSTEP_POLICY.maximumPointTravelPerSubstep);
  const barriers = FALLS_VIEW_PARK_DOCUMENT.objects.filter((o) => o.kit === "crowd-barrier");
  expect(barriers.length).toBeGreaterThan(0);
  expect(FALLS_VIEW_PARK_DOCUMENT.objects.length).toBeLessThanOrEqual(COURSE_EDITOR_OBJECT_LIMIT);
  for (const barrier of barriers) {
    if (barrier.visual.shape !== "box" || barrier.collision?.shape !== "box") {
      throw new Error(`${barrier.id} is a box colliding as a box`);
    }
    expect(barrier.collision.role).toBe("solid-obstacle");
    const panel = getCrowdBarrierCollisionBox(barrier.visual.scale);
    for (const axis of ["x", "y", "z"] as const) {
      // The seed keeps six decimal places.
      expect(barrier.collision.halfExtents[axis], barrier.id).toBeCloseTo(panel.halfExtents[axis], 5);
      expect(barrier.collision.offset.position[axis], barrier.id).toBeCloseTo(panel.center[axis], 5);
    }
    // The frame's uprights and rails reach the collider's ends and top,
    // and the collider is no deeper than physics needs.
    const frame = getCrowdBarrierFrameBoxes(barrier.visual.scale).filter(
      ({ size }) => size.y > 0.02,
    );
    for (const axis of ["x", "y"] as const) {
      const reach = Math.max(...frame.map(({ center, size }) => center[axis] + size[axis] / 2));
      expect(panel.center[axis] + panel.halfExtents[axis], `${barrier.id} ${axis}`).toBeCloseTo(
        reach,
        6,
      );
    }
    expect(panel.halfExtents.z * 2).toBeCloseTo(COURSE_THINNEST_SOLID_OBSTACLE, 9);
  }

  const issues = (change: (object: CourseDocument["objects"][number]) => void) => {
    const document = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
    const index = document.objects.findIndex((o) => o.kit === "crowd-barrier");
    change(document.objects[index]!);
    return (courseDocumentSchema.safeParse(document).error?.issues ?? []).map(
      (issue) => issue.path.join("."),
    );
  };
  const index = FALLS_VIEW_PARK_DOCUMENT.objects.findIndex((o) => o.kit === "crowd-barrier");
  expect(issues(() => {})).toEqual([]);
  expect(issues((object) => (object.transform.rotation.x = 5))).toContain(
    `objects.${index}.kit`,
  );
  // A yaw past ±90° may read as (180, 180 − y, 180), still upright.
  expect(
    issues((object) => (object.transform.rotation = { x: 180, y: 60, z: 180 })),
  ).toEqual([]);
  expect(issues((object) => (object.overhead = true))).toContain(`objects.${index}.kit`);
});

test("letters signs, bevels solids, and draws handwheels in v11 only", () => {
  const objects = FALLS_VIEW_PARK_DOCUMENT.objects;
  // The store room's own signs are its fittings, not the course's.
  const signs = objects.filter(
    (o) => o.sign !== undefined && !o.id.startsWith("tunnel-store-room-"),
  );
  expect(signs.map((o) => o.sign)).toEqual([
    "1",
    "2",
    "3",
    "4",
    "MAX 3.1m",
    "MAX 3.1m",
  ]);
  expect(objects.filter((o) => o.kit === "handwheel")).toHaveLength(3);
  // Both mains bend into the wall at each end.
  expect(objects.filter((o) => o.kit === "elbow").map((o) => o.id).sort()).toEqual([
    "tunnel-fire-main-elbow-east",
    "tunnel-fire-main-elbow-west",
    "tunnel-water-main-elbow-east",
    "tunnel-water-main-elbow-west",
  ]);
  expect(
    objects.filter((o) => o.visual.shape !== "arc" && o.visual.bevel).length,
  ).toBeGreaterThan(0);

  // Each change, made to a copy of the named object, and the paths it fails.
  const issues = (id: string, change: (object: CourseDocument["objects"][number]) => void) => {
    const document = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
    const index = document.objects.findIndex((o) => o.id === id);
    change(document.objects[index]!);
    return (courseDocumentSchema.safeParse(document).error?.issues ?? []).map((issue) =>
      issue.path.slice(2).join("."),
    );
  };
  const sign = "tunnel-portal-north-height-sign";
  const setScale = (object: CourseDocument["objects"][number], scale: Partial<Record<"x" | "y" | "z", number>>) => {
    if (object.visual.shape === "arc") throw new Error("Expected a primitive");
    Object.assign(object.visual.scale, scale);
  };
  expect(issues(sign, () => {})).toEqual([]);
  // Letters, digits, spaces, full stops, and hyphens; at most 12; not blank.
  expect(issues(sign, (o) => (o.sign = "No-12 3.4m.x"))).toEqual([]);
  for (const text of ["MAX 3.1m!", "   ", "", " 1", "1 ", "Thirteen char"]) {
    expect(issues(sign, (o) => (o.sign = text))).toContain("sign");
  }
  // Long text is refused by its length alone, before its pattern is read.
  const long = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
  long.objects.find((o) => o.id === sign)!.sign = "1 ".repeat(20_000);
  expect(courseDocumentSchema.safeParse(long).error?.issues.map(({ code }) => code)).toEqual([
    "too_big",
  ]);
  // A sign is painted on a thin box, and draws nothing else.
  expect(issues(sign, (o) => setScale(o, { z: 0.05 }))).toContain("sign");
  expect(issues(sign, (o) => (o.kit = "handwheel"))).toContain("sign");

  // Bevels cut a solid's edges, up to 5 cm, never a surface's or timber's.
  const door = "tunnel-door-1";
  expect(issues(door, (o) => {
    if (o.visual.shape !== "arc") o.visual.bevel = 0.05;
  })).toEqual([]);
  expect(issues(door, (o) => {
    if (o.visual.shape !== "arc") o.visual.bevel = 0.06;
  })).toContain("visual.bevel");
  for (const material of ["timber", "gravel", "mulch"] as const) {
    expect(issues(door, (o) => (o.visual.material = material))).toContain("visual.bevel");
  }
  // A bevel is a width: zero is no bevel, so it is left out.
  expect(issues(door, (o) => {
    if (o.visual.shape !== "arc") o.visual.bevel = 0;
  })).toContain("visual.bevel");
  // A bevelled round stays round.
  const flange = "tunnel-fire-main-flange-1a";
  expect(issues(flange, (o) => setScale(o, { x: 0.3 }))).toContain("visual.bevel");

  // A handwheel is a round cylinder without collision.
  const wheel = "tunnel-riser-1-wheel";
  expect(issues(wheel, () => {})).toEqual([]);
  expect(issues(wheel, (o) => setScale(o, { z: 0.3 }))).toContain("kit");
  expect(issues("tunnel-door-1", (o) => (o.kit = "handwheel"))).toContain("kit");
  // An elbow is a uniform round, as wide as its pipe; it collides as its
  // bend or not at all, and nothing else collides as an elbow.
  const elbow = "tunnel-water-main-elbow-west";
  expect(issues(elbow, () => {})).toEqual([]);
  expect(issues(elbow, (o) => setScale(o, { y: 0.5 }))).toContain("kit");
  expect(issues(elbow, (o) => (o.collision = null))).toEqual([]);
  const box = objects.find((o) => o.collision?.shape === "box")!.collision;
  expect(issues(elbow, (o) => (o.collision = structuredClone(box)))).toContain("kit");
  const bend = objects.find((o) => o.id === elbow)!.collision;
  expect(issues("tunnel-fire-main", (o) => (o.collision = structuredClone(bend)))).toContain(
    "collision",
  );
  // Its collision follows the pipe drawn only up to 2 m across.
  expect(issues(elbow, (o) => setScale(o, { x: 2.5, y: 2.5, z: 2.5 }))).toContain("collision");

  // Version ten has none of them.
  const legacy = versionTenFallsViewPark();
  for (const change of [
    (document: CourseDocument) => document.objects.push(structuredClone(objects.find((o) => o.id === sign)!)),
    (document: CourseDocument) => {
      const object = document.objects.find((o) => o.id === door)!;
      if (object.visual.shape !== "arc") object.visual.bevel = 0.003;
    },
    (document: CourseDocument) => {
      document.objects.find((o) => o.id === wheel)!.kit = "handwheel";
    },
  ]) {
    const document = structuredClone(legacy);
    change(document);
    expect(() => parseCourseDocument({ ...document, schemaVersion: 10 })).toThrow();
  }
});

test("opens a storm drain through the north wall that every official kart fits", () => {
  const box = (id: string) => {
    const object = FALLS_VIEW_PARK_DOCUMENT.objects.find((o) => o.id === id)!;
    if (object.visual.shape === "arc") throw new Error("Expected a box");
    const { position } = object.transform;
    const { scale } = object.visual;
    return {
      bottom: position.y - scale.y / 2,
      east: position.x + scale.x / 2,
      top: position.y + scale.y / 2,
      west: position.x - scale.x / 2,
    };
  };
  const width = box("perimeter-wall-north-east").west - box("perimeter-wall-north").east;
  const height = box("storm-drain-lintel").bottom - box("storm-drain-apron").top;
  expect([width, height].map((v) => Number(v.toFixed(3)))).toEqual([0.6, 0.45]);
  // The culvert's floor is the park's ground, carried by its apron.
  expect(box("storm-drain-apron").top).toBeCloseTo(0, 6);
  for (const document of createOfficialKartRosterDocuments()) {
    const { dimensions } = deriveKartSnapshot(document).geometry;
    expect(width - dimensions.x, document.kartId).toBeGreaterThan(0.12);
    expect(height - dimensions.y, document.kartId).toBeGreaterThan(0.25);
  }
});

test("upgrades version twelve unchanged and serializes park markers only as version thirteen", () => {
  const legacy = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
  // Park markers are version thirteen's, and loose things fourteen's.
  const loose = new Set(legacy.objects.flatMap((object) => (object.loose ? [object.id] : [])));
  legacy.objects = legacy.objects.filter((object) => !object.park);
  for (const object of legacy.objects) {
    delete object.loose;
    if (object.attachedTo && loose.has(object.attachedTo)) delete object.attachedTo;
  }
  const normalized = parseCourseDocument({ ...legacy, schemaVersion: 12 });
  expect(normalized).toEqual(legacy);
  expect(normalized.schemaVersion).toBe(16);
  const bench = structuredClone(FALLS_VIEW_PARK_DOCUMENT.objects.find((object) => object.park === "bench")!);
  expect(() => parseCourseDocument({ ...legacy, schemaVersion: 12, objects: [...legacy.objects, bench] })).toThrow();
  expect(parseCourseDocument(JSON.parse(serializeCourseDocument(FALLS_VIEW_PARK_DOCUMENT)))).toEqual(FALLS_VIEW_PARK_DOCUMENT);
});

test("validates the park kit's fixed sizes and excludes conflicting object roles", () => {
  const bench = FALLS_VIEW_PARK_DOCUMENT.objects.find((object) => object.park === "bench")!;
  const testObject = (change: Record<string, unknown>) => courseDocumentSchema.safeParse({ ...cloneSeed(), objects: [{ ...structuredClone(bench), ...change }] });
  expect(testObject({}).success).toBe(true);
  for (const change of [
    { park: "picnic-table" }, { indoors: true }, { overhead: true },
    { planting: { along: 1, across: 1 } },
    { bicycle: "bmx" }, { kit: "crowd-barrier" },
    { transform: { ...bench.transform, rotation: { x: 5, y: 0, z: 0 } } },
    { collision: cloneSeed().objects.find((o) => o.collision)?.collision },
  ]) expect(testObject(change).success, JSON.stringify(change)).toBe(false);
  if (bench.visual.shape !== "box") throw new Error("bench box");
  for (const visual of [
    { ...bench.visual, shape: "cylinder" },
    { ...bench.visual, scale: { ...bench.visual.scale, x: 2 } },
    { ...bench.visual, bevel: 0.01 },
    ...["water", "hedge", "line", "hazard"].map((material) => ({ ...bench.visual, material })),
  ]) expect(testObject({ visual }).success).toBe(false);
  expect(testObject({ park: "flower-bed" }).success).toBe(false);
  expect(testObject({ park: "flower-bed", visual: { ...bench.visual, scale: { x: 2.4, y: 0.7, z: 1.1 } } }).success).toBe(true);
});

test("validates loose things, spheres, and the parts a loose thing carries in v14", () => {
  const index = (id: string) =>
    LONGERON_CROSSING_DOCUMENT.objects.findIndex((object) => object.id === id);
  const ball = index("yard-2-ball");
  const seat = index("house-chair-1-seat");
  const leg = index("house-chair-1-leg-1");
  const issuePaths = (edit: (objects: CourseDocument["objects"]) => void) => {
    const document = structuredClone(LONGERON_CROSSING_DOCUMENT);
    edit(document.objects);
    return courseDocumentSchema
      .safeParse(document)
      .error?.issues.map(({ path }) => path);
  };
  expect(issuePaths(() => {})).toBeUndefined();
  // An unknown type or version.
  expect(issuePaths((objects) => (objects[ball]!.loose!.version = 2))).toContainEqual([
    "objects", ball, "loose",
  ]);
  expect(issuePaths((objects) => (objects[ball]!.loose!.id = "loose.anvil"))).toContainEqual([
    "objects", ball, "loose",
  ]);
  // A loose thing collides, as a solid, and is nothing else.
  expect(issuePaths((objects) => (objects[seat]!.collision = null))).toContainEqual([
    "objects", seat, "loose",
  ]);
  expect(issuePaths((objects) => (objects[seat]!.overhead = true))).toContainEqual([
    "objects", seat, "loose",
  ]);
  expect(
    issuePaths((objects) => (objects[seat]!.attachedTo = "house-chair-2-seat")),
  ).toContainEqual(["objects", seat, "loose"]);
  // A collision-test fixture, left out of a race's build, is never loose
  // nor part of a loose thing.
  expect(
    issuePaths((objects) => (objects[seat]!.availability = "collision-test")),
  ).toContainEqual(["objects", seat, "loose"]);
  expect(
    issuePaths((objects) => (objects[leg]!.availability = "collision-test")),
  ).toContainEqual(["objects", leg, "attachedTo"]);
  // A sphere is round, and collides only as a solid.
  expect(
    issuePaths((objects) => {
      const { visual } = objects[ball]!;
      if (visual.shape === "sphere") visual.scale.y = 0.3;
    }),
  ).toContainEqual(["objects", ball, "visual"]);
  expect(
    issuePaths((objects) => {
      const { collision } = objects[ball]!;
      if (collision) (collision as { role: string }).role = "drivable-surface";
    }),
  ).toContainEqual(["objects", ball, "collision", "role"]);
  // A part joins a loose thing and may collide as part of it, but never
  // as ground, and is never loose itself.
  const chairLeg = LONGERON_CROSSING_DOCUMENT.objects[leg]!;
  expect(chairLeg.attachedTo).toBe("house-chair-1-seat");
  expect(chairLeg.collision?.role).toBe("solid-obstacle");
  expect(
    issuePaths((objects) => (objects[leg]!.attachedTo = "house-kitchen-table-top")),
  ).toContainEqual(["objects", leg, "attachedTo"]);
  expect(
    issuePaths((objects) => {
      const { collision } = objects[leg]!;
      if (collision) collision.role = "drivable-surface";
    }),
  ).toContainEqual(["objects", leg, "attachedTo"]);
  expect(
    issuePaths((objects) => (objects[leg]!.loose = { id: "loose.chair", version: 1 })),
  ).toContainEqual(["objects", leg, "attachedTo"]);
  // A door's parts still never collide.
  const door = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
  const handle = door.objects.find((object) => object.id === "tunnel-door-4-handle")!;
  handle.collision = structuredClone(
    door.objects.find((object) => object.id === "tunnel-door-4-lintel")!.collision,
  );
  expect(courseDocumentSchema.safeParse(door).success).toBe(false);

  // Version thirteen has neither, and a version-thirteen course upgrades
  // unchanged.
  expect(() =>
    parseCourseDocument({ ...LONGERON_CROSSING_DOCUMENT, schemaVersion: 13 }),
  ).toThrow();
  const legacy = structuredClone(LONGERON_CROSSING_DOCUMENT);
  legacy.objects = legacy.objects.filter(
    (object) => object.visual.shape !== "sphere" && !object.attachedTo,
  );
  for (const object of legacy.objects) {
    delete object.loose;
    // Version fifteen's building kit.
    if (isCourseBuildingKit(object)) delete object.kit;
    // Version sixteen's modelled objects, parts, and ground finishes.
    delete object.model;
    delete object.part;
    downgradeGroundFinish(object);
  }
  // And its clearing's setting and lane.
  delete legacy.enclosure.clearing!.setting;
  delete legacy.enclosure.clearing!.lane;
  expect(parseCourseDocument({ ...legacy, schemaVersion: 13 })).toEqual(legacy);
});

test("a v15 clearing may name its setting, which serialization keeps", () => {
  const village = LONGERON_CROSSING_DOCUMENT;
  expect(village.enclosure.clearing?.setting).toBe("village");
  expect(FALLS_VIEW_PARK_DOCUMENT.enclosure.clearing).toBeDefined();
  expect(FALLS_VIEW_PARK_DOCUMENT.enclosure.clearing?.setting).toBeUndefined();
  expect(
    parseCourseDocument(JSON.parse(serializeCourseDocument(village))).enclosure.clearing,
  ).toEqual(village.enclosure.clearing);
  // Only a village has a lane, so these carry none.
  const named = (setting: string, schemaVersion = 16) => ({
    ...structuredClone(village),
    enclosure: { ...village.enclosure, clearing: { ...village.enclosure.clearing!, lane: undefined, setting } },
    schemaVersion,
  });
  expect(courseDocumentSchema.safeParse(named("park")).success).toBe(true);
  expect(courseDocumentSchema.safeParse(named("town")).success).toBe(false);
  // Version fourteen has no setting.
  expect(() => parseCourseDocument(named("village", 14))).toThrow();
});

test("validates the kit's house rows in v15, and older versions upgrade unchanged", () => {
  const index = (id: string) =>
    LONGERON_CROSSING_DOCUMENT.objects.findIndex((object) => object.id === id);
  const north = index("lane-houses-north");
  const south = index("lane-houses-south");
  for (const row of [north, south]) {
    const object = LONGERON_CROSSING_DOCUMENT.objects[row]!;
    expect(object.kit).toBe("house-row");
    // Collision stays the plain box.
    expect(object.collision?.shape).toBe("box");
    expect(object.visual.shape === "box" && object.visual.scale.y).toBe(5.4);
  }
  // The south row turns to face the lane.
  expect(LONGERON_CROSSING_DOCUMENT.objects[south]!.transform.rotation.y).toBe(180);
  const issuePaths = (edit: (objects: CourseDocument["objects"]) => void) => {
    const document = structuredClone(LONGERON_CROSSING_DOCUMENT);
    edit(document.objects);
    return courseDocumentSchema
      .safeParse(document)
      .error?.issues.map(({ path }) => path);
  };
  expect(issuePaths(() => {})).toBeUndefined();
  // Resized with its collider, which stays the box.
  const scale = (edit: (scale: { x: number; y: number; z: number }) => void) =>
    issuePaths((objects) => {
      const { collision, visual } = objects[north]!;
      if (visual.shape !== "box" || collision?.shape !== "box") return;
      edit(visual.scale);
      collision.halfExtents = {
        x: visual.scale.x / 2,
        y: visual.scale.y / 2,
        z: visual.scale.z / 2,
      };
    });
  // Its box is the terrace's real size.
  expect(scale((size) => (size.x = 7.1))).toContainEqual(["objects", north, "visual", "scale"]);
  expect(scale((size) => (size.x = 60.5))).toContainEqual(["objects", north, "visual", "scale"]);
  expect(scale((size) => (size.y = 6.4))).toContainEqual(["objects", north, "visual", "scale"]);
  expect(scale((size) => (size.y = 5))).toContainEqual(["objects", north, "visual", "scale"]);
  expect(scale((size) => (size.z = 5.9))).toContainEqual(["objects", north, "visual", "scale"]);
  expect(scale((size) => (size.z = 9.1))).toContainEqual(["objects", north, "visual", "scale"]);
  expect(scale((size) => (size.x = 7.2))).toBeUndefined();
  expect(scale((size) => (size.y = 5.1))).toBeUndefined();
  // A course's kit stays under its triangle limit, each piece by its
  // estimate, which counts a house row's own houses: as many 50 m rows as
  // their estimates allow pass, and one more fails.
  const row = (k: number) => {
    const object = structuredClone(LONGERON_CROSSING_DOCUMENT.objects[north]!);
    if (object.visual.shape === "box" && object.collision?.shape === "box") {
      object.visual.scale.x = 50;
      object.collision.halfExtents.x = 25;
    }
    return { ...object, id: `row-${k}`, transform: { ...object.transform, position: { x: 0, y: 2.7, z: 20 * k } } };
  };
  // The rows, and what else counts: the moving things drawn as models.
  const others = LONGERON_CROSSING_DOCUMENT.objects.filter((object) => !isCourseBuildingKit(object) && !object.model);
  const rows = (count: number) =>
    courseDocumentSchema.safeParse({
      ...LONGERON_CROSSING_DOCUMENT,
      objects: [...others, ...Array.from({ length: count }, (_, k) => row(k))],
    });
  let fits = 0;
  const attached = getCourseAttachedParts(LONGERON_CROSSING_DOCUMENT.objects);
  for (let used = others.reduce((sum, object) => sum + estimateCourseObjectTriangles(object, attached.get(object.id)), 0); ; fits++) {
    const { id, visual } = row(fits);
    if (visual.shape !== "box") break;
    used += estimateCourseBuildingKitTriangles("house-row", visual.scale, id);
    if (used > COURSE_BUILDING_KIT_TRIANGLE_LIMIT) break;
  }
  expect(fits).toBeGreaterThan(10);
  expect(rows(fits).success).toBe(true);
  expect(rows(fits + 1).error?.issues.map(({ path }) => path)).toContainEqual(["objects"]);
  // Upright, a box, outdoors, and nothing else.
  for (const edit of [
    (object: CourseObject) => (object.transform.rotation.x = 10),
    (object: CourseObject) => (object.indoors = true),
    (object: CourseObject) => (object.overhead = true),
    (object: CourseObject) => (object.lamp = "floodlight"),
    (object: CourseObject) => (object.park = "bench"),
    (object: CourseObject) => (object.sign = "NO 12"),
    (object: CourseObject) => (object.loose = { id: "loose.chair", version: 1 }),
    // A collision-test fixture is left out of a race; a building is not.
    (object: CourseObject) => (object.availability = "collision-test"),
    // It collides as its own solid box.
    (object: CourseObject) => (object.collision = null),
    (object: CourseObject) => {
      if (object.collision?.shape === "box") object.collision.halfExtents.x -= 1;
    },
    (object: CourseObject) => {
      if (object.collision?.shape === "box") object.collision.offset.position.z = 0.5;
    },
    (object: CourseObject) => {
      object.door = {
        hinge: "left",
        opens: "front",
        stop: 90,
        type: { id: "door.worn-steel", version: 1 },
      } as CourseObject["door"];
    },
    (object: CourseObject) => {
      if (object.collision?.shape === "box") {
        Object.assign(object.collision, { axis: 1, height: 5.4, radius: 3, shape: "cylinder" });
        delete (object.collision as { halfExtents?: unknown }).halfExtents;
      }
    },
  ]) {
    expect(issuePaths((objects) => edit(objects[north]!))).toContainEqual(["objects", north, "kit"]);
  }
  // Its yaw is free.
  expect(issuePaths((objects) => (objects[north]!.transform.rotation.y = 37))).toBeUndefined();

  // Version fourteen has no house rows, and a version-fourteen course
  // upgrades unchanged.
  expect(() =>
    parseCourseDocument({ ...LONGERON_CROSSING_DOCUMENT, schemaVersion: 14 }),
  ).toThrow();
  const legacy = structuredClone(LONGERON_CROSSING_DOCUMENT);
  for (const object of legacy.objects) {
    if (isCourseBuildingKit(object)) delete object.kit;
    // Version sixteen's modelled objects, parts, and ground finishes.
    delete object.model;
    delete object.part;
    downgradeGroundFinish(object);
  }
  delete legacy.enclosure.clearing!.setting;
  delete legacy.enclosure.clearing!.lane;
  expect(parseCourseDocument({ ...legacy, schemaVersion: 14 })).toEqual(legacy);
  expect(parseCourseDocument({ ...FALLS_VIEW_PARK_DOCUMENT, schemaVersion: 14 })).toEqual(
    FALLS_VIEW_PARK_DOCUMENT,
  );
});

test("validates the kit's smaller pieces in v15: their sizes, collision, and the triangle limit", () => {
  // Each piece's box at its limits, as [x, y, z] ranges.
  const pieces = (["workshop", "hall", "turret", "lean-to", "market-stall", "yard-wall", "cottage"] as const).map((kit) => {
    const { x, y, z } = COURSE_BUILDING_KIT_LIMITS[kit];
    return [kit, [x, y, z]] as const;
  });
  const stall = LONGERON_CROSSING_DOCUMENT.objects.find((object) => object.id === "lane-stall-north-1")!;
  expect(stall.kit).toBe("market-stall");
  const piece = (kit: string, size: { x: number; y: number; z: number }, id = "piece"): CourseObject => {
    const object = structuredClone(stall);
    Object.assign(object, { id, kit });
    if (object.visual.shape === "box" && object.collision?.shape === "box") {
      object.visual.scale = { ...size };
      object.collision.halfExtents = { x: size.x / 2, y: size.y / 2, z: size.z / 2 };
    }
    object.transform.position = { x: -10, y: size.y / 2, z: -10 };
    return object;
  };
  // Since its lanterns (PR 8.10), Longeron Crossing leaves less room in its
  // triangle limit than the smallest turret's: each piece is checked beside
  // the course without them.
  const base = LONGERON_CROSSING_DOCUMENT.objects.filter((object) => !object.model?.startsWith("lantern-"));
  const issuePaths = (...objects: CourseObject[]) =>
    courseDocumentSchema
      .safeParse({ ...LONGERON_CROSSING_DOCUMENT, objects: [...base, ...objects] })
      .error?.issues.map(({ path }) => path);
  const at = base.length;
  for (const [kit, [x, y, z]] of pieces) {
    expect(issuePaths(piece(kit, { x: x.min, y: y.min, z: z.min })), kit).toBeUndefined();
    expect(issuePaths(piece(kit, { x: x.max, y: y.max, z: z.max })), kit).toBeUndefined();
    for (const size of [
      { x: x.min - 0.05, y: y.min, z: z.min },
      { x: x.max, y: y.max + 0.05, z: z.max },
      { x: x.min, y: y.min, z: z.min - 0.05 },
    ]) {
      expect(issuePaths(piece(kit, size)), `${kit} ${JSON.stringify(size)}`).toContainEqual(["objects", at, "visual", "scale"]);
    }
    // It collides as its own solid box, exactly.
    const loose = piece(kit, { x: x.min, y: y.min, z: z.min });
    if (loose.collision?.shape === "box") loose.collision.halfExtents.y += 0.01;
    expect(issuePaths(loose), kit).toContainEqual(["objects", at, "kit"]);
    const tilted = piece(kit, { x: x.min, y: y.min, z: z.min });
    tilted.transform.rotation.z = 5;
    expect(issuePaths(tilted), kit).toContainEqual(["objects", at, "kit"]);
    // Only a hall's roof stands overhead.
    const overhead = { ...piece(kit, { x: x.min, y: y.min, z: z.min }), overhead: true as const };
    if (kit === "hall") expect(issuePaths(overhead)).toBeUndefined();
    else expect(issuePaths(overhead), kit).toContainEqual(["objects", at, "kit"]);
  }
  // A turret is square in plan.
  expect(issuePaths(piece("turret", { x: 2.4, y: 9, z: 2.6 }))).toContainEqual(["objects", at, "visual", "scale"]);
  // A yard wall runs along its box's longer side, x or z.
  expect(issuePaths(piece("yard-wall", { x: 0.2, y: 1.8, z: 6 }))).toBeUndefined();
  expect(issuePaths(piece("yard-wall", { x: 0.2, y: 1.8, z: 31 }))).toContainEqual(["objects", at, "visual", "scale"]);
  // An arch house does not collide: its solid walls are parts.
  const arch = { x: 14, y: 5.4, z: 7.2 };
  expect(issuePaths({ ...piece("arch-house", arch), collision: null })).toBeUndefined();
  expect(issuePaths(piece("arch-house", arch))).toContainEqual(["objects", at, "kit"]);
  expect(issuePaths({ ...piece("arch-house", { ...arch, x: 11.9 }), collision: null })).toContainEqual(["objects", at, "visual", "scale"]);
  // Nor does an open cottage, at any size a cottage may be; a cottage collides as its box.
  const { x: front, y: eaves, z: depth } = COURSE_BUILDING_KIT_LIMITS["open-cottage"];
  expect(COURSE_BUILDING_KIT_LIMITS["open-cottage"]).toEqual({ ...COURSE_BUILDING_KIT_LIMITS.cottage, name: "An open cottage" });
  for (const size of [{ x: front.min, y: eaves.min, z: depth.min }, { x: front.max, y: eaves.max, z: depth.max }]) {
    expect(issuePaths({ ...piece("open-cottage", size), collision: null }), JSON.stringify(size)).toBeUndefined();
    expect(issuePaths(piece("open-cottage", size)), JSON.stringify(size)).toContainEqual(["objects", at, "kit"]);
    expect(issuePaths({ ...piece("cottage", size), collision: null }), JSON.stringify(size)).toContainEqual(["objects", at, "kit"]);
  }
  expect(issuePaths({ ...piece("open-cottage", { x: 8.08, y: 5.7, z: 20.05 }), collision: null })).toContainEqual(["objects", at, "visual", "scale"]);
  // Enough workshops pass the course's triangle limit.
  const workshop = { x: 36, y: 3, z: 13 };
  // Its modelled objects count too.
  const lanterns = LONGERON_CROSSING_DOCUMENT.objects.reduce((sum, object) => sum + (base.includes(object) ? 0 : estimateCourseObjectTriangles(object)), 0);
  const room = COURSE_BUILDING_KIT_TRIANGLE_LIMIT - estimateLongeronTriangles() + lanterns;
  const fits = Math.floor(room / estimateCourseBuildingKitTriangles("workshop", workshop, "workshop"));
  const many = (count: number) => Array.from({ length: count }, (_, k) => piece("workshop", workshop, `workshop-${k}`));
  expect(issuePaths(...many(fits))).toBeUndefined();
  expect(issuePaths(...many(fits + 1))).toContainEqual(["objects"]);
});

test("validates modelled objects in v16, and version fifteen upgrades unchanged", () => {
  const index = (model: string) =>
    LONGERON_CROSSING_DOCUMENT.objects.findIndex((object) => object.model === model);
  const sack = index("sack");
  const issuePaths = (edit: (object: CourseObject) => void, objects: CourseObject[] = []) => {
    const document = structuredClone(LONGERON_CROSSING_DOCUMENT);
    edit(document.objects[sack]!);
    document.objects.push(...objects);
    return courseDocumentSchema.safeParse(document).error?.issues.map(({ path }) => path);
  };
  expect(issuePaths(() => {})).toBeUndefined();
  // The back road's and the river road's own models are no course's to place: their files load with the road.
  for (const model of [...BACK_ROAD_MODELS, ...RIVER_ROAD_OWN_MODELS]) {
    expect(issuePaths((object) => (object.model = model))).toContainEqual(["objects", sack, "model"]);
  }
  // Indoors or out: a model indoors stands in the room's light.
  expect(issuePaths((object) => (object.indoors = true))).toBeUndefined();
  // A sack only stands, turned any way about Y; a ladder leans any way.
  expect(issuePaths((object) => (object.transform.rotation = { x: 180, y: 45, z: 180 }))).toBeUndefined();
  const leaning = structuredClone(LONGERON_CROSSING_DOCUMENT);
  leaning.objects[index("ladder")]!.transform.rotation = { x: 30, y: 45, z: 10 };
  expect(courseDocumentSchema.safeParse(leaning).success).toBe(true);
  // A standard box of its model's size, colliding as that box, and nothing else.
  for (const edit of [
    (object: CourseObject) => {
      if (object.visual.shape === "box" && object.collision?.shape === "box") {
        object.visual.scale.x = 0.6;
        object.collision.halfExtents.x = 0.3;
      }
    },
    (object: CourseObject) => (object.transform.rotation = { x: 30, y: 45, z: 10 }),
    (object: CourseObject) => {
      if (object.visual.shape === "box") object.visual.bevel = 0.02;
    },
    (object: CourseObject) => (object.kit = "market-stall"),
    (object: CourseObject) => (object.kit = "crowd-barrier"),
    (object: CourseObject) => (object.loose = { id: "loose.shoe", version: 1 }),
    (object: CourseObject) => (object.overhead = true),
    (object: CourseObject) => (object.park = "bench"),
    (object: CourseObject) => (object.availability = "collision-test"),
    (object: CourseObject) => (object.collision = null),
    (object: CourseObject) => {
      if (object.collision?.shape === "box") object.collision.offset.position.y = 0.1;
    },
  ]) {
    expect(issuePaths(edit)).toContainEqual(["objects", sack, "model"]);
  }
  // A swing set is not solid: an upright box that does not collide, its solids parts.
  const swings = index("swing-set");
  const frameIssues = (edit: (object: CourseObject) => void) => {
    const document = structuredClone(LONGERON_CROSSING_DOCUMENT);
    edit(document.objects[swings]!);
    return courseDocumentSchema.safeParse(document).error?.issues.map(({ path }) => path);
  };
  expect(LONGERON_CROSSING_DOCUMENT.objects[swings]!.collision).toBeNull();
  expect(frameIssues((object) => (object.transform.rotation = { x: 0, y: 30, z: 0 }))).toBeUndefined();
  expect(frameIssues((object) => (object.collision = structuredClone(LONGERON_CROSSING_DOCUMENT.objects[sack]!.collision)))).toContainEqual(["objects", swings, "model"]);
  expect(frameIssues((object) => (object.transform.rotation = { x: 10, y: 0, z: 0 }))).toContainEqual(["objects", swings, "model"]);
  // A frame and a prop may stand indoors too, by the same rules: a model
  // indoors is a sack of the wrong size no more than outdoors.
  expect(frameIssues((object) => (object.indoors = true))).toBeUndefined();
  expect(
    frameIssues((object) => {
      object.indoors = true;
      object.collision = structuredClone(LONGERON_CROSSING_DOCUMENT.objects[sack]!.collision);
    }),
  ).toContainEqual(["objects", swings, "model"]);
  const bench = index("bench");
  const propIssues = (edit: (object: CourseObject) => void) => {
    const document = structuredClone(LONGERON_CROSSING_DOCUMENT);
    edit(document.objects[bench]!);
    return courseDocumentSchema.safeParse(document).error?.issues.map(({ path }) => path);
  };
  expect(LONGERON_CROSSING_DOCUMENT.objects[bench]!.collision).toBeNull();
  expect(propIssues((object) => (object.indoors = true))).toBeUndefined();
  expect(
    propIssues((object) => {
      object.indoors = true;
      object.transform.rotation = { x: 10, y: 0, z: 0 };
    }),
  ).toContainEqual(["objects", bench, "model"]);
  expect(
    issuePaths((object) => {
      object.indoors = true;
      if (object.visual.shape === "box" && object.collision?.shape === "box") {
        object.visual.scale.x = 0.6;
        object.collision.halfExtents.x = 0.3;
      }
    }),
  ).toContainEqual(["objects", sack, "model"]);
  // Each model's mesh counts toward the kit's triangle limit.
  const used = estimateLongeronTriangles();
  const fits = Math.floor((COURSE_BUILDING_KIT_TRIANGLE_LIMIT - used) / COURSE_MODELS.sack.triangles);
  const sacks = (count: number) =>
    Array.from({ length: count }, (_, k) => ({
      ...structuredClone(LONGERON_CROSSING_DOCUMENT.objects[sack]!),
      id: `sack-${k}`,
    }));
  expect(issuePaths(() => {}, sacks(fits))).toBeUndefined();
  expect(issuePaths(() => {}, sacks(fits + 1))).toContainEqual(["objects"]);
  // So does a loose thing drawn as its type's model, though it is drawn apart.
  const teapot = LONGERON_CROSSING_DOCUMENT.objects.find(({ loose }) => loose?.id === "loose.teapot")!;
  const pour = COURSE_MODELS["crock-teapot"].triangles;
  expect(estimateCourseObjectTriangles(teapot)).toBe(pour);
  const left = Math.floor((COURSE_BUILDING_KIT_TRIANGLE_LIMIT - used - fits * COURSE_MODELS.sack.triangles) / pour);
  const teapots = (count: number) =>
    Array.from({ length: count }, (_, k) => ({ ...structuredClone(teapot), id: `teapot-${k}` }));
  expect(issuePaths(() => {}, [...sacks(fits), ...teapots(left)])).toBeUndefined();
  expect(issuePaths(() => {}, [...sacks(fits), ...teapots(left + 1)])).toContainEqual(["objects"]);

  // Version fifteen has no modelled objects nor earth or sand, and a
  // version-fifteen course upgrades unchanged.
  expect(() =>
    parseCourseDocument({ ...LONGERON_CROSSING_DOCUMENT, schemaVersion: 15 }),
  ).toThrow();
  const legacy = structuredClone(LONGERON_CROSSING_DOCUMENT);
  for (const object of legacy.objects) {
    delete object.model;
    delete object.part;
  }
  const finished = structuredClone(legacy);
  expect(() => parseCourseDocument({ ...finished, schemaVersion: 15 })).toThrow();
  for (const object of legacy.objects) downgradeGroundFinish(object);
  expect(parseCourseDocument({ ...legacy, schemaVersion: 15 })).toEqual(legacy);
  expect(parseCourseDocument({ ...FALLS_VIEW_PARK_DOCUMENT, schemaVersion: 15 })).toEqual(
    FALLS_VIEW_PARK_DOCUMENT,
  );
});

test("validates parts in v16: boxes another piece draws whole, solid or driven on, and round posts, solid", () => {
  const index = LONGERON_CROSSING_DOCUMENT.objects.findIndex(({ id }) => id === "end-house-over");
  expect(LONGERON_CROSSING_DOCUMENT.objects[index]!.part).toBe(true);
  const issuePaths = (edit: (object: CourseObject) => void) => {
    const document = structuredClone(LONGERON_CROSSING_DOCUMENT);
    edit(document.objects[index]!);
    return courseDocumentSchema.safeParse(document).error?.issues.map(({ path }) => path);
  };
  expect(issuePaths(() => {})).toBeUndefined();
  // Of any finish, timber too, tilted, overhead or not.
  expect(
    issuePaths((object) => {
      object.visual.material = "timber";
      object.transform.rotation = { x: 20, y: 30, z: 10 };
      delete object.overhead;
    }),
  ).toBeUndefined();
  // Driven on, as a deck of table tops is.
  const drivenOn = (object: CourseObject) => {
    if (object.collision?.shape !== "box") throw new Error(object.id);
    object.collision.role = "drivable-surface";
    return object.collision;
  };
  expect(issuePaths(drivenOn)).toBeUndefined();
  // Never a kit piece itself, and always colliding as its own box.
  expect(issuePaths((object) => (object.kit = "yard-wall"))).toContainEqual(["objects", index, "part"]);
  expect(issuePaths((object) => (object.collision = null))).toContainEqual(["objects", index, "part"]);
  expect(issuePaths((object) => (drivenOn(object).halfExtents.y += 0.01))).toContainEqual(["objects", index, "part"]);
  // Or an upright round post colliding as itself, solid, as the square's
  // round stone seat is under the model that draws it; never tilted, nor
  // colliding other than as the post it is.
  const seat = LONGERON_CROSSING_DOCUMENT.objects.findIndex(({ id }) => id === "square-lime-seat");
  const seatIssues = (edit: (object: CourseObject) => void) => {
    const document = structuredClone(LONGERON_CROSSING_DOCUMENT);
    edit(document.objects[seat]!);
    return courseDocumentSchema.safeParse(document).error?.issues.map(({ path }) => path);
  };
  expect(LONGERON_CROSSING_DOCUMENT.objects[seat]!.visual.shape).toBe("cylinder");
  expect(LONGERON_CROSSING_DOCUMENT.objects[seat]!.part).toBe(true);
  expect(seatIssues(() => {})).toBeUndefined();
  expect(seatIssues((object) => (object.transform.rotation = { x: 10, y: 0, z: 0 }))).toContainEqual(["objects", seat, "part"]);
  expect(
    seatIssues((object) => {
      if (object.collision?.shape === "cylinder") object.collision.radius += 0.05;
    }),
  ).toContainEqual(["objects", seat, "part"]);
});

test("validates a house's household lamps and finishes in v16, never mixed with a tunnel's lamps", () => {
  const issues = (document: CourseDocument) => courseDocumentSchema.safeParse(document).error?.issues;
  const lampIndex = LONGERON_CROSSING_DOCUMENT.objects.findIndex(({ lamp }) => lamp === "household");
  expect(lampIndex).toBeGreaterThanOrEqual(0);
  expect(getCourseInteriorKind(LONGERON_CROSSING_DOCUMENT)).toBe("room");
  expect(getCourseInteriorKind(FALLS_VIEW_PARK_DOCUMENT)).toBe("tunnel");
  expect(getCourseInteriorKind(ROUGH_COURSE_DOCUMENT)).toBe("tunnel");
  // The village validates, its house in plaster, paint, and quarry tiles,
  // its back yards' fences and patios in board fence and flagstones, and
  // its end yard's path in clay pavers.
  expect(issues(LONGERON_CROSSING_DOCUMENT)).toBeUndefined();
  const finishes = new Set(LONGERON_CROSSING_DOCUMENT.objects.map(({ visual }) => visual.material));
  for (const finish of ["plaster", "paint", "clayTile", "fence", "flagstone", "brick"] as const) expect(finishes.has(finish)).toBe(true);
  // Each finish validates on any object; a household lamp stands indoors.
  const edited = (edit: (document: CourseDocument) => void) => {
    const document = structuredClone(LONGERON_CROSSING_DOCUMENT);
    edit(document);
    return document;
  };
  for (const finish of ["plaster", "paint", "clayTile", "fence", "flagstone", "brick"] as const) {
    expect(issues(edited((document) => (document.objects[0]!.visual.material = finish)))).toBeUndefined();
  }
  // Pavers and flagstones tile a surface, so neither takes a bevel.
  for (const finish of ["flagstone", "brick"] as const) {
    const bevelled = edited((document) => {
      document.objects[0]!.visual.material = finish;
      if (document.objects[0]!.visual.shape !== "arc") document.objects[0]!.visual.bevel = 0.01;
    });
    expect(issues(bevelled), finish).toContainEqual(expect.objectContaining({ path: ["objects", 0, "visual", "bevel"] }));
  }
  // A fence's pieces are boxes, whose meshes say what each is: on any other
  // shape (a cylinder or sphere of the village's, an arc of the park's) the
  // finish is refused, though flagstone, say, is not.
  expect(LONGERON_CROSSING_DOCUMENT.objects[0]!.visual.shape).toBe("box");
  for (const [course, shape] of [[LONGERON_CROSSING_DOCUMENT, "cylinder"], [LONGERON_CROSSING_DOCUMENT, "sphere"], [FALLS_VIEW_PARK_DOCUMENT, "arc"]] as const) {
    const index = course.objects.findIndex(({ visual }) => visual.shape === shape);
    expect(index, shape).toBeGreaterThanOrEqual(0);
    const finished = (finish: "fence" | "flagstone") => {
      const document = structuredClone(course);
      document.objects[index]!.visual.material = finish;
      return issues(document);
    };
    expect(finished("fence"), shape).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining("fence"), path: ["objects", index, "visual", "shape"] }),
    );
    expect(finished("flagstone"), shape).toBeUndefined();
  }
  expect(issues(edited((document) => delete document.objects[lampIndex]!.indoors))).toContainEqual(
    expect.objectContaining({ path: ["objects", lampIndex, "indoors"] }),
  );
  // One atlas lights a course's interiors, so household lamps never share a
  // course with tunnel or work lamps.
  for (const kind of ["tunnel", "work"] as const) {
    const allOfKind = edited((document) =>
      document.objects.forEach((object) => object.lamp === "household" && (object.lamp = kind)),
    );
    expect(issues(allOfKind)).toBeUndefined();
    const mixed = edited((document) => {
      document.objects.push({ ...structuredClone(document.objects[lampIndex]!), id: `mixed-${kind}-lamp`, lamp: kind });
    });
    expect(issues(mixed)).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining("never both"), path: ["objects"] }),
    );
  }
  // Household lamps light rooms along a level indoor roof's long side, so a
  // course with them has one.
  const roofless = edited((document) => {
    for (const object of document.objects) if (object.overhead && object.indoors) delete object.overhead;
  });
  const upright = edited((document) => {
    document.objects.find(({ id }) => id === "house-lining-ceiling")!.transform.rotation = { x: 0, y: 0, z: 90 };
  });
  for (const document of [roofless, upright]) {
    expect(issues(document)).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining("level indoor roof"), path: ["objects"] }),
    );
  }
});

test("validates glass in v16: a pane is an outdoor box without collision that is nothing else", () => {
  const index = LONGERON_CROSSING_DOCUMENT.objects.findIndex(({ id }) => id === "house-sunroom-glass-roof");
  const pane = LONGERON_CROSSING_DOCUMENT.objects[index]!;
  expect([pane.visual.material, pane.collision, pane.indoors, pane.overhead]).toEqual(["glass", null, undefined, undefined]);
  const issuePaths = (edit: (object: CourseObject) => void) => {
    const document = structuredClone(LONGERON_CROSSING_DOCUMENT);
    edit(document.objects[index]!);
    return courseDocumentSchema.safeParse(document).error?.issues.map(({ path }) => path);
  };
  expect(issuePaths(() => {})).toBeUndefined();
  // Turned any way, it is still a pane.
  expect(issuePaths((object) => (object.transform.rotation = { x: 0, y: 30, z: 0 }))).toBeUndefined();
  const glassPath = ["objects", index, "visual", "material"];
  // Never colliding, indoors, a roof, or anything else.
  const solid = structuredClone(LONGERON_CROSSING_DOCUMENT.objects.find(({ id }) => id === "house-back-north")!.collision);
  for (const edit of [
    (object: CourseObject) => {
      if (object.visual.shape === "box") {
        object.collision = { ...structuredClone(solid!), halfExtents: { x: object.visual.scale.x / 2, y: object.visual.scale.y / 2, z: object.visual.scale.z / 2 } } as CourseObject["collision"];
      }
    },
    (object: CourseObject) => (object.indoors = true),
    (object: CourseObject) => (object.overhead = true),
    (object: CourseObject) => (object.loose = { id: "loose.shoe", version: 1 }),
    (object: CourseObject) => {
      if (object.visual.shape === "box") object.visual.bevel = 0.002;
    },
  ]) {
    expect(issuePaths(edit)).toContainEqual(glassPath);
  }
  // Only a box.
  expect(
    issuePaths((object) => {
      object.visual = { material: "glass", scale: { x: 0.1, y: 0.1, z: 0.1 }, shape: "cylinder" };
    }),
  ).toContainEqual(glassPath);
});

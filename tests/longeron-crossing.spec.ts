import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import {
  COURSE_VILLAGE_GRASS_SINK,
  getCourseClearingGround,
  getCourseClearingPieceSurface,
} from "../src/game/course/course-clearing";
import { getAudioSurface } from "../src/game/audio/race-audio-mapping";
import { getCourseDoorFrame } from "../src/game/course/course-doors";
import { getCourseFencePiece } from "../src/game/course/course-fence";
import { getCourseCottageRows } from "../src/game/course/course-building-kit";
import { getCottageLayout, KIT_OPEN_COTTAGE, type CottageKind } from "../src/game/course/course-building-kit-cottage";
import { planHouseRow } from "../src/game/course/course-building-kit-geometry";
import { buildHall, planHall } from "../src/game/course/course-building-kit-pieces";
import {
  BUNDLED_COURSE_DOCUMENTS,
  COURSE_BUILDING_KIT_TRIANGLE_LIMIT,
  estimateCourseObjectTriangles,
  LONGERON_CROSSING_DOCUMENT,
  quaternionFromEulerAngles,
  rotateByEulerAngles,
  serializeCourseDocument,
} from "../src/game/course/course-document";
import { createCourseInteriorTest, getCourseRoomAxis } from "../src/game/course/course-interior";
import { getCourseLooseBodies } from "../src/game/course/course-loose-objects";
import { getCourseModelMesh, loadCourseModelMeshes } from "../src/game/course/course-model-meshes";
import { COURSE_MODELS } from "../src/game/course/course-models";
import { getCourseAttachedParts, getCourseMovingModel, getCourseMovingModels, isCourseMovingModelMirrored } from "../src/game/course/course-moving-models";
import { drawsCourseFlags, drawsCourseGroundTopOnly, drawsCourseTopFaceOnly, getCourseBrickWear } from "../src/game/course/course-visual-policy";
import { buildLongeronCrossingBlockout } from "../src/game/course/longeron-crossing-blockout";
import { createRaceSessionConfig } from "../src/game/race/race-course";
import { roomGridStart } from "../src/game/room/room-course";

const document = LONGERON_CROSSING_DOCUMENT;
type CourseObject = (typeof document.objects)[number];

test.beforeAll(() => loadCourseModelMeshes());

test("is the seed its layout builds", () => {
  const seed = readFileSync(
    path.resolve(__dirname, "../src/game/course/longeron-crossing.v16.json"),
    "utf8",
  );
  // A stale seed means the layout changed without `pnpm course:longeron-crossing`.
  expect(serializeCourseDocument(buildLongeronCrossingBlockout())).toBe(seed);
});

test("recovers and starts on open pavement", () => {
  const boxes = document.objects.filter(
    ({ collision }: CourseObject) => collision && collision.shape === "box",
  );
  const top = ({ transform, visual }: CourseObject) =>
    transform.position.y + ("scale" in visual ? visual.scale.y / 2 : 0);
  const bottom = ({ transform, visual }: CourseObject) =>
    transform.position.y - ("scale" in visual ? visual.scale.y / 2 : 0);
  const cylinders = document.objects.filter(
    ({ collision }: CourseObject) => collision && collision.shape === "cylinder",
  );
  // A tree's trunk gets its collider when the race is built: here it is 0.5 m round the tree's place.
  const trees = document.objects.filter((object: CourseObject) => "park" in object);
  /** How far a point is outside a solid's footprint: a box's in its own frame, or a cylinder's. */
  const outside = ({ collision, transform }: CourseObject, point: { x: number; z: number }) => {
    if (collision?.shape === "cylinder") {
      return Math.hypot(point.x - transform.position.x, point.z - transform.position.z) - collision.radius;
    }
    if (collision?.shape !== "box") return Infinity;
    const yaw = (transform.rotation.y * Math.PI) / 180;
    const dx = point.x - transform.position.x;
    const dz = point.z - transform.position.z;
    const localX = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) - collision.halfExtents.x;
    const localZ = Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) - collision.halfExtents.z;
    return Math.hypot(Math.max(localX, 0), Math.max(localZ, 0)) || Math.max(localX, localZ);
  };
  /** The level surface a kart put down here would stand on: the ground, or a roof. */
  const floorAt = (point: { x: number; y: number; z: number }) =>
    Math.max(
      ...boxes
        .filter(
          (object) =>
            object.collision?.role === "drivable-surface" &&
            object.transform.rotation.x === 0 &&
            object.transform.rotation.z === 0 &&
            top(object) <= point.y + 0.01 &&
            outside(object, point) <= 0,
        )
        .map(top),
    );
  /** Clear space round a point from every upright solid standing at a kart's height there, and from every tree. */
  const clearance = (point: { x: number; y: number; z: number }) =>
    Math.min(
      ...trees.map(({ transform }: CourseObject) => Math.hypot(point.x - transform.position.x, point.z - transform.position.z) - 0.5),
      ...[...boxes, ...cylinders]
        .filter(
          (object) =>
            !(object.collision?.role === "drivable-surface" && top(object) <= point.y + 0.01) &&
            bottom(object) < point.y + 0.3 &&
            top(object) > point.y + 0.01,
        )
        .map((object) => outside(object, point)),
    );
  for (const checkpoint of document.checkpoints) {
    expect(floorAt(checkpoint.recovery.position), checkpoint.id).toBeCloseTo(checkpoint.recovery.position.y, 6);
    expect(clearance(checkpoint.recovery.position), checkpoint.id).toBeGreaterThan(0.5);
    // A recovered kart faces the way its gate is crossed: its nose is its local -z.
    const yaw = (checkpoint.recovery.rotation.y * Math.PI) / 180;
    expect(-Math.sin(yaw) * checkpoint.forward.x - Math.cos(yaw) * checkpoint.forward.z, checkpoint.id).toBeGreaterThan(0.5);
  }
  // A room's four karts start two by two behind the line, inside its ends.
  const { center, forward, halfExtents } = createRaceSessionConfig(document).startGate;
  for (let slot = 0; slot < 4; slot += 1) {
    const start = roomGridStart(document, slot);
    expect(floorAt(start), `grid ${slot + 1}`).toBeCloseTo(start.y, 6);
    expect(clearance(start), `grid ${slot + 1}`).toBeGreaterThan(0.3);
    const dx = start.x - center.x;
    const dz = start.z - center.z;
    expect(dx * forward.x + dz * forward.z, `grid ${slot + 1}`).toBeLessThan(-0.3);
    expect(Math.abs(dx * forward.z - dz * forward.x), `grid ${slot + 1}`).toBeLessThan(halfExtents.x - 0.3);
  }
});

test("lets 64 things come loose, each one body however many parts it has", () => {
  const bodies = getCourseLooseBodies(document);
  expect(bodies).toHaveLength(64);
  // The four chairs carry their backs and legs; nothing else has parts.
  expect(bodies.filter(({ members }) => members.length > 1).map(({ id }) => id)).toEqual(
    [1, 2, 3, 4].map((chair) => `house-chair-${chair}-seat`),
  );
  // The larger clay pots are planted, and stay where they stand.
  const pots = document.objects.filter(({ id }) => /^yard-3-pot-\d+$/.test(id));
  for (const pot of pots) {
    const radius = pot.collision?.shape === "cylinder" ? pot.collision.radius : 0;
    expect(Boolean(pot.loose), pot.id).toBe(radius <= 0.18);
  }
});

test("the ladder leans on the wall from the ground, through neither", () => {
  const object = document.objects.find(({ id }: CourseObject) => id === "lane-ladder")!;
  if (object.visual.shape !== "box") throw new Error("ladder");
  const { position, rotation } = object.transform;
  const { x, y, z } = object.visual.scale;
  const wall = -4.2;
  const corners = [-1, 1].flatMap((sx) =>
    [-1, 1].flatMap((sy) =>
      [-1, 1].map((sz) => {
        const p = rotateByEulerAngles(rotation, { x: (sx * x) / 2, y: (sy * y) / 2, z: (sz * z) / 2 });
        return { y: position.y + p.y, z: position.z + p.z };
      }),
    ),
  );
  const lowest = Math.min(...corners.map((corner) => corner.y));
  const nearest = Math.min(...corners.map((corner) => corner.z));
  expect(lowest).toBeGreaterThanOrEqual(-1e-6);
  expect(lowest).toBeLessThan(0.002);
  expect(nearest).toBeGreaterThanOrEqual(wall - 1e-6);
  expect(nearest).toBeLessThan(wall + 0.002);
  // Leaning 75° to the ground, toward the wall.
  const up = rotateByEulerAngles(rotation, { x: 0, y: 1, z: 0 });
  expect((Math.asin(up.y) * 180) / Math.PI).toBeCloseTo(75, 6);
  expect(up.z).toBeLessThan(0);
});

test("the sprint's stalls stand between the terraces' front doors, each at least 0.7 m clear of a door's centre", () => {
  for (const side of ["north", "south"] as const) {
    const row = `lane-houses-${side}`;
    const terrace = document.objects.find(({ id }: CourseObject) => id === row)!;
    if (terrace.visual.shape !== "box") throw new Error(row);
    const { position, rotation } = terrace.transform;
    // The row's local +x runs east, or west once it is turned 180°.
    const east = Math.round(Math.cos((rotation.y * Math.PI) / 180));
    const doors = planHouseRow(terrace.visual.scale, row).houses.map(
      (house) => position.x + east * (house.start + house.front.door.u),
    );
    const stalls = document.objects.filter(({ id }: CourseObject) => id.startsWith(`lane-stall-${side}-`));
    expect(stalls).toHaveLength(5);
    for (const stall of stalls) {
      if (stall.visual.shape !== "box") throw new Error(stall.id);
      const half = stall.visual.scale.x / 2;
      for (const door of doors) {
        expect(Math.abs(door - stall.transform.position.x) - half, `${stall.id}, door at x ${door.toFixed(2)}`).toBeGreaterThanOrEqual(0.7);
      }
    }
  }
});

test("the playground's floor is drawn by clean sheets, earth and a flagged footpath, over every square that is not grass", () => {
  const floor = document.objects.filter(({ id }) => /^playground-(earth|footpath|grass)-\d/.test(id));
  // A footpath square is paving under its flags, which a tire sounds on.
  expect(new Set(floor.map(({ visual }) => visual.material))).toEqual(new Set(["earth", "kerb", "lawn"]));
  // Each clean sheet lies on the ground, colliding with nothing.
  const sheets = document.objects.filter(({ id }) => /^playground-(path-|earth-sheet-)/.test(id));
  expect(sheets).toHaveLength(10);
  for (const sheet of sheets) {
    expect(sheet.collision).toBeNull();
    expect(drawsCourseTopFaceOnly(sheet)).toBe(true);
    expect(drawsCourseFlags(sheet, true)).toBe(sheet.visual.material === "concrete");
  }
  // No square but grass shows past the sheets: sampled every 5 cm.
  const under = (x: number, z: number) =>
    sheets.some(({ transform: { position, rotation }, visual }) => {
      if (visual.shape !== "box") return false;
      const turn = (rotation.y * Math.PI) / 180;
      const [dx, dz] = [x - position.x, z - position.z];
      return (
        Math.abs(dx * Math.cos(turn) - dz * Math.sin(turn)) <= visual.scale.x / 2 + 1e-9 &&
        Math.abs(dx * Math.sin(turn) + dz * Math.cos(turn)) <= visual.scale.z / 2 + 1e-9
      );
    });
  let bare = 0;
  for (const { transform: { position }, visual } of floor) {
    if (visual.material === "lawn" || visual.shape !== "box") continue;
    for (let x = position.x - visual.scale.x / 2 + 0.025; x < position.x + visual.scale.x / 2; x += 0.05) {
      for (let z = position.z - visual.scale.z / 2 + 0.025; z < position.z + visual.scale.z / 2; z += 0.05) {
        if (!under(x, z)) bare += 1;
      }
    }
  }
  expect(bare).toBe(0);
});

test("the sandpit is sand in a pit, inside sleepers level with the ground, where the playground's squares leave room", () => {
  const top = ({ transform, visual }: CourseObject) => (visual.shape === "arc" ? 0 : transform.position.y + visual.scale.y / 2);
  const area = (objects: CourseObject[]) =>
    objects.reduce((sum, { visual }) => sum + (visual.shape === "arc" ? 0 : visual.scale.x * visual.scale.z), 0);
  const sand = document.objects.filter(({ id }) => id === "playground-sandpit");
  const sleepers = document.objects.filter(({ id }) => id.startsWith("playground-sandpit-sleeper-"));
  // A kart in the pit drives on sand, a little below the sleepers it crosses to get there.
  expect(sand.map(({ collision }) => collision?.surfaceMaterial.id)).toEqual(["surface.sand"]);
  expect(top(sand[0])).toBeCloseTo(-0.03, 6);
  expect(sleepers).toHaveLength(6);
  for (const sleeper of sleepers) {
    expect(top(sleeper)).toBeCloseTo(0, 6);
    expect(sleeper.collision?.role).toBe("drivable-surface");
    // Its inner face shows above the sand, so it is not drawn as a ground slab is, by its top alone.
    expect(drawsCourseGroundTopOnly(sleeper, true)).toBe(false);
  }
  // The pit and the squares round it make up the playground's whole floor, 15.5 m by 13.5 m.
  const floor = document.objects.filter(({ id }) => /^playground-(earth|footpath|grass)-\d/.test(id));
  expect(area([...floor, ...sand, ...sleepers])).toBeCloseTo(15.5 * 13.5, 6);
});

test("nothing but the sandpit's sand is sunk below the ground, so no ground slab's side is ever seen", () => {
  // A village's ground slabs draw their top faces only (drawsCourseGroundTopOnly).
  const sunk = document.objects.filter(({ transform, visual }) => {
    const height = visual.shape === "arc" ? 0 : visual.scale.y;
    return transform.rotation.x === 0 && transform.rotation.z === 0 && transform.position.y + height / 2 < -0.001;
  });
  expect(sunk.map(({ id }) => id)).toEqual(["playground-sandpit"]);
});

test("behind the back lane's walls, the yards' houses, lean-tos, and trees stand clear of the lane, the playground, and every solid", () => {
  type Point = { x: number; z: number };
  /** A box's footprint: its corners in plan. */
  const footprint = ({ transform, visual }: CourseObject): Point[] => {
    if (visual.shape !== "box") throw new Error("box");
    const yaw = (transform.rotation.y * Math.PI) / 180;
    const [hx, hz] = [visual.scale.x / 2, visual.scale.z / 2];
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({
      x: transform.position.x + a! * hx * Math.cos(yaw) + b! * hz * Math.sin(yaw),
      z: transform.position.z - a! * hx * Math.sin(yaw) + b! * hz * Math.cos(yaw),
    }));
  };
  /** How deep two footprints overlap: the least overlap along any of their sides' normals. */
  const overlap = (a: Point[], b: Point[]) =>
    Math.min(
      ...[a, b].flatMap((shape) =>
        [0, 1].map((k) => {
          const [p, q] = [shape[k]!, shape[k + 1]!];
          const length = Math.hypot(q.x - p.x, q.z - p.z);
          const axis = { x: -(q.z - p.z) / length, z: (q.x - p.x) / length };
          const span = (shape: Point[]) => shape.map(({ x, z }) => x * axis.x + z * axis.z);
          return Math.min(Math.max(...span(a)), Math.max(...span(b))) - Math.max(Math.min(...span(a)), Math.min(...span(b)));
        }),
      ),
    );
  /** How far a point lies outside a footprint. */
  const outside = (point: Point, shape: Point[]) =>
    overlap([point, point, point, point], shape) > 0
      ? 0
      : Math.min(
          ...shape.map((p, k) => {
            const q = shape[(k + 1) % 4]!;
            const t = Math.max(0, Math.min(1, ((point.x - p.x) * (q.x - p.x) + (point.z - p.z) * (q.z - p.z)) / ((q.x - p.x) ** 2 + (q.z - p.z) ** 2)));
            return Math.hypot(point.x - p.x - (q.x - p.x) * t, point.z - p.z - (q.z - p.z) * t);
          }),
        );
  // The back lane's centre line from the archway to the playground's corner, 3 m wide, and the playground.
  const lane = [{ x: 39.248711, z: 16.6 }, { x: 33, z: 20.207259 }, { x: 33, z: 26 }, { x: 30.43934, z: 28.56066 }];
  const inLane = (point: Point) =>
    lane.slice(0, -1).some((p, k) => outside(point, [p, lane[k + 1]!, lane[k + 1]!, p]) < 1.5);
  const inPlayground = ({ x, z }: Point) => x > 16 && x < 31.5 && z > 27.4 && z < 41;
  const buildings = document.objects.filter(({ id }: CourseObject) => /^yards-(houses|lean-to)-/.test(id));
  const trees = document.objects.filter(({ id }: CourseObject) => id.startsWith("yards-tree-"));
  expect(buildings).toHaveLength(4);
  expect(trees).toHaveLength(7);
  const solids = document.objects.filter(
    (object: CourseObject) =>
      object.visual.shape === "box" &&
      (object.collision?.role === "solid-obstacle" || object.kit) &&
      object.transform.position.y - object.visual.scale.y / 2 < 3,
  );
  for (const building of buildings) {
    const shape = footprint(building);
    for (const solid of solids) {
      if (solid !== building) expect(overlap(shape, footprint(solid)), `${building.id} and ${solid.id}`).toBeLessThanOrEqual(1e-6);
    }
    for (let i = 0; i <= 20; i++) {
      for (let j = 0; j <= 20; j++) {
        const point = {
          x: shape[0]!.x + ((shape[1]!.x - shape[0]!.x) * i + (shape[3]!.x - shape[0]!.x) * j) / 20,
          z: shape[0]!.z + ((shape[1]!.z - shape[0]!.z) * i + (shape[3]!.z - shape[0]!.z) * j) / 20,
        };
        expect(inLane(point) || inPlayground(point), `${building.id} at ${point.x.toFixed(2)}, ${point.z.toFixed(2)}`).toBe(false);
      }
    }
  }
  // Each tree's trunk at least 1.2 m from any wall or building, outside the lane and the playground.
  for (const tree of trees) {
    const trunk = { x: tree.transform.position.x, z: tree.transform.position.z };
    expect(inLane(trunk) || inPlayground(trunk), tree.id).toBe(false);
    for (const solid of solids) expect(outside(trunk, footprint(solid)), `${tree.id} and ${solid.id}`).toBeGreaterThanOrEqual(1.2);
  }
});

const byId = (id: string) => document.objects.find((object: CourseObject) => object.id === id)!;
/** A part's corners (a round's box's) in its frame's box, centred on x and z, from the ground on y. */
const local = (frame: CourseObject, part: CourseObject) => {
  if (part.visual.shape === "arc" || frame.visual.shape !== "box") throw new Error("box");
  const { scale } = part.visual;
  const unturn = { x: 0, y: -frame.transform.rotation.y, z: 0 };
  return [-1, 1].flatMap((a) =>
    [-1, 1].flatMap((b) =>
      [-1, 1].map((c) => {
        const turned = rotateByEulerAngles(part.transform.rotation, { x: (a * scale.x) / 2, y: (b * scale.y) / 2, z: (c * scale.z) / 2 });
        const at = rotateByEulerAngles(unturn, {
          x: part.transform.position.x + turned.x - frame.transform.position.x,
          y: part.transform.position.y + turned.y,
          z: part.transform.position.z + turned.z - frame.transform.position.z,
        });
        return { corner: [a, b, c], ...at };
      }),
    ),
  );
};

test("each playground frame stands over its solid parts, drawn where its modeller put them", () => {
  const frames = document.objects.filter(({ model }: CourseObject) => model === "climbing-frame" || model === "swing-set" || model === "seesaw" || model === "bench");
  const partsOf = (frame: CourseObject) => {
    if (frame.model === "climbing-frame") return document.objects.filter(({ id }: CourseObject) => /^playground-(tower-|bridge$|slide$)/.test(id));
    if (frame.model === "swing-set") return document.objects.filter(({ id }: CourseObject) => id.startsWith("playground-swing-leg-"));
    if (frame.model === "seesaw") return [byId("playground-seesaw-pivot"), byId("playground-seesaw")];
    return document.objects.filter(({ id }: CourseObject) => id.startsWith(`${frame.id}-`));
  };
  // Two benches in the playground, eight in the hall, one in each of two yards, five on the green, and one
  // against the cottage by the street.
  expect(frames.map(({ model }: CourseObject) => model).sort()).toEqual([...Array(18).fill("bench"), "climbing-frame", "seesaw", "swing-set"]);
  for (const frame of frames) {
    expect(frame.collision, frame.id).toBeNull();
    const parts = partsOf(frame);
    expect(parts.length, frame.id).toBe({ "climbing-frame": 12, "swing-set": 4, seesaw: 2, bench: 3 }[frame.model as string]);
    if (frame.visual.shape !== "box") throw new Error("box");
    const { scale } = frame.visual;
    for (const part of parts) {
      expect(part.part, part.id).toBe(true);
      // A tilted part's foot (the slide's, a swing leg's) dips a little below the ground, where nothing sees it.
      const tilted = part.transform.rotation.x !== 0 || part.transform.rotation.z !== 0;
      for (const { x, y, z } of local(frame, part)) {
        expect(Math.abs(x), part.id).toBeLessThanOrEqual(scale.x / 2 + 1e-6);
        expect(y, part.id).toBeGreaterThanOrEqual(tilted ? -0.05 : -1e-6);
        expect(y, part.id).toBeLessThanOrEqual(scale.y + 1e-6);
        expect(Math.abs(z), part.id).toBeLessThanOrEqual(scale.z / 2 + 1e-6);
      }
    }
  }

  // The climbing frame's upright solids span what its modeller covered, x, y, z, each to 2 mm.
  const climbing = frames.find(({ model }: CourseObject) => model === "climbing-frame")!;
  const span = (part: CourseObject) => {
    const corners = local(climbing, part);
    return (["x", "y", "z"] as const).map((axis) => [Math.min(...corners.map((c) => c[axis])), Math.max(...corners.map((c) => c[axis]))]);
  };
  const towers = { north: [-3.625, -2.425], south: [0.421, 1.621] } as const;
  for (const [side, z] of Object.entries(towers)) {
    expect(span(byId(`playground-tower-${side}`)).flat().every((value, i) => Math.abs(value - [-0.6, 0.6, 0.8, 0.9, ...z][i]!) <= 0.002), side).toBe(true);
    for (let leg = 1; leg <= 4; leg++) {
      const x = leg <= 2 ? [-0.6, -0.5] : [0.5, 0.6];
      const legZ = leg % 2 === 1 ? [z[0], z[0] + 0.1] : [z[1] - 0.1, z[1]];
      expect(span(byId(`playground-tower-${side}-leg-${leg}`)).flat().every((value, i) => Math.abs(value - [...x, 0, 0.8, ...legZ][i]!) <= 0.002), `${side} leg ${leg}`).toBe(true);
    }
  }
  expect(span(byId("playground-bridge")).flat().every((value, i) => Math.abs(value - [-0.4, 0.4, 0.76, 0.86, -2.425, 0.421][i]!) <= 0.002)).toBe(true);
  // The slide's top runs from 0.9 m up at the south tower to 0.05 m at its foot, 0.6 m wide.
  const top = local(climbing, byId("playground-slide")).filter(({ corner }) => corner[1] === 1);
  for (const [z, y] of [[1.621, 0.9], [3.525, 0.05]]) {
    const end = top.filter((point) => Math.abs(point.z - z) <= 0.002);
    expect(end.map(({ x }) => Math.round(x * 1000) / 1000).sort()).toEqual([-0.3, 0.3]);
    for (const point of end) expect(Math.abs(point.y - y), `slide at z ${z}`).toBeLessThanOrEqual(0.002);
  }

  // Each swing set leg runs from the beam's end, 2.1 m up, to the ground 1 m to either side.
  const swings = frames.find(({ model }: CourseObject) => model === "swing-set")!;
  for (const leg of document.objects.filter(({ id }: CourseObject) => id.startsWith("playground-swing-leg-"))) {
    if (leg.visual.shape !== "box") throw new Error("box");
    const half = rotateByEulerAngles(leg.transform.rotation, { x: 0, y: leg.visual.scale.y / 2, z: 0 });
    const [high, low] = [1, -1].map((sign) => ({
      x: leg.transform.position.x + sign * half.x - swings.transform.position.x,
      y: leg.transform.position.y + sign * half.y,
      z: leg.transform.position.z + sign * half.z - swings.transform.position.z,
    }));
    const east = leg.id.includes("-east-") ? 1 : -1;
    const south = leg.id.endsWith("-south") ? 1 : -1;
    for (const [point, expected] of [[high!, { x: east * 1.5, y: 2.1, z: 0 }], [low!, { x: east * 1.5, y: 0, z: south }]] as const) {
      for (const axis of ["x", "y", "z"] as const) expect(Math.abs(point[axis] - expected[axis]), `${leg.id} ${axis}`).toBeLessThanOrEqual(0.002);
    }
    expect(leg.visual.scale.x).toBeCloseTo(0.12, 6);
  }

  // The seesaw's plank is down at the end the model's front (+z) is.
  const seesaw = frames.find(({ model }: CourseObject) => model === "seesaw")!;
  const plank = byId("playground-seesaw");
  if (plank.visual.shape !== "box") throw new Error("box");
  const length = plank.visual.scale.z;
  const [one, other] = [1, -1].map((sign) => rotateByEulerAngles(plank.transform.rotation, { x: 0, y: 0, z: (sign * length) / 2 }));
  const low = one!.y < other!.y ? one! : other!;
  const front = rotateByEulerAngles(seesaw.transform.rotation, { x: 0, y: 0, z: 1 });
  expect(low.y).toBeLessThan(-0.3);
  expect(low.x * front.x + low.z * front.z).toBeGreaterThan(1.4);
});

test("the Long Table's solids lie inside the models that draw them, the ramp's top on its boards' slope", () => {
  for (const [model, parts] of [
    ["table-deck", 5],
    ["table-ramp", 5],
  ] as const) {
    const frame = byId(`hall-${model}`);
    const solids = document.objects.filter(({ id }: CourseObject) => id.startsWith(model.replace("table-", "hall-")));
    expect(solids, model).toHaveLength(parts);
    for (const solid of solids) {
      expect(solid.part, solid.id).toBe(true);
      const corners = local(frame, solid);
      if (solid.id === "hall-ramp") {
        // From the deck's edge, 0.76 m up, to the floor. Beneath, the slab dips into the deck and the ground.
        const top = corners.filter(({ corner }) => corner[1] === 1);
        for (const { corner, x, y, z } of top) {
          expect(x).toBeCloseTo(corner[0]! * 3.6, 5);
          expect(y).toBeCloseTo(corner[0]! < 0 ? 0.76 : 0, 5);
          expect(Math.abs(z)).toBeCloseTo(1.35, 5);
        }
        continue;
      }
      for (const { x, y, z } of corners) {
        expect(Math.abs(x), solid.id).toBeLessThanOrEqual(3.6 + 1e-6);
        expect(Math.abs(z), solid.id).toBeLessThanOrEqual(1.35 + 1e-6);
        expect(y, solid.id).toBeGreaterThanOrEqual(-1e-6);
        expect(y, solid.id).toBeLessThanOrEqual(0.76 + 1e-6);
      }
    }
  }
});

test("a kart crosses under the Long Table between its trestles, never along it", () => {
  const rows = document.objects
    .filter(({ id }: CourseObject) => id.startsWith("hall-deck-trestles-"))
    .map((row) => {
      const corners = local(byId("hall-table-deck"), row);
      const reach = (axis: "x" | "y" | "z") => [Math.min(...corners.map((at) => at[axis])), Math.max(...corners.map((at) => at[axis]))];
      // Each row is shut from the floor to the tops, right across.
      expect(reach("z")[0], row.id).toBeCloseTo(-1.35, 6);
      expect(reach("z")[1], row.id).toBeCloseTo(1.35, 6);
      expect(reach("y")[0], row.id).toBeCloseTo(0, 6);
      expect(reach("y")[1], row.id).toBeCloseTo(0.66, 6);
      return reach("x");
    });
  // Each row is 0.4 m deep about its trestles, 0.54 m in from a table's ends, as they are drawn; the last runs on
  // under the ramp's top end.
  const drawn = [[-3.26, -2.86], [-0.74, -0.34], [0.34, 0.74], [2.86, 3.6]];
  expect(rows).toHaveLength(drawn.length);
  rows.forEach((row, i) => row.forEach((at, end) => expect(at).toBeCloseTo(drawn[i]![end]!, 6)));
  // The widest kart is 0.46 m.
  rows.slice(1).forEach(([start], i) => expect(start! - rows[i]![1]!).toBeGreaterThan(0.6));
});

test("the hall's planters and gates close its long sides end to end, each gate hung on a post, and its lamps hang clear", () => {
  /** An object's footprint along an axis, however it is turned by quarter turns, and its height. */
  const span = (object: CourseObject, axis: "x" | "y" | "z") => {
    if (object.visual.shape !== "box") throw new Error(object.id);
    const size = rotateByEulerAngles(object.transform.rotation, object.visual.scale);
    const half = Math.abs(size[axis]) / 2;
    return [object.transform.position[axis] - half, object.transform.position[axis] + half] as const;
  };
  const same = (one: readonly number[], other: readonly number[]) => one.every((value, i) => Math.abs(value - other[i]!) <= 1e-3);
  const posts = document.objects.filter(({ model }: CourseObject) => model === "hall-post");
  expect(posts).toHaveLength(24);
  const hedges = document.objects.filter(({ id }: CourseObject) => /^hall-hedge-(north|south|east)-(west|east|north|south)$/.test(id));
  expect(hedges).toHaveLength(6);
  const troughsOf = (hedge: CourseObject) => document.objects.filter(({ id }: CourseObject) => id.startsWith(`${hedge.id}-trough-`));
  for (const hedge of hedges) {
    expect(hedge.part, hedge.id).toBe(true);
    const privet = byId(`${hedge.id}-privet`);
    expect(privet.visual.material, privet.id).toBe("hedge");
    const across = hedge.id.startsWith("hall-hedge-east") ? "x" : "z";
    for (const axis of ["x", "z"] as const) expect(same(span(privet, axis), span(hedge, axis)), privet.id).toBe(true);
    expect(same(span(privet, "y"), [0.3, 1]), privet.id).toBe(true);
    for (const trough of troughsOf(hedge)) {
      expect(same(span(trough, across), span(hedge, across)), trough.id).toBe(true);
      expect(span(trough, "y")[0], trough.id).toBeCloseTo(0, 6);
    }
  }
  const row = (name: string) => hedges.filter(({ id }: CourseObject) => id.startsWith(`hall-hedge-${name}-`));
  for (const side of ["north", "south"] as const) {
    const gate = byId(`hall-wicket-${side}`);
    const jamb = byId(`hall-wicket-${side}-jamb`);
    if (gate.visual.shape !== "box" || gate.collision?.shape !== "box") throw new Error(gate.id);
    // From west to east: the hall's sixth post, which it is hung on, the leaf, and the latch post, a centimeter either
    // side of the leaf. A kart racing west through the hall meets each gate's free end first.
    const post = posts.find((candidate: CourseObject) => candidate.id.includes(side) && Math.abs(span(gate, "x")[0] - span(candidate, "x")[1] - 0.01) <= 1e-6)!;
    expect(post, gate.id).toBeDefined();
    expect(post.transform.position.x, gate.id).toBeCloseTo(2, 6);
    expect(span(jamb, "x")[0] - span(gate, "x")[1], gate.id).toBeCloseTo(0.01, 6);
    // All flush on the hall's side with the hedge, the leaf's collider too, so a kart sliding along meets no pocket.
    const inward = side === "north" ? 1 : -1;
    const front = (object: CourseObject) => Math.max(...span(object, "z").map((z) => z * inward));
    for (const object of [jamb, post, row(side)[0]!]) expect(front(object), object.id).toBeCloseTo(front(gate), 6);
    const { offset, halfExtents } = gate.collision;
    expect(offset.position.z + halfExtents.z, gate.id).toBeCloseTo(gate.visual.scale.z / 2, 6);
    expect(halfExtents.z, gate.id).toBeGreaterThanOrEqual(0.05);
    // Its front faces into the hall, and it swings a quarter turn away from it on its hinge at the post: the south
    // gate turned half round and hung on its right, the north one unturned and hung on its left.
    expect(rotateByEulerAngles(gate.transform.rotation, { x: 0, y: 0, z: 1 }).z * inward).toBeCloseTo(1, 6);
    expect(gate.door).toEqual({ hinge: side === "north" ? "left" : "right", opens: "back", stop: 90, type: { id: "door.wicket-gate", version: 1 } });
    const { x: width, z: thickness } = gate.visual.scale;
    const pin = gate.transform.position.x + rotateByEulerAngles(gate.transform.rotation, getCourseDoorFrame(gate).hinge).x;
    expect(pin, gate.id).toBeCloseTo(span(gate, "x")[0], 6);
    // The corner that swings widest, the leaf's front edge at the latch, clears the latch post.
    expect(pin + Math.hypot(width, thickness), gate.id).toBeLessThan(span(jamb, "x")[0] - 0.005);
    // End to end from one hedge's end to the other's. Only that post stands between a gate and a trough.
    const gateway = [span(post, "x")[1], span(jamb, "x")[1]] as [number, number];
    const pieces = [gateway, ...row(side).flatMap(troughsOf).map((object) => span(object, "x"))].sort((a, b) => a[0] - b[0]);
    const run = [gateway, ...row(side).map((object) => span(object, "x"))].sort((a, b) => a[0] - b[0]);
    expect(same([pieces[0]![0], pieces.at(-1)![1]], [run[0]![0], run.at(-1)![1]]), side).toBe(true);
    for (let i = 1; i < run.length; i++) expect(run[i]![0], side).toBeCloseTo(run[i - 1]![1], 5);
    const gaps = pieces.slice(1).flatMap(([start], i) => (Math.abs(start - pieces[i]![1]) <= 1e-3 ? [] : [[pieces[i]![1], start]]));
    expect(gaps, side).toHaveLength(1);
    expect(gaps[0]![1]! - gaps[0]![0]!, side).toBeCloseTo(0.1, 6);
    expect(gaps[0]![0]! >= span(post, "x")[0] - 1e-6 && gaps[0]![1]! <= span(post, "x")[1] + 1e-6, side).toBe(true);
  }
  // The east end's, along z, the whole of each hedge.
  for (const hedge of row("east")) {
    const pieces = troughsOf(hedge).map((object: CourseObject) => span(object, "z")).sort((a, b) => a[0] - b[0]);
    expect(same([pieces[0]![0], pieces[0]![1], pieces[1]![1]], [span(hedge, "z")[0], pieces[1]![0], span(hedge, "z")[1]]), hedge.id).toBe(true);
  }
  // Each lamp's top meets the underside of the beam across the hall there, and it hangs above the portrait chase
  // camera of a kart in the air over the Long Table (2.2 m at most).
  const roof = byId("hall-roof");
  if (roof.visual.shape !== "box") throw new Error(roof.id);
  const beams = buildHall(planHall(roof.visual.scale, roof.id)).meshes.mineral.positions;
  const under = roof.transform.position.y - roof.visual.scale.y / 2;
  const lamps = document.objects.filter(({ model }: CourseObject) => model === "pendant-lamp");
  expect(lamps).toHaveLength(5);
  for (const lamp of lamps) {
    const [foot, top] = span(lamp, "y");
    expect(foot, lamp.id).toBeGreaterThan(2.3);
    const beam: number[] = [];
    for (let i = 0; i < beams.length; i += 3) {
      // A beam's ends, past the knee braces at the posts.
      const end = Math.abs(beams[i + 2]!) > 5;
      if (end && Math.abs(beams[i]! + roof.transform.position.x - lamp.transform.position.x) < 0.08) beam.push(under + beams[i + 1]!);
    }
    expect(top, lamp.id).toBeCloseTo(Math.min(...beam), 6);
    expect(lamp.transform.position.z, lamp.id).toBe(roof.transform.position.z);
  }
});

test("the square's west terrace is a house row whose front stands where the house fronts stood, on ground under the whole row", () => {
  const row = byId("square-houses-west");
  if (row.visual.shape !== "box") throw new Error(row.id);
  expect(row.kit).toBe("house-row");
  const { position, rotation } = row.transform;
  const { x: length, y: eaves, z: depth } = row.visual.scale;
  // Its front (local +Z) faces east into the square, at x −24 from z 24 to 50.
  const front = rotateByEulerAngles(rotation, { x: 0, y: 0, z: 1 });
  expect(front.x).toBeCloseTo(1, 9);
  expect(position.x + depth / 2).toBeCloseTo(-24, 9);
  expect([position.z - length / 2, position.z + length / 2]).toEqual([24, 50]);
  expect(position.y - eaves / 2).toBeCloseTo(0, 9);
  expect(eaves).toBe(5.4);
  expect(depth).toBe(7.2);
  // Every point under it, its walls' feet too, stands on a ground slab whose top is the course's level.
  const grounds = document.objects.filter(
    ({ collision, visual, transform }: CourseObject) =>
      collision?.role === "drivable-surface" && visual.shape === "box" && Math.abs(transform.position.y + visual.scale.y / 2) <= 1e-9,
  );
  const under = (x: number, z: number) =>
    grounds.some(({ transform, visual }: CourseObject) => {
      if (visual.shape !== "box" || transform.rotation.y !== 0) return false;
      return Math.abs(x - transform.position.x) <= visual.scale.x / 2 + 1e-9 && Math.abs(z - transform.position.z) <= visual.scale.z / 2 + 1e-9;
    });
  for (let x = position.x - depth / 2 - 0.4; x <= position.x + depth / 2 + 1e-9; x += 0.2) {
    for (let z = 24; z <= 50 + 1e-9; z += 0.25) expect(under(x, z), `${x.toFixed(2)}, ${z.toFixed(2)}`).toBe(true);
  }
});

test("three chalk arrows lie on the square's racing line round the lime, pointing the way round, colliding with nothing", () => {
  const lime = byId("square-lime-seat").transform.position;
  [25, 90, 155].forEach((angle, index) => {
    const shaft = byId(`square-arrow-${index + 1}`);
    const strokes = ["inside", "outside"].map((side) => byId(`square-arrow-${index + 1}-${side}`));
    for (const object of [shaft, ...strokes]) {
      if (object.visual.shape !== "box") throw new Error(object.id);
      expect(object.collision, object.id).toBeNull();
      expect(object.visual.material, object.id).toBe("line");
    }
    // 4.6 m from the lime at its angle: 0° north of it, 90° west.
    const at = shaft.transform.position;
    expect(Math.hypot(at.x - lime.x, at.z - lime.z), shaft.id).toBeCloseTo(4.6, 6);
    expect((Math.atan2(lime.x - at.x, lime.z - at.z) * 180) / Math.PI, shaft.id).toBeCloseTo(angle, 4);
    // A 1 m shaft along the way round (from 0° toward 180°), its head at its leading end.
    if (shaft.visual.shape !== "box") throw new Error(shaft.id);
    expect(shaft.visual.scale.x).toBe(1);
    const along = rotateByEulerAngles(shaft.transform.rotation, { x: 1, y: 0, z: 0 });
    const ahead = { x: -Math.cos((angle * Math.PI) / 180), z: Math.sin((angle * Math.PI) / 180) };
    expect(Math.abs(along.x * ahead.x + along.z * ahead.z), shaft.id).toBeCloseTo(1, 9);
    const tip = { x: at.x + 0.5 * ahead.x, z: at.z + 0.5 * ahead.z };
    for (const stroke of strokes) {
      if (stroke.visual.shape !== "box") throw new Error(stroke.id);
      const dir = rotateByEulerAngles(stroke.transform.rotation, { x: 1, y: 0, z: 0 });
      const half = stroke.visual.scale.x / 2;
      const ends = [1, -1].map((sign) => ({ x: stroke.transform.position.x + sign * half * dir.x, z: stroke.transform.position.z + sign * half * dir.z }));
      // Each of the head's strokes meets the shaft's leading end and runs back from it.
      const [near, far] = ends.sort((a, b) => Math.hypot(a.x - tip.x, a.z - tip.z) - Math.hypot(b.x - tip.x, b.z - tip.z));
      expect(Math.hypot(near!.x - tip.x, near!.z - tip.z), stroke.id).toBeLessThan(1e-5);
      expect((far!.x - tip.x) * ahead.x + (far!.z - tip.z) * ahead.z, stroke.id).toBeLessThan(0);
    }
  });
});

test("the square's and the green's crates are lugs end to end over their solids, never two alike side by side, and the square's seat a model over its post", () => {
  const arc = Array.from({ length: 30 }, (_, k) => `square-arc-${k + 1}`);
  const lugsOf = (id: string) => document.objects.filter((object: CourseObject) => object.id.startsWith(`${id}-lug-`));
  // From the hall's north aisle round the arc and back east, the gap's row, and the green's row across the forecourts.
  const runs = [["square-crates-in", ...arc, "square-crates-out"], ["square-crates-gap"], ["green-crates"]];
  const counts: Record<string, number> = { "square-crates-in": 7, "square-crates-out": 8, "square-crates-gap": 4, "green-crates": 10 };
  const lugs = runs.flat().flatMap((id) => {
    const crate = byId(id);
    if (crate.visual.shape !== "box") throw new Error(id);
    expect([crate.part, crate.visual.material, crate.collision?.friction], id).toEqual([true, "timber", 2]);
    const own = lugsOf(id);
    expect(own, id).toHaveLength(counts[id] ?? 1);
    // Each lug's plan inside its crate's grown by 1 cm, on the ground, its fruit 4 cm above the solid; together they
    // cover the crate from end to end.
    const { x: length, y: height, z: depth } = crate.visual.scale;
    const spans = own.map((lug) => {
      expect(lug.collision, lug.id).toBeNull();
      const corners = local(crate, lug);
      for (const { x, y, z } of corners) {
        expect(Math.abs(x), lug.id).toBeLessThanOrEqual(length / 2 + 0.01);
        expect(Math.abs(z), lug.id).toBeLessThanOrEqual(depth / 2 + 0.01);
        expect(Math.abs(y - (y > 0.1 ? height + 0.04 : 0)), lug.id).toBeLessThan(1e-6);
      }
      return [Math.min(...corners.map(({ x }) => x)), Math.max(...corners.map(({ x }) => x))] as const;
    });
    spans.sort((a, b) => a[0] - b[0]);
    expect(spans[0]![0] + length / 2, id).toBeLessThan(0.01);
    expect(length / 2 - spans.at(-1)![1], id).toBeLessThan(0.01);
    spans.slice(1).forEach(([start], k) => expect(start - spans[k]![1], id).toBeLessThan(0.05));
    return own;
  });
  expect(lugs).toHaveLength(49 + 10);
  expect(document.objects.filter(({ model }: CourseObject) => model?.startsWith("lug-") && model !== "lug-stack")).toHaveLength(lugs.length);
  for (const run of runs) {
    const kinds = run.flatMap((id) => lugsOf(id).map(({ model }: CourseObject) => model));
    kinds.slice(1).forEach((kind, k) => expect(kind, `${run[0]} lug ${k + 2}`).not.toBe(kinds[k]));
  }
  // The seat's round post is a part, under the one modelled seat on its centre.
  const seat = byId("square-lime-seat");
  const stones = document.objects.filter(({ model }: CourseObject) => model === "lime-seat");
  expect(stones).toHaveLength(1);
  expect(seat.part).toBe(true);
  expect(seat.collision?.shape).toBe("cylinder");
  const [over] = stones;
  if (over!.visual.shape !== "box" || seat.visual.shape !== "cylinder") throw new Error(seat.id);
  expect(over!.collision).toBeNull();
  expect([over!.transform.position.x, over!.transform.position.z]).toEqual([seat.transform.position.x, seat.transform.position.z]);
  expect(over!.transform.position.y - over!.visual.scale.y / 2).toBeCloseTo(0, 9);
  expect(over!.visual.scale).toEqual(seat.visual.scale);
});

test("the pump stands over its column, its trough before it, and the terrace's things stand on its front, solid where a kart touches them, clear of its doors and the crates", () => {
  const crates = document.objects.filter(({ id }: CourseObject) => /^square-(arc-\d+|crates-(in|out|gap))$/.test(id));
  /** How far a point is outside a crate's collider, in plan. */
  const clear = (point: { x: number; z: number }) =>
    Math.min(
      ...crates.map(({ collision, transform }: CourseObject) => {
        if (collision?.shape !== "box") throw new Error("box");
        const yaw = (transform.rotation.y * Math.PI) / 180;
        const dx = point.x - transform.position.x;
        const dz = point.z - transform.position.z;
        const x = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) - collision.halfExtents.x;
        const z = Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) - collision.halfExtents.z;
        return Math.hypot(Math.max(x, 0), Math.max(z, 0)) || Math.max(x, z);
      }),
    );
  /** Every corner of a modelled object's mesh, where it is drawn. */
  const drawn = (object: CourseObject) => {
    const { meshes } = getCourseModelMesh(object.model!);
    return [meshes.mineral, meshes.coat].flatMap(({ positions }) =>
      Array.from({ length: positions.length / 3 }, (_, i) => {
        const at = rotateByEulerAngles(object.transform.rotation, { x: positions[3 * i]!, y: positions[3 * i + 1]!, z: positions[3 * i + 2]! });
        return { x: at.x + object.transform.position.x, z: at.z + object.transform.position.z };
      }),
    );
  };
  // The pump's solid column lies inside its box, the trough's back within 10 cm of the column, and the pair 0.5 m
  // and more from every crate.
  const [pump, column, trough] = ["square-pump", "square-pump-column", "square-trough"].map(byId);
  expect([pump!.collision, column!.part, column!.collision?.role]).toEqual([null, true, "solid-obstacle"]);
  if (pump!.visual.shape !== "box" || trough!.visual.shape !== "box") throw new Error("box");
  for (const { x, y, z } of local(pump!, column!)) {
    expect(Math.abs(x)).toBeLessThanOrEqual(pump!.visual.scale.x / 2 + 1e-6);
    expect(y).toBeGreaterThanOrEqual(-1e-6);
    expect(y).toBeLessThanOrEqual(pump!.visual.scale.y + 1e-6);
    expect(Math.abs(z)).toBeLessThanOrEqual(pump!.visual.scale.z / 2 + 1e-6);
  }
  const { x: long, z: deep } = trough!.visual.scale;
  const gap = Math.min(...local(trough!, column!).map(({ x, z }) => Math.hypot(Math.max(Math.abs(x) - long / 2, 0), Math.max(Math.abs(z) - deep / 2, 0))));
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThanOrEqual(0.1 + 1e-6);
  expect(Math.min(...[...drawn(pump!), ...drawn(trough!)].map(clear))).toBeGreaterThanOrEqual(0.5);
  // The terrace's front doors, where the kit plans them.
  const row = byId("square-houses-west");
  if (row.visual.shape !== "box") throw new Error(row.id);
  const doors = planHouseRow(row.visual.scale, row.id).houses.map(
    ({ start, front }) => row.transform.position.z + rotateByEulerAngles(row.transform.rotation, { x: start + front.door.u, y: 0, z: 0 }).z,
  );
  expect(doors).toHaveLength(5);
  const terrace = document.objects.filter(({ id }: CourseObject) => id.startsWith("square-terrace-"));
  const things = terrace.filter(({ model }: CourseObject) => model);
  expect(things.map(({ model }: CourseObject) => model).sort()).toEqual(
    ["bicycle-a", "bicycle-b", "climbing-rose", "climbing-rose", "notice-board", ...Array(4).fill("pot-geraniums"), "tub-lavender", "tub-lavender"].sort(),
  );
  for (const thing of things) {
    expect(thing.collision, thing.id).toBeNull();
    // On the wall's east side, within 0.8 m of it, clear of every doorway, and 0.15 m clear of every crate.
    const points = drawn(thing);
    const [back, front] = [Math.min(...points.map(({ x }) => x)), Math.max(...points.map(({ x }) => x))];
    const [north, south] = [Math.min(...points.map(({ z }) => z)), Math.max(...points.map(({ z }) => z))];
    expect(back, thing.id).toBeGreaterThanOrEqual(-24 - 1e-6);
    expect(front, thing.id).toBeLessThanOrEqual(-24 + 0.8);
    for (const door of doors) expect(Math.max(north - door, door - south), `${thing.id} at the door at ${door}`).toBeGreaterThanOrEqual(0.45);
    expect(Math.min(...points.map(clear)), thing.id).toBeGreaterThanOrEqual(0.15);
    // Its solid parts stand on the ground inside its box in plan, and overlap no crate.
    const solids = terrace.filter(({ id, part }: CourseObject) => part && id.startsWith(`${thing.id}-`));
    expect(solids, thing.id).toHaveLength(thing.model === "notice-board" || thing.model?.startsWith("bicycle") ? 2 : 1);
    if (thing.visual.shape !== "box") throw new Error(thing.id);
    const { x: wide, z: deep } = thing.visual.scale;
    for (const solid of solids) {
      expect(solid.collision?.role, solid.id).toBe("solid-obstacle");
      if (solid.visual.shape === "arc") throw new Error(solid.id);
      const { scale, shape } = solid.visual;
      expect(solid.transform.position.y - scale.y / 2, solid.id).toBeCloseTo(0, 6);
      for (let k = 0; k < 360; k += 1) {
        // Out from its middle to its edge, each way round: a circle's, or a box's.
        const way = { x: Math.cos((k * Math.PI) / 180), y: 0, z: Math.sin((k * Math.PI) / 180) };
        const reach = shape === "cylinder" ? scale.x / 2 : Math.min(scale.x / 2 / Math.abs(way.x), scale.z / 2 / Math.abs(way.z));
        const edge = rotateByEulerAngles(solid.transform.rotation, { x: way.x * reach, y: 0, z: way.z * reach });
        const at = { x: solid.transform.position.x + edge.x, z: solid.transform.position.z + edge.z };
        expect(clear(at), solid.id).toBeGreaterThan(0);
        const inside = rotateByEulerAngles(
          { x: 0, y: -thing.transform.rotation.y, z: 0 },
          { x: at.x - thing.transform.position.x, y: 0, z: at.z - thing.transform.position.z },
        );
        expect(Math.abs(inside.x), solid.id).toBeLessThanOrEqual(wide / 2 + 0.01);
        expect(Math.abs(inside.z), solid.id).toBeLessThanOrEqual(deep / 2 + 0.01);
      }
    }
  }
  // The square's kit buildings' and models' triangles, of the course's.
  const attached = getCourseAttachedParts(document.objects);
  const triangles = (objects: CourseObject[]) =>
    objects.reduce((sum, object) => sum + estimateCourseObjectTriangles(object, attached.get(object.id)), 0);
  const square = triangles(document.objects.filter(({ id }: CourseObject) => id.startsWith("square-")));
  console.log(`the square's kit and models: ${square} triangles of the course's ${triangles(document.objects)} (limit ${COURSE_BUILDING_KIT_TRIANGLE_LIMIT})`);
});

test("the roofs' workshops are kit workshops on the blocks' boxes", () => {
  // By x then z, each from the ground to 2.5 m, under its roof's slabs.
  const blocks = [
    ["workshop-a-west", [-3, 20], [45.6, 56]],
    ["workshop-a-east", [20, 40], [43.2, 56]],
    ["workshop-b", [42, 72], [43.2, 56]],
  ] as const;
  for (const [name, x, z] of blocks) {
    const piece = byId(`${name}-block`);
    expect(piece.kit, piece.id).toBe("workshop");
    expect(piece.visual, piece.id).toEqual({ material: "kerb", scale: { x: x[1] - x[0], y: 2.5, z: +(z[1] - z[0]).toFixed(6) }, shape: "box" });
    expect(piece.transform, piece.id).toEqual({ position: { x: (x[0] + x[1]) / 2, y: 1.25, z: (z[0] + z[1]) / 2 }, rotation: { x: 0, y: 0, z: 0 } });
  }
});

test("the scaffold, the kicker, the crate shop's store, and the board ramp stand over their solid parts, the carpet collides with nothing, and the fittings stand on the roofs clear of the lane", () => {
  const foot = (object: CourseObject) => (object.visual.shape === "box" ? object.transform.position.y - object.visual.scale.y / 2 : NaN);
  // The scaffold ramp draws all of the ramp, its planks, toe board, outer uprights, and packing its parts: no box of it is drawn.
  const ramp = document.objects.filter(({ id }: CourseObject) => /^roofs-(ramp|scaffold)-/.test(id));
  const kicker = ["roofs-kicker", "roofs-kicker-apple-crates", "roofs-kicker-baulk"].map(byId);
  expect(ramp).toHaveLength(17);
  // The crate shop's store draws its posts and stock, and the board ramp its boards and trestles; the store's tar roof stays drawn and driven.
  const store = document.objects.filter(({ id }: CourseObject) => /^store-(post|stack)-/.test(id));
  const boards = ["store-boards", "store-boards-trestle"].map(byId);
  expect(store).toHaveLength(8);
  expect([byId("store-roof").part, byId("store-roof").visual.material, byId("store-roof").collision?.role]).toEqual([undefined, "asphalt", "drivable-surface"]);
  for (const [model, parts] of [["scaffold-ramp", ramp], ["door-kicker", kicker], ["crate-store", store], ["board-ramp", boards]] as const) {
    const frames = document.objects.filter((object: CourseObject) => object.model === model);
    expect(frames, model).toHaveLength(1);
    const frame = frames[0]!;
    if (frame.visual.shape !== "box") throw new Error(frame.id);
    const { scale } = frame.visual;
    for (const part of parts) {
      expect([part.part, part.collision === null], part.id).toEqual([true, false]);
      // A slope's underside, 0.1 m below its top, dips under what the frame stands on at its foot and reaches
      // past the frame's end under its top's high edge, where nothing sees it.
      const tilted = part.transform.rotation.z !== 0;
      for (const { corner, x, y, z } of local(frame, part)) {
        const slack = tilted && corner[1] === -1 ? 0.1 : 1e-6;
        expect(Math.abs(x), part.id).toBeLessThanOrEqual(scale.x / 2 + slack);
        expect(Math.abs(z), part.id).toBeLessThanOrEqual(scale.z / 2 + 1e-6);
        expect(y - foot(frame), part.id).toBeGreaterThanOrEqual(-slack);
        expect(y - foot(frame), part.id).toBeLessThanOrEqual(scale.y + 1e-6);
      }
    }
  }
  const carpet = byId("roofs-carpet");
  expect([carpet.model, carpet.collision, foot(carpet)]).toEqual(["carpet", null, 2.6]);
  // Each fitting stands on a roof, its whole plan inside one roof's, and 1 m or more south of the lane (z 43.5 to 47.9).
  const blocks = document.objects.filter(({ id }: CourseObject) => /^workshop-.*-block$/.test(id));
  const under = (point: { x: number; z: number }) =>
    blocks.find(({ transform: { position }, visual }: CourseObject) => {
      if (visual.shape !== "box") throw new Error("box");
      return Math.abs(point.x - position.x) <= visual.scale.x / 2 + 1e-6 && Math.abs(point.z - position.z) <= visual.scale.z / 2 + 1e-6;
    })?.id;
  const fittings = document.objects.filter(({ id, model }: CourseObject) => id.startsWith("roofs-") && model && !["scaffold-ramp", "door-kicker", "carpet", "timber-stack", "sack-pile"].includes(model));
  expect(fittings.map(({ model }: CourseObject) => model).sort()).toEqual(
    ["roof-bed", "roof-bed", "roof-bed-empty", ...Array(4).fill("rooflight"), ...Array(9).fill("solar-panel"), "stair-head", "water-tank", "water-tank", "wheelbarrow"],
  );
  for (const fitting of fittings) {
    if (fitting.visual.shape !== "box") throw new Error(fitting.id);
    expect(fitting.collision?.role, fitting.id).toBe("solid-obstacle");
    expect(foot(fitting), fitting.id).toBeCloseTo(2.6, 9);
    const { scale } = fitting.visual;
    const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, c]) => {
      const corner = rotateByEulerAngles(fitting.transform.rotation, { x: (a! * scale.x) / 2, y: 0, z: (c! * scale.z) / 2 });
      return { x: fitting.transform.position.x + corner.x, z: fitting.transform.position.z + corner.z };
    });
    expect(new Set(corners.map(under)).size, fitting.id).toBe(1);
    expect(under(corners[0]!), fitting.id).toBeDefined();
    expect(Math.min(...corners.map(({ z }) => z)), fitting.id).toBeGreaterThanOrEqual(47.9 + 1);
  }
  // The roofs' kit buildings' and models' triangles, of the course's.
  const attached = getCourseAttachedParts(document.objects);
  const triangles = (objects: CourseObject[]) => objects.reduce((sum, object) => sum + estimateCourseObjectTriangles(object, attached.get(object.id)), 0);
  const area = triangles(document.objects.filter(({ id }: CourseObject) => id.startsWith("roofs-") || id.startsWith("workshop-")));
  console.log(`the roofs' kit and models: ${area} triangles of the course's ${triangles(document.objects)} (limit ${COURSE_BUILDING_KIT_TRIANGLE_LIMIT})`);
});

test("a chalk arrow lies on the ground before the scaffold ramp's foot, pointing up it, colliding with nothing", () => {
  const shaft = byId("roofs-arrow");
  const strokes = ["north", "south"].map((side) => byId(`roofs-arrow-${side}`));
  // The ramp's foot: x −3, from z 43.2 to 45.6.
  for (const object of [shaft, ...strokes]) {
    if (object.visual.shape !== "box") throw new Error(object.id);
    expect(object.collision, object.id).toBeNull();
    expect(object.visual.material, object.id).toBe("line");
    expect(object.transform.position.y - object.visual.scale.y / 2, object.id).toBeCloseTo(0, 9);
    const dir = rotateByEulerAngles(object.transform.rotation, { x: 1, y: 0, z: 0 });
    for (const sign of [1, -1]) expect(object.transform.position.x + (sign * object.visual.scale.x * dir.x) / 2, object.id).toBeLessThan(-3.5);
  }
  // Its leading end, straight on, meets the foot.
  const ahead = rotateByEulerAngles(shaft.transform.rotation, { x: 1, y: 0, z: 0 });
  const tip = { x: shaft.transform.position.x + 0.5 * ahead.x, z: shaft.transform.position.z + 0.5 * ahead.z };
  expect(ahead.x).toBeGreaterThan(0);
  const meets = tip.z + ((-3 - tip.x) / ahead.x) * ahead.z;
  expect(meets).toBeGreaterThan(43.2);
  expect(meets).toBeLessThan(45.6);
});

test("the green's garden wall is a kit yard wall on its old box", () => {
  const wall = byId("green-garden-wall");
  expect([wall.kit, wall.visual.material]).toEqual(["yard-wall", "kerb"]);
  expect(wall.visual).toMatchObject({ scale: { x: 0.2, y: 1.8, z: 5.7 } });
  expect(wall.transform).toEqual({ position: { x: 71.9, y: 0.9, z: 40.35 }, rotation: { x: 0, y: 0, z: 0 } });
  expect(wall.collision).toMatchObject({ halfExtents: { x: 0.1, y: 0.9, z: 2.85 }, role: "solid-obstacle", shape: "box" });
});

test("the green's path and the forecourts are flagged over their slabs, meeting edge to edge, the path's arrows on its flags", () => {
  /** A level box's plan and heights. */
  const extent = ({ transform: { position }, visual }: CourseObject) => {
    if (visual.shape !== "box") throw new Error("box");
    const { x, y, z } = visual.scale;
    return { x: [position.x - x / 2, position.x + x / 2], y: [position.y - y / 2, position.y + y / 2], z: [position.z - z / 2, position.z + z / 2] };
  };
  const coats = { "green-path-flags": /^green-path-\d+$/, "row-forecourt-flags": /^row-forecourt-\d+$/ };
  for (const [id, slabs] of Object.entries(coats)) {
    const coat = byId(id);
    expect([coat.collision, coat.visual.material, drawsCourseFlags(coat, true)], id).toEqual([null, "concrete", true]);
    const own = extent(coat);
    expect(own.y.map((y) => +y.toFixed(6)), id).toEqual([0, 0.004]);
    // Exactly over its slabs, which keep their tops at the ground.
    const under = document.objects.filter(({ id: each }: CourseObject) => slabs.test(each)).map(extent);
    for (const slab of under) expect(slab.y[1], id).toBeCloseTo(0, 9);
    for (const axis of ["x", "z"] as const) {
      expect(own[axis][0], id).toBeCloseTo(Math.min(...under.map((slab) => slab[axis][0])), 5);
      expect(own[axis][1], id).toBeCloseTo(Math.max(...under.map((slab) => slab[axis][1])), 5);
    }
  }
  expect(extent(byId("green-path-flags")).x[1]).toBe(extent(byId("row-forecourt-flags")).x[0]);
  for (const arrow of [1, 2, 3].flatMap((k) => [`green-arrow-${k}`, `green-arrow-${k}-north`, `green-arrow-${k}-south`])) {
    const object = byId(arrow);
    expect([object.collision, object.visual.material], arrow).toEqual([null, "line"]);
    expect(extent(object).y[0], arrow).toBeCloseTo(0.004, 9);
  }
});

/** A box's corners, or a round's box's, turned and placed. */
const corners = ({ transform: { position, rotation }, visual }: CourseObject) => {
  if (visual.shape === "arc") throw new Error("arc");
  return [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => {
    const p = rotateByEulerAngles(rotation, { x: (a * visual.scale.x) / 2, y: (b * visual.scale.y) / 2, z: (c * visual.scale.z) / 2 });
    return { x: position.x + p.x, y: position.y + p.y, z: position.z + p.z };
  })));
};
/** How far a point lies outside a level box's plan, or a round's box's, in its own frame. */
const outsidePlan = ({ transform, visual }: CourseObject, point: { x: number; z: number }) => {
  if (visual.shape === "arc") throw new Error("arc");
  const yaw = (transform.rotation.y * Math.PI) / 180;
  const dx = point.x - transform.position.x;
  const dz = point.z - transform.position.z;
  const localX = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) - visual.scale.x / 2;
  const localZ = Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) - visual.scale.z / 2;
  return Math.hypot(Math.max(localX, 0), Math.max(localZ, 0)) || Math.max(localX, localZ);
};

test("south of the green and the row, the orchard's own grass replaces the paving, its fruit trees 2.5 m clear of every wall, fence, and hedge, the lane, and the ground's edge", () => {
  const LANE_WEST = 154.4;
  const patches = [{ x: [72, LANE_WEST], z: [56, 70] }, { x: [120, 153.5], z: [49.5, 56] }];
  type Plan = { x: number[]; z: number[] };
  const plan = ({ transform: { position }, visual }: CourseObject): Plan => {
    if (visual.shape !== "box") throw new Error("box");
    return { x: [position.x - visual.scale.x / 2, position.x + visual.scale.x / 2], z: [position.z - visual.scale.z / 2, position.z + visual.scale.z / 2] };
  };
  const shared = (a: Plan, b: Plan) =>
    Math.max(0, Math.min(a.x[1]!, b.x[1]!) - Math.max(a.x[0]!, b.x[0]!)) * Math.max(0, Math.min(a.z[1]!, b.z[1]!) - Math.max(a.z[0]!, b.z[0]!));
  // The clearing's grass over the footprint (course-clearing.ts), just below the paving's level.
  const grass = getCourseClearingGround(document.enclosure, document.objects)!.pieces
    .filter((piece) => piece.inFootprint)
    .map((piece): Plan => ({
      x: [piece.center.x - piece.halfExtents.x, piece.center.x + piece.halfExtents.x],
      z: [piece.center.z - piece.halfExtents.z, piece.center.z + piece.halfExtents.z],
    }));
  const surfaces = document.objects.filter(({ category, visual }: CourseObject) => category === "surface" && visual.shape === "box");
  for (const patch of patches) {
    const area = (patch.x[1]! - patch.x[0]!) * (patch.z[1]! - patch.z[0]!);
    // Covered by the grass, its pieces side by side, with no paving or laid lawn over it.
    expect(grass.reduce((sum, piece) => sum + shared(piece, patch), 0)).toBeCloseTo(area, 3);
    for (const surface of surfaces) expect(shared(plan(surface), patch), surface.id).toBe(0);
  }
  expect(COURSE_VILLAGE_GRASS_SINK).toBeLessThan(0.01);
  // A kart on it inside the village drives and sounds as on the short grass
  // laid there before (orchard-grass, friction 0.7, surface.short-grass):
  // at the middle of each of the lawns it replaced.
  const ground = getCourseClearingGround(document.enclosure, document.objects)!;
  const formerLawns: Array<[number, number]> = [
    [78.67, 18.38], [92, 18.38], [105.33, 18.38], [78.67, 31.13], [92, 31.13], [105.33, 31.13], [103.5, -4.2], [103.5, 7.2],
    [78.87, 63], [92.6, 63], [106.33, 63], [120.07, 63], [133.8, 63], [147.53, 63], [125.58, 52.75], [136.75, 52.75], [147.92, 52.75], [153.95, 55],
  ];
  for (const [x, z] of formerLawns) {
    const piece = ground.pieces.find(
      ({ center, halfExtents, inFootprint }) =>
        inFootprint && Math.abs(x - center.x) <= halfExtents.x && Math.abs(z - center.z) <= halfExtents.z,
    );
    expect(piece, `grass at ${x}, ${z}`).toBeDefined();
    const surface = getCourseClearingPieceSurface(piece!);
    expect([surface.friction, surface.restitution, surface.surfaceMaterial.id], `${x}, ${z}`).toEqual([0.7, 0, "surface.short-grass"]);
    expect(getAudioSurface(surface.surfaceMaterial.id, "lawn", false)).toBe("grass");
  }
  const trees = document.objects.filter(({ id }: CourseObject) => id.startsWith("orchard-south-tree-"));
  expect(trees).toHaveLength(20);
  expect(new Set(trees.map(({ transform }) => transform.rotation.y)).size).toBeGreaterThan(15);
  const solids = document.objects.filter(
    (object: CourseObject) => object.collision?.role === "solid-obstacle" && object.visual.shape === "box" && corners(object).some(({ y }) => y < 1),
  );
  for (const tree of trees) {
    const trunk = tree.transform.position;
    expect(tree.park, tree.id).toBe("apple-tree");
    expect(patches.some((patch) => trunk.x > patch.x[0]! && trunk.x < patch.x[1]! && trunk.z > patch.z[0]! && trunk.z < patch.z[1]!), tree.id).toBe(true);
    expect(Math.min(LANE_WEST - trunk.x, 70 - trunk.z), tree.id).toBeGreaterThanOrEqual(2.5);
    const nearest = solids.reduce((near, solid) => (outsidePlan(solid, trunk) < outsidePlan(near, trunk) ? solid : near));
    expect(outsidePlan(nearest, trunk), `${tree.id} and ${nearest.id}`).toBeGreaterThanOrEqual(2.5);
  }
});

test("the green's new things stand off the path's band, clear of every other solid, the frames over their parts, the beeches 5.1 m apart, and the beehives clear of the orchard", () => {
  const [first, second] = ["green-beech-1", "green-beech-2"].map(byId);
  expect([first.park, second.park]).toEqual(["shade-tree", "shade-tree"]);
  // The orchard's, the green's, the market garden's, and the kid's yard's
  // trees are apple trees.
  const fruit = document.objects.filter(({ id }: CourseObject) => /^(orchard-(south-)?tree-|green-tree-|market-garden-tree-|yard-5-apple-tree$)/.test(id));
  expect(fruit).toHaveLength(92);
  expect(fruit.every(({ park }: CourseObject) => park === "apple-tree")).toBe(true);
  expect(second.transform.position.x - first.transform.position.x).toBeCloseTo(5.1, 9);
  expect(second.transform.position.z).toBe(first.transform.position.z);
  // The hammock hangs between their trunks, its x from one to the other.
  const hammock = byId("green-hammock");
  expect([hammock.transform.position.x, hammock.transform.position.z, hammock.transform.rotation.y]).toEqual([96.05, 52.3, 0]);

  // Each frame over its parts: inside its box, standing on the ground, as many as its brief gives.
  const frames = { "green-fruit-cart": 5, "green-long-table": 7, "green-birdbath": 1, "orchard-beehives": 8, "green-hammock": 0 } as Record<string, number>;
  for (const k of [1, 2, 3]) frames[`green-barrel-${k}`] = 1;
  for (const k of [1, 2]) frames[`green-geraniums-${k}`] = 1;
  for (const k of [1, 2, 3, 4]) frames[`green-table-bench-${k}`] = 3;
  const partsOf = (id: string) => document.objects.filter((object: CourseObject) => object.id.startsWith(`${id}-`));
  for (const [id, count] of Object.entries(frames)) {
    const frame = byId(id);
    if (frame.visual.shape !== "box") throw new Error(id);
    const { scale } = frame.visual;
    expect([frame.collision, frame.transform.position.y - scale.y / 2], id).toEqual([null, 0]);
    expect(partsOf(id), id).toHaveLength(count);
    for (const part of partsOf(id)) {
      expect([part.part, part.collision?.role], part.id).toEqual([true, "solid-obstacle"]);
      if (part.collision?.shape === "cylinder") {
        const off = Math.hypot(part.transform.position.x - frame.transform.position.x, part.transform.position.z - frame.transform.position.z);
        expect(off + part.collision.radius, part.id).toBeLessThanOrEqual(Math.min(scale.x, scale.z) / 2 + 1e-6);
        expect(part.collision.height, part.id).toBeLessThanOrEqual(scale.y + 1e-6);
        continue;
      }
      for (const { x, y, z } of local(frame, part)) {
        expect(Math.abs(x), part.id).toBeLessThanOrEqual(scale.x / 2 + 1e-6);
        expect(Math.abs(z), part.id).toBeLessThanOrEqual(scale.z / 2 + 1e-6);
        expect(y, part.id).toBeGreaterThanOrEqual(-1e-6);
        expect(y, part.id).toBeLessThanOrEqual(scale.y + 1e-6);
      }
    }
  }

  // A tree's trunk collider, at any yaw, lies inside this circle round its place, up to this height.
  const trunk = (tree: CourseObject) => (tree.park === "shade-tree" ? { radius: 0.56, top: 3 } : { radius: 0.36, top: 1.2 });
  const trees = ["green-tree-4", "green-tree-5", "green-tree-6", "green-beech-1", "green-beech-2"].map(byId);
  const named = /^green-(picking-|wheelbarrow$|apple-crates-|lug-stack-|fruit-cart-|juice-press$|barrel-\d-|potting-bench$|geraniums-\d-|long-table-|table-|birdbath-|skittle|border-)/;
  const things = document.objects.filter((object: CourseObject) => named.test(object.id) && object.collision);
  expect(things.map(({ id }) => id)).toHaveLength(62);
  // The path, and 2.6 m of grass each side of it.
  const band = { x: [82, 116], z: [41.9, 49.5] };
  const inBand = ({ x, z }: { x: number; z: number }, margin: number) =>
    x > band.x[0]! - margin && x < band.x[1]! + margin && z > band.z[0]! - margin && z < band.z[1]! + margin;
  for (const tree of trees) expect(inBand(tree.transform.position, trunk(tree).radius), tree.id).toBe(false);
  for (const thing of things) for (const corner of corners(thing)) expect(inBand(corner, 0), thing.id).toBe(false);
  // Those not on a frame or on the table stand on the ground.
  for (const thing of things.filter(({ id }) => !id.startsWith("green-table-crockery-") && !Object.keys(frames).some((frame) => id.startsWith(`${frame}-`)))) {
    expect(Math.min(...corners(thing).map(({ y }) => y)), thing.id).toBeCloseTo(0, 5);
  }
  // The ladder leans 15° off upright toward its tree, its rungs across the lean.
  const ladder = byId("green-picking-ladder");
  const up = rotateByEulerAngles(ladder.transform.rotation, { x: 0, y: 1, z: 0 });
  expect((Math.acos(up.y) * 180) / Math.PI).toBeCloseTo(15, 6);
  expect(Math.sign(up.x)).toBe(Math.sign(byId("green-tree-4").transform.position.x - ladder.transform.position.x));
  expect(Math.abs(rotateByEulerAngles(ladder.transform.rotation, { x: 1, y: 0, z: 0 }).z)).toBeCloseTo(1, 9);

  /** The widest gap between two boxes' plans along any of their sides' directions: never more than their distance. */
  const gap = (a: ReturnType<typeof corners>, b: ReturnType<typeof corners>) =>
    Math.max(
      ...[a, b].flatMap((shape) => [4, 1].map((k) => ({ x: shape[k]!.x - shape[0]!.x, z: shape[k]!.z - shape[0]!.z }))).flatMap((edge) => {
        const length = Math.hypot(edge.x, edge.z);
        if (length < 1e-9) return [];
        const project = (shape: typeof a) => shape.map(({ x, z }) => (x * edge.x + z * edge.z) / length);
        const [pa, pb] = [project(a), project(b)];
        return [Math.min(...pb) - Math.max(...pa), Math.min(...pa) - Math.max(...pb)];
      }),
    );
  /** How near a box comes to a tree's trunk, below the trunk's top: a lean box's points sampled through it. */
  const toTrunk = (box: CourseObject, tree: CourseObject) => {
    if (box.visual.shape === "arc") throw new Error(box.id);
    const { radius, top } = trunk(tree);
    if (box.transform.rotation.x === 0 && box.transform.rotation.z === 0) {
      return box.transform.position.y - box.visual.scale.y / 2 >= top ? Infinity : outsidePlan(box, tree.transform.position) - radius;
    }
    const { scale } = box.visual;
    const reach = Math.hypot(scale.x, scale.y, scale.z) / 2;
    if (Math.hypot(box.transform.position.x - tree.transform.position.x, box.transform.position.z - tree.transform.position.z) > reach + radius + 1) return Infinity;
    const steps = 20;
    let nearest = Infinity;
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps; j++) {
        for (let k = 0; k <= steps; k++) {
          const p = rotateByEulerAngles(box.transform.rotation, { x: (i / steps - 0.5) * scale.x, y: (j / steps - 0.5) * scale.y, z: (k / steps - 0.5) * scale.z });
          if (box.transform.position.y + p.y > top) continue;
          nearest = Math.min(nearest, Math.hypot(box.transform.position.x + p.x - tree.transform.position.x, box.transform.position.z + p.z - tree.transform.position.z) - radius);
        }
      }
    }
    return nearest;
  };
  // Every other solid standing above the ground, and every tree by its trunk.
  const others = document.objects.filter(
    (object: CourseObject) => object.visual.shape !== "arc" && (object.park || (object.collision && Math.max(...corners(object).map(({ y }) => y)) > 0.01)),
  );
  const plans = new Map(others.map((other) => [other, corners(other)]));
  const heights = (shape: ReturnType<typeof corners>) => [Math.min(...shape.map(({ y }) => y)), Math.max(...shape.map(({ y }) => y))];
  /** The frame an object is a part of, if any. */
  const frameOf = (id: string) => Object.keys(frames).find((frame) => id.startsWith(`${frame}-`));
  /** Clear space between a thing and another: trunk to trunk, trunk to box, or box to box where their heights meet. */
  const clearance = (thing: CourseObject, other: CourseObject) => {
    if (thing.park && other.park) {
      const apart = Math.hypot(thing.transform.position.x - other.transform.position.x, thing.transform.position.z - other.transform.position.z);
      return apart - trunk(thing).radius - trunk(other).radius;
    }
    if (thing.park) return toTrunk(other, thing);
    if (other.park) return toTrunk(thing, other);
    const [own, theirs] = [corners(thing), plans.get(other)!];
    const [a, b] = [heights(own), heights(theirs)];
    if (a[0]! >= b[1]! - 1e-6 || b[0]! >= a[1]! - 1e-6) return Infinity;
    return gap(own, theirs);
  };
  // Set against something on purpose: the row of lug stacks 5 cm off the end wall and 5 cm apart, the potting
  // bench 2 cm off the garden wall, and each border 2 cm off its hedge, end to end with the other there.
  const against = (thing: string, other: string) => {
    const row = /^green-lug-stack-[123]$/;
    if (row.test(thing) && (other === "workshop-b-block" || row.test(other))) return 0.05;
    if (thing === "green-potting-bench" && other === "green-garden-wall") return 0.02;
    if (/^green-border-/.test(thing) && /^green-(hedge-south|orchard-hedge)$/.test(other)) return 0.02;
    if (/^green-border-/.test(thing) && /^green-border-/.test(other)) return 0;
    return undefined;
  };
  for (const thing of [...trees, ...things]) {
    const near = others
      .filter((other) => other !== thing && (frameOf(other.id) === undefined || frameOf(other.id) !== frameOf(thing.id)))
      .flatMap((other) => {
        const space = clearance(thing, other);
        const meant = against(thing.id, other.id);
        if (meant === undefined || space >= 0.1) return [{ id: other.id, space }];
        expect(space, `${thing.id} and ${other.id}`).toBeCloseTo(meant, 6);
        return [];
      });
    const nearest = near.reduce((a, b) => (b.space < a.space ? b : a));
    expect(nearest.space, `${thing.id} and ${nearest.id}`).toBeGreaterThanOrEqual(0.1);
  }

  // The beehives' stand and hives 0.5 m or more clear of the orchard's trunks and its hedge.
  const orchardTrees = document.objects.filter(({ id }: CourseObject) => /^orchard-tree-\d+-\d+$/.test(id));
  for (const part of partsOf("orchard-beehives")) {
    for (const tree of orchardTrees) expect(toTrunk(part, tree), `${part.id} and ${tree.id}`).toBeGreaterThanOrEqual(0.5);
    expect(gap(corners(part), corners(byId("green-orchard-hedge"))), part.id).toBeGreaterThanOrEqual(0.5);
  }
});

test("the green's skittles stand as a nine-pin diamond, point to the west, their ball off its point; the borders' backs meet their hedges; the daisies collide with nothing", () => {
  const pins = document.objects.filter(({ id }: CourseObject) => /^green-skittle-\d$/.test(id));
  expect(pins).toHaveLength(9);
  const at = pins.map(({ transform: { position } }) => position);
  for (const pin of pins) {
    expect([pin.loose?.id, getCourseMovingModel(pin)], pin.id).toEqual(["loose.skittle", "skittle"]);
    if (pin.visual.shape !== "box") throw new Error(pin.id);
    expect(pin.transform.position.y - pin.visual.scale.y / 2, pin.id).toBeCloseTo(0, 9);
  }
  // 0.3 m from each pin to its nearest neighbors, the rows along x of 1, 2, 3, 2, and 1, about (106.5, 40.2).
  for (const p of at) {
    expect(Math.min(...at.filter((q) => q !== p).map((q) => Math.hypot(p.x - q.x, p.z - q.z)))).toBeCloseTo(0.3, 5);
  }
  const rows = new Map<number, number>();
  for (const { x } of at) rows.set(Math.round(x * 100), (rows.get(Math.round(x * 100)) ?? 0) + 1);
  expect([...rows.entries()].sort(([a], [b]) => a - b).map(([, count]) => count)).toEqual([1, 2, 3, 2, 1]);
  expect(at.reduce((sum, { x }) => sum + x, 0) / 9).toBeCloseTo(106.5, 5);
  expect(at.reduce((sum, { z }) => sum + z, 0) / 9).toBeCloseTo(40.2, 5);
  const point = at.reduce((west, p) => (p.x < west.x ? p : west));
  const ball = byId("green-skittle-ball");
  expect([ball.loose?.id, ball.collision?.shape, ball.transform.position.y]).toEqual(["loose.skittle-ball", "sphere", 0.06]);
  expect(point.x - ball.transform.position.x).toBeCloseTo(3.5, 5);
  expect(Math.abs(ball.transform.position.z - point.z)).toBeGreaterThan(0.1);
  expect(Math.abs(ball.transform.position.z - point.z)).toBeLessThan(0.5);

  // Each border's back (its local -z) 2 cm off its hedge's face, along the spans the plan gives.
  const borders = [
    ["green-border-1", "flower-border-a", [100.5, 104], "green-hedge-south"],
    ["green-border-2", "flower-border-b", [104, 107.5], "green-hedge-south"],
    ["green-border-3", "flower-border-b", [86.5, 90], "green-orchard-hedge"],
    ["green-border-4", "flower-border-a", [90, 93.5], "green-orchard-hedge"],
  ] as const;
  for (const [id, model, span, hedgeId] of borders) {
    const border = byId(id);
    const hedge = byId(hedgeId);
    if (border.visual.shape !== "box" || hedge.visual.shape !== "box") throw new Error(id);
    expect([border.model, border.collision?.role], id).toEqual([model, "solid-obstacle"]);
    const own = corners(border);
    expect(Math.min(...own.map(({ x }) => x)), id).toBeCloseTo(span[0], 6);
    expect(Math.max(...own.map(({ x }) => x)), id).toBeCloseTo(span[1], 6);
    const back = rotateByEulerAngles(border.transform.rotation, { x: 0, y: 0, z: -1 });
    const toHedge = Math.sign(hedge.transform.position.z - border.transform.position.z);
    expect(back.z, id).toBeCloseTo(toHedge, 9);
    const face = hedge.transform.position.z - (toHedge * hedge.visual.scale.z) / 2;
    const backFace = border.transform.position.z + (toHedge * border.visual.scale.z) / 2;
    expect(toHedge * (face - backFace), id).toBeCloseTo(0.02, 6);
  }

  // Twelve drifts of daisies, colliding with nothing, each turned its own way, on the grass: none over the path's
  // flags or another thing's footprint (a tree's by its trunk).
  const drifts = document.objects.filter(({ id, model }: CourseObject) => model === "daisy-drift" && id.startsWith("green-"));
  expect(drifts).toHaveLength(12);
  expect(new Set(drifts.map(({ transform }) => transform.rotation.y)).size).toBe(12);
  const footprints = document.objects.filter(
    (object: CourseObject) => object.visual.shape !== "arc" && !object.park && object.model !== "daisy-drift" && Math.max(...corners(object).map(({ y }) => y)) > 0.01,
  );
  const separated = (a: ReturnType<typeof corners>, b: ReturnType<typeof corners>) =>
    [a, b].some((shape) =>
      [4, 1].some((k) => {
        const edge = { x: shape[k]!.x - shape[0]!.x, z: shape[k]!.z - shape[0]!.z };
        if (Math.hypot(edge.x, edge.z) < 1e-9) return false;
        const project = (points: typeof a) => points.map(({ x, z }) => x * edge.x + z * edge.z);
        const [pa, pb] = [project(a), project(b)];
        return Math.min(...pb) >= Math.max(...pa) || Math.min(...pa) >= Math.max(...pb);
      }),
    );
  const trunks = document.objects.filter((object: CourseObject) => object.park);
  for (const drift of drifts) {
    expect(drift.collision, drift.id).toBeNull();
    const own = corners(drift);
    expect(separated(own, corners(byId("green-path-flags"))), drift.id).toBe(true);
    for (const other of footprints) expect(separated(own, corners(other)), `${drift.id} and ${other.id}`).toBe(true);
    for (const tree of trunks) expect(outsidePlan(drift, tree.transform.position), `${drift.id} and ${tree.id}`).toBeGreaterThan(0.36);
  }
});

test("the row's five houses stand where they did, the kit's open window on the window the kids' house's walls leave, every front step solid, and the fronts' things clear of every door and step", () => {
  /** A box's or a round's world extent along x, y, and z. */
  const extent = (object: CourseObject) => {
    const points = corners(object);
    return (["x", "y", "z"] as const).map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))].map((v) => +v.toFixed(6)));
  };
  const PLOT = 8.08;
  // The four neighbors, each one solid box, as before; the kids' house's walls and upper story solid parts.
  [5.6, 6.1, 5.4, 5.9].forEach((eaves, k) => {
    const cottage = byId(`row-cottage-${k + 1}`);
    expect([cottage.kit, cottage.collision?.role, cottage.transform.rotation.y], cottage.id).toEqual(["cottage", "solid-obstacle", -90]);
    expect(extent(cottage), cottage.id).toEqual([[120, 139], [0, eaves], [+(9.1 + k * PLOT).toFixed(6), +(9.1 + (k + 1) * PLOT).toFixed(6)]]);
  });
  const shell = byId("house-shell");
  expect([shell.kit, shell.collision, shell.transform.rotation.y]).toEqual(["open-cottage", null, -90]);
  expect(extent(shell)).toEqual([[120, 135], [0, 5.7], [41.42, 49.5]]);
  const solids: Record<string, number[][]> = {
    "house-wall-north": [[120, 139], [0, 2.55], [41.42, 41.62]],
    "house-wall-south": [[120, 139], [0, 2.55], [49.3, 49.5]],
    "house-front-north": [[120, 120.2], [0, 2.55], [41.62, 44.95]],
    "house-front-south": [[120, 120.2], [0, 2.55], [46.45, 49.3]],
    "house-front-under-sill": [[120, 120.2], [0, 0.7], [44.95, 46.45]],
    "house-front-over-window": [[120, 120.2], [2.1, 2.55], [44.95, 46.45]],
    // Its upper story now ends at the back hall, the sunroom's roof at its ceiling's height beyond.
    "house-upper-story": [[120, 135], [2.55, 5.7], [41.42, 49.5]],
    // The sunroom's glazed back wall and roof, and its open glazed doors: solid where they were, drawn as their bars.
    "house-back-north": [[138.8, 139], [0, 2.55], [41.42, 44.8]],
    "house-back-south": [[138.8, 139], [0, 2.55], [46.6, 49.5]],
    "house-back-over-doors": [[138.8, 139], [2.25, 2.55], [44.8, 46.6]],
    "house-back-door-north": [[139, 139.9], [0.15, 2.25], [44.7, 44.8]],
    "house-back-door-south": [[139, 139.9], [0.15, 2.25], [46.6, 46.7]],
    "house-sunroom-roof": [[135, 139], [2.55, 2.65], [41.42, 49.5]],
  };
  for (const [id, box] of Object.entries(solids)) {
    expect([byId(id).part, byId(id).collision?.role], id).toEqual([true, "solid-obstacle"]);
    expect(extent(byId(id)), id).toEqual(box);
  }
  const roof = byId("house-sunroom-roof");
  expect([roof.overhead, roof.indoors, roof.visual.material]).toEqual([true, undefined, "steel"]);
  const sill = byId("house-window-sill");
  expect([sill.part, sill.collision?.role]).toEqual([undefined, "drivable-surface"]);

  // The kit's open window, from its constants and the shell's place, lies exactly on the window the walls leave.
  const { window, door } = KIT_OPEN_COTTAGE;
  if (shell.visual.shape !== "box") throw new Error("box");
  const middle = shell.transform.position.z;
  const frontX = shell.transform.position.x - shell.visual.scale.z / 2;
  expect(frontX).toBeCloseTo(120, 9);
  expect(middle + window.offset - window.width / 2).toBeCloseTo(extent(byId("house-front-north"))[2]![1]!, 9);
  expect(middle + window.offset + window.width / 2).toBeCloseTo(extent(byId("house-front-south"))[2]![0]!, 9);
  expect(window.sill).toBeCloseTo(extent(sill)[1]![1]!, 9);
  expect(window.sill - window.board).toBeCloseTo(extent(sill)[1]![0]!, 9);
  expect(window.head).toBeCloseTo(extent(byId("house-front-over-window"))[1]![0]!, 9);
  expect(window.wall).toBeCloseTo(extent(byId("house-front-north"))[0]![1]! - frontX, 9);
  // Its door inside the hall's width, between the north wall and the hall's partition.
  const layout = getCottageLayout("open-cottage", shell.visual.scale, shell.id);
  expect(middle + (layout.front.door[0] + layout.front.door[1]) / 2).toBeCloseTo(middle + door, 9);
  expect(middle + layout.front.door[0]).toBeGreaterThanOrEqual(41.62);
  expect(middle + layout.front.door[1]).toBeLessThanOrEqual(43.25);
  expect(middle + door).toBeCloseTo(42.7, 9);

  // No two neighbors share a wash.
  const houses = ["row-cottage-1", "row-cottage-2", "row-cottage-3", "row-cottage-4", "house-shell"].map(byId);
  const rows = getCourseCottageRows(document.objects);
  const washes = houses.map(({ id }: CourseObject) => rows.get(id)!.wash);
  washes.slice(1).forEach((wash, k) => expect(wash, houses[k + 1]!.id).not.toBe(washes[k]));
  // Nor a front door's paint, by turns along the row; the kids' house's is Sage, as its painting shows.
  const paints = houses.map(({ id }: CourseObject) => rows.get(id)!.frontPaint);
  expect(paints).toEqual(["sage", "steel", "sage", "steel", "sage"]);

  // Every front step has its hidden solid, the size of the step the kit draws; and every thing kept against a
  // front stands within 0.9 m of the wall, it and its solids clear of every door and step along the row, and of
  // the downpipes; nothing drawn of it in a window's sill, nor in the kids' house's open leaves; no two in one place.
  const doors: Array<[number, number]> = [];
  const pipes: number[] = [];
  const sills: Array<[number, number]> = [];
  for (const house of houses) {
    if (house.visual.shape !== "box") throw new Error("box");
    const { front } = getCottageLayout(house.kit as CottageKind, house.visual.scale, house.id);
    const z = house.transform.position.z;
    const step = byId(`${house.id}-step`);
    expect([step.part, step.collision?.role], step.id).toEqual([true, "solid-obstacle"]);
    expect(extent(step), step.id).toEqual([[119.7, 120], [0, 0.15], front.step.x.map((v) => +(z + v).toFixed(6))]);
    doors.push([z + front.step.x[0], z + front.step.x[1]], [z + front.door[0], z + front.door[1]]);
    pipes.push(z + front.pipe);
    // A sill: 5 cm proud of the wall, from 0.84 m to 0.9 m up, 5 cm past the window's ends.
    sills.push(...front.windows.map(([a, b]): [number, number] => [z + a - 0.05, z + b + 0.05]));
  }
  const { leaf } = KIT_OPEN_COTTAGE;
  const leaves = [
    [middle + window.offset - window.width / 2 - leaf.width, middle + window.offset - window.width / 2],
    [middle + window.offset + window.width / 2, middle + window.offset + window.width / 2 + leaf.width],
  ];
  const plans: Array<{ id: string; x: number[]; z: number[] }> = [];
  const wrongThings: string[] = [];
  const things = document.objects.filter(({ id, model }: CourseObject) => model && /^(row-cottage-\d-|house-geraniums-)/.test(id));
  expect(things.map(({ model }) => model).sort()).toEqual(
    ["bench", "bicycle-a", "climbing-rose", "flower-border-a", "flower-border-b", "lug-stack", "tub-lavender", ...Array(6).fill("pot-geraniums")].sort(),
  );
  for (const thing of things) {
    const { meshes } = getCourseModelMesh(thing.model!);
    const drawn = [meshes.mineral, meshes.coat].flatMap(({ positions }) =>
      Array.from({ length: positions.length / 3 }, (_, i) => {
        const at = rotateByEulerAngles(thing.transform.rotation, { x: positions[3 * i]!, y: positions[3 * i + 1]!, z: positions[3 * i + 2]! });
        return { x: at.x + thing.transform.position.x, y: at.y + thing.transform.position.y, z: at.z + thing.transform.position.z };
      }),
    );
    for (const { x, y, z } of drawn) {
      if (x > 119.95 - 1e-6 && y > 0.84 - 1e-6 && y < 0.9 + 1e-6 && sills.some(([a, b]) => z > a && z < b)) wrongThings.push(`${thing.id} in a sill at ${z.toFixed(3)}`);
      const inLeaf = x > 120 - leaf.off - leaf.depth - 0.01 && y > window.sill - 1e-6 && y < window.sill + leaf.height + 1e-6;
      if (inLeaf && leaves.some(([a, b]) => z > a! && z < b!)) wrongThings.push(`${thing.id} in an open leaf at ${z.toFixed(3)}`);
    }
    const own = document.objects.filter(({ id, part }: CourseObject) => part && id.startsWith(`${thing.id}-`));
    // Solid where a kart touches it: its parts, or itself if it collides as its box.
    expect(own.length > 0 || thing.collision?.role === "solid-obstacle", thing.id).toBe(true);
    const spans = [
      { id: thing.id, x: [Math.min(...drawn.map(({ x }) => x)), Math.max(...drawn.map(({ x }) => x))], z: [Math.min(...drawn.map(({ z }) => z)), Math.max(...drawn.map(({ z }) => z))] },
      ...[thing, ...own].map((each) => {
        const [x, , z] = extent(each);
        return { id: each.id, x: x!, z: z! };
      }),
    ];
    for (const span of spans) {
      expect(span.x[0]!, span.id).toBeGreaterThanOrEqual(119.1 - 1e-6);
      expect(span.x[1]!, span.id).toBeLessThanOrEqual(120 + 1e-6);
      for (const [a, b] of doors) expect(Math.max(span.z[0]! - b, a - span.z[1]!), `${span.id} and the door or step at ${a.toFixed(2)}`).toBeGreaterThan(0);
      // A downpipe, 0.1 m across, stands off the wall at its place.
      for (const pipe of pipes) if (span.z[0]! < pipe + 0.06 && span.z[1]! > pipe - 0.06) wrongThings.push(`${span.id} at the downpipe at ${pipe.toFixed(2)}`);
    }
    plans.push(spans[0]!);
  }
  plans.forEach((a, k) =>
    plans.slice(k + 1).forEach((b) => {
      if (a.x[0]! < b.x[1]! && b.x[0]! < a.x[1]! && a.z[0]! < b.z[1]! && b.z[0]! < a.z[1]!) wrongThings.push(`${a.id} and ${b.id} in one place`);
    }),
  );
  expect(wrongThings).toEqual([]);
});

test("the kids' window ramp is one model over its six solid parts, from the door's foot to the sill, its chalk arrow just above the door", () => {
  const frame = byId("ramp-model");
  if (frame.visual.shape !== "box") throw new Error(frame.id);
  expect([frame.model, frame.collision, frame.transform.rotation]).toEqual(["window-ramp", null, { x: 0, y: 0, z: 0 }]);
  const { position } = frame.transform;
  const { scale } = frame.visual;
  // The box: its foot at x 113, its top end at the house's front, x 120, on the ground, across the line.
  expect([position.x - scale.x / 2, position.x + scale.x / 2, position.y - scale.y / 2, position.z]).toEqual([113, 120, 0, 45.7]);
  const parts = ["ramp-door", "ramp-planks", "ramp-crate", "ramp-bricks", "ramp-sawhorse", "ramp-crates"].map(byId);
  for (const part of parts) {
    expect([part.part, part.collision === null], part.id).toEqual([true, false]);
    const tilted = part.transform.rotation.z !== 0;
    for (const { corner, x, y, z } of local(frame, part)) {
      // A slope's underside dips under the ground at its foot and past the box under the sill.
      const slack = tilted && corner[1] === -1 ? 0.1 : 1e-6;
      expect(Math.abs(x), part.id).toBeLessThanOrEqual(scale.x / 2 + slack);
      expect(Math.abs(z), part.id).toBeLessThanOrEqual(scale.z / 2 + 1e-6);
      expect(y, part.id).toBeGreaterThanOrEqual(-slack);
      expect(y, part.id).toBeLessThanOrEqual(scale.y + 1e-6);
    }
  }
  expect(parts.slice(0, 2).map((part) => part.collision?.role)).toEqual(["drivable-surface", "drivable-surface"]);
  // The arrow's underside lies on the driven plane, its top 4 mm above it, clear of the model's top (0.05 mm at most above).
  const slope = scale.y / scale.x;
  for (const id of ["ramp-arrow", "ramp-arrow-north", "ramp-arrow-south"]) {
    const arrow = byId(id);
    if (arrow.visual.shape !== "box") throw new Error(id);
    const normal = rotateByEulerAngles(arrow.transform.rotation, { x: 0, y: 1, z: 0 });
    // Tipped back down the ramp by its pitch: (−sin, cos, 0).
    const pitch = Math.atan(slope);
    // To the seed's rounding of its turn.
    [-Math.sin(pitch), Math.cos(pitch), 0].forEach((v, k) => expect([normal.x, normal.y, normal.z][k]!, `${id} ${"xyz"[k]}`).toBeCloseTo(v, 6));
    const middle = (arrow.transform.position.y - (arrow.transform.position.x - 113) * slope) / Math.hypot(1, slope);
    // To the seed's rounding of its position, a micrometre or so.
    expect(middle - arrow.visual.scale.y / 2, id).toBeCloseTo(0, 5);
    expect(arrow.collision, id).toBeNull();
  }
});

test("each of the kids' house's linings lies inside its hidden part, its seen face flush with the part's; the open cottage's lean-to is the ceiling's height", () => {
  const extent = (object: CourseObject) => {
    const points = corners(object);
    return (["x", "y", "z"] as const).map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))]);
  };
  // Each lining, its part, and its seen face: an axis (0 x, 1 y, 2 z) and an end of it (0 low, 1 high).
  const linings: Array<[string, string, number, 0 | 1]> = [
    ["north", "house-wall-north", 2, 1],
    ["north-sunroom", "house-wall-north", 2, 1],
    ["south", "house-wall-south", 2, 0],
    // The front hall's wall, round the front door's inside.
    ["front-hall", "house-front-north", 0, 1],
    ["front-over-door", "house-front-north", 0, 1],
    ["front-north", "house-front-north", 0, 1],
    ["front-south", "house-front-south", 0, 1],
    ["front-under-sill", "house-front-under-sill", 0, 1],
    ["front-over-window", "house-front-over-window", 0, 1],
    ["ceiling", "house-upper-story", 1, 0],
    // Either side of the stairwell.
    ["ceiling-hall-west", "house-upper-story", 1, 0],
    ["ceiling-hall-east", "house-upper-story", 1, 0],
  ];
  expect(document.objects.filter(({ id }: CourseObject) => id.startsWith("house-lining-")).length).toBe(linings.length);
  const wrong: string[] = [];
  for (const [name, partId, axis, end] of linings) {
    const lining = byId(`house-lining-${name}`);
    const part = byId(partId);
    if (lining.part || lining.collision !== null || part.part !== true) wrong.push(`${name}: drawn and colliding with nothing, its part hidden`);
    const [own, theirs] = [extent(lining), extent(part)];
    own.forEach(([lo, hi], k) => {
      if (lo! < theirs[k]![0]! - 1e-6 || hi! > theirs[k]![1]! + 1e-6) wrong.push(`${name}: out of ${partId} along ${"xyz"[k]}`);
    });
    if (Math.abs(own[axis]![end]! - theirs[axis]![end]!) > 1e-6) wrong.push(`${name}: its seen face not flush with ${partId}'s`);
  }
  expect(wrong).toEqual([]);
  // The lean-to's roof against the open cottage's back wall: the ceiling's height, the upper story's underside and the sunroom roof's.
  expect(extent(byId("house-upper-story"))[1]![0]!).toBeCloseTo(KIT_OPEN_COTTAGE.back, 9);
  expect(extent(byId("house-sunroom-roof"))[1]![0]!).toBeCloseTo(KIT_OPEN_COTTAGE.back, 9);
  expect(extent(byId("house-lining-ceiling"))[1]![0]!).toBeCloseTo(KIT_OPEN_COTTAGE.back, 9);
});

test("the kids' house's rooms are lit from indoors by four household lamps, the sunroom by daylight, and every drawn piece without a solid sits on one", () => {
  const extent = (object: CourseObject) => {
    const points = corners(object);
    return (["x", "y", "z"] as const).map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))] as [number, number]);
  };
  const ROOMS = { x: [120.2, 135], z: [41.42, 49.5] } as const;
  // Four household lamps where the plan puts them, colliding with nothing:
  // the living room's, the back hall's, and the front hall's on the ceiling,
  // the kitchen's pendant over its table's middle, its underside 1.6 m above
  // the floor.
  const lamps = document.objects.filter(({ lamp }: CourseObject) => lamp === "household");
  expect(lamps.map(({ id }: CourseObject) => id).sort()).toEqual(["house-lamp-back-hall", "house-lamp-front-hall", "house-lamp-kitchen", "house-lamp-living-room"]);
  const at = (id: string) => byId(id).transform.position;
  const table = at("house-kitchen-table-top");
  for (const [id, x, z] of [["house-lamp-living-room", 122.75, 46.3], ["house-lamp-kitchen", table.x, table.z], ["house-lamp-back-hall", 133.25, 45.7], ["house-lamp-front-hall", 121.2, 42.75]] as const) {
    const lamp = byId(id);
    expect([lamp.indoors, lamp.collision], id).toEqual([true, null]);
    expect(at(id).x, id).toBeCloseTo(x, 6);
    expect(at(id).z, id).toBeCloseTo(z, 6);
  }
  expect(extent(byId("house-lamp-living-room"))[1][1]).toBeCloseTo(2.55, 6);
  expect(extent(byId("house-lamp-back-hall"))[1][1]).toBeCloseTo(2.55, 6);
  expect(extent(byId("house-lamp-front-hall"))[1][1]).toBeCloseTo(2.55, 6);
  expect(extent(byId("house-lamp-kitchen"))[1][0]).toBeCloseTo(0.15 + 1.6, 6);
  // The ceiling's lining is the indoor roof over the rooms, to the back hall's end.
  const ceiling = byId("house-lining-ceiling");
  expect([ceiling.overhead, ceiling.indoors]).toEqual([true, true]);
  expect(extent(ceiling)[0][0]).toBeCloseTo(ROOMS.x[0], 6);
  expect(extent(ceiling)[0][1]).toBeCloseTo(ROOMS.x[1], 6);
  // Every drawn piece of the house wholly in the rooms (the front's linings
  // and door set into its wall's inner face) is lit from indoors; nothing in
  // the sunroom or outside is, but the floor running under the sunroom's tiles.
  const wrong: string[] = [];
  for (const object of document.objects) {
    if (object.part || object.kit || object.model || object.id === "house-floor") continue;
    const [x, , z] = extent(object);
    const inRooms = x[0] >= ROOMS.x[0] - 0.03 - 1e-6 && x[1] <= ROOMS.x[1] + 1e-6 && z[0] >= ROOMS.z[0] - 1e-6 && z[1] <= ROOMS.z[1] + 1e-6;
    if (object.id.startsWith("house-") ? Boolean(object.indoors) !== inRooms : object.indoors) wrong.push(object.id);
  }
  expect(wrong).toEqual([]);
  expect(byId("house-floor").indoors).toBe(true);
  // The rooms' woodwork, linings, and lamps, and the sunroom's walls, bars,
  // and doors, colliding with nothing, each lie within 1 cm of a solid
  // wherever a kart could reach them (below 1.5 m), so nothing drawn stands
  // out into space a kart drives through.
  const finishing = /^house-(skirting|frame|lining|lamp|front-door-inside|sunroom-(?!tiles$)|back-door-(north|south)-)/;
  const solids = document.objects.filter(({ collision }: CourseObject) => collision).map(extent);
  const nearSolid = (point: number[]) =>
    solids.some((box: [number, number][]) => box.every(([lo, hi], k) => point[k]! >= lo - 0.01 - 1e-9 && point[k]! <= hi + 0.01 + 1e-9));
  const free: string[] = [];
  for (const object of document.objects) {
    if (!finishing.test(object.id) || object.collision || object.part || object.kit || object.model || object.loose || object.attachedTo) continue;
    const box = extent(object);
    if (box[1][0] >= 1.5) continue;
    const steps = [0, 0.25, 0.5, 0.75, 1];
    const points = steps.flatMap((a) => steps.flatMap((b) => steps.map((c) => [a, b, c].map((t, k) => box[k]![0] + (box[k]![1] - box[k]![0]) * t))));
    if (!points.every(nearSolid)) free.push(object.id);
  }
  expect(free).toEqual([]);
  expect(document.objects.filter(({ id }: CourseObject) => finishing.test(id)).length).toBeGreaterThan(100);
});

test("the sunroom's open back doors, and its back wall below the sill, are drawn over their solids' broad faces wherever they are not glass", () => {
  const extent = (object: CourseObject) => {
    const points = corners(object);
    return (["x", "y", "z"] as const).map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))] as [number, number]);
  };
  const drawn = document.objects.filter((object: CourseObject) => !object.part && !object.collision && object.id.startsWith("house-")).map(extent);
  // Each solid, the axis its broad faces face (0 x, 2 z), and where it is glass.
  const LOW = 0.15 + 0.6 + 0.03;
  const cases: Array<[string, 0 | 2, (u: number, y: number, box: [number, number][]) => boolean]> = [
    ["house-back-door-north", 2, (x, y, [bx]) => x > bx[0] + 0.05 && x < bx[1] - 0.05 && y > 0.75 && y < 2.2],
    ["house-back-door-south", 2, (x, y, [bx]) => x > bx[0] + 0.05 && x < bx[1] - 0.05 && y > 0.75 && y < 2.2],
    ["house-back-north", 0, (_z, y) => y > LOW],
    ["house-back-south", 0, (_z, y) => y > LOW],
  ];
  const open: string[] = [];
  for (const [id, axis, glass] of cases) {
    const solid = byId(id);
    expect(solid.part, id).toBe(true);
    const box = extent(solid);
    const across = axis === 0 ? 2 : 0;
    for (const end of [0, 1] as const) {
      const face = box[axis]![end];
      for (let i = 1; i < 40; i += 1) for (let j = 1; j < 40; j += 1) {
        const u = box[across]![0] + ((box[across]![1] - box[across]![0]) * i) / 40;
        const y = box[1]![0] + ((box[1]![1] - box[1]![0]) * j) / 40;
        if (glass(u, y, box) || y <= 0) continue;
        const covered = drawn.some((piece: [number, number][]) => {
          const [lo, hi] = piece[axis]!;
          const reaches = end === 1 ? hi >= face - 1e-6 && hi <= face + 0.01 + 1e-6 && lo < face : lo <= face + 1e-6 && lo >= face - 0.01 - 1e-6 && hi > face;
          return reaches && u >= piece[across]![0] - 1e-6 && u <= piece[across]![1] + 1e-6 && y >= piece[1]![0] - 1e-6 && y <= piece[1]![1] + 1e-6;
        });
        if (!covered) open.push(`${id} ${"xyz"[axis]}${end ? "+" : "-"} at ${u.toFixed(2)}, ${y.toFixed(2)}`);
      }
    }
  }
  expect(open.slice(0, 10)).toEqual([]);
  // A hit on a door sounds as the painted wood it is.
  expect(["house-back-door-north", "house-back-door-south"].map((id) => byId(id).visual.material)).toEqual(["paint", "paint"]);
});

test("the house is quarry-tiled throughout, its sunroom glazed with panes that never collide, its kitchen table laid, and the kid's phone on the workbench", () => {
  const extent = (object: CourseObject) => {
    const points = corners(object);
    return (["x", "y", "z"] as const).map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))] as [number, number]);
  };
  // The floor: quarry tiles, still driven on as the standard course, lit from indoors.
  const floor = byId("house-floor");
  expect([floor.visual.material, floor.indoors, floor.collision?.role, floor.collision?.surfaceMaterial.id]).toEqual([
    "clayTile",
    true,
    "drivable-surface",
    "surface.standard-course",
  ]);
  // The same tiles in daylight over it, in the sunroom and the back doorway; the stairs timber.
  for (const id of ["house-sunroom-tiles", "house-sunroom-threshold"]) {
    expect([byId(id).visual.material, byId(id).indoors, byId(id).collision], id).toEqual(["clayTile", undefined, null]);
  }
  expect(document.objects.filter(({ id }: CourseObject) => id.startsWith("house-stairs-")).every(({ visual }: CourseObject) => visual.material === "timber")).toBe(true);
  // Seven panes: the back wall either side of the doors and over them, the south side, the roof, and each door leaf.
  const panes = document.objects.filter(({ visual }: CourseObject) => visual.material === "glass");
  expect(panes.map(({ id }: CourseObject) => id).sort()).toEqual(
    [
      "house-back-door-north-glass",
      "house-back-door-south-glass",
      "house-sunroom-glass-back-north",
      "house-sunroom-glass-back-south",
      "house-sunroom-glass-over-doors",
      "house-sunroom-glass-roof",
      "house-sunroom-glass-south",
    ].sort(),
  );
  for (const pane of panes) {
    expect([pane.collision, pane.indoors, pane.overhead, pane.part, pane.model], pane.id).toEqual([null, undefined, undefined, undefined, undefined]);
    // Thin: 6 mm through.
    expect(Math.min(...extent(pane).map(([lo, hi]) => hi - lo)), pane.id).toBeCloseTo(0.006, 6);
  }
  // No two panes overlap by more than the corner post they meet in.
  panes.forEach((a: CourseObject, k: number) =>
    panes.slice(k + 1).forEach((b: CourseObject) => {
      const overlap = extent(a).map(([lo, hi], axis) => Math.min(hi, extent(b)[axis]![1]) - Math.max(lo, extent(b)[axis]![0]));
      // Where two meet in a corner post, they cross along a line 3 mm square at most.
      if (overlap.every((each) => each > 1e-6)) expect(overlap.sort((p, q) => p - q)[1], `${a.id} and ${b.id}`).toBeLessThan(0.0031);
    }),
  );
  // The roof's pane at the middle of its rafters' depth.
  const rafter = extent(byId("house-sunroom-rafter-1"))[1];
  const roof = extent(byId("house-sunroom-glass-roof"))[1];
  expect((roof[0] + roof[1]) / 2).toBeCloseTo((rafter[0] + rafter[1]) / 2, 6);

  // The kitchen table laid: a teapot, three cups, the jug, and three plates, modelled, indoors, on its top, clear of its middle.
  const top = byId("house-kitchen-table-top");
  const [tx, ty, tz] = extent(top);
  const crockery = document.objects.filter(({ id }: CourseObject) => id.startsWith("house-kitchen-table-crockery-"));
  expect(crockery.map(({ model }: CourseObject) => model).sort()).toEqual(
    ["crock-cup", "crock-cup", "crock-cup", "crock-jug", "crock-plates-3", "crock-teapot"].sort(),
  );
  for (const thing of crockery) {
    const [x, y, z] = extent(thing);
    expect([thing.indoors, thing.collision?.role], thing.id).toEqual([true, "solid-obstacle"]);
    expect(y[0], thing.id).toBeCloseTo(ty[1], 6);
    expect(y[0], thing.id).toBeCloseTo(0.15 + 0.75, 6);
    expect(x[0] >= tx[0] && x[1] <= tx[1] && z[0] >= tz[0] && z[1] <= tz[1], thing.id).toBe(true);
    // Its box clear of a 0.25 m circle at the table's middle.
    const nearest = { x: Math.min(Math.max(128.4, x[0]), x[1]), z: Math.min(Math.max(45.7, z[0]), z[1]) };
    expect(Math.hypot(nearest.x - 128.4, nearest.z - 45.7), thing.id).toBeGreaterThan(0.25);
  }
  crockery.forEach((a: CourseObject, k: number) =>
    crockery.slice(k + 1).forEach((b: CourseObject) => {
      const [ax, , az] = extent(a);
      const [bx, , bz] = extent(b);
      expect(ax[1] <= bx[0] || bx[1] <= ax[0] || az[1] <= bz[0] || bz[1] <= az[0], `${a.id} and ${b.id}`).toBe(true);
    }),
  );
  // The phone on the workbench toward its west end, outdoors, clear of the kart on it.
  const phone = byId("house-workbench-phone");
  const bench = extent(byId("house-workbench-top"));
  const kart = extent(byId("house-workbench-kart"));
  const [px, py, pz] = extent(phone);
  expect([phone.model, phone.indoors]).toEqual(["phone", undefined]);
  expect(py[0]).toBeCloseTo(bench[1][1], 6);
  expect(px[0] >= bench[0][0] && px[1] <= (bench[0][0] + bench[0][1]) / 2 && pz[0] >= bench[2][0] && pz[1] <= bench[2][1]).toBe(true);
  expect(px[1]).toBeLessThan(kart[0][0]);

  // Under the kit's raised triangle limit.
  const attachedParts = getCourseAttachedParts(document.objects);
  const triangles = document.objects.reduce((sum: number, object: CourseObject) => sum + estimateCourseObjectTriangles(object, attachedParts.get(object.id)), 0);
  console.log(`the course's kit and models: ${triangles} triangles (limit ${COURSE_BUILDING_KIT_TRIANGLE_LIMIT})`);
  expect(COURSE_BUILDING_KIT_TRIANGLE_LIMIT).toBe(280_000);
  expect(triangles).toBeLessThanOrEqual(COURSE_BUILDING_KIT_TRIANGLE_LIMIT);
});

test("the house's furniture is modelled: each frame over its old boxes, which are its brief's solids in its own frame, and no old stand-in drawn", () => {
  const FLOOR = 0.15;
  const extent = (object: CourseObject) => {
    const points = corners(object);
    return (["x", "y", "z"] as const).map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))] as [number, number]);
  };
  type Span = [number, number];
  type Solid = { x: Span; y: Span; z: Span } | { radius: number; height: number };
  const leg = (x: number, z: number, height: number): Solid => ({ x: [x - 0.05, x + 0.05], y: [0, height], z: [z - 0.05, z + 0.05] });
  const legs = (x: number, z: number, height: number) => [-1, 1].flatMap((sx) => [-1, 1].map((sz) => leg(sx * x, sz * z, height)));
  // The solid boxes each modelled frame is drawn over: the parts the model
  // stands for and the shapes a kart meets, in the model's own frame (x and
  // z from its box's middle, y from its foot).
  const FRAMES: Array<[frame: string, model: string, parts: string[], solids: Solid[]]> = [
    ["house-sofa-model", "sofa", ["house-sofa", "house-sofa-back"], [
      { x: [-1.2, 1.2], y: [0, 0.45], z: [-0.575, 0.575] },
      { x: [-1.2, 1.2], y: [0.45, 0.85], z: [-0.575, -0.075] },
    ]],
    ["house-armchair-model", "armchair", ["house-armchair", "house-armchair-back"], [
      { x: [-0.45, 0.45], y: [0, 0.45], z: [-0.45, 0.45] },
      { x: [-0.45, 0.45], y: [0.45, 0.85], z: [-0.45, -0.15] },
    ]],
    ["house-bookcase-model", "bookcase", ["house-bookcase"], [{ x: [-0.9, 0.9], y: [0, 1.8], z: [-0.075, 0.225] }]],
    ["house-coffee-table-model", "coffee-table", ["house-coffee-table-top", ...[1, 2, 3, 4].map((k) => `house-coffee-table-leg-${k}`)], [
      { x: [-0.6, 0.6], y: [0.35, 0.45], z: [-0.3, 0.3] },
      ...legs(0.5, 0.2, 0.35),
    ]],
    ["house-kitchen-table-model", "kitchen-table", ["house-kitchen-table-top", ...[1, 2, 3, 4].map((k) => `house-kitchen-table-leg-${k}`)], [
      { x: [-0.45, 0.45], y: [0.65, 0.75], z: [-1.3, 1.3] },
      ...legs(0.37, 1.25, 0.65),
    ]],
    ["house-counter-south-model", "kitchen-counter", ["house-counter-south"], [{ x: [-3.05, 3.05], y: [0, 0.9], z: [-0.4, 0.4] }]],
    ["house-counter-north-model", "kitchen-dresser", ["house-counter-north"], [{ x: [-2, 2], y: [0, 0.9], z: [-0.34, 0.34] }]],
    ["house-plant-shelves-model", "plant-staging", ["house-plant-shelves-top", ...[1, 2, 3, 4].map((k) => `house-plant-shelves-leg-${k}`)], [
      { x: [-1.65, 1.65], y: [0.7, 0.8], z: [-0.3, 0.3] },
      ...legs(1.55, 0.22, 0.7),
    ]],
    ["house-wicker-chair-model", "wicker-chair", ["house-wicker-chair", "house-wicker-chair-back"], [
      { x: [-0.35, 0.35], y: [0, 0.45], z: [-0.35, 0.35] },
      { x: [-0.35, 0.35], y: [0.45, 0.85], z: [-0.35, -0.25] },
    ]],
    ["house-workbench-model", "workbench", ["house-workbench-top", ...[1, 2, 3, 4].map((k) => `house-workbench-leg-${k}`), "house-workbench-kart"], [
      { x: [-1.3, 1.3], y: [0.8, 0.9], z: [-0.3, 0.3] },
      ...legs(1.2, 0.22, 0.8),
      { x: [-0.2, 0.3], y: [0.9, 1.08], z: [-0.23, 0.23] },
    ]],
    // Each pot's post at the model's middle, of one of two sizes.
    ["house-sunroom-pot-1-model", "pot-lemon", ["house-sunroom-pot-1"], [{ radius: 0.22, height: 0.484 }]],
    ["house-sunroom-pot-2-model", "pot-rosemary", ["house-sunroom-pot-2"], [{ radius: 0.15, height: 0.33 }]],
    ["house-sunroom-pot-3-model", "pot-lemon", ["house-sunroom-pot-3"], [{ radius: 0.2, height: 0.44 }]],
    ["house-sunroom-pot-4-model", "pot-rosemary", ["house-sunroom-pot-4"], [{ radius: 0.14, height: 0.308 }]],
  ];
  const yaws = new Set<number>();
  for (const [frameId, model, partIds, solids] of FRAMES) {
    const frame = byId(frameId);
    expect([frame.model, frame.collision], frameId).toEqual([model, null]);
    // Standing on the floor.
    expect(extent(frame)[1][0], frameId).toBeCloseTo(FLOOR, 6);
    const remaining = [...solids];
    for (const id of partIds) {
      const part = byId(id);
      expect([part.part, part.collision?.role], id).toEqual([true, "solid-obstacle"]);
      const points = local(frame, part);
      const box = (["x", "y", "z"] as const).map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))]);
      box[1] = box[1]!.map((y) => y - FLOOR);
      const match = remaining.findIndex((solid) =>
        "radius" in solid
          ? part.collision?.shape === "cylinder" &&
            Math.abs(part.collision.radius - solid.radius) < 1e-3 &&
            Math.abs(part.collision.height - solid.height) < 1e-3 &&
            Math.abs(box[0]![0]! + box[0]![1]!) < 2e-3 &&
            Math.abs(box[2]![0]! + box[2]![1]!) < 2e-3 &&
            Math.abs(box[1]![0]!) < 1e-3
          : (["x", "y", "z"] as const).every((axis, k) => Math.abs(box[k]![0]! - solid[axis][0]) < 1e-3 && Math.abs(box[k]![1]! - solid[axis][1]) < 1e-3),
      );
      expect(match, `${id} in ${frameId}: ${JSON.stringify(box)}`).toBeGreaterThanOrEqual(0);
      remaining.splice(match, 1);
    }
    expect(remaining, frameId).toEqual([]);
    if (model.startsWith("pot-")) yaws.add(frame.transform.rotation.y);
  }
  // The four pots each turned a different way.
  expect(yaws.size).toBe(4);
  // Each model inside the rooms is lit by their light; the sunroom's are not.
  for (const object of document.objects) {
    if (!object.model || !object.id.startsWith("house-")) continue;
    const [x, , z] = extent(object);
    if (x[1] < 120.2 || z[1] < 41.42 || z[0] > 49.5) continue; // in front of the house, or off its plot
    // (The front door's inside alone is set 3 cm into the front wall.)
    const front = object.id === "house-front-door-inside" ? 120.2 - 0.03 : 120.2;
    expect(Boolean(object.indoors), object.id).toBe(x[0] >= front - 1e-6 && x[1] <= 135 + 1e-6);
  }

  // The props hung or laid where they belong.
  const shelf = extent(byId("house-wall-shelf"));
  const armchair = extent(byId("house-armchair"));
  expect(byId("house-wall-shelf").model).toBe("wall-shelf");
  expect(shelf[0][0]).toBeCloseTo(120.2, 6); // its back on the front wall's inside face
  expect(shelf[1][0]).toBeCloseTo(FLOOR + 1, 6);
  expect((shelf[2][0] + shelf[2][1]) / 2).toBeCloseTo((armchair[2][0] + armchair[2][1]) / 2, 6);
  expect(shelf[2][1]).toBeLessThan(45.7 - 0.75); // north of the window
  const rail = extent(byId("house-hall-coat-rail"));
  expect(rail[1][0]).toBeCloseTo(FLOOR + 0.95, 6);
  expect(rail[2][0]).toBeCloseTo(extent(byId("house-pantry"))[2][1], 6);
  // Each door flat on its wall, its back the wall's face.
  expect(extent(byId("house-pantry-door"))[0][1]).toBeCloseTo(extent(byId("house-pantry"))[0][0], 6);
  expect(extent(byId("house-washroom-door"))[0][0]).toBeCloseTo(extent(byId("house-washroom"))[0][1], 6);
  const bowl = byId("house-kitchen-table-fruit-bowl");
  expect([bowl.model, bowl.collision, bowl.indoors]).toEqual(["fruit-bowl", null, true]);
  expect(extent(bowl)[1][0]).toBeCloseTo(FLOOR + 0.75, 6);
  expect([bowl.transform.position.x, bowl.transform.position.z]).toEqual([128.4, 45.7]);

  // The old stand-ins: gone, or solid parts drawn by their models, or now models themselves.
  for (const id of ["house-hall-pegs", ...[1, 2, 3, 4].map((k) => `house-hall-coat-${k}`), ...[1, 2, 3, 4, 5, 6, 7].map((k) => `house-plant-${k}`)]) {
    expect(document.objects.some((object: CourseObject) => object.id === id), id).toBe(false);
  }
  for (const [id, model] of [
    ["house-rug", "rug-living"],
    ["house-wall-screen", "wall-screen"],
    ["house-runner", "hall-runner"],
    ["house-pantry-door", "panel-door"],
    ["house-washroom-door", "panel-door"],
  ] as const) {
    expect(byId(id).model, id).toBe(model);
  }
  for (const [, , partIds] of FRAMES) for (const id of partIds) expect(byId(id).part, id).toBe(true);
  // Every loose chair, piece of footwear, and the toy box drawn as its model.
  const { drawnByModel, placements } = getCourseMovingModels(document.objects);
  const MODELLED = { "loose.chair": "kitchen-chair", "loose.shoe": "shoe", "loose.shoe-right": "shoe", "loose.boot": "boot", "loose.boot-right": "boot", "loose.clog": "clog", "loose.clog-right": "clog", "loose.walking-boot": "walking-boot", "loose.walking-boot-right": "walking-boot", "loose.toy-box": "toy-box" } as Record<string, string>;
  const loose = document.objects.filter(({ loose }: CourseObject) => Object.hasOwn(MODELLED, loose?.id ?? ""));
  expect(loose.map(({ loose }: CourseObject) => loose!.id.slice(6)).sort()).toEqual(
    ["boot", "boot-right", "chair", "chair", "chair", "chair", "clog", "clog-right", "shoe", "shoe-right", "toy-box", "walking-boot", "walking-boot-right"],
  );
  for (const thing of loose) expect(placements.get(thing.id)?.model, thing.id).toBe(MODELLED[thing.loose!.id]);
  // A chair's back and legs are drawn by its model.
  expect([...drawnByModel].filter((id) => id.startsWith("house-chair-")).length).toBe(20);
  // The living room's sneakers the hall's size, lying east and west about their old middles.
  for (const [id, x, z] of [["house-sneaker-right", 124.19, 48.6], ["house-sneaker-left", 124.24, 48.77]] as const) {
    const shoe = byId(id);
    expect([shoe.transform.position.x, shoe.transform.position.z, shoe.transform.rotation.y], id).toEqual([x, z, 90]);
    expect(shoe.visual.shape === "box" && shoe.visual.scale, id).toEqual({ x: 0.11, y: 0.1, z: 0.28 });
  }

  // The house's share of the estimate, under the limit.
  const attached = getCourseAttachedParts(document.objects);
  const estimate = (object: CourseObject) => estimateCourseObjectTriangles(object, attached.get(object.id));
  const total = document.objects.reduce((sum: number, object: CourseObject) => sum + estimate(object), 0);
  const house = document.objects.filter(({ id }: CourseObject) => id.startsWith("house-")).reduce((sum: number, object: CourseObject) => sum + estimate(object), 0);
  console.log(`the course's kit and models: ${total} triangles, the house's ${house} (limit ${COURSE_BUILDING_KIT_TRIANGLE_LIMIT})`);
  expect(total).toBeLessThan(COURSE_BUILDING_KIT_TRIANGLE_LIMIT);
});
test("the house's footwear is four pairs, each a different kind, each pair together, the right foot mirrored", () => {
  const KINDS = ["shoe", "boot", "clog", "walking-boot"];
  const footwear = document.objects.filter(({ loose }: CourseObject) => KINDS.some((kind) => loose?.id === `loose.${kind}` || loose?.id === `loose.${kind}-right`));
  expect(footwear.length).toBe(8);
  const pairs = KINDS.map((kind) => {
    const lefts = footwear.filter(({ loose }: CourseObject) => loose!.id === `loose.${kind}`);
    const rights = footwear.filter(({ loose }: CourseObject) => loose!.id === `loose.${kind}-right`);
    // Each kind exactly one left and one right: no kind repeated.
    expect([lefts.length, rights.length], kind).toEqual([1, 1]);
    const [left, right] = [lefts[0]!, rights[0]!];
    // The two of a pair together, the same size, the right drawn mirrored.
    const apart = Math.hypot(left.transform.position.x - right.transform.position.x, left.transform.position.z - right.transform.position.z);
    expect(apart, kind).toBeLessThan(0.2);
    expect(left.visual.shape === "box" && left.visual.scale, kind).toEqual(right.visual.shape === "box" && right.visual.scale);
    expect([isCourseMovingModelMirrored(left), isCourseMovingModelMirrored(right)], kind).toEqual([false, true]);
    return { kind, left, right };
  });
  // The living room's sneakers; the hall's three pairs along its south wall,
  // from the kitchen end: rubber boots, clogs, walking boots, toes out.
  expect(pairs[0]!.left.id).toBe("house-sneaker-left");
  // They lie toes to the west, so the right foot is the northern one.
  expect(pairs[0]!.right.transform.position.z).toBeLessThan(pairs[0]!.left.transform.position.z);
  const hall = pairs.slice(1);
  expect(hall.map(({ left, right }) => [left.id, right.id])).toEqual(
    ["boot", "clog", "walking-boot"].map((kind) => [`house-hall-${kind}-left`, `house-hall-${kind}-right`]),
  );
  const wall = Math.min(...corners(byId("house-washroom")).map(({ z }) => z));
  const plan = ({ left, right }: (typeof hall)[number]) => {
    const points = [...corners(left), ...corners(right)];
    return { east: Math.max(...points.map(({ x }) => x)), into: wall - Math.min(...points.map(({ z }) => z)), west: Math.min(...points.map(({ x }) => x)) };
  };
  for (const pair of hall) {
    const { left, right } = pair;
    // Toes out, the left foot on the west, each turned a little.
    for (const shoe of [left, right]) {
      expect(Math.abs(shoe.transform.rotation.y), shoe.id).toBeLessThanOrEqual(10);
      expect(Math.max(...corners(shoe).map(({ z }) => z)), shoe.id).toBeLessThan(wall);
    }
    expect(left.transform.position.x).toBeLessThan(right.transform.position.x);
    expect(left.transform.rotation.y).not.toBe(right.transform.rotation.y);
    // 2 to 4 cm apart, to half a millimeter: their facing sides, west to
    // east, at heel and toe.
    const side = (shoe: CourseObject, sign: number) => corners(shoe).filter((point, k) => (k < 4) === (sign < 0)).map(({ x }) => x);
    const gaps = [0, 1, 2, 3].map((k) => side(right, -1)[k]! - side(left, 1)[k]!);
    for (const gap of gaps) expect(gap, pair.kind).toBeGreaterThanOrEqual(0.0195);
    for (const gap of gaps) expect(gap, pair.kind).toBeLessThanOrEqual(0.0405);
    // None more than 0.3 m into the hall.
    expect(plan(pair).into, pair.kind).toBeLessThanOrEqual(0.3);
  }
  // The pairs about 0.5 to 0.7 m apart.
  for (let k = 1; k < hall.length; k++) {
    const between = plan(hall[k]!).west - plan(hall[k - 1]!).east;
    expect(between).toBeGreaterThanOrEqual(0.5);
    expect(between).toBeLessThanOrEqual(0.7);
  }
});


test("the front hall: a stairwell open over the modelled stairs, walled and ceiled, a lamp by the door, skirting round its walls, things on the stairs, the front door's inside set into its wall and its mat, a crock and a crate in the nook leaving no gap to trap the ball, and a ball at the stairs' foot", () => {
  const extent = (object: CourseObject) => {
    const points = corners(object);
    return (["x", "y", "z"] as const).map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))] as [number, number]);
  };
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const FLOOR = 0.15;
  const CEILING = FLOOR + 2.4;
  const HALL = { x: [120.2, 125.3], z: [41.62, 43.25] } as const;
  const WELL = { x: [122, 124.6], z: [41.62, 42.5] } as const;
  const UPSTAIRS = { x: [122, 125.3], y: [CEILING, CEILING + 0.2 + 2.3], z: [41.62, 43.25] } as const;
  const DOOR = { z: [42.25, 43.15] } as const;

  // The solids stay as they were: the upper story one block over the whole
  // house, and the nine steps, so no kart goes up.
  const story = byId("house-upper-story");
  expect(story.part).toBe(true);
  expect(extent(story)).toEqual([[120, 135], [CEILING, 5.7], [41.42, 49.5]].map(([lo, hi]) => [expect.closeTo(lo!, 9), expect.closeTo(hi!, 9)]));
  for (let n = 1; n <= 9; n += 1) {
    const step = byId(`house-stairs-${n}`);
    const [x, y, z] = extent(step);
    expect([x[0], x[1], y[0], y[1], z[0], z[1]].map((v) => Number(v.toFixed(9))), `step ${n}`).toEqual(
      [121.6 + 0.3 * (n - 1), 121.6 + 0.3 * n, FLOOR, FLOOR + 0.24 * n, 41.62, 42.5].map((v) => Number(v.toFixed(9))),
    );
    expect(step.collision?.role, `step ${n}`).toBe("solid-obstacle");
  }

  // The ceiling's linings cover the rooms' whole plan but the opening over
  // the stairs, each point once.
  const ceilings = document.objects.filter(({ id }: CourseObject) => /^house-lining-ceiling/.test(id));
  expect(ceilings.map(({ id }: CourseObject) => id).sort()).toEqual(["house-lining-ceiling", "house-lining-ceiling-hall-east", "house-lining-ceiling-hall-west"]);
  const ceilingBoxes = ceilings.map(extent);
  for (const [, y] of ceilingBoxes) expect(near(y[0], CEILING)).toBe(true);
  const openings: string[] = [];
  for (let x = 120.25; x < 135; x += 0.1) {
    for (let z = 41.65; z < 49.3; z += 0.1) {
      const covering = ceilingBoxes.filter(([bx, , bz]: [number, number][]) => x >= bx[0] && x <= bx[1] && z >= bz[0] && z <= bz[1]).length;
      const inWell = x > WELL.x[0] && x < WELL.x[1] && z > WELL.z[0] && z < WELL.z[1];
      if (covering !== (inWell ? 0 : 1)) openings.push(`${x.toFixed(2)}, ${z.toFixed(2)}: ${covering}`);
    }
  }
  expect(openings.slice(0, 10)).toEqual([]);
  // Nothing drawn across the opening at the ceiling's height.
  const across = document.objects.filter((object: CourseObject) => {
    if (object.part || object.model || object.kit) return false;
    const [x, y, z] = extent(object);
    return y[0] < CEILING + 0.2 && y[1] > CEILING - 0.01 && x[0] < WELL.x[1] - 1e-6 && x[1] > WELL.x[0] + 1e-6 && z[0] < WELL.z[1] - 1e-6 && z[1] > WELL.z[0] + 1e-6;
  });
  expect(across.map(({ id }: CourseObject) => id)).toEqual([]);

  // The well: plastered walls and an upstairs ceiling, drawn only, inside the
  // upper story's solid, closing every face of the space above the hall's
  // ceiling but the opening, so no camera sees past it.
  const well = document.objects.filter(({ id }: CourseObject) => id.startsWith("house-well-"));
  expect(well.map(({ id }: CourseObject) => id).sort()).toEqual(["house-well-ceiling", "house-well-east", "house-well-far", "house-well-party", "house-well-west"]);
  const storyBox = extent(story);
  for (const piece of well) {
    expect([piece.collision, piece.part, piece.indoors, piece.visual.material], piece.id).toEqual([null, undefined, true, "plaster"]);
    extent(piece).forEach(([lo, hi], k) => {
      expect(lo, `${piece.id} ${"xyz"[k]}`).toBeGreaterThanOrEqual(storyBox[k]![0] - 1e-6);
      expect(hi, `${piece.id} ${"xyz"[k]}`).toBeLessThanOrEqual(storyBox[k]![1] + 1e-6);
    });
  }
  const closing = [...well, ...ceilings].map(extent);
  const covered = (point: number[]) => closing.some((box: [number, number][]) => box.every(([lo, hi], k) => point[k]! >= lo - 0.021 && point[k]! <= hi + 0.021));
  const gaps: string[] = [];
  const steps = Array.from({ length: 21 }, (_, k) => k / 20);
  const span = (range: readonly [number, number], t: number) => range[0] + (range[1] - range[0]) * t;
  for (const a of steps) {
    for (const b of steps) {
      const faces = [
        [UPSTAIRS.x[0], span(UPSTAIRS.y, a), span(UPSTAIRS.z, b)],
        [UPSTAIRS.x[1], span(UPSTAIRS.y, a), span(UPSTAIRS.z, b)],
        [span(UPSTAIRS.x, a), span(UPSTAIRS.y, b), UPSTAIRS.z[0]],
        [span(UPSTAIRS.x, a), span(UPSTAIRS.y, b), UPSTAIRS.z[1]],
        [span(UPSTAIRS.x, a), UPSTAIRS.y[1], span(UPSTAIRS.z, b)],
        [span(UPSTAIRS.x, a), UPSTAIRS.y[0], span(UPSTAIRS.z, b)],
      ];
      faces.forEach((point, face) => {
        const [x, , z] = point;
        const opening = face === 5 && x! > WELL.x[0] + 1e-6 && x! < WELL.x[1] - 1e-6 && z! > WELL.z[0] + 1e-6 && z! < WELL.z[1] - 1e-6;
        if (!opening && !covered(point)) gaps.push(`face ${face} at ${point.map((v) => v!.toFixed(2)).join(", ")}`);
      });
    }
  }
  expect(gaps.slice(0, 10)).toEqual([]);
  // The upstairs ceiling is an indoor roof, so the hall beneath the well is
  // indoors, as beneath the ceiling; the rooms' light still runs along the
  // house, from its largest roof, the ceiling south of the stairs.
  const upstairsCeiling = byId("house-well-ceiling");
  expect([upstairsCeiling.overhead, upstairsCeiling.indoors]).toEqual([true, true]);
  expect(extent(upstairsCeiling)[1][0]).toBeCloseTo(UPSTAIRS.y[1], 6);
  const indoors = createCourseInteriorTest(document)!;
  for (let x = HALL.x[0] + 0.05; x < HALL.x[1]; x += 0.1) for (let z = HALL.z[0] + 0.05; z < HALL.z[1]; z += 0.1) for (const y of [0.2, 0.6, 2.4]) {
    expect(indoors({ x, y, z }), `${x.toFixed(2)}, ${y}, ${z.toFixed(2)}`).toBe(true);
  }
  expect(getCourseRoomAxis(document)).toEqual({ x: 1, z: 0 });
  const roofs = document.objects.filter(({ overhead, indoors }: CourseObject) => overhead && indoors);
  const area = (object: CourseObject) => (object.visual.shape === "arc" ? 0 : object.visual.scale.x * object.visual.scale.z);
  expect(roofs.toSorted((a: CourseObject, b: CourseObject) => area(b) - area(a))[0]!.id).toBe("house-lining-ceiling");

  // Its lamp on the ceiling over the passage near the door, wholly under the
  // ceiling (a flush fitting, not a pendant), nearer the door than the stairs.
  const [lampX, lampY, lampZ] = extent(byId("house-lamp-front-hall"));
  expect(lampY[1]).toBeCloseTo(CEILING, 6);
  expect(lampZ[0]).toBeGreaterThanOrEqual(WELL.z[1]);
  expect(lampZ[1]).toBeLessThanOrEqual(HALL.z[1]);
  expect(lampX[1]).toBeLessThan(121.6);

  // Skirting along every bare wall of the hall: the front wall either side of
  // the door's frame, the south wall, the party wall in the nook and the
  // alcove, and the partition north of the doorway; 10 cm high, 1 cm proud.
  const skirting = document.objects.filter(({ id }: CourseObject) => id.startsWith("house-skirting-front-hall-"));
  expect(skirting.map(({ id }: CourseObject) => id).sort()).toEqual(
    ["alcove", "nook", "north", "partition", "south", "wall"].map((name) => `house-skirting-front-hall-${name}`),
  );
  for (const board of skirting) {
    const [x, y, z] = extent(board);
    expect([y[0], y[1]].map((v) => Number(v.toFixed(9))), board.id).toEqual([FLOOR, FLOOR + 0.1]);
    expect(Math.min(x[1] - x[0], z[1] - z[0]), board.id).toBeCloseTo(0.01, 9);
    expect([x[0] >= HALL.x[0] - 1e-6, x[1] <= HALL.x[1] + 1e-6, z[0] >= HALL.z[0] - 1e-6, z[1] <= HALL.z[1] + 1e-6], board.id).toEqual([true, true, true, true]);
    expect([board.collision, board.visual.material], board.id).toEqual([null, "paint"]);
  }
  const frame = ["north", "south"].map((side) => extent(byId(`house-frame-front-door-${side}`)));
  for (const id of ["house-skirting-front-hall-north", "house-skirting-front-hall-south"]) {
    const [, , z] = extent(byId(id));
    // Up to the door's frame, never across it.
    expect(z[1] <= frame[0]![2]![0] + 1e-6 || z[0] >= frame[1]![2]![1] - 1e-6, id).toBe(true);
  }
  // The nook's and the alcove's either side of the stairs, never under them.
  expect(extent(byId("house-skirting-front-hall-nook"))[0][1]).toBeLessThanOrEqual(121.6 + 1e-6);
  expect(extent(byId("house-skirting-front-hall-alcove"))[0][0]).toBeGreaterThanOrEqual(124.3 - 1e-6);

  // The umbrella crock in the nook's corner against the skirting, and
  // beside it a crate of bottles, its long side along the party wall: each
  // solid as its box, indoors, clear of the door.
  const crock = byId("house-hall-umbrella-crock");
  expect([crock.model, crock.indoors, crock.collision?.role, crock.transform.rotation.y]).toEqual(["umbrella-crock", true, "solid-obstacle", 0]);
  const [crockX, crockY, crockZ] = extent(crock);
  expect(crockY[0]).toBeCloseTo(FLOOR, 9);
  expect(crockX[0] - HALL.x[0]).toBeCloseTo(0.01, 9);
  expect(crockZ[0] - HALL.z[0]).toBeCloseTo(0.01, 9);
  expect(crockZ[1]).toBeLessThan(DOOR.z[0]);
  const crate = byId("house-hall-crate");
  expect([crate.model, crate.indoors, crate.collision?.role, crate.transform.rotation.y]).toEqual(["crate-bottles", true, "solid-obstacle", 0]);
  const [crateX, crateY, crateZ] = extent(crate);
  expect(crateY[0]).toBeCloseTo(FLOOR, 9);
  expect(crateZ[0] - HALL.z[0]).toBeGreaterThanOrEqual(0.02);
  expect(crateZ[0] - HALL.z[0]).toBeLessThanOrEqual(0.06);
  expect(crateX[0] - crockX[1]).toBeGreaterThan(0);
  expect(crateX[0] - crockX[1]).toBeLessThanOrEqual(0.02);
  expect(crateZ[1]).toBeLessThan(DOOR.z[0]);
  // No gap in the nook a ball (0.22 m) can roll into that a kart's nose
  // (0.5 m) cannot follow it into: along the party wall, between the front
  // wall's solid, the crock, the crate, and the first step; and behind the
  // crock and the crate, against the party wall's.
  const BALL = 0.22;
  const frontWall = extent(byId("house-front-north"))[0][1];
  const firstStep = extent(byId("house-stairs-1"))[0][0];
  const partyWall = extent(byId("house-wall-north"))[2][1];
  const nookGaps = [crockX[0] - frontWall, crateX[0] - crockX[1], firstStep - crateX[1], crockZ[0] - partyWall, crateZ[0] - partyWall];
  for (const gap of nookGaps) expect(gap < BALL || gap >= 0.5, `a gap of ${gap.toFixed(3)} m`).toBe(true);
  expect(firstStep - crateX[1]).toBeGreaterThanOrEqual(0.5);

  // The staircase's model over the nine steps, now its solid parts, its box
  // from the first riser's foot to the landing, against the party wall.
  const stairs = byId("house-hall-stairs");
  expect([stairs.model, stairs.collision, stairs.indoors, stairs.transform.rotation.y]).toEqual(["hall-stairs", null, true, 0]);
  const [stairsX, stairsY, stairsZ] = extent(stairs);
  expect([stairsX[0], stairsX[1], stairsY[0], stairsY[1], stairsZ[0], stairsZ[1]].map((v) => Number(v.toFixed(9)))).toEqual([121.58, 124.62, FLOOR, FLOOR + 3.5, 41.62, 42.52]);
  for (let n = 1; n <= 9; n += 1) expect(byId(`house-stairs-${n}`).part, `step ${n}`).toBe(true);
  // The kids' drawings on the nook's party wall, their back on it, their
  // foot 0.75 m above the floor, over the crate.
  const drawings = byId("house-kids-drawings");
  expect([drawings.model, drawings.collision, drawings.indoors, drawings.transform.rotation.y]).toEqual(["kids-drawings", null, true, 0]);
  const [drawingsX, drawingsY, drawingsZ] = extent(drawings);
  expect(drawingsZ[0]).toBeCloseTo(HALL.z[0], 9);
  expect(drawingsY[0]).toBeCloseTo(FLOOR + 0.75, 9);
  expect((drawingsX[0] + drawingsX[1]) / 2).toBeCloseTo((crateX[0] + crateX[1]) / 2, 9);
  expect(drawingsX[0]).toBeGreaterThan(HALL.x[0]);
  expect(drawingsX[1]).toBeLessThan(firstStep);
  // The things on the second and third steps, against the wall, their foot
  // on the second step's tread, their middle over the riser between them.
  const things = byId("house-stair-things");
  expect([things.model, things.collision, things.indoors]).toEqual(["stair-things", null, true]);
  const [thingsX, thingsY, thingsZ] = extent(things);
  expect(thingsY[0]).toBeCloseTo(extent(byId("house-stairs-2"))[1][1], 9);
  expect((thingsX[0] + thingsX[1]) / 2).toBeCloseTo(extent(byId("house-stairs-2"))[0][1], 9);
  expect(thingsZ[0]).toBeGreaterThanOrEqual(HALL.z[0]);
  expect(thingsZ[1]).toBeLessThanOrEqual(WELL.z[1]);
  // The front door's inside, facing the hall, in its frame, set 3 cm back
  // into the wall: nothing of its mesh below 0.4 m (where a kart reaches)
  // stands more than 1 cm proud of the wall's solid, and its door furniture
  // above no more than 3 cm.
  const door = byId("house-front-door-inside");
  expect([door.model, door.collision, door.indoors, door.transform.rotation.y]).toEqual(["front-door-inside", null, true, 90]);
  const [doorX, doorY, doorZ] = extent(door);
  expect([doorX[0], doorX[1], doorY[0], doorY[1], doorZ[0], doorZ[1]].map((v) => Number(v.toFixed(9)))).toEqual([HALL.x[0] - 0.03, HALL.x[0] + 0.03, FLOOR, FLOOR + 2.1, DOOR.z[0], DOOR.z[1]]);
  const wallFace = extent(byId("house-front-north"))[0][1];
  const doorMesh = getCourseModelMesh("front-door-inside");
  let proudLow = -Infinity;
  let proudHigh = -Infinity;
  for (const { positions } of [doorMesh.meshes.mineral, doorMesh.meshes.coat, doorMesh.standIn]) {
    for (let i = 0; i < positions.length; i += 3) {
      const turned = rotateByEulerAngles(door.transform.rotation, { x: positions[i]!, y: positions[i + 1]!, z: positions[i + 2]! });
      const x = door.transform.position.x + turned.x;
      const y = door.transform.position.y + turned.y;
      if (y < FLOOR + 0.4) proudLow = Math.max(proudLow, x - wallFace);
      else proudHigh = Math.max(proudHigh, x - wallFace);
    }
  }
  expect(proudLow).toBeLessThanOrEqual(0.01 + 1e-6);
  expect(proudHigh).toBeLessThanOrEqual(0.03 + 1e-6);
  const mat = byId("house-door-mat");
  expect([mat.model, mat.collision, mat.indoors, mat.transform.rotation.y]).toEqual(["door-mat", null, true, 90]);
  const [matX, matY, matZ] = extent(mat);
  expect(matY[0]).toBeCloseTo(FLOOR, 9);
  expect(matZ[1] - matZ[0]).toBeCloseTo(0.75, 9);
  expect((matZ[0] + matZ[1]) / 2).toBeCloseTo((DOOR.z[0] + DOOR.z[1]) / 2, 9);
  // Just clear of the wall's face, where the door's leaf stands behind it.
  expect(matX[0] - wallFace).toBeGreaterThan(0);
  expect(matX[0] - wallFace).toBeLessThanOrEqual(0.01);
  expect(matX[1]).toBeLessThan(byId("house-hall-ball").transform.position.x - 0.11);

  // A ball as the play yard's, at rest on the floor at the stairs' foot in
  // the passage's mouth, before the door: a kart down the passage punts it at
  // the door. It touches no solid.
  const ball = byId("house-hall-ball");
  const yardBall = byId("yard-2-ball");
  expect([ball.loose, ball.collision, ball.visual.shape === "sphere" && ball.visual.material]).toEqual([yardBall.loose, yardBall.collision, "line"]);
  const at = ball.transform.position;
  expect(at.y).toBeCloseTo(FLOOR + 0.11, 9);
  expect(at.x + 0.11).toBeLessThan(121.6);
  expect(at.z - 0.11).toBeGreaterThan(WELL.z[1]);
  expect(at.z + 0.11).toBeLessThan(HALL.z[1]);
  expect(at.z).toBeGreaterThan(DOOR.z[0]);
  expect(at.z).toBeLessThan(DOOR.z[1]);
  const touching = document.objects.filter((object: CourseObject) => {
    if (!object.collision || object.id === ball.id || object.collision.role === "drivable-surface") return false;
    const [x, y, z] = extent(object);
    const nearest = [Math.max(x[0], Math.min(at.x, x[1])), Math.max(y[0], Math.min(at.y, y[1])), Math.max(z[0], Math.min(at.z, z[1]))];
    return Math.hypot(nearest[0]! - at.x, nearest[1]! - at.y, nearest[2]! - at.z) < 0.11 + 0.02;
  });
  expect(touching.map(({ id }: CourseObject) => id)).toEqual([]);
});

test("the back yards' board fences are close-board fences on their old boxes, with a post every 2.5 m or less through their thickness and a capping rail along their top, each yard's back gate the kit's gate hung between two posts, nothing proud of a face by over 2 cm below 0.4 m", () => {
  const extent = (object: CourseObject) => {
    const points = corners(object);
    return (["x", "y", "z"] as const).map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))] as [number, number]);
  };
  const ROW = { back: 139, north: 9.1, south: 49.5, yards: 153.5 } as const;
  const BOUNDARY = Array.from({ length: 6 }, (_, index) => ROW.north + (index * (ROW.south - ROW.north)) / 5);
  const HEIGHT = 1.6;
  const THICK = 0.1;
  const size = (object: CourseObject) => {
    if (object.visual.shape === "arc") throw new Error("arc");
    return object.visual.scale;
  };

  // The runs and the end yard's open leaves keep their solids, now drawn
  // as the fence: runs as runs, leaves as leaves.
  const RUNS = {
    "yard-fence-back": { along: "z", across: ROW.yards - THICK / 2, ends: [ROW.north, ROW.south] },
    "yard-fence-south": { along: "x", across: ROW.south, ends: [ROW.back, ROW.yards] },
    "yard-fence-north-west": { along: "x", across: ROW.north, ends: [ROW.back, 148] },
    "yard-fence-north-east": { along: "x", across: ROW.north, ends: [151, ROW.yards] },
  } as const;
  for (const id of [...Object.keys(RUNS), "yard-1-gate-leaf-1", "yard-1-gate-leaf-2"]) {
    const piece = byId(id);
    expect([piece.visual.material, piece.collision?.role, piece.part], id).toEqual(["fence", "solid-obstacle", undefined]);
    expect(getCourseFencePiece(size(piece)), id).toBe(id.includes("leaf") ? "leaf" : "run");
  }
  for (const [id, { along, across, ends }] of Object.entries(RUNS)) {
    const [x, y, z] = extent(byId(id));
    expect([along === "z" ? z : x, y, along === "z" ? x : z], id).toEqual(
      [ends, [0, HEIGHT], [across - THICK / 2, across + THICK / 2]].map(([lo, hi]) => [expect.closeTo(lo!, 9), expect.closeTo(hi!, 9)]),
    );
  }

  // Each post and capping rail is drawn in the fence's finish and collides
  // with nothing, and belongs to one run: inside its ends, and across it no
  // more than 8 mm proud of its faces (a post) or 2 cm above them (the
  // capping).
  const posts = document.objects.filter(({ id }) => /^yard-fence-[a-z-]+-post-\d+$/.test(id));
  const cappings = document.objects.filter(({ id }) => /^yard-fence-[a-z-]+-capping-\d+$/.test(id));
  expect([posts.length, cappings.length]).toEqual([38, 9]);
  const runOf = (piece: CourseObject) => {
    const name = piece.id.replace(/^yard-fence-/, "").replace(/-(post|capping)-\d+$/, "");
    return { name, ...RUNS[`yard-fence-${name}` as keyof typeof RUNS] };
  };
  const alongOf = (piece: CourseObject) => {
    const [x, , z] = extent(piece);
    return runOf(piece).along === "z" ? z : x;
  };
  const acrossOf = (piece: CourseObject) => {
    const [x, , z] = extent(piece);
    return runOf(piece).along === "z" ? x : z;
  };
  for (const piece of [...posts, ...cappings]) {
    const { across, ends } = runOf(piece);
    expect([piece.visual.material, piece.collision, piece.part, piece.transform.rotation], piece.id).toEqual(["fence", null, undefined, { x: 0, y: 0, z: 0 }]);
    const [lo, hi] = alongOf(piece);
    expect(lo, piece.id).toBeGreaterThanOrEqual(ends[0] - THICK / 2 - 0.008 - 1e-9);
    expect(hi, piece.id).toBeLessThanOrEqual(ends[1] + THICK / 2 + 0.008 + 1e-9);
    const proud = piece.id.includes("-post-") ? 0.008 : 0.02;
    expect(acrossOf(piece), piece.id).toEqual([expect.closeTo(across - THICK / 2 - proud, 9), expect.closeTo(across + THICK / 2 + proud, 9)]);
  }
  // A post, 10 cm along its run (a corner's as thick both ways), stands
  // from the ground to 4 cm above the capping, which is 4 cm deep on the
  // fence's top.
  for (const post of posts) {
    expect(getCourseFencePiece(size(post)), post.id).toBe("post");
    const [lo, hi] = alongOf(post);
    const corner = Math.abs(hi - lo - 0.1) > 1e-9;
    if (corner) expect(hi - lo, post.id).toBeCloseTo(THICK + 0.016, 9);
    expect(extent(post)[1], post.id).toEqual([expect.closeTo(0, 9), expect.closeTo(HEIGHT + 0.08, 9)]);
  }
  for (const capping of cappings) {
    expect(getCourseFencePiece(size(capping)), capping.id).toBe("capping");
    expect(extent(capping)[1], capping.id).toEqual([expect.closeTo(HEIGHT, 9), expect.closeTo(HEIGHT + 0.04, 9)]);
  }
  const squarePosts = posts.filter((post) => Math.abs(size(post).x - size(post).z) < 1e-9);
  expect(squarePosts.map(({ id }) => id)).toEqual(["yard-fence-back-post-1", "yard-fence-back-post-26"]);

  // The back gates: the kit's gate, shut, set as the back lane's are in
  // their walls, its middle on the fence's yard face, facing into the yard,
  // between two posts that clear it by 1 cm a side, with no capping over it.
  const gate = COURSE_MODELS["back-gate"].size;
  const middles = BOUNDARY.slice(0, 5).map((z) => z + 6.1);
  middles.forEach((middle, yard) => {
    const leaf = byId(`yard-${yard + 1}-back-gate`);
    expect([leaf.model, leaf.collision, leaf.transform.rotation], leaf.id).toEqual(["back-gate", null, { x: 0, y: -90, z: 0 }]);
    expect(size(leaf)).toEqual(gate);
    expect(leaf.transform.position.x, leaf.id).toBeCloseTo(ROW.yards - THICK, 9);
    expect(leaf.transform.position.y, leaf.id).toBeCloseTo(gate.y / 2, 9);
    expect(leaf.transform.position.z, leaf.id).toBeCloseTo(middle, 9);
    // Its street side, the same gate set the same way in the fence's street
    // face, facing the back street, which a kart can drive.
    const street = byId(`yard-${yard + 1}-back-gate-street`);
    expect([street.model, street.collision, street.transform.rotation], street.id).toEqual(["back-gate", null, { x: 0, y: 90, z: 0 }]);
    expect(size(street)).toEqual(gate);
    expect([street.transform.position.x, street.transform.position.y, street.transform.position.z], street.id).toEqual(
      [ROW.yards, gate.y / 2, middle].map((value) => expect.closeTo(value, 9)),
    );
    const back = posts.filter((post) => runOf(post).name === "back");
    const before = back.find((post) => Math.abs(alongOf(post)[1] - (middle - gate.x / 2 - 0.01)) < 1e-9);
    const after = back.find((post) => Math.abs(alongOf(post)[0] - (middle + gate.x / 2 + 0.01)) < 1e-9);
    expect([before, after].every(Boolean), leaf.id).toBe(true);
    for (const capping of cappings) {
      const [lo, hi] = alongOf(capping);
      if (runOf(capping).name === "back") expect(hi <= middle - gate.x / 2 + 1e-9 || lo >= middle + gate.x / 2 - 1e-9, `${leaf.id} under ${capping.id}`).toBe(true);
    }
  });
  // The back lane's gates are set the same way in their walls.
  expect(byId("back-lane-gate-1").transform.rotation).toEqual({ x: 0, y: -90, z: 0 });

  // Along each run, no bay is over 2.5 m; there is a post at each end, and
  // where each yard's own fence meets the back fence.
  for (const name of ["back", "south", "north-west", "north-east"] as const) {
    const run = RUNS[`yard-fence-${name}`];
    const along = posts
      // The south and north-east runs end at the back fence's corner posts.
      .filter((post) => runOf(post).name === name || ((name === "south" || name === "north-east") && runOf(post).name === "back" && Math.abs(alongOf(post)[0] + alongOf(post)[1] - 2 * run.across) < 0.2))
      .map((post) => {
        const [x, , z] = extent(post);
        return run.along === "z" ? (z[0] + z[1]) / 2 : (x[0] + x[1]) / 2;
      })
      .sort((a, b) => a - b);
    expect(along[0]! - run.ends[0], name).toBeLessThan(0.06);
    expect(run.ends[1] - along.at(-1)!, name).toBeLessThan(0.06);
    for (let index = 1; index < along.length; index += 1) expect(along[index]! - along[index - 1]!, name).toBeLessThanOrEqual(2.5 + 1e-9);
  }
  const backMiddles = posts.filter((post) => runOf(post).name === "back").map((post) => (alongOf(post)[0] + alongOf(post)[1]) / 2);
  for (const z of BOUNDARY) expect(backMiddles.some((middle) => Math.abs(middle - z) < 1e-9), `post at z ${z}`).toBe(true);

  // Wherever a kart may reach a face, nothing drawn stands over 2 cm proud
  // of a run's face below 0.4 m.
  for (const piece of [...posts, ...cappings, ...middles.flatMap((_, yard) => [byId(`yard-${yard + 1}-back-gate`), byId(`yard-${yard + 1}-back-gate-street`)])]) {
    const [x, y, z] = extent(piece);
    if (y[0] >= 0.4) continue;
    const run = piece.id.includes("back-gate") ? RUNS["yard-fence-back"] : runOf(piece);
    const across = run.along === "z" ? x : z;
    expect(across[0], piece.id).toBeGreaterThanOrEqual(run.across - THICK / 2 - 0.02 - 1e-9);
    expect(across[1], piece.id).toBeLessThanOrEqual(run.across + THICK / 2 + 0.02 + 1e-9);
  }
});

test("the end yard's path and apron are clay pavers driven on as paving, the paved yard flagstones, the sandbox's floor play sand, and the lawn runs on before the end yard's back gate", () => {
  const surface = (object: CourseObject) => (object.collision && "surfaceMaterial" in object.collision ? object.collision.surfaceMaterial : undefined);
  const paving = surface(byId("yard-4-patio"));
  for (const id of ["yard-1-ground-1", "yard-1-ground-2"]) expect([byId(id).visual.material, surface(byId(id))], id).toEqual(["brick", paving]);
  expect([byId("yard-3-ground-1").visual.material, surface(byId("yard-3-ground-1"))]).toEqual(["flagstone", paving]);
  const sandbox = byId("yard-2-ground-1");
  expect([sandbox.visual.material, surface(sandbox)]).toEqual(["sand", surface(byId("playground-sandpit"))]);
  // The border along the back fence stops short of the back gate; both
  // drive as the border did.
  const border = byId("yard-1-ground-4");
  const before = byId("yard-1-ground-5");
  expect([border.visual.material, before.visual.material]).toEqual(["verge", "lawn"]);
  expect(surface(before)).toEqual(surface(border));
  // (Each unturned; the gate turned a quarter, its width along z.)
  const along = ({ transform: { position } }: CourseObject, half: number) => [position.z - half, position.z + half];
  const gate = along(byId("yard-1-back-gate"), COURSE_MODELS["back-gate"].size.x / 2);
  const depth = ({ visual }: CourseObject) => (visual.shape === "arc" ? 0 : visual.scale.z);
  const [, borderEnd] = along(border, depth(border) / 2);
  const [lawnFrom, lawnTo] = along(before, depth(before) / 2);
  expect(borderEnd).toBeLessThan(gate[0]! - 0.2);
  expect(lawnFrom).toBeCloseTo(borderEnd!, 9);
  expect(lawnTo).toBeGreaterThan(gate[1]! + 0.2);
});

test("every yard's patio is flagstones, the garden's path trodden earth driven on as before, and its wheelbarrow the model on its old solid", () => {
  for (const yard of [1, 2, 3, 4, 5]) {
    const patio = byId(`yard-${yard}-patio`);
    expect([patio.visual.material, patio.category, patio.collision?.role], patio.id).toEqual(["flagstone", "surface", "drivable-surface"]);
    expect(drawsCourseGroundTopOnly(patio, true), patio.id).toBe(true);
    expect(drawsCourseFlags(patio, true), patio.id).toBe(false);
  }
  for (const id of ["yard-4-ground-1", "yard-4-ground-2"]) {
    const path = byId(id);
    expect([path.visual.material, path.collision?.role, path.collision && "surfaceMaterial" in path.collision && path.collision.surfaceMaterial], id).toEqual([
      "earth",
      "drivable-surface",
      { id: "surface.standard-course", version: 1 },
    ]);
  }
  const barrow = byId("yard-4-wheelbarrow");
  expect([barrow.model, barrow.collision?.role, barrow.part, barrow.transform.rotation]).toEqual(["wheelbarrow", "solid-obstacle", undefined, { x: 0, y: 5, z: 0 }]);
  expect(barrow.visual.shape === "box" && barrow.visual.scale).toEqual({ x: 0.6, y: 0.55, z: 1.3 });
  expect(COURSE_MODELS.wheelbarrow.size).toEqual({ x: 0.6, y: 0.55, z: 1.3 });
  expect(barrow.collision && "halfExtents" in barrow.collision && barrow.collision.halfExtents).toEqual({ x: 0.3, y: 0.275, z: 0.65 });
});

test("the back yards' dressing is modelled: each frame over its old solids, now undrawn parts, the beds' old greens, the espalier's leaves and the shed's roof gone, the loose things drawn as their models, and the kids' rags tied round what stands at each way through", () => {
  const extent = (object: CourseObject) => {
    const points = corners(object);
    return (["x", "y", "z"] as const).map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))] as [number, number]);
  };
  const size = (object: CourseObject) => {
    if (object.visual.shape === "arc") throw new Error("arc");
    return object.visual.scale;
  };
  // Each frame is its model at its model's size, colliding with nothing,
  // standing on the ground; each old solid it draws keeps its solid, now an
  // undrawn part whose middle lies inside the frame.
  const FRAMES: Record<string, readonly [string, readonly string[]]> = {
    "yard-5-patio-table": ["patio-table", ["yard-5-patio-table-top", ...[1, 2, 3, 4].map((leg) => `yard-5-patio-table-leg-${leg}`)]],
    "yard-4-bed-1-planting": ["veg-bed-beans", ["yard-4-bed-1", "yard-4-bean-pole-1", "yard-4-bean-pole-2", "yard-4-bean-pole-3", "yard-4-bean-pole-4"]],
    "yard-4-bed-2-planting": ["veg-bed-roots", ["yard-4-bed-2"]],
    "yard-4-bed-3-planting": ["veg-bed-cabbages", ["yard-4-bed-3"]],
    "yard-4-bed-4-planting": ["veg-bed-leaves", ["yard-4-bed-4"]],
    "yard-4-garden-shed": ["garden-shed", ["yard-4-shed"]],
    "yard-4-compost-bays": ["compost-bays", ["yard-4-compost-1", "yard-4-compost-2"]],
    "yard-espalier-tree-1": ["espalier-apple", ["yard-espalier-2"]],
    "yard-espalier-tree-2": ["espalier-apple", ["yard-espalier-3"]],
    "yard-espalier-tree-3": ["espalier-apple", ["yard-espalier-4"]],
    "yard-espalier-tree-4": ["espalier-apple", ["yard-espalier-5"]],
    ...Object.fromEntries(
      ([[1, "pot-lavender"], [4, "pot-daisies"], [6, "pot-sweet-peas"], [8, "pot-pansies"], [11, "pot-lavender"], [14, "pot-fig"], [15, "pot-fig"]] as const).map(([pot, model]) => [`yard-3-pot-${pot}-planting`, [model, [`yard-3-pot-${pot}`]]]),
    ),
    ...Object.fromEntries([1, 2].map((tub) => [`yard-3-tub-${tub}-strawberries`, ["half-barrel-strawberries", [`yard-3-tub-${tub}`]]])),
    "yard-3-birdbath-stone": ["birdbath-stone", ["yard-3-birdbath", "yard-3-birdbath-bowl"]],
    "yard-2-goal": ["pole-goal", ["yard-2-goal-post-1", "yard-2-goal-post-2", "yard-2-goal-bar"]],
    "yard-2-sandbox": ["sandbox", [...["north", "south", "west", "east"].map((side) => `yard-2-sandbox-${side}`), ...[1, 2, 3].map((tower) => `yard-2-sand-castle-${tower}`), "yard-2-sand-pail"]],
    "yard-2-playhouse-model": ["playhouse", ["yard-2-playhouse"]],
    ...Object.fromEntries([1, 2, 3].map((stool) => [`yard-2-stool-${stool}-stump`, ["stump-seat", [`yard-2-stool-${stool}`]]])),
    // The picket fence's six runs draw its one solid end to end (below).
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((run) => [`yard-picket-run-${run}`, ["picket-run", []]])),
    "yard-kids-ramp": ["kids-ramp", ["foot", "planks", "stump", "crate", "crates", "crest"].map((piece) => `yard-ramp-${piece}`)],
    "yard-doors-down": ["doors-down", ["yard-doors-down-1", "yard-doors-down-2", "yard-doors-crates"]],
    "yard-1-pergola": ["rose-pergola", [1, 2, 3, 4, 5, 6].map((post) => `yard-1-pergola-post-${post}`)],
    "yard-1-water-butt-model": ["water-butt", ["yard-1-water-butt"]],
  };
  const fence = byId("yard-picket-fence");
  expect([fence.part, fence.collision?.role]).toEqual([true, "solid-obstacle"]);
  const runs = [1, 2, 3, 4, 5, 6].map((run) => extent(byId(`yard-picket-run-${run}`)));
  const [fenceX, , fenceZ] = extent(fence);
  expect(runs[0]![0][0]).toBeCloseTo(fenceX[0], 9);
  expect(runs[5]![0][1]).toBeCloseTo(fenceX[1], 9);
  for (const [k, [x, , z]] of runs.entries()) {
    if (k > 0) expect(x[0], `run ${k + 1}`).toBeCloseTo(runs[k - 1]![0][1], 9);
    expect(z, `run ${k + 1}`).toEqual([expect.closeTo(fenceZ[0], 9), expect.closeTo(fenceZ[1], 9)]);
  }
  for (const [id, [model, parts]] of Object.entries(FRAMES)) {
    const frame = byId(id);
    expect([frame.model, frame.collision, frame.part], id).toEqual([model, null, undefined]);
    expect(size(frame), id).toEqual(COURSE_MODELS[model as keyof typeof COURSE_MODELS].size);
    expect(extent(frame)[1][0], id).toBeCloseTo(0, 9);
    for (const partId of parts) {
      const part = byId(partId);
      // (What a kart drives up, as the ramp's boards and the doors, is a surface.)
      expect([part.part, part.collision?.role], partId).toEqual([true, /^yard-(ramp|doors)-/.test(partId) ? expect.stringMatching(/^(solid-obstacle|drivable-surface)$/) : "solid-obstacle"]);
      expect(outsidePlan(frame, part.transform.position), `${partId} in ${id}`).toBeLessThanOrEqual(0);
    }
  }
  // The espalier's trees face the approach (+z) and its back by turns; its
  // three tiers are undrawn parts, its end posts drawn as before; in its
  // end spans only its wires, each made off round its end post.
  expect([1, 2, 3, 4].map((tree) => byId(`yard-espalier-tree-${tree}`).transform.rotation.y)).toEqual([0, 180, 0, 180]);
  for (const tier of [1, 2, 3]) expect(byId(`yard-espalier-tier-${tier}`).part, `tier ${tier}`).toBe(true);
  for (const post of [1, 6]) expect([byId(`yard-espalier-${post}`).part, byId(`yard-espalier-${post}`).collision?.role]).toEqual([undefined, "solid-obstacle"]);
  for (const [end, post, to] of [["west", 1, 140.5], ["east", 6, 152.5]] as const) {
    const postX = byId(`yard-espalier-${post}`).transform.position.x;
    for (const tier of [1, 2, 3]) {
      const wire = byId(`yard-espalier-wire-${end}-${tier}`);
      const [x, y] = extent(wire);
      expect([wire.collision, wire.visual.material], wire.id).toEqual([null, "steel"]);
      expect(end === "west" ? x : x.slice().reverse(), wire.id).toEqual([expect.closeTo(postX + (end === "west" ? 0.07 : -0.07), 9), expect.closeTo(to, 9)]);
      expect(y[1] - y[0], wire.id).toBeCloseTo(0.006, 9);
      // On the row's center line, as the model's own wires run.
      expect(wire.transform.position.z, wire.id).toBeCloseTo(byId("yard-espalier-tree-1").transform.position.z, 9);
      expect(wire.transform.position.z, wire.id).toBeCloseTo(33.34, 9);
      const band = byId(`${wire.id}-made-off`);
      expect([band.collision, band.transform.position.x], band.id).toEqual([null, postX]);
      expect(band.transform.position.y, band.id).toBeCloseTo(wire.transform.position.y, 9);
    }
  }
  // Gone: the beds' greens, the espalier's leaf slabs, the shed's roof.
  expect(document.objects.map(({ id }) => id).filter((id) => /greens|espalier-leaves|shed-roof/.test(id) && id.startsWith("yard"))).toEqual([]);

  // The mattress is loose, upright on its old box, drawn as its model; the
  // other loose things are drawn as their models too.
  const mattress = byId("yard-5-mattress");
  expect([mattress.model, mattress.loose, mattress.collision?.role, mattress.part, mattress.transform.rotation]).toEqual([
    undefined,
    { id: "loose.mattress", version: 1 },
    "solid-obstacle",
    undefined,
    { x: 0, y: 0, z: 0 },
  ]);
  expect(size(mattress)).toEqual(COURSE_MODELS["mattress-stop"].size);
  expect(getCourseMovingModel(mattress), mattress.id).toBe("mattress-stop");
  const loose = document.objects.filter(({ id }) => /^yard-5-cushion-|^yard-5-.*pot-|^yard-4-watering-can$/.test(id));
  expect(loose.length).toBeGreaterThan(3);
  for (const thing of loose) expect(getCourseMovingModel(thing), thing.id).toBe(thing.id.includes("cushion") ? "cushion" : thing.id.includes("can") ? "watering-can" : "nursery-pot");
  // The paved yard's loose pots are each drawn as the clay pot of their own
  // size; the play yard's wagon and ball as theirs.
  const clayPots = document.objects.filter(({ id, loose }) => /^yard-3-pot-/.test(id) && loose);
  expect(clayPots.length).toBe(8);
  for (const pot of clayPots) expect(getCourseMovingModel(pot), pot.id).toBe(`clay-pot-${Math.round(size(pot).x * 100)}`);
  expect([getCourseMovingModel(byId("yard-2-toy-wagon")), getCourseMovingModel(byId("yard-2-ball"))]).toEqual(["toy-wagon", "play-ball"]);

  // Ten rags, knot toward the approach (unturned), each round the post,
  // trunk, or stake at its middle, colliding with nothing; where a kart
  // passes its foot is at least 0.22 m up.
  const rags = document.objects.filter(({ model }) => model === "rag-tie");
  expect(rags.map(({ id }) => id).sort()).toEqual(
    ["yard-1-gate-rag-1", "yard-1-gate-rag-2", "yard-espalier-rag-1", "yard-espalier-rag-2", "yard-hedge-rag-1", "yard-hedge-rag-2", "yard-ramp-rag-1", "yard-ramp-rag-2", "yard-rail-rag-1", "yard-rail-rag-2"].sort(),
  );
  // (The picket fence's posts stand within its one solid, now a part.)
  const standing = [...document.objects.filter(({ id, part, visual }) => visual.shape === "box" && !part && /post|stake|espalier-\d$/.test(id)), fence];
  for (const rag of rags) {
    expect([rag.collision, rag.transform.rotation, size(rag)], rag.id).toEqual([null, { x: 0, y: 0, z: 0 }, COURSE_MODELS["rag-tie"].size]);
    const foot = extent(rag)[1][0];
    expect(foot, rag.id).toBeGreaterThanOrEqual(0.22);
    const at = rag.transform.position;
    const round = [...standing, ...Object.values(FRAMES).flatMap(([, parts]) => parts.map(byId))].find((thing) => {
      const [x, y, z] = extent(thing);
      return x[0] - 1e-9 <= at.x && at.x <= x[1] + 1e-9 && z[0] - 1e-9 <= at.z && at.z <= z[1] + 1e-9 && y[0] <= foot && y[1] >= foot + 0.33;
    });
    expect(round?.id, rag.id).toBeDefined();
  }
  // The yards' kit and models' triangles, of the course's.
  const attached = getCourseAttachedParts(document.objects);
  const triangles = (objects: CourseObject[]) => objects.reduce((sum, object) => sum + estimateCourseObjectTriangles(object, attached.get(object.id)), 0);
  const yards = triangles(document.objects.filter(({ id }: CourseObject) => id.startsWith("yard")));
  console.log(`the back yards' kit and models: ${yards} triangles of the course's ${triangles(document.objects)} (limit ${COURSE_BUILDING_KIT_TRIANGLE_LIMIT})`);
});

test("the back yards' modelled frames and gates keep within 2 cm of their solids wherever a kart reaches, below 0.4 m", () => {
  // How far a world point lies outside a solid, on its worst axis in the
  // solid's own frame (a round solid: out from its axis, or below its foot);
  // negative inside. What stands over a solid's top, as a bed's plants, is
  // not proud of a face a kart can meet, but what hangs below one, as under
  // a table's top, is.
  const outside = (solid: CourseObject, point: { x: number; y: number; z: number }) => {
    const { position, rotation } = solid.transform;
    if (solid.visual.shape === "arc" || (solid.visual.shape === "cylinder" && (rotation.x !== 0 || rotation.z !== 0))) throw new Error(`${solid.id}: a box or an upright round`);
    // Into the solid's own frame: its turn undone (a tipped board, as the
    // ramp's planks, included).
    const q = quaternionFromEulerAngles(rotation);
    const d = { x: point.x - position.x, y: point.y - position.y, z: point.z - position.z };
    const t = { x: 2 * (-q.y * d.z + q.z * d.y), y: 2 * (-q.z * d.x + q.x * d.z), z: 2 * (-q.x * d.y + q.y * d.x) };
    const local = {
      x: d.x + q.w * t.x + (-q.y * t.z + q.z * t.y),
      y: d.y + q.w * t.y + (-q.z * t.x + q.x * t.z),
      z: d.z + q.w * t.z + (-q.x * t.y + q.y * t.x),
    };
    const { scale } = solid.visual;
    const below = -local.y - scale.y / 2;
    if (solid.visual.shape === "cylinder") return Math.max(Math.hypot(local.x, local.z) - scale.x / 2, below);
    return Math.max(Math.abs(local.x) - scale.x / 2, Math.abs(local.z) - scale.z / 2, below);
  };
  // Each frame over the solids it draws; each back gate over the run it hangs in.
  const SOLIDS: Record<string, string[]> = {
    "yard-4-bed-1-planting": ["yard-4-bed-1", "yard-4-bean-pole-1", "yard-4-bean-pole-2", "yard-4-bean-pole-3", "yard-4-bean-pole-4"],
    "yard-4-bed-2-planting": ["yard-4-bed-2"],
    "yard-4-bed-3-planting": ["yard-4-bed-3"],
    "yard-4-bed-4-planting": ["yard-4-bed-4"],
    "yard-4-garden-shed": ["yard-4-shed"],
    "yard-4-compost-bays": ["yard-4-compost-1", "yard-4-compost-2"],
    ...Object.fromEntries([1, 2, 3, 4].map((tree) => [`yard-espalier-tree-${tree}`, [`yard-espalier-${tree + 1}`]])),
    "yard-5-patio-table": ["yard-5-patio-table-top", ...[1, 2, 3, 4].map((leg) => `yard-5-patio-table-leg-${leg}`)],
    ...Object.fromEntries([1, 2, 3, 4, 5].flatMap((yard) => [`yard-${yard}-back-gate`, `yard-${yard}-back-gate-street`].map((gate) => [gate, ["yard-fence-back"]]))),
    ...Object.fromEntries([1, 4, 6, 8, 11, 14, 15].map((pot) => [`yard-3-pot-${pot}-planting`, [`yard-3-pot-${pot}`]])),
    "yard-3-birdbath-stone": ["yard-3-birdbath", "yard-3-birdbath-bowl"],
    ...Object.fromEntries([1, 2].map((tub) => [`yard-3-tub-${tub}-strawberries`, [`yard-3-tub-${tub}`]])),
    "yard-2-goal": ["yard-2-goal-post-1", "yard-2-goal-post-2", "yard-2-goal-bar"],
    "yard-2-sandbox": [...["north", "south", "west", "east"].map((side) => `yard-2-sandbox-${side}`), ...[1, 2, 3].map((tower) => `yard-2-sand-castle-${tower}`), "yard-2-sand-pail"],
    "yard-2-playhouse-model": ["yard-2-playhouse"],
    ...Object.fromEntries([1, 2, 3].map((stool) => [`yard-2-stool-${stool}-stump`, [`yard-2-stool-${stool}`]])),
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((run) => [`yard-picket-run-${run}`, ["yard-picket-fence"]])),
    "yard-kids-ramp": ["foot", "planks", "stump", "crate", "crates", "crest"].map((piece) => `yard-ramp-${piece}`),
    "yard-doors-down": ["yard-doors-down-1", "yard-doors-down-2", "yard-doors-crates"],
    "yard-1-pergola": [1, 2, 3, 4, 5, 6].map((post) => `yard-1-pergola-post-${post}`),
    "yard-1-water-butt-model": ["yard-1-water-butt"],
  };
  const worst: string[] = [];
  for (const [id, solidIds] of Object.entries(SOLIDS)) {
    const object = byId(id);
    const solids = solidIds.map(byId);
    for (const solid of solids) expect(solid.collision?.role, solid.id).toMatch(/^yard-(ramp|doors)-/.test(solid.id) ? /^(solid-obstacle|drivable-surface)$/ : /^solid-obstacle$/);
    const { meshes, standIn } = getCourseModelMesh(object.model!);
    let most = -Infinity;
    for (const { positions } of [meshes.mineral, meshes.coat, standIn]) {
      for (let i = 0; i < positions.length; i += 3) {
        const turned = rotateByEulerAngles(object.transform.rotation, { x: positions[i]!, y: positions[i + 1]!, z: positions[i + 2]! });
        const point = { x: object.transform.position.x + turned.x, y: object.transform.position.y + turned.y, z: object.transform.position.z + turned.z };
        if (point.y >= 0.4) continue;
        // The sandbox's spade lies flat on the sand, 3 cm high: a kart rolls over it.
        if (id === "yard-2-sandbox" && point.y < 0.035 && point.x > 144.19 && point.x < 144.42 && point.z > 22.95 && point.z < 23.53) continue;
        // Its seat's edge overhangs the sand from the north board, 0.2 m up,
        // as it always did: a kart's nose goes under it.
        if (id === "yard-2-sandbox" && point.y >= 0.2 - 1e-6 && point.z > 22.18 && point.z < 22.41) continue;
        most = Math.max(most, Math.min(...solids.map((solid) => outside(solid, point))));
      }
    }
    worst.push(`${id} ${(most * 100).toFixed(2)} cm`);
    // (A frame with no point below 0.4 m would pass by measuring nothing.)
    expect(most, id).toBeGreaterThan(-Infinity);
    expect.soft(most, id).toBeLessThanOrEqual(0.02 + 1e-6);
  }
  console.log(`furthest outside its solids below 0.4 m: ${worst.join(", ")}`);
});

test("the kids' tire swing hangs from the apple tree's limb, its rope's turn round the limb's underside, the tire clear of the trunk, and nothing of the blockout's swing left", () => {
  const swing = byId("yard-5-tire-swing");
  expect([swing.model, swing.collision, swing.part, swing.transform.rotation]).toEqual(["tire-swing", null, undefined, { x: 0, y: 119.9, z: 0 }]);
  const size = swing.visual.shape === "box" ? swing.visual.scale : null;
  expect(size).toEqual(COURSE_MODELS["tire-swing"].size);
  expect(COURSE_MODELS["tire-swing"].size).toEqual({ x: 0.62, y: 1.62, z: 0.3 });
  const foot = swing.transform.position.y - size!.y / 2;
  // Turned, the model's limb lies along the tree's.
  const limb = rotateByEulerAngles(swing.transform.rotation, { x: 0.361, y: 0.798, z: 0.482 });
  expect([limb.x, limb.y, limb.z].map((v) => +v.toFixed(2))).toEqual([0.24, 0.8, -0.55]);
  // The coils' axis crosses the box's middle line 1.556 m over the foot:
  // on the limb's axis, 8.5 cm up it from the side branch's root.
  // buildParkAppleTree hands back only its meshes, not its skeleton, so the
  // limb's direction (0.238, 0.798, -0.553) and its side branch's root are
  // pinned here: both were taken from a step-by-step copy of that
  // generator's limbs for this tree's seed, turned by its yaw (23°) and
  // placed at its foot, which matches the drawn bark within 3 cm. If the
  // tree's generator, seed, or place changes, take them again.
  const root ={ x: 145.361, y: 1.956, z: 41.702 };
  const coils = { x: swing.transform.position.x, y: foot + 1.556, z: swing.transform.position.z };
  const up = Math.hypot(0.238, 0.798, 0.553);
  expect([(coils.x - root.x) / 0.238, (coils.y - root.y) / 0.798, (coils.z - root.z) / -0.553].map((v) => +(v * up).toFixed(3))).toEqual([0.085, 0.085, 0.085]);
  // The tire's middle stands 0.95 m from the trunk's foot.
  const tree = byId("yard-5-apple-tree").transform.position;
  expect(Math.hypot(swing.transform.position.x - tree.x, swing.transform.position.z - tree.z)).toBeGreaterThan(0.9);
  expect(document.objects.filter(({ id }) => id.startsWith("yard-5-tire-swing")).map(({ id }) => id)).toEqual(["yard-5-tire-swing"]);
});


test("the pavers' worn line runs down the end-yard path's middle, its whole length, and no other course has one", () => {
  const wear = getCourseBrickWear(document)!;
  expect(wear).toMatchObject({ across: 11, alongZ: false });
  expect(wear.from).toBeCloseTo(141.6, 6);
  expect(wear.to).toBeCloseTo(151.1, 6);
  for (const [id, other] of Object.entries(BUNDLED_COURSE_DOCUMENTS)) {
    if (id !== "longeron-crossing") expect(getCourseBrickWear(other), id).toBeNull();
  }
  // A path turned along z wears along z; one turned off the axes, or too
  // short for its width, does not wear.
  const path = document.objects.find((object) => object.id === "yard-1-ground-1")!;
  const turned = (scale: { x: number; y: number; z: number }, y = 0) => ({
    ...document,
    objects: [{ ...path, transform: { ...path.transform, rotation: { x: 0, y, z: 0 } }, visual: { ...path.visual!, scale } }],
  });
  expect(getCourseBrickWear(turned({ x: 1, y: 0.5, z: 6 }))).toEqual({ across: 146.35, alongZ: true, from: 8, to: 14 });
  expect(getCourseBrickWear(turned({ x: 9.5, y: 0.5, z: 1 }, 10))).toBeNull();
  expect(getCourseBrickWear(turned({ x: 2.5, y: 0.5, z: 1 }))).toBeNull();
});

import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { getCourseDoorFrame } from "../src/game/course/course-doors";
import { planHouseRow } from "../src/game/course/course-building-kit-geometry";
import { buildHall, planHall } from "../src/game/course/course-building-kit-pieces";
import {
  COURSE_BUILDING_KIT_TRIANGLE_LIMIT,
  estimateCourseObjectTriangles,
  LONGERON_CROSSING_DOCUMENT,
  rotateByEulerAngles,
  serializeCourseDocument,
} from "../src/game/course/course-document";
import { getCourseLooseBodies } from "../src/game/course/course-loose-objects";
import { getCourseModelMesh, loadCourseModelMeshes } from "../src/game/course/course-model-meshes";
import { drawsCourseFlags, drawsCourseGroundTopOnly, drawsCourseTopFaceOnly } from "../src/game/course/course-visual-policy";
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

test("lets 53 things come loose, each one body however many parts it has", () => {
  const bodies = getCourseLooseBodies(document);
  expect(bodies).toHaveLength(53);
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
/** A part's corners in its frame's box, centred on x and z, from the ground on y. */
const local = (frame: CourseObject, part: CourseObject) => {
  if (part.visual.shape !== "box" || frame.visual.shape !== "box") throw new Error("box");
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
  // Two benches in the playground and eleven in the hall.
  expect(frames.map(({ model }: CourseObject) => model).sort()).toEqual([...Array(13).fill("bench"), "climbing-frame", "seesaw", "swing-set"]);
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

test("the square's crates are lugs end to end over their solids, never two alike side by side, and its seat a model over its post", () => {
  const arc = Array.from({ length: 30 }, (_, k) => `square-arc-${k + 1}`);
  const lugsOf = (id: string) => document.objects.filter((object: CourseObject) => object.id.startsWith(`${id}-lug-`));
  // From the hall's north aisle round the arc and back east, and the gap's row.
  const runs = [["square-crates-in", ...arc, "square-crates-out"], ["square-crates-gap"]];
  const counts: Record<string, number> = { "square-crates-in": 7, "square-crates-out": 8, "square-crates-gap": 4 };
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
  expect(lugs).toHaveLength(49);
  expect(document.objects.filter(({ model }: CourseObject) => model?.startsWith("lug-"))).toHaveLength(49);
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
  const triangles = (objects: CourseObject[]) =>
    objects.reduce((sum, object) => sum + estimateCourseObjectTriangles(object), 0);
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

test("the roofs' scaffold and kicker stand over their solid parts, the carpet collides with nothing, and the fittings stand on the roofs clear of the lane", () => {
  const foot = (object: CourseObject) => (object.visual.shape === "box" ? object.transform.position.y - object.visual.scale.y / 2 : NaN);
  // The scaffold ramp draws all of the ramp, its planks, toe board, outer uprights, and packing its parts: no box of it is drawn.
  const ramp = document.objects.filter(({ id }: CourseObject) => /^roofs-(ramp|scaffold)-/.test(id));
  const kicker = ["roofs-kicker", "roofs-kicker-apple-crates", "roofs-kicker-baulk"].map(byId);
  expect(ramp).toHaveLength(17);
  for (const [model, parts] of [["scaffold-ramp", ramp], ["door-kicker", kicker]] as const) {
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
  const triangles = (objects: CourseObject[]) => objects.reduce((sum, object) => sum + estimateCourseObjectTriangles(object), 0);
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

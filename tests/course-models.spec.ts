// The modelled objects: their mesh files, and where Longeron Crossing places them.
import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { joinCourseBatchGroup } from "../src/game/course/course-batch-groups";
import { growCourseKitGeometry } from "../src/game/course/course-building-kit";
import { KIT_INDOORS } from "../src/game/course/course-building-kit";
import {
  type CourseObject,
  FALLS_VIEW_PARK_DOCUMENT,
  LONGERON_CROSSING_DOCUMENT,
  rotateByEulerAngles,
} from "../src/game/course/course-document";
import {
  drawsCourseIndoorModels,
  getCourseModelMesh,
  loadBackRoadModelMeshes,
  loadCourseModelMeshes,
  loadRiverRoadModelMeshes,
} from "../src/game/course/course-model-meshes";
import { COURSE_MODELS, MARKET_STALL_GOODS, type CourseModel } from "../src/game/course/course-models";
import {
  COURSE_MOVING_MODELS,
  getCourseAttachedParts,
  getCourseMovingBounds,
  getCourseMovingModel,
  getCourseMovingModelPlacement,
  getCourseMovingModels,
  isCourseMovingModelMirrored,
  mirrorCourseModelMesh,
  offsetCourseModelMesh,
} from "../src/game/course/course-moving-models";
import { getCourseLooseSound, getCourseLooseType } from "../src/game/course/course-loose-types";
import { isVillageLantern } from "../src/game/course/course-village-lamps";

const NAMES = Object.keys(COURSE_MODELS) as CourseModel[];
// The four kinds of footwear, each a left (its model) and a right foot.
const FOOTWEAR = ["shoe", "boot", "clog", "walking-boot"] as const;
// Each model's file as Blender wrote it, read apart from the game's own list of them.
const FILES = Object.fromEntries(
  NAMES.map((name) => [name, JSON.parse(readFileSync(`src/game/course/model-meshes/${name}.json`, "utf8"))]),
) as Record<
  CourseModel,
  { model: string; pieces: Record<string, { indices: number[]; positions: number[] }>; size: number[]; triangles: number }
>;
// One object of a model, alone in a course, tilted on every axis.
const POSITION = { x: 12, y: 3, z: -7 };
const ROTATION = { x: 30, y: 45, z: 10 };
const grow = (name: CourseModel, id: string = name) => {
  // Display crates live inside a stall, so use one placed object as the fixture for every mesh.
  const object = LONGERON_CROSSING_DOCUMENT.objects.find(({ model }) => model === "apple-crate")!;
  const placed = { ...object, id, model: name, transform: { position: POSITION, rotation: ROTATION } };
  return growCourseKitGeometry({ ...LONGERON_CROSSING_DOCUMENT, objects: [placed] }, Infinity)!;
};

// Every model's file: the courses', and those the two roads load apart.
test.beforeAll(() => Promise.all([loadCourseModelMeshes(), loadBackRoadModelMeshes(), loadRiverRoadModelMeshes()]));

test("each model's box and triangles match its mesh file", () => {
  for (const name of NAMES) {
    const file = FILES[name];
    const { size, triangles } = COURSE_MODELS[name];
    expect(file.model, name).toBe(name);
    expect(file.size, name).toEqual([size.x, size.y, size.z]);
    const pieces = Object.values(file.pieces) as Array<{ indices: number[] }>;
    expect(pieces.reduce((sum, piece) => sum + piece.indices.length / 3, 0), name).toBe(file.triangles);
    expect(file.triangles, name).toBe(triangles);
  }
});

test("each mesh keeps inside its box, its triangles facing the way their normals do", () => {
  // Every model's every piece is counted before anything is asserted, so
  // one bad mesh never hides another behind it.
  const bad: string[] = [];
  for (const name of NAMES) {
    const { meshes, standIn } = getCourseModelMesh(name);
    const { size } = COURSE_MODELS[name];
    const half = [size.x / 2, size.y / 2, size.z / 2];
    for (const [piece, { positions, normals, indices }] of [["mineral", meshes.mineral], ["coat", meshes.coat], ["stand-in", standIn]] as const) {
      const outside = positions.filter((value, i) => Math.abs(value) > half[i % 3]! + 1e-9).length;
      // A back face is culled, in the race and in the shadow pass. A
      // triangle with no area (its face's normal zero) counts as turned.
      let turned = 0;
      for (let t = 0; t < indices.length; t += 3) {
        const corners = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
        const [a, b, c] = corners.map((i) => [positions[3 * i]!, positions[3 * i + 1]!, positions[3 * i + 2]!]);
        const [u, v] = [[0, 1, 2].map((k) => b![k]! - a![k]!), [0, 1, 2].map((k) => c![k]! - a![k]!)];
        const face = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
        const along = corners.reduce((sum, i) => sum + face[0]! * normals[3 * i]! + face[1]! * normals[3 * i + 1]! + face[2]! * normals[3 * i + 2]!, 0);
        if (!(along > 0)) turned += 1;
      }
      if (outside > 0 || turned > 0) bad.push(`${name} ${piece}: ${outside} coordinates outside, ${turned} triangles turned`);
    }
  }
  expect(bad).toEqual([]);
});

test("a stall's sack keeps to its place beneath the counter however it is turned", () => {
  // A stall turns each sack any amount about upright (buildMarketStall).
  for (const name of ["sack-tied", "sack-apples", "sack-grain"] as const) {
    const pieces = FILES[name].pieces as Record<string, { positions: number[] } | undefined>;
    let reach = 0;
    for (const piece of Object.values(pieces)) {
      if (!piece) continue;
      for (let i = 0; i < piece.positions.length; i += 3) {
        reach = Math.max(reach, Math.hypot(piece.positions[i]!, piece.positions[i + 2]!) / 10_000);
      }
    }
    expect(reach, name).toBeGreaterThan(0.15);
    expect(reach, name).toBeLessThanOrEqual(MARKET_STALL_GOODS.sack / 2);
  }
});

test("a placed object's mesh is its model's, turned and moved as its box is", () => {
  for (const name of NAMES) {
    const source = getCourseModelMesh(name);
    const kit = grow(name);
    expect(kit.blocks, name).toHaveLength(1);
    const drawn = kit.blocks[0]!.meshes;
    let worst = 0;
    for (const [local, world] of [
      [source.meshes.mineral, drawn.mineral],
      [source.meshes.coat, drawn.coat],
      [source.standIn, kit.standIn],
    ] as const) {
      // A lantern's coat ends with the four panes of glass the game draws in it (course-village-lamps.ts).
      const glass = isVillageLantern(name) && local === source.meshes.coat ? 4 * 4 * 3 : 0;
      expect(world.positions.length, name).toBe(local.positions.length + glass);
      for (let i = 0; i < local.positions.length; i += 3) {
        const at = (values: ArrayLike<number>) => ({ x: values[i]!, y: values[i + 1]!, z: values[i + 2]! });
        const [p, n] = [rotateByEulerAngles(ROTATION, at(local.positions)), rotateByEulerAngles(ROTATION, at(local.normals))];
        const [wp, wn] = [at(world.positions), at(world.normals)];
        for (const axis of ["x", "y", "z"] as const) {
          worst = Math.max(worst, Math.abs(wp[axis] - POSITION[axis] - p[axis]), Math.abs(wn[axis] - n[axis]));
        }
      }
    }
    expect(worst, name).toBeLessThan(1e-4);
  }
});

test("each placed object adds its own seed to its mineral finish's code, and to nothing else", () => {
  // The basket has both finishes.
  const source = getCourseModelMesh("apple-basket").meshes;
  const before = structuredClone(source);
  const [one, other] = ["one", "other"].map((id) => grow("apple-basket", id).blocks[0]!.meshes);
  const seeds = (uvs1: ArrayLike<number>) =>
    new Set(Array.from(source.mineral.uvs1, (value, i) => (i % 2 === 0 ? uvs1[i]! - value : 0)).filter((_, i) => i % 2 === 0));
  const [seed] = seeds(one!.mineral.uvs1);
  expect(seeds(one!.mineral.uvs1).size).toBe(1);
  expect(seed).toBeGreaterThan(0);
  expect(seed).toBeLessThan(1);
  expect(seeds(other!.mineral.uvs1)).not.toEqual(seeds(one!.mineral.uvs1));
  expect(source.coat.uvs1.length).toBeGreaterThan(0);
  expect(Array.from(one!.coat.uvs1)).toEqual(Array.from(source.coat.uvs1));
  // The model's own mesh is never changed.
  expect(source).toEqual(before);
});

test("a door hung on its left is drawn as its model's mirror image, still facing outward", () => {
  const gates = LONGERON_CROSSING_DOCUMENT.objects.filter(({ door }) => door?.type.id === "door.wicket-gate");
  // The model is hung on its right: the hall's north gate is hung on its left.
  expect(gates.map(({ door, id }) => [id, door!.hinge, isCourseMovingModelMirrored({ door })])).toEqual([
    ["hall-wicket-north", "left", true],
    ["hall-wicket-south", "right", false],
  ]);
  expect(isCourseMovingModelMirrored({ door: undefined })).toBe(false);
  const { coat } = getCourseModelMesh("wicket-gate").meshes;
  const before = structuredClone(coat);
  const mirrored = mirrorCourseModelMesh(coat);
  expect(coat).toEqual(before);
  expect(mirrored.positions.map((value, index) => (index % 3 === 0 ? -value : value))).toEqual(coat.positions);
  expect(mirrored.colors).toEqual(coat.colors);
  // Every triangle still winds the way its corners' normals point.
  const at = (values: number[], index: number) => [values[3 * index]!, values[3 * index + 1]!, values[3 * index + 2]!] as const;
  for (const mesh of [coat, mirrored]) {
    for (let index = 0; index < mesh.indices.length; index += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => at(mesh.positions, mesh.indices[index + corner]!));
      const [u, v] = [b!, c!].map((point) => point.map((value, axis) => value - a![axis]!));
      const face = [u![1]! * v![2]! - u![2]! * v![1]!, u![2]! * v![0]! - u![0]! * v![2]!, u![0]! * v![1]! - u![1]! * v![0]!];
      const normal = at(mesh.normals, mesh.indices[index]!);
      expect(face[0]! * normal[0] + face[1]! * normal[1] + face[2]! * normal[2], `triangle ${index / 3}`).toBeGreaterThan(0);
    }
  }
});
test("each kind of footwear's right foot builds and sounds as its left, and is drawn as its model's mirror image", () => {
  for (const kind of FOOTWEAR) {
    const left = { id: `loose.${kind}`, version: 1 };
    const right = { id: `loose.${kind}-right`, version: 1 };
    expect(getCourseLooseType(right), kind).toEqual(getCourseLooseType(left));
    expect(getCourseLooseType(left), kind).not.toBeNull();
    expect(getCourseLooseSound(right.id), kind).toEqual(getCourseLooseSound(left.id));
    expect(getCourseLooseSound(left.id)?.material, kind).toBe(kind === "clog" ? "wood" : "soft");
    expect(isCourseMovingModelMirrored({ door: undefined, loose: left }), kind).toBe(false);
    expect(isCourseMovingModelMirrored({ door: undefined, loose: right }), kind).toBe(true);
  }
  // A walking boot is a little heavier than a sneaker.
  const mass = (kind: string) => getCourseLooseType({ id: `loose.${kind}`, version: 1 })!.mass;
  expect(mass("walking-boot")).toBeGreaterThan(mass("shoe"));
  expect(mass("walking-boot")).toBeLessThan(mass("boot"));
  // A right foot is drawn as its left's model, as a door leaf is.
  for (const kind of FOOTWEAR) {
    expect(COURSE_MOVING_MODELS[`loose.${kind}`], kind).toBe(kind);
    expect(COURSE_MOVING_MODELS[`loose.${kind}-right`], kind).toBe(kind);
  }
  expect(isCourseMovingModelMirrored({ door: undefined, loose: { id: "loose.cup", version: 1 } })).toBe(false);
});


test("Longeron Crossing has every loose and door type drawn as a model, each a box (or a round thing's cylinder) of its model's size", () => {
  const attached = getCourseAttachedParts(LONGERON_CROSSING_DOCUMENT.objects);
  for (const [id, listed] of Object.entries(COURSE_MOVING_MODELS)) {
    const things = LONGERON_CROSSING_DOCUMENT.objects.filter(({ door, loose }) => (loose ?? door?.type)?.id === id);
    expect(things.length, id).toBeGreaterThan(0);
    // A type of several sizes has a thing of each.
    const models: readonly CourseModel[] = typeof listed === "string" ? [listed] : listed;
    const drawn = new Set<CourseModel | null>();
    for (const thing of things) {
      // A chair with its back and legs, the rest alone.
      const parts = attached.get(thing.id) ?? [];
      const model = getCourseMovingModel(thing, parts);
      drawn.add(model);
      expect(models, thing.id).toContain(model);
      // Of another size it is drawn as its box; outdoors or indoors, as its
      // model still, in the coat or its indoor copy.
      const wider = structuredClone(thing);
      if (wider.visual.shape === "box") wider.visual.scale.x += parts.length ? 0.5 : 0.002;
      // A ball is a round sphere: one wider along x is not.
      if (wider.visual.shape === "sphere") wider.visual.scale.x += 0.002;
      // A round one stays round.
      if (wider.visual.shape === "cylinder") {
        wider.visual.scale.x += 0.002;
        wider.visual.scale.z += 0.002;
      }
      expect(getCourseMovingModel(wider, parts), thing.id).toBeNull();
      expect(getCourseMovingModel({ ...thing, indoors: true } as CourseObject, parts), thing.id).toBe(model);
      expect(getCourseMovingModel({ ...thing, indoors: undefined } as CourseObject, parts), thing.id).toBe(model);
    }
    expect([...drawn].sort(), id).toEqual([...models].sort());
    // It is drawn in the coat alone.
    for (const model of models) expect(getCourseModelMesh(model).meshes.mineral.indices, model).toEqual([]);
  }
});

// A loose cup of crafted boxes: its own box, and what may be attached to it.
const cupThing = (scale: { x: number; y: number; z: number }, rotation = { x: 0, y: 30, z: 0 }) => {
  const cup = LONGERON_CROSSING_DOCUMENT.objects.find(({ loose }) => loose?.id === "loose.cup")!;
  return {
    ...structuredClone(cup),
    id: "crafted-cup",
    indoors: true as const,
    transform: { position: { x: 4, y: 1, z: -2 }, rotation },
    visual: { ...cup.visual, scale } as CourseObject["visual"],
  };
};
/** A box attached to a thing, at a point in its frame, turned with it. */
const attach = (thing: ReturnType<typeof cupThing>, id: string, at: { x: number; y: number; z: number }, scale: { x: number; y: number; z: number }) => {
  const offset = rotateByEulerAngles(thing.transform.rotation, at);
  const { position } = thing.transform;
  return {
    ...structuredClone(thing),
    attachedTo: thing.id,
    id,
    loose: undefined,
    transform: { position: { x: position.x + offset.x, y: position.y + offset.y, z: position.z + offset.z }, rotation: thing.transform.rotation },
    visual: { ...thing.visual, scale } as CourseObject["visual"],
  } as CourseObject;
};

test("a loose thing indoors is drawn as its model, and one with nothing attached exactly as before", () => {
  const { size } = COURSE_MODELS["crock-cup"];
  const cup = cupThing({ ...size });
  expect(getCourseMovingModelPlacement(cup)).toEqual({ model: "crock-cup", center: { x: 0, y: 0, z: 0 } });
  expect(getCourseMovingModelPlacement({ ...cup, indoors: undefined })).toEqual({ model: "crock-cup", center: { x: 0, y: 0, z: 0 } });
  // Within a millimeter of its model's size, and no further.
  expect(getCourseMovingModel(cupThing({ ...size, x: size.x + 0.0009 }))).toBe("crock-cup");
  expect(getCourseMovingModel(cupThing({ ...size, x: size.x + 0.0011 }))).toBeNull();
  // Its mesh is the model's own, unmoved.
  const coat = getCourseModelMesh("crock-cup").meshes.coat;
  expect(offsetCourseModelMesh(coat, { x: 0, y: 0, z: 0 })).toBe(coat);
});

test("a loose type of several sizes draws each thing as the model of its own size, and one between sizes as its box", () => {
  const pot = LONGERON_CROSSING_DOCUMENT.objects.find(({ loose }) => loose?.id === "loose.clay-pot-small")!;
  const sized = (model: CourseModel, grow = 0) => {
    const { size } = COURSE_MODELS[model];
    return { ...structuredClone(pot), visual: { ...pot.visual, scale: { x: size.x + grow, y: size.y, z: size.z + grow } } } as CourseObject;
  };
  // Both small pots under the one type, each by its own size.
  expect(getCourseMovingModel(sized("clay-pot-28"))).toBe("clay-pot-28");
  expect(getCourseMovingModel(sized("clay-pot-30"))).toBe("clay-pot-30");
  // A pot between the two is neither.
  expect(getCourseMovingModel(sized("clay-pot-28", 0.01))).toBeNull();
  // Nor is a size listed under another type.
  expect(getCourseMovingModel(sized("clay-pot-32"))).toBeNull();
});

test("a round loose thing, an upright cylinder with nothing attached, is drawn as its model when its bounds are the model's", () => {
  const { size } = COURSE_MODELS["crock-bowl"];
  const bowl = LONGERON_CROSSING_DOCUMENT.objects.find(({ loose }) => loose?.id === "loose.bowl")!;
  // Colliding as the upright cylinder it is, as the yard's watering can does.
  const can = LONGERON_CROSSING_DOCUMENT.objects.find(({ id }) => id === "yard-4-watering-can")!;
  expect(can.collision).toMatchObject({ shape: "cylinder", axis: 1 });
  const round = (scale: { x: number; y: number; z: number }) =>
    ({
      ...structuredClone(bowl),
      id: "crafted-bowl",
      collision: { ...structuredClone(can.collision!), height: scale.y, radius: scale.x / 2 },
      visual: { material: bowl.visual.material, scale, shape: "cylinder" },
    }) as CourseObject;
  expect(getCourseMovingModelPlacement(round({ ...size }))).toEqual({ model: "crock-bowl", center: { x: 0, y: 0, z: 0 } });
  // Within a millimeter of its model's size, and no further.
  expect(getCourseMovingModel(round({ ...size, y: size.y + 0.0009 }))).toBe("crock-bowl");
  expect(getCourseMovingModel(round({ ...size, y: size.y + 0.0011 }))).toBeNull();
  // Out of round, or with a part attached, it is drawn as its cylinder.
  expect(getCourseMovingModel(round({ ...size, x: size.x + 0.0005 }))).toBeNull();
  const thing = round({ ...size });
  expect(getCourseMovingModel(thing, [{ transform: thing.transform, visual: { ...thing.visual, shape: "box" } as CourseObject["visual"] }])).toBeNull();
  // Nor is a sphere that is not round (only a ball is drawn as a sphere's model).
  expect(getCourseMovingModel({ ...thing, visual: { ...thing.visual, shape: "sphere" } as CourseObject["visual"] })).toBeNull();
  // Turned about y it still stands upright; tipped on x or z, it lies on its
  // side, and is drawn as its cylinder.
  const turned = (rotation: { x: number; y: number; z: number }) => ({ ...thing, transform: { ...thing.transform, rotation } }) as CourseObject;
  expect(getCourseMovingModel(turned({ x: 0, y: 75, z: 0 }))).toBe("crock-bowl");
  expect(getCourseMovingModel(turned({ x: 90, y: 0, z: 0 }))).toBeNull();
  expect(getCourseMovingModel(turned({ x: 0, y: 0, z: 90 }))).toBeNull();
  expect(getCourseMovingModel(turned({ x: 0, y: 30, z: 4 }))).toBeNull();
  // Its collider an upright cylinder too, or none: not along x or z, nor
  // turned by its offset, nor a box.
  const colliding = (collision: CourseObject["collision"]) => ({ ...thing, collision }) as CourseObject;
  const cylinder = thing.collision as Extract<CourseObject["collision"], { shape: "cylinder" }>;
  expect(getCourseMovingModel(colliding(null))).toBe("crock-bowl");
  for (const axis of [0, 2] as const) expect(getCourseMovingModel(colliding({ ...cylinder, axis })), `axis ${axis}`).toBeNull();
  for (const rotation of [{ x: 90, y: 0, z: 0 }, { x: 0, y: 0, z: 90 }, { x: 0, y: 45, z: 0 }]) {
    expect(getCourseMovingModel(colliding({ ...cylinder, offset: { ...cylinder.offset, rotation } })), JSON.stringify(rotation)).toBeNull();
  }
  expect(getCourseMovingModel(colliding(bowl.collision))).toBeNull();
  expect(bowl.collision?.shape).toBe("box");
});

test("a loose thing with parts attached is matched as their bounds together, its model drawn at their middle and the parts not drawn", () => {
  const { size } = COURSE_MODELS["crock-cup"];
  // A cup's body below and its rim above, the rim attached: together the cup's box, their middle 2 cm above the body's.
  const body = cupThing({ x: size.x, y: 0.05, z: size.z }, { x: 0, y: 75, z: 0 });
  const rim = attach(body, "crafted-cup-rim", { x: 0, y: 0.045, z: 0 }, { x: size.x, y: 0.04, z: size.z });
  const placement = getCourseMovingModelPlacement(body, [rim])!;
  expect(placement.model).toBe("crock-cup");
  expect(placement.center.x).toBeCloseTo(0, 9);
  expect(placement.center.y).toBeCloseTo(0.02, 9);
  expect(placement.center.z).toBeCloseTo(0, 9);
  // The body alone is not the cup's size; nor with a rim that reaches too far.
  expect(getCourseMovingModel(body)).toBeNull();
  const tall = attach(body, "crafted-cup-rim", { x: 0, y: 0.047, z: 0 }, { x: size.x, y: 0.04, z: size.z });
  expect(getCourseMovingModel(body, [tall])).toBeNull();
  // Across a course: the thing is drawn as its model, the rim by it.
  const { drawnByModel, placements } = getCourseMovingModels([body as CourseObject, rim]);
  expect(placements.get(body.id)?.model).toBe("crock-cup");
  expect([...drawnByModel]).toEqual([rim.id]);
  // Its mesh moved to that middle, in the thing's frame.
  const coat = getCourseModelMesh("crock-cup").meshes.coat;
  const moved = offsetCourseModelMesh(coat, placement.center);
  expect(moved.positions[1]! - coat.positions[1]!).toBeCloseTo(0.02, 9);
  expect(moved.positions[0]! - coat.positions[0]!).toBeCloseTo(0, 9);
  expect(coat.positions).toEqual(getCourseModelMesh("crock-cup").meshes.coat.positions);
});

test("Longeron Crossing's kitchen chairs are each 0.45 × 0.9 × 0.45 m with their backs and legs, drawn as the chair's model", () => {
  const attached = getCourseAttachedParts(LONGERON_CROSSING_DOCUMENT.objects);
  const chairs = LONGERON_CROSSING_DOCUMENT.objects.filter(({ loose }) => loose?.id === "loose.chair");
  expect(chairs.map(({ id }) => id)).toEqual(["house-chair-1-seat", "house-chair-2-seat", "house-chair-3-seat", "house-chair-4-seat"]);
  for (const seat of chairs) {
    const parts = attached.get(seat.id)!;
    expect(parts.length, seat.id).toBe(5);
    const { low, high } = getCourseMovingBounds(seat, parts)!;
    // To the seed's rounding of positions, a micrometer or so.
    expect(high.x - low.x, seat.id).toBeCloseTo(0.45, 5);
    expect(high.y - low.y, seat.id).toBeCloseTo(0.9, 5);
    expect(high.z - low.z, seat.id).toBeCloseTo(0.45, 5);
    // Its middle 5 cm above its seat's.
    expect((low.y + high.y) / 2, seat.id).toBeCloseTo(0.05, 5);
    // Drawn as the kitchen chair, which faces -z with its back at +z, as
    // the chair's own back stands (its back's middle 0.175 m toward +z).
    expect(getCourseMovingModel(seat, parts), seat.id).toBe("kitchen-chair");
    const back = parts.find(({ id }) => id === `${seat.id.replace(/-seat$/, "")}-back`)!;
    // Each chair turns about Y alone.
    expect([seat.transform.rotation.x, seat.transform.rotation.z], seat.id).toEqual([0, 0]);
    const offset = rotateByEulerAngles({ x: 0, y: -seat.transform.rotation.y, z: 0 }, {
      x: back.transform.position.x - seat.transform.position.x,
      y: back.transform.position.y - seat.transform.position.y,
      z: back.transform.position.z - seat.transform.position.z,
    });
    expect(offset.x, seat.id).toBeCloseTo(0, 5);
    expect(offset.z, seat.id).toBeCloseTo(0.175, 5);
  }
});

test("only a course with a model indoors draws one apart in the room's light, casting no sun shadow", () => {
  expect(drawsCourseIndoorModels(LONGERON_CROSSING_DOCUMENT)).toBe(true);
  expect(drawsCourseIndoorModels(FALLS_VIEW_PARK_DOCUMENT)).toBe(false);
  const outdoors = structuredClone(LONGERON_CROSSING_DOCUMENT);
  for (const object of outdoors.objects) if (object.model || object.loose || object.attachedTo) delete object.indoors;
  expect(drawsCourseIndoorModels(outdoors)).toBe(false);
  // A loose thing indoors drawn as its model counts too.
  const cup = cupThing({ ...COURSE_MODELS["crock-cup"].size });
  expect(drawsCourseIndoorModels({ ...outdoors, objects: [...outdoors.objects, cup] })).toBe(true);
  // Longeron's models indoors (the rooms' furniture and the laid table) draw in one block of their own.
  const kit = growCourseKitGeometry(LONGERON_CROSSING_DOCUMENT, Infinity)!;
  const indoorBlocks = kit.blocks.filter(({ key }) => key.endsWith(KIT_INDOORS));
  expect(indoorBlocks).toHaveLength(1);
  const indoorModels = LONGERON_CROSSING_DOCUMENT.objects.filter(({ model, indoors }) => model && indoors);
  expect(indoorModels.length).toBeGreaterThan(0);
  for (const piece of ["coat", "mineral"] as const) {
    const triangles = indoorModels.reduce((sum, { model }) => sum + getCourseModelMesh(model!).meshes[piece].indices.length / 3, 0);
    expect(indoorBlocks[0]!.meshes[piece].indices.length / 3, piece).toBe(triangles);
  }
  // Their shadow stand-ins are left out; outdoors, they would be in.
  const outdoorKit = growCourseKitGeometry(outdoors, Infinity)!;
  const standIns = indoorModels.reduce((sum, { model }) => sum + getCourseModelMesh(model!).standIn.indices.length, 0);
  expect(outdoorKit.blocks.filter(({ key }) => key.endsWith(KIT_INDOORS))).toEqual([]);
  expect(outdoorKit.standIn.indices.length - kit.standIn.indices.length).toBe(standIns);
});

test("Falls View Park is unchanged by the house's furniture: its seed the same bytes, and none of its loose things newly drawn as a model", async () => {
  const { createHash } = await import("node:crypto");
  const seed = readFileSync("src/game/course/falls-view-park.v16.json");
  expect(createHash("sha256").update(seed).digest("hex")).toBe("5a17c07e8ef4cf76d6d8d98d971aafdb7e1bba9ae10e3d75016f7b4ff8d643ec");
  const furniture = new Set(["kitchen-chair", "shoe", "boot", "toy-box"]);
  const { placements } = getCourseMovingModels(FALLS_VIEW_PARK_DOCUMENT.objects);
  expect([...placements.values()].filter(({ model }) => furniture.has(model))).toEqual([]);
  expect(FALLS_VIEW_PARK_DOCUMENT.objects.filter(({ loose }) => loose?.id === "loose.chair" || loose?.id === "loose.toy-box" || FOOTWEAR.some((kind) => loose?.id.startsWith(`loose.${kind}`)))).toEqual([]);
});

test("a loose thing's batch takes only its shown visuals: a chair drawn as its model leaves its back's and legs' boxes out", () => {
  // As the race builds it (build-rough-course.ts), the seat draws the model
  // and its attached back and legs are hidden; the batcher would draw a
  // hidden visual it was given, so none may be.
  const attached = getCourseAttachedParts(LONGERON_CROSSING_DOCUMENT.objects);
  const { drawnByModel, placements } = getCourseMovingModels(LONGERON_CROSSING_DOCUMENT.objects);
  for (const seat of LONGERON_CROSSING_DOCUMENT.objects.filter(({ loose }) => loose?.id === "loose.chair")) {
    expect(placements.get(seat.id)?.model, seat.id).toBe("kitchen-chair");
    const members = [seat, ...attached.get(seat.id)!];
    const nodes = members.map(({ id }) => ({ id, render: { enabled: !drawnByModel.has(id), batchGroupId: -1 } }));
    const root = { forEach: (visit: (node: unknown) => void) => [{ render: null }, ...nodes].forEach(visit) };
    joinCourseBatchGroup(root, 7);
    expect(nodes.filter(({ render }) => render.batchGroupId === 7).map(({ id }) => id), seat.id).toEqual([seat.id]);
  }
  // A model component is treated the same.
  const hidden = { model: { enabled: false, batchGroupId: -1 } };
  joinCourseBatchGroup({ forEach: (visit) => visit(hidden) }, 3);
  expect(hidden.model.batchGroupId).toBe(-1);
});

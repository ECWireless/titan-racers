// The modelled objects: their mesh files, and where Longeron Crossing places them.
import { expect, test } from "@playwright/test";

import { growCourseKitGeometry } from "../src/game/course/course-building-kit";
import { LONGERON_CROSSING_DOCUMENT, rotateByEulerAngles } from "../src/game/course/course-document";
import { getCourseModelMesh } from "../src/game/course/course-model-meshes";
import { COURSE_MODELS, MARKET_STALL_GOODS, type CourseModel } from "../src/game/course/course-models";
import {
  COURSE_MOVING_MODELS,
  getCourseMovingModel,
  isCourseMovingModelMirrored,
  mirrorCourseModelMesh,
} from "../src/game/course/course-moving-models";
import appleBasket from "../src/game/course/model-meshes/apple-basket.json";
import appleCrate from "../src/game/course/model-meshes/apple-crate.json";
import backGate from "../src/game/course/model-meshes/back-gate.json";
import bench from "../src/game/course/model-meshes/bench.json";
import climbingFrame from "../src/game/course/model-meshes/climbing-frame.json";
import crateBottles from "../src/game/course/model-meshes/crate-bottles.json";
import crateEmpty from "../src/game/course/model-meshes/crate-empty.json";
import crateGreenApples from "../src/game/course/model-meshes/crate-green-apples.json";
import crateJars from "../src/game/course/model-meshes/crate-jars.json";
import cratePears from "../src/game/course/model-meshes/crate-pears.json";
import crateRedApples from "../src/game/course/model-meshes/crate-red-apples.json";
import gamesShed from "../src/game/course/model-meshes/games-shed.json";
import ladder from "../src/game/course/model-meshes/ladder.json";
import marketCross from "../src/game/course/model-meshes/market-cross.json";
import phone from "../src/game/course/model-meshes/phone.json";
import sack from "../src/game/course/model-meshes/sack.json";
import sackApples from "../src/game/course/model-meshes/sack-apples.json";
import sackGrain from "../src/game/course/model-meshes/sack-grain.json";
import sackTied from "../src/game/course/model-meshes/sack-tied.json";
import seesaw from "../src/game/course/model-meshes/seesaw.json";
import sortingCrates from "../src/game/course/model-meshes/sorting-crates.json";
import bedPlanting from "../src/game/course/model-meshes/bed-planting.json";
import bedHerbs from "../src/game/course/model-meshes/bed-herbs.json";
import swingSet from "../src/game/course/model-meshes/swing-set.json";
import tableDeck from "../src/game/course/model-meshes/table-deck.json";
import tableRamp from "../src/game/course/model-meshes/table-ramp.json";
import hallPost from "../src/game/course/model-meshes/hall-post.json";
import handcart from "../src/game/course/model-meshes/handcart.json";
import foldedTrestles from "../src/game/course/model-meshes/folded-trestles.json";
import planterTrough240 from "../src/game/course/model-meshes/planter-trough-240.json";
import planterTrough140 from "../src/game/course/model-meshes/planter-trough-140.json";
import planterTrough80 from "../src/game/course/model-meshes/planter-trough-80.json";
import planterTrough50 from "../src/game/course/model-meshes/planter-trough-50.json";
import wicketGate from "../src/game/course/model-meshes/wicket-gate.json";
import wicketJamb from "../src/game/course/model-meshes/wicket-jamb.json";
import pendantLamp from "../src/game/course/model-meshes/pendant-lamp.json";
import crockCup from "../src/game/course/model-meshes/crock-cup.json";
import crockJug from "../src/game/course/model-meshes/crock-jug.json";
import crockBowl from "../src/game/course/model-meshes/crock-bowl.json";
import crockTeapot from "../src/game/course/model-meshes/crock-teapot.json";
import crockPlates2 from "../src/game/course/model-meshes/crock-plates-2.json";
import crockPlates3 from "../src/game/course/model-meshes/crock-plates-3.json";
import limeSeat from "../src/game/course/model-meshes/lime-seat.json";
import lugRedApples from "../src/game/course/model-meshes/lug-red-apples.json";
import lugGreenApples from "../src/game/course/model-meshes/lug-green-apples.json";
import lugRussets from "../src/game/course/model-meshes/lug-russets.json";
import villagePump from "../src/game/course/model-meshes/village-pump.json";
import stoneTrough from "../src/game/course/model-meshes/stone-trough.json";
import bicycleA from "../src/game/course/model-meshes/bicycle-a.json";
import bicycleB from "../src/game/course/model-meshes/bicycle-b.json";
import noticeBoard from "../src/game/course/model-meshes/notice-board.json";
import potGeraniums from "../src/game/course/model-meshes/pot-geraniums.json";
import tubLavender from "../src/game/course/model-meshes/tub-lavender.json";
import climbingRose from "../src/game/course/model-meshes/climbing-rose.json";

const FILES = {
  sack,
  "sack-apples": sackApples,
  "sack-grain": sackGrain,
  "sack-tied": sackTied,
  "apple-basket": appleBasket,
  ladder,
  "apple-crate": appleCrate,
  "crate-bottles": crateBottles,
  "crate-empty": crateEmpty,
  "crate-green-apples": crateGreenApples,
  "crate-jars": crateJars,
  "crate-pears": cratePears,
  "crate-red-apples": crateRedApples,
  phone,
  "market-cross": marketCross,
  "climbing-frame": climbingFrame,
  "swing-set": swingSet,
  seesaw,
  bench,
  "back-gate": backGate,
  "games-shed": gamesShed,
  "sorting-crates": sortingCrates,
  "bed-planting": bedPlanting,
  "bed-herbs": bedHerbs,
  "table-deck": tableDeck,
  "table-ramp": tableRamp,
  "hall-post": hallPost,
  handcart,
  "folded-trestles": foldedTrestles,
  "planter-trough-240": planterTrough240,
  "planter-trough-140": planterTrough140,
  "planter-trough-80": planterTrough80,
  "planter-trough-50": planterTrough50,
  "wicket-gate": wicketGate,
  "wicket-jamb": wicketJamb,
  "pendant-lamp": pendantLamp,
  "crock-cup": crockCup,
  "crock-jug": crockJug,
  "crock-bowl": crockBowl,
  "crock-teapot": crockTeapot,
  "crock-plates-2": crockPlates2,
  "crock-plates-3": crockPlates3,
  "lime-seat": limeSeat,
  "lug-red-apples": lugRedApples,
  "lug-green-apples": lugGreenApples,
  "lug-russets": lugRussets,
  "village-pump": villagePump,
  "stone-trough": stoneTrough,
  "bicycle-a": bicycleA,
  "bicycle-b": bicycleB,
  "notice-board": noticeBoard,
  "pot-geraniums": potGeraniums,
  "tub-lavender": tubLavender,
  "climbing-rose": climbingRose,
};
const NAMES = Object.keys(COURSE_MODELS) as CourseModel[];
// One object of a model, alone in a course, tilted on every axis.
const POSITION = { x: 12, y: 3, z: -7 };
const ROTATION = { x: 30, y: 45, z: 10 };
const grow = (name: CourseModel, id: string = name) => {
  // Display crates live inside a stall, so use one placed object as the fixture for every mesh.
  const object = LONGERON_CROSSING_DOCUMENT.objects.find(({ model }) => model === "apple-crate")!;
  const placed = { ...object, id, model: name, transform: { position: POSITION, rotation: ROTATION } };
  return growCourseKitGeometry({ ...LONGERON_CROSSING_DOCUMENT, objects: [placed] }, Infinity)!;
};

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
  for (const name of NAMES) {
    const { meshes, standIn } = getCourseModelMesh(name);
    const { size } = COURSE_MODELS[name];
    const half = [size.x / 2, size.y / 2, size.z / 2];
    for (const { positions, normals, indices } of [meshes.mineral, meshes.coat, standIn]) {
      const outside = positions.filter((value, i) => Math.abs(value) > half[i % 3]! + 1e-9);
      expect(outside, name).toEqual([]);
      // A back face is culled, in the race and in the shadow pass.
      let turned = 0;
      for (let t = 0; t < indices.length; t += 3) {
        const corners = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
        const [a, b, c] = corners.map((i) => [positions[3 * i]!, positions[3 * i + 1]!, positions[3 * i + 2]!]);
        const [u, v] = [[0, 1, 2].map((k) => b![k]! - a![k]!), [0, 1, 2].map((k) => c![k]! - a![k]!)];
        const face = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
        const along = corners.reduce((sum, i) => sum + face[0]! * normals[3 * i]! + face[1]! * normals[3 * i + 1]! + face[2]! * normals[3 * i + 2]!, 0);
        if (!(along > 0)) turned += 1;
      }
      expect(turned, name).toBe(0);
    }
  }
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
      expect(world.positions.length, name).toBe(local.positions.length);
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

test("Longeron Crossing has every loose and door type drawn as a model, each a box of its model's size", () => {
  for (const [id, model] of Object.entries(COURSE_MOVING_MODELS)) {
    const things = LONGERON_CROSSING_DOCUMENT.objects.filter(({ door, loose }) => (loose ?? door?.type)?.id === id);
    expect(things.length, id).toBeGreaterThan(0);
    for (const thing of things) {
      expect(getCourseMovingModel(thing), thing.id).toBe(model);
      // Of another size, or indoors, where the coat is not lit, it is drawn as its box.
      const wider = structuredClone(thing);
      if (wider.visual.shape === "box") wider.visual.scale.x += 0.002;
      expect(getCourseMovingModel(wider), thing.id).toBeNull();
      expect(getCourseMovingModel({ ...thing, indoors: true }), thing.id).toBeNull();
    }
    // It is drawn in the coat alone.
    expect(getCourseModelMesh(model).meshes.mineral.indices, model).toEqual([]);
  }
});

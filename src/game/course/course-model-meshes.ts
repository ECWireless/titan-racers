// The modelled objects' meshes, decoded from their files' whole numbers into
// the kit's mesh data, once per model, about the box's centre in its own
// frame (blender/ writes them; see course-models.ts).
import {
  createEmptyKitMeshes,
  type KitMeshes,
  type KitShadowData,
} from "./course-building-kit-geometry";
import type { CourseModel } from "./course-models";
import appleBasketJson from "./model-meshes/apple-basket.json";
import appleCrateJson from "./model-meshes/apple-crate.json";
import backGateJson from "./model-meshes/back-gate.json";
import benchJson from "./model-meshes/bench.json";
import climbingFrameJson from "./model-meshes/climbing-frame.json";
import crateBottlesJson from "./model-meshes/crate-bottles.json";
import crateEmptyJson from "./model-meshes/crate-empty.json";
import crateGreenApplesJson from "./model-meshes/crate-green-apples.json";
import crateJarsJson from "./model-meshes/crate-jars.json";
import cratePearsJson from "./model-meshes/crate-pears.json";
import crateRedApplesJson from "./model-meshes/crate-red-apples.json";
import gamesShedJson from "./model-meshes/games-shed.json";
import ladderJson from "./model-meshes/ladder.json";
import marketCrossJson from "./model-meshes/market-cross.json";
import phoneJson from "./model-meshes/phone.json";
import sackJson from "./model-meshes/sack.json";
import sackApplesJson from "./model-meshes/sack-apples.json";
import sackGrainJson from "./model-meshes/sack-grain.json";
import sackTiedJson from "./model-meshes/sack-tied.json";
import seesawJson from "./model-meshes/seesaw.json";
import sortingCratesJson from "./model-meshes/sorting-crates.json";
import bedPlantingJson from "./model-meshes/bed-planting.json";
import bedHerbsJson from "./model-meshes/bed-herbs.json";
import swingSetJson from "./model-meshes/swing-set.json";

type EncodedMesh = { positions: number[]; normals: number[]; colors: number[]; uvs: number[]; uvs1: number[]; indices: number[] };
type ModelMeshFile = {
  model: string;
  size: number[];
  triangles: number;
  pieces: { mineral?: EncodedMesh; coat?: EncodedMesh };
  standIn: { positions: number[]; normals: number[]; indices: number[] };
};

const COURSE_MODEL_MESH_FILES: Record<CourseModel, ModelMeshFile> = {
  sack: sackJson,
  "sack-apples": sackApplesJson,
  "sack-grain": sackGrainJson,
  "sack-tied": sackTiedJson,
  "apple-basket": appleBasketJson,
  ladder: ladderJson,
  "apple-crate": appleCrateJson,
  "crate-bottles": crateBottlesJson,
  "crate-empty": crateEmptyJson,
  "crate-green-apples": crateGreenApplesJson,
  "crate-jars": crateJarsJson,
  "crate-pears": cratePearsJson,
  "crate-red-apples": crateRedApplesJson,
  phone: phoneJson,
  "market-cross": marketCrossJson,
  "climbing-frame": climbingFrameJson,
  "swing-set": swingSetJson,
  seesaw: seesawJson,
  bench: benchJson,
  "back-gate": backGateJson,
  "games-shed": gamesShedJson,
  "sorting-crates": sortingCratesJson,
  "bed-planting": bedPlantingJson,
  "bed-herbs": bedHerbsJson,
};

const decoded = new Map<CourseModel, { meshes: KitMeshes; standIn: KitShadowData }>();

/** A model's mesh in metres, by kit finish, with its shadow stand-in; callers never change it. */
export function getCourseModelMesh(model: CourseModel) {
  let mesh = decoded.get(model);
  if (!mesh) {
    const file = COURSE_MODEL_MESH_FILES[model];
    const meshes = createEmptyKitMeshes();
    for (const finish of ["mineral", "coat"] as const) {
      const source = file.pieces[finish];
      if (!source) continue;
      const target = meshes[finish];
      target.positions = source.positions.map((value) => value / 10_000);
      target.normals = source.normals.map((value) => value / 1_000);
      target.colors = source.colors.map((value) => value / 1_000);
      target.uvs = source.uvs.map((value) => value / 10_000);
      target.uvs1 = source.uvs1.map((value, i) => (i % 2 === 0 ? value : value / 10_000));
      target.indices = source.indices.slice();
    }
    mesh = {
      meshes,
      standIn: {
        positions: file.standIn.positions.map((value) => value / 10_000),
        normals: file.standIn.normals.map((value) => value / 1_000),
        indices: file.standIn.indices.slice(),
      },
    };
    decoded.set(model, mesh);
  }
  return mesh;
}

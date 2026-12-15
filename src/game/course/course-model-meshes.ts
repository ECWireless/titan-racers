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
import tableDeckJson from "./model-meshes/table-deck.json";
import tableRampJson from "./model-meshes/table-ramp.json";
import hallPostJson from "./model-meshes/hall-post.json";
import handcartJson from "./model-meshes/handcart.json";
import foldedTrestlesJson from "./model-meshes/folded-trestles.json";
import planterTrough240Json from "./model-meshes/planter-trough-240.json";
import planterTrough140Json from "./model-meshes/planter-trough-140.json";
import planterTrough80Json from "./model-meshes/planter-trough-80.json";
import planterTrough50Json from "./model-meshes/planter-trough-50.json";
import wicketGateJson from "./model-meshes/wicket-gate.json";
import wicketJambJson from "./model-meshes/wicket-jamb.json";
import pendantLampJson from "./model-meshes/pendant-lamp.json";
import crockCupJson from "./model-meshes/crock-cup.json";
import crockJugJson from "./model-meshes/crock-jug.json";
import crockBowlJson from "./model-meshes/crock-bowl.json";
import crockTeapotJson from "./model-meshes/crock-teapot.json";
import crockPlates2Json from "./model-meshes/crock-plates-2.json";
import crockPlates3Json from "./model-meshes/crock-plates-3.json";
import limeSeatJson from "./model-meshes/lime-seat.json";
import lugRedApplesJson from "./model-meshes/lug-red-apples.json";
import lugGreenApplesJson from "./model-meshes/lug-green-apples.json";
import lugRussetsJson from "./model-meshes/lug-russets.json";
import villagePumpJson from "./model-meshes/village-pump.json";
import stoneTroughJson from "./model-meshes/stone-trough.json";
import bicycleAJson from "./model-meshes/bicycle-a.json";
import bicycleBJson from "./model-meshes/bicycle-b.json";
import noticeBoardJson from "./model-meshes/notice-board.json";
import potGeraniumsJson from "./model-meshes/pot-geraniums.json";
import tubLavenderJson from "./model-meshes/tub-lavender.json";
import climbingRoseJson from "./model-meshes/climbing-rose.json";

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
  "table-deck": tableDeckJson,
  "table-ramp": tableRampJson,
  "hall-post": hallPostJson,
  handcart: handcartJson,
  "folded-trestles": foldedTrestlesJson,
  "planter-trough-240": planterTrough240Json,
  "planter-trough-140": planterTrough140Json,
  "planter-trough-80": planterTrough80Json,
  "planter-trough-50": planterTrough50Json,
  "wicket-gate": wicketGateJson,
  "wicket-jamb": wicketJambJson,
  "pendant-lamp": pendantLampJson,
  "crock-cup": crockCupJson,
  "crock-jug": crockJugJson,
  "crock-bowl": crockBowlJson,
  "crock-teapot": crockTeapotJson,
  "crock-plates-2": crockPlates2Json,
  "crock-plates-3": crockPlates3Json,
  "lime-seat": limeSeatJson,
  "lug-red-apples": lugRedApplesJson,
  "lug-green-apples": lugGreenApplesJson,
  "lug-russets": lugRussetsJson,
  "village-pump": villagePumpJson,
  "stone-trough": stoneTroughJson,
  "bicycle-a": bicycleAJson,
  "bicycle-b": bicycleBJson,
  "notice-board": noticeBoardJson,
  "pot-geraniums": potGeraniumsJson,
  "tub-lavender": tubLavenderJson,
  "climbing-rose": climbingRoseJson,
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

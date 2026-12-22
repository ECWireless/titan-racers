// The river road's models' mesh files (RIVER_ROAD_MODELS; blender/ writes
// them): the landing's bench and the pipe's headwall and bar screen, each a
// thing the village has too. Imported only by course-model-meshes.ts's third
// dynamic import, which the road loads when it starts, so Falls View Park's
// race never waits for them, or for the rest of the village's.
import type { ModelMeshFile } from "./course-model-mesh-files";
import type { RiverRoadModel } from "./course-models";
import benchJson from "./model-meshes/bench.json";
import pipeHeadwallJson from "./model-meshes/pipe-headwall.json";
import pipeScreenJson from "./model-meshes/pipe-screen.json";

export const RIVER_ROAD_MODEL_MESH_FILES: Record<RiverRoadModel, ModelMeshFile> = {
  bench: benchJson,
  "pipe-headwall": pipeHeadwallJson,
  "pipe-screen": pipeScreenJson,
};

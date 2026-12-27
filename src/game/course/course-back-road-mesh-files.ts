// The back road's own models' mesh files (BACK_ROAD_MODELS; blender/ writes
// them): the crest's fingerpost, the halt's shelter and fruit carrier, and
// the pipe's headwall, bar screen, and precast section. Imported only by
// course-model-meshes.ts's second dynamic import, which the road loads when
// it starts, so a race's course load never waits for them
// (course-model-mesh-files.ts holds the rest).
import type { BackRoadCourseModel } from "./course-models";
import type { ModelMeshFile } from "./course-model-mesh-files";
import fingerpostJson from "./model-meshes/fingerpost.json";
import fruitCarrierJson from "./model-meshes/fruit-carrier.json";
import haltShelterJson from "./model-meshes/halt-shelter.json";
import pipeHeadwallJson from "./model-meshes/pipe-headwall.json";
import pipeScreenJson from "./model-meshes/pipe-screen.json";
import pipeSectionJson from "./model-meshes/pipe-section.json";

export const BACK_ROAD_MODEL_MESH_FILES: Record<BackRoadCourseModel, ModelMeshFile> = {
  fingerpost: fingerpostJson,
  "fruit-carrier": fruitCarrierJson,
  "halt-shelter": haltShelterJson,
  "pipe-headwall": pipeHeadwallJson,
  "pipe-screen": pipeScreenJson,
  "pipe-section": pipeSectionJson,
};

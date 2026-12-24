// The river road's models' mesh files (blender/ writes them): its own
// (RIVER_ROAD_OWN_MODELS), and the landing's bench and the pipe's headwall,
// bar screen, and section, each a thing the village has too. Imported only by
// course-model-meshes.ts's third dynamic import, which the road loads when
// it starts, so Falls View Park's race never waits for them, or for the
// rest of the village's.
import type { ModelMeshFile } from "./course-model-mesh-files";
import type { RiverRoadModel } from "./course-models";
import benchJson from "./model-meshes/bench.json";
import boardwalkBayJson from "./model-meshes/boardwalk-bay.json";
import bridgeRailBayJson from "./model-meshes/bridge-rail-bay.json";
import gatewayPostJson from "./model-meshes/gateway-post.json";
import lifeRingPostJson from "./model-meshes/life-ring-post.json";
import pathLampLowJson from "./model-meshes/path-lamp-low.json";
import pathLampJson from "./model-meshes/path-lamp.json";
import pipeHeadwallJson from "./model-meshes/pipe-headwall.json";
import pipeScreenJson from "./model-meshes/pipe-screen.json";
import pipeSectionJson from "./model-meshes/pipe-section.json";
import reedsAJson from "./model-meshes/reeds-a.json";
import reedsBJson from "./model-meshes/reeds-b.json";
import reedsCJson from "./model-meshes/reeds-c.json";
import riverOutletBayJson from "./model-meshes/river-outlet-bay.json";
import rowingBoatOchreJson from "./model-meshes/rowing-boat-ochre.json";
import rowingBoatTealJson from "./model-meshes/rowing-boat-teal.json";

export const RIVER_ROAD_MODEL_MESH_FILES: Record<RiverRoadModel, ModelMeshFile> = {
  bench: benchJson,
  "boardwalk-bay": boardwalkBayJson,
  "bridge-rail-bay": bridgeRailBayJson,
  "gateway-post": gatewayPostJson,
  "life-ring-post": lifeRingPostJson,
  "path-lamp": pathLampJson,
  "path-lamp-low": pathLampLowJson,
  "pipe-headwall": pipeHeadwallJson,
  "pipe-screen": pipeScreenJson,
  "pipe-section": pipeSectionJson,
  "reeds-a": reedsAJson,
  "reeds-b": reedsBJson,
  "reeds-c": reedsCJson,
  "river-outlet-bay": riverOutletBayJson,
  "rowing-boat-ochre": rowingBoatOchreJson,
  "rowing-boat-teal": rowingBoatTealJson,
};

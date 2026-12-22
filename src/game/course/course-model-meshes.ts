// The modelled objects' meshes, decoded from their files' whole numbers into
// the kit's mesh data, once per model, about the box's centre in its own
// frame (blender/ writes them; see course-models.ts). The files are large, so
// a course that draws them loads them first (course-model-mesh-files.ts); a
// village's back road loads its own once it starts
// (course-back-road-mesh-files.ts), and Falls View Park's river road its few
// (course-river-road-mesh-files.ts).
import {
  createEmptyKitMeshes,
  type KitMeshes,
  type KitShadowData,
} from "./course-building-kit-geometry";
import { isDrawnByCourseKit, type CourseDocument } from "./course-document";
import { BACK_ROAD_MODELS, RIVER_ROAD_OWN_MODELS, type BackRoadCourseModel, type CourseModel, type RiverRoadModel, type RiverRoadOwnModel } from "./course-models";
import type { ModelMeshFile } from "./course-model-mesh-files";
import { getCourseMovingModels } from "./course-moving-models";

let files: typeof import("./course-model-mesh-files").COURSE_MODEL_MESH_FILES | undefined;
let loading: Promise<void> | undefined;
let roadFiles: typeof import("./course-back-road-mesh-files").BACK_ROAD_MODEL_MESH_FILES | undefined;
let loadingRoad: Promise<void> | undefined;
let riverFiles: typeof import("./course-river-road-mesh-files").RIVER_ROAD_MODEL_MESH_FILES | undefined;
let loadingRiver: Promise<void> | undefined;

/**
 * Loads the mesh files once per page. Rejects if they fail to load; the next
 * call asks again, though a production bundle may give the same failure
 * until the page reloads.
 */
export function loadCourseModelMeshes() {
  loading ??= import("./course-model-mesh-files").then(
    (module) => {
      files = module.COURSE_MODEL_MESH_FILES;
    },
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/** Whether `getCourseModelMesh` can be called, for any but BACK_ROAD_MODELS and RIVER_ROAD_OWN_MODELS. */
export function areCourseModelMeshesLoaded() {
  return files !== undefined;
}

/**
 * Loads the back road's own models' files (BACK_ROAD_MODELS) once per page,
 * when the road starts. Rejects as `loadCourseModelMeshes` does.
 */
export function loadBackRoadModelMeshes() {
  loadingRoad ??= import("./course-back-road-mesh-files").then(
    (module) => {
      roadFiles = module.BACK_ROAD_MODEL_MESH_FILES;
    },
    (error: unknown) => {
      loadingRoad = undefined;
      throw error;
    },
  );
  return loadingRoad;
}

/** Loads the river road's models' files once per page, when it starts. Rejects as `loadCourseModelMeshes` does. */
export function loadRiverRoadModelMeshes() {
  loadingRiver ??= import("./course-river-road-mesh-files").then(
    (module) => {
      riverFiles = module.RIVER_ROAD_MODEL_MESH_FILES;
    },
    (error: unknown) => {
      loadingRiver = undefined;
      throw error;
    },
  );
  return loadingRiver;
}

/** One of the river road's models' meshes, as `getCourseModelMesh` gives them. Throws until its files have loaded. */
export function getRiverRoadModelMesh(model: RiverRoadModel) {
  return decode(model, riverFiles?.[model]);
}

/** Whether a model is one of the back road's own (BACK_ROAD_MODELS). */
export const isBackRoadModel = (model: CourseModel): model is BackRoadCourseModel =>
  (BACK_ROAD_MODELS as readonly CourseModel[]).includes(model);

/** Whether a model is one only the river road draws (RIVER_ROAD_OWN_MODELS). */
export const isRiverRoadOwnModel = (model: CourseModel): model is RiverRoadOwnModel =>
  (RIVER_ROAD_OWN_MODELS as readonly CourseModel[]).includes(model);

/**
 * Whether drawing a course takes the mesh files: it has a piece of the
 * building kit (a stall's goods and a hall's posts are modelled), a modelled
 * object, or a loose thing or door drawn as one.
 */
export function needsCourseModelMeshes(document: CourseDocument) {
  return document.objects.some(isDrawnByCourseKit) || getCourseMovingModels(document.objects).placements.size > 0;
}

/**
 * Whether a course draws a model indoors, in the room's light: a modelled
 * object, or a loose thing or door drawn as one. Only such a course makes
 * the kit's indoor finishes.
 */
export function drawsCourseIndoorModels(document: CourseDocument) {
  if (document.objects.some((object) => object.model && object.indoors)) return true;
  const { placements } = getCourseMovingModels(document.objects);
  return document.objects.some((object) => object.indoors && placements.has(object.id));
}

const decoded = new Map<CourseModel, { meshes: KitMeshes; standIn: KitShadowData }>();

/**
 * A model's mesh in metres, by kit finish, with its shadow stand-in; callers
 * never change it. Throws until `loadCourseModelMeshes` has finished (for
 * BACK_ROAD_MODELS, `loadBackRoadModelMeshes`; for RIVER_ROAD_OWN_MODELS,
 * `loadRiverRoadModelMeshes`).
 */
export function getCourseModelMesh(model: CourseModel) {
  return decode(model, isBackRoadModel(model) ? roadFiles?.[model] : isRiverRoadOwnModel(model) ? riverFiles?.[model] : files?.[model]);
}

function decode(model: CourseModel, file: ModelMeshFile | undefined) {
  let mesh = decoded.get(model);
  if (!mesh) {
    if (!file) throw new Error(`Course model meshes are not loaded: "${model}" was asked for before its files loaded`);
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

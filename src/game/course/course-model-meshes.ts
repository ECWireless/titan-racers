// The modelled objects' meshes, decoded from their files' whole numbers into
// the kit's mesh data, once per model, about the box's centre in its own
// frame (blender/ writes them; see course-models.ts). The files are large, so
// a course that draws them loads them first (course-model-mesh-files.ts).
import {
  createEmptyKitMeshes,
  type KitMeshes,
  type KitShadowData,
} from "./course-building-kit-geometry";
import { isDrawnByCourseKit, type CourseDocument } from "./course-document";
import type { CourseModel } from "./course-models";
import { getCourseMovingModels } from "./course-moving-models";

let files: typeof import("./course-model-mesh-files").COURSE_MODEL_MESH_FILES | undefined;
let loading: Promise<void> | undefined;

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

/** Whether `getCourseModelMesh` can be called. */
export function areCourseModelMeshesLoaded() {
  return files !== undefined;
}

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
 * never change it. Throws until `loadCourseModelMeshes` has finished.
 */
export function getCourseModelMesh(model: CourseModel) {
  let mesh = decoded.get(model);
  if (!mesh) {
    if (!files) throw new Error(`Course model meshes are not loaded: "${model}" was asked for before loadCourseModelMeshes finished`);
    const file = files[model];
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

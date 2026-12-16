import type { CourseObject } from "./course-document";
import { COURSE_MODELS, type CourseModel } from "./course-models";

/**
 * The loose and door types drawn as a modelled object (course-models.ts) in
 * place of their box. Each is drawn wholly in the kit's coat, which is lit
 * outdoors.
 */
export const COURSE_MOVING_MODELS: Readonly<Record<string, CourseModel>> = {
  "door.wicket-gate": "wicket-gate",
  "loose.cup": "crock-cup",
  "loose.jug": "crock-jug",
  "loose.bowl": "crock-bowl",
  "loose.teapot": "crock-teapot",
  "loose.plates-2": "crock-plates-2",
  "loose.plates-3": "crock-plates-3",
  "loose.skittle": "skittle",
};

/**
 * The model a loose thing or a door's leaf is drawn as: its type's, if it
 * stands outdoors and its box is that model's size, within a millimeter.
 * Null for any other, which is drawn as its box.
 */
export function getCourseMovingModel({
  door,
  indoors,
  loose,
  visual,
}: Pick<CourseObject, "door" | "indoors" | "loose" | "visual">): CourseModel | null {
  const type = (loose ?? door?.type)?.id;
  const model = type !== undefined && Object.hasOwn(COURSE_MOVING_MODELS, type) ? COURSE_MOVING_MODELS[type] : undefined;
  if (!model || indoors || visual.shape !== "box") return null;
  const { size } = COURSE_MODELS[model];
  return (["x", "y", "z"] as const).every((axis) => Math.abs(visual.scale[axis] - size[axis]) <= 1e-3) ? model : null;
}

/**
 * Whether a moving thing is drawn as its model's mirror image. A door's
 * model is modelled hung on its right (its +x edge), so a door hung on its
 * left is that leaf seen in a mirror: hinges, latch, and brace all change
 * sides together.
 */
export function isCourseMovingModelMirrored({ door }: Pick<CourseObject, "door">) {
  return door?.hinge === "left";
}

/** A mesh mirrored across its x = 0 plane, its triangles rewound to face outward still. */
export function mirrorCourseModelMesh<Mesh extends { indices: number[]; normals: number[]; positions: number[] }>(mesh: Mesh): Mesh {
  const flip = (values: number[]) => values.map((value, index) => (index % 3 === 0 ? -value : value));
  const indices = mesh.indices.slice();
  for (let index = 0; index < indices.length; index += 3) {
    [indices[index + 1], indices[index + 2]] = [indices[index + 2]!, indices[index + 1]!];
  }
  return { ...mesh, indices, normals: flip(mesh.normals), positions: flip(mesh.positions) };
}

// Objects modelled in Blender (blender/), each drawn from its mesh file
// (model-meshes/<name>.json) in place of a box of its real size, which stays
// its collision. No PlayCanvas and no mesh import, so the document module
// reads it; tests/course-models.spec.ts holds it equal to the files.

/**
 * Each modelled object's box in metres (x, y, z) and its mesh's triangles.
 * `standing` marks a mesh made to stand on the ground: it has no underside
 * and its foot is shaded by the ground, so it turns only about Y.
 */
export const COURSE_MODELS = {
  sack: { size: { x: 0.5, y: 0.7, z: 0.4 }, standing: true, triangles: 463 },
  "apple-basket": { size: { x: 0.46, y: 0.38, z: 0.46 }, standing: true, triangles: 1_574 },
  ladder: { size: { x: 0.42, y: 3, z: 0.1 }, standing: false, triangles: 620 },
} as const;

export type CourseModel = keyof typeof COURSE_MODELS;

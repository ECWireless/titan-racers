// Objects modelled in Blender (blender/), each drawn from its mesh file
// (model-meshes/<name>.json) in place of a box of its real size, which stays
// its collision unless the model is a frame or a prop. No PlayCanvas and no
// mesh import, so the document module reads it; tests/course-models.spec.ts
// holds it equal to the files.

/**
 * Each modelled object's box in metres (x, y, z) and its mesh's triangles.
 * `standing` marks a mesh made to stand: its foot is shaded by what it
 * stands on, so it turns only about Y. `solid: false` marks a model that
 * does not collide: a frame a kart drives through, whose solids are parts
 * of their own, or a prop with none, such as a gate flush in a wall.
 */
export const COURSE_MODELS = {
  sack: { size: { x: 0.5, y: 0.7, z: 0.4 }, standing: true, triangles: 479 },
  "sack-apples": { size: { x: 0.42, y: 0.42, z: 0.4 }, standing: true, triangles: 418 },
  "sack-grain": { size: { x: 0.42, y: 0.42, z: 0.4 }, standing: true, triangles: 413 },
  "sack-tied": { size: { x: 0.42, y: 0.5, z: 0.4 }, standing: true, triangles: 417 },
  "apple-basket": { size: { x: 0.46, y: 0.38, z: 0.46 }, standing: true, triangles: 1_725 },
  ladder: { size: { x: 0.42, y: 3, z: 0.1 }, standing: false, triangles: 620 },
  "apple-crate": { size: { x: 0.52, y: 0.3, z: 0.36 }, standing: true, triangles: 638 },
  "crate-bottles": { size: { x: 0.52, y: 0.33, z: 0.36 }, standing: true, triangles: 670 },
  "crate-empty": { size: { x: 0.52, y: 0.3, z: 0.38 }, standing: true, triangles: 252 },
  "crate-green-apples": { size: { x: 0.52, y: 0.33, z: 0.36 }, standing: true, triangles: 687 },
  "crate-jars": { size: { x: 0.52, y: 0.33, z: 0.36 }, standing: true, triangles: 698 },
  "crate-pears": { size: { x: 0.52, y: 0.33, z: 0.36 }, standing: true, triangles: 673 },
  "crate-red-apples": { size: { x: 0.52, y: 0.33, z: 0.36 }, standing: true, triangles: 674 },
  phone: { size: { x: 0.1, y: 0.16, z: 0.1 }, standing: true, triangles: 130 },
  "market-cross": { size: { x: 1.8, y: 3.2, z: 1.8 }, standing: true, triangles: 1104 },
  "climbing-frame": { size: { x: 1.4, y: 1.8, z: 7.4 }, standing: true, solid: false, triangles: 2_968 },
  "swing-set": { size: { x: 3.3, y: 2.25, z: 2.3 }, standing: true, solid: false, triangles: 1_396 },
  seesaw: { size: { x: 0.5, y: 1.15, z: 3.1 }, standing: true, solid: false, triangles: 318 },
  bench: { size: { x: 1.8, y: 0.45, z: 0.3 }, standing: true, solid: false, triangles: 116 },
  "back-gate": { size: { x: 0.9, y: 1.7, z: 0.04 }, standing: true, solid: false, triangles: 178 },
  "games-shed": { size: { x: 1.4, y: 2, z: 1.2 }, standing: true, triangles: 376 },
  "sorting-crates": { size: { x: 0.5, y: 0.5, z: 0.4 }, standing: true, triangles: 774 },
  "bed-planting": { size: { x: 7.9, y: 1.65, z: 1.3 }, standing: true, solid: false, triangles: 2_997 },
  "bed-herbs": { size: { x: 1.25, y: 0.45, z: 0.44 }, standing: true, solid: false, triangles: 448 },
} as const;

export type CourseModel = keyof typeof COURSE_MODELS;
/** A model that collides as its own box: every one not marked `solid: false`. */
export type SolidCourseModel = {
  [Model in CourseModel]: (typeof COURSE_MODELS)[Model] extends { solid: false } ? never : Model;
}[CourseModel];

/**
 * How a market stall's goods stand beneath its counter, in metres along
 * it: each crate and sack in a place of its model's width, from `start`
 * to `end` short of the stall's ends, at least `gap` apart.
 */
export const MARKET_STALL_GOODS = {
  crate: COURSE_MODELS["crate-empty"].size.x,
  sack: COURSE_MODELS["sack-tied"].size.x,
  start: 0.1,
  end: 0.09,
  gap: 0.03,
} as const;

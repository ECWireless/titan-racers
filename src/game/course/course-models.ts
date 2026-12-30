// Objects modelled in Blender (blender/), each drawn from its mesh file
// (model-meshes/<name>.json) in place of a box of its real size, which stays
// its collision unless the model is a frame or a prop. No PlayCanvas and no
// mesh import, so the document module reads it; tests/course-models.spec.ts
// holds it equal to the files.
import { stream } from "./course-building-kit-geometry";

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
  "table-deck": { size: { x: 7.2, y: 0.76, z: 2.7 }, standing: true, solid: false, triangles: 3_472 },
  "table-ramp": { size: { x: 7.2, y: 0.76, z: 2.7 }, standing: false, solid: false, triangles: 1_596 },
  "hall-post": { size: { x: 0.2, y: 3, z: 0.2 }, standing: true, triangles: 90 },
  handcart: { size: { x: 2, y: 0.9, z: 1.1 }, standing: true, triangles: 1_980 },
  "folded-trestles": { size: { x: 0.9, y: 0.75, z: 0.5 }, standing: true, triangles: 644 },
  "planter-trough-240": { size: { x: 2.4, y: 0.35, z: 0.6 }, standing: true, solid: false, triangles: 218 },
  "planter-trough-140": { size: { x: 1.4, y: 0.35, z: 0.6 }, standing: true, solid: false, triangles: 167 },
  "planter-trough-80": { size: { x: 0.8, y: 0.35, z: 0.6 }, standing: true, solid: false, triangles: 139 },
  "planter-trough-50": { size: { x: 0.5, y: 0.35, z: 0.6 }, standing: true, solid: false, triangles: 119 },
  "wicket-gate": { size: { x: 0.82, y: 0.96, z: 0.08 }, standing: false, triangles: 315 },
  "wicket-jamb": { size: { x: 0.06, y: 1, z: 0.1 }, standing: true, triangles: 58 },
  "pendant-lamp": { size: { x: 0.42, y: 0.4, z: 0.42 }, standing: false, solid: false, triangles: 220 },
  "crock-cup": { size: { x: 0.08, y: 0.09, z: 0.08 }, standing: false, triangles: 110 },
  "crock-jug": { size: { x: 0.15, y: 0.28, z: 0.15 }, standing: false, triangles: 170 },
  "crock-bowl": { size: { x: 0.26, y: 0.1, z: 0.26 }, standing: false, triangles: 130 },
  "crock-teapot": { size: { x: 0.18, y: 0.16, z: 0.18 }, standing: false, triangles: 216 },
  "crock-plates-2": { size: { x: 0.26, y: 0.04, z: 0.26 }, standing: false, triangles: 90 },
  "crock-plates-3": { size: { x: 0.26, y: 0.06, z: 0.26 }, standing: false, triangles: 120 },
  "lime-seat": { size: { x: 4.8, y: 0.45, z: 4.8 }, standing: true, solid: false, triangles: 800 },
  "lug-red-apples": { size: { x: 0.8, y: 0.34, z: 0.36 }, standing: true, solid: false, triangles: 336 },
  "lug-green-apples": { size: { x: 0.8, y: 0.34, z: 0.36 }, standing: true, solid: false, triangles: 336 },
  "lug-russets": { size: { x: 0.8, y: 0.34, z: 0.36 }, standing: true, solid: false, triangles: 336 },
  "village-pump": { size: { x: 0.5, y: 1.4, z: 0.9 }, standing: true, solid: false, triangles: 514 },
  "stone-trough": { size: { x: 1.2, y: 0.45, z: 0.55 }, standing: true, triangles: 210 },
  "bicycle-a": { size: { x: 1.75, y: 1.05, z: 0.5 }, standing: true, solid: false, triangles: 650 },
  "bicycle-b": { size: { x: 1.75, y: 1.05, z: 0.5 }, standing: true, solid: false, triangles: 648 },
  "notice-board": { size: { x: 1.1, y: 1.9, z: 0.16 }, standing: true, solid: false, triangles: 161 },
  "pot-geraniums": { size: { x: 0.5, y: 0.62, z: 0.5 }, standing: true, solid: false, triangles: 420 },
  "tub-lavender": { size: { x: 0.7, y: 0.9, z: 0.7 }, standing: true, solid: false, triangles: 448 },
  "climbing-rose": { size: { x: 1.3, y: 2.6, z: 0.3 }, standing: true, solid: false, triangles: 692 },
  "scaffold-ramp": { size: { x: 23.1, y: 3.8, z: 2.5 }, standing: true, solid: false, triangles: 3_818 },
  "door-kicker": { size: { x: 2, y: 0.5, z: 1.5 }, standing: true, solid: false, triangles: 572 },
  carpet: { size: { x: 5.6, y: 0.03, z: 1.9 }, standing: true, solid: false, triangles: 296 },
  "timber-stack": { size: { x: 2.4, y: 0.45, z: 0.9 }, standing: true, triangles: 370 },
  "sack-pile": { size: { x: 1.2, y: 0.5, z: 0.9 }, standing: true, triangles: 594 },
  wheelbarrow: { size: { x: 0.6, y: 0.55, z: 1.3 }, standing: true, triangles: 546 },
  "solar-panel": { size: { x: 1.9, y: 1.2, z: 3.4 }, standing: true, triangles: 426 },
  "water-tank": { size: { x: 2.2, y: 2.8, z: 2.2 }, standing: true, triangles: 734 },
  rooflight: { size: { x: 2.4, y: 0.45, z: 1.2 }, standing: true, triangles: 176 },
  "roof-bed": { size: { x: 5.2, y: 1.1, z: 2.6 }, standing: true, triangles: 1_792 },
  "roof-bed-empty": { size: { x: 5.2, y: 0.45, z: 2.6 }, standing: true, triangles: 260 },
  "stair-head": { size: { x: 3, y: 2.4, z: 2.6 }, standing: true, triangles: 262 },
  "board-ramp": { size: { x: 4.2, y: 1.1, z: 5 }, standing: true, solid: false, triangles: 1_496 },
  "crate-store": { size: { x: 6.4, y: 2.7, z: 5 }, standing: true, solid: false, triangles: 4_486 },
  "fruit-cart": { size: { x: 2.9, y: 1.2, z: 1.2 }, standing: true, solid: false, triangles: 1_902 },
  "juice-press": { size: { x: 1.3, y: 1.8, z: 0.9 }, standing: true, triangles: 1_222 },
  barrel: { size: { x: 0.62, y: 0.92, z: 0.62 }, standing: true, solid: false, triangles: 266 },
  "lug-stack": { size: { x: 0.8, y: 1.36, z: 0.36 }, standing: true, triangles: 396 },
  "potting-bench": { size: { x: 1.8, y: 1.5, z: 0.6 }, standing: true, triangles: 1_282 },
  hammock: { size: { x: 5.7, y: 1.65, z: 1 }, standing: true, solid: false, triangles: 490 },
  "long-table": { size: { x: 4.8, y: 0.8, z: 1 }, standing: true, solid: false, triangles: 632 },
  skittle: { size: { x: 0.1, y: 0.3, z: 0.1 }, standing: false, triangles: 90 },
  birdbath: { size: { x: 0.66, y: 0.82, z: 0.66 }, standing: true, solid: false, triangles: 298 },
  beehives: { size: { x: 2.4, y: 1.45, z: 0.7 }, standing: true, solid: false, triangles: 573 },
  "flower-border-a": { size: { x: 3.5, y: 0.9, z: 0.7 }, standing: true, triangles: 1_992 },
  "flower-border-b": { size: { x: 3.5, y: 0.9, z: 0.7 }, standing: true, triangles: 1_995 },
  "daisy-drift": { size: { x: 2, y: 0.1, z: 2 }, standing: false, solid: false, triangles: 194 },
  "window-ramp": { size: { x: 7, y: 0.8, z: 2.6 }, standing: true, solid: false, triangles: 1_778 },
  sofa: { size: { x: 2.4, y: 0.85, z: 1.15 }, standing: true, solid: false, triangles: 869 },
  armchair: { size: { x: 0.9, y: 0.85, z: 0.9 }, standing: true, solid: false, triangles: 633 },
  bookcase: { size: { x: 1.8, y: 1.8, z: 0.45 }, standing: true, solid: false, triangles: 1_170 },
  "coffee-table": { size: { x: 1.2, y: 0.6, z: 0.6 }, standing: true, solid: false, triangles: 298 },
  "rug-living": { size: { x: 3.4, y: 0.012, z: 3 }, standing: true, solid: false, triangles: 688 },
  "hall-runner": { size: { x: 2.7, y: 0.012, z: 0.8 }, standing: true, solid: false, triangles: 154 },
  "wall-screen": { size: { x: 1.5, y: 0.85, z: 0.05 }, standing: false, solid: false, triangles: 26 },
  "wall-shelf": { size: { x: 1.2, y: 0.9, z: 0.26 }, standing: false, solid: false, triangles: 699 },
  "toy-box": { size: { x: 0.6, y: 0.4, z: 0.6 }, standing: false, triangles: 298 },
  "kitchen-table": { size: { x: 0.9, y: 0.75, z: 2.6 }, standing: true, solid: false, triangles: 268 },
  "kitchen-chair": { size: { x: 0.45, y: 0.9, z: 0.45 }, standing: false, triangles: 700 },
  "kitchen-counter": { size: { x: 6.1, y: 2.25, z: 0.8 }, standing: true, solid: false, triangles: 1_386 },
  "kitchen-dresser": { size: { x: 4, y: 2, z: 0.68 }, standing: true, solid: false, triangles: 1_294 },
  "fruit-bowl": { size: { x: 0.34, y: 0.2, z: 0.34 }, standing: false, solid: false, triangles: 290 },
  "coat-rail": { size: { x: 2.6, y: 0.75, z: 0.2 }, standing: false, solid: false, triangles: 823 },
  shoe: { size: { x: 0.11, y: 0.1, z: 0.28 }, standing: false, triangles: 318 },
  boot: { size: { x: 0.11, y: 0.3, z: 0.28 }, standing: false, triangles: 298 },
  clog: { size: { x: 0.11, y: 0.1, z: 0.28 }, standing: false, triangles: 240 },
  "walking-boot": { size: { x: 0.11, y: 0.16, z: 0.28 }, standing: false, triangles: 340 },
  "panel-door": { size: { x: 0.9, y: 2, z: 0.08 }, standing: true, solid: false, triangles: 87 },
  "plant-staging": { size: { x: 3.3, y: 1.45, z: 0.6 }, standing: true, solid: false, triangles: 2_398 },
  "wicker-chair": { size: { x: 0.7, y: 0.85, z: 0.7 }, standing: true, solid: false, triangles: 884 },
  workbench: { size: { x: 2.6, y: 1.3, z: 0.6 }, standing: true, solid: false, triangles: 1_498 },
  "pot-lemon": { size: { x: 0.8, y: 1.35, z: 0.8 }, standing: true, solid: false, triangles: 1_600 },
  "pot-rosemary": { size: { x: 0.4, y: 0.62, z: 0.4 }, standing: true, solid: false, triangles: 348 },
  "hall-stairs": { size: { x: 3.04, y: 3.5, z: 0.9 }, standing: true, solid: false, triangles: 2_196 },
  "front-door-inside": { size: { x: 0.9, y: 2.1, z: 0.06 }, standing: true, solid: false, triangles: 340 },
  "door-mat": { size: { x: 0.75, y: 0.016, z: 0.45 }, standing: true, solid: false, triangles: 166 },
  "umbrella-crock": { size: { x: 0.3, y: 0.95, z: 0.3 }, standing: true, triangles: 420 },
  "kids-drawings": { size: { x: 0.85, y: 0.5, z: 0.02 }, standing: false, solid: false, triangles: 300 },
  "stair-things": { size: { x: 0.6, y: 0.5, z: 0.42 }, standing: false, solid: false, triangles: 520 },
  // The back yards: the kids' own yard, the vegetable garden, and the rags
  // the kids tie at each way through.
  "rag-tie": { size: { x: 0.24, y: 0.34, z: 0.24 }, standing: false, solid: false, triangles: 64 },
  "patio-table": { size: { x: 1.46, y: 0.75, z: 0.96 }, standing: true, solid: false, triangles: 380 },
  "mattress-stop": { size: { x: 0.3, y: 0.9, z: 1.9 }, standing: false, triangles: 900 },
  cushion: { size: { x: 0.15, y: 0.5, z: 0.5 }, standing: false, triangles: 130 },
  "tire-swing": { size: { x: 0.62, y: 1.62, z: 0.3 }, standing: false, solid: false, triangles: 419 },
  "nursery-pot": { size: { x: 0.26, y: 0.18, z: 0.26 }, standing: false, triangles: 84 },
  "garden-shed": { size: { x: 2.4, y: 2.5, z: 2.5 }, standing: true, solid: false, triangles: 537 },
  "compost-bays": { size: { x: 1.94, y: 1.25, z: 2.14 }, standing: true, solid: false, triangles: 440 },
  "espalier-apple": { size: { x: 3, y: 1.8, z: 0.6 }, standing: true, solid: false, triangles: 1_400 },
  "veg-bed-leaves": { size: { x: 5.34, y: 0.7, z: 1.24 }, standing: true, solid: false, triangles: 2_000 },
  "veg-bed-cabbages": { size: { x: 5.34, y: 0.75, z: 1.24 }, standing: true, solid: false, triangles: 2_380 },
  "veg-bed-roots": { size: { x: 5.34, y: 0.8, z: 1.24 }, standing: true, solid: false, triangles: 2_000 },
  "veg-bed-beans": { size: { x: 5.34, y: 2, z: 1.24 }, standing: true, solid: false, triangles: 2_791 },
  "watering-can": { size: { x: 0.32, y: 0.3, z: 0.32 }, standing: false, triangles: 320 },
  // The paved yard, the play yard, and the end yard.
  "pot-lavender": { size: { x: 0.6, y: 0.8, z: 0.6 }, standing: true, solid: false, triangles: 380 },
  "pot-daisies": { size: { x: 0.56, y: 0.7, z: 0.56 }, standing: true, solid: false, triangles: 357 },
  "pot-fig": { size: { x: 1, y: 1.5, z: 1 }, standing: true, solid: false, triangles: 592 },
  "half-barrel-strawberries": { size: { x: 1, y: 0.85, z: 1 }, standing: true, solid: false, triangles: 447 },
  "pole-goal": { size: { x: 2.62, y: 1.42, z: 0.2 }, standing: true, solid: false, triangles: 140 },
  "clay-pot-28": { size: { x: 0.28, y: 0.308, z: 0.28 }, standing: false, triangles: 100 },
  "clay-pot-30": { size: { x: 0.3, y: 0.33, z: 0.3 }, standing: false, triangles: 100 },
  "clay-pot-32": { size: { x: 0.32, y: 0.352, z: 0.32 }, standing: false, triangles: 100 },
  "clay-pot-34": { size: { x: 0.34, y: 0.374, z: 0.34 }, standing: false, triangles: 100 },
  "clay-pot-36": { size: { x: 0.36, y: 0.396, z: 0.36 }, standing: false, triangles: 100 },
  sandbox: { size: { x: 2.24, y: 0.42, z: 2.24 }, standing: true, solid: false, triangles: 420 },
  playhouse: { size: { x: 1.86, y: 2.2, z: 2.2 }, standing: true, solid: false, triangles: 798 },
  "stump-seat": { size: { x: 0.44, y: 0.37, z: 0.44 }, standing: true, solid: false, triangles: 120 },
  "toy-wagon": { size: { x: 0.7, y: 0.3, z: 0.4 }, standing: false, triangles: 438 },
  "play-ball": { size: { x: 0.22, y: 0.22, z: 0.22 }, standing: false, triangles: 140 },
  "picket-run": { size: { x: 2.4, y: 1, z: 0.1 }, standing: true, solid: false, triangles: 268 },
  "kids-ramp": { size: { x: 2.2, y: 1, z: 6.15 }, standing: true, solid: false, triangles: 594 },
  "doors-down": { size: { x: 1.6, y: 1, z: 3.45 }, standing: true, solid: false, triangles: 545 },
  "rose-pergola": { size: { x: 4.8, y: 2.85, z: 2.1 }, standing: true, solid: false, triangles: 508 },
  "water-butt": { size: { x: 0.74, y: 1.05, z: 0.74 }, standing: true, solid: false, triangles: 300 },
  "pot-pansies": { size: { x: 0.52, y: 0.62, z: 0.52 }, standing: true, solid: false, triangles: 349 },
  "pot-sweet-peas": { size: { x: 0.62, y: 1.45, z: 0.62 }, standing: true, solid: false, triangles: 420 },
  "birdbath-stone": { size: { x: 0.78, y: 0.86, z: 0.78 }, standing: true, solid: false, triangles: 299 },
  // The back road: the orchard gate's leaf, which its door
  // carries, and what the road draws over solids of its own
  // (course-back-road.ts): the crest's fingerpost, the halt's shelter and
  // fruit carrier, and the pipe's headwall and its bar screen.
  "field-gate-leaf": { size: { x: 1.795, y: 1.14, z: 0.1 }, standing: false, solid: false, triangles: 412 },
  fingerpost: { size: { x: 0.2, y: 2.25, z: 1.9 }, standing: true, solid: false, triangles: 329 },
  "halt-shelter": { size: { x: 7.4, y: 2.8, z: 3.8 }, standing: true, solid: false, triangles: 1_497 },
  "fruit-carrier": { size: { x: 1.9, y: 1.25, z: 2.4 }, standing: true, solid: false, triangles: 1_700 },
  "pipe-headwall": { size: { x: 2.8, y: 1.65, z: 0.4 }, standing: true, solid: false, triangles: 413 },
  "pipe-screen": { size: { x: 1.24, y: 1.24, z: 0.06 }, standing: false, solid: false, triangles: 260 },
  // One precast section of the pipe's inside, both roads' (course-pipe-scene.ts).
  "pipe-section": { size: { x: 1.24, y: 1.22, z: 2.4 }, standing: false, solid: false, triangles: 420 },
  // Falls View Park's river road, all drawn over solids of its
  // own (course-river-road-built.ts): a bay of the footbridge's railing, of
  // the boardwalk (stretched across for the jetty), and of the outlet's
  // arches; the rowing boats in two paints; the path lamps, tall and low;
  // a gateway post; the landing's life ring on its post; and three clumps
  // of reeds, which stand in no solid.
  "bridge-rail-bay": { size: { x: 2.2, y: 1.3, z: 0.18 }, standing: false, solid: false, triangles: 140 },
  "boardwalk-bay": { size: { x: 2.6, y: 0.9, z: 1.7 }, standing: false, solid: false, triangles: 258 },
  "river-outlet-bay": { size: { x: 9.2, y: 2.7, z: 4 }, standing: false, solid: false, triangles: 676 },
  "rowing-boat-teal": { size: { x: 1.4, y: 0.6, z: 4 }, standing: false, solid: false, triangles: 516 },
  "rowing-boat-ochre": { size: { x: 1.4, y: 0.6, z: 4 }, standing: false, solid: false, triangles: 516 },
  "path-lamp": { size: { x: 0.24, y: 2.4, z: 0.24 }, standing: true, solid: false, triangles: 90 },
  "path-lamp-low": { size: { x: 0.12, y: 0.46, z: 0.12 }, standing: true, solid: false, triangles: 48 },
  "gateway-post": { size: { x: 0.16, y: 1.4, z: 0.16 }, standing: true, solid: false, triangles: 98 },
  "life-ring-post": { size: { x: 0.62, y: 1.45, z: 0.22 }, standing: true, solid: false, triangles: 257 },
  "reeds-a": { size: { x: 1, y: 1.6, z: 1 }, standing: false, solid: false, triangles: 294 },
  "reeds-b": { size: { x: 0.8, y: 1.3, z: 0.8 }, standing: false, solid: false, triangles: 240 },
  "reeds-c": { size: { x: 0.7, y: 0.8, z: 0.7 }, standing: false, solid: false, triangles: 157 },
  // Longeron Crossing's lanterns: the smith's one lantern on its
  // four mountings, each over solids of its own, if any
  // (longeron-crossing-blockout.ts); the game draws their glass
  // (course-village-lamps.ts): four panes, VILLAGE_LANTERN_GLASS_TRIANGLES
  // more than the mesh's own count here, which the kit's estimate adds.
  "lantern-wall": { size: { x: 0.24, y: 0.62, z: 0.6 }, standing: false, solid: false, triangles: 328 },
  "lantern-post": { size: { x: 0.3, y: 3.34, z: 0.7 }, standing: true, solid: false, triangles: 392 },
  "lantern-standard": { size: { x: 0.24, y: 0.85, z: 0.4 }, standing: true, solid: false, triangles: 298 },
  "lantern-hung": { size: { x: 0.2, y: 0.8, z: 0.2 }, standing: false, solid: false, triangles: 329 },
} as const;

export type CourseModel = keyof typeof COURSE_MODELS;

/**
 * The models only a village's back road draws, whose files load apart, once
 * the road starts (course-back-road-mesh-files.ts), not with the course.
 */
export const BACK_ROAD_MODELS = ["fingerpost", "halt-shelter", "fruit-carrier", "pipe-headwall", "pipe-screen", "pipe-section"] as const;
export type BackRoadCourseModel = (typeof BACK_ROAD_MODELS)[number];
/**
 * The models only Falls View Park's river road draws, whose files load with
 * its own (course-river-road-mesh-files.ts), never with a course.
 */
export const RIVER_ROAD_OWN_MODELS = [
  "bridge-rail-bay",
  "boardwalk-bay",
  "river-outlet-bay",
  "rowing-boat-teal",
  "rowing-boat-ochre",
  "path-lamp",
  "path-lamp-low",
  "gateway-post",
  "life-ring-post",
  "reeds-a",
  "reeds-b",
  "reeds-c",
] as const;
export type RiverRoadOwnModel = (typeof RIVER_ROAD_OWN_MODELS)[number];
/** The models Falls View Park's river road draws, their files loaded once it starts (course-river-road-mesh-files.ts): its own, and four the village has too. */
export type RiverRoadModel = "bench" | "pipe-headwall" | "pipe-screen" | "pipe-section" | RiverRoadOwnModel;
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

/**
 * A market stall's frame where its goods meet it: its posts' square
 * section, and the length past which it stands on a middle pair of posts
 * too, which its goods stand either side of (course-building-kit-pieces.ts).
 */
export const MARKET_STALL_FRAME = { post: 0.07, bay: 3.6 } as const;
export const marketStallBays = (size: { x: number }) => (size.x > MARKET_STALL_FRAME.bay + 1e-6 ? 2 : 1);

/**
 * Beneath a stall's counter: display crates tilted to the lane on a block,
 * plain crates (one, or two stacked), each a modelled crate in a 0.52 m
 * place, and modelled sacks in a 0.42 m place, a third of them open.
 */
export type MarketStallGood = {
  kind: "display" | "crate" | "sack";
  u0: number;
  u1: number;
  /** A plain crate stacked two high. */
  tall: boolean;
  /** A sack open, its rim rolled down: apples or grain showing. */
  open: "apples" | "grain" | null;
  tone: number;
};

/**
 * A stall's goods, from its ID and length: crates and sacks along the
 * counter, to its front; two to four of the crates display their produce
 * to the lane, the kinds stepping along the stall by `step` from one its
 * awning sets (planMarketStall). Here, apart from the stall's build, so a
 * stall's triangle estimate counts what really stands beneath it.
 */
export function planMarketStallGoods(size: { x: number }, id: string) {
  const nextGood = stream(id, "goods");
  const goods: MarketStallGood[] = [];
  const POST = MARKET_STALL_FRAME.post;
  // A long stall's middle front post, which the goods stand either side of.
  const post = marketStallBays(size) > 1 ? size.x / 2 : null;
  // Each good stands in a place of its model's width (MARKET_STALL_GOODS).
  const { crate: CRATE, sack: SACK, gap: GAP } = MARKET_STALL_GOODS;
  const end = size.x - MARKET_STALL_GOODS.end;
  let u: number = MARKET_STALL_GOODS.start;
  let crates = 0;
  while (u < size.x - 0.5) {
    let kind: MarketStallGood["kind"] = nextGood() < 0.3 ? "sack" : "crate";
    // Two crates at least, to display: a sack gives way to a crate where
    // the room left after it, at the widest gaps (0.11 m), might not hold
    // the crates still owed.
    const owed = Math.max(0, 2 - crates);
    const room = end - (u + SACK + 0.11) - (post !== null && u < post ? 2 * POST : 0);
    if (kind === "sack" && room < owed * (CRATE + 0.11)) kind = "crate";
    const width = kind === "sack" ? SACK : CRATE;
    if (u + width > end) break;
    if (post !== null && u < post + POST && u + width > post - POST) {
      u = post + POST;
      continue;
    }
    const draw = nextGood();
    if (kind === "crate") crates++;
    goods.push({
      kind,
      u0: u,
      u1: u + width,
      tall: nextGood() < 0.4 && kind === "crate",
      open: kind === "sack" && draw < 0.34 ? (draw < 0.17 ? "apples" : "grain") : null,
      tone: 0.88 + nextGood() * 0.24,
    });
    u += width + GAP + nextGood() * 0.08;
  }
  const target = 2 + Math.floor(nextGood() * 3);
  const picks = goods
    .filter((good) => good.kind === "crate")
    .map((good) => ({ good, key: nextGood() }))
    .sort((a, b) => a.key - b.key)
    .slice(0, target)
    .map(({ good }) => good);
  for (const good of picks) {
    good.kind = "display";
    good.open = null;
  }
  const step: 1 | 2 = nextGood() < 0.5 ? 1 : 2;
  return { goods, step };
}

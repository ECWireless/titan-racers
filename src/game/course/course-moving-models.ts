import type { CourseObject } from "./course-document";
import { COURSE_MODELS, type CourseModel } from "./course-models";
import { conjugate, rotate, type Quaternion, type Vec3 } from "./course-pose";

/**
 * The loose and door types drawn as a modelled object (course-models.ts) in
 * place of their box. Each is drawn wholly in the kit's coat: outdoors, the
 * coat the sun lights; indoors, its indoor copy, which the room's light does.
 * A type whose things come in several sizes lists a model for each size,
 * and each thing is drawn as the one its box fits.
 */
export const COURSE_MOVING_MODELS: Readonly<Record<string, CourseModel | readonly CourseModel[]>> = {
  "door.wicket-gate": "wicket-gate",
  "loose.cup": "crock-cup",
  "loose.jug": "crock-jug",
  "loose.bowl": "crock-bowl",
  "loose.teapot": "crock-teapot",
  "loose.plates-2": "crock-plates-2",
  "loose.plates-3": "crock-plates-3",
  "loose.skittle": "skittle",
  "loose.chair": "kitchen-chair",
  "loose.shoe": "shoe",
  "loose.shoe-right": "shoe",
  "loose.boot": "boot",
  "loose.boot-right": "boot",
  "loose.clog": "clog",
  "loose.clog-right": "clog",
  "loose.walking-boot": "walking-boot",
  "loose.walking-boot-right": "walking-boot",
  "loose.toy-box": "toy-box",
  "loose.cushion": "cushion",
  "loose.mattress": "mattress-stop",
  "loose.nursery-pot": "nursery-pot",
  "loose.watering-can": "watering-can",
  // The paved yard's empty pots, each drawn as the model of its own size.
  "loose.clay-pot-small": ["clay-pot-28", "clay-pot-30"],
  "loose.clay-pot-medium": ["clay-pot-32", "clay-pot-34"],
  "loose.clay-pot-wide": ["clay-pot-36"],
  "loose.toy-wagon": "toy-wagon",
  // A child's ball: the play yard's, and the one at the foot of the stairs.
  "loose.ball": "play-ball",
};

/**
 * The loose types drawn as their model's mirror image: each kind of
 * footwear's right foot, its model being the left.
 */
const COURSE_MIRRORED_LOOSE_TYPES: ReadonlySet<string> = new Set([
  "loose.shoe-right",
  "loose.boot-right",
  "loose.clog-right",
  "loose.walking-boot-right",
]);

type Placed = Pick<CourseObject, "transform" | "visual">;
type MovingThing = Pick<CourseObject, "door" | "indoors" | "loose" | "visual"> & {
  collision?: CourseObject["collision"];
  transform?: CourseObject["transform"];
};

/**
 * Where a loose thing's or a door leaf's model is drawn: the model, and the
 * middle of what it draws in the thing's own frame, in meters from its box's
 * middle. A thing with nothing attached to it is drawn at its box's middle.
 */
export type CourseMovingModelPlacement = { model: CourseModel; center: Vec3 };

// A course turns objects by their Euler angles in degrees, X then Y then Z
// as PlayCanvas composes them (course-document.ts, quaternionFromEulerAngles).
function turnOf({ x, y, z }: Vec3): Quaternion {
  const half = Math.PI / 360;
  const [sx, cx, sy, cy, sz, cz] = [Math.sin(x * half), Math.cos(x * half), Math.sin(y * half), Math.cos(y * half), Math.sin(z * half), Math.cos(z * half)];
  return {
    w: cx * cy * cz + sx * sy * sz,
    x: sx * cy * cz - cx * sy * sz,
    y: cx * sy * cz + sx * cy * sz,
    z: cx * cy * sz - sx * sy * cz,
  };
}

/**
 * The bounds of a thing together with everything attached to it, in the
 * thing's own frame, about its box's middle: each attached box's corners
 * brought into that frame. Null if any is not a box.
 */
export function getCourseMovingBounds(thing: Placed, attached: readonly Placed[]) {
  if (thing.visual.shape !== "box") return null;
  const home = conjugate(turnOf(thing.transform.rotation));
  const origin = thing.transform.position;
  const low = { x: -thing.visual.scale.x / 2, y: -thing.visual.scale.y / 2, z: -thing.visual.scale.z / 2 };
  const high = { x: -low.x, y: -low.y, z: -low.z };
  for (const part of attached) {
    if (part.visual.shape !== "box") return null;
    const turn = turnOf(part.transform.rotation);
    const { scale } = part.visual;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const corner = rotate(turn, { x: (sx * scale.x) / 2, y: (sy * scale.y) / 2, z: (sz * scale.z) / 2 });
          const local = rotate(home, {
            x: corner.x + part.transform.position.x - origin.x,
            y: corner.y + part.transform.position.y - origin.y,
            z: corner.z + part.transform.position.z - origin.z,
          });
          for (const axis of ["x", "y", "z"] as const) {
            low[axis] = Math.min(low[axis], local[axis]);
            high[axis] = Math.max(high[axis], local[axis]);
          }
        }
      }
    }
  }
  return { low, high };
}

/**
 * Where a loose thing or a door's leaf is drawn as its type's model, indoors
 * or out: when the bounds of its box and of every box attached to it (a
 * chair's back and legs on its seat), in its own frame, are that model's
 * size, within a millimeter. The model stands at those bounds' middle, turned
 * with the thing. A round thing, an upright cylinder with nothing attached
 * (a watering can), is matched by its bounds alone, the model standing in
 * it: upright (turned about y alone), and colliding, if at all, as an
 * upright cylinder too (its axis y, its offset unturned), since its model
 * stands up its cylinder's axis. A ball, a round sphere with nothing
 * attached, is matched by its size alone and turns as it rolls. Null for any other, which
 * is drawn as its boxes.
 */
export function getCourseMovingModelPlacement(
  thing: MovingThing,
  attached: readonly Placed[] = [],
): CourseMovingModelPlacement | null {
  const { door, loose, visual } = thing;
  const type = (loose ?? door?.type)?.id;
  const listed = type !== undefined && Object.hasOwn(COURSE_MOVING_MODELS, type) ? COURSE_MOVING_MODELS[type] : undefined;
  if (!listed || (visual.shape !== "box" && visual.shape !== "cylinder" && visual.shape !== "sphere")) return null;
  const sizeFits = (model: CourseModel, extent: Vec3) =>
    (["x", "y", "z"] as const).every((axis) => Math.abs(extent[axis] - COURSE_MODELS[model].size[axis]) <= 1e-3);
  // A type of several sizes: the model its box fits, by its own box (its
  // parts' bounds are not used to choose), or none.
  const model = typeof listed === "string" ? listed : listed.find((candidate) => sizeFits(candidate, visual.scale));
  if (!model) return null;
  const fits = (extent: Vec3) => sizeFits(model, extent);
  // A ball, with nothing attached, rolls any way: its model turns with it.
  if (visual.shape === "sphere") {
    const ball = visual.scale.x === visual.scale.y && visual.scale.y === visual.scale.z;
    return ball && attached.length === 0 && fits(visual.scale) ? { model, center: { x: 0, y: 0, z: 0 } } : null;
  }
  if (visual.shape === "cylinder") {
    const round = visual.scale.x === visual.scale.z;
    const upright = thing.transform !== undefined && rotate(turnOf(thing.transform.rotation), { x: 0, y: 1, z: 0 }).y > 1 - 1e-9;
    const { collision } = thing;
    const collidesUpright =
      !collision ||
      (collision.shape === "cylinder" && collision.axis === 1 && Object.values(collision.offset.rotation).every((angle) => angle === 0));
    return round && upright && collidesUpright && attached.length === 0 && fits(visual.scale) ? { model, center: { x: 0, y: 0, z: 0 } } : null;
  }
  if (attached.length === 0) return fits(visual.scale) ? { model, center: { x: 0, y: 0, z: 0 } } : null;
  if (!thing.transform) return null;
  const bounds = getCourseMovingBounds(thing as Placed, attached);
  if (!bounds) return null;
  const { low, high } = bounds;
  if (!fits({ x: high.x - low.x, y: high.y - low.y, z: high.z - low.z })) return null;
  return { model, center: { x: (low.x + high.x) / 2, y: (low.y + high.y) / 2, z: (low.z + high.z) / 2 } };
}

/** The model a loose thing or a door's leaf is drawn as (getCourseMovingModelPlacement), or null. */
export function getCourseMovingModel(thing: MovingThing, attached: readonly Placed[] = []): CourseModel | null {
  return getCourseMovingModelPlacement(thing, attached)?.model ?? null;
}

/** Each object's attached parts, by the ID of the object they are attached to. */
export function getCourseAttachedParts<Part extends { attachedTo?: string }>(objects: readonly Part[]) {
  const attached = new Map<string, Part[]>();
  for (const object of objects) {
    if (object.attachedTo === undefined) continue;
    const parts = attached.get(object.attachedTo);
    if (parts) parts.push(object);
    else attached.set(object.attachedTo, [object]);
  }
  return attached;
}

/**
 * Each loose thing and door leaf of a course drawn as a model, by ID, with
 * where it is drawn (getCourseMovingModelPlacement), and the IDs of the
 * parts attached to those drawn so, which the model draws in their place.
 */
export function getCourseMovingModels(objects: readonly CourseObject[]) {
  const attached = getCourseAttachedParts(objects);
  const placements = new Map<string, CourseMovingModelPlacement>();
  const drawnByModel = new Set<string>();
  for (const object of objects) {
    if (!object.loose && !object.door) continue;
    const parts = attached.get(object.id) ?? [];
    const placement = getCourseMovingModelPlacement(object, parts);
    if (!placement) continue;
    placements.set(object.id, placement);
    for (const part of parts) drawnByModel.add(part.id);
  }
  return { drawnByModel, placements };
}

/**
 * Whether a moving thing is drawn as its model's mirror image. A door's
 * model is modelled hung on its right (its +x edge), so a door hung on its
 * left is that leaf seen in a mirror: hinges, latch, and brace all change
 * sides together. Footwear is modelled as the left foot, so a right foot's
 * type (COURSE_MIRRORED_LOOSE_TYPES) is its mirror image.
 */
export function isCourseMovingModelMirrored({ door, loose }: Pick<CourseObject, "door" | "loose">) {
  return door?.hinge === "left" || (loose !== undefined && COURSE_MIRRORED_LOOSE_TYPES.has(loose.id));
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

/** A mesh moved by an offset, in its own frame. */
export function offsetCourseModelMesh<Mesh extends { positions: number[] }>(mesh: Mesh, { x, y, z }: Vec3): Mesh {
  if (x === 0 && y === 0 && z === 0) return mesh;
  return { ...mesh, positions: mesh.positions.map((value, index) => value + [x, y, z][index % 3]!) };
}

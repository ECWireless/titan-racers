import { getEnclosureFrame } from "../enclosure/island-three";
import { rotateByEulerAngles, type CourseDocument } from "./course-document";
import {
  buildParkAppleTree,
  buildParkBench,
  buildParkBin,
  buildParkFlowerBed,
  buildParkOrnamentalTree,
  buildParkShrub,
  createEmptyParkMeshes,
  growParkRoseClimber,
  growParkShadeTree,
  PARK_FINISHES,
  type ParkGeometry,
} from "./course-park-geometry";
import { hashString } from "./course-math";
import { growLast, type Parts } from "../runtime/keep-last";

type V = [number, number, number];

type CourseParkGeometry = {
  meshes: ReturnType<typeof createEmptyParkMeshes>;
  /**
   * The shade trees' boughs' triangles, drawn as crowns: indices into
   * `meshes.boughs`' vertices, which its own indices leave out.
   */
  crowns: number[];
  colliders: Array<{
    halfExtents: V;
    id: string;
    position: V;
    /** A tree's trunk, which the chase camera looks past. */
    tree: boolean;
    yaw: number;
  }>;
};

/**
 * The model whose frame the park's climbing roses grow over: they are drawn
 * with the park (growParkRoseClimber), and its own blooms and leaves with
 * the model.
 */
const ROSE_PERGOLA = "rose-pergola";

let bench: ParkGeometry | undefined;
let bin: ParkGeometry | undefined;
/**
 * A course's park pieces in place, merged by finish, with their collision
 * boxes: course-trees.ts draws one mesh per finish and adds the boxes.
 * Built once per page for the last document asked for, and shared by the
 * editor and the race; callers read it and never change it.
 */
export function getCourseParkGeometry(document: CourseDocument) {
  return growCourseParkGeometry(document, Infinity)!;
}

/**
 * Builds more of a course's park for up to `budgetMs`, and returns it once
 * every piece stands: null until then. A race grows its park this way, over
 * the frames behind its loading screen, and home's warm-up before it. The
 * last two documents asked for keep theirs, one for each of the courses a
 * back road joins.
 */
export function growCourseParkGeometry(document: CourseDocument, budgetMs: number) {
  return growPark([document], budgetMs) ?? null;
}

const parkObjects = (document: CourseDocument) => document.objects.filter((object) => object.park || object.model === ROSE_PERGOLA);
const growPark = growLast(2, {
  *grow(document: CourseDocument) {
    const geometry: CourseParkGeometry = { meshes: createEmptyParkMeshes(), crowns: [], colliders: [] };
    for (const object of parkObjects(document)) {
      yield* addParkPiece(geometry, object, document);
      yield;
    }
    return geometry;
  },
  // The rose leans to the enclosure's sun.
  key: (document) => JSON.stringify([document.enclosure, parkObjects(document)]),
});

/** How many of a piece's vertices are put in place in one part. */
const PLACED_A_PART = 4000;

/** Puts one piece in place, in parts. */
function* addParkPiece(
  { meshes, crowns, colliders }: CourseParkGeometry,
  object: CourseDocument["objects"][number],
  document: CourseDocument,
): Parts<void> {
  const roses = object.model === ROSE_PERGOLA;
  if ((!object.park && !roses) || object.visual.shape !== "box") return;
  const kind = object.park;
  // Each tree, shrub, and bed grows its own way, by its ID.
  const value = hashString(object.id);
  const size = object.visual.scale;
  // The editor can express an upright yaw as (180, 180 - y, 180).
  const right = rotateByEulerAngles(object.transform.rotation, {
    x: 1,
    y: 0,
    z: 0,
  });
  const angle = Math.atan2(-right.z, right.x);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const geometry = roses
    ? yield* growParkRoseClimber(value, toPiece(getEnclosureFrame(document.enclosure).sunDirection(), cos, sin))
    : kind === "bench"
      ? (bench ??= buildParkBench())
      : kind === "bin"
        ? (bin ??= buildParkBin())
        : kind === "shade-tree"
          ? yield* growParkShadeTree(value)
          : kind === "ornamental-tree"
            ? buildParkOrnamentalTree(value)
            : kind === "apple-tree"
              ? buildParkAppleTree(value)
              : kind === "shrub"
                ? buildParkShrub(value)
                : buildParkFlowerBed(value);
  yield;
  // A piece stands on its box's base.
  const { x, z } = object.transform.position;
  const base = object.transform.position.y - size.y / 2;
  for (const finish of PARK_FINISHES) {
    const target = meshes[finish];
    const indices = kind === "shade-tree" && finish === "boughs" ? crowns : target.indices;
    const source = geometry.meshes[finish];
    const first = target.positions.length / 3;
    const { positions, normals } = source;
    for (let i = 0; i < positions.length; i += 3) {
      if (i > 0 && i % (3 * PLACED_A_PART) === 0) yield;
      target.positions.push(
        positions[i]! * cos + positions[i + 2]! * sin + x,
        positions[i + 1]! + base,
        -positions[i]! * sin + positions[i + 2]! * cos + z,
      );
      target.normals.push(
        normals[i]! * cos + normals[i + 2]! * sin,
        normals[i + 1]!,
        -normals[i]! * sin + normals[i + 2]! * cos,
      );
    }
    for (const index of source.indices) indices.push(first + index);
    for (const value of source.colors!) target.colors!.push(value);
    for (const value of source.uvs!) target.uvs!.push(value);
  }
  for (const box of geometry.colliders) {
    const [cx, cy, cz] = box.center;
    colliders.push({
      halfExtents: box.halfExtents,
      id: object.id,
      position: [cx * cos + cz * sin + x, cy + base, -cx * sin + cz * cos + z],
      tree: kind === "shade-tree" || kind === "ornamental-tree" || kind === "apple-tree",
      yaw: (angle * 180) / Math.PI,
    });
  }
}

/** A course direction in a piece's own frame, turned by its yaw. */
function toPiece(direction: { x: number; y: number; z: number }, cos: number, sin: number): V {
  return [direction.x * cos - direction.z * sin, direction.y, direction.x * sin + direction.z * cos];
}

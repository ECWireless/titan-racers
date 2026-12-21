import { getEnclosureFrame } from "../enclosure/island-three";
import { rotateByEulerAngles, type CourseDocument } from "./course-document";
import {
  buildParkAppleTree,
  buildParkBench,
  buildParkBin,
  buildParkFlowerBed,
  buildParkOrnamentalTree,
  buildParkRoseClimber,
  buildParkShadeTree,
  buildParkShrub,
  createEmptyParkMeshes,
  PARK_FINISHES,
  type ParkGeometry,
} from "./course-park-geometry";
import { hashString } from "./course-math";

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
 * with the park (buildParkRoseClimber), and its own blooms and leaves with
 * the model.
 */
const ROSE_PERGOLA = "rose-pergola";

let bench: ParkGeometry | undefined;
let bin: ParkGeometry | undefined;
let cached:
  | {
      document: CourseDocument;
      key: string;
      objects: CourseDocument["objects"];
      /** How many of `objects` stand in `geometry`. */
      built: number;
      geometry: CourseParkGeometry;
    }
  | undefined;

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
 * Builds more of a course's park, a piece at a time for up to `budgetMs`,
 * and returns it once every piece stands: null until then. A race grows
 * its park this way, over the frames behind its loading screen, and home's
 * warm-up before it. Only the last document asked for keeps its progress,
 * so two courses grown in turns would each start over.
 */
export function growCourseParkGeometry(
  document: CourseDocument,
  budgetMs: number,
) {
  if (cached?.document !== document) {
    const objects = document.objects.filter((object) => object.park || object.model === ROSE_PERGOLA);
    // The rose leans to the enclosure's sun.
    const key = JSON.stringify([document.enclosure, objects]);
    if (cached?.key === key) {
      cached.document = document;
    } else {
      cached = {
        document,
        key,
        objects,
        built: 0,
        geometry: { meshes: createEmptyParkMeshes(), crowns: [], colliders: [] },
      };
    }
  }
  const { objects, geometry } = cached;
  const until = performance.now() + budgetMs;
  while (cached.built < objects.length) {
    addParkPiece(geometry, objects[cached.built]!, cached.document);
    cached.built++;
    if (performance.now() >= until) break;
  }
  return cached.built === objects.length ? geometry : null;
}

function addParkPiece(
  { meshes, crowns, colliders }: CourseParkGeometry,
  object: CourseDocument["objects"][number],
  document: CourseDocument,
) {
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
    ? buildParkRoseClimber(value, toPiece(getEnclosureFrame(document.enclosure).sunDirection(), cos, sin))
    : kind === "bench"
      ? (bench ??= buildParkBench())
      : kind === "bin"
        ? (bin ??= buildParkBin())
        : kind === "shade-tree"
          ? buildParkShadeTree(value)
          : kind === "ornamental-tree"
            ? buildParkOrnamentalTree(value)
            : kind === "apple-tree"
              ? buildParkAppleTree(value)
              : kind === "shrub"
                ? buildParkShrub(value)
                : buildParkFlowerBed(value);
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

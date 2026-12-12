import {
  isCourseBuildingKit,
  rotateByEulerAngles,
  type CourseDocument,
} from "./course-document";
import {
  buildHouseRowHouse,
  buildHouseRowShell,
  createEmptyKitMeshes,
  KIT_FINISHES,
  planHouseRow,
  type HouseRowPlan,
  type KitCollider,
  type KitMeshes,
  type KitShadowData,
} from "./course-building-kit-geometry";

type V = [number, number, number];

/**
 * Kit buildings group into street blocks this size, each culled alone. The
 * grid is offset half a block, so a street along a course axis keeps both
 * its sides in one block.
 */
const KIT_BLOCK = 60;

export type CourseKitBlock = { key: string; meshes: KitMeshes };
export type CourseKitGeometry = {
  /** One set of meshes per street block, one mesh per material. */
  blocks: CourseKitBlock[];
  /** Every building's shadow stand-in, as one mesh. */
  standIn: KitShadowData;
  colliders: Array<{ halfExtents: V; id: string; position: V; yaw: number }>;
};

type Unit = { object: CourseDocument["objects"][number]; plan: HouseRowPlan; house: number | null };

let cached:
  | {
      document: CourseDocument;
      key: string;
      units: Unit[];
      built: number;
      geometry: CourseKitGeometry;
    }
  | undefined;

/**
 * A course's kit buildings in place, merged by material and street block,
 * with their shadow stand-ins and colliders: course-trees.ts draws them.
 * Built once per page for the last document asked for, and shared by the
 * editor and the race; callers read it and never change it.
 */
export function getCourseKitGeometry(document: CourseDocument) {
  return growCourseKitGeometry(document, Infinity)!;
}

/**
 * Builds more of a course's kit buildings, a house at a time for up to
 * `budgetMs`, and returns them once every one stands: null until then.
 * Only the last document asked for keeps its progress.
 */
export function growCourseKitGeometry(document: CourseDocument, budgetMs: number) {
  if (cached?.document !== document) {
    const objects = document.objects.filter(isCourseBuildingKit);
    const key = JSON.stringify(objects);
    if (cached?.key === key) {
      cached.document = document;
    } else {
      const units: Unit[] = [];
      for (const object of objects) {
        if (object.visual.shape !== "box") continue;
        const plan = planHouseRow(object.visual.scale, object.id);
        plan.houses.forEach((_, house) => units.push({ object, plan, house }));
        units.push({ object, plan, house: null });
      }
      cached = {
        document,
        key,
        units,
        built: 0,
        geometry: { blocks: [], standIn: { positions: [], normals: [], indices: [] }, colliders: [] },
      };
    }
  }
  const { units, geometry } = cached;
  const until = performance.now() + budgetMs;
  while (cached.built < units.length) {
    addUnit(geometry, units[cached.built]!);
    cached.built++;
    if (performance.now() >= until) break;
  }
  return cached.built === units.length ? geometry : null;
}

function addUnit(geometry: CourseKitGeometry, { object, plan, house }: Unit) {
  const meshes = createEmptyKitMeshes();
  const colliders: KitCollider[] = [];
  const standIn: KitShadowData = { positions: [], normals: [], indices: [] };
  if (house === null) buildHouseRowShell(plan, meshes, standIn);
  else buildHouseRowHouse(plan, house, meshes, colliders);
  // The editor can express an upright yaw as (180, 180 - y, 180).
  const right = rotateByEulerAngles(object.transform.rotation, { x: 1, y: 0, z: 0 });
  const angle = Math.atan2(-right.z, right.x);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const { x, z } = object.transform.position;
  const base = object.transform.position.y - plan.eaves / 2;
  const place = (px: number, py: number, pz: number): V => [
    px * cos + pz * sin + x,
    py + base,
    -px * sin + pz * cos + z,
  ];
  const turn = (nx: number, ny: number, nz: number): V => [
    nx * cos + nz * sin,
    ny,
    -nx * sin + nz * cos,
  ];
  const key = `${Math.floor(x / KIT_BLOCK + 0.5)}:${Math.floor(z / KIT_BLOCK + 0.5)}`;
  let block = geometry.blocks.find((candidate) => candidate.key === key);
  if (!block) {
    block = { key, meshes: createEmptyKitMeshes() };
    geometry.blocks.push(block);
  }
  for (const finish of KIT_FINISHES) {
    const source = meshes[finish];
    const target = block.meshes[finish];
    const first = target.positions.length / 3;
    const { positions, normals } = source;
    for (let i = 0; i < positions.length; i += 3) {
      target.positions.push(...place(positions[i]!, positions[i + 1]!, positions[i + 2]!));
      target.normals.push(...turn(normals[i]!, normals[i + 1]!, normals[i + 2]!));
    }
    for (const index of source.indices) target.indices.push(first + index);
    for (const value of source.colors) target.colors.push(value);
    for (const value of source.uvs) target.uvs.push(value);
    for (const value of source.uvs1) target.uvs1.push(value);
  }
  const shadow = geometry.standIn;
  const first = shadow.positions.length / 3;
  for (let i = 0; i < standIn.positions.length; i += 3) {
    shadow.positions.push(...place(standIn.positions[i]!, standIn.positions[i + 1]!, standIn.positions[i + 2]!));
    shadow.normals.push(...turn(standIn.normals[i]!, standIn.normals[i + 1]!, standIn.normals[i + 2]!));
  }
  for (const index of standIn.indices) shadow.indices.push(first + index);
  for (const box of colliders) {
    geometry.colliders.push({
      halfExtents: box.halfExtents,
      id: object.id,
      position: place(...box.center),
      yaw: (angle * 180) / Math.PI,
    });
  }
}

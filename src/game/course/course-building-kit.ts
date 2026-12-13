import {
  isDrawnByCourseKit,
  rotateByEulerAngles,
  type CourseDocument,
} from "./course-document";
import {
  buildHouseRowHouse,
  buildHouseRowShell,
  createEmptyKitMeshes,
  createEmptyKitShadow,
  KIT_FINISHES,
  planHouseRow,
  stream,
  type KitCollider,
  type KitMeshes,
  type KitShadowData,
} from "./course-building-kit-geometry";
import {
  buildHall,
  buildLeanTo,
  buildMarketStall,
  buildTurret,
  buildWorkshop,
  KIT_AWNINGS,
  planHall,
  planLeanTo,
  planMarketStall,
  planTurret,
  planWorkshop,
  type KitAwning,
} from "./course-building-kit-pieces";
import { getCourseModelMesh } from "./course-model-meshes";

type V = [number, number, number];

/**
 * Kit buildings group into street blocks this size, each culled alone. The
 * grid is offset half a block, so a street along a course axis keeps both
 * its sides in one block.
 */
const KIT_BLOCK = 60;

/** The suffix of an overhead piece's block key, and its entities' names. */
export const KIT_OVERHEAD = ":overhead";
export type CourseKitBlock = { key: string; meshes: KitMeshes };
export type CourseKitGeometry = {
  /** One set of meshes per street block, one mesh per material. */
  blocks: CourseKitBlock[];
  /** Every building's shadow stand-in, as one mesh. */
  standIn: KitShadowData;
  colliders: Array<{ halfExtents: V; id: string; position: V; yaw: number }>;
};

type Built = { meshes: KitMeshes; colliders: KitCollider[]; standIn: KitShadowData };
/**
 * A piece of building work: a house of a row, a row's shell, or a whole
 * smaller piece; or a modelled object, placed about its box's centre by
 * the object's full rotation.
 */
type Unit = { object: CourseDocument["objects"][number]; build: () => Built; turned?: true };

/** Stalls nearer than this are neighbours, whose awnings differ. */
const STALL_NEIGHBOUR = 4;

/**
 * Each market stall's awning: its own choice, unless a stall nearer than
 * STALL_NEIGHBOUR, earlier in the course, already has it; then the next
 * one free.
 */
export function getCourseStallAwnings(document: CourseDocument) {
  const awnings = new Map<string, KitAwning>();
  const placed: Array<{ x: number; z: number; awning: KitAwning }> = [];
  for (const object of document.objects) {
    if (object.kit !== "market-stall" || object.visual.shape !== "box") continue;
    const { x, z } = object.transform.position;
    const near = placed.filter((stall) => Math.hypot(stall.x - x, stall.z - z) < STALL_NEIGHBOUR);
    const own = planMarketStall(object.visual.scale, object.id).awning;
    const start = KIT_AWNINGS.indexOf(own);
    const awning =
      KIT_AWNINGS.map((_, k) => KIT_AWNINGS[(start + k) % KIT_AWNINGS.length]!).find(
        (candidate) => !near.some((stall) => stall.awning === candidate),
      ) ?? own;
    placed.push({ x, z, awning });
    awnings.set(object.id, awning);
  }
  return awnings;
}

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
 * Builds more of a course's kit buildings and modelled objects in place,
 * merged by material and street block, with their shadow stand-ins and
 * colliders (course-trees.ts draws them), a house or piece at a time for up
 * to `budgetMs`, and returns them once every one stands: null until then.
 * Only the last document asked for keeps its progress; callers read the
 * result and never change it.
 */
export function growCourseKitGeometry(document: CourseDocument, budgetMs: number) {
  if (cached?.document !== document) {
    const objects = document.objects.filter(isDrawnByCourseKit);
    const key = JSON.stringify(objects);
    if (cached?.key === key) {
      cached.document = document;
    } else {
      const units: Unit[] = [];
      const awnings = getCourseStallAwnings(document);
      for (const object of objects) {
        if (object.visual.shape !== "box") continue;
        const size = object.visual.scale;
        const model = object.model;
        if (model) {
          units.push({
            object,
            turned: true,
            build: () => {
              const { meshes, standIn } = getCourseModelMesh(model);
              // Each placed object adds its own seed to its mineral finish's code.
              const seed = Math.min(stream(object.id, "seed")(), 0.998);
              const mineral = {
                ...meshes.mineral,
                uvs1: meshes.mineral.uvs1.map((value, i) => (i % 2 === 0 ? value + seed : value)),
              };
              return { meshes: { ...meshes, mineral }, standIn, colliders: [] };
            },
          });
          continue;
        }
        const piece = (build: () => { meshes: KitMeshes; standIn: KitShadowData }) =>
          units.push({ object, build: () => ({ ...build(), colliders: [] }) });
        switch (object.kit) {
          case "house-row": {
            const plan = planHouseRow(size, object.id);
            plan.houses.forEach((_, house) =>
              units.push({
                object,
                build: () => {
                  const built = { meshes: createEmptyKitMeshes(), colliders: [], standIn: createEmptyKitShadow() };
                  buildHouseRowHouse(plan, house, built.meshes, built.colliders);
                  return built;
                },
              }),
            );
            units.push({
              object,
              build: () => {
                const built = { meshes: createEmptyKitMeshes(), colliders: [], standIn: createEmptyKitShadow() };
                buildHouseRowShell(plan, built.meshes, built.standIn);
                return built;
              },
            });
            break;
          }
          case "workshop":
            piece(() => buildWorkshop(planWorkshop(size, object.id)));
            break;
          case "hall":
            piece(() => buildHall(planHall(size, object.id)));
            break;
          case "turret":
            piece(() => buildTurret(planTurret(size, object.id)));
            break;
          case "lean-to":
            piece(() => buildLeanTo(planLeanTo(size, object.id)));
            break;
          case "market-stall": {
            const awning = awnings.get(object.id);
            piece(() => buildMarketStall(planMarketStall(size, object.id, awning)));
            break;
          }
        }
      }
      cached = {
        document,
        key,
        units,
        built: 0,
        geometry: { blocks: [], standIn: createEmptyKitShadow(), colliders: [] },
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

function addUnit(geometry: CourseKitGeometry, { object, build, turned }: Unit) {
  const { meshes, colliders, standIn } = build();
  // The editor can express an upright yaw as (180, 180 - y, 180).
  const right = rotateByEulerAngles(object.transform.rotation, { x: 1, y: 0, z: 0 });
  const angle = Math.atan2(-right.z, right.x);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const { x, y, z } = object.transform.position;
  const base = y - (object.visual.shape === "box" ? object.visual.scale.y / 2 : 0);
  const rotation = object.transform.rotation;
  const rotate = (px: number, py: number, pz: number) => {
    const p = rotateByEulerAngles(rotation, { x: px, y: py, z: pz });
    return [p.x, p.y, p.z] as V;
  };
  const place = turned
    ? (px: number, py: number, pz: number): V => {
        const p = rotate(px, py, pz);
        return [p[0] + x, p[1] + y, p[2] + z];
      }
    : (px: number, py: number, pz: number): V => [
        px * cos + pz * sin + x,
        py + base,
        -px * sin + pz * cos + z,
      ];
  const turn = turned
    ? rotate
    : (nx: number, ny: number, nz: number): V => [
        nx * cos + nz * sin,
        ny,
        -nx * sin + nz * cos,
      ];
  // An overhead piece (a hall's roof) draws apart, so the editor can hide it with the roofs.
  const key = `${Math.floor(x / KIT_BLOCK + 0.5)}:${Math.floor(z / KIT_BLOCK + 0.5)}${object.overhead ? KIT_OVERHEAD : ""}`;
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

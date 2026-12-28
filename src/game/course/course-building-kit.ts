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
  glowingCoat,
  KIT_LINING_GLOW,
  mergeKitMeshesInParts,
  mergeKitShadow,
  placeKitLights,
  planArchHouse,
  planHouseRow,
  polygon,
  stream,
  type KitFinish,
  type KitMeshes,
  type KitShadowData,
} from "./course-building-kit-geometry";
import {
  buildHall,
  buildLeanTo,
  buildMarketStall,
  buildTurret,
  buildWorkshop,
  buildYardWall,
  getWorkshopBackBays,
  KIT_AWNINGS,
  planHall,
  planLeanTo,
  planMarketStall,
  planTurret,
  planWorkshop,
  planYardWall,
  type WorkshopRunOn,
  type KitAwning,
} from "./course-building-kit-pieces";
import { buildCottage, planCottage, type CottageKind } from "./course-building-kit-cottage";
import { type CourseModel } from "./course-models";
import { getCourseModelMesh } from "./course-model-meshes";
import {
  isKitLampLit,
  isVillageLantern,
  type KitLight,
  VILLAGE_LANTERN_GLASS,
  VILLAGE_LANTERNS,
  type VillageLanternModel,
} from "./course-village-lamps";
import { growLast, type Parts } from "../runtime/keep-last";

type V = [number, number, number];

/**
 * Kit buildings group into street blocks this size, each culled alone. The
 * grid is offset half a block, so a street along a course axis keeps both
 * its sides in one block.
 */
const KIT_BLOCK = 60;

/** The suffix of an overhead piece's block key, and its entities' names. */
export const KIT_OVERHEAD = ":overhead";
/**
 * The suffix of the block key of the models standing indoors, which draw
 * apart in the room's light (course-trees.ts) and cast no sun shadow.
 */
export const KIT_INDOORS = ":indoors";
export type CourseKitBlock = { key: string; meshes: KitMeshes };
export type CourseKitGeometry = {
  /** One set of meshes per street block, one mesh per material. */
  blocks: CourseKitBlock[];
  /** Every building's shadow stand-in, as one mesh. */
  standIn: KitShadowData;
  /** The lights its lit lamps and windows stand, placed (course-light-pools.ts lays their pools). */
  lights: KitLight[];
};

type Built = { meshes: KitMeshes; standIn: KitShadowData; lights?: KitLight[] };
/**
 * A piece of building work: a house of a row, a row's shell, or a whole
 * smaller piece; or a modelled object, placed about its box's centre by
 * the object's full rotation.
 */
type Unit = {
  object: CourseDocument["objects"][number];
  build: () => Built;
  turned?: true;
  seed?: number;
  /** Where its street block is found, if not at its own middle. */
  blockAt?: { x: number; z: number };
};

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

/**
 * Where workshops of one height stand end to end with their fronts (or
 * backs) in one line, each one's capping along it runs on into the next's:
 * turning the corner, the two would overlap in one plane and flicker. The
 * cappings along the walls they share are left to overlap, out of sight
 * under whatever roofs the pair, and those end walls have no window.
 */
function getWorkshopRunOns(objects: CourseDocument["objects"]) {
  type Face = { id: string; side: keyof WorkshopRunOn; from: V; to: V; out: V; top: number };
  const faces: Face[] = [];
  for (const object of objects) {
    if (object.kit !== "workshop" || object.visual.shape !== "box") continue;
    const { x, z } = object.visual.scale;
    const at = (px: number, pz: number) => {
      const p = rotateByEulerAngles(object.transform.rotation, { x: px, y: 0, z: pz });
      return [p.x + object.transform.position.x, 0, p.z + object.transform.position.z] as V;
    };
    const out = rotateByEulerAngles(object.transform.rotation, { x: 0, y: 0, z: 1 });
    // Each wall from its start (u 0) to its end, seen from outside.
    const top = object.transform.position.y + object.visual.scale.y / 2;
    faces.push({ id: object.id, side: "front", from: at(-x / 2, z / 2), to: at(x / 2, z / 2), out: [out.x, 0, out.z], top });
    faces.push({ id: object.id, side: "back", from: at(x / 2, -z / 2), to: at(-x / 2, -z / 2), out: [-out.x, 0, -out.z], top });
  }
  const runOns = new Map<string, WorkshopRunOn>();
  const runOn = (id: string) => {
    let found = runOns.get(id);
    if (!found) runOns.set(id, (found = { front: [false, false], back: [false, false] }));
    return found;
  };
  for (const a of faces) {
    for (const b of faces) {
      if (
        a.id !== b.id &&
        Math.abs(a.top - b.top) < 1e-3 &&
        Math.hypot(a.to[0] - b.from[0], a.to[2] - b.from[2]) < 1e-3 &&
        a.out[0] * b.out[0] + a.out[2] * b.out[2] > 0.9999
      ) {
        runOn(a.id)[a.side][1] = true;
        runOn(b.id)[b.side][0] = true;
      }
    }
  }
  return runOns;
}

/**
 * Under each workshop's back lamps (getWorkshopBackBays): the highest top
 * of any drivable box a vertical line meets across the lamp's reach (0.14 m
 * either side of the bay's centre, out to 0.45 m from the wall), above the
 * workshop's foot, however high (a deck climbing past a lamp blocks it as
 * surely as one below it); null where there is none. A
 * scaffold deck along a back wall keeps its lamps up out of a chase
 * camera's way (planWorkshop).
 */
export function getWorkshopBackDecks(objects: CourseDocument["objects"]) {
  type Deck = { centre: { x: number; y: number; z: number }; axes: Array<{ x: number; y: number; z: number }>; half: [number, number, number] };
  const found = new Map<string, Array<number | null>>();
  if (!objects.some((object) => object.kit === "workshop")) return found;
  const decks: Deck[] = [];
  for (const object of objects) {
    const collision = object.collision;
    if (collision?.role !== "drivable-surface" || collision.shape !== "box") continue;
    if (Object.values(collision.offset.rotation).some((angle) => angle !== 0)) continue;
    const { rotation, position } = object.transform;
    const axes = [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }].map((axis) => rotateByEulerAngles(rotation, axis));
    const offset = rotateByEulerAngles(rotation, collision.offset.position);
    const { x, y, z } = collision.halfExtents;
    decks.push({ centre: { x: position.x + offset.x, y: position.y + offset.y, z: position.z + offset.z }, axes, half: [x, y, z] });
  }
  // Where a vertical line through (x, z) first meets a deck, from above.
  const topAt = (deck: Deck, x: number, z: number) => {
    const from = { x: x - deck.centre.x, y: 1e3 - deck.centre.y, z: z - deck.centre.z };
    let near = -Infinity;
    let far = Infinity;
    for (let i = 0; i < 3; i++) {
      const axis = deck.axes[i]!;
      const o = from.x * axis.x + from.y * axis.y + from.z * axis.z;
      const d = -axis.y;
      const h = deck.half[i]!;
      if (Math.abs(d) < 1e-12) {
        if (Math.abs(o) > h) return null;
        continue;
      }
      const t0 = (-h - o) / d;
      const t1 = (h - o) / d;
      near = Math.max(near, Math.min(t0, t1));
      far = Math.min(far, Math.max(t0, t1));
    }
    return near <= far && far >= 0 ? 1e3 - near : null;
  };
  for (const object of objects) {
    if (object.kit !== "workshop" || object.visual.shape !== "box") continue;
    const size = object.visual.scale;
    const foot = object.transform.position.y - size.y / 2;
    const at = (u: number, out: number) => {
      const p = rotateByEulerAngles(object.transform.rotation, { x: size.x / 2 - u, y: 0, z: -size.z / 2 - out });
      return { x: p.x + object.transform.position.x, z: p.z + object.transform.position.z };
    };
    const tops = getWorkshopBackBays(size).map((u) => {
      let top: number | null = null;
      for (const du of [-0.14, 0, 0.14]) {
        for (const out of [0.02, 0.22, 0.45]) {
          const { x, z } = at(u + du, out);
          for (const deck of decks) {
            const y = topAt(deck, x, z);
            if (y !== null && (top === null || y > top)) top = y;
          }
        }
      }
      return top === null ? null : Math.round((top - foot) * 1e4) / 1e4;
    });
    if (tops.some((top) => top !== null)) found.set(object.id, tops);
  }
  return found;
}

type CourseObject = CourseDocument["objects"][number];
const isCottage = (object: CourseObject): object is CourseObject & { kit: CottageKind } =>
  object.kit === "cottage" || object.kit === "open-cottage";

/** A cottage's place in its row: what it takes from it, and where the row ends at its right. */
export type CourseCottageRowPlace = {
  /**
   * Its place: the row's left-hand (local −X) end cottage's, its middle
   * along its front in whole fronts, then one more for each cottage along
   * the row, so neighbors' places always differ by one.
   */
  place: number;
  /** Its wash, round the four washes by its place: side by side, never one. */
  wash: number;
  /** Its front door's paint, Sage on an even place and Steel on an odd one. */
  frontPaint: "sage" | "steel";
  /** The middle of the row's right-hand (local +X) end cottage, whose street block the row draws in. */
  end: { x: number; z: number };
};

/**
 * Each cottage's place in its row, by ID: the cottages standing side by
 * side with it, gable to gable (getCourseCottageNeighbors), walked from
 * the row's left end to its right. A cottage alone is a row of one.
 */
export function getCourseCottageRows(objects: readonly CourseObject[]) {
  const adjoining = getCourseCottageAdjoining(objects);
  const cottages = objects.filter((object) => isCottage(object) && object.visual.shape === "box");
  // The cottage against a gable, if it stands against this one at its other gable too.
  const next = (id: string, end: 0 | 1) => {
    const other = adjoining.get(id)?.[end];
    return other !== undefined && adjoining.get(other)?.[end === 0 ? 1 : 0] === id ? other : undefined;
  };
  const places = new Map<string, CourseCottageRowPlace>();
  for (const object of cottages) {
    if (places.has(object.id)) continue;
    // Walk to the row's left end, then along it to its right.
    let first = object.id;
    for (let guard = 0, left = next(first, 0); left && guard < cottages.length; guard++, left = next(first, 0)) first = left;
    let row: string[] = [];
    for (let id: string | undefined = first; id && !row.includes(id); id = next(id, 1)) row.push(id);
    // Should the walk ever miss the cottage it started from, that one is a row of its own.
    if (!row.includes(object.id)) {
      first = object.id;
      row = [object.id];
    }
    const { x, z } = cottages.find((each) => each.id === row.at(-1))!.transform.position;
    const left = cottages.find((each) => each.id === first)!;
    const along = rotateByEulerAngles(left.transform.rotation, { x: 1, y: 0, z: 0 });
    const width = left.visual.shape === "box" ? left.visual.scale.x : 1;
    const start = Math.round((left.transform.position.x * along.x + left.transform.position.z * along.z) / width);
    row.forEach((id, index) => {
      // A cottage the walk reached already, in a ring of them, keeps its place.
      if (places.has(id)) return;
      const place = start + index;
      const even = ((place % 2) + 2) % 2 === 0;
      places.set(id, { place, wash: ((place % 4) + 4) % 4, frontPaint: even ? "sage" : "steel", end: { x, z } });
    });
  }
  return places;
}

/**
 * Which of each cottage's gables (its left, local −X, and its right)
 * another cottage stands against: a gable of the other's in the same
 * plane, facing it, along at least half of the shorter of the two.
 */
export function getCourseCottageNeighbors(objects: readonly CourseObject[]) {
  const adjoined = new Map<string, [boolean, boolean]>();
  for (const [id, [left, right]] of getCourseCottageAdjoining(objects)) adjoined.set(id, [left !== undefined, right !== undefined]);
  return adjoined;
}

/**
 * The cottage standing against each cottage's gables (its left, local −X,
 * and its right), by ID: of those whose gable is in the same plane, facing
 * it, along at least half of the shorter of the two, the one sharing the
 * most of it.
 */
function getCourseCottageAdjoining(objects: readonly CourseObject[]) {
  type Gable = { id: string; end: 0 | 1; at: V; out: V; along: V; length: number };
  const gables: Gable[] = [];
  for (const object of objects) {
    if (!isCottage(object) || object.visual.shape !== "box") continue;
    const { x, z } = object.visual.scale;
    const { position, rotation } = object.transform;
    const right = rotateByEulerAngles(rotation, { x: 1, y: 0, z: 0 });
    const back = rotateByEulerAngles(rotation, { x: 0, y: 0, z: 1 });
    ([0, 1] as const).forEach((end) => {
      const sign = end === 0 ? -1 : 1;
      gables.push({
        id: object.id,
        end,
        at: [position.x + (sign * right.x * x) / 2, 0, position.z + (sign * right.z * x) / 2],
        out: [sign * right.x, 0, sign * right.z],
        along: [back.x, 0, back.z],
        length: z,
      });
    });
  }
  const adjoining = new Map<string, [string | undefined, string | undefined]>();
  for (const a of gables) {
    const ids = adjoining.get(a.id) ?? [undefined, undefined];
    adjoining.set(a.id, ids);
    let most = -Infinity;
    for (const b of gables) {
      if (a.id === b.id || a.out[0] * b.out[0] + a.out[2] * b.out[2] > -0.9999) continue;
      const apart: V = [b.at[0] - a.at[0], 0, b.at[2] - a.at[2]];
      if (Math.abs(apart[0] * a.out[0] + apart[2] * a.out[2]) > 1e-3) continue;
      // Their spans along the gable's plane, from a's middle.
      const offset = apart[0] * a.along[0] + apart[2] * a.along[2];
      const shared = Math.min(a.length / 2, offset + b.length / 2) - Math.max(-a.length / 2, offset - b.length / 2);
      if (shared >= Math.min(a.length, b.length) / 2 - 1e-6 && shared > most) {
        most = shared;
        ids[a.end] = b.id;
      }
    }
  }
  return adjoining;
}

/**
 * Builds more of a course's kit buildings and modelled objects in place,
 * merged by material and street block, with their shadow stand-ins
 * (course-trees.ts draws them), a part of a house or piece at a time for up
 * to `budgetMs`, and returns them once every one stands: null until then.
 * The last two documents asked for keep theirs, one for each of the courses
 * a back road joins; callers read the result and never change it.
 */
export function growCourseKitGeometry(document: CourseDocument, budgetMs: number) {
  return growKit([document], budgetMs) ?? null;
}

const growKit = growLast(2, {
  *grow(document: CourseDocument) {
    const objects = document.objects.filter(isDrawnByCourseKit);
    const { mirrorAngle } = document.enclosure;
    const backDecks = getWorkshopBackDecks(document.objects);
    const units: Unit[] = [];
    const awnings = getCourseStallAwnings(document);
    const runOns = getWorkshopRunOns(objects);
    yield;
    const neighbors = getCourseCottageNeighbors(objects);
    const rows = getCourseCottageRows(objects);
    yield;
    for (const object of objects) {
      if (object.visual.shape !== "box") continue;
      const size = object.visual.scale;
      const model = object.model;
      if (model) {
        units.push({
          object,
          turned: true,
          build: () => dressCourseModelLamp(model, object.id),
          // Each placed object adds its own seed to its mineral finish's code.
          seed: Math.min(stream(object.id, "seed")(), 0.998),
        });
        continue;
      }
      const piece = (build: () => Built) => units.push({ object, build });
      switch (object.kit) {
        case "house-row":
        case "arch-house": {
          const plan = object.kit === "arch-house" ? planArchHouse(size, object.id) : planHouseRow(size, object.id);
          plan.houses.forEach((_, house) =>
            units.push({
              object,
              build: () => {
                const built = { meshes: createEmptyKitMeshes(), standIn: createEmptyKitShadow(), lights: [] };
                buildHouseRowHouse(plan, house, built.meshes, built.lights);
                return built;
              },
            }),
          );
          units.push({
            object,
            build: () => {
              const built = { meshes: createEmptyKitMeshes(), standIn: createEmptyKitShadow() };
              buildHouseRowShell(plan, built.meshes, built.standIn);
              return built;
            },
          });
          break;
        }
        case "workshop":
          piece(() => buildWorkshop(planWorkshop(size, object.id, backDecks.get(object.id)), runOns.get(object.id)));
          break;
        case "hall":
          piece(() => buildHall(planHall(size, object.id)));
          break;
        case "turret":
          // Its hand stands where the sun does: overhead, at noon, with the
          // mirror at 45°, and moving twice as far as the mirror.
          piece(() => buildTurret(planTurret(size, object.id, ((2 * mirrorAngle - 90) * Math.PI) / 180)));
          break;
        case "lean-to":
          piece(() => buildLeanTo(planLeanTo(size, object.id)));
          break;
        case "yard-wall":
          piece(() => buildYardWall(planYardWall(size, object.id)));
          break;
        case "market-stall": {
          const awning = awnings.get(object.id);
          piece(() => buildMarketStall(planMarketStall(size, object.id, awning)));
          break;
        }
        case "cottage":
        case "open-cottage": {
          const kind = object.kit;
          // Every cottage has its place (getCourseCottageRows); without one it would plan by its ID alone.
          const place = rows.get(object.id);
          const options = { wash: place?.wash, frontPaint: place?.frontPaint, adjoined: neighbors.get(object.id) };
          // A row of cottages draws in one street block, its right-hand
          // end's (as its pipes and stacks stand at their right-hand
          // ends), so a row across a block's edge adds no second set of
          // meshes.
          units.push({ object, build: () => buildCottage(planCottage(kind, size, object.id, options)), blockAt: place?.end });
          break;
        }
      }
    }
    // Each model's mesh is read from its file the first time it is asked for.
    for (const model of new Set(units.flatMap(({ object }) => object.model ?? []))) {
      yield;
      getCourseModelMesh(model);
    }
    yield;
    gatherModelsBesideBuildings(units);
    const geometry: CourseKitGeometry = { blocks: [], standIn: createEmptyKitShadow(), lights: [] };
    for (const unit of units) {
      yield;
      yield* addUnit(geometry, unit);
    }
    return geometry;
  },
  key: (document) =>
    JSON.stringify([document.enclosure.mirrorAngle, document.objects.filter(isDrawnByCourseKit), [...getWorkshopBackDecks(document.objects)]]),
});

/**
 * How near a street block holding models alone a model in a block with
 * buildings may stand and be drawn with that block's models instead.
 */
const KIT_BESIDE = KIT_BLOCK / 5;

/**
 * A block is culled whole, by one box round everything in it: a few models
 * standing out past its buildings, beside a block of models alone, stretch
 * its box over ground where nothing of its own stands, and its buildings
 * draw in views that never see them. So a model in a block with buildings
 * that stands outside its buildings' plan, within `KIT_BESIDE` of the
 * models of a neighbouring block with no buildings that already draws every
 * finish the model needs, joins that block (the nearest, if two; of two as
 * near, the one at lesser x, then lesser z), which costs no draw. A model
 * among its block's buildings stays with them. Each block's reach and finishes are
 * measured from its own pieces alone, so the rule never chains. Plans take
 * all eight corners of a model's box, so one tilted reaches as far as it
 * does. Models indoors or overhead draw apart and stay.
 */
function gatherModelsBesideBuildings(units: Unit[]) {
  const square = ({ x, z }: { x: number; z: number }) => [Math.floor(x / KIT_BLOCK + 0.5), Math.floor(z / KIT_BLOCK + 0.5)] as const;
  const keyOf = (unit: Unit) => square(unit.blockAt ?? unit.object.transform.position).join(":");
  const apart = (unit: Unit) => unit.object.overhead || unit.object.indoors;
  const plan = ({ object }: Unit) => {
    const { position, rotation } = object.transform;
    const size = object.visual.shape === "box" ? object.visual.scale : { x: 0, y: 0, z: 0 };
    const corners = [-1, 1].flatMap((a) =>
      [-1, 1].flatMap((b) =>
        [-1, 1].map((c) => rotateByEulerAngles(rotation, { x: (a * size.x) / 2, y: (b * size.y) / 2, z: (c * size.z) / 2 })),
      ),
    );
    return {
      x: [Math.min(...corners.map((p) => p.x)) + position.x, Math.max(...corners.map((p) => p.x)) + position.x],
      z: [Math.min(...corners.map((p) => p.z)) + position.z, Math.max(...corners.map((p) => p.z)) + position.z],
    };
  };
  // The finishes a model's mesh draws in.
  const finishesOf = ({ object }: Unit) => {
    const { meshes } = getCourseModelMesh(object.model!);
    return (Object.keys(meshes) as KitFinish[]).filter((finish) => meshes[finish].indices.length > 0);
  };
  type Plan = { x: number[]; z: number[]; at: { x: number; z: number }; finishes: Set<KitFinish> };
  const grow = (plans: Map<string, Plan>, key: string, unit: Unit) => {
    const { x, z } = plan(unit);
    const found = plans.get(key);
    const [sx, sz] = square(unit.blockAt ?? unit.object.transform.position);
    const finishes = unit.object.model ? finishesOf(unit) : [];
    if (!found) plans.set(key, { x: [...x], z: [...z], at: { x: sx * KIT_BLOCK, z: sz * KIT_BLOCK }, finishes: new Set(finishes) });
    else {
      found.x = [Math.min(found.x[0]!, x[0]!), Math.max(found.x[1]!, x[1]!)];
      found.z = [Math.min(found.z[0]!, z[0]!), Math.max(found.z[1]!, z[1]!)];
      finishes.forEach((finish) => found.finishes.add(finish));
    }
  };
  // Each block's buildings' plan, and each model-only block's models'.
  const buildings = new Map<string, Plan>();
  for (const unit of units) if (!unit.object.model && !apart(unit)) grow(buildings, keyOf(unit), unit);
  const alone = new Map<string, Plan>();
  for (const unit of units) if (unit.object.model && !apart(unit) && !buildings.has(keyOf(unit))) grow(alone, keyOf(unit), unit);
  if (alone.size === 0) return;
  for (const unit of units) {
    const own = buildings.get(keyOf(unit));
    if (!unit.object.model || apart(unit) || !own) continue;
    const { x, z } = plan(unit);
    const among = x[0]! >= own.x[0]! && x[1]! <= own.x[1]! && z[0]! >= own.z[0]! && z[1]! <= own.z[1]!;
    if (among) continue;
    const needs = finishesOf(unit);
    let nearest: { at: { x: number; z: number }; gap: number } | null = null;
    for (const block of alone.values()) {
      if (!needs.every((finish) => block.finishes.has(finish))) continue;
      const gap = Math.hypot(
        Math.max(0, block.x[0]! - x[1]!, x[0]! - block.x[1]!),
        Math.max(0, block.z[0]! - z[1]!, z[0]! - block.z[1]!),
      );
      if (gap > KIT_BESIDE) continue;
      // Of two as near, the block at lesser x, then z, whatever the objects' order.
      const nearer =
        !nearest ||
        gap < nearest.gap ||
        (gap === nearest.gap && (block.at.x < nearest.at.x || (block.at.x === nearest.at.x && block.at.z < nearest.at.z)));
      if (nearer) nearest = { at: block.at, gap };
    }
    if (nearest) unit.blockAt = nearest.at;
  }
}

function* addUnit(geometry: CourseKitGeometry, { object, build, turned, seed, blockAt }: Unit): Parts<void> {
  const { meshes, standIn, lights } = build();
  yield;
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
  // An overhead piece (a hall's roof) draws apart, so the editor can hide
  // it with the roofs; and a model indoors, in the room's light.
  const block = blockAt ?? { x, z };
  const key = `${Math.floor(block.x / KIT_BLOCK + 0.5)}:${Math.floor(block.z / KIT_BLOCK + 0.5)}${object.overhead ? KIT_OVERHEAD : object.indoors ? KIT_INDOORS : ""}`;
  let found = geometry.blocks.find((candidate) => candidate.key === key);
  if (!found) {
    found = { key, meshes: createEmptyKitMeshes() };
    geometry.blocks.push(found);
  }
  yield* mergeKitMeshesInParts(found.meshes, meshes, place, turn, { seed });
  // Nothing indoors is lit by the sun, so an indoor model casts no sun shadow.
  if (!object.indoors) mergeKitShadow(geometry.standIn, standIn, place, turn);
  if (lights?.length) placeKitLights(geometry.lights, lights, place, turn);
}

/**
 * A model's mesh, with what makes a lamp of it: a lantern's four panes of
 * glass, which the models leave open, pale by day and glowing at dusk; a lit
 * hall pendant's opal bowl glowing and its shade's lining lit by it; and the
 * light each stands. Any other model's mesh as it is, shared.
 */
function dressCourseModelLamp(model: CourseModel, id: string): Built {
  const source = getCourseModelMesh(model);
  const lantern = isVillageLantern(model);
  const pendant = model === "pendant-lamp" && isKitLampLit(id, "pendant");
  if (!lantern && !pendant) return source;
  const from = source.meshes.coat;
  const coat = {
    positions: from.positions.slice(),
    normals: from.normals.slice(),
    colors: from.colors.slice(),
    uvs: from.uvs.slice(),
    uvs1: from.uvs1.slice(),
    indices: from.indices.slice(),
  };
  const meshes = { ...source.meshes, coat };
  if (lantern) return { meshes, standIn: source.standIn, lights: [addLanternGlass(coat, model)] };
  // The pendant's opal glass is its one finish of this gloss; its shade's
  // white lining the one pale finish of the enamel's.
  const glass: number[] = [];
  for (let k = 0; k < coat.colors.length / 4; k++) {
    const gloss = coat.colors[4 * k + 3]!;
    if (Math.abs(gloss - PENDANT.opalGloss) < 0.005) {
      coat.uvs1[2 * k + 1] = 1;
      glass.push(k);
    } else if (Math.abs(gloss - PENDANT.liningGloss) < 0.005 && coat.colors[4 * k]! > 0.5) {
      coat.uvs1[2 * k + 1] = KIT_LINING_GLOW;
    }
  }
  const at = [0, 1, 2].map((axis) => glass.reduce((sum, k) => sum + coat.positions[3 * k + axis]!, 0) / Math.max(1, glass.length)) as V;
  return { meshes, standIn: source.standIn, lights: [{ kind: "pendant", at, pool: true }] };
}

/** The hall pendant's finishes, by gloss (blender/objects/pendant_lamp.py). */
const PENDANT = { opalGloss: 0.77, liningGloss: 0.58 };

/** A lantern's four panes, on its coat, and the light it stands, in its mesh's space. */
function addLanternGlass(coat: KitMeshes["coat"], model: VillageLanternModel): KitLight {
  const { offset, x, y, z } = VILLAGE_LANTERNS[model];
  const glass = glowingCoat(VILLAGE_LANTERN_GLASS.color, VILLAGE_LANTERN_GLASS.gloss, 1);
  const [y0, y1] = y;
  const [z0, z1] = z;
  const quad = [[0, 0], [1, 0], [1, 1], [0, 1]] as Array<[number, number]>;
  polygon(coat, [[-x, y0, z1], [x, y0, z1], [x, y1, z1], [-x, y1, z1]], [0, 0, 1], quad, glass);
  polygon(coat, [[x, y0, z0], [-x, y0, z0], [-x, y1, z0], [x, y1, z0]], [0, 0, -1], quad, glass);
  polygon(coat, [[x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1]], [1, 0, 0], quad, glass);
  polygon(coat, [[-x, y0, z0], [-x, y0, z1], [-x, y1, z1], [-x, y1, z0]], [-1, 0, 0], quad, glass);
  const at: V = [0, (y0 + y1) / 2, (z0 + z1) / 2];
  // A wall lantern lights the wall it is fixed to, at its plate's foot.
  if (model === "lantern-wall") return { kind: "lantern", at, out: [0, 0, 1], wall: [-offset[0], -offset[1], -offset[2]], pool: true };
  return { kind: "lantern", at, pool: true };
}

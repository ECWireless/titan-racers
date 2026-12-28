// The Old Valley kit's smaller pieces, in metres, Y up, in the house row's
// vocabulary (course-building-kit-geometry.ts): a workshop, an open hall's
// roof, its clock turret, a salvage lean-to, a market stall, and a yard
// wall. Each is centred on its box with its front toward local +Z and its
// foot at y 0, and fills the box as its collision does. Timber and cloth are finishes
// of the mineral material (KIT_MINERAL_CODE), so a street block still
// draws in three materials.
import {
  add,
  cross,
  dot,
  scale as mul,
  normalize as unit,
  sub,
} from "./course-math";
import {
  addLamp,
  addVent,
  addWindow,
  agePaint,
  ALUMINIUM,
  chooseLitWindows,
  at,
  box,
  coat,
  CONCRETE,
  createEmptyKitMeshes,
  createEmptyKitShadow,
  DOOR,
  encodeRepair,
  grid,
  KICK_PLATE,
  KIT_CLOTH,
  KIT_FINISHES,
  KIT_GILT,
  KIT_MINERAL_CODE,
  KIT_TAR,
  KIT_TAR_BAND,
  KIT_TILE,
  LEAF,
  linear,
  mergeKitMeshes,
  mergeKitShadow,
  mineral,
  PAINT,
  pick,
  PIPE,
  polygon,
  shadowFace,
  stream,
  tube,
  UP,
  vertex,
  WASH,
  WINDOW,
  type Attr,
  type Frame,
  type KitMeshData,
  type KitMeshes,
  type KitShadowData,
  type Rect,
  type RowContext,
} from "./course-building-kit-geometry";
import { isKitLampLit, keepsKitWindowPool, type KitLight } from "./course-village-lamps";
import { getCourseModelMesh } from "./course-model-meshes";
import {
  COURSE_MODELS,
  MARKET_STALL_FRAME,
  marketStallBays as stallBays,
  planMarketStallGoods,
  type CourseModel,
  type MarketStallGood,
} from "./course-models";

type V = [number, number, number];
type UV = [number, number];
type Size = { x: number; y: number; z: number };

// ---------------------------------------------------------------- colours
/** Weathered softwood, as the course's own timber. */
const SOFTWOOD = linear("#857661");
/** Oiled hardwood, and the silver grey it weathers toward. */
const HARDWOOD = linear("#b08347");
const SILVER = linear("#9c9a93");
const ICE = linear("#f7f2e8");
const RUST = linear("#bd482d");
const DARK = linear("#1d1f21");

const mix = (a: V, b: V, t: number): V => [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * t) as V;

// ---------------------------------------------------------------- helpers
/** The seed a piece's shader detail hashes, from its object's ID. */
const pieceSeed = (id: string) => stream(id, "seed")();
/** Weathered timber: the oiled hardwood silvered toward grey. */
const weathered = (next: () => number, silver = 0.35) =>
  mul(mix(HARDWOOD, SILVER, silver + next() * 0.3), 0.92 + next() * 0.12);

/** Timber over the wood scan: UV0 u along the grain. */
const timber = (color: V, seed: number, board = 0, alpha = 1) =>
  mineral(KIT_MINERAL_CODE.timber, color, seed, board, alpha);
const painted = (color: V, seed: number, board: number) => timber(color, seed, board + 10);
const slatted = (color: V, seed: number, board: number) => timber(color, seed, board + 20);
const cloth = (color: V, seed: number, pattern = 0, alpha = 1) =>
  mineral(KIT_MINERAL_CODE.cloth, color, seed, pattern, alpha);
const tar = (seed: number, k = 1, code: number = KIT_MINERAL_CODE.tar) => mineral(code, mul(KIT_TAR, k), seed);

/**
 * A squared timber from a to b, its grain along it: `hint` sets which way
 * its depth faces. Sides: +w/−w across its width, +d/−d across its depth;
 * "a" and "b" its ends.
 */
function beam(
  mesh: KitMeshData,
  a: V,
  b: V,
  hint: V,
  width: number,
  depth: number,
  attr: Attr,
  sides = "wWdD",
  alpha?: (side: string) => number,
) {
  const along = sub(b, a);
  const length = Math.hypot(...along);
  const axis = mul(along, 1 / length);
  const w = unit(cross(axis, hint));
  const d = cross(w, axis);
  const faces: Array<[string, V, number, V, number]> = [
    ["w", w, width / 2, d, depth / 2],
    ["W", mul(w, -1), width / 2, d, depth / 2],
    ["d", d, depth / 2, w, width / 2],
    ["D", mul(d, -1), depth / 2, w, width / 2],
  ];
  for (const [key, n, hn, o, ho] of faces) {
    if (!sides.includes(key)) continue;
    const off = mul(n, hn);
    polygon(mesh, [add(add(a, off), mul(o, -ho)), add(add(b, off), mul(o, -ho)), add(add(b, off), mul(o, ho)), add(add(a, off), mul(o, ho))], n,
      [[0, 0], [length, 0], [length, 2 * ho], [0, 2 * ho]], attr, alpha && [0, 1, 2, 3].map(() => alpha(key)));
  }
  for (const [key, end, n] of [["a", a, mul(axis, -1)], ["b", b, axis]] as Array<[string, V, V]>) {
    if (!sides.includes(key)) continue;
    const c = (sw: number, sd: number) => add(add(end, mul(w, (sw * width) / 2)), mul(d, (sd * depth) / 2));
    polygon(mesh, [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)], n, [[0, 0], [width, 0], [width, depth], [0, depth]], attr);
  }
}

/**
 * A soft sheet (cloth) on a grid of `columns` × `rows` points, its normals
 * from its own shape, facing `facing`; with `back`, its underside too, at
 * that soft shadowing.
 */
function sheet(
  mesh: KitMeshData,
  columns: number,
  rows: number,
  point: (i: number, j: number) => V,
  uv: (i: number, j: number) => UV,
  attr: Attr,
  facing: V,
  { alpha, back }: { alpha?: (i: number, j: number) => number; back?: number } = {},
) {
  const p = (i: number, j: number) => point(Math.max(0, Math.min(columns - 1, i)), Math.max(0, Math.min(rows - 1, j)));
  const normal = (i: number, j: number) => {
    const n = unit(cross(sub(p(i + 1, j), p(i - 1, j)), sub(p(i, j + 1), p(i, j - 1))));
    return dot(n, facing) >= 0 ? n : mul(n, -1);
  };
  const flip = dot(cross(sub(p(1, 0), p(0, 0)), sub(p(0, 1), p(0, 0))), facing) < 0;
  for (const side of back === undefined ? [1] : [1, -1]) {
    const first = mesh.positions.length / 3;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        vertex(mesh, p(i, j), mul(normal(i, j), side), uv(i, j), attr, side > 0 ? (alpha?.(i, j) ?? attr.alpha) : back!);
      }
    }
    const reverse = flip !== side < 0;
    for (let j = 0; j + 1 < rows; j++) {
      for (let i = 0; i + 1 < columns; i++) {
        const a = first + j * columns + i;
        const b = a + 1;
        const c = a + columns + 1;
        const d = a + columns;
        if (reverse) mesh.indices.push(a, c, b, a, d, c);
        else mesh.indices.push(a, b, c, a, c, d);
      }
    }
  }
}

/** A stand-in quad (or polygon), wound to face `normal`. */
/** A local frame: an origin and three axes, for things set at a tilt. */
type Axes = { o: V; x: V; y: V; z: V };
const dir = (ax: Axes, [x, y, z]: V): V => add(add(mul(ax.x, x), mul(ax.y, y)), mul(ax.z, z));
const place = (ax: Axes, p: V): V => add(ax.o, dir(ax, p));

/** A box on a local frame; faces as `box` names them (u d l r f b), `alpha` by face and corner. */
function axesBox(
  mesh: KitMeshData,
  ax: Axes,
  [x0, x1]: UV,
  [y0, y1]: UV,
  [z0, z1]: UV,
  attr: Attr,
  faces: string,
  alpha?: (face: string, corner: number) => number,
) {
  const q = (x: number, y: number, z: number) => place(ax, [x, y, z]);
  const quads: Array<[string, V[], V]> = [
    ["u", [q(x0, y1, z0), q(x1, y1, z0), q(x1, y1, z1), q(x0, y1, z1)], ax.y],
    ["d", [q(x0, y0, z0), q(x1, y0, z0), q(x1, y0, z1), q(x0, y0, z1)], mul(ax.y, -1)],
    ["l", [q(x0, y0, z0), q(x0, y0, z1), q(x0, y1, z1), q(x0, y1, z0)], mul(ax.x, -1)],
    ["r", [q(x1, y0, z0), q(x1, y0, z1), q(x1, y1, z1), q(x1, y1, z0)], ax.x],
    ["f", [q(x0, y0, z1), q(x1, y0, z1), q(x1, y1, z1), q(x0, y1, z1)], ax.z],
    ["b", [q(x0, y0, z0), q(x1, y0, z0), q(x1, y1, z0), q(x0, y1, z0)], mul(ax.z, -1)],
  ];
  for (const [face, corners, normal] of quads) {
    if (!faces.includes(face)) continue;
    const along = face === "l" || face === "r" ? [z0, z1] : [x0, x1];
    const up = face === "u" || face === "d" ? [z0, z1] : [y0, y1];
    polygon(mesh, corners, normal, [[along[0]!, up[0]!], [along[1]!, up[0]!], [along[1]!, up[1]!], [along[0]!, up[1]!]], attr,
      alpha && [0, 1, 2, 3].map((corner) => alpha(face, corner)));
  }
}

/**
 * A round thing turned about its local y: `profile` is [radius, height]
 * from the bottom up, a radius of 0 closing it in a point. Normals come
 * from the profile, so a few sides still shade round. `uv` maps around
 * and up, or with `around`, in metres round that radius and along the
 * profile. `alphas` softly shade each ring.
 */
function lathe(
  mesh: KitMeshData,
  ax: Axes,
  profile: UV[],
  sides: number,
  attr: Attr,
  { around, alphas }: { around?: number; alphas?: number[] } = {},
) {
  let along = 0;
  const rings: number[][] = profile.map(([r, y], i) => {
    const [pr, py] = profile[Math.max(0, i - 1)]!;
    const [nr, ny] = profile[Math.min(profile.length - 1, i + 1)]!;
    const slope = unit([ny - py, -(nr - pr), 0]);
    const count = r < 1e-6 ? 1 : sides;
    const ring = Array.from({ length: count + (count > 1 ? 1 : 0) }, (_, k) => {
      const angle = (k / sides) * Math.PI * 2;
      const radial: V = [Math.cos(angle), 0, Math.sin(angle)];
      const local: V = [radial[0] * r, y, radial[2] * r];
      const normal = r < 1e-6 ? [0, Math.sign(y - py || 1), 0] as V : unit([radial[0] * slope[0], slope[1], radial[2] * slope[0]]);
      const uv: UV = around === undefined ? [(k / sides) * 1.1, y] : [angle * around, along];
      return vertex(mesh, place(ax, local), unit(dir(ax, normal)), uv, attr, alphas?.[i]);
    });
    if (i + 1 < profile.length) along += Math.hypot(profile[i + 1]![0] - r, profile[i + 1]![1] - y);
    return ring;
  });
  for (let i = 0; i + 1 < rings.length; i++) {
    const a = rings[i]!;
    const b = rings[i + 1]!;
    for (let k = 0; k < sides; k++) {
      // Wound outward: around from +x toward +z, then up.
      if (a.length === 1) mesh.indices.push(a[0]!, b[k]!, b[k + 1]!);
      else if (b.length === 1) mesh.indices.push(a[k]!, b[0]!, a[k + 1]!);
      else mesh.indices.push(a[k]!, b[k + 1]!, a[k + 1]!, a[k]!, b[k]!, b[k + 1]!);
    }
  }
}

/** A box's walls and top as a stand-in, from y0 to y1. */
function shadowBox(standIn: KitShadowData, hx: number, hz: number, y0: number, y1: number) {
  shadowFace(standIn, [[-hx, y0, hz], [hx, y0, hz], [hx, y1, hz], [-hx, y1, hz]], [0, 0, 1]);
  shadowFace(standIn, [[-hx, y0, -hz], [hx, y0, -hz], [hx, y1, -hz], [-hx, y1, -hz]], [0, 0, -1]);
  shadowFace(standIn, [[hx, y0, -hz], [hx, y0, hz], [hx, y1, hz], [hx, y1, -hz]], [1, 0, 0]);
  shadowFace(standIn, [[-hx, y0, -hz], [-hx, y0, hz], [-hx, y1, hz], [-hx, y1, -hz]], [-1, 0, 0]);
  shadowFace(standIn, [[-hx, y1, -hz], [hx, y1, -hz], [hx, y1, hz], [-hx, y1, hz]], UP);
}

/** A box's four walls as frames, each u from its left seen from outside. */
function walls(hx: number, hz: number): Record<"front" | "back" | "left" | "right", Frame> {
  return {
    front: { o: [-hx, 0, hz], t: [1, 0, 0], n: [0, 0, 1] },
    right: { o: [hx, 0, hz], t: [0, 0, -1], n: [1, 0, 0] },
    back: { o: [hx, 0, -hz], t: [-1, 0, 0], n: [0, 0, -1] },
    left: { o: [-hx, 0, -hz], t: [0, 0, 1], n: [-1, 0, 0] },
  };
}

/** A boarded face on a frame, its grain up or along the frame. */
function boards(mesh: KitMeshData, f: Frame, rect: Rect, attr: Attr, grain: "up" | "along") {
  const uv = (u: number, v: number): UV => (grain === "up" ? [v, u] : [u, v]);
  polygon(mesh, [at(f, rect.u0, rect.v0, 0), at(f, rect.u1, rect.v0, 0), at(f, rect.u1, rect.v1, 0), at(f, rect.u0, rect.v1, 0)], f.n,
    [uv(rect.u0, rect.v0), uv(rect.u1, rect.v0), uv(rect.u1, rect.v1), uv(rect.u0, rect.v1)], attr);
}

type Leaf = { color: V; finish: "painted" | "bare" };

/**
 * Plank leaves in an opening from `u0` to `u1`, `height` tall: painted
 * lining, upright planks (the shader's boards), a dulled aluminium kick
 * plate inset on each, and a pull handle by each meeting edge (or by its
 * latch, for a single leaf), over a concrete threshold flush with the
 * ground.
 */
function addPlankLeaves(
  ctx: RowContext,
  f: Frame,
  u0: number,
  u1: number,
  height: number,
  leaves: Leaf[],
  seed: number,
  latch: 1 | -1 = 1,
) {
  const { coat: c, mineral: m } = ctx.meshes;
  const base = 0.02;
  const lining = coat(mul(leaves[0]!.color, 0.75), 0.35);
  const quad: UV[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  polygon(c, [at(f, u0, base, 0), at(f, u0, base, -LEAF), at(f, u0, height, -LEAF), at(f, u0, height, 0)], f.t, quad, lining);
  polygon(c, [at(f, u1, base, 0), at(f, u1, base, -LEAF), at(f, u1, height, -LEAF), at(f, u1, height, 0)], mul(f.t, -1), quad, lining);
  polygon(c, [at(f, u0, height, 0), at(f, u1, height, 0), at(f, u1, height, -LEAF), at(f, u0, height, -LEAF)], mul(UP, -1), quad, lining);
  const width = (u1 - u0) / leaves.length;
  leaves.forEach((leaf, k) => {
    const a = u0 + k * width;
    const leafFrame: Frame = { o: at(f, a, 0, -LEAF), t: f.t, n: f.n };
    // Planks 15 cm wide, their joints from the leaf's own edge.
    const attr = leaf.finish === "painted" ? painted(leaf.color, seed, 0.15) : timber(leaf.color, seed, 0.15);
    polygon(m, [at(leafFrame, 0, base, 0), at(leafFrame, width, base, 0), at(leafFrame, width, height, 0), at(leafFrame, 0, height, 0)], f.n,
      [[base, 0], [base, width], [height, width], [height, 0]], attr);
    box(c, leafFrame, [0.06, width - 0.06], [0.05, 0.23], [0, 0.01], coat(KICK_PLATE, 0.45), "udlrf");
    // A D-shaped pull handle on two stand-offs.
    const meeting = leaves.length > 1 ? (k === 0 ? width - 0.12 : 0.12) : latch > 0 ? width - 0.12 : 0.12;
    const metal = coat(ALUMINIUM, 0.6);
    box(c, leafFrame, [meeting - 0.012, meeting + 0.012], [0.92, 1.18], [0.045, 0.065], metal, "udlrf");
    for (const v of [0.94, 1.14]) box(c, leafFrame, [meeting - 0.01, meeting + 0.01], [v, v + 0.02], [0, 0.045], metal, "udlr");
  });
  box(m, f, [u0 - 0.04, u1 + 0.04], [0, base], [-LEAF, 0.02], mineral(KIT_MINERAL_CODE.concrete, CONCRETE, seed), "uf");
}

/** A leaf's paint: Sage, aged; about one in five a replacement in Steel or bare timber. */
function planLeaf(next: () => number): Leaf {
  const draw = next();
  const tone = next();
  const age = next();
  if (draw < 0.1) return { color: agePaint(PAINT.steel, tone, age * 0.6), finish: "painted" };
  if (draw < 0.2) return { color: mul(SOFTWOOD, 0.95 + tone * 0.15), finish: "bare" };
  return { color: agePaint(PAINT.sage, tone, age), finish: "painted" };
}

// -------------------------------------------------------------- workshop
/** A workshop's bays are this wide; its capping this tall. */
const BAY = 2.4;
const CAPPING = 0.15;
const CAPPING_PROUD = 0.03;
/** Every finished piece: its meshes, its shadow stand-in, and the lights it stands, if any (course-village-lamps.ts). */
export type KitPiece = { meshes: KitMeshes; standIn: KitShadowData; lights?: KitLight[] };

export type WorkshopPlan = {
  id: string;
  size: Size;
  /** Blank wall at each end, beyond the bays. */
  end: number;
  bays: Array<"doors" | "window" | "blank">;
  leaves: Leaf[][];
  /** A window in every other bay of the back, from the second. */
  backWindows: boolean[];
  /** The back's two lamps, each in a blank bay: one nearest its middle, one at the end away from its downpipe. */
  backLamps: number[];
  vents: { front: boolean[]; back: boolean[] };
  lamp: { bay: number; side: 1 | -1 };
  pipe: 1 | -1;
  color: V;
  seed: number;
};

/** Where a workshop's back lamps' shades' rims hang, above its foot. */
export function getWorkshopBackLampRim(size: Size) {
  const top = size.y - CAPPING;
  return 2.805 + Math.max(-0.76, Math.min(0, top - 0.05 - 3.06));
}

/**
 * A back lamp goes only where the highest drivable ground under it (a
 * scaffold deck along the wall) lies at least this far (metres) below its
 * shade's rim, so a chase camera following a kart up it never passes
 * through the lamp.
 */
export const WORKSHOP_BACK_LAMP_HEADROOM = 1.6;

/**
 * Where each of a workshop's back bays' centres stands along its back (u,
 * from its start, local +x end, as the back is built).
 */
export function getWorkshopBackBays(size: Size) {
  const count = Math.max(1, Math.floor(size.x / BAY + 1e-6));
  const end = (size.x - count * BAY) / 2;
  return Array.from({ length: count }, (_, k) => end + (k + 0.5) * BAY);
}

/**
 * A workshop's plan, from its size and ID; `backDecks`, if given, is the
 * highest drivable top under each back bay's lamp (above its foot; null
 * where there is none), which keeps its lamps clear of a deck along it.
 */
export function planWorkshop(size: Size, id: string, backDecks?: ReadonlyArray<number | null>): WorkshopPlan {
  const count = Math.max(1, Math.floor(size.x / BAY + 1e-6));
  const end = (size.x - count * BAY) / 2;
  const nextBay = stream(id, "bays");
  const bays = Array.from({ length: count }, () => {
    const r = nextBay();
    return r < 0.45 ? "doors" : r < 0.8 ? "window" : "blank";
  }) as WorkshopPlan["bays"];
  if (!bays.includes("doors")) bays[Math.floor(nextBay() * count)] = "doors";
  for (let k = 1; k < count; k++) if (bays[k] === "blank" && bays[k - 1] === "blank") bays[k] = "window";
  const nextLeaf = stream(id, "leaves");
  const leaves = bays.map((bay) => (bay === "doors" ? [planLeaf(nextLeaf), planLeaf(nextLeaf)] : []));
  const backWindows = bays.map((_, k) => k % 2 === 1);
  const pipe = stream(id, "pipe")() < 0.5 ? -1 : 1;
  const rim = getWorkshopBackLampRim(size);
  const clear = (k: number) => {
    const deck = backDecks?.[k];
    return deck === null || deck === undefined || rim - deck >= WORKSHOP_BACK_LAMP_HEADROOM;
  };
  const backLamps = planBackLamps(count, pipe, clear);
  const nextVent = stream(id, "vents");
  const vents = {
    front: bays.map((bay) => bay === "blank" || (bay === "window" && nextVent() < 0.5)),
    back: backWindows.map((window, k) => !window && !backLamps.includes(k) && nextVent() < 0.4),
  };
  const nextLamp = stream(id, "lamp");
  const doorBays = bays.flatMap((bay, k) => (bay === "doors" ? [k] : []));
  const lamp = { bay: pick(nextLamp, doorBays), side: (nextLamp() < 0.5 ? -1 : 1) as 1 | -1 };
  const nextWash = stream(id, "wash");
  const color = mul(pick(nextWash, WASH), 0.97 + nextWash() * 0.06);
  return {
    id,
    size,
    end,
    bays,
    leaves,
    backWindows,
    backLamps,
    vents,
    lamp,
    pipe,
    color,
    seed: pieceSeed(id),
  };
}

/**
 * The blank bays of a workshop's back (every other one, from the first)
 * that carry its lamps, among those `clear` of any deck below: the one
 * nearest the middle, and the one at the end away from the downpipe (at
 * the back's far end, u = its width, when `pipe` > 0), or if those are one
 * bay, the next nearest the middle. A back with one blank bay (two bays)
 * gets one lamp, as does one with only one bay clear; one with none, none.
 */
function planBackLamps(count: number, pipe: 1 | -1, clear: (k: number) => boolean = () => true) {
  const blank = Array.from({ length: count }, (_, k) => k).filter((k) => k % 2 === 0 && clear(k));
  if (blank.length === 0) return [];
  const middle = (count - 1) / 2;
  const byMiddle = [...blank].sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle) || a - b);
  const away = pipe > 0 ? blank[0]! : blank.at(-1)!;
  const lamps = [byMiddle[0]!];
  const second = away !== lamps[0] ? away : byMiddle[1];
  if (second !== undefined) lamps.push(second);
  return lamps.sort((a, b) => a - b);
}

/** Soft shadowing on a flat-roofed wall: along its foot, and under its capping. */
const cappedShade = (top: number) => (_u: number, v: number) => {
  const foot = v < 0.4 ? 0.8 + 0.2 * (v / 0.4) : 1;
  const head = v > top - 0.35 ? 1 - 0.12 * Math.min(1, (v - (top - 0.35)) / 0.35) : 1;
  return foot * head;
};

/**
 * Where a front or back wall runs on into a neighbour's, at the start (u 0)
 * or end of its wall: its capping stops at its wall's end there, rather
 * than turning the corner into the neighbour's capping, and the end wall
 * there stands against the neighbour, so it has no window.
 */
export type WorkshopRunOn = { front: [boolean, boolean]; back: [boolean, boolean] };
const NO_RUN_ON: WorkshopRunOn = { front: [false, false], back: [false, false] };

/** A flat felt roof at `height` over a box, and its tar capping round the walls' tops. */
function addFeltRoof(m: KitMeshData, hx: number, hz: number, height: number, seed: number, runOn = NO_RUN_ON) {
  polygon(m, [[-hx, height, -hz], [hx, height, -hz], [hx, height, hz], [-hx, height, hz]], UP,
    [[0, 0], [2 * hx, 0], [2 * hx, 2 * hz], [0, 2 * hz]], mineral(KIT_MINERAL_CODE.felt, KIT_TAR, seed));
  const frames = walls(hx, hz);
  const capping = tar(seed, 0.85);
  const under = (face: string) => (face === "d" ? 0.7 : 1);
  for (const side of ["front", "back"] as const) {
    const [start, end] = runOn[side];
    box(m, frames[side], [start ? 0 : -CAPPING_PROUD, 2 * hx + (end ? 0 : CAPPING_PROUD)], [height - CAPPING, height], [0, CAPPING_PROUD], capping, "udlrf", under);
  }
  for (const side of ["left", "right"] as const) {
    box(m, frames[side], [0, 2 * hz], [height - CAPPING, height], [0, CAPPING_PROUD], capping, "udf", under);
  }
}

/** A grey downpipe from a flat roof's hopper down a wall. */
function addHopperPipe(ctx: RowContext, f: Frame, u: number, top: number) {
  const c = ctx.meshes.coat;
  const pipe = coat(PIPE, 0.35);
  const r = 0.034;
  box(c, f, [u - 0.08, u + 0.08], [top - 0.22, top - 0.04], [0, 0.11], coat(mul(PIPE, 0.9), 0.35), "udlrf");
  tube(c, at(f, u, 0.15, 0.045), at(f, u, top - 0.22, 0.045), r, r, 6, pipe);
  tube(c, at(f, u, 0.15, 0.045), at(f, u, 0.05, 0.06), r, r * 1.1, 6, pipe);
  for (const v of [1.2, top - 0.7]) {
    box(c, f, [u - 0.045, u + 0.045], [v, v + 0.03], [0, 0.085], coat(mul(PIPE, 0.85), 0.35), "udlrf");
  }
}

export function buildWorkshop(plan: WorkshopPlan, runOn = NO_RUN_ON): KitPiece {
  const meshes = createEmptyKitMeshes();
  const standIn = createEmptyKitShadow();
  const { size, end, bays, seed, color } = plan;
  const hx = size.x / 2;
  const hz = size.z / 2;
  const top = size.y - CAPPING;
  const lights: KitLight[] = [];
  const ctx: RowContext = { meshes, soffit: top, lights };
  const shade = cappedShade(top);
  const frames = walls(hx, hz);
  const stucco = mineral(KIT_MINERAL_CODE.stucco, color, seed);
  const windowHeight = Math.min(WINDOW.height, top - 0.15 - WINDOW.sill);
  const windowAt = (center: number): Rect => ({
    u0: center - WINDOW.width / 2,
    u1: center + WINDOW.width / 2,
    v0: WINDOW.sill,
    v1: WINDOW.sill + windowHeight,
  });
  const rooms = stream(plan.id, "rooms");
  const lit = chooseLitWindows(plan.id);
  // Front: per bay, a pair of doors, a window, or blank wall.
  {
    const f = frames.front;
    const holes: Rect[] = [];
    bays.forEach((bay, k) => {
      const center = end + (k + 0.5) * BAY;
      if (bay === "doors") holes.push({ u0: center - 0.9, u1: center + 0.9, v0: 0, v1: DOOR.height });
      if (bay === "window") holes.push(windowAt(center));
    });
    grid(meshes.mineral, f, size.x, top, holes, [0.4, top - 0.35], stucco, shade);
    bays.forEach((bay, k) => {
      const center = end + (k + 0.5) * BAY;
      if (bay === "doors") addPlankLeaves(ctx, f, center - 0.9, center + 0.9, DOOR.height, plan.leaves[k]!, seed);
      if (bay === "window") addWindow(ctx, f, windowAt(center), color, seed, rooms(), { lit: lit(), pool: keepsKitWindowPool(plan.id, "front") });
      if (plan.vents.front[k]) addVent(ctx, f, center + (bay === "window" ? 0.75 : 0));
    });
    // Beside its doors, at least 0.4 m from either end of the wall.
    const doors = end + (plan.lamp.bay + 0.5) * BAY;
    const beside = doors + plan.lamp.side * 1.15;
    const lampCenter = beside < 0.4 || beside > size.x - 0.4 ? doors - plan.lamp.side * 1.15 : beside;
    // Its shade's rim no lower than 2 m, its plate tucked under the capping.
    addLamp(ctx, f, lampCenter, Math.max(-0.76, Math.min(0, top - 0.05 - 3.06)), isKitLampLit(plan.id, "front"));
  }
  // Back: a window in every other bay, and two lamps over the blank bays
  // between, as on its front, lit at dusk where the village lights them.
  {
    const f = frames.back;
    const holes = plan.backWindows.flatMap((window, k) => (window ? [windowAt(end + (k + 0.5) * BAY)] : []));
    grid(meshes.mineral, f, size.x, top, holes, [0.4, top - 0.35], stucco, shade);
    holes.forEach((rect) => addWindow(ctx, f, rect, color, seed, rooms(), { lit: lit(), pool: keepsKitWindowPool(plan.id, "back") }));
    plan.vents.back.forEach((vent, k) => vent && addVent(ctx, f, end + (k + 0.5) * BAY));
    for (const k of plan.backLamps) addLamp(ctx, f, end + (k + 0.5) * BAY, Math.max(-0.76, Math.min(0, top - 0.05 - 3.06)), isKitLampLit(plan.id, `back ${k}`));
    addHopperPipe(ctx, f, plan.pipe > 0 ? size.x - 0.3 : 0.3, top);
  }
  // Each end: one window three quarters of the way from the back to the
  // front, unless a neighbour stands against it. The left end's wall runs
  // from the back (u 0), the right end's from the front; the front's run-on
  // starts at the left end, the back's at the right.
  const against = { left: runOn.front[0] || runOn.back[1], right: runOn.front[1] || runOn.back[0] };
  for (const side of ["left", "right"] as const) {
    const f = frames[side];
    const holes = against[side] ? [] : [windowAt(side === "left" ? 0.75 * size.z : 0.25 * size.z)];
    grid(meshes.mineral, f, size.z, top, holes, [0.4, top - 0.35], stucco, shade);
    holes.forEach((rect) => addWindow(ctx, f, rect, color, seed, rooms(), { lit: lit(), pool: false }));
  }
  addFeltRoof(meshes.mineral, hx, hz, size.y, seed, runOn);
  shadowBox(standIn, hx, hz, 0, size.y);
  return { meshes, standIn, lights };
}

// ------------------------------------------------------------------ hall
/** The course gives a hall's roof this overhang past its posts. */
const HALL_OVERHANG = 0.5;
const FASCIA = 0.25;
const EDGE_BEAM = { width: 0.15, depth: 0.25 };
/** The course's posts under a hall's roof are this square. */
const HALL_POST = 0.2;
/** A knee brace's section, how far it reaches along the post and the beam, and the end of the peg through its head. */
const BRACE = { size: 0.1, leg: 0.6, peg: 0.03 };

export type HallPlan = { id: string; size: Size; wood: V; soffit: V; seed: number };

export function planHall(size: Size, id: string): HallPlan {
  const next = stream(id, "timber");
  const silver = 0.2 + next() * 0.45;
  const tone = 0.94 + next() * 0.1;
  const wood = mul(mix(HARDWOOD, SILVER, silver), tone);
  return { id, size, wood, soffit: mul(mix(linear("#d2bd98"), SILVER, silver * 0.7), tone), seed: pieceSeed(id) };
}

/** The 2.4 m bay lines across a span from its −end, inset by the overhang. */
function bayLines(length: number) {
  const lines: number[] = [];
  for (let x = HALL_OVERHANG; x <= length - HALL_OVERHANG + 1e-6; x += BAY) lines.push(x - length / 2);
  return lines;
}

export function buildHall(plan: HallPlan): KitPiece {
  const meshes = createEmptyKitMeshes();
  const standIn = createEmptyKitShadow();
  const { size, seed, wood } = plan;
  const m = meshes.mineral;
  const hx = size.x / 2;
  const hz = size.z / 2;
  const T = size.y;
  addFeltRoof(m, hx, hz, T, seed);
  // The fascia below the capping, all round, and its underside.
  const frames = walls(hx, hz);
  const fasciaFoot = Math.min(0, T - FASCIA);
  const face = timber(wood, seed);
  for (const side of ["front", "back", "left", "right"] as const) {
    const f = frames[side];
    const width = side === "front" || side === "back" ? size.x : size.z;
    boards(m, f, { u0: 0, u1: width, v0: fasciaFoot, v1: T - CAPPING }, face, "along");
    polygon(m, [at(f, 0, fasciaFoot, 0), at(f, width, fasciaFoot, 0), at(f, width, fasciaFoot, -0.03), at(f, 0, fasciaFoot, -0.03)], mul(UP, -1),
      [[0, 0], [width, 0], [width, 0.03], [0, 0.03]], face, [0.7, 0.7, 0.7, 0.7]);
  }
  // The edge beam all round, inside the fascia, hanging below the box.
  const beamAttr = timber(wood, seed, 0, 0.85);
  const low = -EDGE_BEAM.depth;
  const inset = 0.03 + EDGE_BEAM.width / 2;
  const under = (side: string) => (side === "D" ? 0.75 : 0.9);
  for (const sz of [-1, 1]) {
    const z = sz * (hz - inset);
    beam(m, [-hx + 0.03, low / 2, z], [hx - 0.03, low / 2, z], UP, EDGE_BEAM.width, EDGE_BEAM.depth, beamAttr, "wWD", under);
  }
  const zIn = hz - 0.03 - EDGE_BEAM.width;
  for (const sx of [-1, 1]) {
    const x = sx * (hx - inset);
    beam(m, [x, low / 2, -zIn], [x, low / 2, zIn], UP, EDGE_BEAM.width, EDGE_BEAM.depth, beamAttr, "wWD", under);
  }
  // Cross beams on the bay lines both ways, the ones along x a little
  // shallower so no faces lie in one plane.
  const xIn = hx - 0.03 - EDGE_BEAM.width;
  for (const x of bayLines(size.x)) {
    if (Math.abs(x) > xIn - EDGE_BEAM.width) continue;
    beam(m, [x, low / 2, -zIn], [x, low / 2, zIn], UP, EDGE_BEAM.width, EDGE_BEAM.depth, beamAttr, "wWD", under);
  }
  const shallow = { width: EDGE_BEAM.width * 0.9, depth: 0.22 };
  for (const z of bayLines(size.z)) {
    if (Math.abs(z) > zIn - EDGE_BEAM.width) continue;
    beam(m, [-xIn, -shallow.depth / 2, z], [xIn, -shallow.depth / 2, z], UP, shallow.width, shallow.depth, beamAttr, "wWD", under);
  }
  // Knee braces on the long sides' posts, which stand on the outermost bay
  // lines: from the post's face toward `to`, up at 45° to the underside of
  // the beam over it. Each end runs on into the timber it meets, so it
  // needs no end faces, and a peg holds its head through the beam.
  const pegAttr = timber(mul(wood, 0.6), seed, 0, 0.85);
  const brace = (post: V, to: V, over: { width: number; depth: number }) => {
    const on = (out: number, up: number) => add(add(post, mul(to, HALL_POST / 2 + out)), mul(UP, up - over.depth));
    // Down the brace's middle: its underside reaches the whole leg.
    const leg = BRACE.leg - BRACE.size / Math.SQRT2;
    const into = 0.05;
    beam(m, on(-into, -leg - into), on(leg + into, into), UP, BRACE.size, BRACE.size, beamAttr, "wWdD", under);
    const side = cross(to, UP);
    for (const sign of [-1, 1]) {
      const n = mul(side, sign);
      const peg = add(on(leg, 0.06), mul(n, over.width / 2 + 0.005));
      const h = BRACE.peg / 2;
      const corners = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([u, v]) => add(add(peg, mul(to, u!)), mul(UP, v!)));
      polygon(m, corners, n, [[0, 0], [BRACE.peg, 0], [BRACE.peg, BRACE.peg], [0, BRACE.peg]], pegAttr);
    }
  };
  const posts = bayLines(size.x);
  const rows = bayLines(size.z);
  for (const [z, inward] of [[rows[0]!, 1], [rows.at(-1)!, -1]] as const) {
    posts.forEach((x, k) => {
      if (k > 0) brace([x, 0, z], [-1, 0, 0], shallow);
      if (k + 1 < posts.length) brace([x, 0, z], [1, 0, 0], shallow);
      brace([x, 0, z], [0, 0, inward], EDGE_BEAM);
    });
  }
  // The pale boarded soffit, its boards along x.
  const s0 = 0.03;
  polygon(m, [[-hx + s0, 0, -hz + s0], [hx - s0, 0, -hz + s0], [hx - s0, 0, hz - s0], [-hx + s0, 0, hz - s0]], mul(UP, -1),
    [[0, 0], [size.x, 0], [size.x, size.z], [0, size.z]], timber(plan.soffit, seed, 0.12, 0.72));
  shadowBox(standIn, hx, hz, fasciaFoot, T);
  return { meshes, standIn };
}

// ---------------------------------------------------------------- turret
const PLINTH = 0.6;
/** The plinth's top edge is cut back this much. */
const CHAMFER = 0.05;
const FINIAL = 0.5;
const CAP_PITCH = (48 * Math.PI) / 180;
const CAP_TAN = Math.tan(CAP_PITCH);
/** The boards stand this far inside the box, so all that is proud of them keeps within it but the cap. */
const SHAFT_INSET = 0.1;
/** The tiles' edge and the fascia behind it, past the boards. */
const CAP_OVERHANG = 0.25;
const CAP_FASCIA = 0.21;
/** The soffit hangs this far below the tiles' edge. */
const CAP_SOFFIT = 0.1;
const POST = { size: 0.14, proud: 0.03 };
/** A string course's height, and its section: [proud of the boards, up from its foot]. */
export const TURRET_STRING = 0.12;
const STRING_SECTION: UV[] = [[0, 0], [0.045, 0], [0.08, 0.03], [0.08, 0.075], [0, TURRET_STRING]];
/** The string at the clock stage's foot runs clear over the door's head. */
const STRING_FOOT = DOOR.height + 0.05;
const BELFRY = { min: 0.8, max: 1.4 };
const LOUVRE_FRAME = 0.08;
const LOUVRE_TILT = (35 * Math.PI) / 180;
/** Board and batten: wide boards, upright, a batten over each joint, laid out from the face's middle. */
const BOARD = 0.2;
const BATTEN = { width: 0.05, proud: 0.02 };
/** Battens keep this clear of the corner posts. */
const BATTEN_END = POST.size - POST.proud + 0.055;
/** The door's casing (jambs and a head), and the drip board over it: [proud, up]. */
const CASING = { width: 0.07, proud: 0.025, head: 0.08 };
const DRIP: UV[] = [[0, 0], [0.055, 0], [0.055, 0.02], [0, 0.045]];
/**
 * The slit light that lights the clock's weights: its opening, its frame
 * (how wide and how proud), its recess, and the board it needs clear above
 * and below its frame.
 */
const SLIT = { width: 0.24, height: 0.7, frame: 0.04, proud: 0.03, depth: 0.1, clear: 0.4 };
/** The slit's sill, [proud, up] from the opening's foot: level in the recess, then sloped to shed water. */
const SILL: UV[] = [[0, -0.05], [0.06, -0.05], [0.06, -0.02], [0, 0], [-SLIT.depth, 0]];
/** Soft shadowing reaches this far down under a string course or the eaves. */
const UNDER = 0.3;
/** The dial's plate and its bezel's front, off the boards. */
const DIAL_PLATE = 0.025;
const BEZEL = { width: 0.1, proud: 0.08 };
const CLOCK_SIDES = 32;
const SIDES = ["front", "right", "back", "left"] as const;
type Side = (typeof SIDES)[number];
/**
 * Oiled larch, kept oiled: honey in the sun (about #b98a4e as the race
 * draws it), warmer and paler than the hall's silvering timber.
 */
const LARCH = linear("#c4a67e");

/** A turret's stages, by their heights in metres from its foot. */
export type TurretStages = {
  /** The boards' half width. */
  shaft: number;
  /** The feet of the string courses, below the clock stage and below the belfry. */
  strings: [number, number];
  /** The dial's centre and radius, and its bezel's outer radius. */
  clock: number;
  dial: number;
  bezel: number;
  /** The belfry's foot and its soffit; the cap's tiles' edge and their point. */
  belfry: number;
  soffit: number;
  capFoot: number;
  apex: number;
};
export type TurretPlan = {
  id: string;
  size: Size;
  wood: V;
  door: 1 | -1;
  doorPaint: V;
  /** The clock's one hand, in radians clockwise of upright (noon) as you face the dial. */
  hand: number;
  stages: TurretStages;
  seed: number;
};

/**
 * A turret's stages, from its cap down: the belfry, the clock stage (half
 * as tall again as its dial), and the shaft in what is left. A short
 * turret shortens its belfry first, then its clock stage and dial, so the
 * lower string course always clears the door.
 */
function turretStages(size: Size): TurretStages {
  const shaft = size.x / 2 - SHAFT_INSET;
  const apex = size.y - FINIAL;
  const capFoot = apex - (shaft + CAP_OVERHANG) * CAP_TAN;
  const soffit = capFoot - CAP_SOFFIT;
  const fullDial = 0.3 * 2 * shaft;
  const fullStage = 1.5 * 2 * fullDial;
  const room = soffit - STRING_FOOT - 2 * TURRET_STRING;
  const belfryHeight = Math.max(BELFRY.min, Math.min(BELFRY.max, room - fullStage));
  const stage = Math.min(fullStage, room - belfryHeight);
  const belfry = soffit - belfryHeight;
  const upper = belfry - TURRET_STRING;
  const clock = upper - stage / 2;
  const dial = Math.min(fullDial, stage / 2 - BEZEL.width - 0.06);
  return { shaft, strings: [upper - stage - TURRET_STRING, upper], clock, dial, bezel: dial + BEZEL.width, belfry, soffit, capFoot, apex };
}

export function planTurret(size: Size, id: string, hand: number): TurretPlan {
  const next = stream(id, "timber");
  const wood = mul(mix(LARCH, SILVER, 0.05 + next() * 0.1), 0.95 + next() * 0.08);
  const paint = stream(id, "door");
  return {
    id,
    size,
    wood,
    door: paint() < 0.5 ? -1 : 1,
    doorPaint: agePaint(PAINT.sage, paint(), paint()),
    hand,
    stages: turretStages(size),
    seed: pieceSeed(id),
  };
}

/**
 * A section ([out from `half`, up from `foot`]) run round a square, mitred
 * at its corners, its grain along it; with `gap`, cut for that width in the
 * middle of one side.
 */
function moulding(mesh: KitMeshData, half: number, foot: number, section: UV[], attr: Attr, alphas: number[], gap?: { side: Side; width: number }) {
  // From a side's left end, `x` from its middle, kept on it.
  const along = (h: number, x: number) => h + Math.max(-h, Math.min(h, x));
  for (const side of SIDES) {
    const spans = side === gap?.side ? [[-Infinity, -gap.width / 2], [gap.width / 2, Infinity]] : [[-Infinity, Infinity]];
    for (let k = 0; k + 1 < section.length; k++) {
      const [w0, v0] = section[k]!;
      const [w1, v1] = section[k + 1]!;
      const a = walls(half + w0, half + w0)[side];
      const b = walls(half + w1, half + w1)[side];
      const normal = unit(add(mul(a.n, v1 - v0), mul(UP, w0 - w1)));
      const rise = Math.hypot(w1 - w0, v1 - v0);
      for (const [x0, x1] of spans) {
        const [a0, a1, b0, b1] = [along(half + w0, x0!), along(half + w0, x1!), along(half + w1, x0!), along(half + w1, x1!)];
        polygon(mesh, [at(a, a0, foot + v0, 0), at(a, a1, foot + v0, 0), at(b, b1, foot + v1, 0), at(b, b0, foot + v1, 0)], normal,
          [[a0 - w0, k], [a1 - w0, k], [b1 - w1, k + rise], [b0 - w1, k + rise]], attr, [alphas[k]!, alphas[k]!, alphas[k + 1]!, alphas[k + 1]!]);
      }
    }
  }
}

/** A stage's soft shadowing by height, and the heights where it bends. */
type Shading = { alpha: (v: number) => number; bends: number[] };

/**
 * Soft shadowing on a stage of the tower from `v0` to `v1`: from `foot` at
 * its foot rising evenly to full, then down to `deep` in under whatever
 * stands proud above it.
 */
function stageShading(v0: number, v1: number, foot: number, deep: number): Shading {
  const top = Math.max(v0, v1 - UNDER);
  return {
    alpha: (v) => (v > top ? 1 + ((deep - 1) * (v - top)) / UNDER : foot + ((1 - foot) * (v - v0)) / Math.max(top - v0, 1e-6)),
    bends: [top],
  };
}

/** Spans of [v0, v1] left after taking away `cuts`. */
function spansBetween(v0: number, v1: number, cuts: UV[]): UV[] {
  let spans: UV[] = [[v0, v1]];
  for (const [c0, c1] of cuts) spans = spans.flatMap(([a, b]): UV[] => [[a, Math.min(b, c0)], [Math.max(a, c1), b]]).filter(([a, b]) => b - a > 0.02);
  return spans;
}

export function buildTurret(plan: TurretPlan): KitPiece {
  const meshes = createEmptyKitMeshes();
  const standIn = createEmptyKitShadow();
  const { size, seed, wood } = plan;
  const { shaft: s, strings, clock, bezel, belfry, soffit, capFoot, apex } = plan.stages;
  const m = meshes.mineral;
  const c = meshes.coat;
  const plinth = size.x / 2;
  const ctx: RowContext = { meshes, soffit };
  const shaftFrames = walls(s, s);
  const concrete = mineral(KIT_MINERAL_CODE.concrete, CONCRETE, seed);
  const shaftBoards = timber(wood, seed, BOARD);
  const doorSide = plan.door > 0 ? "right" : "left";
  const door = { u0: s - DOOR.width / 2, u1: s + DOOR.width / 2 };

  // The plinth, cut for the door, its top edge chamfered; the door's way
  // through it, and its threshold.
  moulding(m, s, 0, [[plinth - s, 0], [plinth - s, PLINTH - CHAMFER], [plinth - s - CHAMFER, PLINTH], [0, PLINTH]], concrete, [0.8, 1, 1, 1],
    { side: doorSide, width: DOOR.width });
  {
    const f = shaftFrames[doorSide];
    const out = plinth - s;
    for (const [u, n] of [[door.u0, f.t], [door.u1, mul(f.t, -1)]] as Array<[number, V]>) {
      const section: UV[] = [[0, 0], [out, 0], [out, PLINTH - CHAMFER], [out - CHAMFER, PLINTH], [0, PLINTH]];
      polygon(m, section.map(([w, v]) => at(f, u, v, w)), n, section, concrete, [0.7, 0.8, 0.95, 1, 0.9]);
    }
    box(m, f, [door.u0, door.u1], [0, 0.02], [0.02, out], concrete, "uf");
  }

  // An upright strip on a face, `w` proud of the boards, its grain up and
  // its joints on the battens' lines, softly shaded by its stage.
  const strip = (f: Frame, u0: number, u1: number, w: number, v0: number, v1: number, shading: Shading, attr: Attr) => {
    const vs = [v0, ...shading.bends.filter((v) => v > v0 + 0.05 && v < v1 - 0.05), v1];
    for (let i = 0; i + 1 < vs.length; i++) {
      const [a, b] = [vs[i]!, vs[i + 1]!];
      const [fa, fb] = [shading.alpha(a), shading.alpha(b)];
      polygon(m, [at(f, u0, a, w), at(f, u1, a, w), at(f, u1, b, w), at(f, u0, b, w)], f.n,
        [[a, u0 - s], [a, u1 - s], [b, u1 - s], [b, u0 - s]], attr, [fa, fa, fb, fb]);
    }
  };
  // A batten from v0 to v1: its face shaded as the boards are, its sides a
  // little darker in the corners they make with the boards (and, being
  // narrow, one quad each, shaded as the face is below its top bend).
  const battenTimber = timber(mul(wood, 0.84), seed);
  const batten = (f: Frame, u: number, v0: number, v1: number, shading: Shading) => {
    const [u0, u1] = [u - BATTEN.width / 2, u + BATTEN.width / 2];
    strip(f, u0, u1, BATTEN.proud, v0, v1, shading, battenTimber);
    const bend = shading.bends.find((v) => v > v0 + 0.05 && v < v1 - 0.05);
    const [fa, fb] = [shading.alpha(v0) * 0.7, shading.alpha(bend ?? v1) * 0.7];
    for (const [x, n] of [[u0, mul(f.t, -1)], [u1, f.t]] as Array<[number, V]>) {
      polygon(m, [at(f, x, v0, 0), at(f, x, v0, BATTEN.proud), at(f, x, v1, BATTEN.proud), at(f, x, v1, 0)], n,
        [[v0, 0], [v0, BATTEN.proud], [v1, BATTEN.proud], [v1, 0]], battenTimber, [fa, fa, fb, fb]);
    }
  };
  // The battens' lines, from the face's middle out to clear of the posts.
  const lines: number[] = [];
  for (let j = -Math.floor((s - BATTEN_END) / BOARD + 1e-6); j * BOARD <= s - BATTEN_END + 1e-6; j++) lines.push(s + j * BOARD);

  // The door's casing: jambs and, where there is room under the string
  // course, a head with a drip board over it; else the string course is its head.
  const casingTimber = timber(mul(wood, 0.88), seed);
  const headed = strings[0] - DOOR.height > CASING.head + DRIP[3]![1] + 0.05;
  const doorTop = headed ? DOOR.height + CASING.head + DRIP[3]![1] : strings[0];
  // The slit light, midway between the door's head and the string course, where there is room.
  const slitAt = (DOOR.height + CASING.head + DRIP[3]![1] + strings[0]) / 2;
  const slit = strings[0] - (DOOR.height + CASING.head + DRIP[3]![1]) >= SLIT.height + SLIT.frame - SILL[0]![1] + 2 * SLIT.clear
    ? { u0: s - SLIT.width / 2, u1: s + SLIT.width / 2, v0: slitAt - SLIT.height / 2, v1: slitAt + SLIT.height / 2 }
    : null;
  const frameTimber = timber(mul(wood, 0.88), seed);

  const shaftShading = stageShading(PLINTH, strings[0], 0.8, 0.55);
  const clockShading = stageShading(strings[0] + TURRET_STRING, strings[1], 1, 0.55);
  const belfryShading = stageShading(belfry, soffit, 1, 0.45);
  for (const side of SIDES) {
    const f = shaftFrames[side];
    const v0 = PLINTH;
    const v1 = strings[0];
    // The shaft's boards, cut for the door or the slit light, and its battens.
    const cuts: Array<{ u0: number; u1: number; v1: number; v0: number }> = [];
    if (side === doorSide) {
      strip(f, 0, door.u0, 0, v0, v1, shaftShading, shaftBoards);
      strip(f, door.u1, 2 * s, 0, v0, v1, shaftShading, shaftBoards);
      strip(f, door.u0, door.u1, 0, DOOR.height, v1, shaftShading, shaftBoards);
      addPlankLeaves(ctx, f, door.u0, door.u1, DOOR.height, [{ color: plan.doorPaint, finish: "painted" }], seed, plan.door);
      const jambTop = headed ? DOOR.height : v1;
      for (const [a, b] of [[door.u0 - CASING.width, door.u0], [door.u1, door.u1 + CASING.width]]) {
        box(m, f, [a!, b!], [PLINTH, jambTop], [0, CASING.proud], casingTimber, "lrf", (face) => (face === "f" ? 1 : 0.75));
      }
      if (headed) {
        box(m, f, [door.u0 - CASING.width, door.u1 + CASING.width], [DOOR.height, DOOR.height + CASING.head], [0, CASING.proud], casingTimber, "dlrf",
          (face) => (face === "d" ? 0.6 : 0.95));
        extrude(m, f, door.u0 - CASING.width - 0.02, door.u1 + CASING.width + 0.02, DOOR.height + CASING.head, DRIP, casingTimber, [0.55, 0.9, 1, 1]);
      }
      cuts.push({ u0: door.u0 - CASING.width, u1: door.u1 + CASING.width, v0: 0, v1: doorTop });
    } else if (slit && (side === "front" || side === "back")) {
      const { u0, u1 } = slit;
      strip(f, 0, u0, 0, v0, v1, shaftShading, shaftBoards);
      strip(f, u1, 2 * s, 0, v0, v1, shaftShading, shaftBoards);
      strip(f, u0, u1, 0, v0, slit.v0, shaftShading, shaftBoards);
      strip(f, u0, u1, 0, slit.v1, v1, shaftShading, shaftBoards);
      addSlit(m, c, f, slit, frameTimber);
      cuts.push({ u0: u0 - SLIT.frame, u1: u1 + SLIT.frame, v0: slit.v0 + SILL[0]![1], v1: slit.v1 + SLIT.frame });
    } else {
      strip(f, 0, 2 * s, 0, v0, v1, shaftShading, shaftBoards);
    }
    for (const u of lines) {
      const across = cuts.filter((cut) => cut.u0 < u + BATTEN.width / 2 && cut.u1 > u - BATTEN.width / 2).map((cut): UV => [cut.v0, cut.v1]);
      for (const [a, b] of spansBetween(v0, v1, across)) batten(f, u, a, b, shaftShading);
    }
    // The clock stage, its battens stopping in under the bezel.
    strip(f, 0, 2 * s, 0, strings[0] + TURRET_STRING, strings[1], clockShading, shaftBoards);
    const clocked = side === "front" || side === "back";
    for (const u of lines) {
      const reach = Math.abs(u - s) + BATTEN.width / 2;
      const ring = bezel - 0.012;
      const half = clocked && reach < ring ? Math.sqrt(ring * ring - reach * reach) : 0;
      for (const [a, b] of spansBetween(strings[0] + TURRET_STRING, strings[1], half > 0 ? [[clock - half, clock + half]] : [])) {
        batten(f, u, a, b, clockShading);
      }
    }
  }
  // Corner posts, a little proud of the boards, from the plinth to the soffit.
  const post = timber(mul(wood, 0.8), seed);
  const corner = s + POST.proud - POST.size / 2;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    beam(m, [sx! * corner, PLINTH, sz! * corner], [sx! * corner, soffit, sz! * corner], [0, 0, 1], POST.size, POST.size, post);
  }
  // The two string courses, their tops sloped to shed water.
  const string = timber(mul(wood, 0.88), seed);
  for (const foot of strings) moulding(m, s, foot, STRING_SECTION, string, [0.5, 0.6, 0.85, 1, 1]);

  // The belfry: on each face a framed opening of real louvre slats, each
  // sloping down and out and overlapping the next, over the dark inside.
  const opening = { u0: 0.4 * s, u1: 1.6 * s, v0: belfry + LOUVRE_FRAME, v1: soffit - LOUVRE_FRAME };
  const frame = timber(mul(wood, 0.88), seed);
  const slat = timber(mul(wood, 0.95), seed);
  const slats = Math.max(5, Math.min(7, Math.round((opening.v1 - opening.v0) / 0.15)));
  const pitch = (opening.v1 - opening.v0) / slats;
  // Each slat rises a third more than the pitch, so no level line of sight passes between them.
  const slatDepth = (1.33 * pitch) / Math.tan(LOUVRE_TILT);
  const inside = -(slatDepth + 0.03);
  for (const side of SIDES) {
    const f = shaftFrames[side];
    const { u0, u1, v0, v1 } = opening;
    const F = LOUVRE_FRAME;
    // Down behind the string course, whose top slopes away under the frame.
    const foot = belfry - 0.06;
    strip(f, 0, u0, 0, belfry, soffit, belfryShading, shaftBoards);
    strip(f, u1, 2 * s, 0, belfry, soffit, belfryShading, shaftBoards);
    box(m, f, [u0 - F, u0], [foot, v1 + F], [inside, 0.04], frame, "lrf", (face) => (face === "r" ? 0.6 : 0.95));
    box(m, f, [u1, u1 + F], [foot, v1 + F], [inside, 0.04], frame, "lrf", (face) => (face === "l" ? 0.6 : 0.95));
    box(m, f, [u0, u1], [v1, v1 + F], [inside, 0.035], frame, "df", (face) => (face === "d" ? 0.4 : 0.9));
    box(m, f, [u0, u1], [foot, v0], [inside, 0.055], frame, "udlrf", (face) => (face === "d" ? 0.5 : 0.95));
    polygon(c, [at(f, u0, v0, inside), at(f, u1, v0, inside), at(f, u1, v1, inside), at(f, u0, v1, inside)], f.n, [[0, 0], [1, 0], [1, 1], [0, 1]], coat(DARK, 0.05));
    // Along a slat's slope, inward and up, and out of its upper face.
    const z = add(mul(f.n, Math.cos(LOUVRE_TILT)), mul(UP, -Math.sin(LOUVRE_TILT)));
    const y = add(mul(f.n, Math.sin(LOUVRE_TILT)), mul(UP, Math.cos(LOUVRE_TILT)));
    const length = slatDepth / Math.cos(LOUVRE_TILT);
    for (let k = 0; k < slats; k++) {
      const ax: Axes = { o: at(f, 0, v0 + k * pitch, 0.015), x: f.t, y, z };
      // Dark in under the slat above, light at the front edge: each face's
      // first two corners lie at the back.
      axesBox(m, ax, [u0, u1], [0, 0.036], [-length, 0], slat, "udf", (face, corner) =>
        face === "f" ? 1 : face === "d" ? (corner < 2 ? 0.15 : 0.5) : corner < 2 ? 0.2 : 0.95);
    }
  }

  // The cap: rows of tar tiles with real lips, over a timber fascia and a
  // boarded soffit, a roll down each hip.
  const eave = s + CAP_OVERHANG;
  const fascia = s + CAP_FASCIA;
  const slope = eave / Math.cos(CAP_PITCH);
  const rows = Math.ceil(slope / KIT_TILE.row);
  const lip = 0.014;
  for (const side of SIDES) {
    const f = walls(eave, eave)[side];
    const n = unit(add(mul(f.n, Math.sin(CAP_PITCH)), mul(UP, Math.cos(CAP_PITCH))));
    const downSlope = unit(add(mul(f.n, Math.cos(CAP_PITCH)), mul(UP, -Math.sin(CAP_PITCH))));
    // A point on the slope, `along` from its left and `up` it, `proud` of it.
    const on = (along: number, up: number, proud: number) =>
      add(at(f, along, capFoot + up * Math.sin(CAP_PITCH), -up * Math.cos(CAP_PITCH)), mul(n, proud));
    for (let row = 0; row < rows; row++) {
      const v0 = row * KIT_TILE.row;
      const v1 = Math.min(slope, v0 + KIT_TILE.row);
      const [in0, in1] = [v0 * Math.cos(CAP_PITCH), v1 * Math.cos(CAP_PITCH)];
      const low: UV[] = [[in0, v0], [2 * eave - in0, v0]];
      const high: UV[] = v1 < slope - 1e-6 ? [[2 * eave - in1, v1], [in1, v1]] : [[eave, slope]];
      const uvs = [...low, ...high].map(([u, v]): UV => [u, v === v1 ? v - 1e-3 : v + 1e-3]);
      polygon(m, [...low.map(([u, v]) => on(u, v, lip)), ...high.map(([u, v]) => on(u, v, 0))], n, uvs, tar(seed, 1, KIT_MINERAL_CODE.tiles));
      // The row's lip, facing down the slope, shaded half toward the sky.
      const foot = row === 0 ? -0.02 : 0;
      const lipNormal = unit(add(downSlope, n));
      polygon(m, [...low.map(([u, v]) => on(u, v, foot)), ...[...low].reverse().map(([u, v]) => on(u, v, lip))], downSlope,
        [[0, 0], [1, 0], [1, 0.02], [0, 0.02]], tar(seed, 0.82), undefined, [lipNormal, lipNormal, lipNormal, lipNormal]);
    }
    // The hip's roll, from just past the eave's corner, closed there, to the finial's foot.
    const foot = at(f, -0.02, capFoot, 0.02);
    const top: V = [0, apex + 0.02, 0];
    tube(m, foot, top, 0.045, 0.038, 6, tar(seed, 0.9));
    const down = unit(sub(foot, top));
    const x = unit(cross(down, UP));
    const y = cross(x, down);
    const end = [0, 1, 2, 3, 4, 5].map((k): UV => [Math.cos((k * Math.PI) / 3) * 0.045, Math.sin((k * Math.PI) / 3) * 0.045]);
    polygon(m, end.map(([a, b]) => add(foot, add(mul(x, a), mul(y, b)))), down, end, tar(seed, 0.9));
  }
  const hem = capFoot - 0.01;
  moulding(m, fascia, soffit - 0.03, [[-0.03, 0.03], [-0.03, 0], [0, 0], [0, hem - soffit + 0.03], [CAP_OVERHANG - CAP_FASCIA, hem - soffit + 0.03]], timber(mul(wood, 0.9), seed), [0.6, 0.7, 0.8, 1, 0.5]);
  for (const side of SIDES) {
    const f = walls(fascia, fascia)[side];
    const depth = fascia - s;
    polygon(m, [at(f, 0, soffit, 0), at(f, 2 * fascia, soffit, 0), at(f, 2 * fascia - depth, soffit, -depth), at(f, depth, soffit, -depth)], mul(UP, -1),
      [[0, 0], [2 * fascia, 0], [2 * fascia - depth, depth], [depth, depth]], timber(mul(wood, 1.05), seed, 0.105), [0.7, 0.7, 0.45, 0.45]);
  }
  // The finial, turned: a collar, a short post, a ball, and a spike.
  const lead = coat(linear("#5d6166"), 0.4);
  lathe(c, { o: [0, apex, 0], x: [1, 0, 0], y: UP, z: [0, 0, 1] }, [
    [0.1, -0.07], [0.04, 0.05], [0.036, 0.14], [0.075, 0.185], [0.085, 0.235], [0.055, 0.285], [0.018, 0.33], [0, FINIAL],
  ], 8, lead);

  addClock(meshes, shaftFrames.front, plan);
  addClock(meshes, shaftFrames.back, plan);

  // The stand-in: the shaft and the cap.
  shadowBox(standIn, s, s, 0, capFoot);
  for (const side of SIDES) {
    const f = walls(eave, eave)[side];
    shadowFace(standIn, [at(f, 0, capFoot, 0), at(f, 2 * eave, capFoot, 0), [0, apex, 0]], unit(add(f.n, UP)));
  }
  return { meshes, standIn };
}

/** A section ([proud, up] from v `foot`) run along a face from u0 to u1, its grain along it and its ends closed. */
function extrude(mesh: KitMeshData, f: Frame, u0: number, u1: number, foot: number, section: UV[], attr: Attr, alphas: number[]) {
  let along = 0;
  for (let k = 0; k + 1 < section.length; k++) {
    const [w0, v0] = section[k]!;
    const [w1, v1] = section[k + 1]!;
    const rise = Math.hypot(w1 - w0, v1 - v0);
    polygon(mesh, [at(f, u0, foot + v0, w0), at(f, u1, foot + v0, w0), at(f, u1, foot + v1, w1), at(f, u0, foot + v1, w1)],
      unit(add(mul(f.n, v1 - v0), mul(UP, w0 - w1))), [[u0, along], [u1, along], [u1, along + rise], [u0, along + rise]], attr,
      [alphas[k]!, alphas[k]!, alphas[k + 1]!, alphas[k + 1]!]);
    along += rise;
  }
  for (const [u, n] of [[u0, mul(f.t, -1)], [u1, f.t]] as Array<[number, V]>) {
    polygon(mesh, section.map(([w, v]) => at(f, u, foot + v, w)), n, section, attr, alphas);
  }
}

/**
 * The slit light in the shaft: a timber frame standing proud round a
 * narrow opening, a sill sloped to shed water, and a dark recess behind,
 * its reveals in shadow.
 */
function addSlit(m: KitMeshData, c: KitMeshData, f: Frame, { u0, u1, v0, v1 }: Rect, attr: Attr) {
  const { frame: F, proud: P, depth: D } = SLIT;
  box(m, f, [u0 - F, u0], [v0, v1], [-D, P], attr, "lrf", (face) => (face === "r" ? 0.5 : 0.95));
  box(m, f, [u1, u1 + F], [v0, v1], [-D, P], attr, "lrf", (face) => (face === "l" ? 0.5 : 0.95));
  box(m, f, [u0 - F, u1 + F], [v1, v1 + F], [-D, P], attr, "udlrf", (face) => (face === "d" ? 0.4 : 0.95));
  extrude(m, f, u0 - F, u1 + F, v0, SILL, attr, [0.6, 0.9, 1, 0.75, 0.5]);
  polygon(c, [at(f, u0, v0, -D), at(f, u1, v0, -D), at(f, u1, v1, -D), at(f, u0, v1, -D)], f.n, [[0, 0], [1, 0], [1, 1], [0, 1]], coat(DARK, 0.05));
}

/** Down a hand from its tail to its tip: how far from the hub, and its half width, in the dial's radius. */
const TURRET_HAND: UV[] = [[-0.21, 0.018], [0, 0.034], [0.64, 0.016], [0.69, 0.018], [0.73, 0.05], [0.77, 0.042], [0.885, 0]];
/** Gilt, as the coat draws it: a warm gold leaf, metal (UV1 x). */
const GILT: Attr = { color: KIT_GILT, alpha: 0.7, uv1: [1, 0] };

/**
 * A clock on a face of the shaft: a turned timber bezel, the painted dial
 * set back inside it (the shader paints it: KIT_MINERAL_CODE.dial), and one
 * gilt hand clear of the dial.
 */
function addClock({ mineral: m, coat: c }: KitMeshes, f: Frame, { stages, wood, hand, seed }: TurretPlan) {
  const { shaft, clock, dial: R } = stages;
  const point = (angle: number, r: number, w: number): V => at(f, shaft + Math.sin(angle) * r, clock + Math.cos(angle) * r, w);
  // The dial's plate, its edge meeting the foot of the bezel's chamfer.
  const ring = Array.from({ length: CLOCK_SIDES }, (_, k) => (k / CLOCK_SIDES) * Math.PI * 2);
  polygon(m, ring.map((angle) => point(angle, R, DIAL_PLATE)), f.n, ring.map((angle): UV => [Math.sin(angle), Math.cos(angle)]),
    mineral(KIT_MINERAL_CODE.dial, ICE, seed, hand));
  // The bezel, turned: from the boards over its front and down to the dial.
  const axes = (o: V): Axes => ({ o, x: f.t, y: f.n, z: cross(f.t, f.n) });
  const W = BEZEL.width;
  lathe(m, axes(at(f, shaft, clock, 0)), [[R + W, 0], [R + W, BEZEL.proud - 0.018], [R + W - 0.018, BEZEL.proud], [R + 0.04, BEZEL.proud], [R, DIAL_PLATE]],
    CLOCK_SIDES, timber(mul(wood, 0.7), seed), { around: R + W / 2, alphas: [0.45, 0.9, 1, 1, 0.55] });
  // The hand: a blade with a ridge down its middle, its edges square.
  const [edge, ridge] = [0.05, 0.066];
  const on = (along: number, across: number, w: number): V => {
    const [sin, cos] = [Math.sin(hand), Math.cos(hand)];
    return at(f, shaft + (sin * along + cos * across) * R, clock + (cos * along - sin * across) * R, w);
  };
  const face = (corners: V[], facing: V) => {
    const n = unit(cross(sub(corners[1]!, corners[0]!), sub(corners[2]!, corners[0]!)));
    polygon(c, corners, dot(n, facing) < 0 ? mul(n, -1) : n, corners.map((): UV => [0, 0]), GILT);
  };
  for (let k = 0; k + 1 < TURRET_HAND.length; k++) {
    const [a, ha] = TURRET_HAND[k]!;
    const [b, hb] = TURRET_HAND[k + 1]!;
    for (const side of [-1, 1]) {
      const outward = sub(on(0, side, 0), on(0, 0, 0));
      const [p, q] = [on(a, side * ha, edge), on(b, side * hb, edge)];
      const tip = hb === 0;
      face(tip ? [on(a, 0, ridge), q, p] : [on(a, 0, ridge), on(b, 0, ridge), q, p], f.n);
      face([p, q, on(b, side * hb, edge - 0.012), on(a, side * ha, edge - 0.012)], outward);
    }
  }
  // Its domed boss on the arbor, and the counterweight's small disc.
  lathe(c, axes(at(f, shaft, clock, 0)), [[0.035, DIAL_PLATE], [0.078 * R, 0.044], [0.085 * R, 0.06], [0.05 * R, 0.08], [0, 0.089]], 10, GILT);
  lathe(c, axes(on(-0.23, 0, 0)), [[0.05 * R, edge - 0.012], [0.055 * R, 0.062], [0, 0.069]], 8, GILT);
}

// --------------------------------------------------------------- lean-to
const LEAN_DROP = 0.4;
const LEAN_WALL = 1.2;
const LEAN_ROOF = 0.04;

type LeaningDoor = { color: V; panels: boolean; lean: number; shift: number; width: number; height: number };
/** What lines the open front, from its left seen from the front, so a kart meeting the box meets something. */
export type LeanToFrontThing =
  | { kind: "pallets"; u0: number; u1: number; count: number }
  | { kind: "boards"; u0: number; u1: number; layers: number; color: V }
  | { kind: "crates"; u0: number; u1: number; stack: number; tone: number };
export type LeanToPlan = {
  id: string;
  size: Size;
  wood: V;
  front: LeanToFrontThing[];
  /** Behind them, against the back: the doors and the carpet, by their centres from the left. */
  doorsAt: number;
  carpetAt: number;
  doors: LeaningDoor[];
  carpet: { radius: number; height: number; color: V; lean: number };
  seed: number;
};
/** Front things stand this far behind the front plane, clear of the posts' feet. */
export const LEAN_FRONT = 0.17;
const PALLET = { width: 1.2, depth: 0.8, height: 0.144 };
const CRATE = { height: 0.32, depth: 0.42 };

export function planLeanTo(size: Size, id: string): LeanToPlan {
  const wood = weathered(stream(id, "timber"));
  const nextDoor = stream(id, "doors");
  const paints = [PAINT.steel, PAINT.sage, ICE, RUST];
  const doors = Array.from({ length: 4 + Math.floor(nextDoor() * 4) }, () => ({
    color: agePaint(pick(nextDoor, paints), nextDoor(), 0.6 + nextDoor() * 0.4),
    panels: nextDoor() < 0.55,
    lean: 0.1 + nextDoor() * 0.08,
    shift: (nextDoor() - 0.5) * 0.06,
    width: 0.74 + nextDoor() * 0.12,
    height: 1.9 + nextDoor() * 0.14,
  }));
  // Each door rests on the one behind it, so leans no further than it.
  // Each a little to one side of the one behind, so every door's edge shows.
  const leans = doors.map((door) => door.lean).sort((a, b) => b - a);
  const side = nextDoor() < 0.5 ? -1 : 1;
  doors.forEach((door, k) => {
    door.lean = leans[k]!;
    door.shift += side * (k - (doors.length - 1) / 2) * 0.065;
  });
  // The front, wall to wall with gaps under 0.1 m: a pallet stack and a
  // board stack first, in an order by seed, then whatever fits, crates
  // filling the last of it.
  const nextFront = stream(id, "front");
  const queue: Array<LeanToFrontThing["kind"]> = nextFront() < 0.5 ? ["pallets", "boards"] : ["boards", "pallets"];
  const front: LeanToFrontThing[] = [];
  const end = size.x - 0.05;
  let u = 0.05;
  while (end - u > 0.2) {
    const room = end - u;
    const wanted = queue.shift() ?? (nextFront() < 0.3 ? "pallets" : nextFront() < 0.5 ? "boards" : "crates");
    // Two pallet stacks at most, so a long shelter keeps to its estimate.
    const pallets = front.filter((thing) => thing.kind === "pallets").length;
    const asked = wanted === "pallets" && pallets >= 2 ? "boards" : wanted;
    const kind = asked === "pallets" && room < PALLET.width ? "crates" : asked === "boards" && room < 1.2 ? "crates" : asked;
    const width = kind === "pallets" ? PALLET.width : kind === "boards" ? Math.min(room, 1.2 + nextFront() * 1.2) : Math.min(room, 0.45 + nextFront() * 0.1);
    const u1 = u + width;
    front.push(
      kind === "pallets"
        ? { kind, u0: u, u1, count: 4 + Math.floor(nextFront() * 4) }
        : kind === "boards"
          ? { kind, u0: u, u1, layers: 4 + Math.floor(nextFront() * 4), color: weathered(nextFront, 0.5) }
          : { kind, u0: u, u1, stack: 1 + Math.floor(nextFront() * 3), tone: 0.9 + nextFront() * 0.2 },
    );
    u = u1 + 0.03 + nextFront() * 0.07;
  }
  // The doors and the carpet against the back, apart, in an order by seed.
  const nextBack = stream(id, "back");
  const spare = Math.max(0, size.x - 0.2 - 1.3 - 0.5);
  const doorsFirst = nextBack() < 0.5;
  const first = 0.1 + nextBack() * spare * 0.5;
  const second = first + (doorsFirst ? 1.3 : 0.5) + nextBack() * (spare - (first - 0.1));
  const nextCarpet = stream(id, "carpet");
  const carpets = [linear("#8a3a2c"), linear("#4e6a74"), linear("#6c4a6a"), linear("#9a6a3a")];
  return {
    id,
    size,
    wood,
    front,
    doorsAt: doorsFirst ? first + 0.65 : second + 0.65,
    carpetAt: doorsFirst ? second + 0.25 : first + 0.25,
    doors,
    carpet: {
      radius: 0.13 + nextCarpet() * 0.05,
      height: 1.4 + nextCarpet() * 0.45,
      color: pick(nextCarpet, carpets),
      lean: (nextCarpet() - 0.5) * 0.1,
    },
    seed: pieceSeed(id),
  };
}

export function buildLeanTo(plan: LeanToPlan): KitPiece {
  const meshes = createEmptyKitMeshes();
  const standIn = createEmptyKitShadow();
  const { size, seed, wood } = plan;
  const m = meshes.mineral;
  const c = meshes.coat;
  const hx = size.x / 2;
  const hz = size.z / 2;
  const H = size.y;
  const roofAt = (z: number) => H - LEAN_DROP * ((z + hz) / size.z);
  // The roof: boards running down its slope, its underside darker.
  const slope = Math.hypot(size.z, LEAN_DROP);
  const n = unit([0, size.z, LEAN_DROP]);
  const roofBoards = timber(wood, seed, 0.2);
  const roofUnder = timber(mul(wood, 0.9), seed, 0.2, 0.6);
  const corner = (x: number, z: number, drop: number): V => [x, roofAt(z) - drop, z];
  polygon(m, [corner(-hx, -hz, 0), corner(hx, -hz, 0), corner(hx, hz, 0), corner(-hx, hz, 0)], n,
    [[0, -hx], [0, hx], [slope, hx], [slope, -hx]], roofBoards);
  polygon(m, [corner(-hx, -hz, LEAN_ROOF), corner(hx, -hz, LEAN_ROOF), corner(hx, hz, LEAN_ROOF), corner(-hx, hz, LEAN_ROOF)], mul(n, -1),
    [[0, -hx], [0, hx], [slope, hx], [slope, -hx]], roofUnder);
  polygon(m, [corner(-hx, hz, LEAN_ROOF), corner(hx, hz, LEAN_ROOF), corner(hx, hz, 0), corner(-hx, hz, 0)], [0, 0, 1],
    [[0, 0], [size.x, 0], [size.x, LEAN_ROOF], [0, LEAN_ROOF]], timber(mul(wood, 0.85), seed));
  for (const sx of [-1, 1]) {
    polygon(m, [corner(sx * hx, -hz, LEAN_ROOF), corner(sx * hx, hz, LEAN_ROOF), corner(sx * hx, hz, 0), corner(sx * hx, -hz, 0)], [sx, 0, 0],
      [[0, 0], [slope, 0], [slope, LEAN_ROOF], [0, LEAN_ROOF]], timber(mul(wood, 0.85), seed));
  }
  // Plates front and back under the roof, rafters between, and the posts.
  const frame = timber(mul(wood, 0.95), seed);
  const frontZ = hz - 0.06;
  const frontTop = roofAt(frontZ) - LEAN_ROOF;
  beam(m, [-hx, frontTop - 0.075, frontZ], [hx, frontTop - 0.075, frontZ], UP, 0.1, 0.15, frame, "wWDab");
  const backZ = -hz + 0.06;
  const backTop = roofAt(backZ) - LEAN_ROOF;
  beam(m, [-hx, backTop - 0.075, backZ], [hx, backTop - 0.075, backZ], UP, 0.1, 0.15, frame, "WDab");
  for (let x = -hx + 0.6; x < hx - 0.3; x += 0.6) {
    const a: V = [x, roofAt(backZ) - LEAN_ROOF - 0.06, backZ + 0.05];
    const b: V = [x, roofAt(frontZ) - LEAN_ROOF - 0.06, frontZ - 0.05];
    beam(m, a, b, UP, 0.05, 0.12, timber(mul(wood, 0.88), seed, 0, 0.8), "wWD");
  }
  // Corner posts stand inside the end walls' boards, never in their plane.
  const posts = [-hx + 0.08, hx - 0.08];
  for (let x = -hx + BAY; x < hx - 0.6; x += BAY) posts.push(x);
  const feet = mineral(KIT_MINERAL_CODE.concrete, CONCRETE, seed);
  for (const x of posts) {
    box(m, { o: [x, 0, frontZ], t: [1, 0, 0], n: [0, 0, 1] }, [-0.1, 0.1], [0, 0.08], [-0.1, 0.1], feet, "ulrfb");
    beam(m, [x, 0.08, frontZ], [x, frontTop - 0.15, frontZ], [0, 0, 1], 0.1, 0.1, frame);
  }
  for (const sx of [-1, 1]) beam(m, [sx * (hx - 0.08), 0, backZ], [sx * (hx - 0.08), backTop - 0.15, backZ], [0, 0, 1], 0.1, 0.1, frame);
  // Boarded back and end walls to 1.2 m, both faces, open above.
  const wallBoards = timber(mul(wood, 0.97), seed, 0.15);
  const inside = timber(mul(wood, 0.9), seed, 0.15, 0.7);
  const frames = walls(hx, hz);
  const t = 0.025;
  for (const side of ["back", "left", "right"] as const) {
    const f = frames[side];
    // The end walls stop short of the front posts: the left's u runs from
    // the back, the right's from the front.
    const u0 = side === "right" ? 0.12 : 0;
    const width = side === "back" ? size.x : side === "left" ? size.z - 0.12 : size.z;
    boards(m, f, { u0, u1: width, v0: 0, v1: LEAN_WALL }, wallBoards, "along");
    const inner: Frame = { o: at(f, width, 0, -t), t: mul(f.t, -1), n: mul(f.n, -1) };
    boards(m, inner, { u0: 0, u1: width - u0, v0: 0, v1: LEAN_WALL }, inside, "along");
    polygon(m, [at(f, u0, LEAN_WALL, 0), at(f, width, LEAN_WALL, 0), at(f, width, LEAN_WALL, -t), at(f, u0, LEAN_WALL, -t)], UP,
      [[u0, 0], [width, 0], [width, t], [u0, t]], wallBoards);
  }
  // Against the back: the doors leaning on what stands behind the shelter
  // (a workshop's end), each resting on the one behind it, and the carpet.
  const wallIn = -hz + t;
  {
    const mid = -hx + plan.doorsAt;
    const thick = 0.04;
    let behind: { foot: number; lean: number } | null = null;
    for (const door of plan.doors) {
      const { width, height } = door;
      const top = height * Math.cos(door.lean);
      let footZ = -hz + 0.03 + height * Math.sin(door.lean);
      if (behind) {
        // Clear of the door behind at its foot and where its top meets it.
        const face = (y: number) => behind!.foot - y * Math.tan(behind!.lean) + thick / Math.cos(behind!.lean);
        footZ = Math.max(footZ, face(0) + 0.008, face(top) + top * Math.tan(door.lean) + 0.008);
      }
      behind = { foot: footZ, lean: door.lean };
      const up: V = [0, Math.cos(door.lean), -Math.sin(door.lean)];
      const out: V = [0, Math.sin(door.lean), Math.cos(door.lean)];
      const o: V = [mid + door.shift - width / 2, 0, footZ];
      const p = (u: number, v: number, w: number): V => add(add(add(o, [u, 0, 0]), mul(up, v)), mul(out, w));
      const quad: UV[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
      polygon(c, [p(0, 0, thick), p(width, 0, thick), p(width, height, thick), p(0, height, thick)], out, quad, coat(door.color, 0.3));
      polygon(c, [p(0, height, 0), p(width, height, 0), p(width, height, thick), p(0, height, thick)], up, quad, coat(mul(door.color, 0.85), 0.3));
      for (const [u, sx] of [[0, -1], [width, 1]] as const) {
        polygon(c, [p(u, 0, 0), p(u, 0, thick), p(u, height, thick), p(u, height, 0)], [sx, 0, 0], quad, coat(mul(door.color, 0.8), 0.3));
      }
      if (door.panels) {
        const panel = (width - 0.3) / 2;
        for (const [v0, v1] of [[0.12, height * 0.46], [height * 0.53, height - 0.12]]) {
          for (const [a, b] of [[0.1, 0.1 + panel], [width - 0.1 - panel, width - 0.1]]) {
            polygon(c, [p(a, v0, thick + 0.004), p(b, v0, thick + 0.004), p(b, v1, thick + 0.004), p(a, v1, thick + 0.004)], out, quad, coat(mul(door.color, 0.86), 0.3));
          }
        }
      }
    }
    // A rolled carpet standing on end, leaning a little.
    const { radius, height, color, lean } = plan.carpet;
    const footAt: V = [-hx + plan.carpetAt, 0, wallIn + radius + 0.05];
    const top: V = [footAt[0] + Math.sin(lean) * height, Math.cos(lean) * height, footAt[2]];
    tube(m, footAt, top, radius, radius * 0.97, 8, cloth(color, seed));
    const ring = Array.from({ length: 8 }, (_, k) => {
      const a = (k / 8) * Math.PI * 2;
      return add(top, [Math.cos(a) * radius * 0.97, 0, Math.sin(a) * radius * 0.97]);
    });
    polygon(m, ring, UP, ring.map(() => [0, 0] as UV), cloth(mul(color, 0.6), seed));
  }
  // Along the front, just behind the posts: pallet stacks, board stacks on
  // bearers, and crates.
  const z1 = hz - LEAN_FRONT;
  const level: Frame = { o: [-hx, 0, 0], t: [1, 0, 0], n: [0, 0, 1] };
  const nextJitter = stream(plan.id, "front-jitter");
  for (const thing of plan.front) {
    const { u0, u1 } = thing;
    if (thing.kind === "pallets") {
      const z0 = z1 - PALLET.depth;
      const pale = mix(HARDWOOD, SILVER, 0.6);
      const pw = u1 - u0;
      for (let k = 0; k < thing.count; k++) {
        const y = k * PALLET.height;
        const dx = (nextJitter() - 0.5) * 0.04;
        const attr = timber(mul(pale, 0.9 + nextJitter() * 0.2), seed, 0.1);
        const f: Frame = { o: [-hx + u0 + dx, y, 0], t: [1, 0, 0], n: [0, 0, 1] };
        box(m, f, [0, pw], [0.122, 0.144], [z0, z1], attr, k === thing.count - 1 ? "uflr" : "flr");
        box(m, f, [0, pw], [0, 0.022], [z0, z1], attr, "flr");
        for (const u of [0, pw / 2 - 0.07, pw - 0.14]) box(m, f, [u, u + 0.14], [0.022, 0.122], [z0, z1], attr, "flr");
        polygon(c, [at(f, 0, 0.022, z0 + PALLET.depth / 2), at(f, pw, 0.022, z0 + PALLET.depth / 2), at(f, pw, 0.122, z0 + PALLET.depth / 2), at(f, 0, 0.122, z0 + PALLET.depth / 2)], [0, 0, 1],
          [[0, 0], [1, 0], [1, 1], [0, 1]], coat(mul(pale, 0.22), 0.1));
      }
    } else if (thing.kind === "boards") {
      // Its bearers' tops clear of the posts' feet (0.08 m).
      const bearer = timber(mul(wood, 0.8), seed);
      for (const u of [u0 + 0.2, u1 - 0.2]) box(m, level, [u - 0.05, u + 0.05], [0, 0.075], [z1 - 0.6, z1 - 0.02], bearer, "uflr");
      for (let k = 0; k < thing.layers; k++) {
        const y = 0.075 + k * 0.026;
        let z = z1;
        for (let b = 0; b < 3; b++) {
          const w = 0.17 + nextJitter() * 0.03;
          const du = (nextJitter() - 0.5) * 0.06;
          box(m, level, [u0 + 0.03 + du, u1 - 0.03 + du], [y, y + 0.024], [z - w, z - 0.005], timber(mul(thing.color, 0.9 + nextJitter() * 0.2), seed), k === thing.layers - 1 ? "uflr" : "flr");
          z -= w;
        }
      }
    } else {
      const crate = slatted(mul(mix(HARDWOOD, SILVER, 0.5), thing.tone), seed, 0.1);
      for (let k = 0; k < thing.stack; k++) {
        const y = k * CRATE.height;
        box(m, level, [u0, u1], [y, y + CRATE.height - 0.005], [z1 - CRATE.depth, z1], crate, k === thing.stack - 1 ? "uflr" : "flr");
      }
    }
  }
  // The stand-in: the roof and the back wall.
  shadowFace(standIn, [corner(-hx, -hz, 0), corner(hx, -hz, 0), corner(hx, hz, 0), corner(-hx, hz, 0)], n);
  shadowFace(standIn, [[-hx, 0, -hz], [hx, 0, -hz], [hx, H, -hz], [-hx, H, -hz]], [0, 0, -1]);
  return { meshes, standIn };
}

// ---------------------------------------------------------- market stall
/** Awning cloths, sun-faded: never the same as a neighbour's. */
export const KIT_AWNINGS = ["stripes", "blue-grey", "ochre", "teal", "canvas"] as const;
export type KitAwning = (typeof KIT_AWNINGS)[number];
const AWNING_COLOR: Record<KitAwning, V> = {
  stripes: mix(RUST, ICE, 0.12),
  "blue-grey": linear("#7f8d98"),
  ochre: linear("#c39550"),
  teal: linear("#5f8f8a"),
  canvas: linear("#d6ccb4"),
};
const STALL_POST = MARKET_STALL_FRAME.post;
const BACK_RAIL = 2.3;
const FRONT_RAIL = 2.0;
const AWNING_REACH = 0.6;
/**
 * A crate is turned up to this about upright (radians), so copies do not
 * read as clones: its corners swing out under 0.015 m, within the goods'
 * gaps and their room at the ends.
 */
const STALL_CRATE_TURN = (3 * Math.PI) / 180;
/** A display crate tilts this far toward the lane, its back on a block. */
const STALL_CRATE_TILT = (24 * Math.PI) / 180;

/** What a display crate holds: an orchard valley's own. */
export const KIT_PRODUCE = ["red-apples", "pears", "jars", "green-apples", "bottles"] as const;
export type KitProduce = (typeof KIT_PRODUCE)[number];
/** A good beneath the counter (planMarketStallGoods), with what a display crate holds. */
export type StallGood = MarketStallGood & { produce: KitProduce };
export type MarketStallPlan = {
  id: string;
  size: Size;
  awning: KitAwning;
  stripeWidth: number;
  scalloped: boolean;
  sag: number;
  counter: { kind: KitAwning; color: V; stripes: number };
  humps: Array<{ u: number; w: number; height: number; radius: number }>;
  supports: "trestles" | "crates";
  goods: StallGood[];
  wood: V;
  seed: number;
};

/**
 * A stall's plan. `awning` overrides its own choice, so a course can keep
 * neighbours' awnings apart (course-building-kit.ts).
 */
export function planMarketStall(size: Size, id: string, awning?: KitAwning): MarketStallPlan {
  const own = pick(stream(id, "awning"), KIT_AWNINGS);
  const chosen = awning ?? own;
  const nextLook = stream(id, "awning-look");
  const nextCounter = stream(id, "counter-cloth");
  // The counter's cloth: plain canvas, or Ice stripes on a colour, never the awning's cloth.
  const counters = KIT_AWNINGS.filter((kind) => kind !== chosen);
  const counterKind = pick(nextCounter, counters);
  const counter = counterKind === "canvas"
    ? { kind: counterKind, color: mul(AWNING_COLOR.canvas, 0.97), stripes: 0 }
    : { kind: counterKind, color: AWNING_COLOR[counterKind], stripes: 15 + Math.floor(nextCounter() * 11) };
  const nextHump = stream(id, "humps");
  const humps = Array.from({ length: 2 + Math.floor(nextHump() * 3) }, () => ({
    u: 0.15 + nextHump() * 0.7,
    w: 0.25 + nextHump() * 0.5,
    height: 0.08 + nextHump() * 0.12,
    radius: 0.2 + nextHump() * 0.18,
  }));
  // Beneath: crates and sacks along the counter, their display crates'
  // kinds stepping along the stall from one set by the awning, so
  // neighbors (whose awnings differ) start apart.
  const planned = planMarketStallGoods(size, id);
  const first = KIT_AWNINGS.indexOf(chosen);
  let shown = 0;
  const goods: StallGood[] = planned.goods.map((good) => ({
    ...good,
    produce: good.kind === "display" ? KIT_PRODUCE[(first + shown++ * planned.step) % KIT_PRODUCE.length]! : "red-apples",
  }));
  const nextWood = stream(id, "timber");
  return {
    id,
    size,
    awning: chosen,
    stripeWidth: 18 + Math.floor(nextLook() * 7),
    scalloped: nextLook() < 0.5,
    sag: 0.03 + nextLook() * 0.03,
    counter,
    humps,
    supports: stream(id, "supports")() < 0.5 ? "trestles" : "crates",
    goods,
    wood: weathered(nextWood, 0.25),
    seed: pieceSeed(id),
  };
}

/**
 * A modelled good (course-models.ts) under the counter, from its own
 * stream: centred across its place at `x`, its foot at `y`, tilted `tilt`
 * toward the lane about its front foot, turned up to `turn` either way
 * about upright (a crate a few degrees) and mirrored about half the time,
 * then set back so its foremost point, its heap's included, is at `front`;
 * or, given `center`, with its center that far behind `front` (a sack, no
 * wider than its place whatever its turn); with its own seed for its
 * detail. Returns its frame on the floor, along its turn, and where under
 * that frame its back's foot stands, and how high.
 */
function addStallGood(
  meshes: KitMeshes,
  model: CourseModel,
  x: number,
  y: number,
  front: number,
  next: () => number,
  { tilt = 0, turn: most = STALL_CRATE_TURN, center }: { tilt?: number; turn?: number; center?: number } = {},
) {
  const source = getCourseModelMesh(model).meshes;
  const seed = Math.min(next(), 0.998);
  const turn = (next() * 2 - 1) * most;
  const mirror = next() < 0.5;
  const { y: height, z: depth } = COURSE_MODELS[model].size;
  const [cosT, sinT, cosA, sinA] = [Math.cos(tilt), Math.sin(tilt), Math.cos(turn), Math.sin(turn)];
  // Tilted about its front foot, then centred over the floor.
  const tilted = (px: number, py: number, pz: number): V => {
    const [ty, tz] = [py + height / 2, pz - depth / 2];
    return [px, ty * cosT - tz * sinT, ty * sinT + tz * cosT];
  };
  const middle = -depth / 2 * cosT;
  const turned = ([px, py, pz]: V): V => [px * cosA + (pz - middle) * sinA, py, -px * sinA + (pz - middle) * cosA];
  let foremost = -Infinity;
  const sx = mirror ? -1 : 1;
  for (const finish of center === undefined ? KIT_FINISHES : []) {
    const { positions } = source[finish];
    for (let i = 0; i < positions.length; i += 3) {
      foremost = Math.max(foremost, turned(tilted(sx * positions[i]!, positions[i + 1]!, positions[i + 2]!))[2]);
    }
  }
  // Untilted, its center turns in place: the frame's origin.
  const z = front - (center ?? foremost);
  mergeKitMeshes(meshes, source, (px, py, pz) => add(turned(tilted(px, py, pz)), [x, y, z]),
    (nx, ny, nz) => {
      const [ty, tz] = [ny * cosT - nz * sinT, ny * sinT + nz * cosT];
      return [nx * cosA + tz * sinA, ty, -nx * sinA + tz * cosA];
    }, { seed, mirror });
  const floor: Frame = { o: [x, y, z], t: [cosA, 0, -sinA], n: [sinA, 0, cosA] };
  return { floor, back: -depth * cosT - middle, lift: depth * sinT };
}

export function buildMarketStall(plan: MarketStallPlan): KitPiece {
  const meshes = createEmptyKitMeshes();
  const standIn = createEmptyKitShadow();
  const { size, seed, wood } = plan;
  const m = meshes.mineral;
  const hx = size.x / 2;
  const hz = size.z / 2;
  const H = size.y;
  const frame = timber(wood, seed);
  // The frame: four posts at the box's corners, the front pair leaning out.
  const lean = 0.06;
  const p = STALL_POST / 2;
  const backFoot = (sx: number): V => [sx * (hx - p), 0, -hz + p];
  const backTop = (sx: number): V => [sx * (hx - p), BACK_RAIL, -hz + p];
  const frontFoot = (sx: number): V => [sx * (hx - p), 0, hz - p];
  const frontTop = (sx: number): V => [sx * (hx - p), FRONT_RAIL, hz - p + lean];
  for (const sx of [-1, 1]) {
    beam(m, backFoot(sx), backTop(sx), [0, 0, 1], STALL_POST, STALL_POST, frame, "wWdD");
    beam(m, frontFoot(sx), frontTop(sx), [1, 0, 0], STALL_POST, STALL_POST, frame, "wWdD");
    // One diagonal brace each end.
    const a: V = [sx * (hx - p), H + 0.15, -hz + p];
    const b: V = [sx * (hx - p), FRONT_RAIL - 0.12, hz - p + lean * 0.94];
    beam(m, a, b, [1, 0, 0], 0.045, 0.045, frame, "wWd");
  }
  // A long stall's middle posts, under the middle of its rails, and a
  // bearer between them under the middle of its counter.
  const bays = stallBays(size);
  if (bays > 1) {
    beam(m, [0, 0, -hz + p], [0, BACK_RAIL, -hz + p], [0, 0, 1], STALL_POST, STALL_POST, frame, "wWdD");
    beam(m, [0, 0, hz - p], [0, FRONT_RAIL, hz - p + lean], [1, 0, 0], STALL_POST, STALL_POST, frame, "wWdD");
    beam(m, [0, H - 0.1, -hz + p], [0, H - 0.1, hz - p], UP, 0.04, 0.06, frame, "wWD");
  }
  beam(m, add(backTop(-1), [-0.03, -0.04, 0]), add(backTop(1), [0.03, -0.04, 0]), UP, 0.06, 0.07, frame, "wWdD");
  beam(m, add(frontTop(-1), [-0.03, -0.04, 0]), add(frontTop(1), [0.03, -0.04, 0]), UP, 0.06, 0.07, frame, "wWdD");
  // The awning: from the back rail down to the front rail, sagging between,
  // and on past the box's front to its valance.
  const awningColor = AWNING_COLOR[plan.awning];
  const awningPattern = plan.awning === "stripes" ? KIT_CLOTH.stripes + plan.stripeWidth : 0;
  const awningAttr = cloth(awningColor, seed, awningPattern);
  const zBack = -hz;
  const zRail = hz - p + lean;
  const zEdge = hz + AWNING_REACH;
  const columns = 5;
  const rows = 4;
  const zs = [zBack, (zBack + zRail) / 2, zRail, zEdge];
  const ys = [BACK_RAIL, (BACK_RAIL + FRONT_RAIL) / 2, FRONT_RAIL, FRONT_RAIL - AWNING_REACH * 0.42];
  const awningPoint = (i: number, j: number): V => {
    const x = -hx - 0.02 + (i / (columns - 1)) * (size.x + 0.04);
    // Each bay's cloth sags on its own between its posts.
    const across = Math.abs(Math.sin((i / (columns - 1)) * Math.PI * bays));
    const sagAt = j === 1 ? plan.sag : j === 3 ? plan.sag * 0.7 : 0;
    return [x, ys[j]! + 0.005 - sagAt * (0.4 + 0.6 * across) - (j === 3 ? 0.025 * across : 0), zs[j]!];
  };
  sheet(m, columns, rows, awningPoint, (i, j) => [awningPoint(i, j)[0] + hx, zs[j]! - zBack], awningAttr, UP, { back: 0.62 });
  // The valance: straight or scalloped, hanging from the awning's edge.
  const drop = 0.17;
  const edge = (x: number): V => {
    const t = (x + hx + 0.02) / (size.x + 0.04);
    const across = Math.abs(Math.sin(t * Math.PI * bays));
    return [x, ys[3]! + 0.005 - plan.sag * 0.7 * (0.4 + 0.6 * across) - 0.025 * across, zEdge];
  };
  const valance = cloth(mul(awningColor, 0.97), seed, awningPattern);
  const valanceBack = cloth(mul(awningColor, 0.97), seed, awningPattern, 0.62);
  const scallops = plan.scalloped ? Math.max(4, Math.round(size.x / 0.4)) : 1;
  const x0 = -hx - 0.02;
  const x1 = hx + 0.02;
  for (let k = 0; k < scallops; k++) {
    const a = x0 + ((x1 - x0) * k) / scallops;
    const b = x0 + ((x1 - x0) * (k + 1)) / scallops;
    const ea = edge(a);
    const eb = edge(b);
    const corners: V[] = plan.scalloped
      ? [ea, eb, add(eb, [0, -drop * 0.55, 0.004]), add(edge((a + b) / 2), [0, -drop, 0.008]), add(ea, [0, -drop * 0.55, 0.004])]
      : [ea, eb, add(eb, [0, -drop, 0.006]), add(ea, [0, -drop, 0.006])];
    const uvs = corners.map((q) => [q[0] + hx, q[1]] as UV);
    polygon(m, corners, [0, 0, 1], uvs, valance);
    polygon(m, corners, [0, 0, -1], uvs, valanceBack);
  }
  // The counter's boards, under the cloth thrown over them.
  const board = timber(mul(wood, 0.95), seed, 0.15);
  box(m, { o: [0, 0, 0], t: [1, 0, 0], n: [0, 0, 1] }, [-hx + 0.04, hx - 0.04], [H - 0.035, H], [-hz + 0.06, hz - 0.08], board, "db");
  // The cloth: lumpy where goods sit beneath, hanging about 0.3 m down the
  // front and ends.
  const counterAttr = cloth(plan.counter.color, seed, plan.counter.stripes ? KIT_CLOTH.stripes + plan.counter.stripes : 0);
  const hang = 0.3;
  const out = 0.025;
  const cx = hx + out;
  const czf = hz + out;
  const czb = -hz + 0.04;
  const hump = (x: number, z: number) => {
    let y = 0;
    for (const h of plan.humps) {
      const dx = x - (-hx + h.u * size.x);
      const dz = z - (-hz + h.w * size.z);
      const d2 = (dx * dx + dz * dz) / (h.radius * h.radius);
      y = Math.max(y, h.height * Math.exp(-d2 * 1.6));
    }
    return y;
  };
  const top = H + 0.012;
  const tc = 6;
  const tr = 3;
  const topPoint = (i: number, j: number): V => {
    const x = -cx + (i / (tc - 1)) * 2 * cx;
    const z = czb + (j / (tr - 1)) * (czf - czb);
    const inner = i > 0 && i < tc - 1 && j > 0 && j < tr - 1;
    return [x, top + (inner ? hump(x, z) : hump(x, z) * 0.3), z];
  };
  sheet(m, tc, tr, topPoint, (i, j) => [topPoint(i, j)[0] + hx, topPoint(i, j)[2]], counterAttr, UP);
  const hem = (x: number) => Math.sin(x * 9.1 + plan.seed * 20) * 0.015;
  // The front drape falls in a few soft folds, deepening toward the hem.
  const dc = 9;
  const folds = 2 + (Math.floor(plan.seed * 7) % 2);
  const drapeTop = (i: number): V => {
    const t = (i / (dc - 1)) * (tc - 1);
    const k = Math.min(tc - 2, Math.floor(t));
    return mix(topPoint(k, tr - 1), topPoint(k + 1, tr - 1), t - k);
  };
  const fold = (i: number) => Math.sin((i / (dc - 1)) * Math.PI) * Math.cos((i / (dc - 1)) * Math.PI * 2 * folds + plan.seed * 6) * 0.018;
  sheet(m, dc, 3, (i, j) => {
    const q = drapeTop(i);
    if (j === 0) return q;
    const depth = j === 1 ? 0.45 : 1;
    return [q[0], top - hang * (j === 1 ? 0.5 : 1) + (j === 2 ? hem(q[0]) : 0), czf + 0.012 + 0.004 + fold(i) * depth];
  }, (i, j) => [drapeTop(i)[0] + hx, -hang * j * 0.5], counterAttr, [0, 0, 1], { alpha: (_, j) => (j === 0 ? 1 : j === 1 ? 0.9 : 0.8) });
  for (const sx of [-1, 1]) {
    sheet(m, tr, 2, (j, row) => {
      const q = topPoint(sx < 0 ? 0 : tc - 1, j);
      return row === 0 ? q : [sx * (cx + 0.012), top - hang + hem(q[2] + sx), q[2]];
    }, (j, row) => [topPoint(0, j)[2], row === 0 ? 0 : -hang], counterAttr, [sx, 0, 0], { alpha: (_, row) => (row === 0 ? 1 : 0.8) });
  }
  sheet(m, tc, 2, (i, j) => {
    const q = topPoint(i, 0);
    return j === 0 ? q : [q[0], top - 0.1, czb - 0.004];
  }, (i, j) => [topPoint(i, 0)[0] + hx, j * 0.1], counterAttr, [0, 0, -1]);
  // Supports at the ends, behind the goods: trestles or stacked crates.
  const support = timber(mul(wood, 0.9), seed);
  const front = hz - 0.015;
  const behind = front - 0.42;
  for (const sx of [-1, 1]) {
    const x = sx * (hx - 0.18);
    if (plan.supports === "trestles") {
      const z0 = -hz + 0.1;
      const zm = (z0 + behind) / 2;
      for (const z of [z0, behind]) {
        beam(m, [x, 0, z], [x, H - 0.035, zm + (z - zm) * 0.25], [1, 0, 0], 0.045, 0.045, support, "wWdD");
      }
      beam(m, [x, H - 0.1, z0], [x, H - 0.1, behind], UP, 0.04, 0.06, support, "wWD");
    } else {
      for (let k = 0; k < 2; k++) {
        const f: Frame = { o: [x, k * 0.36, 0], t: [1, 0, 0], n: [0, 0, 1] };
        box(m, f, [-0.14, 0.14], [0, 0.35], [Math.max(-hz + 0.05, behind - 0.5), behind], slatted(mul(wood, 1.05), seed, 0.11), "lrfb");
      }
    }
  }
  // Beneath, to the front: display crates, plain crates, and sacks.
  for (const [index, good] of plan.goods.entries()) {
    const xa = -hx + good.u0;
    const xb = -hx + good.u1;
    const next = stream(plan.id, `good-${index}`);
    if (good.kind === "sack") {
      // Its sack, open on apples or grain or tied, turned any way about
      // upright (it has no front), centered in its place, 0.21 m back.
      addStallGood(meshes, good.open ? `sack-${good.open}` : "sack-tied", (xa + xb) / 2, 0, front, next, { turn: Math.PI, center: 0.21 });
      continue;
    }
    if (good.kind === "display") {
      // Its produce's crate, tilted to the lane on a block under its back.
      const { floor, back, lift } = addStallGood(meshes, `crate-${good.produce}`, (xa + xb) / 2, 0, front, next, { tilt: STALL_CRATE_TILT });
      box(m, floor, [-(xb - xa) / 2 + 0.04, (xb - xa) / 2 - 0.04], [0, lift], [back - 0.02, back + 0.1], timber(mul(mix(HARDWOOD, SILVER, 0.5), good.tone * 0.75), seed), "f");
      continue;
    }
    const stack = good.tall ? 2 : 1;
    const crate = COURSE_MODELS["crate-empty"].size.y;
    for (let k = 0; k < stack; k++) addStallGood(meshes, "crate-empty", (xa + xb) / 2, k * crate, front, next);
  }
  // The stand-in: the awning as one sloped quad, and the counter's box.
  shadowFace(standIn, [[-hx, BACK_RAIL, zBack], [hx, BACK_RAIL, zBack], [hx, ys[3]!, zEdge], [-hx, ys[3]!, zEdge]], unit([0, 1, (BACK_RAIL - ys[3]!) / (zEdge - zBack)]));
  shadowBox(standIn, hx, hz, 0, H);
  return { meshes, standIn };
}

// ------------------------------------------------------------- yard wall
/**
 * A yard wall's precast coping: its units' length (the shader draws their
 * joints), how far it oversails each face, and its section's heights down
 * from the box's top: its ridge, its edges, the drip at its outer edge,
 * and its bed on the wall. Its top is twice weathered, falling both ways
 * from the ridge, so two copings crossing at a corner never lie in one
 * plane; nor do their undersides, which rise a little to the drip.
 */
export const YARD_COPING = { unit: 0.6, oversail: 0.03, edge: 0.03, drip: 0.069, bed: 0.075 };
/**
 * A wall's long faces stand this far inside its box and its ends this
 * far: where one wall's end meets another wall's face in one plane, the
 * face is in front.
 */
const YARD_FACE_IN = 0.002;
const YARD_END_IN = 0.01;
/** One calm wash for every yard wall: cream, as the houses' cream. */
const YARD_WASH = WASH[0]!;

export type YardWallPlan = {
  id: string;
  size: Size;
  /** A repair on about one wall in three, on one face, from that face's left end. */
  repair: { face: "front" | "back"; u: number; v: number; radius: number } | null;
  seed: number;
};

export function planYardWall(size: Size, id: string): YardWallPlan {
  const next = stream(id, "repair");
  let repair: YardWallPlan["repair"] = null;
  if (next() < 1 / 3) {
    const radius = 0.2 + Math.round(next() * 4) * 0.05;
    // Clear of the tar band and the coping; the shader reads 9.99 m along at most.
    const low = KIT_TAR_BAND + radius * 0.85;
    const high = Math.max(low, size.y - YARD_COPING.bed - 0.05 - radius * 0.85);
    const reach = Math.max(0, Math.min(Math.max(size.x, size.z), 9.9) - 2 * (radius + 0.2));
    repair = {
      face: next() < 0.5 ? "front" : "back",
      u: radius + 0.2 + next() * reach,
      v: low + next() * (high - low),
      radius,
    };
  }
  return { id, size, repair, seed: pieceSeed(id) };
}

/**
 * A garden or yard wall of the Old Valley: rendered block on both faces
 * and both ends, in the houses' wash with their tar band at its foot,
 * under a precast concrete coping (YARD_COPING). It runs along its box's
 * longer side, x or z.
 */
export function buildYardWall(plan: YardWallPlan): KitPiece {
  if (plan.size.z <= plan.size.x) return buildStraightYardWall(plan);
  // Built along x, then turned a quarter about y: its x to the box's −z.
  const { x, y, z } = plan.size;
  const along = buildStraightYardWall({ ...plan, size: { x: z, y, z: x } });
  const turned = { meshes: createEmptyKitMeshes(), standIn: createEmptyKitShadow() };
  const quarter = (px: number, py: number, pz: number): V => [pz, py, -px];
  mergeKitMeshes(turned.meshes, along.meshes, quarter, quarter);
  mergeKitShadow(turned.standIn, along.standIn, quarter, quarter);
  return turned;
}

function buildStraightYardWall(plan: YardWallPlan): KitPiece {
  const meshes = createEmptyKitMeshes();
  const standIn = createEmptyKitShadow();
  const m = meshes.mineral;
  const { size, seed, repair } = plan;
  const hx = size.x / 2;
  const hz = size.z / 2;
  const face = hz - YARD_FACE_IN;
  const end = hx - YARD_END_IN;
  const top = size.y - YARD_COPING.bed;
  // Soft shadowing along its foot and under its coping.
  const shade = (_u: number, v: number) =>
    (v < 0.4 ? 0.8 + 0.2 * (v / 0.4) : 1) * (v > top - 0.3 ? 1 - 0.18 * ((v - (top - 0.3)) / 0.3) : 1);
  const stucco = (encoded = 0) => mineral(KIT_MINERAL_CODE.stucco, YARD_WASH, seed, encoded);
  const faces: Array<[Frame, number, "front" | "back" | null]> = [
    [{ o: [-hx, 0, face], t: [1, 0, 0], n: [0, 0, 1] }, size.x, "front"],
    [{ o: [hx, 0, -face], t: [-1, 0, 0], n: [0, 0, -1] }, size.x, "back"],
    [{ o: [end, 0, face], t: [0, 0, -1], n: [1, 0, 0] }, 2 * face, null],
    [{ o: [-end, 0, -face], t: [0, 0, 1], n: [-1, 0, 0] }, 2 * face, null],
  ];
  for (const [f, width, side] of faces) {
    const patch = repair && repair.face === side ? encodeRepair(repair) : 0;
    grid(m, f, width, top, [], [0.4, top - 0.3], stucco(patch), shade);
  }
  // The coping: its weathered top, its faces, and its undersides, with
  // the units' joints along it (UV1 y their length in centimetres); its
  // ends plain.
  const { oversail, edge, drip, bed } = YARD_COPING;
  const out = hz + oversail;
  const H = size.y;
  const along = mineral(KIT_MINERAL_CODE.concrete, CONCRETE, seed, YARD_COPING.unit * 100);
  const strip = (a: [number, number], b: [number, number], normal: V, alpha: number) =>
    polygon(m, [[-hx, a[1], a[0]], [hx, a[1], a[0]], [hx, b[1], b[0]], [-hx, b[1], b[0]]], normal,
      [[0, 0], [size.x, 0], [size.x, 1], [0, 1]], along, [alpha, alpha, alpha, alpha]);
  const fall = unit([0, out, edge]);
  const rise = unit([0, -oversail, bed - drip]);
  for (const sign of [1, -1]) {
    strip([0, H], [sign * out, H - edge], [0, fall[1], sign * fall[2]], 1);
    strip([sign * out, H - edge], [sign * out, H - drip], [0, 0, sign], 0.95);
    strip([sign * out, H - drip], [sign * face, H - bed], [0, rise[1], sign * rise[2]], 0.62);
  }
  const section: Array<[number, number]> = [[-face, H - bed], [-out, H - drip], [-out, H - edge], [0, H], [out, H - edge], [out, H - drip], [face, H - bed]];
  for (const sign of [1, -1]) {
    polygon(m, section.map(([z, y]): V => [sign * end, y, z]), [sign, 0, 0],
      section.map(([z, y]): UV => [z, y]), mineral(KIT_MINERAL_CODE.concrete, CONCRETE, seed), section.map(() => 0.95));
  }
  shadowBox(standIn, hx, hz, 0, size.y);
  return { meshes, standIn };
}

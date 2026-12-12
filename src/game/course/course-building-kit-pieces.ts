// The Old Valley kit's smaller pieces, in metres, Y up, in the house row's
// vocabulary (course-building-kit-geometry.ts): a workshop, an open hall's
// roof, its clock turret, a salvage lean-to, and a market stall. Each is
// centred on its box with its front toward local +Z and its foot at y 0,
// and fills the box as its collision does. Timber and cloth are finishes
// of the mineral material (KIT_MINERAL_CODE), so a street block still
// draws in three materials.
import { dot, sub } from "./course-park-geometry";
import {
  add,
  cross,
  scale as mul,
  normalize as unit,
} from "./course-tree-geometry";
import {
  addLamp,
  addVent,
  addWindow,
  agePaint,
  ALUMINIUM,
  at,
  box,
  coat,
  CONCRETE,
  createEmptyKitMeshes,
  createEmptyKitShadow,
  DOOR,
  grid,
  KICK_PLATE,
  KIT_CLOTH,
  KIT_MINERAL_CODE,
  KIT_TAR,
  LEAF,
  linear,
  mineral,
  PAINT,
  pick,
  PIPE,
  polygon,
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
const SACKING = linear("#958a76");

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

/** A box on a local frame; faces as `box` names them (u d l r f b). */
function axesBox(mesh: KitMeshData, ax: Axes, [x0, x1]: UV, [y0, y1]: UV, [z0, z1]: UV, attr: Attr, faces: string) {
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
    polygon(mesh, corners, normal, [[along[0]!, up[0]!], [along[1]!, up[0]!], [along[1]!, up[1]!], [along[0]!, up[1]!]], attr);
  }
}

/**
 * A round thing turned about its local y: `profile` is [radius, height]
 * from the bottom up, a radius of 0 closing it in a point. Normals come
 * from the profile, so a few sides still shade round. `shape` may push
 * each ring's points out (a slumped sack); `uv` maps around and up.
 */
function lathe(
  mesh: KitMeshData,
  ax: Axes,
  profile: UV[],
  sides: number,
  attr: Attr,
  { phase = 0, shape, planar = false }: { phase?: number; shape?: (angle: number, y: number) => V; planar?: boolean } = {},
) {
  const rings: number[][] = profile.map(([r, y], i) => {
    const [pr, py] = profile[Math.max(0, i - 1)]!;
    const [nr, ny] = profile[Math.min(profile.length - 1, i + 1)]!;
    const slope = unit([ny - py, -(nr - pr), 0]);
    const count = r < 1e-6 ? 1 : sides;
    return Array.from({ length: count + (count > 1 ? 1 : 0) }, (_, k) => {
      const angle = phase + (k / sides) * Math.PI * 2;
      const radial: V = [Math.cos(angle), 0, Math.sin(angle)];
      const local: V = add([radial[0] * r, y, radial[2] * r], shape ? shape(angle, y) : [0, 0, 0]);
      const normal = r < 1e-6 ? [0, Math.sign(y - py || 1), 0] as V : unit([radial[0] * slope[0], slope[1], radial[2] * slope[0]]);
      const uv: UV = planar ? [local[0], local[2]] : [(k / sides) * 1.1, y];
      return vertex(mesh, place(ax, local), unit(dir(ax, normal)), uv, attr);
    });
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

function shadowFace(standIn: KitShadowData, corners: V[], normal: V) {
  const first = standIn.positions.length / 3;
  corners.forEach((p) => {
    standIn.positions.push(...p);
    standIn.normals.push(...normal);
  });
  const facing = dot(cross(sub(corners[1]!, corners[0]!), sub(corners[2]!, corners[0]!)), normal);
  for (let i = 1; i + 1 < corners.length; i++) {
    if (facing >= 0) standIn.indices.push(first, first + i, first + i + 1);
    else standIn.indices.push(first, first + i + 1, first + i);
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
    box(c, leafFrame, [0.06, width - 0.06], [0.05, 0.23], [0, 0.003], coat(KICK_PLATE, 0.45), "udlrf");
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
/** Every finished piece's stand-in, colliders aside. */
export type KitPiece = { meshes: KitMeshes; standIn: KitShadowData };

export type WorkshopPlan = {
  id: string;
  size: Size;
  /** Blank wall at each end, beyond the bays. */
  end: number;
  bays: Array<"doors" | "window" | "blank">;
  leaves: Leaf[][];
  backWindows: boolean[];
  vents: { front: boolean[]; back: boolean[] };
  lamp: { bay: number; side: 1 | -1 };
  pipe: 1 | -1;
  color: V;
  seed: number;
};

export function planWorkshop(size: Size, id: string): WorkshopPlan {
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
  const nextBack = stream(id, "back");
  const backWindows = bays.map(() => nextBack() < 0.33);
  const nextVent = stream(id, "vents");
  const vents = {
    front: bays.map((bay) => bay === "blank" || (bay === "window" && nextVent() < 0.5)),
    back: backWindows.map((window) => !window && nextVent() < 0.4),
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
    vents,
    lamp,
    pipe: stream(id, "pipe")() < 0.5 ? -1 : 1,
    color,
    seed: pieceSeed(id),
  };
}

/** Soft shadowing on a flat-roofed wall: along its foot, and under its capping. */
const cappedShade = (top: number) => (_u: number, v: number) => {
  const foot = v < 0.4 ? 0.8 + 0.2 * (v / 0.4) : 1;
  const head = v > top - 0.35 ? 1 - 0.12 * Math.min(1, (v - (top - 0.35)) / 0.35) : 1;
  return foot * head;
};

/** A flat felt roof at `height` over a box, and its tar capping round the walls' tops. */
function addFeltRoof(m: KitMeshData, hx: number, hz: number, height: number, seed: number) {
  polygon(m, [[-hx, height, -hz], [hx, height, -hz], [hx, height, hz], [-hx, height, hz]], UP,
    [[0, 0], [2 * hx, 0], [2 * hx, 2 * hz], [0, 2 * hz]], mineral(KIT_MINERAL_CODE.felt, KIT_TAR, seed));
  const frames = walls(hx, hz);
  const capping = tar(seed, 0.85);
  const under = (face: string) => (face === "d" ? 0.7 : 1);
  for (const side of ["front", "back"] as const) {
    box(m, frames[side], [-CAPPING_PROUD, 2 * hx + CAPPING_PROUD], [height - CAPPING, height], [0, CAPPING_PROUD], capping, "udlrf", under);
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

export function buildWorkshop(plan: WorkshopPlan): KitPiece {
  const meshes = createEmptyKitMeshes();
  const standIn = createEmptyKitShadow();
  const { size, end, bays, seed, color } = plan;
  const hx = size.x / 2;
  const hz = size.z / 2;
  const top = size.y - CAPPING;
  const ctx: RowContext = { meshes, colliders: [], soffit: top };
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
      if (bay === "window") addWindow(ctx, f, windowAt(center), color, seed, rooms());
      if (plan.vents.front[k]) addVent(ctx, f, center + (bay === "window" ? 0.75 : 0));
    });
    // Beside its doors, at least 0.4 m from either end of the wall.
    const doors = end + (plan.lamp.bay + 0.5) * BAY;
    const beside = doors + plan.lamp.side * 1.15;
    const lampCenter = beside < 0.4 || beside > size.x - 0.4 ? doors - plan.lamp.side * 1.15 : beside;
    // Its shade's rim no lower than 2 m, its plate tucked under the capping.
    addLamp(ctx, f, lampCenter, Math.max(-0.76, Math.min(0, top - 0.05 - 3.06)));
  }
  // Back: mostly blank, a window in about a third of the bays.
  {
    const f = frames.back;
    const holes = plan.backWindows.flatMap((window, k) => (window ? [windowAt(end + (k + 0.5) * BAY)] : []));
    grid(meshes.mineral, f, size.x, top, holes, [0.4, top - 0.35], stucco, shade);
    holes.forEach((rect) => addWindow(ctx, f, rect, color, seed, rooms()));
    plan.vents.back.forEach((vent, k) => vent && addVent(ctx, f, end + (k + 0.5) * BAY));
    addHopperPipe(ctx, f, plan.pipe > 0 ? size.x - 0.3 : 0.3, top);
  }
  for (const side of ["left", "right"] as const) {
    grid(meshes.mineral, frames[side], size.z, top, [], [0.4, top - 0.35], stucco, shade);
  }
  addFeltRoof(meshes.mineral, hx, hz, size.y, seed);
  shadowBox(standIn, hx, hz, 0, size.y);
  return { meshes, standIn };
}

// ------------------------------------------------------------------ hall
/** The course gives a hall's roof this overhang past its posts. */
const HALL_OVERHANG = 0.5;
const FASCIA = 0.25;
const EDGE_BEAM = { width: 0.15, depth: 0.25 };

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
  const shallow = 0.22;
  for (const z of bayLines(size.z)) {
    if (Math.abs(z) > zIn - EDGE_BEAM.width) continue;
    beam(m, [-xIn, -shallow / 2, z], [xIn, -shallow / 2, z], UP, EDGE_BEAM.width * 0.9, shallow, beamAttr, "wWD", under);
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
const FINIAL = 0.45;
const CAP_PITCH = (50 * Math.PI) / 180;
const CAP_OVERHANG = 0.15;
const BELFRY = 1.6;
const DIAL = 0.8;
/** The clock's face stands this far off the boards. */
const FACE = 0.08;

export type TurretPlan = {
  id: string;
  size: Size;
  wood: V;
  door: 1 | -1;
  doorPaint: V;
  /** The dial's centre: 2.6 m below the belfry's foot, but clear of the plinth. */
  clock: number;
  seed: number;
};

/** A turret's heights: its shaft's half width, the cap's foot and rise, and the belfry's foot. */
function turretLevels(size: Size) {
  const half = size.x / 2;
  const shaft = half - CAP_OVERHANG;
  const rise = half * Math.tan(CAP_PITCH);
  const capFoot = size.y - FINIAL - rise;
  return { half, shaft, rise, capFoot, belfry: capFoot - BELFRY };
}

export function planTurret(size: Size, id: string): TurretPlan {
  const next = stream(id, "timber");
  const wood = weathered(next, 0.3);
  const levels = turretLevels(size);
  const paint = stream(id, "door");
  return {
    id,
    size,
    wood,
    door: paint() < 0.5 ? -1 : 1,
    doorPaint: agePaint(PAINT.sage, paint(), paint()),
    clock: Math.max(levels.belfry - 2.6, PLINTH + 0.2 + DIAL),
    seed: pieceSeed(id),
  };
}

export function buildTurret(plan: TurretPlan): KitPiece {
  const meshes = createEmptyKitMeshes();
  const standIn = createEmptyKitShadow();
  const { size, seed, wood } = plan;
  const m = meshes.mineral;
  const c = meshes.coat;
  const { half, shaft: s, rise, capFoot, belfry } = turretLevels(size);
  const plinth = half - 0.05;
  const ctx: RowContext = { meshes, colliders: [], soffit: capFoot };
  const shaftFrames = walls(s, s);
  const plinthFrames = walls(plinth, plinth);
  const concrete = mineral(KIT_MINERAL_CODE.concrete, CONCRETE, seed);
  const shaftBoards = timber(wood, seed, 0.15);
  const doorSide = plan.door > 0 ? "right" : "left";
  const door = { u0: s - DOOR.width / 2, u1: s + DOOR.width / 2 };
  // The plinth, cut for the door; its top a narrow ledge round the shaft.
  for (const side of ["front", "right", "back", "left"] as const) {
    const f = plinthFrames[side];
    const d = side === doorSide ? { u0: door.u0 + (plinth - s), u1: door.u1 + (plinth - s) } : null;
    const spans: Array<[number, number]> = d ? [[0, d.u0], [d.u1, 2 * plinth]] : [[0, 2 * plinth]];
    for (const [u0, u1] of spans) {
      polygon(m, [at(f, u0, 0, 0), at(f, u1, 0, 0), at(f, u1, PLINTH, 0), at(f, u0, PLINTH, 0)], f.n,
        [[u0, 0], [u1, 0], [u1, PLINTH], [u0, PLINTH]], concrete, [0.85, 0.85, 1, 1]);
    }
    if (d) {
      for (const [u, n] of [[d.u0, mul(f.t, 1)], [d.u1, mul(f.t, -1)]] as Array<[number, V]>) {
        polygon(m, [at(f, u, 0, 0), at(f, u, 0, -0.1), at(f, u, PLINTH, -0.1), at(f, u, PLINTH, 0)], n,
          [[0, 0], [0.1, 0], [0.1, PLINTH], [0, PLINTH]], concrete, [0.8, 0.8, 0.9, 0.9]);
      }
    }
    // The ledge: from the plinth's edge in to the shaft's face.
    const g = shaftFrames[side];
    const ledge = (a: number, b: number) => {
      const ga = Math.max(0, Math.min(2 * s, a - (plinth - s)));
      const gb = Math.max(0, Math.min(2 * s, b - (plinth - s)));
      polygon(m, [at(f, a, PLINTH, 0), at(f, b, PLINTH, 0), at(g, gb, PLINTH, 0), at(g, ga, PLINTH, 0)], UP,
        [[a, 0], [b, 0], [b, 0.1], [a, 0.1]], concrete);
    };
    for (const [u0, u1] of spans) ledge(u0, u1);
  }
  // The boarded shaft up to the belfry, the door cut in one side.
  for (const side of ["front", "right", "back", "left"] as const) {
    const f = shaftFrames[side];
    const width = 2 * s;
    if (side === doorSide) {
      boards(m, f, { u0: 0, u1: door.u0, v0: PLINTH, v1: belfry }, shaftBoards, "up");
      boards(m, f, { u0: door.u1, u1: width, v0: PLINTH, v1: belfry }, shaftBoards, "up");
      boards(m, f, { u0: door.u0, u1: door.u1, v0: DOOR.height, v1: belfry }, shaftBoards, "up");
      addPlankLeaves(ctx, f, door.u0, door.u1, DOOR.height, [{ color: plan.doorPaint, finish: "painted" }], seed, plan.door);
    } else {
      boards(m, f, { u0: 0, u1: width, v0: PLINTH, v1: belfry }, shaftBoards, "up");
    }
  }
  // Real corner posts, from the plinth to the cap.
  const post = timber(mul(wood, 0.9), seed);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    beam(m, [sx! * s, PLINTH, sz! * s], [sx! * s, capFoot + 0.1, sz! * s], [0, 0, 1], 0.14, 0.14, post);
  }
  // The belfry: a rail at its foot, louvre slats across each face, and the
  // dark inside behind them.
  const rail = timber(mul(wood, 0.92), seed);
  const slat = timber(mul(wood, 0.95), seed);
  const slatBack = timber(mul(wood, 0.95), seed, 0, 0.45);
  const open = { v0: belfry + 0.14, v1: capFoot - 0.04 };
  const slats = 5;
  for (const side of ["front", "right", "back", "left"] as const) {
    const f = shaftFrames[side];
    box(m, f, [0.07, 2 * s - 0.07], [belfry, open.v0], [0, 0.05], rail, "udf");
    const step = (open.v1 - open.v0) / slats;
    for (let k = 0; k < slats; k++) {
      const v = open.v0 + k * step;
      // Gaps between the slats show the dark inside from below.
      const corners = [at(f, 0.07, v + step * 0.2, 0.03), at(f, 2 * s - 0.07, v + step * 0.2, 0.03), at(f, 2 * s - 0.07, v + step * 0.85, -0.12), at(f, 0.07, v + step * 0.85, -0.12)];
      const tilt = unit(add(f.n, mul(UP, 1.1)));
      const uvs: UV[] = [[0.07, 0], [2 * s - 0.07, 0], [2 * s - 0.07, 0.2], [0.07, 0.2]];
      polygon(m, corners, tilt, uvs, slat);
      polygon(m, corners, mul(tilt, -1), uvs, slatBack);
    }
  }
  const core = s - 0.32;
  box(c, { o: [0, 0, 0], t: [1, 0, 0], n: [0, 0, 1] }, [-core, core], [belfry, capFoot + 0.2], [-core, core], coat(DARK, 0.1), "ulrfb");
  polygon(c, [[-s, belfry + 0.01, -s], [s, belfry + 0.01, -s], [s, belfry + 0.01, s], [-s, belfry + 0.01, s]], UP,
    [[0, 0], [1, 0], [1, 1], [0, 1]], coat(DARK, 0.1));
  // The cap: four faces of tar tiles to the finial, their rows level, with
  // a dark soffit under its overhang and a tar strip down each hip.
  const apex: V = [0, capFoot + rise, 0];
  const slope = Math.hypot(half, rise);
  for (const side of ["front", "right", "back", "left"] as const) {
    const f = walls(half, half)[side];
    const a = at(f, 0, capFoot, 0);
    const b = at(f, 2 * half, capFoot, 0);
    const n = unit(add(mul(f.n, Math.sin(CAP_PITCH)), mul(UP, Math.cos(CAP_PITCH))));
    polygon(m, [a, b, apex], n, [[0, 0], [2 * half, 0], [half, slope]], tar(seed, 1, KIT_MINERAL_CODE.tiles), [1, 1, 1]);
    const g = shaftFrames[side];
    polygon(c, [a, b, at(g, 2 * s, capFoot + CAP_OVERHANG * Math.tan(CAP_PITCH), 0), at(g, 0, capFoot + CAP_OVERHANG * Math.tan(CAP_PITCH), 0)], mul(UP, -1),
      [[0, 0], [1, 0], [1, 1], [0, 1]], coat(linear("#3a3e43"), 0.2));
    polygon(m, [a, b, add(b, [0, -0.05, 0]), add(a, [0, -0.05, 0])], f.n, [[0, 0], [2 * half, 0], [2 * half, 0.05], [0, 0.05]], tar(seed, 0.85));
    beam(m, add(a, [0, 0.02, 0]), add(apex, [0, 0.02, 0]), UP, 0.07, 0.04, tar(seed, 0.9), "wWd");
  }
  // The finial: a short post and its knob.
  const lead = coat(linear("#5d6166"), 0.4);
  box(c, { o: [0, 0, 0], t: [1, 0, 0], n: [0, 0, 1] }, [-0.035, 0.035], [apex[1] - 0.05, size.y - 0.11], [-0.035, 0.035], lead, "lrfb");
  tube(c, [0, size.y - 0.12, 0], [0, size.y, 0], 0.07, 0.02, 6, lead);
  // The clock on the front and back: Ice above, Tar below, one Steel hand
  // just past upright, in a dark rim.
  for (const side of ["front", "back"] as const) {
    const f = shaftFrames[side];
    const center = at(f, s, plan.clock, 0);
    const right = f.t;
    const point = (angle: number, r: number, w: number): V =>
      add(add(add(center, mul(right, Math.cos(angle) * r)), mul(UP, Math.sin(angle) * r)), mul(f.n, w));
    const segments = 12;
    const semicircle = (from: number, color: V) => {
      const corners = Array.from({ length: segments + 1 }, (_, k) => point(from + (k / segments) * Math.PI, DIAL, FACE));
      polygon(c, corners, f.n, corners.map(() => [0, 0] as UV), coat(color, 0.3));
    };
    // The face stands 8 cm off the boards in its rim, the hand 4 cm off the face.
    semicircle(0, ICE);
    semicircle(Math.PI, mul(KIT_TAR, 0.8));
    const rim = coat(mul(KIT_TAR, 0.6), 0.35);
    for (let k = 0; k < 2 * segments; k++) {
      const a0 = (k / (2 * segments)) * Math.PI * 2;
      const a1 = ((k + 1) / (2 * segments)) * Math.PI * 2;
      // The rim's front, standing proud of the face, its outer side down to
      // the boards, and its inner lip down to the face.
      polygon(c, [point(a0, DIAL, FACE + 0.02), point(a1, DIAL, FACE + 0.02), point(a1, DIAL + 0.07, FACE + 0.02), point(a0, DIAL + 0.07, FACE + 0.02)], f.n, [[0, 0], [1, 0], [1, 1], [0, 1]], rim);
      const out = add(mul(right, Math.cos((a0 + a1) / 2)), mul(UP, Math.sin((a0 + a1) / 2)));
      polygon(c, [point(a0, DIAL + 0.07, 0), point(a1, DIAL + 0.07, 0), point(a1, DIAL + 0.07, FACE + 0.02), point(a0, DIAL + 0.07, FACE + 0.02)], out, [[0, 0], [1, 0], [1, 1], [0, 1]], rim);
      polygon(c, [point(a0, DIAL, FACE), point(a1, DIAL, FACE), point(a1, DIAL, FACE + 0.02), point(a0, DIAL, FACE + 0.02)], mul(out, -1), [[0, 0], [1, 0], [1, 1], [0, 1]], coat(mul(KIT_TAR, 0.45), 0.3));
    }
    // About ten degrees clockwise as you face the dial.
    const angle = Math.PI / 2 - (10 * Math.PI) / 180;
    const dir = add(mul(right, Math.cos(angle)), mul(UP, Math.sin(angle)));
    const across = add(mul(right, Math.sin(angle)), mul(UP, -Math.cos(angle)));
    const hand = coat(PAINT.steel, 0.45);
    const tip = add(add(center, mul(dir, DIAL * 0.72)), mul(f.n, FACE + 0.04));
    const tail = add(add(center, mul(dir, -0.12)), mul(f.n, FACE + 0.04));
    polygon(c, [add(tail, mul(across, -0.03)), add(tail, mul(across, 0.03)), add(tip, mul(across, 0.012)), add(tip, mul(across, -0.012))], f.n, [[0, 0], [1, 0], [1, 1], [0, 1]], hand);
    box(c, { o: add(center, mul(f.n, FACE)), t: right, n: f.n }, [-0.04, 0.04], [-0.04, 0.04], [0, 0.06], hand, "udlrf");
  }
  // The stand-in: the shaft and the cap.
  shadowBox(standIn, s, s, 0, capFoot);
  for (const side of ["front", "right", "back", "left"] as const) {
    const f = walls(half, half)[side];
    shadowFace(standIn, [at(f, 0, capFoot, 0), at(f, 2 * half, capFoot, 0), apex], unit(add(f.n, UP)));
  }
  return { meshes, standIn };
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
const STALL_POST = 0.07;
const BACK_RAIL = 2.3;
const FRONT_RAIL = 2.0;
const AWNING_REACH = 0.6;

/** What a display crate holds: an orchard valley's own. */
export const KIT_PRODUCE = ["red-apples", "pears", "jars", "green-apples", "bottles"] as const;
export type KitProduce = (typeof KIT_PRODUCE)[number];
/**
 * Beneath the counter: display crates tilted to the lane on a prop, plain
 * crates (one, or two stacked), and sacks, a third of them open.
 */
export type StallGood = {
  kind: "display" | "crate" | "sack";
  u0: number;
  u1: number;
  produce: KitProduce;
  /** A plain crate stacked two high; a sack the taller. */
  tall: boolean;
  /** A sack open, its rim rolled down: apples or grain showing. */
  open: "apples" | "grain" | null;
  tone: number;
};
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
  // Beneath: crates and sacks along the counter, to its front; two to
  // four of the crates (or sacks' places, if crates are short) display
  // their produce to the lane, the kinds stepping along the stall from one
  // set by the awning, so neighbours (whose awnings differ) start apart.
  const nextGood = stream(id, "goods");
  const goods: StallGood[] = [];
  let u = 0.1;
  while (u < size.x - 0.5) {
    const kind: StallGood["kind"] = nextGood() < 0.3 ? "sack" : "crate";
    const width = kind === "sack" ? 0.42 : 0.52;
    if (u + width > size.x - 0.08) break;
    const draw = nextGood();
    goods.push({
      kind,
      u0: u,
      u1: u + width,
      produce: "red-apples",
      tall: nextGood() < 0.4,
      open: kind === "sack" && draw < 0.34 ? (draw < 0.17 ? "apples" : "grain") : null,
      tone: 0.88 + nextGood() * 0.24,
    });
    u += width + 0.03 + nextGood() * 0.08;
  }
  const target = 2 + Math.floor(nextGood() * 3);
  const picks = goods
    .filter((good) => good.kind === "crate")
    .map((good) => ({ good, key: nextGood() }))
    .sort((a, b) => a.key - b.key)
    .slice(0, target)
    .map(({ good }) => good);
  for (const good of goods) if (picks.length < Math.min(2, goods.length) && good.kind === "sack") picks.push(good);
  const first = KIT_AWNINGS.indexOf(chosen);
  const step = nextGood() < 0.5 ? 1 : 2;
  let shown = 0;
  for (const good of goods) {
    if (!picks.includes(good)) continue;
    good.kind = "display";
    good.open = null;
    good.produce = KIT_PRODUCE[(first + shown * step) % KIT_PRODUCE.length]!;
    shown++;
  }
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

/** Produce colours, linear: an orchard valley's fruit, glass, and lids. */
const PRODUCE_COLOR = {
  red: linear("#8e1e16"),
  green: linear("#78a832"),
  pear: linear("#b8a640"),
  amber: linear("#a8641a"),
  jam: linear("#5a1218"),
  lid: linear("#d9d2bd"),
  bottle: linear("#1f3d22"),
  grain: linear("#cdb98a"),
} as const;
/** An apple's profile in its radius, open below where it sits in the heap. */
const APPLE: UV[] = [[0.95, -0.35], [0.88, 0.38], [0, 0.66]];
const DISPLAY = { height: 0.24, depth: 0.36, tilt: (24 * Math.PI) / 180 };

/**
 * A display crate, tilted to the lane on a block under its back, its
 * front top edge at the counter's front: fruit heaped above its rim (one
 * lumpy mound the shader fills with fruit, a few real ones on top), or a
 * drawn row of jars or bottles with real ones along the near edge.
 */
function addDisplayCrate(meshes: KitMeshes, xa: number, xb: number, front: number, good: StallGood, crate: Attr, next: () => number, seed: number) {
  const m = meshes.mineral;
  const c = meshes.coat;
  const { height: H, depth: D, tilt } = DISPLAY;
  const ax: Axes = {
    o: [xa, 0, front - H * Math.sin(tilt)],
    x: [1, 0, 0],
    y: [0, Math.cos(tilt), Math.sin(tilt)],
    z: [0, -Math.sin(tilt), Math.cos(tilt)],
  };
  const w = xb - xa;
  axesBox(m, ax, [0, w], [0, H], [-D, 0], crate, "flr");
  // Its rim's inner faces, front and sides, and the block it leans on.
  const inner = slatted(mul(crate.color, 0.6), seed, 0.1);
  const t = 0.012;
  polygon(m, ([[t, H - 0.06, -t], [w - t, H - 0.06, -t], [w - t, H, -t], [t, H, -t]] as V[]).map((p) => place(ax, p)), mul(ax.z, -1),
    [[0, 0], [1, 0], [1, 0.06], [0, 0.06]], inner);
  axesBox(m, ax, [0, w], [H - 0.001, H], [-t, 0], crate, "u");
  const prop = D * Math.sin(tilt);
  const blockZ = ax.o[2] - D * Math.cos(tilt);
  box(m, { o: [0, 0, 0], t: [1, 0, 0], n: [0, 0, 1] }, [xa + 0.04, xb - 0.04], [0, prop], [blockZ - 0.02, blockZ + 0.1],
    timber(mul(crate.color, 0.75), seed), "f");
  const produce = good.produce;
  if (produce === "jars" || produce === "bottles") {
    const bottles = produce === "bottles";
    const glass = bottles ? PRODUCE_COLOR.bottle : next() < 0.5 ? PRODUCE_COLOR.amber : PRODUCE_COLOR.jam;
    // The drawn row behind, seen side-on as the lane sees it: glass, lids
    // or caps, dark crate between; its top level with the real ones'.
    const foot = bottles ? H - 0.08 : H - 0.06;
    const tall = bottles ? 0.17 : 0.13;
    const lit = unit(add(ax.z, mul(ax.y, 0.6)));
    polygon(m, ([[t, foot, -0.15], [w - t, foot, -0.15], [w - t, foot + tall, -0.15], [t, foot + tall, -0.15]] as V[]).map((p) => place(ax, p)), ax.z,
      [[0, 0], [w, 0], [w, tall], [0, tall]], cloth(glass, seed, KIT_CLOTH.jars + (bottles ? 3 : 2)), undefined, [lit, lit, lit, lit]);
    const count = bottles ? 2 : 3;
    for (let k = 0; k < count; k++) {
      const u = 0.05 + (k + 0.5) * ((w - 0.1) / count) + (next() - 0.5) * 0.015;
      // Standing up out of the crate, so their glass shows above its rim.
      const at: Axes = { ...ax, o: place(ax, [u, H - (bottles ? 0.035 : 0.02), -0.085 - next() * 0.015]) };
      const tint = mul(glass, 0.9 + next() * 0.2);
      if (bottles) {
        const phase = next();
        lathe(c, at, [[0.032, 0], [0.029, 0.065], [0.012, 0.105]], 6, coat(tint, 0.7), { phase });
        lathe(c, at, [[0.015, 0.105], [0, 0.125]], 6, coat(ICE, 0.4), { phase });
      } else {
        // The lid a low cone, seen from the lane on the crate's tilt.
        const phase = next();
        lathe(c, at, [[0.035, 0], [0.035, 0.078]], 6, coat(tint, 0.65), { phase });
        lathe(c, at, [[0.037, 0.078], [0, 0.088]], 6, coat(PRODUCE_COLOR.lid, 0.35), { phase });
      }
    }
    return;
  }
  // The heap: a lumpy mound from just under the rim to well above it.
  const fruit = produce === "pears" ? PRODUCE_COLOR.pear : produce === "green-apples" ? PRODUCE_COLOR.green : PRODUCE_COLOR.red;
  const pattern = produce === "pears" ? KIT_CLOTH.pears : KIT_CLOTH.apples + (produce === "red-apples" ? 92 : 6);
  const lumps = Array.from({ length: 3 }, () => ({ u: 0.2 + next() * 0.6, v: 0.25 + next() * 0.5, phase: next() * 6 }));
  const mound = (u: number, v: number) => {
    const edge = Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
    let lump = 0;
    for (const each of lumps) lump += 0.015 * Math.exp(-((u - each.u) ** 2 + (v - each.v) ** 2) * 30);
    return H - 0.035 + (0.09 * Math.sqrt(edge) + lump) * edge ** 0.3;
  };
  const columns = 4;
  const rows = 3;
  const point = (i: number, j: number): V => {
    const u = i / (columns - 1);
    const v = j / (rows - 1);
    return place(ax, [t + u * (w - 2 * t), mound(u, v), -D + t + v * (D - 2 * t)]);
  };
  sheet(m, columns, rows, point, (i, j) => [(i / (columns - 1)) * w, (j / (rows - 1)) * D], cloth(mul(fruit, 0.45), seed, pattern), ax.y);
  // A few real ones on top, breaking its outline.
  // Pears, rounder for their extra ring, two to apples' three.
  const count = produce === "pears" ? 2 : 3;
  for (let k = 0; k < count; k++) {
    const u = 0.15 + (k + next() * 0.6) / count * 0.7;
    const v = 0.4 + next() * 0.4;
    const radius = produce === "pears" ? 0.033 : 0.037 + next() * 0.006;
    const at: Axes = {
      o: place(ax, [t + u * (w - 2 * t), mound(u, v) + radius * 0.25, -D + t + v * (D - 2 * t)]),
      x: [1, 0, 0],
      y: unit(add([0, 1, 0], [(next() - 0.5) * 0.6, 0, (next() - 0.5) * 0.6])),
      z: [0, 0, 1],
    };
    at.x = unit(cross(at.y, at.z));
    at.z = cross(at.x, at.y);
    const tint = coat(mul(fruit, 0.85 + next() * 0.3), produce === "pears" ? 0.3 : 0.45);
    const profile: UV[] = produce === "pears"
      ? [[0.95, -0.3], [0.78, 0.35], [0.4, 0.82], [0, 1.0]]
      : APPLE;
    lathe(c, at, profile.map(([r, y]) => [r * radius, y * radius]), 5, tint, { phase: next() * 6 });
  }
}

const SACKING_DARK = linear("#6e604c");

/**
 * A burlap sack, slumped: widest near the ground, rounded shoulders, a
 * gathered neck tied with cord and a tuft above it; or open, its rim
 * rolled down and apples or grain showing.
 */
function addSack(meshes: KitMeshes, base: V, good: StallGood, next: () => number, seed: number) {
  const m = meshes.mineral;
  const tall = good.tall ? 1.12 : 1;
  const burlap = cloth(mul(SACKING, good.tone), seed, KIT_CLOTH.burlap);
  const lean = (next() - 0.5) * 0.08;
  const turn = next() * 6;
  const ax: Axes = { o: base, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  const shape = (angle: number, y: number): V => {
    const k = Math.min(1, y / 0.4);
    const bulge = 1 + 0.06 * Math.sin(angle * 2 + turn) * (1 - k);
    return [Math.cos(angle) * (bulge - 1) * 0.18 + lean * k * k, 0, Math.sin(angle) * (bulge - 1) * 0.18];
  };
  const s = (profile: UV[]) => profile.map(([r, y]): UV => [r, y * tall]);
  if (!good.open) {
    lathe(m, ax, s([[0.17, 0], [0.2, 0.07], [0.165, 0.26], [0.07, 0.355], [0.032, 0.4], [0.062, 0.455], [0, 0.46]]), 6, burlap,
      { phase: turn, shape });
    // The cord round the neck.
    const neck: V = [base[0] + lean, base[1] + 0.395 * tall, base[2]];
    tube(m, add(neck, [0, -0.012, 0]), add(neck, [0, 0.012, 0]), 0.04, 0.038, 5, cloth(SACKING_DARK, seed));
    return;
  }
  lathe(m, ax, s([[0.17, 0], [0.2, 0.07], [0.18, 0.27], [0.205, 0.3], [0.222, 0.265]]), 6, burlap, { phase: turn, shape });
  // What it holds, domed above the rolled rim.
  const top: Axes = { ...ax, o: add(base, [lean * 0.45, 0, 0]) };
  if (good.open === "apples") {
    lathe(m, top, s([[0.18, 0.27], [0.13, 0.31], [0, 0.325]]), 6, cloth(mul(PRODUCE_COLOR.red, 0.45), seed, KIT_CLOTH.apples + 85), { planar: true });
    for (let k = 0; k < 1; k++) {
      const a = next() * 6;
      const at: Axes = { ...ax, o: add(top.o, [Math.cos(a) * 0.07, 0.315 * tall, Math.sin(a) * 0.07]) };
      const radius = 0.037;
      lathe(meshes.coat, at, APPLE.map(([r, y]): UV => [r * radius, y * radius]), 5,
        coat(mul(PRODUCE_COLOR.red, 0.9 + next() * 0.2), 0.45), { phase: a });
    }
  } else {
    lathe(m, top, s([[0.18, 0.27], [0.12, 0.315], [0, 0.33]]), 6, cloth(PRODUCE_COLOR.grain, seed, KIT_CLOTH.grain), { planar: true });
  }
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
    const across = Math.sin((i / (columns - 1)) * Math.PI);
    const sagAt = j === 1 ? plan.sag : j === 3 ? plan.sag * 0.7 : 0;
    return [x, ys[j]! + 0.005 - sagAt * (0.4 + 0.6 * across) - (j === 3 ? 0.025 * across : 0), zs[j]!];
  };
  sheet(m, columns, rows, awningPoint, (i, j) => [awningPoint(i, j)[0] + hx, zs[j]! - zBack], awningAttr, UP, { back: 0.62 });
  // The valance: straight or scalloped, hanging from the awning's edge.
  const drop = 0.17;
  const edge = (x: number): V => {
    const t = (x + hx + 0.02) / (size.x + 0.04);
    const across = Math.sin(t * Math.PI);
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
  const crateWood = mix(HARDWOOD, SILVER, 0.5);
  for (const [index, good] of plan.goods.entries()) {
    const xa = -hx + good.u0;
    const xb = -hx + good.u1;
    const next = stream(plan.id, `good-${index}`);
    if (good.kind === "sack") {
      addSack(meshes, [(xa + xb) / 2, 0, front - 0.21], good, next, seed);
      continue;
    }
    const crate = slatted(mul(crateWood, good.tone), seed, 0.1);
    if (good.kind === "display") {
      addDisplayCrate(meshes, xa, xb, front, good, crate, next, seed);
      continue;
    }
    const height = 0.3;
    const z1 = front;
    const z0 = z1 - 0.38;
    const f: Frame = { o: [0, 0, 0], t: [1, 0, 0], n: [0, 0, 1] };
    const stack = good.tall ? 2 : 1;
    for (let k = 0; k < stack; k++) {
      box(m, f, [xa, xb], [k * height, (k + 1) * height], [z0, z1], crate, k === stack - 1 && good.tall ? "uflr" : "flr");
    }
    if (!good.tall) {
      // An empty crate: its floor and the rim's inner face.
      const floor = 0.03;
      polygon(m, [[xa, floor, z0], [xb, floor, z0], [xb, floor, z1], [xa, floor, z1]], UP,
        [[xa, z0], [xb, z0], [xb, z1], [xa, z1]], slatted(mul(crateWood, good.tone * 0.55), seed, 0.1));
      polygon(m, [[xa, floor, z1 - 0.012], [xb, floor, z1 - 0.012], [xb, height, z1 - 0.012], [xa, height, z1 - 0.012]], [0, 0, -1],
        [[0, floor], [xb - xa, floor], [xb - xa, height], [0, height]], slatted(mul(crateWood, good.tone * 0.6), seed, 0.1));
      polygon(m, [[xa, height, z1], [xb, height, z1], [xb, height, z1 - 0.012], [xa, height, z1 - 0.012]], UP,
        [[0, 0], [xb - xa, 0], [xb - xa, 0.012], [0, 0.012]], crate);
    }
  }
  // The stand-in: the awning as one sloped quad, and the counter's box.
  shadowFace(standIn, [[-hx, BACK_RAIL, zBack], [hx, BACK_RAIL, zBack], [hx, ys[3]!, zEdge], [-hx, ys[3]!, zEdge]], unit([0, 1, (BACK_RAIL - ys[3]!) / (zEdge - zBack)]));
  shadowBox(standIn, hx, hz, 0, H);
  return { meshes, standIn };
}

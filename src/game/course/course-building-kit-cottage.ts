// The Old Valley kit's long cottage, in metres, Y up, in the house row's
// vocabulary (course-building-kit-geometry.ts): one double-fronted house per
// box, its front along the box's length (local X, toward local +Z), as deep
// as the box behind it, under its own roof of lapped tar tiles at its own
// pitch, with its own eaves, gutters, and vent stack. A row of them is a
// row of boxes side by side, each drawn whole: a gable another cottage
// stands against is drawn in full but blind.
//
// An open cottage is the same piece with its front room's window pushed
// wide open, no other window on its ground floor, and its back wall drawn
// only above a lean-to's roof (KIT_OPEN_COTTAGE): the course's own solid
// parts are its walls, which a kart drives between.
import { add, scale as mul, normalize as unit } from "./course-math";
import {
  addDoor,
  addDownpipe,
  addLamp,
  addWindow,
  agePaint,
  at,
  box,
  CAP,
  CAP_INSIDE,
  chooseLitWindows,
  coat,
  createEmptyKitMeshes,
  createEmptyKitShadow,
  DOOR,
  EAVES_OVERHANG,
  encodeRepair,
  GABLE_OVERHANG,
  grid,
  GUTTER,
  KIT_MINERAL_CODE,
  KIT_STEEL,
  KIT_TAR,
  LEAF,
  mineral,
  PAINT,
  pick,
  PIPE,
  PIPE_NEW,
  polygon,
  shadowFace,
  SOFFIT,
  SOFFIT_DROP,
  STEP,
  STEP_OUT,
  stream,
  TILE_LIP,
  UP,
  VENT_STACK,
  vertex,
  wallShade,
  WASH,
  WINDOW,
  type Frame,
  type KitMeshes,
  type KitShadowData,
  type Rect,
  type RowContext,
} from "./course-building-kit-geometry";
import { isKitLampLit, keepsKitWindowPool, type KitLight } from "./course-village-lamps";

type V = [number, number, number];
type UV = [number, number];
type Size = { x: number; y: number; z: number };
type Span = [number, number];
type KitPiece = { meshes: KitMeshes; standIn: KitShadowData; lights?: KitLight[] };

// ---------------------------------------------------------------- sizes
export const KIT_COTTAGE = {
  /** Two or three windows side by side stand this far apart: a narrow pier. */
  pier: 0.15,
  /** The least wall between a door and a window, two windows' groups, or a group and the front's end. */
  gap: 0.5,
  /** A door's centre from the end of the wall it stands nearer, when it is not in the middle. */
  doorIn: 1.3,
  /**
   * Beside a front door at one end, the windows keep this much wall from
   * the door's opening: room for the lamp, and for a climber or a bench
   * clear of the step.
   */
  doorPier: 1.45,
  /** The front door's concrete step, standing out from the wall about the door. */
  step: { width: STEP_OUT.width, height: STEP.height, depth: STEP.depth },
  /** A back door stands on a low threshold, as a house row's does. */
  threshold: 0.03,
  /** The roof's pitch, in whole degrees, its own on each cottage. */
  pitch: { min: 32, max: 42 },
  /** A downpipe stands this far in from its end of the wall. */
  pipe: 0.12,
  /** The lamp beside the front door, this far along from the door's centre. */
  lamp: 0.75,
  /** The gable's peak window. */
  peak: { width: 0.6, height: 0.9, above: 0.6 },
} as const;

/**
 * An open cottage's differences, which the course's solid parts are laid
 * out on. Along the front, from its middle (local X 0): the open window's
 * centre is `window.offset` one way, the front door's `door` the other.
 */
export const KIT_OPEN_COTTAGE = {
  /**
   * The front room's window, pushed wide open: no pane and no sill of the
   * kit's (the course's own sill, `window.board` thick under `window.sill`,
   * is driven over, and the wall stops at its foot). Its jambs and head are
   * stucco reveals as deep as the wall less the room's lining, so no two
   * drawn faces lie in one plane.
   */
  window: { width: 1.5, sill: 0.8, head: 2.1, offset: 0.24, board: 0.1, wall: 0.2, lining: 0.02 },
  /**
   * Its two glazed leaves, swung wide open flat against the wall outside,
   * one either side of the opening: a Steel frame and glazing bars, three
   * panes by three, their glass drawn as bars alone.
   */
  leaf: { width: 0.75, height: 1.3, off: 0.04, depth: 0.045, frame: 0.05, bar: 0.02, panes: 3 },
  /** The front door's centre. */
  door: -2.76,
  /** The back wall is drawn only above this: a lean-to's roof stands against the ground floor. */
  back: 2.55,
} as const;

/** The open window's opening, in the front wall's u (from its left end) and height. */
const openingOf = (width: number): Rect => {
  const { window } = KIT_OPEN_COTTAGE;
  const u = width / 2 + window.offset;
  return { u0: u - window.width / 2, u1: u + window.width / 2, v0: window.sill, v1: window.head };
};

// ---------------------------------------------------------------- plan
export type CottageKind = "cottage" | "open-cottage";
/** Windows side by side under one head: their middle along the wall, and how many. */
export type CottageGroup = { u: number; count: 1 | 2 | 3 };
type Door = { u: number; paint: keyof typeof PAINT; newPanel: boolean };
export type CottageSide = { door: Door | null; ground: CottageGroup[]; upstairs: CottageGroup[] };
export type CottagePlan = {
  id: string;
  open: boolean;
  width: number;
  eaves: number;
  depth: number;
  /** In whole degrees. */
  pitch: number;
  wash: number;
  color: V;
  seed: number;
  doorSide: "left" | "middle" | "right";
  /** Each wall's u runs from its left end, seen from outside. */
  front: CottageSide;
  back: CottageSide;
  /** Each gable's windows' centres along it (both floors one above the other), unless another cottage stands against it. */
  gables: [number[], number[]];
  /** Whether another cottage stands against its left (local −X) and right gables. */
  adjoined: [boolean, boolean];
  lamp: number;
  pipes: { front: number; back: number };
  repair: { u: number; v: number; radius: number; cause: "pipe" | "panel" } | null;
};

const groupWidth = (count: number) => count * WINDOW.width + (count - 1) * KIT_COTTAGE.pier;
/** Each window's centre in a group. */
export const cottageWindows = ({ u, count }: CottageGroup) =>
  Array.from({ length: count }, (_, k) => u - groupWidth(count) / 2 + WINDOW.width / 2 + k * (WINDOW.width + KIT_COTTAGE.pier));

/**
 * Groups of windows along a stretch of wall, by the seed among the
 * arrangements that fit with at least the least gap round each (or more
 * at the stretch's start or end), the wall left over shared evenly
 * between the gaps.
 */
function arrange(
  next: () => number,
  [a, b]: Span,
  choices: ReadonlyArray<ReadonlyArray<1 | 2 | 3>>,
  { first = KIT_COTTAGE.gap, last = KIT_COTTAGE.gap }: { first?: number; last?: number } = {},
): CottageGroup[] {
  const length = b - a;
  const least = (count: number) => first + last + (count - 1) * KIT_COTTAGE.gap;
  const widths = (counts: ReadonlyArray<number>) => counts.reduce((sum, count) => sum + groupWidth(count), 0);
  const fits = choices.filter((counts) => widths(counts) + least(counts.length) <= length + 1e-9);
  const counts = fits.length > 0 ? pick(next, fits) : [1 as const];
  const share = (length - widths(counts) - least(counts.length)) / (counts.length + 1);
  let u = a + first + share;
  return counts.map((count) => {
    const group = { u: u + groupWidth(count) / 2, count };
    u += groupWidth(count) + KIT_COTTAGE.gap + share;
    return group;
  });
}

/** Wide windows downstairs, beside a door at one end. */
const GROUND_BESIDE: ReadonlyArray<ReadonlyArray<1 | 2 | 3>> = [[3], [2], [3, 1], [1, 3], [2, 1], [1, 2], [2, 2]];
/** Either side of a door in the middle: one group each, alike. */
const GROUND_EITHER: ReadonlyArray<ReadonlyArray<1 | 2 | 3>> = [[3], [2], [1]];
/** A mix upstairs. */
const UPSTAIRS: ReadonlyArray<ReadonlyArray<1 | 2 | 3>> = [[1, 1, 1], [2, 1], [1, 2], [3, 1], [1, 3], [1, 2, 1], [2, 2], [3], [1, 1]];
/** The back: two or three windows a floor, singly, in a pair, or in three. */
const BACK: ReadonlyArray<ReadonlyArray<1 | 2 | 3>> = [[1, 1], [2], [1, 1, 1], [3], [2, 1], [1, 2]];

/**
 * A cottage's plan from its box and ID: its wash (by its place along its
 * row, from the kit's build; by its ID alone otherwise), its pitch, its
 * front and back, its gables' windows (none on a gable another cottage
 * stands against), and its fixtures.
 */
export function planCottage(
  kind: CottageKind,
  size: Size,
  id: string,
  {
    wash: placeWash,
    frontPaint: placePaint,
    adjoined = [false, false],
  }: { wash?: number; frontPaint?: keyof typeof PAINT; adjoined?: [boolean, boolean] } = {},
): CottagePlan {
  const open = kind === "open-cottage";
  const { x: width, y: eaves, z: depth } = size;
  const at = (...kind_: Array<string | number>) => stream(id, ...kind_);
  const wash = placeWash ?? pick(at("wash"), [0, 1, 2, 3]);
  const tone = at("tone");
  const shade = 1 + (tone() - 0.5) * 0.06;
  const warm = (tone() - 0.5) * 0.03;
  const color: V = [WASH[wash]![0] * shade * (1 + warm), WASH[wash]![1] * shade, WASH[wash]![2] * shade * (1 - warm)];
  const pitch = KIT_COTTAGE.pitch.min + Math.floor(at("pitch")() * (KIT_COTTAGE.pitch.max - KIT_COTTAGE.pitch.min + 1) - 1e-9);
  const paints = at("paint");
  // The front door's paint by the cottage's place along its row, from the
  // kit's build (by its ID alone otherwise); the back's always by its ID.
  const frontPaint: keyof typeof PAINT = placePaint ?? (paints() < 0.5 ? "steel" : "sage");
  const repairs = at("repair");
  const repaired = repairs() < 1 / 3;
  const cause = repaired ? (repairs() < 0.5 ? "pipe" : "panel") : null;
  const newPanel = cause === "panel" || (!repaired && at("panel")() < 1 / 6);
  // The front: its door, and its ground-floor windows round it.
  const { doorIn } = KIT_COTTAGE;
  const half = DOOR.width / 2;
  const doorSide: CottagePlan["doorSide"] = open ? "left" : pick(at("door"), ["left", "middle", "right"] as const);
  const doorU = open ? width / 2 + KIT_OPEN_COTTAGE.door : doorSide === "left" ? doorIn : doorSide === "right" ? width - doorIn : width / 2;
  const grounds = at("ground");
  let ground: CottageGroup[] = [];
  if (!open) {
    if (doorSide === "middle") {
      const [left] = arrange(grounds, [0, doorU - half], GROUND_EITHER);
      const count = left!.count;
      ground = [left!, ...arrange(() => 0, [doorU + half, width], [[count]])];
    } else {
      ground =
        doorSide === "left"
          ? arrange(grounds, [doorU + half, width], GROUND_BESIDE, { first: KIT_COTTAGE.doorPier })
          : arrange(grounds, [0, doorU - half], GROUND_BESIDE, { last: KIT_COTTAGE.doorPier });
    }
  }
  const upstairs = arrange(at("upstairs"), [0, width], UPSTAIRS);
  // The lamp beside the front door, toward the end of the front or the middle.
  const lampSide = at("lamp")() < 0.5 ? -1 : 1;
  const lampAt = doorU + lampSide * KIT_COTTAGE.lamp;
  const lamp = lampAt < 0.4 || lampAt > width - 0.4 ? doorU - lampSide * KIT_COTTAGE.lamp : lampAt;
  // The back is plainer: a door at one end, Steel or Sage, and two or
  // three windows each floor, singly, in a pair, or in three. (Salted so
  // that Longeron's row shows four different backs.)
  const backs = at("back", 12);
  const backDoorU = backs() < 0.5 ? doorIn : width - doorIn;
  const backPaint: keyof typeof PAINT = backs() < 0.5 ? "steel" : "sage";
  const backGround = open ? [] : arrange(backs, backDoorU < width / 2 ? [backDoorU + half, width] : [0, backDoorU - half], BACK);
  const backUpstairs = arrange(backs, [0, width], BACK);
  // Each gable not stood against: three or four windows along it, the
  // same on each floor, one above the other.
  const gables = ([0, 1] as const).map((end) => {
    if (adjoined[end]) return [];
    const count = stream(id, "gable", end)() < 0.5 ? 3 : 4;
    return Array.from({ length: count }, (_, k) => (depth * (k + 0.5)) / count);
  }) as [number[], number[]];
  // Both downpipes stand at the right-hand gable's end, as the stack does,
  // so a row of cottages has one pipe at each wall it shares, never two.
  // The front's u runs from its left end, the back's from its right.
  const pipeFront = width - KIT_COTTAGE.pipe;
  const pipeBack = KIT_COTTAGE.pipe;
  let repair: CottagePlan["repair"] = null;
  if (cause) {
    const place = at("repair-place");
    const radius = 0.25 + Math.round(place() * 10) * 0.05;
    if (cause === "pipe") {
      const toward = pipeFront < width / 2 ? 1 : -1;
      repair = { cause, radius, u: pipeFront + toward * (radius + 0.05), v: 0.9 + place() * 1.1 };
    } else {
      const toward = doorU < width / 2 ? 1 : -1;
      repair = { cause, radius, u: doorU + toward * (0.6 + radius * 0.8), v: 0.75 + place() * 0.6 };
    }
  }
  return {
    id,
    open,
    width,
    eaves,
    depth,
    pitch,
    wash,
    color,
    seed: at("seed")(),
    doorSide,
    front: { door: { u: doorU, paint: frontPaint, newPanel }, ground, upstairs },
    back: { door: open ? null : { u: backDoorU, paint: backPaint, newPanel: false }, ground: backGround, upstairs: backUpstairs },
    gables,
    adjoined,
    lamp,
    pipes: { front: pipeFront, back: pipeBack },
    repair,
  };
}

// ---------------------------------------------------------------- layout
/**
 * What a course lays out round a cottage, in its box's own frame (X along
 * its front, its front toward +Z, Y up from its foot): each door's span
 * along the wall, the box of the step before it, and each ground-floor
 * group of windows' span; and an open cottage's open window's span and
 * where its front downpipe stands.
 */
export type CottageLayout = {
  front: { door: Span; step: { x: Span; y: Span; z: Span }; windows: Span[]; opening: Span | null; pipe: number };
  back: { door: Span | null; step: { x: Span; y: Span; z: Span } | null; windows: Span[] };
};

export function getCottageLayout(kind: CottageKind, size: Size, id: string): CottageLayout {
  const plan = planCottage(kind, size, id);
  const half = size.x / 2;
  const depth = size.z / 2;
  // The front's u runs along +X from the left end; the back's along −X from the right end.
  const front = (u: number) => u - half;
  const back = (u: number) => half - u;
  const spans = (groups: CottageGroup[], toX: (u: number) => number): Span[] =>
    groups.map((group) => {
      const [a, b] = [toX(group.u - groupWidth(group.count) / 2), toX(group.u + groupWidth(group.count) / 2)];
      return [Math.min(a, b), Math.max(a, b)];
    });
  const door = plan.front.door!;
  const step = KIT_COTTAGE.step;
  const backDoor = plan.back.door;
  const opening = plan.open ? openingOf(size.x) : null;
  return {
    front: {
      door: [front(door.u - DOOR.width / 2), front(door.u + DOOR.width / 2)],
      step: { x: [front(door.u - step.width / 2), front(door.u + step.width / 2)], y: [0, step.height], z: [depth, depth + step.depth] },
      windows: spans(plan.front.ground, front),
      opening: opening ? [front(opening.u0), front(opening.u1)] : null,
      pipe: front(plan.pipes.front),
    },
    back: {
      door: backDoor ? [back(backDoor.u + DOOR.width / 2), back(backDoor.u - DOOR.width / 2)] : null,
      step: backDoor
        ? {
            x: [back(backDoor.u + DOOR.width / 2 + 0.04), back(backDoor.u - DOOR.width / 2 - 0.04)],
            y: [0, KIT_COTTAGE.threshold],
            z: [-depth - 0.02, -depth + LEAF],
          }
        : null,
      windows: spans(plan.back.ground, back),
    },
  };
}

// ---------------------------------------------------------------- walls
const windowRect = (u: number, sill: number): Rect => ({
  u0: u - WINDOW.width / 2,
  u1: u + WINDOW.width / 2,
  v0: sill,
  v1: sill + WINDOW.height,
});
const rects = (groups: CottageGroup[], sill: number) => groups.flatMap(cottageWindows).map((u) => windowRect(u, sill));

/** Each wall's frame: u from its left end seen from outside, v up, w out. */
function frames(plan: CottagePlan): Record<"front" | "back" | "left" | "right", Frame> {
  const hx = plan.width / 2;
  const hz = plan.depth / 2;
  return {
    front: { o: [-hx, 0, hz], t: [1, 0, 0], n: [0, 0, 1] },
    back: { o: [hx, 0, -hz], t: [-1, 0, 0], n: [0, 0, -1] },
    left: { o: [-hx, 0, -hz], t: [0, 0, 1], n: [-1, 0, 0] },
    right: { o: [hx, 0, hz], t: [0, 0, -1], n: [1, 0, 0] },
  };
}

/**
 * Each wall's holes and windows, from its plan: the front's door, open
 * window, and windows; the back's (above the lean-to on an open cottage);
 * and each gable's.
 */
function wallHoles(plan: CottagePlan) {
  const doorHole = (door: Door, base: number): Rect => ({
    u0: door.u - DOOR.width / 2,
    u1: door.u + DOOR.width / 2,
    v0: base,
    v1: base + DOOR.height,
  });
  const frontWindows = [...rects(plan.front.ground, WINDOW.sill), ...rects(plan.front.upstairs, WINDOW.upstairs)];
  const opening = plan.open ? openingOf(plan.width) : null;
  const backWindows = [...rects(plan.back.ground, WINDOW.sill), ...rects(plan.back.upstairs, WINDOW.upstairs)];
  const gableWindows = plan.gables.map((us) => [
    ...(plan.open ? [] : us.map((u) => windowRect(u, WINDOW.sill))),
    ...us.map((u) => windowRect(u, WINDOW.upstairs)),
  ]);
  return {
    front: {
      windows: frontWindows,
      // The wall stops at the foot of the course's sill under the open window.
      holes: [
        doorHole(plan.front.door!, STEP.height),
        ...frontWindows,
        ...(opening ? [{ ...opening, v0: opening.v0 - KIT_OPEN_COTTAGE.window.board }] : []),
      ],
    },
    back: { windows: backWindows, holes: [...(plan.back.door ? [doorHole(plan.back.door, KIT_COTTAGE.threshold)] : []), ...backWindows] },
    gables: gableWindows,
  };
}

/** The triangles a wall's grid cuts into at most, with its holes left in. */
function gridTriangles(holes: Rect[], breaks: number[], width: number, height: number) {
  const count = (values: number[], top: number) =>
    new Set([0, top, ...values.filter((x) => x > 1e-4 && x < top - 1e-4)].map((x) => Math.round(x * 1e4))).size;
  return 2 * (count(holes.flatMap((h) => [h.u0, h.u1]), width) - 1) * (count([...holes.flatMap((h) => [h.v0, h.v1]), ...breaks], height) - 1);
}

// ---------------------------------------------------------------- build
/** A whole cottage, or an open cottage, from its plan. */
export function buildCottage(plan: CottagePlan): KitPiece {
  const meshes = createEmptyKitMeshes();
  const standIn = createEmptyKitShadow();
  const { width, eaves, color, seed, open } = plan;
  const soffit = eaves - SOFFIT_DROP;
  const lights: KitLight[] = [];
  const ctx: RowContext = { meshes, soffit, lights };
  const shade = wallShade(soffit);
  const f = frames(plan);
  const holes = wallHoles(plan);
  const m = meshes.mineral;
  const rooms = stream(plan.id, "rooms");
  const lit = chooseLitWindows(plan.id);
  const repair = plan.repair ? encodeRepair(plan.repair) : 0;
  const breaks = [0.4, soffit - 0.6];
  // The front.
  grid(m, f.front, width, soffit, holes.front.holes, breaks, mineral(KIT_MINERAL_CODE.stucco, color, seed, repair), shade);
  const frontPool = keepsKitWindowPool(plan.id, "front");
  holes.front.windows.forEach((rect) => addWindow(ctx, f.front, rect, color, seed, rooms(), { lit: lit(), pool: frontPool }));
  const door = (side: "front" | "back", plan_: Door) => {
    const age = stream(plan.id, side, "paint-age");
    const paint = agePaint(PAINT[plan_.paint], age(), age());
    const fresh = PAINT[plan_.paint];
    const newPaint = plan_.newPanel
      ? (plan_.paint === "steel" ? mul(fresh, 1.16) : ([fresh[0] * 1.08, fresh[1] * 1.14, fresh[2] * 1.02] as V))
      : null;
    const latch = plan_.u < width / 2 ? 1 : -1;
    const front = side === "front";
    addDoor(ctx, f[side], plan_.u, front ? STEP.height : KIT_COTTAGE.threshold, paint, newPaint, front, color, seed, latch, front);
  };
  door("front", plan.front.door!);
  addLamp(ctx, f.front, plan.lamp, 0, isKitLampLit(plan.id, "front"));
  addDownpipe(ctx, f.front, plan.pipes.front, plan.repair?.cause === "pipe" ? PIPE_NEW : PIPE);
  if (open) addOpening(ctx, f.front, plan);
  // The back: whole, or above the lean-to's roof.
  const backAttr = mineral(KIT_MINERAL_CODE.stucco, color, seed);
  if (open) {
    const from = KIT_OPEN_COTTAGE.back;
    const raised: Frame = { ...f.back, o: at(f.back, 0, from, 0) };
    grid(m, raised, width, soffit - from, holes.back.holes.map((h) => ({ ...h, v0: h.v0 - from, v1: h.v1 - from })), [soffit - 0.6 - from], backAttr,
      (u, v) => shade(u, v + from), { vOffset: from });
  } else {
    grid(m, f.back, width, soffit, holes.back.holes, breaks, backAttr, shade);
  }
  const backPool = keepsKitWindowPool(plan.id, "back");
  holes.back.windows.forEach((rect) => addWindow(ctx, f.back, rect, color, seed, rooms(), { lit: lit(), pool: backPool }));
  if (plan.back.door) door("back", plan.back.door);
  addDownpipe(ctx, f.back, plan.pipes.back, PIPE, open ? KIT_OPEN_COTTAGE.back : 0);
  // The gables, in full up to the ridge.
  ([0, 1] as const).forEach((end) => addGable(ctx, plan, end === 0 ? f.left : f.right, holes.gables[end]!, end, rooms, lit));
  addRoof(meshes, plan);
  addStack(meshes, plan);
  addStandIn(standIn, plan);
  return { meshes, standIn, lights };
}

/**
 * The open window's stucco jambs and head, back to the room's lining, and
 * its two glazed leaves stood open flat against the wall either side.
 */
function addOpening(ctx: RowContext, f: Frame, plan: CottagePlan) {
  const { window, leaf } = KIT_OPEN_COTTAGE;
  const rect = openingOf(plan.width);
  const deep = window.wall - window.lining;
  const reveal = mineral(KIT_MINERAL_CODE.stucco, plan.color, plan.seed);
  const m = ctx.meshes.mineral;
  const [shallow, inner] = [0.9, 0.7];
  polygon(m, [at(f, rect.u0, rect.v0, 0), at(f, rect.u0, rect.v0, -deep), at(f, rect.u0, rect.v1, -deep), at(f, rect.u0, rect.v1, 0)], f.t,
    [[rect.u0, rect.v0], [rect.u0 + deep, rect.v0], [rect.u0 + deep, rect.v1], [rect.u0, rect.v1]], reveal, [shallow, inner, inner, shallow]);
  polygon(m, [at(f, rect.u1, rect.v0, 0), at(f, rect.u1, rect.v0, -deep), at(f, rect.u1, rect.v1, -deep), at(f, rect.u1, rect.v1, 0)], mul(f.t, -1),
    [[rect.u1, rect.v0], [rect.u1 - deep, rect.v0], [rect.u1 - deep, rect.v1], [rect.u1, rect.v1]], reveal, [shallow, inner, inner, shallow]);
  polygon(m, [at(f, rect.u0, rect.v1, 0), at(f, rect.u1, rect.v1, 0), at(f, rect.u1, rect.v1, -deep), at(f, rect.u0, rect.v1, -deep)], mul(UP, -1),
    [[rect.u0, rect.v1], [rect.u1, rect.v1], [rect.u1, rect.v1 + deep], [rect.u0, rect.v1 + deep]], reveal,
    [shallow * 0.9, shallow * 0.9, inner * 0.9, inner * 0.9]);
  // The leaves: hinged at the jambs, swung round flat to the wall.
  const steel = coat(agePaint(KIT_STEEL, stream(plan.id, "leaves")(), 0.6), 0.45);
  const w: Span = [leaf.off, leaf.off + leaf.depth];
  const bar: Span = [leaf.off + (leaf.depth - leaf.bar) / 2, leaf.off + (leaf.depth + leaf.bar) / 2];
  for (const [a, b] of [[rect.u0 - leaf.width, rect.u0], [rect.u1, rect.u1 + leaf.width]] as Span[]) {
    const [v0, v1] = [rect.v0, rect.v0 + leaf.height];
    const fr = leaf.frame;
    // The frame: stiles full height, rails between them; every face, so it is seen from both sides.
    box(ctx.meshes.coat, f, [a, a + fr], [v0, v1], w, steel, "udlrfb");
    box(ctx.meshes.coat, f, [b - fr, b], [v0, v1], w, steel, "udlrfb");
    box(ctx.meshes.coat, f, [a + fr, b - fr], [v0, v0 + fr], w, steel, "udfb");
    box(ctx.meshes.coat, f, [a + fr, b - fr], [v1 - fr, v1], w, steel, "udfb");
    // Glazing bars, three panes by three, nothing between them.
    const paneW = (b - a - 2 * fr - (leaf.panes - 1) * leaf.bar) / leaf.panes;
    const paneH = (leaf.height - 2 * fr - (leaf.panes - 1) * leaf.bar) / leaf.panes;
    for (let k = 1; k < leaf.panes; k++) {
      const u = a + fr + k * paneW + (k - 1) * leaf.bar;
      box(ctx.meshes.coat, f, [u, u + leaf.bar], [v0 + fr, v1 - fr], bar, steel, "lrfb");
    }
    for (let k = 1; k < leaf.panes; k++) {
      const v = v0 + fr + k * paneH + (k - 1) * leaf.bar;
      for (let c = 0; c < leaf.panes; c++) {
        const u = a + fr + c * (paneW + leaf.bar);
        box(ctx.meshes.coat, f, [u, u + paneW], [v, v + leaf.bar], bar, steel, "udfb");
      }
    }
  }
}

/**
 * A gable wall up to the roof's underside at the ridge, with the tar band;
 * its windows on each floor and one in its peak, unless another cottage
 * stands against it.
 */
function addGable(ctx: RowContext, plan: CottagePlan, f: Frame, windows: Rect[], end: 0 | 1, rooms: () => number, lit: () => boolean) {
  const m = ctx.meshes.mineral;
  const { depth, eaves, color, seed } = plan;
  const soffit = ctx.soffit;
  const shade = wallShade(soffit);
  const tan = Math.tan((plan.pitch * Math.PI) / 180);
  const half = depth / 2;
  const ridge = eaves + half * tan;
  const attr = mineral(KIT_MINERAL_CODE.stucco, color, seed);
  grid(m, f, depth, eaves, windows, [0.4, soffit - 0.6, soffit], attr, shade);
  windows.forEach((rect) => addWindow(ctx, f, rect, color, seed, rooms(), { lit: lit(), pool: false }));
  const peak = plan.adjoined[end]
    ? null
    : {
        u0: half - KIT_COTTAGE.peak.width / 2,
        u1: half + KIT_COTTAGE.peak.width / 2,
        v0: eaves + KIT_COTTAGE.peak.above,
        v1: eaves + KIT_COTTAGE.peak.above + KIT_COTTAGE.peak.height,
      };
  const edge = (v: number) => (v - eaves) / tan;
  const bands = [eaves, ...(peak ? [peak.v0, peak.v1] : []), ridge];
  const vert = (u: number, v: number, alpha: number) => vertex(m, at(f, u, v, 0), f.n, [u, v], attr, alpha);
  const rim = 0.86;
  for (let b = 0; b + 1 < bands.length; b++) {
    const va = bands[b]!;
    const vb = bands[b + 1]!;
    const [la, lb] = [edge(va), edge(vb)];
    const [ra, rb] = [depth - la, depth - lb];
    const aoA = b === 0 ? shade(0, va) : rim;
    const spans: Array<[number, number, number, number]> =
      peak && va >= peak.v0 - 1e-6 && vb <= peak.v1 + 1e-6
        ? [[la, peak.u0, lb, peak.u0], [peak.u1, ra, peak.u1, rb]]
        : [[la, ra, lb, rb]];
    for (const [a0, a1, b0, b1] of spans) {
      const i0 = vert(a0, va, a0 === la ? aoA : 1);
      const i1 = vert(a1, va, a1 === ra ? aoA : 1);
      const i2 = vert(b1, vb, b1 === rb ? rim : 1);
      if (Math.abs(b1 - b0) < 1e-4) {
        m.indices.push(i0, i1, i2);
      } else {
        const i3 = vert(b0, vb, b0 === lb ? rim : 1);
        m.indices.push(i0, i1, i2, i0, i2, i3);
      }
    }
  }
  if (peak) addWindow(ctx, f, peak, color, seed, rooms(), { lit: lit(), pool: false });
}

/** The roof's slope from the eaves' edge to the ridge, by its depth and pitch. */
export function cottageRoof(depth: number, pitch: number) {
  return { slope: (depth / 2 + EAVES_OVERHANG) / Math.cos((pitch * Math.PI) / 180) };
}

/** Where the roof ends past each gable: at its verge, or at the gable where another cottage stands against it. */
const roofEnds = (plan: CottagePlan): Span => [
  -plan.width / 2 - (plan.adjoined[0] ? 0 : GABLE_OVERHANG),
  plan.width / 2 + (plan.adjoined[1] ? 0 : GABLE_OVERHANG),
];

/** A point on each slope (front, then back): s up it from the eaves' edge, h off it. */
function roofSlopes(plan: CottagePlan) {
  const angle = (plan.pitch * Math.PI) / 180;
  const [sin, cos, tan] = [Math.sin(angle), Math.cos(angle), Math.tan(angle)];
  const half = plan.depth / 2;
  const edgeY = plan.eaves - EAVES_OVERHANG * tan;
  return ([1, -1] as const).map((side) => {
    const o: V = [0, edgeY, side * (half + EAVES_OVERHANG)];
    const s: V = [0, sin, -side * cos];
    const n: V = [0, cos, side * sin];
    return { side, n, s, p: (x: number, along: number, h: number) => add(add(add(o, [x, 0, 0]), mul(s, along)), mul(n, h)) };
  });
}

/**
 * The roof: each slope one flat face of lapped tiles, whose rows the
 * shader draws (KIT_MINERAL_CODE.lappedTiles), the ridge, eaves and
 * gutters front and back, and verges at each free gable.
 */
function addRoof(meshes: KitMeshes, plan: CottagePlan) {
  const { mineral: m, coat: c } = meshes;
  const { eaves, depth, seed } = plan;
  const tan = Math.tan((plan.pitch * Math.PI) / 180);
  const half = depth / 2;
  const soffit = eaves - SOFFIT_DROP;
  const ridge = eaves + half * tan;
  const edgeY = eaves - EAVES_OVERHANG * tan;
  const { slope } = cottageRoof(depth, plan.pitch);
  const xs = roofEnds(plan);
  const tar = (code: number, k = 1, alpha = 1) => mineral(code, mul(KIT_TAR, k), seed, 0, alpha);
  const slopes = roofSlopes(plan);
  // Each slope one flat face, u along the row and v up the slope from the
  // eaves' edge, in metres: drawn row by row, its rows alias to rings far
  // off, so the shader draws the rows' laps and fades them to their mean.
  for (const { n, p } of slopes) {
    polygon(m, [p(xs[0], 0, 0), p(xs[1], 0, 0), p(xs[1], slope, 0), p(xs[0], slope, 0)], n,
      [[xs[0], 0], [xs[1], 0], [xs[1], slope], [xs[0], slope]], tar(KIT_MINERAL_CODE.lappedTiles));
  }
  // The ridge capping, its foot on the top row of tiles.
  const capFoot = slope - 0.16;
  const apex = (x: number): V => [x, ridge + 0.055, 0];
  const [cx0, cx1] = [xs[0] - (plan.adjoined[0] ? 0 : 0.01), xs[1] + (plan.adjoined[1] ? 0 : 0.01)];
  for (const { n, s, p } of slopes) {
    polygon(m, [p(cx0, capFoot, TILE_LIP + 0.012), p(cx1, capFoot, TILE_LIP + 0.012), apex(cx1), apex(cx0)], n,
      [[cx0, 0], [cx1, 0], [cx1, 0.17], [cx0, 0.17]], tar(KIT_MINERAL_CODE.tar, 0.95));
    polygon(m, [p(cx0, capFoot, 0), p(cx1, capFoot, 0), p(cx1, capFoot, TILE_LIP + 0.012), p(cx0, capFoot, TILE_LIP + 0.012)], mul(s, -1),
      [[cx0, 0], [cx1, 0], [cx1, 0.03], [cx0, 0.03]], tar(KIT_MINERAL_CODE.tar, 0.8), [0.7, 0.7, 0.9, 0.9]);
  }
  for (const [x, sign] of [[cx0, -1], [cx1, 1]] as const) {
    polygon(m, [slopes[0]!.p(x, capFoot, 0), slopes[1]!.p(x, capFoot, 0), slopes[1]!.p(x, capFoot, TILE_LIP + 0.012), apex(x), slopes[0]!.p(x, capFoot, TILE_LIP + 0.012)],
      [sign, 0, 0], [[0, 0], [1, 0], [1, 0.05], [0.5, 0.1], [0, 0.05]], tar(KIT_MINERAL_CODE.tar, 0.9));
  }
  // Eaves: soffit and fascia, with a gutter front and back.
  for (const { side } of slopes) {
    const z0 = side * half;
    const z1 = side * (half + EAVES_OVERHANG);
    const zn: V = [0, 0, side];
    polygon(c, [[xs[0], soffit, z0], [xs[1], soffit, z0], [xs[1], soffit, z1], [xs[0], soffit, z1]], [0, -1, 0],
      [[0, 0], [1, 0], [1, 1], [0, 1]], coat(mul(SOFFIT, 0.65), 0.25));
    polygon(c, [[xs[0], soffit, z1], [xs[1], soffit, z1], [xs[1], edgeY + TILE_LIP * 0.5, z1], [xs[0], edgeY + TILE_LIP * 0.5, z1]], zn,
      [[0, 0], [1, 0], [1, 1], [0, 1]], coat(SOFFIT, 0.25));
    const g0 = side * (half + EAVES_OVERHANG + 0.005);
    const g1 = side * (half + EAVES_OVERHANG + 0.13);
    const gutter = coat(GUTTER, 0.4);
    const gx: Span = [xs[0] + 0.02, xs[1] - 0.02];
    const gb = soffit - 0.03;
    const gt = edgeY - 0.02;
    const out = (k: number) => side * (half + EAVES_OVERHANG + k);
    polygon(c, [[gx[0], gb + 0.02, g1], [gx[1], gb + 0.02, g1], [gx[1], gt, g1], [gx[0], gt, g1]], zn, [[0, 0], [1, 0], [1, 1], [0, 1]], gutter);
    polygon(c, [[gx[0], gb, g0], [gx[1], gb, g0], [gx[1], gb, out(0.11)], [gx[0], gb, out(0.11)]], [0, -1, 0],
      [[0, 0], [1, 0], [1, 1], [0, 1]], coat(mul(GUTTER, 0.8), 0.4));
    polygon(c, [[gx[0], gb, out(0.11)], [gx[1], gb, out(0.11)], [gx[1], gb + 0.02, g1], [gx[0], gb + 0.02, g1]],
      unit([0, -1, side]), [[0, 0], [1, 0], [1, 1], [0, 1]], gutter);
    polygon(c, [[gx[0], gt, g1], [gx[1], gt, g1], [gx[1], gt, out(0.115)], [gx[0], gt, out(0.115)]], UP,
      [[0, 0], [1, 0], [1, 1], [0, 1]], gutter);
    polygon(c, [[gx[0], gt - 0.004, out(0.115)], [gx[1], gt - 0.004, out(0.115)], [gx[1], gt - 0.004, g0], [gx[0], gt - 0.004, g0]], UP,
      [[0, 0], [1, 0], [1, 1], [0, 1]], coat(CAP_INSIDE, 0.2));
    for (const [x, sx] of [[gx[0], -1], [gx[1], 1]] as const) {
      polygon(c, [[x, gb, g0], [x, gb, g1], [x, gt, g1], [x, gt, g0]], [sx, 0, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], gutter);
    }
    // The eaves' ends closed, from the soffit up to the roof across the
    // overhang, in the fascia's finish: at a gable another cottage stands
    // against, a lower neighbor's roof leaves its end in view.
    for (const [x, sx] of [[xs[0], -1], [xs[1], 1]] as const) {
      polygon(c, [[x, soffit, z0], [x, soffit, z1], [x, edgeY, z1], [x, eaves, z0]], [sx, 0, 0],
        [[0, 0], [1, 0], [1, 1], [0, 1]], coat(SOFFIT, 0.25));
    }
  }
  // Verges at each free gable: a tar board along the roof's edge, and the overhang's underside.
  ([0, 1] as const).forEach((end) => {
    if (plan.adjoined[end]) return;
    const sign = end === 0 ? -1 : 1;
    const gx = (sign * plan.width) / 2;
    const outer = gx + sign * (GABLE_OVERHANG + 0.03);
    const inner = gx + sign * GABLE_OVERHANG;
    for (const { n, s, p } of slopes) {
      const verge = tar(KIT_MINERAL_CODE.tar, 0.92);
      const low = -0.25;
      const high = TILE_LIP + 0.035;
      const uvs: UV[] = [[0, 0], [slope, 0], [slope, 0.3], [0, 0.3]];
      polygon(m, [p(outer, 0, low), p(outer, slope, low), p(outer, slope, high), p(outer, 0, high)], [sign, 0, 0], uvs, verge);
      // Its inner face runs up to its top, standing proud of the roof's face, so no slit shows between them.
      polygon(m, [p(inner, 0, low), p(inner, slope, low), p(inner, slope, high), p(inner, 0, high)], [-sign, 0, 0], uvs, verge, [0.7, 0.7, 0.7, 0.7]);
      polygon(m, [p(inner, 0, high), p(inner, slope, high), p(outer, slope, high), p(outer, 0, high)], n, uvs, verge);
      polygon(m, [p(inner, 0, low), p(inner, slope, low), p(outer, slope, low), p(outer, 0, low)], mul(n, -1), uvs, verge, [0.8, 0.8, 0.8, 0.8]);
      polygon(m, [p(inner, 0, low), p(outer, 0, low), p(outer, 0, high), p(inner, 0, high)], mul(s, -1), uvs, verge);
      polygon(c, [p(gx, 0, low), p(gx, slope, low), p(inner, slope, low), p(inner, 0, low)], mul(n, -1),
        [[0, 0], [1, 0], [1, 1], [0, 1]], coat(mul(SOFFIT, 0.65), 0.25));
    }
  });
}

/** Where the vent stack stands: astride the ridge, inside the right-hand gable. */
const stackX = (plan: CottagePlan) => plan.width / 2 - VENT_STACK.width / 2 - 0.02;

/** One block vent stack astride the ridge at the right-hand gable, with its louvred cap. */
function addStack(meshes: KitMeshes, plan: CottagePlan) {
  const { mineral: m, coat: c } = meshes;
  const tan = Math.tan((plan.pitch * Math.PI) / 180);
  const ridge = plan.eaves + (plan.depth / 2) * tan;
  const x = stackX(plan);
  const w = VENT_STACK.width / 2;
  const foot = ridge - w * tan - 0.06;
  const top = ridge + VENT_STACK.above;
  const f: Frame = { o: [x, 0, 0], t: [1, 0, 0], n: [0, 0, 1] };
  // Its stucco's UVs start 1 m in, clear of the joint drawn at u 0.
  const faces: Frame = { o: [x - 1, 0, -1], t: [1, 0, 0], n: [0, 0, 1] };
  box(m, faces, [1 - w, 1 + w], [foot, top], [1 - w, 1 + w], mineral(KIT_MINERAL_CODE.stucco, plan.color, plan.seed), "lrfb");
  box(c, f, [-w + 0.03, w - 0.03], [top, top + 0.17], [-w + 0.03, w - 0.03], coat(CAP_INSIDE, 0.2), "lrfb");
  const metal = coat(CAP, 0.45);
  box(c, f, [-w + 0.02, w - 0.02], [top - 0.01, top + 0.005], [-w + 0.02, w - 0.02], metal, "udlrfb");
  for (let k = 0; k < 3; k++) {
    const v = top + 0.03 + k * 0.045;
    for (const [t, nn] of [[[1, 0, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, -1]], [[0, 0, -1], [1, 0, 0]], [[0, 0, 1], [-1, 0, 0]]] as Array<[V, V]>) {
      const fo: Frame = { o: [x, 0, 0], t, n: nn };
      polygon(c, [at(fo, -w + 0.02, v + 0.03, w - 0.03), at(fo, w - 0.02, v + 0.03, w - 0.03), at(fo, w - 0.02, v, w), at(fo, -w + 0.02, v, w)],
        unit(add(nn, [0, 1.2, 0])), [[0, 0], [1, 0], [1, 1], [0, 1]], metal);
    }
  }
  box(c, f, [-w - 0.06, w + 0.06], [top + 0.17, top + 0.21], [-w - 0.06, w + 0.06], metal, "udlrfb");
}

/**
 * The shadow stand-in: the walls, the roof's slopes, and the stack. Its
 * front stands back in line with the front door's leaf, so it never shades
 * the door from the sun; an open cottage's lets the sun in at its open
 * window, and its back stands only above the lean-to's roof.
 */
function addStandIn(standIn: KitShadowData, plan: CottagePlan) {
  const quad = (corners: V[], normal: V) => shadowFace(standIn, corners, normal);
  const { width, depth, eaves } = plan;
  const L = width / 2;
  const half = depth / 2;
  const soffit = eaves - SOFFIT_DROP;
  const tan = Math.tan((plan.pitch * Math.PI) / 180);
  const ridge = eaves + half * tan;
  const front = half - STEP_OUT.leaf;
  if (plan.open) {
    const { u0, u1, v0, v1 } = openingOf(width);
    const [a, b] = [u0 - L, u1 - L];
    quad([[-L, 0, front], [a, 0, front], [a, soffit, front], [-L, soffit, front]], [0, 0, 1]);
    quad([[b, 0, front], [L, 0, front], [L, soffit, front], [b, soffit, front]], [0, 0, 1]);
    quad([[a, 0, front], [b, 0, front], [b, v0, front], [a, v0, front]], [0, 0, 1]);
    quad([[a, v1, front], [b, v1, front], [b, soffit, front], [a, soffit, front]], [0, 0, 1]);
    const from = KIT_OPEN_COTTAGE.back;
    quad([[-L, from, -half], [L, from, -half], [L, soffit, -half], [-L, soffit, -half]], [0, 0, -1]);
  } else {
    quad([[-L, 0, front], [L, 0, front], [L, soffit, front], [-L, soffit, front]], [0, 0, 1]);
    quad([[-L, 0, -half], [L, 0, -half], [L, soffit, -half], [-L, soffit, -half]], [0, 0, -1]);
  }
  for (const sign of [-1, 1]) {
    quad([[sign * L, 0, -half], [sign * L, 0, half], [sign * L, eaves, half], [sign * L, ridge, 0], [sign * L, eaves, -half]], [sign, 0, 0]);
  }
  const xs = roofEnds(plan);
  const { slope } = cottageRoof(depth, plan.pitch);
  for (const { n, p } of roofSlopes(plan)) quad([p(xs[0], 0, 0), p(xs[1], 0, 0), p(xs[1], slope, 0), p(xs[0], slope, 0)], n);
  const x = stackX(plan);
  const w = VENT_STACK.width / 2;
  const y0 = ridge - 0.3;
  const y1 = ridge + VENT_STACK.above + 0.2;
  quad([[x - w, y0, w], [x + w, y0, w], [x + w, y1, w], [x - w, y1, w]], [0, 0, 1]);
  quad([[x - w, y0, -w], [x + w, y0, -w], [x + w, y1, -w], [x - w, y1, -w]], [0, 0, -1]);
  quad([[x + w, y0, -w], [x + w, y0, w], [x + w, y1, w], [x + w, y1, -w]], [1, 0, 0]);
  quad([[x - w, y0, -w], [x - w, y0, w], [x - w, y1, w], [x - w, y1, -w]], [-1, 0, 0]);
  quad([[x - w, y1, -w], [x + w, y1, -w], [x + w, y1, w], [x - w, y1, w]], [0, 1, 0]);
}

// ---------------------------------------------------------------- count
/**
 * Triangles of each fitting, from the kit's own builders (counted by
 * tests/course-building-kit.spec.ts): a window's reveals, sill, and pane;
 * a front door with its step, and a back door with its threshold; the lamp;
 * a downpipe; the stack; one open leaf; the open window's reveals.
 */
export const COTTAGE_TRIANGLES = {
  window: 18,
  frontDoor: 172,
  backDoor: 166,
  lamp: 90,
  pipe: 68,
  stack: 64,
  leaf: 104,
  opening: 6,
} as const;

/**
 * A cottage's triangles at most, from its plan, as though no other cottage
 * stood against either gable: its walls' grids, their windows and doors,
 * its fittings, and its roof's rows of tiles, ridge, eaves, and verges.
 */
export function estimateCottageTriangles(kind: CottageKind, size: Size, id: string) {
  const plan = planCottage(kind, size, id);
  const holes = wallHoles(plan);
  const soffit = size.y - SOFFIT_DROP;
  const breaks = [0.4, soffit - 0.6];
  const t = COTTAGE_TRIANGLES;
  const walls =
    gridTriangles(holes.front.holes, breaks, size.x, soffit) +
    (plan.open
      ? gridTriangles(holes.back.holes.map((h) => ({ ...h, v0: h.v0 - KIT_OPEN_COTTAGE.back, v1: h.v1 - KIT_OPEN_COTTAGE.back })), [soffit - 0.6 - KIT_OPEN_COTTAGE.back], size.x, soffit - KIT_OPEN_COTTAGE.back)
      : gridTriangles(holes.back.holes, breaks, size.x, soffit)) +
    holes.gables.reduce((sum, windows) => sum + gridTriangles(windows, [...breaks, soffit], size.z, size.y) + 8, 0);
  const windows = holes.front.windows.length + holes.back.windows.length + holes.gables.reduce((sum, each) => sum + each.length + 1, 0);
  const fittings =
    t.frontDoor + (plan.back.door ? t.backDoor : 0) + t.lamp + 2 * t.pipe + t.stack + (plan.open ? 2 * t.leaf + t.opening : 0);
  // Each slope one quad; then the ridge, eaves with their four end caps, and both verges.
  const roof = 4 + 14 + 36 + 8 + 48;
  return walls + COTTAGE_TRIANGLES.window * windows + fittings + roof;
}

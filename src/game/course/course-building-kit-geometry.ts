// The Old Valley's building kit, in metres, Y up, as plain geometry:
// course-building-kit.ts places it and course-trees.ts draws it. A house row is a
// terrace on the 1.2 m grid: houses 3.6, 4.8, or 6 m wide under one 36°
// gable roof of lapped tar tiles, its front (with the front doors) toward
// local +Z, centred on its box with its walls on the box's faces.
//
// Three meshes, one per material (course-building-kit-materials.ts):
// - mineral: stucco walls and stacks, tar roofs and verges, concrete sills
//   and steps. Colour is the wash or tint (linear), alpha the soft
//   shadowing (ambient occlusion); UV0 metres on the surface (on walls: u
//   from the house's own edge, v up from the wall's foot; on roofs: u along
//   the ridge, v up the slope from the eaves); UV1 x the finish code plus
//   the house's seed, UV1 y a stucco repair (see encodeRepair).
// - coat: painted and metal parts coloured per vertex (linear), alpha the
//   finish's gloss.
// - window: each pane one quad, UV0 0–1 across it (u along its wall), its
//   colour its width and height in metres and its room's tone, UV1 x its
//   seed.
// The detailed meshes cast no shadows: `standIn`, the walls and both roof
// slopes, casts them.
import { KIT_PASSAGE } from "./course-building-kit-passage";
import {
  add,
  cross,
  dot,
  hashString,
  scale as mul,
  normalize as unit,
  random,
  sub,
} from "./course-math";
import { isKitLampLit, KIT_GROUND_FLOOR_SILL, keepsKitWindowPool, type KitLight, kitLitShare } from "./course-village-lamps";

type V = [number, number, number];
type UV = [number, number];

export type KitMeshData = {
  positions: number[];
  normals: number[];
  colors: number[];
  uvs: number[];
  uvs1: number[];
  indices: number[];
};
export const KIT_FINISHES = ["mineral", "coat", "window"] as const;
export type KitFinish = (typeof KIT_FINISHES)[number];
export type KitMeshes = Record<KitFinish, KitMeshData>;
export type KitShadowData = { positions: number[]; normals: number[]; indices: number[] };

/** The mineral finishes, by UV1's whole part (course-building-kit-materials.ts). */
export const KIT_MINERAL_CODE = {
  /** Stucco: walls, reveals, and stacks. */
  stucco: 1,
  /** Lapped tar tiles, their joints and tones drawn by the shader. */
  tiles: 2,
  /** Plain tar: tile lips, replaced tiles, verges, the ridge. */
  tar: 3,
  /** Concrete: sills, steps, thresholds, and lintels; UV1 y a coping's units' length in centimetres along u (0 for none). */
  concrete: 4,
  /** Flat tar felt in strips, over the tar's grit (UV0 u across the strips). */
  felt: 5,
  /**
   * Timber over the wood scan, UV0 u along its grain; UV1 y its boards'
   * width across the grain (0 for one solid piece), plus 10 where painted
   * or 20 where they are slats with open gaps.
   */
  timber: 6,
  /** Matte cloth; UV1 y its pattern (see KIT_CLOTH). */
  cloth: 7,
  /**
   * The turret clock's painted dial: Ice (the tint) over Tar. UV0 runs −1
   * to 1 across the disc, v up; UV1 y its hand's angle in radians.
   */
  dial: 8,
  /**
   * A whole slope of lapped tar tiles as one flat face, UV0 u along the
   * rows and v up the slope from the eaves' edge: the shader draws what
   * code 2 does and the rows' laps, each row's shade and its riser's
   * shadow, which it fades to their mean as a row shrinks to a pixel
   * (course-building-kit-materials.ts).
   */
  lappedTiles: 9,
  /**
   * Garden soil, raked: the bed soil scan laid by world position (no UVs
   * needed), tinted by the vertex colour and shaded by its baked alpha.
   */
  soil: 10,
} as const;

/** Felt strips are this wide; the shader draws their laps. */
export const KIT_FELT_LAP = 1.2;
/**
 * Cloth patterns, in UV1 y as pattern × 1000 + its value: Ice stripes (the
 * value their width in centimetres, across UV0 u), apples in a crate (the
 * value the red ones' percentage), pears, a sack's burlap, or grain.
 */
export const KIT_CLOTH = { plain: 0, stripes: 1000, apples: 2000, pears: 4000, burlap: 5000, grain: 6000 } as const;

const emptyKitMesh = (): KitMeshData => ({
  positions: [],
  normals: [],
  colors: [],
  uvs: [],
  uvs1: [],
  indices: [],
});
export const createEmptyKitShadow = (): KitShadowData => ({ positions: [], normals: [], indices: [] });
export function createEmptyKitMeshes(): KitMeshes {
  return { mineral: emptyKitMesh(), coat: emptyKitMesh(), window: emptyKitMesh() };
}

type Move = (x: number, y: number, z: number) => V;
/**
 * Adds `source`'s points, normals, and triangles to `target`'s, each point
 * moved by `place` and each normal by `turn`. With `mirror`, each is first
 * reflected across its own x, its triangles wound back the other way so
 * they still face out.
 */
export function mergeKitShadow(target: KitShadowData, source: KitShadowData, place: Move, turn: Move, mirror = false) {
  const first = target.positions.length / 3;
  const { positions, normals, indices } = source;
  const sx = mirror ? -1 : 1;
  for (let i = 0; i < positions.length; i += 3) {
    target.positions.push(...place(sx * positions[i]!, positions[i + 1]!, positions[i + 2]!));
    target.normals.push(...turn(sx * normals[i]!, normals[i + 1]!, normals[i + 2]!));
  }
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    if (mirror) target.indices.push(first + a, first + c, first + b);
    else target.indices.push(first + a, first + b, first + c);
  }
}

/**
 * Adds `source`'s meshes to `target`'s, finish by finish, moved (and
 * mirrored) as mergeKitShadow moves them; `seed` (under 1) is added to the
 * mineral finish's UV1 x, a modelled object's own seed for its detail.
 */
export function mergeKitMeshes(...merged: Parameters<typeof mergeKitMeshesInParts>) {
  const parts = mergeKitMeshesInParts(...merged);
  while (!parts.next().done);
}

/** The same, a finish a part. */
export function* mergeKitMeshesInParts(target: KitMeshes, source: KitMeshes, place: Move, turn: Move, { seed = 0, mirror = false } = {}): Generator<void, void> {
  for (const finish of KIT_FINISHES) {
    yield;
    const from = source[finish];
    const to = target[finish];
    mergeKitShadow(to, from, place, turn, mirror);
    for (const value of from.colors) to.colors.push(value);
    for (const value of from.uvs) to.uvs.push(value);
    from.uvs1.forEach((value, i) => to.uvs1.push(finish === "mineral" && i % 2 === 0 ? value + seed : value));
  }
}

/** Adds `source`'s lights to `target`, each moved as mergeKitShadow moves a point (`place`) and a normal (`turn`). */
export function placeKitLights(target: KitLight[], source: readonly KitLight[], place: Move, turn: Move) {
  for (const light of source) {
    target.push({
      ...light,
      at: place(...light.at),
      out: light.out && turn(...light.out),
      wall: light.wall && place(...light.wall),
    });
  }
}

// ------------------------------------------------------------------ sizes
/** The kit's grid: houses are whole multiples of it. */
export const KIT_GRID = 1.2;
const PITCH = (36 * Math.PI) / 180;
const TAN = Math.tan(PITCH);
/** How steep a house row's roof is: its rise over its run. */
export const HOUSE_ROW_PITCH_TAN = TAN;
const SIN = Math.sin(PITCH);
const COS = Math.cos(PITCH);
/** How far the eaves overhang the front and back walls. */
export const EAVES_OVERHANG = 0.2;
/** How far the roof reaches past the gable walls, to its verge. */
export const GABLE_OVERHANG = 0.12;
/** The soffit stands this far below the eaves line (the box's top). */
export const SOFFIT_DROP = 0.25;
/** Each row of tiles shows this much, and each tile is this wide (the shader draws their joints). */
export const KIT_TILE = { row: 0.3, width: 0.6 };
const TILE_ROW = KIT_TILE.row;
const TILE_WIDTH = KIT_TILE.width;
/** How far a row of tiles stands proud at its lower edge. */
export const TILE_LIP = 0.016;
export const DOOR = { width: 0.9, height: 2.1 };
/** A front door's concrete step, set into its doorway: its tread is the reveal's depth. */
export const STEP = { height: 0.15, depth: 0.3 };
/**
 * A step standing out from the wall instead (a cottage's): this wide about
 * its door, and the leaf this far back in its opening, behind a stucco
 * reveal.
 */
export const STEP_OUT = { width: 1.1, leaf: 0.12 };
export const WINDOW = { width: 0.9, height: 1.35, sill: 0.9, upstairs: 3.3 };
/** A pane sits this far back in its opening. */
const REVEAL = 0.09;
/** A door's leaf sits this far back in its opening. */
export const LEAF = 0.07;
/** The tar-painted foot of every wall (the shader paints it). */
export const KIT_TAR_BAND = 0.6;
export const VENT_STACK = { width: 0.6, above: 0.7 };

// ---------------------------------------------------------------- colours
export const linear = (hex: string): V => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [16, 8, 0].map((shift) => {
    const c = ((value >> shift) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as V;
};
/** Cream, buff, off-white, and pale warm grey. */
export const WASH = ["#dad0bc", "#d3c6ab", "#e4ddd0", "#c9c4b8"].map(linear);
/** Tar and Steel, linear; the kit's materials read them too. */
export const KIT_TAR = linear("#50555c");
const TAR = KIT_TAR;
/** Gilding, on the turret's clock. */
export const KIT_GILT = linear("#c9a24a");
/**
 * The turret dial's sun, in the dial's radius: its centre above the hub,
 * its disc, and the reach of its rays. The midnight moon matches it below.
 */
export const KIT_DIAL_SUN = { at: 0.62, disc: 0.046, reach: 0.082 };
export const CONCRETE = linear("#a9a395");
export const PAINT = { steel: linear("#34404a"), sage: linear("#70806a") };
export const KIT_STEEL = PAINT.steel;
export const PIPE = linear("#8a8f93");
export const PIPE_NEW = linear("#9ca1a4");
export const GUTTER = linear("#6b737a");
export const SOFFIT = linear("#4a4f55");
const VENT = linear("#3c4146");
export const CAP = linear("#8c9398");
export const CAP_INSIDE = linear("#25292c");
export const ALUMINIUM = linear("#b8bcbf");
export const KICK_PLATE = linear("#7d8387");
const SHADE_INSIDE = linear("#e9e4d8");

// ---------------------------------------------------------------- seeding
/** One stream per kind of variation, so a rule changed later reshuffles only its own. */
export const stream = (seed: string, ...parts: Array<string | number>) =>
  random(hashString([seed, ...parts].join(":")));

// ------------------------------------------------------------------- plan
export type HouseSide = {
  door: { u: number; paint: keyof typeof PAINT; newPanel: boolean };
  /** Ground-floor and upstairs windows' centres, from the house's edge. */
  ground: number[];
  upstairs: number[];
};
export type HousePlan = {
  index: number;
  /** Its nominal width on the grid, and where it starts along the row. */
  width: number;
  start: number;
  /** Its walls, with any blank wall at the row's ends. */
  wall: [number, number];
  wash: number;
  color: V;
  doorSide: "left" | "right" | "middle";
  front: HouseSide;
  back: HouseSide;
  lamp: boolean;
  /** The air vent's centre in the front tar band. */
  vent: number;
  /** One repair, with its cause beside it, on about one house in three. */
  repair: { u: number; v: number; radius: number; cause: "pipe" | "panel"; pipe?: "left" | "right" } | null;
  seed: number;
  /** An arch house's passage bay: no door or ground floor, a window over the passage front and back. */
  passage?: true;
};
export type HouseRowPlan = {
  id: string;
  length: number;
  eaves: number;
  depth: number;
  houses: HousePlan[];
  /** Downpipes on the walls two houses share, front and back, by the house on their left. */
  pipes: { front: boolean[]; back: boolean[] };
  /** Which house's wash each vent stack takes. */
  stacks: number[];
  gableWindows: [boolean, boolean];
};

export const pick = <T>(next: () => number, values: readonly T[]) =>
  values[Math.min(values.length - 1, Math.floor(next() * values.length))]!;

/**
 * The row's houses: their widths fill as much of its length as the grid
 * allows, the rest split between its ends as blank wall; then each house's
 * wash, front, back, and fixtures, by its place in the row.
 */
export function planHouseRow(
  size: { x: number; y: number; z: number },
  seed: string,
): HouseRowPlan {
  const length = size.x;
  const cells = Math.floor(length / KIT_GRID + 1e-6);
  // Widths in grid cells (3, 4, or 5), the 4.8 m bay the commonest.
  const widths: number[] = [];
  const layout = stream(seed, "widths");
  for (let left = cells; left > 0; ) {
    const fits = [3, 4, 4, 5].filter((c) => left - c === 0 || left - c >= 3);
    const cellsTaken = fits.length > 0 ? pick(layout, fits) : left;
    widths.push(cellsTaken);
    left -= cellsTaken;
  }
  const blank = (length - cells * KIT_GRID) / 2;
  let at = -length / 2 + blank;
  const houses: HousePlan[] = [];
  const signatures = new Set<string>();
  widths.forEach((width, index) => {
    const w = Math.round(width * KIT_GRID * 1e6) / 1e6;
    const start = at;
    at += w;
    const wall: [number, number] = [
      index === 0 ? -length / 2 : start,
      index === widths.length - 1 ? length / 2 : start + w,
    ];
    // Re-drawn (in its own streams) until it differs from every house
    // before it in the row.
    for (let attempt = 0; ; attempt++) {
      const house = planHouse(seed, index, attempt, w, start, wall, houses[index - 1], houses[index - 2]);
      const signature = JSON.stringify([
        house.wash,
        house.width,
        house.doorSide,
        house.front.door.paint,
        house.front.door.newPanel,
        house.front.ground.length,
        house.front.upstairs.length,
        house.lamp,
        Boolean(house.repair),
      ]);
      // A row's houses have far more ways to differ than a row has houses,
      // so the last draw is kept only in theory.
      if (!signatures.has(signature) || attempt >= 40) {
        signatures.add(signature);
        houses.push(house);
        break;
      }
    }
  });
  const shared = houses.length - 1;
  const pipes = {
    front: Array.from({ length: shared }, (_, j) => stream(seed, "pipe-front", j)() < 0.5),
    back: Array.from({ length: shared }, (_, j) => stream(seed, "pipe-back", j)() < 0.5),
  };
  // A repair's newer downpipe stands where it was replaced.
  houses.forEach((house, index) => {
    if (house.repair?.pipe === "left" && index > 0) pipes.front[index - 1] = true;
    if (house.repair?.pipe === "right" && index < shared) pipes.front[index] = true;
  });
  const stacks = Array.from({ length: shared }, (_, j) =>
    stream(seed, "stack", j)() < 0.5 ? j : j + 1,
  );
  const gableWindows: [boolean, boolean] = [
    stream(seed, "gable", 0)() < 0.5,
    stream(seed, "gable", 1)() < 0.5,
  ];
  return {
    id: seed,
    length,
    eaves: size.y,
    depth: size.z,
    houses,
    pipes,
    stacks,
    gableWindows,
  };
}

function planHouse(
  seed: string,
  index: number,
  attempt: number,
  width: number,
  start: number,
  wall: [number, number],
  left: HousePlan | undefined,
  farLeft: HousePlan | undefined,
): HousePlan {
  const at = (kind: string) => stream(seed, index, kind, attempt);
  const washes = [0, 1, 2, 3].filter((wash) => wash !== left?.wash);
  const wash = pick(at("wash"), washes);
  const tone = at("tone");
  const shade = 1 + (tone() - 0.5) * 0.06;
  const warm = (tone() - 0.5) * 0.03;
  const color: V = [
    WASH[wash]![0] * shade * (1 + warm),
    WASH[wash]![1] * shade,
    WASH[wash]![2] * shade * (1 - warm),
  ];
  const sides = at("door");
  const doorSide = width > 5.5 ? "middle" : sides() < 0.5 ? "left" : "right";
  // Steel or Sage, about half each, never three front doors alike in a
  // row; a back door takes either.
  const leftPaint = left?.front.door.paint;
  const paint: keyof typeof PAINT =
    leftPaint && leftPaint === farLeft?.front.door.paint
      ? leftPaint === "steel" ? "sage" : "steel"
      : at("paint")() < 0.5 ? "steel" : "sage";
  const backPaint: keyof typeof PAINT = at("back-paint")() < 0.5 ? "steel" : "sage";
  const repairs = at("repair");
  const repaired = repairs() < 1 / 3;
  const cause = repaired ? (repairs() < 0.5 ? "pipe" : "panel") : null;
  const newPanel = cause === "panel" || (!repaired && at("panel")() < 1 / 6);
  // Openings, from the house's left edge seen from the front.
  const doorU =
    doorSide === "middle"
      ? width / 2
      : doorSide === "left"
        ? width === 3.6 ? 1.05 : 1.2
        : width === 3.6 ? 2.55 : 3.6;
  const ground =
    doorSide === "middle"
      ? [1.35, width - 1.35]
      : doorSide === "left"
        ? [width === 3.6 ? 2.55 : 3.3]
        : [width === 3.6 ? 1.05 : 1.5];
  const upstairsCount = at("upstairs")() < 0.5 ? 1 : 2;
  const upstairs =
    upstairsCount === 1
      ? [width / 2]
      : doorSide === "middle"
        ? ground
        : [doorU, ground[0]!].sort((a, b) => a - b);
  // The back is plainer: a door in either paint, one window beside it, and one or
  // two upstairs, from the house's left edge seen from behind.
  const backDoor = at("back")() < 0.5 ? 1.05 : width - 1.05;
  const backWindow = backDoor < width / 2 ? width - 1.2 : 1.2;
  const backUpstairs =
    at("back-upstairs")() < 0.5
      ? [width / 2]
      : [backDoor, backWindow].sort((a, b) => a - b);
  let repair: HousePlan["repair"] = null;
  if (cause) {
    const place = at("repair-place");
    const radius = 0.25 + Math.round(place() * 10) * 0.05;
    if (cause === "pipe") {
      const pipe = place() < 0.5 ? "left" : "right";
      repair = {
        cause,
        pipe,
        radius,
        u: pipe === "left" ? 0.12 + radius : width - 0.12 - radius,
        v: 0.9 + place() * 1.1,
      };
    } else {
      const toward = doorU < width / 2 ? 1 : -1;
      repair = {
        cause,
        radius,
        u: doorU + toward * (0.55 + radius * 0.8),
        v: 0.75 + place() * 0.6,
      };
    }
  }
  return {
    index,
    width,
    start,
    wall,
    wash,
    color,
    doorSide,
    front: { door: { u: doorU, paint, newPanel }, ground, upstairs },
    back: { door: { u: backDoor, paint: backPaint, newPanel: false }, ground: [backWindow], upstairs: backUpstairs },
    lamp: at("lamp")() < 0.5,
    vent: ground[0]!,
    repair,
    seed: at("seed")(),
  };
}

/**
 * A house beside an arch house's passage: its front door on the passage
 * side, where the terraces it closes leave its front open, and its
 * upstairs windows over its door and its ground-floor window.
 */
function besidePassage(house: HousePlan, toward: "left" | "right"): HousePlan {
  if (house.doorSide === "middle") return house;
  const turned = house.doorSide !== toward;
  const flip = (u: number) => (turned ? house.width - u : u);
  const door = flip(house.front.door.u);
  const ground = house.front.ground.map(flip);
  const { repair } = house;
  return {
    ...house,
    doorSide: toward,
    front: { door: { ...house.front.door, u: door }, ground, upstairs: [door, ground[0]!].sort((a, b) => a - b) },
    vent: ground[0]!,
    // No downpipe stands beside the passage, and the row's pipes were
    // planned before the house was turned: it keeps no pipe's repair.
    repair: repair?.cause === "pipe" ? null : repair && turned ? { ...repair, u: house.width - repair.u } : repair,
  };
}

/**
 * An arch house: a house row of its length turned across a lane's end,
 * the lane running through its middle bay (KIT_PASSAGE). Each side of the
 * passage is planned as a row of its own; the bay over the passage is a
 * house's upstairs room, its wash unlike either neighbour's.
 */
export function planArchHouse(size: { x: number; y: number; z: number }, seed: string): HouseRowPlan {
  const half = KIT_PASSAGE.width / 2;
  const side = (size.x - KIT_PASSAGE.width) / 2;
  const [left, right] = (["left", "right"] as const).map((name) => {
    const row = planHouseRow({ x: side, y: size.y, z: size.z }, `${seed}:${name}`);
    const shift = (name === "left" ? -1 : 1) * (half + side / 2);
    const houses = row.houses.map((house): HousePlan => ({
      ...house,
      start: house.start + shift,
      wall: [house.wall[0] + shift, house.wall[1] + shift],
    }));
    // The left side's last house and the right side's first stand beside the passage.
    const beside = name === "left" ? houses.length - 1 : 0;
    houses[beside] = besidePassage(houses[beside]!, name === "left" ? "right" : "left");
    return { row, houses };
  });
  const next = stream(seed, "passage");
  const neighbours = [left!.houses.at(-1)!.wash, right!.houses[0]!.wash];
  const wash = pick(next, [0, 1, 2, 3].filter((each) => !neighbours.includes(each)));
  const shade = 1 + (next() - 0.5) * 0.06;
  const passage: HousePlan = {
    index: 0,
    width: KIT_PASSAGE.width,
    start: -half,
    wall: [-half, half],
    wash,
    color: mul(WASH[wash]!, shade),
    doorSide: "middle",
    front: { door: { u: half, paint: "steel", newPanel: false }, ground: [], upstairs: [half] },
    back: { door: { u: half, paint: "steel", newPanel: false }, ground: [], upstairs: [half] },
    lamp: false,
    vent: half,
    repair: null,
    seed: next(),
    passage: true,
  };
  const count = left!.houses.length;
  // No downpipe beside the passage; a vent stack on each of its walls.
  const shared = (name: "front" | "back") => [...left!.row.pipes[name], false, false, ...right!.row.pipes[name]];
  return {
    id: seed,
    length: size.x,
    eaves: size.y,
    depth: size.z,
    houses: [...left!.houses, passage, ...right!.houses].map((house, index) => ({ ...house, index })),
    pipes: { front: shared("front"), back: shared("back") },
    stacks: [
      ...left!.row.stacks,
      next() < 0.5 ? count - 1 : count,
      next() < 0.5 ? count : count + 1,
      ...right!.row.stacks.map((stack) => stack + count + 1),
    ],
    gableWindows: [left!.row.gableWindows[0], right!.row.gableWindows[1]],
  };
}

// ----------------------------------------------------------- mesh builder
export type Attr = {
  color: V;
  /** Soft shadowing on mineral faces, gloss on coated ones. */
  alpha: number;
  uv1: UV;
};

export function vertex(mesh: KitMeshData, p: V, n: V, uv: UV, attr: Attr, alpha = attr.alpha) {
  mesh.positions.push(p[0], p[1], p[2]);
  mesh.normals.push(n[0], n[1], n[2]);
  mesh.colors.push(attr.color[0], attr.color[1], attr.color[2], alpha);
  mesh.uvs.push(uv[0], uv[1]);
  mesh.uvs1.push(attr.uv1[0], attr.uv1[1]);
  return mesh.positions.length / 3 - 1;
}

/** Faces `normal`: corners are wound to face it, whichever order they come in. */
export function polygon(
  mesh: KitMeshData,
  corners: V[],
  normal: V,
  uvs: UV[],
  attr: Attr,
  alphas?: number[],
  normals?: V[],
) {
  const first = corners.map((p, i) =>
    vertex(mesh, p, normals?.[i] ?? normal, uvs[i]!, attr, alphas?.[i] ?? attr.alpha),
  );
  const facing = dot(cross(sub(corners[1]!, corners[0]!), sub(corners[2]!, corners[0]!)), normal);
  for (let i = 1; i + 1 < first.length; i++) {
    if (facing >= 0) mesh.indices.push(first[0]!, first[i]!, first[i + 1]!);
    else mesh.indices.push(first[0]!, first[i + 1]!, first[i]!);
  }
}

/** A wall's frame: u along `t`, v up, w out along `n`, from `o`. */
export type Frame = { o: V; t: V; n: V };
export const UP: V = [0, 1, 0];
export const at = (f: Frame, u: number, v: number, w: number): V =>
  add(add(add(f.o, mul(f.t, u)), mul(UP, v)), mul(f.n, w));

export type Rect = { u0: number; u1: number; v0: number; v1: number };

/**
 * A flat face on a frame from u 0 to `width` and v 0 to `height` at w,
 * cut on a grid by its holes and `breaks`, skipping the holes. Corners are
 * shared, so soft shadowing interpolates smoothly across it.
 */
export function grid(
  mesh: KitMeshData,
  f: Frame,
  width: number,
  height: number,
  holes: Rect[],
  breaks: number[],
  attr: Attr,
  shade: (u: number, v: number) => number,
  { w = 0, uOffset = 0, vOffset = 0 }: { w?: number; uOffset?: number; vOffset?: number } = {},
) {
  const sorted = (values: number[], top: number) =>
    [...new Set([0, top, ...values.filter((x) => x > 1e-4 && x < top - 1e-4)].map((x) => Math.round(x * 1e4) / 1e4))].sort((a, b) => a - b);
  const us = sorted(holes.flatMap((h) => [h.u0, h.u1]), width);
  const vs = sorted([...holes.flatMap((h) => [h.v0, h.v1]), ...breaks], height);
  const index = new Map<number, number>();
  const corner = (i: number, j: number) => {
    const key = i * 1000 + j;
    let found = index.get(key);
    if (found === undefined) {
      const u = us[i]!;
      const v = vs[j]!;
      found = vertex(mesh, at(f, u, v, w), f.n, [u + uOffset, v + vOffset], attr, shade(u, v));
      index.set(key, found);
    }
    return found;
  };
  for (let i = 0; i + 1 < us.length; i++) {
    for (let j = 0; j + 1 < vs.length; j++) {
      const uc = (us[i]! + us[i + 1]!) / 2;
      const vc = (vs[j]! + vs[j + 1]!) / 2;
      if (holes.some((h) => uc > h.u0 && uc < h.u1 && vc > h.v0 && vc < h.v1)) continue;
      // u along t and v up make these counter-clockwise from outside.
      const a = corner(i, j);
      const b = corner(i + 1, j);
      const c = corner(i + 1, j + 1);
      const d = corner(i, j + 1);
      mesh.indices.push(a, b, c, a, c, d);
    }
  }
}

/** A box on a frame between its u, v, and w spans, with the faces asked for. */
export function box(
  mesh: KitMeshData,
  f: Frame,
  [u0, u1]: [number, number],
  [v0, v1]: [number, number],
  [w0, w1]: [number, number],
  attr: Attr,
  faces = "udlrfb",
  alpha?: (face: string) => number,
) {
  const p = (u: number, v: number, w: number) => at(f, u, v, w);
  const left = mul(f.t, -1);
  const back = mul(f.n, -1);
  const down = mul(UP, -1);
  const quads: Array<[string, V[], V, UV[]]> = [
    ["u", [p(u0, v1, w0), p(u1, v1, w0), p(u1, v1, w1), p(u0, v1, w1)], UP, [[u0, w0], [u1, w0], [u1, w1], [u0, w1]]],
    ["d", [p(u0, v0, w0), p(u1, v0, w0), p(u1, v0, w1), p(u0, v0, w1)], down, [[u0, w0], [u1, w0], [u1, w1], [u0, w1]]],
    ["l", [p(u0, v0, w0), p(u0, v0, w1), p(u0, v1, w1), p(u0, v1, w0)], left, [[w0, v0], [w1, v0], [w1, v1], [w0, v1]]],
    ["r", [p(u1, v0, w0), p(u1, v0, w1), p(u1, v1, w1), p(u1, v1, w0)], f.t, [[w0, v0], [w1, v0], [w1, v1], [w0, v1]]],
    ["f", [p(u0, v0, w1), p(u1, v0, w1), p(u1, v1, w1), p(u0, v1, w1)], f.n, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]],
    ["b", [p(u0, v0, w0), p(u1, v0, w0), p(u1, v1, w0), p(u0, v1, w0)], back, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]],
  ];
  for (const [face, corners, normal, uvs] of quads) {
    if (faces.includes(face)) polygon(mesh, corners, normal, uvs, attr, alpha && corners.map(() => alpha(face)));
  }
}

/** A round section from a to b: a pipe, a shade, a stand. */
export function tube(
  mesh: KitMeshData,
  a: V,
  b: V,
  radiusA: number,
  radiusB: number,
  sides: number,
  attr: Attr,
  inside = false,
) {
  const axis = unit(sub(b, a));
  const side = unit(cross(axis, Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const other = cross(axis, side);
  const ring = (angle: number): V =>
    add(mul(side, Math.cos(angle)), mul(other, Math.sin(angle)));
  for (let k = 0; k < sides; k++) {
    const r0 = ring((k / sides) * Math.PI * 2);
    const r1 = ring(((k + 1) / sides) * Math.PI * 2);
    const corners = [add(a, mul(r0, radiusA)), add(a, mul(r1, radiusA)), add(b, mul(r1, radiusB)), add(b, mul(r0, radiusB))];
    const sign = inside ? -1 : 1;
    const n0 = mul(r0, sign);
    const n1 = mul(r1, sign);
    const mid = unit(add(n0, n1));
    polygon(mesh, corners, mid, [[0, 0], [1, 0], [1, 1], [0, 1]], attr, undefined, [n0, n1, n1, n0]);
  }
}

// --------------------------------------------------------------- the row
export type RowContext = {
  meshes: KitMeshes;
  soffit: number;
  /** The lights it stands, if they are wanted (course-village-lamps.ts). */
  lights?: KitLight[];
};

export const mineral = (code: number, color: V, seed: number, repair = 0, alpha = 1): Attr => ({
  color,
  alpha,
  uv1: [code + Math.min(seed, 0.998), repair],
});
export const coat = (color: V, gloss: number): Attr => ({ color, alpha: gloss, uv1: [0, 0] });
/**
 * A coated part that glows at dusk: UV1 y its share of a lit lamp's glow
 * (course-building-kit-materials.ts), 0 for none.
 */
export const glowingCoat = (color: V, gloss: number, glow: number): Attr => ({ color, alpha: gloss, uv1: [0, glow] });

/**
 * Chooses which of a building's windows are lit at dusk, `seed` its own:
 * its share of them (kitLitShare), then each pane in turn. Its own streams,
 * so nothing else it draws changes.
 */
export function chooseLitWindows(seed: string) {
  const share = kitLitShare(stream(seed, "lit-share")());
  const draw = stream(seed, "lit");
  return () => draw() < share;
}

/** Whether a window glows at dusk, and whether, on the ground floor, it may light a pool before it. */
export type WindowGlow = { lit: boolean; pool: boolean };

/**
 * A stucco repair for the shader, in one float that stays exact on its
 * way through the vertex attributes: its radius in 5 cm steps, and its
 * centre in centimetres from the wall's edge and foot.
 */
export function encodeRepair(repair: { u: number; v: number; radius: number }) {
  const radius = Math.min(15, Math.max(1, Math.round(repair.radius / 0.05)));
  const u = Math.min(999, Math.max(0, Math.round(repair.u * 100)));
  const v = Math.min(990, Math.max(10, Math.round(repair.v * 100)));
  return radius * 1e6 + u * 1e3 + v;
}

/** Soft shadowing on a wall: along its foot, and under the eaves. */
export const wallShade = (soffit: number) => (_u: number, v: number) => {
  const foot = v < 0.4 ? 0.8 + 0.2 * (v / 0.4) : 1;
  const eaves = v > soffit - 0.6 ? 1 - 0.28 * Math.min(1, (v - (soffit - 0.6)) / 0.6) : 1;
  return foot * eaves;
};

/** A window's opening: stucco reveals, its concrete sill, and its pane. */
export function addWindow(
  ctx: RowContext,
  f: Frame,
  rect: Rect,
  color: V,
  seed: number,
  roomTone: number,
  glow: WindowGlow = { lit: false, pool: false },
) {
  const { mineral: m, window } = ctx.meshes;
  const reveal = mineral(KIT_MINERAL_CODE.stucco, color, seed);
  const deep = 0.68;
  const shallow = 0.9;
  // Left and right reveals, and the head, each from the wall back to the pane.
  // Their UVs stay in the wall's metres (u along it, v up it), clear of the
  // tar band and the joint the stucco shader draws at u 0.
  polygon(m, [at(f, rect.u0, rect.v0, 0), at(f, rect.u0, rect.v0, -REVEAL), at(f, rect.u0, rect.v1, -REVEAL), at(f, rect.u0, rect.v1, 0)], f.t,
    [[rect.u0, rect.v0], [rect.u0 + REVEAL, rect.v0], [rect.u0 + REVEAL, rect.v1], [rect.u0, rect.v1]], reveal, [shallow, deep, deep, shallow]);
  polygon(m, [at(f, rect.u1, rect.v0, 0), at(f, rect.u1, rect.v0, -REVEAL), at(f, rect.u1, rect.v1, -REVEAL), at(f, rect.u1, rect.v1, 0)], mul(f.t, -1),
    [[rect.u1, rect.v0], [rect.u1 - REVEAL, rect.v0], [rect.u1 - REVEAL, rect.v1], [rect.u1, rect.v1]], reveal, [shallow, deep, deep, shallow]);
  polygon(m, [at(f, rect.u0, rect.v1, 0), at(f, rect.u1, rect.v1, 0), at(f, rect.u1, rect.v1, -REVEAL), at(f, rect.u0, rect.v1, -REVEAL)], mul(UP, -1),
    [[rect.u0, rect.v1], [rect.u1, rect.v1], [rect.u1, rect.v1 + REVEAL], [rect.u0, rect.v1 + REVEAL]], reveal, [shallow * 0.9, shallow * 0.9, deep * 0.9, deep * 0.9]);
  // The sill: its top is the reveal's floor, and it projects a little.
  box(m, f, [rect.u0 - 0.05, rect.u1 + 0.05], [rect.v0 - 0.06, rect.v0], [-REVEAL, 0.05],
    mineral(KIT_MINERAL_CODE.concrete, CONCRETE, seed), "udlrf", (face) => (face === "d" ? 0.7 : 1));
  // The pane, u along the wall.
  const width = rect.u1 - rect.u0;
  const height = rect.v1 - rect.v0;
  polygon(window, [at(f, rect.u0, rect.v0, -REVEAL), at(f, rect.u1, rect.v0, -REVEAL), at(f, rect.u1, rect.v1, -REVEAL), at(f, rect.u0, rect.v1, -REVEAL)], f.n,
    [[0, 0], [1, 0], [1, 1], [0, 1]], { color: [width, height, roomTone], alpha: 1, uv1: [seed, glow.lit ? 1 : 0] });
  // A lit ground-floor window lights the ground before it.
  if (glow.lit && glow.pool && rect.v0 < KIT_GROUND_FLOOR_SILL) {
    ctx.lights?.push({
      kind: "window",
      at: at(f, (rect.u0 + rect.u1) / 2, (rect.v0 + rect.v1) / 2, -REVEAL),
      out: f.n,
      size: [width, height],
      pool: true,
    });
  }
}

/** A paint shifted a few percent in tone and, as it ages, faded toward grey. */
export function agePaint(paint: V, toneDraw: number, ageDraw: number): V {
  const tone = 1 + (toneDraw - 0.5) * 0.08;
  const fade = Math.max(0, ageDraw - 0.5) * 0.36;
  const grey = (paint[0] * 0.2126 + paint[1] * 0.7152 + paint[2] * 0.0722) * 1.12;
  return [0, 1, 2].map((k) => (paint[k]! + (grey - paint[k]!) * fade) * tone) as V;
}

/**
 * A door in its opening: lining, architrave, panelled leaf, kick plate,
 * handle, and a front door's step. A front door stands back at the rear of
 * its step's tread, in a stucco reveal, so the step's front is flush with
 * the wall and nothing stands out from the wall at the wall's foot.
 */
export function addDoor(
  ctx: RowContext,
  f: Frame,
  center: number,
  base: number,
  paint: V,
  newPaint: V | null,
  front: boolean,
  wall: V,
  seed: number,
  latch: 1 | -1,
  stepOut = false,
) {
  const { coat: c, mineral: m } = ctx.meshes;
  const u0 = center - DOOR.width / 2;
  const u1 = center + DOOR.width / 2;
  const top = base + DOOR.height;
  // How far back the leaf stands, and the stucco reveal in front of its lining.
  const deep = stepOut ? STEP_OUT.leaf : front ? STEP.depth : LEAF;
  const reveal = deep - LEAF;
  if (reveal > 0) {
    const stucco = mineral(KIT_MINERAL_CODE.stucco, wall, seed);
    const [shallow, inner] = [0.9, 0.62];
    polygon(m, [at(f, u0, base, 0), at(f, u0, base, -reveal), at(f, u0, top, -reveal), at(f, u0, top, 0)], f.t,
      [[u0, base], [u0 + reveal, base], [u0 + reveal, top], [u0, top]], stucco, [shallow, inner, inner, shallow]);
    polygon(m, [at(f, u1, base, 0), at(f, u1, base, -reveal), at(f, u1, top, -reveal), at(f, u1, top, 0)], mul(f.t, -1),
      [[u1, base], [u1 - reveal, base], [u1 - reveal, top], [u1, top]], stucco, [shallow, inner, inner, shallow]);
    polygon(m, [at(f, u0, top, 0), at(f, u1, top, 0), at(f, u1, top, -reveal), at(f, u0, top, -reveal)], mul(UP, -1),
      [[u0, top], [u1, top], [u1, top + reveal], [u0, top + reveal]], stucco, [shallow * 0.9, shallow * 0.9, inner * 0.9, inner * 0.9]);
  }
  // The lining of the opening round the leaf, painted with the door.
  const lining = coat(mul(paint, 0.8), 0.4);
  polygon(c, [at(f, u0, base, -reveal), at(f, u0, base, -deep), at(f, u0, top, -deep), at(f, u0, top, -reveal)], f.t,
    [[0, 0], [1, 0], [1, 1], [0, 1]], lining);
  polygon(c, [at(f, u1, base, -reveal), at(f, u1, base, -deep), at(f, u1, top, -deep), at(f, u1, top, -reveal)], mul(f.t, -1),
    [[0, 0], [1, 0], [1, 1], [0, 1]], lining);
  polygon(c, [at(f, u0, top, -reveal), at(f, u1, top, -reveal), at(f, u1, top, -deep), at(f, u0, top, -deep)], mul(UP, -1),
    [[0, 0], [1, 0], [1, 1], [0, 1]], lining);
  // A plain architrave round it, a little proud of the wall.
  const frame = coat(mul(paint, 0.92), 0.45);
  const trim = 0.06;
  const proud = 0.025;
  // A front door's legs stop level with its threshold, their feet drawn,
  // unless they stand on a step.
  const legs = front && !stepOut ? "udlrf" : "ulrf";
  box(c, f, [u0 - trim, u0], [base, top + trim], [0, proud], frame, legs);
  box(c, f, [u1, u1 + trim], [base, top + trim], [0, proud], frame, legs);
  box(c, f, [u0, u1], [top, top + trim], [0, proud], frame, "udf");
  // The leaf: stiles and rails round four recessed panels, its lower half
  // repainted on a door with a newer bottom panel.
  const stile = 0.12;
  const panelWidth = (DOOR.width - 3 * stile) / 2;
  const columns: Array<[number, number]> = [
    [stile, stile + panelWidth],
    [2 * stile + panelWidth, DOOR.width - stile],
  ];
  const leafFrame: Frame = { o: at(f, u0, base, -deep), t: f.t, n: f.n };
  const rows: Array<[number, number, number, number]> = [
    // [leaf from, leaf to, panel from, panel to]
    [0, 1.06, 0.32, 0.98],
    [1.06, DOOR.height, 1.16, DOOR.height - 0.13],
  ];
  // Each panel is cut in with a bevel 2.5 cm wide, sloping 18 mm down to
  // the panel: its lower bevel faces up and catches the light, its upper
  // one faces down into shade, so the panels read from the lane.
  const recess = 0.018;
  const bevel = 0.025;
  const slope = (toward: V) => {
    const v = add(mul(toward, recess), mul(f.n, bevel));
    return mul(v, 1 / Math.hypot(...v));
  };
  rows.forEach(([from, to, panelFrom, panelTo], row) => {
    const color = row === 0 && newPaint ? newPaint : paint;
    const leaf = coat(color, 0.5);
    const holes = columns.map(([a, b]) => ({ u0: a, u1: b, v0: panelFrom - from, v1: panelTo - from }));
    const part: Frame = { o: at(leafFrame, 0, from, 0), t: f.t, n: f.n };
    grid(c, part, DOOR.width, to - from, holes, [], leaf, () => 0.5);
    for (const hole of holes) {
      const p = (u: number, v: number, w: number) => at(part, u, v, w);
      const [a0, a1, b0, b1] = [hole.u0 + bevel, hole.u1 - bevel, hole.v0 + bevel, hole.v1 - bevel];
      const quad: UV[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
      polygon(c, [p(a0, b0, -recess), p(a1, b0, -recess), p(a1, b1, -recess), p(a0, b1, -recess)], f.n,
        quad, coat(mul(color, 0.97), 0.5));
      // Lower, upper, left, and right bevels.
      polygon(c, [p(hole.u0, hole.v0, 0), p(hole.u1, hole.v0, 0), p(a1, b0, -recess), p(a0, b0, -recess)], slope(UP),
        quad, coat(mul(color, 1.18), 0.5));
      polygon(c, [p(a0, b1, -recess), p(a1, b1, -recess), p(hole.u1, hole.v1, 0), p(hole.u0, hole.v1, 0)], slope(mul(UP, -1)),
        quad, coat(mul(color, 0.62), 0.45));
      polygon(c, [p(hole.u0, hole.v0, 0), p(a0, b0, -recess), p(a0, b1, -recess), p(hole.u0, hole.v1, 0)], slope(f.t),
        quad, coat(mul(color, 0.88), 0.45));
      polygon(c, [p(a1, b0, -recess), p(hole.u1, hole.v0, 0), p(hole.u1, hole.v1, 0), p(a1, b1, -recess)], slope(mul(f.t, -1)),
        quad, coat(mul(color, 0.88), 0.45));
    }
  });
  // The kick plate: dulled aluminium, 0.18 m tall, the door's paint showing
  // all round it so it reads as a plate and not as a gap under the leaf.
  box(c, leafFrame, [0.06, DOOR.width - 0.06], [0.04, 0.22], [0, 0.01], coat(KICK_PLATE, 0.45), "udlrf");
  // A lever handle on its latch side.
  const handleU = latch > 0 ? DOOR.width - 0.09 : 0.09;
  box(c, leafFrame, [handleU - 0.025, handleU + 0.025], [0.98, 1.1], [0, 0.008], coat(ALUMINIUM, 0.7), "udlrf");
  const lever: [number, number] = latch > 0 ? [handleU - 0.13, handleU + 0.01] : [handleU - 0.01, handleU + 0.13];
  box(c, leafFrame, lever, [1.03, 1.05], [0.04, 0.06], coat(ALUMINIUM, 0.7), "udlrf");
  box(c, leafFrame, [handleU - 0.01, handleU + 0.01], [1.03, 1.05], [0.008, 0.04], coat(ALUMINIUM, 0.7), "udlr");
  const concrete = mineral(KIT_MINERAL_CODE.concrete, CONCRETE, seed);
  if (stepOut) {
    // One concrete step standing out from the wall, its tread running on
    // into the doorway to the leaf as the threshold.
    const half = STEP_OUT.width / 2;
    box(m, f, [center - half, center + half], [0, base], [-deep, STEP.depth], concrete, "ulrf",
      (face) => (face === "u" ? 0.9 : 0.85));
  } else if (front) {
    // One concrete step filling the doorway's foot, its top the threshold
    // and its front the wall's face.
    box(m, f, [u0, u1], [0, STEP.height], [-deep, 0], concrete, "uf",
      (face) => (face === "u" ? 0.9 : 0.85));
  } else {
    box(m, f, [u0 - 0.04, u1 + 0.04], [0, base], [-LEAF, 0.02], concrete, "ulrf");
  }
}

/**
 * A plain enamel lamp on a bracket above the door, `lift` up from its 3 m;
 * `lit` at dusk, its bulb glowing and its shade's lining lit by it, over a
 * pool on the ground and a scallop on its wall.
 */
export function addLamp(ctx: RowContext, f: Frame, u: number, lift = 0, lit = false) {
  const c = ctx.meshes.coat;
  const enamel = coat(PAINT.steel, 0.55);
  box(c, f, [u - 0.05, u + 0.05], [2.86 + lift, 3.06 + lift], [0, 0.02], enamel, "udlrf");
  box(c, f, [u - 0.012, u + 0.012], [2.975 + lift, 3.0 + lift], [0.02, 0.3], enamel, "udlrf");
  const hang = at(f, u, 2.975 + lift, 0.29);
  box(c, f, [u - 0.008, u + 0.008], [2.93 + lift, 2.975 + lift], [0.282, 0.298], enamel, "lrfb");
  const top = add(hang, [0, -0.045, 0]);
  const rim = add(hang, [0, -0.17, 0]);
  tube(c, top, rim, 0.045, 0.14, 10, enamel);
  tube(c, top, rim, 0.04, 0.135, 10, glowingCoat(SHADE_INSIDE, 0.4, lit ? KIT_LINING_GLOW : 0), true);
  // The shade's crown, and a pale bulb under it.
  for (let k = 0; k < 10; k++) {
    const a0 = (k / 10) * Math.PI * 2;
    const a1 = ((k + 1) / 10) * Math.PI * 2;
    polygon(c, [top, add(top, [Math.cos(a0) * 0.045, 0, Math.sin(a0) * 0.045]), add(top, [Math.cos(a1) * 0.045, 0, Math.sin(a1) * 0.045])], UP,
      [[0, 0], [1, 0], [1, 1]], enamel);
  }
  tube(c, add(hang, [0, -0.08, 0]), add(hang, [0, -0.14, 0]), 0.028, 0.03, 6, glowingCoat(SHADE_INSIDE, 0.6, lit ? 1 : 0));
  if (lit) ctx.lights?.push({ kind: "shade", at: add(hang, [0, -0.11, 0]), out: f.n, wall: at(f, u, 2.9 + lift, 0), pool: true });
}

/** A lit shade's lining glows this share of its bulb. */
export const KIT_LINING_GLOW = 0.35;

/** A plain downpipe from the gutter down a shared wall, to its foot. */
export function addDownpipe(ctx: RowContext, f: Frame, u: number, color: V, foot = 0) {
  const c = ctx.meshes.coat;
  const pipe = coat(color, 0.35);
  const s = ctx.soffit;
  const r = 0.034;
  const gutterW = EAVES_OVERHANG + 0.06;
  // From the ground, or from `foot` up (onto a lower roof), without its shoe.
  const start = foot > 0 ? foot : 0.15;
  tube(c, at(f, u, start, 0.045), at(f, u, s - 0.42, 0.045), r, r, 6, pipe);
  tube(c, at(f, u, s - 0.42, 0.045), at(f, u, s - 0.14, gutterW), r, r, 6, pipe);
  tube(c, at(f, u, s - 0.14, gutterW), at(f, u, s - 0.01, gutterW), r, r, 6, pipe);
  // Its shoe turns out at the foot, within 0.1 m of the wall.
  if (foot <= 0) tube(c, at(f, u, 0.15, 0.045), at(f, u, 0.05, 0.06), r, r * 1.1, 6, pipe);
  // Two clips holding it to the wall.
  for (const v of foot > 0 ? [s - 1.4] : [1.6, s - 1.4]) {
    box(c, f, [u - 0.045, u + 0.045], [v, v + 0.03], [0, 0.085], coat(mul(color, 0.85), 0.35), "udlrf");
  }
}

/** One small louvred air vent low in the tar band. */
export function addVent(ctx: RowContext, f: Frame, u: number) {
  const c = ctx.meshes.coat;
  box(c, f, [u - 0.1, u + 0.1], [0.12, 0.27], [0, 0.01], coat(VENT, 0.3), "udlrf");
  const slat = coat(mul(VENT, 0.45), 0.25);
  for (let k = 0; k < 4; k++) {
    const v = 0.15 + k * 0.032;
    polygon(c, [at(f, u - 0.085, v + 0.018, 0.0105), at(f, u + 0.085, v + 0.018, 0.0105), at(f, u + 0.085, v, 0.016), at(f, u - 0.085, v, 0.016)],
      unit(add(f.n, mul(UP, -1.2))), [[0, 0], [1, 0], [1, 1], [0, 1]], slat);
  }
}

/**
 * An arch house's passage bay: its front and back walls round the opening
 * with a window over it, a flat precast lintel across the opening's head
 * on each face; and inside, washed walls on the solid parts' faces with
 * the tar band carried through, under a plain washed soffit.
 */
function addPassage(ctx: RowContext, plan: HouseRowPlan, house: HousePlan, tone: () => number, lit: () => boolean) {
  const m = ctx.meshes.mineral;
  const { depth } = plan;
  const [x0, x1] = house.wall;
  const width = x1 - x0;
  const height = KIT_PASSAGE.height;
  const stucco = mineral(KIT_MINERAL_CODE.stucco, house.color, house.seed);
  const concrete = mineral(KIT_MINERAL_CODE.concrete, CONCRETE, house.seed);
  for (const side of ["front", "back"] as const) {
    const f: Frame = side === "front"
      ? { o: [x0, 0, depth / 2], t: [1, 0, 0], n: [0, 0, 1] }
      : { o: [x1, 0, -depth / 2], t: [-1, 0, 0], n: [0, 0, -1] };
    const windows = house[side].upstairs.map((u) => ({
      u0: u - WINDOW.width / 2,
      u1: u + WINDOW.width / 2,
      v0: WINDOW.upstairs,
      v1: WINDOW.upstairs + WINDOW.height,
    }));
    grid(m, f, width, ctx.soffit, [{ u0: 0, u1: width, v0: 0, v1: height }, ...windows], [ctx.soffit - 0.6], stucco, wallShade(ctx.soffit));
    windows.forEach((rect) => addWindow(ctx, f, rect, house.color, house.seed, tone(), { lit: lit(), pool: false }));
    // The lintel bears 0.15 m into the wall either side, 2 cm proud of it.
    box(m, f, [-0.15, width + 0.15], [height, height + 0.2], [0, 0.02], concrete, "udlrf", (face) => (face === "d" ? 0.7 : 1));
  }
  // The passage's two walls, each facing into it, darker toward its foot
  // and its soffit.
  const inside = (_u: number, v: number) =>
    (v < 0.4 ? 0.72 + 0.16 * (v / 0.4) : 0.88) * (v > height - 0.4 ? 1 - 0.14 * ((v - (height - 0.4)) / 0.4) : 1);
  const sides: Frame[] = [
    { o: [x0, 0, depth / 2], t: [0, 0, -1], n: [1, 0, 0] },
    { o: [x1, 0, -depth / 2], t: [0, 0, 1], n: [-1, 0, 0] },
  ];
  for (const f of sides) grid(m, f, depth, height, [], [0.4, height - 0.4], stucco, inside);
  // The soffit, its UVs clear of the tar band and the joint the stucco shader draws at u 0.
  polygon(m, [[x0, height, -depth / 2], [x1, height, -depth / 2], [x1, height, depth / 2], [x0, height, depth / 2]], [0, -1, 0],
    [[1, 1], [1 + width, 1], [1 + width, 1 + depth], [1, 1 + depth]], stucco, [0.68, 0.68, 0.68, 0.68]);
}

/**
 * One house: its front and back walls, their doors and windows, its lamp,
 * vent, and the downpipe on its right-hand shared wall, front and back.
 */
export function buildHouseRowHouse(plan: HouseRowPlan, index: number, meshes: KitMeshes, lights?: KitLight[]) {
  const house = plan.houses[index]!;
  const ctx: RowContext = { meshes, soffit: plan.eaves - SOFFIT_DROP, lights };
  const { depth } = plan;
  const soffit = ctx.soffit;
  const shade = wallShade(soffit);
  const [x0, x1] = house.wall;
  const repair = house.repair ? encodeRepair({ ...house.repair, u: house.repair.u + (house.start - x0) }) : 0;
  const tone = stream(plan.id, index, "rooms");
  const lit = chooseLitWindows(`${plan.id}:${index}`);
  if (house.passage) {
    addPassage(ctx, plan, house, tone, lit);
    return;
  }
  for (const side of ["front", "back"] as const) {
    const front = side === "front";
    // Each wall's u runs from the house's left edge, seen from outside.
    const f: Frame = front
      ? { o: [x0, 0, depth / 2], t: [1, 0, 0], n: [0, 0, 1] }
      : { o: [x1, 0, -depth / 2], t: [-1, 0, 0], n: [0, 0, -1] };
    // Where the house's own width starts along this wall.
    const offset = front ? house.start - x0 : x1 - (house.start + house.width);
    const plan_ = house[side];
    const doorBase = front ? STEP.height : 0.03;
    // A front door's opening runs down to the ground, its step filling its foot.
    const door = { u0: offset + plan_.door.u - DOOR.width / 2, u1: offset + plan_.door.u + DOOR.width / 2, v0: front ? 0 : doorBase, v1: doorBase + DOOR.height };
    const windows = [
      ...plan_.ground.map((u) => ({ u: offset + u, v: WINDOW.sill })),
      ...plan_.upstairs.map((u) => ({ u: offset + u, v: WINDOW.upstairs })),
    ].map(({ u, v }) => ({ u0: u - WINDOW.width / 2, u1: u + WINDOW.width / 2, v0: v, v1: v + WINDOW.height }));
    grid(meshes.mineral, f, x1 - x0, soffit, [door, ...windows], [0.4, soffit - 0.6],
      mineral(KIT_MINERAL_CODE.stucco, house.color, house.seed, front ? repair : 0), shade);
    const pool = keepsKitWindowPool(plan.id, side, index);
    windows.forEach((rect) => addWindow(ctx, f, rect, house.color, house.seed, tone(), { lit: lit(), pool }));
    // Each door's paint carries its age: a tone of its own, and older
    // doors fade a little toward grey.
    const age = stream(plan.id, index, side, "paint-age");
    const paint = agePaint(PAINT[plan_.door.paint], age(), age());
    // A newer bottom panel: fresh paint, not quite the old colour.
    const fresh = PAINT[plan_.door.paint];
    const newPaint = plan_.door.newPanel
      ? (plan_.door.paint === "steel" ? mul(fresh, 1.16) : ([fresh[0] * 1.08, fresh[1] * 1.14, fresh[2] * 1.02] as V))
      : null;
    const latch = plan_.door.u < house.width / 2 ? 1 : -1;
    addDoor(ctx, f, offset + plan_.door.u, doorBase, paint, newPaint, front, house.color, house.seed, latch);
    if (front) {
      if (house.lamp) addLamp(ctx, f, offset + plan_.door.u, 0, isKitLampLit(plan.id, `house ${index}`));
      addVent(ctx, f, offset + house.vent);
    }
    // The downpipe on its right-hand shared wall (front) or left-hand
    // (back, seen from behind): the same wall either way.
    if (index < plan.houses.length - 1 && plan.pipes[side][index]) {
      const repaired = plan.houses[index]!.repair?.pipe === "right" || plan.houses[index + 1]!.repair?.pipe === "left";
      const u = front ? x1 - x0 : 0;
      addDownpipe(ctx, f, u, front && repaired ? PIPE_NEW : PIPE);
    }
  }
}

/** A flat face of a shadow stand-in, fanned from its first corner and wound to face `normal`. */
export function shadowFace(standIn: KitShadowData, corners: V[], normal: V) {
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

/** A row's roof slope, from the eaves' edge up to the ridge, and the rows of tiles on it, by the row's depth. */
export function houseRowRoof(depth: number) {
  const slope = (depth / 2 + EAVES_OVERHANG) / COS;
  return { slope, rows: Math.ceil(slope / TILE_ROW - 1e-6) };
}

/**
 * The row's shell: its roof of tile rows, ridge, verges, eaves, gutters,
 * vent stacks and their caps, the gable walls, and the replaced tiles above
 * its repairs; with the shadow stand-in for the whole row.
 */
export function buildHouseRowShell(
  plan: HouseRowPlan,
  meshes: KitMeshes,
  standIn: KitShadowData,
) {
  const { length, eaves, depth, houses } = plan;
  const soffit = eaves - SOFFIT_DROP;
  const half = depth / 2;
  const ridge = eaves + half * TAN;
  const edgeY = eaves - EAVES_OVERHANG * TAN;
  const { slope, rows } = houseRowRoof(depth);
  const xs: [number, number] = [-length / 2 - GABLE_OVERHANG, length / 2 + GABLE_OVERHANG];
  const { mineral: m, coat: c } = meshes;
  const tar = (code: number, k = 1, alpha = 1) => mineral(code, mul(TAR, k), houses[0]!.seed, 0, alpha);
  // A point on a slope: s up it from the eaves edge, h off it.
  const slopes = ([1, -1] as const).map((side) => {
    const o: V = [0, edgeY, side * (half + EAVES_OVERHANG)];
    const s: V = [0, SIN, -side * COS];
    const n: V = [0, COS, side * SIN];
    return { side, n, s, p: (x: number, along: number, h: number) => add(add(add(o, [x, 0, 0]), mul(s, along)), mul(n, h)) };
  });
  for (const { n, s, p } of slopes) {
    for (let row = 0; row < rows; row++) {
      const s0 = row * TILE_ROW;
      const s1 = Math.min(slope, (row + 1) * TILE_ROW);
      // Each row of tiles: one folded strip the length of the terrace,
      // proud at its lower edge and tucked under the next row's lip.
      const face = unit(cross([1, 0, 0], sub(mul(s, s1 - s0), mul(n, TILE_LIP))));
      const facing = dot(face, n) >= 0 ? face : mul(face, -1);
      polygon(m, [p(xs[0], s0, TILE_LIP), p(xs[1], s0, TILE_LIP), p(xs[1], s1, 0), p(xs[0], s1, 0)], facing,
        [[xs[0], s0 + 0.0008], [xs[1], s0 + 0.0008], [xs[1], s1 - 0.0008], [xs[0], s1 - 0.0008]],
        tar(KIT_MINERAL_CODE.tiles), [1, 1, 0.78, 0.78]);
      polygon(m, [p(xs[0], s0, 0), p(xs[1], s0, 0), p(xs[1], s0, TILE_LIP), p(xs[0], s0, TILE_LIP)], unit(sub(mul(s, -1), mul(n, 0.2))),
        [[xs[0], s0], [xs[1], s0], [xs[1], s0 + 0.01], [xs[0], s0 + 0.01]], tar(KIT_MINERAL_CODE.tar, 0.9), row === 0 ? [1, 1, 1, 1] : [0.7, 0.7, 0.9, 0.9]);
    }
  }
  // Replaced tiles, blacker and newer, above each repair.
  houses.forEach((house) => {
    if (!house.repair) return;
    const next = stream(plan.id, house.index, "tiles");
    const { p, n, s } = slopes[0]!;
    const centre = house.start + house.repair.u;
    const count = 3 + Math.floor(next() * 3);
    const taken = new Set<string>();
    for (let k = 0; k < count; k++) {
      const row = 1 + Math.floor(next() * (rows - 4));
      const stagger = (row % 2) * (TILE_WIDTH / 2);
      const column = Math.floor((centre + (next() - 0.5) * 2.2 + stagger) / TILE_WIDTH);
      const key = `${row}:${column}`;
      if (taken.has(key)) continue;
      taken.add(key);
      const a = column * TILE_WIDTH - stagger + 0.004;
      const b = (column + 1) * TILE_WIDTH - stagger - 0.004;
      if (a < xs[0] + 0.1 || b > xs[1] - 0.1) continue;
      const s0 = row * TILE_ROW + 0.004;
      const s1 = (row + 1) * TILE_ROW;
      const lift = 0.005;
      const t0 = TILE_LIP + lift;
      const t1 = lift * 0.4;
      const tint = 0.6 + next() * 0.06;
      polygon(m, [p(a, s0, t0), p(b, s0, t0), p(b, s1, t1), p(a, s1, t1)], n,
        [[a, s0], [b, s0], [b, s1], [a, s1]], tar(KIT_MINERAL_CODE.tar, tint), [1, 1, 0.8, 0.8]);
      polygon(m, [p(a, s0, TILE_LIP), p(b, s0, TILE_LIP), p(b, s0, t0), p(a, s0, t0)], mul(s, -1),
        [[a, s0], [b, s0], [b, s0], [a, s0]], tar(KIT_MINERAL_CODE.tar, tint * 0.9));
    }
  });
  // The ridge capping.
  const capFoot = slope - 0.16;
  const apex = (x: number): V => [x, ridge + 0.055, 0];
  for (const { n, s, p } of slopes) {
    polygon(m, [p(xs[0] - 0.01, capFoot, TILE_LIP + 0.012), p(xs[1] + 0.01, capFoot, TILE_LIP + 0.012), apex(xs[1] + 0.01), apex(xs[0] - 0.01)], n,
      [[xs[0], 0], [xs[1], 0], [xs[1], 0.17], [xs[0], 0.17]], tar(KIT_MINERAL_CODE.tar, 0.95));
    polygon(m, [p(xs[0] - 0.01, capFoot, 0), p(xs[1] + 0.01, capFoot, 0), p(xs[1] + 0.01, capFoot, TILE_LIP + 0.012), p(xs[0] - 0.01, capFoot, TILE_LIP + 0.012)], mul(s, -1),
      [[xs[0], 0], [xs[1], 0], [xs[1], 0.03], [xs[0], 0.03]], tar(KIT_MINERAL_CODE.tar, 0.8), [0.7, 0.7, 0.9, 0.9]);
  }
  for (const [x, sign] of [[xs[0] - 0.01, -1], [xs[1] + 0.01, 1]] as const) {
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
    const gx: [number, number] = [xs[0] + 0.02, xs[1] - 0.02];
    const gb = soffit - 0.03;
    const gt = edgeY - 0.02;
    polygon(c, [[gx[0], gb + 0.02, g1], [gx[1], gb + 0.02, g1], [gx[1], gt, g1], [gx[0], gt, g1]], zn, [[0, 0], [1, 0], [1, 1], [0, 1]], gutter);
    polygon(c, [[gx[0], gb, g0], [gx[1], gb, g0], [gx[1], gb, side * (half + EAVES_OVERHANG + 0.11)], [gx[0], gb, side * (half + EAVES_OVERHANG + 0.11)]], [0, -1, 0],
      [[0, 0], [1, 0], [1, 1], [0, 1]], coat(mul(GUTTER, 0.8), 0.4));
    polygon(c, [[gx[0], gb, side * (half + EAVES_OVERHANG + 0.11)], [gx[1], gb, side * (half + EAVES_OVERHANG + 0.11)], [gx[1], gb + 0.02, g1], [gx[0], gb + 0.02, g1]],
      unit([0, -1, side]), [[0, 0], [1, 0], [1, 1], [0, 1]], gutter);
    polygon(c, [[gx[0], gt, g1], [gx[1], gt, g1], [gx[1], gt, side * (half + EAVES_OVERHANG + 0.115)], [gx[0], gt, side * (half + EAVES_OVERHANG + 0.115)]], UP,
      [[0, 0], [1, 0], [1, 1], [0, 1]], gutter);
    polygon(c, [[gx[0], gt - 0.004, side * (half + EAVES_OVERHANG + 0.115)], [gx[1], gt - 0.004, side * (half + EAVES_OVERHANG + 0.115)], [gx[1], gt - 0.004, g0], [gx[0], gt - 0.004, g0]], UP,
      [[0, 0], [1, 0], [1, 1], [0, 1]], coat(CAP_INSIDE, 0.2));
    for (const [x, sx] of [[gx[0], -1], [gx[1], 1]] as const) {
      polygon(c, [[x, gb, g0], [x, gb, g1], [x, gt, g1], [x, gt, g0]], [sx, 0, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], gutter);
    }
  }
  // Verges: a plain tar-coloured board along each gable's roof edge, and the
  // overhang's underside.
  for (const [gx, sign] of [[-length / 2, -1], [length / 2, 1]] as const) {
    const outer = gx + sign * (GABLE_OVERHANG + 0.03);
    const inner = gx + sign * GABLE_OVERHANG;
    for (const { n, s, p } of slopes) {
      const verge = tar(KIT_MINERAL_CODE.tar, 0.92);
      const low = -0.25;
      const high = TILE_LIP + 0.035;
      const uvs: UV[] = [[0, 0], [slope, 0], [slope, 0.3], [0, 0.3]];
      polygon(m, [p(outer, 0, low), p(outer, slope, low), p(outer, slope, high), p(outer, 0, high)], [sign, 0, 0], uvs, verge);
      polygon(m, [p(inner, 0, low), p(inner, slope, low), p(inner, slope, 0), p(inner, 0, 0)], [-sign, 0, 0], uvs, verge, [0.7, 0.7, 0.7, 0.7]);
      polygon(m, [p(inner, 0, high), p(inner, slope, high), p(outer, slope, high), p(outer, 0, high)], n, uvs, verge);
      polygon(m, [p(inner, 0, low), p(inner, slope, low), p(outer, slope, low), p(outer, 0, low)], mul(n, -1), uvs, verge, [0.8, 0.8, 0.8, 0.8]);
      polygon(m, [p(inner, 0, low), p(outer, 0, low), p(outer, 0, high), p(inner, 0, high)], mul(s, -1), uvs, verge);
      polygon(c, [p(gx, 0, low), p(gx, slope, low), p(inner, slope, low), p(inner, 0, low)], mul(n, -1),
        [[0, 0], [1, 0], [1, 1], [0, 1]], coat(mul(SOFFIT, 0.65), 0.25));
    }
  }
  // Gable walls: stucco with the tar band, its top under the verges, and
  // about half with one small nine-pane window high in the gable.
  const ctx: RowContext = { meshes, soffit };
  const shade = wallShade(soffit);
  const gableTop = soffit + half * TAN;
  ([0, 1] as const).forEach((end) => {
    const house = houses[end === 0 ? 0 : houses.length - 1]!;
    const f: Frame = end === 0
      ? { o: [-length / 2, 0, -half], t: [0, 0, 1], n: [-1, 0, 0] }
      : { o: [length / 2, 0, half], t: [0, 0, -1], n: [1, 0, 0] };
    const attr = mineral(KIT_MINERAL_CODE.stucco, house.color, house.seed);
    grid(m, f, depth, soffit, [], [0.4, soffit - 0.6], attr, shade);
    const window = plan.gableWindows[end]
      ? { u0: half - 0.3, u1: half + 0.3, v0: soffit + 0.35, v1: soffit + 0.35 + 0.9 }
      : null;
    const edge = (v: number) => (v - soffit) / TAN;
    const bands = [soffit, ...(window ? [window.v0, window.v1] : []), gableTop];
    const g = (u: number, v: number) => at(f, u, v, 0);
    const vert = (u: number, v: number, alpha: number) => vertex(m, g(u, v), f.n, [u, v], attr, alpha);
    const rim = 0.86;
    for (let b = 0; b + 1 < bands.length; b++) {
      const va = bands[b]!;
      const vb = bands[b + 1]!;
      const la = edge(va);
      const lb = edge(vb);
      const ra = depth - la;
      const rb = depth - lb;
      const aoA = b === 0 ? shade(0, va) : rim;
      const spans: Array<[number, number, number, number]> =
        window && va >= window.v0 - 1e-6 && vb <= window.v1 + 1e-6
          ? [[la, window.u0, lb, window.u0], [window.u1, ra, window.u1, rb]]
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
    if (window) addWindow(ctx, f, window, house.color, house.seed, stream(plan.id, "gable-room", end)(), { lit: chooseLitWindows(`${plan.id}:gable:${end}`)(), pool: false });
  });
  // Vent stacks on each shared wall, through the ridge, with louvred caps.
  houses.slice(0, -1).forEach((house, j) => {
    const x = house.wall[1];
    const owner = houses[plan.stacks[j]!]!;
    const w = VENT_STACK.width / 2;
    const foot = ridge - w * TAN - 0.06;
    const top = ridge + VENT_STACK.above;
    const f: Frame = { o: [x, 0, 0], t: [1, 0, 0], n: [0, 0, 1] };
    // Its stucco's UVs start 1 m in, clear of the joint drawn at u 0.
    const faces: Frame = { o: [x - 1, 0, -1], t: [1, 0, 0], n: [0, 0, 1] };
    box(m, faces, [1 - w, 1 + w], [foot, top], [1 - w, 1 + w], mineral(KIT_MINERAL_CODE.stucco, owner.color, owner.seed), "lrfb");
    const capInside = coat(CAP_INSIDE, 0.2);
    box(c, f, [-w + 0.03, w - 0.03], [top, top + 0.17], [-w + 0.03, w - 0.03], capInside, "lrfb");
    box(c, f, [-w + 0.02, w - 0.02], [top - 0.01, top + 0.005], [-w + 0.02, w - 0.02], coat(CAP, 0.45), "udlrfb");
    const metal = coat(CAP, 0.45);
    for (let k = 0; k < 3; k++) {
      const v = top + 0.03 + k * 0.045;
      for (const [t, nn] of [[[1, 0, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, -1]], [[0, 0, -1], [1, 0, 0]], [[0, 0, 1], [-1, 0, 0]]] as Array<[V, V]>) {
        const fo: Frame = { o: [x, 0, 0], t, n: nn };
        polygon(c, [at(fo, -w + 0.02, v + 0.03, w - 0.03), at(fo, w - 0.02, v + 0.03, w - 0.03), at(fo, w - 0.02, v, w + 0.0), at(fo, -w + 0.02, v, w + 0.0)],
          unit(add(nn, [0, 1.2, 0])), [[0, 0], [1, 0], [1, 1], [0, 1]], metal);
      }
    }
    box(c, f, [-w - 0.06, w + 0.06], [top + 0.17, top + 0.21], [-w - 0.06, w + 0.06], metal, "udlrfb");
  });
  // The shadow stand-in: the walls, both roof slopes, and the stacks. Its
  // front wall stands back in line with the front doors, which are set
  // into the wall that deep, so it never shades a door from the sun.
  const quad = (corners: V[], normal: V) => shadowFace(standIn, corners, normal);
  const L = length / 2;
  const doors = half - STEP.depth;
  // An arch house's walls stand round its passage, which lets the sun in.
  const passage = houses.find((house) => house.passage)?.wall;
  for (const [z, normal] of [[doors, [0, 0, 1]], [-half, [0, 0, -1]]] as Array<[number, V]>) {
    if (!passage) {
      quad([[-L, 0, z], [L, 0, z], [L, soffit, z], [-L, soffit, z]], normal);
      continue;
    }
    const [a, b] = passage;
    quad([[-L, 0, z], [a, 0, z], [a, soffit, z], [-L, soffit, z]], normal);
    quad([[b, 0, z], [L, 0, z], [L, soffit, z], [b, soffit, z]], normal);
    quad([[a, KIT_PASSAGE.height, z], [b, KIT_PASSAGE.height, z], [b, soffit, z], [a, soffit, z]], normal);
  }
  for (const sign of [-1, 1]) {
    quad([[sign * L, 0, -half], [sign * L, 0, half], [sign * L, soffit, half], [sign * L, gableTop, 0], [sign * L, soffit, -half]], [sign, 0, 0]);
  }
  for (const { n, p } of slopes) {
    quad([p(xs[0], 0, 0), p(xs[1], 0, 0), p(xs[1], slope, 0), p(xs[0], slope, 0)], n);
  }
  houses.slice(0, -1).forEach((house) => {
    const x = house.wall[1];
    const w = VENT_STACK.width / 2;
    const y0 = ridge - 0.3;
    const y1 = ridge + VENT_STACK.above + 0.2;
    quad([[x - w, y0, w], [x + w, y0, w], [x + w, y1, w], [x - w, y1, w]], [0, 0, 1]);
    quad([[x - w, y0, -w], [x + w, y0, -w], [x + w, y1, -w], [x - w, y1, -w]], [0, 0, -1]);
    quad([[x + w, y0, -w], [x + w, y0, w], [x + w, y1, w], [x + w, y1, -w]], [1, 0, 0]);
    quad([[x - w, y0, -w], [x - w, y0, w], [x - w, y1, w], [x - w, y1, -w]], [-1, 0, 0]);
    quad([[x - w, y1, -w], [x + w, y1, -w], [x + w, y1, w], [x - w, y1, w]], [0, 1, 0]);
  });
}


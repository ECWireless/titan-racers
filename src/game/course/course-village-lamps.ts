// Longeron Crossing's lamps at dusk, in meters: which of the
// village's fixtures are lit, its lanterns' glass, the lit windows' share,
// and how bright each glows and lights what is under it. Plain data and
// arithmetic: the kit's geometry marks what glows (course-building-kit-*.ts),
// its materials draw the glow (course-building-kit-materials.ts), and the
// light pools lie where the light falls (course-light-pools.ts).
//
// Nothing glows by day: every glow and pool scales with the habitat's
// `lampsOn`, 0 by day. Lamps are about ten times a real lamp's light, as
// the river road's path lamps are (course-river-road-lamps.ts), since the
// habitat's dusk is far brighter than a real night and a real lamp's pool
// would not show in it.
import { WARM_WHITE } from "../enclosure/island-three";

type V = [number, number, number];

/** What gives a light: a lantern, an enamel shade over a bulb, the hall's opal pendants, or a lit window. */
export type KitLightKind = "lantern" | "shade" | "pendant" | "window";

/**
 * One light the kit stands, in its mesh's space until placed: its glowing
 * part's middle (`at`); the way out from the wall it hangs on or the window
 * faces (`out`, none for one standing free); a point on that wall's face
 * (`wall`), for the scallop it lights there; for a window, its pane's width
 * and height; and whether it lights a pool on the ground before it.
 */
export type KitLight = {
  kind: KitLightKind;
  at: V;
  out?: V;
  wall?: V;
  size?: [number, number];
  pool: boolean;
};

/**
 * The smith's lantern on its four mountings (Codex's models), in
 * each mesh's own centered space: the mesh's middle from its fixing
 * (`offset`, its arm or crook toward +z), and the four panes the game draws
 * in its frame, each `y` tall, the ±z panes at `z` across ±`x` and the ±x
 * panes at ±`x` across `z`.
 */
export const VILLAGE_LANTERNS = {
  "lantern-wall": { offset: [0, 0.31, 0.3], y: [-0.148, 0.112], z: [0.121, 0.279], x: 0.079 },
  "lantern-post": { offset: [0, 1.67, 0.2], y: [1.162, 1.422], z: [0.171, 0.329], x: 0.079 },
  "lantern-standard": { offset: [0, 0.425, 0.12], y: [-0.013, 0.247], z: [0.021, 0.179], x: 0.079 },
  "lantern-hung": { offset: [0, -0.4, 0], y: [-0.348, -0.088], z: [-0.079, 0.079], x: 0.079 },
} as const satisfies Record<string, { offset: V; y: [number, number]; z: [number, number]; x: number }>;
export type VillageLanternModel = keyof typeof VILLAGE_LANTERNS;
/** The glass the game adds to a lantern's mesh: four panes of two triangles. */
export const VILLAGE_LANTERN_GLASS_TRIANGLES = 8;
export const isVillageLantern = (model: string | undefined): model is VillageLanternModel =>
  model !== undefined && model in VILLAGE_LANTERNS;

/** A lantern's glass by day: pale and a little milky, linear, and its gloss. */
export const VILLAGE_LANTERN_GLASS = { color: [0.6, 0.61, 0.57] as V, gloss: 0.82 };

/**
 * The fixtures lit at dusk, by their object's ID and the piece of it: a
 * house row's houses by number, a cottage's or a workshop's front, a
 * workshop's back lamps by bay, the hall's pendants. Any other stays dark,
 * so no lamp lights a branch the race does not take
 * (the lamp plan's table of existing fixtures). The lanterns are all lit.
 */
const LIT: Record<string, readonly string[]> = {
  "end-house": ["house 2"],
  "lane-houses-north": ["house 0", "house 2"],
  "lane-houses-south": ["house 0", "house 4"],
  "square-houses-west": ["house 1", "house 2"],
  "weave-houses-north": ["house 1", "house 3"],
  "yards-houses-east": ["house 2"],
  "house-shell": ["front"],
  "workshop-a-east-block": ["front"],
  "workshop-a-west-block": ["front", "back 8"],
  "workshop-b-block": ["front", "back 0", "back 6"],
  "hall-lamp-1": ["pendant"],
  "hall-lamp-2": ["pendant"],
  "hall-lamp-3": ["pendant"],
  "hall-lamp-4": ["pendant"],
  "hall-lamp-5": ["pendant"],
};
export const isKitLampLit = (id: string, piece: string) => LIT[id]?.includes(piece) ?? false;

/**
 * The lit ground-floor windows that light no pool before them, though
 * their panes may glow: those over a branch the race does not take. By
 * object ID, its face, and a house row's house (any, if not given).
 */
const NO_WINDOW_POOL: ReadonlyArray<{ id: string; face: "front" | "back"; house?: number }> = [
  { id: "row-cottage-1", face: "front" },
  { id: "row-cottage-2", face: "front" },
  { id: "row-cottage-3", face: "front" },
  { id: "row-cottage-4", face: "front" },
  { id: "square-houses-west", face: "front", house: 0 },
  { id: "square-houses-west", face: "front", house: 4 },
  { id: "workshop-a-east-block", face: "back" },
];
export const keepsKitWindowPool = (id: string, face: "front" | "back", house?: number) =>
  !NO_WINDOW_POOL.some((rule) => rule.id === id && rule.face === face && (rule.house === undefined || rule.house === house));

/** A window this low (its sill under it) is on the ground floor, and may light a pool. */
export const KIT_GROUND_FLOOR_SILL = 1.5;

/**
 * Each house's share of lit windows at dusk, from its draw (0–1): a third
 * to a half, varying by house.
 */
export const kitLitShare = (draw: number) => 0.33 + 0.17 * draw;

/**
 * How bright each kind of light is, in candela (about ten times a real
 * one's), how far it reaches before its pool has faded out (its window,
 * as the engine's own falloff), and where its light leaves it: the cosine
 * of the angle from straight down (a window: from straight out) at which
 * its light starts, and where it is whole. A shade lets light out only
 * below its rim; a lantern under its cap; a pendant's opal bowl mostly
 * down; a window only outward.
 */
export const VILLAGE_LAMP = {
  lantern: { candela: 2000, reach: 7, cone: [-0.45, -0.15] },
  shade: { candela: 2200, reach: 6.5, cone: [0.25, 0.45] },
  pendant: { candela: 1400, reach: 4.5, cone: [0.0, 0.35] },
  window: { candela: 320, reach: 3.2, cone: [0.0, 0.4] },
} as const satisfies Record<KitLightKind, { candela: number; reach: number; cone: readonly [number, number] }>;

/**
 * A wall takes about this share of the dusk's fill light a floor does (it
 * sees half the sky), so a lamp's light on it shows the more.
 */
export const KIT_WALL_FILL_SHARE = 0.6;

/** The glass's and a lit room's light, linear, their brightest channel 1: 2,700 K. */
const VILLAGE_LANTERN_WARM: V = [1, 0.4, 0.095];
const VILLAGE_ROOM_WARM: V = [1, 0.52, 0.2];
/** A lantern's glass shown on screen this bright at its brightest channel, as the river road's are; a lit room's back wall this. */
const VILLAGE_GLOW_SHOWN = { glass: 1.25, room: 0.9 };

type Linear = { r: number; g: number; b: number };

/**
 * The village's lamps at the habitat's hour: the glow of glass marked
 * fully lit (`glass`) and of a lit room (`room`), linear emission before
 * the picture's exposure (`exposure`, the race's own times its
 * adaptation) and the village's eye gain (`eyeGain`); and the pools'
 * scale (`pool`), a candela's light at 1 m over the fill light (`fill`,
 * the habitat's on its floors), `lux` the habitat's lux in the engine's
 * units.
 */
export function getVillageLampLevels({
  exposure,
  eyeGain,
  fill,
  lampsOn,
  lux,
}: {
  exposure: number;
  eyeGain: number;
  fill: Linear;
  lampsOn: number;
  lux: number;
}) {
  const on = Math.min(1, Math.max(0, lampsOn));
  const shown = (bright: number) => (bright * on) / (exposure * eyeGain);
  const glass = shown(VILLAGE_GLOW_SHOWN.glass);
  const room = shown(VILLAGE_GLOW_SHOWN.room);
  const fills = [fill.r, fill.g, fill.b];
  return {
    glass: VILLAGE_LANTERN_WARM.map((c) => c * glass) as V,
    room: VILLAGE_ROOM_WARM.map((c) => c * room) as V,
    pool: WARM_WHITE.map((c, k) => (fills[k]! > 0 ? (c * lux * on) / fills[k]! : 0)) as V,
  };
}

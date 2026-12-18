import type { ImpactMaterial } from "../audio/race-audio-mapping";

/** A loose thing's build: what it weighs and how it meets what it touches. */
export type CourseLooseType = {
  /** Sliding friction, combined with the surface's as Bullet does. */
  friction: number;
  /** The whole body's mass, kg, parts and all. */
  mass: number;
  /** How much of a hit's closing speed it bounces back with. */
  restitution: number;
  /**
   * Rolling resistance, m: how far ahead of a round thing's contact the
   * ground's push acts, so a ball or a pot on its side rolls to a stop.
   */
  rollingFriction: number;
};

type CourseLooseTypeReference = { id: string; version: number };

const solid = (mass: number, friction: number, restitution: number) => ({
  friction,
  mass,
  restitution,
  rollingFriction: 0,
});

// True weights: a light thing flies because it is light, never because it
// was lightened. A published type version never changes; new values are a
// new version.
const COURSE_LOOSE_TYPES = {
  // Footwear, 28 cm long, each kind a left and a right foot of the same
  // build (the right drawn as the left's mirror image, course-moving-models.ts).
  // A grown-up's canvas sneaker, rubber-soled.
  "loose.shoe": { 1: solid(0.35, 0.7, 0.2) },
  "loose.shoe-right": { 1: solid(0.35, 0.7, 0.2) },
  // A rubber garden boot, 30 cm tall.
  "loose.boot": { 1: solid(0.8, 0.7, 0.15) },
  "loose.boot-right": { 1: solid(0.8, 0.7, 0.15) },
  // A clog: a carved alder sole under a leather upper, 0.45 kg. Its wood
  // slides more readily than rubber and knocks back a little.
  "loose.clog": { 1: solid(0.45, 0.5, 0.25) },
  "loose.clog-right": { 1: solid(0.45, 0.5, 0.25) },
  // A leather walking boot to the ankle, lug-soled: a little heavier than
  // the sneaker, 0.55 kg.
  "loose.walking-boot": { 1: solid(0.55, 0.7, 0.15) },
  "loose.walking-boot-right": { 1: solid(0.55, 0.7, 0.15) },
  // A size-5 soccer ball, 22 cm across, pumped up: it bounces, and grass slows
  // its roll over a few meters.
  "loose.ball": {
    1: { friction: 0.6, mass: 0.4, restitution: 0.6, rollingFriction: 0.03 },
  },
  // A fiber-filled sofa back cushion.
  "loose.cushion": { 1: solid(0.7, 0.8, 0.05) },
  // An old single cotton-and-foam mattress stood on its long edge, light enough that a kart at speed tips it.
  "loose.mattress": { 1: solid(7, 0.7, 0.02) },
  // A small thin-walled clay seed pot, 26 cm across, upturned: light for
  // fired clay, its wall only a few millimeters thick.
  "loose.nursery-pot": { 1: solid(0.2, 0.5, 0.3) },
  // Empty terracotta pots, by rim: 28–30 cm, 32–34 cm, and 36 cm. A pot's
  // wall thickens with its size, so its weight grows nearly as its volume.
  "loose.clay-pot-small": {
    1: { friction: 0.6, mass: 2.5, restitution: 0.1, rollingFriction: 0.003 },
  },
  "loose.clay-pot-medium": {
    1: { friction: 0.6, mass: 3.5, restitution: 0.1, rollingFriction: 0.003 },
  },
  "loose.clay-pot-wide": {
    1: { friction: 0.6, mass: 5, restitution: 0.1, rollingFriction: 0.003 },
  },
  // A small empty galvanized watering can, 32 cm across and about five
  // liters, of thin sheet steel: light.
  "loose.watering-can": {
    1: { friction: 0.5, mass: 0.5, restitution: 0.2, rollingFriction: 0.003 },
  },
  // A child's wooden pull wagon. It skids when shoved: its wheels do not turn.
  "loose.toy-wagon": { 1: solid(4, 0.5, 0.1) },
  // A plywood toy box, 60 cm long, half full of toys.
  "loose.toy-box": { 1: solid(8, 0.5, 0.05) },
  // A beech kitchen chair, its seat 40 cm up.
  "loose.chair": { 1: solid(4.5, 0.4, 0.1) },
  // Glazed stoneware on a wooden table: a mug, a cereal bowl, a pint jug,
  // a teapot with its lid, and stacks of two or three 26 cm dinner plates
  // at 0.4 kg each.
  "loose.cup": { 1: solid(0.3, 0.4, 0.1) },
  "loose.bowl": { 1: solid(0.4, 0.4, 0.1) },
  "loose.jug": { 1: solid(1.2, 0.4, 0.1) },
  "loose.teapot": { 1: solid(0.9, 0.4, 0.1) },
  "loose.plates-2": { 1: solid(0.8, 0.4, 0.1) },
  "loose.plates-3": { 1: solid(1.2, 0.4, 0.1) },
  // An empty galvanized steel watering can, 20 cm across and 24 cm tall
  // (about 7.5 liters), of 0.55 mm sheet with a rolled rim, a long spout, and
  // a rose: 1.3 kg.
  "loose.galvanized-watering-can": {
    1: { friction: 0.4, mass: 1.3, restitution: 0.15, rollingFriction: 0.003 },
  },
  // An empty 20-liter steel jerrycan, 43 cm tall: 0.55 m² of 0.9 mm pressed
  // steel sheet, with its handles and cap, about 4 kg. Painted steel slides
  // on concrete, and its welded box rings rather than bounces.
  "loose.steel-jerrycan": { 1: solid(4, 0.4, 0.2) },
  // An empty slatted apple crate, 60 × 40 × 30 cm, of 12 mm pine boards: six
  // slats, two ends and their rails, a floor, and four corner posts, about
  // 9.9 liters of wood at 420 kg/m³, or 4.2 kg.
  "loose.apple-crate": { 1: solid(4.2, 0.5, 0.1) },
  // A yard broom: a 1.2 m timber handle (0.45 kg) in a 32 cm timber head
  // (0.5 kg) of stiff plastic bristles (0.15 kg). It leans on a wall by the
  // friction of its bristles on the floor.
  "loose.yard-broom": { 1: solid(1.1, 0.5, 0.1) },
  // A skittle: a pin of turned beech, 30 cm tall, 10 cm across its belly and
  // narrow at its neck: 1.1 liters at about 720 kg/m³, or 0.75 kg. It knocks
  // rather than bounces.
  "loose.skittle": { 1: solid(0.75, 0.5, 0.3) },
  // A skittle ball of turned hardwood, 12 cm across: 0.9 liters at about
  // 830 kg/m³, or 0.75 kg. Hard and true, it rolls a good way on mown grass.
  "loose.skittle-ball": {
    1: { friction: 0.5, mass: 0.75, restitution: 0.4, rollingFriction: 0.003 },
  },
} satisfies Record<string, Record<number, CourseLooseType>>;

/** What a loose thing sounds of, and how many like pieces it is stacked from. */
export type CourseLooseSound = { material: ImpactMaterial; pieces: number };

const sound = (material: ImpactMaterial, pieces = 1): CourseLooseSound => ({
  material,
  pieces,
});

// How each type sounds, whatever its version.
const COURSE_LOOSE_SOUNDS: Record<keyof typeof COURSE_LOOSE_TYPES, CourseLooseSound> = {
  "loose.shoe": sound("soft"),
  "loose.shoe-right": sound("soft"),
  "loose.boot": sound("soft"),
  "loose.boot-right": sound("soft"),
  // A clog's wooden sole knocks.
  "loose.clog": sound("wood"),
  "loose.clog-right": sound("wood"),
  "loose.walking-boot": sound("soft"),
  "loose.walking-boot-right": sound("soft"),
  "loose.ball": sound("soft"),
  "loose.cushion": sound("soft"),
  "loose.mattress": sound("soft"),
  // A thin clay wall gives a light knock.
  "loose.nursery-pot": sound("ceramic"),
  "loose.clay-pot-small": sound("ceramic"),
  "loose.clay-pot-medium": sound("ceramic"),
  "loose.clay-pot-wide": sound("ceramic"),
  // Thin galvanized sheet rings as metal.
  "loose.watering-can": sound("metal"),
  "loose.toy-wagon": sound("wood"),
  "loose.toy-box": sound("wood"),
  "loose.chair": sound("wood"),
  "loose.cup": sound("ceramic"),
  "loose.bowl": sound("ceramic"),
  "loose.jug": sound("ceramic"),
  "loose.teapot": sound("ceramic"),
  "loose.plates-2": sound("ceramic", 2),
  "loose.plates-3": sound("ceramic", 3),
  "loose.galvanized-watering-can": sound("metal"),
  "loose.steel-jerrycan": sound("metal"),
  "loose.apple-crate": sound("wood"),
  "loose.yard-broom": sound("wood"),
  "loose.skittle": sound("wood"),
  "loose.skittle-ball": sound("wood"),
};

export const COURSE_LOOSE_TYPE_IDS = Object.keys(COURSE_LOOSE_TYPES);

export function getCourseLooseSound(id: string): CourseLooseSound | null {
  return Object.hasOwn(COURSE_LOOSE_SOUNDS, id)
    ? COURSE_LOOSE_SOUNDS[id as keyof typeof COURSE_LOOSE_SOUNDS]
    : null;
}

export function getCourseLooseType({
  id,
  version,
}: CourseLooseTypeReference): CourseLooseType | null {
  const versions: Record<number, CourseLooseType> | undefined = Object.hasOwn(
    COURSE_LOOSE_TYPES,
    id,
  )
    ? COURSE_LOOSE_TYPES[id as keyof typeof COURSE_LOOSE_TYPES]
    : undefined;
  return versions && Object.hasOwn(versions, version) ? versions[version] : null;
}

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
const COURSE_LOOSE_TYPES: Readonly<
  Record<string, Readonly<Record<number, CourseLooseType>>>
> = {
  // A grown-up's leather shoe, 28 cm long, rubber-soled.
  "loose.shoe": { 1: solid(0.35, 0.7, 0.2) },
  // A rubber garden boot, 30 cm tall.
  "loose.boot": { 1: solid(0.8, 0.7, 0.15) },
  // A size-5 soccer ball, 22 cm across, pumped up: it bounces, and grass slows
  // its roll over a few meters.
  "loose.ball": {
    1: { friction: 0.6, mass: 0.4, restitution: 0.6, rollingFriction: 0.03 },
  },
  // A fiber-filled sofa back cushion.
  "loose.cushion": { 1: solid(0.7, 0.8, 0.05) },
  // An empty black plastic nursery pot, 26 cm across, upturned.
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
  // An empty plastic 9-liter watering can.
  "loose.watering-can": {
    1: { friction: 0.5, mass: 0.5, restitution: 0.2, rollingFriction: 0.003 },
  },
  // A child's steel pull wagon with its wheels off, sliding on its bed.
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
};

export function getCourseLooseType({
  id,
  version,
}: CourseLooseTypeReference): CourseLooseType | null {
  const versions = Object.hasOwn(COURSE_LOOSE_TYPES, id)
    ? COURSE_LOOSE_TYPES[id]
    : undefined;
  return versions && Object.hasOwn(versions, version) ? versions[version] : null;
}

/**
 * Longeron Crossing's layout: the village's lap, built beat by beat from the
 * agreed layout (dressed from the kit and modelled objects through the
 * square, plain boxes beyond), so a change to the layout is a change here
 * and a rebuild (`pnpm course:longeron-crossing`), never a hand edit of the
 * seed.
 *
 * Frame, in metres: +x sunward, toward the falls ("east" below); +z across
 * the valley toward its centre line ("south"); y up. Karts are 1:10, 38–46 cm
 * wide and 12–17 m/s flat out, so the lap is sized by seconds of driving,
 * not by the kart's body. Every place is laid out for the people who use
 * it, and the race is found through it.
 *
 * The lap, anticlockwise from above: Market Lane west along the north, the
 * back lane, along the Long Table in the market hall, round the lime in the
 * square, up onto the workshop roofs and east along them toward the falls,
 * off the second roof and down onto the green, up the kids' ramp and in at
 * a cottage's front window, through the house and out of its back doors,
 * north through the neighbors' back yards, and home west along Market Lane.
 */
import { ORCHARD_LANE_WIDTH } from "../enclosure/habitat-land";
import { COURSE_CLEARING_GATE_DOOR, getCourseClearingGateLeaves } from "./course-clearing";
import { getCottageLayout, KIT_OPEN_COTTAGE, type CottageKind } from "./course-building-kit-cottage";
import { KIT_PASSAGE } from "./course-building-kit-passage";
import { COURSE_PARK_SIZES } from "./course-document";
import { hashString, random } from "./course-math";
import { COURSE_MODELS, type CourseModel, type SolidCourseModel } from "./course-models";

type Vector = { x: number; y: number; z: number };

type Finish =
  | "asphalt"
  | "brick"
  | "clayTile"
  | "concrete"
  | "earth"
  | "fence"
  | "flagstone"
  | "glass"
  | "hedge"
  | "kerb"
  | "lawn"
  | "line"
  | "mulch"
  | "obstacleBlock"
  | "paint"
  | "plaster"
  | "sand"
  | "steel"
  | "timber"
  | "verge";

type Role = "drivable-surface" | "solid-obstacle";

type BuildingKit =
  | "arch-house"
  | "cottage"
  | "hall"
  | "house-row"
  | "lean-to"
  | "market-stall"
  | "open-cottage"
  | "turret"
  | "workshop"
  | "yard-wall";

/** A leaf's hinge edge and opening face, as seen from its front, and its type (course-door-types.ts). */
type Door = { hinge: "left" | "right"; opens: "front" | "back"; stop: number; type: { id: string; version: number } };

type BlockoutObject = {
  attachedTo?: string;
  availability: "standard";
  category: "surface" | "obstacle" | "feature" | "marker";
  collision: Record<string, unknown> | null;
  door?: Door;
  editable: boolean;
  id: string;
  indoors?: true;
  kit?: BuildingKit;
  label?: string;
  lamp?: "household";
  loose?: { id: string; version: number };
  model?: CourseModel;
  overhead?: true;
  park?: "apple-tree" | "ornamental-tree" | "shade-tree";
  part?: true;
  transform: { position: Vector; rotation: Vector };
  visual: { material: Finish; scale: Vector; shape: "box" | "cylinder" | "sphere" };
};

/** Market Lane's opening sprint, from the chalk line to the kink. */
const SPRINT = 20;
/** The back lane's width between its yard walls: six karts abreast. */
const LANE = 3;
/** The thinnest solid kart physics allows. */
const THIN = 0.1;

const round = (value: number) => Math.round(value * 1e6) / 1e6;
const vector = (x: number, y: number, z: number): Vector => ({
  x: round(x),
  y: round(y),
  z: round(z),
});
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const degrees = (angle: number) => (angle * 180) / Math.PI;
const ZERO = { x: 0, y: 0, z: 0 };

type Span = readonly [number, number];

type BoxOptions = {
  /** The loose thing this part moves with, as part of its body. */
  attachedTo?: string;
  category?: BlockoutObject["category"];
  /** Hung on a hinge, for a kart to push open. */
  door?: Door;
  /** How hard the solid drags on a kart that rubs along it (0.7 unless given). */
  friction?: number;
  /** Lit only by indoor light: a house's rooms, under their ceiling. */
  indoors?: boolean;
  /** The building of the Old Valley's kit drawn in the box's place. */
  kit?: BuildingKit;
  label?: string;
  /** A household lamp: the race hangs its opal lens and light beneath it. */
  lamp?: "household";
  /** Its loose type (course-loose-types.ts): a kart knocks it about. */
  loose?: string;
  /** The modelled object drawn in the box's place (course-models.ts). */
  model?: BlockoutObject["model"];
  overhead?: boolean;
  /** A part of a building or modelled object that draws it whole: not drawn itself, but solid or driven on. */
  part?: boolean;
  role?: Role | null;
  surface?: "lawn-grass" | "sand" | "short-grass" | "standard-course";
};

/** A loose type's first version. */
const looseType = (id: string) => ({ id: `loose.${id}`, version: 1 });

export function buildLongeronCrossingBlockout() {
  const objects: BlockoutObject[] = [];

  const collider = (
    role: Role,
    shape: Record<string, unknown>,
    surface: BoxOptions["surface"] = "standard-course",
    friction = 0.7,
  ) => ({
    friction,
    offset: { position: ZERO, rotation: ZERO },
    restitution: 0,
    role,
    surfaceMaterial: { id: `surface.${surface}`, version: 1 },
    ...shape,
  });

  /** A box by its centre and size, turned about its own centre. */
  function placed(
    id: string,
    finish: Finish,
    centre: Vector,
    size: Vector,
    rotation: Vector,
    { attachedTo, category, door, friction, indoors, kit, label, lamp, loose, model, overhead, part, role = "solid-obstacle", surface }: BoxOptions,
  ) {
    // A door's leaf is drawn thinner than a solid may be: the rest of its
    // collider lies behind it.
    const depth = door ? Math.max(size.z, THIN) : size.z;
    objects.push({
      ...(attachedTo ? { attachedTo } : {}),
      availability: "standard",
      category:
        category ??
        (role === "solid-obstacle"
          ? "obstacle"
          : role === "drivable-surface"
            ? "feature"
            : "marker"),
      collision: role
        ? collider(
            role,
            {
              halfExtents: vector(size.x / 2, size.y / 2, depth / 2),
              offset: { position: vector(0, 0, (size.z - depth) / 2), rotation: ZERO },
              shape: "box",
            },
            surface,
            friction,
          )
        : null,
      ...(door ? { door } : {}),
      editable: true,
      id,
      ...(indoors ? { indoors: true as const } : {}),
      ...(kit ? { kit } : {}),
      ...(label ? { label } : {}),
      ...(lamp ? { lamp } : {}),
      ...(loose ? { loose: looseType(loose) } : {}),
      ...(model ? { model } : {}),
      ...(overhead ? { overhead: true as const } : {}),
      ...(part ? { part: true as const } : {}),
      transform: {
        position: vector(centre.x, centre.y, centre.z),
        rotation: vector(rotation.x, rotation.y, rotation.z),
      },
      visual: {
        material: finish,
        scale: vector(size.x, size.y, size.z),
        shape: "box",
      },
    });
  }

  /** An upright box between its faces: x, then height, then z. */
  function box(
    id: string,
    finish: Finish,
    x: Span,
    y: Span,
    z: Span,
    options: BoxOptions = {},
  ) {
    placed(
      id,
      finish,
      { x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2, z: (z[0] + z[1]) / 2 },
      { x: x[1] - x[0], y: y[1] - y[0], z: z[1] - z[0] },
      ZERO,
      options,
    );
  }

  /** A square or round post standing on the ground. */
  function post(
    id: string,
    finish: Finish,
    at: { x: number; z: number },
    halfWidth: number,
    height: number,
    {
      label,
      loose,
      part,
      round: isRound = false,
    }: { label?: string; loose?: string; part?: boolean; round?: boolean } = {},
  ) {
    if (!isRound) {
      box(
        id,
        finish,
        [at.x - halfWidth, at.x + halfWidth],
        [0, height],
        [at.z - halfWidth, at.z + halfWidth],
        { label, loose, part },
      );
      return;
    }
    objects.push({
      availability: "standard",
      category: "obstacle",
      collision: collider("solid-obstacle", {
        axis: 1,
        height: round(height),
        radius: round(halfWidth),
        shape: "cylinder",
      }),
      editable: true,
      id,
      ...(label ? { label } : {}),
      ...(loose ? { loose: looseType(loose) } : {}),
      ...(part ? { part: true as const } : {}),
      transform: { position: vector(at.x, height / 2, at.z), rotation: ZERO },
      visual: {
        material: finish,
        scale: vector(halfWidth * 2, height, halfWidth * 2),
        shape: "cylinder",
      },
    });
  }

  /**
   * A driven slab whose top runs straight from one height to another along
   * x or z, `across` wide. The slab hangs below its top, so the top is
   * exactly the line given.
   */
  function slope(
    id: string,
    finish: Finish,
    along: "x" | "z",
    from: { at: number; y: number },
    to: { at: number; y: number },
    across: Span,
    options: BoxOptions = {},
  ) {
    const [low, high] = from.at < to.at ? [from, to] : [to, from];
    const run = high.at - low.at;
    const rise = high.y - low.y;
    const length = Math.hypot(run, rise);
    const pitch = Math.atan2(rise, run);
    const mid = {
      along: (low.at + high.at) / 2,
      across: (across[0] + across[1]) / 2,
      y: (low.y + high.y) / 2,
    };
    const width = across[1] - across[0];
    // The top's normal: straight up, tipped back down the slope.
    const normal = { along: -Math.sin(pitch), y: Math.cos(pitch) };
    const centreAlong = mid.along - (normal.along * THIN) / 2;
    const centreY = mid.y - (normal.y * THIN) / 2;
    if (along === "x") {
      placed(
        id,
        finish,
        { x: centreAlong, y: centreY, z: mid.across },
        { x: length, y: THIN, z: width },
        { x: 0, y: 0, z: degrees(pitch) },
        { role: "drivable-surface", ...options },
      );
    } else {
      placed(
        id,
        finish,
        { x: mid.across, y: centreY, z: centreAlong },
        { x: width, y: THIN, z: length },
        { x: -degrees(pitch), y: 0, z: 0 },
        { role: "drivable-surface", ...options },
      );
    }
  }

  function park(
    id: string,
    kind: NonNullable<BlockoutObject["park"]>,
    at: { x: number; z: number },
    yaw = 0,
  ) {
    const size = COURSE_PARK_SIZES[kind];
    objects.push({
      availability: "standard",
      category: "feature",
      collision: null,
      editable: true,
      id,
      park: kind,
      transform: {
        position: vector(at.x, size.y / 2, at.z),
        rotation: vector(0, yaw, 0),
      },
      visual: { material: "steel", scale: size, shape: "box" },
    });
  }

  /**
   * A bench: a seat on two legs, high enough to drive under (0.35 m of
   * headroom, legs 1.6 m apart). It runs along z from `from` at `across`,
   * or along x when told to. The modelled bench draws its seat and legs,
   * which are its solid parts.
   */
  const BENCH = { depth: 0.3, leg: 0.1, length: 1.8, seat: [0.35, 0.45] as Span };
  function bench(id: string, across: number, from: number, along: "x" | "z" = "z") {
    const depth: Span = [across - BENCH.depth / 2, across + BENCH.depth / 2];
    const part = (name: string, run: Span, y: Span, options: BoxOptions) =>
      along === "z"
        ? box(`${id}-${name}`, "timber", depth, y, run, { ...options, part: true })
        : box(`${id}-${name}`, "timber", run, y, depth, { ...options, part: true });
    const middle = from + BENCH.length / 2;
    const size = COURSE_MODELS.bench.size;
    placed(
      id,
      "kerb",
      along === "z" ? vector(across, size.y / 2, middle) : vector(middle, size.y / 2, across),
      size,
      // The model's length is its x.
      vector(0, along === "z" ? 90 : 0, 0),
      { label: "Bench", model: "bench", role: null },
    );
    part("seat", [from, from + BENCH.length], BENCH.seat, {
      label: "Bench seat, high enough to drive under",
      overhead: true,
    });
    [from, from + BENCH.length - BENCH.leg].forEach((start, leg) => {
      part(`leg-${leg + 1}`, [start, start + BENCH.leg], [0, BENCH.seat[0]], { label: "Bench leg" });
    });
  }

  /**
   * A chalk arrow the kids drew on the ground where the way is not plain,
   * pointing `heading` degrees about y (0 is +x, 90 is −z): a 1 m shaft
   * centred on `at`, and a head of two 0.4 m strokes running back from its
   * tip, 40° off the shaft, each named with its side of the arrow (−1 its
   * left, 1 its right). All are thin `line` boxes that collide with nothing,
   * lying on the ground or on a flagged coat `at.y` up. A stroke looks the
   * same turned end for end, so each box's turn is kept within a half turn.
   * With a `tilt`, it lies on a slope rising that many degrees toward +x,
   * `at.y` its face's height at `at`: each box is laid up the slope and
   * tipped with it.
   */
  function chalkArrow(
    id: string,
    at: { x: number; y?: number; z: number },
    heading: number,
    strokes: readonly (readonly [name: string, side: -1 | 1])[],
    label = "Chalk arrow",
    tilt?: number,
  ) {
    const halfTurn = (angle: number) => 90 - ((((90 - angle) % 180) + 180) % 180);
    const ahead = { x: Math.cos(radians(heading)), z: -Math.sin(radians(heading)) };
    const right = { x: -ahead.z, z: ahead.x };
    const y = (at.y ?? 0) + 0.002;
    // A box's middle, `dx` and `dz` off `at` in plan; on a slope, `dx` runs up it and the box stands off its face.
    const lay = (dx: number, dz: number): Vector => {
      if (tilt === undefined) return { x: at.x + dx, y, z: at.z + dz };
      const [cos, sin] = [Math.cos(radians(tilt)), Math.sin(radians(tilt))];
      return { x: at.x + dx * cos - 0.002 * sin, y: (at.y ?? 0) + dx * sin + 0.002 * cos, z: at.z + dz };
    };
    const turn = (yaw: number) => ({ x: 0, y: halfTurn(yaw), z: tilt ?? 0 });
    placed(id, "line", lay(0, 0), { x: 1, y: 0.004, z: 0.06 }, turn(heading), { label, role: null });
    for (const [name, side] of strokes) {
      const back = {
        x: -ahead.x * Math.cos(radians(40)) + side * right.x * Math.sin(radians(40)),
        z: -ahead.z * Math.cos(radians(40)) + side * right.z * Math.sin(radians(40)),
      };
      placed(
        `${id}-${name}`,
        "line",
        lay(0.5 * ahead.x + 0.2 * back.x, 0.5 * ahead.z + 0.2 * back.z),
        { x: 0.4, y: 0.004, z: 0.06 },
        turn(heading + 180 + 40 * side),
        { label, role: null },
      );
    }
  }

  // ------------------------------------------------------------- ground
  // Level slabs, about 15 m at the longest. Asphalt under Market Lane. The
  // playground is cut out of the paving and laid as its own patches.
  type Patch = { x: Span; z: Span };
  /** A patch with a rectangle cut out of it: up to four patches. */
  const without = (patch: Patch, hole: Patch): Patch[] => {
    const x: Span = [Math.max(patch.x[0], hole.x[0]), Math.min(patch.x[1], hole.x[1])];
    const z: Span = [Math.max(patch.z[0], hole.z[0]), Math.min(patch.z[1], hole.z[1])];
    if (x[0] >= x[1] || z[0] >= z[1]) return [patch];
    const pieces: Patch[] = [
      { x: [patch.x[0], x[0]], z: patch.z },
      { x: [x[1], patch.x[1]], z: patch.z },
      { x, z: [patch.z[0], z[0]] },
      { x, z: [z[1], patch.z[1]] },
    ];
    return pieces.filter((piece) => piece.x[1] > piece.x[0] && piece.z[1] > piece.z[0]);
  };
  /** A patch with each of several rectangles cut out of it. */
  const cut = (patch: Patch, holes: readonly Patch[]) =>
    holes.reduce<Patch[]>((pieces, hole) => pieces.flatMap((piece) => without(piece, hole)), [patch]);
  /** A patch in equal pieces, none longer than 15 m on a side. */
  const split = ({ x, z }: Patch): Patch[] => {
    const across = Math.ceil((x[1] - x[0]) / 15 - 1e-9);
    const down = Math.ceil((z[1] - z[0]) / 15 - 1e-9);
    const at = (span: Span, count: number, index: number) => span[0] + ((span[1] - span[0]) * index) / count;
    return Array.from({ length: across * down }, (_, index) => {
      const column = index % across;
      const row = Math.floor(index / across);
      return {
        x: [at(x, across, column), at(x, across, column + 1)] as Span,
        z: [at(z, down, row), at(z, down, row + 1)] as Span,
      };
    });
  };
  // Out east past the back street behind the cottages, in whole cells.
  const GROUND = { x: [-25, 170], z: [-20, 70] } as const;
  /**
   * West of the cells, a strip of ground under the square's west terrace,
   * whose front stands 1 m in from the cells' edge and whose back stands
   * 7.2 m behind that: out to 0.4 m past its back wall, for its back steps
   * and downpipes, and the footprint's edge with it.
   */
  const WEST_STRIP: Span = [round(GROUND.x[0] + 1 - 7.2 - 0.4), GROUND.x[0]];
  // Its east wall carries on the line of the back lane's west wall.
  const PLAYGROUND: Patch = { x: [16, 31.5], z: [27.5, 41] };
  // The east end (beats 6 to 8), laid as its own ground. A row of five
  // cottages faces the second workshop across a small green; each has a
  // paved forecourt in front and a back yard behind, and the yards open
  // onto a back street. Market Lane carries on east past the orchard's
  // northern piece to meet the back street.
  // Long cottages, 19 m from front wall to back, with 14.5 m yards behind.
  const ROW = { back: 139, front: 120, houses: 5, north: 9.1, south: 49.5, yards: 153.5 } as const;
  /** Each cottage and its yard: 8.08 m wide. */
  const PLOT = (ROW.south - ROW.north) / ROW.houses;
  const STREET = { east: 158.3, half: 2.4, west: 96.6 } as const;
  const LANE_ON: Patch = { x: [STREET.west, STREET.east], z: [-STREET.half, STREET.half] };
  const BACK_STREET: Patch = { x: [ROW.yards, STREET.east], z: [STREET.half, 54] };
  // The orchard behind Market Lane's south terrace, north of the green.
  const ORCHARD: readonly Patch[] = [
    { x: [72, 112], z: [12, 37.5] },
    { x: [97, 110], z: [-6, 12] },
  ];
  // The green, and the strip of it south of the row, inside its hedge.
  const GREEN: readonly Patch[] = [
    { x: [72, 116], z: [37.5, 56] },
    { x: [116, ROW.front], z: [ROW.south, 56] },
  ];
  const FORECOURTS: Patch = { x: [116, ROW.front], z: [ROW.north, ROW.south] };
  const YARDS: Patch = { x: [ROW.back, ROW.yards], z: [ROW.north, ROW.south] };
  /** Mown grass between the street and the end yard. */
  const VERGE: Patch = { x: [112, ROW.yards], z: [STREET.half, ROW.north] };
  const ENCLOSURE = {
    clearing: {
      footprint: {
        max: { x: GROUND.x[1], z: GROUND.z[1] },
        min: { x: WEST_STRIP[0], z: GROUND.z[0] },
      },
      // A village: its own ground, not a park's lawn, lights its walls.
      setting: "village" as const,
      // Its lane carries the back street on south through the orchard to
      // the valley road.
      lane: { x: (ROW.yards + STREET.east) / 2, z: GROUND.z[1] },
    },
    id: "enclosure.island-three" as const,
    // Early afternoon: the sun's image leans 22° along the valley, away
    // from the falls (27° off overhead in all, the village being 15.8° up
    // the valley's side), and its mirror's band reaches both the village
    // and Falls View Park, which it sees 1.7 km away.
    mirrorAngle: 56,
    // The Old Valley, 1.3 km anti-sunward of Falls View Park and 1.1 km
    // up the valley's side from its centre line; +x is sunward.
    placement: { axial: 12_200, azimuth: 135.8, heading: -90, height: 0.16 },
    version: 1 as const,
  };
  // The back street runs on south, level, as the orchard's lane to the
  // ground's edge, where the orchard's grass is graded to meet it.
  const LANE_OUT: Patch = {
    x: [ENCLOSURE.clearing.lane.x - ORCHARD_LANE_WIDTH / 2, ENCLOSURE.clearing.lane.x + ORCHARD_LANE_WIDTH / 2],
    z: [BACK_STREET.z[1], GROUND.z[1]],
  };
  // The orchard's southern piece: beyond the green's hedge out to the
  // ground's south edge and the lane, south of the row and its yards, and
  // the corner between the back street's end and the lane.
  const ORCHARD_SOUTH: readonly Patch[] = [
    { x: [72, LANE_OUT.x[0]], z: [GREEN[0].z[1], GROUND.z[1]] },
    { x: [ROW.front, ROW.yards], z: [ROW.south, GREEN[0].z[1]] },
    { x: [ROW.yards, LANE_OUT.x[0]], z: [BACK_STREET.z[1], GREEN[0].z[1]] },
  ];
  // Open ground: where the village has built nothing and paved nothing,
  // the orchard's grass (the clearing's own, course-clearing.ts) comes in
  // to its walls and its paving's edges. Paving is kept as people would
  // have laid it: the lanes and the square, round the hall and along its
  // north side, the ramp's foot down to the yard wall south of the square,
  // the workshops' south apron, 3 m before the yards' fronts, the back
  // street, and the orchard's lane. Along a slanting back wall the grass
  // comes in in 2 m steps, its corners under the wall.
  const weaveNorthBack = (x: number) => 3.13 - 0.5774 * (x - 39.8);
  const weaveSouthBack = (x: number) => 22.87 - 0.5774 * (x - 51.2);
  const steps = (from: number, to: number, patch: (x0: number, x1: number) => Patch) =>
    Array.from({ length: Math.ceil((to - from) / 2 - 1e-9) }, (_, k) => patch(from + 2 * k, Math.min(to, from + 2 * k + 2)));
  const OPEN_GROUND: readonly Patch[] = [
    // North-west: north of the yards row's front street and the back lane,
    // west of the gable path, and round the weave's end house.
    { x: [WEST_STRIP[0], 39.8], z: [GROUND.z[0], 9.5] },
    { x: [WEST_STRIP[0], 13], z: [9.5, 24] },
    { x: [30.8, 39.8], z: [9.5, 10.54] },
    { x: [39.8, 42], z: [3.13, 8.21] },
    // North of Market Lane's north rows: behind the weave's north row, and
    // the walled garden behind the market cross.
    { x: [39.8, 96], z: [GROUND.z[0], -11.4] },
    ...steps(39.8, 59.7, (x0, x1) => ({ x: [x0, x1], z: [-11.4, weaveNorthBack(x0)] })),
    { x: [59.7, 70], z: [-11.4, -7.8] },
    // North of the home straight, and east of the back street.
    { x: [96, GROUND.x[1]], z: [GROUND.z[0], -4.2] },
    { x: [STREET.west, GROUND.x[1]], z: [-4.2, -STREET.half] },
    { x: [STREET.east, GROUND.x[1]], z: [-STREET.half, BACK_STREET.z[1]] },
    { x: [LANE_OUT.x[1], GROUND.x[1]], z: [BACK_STREET.z[1], GROUND.z[1]] },
    // Behind the weave's south row and Market Lane's south row, out to the
    // green's garden wall and the orchard.
    ...steps(51.2, 69.59, (x0, x1) => ({ x: [x0, x1], z: [weaveSouthBack(x1), 43.2] })),
    { x: [69.59, 72], z: [11.4, 43.2] },
    { x: [66, 96], z: [11.4, 12] },
    { x: [STREET.west, 97], z: [STREET.half, 4.2] },
    { x: [96, 97], z: [4.2, 12] },
    // South of the square's yard wall, and south of the workshops' apron.
    { x: [WEST_STRIP[0], -24.3], z: [50, 52.3] },
    { x: [WEST_STRIP[0], -6], z: [52.3, GROUND.z[1]] },
    { x: [-6, 72], z: [60, GROUND.z[1]] },
  ];
  const LAID: readonly Patch[] = [PLAYGROUND, ...ORCHARD, ...ORCHARD_SOUTH, ...GREEN, FORECOURTS, YARDS, VERGE, LANE_ON, BACK_STREET, LANE_OUT, ...OPEN_GROUND];
  const CELL = { x: 13, z: 15 };
  for (let column = 0; column * CELL.x < GROUND.x[1] - GROUND.x[0]; column += 1) {
    for (let row = 0; row * CELL.z < GROUND.z[1] - GROUND.z[0]; row += 1) {
      const x: Span = [GROUND.x[0] + column * CELL.x, GROUND.x[0] + (column + 1) * CELL.x];
      const z: Span = [GROUND.z[0] + row * CELL.z, GROUND.z[0] + (row + 1) * CELL.z];
      const lane = x[0] >= 40 && x[1] <= 105 && z[0] >= -20 && z[1] <= 25;
      const pieces = cut({ x, z }, LAID);
      pieces.forEach((piece, index) => {
        const part = pieces.length > 1 ? `-${index + 1}` : "";
        box(`ground-${column + 1}-${row + 1}${part}`, lane ? "asphalt" : "concrete", piece.x, [-0.5, 0], piece.z, {
          category: "surface",
          role: "drivable-surface",
        });
      });
    }
  }
  // The strip west of the cells, in pieces on their rows.
  for (let row = 0; row * CELL.z < GROUND.z[1] - GROUND.z[0]; row += 1) {
    const pieces = cut({ x: WEST_STRIP, z: [GROUND.z[0] + row * CELL.z, GROUND.z[0] + (row + 1) * CELL.z] }, OPEN_GROUND);
    pieces.forEach((piece, index) => {
      const part = pieces.length > 1 ? `-${index + 1}` : "";
      box(`ground-0-${row + 1}${part}`, "concrete", piece.x, [-0.5, 0], piece.z, {
        category: "surface",
        role: "drivable-surface",
      });
    });
  }

  /** A kart's yaw facing each way: its nose is its local -z. */
  const KART_YAW = { east: -90, north: 0, south: 180, west: 90 } as const;
  /** House fronts stand this far from a street's centre line. */
  const FRONT = 4.2;
  /** Stall fronts: the open street between them is 6 m. */
  const OPEN = 3;

  // ------------------------------------------------------------- 1 Market Lane
  // The start. West from a chalk line between two rows of stalls: a sprint,
  // then the lane kinks 30° at the market cross and stalls set end-on from
  // alternate sides make a weave of about 6 m bends.
  const LINE_X = 88;
  const LANE_EAST = LINE_X + 8;
  const KINK_X = LINE_X - SPRINT;
  const KINK = 30;
  const WEAVE = 26;

  // The terraces either side of the start are the kit's house rows: eaves
  // 5.4 m up, each turned so its front doors open onto the lane.
  const EAVES = 5.4;
  const terrace = (id: string, x: Span, z: Span, yaw: number, label: string) =>
    placed(
      id,
      "obstacleBlock",
      { x: (x[0] + x[1]) / 2, y: EAVES / 2, z: (z[0] + z[1]) / 2 },
      { x: x[1] - x[0], y: EAVES, z: z[1] - z[0] },
      { x: 0, y: yaw, z: 0 },
      { kit: "house-row", label },
    );
  terrace("lane-houses-north", [KINK_X + 2, LANE_EAST], [-FRONT - 7.2, -FRONT], 0, "Terrace, north side of Market Lane");
  terrace("lane-houses-south", [KINK_X - 2, LANE_EAST], [FRONT, FRONT + 7.2], 180, "Terrace, south side of Market Lane");
  // Side stalls: the kit's market stalls, each box its counter, its awning
  // reaching out over the lane. Their fronts are the lane's edges, so the
  // north side's face +Z and the south side's turn 180°. Each stands
  // between the terraces' front doors, by x from west to east.
  // Every span clears every front door by at least 0.7 m from its center.
  const STALLS = {
    north: [[71, 73.25], [74.75, 78.05], [79.55, 81.8], [85.55, 87.65], [88.35, 90.2]],
    south: [[72.9, 76.05], [79.8, 81.9], [83.6, 87.2], [88.95, 91.3], [91.7, 94.05]],
  } as const satisfies Record<string, readonly Span[]>;
  for (const [side, sign] of [["north", -1], ["south", 1]] as const) {
    STALLS[side].forEach(([west, east], stall) => {
      const z: Span = sign < 0 ? [-FRONT, -OPEN] : [OPEN, FRONT];
      placed(
        `lane-stall-${side}-${stall + 1}`,
        "obstacleBlock",
        { x: (west + east) / 2, y: 0.39, z: (z[0] + z[1]) / 2 },
        { x: east - west, y: 0.78, z: z[1] - z[0] },
        { x: 0, y: sign < 0 ? 0 : 180, z: 0 },
        { kit: "market-stall", label: "Market stall" },
      );
    });
  }

  // The youth borrowed a sack, a basket of apples, and a ladder for the
  // race and left them by the start, against the north terrace's front wall
  // between the last stall and its east end (a window and bare wall, no
  // door). Each is one box of its real size, drawn as its model, its front
  // to the lane. The basket stands under the ladder and the sack beside
  // it, so no pocket is left between the ladder and the wall.
  // A filled sack, its back 5 cm off the wall, turned 8°.
  const SACK = COURSE_MODELS.sack.size;
  placed("lane-sack", "kerb", vector(95.2, SACK.y / 2, -FRONT + 0.05 + SACK.z / 2), SACK, vector(0, 8, 0), {
    label: "Sack",
    model: "sack",
  });
  // A round bushel basket heaped with apples, its back 7 cm off the wall.
  const BASKET = COURSE_MODELS["apple-basket"].size;
  placed("lane-apple-basket", "kerb", vector(95.7, BASKET.y / 2, -FRONT + 0.07 + BASKET.z / 2), BASKET, ZERO, {
    label: "Basket of apples",
    model: "apple-basket",
  });
  // A ten-rung ladder leaning on the wall at 75° to the ground: its foot's
  // back edge on the ground, its top's back edge on the wall. Its local +y
  // leans 15° toward the wall (-z), its front (+z) toward the lane.
  const LADDER = COURSE_MODELS.ladder.size;
  const LEAN = radians(15);
  placed(
    "lane-ladder",
    "kerb",
    vector(
      95.7,
      (LADDER.y / 2) * Math.cos(LEAN) + (LADDER.z / 2) * Math.sin(LEAN),
      -FRONT + (LADDER.y / 2) * Math.sin(LEAN) + (LADDER.z / 2) * Math.cos(LEAN),
    ),
    LADDER,
    vector(-15, 0, 0),
    { label: "Ladder", model: "ladder" },
  );

  box("lane-chalk-line", "line", [LINE_X - 0.05, LINE_X + 0.05], [0, 0.004], [-OPEN, OPEN], {
    label: "Chalk start line",
    role: null,
  });
  // The youth's timing: a phone standing on an apple crate at the chalk
  // line, between two stalls on the north side, the crate's front in line
  // with the stalls' and the phone's toward the lane.
  const APPLE_CRATE = COURSE_MODELS["apple-crate"].size;
  placed("lane-phone-crate", "kerb", vector(LINE_X, APPLE_CRATE.y / 2, -OPEN - APPLE_CRATE.z / 2), APPLE_CRATE, ZERO, {
    label: "Apple crate",
    model: "apple-crate",
  });
  const PHONE = COURSE_MODELS.phone.size;
  placed("lane-phone", "kerb", vector(LINE_X, APPLE_CRATE.y + PHONE.y / 2, -OPEN - APPLE_CRATE.z / 2), PHONE, ZERO, {
    label: "Phone timing the race",
    model: "phone",
  });

  // The weave, in the kinked lane's own frame: `along` it from the kink,
  // `across` it toward its south side.
  const kink = radians(KINK);
  const ALONG = { x: -Math.cos(kink), z: Math.sin(kink) };
  const ACROSS = { x: Math.sin(kink), z: Math.cos(kink) };
  const laneAt = (along: number, across: number) => ({
    x: KINK_X + ALONG.x * along + ACROSS.x * across,
    z: ALONG.z * along + ACROSS.z * across,
  });
  /** A box square to the kinked lane. */
  const laneBox = (
    id: string,
    finish: Finish,
    along: Span,
    y: Span,
    across: Span,
    options: BoxOptions = {},
  ) => {
    const centre = laneAt((along[0] + along[1]) / 2, (across[0] + across[1]) / 2);
    placed(
      id,
      finish,
      { x: centre.x, y: (y[0] + y[1]) / 2, z: centre.z },
      { x: along[1] - along[0], y: y[1] - y[0], z: across[1] - across[0] },
      { x: 0, y: KINK, z: 0 },
      options,
    );
  };
  // The weave's terraces are the kit's house rows too, their front doors
  // toward its lane: the north row's local +Z is the lane's `across`, so
  // it turns with the lane, and the south row turns 180° further. The
  // south row starts at the south terrace's west corner, its end closed
  // against the terrace's side: begun any nearer the kink, its corner
  // would stand out of the terrace's front, in the lane.
  const weaveRow = (id: string, along: Span, across: Span, yaw: number, label: string) => {
    const centre = laneAt((along[0] + along[1]) / 2, (across[0] + across[1]) / 2);
    placed(
      id,
      "obstacleBlock",
      { x: centre.x, y: EAVES / 2, z: centre.z },
      { x: along[1] - along[0], y: EAVES, z: across[1] - across[0] },
      { x: 0, y: yaw, z: 0 },
      { kit: "house-row", label },
    );
  };
  weaveRow("weave-houses-north", [3, WEAVE], [-FRONT - 7.2, -FRONT], KINK, "Terrace, north side of the weave");
  weaveRow("weave-houses-south", [4.75, WEAVE], [FRONT, FRONT + 7.2], KINK + 180, "Terrace, south side of the weave");
  // Stalls set end-on, 8 m apart, each reaching just past the middle, so
  // there is no straight line through: the kit's market stalls, 4.4 m long
  // across the lane, each turned so its front (local +Z) meets the karts
  // coming along the lane from the kink.
  [4, 12, 20].forEach((along, index) => {
    const north = index % 2 === 0;
    const centre = laneAt(along, north ? (-FRONT + 0.2) / 2 : (FRONT - 0.2) / 2);
    placed(
      `weave-stall-${index + 1}`,
      "obstacleBlock",
      { x: centre.x, y: 0.45, z: centre.z },
      { x: FRONT + 0.2, y: 0.9, z: 1.2 },
      { x: 0, y: KINK + 90, z: 0 },
      { kit: "market-stall", label: "Market stall, set end-on" },
    );
  });
  // The market cross, in the wedge the kink leaves on its outside, with a
  // yard wall closing the wedge behind it, the kit's. The cross is
  // modelled, steps and all, in a box whose foot is the steps' 1.8 m square.
  box("market-cross-wall", "kerb", [KINK_X - 8, KINK_X + 2.2], [0, 1.4], [-FRONT - 3.6, -FRONT - 2.8], {
    kit: "yard-wall",
    label: "Yard wall behind the market cross",
  });
  const CROSS = COURSE_MODELS["market-cross"].size;
  placed("market-cross", "kerb", vector(KINK_X + 0.3, CROSS.y / 2, -FRONT - 1.3), CROSS, ZERO, {
    label: "Market cross",
    model: "market-cross",
  });
  // Behind the wall, out of the karts' reach, a walled garden: two apple
  // trees, each turned its own way, in the orchard's grass.
  park("market-garden-tree-1", "apple-tree", { x: 62.5, z: -11.2 }, 137);
  park("market-garden-tree-2", "apple-tree", { x: 66.8, z: -10.6 }, 248);

  // Flush flagged footways in front of the houses: paint on the asphalt,
  // 4 mm thick, each flagged along its own length. The paved wedge round
  // the market cross runs under the wall and the weave's north row, seven
  // whole rows of flags deep from the sprint's edge, so its rows carry on
  // the north footway's; where a footway of the weave crosses it at the
  // kink, the footway lies 4 mm higher, which a far camera still tells
  // apart, so the two never flicker.
  const FOOTWAY = { label: "Flagged footway", role: null } as const;
  const flush: Span = [0, 0.004];
  const over: Span = [0, 0.008];
  box("lane-footway-north", "concrete", [KINK_X + 2, STREET.west], flush, [-FRONT, -OPEN], FOOTWAY);
  box("lane-footway-south", "concrete", [KINK_X - 2, STREET.west], flush, [OPEN, FRONT], FOOTWAY);
  box("market-cross-paving", "concrete", [KINK_X - 8, KINK_X + 2], flush, [-OPEN - 4.2, -OPEN], FOOTWAY);
  /** Along the weave, where a line `across` it meets the sprint's north edge. */
  const meetsSprint = (across: number) => (-OPEN - across * Math.cos(kink)) / Math.sin(kink);
  // The north footway from the kink, where the two lanes' edges meet; and
  // the wedge's corner beside the row's end, which the paving square to
  // the sprint leaves.
  laneBox("weave-footway-north", "concrete", [meetsSprint(-OPEN), WEAVE], over, [-FRONT, -OPEN], FOOTWAY);
  laneBox("weave-footway-corner", "concrete", [meetsSprint(-FRONT), 3.2], over, [-FRONT - 1.05, -FRONT], FOOTWAY);
  // The south footway from under the south terrace's west corner.
  laneBox("weave-footway-south", "concrete", [4, WEAVE], flush, [OPEN, FRONT], FOOTWAY);

  // ------------------------------------------------------------- 2 The back lane
  // The back lane behind the yards: through a covered archway under the
  // lane's end house, a blind left between yard walls a kart cannot see
  // over, a half-turn right, and out into the playground, which it crosses
  // on one long sweep: under the climbing frame's bridge and along under
  // the swings.
  const WALL = { height: 1.8, thick: 0.2 };
  const half = LANE / 2;
  const ARCH_END = 33.2;
  // The lane's end house is the kit's arch house: a house of the terrace
  // turned across the lane's end, its front to the weave, its back to the
  // back lane, and the lane through its middle bay, under its eaves. It
  // does not collide: its solid walls are three parts it draws, either
  // side of the passage and over it.
  const ARCH = { across: 7, passage: KIT_PASSAGE.width / 2 };
  const archMiddle = laneAt((WEAVE + ARCH_END) / 2, 0);
  placed(
    "end-house",
    "obstacleBlock",
    { x: archMiddle.x, y: EAVES / 2, z: archMiddle.z },
    { x: 2 * ARCH.across, y: EAVES, z: ARCH_END - WEAVE },
    { x: 0, y: KINK + 90, z: 0 },
    { category: "feature", kit: "arch-house", label: "End house, the lane through its archway", role: null },
  );
  laneBox("end-house-north", "obstacleBlock", [WEAVE, ARCH_END], [0, EAVES], [-ARCH.across, -ARCH.passage], {
    label: "End house, north of the archway",
    part: true,
  });
  laneBox("end-house-south", "obstacleBlock", [WEAVE, ARCH_END], [0, EAVES], [ARCH.passage, ARCH.across], {
    label: "End house, south of the archway",
    part: true,
  });
  laneBox("end-house-over", "obstacleBlock", [WEAVE, ARCH_END], [KIT_PASSAGE.height, EAVES], [-ARCH.passage, ARCH.passage], {
    label: "End house, over the archway",
    overhead: true,
    part: true,
  });
  // Flagged through the archway, as the weave's footways are.
  laneBox("end-house-passage-paving", "concrete", [WEAVE, ARCH_END], flush, [-ARCH.passage, ARCH.passage], {
    label: "Flagged floor of the archway",
    role: null,
  });

  type Point = { x: number; z: number };
  /** A wall from one point to another, its body to the side `out` points. */
  function wall(id: string, from: Point, to: Point, out: Point) {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    if (length < 0.05) return;
    const along = { x: (to.x - from.x) / length, z: (to.z - from.z) / length };
    placed(
      id,
      "kerb",
      {
        x: (from.x + to.x) / 2 + (out.x * WALL.thick) / 2,
        y: WALL.height / 2,
        z: (from.z + to.z) / 2 + (out.z * WALL.thick) / 2,
      },
      { x: length, y: WALL.height, z: WALL.thick },
      { x: 0, y: degrees(Math.atan2(-along.z, along.x)), z: 0 },
      { kit: "yard-wall", label: "Yard wall" },
    );
  }
  /**
   * Yard walls down both sides of a lane whose centre line runs through
   * `points` in straight legs. On the outside of a corner the walls run on
   * to meet; on the inside they stop at it.
   */
  function alley(id: string, points: readonly Point[], width: number, { start = 0 }: { start?: number } = {}) {
    const legs = points.slice(0, -1).map((from, leg) => {
      const to = points[leg + 1];
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      return { from, length, x: (to.x - from.x) / length, z: (to.z - from.z) / length };
    });
    ([1, -1] as const).forEach((side) => {
      const name = side > 0 ? "right" : "left";
      /** How far a wall end stands off a corner: on past it outside, back from it inside. */
      const reach = (leg: number, end: "in" | "out") => {
        const [before, after] = end === "in" ? [legs[leg - 1], legs[leg]] : [legs[leg], legs[leg + 1]];
        const out = { x: -legs[leg].z * side, z: legs[leg].x * side };
        const other = end === "in" ? before : after;
        const toward = (end === "in" ? -1 : 1) * (other.x * out.x + other.z * out.z);
        const bend = Math.tan(Math.acos(Math.min(1, before.x * after.x + before.z * after.z)) / 2);
        return toward > 0 ? -(width / 2) * bend : (width / 2 + WALL.thick) * bend;
      };
      legs.forEach((leg, index) => {
        const out = { x: -leg.z * side, z: leg.x * side };
        const at = (run: number): Point => ({
          x: leg.from.x + leg.x * run + (out.x * width) / 2,
          z: leg.from.z + leg.z * run + (out.z * width) / 2,
        });
        const a = index > 0 ? -reach(index, "in") : start;
        const b = leg.length + (index + 1 < legs.length ? reach(index, "out") : 0);
        wall(`${id}-wall-${index + 1}-${name}`, at(a), at(b), out);
      });
    });
  }
  const archEnd = laneAt(ARCH_END, 0);
  // The lane's last leg runs on a slant into the playground's north-east corner,
  // which is left open for it: as long as it takes for the lane's two walls
  // to reach the playground's two walls.
  const TURN = { x: 33, z: 26 };
  const SLANT = (TURN.x - PLAYGROUND.x[1]) * Math.SQRT2 + half;
  const mouth = { x: TURN.x - SLANT * Math.SQRT1_2, z: TURN.z + SLANT * Math.SQRT1_2 };
  const BACK_LANE: Point[] = [
    archEnd,
    // Corner 1, 60° left: where the lane's slant meets the square yards.
    laneAt((KINK_X - TURN.x) / Math.cos(kink), 0),
    // Corner 2, a half-turn right, toward the playground.
    TURN,
    mouth,
  ];
  alley("back-lane", BACK_LANE, LANE, { start: -0.3 });
  // Behind the walls, out of the karts' reach: the backs of two short
  // terraces, their yards running down to the lane's and the playground's
  // walls, each with a lean-to against a house's back, fruit trees whose
  // crowns hang over the walls, and mown grass laid over the paving, as
  // the market cross's garden is.
  terrace("yards-houses-north", [16.4, 30.8], [12.5, 19.7], 180, "Terrace, its back to the playground");
  placed("yards-houses-east", "obstacleBlock", { x: 44.6, y: EAVES / 2, z: 32.2 }, { x: 14.4, y: EAVES, z: 7.2 }, { x: 0, y: 90, z: 0 }, {
    kit: "house-row",
    label: "Terrace, its back to the back lane",
  });
  // Each lean-to's high back against a house's back wall.
  const YARD_LEAN_TOS = [
    { id: "yards-lean-to-north", x: [17.1, 19.7], z: [19.7, 22.1], yaw: 0 },
    { id: "yards-lean-to-east", x: [38.6, 41], z: [35, 37.8], yaw: -90 },
  ] as const;
  for (const { id, x, z, yaw } of YARD_LEAN_TOS) {
    const across = yaw === 0 ? x : z;
    const deep = yaw === 0 ? z : x;
    placed(
      id,
      "obstacleBlock",
      { x: (x[0] + x[1]) / 2, y: 1.2, z: (z[0] + z[1]) / 2 },
      { x: across[1] - across[0], y: 2.4, z: deep[1] - deep[0] },
      { x: 0, y: yaw, z: 0 },
      { kit: "lean-to", label: "Lean-to against a house's back" },
    );
  }
  (
    [
      [27.2, 23.4, 23],
      [21.2, 24.2, 151],
      [33.8, 12.6, 289],
      [38.6, 23.6, 64],
      [38.2, 26.9, 205],
      [37.4, 30.6, 332],
      [35.2, 38.2, 117],
    ] as const
  ).forEach(([x, z, yaw], tree) => park(`yards-tree-${tree + 1}`, "ornamental-tree", { x, z }, yaw));
  // The grass reaches under the walls' feet but never past their faces,
  // and stops at the houses and lean-tos. Square to the yards; and square
  // to the lane behind the end house and along the lane's slant, laid a
  // little over the square grass where they meet.
  const YARD_GRASS = { label: "Yard grass", role: null } as const;
  const leanTos = YARD_LEAN_TOS.map(({ x, z }): Patch => ({ x, z }));
  (
    [
      ["north-1", { x: [16.4, 31.4], z: [19.7, 25.3] }],
      ["north-2", { x: [16.4, 29.3], z: [25.3, 27.3] }],
      ["east-1", { x: [34.6, 41], z: [21.2, 29.7] }],
      ["east-2", { x: [31.6, 41], z: [29.7, 39.4] }],
    ] as const
  ).forEach(([name, patch]) => {
    const pieces = cut(patch, leanTos);
    pieces.forEach((piece, index) => {
      box(`yards-grass-${name}${pieces.length > 1 ? `-${index + 1}` : ""}`, "lawn", piece.x, flush, piece.z, YARD_GRASS);
    });
  });
  laneBox("yards-grass-arch-north", "lawn", [ARCH_END, 38.9], over, [-ARCH.across, -half], YARD_GRASS);
  laneBox("yards-grass-arch-south", "lawn", [ARCH_END, 38.5], over, [half, ARCH.across], YARD_GRASS);
  /** Grass along the lane's slant, `side` of it (1 its right, -1 its left), `off` its centre line. */
  const slantGrass = (id: string, run: Span, off: Span, side: 1 | -1) => {
    const along = { x: -Math.SQRT1_2, z: Math.SQRT1_2 };
    const out = { x: -along.z * side, z: along.x * side };
    const middle = { run: (run[0] + run[1]) / 2, off: (off[0] + off[1]) / 2 };
    placed(
      id,
      "lawn",
      vector(TURN.x + along.x * middle.run + out.x * middle.off, over[1] / 2, TURN.z + along.z * middle.run + out.z * middle.off),
      vector(run[1] - run[0], over[1], off[1] - off[0]),
      vector(0, -135, 0),
      YARD_GRASS,
    );
  };
  // On the inside of the half-turn, from where the lane's wall starts.
  slantGrass("yards-grass-slant-north", [half * Math.tan(Math.PI / 8), 3], [half, 3], 1);
  slantGrass("yards-grass-slant-east", [0, 3.4], [half, 3.6], -1);
  // Sorting crates left out against the east wall, past the back gate: the
  // far side from where a kart cuts in for the half-turn. Their back is to
  // the wall, their front faces west into the lane.
  const SORTING = COURSE_MODELS["sorting-crates"].size;
  placed("back-lane-crates-1", "kerb", vector(TURN.x + half - SORTING.z / 2, SORTING.y / 2, 24.55), SORTING, vector(0, -90, 0), {
    label: "Sorting crates",
    model: "sorting-crates",
  });
  // Back gates, flush in the walls, each facing into the lane.
  const BACK_GATE = COURSE_MODELS["back-gate"].size;
  (
    [
      [TURN.x + half, 23.1, -90],
      [TURN.x - half, 21.9, 90],
    ] as const
  ).forEach(([at, along, yaw], index) => {
    placed(`back-lane-gate-${index + 1}`, "kerb", vector(at, BACK_GATE.y / 2, along), BACK_GATE, vector(0, yaw, 0), {
      label: "Back gate",
      model: "back-gate",
      role: null,
    });
  });

  // The playground, laid out for the people who use it. A flagged footpath
  // runs round two sides, from the lane along the north wall and down the
  // west wall to the way out to the market hall; nothing stands on it. The
  // rest is the play area: earth beaten bare by feet, grass left along the
  // walls where no one plays, a sandpit, and the climbing frame and swings.
  // People walk round those. The kids' race does not keep to the footpath:
  // it comes in on the lane's slant, crosses the earth on one long sweep to
  // the right, 7 m in radius, under the climbing frame's rope bridge, then
  // runs west the length of the swing set, under its three seats, and out.
  const EXIT = { half, x: 14, z: 34 };
  const SWEEP = 7;
  // The race line's sweep: it leaves the slant here and turns about here.
  const sweepStart = (EXIT.z - SWEEP * (1 - Math.SQRT1_2) - TURN.z) * Math.SQRT2;
  const sweepFrom = { x: TURN.x - sweepStart * Math.SQRT1_2, z: TURN.z + sweepStart * Math.SQRT1_2 };
  const sweepCentre = { x: sweepFrom.x - SWEEP * Math.SQRT1_2, z: EXIT.z - SWEEP };
  /** Where the sweep's line is when it has come this far west. */
  const sweepAt = (x: number) => sweepCentre.z + Math.sqrt(SWEEP ** 2 - (x - sweepCentre.x) ** 2);
  const offLine = ({ x, z }: Point, line: readonly Point[]) =>
    Math.min(
      ...line.slice(0, -1).map((from, index) => {
        const to = line[index + 1];
        const span = { x: to.x - from.x, z: to.z - from.z };
        const along = Math.max(0, Math.min(1, ((x - from.x) * span.x + (z - from.z) * span.z) / (span.x ** 2 + span.z ** 2)));
        return Math.hypot(x - from.x - span.x * along, z - from.z - span.z * along);
      }),
    );
  const FOOTPATH = { half: 0.9, north: PLAYGROUND.z[0] + 1.2, west: PLAYGROUND.x[0] + 1.2 };
  const footpath: Point[] = [
    { x: mouth.x, z: FOOTPATH.north },
    { x: FOOTPATH.west, z: FOOTPATH.north },
    { x: FOOTPATH.west, z: EXIT.z },
    { x: PLAYGROUND.x[0], z: EXIT.z },
  ];
  // The slide's foot, and the sandpit it lands in: a pit dug in the ground
  // and edged with sleepers laid level with it, as the village builds one.
  // The slide runs out over its north sleeper to land well inside, and the
  // sand runs on south of the foot, where a child lands and where they dig.
  // Its sides must lie on the edges of the playground's half-meter squares,
  // which leave it out.
  const SLIDE_FOOT = 38.3;
  const SANDPIT = { sleeper: 0.25, sunk: 0.03, x: [20, 25] as Span, z: [37.5, 40.5] as Span };
  // The earth is worn bare where feet go, which is to the south wall,
  // round the sandpit: grass is left between it and the east wall.
  const EARTH = { east: 29.8 };
  type Floor = "earth" | "footpath" | "grass" | "sandpit";
  const floorAt = (at: Point): Floor => {
    if (offLine(at, [TURN, mouth]) <= half || offLine(at, footpath) <= FOOTPATH.half || (at.x < FOOTPATH.west && Math.abs(at.z - EXIT.z) < EXIT.half)) return "footpath";
    if (at.x > SANDPIT.x[0] && at.x < SANDPIT.x[1] && at.z > SANDPIT.z[0] && at.z < SANDPIT.z[1]) return "sandpit";
    return at.x < FOOTPATH.west || at.z < FOOTPATH.north || at.x > EARTH.east ? "grass" : "earth";
  };
  // The earth grips like paving, having no surface of its own. The
  // footpath and the earth are drawn by clean sheets laid over their
  // squares. A footpath square is paving, which a tire sounds on as it does
  // on the flags over it. The sandpit's squares are left out: its sleepers
  // and its sand are the ground there.
  const FLOOR: Record<Exclude<Floor, "sandpit">, { finish: Finish; label: string; surface?: BoxOptions["surface"] }> = {
    earth: { finish: "earth", label: "Beaten earth of the play area" },
    footpath: { finish: "kerb", label: "Flagged footpath" },
    grass: { finish: "lawn", label: "Grass along the wall", surface: "short-grass" },
  };
  // The playground is laid in half-metre squares, flush with one another,
  // each by what its middle is, and joined into strips. Thin sheets of
  // earth lie over the play area's squares, so that no joint shows between
  // them, and under the flags where the slant comes in, whose squares show
  // past the flags' edges.
  const SQUARE = 0.5;
  const EARTH_SHEETS: readonly Patch[] = [
    { x: [17, 30], z: [28.5, SANDPIT.z[0]] },
    { x: [17, SANDPIT.x[0]], z: [SANDPIT.z[0], PLAYGROUND.z[1]] },
    { x: [SANDPIT.x[1], 30], z: [SANDPIT.z[0], PLAYGROUND.z[1]] },
    { x: SANDPIT.x, z: [SANDPIT.z[1], PLAYGROUND.z[1]] },
    { x: [30, PLAYGROUND.x[1]], z: [PLAYGROUND.z[0], 30] },
    { x: [29, 30], z: [PLAYGROUND.z[0], 28.5] },
  ];
  for (let row = 0; PLAYGROUND.z[0] + row * SQUARE < PLAYGROUND.z[1]; row += 1) {
    const z: Span = [PLAYGROUND.z[0] + row * SQUARE, PLAYGROUND.z[0] + (row + 1) * SQUARE];
    const floor = (x: number) => floorAt({ x: x + SQUARE / 2, z: (z[0] + z[1]) / 2 });
    let from = PLAYGROUND.x[0];
    let strip = 0;
    for (let x = PLAYGROUND.x[0] + SQUARE; x < PLAYGROUND.x[1] + SQUARE / 2; x += SQUARE) {
      const end = x > PLAYGROUND.x[1] - SQUARE / 2;
      if (!end && floor(x) === floor(from)) continue;
      const kind = floor(from);
      if (kind !== "sandpit") {
        const laid = FLOOR[kind];
        strip += 1;
        box(`playground-${kind}-${row + 1}-${strip}`, laid.finish, [from, end ? PLAYGROUND.x[1] : x], [-0.5, 0], z, {
          category: "surface",
          label: laid.label,
          role: "drivable-surface",
          ...(laid.surface ? { surface: laid.surface } : {}),
        });
      }
      from = x;
    }
  }
  EARTH_SHEETS.forEach((sheet, index) => {
    box(`playground-earth-sheet-${index + 1}`, "earth", sheet.x, [0, flush[1] / 2], sheet.z, { label: "Beaten earth of the play area", role: null });
  });
  // The footpath's flags, laid as Market Lane's footways are: the run along
  // the north wall, on to the east wall; the run down the west wall, over
  // it at their corner; the apron out through the way out; and the lane's
  // slant in through the corner, from its half-turn, over the north run.
  const FOOTPATH_FLAGS = { label: "Flagged footpath", role: null } as const;
  const pathNorth: Span = [FOOTPATH.north - FOOTPATH.half, FOOTPATH.north + FOOTPATH.half];
  const pathWest: Span = [FOOTPATH.west - FOOTPATH.half, FOOTPATH.west + FOOTPATH.half];
  box("playground-path-north", "concrete", [pathWest[0], PLAYGROUND.x[1]], flush, pathNorth, FOOTPATH_FLAGS);
  box("playground-path-west", "concrete", pathWest, over, [pathNorth[0], EXIT.z - EXIT.half], FOOTPATH_FLAGS);
  box("playground-path-apron", "concrete", [EXIT.x, pathWest[1]], flush, [EXIT.z - EXIT.half, EXIT.z + EXIT.half], FOOTPATH_FLAGS);
  placed(
    "playground-path-slant",
    "concrete",
    vector((TURN.x + mouth.x) / 2, over[1] / 2, (TURN.z + mouth.z) / 2),
    vector(SLANT, over[1], LANE),
    vector(0, degrees(Math.atan2(TURN.z - mouth.z, mouth.x - TURN.x)), 0),
    FOOTPATH_FLAGS,
  );
  // The sandpit: six sleepers level with the ground, two along each long
  // side and one across each end between them, and the sand inside them a
  // little lower, as a pit that is topped up now and then lies. A kart
  // drops into it and climbs out of it over the sleepers. Sand has a
  // surface of its own, the loosest in the game. Soil fills the joints
  // where sleepers butt.
  const pitInside = {
    x: [SANDPIT.x[0] + SANDPIT.sleeper, SANDPIT.x[1] - SANDPIT.sleeper] as Span,
    z: [SANDPIT.z[0] + SANDPIT.sleeper, SANDPIT.z[1] - SANDPIT.sleeper] as Span,
  };
  const pitMiddle = (SANDPIT.x[0] + SANDPIT.x[1]) / 2;
  (
    [
      [[SANDPIT.x[0], pitMiddle], [SANDPIT.z[0], pitInside.z[0]]],
      [[pitMiddle, SANDPIT.x[1]], [SANDPIT.z[0], pitInside.z[0]]],
      [[SANDPIT.x[0], pitMiddle], [pitInside.z[1], SANDPIT.z[1]]],
      [[pitMiddle, SANDPIT.x[1]], [pitInside.z[1], SANDPIT.z[1]]],
      [[SANDPIT.x[0], pitInside.x[0]], pitInside.z],
      [[pitInside.x[1], SANDPIT.x[1]], pitInside.z],
    ] as const
  ).forEach(([x, z], sleeper) => {
    box(`playground-sandpit-sleeper-${sleeper + 1}`, "timber", x, [-0.5, 0], z, { label: "Sleeper edging the sandpit", role: "drivable-surface" });
  });
  box("playground-sandpit", "sand", pitInside.x, [-0.5, -SANDPIT.sunk], pitInside.z, {
    category: "surface",
    label: "Sandpit",
    role: "drivable-surface",
    surface: "sand",
  });
  const JOINT = 0.012;
  (
    [
      ...[SANDPIT.z[0], pitInside.z[1]].map((z) => [[pitMiddle - JOINT / 2, pitMiddle + JOINT / 2], [z, z + SANDPIT.sleeper]] as const),
      ...[SANDPIT.x[0], pitInside.x[1]].flatMap((x) =>
        [pitInside.z[0], pitInside.z[1]].map((z) => [[x, x + SANDPIT.sleeper], [z - JOINT / 2, z + JOINT / 2]] as const),
      ),
    ] as const
  ).forEach(([x, z], joint) => {
    box(`playground-sandpit-joint-${joint + 1}`, "mulch", x, flush, z, { label: "Soil in a joint between sleepers", role: null });
  });
  // A hopscotch the village's children chalked on the north footpath:
  // eight squares in rows of one, one, one, two, one, two, along the path,
  // turned a little out of true.
  const HOPSCOTCH = { at: { x: 24.95, z: FOOTPATH.north }, rows: [1, 1, 1, 2, 1, 2], square: 0.45, stroke: 0.03, turn: 2 };
  const hopLength = HOPSCOTCH.rows.length * HOPSCOTCH.square;
  const hopTurn = radians(HOPSCOTCH.turn);
  /** A chalk stroke from one point to another, in the hopscotch's own frame. */
  const chalk = (id: string, from: Point, to: Point) => {
    const along = (from.x + to.x) / 2 - hopLength / 2;
    const across = (from.z + to.z) / 2;
    const length = Math.hypot(to.x - from.x, to.z - from.z) + HOPSCOTCH.stroke;
    const lengthwise = to.x !== from.x;
    placed(
      id,
      "line",
      vector(
        HOPSCOTCH.at.x + along * Math.cos(hopTurn) + across * Math.sin(hopTurn),
        flush[1] + flush[1] / 2,
        HOPSCOTCH.at.z - along * Math.sin(hopTurn) + across * Math.cos(hopTurn),
      ),
      vector(lengthwise ? length : HOPSCOTCH.stroke, flush[1], lengthwise ? HOPSCOTCH.stroke : length),
      vector(0, HOPSCOTCH.turn, 0),
      { label: "Hopscotch chalked on the footpath", role: null },
    );
  };
  HOPSCOTCH.rows.forEach((squares, row) => {
    const from = row * HOPSCOTCH.square;
    const to = from + HOPSCOTCH.square;
    const side = (squares * HOPSCOTCH.square) / 2;
    chalk(`playground-hopscotch-${row + 1}-north`, { x: from, z: -side }, { x: to, z: -side });
    chalk(`playground-hopscotch-${row + 1}-south`, { x: from, z: side }, { x: to, z: side });
    if (squares > 1) chalk(`playground-hopscotch-${row + 1}-middle`, { x: from, z: 0 }, { x: to, z: 0 });
    // Each row's near edge, as wide as the wider of the rows it parts.
    const edge = Math.max(side, ((HOPSCOTCH.rows[row - 1] ?? 0) * HOPSCOTCH.square) / 2);
    chalk(`playground-hopscotch-${row + 1}-edge`, { x: from, z: -edge }, { x: from, z: edge });
  });
  const lastSide = (HOPSCOTCH.rows[HOPSCOTCH.rows.length - 1]! * HOPSCOTCH.square) / 2;
  chalk("playground-hopscotch-end", { x: hopLength, z: -lastSide }, { x: hopLength, z: lastSide });
  const wallTop: Span = [0, WALL.height];
  // The north and east walls stop where the lane's walls meet them.
  const opening = SLANT * Math.SQRT1_2 + half * Math.SQRT1_2;
  box("playground-wall-north", "kerb", [PLAYGROUND.x[0] - WALL.thick, TURN.x - opening], wallTop, [PLAYGROUND.z[0] - WALL.thick, PLAYGROUND.z[0]], { kit: "yard-wall", label: "Yard wall" });
  box("playground-wall-east", "kerb", [PLAYGROUND.x[1], PLAYGROUND.x[1] + WALL.thick], wallTop, [TURN.z + opening, PLAYGROUND.z[1]], { kit: "yard-wall", label: "Yard wall" });
  box("playground-wall-south", "kerb", [PLAYGROUND.x[0] - WALL.thick, PLAYGROUND.x[1] + WALL.thick], wallTop, [PLAYGROUND.z[1], PLAYGROUND.z[1] + WALL.thick], { kit: "yard-wall", label: "Yard wall" });
  box("playground-wall-west-north", "kerb", [PLAYGROUND.x[0] - WALL.thick, PLAYGROUND.x[0]], wallTop, [PLAYGROUND.z[0], EXIT.z - EXIT.half], { kit: "yard-wall", label: "Yard wall" });
  box("playground-wall-west-south", "kerb", [PLAYGROUND.x[0] - WALL.thick, PLAYGROUND.x[0]], wallTop, [EXIT.z + EXIT.half, PLAYGROUND.z[1]], { kit: "yard-wall", label: "Yard wall" });
  // The way out to the market hall, as wide as the lane.
  box("playground-exit-wall-north", "kerb", [EXIT.x, PLAYGROUND.x[0]], wallTop, [EXIT.z - EXIT.half - WALL.thick, EXIT.z - EXIT.half], { kit: "yard-wall", label: "Yard wall" });
  box("playground-exit-wall-south", "kerb", [EXIT.x, PLAYGROUND.x[0]], wallTop, [EXIT.z + EXIT.half, EXIT.z + EXIT.half + WALL.thick], { kit: "yard-wall", label: "Yard wall" });
  // The games shed, its door facing north into the playground.
  const SHED = COURSE_MODELS["games-shed"].size;
  placed("playground-shed", "kerb", vector(PLAYGROUND.x[1] - 0.2 - SHED.x / 2, SHED.y / 2, PLAYGROUND.z[1] - 0.3 - SHED.z / 2), SHED, vector(0, 180, 0), {
    label: "Games shed",
    model: "games-shed",
  });

  // A raised garden bed keeps the play area off the footpath: small
  // children do not run out onto it, and the village grows something on
  // every spare strip. It runs the length of the north footpath and turns
  // down the west one to the way out, open only at its two ends, where
  // people step in. It is also what makes the race go through the
  // playground: the footpath is the inside of the corner, and without the
  // bed a kart cuts straight from it to the way out, past everything. The
  // bed stops short of the lane's slant, and is shallow at that end. The
  // neighbors keep it as a kitchen garden: the long north bed in short rows
  // with bean canes at its east end, clear of the bench's view of the
  // swings, and a row of herbs in each narrow bed. The planting collides
  // with nothing; it stands on the soil.
  const BED = { board: 0.06, deep: 1.5, height: 0.25, shallow: 0.6 };
  const bedNorth = FOOTPATH.north + FOOTPATH.half;
  const bedWest = FOOTPATH.west + FOOTPATH.half;
  (
    [
      ["north", [bedWest, 26.2], [bedNorth, bedNorth + BED.deep]],
      ["east", [26.2, 27.6], [bedNorth, bedNorth + BED.shallow]],
      ["west", [bedWest, bedWest + BED.shallow], [bedNorth + BED.deep, EXIT.z - EXIT.half + 0.2]],
    ] as const
  ).forEach(([side, x, z]) => {
    box(`playground-bed-${side}`, "timber", x, [0, BED.height], z, { label: "Raised garden bed, boarded" });
    box(`playground-bed-${side}-soil`, "mulch", [x[0] + BED.board, x[1] - BED.board], [BED.height, BED.height + 0.01], [z[0] + BED.board, z[1] - BED.board], {
      label: "Soil of the garden bed",
      role: null,
    });
    const model = side === "north" ? "bed-planting" : "bed-herbs";
    const size = COURSE_MODELS[model].size;
    placed(
      `playground-bed-${side}-planting`,
      "kerb",
      vector((x[0] + x[1]) / 2, BED.height + 0.01 + size.y / 2, (z[0] + z[1]) / 2),
      size,
      vector(0, side === "west" ? 90 : 0, 0),
      { label: side === "north" ? "Kitchen garden planting" : "Herbs", model, role: null },
    );
  });

  // The climbing frame, in the middle: two towers on legs and a rope
  // bridge between them with its planks 0.9 m up. The race passes
  // under the bridge; a kart also fits under a tower, between its legs.
  // The north tower stands hard against the garden bed, so no kart gets
  // between them and its legs are well inside the sweep; the bridge is long
  // enough to leave as much room outside the line. The modelled frame
  // draws it all; the decks, legs, bridge, and slide are its solid parts.
  const FRAME = { deck: [0.8, 0.9] as Span, leg: 0.1, outside: 1.3, tower: 1.2, x: 23.3 };
  const bridgeZ: Span = [bedNorth + BED.deep + 0.05 + FRAME.tower, sweepAt(FRAME.x) + FRAME.outside];
  const towerX: Span = [FRAME.x - FRAME.tower / 2, FRAME.x + FRAME.tower / 2];
  const CLIMBING = COURSE_MODELS["climbing-frame"].size;
  // Its box runs from the north tower's north edge, the slide's foot south (+z).
  placed("playground-climbing-frame", "kerb", vector(FRAME.x, CLIMBING.y / 2, bridgeZ[0] - FRAME.tower + 3.625), CLIMBING, ZERO, {
    label: "Climbing frame",
    model: "climbing-frame",
    role: null,
  });
  (
    [
      ["north", [bridgeZ[0] - FRAME.tower, bridgeZ[0]]],
      ["south", [bridgeZ[1], bridgeZ[1] + FRAME.tower]],
    ] as const
  ).forEach(([side, z]) => {
    box(`playground-tower-${side}`, "timber", towerX, FRAME.deck, z, {
      label: "Climbing frame tower, high enough to drive under",
      overhead: true,
      part: true,
    });
    towerX.forEach((x, column) => {
      z.forEach((at, rowOf) => {
        const legX: Span = column === 0 ? [x, x + FRAME.leg] : [x - FRAME.leg, x];
        const legZ: Span = rowOf === 0 ? [at, at + FRAME.leg] : [at - FRAME.leg, at];
        box(`playground-tower-${side}-leg-${column * 2 + rowOf + 1}`, "timber", legX, [0, FRAME.deck[0]], legZ, { label: "Tower leg", part: true });
      });
    });
  });
  box("playground-bridge", "timber", [FRAME.x - 0.4, FRAME.x + 0.4], [FRAME.deck[0] - 0.04, FRAME.deck[1] - 0.04], bridgeZ, {
    label: "Rope bridge, 0.9 m up: the race passes under it",
    overhead: true,
    part: true,
  });
  // Its slide, down from the south tower into the sandpit.
  slope("playground-slide", "steel", "z", { at: bridgeZ[1] + FRAME.tower, y: FRAME.deck[1] }, { at: SLIDE_FOOT, y: 0.05 }, [FRAME.x - 0.3, FRAME.x + 0.3], {
    label: "Slide",
    part: true,
    role: "solid-obstacle",
  });

  // The swing set, between the climbing frame and the way out. Its beam
  // runs east-west, so its seats swing north-south: clear of both
  // footpaths, and end-on to the way out. The race runs its length, in
  // between the legs of one A-frame, under three seats 0.45 m up, and out
  // between the legs of the other. The modelled swing set draws it all; its
  // four legs are its solid parts. The seats hang still; they do not swing.
  const SWINGS = { beam: 2.1, leg: 0.12, splay: 1, x: [18.9, 21.9] as Span };
  const SWING_SET = COURSE_MODELS["swing-set"].size;
  placed("playground-swing-set", "kerb", vector((SWINGS.x[0] + SWINGS.x[1]) / 2, SWING_SET.y / 2, EXIT.z), SWING_SET, ZERO, {
    label: "Swing set",
    model: "swing-set",
    role: null,
  });
  SWINGS.x.forEach((x, end) => {
    for (const [side, lean] of [["north", -1], ["south", 1]] as const) {
      placed(
        `playground-swing-leg-${end === 0 ? "west" : "east"}-${side}`,
        "timber",
        { x, y: SWINGS.beam / 2, z: EXIT.z + (lean * SWINGS.splay) / 2 },
        { x: SWINGS.leg, y: Math.hypot(SWINGS.beam, SWINGS.splay), z: SWINGS.leg },
        { x: -lean * degrees(Math.atan2(SWINGS.splay, SWINGS.beam)), y: 0, z: 0 },
        { label: "Swing set leg", part: true },
      );
    }
  });

  // A seesaw in the east part, one end down. Benches: one against the
  // north wall, looking over the garden bed at the swings, and one against
  // the south wall. Nothing stands north of the swings, where they swing.
  // The tilt about x puts the plank's south (+z) end down, as the modelled
  // seesaw's +z end is; the model draws the pivot and plank, its parts.
  const SEESAW = { length: 3, pivot: 0.45, tilt: 14, x: 27.7, z: 35.6 };
  const SEESAW_MODEL = COURSE_MODELS.seesaw.size;
  placed("playground-seesaw-model", "kerb", vector(SEESAW.x, SEESAW_MODEL.y / 2, SEESAW.z), SEESAW_MODEL, ZERO, {
    label: "Seesaw",
    model: "seesaw",
    role: null,
  });
  box("playground-seesaw-pivot", "timber", [SEESAW.x - 0.15, SEESAW.x + 0.15], [0, SEESAW.pivot], [SEESAW.z - 0.1, SEESAW.z + 0.1], { label: "Seesaw pivot", part: true });
  placed(
    "playground-seesaw",
    "timber",
    { x: SEESAW.x, y: SEESAW.pivot + THIN / 2, z: SEESAW.z },
    { x: 0.24, y: THIN, z: SEESAW.length },
    { x: SEESAW.tilt, y: 0, z: 0 },
    { label: "Seesaw plank", part: true },
  );
  bench("playground-bench-north", PLAYGROUND.z[0] + 0.17, 20.6, "x");
  bench("playground-bench-south", PLAYGROUND.z[1] - 0.35, 25.6, "x");

  // The kids' arrows, trailed on the earth in powdered chalk, white as
  // their chalk marks on paving are: one off the lane, one before the bridge.
  (
    [
      [{ x: sweepFrom.x, z: sweepFrom.z }, 45],
      [{ x: FRAME.x + 1.6, z: sweepAt(FRAME.x + 1.6) }, 22],
    ] as const
  ).forEach(([at, south], arrow) =>
    // `south`: how far the arrow points south of west, in degrees.
    chalkArrow(`playground-arrow-${arrow + 1}`, at, 180 + south, [["north", 1], ["south", -1]], "Arrow of powdered chalk"),
  );

  // ------------------------------------------------------------- 3 The Long Table
  // The market hall: open sides, a flat roof on posts, and its supper
  // tables standing down the middle on their own trestles. The kids' only
  // work is the ramp leaned against the tables' end. Up the ramp, along the
  // table tops with nothing to stop a kart falling off, and off the far
  // end into the square. The floor either side is the other way through,
  // under the benches, and a kart can cross from one side to the other
  // under the tables, between their trestles.
  const HALL = { roof: 3, x: [-10, 14], z: [29.2, 38.8] } as const;
  const HEDGE = { height: 1, thick: 0.6 };
  const POST = 0.1;
  /** The hall's sides stand flush with the inner faces of its posts. */
  const face = { east: HALL.x[1] - POST, north: HALL.z[0] + POST, south: HALL.z[1] - POST };
  const BAY = 2.4;
  // Each post shows one of its four faces to the hall, in a fixed, mixed
  // order: the top two bits of a small running sum.
  let turn = 5;
  const hallPost = (name: string, x: number, z: number) => {
    turn = (turn * 13 + 7) % 64;
    placed(`hall-post-${name}`, "kerb", vector(x, HALL.roof / 2, z), COURSE_MODELS["hall-post"].size, vector(0, 90 * (turn >> 4), 0), {
      label: "Hall post",
      model: "hall-post",
    });
  };
  for (let bay = 0; HALL.x[0] + bay * BAY <= HALL.x[1] + 0.01; bay += 1) {
    hallPost(`north-${bay + 1}`, HALL.x[0] + bay * BAY, HALL.z[0]);
    hallPost(`south-${bay + 1}`, HALL.x[0] + bay * BAY, HALL.z[1]);
  }
  // The east end has two more posts, in its hedges. The west end has none:
  // the floor's two ways out pass where they would stand.
  hallPost("east-1", HALL.x[1], EXIT.z - BAY);
  hallPost("east-2", HALL.x[1], EXIT.z + BAY);
  box("hall-roof", "obstacleBlock", [HALL.x[0] - 0.5, HALL.x[1] + 0.5], [HALL.roof, HALL.roof + 0.15], [HALL.z[0] - 0.5, HALL.z[1] + 0.5], {
    kit: "hall",
    label: "Market hall roof",
    overhead: true,
  });
  // Five lamps hang down the hall's middle, every other bay, on short drops
  // from the underside of the beams across it, 0.25 m below the roof: above
  // the chase camera of a kart on the Long Table, in the air or not.
  const LAMP = COURSE_MODELS["pendant-lamp"].size;
  [-7.6, -2.8, 2, 6.8, 11.6].forEach((x, index) => {
    placed(`hall-lamp-${index + 1}`, "kerb", vector(x, HALL.roof - 0.25 - LAMP.y / 2, EXIT.z), LAMP, ZERO, {
      label: "Pendant lamp, off by day",
      model: "pendant-lamp",
      role: null,
    });
  });
  // Planter hedges close both long sides: people see over them, karts do
  // not. A wicket gate in each, hung on the hall's post beside it and left
  // off its latch: it rests shut, and a kart's hit swings it outward. The
  // east end's hedges run on to the walls of the way in from the playground;
  // the west end is open to the square. Each hedge is one solid, drawn as
  // the privet clipped over it and the troughs it grows in, set end to end.
  const TROUGH = {
    240: COURSE_MODELS["planter-trough-240"].size,
    140: COURSE_MODELS["planter-trough-140"].size,
    80: COURSE_MODELS["planter-trough-80"].size,
    50: COURSE_MODELS["planter-trough-50"].size,
  };
  /** The privet's foot, about level with the troughs' soil. */
  const PRIVET = 0.3;
  /** A hedge, and its troughs from `from` along x, or along z at the east end. */
  function planterHedge(id: string, x: Span, z: Span, from: number, troughs: readonly (keyof typeof TROUGH)[]) {
    const label = "Planter hedge";
    box(id, "verge", x, [0, HEDGE.height], z, { label, part: true });
    box(`${id}-privet`, "hedge", x, [PRIVET, HEDGE.height], z, { label: "Clipped privet", role: null });
    const alongX = x[1] - x[0] > z[1] - z[0];
    let start = from;
    troughs.forEach((length, index) => {
      const size = TROUGH[length];
      const middle = start + size.x / 2;
      // Every other one is turned end for end, so a row does not repeat.
      const yaw = (alongX ? 0 : 90) + (index % 2) * 180;
      const at = alongX ? vector(middle, size.y / 2, (z[0] + z[1]) / 2) : vector((x[0] + x[1]) / 2, size.y / 2, middle);
      placed(`${id}-trough-${index + 1}`, "kerb", at, size, vector(0, yaw, 0), { label: "Planter trough", model: `planter-trough-${length}`, role: null });
      start += size.x;
    });
  }
  const WICKET = { gap: 0.01, jamb: COURSE_MODELS["wicket-jamb"].size, leaf: COURSE_MODELS["wicket-gate"].size };
  /** From the hedge's end to the hall's post: the latch post, a gap, the leaf, and a gap. */
  const GATEWAY = WICKET.jamb.x + WICKET.leaf.x + 2 * WICKET.gap;
  // Both gates hang on the sixth pair of posts, to the east of each, so
  // their hinges are at their west ends. A kart comes down the hall from the
  // east: one sliding along a hedge meets a gate's free end first, and the
  // light leaf gives and turns it back in along itself to the post (at 8 m/s
  // and 20° to the hedge it loses about 1 m/s). Hung at its near end, the
  // leaf let the kart's nose in onto the latch post, which stopped it dead.
  // To go out, a kart drives at a gate square.
  const hung = HALL.x[0] + 5 * BAY;
  const ends: Span = [HALL.x[0] - 0.5, HALL.x[1] + 0.5];
  const gateway: Span = [hung + POST, hung + POST + GATEWAY];
  const northHedge: Span = [face.north - HEDGE.thick, face.north];
  const southHedge: Span = [face.south, face.south + HEDGE.thick];
  for (const [side, hedge] of [["north", northHedge], ["south", southHedge]] as const) {
    // The gate's post fills the hall's side of the gap after the last trough.
    planterHedge(`hall-hedge-${side}-west`, [ends[0], gateway[0]], hedge, ends[0], [50, 240, 240, 240, 240, 240]);
    planterHedge(`hall-hedge-${side}-east`, [gateway[1], ends[1]], hedge, gateway[1], [140, 240, 240, 240, 240, 50]);
  }
  const eastHedge: Span = [face.east, face.east + HEDGE.thick];
  planterHedge("hall-hedge-east-north", eastHedge, [face.north, EXIT.z - EXIT.half], face.north, [240, 80]);
  planterHedge("hall-hedge-east-south", eastHedge, [EXIT.z + EXIT.half, face.south], EXIT.z + EXIT.half, [80, 240]);
  // Each gate's latch post and its leaf's solid are flush with the hedge's
  // face on the hall's side, so a kart sliding along a shut one meets no
  // pocket. Each leaf shows the hall its laths' fronts and has its strap
  // hinges outside, on the side it opens to: the south one is the model
  // turned half round, hung on its right, and the north one stands unturned
  // and is hung on its left, so it is drawn as the model's mirror image.
  for (const [name, flush, out, turn, hinge] of [
    ["north", face.north, -1, ZERO, "left"],
    ["south", face.south, 1, vector(0, 180, 0), "right"],
  ] as const) {
    const { gap, jamb, leaf } = WICKET;
    // The latch post is the one model either side, turned so its keeper
    // faces the leaf.
    placed(`hall-wicket-${name}-jamb`, "kerb", vector(gateway[1] - jamb.x / 2, jamb.y / 2, flush + (out * jamb.z) / 2), jamb, vector(0, 180, 0), {
      label: "Wicket gate's latch post",
      model: "wicket-jamb",
    });
    // Timber: it sounds as wood, and the editor shows its box. Its solid is
    // as thick as a solid must be, behind its laths' fronts. Open, it lies
    // along the hedge's end beside the post.
    placed(`hall-wicket-${name}`, "timber", vector(gateway[0] + gap + leaf.x / 2, leaf.y / 2, flush + (out * leaf.z) / 2), leaf, turn, {
      door: { hinge, opens: "back", stop: 90, type: { id: "door.wicket-gate", version: 1 } },
      label: "Wicket gate, off its latch",
    });
  }

  // The deck: six tables as the hall keeps them, three abreast and two long,
  // each 3.6 m by 0.9 m with its top 0.76 m up on two folding trestles of
  // its own. Six karts wide, and no edge to it.
  const TABLE = { length: 3.6, top: 0.76, trestle: { depth: 0.4, inset: 0.54 }, width: 0.9 };
  /** The deck and the ramp are each two tables long. */
  const RUN = 2 * TABLE.length;
  const DECK = {
    // 4.6 m of open floor lies between the way in and the ramp's foot, room
    // to line up for it or to go round it.
    x: [-5, -5 + RUN] as Span,
    z: [EXIT.z - 1.5 * TABLE.width, EXIT.z + 1.5 * TABLE.width] as Span,
  };
  // Two models draw the deck and the ramp, over the solids a kart meets.
  for (const [model, label, at] of [
    ["table-deck", "The Long Table", DECK.x[0]],
    ["table-ramp", "The Long Table's ramp", DECK.x[1]],
  ] as const) {
    const size = COURSE_MODELS[model].size;
    placed(`hall-${model}`, "kerb", vector(at + size.x / 2, size.y / 2, EXIT.z), size, ZERO, { label, model, role: null });
  }
  box("hall-deck", "timber", DECK.x, [TABLE.top - THIN, TABLE.top], DECK.z, {
    label: "The Long Table: six table tops",
    part: true,
    role: "drivable-surface",
  });
  // Four rows of trestles stand across the whole deck, so a kart crosses
  // under it between them, never along it. Behind the last row, empty crates
  // packed under the tables' edge carry the ramp's top end.
  const { depth, inset } = TABLE.trestle;
  [inset, TABLE.length - inset, TABLE.length + inset, RUN - inset].forEach((at, index) => {
    const last = index === 3;
    const x = DECK.x[0] + at;
    box(`hall-deck-trestles-${index + 1}`, "timber", [x - depth / 2, last ? DECK.x[1] : x + depth / 2], [0, TABLE.top - THIN], DECK.z, {
      label: last ? "The tables' trestles, and empty apple crates under the ramp's top end" : "The tables' trestles",
      part: true,
    });
  });
  // The ramp: six more tops lifted off their trestles and laid end to end in
  // three rows from the floor to the deck's east edge, propped on empty
  // apple crates borrowed after market. At 6° a kart at full speed stays on
  // it; at 12° it bounced off the foot and flew off the top.
  const RAMP_FOOT = DECK.x[1] + RUN;
  slope("hall-ramp", "timber", "x", { at: DECK.x[1], y: TABLE.top }, { at: RAMP_FOOT, y: 0 }, DECK.z, {
    label: "Ramp: six table tops off their trestles",
    part: true,
  });
  const rampTop = (x: number) => (TABLE.top * (RAMP_FOOT - x)) / RUN;
  for (let index = 0; ; index += 1) {
    const from = DECK.x[1] + index * 1.2;
    const height = rampTop(from + 1.2) - THIN - 0.01;
    if (height < 0.08) break;
    box(`hall-ramp-crates-${index + 1}`, "timber", [from, from + 1.2], [0, height], DECK.z, {
      label: "Empty apple crates propping the ramp",
      part: true,
    });
  }
  // The trestles those six tops came off, folded against the hedge.
  const TRESTLES = COURSE_MODELS["folded-trestles"].size;
  placed("hall-spare-trestles", "kerb", vector(3.65, TRESTLES.y / 2, face.north + TRESTLES.z / 2), TRESTLES, ZERO, {
    label: "Twelve spare trestles, folded",
    model: "folded-trestles",
  });
  // The kids' chalk arrow at the ramp's foot.
  chalkArrow("hall-arrow", { x: RAMP_FOOT + 1, z: EXIT.z }, 180, [["north", 1], ["south", -1]]);
  // What was left on the tables: crockery a kart knocks off, pushed to the
  // tables' outer edges. A lane 2 m wide runs clear down the middle.
  type Crock = readonly [kind: "bowl" | "cup" | "jug" | "plates" | "pot", along: number, across: number];
  const CROCKERY: readonly Crock[] = [
    ["plates", 0.65, -1.14],
    ["cup", 0.92, 1.21],
    ["cup", 1.02, 1.09],
    ["jug", 1.65, -1.17],
    ["bowl", 2.12, 1.16],
    ["cup", 2.65, -1.2],
    ["pot", 3.12, 1.16],
    ["cup", 3.28, 1.2],
    ["cup", 3.38, 1.08],
    ["bowl", 3.92, -1.14],
    ["plates", 4.52, 1.16],
    ["jug", 4.92, 1.15],
    ["cup", 5.32, -1.08],
    ["cup", 5.42, -1.21],
    ["bowl", 5.98, -1.15],
    ["pot", 6.38, 1.15],
    ["plates", 6.78, -1.13],
  ];
  // Each is its loose type's model's size, so it is drawn as that model
  // (course-moving-models.ts).
  const CROCK = { bowl: "bowl", cup: "cup", jug: "jug", pot: "teapot" } as const;
  // Plates stand in stacks of two or three.
  const PLATES = [2, 3, 2] as const;
  let stack = 0;
  CROCKERY.forEach(([kind, along, across], index) => {
    const plates = kind === "plates" ? PLATES[stack++]! : 0;
    const type = kind === "plates" ? (`plates-${plates as 2 | 3}` as const) : CROCK[kind];
    const { x: width, y: height } = COURSE_MODELS[`crock-${type}`].size;
    const x = DECK.x[1] - along;
    const z = EXIT.z + across;
    box(`hall-crockery-${index + 1}`, "line", [x - width / 2, x + width / 2], [TABLE.top, TABLE.top + height], [z - width / 2, z + width / 2], {
      label: plates ? `Left on the table: ${plates} plates` : `Left on the table: ${kind}`,
      loose: type,
    });
  });
  // The tables' benches, stood across the side aisles, alternately out
  // from the deck and out from the hedge. A kart goes under a bench, between
  // its legs (1.6 m apart, 0.35 m of headroom), or round its end: the floor
  // is the safe way through, and the slower one for having to go round the
  // ramp.
  [8, 4.4, 0.8, -2.8].forEach((x, index) => {
    const fromDeck = index % 2 === 0;
    bench(`hall-bench-north-${index + 1}`, x, fromDeck ? DECK.z[0] - BENCH.length : face.north);
    bench(`hall-bench-south-${index + 1}`, x, fromDeck ? face.south - BENCH.length : DECK.z[1]);
  });
  // Handcarts parked in the east corners with the cleared cloths, and the
  // clock turret outside the corner nearest the square.
  const HANDCART = COURSE_MODELS.handcart.size;
  for (const [name, z, yaw] of [
    ["north", face.north + 0.2 + HANDCART.z / 2, 0],
    ["south", face.south - 0.2 - HANDCART.z / 2, 180],
  ] as const) {
    placed(`hall-handcart-${name}`, "kerb", vector(12.6, HANDCART.y / 2, z), HANDCART, vector(0, yaw, 0), { label: "Handcart", model: "handcart" });
  }
  // It stands over the roofs, 12 m to its finial, one dial to the square
  // and the other back along the hall.
  const TURRET = { height: 12, width: 2.6 };
  placed(
    "hall-clock-turret",
    "obstacleBlock",
    vector(HALL.x[0] + TURRET.width / 2, TURRET.height / 2, face.north - HEDGE.thick - TURRET.width / 2),
    vector(TURRET.width, TURRET.height, TURRET.width),
    vector(0, 90, 0),
    { kit: "turret", label: "Clock turret" },
  );

  // ------------------------------------------------------------- 4 The carousel
  // The square. One long left-hand bend half way round the lime: its round
  // stone seat is the inside, an arc of apple crates the kids set out is the
  // outside, and the lane between is 4.4 m wide. A kart lands
  // off the Long Table with the bend already starting.
  const LIME = { x: -16, z: 38.25 };
  const SEAT = 2.4;
  /**
   * How far out the crates stand. At 5.25 m, and at 6 m, the Handling Kart
   * on full lock at 8 m/s still met them; this leaves it room up to about
   * 10 m/s, and above that it runs wide.
   */
  const ARC = 6.85;
  const CRATE = { height: 0.3, thick: 0.36 };
  /** A point round the lime: 0° is north of it, 90° west, 180° south. */
  const about = (radius: number, angle: number): Point => ({
    x: LIME.x - radius * Math.sin(radians(angle)),
    z: LIME.z - radius * Math.cos(radians(angle)),
  });
  // The square's crates are lugs from the orchard, full of fruit, each
  // drawn over its solid: red apples, green, or russets.
  const LUG = COURSE_MODELS["lug-red-apples"].size;
  const LUG_KINDS = ["lug-red-apples", "lug-green-apples", "lug-russets"] as const;
  type Lug = { model: (typeof LUG_KINDS)[number]; turned: boolean };
  /**
   * A run of lugs set down one after another, from its own seed: each of
   * a kind other than the last one's, the less used of those two once it
   * is two behind, and about half turned end for end, never three in a
   * row alike.
   */
  function lugs(seed: string, count: number) {
    const next = random(hashString(seed));
    const used = LUG_KINDS.map(() => 0);
    const run: Lug[] = [];
    for (let k = 0; k < count; k++) {
      const [one, other] = [0, 1, 2].filter((kind) => LUG_KINDS[kind] !== run[k - 1]?.model) as [number, number];
      const kind = Math.abs(used[one]! - used[other]!) > 1 ? (used[one]! < used[other]! ? one : other) : next() < 0.5 ? one : other;
      used[kind]! += 1;
      const turned = k >= 2 && run[k - 1]!.turned === run[k - 2]!.turned ? !run[k - 1]!.turned : next() < 0.5;
      run.push({ model: LUG_KINDS[kind]!, turned });
    }
    return run;
  }
  /**
   * A row of apple crates from one point to another, its body to the side
   * `out` points: one solid, drawn as it is or, given its lugs, by them,
   * end to end over it, the first and last flush with its ends and the
   * gaps between them equal.
   */
  function crates(id: string, from: Point, to: Point, out: Point, row: Lug[] = []) {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const along = { x: (to.x - from.x) / length, z: (to.z - from.z) / length };
    // `out` squared off to the row, so the face a kart meets is the line given.
    const side = Math.sign(out.x * -along.z + out.z * along.x) || 1;
    const normal = { x: -along.z * side, z: along.x * side };
    const centre = {
      x: (from.x + to.x) / 2 + (normal.x * CRATE.thick) / 2,
      z: (from.z + to.z) / 2 + (normal.z * CRATE.thick) / 2,
    };
    const yaw = degrees(Math.atan2(-along.z, along.x));
    placed(
      id,
      "timber",
      { x: centre.x, y: CRATE.height / 2, z: centre.z },
      { x: length, y: CRATE.height, z: CRATE.thick },
      { x: 0, y: yaw, z: 0 },
      // Rough slatted wood: rubbing along it costs speed.
      { friction: 2, label: "Apple crates", part: row.length > 0 },
    );
    // Each lug stands on the ground, its fruit heaped 4 cm above the solid.
    const gap = row.length > 1 ? (length - row.length * LUG.x) / (row.length - 1) : 0;
    row.forEach(({ model, turned }, k) => {
      const u = row.length > 1 ? (LUG.x - length) / 2 + k * (LUG.x + gap) : 0;
      placed(
        `${id}-lug-${k + 1}`,
        "kerb",
        { x: centre.x + u * along.x, y: LUG.y / 2, z: centre.z + u * along.z },
        LUG,
        { x: 0, y: turned ? (yaw > 0 ? yaw - 180 : yaw + 180) : yaw, z: 0 },
        { label: "Lug of apples", model, role: null },
      );
    });
  }
  park("square-lime", "shade-tree", LIME);
  // The seat's solid is the round post; the modelled seat draws it.
  post("square-lime-seat", "kerb", LIME, SEAT, 0.45, { label: "The lime's round stone seat", part: true, round: true });
  const SEAT_MODEL = COURSE_MODELS["lime-seat"].size;
  placed("square-lime-seat-stones", "kerb", { x: LIME.x, y: SEAT_MODEL.y / 2, z: LIME.z }, SEAT_MODEL, ZERO, {
    label: "The lime's round stone seat",
    model: "lime-seat",
    role: null,
  });
  // One run of lugs from the hall's north aisle round the arc and back
  // east (seven in, thirty round, eight out), so the rows' ends and the
  // arc's differ too, and another for the gap's four.
  const chain = lugs("square-crates", 7 + 30 + 8);
  // The arc: thirty crates set down in echelon, each turned so its far end
  // stands in toward the lime. A kart that tries to slide round the outside
  // meets one slanting face after another: each turns it back into the lane
  // and takes some of its speed, and none stops it dead. A kart that keeps
  // to the lane never touches.
  const IN = [0.14, 0.11, 0.16, 0.12];
  const OUT = [0.11, 0.13, 0.09, 0.12];
  for (let angle = 0; angle < 180; angle += 6) {
    const crate = angle / 6;
    const middle = about(1, angle + 3);
    crates(
      `square-arc-${crate + 1}`,
      about(ARC + OUT[crate % 4], angle),
      about(ARC - IN[crate % 4], angle + 6.4),
      { x: middle.x - LIME.x, z: middle.z - LIME.z },
      [chain[7 + crate]!],
    );
  }
  // A row funnels the hall's north aisle in to the arc, a row runs on east
  // from its end to the way up to the roofs, and a row closes the gap
  // between the hall and the lime.
  crates("square-crates-in", { x: HALL.x[0] - 0.5, z: face.north }, about(ARC, 0), { x: -1, z: -1 }, chain.slice(0, 7));
  crates("square-crates-out", about(ARC, 180), { x: HALL.x[0] + 0.6, z: LIME.z + ARC }, { x: 0, z: 1 }, chain.slice(37));
  crates(
    "square-crates-gap",
    { x: HALL.x[0] - 0.5, z: face.south + HEDGE.thick },
    about(SEAT - 0.05, -90),
    { x: 0, z: 1 },
    lugs("square-crates-gap", 4),
  );
  // The kids chalked arrows on the paving round the lime, where the way
  // on is not plain: three on the racing line 4.6 m out, at 25°, 90°, and
  // 155°, each a 1 m shaft along the way round with its head at the
  // leading end; the lime is on each arrow's left.
  const RACING_LINE = 4.6;
  [25, 90, 155].forEach((angle, arrow) =>
    chalkArrow(`square-arrow-${arrow + 1}`, about(RACING_LINE, angle), 180 + angle, [["inside", -1], ["outside", 1]]),
  );
  // The terrace along the square's west side, a kit house row, its front
  // doors onto the square: its front where the house fronts have always
  // stood, 1 m in from the cells' edge, its back on the strip of ground
  // laid west of them.
  const westRowFront = GROUND.x[0] + 1;
  placed(
    "square-houses-west",
    "obstacleBlock",
    { x: westRowFront - 3.6, y: EAVES / 2, z: 37 },
    { x: 26, y: EAVES, z: 7.2 },
    { x: 0, y: 90, z: 0 },
    { kit: "house-row", label: "Terrace, west side of the square" },
  );
  // Along the terrace's front, what the people who live there keep there,
  // against the wall: each thing beside a door or on blank wall, never
  // across a door, a downpipe, or a window where it would cover the glass.
  // The kit plans the row's front doors at z 27.4, 31.6, 36.25, 41.8, and
  // 48.4, its ground-floor windows at 25.75, 29.05, 33.7, 37.75, 40.15,
  // 43.45, and 46.3, and downpipes at 30.4 and 44.8. Where the arc comes
  // nearest, 0.7 m from the wall (z 35 to 41.5), nothing is deeper than a
  // pot's 0.5 m. At a yaw of 90° a model's front (+Z) faces east; `out` is
  // its center's distance from the wall.
  const TERRACE_PROPS = {
    "bicycle-a": "Bicycle",
    "bicycle-b": "Bicycle",
    "climbing-rose": "Climbing rose",
    "notice-board": "Notice board",
    "pot-geraniums": "Geraniums in a pot",
    "tub-lavender": "Lavender in a half barrel",
  } as const;
  const TERRACE: Array<[id: string, model: keyof typeof TERRACE_PROPS, z: number, yaw: number, out: number]> = [
    // The village's notice board, 5 cm clear of the wall, at the end people
    // coming in past the market hall reach first.
    ["notice-board", "notice-board", 24.65, 90, 0.13],
    ["lavender-1", "tub-lavender", 26.52, 35, 0.35],
    ["geraniums-1", "pot-geraniums", 28.18, 20, 0.25],
    ["rose-1", "climbing-rose", 32.66, 90, 0.15],
    ["bicycle-1", "bicycle-a", 34.75, 90, 0.25],
    ["geraniums-2", "pot-geraniums", 36.99, 150, 0.25],
    ["geraniums-3", "pot-geraniums", 37.42, -95, 0.25],
    ["bicycle-2", "bicycle-b", 39.15, 90, 0.25],
    ["lavender-2", "tub-lavender", 42.67, -155, 0.35],
    ["rose-2", "climbing-rose", 47.345, 90, 0.15],
    ["geraniums-4", "pot-geraniums", 49.2, 75, 0.25],
  ];
  // What a kart can touch of each, in the model's own frame, from its mesh:
  // a pot or a tub by its rim, not its leaves or flowers; a bicycle from the
  // wall out to its tires, as long as they are and as tall as its saddle,
  // and its lower pedal standing out past them; each of the board's posts,
  // 89 by 96 mm, as thick as a solid must be; and the rose's canes below
  // 0.4 m, back to the wall.
  type TerraceSolid = { finish: Finish; height: number; name: string } & ({ radius: number } | { x: Span; z: Span });
  const bicycleSolid = (saddle: number): TerraceSolid[] => [
    { finish: "steel", height: saddle, name: "frame", x: [-0.866, 0.866], z: [-0.25, 0.11] },
    { finish: "steel", height: 0.3, name: "pedal", x: [-0.205, -0.105], z: [0.11, 0.25] },
  ];
  const TERRACE_SOLIDS: Record<keyof typeof TERRACE_PROPS, TerraceSolid[]> = {
    "bicycle-a": bicycleSolid(0.944),
    "bicycle-b": bicycleSolid(0.899),
    "climbing-rose": [{ finish: "timber", height: 0.4, name: "canes", x: [-0.083, 0.097], z: [-0.15, -0.002] }],
    "notice-board": [-0.4515, 0.4515].map((x, k) => ({
      finish: "timber",
      height: 1.841,
      name: `post-${k + 1}`,
      x: [x - THIN / 2, x + THIN / 2],
      z: [-0.007 - THIN / 2, -0.007 + THIN / 2],
    })),
    "pot-geraniums": [{ finish: "kerb", height: 0.3, name: "pot", radius: 0.17 }],
    "tub-lavender": [{ finish: "timber", height: 0.4, name: "tub", radius: 0.275 }],
  };
  /** A thing kept against a house's front, over its solid parts (TERRACE_SOLIDS), turned `yaw` about its middle. */
  function wallThing(id: string, model: keyof typeof TERRACE_PROPS, { x, z }: Point, yaw: number) {
    const size = COURSE_MODELS[model].size;
    const label = TERRACE_PROPS[model];
    placed(id, "kerb", { x, y: size.y / 2, z }, size, { x: 0, y: yaw, z: 0 }, { label, model, role: null });
    for (const solid of TERRACE_SOLIDS[model]) {
      const partId = `${id}-${solid.name}`;
      if ("radius" in solid) {
        post(partId, solid.finish, { x, z }, solid.radius, solid.height, { label, part: true, round: true });
        continue;
      }
      // The box's middle, turned with the model.
      const [u, v] = [(solid.x[0] + solid.x[1]) / 2, (solid.z[0] + solid.z[1]) / 2];
      const [cos, sin] = [Math.cos(radians(yaw)), Math.sin(radians(yaw))];
      placed(
        partId,
        solid.finish,
        { x: x + u * cos + v * sin, y: solid.height / 2, z: z - u * sin + v * cos },
        { x: solid.x[1] - solid.x[0], y: solid.height, z: solid.z[1] - solid.z[0] },
        { x: 0, y: yaw, z: 0 },
        { label, part: true },
      );
    }
  }
  for (const [id, model, z, yaw, out] of TERRACE) wallThing(`square-terrace-${id}`, model, { x: westRowFront + out, z }, yaw);
  // The village pump in the square's south-west corner, its back to the
  // terrace on the blank wall between the downpipe at z 44.8 and the
  // window at 46.3, its spout east over the trough, which lies along the
  // wall 5 cm in front of the pump's column. The column and its plinth
  // are stone to a kart.
  const PUMP = COURSE_MODELS["village-pump"].size;
  const PUMP_Z = 45.5;
  const STONE_TROUGH = COURSE_MODELS["stone-trough"].size;
  placed("square-pump", "kerb", { x: westRowFront + PUMP.z / 2, y: PUMP.y / 2, z: PUMP_Z }, PUMP, vector(0, 90, 0), {
    label: "Village pump",
    model: "village-pump",
    role: null,
  });
  // In the model's own frame the solid is x ±0.15, y 0 to 1.2, z −0.40 to −0.10.
  box("square-pump-column", "kerb", [westRowFront + 0.05, westRowFront + 0.35], [0, 1.2], [PUMP_Z - 0.15, PUMP_Z + 0.15], {
    label: "Village pump",
    part: true,
  });
  placed("square-trough", "kerb", { x: westRowFront + 0.4 + STONE_TROUGH.z / 2, y: STONE_TROUGH.y / 2, z: PUMP_Z }, STONE_TROUGH, vector(0, 90, 0), {
    label: "Stone trough",
    model: "stone-trough",
  });

  // ------------------------------------------------------------- 5 The roofs
  // Two workshops end to end, south of the playground, with flat roofs the
  // village works on: garden beds, solar panels, a water tank. They are
  // still being fitted out, so there is a scaffold ramp for wheelbarrows up
  // the north side of the first, long and gentle, and a clear lane along
  // the roofs' north edge. Nothing joins the two across the ginnel between
  // them, and the roofs have no kerbs or rails yet: every edge is an open
  // drop. The kids have propped two doors at the ginnel's edge: up the ramp,
  // along the lane, and off the doors over the ginnel onto the second roof.
  // It is the only way across. Too slow, and a kart drops into the ginnel.
  const ROOF = { height: 2.6, z: [43.2, 56] as Span };
  const CLIMB = { x: [-3, 20] as Span, z: [43.2, 45.6] as Span };
  const GINNEL: Span = [40, 42];
  const WORKSHOP_B: Span = [GINNEL[1], 72];
  const roofTop: Span = [ROOF.height - THIN, ROOF.height];
  /**
   * A workshop block: the kit's workshop, solid to just under its roof, its
   * doors facing south onto the yard and its felt roof and capping hidden
   * under the driven roof, laid in slabs no longer than 13 m. The kit plans
   * it from its ID: `workshop-a-west-block`'s hopper pipe stands at its
   * back wall's east end, under the top of the scaffold ramp.
   */
  function workshop(id: string, x: Span, z: Span) {
    box(`${id}-block`, "kerb", x, [0, roofTop[0]], z, { kit: "workshop", label: "Workshop" });
    const columns = Math.ceil((x[1] - x[0]) / 13);
    for (let column = 0; column < columns; column += 1) {
      const from = x[0] + ((x[1] - x[0]) * column) / columns;
      const to = x[0] + ((x[1] - x[0]) * (column + 1)) / columns;
      box(`${id}-roof-${column + 1}`, "asphalt", [from, to], roofTop, z, {
        category: "surface",
        label: "Workshop roof",
        role: "drivable-surface",
      });
    }
  }
  // The first workshop is L-shaped, with the ramp in its notch.
  workshop("workshop-a-west", [CLIMB.x[0], CLIMB.x[1]], [CLIMB.z[1], ROOF.z[1]]);
  workshop("workshop-a-east", [CLIMB.x[1], GINNEL[0]], ROOF.z);
  workshop("workshop-b", WORKSHOP_B, ROOF.z);
  // On the workshops' paved apron, south of their doors and clear of them,
  // what they work with: timber against the first's blank wall, a stack of
  // new lugs against the second part's, and empty crates by the crate
  // shop's last doors, two side by side and one on top.
  const TIMBER_STACK = COURSE_MODELS["timber-stack"].size;
  placed("workshops-apron-timber-stack", "kerb", vector(13.3, TIMBER_STACK.y / 2, ROOF.z[1] + 0.05 + TIMBER_STACK.z / 2), TIMBER_STACK, ZERO, {
    label: "Stack of timber by the workshop",
    model: "timber-stack",
  });
  const APRON_LUGS = COURSE_MODELS["lug-stack"].size;
  placed("workshops-apron-lug-stack", "kerb", vector(31.2, APRON_LUGS.y / 2, ROOF.z[1] + 0.05 + APRON_LUGS.z / 2), APRON_LUGS, ZERO, {
    label: "Stack of new lugs by the workshop",
    model: "lug-stack",
  });
  const EMPTY_CRATE = COURSE_MODELS["crate-empty"].size;
  const apronCrates: Array<[x: number, y: number, yaw: number]> = [
    [67.5, EMPTY_CRATE.y / 2, 0],
    [68.07, EMPTY_CRATE.y / 2, 180],
    [67.8, EMPTY_CRATE.y * 1.5, 7],
  ];
  apronCrates.forEach(([x, y, yaw], k) => {
    placed(`workshops-apron-crate-${k + 1}`, "kerb", vector(x, y, ROOF.z[1] + 0.05 + EMPTY_CRATE.z / 2), EMPTY_CRATE, vector(0, yaw, 0), {
      label: "Empty crate by the crate shop's doors",
      model: "crate-empty",
    });
  });
  // South of the square, a low yard wall from the west terrace's corner to
  // the first workshop's west wall, keeping the paving at the ramp's foot
  // from the orchard's grass, with a gap at its east end for the path down
  // to the workshops' apron. Three apple trees stand just behind it.
  const YARD_WALL = { height: 1, thick: 0.3 } as const;
  const yardWall = (id: string, x: Span, z: Span) =>
    box(id, "kerb", x, [0, YARD_WALL.height], z, { kit: "yard-wall", label: "Yard wall" });
  yardWall("square-south-wall-return", [-24 - YARD_WALL.thick, -24], [50, 52 + YARD_WALL.thick]);
  yardWall("square-south-wall", [-24 - YARD_WALL.thick, -6], [52, 52 + YARD_WALL.thick]);
  yardWall("square-south-wall-end", [-4, CLIMB.x[0]], [52, 52 + YARD_WALL.thick]);
  (
    [
      [-20.5, 54.4, 211],
      [-15, 54.2, 74],
      [-9.5, 54.4, 302],
    ] as const
  ).forEach(([x, z, yaw], index) => park(`square-south-tree-${index + 1}`, "apple-tree", { x, z }, yaw));
  // The ramp is builders' scaffolding, not part of the building: the
  // village is fitting out the roofs, and soil, timber and panels go up by
  // wheelbarrow. Planks on steel tube, stood against the workshop's north
  // wall in bays, with a doubled toe board and two rails down its open
  // side. Its foot is packed up on stacked boards; further up it is open
  // underneath. The modelled ramp draws all of it, its foot at the ramp's
  // foot and its back against the wall; the planks, the toe board, the
  // outer uprights, and the packing are its solid parts.
  const climbAt = (x: number) => ((x - CLIMB.x[0]) / (CLIMB.x[1] - CLIMB.x[0])) * ROOF.height;
  const climbMiddle = (CLIMB.x[0] + CLIMB.x[1]) / 2;
  const SCAFFOLD_RAMP = COURSE_MODELS["scaffold-ramp"].size;
  placed("roofs-scaffold", "kerb", vector(climbMiddle, SCAFFOLD_RAMP.y / 2, CLIMB.z[1] - SCAFFOLD_RAMP.z / 2), SCAFFOLD_RAMP, ZERO, {
    label: "Scaffold ramp",
    model: "scaffold-ramp",
    role: null,
  });
  // The model's rails run this far above the planks; each outer upright rises 0.1 m past the top one.
  const SCAFFOLD = { bay: 2.3, rails: [0.55, 1.05], toe: 0.3 };
  const climbPitch = Math.atan2(ROOF.height, CLIMB.x[1] - CLIMB.x[0]);
  // The open side: the toe board stands on the planks' edge, the uprights just outside it.
  const toeZ: Span = [CLIMB.z[0], CLIMB.z[0] + THIN];
  /** A straight length running up beside the ramp, `above` the planks. */
  const alongRamp = (id: string, finish: Finish, x: Span, above: Span, z: Span, options: BoxOptions) => {
    const middle = (above[0] + above[1]) / 2;
    placed(
      id,
      finish,
      { x: (x[0] + x[1]) / 2 - Math.sin(climbPitch) * middle, y: climbAt((x[0] + x[1]) / 2) + Math.cos(climbPitch) * middle, z: (z[0] + z[1]) / 2 },
      { x: (x[1] - x[0]) / Math.cos(climbPitch), y: above[1] - above[0], z: z[1] - z[0] },
      { x: 0, y: 0, z: degrees(climbPitch) },
      options,
    );
  };
  (
    [
      [CLIMB.x[0], climbMiddle],
      [climbMiddle, CLIMB.x[1]],
    ] as const
  ).forEach((x, length) => {
    slope(`roofs-ramp-${length + 1}`, "timber", "x", { at: x[0], y: climbAt(x[0]) }, { at: x[1], y: climbAt(x[1]) }, CLIMB.z, {
      label: "Scaffold ramp, planked",
      part: true,
    });
    alongRamp(`roofs-ramp-toe-board-${length + 1}`, "timber", x, [0, SCAFFOLD.toe], toeZ, { label: "Toe board, two planks high", part: true });
  });
  const bays = Math.round((CLIMB.x[1] - CLIMB.x[0]) / SCAFFOLD.bay);
  for (let bay = 0; bay <= bays; bay += 1) {
    const x = CLIMB.x[0] + bay * SCAFFOLD.bay;
    // The outer uprights are solid, so they are as thick as kart physics needs.
    box(`roofs-scaffold-upright-${bay + 1}`, "steel", [x - THIN / 2, x + THIN / 2], [0, climbAt(x) + SCAFFOLD.rails[1] + 0.1], [toeZ[0] - THIN, toeZ[0]], {
      label: "Scaffold upright",
      part: true,
    });
    if (bay === bays) continue;
    // Packed up solid where a kart could wedge itself under the planks.
    const packed = climbAt(x) - THIN - 0.02;
    if (packed > 0.08 && packed < 0.5) {
      box(`roofs-ramp-packing-${bay + 1}`, "timber", [x, x + SCAFFOLD.bay], [0, packed], CLIMB.z, { label: "Stacked boards packing up the ramp's foot", part: true });
    }
  }
  // What is going up: timber for the beds at the ramp's foot, soil on the roof.
  box("roofs-timber-stack", "kerb", [CLIMB.x[0] + 0.4, CLIMB.x[0] + 2.8], [0, 0.45], [CLIMB.z[0] - 1.5, CLIMB.z[0] - 0.6], { label: "Stack of timber for the roof beds", model: "timber-stack" });
  // The kids' chalk arrow before the ramp's foot, for karts coming from the
  // square: pointing up the ramp, 24° south of east.
  chalkArrow("roofs-arrow", { x: -4.9, z: 43.5 }, -24, [["north", -1], ["south", 1]]);
  box("roofs-soil-bags", "obstacleBlock", [CLIMB.x[1] + 3.5, CLIMB.x[1] + 4.7], [ROOF.height, ROOF.height + 0.5], [48.6, 49.5], { label: "Bags of soil for the roof beds", model: "sack-pile" });
  // The kids' kicker: two doors side by side, propped on apple crates at
  // the ginnel's edge and on a baulk under their middle, and an old carpet
  // on the far roof where karts land. The modelled kicker draws the doors,
  // the crates, and the baulk, its solid parts.
  const KICKER = { length: 2, rise: 0.5, z: [44, 45.5] as Span };
  const kickerFoot = GINNEL[0] - 0.1 - KICKER.length;
  placed("roofs-door-kicker", "kerb", vector(kickerFoot + KICKER.length / 2, ROOF.height + KICKER.rise / 2, (KICKER.z[0] + KICKER.z[1]) / 2), COURSE_MODELS["door-kicker"].size, ZERO, {
    label: "Two doors propped as a kicker",
    model: "door-kicker",
    role: null,
  });
  slope("roofs-kicker", "timber", "x", { at: kickerFoot, y: ROOF.height }, { at: kickerFoot + KICKER.length, y: ROOF.height + KICKER.rise }, KICKER.z, {
    label: "Two doors propped as a kicker",
    part: true,
  });
  box("roofs-kicker-apple-crates", "timber", [kickerFoot + 1.62, kickerFoot + 1.92], [ROOF.height, ROOF.height + 0.36], KICKER.z, {
    label: "Apple crates propping the doors",
    part: true,
  });
  box("roofs-kicker-baulk", "timber", [kickerFoot + 1.05, kickerFoot + 1.25], [ROOF.height, ROOF.height + 0.22], KICKER.z, {
    label: "A baulk propping the doors' middle",
    part: true,
  });
  const CARPET = COURSE_MODELS.carpet.size;
  placed("roofs-carpet", "kerb", vector(WORKSHOP_B[0] + 3.4, ROOF.height + CARPET.y / 2, 44.75), CARPET, ZERO, {
    label: "Old carpet, where karts land",
    model: "carpet",
    role: null,
  });
  // The roofs' fittings, south of the lane along their north edge (z 43.5
  // to 47.9) and at least 1 m from it: garden beds on the first roof's
  // west part, the third not yet filled, and a wheelbarrow left by them; a
  // rooflight over each workshop's bays; a row of solar panels 0.25 m apart
  // on each roof, too close for a kart between, their low edges to the
  // north; a water tank on each roof for the beds; and the head of the
  // first workshop's stair, its door to the north.
  type RoofFitting = [id: string, model: SolidCourseModel, x: number, z: number, yaw: number, label: string];
  const ROOF_FITTINGS: RoofFitting[] = [
    ["roofs-bed-empty", "roof-bed-empty", 0.6, 53.9, 0, "Roof bed, not yet filled"],
    ["roofs-bed-1", "roof-bed", 7, 53.9, 0, "Roof bed"],
    ["roofs-bed-2", "roof-bed", 13.4, 53.9, 180, "Roof bed"],
    ["roofs-wheelbarrow", "wheelbarrow", 17.6, 52.2, 200, "Wheelbarrow"],
    ...[3.2, 10.7, 28.7, 56.7].map((x, k): RoofFitting => [`roofs-rooflight-${k + 1}`, "rooflight", x, 49.8, 0, "Rooflight"]),
    ...[22.675, 24.825, 26.975, 29.125, 50.25, 52.4, 54.55, 56.7, 58.85].map(
      (x, k): RoofFitting => [`roofs-solar-panel-${k + 1}`, "solar-panel", x, 53.5, 180, "Solar panel"],
    ),
    ["roofs-water-tank-1", "water-tank", 33.6, 52.6, 0, "Water tank"],
    ["roofs-water-tank-2", "water-tank", 64.5, 52.6, 90, "Water tank"],
    ["roofs-stair-head", "stair-head", 37.9, 54.3, 180, "Stair head"],
  ];
  for (const [id, model, x, z, yaw, label] of ROOF_FITTINGS) {
    const size = COURSE_MODELS[model].size;
    placed(id, "kerb", vector(x, ROOF.height + size.y / 2, z), size, vector(0, yaw, 0), { label, model });
  }

  // ------------------------------------------------------------- 6 The drop
  // The second workshop is the village's crate shop. Its store, at its east
  // end, looking onto the green, is a lean-to against the workshop's end
  // wall, its tar roof running straight on down from the workshop's flat
  // roof.
  // The kids have leaned scaffold boards from the store roof's low edge to
  // the ground: off the roof's end blind, down the tar and the boards, and
  // onto the green's paved path, which runs straight at the cottages.
  const STORE = { low: 1, post: 0.08, x: [WORKSHOP_B[1], 78.2] as Span, z: [43.4, 48.2] as Span };
  const BOARDS = { foot: 82, trestle: [80, 80.2] as Span, z: [43.6, 48] as Span };
  /** The kids' line across the green and straight through the house. */
  const LINE_Z = 45.7;

  /** A level patch of ground, its top at y 0. */
  type Ground = { finish: Finish; label: string; surface?: BoxOptions["surface"] };
  const lay = (id: string, ground: Ground, patch: Patch) =>
    box(id, ground.finish, patch.x, [-0.5, 0], patch.z, {
      category: "surface",
      label: ground.label,
      role: "drivable-surface",
      ...(ground.surface ? { surface: ground.surface } : {}),
    });
  const MOWN: Ground = { finish: "lawn", label: "Mown grass", surface: "short-grass" };
  const PAVING: Ground = { finish: "obstacleBlock", label: "Paving" };

  // The crate shop's store: a lean-to on four posts against the workshop's
  // end wall, its tar roof one long fall from the workshop roof to a low
  // edge 1 m up, and the shop's stock in stacks beneath, stepping down with
  // it. The roof is drawn as the driven tar it is; the model draws the rest
  // (the roof's edge boards and rafters, the posts, and the stock), over
  // its posts and stacks, which are its solid parts.
  const CRATE_STORE = COURSE_MODELS["crate-store"].size;
  const storeZ = (STORE.z[0] + STORE.z[1]) / 2;
  placed("store-frame", "kerb", vector(STORE.x[0] + CRATE_STORE.x / 2, CRATE_STORE.y / 2, storeZ), CRATE_STORE, ZERO, {
    label: "The crate shop's store",
    model: "crate-store",
    role: null,
  });
  slope("store-roof", "asphalt", "x", { at: STORE.x[0], y: ROOF.height }, { at: STORE.x[1], y: STORE.low }, STORE.z, {
    label: "The store's tar roof",
  });
  const storeRun = STORE.x[1] - STORE.x[0];
  const storeTop = (x: number) => ROOF.height - ((ROOF.height - STORE.low) * (x - STORE.x[0])) / storeRun;
  /** The underside of the store's roof: its slab hangs THIN below its top, square to it. */
  const storeUnder = (x: number) => storeTop(x) - THIN / Math.cos(Math.atan2(ROOF.height - STORE.low, storeRun));
  [75.1, 78.1].forEach((x, bay) => {
    [43.5, 48.1].forEach((z, side) => {
      post(`store-post-${bay * 2 + side + 1}`, "timber", { x, z }, STORE.post, storeUnder(x + STORE.post) - 0.01, {
        label: "Store post",
        part: true,
      });
    });
  });
  // From west to east: new lugs stacked five high, juice barrels on end,
  // crate boards in stick, and bundles of slats and made-up crate ends.
  (
    [
      ["lugs", [72.4, 73.4], 1.5, "New lugs in the store"],
      ["barrels", [73.9, 74.9], 1.1, "Juice barrels in the store"],
      ["crate-boards", [75.5, 76.5], 0.9, "Crate boards in stick in the store"],
      ["crate-parts", [76.8, 77.8], 0.55, "Crate parts in the store"],
    ] as const
  ).forEach(([name, x, top, label]) => {
    box(`store-stack-${name}`, "timber", x, [0, top], [44, 47.6], { label, part: true });
  });

  // The kids' part: scaffold boards borrowed from the builders, leaned from
  // the store roof's low edge to the ground on the builders' trestles. The
  // model draws them over the boards and the trestles, its solid parts; its
  // box runs 0.15 m past the boards' foot.
  const BOARD_RAMP = COURSE_MODELS["board-ramp"].size;
  placed("store-ramp", "kerb", vector(BOARDS.foot + 0.15 - BOARD_RAMP.x / 2, BOARD_RAMP.y / 2, storeZ), BOARD_RAMP, ZERO, {
    label: "Scaffold boards on trestles (the kids' ramp)",
    model: "board-ramp",
    role: null,
  });
  slope("store-boards", "timber", "x", { at: STORE.x[1], y: STORE.low }, { at: BOARDS.foot, y: 0 }, BOARDS.z, {
    label: "Scaffold boards leaned from the store roof to the ground (the kids' ramp)",
    part: true,
  });
  const boardsRun = BOARDS.foot - STORE.x[1];
  const boardsUnder = (x: number) =>
    (STORE.low * (BOARDS.foot - x)) / boardsRun - THIN / Math.cos(Math.atan2(STORE.low, boardsRun));
  box("store-boards-trestle", "timber", BOARDS.trestle, [0, boardsUnder(BOARDS.trestle[1]) - 0.01], BOARDS.z, {
    label: "Builders' trestles under the boards",
    part: true,
  });

  // ------------------------------------------------------------- the green
  // A small mown green between the workshops and the row of cottages, with
  // a paved path straight across it from the crate shop's store to the
  // cottages' forecourts. The path starts under the store, so the boards'
  // foot and the ground a kart lands on are one slab. A hedge closes the
  // green's south side, a garden wall and the orchard's hedge its west and
  // north; the cottages are its east side.
  const PATH: Patch = { x: [WORKSHOP_B[1], 116], z: [LINE_Z - 1.2, LINE_Z + 1.2] };
  GREEN.flatMap((patch) => cut(patch, [PATH]))
    .flatMap(split)
    .forEach((patch, index) => lay(`green-grass-${index + 1}`, { ...MOWN, label: "Mown grass of the green" }, patch));
  split(PATH).forEach((patch, index) => lay(`green-path-${index + 1}`, { ...PAVING, label: "Paved path across the green" }, patch));
  split(FORECOURTS).forEach((patch, index) => lay(`row-forecourt-${index + 1}`, { ...PAVING, label: "Forecourts of the cottages" }, patch));
  // Flagged as Market Lane's footways are, the path along its length and
  // the forecourts along theirs, meeting edge to edge at the path's end.
  box("green-path-flags", "concrete", PATH.x, flush, PATH.z, { label: "Flagged path across the green", role: null });
  box("row-forecourt-flags", "concrete", FORECOURTS.x, flush, FORECOURTS.z, { label: "Flagged forecourts of the cottages", role: null });
  const ORCHARD_EDGE = ORCHARD[0].z[1];
  const ROW_HEDGE = ROW.front - HEDGE.thick;
  box("green-garden-wall", "kerb", [WORKSHOP_B[1] - WALL.thick, WORKSHOP_B[1]], wallTop, [ORCHARD_EDGE, ROOF.z[0]], {
    kit: "yard-wall",
    label: "Garden wall",
  });
  // Clipped privet, as the market hall's: each hedge is the solid it was.
  box("green-orchard-hedge", "hedge", [WORKSHOP_B[1] - WALL.thick, ORCHARD[0].x[1]], [0, HEDGE.height], [ORCHARD_EDGE - HEDGE.thick, ORCHARD_EDGE], {
    label: "The orchard's hedge",
  });
  box("green-hedge-south", "hedge", [WORKSHOP_B[1], ROW.front], [0, HEDGE.height], [56, 56 + HEDGE.thick], { label: "Hedge" });
  box("green-hedge-east", "hedge", [ROW_HEDGE, ROW.front], [0, HEDGE.height], [ROW.south, 56], { label: "Hedge" });
  bench("green-bench", 48.5, 96.2, "x");
  // Fruit trees, as the orchard's, and two beeches 5.1 m apart on one line
  // south of the path, all 2.6 m or more clear of it.
  const GREEN_TREES = [
    { x: 86, z: 55.6 },
    { x: 109.5, z: 40.6 },
    { x: 111, z: 55.7 },
    { x: 84.5, z: 40 },
    { x: 96, z: 39.6 },
    { x: 108.6, z: 53.6 },
  ] as const;
  GREEN_TREES.forEach((at, index) => park(`green-tree-${index + 1}`, "apple-tree", at, (index * 97 + 41) % 360));
  park("green-beech-1", "shade-tree", { x: 93.5, z: 52.3 }, 160);
  park("green-beech-2", "shade-tree", { x: 93.5 + 5.1, z: 52.3 }, 285);
  // The orchard's picking kit at the fourth tree: its ladder leaned into the
  // crown from the grass east of the stems, at 75° to the ground, and two
  // sacks at its foot, one of picked apples and one tied shut. Each is one
  // box of its real size, drawn as its model. The ladder's foot's back edge
  // is on the ground 0.9 m east of the tree; its local +y leans 15° toward
  // the tree (-x), its front (+z) faces east, and its rungs run along z.
  const PICKING = GREEN_TREES[3];
  placed(
    "green-picking-ladder",
    "kerb",
    vector(
      PICKING.x + 0.9 - (LADDER.y / 2) * Math.sin(LEAN) + (LADDER.z / 2) * Math.cos(LEAN),
      (LADDER.y / 2) * Math.cos(LEAN) + (LADDER.z / 2) * Math.sin(LEAN),
      PICKING.z,
    ),
    LADDER,
    vector(0, 90, 15),
    { label: "Picking ladder", model: "ladder" },
  );
  // The sacks, and the gardeners' wheelbarrow by the garden wall.
  (
    [
      ["green-picking-sack-apples", "sack-apples", 85.9, 40.8, 20, "Sack of apples"],
      ["green-picking-sack-tied", "sack-tied", 86.3, 40.3, -35, "Sack, tied"],
      ["green-wheelbarrow", "wheelbarrow", 74.2, 40.9, 40, "Wheelbarrow"],
    ] as const
  ).forEach(([id, model, x, z, yaw, label]) => {
    const { size } = COURSE_MODELS[model];
    placed(id, "kerb", vector(x, size.y / 2, z), size, vector(0, yaw, 0), { label, model });
  });
  // The kids' kit: chalk arrows on the path's flags, pointing at the house,
  // and a row of lugs of apples set end to end across the forecourts from
  // the orchard's hedge to the cottages, so the only way on is up their
  // ramp.
  [90, 100, 108].forEach((tip, arrow) =>
    chalkArrow(`green-arrow-${arrow + 1}`, { x: tip - 0.5, y: flush[1], z: LINE_Z }, 0, [["north", -1], ["south", 1]]),
  );
  crates("green-crates", { x: ORCHARD[0].x[1], z: ORCHARD_EDGE }, { x: ROW.front, z: ORCHARD_EDGE }, { x: 0, z: -1 }, lugs("green-crates", 10));
  // Two apple crates on the grass at the south end of the workshop's end wall.
  (
    [
      ["green-apple-crates-1", 72.45, 55.2, 8],
      ["green-apple-crates-2", 73.2, 55.3, -6],
    ] as const
  ).forEach(([id, x, z, yaw]) => {
    placed(id, "kerb", vector(x, APPLE_CRATE.y / 2, z), APPLE_CRATE, vector(0, yaw, 0), { label: "Apple crate", model: "apple-crate" });
  });

  /**
   * A modelled frame standing on the ground, turned `yaw` about its middle,
   * over its solids, each given in the model's own frame: a box by its
   * spans, or an upright round post at the model's middle.
   */
  type FramePart = { finish: Finish; label: string; name: string; overhead?: true } & (
    | { height: number; radius: number }
    | { x: Span; y: Span; z: Span }
  );
  function frame(id: string, model: CourseModel, at: Point, yaw: number, label: string, parts: readonly FramePart[]) {
    const { size } = COURSE_MODELS[model];
    placed(id, "kerb", vector(at.x, size.y / 2, at.z), size, vector(0, yaw, 0), { label, model, role: null });
    const [cos, sin] = [Math.cos(radians(yaw)), Math.sin(radians(yaw))];
    for (const part of parts) {
      if ("radius" in part) {
        post(`${id}-${part.name}`, part.finish, at, part.radius, part.height, { label: part.label, part: true, round: true });
        continue;
      }
      const [u, v] = [(part.x[0] + part.x[1]) / 2, (part.z[0] + part.z[1]) / 2];
      placed(
        `${id}-${part.name}`,
        part.finish,
        vector(at.x + u * cos + v * sin, (part.y[0] + part.y[1]) / 2, at.z - u * sin + v * cos),
        vector(part.x[1] - part.x[0], part.y[1] - part.y[0], part.z[1] - part.z[0]),
        vector(0, yaw, 0),
        { label: part.label, overhead: part.overhead, part: true },
      );
    }
  }
  /** A span `width` wide about its middle: a modelled leg or wheel thinner than a solid may be, made as thick as one. */
  const across = (middle: number, width = THIN): Span => [middle - width / 2, middle + width / 2];

  // The crate shop's yard, south of its store. Against the end wall, short
  // of its window (z 52.35 to 53.25), stacks of new lugs: three in a row,
  // their long sides to the wall 5 cm off it and 5 cm apart, from 0.8 m
  // south of the store, turned end for end alternately, and a fourth
  // standing in front of the first, a little askew. The kids took their
  // row of lugs across the forecourts (green-crates) from these.
  const LUG_STACK = COURSE_MODELS["lug-stack"].size;
  const lugStacks: Array<[x: number, z: number, yaw: number]> = [0, 1, 2].map((k) => [
    WORKSHOP_B[1] + 0.05 + LUG_STACK.z / 2,
    STORE.z[1] + 0.8 + LUG_STACK.x / 2 + k * (LUG_STACK.x + 0.05),
    k % 2 ? -90 : 90,
  ]);
  lugStacks.push([72.77, lugStacks[0]![1], 98]);
  lugStacks.forEach(([x, z, yaw], k) => {
    placed(`green-lug-stack-${k + 1}`, "kerb", vector(x, LUG_STACK.y / 2, z), LUG_STACK, vector(0, yaw, 0), {
      label: "Stack of new lugs",
      model: "lug-stack",
    });
  });
  // The cart that brings the lugs in from the orchard, standing loaded on
  // its wheels and prop legs, its shafts (its +x) left pointing
  // south-south-east. A kart drives under it between the wheels.
  frame("green-fruit-cart", "fruit-cart", { x: 75.8, z: 53.6 }, -70, "Fruit cart", [
    ...[-1, 1].map((side, k): FramePart => ({
      finish: "timber",
      label: "Fruit cart: wheel",
      name: `wheel-${k + 1}`,
      x: [-1.15, -0.25],
      y: [0, 0.9],
      z: across(side * 0.54),
    })),
    ...[-1, 1].map((side, k): FramePart => ({
      finish: "timber",
      label: "Fruit cart: prop leg",
      name: `leg-${k + 1}`,
      x: across(0.05),
      y: [0, 0.45],
      z: across(side * 0.36),
    })),
    { finish: "timber", label: "Fruit cart: its bed", name: "bed", overhead: true, x: [-1.45, 0.15], y: [0.45, 0.8], z: [-0.48, 0.48] },
  ]);
  // The village's apple press, wheeled out onto the grass by the shop, its
  // spout (its front) to the east-south-east, and three juice barrels by it,
  // each over its staves' post.
  const JUICE_PRESS = COURSE_MODELS["juice-press"].size;
  placed("green-juice-press", "kerb", vector(77.6, JUICE_PRESS.y / 2, 50.6), JUICE_PRESS, vector(0, 67.5, 0), {
    label: "Apple press",
    model: "juice-press",
  });
  (
    [
      [79.2, 50.5, 15],
      [79.5, 51.5, 140],
      [78.6, 52.3, 255],
    ] as const
  ).forEach(([x, z, yaw], k) => {
    frame(`green-barrel-${k + 1}`, "barrel", { x, z }, yaw, "Juice barrel", [
      { finish: "timber", height: 0.9, label: "Juice barrel", name: "staves", radius: 0.28 },
    ]);
  });

  // The gardeners' corner by the garden wall: their potting bench, its back
  // 2 cm off the wall, and two pots of geraniums on the grass, each solid
  // by its rim as the square's are.
  const POTTING_BENCH = COURSE_MODELS["potting-bench"].size;
  placed("green-potting-bench", "kerb", vector(WORKSHOP_B[1] + 0.02 + POTTING_BENCH.z / 2, POTTING_BENCH.y / 2, 39.4), POTTING_BENCH, vector(0, 90, 0), {
    label: "Potting bench",
    model: "potting-bench",
  });
  (
    [
      [72.6, 40.9, 40],
      [73.2, 38.2, 200],
    ] as const
  ).forEach(([x, z, yaw], k) => {
    frame(`green-geraniums-${k + 1}`, "pot-geraniums", { x, z }, yaw, "Geraniums in a pot", [
      { finish: "kerb", height: 0.3, label: "Geraniums in a pot", name: "pot", radius: 0.17 },
    ]);
  });

  // The middle of the south lawn: a hammock slung between the beeches, its
  // straps 1.5 m up round their trunks; the cottages' long table for eating
  // outside, with two benches either side, and what was left on its cloth;
  // and a stone birdbath.
  frame("green-hammock", "hammock", { x: 93.5 + 5.1 / 2, z: 52.3 }, 0, "Hammock", []);
  const LONG_TABLE = { x: 105, z: 51.45 };
  frame("green-long-table", "long-table", LONG_TABLE, 0, "Long table", [
    { finish: "timber", label: "Long table: its top, high enough to drive under", name: "top", overhead: true, x: [-2.4, 2.4], y: [0.7, 0.76], z: [-0.45, 0.45] },
    ...[-2.2, 0, 2.2].flatMap((x, column) =>
      [-1, 1].map((side, row): FramePart => ({
        finish: "timber",
        label: "Long table: leg",
        name: `leg-${column * 2 + row + 1}`,
        x: across(x),
        y: [0, 0.7],
        z: across(side * 0.37),
      })),
    ),
  ]);
  [-1, 1].forEach((side, row) => {
    [LONG_TABLE.x - 0.3 - BENCH.length, LONG_TABLE.x + 0.3].forEach((from, end) => {
      bench(`green-table-bench-${row * 2 + end + 1}`, LONG_TABLE.z + side * 0.9, from, "x");
    });
  });
  (
    [
      ["crock-jug", 104.3, 51.3, 30, "Jug"],
      ["crock-cup", 104.62, 51.66, 80, "Cup"],
      ["crock-bowl", 104.98, 51.52, 0, "Bowl"],
      ["crock-cup", 105.36, 51.2, 200, "Cup"],
      ["crock-plates-3", 105.78, 51.27, 12, "Three plates"],
      ["crock-cup", 105.93, 51.69, 310, "Cup"],
    ] as const
  ).forEach(([model, x, z, yaw, label], k) => {
    const { size } = COURSE_MODELS[model];
    placed(`green-table-crockery-${k + 1}`, "kerb", vector(x, 0.76 + size.y / 2, z), size, vector(0, yaw, 0), {
      label: `Left on the table: ${label.toLowerCase()}`,
      model,
    });
  });
  frame("green-birdbath", "birdbath", { x: 87.5, z: 52 }, 0, "Birdbath", [
    { finish: "kerb", height: 0.68, label: "Birdbath", name: "stem", radius: 0.16 },
  ]);

  // Skittles on the north lawn: nine pins set as a diamond, its point to
  // the west, 0.3 m between neighbors, and their ball rolled off a little
  // way west of it. Each pin is its loose type's model's size, so it is
  // drawn as that model (course-moving-models.ts), and collides as that box:
  // standing on a round foot this narrow, a pin never came to rest.
  const SKITTLE = COURSE_MODELS.skittle.size;
  const SKITTLES = { spacing: 0.3, x: 106.5, z: 40.2 };
  const diagonal = SKITTLES.spacing * Math.SQRT1_2;
  [-1, 0, 1].forEach((i) => {
    [-1, 0, 1].forEach((j) => {
      const at = vector(SKITTLES.x + (i + j) * diagonal, SKITTLE.y / 2, SKITTLES.z + (i - j) * diagonal);
      placed(`green-skittle-${(i + 1) * 3 + j + 2}`, "timber", at, SKITTLE, ZERO, { label: "Skittle", loose: "skittle" });
    });
  });
  // A hardwood ball, 12 cm across, 3.5 m west of the diamond's point.
  objects.push({
    availability: "standard",
    category: "obstacle",
    collision: collider("solid-obstacle", { radius: 0.06, shape: "sphere" }),
    editable: true,
    id: "green-skittle-ball",
    label: "Skittle ball",
    loose: looseType("skittle-ball"),
    transform: { position: vector(SKITTLES.x - 2 * diagonal - 3.5, 0.06, SKITTLES.z + 0.25), rotation: ZERO },
    visual: { material: "mulch", scale: vector(0.12, 0.12, 0.12), shape: "sphere" },
  });

  // Flower borders at the foot of two hedges, each model's back (its -z)
  // 2 cm off the hedge's face: on the south lawn against the south hedge,
  // and on the north lawn against the orchard's.
  const BORDER = COURSE_MODELS["flower-border-a"].size;
  (
    [
      ["flower-border-a", 100.5, 56 - 0.02 - BORDER.z / 2, 180],
      ["flower-border-b", 104, 56 - 0.02 - BORDER.z / 2, 180],
      ["flower-border-b", 86.5, ORCHARD_EDGE + 0.02 + BORDER.z / 2, 0],
      ["flower-border-a", 90, ORCHARD_EDGE + 0.02 + BORDER.z / 2, 0],
    ] as const
  ).forEach(([model, west, z, yaw], k) => {
    placed(`green-border-${k + 1}`, "kerb", vector(west + BORDER.x / 2, BORDER.y / 2, z), BORDER, vector(0, yaw, 0), {
      label: "Flower border",
      model,
    });
  });
  // Daisies and buttercups in the mown grass, each drift turned its own way.
  (
    [
      [80, 40.5],
      [88.5, 42.6],
      [93, 40.4],
      [101, 42.4],
      [112.5, 42.8],
      [81, 54],
      [84, 50.6],
      [90, 54.6],
      [101.5, 49.2],
      [110.5, 50.6],
      [113.5, 53.5],
      [110, 48.7],
    ] as const
  ).forEach(([x, z], k) => {
    const { size } = COURSE_MODELS["daisy-drift"];
    placed(`green-daisies-${k + 1}`, "kerb", vector(x, size.y / 2, z), size, vector(0, (k * 67 + 13) % 360, 0), {
      label: "Daisies in the grass",
      model: "daisy-drift",
      role: null,
    });
  });

  // ------------------------------------------------------------- the orchard
  // Rows of fruit trees in the orchard's own grass, north of the green, and
  // its northern piece by Market Lane, which the lane cuts through on its
  // way east, and its southern piece. Each tree is turned its own way, so no
  // two look the same, and brings its own trunk to run into.
  const tree = (id: string, at: Point, yaw: number) => park(id, "apple-tree", at, yaw);
  for (let column = 0; column < 10; column += 1) {
    for (let row = 0; row < 6; row += 1) {
      const at = { x: 74 + column * 4, z: 14.5 + row * 4 };
      tree(`orchard-tree-${column + 1}-${row + 1}`, at, (column * 47 + row * 73) % 360);
    }
  }
  (
    [
      [102, 9.5],
      [106, 9.5],
      [106, 5.5],
    ] as const
  ).forEach(([x, z], index) => {
    tree(`orchard-tree-lane-${index + 1}`, { x, z }, (index * 131 + 29) % 360);
  });
  // North of the home straight, a row of four trees 4 m off its edge, set
  // between the orchard's own rows beyond; it stops short of beat 8's exit,
  // where a kart run wide carries out over the grass (to z -5.7 near x 136).
  for (let k = 0; k < 4; k += 1) {
    tree(`orchard-lane-north-tree-${k + 1}`, { x: 99.9 + 8 * k, z: -6.5 }, (k * 97 + 41) % 360);
  }
  // The southern piece: two staggered rows of trees 9 m apart, from x 76 to
  // the lane, 2.5 m or more clear of the hedge, the lane, and the ground's
  // edge; and three behind the row, as clear of its wall and the yards'
  // fence.
  const southTrees: Point[] = [
    ...Array.from({ length: 17 }, (_, k) => ({ x: 76 + k * 4.5, z: k % 2 ? 65.5 : 60.5 })),
    ...[127, 136, 145].map((x) => ({ x, z: 53.2 })),
  ];
  southTrees.forEach((at, index) => tree(`orchard-south-tree-${index + 1}`, at, (index * 47 + (index % 2) * 73) % 360));
  // Three hives on a timber stand in the orchard, north of its hedge, their
  // entrances to the south. A kart drives under the stand.
  frame("orchard-beehives", "beehives", { x: 99.9, z: 35.5 }, 0, "Beehives", [
    ...[-1.1, 0, 1.1].flatMap((x, column) =>
      [-1, 1].map((side, row): FramePart => ({
        finish: "timber",
        label: "Beehives' stand: leg",
        name: `leg-${column * 2 + row + 1}`,
        x: across(x),
        y: [0, 0.4],
        z: across(side * 0.26),
      })),
    ),
    { finish: "timber", label: "Beehives' stand: its deck", name: "deck", overhead: true, x: [-1.2, 1.2], y: [0.4, 0.45], z: [-0.3, 0.3] },
    { finish: "timber", label: "Beehives", name: "hives", overhead: true, x: [-1.15, 1.15], y: [0.45, 1.45], z: [-0.3, 0.3] },
  ]);

  // ------------------------------------------------------------- 7 The house
  // A row of five long cottages, fronts to the green. The four northern
  // ones are kit cottages, each colliding as its solid box; the
  // southernmost is the kids' own, an open cottage over the solid parts of
  // its walls and upper story, with nobody home. They have propped a ramp of an old door and odd planks up
  // to its front room's open window and opened its back doors: in at the
  // window, across the living room, under the kitchen table, down the back
  // hall, through the sunroom and out of the back doors, all in one straight
  // line. Once a kart leaves the sill there is no steering.
  // Each is the kit's cottage, one house to a box, turned so its front
  // (local +Z) faces the green and its front's length (local X) runs south
  // along the row; the kit draws its roof at the cottage's own pitch.
  // Not one builder's terrace: each neighbor's eaves and roof are its own.
  const COTTAGE_YAW = -90;
  /** A point in a cottage's own frame (X along its front, its front toward +Z), in the course's. */
  const cottagePoint = (middle: Point, local: { x: number; z: number }): Point => ({ x: middle.x - local.z, z: middle.z + local.x });
  [5.6, 6.1, 5.4, 5.9].forEach((eaves, house) => {
    const z: Span = [ROW.north + house * PLOT, ROW.north + (house + 1) * PLOT];
    placed(
      `row-cottage-${house + 1}`,
      "obstacleBlock",
      { x: (ROW.front + ROW.back) / 2, y: eaves / 2, z: (z[0] + z[1]) / 2 },
      { x: z[1] - z[0], y: eaves, z: ROW.back - ROW.front },
      { x: 0, y: COTTAGE_YAW, z: 0 },
      { kit: "cottage", label: "Cottage" },
    );
  });

  // The kids' house: hollow on the ground floor, its upper story a solid
  // block above the ceiling. Outer walls 0.2 m thick; the floorboards
  // 0.15 m up, and the ceiling 2.4 m above them.
  const KIDS_HOUSE = {
    back: [ROW.back - 0.2, ROW.back] as Span,
    eaves: 5.7,
    floor: 0.15,
    front: [ROW.front, ROW.front + 0.2] as Span,
    wall: 0.2,
    z: [ROW.south - PLOT, ROW.south] as Span,
  };
  const ceiling = KIDS_HOUSE.floor + 2.4;
  const story: Span = [0, ceiling];
  const inner = { north: KIDS_HOUSE.z[0] + KIDS_HOUSE.wall, south: KIDS_HOUSE.z[1] - KIDS_HOUSE.wall };
  /** Heights above the floorboards. */
  const up = (from: number, to: number): Span => [KIDS_HOUSE.floor + from, KIDS_HOUSE.floor + to];
  const WINDOW = { head: 2.1, sill: 0.8, z: [LINE_Z - 0.75, LINE_Z + 0.75] as Span };
  const BACK_DOORS = { head: 2.1, z: [LINE_Z - 0.9, LINE_Z + 0.9] as Span };
  /** The partition between the living room and the kitchen, with its way through. */
  const PARTITION = { opening: [LINE_Z - 1.2, LINE_Z + 1.2] as Span, x: [125.3, 125.4] as Span };
  /** The hall's partition, along the north side of the living room. */
  const HALL_WALL: Span = [43.25, 43.35];
  // The house's objects start here: those wholly inside its rooms are
  // marked indoors at the section's end.
  const houseFrom = objects.length;
  // The house is floored in quarry tiles throughout. The floor runs on
  // under the sunroom and out to the back doors, indoors, lit by the rooms'
  // light; in the daylit sunroom and the back doorway it is covered by the
  // same tiles, lit by daylight, a centimeter above it (below).
  box("house-floor", "clayTile", [KIDS_HOUSE.front[1], KIDS_HOUSE.back[1]], [0, KIDS_HOUSE.floor], [inner.north, inner.south], {
    indoors: true,
    label: "Quarry-tiled floor",
    role: "drivable-surface",
  });
  // The kit's open cottage draws the house's outside: its front with the
  // window pushed wide open and its leaves swung back flat, its front door,
  // its gables, its upper story's back over the sunroom, and its roof. It
  // does not collide: the walls and the upper story, solid, are parts it
  // draws, laid out on its open window and door (KIT_OPEN_COTTAGE): the
  // window's middle 0.24 m south of the box's, the door's 2.76 m north.
  /** The house's back wall upstairs, at the back hall's end: the sunroom, of one story, stands behind it. */
  const SHELL_BACK = 135;
  placed(
    "house-shell",
    "obstacleBlock",
    { x: (KIDS_HOUSE.front[0] + SHELL_BACK) / 2, y: KIDS_HOUSE.eaves / 2, z: (KIDS_HOUSE.z[0] + KIDS_HOUSE.z[1]) / 2 },
    { x: KIDS_HOUSE.z[1] - KIDS_HOUSE.z[0], y: KIDS_HOUSE.eaves, z: SHELL_BACK - KIDS_HOUSE.front[0] },
    { x: 0, y: COTTAGE_YAW, z: 0 },
    { category: "feature", kit: "open-cottage", label: "The kids' house, its front window pushed wide open", role: null },
  );
  box("house-upper-story", "obstacleBlock", [KIDS_HOUSE.front[0], SHELL_BACK], [ceiling, KIDS_HOUSE.eaves], KIDS_HOUSE.z, {
    label: "Upper story; its underside is the ceiling",
    overhead: true,
    part: true,
  });
  // Over the sunroom, its glazed roof at the ceiling's height: drawn as its
  // rafters alone (below), the glass between them as nothing.
  box("house-sunroom-roof", "steel", [SHELL_BACK, KIDS_HOUSE.back[1]], [ceiling, ceiling + THIN], KIDS_HOUSE.z, {
    label: "Sunroom roof, glazed",
    overhead: true,
    part: true,
  });
  box("house-wall-north", "obstacleBlock", [KIDS_HOUSE.front[0], KIDS_HOUSE.back[1]], story, [KIDS_HOUSE.z[0], inner.north], { label: "House wall", part: true });
  box("house-wall-south", "obstacleBlock", [KIDS_HOUSE.front[0], KIDS_HOUSE.back[1]], story, [inner.south, KIDS_HOUSE.z[1]], { label: "House wall", part: true });
  // The front wall, round the front room's open window.
  box("house-front-north", "obstacleBlock", KIDS_HOUSE.front, story, [inner.north, WINDOW.z[0]], { label: "House wall", part: true });
  box("house-front-south", "obstacleBlock", KIDS_HOUSE.front, story, [WINDOW.z[1], inner.south], { label: "House wall", part: true });
  box("house-front-under-sill", "obstacleBlock", KIDS_HOUSE.front, [0, WINDOW.sill - THIN], WINDOW.z, { label: "House wall", part: true });
  box("house-window-sill", "timber", KIDS_HOUSE.front, [WINDOW.sill - THIN, WINDOW.sill], WINDOW.z, {
    label: "Window sill",
    role: "drivable-surface",
  });
  box("house-front-over-window", "obstacleBlock", KIDS_HOUSE.front, [WINDOW.head, ceiling], WINDOW.z, { label: "House wall", overhead: true, part: true });
  // The rooms' walls and ceiling where the parts' faces are seen: thin
  // drawn plaster linings, colliding with nothing, each inside its part
  // with its seen face on the part's. The kit's open window's reveals stop
  // at the front's lining.
  const LINING = KIT_OPEN_COTTAGE.window.lining;
  const lining = (name: string, x: Span, y: Span, z: Span, overhead = false) =>
    box(`house-lining-${name}`, "plaster", x, y, z, { label: "Plastered wall", overhead, role: null });
  const above = (span: Span): Span => [KIDS_HOUSE.floor, span[1]];
  /** The front door's middle (the kit's, KIT_OPEN_COTTAGE.door) and its leaf's span inside, 0.9 × 2.1 m. */
  const FRONT_DOOR = { head: KIDS_HOUSE.floor + 2.1, z: [KIDS_HOUSE.z[0] + PLOT / 2 + KIT_OPEN_COTTAGE.door - 0.45, KIDS_HOUSE.z[0] + PLOT / 2 + KIT_OPEN_COTTAGE.door + 0.45] as Span };
  lining("north", [KIDS_HOUSE.front[1], SHELL_BACK], above(story), [inner.north - LINING, inner.north]);
  // The neighbor's wall along the sunroom, in daylight.
  lining("north-sunroom", [SHELL_BACK, KIDS_HOUSE.back[0]], above(story), [inner.north - LINING, inner.north]);
  lining("south", [KIDS_HOUSE.front[1], SHELL_BACK], above(story), [inner.south, inner.south + LINING]);
  const frontLining: Span = [KIDS_HOUSE.front[1] - LINING, KIDS_HOUSE.front[1]];
  // In the front hall, round the front door, whose inside is painted.
  lining("front-hall", frontLining, above(story), [inner.north, FRONT_DOOR.z[0]]);
  lining("front-over-door", frontLining, [FRONT_DOOR.head, ceiling], FRONT_DOOR.z);
  lining("front-north", frontLining, above(story), [FRONT_DOOR.z[1], WINDOW.z[0]]);
  lining("front-south", frontLining, above(story), [WINDOW.z[1], inner.south]);
  lining("front-under-sill", frontLining, [KIDS_HOUSE.floor, WINDOW.sill - THIN], WINDOW.z);
  lining("front-over-window", frontLining, [WINDOW.head, ceiling], WINDOW.z, true);
  // The ceiling, open over the stairs (STAIRWELL): the rooms' indoor roof
  // south of the stairs, the largest, and a strip either side of the well.
  /** The opening in the hall's ceiling over the stairs, the stairwell's foot. */
  const STAIRWELL = { x: [122, 124.6] as Span, z: [inner.north, 42.5] as Span };
  // They meet a millimeter south of the opening's edge, where the stairs'
  // model draws the floor's fascia, so the two faces never share a plane.
  const ceilingSeam = STAIRWELL.z[1] + 0.001;
  lining("ceiling", [KIDS_HOUSE.front[1], SHELL_BACK], [ceiling, ceiling + LINING], [ceilingSeam, inner.south], true);
  lining("ceiling-hall-west", [KIDS_HOUSE.front[1], STAIRWELL.x[0]], [ceiling, ceiling + LINING], [inner.north, ceilingSeam], true);
  lining("ceiling-hall-east", [STAIRWELL.x[1], SHELL_BACK], [ceiling, ceiling + LINING], [inner.north, ceilingSeam], true);
  // The stairwell, drawn only: the upper story stays one solid, so no kart
  // goes up. Seen from the hall through the opening: its plastered walls
  // carried up from the ceiling to the upstairs ceiling, 2.3 m above the
  // upstairs floor (0.2 m above the hall's ceiling), over the well and the
  // landing that runs back west beside it to the far wall, between the end
  // walls over the front door's side of the stairs' foot and over the
  // hall's east end. The stairs' model draws the floor's edge round the
  // well (its fascia, its tenth step, the landing's nosing) and the
  // landing's balustrade; the landing's floor is never seen from below.
  // The upstairs ceiling is an indoor roof, so the hall beneath the well is
  // indoors as it was beneath the ceiling. The walls stand on the hall's
  // ceiling where they meet it, never sharing its underside's plane.
  const UPSTAIRS = { ceiling: ceiling + 0.2 + 2.3, x: [STAIRWELL.x[0], PARTITION.x[0]] as Span, z: [inner.north, HALL_WALL[0]] as Span };
  const well = (name: string, x: Span, y: Span, z: Span, overhead = false) =>
    box(`house-well-${name}`, "plaster", x, y, z, { label: overhead ? "Upstairs ceiling, over the stairwell" : "Stairwell's plastered wall", overhead, role: null });
  const wellWalls: Span = [ceiling + LINING, UPSTAIRS.ceiling];
  well("party", UPSTAIRS.x, [ceiling, UPSTAIRS.ceiling], [inner.north - LINING, inner.north]);
  well("west", [UPSTAIRS.x[0] - LINING, UPSTAIRS.x[0]], wellWalls, UPSTAIRS.z);
  well("east", [UPSTAIRS.x[1], UPSTAIRS.x[1] + LINING], wellWalls, UPSTAIRS.z);
  well("far", UPSTAIRS.x, wellWalls, [UPSTAIRS.z[1], UPSTAIRS.z[1] + LINING]);
  well("ceiling", UPSTAIRS.x, [UPSTAIRS.ceiling, UPSTAIRS.ceiling + LINING], UPSTAIRS.z, true);
  // The back wall, with its glazed pair of doors stood open outward: solid
  // parts, drawn as the sunroom's glazing (below).
  box("house-back-north", "obstacleBlock", KIDS_HOUSE.back, story, [KIDS_HOUSE.z[0], BACK_DOORS.z[0]], { label: "House wall", part: true });
  box("house-back-south", "obstacleBlock", KIDS_HOUSE.back, story, [BACK_DOORS.z[1], KIDS_HOUSE.z[1]], { label: "House wall", part: true });
  box("house-back-over-doors", "obstacleBlock", KIDS_HOUSE.back, up(BACK_DOORS.head, 2.4), BACK_DOORS.z, { label: "House wall", overhead: true, part: true });
  for (const [side, z] of [["north", [BACK_DOORS.z[0] - THIN, BACK_DOORS.z[0]]], ["south", [BACK_DOORS.z[1], BACK_DOORS.z[1] + THIN]]] as const) {
    // In paint, so a hit sounds as the painted door it is.
    box(`house-back-door-${side}`, "paint", [KIDS_HOUSE.back[1], KIDS_HOUSE.back[1] + 0.9], up(0, BACK_DOORS.head), z, {
      label: "Glazed back door, stood open",
      part: true,
    });
  }
  // Inside: the hall and stairs along the north side, the living room in
  // front, the kitchen across the back.
  box("house-hall-wall", "plaster", [KIDS_HOUSE.front[1], PARTITION.x[0]], up(0, 2.4), HALL_WALL, { label: "Partition" });
  // The stairs: nine solid steps, drawn by the staircase's model (below).
  for (let step = 0; step < 9; step += 1) {
    box(`house-stairs-${step + 1}`, "timber", [121.6 + step * 0.3, 121.9 + step * 0.3], up(0, ((step + 1) * 2.4) / 10), [inner.north, 42.5], {
      label: "Stairs",
      part: true,
    });
  }
  (
    [
      ["north", [inner.north, 42.2]],
      ["middle", [HALL_WALL[0], PARTITION.opening[0]]],
      ["south", [PARTITION.opening[1], inner.south]],
    ] as const
  ).forEach(([part, z]) => {
    box(`house-partition-${part}`, "plaster", PARTITION.x, up(0, 2.4), z, { label: "Partition" });
  });
  /** The hall's doorway in the partition, from the front hall into the kitchen. */
  const HALL_DOOR: Span = [42.2, HALL_WALL[0]];
  box("house-partition-lintel-hall", "plaster", PARTITION.x, up(2.1, 2.4), HALL_DOOR, { label: "Partition" });
  box("house-partition-lintel", "plaster", PARTITION.x, up(2.1, 2.4), PARTITION.opening, { label: "Partition", overhead: true });
  /** The rooms' woodwork (below): how proud of its wall, how high or wide. */
  const WOODWORK = { proud: 0.01, skirting: 0.1, frame: 0.07, liner: 0.01 };
  // In the nook between the front wall and the stairs, clear of the door:
  // the umbrella crock in its corner against the skirting, and beside it a
  // delivery left inside the door, a crate of bottles, its long side along
  // the party wall. Nothing between them, the walls, and the first step is
  // wide enough for the ball (0.22 m) yet too narrow for a kart's nose to
  // follow it: the crate stands 1.5 cm from the crock, and the floor left
  // before the first step is 0.55 m wide. (The ball lies at the stairs'
  // foot: below.)
  const UMBRELLA_CROCK = COURSE_MODELS["umbrella-crock"].size;
  const crockX = KIDS_HOUSE.front[1] + WOODWORK.proud + UMBRELLA_CROCK.x / 2;
  placed("house-hall-umbrella-crock", "kerb", vector(crockX, KIDS_HOUSE.floor + UMBRELLA_CROCK.y / 2, inner.north + WOODWORK.proud + UMBRELLA_CROCK.z / 2), UMBRELLA_CROCK, ZERO, {
    indoors: true,
    label: "Umbrellas and a stick in a stoneware crock",
    model: "umbrella-crock",
  });
  const HALL_CRATE = COURSE_MODELS["crate-bottles"].size;
  /** The crate's middle in plan, beside the crock. */
  const HALL_CRATE_AT = { x: crockX + UMBRELLA_CROCK.x / 2 + 0.015 + HALL_CRATE.x / 2, z: 41.84 };
  placed("house-hall-crate", "kerb", vector(HALL_CRATE_AT.x, KIDS_HOUSE.floor + HALL_CRATE.y / 2, HALL_CRATE_AT.z), HALL_CRATE, ZERO, {
    indoors: true,
    label: "A crate of bottles, delivered",
    model: "crate-bottles",
  });

  /**
   * A piece of the house's furniture modelled in Blender (course-models.ts),
   * its box standing on the floor at `at`, turned `yaw` about its middle,
   * or hung `foot` above the floor. Its solids, if any, are the boxes and
   * posts laid out beside it, marked `part`, which it is drawn over; inside
   * the rooms it is lit by their light, in the sunroom by the sun.
   */
  const furniture = (id: string, model: CourseModel, at: Point, yaw: number, label: string, { foot = 0, indoors = true } = {}) => {
    const { size } = COURSE_MODELS[model];
    placed(id, "kerb", vector(at.x, KIDS_HOUSE.floor + foot + size.y / 2, at.z), size, vector(0, yaw, 0), {
      indoors,
      label,
      model,
      role: null,
    });
  };

  // The living room's furniture, all clear of the line, each modelled over
  // the solids it had as boxes. The toy box and the shoes are loose, each
  // drawn as its model. The sofa stands against the south wall facing
  // north, the armchair in the north-west corner facing east, the bookcase
  // against the partition facing west, its back run 0.15 m behind its solid
  // to the partition's face.
  furniture("house-rug", "rug-living", { x: 122.9, z: 45.8 }, 0, "Rug");
  furniture("house-sofa-model", "sofa", { x: 122.6, z: 48.725 }, 180, "Sofa");
  box("house-sofa", "steel", [121.4, 123.8], up(0, 0.45), [48.15, inner.south], { label: "Sofa", part: true });
  box("house-sofa-back", "steel", [121.4, 123.8], up(0.45, 0.85), [48.8, inner.south], { label: "Sofa", part: true });
  furniture("house-armchair-model", "armchair", { x: 120.95, z: 44.05 }, 90, "Armchair");
  box("house-armchair", "verge", [120.5, 121.4], up(0, 0.45), [43.6, 44.5], { label: "Armchair", part: true });
  box("house-armchair-back", "verge", [120.5, 120.8], up(0.45, 0.85), [43.6, 44.5], { label: "Armchair", part: true });
  furniture("house-bookcase-model", "bookcase", { x: 125.075, z: 48.1 }, -90, "Bookcase");
  box("house-bookcase", "timber", [124.85, 125.15], up(0, 1.8), [47.2, 49], { label: "Bookcase", part: true });
  furniture("house-wall-screen", "wall-screen", { x: 124.15, z: HALL_WALL[1] + 0.025 }, 0, "Wall screen", { foot: 1 });
  // A shelf on the front wall north of the window, over the armchair.
  furniture("house-wall-shelf", "wall-shelf", { x: KIDS_HOUSE.front[1] + COURSE_MODELS["wall-shelf"].size.z / 2, z: 44.05 }, 90, "Wall shelf", { foot: 1 });
  box("house-toy-box", "line", [120.5, 121.1], up(0, 0.4), [47.9, 48.5], { label: "Toy box", loose: "toy-box" });
  // A pair of sneakers kicked off by the bookcase, lying east and west, toes
  // to the west: the right foot to the north of the left.
  const SHOE = COURSE_MODELS.shoe.size;
  placed("house-sneaker-right", "kerb", vector(124.19, KIDS_HOUSE.floor + SHOE.y / 2, 48.6), SHOE, vector(0, 90, 0), {
    label: "Sneaker, right",
    loose: "shoe-right",
  });
  placed("house-sneaker-left", "kerb", vector(124.24, KIDS_HOUSE.floor + SHOE.y / 2, 48.77), SHOE, vector(0, 90, 0), { label: "Sneaker, left", loose: "shoe" });
  /** A table: its top on four legs, open beneath, standing on the floorboards unless told otherwise. */
  const table = (id: string, label: string, at: Point, top: Point, height: number, legs: Point, floor = KIDS_HOUSE.floor, part = false) => {
    box(`${id}-top`, "timber", [at.x - top.x / 2, at.x + top.x / 2], [floor + height - THIN, floor + height], [at.z - top.z / 2, at.z + top.z / 2], {
      label,
      overhead: true,
      part,
    });
    [-1, 1].forEach((sx, column) => {
      [-1, 1].forEach((sz, row) => {
        const leg = { x: at.x + sx * legs.x, z: at.z + sz * legs.z };
        box(`${id}-leg-${column * 2 + row + 1}`, "timber", [leg.x - THIN / 2, leg.x + THIN / 2], [floor, floor + height - THIN], [leg.z - THIN / 2, leg.z + THIN / 2], {
          label: `${label}: leg`,
          part,
        });
      });
    });
  };
  furniture("house-coffee-table-model", "coffee-table", { x: 122.6, z: 47.3 }, 0, "Coffee table");
  table("house-coffee-table", "Coffee table", { x: 122.6, z: 47.3 }, { x: 1.2, z: 0.6 }, 0.45, { x: 0.5, z: 0.2 }, KIDS_HOUSE.floor, true);

  // The front hall: the staircase drawn over its nine solid steps, rising
  // east along the party wall, with the stairwell's fascia, its tenth step,
  // and the landing's balustrade; the things left on its second and third
  // steps against the wall; and the front door's inside, with its mat on the
  // floor before it. Each faces into the hall. The door is set 3 cm back
  // into the wall, as a leaf hangs in its frame: its leaf's face 1 cm
  // behind the wall's, so nothing a kart can reach stands proud of the wall
  // below its door furniture, which stands at most 3 cm into the hall.
  furniture("house-hall-stairs", "hall-stairs", { x: 123.1, z: inner.north + COURSE_MODELS["hall-stairs"].size.z / 2 }, 0, "Stairs");
  furniture("house-stair-things", "stair-things", { x: 122.2, z: 41.85 }, 0, "Things left on the stairs to take up", { foot: 0.48 });
  // The kids' two drawings of their karts, framed low on the nook's party
  // wall over the crate, where a kart turning round by the door sees them.
  const DRAWINGS = COURSE_MODELS["kids-drawings"].size;
  furniture("house-kids-drawings", "kids-drawings", { x: HALL_CRATE_AT.x, z: inner.north + DRAWINGS.z / 2 }, 0, "The kids' drawings of their karts", { foot: 0.75 });
  const DOOR_LEAF = COURSE_MODELS["front-door-inside"].size;
  furniture("house-front-door-inside", "front-door-inside", { x: KIDS_HOUSE.front[1] + DOOR_LEAF.z / 2 - 0.03, z: (FRONT_DOOR.z[0] + FRONT_DOOR.z[1]) / 2 }, 90, "Front door, shut");
  const MAT = COURSE_MODELS["door-mat"].size;
  furniture("house-door-mat", "door-mat", { x: KIDS_HOUSE.front[1] + 0.005 + MAT.z / 2, z: (FRONT_DOOR.z[0] + FRONT_DOOR.z[1]) / 2 }, 90, "Door mat, letters on it");

  // The kitchen: counters along the south wall and part of the north wall,
  // and the kitchen table square across the line, laid. A kart goes under it,
  // between its legs. A chair stands at each end of it and two more are
  // pulled aside, all clear of the line.
  /** The back hall, from the kitchen to the sunroom: as wide as the back doors. */
  const BACK_HALL = { x: [131.5, SHELL_BACK] as Span, z: BACK_DOORS.z };
  const KITCHEN_TABLE = { x: 128.4, z: LINE_Z };
  // The counter along the south wall faces north; the dresser on the north
  // wall faces south. Each is modelled over its base, its solid.
  furniture("house-counter-south-model", "kitchen-counter", { x: (PARTITION.x[1] + BACK_HALL.x[0]) / 2, z: (48.5 + inner.south) / 2 }, 180, "Kitchen counter");
  box("house-counter-south", "kerb", [PARTITION.x[1], BACK_HALL.x[0]], up(0, 0.9), [48.5, inner.south], { label: "Kitchen counter", part: true });
  furniture("house-counter-north-model", "kitchen-dresser", { x: 128.4, z: (inner.north + 42.3) / 2 }, 0, "Dresser");
  box("house-counter-north", "kerb", [126.4, 130.4], up(0, 0.9), [inner.north, 42.3], { label: "Dresser", part: true });
  // A long table: its legs stand wider apart than the doorways either side.
  furniture("house-kitchen-table-model", "kitchen-table", KITCHEN_TABLE, 0, "Kitchen table");
  table("house-kitchen-table", "Kitchen table", KITCHEN_TABLE, { x: 0.9, z: 2.6 }, 0.75, { x: 0.37, z: 1.25 }, KIDS_HOUSE.floor, true);
  /**
   * A loose chair: its seat on four legs, its back on the side away from
   * where it faces. The seat is the thing; its back and legs move with it.
   */
  const chair = (id: string, at: Point, facing: number) => {
    const turn = radians(facing);
    const part = (name: string, offset: Point, size: Vector, y: number) =>
      placed(
        `${id}-${name}`,
        "timber",
        {
          x: at.x + offset.x * Math.cos(turn) + offset.z * Math.sin(turn),
          y: KIDS_HOUSE.floor + y,
          z: at.z - offset.x * Math.sin(turn) + offset.z * Math.cos(turn),
        },
        size,
        { x: 0, y: facing, z: 0 },
        name === "seat"
          ? { label: "Chair", loose: "chair" }
          : { attachedTo: `${id}-seat`, label: "Chair" },
      );
    part("seat", ZERO, { x: 0.45, y: THIN, z: 0.45 }, 0.4);
    part("back", { x: 0, z: 0.175 }, { x: 0.45, y: 0.45, z: THIN }, 0.675);
    [-1, 1].forEach((sx, column) => {
      [-1, 1].forEach((sz, row) => {
        part(`leg-${column * 2 + row + 1}`, { x: sx * 0.175, z: sz * 0.175 }, { x: THIN, y: 0.35, z: THIN }, 0.175);
      });
    });
  };
  // Facing: the way the sitter faces, 0 toward -z (north), turning toward -x.
  chair("house-chair-1", { x: KITCHEN_TABLE.x, z: KITCHEN_TABLE.z - 1.65 }, 180);
  chair("house-chair-2", { x: KITCHEN_TABLE.x, z: KITCHEN_TABLE.z + 1.65 }, 0);
  chair("house-chair-3", { x: 126.5, z: 43.6 }, 150);
  chair("house-chair-4", { x: 126.9, z: 47.7 }, 25);
  // The table as a family left it: the teapot, three cups, the jug, and a
  // stack of three plates, each modelled crockery standing indoors, solid
  // as such a model is (no kart reaches the top), round a bowl of fruit in
  // its middle.
  (
    [
      ["crock-teapot", 128.2, 46.25, 35, "Teapot"],
      ["crock-cup", 128.62, 46.05, 110, "Cup"],
      ["crock-cup", 128.18, 45.3, 250, "Cup"],
      ["crock-cup", 128.5, 46.7, 15, "Cup"],
      ["crock-jug", 128.62, 45.18, 300, "Jug"],
      ["crock-plates-3", 128.35, 44.85, 8, "Three plates"],
    ] as const
  ).forEach(([model, x, z, yaw, label], k) => {
    const { size } = COURSE_MODELS[model];
    placed(`house-kitchen-table-crockery-${k + 1}`, "kerb", vector(x, KIDS_HOUSE.floor + 0.75 + size.y / 2, z), size, vector(0, yaw, 0), {
      indoors: true,
      label: `On the kitchen table: ${label.toLowerCase()}`,
      model,
    });
  });
  const FRUIT_BOWL = COURSE_MODELS["fruit-bowl"].size;
  placed("house-kitchen-table-fruit-bowl", "kerb", vector(KITCHEN_TABLE.x, KIDS_HOUSE.floor + 0.75 + FRUIT_BOWL.y / 2, KITCHEN_TABLE.z), FRUIT_BOWL, vector(0, 20, 0), {
    indoors: true,
    label: "On the kitchen table: a bowl of fruit",
    model: "fruit-bowl",
    role: null,
  });

  // The back hall, from the kitchen to the sunroom, between the pantry and
  // the washroom (shut rooms, built here as solid blocks). Its mouth opens
  // off the kitchen on the line. Shoes and boots stand along its south wall
  // and coats hang on pegs along its north wall, and a runner lies down the
  // middle.
  box("house-pantry", "plaster", BACK_HALL.x, story, [inner.north, BACK_HALL.z[0]], { label: "Pantry, shut" });
  box("house-washroom", "plaster", BACK_HALL.x, story, [BACK_HALL.z[1], inner.south], { label: "Washroom, shut" });
  const PANTRY_DOOR: Span = [42.4, 43.3];
  const WASHROOM_DOOR: Span = [47.5, 48.4];
  // Each door flat on its wall: the pantry's facing the kitchen (west), the
  // washroom's facing the sunroom (east).
  const DOOR_DEPTH = COURSE_MODELS["panel-door"].size.z;
  furniture("house-pantry-door", "panel-door", { x: BACK_HALL.x[0] - DOOR_DEPTH / 2, z: (PANTRY_DOOR[0] + PANTRY_DOOR[1]) / 2 }, -90, "Pantry door, shut");
  // The washroom opens off the sunroom, in daylight.
  furniture("house-washroom-door", "panel-door", { x: BACK_HALL.x[1] + DOOR_DEPTH / 2, z: (WASHROOM_DOOR[0] + WASHROOM_DOOR[1]) / 2 }, 90, "Washroom door, shut", {
    indoors: false,
  });
  furniture("house-runner", "hall-runner", { x: 133.25, z: LINE_Z }, 0, "Runner");
  // Three pairs of footwear along its south wall, from the kitchen end:
  // rubber garden boots, clogs, and walking boots. Each stands toes out (its
  // model's toe toward -z, north), no more than 0.3 m into the hall; a
  // pair's two side by side, the left foot on the west, 3 cm apart at their
  // middles and turned the same way by 4 degrees more or less, so 2 to 4 cm
  // apart along their length; the pairs about 0.6 m apart. Each kind's
  // model is its left foot; the right is drawn as its mirror image.
  const FOOTWEAR = [
    { kind: "boot", label: "Rubber boot", size: COURSE_MODELS.boot.size, x: 132.35, turns: [8, 4] },
    { kind: "clog", label: "Clog", size: COURSE_MODELS.clog.size, x: 133.2, turns: [-3, -7] },
    { kind: "walking-boot", label: "Walking boot", size: COURSE_MODELS["walking-boot"].size, x: 134.05, turns: [5, 1] },
  ] as const;
  for (const { kind, label, size, x, turns } of FOOTWEAR) {
    (["left", "right"] as const).forEach((foot, index) => {
      const side = index === 0 ? -1 : 1;
      placed(
        `house-hall-${kind}-${foot}`,
        "kerb",
        { x: x + side * (size.x / 2 + 0.015), y: KIDS_HOUSE.floor + size.y / 2, z: BACK_HALL.z[1] - 0.15 },
        size,
        { x: 0, y: turns[index]!, z: 0 },
        { label: `${label}, ${foot}`, loose: foot === "left" ? kind : `${kind}-right` },
      );
    });
  }
  // The coats on their pegs, on the pantry's south face.
  furniture("house-hall-coat-rail", "coat-rail", { x: 133.3, z: BACK_HALL.z[0] + COURSE_MODELS["coat-rail"].size.z / 2 }, 0, "Coats on their pegs", { foot: 0.95 });

  // The sunroom across the back of the house, glazed toward the yard: plant
  // shelves along the north side, a wicker chair, and the kid's workbench on
  // the south wall with a kart in pieces on it. Pots stand either side of
  // the back doors, clear of them.
  const SUNROOM: Span = [BACK_HALL.x[1], KIDS_HOUSE.back[0]];
  box("house-sunroom-tiles", "clayTile", SUNROOM, up(0, 0.01), [inner.north, inner.south], { label: "Quarry-tiled floor", role: null });
  // Each modelled over its solids, in the sun: the staging facing south
  // with its potted herbs, the wicker chair turned to the doors, the
  // workbench facing north, and the pots by the doors.
  const PLANT_STAGING = { x: 137.05, z: inner.north + 0.35 };
  furniture("house-plant-shelves-model", "plant-staging", PLANT_STAGING, 0, "Plant staging", { indoors: false });
  table("house-plant-shelves", "Plant shelves", PLANT_STAGING, { x: 3.3, z: 0.6 }, 0.8, { x: 1.55, z: 0.22 }, KIDS_HOUSE.floor, true);
  furniture("house-wicker-chair-model", "wicker-chair", { x: 136, z: 43.4 }, 30, "Wicker chair", { indoors: false });
  placed("house-wicker-chair", "timber", { x: 136, y: KIDS_HOUSE.floor + 0.225, z: 43.4 }, { x: 0.7, y: 0.45, z: 0.7 }, { x: 0, y: 30, z: 0 }, {
    label: "Wicker chair",
    part: true,
  });
  placed(
    "house-wicker-chair-back",
    "timber",
    { x: 136 - 0.3 * Math.sin(radians(30)), y: KIDS_HOUSE.floor + 0.65, z: 43.4 - 0.3 * Math.cos(radians(30)) },
    { x: 0.7, y: 0.4, z: THIN },
    { x: 0, y: 30, z: 0 },
    { label: "Wicker chair", part: true },
  );
  const WORKBENCH = { x: 137.2, z: inner.south - 0.35 };
  furniture("house-workbench-model", "workbench", WORKBENCH, 180, "The kid's workbench", { indoors: false });
  table("house-workbench", "The kid's workbench", WORKBENCH, { x: 2.6, z: 0.6 }, 0.9, { x: 1.2, z: 0.22 }, KIDS_HOUSE.floor, true);
  box("house-workbench-kart", "steel", [136.9, 137.4], up(0.9, 1.08), [inner.south - 0.58, inner.south - 0.12], {
    label: "A kart in pieces on the workbench",
    part: true,
  });
  // The kid's phone, stood on the workbench toward its west end, near its
  // front edge, in the clear between the vise and the jar of screwdrivers
  // and the rag (the workbench model's things, 0.75 m and 0.095 m from its
  // middle in its own frame).
  const PHONE_ON_BENCH = COURSE_MODELS.phone.size;
  placed("house-workbench-phone", "kerb", vector(WORKBENCH.x - 0.75, KIDS_HOUSE.floor + 0.9 + PHONE_ON_BENCH.y / 2, WORKBENCH.z - 0.095), PHONE_ON_BENCH, vector(0, 0, 0), {
    label: "The kid's phone on the workbench",
    model: "phone",
  });
  (
    [
      [138.4, BACK_DOORS.z[0] - 0.5 - 0.22, 0.22],
      [138.55, BACK_DOORS.z[0] - 1.0 - 0.15, 0.15],
      [138.4, BACK_DOORS.z[1] + 0.5 + 0.2, 0.2],
      [138.15, BACK_DOORS.z[1] + 0.95 + 0.14, 0.14],
    ] as const
  ).forEach(([x, z, radius], pot) => {
    objects.push({
      availability: "standard",
      category: "obstacle",
      collision: collider("solid-obstacle", { axis: 1, height: round(radius * 2.2), radius, shape: "cylinder" }),
      editable: true,
      id: `house-sunroom-pot-${pot + 1}`,
      label: "Potted plant",
      part: true,
      transform: { position: vector(x, KIDS_HOUSE.floor + radius * 1.1, z), rotation: ZERO },
      visual: { material: "kerb", scale: vector(radius * 2, radius * 2.2, radius * 2), shape: "cylinder" },
    });
    // A lemon tree in the bigger pots, rosemary in the smaller, each
    // turned its own way, drawn over its pot's post.
    const lemon = pot % 2 === 0;
    furniture(`house-sunroom-pot-${pot + 1}-model`, lemon ? "pot-lemon" : "pot-rosemary", { x, z }, [20, 135, 250, 65][pot]!, lemon ? "Lemon tree in a pot" : "Rosemary in a pot", {
      indoors: false,
    });
  });

  // The rooms' woodwork (WOODWORK, above), painted Steel: a skirting board
  // along each plastered wall's foot where it shows, and frames round the
  // openings and the doors (the front door's inside is a model, above).
  // None collides; each stands at most 1 cm proud of the solid it is fixed
  // to, so no kart can reach into it.
  const painted = (id: string, x: Span, y: Span, z: Span, label: string) => box(id, "paint", x, y, z, { label, role: null });
  const skirtingY = up(0, WOODWORK.skirting);
  /** A skirting board along a wall's face at x (`facing` the room's side), from z to z. */
  const skirtingX = (id: string, at: number, facing: 1 | -1, z: Span) =>
    painted(`house-skirting-${id}`, facing > 0 ? [at, at + WOODWORK.proud] : [at - WOODWORK.proud, at], skirtingY, z, "Skirting board");
  /** A skirting board along a wall's face at z, from x to x. */
  const skirtingZ = (id: string, at: number, facing: 1 | -1, x: Span) =>
    painted(`house-skirting-${id}`, x, skirtingY, facing > 0 ? [at, at + WOODWORK.proud] : [at - WOODWORK.proud, at], "Skirting board");
  const { proud } = WOODWORK;
  const frameWidth = WOODWORK.frame;
  // Clear of the counters, the sofa, and the stairs, where no camera sees the wall's foot.
  skirtingX("living-front", KIDS_HOUSE.front[1], 1, [HALL_WALL[1], inner.south]);
  skirtingZ("living-hall-wall", HALL_WALL[1], 1, [KIDS_HOUSE.front[1] + proud, PARTITION.x[0] - proud]);
  skirtingZ("living-south-1", inner.south, -1, [KIDS_HOUSE.front[1] + proud, 121.4]);
  skirtingZ("living-south-2", inner.south, -1, [123.8, PARTITION.x[0] - proud]);
  skirtingX("living-partition-1", PARTITION.x[0], -1, [HALL_WALL[1], PARTITION.opening[0] - frameWidth + proud]);
  skirtingX("living-partition-2", PARTITION.x[0], -1, [PARTITION.opening[1] + frameWidth - proud, inner.south - proud]);
  skirtingX("kitchen-partition-1", PARTITION.x[1], 1, [inner.north, HALL_DOOR[0] - frameWidth + proud]);
  skirtingX("kitchen-partition-2", PARTITION.x[1], 1, [HALL_DOOR[1] + frameWidth - proud, PARTITION.opening[0] - frameWidth + proud]);
  skirtingX("kitchen-partition-3", PARTITION.x[1], 1, [PARTITION.opening[1] + frameWidth - proud, 48.5]);
  skirtingZ("kitchen-north-1", inner.north, 1, [PARTITION.x[1] + proud, 126.4]);
  skirtingZ("kitchen-north-2", inner.north, 1, [130.4, BACK_HALL.x[0] - proud]);
  skirtingX("kitchen-pantry-1", BACK_HALL.x[0], -1, [inner.north, PANTRY_DOOR[0] - frameWidth]);
  skirtingX("kitchen-pantry-2", BACK_HALL.x[0], -1, [PANTRY_DOOR[1] + frameWidth, BACK_HALL.z[0] - frameWidth]);
  skirtingX("kitchen-washroom", BACK_HALL.x[0], -1, [BACK_HALL.z[1] + frameWidth, 48.5]);
  // The back hall's stop 1 cm short of its end, so their indoor-lit ends
  // never show into the daylit sunroom.
  const backHallRun: Span = [BACK_HALL.x[0], BACK_HALL.x[1] - proud];
  skirtingZ("back-hall-north", BACK_HALL.z[0], 1, backHallRun);
  skirtingZ("back-hall-south", BACK_HALL.z[1], -1, backHallRun);
  // The front hall's: its front wall either side of the front door's frame,
  // its south wall (the hall's partition) to the kitchen doorway, the party
  // wall in the nook before the stairs and in the alcove behind them, and
  // the partition north of the doorway. The stairs' model brings its own.
  skirtingX("front-hall-north", KIDS_HOUSE.front[1], 1, [inner.north, FRONT_DOOR.z[0] - frameWidth]);
  skirtingX("front-hall-south", KIDS_HOUSE.front[1], 1, [FRONT_DOOR.z[1] + frameWidth, HALL_WALL[0]]);
  skirtingZ("front-hall-wall", HALL_WALL[0], -1, [KIDS_HOUSE.front[1] + proud, PARTITION.x[0]]);
  skirtingZ("front-hall-nook", inner.north, 1, [KIDS_HOUSE.front[1] + proud, 121.6]);
  skirtingZ("front-hall-alcove", inner.north, 1, [124.3, PARTITION.x[0] - proud]);
  skirtingX("front-hall-partition", PARTITION.x[0], -1, [inner.north, HALL_DOOR[0] - frameWidth + proud]);
  /**
   * A frame round an opening in the partition, from z to z under its head:
   * a liner on each jamb and the head, as thick as the partition, and an
   * architrave on each face given, its jambs, and its head across them.
   * `faces` names the faces framed and their jambs (the hall's doorway's
   * south jamb on its west face is the hall wall's corner).
   */
  const partitionFrame = (id: string, z: Span, faces: readonly (readonly [side: "west" | "east", jambs: readonly ("north" | "south")[]])[]) => {
    const head = up(2.1, 2.1)[0];
    painted(`house-frame-${id}-liner-north`, PARTITION.x, [KIDS_HOUSE.floor, head - WOODWORK.liner], [z[0], z[0] + WOODWORK.liner], "Door frame");
    painted(`house-frame-${id}-liner-south`, PARTITION.x, [KIDS_HOUSE.floor, head - WOODWORK.liner], [z[1] - WOODWORK.liner, z[1]], "Door frame");
    painted(`house-frame-${id}-liner-head`, PARTITION.x, [head - WOODWORK.liner, head], [z[0] + WOODWORK.liner, z[1] - WOODWORK.liner], "Door frame");
    for (const [side, jambs] of faces) {
      const x: Span = side === "west" ? [PARTITION.x[0] - proud, PARTITION.x[0]] : [PARTITION.x[1], PARTITION.x[1] + proud];
      const outer: Span = [jambs.includes("north") ? z[0] - frameWidth + WOODWORK.liner : z[0], jambs.includes("south") ? z[1] + frameWidth - WOODWORK.liner : z[1]];
      if (jambs.includes("north")) painted(`house-frame-${id}-${side}-north`, x, [KIDS_HOUSE.floor, head - WOODWORK.liner], [outer[0], z[0] + WOODWORK.liner], "Architrave");
      if (jambs.includes("south")) painted(`house-frame-${id}-${side}-south`, x, [KIDS_HOUSE.floor, head - WOODWORK.liner], [z[1] - WOODWORK.liner, outer[1]], "Architrave");
      painted(`house-frame-${id}-${side}-head`, x, [head - WOODWORK.liner, head - WOODWORK.liner + frameWidth], outer, "Architrave");
    }
  };
  partitionFrame("opening", PARTITION.opening, [["west", ["north", "south"]], ["east", ["north", "south"]]]);
  partitionFrame("hall-door", HALL_DOOR, [["west", ["north"]], ["east", ["north", "south"]]]);
  // The back hall's mouth off the kitchen, open to the ceiling: an
  // architrave up each side.
  painted("house-frame-back-hall-north", [BACK_HALL.x[0] - proud, BACK_HALL.x[0]], above(story), [BACK_HALL.z[0] - frameWidth, BACK_HALL.z[0]], "Architrave");
  painted("house-frame-back-hall-south", [BACK_HALL.x[0] - proud, BACK_HALL.x[0]], above(story), [BACK_HALL.z[1], BACK_HALL.z[1] + frameWidth], "Architrave");
  /** An architrave round a shut door on a wall's face at x: its jambs, and its head across them. */
  const doorFrame = (id: string, x: Span, z: Span, head: number) => {
    painted(`house-frame-${id}-north`, x, [KIDS_HOUSE.floor, head], [z[0] - frameWidth, z[0]], "Architrave");
    painted(`house-frame-${id}-south`, x, [KIDS_HOUSE.floor, head], [z[1], z[1] + frameWidth], "Architrave");
    painted(`house-frame-${id}-head`, x, [head, head + frameWidth], [z[0] - frameWidth, z[1] + frameWidth], "Architrave");
  };
  doorFrame("pantry", [BACK_HALL.x[0] - proud, BACK_HALL.x[0]], PANTRY_DOOR, up(2, 2)[0]);
  // The front door's frame round its modelled inside (above).
  doorFrame("front-door", [KIDS_HOUSE.front[1], KIDS_HOUSE.front[1] + proud], FRONT_DOOR.z, FRONT_DOOR.head);

  // The rooms' four lamps, household fittings, lit day and night: a flush
  // fitting on the living room's ceiling, an enamel pendant over the
  // kitchen table, a flush fitting in the back hall, and another in the
  // front hall near the door. None collides.
  /** A round fitting, its axis upright, at a point in plan, between two heights. */
  const fitting = (id: string, finish: Finish, at: Point, y: Span, diameter: number, label: string, lamp?: "household") =>
    objects.push({
      availability: "standard",
      category: "feature",
      collision: null,
      editable: true,
      id,
      indoors: true,
      label,
      ...(lamp ? { lamp } : {}),
      transform: { position: vector(at.x, (y[0] + y[1]) / 2, at.z), rotation: ZERO },
      visual: { material: finish, scale: vector(diameter, y[1] - y[0], diameter), shape: "cylinder" },
    });
  const FLUSH = { diameter: 0.3, depth: 0.08 };
  fitting("house-lamp-living-room", "plaster", { x: 122.75, z: 46.3 }, [ceiling - FLUSH.depth, ceiling], FLUSH.diameter, "Ceiling light", "household");
  const PENDANT = { cord: 0.012, depth: 0.16, diameter: 0.38, underside: KIDS_HOUSE.floor + 1.6 };
  fitting("house-lamp-kitchen", "paint", KITCHEN_TABLE, [PENDANT.underside, PENDANT.underside + PENDANT.depth], PENDANT.diameter, "Enamel pendant over the kitchen table", "household");
  painted(
    "house-lamp-kitchen-cord",
    [KITCHEN_TABLE.x - PENDANT.cord / 2, KITCHEN_TABLE.x + PENDANT.cord / 2],
    [PENDANT.underside + PENDANT.depth, ceiling],
    [KITCHEN_TABLE.z - PENDANT.cord / 2, KITCHEN_TABLE.z + PENDANT.cord / 2],
    "Pendant's cord",
  );
  fitting("house-lamp-back-hall", "plaster", { x: (BACK_HALL.x[0] + BACK_HALL.x[1]) / 2, z: LINE_Z }, [ceiling - FLUSH.depth, ceiling], FLUSH.diameter, "Ceiling light", "household");
  // Over the passage, between the front door and the foot of the stairs.
  fitting("house-lamp-front-hall", "plaster", { x: 121.2, z: 42.75 }, [ceiling - FLUSH.depth, ceiling], FLUSH.diameter, "Ceiling light", "household");

  // Where the back hall meets the sunroom, the pantry's and the washroom's
  // ends are the sunroom's inner wall, in daylight: each faced with a thin
  // plaster lining, and the washroom's door with its frame.
  const DAYLIT = 0.005;
  box("house-sunroom-wall-pantry", "plaster", [SHELL_BACK, SHELL_BACK + DAYLIT], above(story), [inner.north, BACK_HALL.z[0]], { label: "Plastered wall", role: null });
  box("house-sunroom-wall-washroom", "plaster", [SHELL_BACK, SHELL_BACK + DAYLIT], above(story), [BACK_HALL.z[1], inner.south], { label: "Plastered wall", role: null });
  doorFrame("washroom", [SHELL_BACK + DAYLIT, SHELL_BACK + proud], WASHROOM_DOOR, up(2, 2)[0]);

  // The sunroom, a glazed lean-to on daylight. Its back wall and its south
  // side are a low plastered wall to 0.6 m above the floor under a slim
  // sill board, and glazing above to the roof: Steel posts about 6 cm
  // square, a head rail under the roof, and a transom at the doors' head,
  // their glass drawn as nothing. Its roof is glass on painted rafters. Each
  // is drawn inside the solid part it belongs to, colliding with nothing.
  const GLAZING = {
    /** The low wall's top: 0.6 m above the floor. */
    low: KIDS_HOUSE.floor + 0.6,
    sill: 0.03,
    post: 0.06,
    /** A rail is a little shallower than a post, so where they cross no two faces meet in one plane. */
    rail: 0.05,
    head: ceiling - 0.06,
    transom: up(BACK_DOORS.head, BACK_DOORS.head)[0],
  };
  const sillTop = GLAZING.low + GLAZING.sill;
  /** The middle of each wall's glazing, across its thickness. */
  const backBars = (KIDS_HOUSE.back[0] + KIDS_HOUSE.back[1]) / 2;
  const southBars = (inner.south + KIDS_HOUSE.z[1]) / 2;
  const centred = (middle: number, width: number): Span => [middle - width / 2, middle + width / 2];
  const glazed = (id: string, finish: Finish, x: Span, y: Span, z: Span, label: string) => box(`house-sunroom-${id}`, finish, x, y, z, { label, role: null });
  // The back wall, either side of the doors: its low wall, and the end of
  // the neighbor's party wall, plastered, where the glazing meets it.
  // The low wall stands 2 mm out past the floorboards' end, which lies in
  // the back wall's outer face, so the two faces never share a plane.
  const lowWall: Span = [KIDS_HOUSE.back[0], KIDS_HOUSE.back[1] + 0.002];
  glazed("low-wall-north", "plaster", lowWall, [0, GLAZING.low], [KIDS_HOUSE.z[0], BACK_DOORS.z[0]], "Low wall");
  glazed("low-wall-back-south", "plaster", lowWall, [0, GLAZING.low], [BACK_DOORS.z[1], KIDS_HOUSE.z[1]], "Low wall");
  glazed("party-wall-end", "plaster", KIDS_HOUSE.back, [GLAZING.low, ceiling], [KIDS_HOUSE.z[0], inner.north], "Party wall's end");
  glazed("sill-north", "paint", [KIDS_HOUSE.back[0] - proud, KIDS_HOUSE.back[1] + proud], [GLAZING.low, sillTop], [inner.north, BACK_DOORS.z[0]], "Sill board");
  glazed("sill-back-south", "paint", [KIDS_HOUSE.back[0] - proud, KIDS_HOUSE.back[1] + proud], [GLAZING.low, sillTop], [BACK_DOORS.z[1], KIDS_HOUSE.z[1] + proud], "Sill board");
  // The south side, from the house's wall to the corner: its low wall, and
  // the house's wall's end, plastered, where the glazing meets it.
  glazed("low-wall-south", "plaster", [SHELL_BACK, KIDS_HOUSE.back[0]], [0, GLAZING.low], [inner.south, KIDS_HOUSE.z[1]], "Low wall");
  glazed("house-wall-end", "plaster", [SHELL_BACK, SHELL_BACK + THIN], [GLAZING.low, ceiling], [inner.south, KIDS_HOUSE.z[1]], "House wall's end");
  glazed("sill-south", "paint", [SHELL_BACK + THIN, KIDS_HOUSE.back[0] - proud], [GLAZING.low, sillTop], [inner.south - proud, KIDS_HOUSE.z[1] + proud], "Sill board");
  // Posts, evenly between those at each run's ends.
  const postY: Span = [sillTop, GLAZING.head];
  const posts = (id: string, from: number, to: number, count: number, place: (span: Span) => [Span, Span]) => {
    const gap = (to - from - count * GLAZING.post) / (count + 1);
    for (let post = 0; post < count; post += 1) {
      const start = from + gap * (post + 1) + GLAZING.post * post;
      const [x, z] = place([start, start + GLAZING.post]);
      glazed(`post-${id}-${post + 1}`, "paint", x, postY, z, "Glazing bar");
    }
  };
  const backPost = (z: Span): [Span, Span] => [centred(backBars, GLAZING.post), z];
  const southPost = (x: Span): [Span, Span] => [x, centred(southBars, GLAZING.post)];
  const doorPosts = { north: [BACK_DOORS.z[0] - GLAZING.post, BACK_DOORS.z[0]] as Span, south: [BACK_DOORS.z[1], BACK_DOORS.z[1] + GLAZING.post] as Span };
  const corner = centred(southBars, GLAZING.post);
  glazed("post-door-north", "paint", centred(backBars, GLAZING.post), postY, doorPosts.north, "Glazing bar, beside the back doors");
  glazed("post-door-south", "paint", centred(backBars, GLAZING.post), postY, doorPosts.south, "Glazing bar, beside the back doors");
  glazed("post-corner", "paint", centred(backBars, GLAZING.post), postY, corner, "Glazing bar, at the corner");
  posts("back-north", inner.north, doorPosts.north[0], 3, backPost);
  posts("back-south", doorPosts.south[1], corner[0], 2, backPost);
  posts("south", SHELL_BACK + THIN, centred(backBars, GLAZING.post)[0], 4, southPost);
  // The head rail and the transom, round both glazed walls; each runs into
  // the corner post, inside it.
  const backRail = centred(backBars, GLAZING.rail);
  const southRail = centred(southBars, GLAZING.rail);
  glazed("head-back", "paint", backRail, [GLAZING.head, ceiling], [inner.north, corner[1]], "Head rail");
  glazed("head-south", "paint", [SHELL_BACK + THIN, backRail[0]], [GLAZING.head, ceiling], southRail, "Head rail");
  glazed("transom-back", "paint", backRail, [GLAZING.transom, GLAZING.transom + GLAZING.post], [inner.north, southBars], "Transom");
  glazed("transom-south", "paint", [SHELL_BACK + THIN, backRail[0]], [GLAZING.transom, GLAZING.transom + GLAZING.post], southRail, "Transom");
  // The roof: a ridge board against the house, and rafters from it to the
  // back wall's head, every 0.86 m, the outer two on the walls.
  const ROOF_TIMBER = { depth: THIN, ridge: GLAZING.post, width: GLAZING.post, rafters: 10 };
  const roofY: Span = [ceiling, ceiling + ROOF_TIMBER.depth];
  glazed("ridge", "paint", [SHELL_BACK, SHELL_BACK + ROOF_TIMBER.ridge], roofY, [inner.north, corner[1]], "Ridge board");
  for (let rafter = 0; rafter < ROOF_TIMBER.rafters; rafter += 1) {
    const middle = inner.north + ROOF_TIMBER.width / 2 + ((southBars - inner.north - ROOF_TIMBER.width / 2) * rafter) / (ROOF_TIMBER.rafters - 1);
    glazed(`rafter-${rafter + 1}`, "paint", [SHELL_BACK + ROOF_TIMBER.ridge, KIDS_HOUSE.back[1]], roofY, centred(middle, ROOF_TIMBER.width), "Rafter");
  }
  // The floorboards' strip in the back doorway, under a threshold of the
  // sunroom's tiles, 1 cm proud of the wall.
  glazed("threshold", "clayTile", [KIDS_HOUSE.back[0], KIDS_HOUSE.back[1] + proud], [0, up(0.01, 0.01)[0]], BACK_DOORS.z, "Tiled threshold");
  // Each open back door, inside its solid: a painted frame and a solid
  // lower panel to 0.6 m, both the solid's full depth, so a kart meets the
  // door it sees; and glazing bars above the panel, slimmer, as glass is,
  // two panes wide and three high, the cross bars shallower than the
  // upright.
  const LEAF = { bar: 0.02, frame: 0.05, depth: THIN, upright: 0.035, cross: 0.03, panes: 3 };
  /** A pane of glass's thickness: about 6 mm. */
  const PANE = 0.006;
  for (const [side, z] of [["north", [BACK_DOORS.z[0] - THIN, BACK_DOORS.z[0]]], ["south", [BACK_DOORS.z[1], BACK_DOORS.z[1] + THIN]]] as const) {
    const middle = (z[0] + z[1]) / 2;
    const x: Span = [KIDS_HOUSE.back[1], KIDS_HOUSE.back[1] + 0.9];
    const top = up(BACK_DOORS.head, BACK_DOORS.head)[0];
    const inside: Span = [x[0] + LEAF.frame, x[1] - LEAF.frame];
    const leaf = (name: string, lx: Span, y: Span, depth: number, label: string, finish: Finish = "paint") =>
      box(`house-back-door-${side}-${name}`, finish, lx, y, centred(middle, depth), { label, role: null });
    leaf("hinge-stile", [x[0], inside[0]], [KIDS_HOUSE.floor, top], LEAF.depth, "Back door's frame");
    leaf("lock-stile", [inside[1], x[1]], [KIDS_HOUSE.floor, top], LEAF.depth, "Back door's frame");
    leaf("top-rail", inside, [top - LEAF.frame, top], LEAF.depth, "Back door's frame");
    leaf("panel", inside, [KIDS_HOUSE.floor, GLAZING.low], LEAF.depth, "Back door's panel");
    const glass: Span = [GLAZING.low, top - LEAF.frame];
    leaf("bar-upright", centred((x[0] + x[1]) / 2, LEAF.bar), glass, LEAF.upright, "Back door's glazing bar");
    for (let bar = 1; bar < LEAF.panes; bar += 1) {
      const y = glass[0] + ((glass[1] - glass[0]) * bar) / LEAF.panes;
      leaf(`bar-${bar}`, inside, centred(y, LEAF.bar), LEAF.cross, "Back door's glazing bar");
    }
    // Its glass: one pane at the middle of the leaf's depth, its edges in
    // the stiles, rail, and panel, the bars standing proud of it both sides.
    leaf("glass", [inside[0] - 0.01, inside[1] + 0.01], [glass[0] - 0.01, glass[1] + 0.01], PANE, "Back door's glass", "glass");
  }
  // The sunroom's glass: a pane in each glazed opening, at the middle of
  // its bars' depth, so they stand proud of it on both faces, each pane's
  // edges in the bars, sill, rail, or wall end that frame it, and no two
  // overlapping. Its back wall either side of the doors and over them, its
  // south side, and its roof, one pane a plane. Glass never collides.
  glazed("glass-back-north", "glass", centred(backBars, PANE), [sillTop - 0.01, GLAZING.head + GLAZING.rail / 2], [inner.north - 0.01, doorPosts.north[0] + GLAZING.post / 2], "Glass");
  glazed("glass-over-doors", "glass", centred(backBars, PANE), [GLAZING.transom + GLAZING.post / 2, GLAZING.head + GLAZING.rail / 2], [doorPosts.north[0] + GLAZING.post / 2, doorPosts.south[1] - GLAZING.post / 2], "Glass");
  glazed("glass-back-south", "glass", centred(backBars, PANE), [sillTop - 0.01, GLAZING.head + GLAZING.rail / 2], [doorPosts.south[1] - GLAZING.post / 2, southBars], "Glass");
  glazed("glass-south", "glass", [SHELL_BACK + THIN - 0.01, backBars], [sillTop - 0.01, GLAZING.head + GLAZING.rail / 2], centred(southBars, PANE), "Glass");
  glazed("glass-roof", "glass", [SHELL_BACK + ROOF_TIMBER.ridge / 2, KIDS_HOUSE.back[1]], centred(roofY[0] + ROOF_TIMBER.depth / 2, PANE), [inner.north, southBars], "Glass");

  // A ball, as the play yard's, at the foot of the front hall's stairs in the
  // passage's mouth, for a kart coming down the passage to punt at the door.
  // Laid out after every other loose thing in the house: the physics meets
  // its bodies in their order, and the loose things' pinned hits come out
  // as before with it here, not among the hall's other things.
  objects.push({
    availability: "standard",
    category: "obstacle",
    collision: collider("solid-obstacle", { radius: 0.11, shape: "sphere" }),
    editable: true,
    id: "house-hall-ball",
    label: "Ball",
    loose: looseType("ball"),
    transform: { position: vector(121.35, KIDS_HOUSE.floor + 0.11, 42.95), rotation: ZERO },
    visual: { material: "line", scale: vector(0.22, 0.22, 0.22), shape: "sphere" },
  });

  // Everything drawn wholly inside the rooms, up to the back hall's end, is
  // lit only from indoors; the sunroom, the sill, and the outside are not.
  // The front's linings are set into the front wall's inner face, their
  // seen faces in the rooms, so count from just inside it. (Models, the
  // front door's inside among them, are marked where they are placed.)
  const SET_IN = 0.03;
  for (const object of objects.slice(houseFrom)) {
    if (object.part || object.kit || object.model) continue;
    const { position: p, rotation } = object.transform;
    if (rotation.x !== 0 || rotation.z !== 0) continue;
    const { x, z } = object.visual.scale;
    const [cos, sin] = [Math.abs(Math.cos(radians(rotation.y))), Math.abs(Math.sin(radians(rotation.y)))];
    const [hx, hz] = [(x * cos + z * sin) / 2, (x * sin + z * cos) / 2];
    if (
      p.x - hx >= KIDS_HOUSE.front[1] - SET_IN - 1e-6 &&
      p.x + hx <= SHELL_BACK + 1e-6 &&
      p.z - hz >= KIDS_HOUSE.z[0] - 1e-6 &&
      p.z + hz <= KIDS_HOUSE.z[1] + 1e-6
    ) {
      object.indoors = true;
    }
  }

  // The kids' ramp up to the window: an old door laid flat, then odd planks
  // side by side up to the sill, one straight incline, propped on two
  // shallow picking trays, four concrete blocks, a braced sawhorse, and two
  // stacks of two apple crates, none standing proud of it. The planks' top
  // ends rest on the sill, level with it. The model draws it all over the
  // door, the planks, and the props, its solid parts; its box runs from the
  // door's foot to the sill.
  const RAMP = { door: 2.05, foot: 113 };
  const rampRun = KIDS_HOUSE.front[0] - RAMP.foot;
  const rampPitch = Math.atan2(WINDOW.sill, rampRun);
  const rampAt = (x: number) => (WINDOW.sill * (x - RAMP.foot)) / rampRun;
  const doorEnd = RAMP.foot + RAMP.door * Math.cos(rampPitch);
  const WINDOW_RAMP = COURSE_MODELS["window-ramp"].size;
  placed("ramp-model", "kerb", vector(RAMP.foot + WINDOW_RAMP.x / 2, WINDOW_RAMP.y / 2, LINE_Z), WINDOW_RAMP, ZERO, {
    label: "An old door and odd planks propped up to the window (the kids' ramp)",
    model: "window-ramp",
    role: null,
  });
  slope("ramp-door", "steel", "x", { at: RAMP.foot, y: 0 }, { at: doorEnd, y: rampAt(doorEnd) }, [LINE_Z - 0.75, LINE_Z + 0.75], {
    label: "An old door laid flat (the kids' ramp)",
    part: true,
  });
  slope("ramp-planks", "timber", "x", { at: doorEnd, y: rampAt(doorEnd) }, { at: KIDS_HOUSE.front[0], y: WINDOW.sill }, [LINE_Z - 0.65, LINE_Z + 0.65], {
    label: "Odd planks side by side up to the sill (the kids' ramp)",
    part: true,
  });
  const rampUnder = (x: number) => rampAt(x) - THIN / Math.cos(rampPitch) - 0.01;
  (
    [
      ["crate", 0.27, 0.4, 0.6, "Two shallow picking trays propping the ramp"],
      ["bricks", 0.5, 0.45, 0.25, "Four concrete blocks propping the ramp"],
      ["sawhorse", 0.71, 0.25, 1.3, "Braced sawhorse propping the ramp"],
      ["crates", 0.92, 0.45, 0.6, "Two stacks of two apple crates propping the ramp"],
    ] as const
  ).forEach(([name, along, length, half, label]) => {
    const from = RAMP.foot + along * rampRun;
    box(`ramp-${name}`, "timber", [from, from + length], [0, rampUnder(from)], [LINE_Z - half, LINE_Z + half], { label, part: true });
  });
  // The kids chalked an arrow on the old door, pointing up the ramp.
  const doorMiddle = (RAMP.foot + doorEnd) / 2;
  chalkArrow("ramp-arrow", { x: doorMiddle, y: rampAt(doorMiddle), z: LINE_Z }, 0, [["north", -1], ["south", 1]], "Chalk arrow", degrees(rampPitch));

  // The row's fronts, where the kit lays out each cottage's front door, its
  // step, its windows, and its downpipe (getCottageLayout), in the course's
  // frame: along z, north to south.
  type Front = { id: string; z: Span; door: Span; step: Span; windows: Span[]; pipe: number };
  const fronts = ["row-cottage-1", "row-cottage-2", "row-cottage-3", "row-cottage-4", "house-shell"].map((id): Front => {
    const object = objects.find((each) => each.id === id)!;
    const { position, rotation } = object.transform;
    if (rotation.y !== COTTAGE_YAW) throw new Error(`${id} is not turned to the green`);
    const { front } = getCottageLayout(object.kit as CottageKind, object.visual.scale, id);
    const middle = { x: position.x, z: position.z };
    const along = ([a, b]: Span): Span => [middle.z + a, middle.z + b];
    // Each front step's hidden solid, the size of the step the kit draws.
    const [outer, inner] = [cottagePoint(middle, { x: 0, z: front.step.z[1] }), cottagePoint(middle, { x: 0, z: front.step.z[0] })];
    box(`${id}-step`, "concrete", [outer.x, inner.x], front.step.y, along(front.step.x), { label: "Front step", part: true });
    const half = object.visual.scale.x / 2;
    return { id, z: [middle.z - half, middle.z + half], door: along(front.door), step: along(front.step.x), windows: front.windows.map(along), pipe: middle.z + front.pipe };
  });
  // What the people who live there keep against their fronts, each within
  // 0.9 m of the wall, its front to the green, clear of every door and step
  // and of the downpipes, and solid where a kart touches it, as the
  // square's terrace's things are. Each stands where the kit's plan leaves
  // room, so another plan moves it with the door and windows.
  const WALL_X = ROW.front;
  /** Clear wall either side of a door's step, a downpipe, and anything standing against the front already. */
  const STEP_CLEAR = 0.1;
  const PIPE_CLEAR = 0.1;
  const standing = (front: Front): Span[] =>
    objects.flatMap((object) => {
      if (object.visual.shape === "sphere" || object.id.startsWith(`${front.id}-`)) return [];
      const { position: p, rotation } = object.transform;
      const { x, y, z } = object.visual.scale;
      const turned = Math.abs(Math.sin(radians(rotation.y)));
      const [hx, hz] = [(x * (1 - turned) + z * turned) / 2, (z * (1 - turned) + x * turned) / 2];
      if (p.y + y / 2 <= 0.01 || p.x - hx >= WALL_X || p.x + hx <= WALL_X - 0.9) return [];
      return p.z + hz > front.z[0] && p.z - hz < front.z[1] ? [[p.z - hz, p.z + hz] as Span] : [];
    });
  /**
   * A window's sill stands 5 cm proud of the wall from 0.84 m up: what
   * leans on the wall higher than that keeps this far clear of the
   * window's ends.
   */
  const SILL_CLEAR = 0.05;
  const sills = (front: Front) => front.windows.map(([a, b]): Span => [a - SILL_CLEAR, b + SILL_CLEAR]);
  /** Throws if something tall at the wall stands across a window's sill. */
  const clearOfSills = (front: Front, [a, b]: Span, id: string) => {
    if (sills(front).some(([c, d]) => a < d && b > c)) throw new Error(`${id} stands against a window's sill`);
  };
  /**
   * The stretches of a front's wall free of its step, its downpipe, what
   * stands there, and, for something tall at the wall, its windows' sills,
   * longest first.
   */
  const free = (front: Front, taken: Span[] = [], tall = false) => {
    const blocked = [
      [front.step[0] - STEP_CLEAR, front.step[1] + STEP_CLEAR] as Span,
      [front.pipe - PIPE_CLEAR, front.pipe + PIPE_CLEAR] as Span,
      ...standing(front).map(([a, b]): Span => [a - STEP_CLEAR, b + STEP_CLEAR]),
      ...taken,
      ...(tall ? sills(front) : []),
    ].sort((a, b) => a[0] - b[0]);
    const spans: Span[] = [];
    let at = front.z[0];
    for (const [a, b] of blocked) {
      if (a > at) spans.push([at, Math.min(a, front.z[1])]);
      at = Math.max(at, b);
    }
    if (at < front.z[1]) spans.push([at, front.z[1]]);
    return spans.filter(([a, b]) => b > a).sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
  };
  /** A span `length` long in the middle of a free stretch, which must hold it. */
  const within = ([a, b]: Span, length: number, id: string): Span => {
    if (b - a < length - 1e-9) throw new Error(`${id} has no room against its front`);
    return [(a + b - length) / 2, (a + b + length) / 2];
  };
  const middleOf = ([a, b]: Span) => (a + b) / 2;
  /** Things kept against a front: a pot or tub by its rim, a bicycle, a rose, from the square's terrace's solids. */
  const kept = (id: string, model: keyof typeof TERRACE_PROPS, z: number, out: number) =>
    wallThing(id, model, { x: WALL_X - out, z }, COTTAGE_YAW);
  const pot = (id: string, z: number) => kept(id, "pot-geraniums", z, 0.25);
  const POT = COURSE_MODELS["pot-geraniums"].size.x;
  /** Beside a step, `length` long, on the side away from the downpipe, or toward it given `toward`. */
  const besideStep = (front: Front, length: number, toward = false): Span =>
    (front.pipe > middleOf(front.step)) === toward
      ? [front.step[1] + STEP_CLEAR, front.step[1] + STEP_CLEAR + length]
      : [front.step[0] - STEP_CLEAR - length, front.step[0] - STEP_CLEAR];
  const [north, second, third, fourth, kids] = fronts as [Front, Front, Front, Front, Front];
  // By the street: a bench under the widest window, a pot of geraniums
  // beside the step away from the downpipe, a bicycle leaning on the
  // longest stretch of plain wall left, clear of the window's sill, and a
  // second pot on the step's other side, or, if the downpipe leaves no
  // room there, in the longest stretch of wall left.
  {
    const under = north.windows.reduce((wide, span) => (span[1] - span[0] > wide[1] - wide[0] ? span : wide));
    const benchAt = middleOf(under) - BENCH.length / 2;
    bench("row-cottage-1-bench", WALL_X - 0.02 - BENCH.depth / 2, benchAt);
    const clear = ([a, b]: Span): Span => [a - STEP_CLEAR, b + STEP_CLEAR];
    const first = besideStep(north, POT);
    pot("row-cottage-1-geraniums-1", middleOf(first));
    // The step's other side, if the downpipe leaves room for a pot there.
    const other = besideStep(north, POT, true);
    const roomy = other[0] >= north.z[0] && other[1] <= north.z[1] && (other[1] < north.pipe - PIPE_CLEAR || other[0] > north.pipe + PIPE_CLEAR);
    const BICYCLE = COURSE_MODELS["bicycle-a"].size.x;
    const bicycle = within(free(north, roomy ? [clear(first), clear(other)] : [clear(first)], true)[0]!, BICYCLE, "row-cottage-1-bicycle");
    kept("row-cottage-1-bicycle", "bicycle-a", middleOf(bicycle), 0.25);
    const second = roomy
      ? other
      : within(free(north, [clear(first), clear(bicycle), clear([benchAt, benchAt + BENCH.length])])[0]!, POT, "row-cottage-1-geraniums-2");
    pot("row-cottage-1-geraniums-2", middleOf(second));
  }
  // A climbing rose on the pier between the door and its windows, and a
  // flower border along the longest stretch of wall left.
  {
    const toward = second.windows.filter(([a, b]) => b <= second.step[0] || a >= second.step[1]);
    const nearest = toward.reduce((near, span) =>
      Math.abs(middleOf(span) - middleOf(second.step)) < Math.abs(middleOf(near) - middleOf(second.step)) ? span : near,
    );
    const pier: Span = nearest[1] <= second.step[0] ? [nearest[1], second.step[0]] : [second.step[1], nearest[0]];
    const ROSE = COURSE_MODELS["climbing-rose"].size.x;
    const rose = within(pier, ROSE + 0.1, "row-cottage-2-rose");
    clearOfSills(second, rose, "row-cottage-2-rose");
    kept("row-cottage-2-rose", "climbing-rose", middleOf(rose), 0.15);
    const border = within(free(second, [rose])[0]!, BORDER.x, "row-cottage-2-border");
    placed("row-cottage-2-border", "kerb", { x: WALL_X - 0.02 - BORDER.z / 2, y: BORDER.y / 2, z: middleOf(border) }, BORDER, { x: 0, y: COTTAGE_YAW, z: 0 }, {
      label: "Flower border",
      model: "flower-border-a",
    });
  }
  // A pot of geraniums beside the door, a tub of lavender on the step's
  // other side, and a stack of lugs at the downpipe's end of the front,
  // waiting for collection.
  {
    const TUB = COURSE_MODELS["tub-lavender"].size.x;
    pot("row-cottage-3-geraniums", middleOf(besideStep(third, POT)));
    const tub = besideStep(third, TUB, true);
    clearOfSills(third, tub, "row-cottage-3-lavender");
    kept("row-cottage-3-lavender", "tub-lavender", middleOf(tub), 0.35);
    const stack: Span = third.pipe < middleOf(third.step)
      ? [third.pipe + PIPE_CLEAR, third.pipe + PIPE_CLEAR + LUG_STACK.x]
      : [third.pipe - PIPE_CLEAR - LUG_STACK.x, third.pipe - PIPE_CLEAR];
    clearOfSills(third, stack, "row-cottage-3-lug-stack");
    placed("row-cottage-3-lug-stack", "kerb", { x: WALL_X - 0.05 - LUG_STACK.z / 2, y: LUG_STACK.y / 2, z: middleOf(stack) }, LUG_STACK, { x: 0, y: COTTAGE_YAW, z: 0 }, {
      label: "Stack of lugs, waiting for collection",
      model: "lug-stack",
    });
  }
  // A flower border along the longest stretch of wall clear of the step and
  // the kids' row of lugs, and a pot of geraniums by the step.
  {
    const border = within(free(fourth)[0]!, BORDER.x, "row-cottage-4-border");
    placed("row-cottage-4-border", "kerb", { x: WALL_X - 0.02 - BORDER.z / 2, y: BORDER.y / 2, z: middleOf(border) }, BORDER, { x: 0, y: COTTAGE_YAW, z: 0 }, {
      label: "Flower border",
      model: "flower-border-b",
    });
    pot("row-cottage-4-geraniums", middleOf(besideStep(fourth, POT)));
  }
  // The kids' house: a pot of geraniums either side of the ramp's top, at
  // the wall under the open leaves, clear of the ramp and its props.
  pot("house-geraniums-north", WINDOW.z[0] - STEP_CLEAR - POT / 2);
  pot("house-geraniums-south", WINDOW.z[1] + STEP_CLEAR + POT / 2);
  if (kids.step[1] > WINDOW.z[0] - STEP_CLEAR - POT) throw new Error("The kids' front step reaches the pots by the ramp");

  // ------------------------------------------------------------- 8 The back yards
  // Behind each cottage a paved patio, then a yard down to the back fence,
  // each laid out its own way by whoever lives there: the kid's own lawn
  // with its apple tree, a vegetable garden, a paved yard of pots, a play
  // yard, and an end yard with a brick path to its own double gate onto the
  // street. Board fences close the back and the south end, each yard with
  // its back gate, shut. There is no gate between one yard and the next:
  // the kids found a way north under a post-and-rail fence, under apple
  // trees trained along wires, through a slot they cut in the foot of a
  // hedge, and over a picket fence on a ramp of their own. Out of the back
  // doors, brake on the lawn, left round the apple tree, north through the
  // four neighbors' yards and out of the end yard's gate, then left onto
  // Market Lane.
  const FENCE = { height: 1.6, thick: 0.1 };
  /** The kids' way north through the yards. */
  const THROUGH = 149.5;
  /** The line between each yard and the next, north to south. */
  const BOUNDARY = Array.from({ length: ROW.houses + 1 }, (_, index) => ROW.north + index * PLOT);
  const yardZ = (yard: number): Span => [BOUNDARY[yard]!, BOUNDARY[yard + 1]!];
  const FLOWERS: Ground = { finish: "verge", label: "Flower border", surface: "lawn-grass" };
  /** Clay pavers in herringbone, driven on as the paving they replaced. */
  const BRICKS: Ground = { ...PAVING, finish: "brick" };
  // Yards 1 (the end yard, north) to 5 (the kid's own, south): what each
  // has laid on its ground besides its patio and lawn.
  const YARD_GROUND: ReadonlyArray<ReadonlyArray<readonly [Ground, Patch]>> = [
    [
      [{ ...BRICKS, label: "Brick path" }, { x: [141.6, 151.1], z: [10.5, 11.5] }],
      [{ ...BRICKS, label: "Brick apron inside the gate" }, { x: [147.9, 151.1], z: [ROW.north, 10.5] }],
      [FLOWERS, { x: [142, 147.6], z: [9.3, 10.1] }],
      // Along the back fence, as far as its back gate: in front of the gate,
      // where people walk to it, the bed stops and the lawn runs on (driven
      // on as the border was).
      [FLOWERS, { x: [151.3, 153.3], z: [9.3, 14.5] }],
      [{ finish: "lawn", label: "Lawn before the back gate", surface: "lawn-grass" }, { x: [151.3, 153.3], z: [14.5, 16.2] }],
    ],
    // The sandbox's floor is play sand, as the playground's sandpit is.
    [[{ finish: "sand", label: "Sandbox", surface: "sand" }, { x: [143, 145], z: [22.3, 24.3] }]],
    [[{ finish: "flagstone", label: "Flagstones" }, { x: [145, ROW.yards], z: yardZ(2) }]],
    [
      // Drawn as trodden earth; driven on as before (standard-course).
      [{ finish: "earth", label: "Trodden earth path" }, { x: [148.1, 150.9], z: yardZ(3) }],
      [{ finish: "earth", label: "Trodden earth by the compost" }, { x: [150.9, ROW.yards - FENCE.thick], z: [38.3, BOUNDARY[4]!] }],
    ],
    [[FLOWERS, { x: [152, ROW.yards - FENCE.thick], z: [BOUNDARY[4]! + 0.2, 46.6] }]],
  ];
  for (let yard = 0; yard < ROW.houses; yard += 1) {
    const z = yardZ(yard);
    const patio: Patch = { x: [ROW.back, ROW.back + 2.6], z: [z[0] + 1.2, z[1] - 1.2] };
    // Every patio is of sandstone flagstones.
    lay(`yard-${yard + 1}-patio`, { ...PAVING, finish: "flagstone", label: "Patio" }, patio);
    YARD_GROUND[yard]!.forEach(([ground, patch], index) => lay(`yard-${yard + 1}-ground-${index + 1}`, ground, patch));
    cut({ x: [ROW.back, ROW.yards], z }, [patio, ...YARD_GROUND[yard]!.map(([, patch]) => patch)]).forEach((patch, piece) => {
      lay(`yard-${yard + 1}-lawn-${piece + 1}`, { ...MOWN, label: "Lawn" }, patch);
    });
  }
  // Close-board fences (course-fence.ts draws them; their posts and capping
  // follow the end yard's gate, below).
  box("yard-fence-back", "fence", [ROW.yards - FENCE.thick, ROW.yards], [0, FENCE.height], [ROW.north, ROW.south], { label: "Board fence" });
  box("yard-fence-south", "fence", [ROW.back, ROW.yards], [0, FENCE.height], [ROW.south - FENCE.thick / 2, ROW.south + FENCE.thick / 2], {
    label: "Board fence",
  });
  // Each yard's back gate, shut, hung between two posts in the back fence
  // and set as the back lane's gates are set in their walls: its middle on
  // the fence's yard face, so its face stands 2 cm proud of it, facing into
  // the yard; and its other face, the same way, on the street face, since
  // the back street, which a kart can drive down from Market Lane, sees
  // every one of them.
  const backGateAt = (yard: number) => BOUNDARY[yard]! + 6.1;
  BOUNDARY.slice(0, ROW.houses).forEach((_, yard) => {
    placed(`yard-${yard + 1}-back-gate`, "kerb", vector(ROW.yards - FENCE.thick, BACK_GATE.y / 2, backGateAt(yard)), BACK_GATE, vector(0, -90, 0), {
      label: "Back gate, shut",
      model: "back-gate",
      role: null,
    });
    placed(`yard-${yard + 1}-back-gate-street`, "kerb", vector(ROW.yards, BACK_GATE.y / 2, backGateAt(yard)), BACK_GATE, vector(0, 90, 0), {
      label: "Back gate, shut: its street side",
      model: "back-gate",
      role: null,
    });
  });
  /**
   * A strip of orange rag the kids tied on, each side of every way through:
   * round a post, a trunk, or a stake at `at`, its foot `foot` above the
   * ground, its knot and tails toward the karts' approach from the south.
   * Where a kart passes within reach, its foot is at least 0.22 m up.
   */
  const RAG = COURSE_MODELS["rag-tie"].size;
  const rag = (id: string, at: Point, foot: number) =>
    placed(id, "kerb", vector(at.x, foot + RAG.y / 2, at.z), RAG, ZERO, {
      label: "Strip of rag tied on by the kids",
      model: "rag-tie",
      role: null,
    });
  /** A modelled thing standing on the ground at `at`, turned `yaw`, drawing the solids laid out for it. */
  const dressed = (id: string, model: CourseModel, at: Point, yaw: number, label: string) => {
    const { size } = COURSE_MODELS[model];
    placed(id, "kerb", vector(at.x, size.y / 2, at.z), size, vector(0, yaw, 0), { label, model, role: null });
  };

  // 5, the kid's own yard: lawn, an apple tree with a tire swing, a patio
  // table, a flower border along the back fence. The kids' crash pad is an
  // old mattress stood on edge, a sofa cushion each side of it, and they
  // have set upturned flowerpots round the outside of the bend.
  park("yard-5-apple-tree", "apple-tree", { x: 145, z: 42.6 }, 23);
  // Its tire swing hangs from limb 2, where its upper side branch leaves
  // it (at (145.361, 1.956, 41.702) on the limb's axis, the tree as the
  // park grows it from its ID and turns it 23°): the rope's round turn sits
  // on the limb 8.5 cm above the branch's root, clear of it by 5 mm, so a
  // rope sliding down the rising limb toward the trunk wedges in the
  // crotch. The coils' axis lies on the limb's; the tire's foot is 0.47 m
  // above the lawn, its middle 0.95 m from the trunk and 3.7 m inside the
  // bend from the racing line. Turned 119.9° so the model's limb, rising
  // along (0.361, 0.798, 0.482) in its own frame, lies along the real
  // limb's (0.238, 0.798, -0.553); the tire's hole then faces
  // (0.87, 0, -0.50): toward the back doors one way and the garden path
  // the other.
  const SWING = COURSE_MODELS["tire-swing"].size;
  placed("yard-5-tire-swing", "kerb", vector(145.3812, 0.4678 + SWING.y / 2, 41.655), SWING, vector(0, 119.9, 0), {
    label: "Tire swing",
    model: "tire-swing",
    role: null,
  });
  // The patio table, a slatted oak garden table, over its top and legs.
  const PATIO_TABLE = { x: 140.2, z: 47.95 };
  placed("yard-5-patio-table", "kerb", vector(PATIO_TABLE.x, COURSE_MODELS["patio-table"].size.y / 2, PATIO_TABLE.z), COURSE_MODELS["patio-table"].size, ZERO, {
    label: "Patio table",
    model: "patio-table",
    role: null,
  });
  table("yard-5-patio-table", "Patio table", PATIO_TABLE, { x: 1.4, z: 0.9 }, 0.72, { x: 0.6, z: 0.35 }, 0, true);
  // Each a sofa's back cushion, 50 × 50 × 15 cm, stood on edge like the mattress.
  [-1.3, 1.25].forEach((dz, cushion) => {
    box(`yard-5-cushion-${cushion + 1}`, "steel", [151.55, 151.7], [0, 0.5], [LINE_Z + dz - 0.25, LINE_Z + dz + 0.25], {
      label: "Sofa cushion",
      loose: "cushion",
    });
  });
  for (let pot = 0; pot < 9; pot += 1) {
    const angle = 1.45 - pot * 0.15;
    const at = { x: THROUGH - 5 + 6.6 * Math.cos(angle), z: LINE_Z - 5 + 6.6 * Math.sin(angle) };
    // Light thin-walled clay seed pots: a kart that brakes late sends them
    // flying on its way to the mattress put there to catch it.
    box(`yard-5-flowerpot-${pot + 1}`, "kerb", [at.x - 0.13, at.x + 0.13], [0, 0.18], [at.z - 0.13, at.z + 0.13], {
      label: "Upturned flowerpot",
      loose: "nursery-pot",
    });
  }

  // 5 | 4: a post-and-rail fence. A kart goes under its bottom rail in any
  // bay. From the kids' line to the back fence it is one long bay with no
  // post in it, and nothing stands behind it, so a kart that slides wide
  // out of the back doors still gets through. Rags mark its two ends.
  const RAILS = { posts: [141.1, 143.5, 145.9, 148.3, 153.3], undersides: [0.45, 0.95], z: BOUNDARY[4]! };
  RAILS.posts.forEach((x, index) => {
    post(`yard-rail-post-${index + 1}`, "timber", { x, z: RAILS.z }, 0.06, 1.1, { label: "Fence post" });
  });
  RAILS.undersides.forEach((under, rail) => {
    box(`yard-rail-${rail + 1}`, "timber", [ROW.back, ROW.yards - FENCE.thick], [under, under + THIN], [RAILS.z - 0.05, RAILS.z + 0.05], {
      label: "Fence rail, high enough to drive under",
      overhead: true,
    });
  });
  // Its rags are tied round the posts either side of the kids' bay, between
  // the rails.
  [148.3, 153.3].forEach((x, side) => rag(`yard-rail-rag-${side + 1}`, { x, z: RAILS.z }, 0.57));

  // 4, the vegetable garden: the gardener's cross path of trodden earth,
  // raised beds west of it, one with beans on poles; a tool shed and two
  // compost bays east of it, with bare earth left south of them for turning
  // the wheelbarrow, which stands by the beds.
  // Each bed is drawn by its model, its planted east end toward the path:
  // beans on poles, roots, cabbages, and the salads a kart meets first.
  const BEDS = ["beans", "roots", "cabbages", "leaves"] as const;
  [34.1, 35.9, 37.7, 39.5].forEach((z, bed) => {
    box(`yard-4-bed-${bed + 1}`, "timber", [142.8, 148.1], [0, 0.3], [z, z + 1.2], { label: "Raised bed", part: true });
    const model = `veg-bed-${BEDS[bed]!}` as const;
    const size = COURSE_MODELS[model].size;
    placed(`yard-4-bed-${bed + 1}-planting`, "kerb", vector(145.45, size.y / 2, z + 0.6), size, ZERO, {
      label: "Raised bed, planted",
      model,
      role: null,
    });
  });
  // The tool shed and the compost bays, drawn over their solids, open to
  // the path.
  box("yard-4-shed", "timber", [151.2, 153.3], [0, 1.9], [33.6, 35.8], { label: "Tool shed", part: true });
  const GARDEN_SHED = COURSE_MODELS["garden-shed"].size;
  placed("yard-4-garden-shed", "kerb", vector(152.25, GARDEN_SHED.y / 2, 34.7), GARDEN_SHED, ZERO, { label: "Tool shed", model: "garden-shed", role: null });
  [143.6, 144.8, 146, 147.2].forEach((x, pole) =>
    post(`yard-4-bean-pole-${pole + 1}`, "timber", { x, z: 34.7 }, 0.05, 1.9, { label: "Bean poles", part: true }),
  );
  [36, 37.1].forEach((z, bay) => {
    box(`yard-4-compost-${bay + 1}`, "timber", [151.4, 153.3], [0, 1], [z, z + 1], { label: "Compost bay", part: true });
  });
  const BAYS = COURSE_MODELS["compost-bays"].size;
  placed("yard-4-compost-bays", "kerb", vector(152.35, BAYS.y / 2, 37.05), BAYS, ZERO, { label: "Compost bays", model: "compost-bays", role: null });
  // The wheelbarrow's model is its old box's size, so it is solid as before.
  placed("yard-4-wheelbarrow", "steel", { x: 142.2, y: 0.275, z: 38 }, COURSE_MODELS.wheelbarrow.size, { x: 0, y: 5, z: 0 }, {
    label: "Wheelbarrow",
    model: "wheelbarrow",
  });
  post("yard-4-watering-can", "steel", { x: 148.35, z: 37.4 }, 0.16, 0.3, { label: "Watering can", loose: "watering-can", round: true });

  // 4 | 3: apple trees trained flat along three wires, as orchard people
  // grow them, between a post at each end. A kart goes under the lowest
  // tier between any two trunks; the kids' way is between the trunks at
  // x 148 and 151.
  const WIRES = { posts: [ROW.back + 0.4, 142, 145, 148, 151, ROW.yards - 0.4], tiers: [0.5, 0.95, 1.4], z: BOUNDARY[3]! };
  WIRES.posts.forEach((x, index) => {
    const end = index === 0 || index === WIRES.posts.length - 1;
    post(`yard-espalier-${index + 1}`, "timber", { x, z: WIRES.z }, 0.07, 1.65, {
      label: end ? "Wire post" : "Apple tree trained along the wires",
      part: !end,
      round: !end,
    });
  });
  WIRES.tiers.forEach((under, tier) => {
    box(`yard-espalier-tier-${tier + 1}`, "timber", [WIRES.posts[0]!, WIRES.posts.at(-1)!], [under, under + THIN], [WIRES.z - 0.06, WIRES.z + 0.06], {
      label: "Apple branches trained along a wire, high enough to drive under",
      overhead: true,
      part: true,
    });
  });
  // Each tree is the espalier's model over its trunk and its stretch of
  // the three rails, turned 0 and 180 degrees by turns. Its wires run 4.7 to
  // 5.3 cm above each rail, on the row's center line (the model's own, so
  // they meet without a step where two trees turned apart meet). In the end
  // spans the wires run on alone from the outer trees to the end posts, on
  // the same line, and are made off round each in a band.
  const ESPALIER = COURSE_MODELS["espalier-apple"].size;
  const WIRE = { above: [0.047, 0.053] as Span, thick: 0.003 };
  WIRES.posts.slice(1, -1).forEach((x, tree) => {
    placed(`yard-espalier-tree-${tree + 1}`, "kerb", vector(x, ESPALIER.y / 2, WIRES.z), ESPALIER, vector(0, tree % 2 ? 180 : 0, 0), {
      label: "Apple tree trained along the wires",
      model: "espalier-apple",
      role: null,
    });
  });
  const spans: Array<{ name: string; post: number; from: number; to: number }> = [
    { name: "west", post: WIRES.posts[0]!, from: WIRES.posts[0]! + 0.07, to: WIRES.posts[1]! - ESPALIER.x / 2 },
    { name: "east", post: WIRES.posts.at(-1)!, from: WIRES.posts.at(-2)! + ESPALIER.x / 2, to: WIRES.posts.at(-1)! - 0.07 },
  ];
  for (const { name, post: at, from, to } of spans) {
    WIRES.tiers.forEach((under, tier) => {
      // The model's tiers lie at its rails' middles.
      const y: Span = [under + THIN / 2 + WIRE.above[0], under + THIN / 2 + WIRE.above[1]];
      box(`yard-espalier-wire-${name}-${tier + 1}`, "steel", [from, to], y, [WIRES.z - WIRE.thick / 2, WIRES.z + WIRE.thick / 2], { label: "Training wire", role: null });
      box(`yard-espalier-wire-${name}-${tier + 1}-made-off`, "steel", [at - 0.076, at + 0.076], [y[0] - 0.003, y[1] + 0.003], [WIRES.z - 0.076, WIRES.z + 0.076], {
        label: "Training wire, made off round its post",
        role: null,
      });
    });
  }
  // Its rags are tied round the two trunks either side of the kids' way,
  // between the lowest tier and the next.
  [148, 151].forEach((x, side) => rag(`yard-espalier-rag-${side + 1}`, { x, z: WIRES.z }, 0.585));

  // 3, the paved yard: flagstones from the lawn to the back fence, clay
  // pots in clusters either side of a clear way, two tubs, a birdbath, a
  // bench by the back fence. The kids chalked an arrow north on the flags.
  // The planted pots, each drawn as its plant in its pot over its post
  // (numbered as below), turned its own way.
  const PLANTED: Partial<Record<number, readonly [CourseModel, number, string]>> = {
    1: ["pot-lavender", 30, "Lavender in a pot"],
    4: ["pot-daisies", 200, "Marguerite daisies in a pot"],
    6: ["pot-sweet-peas", 110, "Sweet peas up canes in a pot"],
    8: ["pot-pansies", 300, "Pansies in a pot"],
    11: ["pot-lavender", 165, "Lavender in a pot"],
    14: ["pot-fig", 20, "A young fig tree in a pot"],
    15: ["pot-fig", 235, "A young fig tree in a pot"],
  };
  (
    [
      [148.2, 26.4, 0.22],
      [147.9, 26.9, 0.16],
      [148.3, 27.3, 0.18],
      [147.9, 31.2, 0.2],
      [148.3, 31.7, 0.15],
      [148, 32.3, 0.24],
      [148.4, 32.7, 0.14],
      [150.9, 27, 0.2],
      [151.3, 27.5, 0.15],
      [150.85, 28.1, 0.17],
      [151, 31, 0.22],
      [151.4, 31.6, 0.16],
      [150.9, 32.2, 0.18],
      [145.8, 26.3, 0.3],
      [145.7, 32.4, 0.3],
    ] as const
  ).forEach(([x, z, radius], pot) => {
    // The small pots stand empty, waiting for spring, and a kart shoves them
    // about; the larger ones are planted, far too heavy for a kart to move.
    const loose = radius > 0.18 ? undefined : radius < 0.155 ? "clay-pot-small" : radius < 0.175 ? "clay-pot-medium" : "clay-pot-wide";
    const planted = PLANTED[pot + 1];
    post(`yard-3-pot-${pot + 1}`, "kerb", { x, z }, radius, radius * 2.2, {
      label: loose ? "Clay pot, empty" : "Clay pot, planted",
      loose,
      part: planted ? true : undefined,
      round: true,
    });
    if (planted) dressed(`yard-3-pot-${pot + 1}-planting`, planted[0], { x, z }, planted[1], planted[2]);
  });
  (
    [
      [152.6, 26.2],
      [152.6, 32.5],
    ] as const
  ).forEach(([x, z], tub) => {
    // Each half an old cask of strawberries, drawn over its post.
    post(`yard-3-tub-${tub + 1}`, "timber", { x, z }, 0.4, 0.6, { label: "Planted tub", part: true, round: true });
    dressed(`yard-3-tub-${tub + 1}-strawberries`, "half-barrel-strawberries", { x, z }, tub ? 140 : 25, "Strawberries in half a cask");
  });
  // The birdbath, drawn over its stem and bowl, its lichen on its north (-z) side.
  post("yard-3-birdbath", "obstacleBlock", { x: 147, z: 29.3 }, 0.1, 0.7, { label: "Birdbath", part: true, round: true });
  box("yard-3-birdbath-bowl", "obstacleBlock", [146.62, 147.38], [0.7, 0.82], [28.92, 29.68], { label: "Birdbath", part: true });
  dressed("yard-3-birdbath-stone", "birdbath-stone", { x: 147, z: 29.3 }, 0, "Stone birdbath");
  bench("yard-3-bench", 153, 28.4);
  chalkArrow("yard-3-arrow", { x: THROUGH, z: 31 }, 90, [["west", -1], ["east", 1]]);

  // 3 | 2: a clipped hedge, with a slot the kids cut through its foot on
  // their line, 0.45 m high; the hedge over it still stands. Its three boxes
  // grow as one hedge, the slot's sides and roof cut flat.
  // On the play yard's side, their goal of poles.
  const SLOT = { top: 0.45, x: [148.6, 150.4] as Span, z: [BOUNDARY[2]!, BOUNDARY[2]! + HEDGE.thick] as Span };
  // Each box's solid an undrawn part, drawn as clipped privet over it.
  const yardHedge = (id: string, x: Span, y: Span, label: string, extra: { overhead?: true } = {}) => {
    box(id, "verge", x, y, SLOT.z, { label, part: true, ...extra });
    box(`${id}-privet`, "hedge", x, y, SLOT.z, { label: "Clipped privet", role: null });
  };
  yardHedge("yard-hedge-west", [ROW.back, SLOT.x[0]], [0, HEDGE.height], "Hedge");
  yardHedge("yard-hedge-east", [SLOT.x[1], ROW.yards - FENCE.thick], [0, HEDGE.height], "Hedge");
  yardHedge("yard-hedge-over-slot", SLOT.x, [SLOT.top, HEDGE.height], "Hedge over the kids' slot, high enough to drive under", { overhead: true });
  // Its rags are tied round a stake pushed into each end of the slot, just
  // above it, in the hedge's face toward the kids' approach.
  SLOT.x.forEach((x, side) => {
    const stake = { x: x + (side ? 0.05 : -0.05), z: SLOT.z[1] - 0.05 };
    box(`yard-hedge-stake-${side + 1}`, "timber", [stake.x - 0.015, stake.x + 0.015], [0, HEDGE.height], [stake.z - 0.015, stake.z + 0.015], {
      label: "A stake pushed into the hedge",
      role: null,
    });
    rag(`yard-hedge-rag-${side + 1}`, stake, 0.5);
  });
  const GOAL = { bar: 1.2, x: [148.3, 150.7] as Span, z: BOUNDARY[2]! - 0.2 };
  // Three peeled poles lashed together, drawn over their solids.
  GOAL.x.forEach((x, side) =>
    post(`yard-2-goal-post-${side + 1}`, "timber", { x, z: GOAL.z }, THIN / 2, GOAL.bar + THIN, { label: "The kids' goal: a pole", part: true }),
  );
  box("yard-2-goal-bar", "timber", [GOAL.x[0] - THIN / 2, GOAL.x[1] + THIN / 2], [GOAL.bar, GOAL.bar + THIN], [GOAL.z - THIN / 2, GOAL.z + THIN / 2], {
    label: "The kids' goal: its crossbar",
    overhead: true,
    part: true,
  });
  dressed("yard-2-goal", "pole-goal", { x: (GOAL.x[0] + GOAL.x[1]) / 2, z: GOAL.z }, 0, "The kids' goal of poles");

  // 2, the play yard: lawn, a sandbox, a playhouse, stump stools, a toy
  // wagon and a ball.
  (
    [
      ["north", [142.9, 145.1], [22.2, 22.3]],
      ["south", [142.9, 145.1], [24.3, 24.4]],
      ["west", [142.9, 143], [22.3, 24.3]],
      ["east", [145, 145.1], [22.3, 24.3]],
    ] as const
  ).forEach(([side, x, z]) => box(`yard-2-sandbox-${side}`, "timber", x, [0, 0.2], z, { label: "Sandbox", part: true }));
  // The sandbox, the playhouse (its door to the lawn, west), and the
  // stump stools, each drawn over its solids.
  dressed("yard-2-sandbox", "sandbox", { x: 144, z: 23.3 }, 0, "Sandbox");
  // The toys on its sand, solid as a kart meets them: the castle's three
  // towers, each a round post as wide as its foot, and the zinc pail lying
  // on its side, a box about it, turned as it lies. The spade lies flat on
  // the sand, 3 cm high, and a kart rolls over it.
  (
    [
      [143.888, 23.253, 0.143, 0.233],
      [144.041, 23.073, 0.117, 0.173],
      [144.115, 23.308, 0.112, 0.151],
    ] as const
  ).forEach(([x, z, radius, height], tower) =>
    post(`yard-2-sand-castle-${tower + 1}`, "sand", { x, z }, radius, height, { label: "Sand castle", part: true, round: true }),
  );
  placed("yard-2-sand-pail", "steel", { x: 144.036, y: 0.11, z: 23.699 }, { x: 0.24, y: 0.22, z: 0.22 }, { x: 0, y: -17.7, z: 0 }, {
    label: "Zinc pail",
    part: true,
  });
  box("yard-2-playhouse", "timber", [151.6, 153.3], [0, 1.5], [17.8, 19.8], { label: "Playhouse", part: true });
  dressed("yard-2-playhouse-model", "playhouse", { x: 152.45, z: 18.8 }, 0, "Playhouse");
  (
    [
      [151.6, 22.9],
      [152.2, 23.6],
      [151.5, 24.2],
    ] as const
  ).forEach(([x, z], stool) => {
    post(`yard-2-stool-${stool + 1}`, "timber", { x, z }, 0.2, 0.35, { label: "Stump stool", part: true, round: true });
    dressed(`yard-2-stool-${stool + 1}-stump`, "stump-seat", { x, z }, [0, 130, 250][stool]!, "Stump stool");
  });
  placed("yard-2-toy-wagon", "steel", { x: 146.6, y: 0.15, z: 19.6 }, { x: 0.7, y: 0.3, z: 0.4 }, { x: 0, y: -25, z: 0 }, {
    label: "Toy wagon",
    loose: "toy-wagon",
  });
  // A soccer ball, 22 cm across, resting on the lawn.
  objects.push({
    availability: "standard",
    category: "obstacle",
    collision: collider("solid-obstacle", { radius: 0.11, shape: "sphere" }),
    editable: true,
    id: "yard-2-ball",
    label: "Ball",
    loose: looseType("ball"),
    transform: { position: vector(147.2, 0.11, 21), rotation: ZERO },
    visual: { material: "line", scale: vector(0.22, 0.22, 0.22), shape: "sphere" },
  });
  // Yard 5's mattress, stood on its long edge across the bend with a
  // cushion each side, hit on its tufted west face: loose, so a kart that
  // comes in hard knocks it over. It is its own model's box, upright where
  // it always stood. It is laid out here, after every other loose thing in
  // the yards, rather than with its yard: a room's pages name loose things
  // by their order, so each earlier thing keeps its place.
  box("yard-5-mattress", "kerb", [151.55, 151.85], [0, 0.9], [LINE_Z - 0.95, LINE_Z + 0.95], {
    label: "An old mattress stood on edge (the kids' crash pad)",
    loose: "mattress",
  });

  // 2 | 1: a white picket fence, whole. The kids' ramp goes over it: planks
  // on a ladder up from the play yard, propped on stumps and crates, a
  // little higher than the fence, and two old doors laid end to end down
  // into the end yard. Slow karts roll down the doors; fast ones fly them.
  const PICKET = 0.9;
  box("yard-picket-fence", "timber", [ROW.back, ROW.yards - FENCE.thick], [0, PICKET], [BOUNDARY[1]! - 0.05, BOUNDARY[1]! + 0.05], {
    label: "White picket fence",
    part: true,
  });
  // Drawn as six runs of pickets end to end, each with its post at its west
  // end, the pickets' faces toward the play yard.
  const PICKET_RUN = COURSE_MODELS["picket-run"].size;
  for (let run = 0; run < 6; run += 1) {
    dressed(`yard-picket-run-${run + 1}`, "picket-run", { x: ROW.back + (run + 0.5) * PICKET_RUN.x, z: BOUNDARY[1]! }, 0, "White picket fence");
  }
  const KIDS_RAMP = { flare: 1, foot: 23.2, lip: BOUNDARY[1]! + 0.12, top: 1 };
  const kidsRampRun = KIDS_RAMP.foot - KIDS_RAMP.lip;
  const kidsRampPitch = Math.atan2(KIDS_RAMP.top, kidsRampRun);
  const kidsRampAt = (z: number) => (KIDS_RAMP.top * (KIDS_RAMP.foot - z)) / kidsRampRun;
  const kidsRampUnder = (z: number) => kidsRampAt(z) - THIN / Math.cos(kidsRampPitch) - 0.01;
  const flareEnd = KIDS_RAMP.foot - KIDS_RAMP.flare;
  // The ramp and its props are drawn by its model (below), over its solids.
  slope("yard-ramp-foot", "timber", "z", { at: KIDS_RAMP.foot, y: 0 }, { at: flareEnd, y: kidsRampAt(flareEnd) }, [THROUGH - 1.1, THROUGH + 1.1], {
    label: "Planks splayed at the foot of the kids' ramp",
    part: true,
  });
  slope("yard-ramp-planks", "timber", "z", { at: flareEnd, y: kidsRampAt(flareEnd) }, { at: KIDS_RAMP.lip, y: KIDS_RAMP.top }, [THROUGH - 0.8, THROUGH + 0.8], {
    label: "Planks laid on a ladder (the kids' ramp over the fence)",
    part: true,
  });
  (
    [
      ["stump", 0.3, 0.4, 0.25, "Tree stump propping the ramp"],
      ["crate", 0.55, 0.4, 0.6, "Apple crate propping the ramp"],
      ["crates", 0.82, 0.45, 0.6, "Two apple crates, stacked, propping the ramp"],
    ] as const
  ).forEach(([name, along, length, half, label]) => {
    const south = KIDS_RAMP.foot - along * kidsRampRun;
    box(`yard-ramp-${name}`, "timber", [THROUGH - half, THROUGH + half], [0, kidsRampUnder(south)], [south - length, south], { label, part: true });
  });
  // Its rags are tied round the picket fence's posts either side of the
  // crest. The fence is six copies of its 2.4 m run from the houses' back
  // line, each with a post 0.10 m square at its west end: the posts either
  // side of the crest are the fifth and sixth copies'.
  [4, 5].forEach((copy, side) => rag(`yard-ramp-rag-${side + 1}`, { x: ROW.back + copy * 2.4 + 0.05, z: BOUNDARY[1]! }, 0.3));
  const DOORS_DOWN = { foot: 13.6, from: BOUNDARY[1]! - 0.13, top: KIDS_RAMP.top };
  box("yard-ramp-crest", "timber", [THROUGH - 0.8, THROUGH + 0.8], [KIDS_RAMP.top - THIN, KIDS_RAMP.top], [DOORS_DOWN.from, KIDS_RAMP.lip], {
    label: "The last plank, laid level across the top of the fence",
    part: true,
    role: "drivable-surface",
  });
  dressed("yard-kids-ramp", "kids-ramp", { x: THROUGH, z: (DOORS_DOWN.from + KIDS_RAMP.foot) / 2 }, 0, "The kids' ramp over the picket fence");
  const doorsAt = (z: number) => (DOORS_DOWN.top * (z - DOORS_DOWN.foot)) / (DOORS_DOWN.from - DOORS_DOWN.foot);
  const doorsUnder = (z: number) =>
    doorsAt(z) - THIN / Math.cos(Math.atan2(DOORS_DOWN.top, DOORS_DOWN.from - DOORS_DOWN.foot)) - 0.01;
  const doorsMid = (DOORS_DOWN.from + DOORS_DOWN.foot) / 2;
  slope("yard-doors-down-1", "steel", "z", { at: DOORS_DOWN.from, y: DOORS_DOWN.top }, { at: doorsMid, y: doorsAt(doorsMid) }, [THROUGH - 0.8, THROUGH + 0.8], {
    label: "An old door, the top half of the way down",
    part: true,
  });
  slope("yard-doors-down-2", "steel", "z", { at: doorsMid, y: doorsAt(doorsMid) }, { at: DOORS_DOWN.foot, y: 0 }, [THROUGH - 0.8, THROUGH + 0.8], {
    label: "An old door, the bottom half of the way down",
    part: true,
  });
  box("yard-doors-crates", "timber", [THROUGH - 0.6, THROUGH + 0.6], [0, doorsUnder(DOORS_DOWN.from - 0.45)], [DOORS_DOWN.from - 0.45, DOORS_DOWN.from - 0.05], {
    label: "Apple crates propping the doors",
    part: true,
  });
  // Four old house doors on two rails, drawn over their solids.
  dressed("yard-doors-down", "doors-down", { x: THROUGH, z: (DOORS_DOWN.from + DOORS_DOWN.foot) / 2 }, 0, "Old doors laid down into the end yard");

  // 1, the end yard: open lawn where the karts land; west of their line a
  // brick path from the patio under a rose pergola to a brick apron inside
  // the yard's double gate, a bench, a water butt, flower borders.
  // The pergola and its climbing roses are drawn by its model over its
  // posts; the water butt by its own over its post.
  [143, 145, 147].forEach((x, bay) => {
    [10.3, 11.7].forEach((z, side) => post(`yard-1-pergola-post-${bay * 2 + side + 1}`, "timber", { x, z }, 0.07, 2.2, { label: "Pergola post", part: true }));
  });
  dressed("yard-1-pergola", "rose-pergola", { x: 145, z: 11 }, 0, "Rose pergola");
  bench("yard-1-bench", 15.575, 143.1, "x");
  post("yard-1-water-butt", "steel", { x: 139.6, z: 9.8 }, 0.35, 0.9, { label: "Water butt", part: true, round: true });
  dressed("yard-1-water-butt-model", "water-butt", { x: 139.6, z: 9.8 }, 0, "Water butt");
  // A flower border along the north fence, its back (the model's -z) 2 cm
  // off the fence's face, solid as the green's are.
  const END_BORDER = COURSE_MODELS["flower-border-a"].size;
  placed("yard-1-border", "kerb", vector(144.8, END_BORDER.y / 2, ROW.north + FENCE.thick / 2 + 0.02 + END_BORDER.z / 2), END_BORDER, ZERO, {
    label: "Flower border",
    model: "flower-border-a",
  });
  // The bed along the back fence, to the back gate, sown with daisies.
  const END_DAISIES = COURSE_MODELS["daisy-drift"].size;
  placed("yard-1-daisies", "kerb", vector(152.3, END_DAISIES.y / 2, 12.1), END_DAISIES, ZERO, {
    label: "Daisies in the border",
    model: "daisy-drift",
    role: null,
  });
  // The end yard's own double gate onto the street, both leaves stood open
  // outward, clear of the turn.
  const GATE: Span = [148, 151];
  box("yard-fence-north-west", "fence", [ROW.back, GATE[0]], [0, FENCE.height], [ROW.north - FENCE.thick / 2, ROW.north + FENCE.thick / 2], {
    label: "Board fence",
  });
  box("yard-fence-north-east", "fence", [GATE[1], ROW.yards], [0, FENCE.height], [ROW.north - FENCE.thick / 2, ROW.north + FENCE.thick / 2], {
    label: "Board fence",
  });
  const swing = Math.atan2(0.25, 1.45);
  GATE.forEach((hinge, leaf) => {
    const side = leaf === 0 ? -1 : 1;
    placed(
      `yard-1-gate-leaf-${leaf + 1}`,
      "fence",
      { x: hinge + side * 0.125, y: FENCE.height / 2, z: ROW.north - 0.725 },
      { x: THIN, y: FENCE.height, z: Math.hypot(0.25, 1.45) },
      { x: 0, y: -side * degrees(swing), z: 0 },
      { label: "The end yard's gate, stood open" },
    );
    // A rag round each gatepost, below the capping.
    rag(`yard-1-gate-rag-${leaf + 1}`, { x: hinge + side * 0.05, z: ROW.north }, 1.16);
  });

  // The board fences' posts and capping rail. A post at each end and
  // corner, where each yard's own fence meets the back fence, and either
  // side of each gate, and between them a post every 2.5 m or less; along
  // the top, between gates, a capping rail the posts stand 4 cm proud of.
  // The posts run through the fence's thickness, under a centimeter proud
  // of its faces, and the capping overhangs the boards only above 1.6 m, so
  // a kart meets the boards as it met the fence's box. They draw in the
  // fence's finish, with nothing solid of their own.
  const FENCE_POST = { proud: 0.008, width: 0.1 };
  const CAPPING = { depth: 0.04, overhang: 0.02 };
  const FENCE_POST_TOP = FENCE.height + CAPPING.depth + 0.04;
  const FENCE_BAY = 2.5;
  /** A back gate's posts: their middles, its leaf hung 1 cm clear of each. */
  const gatePosts = (middle: number): Span => {
    const reach = BACK_GATE.x / 2 + 0.01 + FENCE_POST.width / 2;
    return [middle - reach, middle + reach];
  };
  const endPost = FENCE_POST.width / 2;
  const fenceCorner = ROW.yards - FENCE.thick / 2;
  type FenceLine = {
    name: string;
    along: "x" | "z";
    /** The fence's middle, across it. */
    across: number;
    /** Each capping rail's ends. */
    capping: Span[];
    /** The posts that stand where they must; the rest share each bay between them. */
    fixed: number[];
    /** Each gate's posts, with no post or capping between them. */
    gates: Span[];
  };
  const backGates = BOUNDARY.slice(0, ROW.houses).map((_, yard) => gatePosts(backGateAt(yard)));
  const gateInner = (gate: Span): Span => [gate[0] + endPost, gate[1] - endPost];
  const capOverhang = FENCE.thick / 2 + CAPPING.overhang;
  const FENCE_LINES: FenceLine[] = [
    {
      name: "back",
      along: "z",
      across: fenceCorner,
      // Between the gates, stopping short of the end fences' own capping.
      capping: [ROW.north + capOverhang, ...backGates.flatMap(gateInner), ROW.south - capOverhang].reduce<Span[]>(
        (runs, end, index, ends) => (index % 2 === 0 ? [...runs, [end, ends[index + 1]!]] : runs),
        [],
      ),
      fixed: [ROW.north, ...BOUNDARY.slice(1, ROW.houses), ...backGates.flat(), ROW.south],
      gates: backGates,
    },
    { name: "south", along: "x", across: ROW.south, capping: [[ROW.back, ROW.yards]], fixed: [ROW.back + endPost, fenceCorner], gates: [] },
    { name: "north-west", along: "x", across: ROW.north, capping: [[ROW.back, GATE[0]]], fixed: [ROW.back + endPost, GATE[0] - endPost], gates: [] },
    { name: "north-east", along: "x", across: ROW.north, capping: [[GATE[1], ROW.yards]], fixed: [GATE[1] + endPost, fenceCorner], gates: [] },
  ];
  const fencePosts = new Set<string>();
  for (const { name, along, across, capping, fixed, gates } of FENCE_LINES) {
    const sorted = [...fixed].sort((a, b) => a - b);
    const posts = sorted.flatMap((from, index) => {
      const to = sorted[index + 1];
      if (to === undefined || gates.some(([a, b]) => a === from && b === to)) return [from];
      const bays = Math.ceil((to - from) / FENCE_BAY - 1e-9);
      return Array.from({ length: bays }, (_, bay) => from + ((to - from) * bay) / bays);
    });
    const thick: Span = [across - FENCE.thick / 2 - FENCE_POST.proud, across + FENCE.thick / 2 + FENCE_POST.proud];
    let count = 0;
    for (const at of posts) {
      const point = along === "z" ? { x: across, z: at } : { x: at, z: across };
      const key = `${round(point.x)},${round(point.z)}`;
      // A corner's post is the back fence's, as thick both ways.
      if (fencePosts.has(key)) continue;
      fencePosts.add(key);
      const isCorner = round(point.x) === round(fenceCorner) && (round(point.z) === ROW.north || round(point.z) === ROW.south);
      const half = isCorner ? FENCE.thick / 2 + FENCE_POST.proud : FENCE_POST.width / 2;
      const run: Span = [at - half, at + half];
      count += 1;
      box(`yard-fence-${name}-post-${count}`, "fence", along === "z" ? thick : run, [0, FENCE_POST_TOP], along === "z" ? run : thick, {
        label: "Fence post",
        role: null,
      });
    }
    capping.forEach((ends, index) => {
      const width: Span = [across - capOverhang, across + capOverhang];
      box(`yard-fence-${name}-capping-${index + 1}`, "fence", along === "z" ? width : ends, [FENCE.height, FENCE.height + CAPPING.depth], along === "z" ? ends : width, {
        label: "Fence's capping rail",
        role: null,
      });
    });
  }

  // ------------------------------------------------------------- the streets
  // Market Lane carries on east to the back street behind the yards, with
  // mown grass between it and the end yard.
  split(LANE_ON).forEach((patch, index) => lay(`lane-east-${index + 1}`, { finish: "asphalt", label: "Market Lane" }, patch));
  split(BACK_STREET).forEach((patch, index) => lay(`back-street-${index + 1}`, { finish: "asphalt", label: "Back street" }, patch));
  lay("back-street-lane", { finish: "asphalt", label: "The orchard's lane, on from the back street" }, LANE_OUT);
  split(VERGE).forEach((patch, index) => lay(`lane-verge-${index + 1}`, MOWN, patch));

  // ------------------------------------------------------------- gates
  // Each gate is 0.8 m deep along the lap. Recovery is on open ground.
  // The lap closes at the chalk line, after the last gate on Market Lane.
  const weaveEnd = laneAt(WEAVE - 2, 0);
  const weaveRecovery = laneAt(WEAVE - 4, 0);
  const checkpoints = [
    {
      forward: { x: -1, y: 0, z: 0 },
      halfExtents: vector(FRONT, 1.5, 0.4),
      id: "checkpoint-market-lane",
      order: 1,
      position: vector(KINK_X + 4, 1.5, 0),
      recovery: {
        position: vector(KINK_X + 6, 0, 0),
        rotation: vector(0, KART_YAW.west, 0),
      },
      rotation: vector(0, 90, 0),
    },
    {
      forward: vector(ALONG.x, 0, ALONG.z),
      halfExtents: vector(FRONT, 1.5, 0.4),
      id: "checkpoint-lane-end",
      order: 2,
      position: vector(weaveEnd.x, 1.5, weaveEnd.z),
      recovery: {
        position: vector(weaveRecovery.x, 0, weaveRecovery.z),
        rotation: vector(0, KART_YAW.west + KINK, 0),
      },
      rotation: vector(0, 90 + KINK, 0),
    },
    {
      forward: { x: 0, y: 0, z: 1 },
      halfExtents: vector(half, 1.5, 0.4),
      id: "checkpoint-back-lane",
      order: 3,
      position: vector(TURN.x, 1.5, 23.6),
      recovery: {
        position: vector(TURN.x, 0, 22.4),
        rotation: vector(0, KART_YAW.south, 0),
      },
      rotation: vector(0, KART_YAW.south, 0),
    },
    {
      forward: { x: -1, y: 0, z: 0 },
      halfExtents: vector(EXIT.half, 1.5, 0.4),
      id: "checkpoint-playground",
      order: 4,
      position: vector(EXIT.x + 1, 1.5, EXIT.z),
      recovery: {
        position: vector(PLAYGROUND.x[0] + 1.5, 0, EXIT.z),
        rotation: vector(0, KART_YAW.west, 0),
      },
      rotation: vector(0, KART_YAW.west, 0),
    },
    {
      // Across the whole hall just past the deck's end, and tall enough for
      // a kart in the air off it.
      forward: { x: -1, y: 0, z: 0 },
      halfExtents: vector((face.south - face.north) / 2, 1.5, 0.4),
      id: "checkpoint-long-table",
      order: 5,
      position: vector(DECK.x[0] - 0.8, 1.5, EXIT.z),
      recovery: {
        position: vector(HALL.x[0] - 3, 0, EXIT.z),
        rotation: vector(0, KART_YAW.west, 0),
      },
      rotation: vector(0, KART_YAW.west, 0),
    },
    {
      // Half way round the lime, heading south.
      forward: { x: 0, y: 0, z: 1 },
      halfExtents: vector((ARC - SEAT) / 2, 1.5, 0.4),
      id: "checkpoint-carousel",
      order: 6,
      position: vector(LIME.x - (ARC + SEAT) / 2, 1.5, LIME.z),
      recovery: {
        position: vector(about((ARC + SEAT) / 2, 50).x, 0, about((ARC + SEAT) / 2, 50).z),
        rotation: vector(0, KART_YAW.west + 50, 0),
      },
      rotation: vector(0, KART_YAW.south, 0),
    },
    {
      // Out of the square, heading east for the roofs.
      forward: { x: 1, y: 0, z: 0 },
      halfExtents: vector((LIME.z + ARC - face.south - HEDGE.thick) / 2, 1.5, 0.4),
      id: "checkpoint-square-out",
      order: 7,
      position: vector(HALL.x[0] - 1, 1.5, (LIME.z + ARC + face.south + HEDGE.thick) / 2),
      recovery: {
        position: vector(HALL.x[0] - 3, 0, (LIME.z + ARC + face.south + HEDGE.thick) / 2),
        rotation: vector(0, KART_YAW.east, 0),
      },
      rotation: vector(0, KART_YAW.east, 0),
    },
    {
      // On the first roof, past the top of the ramp: a kart that drops
      // into the ginnel comes back here, with the lane ahead as its run-up.
      forward: { x: 1, y: 0, z: 0 },
      halfExtents: vector((ROOF.z[1] - ROOF.z[0]) / 2, 1.5, 0.4),
      id: "checkpoint-roof",
      order: 8,
      position: vector(CLIMB.x[1] + 2, ROOF.height + 1.5, (ROOF.z[0] + ROOF.z[1]) / 2),
      recovery: {
        position: vector(CLIMB.x[1] + 3.5, ROOF.height, (KICKER.z[0] + KICKER.z[1]) / 2),
        rotation: vector(0, KART_YAW.east, 0),
      },
      rotation: vector(0, KART_YAW.east, 0),
    },
    {
      // On the second roof, past where karts land.
      forward: { x: 1, y: 0, z: 0 },
      halfExtents: vector((ROOF.z[1] - ROOF.z[0]) / 2, 1.5, 0.4),
      id: "checkpoint-over-the-gap",
      order: 9,
      position: vector(WORKSHOP_B[0] + 9, ROOF.height + 1.5, (ROOF.z[0] + ROOF.z[1]) / 2),
      recovery: {
        position: vector(WORKSHOP_B[0] + 11, ROOF.height, (KICKER.z[0] + KICKER.z[1]) / 2),
        rotation: vector(0, KART_YAW.east, 0),
      },
      rotation: vector(0, KART_YAW.east, 0),
    },
    {
      // Across the whole green, on the way to the house. A kart that goes
      // in at the window and comes to grief inside comes back here, with
      // the path ahead as its run-up to the ramp.
      forward: { x: 1, y: 0, z: 0 },
      halfExtents: vector((GREEN[0].z[1] - GREEN[0].z[0]) / 2, 1.5, 0.4),
      id: "checkpoint-green",
      order: 10,
      position: vector(95, 1.5, (GREEN[0].z[0] + GREEN[0].z[1]) / 2),
      recovery: {
        position: vector(97, 0, LINE_Z),
        rotation: vector(0, KART_YAW.east, 0),
      },
      rotation: vector(0, KART_YAW.east, 0),
    },
    {
      // Just outside the back doors, as wide as the patio.
      forward: { x: 1, y: 0, z: 0 },
      halfExtents: vector((PLOT - 2.4) / 2, 1.5, 0.4),
      id: "checkpoint-back-doors",
      order: 11,
      position: vector(KIDS_HOUSE.back[1] + 1.1, 1.5, (KIDS_HOUSE.z[0] + KIDS_HOUSE.z[1]) / 2),
      recovery: {
        position: vector(ROW.back + 1.9, 0, LINE_Z),
        rotation: vector(0, KART_YAW.east, 0),
      },
      rotation: vector(0, KART_YAW.east, 0),
    },
    {
      // Across the paved yard, house to back fence. A kart recovers on the
      // flags with a run-up to the hedge's slot and the kids' ramp.
      forward: { x: 0, y: 0, z: -1 },
      halfExtents: vector((ROW.yards - ROW.back) / 2, 1.5, 0.4),
      id: "checkpoint-back-yards",
      order: 12,
      position: vector((ROW.back + ROW.yards) / 2, 1.5, (BOUNDARY[2]! + BOUNDARY[3]!) / 2),
      recovery: {
        position: vector(THROUGH, 0, (BOUNDARY[2]! + BOUNDARY[3]!) / 2 - 1),
        rotation: vector(0, KART_YAW.north, 0),
      },
      rotation: vector(0, KART_YAW.north, 0),
    },
    {
      // Across Market Lane and all the open ground north of it, heading
      // home: a kart that runs wide out of the end yard's gate still counts.
      forward: { x: -1, y: 0, z: 0 },
      halfExtents: vector((ROW.north - GROUND.z[0]) / 2, 1.5, 0.4),
      id: "checkpoint-lane-east",
      order: 13,
      position: vector(ROW.front, 1.5, (ROW.north + GROUND.z[0]) / 2),
      recovery: {
        position: vector(ROW.front - 2, 0, 0),
        rotation: vector(0, KART_YAW.west, 0),
      },
      rotation: vector(0, KART_YAW.west, 0),
    },
  ];

  // The orchard's field gate, where the lane leaves the clearing for the
  // valley road: a pair of half gates meeting on the lane's middle, each
  // leaf hung as a door on its own post, as the habitat stands them on the
  // fence (course-clearing.ts), and swinging either way. Timber: they sound
  // as wood. The clearing draws their laths in the boxes' places.
  for (const leaf of getCourseClearingGateLeaves(ENCLOSURE)) {
    placed(leaf.id, "timber", leaf.position, leaf.size, leaf.rotation, {
      door: { hinge: leaf.hinge, opens: "front", stop: COURSE_CLEARING_GATE_DOOR.stop, type: { ...COURSE_CLEARING_GATE_DOOR.type } },
      label: `Orchard field gate, ${leaf.hinge === "right" ? "east" : "west"} leaf`,
    });
  }

  // ------------------------------------------------------------- the lanterns
  // The village's lanterns, lit at dusk (PR 8.10; course-village-lamps.ts):
  // the smith's one sage lantern, on an oak post, a wall bracket, an iron
  // standard on a wall top, or a hook and chain, each put up by the people
  // who needed it, and none lighting a branch the race does not take. Each
  // is placed by its fixing (a post's foot, a bracket's plate's foot on its
  // wall's face, a standard's base on the wall top, a hook's top under its
  // beam), its arm or crook toward `yaw`; the mesh's middle lies `offset`
  // from it, turned with it. Its solids, if any, are given from the fixing.
  const LANTERN_OFFSET: Record<"lantern-hung" | "lantern-post" | "lantern-standard" | "lantern-wall", Vector> = {
    "lantern-hung": { x: 0, y: -0.4, z: 0 },
    "lantern-post": { x: 0, y: 1.67, z: 0.2 },
    "lantern-standard": { x: 0, y: 0.425, z: 0.12 },
    "lantern-wall": { x: 0, y: 0.31, z: 0.3 },
  };
  type LanternSolid = { finish: Finish; name: string; size: Vector; at: Vector };
  const POST_SOLIDS: LanternSolid[] = [
    { at: { x: 0, y: 0.15, z: 0 }, finish: "kerb", name: "foot", size: { x: 0.3, y: 0.3, z: 0.3 } },
    { at: { x: 0, y: 1.8, z: 0 }, finish: "timber", name: "post", size: { x: 0.14, y: 3, z: 0.14 } },
  ];
  function lantern(id: string, model: keyof typeof LANTERN_OFFSET, fixing: Vector, yaw: number, label: string, solids: readonly LanternSolid[] = []) {
    const [cos, sin] = [Math.cos(radians(yaw)), Math.sin(radians(yaw))];
    const turned = ({ x, y, z }: Vector) => vector(fixing.x + x * cos + z * sin, fixing.y + y, fixing.z - x * sin + z * cos);
    placed(id, "kerb", turned(LANTERN_OFFSET[model]), COURSE_MODELS[model].size, vector(0, yaw, 0), { label, model, role: null });
    for (const solid of solids) {
      placed(`${id}-${solid.name}`, solid.finish, turned(solid.at), solid.size, vector(0, yaw, 0), { label, part: true });
    }
  }
  // 1. The parish's, at Market Lane's west end, west of the market cross,
  // its arm out over the lane.
  lantern("lantern-market-cross", "lantern-post", vector(65.9, 0, -5.2), 0, "Lantern on an oak post", POST_SOLIDS);
  // 2. The end house's, on the pier beside its archway's mouth on the weave,
  // 0.45 m from the arch's edge, its lantern's top level with the arch's.
  {
    const house = objects.find((object) => object.id === "end-house")!;
    const yaw = house.transform.rotation.y;
    const [cos, sin] = [Math.cos(radians(yaw)), Math.sin(radians(yaw))];
    const [u, v] = [-1.95, house.visual.scale.z / 2];
    const { x, z } = house.transform.position;
    lantern("lantern-arch", "lantern-wall", vector(x + u * cos + v * sin, 2.7 - 0.53, z - u * sin + v * cos), yaw, "Lantern on a wall bracket");
  }
  // 3. The back lane's households', on an iron standard on the east yard
  // wall's top beside their two gates, over the lane's edge.
  {
    const wall = objects.find((object) => object.id === "back-lane-wall-2-left")!;
    lantern("lantern-back-lane", "lantern-standard", vector(wall.transform.position.x, wall.visual.scale.y, 24.4), -90, "Lantern on an iron standard");
  }
  // 6. The crate shop's, hung on a hook and chain from its store's south
  // eave, near the workshop's end wall where the eave is high enough to
  // walk under: its front eave is 1 m up.
  lantern("lantern-crate-store", "lantern-hung", vector(73, storeUnder(73), 48.1), 0, "Lantern on a hook and chain", [
    { at: { x: 0, y: -0.59, z: 0 }, finish: "steel", name: "lantern", size: { x: 0.25, y: 0.42, z: 0.25 } },
  ]);
  // 7. The cottagers', on the green at the end of the long table they sit
  // out at, its arm toward the table.
  lantern("lantern-green", "lantern-post", vector(101.8, 0, 53.7), 180, "Lantern on an oak post", POST_SOLIDS);
  // 8. The village's, on the back street's west verge where the orchard
  // lane comes in, its arm out over the street.
  lantern("lantern-street-mouth", "lantern-post", vector(152.6, 0, 56.5), 90, "Lantern on an oak post", POST_SOLIDS);
  // 11. The corner house's, on Market Lane's north terrace's east gable,
  // 0.8 m from its front corner, over the lane east.
  {
    const terrace = objects.find((object) => object.id === "lane-houses-north")!;
    const gable = terrace.transform.position.x + terrace.visual.scale.x / 2;
    lantern("lantern-lane-corner", "lantern-wall", vector(gable, 3.4 - 0.53, -5), 90, "Lantern on a wall bracket");
  }

  return {
    checkpoints,
    courseId: "longeron-crossing",
    enclosure: ENCLOSURE,
    name: "Longeron Crossing",
    objects,
    schemaVersion: 16,
    start: {
      // The chalk line on Market Lane, crossed heading west.
      gateHalfExtents: vector(FRONT, 1.5, 0.4),
      id: "start-position",
      position: vector(LINE_X, 0, 0),
      rotation: vector(0, KART_YAW.west, 0),
      spawnDistance: 0.6,
    },
    units: "meters",
  };
}

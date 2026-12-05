/**
 * Longeron Crossing's blockout: the village's lap as plain boxes, built beat
 * by beat from the agreed layout, so a change to the layout is a change here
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
 * off the second roof into the timber yard, and home by the cart track
 * through the orchard.
 */

type Vector = { x: number; y: number; z: number };

type Finish =
  | "asphalt"
  | "concrete"
  | "kerb"
  | "lawn"
  | "line"
  | "obstacleBlock"
  | "steel"
  | "timber"
  | "verge";

type Role = "drivable-surface" | "solid-obstacle";

type BlockoutObject = {
  availability: "standard";
  category: "surface" | "obstacle" | "feature" | "marker";
  collision: Record<string, unknown> | null;
  editable: boolean;
  id: string;
  label?: string;
  overhead?: true;
  park?: "ornamental-tree" | "shade-tree";
  transform: { position: Vector; rotation: Vector };
  visual: { material: Finish; scale: Vector; shape: "box" | "cylinder" };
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
  category?: BlockoutObject["category"];
  /** How hard the solid drags on a kart that rubs along it (0.7 unless given). */
  friction?: number;
  label?: string;
  overhead?: boolean;
  role?: Role | null;
  surface?: "lawn-grass" | "short-grass" | "standard-course";
};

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
    { category, friction, label, overhead, role = "solid-obstacle", surface }: BoxOptions,
  ) {
    objects.push({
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
              halfExtents: vector(size.x / 2, size.y / 2, size.z / 2),
              shape: "box",
            },
            surface,
            friction,
          )
        : null,
      editable: true,
      id,
      ...(label ? { label } : {}),
      ...(overhead ? { overhead: true as const } : {}),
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
    { label, round: isRound = false }: { label?: string; round?: boolean } = {},
  ) {
    if (!isRound) {
      box(
        id,
        finish,
        [at.x - halfWidth, at.x + halfWidth],
        [0, height],
        [at.z - halfWidth, at.z + halfWidth],
        { label },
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
    const size = {
      "ornamental-tree": { x: 3.8, y: 4.8, z: 3.8 },
      "shade-tree": { x: 7.8, y: 10.5, z: 7.8 },
    }[kind];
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
   * or along x when told to.
   */
  const BENCH = { depth: 0.3, leg: 0.1, length: 1.8, seat: [0.35, 0.45] as Span };
  function bench(id: string, across: number, from: number, along: "x" | "z" = "z") {
    const depth: Span = [across - BENCH.depth / 2, across + BENCH.depth / 2];
    const part = (name: string, run: Span, y: Span, options: BoxOptions) =>
      along === "z"
        ? box(`${id}-${name}`, "timber", depth, y, run, options)
        : box(`${id}-${name}`, "timber", run, y, depth, options);
    part("seat", [from, from + BENCH.length], BENCH.seat, {
      label: "Bench seat, high enough to drive under",
      overhead: true,
    });
    [from, from + BENCH.length - BENCH.leg].forEach((start, leg) => {
      part(`leg-${leg + 1}`, [start, start + BENCH.leg], [0, BENCH.seat[0]], { label: "Bench leg" });
    });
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
  const GROUND = { x: [-25, 118], z: [-20, 70] } as const;
  // Its east wall carries on the line of the back lane's west wall.
  const PLAYGROUND: Patch = { x: [16, 31.5], z: [27.5, 41] };
  // The orchard behind Market Lane's south terrace and round the end house,
  // with the timber yard and the cart track in it (6 The way down).
  const ORCHARD: readonly Patch[] = [
    { x: [72, 110], z: [12, 58] },
    { x: [97, 110], z: [-6, 12] },
  ];
  const CELL = { x: 13, z: 15 };
  for (let column = 0; column * CELL.x < GROUND.x[1] - GROUND.x[0]; column += 1) {
    for (let row = 0; row * CELL.z < GROUND.z[1] - GROUND.z[0]; row += 1) {
      const x: Span = [GROUND.x[0] + column * CELL.x, GROUND.x[0] + (column + 1) * CELL.x];
      const z: Span = [GROUND.z[0] + row * CELL.z, GROUND.z[0] + (row + 1) * CELL.z];
      const lane = x[0] >= 40 && x[1] <= 105 && z[0] >= -20 && z[1] <= 25;
      const pieces = cut({ x, z }, [PLAYGROUND, ...ORCHARD]);
      pieces.forEach((piece, index) => {
        const part = pieces.length > 1 ? `-${index + 1}` : "";
        box(`ground-${column + 1}-${row + 1}${part}`, lane ? "asphalt" : "concrete", piece.x, [-0.5, 0], piece.z, {
          category: "surface",
          role: "drivable-surface",
        });
      });
    }
  }

  /** A kart's yaw facing each way: its nose is its local -z. */
  const KART_YAW = { east: -90, north: 0, south: 180, west: 90 } as const;
  const HOUSE = 6.4;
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

  box("lane-houses-north", "obstacleBlock", [KINK_X + 2, LANE_EAST], [0, HOUSE], [-FRONT - 7.2, -FRONT], {
    label: "Terrace, north side of Market Lane",
  });
  box("lane-houses-south", "obstacleBlock", [KINK_X - 2, LANE_EAST], [0, HOUSE], [FRONT, FRONT + 7.2], {
    label: "Terrace, south side of Market Lane",
  });
  // Side stalls, 2.4 m long: a counter with crates stacked beneath, under
  // a canopy. Their fronts are the lane's edges.
  const STALL = 2.4;
  const stallCount = Math.floor((LANE_EAST - 1 - (KINK_X + 3)) / (STALL + 0.6));
  for (const [side, sign] of [["north", -1], ["south", 1]] as const) {
    for (let stall = 0; stall < stallCount; stall += 1) {
      const west = KINK_X + 3 + stall * (STALL + 0.6);
      const id = `lane-stall-${side}-${stall + 1}`;
      const z: Span = sign < 0 ? [-FRONT, -OPEN] : [OPEN, FRONT];
      box(id, "timber", [west, west + STALL], [0, 0.78], z, { label: "Stall, crates beneath" });
      box(`${id}-canopy`, "verge", [west - 0.2, west + STALL + 0.2], [2.1, 2.2], [z[0] - (sign < 0 ? 0 : 0.6), z[1] + (sign < 0 ? 0.6 : 0)], {
        label: "Stall canopy",
        role: null,
      });
    }
  }
  box("lane-chalk-line", "line", [LINE_X - 0.05, LINE_X + 0.05], [0, 0.004], [-OPEN, OPEN], {
    label: "Chalk start line",
    role: null,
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
  laneBox("weave-houses-north", "obstacleBlock", [3, WEAVE], [0, HOUSE], [-FRONT - 7.2, -FRONT], {
    label: "Terrace, north side of the weave",
  });
  laneBox("weave-houses-south", "obstacleBlock", [0, WEAVE], [0, HOUSE], [FRONT, FRONT + 7.2], {
    label: "Terrace, south side of the weave",
  });
  // Stalls set end-on, stacked with crates beneath: 8 m apart, each reaching
  // just past the middle, so there is no straight line through.
  [4, 12, 20].forEach((along, index) => {
    const north = index % 2 === 0;
    laneBox(
      `weave-stall-${index + 1}`,
      "timber",
      [along - 0.6, along + 0.6],
      [0, 0.9],
      north ? [-FRONT, 0.2] : [-0.2, FRONT],
      { label: "Stall set end-on, crates beneath" },
    );
    laneBox(
      `weave-stall-${index + 1}-canopy`,
      "verge",
      [along - 0.9, along + 0.9],
      [2.1, 2.2],
      north ? [-FRONT, 0.5] : [-0.5, FRONT],
      { label: "Stall canopy", role: null },
    );
  });
  // The market cross, in the wedge the kink leaves on its outside, with a
  // yard wall closing the wedge behind it.
  box("market-cross-wall", "kerb", [KINK_X - 8, KINK_X + 2.2], [0, 1.4], [-FRONT - 3.6, -FRONT - 2.8], {
    label: "Yard wall behind the market cross",
  });
  box("market-cross-steps", "kerb", [KINK_X - 0.6, KINK_X + 1.2], [0, 0.45], [-FRONT - 2.2, -FRONT - 0.4], {
    label: "Market cross: steps",
  });
  post("market-cross", "kerb", { x: KINK_X + 0.3, z: -FRONT - 1.3 }, 0.18, 3.2, {
    label: "Market cross",
    round: true,
  });

  // ------------------------------------------------------------- 2 The back lane
  // The back lane behind the yards: through a covered archway under the
  // lane's end house, a blind left between yard walls a kart cannot see
  // over, a half-turn right, and out into the playground, which it crosses
  // on one long sweep: under the climbing frame's bridge and along under
  // the swings.
  const WALL = { height: 1.8, thick: 0.2 };
  const half = LANE / 2;
  const ARCH_END = 33.2;
  laneBox("end-house-north", "obstacleBlock", [WEAVE, ARCH_END], [0, HOUSE], [-7, -half], {
    label: "End house, north of the archway",
  });
  laneBox("end-house-south", "obstacleBlock", [WEAVE, ARCH_END], [0, HOUSE], [half, 7], {
    label: "End house, south of the archway",
  });
  laneBox("end-house-over", "obstacleBlock", [WEAVE, ARCH_END], [2.7, HOUSE], [-half, half], {
    label: "End house, over the archway",
    overhead: true,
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
      { label: "Yard wall" },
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
  // Sorting crates left out against the wall, off the racing line.
  box("back-lane-crates-1", "timber", [TURN.x - half, TURN.x - half + 0.4], [0, 0.5], [22.95, 23.45], {
    label: "Sorting crates",
  });
  // Back gates, flush in the walls.
  (
    [
      [TURN.x + half, 23.1],
      [TURN.x - half, 21.9],
    ] as const
  ).forEach(([at, along], index) => {
    box(`back-lane-gate-${index + 1}`, "timber", [at - 0.02, at + 0.02], [0, 1.7], [along - 0.45, along + 0.45], {
      label: "Back gate",
      role: null,
    });
  });

  // The playground, laid out for the people who use it. A flagged footpath
  // runs round two sides, from the lane along the north wall and down the
  // west wall to the way out to the market hall; nothing stands on it. The
  // rest is the play area: earth beaten bare by feet, grass left between it
  // and the walls, a sandpit, and the climbing frame and swings in the middle.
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
  const SANDPIT = { half: { x: 3, z: 1.15 }, x: 22.6, z: 37.3 };
  // The earth is worn bare only where feet go: grass is left between it
  // and the east and south walls.
  const EARTH = { east: 29.8, south: 39.2 };
  type Floor = "earth" | "footpath" | "grass" | "sand";
  const floorAt = (at: Point): Floor =>
    offLine(at, [TURN, mouth]) <= half || offLine(at, footpath) <= FOOTPATH.half || (at.x < FOOTPATH.west && Math.abs(at.z - EXIT.z) < EXIT.half)
      ? "footpath"
      : ((at.x - SANDPIT.x) / SANDPIT.half.x) ** 2 + ((at.z - SANDPIT.z) / SANDPIT.half.z) ** 2 <= 1
        ? "sand"
        : at.x < FOOTPATH.west || at.z < FOOTPATH.north || at.x > EARTH.east || at.z > EARTH.south
          ? "grass"
          : "earth";
  // Sand is the slowest ground there is; the earth grips like paving until
  // the game has a surface of its own for it.
  const FLOOR: Record<Floor, { finish: Finish; label: string; surface?: BoxOptions["surface"] }> = {
    earth: { finish: "kerb", label: "Beaten earth of the play area" },
    footpath: { finish: "obstacleBlock", label: "Flagged footpath" },
    grass: { finish: "lawn", label: "Grass along the wall", surface: "short-grass" },
    sand: { finish: "line", label: "Sandpit", surface: "lawn-grass" },
  };
  // The playground is laid in half-metre squares, flush with one another,
  // each by what its middle is, and joined into strips.
  const SQUARE = 0.5;
  for (let row = 0; PLAYGROUND.z[0] + row * SQUARE < PLAYGROUND.z[1]; row += 1) {
    const z: Span = [PLAYGROUND.z[0] + row * SQUARE, PLAYGROUND.z[0] + (row + 1) * SQUARE];
    const floor = (x: number) => floorAt({ x: x + SQUARE / 2, z: (z[0] + z[1]) / 2 });
    let from = PLAYGROUND.x[0];
    let strip = 0;
    for (let x = PLAYGROUND.x[0] + SQUARE; x < PLAYGROUND.x[1] + SQUARE / 2; x += SQUARE) {
      const end = x > PLAYGROUND.x[1] - SQUARE / 2;
      if (!end && floor(x) === floor(from)) continue;
      const laid = FLOOR[floor(from)];
      strip += 1;
      box(`playground-${floor(from)}-${row + 1}-${strip}`, laid.finish, [from, end ? PLAYGROUND.x[1] : x], [-0.5, 0], z, {
        category: "surface",
        label: laid.label,
        role: "drivable-surface",
        ...(laid.surface ? { surface: laid.surface } : {}),
      });
      from = x;
    }
  }
  const wallTop: Span = [0, WALL.height];
  // The north and east walls stop where the lane's walls meet them.
  const opening = SLANT * Math.SQRT1_2 + half * Math.SQRT1_2;
  box("playground-wall-north", "kerb", [PLAYGROUND.x[0] - WALL.thick, TURN.x - opening], wallTop, [PLAYGROUND.z[0] - WALL.thick, PLAYGROUND.z[0]], { label: "Yard wall" });
  box("playground-wall-east", "kerb", [PLAYGROUND.x[1], PLAYGROUND.x[1] + WALL.thick], wallTop, [TURN.z + opening, PLAYGROUND.z[1]], { label: "Yard wall" });
  box("playground-wall-south", "kerb", [PLAYGROUND.x[0] - WALL.thick, PLAYGROUND.x[1] + WALL.thick], wallTop, [PLAYGROUND.z[1], PLAYGROUND.z[1] + WALL.thick], { label: "Yard wall" });
  box("playground-wall-west-north", "kerb", [PLAYGROUND.x[0] - WALL.thick, PLAYGROUND.x[0]], wallTop, [PLAYGROUND.z[0], EXIT.z - EXIT.half], { label: "Yard wall" });
  box("playground-wall-west-south", "kerb", [PLAYGROUND.x[0] - WALL.thick, PLAYGROUND.x[0]], wallTop, [EXIT.z + EXIT.half, PLAYGROUND.z[1]], { label: "Yard wall" });
  // The way out to the market hall, as wide as the lane.
  box("playground-exit-wall-north", "kerb", [EXIT.x, PLAYGROUND.x[0]], wallTop, [EXIT.z - EXIT.half - WALL.thick, EXIT.z - EXIT.half], { label: "Yard wall" });
  box("playground-exit-wall-south", "kerb", [EXIT.x, PLAYGROUND.x[0]], wallTop, [EXIT.z + EXIT.half, EXIT.z + EXIT.half + WALL.thick], { label: "Yard wall" });
  box("playground-shed", "timber", [PLAYGROUND.x[1] - 1.6, PLAYGROUND.x[1] - 0.2], [0, 2], [PLAYGROUND.z[1] - 1.5, PLAYGROUND.z[1] - 0.3], {
    label: "Games shed",
  });

  // A raised garden bed keeps the play area off the footpath: small
  // children do not run out onto it, and the village grows something on
  // every spare strip. It runs the length of the north footpath and turns
  // down the west one to the way out, open only at its two ends, where
  // people step in. It is also what makes the race go through the
  // playground: the footpath is the inside of the corner, and without the
  // bed a kart cuts straight from it to the way out, past everything. The
  // bed stops short of the lane's slant, and is shallow at that end.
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
    box(`playground-bed-${side}-soil`, "verge", [x[0] + BED.board, x[1] - BED.board], [BED.height, BED.height + 0.01], [z[0] + BED.board, z[1] - BED.board], {
      label: "Soil of the garden bed",
      role: null,
    });
  });

  // The climbing frame, in the middle: two towers on legs, 2 m apart, and
  // a rope bridge between them with its planks 0.9 m up. The race passes
  // under the bridge; a kart also fits under a tower, between its legs.
  // The north tower stands a step from the garden bed: no kart gets
  // between them.
  const FRAME = { deck: [0.8, 0.9] as Span, gap: 2, leg: 0.1, rail: 1.6, tower: 1.2, x: 24.3 };
  const bridgeZ: Span = [sweepAt(FRAME.x) - FRAME.gap / 2, sweepAt(FRAME.x) + FRAME.gap / 2];
  const towerX: Span = [FRAME.x - FRAME.tower / 2, FRAME.x + FRAME.tower / 2];
  (
    [
      ["north", [bridgeZ[0] - FRAME.tower, bridgeZ[0]]],
      ["south", [bridgeZ[1], bridgeZ[1] + FRAME.tower]],
    ] as const
  ).forEach(([side, z]) => {
    box(`playground-tower-${side}`, "timber", towerX, FRAME.deck, z, {
      label: "Climbing frame tower, high enough to drive under",
      overhead: true,
    });
    towerX.forEach((x, column) => {
      z.forEach((at, rowOf) => {
        const legX: Span = column === 0 ? [x, x + FRAME.leg] : [x - FRAME.leg, x];
        const legZ: Span = rowOf === 0 ? [at, at + FRAME.leg] : [at - FRAME.leg, at];
        box(`playground-tower-${side}-leg-${column * 2 + rowOf + 1}`, "timber", legX, [0, FRAME.deck[0]], legZ, { label: "Tower leg" });
        box(`playground-tower-${side}-post-${column * 2 + rowOf + 1}`, "timber", legX, [FRAME.deck[1], FRAME.rail], legZ, { label: "Tower rail post", role: null });
      });
    });
  });
  box("playground-bridge", "timber", [FRAME.x - 0.4, FRAME.x + 0.4], [FRAME.deck[0] - 0.04, FRAME.deck[1] - 0.04], bridgeZ, {
    label: "Rope bridge, 0.9 m up: the race passes under it",
    overhead: true,
  });
  for (const [side, x] of [["east", FRAME.x + 0.4], ["west", FRAME.x - 0.4]] as const) {
    box(`playground-bridge-rope-${side}`, "steel", [x - 0.02, x + 0.02], [1.4, 1.44], bridgeZ, { label: "Bridge rope", role: null });
  }
  // Its slide, down from the south tower into the sandpit.
  slope("playground-slide", "steel", "z", { at: bridgeZ[1] + FRAME.tower, y: FRAME.deck[1] }, { at: SANDPIT.z + 0.7, y: 0.05 }, [FRAME.x - 0.3, FRAME.x + 0.3], {
    label: "Slide",
    role: "solid-obstacle",
  });

  // The swing set, between the climbing frame and the way out. Its beam
  // runs east-west, so its seats swing north-south: clear of both
  // footpaths, and end-on to the way out. The race runs its length, in
  // between the legs of one A-frame, under three seats 0.45 m up, and out
  // between the legs of the other. The seats and chains only mark where
  // they hang until loose objects exist.
  const SWINGS = { beam: 2.1, leg: 0.12, seat: 0.45, splay: 1, x: [18.9, 21.9] as Span };
  box("playground-swing-beam", "timber", SWINGS.x, [SWINGS.beam - 0.06, SWINGS.beam + 0.06], [EXIT.z - 0.06, EXIT.z + 0.06], {
    label: "Swing set beam",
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
        { label: "Swing set leg" },
      );
    }
  });
  [19.6, 20.4, 21.2].forEach((x, seat) => {
    box(`playground-swing-${seat + 1}-seat`, seat === 1 ? "line" : "timber", [x - 0.22, x + 0.22], [SWINGS.seat, SWINGS.seat + 0.04], [EXIT.z - 0.09, EXIT.z + 0.09], {
      label: "Swing seat, 0.45 m up",
      role: null,
    });
    for (const [side, at] of [["east", x + 0.2], ["west", x - 0.2]] as const) {
      box(`playground-swing-${seat + 1}-chain-${side}`, "steel", [at - 0.01, at + 0.01], [SWINGS.seat + 0.04, SWINGS.beam - 0.06], [EXIT.z - 0.01, EXIT.z + 0.01], {
        label: "Swing chain",
        role: null,
      });
    }
  });

  // A seesaw in the east part, one end down. Benches: one against the
  // north wall, looking over the garden bed at the swings, and one against
  // the south wall. Nothing stands north of the swings, where they swing.
  const SEESAW = { length: 3, pivot: 0.45, tilt: 14, x: 27.7, z: 35.6 };
  box("playground-seesaw-pivot", "timber", [SEESAW.x - 0.15, SEESAW.x + 0.15], [0, SEESAW.pivot], [SEESAW.z - 0.1, SEESAW.z + 0.1], { label: "Seesaw pivot" });
  placed(
    "playground-seesaw",
    "timber",
    { x: SEESAW.x, y: SEESAW.pivot + THIN / 2, z: SEESAW.z },
    { x: 0.24, y: THIN, z: SEESAW.length },
    { x: SEESAW.tilt, y: 0, z: 0 },
    { label: "Seesaw" },
  );
  bench("playground-bench-north", PLAYGROUND.z[0] + 0.17, 20.6, "x");
  bench("playground-bench-south", PLAYGROUND.z[1] - 0.35, 25.6, "x");

  // The kids' arrows, scratched in the earth with a stick: one off the
  // lane, one before the bridge.
  (
    [
      [{ x: sweepFrom.x, z: sweepFrom.z }, 45],
      [{ x: FRAME.x + 1.6, z: sweepAt(FRAME.x + 1.6) }, 22],
    ] as const
  ).forEach(([at, south], arrow) => {
    // `south`: how far the arrow points south of west, in degrees.
    const point = (reach: number, off: number) => ({
      x: at.x - reach * Math.cos(radians(south)) + off * Math.sin(radians(south)),
      y: 0.002,
      z: at.z + reach * Math.sin(radians(south)) + off * Math.cos(radians(south)),
    });
    placed(`playground-arrow-${arrow + 1}`, "line", point(0, 0), { x: 1, y: 0.004, z: 0.06 }, { x: 0, y: south, z: 0 }, { label: "Arrow scratched in the earth", role: null });
    for (const [stroke, lean] of [["north", -1], ["south", 1]] as const) {
      const head = point(0.5 - 0.2 * Math.cos(radians(40)), lean * 0.2 * Math.sin(radians(40)));
      placed(`playground-arrow-${arrow + 1}-${stroke}`, "line", head, { x: 0.4, y: 0.004, z: 0.06 }, { x: 0, y: south - lean * 40, z: 0 }, { label: "Arrow scratched in the earth", role: null });
    }
  });

  // ------------------------------------------------------------- 3 The Long Table
  // The market hall: open sides, a flat roof on posts. The kids have pushed
  // its supper tables together into one deck down the middle and leaned
  // six table tops against its end as a ramp. Up the ramp, along the
  // table tops with nothing to stop a kart falling off, and off the far
  // end into the square. The floor either side is the other way through,
  // under the tables' benches.
  const HALL = { roof: 3, x: [-10, 14], z: [29.2, 38.8] } as const;
  const HEDGE = { height: 1, thick: 0.6 };
  const POST = 0.1;
  /** The hall's sides stand flush with the inner faces of its posts. */
  const face = { east: HALL.x[1] - POST, north: HALL.z[0] + POST, south: HALL.z[1] - POST };
  for (let bay = 0; HALL.x[0] + bay * 2.4 <= HALL.x[1] + 0.01; bay += 1) {
    for (const [name, z] of [["north", HALL.z[0]], ["south", HALL.z[1]]] as const) {
      post(`hall-post-${name}-${bay + 1}`, "timber", { x: HALL.x[0] + bay * 2.4, z }, POST, HALL.roof, {
        label: "Hall post",
      });
    }
  }
  // The east end has two more posts, in its hedges. The west end has none:
  // the floor's two ways out pass where they would stand.
  [EXIT.z - 2.4, EXIT.z + 2.4].forEach((z, index) => {
    post(`hall-post-east-${index + 1}`, "timber", { x: HALL.x[1], z }, POST, HALL.roof, { label: "Hall post" });
  });
  box("hall-roof", "timber", [HALL.x[0] - 0.5, HALL.x[1] + 0.5], [HALL.roof, HALL.roof + 0.15], [HALL.z[0] - 0.5, HALL.z[1] + 0.5], {
    label: "Market hall roof",
    overhead: true,
  });
  // Planter hedges close both long sides: people see over them, karts do
  // not. A shut wicket gate in each. The east end's hedges run on to the
  // walls of the way in from the playground; the west end is open to the square.
  const WICKET: Span = [1.55, 2.45];
  for (const [name, z] of [
    ["north", [face.north - HEDGE.thick, face.north]],
    ["south", [face.south, face.south + HEDGE.thick]],
  ] as const) {
    box(`hall-hedge-${name}-west`, "verge", [HALL.x[0] - 0.5, WICKET[0]], [0, HEDGE.height], z, { label: "Planter hedge" });
    box(`hall-hedge-${name}-east`, "verge", [WICKET[1], HALL.x[1] + 0.5], [0, HEDGE.height], z, { label: "Planter hedge" });
    // Flush with the hedge's face on the hall's side, so a kart sliding along it meets no pocket.
    box(`hall-wicket-${name}`, "timber", WICKET, [0, HEDGE.height], name === "north" ? [z[0] + 0.25, z[1]] : [z[0], z[1] - 0.25], {
      label: "Wicket gate, shut",
    });
  }
  const eastHedge: Span = [face.east, face.east + HEDGE.thick];
  box("hall-hedge-east-north", "verge", eastHedge, [0, HEDGE.height], [face.north, EXIT.z - EXIT.half], { label: "Planter hedge" });
  box("hall-hedge-east-south", "verge", eastHedge, [0, HEDGE.height], [EXIT.z + EXIT.half, face.south], { label: "Planter hedge" });

  // The deck: six tables, three abreast and two long, each 3.6 m by 0.9 m
  // with its top 0.76 m up, and apple crates stacked beneath so nothing
  // gets under. Six karts wide, and no edge to it.
  const TABLE = { length: 3.6, top: 0.76, width: 0.9 };
  /** The deck and the ramp are each two tables long. */
  const RUN = 2 * TABLE.length;
  const DECK = {
    // 4.6 m of open floor lies between the way in and the ramp's foot, room
    // to line up for it or to go round it.
    x: [-5, -5 + RUN] as Span,
    z: [EXIT.z - 1.5 * TABLE.width, EXIT.z + 1.5 * TABLE.width] as Span,
  };
  box("hall-deck", "timber", DECK.x, [TABLE.top - THIN, TABLE.top], DECK.z, {
    label: "The Long Table: six table tops",
    role: "drivable-surface",
  });
  box("hall-deck-crates", "kerb", DECK.x, [0, TABLE.top - THIN], DECK.z, { label: "Apple crates beneath the tables" });
  const middle = DECK.x[0] + TABLE.length;
  box("hall-deck-join-across", "steel", [middle - 0.01, middle + 0.01], [TABLE.top, TABLE.top + 0.002], DECK.z, {
    label: "Where two tables meet",
    role: null,
  });
  for (const join of [1, 2]) {
    const z = DECK.z[0] + join * TABLE.width;
    box(`hall-deck-join-along-${join}`, "steel", DECK.x, [TABLE.top, TABLE.top + 0.002], [z - 0.01, z + 0.01], {
      label: "Where two tables meet",
      role: null,
    });
  }
  // The ramp: six more tops lifted off their trestles and laid end to end in
  // three rows from the floor to the deck's east edge, on crates stacked
  // beneath. At 6° a kart at full speed stays on it; at 12° it bounced off
  // the foot and flew off the top.
  const RAMP_FOOT = DECK.x[1] + RUN;
  slope("hall-ramp", "timber", "x", { at: DECK.x[1], y: TABLE.top }, { at: RAMP_FOOT, y: 0 }, DECK.z, {
    label: "Ramp: six table tops off their trestles",
  });
  const rampTop = (x: number) => (TABLE.top * (RAMP_FOOT - x)) / RUN;
  for (let index = 0; ; index += 1) {
    const from = DECK.x[1] + index * 1.2;
    const height = rampTop(from + 1.2) - THIN - 0.01;
    if (height < 0.08) break;
    box(`hall-ramp-crates-${index + 1}`, "kerb", [from, from + 1.2], [0, height], DECK.z, {
      label: "Apple crates propping the ramp",
    });
  }
  // The trestles those six tops came off, folded against the hedge.
  box("hall-spare-trestles", "timber", [2.9, 3.8], [0, 0.75], [face.north, face.north + 0.5], {
    label: "Twelve spare trestles, folded",
  });
  // The kids' chalk arrow at the ramp's foot.
  const tip = RAMP_FOOT + 0.5;
  box("hall-arrow", "line", [tip, tip + 1], [0, 0.004], [EXIT.z - 0.03, EXIT.z + 0.03], { label: "Chalk arrow", role: null });
  for (const [stroke, lean] of [["north", -1], ["south", 1]] as const) {
    const reach = { x: 0.2 * Math.cos(radians(40)), z: lean * 0.2 * Math.sin(radians(40)) };
    placed(
      `hall-arrow-${stroke}`,
      "line",
      { x: tip + reach.x, y: 0.002, z: EXIT.z + reach.z },
      { x: 0.4, y: 0.004, z: 0.06 },
      { x: 0, y: -lean * 40, z: 0 },
      { label: "Chalk arrow", role: null },
    );
  }
  // What was left on the tables: crockery a kart will knock off once loose
  // objects exist. Until then these only mark where it stands, and a kart
  // passes through them. A lane 0.8 m wide runs clear down the middle.
  type Crock = readonly [kind: "bowl" | "cup" | "jug" | "plates" | "pot", along: number, across: number];
  const CROCKERY: readonly Crock[] = [
    ["plates", 0.65, -0.95],
    ["cup", 0.92, 0.6],
    ["cup", 1.02, 0.72],
    ["jug", 1.65, -0.55],
    ["bowl", 2.12, 0.85],
    ["cup", 2.65, -1.1],
    ["pot", 3.12, 0.55],
    ["cup", 3.28, 0.75],
    ["cup", 3.38, 0.5],
    ["bowl", 3.92, -0.7],
    ["plates", 4.52, 1.0],
    ["jug", 4.92, 0.5],
    ["cup", 5.32, -0.5],
    ["cup", 5.42, -0.85],
    ["bowl", 5.98, -1.05],
    ["pot", 6.38, 0.8],
    ["plates", 6.78, -0.6],
  ];
  const CROCK = {
    bowl: { height: 0.1, width: 0.26 },
    cup: { height: 0.09, width: 0.08 },
    jug: { height: 0.28, width: 0.15 },
    plates: { height: 0.12, width: 0.26 },
    pot: { height: 0.16, width: 0.18 },
  };
  CROCKERY.forEach(([kind, along, across], index) => {
    const { height, width } = CROCK[kind];
    const x = DECK.x[1] - along;
    const z = EXIT.z + across;
    box(`hall-crockery-${index + 1}`, "line", [x - width / 2, x + width / 2], [TABLE.top, TABLE.top + height], [z - width / 2, z + width / 2], {
      label: `Left on the table: ${kind}`,
      role: null,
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
  for (const [name, z] of [
    ["north", [face.north + 0.2, face.north + 1.3]],
    ["south", [face.south - 1.3, face.south - 0.2]],
  ] as const) {
    box(`hall-handcart-${name}`, "steel", [11.6, 13.6], [0, 0.9], z, { label: "Handcart" });
  }
  box("hall-clock-turret", "obstacleBlock", [HALL.x[0], HALL.x[0] + 2.6], [0, 7], [face.north - HEDGE.thick - 2.6, face.north - HEDGE.thick], {
    label: "Clock turret",
  });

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
  /** A row of apple crates from one point to another, its body to the side `out` points. */
  function crates(id: string, from: Point, to: Point, out: Point) {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const along = { x: (to.x - from.x) / length, z: (to.z - from.z) / length };
    // `out` squared off to the row, so the face a kart meets is the line given.
    const side = Math.sign(out.x * -along.z + out.z * along.x) || 1;
    const normal = { x: -along.z * side, z: along.x * side };
    placed(
      id,
      "timber",
      {
        x: (from.x + to.x) / 2 + (normal.x * CRATE.thick) / 2,
        y: CRATE.height / 2,
        z: (from.z + to.z) / 2 + (normal.z * CRATE.thick) / 2,
      },
      { x: length, y: CRATE.height, z: CRATE.thick },
      { x: 0, y: degrees(Math.atan2(-along.z, along.x)), z: 0 },
      // Rough slatted wood: rubbing along it costs speed.
      { friction: 2, label: "Apple crates" },
    );
  }
  park("square-lime", "shade-tree", LIME);
  post("square-lime-seat", "kerb", LIME, SEAT, 0.45, { label: "The lime's round stone seat", round: true });
  // The arc: thirty crates set down in echelon, each turned so its far end
  // stands in toward the lime. A kart that tries to slide round the outside
  // meets one slanting face after another: each turns it back into the lane
  // and takes some of its speed, and none stops it dead. A kart that keeps
  // to the lane never touches. (With loose objects the crates will be
  // shoved aside instead.)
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
    );
  }
  // A row funnels the hall's north aisle in to the arc, a row runs on east
  // from its end to the way up to the roofs, and a row closes the gap
  // between the hall and the lime.
  crates("square-crates-in", { x: HALL.x[0] - 0.5, z: face.north }, about(ARC, 0), { x: -1, z: -1 });
  crates("square-crates-out", about(ARC, 180), { x: HALL.x[0] + 0.6, z: LIME.z + ARC }, { x: 0, z: 1 });
  crates("square-crates-gap", { x: HALL.x[0] - 0.5, z: face.south + HEDGE.thick }, about(SEAT - 0.05, -90), { x: 0, z: 1 });
  // House fronts along the square's west side.
  box("square-houses-west", "obstacleBlock", [GROUND.x[0], GROUND.x[0] + 1], [0, HOUSE], [24, 50], {
    label: "Terrace, west side of the square",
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
  /** A workshop block: solid walls to just under its roof, and the roof laid in slabs no longer than 13 m. */
  function workshop(id: string, x: Span, z: Span) {
    box(`${id}-walls`, "kerb", x, [0, roofTop[0]], z, { label: "Workshop" });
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
  // The ramp is builders' scaffolding, not part of the building: the
  // village is fitting out the roofs, and soil, timber and panels go up by
  // wheelbarrow. Planks on steel tube, stood against the workshop's north
  // wall in bays, with a doubled toe board and two rails down its open
  // side. Its foot is packed up on stacked boards; further up it is open
  // underneath.
  const climbAt = (x: number) => ((x - CLIMB.x[0]) / (CLIMB.x[1] - CLIMB.x[0])) * ROOF.height;
  const climbMiddle = (CLIMB.x[0] + CLIMB.x[1]) / 2;
  const SCAFFOLD = { bay: 2.3, rails: [0.55, 1.05], toe: 0.3, tube: 0.06 };
  const climbPitch = Math.atan2(ROOF.height, CLIMB.x[1] - CLIMB.x[0]);
  // The open side: the toe board stands on the planks' edge. The upright
  // tubes and the rails are just outside it.
  const toeZ: Span = [CLIMB.z[0], CLIMB.z[0] + THIN];
  const tubeZ: Span = [toeZ[0] - SCAFFOLD.tube, toeZ[0]];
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
    });
    alongRamp(`roofs-ramp-toe-board-${length + 1}`, "timber", x, [0, SCAFFOLD.toe], toeZ, { label: "Toe board, two planks high" });
    SCAFFOLD.rails.forEach((height, rail) => {
      alongRamp(`roofs-ramp-rail-${length + 1}-${rail + 1}`, "steel", x, [height - SCAFFOLD.tube / 2, height + SCAFFOLD.tube / 2], tubeZ, {
        label: "Scaffold rail",
        role: null,
      });
    });
  });
  const bays = Math.round((CLIMB.x[1] - CLIMB.x[0]) / SCAFFOLD.bay);
  for (let bay = 0; bay <= bays; bay += 1) {
    const x = CLIMB.x[0] + bay * SCAFFOLD.bay;
    const tubeX: Span = [x - SCAFFOLD.tube / 2, x + SCAFFOLD.tube / 2];
    const under = climbAt(x) - THIN;
    // The outer uprights are solid, so they are as thick as kart physics needs.
    box(`roofs-scaffold-upright-${bay + 1}`, "steel", [x - THIN / 2, x + THIN / 2], [0, climbAt(x) + SCAFFOLD.rails[1] + 0.1], [toeZ[0] - THIN, toeZ[0]], {
      label: "Scaffold upright",
    });
    if (under > 0.3) {
      // Against the workshop wall, and across under the planks.
      box(`roofs-scaffold-upright-${bay + 1}-wall`, "steel", tubeX, [0, under], [CLIMB.z[1] - SCAFFOLD.tube, CLIMB.z[1]], { label: "Scaffold upright", role: null });
      box(`roofs-scaffold-bearer-${bay + 1}`, "steel", tubeX, [under - SCAFFOLD.tube, under], [tubeZ[0], CLIMB.z[1]], { label: "Scaffold bearer", role: null });
    }
    if (bay === bays) continue;
    // Packed up solid where a kart could wedge itself under the planks.
    const packed = under - 0.02;
    if (packed > 0.08 && packed < 0.5) {
      box(`roofs-ramp-packing-${bay + 1}`, "timber", [x, x + SCAFFOLD.bay], [0, packed], CLIMB.z, { label: "Stacked boards packing up the ramp's foot" });
    } else if (packed >= 0.5) {
      // A brace across the bay's open face.
      const rise = climbAt(x + SCAFFOLD.bay) - THIN;
      placed(
        `roofs-scaffold-brace-${bay + 1}`,
        "steel",
        { x: x + SCAFFOLD.bay / 2, y: rise / 2, z: (tubeZ[0] + tubeZ[1]) / 2 },
        { x: Math.hypot(SCAFFOLD.bay, rise), y: SCAFFOLD.tube, z: SCAFFOLD.tube },
        { x: 0, y: 0, z: degrees(Math.atan2(rise, SCAFFOLD.bay)) },
        { label: "Scaffold brace", role: null },
      );
    }
  }
  // What is going up: timber for the beds at the ramp's foot, soil on the roof.
  box("roofs-timber-stack", "timber", [CLIMB.x[0] + 0.4, CLIMB.x[0] + 2.8], [0, 0.45], [CLIMB.z[0] - 1.5, CLIMB.z[0] - 0.6], { label: "Stack of timber for the roof beds" });
  box("roofs-soil-bags", "obstacleBlock", [CLIMB.x[1] + 3.5, CLIMB.x[1] + 4.7], [ROOF.height, ROOF.height + 0.5], [48.6, 49.5], { label: "Bags of soil for the roof beds" });
  // The kids' kicker: two doors side by side, propped on crates at the
  // ginnel's edge, and an old carpet on the far roof where karts land.
  const KICKER = { length: 2, rise: 0.5, z: [44, 45.5] as Span };
  const kickerFoot = GINNEL[0] - 0.1 - KICKER.length;
  slope("roofs-kicker", "timber", "x", { at: kickerFoot, y: ROOF.height }, { at: kickerFoot + KICKER.length, y: ROOF.height + KICKER.rise }, KICKER.z, {
    label: "Two doors propped as a kicker",
  });
  box("roofs-kicker-crates", "timber", [kickerFoot + 1.1, GINNEL[0] - 0.2], [ROOF.height, ROOF.height + 0.16], KICKER.z, {
    label: "Apple crates propping the doors",
  });
  box("roofs-carpet", "line", [WORKSHOP_B[0] + 0.6, WORKSHOP_B[0] + 6.2], [ROOF.height, ROOF.height + 0.004], [43.8, 45.7], {
    label: "Old carpet, where karts land",
    role: null,
  });

  // ------------------------------------------------------------- 6 The way down
  // The second workshop's timber yard, at its east end, and the orchard
  // between it and Market Lane. Timber comes by handcart from the lane, down
  // a cart track through the orchard and in at the yard gate, and is kept
  // dry in a lean-to store against the workshop's end wall, open to the
  // yard. The store's tar roof runs straight on down from the workshop's
  // flat roof. The kids have
  // leaned scaffold boards from the store roof's low edge to the ground and
  // chalked an arrow on the yard wall: off the roof's end blind, down the
  // tar and the boards, brake in the yard, left out of the gate, north up
  // the cart track under the fruit trees, round the end house and back onto
  // Market Lane to the chalk line.
  const STORE = { low: 1, post: 0.08, x: [WORKSHOP_B[1], 78.2] as Span, z: [43.4, 48.2] as Span };
  const BOARDS = { foot: 82, trestle: [80, 80.2] as Span, z: [43.6, 48] as Span };
  const YARD: Patch = { x: [WORKSHOP_B[1], 101.6], z: [40.4, 52] };
  /** The gateway in the yard's north wall, 3 m wide. */
  const GATE: Span = [98.5, 101.5];
  const GATE_LEAF = { height: 1.6, length: 1.5 };
  /** The cart track: 2.4 m wide, straight north from the gate, then a quarter bend left onto the lane. */
  const TRACK = { half: 1.2, x: 100 };
  const BEND = { centre: { x: 95.7, z: 4.3 }, radius: 4.3 };
  const STRAIGHT: Patch = { x: [TRACK.x - TRACK.half, TRACK.x + TRACK.half], z: [4.5, YARD.z[0]] };
  /** Where the bend is laid in squares: west of it, it runs onto the lane's paving. */
  const BEND_PATCH: Patch = { x: [97, 101.5], z: [-1.5, STRAIGHT.z[0]] };
  /** The yard and its gate: no fruit trees west of this x from this z southward. */
  const TREE_CLEAR = { x: 103, z: 37.9 };

  /** A level patch of ground, its top at y 0. */
  type Ground = { finish: Finish; label: string; surface?: BoxOptions["surface"] };
  const lay = (id: string, ground: Ground, patch: Patch) =>
    box(id, ground.finish, patch.x, [-0.5, 0], patch.z, {
      category: "surface",
      label: ground.label,
      role: "drivable-surface",
      ...(ground.surface ? { surface: ground.surface } : {}),
    });
  const GRASS: Ground = { finish: "lawn", label: "Orchard grass", surface: "short-grass" };
  const TRACK_EARTH: Ground = { finish: FLOOR.earth.finish, label: "Cart track, beaten earth" };

  // The timber store: a lean-to on four posts against the workshop's end
  // wall, its tar roof one long fall from the workshop roof to a low edge
  // 1 m up, and racks of sawn timber beneath, stepping down with it.
  slope("store-roof", "asphalt", "x", { at: STORE.x[0], y: ROOF.height }, { at: STORE.x[1], y: STORE.low }, STORE.z, {
    label: "Timber store's tar roof",
  });
  const storeRun = STORE.x[1] - STORE.x[0];
  const storeTop = (x: number) => ROOF.height - ((ROOF.height - STORE.low) * (x - STORE.x[0])) / storeRun;
  /** The underside of the store's roof: its slab hangs THIN below its top, square to it. */
  const storeUnder = (x: number) => storeTop(x) - THIN / Math.cos(Math.atan2(ROOF.height - STORE.low, storeRun));
  [75.1, 78.1].forEach((x, bay) => {
    [43.5, 48.1].forEach((z, side) => {
      post(`store-post-${bay * 2 + side + 1}`, "timber", { x, z }, STORE.post, storeUnder(x + STORE.post) - 0.01, {
        label: "Store post",
      });
    });
  });
  (
    [
      [[72.4, 73.4], 1.5],
      [[73.9, 74.9], 1.1],
      [[75.5, 76.5], 0.9],
      [[76.8, 77.8], 0.55],
    ] as const
  ).forEach(([x, top], rack) => {
    box(`store-timber-${rack + 1}`, "timber", x, [0, top], [44, 47.6], { label: "Sawn timber in the store" });
  });

  // The kids' part: scaffold boards borrowed from the builders, leaned from
  // the store roof's low edge to the ground on a trestle.
  slope("store-boards", "timber", "x", { at: STORE.x[1], y: STORE.low }, { at: BOARDS.foot, y: 0 }, BOARDS.z, {
    label: "Scaffold boards leaned from the store roof to the ground (the kids' ramp)",
  });
  const boardsRun = BOARDS.foot - STORE.x[1];
  const boardsUnder = (x: number) =>
    (STORE.low * (BOARDS.foot - x)) / boardsRun - THIN / Math.cos(Math.atan2(STORE.low, boardsRun));
  box("store-boards-trestle", "timber", BOARDS.trestle, [0, boardsUnder(BOARDS.trestle[1]) - 0.01], BOARDS.z, {
    label: "Builders' trestle under the boards",
  });

  // The yard: beaten earth, walled, with its gate in the north wall onto
  // the cart track. Timber is stacked along the south wall and in the
  // south-east corner, out of the way of the handcart's run from the gate
  // to the store; the floor between them is kept clear for working.
  split(YARD).forEach((patch, index) => {
    lay(`yard-floor-${index + 1}`, { finish: FLOOR.earth.finish, label: "Beaten earth of the timber yard" }, patch);
  });
  const outerWall: Span = [YARD.z[0] - WALL.thick, YARD.z[0]];
  (
    [
      ["north-west", [YARD.x[0] - WALL.thick, GATE[0]], outerWall],
      ["north-east", [GATE[1], YARD.x[1] + WALL.thick], outerWall],
      ["east", [YARD.x[1], YARD.x[1] + WALL.thick], [YARD.z[0] - WALL.thick, YARD.z[1] + WALL.thick]],
      ["south", [YARD.x[0], YARD.x[1] + WALL.thick], [YARD.z[1], YARD.z[1] + WALL.thick]],
      // South of this, the workshop's own end wall closes the yard.
      ["west", [YARD.x[0] - WALL.thick, YARD.x[0]], [YARD.z[0] - WALL.thick, ROOF.z[0]]],
    ] as const
  ).forEach(([side, x, z]) => {
    box(`yard-wall-${side}`, "kerb", x, wallTop, z, { label: "Yard wall" });
  });
  // The gate posts, and the two leaves stood open against the outside of
  // the wall, square to it, clear of the opening.
  GATE.forEach((edge, index) => {
    const out = index === 0 ? -1 : 1;
    const name = index === 0 ? "west" : "east";
    post(`yard-gate-post-${name}`, "timber", { x: edge + out * 0.15, z: YARD.z[0] - WALL.thick / 2 }, 0.15, 2, {
      label: "Gate post",
    });
    const face: Span = out < 0 ? [edge - THIN, edge] : [edge, edge + THIN];
    box(`yard-gate-${name}`, "timber", face, [0, GATE_LEAF.height], [YARD.z[0] - WALL.thick - GATE_LEAF.length, YARD.z[0] - WALL.thick], {
      label: "Gate leaf, stood open",
    });
  });
  (
    [
      [[74, 79.5], 0.9, [49.6, 51.4]],
      [[81, 86], 0.6, [50, 51.5]],
      [[88, 92.5], 1.2, [50.3, 51.5]],
      [[99.6, 101.2], 0.75, [47.5, 51.5]],
    ] as const
  ).forEach(([x, top, z], stack) => {
    box(`yard-timber-${stack + 1}`, "timber", x, [0, top], z, { label: "Stack of sawn timber" });
  });
  // Saw horses with a board across them, where the timber is cut to length.
  ([[94, 94.2], [96.3, 96.5]] as const).forEach((x, horse) => {
    box(`yard-saw-horse-${horse + 1}`, "timber", x, [0, 0.7], [49.3, 50.5], { label: "Saw horse" });
  });
  box("yard-saw-board", "timber", [93.8, 96.7], [0.7, 0.7 + THIN], [49.7, 50.1], { label: "Board across the saw horses" });
  // The handcart, left against the north wall by the gate's side of the yard.
  box("yard-handcart", "steel", [84.2, 85.9], [0, 0.5], [40.45, 41], { label: "Handcart" });
  box("yard-handcart-handle", "steel", [83.4, 84.2], [0.45, 0.5], [40.69, 40.76], { label: "Handcart handle", role: null });
  // The kids' chalk arrow on the east wall, where karts land facing it: it
  // points left, to the gate.
  const ARROW = { tip: 45.3, wall: YARD.x[1] - 0.002, y: 0.9 };
  box("yard-arrow", "line", [ARROW.wall - 0.002, ARROW.wall + 0.002], [ARROW.y - 0.03, ARROW.y + 0.03], [ARROW.tip, ARROW.tip + 1], {
    label: "Chalk arrow on the yard wall",
    role: null,
  });
  for (const [stroke, lean] of [["upper", 1], ["lower", -1]] as const) {
    const reach = { y: lean * 0.2 * Math.sin(radians(40)), z: 0.2 * Math.cos(radians(40)) };
    placed(
      `yard-arrow-${stroke}`,
      "line",
      { x: ARROW.wall, y: ARROW.y + reach.y, z: ARROW.tip + reach.z },
      { x: 0.004, y: 0.06, z: 0.4 },
      { x: -lean * 40, y: 0, z: 0 },
      { label: "Chalk arrow on the yard wall", role: null },
    );
  }

  // The orchard: grass between rows of fruit trees, with the cart track
  // down its east side from Market Lane to the yard gate. The track's bend
  // off the lane is laid in half-metre squares, each by what its middle is,
  // and joined into strips.
  ORCHARD.flatMap((patch) => cut(patch, [YARD, STRAIGHT, BEND_PATCH]))
    .flatMap(split)
    .forEach((patch, index) => lay(`orchard-grass-${index + 1}`, GRASS, patch));
  split(STRAIGHT).forEach((patch, index) => lay(`orchard-track-${index + 1}`, TRACK_EARTH, patch));
  const onTrack = (x: number, z: number) =>
    z > BEND.centre.z
      ? Math.abs(x - TRACK.x) <= TRACK.half
      : Math.abs(Math.hypot(x - BEND.centre.x, z - BEND.centre.z) - BEND.radius) <= TRACK.half;
  const squares = Math.round((BEND_PATCH.x[1] - BEND_PATCH.x[0]) / SQUARE);
  for (let row = 0; BEND_PATCH.z[0] + row * SQUARE < BEND_PATCH.z[1] - 1e-9; row += 1) {
    const z: Span = [BEND_PATCH.z[0] + row * SQUARE, BEND_PATCH.z[0] + (row + 1) * SQUARE];
    const track = (square: number) => onTrack(BEND_PATCH.x[0] + (square + 0.5) * SQUARE, (z[0] + z[1]) / 2);
    let from = 0;
    let strip = 0;
    for (let square = 1; square <= squares; square += 1) {
      if (square < squares && track(square) === track(from)) continue;
      strip += 1;
      const ground = track(from) ? TRACK_EARTH : GRASS;
      const kind = track(from) ? "track" : "grass";
      lay(`orchard-bend-${kind}-${row + 1}-${strip}`, ground, {
        x: [BEND_PATCH.x[0] + from * SQUARE, BEND_PATCH.x[0] + square * SQUARE],
        z,
      });
      from = square;
    }
  }
  // Fruit trees in rows 4 m apart, and a few more by the end house. Each is
  // turned its own way, so no two look the same, and brings its own trunk
  // to run into.
  const tree = (id: string, at: Point, yaw: number) => park(id, "ornamental-tree", at, yaw);
  for (let column = 0; column < 9; column += 1) {
    for (let row = 0; row < 11; row += 1) {
      const at = { x: 74 + column * 4, z: 14.5 + row * 4 };
      if (at.x < TREE_CLEAR.x && at.z > TREE_CLEAR.z) continue;
      tree(`orchard-tree-${column + 1}-${row + 1}`, at, (column * 47 + row * 73) % 360);
    }
  }
  (
    [
      [102, 9.5],
      [106, 9.5],
      [106, 5.5],
      [106, 1.5],
      [106, -2.5],
    ] as const
  ).forEach(([x, z], index) => {
    tree(`orchard-tree-end-house-${index + 1}`, { x, z }, (index * 131 + 29) % 360);
  });

  // ------------------------------------------------------------- gates
  // Each gate is 0.8 m deep along the lap. Recovery is on open pavement.
  // The lap closes at the chalk line, after the last gate by the end house.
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
      // Across the whole yard, between the boards' foot and the turn.
      forward: { x: 1, y: 0, z: 0 },
      halfExtents: vector((YARD.z[1] - YARD.z[0]) / 2, 1.5, 0.4),
      id: "checkpoint-timber-yard",
      order: 10,
      position: vector(88, 1.5, (YARD.z[0] + YARD.z[1]) / 2),
      recovery: {
        position: vector(89.5, 0, 45.8),
        rotation: vector(0, KART_YAW.east, 0),
      },
      rotation: vector(0, KART_YAW.east, 0),
    },
    {
      // On the cart track in the orchard, wide enough to take a kart that
      // strays among the trees.
      forward: { x: 0, y: 0, z: -1 },
      halfExtents: vector(10, 1.5, 0.4),
      id: "checkpoint-cart-track",
      order: 11,
      position: vector(TRACK.x, 1.5, 30),
      recovery: {
        position: vector(TRACK.x, 0, 32),
        rotation: vector(0, KART_YAW.north, 0),
      },
      rotation: vector(0, KART_YAW.north, 0),
    },
    {
      // Beside the end house, from its wall as far east as the orchard
      // gate before it reaches, so a kart among the trees still counts.
      forward: { x: 0, y: 0, z: -1 },
      halfExtents: vector(7, 1.5, 0.4),
      id: "checkpoint-end-house",
      order: 12,
      position: vector(TRACK.x + 3, 1.5, 9),
      recovery: {
        position: vector(TRACK.x, 0, 11),
        rotation: vector(0, KART_YAW.north, 0),
      },
      rotation: vector(0, KART_YAW.north, 0),
    },
  ];

  return {
    checkpoints,
    courseId: "longeron-crossing",
    enclosure: {
      clearing: {
        footprint: {
          max: { x: GROUND.x[1], z: GROUND.z[1] },
          min: { x: GROUND.x[0], z: GROUND.z[0] },
        },
      },
      id: "enclosure.island-three",
      // Just past noon: the sun's image leans 16° along the valley, away
      // from the falls (22° off overhead in all, the village being 15.8° up
      // the valley's side), and its mirror's band reaches the village.
      mirrorAngle: 53,
      // The Old Valley, 1.3 km anti-sunward of Falls View Park and 1.1 km
      // up the valley's side from its centre line; +x is sunward.
      placement: { axial: 12_200, azimuth: 135.8, heading: -90, height: 0.16 },
      version: 1,
    },
    name: "Longeron Crossing",
    objects,
    schemaVersion: 13,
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

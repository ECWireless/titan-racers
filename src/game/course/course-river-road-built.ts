import { add, cross, dot, scaled, type Vector3 } from "../enclosure/island-three";
import { BACK_ROAD_COLORS, BACK_ROAD_HALT, type BackRoadBox, type BackRoadModel } from "./course-back-road";
import { COURSE_MODELS, type CourseModel } from "./course-models";
import { layPipe, type PipeFrame } from "./course-pipe";
import {
  getRiverRoadDeckRise,
  RIVER_ROAD_BOARDWALK,
  RIVER_ROAD_BRIDGE,
  RIVER_ROAD_END,
  RIVER_ROAD_GATEWAY,
  RIVER_ROAD_LANDING,
  RIVER_ROAD_OUTLET,
  RIVER_ROAD_PLAN,
} from "./course-river-road-plan";

type Plan = readonly [x: number, z: number];
/** A place in the plan's x and z, and its height above the floor. */
type Place = readonly [x: number, z: number, h: number];

/** Honest colors for the plain solids (linear): models draw these things later. */
const COLORS = {
  dark: [0.008, 0.008, 0.008],
  iron: [0.03, 0.03, 0.032],
  plank: [0.21, 0.17, 0.12],
  ring: [0.62, 0.09, 0.03],
  rust: [0.24, 0.06, 0.03],
  stone: [0.25, 0.23, 0.19],
  timber: [0.13, 0.1, 0.07],
} as const;
/**
 * Planks, drawn: this wide, with a gap between. Their ends face their
 * neighbors' across the gap, unseen, and are not drawn; nor, on a walk low
 * over the mud or the water, their bottoms (`low`, addBackRoadBox's faces):
 * the bridge's show from under it. Seen from afar, they are drawn as a
 * plain deck (BackRoadBox's `lod`), the bridge's in `far` lengths.
 */
const PLANK = { faces: 0b001111, far: 2, gap: 0.015, low: 0b001101, step: 0.3, thick: 0.04 } as const;
/** Posts' sides only: a walk's tops under its planks and feet in the mud, the bridge's in its beam and its rail. */
const POST_FACES = 0b111100;
/**
 * The footbridge's railing bay (bridge-rail-bay), as its model is made: its
 * foot `foot` under the deck's top, its middle `out` past the deck's edge
 * (its channel's web just outside it), its post `post` square at its −x
 * end, the post's middle `postOut` past the edge, and its top rail's
 * middle `railOut` past it.
 */
const RAIL_BAY = { foot: 0.2, out: 0.09, post: 0.05, postOut: 0.031, railOut: 0.031 } as const;
/**
 * The boardwalk's bay (boardwalk-bay), as its model is made: its planks'
 * top `top` over its foot, their ends `planks` either side of its middle
 * and its edges' outer faces `wide / 2`; its piles `pile` in from its −x
 * end and `post` either side, `round` across, and its bearer under them
 * from `bearer[0]` to `bearer[1]` over its foot.
 */
const WALK_BAY = { bearer: [0.34, 0.46], pile: 0.075, planks: 0.75, post: 0.8, round: 0.12, top: 0.6, wide: 1.7 } as const;
/**
 * The outlet's arch bay (river-outlet-bay): its masonry face `face` in
 * front of its middle, and its foot on the river's bed, `bed` under the
 * water.
 */
const OUTLET_BAY = { bed: 1.2, face: 1.957 } as const;
/** The life ring's post (life-ring-post): its post's middle `post` behind its middle, and its ring's `ring` in front of it, `high` over its foot, `across` it and `thick`. */
const RING_POST = { across: 0.62, high: 0.88, post: 0.034, ring: 0.061, thick: 0.09 } as const;
/**
 * A rowing boat's solids (rowing-boat-teal and -ochre), as its modeller
 * made them: each its middle across and along it, its width and length,
 * turned from its bow toward +x by `yaw` degrees, and how high it reaches
 * over its keel. The hull's middle, its tapering bow either side, its
 * stem, and its transom.
 */
const BOAT_SOLIDS = [
  { at: [0, -0.475], name: "middle", size: [1.322, 1.81], yaw: 0, high: 0.49 },
  { at: [0, -1.69], name: "transom", size: [1.25, 0.62], yaw: 0, high: 0.52 },
  { at: [0.201926, 0.951854], name: "bow-1", size: [0.65, 1.228748], yaw: -13.45946, high: 0.52 },
  { at: [-0.201926, 0.951854], name: "bow-2", size: [0.65, 1.228748], yaw: 13.45946, high: 0.52 },
  { at: [0, 1.625], name: "stem", size: [0.53033, 0.53033], yaw: 45, high: 0.56 },
] as const;
/** How far a deck stands over the bank it meets: as the path itself does. */
const OVER = 0.002;
/** A long flat piece is at most this long, so none stands off the floor's curve. */
const LONG = 5;

const sub = (a: Vector3, b: Vector3) => add(a, b, -1);
const length = (a: Vector3) => Math.hypot(a.x, a.y, a.z);
const unit = (a: Vector3) => scaled(a, 1 / length(a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * All that stands on the river road or over the river, as plain boxes: the
 * footbridge, the boardwalk, the landing with its jetty and boats, the pipe
 * under the valley's way with its stone and its steps, and the river's
 * outlet from under the park; and the models among them, the bench, the
 * pipe's headwall, and its screen, which are the village's own. A wheel
 * rides what is `drivable`, smooth and in short lengths; its planks, posts,
 * and rails are only drawn, but where a kart meets them, and there one
 * smooth solid stands for them. It stops every so many boxes, so a race can
 * spread it over its frames (riverRoadSteps).
 */
export function* buildRiverRoadThings({ fromEnd, lawnEnd, nearBank, placeOf, point, up }: {
  /** The plan point of a place in the pipe's frame (RIVER_ROAD_END). */
  fromEnd: (a: number, b: number) => [number, number];
  nearBank: (x: number) => number;
  /**
   * Where along the road its stretch over the clearing's lawn ends: the
   * outlet, beside the clearing, is built and shown with it, not with the
   * bridge, so from the wood its stones are not drawn.
   */
  lawnEnd: number;
  /** How far along the road a plan point is built. */
  placeOf: (x: number, z: number) => number;
  point: (x: number, z: number, h?: number) => Vector3;
  up: (x: number, z: number) => Vector3;
}) {
  const boxes: Array<BackRoadBox & { s: number }> = [];
  // The models seen from afar (the landing's, the end's, and the lawn's),
  // and those drawn only near the kart, over plain stand-ins.
  const models: BackRoadModel[] = [];
  const near: BackRoadModel[] = [];
  // The frame the pipe's longer inside is laid in, from its mouth here (course-pipe.ts).
  let pipeInside: PipeFrame;
  const bankTop = 0.5;
  const { edge } = RIVER_ROAD_BOARDWALK;

  type Look = { across?: number; color?: readonly [number, number, number]; faces?: number; finish?: BackRoadBox["finish"]; hidden?: true; lod?: BackRoadBox["lod"]; model?: CourseModel; s?: number };
  /**
   * A box whose top's middle line runs from one place to another, `width`
   * across and `depth` down, moved `across` to the left of its run.
   */
  const beam = (name: string, kind: BackRoadBox["kind"], from: Place, to: Place, [width, depth]: readonly [number, number], look: Look = {}) => {
    const [p, q] = [point(...from), point(...to)];
    const forward = unit(sub(q, p));
    const [mx, mz] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    const u0 = up(mx, mz);
    const upward = unit(sub(u0, scaled(forward, dot(u0, forward))));
    const right = cross(upward, forward);
    boxes.push({
      center: add(add(scaled(add(p, q), 0.5), upward, -depth / 2), right, look.across ?? 0),
      color: look.color ?? COLORS.timber,
      finish: look.finish ?? "timber",
      forward,
      halfExtents: { x: width / 2, y: depth / 2, z: length(sub(q, p)) / 2 },
      ...(look.faces !== undefined ? { faces: look.faces } : {}),
      ...(look.hidden ? { hidden: true as const } : {}),
      kind,
      ...(look.lod ? { lod: look.lod } : {}),
      ...(look.model ? { model: look.model } : {}),
      name: `river-road-${name}`,
      right,
      s: look.s ?? placeOf(mx, mz),
      surface: "paving",
      up: upward,
    });
  };
  /** An upright box at a place, from `low` to `high`, its length `along` a plan direction and its width across it. */
  const block = (name: string, kind: BackRoadBox["kind"], [x, z]: Plan, [low, high]: readonly [number, number], [width, long]: readonly [number, number], direction: Plan, look: Look = {}) => {
    const run = Math.hypot(...direction);
    const [dx, dz] = [((direction[0] / run) * long) / 2, ((direction[1] / run) * long) / 2];
    beam(name, kind, [x - dx, z - dz, high], [x + dx, z + dz, high], [width, high - low], look);
  };
  // How many boxes there were when it last stopped.
  let stopped = 0;
  function* rest(every = 90) {
    if (boxes.length - stopped < every) return;
    stopped = boxes.length;
    yield;
  }
  /**
   * A model's axes at a plan point: `x` along a plan direction, level on
   * the floor, `y` the floor's up there, and `z` across, right-handed.
   */
  const axesAt = (x: number, z: number, along: Plan) => {
    const y = up(x, z);
    const ahead = sub(point(x + along[0] * 0.5, z + along[1] * 0.5), point(x - along[0] * 0.5, z - along[1] * 0.5));
    const ex = unit(sub(ahead, scaled(y, dot(ahead, y))));
    return { x: ex, y, z: cross(ex, y) };
  };
  /**
   * A hidden solid in a model's own frame, which comes with its model: its
   * middle across and along it, its width and length, turned from its z
   * toward its x by `yaw` degrees, from `low` to `high` over its foot.
   */
  const modelSolid = (name: string, placed: BackRoadModel, [cx, cz]: readonly [number, number], [width, long]: readonly [number, number], yaw: number, [low, high]: readonly [number, number]) => {
    const turn = (yaw * Math.PI) / 180;
    boxes.push({
      center: add(add(add(placed.at, placed.x, cx), placed.y, (low + high) / 2), placed.z, cz),
      color: COLORS.timber,
      finish: "timber",
      forward: add(scaled(placed.z, Math.cos(turn)), placed.x, Math.sin(turn)),
      halfExtents: { x: width / 2, y: (high - low) / 2, z: long / 2 },
      hidden: true,
      kind: "solid",
      model: placed.model,
      name: `river-road-${name}`,
      right: add(scaled(placed.x, Math.cos(turn)), placed.z, -Math.sin(turn)),
      s: placed.s,
      surface: "paving",
      up: placed.y,
    });
  };
  /** Points along a straight run, each piece of it at most `most` long. */
  const split = (from: number, to: number, most: number) => {
    const n = Math.max(1, Math.ceil(Math.abs(to - from) / most - 1e-6));
    return Array.from({ length: n + 1 }, (_, k) => lerp(from, to, k / n));
  };
  /** A straight run of the plan: its length, direction, and the place `u` along it and `t` to its left. */
  const runOf = (p: Plan, q: Plan) => {
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const along: Plan = [(q[0] - p[0]) / long, (q[1] - p[1]) / long];
    return { along, at: (u: number, t = 0): Plan => [p[0] + along[0] * u + along[1] * t, p[1] + along[1] * u - along[0] * t], long };
  };

  // The footbridge: its deck in short flat lengths on its curve, and along
  // each side one smooth wall to its rail's height, all its lengths' faces
  // in one plane, so a kart slides along it and nothing catches it.
  const bridgeEnds = RIVER_ROAD_PLAN.parts.find(({ name }) => name === "bridge")!.points as readonly Plan[];
  const bridge = runOf(bridgeEnds[0]!, bridgeEnds[1]!);
  const deckAt = (u: number) => bankTop + OVER + getRiverRoadDeckRise(Math.min(Math.max(u, 0), bridge.long), bridge.long);
  {
    const B = RIVER_ROAD_BRIDGE;
    const half = B.width / 2;
    const on = (u: number, h = 0, t = 0): Place => [...bridge.at(u, t), deckAt(u) + h];
    const stops = split(0, bridge.long, 1);
    for (let k = 0; k < stops.length - 1; k++) beam(`bridge-deck-${k + 1}`, "drivable", on(stops[k]!), on(stops[k + 1]!), [B.width + 0.2, 0.12], { hidden: true });
    const lengths = split(0, bridge.long, 3);
    for (const [side, name] of [[1, "left"], [-1, "right"]] as const) {
      for (let k = 0; k < lengths.length - 1; k++) {
        beam(`bridge-wall-${name}-${k + 1}`, "solid", on(lengths[k]! - 0.04, B.rail), on(lengths[k + 1]! + 0.04, B.rail), [0.2, B.rail + 0.3], { across: side * (half + 0.1), hidden: true });
      }
      // What it stands for: a modelled railing bay a length along it,
      // tilted to the deck's rise, drawn near the kart; under it, always
      // drawn, a plain top rail and a plate behind its channel's web, each
      // just inside the model's own, so from afar the bridge still has its
      // rails.
      const bays = split(0, bridge.long, COURSE_MODELS["bridge-rail-bay"].size.x);
      const t = side * (half + RAIL_BAY.out);
      yield* rest();
      // Where its run has no post of its own: its post stands at each bay's −x end.
      let open = 0;
      for (let k = 0; k < bays.length - 1; k++) {
        const [u0, u1] = [bays[k]!, bays[k + 1]!];
        const [p, q] = [point(...bridge.at(u0, t), deckAt(u0) - RAIL_BAY.foot), point(...bridge.at(u1, t), deckAt(u1) - RAIL_BAY.foot)];
        const forward = unit(sub(q, p));
        const middle = bridge.at((u0 + u1) / 2, t);
        const lift = up(...middle);
        const y = unit(sub(lift, scaled(forward, dot(lift, forward))));
        // Its front (+z) toward the river, square to its run.
        const outward = sub(point(...bridge.at((u0 + u1) / 2, t + side)), point(...middle));
        const x = cross(y, unit(add(add(outward, y, -dot(outward, y)), forward, -dot(outward, forward))));
        // Stretched to its sloped run, end to end with the next.
        near.push({ at: scaled(add(p, q), 0.5), group: "near", model: "bridge-rail-bay", s: placeOf(...middle), scale: { x: length(sub(q, p)) / COURSE_MODELS["bridge-rail-bay"].size.x, z: 1 }, x, y, z: cross(x, y) });
        open = dot(x, forward) > 0 ? bridge.long : 0;
        // Each length's ends meet the next's, unseen, but the first's and the last's.
        const faces = 0b001111 | (k === 0 ? 0b100000 : 0) | (k === bays.length - 2 ? 0b010000 : 0);
        const plain = { color: COLORS.rust, faces, finish: "concrete" as const };
        beam(`bridge-rail-${name}-${k + 1}`, "drawn", on(u0, B.rail - 0.005, side * (half + RAIL_BAY.railOut)), on(u1, B.rail - 0.005, side * (half + RAIL_BAY.railOut)), [0.05, 0.03], plain);
        beam(`bridge-beam-${name}-${k + 1}`, "drawn", on(u0, -0.005, side * (half + 0.011)), on(u1, -0.005, side * (half + 0.011)), [0.01, 0.19], { ...plain, faces: faces & 0b111100 });
      }
      // Its open end's post, plain, its foot in the beam and its top under the rail.
      const end = open === 0 ? RAIL_BAY.post / 2 : bridge.long - RAIL_BAY.post / 2;
      block(`bridge-post-${name}`, "drawn", bridge.at(end, side * (half + RAIL_BAY.postOut)), [deckAt(end) - RAIL_BAY.foot, deckAt(end) + B.rail - 0.04], [RAIL_BAY.post, RAIL_BAY.post], bridge.along, { color: COLORS.rust, faces: POST_FACES, finish: "concrete" });
    }
    const planks = split(0, bridge.long, PLANK.step);
    yield* rest(1);
    for (let k = 0; k < planks.length - 1; k++) beam(`bridge-plank-${k + 1}`, "drawn", on(planks[k]! + PLANK.gap / 2), on(planks[k + 1]! - PLANK.gap / 2), [B.width, PLANK.thick], { color: COLORS.plank, faces: PLANK.faces, lod: "near" });
    // Seen from afar, a plain deck in their place, in lengths on its curve.
    const decks = split(0, bridge.long, PLANK.far);
    for (let k = 0; k < decks.length - 1; k++) beam(`bridge-far-deck-${k + 1}`, "drawn", on(decks[k]!), on(decks[k + 1]!), [B.width, PLANK.thick], { color: COLORS.plank, faces: PLANK.faces, lod: "far" });
    for (const third of [1, 2]) {
      const u = (bridge.long * third) / 3;
      block(`bridge-pier-${third}`, "solid", bridge.at(u), [-1.6, deckAt(u) - 0.38], [B.pier[1], B.pier[0]], bridge.along, { color: COLORS.stone, finish: "concrete" });
    }
  }

  /**
   * A walk's square edge timber from one place to another, at its top, as
   * a solid a wheel rides, and drawn just inside its bays' own edges.
   */
  const edgeRun = (name: string, from: Place, to: Place, across = 0) => {
    beam(name, "drivable", [from[0], from[1], from[2] + edge], [to[0], to[1], to[2] + edge], [edge, edge], { across, hidden: true });
    beam(`${name}-plain`, "drawn", [from[0], from[1], from[2] + edge - 0.005], [to[0], to[1], to[2] + edge - 0.005], [edge - 0.01, edge - 0.01], { across, faces: 0b001101 });
  };
  /**
   * A timber walk of planks along straight runs, joined at its bends with no
   * gap, its top `h` above the floor and `width` between its edges, each an
   * `edge` square timber along its outside from `edges` to `edges`, sloped
   * up from the planks at its ends; on posts down to `foot`. `ends` more of
   * it, planks and all, lies on the ground past its two ends.
   *
   * It is drawn as modelled bays (boardwalk-bay), widened to its width
   * (their planks stretched, their edges and piles moved out as made) and
   * stretched a little along to fit each stretch of a run, near the kart;
   * `bays` gives each run's stretches, or else each run's whole length but
   * its tapers and its bends' corners. Under them, always drawn, a plain
   * deck and plain edges each just inside the bays' own, so from afar it
   * still reads; where no bay fits, plain planks as before. Its solids:
   * its deck and edges as before, and a post under each bay's piles.
   */
  const walk = function* (
    name: string,
    points: readonly Plan[],
    h: number,
    width: number,
    foot: number,
    { bays: baysOf, edges = [[0, 0], [0, 0]], ends = 0 }: { bays?: (k: number, long: number) => ReadonlyArray<readonly [number, number]>; edges?: readonly [Plan, Plan] | null; ends?: number } = {},
  ) {
    const runs = points.slice(1).map((q, k) => runOf(points[k]!, q));
    // How far each run goes on past a bend, for its outer corners to meet.
    const past = (k: number, reach: number) => {
      const [p, q] = [runs[k], runs[k + 1]];
      if (!p || !q) return ends;
      const turn = Math.acos(Math.min(1, p.along[0] * q.along[0] + p.along[1] * q.along[1]));
      return Math.tan(turn / 2) * reach;
    };
    const half = width / 2;
    const taper = 0.6;
    const B = WALK_BAY;
    const long = COURSE_MODELS["boardwalk-bay"].size.x;
    // The bays stretched across to its edges' outer faces: their planks
    // stretched and their edges and piles, kept as made, moved out by the
    // width added each side, so the edges lie on their solids.
    const across = (width + 2 * edge) / B.wide;
    const added = (across - 1) * (B.wide / 2);
    for (const [k, run] of runs.entries()) {
      yield* rest();
      const label = `${name}-${k + 1}`;
      const on = (u: number, up = 0, t = 0): Place => [...run.at(u, t), h + up];
      const [first, last] = [k === 0, k === runs.length - 1];
      const stops = split(-past(k - 1, half + edge), run.long + past(k, half + edge), LONG);
      for (let j = 0; j < stops.length - 1; j++) beam(`${label}-deck-${j + 1}`, "drivable", on(stops[j]!), on(stops[j + 1]!), [width + 2 * edge, 0.08], { hidden: true });
      const [plankFrom, plankTo] = [first ? 0 : -past(k - 1, half) / 2, run.long + (last ? 0 : past(k, half) / 2)];
      // Its bays: each stretch split into whole bays, each a little longer or shorter than the model.
      const stretches = (
        baysOf?.(k, run.long) ?? [[first ? Math.max(edges?.[0]![0] ?? 0, edges?.[1]![0] ?? 0) + taper : past(k - 1, half + edge), last ? run.long - taper - Math.max(edges?.[0]![1] ?? 0, edges?.[1]![1] ?? 0) : run.long - past(k, half + edge)]]
      ).filter(([a, b]) => b - a > long / 2);
      for (const [stretch, [a, b]] of stretches.entries()) {
        const n = Math.max(1, Math.round((b - a) / long));
        const bay = (b - a) / n;
        const scale = { keep: B.planks, x: bay / long, z: across };
        for (let j = 0; j < n; j++) {
          const [x, z] = run.at(a + bay * (j + 0.5));
          near.push({ at: point(x, z, h - B.top), group: "near", model: "boardwalk-bay", s: placeOf(x, z), scale, ...axesAt(x, z, run.along) });
        }
        // A post under each bay's piles, at its start (its −x end), and the
        // last bay's open end its own pair, plain, on a bearer.
        for (let j = 0; j <= n; j++) {
          const u = j < n ? a + bay * j + B.pile * scale.x : b - B.pile * scale.x;
          [1, -1].forEach((sign, at) => {
            block(`${label}-post-${stretch + 1}-${at}-${j + 1}`, "solid", run.at(u, sign * B.post * across), [foot, h - 0.08], [B.round, B.round], run.along, { hidden: true, model: "boardwalk-bay" });
            if (j === n) block(`${label}-pile-${stretch + 1}-${at}`, "drawn", run.at(u, sign * (B.post + added)), [h - B.top, h - 0.04], [0.11, 0.11], run.along, { faces: POST_FACES });
          });
          if (j === n) block(`${label}-bearer-${stretch + 1}`, "drawn", run.at(u), [h - B.top + B.bearer[0], h - B.top + B.bearer[1]], [0.15, 2 * (B.post + added) + 0.12], [-run.along[1], run.along[0]], { faces: 0b111110 });
        }
      }
      // Plain planks where no bay lies: at its ends and its bends' corners.
      const gaps: Array<[number, number]> = [];
      let from = plankFrom;
      for (const [a, b] of stretches) {
        if (a > from + 1e-6) gaps.push([from, a]);
        from = Math.max(from, b);
      }
      if (plankTo > from + 1e-6) gaps.push([from, plankTo]);
      for (const [g, [g0, g1]] of gaps.entries()) {
        const planks = split(g0, g1, PLANK.step);
        for (let j = 0; j < planks.length - 1; j++) beam(`${label}-plank-${g + 1}-${j + 1}`, "drawn", on(planks[j]! + PLANK.gap / 2), on(planks[j + 1]! - PLANK.gap / 2), [width + 2 * edge, PLANK.thick], { color: COLORS.plank, faces: PLANK.low });
      }
      // The plain deck, a little under the bays' planks and inside their ends.
      const decks = split(plankFrom, plankTo, LONG);
      for (let j = 0; j < decks.length - 1; j++) beam(`${label}-plain-deck-${j + 1}`, "drawn", on(decks[j]!, -0.015), on(decks[j + 1]!, -0.015), [Math.min(width, 2 * (B.planks + added)) - 0.02, 0.02], { color: COLORS.plank, faces: PLANK.low });
      [1, -1].forEach((side, at) => {
        if (!edges) return;
        const [start, stop] = [first ? edges[at]![0] : -past(k - 1, half + edge), last ? run.long - edges[at]![1] : run.long + past(k, half + edge)];
        const aside = side * (half + edge / 2);
        if (first) beam(`${label}-edge-${at}-start`, "drivable", on(start), on(start + taper, edge), [edge, edge], { across: aside });
        if (last) beam(`${label}-edge-${at}-end`, "drivable", on(stop - taper, edge), on(stop), [edge, edge], { across: aside });
        const along = split(start + (first ? taper : 0), stop - (last ? taper : 0), LONG);
        for (let j = 0; j < along.length - 1; j++) edgeRun(`${label}-edge-${at}-${j + 1}`, on(along[j]!), on(along[j + 1]!), aside);
      });
    }
  };
  const bankPoint = (x: number, off: number): Plan => [x, nearBank(x) + off];
  const board = RIVER_ROAD_PLAN.parts.find(({ name }) => name === "board")!.points.map((p) => ("bank" in p ? bankPoint(...p.bank) : p));
  const deck = bankTop + OVER;
  yield* walk("boardwalk", board, deck, RIVER_ROAD_BOARDWALK.width, -0.3, { ends: 0.2 });

  // The landing: the jetty out over the water, square to the river, and its
  // head along it; the boats; the bench; and the life ring's post.
  {
    const L = RIVER_ROAD_LANDING;
    const edgeZ = nearBank(L.x);
    const out = (x: number, by: number): Plan => [x, edgeZ - by];
    const half = L.jetty.width / 2;
    const top = deck + 0.001;
    // Its edges begin at the water, clear of the apron, and end at its head's;
    // its bays from where its edges are up to the head.
    const from = -1.6;
    const jettyBays = (_: number, long: number) => [[from + 0.6 - L.jetty.out[0], long]] as const;
    yield* walk("jetty", [out(L.x, L.jetty.out[0]), out(L.x, L.jetty.out[1])], top, L.jetty.width, -1.5, { bays: jettyBays, edges: null });
    for (const side of [1, -1]) {
      const x = L.x + side * (half + edge / 2);
      const rise: [Place, Place] = [[...out(x, from), top], [...out(x, from + 0.6), top + edge]];
      beam(`jetty-edge-${side}-start`, "drivable", ...rise, [edge, edge]);
      const stops = split(from + 0.6, L.jetty.out[1] + edge, LONG);
      for (let k = 0; k < stops.length - 1; k++) edgeRun(`jetty-edge-${side}-${k + 1}`, [...out(x, stops[k]!), top], [...out(x, stops[k + 1]!), top]);
    }
    const middle = (L.head.out[0] + L.head.out[1]) / 2;
    const wide = L.head.out[1] - L.head.out[0];
    // The head's bays either side of where the jetty meets it, which is left open.
    const [west, east] = L.head.x;
    const opening = [L.x - half - edge - west, L.x + half + edge - west] as const;
    const headBays = (_: number, long: number) => [[0, opening[0]], [opening[1], long]] as const;
    yield* walk("jetty-head", [out(west, middle), out(east, middle)], top, wide - 2 * edge, -1.5, { bays: headBays, edges: null });
    const rim = (name: string, p: Plan, q: Plan, plain = true) => {
      const run = runOf(p, q);
      const stops = split(0, run.long, LONG);
      for (let k = 0; k < stops.length - 1; k++) {
        if (plain) edgeRun(`jetty-head-${name}-${k + 1}`, [...run.at(stops[k]!), top], [...run.at(stops[k + 1]!), top]);
        else beam(`jetty-head-${name}-${k + 1}`, "drivable", [...run.at(stops[k]!), top + edge], [...run.at(stops[k + 1]!), top + edge], [edge, edge]);
      }
    };
    const [nearRim, farRim] = [L.head.out[0] + edge / 2, L.head.out[1] - edge / 2];
    rim("near-1", out(west, nearRim), out(L.x - half, nearRim));
    rim("near-2", out(L.x + half, nearRim), out(east, nearRim));
    // The far rim drawn whole across the opening, where no bay stands.
    rim("far-1", out(west, farRim), out(west + opening[0], farRim));
    rim("far-2", out(west + opening[0], farRim), out(west + opening[1], farRim), false);
    rim("far-3", out(west + opening[1], farRim), out(east, farRim));
    // Its ends, square across it, drawn as before.
    rim("west", out(west + edge / 2, nearRim + edge / 2), out(west + edge / 2, farRim - edge / 2), false);
    rim("east", out(east - edge / 2, nearRim + edge / 2), out(east - edge / 2, farRim - edge / 2), false);

    // Each boat, modelled, its paint as the layout gives it, and its five solids.
    yield* rest();
    L.boats.forEach(({ at: [x, off], bank, color, heading }, index) => {
      const angle = (heading * Math.PI) / 180;
      const along: Plan = [Math.cos(angle), Math.sin(angle)];
      const middle: Plan = [x, nearBank(x) + off];
      const keel = bank ? bankTop - 0.02 : -0.14;
      // Its bow (+z) along its heading.
      const axes = axesAt(...middle, along);
      const placed: BackRoadModel = {
        at: point(...middle, keel),
        group: "landing",
        model: color[0] > 0.3 ? "rowing-boat-ochre" : "rowing-boat-teal",
        s: placeOf(...middle),
        x: scaled(axes.z, -1),
        y: axes.y,
        z: axes.x,
      };
      models.push(placed);
      for (const solid of BOAT_SOLIDS) modelSolid(`boat-${index + 1}-${solid.name}`, placed, solid.at, solid.size, solid.yaw, [0, solid.high]);
    });

    const [benchX, benchOff] = L.bench;
    const bench: Plan = [benchX, nearBank(benchX) + benchOff];
    const y = up(...bench);
    const toward = sub(point(bench[0], bench[1] - 0.05), point(bench[0], bench[1] + 0.05));
    const z = unit(sub(toward, scaled(y, dot(toward, y))));
    const s = placeOf(...bench);
    models.push({ at: point(...bench, bankTop), group: "landing", model: "bench", s, x: cross(y, z), y, z });
    // Its solids, as the village's: its seat, high enough to drive under, and its two legs.
    block("bench-seat", "solid", bench, [bankTop + 0.35, bankTop + 0.45], [0.3, 1.8], [1, 0], { hidden: true, model: "bench" });
    for (const side of [1, -1]) block(`bench-leg-${side > 0 ? 1 : 2}`, "solid", [bench[0] + side * 0.85, bench[1]], [bankTop, bankTop + 0.35], [0.3, 0.1], [1, 0], { hidden: true, model: "bench" });

    // The life ring on its post, facing the path (+z, the plan's south);
    // its post's solid where the post stands, and its ring's.
    const ring: Plan = [L.ring[0], nearBank(L.ring[0]) + L.ring[1]];
    const facing = axesAt(...ring, [0, 1]);
    const post: BackRoadModel = {
      at: add(point(...ring, bankTop), facing.x, RING_POST.post),
      group: "landing",
      model: "life-ring-post",
      s: placeOf(...ring),
      x: scaled(facing.z, -1),
      y: facing.y,
      z: facing.x,
    };
    models.push(post);
    const tall = COURSE_MODELS["life-ring-post"].size.y;
    modelSolid("ring-post", post, [0, -RING_POST.post], [0.1, 0.1], 0, [-0.2, tall]);
    modelSolid("ring", post, [0, RING_POST.ring], [RING_POST.across, RING_POST.thick], 0, [RING_POST.high - RING_POST.across / 2, RING_POST.high + RING_POST.across / 2]);
  }

  // The pipe, as the village's road has its own (course-back-road.ts): a
  // tube of planks, dark inside, solid, its floor flat; here from the river's
  // side, its headwall and its shut screen before its mouth, stone about it
  // under the way, and its far end closed.
  {
    yield* rest(1);
    const E = RIVER_ROAD_END;
    const H = BACK_ROAD_HALT;
    const floor = E.floor;
    const apothem = H.pipe.bore / 2;
    const T = H.headwall.thickness;
    const s = placeOf(...E.mouth);
    const at = (a: number, b: number): Plan => fromEnd(a, b);
    const reach = T + H.headwall.ring;
    const screenReach = H.pipe.screen + H.pipe.screenDepth;
    const along = runOf(at(0, 0), at(0, H.pipe.length));
    const y = up(...along.at(H.pipe.length / 2));
    const axis = unit(sub(point(...at(0, H.pipe.length)), point(...at(0, 0))));
    const sideways = cross(y, axis);
    const plank = 2 * apothem * Math.tan(Math.PI / H.pipe.sides);
    for (let k = 0; k < H.pipe.sides; k++) {
      const angle = -Math.PI / 2 + (2 * Math.PI * k) / H.pipe.sides;
      const radius = apothem + H.pipe.wall / 2;
      const inward = unit(add(scaled(sideways, -Math.cos(angle)), y, -Math.sin(angle)));
      const push = (name: string, kind: BackRoadBox["kind"], b0: number, b1: number) => {
        const middle = point(...at(0, (b0 + b1) / 2), floor + apothem);
        boxes.push({
          center: add(add(middle, sideways, Math.cos(angle) * radius), y, Math.sin(angle) * radius),
          color: BACK_ROAD_COLORS.pipe,
          finish: "concrete",
          forward: axis,
          halfExtents: { x: plank / 2 + 0.01, y: H.pipe.wall / 2, z: (b1 - b0) / 2 },
          ...(kind === "drawn" ? {} : { hidden: true as const }),
          kind,
          name: `river-road-pipe-${name}-${k + 1}`,
          right: cross(inward, axis),
          s,
          surface: "concrete",
          up: inward,
        });
      };
      push("drawn", "drawn", 0, H.pipe.length);
      push("plank", "drivable", -reach - screenReach, H.pipe.length);
    }
    const look = { color: COLORS.stone, finish: "concrete" as const, s };
    const direction: Plan = [E.back[0] - E.mouth[0], E.back[1] - E.mouth[1]];
    block("pipe-end", "solid", at(0, H.pipe.length + 0.1), [0, E.way.level], [H.headwall.width, 0.2], direction, { color: COLORS.dark, finish: "concrete", s });
    // The stone either side of the pipe where it stands out of the way's bank, to its top.
    const cheek = H.headwall.width / 2 - 0.68;
    for (const [end, b0, b1] of [["river", 0, E.way.b - H.wayWidth / 2], ["village", E.way.b + H.wayWidth / 2, H.pipe.length]] as const) {
      for (const side of [1, -1]) {
        block(`pipe-stone-${end}-${side > 0 ? 1 : 2}`, "solid", at(side * (0.68 + cheek / 2), (b0 + b1) / 2), [-0.1, E.way.level - 0.004], [cheek, b1 - b0], direction, look);
      }
      block(`pipe-stone-${end}-top`, "drawn", at(0, (b0 + b1) / 2), [E.way.level - 0.24, E.way.level - 0.002], [H.headwall.width, b1 - b0], direction, look);
    }
    // Its headwall and its screen, their open faces toward the river; their
    // solids are the village's, about the tube and across it.
    const z = scaled(axis, -1);
    const x = cross(y, z);
    const place = (model: CourseModel, b: number, h: number) => {
      const placed: BackRoadModel = { at: point(...at(0, b), h), group: "end", model, s, x, y, z };
      models.push(placed);
      return placed;
    };
    const solid = (name: string, placed: BackRoadModel, low: readonly [number, number, number], high: readonly [number, number, number]) => {
      const middle = [0, 1, 2].map((k) => (low[k]! + high[k]!) / 2) as [number, number, number];
      boxes.push({
        center: add(add(add(placed.at, placed.x, middle[0]), placed.y, middle[1]), placed.z, middle[2]),
        color: COLORS.stone,
        finish: "concrete",
        forward: placed.z,
        halfExtents: { x: (high[0] - low[0]) / 2, y: (high[1] - low[1]) / 2, z: (high[2] - low[2]) / 2 },
        hidden: true,
        kind: "solid",
        model: placed.model,
        name: `river-road-${name}`,
        right: placed.x,
        s,
        surface: "concrete",
        up: placed.y,
      });
    };
    const wall = place("pipe-headwall", -T / 2, floor);
    pipeInside = layPipe({ foot: wall.at, forward: axis, thickness: T, up: y, wallUp: wall.y });
    const headHalf = H.headwall.width / 2;
    const footX = 0.7 * apothem;
    for (const side of [1, -1]) {
      const span = (from: number, to: number): [number, number] => (side > 0 ? [from, to] : [-to, -from]);
      const [name, wide, foot] = [side > 0 ? "left" : "right", span(apothem, headHalf), span(footX, apothem)];
      solid(`headwall-${name}`, wall, [wide[0], -0.3, -T / 2], [wide[1], H.headwall.height, T / 2]);
      solid(`headwall-${name}-foot`, wall, [foot[0], -0.3, -T / 2], [foot[1], apothem - Math.sqrt(apothem * apothem - footX * footX), T / 2]);
    }
    solid("headwall-over", wall, [-apothem, H.pipe.bore, -T / 2], [apothem, H.headwall.height, T / 2]);
    const screenHeight = 1.24;
    const screen = place("pipe-screen", -(reach + H.pipe.screen + H.pipe.screenDepth / 2), floor + apothem - screenHeight / 2);
    H.pipe.bars.forEach((offset, index) => {
      const half = Math.sqrt(apothem * apothem - offset * offset);
      solid(`pipe-bar-${index + 1}`, screen, [offset - H.pipe.bar / 2, screenHeight / 2 - half, -H.pipe.screenDepth / 2], [offset + H.pipe.bar / 2, screenHeight / 2 + half, H.pipe.screenDepth / 2]);
    });

    // The steps up the way's bank from the path's end, each too high for a kart.
    const { a, count, width } = E.steps;
    const rise = (E.way.level - bankTop) / count;
    const topAt = E.way.b - H.wayWidth / 2;
    // As deep as the bank is steep, so each stands out of it.
    const tread = rise * H.bankSlope;
    for (let k = 1; k <= count; k++) {
      const front = topAt - tread * (count + 1 - k);
      block(`steps-${k}`, "solid", at(a, front + tread / 2 + 0.05), [bankTop - 0.1, bankTop + rise * k - (k === count ? 0.002 : 0)], [width, tread + 0.1], direction, look);
    }
  }

  // The outlet: five low arches of stone across the river, each a modelled
  // bay (river-outlet-bay) with its iron grille, dark within; plain stone
  // at its two ends and behind it; and one smooth wall behind them for a kart.
  {
    yield* rest(1);
    const O = RIVER_ROAD_OUTLET;
    const s = Math.min(placeOf(O.front, O.z), lawnEnd - 0.5);
    const look = { color: COLORS.stone, finish: "concrete" as const, s };
    const north: Plan = [0, 1];
    const thick = O.front - O.back;
    const bayWidth = COURSE_MODELS["river-outlet-bay"].size.x;
    const bayDeep = COURSE_MODELS["river-outlet-bay"].size.z;
    const span = (5 * bayWidth) / 2;
    // The stone behind the bays, back to the lawn's edge.
    const behind = O.front - OUTLET_BAY.face - bayDeep / 2;
    const full = split(O.z - O.half, O.z + O.half, LONG);
    for (let k = 0; k < full.length - 1; k++) {
      const [z0, z1] = [full[k]!, full[k + 1]!];
      const [middle, long] = [(z0 + z1) / 2, z1 - z0];
      block(`outlet-wall-${k + 1}`, "solid", [(O.back + O.front) / 2 - 0.05, middle], [-1.2, O.height], [thick - 0.1, long], north, { hidden: true, s });
      block(`outlet-back-${k + 1}`, "drawn", [(O.back + behind) / 2, middle], [-1.2, O.height], [behind - O.back, long], north, look);
    }
    // Its two ends, from the bed to its top.
    for (const [end, z0, z1] of [["1", O.z - O.half, O.z - span], ["2", O.z + span, O.z + O.half]] as const) {
      block(`outlet-pier-${end}`, "drawn", [(behind + O.front) / 2, (z0 + z1) / 2], [-1.2, O.height], [O.front - behind, z1 - z0], north, look);
    }
    // The bays, their faces (+z) to the river (+x), their feet on its bed.
    for (const k of [-2, -1, 0, 1, 2]) {
      const middle: Plan = [O.front - OUTLET_BAY.face, O.z + k * O.apart];
      const axes = axesAt(...middle, [1, 0]);
      models.push({ at: point(...middle, -OUTLET_BAY.bed), group: "lawn", model: "river-outlet-bay", s, x: cross(axes.y, axes.x), y: axes.y, z: axes.x });
    }
  }

  // The gateway the road leaves the park by: its two posts (gateway-post),
  // drawn over the clearing's plain ones, which their solids are. Each
  // faces across the gateway the same way, so one shows the opening its
  // two hinge pins (the model's −x), the other its latch staple (its +x).
  {
    const G = RIVER_ROAD_GATEWAY;
    const across: Plan = [G.out[1], -G.out[0]];
    const [hinge, latch] = [1, -1].map((sign): Plan => [G.middle[0] + (across[0] * G.spacing * sign) / 2, G.middle[1] + (across[1] * G.spacing * sign) / 2]);
    const s = placeOf(...G.middle);
    for (const at of [hinge!, latch!]) {
      const axes = axesAt(...at, across);
      models.push({ at: point(...at), group: "lawn", model: "gateway-post", s, x: axes.x, y: axes.y, z: axes.z });
    }
  }

  return { boxes, bridge: { ...bridge, deckAt }, models, near, pipeInside };
}

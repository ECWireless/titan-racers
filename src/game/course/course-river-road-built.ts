import { add, cross, dot, scaled, type Vector3 } from "../enclosure/island-three";
import { BACK_ROAD_COLORS, BACK_ROAD_HALT, type BackRoadBox, type BackRoadModel } from "./course-back-road";
import type { CourseModel } from "./course-models";
import {
  getRiverRoadDeckRise,
  RIVER_ROAD_BOARDWALK,
  RIVER_ROAD_BRIDGE,
  RIVER_ROAD_END,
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
  const models: BackRoadModel[] = [];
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
      // What it stands for, drawn: the kick board, the rails, and their
      // posts, and the beam under the deck's edge.
      const posts = split(0, bridge.long, 2.2);
      yield* rest();
      for (let k = 0; k < posts.length - 1; k++) {
        const [u0, u1] = [posts[k]!, posts[k + 1]!];
        // Each length's ends meet the next's at a post, unseen, but the first's and the last's.
        const faces = 0b001111 | (k === 0 ? 0b100000 : 0) | (k === posts.length - 2 ? 0b010000 : 0);
        const bar = (part: string, top: number, size: readonly [number, number], out: number) =>
          beam(`bridge-${part}-${name}-${k + 1}`, "drawn", on(u0, top), on(u1, top), size, { across: side * (half + out), color: COLORS.rust, faces, finish: "concrete" });
        bar("kick", B.kick, [0.03, B.kick], 0.015);
        bar("rail", B.rail, [0.06, 0.05], 0.03);
        bar("middle", 0.62, [0.04, 0.04], 0.03);
        bar("beam", -0.06, [0.1, 0.34], 0.06);
      }
      posts.forEach((u, k) => {
        const [x, z] = bridge.at(u, side * (half + 0.06));
        // Its foot in the beam and its top in the rail, unseen.
        block(`bridge-post-${name}-${k + 1}`, "drawn", [x, z], [deckAt(u) - 0.2, deckAt(u) + B.rail - 0.04], [0.05, 0.05], bridge.along, { color: COLORS.rust, faces: POST_FACES, finish: "concrete" });
      });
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
   * A timber walk of planks along straight runs, joined at its bends with no
   * gap, its top `h` above the floor and `width` between its edges, each an
   * `edge` square timber along its outside from `edges` to `edges`, sloped
   * up from the planks at its ends; on posts down to `foot`. `ends` more of
   * it, planks and all, lies on the ground past its two ends.
   */
  const walk = function* (name: string, points: readonly Plan[], h: number, width: number, foot: number, { edges = [[0, 0], [0, 0]], ends = 0, posts = RIVER_ROAD_BOARDWALK.posts }: { edges?: readonly [Plan, Plan] | null; ends?: number; posts?: number } = {}) {
    const runs = points.slice(1).map((q, k) => runOf(points[k]!, q));
    // How far each run goes on past a bend, for its outer corners to meet.
    const past = (k: number, reach: number) => {
      const [p, q] = [runs[k], runs[k + 1]];
      if (!p || !q) return ends;
      const turn = Math.acos(Math.min(1, p.along[0] * q.along[0] + p.along[1] * q.along[1]));
      return Math.tan(turn / 2) * reach;
    };
    const half = width / 2;
    for (const [k, run] of runs.entries()) {
      yield* rest();
      const label = `${name}-${k + 1}`;
      const on = (u: number, up = 0, t = 0): Place => [...run.at(u, t), h + up];
      const [first, last] = [k === 0, k === runs.length - 1];
      const stops = split(-past(k - 1, half + edge), run.long + past(k, half + edge), LONG);
      for (let j = 0; j < stops.length - 1; j++) beam(`${label}-deck-${j + 1}`, "drivable", on(stops[j]!), on(stops[j + 1]!), [width + 2 * edge, 0.08], { hidden: true });
      const planks = split(first ? 0 : -past(k - 1, half) / 2, run.long + (last ? 0 : past(k, half) / 2), PLANK.step);
      for (let j = 0; j < planks.length - 1; j++) beam(`${label}-plank-${j + 1}`, "drawn", on(planks[j]! + PLANK.gap / 2), on(planks[j + 1]! - PLANK.gap / 2), [width + 2 * edge, PLANK.thick], { color: COLORS.plank, faces: PLANK.low, lod: "near" });
      // Seen from afar, a plain deck in their place.
      const decks = split(planks[0]!, planks[planks.length - 1]!, LONG);
      for (let j = 0; j < decks.length - 1; j++) beam(`${label}-far-deck-${j + 1}`, "drawn", on(decks[j]!), on(decks[j + 1]!), [width + 2 * edge, PLANK.thick], { color: COLORS.plank, faces: PLANK.low, lod: "far" });
      [1, -1].forEach((side, at) => {
        if (edges) {
          const taper = 0.6;
          const [from, to] = [first ? edges[at]![0] : -past(k - 1, half + edge), last ? run.long - edges[at]![1] : run.long + past(k, half + edge)];
          const across = side * (half + edge / 2);
          if (first) beam(`${label}-edge-${at}-start`, "drivable", on(from), on(from + taper, edge), [edge, edge], { across });
          if (last) beam(`${label}-edge-${at}-end`, "drivable", on(to - taper, edge), on(to), [edge, edge], { across });
          const along = split(from + (first ? taper : 0), to - (last ? taper : 0), LONG);
          for (let j = 0; j < along.length - 1; j++) beam(`${label}-edge-${at}-${j + 1}`, "drivable", on(along[j]!, edge), on(along[j + 1]!, edge), [edge, edge], { across });
        }
        split(first ? 1.3 : 0, run.long - (last ? 1.3 : 0), posts).forEach((u, j, all) => {
          if (j === all.length - 1 && !last) return;
          block(`${label}-post-${at}-${j + 1}`, "solid", run.at(u, side * half), [foot, h - 0.08], [0.1, 0.1], run.along, { faces: POST_FACES, lod: "near" });
        });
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
    // Its edges begin at the water, clear of the apron, and end at its head's.
    yield* walk("jetty", [out(L.x, L.jetty.out[0]), out(L.x, L.jetty.out[1])], top, L.jetty.width, -1.5, { edges: null });
    for (const side of [1, -1]) {
      const x = L.x + side * (half + edge / 2);
      const from = -1.6;
      const rise: [Place, Place] = [[...out(x, from), top], [...out(x, from + 0.6), top + edge]];
      beam(`jetty-edge-${side}-start`, "drivable", ...rise, [edge, edge]);
      const stops = split(from + 0.6, L.jetty.out[1] + edge, LONG);
      for (let k = 0; k < stops.length - 1; k++) beam(`jetty-edge-${side}-${k + 1}`, "drivable", [...out(x, stops[k]!), top + edge], [...out(x, stops[k + 1]!), top + edge], [edge, edge]);
    }
    const middle = (L.head.out[0] + L.head.out[1]) / 2;
    const wide = L.head.out[1] - L.head.out[0];
    yield* walk("jetty-head", [out(L.head.x[0], middle), out(L.head.x[1], middle)], top, wide - 2 * edge, -1.5, { edges: null });
    const rim = (name: string, p: Plan, q: Plan) => {
      const run = runOf(p, q);
      const stops = split(0, run.long, LONG);
      for (let k = 0; k < stops.length - 1; k++) beam(`jetty-head-${name}-${k + 1}`, "drivable", [...run.at(stops[k]!), top + edge], [...run.at(stops[k + 1]!), top + edge], [edge, edge]);
    };
    const [near, far] = [L.head.out[0] + edge / 2, L.head.out[1] - edge / 2];
    const [west, east] = L.head.x;
    rim("near-1", out(west, near), out(L.x - half, near));
    rim("near-2", out(L.x + half, near), out(east, near));
    rim("far", out(west, far), out(east, far));
    rim("west", out(west + edge / 2, near + edge / 2), out(west + edge / 2, far - edge / 2));
    rim("east", out(east - edge / 2, near + edge / 2), out(east - edge / 2, far - edge / 2));

    // Each boat: a plain hull, its bow and stern drawn in, its floor inside.
    yield* rest();
    L.boats.forEach(({ at: [x, off], bank, color, heading }, index) => {
      const angle = (heading * Math.PI) / 180;
      const along: Plan = [Math.cos(angle), Math.sin(angle)];
      const middle: Plan = [x, nearBank(x) + off];
      const keel = bank ? bankTop - 0.02 : -0.14;
      const at = (u: number, t = 0): Plan => [middle[0] + along[0] * u + along[1] * t, middle[1] + along[1] * u - along[0] * t];
      const look: Look = { color, finish: "timber" };
      const name = `boat-${index + 1}`;
      // A solid hull a kart cannot drive into, a little lower than its sides.
      block(`${name}-hull`, "solid", at(-0.25), [keel, keel + 0.3], [1.28, 3], along, look);
      block(`${name}-bow`, "solid", at(1.5), [keel, keel + 0.3], [0.78, 0.5], along, look);
      block(`${name}-stem`, "solid", at(1.9), [keel, keel + 0.52], [0.3, 0.3], along, look);
      block(`${name}-stern`, "solid", at(-1.78), [keel, keel + 0.5], [1.1, 0.08], along, look);
      for (const side of [1, -1]) {
        block(`${name}-side-${side > 0 ? 1 : 2}`, "solid", at(-0.25, side * 0.65), [keel + 0.02, keel + 0.48], [0.06, 3], along, look);
        // The bow's two sides, drawn in to the stem.
        const [p, q] = [at(1.25, side * 0.65), at(1.95, side * 0.12)];
        beam(`${name}-bow-side-${side > 0 ? 1 : 2}`, "solid", [...p, keel + 0.48], [...q, keel + 0.52], [0.06, 0.46], look);
      }
      for (const u of [-0.9, 0.5]) block(`${name}-seat-${u}`, "drawn", at(u), [keel + 0.32, keel + 0.38], [1.24, 0.26], along, { color: COLORS.plank });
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

    const ring: Plan = [L.ring[0], nearBank(L.ring[0]) + L.ring[1]];
    block("ring-post", "solid", ring, [bankTop - 0.2, bankTop + 1.25], [0.1, 0.1], [1, 0]);
    block("ring", "solid", [ring[0], ring[1] + 0.08], [bankTop + 0.6, bankTop + 1.15], [0.06, 0.55], [1, 0], { color: COLORS.ring, finish: "concrete" });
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

  // The outlet: five low arches of stone across the river, dark within, an
  // iron grille shut across each, and one smooth wall behind them for a kart.
  {
    yield* rest(1);
    const O = RIVER_ROAD_OUTLET;
    const s = Math.min(placeOf(O.front, O.z), lawnEnd - 0.5);
    const look = { color: COLORS.stone, finish: "concrete" as const, s };
    const north: Plan = [0, 1];
    const middles = [-2, -1, 0, 1, 2].map((k) => O.z + k * O.apart);
    const thick = O.front - O.back;
    const full = split(O.z - O.half, O.z + O.half, LONG);
    for (let k = 0; k < full.length - 1; k++) {
      const [z0, z1] = [full[k]!, full[k + 1]!];
      const [middle, long] = [(z0 + z1) / 2, z1 - z0];
      block(`outlet-wall-${k + 1}`, "solid", [(O.back + O.front) / 2 - 0.05, middle], [-1.2, O.height], [thick - 0.1, long], north, { hidden: true, s });
      // The stone behind it to the lawn's edge, its cap, and the dark behind its arches.
      block(`outlet-back-${k + 1}`, "drawn", [(O.back + O.front - O.deep - 0.1) / 2, middle], [-1.2, O.height], [thick - O.deep - 0.1, long], north, look);
      block(`outlet-cap-${k + 1}`, "drawn", [(O.back + O.front) / 2 + 0.1, middle], [O.height, O.height + O.cap], [thick + 0.4, long], north, look);
      block(`outlet-dark-${k + 1}`, "drawn", [O.front - O.deep, middle], [-1.2, O.height], [0.1, long], north, { color: COLORS.dark, finish: "concrete", s });
    }
    // Between the arches, stone from the bed to the cap.
    const stops = [O.z - O.half, ...middles.flatMap((z) => [z - O.arch, z + O.arch]), O.z + O.half];
    for (let k = 0; k < stops.length; k += 2) {
      const [z0, z1] = [stops[k]!, stops[k + 1]!];
      block(`outlet-pier-${k / 2 + 1}`, "drawn", [O.front - O.deep / 2, (z0 + z1) / 2], [-1.2, O.height], [O.deep, z1 - z0], north, look);
    }
    for (const [arch, middle] of middles.entries()) {
      yield* rest();
      // Over each arch, a stone block a step along its curve.
      const n = 9;
      const rise = (z: number) => O.spring + (O.crown - O.spring) * Math.sqrt(Math.max(0, 1 - (z / O.arch) ** 2));
      for (let k = 0; k < n; k++) {
        const [z0, z1] = [lerp(-O.arch, O.arch, k / n), lerp(-O.arch, O.arch, (k + 1) / n)];
        block(`outlet-arch-${arch + 1}-${k + 1}`, "drawn", [O.front - O.deep / 2, middle + (z0 + z1) / 2], [rise((z0 + z1) / 2), O.height], [O.deep, z1 - z0], north, look);
      }
      const iron = { color: COLORS.iron, finish: "concrete" as const, s };
      for (let z = -O.arch + 0.45; z < O.arch; z += 0.45) block(`outlet-bar-${arch + 1}-${z.toFixed(2)}`, "drawn", [O.front - 0.25, middle + z], [-0.4, rise(z) + 0.1], [0.05, 0.05], north, iron);
      block(`outlet-bar-${arch + 1}-across`, "drawn", [O.front - 0.25, middle], [O.spring - 0.03, O.spring + 0.03], [0.06, 2 * O.arch], north, iron);
    }
  }

  return { boxes, bridge: { ...bridge, deckAt }, models };
}

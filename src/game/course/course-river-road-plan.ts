import { COURSE_SITES } from "../enclosure/course-sites";
import type { LitEnclosure } from "../enclosure/habitat-light";

/**
 * Whether the river road (course-river-road.ts), Falls View Park's half of
 * the back road, is open: the build sets NEXT_PUBLIC_RIVER_ROAD to 1. Read
 * here and nowhere else. Without it the park is as it was before the road:
 * its fence whole, its land painted and drawn the same, and nothing of the
 * road made. The race, the course editor, and the thumbnails all ask here.
 */
export function isRiverRoadOpen() {
  return process.env.NEXT_PUBLIC_RIVER_ROAD === "1";
}

const PARK = COURSE_SITES.find(({ courseId }) => courseId === "falls-view-park")!;

/**
 * Whether a course's clearing has the river road: the road is open, and the
 * clearing is Falls View Park's, where the park stands. The road is worked
 * out from the habitat, so it is in no course document, and a park published
 * later has it with no new revision.
 */
export function hasRiverRoad(enclosure: LitEnclosure) {
  if (!isRiverRoadOpen() || !enclosure.clearing || enclosure.clearing.setting === "village") return false;
  const { placement } = PARK.enclosure;
  return (
    enclosure.id === PARK.enclosure.id &&
    enclosure.placement.axial === placement.axial &&
    enclosure.placement.azimuth === placement.azimuth &&
    enclosure.placement.heading === placement.heading
  );
}

/**
 * The gateway the road leaves the park by, a gap in the clearing's fence
 * with no gate in it: its middle, in the plan's meters (RIVER_ROAD_PLAN),
 * the way `out` through it (the path's own direction there),
 * and two plain timber posts `spacing` apart, square across the path, each
 * `post` square and `height` tall, with the fence's mesh brought to them.
 * A steel post stands no nearer them than `clear`.
 */
export const RIVER_ROAD_GATEWAY = { clear: 0.3, height: 1.4, middle: [212, -36], out: [0.9035, 0.4286], post: 0.16, spacing: 2.8 } as const;

/**
 * The river road's free drive (as the village's, BACK_ROAD_FREE_DRIVE):
 * its line `line` meters past the gateway, at the ring's far side; its ten
 * markers, at the places the layout gives them, from the road's stations
 * (getRiverRoad's); and the place `inside` meters within the gateway, on
 * the service track, where a kart that has come back in is set.
 */
export const RIVER_ROAD_FREE_DRIVE = {
  inside: 6,
  line: 45,
  markers: (S: { end: number; gateway: number; landing: number; last: number; open: number; wood: number }) => [
    S.gateway + 45,
    S.gateway + 140,
    S.gateway + 235,
    S.open + 40,
    S.wood + 2,
    S.wood + 115,
    S.wood + 230,
    S.landing + 5,
    S.last + 5,
    S.end - 30,
  ],
} as const;

/** A point of the plan, or, by the river, a place along x and how far south of the near bank's water it lies. */
type PlanPoint = readonly [x: number, z: number];
type BankPoint = { readonly bank: readonly [x: number, off: number] };
type PlanPart = {
  /** The line runs straight from point to point (else it is a smooth curve through them). */
  readonly straight?: true;
  readonly name: "track" | "meadow" | "bridge" | "turn" | "open" | "wood" | "board" | "landing" | "last";
  readonly points: ReadonlyArray<PlanPoint | BankPoint>;
};

const bank = (x: number, off: number): BankPoint => ({ bank: [x, off] });
/** The square turn after the bridge: a quarter circle, 5.5 m in radius. */
const TURN = Array.from({ length: 13 }, (_, k): PlanPoint => {
  const angle = Math.PI - (Math.PI / 2) * (k / 12);
  return [404.5 + 5.5 * Math.cos(angle), 113.5 + 5.5 * Math.sin(angle)];
});

/**
 * The approved layout of the river road, seen from above in the park's own
 * course x and z (meters; z is measured round the floor, which the road
 * climbs along): the line down its middle, part by part, from the storm
 * drain's chute to the bank of the valley's way; its bridge and boardwalk,
 * which cross open water and wet ground; and the trees the road plants
 * itself, `big` ones the wood's bends go round, `fill` for the wood about
 * them, and `bare` where the bank had none.
 */
export const RIVER_ROAD_PLAN = {
  parts: [
    { name: "track", points: [[50, -66], [54, -67.6]], straight: true },
    { name: "track", points: [[60, -67.8], [100, -67.8], [138, -67.4], [160, -62], [185, -49.5], [212, -36]] },
    { name: "meadow", points: [[212, -36], [238, -24.5], [270, -17], [305, -18], [340, -19], [370, -9], [390, 14], [399, 40], [400.3, 60.3]] },
    { name: "bridge", points: [[400.3, 60.3], [399, 113]], straight: true },
    { name: "turn", points: TURN, straight: true },
    { name: "open", points: [[404.5, 119], bank(420, 5.2), bank(445, 4), bank(480, 4), bank(520, 4), bank(552, 4)] },
    {
      name: "wood",
      points: [bank(552, 4), bank(578, 10), bank(606, 6), bank(637, 15.5), bank(670, 6), bank(702, 13), bank(730, 6.5), bank(758, 4), bank(785, 4), bank(799, 2.5)],
    },
    { name: "board", points: [bank(799, 2.5), bank(828, -3.5), bank(856, -3), bank(881, 2.5)], straight: true },
    { name: "landing", points: [bank(881, 2.5), bank(895, 4), bank(930, 4.5), bank(990, 4.5)] },
    { name: "last", points: [bank(990, 4.5), bank(1030, 4), bank(1070, 4), bank(1094, 6), [1110, 147], [1117.5, 158], [1119, 170.5]] },
  ] as readonly PlanPart[],
  trees: {
    bare: [
      [775, 17], [812, 22], [850, 27], [893, 14], [918, 20], [948, 26], [1002, 15], [1031, 24], [1058, 13], [1083, 21], [1044, 40], [985, 38],
    ] as readonly PlanPoint[],
    big: [[578, 15.5], [592, 3.2], [621, 5], [640, 9.5], [655, 14.5], [686, 4], [704, 7.5], [717, 13.5]] as readonly PlanPoint[],
    fill: [
      [558, 17], [566, 25], [588, 22], [603, 15], [612, 24], [628, 25], [648, 26], [668, 14], [676, 23], [694, 22], [712, 24], [735, 15], [744, 22],
      [612, 33], [640, 36], [690, 33], [722, 34], [570, 36],
    ] as readonly PlanPoint[],
  },
} as const;

/**
 * How far from the river's banks the land's painted woods rise no canopy
 * beside the path, and behind the far bank across from it (meters): none
 * out to `from`, all of it from `to`,
 * between `along` and beyond (meters past the park, easing out over the last
 * `fade`). The drawn land's points stand up to 53 m apart across the valley,
 * so `from` is that much past the 45 m the path needs clear.
 */
export const RIVER_ROAD_CANOPY = { along: [430, 1180], fade: 80, from: 90, to: 170 } as const;

/**
 * The footbridge: from the plan's bridge's one end to the other, straight,
 * its deck `width` wide between its rails and rising `rise` over the bank's
 * top at its middle (getRiverRoadDeckRise), on two piers a third of the way
 * in from each end. A solid `kick` tall runs along the foot of its rails,
 * `rail` tall.
 */
export const RIVER_ROAD_BRIDGE = { kick: 0.15, pier: [0.6, 2.2], rail: 1.1, rise: 2.5, width: 2 } as const;

/** The footbridge's deck above its ends, `u` meters along it of `span`: a steady climb, a rounded crown. */
export function getRiverRoadDeckRise(u: number, span: number) {
  const v = u / span;
  return RIVER_ROAD_BRIDGE.rise * (0.55 * (0.5 - 0.5 * Math.cos(2 * Math.PI * v)) + 0.45 * (1 - (2 * v - 1) ** 2));
}

/** The boardwalk: planks `width` wide between two timber edges `edge` square, a pair of posts every `posts` meters. */
export const RIVER_ROAD_BOARDWALK = { edge: 0.1, posts: 2.6, width: 1.5 } as const;

/**
 * The boat landing, about `x` along the river: the path widened to a gravel
 * apron over `apron` (along x), from `apronT` to `apronT` across the path;
 * the jetty out from the bank and its head along the river (each a run
 * across the water's edge, as meters out from it, and a width); the boats,
 * each its middle (x, and meters south of the water's edge), its bow's
 * heading in degrees from +x toward the south, and whether it stands on the
 * bank; the bench, and the life ring's post.
 */
export const RIVER_ROAD_LANDING = {
  apron: [938, 982],
  apronT: [-3.1, 2.7],
  bench: [947.9, 8.5],
  boats: [
    { at: [955, -12.75], bank: false, color: [0.1, 0.23, 0.22], heading: 2 },
    { at: [964.6, -7.8], bank: false, color: [0.5, 0.25, 0.06], heading: 178 },
    { at: [945, 6.8], bank: true, color: [0.1, 0.23, 0.22], heading: 9 },
  ],
  head: { out: [9, 11.6], x: [952, 968] },
  jetty: { out: [-2.4, 9], width: 2.2 },
  ring: [962.6, 2.2],
  x: 960,
} as const;

/**
 * The road's end, at the valley's way: the pipe under it, the village's
 * road's own seen from its river side (course-back-road.ts,
 * BACK_ROAD_HALT), from its `mouth` here to its `back` at the village's
 * halt, its `floor` that high above the habitat's, in the plan's meters (tests/course-river-road.spec.ts holds the two
 * to one another). The rest is in the pipe's frame: `a` along the way, away
 * from the park, and `b` along the pipe, 0 at its mouth and into the bank.
 *
 * - The way, `level` above the floor (as the village's road has it over the
 *   pipe), its center line at `b`, level over `a`, then running down 1 in
 *   `ramp` at each end.
 * - The steps up its bank from the path's end, about `a`.
 * - The channel from the pipe's mouth to the river: its floor `half` either
 *   side of its middle, its sides rising 1 in `side` to the bank's top; its
 *   floor's height at stops along `b`; a skin of water `skin` deep on it.
 * - The paved slope from the path down into it, across `b` from `from`.
 * - The bank's top runs level to `edge` past the channel, then down over
 *   `fall`.
 * - The way's fence (course-way-fence.ts) stands along its bank's foot,
 *   `fence.before` it, from the stone about the pipe out both ways, open
 *   only across the steps. Its corners from there on, as `a` and `b`: where
 *   the ground begins to fall away and has reached the land, then on well
 *   past the ground's edge, where a kart that flies off it has fallen too far
 *   to come down on the bank beyond the fence's end.
 */
export const RIVER_ROAD_END = {
  back: [1134.4, 186.0522],
  channel: {
    floor: [[-0.45, 0.338], [-6.8, 0.25], [-19.8, 0.25], [-36, -0.03]],
    half: 0.75,
    side: 3,
    skin: 0.025,
  },
  edge: 8,
  fall: 4,
  fence: {
    before: 0.1,
    channel: [[8, 2.1], [12, 1.1], [18, 1.1], [22, 1.86]],
    path: [[-16.1, 2.1], [-26.4, 1.1], [-31, 1.1], [-35, 1.86]],
  },
  floor: 0.348,
  mouth: [1131.5856, 168.2736],
  paved: { b: [-19, -7.6], from: -10.6 },
  steps: { a: -12.8, count: 8, width: 1.9 },
  way: { a: [-31, 18], b: 10, level: 1.9, ramp: 10 },
} as const;

/**
 * Where the river comes out from under the park's lawn: a stone front of
 * five low arches at `front` (x), the block behind it back to `back`, its
 * middle at `z`, `half` to either side and `height` tall under a `cap`;
 * each arch `arch` to either side of its middle, `apart`, springing at
 * `spring` and rounded to `crown`, dark `deep` meters in. Low, so from the
 * park's lawn its back shows over the fence only as a low parapet.
 */
export const RIVER_ROAD_OUTLET = { apart: 9.2, arch: 3.6, back: 206, cap: 0.3, crown: 1.25, deep: 4, front: 217, half: 26, height: 1.5, spring: 0.4, z: 82.2 } as const;

/** The road's own water: from inside the outlet's arches to this far (x), thinning into the land's painted river over the last `fade`. */
export const RIVER_ROAD_WATER = { fade: 140, from: 213, to: 1340 } as const;

/**
 * The river's edge as it is painted near the road, on the land and on the
 * road's own ground alike: a ragged strip of wet gravel a meter or two wide
 * at the water, then grass. `bank` is how far from the water a point lies.
 * From afar the land keeps its own broad shore (habitat-glsl.ts). Needs
 * valueNoise.
 */
export const RIVER_SHORE_GLSL = /* glsl */ `
const vec3 WET_GRAVEL = vec3(0.092, 0.083, 0.062);
vec3 riverShore(vec3 color, vec2 q, float bank) {
  float ragged = bank + 2.4 * (valueNoise(q * 0.21 + 4.0) - 0.5) + 0.9 * (valueNoise(q * 1.3) - 0.5);
  return mix(color, WET_GRAVEL, 1.0 - smoothstep(0.3, 2.4, ragged));
}
`;
/** How near the eye the river's edge is drawn so, in meters: all of it to the first, none past the second. */
export const RIVER_SHORE_NEAR = [500, 900] as const;

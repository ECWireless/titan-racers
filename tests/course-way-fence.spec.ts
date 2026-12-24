import { expect, test } from "@playwright/test";

import { resolveImpactMaterial } from "../src/game/audio/race-audio-mapping";
import { BACK_ROAD_HALT, type BackRoadBox, getBackRoad } from "../src/game/course/course-back-road";
import { COURSE_CLEARING_FENCE, getCourseClearingFence } from "../src/game/course/course-clearing";
import { FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { getRiverRoad } from "../src/game/course/course-river-road";
import { RIVER_ROAD_END } from "../src/game/course/course-river-road-plan";
import { fromPipe, PIPE_INSIDE, pipeEnd } from "../src/game/course/course-pipe";
import { PAST_WAY_FENCE } from "../src/game/course/course-way-fence";
import { add, type Vector3 } from "../src/game/enclosure/island-three";

const FENCE = COURSE_CLEARING_FENCE;
const H = BACK_ROAD_HALT;
const E = RIVER_ROAD_END;

/** What `make` gives with the river road open. */
function open<T>(make: () => T) {
  const before = process.env.NEXT_PUBLIC_RIVER_ROAD;
  process.env.NEXT_PUBLIC_RIVER_ROAD = "1";
  try {
    return make();
  } finally {
    if (before === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
    else process.env.NEXT_PUBLIC_RIVER_ROAD = before;
  }
}

const buildLane = () => getBackRoad(LONGERON_CROSSING_DOCUMENT)!;
const buildRiver = () => open(() => getRiverRoad(FALLS_VIEW_PARK_DOCUMENT)!);
const lane = buildLane();
const river = buildRiver();

// Each world's end in one plan: `u` along the way and `d` square to it, 0 at
// the pipe's mouth's side and growing in under the way.
const { slope } = lane.way;
const stretch = Math.hypot(1, slope);
const worlds = [
  {
    build: buildLane,
    ends: [H.bankT[0], H.bankT[1]],
    name: "the village's halt",
    place: (u: number, d: number) => ({ s: lane.footR + slope * u + d * stretch, t: u }),
    reach: [-31, 35],
    road: lane,
    runs: 2,
    solids: 14,
    start: [0, -5],
    // Before the bank and at it, on the earth heaped inside the fence's round, and against the stone.
    inside: [[-25, -0.3], [20, -0.3], [33, -0.2], [-25, 0.1], [25, 0.1], [0, -3], [-13.5, -0.6], [-15, -1], [-16.5, -0.5], [15, -1], [16.5, -0.5], [lane.pipe.mouth.t, -0.6]],
    // On the bank, the dock, the stone, the way, and its far side.
    outside: [[-25, 0.5], [-20, 2], [25, 0.5], [33, 2.5], [0, 1], [-14, 0.5], [-6, 2], [lane.pipe.mouth.t, 0.6], [lane.pipe.mouth.t, 2], [0, 5], [-28, 8], [33, 8], [lane.pipe.mouth.t, 8], [0, 14], [-25, 15.5], [0, 20]],
    way: H.wayRise * H.bankSlope,
  },
  {
    build: buildRiver,
    ends: [E.fence.path[3][0], E.fence.channel[3][0]],
    name: "the river road's end",
    place: (u: number, d: number) => river.toPlace(...river.fromEnd(u, d)),
    reach: [-52, 40],
    road: river,
    runs: 3,
    solids: 12,
    start: [E.steps.a, -5],
    inside: [[-24, 1], [-20, 1.4], [-14.5, 2], [E.steps.a, 2], [-5, 2], [-1.6, 1.8], [1.6, 1.8], [5, 2], [11, 1], [15, 0.8], [0, -0.3], [0, -3], [-3, -7]],
    outside: [[-24, 2.8], [-16, 3], [E.steps.a, 3.5], [-5, 2.6], [5, 3], [11, 3], [0, 0.5], [0.9, 0.5], [-0.9, 1.5], [0, 4], [0, 8], [-40, 9], [-20, 10], [15, 10], [30, 12], [-6, 16], [0, 17], [-6, 21]],
    way: E.way.b - H.wayWidth / 2,
  },
] as const;

const dot = (a: Vector3, b: Vector3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub = (a: Vector3, b: Vector3) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const fenceOf = <T extends BackRoadBox>(boxes: readonly T[]) => boxes.filter(({ name }) => /-way-fence-\d+$/.test(name));
/** The posts' feet: each post's five faces are twenty points, its first four sides' feet the first two of each. */
const feetOf = ({ positions }: { positions: number[] }) =>
  Array.from({ length: positions.length / 60 }, (_, k) => {
    const [a, b] = [0, 24].map((at) => positions.slice(k * 60 + at, k * 60 + at + 3)) as [number[], number[]];
    return { x: (a[0]! + b[0]!) / 2, y: (a[1]! + b[1]!) / 2, z: (a[2]! + b[2]!) / 2 };
  });

for (const { build, ends, inside, name, outside, place, reach, road, runs, solids, start, way } of worlds) {
  const point = (u: number, d: number, h = 0) => {
    const { s, t } = place(u, d);
    return road.point(s, t, h);
  };
  const height = (u: number, d: number) => {
    const { s, t } = place(u, d);
    return road.height(s, t);
  };
  const feet = feetOf(road.wayFence.posts);
  const nearest = (p: Vector3) => Math.min(...feet.map((foot) => Math.hypot(foot.x - p.x, foot.y - p.y, foot.z - p.z)));

  test(`fences ${name} as the clearing is fenced, the same on every page`, () => {
    const boxes = fenceOf(road.boxes);
    expect(boxes).toHaveLength(solids);
    expect(new Set(boxes.map((box) => box.name)).size).toBe(solids);
    for (const box of boxes) {
      expect(box).toMatchObject({ hidden: true, kind: "solid" });
      expect(box.halfExtents.z * 2).toBeCloseTo(FENCE.colliderThickness, 9);
      expect(box.halfExtents.x * 2).toBeLessThan(FENCE.colliderPanels * 1.2 * FENCE.postSpacing);
      expect(resolveImpactMaterial(`course-${box.name}`, new Map())).toBe("metal");
    }
    const again = build();
    expect(fenceOf(again.boxes)).toEqual(boxes);
    expect(again.wayFence).toEqual(road.wayFence);
    // All in one slice, so it is never half there.
    expect(new Set(boxes.map((box) => road.sliceOfBox(box.s)))).toEqual(new Set([road.sliceOfBox(road.wayFence.s)]));
    expect(road.sliceOfBox(road.wayFence.s)).toBeGreaterThanOrEqual(0);
    // Its two farthest posts.
    for (const u of ends) {
      const d = road === lane ? -H.fence.before : E.fence.path[3][1];
      expect(nearest(point(u, d, height(u, d)))).toBeLessThan(0.01);
    }
  });

  test(`leaves no gap under the fence at ${name}`, () => {
    const { positions } = road.wayFence.panels;
    let steel = 0;
    for (let quad = 0; quad < positions.length / 12; quad++) {
      const corner = (k: number) => ({ x: positions[quad * 12 + k * 3]!, y: positions[quad * 12 + k * 3 + 1]!, z: positions[quad * 12 + k * 3 + 2]! });
      const [p, q] = [corner(0), corner(1)];
      const run = sub(q, p);
      const long = Math.hypot(run.x, run.y, run.z);
      steel += long;
      expect(long).toBeGreaterThan(1.8);
      expect(long).toBeLessThan(3.1);
      for (let k = 0; k <= 20; k++) {
        const at = road.toRoad({ x: p.x + (run.x * k) / 20, y: p.y + (run.y * k) / 20, z: p.z + (run.z * k) / 20 });
        const under = at.above - road.height(at.s, at.t);
        expect(under, `bay ${quad + 1} at ${k * 5}%`).toBeLessThan(0.08);
        expect(under, `bay ${quad + 1} at ${k * 5}%`).toBeGreaterThan(-0.08);
      }
    }
    expect(steel).toBeGreaterThan(road === lane ? 45 : 50);
    expect(steel).toBeLessThan(road === lane ? 50 : 56);
  });

  test(`stands the solids of the fence at ${name} from under the ground to well over a kart, end to end`, () => {
    const laid = fenceOf(road.boxes).map(({ center, halfExtents, right, up }) => {
      const ends = [-1, 1].map((side) => add(center, right, side * halfExtents.x));
      for (const end of ends) {
        const over = (h: number) => {
          const at = road.toRoad(add(end, up, h));
          return at.above - road.height(at.s, at.t);
        };
        expect(over(halfExtents.y)).toBeGreaterThan(1.2);
        expect(over(-halfExtents.y)).toBeLessThan(-0.05);
      }
      return ends as [Vector3, Vector3];
    });
    // From each solid's near end to the last one's far end: together but for
    // the hand's breadth two of them turn or tip apart at a corner's post,
    // and where a run ends.
    const gaps = laid.slice(1).map(([from], k) => {
      const off = sub(from, laid[k]![1]);
      return Math.hypot(off.x, off.y, off.z);
    });
    expect(gaps.filter((gap) => gap > 0.07)).toHaveLength(runs - 1);
    for (const gap of gaps) expect(gap < 0.07 || gap > E.steps.width).toBe(true);
  });

  test(`counts a kart past the fence at ${name} as fallen, and none before it or in the pipe`, () => {
    const fallen = (p: Vector3) => road.fallen(road.toRoad(p));
    /** A kart's middle at a place, 8 cm over whatever ground or stone is there. */
    const kart = (u: number, d: number) => point(u, d, height(u, d) + 0.08);
    for (const [u, d] of inside) expect(fallen(kart(u, d)), `${u}, ${d}`).toBe(false);
    for (const [u, d] of outside) {
      for (const up of [0, 1.5, 4]) expect(fallen(add(kart(u, d), road.upAt(0, 0), up)), `${u}, ${d}, ${up} up`).toBe(true);
    }
    // Thrown high before the fence it is still in bounds.
    for (const [u, d] of inside) expect(fallen(point(u, d, height(u, d) + 2)), `over ${u}, ${d}`).toBe(false);
    // On the way into the pipe, and all along its bed, against either side and thrown to its roof.
    const { inside: frame } = road.pipe;
    for (let z = -8; z < pipeEnd(); z += 0.1) {
      for (const [x, y] of [[0, 0.08], [-0.3, 0.1], [0.3, 0.1], [0, 0.9]] as const) {
        expect(fallen(fromPipe(frame, x, y - PIPE_INSIDE.bed, z)), `${x}, ${y}, ${z.toFixed(1)} in`).toBe(false);
      }
    }
    // Everywhere the ground lies before the bank's foot, a kart is in bounds, and past it out of them.
    const foot = road === lane ? 0 : E.fence.path[0][1] + E.fence.before;
    for (let u = reach[0]; u <= reach[1]; u += 1) {
      for (let d = -11.8; d < way + 10; d += 0.25) {
        const { s, t } = place(u, d);
        if (!road.onGround(s, t) || (road === river && Math.abs(u) < H.headwall.width / 2)) continue;
        if (Math.abs(d - foot - PAST_WAY_FENCE) > 0.01) expect(road.fallen({ above: road.height(s, t) + 0.08, s, t }), `${u}, ${d}`).toBe(d > foot + PAST_WAY_FENCE);
      }
    }
    // And nowhere on the rest of the road.
    const end = place(0, 0).s;
    for (let s = 1; s < end - 60; s += 5) {
      for (let t = -14; t <= 14; t += 2) if (road.onGround(s, t)) expect(road.fallen({ above: road.height(s, t) + 0.08, s, t }), `${s}, ${t}`).toBe(false);
    }
  });

  test(`lets nothing on the ground of ${name} onto the way`, () => {
    // Every place a kart's middle can come to from the road, a tenth of a
    // meter at a time: over real ground, up no step a kart cannot climb, and
    // through nothing solid.
    const cell = 0.1;
    const [from, to] = reach;
    const low = -12;
    const wide = Math.round((to - from) / cell) + 1;
    const deep = Math.round((way + 0.5 - low) / cell) + 1;
    const ground = new Float32Array(wide * deep).fill(Number.NaN);
    for (let i = 0; i < wide; i++) {
      for (let j = 0; j < deep; j++) {
        const { s, t } = place(from + i * cell, low + j * cell);
        if (road.onGround(s, t)) ground[i * deep + j] = road.height(s, t);
      }
    }
    const reaches = (standing: readonly BackRoadBox[]) => {
      const blocked = new Uint8Array(wide * deep);
      const end = point(0, 0);
      const near = standing.filter((box) => box.kind === "solid" && !box.tree && Math.hypot(box.center.x - end.x, box.center.z - end.z) < 70);
      for (const box of near) {
        const { d, u } = toPlan(box.center);
        const span = Math.hypot(box.halfExtents.x, box.halfExtents.z) * 1.1 + cell;
        for (let i = Math.max(0, Math.floor((u - span - from) / cell)); i <= Math.min(wide - 1, (u + span - from) / cell); i++) {
          for (let j = Math.max(0, Math.floor((d - span - low) / cell)); j <= Math.min(deep - 1, (d + span - low) / cell); j++) {
            const h = ground[i * deep + j]!;
            if (Number.isNaN(h)) continue;
            const off = sub(point(from + i * cell, low + j * cell, h + 0.1), box.center);
            if (Math.abs(dot(off, box.right)) <= box.halfExtents.x + 0.01 && Math.abs(dot(off, box.up)) <= box.halfExtents.y && Math.abs(dot(off, box.forward)) <= box.halfExtents.z + 0.01) blocked[i * deep + j] = 1;
          }
        }
      }
      const seen = new Uint8Array(wide * deep);
      const first = Math.round((start[0] - from) / cell) * deep + Math.round((start[1] - low) / cell);
      expect(blocked[first]).toBe(0);
      const queue = [first];
      seen[first] = 1;
      while (queue.length > 0) {
        const at = queue.pop()!;
        const [i, j] = [Math.floor(at / deep), at % deep];
        if (low + j * cell > way) return true;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const [ni, nj] = [i + di, j + dj];
          if (ni < 0 || nj < 0 || ni >= wide || nj >= deep) continue;
          const next = ni * deep + nj;
          if (seen[next] || blocked[next] || !(ground[next]! - ground[at]! < 0.12)) continue;
          seen[next] = 1;
          queue.push(next);
        }
      }
      return false;
    };
    const toPlan = (p: Vector3) => {
      const { s, t } = road.toRoad(p);
      if (road.kind === "river") {
        const [u, d] = river.toPipe(...river.planAt(s, t));
        return { d, u };
      }
      return { d: (s - lane.footR - slope * t) / stretch, u: t };
    };
    expect(reaches(road.boxes)).toBe(false);
    // Without the fence it can.
    expect(reaches(road.boxes.filter((box) => !fenceOf([box]).length))).toBe(true);
  });
}

test("meets the dock wall's face either side of its ends, clear of the earth about them and of the pipe's headwall", () => {
  const feet = feetOf(lane.wayFence.posts).map((foot) => {
    const { s, t } = lane.toRoad(foot);
    return { d: (s - lane.footR - slope * t) / stretch, t };
  });
  for (const [end, side] of [[H.wallT[0], -1], [H.wallT[1], 1]] as const) {
    const against = feet.filter(({ d, t }) => Math.abs(d + H.fence.before) < 0.02 && t * side > 0 && t * side < end * side);
    expect(against).toHaveLength(1);
    expect(Math.abs(against[0]!.t - end)).toBeLessThan(3.5);
    // Clear of the headwall, and of the steps.
    expect(Math.abs(against[0]!.t - lane.pipe.mouth.t)).toBeGreaterThan((H.headwall.width / 2) * stretch + 0.3);
    expect(Math.abs(against[0]!.t - H.steps.t)).toBeGreaterThan(H.steps.width);
  }
});

test("meets the pipe's stone on the river, and leaves open just the steps", () => {
  const feet = feetOf(river.wayFence.posts).map((foot) => {
    const { s, t } = river.toRoad(foot);
    return river.toPipe(...river.planAt(s, t));
  });
  const half = FENCE.post / 2;
  for (const a of [
    H.headwall.width / 2 + half,
    -H.headwall.width / 2 - half,
    E.steps.a + E.steps.width / 2 + half,
    E.steps.a - E.steps.width / 2 - half,
  ]) {
    expect(Math.min(...feet.map(([at, b]) => Math.hypot(at - a, b - 2.1)))).toBeLessThan(0.02);
  }
  // On past the ground's edge either side, farther than a kart flies before it is below the bank's foot.
  const edges = [-1, 1].map((side) => {
    let a = side * 10;
    while (river.onGround(...(Object.values(river.toPlace(...river.fromEnd(a, 0))) as [number, number]))) a += side * 0.1;
    return a;
  });
  const along = feet.map(([a]) => a!);
  expect(edges[0]! - Math.min(...along)).toBeGreaterThan(6);
  expect(Math.max(...along) - edges[1]!).toBeGreaterThan(6);
});

test("sets a kart that is past the river road's fence back on the road's side of it", () => {
  for (let a = -30; a <= 20; a += 1) {
    for (let b = 0.4; b <= 21; b += 0.5) {
      const [x, z] = river.fromEnd(a, b);
      const from = river.toPlace(x, z);
      const at = river.point(from.s, from.t, 2.5);
      if (!river.fallen(river.toRoad(at))) continue;
      const { s, t } = river.returnPlace(at);
      expect(river.onGround(s, t), `${a}, ${b}`).toBe(true);
      expect(river.fallen({ above: river.height(s, t) + 0.08, s, t }), `${a}, ${b}`).toBe(false);
      const [, d] = river.toPipe(...river.planAt(s, t));
      expect(d, `${a}, ${b}`).toBeLessThan(1);
    }
  }
});

test("leaves the clearing's own fence as it was", () => {
  // As it stood before the way's fence shared its parts: how much of it
  // there is, two of its posts' feet, and one of its solids.
  const was = [
    {
      collider: [[149.34144, 2.714022, 154.584892], [2.501582, 0.625, 0.05], [0.71934, -0.02685, -0.694139]],
      counts: [5380, 1078, 271],
      course: FALLS_VIEW_PARK_DOCUMENT,
      posts: [[-214.97, -0.9, -0.03], [-85.172814, 3.968724, 197.296946]],
    },
    {
      collider: [[-149.34144, 3.454022, -154.584892], [2.501582, 0.625, 0.05], [-0.71934, -0.02685, 0.694139]],
      counts: [5380, 1078, 272],
      course: LONGERON_CROSSING_DOCUMENT,
      posts: [[214.97, -0.16, 0.03], [85.172814, 4.708724, -197.296946]],
    },
  ];
  for (const { collider, counts, course, posts: feet } of was) {
    const { colliders, panels, posts } = open(() => getCourseClearingFence(course.enclosure, course.objects)!);
    expect([posts.indices.length / 3, panels.indices.length / 3, colliders.length]).toEqual(counts);
    const { center, halfExtents, right } = colliders[100]!;
    const now = [...[center, halfExtents, right].map(({ x, y, z }) => [x, y, z]), ...[0, 100].map((k) => posts.positions.slice(k * 60, k * 60 + 3))];
    [...collider, ...feet].forEach((place, k) => place.forEach((value, axis) => expect(now[k]![axis]).toBeCloseTo(value, 5)));
  }
});

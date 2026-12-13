// The orchard's apple tree, built leaf by leaf for its bake
// (bake-apple-tree.ts); the race draws only the baked cards.
import {
  createEmptyParkMeshes,
  dot,
  random,
  smooth,
  sub,
  tube,
} from "../src/game/course/course-park-geometry";
import {
  add,
  cross,
  normalize as unit,
  scale as mul,
} from "../src/game/course/course-tree-geometry";

type V = [number, number, number];

/**
 * An orchard apple tree (Malus domestica) on a half-standard stock, about
 * 3.7 m high and 4.9 m across: a short trunk forking at about 1 m into an
 * open vase of four or five scaffold limbs, each carrying side branches that
 * end in small rounded clusters of leaves, 7 to 9.5 cm long, with sky
 * between them; the crown's top is flattened, as pruned. Apples, 7 to 8.5 cm
 * across and red flushed on yellow-green, hang on the clusters' undersides.
 * The orchard draws it as cards baked from this (bake-apple-tree.ts):
 * `leaves` holds single leaves, wound to face their upper side, and coloured
 * per vertex with their shade in the crown; `solid` holds the apples.
 */
export function buildAppleTree(seed: number) {
  const p = { meshes: createEmptyParkMeshes() };
  const rng = random(seed);
  const { bark, leaves, solid } = p.meshes;
  // The crown's envelope: an ellipsoid, flattened on top.
  const envelope = { centre: 2.9, reach: 2.45, half: 1.75, top: 4.4 };
  const depth = ([x, y, z]: V) =>
    Math.hypot(Math.hypot(x, z) / envelope.reach, (y - envelope.centre) / envelope.half);
  const inside = (point: V, margin: number) =>
    depth(point) <= 1 - margin / envelope.reach && point[1] <= envelope.top - margin;
  const fork = 0.95 + 0.1 * rng();
  const girth = 0.11 + 0.02 * rng();
  const lean: V = [(rng() - 0.5) * 0.16, 0, (rng() - 0.5) * 0.16];
  const leader = (height: number): V => [lean[0] * height, height, lean[2] * height];
  tube(bark, [0, 0.12, 0.45, fork + 0.08].map(leader), (ring, angle) =>
    girth * [1.35, 1.08, 1, 0.95][ring]! * (1 + 0.07 * Math.cos(angle * 3 + seed)), 9);
  const clusters: Array<{ centre: V; radius: number }> = [];
  const limbs = rng() < 0.5 ? 4 : 5;
  const twist = rng() * Math.PI * 2;
  for (let limb = 0; limb < limbs; limb++) {
    const azimuth = twist + (limb / limbs) * Math.PI * 2 + (rng() - 0.5) * 0.5;
    const away: V = [Math.cos(azimuth), 0, Math.sin(azimuth)];
    const side: V = [-away[2], 0, away[0]];
    const start = leader(fork - 0.06 * (limb % 2));
    // Out and up at 40 to 54°, bending upward toward its end.
    const rise = (40 + 14 * rng()) * (Math.PI / 180);
    const length = 2.2 + 0.4 * rng();
    const along = (t: number): V =>
      add(start, add(mul(away, length * Math.cos(rise) * t), [0, length * Math.sin(rise) * t + 0.35 * t * t, 0]));
    const path = [0, 0.25, 0.5, 0.75, 1].map(along);
    tube(bark, path, (ring) => girth * [0.5, 0.38, 0.28, 0.19, 0.1][ring]!, 6);
    clusters.push({ centre: add(along(1), [0, 0.12, 0]), radius: 0.36 + 0.05 * rng() });
    // Side branches, alternating left and right, lower ones longer and more
    // level, each ending in a cluster and carrying one or two more; every
    // third turns in and up, filling the vase's centre.
    const branches = 6 + Math.floor(rng() * 3);
    for (let branch = 0; branch < branches; branch++) {
      const t = 0.2 + (0.76 * (branch + rng() * 0.6)) / branches;
      const from = along(t);
      const inward = branch % 3 === 2;
      const turn = (branch % 2 ? 1 : -1) * (inward ? 2.2 + 0.5 * rng() : 0.55 + 0.6 * rng());
      const out = unit(add(add(mul(away, Math.cos(turn)), mul(side, Math.sin(turn))),
        [0, inward ? 0.9 : 0.7 * t * rng(), 0]));
      let reach = (1.1 - 0.5 * t) * (0.8 + 0.4 * rng());
      const droop = (s: number, r: number): V => add(add(from, mul(out, r * s)), [0, -0.12 * r * s * s, 0]);
      for (let attempt = 0; attempt < 8 && !inside(droop(1, reach), 0.28); attempt++) reach *= 0.85;
      if (reach < 0.25) continue;
      tube(bark, [0, 0.5, 1].map((s) => droop(s, reach)), (ring) => [0.022, 0.014, 0.007][ring]!, 4);
      const radius = 0.34 + 0.1 * rng();
      clusters.push({ centre: droop(1, reach), radius });
      clusters.push({ centre: droop(0.45, reach), radius: radius * (0.75 + 0.15 * rng()) });
      clusters.push({ centre: add(droop(0.75, reach), [0, 0.12, 0]), radius: radius * 0.85 });
    }
  }
  // Leaves: many to a cluster, more toward its outside, facing out and up
  // with some scatter, tips drooping; those deep in the crown, and lower,
  // are shaded.
  const leaf = (base: V, normal: V, axis: V, length: number, colour: V) => {
    const width = length * (0.42 + 0.08 * rng());
    const across = unit(cross(normal, axis));
    const first = leaves.positions.length / 3;
    const outline: Array<[number, number]> = [[0, 0], [0.3, 0.5], [0.7, 0.35], [1, 0], [0.7, -0.35], [0.3, -0.5]];
    for (const [l, w] of outline) {
      leaves.positions.push(...add(add(base, mul(axis, l * length)), mul(across, w * width)));
      // Cupped a little: edges lean out.
      leaves.normals.push(...unit(add(normal, mul(across, w * 0.8))));
      leaves.uvs!.push(0, 0);
      leaves.colors!.push(...colour, 1);
    }
    // Wound counter-clockwise seen from the leaf's upper side.
    for (const [a, b, c] of [[0, 5, 1], [1, 5, 4], [1, 4, 2], [2, 4, 3]]) {
      leaves.indices.push(first + a!, first + b!, first + c!);
    }
  };
  const sphere = (): V => {
    const y = rng() * 2 - 1;
    const azimuth = rng() * Math.PI * 2;
    const flat = Math.sqrt(1 - y * y);
    return [Math.cos(azimuth) * flat, y, Math.sin(azimuth) * flat];
  };
  for (const cluster of clusters) {
    const count = Math.round(3800 * cluster.radius * cluster.radius);
    for (let k = 0; k < count; k++) {
      const out = sphere();
      const r = cluster.radius * (0.4 + 0.6 * Math.sqrt(rng()));
      const base = add(cluster.centre, [out[0] * r, out[1] * r * 0.8, out[2] * r]);
      const normal = unit(add(add(mul(out, 0.7), [0, 0.45, 0]), mul(sphere(), 0.65)));
      const lay = add(add(out, [0, -0.35, 0]), mul(sphere(), 0.9));
      const axis = unit(sub(lay, mul(normal, dot(lay, normal))));
      const vary = 0.8 + 0.4 * rng();
      const warm = (rng() - 0.5) * 0.5 + (rng() < 0.05 ? 0.5 : 0);
      const shade =
        vary *
        (0.5 + 0.5 * smooth(0.25, 1, r / cluster.radius)) *
        (0.55 + 0.45 * smooth(0.35, 1, depth(base))) *
        (0.82 + 0.18 * smooth(-1, 0.7, (base[1] - envelope.centre) / envelope.half));
      leaf(base, normal, axis, 0.07 + 0.025 * rng(),
        [0.055 * (1 + warm) * shade, 0.095 * (1 + 0.3 * warm) * shade, 0.022 * (1 - 0.5 * warm) * shade]);
    }
  }
  // Apples, hanging on the outer clusters' undersides, the sunward side of
  // each flushed redder.
  const apple = (at: V, radius: number, flush: number) => {
    const rings = 6;
    const sides = 9;
    const first = solid.positions.length / 3;
    for (let ring = 0; ring <= rings; ring++) {
      const polar = (ring / rings) * Math.PI;
      for (let s = 0; s <= sides; s++) {
        const azimuth = (s / sides) * Math.PI * 2;
        const normal: V = [Math.sin(polar) * Math.cos(azimuth), Math.cos(polar), Math.sin(polar) * Math.sin(azimuth)];
        const red = Math.min(1, Math.max(0, flush + 0.35 * normal[1] + 0.25 * normal[0]));
        solid.positions.push(...add(at, mul(normal, radius)));
        solid.normals.push(...normal);
        solid.uvs!.push(0, 0);
        solid.colors!.push(0.3 + 0.02 * red, 0.34 * (1 - red) + 0.025, 0.045 * (1 - red) + 0.015, 1);
      }
    }
    for (let ring = 0; ring < rings; ring++) {
      for (let s = 0; s < sides; s++) {
        const a = first + ring * (sides + 1) + s;
        const b = a + sides + 1;
        solid.indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  };
  for (const cluster of clusters) {
    if (depth(cluster.centre) < 0.55) continue;
    const count = Math.floor(rng() * 3.2);
    for (let k = 0; k < count; k++) {
      const out = sphere();
      out[1] = -Math.abs(out[1]) * 0.8 + 0.15;
      const at = add(cluster.centre, mul(unit(out), cluster.radius * (0.8 + 0.15 * rng())));
      apple(at, 0.035 + 0.007 * rng(), rng() ** 0.6);
    }
  }
  return p;
}

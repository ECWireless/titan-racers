// Park furniture and planting, in metres, Y up, each centred over its
// footprint and inside its box (COURSE_PARK_SIZES). A bench's front is +Z.
// Trees and shrubs carry boughs: 2 m cards from leaf-boughs-colour.jpg, each
// a branch of the nursery trees' leaf sprays, drawn smaller for smaller
// leaves. Everything here is plain geometry; course-park.ts draws and
// collides it.
import {
  createCourseBevelGeometry,
  createCourseMeshBuilder,
} from "./course-bevel";
import { COURSE_PARK_SIZES } from "./course-document";
import {
  add,
  cross,
  dot,
  normalize as unit,
  random,
  scale as mul,
  sub,
} from "./course-math";
import { addLeafCard, type TreeMeshData } from "./course-tree-geometry";

type V = [number, number, number];
type ParkCollider = { center: V; halfExtents: V };
/**
 * A piece's geometry by finish: sawn timber (UVs in metres along the
 * grain), coated solids coloured per vertex, bark, boughs and leaf sprays
 * (cards, tinted per vertex), and the course's kerb concrete and mulch.
 */
export const PARK_FINISHES = [
  "timber",
  "solid",
  "bark",
  "boughs",
  "leaves",
  "kerb",
  "mulch",
] as const;
export type ParkGeometry = {
  meshes: Record<(typeof PARK_FINISHES)[number], TreeMeshData>;
  colliders: ParkCollider[];
};

const emptyMesh = (): TreeMeshData => ({
  positions: [],
  normals: [],
  indices: [],
  uvs: [],
  colors: [],
});
export function createEmptyParkMeshes() {
  return Object.fromEntries(
    PARK_FINISHES.map((finish) => [finish, emptyMesh()]),
  ) as ParkGeometry["meshes"];
}
const piece = (): ParkGeometry => ({
  meshes: createEmptyParkMeshes(),
  colliders: [],
});

/** How many lobes of a climbing rose, or clusters of its blooms, grow between pauses. */
const ROSE_LOBES_A_STEP = 12;

const ONE = { x: 1, y: 1, z: 1 };
export const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// Linear albedo of the coated solids.
const STEEL: V = [0.055, 0.065, 0.07];
const WHITE: V = [1, 1, 1];

function append(target: TreeMeshData, source: TreeMeshData, color = WHITE) {
  const first = target.positions.length / 3;
  for (const value of source.positions) target.positions.push(value);
  for (const value of source.normals) target.normals.push(value);
  for (const index of source.indices) target.indices.push(index + first);
  for (let i = 0; i < source.positions.length / 3; i++) {
    target.uvs!.push(source.uvs?.[i * 2] ?? 0, source.uvs?.[i * 2 + 1] ?? 0);
    target.colors!.push(...color, 1);
  }
}

// Six plain faces, fitted to a unit box as the bevelled one is.
function createPlainBox(size: V) {
  const builder = createCourseMeshBuilder({ x: size[0], y: size[1], z: size[2] });
  for (let axis = 0; axis < 3; axis++) {
    const a = (axis + 1) % 3;
    const b = (axis + 2) % 3;
    for (const sign of [-1, 1]) {
      const normal: V = [0, 0, 0];
      normal[axis] = sign;
      const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([s, t]) => {
        const corner: V = [0, 0, 0];
        corner[axis] = (sign * size[axis]!) / 2;
        corner[a] = (s! * size[a]!) / 2;
        corner[b] = (t! * size[b]!) / 2;
        return corner;
      });
      builder.polygon(corners, normal);
    }
  }
  return builder.geometry;
}

// A board, casting, or steel section: a box, chamfered where it is cut or
// cast so, leaning back by `tilt`. Its UVs are metres, u along its length.
function box(
  mesh: TreeMeshData,
  center: V,
  size: V,
  color = WHITE,
  bevel = 0,
  tilt = 0,
) {
  const scale = { x: size[0], y: size[1], z: size[2] };
  const data = bevel
    ? createCourseBevelGeometry("box", scale, bevel)
    : createPlainBox(size);
  const turn = ([x, y, z]: V): V => [
    x,
    y * Math.cos(tilt) - z * Math.sin(tilt),
    y * Math.sin(tilt) + z * Math.cos(tilt),
  ];
  const longest = [0, 1, 2].sort((a, b) => size[b]! - size[a]!);
  for (let i = 0; i < data.positions.length; i += 3) {
    const local = data.positions.slice(i, i + 3).map((v, k) => v * size[k]!);
    const normal = unit(
      data.normals.slice(i, i + 3).map((v, k) => v / size[k]!) as V,
    );
    data.positions.splice(i, 3, ...add(center, turn(local as V)));
    data.normals.splice(i, 3, ...turn(normal));
    // Grain follows the board's length, or its end's longer side.
    const face = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
    const along = longest.find((axis) => axis !== face)!;
    const across = 3 - face - along;
    data.uvs[(i / 3) * 2] = local[along]! + center[along]!;
    data.uvs[(i / 3) * 2 + 1] = local[across]! + center[across]!;
  }
  append(mesh, data, color);
}

function collider(result: ParkGeometry, center: V, size: V) {
  result.colliders.push({ center, halfExtents: mul(size, 0.5) });
}

// Round wood through `path`, `radius(ring, angle)` metres thick, smooth
// around and closed at its far end; its near end stands in the ground or
// inside the wood it grows from.
export function tube(
  mesh: TreeMeshData,
  path: V[],
  radius: (ring: number, angle: number) => number,
  sides: number,
  color = WHITE,
) {
  const builder = createCourseMeshBuilder(ONE);
  let u: V | undefined;
  const rings = path.map((point, index) => {
    const tangent = unit(
      sub(
        path[Math.min(index + 1, path.length - 1)]!,
        path[Math.max(index - 1, 0)]!,
      ),
    );
    // Each ring's frame follows from the last, so the wood never twists.
    u = unit(
      u
        ? sub(u, mul(tangent, dot(u, tangent)))
        : cross(tangent, Math.abs(tangent[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]),
    );
    const v = cross(tangent, u);
    return Array.from({ length: sides }, (_, side) => {
      const angle = (side / sides) * Math.PI * 2;
      const out = add(mul(u!, Math.cos(angle)), mul(v, Math.sin(angle)));
      return { at: add(point, mul(out, radius(index, angle))), out };
    });
  });
  for (let ring = 0; ring + 1 < rings.length; ring++) {
    for (let side = 0; side < sides; side++) {
      const corners = [
        rings[ring]![side]!,
        rings[ring]![(side + 1) % sides]!,
        rings[ring + 1]![(side + 1) % sides]!,
        rings[ring + 1]![side]!,
      ];
      builder.polygon(
        corners.map((corner) => corner.at),
        corners.map((corner) => corner.out),
      );
    }
  }
  const last = path.length - 1;
  builder.polygon(
    rings[last]!.map((corner) => corner.at),
    unit(sub(path[last]!, path[last - 1]!)),
  );
  append(mesh, builder.geometry, color);
}

/**
 * A 1.8 m park bench: five hardwood seat slats and three raked back boards
 * on welded steel end frames with arm rails, standing on anchor shoes. A
 * kart fits under its seat, between its legs.
 */
export function buildParkBench(): ParkGeometry {
  const p = piece();
  const { timber, solid } = p.meshes;
  for (let i = 0; i < 5; i++) {
    box(timber, [0, 0.434, -0.14 + i * 0.096], [1.8, 0.032, 0.085], WHITE, 0.004);
  }
  for (let i = 0; i < 3; i++) {
    const at: V = [0, 0.565 + i * 0.12, -0.245 - i * 0.025];
    box(timber, at, [1.8, 0.105, 0.032], WHITE, 0.004, -0.205);
  }
  for (const x of [-0.65, 0.65]) {
    for (const z of [-0.23, 0.23]) {
      box(solid, [x, 0.012, z], [0.16, 0.024, 0.12], STEEL);
      box(solid, [x, 0.222, z], [0.055, 0.42, 0.045], STEEL);
      // A leg collides as wide as its anchor shoe.
      collider(p, [x, 0.214, z], [0.16, 0.428, 0.12]);
    }
    box(solid, [x, 0.397, 0.015], [0.055, 0.038, 0.55], STEEL);
    // The back's upright rises from the rail; the arm runs back to it.
    box(solid, [x, 0.63, -0.261], [0.045, 0.44, 0.032], STEEL, 0, -0.205);
    box(solid, [x, 0.55, 0.17], [0.035, 0.24, 0.035], STEEL);
    box(solid, [x, 0.67, -0.035], [0.06, 0.035, 0.46], STEEL, 0.006);
    collider(p, [x, 0.55, -0.035], [0.1, 0.275, 0.46]);
  }
  collider(p, [0, 0.435, 0.01], [1.8, 0.1, 0.56]);
  // The back's boards, from the seat up.
  collider(p, [0, 0.67, -0.27], [1.8, 0.38, 0.11]);
  return p;
}

/**
 * A square 120 litre litter bin: vertical hardwood slats around a steel
 * liner under a folded steel rim, on a concrete plinth.
 */
export function buildParkBin(): ParkGeometry {
  const p = piece();
  const { timber, solid, kerb } = p.meshes;
  box(kerb, [0, 0.04, 0], [0.56, 0.08, 0.56], WHITE, 0.01);
  for (const sign of [-1, 1]) {
    box(solid, [sign * 0.221, 0.46, 0], [0.008, 0.76, 0.45], STEEL);
    box(solid, [0, 0.46, sign * 0.221], [0.434, 0.76, 0.008], STEEL);
    for (let i = 0; i < 5; i++) {
      const a = (i - 2) * 0.098;
      box(timber, [a, 0.46, sign * 0.249], [0.084, 0.72, 0.025]);
      box(timber, [sign * 0.249, 0.46, a], [0.025, 0.72, 0.084]);
    }
    box(solid, [0, 0.875, sign * 0.225], [0.54, 0.09, 0.09], STEEL, 0.005);
    box(solid, [sign * 0.225, 0.875, 0], [0.09, 0.09, 0.36], STEEL, 0.005);
  }
  collider(p, [0, 0.46, 0], [0.56, 0.92, 0.56]);
  return p;
}

type Crown = {
  centre: V;
  radii: V;
  /** The crown's envelope: how far from its axis, and how low and high. */
  reach: number;
  low: number;
  high: number;
  /** Leaf colour, multiplying the scanned leaves'. */
  tint: V;
};

// A lobe of foliage: the boughs a branch end carries, `count` of them
// around `centre`. Some lie over the lobe like shingles and some reach out
// of it, breaking its outline; those deep in the crown are shaded by the rest.
function addLobe(
  mesh: TreeMeshData,
  crown: Crown,
  centre: V,
  radius: number,
  count: number,
  size: number,
  rng: () => number,
) {
  for (let index = 0; index < count; index++) {
    const y = rng() * 2 - 1;
    const azimuth = rng() * Math.PI * 2;
    const flat = Math.sqrt(1 - y * y);
    const out: V = [Math.cos(azimuth) * flat, y, Math.sin(azimuth) * flat];
    const at = add(centre, mul(out, radius * (0.4 + 0.6 * Math.cbrt(rng()))));
    let card = size * (0.85 + 0.3 * rng());
    const turn = rng() * Math.PI * 2;
    const spin = unit(
      cross(out, [Math.cos(turn), 0.3 * Math.sin(turn * 3), Math.sin(turn)]),
    );
    let up: V;
    let across: V;
    let foot: V;
    if (rng() < 0.45) {
      // Reaching out of the lobe, its end weighed down a little.
      up = unit(add(out, [0, -0.2, 0]));
      across = unit(cross(up, spin));
      foot = sub(at, mul(up, card * 0.6));
    } else {
      // Lying over the lobe, a little inside its surface.
      up = unit(add(cross(spin, out), mul(out, 0.3)));
      across = unit(cross(up, out));
      foot = sub(sub(at, mul(sub(at, centre), 0.2)), mul(up, card * 0.5));
    }
    // Keep the whole card inside the piece's envelope: move it by its
    // corner furthest out, and make it smaller if it still does not fit.
    for (let attempt = 0; attempt < 24; attempt++) {
      let worst = 1e-4;
      let shift: V | undefined;
      for (const end of [0, 1]) {
        for (const side of [-1, 1]) {
          const corner = add(
            add(foot, mul(up, card * end)),
            mul(across, (side * card) / 2),
          );
          const from = Math.hypot(corner[0], corner[2]);
          const over = from - crown.reach;
          if (over > worst) {
            worst = over;
            shift = [(-corner[0] * over) / from, 0, (-corner[2] * over) / from];
          }
          for (const beyond of [crown.low - corner[1], corner[1] - crown.high]) {
            if (beyond <= worst) continue;
            worst = beyond;
            shift = [0, corner[1] > crown.high ? -beyond : beyond, 0];
          }
        }
      }
      if (!shift) break;
      foot = add(foot, shift);
      if (attempt % 6 === 5) card *= 0.85;
    }
    const vary = 0.88 + 0.24 * rng();
    const hue: V = [0.94 + 0.12 * rng(), 1, 0.9 + 0.2 * rng()];
    addLeafCard(mesh, foot, up, across, card, Math.floor(rng() * 4), (corner) => {
      // Written out value by value: a park has tens of thousands of corners.
      const inCrown: V = [
        (corner[0] - crown.centre[0]) / crown.radii[0],
        (corner[1] - crown.centre[1]) / crown.radii[1],
        (corner[2] - crown.centre[2]) / crown.radii[2],
      ];
      const fromLobe: V = [corner[0] - centre[0], corner[1] - centre[1], corner[2] - centre[2]];
      const normal = unit(
        add(
          add(mul(unit(inCrown), 0.55), mul(unit(fromLobe), 0.45)),
          [0, 0.15, 0],
        ),
      );
      // Light reaches the outside of the crown, and its top most.
      const shade =
        (0.34 + 0.66 * smooth(0.35, 1, Math.hypot(inCrown[0], inCrown[1], inCrown[2]))) *
        (0.82 + 0.18 * smooth(-1, 0.6, inCrown[1])) *
        (0.78 + 0.22 * smooth(0.3, 1, Math.hypot(fromLobe[0], fromLobe[1], fromLobe[2]) / radius)) *
        vary;
      return {
        normal,
        occlusion: [crown.tint[0] * hue[0] * shade, crown.tint[1] * hue[1] * shade, crown.tint[2] * hue[2] * shade],
      };
    });
  }
}

/** How many of a near beech's leaf cards a far one has (buildParkShadeTree). */
const FAR_LEAF_SHARE = 0.3;

/**
 * A European beech (Fagus sylvatica) grown in the open, 10.5 m high: a
 * short, smooth grey trunk on spreading root buttresses, forking at about
 * 3 m into rising limbs that carry a broad dome down to 3 m above the lawn.
 *
 * `far`: the same tree drawn for afar (the river road's, beyond
 * RIVER_ROAD_BEECH_NEAR in course-back-road-scene.ts), its limbs and lobes where the near one has them,
 * but its trunk and limbs with fewer sides, no twigs, and FAR_LEAF_SHARE of
 * the leaf cards, each larger, so its crown covers as much.
 */
export function buildParkShadeTree(seed: number, far = false): ParkGeometry {
  const growing = growParkShadeTree(seed, far);
  for (;;) {
    const step = growing.next();
    if (step.done) return step.value;
  }
}

/** How many of a beech's lobes of leaf cards are grown in one step of growParkShadeTree. */
const SHADE_TREE_LOBES_A_STEP = 4;

/**
 * buildParkShadeTree in steps, the same tree: it stops after its trunk,
 * its limbs, its twigs, and every SHADE_TREE_LOBES_A_STEP lobes of its crown, so a race growing
 * one beside its road (course-back-road-scene.ts) spends a few
 * milliseconds a frame on it, not ten at once.
 */
export function* growParkShadeTree(seed: number, far = false): Generator<void, ParkGeometry> {
  const p = piece();
  // The near tree's wood, counted aside for a far one's leaf cards.
  const nearWood = far ? piece().meshes.bark : null;
  const rng = random(seed);
  const { bark, boughs } = p.meshes;
  const crown: Crown = {
    centre: [0, 6.75, 0],
    radii: [3.75, 3.6, 3.75],
    reach: 3.86,
    low: 2.9,
    high: 10.46,
    tint: [0.78, 0.9, 0.7],
  };
  const girth = 0.22 + 0.04 * rng();
  const lean: V = [(rng() - 0.5) * 0.5, 0, (rng() - 0.5) * 0.5];
  // The trunk stands straight out of the lawn, then leans as it rises.
  const leader = (height: number): V => [
    lean[0] * (Math.max(0, height - 0.3) / 8) ** 2,
    height,
    lean[2] * (Math.max(0, height - 0.3) / 8) ** 2,
  ];
  const heights = [0, 0.3, 1.5, 3, 5.2, 7.6];
  const radii = [1.35, 1.05, 0.95, 0.85, 0.5, 0.15];
  const flare = [0.22, 0.08];
  const trunkRadius = (ring: number, angle: number) =>
    girth *
    radii[ring]! *
    // Five buttresses stand out at the lawn and die away up the trunk.
    (1 + (flare[ring] ?? 0) * Math.cos(angle * 5));
  tube(bark, heights.map(leader), trunkRadius, far ? 6 : 10);
  if (nearWood) tube(nearWood, heights.map(leader), trunkRadius, 10);
  yield;

  // Where a branch can grow from, and each lobe of foliage it ends in.
  const nodes: V[] = [leader(3), leader(5.2), leader(7.6)];
  const lobes: Array<{ centre: V; radius: number }> = [];
  // A beech's dome is broadest below its middle and narrows to its top.
  const place = (azimuth: number, height: number, spread: number): V => {
    const flat =
      Math.sqrt(Math.max(0, 1 - ((height + 0.35) / 1.35) ** 2)) * spread;
    return [
      Math.cos(azimuth) * flat * crown.radii[0] * 0.72,
      crown.centre[1] + height * crown.radii[1] * 0.72,
      Math.sin(azimuth) * flat * crown.radii[2] * 0.72,
    ];
  };
  const twist = rng() * Math.PI * 2;
  const limbs = 6;
  for (let limb = 0; limb < limbs; limb++) {
    const azimuth = twist + limb * 2.39996 + (rng() - 0.5) * 0.4;
    const start = leader(2.75 + limb * 0.36);
    const end = place(azimuth, -0.4 + 0.18 * (limb % 3), 0.9 + 0.1 * rng());
    const elbow = add(add(start, mul(sub(end, start), 0.45)), [0, 0.45, 0]);
    const limbRadius = (ring: number) => [girth * 0.42, girth * 0.27, 0.035][ring]!;
    tube(bark, [start, elbow, end], limbRadius, far ? 4 : 6);
    if (nearWood) tube(nearWood, [start, elbow, end], limbRadius, 6);
    nodes.push(elbow, end);
    lobes.push({ centre: end, radius: 1.05 + 0.2 * rng() });
  }
  yield;
  const rest: Array<[number, number, number, number]> = [];
  // The skirt hanging below the limbs, the shoulders above them, the top,
  // and the shaded middle.
  for (let i = 0; i < 6; i++) rest.push([i * 1.0472 + 0.5, -0.86, 0.97, 1]);
  for (let i = 0; i < 6; i++) rest.push([i * 1.0472 + 0.1, 0.3, 0.95, 1.05]);
  for (let i = 0; i < 3; i++) rest.push([i * 2.0944 + 1.1, 0.68, 0.9, 0.95]);
  rest.push([0, 0.97, 0, 0.9], [0.7, -0.2, 0.25, 1.1], [3.8, 0.15, 0.3, 1.1]);
  for (const [azimuth, level, spread, size] of rest) {
    const centre = place(
      twist + azimuth + (rng() - 0.5) * 0.6,
      level + (rng() - 0.5) * 0.14,
      spread * (0.88 + 0.2 * rng()),
    );
    const radius = size * (0.9 + 0.25 * rng());
    // Each grows from the nearest wood that is not above it.
    const from = nodes
      .filter((node) => node[1] < centre[1] + 0.6)
      .reduce((best, node) =>
        Math.hypot(...sub(node, centre)) < Math.hypot(...sub(best, centre))
          ? node
          : best,
      );
    const length = Math.hypot(...sub(centre, from));
    const twigRadius = (ring: number) => (ring ? 0.02 : 0.03 + 0.022 * length);
    tube(nearWood ?? bark, [from, centre], twigRadius, 4);
    lobes.push({ centre, radius });
  }
  const wood = nearWood
    ? nearWood.indices.length / 3
    : Object.values(p.meshes).reduce(
        (sum, mesh) => sum + mesh.indices.length / 3,
        0,
      );
  const nearEach = Math.floor((1500 - wood) / 2 / lobes.length);
  const each = far
    ? Math.max(4, Math.round(nearEach * FAR_LEAF_SHARE))
    : nearEach;
  // Cards as large as cover the same crown between them.
  const size = 1.5 * Math.sqrt(nearEach / each);
  yield;
  for (const [k, lobe] of lobes.entries()) {
    addLobe(boughs, crown, lobe.centre, lobe.radius, each, size, rng);
    if (k % SHADE_TREE_LOBES_A_STEP === SHADE_TREE_LOBES_A_STEP - 1 && k < lobes.length - 1) yield;
  }
  p.colliders.push(getParkShadeTreeTrunk(seed));
  return p;
}

/**
 * The beech's solid (buildParkShadeTree), without growing the tree: a box
 * about its trunk, wide enough to take in most of the root flare at a
 * kart's height. Its girth is the tree's first draw from its seed.
 */
export function getParkShadeTreeTrunk(seed: number): ParkCollider {
  const girth = 0.22 + 0.04 * random(seed)();
  return { center: [0, 1.5, 0], halfExtents: mul([girth * 3, 3, girth * 3], 0.5) };
}

/**
 * A snowy mespilus (Amelanchier lamarckii), 4.8 m high: three or four
 * slender grey stems leaning apart from one root into a light, upright
 * crown of small, fresh green leaves.
 */
export function buildParkOrnamentalTree(seed: number): ParkGeometry {
  const p = piece();
  const rng = random(seed);
  const { bark, boughs } = p.meshes;
  const crown: Crown = {
    centre: [0, 3.15, 0],
    radii: [1.75, 1.6, 1.75],
    reach: 1.86,
    low: 1.15,
    high: 4.76,
    tint: [1, 1, 0.66],
  };
  const stems = 3 + Math.floor(rng() * 2);
  const twist = rng() * Math.PI * 2;
  for (let stem = 0; stem < stems; stem++) {
    const azimuth = twist + (stem / stems) * Math.PI * 2 + (rng() - 0.5) * 0.5;
    const away: V = [Math.cos(azimuth), 0, Math.sin(azimuth)];
    const girth = 0.03 + 0.012 * rng();
    // A stem leans out of the clump, then rises.
    const out = 0.55 + 0.15 * rng();
    const top = 2.1 + 0.3 * rng();
    const stemPath = [
      [0.06, 0],
      [0.06, 0.02],
      [0.55, 0.3],
      [0.88, 0.65],
      [1, 1],
    ].map(([along, up]): V => add(mul(away, out * along!), [0, top * up!, 0]));
    const fork = stemPath[4]!;
    tube(bark, stemPath, (ring) => girth * [1.4, 1.3, 1, 0.8, 0.6][ring]!, 5);
    // Each stem forks into the lobes above and beside it.
    for (let branch = 0; branch < 3; branch++) {
      const turn = azimuth + (branch - 1) * 0.9 + (rng() - 0.5) * 0.3;
      const reach = branch === 1 ? 0.55 : 1.05;
      const centre: V = [
        Math.cos(turn) * reach,
        branch === 1 ? 3.75 + 0.2 * rng() : 2.55 + 0.5 * rng(),
        Math.sin(turn) * reach,
      ];
      tube(bark, [fork, centre], (ring) => (ring ? 0.01 : girth * 0.5), 4);
      addLobe(boughs, crown, centre, 0.62, 13, 0.95, rng);
    }
  }
  // The stems stand within a quarter of a metre of each other at the lawn.
  collider(p, [0, 0.6, 0], [0.5, 1.2, 0.5]);
  return p;
}

/**
 * An orchard apple tree (Malus domestica) on a half-standard stock, 3.7 m
 * high and 3.7 m across: one short trunk forking at about 1 m into an open
 * vase of four or five scaffold limbs, each with a side branch or two, all
 * ending in rounded lobes of dark, dull green leaves, 7 to 9.5 cm long, with
 * sky between them; the crown's top is flattened, as pruned. About thirty
 * apples hang under the outer lobes, most of them red, some still green.
 * The village's far orchard is cards baked from a larger tree of the same
 * habit, built leaf by leaf (scripts/apple-tree-geometry.ts).
 */
export function buildParkAppleTree(seed: number): ParkGeometry {
  const p = piece();
  const rng = random(seed);
  const { bark, boughs, solid } = p.meshes;
  const crown: Crown = {
    centre: [0, 2.45, 0],
    radii: [1.8, 1.2, 1.8],
    reach: 1.86,
    low: 1.3,
    high: 3.62,
    tint: [0.6, 0.74, 0.5],
  };
  const fork = 0.95 + 0.2 * rng();
  // Its radius at knee height: 17 to 20 cm across.
  const girth = 0.085 + 0.015 * rng();
  const lean: V = [(rng() - 0.5) * 0.16, 0, (rng() - 0.5) * 0.16];
  // The trunk stands straight out of the grass, then leans as it rises.
  const leader = (height: number): V => [
    lean[0] * Math.max(0, height - 0.12),
    height,
    lean[2] * Math.max(0, height - 0.12),
  ];
  const flare = rng() * Math.PI * 2;
  tube(
    bark,
    [0, 0.12, 0.5, fork + 0.08].map(leader),
    (ring, angle) =>
      girth *
      [1.4, 1.12, 1, 0.92][ring]! *
      // Three low roots stand out at the grass.
      (1 + (ring < 2 ? 0.08 : 0.03) * Math.cos(angle * 3 + flare)),
    6,
  );

  const lobes: Array<{ centre: V; radius: number; outer: boolean }> = [];
  // Within the crown's envelope, `margin` metres in from its side and ends.
  const fits = ([x, y, z]: V, margin: number) =>
    Math.hypot(x, z) <= crown.reach - margin &&
    y >= crown.low + margin * 0.7 &&
    y <= crown.high - margin;
  const limbs = rng() < 0.5 ? 4 : 5;
  const twist = rng() * Math.PI * 2;
  const wood: V[] = [];
  /** Each limb's two lengths, with the radius at its thicker end. */
  const scaffolds: Array<[from: V, to: V, radius: number]> = [];
  for (let limb = 0; limb < limbs; limb++) {
    const azimuth = twist + (limb / limbs) * Math.PI * 2 + (rng() - 0.5) * 0.5;
    const away: V = [Math.cos(azimuth), 0, Math.sin(azimuth)];
    const side: V = [-away[2], 0, away[0]];
    const start = leader(fork - 0.05 * (limb % 2));
    // Out and up, steepening toward its end, as a pruned scaffold grows.
    const end: V = add(mul(away, 1.2 + 0.3 * rng()), [0, 2 + 0.6 * rng(), 0]);
    const elbow = add(add(mul(start, 0.5), mul(end, 0.5)), [0, -0.12, 0]);
    tube(bark, [start, elbow, end], (ring) => girth * [0.6, 0.42, 0.2][ring]!, 4);
    wood.push(elbow, end);
    scaffolds.push([start, elbow, girth * 0.6], [elbow, end, girth * 0.42]);
    lobes.push({ centre: add(end, [0, 0.14, 0]), radius: 0.5 + 0.1 * rng(), outer: true });
    // One or two side branches along it, the second to the other side.
    const branches = rng() < 0.55 ? 2 : 1;
    const hand = rng() < 0.5 ? 1 : -1;
    for (let branch = 0; branch < branches; branch++) {
      const t = 0.35 + 0.4 * rng();
      const from = t < 0.5
        ? add(start, mul(sub(elbow, start), t * 2))
        : add(elbow, mul(sub(end, elbow), t * 2 - 1));
      const turn = (branch ? -hand : hand) * (0.65 + 0.5 * rng());
      const out = unit(
        add(add(mul(away, Math.cos(turn)), mul(side, Math.sin(turn))), [0, 0.35 + 0.35 * rng(), 0]),
      );
      let reach = 0.6 + 0.3 * rng();
      for (let attempt = 0; attempt < 8 && !fits(add(from, mul(out, reach)), 0.42); attempt++) {
        reach *= 0.85;
      }
      if (reach < 0.3) continue;
      const tip = add(from, mul(out, reach));
      tube(bark, [from, tip], (ring) => (ring ? 0.008 : 0.024), 3);
      lobes.push({ centre: tip, radius: 0.42 + 0.12 * rng(), outer: true });
    }
  }
  // One or two lobes over the vase's open middle, each on a shoot from the
  // nearest limb.
  const middles = rng() < 0.5 ? 1 : 2;
  for (let middle = 0; middle < middles; middle++) {
    const turn = twist + middle * Math.PI + 0.6 + (rng() - 0.5) * 0.8;
    const out = 0.25 + 0.3 * rng();
    const centre: V = [Math.cos(turn) * out, 3 + 0.15 * rng(), Math.sin(turn) * out];
    const from = wood
      .filter((node) => node[1] < centre[1] - 0.3)
      .reduce((best, node) =>
        Math.hypot(...sub(node, centre)) < Math.hypot(...sub(best, centre)) ? node : best,
      );
    tube(bark, [from, centre], (ring) => (ring ? 0.008 : 0.022), 3);
    lobes.push({ centre, radius: 0.5 + 0.1 * rng(), outer: false });
  }

  const apples = 26 + Math.floor(rng() * 7);
  const woodTriangles = bark.indices.length / 3;
  const each = Math.floor((720 - woodTriangles - apples * 8) / 2 / lobes.length);
  // Leaves of 7 to 9.5 cm: the boughs at a little under three quarters.
  const cards = lobes.map((lobe) => {
    const first = boughs.positions.length / 3;
    addLobe(boughs, crown, lobe.centre, lobe.radius, each, 1.45, rng);
    return { first, last: boughs.positions.length / 3 };
  });

  // Apples hang just under the outer lobes' leaves: where a card's spray
  // is (its middle, not its bare corners), low on the lobe and on its outer
  // side, never deep inside it. Each lobe gives its likeliest places.
  const corner = (index: number): V => [
    boughs.positions[index * 3]!,
    boughs.positions[index * 3 + 1]!,
    boughs.positions[index * 3 + 2]!,
  ];
  const places: Array<{ at: V; lobe: number; score: number }> = [];
  lobes.forEach((lobe, index) => {
    if (!lobe.outer) return;
    const outward = unit([lobe.centre[0], 0, lobe.centre[2]]);
    for (let card = cards[index]!.first; card < cards[index]!.last; card += 4) {
      const [a, b, , d] = [0, 1, 2, 3].map((k) => corner(card + k));
      for (const [s, t] of [[0.5, 0.35], [0.3, 0.55], [0.7, 0.55], [0.5, 0.75]] as const) {
        const at = add(add(a!, mul(sub(b!, a!), s)), mul(sub(d!, a!), t));
        const from = sub(at, lobe.centre);
        const depth = Math.hypot(...from) / lobe.radius;
        if (at[1] < 1.4 || at[1] > 2.65 || depth < 0.6) continue;
        places.push({
          at,
          lobe: index,
          score: -from[1] / lobe.radius + 0.5 * dot(from, outward) / lobe.radius + 0.4 * rng(),
        });
      }
    }
  });
  places.sort((a, b) => b.score - a.score);
  const hung: V[] = [];
  const perLobe = new Map<number, number>();
  for (let round = 1; round <= 7 && hung.length < apples; round++) {
    for (const place of places) {
      if (hung.length >= apples) break;
      if ((perLobe.get(place.lobe) ?? 0) >= round) continue;
      const across = 0.07 + 0.015 * rng();
      const at = sub(place.at, [0, across * 0.6 + 0.01, 0]);
      if (Math.hypot(at[0], at[2]) + across * 0.6 > crown.reach) continue;
      if (hung.some((other) => Math.hypot(...sub(other, at)) < 0.12)) continue;
      // Clear of the limbs: an apple hangs from a spur, never in the wood.
      const inWood = scaffolds.some(([from, to, radius]) => {
        const along = sub(to, from);
        const t = Math.min(1, Math.max(0, dot(sub(at, from), along) / dot(along, along)));
        return Math.hypot(...sub(at, add(from, mul(along, t)))) < radius + across * 0.6 + 0.01;
      });
      if (inWood) continue;
      hung.push(at);
      perLobe.set(place.lobe, (perLobe.get(place.lobe) ?? 0) + 1);
      // Three in four have colored; the rest are still green.
      const flush = rng() < 0.75 ? 0.85 + 0.15 * rng() : 0.25 * rng();
      addApple(solid, at, across, flush, rng() * Math.PI);
    }
  }
  // Only the trunk collides; the limbs start above a kart.
  collider(p, [0, 0.6, 0], [0.3, 1.2, 0.3]);
  return p;
}

// An apple `across` metres wide and a little squat: an octahedron hung with
// a face up and a face down, so that its outline from the side is six-sided
// and never a diamond, with smooth normals. Red flushed over yellow-green as
// `flush` says, redder on top and on its side facing out of the crown.
const APPLE_GREEN: V = [0.4, 0.42, 0.09];
const APPLE_RED: V = [0.45, 0.03, 0.03];
function addApple(mesh: TreeMeshData, at: V, across: number, flush: number, spin: number) {
  // Its corners stand a little proud so its outline averages its width.
  const half = (across / 2) * 1.12;
  const outward = unit([at[0], 0, at[2]]);
  // Three corners above and three below, each lower one between two upper.
  const directions = Array.from({ length: 6 }, (_, k): V => {
    const angle = spin + (k * Math.PI) / 3;
    return [Math.cos(angle), k % 2 ? -0.75 : 0.75, Math.sin(angle)];
  });
  const first = mesh.positions.length / 3;
  for (const direction of directions) {
    const normal = unit(direction);
    mesh.positions.push(...add(at, mul(direction, half)));
    mesh.normals.push(...normal);
    mesh.uvs!.push(0, 0);
    const red =
      Math.min(1, Math.max(0, flush + 0.25 * normal[1] + 0.15 * dot(normal, outward))) ** 0.5;
    mesh.colors!.push(
      ...APPLE_GREEN.map((green, axis) => green + (APPLE_RED[axis]! - green) * red),
      1,
    );
  }
  // Its top and bottom faces, and the six round its middle, each wound to
  // face out.
  const faces = [
    [0, 2, 4],
    [1, 3, 5],
    ...[0, 1, 2, 3, 4, 5].map((k) => [k, (k + 1) % 6, (k + 2) % 6]),
  ];
  for (const [a, b, c] of faces) {
    const [pa, pb, pc] = [a!, b!, c!].map((k) => directions[k]!);
    const facing = dot(cross(sub(pb!, pa!), sub(pc!, pa!)), add(add(pa!, pb!), pc!));
    mesh.indices.push(first + a!, first + (facing > 0 ? b! : c!), first + (facing > 0 ? c! : b!));
  }
}

/**
 * The climbing roses trained over a rose pergola (the `rose-pergola`
 * model: oak posts at x -2, 0, and 2 and z -0.7 and 0.7, 2.2 m high, cross
 * beams over them, and a rail along each side at 2.3 to 2.4 m), in leaf
 * and in bloom, standing on the pergola's base: four of the six posts each
 * carry a rose, its two old stems wound up the post. Below about 1.5 m a
 * rose has only a sprig here and there, the oak and its stems showing; from
 * there up it is full. Along the rails it grows unevenly, 0.15 to 0.5 m
 * deep, the bare rail showing in two or three places and the beams' ends
 * clear; a few long shoots arch free above it; over each long side it hangs
 * in separate swags between the posts, down to about 1.6 m, with gaps
 * between them. Seen from across a yard it is a frame with a rose grown over
 * it, never a box. Its leaves stop 0.55 m above the ground, clear of the
 * path under it. Its blooms, pink on two roses and cream on the other two,
 * open in clusters where a kart sees them: across the top and on its outer
 * upper growth, and 0.8 to 1.8 m up on the swags and posts, turned to
 * `toSun` (the sun's direction, in the piece's frame). It pauses every
 * millisecond or two, for a race that builds it with no loading screen.
 */
export function* growParkRoseClimber(seed: number, toSun: V): Generator<void, ParkGeometry> {
  const p = piece();
  const rng = random(seed);
  const { bark, boughs, solid } = p.meshes;
  // The roof's growth shaded as one low, flat crown along the frame, its
  // top lit and its underside in its own shade, the same green as the
  // yard's privet in the same light.
  const crown: Crown = {
    centre: [0, 2.35, 0],
    radii: [2.5, 0.5, 1.0],
    reach: 2.55,
    low: 0.55,
    high: 3.2,
    tint: [0.56, 0.75, 0.44],
  };
  // The swags lit as a band round the frame, outward and up.
  const swagCrown: Crown = { ...crown, centre: [0, 0.3, 0], radii: [2.4, 1.5, 0.75] };
  // The climbed posts and their roses' colours (as the model plants them).
  const roses: Array<{ post: V; pink: boolean }> = [
    { post: [-2, 0, 0.7], pink: true },
    { post: [0, 0, 0.7], pink: false },
    { post: [-2, 0, -0.7], pink: false },
    { post: [2, 0, -0.7], pink: true },
  ];
  type Lobe = { centre: V; radius: number; size: number; count: number; crown: Crown; post?: V; low?: boolean; top?: boolean };
  const lobes: Lobe[] = [];
  const canes: Lobe[] = [];
  for (const { post } of roses) {
    // A post's leaves are lit as a column round it.
    const postCrown: Crown = { ...crown, centre: [post[0], 0.2, post[2]], radii: [0.25, 1.5, 0.25] };
    // Two old stems wound up the post's outside, tied in, to the rail.
    for (let stem = 0; stem < 2; stem++) {
      const start = rng() * Math.PI * 2;
      const turns = 0.8 + 0.5 * rng();
      const path: V[] = Array.from({ length: 9 }, (_, k) => {
        const t = k / 8;
        const angle = start + t * turns * Math.PI * 2 + stem * Math.PI;
        const out = 0.085 + 0.01 * Math.sin(t * 9 + stem);
        return [post[0] + Math.cos(angle) * out, t * 2.36, post[2] + Math.sin(angle) * out];
      });
      tube(bark, path, (ring) => 0.013 - 0.0008 * ring, 3);
    }
    // Low down, a sprig here and there off the stems.
    for (let y = 0.7 + 0.1 * rng(); y < 1.45; y += 0.2 + 0.1 * rng()) {
      if (rng() < 0.35) continue;
      const turn = rng() * Math.PI * 2;
      const away = 0.1 + 0.03 * rng();
      lobes.push({
        centre: [post[0] + Math.cos(turn) * away, y, post[2] + Math.sin(turn) * away],
        radius: 0.06 + 0.03 * rng(),
        size: 0.36,
        count: 3 + Math.floor(rng() * 3),
        crown: postCrown,
        post,
        low: true,
      });
    }
    // Blooming off the bare stems too, where no leaves are.
    for (let y = 0.85 + 0.1 * rng(); y < 1.5; y += 0.16 + 0.08 * rng()) {
      const turn = rng() * Math.PI * 2;
      canes.push({
        centre: [post[0] + Math.cos(turn) * 0.1, y, post[2] + Math.sin(turn) * 0.1],
        radius: 0.02,
        size: 0.15,
        count: 0,
        crown: postCrown,
        post,
        low: true,
      });
    }
    // From about 1.5 m, full all round, fuller toward the rail.
    for (let y = 1.45 + 0.08 * rng(); y < 2.2; y += 0.15 + 0.05 * rng()) {
      const up = smooth(1.4, 2.2, y);
      for (let k = 0; k < 2; k++) {
        if (rng() < 0.2) continue;
        const turn = rng() * Math.PI * 2;
        const away = 0.12 + 0.05 * rng();
        lobes.push({
          centre: [post[0] + Math.cos(turn) * away, y, post[2] + Math.sin(turn) * away],
          radius: 0.15 + 0.08 * up,
          size: 0.55,
          count: Math.round(12 + 8 * up),
          crown: postCrown,
          post,
          low: true,
        });
      }
    }
  }
  // Along each rail, unevenly: 0.15 to 0.5 m of growth, and bare rail in
  // two or three stretches where the rose has not reached or was cut back.
  const bare: Array<{ z: number; from: number; to: number }> = [];
  for (const [z, stretches] of [[0.7, 2], [-0.7, 1]] as const) {
    for (let k = 0; k < stretches; k++) {
      const middle = -1.9 + ((k + 0.25 + 0.5 * rng()) / stretches) * 3.8;
      const wide = 0.35 + 0.2 * rng();
      bare.push({ z, from: middle - wide / 2, to: middle + wide / 2 });
    }
  }
  const depth = (x: number, z: number) =>
    0.15 + 0.35 * (0.5 + 0.5 * Math.sin(x * 2.1 + z * 3.7 + seed * 0.001) * Math.sin(x * 0.7 - z * 2 + 1.3));
  for (const z of [-0.7, 0.7]) {
    const out = Math.sign(z);
    for (let x = -2.3; x <= 2.3; x += 0.2) {
      const at = x + (rng() - 0.5) * 0.1;
      if (bare.some((stretch) => stretch.z === z && at > stretch.from - 0.12 && at < stretch.to + 0.12)) continue;
      const deep = depth(at, z) * (0.8 + 0.4 * rng());
      const radius = Math.max(0.1, 0.5 * deep);
      lobes.push({
        centre: [at, 2.38 + 0.6 * radius, z + out * (rng() - 0.5) * 0.1],
        radius,
        size: 0.6,
        count: Math.round(8 + 40 * radius),
        crown,
        top: true,
      });
    }
  }
  // Out over the beams, thinly, toward the middle, their ends left clear.
  for (const x of [-2, 0, 2]) {
    for (let z = -0.42; z <= 0.42; z += 0.28) {
      if (rng() < 0.5) continue;
      lobes.push({
        centre: [x + (rng() - 0.5) * 0.12, 2.42 + 0.06 * rng(), z + (rng() - 0.5) * 0.1],
        radius: 0.15 + 0.08 * rng(),
        size: 0.6,
        count: 12,
        crown,
        top: true,
      });
    }
  }
  // A few long shoots arching free above it, leafy toward their ends.
  for (let shoot = 0; shoot < 5; shoot++) {
    const z = rng() < 0.5 ? -0.7 : 0.7;
    const out = Math.sign(z);
    const from = -2 + 4 * rng();
    const lean = (rng() < 0.5 ? -1 : 1) * (0.3 + 0.4 * rng());
    const rise = 0.35 + 0.25 * rng();
    const reach = 0.35 + 0.3 * rng();
    // Up out of the growth, then over and down, its end weighed down.
    const path: V[] = Array.from({ length: 7 }, (_, k) => {
      const t = k / 6;
      return [from + lean * t, 2.42 + rise * Math.sin(Math.PI * 0.9 * t), z + out * reach * t];
    });
    tube(bark, path, (ring) => 0.007 - 0.0006 * ring, 3);
    for (const k of [3, 4, 5, 6]) {
      lobes.push({ centre: path[k]!, radius: 0.05 + 0.02 * rng(), size: 0.34, count: 3, crown, top: true });
    }
  }
  // Over each long side, a swag to a bay, hanging between the posts and
  // clear of them, separate, the deepest down to about 1.6 m: a thin cane
  // strung with leaves.
  for (const z of [-0.7, 0.7]) {
    const out = Math.sign(z);
    for (const from of [-2, 0]) {
      const deep = 0.4 + 0.32 * rng();
      const start = from + 0.22 + 0.2 * rng();
      const end = from + 2 - 0.22 - 0.2 * rng();
      const off = 0.12 + 0.04 * rng();
      const path: V[] = Array.from({ length: 9 }, (_, k) => {
        const t = k / 8;
        const sag = deep * Math.pow(Math.sin(Math.PI * t), 1.2);
        return [start + (end - start) * t, 2.34 - sag, z + out * (off + 0.03 * Math.sin(Math.PI * t))];
      });
      tube(bark, path, () => 0.007, 3);
      const steps = Math.round((end - start) / 0.22);
      for (let k = 1; k < steps; k++) {
        if (rng() < 0.25) continue;
        const t = (k + (rng() - 0.5) * 0.5) / steps;
        const sag = deep * Math.pow(Math.sin(Math.PI * t), 1.2);
        lobes.push({
          centre: [start + (end - start) * t, 2.34 - sag - 0.03 * rng(), z + out * (off + 0.03 * Math.sin(Math.PI * t))],
          radius: 0.05 + 0.03 * rng(),
          size: 0.4,
          count: 4,
          crown: swagCrown,
          low: true,
        });
      }
    }
  }
  yield;
  for (const [k, lobe] of lobes.entries()) {
    if (k % ROSE_LOBES_A_STEP === ROSE_LOBES_A_STEP - 1) yield;
    const first = boughs.normals.length;
    addLobe(boughs, lobe.crown, lobe.centre, lobe.radius, lobe.count, lobe.size, rng);
    if (!lobe.low) continue;
    // The posts' and swags' leaves turned a little to the sky, as a
    // hedge's are, so that seen close on the shaded side they read as
    // leaves, not a dark mass.
    for (let index = first; index < boughs.normals.length; index += 3) {
      const normal = unit([boughs.normals[index]!, boughs.normals[index + 1]! + 0.5, boughs.normals[index + 2]!]);
      boughs.normals[index] = normal[0];
      boughs.normals[index + 1] = normal[1];
      boughs.normals[index + 2] = normal[2];
    }
  }

  // Blooms open in clusters of two to four: across the top and on its outer
  // upper growth, out to each side and turned to the sun, where a kart sees
  // them across a yard; and 0.8 to 1.8 m up on the swags and the posts, out
  // toward the path under the pergola or toward the sun, where it sees them
  // close.
  const sun = unit(toSun);
  const level = unit([sun[0], 0, sun[2]]);
  const spots = [...lobes, ...canes]
    .filter((lobe) => (lobe.low && lobe.centre[1] > 0.8 && lobe.centre[1] < 1.85) || lobe.top)
    .map((lobe) => {
      const [x, , z] = lobe.centre;
      let aim: V;
      if (lobe.top) {
        aim = unit(add(add([0, 0, Math.sign(z) || 1], [0, 0.6 + 0.6 * rng(), 0]), mul(level, 0.4)));
      } else if (lobe.post) {
        const away = unit([x - lobe.post[0], 0, z - lobe.post[2]]);
        const toward: V = rng() < 0.5 ? [0, 0, -Math.sign(lobe.post[2])] : level;
        aim = unit(add(add(away, mul(toward, 0.9)), [0, 0.1, 0]));
      } else {
        const outward: V = [0, 0, Math.sign(z)];
        aim = rng() < 0.3 ? unit([0, -0.6, -Math.sign(z)]) : unit(add(add(outward, mul(level, 0.4)), [0, -0.1, 0]));
      }
      return { aim, lobe, score: rng() };
    })
    .sort((a, b) => b.score - a.score);
  const blooms: V[] = [];
  const counts = { top: 0, low: 0 };
  for (const [k, { aim, lobe }] of spots.entries()) {
    if (k % ROSE_LOBES_A_STEP === 0) yield;
    const kind = lobe.top ? "top" : "low";
    if (counts[kind] >= (lobe.top ? 45 : 55)) continue;
    const [x, , z] = lobe.centre;
    const pink = roses.reduce((best, rose) =>
      Math.hypot(rose.post[0] - x, rose.post[2] - z) < Math.hypot(best.post[0] - x, best.post[2] - z) ? rose : best,
    ).pink;
    const size = 2 + Math.floor(rng() * 3);
    for (let tries = 0, placed = 0; placed < size && tries < 10; tries++) {
      const facing = unit(add(aim, [(rng() - 0.5) * 0.7, (rng() - 0.5) * 0.5, (rng() - 0.5) * 0.7]));
      // 10 to 13 cm, an old garden rose's, at the lobe's leafy surface.
      const across = 0.1 + 0.03 * rng();
      const at = add(lobe.centre, mul(facing, lobe.radius + (lobe.top ? 0.12 : 0.3 * lobe.size)));
      const low = !lobe.top && (at[1] < 0.75 || at[1] > 1.85);
      if (low || blooms.some((other) => Math.hypot(other[0] - at[0], other[1] - at[1], other[2] - at[2]) < across)) continue;
      blooms.push(at);
      placed++;
      counts[kind]++;
      addRose(solid, at, unit(add(facing, mul(sun, 0.3))), across, pink, rng() * Math.PI, 0.85 + 0.3 * rng());
    }
  }
  return p;
}

// A rose in bloom `across` metres wide, open toward `facing`: five outer
// petals cupped back, five inner ones turned between them and standing
// forward, and its heart, coloured per vertex in linear albedo, the petals'
// edges paler than its heart.
const ROSE_PINK: [V, V] = [[0.78, 0.4, 0.52], [0.62, 0.2, 0.36]];
const ROSE_CREAM: [V, V] = [[0.82, 0.76, 0.6], [0.78, 0.6, 0.38]];
function addRose(mesh: TreeMeshData, at: V, facing: V, across: number, pink: boolean, spin: number, tone: number) {
  const [edge, heart] = pink ? ROSE_PINK : ROSE_CREAM;
  const axis = unit(facing);
  const u = unit(cross(axis, Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const v = cross(axis, u);
  const ring = (radius: number, forward: number, offset: number) =>
    Array.from({ length: 5 }, (_, k): V => {
      const angle = spin + offset + (k * Math.PI * 2) / 5;
      return add(add(at, mul(axis, forward * across)), add(mul(u, Math.cos(angle) * radius * across), mul(v, Math.sin(angle) * radius * across)));
    });
  const outer = ring(0.5, -0.12, 0);
  const inner = ring(0.3, 0.12, Math.PI / 5);
  const points: Array<[V, V]> = [
    [add(at, mul(axis, 0.16 * across)), heart],
    [add(at, mul(axis, -0.3 * across)), heart],
    ...inner.map((point): [V, V] => [point, heart.map((value, k) => (value + edge[k]!) / 2) as V]),
    ...outer.map((point): [V, V] => [point, edge]),
  ];
  const first = mesh.positions.length / 3;
  for (const [point, colour] of points) {
    mesh.positions.push(...point);
    mesh.normals.push(...unit(add(unit(sub(point, at)), mul(axis, 0.6))));
    mesh.uvs!.push(0, 0);
    mesh.colors!.push(...colour.map((value) => Math.min(1, value * tone)), 1);
  }
  const triangles: Array<[number, number, number]> = [];
  for (let k = 0; k < 5; k++) {
    const next = (k + 1) % 5;
    // The heart to the inner petals; inner to outer; and the cup's back.
    triangles.push([0, 2 + k, 2 + next]);
    triangles.push([2 + k, 7 + next, 2 + next]);
    triangles.push([2 + k, 7 + k, 7 + next]);
    triangles.push([1, 7 + next, 7 + k]);
  }
  for (const [a, b, c] of triangles) {
    const [pa, pb, pc] = [a, b, c].map((k) => points[k]![0]);
    const centre = mul(add(add(pa!, pb!), pc!), 1 / 3);
    const facingOut = dot(cross(sub(pb!, pa!), sub(pc!, pa!)), sub(centre, add(at, mul(axis, -0.05 * across))));
    mesh.indices.push(first + a, first + (facingOut > 0 ? b : c), first + (facingOut > 0 ? c : b));
  }
}

/**
 * A red-barked dogwood (Cornus alba), 1.5 m across and 1.15 m high: a
 * dense mound of upright red stems, in leaf to the ground.
 */
export function buildParkShrub(seed: number): ParkGeometry {
  const p = piece();
  const rng = random(seed);
  const crown: Crown = {
    centre: [0, 0.4, 0],
    radii: [0.75, 0.75, 0.75],
    reach: 0.74,
    low: 0.01,
    high: 1.14,
    tint: [0.86, 0.95, 0.62],
  };
  for (let stem = 0; stem < 6; stem++) {
    const azimuth = stem * 2.39996 + rng();
    const lean = 0.15 + 0.2 * rng();
    tube(
      p.meshes.solid,
      [
        [Math.cos(azimuth) * 0.05, 0, Math.sin(azimuth) * 0.05],
        [Math.cos(azimuth) * 0.05, 0.02, Math.sin(azimuth) * 0.05],
        [Math.cos(azimuth) * lean, 0.55 + 0.2 * rng(), Math.sin(azimuth) * lean],
      ],
      (ring) => (ring === 2 ? 0.005 : 0.011),
      4,
      [0.3, 0.035, 0.03],
    );
  }
  // Its leaves are 4–6 cm: the same boughs at about half their size.
  addLobe(p.meshes.boughs, crown, [0, 0.5, 0], 0.42, 72, 0.95, rng);
  collider(p, [0, 0.45, 0], [1.1, 0.9, 1.1]);
  return p;
}

const DAISY_LEAF: V = [0.42, 0.55, 0.34];
const DAISY_STEM: V = [0.07, 0.13, 0.035];
const DAISY_RAY: V = [0.82, 0.8, 0.72];
const DAISY_DISC: V = [0.62, 0.36, 0.03];
/** Precast kerb units are 915 mm long; a bed's are cut evenly to fit it. */
const KERB_UNIT = 0.915;

/**
 * A raised bed, 2.4 m by 1.1 m and 0.26 m high: 120 mm precast concrete
 * kerbs with chamfered edges around mulched soil, planted with a drift of
 * dwarf Shasta daisies (Leucanthemum × superbum), 25–45 cm high with 7 cm
 * heads.
 */
export function buildParkFlowerBed(seed: number): ParkGeometry {
  const p = piece();
  const rng = random(seed);
  const { kerb, mulch, solid, leaves } = p.meshes;
  const { x, z } = COURSE_PARK_SIZES["flower-bed"];
  for (const sign of [-1, 1]) {
    const long = Math.ceil(x / KERB_UNIT);
    for (let i = 0; i < long; i++) {
      const at: V = [-x / 2 + ((i + 0.5) * x) / long, 0.13, sign * (z / 2 - 0.06)];
      box(kerb, at, [x / long - 0.004, 0.26, 0.12], WHITE, 0.008);
    }
    const inner = z - 0.24;
    const short = Math.ceil(inner / KERB_UNIT);
    for (let i = 0; i < short; i++) {
      const at: V = [
        sign * (x / 2 - 0.06),
        0.13,
        -inner / 2 + ((i + 0.5) * inner) / short,
      ];
      box(kerb, at, [0.12, 0.26, inner / short - 0.004], WHITE, 0.008);
    }
  }
  const soil = 0.21;
  box(mulch, [0, soil / 2, 0], [x - 0.24, soil, z - 0.24]);

  // The daisies stand a hand apart, each in its own patch of the bed.
  const bedX = x - 0.54;
  const bedZ = z - 0.54;
  const plants = Math.round(bedX * bedZ * 30);
  const columns = Math.round(Math.sqrt((plants * bedX) / bedZ));
  const rows = Math.ceil(plants / columns);
  for (let plant = 0; plant < columns * rows; plant++) {
    const px = (((plant % columns) + 0.15 + 0.7 * rng()) / columns - 0.5) * bedX;
    const pz = ((Math.floor(plant / columns) + 0.15 + 0.7 * rng()) / rows - 0.5) * bedZ;
    const top: V = [
      px + (rng() - 0.5) * 0.06,
      soil + 0.25 + 0.2 * rng(),
      pz + (rng() - 0.5) * 0.06,
    ];
    const turn = rng() * Math.PI * 2;
    const tilt = 0.2 + 0.6 * rng();
    // The head faces up and a little aside; u and v span it.
    const u: V = [
      Math.cos(turn) * Math.cos(tilt),
      -Math.sin(tilt),
      Math.sin(turn) * Math.cos(tilt),
    ];
    const v: V = [Math.sin(turn), 0, -Math.cos(turn)];
    const facing = unit(cross(u, v));
    const ray = (angle: number, reach: number, lift = 0): V =>
      add(
        add(top, mul(facing, lift)),
        add(mul(u, Math.cos(angle) * reach), mul(v, Math.sin(angle) * reach)),
      );
    const head = createCourseMeshBuilder(ONE);
    for (let k = 0; k < 9; k++) {
      const angle = (k / 9) * Math.PI * 2;
      head.polygon(
        [ray(angle, 0.006), ray(angle - 0.24, 0.035), ray(angle + 0.24, 0.035)],
        facing,
      );
    }
    append(solid, head.geometry, DAISY_RAY);
    const disc = createCourseMeshBuilder(ONE);
    disc.polygon(
      Array.from({ length: 6 }, (_, k) => ray((k / 6) * Math.PI * 2, 0.011, 0.003)),
      facing,
    );
    append(solid, disc.geometry, DAISY_DISC);
    // Its stalk, a ribbon as wide as a real one, seen from either side.
    const stalk = createCourseMeshBuilder(ONE);
    const wide = mul(v, 0.003);
    stalk.polygon(
      [
        [px - wide[0], soil, pz - wide[2]],
        [px + wide[0], soil, pz + wide[2]],
        add(top, wide),
        sub(top, wide),
      ],
      [-v[2], 0, v[0]],
    );
    append(solid, stalk.geometry, DAISY_STEM);
    // Its leaves: a nursery spray at 0.6 of its size, so 5–8 cm, rising
    // from the soil and leaning out of the clump.
    const lean = rng() * Math.PI * 2;
    const up = unit([Math.cos(lean) * 0.35, 1, Math.sin(lean) * 0.35]);
    const across = unit(cross(up, [Math.sin(lean), 0, -Math.cos(lean)]));
    const shade = 0.75 + 0.25 * rng();
    addLeafCard(
      leaves,
      [px, soil - 0.01, pz],
      up,
      across,
      0.3,
      Math.floor(rng() * 4),
      () => ({
        normal: unit(add(up, [0, 0.6, 0])),
        occlusion: mul(DAISY_LEAF, shade),
      }),
    );
  }
  collider(p, [0, 0.13, 0], [x, 0.26, z]);
  return p;
}

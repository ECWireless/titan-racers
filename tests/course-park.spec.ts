import { expect, test } from "@playwright/test";

import { createCourseArcGeometry } from "../src/game/course/course-arc";
import {
  COURSE_PARK_SIZES,
  FALLS_VIEW_PARK_DOCUMENT,
  LONGERON_CROSSING_DOCUMENT,
  rotateByEulerAngles,
  type CourseObject,
} from "../src/game/course/course-document";
import {
  getCourseParkGeometry,
  growCourseParkGeometry,
} from "../src/game/course/course-park";
import {
  buildParkAppleTree,
  buildParkBench,
  buildParkBin,
  buildParkFlowerBed,
  buildParkOrnamentalTree,
  buildParkShadeTree,
  buildParkShrub,
  type ParkGeometry,
} from "../src/game/course/course-park-geometry";

const SEEDS = Array.from({ length: 24 }, (_, index) => index + 1);
const builders = {
  bench: () => buildParkBench(),
  bin: () => buildParkBin(),
  "shade-tree": buildParkShadeTree,
  "ornamental-tree": buildParkOrnamentalTree,
  "apple-tree": buildParkAppleTree,
  shrub: buildParkShrub,
  "flower-bed": buildParkFlowerBed,
};
// The kit's budget: see PR 6.11 in the implementation plan.
const PIECE_TRIANGLES = 1500;
const PARK_TRIANGLES = 75_000;
const PARK_BODIES = 160;

const triangles = (piece: Pick<ParkGeometry, "meshes">) =>
  Object.values(piece.meshes).reduce(
    (sum, mesh) => sum + mesh.indices.length / 3,
    0,
  );

test("each park piece is built at its real size, inside its box, and the same every time", () => {
  const cases = Object.entries(builders).flatMap(([kind, build]) =>
    SEEDS.map((seed) => ({ build, kind, seed })),
  );
  for (const { build, kind, seed } of cases) {
    const piece = build(seed);
    expect(build(seed), kind).toEqual(piece);
    expect(triangles(piece), kind).toBeLessThanOrEqual(PIECE_TRIANGLES);
    const size = COURSE_PARK_SIZES[kind as keyof typeof COURSE_PARK_SIZES];
    for (const [finish, mesh] of Object.entries(piece.meshes)) {
      const corners = mesh.positions.length / 3;
      expect(mesh.normals.length / 3, kind).toBe(corners);
      expect(mesh.colors!.length / 4, kind).toBe(corners);
      expect(mesh.uvs!.length / 2, kind).toBe(corners);
      expect(
        [...mesh.positions, ...mesh.normals, ...mesh.colors!].every(Number.isFinite),
        `${kind} ${finish}`,
      ).toBe(true);
      const reach = [0, 0, 0];
      let lowest = 0;
      for (let i = 0; i < mesh.positions.length; i++) {
        reach[i % 3] = Math.max(reach[i % 3]!, Math.abs(mesh.positions[i]!));
        if (i % 3 === 1) lowest = Math.min(lowest, mesh.positions[i]!);
      }
      expect(reach[0], kind).toBeLessThanOrEqual(size.x / 2 + 1e-3);
      expect(reach[1], kind).toBeLessThanOrEqual(size.y + 1e-3);
      expect(reach[2], kind).toBeLessThanOrEqual(size.z / 2 + 1e-3);
      expect(lowest, kind).toBeGreaterThanOrEqual(-1e-3);
      // Boughs and sprays are sheets shaded by their crown; every other
      // triangle faces the way its normals say.
      if (finish === "boughs" || finish === "leaves") continue;
      let leastFacing = Infinity;
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const [a, b, c] = mesh.indices
          .slice(i, i + 3)
          .map((index) => mesh.positions.slice(index * 3, index * 3 + 3));
        const ab = b!.map((value, axis) => value - a![axis]!);
        const ac = c!.map((value, axis) => value - a![axis]!);
        const facing = [
          ab[1]! * ac[2]! - ab[2]! * ac[1]!,
          ab[2]! * ac[0]! - ab[0]! * ac[2]!,
          ab[0]! * ac[1]! - ab[1]! * ac[0]!,
        ];
        const normal = mesh.normals.slice(
          mesh.indices[i]! * 3,
          mesh.indices[i]! * 3 + 3,
        );
        leastFacing = Math.min(
          leastFacing,
          facing.reduce((sum, value, axis) => sum + value * normal[axis]!, 0),
        );
      }
      expect(leastFacing, `${kind} ${finish}`).toBeGreaterThan(0);
    }
    expect(piece.colliders.length, kind).toBeGreaterThan(0);
    for (const box of piece.colliders) {
      expect(box.center[1] - box.halfExtents[1], kind).toBeGreaterThanOrEqual(-1e-9);
      expect(box.center[1] + box.halfExtents[1], kind).toBeLessThanOrEqual(size.y + 1e-9);
      expect(Math.abs(box.center[0]) + box.halfExtents[0], kind).toBeLessThanOrEqual(size.x / 2 + 1e-9);
      expect(Math.abs(box.center[2]) + box.halfExtents[2], kind).toBeLessThanOrEqual(size.z / 2 + 1e-9);
    }
  }
});

test("a kart meets everything it can reach of the furniture, and fits under the bench", () => {
  for (const piece of [buildParkBench(), buildParkBin()]) {
    for (const mesh of Object.values(piece.meshes)) {
      for (let i = 0; i < mesh.positions.length; i += 3) {
        const point = mesh.positions.slice(i, i + 3);
        // Kart bodywork stands under 0.35 m.
        if (point[1]! > 0.35) continue;
        expect(
          piece.colliders.some((box) =>
            point.every(
              (value, axis) =>
                Math.abs(value - box.center[axis]!) <= box.halfExtents[axis]! + 1e-9,
            ),
          ),
        ).toBe(true);
      }
    }
  }
  // The widest kart, 0.42 m, passes between the legs from front to back.
  const lane = { center: [0, 0.175, 0], halfExtents: [0.25, 0.175, 1] };
  for (const box of buildParkBench().colliders) {
    expect(
      [0, 1, 2].every(
        (axis) =>
          Math.abs(box.center[axis]! - lane.center[axis]!) <
          box.halfExtents[axis]! + lane.halfExtents[axis]!,
      ),
    ).toBe(false);
  }
});

test("trees, shrubs, and beds each grow their own way", () => {
  for (const build of [buildParkShadeTree, buildParkOrnamentalTree, buildParkAppleTree, buildParkShrub]) {
    expect(build(1)).not.toEqual(build(2));
  }
  // A crown is boughs and wood alone, with nothing solid inside it.
  for (const build of [buildParkShadeTree, buildParkOrnamentalTree]) {
    const { meshes } = build(3);
    expect(meshes.boughs.indices.length).toBeGreaterThan(meshes.bark.indices.length);
    expect(triangles({ meshes })).toBe(
      (meshes.boughs.indices.length + meshes.bark.indices.length) / 3,
    );
  }
  expect(buildParkFlowerBed(1)).not.toEqual(buildParkFlowerBed(2));
});

test("an apple tree is one trunk under boughs, with 26 to 32 apples hanging just under its leaves", () => {
  const size = COURSE_PARK_SIZES["apple-tree"];
  for (const seed of SEEDS) {
    const { colliders, meshes } = buildParkAppleTree(seed);
    // A crown is boughs, wood, and apples, and no more than 720 triangles.
    expect(meshes.boughs.indices.length, `${seed}`).toBeGreaterThan(meshes.bark.indices.length);
    expect(triangles({ meshes }), `${seed}`).toBe(
      (meshes.boughs.indices.length + meshes.bark.indices.length + meshes.solid.indices.length) / 3,
    );
    expect(triangles({ meshes }), `${seed}`).toBeLessThanOrEqual(720);
    // Only the trunk collides.
    expect(colliders, `${seed}`).toEqual([{ center: [0, 0.6, 0], halfExtents: [0.15, 0.6, 0.15] }]);
    // Each apple is an octahedron of 6 corners and 8 triangles.
    const apples = meshes.solid.positions.length / 18;
    expect(meshes.solid.indices.length, `${seed}`).toBe(apples * 24);
    expect(apples, `${seed}`).toBeGreaterThanOrEqual(26);
    expect(apples, `${seed}`).toBeLessThanOrEqual(32);
    const cards = meshes.boughs.positions.length / 12;
    const corner = (card: number, k: number) =>
      meshes.boughs.positions.slice((card * 4 + k) * 3, (card * 4 + k) * 3 + 3);
    for (let apple = 0; apple < apples; apple++) {
      const points = Array.from({ length: 6 }, (_, k) =>
        meshes.solid.positions.slice((apple * 6 + k) * 3, (apple * 6 + k) * 3 + 3),
      );
      const centre = [0, 1, 2].map((axis) => points.reduce((sum, point) => sum + point[axis]!, 0) / 6);
      expect(centre[1], `${seed} ${apple}`).toBeGreaterThan(1.2);
      expect(centre[1], `${seed} ${apple}`).toBeLessThan(2.7);
      for (const [x, , z] of points) {
        expect(Math.max(Math.abs(x!), Math.abs(z!)), `${seed} ${apple}`).toBeLessThanOrEqual(size.x / 2);
      }
      // Within 10 cm of a bough card.
      let nearest = Infinity;
      for (let card = 0; card < cards; card++) {
        const [a, b, , d] = [0, 1, 2, 3].map((k) => corner(card, k));
        const offset = centre.map((value, axis) => value - a![axis]!);
        const edges = [b!, d!].map((end) => end.map((value, axis) => value - a![axis]!));
        const along = edges.map((edge) =>
          Math.min(1, Math.max(0, offset.reduce((sum, value, axis) => sum + value * edge[axis]!, 0) /
            edge.reduce((sum, value) => sum + value * value, 0))),
        );
        const onCard = a!.map((value, axis) => value + along[0]! * edges[0]![axis]! + along[1]! * edges[1]![axis]!);
        nearest = Math.min(nearest, Math.hypot(...centre.map((value, axis) => value - onCard[axis]!)));
      }
      expect(nearest, `${seed} ${apple}`).toBeLessThan(0.1);
    }
  }
});

test("Falls View Park's kit stays inside its budget, and only a tree's trunk collides", () => {
  const geometry = getCourseParkGeometry(FALLS_VIEW_PARK_DOCUMENT);
  expect(getCourseParkGeometry(FALLS_VIEW_PARK_DOCUMENT)).toBe(geometry);
  expect(triangles(geometry)).toBeLessThanOrEqual(PARK_TRIANGLES);
  expect(geometry.colliders.length).toBeLessThanOrEqual(PARK_BODIES);
  for (const object of FALLS_VIEW_PARK_DOCUMENT.objects) {
    if (!object.park) continue;
    const boxes = geometry.colliders.filter((box) => box.id === object.id);
    expect(boxes.length, object.id).toBeGreaterThan(0);
    const tree = object.park.endsWith("tree");
    expect(boxes.every((box) => box.tree === tree), object.id).toBe(true);
    if (tree) {
      expect(boxes, object.id).toHaveLength(1);
      expect(boxes[0]!.halfExtents[0], object.id).toBeLessThan(0.5);
    }
  }
});

test("a piece stands on its box's base, turned as its box is", () => {
  const bench = structuredClone(
    FALLS_VIEW_PARK_DOCUMENT.objects.find((object) => object.park === "bench")!,
  );
  bench.transform.position = { x: 10, y: 2.43, z: -5 };
  // The editor writes a quarter turn either way.
  for (const rotation of [
    { x: 0, y: 90, z: 0 },
    { x: 180, y: 90, z: 180 },
  ]) {
    bench.transform.rotation = rotation;
    const { colliders, meshes } = getCourseParkGeometry({
      ...FALLS_VIEW_PARK_DOCUMENT,
      objects: [bench],
    });
    // Its 1.8 m length now runs along Z, and its back (local -Z) faces -X.
    const xs = meshes.timber.positions.filter((_, index) => index % 3 === 0);
    const ys = meshes.timber.positions.filter((_, index) => index % 3 === 1);
    const zs = meshes.timber.positions.filter((_, index) => index % 3 === 2);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(1.8, 3);
    expect(Math.min(...ys)).toBeGreaterThan(2.4);
    expect(Math.max(...ys)).toBeLessThan(2 + COURSE_PARK_SIZES.bench.y);
    const back = colliders.find((box) => box.halfExtents[1] > 0.15 && box.halfExtents[0] > 0.8)!;
    expect(back.position[0]).toBeCloseTo(10 - 0.27, 3);
    expect(back.position[2]).toBeCloseTo(-5, 3);
    expect(back.yaw).toBeCloseTo(90, 6);
    expect(Math.min(...xs)).toBeGreaterThan(10 - 0.33);
  }
});

// An object's outline on the ground, and the gap between two outlines.
type Point = [number, number];
function hull(points: Point[]) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (a: Point, b: Point, c: Point) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const point of list) {
      while (out.length > 1 && turn(out.at(-2)!, out.at(-1)!, point) <= 0) {
        out.pop();
      }
      out.push(point);
    }
    out.pop();
    return out;
  };
  return [...half(points), ...half(points.toReversed())];
}
function footprint(object: CourseObject): Point[] {
  const { visual, transform } = object;
  const locals: number[][] = [];
  if (visual.shape === "arc") {
    const mesh = createCourseArcGeometry(visual.arc);
    for (let i = 0; i < mesh.positions.length; i += 3) {
      locals.push(mesh.positions.slice(i, i + 3));
    }
  } else {
    for (const x of [-0.5, 0.5]) {
      for (const y of [-0.5, 0.5]) {
        for (const z of [-0.5, 0.5]) {
          locals.push([x * visual.scale.x, y * visual.scale.y, z * visual.scale.z]);
        }
      }
    }
  }
  return hull(
    locals.map(([x, y, z]) => {
      const point = rotateByEulerAngles(transform.rotation, { x: x!, y: y!, z: z! });
      return [point.x + transform.position.x, point.z + transform.position.z];
    }),
  );
}
function gap(a: Point[], b: Point[]) {
  const edges = (polygon: Point[]) =>
    polygon.map((point, index) => [point, polygon[(index + 1) % polygon.length]!] as const);
  const apart = [...edges(a), ...edges(b)].some(([from, to]) => {
    const across: Point = [to[1] - from[1], from[0] - to[0]];
    const along = (polygon: Point[]) =>
      polygon.map((point) => point[0] * across[0] + point[1] * across[1]);
    return (
      Math.max(...along(a)) < Math.min(...along(b)) ||
      Math.max(...along(b)) < Math.min(...along(a))
    );
  });
  if (!apart) return 0;
  const toEdge = (point: Point, [from, to]: readonly [Point, Point]) => {
    const dx = to[0] - from[0];
    const dz = to[1] - from[1];
    const t = Math.max(
      0,
      Math.min(
        1,
        ((point[0] - from[0]) * dx + (point[1] - from[1]) * dz) / (dx * dx + dz * dz),
      ),
    );
    return Math.hypot(point[0] - from[0] - t * dx, point[1] - from[1] - t * dz);
  };
  return Math.min(
    ...a.flatMap((point) => edges(b).map((edge) => toEdge(point, edge))),
    ...b.flatMap((point) => edges(a).map((edge) => toEdge(point, edge))),
  );
}

test("the park's pieces stand 1.5 m clear of the road, the jump, barriers, and lamps", () => {
  const objects = FALLS_VIEW_PARK_DOCUMENT.objects;
  const keepClear = objects
    .filter(
      (object) =>
        !object.park &&
        (object.visual.material === "asphalt" ||
          object.visual.material === "kerb" ||
          object.lamp === "floodlight" ||
          object.lamp === "street" ||
          object.kit === "crowd-barrier" ||
          /^downhill-(kicker|landing)/.test(object.id)),
    )
    .map((object) => ({
      id: object.id,
      // A crowd barrier's feet reach 0.6 m across its panel.
      outline: footprint(
        object.kit === "crowd-barrier" && object.visual.shape === "box"
          ? {
              ...object,
              visual: {
                ...object.visual,
                scale: { x: object.visual.scale.x + 0.038, y: 1.1, z: 0.6 },
              },
            }
          : object,
      ),
    }));
  const park = objects.filter((object) => object.park);
  expect(park.length).toBeGreaterThan(0);
  const tooClose: string[] = [];
  for (const object of park) {
    // A tree's box is its crown, so its boughs keep the same distance.
    const outline = footprint(object);
    for (const other of keepClear) {
      const distance = gap(outline, other.outline);
      if (distance < 1.5 - 1e-6) {
        tooClose.push(`${object.id} / ${other.id}: ${distance.toFixed(3)}`);
      }
    }
  }
  expect(tooClose).toEqual([]);
});

test("a park grown a piece at a time is the park built at once", () => {
  const pieces = FALLS_VIEW_PARK_DOCUMENT.objects.filter(
    (object) => object.park,
  );
  const some = { ...FALLS_VIEW_PARK_DOCUMENT, objects: pieces.slice(0, 9) };
  const whole = structuredClone(getCourseParkGeometry(some));
  // Two others' parks take the cache, so this one starts again.
  for (const from of [9, 10]) getCourseParkGeometry({ ...some, objects: pieces.slice(from, from + 1) });

  // With no time to spare each call adds a part of a piece at most, and
  // nothing is handed over until the last; the same pieces in a new document
  // carry on, and so does it after another course's has had a turn.
  let calls = 0;
  for (; calls < 5; calls++) expect(growCourseParkGeometry(some, 0)).toBeNull();
  growCourseParkGeometry({ ...some, objects: pieces.slice(11, 12) }, 0);
  let grown = growCourseParkGeometry({ ...some }, 0);
  for (; !grown; calls++) grown = growCourseParkGeometry({ ...some }, 0);
  expect(calls).toBeGreaterThan(9);
  expect(grown).toEqual(whole);
});

test("a rose pergola's climbing roses grow over its frame, drawn with the park: uneven along the rails with bare rail between, separate swags over their outer sides, four posts climbed, thin low and full high, pink and cream blooms across its top and where a kart looks close, nothing low over the path, no new solid", () => {
  const pergola = LONGERON_CROSSING_DOCUMENT.objects.find((object) => object.model === "rose-pergola")!;
  expect(pergola).toBeDefined();
  const { x, z } = pergola.transform.position;
  const park = getCourseParkGeometry(LONGERON_CROSSING_DOCUMENT);
  const within = (mesh: ParkGeometry["meshes"][keyof ParkGeometry["meshes"]]) => {
    const points: Array<[number, number, number]> = [];
    for (let index = 0; index < mesh.positions.length; index += 3) {
      const point = mesh.positions.slice(index, index + 3) as [number, number, number];
      if (Math.abs(point[0] - x) < 2.9 && Math.abs(point[2] - z) < 1.6) points.push(point);
    }
    return points;
  };
  const leaves = within(park.meshes.boughs);
  expect(leaves.length / 4).toBeGreaterThan(500);
  // Each spray's middle, from its four corners.
  const sprays: Array<[number, number, number]> = [];
  const positions = park.meshes.boughs.positions;
  for (let index = 0; index < positions.length; index += 12) {
    const middle = [0, 1, 2].map((axis) => (positions[index + axis]! + positions[index + 3 + axis]! + positions[index + 6 + axis]! + positions[index + 9 + axis]!) / 4) as [number, number, number];
    if (Math.abs(middle[0] - x) < 2.9 && Math.abs(middle[2] - z) < 1.6) sprays.push(middle);
  }
  // No leaf below 0.5 m, over the brick path or anywhere under it.
  expect(Math.min(...leaves.map(([, y]) => y))).toBeGreaterThanOrEqual(0.5);
  for (const side of [-1, 1]) {
    const rail = leaves.filter(([, y, pz]) => y > 2.2 && Math.abs(pz - (z + side * 0.7)) < 0.3);
    expect(rail.length / 4).toBeGreaterThan(80);
    // Uneven along it: somewhere the bare rail shows, no spray's middle
    // over it in a 20 cm stretch.
    const bare = Array.from({ length: 40 }, (_, k) => -2 + k * 0.1).some(
      (along) => !sprays.some(([px, y, pz]) => y > 2.2 && y < 2.7 && Math.abs(pz - (z + side * 0.7)) < 0.3 && Math.abs(px - (x + along)) < 0.1),
    );
    expect(bare).toBe(true);
    // Hanging in swags over each rail's outer side, down to about 1.6 m.
    const swag = leaves.filter(([, y, pz]) => y < 2.1 && side * (pz - z) > 0.75);
    expect(swag.length / 4).toBeGreaterThan(30);
    expect(Math.min(...swag.map(([, y]) => y))).toBeLessThan(1.8);
  }
  // Long shoots arch free above it.
  expect(Math.max(...leaves.map(([, y]) => y))).toBeGreaterThan(2.9);
  // With sky between the rails: the roof's middle, over the beams only,
  // carries under half a rail's leaves.
  const middle = leaves.filter(([, y, pz]) => y > 2.2 && Math.abs(pz - z) < 0.3).length / 4;
  const rail = leaves.filter(([, y, pz]) => y > 2.2 && Math.abs(pz - (z + 0.7)) < 0.3).length / 4;
  expect(middle).toBeLessThan(rail / 2);
  // Climbing four posts: a few sprigs low, the post showing, full from 1.5 m.
  for (const [px, pz] of [[-2, 0.7], [0, 0.7], [-2, -0.7], [2, -0.7]] as const) {
    const near = leaves.filter(([lx, , lz]) => Math.hypot(lx - (x + px), lz - (z + pz)) < 0.35);
    const low = near.filter(([, y]) => y < 1.4).length;
    const high = near.filter(([, y]) => y >= 1.5 && y < 2.2).length;
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(2 * low);
  }
  // About 100 blooms, pink and cream: across the top, and 0.75 to 1.9 m up
  // on the swags and posts, none lower.
  const blooms = within(park.meshes.solid);
  const heights = Array.from({ length: blooms.length / 12 }, (_, k) => blooms[k * 12]![1]);
  expect(heights.length).toBeGreaterThan(85);
  expect(Math.min(...heights)).toBeGreaterThan(0.7);
  expect(heights.filter((y) => y > 2.3).length).toBeGreaterThan(30);
  expect(heights.filter((y) => y < 1.9).length).toBeGreaterThan(40);
  // No collider of its own: the model's solids are the pergola's.
  expect(park.colliders.some(({ id }) => id === pergola.id)).toBe(false);
});

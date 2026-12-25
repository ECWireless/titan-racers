import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  assertCourseHedgesWithinLimit,
  COURSE_HEDGE_SPRAY_LIMIT,
  type CourseDocument,
  countCourseHedgeSprays,
  parseCourseDocument,
  FALLS_VIEW_PARK_DOCUMENT,
  LONGERON_CROSSING_DOCUMENT,
  isCoursePrimitiveObject,
} from "../src/game/course/course-document";
import {
  createCourseHedgeCoreGeometry,
  createCourseHedgeCutGeometry,
  createCourseHedgeGeometry,
  getCourseHedgeJoins,
  growCourseHedgeGeometry,
  HEDGE_SPRAYS_PER_BOUGH,
  isCourseHedge,
  isLowCourseHedge,
} from "../src/game/course/course-hedge-geometry";
import {
  createNurseryTreeGeometry,
  getCourseTreeCollider,
  getCourseTreeInstances,
  NURSERY_TREE,
  NURSERY_TREE_VARIANTS,
} from "../src/game/course/course-tree-geometry";

function withObjects(...objects: CourseDocument["objects"]) {
  const block = FALLS_VIEW_PARK_DOCUMENT.objects
    .filter(isCoursePrimitiveObject)
    .find((object) => object.collision?.role === "solid-obstacle")!;
  return {
    ...structuredClone(FALLS_VIEW_PARK_DOCUMENT),
    objects: objects.map((object) => ({
      ...structuredClone(block),
      ...object,
    })),
  } as CourseDocument;
}

const bed = {
  id: "bed",
  planting: { across: 1.5, along: 1.2 },
  transform: {
    position: { x: 10, y: 0.1, z: -4 },
    rotation: { x: 0, y: 90, z: 0 },
  },
  visual: { material: "mulch", scale: { x: 6, y: 0.2, z: 6 }, shape: "box" },
} as CourseDocument["objects"][number];

test("plants a bed's trees in rows on its top, the same way every time", () => {
  const document = withObjects(bed);
  const trees = getCourseTreeInstances(document);

  // Five 1.2 m apart along the bed's local X, in four rows 1.5 m apart.
  expect(trees).toHaveLength(20);
  expect(getCourseTreeInstances(document)).toEqual(trees);
  for (const tree of trees) {
    expect(tree.position[1]).toBeCloseTo(0.2);
    // Each stake stands 6 cm toward its bed's local +X: world -Z here.
    expect(tree.stake[0]).toBeCloseTo(tree.position[0]);
    expect(tree.stake[2]).toBeCloseTo(
      tree.position[2] - NURSERY_TREE.stake.offset,
    );
  }
  // Turned 90°, the bed's rows run along world -Z, centred on it.
  const xs = [...new Set(trees.map((tree) => tree.position[0].toFixed(3)))];
  const zs = [...new Set(trees.map((tree) => tree.position[2].toFixed(3)))];
  expect(xs.map(Number).sort((a, b) => a - b)).toEqual([
    7.75, 9.25, 10.75, 12.25,
  ]);
  expect(zs.map(Number).sort((a, b) => a - b)).toEqual([
    -6.4, -5.2, -4, -2.8, -1.6,
  ]);
  expect(new Set(trees.map((tree) => tree.variant)).size).toBeGreaterThan(1);
});

test("gives each tree one box round its stem and stake", () => {
  const { radius } = NURSERY_TREE.stake;
  const stem = NURSERY_TREE.trunk.baseRadius;
  for (const tree of getCourseTreeInstances(withObjects(bed))) {
    const { halfExtents, position, yaw } = getCourseTreeCollider(tree);
    // A point's place in the box: along its local X, and across its local Z.
    const local = ([x, , z]: number[]) => {
      const [dx, dz] = [x! - position[0], z! - position[2]];
      const angle = (yaw * Math.PI) / 180;
      return [
        dx * Math.cos(angle) - dz * Math.sin(angle),
        dx * Math.sin(angle) + dz * Math.cos(angle),
      ];
    };
    const [stemAlong, stemAcross] = local(tree.position);
    const [stakeAlong, stakeAcross] = local(tree.stake);
    // The stem's far side and the stake's meet the box's ends.
    expect(Math.abs(stemAlong!) + stem).toBeCloseTo(halfExtents[0]);
    expect(Math.abs(stakeAlong!) + radius).toBeCloseTo(halfExtents[0]);
    expect(Math.sign(stemAlong!)).toBe(-Math.sign(stakeAlong!));
    expect(Math.abs(stemAcross!)).toBeLessThan(1e-9);
    expect(Math.abs(stakeAcross!)).toBeLessThan(1e-9);
    expect(halfExtents[2]).toBe(radius);
    // It stands on the bed, up past the stake's top.
    expect(position[1] - halfExtents[1]).toBeCloseTo(tree.position[1]);
    expect(halfExtents[1] * 2).toBeGreaterThan(NURSERY_TREE.stake.height);
  }
});

test("builds young trees at real size within a small triangle budget", () => {
  for (let variant = 0; variant < NURSERY_TREE_VARIANTS; variant++) {
    const { bark, leaves } = createNurseryTreeGeometry(variant);
    const heights = (positions: number[]) =>
      positions.filter((_, index) => index % 3 === 1);
    // The leader tops out at 3.2 m; sprays reach a little above it.
    expect(Math.max(...heights(bark.positions))).toBeCloseTo(
      NURSERY_TREE.height,
      1,
    );
    expect(Math.max(...heights(leaves.positions))).toBeLessThan(3.8);
    // No spray hangs below the clear stem.
    expect(Math.min(...heights(leaves.positions))).toBeGreaterThan(
      NURSERY_TREE.clearStem - 0.1,
    );
    // About 300 triangles a tree.
    const triangles = (bark.indices.length + leaves.indices.length) / 3;
    expect(triangles).toBeLessThan(320);
    // Stems face outward: each triangle winds the way its normals point.
    const vertex = (index: number, data: number[]) =>
      data.slice(index * 3, index * 3 + 3);
    for (let index = 0; index < bark.indices.length; index += 3) {
      const corners = [0, 1, 2].map((k) => bark.indices[index + k]!);
      const [a, b, c] = corners.map((k) => vertex(k, bark.positions));
      const normal = corners
        .map((k) => vertex(k, bark.normals))
        .reduce((sum, n) => sum.map((value, axis) => value + n[axis]!));
      const ab = b!.map((value, axis) => value - a![axis]!);
      const ac = c!.map((value, axis) => value - a![axis]!);
      const face = [
        ab[1]! * ac[2]! - ab[2]! * ac[1]!,
        ab[2]! * ac[0]! - ab[0]! * ac[2]!,
        ab[0]! * ac[1]! - ab[1]! * ac[0]!,
      ];
      const cosine =
        face.reduce((sum, value, axis) => sum + value * normal[axis]!, 0) /
        (Math.hypot(...face) * Math.hypot(...normal));
      expect(cosine).toBeGreaterThan(0.5);
    }
    expect(leaves.uvs!.length / 2).toBe(leaves.positions.length / 3);
    expect(leaves.colors!.length / 4).toBe(leaves.positions.length / 3);
  }
});

test("covers a hedge's clipped faces and top with boughs by area, over its core", () => {
  const hedge = {
    id: "hedge",
    transform: {
      position: { x: 0, y: 1.2, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
    },
    visual: {
      material: "hedge",
      scale: { x: 1.2, y: 2.4, z: 10 },
      shape: "box",
    },
  } as CourseDocument["objects"][number];
  const leaves = createCourseHedgeGeometry(withObjects(hedge, bed));
  const area = 2 * (1.2 * 2.4) + 2 * (10 * 2.4) + 1.2 * 10;

  // A bough for every two sprays: about 12 a square metre.
  expect(leaves.indices.length / 6).toBeCloseTo(
    (area * 24) / HEDGE_SPRAYS_PER_BOUGH,
    -1,
  );
  // Boughs keep to the box, but for a shoot's tip, and for the tip of a
  // bough hanging at its foot, which reaches up to 0.28 m into the lawn.
  let foot = 0;
  let head = 0;
  let lowest = Infinity;
  for (let index = 0; index < leaves.positions.length; index += 3) {
    const [x, y, z] = leaves.positions.slice(index, index + 3) as [number, number, number];
    expect(Math.abs(x)).toBeLessThan(0.6 + 0.07);
    expect(Math.abs(z)).toBeLessThan(5 + 0.07);
    expect(y).toBeGreaterThan(-0.28);
    expect(y).toBeLessThan(2.4 + 0.07);
    if (y < 0.5) foot = Math.max(foot, Math.abs(x));
    if (y > 2) head = Math.max(head, Math.abs(x));
    lowest = Math.min(lowest, y);
  }
  // Its leaves meet the lawn.
  expect(lowest).toBeLessThan(0);
  // Its faces lean in toward a narrower top.
  expect(head).toBeLessThan(foot - 0.08);
  // The core stands inside them, 0.2 m back at its foot and more above.
  const core = createCourseHedgeCoreGeometry({ x: 1.2, y: 2.4, z: 10 });
  // Closed: four sides, a top, and a foot.
  expect(core.indices).toHaveLength(6 * 6);
  for (let index = 0; index < core.positions.length; index += 3) {
    const x = core.positions[index]! * 1.2;
    const y = core.positions[index + 1]! * 2.4;
    expect(Math.abs(x)).toBeLessThanOrEqual(y < 0 ? 0.4 + 1e-9 : 0.2);
    expect(y).toBeLessThanOrEqual(1.2 - 0.26 + 1e-9);
  }
  expect(createCourseHedgeGeometry(withObjects(bed)).indices).toHaveLength(0);
});

test("hedges grown a few boughs at a time are the hedges built at once", () => {
  const hedge = (id: string) =>
    ({
      id,
      transform: {
        position: { x: 0, y: 1.2, z: 0 },
        rotation: { x: 0, y: 40, z: 0 },
      },
      visual: { material: "hedge", scale: { x: 1.2, y: 2.4, z: 6 }, shape: "box" },
    }) as CourseDocument["objects"][number];
  const whole = structuredClone(
    createCourseHedgeGeometry(withObjects(hedge("a"), hedge("b"))),
  );
  // Two others' hedges take the cache, so these start over.
  for (const id of ["c", "d"]) createCourseHedgeGeometry(withObjects(hedge(id)));
  let slices = 0;
  let grown = growCourseHedgeGeometry(withObjects(hedge("a"), hedge("b")), 0);
  while (!grown) {
    slices++;
    grown = growCourseHedgeGeometry(withObjects(hedge("a"), hedge("b")), 0);
  }
  expect(slices).toBeGreaterThan(5);
  expect(grown).toEqual(whole);
  // Whole, they are handed back as they are.
  expect(growCourseHedgeGeometry(withObjects(hedge("a"), hedge("b")), 0)).toBe(grown);
});

test("hedge boxes whose ends meet grow as one hedge: a slot cut through its foot keeps its opening clear, its sides and roof cut flat", () => {
  // A hedge 0.6 m thick and 1 m high, a slot 1.8 m wide and 0.45 m high
  // through its foot, the hedge over the slot its own box.
  const SLOT = { x: [4, 5.8], top: 0.45 };
  const hedge = (id: string, x: number[], y: number[]) =>
    ({
      id,
      transform: { position: { x: (x[0]! + x[1]!) / 2, y: (y[0]! + y[1]!) / 2, z: 2.3 }, rotation: { x: 0, y: 0, z: 0 } },
      visual: { material: "hedge", scale: { x: x[1]! - x[0]!, y: y[1]! - y[0]!, z: 0.6 }, shape: "box" },
    }) as CourseDocument["objects"][number];
  const boxes = [hedge("west", [-2, SLOT.x[0]!], [0, 1]), hedge("over", SLOT.x, [SLOT.top, 1]), hedge("east", [SLOT.x[1]!, 8], [0, 1])];
  const joins = getCourseHedgeJoins(boxes as never);
  expect(joins.get("west")?.ends).toEqual([expect.closeTo(SLOT.top, 9), null, null, null]);
  expect(joins.get("east")?.ends).toEqual([null, expect.closeTo(SLOT.top, 9), null, null]);
  expect(joins.get("over")?.ends).toEqual([0, 0, null, null]);
  expect(joins.get("over")?.drop).toBeCloseTo(SLOT.top, 9);
  // Nothing of its leaves in the slot's opening but a ragged fringe under
  // its cut, at most 7 cm deep (the opening is 0.45 m, its leaves kept
  // above 0.38 m), and its leafy sides standing at most 4 cm proud of their
  // cuts; and plenty over it.
  const leaves = createCourseHedgeGeometry(withObjects(...boxes));
  let inSlot = 0;
  let fringe = 0;
  let sides = 0;
  let over = 0;
  for (let index = 0; index < leaves.positions.length; index += 3) {
    const [x, y] = [leaves.positions[index]!, leaves.positions[index + 1]!];
    if (y < SLOT.top - 0.07 && Math.min(Math.abs(x - SLOT.x[0]!), Math.abs(x - SLOT.x[1]!)) < 0.04) sides += 1;
    if (x > SLOT.x[0]! + 1e-6 && x < SLOT.x[1]! - 1e-6) {
      const proud = Math.min(x - SLOT.x[0]!, SLOT.x[1]! - x);
      if (y < SLOT.top - 0.07 - 1e-6) {
        if (proud > 0.04 + 1e-6) inSlot += 1;
      }
      else if (y < SLOT.top - 0.005) fringe += 1;
      else over += 1;
    }
  }
  expect(inSlot).toBe(0);
  expect(fringe).toBeGreaterThan(20);
  expect(sides).toBeGreaterThan(40);
  expect(over).toBeGreaterThan(100);
  // The cores: the box over the slot's closed 3 cm over the slot's top,
  // behind its lowest boughs, nothing below it; each side of the slot closed
  // within 2 cm of it.
  const core = (box: (typeof boxes)[number]) => {
    const { scale } = box.visual as { scale: { x: number; y: number; z: number } };
    const geometry = createCourseHedgeCoreGeometry(scale, joins.get(box.id));
    const { position } = box.transform;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let index = 0; index < geometry.positions.length; index += 3) {
      xs.push(position.x + geometry.positions[index]! * scale.x);
      ys.push(position.y + geometry.positions[index + 1]! * scale.y);
    }
    return { x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)] };
  };
  expect(core(boxes[1]!).y[0]).toBeCloseTo(SLOT.top + 0.03, 9);
  // Its leaves alone never close against the light beyond (alpha-to-
  // coverage drops the same samples in each layer), so its core is whole:
  // its sides never cross, each staying on its own side of the middle, and
  // between its ends it stands higher than its neighbours' cores, under
  // its clipped top.
  const overCore = createCourseHedgeCoreGeometry((boxes[1]!.visual as { scale: { x: number; y: number; z: number } }).scale, joins.get("over"));
  let faces = 0;
  for (let index = 0; index < overCore.positions.length; index += 3) {
    const [z, ny, nz] = [overCore.positions[index + 2]!, overCore.normals[index + 1]!, overCore.normals[index + 2]!];
    if (Math.abs(ny) > 0.99 || Math.abs(nz) < 0.05) continue;
    faces += 1;
    expect(z * nz, "a side's vertex on its own side").toBeGreaterThan(0);
  }
  expect(faces).toBeGreaterThan(20);
  expect(core(boxes[1]!).y[1]).toBeGreaterThan(Math.max(core(boxes[0]!).y[1], core(boxes[2]!).y[1]) + 0.03);
  expect(core(boxes[1]!).y[1]).toBeLessThan(1 - 0.05);
  expect(core(boxes[1]!).x).toEqual([expect.closeTo(SLOT.x[0]!, 9), expect.closeTo(SLOT.x[1]!, 9)]);
  expect(SLOT.x[0]! - core(boxes[0]!).x[1]).toBeLessThanOrEqual(0.02 + 1e-9);
  expect(core(boxes[0]!).x[1]).toBeLessThanOrEqual(SLOT.x[0]! + 1e-9);
  expect(core(boxes[2]!).x[0] - SLOT.x[1]!).toBeLessThanOrEqual(0.02 + 1e-9);
  expect(core(boxes[2]!).x[0]).toBeGreaterThanOrEqual(SLOT.x[1]! - 1e-9);
  // A hedge that meets another only at its side, as at a corner, is drawn
  // as it always was.
  // Nor are two whose ends meet at different heights.
  expect(getCourseHedgeJoins([hedge("a", [0, 4], [0, 1]), hedge("b", [4, 8], [0, 2])] as never).size).toBe(0);
  expect(getCourseHedgeJoins([hedge("a", [0, 4], [0, 1]), { ...hedge("b", [4, 4.6], [0, 1]), visual: { material: "hedge", shape: "box", scale: { x: 0.6, y: 1, z: 3 } } }] as never).size).toBe(0);
  // Ends that meet within a layout's rounding (a twentieth of a millimeter)
  // join; ends a millimeter apart do not.
  expect(getCourseHedgeJoins([hedge("a", [0, 4], [0, 1]), hedge("b", [4.00005, 8], [0, 1])] as never).size).toBe(2);
  expect(getCourseHedgeJoins([hedge("a", [0, 4], [0, 1]), hedge("b", [4.001, 8], [0, 1])] as never).size).toBe(0);
});

test("Longeron Crossing's hedge slot keeps its real leaves clear of a kart: none below 0.38 m across its driven middle, and its cut sides at most 4 cm proud", () => {
  // The slot under yard-hedge-over-slot-privet, x 148.6 to 150.4, through
  // the hedge's 0.6 m (z 25.26 to 25.86) and the leaves standing out of it.
  // Its driven middle is the opening less 5 cm a side, 1.7 m: the cut sides'
  // sprays stand up to 4 cm into it, and a centimeter more is margin.
  const SLOT = { x: [148.6, 150.4], z: [24.9, 26.2], clear: 0.38, proud: 0.04 };
  const { positions } = createCourseHedgeGeometry(LONGERON_CROSSING_DOCUMENT);
  let middle = 0;
  let proud = 0;
  let above = 0;
  for (let index = 0; index < positions.length; index += 3) {
    const [x, y, z] = [positions[index]!, positions[index + 1]!, positions[index + 2]!];
    if (z < SLOT.z[0]! || z > SLOT.z[1]! || x <= SLOT.x[0]! || x >= SLOT.x[1]!) continue;
    const into = Math.min(x - SLOT.x[0]!, SLOT.x[1]! - x);
    if (y >= SLOT.clear) above += 1;
    else if (into > SLOT.proud + 0.01) middle += 1;
    else if (into > SLOT.proud + 1e-6) proud += 1;
  }
  expect(middle).toBe(0);
  expect(proud).toBe(0);
  // The hedge over it is still leafy.
  expect(above).toBeGreaterThan(500);
});

test("a hedge's cut ends and cut underside show their cut stems, pale wood flush with the cut over the dark inside, nothing past the cut, and none where hedges meet no other", () => {
  expect(createCourseHedgeCutGeometry(FALLS_VIEW_PARK_DOCUMENT).indices).toHaveLength(0);
  expect(createCourseHedgeCutGeometry(withObjects(bed)).indices).toHaveLength(0);
  // Longeron Crossing's yard hedge: its slot's two cut sides, x 148.6 and
  // 150.4, below the slot's top, and its roof, the cut underside of the box
  // over it, within the hedge's thickness.
  const cuts = createCourseHedgeCutGeometry(LONGERON_CROSSING_DOCUMENT);
  expect(cuts.indices.length).toBeGreaterThan(0);
  const [west, east, top, z] = [148.6, 150.4, 0.45, [25.26, 25.86]] as const;
  let pale = 0;
  let roof = 0;
  let paleRoof = 0;
  for (let index = 0; index < cuts.positions.length; index += 3) {
    const [x, y, depth] = [cuts.positions[index]!, cuts.positions[index + 1]!, cuts.positions[index + 2]!];
    expect(depth).toBeGreaterThan(z[0]);
    expect(depth).toBeLessThan(z[1]);
    if (y > top + 1e-6) {
      // The roof: behind the cut by no more than the dark inside's setback,
      // between the slot's sides.
      expect(x).toBeGreaterThanOrEqual(west - 1e-9);
      expect(x).toBeLessThanOrEqual(east + 1e-9);
      expect(y).toBeLessThanOrEqual(top + 0.02 + 1e-9);
      roof += 1;
      if (cuts.colors![(index / 3) * 4]! > 0.3) paleRoof += 1;
      continue;
    }
    const side = Math.abs(x - west) < Math.abs(x - east) ? west - x : x - east;
    // Behind the cut by no more than the dark inside's setback, never past it.
    expect(side).toBeGreaterThanOrEqual(0);
    expect(side).toBeLessThanOrEqual(0.02 + 1e-9);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(top + 1e-9);
    if (cuts.colors![(index / 3) * 4]! > 0.3) pale += 1;
  }
  // Pale sawn ends on both sides, some 2 cm across or more, and across the
  // roof.
  expect(pale).toBeGreaterThan(100);
  expect(roof).toBeGreaterThan(100);
  expect(paleRoof).toBeGreaterThan(100);
  const xs = new Set<number>();
  for (let index = 0; index < cuts.positions.length; index += 3) {
    const x = cuts.positions[index]!;
    if (cuts.colors![(index / 3) * 4]! > 0.3 && cuts.positions[index + 1]! <= top + 1e-6) xs.add(Math.round(x * 10));
  }
  expect(xs.size).toBe(2);
});

test("a low hedge is drawn full: smaller boughs, more of them, down to the ground all along, over a core lit as they are whose top rises and dips; a tall one as it always was", () => {
  // Falls View Park's hedges, 2.4 m and 5 m tall, draw exactly as before.
  const park = FALLS_VIEW_PARK_DOCUMENT.objects.filter(isCourseHedge);
  expect(park.some(({ visual }) => isLowCourseHedge(visual.scale))).toBe(false);
  const drawn = JSON.stringify([
    createCourseHedgeGeometry(FALLS_VIEW_PARK_DOCUMENT),
    park.map(({ visual }) => createCourseHedgeCoreGeometry(visual.scale)),
  ]);
  expect(createHash("sha256").update(drawn).digest("hex").slice(0, 16)).toBe("598371eb0a6fed47");
  // A lone privet hedge 1 m high and 0.6 m thick, 6 m long.
  const size = { x: 6, y: 1, z: 0.6 };
  const hedge = {
    id: "privet",
    transform: { position: { x: 0, y: 0.5, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
    visual: { material: "hedge", scale: size, shape: "box" },
  } as CourseDocument["objects"][number];
  expect(isLowCourseHedge(size)).toBe(true);
  const leaves = createCourseHedgeGeometry(withObjects(hedge));
  const sprays = 24 * (2 * size.x * size.y + 2 * size.z * size.y + size.x * size.z);
  // A bough a spray, drawn 1.6 deep, and a course along each side's foot,
  // one every 18 cm.
  const boughs = leaves.indices.length / 6;
  expect(boughs).toBeGreaterThan(1.6 * sprays - 3);
  expect(boughs).toBeLessThan(1.6 * sprays + (2 * (size.x + size.z)) / 0.18 + 3);
  // Its boughs 0.7 the size of a full-size hedge's: at most 0.56 m.
  for (let index = 0; index < leaves.positions.length; index += 12) {
    const corner = (k: number) => leaves.positions.slice(index + 3 * k, index + 3 * k + 3);
    expect(Math.hypot(...corner(1).map((value, axis) => value - corner(0)[axis]!))).toBeLessThanOrEqual(0.56 + 1e-9);
  }
  // Leaves within 3 cm of the ground along every 25 cm of both sides' feet.
  for (const side of [-1, 1]) {
    for (let x = -size.x / 2 + 0.25; x < size.x / 2 - 0.25; x += 0.25) {
      let low = false;
      for (let index = 0; index < leaves.positions.length; index += 3) {
        const [px, py, pz] = leaves.positions.slice(index, index + 3) as [number, number, number];
        if (Math.abs(px - x) < 0.125 && side * pz > 0.1 && py < 0.03) low = true;
      }
      expect(low, `side ${side} at x ${x.toFixed(2)}`).toBe(true);
    }
  }
  // Its core's sides are lit as the boughs are, tipped to the sky; a tall
  // hedge's are not.
  const sides = (scale: typeof size) => {
    const core = createCourseHedgeCoreGeometry(scale);
    const ups: number[] = [];
    // Its normals are the unit box's: back to the world's.
    for (let index = 0; index < core.normals.length; index += 3) {
      const world = [scale.x, scale.y, scale.z].map((value, axis) => core.normals[index + axis]! / value);
      const up = world[1]! / Math.hypot(...world);
      if (Math.abs(up) < 0.99) ups.push(up);
    }
    return ups;
  };
  expect(Math.min(...sides(size))).toBeGreaterThan(0.4);
  expect(Math.max(...sides({ x: 6, y: 2.4, z: 1.2 }))).toBeLessThan(0.2);
  // Its core's top is no straight edge: along it, its ridge rises and dips
  // by several centimetres, and stays inside the leaves.
  const core = createCourseHedgeCoreGeometry(size);
  const ridge = new Map<number, number>();
  for (let index = 0; index < core.positions.length; index += 3) {
    const x = Math.round(core.positions[index]! * size.x * 100);
    ridge.set(x, Math.max(ridge.get(x) ?? -Infinity, core.positions[index + 1]! * size.y));
  }
  const tops = [...ridge.values()];
  expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(0.04);
  expect(Math.max(...tops)).toBeLessThan(size.y / 2 - 0.1);
});

test("a low, thin, or turned hedge keeps its boughs to its box", () => {
  for (const [x, y, z] of [
    [1.2, 0.4, 3],
    [1.2, 0.1, 6],
    [0.3, 2.4, 3],
    [0.3, 0.3, 2],
    [6, 5, 1.2],
  ] as const) {
    const hedge = {
      id: `hedge-${x}-${y}-${z}`,
      transform: {
        position: { x: 20, y: 3 + y / 2, z: -7 },
        rotation: { x: 0, y: 30, z: 0 },
      },
      visual: { material: "hedge", scale: { x, y, z }, shape: "box" },
    } as CourseDocument["objects"][number];
    const leaves = createCourseHedgeGeometry(withObjects(hedge));
    expect(leaves.indices.length).toBeGreaterThan(0);
    const cos = Math.cos(Math.PI / 6);
    const sin = Math.sin(Math.PI / 6);
    let outside = 0;
    let below = 0;
    for (let index = 0; index < leaves.positions.length; index += 3) {
      // Back into the hedge's own frame, about its box's centre.
      const dx = leaves.positions[index]! - 20;
      const dz = leaves.positions[index + 2]! + 7;
      const up = leaves.positions[index + 1]! - 3;
      outside = Math.max(
        outside,
        Math.abs(dx * cos - dz * sin) - x / 2,
        Math.abs(dx * sin + dz * cos) - z / 2,
        up - y,
      );
      below = Math.max(below, -up);
      expect(Math.hypot(...leaves.normals.slice(index, index + 3))).toBeCloseTo(1, 5);
    }
    expect(outside, hedge.id).toBeLessThan(0.07);
    // A hanging bough's tip reaches below the foot by up to 35% of its
    // length, which is at most 0.8 m on a full-size hedge and less on a
    // smaller one.
    const thin = Math.min(x, z);
    expect(below, hedge.id).toBeLessThan(0.28 * Math.min(1, thin / 0.6, y) + 1e-9);
    // Its core keeps some width at its top, and is narrower there than at
    // its foot.
    const core = createCourseHedgeCoreGeometry({ x, y, z });
    const axis = x <= z ? 0 : 2;
    let foot = 0;
    let head = 0;
    for (let index = 0; index < core.positions.length; index += 3) {
      const across = Math.abs(core.positions[index + axis]!) * thin;
      if (core.positions[index + 1]! < 0) foot = Math.max(foot, across);
      else head = Math.max(head, across);
    }
    expect(head, hedge.id).toBeGreaterThan(0);
    expect(head, hedge.id).toBeLessThan(foot);
  }
});

test("the hedge spray limit counts a low hedge by the boughs it draws: a counted spray is half a bough, low or tall", () => {
  // Falls View Park's tall hedges count as they always did.
  expect(countCourseHedgeSprays(FALLS_VIEW_PARK_DOCUMENT)).toBe(29_940);
  for (const document of [FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT]) {
    const counted = countCourseHedgeSprays(document);
    const boughs = createCourseHedgeGeometry(document).positions.length / 12;
    expect(counted).toBeLessThanOrEqual(COURSE_HEDGE_SPRAY_LIMIT);
    expect(boughs / counted).toBeGreaterThan(0.45);
    expect(boughs / counted).toBeLessThan(0.55);
  }
  // A low box counts 3.6 times a tall one of the same faces would.
  const low = { visual: { material: "hedge", scale: { x: 4, y: 1, z: 0.6 }, shape: "box" } };
  // Its faces' sprays, 24 to a square metre, each face's rounded.
  const sprays = 96 + 96 + 14 + 14 + 58;
  expect(countCourseHedgeSprays({ objects: [low] })).toBe(Math.round(sprays * 3.6));
});

test("a stored course with low hedges still loads, counted as it was saved; a save weighs them", () => {
  // Inside the limit with every hedge counted as a tall one, as before low
  // hedges had their own look, and over it once the low one is weighted.
  const stored = structuredClone(FALLS_VIEW_PARK_DOCUMENT);
  const hedge = structuredClone(stored.objects.find((object) => object.visual.material === "hedge")!);
  hedge.id = "low-hedge";
  hedge.visual = { material: "hedge", scale: { x: 50, y: 1, z: 1 }, shape: "box" };
  if (hedge.collision?.shape === "box") hedge.collision.halfExtents = { x: 25, y: 0.5, z: 0.5 };
  stored.objects.push(hedge);
  expect(countCourseHedgeSprays(stored, 1)).toBeLessThanOrEqual(COURSE_HEDGE_SPRAY_LIMIT);
  expect(countCourseHedgeSprays(stored)).toBeGreaterThan(COURSE_HEDGE_SPRAY_LIMIT);
  expect(() => parseCourseDocument(stored)).not.toThrow();
  expect(() => assertCourseHedgesWithinLimit(stored)).toThrow("hedges are too large");
  expect(() => assertCourseHedgesWithinLimit(FALLS_VIEW_PARK_DOCUMENT)).not.toThrow();
});

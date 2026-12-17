import { expect, test } from "@playwright/test";

import { createCourseFenceGeometry, FENCE_PIECE_CODE, getCourseFencePiece } from "../src/game/course/course-fence";

import {
  COURSE_ASPHALT_COLOR,
  COURSE_EDITOR_CAMERA_NEAR_CLIP,
  COURSE_FLAG_SIZE,
  drawsCourseAsphaltUnlayered,
  drawsCourseFlags,
  drawsCourseGrassUnlayered,
  drawsCourseGroundTopOnly,
  drawsCourseTopFaceOnly,
  getCourseSurfaceLayerDepthBias,
  getCourseSurfaceLayerSlopeDepthBias,
  isCourseBaseGround,
} from "../src/game/course/course-visual-policy";

test("orders coplanar surface layers above the unbiased base ground", () => {
  const layers = [
    "asphalt",
    "ground",
    "line",
    "tireMark",
    "contactShadow",
  ] as const;
  for (const getBias of [
    getCourseSurfaceLayerDepthBias,
    getCourseSurfaceLayerSlopeDepthBias,
  ]) {
    const order = [0, ...layers.map((layer) => getBias(layer))];
    order.slice(1).forEach((bias, index) => {
      expect(bias).toBeLessThan(order[index]);
    });
  }
  // Within a pixel or two of slope, so paint cannot show through a ramp's toe.
  expect(getCourseSurfaceLayerSlopeDepthBias("line")).toBeGreaterThanOrEqual(
    -1.5,
  );
});

test("reserves enough course-editor depth precision for distant surfaces", () => {
  expect(COURSE_EDITOR_CAMERA_NEAR_CLIP).toBe(0.5);
});

test("treats only the ground object as the base ground", () => {
  expect(isCourseBaseGround("ground", "ground")).toBe(true);
  expect(isCourseBaseGround("ground", "course-inner-straight")).toBe(false);
  expect(isCourseBaseGround("asphalt", "ground")).toBe(false);
});

test("draws solid earthworks, unlike thin grass layers, without layer bias", () => {
  const grass = (
    id: string,
    material: "asphalt" | "lawn" | "verge",
    thickness: number,
    tilt = 0,
  ) => ({
    id,
    transform: { rotation: { x: tilt, z: 0 } },
    visual: { material, scale: { y: thickness } },
  });
  // The base ground and a berm's thick lawn slabs, level or sloping.
  expect(drawsCourseGrassUnlayered(grass("ground", "lawn", 0.1))).toBe(true);
  expect(drawsCourseGrassUnlayered(grass("berm-crest", "lawn", 0.65))).toBe(
    true,
  );
  expect(
    drawsCourseGrassUnlayered(grass("berm-slope", "lawn", 0.8, -26.6)),
  ).toBe(true);
  // Thin grass layers keep their order above the ground; asphalt is not grass.
  expect(drawsCourseGrassUnlayered(grass("infield", "lawn", 0.002))).toBe(
    false,
  );
  expect(drawsCourseGrassUnlayered(grass("verge", "verge", 0.002))).toBe(false);
  expect(drawsCourseGrassUnlayered(grass("deck", "asphalt", 0.3))).toBe(false);
});

test("draws solid and sloping asphalt decks without a layer bias", () => {
  const deck = (material: "asphalt" | "lawn", thickness: number, tilt = 0) => ({
    id: "deck",
    transform: { rotation: { x: tilt, z: 0 } },
    visual: { material, scale: { y: thickness } },
  });
  // A levee's road and its climb, solid or thin, draw unbiased.
  expect(drawsCourseAsphaltUnlayered(deck("asphalt", 0.1))).toBe(true);
  expect(drawsCourseAsphaltUnlayered(deck("asphalt", 0.3, 9.5))).toBe(true);
  expect(drawsCourseAsphaltUnlayered(deck("asphalt", 0.002, 9.5))).toBe(true);
  // Road surfacing on the ground keeps its layer; grass is not asphalt.
  expect(drawsCourseAsphaltUnlayered(deck("asphalt", 0.002))).toBe(false);
  expect(drawsCourseAsphaltUnlayered(deck("lawn", 0.65))).toBe(false);
});

test("keeps the asphalt visibly lighter than near-black kart tires", () => {
  expect(COURSE_ASPHALT_COLOR).toEqual([0.34, 0.37, 0.39]);
  expect(Math.min(...COURSE_ASPHALT_COLOR)).toBeGreaterThan(0.1);
});

test("flags only a village's level, plain concrete on the ground outdoors", () => {
  const paving = (
    changes: {
      bevel?: number;
      indoors?: true;
      kit?: string;
      material?: "concrete" | "kerb";
      raised?: number;
      sign?: object;
      tilt?: number;
    } = {},
  ) => ({
    indoors: changes.indoors,
    kit: changes.kit,
    sign: changes.sign,
    transform: { position: { y: 0.002 + (changes.raised ?? 0) }, rotation: { x: changes.tilt ?? 0, z: 0 } },
    visual: { bevel: changes.bevel, material: changes.material ?? "concrete", scale: { y: 0.004 }, shape: "box" },
  });
  expect(COURSE_FLAG_SIZE).toBe(0.6);
  expect(drawsCourseFlags(paving(), true)).toBe(true);
  // A park's concrete keeps its finish.
  expect(drawsCourseFlags(paving(), false)).toBe(false);
  expect(drawsCourseFlags(paving({ indoors: true }), true)).toBe(false);
  // A floor laid on a building's raised slab is not the village's ground.
  expect(drawsCourseFlags(paving({ raised: 0.15 }), true)).toBe(false);
  expect(drawsCourseFlags(paving({ tilt: 5 }), true)).toBe(false);
  expect(drawsCourseFlags(paving({ bevel: 0.01 }), true)).toBe(false);
  expect(drawsCourseFlags(paving({ kit: "hall" }), true)).toBe(false);
  expect(drawsCourseFlags(paving({ sign: {} }), true)).toBe(false);
  expect(drawsCourseFlags(paving({ material: "kerb" }), true)).toBe(false);
});

test("draws a village's ground slabs by their top faces only", () => {
  const slab = (changes: { bevel?: number; category?: string; indoors?: true; tilt?: number; top?: number } = {}) => ({
    category: changes.category ?? "surface",
    indoors: changes.indoors,
    transform: { position: { y: (changes.top ?? 0) - 0.25 }, rotation: { x: changes.tilt ?? 0, z: 0 } },
    visual: { bevel: changes.bevel, scale: { y: 0.5 }, shape: "box" },
  });
  expect(drawsCourseGroundTopOnly(slab(), true)).toBe(true);
  // A park's ground keeps its sides, which a stream's banks show.
  expect(drawsCourseGroundTopOnly(slab(), false)).toBe(false);
  // A raised floor, a ramp, a block standing in the ground, and a floor indoors do too.
  expect(drawsCourseGroundTopOnly(slab({ top: 0.15 }), true)).toBe(false);
  expect(drawsCourseGroundTopOnly(slab({ tilt: 5 }), true)).toBe(false);
  expect(drawsCourseGroundTopOnly(slab({ category: "obstacle" }), true)).toBe(false);
  expect(drawsCourseGroundTopOnly(slab({ bevel: 0.01 }), true)).toBe(false);
  expect(drawsCourseGroundTopOnly(slab({ indoors: true }), true)).toBe(false);
});

test("draws thin layers of earth and soil by their top faces only", () => {
  const layer = (material: "earth" | "mulch" | "timber", thickness: number) => ({
    id: "layer",
    transform: { rotation: { x: 0, z: 0 } },
    visual: { material, scale: { y: thickness } },
  });
  // A play area's earth, or soil spread in a thin layer, laid on the ground.
  for (const material of ["earth", "mulch"] as const) {
    expect(drawsCourseTopFaceOnly(layer(material, 0.004))).toBe(true);
    // The playground's floor and a nursery's beds are solid.
    expect(drawsCourseTopFaceOnly(layer(material, 0.5))).toBe(false);
  }
  expect(drawsCourseTopFaceOnly(layer("timber", 0.004))).toBe(false);
});

test("a board fence's pieces are told apart by size, and each is a unit box wound outward whose second UVs say what it is and which way it runs", () => {
  // A run, a post, a corner post, a capping rail, a gate's leaf.
  expect(getCourseFencePiece({ x: 0.1, y: 1.6, z: 40.4 })).toBe("run");
  expect(getCourseFencePiece({ x: 2.5, y: 1.6, z: 0.1 })).toBe("run");
  expect(getCourseFencePiece({ x: 0.116, y: 1.68, z: 0.1 })).toBe("post");
  expect(getCourseFencePiece({ x: 0.116, y: 1.68, z: 0.116 })).toBe("post");
  expect(getCourseFencePiece({ x: 0.14, y: 0.04, z: 5.8 })).toBe("capping");
  expect(getCourseFencePiece({ x: 0.1, y: 1.6, z: 1.47 })).toBe("leaf");
  for (const [scale, rotation, code, alongZ] of [
    [{ x: 0.1, y: 1.6, z: 40.4 }, { x: 0, y: 0, z: 0 }, FENCE_PIECE_CODE.run, 1],
    [{ x: 14.5, y: 0.04, z: 0.14 }, { x: 0, y: 0, z: 0 }, FENCE_PIECE_CODE.capping, 0],
    [{ x: 0.116, y: 1.68, z: 0.1 }, { x: 0, y: 0, z: 0 }, FENCE_PIECE_CODE.post, 0],
    // A leaf turned 10 degrees off its fence still runs along z.
    [{ x: 0.1, y: 1.6, z: 1.47 }, { x: 0, y: 10, z: 0 }, FENCE_PIECE_CODE.leaf, 1],
    // Turned square to it, along x.
    [{ x: 0.1, y: 1.6, z: 1.47 }, { x: 0, y: 90, z: 0 }, FENCE_PIECE_CODE.leaf, 0],
  ] as const) {
    const geometry = createCourseFenceGeometry(scale, rotation);
    expect(geometry.positions.length).toBe(24 * 3);
    expect(geometry.uvs.length).toBe(24 * 2);
    expect(geometry.indices.length).toBe(36);
    for (let vertex = 0; vertex < 24; vertex += 1) {
      expect(geometry.uvs1.slice(vertex * 2, vertex * 2 + 2)).toEqual([code, alongZ]);
      for (let axis = 0; axis < 3; axis += 1) expect(Math.abs(geometry.positions[vertex * 3 + axis]!)).toBe(0.5);
    }
    // Each triangle faces its normal, out of the box.
    for (let index = 0; index < 36; index += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => geometry.indices[index + corner]!);
      const p = (vertex: number) => [0, 1, 2].map((axis) => geometry.positions[vertex * 3 + axis]!);
      const [pa, pb, pc] = [p(a!), p(b!), p(c!)];
      const u = pb.map((value, axis) => value - pa[axis]!);
      const v = pc.map((value, axis) => value - pa[axis]!);
      const facing = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      const normal = [0, 1, 2].map((axis) => geometry.normals[a! * 3 + axis]!);
      expect(facing.reduce((sum, value, axis) => sum + value * normal[axis]!, 0)).toBeGreaterThan(0);
      expect(normal.reduce((sum, value, axis) => sum + value * pa[axis]!, 0)).toBeCloseTo(0.5, 9);
    }
  }
});

import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { type CourseDocument, FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { finishSteps } from "../src/game/runtime/frame-jobs";
import { buildInSteps, buildRoad, walk, withRace, type World } from "./helpers/course-race";

// A course worked out on the road to it (course-prepare.ts), then built: it
// is to be the very course it would have been.

/** Keeps account of the pictures made on a device, and gives what is on it at any time: each buffer, and each picture worked out as numbers, by a hash of all that is in it, in no order. */
function watchContents(app: pc.Application) {
  type Picture = { _levels: unknown[]; device: unknown; name: string };
  type Buffers = Set<{ format: { renderingHash: number } | number; storage: ArrayBuffer }>;
  const device = app.graphicsDevice as unknown as { buffers: Buffers; createTextureImpl: (picture: Picture) => unknown };
  const pictures: Picture[] = [];
  const make = device.createTextureImpl;
  device.createTextureImpl = (picture) => {
    pictures.push(picture);
    return make.call(device, picture);
  };
  const hash = (data: ArrayBuffer | ArrayBufferView) => createHash("sha1").update(ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data)).digest("hex");
  return () => ({
    pixels: pictures.filter((picture) => picture.device).flatMap(({ _levels, name }) => _levels.map((level, k) => `${name} ${k} ${ArrayBuffer.isView(level) ? hash(level) : "drawn"}`)).sort(),
    shapes: [...device.buffers].map(({ format, storage }) => `${typeof format === "number" ? `index ${format}` : `vertex ${format.renderingHash}`} ${storage.byteLength} ${hash(storage)}`).sort(),
  });
}

/** Works a moment at each thing that is worked out ahead for a course and kept, and says which are whole. */
async function lookAtKept(course: CourseDocument) {
  const { enclosure, objects } = course;
  const { getHabitatLight } = await import("../src/game/enclosure/habitat-light");
  const { getApprovedEnclosure, sceneLux } = await import("../src/game/enclosure/island-three");
  const { growCourseKitGeometry } = await import("../src/game/course/course-building-kit");
  const { getCourseClearingLane, growCourseClearingFence, growCourseClearingGround } = await import("../src/game/course/course-clearing");
  const { growCourseHedgeCutGeometry, growCourseHedgeGeometry } = await import("../src/game/course/course-hedge-geometry");
  const { growCourseInteriorAtlasPixels } = await import("../src/game/course/course-interior");
  const { courseLampLux } = await import("../src/game/course/course-lamps");
  const { growOrchardCards, growOrchardShade, growOrchardTrees } = await import("../src/game/course/course-orchard");
  const { growCourseParkGeometry } = await import("../src/game/course/course-park");
  const { growRoadAhead } = await import("../src/game/course/course-road-plan");
  const { growCourseBicycleGeometry } = await import("../src/game/course/course-trees");
  const light = getHabitatLight(enclosure, courseLampLux(course));
  const lane = getCourseClearingLane(enclosure);
  // The trees first, which the others finish.
  const orchard = { trees: growOrchardTrees, cards: growOrchardCards, shade: growOrchardShade };
  const kept: Record<string, unknown> = {
    bicycles: growCourseBicycleGeometry([course], 0),
    fence: growCourseClearingFence(course, 0),
    ground: growCourseClearingGround(course, 0),
    "habitat light": light.growAtlasPixels(0) || undefined,
    "hedge cuts": growCourseHedgeCutGeometry([course], 0),
    hedges: growCourseHedgeGeometry(course, 0) ?? undefined,
    "interior light": growCourseInteriorAtlasPixels(course, sceneLux(getApprovedEnclosure(enclosure)!), light.adaptation, light.lampsOn, 0),
    kit: growCourseKitGeometry(course, 0) ?? undefined,
    park: growCourseParkGeometry(course, 0) ?? undefined,
    road: growRoadAhead(course, 0) || undefined,
    ...(lane && Object.fromEntries(Object.entries(orchard).map(([name, grow]) => [`orchard ${name}`, grow([enclosure, objects], 0)]))),
  };
  return Object.entries(kept).map(([name, made]) => `${name} ${made === undefined ? "begun" : "whole"}`);
}

/** What a course has none of, and so is whole at once. */
const NONE: Record<string, string[]> = {
  [FALLS_VIEW_PARK_DOCUMENT.courseId]: ["hedge cuts whole"],
  [LONGERON_CROSSING_DOCUMENT.courseId]: ["bicycles whole"],
};

/** Has every store let go of all it keeps: each keeps two courses' at most, so two that no race has take their place. */
async function emptyStores(course: CourseDocument) {
  const { growCourseInteriorAtlasPixels } = await import("../src/game/course/course-interior");
  for (const far of [1000, 2000]) {
    const objects = course.objects.map((object) => ({ ...object, transform: { ...object.transform, position: { ...object.transform.position, x: object.transform.position.x + far } } }));
    await lookAtKept({ ...course, enclosure: { ...course.enclosure, mirrorAngle: course.enclosure.mirrorAngle - far / 1000 }, objects });
  }
  // Known by how bright it is, which those may share.
  for (const lux of [1000, 2000]) growCourseInteriorAtlasPixels(course, lux, 1, 0, 0);
}

for (const [from, to] of [[LONGERON_CROSSING_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT], [FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT]] as const) {
  test(`${to.courseId} is the same built from what was worked out for it ahead`, async () => {
    test.setTimeout(300_000);
    const build = (prepared: boolean) =>
      withRace(async ({ app, dropPipe, kart, keepTexture, links, makeWorld, parts, takeStock }) => {
        const { prepareCourseSteps } = await import("../src/game/course/course-prepare");
        const getContents = watchContents(app);
        const old = makeWorld(from);
        walk(buildInSteps(old, kart));
        await buildRoad(old);
        // As a race has drawn by then.
        app.render();
        if (prepared) {
          const before = takeStock();
          finishSteps(prepareCourseSteps(app, { document: to, parts }, { camera: kart.camera, keepTexture, links }));
          // Nothing of it stands, and what stood is as it was. Only the kept
          // pictures are more, and what the engine keeps with a shader: the
          // light it was made for, which listens for the device's return.
          expect({ ...takeStock(), restored: 0, textures: [] }).toEqual({ ...before, restored: 0, textures: [] });
        }
        // All of it is ready, or none.
        else await emptyStores(to);
        const kept = await lookAtKept(to);
        expect(kept.filter((one) => one.endsWith("begun"))).toEqual(prepared ? [] : kept.filter((one) => !NONE[to.courseId]!.includes(one)));
        const { dropRoadAhead, takeRoadAhead } = await import("../src/game/course/course-road-plan");
        if (!prepared) dropRoadAhead();
        const next: World = makeWorld(to, old.lightNow);
        finishSteps(old.dropSteps());
        walk(buildInSteps(next, kart));
        await buildRoad(next);
        // Its road was taken by the one who laid it.
        expect(takeRoadAhead(to)).toBeNull();
        // In no order: a road's parts come as its models' files do.
        const boxes: string[] = [];
        for (const { meshInstances } of app.scene.layers.layerList) {
          for (const { aabb: { center, halfExtents }, mesh } of meshInstances) boxes.push([mesh.primitive[0]!.count, ...[center, halfExtents].flatMap(({ x, y, z }) => [x, y, z].map((v) => v.toFixed(3)))].join());
        }
        const [contents, stock] = [getContents(), takeStock()];
        dropPipe();
        return { boxes: boxes.sort(), contents, stock: { ...stock, entities: stock.entities.sort(), restored: 0 } };
      }, { pictures: true, view: true });
    const ahead = await build(true);
    const plain = await build(false);
    // All there was to prepare is among what is compared.
    expect(plain.contents.shapes.length).toBeGreaterThan(1000);
    for (const name of ["course-interior-atlas", "habitat-environment-atlas"]) expect(plain.contents.pixels.find((one) => one.startsWith(`${name} 0`))).toMatch(/ [0-9a-f]{40}$/);
    expect(ahead.contents).toEqual(plain.contents);
    expect(ahead.stock).toEqual(plain.stock);
    expect(ahead.boxes).toEqual(plain.boxes);
  });
}

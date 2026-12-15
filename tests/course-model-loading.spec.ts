import { expect, test as base } from "@playwright/test";

import { FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { getCourseModelMesh, loadCourseModelMeshes, needsCourseModelMeshes } from "../src/game/course/course-model-meshes";

// A worker fixture of its own gives this file its own worker, where no other
// spec has loaded the meshes.
const test = base.extend<object, { ownWorker: void }>({
  ownWorker: [async ({}, use) => use(), { scope: "worker" }],
});

test("the modelled meshes load for the course that draws them, before they are read", async () => {
  expect(needsCourseModelMeshes(FALLS_VIEW_PARK_DOCUMENT)).toBe(false);
  expect(needsCourseModelMeshes(LONGERON_CROSSING_DOCUMENT)).toBe(true);
  expect(() => getCourseModelMesh("sack")).toThrow("not loaded");
  await loadCourseModelMeshes();
  expect(getCourseModelMesh("sack").meshes.mineral.indices.length).toBeGreaterThan(0);
});

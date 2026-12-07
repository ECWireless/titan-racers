import { expect, test } from "@playwright/test";

import { loadOfferedCourses } from "../src/server/offered-courses";

const published = async (courseId: string) =>
  courseId === "falls-view-park" ? { courseName: "Falls View Park" } : null;
const failing = async () => {
  throw new Error("database down");
};

test("offers players only the listed courses that are published", async () => {
  expect(await loadOfferedCourses(published, false)).toEqual([
    { courseId: "falls-view-park", name: "Falls View Park" },
  ]);
  // A failed lookup offers nothing rather than an unpublished course.
  await expect(loadOfferedCourses(failing, false)).rejects.toThrow();
});

test("offers a development build every listed course, from its seed if need be", async () => {
  expect(await loadOfferedCourses(published, true)).toEqual([
    { courseId: "falls-view-park", name: "Falls View Park" },
    { courseId: "longeron-crossing", name: "Longeron Crossing" },
  ]);
  expect(
    (await loadOfferedCourses(failing, true)).map(({ courseId }) => courseId),
  ).toEqual(["falls-view-park", "longeron-crossing"]);
});

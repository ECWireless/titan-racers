import { expect, type Locator, type Page, test } from "@playwright/test";

import { getBackRoad } from "../src/game/course/course-back-road";
import { FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { fromPipe, type PipeFrame, toPipe } from "../src/game/course/course-pipe";
import { getRiverRoad } from "../src/game/course/course-river-road";
import type { Vector3 } from "../src/game/enclosure/island-three";
import type { KartDebugPose, KartDebugState } from "../src/game/testing/scene-test-adapter";
import { startSoloRace } from "./helpers/home-flow";

// A solo race driven through the pipe into the other course, and begun again
// from there, as a player does both. Run by playwright.crossing.config.ts,
// whose server has the park's river road open.

const switchBefore = process.env.NEXT_PUBLIC_RIVER_ROAD;
test.beforeAll(() => (process.env.NEXT_PUBLIC_RIVER_ROAD = "1"));
test.afterAll(() => {
  if (switchBefore === undefined) delete process.env.NEXT_PUBLIC_RIVER_ROAD;
  else process.env.NEXT_PUBLIC_RIVER_ROAD = switchBefore;
});

const COURSES = [LONGERON_CROSSING_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT] as const;
const roadOf = (document: (typeof COURSES)[number]) => getBackRoad(document) ?? getRiverRoad(document)!;

const getKart = (canvas: Locator) =>
  canvas.evaluate((element) => new Promise<KartDebugState>((respond) => element.dispatchEvent(new CustomEvent("getKartDebugState", { detail: { respond } }))));

/** Sets the kart down heading along `way`, at `speed` that way, in meters a second. */
const setKart = (canvas: Locator, position: Vector3, way: Vector3, speed: number) =>
  canvas.evaluate((element, pose) => void element.dispatchEvent(new CustomEvent("setKartDebugPose", { detail: { pose } })), {
    linearVelocity: { x: way.x * speed, y: way.y * speed, z: way.z * speed },
    position,
    rotation: { x: 0, y: (Math.atan2(-way.x, -way.z) * 180) / Math.PI, z: 0 },
  } satisfies KartDebugPose);

/** Whether a kart is in the bore of the pipe as it lies in one course's frame. */
const isIn = (frame: PipeFrame, kart: Vector3) => {
  const { x, y, z } = toPipe(frame, kart);
  return Math.hypot(x, y) < 0.9 && z > 1 && z < 125;
};

/** How far a kart stands upright: 1 on its wheels, −1 on its back. */
const getUpright = ({ rotationX, rotationY, rotationZ }: KartDebugState) => {
  const [x, y, z] = [rotationX, rotationY, rotationZ].map((degrees) => (degrees * Math.PI) / 180) as [number, number, number];
  return Math.cos(z) * Math.cos(x) + Math.sin(z) * Math.sin(y) * Math.sin(x);
};

/** Watches for the race's loading screen: how many frames the page drew with it up before the race was ready again. */
const watchLoader = (page: Page) =>
  page.evaluate(() => {
    const seen = { frames: 0 };
    Object.assign(window, { __loader: seen });
    const look = () => {
      if (document.querySelector(".race-loader")) seen.frames += 1;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });

for (const [k, from] of COURSES.entries()) {
  const to = COURSES[1 - k]!;
  test(`a solo kart drives through the pipe from ${from.name} to ${to.name}, and a Restart there brings the first race back behind its loading screen`, async ({ page }) => {
    test.setTimeout(600_000);
    // Nothing is painted, as nothing here is looked at: without a graphics
    // card a frame takes a fifth of a second, and the other course is made
    // ready a few milliseconds a frame. All else goes on as it does.
    await page.addInitScript(() => {
      for (const draw of ["drawArrays", "drawArraysInstanced", "drawElements", "drawElementsInstanced"] as const) WebGL2RenderingContext.prototype[draw] = () => undefined;
    });
    // Both courses as bundled: their routes are answered here. The page's other routes still reach the server.
    await page.route("**/api/courses", (route) => route.fulfill({ json: { courses: COURSES.map(({ courseId, name }) => ({ courseId, name })) } }));
    await page.route("**/api/courses/*/published", (route) => route.fulfill({ json: {}, status: 404 }));
    await page.goto("/");
    await startSoloRace(page, undefined, from.name);
    const canvas = page.getByTestId("solo-time-trial-canvas");
    await expect(canvas).toHaveAttribute("data-scene-ready", "true", { timeout: 120_000 });
    const start = await getKart(canvas);
    await expect(page.getByTestId("race-speed")).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(4_000);

    // By the gate the road is begun; over the race's line it is a free drive, which has the other course fetched.
    const road = roadOf(from);
    const { gate, line } = road.freeDrive;
    const across = road.kind === "lane" ? 0.8 : 0;
    const wayAt = (s: number) => {
      const [here, ahead] = [road.point(s, across), road.point(s + 1, across)];
      return { x: ahead.x - here.x, y: ahead.y - here.y, z: ahead.z - here.z };
    };
    const setOnRoad = (s: number, speed: number) => {
      const { x, y, z } = road.point(s, across);
      return setKart(canvas, { x, y: y + 0.2, z }, wayAt(s), speed);
    };
    await setOnRoad(gate.s + 4, 0);
    await page.waitForTimeout(8_000);
    await setOnRoad(line - 3, 8);
    await page.waitForTimeout(3_000);

    // The screen lets it by once the other course is ready, and not before.
    const { inside } = road.pipe;
    await page.keyboard.down("ArrowUp");
    await expect(async () => {
      if (!isIn(inside, await getKart(canvas))) await setKart(canvas, fromPipe(inside, 0, -0.35, -2), inside.forward, 8);
      await page.waitForTimeout(2_500);
      expect(isIn(inside, await getKart(canvas))).toBe(true);
    }).toPass({ timeout: 240_000 });

    // Past the middle it is in the other course, as it was.
    const there = roadOf(to).pipe.inside;
    await expect.poll(async () => isIn(there, await getKart(canvas)), { timeout: 120_000 }).toBe(true);
    await page.keyboard.up("ArrowUp");
    expect(getUpright(await getKart(canvas))).toBeGreaterThan(0.9);

    await page.keyboard.press("Escape");
    await watchLoader(page);
    await page.getByRole("button", { name: "Restart" }).click();
    await expect(canvas).not.toHaveAttribute("data-scene-ready", "true");
    await expect(canvas).toHaveAttribute("data-scene-ready", "true", { timeout: 120_000 });
    expect(await page.evaluate(() => (window as unknown as { __loader: { frames: number } }).__loader.frames)).toBeGreaterThan(1);
    const again = await getKart(canvas);
    expect(Math.hypot(again.x - start.x, again.y - start.y, again.z - start.z)).toBeLessThan(0.3);
  });
}

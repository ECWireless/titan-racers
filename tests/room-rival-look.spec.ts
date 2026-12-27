import { expect, test } from "@playwright/test";

import { createRivalLooks, type RivalSight } from "../src/game/room/rival-look";

// Whether a room's rival is drawn, solid or see-through, on board and off.

const NEAR: RivalSight = { gap: 0.1, goingIn: false, onBoard: true, outOfTouch: false, where: "open" };

test("a rival is see-through while it is out of touch, but solid in the pipe and as it goes in", () => {
  const look = createRivalLooks({ fade: 0.3, show: 0.4 });
  const isSeeThrough = (sight: Partial<RivalSight>) => look("p2", { ...NEAR, onBoard: false, ...sight }).seeThrough;
  expect(isSeeThrough({})).toBe(false);
  expect(isSeeThrough({ outOfTouch: true })).toBe(true);
  expect(isSeeThrough({ outOfTouch: true, where: "pipe" })).toBe(false);
  expect(isSeeThrough({ goingIn: true, outOfTouch: true })).toBe(false);
});

test("on board, a rival that may pass through this kart is not drawn at the lens, in the pipe as out of it", () => {
  for (const sight of [{ outOfTouch: true }, { outOfTouch: true, where: "pipe" }, { where: "pipe" }, { goingIn: true, outOfTouch: true }] satisfies Array<Partial<RivalSight>>) {
    const look = createRivalLooks({ fade: 0.3, show: 0.4 });
    const isFaded = (gap: number, more: Partial<RivalSight> = {}) => look("p2", { ...NEAR, ...sight, gap, ...more }).faded;
    // Through this kart and on: gone within the one, back past the other, and as it was between.
    expect([0.5, 0.35, 0.29, 0.05, 0.29, 0.35, 0.41, 0.35].map((gap) => isFaded(gap))).toEqual([false, false, true, true, true, true, false, false]);
    // From the chase view it is in no one's way.
    isFaded(0.1);
    expect(isFaded(0.1, { onBoard: false })).toBe(false);
    // Nor is one not drawn at all still faded when it is seen again.
    isFaded(0.1);
    expect(isFaded(Infinity, { where: null })).toBe(false);
    expect(isFaded(0.35)).toBe(false);
  }
});

test("one in touch in the open is always drawn, and each rival fades by itself", () => {
  const look = createRivalLooks({ fade: 0.3, show: 0.4 });
  expect(look("p2", NEAR).faded).toBe(false);
  expect(look("p3", { ...NEAR, where: "pipe" }).faded).toBe(true);
  expect(look("p2", { ...NEAR, gap: 0.35, where: "pipe" }).faded).toBe(false);
  expect(look("p3", { ...NEAR, gap: 0.35, where: "pipe" }).faded).toBe(true);
});

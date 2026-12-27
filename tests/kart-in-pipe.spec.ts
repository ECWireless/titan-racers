import { expect, test } from "@playwright/test";

import { fromPipe, PIPE_CHANGE, PIPE_INSIDE, pipeEnd } from "../src/game/course/course-pipe";
import { createKartInPipe } from "../src/game/course/kart-in-pipe";
import type { Vector3 } from "../src/game/enclosure/island-three";

// What a race does with its kart in the pipe each step (kart-in-pipe.ts), on
// a pipe that lies along z from the origin, and a crossing that says only
// whether the courses are being changed.

const frame = { forward: { x: 0, y: 0, z: 1 }, origin: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } };
const at = (z: number) => fromPipe(frame, 0, -0.4, z);

function setting() {
  const told: string[] = [];
  const crossing = {
    between: false,
    keepSide: (depth: number, z: number) => Math.min(z, depth + 1),
    setDown: (depth: number | null) => told.push(`down ${depth}`),
    step: (depth: number | null) => told.push(`step ${depth}`),
  };
  const place = (position: Vector3) => {
    pipe.kartDepth = position.z;
    return position.z > 0;
  };
  const pipe = {
    cameraIn: false,
    get end() {
      return pipeEnd(this.sections);
    },
    frame,
    holdKart: place,
    kartDepth: 0,
    sections: PIPE_INSIDE.sections as number,
    setKart: place,
    setSections(count: number) {
      this.sections = count;
    },
  };
  return { crossing, inPipe: createKartInPipe({ crossing: () => crossing, pipe: () => pipe }), pipe, told };
}

test("a kart in the pipe is known to be, passes its markers, and is reset to the last on its own side", () => {
  const { inPipe, told } = setting();
  expect(inPipe.step(at(-1), at(-0.5), at(9))).toBeNull();
  expect([inPipe.depth, inPipe.inside, inPipe.getResetPlace()]).toEqual([null, false, null]);
  for (let z = -0.5; z < 20; z += 0.5) inPipe.step(at(z), at(z + 0.5), null);
  expect(inPipe.depth).toBe(20);
  const { way, z } = inPipe.marker!;
  expect(way).toBe(1);
  expect(z).toBeLessThanOrEqual(20);
  // Never across the middle, which would change the course.
  expect(inPipe.getResetPlace()).toEqual({ way: 1, z: Math.min(z, 21) });
  inPipe.setDown(at(4));
  expect([inPipe.depth, inPipe.marker]).toEqual([4, { way, z }]);
  // Out of it nothing of this is left.
  inPipe.setDown(at(-3));
  expect([inPipe.depth, inPipe.marker, told.at(-1)]).toEqual([null, null, "down null"]);
});

test("while the courses change the far end is kept ahead, and the kart is held back only at an end", () => {
  const { crossing, inPipe, pipe } = setting();
  const fast = { x: 0.2, y: 0, z: 13 };
  const { sections } = pipe;
  const z = pipe.end - 20;
  expect(inPipe.step(at(z - 0.1), at(z), fast)).toBeNull();
  expect(pipe.sections).toBe(sections);
  crossing.between = true;
  inPipe.step(at(z - 0.1), at(z), fast);
  expect(pipe.sections).toBeGreaterThan(sections);
  expect(pipe.end - z).toBeGreaterThanOrEqual(PIPE_CHANGE.clear);
  // At the last end there can be, eased along the pipe and not across it.
  pipe.setSections(PIPE_CHANGE.most);
  const near = pipe.end - PIPE_INSIDE.stop - 1;
  const held = inPipe.step(at(near - 0.1), at(near), fast)!;
  expect(held.x).toBe(0.2);
  expect(held.z).toBeLessThan(6);
  // Out again, what was put on comes off, once no camera is in there either.
  pipe.cameraIn = true;
  inPipe.step(at(1), at(-1), fast);
  expect(pipe.sections).toBe(PIPE_CHANGE.most);
  pipe.cameraIn = false;
  inPipe.step(at(-1), at(-1.1), fast);
  expect(pipe.sections).toBe(PIPE_INSIDE.sections);
});

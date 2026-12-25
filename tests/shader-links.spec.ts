import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { createShaderLinks } from "../src/game/render/shader-links";

// Which shaders are let link while the race goes on (shader-links.ts), on a
// device that keeps what it was asked.

type Shader = pc.Shader & { failed: boolean; ready: boolean };
const makeShader = (state: Partial<Shader> = {}) => ({ failed: false, ready: false, ...state }) as Shader;
const makeFinish = (...shaders: Shader[]) => ({ variants: new Map(shaders.map((shader, k) => [k, shader])) }) as unknown as pc.Material;

function createDevice(gl?: object) {
  const asked: Array<[pc.Shader, boolean]> = [];
  const setShader = function (this: unknown, shader: pc.Shader, asyncCompile = false) {
    // The engine's own, called as the device's.
    expect(this).toBe(device);
    asked.push([shader, asyncCompile]);
  };
  const device = { gl, setShader };
  return {
    device: device as unknown as pc.GraphicsDevice,
    /** Draws with a shader, and gives whether the device was told to go on without it. */
    draw(shader: pc.Shader, asyncCompile?: boolean) {
      device.setShader(shader, asyncCompile);
      expect(asked.at(-1)![0]).toBe(shader);
      return asked.at(-1)![1];
    },
    setShader,
    takesItsOwn: () => device.setShader === setShader,
  };
}

test("only an added finish's shaders are let link unseen, until they have linked or it is taken out", () => {
  const { device, draw } = createDevice();
  const links = createShaderLinks(device);
  const [land, near, far, linked, failed] = [makeShader(), makeShader(), makeShader(), makeShader({ ready: true }), makeShader({ failed: true })];
  const road = makeFinish(near, far, linked, failed);
  expect(draw(near)).toBe(false);
  expect(links.takeWaited()).toBe(false);
  links.add([road]);
  expect([near, far, land, linked, failed].map((shader) => draw(shader))).toEqual([true, true, false, false, false]);
  // Told once.
  expect(links.takeWaited()).toBe(true);
  expect(links.takeWaited()).toBe(false);
  near.ready = true;
  expect(draw(near)).toBe(false);
  expect(links.takeWaited()).toBe(false);
  // What another asks for so is left so.
  expect(draw(land, true)).toBe(true);
  expect(links.takeWaited()).toBe(false);
  links.remove([road]);
  expect(draw(far)).toBe(false);
});

test("while a course is built unseen all may link so but the kart's, and then the added ones alone again", () => {
  const { device, draw, takesItsOwn } = createDevice();
  const links = createShaderLinks(device);
  const [paint, road, park] = [makeShader(), makeShader(), makeShader()];
  links.add([makeFinish(road)]);
  links.everything([makeFinish(paint)].values());
  // Read more than once from what can be read but once.
  for (let again = 0; again < 2; again++) expect([paint, road, park].map((shader) => draw(shader))).toEqual([false, true, true]);
  links.everything(null);
  expect([paint, road, park].map((shader) => draw(shader))).toEqual([false, true, false]);
  links.destroy();
  expect(takesItsOwn()).toBe(true);
  expect(draw(road)).toBe(false);
});

test("a mark tells once the card has done all it was asked, and never holds a race with no card to ask", () => {
  const card = { deleted: 0, done: false, flushed: 0, lost: false };
  const gl = {
    SIGNALED: 1,
    SYNC_GPU_COMMANDS_COMPLETE: 2,
    SYNC_STATUS: 3,
    deleteSync: () => (card.deleted += 1),
    fenceSync: (condition: number) => (condition === 2 ? {} : null),
    flush: () => (card.flushed += 1),
    getSyncParameter: () => (card.done ? 1 : 0),
    isContextLost: () => card.lost,
  };
  const links = createShaderLinks(createDevice(gl).device);
  const isDone = links.mark();
  // Sent on at once, or it might never be done.
  expect(card.flushed).toBe(1);
  expect([isDone(), isDone(), card.deleted]).toEqual([false, false, 0]);
  card.done = true;
  expect([isDone(), isDone(), card.deleted]).toEqual([true, true, 1]);
  card.done = false;
  const lost = links.mark();
  expect(lost()).toBe(false);
  card.lost = true;
  expect(lost()).toBe(true);
  expect(createShaderLinks(createDevice().device).mark()()).toBe(true);
});

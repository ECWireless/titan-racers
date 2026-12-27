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

/** A card that links what it is asked to, once `done`; and shaders made on it as the engine makes them. */
function createCard() {
  const linked: object[] = [];
  const own = function (this: unknown, program: object) {
    expect(this).toBe(gl);
    linked.push(program);
  };
  const gl = Object.create({ linkProgram: own }) as { isContextLost: () => boolean; linkProgram: (program: object) => void };
  let lost = false;
  gl.isContextLost = () => lost;
  const done = new Set<object>();
  const made = createDevice(gl);
  // Those that do not link, and how many were waited for unasked.
  const broken = new Set<object>();
  let waited = 0;
  const make = () => {
    const glProgram = {};
    const shader = makeShader();
    const impl = {
      finalize: () => {
        if (!done.has(glProgram)) waited += 1;
        return (shader.ready = !broken.has(glProgram));
      },
      glProgram: glProgram as object | null,
      isLinked: () => done.has(glProgram),
    };
    Object.assign(shader, { impl });
    gl.linkProgram(glProgram);
    return shader;
  };
  return { ...made, broken, countWaited: () => waited, done, gl, linked, lose: () => (lost = true), make, programOf: (shader: Shader) => (shader as unknown as { impl: { glProgram: object } }).impl.glProgram };
}

test("shaders made ahead are linked one at a time, well apart, and only after a short frame", () => {
  const { device, done, gl, linked, make, programOf } = createCard();
  const links = createShaderLinks(device);
  const shaders: Shader[] = [];
  const ahead = () => links.ahead(() => {
    const shader = make();
    shaders.push(shader);
    return shader;
  });
  for (let k = 0; k < 4; k++) ahead();
  // Known already, there is nothing to link.
  links.ahead(() => shaders[0]!);
  expect([linked.length, links.left, Object.hasOwn(gl, "linkProgram")]).toEqual([0, 4, false]);
  const [one, two, three, four] = shaders.map(programOf);
  links.linkNext(1 / 60, false);
  expect(linked).toEqual([one]);
  // However long it takes, the next waits for it.
  for (let k = 0; k < 60; k++) links.linkNext(1 / 60, false);
  expect(linked).toEqual([one]);
  expect(shaders[0]!.ready).toBe(false);
  done.add(one!);
  links.linkNext(1 / 60, false);
  expect([shaders[0]!.ready, links.left]).toEqual([true, 3]);
  // The frame it held up, and then a short one.
  links.linkNext(0.2, false);
  expect(linked).toEqual([one]);
  links.linkNext(1 / 60, false);
  expect(linked).toEqual([one, two]);
  done.add(two!);
  // Not sooner than 0.4 s after the last began, or 0.6 s for a fast kart.
  for (let k = 0; k < 11; k++) links.linkNext(0.03, false);
  expect(linked).toHaveLength(2);
  for (let k = 0; k < 3; k++) links.linkNext(0.03, true);
  expect(linked).toHaveLength(2);
  for (let k = 0; k < 7; k++) links.linkNext(0.03, true);
  expect(linked).toEqual([one, two, three]);
  done.add(three!);
  // Where every frame is long, the next goes ahead all the same, in its time.
  for (let k = 0; k < 19; k++) links.linkNext(0.1, true);
  expect(linked).toHaveLength(3);
  links.linkNext(0.1, true);
  links.linkNext(0.1, true);
  expect(linked).toEqual([one, two, three, four]);
  done.add(four!);
  links.linkNext(1 / 60, true);
  expect([links.left, shaders.every(({ ready }) => ready)]).toEqual([0, true]);
});

test("a link the browser never says is done is waited for after so many frames, and the rest have their turn", () => {
  const { countWaited, device, linked, make } = createCard();
  const links = createShaderLinks(device);
  const shaders = Array.from({ length: 3 }, () => links.ahead(make) as Shader);
  let frames = 0;
  // Slow frames, so it is their number that counts and not the time.
  for (; links.left > 0 && frames < 5000; frames++) links.linkNext(0.05, false);
  expect(linked).toHaveLength(3);
  expect(shaders.map(({ failed, ready }) => [failed, ready])).toEqual(shaders.map(() => [false, true]));
  expect(countWaited()).toBe(3);
  expect(frames).toBeGreaterThan(720);
  expect(frames).toBeLessThan(800);
});

test("a shader that fails to link says so, holds up none after it, and is left to the engine", () => {
  const { broken, device, done, draw, linked, make, programOf } = createCard();
  const links = createShaderLinks(device);
  const [bad, good] = [links.ahead(make) as Shader, links.ahead(make) as Shader];
  broken.add(programOf(bad));
  for (const shader of [bad, good]) done.add(programOf(shader));
  for (let frames = 0; frames < 120; frames++) links.linkNext(1 / 60, false);
  expect([links.left, linked.length]).toEqual([0, 2]);
  expect([bad, good].map(({ failed, ready }) => [failed, ready])).toEqual([[true, false], [false, true]]);
  // As the engine has it on a fresh load, and not as one that has still to link.
  links.everything([]);
  expect(draw(bad)).toBe(false);
  expect(links.takeWaited()).toBe(false);
  expect(linked).toHaveLength(2);
});

test("finishes have linked only once every one of their shaders has, and never if one fails", () => {
  const { broken, device, done, make, programOf } = createCard();
  const links = createShaderLinks(device);
  const [near, far, bad] = [make(), make(), make()];
  const [pipe, end, failing] = [makeFinish(near), makeFinish(far), makeFinish(bad)];
  // Not yet drawn at all, it has no shader to have linked.
  expect(links.haveLinked([makeFinish()])).toBe(false);
  expect(links.haveLinked([pipe, end])).toBe(false);
  done.add(programOf(near));
  expect(links.haveLinked([pipe, end])).toBe(false);
  done.add(programOf(far));
  // Told though neither is drawn again.
  expect(links.haveLinked([pipe, end])).toBe(true);
  expect([near.ready, far.ready]).toEqual([true, true]);
  broken.add(programOf(bad));
  done.add(programOf(bad));
  for (let again = 0; again < 2; again++) expect(links.haveLinked([pipe, failing, end])).toBe(false);
  expect(bad.failed).toBe(true);
});

test("a shader drawn before its turn is linked at once, and one lost with the card is left to the engine", () => {
  const { device, draw, linked, lose, make, programOf } = createCard();
  const links = createShaderLinks(device);
  const shaders = Array.from({ length: 3 }, () => {
    let shader: Shader;
    links.ahead(() => (shader = make()));
    return shader!;
  });
  draw(shaders[1]!);
  expect([linked, links.left]).toEqual([[programOf(shaders[1]!)], 2]);
  // Made again when the card came back, linked by the engine.
  (shaders[0] as unknown as { impl: { glProgram: object } }).impl.glProgram = {};
  draw(shaders[0]!);
  expect([linked.length, links.left]).toEqual([1, 1]);
  lose();
  links.linkNext(1, false);
  expect([linked.length, links.left]).toEqual([1, 1]);
  links.destroy();
  expect(links.left).toBe(0);
  // With no card there is nothing to put off.
  const none = createShaderLinks(createDevice().device);
  none.ahead(() => makeShader());
  none.linkNext(1, false);
  expect(none.left).toBe(0);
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

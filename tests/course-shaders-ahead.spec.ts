import { expect, test } from "@playwright/test";
import type * as pc from "playcanvas";

import { type CourseDocument, FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT } from "../src/game/course/course-document";
import { finishSteps } from "../src/game/runtime/frame-jobs";
import { buildInSteps, buildRoad, walk, withRace } from "./helpers/course-race";

// The course across's shaders, asked for on the road before anything of it
// stands (course-shaders-ahead.ts), against those it is then drawn with. Any
// it still has to ask for would stop the race in the pipe; any it never uses
// stopped it on the road for nothing.

type Shaders = { createShaderImpl: (shader: pc.Shader) => unknown };
const drawAll = (app: pc.Application) => {
  const layers = app.scene.layers.layerList as unknown as Array<{ meshInstances: pc.MeshInstance[]; shadowCasters: pc.MeshInstance[] }>;
  const all = [...new Set(layers.flatMap(({ meshInstances, shadowCasters }) => [...meshInstances, ...shadowCasters]))];
  for (const instance of all) instance.cull = false;
  app.render();
  return all;
};
/** At the hour of the course the kart came from. */
const lit = (document: CourseDocument, by: CourseDocument) => ({ ...document, enclosure: { ...document.enclosure, mirrorAngle: by.enclosure.mirrorAngle } }) as CourseDocument;

for (const [from, to] of [[LONGERON_CROSSING_DOCUMENT, FALLS_VIEW_PARK_DOCUMENT], [FALLS_VIEW_PARK_DOCUMENT, LONGERON_CROSSING_DOCUMENT]] as const) {
  test(`${to.courseId}'s shaders are asked for on the road to it, each of them and no other`, async () => {
    test.setTimeout(300_000);
    await withRace(async ({ app, kart, keepTexture, links, makeWorld, parts }) => {
      const made: pc.Shader[] = [];
      const device = app.graphicsDevice as unknown as Shaders;
      const make = device.createShaderImpl;
      device.createShaderImpl = function (shader) {
        made.push(shader);
        return make.call(this, shader);
      };
      const old = makeWorld(from);
      walk(buildInSteps(old, kart));
      await buildRoad(old);
      drawAll(app);
      made.length = 0;

      const { courseShaderSteps } = await import("../src/game/course/course-shaders-ahead");
      const across = lit(to, from);
      const steps = courseShaderSteps(app, across, parts, { camera: kart.camera, keepTexture, links });
      // A shader or two a step: a cast one goes with the one it is drawn in.
      for (let before = 0; !steps.next().done; before = made.length) expect(made.length - before).toBeLessThanOrEqual(3);
      const ahead = [...made];
      made.length = 0;

      const next = makeWorld(across, old.lightNow);
      finishSteps(old.dropSteps());
      walk(buildInSteps(next, kart));
      await buildRoad(next);
      const whole = drawAll(app);
      // Its meadow stands about a kart out on the road.
      const { forward: { x, y, z }, origin } = next.backRoad!.mouth!.frame;
      const out = { x: origin.x - x * 25, y: origin.y - y * 25, z: origin.z - z * 25 };
      next.backRoad!.frame(out, { x: -x, y: -y, z: -z }, out, 0);
      const drawn = [...whole, ...drawAll(app)];
      expect(made.map(({ name }) => name)).toEqual([]);
      type Asked = { _shaderCache: Map<unknown, { shader: pc.Shader }> };
      const used = new Set(drawn.flatMap((instance) => [...(instance as unknown as Asked)._shaderCache.values()].map(({ shader }) => shader)));
      expect(ahead.filter((shader) => !used.has(shader)).map(({ name }) => name)).toEqual([]);
      expect(ahead.length).toBeGreaterThan(20);
    }, { pictures: true, view: true });
  });
}

import * as pc from "playcanvas";

import { askForShaders } from "../render/ask-for-shaders";
import type { ShaderLinks } from "../render/shader-links";
import type { Steps } from "../runtime/frame-jobs";
import { getBatches } from "./course-interior";

// The kart in a pipe's light (course-pipe-scene.ts): its finishes take the
// share of daylight that reaches it there. That needs shaders of its own, so
// it is drawn as in any other race until they have linked, on the road to
// the pipe, and in a race that never takes the road to the end.

/**
 * The shader text a kart's finish is tone mapped by while a pipe is open:
 * the engine's own chunk (`neutral`, with the race's grading), its exposure
 * taken times the kart's share of daylight. Nothing in the chunk is
 * replaced; null if it no longer reads the exposure as it did.
 */
export function kartToneMapping(neutral: string | undefined) {
  if (!neutral?.includes("getExposure()")) return null;
  return `uniform float uPipeLight[1];
float getPipeExposure() { return getExposure() * uPipeLight[0]; }
#define getExposure getPipeExposure
${neutral}
#undef getExposure
`;
}

/** How much of daylight a kart is drawn in (0 to 1), all of it until a pipe's inside says otherwise: written in place each frame, and shared by all it is drawn with. */
export const createKartPipeShare = () => new Float32Array([1]);

/** Has a finish take the kart's share of daylight from now on. */
function takeShare(finish: pc.Material, toneMapping: string, share: Float32Array) {
  finish.shaderChunks.version = "2.20";
  finish.shaderChunks.glsl.set("tonemappingNeutralPS", toneMapping);
  finish.setParameter("uPipeLight[0]", share);
  finish.update();
}

/**
 * Puts the kart's finishes in a pipe's light, at most so many at a call, and
 * says whether all of them are.
 */
export type LightKartByPipe = (most: number) => boolean;

/**
 * Asks for the shaders the kart is drawn with in a pipe's light, from copies
 * of its finishes nothing is drawn with, and gives what puts its own in that
 * light, to be done once they have linked. A finish that one of them failed
 * to link for stays as it is, lit as by day: the engine would leave out
 * whatever is drawn with it.
 */
export function* kartPipeLightSteps(
  app: pc.AppBase,
  {
    batchGroupId,
    camera,
    finishes,
    links,
    share,
  }: { batchGroupId: number; camera: pc.Entity; finishes: Iterable<pc.StandardMaterial>; links: Pick<ShaderLinks, "ahead">; share: Float32Array },
): Steps<LightKartByPipe> {
  const toneMapping = kartToneMapping(pc.ShaderChunks.get(app.graphicsDevice, pc.SHADERLANGUAGE_GLSL).get("tonemappingNeutralPS"));
  if (!toneMapping) {
    // Plain but whole: the kart is then drawn in the pipe as it is by day.
    console.error("The engine's tone mapping has changed: the kart is not lit by the pipe (kartToneMapping).");
    return () => true;
  }
  const own = new Set<pc.Material>(finishes);
  /** What is drawn of the kart, and the finish of its own each part is in: its batches draw with copies of them, and a part in none with the finish itself. */
  const getDrawn = () => [
    ...getBatches(app, batchGroupId).map(({ meshInstance, origMeshInstances }) => ({ drawn: meshInstance, finish: origMeshInstances[0]!.material })),
    ...app.scene.layers.getLayerById(pc.LAYERID_WORLD)!.meshInstances.filter(({ material }) => own.has(material)).map((drawn) => ({ drawn, finish: drawn.material })),
  ];
  const asked: Array<{ finish: pc.Material; shaders: pc.Shader[] }> = [];
  for (const { drawn, finish } of getDrawn()) {
    yield "kart shader ahead";
    const copy = (drawn.material as pc.StandardMaterial).clone();
    let instance: pc.MeshInstance | null = null;
    try {
      takeShare(copy, toneMapping, share);
      instance = new pc.MeshInstance(drawn.mesh, copy);
      const parts = [instance, drawn] as unknown as Array<{ _shaderDefs: number }>;
      parts[0]!._shaderDefs = parts[1]!._shaderDefs;
      asked.push({ finish, shaders: askForShaders(app, links, camera, instance, drawn.castShadow) });
    } finally {
      // It holds the kart's own mesh, which goes with the last to hold it.
      instance?.destroy();
      copy.destroy();
    }
  }
  let left: pc.Material[] | null = null;
  return (most) => {
    if (!left) {
      const failed = new Set(asked.filter(({ shaders }) => shaders.some((shader) => shader.failed)).map(({ finish }) => finish));
      if (failed.size > 0) console.error(`${failed.size} of the kart's finishes are not lit by the pipe: their shaders did not link.`);
      const lit = [...own, ...getDrawn().map(({ drawn, finish }) => (failed.has(finish) ? finish : drawn.material))];
      left = [...new Set(lit)].filter((finish) => !failed.has(finish));
    }
    for (const finish of left.splice(0, most)) takeShare(finish, toneMapping, share);
    return left.length === 0;
  };
}

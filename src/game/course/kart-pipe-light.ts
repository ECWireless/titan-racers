import * as pc from "playcanvas";

import { askForShaders } from "../render/ask-for-shaders";
import type { ShaderLinks } from "../render/shader-links";
import type { Steps } from "../runtime/frame-jobs";
import { getBatches } from "./course-interior";

// The kart in a pipe's light (course-pipe-scene.ts): its finishes take the
// share of daylight that reaches it there. That needs shaders of its own, so
// it is drawn as in any other race until they have linked, on the road to
// the pipe, and in a race that never takes the road to the end.

/** What of a finish says how much of daylight it is drawn in: its own, or a mesh's drawn with it. */
export const PIPE_LIGHT = "uPipeLight[0]";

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
  finish.setParameter(PIPE_LIGHT, share);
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
 *
 * A room's rivals (`rivals`, their batch groups) are drawn in the same
 * finishes, but take no shadows, so theirs are other shaders: asked for from
 * this kart's own parts too, for a rival may not be drawn just now.
 *
 * `solidFinish` gives a part's own finish whatever it is drawn in, for a kart
 * may be see-through as they are asked for (see-through-switch.ts).
 */
export function* kartPipeLightSteps(
  app: pc.AppBase,
  {
    batchGroupId,
    camera,
    finishes,
    links,
    rivals = [],
    share,
    solidFinish,
  }: { batchGroupId: number; camera: pc.Entity; finishes: Iterable<pc.StandardMaterial>; links: Pick<ShaderLinks, "ahead">; rivals?: readonly number[]; share: Float32Array; solidFinish: (part: pc.MeshInstance) => pc.Material },
): Steps<LightKartByPipe> {
  const toneMapping = kartToneMapping(pc.ShaderChunks.get(app.graphicsDevice, pc.SHADERLANGUAGE_GLSL).get("tonemappingNeutralPS"));
  if (!toneMapping) {
    // Plain but whole: the kart is then drawn in the pipe as it is by day.
    console.error("The engine's tone mapping has changed: the kart is not lit by the pipe (kartToneMapping).");
    return () => true;
  }
  const own = new Set<pc.Material>(finishes);
  /**
   * What is drawn of the kart, the finish of its own each part of that has,
   * and whether it is drawn in it: its batches draw with copies of them, and
   * a part in none with the finish itself. A kart see-through just now has
   * all its finishes in one batch, and is in none.
   */
  const getDrawn = () =>
    [
      ...[batchGroupId, ...rivals].flatMap((id) => getBatches(app, id)).map(({ meshInstance, origMeshInstances }) => ({ drawn: meshInstance, parts: origMeshInstances })),
      ...app.scene.layers.getLayerById(pc.LAYERID_WORLD)!.meshInstances.map((drawn) => ({ drawn, parts: [drawn] })),
    ].flatMap(({ drawn, parts }) =>
      [...new Set(parts.map(solidFinish))].filter((finish) => own.has(finish)).map((finish) => ({ drawn, finish, isIn: parts[0]!.material === finish })),
    );
  const asked: Array<{ finish: pc.Material; shaders: pc.Shader[] }> = [];
  /** A finish, and all else about a part that its shaders are made by. */
  const nameKind = (instance: pc.MeshInstance, finish: pc.Material) => `${finish.id} ${(instance as unknown as { _shaderDefs: number })._shaderDefs}`;
  const done = new Set<string>();
  // Looked for afresh each time: a kart turned see-through or solid since the
  // last is drawn by batches made again, and the old are gone.
  const getNext = () => getDrawn().find(({ drawn, finish }) => !done.has(nameKind(drawn, finish)));
  while (getNext()) {
    yield "kart shader ahead";
    const next = getNext();
    if (!next) break;
    const { drawn, finish, isIn } = next;
    done.add(nameKind(drawn, finish));
    // See-through just now, it will be solid in there, in a copy of its finish.
    const copy = ((isIn ? drawn.material : finish) as pc.StandardMaterial).clone();
    let instance: pc.MeshInstance | null = null;
    try {
      takeShare(copy, toneMapping, share);
      instance = new pc.MeshInstance(drawn.mesh, copy);
      const parts = [instance, drawn] as unknown as Array<{ _shaderDefs: number }>;
      parts[0]!._shaderDefs = parts[1]!._shaderDefs;
      const shaders = askForShaders(app, links, camera, instance, drawn.castShadow);
      if (rivals.length > 0) {
        // As a rival's part in the same finish is drawn.
        instance.receiveShadow = false;
        done.add(nameKind(instance, finish));
        shaders.push(...askForShaders(app, links, camera, instance));
      }
      asked.push({ finish, shaders });
    } finally {
      // It holds the kart's own mesh, which goes with the last to hold it.
      instance?.destroy();
      copy.destroy();
    }
  }
  let failed: Set<pc.Material> | null = null;
  const lit = new Set<pc.Material>();
  return (most) => {
    if (!failed) {
      failed = new Set(asked.filter(({ shaders }) => shaders.some((shader) => shader.failed)).map(({ finish }) => finish));
      if (failed.size > 0) console.error(`${failed.size} of the kart's finishes are not lit by the pipe: their shaders did not link.`);
    }
    // The finishes first: a batch made again meanwhile, as a rival's is, draws with a copy of them as they are then.
    const drawn = getDrawn().filter(({ finish, isIn }) => isIn && !failed!.has(finish)).map((part) => part.drawn.material);
    const left = [...new Set([...own, ...drawn])].filter((finish) => !failed!.has(finish) && !lit.has(finish) && !finish.getParameter(PIPE_LIGHT));
    for (const finish of left.splice(0, most)) {
      takeShare(finish, toneMapping, share);
      lit.add(finish);
    }
    return left.length === 0;
  };
}

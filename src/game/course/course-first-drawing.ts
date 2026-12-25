import type * as pc from "playcanvas";

import type { ShaderLinks } from "../render/shader-links";
import { NEXT_FRAME, type Steps } from "../runtime/frame-jobs";

/** How many meshes are drawn for the first time in one frame. */
const MESHES_A_FRAME = 24;
/** The most frames waited for one lot's shaders: past that, one is taken never to link, and the race goes on. */
const MOST_FRAMES = 300;
/** How many frames the race is given, once all is drawn, to catch up on the steps a long frame leaves it owing. */
const CALM_FRAMES = 6;

type Culled = Pick<pc.MeshInstance, "cull">;

/**
 * Draws all that stands in a scene once, a few meshes a frame, wherever the
 * camera is and whatever hides them: so their shaders have linked, and their
 * pictures are on the graphics card, before any of it is to be seen, and the
 * first frame that shows it costs no more than the next. It ends once the
 * graphics card has caught up. `each` is done
 * before every frame, for what must be kept as it will first be seen.
 */
export function* drawFirstSteps(app: { scene: { layers: { layerList: ReadonlyArray<{ meshInstances: readonly Culled[] }> } } }, links: Pick<ShaderLinks, "mark" | "takeWaited">, each: () => void = () => undefined): Steps {
  // What is never culled is drawn already.
  const listed = () => app.scene.layers.layerList.flatMap(({ meshInstances }) => meshInstances.filter(({ cull }) => cull));
  const drawn = new Set<Culled>();
  let lot: Culled[] = [];
  try {
    for (;;) {
      each();
      // Listed anew each time: what is shown may have changed.
      lot = [...new Set(listed())].filter((mesh) => !drawn.has(mesh)).slice(0, MESHES_A_FRAME);
      if (lot.length === 0) break;
      for (const mesh of lot) {
        drawn.add(mesh);
        mesh.cull = false;
      }
      links.takeWaited();
      yield NEXT_FRAME;
      for (let frames = 0; links.takeWaited() && frames < MOST_FRAMES; frames++) {
        each();
        yield NEXT_FRAME;
      }
      for (const mesh of lot) mesh.cull = true;
    }
    // The card is still at the last of it: what waits on this is not to be
    // held up for that.
    const isDone = links.mark();
    let calm = 0;
    for (let frames = 0; calm < CALM_FRAMES && frames < MOST_FRAMES; frames++) {
      each();
      yield NEXT_FRAME;
      if (calm > 0 || isDone()) calm++;
    }
  } finally {
    for (const mesh of lot) mesh.cull = true;
  }
}

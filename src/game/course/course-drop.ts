import type * as pc from "playcanvas";

import type { Steps } from "../runtime/frame-jobs";

/**
 * Destroys what is under an entity, one child a step, the last first, so a
 * course goes a few things a frame. The entity itself is left.
 */
export function* dropChildren(root: pc.GraphNode): Steps {
  while (root.children.length > 0) {
    yield "drop entity";
    root.children[root.children.length - 1]!.destroy();
  }
}

import * as pc from "playcanvas";

/** The finish of its own that each part of a switched kart has, see-through or not. */
const finishes = new WeakMap<pc.MeshInstance, pc.Material>();

/** The finish a part is drawn in, or, drawn see-through just now, will be in again. */
export const getSolidFinish = (instance: pc.MeshInstance) => finishes.get(instance) ?? instance.material;

/**
 * Switches a kart's drawn parts between their own materials and the
 * see-through one `seeThrough` gives, rebuilding its batch on each switch.
 */
export function createSeeThroughSwitch(
  app: pc.AppBase,
  root: pc.Entity,
  batchGroupId: number,
  seeThrough: () => pc.Material,
) {
  const parts: Array<{ instance: pc.MeshInstance; solid: pc.Material }> = [];
  root.forEach((node) => {
    if (!(node instanceof pc.Entity) || !node.render) return;
    for (const instance of node.render.meshInstances) {
      parts.push({ instance, solid: instance.material });
      finishes.set(instance, instance.material);
    }
  });
  let current = false;
  /** Returns whether it changed, marking the batch for a rebuild. */
  return (on: boolean) => {
    if (on === current) return false;
    current = on;
    for (const { instance, solid } of parts) {
      instance.material = on ? seeThrough() : solid;
    }
    app.batcher.markGroupDirty(batchGroupId);
    return true;
  };
}

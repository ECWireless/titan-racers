import type * as pc from "playcanvas";

/** Gives the texture kept under a name, made the first time it is asked for. */
export type KeepTexture = (name: string, make: () => pc.Texture) => pc.Texture;

/**
 * The textures every course draws with: the scanned finishes, the leaves, and
 * the like. A race keeps them from one course to the next, since the largest
 * take a frame or more each to hand to the graphics card; it lets go of them
 * at its end. A texture of one course alone is that course's.
 */
export function createCourseTextures() {
  const kept = new Map<string, pc.Texture>();
  const keep: KeepTexture = (name, make) => {
    const found = kept.get(name);
    if (found) return found;
    const texture = make();
    kept.set(name, texture);
    return texture;
  };
  return {
    destroy() {
      kept.forEach((texture) => texture.destroy());
      kept.clear();
    },
    keep,
  };
}

import type * as pc from "playcanvas";

type LinkingDevice = Pick<pc.GraphicsDevice, never> & {
  /** WebGL's own context; a device that draws nothing has none. */
  gl?: WebGL2RenderingContext;
  setShader(shader: pc.Shader, asyncCompile?: boolean): void;
};

/**
 * Lets shaders link while the race goes on. Waiting for one to link stops
 * the page, up to a third of a second on a desktop; the device can go on
 * without it (setShader's asyncCompile, which the engine's forward pass never
 * asks for), and leaves out whatever is drawn with it until it has linked.
 * So it is asked to for the finishes `add`ed here: those of a back road,
 * where the land's own paint shows in the meantime, and, while a course is
 * built unseen, all but the kart's (`everything`).
 *
 * That needs KHR_parallel_shader_compile, by which the browser says whether a
 * program has linked. Without it the engine counts each as linked at once,
 * and waits for it as it is first drawn, as with no help from here.
 *
 * One a race, so that no two hold each other's setShader; `destroy` puts the
 * device's own back.
 */
export function createShaderLinks(graphicsDevice: pc.GraphicsDevice) {
  const device = graphicsDevice as unknown as LinkingDevice;
  const own = device.setShader;
  const added = new Set<pc.Material>();
  let allBut: ReadonlyArray<pc.Material> | null = null;
  // Whether one was asked for before it had linked, since `takeWaited`.
  let waited = false;
  const draws = (materials: Iterable<pc.Material>, shader: pc.Shader) => {
    for (const material of materials) for (const variant of material.variants.values()) if (variant === shader) return true;
    return false;
  };
  device.setShader = function (shader: pc.Shader, asyncCompile?: boolean) {
    const unseen = !shader.ready && !shader.failed && (allBut ? !draws(allBut, shader) : draws(added, shader));
    if (unseen) waited = true;
    return own.call(this, shader, asyncCompile || unseen);
  };
  return {
    add(materials: Iterable<pc.Material>) {
      for (const material of materials) added.add(material);
    },
    destroy() {
      device.setShader = own;
      added.clear();
    },
    /** Whether every shader is let link unseen, but those of `except`, which must not go missing for a frame; null for only the added finishes'. */
    everything(except: Iterable<pc.Material> | null) {
      allBut = except && [...except];
    },
    /**
     * Marks all the graphics card has been asked to do so far, and gives what
     * tells whether it has done it. A first drawing's cost is mostly the
     * card's, which falls behind the page by a frame or two before the page
     * is held up for it.
     */
    mark() {
      const { gl } = device;
      let sync = gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? null;
      gl?.flush();
      return () => {
        // A lost context has nothing left to do.
        if (sync && gl && !gl.isContextLost() && gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) return false;
        if (sync) gl?.deleteSync(sync);
        sync = null;
        return true;
      };
    },
    remove(materials: Iterable<pc.Material>) {
      for (const material of materials) added.delete(material);
    },
    /** Whether anything asked to be drawn since the last call had still to link. */
    takeWaited() {
      const was = waited;
      waited = false;
      return was;
    },
  };
}

export type ShaderLinks = ReturnType<typeof createShaderLinks>;

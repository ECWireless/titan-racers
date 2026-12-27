import type * as pc from "playcanvas";

type LinkingDevice = Pick<pc.GraphicsDevice, never> & {
  /** WebGL's own context; a device that draws nothing has none. */
  gl?: WebGL2RenderingContext;
  setShader(shader: pc.Shader, asyncCompile?: boolean): void;
};

/** The engine's WebGL shader, as far as one is linked here. */
type Linked = { glProgram: WebGLProgram | null; finalize(device: LinkingDevice, shader: pc.Shader): boolean; isLinked(device: LinkingDevice): boolean };
/** A shader made ahead of its link, and the program that waits for it. */
type Ahead = { impl: Linked; program: WebGLProgram; shader: pc.Shader };

/** How long at least from one link's beginning to the next's, in seconds, and for a kart going fast. */
const LINK_APART_SECONDS = { fast: 0.6, slow: 0.4 } as const;
/** A frame no longer than this shows the race has got over the last link, in seconds; */
const SHORT_FRAME_SECONDS = 0.04;
/** where none is that short, the next link comes after this long all the same. */
const LINK_PATIENCE_SECONDS = 2;
/**
 * How many frames are drawn while one links before it is waited for all the
 * same: many times what the slowest takes, for a browser that never says it
 * has linked.
 */
const LINK_FRAMES = 240;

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
 * A link holds up the picture all the same, on some cards for a tenth of a
 * second, whoever waits for it. So those a course will need are made well
 * before it is there (`ahead`), which only has their text compiled, and are
 * then linked one at a time, well apart (`linkNext`).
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
  const waiting: Ahead[] = [];
  let linking: Ahead | null = null;
  let framesLinking = 0;
  // Since the last link here began, and whether a short frame has been drawn since it was done.
  let sinceLink = Infinity;
  let settled = true;
  /** Whether a shader still has the program it was made with: one from before the device was lost has been made again, linked. */
  const isStill = ({ impl, program }: Ahead) => impl.glProgram === program;
  device.setShader = function (shader: pc.Shader, asyncCompile?: boolean) {
    // Drawn before its turn, it is linked now.
    const early = waiting.findIndex((one) => one.shader === shader);
    if (early >= 0) {
      const [one] = waiting.splice(early, 1);
      if (isStill(one!)) device.gl!.linkProgram(one!.program);
    }
    const unseen = !shader.ready && !shader.failed && (allBut ? !draws(allBut, shader) : draws(added, shader));
    if (unseen) waited = true;
    return own.call(this, shader, asyncCompile || unseen);
  };
  return {
    /**
     * Makes a shader before anything is drawn with it, its link put off until
     * its turn comes. One the engine has already is only found. Gives the
     * shader, which says once its turn is over whether it `failed` to link:
     * the engine draws nothing with one that did.
     */
    ahead(make: () => pc.Shader) {
      const { gl } = device;
      let program: WebGLProgram | null = null;
      if (gl) gl.linkProgram = (made) => (program = made);
      try {
        const shader = make();
        if (program && !shader.failed) waiting.push({ impl: (shader as unknown as { impl: Linked }).impl, program, shader });
        return shader;
      } finally {
        // The browser's own again, from beneath.
        if (gl) delete (gl as Partial<WebGL2RenderingContext>).linkProgram;
      }
    },
    add(materials: Iterable<pc.Material>) {
      for (const material of materials) added.add(material);
    },
    destroy() {
      device.setShader = own;
      added.clear();
      waiting.length = 0;
      linking = null;
    },
    /** Whether every shader is let link unseen, but those of `except`, which must not go missing for a frame; null for only the added finishes'. */
    everything(except: Iterable<pc.Material> | null) {
      allBut = except && [...except];
    },
    /**
     * Whether all these finishes' shaders have linked, so that what they draw
     * is there to be seen. Not if one failed: the engine leaves out what it
     * would draw. One the engine has not drawn with since it linked is taken
     * in here, so that it need not be drawn again to be told of.
     */
    haveLinked(materials: Iterable<pc.Material>) {
      for (const { variants } of materials) {
        if (variants.size === 0) return false;
        for (const shader of variants.values()) {
          const { impl } = shader as unknown as { impl: Linked };
          if (!shader.ready && !shader.failed && impl.isLinked(device)) shader.failed = !impl.finalize(device, shader);
          if (shader.failed || !shader.ready) return false;
        }
      }
      return true;
    },
    /** How many made ahead have still to link. */
    get left() {
      return waiting.length + (linking ? 1 : 0);
    },
    /**
     * Each frame, `seconds` after the last: links the next of those made
     * ahead, once the last has linked, a short frame has been drawn since,
     * and it is long enough ago, a little longer for a kart that `isFast`.
     * However it ends, its turn is over: all that were made ahead have had
     * theirs in the end, though the browser never says so or one fails.
     */
    linkNext(seconds: number, isFast: boolean) {
      sinceLink += seconds;
      if (linking) {
        const { impl, shader } = linking;
        if (isStill(linking) && !shader.ready && !shader.failed) {
          framesLinking += 1;
          if (framesLinking < LINK_FRAMES && !impl.isLinked(device)) return;
          // This waits for it, if it must, and tells whether it linked.
          shader.failed = !impl.finalize(device, shader);
        }
        linking = null;
        settled = false;
        return;
      }
      settled ||= seconds <= SHORT_FRAME_SECONDS;
      while (waiting.length > 0 && !isStill(waiting[0]!)) waiting.shift();
      if (waiting.length === 0 || device.gl!.isContextLost()) return;
      if (sinceLink < (isFast ? LINK_APART_SECONDS.fast : LINK_APART_SECONDS.slow)) return;
      if (!settled && sinceLink < LINK_PATIENCE_SECONDS) return;
      linking = waiting.shift()!;
      sinceLink = 0;
      framesLinking = 0;
      device.gl!.linkProgram(linking.program);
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

import type { RivalPlace } from "./road-line";

/** What a rival's look depends on, this frame. */
export type RivalSight = {
  /** From the camera to the rival, in meters. */
  gap: number;
  /** Drawn in the open still, it is in the pipe by its newest state. */
  goingIn: boolean;
  /** Whether the camera is this page's kart's own. */
  onBoard: boolean;
  /** Out of touch, it touches no kart, nor is touched. */
  outOfTouch: boolean;
  /** Where it is to this page, or null if it is not drawn. */
  where: RivalPlace | null;
};

/**
 * How a room's rivals are drawn. One out of touch is see-through, but in the
 * pipe every kart is, and there it is drawn solid: a see-through one cannot
 * take the pipe's light. On board, one that may pass through this kart, for
 * either reason, would fill the lens: nearer than `fade` it is not drawn,
 * until it is past `show` again, so one at that distance does not blink.
 */
export function createRivalLooks({ fade, show }: { fade: number; show: number }) {
  const faded = new Set<string>();
  return (id: string, { gap, goingIn, onBoard, outOfTouch, where }: RivalSight) => {
    if (!onBoard || where === null || !(outOfTouch || where === "pipe") || gap > show) faded.delete(id);
    else if (gap < fade) faded.add(id);
    return { faded: faded.has(id), seeThrough: outOfTouch && where !== "pipe" && !goingIn };
  };
}

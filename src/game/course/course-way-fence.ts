import type { BackRoadBox } from "./course-back-road";
import { COURSE_CLEARING_FENCE, type CourseClearingGeometry, type FenceStation, startCourseFence } from "./course-clearing";

/** A place in a fence's flat plan, in meters. */
type FencePoint = readonly [number, number];

/** How far a fence's solids go down under its posts' feet, so no dip between two leaves a way under. */
const SUNK = 0.15;

/**
 * How far past the foot of the way's bank, on the way's side, a kart's
 * middle has to be before it is out of bounds and set back as a fallen one
 * is (`fallen`, on each road), in meters: over the fence by whatever threw
 * it there. A kart at the fence, on its wheels or tipped against it, keeps
 * its middle at least 0.15 short of the foot, so it stays 0.45 clear.
 */
export const PAST_WAY_FENCE = 0.3;

/** The way's fence as drawn, all at one road distance, with the slice there. */
export type WayFence = { panels: CourseClearingGeometry; posts: CourseClearingGeometry; s: number };

/**
 * The fence along the foot of the bank that carries the valley's way, on
 * the back road's side, so no kart drives up over the way and off its far
 * side, where there is no ground. It is the clearing's own fence
 * (COURSE_CLEARING_FENCE), in straight runs along each of `lines` from
 * corner to corner: posts at the corners and evenly between them, about
 * `postSpacing` apart, each standing at its `stand`, a mesh panel from each
 * to the next, and solids of at most `colliderPanels` panels each. All of it
 * is built with the road's slice at `s`; its solids are named from `name`.
 */
export function layWayFence(name: string, s: number, lines: ReadonlyArray<readonly FencePoint[]>, stand: (point: FencePoint) => FenceStation) {
  const { colliderPanels, postSpacing } = COURSE_CLEARING_FENCE;
  const { collider, colliders, panel, panels, posts, steelPost } = startCourseFence();
  for (const line of lines) {
    const stops: FencePoint[] = [line[0]!];
    /** The stops at the line's corners, by their index. */
    const corners = [0];
    for (let k = 1; k < line.length; k++) {
      const [[x0, y0], [x1, y1]] = [line[k - 1]!, line[k]!];
      const bays = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / postSpacing));
      for (let j = 1; j <= bays; j++) stops.push([x0 + ((x1 - x0) * j) / bays, y0 + ((y1 - y0) * j) / bays]);
      corners.push(stops.length - 1);
    }
    const stations = stops.map(stand);
    stations.forEach((station, k) => {
      const [before, after] = [stations[Math.max(k - 1, 0)]!.base, stations[Math.min(k + 1, stations.length - 1)]!.base];
      steelPost(station.base, station.up, { x: after.x - before.x, y: after.y - before.y, z: after.z - before.z });
      if (k > 0) panel(stations[k - 1]!, station);
    });
    for (let k = 1; k < corners.length; k++) {
      for (let from = corners[k - 1]!; from < corners[k]!; from += colliderPanels) {
        collider(stations[from]!, stations[Math.min(from + colliderPanels, corners[k]!)]!, SUNK);
      }
    }
  }
  const boxes = colliders.map((piece, k): BackRoadBox & { s: number } => ({
    ...piece,
    color: [0, 0, 0],
    finish: "concrete",
    hidden: true,
    kind: "solid",
    name: `${name}-${k + 1}`,
    s,
    surface: "concrete",
  }));
  return { boxes, fence: { panels, posts, s } satisfies WayFence };
}

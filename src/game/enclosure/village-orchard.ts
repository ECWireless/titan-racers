import type { LitEnclosure } from "./habitat-light";
import { dot, getEnclosureFrame } from "./island-three";

/**
 * A village's lane in clearing coordinates (a sunward, s spinward, metres
 * from the clearing's centre): where it leaves the footprint, and the way
 * it runs, square to that edge, for the valley road. Null for a park, or a
 * village without one. The orchard's rows run along it (ORCHARD).
 */
export function getVillageLane(enclosure: LitEnclosure) {
  const clearing = enclosure.clearing;
  if (!clearing || clearing.setting !== "village" || !clearing.lane) return null;
  const frame = getEnclosureFrame(enclosure);
  const { radius } = frame.definition;
  const { max, min } = clearing.footprint;
  const { x, z } = clearing.lane;
  const sideways = x === min.x || x === max.x;
  const outward = {
    x: sideways ? (x === min.x ? -1 : 1) : 0,
    y: 0,
    z: sideways ? 0 : z === min.z ? -1 : 1,
  };
  const point = { x, y: 0, z };
  return {
    direction: { a: dot(outward, frame.sunward), s: dot(outward, frame.spinward) },
    start: {
      a: dot(point, frame.sunward),
      s: radius * Math.asin(dot(point, frame.spinward) / radius),
    },
  };
}

import * as pc from "playcanvas";

import { getBlankTreeCells } from "../enclosure/enclosure-structures";
import { glslFloat, setShadeless } from "../enclosure/habitat-glsl";
import { roadAcross } from "../enclosure/habitat-land";
import { getEnclosureFrame } from "../enclosure/island-three";
import { getVillageLane } from "../enclosure/village-orchard";
import type { CourseDocument } from "./course-document";

/**
 * The land's paint where a course stands: its defines and the
 * uniforms its shader text reads (habitat-glsl.ts, orchard-glsl.ts).
 */
export function getLandPaint(document: CourseDocument) {
  const enclosure = document.enclosure;
  const frame = getEnclosureFrame(enclosure);
  const { radius, valleyCount } = frame.definition;
  const spacing = 360 / valleyCount;
  const { axial, azimuth } = enclosure.placement;
  const valley = Math.round(azimuth / spacing);
  const seed = (((valley % valleyCount) + valleyCount) % valleyCount) + 1;
  const across = ((azimuth - valley * spacing) * Math.PI * radius) / 180;
  const defines = `#define LANE_UNPAINTED\n#define RADIUS ${glslFloat(radius)}\n#define VALLEY_SPACING ${glslFloat(spacing)}\n`;
  const apply = (material: pc.Material, device: pc.GraphicsDevice) => {
    const vector = ({ x, y, z }: { x: number; y: number; z: number }) => [x, y, z];
    material.setParameter("uAxisMid", vector(frame.point(0, 0, 0)));
    material.setParameter("uSunward", vector(frame.sunward));
    material.setParameter("uOutward0", vector(frame.outward(0)));
    material.setParameter("uOutward90", vector(frame.outward(90)));
    material.setParameter("uClearing", [axial, azimuth]);
    setShadeless(material, seed, [], getBlankTreeCells(device));
    const lane = getVillageLane(enclosure);
    if (lane) {
      material.setParameter("uLane", [lane.start.a, lane.start.s, lane.direction.a, lane.direction.s]);
      material.setParameter("uLaneRoad", Math.sign(across + lane.start.s - roadAcross(axial + lane.start.a, seed)));
    }
  };
  return { apply, defines };
}

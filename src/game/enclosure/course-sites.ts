import { FLAT_AROUND_COURSE } from "./habitat-land";
import type { LitEnclosure } from "./habitat-light";
import { getEnclosureFrame } from "./island-three";

export type CourseSite = { courseId: string; enclosure: LitEnclosure };

/**
 * Where each valley course stands, so the others in its valley can show
 * it in their distant view: each enclosure as its bundled seed has it
 * (tests/course-sites.spec.ts pins them, so update a site with its seed).
 * A site belongs to its course by courseId, wherever a copy is raced.
 */
export const COURSE_SITES: readonly CourseSite[] = [
  {
    courseId: "falls-view-park",
    enclosure: {
      clearing: { footprint: { max: { x: 143, z: 102 }, min: { x: -75, z: -62 } } },
      id: "enclosure.island-three",
      mirrorAngle: 89.5,
      placement: { axial: 13_500, azimuth: 120, heading: 90, height: 0.9 },
      version: 1,
    },
  },
  {
    courseId: "longeron-crossing",
    enclosure: {
      clearing: {
        footprint: { max: { x: 170, z: 70 }, min: { x: -31.6, z: -20 } },
        lane: { x: 155.9, z: 70 },
        setting: "village",
      },
      id: "enclosure.island-three",
      mirrorAngle: 56,
      placement: { axial: 12_200, azimuth: 135.8, heading: -90, height: 0.16 },
      version: 1,
    },
  },
];

/**
 * Where a placement stands in its valley: the valley's index, and metres
 * along the axis and across from the valley's centre line.
 */
export function getValleyPlace(enclosure: LitEnclosure) {
  const { radius, valleyCount } = getEnclosureFrame(enclosure).definition;
  const spacing = 360 / valleyCount;
  const { axial, azimuth } = enclosure.placement;
  const nearest = Math.round(azimuth / spacing);
  return {
    across: ((azimuth - nearest * spacing) * Math.PI * radius) / 180,
    axial,
    valley: ((nearest % valleyCount) + valleyCount) % valleyCount,
  };
}

/**
 * The nearest other course in the raced course's valley, or null: never the
 * raced course's own site, even when the course has been moved off it, and
 * only one whose centre stands at least twice the flattened ground's reach
 * away, so the two clearings' flat ground never overlaps.
 */
export function getOtherCourseSite({ courseId, enclosure }: CourseSite): CourseSite | null {
  const here = getValleyPlace(enclosure);
  let nearest: { distance: number; site: CourseSite } | null = null;
  for (const site of COURSE_SITES) {
    if (site.courseId === courseId) continue;
    if (site.enclosure.id !== enclosure.id || site.enclosure.version !== enclosure.version) continue;
    const there = getValleyPlace(site.enclosure);
    if (there.valley !== here.valley) continue;
    const distance = Math.hypot(there.axial - here.axial, there.across - here.across);
    if (distance < 2 * FLAT_AROUND_COURSE.to) continue;
    if (!nearest || distance < nearest.distance) nearest = { distance, site };
  }
  return nearest?.site ?? null;
}

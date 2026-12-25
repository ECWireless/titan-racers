import * as pc from "playcanvas";

import {
  createKartInteriorLighting,
  getBatchMeshInstances,
} from "../course/course-interior";
import { getNearShadowCascadeReach } from "../render/scene-look";

/**
 * Room left for a kart's shadow to fall away from it, as off a jump: only
 * this far inside the sun's near cascade does the kart cast into no other.
 */
const KART_SHADOW_REACH_METRES = 4;

/** The kart, and the camera that follows it, as a course lights them. */
export type CourseLitKart = {
  assemblyFrame: pc.Entity;
  batchGroupId: number;
  camera: pc.Entity;
  entity: pc.Entity;
  /** Its materials, one per finish. */
  finishes: ReadonlyMap<string, pc.StandardMaterial>;
  visual: pc.Entity;
};

/**
 * How a course lights the kart, set each frame before it is drawn: its
 * shadow under the course's sun, and, on a course with an indoors, the light
 * of wherever it is. `release` leaves the kart as no course lights it.
 */
export function createKartCourseLight(
  app: pc.AppBase,
  kart: CourseLitKart,
  {
    covered,
    indoors: interior,
    sunLight,
  }: {
    /** Whether a loading screen covers the race. */
    covered: () => boolean;
    indoors: {
      adaptation: number;
      habitatAtlas: pc.Texture;
      interiorAtlas: pc.Texture;
      isUnderRoof: (position: pc.Vec3) => boolean;
    } | null;
    sunLight: pc.LightComponent | undefined;
  },
) {
  const { assemblyFrame, batchGroupId, camera } = kart;
  // The kart's own shadow falls beside it, a few meters from the camera,
  // where only the sun's near cascade is read; so it is drawn into that
  // one, not every one. A view from far off returns it to them all.
  // Batches copy no cascade mask when built, so theirs is set each frame.
  const castKartShadow = () => {
    if (!sunLight?.castShadows) return;
    const reach =
      getNearShadowCascadeReach(sunLight, camera.camera!) -
      KART_SHADOW_REACH_METRES;
    const cascades =
      camera.getPosition().distance(assemblyFrame.getPosition()) < reach
        ? pc.SHADOW_CASCADE_0
        : pc.SHADOW_CASCADE_ALL;
    for (const meshInstance of getBatchMeshInstances(app, batchGroupId)) {
      meshInstance.shadowCascadeMask = cascades;
    }
  };
  if (!interior) return { light: castKartShadow, release: () => undefined };

  const { adaptation, habitatAtlas, interiorAtlas, isUnderRoof } = interior;
  const { release, setIndoors } = createKartInteriorLighting(app, {
    adaptation,
    batchGroupId,
    habitatAtlas,
    interiorAtlas,
    materials: [...kart.finishes.values()],
    root: kart.visual,
  });
  // While the loading screen still covers it, its first frames light
  // it both ways once, so crossing a portal compiles nothing mid-race.
  let warmFrames = 2;
  const light = () => {
    castKartShadow();
    let indoors = isUnderRoof(kart.entity.getPosition());
    if (warmFrames > 0) {
      if (warmFrames === 1 && covered()) {
        indoors = !indoors;
      }
      warmFrames -= 1;
    }
    setIndoors(indoors);
  };
  return { light, release };
}

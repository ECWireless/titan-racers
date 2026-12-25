import type { CameraRailLine } from "../camera/camera-rail";
import { fromOtherMouth, type PipeMarker } from "../course/course-pipe";
import type { PipeInside, PipeMouth } from "../course/course-pipe-scene";
import type { Vector3 } from "../enclosure/island-three";
import type { RigidTurn } from "../physics/rigid-turn";
import type { DynamicKartController } from "./dynamic-kart-controller";

type Turned = { turn(move: RigidTurn): void };
type Rotation = Vector3 & { w: number };
type Lit = { setLightLevel(level: number): void };
type Setting = Parameters<DynamicKartController["setCourse"]>;

/** All a race keeps of its kart in course coordinates. */
export type KartInPipe = {
  chaseCamera: { turn(move: RigidTurn, rail: { length: number; line: CameraRailLine }): void };
  contactShadow: Turned;
  controller: Turned & Pick<DynamicKartController, "setCourse">;
  driftSmoke: Lit | null;
  firstPersonCamera: Turned;
  /** The knock its view is still taking. */
  impact: { normal: Vector3 } | null;
  /** The pipe's marker it last passed. */
  marker: PipeMarker | null;
  pipe: Pick<PipeInside, "end" | "rail" | "turn">;
  /** Where it was after the last two steps, which it is drawn between. */
  presentation: { currentPosition: Vector3; currentRotation: Rotation; previousPosition: Vector3; previousRotation: Rotation };
  /** Where it was a step ago, for the lines and markers it passes. */
  previousRacePosition: Vector3;
  surfaceEffects: (Lit & Turned) | null;
};

/**
 * Takes a kart in the pipe into the course across, just as it is, and all
 * that goes with it: what the race keeps of it in course coordinates is
 * turned with the pipe about it, so nothing is seen or felt to change.
 * Returns the pipe's marker as it is from the new course's mouth.
 *
 * The drift smoke is the graphics card's own and is not turned: what hangs
 * in the air is left behind.
 */
export function turnKartAcross(
  { chaseCamera, contactShadow, controller, driftSmoke, firstPersonCamera, impact, marker, pipe, presentation, previousRacePosition, surfaceEffects }: KartInPipe,
  { enclosure, lightLevel, mouth, surfaceResolver }: { enclosure: Setting[0]; lightLevel: number; mouth: PipeMouth; surfaceResolver: Setting[1] },
): PipeMarker | null {
  const { end } = pipe;
  const move = pipe.turn(mouth);
  controller.turn(move);
  controller.setCourse(enclosure, surfaceResolver);
  move.point(presentation.currentPosition);
  move.point(presentation.previousPosition);
  move.rotation(presentation.currentRotation);
  move.rotation(presentation.previousRotation);
  move.point(previousRacePosition);
  chaseCamera.turn(move, { length: fromOtherMouth(0, end), line: pipe.rail! });
  firstPersonCamera.turn(move);
  surfaceEffects?.turn(move);
  contactShadow.turn(move);
  if (impact) move.direction(impact.normal);
  driftSmoke?.setLightLevel(lightLevel);
  surfaceEffects?.setLightLevel(lightLevel);
  return marker && { way: marker.way > 0 ? -1 : 1, z: fromOtherMouth(marker.z, end) };
}

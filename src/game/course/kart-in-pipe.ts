import type { Vector3 } from "../enclosure/island-three";
import type { CourseCrossing } from "./course-crossing";
import { holdPipeSpeed, lengthenPipe, passedPipeMarker, PIPE_INSIDE, type PipeMarker, toPipe } from "./course-pipe";
import type { PipeInside } from "./course-pipe-scene";

/**
 * A race's kart and its pipe, step by step: whether it is in it, the marker
 * it last passed there, where a reset sets it down, and how it is kept from
 * an end that is not there while the course outside is changed.
 */
export function createKartInPipe({
  crossing,
  pipe: getPipe,
}: {
  crossing: () => Pick<CourseCrossing, "between" | "keepSide" | "setDown" | "step"> | null;
  /** The race's pipe, once it has one. */
  pipe: () => Pick<PipeInside, "cameraIn" | "end" | "frame" | "holdKart" | "kartDepth" | "sections" | "setKart" | "setSections"> | null;
}) {
  let inside = false;
  let marker: PipeMarker | null = null;
  return {
    /** How far in it is, in meters; null out of the pipe. */
    get depth() {
      return inside ? getPipe()!.kartDepth : null;
    },
    get inside() {
      return inside;
    },
    /** The marker it last passed on this way through, turned with it into the other course (kart-course-turn.ts). */
    get marker() {
      return marker;
    },
    set marker(passed: PipeMarker | null) {
      marker = passed;
    },
    /**
     * Where a kart reset in the pipe goes: the marker it last passed, facing
     * as it did, but on its own side of the middle, so that a reset never
     * changes the course; null if it passed none.
     */
    getResetPlace(): PipeMarker | null {
      if (!marker) return null;
      const { way, z } = marker;
      return { way, z: crossing()?.keepSide(getPipe()!.kartDepth, z) ?? z };
    },
    /** It has been set down at `position`: the pipe's solids and its light are right there at once. */
    setDown(position: Vector3) {
      inside = getPipe()?.setKart(position) ?? false;
      crossing()?.setDown(this.depth);
      if (!inside) marker = null;
    },
    /**
     * One step, once it has moved from `from` to `to`: the solids right for
     * where it is now, the marker it passed, and, toward an end it is not to
     * reach, its pace eased down to a stop. Gives the velocity it is to go on
     * with, or null for its own.
     */
    step(from: Vector3, to: Vector3, velocity: Vector3 | null): Vector3 | null {
      const pipe = getPipe();
      inside = pipe?.holdKart(to) ?? false;
      crossing()?.step(this.depth);
      if (!pipe?.frame || !inside) {
        marker = null;
        // What was put on for a change is taken off behind it.
        if (pipe && !pipe.cameraIn) pipe.setSections(PIPE_INSIDE.sections);
        return null;
      }
      // Between the two courses neither end is to be reached: the far one is kept ahead, and the near one stopped short of.
      const between = crossing()?.between ?? false;
      if (between) pipe.setSections(lengthenPipe(pipe.kartDepth, pipe.sections));
      const { end, frame, kartDepth } = pipe;
      marker = passedPipeMarker(toPipe(frame, from).z, kartDepth) ?? marker;
      if (!velocity) return null;
      const { forward } = frame;
      const along = velocity.x * forward.x + velocity.y * forward.y + velocity.z * forward.z;
      const over = along - holdPipeSpeed(along, kartDepth, end, between);
      if (over === 0) return null;
      return { x: velocity.x - over * forward.x, y: velocity.y - over * forward.y, z: velocity.z - over * forward.z };
    },
  };
}

import { type BackRoadFreeDriveRule, crossesBackRoadLine, type RoadPlace } from "../course/course-back-road";
import { fromPipe, isInBore, PIPE_INSIDE, pipeEnd, type PipeFrame, toPipe } from "../course/course-pipe";
import { RIVER_RETURN } from "../course/course-river-road-return";
import type { Vector3 } from "../enclosure/island-three";
import { createRigidTurn, type RigidTurn } from "../physics/rigid-turn";

// Where a room's karts are once they may drive through the pipe into the
// other course (PR 8.9.3). A room knows its own course's coordinates only,
// and checks every place against them, so every page sends its kart's place
// in those, wherever it is, and reads the others' so.
//
// Three sets of coordinates, the same but for what lies past the pipe's
// mouth in the room's own course (home):
//
// - A page's own: those of the course its kart is on now, with the pipe as
//   long as this page has it (course-crossing.ts lengthens it while a course
//   is built).
// - The road line, which rivals are drawn and touched from: home, then the
//   pipe PIPE_LINE long, then the other course (across), turned rigidly to
//   stand on from the far mouth. All distances on it are real ones.
// - The wire's: the line with the pipe squeezed into WIRE_PIPE, the way
//   between the two mouths as they stand outside. A kart then goes from the
//   one course to the other past the room's checks of its pace, at no more
//   than its own speed.
//
// A place says by itself which part it is in: nothing of home that a kart
// drives on lies past the mouth's face but in the bore, and nothing of
// across before the far mouth's.

/** How long the pipe is on the line, from one mouth's face to the other's, in meters: as every page has it but while it is lengthened. */
export const PIPE_LINE = pipeEnd() + PIPE_INSIDE.through;
/** How long it is on the wire, in meters. */
export const WIRE_PIPE = 18;
/** How far in from a mouth a rival is drawn to a page whose kart is not in the pipe, in meters: as far as the bore is drawn before it is black. */
const SEEN_IN = PIPE_INSIDE.outside * PIPE_INSIDE.section - 1;

/**
 * Whether karts in the pipe knock each other. The room, which judges by the
 * wire's places, would see karts a meter and a half apart as touching, so
 * they pass through each other, as karts out of touch do.
 */
export const KNOCKS_IN_PIPE = false;

type Quaternion = Vector3 & { w: number };
/** A kart's place and motion. */
export type LineMotion = { position: Vector3; rotation: Quaternion; spin: Vector3; velocity: Vector3 };

const still = <T>(value: T) => value;
const HOME: RigidTurn = { direction: still, point: still, rotation: still };
const squeezed = WIRE_PIPE / PIPE_LINE;

/** One page's road line, for one race. */
export function createRoadLine() {
  // The mouth in home, once this page has worked its road out: before that no kart can be past it.
  let home: PipeFrame | null = null;
  // The pipe as it lies in the course this page's kart is on, and the moves between that course's coordinates and the line's.
  let here: PipeFrame | null = null;
  let away = false;
  let toLine = HOME;
  let toHere = HOME;
  // This page's kart in the pipe: how far in from its own mouth it is, in
  // its own pipe, that one's length, and how far in on the line. The last is
  // carried on from step to step, not worked out from the place: a pipe
  // lengthened under a kart would throw it back.
  let own: { all: number; line: number; z: number } | null = null;

  /** How far in on the line a place `z` in this page's own pipe is: what is left of the one shared out over what is left of the other, both ways from the kart. */
  const lineDepth = (z: number) => {
    if (!own) return z;
    const { all, line, z: at } = own;
    return z >= at ? line + ((z - at) * (PIPE_LINE - line)) / Math.max(all - at, 1e-6) : (line * z) / Math.max(at, 1e-6);
  };
  /** The other way about. */
  const ownDepth = (depth: number) => {
    if (!own) return depth;
    const { all, line, z: at } = own;
    return depth >= line ? at + ((depth - line) * (all - at)) / Math.max(PIPE_LINE - line, 1e-6) : (at * depth) / Math.max(line, 1e-6);
  };
  /** Stretches a velocity along the pipe. */
  const stretch = (velocity: Vector3, { forward }: PipeFrame, times: number) => {
    const more = (velocity.x * forward.x + velocity.y * forward.y + velocity.z * forward.z) * (times - 1);
    velocity.x += forward.x * more;
    velocity.y += forward.y * more;
    velocity.z += forward.z * more;
    return velocity;
  };
  const copy = ({ position, rotation, spin, velocity }: LineMotion): LineMotion => ({
    position: { x: position.x, y: position.y, z: position.z },
    rotation: { w: rotation.w, x: rotation.x, y: rotation.y, z: rotation.z },
    spin: { x: spin.x, y: spin.y, z: spin.z },
    velocity: { x: velocity.x, y: velocity.y, z: velocity.z },
  });
  /** A place of this page's own on the line. */
  const placeOnLine = (place: Vector3): Vector3 => {
    if (!home || !here || (!away && !own)) return place;
    let at = { x: place.x, y: place.y, z: place.z };
    if (own) {
      const { x, y, z } = toPipe(here, place);
      at = fromPipe(here, x, y, lineDepth(z));
    }
    return toLine.point(at);
  };
  /** A kart of this page's own on the line; itself, untouched, at home. */
  const onLine = (kart: LineMotion): LineMotion => {
    if (!home || !here || (!away && !own)) return kart;
    const out = copy(kart);
    if (own) {
      const { forward } = here;
      const { velocity } = kart;
      const inward = velocity.x * forward.x + velocity.y * forward.y + velocity.z * forward.z >= 0;
      stretch(out.velocity, here, inward ? (PIPE_LINE - own.line) / Math.max(own.all - own.z, 1e-6) : own.line / Math.max(own.z, 1e-6));
    }
    out.position = placeOnLine(kart.position);
    toLine.rotation(out.rotation);
    toLine.direction(out.spin);
    toLine.direction(out.velocity);
    return out;
  };

  return {
    /** Home's own mouth, once this page has worked it out. */
    lay(frame: PipeFrame) {
      if (home) return;
      home = here = frame;
    },
    /** Whether it has been told home's mouth. */
    get laid() {
      return home !== null;
    },
    /** How far in from home's mouth this page's kart is on the line, in meters; null out of the pipe. */
    get depth() {
      return own && (away ? PIPE_LINE - own.line : own.line);
    },
    /**
     * Each step, and wherever the kart is set down: how far in from its own
     * mouth it is (null out of the pipe), in a pipe ending at `end`.
     */
    follow(z: number | null, end: number) {
      if (z === null) {
        own = null;
        return;
      }
      const all = end + PIPE_INSIDE.through;
      own = own ? { all, line: lineDepth(z), z } : { all, line: (z * PIPE_LINE) / all, z };
      own.line = Math.min(PIPE_LINE, Math.max(0, own.line));
    },
    /** This page's kart has been taken into the other course, whose mouth lies at `frame`; or, with null, back home. It is where it was on the line. */
    cross(frame: PipeFrame | null) {
      if (!home) return;
      away = frame !== null;
      here = frame ?? home;
      if (own) own = { all: own.all, line: PIPE_LINE - own.line, z: own.all - own.z };
      if (!frame) {
        toLine = toHere = HOME;
        return;
      }
      const { forward, right, up } = home;
      const back = ({ x, y, z }: Vector3) => ({ x: -x, y: -y, z: -z });
      const turned = { forward: back(forward), origin: fromPipe(home, 0, 0, PIPE_LINE), right: back(right), up };
      toLine = createRigidTurn(frame, turned);
      toHere = createRigidTurn(turned, frame);
    },
    onLine,
    placeOnLine,
    /** A direction on the line, or an impulse, in this page's own coordinates. */
    turnHere<V extends Vector3>(direction: V): V {
      return toHere.direction(direction);
    },
    /** This page's kart as it is sent: by what the page knows of where it is, not by its place. */
    toWire(kart: LineMotion): LineMotion {
      const line = onLine(kart);
      // At home, or before there is a road.
      if (!home || line === kart) return kart;
      const { x, y, z } = toPipe(home, line.position);
      line.position = fromPipe(home, x, y, own ? z * squeezed : z - PIPE_LINE + WIRE_PIPE);
      if (own) stretch(line.velocity, home, squeezed);
      return line;
    },
    /** Another page's kart, as it came, on the line. */
    fromWire(sent: LineMotion): LineMotion {
      if (!home) return sent;
      const { x, y, z } = toPipe(home, sent.position);
      if (z < WIRE_PIPE && !isInBore({ x, y, z }, WIRE_PIPE)) return sent;
      const out = copy(sent);
      const past = z >= WIRE_PIPE;
      out.position = fromPipe(home, x, y, past ? z - WIRE_PIPE + PIPE_LINE : z / squeezed);
      if (!past) stretch(out.velocity, home, 1 / squeezed);
      return out;
    },
    /**
     * Turns a rival's pose, on the line, into this page's own coordinates,
     * in place. Whether it is to be drawn and heard: not one in the course
     * this page's kart is not on, nor, from outside, one deep in the pipe.
     */
    showHere({ position, rotation }: { position: Vector3; rotation: Quaternion }) {
      if (!home || !here) return true;
      const at = toPipe(home, position);
      const inPipe = isInBore(at, PIPE_LINE);
      if (!inPipe) {
        if (at.z >= PIPE_LINE !== away) return false;
        if (away) {
          toHere.point(position);
          toHere.rotation(rotation);
        }
        return true;
      }
      const depth = away ? PIPE_LINE - at.z : at.z;
      if (!own && depth > SEEN_IN) return false;
      const { x, y, z } = fromPipe(here, away ? -at.x : at.x, at.y, ownDepth(depth));
      Object.assign(position, { x, y, z });
      toHere.rotation(rotation);
      return true;
    },
  };
}

export type RoadLine = ReturnType<typeof createRoadLine>;

/**
 * Whether a room's kart is out on the road past the line where a solo race
 * ends into a free drive: a room's race goes on there, and it is out until
 * it comes back over it.
 */
export function isOutOnRoad(was: boolean, from: RoadPlace, to: RoadPlace, rule: Omit<BackRoadFreeDriveRule, "markers">) {
  return was ? to.s >= rule.line : crossesBackRoadLine(from, to, { room: false }, rule);
}

/**
 * A kart set down away from home by a reset. The room takes a reset only to
 * its own course's points, so this one goes to it as a plain move, kept to
 * its pace as the river's is (RIVER_RETURN): nothing is sent until then.
 */
export function createPlainMove() {
  let from: { place: readonly number[]; t: number } | null = null;
  return {
    /** From the last state sent, if any was. */
    begin(last: { p: readonly number[]; t: number } | null) {
      from ??= last && { place: last.p, t: last.t };
    },
    clear() {
      from = null;
    },
    /** Whether a state must still wait. */
    get waiting() {
      return from !== null;
    },
    /** Whether the kart may be sent at `p` at race time `t`, in microseconds; that ends the wait. */
    allows(t: number, p: readonly number[]) {
      if (!from) return true;
      const { place } = from;
      const seconds = (t - from.t) / 1_000_000;
      const away = Math.hypot(p[0]! - place[0]!, p[1]! - place[1]!, p[2]! - place[2]!);
      if (seconds < RIVER_RETURN.quiet || away + RIVER_RETURN.slack > RIVER_RETURN.pace * seconds) return false;
      from = null;
      return true;
    },
  };
}

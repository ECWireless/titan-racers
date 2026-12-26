import { type BackRoadFreeDriveRule, crossesBackRoadLine, type RoadPlace } from "../course/course-back-road";
import { fromPipe, isInBore, PIPE_INSIDE, PIPE_SCREEN, pipeEnd, type PipeFrame, toPipe } from "../course/course-pipe";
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
// A place says by itself which part it is in. In the bore it is in the pipe.
// Out of it, the two courses lie either side of the pipe's middle: beside a
// mouth's headwall a course's ground runs on a little past the mouth's face
// (BESIDE), never near half the pipe's length on, even on the wire.

/** How long the pipe is on the line, from one mouth's face to the other's, in meters: as every page has it but while it is lengthened. */
export const PIPE_LINE = pipeEnd() + PIPE_INSIDE.through;
/** How long it is on the wire, in meters. */
export const WIRE_PIPE = 18;
/** How far past its mouth's face a course's ground runs on beside the headwall, at most, in meters (2.4 in the park): past that there is only the pipe. */
const BESIDE = 3;
/** How near a mouth's face a kart has the screen across it open, however slow, in meters: before it, inside, and to either side. */
const AT_MOUTH = { along: 8, beside: 2.5 } as const;
/**
 * How long after this page last received a state from a rival the rival still
 * has the screen open, in milliseconds. Its connection may have gone, and the
 * screen must shut in the end; but one on a slow link is heard steadily,
 * however late, and is not to be drawn through shut bars. So this is far
 * longer than any gap between the states of a rival still there, and says
 * nothing of whether karts touch, which goes by how old its states are.
 */
export const SCREEN_LAPSES_MS = 1_000;
/** How long a rival drawn in the pipe takes to settle, most of the way, where a pipe of a new length has it, in seconds. */
const SETTLE_SECONDS = 2;
/** How far in from a mouth a rival is drawn to a page whose kart is not in the pipe, in meters: as far as the bore is drawn before it is black. */
const SEEN_IN = PIPE_INSIDE.outside * PIPE_INSIDE.section - 1;

/**
 * Whether karts in the pipe knock each other. The room, which judges by the
 * wire's places, would see karts a meter and a half apart as touching, so
 * they pass through each other, as karts out of touch do.
 */
export const KNOCKS_IN_PIPE = false;

type Quaternion = Vector3 & { w: number };
/** Where a rival is to a page that sees it: in the pipe, or in the open on the course this page's kart is on. */
export type RivalPlace = "open" | "pipe";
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
  // How many meters of this page's own pipe a meter of the line is drawn as,
  // farther in than this page's kart and nearer its mouth. A pipe made longer
  // or shorter changes that at once, and a rival standing in it would jump;
  // so what is drawn follows (`settle`), and only that: what is sent, and
  // what karts touch by, is on the line.
  let ahead = 1;
  let behind = 1;
  /** What those come to: the other way about from `lineDepth`. */
  const settled = () => {
    if (!own) return { ahead: 1, behind: 1 };
    const { all, line, z } = own;
    return { ahead: PIPE_LINE - line > 1e-6 ? (all - z) / (PIPE_LINE - line) : 1, behind: line > 1e-6 ? z / line : 1 };
  };
  /**
   * Where in this page's own pipe a rival so far in on the line is drawn. The
   * mouths have not moved for a rival going through one, so toward each what
   * has yet to settle counts for less, and at its face for nothing.
   */
  const drawnDepth = (depth: number) => {
    const { all, line, z } = own ?? { all: PIPE_LINE, line: 0, z: 0 };
    const to = settled();
    const isAhead = depth >= line;
    const way = isAhead ? (depth - line) / Math.max(PIPE_LINE - line, 1e-6) : (line - depth) / Math.max(line, 1e-6);
    const times = isAhead ? to.ahead + (ahead - to.ahead) * (1 - way ** 3) : to.behind + (behind - to.behind) * (1 - way ** 3);
    return Math.min(all, Math.max(0, z + (depth - line) * times));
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
      // Turned end for end, with all that is drawn in it.
      [ahead, behind] = [behind, ahead];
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
    /** Each frame, `seconds` after the last: rivals drawn in the pipe follow its length. With none given, this kart was set down: they are there at once. */
    settle(seconds = Infinity) {
      const to = settled();
      const share = 1 - Math.exp(-seconds / SETTLE_SECONDS);
      ahead += (to.ahead - ahead) * share;
      behind += (to.behind - behind) * share;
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
      const past = !isInBore({ x, y, z }, WIRE_PIPE);
      if (past && z < WIRE_PIPE / 2) return sent;
      const out = copy(sent);
      out.position = fromPipe(home, x, y, past ? z - WIRE_PIPE + PIPE_LINE : z / squeezed);
      if (!past) stretch(out.velocity, home, 1 / squeezed);
      return out;
    },
    /** Whether a place on the line is in the pipe. */
    isInPipe(position: Vector3) {
      return home !== null && isInBore(toPipe(home, position), PIPE_LINE);
    },
    /**
     * Whether a rival there has the screen across home's own mouth open,
     * going in or coming out: at the mouth, or as near in time as the screen
     * takes to swing, so it is up by when the rival is under it. Not one
     * this page has received nothing from for longer than SCREEN_LAPSES_MS
     * (`silentMs`): it may have lost its connection there.
     */
    opensScreen({ position, velocity }: Pick<LineMotion, "position" | "velocity">, silentMs: number) {
      if (!home || silentMs > SCREEN_LAPSES_MS) return false;
      const { x, y, z } = toPipe(home, position);
      if (Math.abs(z) < AT_MOUTH.along && Math.hypot(x, y) < AT_MOUTH.beside) return true;
      const { origin } = home;
      const to = { x: origin.x - position.x, y: origin.y - position.y, z: origin.z - position.z };
      const nearing = velocity.x * to.x + velocity.y * to.y + velocity.z * to.z;
      return nearing > 0 && (to.x ** 2 + to.y ** 2 + to.z ** 2) / nearing < PIPE_SCREEN.seconds;
    },
    /**
     * Turns a rival's pose, on the line, into this page's own coordinates,
     * in place. Where it is, or null if it is not to be drawn or heard: one
     * in the course this page's kart is not on, or, from outside, one deep
     * in the pipe.
     */
    showHere({ position, rotation }: { position: Vector3; rotation: Quaternion }): RivalPlace | null {
      if (!home || !here) return "open";
      const at = toPipe(home, position);
      // Between two states it may be drawn a little into the wall.
      const inWall = Math.hypot(at.x, at.y) < 2 * PIPE_INSIDE.radius && at.z > BESIDE && at.z < PIPE_LINE - BESIDE;
      if (!inWall && !isInBore(at, PIPE_LINE)) {
        if (at.z > PIPE_LINE / 2 !== away) return null;
        if (away) {
          toHere.point(position);
          toHere.rotation(rotation);
        }
        return "open";
      }
      const depth = away ? PIPE_LINE - at.z : at.z;
      if (!own && depth > SEEN_IN) return null;
      const { x, y, z } = fromPipe(here, away ? -at.x : at.x, at.y, drawnDepth(depth));
      Object.assign(position, { x, y, z });
      toHere.rotation(rotation);
      return "pipe";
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

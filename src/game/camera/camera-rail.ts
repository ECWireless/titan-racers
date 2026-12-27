import * as pc from "playcanvas";

import type { Position3 } from "../contracts";

/**
 * A straight rail the chase camera rides where walls leave it no room to
 * swing: from `origin`, the middle of an opening, `length` along `forward`,
 * the view `height` over that line. It has one open end, at the origin.
 * Its length and whether it is `taking` are read each frame.
 */
export type CameraRailLine = {
  readonly forward: Readonly<Position3>;
  readonly height: number;
  length: number;
  readonly origin: Readonly<Position3>;
  /** How near the line a point is within the walls about it, in meters. */
  readonly reach: number;
  readonly right: Readonly<Position3>;
  /** Whether a view may come onto it now: the kart is within those walls or at the opening, not merely by the line somewhere. One already on it leaves by the opening. */
  taking: boolean;
  readonly up: Readonly<Position3>;
};

export type CameraRailSubject = {
  /** The canvas's shot: how far behind the kart the view rides at rest. */
  distance: number;
  lookBehind: boolean;
  position: Readonly<pc.Vec3>;
  rotation: Readonly<pc.Quat>;
  /** Counts the times the camera was set down afresh (ChaseCamera's `snaps`). */
  snaps: number;
};

/** The chase view gives way to the rail over this far inside the opening, in meters. */
const EASE = 3;
/** How long it takes hold over, at least, in seconds: for a view that comes in from one side. */
const HOLD_SECONDS = 0.3;
/** Moving, it trails by its pace over this, as the chase view does (its POSITION_SHARPNESS), so the opening does not zoom it. */
const TRAIL = 5.5;
/** How fast it takes up a change in the kart's pace, and how fast it swings round after a kart that has turned round, 1/s. */
const FOLLOW = 9;
const TURN = 4;
/** How far past facing the other way than the view the kart must be before the view swings round, in radians. */
const TURN_PAST = 1.9;
/** It looks down by this slope, and by this much more halfway round, where it passes over the kart. */
const DOWN = 0.1;
const DOWN_TURNING = 1.4;
/** How near the wall, as a share of its reach, a view half on the rail may be: so its near plane stays inside. */
const WALL = 0.78;

const smooth = (value: number) => {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
};

/** One frame of a critically damped follow of `to`, itself moving at `toPace`: no lag at a steady pace, no jerk at a sudden stop. */
function follow(at: number, pace: number, to: number, toPace: number, sharpness: number, seconds: number) {
  // How far it was from where the subject was.
  const off = at - (to - toPace * seconds);
  const lead = pace - toPace + sharpness * off;
  const fade = Math.exp(-sharpness * seconds);
  return { at: to + (off + lead * seconds) * fade, pace: toPace + (lead - sharpness * (off + lead * seconds)) * fade };
}

/**
 * Puts a chase view on a rail (CameraRailLine). Inside, the view is on the
 * line behind the kart, looking along it, and follows only how far along
 * the kart is: none of its bobbing, its turns, or its place across. How far
 * it has taken over is by place alone, nothing at the opening and whole
 * EASE inside, of the kart or the view, whichever is deeper: so it is on
 * before the view follows the kart in, and until it has followed it out.
 * Outside it changes nothing.
 */
export class CameraRail {
  /** Whether the view is on it, wholly or in part: walls do not pull it in. */
  railed = false;
  /** How far it has taken over from the chase view, 0 to 1. */
  weight = 0;
  // The kart's place along the line and its pace, smoothed; how far the view
  // trails; which way it looks (0 along the line, half a turn back out); and
  // how far it, and the hold off the walls, have taken hold.
  private along = 0;
  private pace = 0;
  private trail = 0;
  private turnNow = 0;
  private turnPace = 0;
  private turnTo = 0;
  private hold = 0;
  private grip = 0;
  private seen = 0;
  private snaps = -1;
  private readonly toLine = new pc.Mat4();
  private readonly fromLine = new pc.Mat4();
  private readonly up = new pc.Vec3();
  private readonly kart = new pc.Vec3();
  private readonly chaseAt = new pc.Vec3();
  private readonly railAt = new pc.Vec3();
  private readonly eye = new pc.Vec3();
  private readonly facing = new pc.Vec3();
  private readonly chaseTurn = new pc.Quat();
  private readonly railTurn = new pc.Quat();

  constructor(private line: CameraRailLine) {
    this.lay(line);
  }

  private lay(line: CameraRailLine) {
    this.line = line;
    const { forward, origin, right, up } = line;
    this.fromLine.data.set([right.x, right.y, right.z, 0, up.x, up.y, up.z, 0, forward.x, forward.y, forward.z, 0, origin.x, origin.y, origin.z, 1]);
    this.toLine.copy(this.fromLine).invert();
    this.up.set(up.x, up.y, up.z);
  }

  /**
   * Goes over to another line, the same one laid from its other end: a place
   * `z` along the old is `length` − `z` along the new. The view stays as it is.
   */
  turn(line: CameraRailLine, length: number) {
    this.lay(line);
    this.along = length - this.along;
    this.seen = length - this.seen;
    this.pace = -this.pace;
    this.trail = -this.trail;
    // The other way along is half a turn on.
    this.turnNow += Math.PI;
    this.turnTo += Math.PI;
  }

  /** Moves the camera, once the chase view has placed it. */
  apply(seconds: number, camera: pc.Entity, subject: CameraRailSubject) {
    const { length, reach, taking } = this.line;
    const { chaseAt, eye, facing, kart, railAt } = this;
    this.toLine.transformPoint(subject.position as pc.Vec3, kart);
    (subject.rotation as pc.Quat).transformVector(pc.Vec3.FORWARD, facing);
    this.toLine.transformVector(facing, facing);
    this.toLine.transformPoint(camera.getPosition(), chaseAt);
    const fresh = this.followKart(seconds, Math.atan2(facing.x, facing.z), subject.snaps);

    const within = (at: pc.Vec3) => at.z > 0 && at.z < length && Math.hypot(at.x, at.y) < reach * 1.25;
    const way = Math.cos(this.turnNow);
    const ahead = subject.lookBehind ? -1 : 1;
    // Driving, it trails; backing, it does not close in; between the two it eases.
    const trail = way * this.trail;
    const behind = subject.distance + (ahead > 0 ? (trail + Math.hypot(trail, 0.15)) / 2 : 0);
    railAt.set(0, this.line.height, this.along - way * ahead * behind);
    if (taking && (within(kart) || within(chaseAt))) this.railed = true;
    // A kart driven off to one side outside takes the view with it.
    const near = kart.z > 0 ? 1 : smooth((3 - Math.hypot(kart.x, kart.y)) / 1.5);
    const depth = Math.max(kart.z, chaseAt.z, railAt.z);
    if (depth <= 0 || near === 0 || (!taking && kart.z > 0)) this.railed = false;
    this.hold = this.railed ? Math.min(1, this.hold + seconds / HOLD_SECONDS) : 0;
    this.weight = smooth(depth / EASE) * near * smooth(this.hold);
    // By the opening, the view is held off the walls before and after it is on the rail.
    const by = this.railed || (taking && chaseAt.z > -1 && chaseAt.z < EASE && Math.hypot(chaseAt.x, chaseAt.y) < reach * 2);
    // It lets go as gently as it takes hold, but for a kart set down elsewhere.
    this.grip = fresh ? Number(by) : Math.min(1, Math.max(0, this.grip + (by ? seconds : -seconds) / HOLD_SECONDS));
    if (!this.railed && this.grip === 0) return;

    this.chaseTurn.copy(camera.getRotation());
    facing.set(Math.sin(this.turnNow) * ahead, -(DOWN + DOWN_TURNING * (1 - way * way)), way * ahead);
    this.fromLine.transformVector(facing, facing);
    camera.setPosition(this.fromLine.transformPoint(railAt, eye));
    camera.lookAt(eye.add(facing), this.up);
    this.railTurn.copy(camera.getRotation());
    camera.setRotation(this.chaseTurn.slerp(this.chaseTurn, this.railTurn, this.weight));
    eye.lerp(chaseAt, railAt, this.weight);
    // Kept off the wall, more softly the nearer it is, and freely by a meter outside.
    const off = Math.hypot(eye.x, eye.y) / ((reach * WALL) / Math.max(1 - Math.max(0, -eye.z), 1e-3));
    if (off > 0.6) {
      const held = 1 + ((0.6 + 0.4 * Math.tanh((off - 0.6) / 0.4)) / off - 1) * this.grip;
      eye.x *= held;
      eye.y *= held;
    }
    camera.setPosition(this.fromLine.transformPoint(eye, eye));
  }

  /** Follows the kart's place along the line, and which way it faces. Whether it was set down afresh. */
  private followKart(seconds: number, heading: number, snaps: number) {
    const { z } = this.kart;
    const moved = z - this.seen;
    this.seen = z;
    if (this.snaps !== snaps) {
      // Set down afresh: at rest behind it at once.
      this.snaps = snaps;
      this.along = z;
      this.hold = 1;
      this.pace = this.trail = this.turnPace = 0;
      this.turnNow = this.turnTo = Math.abs(heading) < Math.PI / 2 ? 0 : Math.PI;
      this.railed = false;
      return true;
    }
    if (seconds <= 0) return false;
    const along = follow(this.along, this.pace, z, moved / seconds, FOLLOW, seconds);
    this.along = along.at;
    this.pace = along.pace;
    this.trail += (this.pace / TRAIL - this.trail) * (1 - Math.exp(-TRAIL * seconds));
    // It swings round only once the kart is well past square across, the way the kart went.
    const past = Math.atan2(Math.sin(heading - this.turnTo), Math.cos(heading - this.turnTo));
    if (Math.abs(past) > TURN_PAST) this.turnTo += Math.sign(past) * Math.PI;
    const round = follow(this.turnNow, this.turnPace, this.turnTo, 0, TURN, seconds);
    this.turnNow = round.at;
    this.turnPace = round.pace;
    return false;
  }
}

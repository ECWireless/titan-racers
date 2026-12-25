import { add, cross, scaled, type Vector3 } from "../enclosure/island-three";
import { createRigidTurn } from "../physics/rigid-turn";
import type { BackRoadBox } from "./course-back-road";

// The inside of the drain pipe that joins the two courses' back roads
// (PR 8.9.3), the same in both worlds: its measure, its solids, and the way
// in from the ground before it, worked out in the pipe's own frame. It is
// drawn and lit by course-pipe-scene.ts.
//
// Outside, the two mouths stand 18 m apart (BACK_ROAD_HALT.pipe.length), and
// each world shows only its own; inside, the pipe runs `sections` of
// `section` meters in from a world's own mouth, on past where the other
// mouth stands. So nothing of the inside stands or is drawn but for a kart,
// or a camera, that came in by the mouth (passesPipe).
//
// A kart drives through it from one world to the other: past its middle its
// course is changed (course-crossing.ts) while the kart drives on where it
// is, in the old course's coordinates, and then the kart and the pipe about
// it are taken to the new course's, the pipe turned end for end (turnPipe).

/**
 * The pipe's inside, in meters.
 *
 * - `sections` precast sections, each `section` long (the model
 *   pipe-section), laid joint to joint from the back of the headwall, which
 *   is `through` meters thick at the bore, its ring included.
 * - The bore's `radius`, and its flat bed's top `bed` below its axis: 10 cm
 *   over its lowest point, `bedHalf` wide either side.
 * - `stop`: how far short of its end a kart is stopped, by a solid it never
 *   sees; it is slowed to it at `slowing` (m/s²), its middle `nose` behind
 *   its nose.
 * - `outside`: how many of the sections lie wholly under the bank's top in
 *   both worlds, so are drawn for a camera outside.
 * - `ramp`: the ground made up to the bed's height before each world's
 *   mouth, `half` its width: from how far before it, and the places [along,
 *   height] it passes. The river's comes up its channel; the village's comes
 *   down from the apron, over the forebay's side, which crosses the pipe's
 *   line and would tip a kart to one side just before the mouth.
 */
export const PIPE_INSIDE = {
  bed: 0.5,
  bedHalf: 0.3317,
  nose: 0.3,
  outside: 5,
  radius: 0.6,
  ramp: { back: [-8.6, [-5.2, -0.115]], half: 1.4, river: [-4] },
  section: 2.4,
  sections: 25,
  slowing: 9,
  stop: 2,
  through: 0.45,
} as const;

/**
 * How a kart's course is changed under it in the pipe, in meters.
 *
 * - Past the `middle`, going in, the change begins. Once it is made the
 *   middle is `past` farther in than the kart, if that is deeper, so a kart
 *   that comes out changes nothing back.
 * - Until the new course stands, the far end is kept `clear` ahead of the
 *   kart, a small white dot, by putting on `sections` more at a time, up to
 *   `most` in all; there the kart is eased to a stop (pipeSpeedLimit).
 * - The old mouth has nothing behind it: a kart that turns round is eased to
 *   a stop `hold` short of it.
 */
export const PIPE_CHANGE = { clear: 32, hold: 16, middle: 30, most: 50, past: 6, sections: 5 } as const;

/** How far in from the ring's face a pipe of so many sections ends, in meters. */
export const pipeEnd = (sections: number = PIPE_INSIDE.sections) => PIPE_INSIDE.through + sections * PIPE_INSIDE.section;

/**
 * The pipe's own frame in a world: from the middle of the face of its own
 * mouth's ring, on the bore's axis, `forward` into the pipe, `up` square to
 * its bed, and `right` across it (`up` × `forward`, as a model's axes are).
 * A place in it is x across, y up from the axis, and z in from the mouth.
 */
export type PipeFrame = Readonly<{ forward: Vector3; origin: Vector3; right: Vector3; up: Vector3 }>;

/** The frame of the pipe behind a headwall whose foot's middle is `foot`, its own up `wallUp`, the bore running along `forward`. */
export function layPipe({ foot, forward, thickness, up, wallUp }: { foot: Vector3; forward: Vector3; thickness: number; up: Vector3; wallUp: Vector3 }): PipeFrame {
  const face = thickness / 2 - PIPE_INSIDE.through;
  return { forward, origin: add(add(foot, wallUp, PIPE_INSIDE.radius), forward, face), right: cross(up, forward), up };
}

/** A course point in the pipe's frame. */
export function toPipe({ forward, origin, right, up }: PipeFrame, point: Vector3, out: Vector3 = { x: 0, y: 0, z: 0 }) {
  const [x, y, z] = [point.x - origin.x, point.y - origin.y, point.z - origin.z];
  out.x = x * right.x + y * right.y + z * right.z;
  out.y = x * up.x + y * up.y + z * up.z;
  out.z = x * forward.x + y * forward.y + z * forward.z;
  return out;
}

/** The course point of a place in the pipe's frame. */
export const fromPipe = ({ forward, origin, right, up }: PipeFrame, x: number, y: number, z: number) =>
  add(add(add(origin, right, x), up, y), forward, z);

/**
 * Whether a place in the pipe's frame is in the bore, of a pipe ending at
 * `end`. A place alone does not say a kart is in the pipe: past the bank
 * the longer inside runs on through that world's open air (passesPipe).
 */
export const isInBore = ({ x, y, z }: Vector3, end: number) => z > 0 && z < end && Math.hypot(x, y) < PIPE_INSIDE.radius + 0.1;

/**
 * Whether a kart that went from `from` to `to`, places in the pipe's frame,
 * is in the pipe now, given whether it `was`: it comes in only through the
 * ring at the mouth, and stays in until it is out by it.
 */
export function passesPipe(was: boolean, from: Vector3, to: Vector3, end: number) {
  if (was) return isInBore(to, end);
  if (from.z > 0 || !isInBore(to, end)) return false;
  // Where it crossed the ring's face.
  const part = -from.z / (to.z - from.z);
  return Math.hypot(from.x + (to.x - from.x) * part, from.y + (to.y - from.y) * part) < PIPE_INSIDE.radius + 0.1;
}

/**
 * Whether a kart at a place in the pipe's frame is on the ground just before
 * the mouth, about to come in: there the inside's solids stand already, and
 * what crosses the bore outside does not. `was`: it already was, so on the
 * line it does not come and go.
 */
export const isBeforeMouth = ({ x, y, z }: Vector3, was: boolean) => z > (was ? -3.5 : -3) && z <= 0 && Math.abs(x) < 2 && Math.abs(y) < 1.2;

/**
 * The most a kart `room` meters short of a place it is not to pass may go
 * toward it, in m/s: none too fast to stop there, slowing evenly. Past it,
 * less than none: it is brought back, so one that is driven on against the
 * hold, step after step, comes to rest within a centimeter or two of it.
 */
const speedToward = (room: number) => (room >= 0 ? Math.sqrt(2 * PIPE_INSIDE.slowing * room) : Math.max(-1, 10 * room));

/** The most a kart's middle, `z` in from the mouth, may drive on into a pipe ending at `end`, in m/s: to a stop before the solid across it. */
export const pipeSpeedLimit = (z: number, end: number) => speedToward(end - PIPE_INSIDE.stop - PIPE_INSIDE.nose - z);

/** The same for a kart going back out, while the mouth has nothing behind it: to a stop PIPE_CHANGE's `hold` short of it. */
export const pipeSpeedLimitOut = (z: number) => speedToward(z - PIPE_CHANGE.hold);

/** What a kart going `along` the pipe, in m/s, is held to: at its far end, and, `between` two courses, short of its mouth too. */
export const holdPipeSpeed = (along: number, z: number, end: number, between: boolean) =>
  Math.max(between ? -pipeSpeedLimitOut(z) : -Infinity, Math.min(pipeSpeedLimit(z, end), along));

/** How many sections a pipe of `sections` must have for a kart `z` in from its mouth while its far end is not to be reached. */
export function lengthenPipe(z: number, sections: number) {
  let count = sections;
  while (count < PIPE_CHANGE.most && pipeEnd(count) - z < PIPE_CHANGE.clear) count = Math.min(PIPE_CHANGE.most, count + PIPE_CHANGE.sections);
  return count;
}

/** How far in from the other mouth a place `z` in from this one is, in a pipe ending at `end`: joints come where joints were. */
export const fromOtherMouth = (z: number, end: number) => end + PIPE_INSIDE.through - z;

/**
 * The move of a kart in a pipe ending at `end`, laid in one course's frame,
 * to the same place in the same pipe as it lies in the other course's,
 * which is laid in from the other mouth: half a turn about its up.
 */
export function turnPipe(from: PipeFrame, to: PipeFrame, end: number) {
  const { forward, right, up } = to;
  return createRigidTurn(from, { forward: scaled(forward, -1), origin: fromPipe(to, 0, 0, fromOtherMouth(0, end)), right: scaled(right, -1), up });
}

/** Where in the pipe a kart is set back by a reset, in meters from its mouth, and the way it faces: 1 in, −1 out. */
export type PipeMarker = { way: 1 | -1; z: number };
const FIRST_MARKER = 3;
const MARKER_EVERY = 5 * PIPE_INSIDE.section;

/** The marker a kart in the pipe passed going from `from` to `to`, in meters from its mouth; null if none. A longer pipe has more of them. */
export function passedPipeMarker(from: number, to: number): PipeMarker | null {
  const place = (k: number) => FIRST_MARKER + k * MARKER_EVERY;
  const past = (z: number) => Math.floor((z - FIRST_MARKER) / MARKER_EVERY);
  const [a, b] = [past(from), past(to)];
  if (a === b) return null;
  if (b > a) return b >= 0 ? { way: 1, z: place(b) } : null;
  return a >= 0 ? { way: -1, z: place(Math.max(b + 1, 0)) } : null;
}

/** One of the pipe's boxes; the road adds how far along it each is built. */
type PipeBox = Omit<BackRoadBox, "s">;
/** The faces of the bore's upright sides, [in from the mouth, out from the bed's middle] in meters, the last held to the pipe's end. */
const SIDES = [[0, 0.6], [1.2, 0.45], [4, 0.385]] as const;
/** The channel's wet precast concrete, as the ground before each mouth is (BACK_ROAD_COLORS.channel). */
const CONCRETE = { color: [0.2, 0.19, 0.17], finish: "concrete", surface: "concrete" } as const;

/**
 * The solids of a pipe of so many sections:
 *
 * - its bed, which wheels ride, level from the ring's face, about a section
 *   to a box (a wheel's sweep finds the top of a box 60 m long only roughly,
 *   and one time in fifty not at all);
 * - its sides, upright from under the bed to near the bore's axis, a little
 *   in from the round wall that is seen: a bumper thrown at the round wall's
 *   foot would be tipped up it, and the kart rolled. From the bore's full
 *   width at the ring's face they close in by `SIDES`, so a kart that comes
 *   in aslant or off to one side meets no end of anything but the headwall,
 *   and is turned along them into the bore;
 * - its round wall and roof over them, as seven planks its whole length, so
 *   no bumper meets a seam. Wheels ride neither these nor the sides;
 * - and the solid no one sees across it, short of its end.
 */
export function pipeSolids(frame: PipeFrame, sections: number = PIPE_INSIDE.sections): PipeBox[] {
  const { bed, radius, stop } = PIPE_INSIDE;
  const end = pipeEnd(sections);
  const { forward, right, up } = frame;
  const box = (name: string, kind: PipeBox["kind"], center: Vector3, halfExtents: Vector3, axes: Pick<PipeBox, "forward" | "right" | "up"> = { forward, right, up }): PipeBox => ({
    ...CONCRETE,
    ...axes,
    center,
    halfExtents,
    hidden: true,
    kind,
    name: `pipe-${name}`,
  });
  const bedLength = end / sections;
  const boxes = [
    ...Array.from({ length: sections }, (_, k) => box("bed", "drivable", fromPipe(frame, 0, -bed - 0.05, (k + 0.5) * bedLength), { x: radius, y: 0.05, z: bedLength / 2 })),
    box("stop", "solid", fromPipe(frame, 0, 0, end - stop + 0.1), { x: radius, y: radius, z: 0.1 }),
  ];
  const [thick, count] = [0.05, 12];
  for (let k = 3; k <= count - 3; k++) {
    const angle = (2 * Math.PI * k) / count;
    // Inward from the plank's middle, and along it round the bore.
    const inward = add(scaled(right, -Math.sin(angle)), up, Math.cos(angle));
    const round = add(scaled(right, Math.cos(angle)), up, Math.sin(angle));
    const out = radius + thick;
    boxes.push(
      box(`wall-${k}`, "solid", fromPipe(frame, Math.sin(angle) * out, -Math.cos(angle) * out, end / 2), { x: radius * Math.tan(Math.PI / count) + 0.01, y: thick, z: end / 2 }, { forward, right: round, up: inward }),
    );
  }
  const [foot, top, half] = [-0.6, -0.1, 0.12];
  for (const side of [-1, 1]) {
    [...SIDES, [end, SIDES.at(-1)![1]] as const].forEach(([z1, x1], k, path) => {
      if (k === 0) return;
      const [z0, x0] = path[k - 1]!;
      const lean = (side * (x1 - x0)) / (z1 - z0);
      const turn = 1 / Math.hypot(1, lean);
      const along = add(scaled(forward, turn), right, lean * turn);
      const across = add(scaled(right, turn), forward, -lean * turn);
      const face = fromPipe(frame, (side * (x0 + x1)) / 2, (foot + top) / 2, (z0 + z1) / 2);
      boxes.push(
        box(`wall-side-${side < 0 ? "a" : "b"}-${k}`, "solid", add(face, across, side * half), { x: half, y: (top - foot) / 2, z: (z1 - z0) / 2 / turn }, { forward: along, right: across, up }),
      );
    });
  }
  return boxes;
}

/**
 * The way in: the ground before the mouth made up to the bed's height, so
 * no wheel meets the headwall's rim. A concrete ramp down (the village) or
 * up (the river) to the ring by `ramp`'s heights, its foot a little under
 * the ground (`groundAt`, its height in the pipe's frame), and a level lip
 * on through the headwall to the first section's bed.
 */
export function pipeWayIn(frame: PipeFrame, road: "back" | "river", groundAt: (z: number) => number): PipeBox[] {
  const { bed, bedHalf, ramp, through } = PIPE_INSIDE;
  const { forward, right, up } = frame;
  const depth = 0.1;
  const [foot, ...rest] = ramp[road];
  const heights: Array<readonly [number, number]> = [[foot, groundAt(foot) - 0.015], ...rest, [0, -bed]];
  return [
    ...heights.slice(1).map(([z1, y1], k) => {
      const [z0, y0] = heights[k]!;
      const rise = (y1 - y0) / (z1 - z0);
      const turn = 1 / Math.hypot(1, rise);
      const top = add(scaled(up, turn), forward, -rise * turn);
      return {
        ...CONCRETE,
        center: add(fromPipe(frame, 0, (y0 + y1) / 2, (z0 + z1) / 2), top, -depth),
        forward: add(scaled(forward, turn), up, rise * turn),
        halfExtents: { x: ramp.half, y: depth, z: (z1 - z0) / 2 / turn },
        kind: "drivable" as const,
        name: `${road}-road-pipe-ramp-${k + 1}`,
        right,
        up: top,
      };
    }),
    {
      ...CONCRETE,
      center: fromPipe(frame, 0, -bed - depth / 2, through / 2),
      forward,
      halfExtents: { x: bedHalf + 0.01, y: depth / 2, z: through / 2 },
      kind: "drivable",
      name: `${road}-road-pipe-lip`,
      right,
      up,
    },
  ];
}

const DRAIN_PLATE = { half: { across: 2.4, along: 1.9 }, s: 756.4, t: 6.6, thick: 0.06 } as const;
/**
 * A steel plate over the village's drain where it crosses the apron in line
 * with the pipe: the drain's far curb, 8 cm high, would stop a kart coming
 * straight out. A centimeter proud of the apron.
 */
export function pipeDrainPlate({ haltLevel, point, upAt }: { haltLevel: number; point: (s: number, t: number, h: number) => Vector3; upAt: (s: number, t: number) => Vector3 }): PipeBox {
  const { half, s, t, thick } = DRAIN_PLATE;
  const up = upAt(s, t);
  const top = haltLevel + 0.01;
  const [from, to] = [point(s - half.along, t, top), point(s + half.along, t, top)];
  const run = add(to, from, -1);
  const forward = scaled(run, 1 / Math.hypot(run.x, run.y, run.z));
  return {
    color: [0.3, 0.3, 0.31],
    center: add(point(s, t, top), up, -thick / 2),
    finish: "concrete",
    forward,
    halfExtents: { x: half.across, y: thick / 2, z: half.along },
    kind: "drivable",
    name: "back-road-pipe-plate",
    right: cross(up, forward),
    surface: "concrete",
    up,
  };
}

/**
 * What of a world's own building crosses the longer inside, or lines the
 * short pipe seen from outside: the short pipe's planks, its closed end on
 * the river road, and the village's headwall on the river's side.
 */
export const crossesPipe = (name: string) => /^(back-road-pipe-\d+|river-road-pipe-(plank-\d+|end)|back-road-headwall-river-.+)$/.test(name);

/**
 * The feet of the open mouth's own headwall, under the bore's curve: a hand
 * higher than the bed and square to a kart, so while the pipe is open its
 * sides (pipeSolids) stand for them.
 */
export const isMouthFoot = (name: string) => /^(back-road-headwall-halt|river-road-headwall)-(left|right)-foot$/.test(name);

/**
 * The screen of bars across a mouth. It hangs from its top edge, and opens as
 * the flap of an outfall does: outward and up to level, over `seconds`,
 * slowly at either end. How it opens is this function's alone.
 */
export const PIPE_SCREEN = { seconds: 1.5, turn: 90 } as const;

/** How far the screen has turned about its top edge, outward, in degrees, `seconds` after it began to open. */
export function swingPipeScreen(seconds: number) {
  const share = Math.min(1, Math.max(0, seconds / PIPE_SCREEN.seconds));
  return PIPE_SCREEN.turn * share * share * (3 - 2 * share);
}

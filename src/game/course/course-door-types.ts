/** A door's build: its leaf's mass, its latch if it has one, and its hinge's friction. */
export type CourseDoorType = {
  /** The hinge's friction, N·m. */
  hingeFriction: number;
  /**
   * The impulse at which the latch gives, N·s (see course-doors.ts), or null
   * for a door with no latch, which only its hinge's friction holds shut.
   */
  latchImpulse: number | null;
  /** The leaf's mass, kg. */
  mass: number;
  /**
   * It swings both ways from shut, to its stop either side, as a field gate
   * does; otherwise only toward its document's opening face, from its frame.
   * A course document names one opening face, so this belongs to the type.
   */
  bothWays?: true;
  /**
   * How much of the leaf's swing its stops send back, 0 to 1 (the hinge
   * limit's relaxation, which Bullet applies as a bounce); otherwise 1.
   */
  stopBounce?: number;
  /**
   * It takes the habitat's gravity where it hangs, so a leaf hung with its
   * hinge leaning from plumb (its document's tilt) falls open or shut by its
   * own weight; otherwise it is hung plumb and gravity turns nothing.
   */
  weighted?: true;
};

type CourseDoorTypeReference = { id: string; version: number };

// A published door type version never changes; new values are a new version.
const COURSE_DOOR_TYPES: Readonly<
  Record<string, Readonly<Record<number, CourseDoorType>>>
> = {
  // A hollow steel utility door, 1.0 × 2.1 m and 45 mm thick, on a hinge
  // that turns freely. Its worn latch gives to a 1.85 kg kart hitting it
  // square and low: at about 4.5 m/s halfway across its latch side, about
  // 6 m/s at its middle, and about 10 m/s beside its hinge, as measured on
  // the vendored Ammo build. A Balanced kart crossing a 4.5 m tunnel from a
  // standstill at its far wall reaches about 7 m/s.
  "door.worn-steel": {
    1: { hingeFriction: 2, latchImpulse: 5.5, mass: 40 },
    // The same leaf on the same hinge, its latch long gone: it rests shut
    // until any kart's hit swings it open.
    2: { hingeFriction: 2, latchImpulse: null, mass: 40 },
  },
  // A lath wicket gate, 0.82 × 0.96 m: two stiles and five thin cedar laths
  // on two ledges and a brace, about 3 kg, its latch left up. Its dry strap
  // hinges hold it where it is pushed, so it rests shut and never flaps.
  // The leaf has to be this light for a 1.85 kg kart: on the vendored Ammo
  // build, a kart driving into the middle of a 5 kg leaf at 3 m/s stalled
  // against it and was swung round into the hinge post, while this one lets
  // it through at 3 m/s with the throttle held, turned about 40° toward the
  // hinge, and at 6 m/s turned under 30°.
  "door.wicket-gate": {
    1: { hingeFriction: 0.3, latchImpulse: null, mass: 3 },
  },
  // One leaf of a pair of cedar lath hurdle gates, 1.795 × 1.14 m, of the
  // wicket gates' make and as light for the same 1.9 kg karts: two stiles
  // 45 × 35 mm, 1.14 m long (0.00359 m³), five laths 55 × 12 mm across the
  // whole 1.795 m (0.00592 m³), and a brace of the same lath, 1.95 m from
  // the heel's foot to the head's top (0.00129 m³): 0.0108 m³ of cedar at
  // 370 kg/m³, 4.0 kg. It swings both ways on greased pins either side of
  // its middle. A real pair has a drop bolt on one leaf and a latch between
  // the two; here each leaf's own worn latch holds its meeting end where it
  // is, and that is enough. At 3.6 it holds a kart that meets the pair at
  // 2 m/s and shoves on (only the Speed kart, outward near the middle, gets
  // through), and gives to one at 3.5 m/s on either leaf's meeting half;
  // straight on the middle, the two latches share the hit, so it takes a
  // harder one. Its pins' friction is light and its stops are dead (a leaf
  // flung onto one at speed would otherwise bounce back across the lane),
  // so a leaf swung open rests on its stop either way.
  "door.field-gate": {
    1: { bothWays: true, hingeFriction: 0.1, latchImpulse: 3.6, mass: 4, stopBounce: 0.2, weighted: true },
  },
};

export function getCourseDoorType({
  id,
  version,
}: CourseDoorTypeReference): CourseDoorType | null {
  const versions = Object.hasOwn(COURSE_DOOR_TYPES, id)
    ? COURSE_DOOR_TYPES[id]
    : undefined;
  return versions && Object.hasOwn(versions, version) ? versions[version] : null;
}

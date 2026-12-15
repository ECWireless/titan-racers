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

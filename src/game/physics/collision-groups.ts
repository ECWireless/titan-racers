export const PHYSICS_GROUP = {
  drivableSurface: 1 << 8,
  solidObstacle: 1 << 9,
  kart: 1 << 10,
  wheelProbe: 1 << 11,
  /** Things a kart knocks about (course-loose-objects.ts). */
  looseObject: 1 << 12,
  /** A kart's tire as a solid, for light loose things (kart-wheel-pushers.ts). */
  kartWheel: 1 << 13,
  /** A loose thing light enough for a tire to shove, besides `looseObject`. */
  looseLight: 1 << 14,
  /**
   * In a room, another kart's box, where it is drawn: only this page's own
   * moving loose things meet it (course-loose-objects.ts).
   */
  rivalKart: 1 << 15,
} as const;

const LOOSE_OBJECT_MASK =
  PHYSICS_GROUP.drivableSurface |
  PHYSICS_GROUP.solidObstacle |
  PHYSICS_GROUP.kart |
  PHYSICS_GROUP.looseObject;

export const PHYSICS_MASK = {
  drivableSurface:
    PHYSICS_GROUP.kart | PHYSICS_GROUP.wheelProbe | PHYSICS_GROUP.looseObject,
  solidObstacle: PHYSICS_GROUP.kart | PHYSICS_GROUP.looseObject,
  kart:
    PHYSICS_GROUP.drivableSurface |
    PHYSICS_GROUP.solidObstacle |
    PHYSICS_GROUP.looseObject,
  // A hung door meets only karts: it swings past its frame and walls.
  door: PHYSICS_GROUP.kart,
  // Loose things rest on the ground, meet solids, karts, and each other;
  // a wheel's probe passes them, so the kart's body pushes them.
  looseObject: LOOSE_OBJECT_MASK,
  // A light one meets the kart's tires too.
  looseLight: LOOSE_OBJECT_MASK | PHYSICS_GROUP.kartWheel,
  // A tire meets only light loose things: never the ground it rolls on,
  // the kart, a wall, a door, or a heavy thing the kart's body shoves.
  kartWheel: PHYSICS_GROUP.looseLight,
  wheelSupport: PHYSICS_GROUP.drivableSurface,
  rivalKart: PHYSICS_GROUP.looseObject,
} as const;

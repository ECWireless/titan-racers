# Course Interactables System

**Maturity:** Candidate (PR 6.9, 2026-11-08; loose things, PR 8.5.4,
2026-12-06).

## Purpose And Scope

How Titan Racers builds course objects that change state during a race, by
the [course interactables standard](../../game-concepts/course-interactables/README.md)
on [Ammo constraints](../../tools/playcanvas-ammo/constraints/README.md).
So far there are two kinds: the hung door (one door, Falls View Park's
door 4) and loose things (53 on Longeron Crossing, 6 in Falls View
Park's store room). Read it before adding
either, or changing how they are built, sound, light, or reset.

## Source Ownership

- `src/game/course/course-door-types.ts`: the versioned door types and
  their values.
- `src/game/course/course-document.ts`: `door`, `loose`, and `attachedTo`
  (`door` from schema version twelve, `loose` from fourteen; see
  [course data](../course-data/README.md)).
- `src/game/course/course-loose-types.ts`: the versioned loose types, each
  a real thing's mass, friction, and restitution.
- `src/game/course/course-loose-objects.ts`: `getCourseLooseBodies` (each
  loose thing and its attached parts as one compound body about its center
  of volume), `CourseLooseWorld` (the bodies' gravity, stops, reset, and
  poses), and `addCourseLooseObjects`, which frees a built course's loose
  things.
- `src/game/course/kart-wheel-pushers.ts`: the kart's tires as solids for
  light loose things.
- `src/game/course/course-doors.ts`: each door's frame from its document
  (`getCourseDoorFrame`), its hinge and any latch (`CourseDoorJoint`), and
  `addCourseDoors`, which hangs a built course's doors.
- `src/game/audio/impact-sounds.ts` (`playDoorSound`) and
  `src/game/audio/race-audio.ts` (`playDoor`): the latch's clack and the
  stop's thud.
- `src/components/solo-time-trial-canvas.tsx`: hangs the doors after the
  course and its lamps are built, keeps them out of the static batch, sets
  their hinge friction from each step's substeps, plays their events, and
  closes them on Restart and Race again.
- `src/game/room/room-doors.ts`: when a page applies another's opening;
  `room-rules.ts` keeps each door's first claim, `room-protocol.ts` carries
  the claim (`open`) and the race's openings, and `room-connection.ts`
  resends a claim with the states the room missed (protocol 4).
- `src/game/course/falls-view-park.v14.json`: door 4, its parts, and the
  store room.
- `src/game/course/longeron-crossing-blockout.ts`: which of Longeron
  Crossing's things are loose, and their types.
- `src/game/course/course-posters.ts` and `posters/lucky-lady.ts`: the
  store room's print of The Lucky Lady.

## Behavior And Invariants

- `addCourseDoors` takes each door the builder made as a static box and
  makes it the leaf of a dynamic body named for the door, carrying its
  attached parts. The body's collider is the authored one, in the solid
  obstacle group with a mask of karts alone, so it swings through its frame
  and walls. It takes no world gravity: it is hung plumb, and world gravity
  is the kart's habitat field.
- The hinge pin runs up the leaf's hinge edge, on the face it opens toward,
  with stops at closed and at `stop`. Its friction is a motor holding zero
  speed. A type with a latch adds a point-to-point joint at the free edge's
  mid-height, inset 5 cm, with the type's breaking impulse. Past 1° open
  the door has opened: any latch is removed, the door's lamp comes on, and
  a latch, if it had one, clacks. The leaf meeting either stop at 0.1 m/s
  or more thuds. Both sounds fade with distance from the kart (full within
  3 m).
- `door.worn-steel@2`, door 4's, is a 40 kg leaf with 2 N·m of hinge
  friction and no latch: the friction alone holds it shut, and it stays
  shut at rest (tested). Harder hits swing it wider (tested). Measured once
  by hand on the vendored Ammo build at 4 substeps, a Balanced-mass kart
  hitting it square and low swings it about 2°, 11°, 38°, and 68° at 1.5,
  3, 6, and 10 m/s at its middle, and about 1°, 4°, 17°, and 35° 0.3 m from
  the hinge; a scrape along its tunnel face at 8 m/s and 10° moves it 0.6°
  heading toward the free edge and catches that edge (30°) heading toward
  the hinge; a full 34 N push opens it to its stop in about 2 s.
- `door.worn-steel@1` is the same leaf held by a worn latch that gives at
  5.5 N·s, about 6 m/s square at its middle. Stored revisions of the course
  still race it.
- Door 4 is the north tunnel's, 1.0 × 2.1 m and 45 mm thick, flush with the
  wall's tunnel face. It hangs on its north edge and opens 90° into the
  store room, to rest by the room's north wall. Its handle on each face,
  kick plate, and number ride on it. Its wall is split around the doorway,
  with a lintel above 2.1 m.
- The store room is 2.1 × 3.6 m inside and 2.3 m high, with a concrete
  floor level with the tunnel's, under the berm's slab. Its work light
  (`tunnel-store-room-light`, the course's 21st indoor lamp) is dark until
  door 4 opens; its packing light (a tunnel lamp, the 22nd) is always on,
  as a light left on in a store is, and lights the room clearly. It leads
  nowhere, so the run check, gates, and recordings are unchanged.
- The room is a homesteader's store at true scale, each thing built from
  its real parts. No solid in it is painted in a road-paint finish
  (`line`, `hazard`): paint is drawn toward the camera, so such a solid's
  edge-on faces show through the wall. Its poster, on a plywood board
  facing the doorway, is The Lucky Lady, the homebuilt sphere that carries
  a family out to homestead the asteroids in G. K. O'Neill's The High
  Frontier (1976).
- In a room (protocol 4), the page whose kart first opens the door past 1°
  has it open at once and sends `open`: the door, the step's race time, and its
  free edge's speed. The room keeps a race's first claim per door, if the
  claimant is racing and its last accepted state was within 1.5 m of the
  door's closed centre across the ground, and lists the race's openings in
  its snapshot, so a returning page finds them. A claim made while the
  connection is down is resent in order among the missed states, so the
  room checks it against where the kart then was. Every other page swings
  the door at that speed once the opener, as drawn there, reaches the
  claim's race time, so the hit is seen first; an opening 1.5 s past, or
  whose opener isn't drawn, opens at rest on its stop, lamp lit and
  silent. After that each page's door answers only its own kart. A room's
  course carries at most four doors.
- Doors close at a race's start (the course is built closed), on Restart,
  and on Race again (`courseDoors.reset()` in `restartRace`). A kart's own
  reset or recovery leaves them as they are.
- The editor draws a door as its static box, closed; doors have no editor
  control.

### Loose Things

- `addCourseLooseObjects` takes each loose thing the builder made as a
  static box (or sphere), strips its static body, and makes it and its
  `attachedTo` parts one dynamic body named for it, with its type's mass.
  A chair is one body of six parts. Solo races only: in a room the course
  keeps them static, as built.
- A thing of 1.2 kg or less (`LOOSE_LIGHT_MASS`) is light, and the tires
  meet it: 39 of Longeron Crossing's 53 (crockery, shoes, boots, ball,
  cushions, nursery pots, the plastic watering can) and the store room's
  broom. The chairs, clay pots, toy box, and toy wagon meet
  only the kart's body. Wheel probes never hit loose things, so a kart
  never stands on a shoe. The groups and masks are the
  [collision system's](../collisions/README.md).
- Each takes no world gravity. `beforeStep` gives each awake body the
  habitat field's gravity and Coriolis push at its position, as the kart
  feels them.
- Every thing starts asleep where authored, resting exactly on its
  surface, so nothing settles at race start. A touch wakes it, and it
  sleeps again under 0.05 m/s and 0.2 rad/s. A thing with one convex
  collider at its center (a cup, a ball) sweeps the largest sphere that
  fits inside it (continuous collision, from 0.75 of that radius a step),
  so the flat-out hits the specs try don't carry it through a table top,
  floor, or wall. Things of several shapes (a chair) and the tires get
  none.
- A thing that falls 5 m below the course's lowest drivable center is
  stopped and removed from the world (`afterStep`), so nothing touches it
  and it costs nothing; `reset()` and `setPose` put it back.
- Every placement sets the body's center-of-mass transform, so its
  inertia turns with it. `reset()` puts every thing back where it was
  authored, still and asleep:
  at race start, Restart, and Race again (`restartRace`), never on a
  kart's reset or recovery. `ids()` are the document ids, and
  `getPose`/`setPose` read and set a thing's pose from outside, so a room
  can share it.
- Loose things are drawn through one moving batch group (`course-loose`),
  like the kart's, outside the static batch. They have no impact sound.
- **Tires** (`KartWheelPushers`): four dynamic cylinders at the tires'
  true size, axis along the axle, without gravity, that meet only light
  loose things. Before every Bullet substep (a
  pre-tick callback, one per Ammo instance, since the vendored build cannot
  free one) each is put at its hub, as the step's suspension and steering
  set it, moving as the kart moves there. Its mass is the kart's
  effective mass at that hub, the lighter of upward and rolling ahead, and
  after the substep the kart takes the tire's mass times its change in
  velocity at the hub, so the kart loses what it shoves gains, plus the
  friction that thing meets. They hold no motion across a teleport: a reset
  next to a cup leaves it be.

## Verification

- `tests/course-loose-objects.spec.ts`: loose bodies and tires on the
  vendored Ammo build in Node: one body per thing, rest and sleep where
  authored, a cup flies and a chair slides, no small thing through a table
  top, floor, or wall at 17 m/s, the stop below the world, reset and
  `setPose` (a tipped chair, reset, answers a blow as an untipped one),
  which things the tires meet, a tire's shove at 6 and 17 m/s, the kart's
  share of it, and a reset beside a cup. Falls View Park's store room: its
  six bodies rest where authored, the broom stays asleep beside woken
  neighbors, a walking-pace shove slides it along the wall still leaning,
  a push at its top lays it on the floor, and a reset stands it back up.
- `tests/longeron-crossing.spec.ts`: the seed's 53 loose bodies.
- `tests/course-doors.spec.ts`: both door types on the vendored Ammo build
  in Node: without a latch, the door stays shut at rest and swings wider to
  harder hits; with one, a turned door hangs closed, the latch's strength at
  1–8 substeps, a push and a hit near the hinge, the stop, a reset, and
  another page's opening, swinging or at rest.
- `tests/course-document.spec.ts`: the schema's door, lamp, and part rules.
- `tests/home.spec.ts` ("opens tunnel door 4 to a hard hit"): a kart driven
  into door 4 in a race opens it and lights the store room.
- `tests/room-rules.spec.ts` ("room doors"), `tests/room-doors.spec.ts`,
  and `tests/room-connection.spec.ts`: the room's first plausible claim,
  when a page applies another's, and a claim's resend.
- `tests/room-race.spec.ts` (the two door tests): a page's kart opens door
  4 and the room keeps it; a rival's opening swings the page's door to its
  stop's thud, with no clack.

## Known Limits

- Another page swings door 4 at the speed its free edge had as it passed
  1°. A slow push opens it at a slow swing, so there the door may stop a
  few degrees open while the opener is drawn driving through it: each
  page's door rests where its own physics left it.
- A thing that leans on a wall (the store room's broom) holds only while
  asleep. Woken without being knocked over, it creeps along the wall, about
  1 mm/s for up to half a minute before it sleeps again, as measured once
  by hand ([why](../../tools/playcanvas-ammo/README.md#known-limitations)).
- Door 4 meets only karts, so a loose thing shoved into it passes into the
  leaf, and one shoved hard enough can leave the store room through the
  doorway into the tunnel, where it stays until the race restarts.

- A ghost drives through a closed door, and an opponent in a room is drawn
  through one until its opening is recorded.
- The room's lights, like every course lamp, cast no shadows, so they also
  reach the tunnel's floor just outside the wall. The tunnel's own lamp
  there hides it.
- The chase camera has little room in the store room and pulls in close.
- No damage, and no door that opens a route.
- Loose things are solo only until rooms share them (PR 8.6.1); a room
  races them fixed.
- A toy wagon shoved about 6 m, to the foot of Longeron Crossing's yard
  ramp, blocks the line there until the race restarts.
- A tire meets a light thing as a smooth, unspinning cylinder; heavy
  things meet only the kart's body, so a tire can pass through a chair's
  leg.

## Related

- [Course interactables standard](../../game-concepts/course-interactables/README.md)
- [Ammo constraints](../../tools/playcanvas-ammo/constraints/README.md)
- [Course data](../course-data/README.md)
- [Collisions](../collisions/README.md)

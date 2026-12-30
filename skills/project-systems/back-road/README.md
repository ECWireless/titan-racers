# Back Road System

**Maturity:** Candidate (PRs 8.9.1–8.9.3).

## Purpose And Scope

The way between the valley's two courses: the lane from Longeron Crossing,
the river road from Falls View Park, and the drain pipe where they meet, in
which one course is changed for the other around a driving kart. Read it
before changing any of these, how a course is built or taken away, or what a
race keeps in course coordinates. What the road is for, and its cost, are in
[the implementation plan](../../../IMPLEMENTATION_PLAN.md) (PR 8.9) and the
[phone budget](../../../docs/visual-identity.md#phone-performance-budget).

## Source Ownership

- **The roads.** `course-back-road.ts` (the lane) and
  `course-river-road.ts` work each out from the habitat, not from a course
  document; `course-back-road-scene.ts` builds and draws either.
  `course-river-road-plan.ts` alone reads the build switch
  `NEXT_PUBLIC_RIVER_ROAD`; without it the park has no road and the pipe
  stays shut from both sides. `course-way-fence.ts` fences the bank at the
  mouths. (These and the files below are in `src/game/course/` unless a path
  is given.)
- **The ground's bodies.** `course-joined-solids.ts` and
  `src/game/physics/joined-body.ts` join still boxes, at most 64 a body,
  because Ammo measures every body on every step. A wheel or a hit reads its
  surface, up, and name from the box it met, not from the body.
- **The pipe.** `course-pipe.ts` holds its measures and solids in its own
  frame, the same in both worlds; `course-pipe-scene.ts` draws and lights it;
  `kart-in-pipe.ts` follows the kart in it; `kart-pipe-light.ts` puts the
  kart's finishes in its light; `src/game/camera/camera-rail.ts` carries the
  chase view.
- **The crossing.** `course-crossing.ts` decides when the other course is
  fetched, prepared, opened to, and changed. What each does to the race is in
  `src/components/solo-time-trial-canvas.tsx` (`prepareAcross`,
  `buildAcross`, `arriveAcross`).
- **The preparing.** `course-prepare.ts` works out what needs nothing of the
  scene; `course-shaders-ahead.ts` asks for the course's shaders and
  `src/game/render/shader-links.ts` links them one at a time;
  `course-road-plan.ts` keeps the other road's slices.
- **The course as a thing to build and drop.** `course-world.ts` holds all
  that belongs to a course, built and dropped in steps that
  `src/game/runtime/frame-jobs.ts` runs a few milliseconds a frame.
  `course-batches.ts` is the only user of the engine's private batch members,
  `src/game/physics/held-bodies.ts` keeps a new course's bodies out of the
  physics world until all stand, and `src/game/kart/kart-course-turn.ts`
  moves the kart across.
- **Rooms.** `src/game/room/road-line.ts`
  ([multiplayer rooms](../multiplayer-rooms/README.md)).
- **The readout.** `src/game/runtime/road-readout.ts`, shown by
  `src/components/frame-budget-overlay.tsx`.

## Invariants

- Nothing of a road is built before the race is ready, and nothing of the
  other course is fetched or prepared until the kart is out past the line
  that ends a solo race. A race that never takes the road pays for neither.
- New work on the way is a step of a few milliseconds: a generator (`Steps`
  or `Parts`), never one long call. A course's own building and a crossing's
  run the same steps, so both must give the same course.
- The screen opens only when the course, its shaders, and the kart's pipe
  shaders are ready. A failed load or preparation leaves it shut, says
  nothing to the player, and is tried again; a pipe shader that does not
  link leaves it shut too.
- A road built for a kart coming back waits at most 10 s for its models,
  then stands plain: a download that never ends must not hold the kart in
  the pipe.
- In the pipe the kart stays in the old course's coordinates until the new
  course stands and has been drawn once, then moves in one frame. Whatever
  the race keeps in course coordinates must be turned there
  (`turnKartAcross`).
- In the race's code `world` is the course the kart is on now and
  `RACE_COURSE` the one it began on. Use the one you mean.
- The time of day is the first course's. Nothing may assume a course's own
  ([scene lighting](../scene-lighting/README.md)).
- A course finish added or changed must be asked for ahead:
  `tests/course-shaders-ahead.spec.ts` fails if the lists differ.
- `course-batches.ts` and `kart-pipe-light.ts` lean on engine internals;
  their specs fail on an upgrade that changes them.

## Reading A Road Drive

Build with `NEXT_PUBLIC_RIVER_ROAD=1`, open a solo race with `?perf=1`, and
drive out, through the pipe, and on for 20 s. As the kart takes the road the
overlay changes from the race's rows to the crossing's:

- "Road p50/p95", "Worst, >50 ms", and "Long frames" (the three longest, each
  with its place in meters from the gate; negative is before it).
- "Build step max": the longest step of building or preparing on the way.
- "Ready after": how long after taking the road the other course was ready,
  and where the kart was, or how long the shut screen held it.
- "Pipe": time and sections (25 unless lengthened), its worst frame, and
  "Held to", the least speed it was slowed to.
- "Arrived": the first 20 s in the other course ("Covers only" if fewer).
- "Memory": n/a where the browser does not tell it, as in Safari.

The way back is the next crossing and replaces these rows once the kart is in
the pipe again, so note them first. Rooms have no road record.

## Verification

- `tests/course-back-road.spec.ts`, `tests/course-river-road*.spec.ts`,
  `tests/course-way-fence.spec.ts`, `tests/course-joined-solids.spec.ts`: the
  roads, their ground, and their bodies.
- `tests/course-pipe.spec.ts`, `tests/kart-in-pipe.spec.ts`,
  `tests/kart-pipe-*.spec.ts`: the pipe, alike in both worlds.
- `tests/course-crossing.spec.ts`, `tests/course-prepare.spec.ts`,
  `tests/course-shaders-ahead.spec.ts`, `tests/course-world.spec.ts`,
  `tests/kart-course-change.spec.ts`: the change of course.
- `tests/room-road-line.spec.ts`, `tests/room-other-course.spec.ts`: rooms.
- `tests/road-readout.spec.ts`: the readout.
- `tests/course-crossing-browser.spec.ts`: a kart driven through the pipe
  and back in a browser. It has its own server and takes about two minutes,
  so the standard run leaves it out:
  `pnpm exec playwright test -c playwright.crossing.config.ts`. It does not
  check the picture.

## Known Limits

- Some graphics cards stop the picture while a shader links, up to a third
  of a second on a weak desktop.
- No committed browser test drives two pages through the pipe.
- A crossing that fails twice ends the race (`course_change_failed`,
  `src/components/race-failure-copy.ts`): solo, "Start again" restarts it on
  the course it set out from; in a room, the player sits out the rest and
  is told the way through was blocked.

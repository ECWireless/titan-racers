# Ghost System

**Maturity:** Validated (PRs 5.1–5.5, 2026-11-03; the Ghost setting and
links that name their course, PR 8.6, 2026-12-07).

## Purpose And Scope

How Titan Racers records races and replays your best as a ghost, following
the [ghost standard](../../game-concepts/ghosts/README.md). It owns the
recording format, the recorder, playback, the ghost kart's look, the
per-device best, which ghost a race takes, and the Ghost setting.

A logged-in racer's best is stored and checked by the
[leaderboard](../leaderboard/README.md).

## Source Ownership

- `src/game/ghost/ghost-trace.ts`: the versioned binary format (its layout
  is in the file's header comment), strict decoding, base64, and
  `GhostRecorder`.
- `src/game/ghost/ghost-playback.ts`: sampling a pose at a race time
  (time-scaled Hermite positions, shorter-arc rotation blend, reset holds).
- `src/game/ghost/ghost-kart-visual.ts`: the ghost kart, drawn from its own
  document through `createKartAssemblyVisual`.
- `src/game/ghost/device-ghost.ts`: the per-device best, the Ghost setting
  in `localStorage` (Course best, Your best, or Off, kept over the two keys
  that held the old ghost choice and switch, with a subscription so home's
  menu and the pause menu stay in step), and reading a ghost record.
- `src/game/ghost/board-ghost.ts`: fetching the board's course best, your
  account best, or a named racer's best
  (`GET /api/leaderboards/[courseId]/ghost`).
- `src/components/play-home.tsx`: reading a ghost link's racer and course,
  the Ghost setting in home's menu, and loading the board's ghost when the
  course is chosen, before a solo race mounts
  ([course data](../course-data/README.md)).
- A ghost link's preview belongs to
  [`leaderboard`](../leaderboard/README.md).
- `src/lib/share-link.ts`: ghost link URLs and copying them, for the
  result screen's Copy link and the leaderboard rows'.
- `src/components/solo-time-trial-canvas.tsx`: recording in the post-physics
  step, posing in the render loop, keeping a new best at finish, and the
  pause menu's Ghost setting (`GhostSetting` in
  `src/components/setting-switch.tsx`).

## Behavior And Invariants

- The recorder samples every sixth 120 Hz step (20 Hz) while the race clock
  runs, plus both sides of each gate crossing and the first step after a
  reset. The recorded pose is the kart root (centre of mass, the point gates
  test) and the assembly rotation; a ghost's visual sits at
  `root + rotation × −centreOfMass` of its own kart.
- One Ghost setting serves every course: Course best (the default), Your
  best, or Off. A solo race on a board takes the course best, or your
  account best if the setting says your own. Without one (an empty board, a guest, a failed
  request, or a kart this build cannot draw) it races your best on this
  device. A board ghost is a record like a device best, built on the server
  from the best's recording and its kart revision. On a board kept across
  publications it carries over to the later revisions, named for the
  revision raced, though it was recorded on an earlier layout. Earlier
  course versions' boards serve no ghosts.
- In the pause menu, Off hides the ghost at once, and choosing the best
  already running shows it at once. Choosing the other best takes effect
  from the next Restart or Race again, with "Changes at the next restart."
  under the setting until then.
- A ghost link, `/?ghost=<username>&course=<course>`, names a racer by
  their exact public username, never an ID, and races their best on that
  course's current board when opened, so it follows their improvements. A
  link with no course means Falls View Park (`LEGACY_LINK_COURSE_ID`), the
  only course when such links were made. Home's challenge button names the
  course beside the racer's time and skips the course step, and the race
  shows that ghost whatever the Ghost setting says. A link to a course the
  player is not offered opens plain home with a note. A leaderboard row's
  Race button adds `&from=leaderboard`, a separate ghost kind in run
  summaries, and opens home at the kart step.
- In a linked racer's race the pause menu's setting gains a first choice,
  "@name", checked at the start. Choosing it never changes the saved
  setting. Off hides the racer's ghost and saves Off; choosing a best saves
  it and races it from the next restart, and "@name" brings the racer back
  the same way.
- A run faster than the ghost raced is raced from the next Race again; the
  device keeps its own best whichever ghost was raced. Bests are
  keyed `titan-racers.ghost.v1:<course>:<revision or seed>:<physics>` and
  carry the kart document, centre of mass, and wheel stations, so another
  kart can be drawn. Every new best drops bests under other physics; one on a
  published revision also drops the seed's and earlier revisions'. A record
  this build cannot read or draw is ignored or forgotten, and the race runs
  without a ghost.
- The ghost is one unlit, dithered material in the site blue, in its own
  dynamic batch, with no shadows. It hides within a quarter of a kart length
  of the kart's root and shows again past 0.35 lengths. Race again with a
  new best of the same kart swaps only the path.
- `ghosts` is on only for home's solo race; the kart editor's test drive and
  the axis-ramp test have none. Run summaries record which ghost a race was
  set to race at its start ([telemetry](../gameplay-telemetry/README.md)).

## PlayCanvas Notes

- Tone mapping multiplies by the scene exposure, so the ghost's emissive
  intensity is `1 / exposure`; turning tone mapping off does not skip it.
- Dynamic batches draw copies of their materials
  ([scene lighting](../scene-lighting/README.md)), so the ghost fades through
  its batches' `meshInstance.visible`, looked up every frame, rather than its
  material. Toggling `enabled` rebuilds the batch, so it is kept for rare
  changes (finish, the setting, Race again), and the pending rebuild runs at once
  (`batcher.updateAll()`) so a fade applies from the first frame.
- That rebuild can run before the race's first frame, which PlayCanvas's
  own first batching would double
  ([runtime](../../tools/browser-playcanvas-runtime/README.md#batching)).

## Verification

- `tests/ghost-trace.spec.ts`, `tests/ghost-playback.spec.ts`, and
  `tests/device-ghost.spec.ts`.
- `tests/home.spec.ts` two-lap lifecycle: the recording's gate samples and
  finish time, and Race again installing the new best. The ghost test:
  hiding on the grid, the setting's choices while paused, and a linked
  racer's four choices. The link tests: a link's course and racer, and a
  link to a course not on offer.
- `tests/race-results.spec.ts` and `tests/leaderboard.spec.ts`: finding a
  racer's best by username, and each row's Race and Copy link.

## Known Limits

- Your best on this device is kept per course revision, so a publication
  that keeps the board still drops a guest's own ghost; signed-in racers keep
  their account best.
- Both steered wheels take the centre steer angle, without Ackermann's
  spread, and a reversing ghost's wheels roll forward.
- The ghost's shader compiles the first time it is drawn, after it pulls
  clear early in the race, which may cost one long frame on a phone.

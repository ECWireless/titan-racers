# Chase Camera System

## Purpose

This node documents the accepted Titan Racers chase-camera implementation. It
connects the engine-independent behavior in
[`game-concepts/chase-camera`](../../game-concepts/chase-camera/README.md) with
the PlayCanvas working methods in
[`tools/playcanvas-ammo/chase-camera`](../../tools/playcanvas-ammo/chase-camera/README.md).

The system owns playable chase framing, motion prediction, slip readability,
reverse stability, spin/tumble stabilization, speed-sensitive field of view,
airborne presentation, impact feedback, obstruction correction, explicit
camera snapping, and copied test diagnostics. It does not own kart physics,
collision response, input, recovery policy, editor camera controls, or race
progression.

## Runtime Ownership

- `src/game/camera/chase-camera.ts` owns camera tuning, delta-time-aware
  smoothing, planar motion framing, slip policy, speed FOV, airborne blend,
  impact decay, obstruction distance, transform application, explicit snap
  state, and diagnostics.
- `src/components/solo-time-trial-canvas.tsx` constructs the camera and filtered
  PlayCanvas obstruction query, supplies interpolated kart pose plus
  authoritative linear/angular velocity and support signals, normalizes copied
  collision frames into camera impact events, invokes camera snap at
  discontinuities.
- `src/game/collision/kart-collision-observer.ts` remains the owner of copied
  contact point, normal, approach speed, impulse, and pre/post velocity data.
- `src/game/kart/dynamic-kart-controller.ts` remains the owner of supported
  wheel count and authoritative vertical velocity.
- `src/game/course/rough-course.v16.json` defines the visible off-loop camera
  test bay: one large wall and a shortened L-corner outside the established
  maximum-speed lane.
- `src/game/course/build-rough-course.ts` creates those fixtures as ordinary
  visible static solid obstacles with existing collision groups and materials.
- `src/game/testing/scene-test-adapter.ts` exposes copied camera diagnostics and
  controlled angular-velocity test input through the deliberate non-production
  browser-test boundary.

## Data and Update Flow

1. Fixed-step kart physics and collision solving remain authoritative.
2. The collision observer copies contacts and aggregates one frame after each
   physics step. The canvas promotes only qualifying solid-obstacle approach
   speeds into monotonically identified camera impact events.
3. Once per render frame, the canvas interpolates the kart presentation pose
   between completed physics snapshots.
4. The camera receives that interpolated position/rotation together with the
   latest rigid-body linear and angular velocity, wheel-support count, and
   retained copied impact event.
5. The camera smooths velocity, derives planar speed and heading, evaluates
   angular speed and habitat-up alignment, applies the forward-only slip policy,
   calculates desired position/aim/FOV, blends airborne height, and consumes
   each impact identifier no more than once.
6. A filtered rigid-body raycast runs from a kart-side pivot toward the desired
   camera position. It acts as the kart collision group/mask and accepts only
   obstacle or drivable-surface tags, excluding the kart and helpers.
7. Obstruction correction moves inward quickly with a safety margin; clear
   space restores normal position damping. Impact offset remains small and
   decays independently.
8. The PlayCanvas camera entity receives the final position, habitat-up look-at,
   and smoothed FOV. No camera value feeds back into simulation or gameplay.

## Accepted Behavior and Invariants

- The camera tracks the same interpolated presentation timeline as the visible
  kart; physics, contacts, recovery, and telemetry remain authoritative.
- Look-ahead and chase heading derive from smoothed planar motion and
  presentation orientation, never steering input.
- At useful forward speed, motion direction contributes a bounded share of
  heading while orientation remains visible during controlled slip.
- At low speed or in reverse, framing is orientation-led. Reverse velocity is
  never interpreted as approximately 180 degrees of signed slip, preventing
  lateral side-to-side sign flips.
- During unobstructed reverse travel, longitudinal smoothing cannot reduce the
  trailing distance below the construction-scaled chase distance. This keeps
  the kart in front of the camera without flipping the view; a real obstruction
  remains authoritative and may shorten the frame.
- Signed slip activates only above a reliable speed and only while velocity has
  a forward component. Its angle and lateral offset are capped.
- Desktop FOV ranges from 45 to 51 degrees; narrow-mobile FOV ranges from 58 to
  63 degrees. Look-ahead grows conservatively within the same speed envelope.
- Position, look target, velocity, FOV, airborne blend, impact, and obstruction
  use separate delta-time-aware response rates. Render deltas are capped at
  0.1 seconds before camera integration.
- Ordinary grounded motion below the stabilization thresholds keeps the
  accepted orientation/motion chase frame. Violent angular speed or severe
  loss of upright alignment progressively detaches heading from chassis
  rotation, favors planar travel direction only when it remains forward
  relative to the retained chase heading, and otherwise holds that heading.
- Stabilized reverse motion remains orientation-/last-heading-led and retains
  the normal no-crossing correction; reverse velocity never becomes a request
  for a 180-degree camera flip.
- Stabilized heading has an explicit angular slew cap, predictive look-ahead
  contracts, and lateral slip composition fades. Stabilization engages quickly
  but releases more slowly, so a tumbling or ground-spinning kart remains
  visibly physical while the camera avoids continuous orbit and reconnects
  without a snap.
- Airborne behavior uses zero wheel support, adds bounded vertical lag, and
  always aims with habitat up rather than copying chassis pitch or roll.
  Height offsets, uprightness, and the look-at follow habitat up; heading and
  slip are still measured in the course's horizontal plane, which differs
  from the habitat's by under a degree on floor courses.
- Only contacts above the accepted approach-speed threshold create camera
  feedback. Multiple fixed steps retain the strongest pending event until the
  next render consumes it; one event produces at most one capped directional
  offset, and sustained low-energy contact does not continuously shake the
  camera.
- In the back road's pipe the chase view rides a rail
  (`src/game/camera/camera-rail.ts`) with no obstruction query, easing on and
  off it over the first 3 m inside the mouth
  ([back road](../back-road/README.md)).
- Obstruction queries use the project kart group and mask. The corrected camera
  distance never extends beyond a close hit, and inward correction is faster
  than ordinary/outward position damping.
- Initial readiness, gameplay reset, invalid recovery, debug teleport, and
  replay snap every retained camera signal immediately.
- Look behind (`ChaseCameraSnapshot.lookBehind`, from the input manager)
  cuts on press and release. The rear shot is separate state: the camera
  sits the chase distance ahead at chase height and looks back past the
  kart with the base look-ahead, placed at once on the press frame (or by
  a snap while held). It moves with the kart across the ground at once, so
  a kart driving at it never catches it, while its offset from the kart
  (wall pull-in and release, sway) and bumps still smooth, and a ray to its
  final position holds it short of walls. The forward chase, reverse
  framing included, keeps updating underneath, so letting go shows it
  exactly where it would have been, already trailing at speed. Pausing
  calls `lookForward()`, a cut that resets nothing, since a paused race
  draws no camera updates.
- Camera diagnostics are ordinary copied data and cannot mutate the camera,
  kart, PlayCanvas entities, or Ammo objects.

## First-Person View

The First-person view switch (`src/game/camera/first-person-setting.ts`,
saved on the device; in home's menu and the race's pause menu) races from an
onboard camera, `src/game/camera/first-person-camera.ts`, placed after the
chase updates each frame. The chase keeps running underneath, so its snaps,
hit nudge, and speed carry over, and it shows instead while the kart tumbles.

- The mount comes from the kart's drawn parts (`collectKartBoxes`, in the kart
  visual's frame): a nose camera, centred, 2 cm ahead of the nose and 11 cm
  above the centre-band parts in the front 15% of the kart (about 26 cm up
  on the default kart), so none of the kart, its
  frame, or a future body shell is in view. Look behind cuts to the
  matching tail camera, facing back.
- About 90° across a wide screen, opening 5° at top speed; the vertical view
  is capped at 75° (which limits the widening on squarer screens), and an
  upright phone keeps at least 70° across.
- Heading follows the kart at once; position moves with the kart across the
  ground at once while bumps, pitch, and lean settle over about 0.1 s, the
  lens never more than 2 cm from its mount (climbs, rises, landings) and the
  aim's pitch never more than 20° behind the kart's; a quarter of the kart's
  lean tilts the horizon. The chase's obstruction ray, cast from midway
  between the two mounts to 3 cm past the lens, holds the lens 3 cm short of
  a wall the nose or tail is pressed against.
- Tipped past about 70° (on its side or roof), the chase shows until the
  kart is upright for 0.5 s; spins and wall hits stay onboard. A snap
  (reset, recovery, teleport) starts afresh. Snaps place both views at once,
  paused or not.
- The near clip drops to 1 cm while it shows. A ghost, or a see-through room
  opponent, fades within 0.6 kart lengths of the lens.
- A switch made in the pause menu takes effect when camera updates resume,
  after the resume countdown.

## Verification

Focused coverage includes:

- `tests/chase-camera.spec.ts` for reliable-speed signed slip, reverse sign
  stability, stabilization thresholds/release, wrap-safe heading slew, impact
  severity bounds, equivalent exponential smoothing, and the rear shot
  (no lag ahead of the kart, walls, the cut back to a settled chase);
- `tests/first-person-camera.spec.ts` for the mounts, view width, riding,
  lean, look behind, tumble handover, walls, and pitch lag;
- `tests/course-document.spec.ts` for visible large-wall/L-corner geometry
  beyond the normal loop;
- `tests/home.spec.ts` for wall obstruction and release, look behind
  (keyboard, touch, pause), and the First-person view switch in the live
  scene;
- `pnpm lint`, `pnpm typecheck`, and `pnpm build`; and
- the complete desktop and mobile Playwright projects.

Feeling (comfort, slip readability, spin recovery, obstruction) is judged by
hands-on desktop and narrow-mobile driving.

## Known Limits and Deferred Work

- Obstruction uses one zero-width ray. The accepted rough-course wall and
  corner cases show no blocking clipping, but future authored narrow geometry
  may justify near-plane-offset rays or a separately reviewed convex sweep.
- The large wall and short L-corner are rough test-bay fixtures rather than
  final Falls View Park art or guaranteed final-track geometry.
- Camera tuning is one kart/profile baseline. Per-kart or per-track authored
  camera profiles remain unneeded until later roster and track work proves a
  real requirement.
- Spin/tumble thresholds and release timing remain one shared comfort baseline;
  materially different future kart angular envelopes may justify reviewed
  per-runtime tuning after comparable player QA.
- Player camera orbit, replay, ghost, spectator, multiplayer, and
  split-screen cameras remain later scope.
- The first-person view is unmeasured against the iPhone budget, and its 1 cm
  near clip coarsens distant depth precision; raise it if far surfaces
  flicker.

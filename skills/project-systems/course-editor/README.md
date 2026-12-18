# Protected Course Editor System

**Maturity:** Validated (PR 2.3.3, Phase 2).

## Purpose And Scope

This system is the protected, document-driven course authoring experience defined by the engine-independent
[`course-editing`](../../game-concepts/course-editing/README.md) standard and
the PlayCanvas mapping in
[`tools/playcanvas-ammo/course-editing`](../../tools/playcanvas-ammo/course-editing/README.md).

The system currently owns protected access, draft-revision loading, the responsive
authoring shell, document history, a visual-only PlayCanvas course projection,
palette placement, stable-ID selection, transforms, start/checkpoint authoring,
deletion, authoritative collision diagnostics, conflict-safe private draft
actions, lighting controls, append-only publication, and published guest-course
loading. The guest runtime contains no course-authoring surface; its pause menu
owns only Resume and Exit.

## Current Source Ownership

- `src/app/admin/courses/page.tsx` and
  `src/components/course-editor/official-course-roster-access.tsx` list the
  official courses beside the Kart Builder's roster, each with its draft and
  publication state and an Edit or Create action.
  `src/app/admin/courses/[courseId]/page.tsx` is the editor entry point for an
  official course; other IDs are not found. `/editor` redirects to the roster.
- `src/components/course-editor/course-editor-access.tsx` loads the protected
  revision of the chosen course, distinguishes authentication, authorization, and
  environment failures, validates successful API responses, starts Google
  login, replaces a forbidden session through a sign-out-then-account-selection
  flow, signs out active editor sessions, and lets an authorized admin initialize
  a missing course from the validated recovery seed without overwriting an
  existing revision.
- `src/components/course-editor/course-editor-shell.tsx` owns the responsive
  course outline, preset palette, transform/history toolbar, inspector nudges,
  deletion, private-draft actions, bounded environment controls, revision and
  conflict state, keyboard commands, and mobile dialog workflow.
- `src/components/course-editor/course-editor-canvas.tsx` owns the React boundary
  for the lifecycle-managed PlayCanvas authoring viewport and test hooks.
- `src/game/editor/course-editor-document.ts` owns bounded presets, unique IDs,
  start/checkpoint/object geometry edits, shape-aware visual/collision scaling,
  human-facing object labels, checkpoint ordering, nudges, and deletion rules.
- `src/game/editor/course-editor-scene.ts` owns visual course projection,
  viewport picking, maintained PlayCanvas gizmos, camera gestures, selection and
  collision wireframes, and one-command transform completion.
- `src/game/editor/command-history.ts` owns apply/revert commands, undo/redo,
  clean-index dirty state, reset-to-loaded, and revision reload semantics.
- `tests/course-editor.spec.ts` covers protected access states plus desktop and
  narrow-screen access, shell, viewport selection, placement, precision edits,
  history, deletion, checkpoint authoring, collision controls, responsive
  transitions, and direct gizmo behavior.
- `tests/course-editor-document.spec.ts` covers preset, stable-ID, collision
  scaling, start placement, checkpoint ordering, and deletion rules.
- `tests/course-editor-history.spec.ts` covers command and clean-state rules.
- `src/components/solo-time-trial-canvas.tsx` consumes the configured published
  course without exposing the removed development editor.
- `src/game/testing/scene-test-adapter.ts` preserves explicit non-production
  physics fixtures for tuning, start placement, obstacle transforms, and scene
  diagnostics without shipping player-facing authoring controls.

## Current Invariants

- A protected API response, not client visibility state, gates the workspace.
- A forbidden Google identity receives an explicit account-switch action. The
  local Better Auth session is removed before the next provider sign-in begins,
  and the provider always presents account selection rather than silently
  reusing the browser's active Google account.
- Unknown successful response data crosses the course-document schema before
  entering editor state.
- Seed initialization is offered only after an authorized load returns not
  found; the protected save uses an empty expected revision and treats a
  competing initializer as a reload rather than an overwrite.
- Guest racing remains available without an authentication or database session.
- Guest racing never exposes course-authoring controls. Development-only
  runtime mutations are reachable only through the non-production scene test
  adapter and are absent from production builds. Keyboard users pause with
  Escape, while coarse-pointer or no-hover devices retain an explicit
  safe-area-aware Pause action at every viewport width; both paths open the same
  focus-contained Resume/Exit modal and return focus to the race on resume.
- Command history is document-oriented and independent of PlayCanvas entities.
- History retains the latest 100 commands; a truncated clean boundary remains
  dirty rather than retaining unlimited document snapshots.
- Every palette, rename, nudge, scale, delete, and completed gizmo edit validates
  a portable document and enters history as one coherent command.
- Runtime entities, selection outlines, checkpoint markers, gizmos, and
  collision wireframes remain disposable projections of stable document IDs.
- The protected editor accepts at most 2,000 course objects and 256 checkpoints,
  disables creation at either limit, retains issued IDs as session tombstones,
  and creates collision diagnostics only while visible.
- Box and checkpoint axes scale independently; cylinder height is independent
  while its two radial axes remain paired to one authoritative collision radius.
  Direct handles and inspector controls preserve the same rule. Collision
  diagnostics never participate in physics.
- Snapping is an explicit toolbar state backed by the maintained PlayCanvas
  transform-gizmo APIs; object labels never replace or mutate stable IDs.
- Cut away roofs hides every `overhead` object (a tunnel's roof slabs and
  the earth berm over them) and its collision diagnostics, so what lies
  beneath can be seen and picked; it defaults off and changes no data.
- The inspector's Placement checkboxes set an object's `indoors` and
  `overhead` flags within the schema's rules
  ([course data](../course-data/README.md)); an edit that breaks one leaves
  the course unchanged.
- The palette shows the `lamp` preset as "floodlight" beside a "tunnel lamp"
  preset hung from a 3.6 m roof and a "work light" hung from a 1.2 m
  culvert's; each kind stops at its own limit, tunnel and work lamps
  sharing one, and either is refused, with a message, on a course whose indoors is a
  house's rooms. A "street lamp" preset places a 6 m outdoor column with its
  own eight-lamp budget, independent of the floodlights and indoor lamps.
  The "water" preset is a 6 × 3 m box 0.3 m deep, filled from
  the ground and flowing along its length.
- A crowd barrier's frame draws about its plank and picks as it, so the
  barrier selects and moves as one object and scales only along its
  length; there is no preset. A handwheel, and any bevelled cylinder,
  scales its diameter as one, staying round; an elbow scales only as a
  whole. A sign keeps its thickness
  and picks by an unseen plate its box's size, between its letters. A move
  or turn leaves every size as it was; a resized size stays at least 5 cm,
  or its own size where already thinner. Bevels and signs are set in the
  document, as the inspector has no fields for them; a resized bevel or
  sign stretches until the drag ends and the course rebuilds. A crowd
  barrier stands upright, turning only about Y, its outline is its whole
  panel, and resizing it derives its collider from its frame again.
- A parked bicycle draws in place of its box, which the editor keeps
  unseen but pickable, so the bike selects and moves as its box; it has no
  Scale tool.
- The "tree bed" preset (a 6 m mulch bed planted 1.5 m by 1.2 m) and the
  "hedge" preset (1.2 × 2.4 × 6 m) stop at the course's tree and hedge
  spray limits. Trees and hedge leaves draw but never take a pick, so a
  click passes through them to what lies behind, such as the hedge itself.
  A move, rotate, or scale that breaks the course's rules snaps back.
- Arcs (the `curve` preset) keep the move and rotate gizmos at the arc's
  centre and have no Scale tool; the inspector steps their dimensions, and an
  edit that changes nothing or breaks the schema records no step. Their
  selection outline is their own surface grown 2 cm.
- Collision diagnostics default hidden. The compact icon toolbar retains
  accessible action names, explanatory tooltips, active-state styling, and an
  in-product mouse/touch camera-control reference.
- Start placement cannot be deleted, and checkpoint deletion retains at least
  one checkpoint while restoring contiguous order.
- Mobile authors can select from the viewport or outline, orbit with one pointer,
  pan/pinch with two pointers, and use inspector nudges instead of precision
  reliance on 3D handles. Multi-touch gestures cannot fall through to selection.
- Editable objects support one stable-ID selection set across the viewport and
  Course outline. Desktop Shift-click and the mobile Add to selection mode
  toggle object membership; mobile Done preserves the completed group. Each
  selected object has an outline, Frame selection and the translation gizmo use
  the group centroid, and gizmo or Inspector translation preserves relative
  spacing as one snapped, undoable document command. Start, checkpoints,
  rotation, scaling, renaming, and deletion remain single-selection operations.
- Replacing a redo branch invalidates an unreachable clean index.
- Marking a successful draft save clean also advances the revert baseline to
  that saved document. Loading the latest draft and reverting changes clear
  transient history and establish clean state.
- Saving a draft never changes the live guest course. A later protected publish
  operation promotes one validated saved revision, and the editor must identify
  draft and live revision state without placing persistence metadata inside the
  portable document.
- Portable JSON is exposed as a secondary Download Backup action for recovery
  and interchange, including unsaved validated work; it is not the ordinary
  save/load mental model.
- Save Draft and `Ctrl/Cmd+S` send the validated current document with the
  loaded draft revision as the optimistic-concurrency expectation. A conflict
  leaves local history and selection intact and offers Download Backup or a
  confirmed Load Latest Draft path; transport and response-validation failures
  likewise retain local work.
- Save Draft and Load Latest Draft are serialized by an immediate in-flight
  guard. Authoring surfaces become temporarily inert until the request settles,
  so the saved/loaded snapshot and command-history clean boundary cannot diverge
  and repeated shortcuts cannot submit competing requests.
- Dirty Exit and Sign Out require the same destructive confirmation used by
  draft recovery. Refresh, close, and external browser navigation receive the
  native before-unload warning while work is dirty. Confirmation dialogs trap
  keyboard focus, close on Escape, and restore the invoking control when the
  author keeps editing.
- The Environment control edits only the enclosure mirror angle (the time of
  day), and Reset Lighting is one history command back to the last loaded or
  saved draft's angle. Manual numeric entry clamps to the portable schema
  bounds before it becomes a command. Placement has no editor control.
- The header presents Save Draft as a compact accessible save icon with a
  hover/focus tooltip and disabled clean-state explanation. Course and Inspector
  top-level groups are independently collapsible; their disclosure preferences
  share one versioned browser-local setting across desktop and mobile layouts.
  Invalid or unavailable browser storage falls back to every group open and
  never blocks authoring.
- Narrow mobile headers keep fixed icon actions from shrinking, move Sign Out
  into the Course Actions menu, and use a bounded three-column bottom control
  row with compact Course, draft, and Inspect labels so no action extends beyond
  the viewport.
- Course Actions is an ordinary disclosure action list rather than an ARIA menu:
  its native buttons retain normal Tab order, while Escape restores trigger
  focus and outside pointer interaction dismisses the list.
- The protected editor edits the official courses only: the permanent
  `rough-course` sandbox and `falls-view-park`, each with its own document
  and revision history. Either can be restored to its seed through the
  guarded database operation documented in `docs/database-operations.md`.
- Draft and Published revision state are shown separately. Publish remains
  disabled while dirty or when the saved draft is already current, uses a
  compact desktop icon and a mobile Course Actions entry, and submits the known
  publication ID as its optimistic-concurrency base. Publication failure leaves
  the saved draft private and intact.
- Publishing a course with a leaderboard that is already published opens a
  dialog naming the current board and its racers, with **Start a new
  leaderboard** off by default ([leaderboard](../leaderboard/README.md)). It holds the editor still like the
  recovery dialog, and focus returns to Publish afterwards. The sandbox and a
  course's first publication publish in one click.
- Narrow screens keep the viewport primary. The Course outline uses a
  width-contained modal bottom sheet with a scrim and focus containment; the
  Inspector uses a non-modal split-view drawer that resizes the viewport so the
  selected object remains visible during precision edits; short landscape
  screens switch that split to side-by-side.
- The `1`/`2`/`3` transform shortcuts remain available after using editor
  buttons so toolbar interaction does not silently suspend them. They stay
  inactive while typing, while a modal panel is open, or when a browser/system
  modifier is held. Frame and delete shortcuts require viewport focus. Icon
  explanations render as visible hover/focus tooltips, including the
  unavailable Start scale action.

## Verification

- Run focused `tests/course-editor-history.spec.ts` coverage once in the desktop
  project.
- Run focused `tests/course-editor-document.spec.ts` coverage once in the
  desktop project.
- Run `tests/course-editor.spec.ts` in desktop and mobile projects.
- Run `tests/auth-configuration.spec.ts` alongside the editor access scenarios.
- Keep direct protected-route denial and competing first-revision coverage in
  `tests/course-persistence.spec.ts` whenever seed initialization changes.

## Deferred Work

- Revision history/restore, arbitrary light placement, advanced environment
  rendering, real-time collaboration, and automatic multi-author merging
  remain later production-tooling work.

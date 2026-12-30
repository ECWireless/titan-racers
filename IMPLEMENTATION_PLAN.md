# Titan Racers Demo v1 Implementation Plan

Titan Racers is a browser-playable demo built to prove one idea:

> Race tiny buildable karts through forbidden service routes inside humanity's
> last Titan colony.

Demo v1 is done when solo racing on three official courses, official and
community karts built from primitives, ghosts, leaderboard-ready results,
CAD-style kart assembly with remixes and tracked royalties, community kart and
course publishing, private multiplayer, and controller support all work.

This file is the source of truth for remaining scope. Delete it once Demo v1 is
accepted; the app, README, and durable docs take over from there.

## Status

- **Done:** Phases 0–7 (PRs #1–#24, the Phase 3 closeout and its
  follow-ups, #30–#57 with the PR 4.5.2 closeout, #59–#63, #64–#70 with
  the Phase 6 closeout, the Phase 6 addendum #71–#76, and #77–#80 with
  Phase 7's integration review), and Phase 8's second official course,
  Longeron Crossing, published with the back road open (#82–#103, with
  Phase 8's integration review).
- **Now:** PR 8.11, automated course QA, the last of Phase 8.
- **Next:** Phase 9, starting with PR 9.1, Steam Deck.

## Guiding Decisions

These still constrain every remaining phase.

- **Racing feel comes first.** The core is a fun two-lap RC-style race.
- **Karts are machines, not skins.** Behavior comes from validated construction
  through a versioned derivation. There are no manual stat overrides; if a
  reasonable build behaves badly, fix the editor, parts, derivation, or physics.
- **Three layers: racing, assembling, engineering.** Demo v1 covers racing and
  assembling: players assemble approved parts, and only admins engineer them.
- **History is immutable.** Saved kart and course revisions never change.
  A kart revision stores its derived snapshot, and races use that snapshot. A
  published part version (`id@version`) never changes; add a new version
  instead. Competitive runs pin a ruleset version rather than changing kart
  revisions.
- **Each phase adds its own analytics events** as it lands (logins,
  leaderboard submissions, rooms, shares, community publishing and play,
  thumbs-ups, input type, and drop-off before or during a race).
- **Guests race without logging in.** Login is only for persistent identity,
  leaderboard submission, authoring, ranking, and admin tools.
- **Titan Racers user IDs are canonical.** Login providers, wallets, and future
  embedded wallets attach to the app user and never replace it.
- **Permissions are checked on the server.** Roles live in Postgres. Client-side
  checks only shape the UI. No public role-promotion endpoint or deployment
  allowlist grants roles.
- **"Assembler" is a capability, not a role.** Admins assemble official karts
  now; every logged-in player gets the same tools in Phase 9.
- **Kart cards stay practical.** Short machine-focused descriptors, no lore.
- **Match the existing Titan Racers site** (see [Visual Direction](#visual-direction)).
- **Ship separately from the marketing site,** likely at `play.titanracers.com`.

## Stack

- **App shell:** Next.js (React) for mode and kart selection, auth, authoring,
  results, leaderboards, community catalogs, rooms, sharing, and analytics.
- **Game runtime:** PlayCanvas with Ammo physics, chosen in the Phase 1 spike.
- **Data:** Postgres locally and Neon when hosted, with Drizzle migrations.
- **Auth:** Better Auth with Postgres-backed sessions. Players and admins log
  in with Google; SIWE wallet login and account linking arrived in Phase 5,
  with Better Auth's SIWE plugin and signatures checked offline by `viem`. The
  first admin is bootstrapped by a database script
  (`docs/database-operations.md`).
- **Analytics:** Vercel Web Analytics for anonymous page views, plus small
  gameplay-run summaries in Postgres with an admin dashboard.
- **Assets:** karts and courses are bounded primitive documents, so no file
  storage is needed. Textures and models are reviewed repository assets that
  ship with the app (see Completed Phases). Add a reviewed S3-compatible boundary only
  if player uploads arrive after Demo v1.
- **CAD authoring:** build123d (on OpenCASCADE) for admin part models, used
  only in development and never in the app runtime (Phase 7).
- **Multiplayer transport:** Cloudflare Workers with a Durable Object per
  room over WebSockets (Phase 6), deployed apart from the app.

## Scope

### In Demo v1

- Mobile-friendly web app with fast guest entry into racing.
- Three official courses that move from rural to town to city: the Falls
  View Park Circuit, then one in Phase 8 and one in Phase 10.
- Two-lap solo time trial with a result screen after every race.
- Three official karts (Balanced, Speed, Handling) with distinct handling, each
  showing name, assembler credit, visual identity, stat bars, and a short
  descriptor.
- Keyboard, touch, and gamepad controls, plus fast reset.
- Own-best, course-best, and shared ghosts.
- Login-gated solo leaderboard.
- Gold, silver, and bronze for each official course board's top three.
- Admin kart builder; from Phase 9, player-built community karts with
  immediate publishing, discovery, and admin safety unpublishing.
- CAD-style kart assembly, kart remixes, and assembler royalties that are
  tracked and displayed, never paid.
- Player-built community courses with immediate publishing, thumbs-ups, admin
  featuring, and safety unpublishing.
- Private 2–4 player multiplayer rooms that guests can join by link.
- Basic analytics to learn whether the demo is fun.

### Not In Demo v1

- External model or custom asset uploads.
- Marketplace, patenting, royalty payments, or a deep economy.
- Player component engineering.
- On-chain gameplay or token rewards.
- Global ranked multiplayer or robust anti-cheat.
- Hand-finished production art or a real-world kit export pipeline. Phase 4
  set a demo-sized visual baseline instead.
- Damage beyond the simple joint-breakage model in Phase 9.
- Fuel or battery simulation, advanced tire physics, or punishing collisions.
- Player-editable numerical tuning or raw handling controls.

## Roles

| Role | Can do |
| --- | --- |
| Guest | Race official and published community karts and courses, join private rooms, see local results. Cannot submit leaderboard times or save designs. |
| Player | Signs in with Google, a wallet, or a passkey, or starts a racer kept in one browser. Everything a guest can, plus a persistent racer identity and history, leaderboard submission, building, remixing, and publishing their own karts (Phase 9) and courses (Phase 11), and one thumbs-up per community course. |
| Admin | Protected course and kart editors; create, revise, publish, and unpublish official karts and courses; feature or safety-unpublish community karts and courses without deleting history; inspect derived kart stats, never override them. Several admins are allowed. |

## Visual Direction

**Floodlit** (accepted in the Phase 6 addendum): every screen looks like a
race at dusk under its floodlights. It keeps the Titan Racers site's palette
and type, re-weighted:

- Pages are mostly true black, with translucent panels over the render
  behind them; lists are divided by thin rules.
- A screen leads with at most one real in-game render, fading hard into
  black. No AI-generated imagery.
- Arial/Helvetica-style sans and Courier-style mono labels: heavy uppercase
  headlines, larger than before, and widely tracked operational labels.
- Ice text. Orange marks only a screen's next action; hazard yellow marks
  focus, what is selected, and the HUD's and cards' labels; blue stays for
  the ghost and rare technical accents.
- The logo stays top-left, unchanged.

The HUD should feel like a racing operations interface, not a lore panel or a
neon arcade skin. The race's screens and the app's controls keep their look
from before Floodlit, in Floodlit's type: the HUD's clipped plates with
orange and hazard rules, and translucent panels over a blurred race. Home's
controls hover hazard; the leaderboard's hover ice, so its yellow means
selected. Multiplayer is called "Multiplayer" everywhere a player sees it.

## How We Work

- **Process:** `docs/session-workflow.md` covers debriefs, approvals, commit
  gates, independent review, and the integration review that closes each
  multi-PR phase. `docs/pr-review-workflow.md` covers PR feedback.
- **PR numbering:** `PR <phase>.<n>`, or `PR <phase>.<stage>.<n>` when a phase
  needs stages. A PR's number never changes once work on it begins.
- **Knowledge first:** for substantial game systems, record researched
  standards in `skills/game-concepts/`, engine-specific behavior in
  `skills/tools/`, and the shipped system in `skills/project-systems/` after it
  is accepted. Add only the layers that own distinct content
  (see `skills/README.md`).
- **Every playable phase is checked with:** keyboard, touch, and gamepad
  playthroughs; at least one complete two-lap race; a result-timing sanity
  check; lint, typecheck, build, and relevant tests; and a visual check against
  the site.

## Completed Phases

Details live in git history, `docs/kart-system/`, and `skills/project-systems/`.

| Phase | What shipped | PRs |
| --- | --- | --- |
| 0. Plan and foundation | App scaffold, scripts, site visual tokens and assets. | #1 |
| 1. Engine spike | PlayCanvas chosen; canvas and mobile rendering proven. | #2 |
| 2. Driving prototype | Gameplay architecture and agent Skills Tree; dynamic kart physics, collisions, and chase camera; course documents, Postgres, auth, and roles; protected course editor with private drafts and publishing; unified keyboard, touch, and controller input; race lifecycle with checkpoints, laps, and recovery; telemetry dashboard and runtime resilience; handling and mobile polish, manual righting, and editor multi-select. | #3–#18 |
| 3. Kart dynamics and admin kart builder | Handling model cut from 62 tuning values to 16 with clear owners; versioned kart documents, approved part registry, deterministic derivation, immutable revisions, and publication; admin kart builder; editor controller input; three official karts in public selection with thumbnails and racer usernames; integration review and its two fixes. | #19, #21–#24, closeout |
| 4. Visual baseline, Island Three, and Falls View Park | One shared kart visual builder, a lighting baseline and phone budget, and presentation-only part visuals; sandbox surfaces with grass physics, substepped high-speed collisions, and tire marks and clippings; the Island Three enclosure with true-scale rotating-habitat physics, a loading screen, valleys, and dusk; the Falls View Park Circuit, built section by section and published; generated race audio, kart sound, race cues, and lean ambience, with CC0 recordings where synthesis did not read; the kart editor's suspension swap; integration review. | #30–#57, closeout |
| 5. Solo, ghosts, results, leaderboard | Races record their course and kart revisions; one see-through ghost recorded at 20 Hz, from your device, the course best, your account best, or a friend's link; Google plus SIWE wallet login and account linking; signed run tickets and server-verified runs, a best and its ghost per racer per board, and a leaderboard with podium medals; a guest's run kept until they sign in, link copying, and ghost links by username; a Phase 5 dashboard panel; a step-by-step home with keyboard, touch, and controller navigation, course pictures, menu sounds and one Volume, the levee kicker, and link preview cards; integration review. | #59–#63 |
| 6. Private multiplayer | Leaderboards across course publications, with earlier versions kept; a clearer admin dashboard; accounts kept in a browser, passkeys, and sign-in rate limits; bringing a browser's account into another; private rooms of up to 4 on Cloudflare Durable Objects, with a lobby, one room clock, results, and Race again; opponents drawn smoothly through lateness, with their sound, and races that survive dropped connections; kart-to-kart contact answered at once on each page and recorded once by the room; Multiplayer on home's first screen; integration review. | #64–#70 |
| 6 addendum. Feedback before Phase 7 | Race screens that never select text, zoom, or open the long-press menu; each race's fastest lap on the result screen and as a second leaderboard ranking; Restart in the pause menu; course objects that change state during a race, starting with the utility tunnel's door 4 and its store room, the same for every racer in a room; the Floodlit look on home, the result screen, leaderboard, rooms, and the main site, with real renders in place of AI images; a park of benches, bins, trees, shrubs, and flower beds, clipped privet hedges, and service-road planting, grown behind the loading screen; races drawn 1.15 times as colourful; room-server logs and a fix for doubled draws; integration review. | #71–#76 |
| 7. CAD assembly and kart royalties | Admin part models in build123d, with committed meshes the game reads, for the motor, transmissions, and servo, and tie rods and driveshafts that follow the steering and suspension; kart assembly by named mounting points with snapping, clearance and linkage clash checks that block saving, a real 2WD rear end on all three official karts, and Explode, Motion, X-ray, and Measure in the admin builder; cables drawn from each kart's connections; scores from the top 20 on each official course's current board, a 10% assembler share under one fixed licence, High scores and a course row on the leaderboard, and your score on the profile; integration review. | #77–#80 |

Decisions from completed phases that later phases rely on:

- `rough-course` is the permanent editor and physics sandbox. Official courses
  use their own course IDs (Falls View Park's is `falls-view-park`,
  `agricultural-zone` until PR 4.3.4), and publishing or guest play must never
  mix them with the sandbox.
- Gameplay telemetry stays small: one summarized record per run, with no raw
  input, per-frame, hardware-identity, or player-journey capture.
- Course revision history and restore, real-time collaboration, and multi-author
  merging are later tooling, not Demo v1.
- **One visual identity and one phone budget.** `docs/visual-identity.md`
  owns the art direction and the budget (CPU median ≤ 5 ms on the lead's
  iPhone, measured with `?perf=1` on a production build); every later phase
  holds it. With sound on, the closed Phases 4 and 5 measured 3.0 / 4.0 ms,
  and Phase 6's two-player room with contact 3 / 6 ms. Heavy startup work
  (the park and the hedges' boughs) grows after a race's first frame,
  behind its loading screen
  ([progressive loading](skills/game-concepts/progressive-loading/README.md)).
  First frames vary from sitting to sitting, so compare one with `main`'s
  in the same sitting.
- **Karts are 1:10 RC scale.** Part visuals are presentation only and never
  change derivation, revisions, or hashes.
- **Assets are code-built geometry, CC0 textures and sounds, and
  repository-owned models,** all reviewed and committed; players cannot
  upload assets.
- **Island Three is the enclosure for every course,** and courses name their
  enclosure and placement. Physics is true-scale rotating-habitat gravity and
  Coriolis under versioned physics; low-gravity racing belongs to Phase 10's
  course.
- **Race sound is one-way from physics.** Sound is generated with Web Audio,
  and CC0 recordings are used where synthesis does not read. A kart's voices
  are the motor, tire roll, and scrub (16 nodes each) and a body scrape (5),
  with one-shots of at most 8 nodes; Phase 6's remote karts can run a
  cheaper motor and tire-roll voice.
- **Solo results are verified, not cheat-proof.** A board covers a course's
  publications from one that starts a new leaderboard to the next, under one
  physics version, with one best (and its ghost) per racer (PR 6.0). The
  server times a run
  from its own check of the recording against a signed, single-use ticket;
  the client never sends a time, rank, or medal. Only a logged-in racer with
  a username, in an official kart, on a published revision under the current
  physics, is eligible; community karts stay casual and multiplayer results
  stay room-only. Medals are the board's current top three, display-only and
  never stored. The server's check also finds each lap and keeps a run's
  fastest (PR 6.8): the leaderboard ranks each racer's best race by total
  time or by that race's fastest lap, and medals stay with total time.
  Runs through the storm drain stay eligible because gates
  count only in order and its chute is the only way back in; re-check if a
  course change opens another way back in.
- **Course objects that change state are real mechanisms** (PR 6.9), under
  the [course interactables standard](skills/game-concepts/course-interactables/README.md):
  physical strengths, closed again at each race start, Restart, and Race
  again but never on a kart's reset, and passed through by ghosts. Nothing
  they do counts toward a run, so a course that adds one publishes with New
  leaderboard off. In a room, the opener's page acts at once and the room
  keeps the race's first opening.
- **Ghosts are 20 Hz recordings, one on track at a time,** never telemetry
  and never re-simulated; only a racer's best per board keeps one on the
  server. Ghost links name a public username, never an ID, and race that
  racer's best on the current board. Replay is Race again with a ghost;
  there is no watch mode.
- **Login is Google, SIWE browser wallets** (EIP-6963, messages naming
  Base, chain 8453), **and passkeys** (PR 6.2). Racers link methods
  explicitly; email never links accounts, accounts merge only when a racer kept
  in one browser is brought into another (PR 6.3), and the last method
  cannot be unlinked.
  WalletConnect, smart-contract wallets, ENS, embedded wallets, balances, and
  on-chain actions need a separately accepted scope.
- **Guests race freely without progression, or start a racer kept in this
  browser** (PR 6.2): a full racer, with no login method until they add a
  passkey, Google, or a wallet, and warned until then that clearing the
  browser or switching devices loses it for good. A guest's qualifying run
  waits on the device and joins the board as theirs if they sign in (starting
  a racer on this browser counts) and have a username within 30 minutes of
  its start.
- **Accounts kept in a browser are lasting IDs** (Better Auth's anonymous
  user, with its merge-and-delete off), and can be brought into an account
  you sign in to, which keeps everything (PR 6.3); accounts with login
  methods never merge, and one that owns karts or courses can't be brought
  in, so Phases 9 and 11 revisit that. Sign-ins are rate limited in
  Postgres. Usernames stay fixed for now, never called permanent; a rename
  PR must lift migration 0012's trigger and keep old names reserved.
- **A room server decides; each page drives its own kart** (Phase 6). The
  [multiplayer rooms system](skills/project-systems/multiplayer-rooms/README.md)
  owns rooms on Cloudflare Durable Objects: membership and host, kart
  choice, one clock, each kart timed from its own checked states, results
  stored without account IDs and kept off leaderboards, and the record of
  each kart-to-kart contact. Opponents are drawn and estimated, never
  simulated, and contact follows the
  [kart-to-kart contact standard](skills/game-concepts/kart-to-kart-contact/README.md):
  each page answers its own kart at once, and the room records each touch
  once, the record Phase 9's damage extends. The room server's logs name
  only a seat (`p1`–`p4`) and a race ID, and the platform's own request
  logs stay off, since a join's URL carries its token (PR 6.12).
- **One room protocol version is live at a time,** raised for each change
  to its messages (6 since PR 8.6): deploy the room server just before the
  app's PR merges, with no race running. Rooms stay on Cloudflare's Free
  plan until a shared demo; before any shared link, move to Workers Paid
  with the protections Phase 12 lists.
- **Home is a step-by-step flow**, one history entry a step, with no Quick
  race, and menus sound on every action except in the admin tools. Its
  first screen offers Time Trial, Multiplayer, and Leaderboard (PR 6.6). A
  time trial goes on to the course, then the kart, which starts the race
  (PR 8.6); Multiplayer creates a room or joins one by its code (PR 8.2),
  where each racer chooses a kart and the host the course.
- **CAD stays out of the game** (Phase 7). build123d is an admin authoring
  tool pinned in a development-only environment under `cad/`; each part is
  a script of named parameters modelled on a real 1:10 part, and writes a
  committed mesh that the part's code-built visual reads directly, with no
  model loader. Visuals stay presentation only. text-to-cad is not used:
  its installer sets itself up in every agent app it finds and sends usage
  stats by default.
- **Karts assemble by mounting points** (PR 7.2). Parts declare named
  points; kart schema 3 names the point at each end of a structural
  attachment, and schema 1 and 2 documents migrate with none, so stored
  revisions load and race unchanged. Solid overlaps, linkage clashes, and
  unsnapped parts block saving. A part that changes ships as a new part
  version, with the old one kept for older revisions; a new version takes
  the real part's published weight, else its CAD mass, and its centre of
  mass from CAD. Leaderboards keep bests set with earlier official karts.
  Cables are drawn from a kart's existing connections, store
  nothing, and stay out of the save gate.
- **Each official kart holds the phone budget's kart caps:** 30k
  triangles with its springs and arms, each CAD part and each kart's cables
  within 2,000, the racer's own kart within 30 draws, and a ghost or
  opponent at 2 (tested). PR 7.1's first frame, about 100 ms slower than
  before, is an accepted exception recorded in the budget.
- **Scores and royalties are worked out, never paid** (PR 7.3). Every
  published kart carries one standard licence fixed in code, shaped like
  an [RSL 1.0](https://rslstandard.org/) licence: it may be raced and
  remixed and pays 10% of the points earned with it to its assembler.
  Players never choose or see terms. Points come only from the top 20 of
  each official course's current board by total time (300, 250, 210, 180,
  160, then 150 down by 10 to 10), the racer keeping 90%; fastest laps,
  older boards, and multiplayer earn nothing. Scores are worked out on each
  read from each racer's best per board, with no stored ledger, and
  responses name usernames only. An official kart's share goes to Titan
  Racers, which has no account and players never see earning, so kart
  cards show no earnings. Payments, balances, and on-chain actions need a
  separately accepted scope.
- **"Score" is always a noun in player copy** ("your score"). The
  leaderboard opens on High scores, with a row of courses opening each
  course's race board at `?course=<id>`; old `?board=` links open Falls View
  Park's.
- **Component engineering is a separate later phase.** Kart assembly uses
  sealed, freely available parts with no progression tiers. If component
  engineering is planned, progression unlocks engineered *parts*, an engineered
  component's tier is the highest tier among its parts, and neither tiers nor
  stats can be overridden.

## Remaining Phases

### Phase 8: Second Official Course

**Goal:** a second official course, in a village or town, between Falls View
Park's rural parkland and Phase 10's city.

First, small PRs before the course:

- [x] PR 8.1: Kerb fix. No step at a wall's or barrier's end catches a
      kart sliding along it: the downhill's crowd barriers end flush on the
      return turn's kerbs, with no blocks joining them, and the downhill's
      first kerbs start flush with the stream bridge's walls. Production
      resets Falls View Park to the seed and publishes it without starting
      a new leaderboard.
- [x] PR 8.2: Room codes and QR. A room code is 5 characters from the same
      31-character alphabet (no 0/O or 1/I/L), shown in capitals and typed
      in either case; `room_races` accepts the new shape (migration 0031)
      and keeps past races' 10. Multiplayer on home opens a step with
      Create room and a "Join with a code" field, and the room server
      limits join attempts from each address
      ([room guide](skills/project-systems/multiplayer-rooms/README.md)).
      Old 10-character links
      stop working. Each join token states why the page joins,
      and the room decides as it joins (room protocol 5): creating refuses
      an occupied room and the page picks another code, a typed code refuses
      an empty room ("No one's in that room"), and a link or QR code opens
      or joins as today. The lobby shows the code large beside a QR code of
      its join link (`qrcode.react`, dark on a light tile) and Copy room
      link, on phones too.
- [x] PR 8.3: Look behind and first person. Holding C, a controller's Y,
      or the touch button above the pedals cuts the race camera to face
      back, and letting go cuts it forward; a pause, a reset, or leaving the
      tab ends it until pressed again. A First-person view switch, saved on
      the device like Sound, in home's menu and the race's pause menu, races
      from a camera at the kart's nose instead of the chase camera
      ([camera guide](skills/project-systems/chase-camera/README.md)).
- [x] PR 8.4: Touch steering dead zone. A touch-joystick push within 8° of
      straight up or down steers zero, easing back to normal steering by
      20°, so a thumb drifting off straight drives straight.
- [x] PR 8.5.1: Soft tires for the Handling Kart, landing before the
      course's blockout because its bends are sized from them. A new soft
      rubber compound grips pavement 30% harder (1.85 against 1.42), rolls
      on it with twice the drag, costing about 1.4% of top speed, and
      matches standard rubber on grass. A new small wheel-and-tire part
      carries it, the Handling Kart's design uses that part, and a race
      reads each kart's own compound. In the game the Handling Kart corners
      27% harder at 3 m/s and 17% harder at 7.5 m/s, and pulls away a
      little harder; the Balanced and Speed karts are unchanged. Scores and
      ghosts already record the kart revision that set them, so boards and
      ghosts carry on, with no new physics version. From this build on, a
      page loaded before a part shipped drops any kart that uses it until
      it reloads. Rollout: at a quiet time a day or more after deploying,
      load the official design in the admin kart builder, save, and publish
      the Handling Kart. A page open since before the deploy cannot start a
      race in the new kart until it reloads.

Then the course, **Longeron Crossing**, debriefed 2026-11-27 to 2026-11-29
and laid out again beat by beat, 2026-12-01 to 2026-12-03:

- [x] Debrief its site in Island Three, its route, and its layout at kart
      scale before building.
  - **Scale first.** The karts are 1:10: 38–46 cm wide, 40–52 cm long,
    16–19 cm tall, and cover 8–17 m a second. The course is a full-size
    village seen from 30 cm up. Its streets are wide and open, so a kart
    has room to choose a line and to pass, and a kart drives under what
    people walk round: benches, swing seats, a rope bridge.
  - **Places are built for people first.** Every place is laid out as the
    villagers would build and use it, and the race is found through it.
    Nothing is built across a path, and no path is laid to suit a kart.
  - **Site.** A new village on Falls View Park's own valley floor, 1.3 km
    anti-sunward of the park and 1.1 km up the valley's side from its
    centre line (axial 12,200 m, azimuth 135.8°), on level ground at 1 g.
    Each course shows in the distance from the other. It races in the
    early afternoon (mirror angle 56°, at which its mirror's band reaches
    both the village and the park), so it has sun shadows where the park
    has floodlights.
  - **The valleys.** Each valley has its own character and its own
    radio-control skill
    ([Island Three](docs/island-three.md#the-three-valleys)). All three
    demo courses stand in the first, the Old Valley, whose skill is karts.
  - **Style.** The Old Valley builds in "Block, Tar, Timber": pale stucco
    over block, black tar-tile roofs, and timber only where it is shared
    (the market hall, doors, furniture). It keeps its spares and shows its
    repairs
    ([style guide](docs/visual-identity.md#the-old-valley-block-tar-timber)).
  - **The races are underground,** as at the park: the youth's own kit is
    chalk, phones on apple crates, and borrowed doors, boards, carpet, and
    pallets. Nothing looks official.
  - **The lap,** about 390 m, anticlockwise from a chalk line on Market
    Lane. It is eight beats, each its own place and its own one thing to ask
    of the driver. Each was agreed as a to-scale layout and concept
    paintings, then built in the blockout and driven, before the next.
    1. **Market Lane, the slalom.** A sprint between two rows of stalls,
       then the lane kinks 30° and stalls set end-on from alternate sides
       make a weave.
    2. **The back lane, blind corners.** 3 m wide between yard walls, then
       through the playground under its swings and rope bridge. A raised
       garden bed keeps the play area off the footpath, which is the long
       way round.
    3. **The market hall, the Long Table.** Up a ramp, along the top of
       the hall's long table, and off its end.
    4. **The square, the carousel.** One long bend round the lime, with
       apple crates set outside it.
    5. **The roofs, the gap.** Up the builders' scaffold ramp (23 m, 6.5°)
       onto the first workshop's flat roof, 2.6 m up, along its lane, and
       off a kicker of propped doors over the 2 m ginnel onto the second
       roof. The roofs have no kerbs or rails: every edge is an open drop.
    6. **The way down, the drop.** Off the second roof's end, blind, onto
       the crate store's lean-to roof and the boards leaned from its low
       edge, and along the paved path across a small green.
    7. **The house, the straight shot.** Up a makeshift ramp (an old door
       and odd planks) and in at the open front window of a cottage 19 m
       deep: across the living room in the air, under the kitchen table,
       down the back hall, through the sunroom, and out of the back doors.
       The kart is lined up on the green, because there is no steering in
       the air.
    8. **The back yards, the hard stop.** The lap's only hard braking: out
       of the back doors onto a lawn, left round the apple tree, then north
       through four neighbors' yards. No gate joins one yard to the next,
       because none would: the kart goes under a post-and-rail fence, under
       apple trees trained along wires, through a slot the youth cut in the
       foot of a hedge, and over a picket fence on their ramp. It leaves by
       the end yard's own gate and runs home along Market Lane.
    Two laps.
  - **The Handling Kart is behind on this lap.** The lap came out roomier
    and faster than first planned, and soft tires alone do not make up for
    the Handling Kart's top speed: by an estimate from the karts' own
    numbers it is about 7 s a lap behind the other two (36 s against
    28–29 s, on the 290 m lap of PR 8.5), ahead only in the square.
    PR 8.5.2 closes the gap with a taller gearbox.
- [x] Lower gravity belongs to Phase 10's course, not this one.
- [x] PR 8.5: Blockout. The lap as plain boxes, built by
      `pnpm course:longeron-crossing` from the layout's coordinates into a
      bundled seed, and open only in development builds
      (`?longeron-crossing`, until PR 8.6's course choice). It proves the layout by driving: the feature
      lead drove each beat as it was built and then the whole lap. The
      four-kart room race on the iPhone that the plan had owed since
      Phase 7 was dropped by the feature lead on 2026-12-03.
- [x] PR 8.5.2: The Handling Kart's top speed. The kart takes the Balanced
      Kart's 5:1 gearbox in place of its Short 8:1. It is an existing part,
      so no new part ships, and assemblers still swap whole parts and never
      change one. Top speed rises from about 8.1 to 12.2 m/s (the Balanced
      Kart's is 12.6), and its stats read acceleration 42, handling 81,
      speed 41, stability 73 (were 77, 81, 10, 74). By the lap estimate it
      laps Longeron Crossing in about 28 s, level with the other two
      (28–29 s); the feature lead compared it with the old gearbox on the
      course on 2026-12-04 and kept it.
  - **The square** needs no widening. The kart lifts to about 10 m/s for
    it; the Balanced Kart cannot hold the bend flat out either.
  - **The roof gap** is no longer a flat-out jump for it. It reaches the
    kicker at 10–11 m/s, against 8 before, and one of three flat-out test
    runs landed nose-down and fell from the roof.
  - **Falls View Park** is not measured: no automatic driver laps it yet.
    The kart should now run with the Balanced Kart there. It reaches the
    levee kicker at about 11–12 m/s, by estimate, where the browser test
    still sends it at 8.1; PR 8.11's kicker case checks the landing.
  - **The roster.** The Handling and Balanced karts now share a drivetrain,
    and the Short 8:1 gearbox stays in the catalog with no official kart
    using it.
  - **Rollout:** load the official design in the admin kart builder, save,
    and publish the Handling Kart, at a quiet time. Production still had
    the kart on standard tires and the 8:1 on 2026-12-05, so this one
    publish carries PR 8.5.1's change too.
- [x] PR 8.5.3: A longer lap. On the 290 m lap the feature lead finished
      the two laps on a phone in about 1 m 15 s; the aim is about
      1 m 40 s. The lap grows from
      290 m to about 390 m with two new beats, the house and the back
      yards, in place of the timber yard and the cart track through the
      orchard. Each was agreed as a layout and paintings, built, and driven
      by the feature lead, who also had four things moved that were too
      easy to hit: the back lane's sorting crates, the climbing frame, the
      kitchen table's legs, and the posts of the first yard's fence.
  - **Test drives,** scripted in a temporary browser test that is not kept
    in the repository: all three karts go through the house flat out
    without touching anything, and at 6 m/s pass every yard fence and land
    upright off the ramp. The Speed and Handling karts do the same flat
    out. After the four moves, the Balanced and Speed karts were driven
    through the yards again, from a crawl to flat out, and passed clean;
    the house was not driven again after its table was lengthened.
  - **Left as they are:** the chase camera passes through the kitchen table
    top and through the hedge above the slot; the house's rooms have no
    light of their own; a flat-out Speed Kart lands 0.7 m inside the end
    yard's fence. PR 8.7's detail work and PR 8.11's course checks take
    these up.
  - **The lap times above** (28–29 s) were estimated on the 290 m lap and
    are not redone here. The two-lap time on a phone was measured in
    PR 8.5.4.
- [x] PR 8.5.4: Things to knock off. 53 things on Longeron Crossing
      come loose: a kart shoves the heavy ones and sends the light ones
      flying. Each weighs what the real thing weighs; where something
      should fly, the course has a light thing, never a lightened heavy
      one.
  - **What comes loose:** the 17 pieces of crockery on the Long Table
    (cups, bowls, jugs, teapots, and stacks of two or three plates,
    0.3–1.2 kg), 6 shoes and 3 boots, 4 chairs (4.5 kg, each one body),
    the toy box (8 kg), 8 small empty clay pots (2.5–5 kg), 2 cushions,
    9 plastic nursery pots in place of the upturned flowerpots, the
    watering can, the toy wagon (4 kg; it slides, its wheels do not
    turn), and a soccer ball. The crockery stands at the tables' outer
    edges, with a 2 m lane clear down the middle.
  - **What stays fixed:** the coffee table, the seven larger clay pots
    (planted, 20–100 kg), and the square's apple crates. The crates are
    full, and they are the bend's tuned wall.
  - **Where they stay:** where they land, for both laps. They go back
    only at race start, Restart, and Race again, never when a kart is
    reset. Ghosts pass through and move nothing.
  - **Tires:** a tire pushes things of 1.2 kg or less with the weight the
    kart has at that wheel, and the kart feels each push. Heavier things
    meet only the kart's body.
  - **Solo races only.** In a room the same things stand fixed. Rooms race
    only Falls View Park, which had none until PR 8.5.5, until PR 8.6. Each thing has a
    stable identity and a position that can be set from outside, for
    PR 8.6.1.
  - **The course format** moves to version 14: a loose type on an object,
    from a versioned registry, a sphere shape, and parts joined to a loose
    thing. The two other courses change only their version number.
  - **On a phone** (one warm two-lap race on `main` and one on the branch,
    in the same sitting): frame time and CPU work are unchanged, there are
    six to seven more draws, and the first frame takes 410 ms against
    284 ms, inside its budget ([phone budget](docs/visual-identity.md#phone-performance-budget)).
  - **The two-lap time** on a phone with the Balanced Kart: 1 m 52.5 s on
    `main` (laps of 64.4 s and 48.1 s) and 1 m 50.4 s on the branch, by
    the feature lead, who made mistakes. A clean 48 s lap puts two laps at
    about 1 m 36 s, so the lap stays as it is: most players should reach
    about 1 m 40 s with practice.
  - **Left as they are:**
    - A toy wagon shoved about 6 m, to the foot of the yards' ramp, blocks
      the line there until the race restarts.
    - A kart body hitting the 28 cm jug at 8 m/s can spin the kart.
    - Two Speed Kart failures in the scripted house drives were already
      on `main`: flat out it lands nose-down short of the window, and at
      6 m/s hands-off it drifts into the washroom's corner. PR 8.11's
      automatic driver takes these up.
- [x] PR 8.5.5: Door 4 without its latch, and its store room's things
      come loose. A player who hit Falls View Park's door 4 hoping for a
      way in saw almost nothing move: its latch took nearly the whole of
      the hit that broke it, so they drove on. Door 4 is now
      `door.worn-steel@2`, the same 40 kg steel leaf with no latch, held
      shut by its hinge's friction alone.
  - **A deliberate hit shows.** A Balanced kart hitting the middle swings
    it about 11° at 3 m/s, 38° at 6 m/s, and 68° at 10 m/s, as measured
    once in Node; the store room's light comes on as it opens past 1°, and
    a kart can drive it the rest of the way. A light scrape or a slow nudge
    by the hinge may leave it ajar short of opening. The latch's clack
    goes; the thud on its stop stays.
  - **Rooms** keep the same record: the page whose kart first opens the
    door past 1° claims it. Other pages swing it at the speed it opened
    with, or, joining long after, set it open at rest. A slow push there
    swings it only a few degrees. No room-server or protocol change. The
    run check, gates, and recordings are unchanged: the room behind it
    leads nowhere.
  - **The store room's floor comes loose** in solo races, at true weights:
    the yard broom (1.1 kg, leaning on the wall, asleep until something
    touches it), the galvanized watering can (1.3 kg), two empty steel
    jerrycans (4 kg each), and two stacked apple crates (4.2 kg each, as
    their drawn pine boards weigh). Only the broom is light enough for the
    tires. What stands on the workbench or its shelves stays fixed, out of
    a kart's reach. In rooms they stand fixed until PR 8.6.1, the broom
    and watering can among them, which a kart passed through before; the
    feature lead accepted that, as the room leads nowhere.
  - **Not measured on a phone:** with loose things on Falls View Park, the
    kart's four tire shapes now run in every solo race there. Longeron
    Crossing's reading, with them, kept frame time and CPU work unchanged;
    the feature lead chose not to measure again.
  - **Rollout:** deploy the app first, then publish a new Falls View Park
    revision from the seed, carrying the door and the store room's loose
    things. A page still on the old app would reject a course whose door
    is version 2. Version 1, with its latch, stays for stored revisions.
- [x] PR 8.6: Course choice. One list of official courses replaces the
      rough-course and Falls View Park assumptions in shared race systems,
      with recovery still working on each.
  - Players are offered a listed course once it is published. Development
    builds also offer an unpublished one, from its seed, in place of the
    `?longeron-crossing` switch.
  - Solo: Time Trial, then the course, then the kart, which starts the
    race. The course step shows even with one course on offer. The ghost
    step goes; Ghost becomes a three-way setting (Course best, Your best,
    Off) in home's menu and the pause menu.
  - A course board's Race and Copy link buttons name their course. A
    ghost link races that ghost on its course and skips the course step;
    links from before this name no course and mean Falls View Park. In a
    linked race the pause menu offers that racer's ghost first.
  - A room opens on Falls View Park. Its host picks the course in the
    lobby and may change it between races, which clears everyone's ready.
    The room takes the course's gates from a copy the app signs for that
    room (room protocol 6).
  - Each course has its own leaderboard, and scores already count the top
    20 of every course's board.
  - Until PR 8.6.1, a room on Longeron Crossing raced its loose things
    fixed, the crockery and nursery pots among them, so the course stayed
    unpublished in production until that PR landed. Nothing in the code
    keeps rooms off a course: publication is the only gate.
  - **Rollout:** no migration. Deploy the room server, then merge the
    app, back to back; a page left open on protocol 5 is told to
    refresh.
- [x] PR 8.6.1: Loose things in rooms. Everyone in a room races in one
      shared world of loose things, so the room sees a cup where it
      landed (room protocol 7).
  - **Whoever touches a thing owns it.** That page works out where it
    goes and lists it on its kart's states, and the room passes it on. A
    thing of yours that knocks a resting one takes that too. At rest a
    thing is no one's. Other pages show a rival's thing as late as they
    show its kart, so the hit comes before the cup flies.
  - **Changing hands.** Each thing counts its hand-overs. A rival's thing
    that touches your kart becomes yours. Of two claims the first to reach
    the room wins, and the other page gives way. A thing of yours bounces
    off a rival's kart where you see that kart. A finished kart passes
    through things.
  - **The room checks that a report is plausible**, as it does a kart's
    states: a racing sender, its kart or one of its moving things within
    about 1.5 m of the thing it takes, and no thing over 60 m/s. It keeps
    one record of each thing, in memory only. When an owner finishes,
    leaves, or goes quiet with things moving, the room hands them to the
    nearest racer still in touch.
  - **A reconnecting page** gets the room's whole list, and the room's
    record wins, so things it knocked while cut off go back. A room that
    restarts mid-race forgets its records, and every page's things go back
    to where the course placed them.
  - **Limits.** A course carries at most 128 loose things (it was 100).
    Two moving things of different owners pass through each other. Loose
    things made no sound until PR 8.8.3.
  - **Rollout:** no migration. Deploy the room server, then merge the
    app, back to back, with no race running; a page left open on protocol
    6 is told to refresh. Longeron Crossing may be published from here
    (PR 8.10).
- [x] PR 8.7: The Old Valley's kit. Pitched tile roofs, the stucco, tar,
      and timber finishes, the kit pieces, the village's place in the
      valley's painted land, and its midday sun.
  - **Stops at** the whole kit and one stretch built from it: Market
    Lane's two house rows at the start line. The rest of the village
    stays boxes until PR 8.8.
  - **One object per building.** A building stays one box of its real
    size, which also stays its collision, with a field naming its kit
    piece. The race draws the piece in the box's place, as it does the
    park's.
  - **Pieces:** the house row (a terrace of any length, split in code into
    houses 3.6, 4.8, or 6 m wide under one pitched roof), the workshop,
    the hall's roof, the turret, the lean-to, and the market stall, which
    also replaces the boxes on Market Lane's sprint. Each house takes its details
    from its row's ID and its place in the row, so no two match and
    PR 8.8 hand-builds none.
  - **Walls are neutral washes:** each house cream, buff, off-white, or
    pale warm grey. Colour stays on doors and awnings.
  - **Detail without its cost.** Surfaces draw their own detail (tile
    rows, window bars and glass, the tar band, repairs); real geometry
    stands only in the bottom metre and at outlines; soft shadowing is
    worked out once when a piece is built; plain stand-ins cast the
    shadows; the village draws in street blocks; and the kit is built
    while the home screen idles. A room shows behind each window, drawn
    by the glass itself.
  - **The village stands in orchard:** rough grass, apple trees in rows,
    and a lane out to the valley road replace the park's mown circle and
    ring of trees. The fence stays, as the orchard's, with a timber field
    gate where the lane leaves. Each tree is three crossed cards cut from
    one picture of two modelled apple trees, loaded only for a village;
    trunks inside the fence stop a kart. A course names where its lane
    leaves (`enclosure.clearing.lane`), and Longeron Crossing's back
    street runs on to meet it. The orchard's grass is graded over 8 m to
    meet the village's ground level on every side, so no edge stands as a
    step. Parks are unchanged.
  - **Light.** Just past noon, as sited (moved to the early afternoon
    in PR 8.8.1). Pale walls carry the shade; roofed but open places
    stay on daylight; rooms get their own lamps, on by day, with the
    house in PR 8.8.
  - **Phone allowances for the whole village:** the first frame inside
    its budget, the race ready inside 1,500 ms, at most 30 more draw
    calls than the boxes drew (an 87 median, 104 at most) and 150,000
    triangles (280,000 from PR 8.8.4), and frame time and CPU work
    unchanged. The loading screen
    holds for 2,500 ms, so that race-ready limit leaves a second to
    spare. It replaces a first limit of 100 ms over `main`: Market Lane's
    rows, its stalls, and the orchard measured 566 ms over, with nothing
    for the player to see, and inside every other allowance
    (`docs/visual-identity.md`).
- [x] PR 8.8: Dressing, debriefed 2026-12-13 as four PRs, so both
      courses' races look unsanctioned and the village stops being a
      blockout. Nothing a kart can touch moves to suit the kit: where a box
      does not fit, the kit widens a limit or gains a variant. PRs 8.8.3
      and 8.8.4 list the exceptions the feature lead approved. The village
      holds PR 8.7's phone allowances, and modelled objects share the
      kit's triangles (150,000, raised to 280,000 in PR 8.8.4); if the
      race ready nears 1,500 ms, prepare
      the orchard while the home screen idles, then cut the village's
      ground collision into fewer bodies.
- [x] PR 8.8.1: The park's portal and the distant views.
  - **Falls View Park's timing portal goes:** its post, clamp, and
    crossbeam. Its light becomes the tunnel's own ceiling lamp, filling
    the gap in the row over the start. The line, the taped grid, and the
    start gate stay, and the park keeps its leaderboard.
  - **Each course shows in the other's distant view,** with no new draw
    calls. The land paints each clearing (the park's lawn, the village's
    orchard edge and lane), but renders showed that flat paint does not
    read at 1.7 km, so height and light carry the view: the hills lie
    flat at both sites and low along a vale between them, the park's ring
    of trees stands in the village's view, and the village's street lamps
    show as points of light from the park at dusk. A top-down picture of
    each course was tried and dropped.
  - **Longeron Crossing's hour moves** from mirror angle 53° to 56°, so
    its daylight reaches the park and the falls beyond it. Its streets
    look the same at both.
  - **A floodlit field moves** out of the village's orchard, which
    changes every course's view of the valley at dusk.
  - **Rollout:** deploy, reset Falls View Park to its seed from the
    deployed `main`, and publish it with New leaderboard off. A guest's
    own best kept on a device is dropped by any republish.
- [x] PR 8.8.2: A trial of modelled objects. Three borrowed objects where
      boxes look worst (a sack, a basket of apples, a ladder) stand fixed
      on Market Lane by the start. Each was built twice, from the course's
      boxes and by a Blender script, and compared in the game; the feature
      lead kept the modelled version of all three.
  - **A modelled object** is one box of its real size, which stays its
    collision, with a field naming it (course format 16). The race draws
    its committed mesh in the box's place, merged into the kit's street
    blocks, and its triangles count toward the kit's limit (150,000, now
    280,000). A sack and
    a basket only stand upright, because their feet are shaded by what
    they stand on; the ladder turns any way.
  - **What the trial measured,** modelled against boxes: the sack is 479
    triangles against 324, the basket 1,725 against 10,400 (a course
    sphere is 512 triangles, and each apple was one), and the ladder 620
    against 824. Each modelled object is one object in the course, where
    the boxes took 4, 22, and 12. The frame drew in 90 calls against 93.
    The three mesh files add about 37 KB to the download, compressed.
  - **Blender 5.2 LTS** is a development tool kept outside the
    repository, as build123d's environment is; its scripts are in
    `blender/`, kept as the meshes' source as the CAD parts' are. The
    kit, the orchard, and kart parts stay built in code and CAD, and no
    AI model generator is used: they call outside services, cost money,
    and work against one identity.
  - **Rollout:** deploy only. Stored courses upgrade as they load, so
    nothing is republished. A page left open across the deploy cannot
    read a format 16 course until it reloads: it falls back to its
    bundled course, so its solo races are unranked and it sits out a
    room's race, as at every format change.
  - **Left as it is:** where a modelled object cannot be indoors,
    overhead, or tilted, the editor still offers the control and refuses
    it without a word, as it does for the kit's buildings and park
    pieces.
- [x] PR 8.8.3: The village, beats 1 to 4 (Market Lane, the back lane, the
      market hall, the square), built from the kit with the youth's
      borrowed objects dressed where they stand. Each beat is built,
      rendered, approved by the feature lead, and committed before the
      next.
  - **Market Lane.** The weave's two terraces are kit house rows, and its
    three end-on stalls kit stalls. The sprint's stalls, ten where there
    were sixteen, stand between the houses' doors, and a front step sits
    inside its doorway, so a kart rubbing along a house front no longer
    stops on it. Paving is drawn as 0.6 m flags. The youth's phone stands on
    an apple crate at the chalk line. The sack and the basket close the
    pocket under the ladder.
  - **The back lane and playground.** The end house is a kit house with
    the lane through its archway, and the yard walls are the kit's. Behind
    them, where a race camera sees over, stand two terraces, their yards,
    and fruit trees that no kart can reach. The playground is beaten earth
    with a sandpit, and sand is a new surface: it drags as lawn does and
    grips less.
  - **The market hall.** The Long Table stands on its own folding
    trestles, with empty crates only under the ramp, so a kart can cross
    beneath it. The long hedges are clipped privet over planters, and a
    kart can push the two wicket gates in them open. The clock tower keeps
    its place, 12 m tall, its dial to the square; its hand shows the
    course's time of day on a 24-hour dial.
  - **The square.** Its west side is a terrace of five houses. The lime's
    stone seat and the kids' 49 crates of apples are modelled, and a pump,
    a trough, bicycles, a notice board, and pots stand along the house
    fronts. Three chalk arrows show the way round the lime.
  - **What a kart can touch that changed,** approved by the feature lead
    with each beat:
    - On Market Lane: the sprint's stalls, and the phone's crate among
      them; the front steps, no longer solid; the sack and the basket,
      about half a meter east; the market cross, one solid 3.2 m tall over
      its steps' 1.8 m square, where a kart met the same steps below a
      thin shaft; and the weave's terraces, 5.4 m tall for
      6.4 m, the south one starting at the sprint terrace's corner so no
      corner stands out at the kink.
    - The archway house's top, from 6.4 m to 5.4 m; and the sandpit, its
      sand 3 cm down.
    - In the hall: the tower's height (from 7 m); each gate, 0.55 m east to
      hang on a post, with a latch post beside it and the long hedges
      resized to meet it; the spare trestles, 0.3 m east; and four rows of
      trestles in place of the block of crates under the table.
    - In the square: the west terrace, its front where it was, 7.2 m deep
      for 1 m and 5.4 m tall for 6.4 m, on new ground that moves the
      course's west edge from x −25 to −31.6; the pump and trough; and
      small solids under the things along the house fronts, which make the
      strip behind the crates a dead end.
  - **Loose things make a sound,** asked for at beat 4: when a kart hits
    one, and when it lands on or knocks into something. Crockery and clay
    pots are a new material, ceramic. Nothing shatters, and nothing moves
    differently.
  - **On a phone,** the Balanced kart on `main` and then on the branch:
    frame time, CPU work (3 ms on both), and hitches are unchanged, and
    the first frame took 362 ms against 361 ms. Draws are a 98 median and
    129 at most against 91 and 106, inside the allowance of 117 and 134,
    and the race was ready after 1,181 ms against 666 ms, inside 1,500 ms
    ([phone budget](docs/visual-identity.md#phone-performance-budget)).
    The course counts 134,018 of its 150,000 triangles.
  - **The models' files load on demand.** The 54 mesh files are about
    610 KB compressed, in a chunk of their own that a page fetches once,
    when Longeron Crossing is chosen or opened; a Falls View Park race
    never does.
  - **Rollout:** deploy only. The course format stays 16 and stored courses
    load as they were. PR 8.10 publishes Longeron Crossing, after this is
    deployed, since an earlier build cannot read it
    ([database operations](docs/database-operations.md#local-postgres)).
  - **Left as it is:** the Speed and Handling karts are sometimes swung
    round by a wicket gate they push, which then stands open.
- [x] PR 8.8.4: The village, beats 5 to 8 (the roofs, the way down, the
      house, the back yards), and the village's edges. Each beat was
      built, rendered, approved by the feature lead, and driven before the
      next.
  - **The roofs.** The three workshops are kit workshops on the boxes the
    karts already drove against, up to 13 m deep. The scaffold ramp and the
    door kicker are modelled frames over the same solids, and the roofs are
    dressed from twelve models. A chalk-arrow helper (`chalkArrow`) replaces
    the generator's five copies.
  - **The way down.** The second workshop is the crate shop, its lean-to a
    modelled frame over the same roof, posts, and stacks, with the kids'
    boards a modelled ramp. The green its cottages share is dressed as
    they keep it, with nine skittles and their ball loose. The village's
    orchard trees are apple trees, a park piece (`apple-tree`).
  - **The house.** The cottage row is the kit's long cottage, the kids'
    house open on its ground floor. Its rooms are true interiors drawn as
    an eye adjusted to them sees them: no sun, daylight from their
    openings, warm bounce, and four household lamps (about 3000 K) on by
    day, with room sound. Plaster, paint, quarry tile, and true glass;
    furnished from 31 models, a staircase among them; four chairs and four
    pairs of shoes loose.
  - **The back yards.** Five yards of a kids' yard, a vegetable garden, a
    paved yard, a play yard, and an end yard with a rose pergola over a
    brick path, from 37 models and new fence, flagstone, soil, and brick
    finishes; sand in the sandbox; the mattress loose. Hedges whose boxes
    meet draw as one, and a hedge under 1.5 m draws fuller.
  - **The edges.** The orchard's grass comes up to the buildings' backs
    over the whole footprint, 5 mm below the paving, and the paving is
    only what people paved. Workshop backs get windows and unlit lamps.
  - **The opening questions, settled.** Draw calls: three changes took a
    desktop lap from a 96 median and 120 at most to 68 and 85: the still
    course casts the sun's shadow from one mesh, the kart casts into the
    near cascade alone, and the wicket gates draw with the loose things.
    The race-ready gap is the published course's loading before the race
    mounts, not the village's size; this PR's sitting, both races loading
    a published course the same way, read 2,035 ms against 1,309 ms. Two
    changes brought it to 739 ms: home fetches the published course and
    its ghost when the course is chosen, not at the kart's tap; and home's
    preparation, which now includes the orchard, runs in 8 ms slices with
    an equal rest where the browser cannot report idle time (Safari), so
    a phone finishes it in seconds. The village's ground collision stays
    as it is. The triangle limit: raised to 280,000, approved by the
    feature lead to be judged at the phone sitting, where frame time held,
    so it stands. The course counts 275,808; park pieces, hedge leaves,
    the pergola's rose, the clearing's grass, and the orchard's cards sit
    outside it ([phone budget](docs/visual-identity.md#phone-performance-budget)).
  - **What a kart can touch that changed,** approved by the feature lead
    with each beat; every new solid is off the route:
    - On the roofs: the kicker's apple crates and baulk, and twenty roof
      fittings (beds, rooflights, solar panels, water tanks, a wheelbarrow,
      the stair head) are solid.
    - On the green: its dressing has solids shaped to what a kart touches,
      and nine skittles and a ball come loose (63 loose things).
    - In the house: the upper story ends at the back hall, under a solid
      roof that keeps the sunroom's ceiling where it was; a step at every
      door along the row; nine shoes become four pairs; an umbrella crock
      and a crate in the hall.
    - In the yards: the mattress comes loose (64); one flower border, the
      sandbox's pail and three sand-castle towers; the sandbox floor
      became sand, and the end yard's back border was split for lawn
      before its gate.
    - At the edges: a low yard wall south of the square with three apple
      trees behind it, four apple trees north of the home straight, and
      stacks and crates on the workshops' south apron; the orchard's
      trunks keep 3 m from anything built or paved; and the home straight's
      north run-off is grass. A wide exit there costs 0.07 to 0.17 s and
      passes no closer than 3.15 m to a trunk.
  - **On a phone,** the Balanced kart on `main` and then on the branch,
    both on a published course: frame time a 17 ms median on both, CPU
    work 4 ms against 3 ms, no hitches; the first frame 411 ms against
    377 ms (436 ms allowed); draws a 78 median and 114 at most against 98
    and 126 (117 and 134 allowed); the race ready after 739 ms against
    1,309 ms (1,500 ms allowed). Falls View Park, read once on the branch
    and not against `main`, had a first frame of 459 ms
    ([phone budget](docs/visual-identity.md#phone-performance-budget)).
  - **Rollout:** deploy only. The course format stays 16 and stored
    courses load as they were. PR 8.10 publishes Longeron Crossing.
- [x] PR 8.9: The back road. An easter egg, built before the course is
      published: knock the orchard's gate open and drive a back road
      between Longeron Crossing and Falls View Park, either way. The
      courses stand 1.7 km apart; the road is about 2.15 km, three to
      four minutes in a kart. Debriefed 2026-12-18; built as PRs 8.9.1 to
      8.9.3 after a throwaway test of the swap. Until 8.9.1 the lane
      inside the fence drives as grass, and the gate sounds as the steel
      fence behind it.
  - **The feeling:** I found this; I can travel far; can I reach the
    other course; I can.
  - **Two worlds, one swap.** The game holds one course at a time. Each
    course's world also holds its half of the road, and the two meet in a
    dark drain pipe under the valley road, 940 m from the village and
    1,157 m from the park, where neither course shows detail. In the pipe
    the game drops one course and builds the other, carrying the kart's
    place, speed, and sound across. The time of day stays that of the
    course first chosen. The pipe's screen stays shut whenever the other
    course cannot be loaded, and on the live site until PR 8.10 opens the
    river road.
  - **The race.** A line 62 m past the gate, at the orchard's edge where
    the asphalt ends, ends a solo race quietly into a free drive: no clock, gates, ghost, result, or posted
    time, recorded as a race the player left. Reset returns to the last
    road marker, about every 120 m; Restart starts the first-chosen race
    again. Arriving is a plain free drive: crossing the other course's
    start line starts nothing.
  - **Rooms.** A kart on the road is a racer who has not finished, so a
    room race ends as it does today (all finished, 30 s after the first
    finisher, or 10 minutes after the start) and everyone returns to the
    lobby. No room server or protocol change. The gate opens for
    everyone; positions stay in the room course's frame and each player
    converts them across the swap. The other course's door and loose
    things are each player's own.
  - **The road, from the village:** the orchard lane, two wheel tracks
    with a grass strip beyond the orchard, over a hill 38 m high (up to
    17% up and 22% down); a small halt where fruit is loaded onto the
    valley's way for bikes and automated carriers, which runs on a low
    bank; the drain pipe under the bank, the only way on for a kart; a
    river walk along the flat bank, through a wood; a small rust-red
    humpback footbridge 300 to 500 m from the park; a service path
    through the park's ring of trees to an open gateway in its fence;
    the lawn, the chute, and the storm drain. The habitat has no cars.
    No race kit and no chalk marks anywhere on the road: the kids never
    meant anyone to drive there. The falls bridge stays the landmark.
  - **The gate** is turned square across the lane and becomes a pair of
    timber half-leaves of honest weight, each hinged at its own post and
    meeting in the middle, with a worn latch that gives to a moderate
    hit. They swing both ways, stay open, and sound as timber; nobody
    should miss that they opened. (One long leaf, as first built, carried
    a kart round to its hinge and pinned it there.) The lane inside the
    fence becomes asphalt.
  - **Ground and edges.** The format stays 16: the road is worked out
    from the habitat, as the clearing is, and is in no course document.
    Real ground lies in short pieces along it, shaped by a code copy of
    the land's hill height that a test holds equal to the drawn one, with
    a band of finely shaped land about 15 m each side matched to the
    paint. A mown strip, then tall meadow grass that bogs a kart down,
    is the edge: no fences and no unseen walls. Things beyond a hill are
    hidden by an unseen copy of it. The chase camera, fall recovery,
    recovery placement, and the kart's ground shadow stop assuming that
    up is straight up, and the camera sees farther than 1,000 m.
  - **Loading and budget.** Nothing of the road is built before the race
    is ready; it is built in small slices once a kart comes within 55 m
    of the gate, or the gate's latch gives (in a room, for any kart),
    nearest first, and its models load then. The 280,000 triangle count
    covers only a course document, so the road has its own allowance,
    set from the blockout (estimated at about 35,000 triangles across
    both worlds, 10,000 in view, and 20 added draws). Tall grass is
    drawn only near the kart; small things on a far course are not
    drawn. The whole of a course in one view, from the hill's crest or
    the footbridge, is measured before dressing.
  - **Checks on a phone:** the swap test, then, once the whole road is
    built (the end of PR 8.9.3), a warm race on `main` as it stood before
    PR 8.9.1 (`b6f7c421`), the same on the branch, and one drive of the
    road, there and back. Read 2026-12-26: see PR 8.9.3.
  - [x] Swap test (2026-12-18, not committed): a switch dropped one
        course's world and built the other's with no cover. On the phone,
        from Falls View Park into Longeron Crossing, the heavier way: the
        first frame after 397 ms, ready after 601 ms, the longest freeze
        256 ms, and the old course gone in 32 ms; preparing the other
        course while racing took 1,175 ms with a longest frame of 43 ms.
        A desktop with a weak graphics card froze for 2.1 to 2.3 s. The
        test found that a course change does not reset the ghost, the
        run's ticket and telemetry, the pause state, or the scene's
        status, and that Safari prepares a course only between touches:
        PR 8.9.3 deals with each.
  - [x] PR 8.9.1: The gate and the lane. The gate, the free drive, the
        hill-height copy, the fixes for up, the camera's range, and the
        village's half of the road to the halt and a barred pipe. Laid
        out and painted, blocked out, dressed, and driven by the feature
        lead at each step, alone and in a room of two.
    - **As built.** The gate is a pair of modelled half-gates. The lane
      is asphalt to the line, then two worn concrete tracks: level for
      190 m, up to a crest at 540 m with a lay-by, a bench, and a
      fingerpost, then down a cutting to a halt at 760 m with a shelter,
      a fruit carrier on its rail, and the barred pipe. A drain runs
      down its left side under four timber bars. One beech beside it is
      modelled; the meadow's grass is drawn within 25 m of the kart. In
      the free drive only the speed is shown.
    - **The distant view.** From the road the land is the road's own
      finer ground across its band and the painted land elsewhere; far
      trees are drawn a second time over the road's ground, and each
      tree's painted shade lies under a drawn tree.
    - **Both courses.** The great shade trees' crowns stay whole from a
      distance (their own coverage image, made once a page), for one
      more draw call a course. Falls View Park is otherwise unchanged.
    - **Cost on a desktop.** Longeron Crossing's start: 78 draw calls and
      658,956 triangles; Falls View Park's: 76 and 374,941. From the
      crest looking back at the village: 118 draw calls and 598,250
      triangles. The road's own five models (about 460 KB before
      compression) are fetched when the road starts building, not with
      the course. Its build steps take up to about 12 ms. In the test
      machine's headless browser the frame in which the road starts took
      about 350 ms; the feature lead saw no pause there when driving.
    - **Left.** If the road's models fail to download there is no
      shelter, carrier, or fingerpost, and the pipe's bars are drawn plain;
      if they arrive after a kart is parked where one stands, it is pushed
      out. A gate leaf moved in the editor parts from its solid. On a
      browser that cannot prepare shaders in the background, the road's
      start stops the picture once; on the iPhone the longest frame of the
      road was 52 ms (PR 8.9.3).
  - [x] PR 8.9.2: The river road, from the park to the same pipe's other
        end, still barred. Debriefed and approved 2026-12-21. Laid out and
        painted, blocked out, dressed, and driven by the feature lead alone
        at each step; the lead chose to skip the drive in a room of two.
    - **As built.** As planned below, behind `NEXT_PUBLIC_RIVER_ROAD`.
      Twelve Blender models: the footbridge's railing bays, the
      boardwalk's bays (widened for the jetty and its head), the outlet's
      five arches, two rowing boats with solids shaped to their hulls,
      tall and low path lamps, the gateway's posts, the life ring's post,
      and three reed clumps. Reeds show within about 22 m of the kart and
      tall grass within 9 m. The boardwalk's and jetty's edge timbers can
      be climbed and sound as wood when struck. In a room, a page whose
      kart stays in the park builds the road when a rival goes out.
    - **Cost on a desktop.** Falls View Park's start with the road open:
      76 draw calls and 374,943 triangles (closed: exactly `main`). On the
      road at its worst, looking either way: 19 more draw calls and
      19,322 more triangles. Six new shaders link as the road appears,
      52–228 ms each on the test machine's GPU; build steps take up to
      about 6.3 ms.
    - **Left.** The footbridge's pickets appear at
      about 40 m; the outlet's two end piers are plain; the corner lamp is
      a speck from the chute; the river is dark under the wood at dusk;
      karts run wide at the square turn at full speed; the feature lead
      has a few small glitches to address later.
    - **Closed on the live site until PR 8.10.** One build switch opens it
      on QA builds. With it off, the park's fence, land, and drawing stay
      exactly as they are on `main`.
    - **The way out.** The storm drain, then a worn service track (the
      drain's keepers come by small electric cart) along the north wall
      and over the lawn to an open gateway, two posts and no gate, beside
      the gap in the ring of trees. A solo race ends into the free drive
      about 45 m past the gateway, at the ring's far side. The walls'
      corner hides the gateway from the drain, so a lamp stands at that
      corner, and the road starts building once a kart is out on the lawn.
      The chute stays the only way back inside the walls.
    - **The route,** a riverside path 2.5 m wide in pale firm gravel that
      drives as paving: a meadow path in one long S (about 200 m); a
      rust-red footbridge about 52 m long, 2 m wide, and 2.5 m high at its
      middle, then a square turn; an open bank (150 m); a wood, the path
      bending round old trees (200 m); a boardwalk through a reed bed
      (about 80 m, 1.5 m wide); a rowing boats' landing (about 100 m); and
      a stone channel into the pipe (about 150 m).
    - **The river.** The path stands on a low bank about 0.5 m above the
      water, which stays at the level the valley already draws. Real water
      across the river, an edge that slopes about 1 in 3, and five low stone
      arches with grilles where the river comes out from under the park. A kart that goes under is set back on the path
      beside where it went in after about a second, by a plain move the
      room server accepts (to be proved first); Reset is unchanged.
    - **From the village's half:** the far trees' second drawing, the
      road's own trees, and soft shade. The land needs no finer mesh and no
      cut-out band, for this road never dips below it. The woods' canopy is
      kept down near the path, where it would stand as a green hill.
    - **Light.** The park's deep dusk stays. The picture brightens gently
      on the way out through the trees, and warm path lamps stand along the
      road, only those nearest the kart casting real light.
    - **Limits.** The race's start within one draw call of `main` (76); on
      the road, at most 20 more draw calls and 20,000 more triangles in
      view. Reeds and tall grass are drawn only near the kart.
    - **New models:** footbridge, boardwalk, boat landing, rowing boat,
      reeds, path lamp, gateway posts, river outlet, and life ring.
  - [x] PR 8.9.3: The pipe. The swap both ways, the other course fetched
        on the way, rooms across the swap, and each course lit at the
        other's time of day. Debriefed 2026-12-22 and 23 with four
        throwaway tests, none of their code committed.
    - **As built.** As planned below; the road's half in the park, and so
      the pipe, stays behind `NEXT_PUBLIC_RIVER_ROAD`.
      - *The pipe* is 25 modeled sections. While the other course is still
        being built more are added ahead of the kart, five at a time, up to
        50; every measured crossing took 35, and the weak desktop 35 to 45.
        If the build is later still, the kart is eased to a stop short of
        the end. A concrete ramp and lip lead onto the bed, and a steel
        plate covers the village's drain. The screen at each mouth hangs
        from its top edge and swings up in about 1.5 s.
      - *The way's bank* is fenced at both mouths with the clearing's own
        fence, and a kart that gets past it is set back at once.
      - *The road's ground* is joined into still bodies of at most 64 boxes.
        Longeron Crossing holds 3,646 bodies with the lane built (18,716
        apart) and Falls View Park 3,268 (6,134), and a physics step costs
        about what it does with no road.
      - *The village's road* is worked out in steps, as the river road is:
        12 of at most about 7 ms on the desktop, where it was one of 44 ms.
        A kart already within 40 m of the gate gets it at once.
      - *`?perf=1`* also records a solo kart's drive: the road's frames
        ("Road p50/p95", "Long frames" with their place along the road),
        "Build step max", "Ready after", the "Pipe" (time, sections, worst
        frame, "Held to"), the first 20 s "Arrived", and "Memory" where the
        browser tells it.
      - *When something fails:* the screen stays shut if the pipe's own
        shaders do not link. A road built for a kart coming back waits at
        most 10 s for its models, then stands plain for that visit.
      - *A browser spec* drives a solo kart through the pipe each way and
        checks that Restart brings the first race back behind its loading
        screen: `pnpm exec playwright test -c playwright.crossing.config.ts`,
        on its own server with the river road open, about two minutes. The
        standard run leaves it out. It does not check the picture.
      - *With the river road closed,* Falls View Park is exactly `main`.
        Longeron Crossing, not on the live site until PR 8.10, has its
        pipe's inside, the way's fence, and its joined road either way.
    - **Cost on a desktop.** The start lines are `main`'s: Longeron Crossing
      78 draw calls, 658,956 triangles, and 60 shaders; Falls View Park 76
      draw calls and 50 shaders, with 374,943 triangles with the river road
      open and 374,941 closed. Arrived through the pipe, the village at dusk
      draws 60 calls and about 455,800 triangles (no sun shadows), and the
      park by day 108 and about 751,600, of which the sun's shadows are 26
      calls and 364,494 triangles, about 1 ms a frame. On the weak desktop
      (an Intel UHD 630) the other course is ready 20 to 26 s after the kart
      takes the road on a first drive, and at once on later ones; the worst
      frame in the pipe is 119 to 150 ms on a first crossing and 17 to 49 ms
      on later ones; and a shader link freezes the picture for 39 to 317 ms.
    - **On the iPhone** (2026-12-26, one run each, Longeron Crossing with an
      empty board; [full reading](docs/visual-identity.md#phone-performance-budget)):
      - *The race,* `main` before the road (`b6f7c421`) and then the branch:
        frame time (17 ms median, p95 18 ms), CPU work (4 ms, p95 5 ms), and
        hitches (none) are the same; draw calls a 78 median and 105 at most
        against 76 and 117 on the branch. The two were entered differently
        after the reload, so their first frames and ready times do not
        compare. Building the course read 276 ms on the branch against
        241 ms, one reading each: unsettled.
      - *The road and the pipe,* village to park and back: 17 ms frames
        (p95 18 ms) on the road and after arriving, both ways. The longest
        frame was 52 ms on the road, 44 ms in the pipe, and 56 ms after
        arriving. The park was ready 19.5 s and 292 m along the road, the
        village at once on the way back. The pipe took 7.4 and 7.3 s with 35
        sections and never held the kart. The page did not reload; Safari
        gives no memory figure.
      - The longest build step, 24 ms, was the village road's working out,
        since put into steps. The iPhone has not been read again after that.
    - **Left.**
      - No lamp or window in the village is lit at dusk: that art is PR
        8.10's. The park's shaded concrete looks olive by day, left as the
        light model has it.
      - In a room: a rival far ahead in the pipe steps back with the far
        mouth when this page's pipe lengthens, by up to about 11 m right at
        the mouth and not at all within about 15 m of this kart. A rival
        driving fast past a mouth outside can open the screen briefly. While
        a rival holds the screen open on a page that is not ready, the bars
        still stop that page's kart, and until it is ready a rival inside is
        drawn in daylight. A Reset across shows on other pages as a quick
        slide.
      - Not run: a room of two driven by a person (the feature lead chose
        not to), three or more players, a phone in a room across the pipe,
        and `tests/rooms.spec.ts`. Rooms are proved by the node specs and by
        two pages against a real local room server; that spec needs a probe
        build and is kept outside the repository.
      - A crossing that fails twice ends on the screen for a race that
        could not start ("Unable to start the race"), in the middle of a
        drive; Reload and Exit work. Its wording is the feature lead's.
      - No spec fails if the canvas stops asking whether the pipe's shaders
        linked, or if a Restart from the other course loses its warm-ups;
        the browser spec sees neither, nor a drive back, nor a room.
      - On the weak desktop two long frames remain as the village road
        starts, about 300 and 133 ms, from shader links; a Restart from the
        other course stands still for up to about 0.8 s behind its loading
        screen; and looking back from inside the pipe once froze the picture
        for 0.2 to 0.4 s, unexplained.
      - Joining the village's own 2,072 ground slabs, which cost about 2 ms
        of a fast physics step in every village race, was raised and not
        decided.
    - **The feeling:** I am driving through a drain in the world, not
      loading a map. Nothing ever covers the picture: no black, no
      white, no fade, no loading screen.
    - **The pipe.** 60 m long inside, bore 1.2 m, of modelled precast
      concrete sections 2.4 m long with a joint between them, and a flat
      bed about 10 cm up and 0.66 m wide. The two mouths stay where PRs
      8.9.1 and 8.9.2 put them, 18 m apart: each world shows only its own
      mouth, so the inside may be longer than the outside.
    - **Its light.** Going in, the inside is black, as it looks from
      outside, and comes up in about 0.6 s as the camera opens to the
      dark. Inside, the only light is what the two mouths let in, and
      each mouth is a white opening with a little light on the wall
      round it. From about 8 m to 2.5 m before a mouth the white gives
      way to the real view through it, so the kart drives out into a
      world it can already see.
    - **Its camera.** Inside, the chase view rides a rail on the pipe's
      center line behind the kart, looking down the pipe, and does not
      copy the kart's bobbing or its turns; it eases on and off the rail
      over the first and last 3 m. The chase camera's pull-in from walls
      is off on the rail.
    - **The swap.** The pipe's middle is the border between the two
      worlds, crossed either way. There the game drops one course and
      builds the other in small slices each frame, on the same graphics
      engine. The kart stays in the old course's coordinates until the new
      one stands and has been drawn once, then is taken into it in a single
      frame with its place, speed, sound, and drift smoke. The old course's
      solids leave the physics world first and the new one's are held out of
      it until all of them stand, so the driving kart pays for neither.
    - **Arriving** is as PR 8.9 has it: a plain free drive at the first
      course's time of day, with no countdown, ghost, run, or telemetry,
      and Restart starts the first-chosen race again behind the usual
      loading screen.
    - **Getting ready on the way.** Nothing of the other course is
      fetched or prepared until the kart is out on the back road, past the
      line that ends a race. Then it is downloaded, its light (for the time
      of day in force), shapes, ground, and road are worked out in small
      slices, and its shaders are asked for from hidden meshes and linked
      one at a time, the kart's own for the pipe among them. The screen
      opens only once all of that is done. If a load fails it stays shut,
      with no message, and the game tries again quietly.
    - **Rooms.** No room server or protocol change. Every page sends its
      kart's place on one road line: the room's own course, the pipe
      squeezed to the 18 m between its mouths, then the other course set
      rigidly beyond. A rival who has crossed is not drawn to a player at
      home, and from outside one is drawn for the pipe's first stretch only.
      Karts pass through each other in the pipe, and on board one passing
      through is not drawn up close. A rival nearing the mouth opens the
      screen on a page that is not ready, by its time to the mouth; one not
      heard from for a second lets go of it. A Reset across stays across.
      After the race a player in the other course gets the room's course
      back behind the lobby's loading.
    - **Light at the other's time of day.** Correct and legible only.
      Nothing assumes its own course's time of day: the brightening of
      rooms and tunnels follows the exposure in force; with the habitat's
      lamps off, a tunnel's no longer reach outdoors; the orchard's fill is
      brightened once; the river path's verge matches the meadow by day; and
      each course's distant view of the other fits the hour (the park's
      lamps at dusk, the village's houses and streets by day). A village at
      dusk has an eye gain of 1.6, chosen by the feature lead from pictures.
    - **Tried and turned down by the feature lead:** a black hold, a flap
      in the dark, a scrolling stand-in pipe ("a warp tunnel"), and a full
      white on the way out ("reads as a trick").
    - **New model:** one precast pipe section.
- [x] PR 8.10: Publish and close (#102 and #103). Longeron Crossing is
      published (publication 31) with its own leaderboard and course
      picture, a start-box view down Market Lane, and the river road and
      pipe are open on the live site (`NEXT_PUBLIC_RIVER_ROAD=1`). The
      first drift's smoke shader is asked for before the race, and the tree
      billboards are baked without their red and orange smears. At dusk the
      village's lanterns (four new modelled mountings), the fixtures on the
      way, and a third to a half of the windows, by chance house by house,
      glow, with painted pools of light under them and none over a branch
      the race does not take. A crossing that fails twice says the way through is blocked:
      solo, "Start again" restarts on the course the kart set out from; in a
      room, the player sits out the rest. The two-player iPhone room race
      on Longeron Crossing holds the phone budget, the loose things sound
      for whoever touched them, and an opponent in the house is lit as its
      rooms are ([readings](docs/visual-identity.md)).
  - **Left as it is:** the home straight's north run-off is grass, revisited
    only if it proves annoying to drive. The models' chunk is left at about
    2.0 MB compressed for PR 8.11.
- [ ] PR 8.11: Automated course QA. On request ("run QA on a course for
      an hour"), drive a course without a person, give a short report, and
      fix what the feature lead picks from it. It covers three things:
      performance; bugs, such as karts spinning on seemingly nothing on
      Falls View Park's wooden ramp; and feel, the hard part, whose measure
      the feature lead and the agent work out together as the QA improves.
      It builds an automatic driver. Its first cases are the two Falls
      View Park browser tests that fail locally (the storm drain and berm
      climb, and the levee kicker) and the Speed Kart's nose-dive off
      Longeron Crossing's kicker.
  - **No rented GPU.** Performance counts only on the reference iPhone,
    and the driver, the physics, and the counts need no graphics. Renders
    first try the development machine's built-in graphics in place of
    software rendering; a GPU is rented by the hour only if that falls
    short.
  - **Two trials, each kept only if it proves useful:** a MuJoCo copy of
    a kart as a second opinion on the ramp spin and the nose-dive, and
    Gemini Hydrogen, through Antigravity, reviewing one recorded lap,
    read-only. DeepMind's robotics plugin for Antigravity is not used: it
    is for robot arms.
  - **Left from PR 8.10:** the models' chunk on a first visit. On the
    iPhone it took 2,365 ms to fetch and read cold (42 ms from the cache),
    served over Tailscale from the development machine. A first race on
    Longeron Crossing waits on it, and on a first crossing reading it is
    the likely cause of the 111–131 ms frames as the kart takes the road.
    Pack the meshes as binary numbers rather than text, then read it again
    on the phone.
  - **Left from Phase 8's integration review:**
    - Every page bundles both official courses' seeds and checks them at
      startup, Longeron Crossing's 1.4 MB source too, even for a race in
      the park. Load a seed only when its course is raced or crossed to,
      with the packed meshes.
    - Through the pipe, a course that has never been published is entered
      from its bundled seed, as a solo race on it would be. Both courses
      are published, so it cannot happen now; close it if a third course
      ever joins the road.
    - A ghost chosen in the pause menu during a free drive is put on at
      the next restart, not by "Start again" after a crossing that could
      not be made.
    - A race whose models' file fails to load tells the player "The kart
      physics engine could not load": technical, and the wrong cause.
  - **From player feedback (2026-12-30), to debrief:**
    - The controls are still too touchy.
    - Music for the races. The reference is the feel of Psirens by Arrive
      the Radio Beacon; the music itself must be licensed or made for the
      game.
    - On Longeron Crossing, the way left of the ramp looks like a real
      route but never crosses a checkpoint. Either make it plain that it
      is not the way, or bring it back onto the course in a valid but
      slower line.
    - A controller's right stick moves the camera. More broadly, bring the
      controls closer to Rocket League's, which the feature lead agrees
      with. Debrief which of its conventions fit an RC kart.

**Done when:** the second course is published, races two laps solo and in a
room, has its own leaderboard, and holds the phone budget.

### Phase 9: Community Karts And Structural Breakage

**Goal:** every logged-in player can build, publish, and race karts, and karts
can break in a readable, forgiving way.

Reuse the Phase 3 kart document, derivation, editor, and revision pipeline. No
second format, raw tuning, or creator-set stat or joint-strength numbers.
Publishing is immediate, with no approval queue.

First, the Steam Deck, before the kart work:

**PR 9.1: Steam Deck**

- [ ] The game plays well in a browser on a Steam Deck (Chrome in Desktop
      Mode first): its sticks, buttons, and touchscreen, and the 1280×800
      screen with the browser's bar. Today the d-pad steers and the left
      stick doesn't; find out first whether Chrome sees a gamepad at all. A
      non-Steam-game launcher is not planned.

**PR 9.2: Player kart ownership and publishing**

- [ ] Role-aware player kart editor without admin or roster controls.
- [ ] Players create, edit, and save only their own private drafts.
- [ ] A racer kept in one browser that owns a kart can't be brought into
      another (PR 6.3): decide whether a merge moves its karts.
- [ ] Players assemble with Phase 7's CAD-style tools. Cables route only
      over a box chassis plate's top face, so first route them under the
      plate and around a round root (or keep players from those layouts).
- [ ] Unlockable assembly components: some parts are earned rather than
      open from the start. Debrief what unlocks them and which parts are
      locked (requested 2026-12-28).
- [ ] Players remix any published kart: the draft starts from that
      revision, and the published remix credits the original assembler and
      links its source revision. Decide whether a remix passes part of its
      royalty back to the original's assembler.
- [ ] Debrief speed-carrying drifts: a handbrake drift should flow on out of
      the corner, but sliding asphalt grip scrubs most of the speed. Options
      to weigh: a drift tire with lower sliding grip, a wheel-spin model, or
      an explicit assist (deferred from PR 4.2.6).
- [ ] Owners publish validated revisions immediately and unpublish their own
      karts while keeping history and attribution.
- [ ] Server-side ownership checks, validation, bounded text and parts,
      server-owned derivation, the approved part catalog, and publish rate
      limits. Guests cannot author or publish.
- [ ] Mark official vs. community karts with a server-owned field instead of
      relying on which admin saved first or on client-chosen IDs.
- [ ] Send `no-store` on every admin and profile response, cap JSON request
      sizes, and restrict or server-render thumbnail PNG chunks.

**PR 9.3: Community kart discovery, play, and safety**

- [ ] Public catalog that clearly separates official and community karts.
- [ ] Anyone can race any published community kart in casual modes.
- [ ] Players can bring a published community kart into a private room.
- [ ] Decide how community karts earn points: they race casually and never
      reach a leaderboard, so under PR 7.3's scores their assemblers earn
      nothing. Scores count only official karts' shares today, so a
      community kart's share must go to its assembler's score. Also decide
      how the royalty splits once part engineers share it, and how a share
      too small to split rounds.
- [ ] Public racer pages, linked from the score board, and each score
      board row split into racing and royalties. Kart cards show what a
      community kart has earned its assembler.
- [ ] Admins feature or safety-unpublish karts without changing stats,
      eligibility, history, or audit data. Unpublished karts leave discovery
      and guest play.

**PR 9.4: Structural joints and forgiving breakage**

- [ ] Research and approve the damage standard and its PlayCanvas/Ammo mapping
      first.
- [ ] Add versioned joints between parts to the kart document without breaking
      older revisions, validate structural coherence, and upgrade the three
      official karts the same way.
- [ ] Derive joint strength from part roles, mass, geometry, and placement.
- [ ] Derive impact severity from mass, contact velocity, contact normal, and
      angle of attack. Severe wall, obstacle, or fall impacts detach parts
      deterministically.
- [ ] Ordinary contact stays forgiving, and the kart always keeps a drivable
      core.
- [ ] Sync joint damage and detached parts through the Phase 6 authority,
      including contact that coincides with an environment impact, with no
      duplicate damage or diverging detached parts.

**Done when:**

- Players can create, publish, revise, and unpublish only their own karts;
  cross-owner and admin-only actions are blocked.
- Guests can race a published community kart, and community karts cannot reach
  the solo leaderboard.
- A race stays bound to the kart revision it started with.
- A remix credits its source kart's assembler and keeps its source revision.
- Glancing hits, direct hits, scraping, repeated small hits, and falls behave
  forgivingly, detached parts clean up correctly on reset and race finish,
  and damage stays in sync in rooms under latency and disconnects.

Not in this phase: external assets, marketplace behavior, collaborative editing,
comments, and leaderboard eligibility for community karts.

### Phase 10: Third Official Course

**Goal:** a third official course, in a city, after Phase 8's town.

- [ ] Debrief its site, route, and layout at kart scale before building.
- [ ] Show lower gravity: Phase 8's course races at 1 g. Gravity falls with
      distance from the axis: the end-cap terraces top out at 0.7 R (about
      0.7 g), so clearly low gravity means a course near the hub, and the
      placement rules in `docs/island-three.md`, which keep courses clear
      of the caps and the axis, must change.
- [ ] Stand in the Old Valley, with Falls View Park and Longeron Crossing,
      and build in its style, stacked to five storeys.

**Done when:** the third course is published, races two laps solo and in a
room, has its own leaderboard, and holds the phone budget.

### Phase 11: Community Courses

**Goal:** players publish, discover, race, and curate courses with no approval
queue.

Reuse the existing course document, revisions, and editor. No second format or
editor. The Starter Course (`rough-course`) is the template new community
courses start from.

**PR 11.1: Player course ownership and publishing**

- [ ] Role-aware player course editor without admin-only controls.
- [ ] Players create, edit, and save only their own private drafts.
- [ ] A racer kept in one browser that owns a course can't be brought into
      another (PR 6.3): decide whether a merge moves its courses.
- [ ] Owners publish validated revisions immediately and unpublish their own
      courses while keeping history, attribution, and past race identity.
- [ ] Server-side ownership checks, validation, bounded text, and publish rate
      limits. Guests cannot author or publish.
- [ ] A per-course budget for generated geometry: elbows, handwheels, bevels,
      signs, and timber each build their own mesh, so 5,000 of them could
      exhaust a phone.
- [ ] Let authors create what the seeds use: crowd barriers, signs, bevels,
      handwheels, elbows, bicycles, and a clearing's footprint have no
      preset or inspector field yet, and the editor cannot duplicate.

**PR 11.2: Public course discovery and play**

- [ ] Public catalog separating the official courses from community courses,
      with featured, popular, and new views.
- [ ] Anyone can launch a published course, and each race records the course ID
      and publication revision.
- [ ] A host can pick a published community course for a private room.

**PR 11.3: Ranking, featuring, and safety**

- [ ] One reversible thumbs-up per player per course. No downvotes or star
      ratings.
- [ ] Admin featuring stays separate from thumbs-up counts and ranking.
- [ ] Admins safety-unpublish courses without deleting history or audit data.
      Unpublished courses leave discovery and guest play.

**Done when:** players can manage only their own courses, publishing needs no
approval, races stay bound to their starting revision, featured, popular, and
new views stay distinct, and authoring and discovery work on narrow screens.

Not in this phase: custom course assets, collaborative editing, comments, and
course-specific ghosts or leaderboards.

### Phase 12: Public Demo Polish

**Goal:** make it ready to share.

- [ ] Controller polish.
- [ ] Mobile performance pass.
- [ ] Lobby polish, onboarding copy, and UI clarity, including a controls
      screen: no page explains the keys and buttons (Shift, R, C, or the
      controller's), and only wide screens show a few keys in the race.
- [ ] Final visual pass against the Titan Racers site.
- [ ] Ambience left from Phase 4: machinery at Falls View Park's valve and
      junction kits, and sprinkler or drip irrigation over the nursery rows,
      within the phone budget.
- [ ] Loose ends from Phase 4: the junction chamber's valve risers have no
      collision, and tests fail on `main` on the lead's server under
      software WebGL: four in `home.spec` ("keeps a late thumbnail fallback
      isolated from race startup", "keeps the drive cursor hidden and
      restores it while paused", "recovers a lost WebGL context into an
      explicit pause…", and "navigates guest menus end-to-end with a
      standard controller snapshot") and two in `gameplay-telemetry.spec`
      ("flushes one coarse health summary…" and "reports ordered run
      milestones…", which time out clicking Exit). Three more in
      `home.spec` failed there in Phase 6, on `main` too: "releases a
      thumbnail pause when home unmounts during queue drain", "keeps the
      rough-race HUD clear of mobile utilities", and "launches the slowest
      and fastest karts off the levee kicker onto the crest". "races
      Falls View Park as the solo course through two laps" timed out
      there in PR 6.11, on `main` too. Serial groups skip the tests after
      a failure, so fix these first.
- [ ] The next four-player room test's logs (Cloudflare Workers Logs)
      confirm whether karts still turn see-through after PR 6.12's fix for
      doubled draws.
- [ ] Before any shared room link (Phase 6's integration review): Workers
      Paid, a rate limit on the room token route, and rooms on the custom
      domain behind a rate-limiting rule, so a script can't spend the
      day's room budget.
- [ ] Left from Phase 6's integration review:
      - security: removing a login method needs a recent session when
        another remains; prune old rows from `rate_limits`; send
        `/room/[code]` to analytics without the code; admin routes log only
        an error's name and code;
      - rooms: a Try again button on "Refresh to…" messages; "(left)" for
        screen readers in the standings; say a race ended while you were
        reconnecting rather than that it was called off; one Back label;
      - accounts: an "Already have an account?" sign-in from a mistaken
        Continue anonymously, and passkey and wallet sign-in for admins;
      - cleanup: one copy of the room code's vector and quaternion helpers,
        and one Node room test client;
      - tests: a second race in the same room, a kart pinned against a
        wall, and the 9 ms contact step on the iPhone.
- [ ] The main site's own newsletter list, replacing the RaidGuild Forge's
      (PR 6.10): a subscriber table, confirmation emails, and an email
      provider, collecting only an email address.
- [ ] Analytics review: confirm we can measure time to first race, race start
      and completion, replays, room joins, shares, login after a race,
      leaderboard submissions, community publishing and play, thumbs-ups,
      controller use, and where players drop off.

When Demo v1 is accepted, delete this plan.

# Multiplayer Rooms System

**Maturity:** Validated (PRs 6.4–6.6, 2026-11-07; doors, PR 6.9; loose
things, PR 8.6.1).

## Purpose And Scope

How Titan Racers runs multiplayer: private rooms of 2–4 on a published
course the host chooses, following the [rooms standard](../../game-concepts/multiplayer-rooms/README.md)
on [Cloudflare Durable Objects](../../tools/cloudflare-durable-objects/README.md).
It owns join tokens, the room server, the room rules and protocol, the
lobby and room race, kart-to-kart contact by the
[contact standard](../../game-concepts/kart-to-kart-contact/README.md), and
what a finished room race stores.

## Source Ownership

- `src/game/room/room-protocol.ts`: the wire protocol and its version, close
  codes, room codes, limits and deadlines, and the result report's shape.
- `src/game/room/room-rules.ts`: the transport-free rules, from room state
  and an event to the next state, the snapshot to broadcast, and any
  report, including the check on each kart state.
- `src/game/room/room-course.ts`: the course a room checks states against,
  built from the course document for join tokens, and the grid slots.
- `src/game/race/race-verification.ts`: the run check's step,
  `checkRaceStep`, shared by solo runs and rooms.
- `src/game/room/room-signing.ts`: Web Crypto HMAC for join tokens,
  signed courses, per-room account keys, and signed reports, shared by Node
  and the Worker.
- `src/game/room/room-clock.ts`: the client's estimate of the room's clock.
- `src/game/room/room-connection.ts`: the page's WebSocket client, which
  reconnects and resends what the room missed.
- `src/game/room/room-race.ts`: the canvas's view of its room and opponent
  tracks; `src/game/room/opponent-motion.ts`: how each opponent is drawn
  from its states, and its present estimate for contact;
  `src/game/audio/remote-motor-voice.ts`: how each is heard.
- `src/game/room/kart-contact.ts`: the contact resolver the page and the
  room share (each kart's contact box from its snapshot, the swept test,
  and the two-body impulse); `src/game/room/page-contacts.ts`: a page's
  answers to its own kart's touches, the room records it fills in, and who
  is out of touch; `src/game/room/room-contacts.ts`: the room's one record
  per touch, in memory.
- `src/game/room/room-doors.ts`: when a page opens a door another's kart
  opened (protocol 4; see [course interactables](../course-interactables/README.md)).
- `src/game/room/room-things.ts`: the room's one record per loose thing,
  in memory, with its checks and hand-ons; `src/game/room/page-things.ts`:
  a page's book of them, whose each is and where (protocol 7).
- `src/game/room/road-line.ts`: where karts are once they may drive through
  the pipe into the other course; `src/game/room/rival-look.ts`: how each is
  then drawn; `src/game/room/room-loose-things.ts`: the loose things' bodies
  on a page, and what becomes of them while it is away.
- `scripts/room-racers.ts` (`pnpm rooms:racers`): local guest racers that
  drive the gate line, for QA.
- `room-server/`: the Worker and the `Room` Durable Object, transport only,
  with `wrangler.jsonc` (local defaults and a `production` environment).
- `src/game/room/room-log.ts`: the room server's log lines, from its
  changes of state and each kart going out of touch and back.
- `src/app/api/rooms/[code]/token/route.ts` and `src/server/room-races.ts`:
  issuing join tokens; `src/app/api/rooms/[code]/course/route.ts`: signing
  the host's choice of course; `src/app/api/rooms/results/route.ts`: storing
  reports in `room_races` and `room_race_entries` (migration 0029).
- `src/app/room/[code]/page.tsx` and `src/components/room-play.tsx`: the
  lobby (with the code, a QR code of the room link, and Copy room link),
  the race view, and results. Home's Multiplayer step
  (`HomeRoomStep` in `src/components/home-steps.tsx`) creates a room or
  joins one by its code.
- `src/components/site-analytics.tsx`: page views of a room reach Vercel
  Analytics as `/room/[code]`, without the code, since the code lets anyone
  in.
- `src/components/solo-time-trial-canvas.tsx`, its `room` prop: the grid
  slot, the countdown and clock, kart states, drawing opponents, each
  step's contacts (`stepKartContacts`), and loose things (`roomThings`).
- `src/server/admin-overview-repository.ts`: the dashboard's room counts.
- Operations (secrets, local dev, deploy order):
  [`docs/database-operations.md`](../../../docs/database-operations.md#private-rooms).

## Behavior And Invariants

- A room exists while someone is in it. Its first join, or the first after
  it empties, opens it on the default course (Falls View Park; gates, reset
  points, and grid, from that join's token, rounded to micrometres) and
  fixes its physics and protocol versions. A join on another protocol or
  physics version is refused with "refresh"; every joiner races the room's
  course revision, whatever course its token carries. Its storage is
  deleted 10 minutes after it empties and any report is delivered.
- The host chooses the course in the lobby (protocol 6), from the courses
  offered (`/api/courses`); guests see only the room's. Pressing one asks
  the app for a signed course (`POST /api/rooms/[code]/course`, no sign-in
  needed): the course's latest published revision and its room course,
  signed under a purpose of its own, naming the room, for 60 s. The app
  refuses a course that isn't listed, was never published (rooms race only
  published courses, in development too, since only their results are
  stored), or has over 16 checkpoints or 4 doors. The page sends it as
  `choose_course`; the room checks host and lobby, then the signature,
  then (after that wait) host, lobby, and room code again on the room as it
  is then. A change clears everyone's ready mark, so all choose a kart
  again (their last stays remembered); the same course changes nothing. A
  bad or expired one is ignored without closing the socket. The course
  stays for later races, and a new host may change it. The page marks
  the chosen card only from the room's snapshot.
- A room code is 5 characters from a 31-character alphabet with no 0/O or
  1/I/L, about 28.6 million codes, shown in capitals and typed in either
  case. Each token says why its page joins (protocol 5): `new` (Create
  room, `?join=new`) is refused `taken` if anyone holds a seat, even one
  held for a dropped player, and the page quietly picks another code;
  `code` (a typed code, `?join=code`) is refused `empty` if no one is in;
  `link` (a link, a QR code, or any rejoin after the first welcome) opens
  or joins. A reload before the room lets the page in joins as it was
  asked again; after, as `link`. A page whose key already holds a seat retakes
  it whatever it joins with. The page keeps `?join=` in its address until
  the room lets it in, then shows the plain room link. A `new` join tells
  a guesser whether a code is in use, unseen by the room; the join limit
  below keeps that as slow as guessing by link.
- The Worker allows each address (an IPv6 address by its /64) 120 join
  attempts a minute, enough for a venue's phones sharing one address, with
  Cloudflare's rate-limiting binding `JOINS` declared in
  `room-server/wrangler.jsonc`, and refuses the rest `busy` ("Too many
  tries to join"). The limit comes before the token, so a page already in
  the room is refused too; it keeps trying while its seat is held, then
  gives up after about 40 s. The count is per Cloudflare location and
  approximate. Locally every page comes from 127.0.0.1, so they share one
  limit.
- The app signs a 60-second token per connection; a token, or a signed
  course, whose course would pass 13 KB can't host rooms. A signed-in account,
  including one kept only in a browser, joins with an HMAC of the room code
  and its ID, so a second tab takes the same seat and the room server never
  sees the ID. A guest's key is an HMAC of the room code and a random seat
  secret its page holds in memory, so the page retakes its seat when it
  reconnects and a reload is a new guest; without a secret, the key is
  random. The Worker checks the
  origin, the join limit, the token, its room, and its protocol version
  before anything reaches the room's object.
- The room server owns membership, host (the longest-present connected
  player), readiness, the start, gates, finishes, places, and the end;
  clients simulate only their own kart, and predict their own gates and
  finish for the HUD. Every event first applies any deadline already
  passed, and one alarm wakes the room for the next, for a deadline or a
  connection about to count as silent. A message that changes nothing
  writes nothing. A socket may send a burst of 600 frames, refilled at 60 a
  second (a page sends about 32), and 20 messages that change the room
  (`choose_course` among them), refilled at 5 a second; past either it is
  closed. A client frame may be 24,576 characters (protocol 7: a state
  with every loose thing moving is about 17 KB, and a signed course at
  most 13,248 characters); a longer one closes the socket.
- A close with code 1000 (Leave room, or leaving the page) frees a seat at
  once; any other close, or 5 s of silence while racing (30 s otherwise),
  holds it for 30 s as away: shown as reconnecting, not hosting, and left
  out of a race that starts meanwhile. Past the hold the seat is given up,
  as leaving would. A rejoin's welcome names the race time of the last
  state the room accepted; the page resends the rest in batches, holding
  live states until then, and says again that it loaded or sat out its
  race, so a finish during the outage keeps its own time. Each socket's
  last-heard time lives in its attachment, so silence outlives
  hibernation. The page reconnects by itself, one attempt at a time,
  treats an unanswered ping as a drop (sooner while racing, never judging
  when its own check ran late), checks at once on becoming visible, and
  closes on a Chrome freeze to reconnect on resume. A page that can't race
  (its course or kart failed, or it reloaded into a race under way) sends
  `sit_out`, which drops it from the race at once.
- Clients keep the room's clock from pings (every second from a race's
  start, 20 s between races so the room can hibernate), keeping the
  quietest sample with an age penalty. Each frame reads it at the frame's
  own timestamp and charges any lag over 50 ms to the race clock, so time
  lost to a late start, a stall, or a pause counts, as the room's does.
- Each kart state is one fixed step's pose, with its race time and
  velocity. The room checks it against the kart's last accepted state by
  solo's run check (`checkRaceStep`); the first against its grid slot, as
  far as the speed cap reaches in its race time. No state's race time may
  run more than 250 ms ahead of the room's clock; one may lag it, as a
  resend does. The step that crosses a gate also carries where the kart was
  the step before, so the room checks the crossing the race did, and a
  crossing between two accepted states counts too, so one refused state
  doesn't end a race. The finish's state carries the result's time, which
  is the room's. A state that fails is neither counted nor relayed. The
  last accepted state is stored only with a reset or a gate, so after a
  restart the check runs from an older one, which only loosens it.
- States go out 30 times a second after a fixed step, plus one at each
  gate; a paused kart sends none. They are never stored. Each carries the
  kart's velocity and spin, and `o` while its page judges its own round
  trip too slow to answer a contact (protocol 3). Opponents are drawn
  through a jitter buffer (`opponent-motion.ts`), without physics, but
  within about 3 m of the player at its present estimate, easing back to
  the buffer by 8 m; each casts the player's contact shadow and is heard
  from the camera (`remote-motor-voice.ts`), staged as the player's own
  motor.
- Contact (PR 6.6): each fixed step, before physics, the page sweeps its
  own kart against each opponent's present estimate (its newest state
  carried on by its velocity and spin, plus pushes this kart gave it),
  applies its own share of the impulse, and carries the other's share. The
  room finds each touch in the live states it accepts, within the 5 mm
  slop, resolves it from the motion it saw bring each kart in, and sends
  both pages one `contact` record; a page that didn't answer it applies its
  share once, within 500 ms. A kart out of touch (states late or silent,
  `o`, just reset, finished, or its own states 250 ms apart) is drawn in
  the ghost material and touches nothing until clear. Touches knock like
  metal; `?perf=1` counts touching steps, fills, and the slowest step. The
  room keeps records in memory only, so a restart mid-race may record a
  touch in progress twice.
- Doors (protocol 4): the token's course carries each door's closed
  centre (at most four). A page sends `open` when its kart first opens a
  door past 1°; the room keeps the race's first claim per door from a racing kart
  whose last accepted state was within 1.5 m, and the snapshot lists the
  race's openings. Other pages swing the door once the opener is drawn
  reaching it, or open it at rest when the opening is long past.
- Loose things (protocol 7; see
  [course interactables](../../game-concepts/course-interactables/README.md#loose-things)):
  the signed course lists each loose thing's start, at most 128, numbered
  in the document's order. On a page a thing is at rest and no one's, its
  own, or a rival's.
  - A page takes a resting thing that its kart, its tires, or its own
    moving things set moving, and a rival's thing its kart or tires touch,
    one count up. Awake is not enough: Bullet wakes a thing a kart only
    passes close to, so a take needs it faster than a thing may sleep at.
    The page simulates the thing and lists it on every live state until
    it sleeps, then once more without motion.
  - The room accepts a take from a racing kart when the kart, or a thing
    it has moving, is within 1.5 m (plus a quarter second of the thing's
    speed). It refuses a stale count or a thing over 60 m/s and answers
    with its record. The first claim to reach it wins. Accepted reports go
    out with the state; a resent batch carries none.
  - A rival's thing is placed each step from its owner's reports, at the
    race time its owner's kart is drawn at. It meets only this page's kart
    and tires and takes no gravity here. Each rival drawn is a box that
    only this page's own moving things meet.
  - A `things` record from the room always wins: for a thing its owner
    left out (at rest), for one handed on, and, with `whole`, for every
    thing as a page rejoins its race, so things it moved while cut off go
    back (it lists none until that list arrives). The room hands a moving
    thing to the nearest racer heard within 500 ms when its owner
    finishes, leaves, drops, or goes quiet that long; with no one, it
    rests where it was.
  - A finished kart passes through things. The room keeps records in
    memory only, so a restart mid-race puts every thing back.
- The other course ([back road](../back-road/README.md)): the room knows
  only its own course's coordinates and is unchanged by the pipe. Every page
  sends its kart's place on one road line: the room's course, the pipe
  squeezed into the 18 m between its mouths, then the other course set
  rigidly beyond.
  - A rival in the course this page's kart is not on is not drawn; from
    outside, one in the pipe is drawn for its first stretch only. Karts pass
    through each other in the pipe (`KNOCKS_IN_PIPE`).
  - A rival nearing the mouth opens the screen on a page that is not ready,
    unless nothing has been heard from it for 1 s; the bars still stop that
    page's own kart.
  - The room's doors and loose things are its own course's; the other's are
    each page's own. A Reset across goes to the room as a plain move, once
    its pace allows.
- Nothing the room server imports from `src/game/room/` may import a course
  file, types included: it is compiled without the browser's types.
  `pnpm typecheck` has three steps, and only the third
  (`tsc -p room-server`) catches it.
- A resent batch is checked state by state but stored once, spending one
  write from its own allowance (a burst of 60, refilled at 2 a second, a
  30 s outage's worth), not the live one; others are sent only its states
  within 500 ms of the room's clock, in order, so a reset among them still
  snaps. The finishing state goes twice, half a second apart, so a refused
  one still counts.
- The room server logs seats, races, and each kart going out of touch
  (with why) and back, at most 40 such lines a seat a race, naming seats
  and races by the room's IDs only
  ([operations](../../../docs/database-operations.md#private-rooms)).
- Rooms run on the Free plan; four players send about 128 messages a
  second, which Free may count one by one (see [Cloudflare Durable
  Objects](../../tools/cloudflare-durable-objects/README.md) for billing).
- `?net=delay,jitter` (ms) holds back opponents' states and the room's
  contact records and loose-thing records on this page, in order, so they
  bunch, to try the motion on a bad connection; `?perf=1` adds how many
  opponent frames ran past their newest state, and the longest delay.
- A race is entered only before it has a start time; a reload mid-race
  sits it out and waits in the lobby. The canvas hides its solo finish,
  stops once the race is over, and the room page shows each race's results
  as first seen.
  Finishers place by time, everyone else by gates passed, then by the race
  time of their last, whether or not they left.
- A finished race is reported once, signed, and stored once by race ID,
  without account IDs or usernames. The app refuses reports for course or
  kart revisions never published; the room server retries only server
  errors, 408, and 429. Room races never touch leaderboards, ghosts, run
  tickets, or run summaries.

## Known Limits

- A reload is a new visit: it doesn't resume a race, even with the seat.
- Contact keeps its [standard's known limits](../../game-concepts/kart-to-kart-contact/README.md#known-limits).
- Each touch is one box per kart, the hull to the wheel guard's top: a
  graze under about a millimetre can go unseen, and a hard angled hit
  briefly sinks a centimetre or two in free flight.
- The test racers (`pnpm rooms:racers`) are pushed only by the room's
  records, a round trip late, so they feel heavier than a player.
- Opponents are drawn with this page's version of their kart, so across a
  kart republish one can look like its other version, or not appear.
- Two moving loose things of different owners pass through each other.
  A thing the room rests with no racer to hand it to stays where it was,
  in the air or not.
- A rival far ahead in the pipe steps back when this page's pipe is
  lengthened, up to about 11 m at the far mouth.
- No public matchmaking or room leaderboard.

## Verification

- `tests/opponent-motion.spec.ts`: the jitter buffer, guesses and their
  blend, resets, clock jumps, and stalls, and the present estimate and
  near drawing; `tests/remote-motor-voice.spec.ts`: how an opponent is
  heard; `tests/room-connection.spec.ts`: the page's reconnect, resend,
  repeated `loaded`, judgment of its own round trip, and the records it
  keeps, against a fake socket.
- `tests/kart-contact.spec.ts`: the resolver; `tests/room-contacts.spec.ts`:
  the room's one record per touch; `tests/page-contacts.spec.ts`: a page's
  answers and out-of-touch rules, and two pages simulated through the
  room's tracker.
- `tests/room-rules.spec.ts`, `tests/room-signing.spec.ts`,
  `tests/room-clock.spec.ts`, and the room tests in
  `tests/race-session.spec.ts`: pure rules, state checks, signing, the
  token's course and grid, clocks, and the room's log lines (with no
  account in them; out and back, with why, in `tests/room-contacts.spec.ts`) (`tests/support/room-course.ts` is a
  straight test course).
- `tests/room-server.spec.ts`: Node clients against `wrangler dev`
  (`tests/support/room-server.ts`), including a held seat, its resend,
  silent connections in a race and in a sleeping lobby, and a host's signed
  Longeron Crossing in one frame.
- `tests/rooms.spec.ts`: the token, course, and results routes against
  Postgres.
- `tests/longeron-crossing.spec.ts`: a room's four grid slots on
  Longeron Crossing stand on open pavement, behind the start line.
- `tests/room-race.spec.ts`: a host changes the course and a guest's kart
  is no longer marked; two browsers race one room on one clock,
  crossing gates no faster than the room's check allows, the guest losing
  its connection for a lap gate (`page.routeWebSocket`), and the host
  hearing the guest; and a page pushed at once by a Node rival, with a
  missed touch's record pushed once.
- `tests/room-doors.spec.ts` and the room door tests in
  `tests/room-rules.spec.ts`, `tests/room-connection.spec.ts`, and
  `tests/room-race.spec.ts`: door openings in a room.
- `tests/room-things.spec.ts`: the room's record of each loose thing
  (takes, ties, refusals, rest, hand-ons, frame sizes);
  `tests/page-things.spec.ts`: a page's book (take, rest, giving way, the
  room's records, sampling a rival's thing); the roles and the rival box
  against real Ammo in `tests/course-loose-objects.spec.ts`; and the
  relay, a refusal, a hand-on, and the whole list in
  `tests/room-server.spec.ts`. In `tests/room-race.spec.ts` a page's kart
  knocks a thing and a Node rival hears it move and rest, and the page
  shows a rival's thing where its reports put it. Two real pages over one
  thing is a two-device check.
- `tests/room-road-line.spec.ts`, `tests/room-rival-look.spec.ts`, and
  `tests/room-other-course.spec.ts`: a room across the pipe, against the
  room's own checks.
- `tests/admin-overview.spec.ts`: the dashboard's room counts.

## Related

- [Multiplayer rooms standard](../../game-concepts/multiplayer-rooms/README.md)
- [Cloudflare Durable Objects](../../tools/cloudflare-durable-objects/README.md)
- [Race progression](../race-progression/README.md)
- [Ghosts](../ghosts/README.md): the playback opponents reuse.
- [Kart-to-kart contact standard](../../game-concepts/kart-to-kart-contact/README.md)

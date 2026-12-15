# Database And Authentication Operations

PR 2.3.2 uses Drizzle-managed Postgres migrations, Better Auth sessions, Google
OAuth identities, database-backed application roles, and immutable course
revisions. PR 3.2 adds immutable kart revisions through the same foundation.
This document owns the operational workflow; it must not contain real
credentials, personal email addresses, or production connection strings.

## Local Postgres

Copy `.env.example` to the ignored `.env` file, then start the isolated local
database and apply every committed migration:

```bash
docker compose up -d postgres
corepack pnpm db:migrate
```

The repository container listens on `127.0.0.1:55432` to avoid colliding with
other local Postgres services. `DATABASE_MIGRATION_URL` may remain empty
locally; Drizzle then uses `DATABASE_URL`.

Generate migrations only while intentionally changing `src/db/schema.ts`:

```bash
corepack pnpm db:generate
corepack pnpm db:check
```

Generated SQL and Drizzle metadata are version-controlled and reviewed. Do not
use `drizzle-kit push` against shared or production databases.

Course publication adds an append-only `course_publications` table with a
database-level immutable trigger and a composite reference to an existing saved
course revision. Apply and rehearse that migration through the same reviewed
workflow; do not manually update publication history or simulate publishing by
changing draft rows.

PR 3.2 kart persistence adds player-owned `karts`, immutable `kart_revisions`, and
append-only `kart_publication_events`. The application derives and hashes the
physical snapshot before inserting a revision; operators must not manually edit
source documents, resolved evidence, hashes, or publication history. Rehearse
the complete migration chain against a fresh local database because the kart
publication foreign key depends on the composite revision key created in the
same migration.

PR 3.5 adds `kart_revision_thumbnails` as an immutable one-to-one attachment to
an existing kart revision. Each row contains one bounded PNG, its SHA-256 hash,
the renderer version, and opaque generator attribution. Public delivery still
resolves the current publication before loading an image; operators must not
copy thumbnails between revisions, replace stored bytes, or infer publication
from the presence of an image. Apply the migration before deploying code that
captures thumbnails. Existing revisions remain valid and use exact local
rendering until a later save or an explicit future backfill creates an image.

PR 4.1.3 (`0014`) keys thumbnails by revision and renderer version, so a
renderer change adds an image beside the older ones instead of replacing them.
Rows stay append-only, and only the current renderer version is served. After
migrating and deploying a renderer change, open `/admin/karts` once as an
admin: it captures any missing current-version images for each official kart's
latest and published revisions. `0014` is roll-forward only: code from before
it looks up thumbnails by revision alone and could serve an older render.

PR 2.5.1 adds the typed `gameplay_runs` summary table through the same migration
workflow. Guest rows are anonymous and carry permanent guest attribution
separately from the nullable account foreign key. Database constraints and
triggers enforce well-formed, immutable race identity, valid lifecycle order, immutable attribution,
and frozen terminal summaries while still allowing an authenticated account
link to be erased on deletion. The table must never be populated with raw input,
per-frame movement, IP addresses, user agents, or arbitrary metadata. The
protected dashboard reads aggregates only; ordinary operators should not query
individual run IDs or add ad hoc identifying fields.

PR 2.5.2 adds two bounded nonnegative totals to that same row:
`automatic_pause_count` and `discarded_time_ms`. Hidden-document and terminal
updates only increase those totals, and the terminal immutability trigger covers
both columns. They answer whether active runs needed browser-lifecycle safety
pauses and whether the fixed-step overload guard discarded active simulation
time. Do not derive or add frame timelines, viewport dimensions, device or GPU
details, exception text, or stack traces.

Migration `0015` adds nullable `gameplay_runs.physics_version` with an immutable
update guard. Existing rows remain null; version-one client starts also insert
null. New starts pin the allowlisted client physics version. Apply the additive
migration before deploying the versioned writer. This does not rewrite course
revisions: adopting the v3 sandbox seed separately appends a new rough-course
draft through the guarded seed reset, which an admin then publishes.

Migration `0016` widens the known-course check on `gameplay_runs.course_id`
to the official courses, `rough-course` and `agricultural-zone`. Existing rows
already satisfy it. Apply it before deploying the build that races
`agricultural-zone`, or the database rejects those runs' telemetry (racing is
unaffected). It is forward-only: restoring the old check first requires
removing or remapping `agricultural-zone` rows.

Migration `0017` adds `falls-view-park`, the time trial's ID from PR 4.3.4,
to that check and keeps `agricultural-zone`: earlier runs keep their ID, and
clients still on the older build keep sending it. Apply it before deploying
the build that races `falls-view-park`. The new ID starts with no saved
revision, so players race its bundled seed until an admin opens it from the
course roster, selects **Initialize seed course**, and publishes it. Any
`agricultural-zone` revisions and runs stay as history, but the editor no
longer lists the course and the telemetry dashboard shows only
`falls-view-park` runs. Rolling the code back is safe, since the check only
widened; restoring the `0016` check first requires removing or remapping
`falls-view-park` rows.

Migration `0018` (PR 5.1) records what each run raced: nullable
`course_revision`, `kart_id`, `kart_revision`, and `race_again`, filled by
version-three starts, and drops the known-course check. The server now accepts
a version-three start only for a revision that was published at some point, or
for a bundled official course or kart when the revision is null; version-one
and version-two starts still name a course from a fixed list. A trigger makes
`course_id` and the new columns immutable on every row, open or finished.
Existing rows stay null. Apply it before deploying the build that sends
version-three starts, or their telemetry is lost until it runs (racing is
unaffected). It is forward-only: restoring the known-course check first
requires removing rows for other courses, which the trigger also stops from
being remapped.

Migration `0019` (PR 5.1) adds nullable `gameplay_runs.ghost`, which ghost a
version-three run raced (`none` or `own_best`), and adds it to the immutable
race identity. Apply it with `0018`, before deploying the build that sends it.
To roll back code, keep the column: earlier builds ignore it. Dropping it first
needs `0018`'s version of `prevent_gameplay_run_race_identity_changes`
restored, since `0019` replaced that trigger function to read `ghost`, and
every later run update would otherwise fail.

Migration `0020` (PR 5.2) adds `wallet_addresses`, the SIWE plugin's wallet
rows: one per address, unique across racers, deleted with their user. It also
allows one Google account per racer and adds triggers that refuse new
sessions, logins, and wallets for an anonymized racer. Apply it before deploying the build with
wallet login, or wallet sign-in and linking fail (Google login is unaffected).
To roll back code, keep the migration: earlier builds ignore it, but racers who
signed up with a wallet cannot sign in.

Migration `0021` (PR 5.3) adds `leaderboards`, `race_results`, and
`board_bests` (with each racer's best ghost). Results are immutable, and
triggers refuse new results or bests for an anonymized racer. Apply it before
deploying the build that submits runs, or submissions and anonymization fail.
To roll back code, keep the tables: earlier builds ignore them, but their
anonymization leaves bests behind, so re-run any anonymization done meanwhile
with a current build.

Migration `0022` (PR 5.3) lets a run summary record `course_best` as the
ghost it raced. Apply it with `0021`, before deploying the build that sends
it, or those starts are refused (racing is unaffected). To roll back code,
keep it: earlier builds never send the new value.

Courses are saved as schema version sixteen (modelled objects, from
PR 8.8.2); earlier rows load unchanged, with no
migration. A build from before a course's version cannot read it: rolling the
code back after a save breaks the editor and the published-course route for
that course, though players fall back to the bundled course. A page left
open across a deploy that raises the version falls back the same way until
it reloads, since the route serves every course in the new version: its
solo races are unranked and it sits out a room's race. That holds for
version sixteen (before PR 8.8.2), version fifteen (the kit's house rows,
before PR 8.7), version fourteen (loose things and
spheres, before PR 8.5.4), version thirteen (park furniture and
planting, before PR 6.11), version twelve (doors and the parts they
carry, posters, and 24 indoor lamps, before PR 6.9), version eleven (kits, kerbs, bevels, signs,
and elbow collision, before PR 4.4.8), version ten (a course's clearing, before PR
4.4.7), version nine (street lamps, before PR 4.4.6), version eight (water,
concrete, gravel, work lamps, and parked bicycles, before PR 4.4.4), version
seven (planted beds, hedges, and twelve floodlights, before PR 4.4.3), version
six (before PR 4.4.2), version five (course lamps and mirror angles up to 90°,
before PR 4.3.5), and more than four lamps (before PR 4.4.1). Editors from
before PR 4.4.8 also refuse courses of more than 1,000 objects, and Falls View
Park's seed has 1,616.

PR 8.8.3 kept version sixteen but added to what it may hold: more models and
kit pieces, parts, the `earth` and `sand` finishes, `surface.sand@1`, and
`door.wicket-gate@1`. Longeron Crossing uses each of these. A build from
before that PR writes version sixteen too, but cannot read such a course. So
deploy the app before publishing the course, and expect a page left open
across that deploy, or a rollback after the publish, to behave as above. The
sizes in `COURSE_MODELS` are part of every published course: a change to one
stops each stored revision that names the model from loading. Give a new
size a new model name.

A database serves its existing `rough-course` revision, not the walled
Starter Course seed, until the guarded seed reset below appends the seed and
an admin publishes it.

## Google OAuth

Create a Google OAuth web client and configure these redirect URIs:

- local: `http://localhost:3000/api/auth/callback/google`
- production: `https://play.titanracers.com/api/auth/callback/google`

Set `BETTER_AUTH_URL` to the matching origin and store the Google client ID,
client secret, Better Auth secret, and database URLs only in ignored local or
host-managed environment variables.

Titan Racers uses Google only to establish identity and does not call Google
APIs, so access, refresh, and ID tokens are discarded before account data is
stored. A signed-in racer can link Google from the profile, but a matching
email never links accounts: only a linked Google provider subject resolves an
existing canonical application user. After a racer unlinks Google, signing in
with it is refused if their account email is that Google email, and otherwise
creates a new racer; either way, they sign in another way and link Google
again.

PR 2.3.2 deliberately adds no login UI. For operational verification before
PR 2.3.3,
run this from the browser console on the same app origin so the OAuth state
cookie remains in that browser:

```js
const response = await fetch("/api/auth/sign-in/social", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ provider: "google", callbackURL: "/" }),
});
const { url } = await response.json();
location.assign(url);
```

## Wallet Login

Wallet login needs no keys or environment variables; the
[identity system](../skills/project-systems/identity-course-persistence/README.md)
describes how it works. The plugin creates a new racer, its wallet row, and its
login in separate writes. If a first sign-in stops before its wallet row is
written, that wallet keeps failing to sign in; anonymize the half-created
racer with `--email <address>@wallet.invalid` (lowercase, below), then sign in
again.

## Racers Kept In This Browser And Passkeys

Both need no keys or environment variables beyond `BETTER_AUTH_URL`; the
[identity system](../skills/project-systems/identity-course-persistence/README.md)
describes them. Passkeys belong to `BETTER_AUTH_URL`'s hostname
(`play.titanracers.com` in production): changing it locks out racers whose
only method is a passkey, and passkeys made on a QA host work only there.
Sign-in rate limits are counted in the `rate_limits` table in production only;
its rows hold client IPs, tied to no racer. After deploying, check its keys
start with real addresses rather than `no-trusted-ip`, which would mean the
host sent more than one address in `x-forwarded-for`.

## Private Rooms

Rooms run on a separate room server in `room-server/`, a Cloudflare Worker
with one Durable Object per room. It never touches Postgres; it reports each
finished race to `/api/rooms/results`, which stores it once in `room_races`
and `room_race_entries`. These rows name no account, so merges and
anonymization pass them by.

Migration `0031` (PR 8.2) lets `room_races.room_code` hold the 5-character
codes of room protocol 5 as well as the 10-character codes of earlier races.
Apply it before deploying the room server and the app, or a race reported
from a new room is refused. To roll back code, keep it: earlier builds only
ever send 10. Roll back the room server and the app together, with no room
racing: an earlier app refuses a 5-character report, and an earlier room
server drops a newer room's state, so a race report still waiting in a room
is lost.

- **Secret:** the app and the room server share `ROOM_SERVER_SECRET`, at
  least 32 random characters. Locally it goes in `.env` and in the
  gitignored `room-server/.dev.vars`; in production, in Vercel and with
  `pnpm exec wrangler secret put ROOM_SERVER_SECRET --config
  room-server/wrangler.jsonc --env production`.
- **Local:** `pnpm rooms:dev` runs the room server on `127.0.0.1:8787`
  without a Cloudflare account. Set `NEXT_PUBLIC_ROOM_SERVER_URL` to
  `ws://127.0.0.1:8787`; while it is unset, Multiplayer stays "Coming soon".
  `pnpm rooms:racers <room code> [1-3] [--app URL] [--origin URL]` adds up
  to three guest racers to a local room, for trying a full room alone:
  they pick a kart and drive the line through every gate, checked by the
  room like anyone else. It reads `ROOM_SERVER_SECRET` and refuses any room
  server but a local one.
- **Deploy order:** apply migrations, deploy the room server
  (`pnpm rooms:deploy`, with `CLOUDFLARE_API_TOKEN` and
  `CLOUDFLARE_ACCOUNT_ID`), then set the app's variables and deploy the app.
  The production room server serves
  `titan-racers-rooms-production.<account subdomain>.workers.dev`, so
  `NEXT_PUBLIC_ROOM_SERVER_URL` is that address with `wss://`, and it
  accepts pages from `play.titanracers.com` only. Serving
  `rooms.titanracers.com` instead needs the domain's DNS on Cloudflare: add
  it as a custom-domain route, keep `workers_dev` on while the app's
  variable changes, then turn it off. A deploy closes live races within about five
  minutes, so avoid deploying mid-race. A protocol change deploys the room
  server, then the app, back to back. With protocol 5 (PR 8.2), room links
  from before have 10 characters and no longer open: a tab left on one
  can't rejoin after the deploy (the token route answers 404, not the 409
  that says "The game has updated"), and reloading it shows the not-found
  page. Protocol 6 (PR 8.6), where a room's host chooses the course,
  deploys the same way, room server then app, back to back: rooms stored
  under 5 are closed, and a page left open on 5 is told to refresh.
  Protocol 7 (PR 8.6.1), where a room shares its loose things, deploys the
  same way. The room keeps loose things in memory only, so a deploy
  mid-race also puts every thing back where the course placed it. A room
  races only published courses, in development too.
- **Join limit:** the room server's `JOINS` rate-limiting binding
  ([how it counts](../skills/project-systems/multiplayer-rooms/README.md#behavior-and-invariants))
  needs no setup beyond deploying `wrangler.jsonc`. `pnpm rooms:dev`
  enforces it too, with every local page sharing 127.0.0.1, so heavy local
  testing can briefly see "Too many tries to join".
- **Logs:** the production room server keeps its own log lines in Workers
  Logs ([limits](../skills/tools/cloudflare-durable-objects/README.md#logs-2026-11-15)).
  Read them in the Cloudflare dashboard under Workers & Pages →
  `titan-racers-rooms-production` → Observability, filtering by `event`,
  `race`, or `seat`. Each line names a seat only as `p1`, `p2`, … and a race by its
  random ID: `joined`, `away`, `rejoined`, `left`, `closed` (with its close
  code), `silent`, `dropped`, `race_start`, `out` (a kart going out of
  touch, with `why`: `late`, `gap`, `page`, `reset`, `resend`, or
  `silent`), `in` (back, with how long it was out), and `race_end` (each
  entrant's outs by reason, time out for the outs that ended (and for a
  start that ran late), and refused
  live states). A kart's countdown and finish, out of touch in every race,
  aren't logged, nor is a finisher's repeated last state; a kart still out
  a quarter-second into the race logs its `in`. Cloudflare's
  per-request logs are off: a join's URL carries its token, and a race's
  messages would log thousands of lines. Locally, `pnpm rooms:dev` prints
  the same lines.

## First Admin Bootstrap

Google login authenticates an identity but does not grant administrative
access. After the intended operator has completed Google login once, grant the
database-backed admin role from a trusted machine:

```bash
corepack pnpm db:bootstrap-admin --email operator@example.com
```

The email is used only to locate the canonical application user for this
credentialed operation. It is not an authorization allowlist, is not stored in
configuration, and must never be committed. There is no public role-promotion
endpoint.

## Identity Anonymization

Course and kart revision attribution retain the opaque canonical application
user ID, but it must not make profile PII or provider credentials undeletable.
From a trusted machine, anonymize an account with:

```bash
corepack pnpm db:anonymize-user --email account@example.com
corepack pnpm db:anonymize-user --wallet 0x0000000000000000000000000000000000000000
corepack pnpm db:anonymize-user --username racer_name
```

A wallet-first racer has no real email, so it is found by any linked wallet,
and a racer kept in one browser has neither, so it is found by username, or
by a username it kept when another racer was brought into it. A
racer who started in one browser keeps its placeholder email even after
linking Google, so when an email lookup finds no one, ask for the username.
This transaction deletes sessions, linked provider accounts, wallets and
their sign-in nonces, passkeys and their pending challenges, and leaderboard
bests with their ghosts, and usernames kept from merges; it removes
privileged roles, clears the profile image and verification state,
and replaces the name and email with non-personal tombstone values. The
opaque user row and baseline player role remain so immutable course
revisions and race results keep referential integrity. The supplied email,
wallet, or username and real profile values are never written to documentation or logs.

## Official Course Seed Reset

`rough-course` is the permanent authoring and regression sandbox. It remains
separate from the official `falls-view-park` course so editor, physics,
collision, camera, and recovery fixtures never need to be embedded in the
player-facing track.

From a trusted machine, restore either official course to its validated
source-controlled seed with an existing application admin identity:

```bash
corepack pnpm db:reset-course-seed \
  --email operator@example.com \
  --confirm falls-view-park # or rough-course
```

The explicit course-ID confirmation guards the destructive product intent. The
operation does not delete or rewrite immutable history: it validates the seed
and appends it as the next attributed draft revision using optimistic
concurrency. It fails if another author advances the course during the reset.
Running it again appends another identical draft, so after an unclear failure
check the course's latest draft before retrying.
Players keep racing the current publication until an admin opens the course
in the editor and publishes the new draft. The seed comes from the local
checkout, so run the command from the deployed commit (normally `main`), and
deploy a build that changes a seed's schema before resetting to it. The
command uses `DATABASE_URL`, so confirm which database that variable targets
before running it. The supplied email is used only for the
credentialed admin lookup and is never logged or stored in configuration.

## Production Migration And Preview Policy

For the current early demo, the hosted preview may use the production Neon
database. This is a temporary feature-lead decision. There are no automated
Neon preview branches and no merge hook that mutates production.

Before applying a production migration:

1. apply it from scratch to local Postgres;
2. run the database integration tests and full verification suite;
3. review the generated SQL and confirm the exact commit being deployed;
4. confirm Neon recovery or point-in-time restore is available;
5. set `DATABASE_MIGRATION_URL` to a direct, non-pooled production connection;
6. run the migration once from the trusted development laptop:

```bash
corepack pnpm db:migrate:production
```

Deploy the matching application commit only after the migration succeeds, then
perform narrow production smoke checks. Do not experiment with unreviewed SQL,
run migrations during application startup, or treat production smoke testing
as a substitute for local migration and integration testing.

Application traffic uses the pooled Neon `DATABASE_URL`. The direct migration
credential should not be present in the application runtime when the hosting
platform can keep deployment credentials separate.

Ordinary `db:generate`, `db:check`, `db:migrate`, and `db:reset-course-seed`
commands intentionally read only `DATABASE_URL`; they never fall back to
`DATABASE_MIGRATION_URL`. The production credential is consumed only by the
explicitly named `db:migrate:production` script.

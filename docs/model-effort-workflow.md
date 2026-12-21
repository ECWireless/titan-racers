# Coordinator Model And Effort

A cheat sheet for one question: which model, at which effort, should run a
session's **coordinator**. The coordinator is the session the feature lead
talks to. It debriefs, designs, writes briefs for builders and reviewers,
judges their work and the renders, runs the checks, and commits. This sheet
says nothing about the models a coordinator hands work to; each plan names
those.

The aim is cost. Use the cheapest coordinator that will not get the session's
hardest decision wrong.

## The Routing Line

The first message of every new session, and of every new task inside a
session, starts with one line:

> Coordinator: Opus 5.5, medium. An ordinary course PR. High for the debrief
> and for judging reviews; low while waiting on QA.

Work it out from this file and the task alone, before any other reading.

If the environment gives the session a control for its own model and effort,
use it and say so, then stop and let the feature lead continue the session on
the new setting. Without such a control, or if it fails, ask the feature lead
to switch. Never say a setting changed unless the control reported that it
did, and say when the current setting is unknown.

## Rules

1. **Choose the model once, at the start.** A later change keeps the
   conversation but re-reads all of it at full price. If a later task needs a
   different model, finish at a safe boundary and hand off to a new session.
   Switching in place is fine only while the conversation is still short.
2. **Move effort freely.** It costs nothing to change. Raise and lower it at
   the points listed under Effort By Stage.
3. **Route by the coordinator's own hardest decision,** not by the size of
   the PR and not by what its builders do. A large PR of well-briefed
   building is an ordinary session.
4. **Between two rows, take the cheaper and raise effort first.** Move up a
   model at the next session only if the cheaper one struggled: the same
   correction given twice, a wrong diagnosis repeated, or a review finding a
   serious fault in the coordinator's own design.
5. **Codex sparingly.** Its allowance is the smaller one.
6. **Effort is no substitute** for a clear goal, a smaller scope, or a plan
   that can be tested.

## Models

| Model | Cost | Use as coordinator for |
| --- | --- | --- |
| Claude Fable 5.2 | about 4× Sonnet | Design where a miss is costly and hard to see. |
| Claude Opus 5.5 | about 2× Sonnet | A PR that builds something. The usual choice. |
| Claude Sonnet 5.5 | 1× | Closing, publishing, small fixes, questions. |
| Claude Haiku 5.5 | far less | Not a coordinator. |
| Codex `gpt-6.3-astra` | separate, smaller allowance | Sessions that are mostly Blender modelling. |

Costs are list prices from December 2026; check them when a model changes.

## What Is Costly To Get Wrong Here

A session whose coordinator must decide something in this list is a hard
session. One that only passes through these areas, with the design already
agreed, is not.

- **The phone's budget.** The first frame has about 25 ms to spare, draw
  calls are near their limit, and a shader prepared at the wrong moment
  stops the picture. Faults here often show only on the phone, after a
  build and a sitting.
- **Rendering.** The land and distant-view shaders, lighting, shadows, and
  coverage are written by hand; a change for one course can reach the other.
- **Physics.** Ammo at 120 Hz on the inside of a rotating cylinder, where up
  is not straight up. Solids must match what is drawn, and a fault may show
  only at speed.
- **Rooms.** A Durable Object per room, deployed apart from the app, with a
  numbered protocol. The two can be out of step, and a room must not trust
  what another player's page sends.
- **Stored data.** Course documents have a numbered format and published
  revisions that must keep loading; a published model's size never changes.
  Migrations run on production Postgres.
- **Accounts.** Better Auth sessions, Google and wallet login, admin rights.

Cheap to get wrong: course dressing, models, copy, docs, and interface
polish. The feature lead sees each on a QA build before it is committed.

## Sessions

| Kind of session | Coordinator | Start at |
| --- | --- | --- |
| Debrief or design of a new system, format, or room protocol; a migration plan; account or trust changes; structural breakage (Phase 9); community courses (Phase 11) | Fable 5.2 | high |
| A PR that changes how worlds load or swap, or that must find room in the phone's budget (PR 8.9.3) | Fable 5.2 | medium |
| A fault that an Opus session could not find: phone-only rendering, unstable physics, a room out of step | Fable 5.2 | high |
| A course PR: layout, paintings, blockout, dressing, reviews (PR 8.9.2, Phase 10) | Opus 5.5 | medium |
| A feature PR inside agreed architecture: interface flows, editor, leaderboards, kart parts, automated QA (PR 8.11) | Opus 5.5 | medium |
| Publishing a course and closing a phase, with its integration review (PR 8.10) | Opus 5.5 | medium |
| Closing a PR: docs, push, PR text, review replies, merge cleanup | Sonnet 5.5 | medium |
| A small fix with a known cause; copy or docs; a dependency update | Sonnet 5.5 | medium |
| Running a QA or phone sitting and recording it; questions about the project | Sonnet 5.5 | low |
| A batch of Blender models for an approved beat, and little else | Codex `gpt-6.3-astra` | medium |

A task that fits no row: find its hardest decision in the list above. None
there means Sonnet; one, with the design agreed, means Opus; one still to be
designed means Fable.

## Effort By Stage

Whatever the model, effort follows the stage of the work.

- **High:** the debrief; a layout or design proposal; a brief for new work
  (its mistakes are built many times over); judging review findings and
  choosing what to leave; a fault a builder could not find; anything that
  touches production.
- **Medium:** the default. Checking a builder's work, looking at renders,
  ordinary fixes, briefs for fix rounds.
- **Low:** waiting on the feature lead or on delegates; running the agreed
  checks; commits and pushes; notes, timers, and status.

Above high is not for coordinators. If a task seems to need it, the task
needs a narrower question or the next model up.

Say each change in one line ("Effort to low: waiting on your drive"), and
make it with the session's control where there is one.

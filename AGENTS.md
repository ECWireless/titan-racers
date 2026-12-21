# Titan Racers Agent Instructions

At the beginning of every session, before editing files:

1. Read `IMPLEMENTATION_PLAN.md`.
2. Read `docs/session-workflow.md`.
3. Read `docs/model-effort-workflow.md` and state the coordinator's model and effort for the session.
4. Read `skills/README.md` and traverse only the Skills Tree branches relevant to the session.
5. Confirm the current branch and worktree state.
6. Identify the directories likely to change and locate every applicable nested `AGENTS.md` from the repository root down to those directories.
7. Inspect only the required-workflows section of each scoped guide, then read those workflow files.
8. Read and apply the remaining scoped guidance from the repository root down to the directories likely to change.
9. Debrief the phase or task with the feature lead.

Repository workflow files take precedence in the reading sequence. Read the repo-wide workflows before discovering scoped guidance; read any additional workflows named by a scoped guide before applying the rest of that guide.

Nested `AGENTS.md` files may refine instructions for their subtree, but they must not weaken or replace repository-wide workflow, approval, privacy, security, or review requirements. If guidance conflicts, stop and resolve the inconsistency before editing.

Read `docs/pr-review-workflow.md` before opening PRs or handling review feedback.

Do not jump directly into scaffolding, dependency installation, or implementation.

Each phase should begin with alignment on:

- goals,
- non-goals,
- stack choices,
- sequential tasks,
- acceptance criteria,
- verification commands,
- commit and PR boundary,
- pre-PR independent-review strategy.

Use conventional commit messages.

Do not stage, commit, push, open PRs, comment on PRs, or resolve GitHub threads without explicit user approval.

Before ending a branch or preparing a PR, perform the standard final pass from `docs/session-workflow.md`: user-facing QA, code review, privacy/security review, and the proportional fresh-context independent-review gate.

Run the independent-review gate for every completed PR-sized unit before declaring it complete, staging it for publication, or preparing/opening its PR. This applies even when several PRs are completed in one agent session. When a phase spans multiple PRs, also run a final proportional integration review after the complete phase has been implemented and verified, before merging the final phase work into `main`.

For browser QA, prefer the repo's Playwright tests first. Playwright Agent CLI skills may be useful for richer ad hoc browser workflows if installed locally, but they are not required for normal verification.

Do not install or rely on community PlayCanvas skills without reviewing them with the feature lead during the engine spike phase.

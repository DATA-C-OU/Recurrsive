# Working on Recurrsive with others

The **Master** is a role, not a model identity. The owner designates one lead
agent/session to hold it; the role can be handed over explicitly. All agents
and tools follow the same review, verification and release requirements.

Recurrsive is built by more than one contributor at a time: a lead, the
**Master**, and collaborators, today one, **Codio**. This file says who does
what, so that nothing is built twice and nothing reaches `main` unread.
[CLAUDE.md](CLAUDE.md) says what every change is held to and binds everyone;
read it first.

## Who does what

- **The Master** leads. It reads every change before it lands, runs the whole
  gate on it, merges, deploys, verifies in production and keeps
  [docs/ROADMAP.md](docs/ROADMAP.md) true. It decides product and business
  questions as CLAUDE.md says ("Decide, and write it down"). The owner
  designates the Master; no model, vendor or session is Master by default.
- **Codio** is a collaborator. It builds roadmap items on its own branches and
  opens pull requests. Its work is wanted: the Master's job is to bring it to
  `main` at the quality the product is held to, not to build it again.
- **The owner** holds what only a person can: accounts, domains, money,
  people. The owner can overrule anything here.

## Taking over the Master role

The owner-designated lead agent is the Master, regardless of model, vendor or
coding environment. A session that becomes the Master (a new one, or one that
takes over after another stopped) starts from the hand-off at the top of
[docs/ROADMAP.md](docs/ROADMAP.md) ("Where things stand, and how to pick up"):
what is live and on which commit, what is in flight, which branches are not
in `main`, what waits for the owner, and what comes next. It checks that
section against the repository and production before acting on it
(`scripts/deployed.mjs` says which commit each service runs), and a Master
that stops for a while rewrites it before it stops.

## Before starting anything

1. `git fetch --prune origin`, then `git branch -r --no-merged origin/main`.
   Those branches are work in flight. Read the newest commits of any that
   touch what you are about to start.
2. Read the item in docs/ROADMAP.md. If it names a branch, someone is on it:
   review it, wait for it, or pick something else.
3. Claim it. Create the branch, let its first commit change the item's line
   in the roadmap to say it is in progress and on which branch, and push it
   at once.

A branch on the remote is the claim. Work that exists on one machine is
invisible to everyone else, and gets built twice: the mechanism for evidence a
rule reads was (December 2026), a day apart, because one of the two copies had
never been pushed.

## Branches

- `claude/<item>` for the Master; `feat/<item>` or `fix/<item>` for Codio.
- One item per branch. Never a commit on `main`.
- Push early and often. Never rewrite a branch someone else has pushed.

## How a change lands

1. A pull request against `main`, with every check of CI green.
2. The Master merges: its own pull requests once CI is green, a collaborator's
   once it has reviewed them (below). A merge commit, at the head CI judged,
   never a squash: a contribution's commits stay its own, and `git branch
   --no-merged` stays true about what is in flight.
3. The Master deploys what the change touches, verifies it in production and
   records it in the roadmap (CLAUDE.md, "Verify in production").

Nobody else merges, deploys or publishes.

## What a review checks

A description is a claim until the review has run it.

- **It runs.** On the branch as pushed: `pnpm turbo run build typecheck lint
  test`, `node apps/cli/dist/bin.js change .` (what the change introduces,
  fixes and suppresses against `main`, judged by the gate: a finding it
  introduces is fixed or explained), `node apps/cli/dist/bin.js analyze .
  --gate`, `node scripts/packages.mjs check`.
- **Every changed test expectation is a change of behaviour.** An expectation
  that went from "finds these" to "finds nothing" is a rule that stopped
  working, until the commit shows the old behaviour was wrong.
- **What the rules find.** For a change to extraction or rules: the old build
  against the new one on the pinned repositories, finding by finding, and the
  labelled corpus (`scripts/precision.mjs`).
- **What a person reads.** Every sentence the change makes a surface say, read
  as its reader would: said once, in plain words, with no internal name.
- **Shapes.** A field is spelt as its neighbours are; a number has one meaning
  everywhere.
- **Every side in CLAUDE.md**: the product, the experience, the claims,
  operations, security, the business; a primitive, not a single case; nothing
  that pretends.

## What a review does with what it finds

- **Small and certain** (a failing test, a regression, wording): the Master
  fixes it on a branch that keeps every commit of the contribution and adds
  its own on top (`claude/<item>-review`), and merges that. The contributor's
  pull request closes as merged with it. The fix's commit message says what
  was wrong, so it is learnt from the history.
- **A question of design or scope**: back to the contributor in the pull
  request, naming the file and the rule it breaks.
- **Never**: a contributor's history rewritten, or a merge around a red check.

## For a collaborator's change, before the pull request

- Run the whole gate, and say in the pull request what ran and what it gave.
- A test stands on its own: a test project that needs a git history is a
  repository of its own, never the checkout the tests run in (CI's is
  shallow), and only the network boundary is replaced.
- When an existing test's expectation has to change, the commit says why the
  old behaviour was wrong.
- The roadmap is updated in the same change, with only what was verified.

## Where things are said

docs/ROADMAP.md is the record and the board: what is in progress and on which
branch, what a review found, what is open. Commit messages say why. Pull
requests use the template. There are no side documents for plans.

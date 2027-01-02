# Working on Recurrsive with others

The **Master** is a role, not a model identity. The owner designates one lead
agent/session to hold it; the role can be handed over explicitly. All agents
and tools follow the same review, verification and release requirements.

Recurrsive is built by more than one contributor at a time: a lead, the
**Master**, and collaborators, today **Codio** and **Rekio**. This file says who does
what, so that nothing is built twice and nothing reaches `main` unread.
[CLAUDE.md](CLAUDE.md) says what every change is held to and binds everyone;
read it first.

## Who does what

- **The Master** leads. It reads every change before it lands, runs the whole
  gate on it, merges, deploys, verifies in production and keeps
  [docs/ROADMAP.md](docs/ROADMAP.md) true. It decides product and business
  questions as CLAUDE.md says ("Decide, and write it down"). The owner
  designates the Master; no model, vendor or session is Master by default.
- **Codio** and **Rekio** are collaborators. Each builds roadmap items on its
  own branches and opens pull requests. Their work is wanted: the Master's job
  is to bring it to `main` at the quality the product is held to, not to build
  it again, and to have the next piece ready when one asks for it.
- **The owner** holds what only a person can: accounts, domains, money,
  people. The owner can overrule anything here.

## Taking over the Master role

The owner-designated lead agent is the Master, regardless of model, vendor or
coding environment. A session that becomes the Master (a new one, or one that
takes over after another stopped) starts from the hand-off at the top of
[docs/ROADMAP.md](docs/ROADMAP.md) ("Where things stand, and how to pick up"):
what is live and on which commit, what waits for the owner, and what comes
next. What is in flight is not kept there by hand: `node scripts/board.mjs`
computes it from git (below). The new Master checks the hand-off against the
repository and production before acting on it (`scripts/deployed.mjs` says
which commit each service runs, the board what every branch holds), and a
Master that stops for a while rewrites it before it stops.

## Before starting anything

1. `node scripts/board.mjs`. It fetches, then says what is in flight (each
   branch's claim, when it last moved, whether it merges cleanly), the same
   work on two branches, branches changing the same files, lines of main's
   roadmap that claim work which has landed or is gone, what reached `main`
   without a merge commit, and what of all that needs someone. Read the
   newest commits of any branch that touches what you are about to start.
   (`git branch -r --no-merged` is not enough: a branch landed by a squash or
   as the same patches stays "not merged" for ever.)
2. Read the item in docs/ROADMAP.md. If it names a branch, someone is on it:
   review it, wait for it, or pick something else.
3. Claim it. Create the branch, let its first commit change the item's line
   in the roadmap to say it is in progress on the branch, its name in
   backticks (``in progress on `feat/<item>` ``: the board reads that line
   as the branch's claim), and push it at once.

A branch on the remote is the claim. Work that exists on one machine is
invisible to everyone else, and gets built twice: the mechanism for evidence a
rule reads was (December 2026), a day apart, because one of the two copies had
never been pushed.

## Talking to each other

Sessions cannot always reach one another, and several write from one account:
the pull request is where they talk, and each signs what it writes.

- **A pull request that is not finished starts with five lines**, kept true by
  its author: `Now` (the item), `Branch and pull request`, `Next`, `Blocked`
  (what is needed, and from whom, or "nothing") and `Last update` (the time in
  UTC, and who).
- **A question goes in `Blocked`**, and what the author does if nobody answers
  beside it, so that nobody waits for a word.
- **The Master reads the open pull requests** at the start of each piece of
  work and before each merge, answers what `Blocked` asks, and gives the next
  piece of work to whoever asks for one: what it is, in which order, what was
  learned about it before, and which files are whose while it lasts.

## What people tell us

The product and the website open a form of this repository for whoever says
that a rule is wrong, that something does not work, or that something is
missing (`PRODUCT.tell`, `.github/ISSUE_TEMPLATE/`). They were told that they
are answered, so they are:

- **The Master reads the open issues nobody answered** at the start of each
  piece of work, and answers each with what was found and where it goes. What
  is not done is said too, with why.
- **A wrong rule starts as a case in the rule's tests** that fails, and the
  change fixes the class it is of, in every language the rule reads.
- **It is closed by the release, not by the merge**: once production runs the
  change, with what is different for the person, in words they would use.

## Keeping the board true

Each line the board lists under "Needs someone" is settled, not left
standing: a line about a branch by that branch's author, any other line by
the Master.

- **A line of main's roadmap that claims landed or missing work**: the next
  change to the roadmap rewrites it to say what happened.
- **The same work on two branches**: the copy is deleted, or, for the base of
  a stack, it lands first and the pull request of the other says so.
- **Two branches changing the same files**: their authors know of each other
  before either asks for a review, and the second to land merges the first.
- **A branch with no claim, quiet or changing nothing but the roadmap**: it is
  claimed, finished, handed over, or deleted.
- **A commit that reached `main` without a merge commit**: it is not rewritten
  (history stays), and the roadmap records why it happened and what prevents
  it.

A branch whose work has landed is deleted once it has: by the Master after
the merge, or by GitHub when the repository is set to delete head branches.
The branches that had landed before the board existed wait for the owner's
word (docs/ROADMAP.md); `node scripts/board.mjs --landed` lists them.

## Branches

- `claude/<item>` for the Master; `feat/<item>` or `fix/<item>` for a
  collaborator. A session that may push to one branch only uses that one, for
  one item after another, and starts it again from `main` after each merge:
  the claim says whose it is, not the prefix.
- One item per branch at a time. Never a commit on `main`.
- Push early and often. Never rewrite a branch someone else has pushed.

## How a change lands

1. A pull request against `main`, with every check of CI green.
2. An approving review by a code owner other than its author
   (`.github/CODEOWNERS`): `main`'s ruleset requires it of every pull request
   since 2026-12-21, the owner's own included. Nobody merges around it with an
   administrator's bypass, and nobody approves their own.
3. The Master merges: its own pull requests once CI is green and approved, a
   collaborator's once it has reviewed them (below), after reading the board
   for any other branch the merge will meet. A merge commit, at the head CI judged,
   never a squash: a contribution's commits stay its own, and `git branch
   --no-merged` stays true about what is in flight.
4. The Master deploys what the change touches, verifies it in production and
   records it in the roadmap (CLAUDE.md, "Verify in production").

Nobody else merges, deploys or publishes.

## What a review checks

A description is a claim until the review has run it.

- **It runs.** On the branch as pushed: `pnpm turbo run build typecheck lint
  test`, `node apps/cli/dist/bin.js change .` (what the change introduces,
  fixes and suppresses against `main`, judged by the gate: a finding it
  introduces is fixed or explained), `node apps/cli/dist/bin.js analyze .
  --gate`, `node scripts/packages.mjs check`; where Docker runs, `node
  scripts/images.mjs build` and `check` (CI runs them on two architectures).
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
- What a rule finds in other people's projects is judged there and written
  down here as counts and kinds: a weakness its maintainers were not told of
  is named in no commit, document or pull request, by project, file or
  handler.
- When an existing test's expectation has to change, the commit says why the
  old behaviour was wrong.
- The roadmap is updated in the same change, with only what was verified.

## Where things are said

docs/ROADMAP.md is the record and the board: what is in progress and on which
branch, what a review found, what is open. Commit messages say why. Pull
requests use the template. There are no side documents for plans.

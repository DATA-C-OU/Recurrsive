# Recurrsive: working principles

Read this first in every session. It applies to code, docs, the website and
every decision.

## Judge every change from all sides, not only the code

Before calling anything done, look at it as:

- **The product**: what a user is trying to get done, whether this helps them
  do it, and whether the result is understandable without reading the code.
- **The user experience**: first run, empty states, errors, wording, phone
  layout, accessibility. What does a person see at each step?
- **Positioning and trust**: every claim on the website, in docs, in the UI
  and in commit messages is true today, and every number came from something
  that ran. Never describe a planned feature as if it exists.
- **Operations**: deploys, restarts, upgrades, data migration, backups,
  limits and cost. What happens to existing data and users?
- **Security and privacy**: who can do this, what leaks if it goes wrong,
  and what an attacker would try.
- **Business**: what this means for what is open source, pricing and
  support (decided in docs/STRATEGY.md; what still waits for the owner is in
  docs/ROADMAP.md, "Waiting for the owner").

A change that is correct in the code but wrong for the product is not done.

## Decide, and write it down

The owner has delegated the product and the business: positioning, pricing,
what is open source, what is built, kept, rebuilt or removed. Decide for what
is best for the product and the business, then record the decision and why in
docs/ROADMAP.md (business decisions in docs/STRATEGY.md) so no session asks
again. Ask the owner only for what only the owner can do: an account, a
domain, money, a person.

## The finished product first

The aim is the fully finished product, with its full engineering
intelligence: every surface real, every claim true, every flow checked in
production. Finishing what exists comes before adding what does not.

## Primitives with sensible defaults, never single-case solutions

Widen what the product can do before adding a case to it. When one case needs
fixing, build the mechanism the case is an instance of, ask of what else it
holds (every language, every surface, every project), and give it defaults
that are right without configuration: whoever uses it meets something clear
that works, with nothing to set up first. One concept does
one job everywhere: one pipeline, one meaning of a number, one gate, one rate
limit, one way a page learns that data changed. A special case added beside
an existing mechanism is a sign the mechanism is the thing to fix. A guard
(a test, a check) covers the whole rule, not the case that was found.

## Working with others

Recurrsive is built by a lead, the Master, and collaborators (today
Codio and Rekio). The owner designates the Master: one lead agent/session, independent of model,
vendor or coding environment. The Master reviews every change, merges,
deploys and verifies. The role transfers only by explicit hand-off. AGENTS.md
says how work is claimed, how a contribution is reviewed and how it lands.
Before starting anything: `node scripts/board.mjs`, which fetches and says
what is in flight, on which branch, and what needs someone.

## Recurrsive improves Recurrsive

Once the product is production-ready, it is used on itself, recursively:
analyse this repository with it (the CLI here, and the production server),
act on what it finds, analyse again and see the fix verified. What it misses
or gets wrong about its own code is a finding against the product, to be
fixed in the rules or the reasoning, not worked around.

## No fake, no demo, no stub

Nothing is shipped that invents data, pretends to work, or stores settings
that nothing reads. If something cannot be built properly yet, remove it, or
mark it as not available and say what it needs. Product surfaces include
the dashboard, CLI, MCP, website, docs and API.

## This repository is public

Everything in it, and in its issues, pull requests and history, is read by
anyone. What was learned from a private project is written without its name,
its paths, symbols or addresses, its customers, or anything else that tells
whose it is: "a private project", and the figure that shows the point. What is
decided about another product is recorded in that product's own repository.

## Verify in production

The live deployment is on EasyPanel (project `recurrsive`): three services,
`server`, `dashboard` and `website`, each built and deployed on its own.
After a change that reaches users, deploy every service it touches (a rule
added or removed touches the website, which states the counts), wait until
each runs the commit that was merged (`node scripts/deployed.mjs`, see
docs/DEPLOYMENT.md: a restarted process is not yet the new build), and check
it there: the API, the dashboard in a real browser, and the website's page
read back. A claim about what a rule finds is checked location by location
against the code before it is written down. Clean up every test artefact
afterwards. Credentials are read from the environment and never printed.

## Engineering rules

- One pipeline: every surface calls `analyzeProject()` (packages/engine).
- Deterministic: the same input gives the same IDs, ranking and output.
- Tests exercise real behaviour. Replace only the network boundary.
- The product's name is never written in code: read it, and everything it goes
  by, from `PRODUCT` (packages/core/src/product.ts); a comment says "the
  product", and a package is imported as its manifest's `imports` names it
  (`#core`). What is stored never carries it. Another name is one command
  (docs/BRAND.md, "Another name").
- Run `pnpm turbo run build typecheck lint test` before every commit.
- Dogfood: `node apps/cli/dist/bin.js analyze .` and act on the findings.
- docs/ROADMAP.md is the record: tick only what was verified, with evidence.

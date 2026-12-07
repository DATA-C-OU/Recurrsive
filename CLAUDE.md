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
- **Business**: what this means for the open-core boundary, pricing and
  support, once those are decided (see "Open decisions" in docs/ROADMAP.md).

A change that is correct in the code but wrong for the product is not done.

## No fake, no demo, no stub

Nothing is shipped that invents data, pretends to work, or stores settings
that nothing reads. If something cannot be built properly yet, remove it, or
mark it as not available and say what it needs. Product surfaces include
the dashboard, CLI, MCP, website, docs and API.

## Verify in production

The live deployment is on EasyPanel (project `recurrsive`). After a change
that reaches users, deploy it and check it there: the API, and the dashboard
in a real browser. Clean up every test artefact afterwards. Credentials are
read from the environment and never printed.

## Engineering rules

- One pipeline: every surface calls `analyzeProject()` (packages/engine).
- Deterministic: the same input gives the same IDs, ranking and output.
- Tests exercise real behaviour. Replace only the network boundary.
- Run `pnpm turbo run build typecheck lint test` before every commit.
- Dogfood: `node apps/cli/dist/bin.js analyze .` and act on the findings.
- docs/ROADMAP.md is the record: tick only what was verified, with evidence.

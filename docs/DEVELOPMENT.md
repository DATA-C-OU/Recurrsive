# Development

## Prerequisites

- Node.js 22.12 or later and pnpm 9 (`corepack enable`)
- git 2.31 or later (the inventory uses `git ls-files`; an older one cannot be told to run nothing the repository names)
- Optional: Docker, to run PostgreSQL for the store's contract tests

## Commands

```bash
pnpm install --frozen-lockfile
pnpm turbo run build typecheck lint test      # what CI runs
node scripts/packages.mjs check               # what would be published to npm keeps its rule (CI runs it too; docs/RELEASING.md)
node scripts/installed.mjs prepare /tmp/install && node scripts/installed.mjs check /tmp/install   # the line people install the CLI with, run here (CI runs it on Linux, macOS and Windows)
node scripts/images.mjs build && node scripts/images.mjs check   # the CLI and the MCP server as images, checked as a person runs them (needs Docker; CI does it on amd64 and arm64)
node apps/server/dist/bin.js                   # API on :3000; open the dashboard: its first-run setup makes your admin account
pnpm --filter @recurrsive/server dev          # recompile the server on change (tsc --watch)
pnpm --filter @recurrsive/dashboard dev       # dashboard on :3100
node apps/cli/dist/bin.js analyze .           # analyze this repository with itself
```

The PostgreSQL half of the store contract tests runs when `TEST_DATABASE_URL`
points at a disposable database:

```bash
docker run -d --name rs-pg -e POSTGRES_PASSWORD=dev -p 127.0.0.1:55432:5432 postgres:17.6-alpine
TEST_DATABASE_URL=postgresql://postgres:dev@127.0.0.1:55432/postgres pnpm --filter @recurrsive/server test
```

## Layout

See the table in the [README](../README.md#repository) and
[ARCHITECTURE.md](ARCHITECTURE.md) for how the pieces fit.

## Conventions

- **Evidence first.** A rule states its precision and the basis for it. A number in
  a finding, an opportunity or a doc comes from something that ran. Impact
  without evidence is `not_quantified` and names the missing data.
- **One pipeline.** Surfaces call `analyzeProject()`; they never re-implement
  analysis.
- **Deterministic.** IDs are UUIDv5 over stable keys, and ranking ties break by
  ID. The same input gives the same output.
- **Tests exercise behavior.** Prefer the real engine on the fixture app
  (`packages/engine/src/__tests__/fixtures/sample-app`) and real SQLite or
  PostgreSQL over mocks. Replace only the network boundary.
- **Dogfood.** Run `recurrsive analyze .` before a release. Recurrsive's own
  findings are fixed or justified.
- Commits go on a branch, CI must be green, and docs change in the same commit as
  the behavior they describe.

## Adding a rule

1. Make sure the facts it needs exist in `ProjectFacts`. If not, extend the
   extractor and its tests in `packages/engine`.
2. Add the rule to the domain file in `packages/analyzers/src/rules/`, with its
   precision, basis, rationale, fix and effort.
3. Test it in `packages/analyzers/src/__tests__/rules.test.ts`, with both firing
   and non-firing cases. If the fixture app should show it, add it there and
   assert it in the engine's pipeline test.

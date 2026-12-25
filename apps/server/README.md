# Recurrsive Server

The Fastify API and WebSocket server behind the dashboard, the CLI's server
commands and MCP's server-backed tools. It runs the same analysis as the CLI
(`analyzeProject()` in `@recurrsive/engine`) and keeps every project's
results, decisions, outcomes and history.

## What it does

- **Projects**: each repository (git URL, or a path under
  `RECURRSIVE_ALLOWED_PATHS`) is a project with its own results, decisions,
  outcomes, history and knowledge graph. Analysis routes take
  `?project=<id or slug>`; a server with one project reads it without, and a
  server with several answers `400 PROJECT_REQUIRED` naming them.
- **Analysis**: one at a time; the others wait their turn, and a restart asks
  for them again.
- **Event stream**: `/ws` streams what happens (analyses, decisions) to every
  signed-in listener; opened with a one-time ticket from
  `POST /api/v1/auth/ws-ticket`, closed when the session or key behind it ends.
- **Outcome loop**: decisions on opportunities carry over; fixes are verified
  on re-analysis; regressions reopen.
- **Re-analysis without a person**: on push to the branch a project tracks
  (signed GitHub webhook) and before scheduled reports.
- **Private repositories**: per-host read-only tokens, encrypted.
- **Reports and exports**: Markdown, HTML, JSON, CSV and SARIF 2.1.0.
- **Access**: deny-by-default roles (viewer, analyst, admin), sessions,
  personal API keys, SAML SSO, audit trail, signed and retried webhooks, and
  messages in Slack, Microsoft Teams, Google Chat or Discord.
- **API description**: generated from the registered routes at
  `/api/v1/openapi.json` (a page at `/api/docs`), each operation with the
  role it requires, what it takes, and what it answers, read from the code
  that answers (`scripts/answers.mjs`).

Routes live in `src/routes/` (one module per area); `docs/API.md` and
`docs/DEPLOYMENT.md` at the repository root describe the API and the
configuration.

## Running it

```bash
# from the repository root
pnpm install && pnpm build
JWT_SECRET=$(openssl rand -hex 32) SETUP_TOKEN=$(openssl rand -hex 24) \
  pnpm --filter @recurrsive/server start      # port 3000
```

Open the dashboard and enter `SETUP_TOKEN` to create the first admin. In
production the server refuses weak or missing secrets; see
`docs/DEPLOYMENT.md`.

## Scripts

| Script | What it does |
|---|---|
| `build` | Compile with `tsc` |
| `start` | Run `dist/bin.js` |
| `test` | Vitest: real server, real engine, real git; only the network boundary is replaced (`TEST_DATABASE_URL` adds the PostgreSQL store contract) |
| `typecheck`, `lint` | Type-check, ESLint |

## License

[Apache-2.0](../../LICENSE)

# Recurrsive Dashboard

The web interface for the Recurrsive API server (`apps/server`): each
project's findings, opportunities and decisions, history and production
signals, and the workspace's projects, schedules, rules, integrations and
people. Next.js App Router, React 19, Tailwind CSS.

Everything shown comes from the API. When a call fails the page shows the
server's message; it never substitutes zeros or sample data.

## Pages

Two levels, as in Sentry, Vercel or GitHub: the workspace, and each project on
its own pages. The project comes from the address only (`/projects/<slug>/…`);
every request a project page makes names it.

| Level | Pages |
| --- | --- |
| Workspace | Projects (home, `/`), Ask, Rules, Schedules |
| Integrations | Agents (how one is connected, and those that act for you); for an admin GitHub (opportunities as issues, proven fixes as pull requests), Webhooks (Slack, Microsoft Teams, Google Chat, Discord, or a system's JSON) |
| Administration | For an admin People (accounts and invitations), Single sign-on, Audit trail; Settings (analysis, repository access, re-analyze on push, every API key, backups, deployment, API server) |
| Your account (avatar menu) | Password, sessions, your API keys |
| Each project | Overview, Opportunities, Findings, Health, History (timeline, analyses), System map (map, list), Production, Reports, Project settings (repository, its schedules, delete); Search, from the palette |
| Public | Login, first-run Setup, Invite acceptance |

Opportunities show the engine's model as stated: impact as a quantified range
with its formula and assumptions, or "Impact not quantified" with the data
that would be needed; effort in hours with the effort assumption; confidence
with its basis; the validation plan; and, when the server has one, an
explanation written by a language model, labeled with the model's name.

## Authentication

The server's session token is kept in an HttpOnly, SameSite=Lax cookie
(Secure when the dashboard is served over HTTPS). Browser code never reads it.

- `app/api/auth/login`, `setup` and `link` exchange
  credentials with the server and set the cookie; `logout` revokes the
  session on the server (`POST /api/v1/auth/logout`) and clears it;
  `session` returns the signed-in user.
- `app/api/v1/[...path]` proxies API calls and sends the cookie upstream as
  `Authorization: Bearer`. It never forwards browser cookies and refuses
  cross-site writes.
- `src/proxy.ts` (Next.js 16's name for middleware) sends requests without a
  usable session to `/login`.
- Live updates: a route handler cannot proxy a WebSocket upgrade, so the page
  connects to the API server's event stream itself, with a one-time ticket
  that `app/api/auth/ws-ticket` asks the server for with the session in the
  cookie (same-origin requests only; see `lib/server/auth-handlers.ts`). The
  session never reaches the page. One connection per tab (`lib/live.tsx`);
  when the server says an analysis started, finished or failed, or a decision
  was made, everything read with `useLiveApi` reads again.

## Development

```bash
# From the monorepo root
pnpm install && pnpm build
NODE_ENV=development PORT=3000 node apps/server/dist/bin.js   # first run: /setup makes the admin account
pnpm --filter @recurrsive/dashboard dev     # http://localhost:3100
```

The dashboard reaches the API at `INTERNAL_API_URL` (or `NEXT_PUBLIC_API_URL`,
default `http://localhost:3000`). Browsers open the event stream at
`RECURRSIVE_WS_URL` (read at runtime, e.g. `wss://api.example.com/ws`), else at
`NEXT_PUBLIC_API_URL` + `/ws` as fixed at build time.

```bash
pnpm --filter @recurrsive/dashboard lint
pnpm --filter @recurrsive/dashboard typecheck
pnpm --filter @recurrsive/dashboard test
pnpm --filter @recurrsive/dashboard check:api [openapi-url]   # every client call against the server's OpenAPI
```

Data loading goes through one hook, `useApi(fn, deps)` → `{ data, error,
loading, reload }`, rendered with `DataView` (loading, error with the server's
message, empty, content).

## License

[Apache-2.0](../../LICENSE)

# Deployment

Recurrsive is deployed as three services: the **server** (API, WebSocket,
analysis), the **dashboard** and the **website**. The server keeps its state in
SQLite by default, or in PostgreSQL when `DATABASE_URL` is set. Each project's
knowledge graph is a SQLite file of its own.

## Docker Compose

```bash
git clone https://github.com/Talomia/Recurrsive.git && cd Recurrsive
export POSTGRES_PASSWORD=$(openssl rand -hex 24)
export JWT_SECRET=$(openssl rand -hex 32)
export SECRETS_ENCRYPTION_KEY=$(openssl rand -hex 32)
export SETUP_TOKEN=$(openssl rand -hex 24)
docker compose -f docker/docker-compose.yml up --build -d
curl http://localhost:3000/health
```

| Service | Port | What |
| --- | --- | --- |
| `postgres` | 127.0.0.1:5432 | PostgreSQL 17 for server state (never exposed publicly) |
| `server` | 3000 | API and WebSocket. Knowledge graphs (one per project) are in `/app/data/graphs/` on the `server-data` volume |
| `dashboard` | 3100 | Next.js dashboard |
| `website` | 3200 | Public website and docs |

Open the dashboard, enter `SETUP_TOKEN` in the setup wizard and create the first
admin (12+ character password). The token is required in production, so
nobody who merely reaches a fresh deployment can claim it.

## EasyPanel

`easypanel.json` is a template for the three services and a PostgreSQL for
server state (`DATABASE_URL`). It contains no secrets.
Set them in the service environment:

- `JWT_SECRET`, `SECRETS_ENCRYPTION_KEY`, `SETUP_TOKEN` (generate as above);
- `PUBLIC_URL` (the server's public URL, needed for SAML SSO) and
  `CORS_ORIGIN` (the dashboard's URL);
- `TRUST_PROXY=1` (EasyPanel's Traefik is one hop; a hop is believed only when it
  is on a private network, so a client reaching the server directly cannot forge
  its address), or the proxy's addresses as a comma-separated list of IPs/CIDRs;
- a volume mounted at `/app/data` (`DATABASE_PATH=/app/data/recurrsive.db`), or
  `DATABASE_URL` for PostgreSQL.

## Configuration

`.env.example` lists every variable the code reads, with its default. Production
(`NODE_ENV=production`) refuses to start when:

- `JWT_SECRET` is missing, shorter than 32 characters or a known placeholder;
- `SECRETS_ENCRYPTION_KEY` (encrypts repository tokens and the push webhook secret) is missing or weak;
- `ALLOW_DEMO_USERS=true`.

## Checklist

- TLS terminates at the reverse proxy, and `TRUST_PROXY` matches its hop count
  (proxies on a private network) or lists the proxy's addresses.
- `CORS_ORIGIN` is the dashboard's URL only.
- `/app/data` (or PostgreSQL) is on persistent storage and backed up.
- Local paths can be analysed only under `RECURRSIVE_ALLOWED_PATHS` (unset:
  none, so only git URLs work). Git URLs are cloned into `RECURRSIVE_CLONE_DIR`
  (default: a temporary directory) and removed after the analysis.
- Private repositories by URL: an admin stores a read-only token per git host
  (`PUT /api/v1/git-credentials/:host`, or Settings → Repository access). It is
  encrypted with `SECRETS_ENCRYPTION_KEY`, passed to git through environment
  config scoped to `https://<host>/` (never in arguments, URLs, records or
  logs), and never returned. Redirects are not followed, so the token reaches
  only that host. Changing the key makes stored tokens unreadable: save them
  again. URLs with embedded credentials are refused.
- Internal git hosts or webhook targets must be allowed explicitly
  (`OUTBOUND_ALLOWED_HOSTS`). Private addresses are refused by default.
- Optional: `RECURRSIVE_LLM_API_KEY` for the model's reasoning (explanations
  and the brief of each analysis; Claude by default, `RECURRSIVE_LLM_PROVIDER`
  and `RECURRSIVE_LLM_MODEL` to change it), `SLACK_WEBHOOK_URL` for
  notifications.
- Checking a deployment with scripts: give them an account of their own
  (an admin created for the purpose), not a person's. Recurrsive's own
  production keeps that account's credentials as `VERIFY_USER` and
  `VERIFY_PASSWORD` in the server's EasyPanel environment, where the checks read
  them; the server itself does not read them.

## Health

- `GET /health`: unauthenticated liveness, used by the container health check.
- `GET /api/v1/health/detailed`: authenticated. Reports version, uptime,
  memory, load and whether a project is loaded.
- `GET /api/v1/config`: authenticated. Reports the effective configuration:
  store backend, analyzers, session lifetime and rate limit.

## Troubleshooting

- **The server exits at boot with "insecure configuration"**: the message lists
  each problem. Fix the named variables.
- **Setup says it is locked**: in production (`NODE_ENV=production`) the first
  admin can only be created with `SETUP_TOKEN`. Set it on the server (Docker
  Compose refuses to start without it) and enter the same value in the wizard.
  Once an admin exists, setup stays closed: sign in instead.
- **Clients get 429**: raise `RATE_LIMIT_MAX`, or check that `TRUST_PROXY` is set.
  Behind a proxy without it, every client shares the proxy's address.
- **Webhooks never arrive**: `GET /api/v1/webhooks/:id/deliveries` shows every
  attempt with its status code or error. Private targets need
  `OUTBOUND_ALLOWED_HOSTS`.

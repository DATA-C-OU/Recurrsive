# Deployment

Recurrsive is deployed as three services: the **server** (API, WebSocket,
analysis), the **dashboard** and the **website**. The server keeps its state in
SQLite by default, or in PostgreSQL when `DATABASE_URL` is set. Each project's
knowledge graph is a SQLite file of its own.

## Docker Compose

```bash
git clone https://github.com/DATA-C-OU/Recurrsive.git && cd Recurrsive
# Every setting, and four secrets of your own. Made once: what is stored cannot be read with others
test -f .env || (umask 077; {
  cat .env.example
  for name in POSTGRES_PASSWORD JWT_SECRET SECRETS_ENCRYPTION_KEY SETUP_TOKEN; do echo "$name=$(openssl rand -hex 32)"; done
} > .env)
docker compose up --build -d --wait
grep ^SETUP_TOKEN= .env    # open http://localhost:3100 and make the first admin with it
```

| Service | Port | What |
| --- | --- | --- |
| `postgres` | 127.0.0.1:5432 | PostgreSQL 17 for server state (never exposed publicly). Its data is on the `pgdata` volume, mounted at `/var/lib/postgresql/data` |
| `server` | 3000 | API and WebSocket. Knowledge graphs (one per project) are in `/app/data/graphs/` on the `server-data` volume |
| `dashboard` | 3100 | The dashboard: open this one |
| `website` | 3200 | The public website and its documentation, with `docker compose --profile website up` |

Open the dashboard, enter the `SETUP_TOKEN` in the setup wizard and create the
first admin (12+ character password). The token is required in production, so
nobody who merely reaches a fresh deployment can claim it.

`.env` is where every setting goes: what `.env.example` lists reaches the
server as you write it there, and `docker compose up -d` applies a change. Keep
the file: the database was made with its `POSTGRES_PASSWORD`, and the tokens
the server stores are read with its `SECRETS_ENCRYPTION_KEY`.

On a domain, behind a proxy that serves HTTPS, tell it the addresses it has
outside:

```bash
# in .env, for a dashboard at app.example.com and a server at api.example.com
CORS_ORIGIN=https://app.example.com
PUBLIC_URL=https://api.example.com
RECURRSIVE_WS_URL=wss://api.example.com/ws
TRUST_PROXY=1
```

CI runs the commands above as they are written here (`scripts/self-host.mjs`),
then makes the first admin, opens the live updates and analyzes a repository.

## EasyPanel

`easypanel.json` is a template for the three services and a PostgreSQL for
server state (`DATABASE_URL`). It contains no secrets.
Set them in the service environment:

- `POSTGRES_PASSWORD` on the database, and the same value in the server's
  `DATABASE_URL` in place of `<POSTGRES_PASSWORD>` (the server refuses to start
  while the placeholder is there). The database's volume is mounted at
  `/var/lib/postgresql/data`, where the PostgreSQL 17 image keeps its data: a
  volume mounted one directory higher would leave the data in an anonymous
  volume that is lost when the container is recreated;
- `JWT_SECRET`, `SECRETS_ENCRYPTION_KEY`, `SETUP_TOKEN` (generate as above);
- `PUBLIC_URL` (the server's public URL, needed for SAML SSO, and for agents that
  are given the server's address instead of the dashboard's) and
  `CORS_ORIGIN` (the dashboard's URL; SSO sends the browser back there, or to
  `DASHBOARD_URL` when several origins are listed);
- `TRUST_PROXY=1` (EasyPanel's Traefik is one hop; a hop is believed only when it
  is on a private network, so a client reaching the server directly cannot forge
  its address), or the proxy's addresses as a comma-separated list of IPs/CIDRs
  (with a CDN in front as well, see "Behind a CDN");
- a volume mounted at `/app/data` (`DATABASE_PATH=/app/data/server.db`), or
  `DATABASE_URL` for PostgreSQL.

## Deploying updates through EasyPanel

The checked-in `easypanel.json` defines GitHub sources with `autoDeploy: false` for the server, dashboard and website. A push or merge to `main` therefore does not by itself deploy those services. Check the actual service settings in EasyPanel if they may have been changed since this template was applied.

For each release:

1. Open project `recurrsive` in EasyPanel, select the affected App service, and use **Deploy**. Do not use **Restart** as a substitute: Deploy builds or pulls the image and applies the saved configuration; Restart recreates the service from its current deployment.
2. Inspect the deployment action output and the service logs. A failed build is not a successful release.
3. Select only affected services. `scripts/deployed.mjs` is the source of truth for build inputs: changes under `packages/` affect the server; changes under `apps/website/` affect the website; dashboard changes are limited to its own build inputs and shared workspace files.
4. After deployment, run the commit check below for all three public services. It reports when an earlier commit is still valid because none of that service's build inputs changed.

EasyPanel's current service lifecycle guidance: [App Service — Deploy, Restart and deployment output](https://easypanel.io/docs/services/app).

## Which commit is running

Each of the three services says which commit it was built from: the server in
`GET /health` (`commit`), the dashboard and the website in the
`x-recurrsive-commit` header of every page. The value is the `GIT_SHA` build
argument of its image. EasyPanel passes it to every build made from a
repository; with Docker Compose, pass it yourself:

```bash
GIT_SHA=$(git rev-parse HEAD) docker compose up -d --build
```

A build without the argument reports nothing (`commit: null`, no header): the
service works, and cannot be checked.

After a deploy, one command says whether each service runs what it should:

```bash
node scripts/deployed.mjs --server https://api.example.com --dashboard https://app.example.com \
  --website https://example.com --ref origin/main --wait 600
```

It prints the commit each service reports beside the expected one, and exits
with 1 when one is behind, does not answer, or does not report. A service is
up to date when it runs that commit, or an earlier one since which nothing it
is built from has changed: a merge of documents, or of another service's
code, needs no deploy of this one, and the command says so. `--wait` asks
again until they are up to date or the seconds are up: a process that has
restarted is not yet the build that was asked for, and the three services
build separately.

Then, what a program is answered. The tests hold what this version writes to
the document the API publishes of itself; a real server also answers from what
earlier versions kept. This asks it everything that only reads, of every
project the account may see, and holds each answer to that document:

```bash
ANSWERS_USER=… ANSWERS_PASSWORD=… node scripts/api-answers.mjs --server https://api.example.com
```

It changes nothing, prints the names of fields and never what is in them, and
exits with 1 when an answer is not as described.

Then, what a person sees, in a real browser, page by page:

```bash
SWEEP_URL=https://app.example.com SWEEP_USER=… SWEEP_PASSWORD=… node scripts/ui-sweep.mjs
SWEEP_URL=https://example.com SWEEP_PAGES=/,/product,/docs node scripts/ui-sweep.mjs
```

The first signs in and visits every page of the dashboard (the sign-in and
invitation pages first, then each workspace page, then each project's pages
and the first opportunity, finding and system-map entity they link to); the
second visits a public site's pages. At 1440 and 390 pixels wide it records,
for each page, the WCAG 2.1 A and AA violations axe finds, whether the page
scrolls sideways, console errors, requests that failed, and two pages that
share a title; screenshots and a report go to `SWEEP_OUT`. It exits with 1
when a page has any of these. The account it signs in as is signed out at the
end; credentials are read from the environment and never printed.

## Behind a CDN (Cloudflare)

A CDN in front of the reverse proxy is a second proxy, and two things follow
from it. Both were found and fixed on the product's own deployment at
`recurrsive.com`, which runs behind Cloudflare.

- **Who the visitor is.** With `TRUST_PROXY=1` the server believes one hop, so
  every visitor arrives as the CDN: one address shared by everyone for the
  sign-in limit and the rate limit of requests that are not signed in. List
  who may be believed instead: the private network your reverse proxy and the
  dashboard are on, and the CDN's own addresses.

  ```
  TRUST_PROXY=uniquelocal,173.245.48.0/20,103.21.244.0/22,…
  ```

  `uniquelocal` is the private ranges (10/8, 172.16/12, 192.168/16, fc00::/7).
  Cloudflare publishes its ranges at <https://www.cloudflare.com/ips/>; list
  all of them, IPv4 and IPv6, and look again when they announce a change. A
  client that reaches your reverse proxy without the CDN is still not
  believed: the address it really came from is not on the list. To check,
  sign in and open your account page: the address beside your session is
  yours, not the CDN's. (This needs a reverse proxy that passes the CDN's
  `X-Forwarded-For` on, as EasyPanel's Traefik does.)

- **Pages that are not altered.** A CDN may add its own script to the pages it
  proxies; Cloudflare's Web Analytics does so by default, to every page that
  does not refuse it. A page refuses with `Cache-Control: … no-transform`,
  which Cloudflare honours by leaving it alone. Every page the product serves
  says it, whatever made the page and whatever its status: the dashboard and
  the website add it as an answer's head is written
  (`packages/pages/unaltered.ts`, started by each app's
  `instrumentation.ts`), and the API server says it of its own pages. It
  matters most on the dashboard: its policy lets a script run only when it
  carries the page's nonce, and Cloudflare copies that nonce onto the script
  it adds, so the policy lets it run among the pages of people signed in.
  That was seen in production on 2026-12-25, on every page of the dashboard
  and on the website's "no page here", while the pages that already said
  `no-transform` were left alone; until then only the website's listed pages
  and the server's said it. It is said nowhere earlier than that: a web app's
  own compression heeds the directive as well, and with it in the website's
  configuration every page went out uncompressed until 2026-12-29. To check a deployment:
  `curl -s https://<dashboard>/login | grep -c cloudflareinsights` answers 0.
  Features that rewrite pages (Rocket Loader, e-mail obfuscation,
  minification) are refused the same way, and should stay off for the
  dashboard's host all the same.

The event stream (`wss://…/ws`) passes through Cloudflare as it is. Set the
CDN to connect to the origin over HTTPS and to verify its certificate
("Full (strict)" at Cloudflare), so the hop between the two is not the weak one.

## How much memory it needs

4 GB is enough for all but the largest projects, and 8 GB for those too. The
server itself stays under 400 MB; each analysis is a process of its own beside
it, one at a time, which may use half of the machine's memory (or of the
container's limit), and never less than 2 GB:
`RECURRSIVE_MAX_JOB_MEMORY_MB` says another number. An analysis that needs more
ends alone, recorded as failed with that reason, and the server goes on.

An analysis with much to read reads several files at once, in threads of its
own: two on a machine with 4 GB, four from 8 GB and 4 processors up, none
beside it on 2 GB. The results are the same; the memory is not: the largest
project below took 2,952 MB with four, 2,197 MB with two and 2,048 MB with none.

Measured on 2026-12-29 on a machine with 4 processors and 16 GB, the server
built and started with Node's own defaults:

| Project | First analysis | Its memory at most | Again, nothing changed | Its memory at most | The server's at most | On disk (graph and kept facts) |
| --- | --- | --- | --- | --- | --- | --- |
| 320 files | 3 s | 207 MB | 1 s | 176 MB | 244 MB | 6 MB |
| 1,359 files (this repository) | 12 s | 945 MB | 3 s | 271 MB | 240 MB | 34 MB |
| 18,721 files | 149 s | 2,952 MB | 45 s | 1,888 MB | 309 MB | 974 MB |

The command line keeps to the same: the largest of these took 3,106 MB and
155 s, then 2,677 MB and 47 s, with the memory Node gives a program by itself.

An analysis writes to the disk what changed. Where nothing did, the graph is
not written to; a first one goes to the disk two to three times over. The
server's log says of each analysis how long it took and what took it: reading
the code and its history, the graph, the rules, the model.

## Configuration

`.env.example` lists every setting the code reads, with what it does and its
default; a test holds the list to the code, both ways. Production
(`NODE_ENV=production`) refuses to start when:

- `JWT_SECRET` is missing, shorter than 32 characters or a known placeholder;
- `SECRETS_ENCRYPTION_KEY` (encrypts the tokens, secrets and webhook addresses the server keeps) is missing or weak;
- `JWT_SECRET` and `SECRETS_ENCRYPTION_KEY` are the same value (one signs
  sessions, the other encrypts stored secrets: a leak of one must not be a leak
  of both);
- `DATABASE_URL` still holds a template placeholder (`<…>`), has no password,
  or has a default one (the user name, `password`, `changeme`);
- `CORS_ORIGIN` is unset or `*`.

In every environment the server refuses to start when one of its limits
(`RECURRSIVE_LLM_DAILY_TOKENS`, `RECURRSIVE_MAX_QUEUED_ANALYSES`,
`RECURRSIVE_MAX_JOB_MINUTES`, `RECURRSIVE_MAX_JOB_MEMORY_MB`,
`RECURRSIVE_MAX_REPOSITORY_MB`, `RECURRSIVE_MAX_REPOSITORY_FILES`,
`RECURRSIVE_MAX_SOCKETS_PER_ACCOUNT`, `RECURRSIVE_MAX_SOCKETS`) is set to
something other than a whole number
at or above its minimum (`RECURRSIVE_MAX_JOB_MINUTES`: at most 35000, about
as long as a timer holds), naming it: a limit nobody chose never applies
silently. Unset, each has its default (`.env.example`).

## Accounts and sign-in

- People come in by a link that an admin makes and hands over (People → Invite
  people; no email is sent), and each chooses their own password by it. A link
  works once, for a week; asked for again, the new one takes its place. A
  person who forgot their password gets a link to a new one the same way (their
  row on People), good for a day. In the address, what lets a person in follows
  a `#`, which browsers send to no server.
- **When nobody can sign in** (the only admin forgot their password), whoever
  runs the server makes that link where it runs:

  ```bash
  docker compose exec server node dist/bin.js password-link admin@example.com
  ```

  It takes a username or an email, and names the admins when neither is known.
- Password guessing is limited. Failed sign-ins are counted over 15 minutes:
  5 for one account from one address, 20 for one account from all addresses,
  20 from one address across all accounts. Past a limit the sign-in answers
  429 with `Retry-After` until the window ends. One address cannot lock a
  person out of their account from elsewhere (that takes failures from several
  addresses), and a successful sign-in clears that address's count for the
  account. The account is the one the typed name resolves to, so its username
  and its email share one count (a name that is no account is counted as
  typed), and wrong current passwords at a password change are counted on the
  same counters. The address is the client's as `TRUST_PROXY` resolves it;
  counts are kept in memory, so a restart clears them. A failed sign-in is
  logged with the account's id, or a short keyed hash of what was typed when
  it names no account: never the typed text, which is sometimes a password.
- Only an active account acts. A `disabled` account cannot sign in, and its
  sessions, token refreshes, API keys, agents and event stream stop working. A session
  acts with the account's role as it is now; a role an SSO
  sign-in changes ends the account's other sessions, as an admin's change does.
- One email is one account, whatever its case, and an account signs in one
  way: with a password, or through one SSO provider. An SSO sign-in for the
  email of a password account is refused (it never takes the account over or
  makes a second one); an admin deletes the password account first if the
  person is to sign in through SSO. An SSO account has no password and none
  can be set.
- Somebody can always administer the server: the only active admin cannot be
  demoted, disabled or deleted, an admin cannot lower or delete their own
  account, and an SSO provider cannot be deleted while every active admin signs
  in through it. Deleting a provider signs out everyone signed in through it.
- Deleting an account ends its sessions and agents, revokes its API keys and frees its
  username and email; what it did stays in the audit trail under its username.
  Disabling keeps the account and stops it signing in.
- The audit trail keeps changes (sign-ins, writes, deletions, administration)
  and reads apart, so opening pages never pushes who-changed-what out of it:
  the newest `AUDIT_MAX_EVENTS` changes (default 20,000) and the newest
  `AUDIT_MAX_READS` reads (default 5,000).

## Single sign-on (SAML 2.0)

People sign in from the dashboard's login page, which offers each provider an
admin has configured ("Sign in with …"). Signing in starts at Recurrsive; a
sign-in started at the identity provider's own portal is refused.

1. The server needs `PUBLIC_URL` (its own public address: the identity
   provider posts its answer there) and to know the dashboard's address:
   `DASHBOARD_URL`, or a `CORS_ORIGIN` that lists exactly one origin. Until
   both are there, the SSO page says what is missing and the login page offers
   no provider.
2. In the dashboard, SSO → Add provider, and type the provider's id: the form
   shows at once the two addresses to enter at the identity provider (from
   `GET /api/v1/sso/service-provider/<id>`, before anything is saved).
3. At the identity provider, create a SAML application with those addresses:
   the **reply (ACS) URL** (`<PUBLIC_URL>/api/v1/sso/callback/<id>`) and the
   **entity ID / audience** (`<PUBLIC_URL>/api/v1/sso/metadata/<id>`, which
   also serves the metadata). The assertion must be signed. The identity
   provider then gives its entity ID, its sign-on URL (https) and its signing
   certificate: enter them in the same form and save it.
4. The person's email must arrive as the NameID or as an attribute. The names
   identity providers use by default are read without configuration (`email`,
   `mail`, the `…/claims/emailaddress` URI of Entra ID, the LDAP OID); given
   and family name and groups likewise. A sign-in whose assertion names no
   email is refused with that reason.

Accounts and roles: the first sign-in of a person creates their account with
the provider's role for new accounts (or creates none, when "create an account
for anyone the provider signs in" is off). A group mapped to a role
(`platform-admins = admin`) gives that role at every sign-in, the highest when
several match; without a mapped group, a role an admin set here stays. An email
that already has a password account is refused (see "Accounts and sign-in").

When a sign-in does not complete, the person is back on the login page with
the reason (the assertion could not be verified, no email, no account,
disabled, the email signs in another way, it took too long); the server's log
has the detail. Between the identity provider's answer and the dashboard's
session there is a one-time code, valid for a minute, given only to the browser
that started the sign-in.

## Live updates

The dashboard's header says "Live" while the browser holds a connection to the
server's event stream; pages then update on their own when an analysis starts,
finishes or fails (whoever or whatever started it: a person, a schedule, a
push, or the server itself, to keep a project current) and when someone makes a decision on an opportunity.

- The browser connects to the **server** directly (`wss://<server>/ws`): a
  dashboard route cannot carry a WebSocket. Set `RECURRSIVE_WS_URL` on the
  dashboard to the server's public `wss://…/ws` address, and let the reverse
  proxy in front of the server pass WebSocket upgrades (Traefik, Caddy and
  nginx with `proxy_set_header Upgrade` do).
- The connection is opened with a one-time ticket the dashboard asks the server
  for (valid 30 seconds, one socket). The session stays in its HttpOnly cookie:
  it is not in the socket's address, in a proxy's log or within reach of the
  page's scripts. The server closes the stream of anyone whose session ended,
  within half a minute. It holds at most `RECURRSIVE_MAX_SOCKETS_PER_ACCOUNT`
  streams per account (default 20) and `RECURRSIVE_MAX_SOCKETS` in all
  (default 1,000); one more is closed with code 4029, and the dashboard tries
  again later.
- A page reads again at most once every three seconds while events keep
  coming, and not at all in a tab nobody is looking at (it reads once when it
  is looked at again).
- Without the connection nothing else breaks: the header says "Offline", a
  running analysis is still followed where it was started, and a reload shows
  what changed elsewhere. The connection is tried again for as long as the
  page is open.

## Security headers

All three services send them; nothing needs configuring.

- **Dashboard**: every page carries a Content-Security-Policy with a nonce made
  for that one response. Scripts run only when they carry it (`'strict-dynamic'`,
  no inline scripts, no `eval`), so markup that reached a page some other way
  does not run; the page may only reach the dashboard itself and the server's
  event stream (`RECURRSIVE_WS_URL`, see "Live updates"); it cannot be framed.
  Pages are rendered per request, which the nonce needs.
- **Website**: static pages, served with a policy that keeps scripts, styles,
  fonts, images and requests on the site's own origin and forbids framing. Its
  inline scripts and styles stay allowed: a prerendered page cannot carry a
  per-response nonce. The site loads nothing from anyone else: its fonts are
  downloaded when it is built and served by the site.
- **Server**: answers JSON under `default-src 'none'`; the API docs page sets
  its own, narrower policy.
- **HTTPS**: all three send `Strict-Transport-Security: max-age=31536000` (the
  dashboard and the website when the proxy in front says the request came over
  https, through `X-Forwarded-Proto`). It covers the host itself, not the
  other hosts of your domain: those are not Recurrsive's to decide. TLS is
  terminated by your reverse proxy.

## Backup and restore

What holds state, and what a restore needs:

| What | Where | Notes |
| --- | --- | --- |
| Server state (accounts, sessions, projects, analyses, decisions, schedules, audit) | `DATABASE_PATH` (SQLite, default `/app/data/server.db`) or the PostgreSQL of `DATABASE_URL` | With PostgreSQL, `/app/data` still holds the knowledge graphs |
| Knowledge graphs, one per project | `/app/data/graphs/` | Derived: the next analysis of a project writes its graph again. Until then the project's system map is empty |
| `SECRETS_ENCRYPTION_KEY` | The server's environment | Stored repository tokens, webhook addresses and signing secrets, and the push secret are unreadable without the key they were saved with. Keep it with the backup, not in it |

- **SQLite**: the server backs itself up while it runs. When the newest
  backup it keeps is a day old (`BACKUP_EVERY_HOURS`, 0 for never), or there is
  none, it takes one: it looks a minute after it starts and every ten minutes
  after, so a deploy or a restart postpones nothing, and a backup an admin
  took counts like any other. Each is a directory named for the
  moment (`20261208T214500Z`) under `/app/data/backups/` (`BACKUP_DIR`), holding
  `server.db` and `graphs/`: each a consistent snapshot taken with SQLite's
  online backup, one file each, checked with `PRAGMA integrity_check`. The
  newest 7 are kept (`BACKUP_KEEP`). An admin takes one at any moment with
  `POST /api/v1/backups` and lists them with `GET /api/v1/backups`; a backup
  never leaves the disk through the API. One backup is about the size of the
  data, so allow for `BACKUP_KEEP` times that on the volume. A backup beside the data survives a
  bad write or a mistake, not the loss of the volume: copy the directory off
  the machine, or point `BACKUP_DIR` at a volume that is stored elsewhere.
  Do not copy the live `.db` file by hand: the store is in WAL mode and the
  file alone can miss recent writes.
  **To restore**: stop the server; put the backup's `server.db` at
  `DATABASE_PATH` (removing any `-wal` and `-shm` files left beside it) and its
  `graphs/` in place of `/app/data/graphs/`; start the server. What happened
  after the backup was taken is gone; a project's graph is also rebuilt by its
  next analysis.
- **PostgreSQL**: `pg_dump` the database (`docker compose
  exec postgres pg_dump -U server server >
  server.sql`); the server's own backups then hold the knowledge graphs
  only, and say so. Restore with `psql` into an empty database, then start
  the server.
- **Upgrading**: deploy the new image on the same volume or database. A server
  told to stop (SIGTERM) starts nothing new, stops the analysis or graph
  import running on a worker, and gives what was running up to 5 s to record
  how it ended ("Interrupted: the server stopped…") before its stores close,
  within the 10 s Docker gives a container to stop. What it could not close then,
  the server that replaces it closes, once the stopped one's lease has lapsed
  (a minute at most; a rollout starts the new server before it stops the old
  one, and the new one never closes work the old one still runs): the
  analysis that was running is recorded in its project's history as failed
  with the same reason, running
  schedule runs and push deliveries still queued are marked
  interrupted, clones left behind are removed, and sessions that ended more
  than a day ago are pruned (as they are every hour). Analyses that were
  waiting their turn are asked for again, in the order they were, and before
  them the one a closing server stopped: a deploy loses none. One that was
  running when the process died without closing (a crash, out of memory) is
  not: it may be what ended it. A schedule's is asked for at its next time.

## Checklist

- TLS terminates at the reverse proxy, and `TRUST_PROXY` matches its hop count
  (proxies on a private network) or lists the proxy's addresses.
- `CORS_ORIGIN` is the dashboard's URL only.
- `/app/data`, and PostgreSQL when it holds the server state, are on persistent
  storage and backed up ("Backup and restore" below).
- Local paths can be analyzed only under `RECURRSIVE_ALLOWED_PATHS` (unset:
  none, so only git URLs work). Git URLs are cloned into `RECURRSIVE_CLONE_DIR`
  (default: a temporary directory) and removed after the analysis; a clone
  over `RECURRSIVE_MAX_REPOSITORY_FILES` (default 200,000) or
  `RECURRSIVE_MAX_REPOSITORY_MB` (default 2,048) is removed at once and
  refused. At most `RECURRSIVE_MAX_QUEUED_ANALYSES` analyses (default 20) wait
  behind the running one. An analysis that runs longer than
  `RECURRSIVE_MAX_JOB_MINUTES` (default 30) is stopped and recorded as
  failed, with that reason, so that the ones waiting have their turn; so is one
  that needs more than `RECURRSIVE_MAX_JOB_MEMORY_MB` ("How much memory it
  needs" above).
- Private repositories by URL: an admin stores a read-only token per git host
  (`PUT /api/v1/git-credentials/:host`, or Settings → Repository access). It is
  encrypted with `SECRETS_ENCRYPTION_KEY`, passed to git through environment
  config scoped to `https://<host>/` (never in arguments, URLs, records or
  logs), and never returned. Redirects are not followed, so the token reaches
  only that host. Changing the key makes stored tokens unreadable: save them
  again. URLs with embedded credentials are refused.
- Projects stay current by themselves: ten minutes after it starts, and every
  15 minutes from then on, the server asks each project's repository which
  commit its branch is at, and analyzes again what is out of date (code that
  moved, results of a different version of Recurrsive, answers about known
  vulnerabilities older than a day). After an upgrade each project is analyzed
  again this way, one after the other. It takes little: such an analysis starts
  only when nobody's runs or waits, and a project rests after it for nineteen
  times as long as it took, so one repository never takes more than a twentieth
  of the server's time, and a model explains one of them a day at most. An
  admin turns it off under Settings ("Staying current"), for one project under
  its settings. A repository that does not answer is said on its pages and in
  the log.
- Where the team works: an admin connects GitHub, GitLab, Bitbucket, Azure
  DevOps, Jira or Linear (Integrations → Issues and pull requests), one token for each host, and turns on
  for each project what Recurrsive does there: its opportunities worked as
  issues, and its proven fixes opened as pull or merge requests. The system is
  asked whose the token is before it is saved. It needs only what is turned on,
  which the page says for each system: on GitHub the permission Issues (read
  and write) for issues, Contents and Pull requests (read and write) for pull
  requests, on those repositories alone; on GitLab the scope `api`, and
  `write_repository` for merge requests; on Bitbucket an API token of an
  Atlassian account with the scopes `read:user`, `read:repository`,
  `write:repository`, `read:pullrequest` and `write:pullrequest` (each ends in
  `:bitbucket`); on Azure DevOps a token of one organization with the scopes Work
  Items (read and write) for issues and Code (read and write) for pull requests;
  on Jira an account that may create, comment on and move issues; on Linear a
  key that may create issues and comments. A token that may write contents is worth protecting as one. It is a
  different token from the read-only clone token, and what it does appears as
  its owner's: an account made for this is clearest. It is encrypted with
  `SECRETS_ENCRYPTION_KEY` like the clone tokens, sent only to that host
  through the outbound guard (public addresses only, or a host you allow with
  `OUTBOUND_ALLOWED_HOSTS`; no redirects), and never returned or logged. An
  issue links to its opportunity in the dashboard (`DASHBOARD_URL`, or the one
  origin `CORS_ORIGIN` lists).
- The server hands out the command line that matches it, with the server and the
  dashboard it opens on a person's own computer (`open`), to anyone who can reach
  it, without signing in: `curl -fsSL <dashboard>/install.sh | sh`, or
  `irm <dashboard>/install.ps1 | iex` on Windows (Agents → On your computer). It
  is the open-source program, 27 MB, the same for everyone. Whoever controls that
  address decides what those computers run: serve it over https. A computer
  without Node.js 22.12 or later fetches one from nodejs.org, or from
  `NODEJS_ORG_MIRROR` where it is set on that computer. The server's image makes
  the archive; one started from a checkout has it after
  `node scripts/packages.mjs bundle apps/server/install/archive`.
- Internal git hosts or webhook targets must be allowed explicitly
  (`OUTBOUND_ALLOWED_HOSTS`). Private addresses are refused by default.
- Optional: a language model. An admin chooses it in the dashboard (Settings,
  "Language model"): the provider's own list of models proves the key, which is
  then kept encrypted and never shown. An address given there is asked as a
  webhook's is: a public one over HTTPS, or a host you allow
  (`OUTBOUND_ALLOWED_HOSTS`, with `OUTBOUND_ALLOW_HTTP` for one without TLS).
  Or set it here, and it comes first and is changed here alone:
  `RECURRSIVE_LLM_API_KEY` (Claude by default, `RECURRSIVE_LLM_PROVIDER` and
  `RECURRSIVE_LLM_MODEL` to change it). The model
  answers what people ask in the dashboard and writes the fixes they ask for,
  as soon as there is one, and writes the explanations and the brief of an analysis once an admin turns
  them on. Settings turns the assistant off for everybody, and a project's
  own settings keep that project from every model, or leave its analyses
  unexplained. The model spends at most `RECURRSIVE_LLM_DAILY_TOKENS` tokens
  per UTC day (default 3,000,000; 0 for no limit), questions and fixes half of them at most; while the analysis setting
  `enable_reasoning` is off, only an admin can ask for it in an analysis.
- Optional: the lookup of known vulnerabilities (Settings, "Known
  vulnerabilities", or a repository's own `vulnerabilities.lookup`). The
  server then calls `https://api.osv.dev` in each analysis, sending the names
  and versions in the project's lockfiles; a server that cannot reach it says
  the lookup did not complete, and those analyses' gates do not pass. It
  needs no key and is off by default.
- Checking a deployment with scripts: give them an account of their own
  (an admin created for the purpose), not a person's. Recurrsive's own
  production keeps that account's credentials as `VERIFY_USER` and
  `VERIFY_PASSWORD` in the server's EasyPanel environment, where the checks read
  them; the server itself does not read them.

## Health

- `GET /health`: unauthenticated liveness, used by the container health check.
  It says the version, and the commit the server was built from (`commit`,
  null when the build did not record one).
- `GET /api/v1/health/detailed`: authenticated. Reports the version and
  its commit, uptime, store, memory and load.
- `GET /api/v1/config`: authenticated. Reports the effective configuration:
  store backend, analyzers, session lifetime and rate limit.

## Troubleshooting

- **The server exits at boot with "insecure configuration"**: the message lists
  each problem. Fix the named variables.
- **Setup says it is locked**: in production (`NODE_ENV=production`) the first
  admin can only be created with `SETUP_TOKEN`. Set it on the server (Docker
  Compose refuses to start without it) and enter the same value in the wizard.
  Once an admin exists, setup stays closed: sign in instead.
- **Clients get 429**: the response's `RateLimit-Limit` says which budget was
  spent. A signed-in account (a session or an API key) has
  `RATE_LIMIT_USER_MAX` requests a minute (default 600), wherever it comes
  from; requests that are not signed in share `RATE_LIMIT_MAX` (default 100)
  per address. For those, check that `TRUST_PROXY` is set: behind a proxy
  without it, every client shares the proxy's address.
- **Sign-in answers 429 "Too many failed sign-in attempts"**: the limits under
  "Accounts and sign-in". It ends by itself (`Retry-After` says when); behind a
  proxy without `TRUST_PROXY`, everyone shares one address and one limit.
- **Nobody can sign in any more**: `password-link`, under "Accounts and
  sign-in".
- **The header says "Offline"**: the browser cannot open the event stream.
  Check that `RECURRSIVE_WS_URL` on the dashboard is the server's public
  `wss://…/ws` address and that the proxy in front of the server passes
  WebSocket upgrades. The browser's console names the address it tried.
- **Webhooks never arrive**: the Webhooks page, `recurrsive webhooks list` and
  `GET /api/v1/webhooks/:id/deliveries` say how each delivery went, with the
  status code or the error. Private targets need `OUTBOUND_ALLOWED_HOSTS`. A
  message links to the dashboard when the server knows its address
  (`DASHBOARD_URL`, or the one origin `CORS_ORIGIN` lists).

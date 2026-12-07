# Architecture

This describes the code as it is. What is planned lives in
[ROADMAP.md](ROADMAP.md), not here.

## One pipeline, every surface

The CLI, the server and the MCP server all call one function,
`analyzeProject(root, options)` in `packages/engine/src/pipeline.ts`:

```
inventory ─► extract ─► graph ─► analyze ─► opportunities
(git ls-files) (facts)  (entities,  (rules →    (rank, effort,
                         relations)  findings)   impact)
```

`onStage` reports progress for each stage (`extract`, `graph`, `analyze`,
`opportunities`). The result holds the facts, the graph snapshot, findings,
ranked opportunities and stats.

### Inventory (`engine/src/inventory.ts`)

Files come from `git ls-files` (falling back to a walk that honours
`.gitignore`), so the analysis sees what the repository ships. Each file gets a
role: `source`, `script`, `test`, `fixture`, `generated`, `vendored`, `config`,
`docs`, `build`, `migration` or `asset`. Product-code rules only look at
`source`.

### Extraction (`engine/src/extract/`)

- `typescript.ts`: the TypeScript compiler API over TS, JS, TSX and JSX. It
  extracts symbols and complexity, imports (resolved, including tsconfig path
  aliases), HTTP endpoints (Fastify, Express, Hono, Koa, Nest, Next route
  handlers) with whether they validate input, outbound calls with whether they
  time out, LLM clients and calls (model, output cap, timeout, handling, schema
  validation), environment variables, dangerous sinks with taint from request
  input, error handling, performance patterns and JSX accessibility.
- `python.ts`: tree-sitter for the Python equivalents.
- `secrets.ts`: provider-specific credential patterns (no entropy check: a
  random-looking string alone is not reported).
  Values are redacted at extraction and never leave this module in full.
- `project.ts`: package manifests and lockfiles, docs (README, security policy,
  ADRs, env examples), CI workflows (with script expansion and action pinning),
  Dockerfiles, migrations and OpenAPI documents.

The output is the typed `ProjectFacts` contract (`core/src/types/facts.ts`), the
only input the rules see.

### Graph (`engine/src/graph.ts`, `packages/graph`)

Facts become entities (repository, file, module, function, class, endpoint,
model, dependency, pipeline, infrastructure resource) and relationships
(`contains`, `imports`, `depends_on`, `uses_model`; calls between functions are
not extracted)
with deterministic UUIDv5 IDs. `SqliteGraphClient.syncSnapshot` upserts and
prunes one source's snapshot in a transaction. Traversals use recursive CTEs
(`graph/src/queries/builders.ts`), and each query is tested against a real
SQLite graph. SQLite is the only graph store. The server keeps it at
`GRAPH_DB_PATH` (one file per project in `graphs/`), and the CLI at `.recurrsive/graph.db`.

### Rules (`packages/analyzers`)

A rule (`rules/framework.ts`) declares an ID, severity, **precision and its
basis**, rationale, fix, effort model and, optionally, the runtime data that
would quantify its impact. `check(facts, index)` returns hits, usually one per
file. `RuleAnalyzer` turns hits into schema-valid findings with deterministic
IDs and:

- skips rules disabled for the deployment;
- calibrates confidence from the project's own decisions with a Beta-binomial
  update weighted against the declared precision, and says so in the finding's
  `confidence_basis`.

There are 41 rules in 11 analyzers (`rules/index.ts`, `ANALYZER_DEFINITIONS`).

### Opportunities (`packages/opportunities`)

- `builder.ts`: one opportunity per rule, aggregating its findings. Effort is
  `base + per-occurrence × n` hours, shown as a t-shirt size. Impact is
  `quantified` (metric, range, formula, assumptions, evidence IDs) when an
  estimator has evidence. Otherwise it is `not_quantified`, naming the missing
  data.
- Runtime evidence (`engine/src/runtime.ts`): a project's production metrics
  in the Prometheus text format, read before the analysis (the server through
  its outbound guard, the CLI with `--metrics-url`, MCP with `metrics_url`; the
  token from the server's encrypted store or `RECURRSIVE_METRICS_TOKEN`). The
  read yields the alerts that fire and the AI spend the service measured over
  24 h. `productionEstimators` quantifies only what a measured series bounds:
  today, model calls without an output cap get "AI spend these calls are part
  of: 0 to the measured daily spend", with the series and the read named. Other
  impacts stay `not_quantified`, because aggregate metrics cannot be attributed
  to the code locations a finding names.
- `ranking.ts`: priority = `weight(severity) × confidence × (1 + log2(occurrences)) / √max(1, hours)`,
  with weights critical 40, high 10, medium 3, low 1 and info 0.3. Ties break by ID.
- `outcomes.ts`: `reconcileOpportunities(previous, current)` carries decisions
  forward and classifies each previous opportunity as validated, progress,
  regressed, resolved without being tracked, or new. `ruleFeedback` turns
  decisions into calibration counts.
- `sarif.ts`: the single SARIF 2.1.0 exporter, validated against the OASIS
  schema in tests.

### Explanations (`packages/reasoning`)

Optional. `explainOpportunities` asks an LLM for a plain-language explanation of
every open opportunity (four at a time; a decided one keeps the explanation it
has and is not asked about again). There are at most as many opportunities as
rules (41), one per rule. The model sees the
rule's evidence, up to forty locations, a few lines of code around up to four of
them and the impact measured from runtime evidence, so this text and these
excerpts are sent to the provider. Excerpts come from `readSourceExcerpt`, which
reads only regular files inside the checkout and never follows a symbolic link
(the engine's inventory does not follow them either, and server clones check
them out as plain files). Claude is called through the official SDK
(`claude-opus-5-5` by default, explicit effort, no sampling parameters), with
structured outputs for the answer's shape and server-side refusal fallbacks; a
declined or cut-off answer is a failure, never a partial explanation. The answer
is validated with zod, and `ungroundedFigures` rejects any explanation that
contains a number not present in the input; a rejected answer gets one more
try, told why.

Each explanation carries the SHA-256 of its input. A later run reuses it while
the input is unchanged (the model is not asked again) and drops it once the
input changes, even when explanations are off, so no explanation describes code
that is no longer there. The server reports progress per explanation and records
what the step did with each run (`explanations` in the analysis history:
written, reused, failed, stale dropped, model, first error, each failure with
its opportunity, and the tokens the model read and wrote). An open opportunity
without an explanation says why on its page. Nothing else depends on it.

## Server (`apps/server`)

Fastify 5. `createServer()` in `src/index.ts`:

- **Configuration**: in production it refuses to boot with missing, weak or
  placeholder `JWT_SECRET` / `SECRETS_ENCRYPTION_KEY` or with demo users on
  (`config/security.ts`). It trusts `TRUST_PROXY` hops for client IPs, each only
  when it is on a private network (or the listed proxy addresses), and applies
  a strict CSP.
- **Access**: deny by default. Every route gets an access check from its path
  and method (`middleware/access.ts`): public, viewer, analyst or admin. The
  route catalogue drives both enforcement and the generated OpenAPI document
  (`routes/openapi.ts`).
- **Sessions**: JWTs carry a server-side session ID with an absolute lifetime.
  Sessions are revoked on logout, password change, role change or disable
  (`middleware/sessions.ts`). Also: API keys, SAML SSO via `@node-saml`
  (`sso/saml.ts`), and first-run setup gated by `SETUP_TOKEN` with an atomic
  claim.
- **Validation**: JSON schemas on write endpoints (`schemas.ts` holds the shared
  fragments and password policy). Unknown fields are rejected, not stripped.
- **Outbound**: every user-supplied URL (webhooks, notifications, git clones, production metrics)
  goes through `security/outbound.ts`. It allows only public addresses, checks
  them at connect time, and follows no redirects.
- **State** (`state.ts`): runs analyses and applies the stored analysis
  defaults, disabled rules and calibration. It reconciles with the previous run,
  records outcomes, persists decisions and emits events.
- **Events** (`events/dispatch.ts`): analysis complete or failed, new
  opportunities, status changes, and validated or regressed outcomes go to
  webhooks (signed, retried, logged) and to Slack for what needs a person.
- **Store** (`store.ts`): a document store with one contract and two backends:
  SQLite (default, a file on a volume) and PostgreSQL (`DATABASE_URL`). Both run
  the same contract tests (`__tests__/store-contract.test.ts`).

## Dashboard, CLI, MCP, website

- `apps/dashboard`: Next.js. It talks to the server through its own `/api/v1`
  proxy route.
- `apps/cli`: commander. `analyze` runs the engine locally and writes
  `.recurrsive/`. Local commands read those outputs, and server commands use
  `RECURRSIVE_API_URL` and a token.
- `apps/mcp`: the MCP SDK over stdio. Local tools run the same engine in the
  MCP process and read its graph; server-backed tools call the server's API
  with `RECURRSIVE_API_URL` and an API key (`X-API-Key`), and turn an
  unreachable server, 401, 403 or `NO_ANALYSIS` into a message saying what to
  do. They are tested against the real server started in the test process.
- `apps/website`: the public site and docs.

## Deployment

`docker/Dockerfile` builds the server with `pnpm deploy` onto `node:22-alpine`,
running as a non-root user. `docker/docker-compose.yml` runs PostgreSQL for
server state, plus the server, dashboard and website. `easypanel.json` is the
EasyPanel template. See [DEPLOYMENT.md](DEPLOYMENT.md).

## Tests

`pnpm turbo run build typecheck lint test` runs everything; CI runs it with a
PostgreSQL service. The tests exercise real behaviour: the engine on a fixture
application, the server end to end (analyze, decide, fix, re-analyze, outcome
validated), graph queries on SQLite, the store on both backends, SARIF against
the OASIS schema, and webhooks with only the network boundary replaced.

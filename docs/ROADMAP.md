# Recurrsive — Roadmap

Rule: an item is ✅ only when verified end to end by running something (a test in CI, a command whose output is recorded). Everything else is 🟡 (exists, not verified / partially works) or ❌ (missing or broken). Evidence for the current state: [ASSESSMENT-2026-11-27.md](ASSESSMENT-2026-11-27.md).

The previous roadmap marked every component "✅ Complete" without enforcement; it is in git history.

## Current state (v0.5.7, 2026-11-28)

| Area | Status | Evidence |
|---|---|---|
| Build + typecheck | ✅ | `pnpm build && pnpm typecheck` pass |
| Lint | ✅ | `pnpm lint` 0 errors (was dashboard 107, cli 13, server 1); `react-hooks/set-state-in-effect` downgraded to warn, 19 sites to move to a shared data hook |
| Unit tests | ✅ | `turbo run build typecheck lint test --force` on 2026-11-28: 56 of 56 tasks, 2,287 tests passed, 0 failed, hermetic (MCP 140, of which 24 drive the server-backed tools against the real server in-process) |
| Dashboard/website typecheck | ✅ | added `typecheck` scripts (were unchecked; test type errors fixed) |
| CI | ✅ | GitHub Actions (build, typecheck, lint, hermetic tests, PostgreSQL 17 service for the store contract) on `claude/validation-baseline` |
| Production | ✅ | EasyPanel, validated end to end on 2026-11-28 as admin: git-URL analysis of chatbot-ui (75 findings → 16 opportunities, 1,022-entity graph, 4.7 s) and Express (5 → 4, 4.6 s); identical results on re-analysis; decision → reopen → 409 on an invalid transition; scheduled report generated and downloaded; logout revokes the token. Validation fixed three production bugs (git URLs refused when `RECURRSIVE_ALLOWED_PATHS` is set, 404 for invalid transitions, 400 for empty JSON bodies). Private repositories: Settings → Repository access validated in production on 2026-11-28 (a pasted URL saves a token for its host, the token appears nowhere in the page or the API, an invalid host is refused with a message, axe clean, fits at 390 px; the dummy token removed afterwards). Cloning a real private repository needs a read-only token from the owner (e.g. for WeRhythm) |
| Dogfooding | ✅ | `recurrsive analyze .` on this repository: 583 files in 2.3 s → 11 opportunities; the server-side ones fixed (unvalidated write endpoints, swallowed error, env docs), one rule's precision improved (blocking I/O only where requests are served: 20 → 2 hits) |
| CLI `analyze` on a local repo | ✅ | shared pipeline; WeRhythm (1,308 files): 12,996 entities, 128 findings → 9 ranked opportunities in ~6 s, spot-checked true positives; end-to-end CLI tests |
| Knowledge graph / digital twin | ✅ | deterministic UUIDv5 IDs (identical across runs, tested); SQLite snapshot sync upserts and prunes stale nodes; every query builder tested on a real SQLite graph; the unverified, injectable Apache AGE backend removed |
| Extraction | ✅ | `@recurrsive/engine`: TypeScript compiler AST (TS/JS/TSX) and tree-sitter (Python) → typed `ProjectFacts`; regex `parsers` package removed; Go not yet supported |
| Collectors | ❌ | repository facts come from the engine; `packages/collectors` is not imported by any product code. Being rebuilt as runtime evidence sources (Langfuse, Helicone, git churn) feeding impact estimators (in progress, agent paused by the spend limit) |
| Analyzers | ✅ | 41 rules in 11 analyzers over typed facts; each states detection precision + basis (= confidence); fixture tests for true positives and near-misses |
| Reasoning | ✅ | explanation-only: zod-validated, rejects invented figures; multi-agent debate/specialists removed |
| Opportunities / impact | ✅ | deterministic builder (no LLM); one ranking formula; impact `not_quantified` with the missing data named until runtime evidence exists |
| Reports (HTML/SARIF) | ✅ | one SARIF implementation, validated against the official OASIS 2.1.0 schema in tests; HTML report hardened against hostile imported data (test) |
| Server security | 🟡 | verified SAML; production refuses weak secrets/demo users/open CORS; deny-by-default access on all routes (enumeration test); server-side sessions (logout/revocation, finite refresh, revoke on password/role change; tested); atomic setup claim (concurrency test); rate limit keyed on proxy-aware `request.ip` (`TRUST_PROXY` hop count); SSRF guard with connect-time address checks (30 tests); audit log redacts `?token=`; strict CSP. Write endpoints validated by JSON schemas with one password policy; unknown fields rejected |
| Persistence | ✅ | one document-store contract, SQLite or PostgreSQL, both run by the same contract tests (ordering, NUL bytes, concurrent claims); multi-tenancy removed (it scoped nothing) |
| Production UX | ✅ | 2026-11-28, Playwright as admin on the live dashboard: 28 pages at 1440 px and 390 px with 0 console errors, 0 failed requests, 0 axe WCAG 2.1 AA violations, no horizontal overflow; 15 flows pass (sign-in, project from git URL → analyse → results → delete, decision → reopen, rule off/on, API key, scheduled report download, webhook, search, command palette, session revocation, sign-out). The review fixed analyzer precision (example code, published libraries), outcome semantics (a disappearance is not a fix; archive decisions stand), restore after restart, auto-registered projects, misleading metric labels and phone layout |
| Server values | ✅ | invented numbers removed (tech debt in dollars, uptime 99.9%, latency `hrtime % 10`, "resolved" = opportunity count); one documented health formula recorded per run; one `404 NO_ANALYSIS` answer before the first analysis; hand-written GraphQL with invented resolvers removed |
| Secrets management | removed | a generic secret store (dashboard page, API, CLI `secrets`, MCP `list_secrets`) that nothing in the product read; its "backend" (Vault, AWS, Azure, GCP) was stored and never used. Production held no secrets when it was removed (checked 2026-11-28). The credentials the product does use have their own stores: repository tokens and the push secret (encrypted with `SECRETS_ENCRYPTION_KEY`, now required in production), webhook secrets, API keys |
| Branches | ✅ | a project can name the branch it analyses (e.g. the one deployed: WeRhythm deploys `production`, its default branch is `main`); the same repository on two branches is two projects; clones fetch that branch; a push re-analyses the projects tracking the pushed branch; schedules analyse the project's branch; an unknown branch says so; a branch that could be read as a git option is refused (`push-hook.test.ts` on a real git server with two branches) |
| AI explanations | ✅ | were failing on current Claude models (the adapter sent `temperature`, which they reject, and capped answers at 700 tokens while thinking counts toward the cap); rebuilt on the official Anthropic SDK: `claude-opus-5-5` by default, explicit effort, structured outputs, server-side refusal fallbacks, typed errors, a refusal or truncation is a failure never a partial answer. Explanations now see a few lines of code at each location and run four at a time. Verified 2026-11-28 against the real API on WeRhythm's production branch: 9 of 9 opportunities explained, analysis included, in 32 s; tests against a local Messages-API server for the request shape, refusals, truncation and errors. Production (key from the WeRhythm service, set server to server, never printed; explanations on by default): chatbot-ui re-analysed with 10 of 10 top opportunities explained by `claude-opus-5-5` in 28 s, after one fix (a rejected answer gets one more try told why; HTTP status codes are not counted as invented figures) |
| Health index | ✅ | one formula in `@recurrsive/engine` (`health.ts`), used by the server, dashboard, CLI and MCP, so a repository gets the same number everywhere (tests assert the CLI's and MCP's number equals the engine's for the same findings). Every surface states what it is: severity points, 100 × e^(−points/200), weights chosen not measured, for comparing a project with itself over time. Replaced MCP's opportunity-based score and the CLI's "no percentage is computed" while the dashboard showed one |
| Timeline and snapshots | ✅ | rebuilt from what was recorded (2026-11-28): one snapshot per completed analysis with its stored health score and findings per dimension, outcomes attributed to the run that observed them, events for analyses, failures, verified fixes, progress, regressions and "no longer detected". Replaced an invented snapshot (health `100 − 2 × findings`, "+N / −0" changes, "incident" events from that score); runs recorded before scores were stored show "not recorded" (`timeline.test.ts`, `outcome-loop.test.ts`) |
| Scheduled reports | ✅ | UTC cron (validated, tested), every requested format stored and downloadable, analyzer filter applied, `report.generated` webhook (end-to-end test); each schedule names its project and re-analyses it first by default; "Run now" answers at once and the run completes in the background |
| Events | ✅ | webhooks fire for analysis, new opportunities, decisions and verified/regressed outcomes, with retries and stable delivery IDs; Slack for what needs a person (end-to-end test) |
| Dashboard | ✅ | rewritten on the real API (90 calls checked against the server's generated OpenAPI: 0 mismatches); HttpOnly session cookie with same-origin write checks; loading / error / empty states instead of zeros; fabricated AI panels, insights and trends removed; WCAG AA contrast; deployed 2026-11-28 |
| CLI | ✅ | server commands against the real API (smoke-tested against a running server 2026-11-28); local commands read `analyze` output |
| MCP | 🟡 | 28 tools (14 local on the engine, 14 server-backed), 11 resources, 14 prompts (2026-11-28). Server-backed tools and resources authenticate (`RECURRSIVE_API_KEY` → `X-API-Key`, or `RECURRSIVE_API_TOKEN` as a bearer token), send `User-Agent: recurrsive-mcp/<version>`, read the server's real response shapes and turn an unreachable server, 401, 403 and `NO_ANALYSIS` into what to do; verified against the real server started in the test process, which analyses the sample app twice through its API and verifies a fix (`apps/mcp/src/__tests__/server-backed.test.ts`, 24 tests), with the local tools on the real engine and the built binary over stdio. Removed because the server had no such data or they did nothing real: `list_plugins`, `list_tenants`, `get_benchmarks`, `take_snapshot`, `compare_analyses`, the tenants resource and seven prompts (forecasting, simulation, confidence, plugins, tenants, notification options, graph-snapshot diff). Still 🟡: the local `get_health_score` uses a different formula from the server's; not yet run against the production server |
| Website | ✅ | rewritten on 2026-11-28 to describe the product as it is: landing, product, docs (getting started with a CI workflow, CLI reference generated from --help and kept in sync by a test, API with webhook verification, deployment, how it works) and an honest changelog; a test fails if a removed feature is claimed again or the rule counts drift from the catalogue. Positioning beyond that waits for the owner's decisions |

## Product gaps: what a customer hits first (2026-11-28)

Ordered by how soon a real team would hit them, judged as the product and not only the code (see CLAUDE.md):

1. ✅ **Private repositories by URL**: per-host read-only tokens (Settings → Repository access, `PUT /api/v1/git-credentials/:host`), encrypted with AES-256-GCM, handed to git through environment config scoped to the host (never in arguments, URLs, records or logs), redirects not followed, credentials in URLs refused, an unreadable token (key changed) explained. Verified against a real HTTPS git server with Basic auth (`git-credentials.test.ts`: refused without a token with an actionable message, cloned and analysed with one, token never returned or stored in clear). Production: see the Production row.
2. ✅ **Re-analysis without a person**: a push to the default branch re-analyses the project (signed GitHub webhook: HMAC over the raw body checked before anything is read, delivery IDs handled once, a project already waiting is not queued twice, every delivery recorded with what was done; Settings → Re-analyse on push), and schedules re-analyse their project before reporting. Verified by `push-hook.test.ts` (a real git server: a fix pushed to main is validated with nobody clicking; unsigned, mis-signed, replayed, other-branch and unknown-repository deliveries change nothing) and `scheduling.test.ts`. Production, 2026-11-28: Settings → Re-analyse on push generated a secret shown once (absent from the page after reload and from the API), signed deliveries to the live server were verified (ping), answered with why (unknown repository) or refused (wrong signature, 401), listed in Settings (axe clean, fits at 390 px), and turning it off cleared the log and refused deliveries.
3. ✅ **Several repositories per team**: each project keeps its own results, decisions, outcomes, history and knowledge graph (`graphs/<hash>.db`; the old single graph moves to the last project on upgrade). Every analysis route takes `?project=<id or slug>` (default: the most recently analysed; unknown → 404 `UNKNOWN_PROJECT`); events name their project; the dashboard has a project picker (remembered per browser, pages reload on change, header names the project); CLI `--project`. Deleting a project deletes what was recorded about it. Exports now store their content when created and apply their filters, and SARIF exports use the one validated writer. Verified by `project-scope.test.ts` (two real analyses: separation, default, slug, 409 while busy, decisions, outcomes, timelines, exports, policies, snapshots, search, restart, delete).
4. 🟡 **Installing**: the repository is a GitHub Action (`action.yml`: builds only the CLI and its dependencies, analyses, writes SARIF, optional `fail-on`; inputs passed as environment variables, never interpolated into the script), run on this repository by CI's `action` job (first run 2026-11-28: built the CLI and analysed the repository in 21 s, report checked as SARIF 2.1.0 and uploaded). ⛔ An npm package (`npx recurrsive`) needs the owner's decision on the package name, the npm organisation and publishing; others can use the action only if this repository is public.
5. **Impact in money and time**: runtime evidence (Langfuse, Helicone, git churn) feeding impact estimators; in progress.
6. ✅ **MCP against a server** (verified against the real server in tests, 2026-11-28; not yet against production): the server-backed tools and resources authenticate with an API key or a bearer token and use the server's real responses: projects, health comparison, the timeline of recorded runs and a comparison of two runs, search, reports (Markdown, JSON, SARIF), batches, webhooks (register, test delivery, enable/disable, delete), audit log and secret metadata. Errors say what to do (unreachable server → `RECURRSIVE_API_URL`; 401 → `RECURRSIVE_API_KEY`; 403 → the server's role message; `NO_ANALYSIS` → analyse on the server first). Evidence: `server-backed.test.ts` runs the real server in-process on an ephemeral port, creates the API key through the API, analyses the sample app twice with a verified fix in between and drives every server-backed tool and resource through a real MCP client (24 tests, no mocks).
7. ✅ **First run**: before any analysis the Overview offers the analysis itself: paste a git URL, follow the progress, and the overview appears when the run completes (private repositories and several repositories point to Settings → Repository access and Projects; viewers are told who runs it). Tested in `overview-first-run.test.tsx`.

## Open decisions (owner)

Positioning and wedge, name and category, the open-core boundary (what is free and what is paid), pricing. The website describes the product as it is and makes no claims that depend on these.

## Phase 0 — Stop the bleeding (now)

- [x] CI workflow: install, build, typecheck, lint, hermetic tests on every PR
- [x] Lint clean across all packages (0 errors)
- [ ] Dashboard data fetching via one hook; re-enable `set-state-in-effect` as error
- [x] Website: remove false claims and fake data; no form discards input
- [ ] Website: rewrite landing/product copy for the chosen wedge (needs decision a/b)
- [x] Server: SAML verified via a vetted library; refuse to boot with default/weak secrets or demo users in production; deny-by-default authorization with a route-enumeration test; auth on export/download
- [x] Server (high): setup race, X-Forwarded-For rate-limit bypass, SSRF guard (webhooks, notifications, git clone), token revocation + finite refresh, audit log without `?token=`, CSP
- [x] Production server image builds (`docker/Dockerfile`, pnpm deploy) and analyses a mounted repository end to end

## Phase 1 — The core loop (pending owner decisions a–d)

connect → digital twin → evidence-backed findings → ranked opportunities with honest impact + validation plan → act → verify outcome.

- [x] One shared pipeline package (`@recurrsive/engine`) used by CLI, MCP and server
- [x] Deterministic entity IDs; graph snapshot sync (upsert + prune)
- [ ] Incremental extraction keyed on file hashes (API exists: `onlyFiles`; not yet wired to change detection)
- [x] AST-based extraction producing a typed fact contract that analyzers consume (compile-time enforced: rules read `ProjectFacts`, not untyped properties)
- [x] Confidence = stated detection precision per rule (basis documented on every finding); calibration from accepted/rejected outcomes still to do
- [x] Deterministic opportunity path (works without an LLM); impact `not_quantified` unless evidence exists
- [ ] Evidence-based impact estimators from runtime data (Langfuse/Helicone usage → LLM cost ranges; APM → latency)
- [x] LLM output zod-validated, restricted to explanation
- [x] CI gate: `recurrsive analyze --fail-on <severity>` exits 2
- [x] Store verified on PostgreSQL and SQLite (contract tests in CI); tenancy removed rather than faked
- [x] Outcome verification: decisions persist and carry over between runs; implemented opportunities are validated when their rule stops firing (before/after occurrences recorded), progress and regressions logged (`GET /api/v1/outcomes`); end-to-end server test
- [x] Confidence calibration from the project's decisions (Beta-binomial on confirmations vs. false-positive rejections)
- [x] Rules catalogue with per-deployment enable/disable (`GET/PUT /api/v1/rules`)
- [x] Safe reports (escaped HTML, schema-valid SARIF, single implementation)
- [x] CLI ✅ / dashboard ✅ / MCP authenticated end to end against the server (MCP: against the real server in-process, `server-backed.test.ts`; not yet run against production)
- [x] Webhooks and notifications driven by real events

## Removed (fabricated or hollow) — 2026-11-27

Removed from server, dashboard, CLI and MCP because they returned invented data or did nothing real:
Recurrsive Cloud tiers/prices/SLAs, partners & certification, marketplace, ecosystem overview, simulations and
"generated PRs" (invented latency/cost/health deltas), forecasting (extrapolated an arbitrary score), plugins
(installs that loaded nothing), intelligence packs (could never be created), confidence "predictions",
experiments. Real replacements planned: a rules catalogue with per-project rule configuration (instead of
plugins/packs) and an outcome-verification loop (instead of confidence predictions).

Also removed 2026-11-28: multi-tenant routes and data masking (stored settings nothing enforced), the Apache AGE graph backend, fake config settings (`/config/features`, toggles nothing read), webhook events nothing emitted, the plugin SDK and aspirational architecture docs.

Also removed 2026-11-28 from MCP: tools that called server routes that do not exist (`list_plugins`, `list_tenants`, `get_benchmarks`, `take_snapshot`) or claimed a comparison they did not make (`compare_analyses`), the tenants resource, and prompts for removed features or invented options (`forecast_health`, `simulation_review`, `confidence_analysis`, `plugin_evaluation`, `tenant_optimization`, `configure_notifications`, `snapshot_comparison`). The server-backed resources no longer show an empty list or invented text ("All projects show positive health trends") when the server fails; their tests no longer mock the HTTP client with invented data.

The hand-written OpenAPI files (28 of ~200 operations) were replaced by a document generated from the
registered routes (`GET /api/v1/openapi.json`), including each operation's required role.

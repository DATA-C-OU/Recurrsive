# Recurrsive — Roadmap

Rule: an item is ✅ only when verified end to end by running something (a test in CI, a command whose output is recorded). Everything else is 🟡 (exists, not verified / partially works) or ❌ (missing or broken). Evidence for the current state: [ASSESSMENT-2026-11-27.md](ASSESSMENT-2026-11-27.md).

The previous roadmap marked every component "✅ Complete" without enforcement; it is in git history.

## Current state (v0.5.7, 2026-11-27)

| Area | Status | Evidence |
|---|---|---|
| Build + typecheck | ✅ | `pnpm build && pnpm typecheck` pass |
| Lint | ✅ | `pnpm lint` 0 errors (was dashboard 107, cli 13, server 1); `react-hooks/set-state-in-effect` downgraded to warn, 19 sites to move to a shared data hook |
| Unit tests | ✅ | `turbo run test --force`: 2,422 passed, 0 failed, hermetic |
| Dashboard/website typecheck | ✅ | added `typecheck` scripts (were unchecked; test type errors fixed) |
| CI | ✅ | GitHub Actions (build, typecheck, lint, hermetic tests) green on `claude/validation-baseline` — run #2, 2026-11-27 |
| CLI `analyze` on a local repo | ✅ | shared pipeline; WeRhythm (1,308 files): 12,996 entities, 128 findings → 9 ranked opportunities in ~6 s, spot-checked true positives; end-to-end CLI tests |
| Knowledge graph / digital twin | 🟡 | deterministic UUIDv5 IDs (identical across runs, tested); SQLite snapshot sync upserts and prunes stale nodes; AGE backend still unverified |
| Extraction | ✅ | `@recurrsive/engine`: TypeScript compiler AST (TS/JS/TSX) and tree-sitter (Python) → typed `ProjectFacts`; regex `parsers` package removed; Go not yet supported |
| Collectors | 🟡 | repository facts now come from the engine; runtime collectors (Langfuse, Helicone, OTel, APM, cost) not yet feeding impact quantification |
| Analyzers | ✅ | 41 rules in 11 analyzers over typed facts; each states detection precision + basis (= confidence); fixture tests for true positives and near-misses |
| Reasoning | ✅ | explanation-only: zod-validated, rejects invented figures; multi-agent debate/specialists removed |
| Opportunities / impact | ✅ | deterministic builder (no LLM); one ranking formula; impact `not_quantified` with the missing data named until runtime evidence exists |
| Reports (HTML/SARIF) | ✅ | one SARIF implementation, validated against the official OASIS 2.1.0 schema in tests; HTML report hardened against hostile imported data (test) |
| Server security | 🟡 | verified SAML; production refuses weak secrets/demo users/open CORS; deny-by-default access on all routes (enumeration test); server-side sessions (logout/revocation, finite refresh, revoke on password/role change; tested); atomic setup claim (concurrency test); rate limit keyed on proxy-aware `request.ip` (`TRUST_PROXY` hop count); SSRF guard with connect-time address checks (30 tests); audit log redacts `?token=`; strict CSP. Open: tenant isolation (needs persistence rework) |
| Persistence | ❌ | generic kv JSONB, no migrations/tenancy |
| Dashboard | 🟡 | wired to API; fake chat; errors shown as zeros |
| MCP | ❌ | 27/42 tools always 401 |
| Website | 🟡 | fictional pages removed (cloud, billing, partners, marketplace, pricing, about, blog); contact routes to GitHub; API example matches the real endpoint. Landing/product copy still to be rewritten for the chosen positioning |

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
- [ ] Postgres schema with migrations, transactions, tenant scoping
- [x] Outcome verification: decisions persist and carry over between runs; implemented opportunities are validated when their rule stops firing (before/after occurrences recorded), progress and regressions logged (`GET /api/v1/outcomes`); end-to-end server test
- [x] Confidence calibration from the project's decisions (Beta-binomial on confirmations vs. false-positive rejections)
- [x] Rules catalogue with per-deployment enable/disable (`GET/PUT /api/v1/rules`)
- [x] Safe reports (escaped HTML, schema-valid SARIF, single implementation)
- [ ] CLI/MCP/dashboard authenticated end to end against the server

## Removed (fabricated or hollow) — 2026-11-27

Removed from server, dashboard, CLI and MCP because they returned invented data or did nothing real:
Recurrsive Cloud tiers/prices/SLAs, partners & certification, marketplace, ecosystem overview, simulations and
"generated PRs" (invented latency/cost/health deltas), forecasting (extrapolated an arbitrary score), plugins
(installs that loaded nothing), intelligence packs (could never be created), confidence "predictions",
experiments. Real replacements planned: a rules catalogue with per-project rule configuration (instead of
plugins/packs) and an outcome-verification loop (instead of confidence predictions).

The hand-written OpenAPI files (28 of ~200 operations) were replaced by a document generated from the
registered routes (`GET /api/v1/openapi.json`), including each operation's required role.

# Recurrsive — Roadmap

Rule: an item is ✅ only when verified end to end by running something (a test in CI, a command whose output is recorded). Everything else is 🟡 (exists, not verified / partially works) or ❌ (missing or broken). Evidence for the current state: [ASSESSMENT-2026-11-27.md](ASSESSMENT-2026-11-27.md).

The previous roadmap marked every component "✅ Complete" without enforcement; it is in git history.

## Current state (v0.5.7, 2026-11-27)

| Area | Status | Evidence |
|---|---|---|
| Build + typecheck | ✅ | `pnpm build && pnpm typecheck` pass |
| Lint | ✅ | `pnpm lint` 0 errors (was dashboard 107, cli 13, server 1); `react-hooks/set-state-in-effect` downgraded to warn, 19 sites to move to a shared data hook |
| Unit tests | ✅ | `turbo run test --force`: 3,303 passed, 0 failed, with a fake `GITHUB_TOKEN` set (collectors strip ambient credentials); vitest aligned to 3.2 everywhere |
| Dashboard/website typecheck | ✅ | added `typecheck` scripts (were unchecked; test type errors fixed) |
| CI | 🟡 | `.github/workflows/ci.yml` added (build, typecheck, lint, test); ✅ once a run is green on GitHub |
| CLI `analyze` on a local repo | 🟡 | runs; false positives; 0 opportunities without an LLM key |
| Knowledge graph / digital twin | 🟡 | random IDs per run, no incremental model; AGE untested, injectable |
| Parsers | 🟡 | regex extraction; tree-sitter output discarded; no Go grammar |
| Collectors | 🟡 | 5/14 used; several hollow; failures silent |
| Analyzers | ❌ | 126/155 property keys never produced → systematic false positives |
| Reasoning | 🟡 | adapters real; output unvalidated; 4/19 specialists enabled |
| Opportunities / impact | ❌ | no deterministic path; impact numbers LLM-invented |
| Reports (HTML/SARIF) | ❌ | stored XSS; SARIF fails 2.1.0 schema |
| Server security | 🟡 | SAML via @node-saml (signature, audience, issuer, expiry, replay, InResponseTo; 9 tests with real signatures); production refuses weak/placeholder secrets, demo users, open CORS (verified: `NODE_ENV=production node dist/bin.js` exits 1); deny-by-default access on all 207 routes (12 public, 110 viewer, 26 analyst, 59 admin) with an enumeration test. Open: setup race, rate-limit bypass, SSRF, token revocation, tenant isolation, CSP |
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
- [ ] Server (high): setup race, X-Forwarded-For rate-limit bypass, SSRF guard (webhooks, notifications, git clone), token revocation + finite refresh, audit log without `?token=`, CSP

## Phase 1 — The core loop (pending owner decisions a–d)

connect → digital twin → evidence-backed findings → ranked opportunities with honest impact + validation plan → act → verify outcome.

- [ ] One shared pipeline package used by CLI, MCP and server
- [ ] Deterministic entity IDs; incremental twin
- [ ] AST-based extraction producing a typed fact contract that analyzers consume (test: every key an analyzer reads is produced somewhere)
- [ ] Evidence-derived confidence (no literals)
- [ ] Deterministic opportunity path (works without an LLM); impact only from evidence, as ranges with formula + assumptions, else "not quantified"
- [ ] LLM output zod-validated, restricted to explanation
- [ ] Postgres schema with migrations, transactions, tenant scoping
- [ ] Outcome verification: re-measure after action and record the delta
- [ ] Safe reports (escaped HTML, schema-valid SARIF, single implementation)
- [ ] CLI/MCP/dashboard authenticated end to end against the server

## Frozen until the loop is proven

Marketplace, partners, cloud, forecasting, plugin ecosystem, extra dashboard pages beyond the loop.

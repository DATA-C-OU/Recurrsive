# Recurrsive Assessment — 2026-11-27 (v0.5.7)

Convention: every number here came from running a command or reading the cited line. Claims elsewhere in the repo that are not reproducible this way are treated as unverified.

## Baseline (run)

| Check | Result |
|---|---|
| `pnpm install && pnpm build && pnpm typecheck` | pass |
| `pnpm lint` | **fail** — dashboard 107 errors, cli 13, server 1 |
| `pnpm test` | 3,329 / 3,331 pass. 2 failures are non-hermetic (collectors github "returns empty results without a token", integration pipeline): they read ambient `GITHUB_TOKEN` and call api.github.com |
| CI | none — `.github` had only templates |
| E2E `node apps/cli/dist/bin.js analyze <dir>` | runs; false "Missing project README" on a dir with one; on this repo the 6 CRITICAL findings are fixture strings in `packages/parsers/src/__tests__/ai-patterns/detector.test.ts`; 39 findings → 0 opportunities without an LLM key (`apps/cli/src/commands/analyze.ts:539-547` builds `new OpportunityManager([])`) |

## Product

1. "Engineering Intelligence" overlaps the existing Software Engineering Intelligence category (Jellyfish, LinearB, Swarmia, DX, Faros: delivery metrics). The PRD's "new category" claim does not hold.
2. The headline promise (e.g. "+2.1% conversion, $380K/yr") cannot be delivered: no product-analytics collector exists and no code computes money. Impact text is LLM-generated (`packages/reasoning/src/synthesizer.ts:293` asks the model to "be specific and quantitative"), which contradicts PRD §2.1. Direction: quantify only where evidence exists (billing, APM, traces, incidents), as ranges with stated formula and assumptions; otherwise "not quantified".
3. Buyer (CTO, decision confidence) ≠ experience (CLI listing static findings); time-to-value is long.
4. Generic checks (README, SECURITY.md, lockfile) compete with free tools. The differentiated part is AI-system intelligence (AI pattern detection, Langfuse/Helicone/Arize, LLM cost/quality).
5. Business model: everything is Apache-2.0 and Enterprise is on by default (`apps/server/src/routes/index.ts:117`, `!== 'false'`). No licensing or billing code.
6. Surface sprawl (48 dashboard pages, marketplace, partners, cloud, forecasting) while the core loop is broken.

Recommended direction: one loop, end to end — connect → digital twin → evidence-backed findings → ranked opportunities with honest impact and a validation plan → act → verify outcome. First wedge: teams shipping LLM features. Freeze marketplace/partners/cloud until the loop works.

Open decisions for the owner: (a) wedge/market, (b) name/category, (c) open-core/paid boundary, (d) build plan approval.

## Server (~10–15% production-ready)

- Persistence: one generic `kv_store(table,id,JSONB)`, no schema/migrations/transactions (`src/store.ts`). Singleton in-memory `ServerState` (`state.ts:1173`), one live project. AGE silently falls back to in-memory (`state.ts:257-270`).
- **Critical**: SAML has no signature verification, regex-parsed, groups→admin (`routes/sso.ts:89-166`). `easypanel.json:45` ships `ALLOW_DEMO_USERS=true` (admin/admin) and `JWT_SECRET=change-me-in-production`; the guard only rejects `recurrsive-dev-secret` (`middleware/auth.ts:30-41`); same in `docker-compose.yml:54`. Unauthenticated export/download of all findings (`routes/export.ts:184,241,278`). `requireRole` on ~15 of ~204 routes; no tenant isolation.
- **High**: setup race (`setup.ts:74-79`); rate-limit bypass via `X-Forwarded-For: 127.0.0.1` (`rate-limit.ts:80-146`); SSRF (`notifications.ts:111,248`, webhooks PATCH `:437`, git clone `state.ts:313-340`); no token revocation, infinite refresh (`auth.ts:155-170`), fake sessions list; secret store default key (`secrets.ts:31`), decrypt never called; audit log capped at 1,000 and records WS `?token=`; CORS reflects any origin; CSP off.
- Fabricated data: cloud partners/prices (`cloud.ts:104-300`), seeded plugins (`plugins.ts:83-93`), PR simulation numbers (`simulation.ts:258-292`); `dispatchWebhookEvent` never called. OpenAPI covers 28 of ~204 operations.

## Collect / graph / parse

- Zod mostly decorative. Random IDs every run → graph wiped per analysis (`parsers/src/pipeline.ts:213`, server `state.ts:455`); no incremental model.
- AGE backend untested against a real DB; injection via `$$` in `escapeCypher` (`graph age.ts:47,357`); properties/tags round-trip to `{}` (`age.ts:206-255`).
- Tree-sitter tree parsed then discarded; extraction is regex (`extractors/typescript.ts:296` etc.); no Go grammar. AI detector matches substrings including comments (`detector.ts:338`).
- 5 of 14 collectors used by apps; OTel/cloud-cost/APM/Arize hollow; failures return empty with `errors: []`; docs collector edges point at random UUIDs (`docs/collector.ts:613`).

## Intelligence

- 126 of 155 property keys read by analyzers are never written by any parser/collector → systematic false positives. Example: analyzers read `properties.method`, parser writes `http_method` (`security/analyzer.ts:414` vs `typescript.ts:852`). 243 hardcoded confidence literals.
- Reasoning: real OpenAI-compatible and Anthropic adapters, but output is `JSON.parse as T` (unvalidated); 4 of 19 specialists enabled; shallow debate (`protocol.ts:175,285`); server swallows 401 → 0 opportunities silently; learning/memory is dead code; two conflicting ranking formulas (`judge.ts` vs `ranking.ts`); "reduce" metrics score 0 (`judge.ts:179`).
- Stored XSS in the HTML report (`presentation html.ts:292,300`). SARIF invalid against 2.1.0 (0-based columns, unencoded URIs; `opportunities/sarif.ts:132`), duplicated in two packages. Policy engine ~75% sound; unknown identifiers evaluate to false silently (`evaluator.ts:455`).

## Surfaces

- Dashboard (~70%): fake AI chat (`components/ai-chat-panel.tsx:38-117`), errors rendered as zeros, 3 missing endpoints, JWT in localStorage and a non-HttpOnly cookie, no CSP, `text-muted` contrast 2.72:1 (fails AA).
- CLI: login never succeeds (`login.ts:172-175`), ignores the `{data}` envelope (`config.ts:78-103`), 8 missing endpoints.
- MCP: 27 of 42 tools always 401 (`api.ts` sends no auth); `analyze_project` reads any path.
- Pipeline duplicated 3× (cli `analyze.ts`, mcp `state.ts`, server `state.ts`).
- Website (legal exposure, fix first): false SOC 2 Type II / ISO 27001, 99.99% SLA, "available" regions and api.recurrsive.dev, prices/trials, fake Stripe invoices and usage, fictional partners/team/customers, fake marketplace stats; contact/submit/apply forms only `setTimeout` (leads lost).

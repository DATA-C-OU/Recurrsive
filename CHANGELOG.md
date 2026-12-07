# Changelog

All notable changes to this project are documented here. The format is based
on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Nothing has been released yet: there are no tags or published packages.
Entries numbered 0.1 to 0.5.8 that this file used to carry described an
earlier prototype whose simulated features were removed in the rebuild below;
they remain in the git history.

## [Unreleased]

### The product

- One deterministic pipeline (`analyzeProject()` in `@recurrsive/engine`:
  TypeScript compiler and tree-sitter extraction, SQLite knowledge graph) used
  by the CLI, the server and MCP: the same code gives the same IDs, ranking
  and output.
- 41 rules in 11 analyzers, each stating its detection precision and basis;
  confidence recalibrated by a project's own decisions.
- Opportunities with effort formulas; impact quantified only from evidence,
  "not quantified" otherwise.
- The outcome loop: decisions carry over between analyses; a tracked fix is
  verified when its findings are gone on re-analysis; regressions reopen;
  findings that disappear without a tracked change are archived as "no longer
  detected", not counted as fixes.
- Every opportunity shows where it ranks among the open ones and what its
  priority is made of: severity weight × confidence × (1 + log2 occurrences) /
  √effort hours, with its own numbers (API `ranking`, dashboard, CLI
  `opportunities --detail`, MCP).
- Reasoning by a language model (Claude by default), for every open
  opportunity after an analysis that asks for it: what is wrong here and why
  it matters; a reading of each location whose code it was shown (confirmed,
  likely a false positive, or unclear, and why); what its priority is made of
  and whether the project makes it more or less urgent than its rank; what the
  effort consists of and whether the estimate looks low or high; a fix plan
  and caveats. Then a brief of the whole analysis: where to start, what looks
  like noise here, and what drives the health index (dashboard Overview, API,
  MCP, Markdown, HTML and JSON reports). The model sets no score, rank,
  severity, effort or impact; an answer with a figure the evidence does not
  contain, an explanation that skips a shown location, or a brief naming an
  opportunity it was not given is rejected. Explanations and briefs are reused
  while their input is unchanged and dropped once it changes; each run records
  what was written, reused or failed (and why, per opportunity) and the tokens
  the model read and wrote.
- SARIF 2.1.0 validated against the OASIS schema; `--fail-on` for CI gating.
- One health index for every surface (server, dashboard, CLI, MCP), with its
  formula stated: severity points, 100 × e^(−points/200), for comparing a
  project with itself over time.

### Server and dashboard

- Several repositories per server: each project keeps its own results,
  decisions, outcomes, history and knowledge graph. A request names its
  project (`?project=`, the CLI's `--project`, MCP's `RECURRSIVE_PROJECT`);
  a server with several refuses one that names none, so what it reads never
  switches because another project was analysed. The dashboard has two
  levels: the workspace, and each project on its own pages
  (`/projects/<slug>/…`) with a breadcrumb that switches project.
- Private repositories by URL: per-host read-only tokens, encrypted, scoped to
  their host, never shown again.
- Re-analysis without a person: a push to the branch a project tracks
  re-analyses it (signed GitHub webhook), and schedules (each of one project,
  deleted with it) re-analyse their project before writing their report.
- API keys are personal: each person creates their own; a key acts as its
  owner, never above the owner's current role.
- Timeline and snapshots built only from what each analysis recorded.
- Exports store their content when created and apply their filters.
- Deny-by-default roles, SAML SSO, revocable sessions, a setup token for the
  first admin, SSRF protection, signed and retried webhooks, Slack
  notifications, an audit trail.
- Dashboard rewritten on the real API: no invented numbers, WCAG 2.1 AA checks,
  works on phones.
- MCP server-backed tools authenticate with an API key and read the server's
  real data, or say what to do when they cannot.

### Open source

- Everything in the repository is and stays Apache-2.0, SAML SSO and the audit
  trail included; no feature is held back for a paid plan (docs/STRATEGY.md).
  The server's `ENABLE_ENTERPRISE` switch, which could turn SSO off as a
  "tier", is removed: the SSO routes are always registered (admin-only, and
  inactive until an admin configures a provider).
- The EasyPanel template defaults to Claude (`RECURRSIVE_LLM_PROVIDER=anthropic`),
  as the documentation says.

### Fixed

- A rule nobody had decided on said its confidence was "calibrated with this
  project's decisions (0 confirmed, 0 false positive)" from the second
  analysis on; only rules with a decision are calibrated, and say so.
- Reports labelled the number of opportunities "Total Findings" (the CLI
  relabelled it afterwards); they say "Opportunities". The JSON report no
  longer links a schema at an address that serves none.

### Removed

- Simulations, forecasting, multi-agent debate, the plugin marketplace,
  multi-tenancy, data masking, GraphQL and the Apache AGE backend: they
  returned invented data or did nothing.

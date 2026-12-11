# Recurrsive: strategy

Decided on 2026-12-07 (the owner delegated positioning, the open-source boundary
and pricing). Every statement about the product below is true today; what is
not built yet says so and what it needs. What exists: `README.md`; the record
of what was verified: `docs/ROADMAP.md`.

## Positioning

**Recurrsive tells a software team what to fix first, shows the evidence, and
checks on the next analysis that the fix landed.**

For engineering leads and staff engineers of teams building TypeScript,
JavaScript or Python products. Sharpest for teams shipping features that call
language models, and for teams that work with coding agents.

What makes it different, each part true today:

| | What it means | Where it is |
|---|---|---|
| Ranked, not listed | One opportunity per rule, ranked by the risk a fix removes per hour of work (the severity weights of its locations × confidence ÷ effort hours), with the formula and its numbers shown | every surface (`ranking`) |
| Verified outcomes | A fix counts when its rule stops firing after a tracked change; regressions reopen; what merely disappears is not counted | the outcome loop |
| Impact from evidence only | Quantified from production metrics when they exist; otherwise "not quantified", naming the data that would quantify it | production metrics |
| A model that reads, never invents | It checks each finding against the code, says what each priority and effort mean in this project, and briefs the analysis; it sets no number, and an answer with a figure that is not in its evidence is rejected | reasoning |
| Yours to run | Apache-2.0, self-hosted; code leaves your server only when you configure a model provider, and the names and versions of installed packages only when you ask for the lookup of known vulnerabilities | the whole repository |
| One pipeline everywhere | The CLI and CI (SARIF, `--fail-on`), the dashboard and API, and MCP for coding agents give the same findings and ranks | `analyzeProject()` |

For teams shipping AI features: 7 of the 49 rules are about calls to language
models (timeouts, output limits, unvalidated structured output, retired and
hard-coded models, observability, unhandled failures), and the AI spend a
deployment reports is read from its metrics.

### Where it fits next to other tools

Broad scanners (SonarQube, Semgrep, DeepSource, Codacy) find many kinds of
issues across many languages. Recurrsive has 49 rules for three languages; it
ranks what it finds, explains it, and verifies the fix, and it reads production
metrics. It complements a linter or SAST tool, it does not replace one.
Behavioural analysis from git history (CodeScene) is not something Recurrsive
does: it does not read git history.

### What it is not

- Not a coding assistant: it does not write the fix (an agent can, through MCP).
- Not observability: it reads one metrics endpoint per project, it does not
  collect telemetry.
- Not a linter or SAST replacement.

## Open source

**Everything in this repository is and stays Apache-2.0**: the engine, the 41
rules, the CLI, the GitHub Action, the MCP server, the API server and the
dashboard, including SAML SSO, roles, API keys, the audit trail, scheduled
reports, webhooks, private repositories and production metrics.

- No feature is held back for a paid tier, and none moves from open to paid
  later. Security features (SSO, audit) are never paid extras.
- The server's `ENABLE_ENTERPRISE` switch, which gated a "Tier 2" holding one
  feature (SSO), is removed: SSO is part of the server.

Why:

1. Recurrsive has no users yet: adoption matters more than protecting revenue.
2. A tool that reads source code earns trust by being inspectable and running
   on its users' own servers.
3. The code is already published under Apache-2.0; holding features back would
   need licence-enforcement code, which is cost with no value to a user.
4. Paid SSO and audit trails are widely resented, and they are what security
   teams ask for first.

What would change this: if a third party sells Recurrsive as a hosted service
in competition, future versions of the server and dashboard (never the engine,
rules, CLI, Action or MCP server) may move to a source-available licence that
becomes Apache-2.0 after two years, as Sentry's Functional Source License does.
Decided now so that it is never a surprise.

## Pricing

What is paid is what costs money to provide: hosting and people's time. Not
features.

| Offer | Price | Status |
|---|---|---|
| Self-hosted | Free: every feature, no limits. AI reasoning is paid to your own model provider (measured below) | available |
| Recurrsive Cloud | $20 per active contributor per month billed yearly, $24 monthly; free for public repositories and for up to 5 active contributors; AI reasoning included | ⛔ not built |
| Support for self-hosted teams | Yearly agreement from $6,000 (response times, upgrade help, security questionnaires) | ⛔ not offered |

An active contributor is a person who committed to an analysed branch of a
private repository in the last 90 days.

Why these numbers:

- Per contributor is the unit this market uses and buyers expect: CodeScene
  €18 to €27 per active author per month, Semgrep about $30 per contributor
  (free up to 10), DeepSource about $24 per seat billed yearly (public pricing
  pages, December 2026). Recurrsive is priced below the broad scanners because
  it complements them.
- The model's cost is measured, not guessed: on WeRhythm (12 open
  opportunities) an analysis that wrote every explanation, debated 23 verdicts
  and wrote the brief read 208,405 tokens and wrote 33,068, $1.49 at Claude
  Opus 5.5's list price ($4 and $20 per million tokens); the next one, with
  every reading reused, cost $0.06 for the one verdict left over the limit of
  24 debated per analysis, and the one after nothing (production, 8 December
  2026; docs/ROADMAP.md). On chatbot-ui (19 open opportunities, 20 verdicts
  debated) the same first analysis cost $1.75. A re-analysis after new
  commits pays for what they changed: $0.13 on chatbot-ui (1 of 19
  explanations rewritten) and $0.54 on Recurrsive (2 of 4, and 11 verdicts
  debated again). That second figure was a leak, since closed: every history
  finding's words carried the window's start date and the repository's commit
  count, so any commit made the model read them again; they now change only
  when their files do. The earlier line here, "cents to a few dollars a
  month", was not measured and is withdrawn: at $0.13 a re-analysis, one a day
  is about $4 a month and one on each of 200 pushes $26, per project, so what
  Cloud includes has to be said in analyses, not assumed (see below). The
  server caps what a day can spend (`RECURRSIVE_LLM_DAILY_TOKENS`).
- Decided for Cloud, before it is built: the model's reading is included for
  one analysis a day per project. Analyses on a push in between run the rules
  and keep every reading that still stands, which the reasoning step already
  does when it is not asked. At the measured rates that is a few dollars a
  month per project against $20 per contributor.
- $6,000 a year for support is what 25 contributors pay for Cloud: the support
  a team of that size needs.

What each needs before it can be sold:

- Cloud: hosting where each organization's data is isolated (the server is
  single-organization today), billing, counting active contributors (an
  analysis reads a year of history but counts authors only and keeps no one's
  identity; billing by contributor would need identities, which the data
  processing terms must cover first), terms and a data processing agreement,
  and a domain.
- Support: its terms. Who provides it is decided (the owner, 2026-12-09):
  DATA C. What it covers, its response times and its price are not, so it is
  still not offered.

Until then the website says that Recurrsive is free and open source and that
there is no paid plan; prices are published when they can be bought.

## Next steps

1. Publish `@recurrsive/cli` and `@recurrsive/mcp` to npm, with the seven
   libraries they are built from (docs/RELEASING.md: built and checked on
   every pull request since 2026-12-08). Owner: the npm organization
   `recurrsive` and a token as the repository secret `NPM_TOKEN`.
2. List the GitHub Action (`action.yml`) in the GitHub Marketplace, and the MCP
   server in the MCP registry.
3. Done 2026-12-08: the owner registered `recurrsive.com`. The website is at
   `recurrsive.com`, the dashboard at `app.recurrsive.com`, the server at
   `api.recurrsive.com` (docs/ROADMAP.md, "The product's address").
4. Keep dogfooding on WeRhythm and on this repository; record what was acted
   on in docs/ROADMAP.md.
5. Decide Cloud after the first teams self-host: build it only for demand that
   exists.

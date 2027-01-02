# Recurrsive: strategy

The existing Recurrsive software analyzer is the first product in DATA C's
Neursive suite, alongside the standalone Connectors, Brains and Rhythms
product families. Neursive is the suite's working name: reported as the
owner's direction of 2026-12-17 and decided on 2026-12-22 by the Master, to
whom the owner left it; it supersedes the earlier choice of Recurrsive for
the suite. The suite
architecture and product boundaries are recorded in
[`docs/PORTFOLIO.md`](PORTFOLIO.md). This decision is not trademark clearance
or authorization for a public rebrand. The existing Analyzer's product name,
promises and technical identifiers remain unchanged until a separately
reviewed migration is approved.

This document remains the strategy for the existing Analyzers product. The
suite decision does not expand its current capabilities or promises. Every
statement below describes what this product can do today; what is not built
and what has not been shown remain explicit ("What the value rests on").
What exists: `README.md`; what has been verified: `docs/ROADMAP.md`.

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
| Verified outcomes | A fix counts when its rule stops reporting it after the code it was found in changed, or after it was accepted; regressions reopen; what merely disappears is not counted | the outcome loop |
| Impact from evidence only | Quantified from production metrics when they exist; otherwise "not quantified", naming the data that would quantify it | production metrics |
| A fix that is proven before it is read (not ours alone: SonarQube's agent and Snyk check theirs too) | A model can write the fix of a case; whether it is one is for the rules to say, on a copy: the finding is gone, nothing new is found, every file still parses, every import still leads somewhere. On GitHub it is opened as a pull request when a person presses. It is written after how the project already does it. What they refuse is shown as refused | `recurrsive fix`, the dashboard, API and MCP |
| A model that reads, never invents | It checks each finding against the code, says what each priority and effort mean in this project, and briefs the analysis; it sets no number, and an answer with a figure that is not in its evidence is rejected | reasoning |
| Yours to run | Apache-2.0, self-hosted; code leaves your server only when you configure a model provider, and the names and versions of installed packages only when you ask for the lookup of known vulnerabilities | the whole repository |
| One pipeline everywhere | The CLI and CI (SARIF, `--fail-on`), the dashboard and API, and MCP for coding agents give the same findings and ranks | `analyzeProject()` |

For teams shipping AI features: 7 of the 56 rules are about calls to language
models (timeouts, output limits, unvalidated structured output, retired and
hard-coded models, observability, unhandled failures), and the AI spend a
deployment reports is read from its metrics.

### Where it fits next to other tools

Broad scanners (SonarQube, Semgrep, DeepSource, Codacy) find many kinds of
issues across many languages. Recurrsive has 56 rules for three languages; it
ranks what it finds, explains it, and verifies the fix, and it reads production
metrics. It complements a linter or SAST tool, it does not replace one.

What each of six of them says of itself was read on 28 December 2026, on
their own pages, and is on the website with its sources (`/compare`,
`apps/website/src/data/alternatives.json`; `node
apps/website/scripts/alternatives.mjs` says which of those words are gone
from their page). What it means for Recurrsive:

- **No longer ours alone**: a fix checked by the engine that found the problem
  before anyone sees it (SonarQube's Remediation Agent, Snyk's Agent Fix;
  GitHub's agent runs CodeQL again on its pull request); a problem that is
  closed by the next scan and reopened when it returns (SonarQube, GitHub).
  Said as true of Recurrsive, never as what only Recurrsive does.
- **Where they are ahead**: languages and rules, by far; running the project's
  own tests on a fix (Snyk's agent); reports against named standards;
  certifications of the company. Five of the six also opened the pull request
  with the fix, which Recurrsive did not: it does since the day after
  (docs/ROADMAP.md, item 124), pressed by a person, on GitHub alone.
- **What none of the six states on the pages read**: one order over security,
  upkeep and calls to language models together that counts the hours a fix
  takes, with its formula shown; all of it, tracing between files included,
  open source on one's own machines. This is what Recurrsive is chosen for,
  and where it is kept ahead.

Behavioural analysis from git history is CodeScene's field. Recurrsive reads a
year of history for five rules (hotspots, files that change together, code
only one person changes, files that keep needing fixes, fixes that other
copies of the code did not get); it does not follow
those over time, measure teams or delivery, or go as deep, and does not claim
to.

### What it is not

- Not a coding assistant. It writes one kind of change, the fix of a case its
  rules found, and says whether those rules take it (since 2026-12-26; before,
  "it does not write the fix"). It takes no other task, runs no project's code
  and changes no repository. A coding agent goes further, and is handed the
  same case through its prompt or MCP.
- Not observability: it reads one metrics endpoint per project, it does not
  collect telemetry.
- Not a linter or SAST replacement.
- Not a "software engineering intelligence platform" in the sense analysts
  give the term (how teams spend their time and deliver: tickets, reviews,
  deployments). Recurrsive reads the code, its git history and, where
  connected, a deployment's metrics. It calls itself engineering intelligence
  *for your codebase*, which is what that is; the delivery measures on the
  roadmap would be a step towards the wider sense, and until they exist the
  product is not named for them (decided 2026-12-11: the label "Engineering
  Intelligence Platform" promised a category the product does not fill).

## What the value rests on

The promise is that a team knows what to fix first and sees the fix checked.
What of that has been shown, and what has not (decided 2026-12-11, after the
owner asked that everything Recurrsive promises be realistic, not only
attractive):

Shown, by something that ran:

- **Fewer than half of the findings hold up on code the rules have never
  seen, and that is measured.** On four public projects chosen before any
  result (2 January 2027; a Go one for the first time) a separate AI reviewer
  (not a person, and not shown the rules' code) read a sample of 171 findings
  against the code: 62 were true, 69 false and 40 debatable, so 62 of the 131
  it could judge (weighted by how many locations each rule reported, 62%).
  Three weeks earlier, on three other projects, it was 49 of 75. The rules
  that read how code is built gave 46 true and 4 false; those that have to
  know what a place is for (a build image, a seed, a sample, a step of a
  migration) gave most of the rest. Since then 39 of the 69 false ones are no
  longer reported, and 7 of the true ones with them. On the first corpus it
  was 39 of 66 when first reviewed; the rules were then corrected on those
  very findings, and of what they still flag there 39 of 41 are true: the
  corrections held, which is not what to expect on new code
  (`node scripts/precision.mjs`, `evaluation/precision/results.json`).
  For 31 of the 56 rules the precision a finding shows is its author's
  estimate brought to what reviewers judged of the rule's findings; for the
  other 25 it is the author's estimate alone, and each finding says which. A quarter of what is
  reported is debatable: true as written, and a matter of judgement whether
  it is a problem. What it misses is not measured: of 10 known misses (8 in
  the first corpus, 2 that Recurrsive had in itself), 3 are still missed.
- **It is fast and gives the same answer for the same commit.** 1.5 to 13.9 s
  for 1,837 to 92,543 lines of product code, on five public projects and a
  machine with four cores (24 December 2026; the website states it, and
  `apps/website/scripts/results.mjs` measures it again).
- **It condenses.** On those five, 8 to 108 findings became 3 to 27
  opportunities.
- **The loop closes, on its makers' code.** Opportunities accepted on this
  repository were fixed and validated by the next analysis, in production;
  what it found on its own changes was acted on (docs/ROADMAP.md).
- **The model's cost.** Measured in production (below).

Not shown, and so not promised anywhere:

- **That the first-ranked opportunity is the most valuable thing a team could
  do.** The ranking is a stated formula over what the rules found. It knows
  the code and its history, not a product's roadmap, customers or incidents.
  It says where to look first.
- **That acting on it improves delivery, defects or incidents.** No team
  other than its makers has used it, so no such effect has been observed.
  Nothing says "saves N hours" or "prevents N incidents", and nothing will
  until it is measured on a team that uses it.
- **That the effort hours are right.** They are each rule author's estimate
  and have not been compared with the time fixes took.
- **That "validated" means solved.** It means the rule that found the problem
  no longer does, after the code it was found in changed or after it was
  accepted. Whether the change is a good one is a review's to say.
- **That anyone will pay.** The prices below are what similar tools charge,
  set against costs that were measured. No team has been asked for money,
  and none has used the product for free yet. They are a plan to test, not
  revenue to count on.

What follows from this: the next thing the product needs is not another
feature but its first outside teams (the next steps below), and what they
show replaces this list.

## Open source

**Everything in this repository is and stays Apache-2.0**: the engine, the 56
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
| Recurrsive Cloud | $20 per active contributor per month billed yearly, $24 monthly; free for public repositories and for up to 5 active contributors; AI reasoning included. A planning figure: no team has been asked whether the product is worth it | ⛔ not built |
| Support for self-hosted teams | Yearly agreement from $6,000 (response times, upgrade help, security questionnaires). A planning figure too | ⛔ not offered |

An active contributor is a person who committed to an analysed branch of a
private repository in the last 90 days.

Why these numbers:

- Per contributor is a unit buyers of these tools know: GitHub Code Security
  $30 per active committer per month, Semgrep $30 per contributor (free up to
  10), CodeScene €18 to €27 per active author, DeepSource about $24 per seat
  billed yearly. It is no longer the only one: CodeRabbit moved new customers
  to $1 or $3 per review, SonarQube asks by lines of code (from $34 a month,
  free up to 50,000 private lines) (public pricing pages, December 2026). Recurrsive is priced below the broad scanners because
  it complements them. What those tools charge says what the market's unit and
  range are; it does not say that Recurrsive, with 56 rules, three languages
  and no users yet, is worth the same. The price is to be tested with the
  first teams that self-host, and lowered or dropped if what they get from it
  does not carry it.
- The model's cost is measured, not guessed: on private project B (12 open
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
   `recurrsive` and a token as the repository secret `NPM_TOKEN`. It stands
   between nobody and the command line since 2027-01-01 (docs/ROADMAP.md, item
   148: one line installs it from a server); npm is for who wants `npx` and a
   version to hold on to.
2. List the GitHub Action (`action.yml`) in the GitHub Marketplace, and the MCP
   server in the MCP registry.
3. Done 2026-12-08: the owner registered `recurrsive.com`. The website is at
   `recurrsive.com`, the dashboard at `app.recurrsive.com`, the server at
   `api.recurrsive.com` (docs/ROADMAP.md, "The product's address").
4. Keep dogfooding on a private project and on this repository; record what was acted
   on in docs/ROADMAP.md.
5. Decide Cloud after the first teams self-host: build it only for demand that
   exists.
6. With the first outside teams, measure what is listed as not shown above:
   which ranked opportunities they act on and which they reject and why, how
   long the fixes took against the estimate, and whether anything they care
   about (review time, defects that come back, incidents) moves. That record,
   not this document's reasoning, is what a price can rest on.

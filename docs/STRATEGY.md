# Recurrsive: strategy

The existing Recurrsive software analyzer is the first product in DATA C's
Recurrsive suite, alongside standalone Connectors, Brains and Rhythms. The
suite architecture and current product boundaries are recorded in
[`docs/PORTFOLIO.md`](PORTFOLIO.md). The strategic suite-name choice is not
trademark clearance; public rollout remains blocked on counsel's review.

This document remains the strategy for the existing Analyzers product. The
suite decision does not expand its current capabilities or promises. Every
statement below describes what this product can do today; what is not built
and what has not been shown remain explicit ("What the value rests on").
What exists: `README.md`; what has been verified: `docs/ROADMAP.md`.

## Positioning

**Recurrsive helps a software team decide what to improve first, inspect the evidence, record the decision, and see exactly what a later analysis observed after the change.**

For engineering leads and staff engineers of teams building TypeScript,
JavaScript or Python products. Sharpest for teams shipping features that call
language models, and for teams that work with coding agents.

What makes it different, each part true today:

| | What it means | Where it is |
|---|---|---|
| Ranked, not listed | One opportunity per rule, ranked by the risk a fix removes per hour of work (the severity weights of its locations × confidence ÷ effort hours), with the formula and its numbers shown | every surface (`ranking`) |
| Tracked re-analysis outcomes | The next analysis records whether the original rule still detects the issue, detects part of it, detects a regression, or no longer detects it after a tracked change. This is rule-level evidence, not proof that the change is functionally correct. | the outcome loop |
| Impact from evidence only | Quantified from production metrics when they exist; otherwise "not quantified", naming the data that would quantify it | production metrics |
| A model that reads, never invents | It checks each finding against the code, says what each priority and effort mean in this project, and briefs the analysis; it sets no number, and an answer with a figure that is not in its evidence is rejected | reasoning |
| Yours to run | Apache-2.0, self-hosted; code leaves your server only when you configure a model provider, and the names and versions of installed packages only when you ask for the lookup of known vulnerabilities | the whole repository |
| One pipeline everywhere | The CLI and CI (SARIF, `--fail-on`), the dashboard and API, and MCP for coding agents give the same findings and ranks | `analyzeProject()` |

For teams shipping AI features: 7 of the 51 rules are about calls to language
models (timeouts, output limits, unvalidated structured output, retired and
hard-coded models, observability, unhandled failures), and the AI spend a
deployment reports is read from its metrics.

### Competitive landscape and the job we choose to win

The alternatives are strong, but they solve different parts of the software-improvement problem. A buyer may choose one product, or combine several. Their documented capabilities below are based on vendor documentation reviewed on 14 December 2026; vendor descriptions are not independent proof of effectiveness.

| Alternative | Documented strength | What Recurrsive must not pretend |
|---|---|---|
| [SonarQube](https://www.sonarsource.com/products/sonarqube/) | Broad code quality, security and maintainability checks; quality gates and audit evidence; architecture intent and drift; IDE, pull-request, CI and coding-agent workflows; AI-assisted fixes and remediation. Sonar documents support for 45+ languages and technologies. | We do not match its language, security, governance, compliance or enterprise integration breadth today. We are not a replacement for its SAST, SCA, secrets or quality-gate coverage. |
| [CodeScene](https://codescene.com/product/behavioral-code-analysis) | Behavioral analysis and hotspots based on where teams spend change effort; CodeHealth uses 25+ code smells across 30+ languages; automated code reviews and IDE feedback; its ACE agent offers AI-assisted refactoring. | We do not yet match its depth of behavioral/team analysis, language coverage or CodeHealth methodology. Four Git-history rules are not equivalent to its behavioral analysis. |
| [CAST Imaging](https://www.castsoftware.com/imaging/capabilities) | Deep semantic application mapping: architecture, objects, data structures, database access, call paths, APIs and inter-application dependencies. Its documentation describes more than 150 technologies and an MCP server for architecture and impact queries. | Our TypeScript, JavaScript and Python facts/graph are not a complete enterprise application knowledge graph. We do not claim CAST-level technology breadth, data lineage or modernization analysis. |
| [Semgrep Code](https://semgrep.dev/products/semgrep-code/) and [GitHub CodeQL](https://docs.github.com/en/code-security/concepts/code-scanning/codeql/codeql-code-scanning) | Specialist application-security analysis. Semgrep documents deterministic SAST for classic vulnerabilities plus AI-powered analysis for more complex flaws and contextual noise reduction. CodeQL is GitHub's semantic code-analysis engine for vulnerabilities and coding errors, configured through query suites. | We do not replace specialist AppSec tools or claim equivalent vulnerability coverage and depth. |
| [CodeRabbit](https://www.coderabbit.ai/review), [Greptile](https://www.greptile.com/docs/introduction) and [Qodo](https://www.qodo.ai/ai-code-review-platform/) | CodeRabbit documents repository code graphs, multi-agent review, sandbox evidence, on-demand tests and agent hand-off across IDE, CLI and Git. Greptile documents a full-codebase graph, agent-based PR review, suggested fixes and learning from team feedback. Qodo documents cross-repository context, specialized review agents, team-rule governance, local pre-PR review and PR risk triage. | We are not currently a full AI PR reviewer, a code-writing agent or an autonomous remediation platform. MCP access does not make us equivalent to these review systems. |

The strategic choice is therefore not to win a feature-count contest or to reproduce every specialist tool. Recurrsive chooses to win the connected job between *understanding a repository* and *knowing whether an improvement was worth doing*:

1. Build one reproducible, typed model of the repository and the evidence actually available.
2. Turn findings into a small set of explainable improvement opportunities, with uncertainty and ranking inputs visible.
3. Help a team make and record a human decision, including rejecting a false positive.
4. Connect a tracked change to the next analysis, distinguish persistence, partial change, regression and non-detection, and preserve the evidence.
5. Make that same contract available through the CLI, CI, API, dashboard and coding-agent interfaces.

This is the position we intend to make meaningfully better than assembling a scanner, a technical-debt dashboard, a PR reviewer and a spreadsheet. It is not yet proven to be better. In particular, the current ranking formula has not been validated against a team's real roadmap or priorities; a rule no longer firing is not proof that a change is correct; effort estimates have not been calibrated against actual work; and no outside team has used Recurrsive in its real operating environment.

### What the Analyzers product must outperform on

The competitive advantage must show up in the user's work, not only in the product's output.

| Dimension | Required product behavior | Evidence required |
|---|---|---|
| Detection signal | A high-priority finding is specific, reproducible, correctly located and supported by evidence; known misses and unavailable evidence are visible. | Human-adjudicated precision and recall by rule, language and evidence type, with sample sizes and confidence intervals. |
| Decision quality | The top opportunities help a team choose work it considers consequential, rather than merely ranking the easiest or most numerous findings. | Blind comparison of the Recurrsive ranking with independent senior-engineer and customer-team priorities; NDCG@5 and top-five precision. |
| Explanation quality | Every material statement can be traced to the repository, commit, rule, data source or model inference that supports it. Unknown remains unknown. | Claim-level evidence audits and separate evaluation of deterministic facts versus model-authored interpretation. |
| Outcome integrity | A later analysis reports what the original rule observed. It never upgrades disappearance into functional correctness or business impact. | Independent review of tracked outcomes, false validation rate, regressions and the relationship between code changes, tests and the re-analysis. |
| Effort calibration | Estimates become more useful as teams record real effort; uncalibrated estimates are labelled as such. | Predicted versus actual effort on completed, independently sampled work; median absolute percentage error and calibration by work type. |
| Workflow utility | A team can reach a useful decision and carry it into the tools it already uses without copying findings between systems. | Time to first useful result, time from result to decision, task success, repeated use and integration friction. |
| Trust and operating cost | The customer can understand what ran, what left its environment, what it cost and what evidence was unavailable. | Reproducibility, privacy/security review, scan latency and resource use at stated repository sizes, and model cost per useful decision. |

We should aim to outperform on **decision usefulness and outcome integrity** for the Analyzers product. Setup, speed, evidence quality and operating cost are necessary comparison dimensions, not assumed advantages. Broader language coverage, deep security analysis, enterprise architecture mapping and automated code review are not goals to imitate blindly; adopt or integrate them only when customer evidence shows they strengthen the chosen job. This is an Analyzer-product strategy, not a competitive assessment of the entire four-product Recurrsive suite.

### Comparative proof protocol

A fair comparison must be repeatable and must not collapse different jobs into one unexplained score.

- **Freeze the corpus before measuring.** Define the supported-scope population and draw a stratified, pinned corpus across TypeScript, JavaScript and Python, project sizes, frameworks, maturity and maintenance conditions. Determine sample size from the precision of the estimates and the smallest commercially meaningful difference the comparison is meant to detect; do not choose a round repository count for appearance. Keep a sealed repository-level holdout that is never used to tune rules.
- **Label independently.** Qualified reviewers inspect sampled findings against the source at the pinned commit. Use independent labels, an explicit adjudication method and recorded reviewer qualifications. Preserve three outcomes—true, false and debatable—rather than forcing uncertain cases into true or false. Report inter-rater agreement and disagreements.
- **Measure both what is found and what is missed.** Report precision and recall with confidence intervals, top-k quality where users actually make top-k decisions, known-miss coverage, rule/evidence availability, language coverage and sample size. A clean-looking report with low coverage is not a win.
- **Compare actual alternatives for the same job.** Pin product edition, version, configuration, rules and model settings. Run on the same repository state and comparable hardware. Compare quality analyzers with quality analyzers, AppSec tools with security tasks, architecture tools with architecture tasks, and PR reviewers with change-review tasks. Where customers normally combine products, compare against that realistic stack too. Do not present a competitor's capability in one category as if it were a head-to-head result in another.
- **Use human decisions as the reference for prioritization.** Ask reviewers and the pilot team to rank the same opportunities without seeing the vendor's rank. Measure agreement and the reasons for disagreement; do not treat Recurrsive's own formula as ground truth.
- **Publish the full trade-off.** Include runtime, setup effort, false-positive burden, coverage gaps, cost, language support and what each tool could not evaluate. Do not hide a weak dimension inside an aggregate score.
- **Keep tuning and evaluation separate.** A rule changed after a benchmark finding is seen must be measured again on a fresh holdout. The same corpus cannot be both the development feedback loop and proof of superiority.

The vendor pages linked above establish what each alternative documents, not how it performs on our corpus. No comparative execution has yet been conducted, so this document makes no claim that Recurrsive currently beats any of them.

### Evidence gates for any superiority claim

A numeric superiority threshold must not be selected because it looks ambitious. Before a comparative run, record the target customer, the exact job, the strongest realistic alternative or tool combination, the primary outcome, the acceptable trade-offs, the smallest meaningful difference, the sample-size method, the evaluation set and the analysis method. Freeze these before opening the holdout or viewing comparative results.

The evidence must then show:

1. **Detection quality:** precision and recall on independently labelled, held-out repositories within the declared supported scope, with sample sizes, confidence intervals, reviewer agreement, rule-level results and known misses. Uncalibrated rules stay identified as such; rules below the customer-agreed minimum quality bar are not silently included as reliable findings.
2. **Prioritization quality:** independent reviewers and participating teams judge the same opportunities without seeing Recurrsive's rank. Report rank agreement, top-k relevance and reasons for disagreement. Do not use Recurrsive's own formula as the ground truth, and do not select NDCG or another ranking metric after seeing which one flatters the result.
3. **Outcome integrity:** an independent review confirms that each tracked state is attributed correctly. Keep rule-level non-detection distinct from a tested functional correction, a safe deployment and a customer/business outcome.
4. **Effort calibration:** compare estimates with recorded actual effort on completed work. Show the error distribution and coverage by work type; label an estimate calibrated only when the relevant sample supports that conclusion.
5. **External usefulness:** use a pilot long enough to cover the customer's normal engineering and release cycles. Require repeated use by independent teams, a customer-defined outcome recorded before the pilot and evidence that the product contributed to it. Set sample size and duration from the decision being tested, not a predetermined marketing-friendly count.
6. **Head-to-head advantage:** demonstrate a practically meaningful advantage over the strongest alternative or realistic tool stack on a pre-registered primary outcome, without unacceptable losses in precision, coverage, security, privacy, latency or cost. Publish the results and limitations, including where the alternative is better.

These are evidence requirements, not current results. A passing benchmark on the Analyzers product does not prove that Connectors, Brains or Rhythms outperform their alternatives, and success in one category cannot be aggregated into a suite-wide superiority claim. If an alternative is better for a task, say so and integrate with it where useful.

### Immediate competitive work

1. Keep the current 51-rule and three-language scope stable while improving the quality and coverage evidence for each rule.
2. Close the known misses and reduce the current false-positive/debatable burden on a new, sealed corpus; do not tune only against findings already reviewed.
3. Validate the ranking with external teams before adding more ranking inputs or presenting it as business priority.
4. Record actual effort and outcome evidence for accepted work; separate rule-level non-detection from a confirmed good change.
5. Run the comparative protocol against the selected tools before updating public positioning, pricing or a “best” claim.
6. Use the first external teams to decide which additional language, runtime source, integration or automation creates measured value. Do not add breadth merely to match a competitor's feature list.

### What it is not

- Not a coding assistant: it does not write the fix (an agent can, through MCP).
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

The intended value is that a team knows where to look first, makes a better-supported improvement decision, and can inspect what the same rules report after a tracked change. The last step is rule-level evidence, not proof that the change is functionally correct.
What of that has been shown, and what has not (decided 2026-12-11, after the
owner asked that everything Recurrsive promises be realistic, not only
attractive):

Shown, by something that ran:

- **About two in three findings hold up on code the rules have never seen.**
  On three public projects chosen before any result (12 December 2026) a
  separate AI reviewer (not a person, and not shown the rules' code) read a
  sample of 116 findings against the code: 49 were true, 26 false and 41
  debatable, so 49 of the 75 it could judge (weighted by how many locations
  each rule reported, 67%). On the first corpus it was 39 of 66 when first
  reviewed; the rules were then corrected on those very findings, and of what
  they still flag there 39 of 41 are true: the corrections held, which is
  not what to expect on new code
  (`node scripts/precision.mjs`, `evaluation/precision/results.json`).
  For 25 of the 51 rules the precision a finding shows is its author's
  estimate brought to what reviewers judged of the rule's findings; for the
  other 26 it is the author's estimate alone, and each finding says which. A third of what is
  reported is debatable: true as written, and a matter of judgement whether
  it is a problem. What it misses is not measured: of 8 known misses in the
  first corpus, 3 are still missed.
- **It is fast and gives the same answer for the same commit.** 0.7 to 10 s
  for 320 to 3,436 files, on four repositories (12 December 2026).
- **It condenses.** On those four, 23 to 539 findings became 3 to 20
  opportunities.
- **The rule-level outcome loop ran on its makers' code.** Opportunities accepted
  on this repository were changed and later no longer reported by their original
  rules in production. This is rule-level validation, not proof of functional
  correctness; tests and review remain necessary (docs/ROADMAP.md).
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
  no longer does, after a tracked change. Whether the change is a good one is
  a review's to say.
- **That anyone will pay.** The prices below are what similar tools charge,
  set against costs that were measured. No team has been asked for money,
  and none has used the product for free yet. They are a plan to test, not
  revenue to count on.

What follows from this: the next thing the product needs is not another
feature but its first outside teams (the next steps below), and what they
show replaces this list.

## Open source

**Everything in this repository is and stays Apache-2.0**: the engine, the 51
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

- Per contributor is the unit this market uses and buyers expect: CodeScene
  €18 to €27 per active author per month, Semgrep about $30 per contributor
  (free up to 10), DeepSource about $24 per seat billed yearly (public pricing
  pages, December 2026). Recurrsive is priced below the broad scanners because
  it complements them. What those tools charge says what the market's unit and
  range are; it does not say that Recurrsive, with 51 rules, three languages
  and no users yet, is worth the same. The price is to be tested with the
  first teams that self-host, and lowered or dropped if what they get from it
  does not carry it.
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
6. With the first outside teams, measure what is listed as not shown above:
   which ranked opportunities they act on and which they reject and why, how
   long the fixes took against the estimate, and whether anything they care
   about (review time, defects that come back, incidents) moves. That record,
   not this document's reasoning, is what a price can rest on.

# Recurrsive — Product experience, interface and brand system

**Status:** governing design direction for the existing Recurrsive software-analyzer product, 13 December 2026  
**Scope:** this product's positioning, brand, website, dashboard, CLI, GitHub Action, API, MCP, reports, documentation and operational touchpoints.

This is the experience contract for the existing Recurrsive software analyzer, not a design specification for every product in the Neursive suite. The current implementation remains the source of truth for what this product can do today; roadmap items and design decisions must never be described as shipped capabilities. The suite's working name, Neursive (decided 2026-12-22), does not rename this Analyzer, its public promise or its technical identifiers. Suite boundaries and the separate product experiences are defined in [docs/PORTFOLIO.md](PORTFOLIO.md).

## 1. Product definition

Recurrsive tells a software team what to fix first, shows the evidence, and checks on a later analysis whether the finding is still detected.

It is an evidence-led engineering workbench for TypeScript, JavaScript and Python repositories. It helps engineering leads and staff engineers reason about the codebase, prioritize work and follow the outcome. It is especially useful where teams ship AI features or work with coding agents.

The product is not a general-purpose AI assistant, an observability platform, a replacement for a linter or SAST scanner, or a broad engineering-delivery analytics platform. The interface and marketing must not imply that it does these jobs.

### Experience promise

A person should be able to answer five questions without reading the implementation:

1. What did Recurrsive examine, and which commit does this result describe?
2. What did it find, where is the evidence, and how reliable is the detection?
3. Why is this opportunity ranked here, and what is known or unknown about effort and impact?
4. What decision has the team made, and who is responsible for the next step?
5. What did the next analysis observe: still detected, no longer detected, partly changed, or regressed?

The experience succeeds when these answers are easy to find, internally consistent and honest about uncertainty.

## 2. Product and brand principles

- **Evidence before persuasion.** Evidence, location, rule, commit and provenance are first-class. Decoration never competes with them.
- **Deterministic core, optional interpretation.** Findings, rankings, scores and effort come from deterministic logic. A configured model may interpret the provided evidence, but cannot change product numbers or create unsupported facts.
- **Uncertainty is a valid result.** Show unknown, unavailable, not measured and inconclusive distinctly. Never replace them with zero, a reassuring color or a fabricated trend.
- **Human decisions remain human.** A ranking helps decide where to look; it does not override context, ownership or judgment.
- **One system across every surface.** The same concept has the same name, lifecycle, meaning and identity in the dashboard, CLI, API, MCP, reports, website and docs.
- **Progressive disclosure.** The overview is concise; details reveal the evidence, method, caveats and source. Do not make the main screen a wall of raw diagnostic output.
- **Safe by default.** Repository contents, credentials and private evidence stay within the documented trust boundary. Every external read and model-provider transfer is visible and explained.
- **Accessible and responsive by construction.** Keyboard, screen reader, zoom, contrast, reduced motion and narrow screens are not later clean-up.
- **No decorative complexity.** Prefer clear hierarchy, solid surfaces, meaningful whitespace and restrained motion over glow, blur, gradient text or animated ornament.

## 3. Brand system

### Personality

Precise, calm, rigorous, transparent, practical and quietly confident. It should feel like a professional engineering instrument: approachable without becoming playful, technical without becoming intimidating, premium without becoming ornamental.

Avoid cyberpunk, synthwave, neon, sci-fi or “AI magic” visual language; multiple competing accent gradients, glowing borders and floating cards; robot/brain/sparkle metaphors; and claims such as “understands your entire system”, “automatically fixes everything”, “guarantees quality” or unsupported time/cost savings.

### Identity

Keep the name **Recurrsive** and the existing violet/cyan identity. Refine its application, not the name or product category.

- **Primary brand accent:** violet. Use it for primary actions, active navigation and focus.
- **Supporting accent:** cyan. Use sparingly for relationships, graph links and secondary highlights.
- **Neutral foundation:** light by default and dark by choice, each complete: distinct canvas, sidebar and surface layers, readable text and quiet borders.
- **Semantic states:** success, warning, danger and information each have a distinct token. State is always conveyed with words or icons as well as color.
- **Severity:** critical, high, medium, low and informational levels have their own semantic mapping. Do not conflate severity with confidence, priority, health or outcome.
- **Typography:** Inter for interface and prose; a legible system monospace (JetBrains Mono where self-hosted) for code, IDs, commits and machine-readable values.
- **Geometry:** compact controls, modest radii and consistent spacing. Use elevation to express hierarchy, not as a hover effect on every object.

The shared tokens file at packages/brand/tokens.css is the single source for shared visual values. App styles may expose framework aliases, but they must reference the shared tokens rather than redefining brand values. A theme is complete across all surfaces and meets the contrast docs/BRAND.md states, or it is not offered.

### Logo and mark

The identity should signal a continuous inspect → decide → change → re-analyze feedback loop: the same step made again, each time closer to what matters (docs/BRAND.md, "Logo system"). The mark must work in a 16px favicon, app icon, sidebar, monochrome export and light/dark contexts. Wordmark and symbol are separate assets/uses. Never create one-off logo treatments in the footer, auth screens, reports or docs.

## 4. Design-system primitives

Build and maintain primitives that solve whole classes of interface problems. Do not add a one-off widget for the first screen that needs it.

### Visual primitives
- Semantic color, typography, spacing, radius, elevation, focus and motion tokens.
- Page shell, responsive content grid, sidebar, top bar, breadcrumb and workspace/project scope indicator.
- Surface, panel, divider, tooltip, popover, modal and confirmation dialog.
- Button variants with explicit hierarchy, disabled, loading and destructive states.
- Text input, search, select, filter, date/time controls and form field with label, hint and error.
- Data table/list with sorting, pagination, selection, density and empty/error/loading states.
- Status indicator, severity badge, confidence display, lifecycle label and source/provenance row.
- Code excerpt with path, line range, language, copy action and accessible focus.
- Evidence item, evidence group, metric, chart with caption and explicit data window.
- Toast/notice, inline feedback, skeleton, empty state, error state and retry control.

### Behavioral primitives
- Consistent server-data lifecycle and cache invalidation.
- Scope-aware navigation and deep links.
- Search and command palette with keyboard contracts.
- Decision transition controls that reflect server-enforced valid transitions.
- Destructive-action confirmation describing the actual consequence.
- Live-update state with explicit online, offline, reconnecting and stale semantics.
- Audit attribution and activity history wherever a person or integration changes state.
- Provenance that binds every analysis-derived statement to a run and commit.

### Governance primitives
- One permission vocabulary and role policy derived from the server.
- One product-wide definition of severity, confidence, rank, health and impact.
- One state machine for analysis, opportunity, decision and verification outcomes.
- One error taxonomy shared by API, dashboard, CLI, MCP and reports.
- One privacy and external-transfer explanation.
- One capability registry/source of truth for what exists and where it is supported.

The primitive catalog is a design and engineering obligation; it does not authorize fictitious settings or controls. A primitive only ships when a real workflow uses it and tests cover its behavior.

## 5. Information architecture

Preserve the proven two-level structure: **workspace** and **project**. Scope is always explicit.

### Workspace

- **Projects:** repositories and branches being analyzed; first-run entry point.
- **Schedules:** recurring analyses and reports.
- **Rules:** analyzers, rule catalog, detection basis and configuration.
- **Settings:** workspace-level analysis and repository configuration.
- **Integrations:** issues and pull requests (GitHub, GitLab, Bitbucket, Azure DevOps, Jira, Linear) and webhooks (a channel in Slack, Microsoft Teams, Google Chat or Discord, or a system).
- **People:** users, roles, invitations, SSO and audit trail.

### Project

- **Overview:** current analysis, ranked opportunities, analysis brief and next meaningful action.
- **Opportunities:** prioritized work items, decisions, effort, confidence, ranking basis and progress.
- **Findings:** individual locations and supporting evidence.
- **Understand:** health index, history, system map and production metrics.
- **Share and configure:** reports and project settings.

Do not duplicate a workspace concept inside every project, or vice versa. A project route must always retain its project scope; workspace routes must never silently show whichever project happened to be analyzed most recently. Switching projects should preserve the equivalent page when that page exists in the destination project.

The navigation model already in the code is the starting structure. Change it only when user research or verified workflow evidence shows that it is not serving the job.

## 6. Canonical object language

These words are product primitives and must not drift across surfaces.

| Concept | Meaning | Do not call it |
|---|---|---|
| Project | A repository and branch with its own analysis history | workspace, tenant |
| Analysis | One run against a specific project state/commit | scan (unless describing the operation generically) |
| Finding | One rule observation at one or more source locations with evidence | opportunity, bug, vulnerability (unless that rule proves it) |
| Opportunity | A rule-level group of findings, ranked for review and action | task, fix, ticket by default |
| Severity | The rule's stated seriousness for an individual finding | priority, confidence |
| Confidence | How much to trust a rule's detection, with its basis stated | probability of impact |
| Rank | Position produced by the documented ranking formula | business priority, value |
| Effort | A rule-based estimate and its formula/basis | promised delivery time |
| Impact | Quantified only where an evidence source supports it | savings, ROI, avoided incidents without measurement |
| Health index | A comparative index with a stated formula and limits | grade, quality score |
| Decision | A recorded human choice and its valid lifecycle state | automatic agent authority |
| Validated | The rule no longer detects the tracked issue after a later analysis | guaranteed fixed, proven correct |
| Regression | A previously no-longer-detected issue is detected again | new finding |
| No longer detected | The rule did not report the issue in a later run; this alone does not prove the code is correct | resolved, fixed |
| Explanation | Model-authored interpretation of supplied evidence, when enabled | deterministic finding or source of metrics |

Avoid synonyms for core data objects unless the user is outside the product and the synonym clearly explains the concept.

## 7. Canonical lifecycle and state grammar

A lifecycle state is a primitive. A route must not invent its own labels for the same server state.

### Analysis lifecycle
- **Not analyzed:** no completed analysis exists.
- **Queued:** accepted by the server and waiting; show queue position only when returned by the server.
- **Running:** show only phases and progress the server actually reports.
- **Complete:** all required analysis steps completed.
- **Partial:** identify which analyzer or optional evidence step did not complete; do not imply full coverage.
- **Failed:** show what failed, whether retry is possible and the run/commit it applies to.
- **Interrupted:** the process ended before completion; preserve the reason if recorded.
- **Stale:** the repository state has moved beyond the last analyzed commit; say which commit was analyzed and offer a new analysis when the capability permits.

A zero finding count is not the same as “not analyzed”, “partial”, failed, or unavailable. Every state must use the real API result; no client-side guess may change its meaning.

### Opportunity lifecycle
Use only server-supported transitions and values. The interface should show the current decision, actor, time, reason, available next actions and what changes when the action is taken. Rejected as a false positive is a distinct calibration input; a normal rejection is not.

### Verification outcomes
- **Validated by rule:** the rule no longer reports the tracked issue after a later analysis.
- **Progress:** some, but not all, locations changed as measured by the rule.
- **Regressed:** a later analysis reports it again.
- **No longer detected / untracked disappearance:** it disappeared with no change to the code it was found in and without having been accepted, or cannot be attributed as a fix.
- **Not comparable:** required evidence is unavailable or the analysis is not comparable.

Never label all disappearance as a fix, and never state that an analysis has proven the overall quality of a change.

## 8. Evidence and provenance contract

Every claim derived from analysis should be able to answer:
- Which project, branch and commit?
- Which analysis ID and time?
- Which rule and version?
- Which file and line range, with safe code excerpts?
- Which evidence supports the claim, and which prerequisites were not available?
- Is the statement deterministic, reviewer-calibrated, author-estimated or model-authored?

### Opportunity presentation

A compact opportunity row should communicate: title, severity, number of locations, rank, current decision, confidence and its basis, effort estimate and basis, plus a clear route to evidence.

The detail view should progressively disclose:
1. Why it exists and exactly where.
2. Evidence and relevant code context.
3. Confidence and how it was established.
4. Rank and the full formula inputs.
5. Effort and estimate assumptions.
6. Impact, or an explicit “Not quantified” explanation that names the missing evidence.
7. Model interpretation, clearly attributed and bounded by what it read.
8. Decision history and next valid actions.
9. Verification result across analyses, including regressions and untracked disappearance.

Do not force every field into the list view. Do not hide qualifications in a tooltip when they materially affect a decision.

### Model-authored content

Mark who/what authored it, what evidence was passed, the model identity where available, and whether it succeeded, failed or was reused. An explanation that says “unclear” is a useful result. A model failure must not be converted into a fabricated fallback explanation.

## 9. Journey design

These journeys form the end-to-end product. Every one must be checked from the actual entry point, including phone layouts and non-admin roles.

1. **Discover:** a visitor understands the real problem, supported languages, workflow, trust boundary and honest limits.
2. **Install:** a developer can choose CLI, CI, self-hosted dashboard or MCP using current instructions and pinned releases when available.
3. **Set up:** the first administrator sees the real setup requirements, creates an account and understands the difference between workspace and project.
4. **Connect:** a person registers a public/private repository using the real access path, understands which credentials are stored and how they are protected.
5. **Analyze:** the user sees accepted, queued, running, partial, failed and complete states; progress is truthful and cancellable only if the server actually supports it.
6. **Understand:** the overview explains the analysis and provides a clear route to ranked opportunities and their evidence.
7. **Decide:** a person can accept, reject, reject as a false positive, begin work or move to another valid state; permissions and consequences are explicit.
8. **Act:** a human or connected coding agent works from the opportunity and checks each proposed change against the same analysis contract.
9. **Verify:** a later analysis compares like with like and shows validated, progress, regression or untracked disappearance with evidence.
10. **Operate as a team:** users, roles, SSO, repository access, audit, schedules, reports and webhooks have understandable ownership and failure states.
11. **Integrate:** CLI, GitHub Action, API and MCP communicate the same scope, findings, opportunities, gates and outcomes.
12. **Exit safely:** users can revoke credentials/sessions, delete projects and understand what records or derived data are removed or retained.

No single happy path is sufficient. Test valid and invalid permissions, no-analysis state, unreachable server, stale data, interrupted work, no evidence, model failure, partial analyzer failure, empty project, one project, many projects, and mobile/keyboard use.

## 10. Surface responsibilities

| Surface | Primary job | Must remain consistent with |
|---|---|---|
| Website | Explain why it exists, what it actually does, who it serves, evidence for claims and how to start | strategy, release state, trust boundary |
| Dashboard | Help a team understand, decide, act and review outcomes | API object meanings, states, scopes, roles |
| CLI | Make the same core workflow efficient for developers and automation | same engine, same project scope, same gate and outcome semantics |
| GitHub Action | Report what a change introduces, fixes and suppresses against its base | CLI change/gate behavior |
| API | Provide stable, explicit and scope-safe machine-readable contracts | canonical object and lifecycle grammar |
| MCP | Let coding agents access the same evidence and workflows without expanding their authority | API policy, user permissions, evidence provenance |
| Reports | Preserve the same findings, ranks, estimates, limitations and evidence for sharing/archiving | dashboard and engine data |
| Documentation | Teach the working product, current versions and safe operations | actual manifests, API schemas, CLI help, verified features |

A surface may optimize for its context, but it may not invent a new product truth.

## 11. Interaction design rules

- Primary action: one clear primary action per context. Destructive action is never styled like a normal primary action.
- Forms: labels remain visible; explain format and why sensitive data is needed; validate on the server; show specific errors in context; never clear user input after a retryable failure.
- Confirmation: name the actual object and consequence. Confirmation is required for irreversible deletion, credential revocation and other destructive transitions.
- Search: distinguish global navigation from project content search. Keyboard shortcut is discoverable and does not intercept typing into editable fields.
- Filters: expose active filters, result count from server data and an obvious reset. Preserve state when practical, without leaking one project's filters into another.
- Tables: semantic headers, keyboard row actions, responsive alternative and explicit empty/loading/error states.
- Charts: meaningful labels, units, time window, data source and empty/error state. No chart is shown merely to make a page feel analytical.
- Notifications: distinguish success, warning and failure. A success notification is shown only after server confirmation.
- Live status: show the stream state and last update where staleness matters; Offline means the connection is unavailable, not that the server is down.
- Keyboard: visible focus, logical order, Escape handling, focus return from dialogs, no keyboard traps.
- Mobile: preserve primary actions and project context; convert wide tables into cards or horizontally scrollable regions with an accessible alternative. No horizontal page overflow.
- Motion: use transitions only to explain change; no perpetual decorative animation. Respect prefers-reduced-motion.

## 12. Accessibility and quality bar

Target WCAG 2.2 AA for new and materially redesigned experiences; retain existing WCAG 2.1 AA checks until tests are upgraded. This is a target for verification, not a claim of conformance.

Automated and human review must cover:
- Contrast for text, icons, status indicators, controls and focus.
- Keyboard navigation and visible focus.
- Semantic headings, landmarks, labels, errors and status announcements.
- Accessible names for icon-only controls.
- Zoom/reflow at narrow widths and 200% text zoom.
- Reduced motion.
- Tables, charts, code excerpts and dialogs.
- Role-based visibility and direct-link access refusal.

Automated accessibility checks cannot prove full accessibility. Include manual keyboard/screen-reader review for the journeys with the greatest impact.

## 13. Writing system

Write in plain, direct language. Put the result first, then the evidence and qualification. Use active voice and concrete verbs.

Prefer:
- “Analyzed commit abc1234” over “Your codebase is fully understood”.
- “12 findings across 4 files” over vague “multiple issues”.
- “Not quantified — runtime evidence is not connected” over a blank metric or zero.
- “The rule no longer detects this pattern” over “Fixed”.
- “Model explanation” over “AI insight”.
- “Detection basis: author estimate” or “reviewed against labeled findings” over a bare confidence percentage.

Do not claim savings, ROI, quality guarantees, improved delivery, fewer incidents or a complete system map until that outcome is measured with appropriate evidence and an agreed methodology.

## 14. Capability and claims governance

The repository's code, API schemas, tests, roadmap and this design document must stay aligned.

- A capability is visible only when a real implementation path exists and the current user's role can use it.
- A setting exists only when a server or client consumer reads and applies it.
- A metric exists only when its numerator, denominator, source, time window and limitations are defined.
- A website statistic must cite an internally reproducible measurement and its date.
- A documented workflow must be tested against the current CLI/API/UI behavior.
- A feature marked not built or not offered stays out of primary navigation, onboarding and paid-plan promises.
- Model output is never treated as deterministic product evidence.
- Security/privacy claims identify the actual data boundary and exceptional transfers.

A cross-surface capability inventory should be maintained from the actual implementation, not a manually inflated feature list. Drift should be tested where possible (CLI help, API schemas, rule counts, reports, links and shared brand assets).

## 15. Delivery sequence

The complete experience is delivered in verified layers, without calling any one layer the finished product.

1. **Brand and visual foundation:** shared tokens, icon/wordmark rules, surface and type system, focus/motion defaults and semantic status colors.
2. **Core dashboard grammar:** canonical data states, scope, navigation, evidence/provenance, opportunity list/detail, decisions and verification outcomes.
3. **First-run and team operations:** setup, connect, first analysis, empty/partial/error/retry, role-aware administration, schedules and webhooks.
4. **Public website and documentation:** positioning, proof, limitations, installation paths, trust/privacy and current release status.
5. **Developer surfaces:** CLI/Action, reports, API and MCP terminology, error semantics, examples and capability coverage.
6. **End-to-end verification:** journeys by role and repository state, mobile, keyboard, accessibility, security/privacy and production behavior.

### Acceptance for each layer

- One reusable primitive solves each recurring interaction or concept.
- The same fact has the same name, formula and state everywhere.
- No new visual or wording claim without its underlying capability and evidence.
- Empty, loading, failed, partial, offline, stale and forbidden states are intentional.
- The interface works at wide and mobile breakpoints with keyboard navigation.
- Tests exercise shared rules and representative variants, not only the case that revealed the gap.
- The affected website/dashboard/server services are deployed and checked in production before the layer is marked live.
- The roadmap records what was built, how it was checked, what remains and what the owner must do.

## 16. Current boundary

This foundation establishes a shared brand token source and the product-wide experience contract. It does not by itself redesign every dashboard page, prove WCAG conformance, change API behavior, create new features, or verify a production deployment. Subsequent work must implement the relevant primitives in real journeys, test them and deploy them before describing them as complete.

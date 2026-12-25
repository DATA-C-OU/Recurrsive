# Recurrsive — Screen and journey architecture

**Status:** design contract for implementation and validation  
**Source of route truth:** the dashboard navigation registry and current Next.js app routes.  
**Related standards:** `docs/PRODUCT-EXPERIENCE.md`, `docs/BRAND.md`, `packages/brand/tokens.css`.

This document defines what each major screen is for, what it must show, the action it helps someone take, and how it behaves when data is absent, incomplete, stale, forbidden, or unavailable. It is not a claim that every screen already meets this contract. A screen can expose only capabilities that are implemented by the server/API and permitted for the current person.

## 1. Global application model

Recurrsive has three connected experience zones:

1. **Public and developer entry:** learn what the product actually does, understand its limitations, install or connect it, and find accurate references.
2. **Workspace:** manage repositories, schedules, analysis rules, settings, integrations, and people.
3. **Project:** understand one repository and branch, decide which opportunities to act on, inspect evidence, and review later outcomes.

The workspace and project are different scopes. They must never be silently merged. The current project and branch remain visible in the project header. Workspace pages must not silently inherit the last project a person visited.

### Global signed-in shell

- Persistent, collapsible workspace/project navigation.
- Clear active item and section, with accessible names for icon-only collapsed navigation.
- A bar that stays at the top while a page is read: the project breadcrumb, the search, the live state and the account menu (your account, the theme, sign out).
- Under it, the page's title, an explanatory subtitle where one helps, and the page's actions at the right.
- One button in the brand's color on a page, for the one thing to do next there; every other action is neutral.
- The sidebar can be narrowed to its icons; the browser remembers it.
- Project breadcrumb links to the workspace and allows switching to another project at the equivalent section when that route exists.
- Main content is centered within the shared content width; the header aligns to the same grid.
- Mobile navigation is a drawer, closed by default, operable by touch and keyboard, and dismissible with Escape.
- Account menu exposes the current person's identity and role; role labels do not use severity or health colors.
- Live connection status is shown only when it needs attention. It describes this browser's event connection, not the health of the server.
- One place finds anything and does anything: the palette, from the header on every page, Ctrl K (⌘K) or `/`. It offers first what can be done on the page that is open, then pages and projects, and what is typed is searched for in the project: its opportunities, findings and code, a file or an id asked for by name first. What was known at once stays where it is while the server answers. The page of all results (System map, Search) is where it leads for the rest.
- What can be done on a page is said once (`useActions`): its button does it, the palette offers it, and its single key, when it is done often, does it. Something added to a page is added there, not to the palette. What is done over and over (moving through a list) is its key's alone. A key never intercepts typing.

The shared shell must not be reimplemented by individual routes.

## 2. Screen contract

### A. Public website

| Route | Screen job | Required content | Primary next step |
|---|---|---|---|
| `/` | Explain the value and prove the product category | Accurate promise, supported repository languages, the analysis-to-outcome loop, measured facts with source/date, trust boundary and limits | Read product detail or start setup |
| `/product` | Explain capabilities without overpromising | What analysis does, findings vs opportunities, deterministic ranking, evidence, later verification, supported integrations and boundaries | Read getting-started |
| `/docs` | Find the right guide or reference | Organized docs with version context, task-oriented entry points and search/discovery | Open a specific guide |
| `/docs/getting-started` | Complete a real first setup | Prerequisites, deployment options, repository access, first analysis, expected states and troubleshooting | Run the first analysis |
| `/docs/api-reference` | Integrate the actual API | Current endpoint schemas, auth/role needs, examples, errors and versioning | Build an API integration |
| `/docs/cli-reference` | Use the actual CLI | Install and version, commands, arguments, exit behavior, configuration and examples | Run a local/CI command |
| `/changelog` | Understand what has actually shipped | Released versions, dates, meaningful changes, migration notes and links; unreleased work is visibly marked | Read a specific release |
| `/contact` | Find the available contact path | Accurate public contact information and response expectations | Make contact |

Homepage metrics must have reproducible definitions and a measurement date. Never use an unverified screenshot, fictional customer, invented quote, fabricated chart or roadmap feature as proof.

The website must make the product's current operating model clear. Do not imply that a hosted SaaS, paid tier, support agreement, issue-tracker integration or automated remediation exists unless that capability is actually available and documented.

### B. Authentication and first use

| Route | Screen job | Required content | Primary next step |
|---|---|---|---|
| `/login` | Authenticate a returning person | Clear identity, credential fields, validation, error recovery and supported authentication options | Sign in |
| `/setup` | Initialize the first workspace/admin where setup is required | Explain why setup is available, constraints, password/security requirements and the effect of creating the first admin | Complete setup |
| `/invite/[token]` | Accept a workspace invitation | Inviting workspace, intended role, token validity/expiry, account creation or sign-in path | Accept invitation |

Never expose workspace or project content before the server establishes the person's identity and role. An invalid or expired invitation must explain the next available action and must not create a partial account.

### C. Workspace

| Route | Screen job | Required content | Primary next step |
|---|---|---|---|
| `/` | Workspace project index and first-run entry | Project name, repository, branch, last completed analysis, health index with scope/coverage, current analysis activity and role-allowed actions | Open a project or add a repository |
| `/scheduling` | Manage recurring analysis schedules | Schedule name, project scope, configured cadence/time zone, next run when returned, enabled/paused/error state, ownership and report destination when configured | Create or change a schedule |
| `/rules` | Understand and configure the analysis catalog | Rule ID/name, category, supported language/evidence, severity, detection basis, limitations, enabled/configured status | Inspect or configure a rule |
| `/settings` | Configure workspace-wide analysis and security behavior | Actual server settings, repository access, external lookups and their data transfer boundary, API keys and backup/restore only when implemented | Change a permitted setting |
| `/issue-tracking` | Configure an available issue tracker | Provider, connection owner, permissions/scopes, tested connection, error and revoke state | Connect or test an integration |
| `/webhooks` | Manage outbound event destinations | Endpoint identity, event scopes, delivery/auth configuration, last delivery outcome, retry and revoke state | Add or test a webhook |
| `/notifications` | Manage available notifications | Supported channels, events, destination, enablement and delivery/authorization failures | Configure a notification |
| `/users` | Manage workspace membership | Person, identity, role, invitation status and permitted actions | Invite or change a member |
| `/sso` | Configure organization sign-in | Provider/configuration status, domain or identity constraints, validation, enforcement risk and recovery path | Configure and verify SSO |
| `/audit` | Review security- and workflow-relevant changes | Actor, action, target, time, source and result; filters and export only where implemented | Inspect an event |

The project list and project creation flow must not require an admin-only action from an analyst when the server permits analysts to create projects. Conversely, the UI cannot grant more access than the server's policy.

### D. Project

#### 1. Overview — `/projects/[project]`

**Job:** answer “What do I do now, and why that?” The state of the repository is one line above the answer, not the answer.

The page is one column, in this order:

1. **Project identity and analysis status:** repository, and a run that failed, waits or is under way, using server-returned state only.
2. **One line of state:** whether the gate passes (opens the rules it is judged by), when and at which commit it was analyzed, how many findings, the health index; each leads to its own page. What was not read or could not run is one sentence under it that opens on the details; a gate that fails whatever is decided says so above everything.
3. **The inbox:** every opportunity that asks something, once, in the first section it fits: came back, fails the gate, needs a decision, accepted, waiting for an analysis; then what is for information, what was verified as fixed and what is gone without a fix being shown. The one thing to do next is open where it stands, with its statement, the code of its first place, why it comes first and the page's one primary button. Every other is one line: severity, title, first place, effort.
4. **What few people need at once, closed until opened:** the gate's rules and their source; the model's reading, attributed, changing no number or rank; how the analysis itself went.

Numbers over time, the dimensions of the health index and the findings by severity are on Health, History and Findings, not repeated here.

**Primary action:** the button of the next thing to do (decide, fix, or open what waits). Analyze stands in the page's header when the role and server state permit it.

**Empty state:** explain that the repository has not been analyzed and show the real first-analysis action. Do not show zero as a score or imply no issues.

#### 2. Opportunities — `/projects/[project]/opportunities`

**Job:** help people decide what work to prioritize, own and verify.

- Ranked list uses the server's ranking order and shows the basis on demand.
- Each row clearly separates severity, number of locations, rank, confidence/basis, effort/basis and decision status.
- Filters expose their active values, result count and reset action. Search scope is explicit.
- The list distinguishes open, closed, rejected, archived and other server-defined states.
- Decision updates show the actor, time, reason and server-confirmed next state.
- An opportunity reads top to bottom, on its own page, beside the list and in the CLI: why it matters, what is wrong with the code of each place (the first open, each other a line that opens, or all at once), how to fix it, the decision with what was decided and measured so far, then what it rests on, one line each that opens: rank inputs, effort assumptions, confidence basis, quantified or explicitly unquantified impact, how a fix is verified, the risk of the change, the model's reading, labeled as one, and the rule.
- "How to fix it" hands the opportunity to the person's own coding agent: opened there by the link the agent documents, with the prompt filled in and nothing sent, or copied for any other. What is handed over can be read first. An agent is named only when its link is documented.
- Where there is room the decision stands beside the code and stays in sight while it is read; the opportunity open beside the list stays in sight wherever the list is scrolled to.
- A person decides without leaving the list: `j` and `k` go through it, one key makes each decision its buttons make, `x` or a tick selects, and what is selected is decided on at once. Those a decision cannot be made on stay as they are, and it says how many. The list's head stands where it is whether or not something is selected: ticking one moves nothing.
- Every decision is said once at the foot of the page with Undo (`u`), for ten seconds or as long as somebody is at it, and can be undone on the opportunity until the next analysis. Undone is as it was before, reason included, not a second decision; so a decision asks no confirmation.
- Single keys: each page says its own, one listener runs them and `?` lists what they do there. Where two would have the same key, the narrower has it: the selection before the one that is open, that before the page. None acts while a person types or under a dialog, and each person can turn them off (WCAG 2.1.4).
- A marked-fixed status is not a verified outcome. Only a later comparable analysis can validate according to the tracked rule.

**Primary action:** record a valid human decision, inspect evidence, or open the exact work item. Do not make automatic acceptance the default.

**Empty state:** distinguish no opportunities found from no analysis, partial analysis, filtered-out results and failed analysis.

#### 3. Findings — `/projects/[project]/findings`

**Job:** inspect the rule-level observations behind opportunities.

- Every finding is tied to an analysis, rule and commit.
- Display rule name/ID, severity, category, file and line range, and relevant evidence.
- Filters must not imply that suppressed findings never existed or are fixed.
- Finding detail explains why the rule reports the pattern and what evidence it used.
- Code excerpts are escaped, size-limited and displayed as untrusted source, not executable content.
- A finding is not automatically a bug, vulnerability, defect or business impact unless the rule establishes that claim.

**Primary action:** inspect evidence or move to its related opportunity.

**Empty state:** distinguish no findings from a rule not run, missing evidence, partial coverage, suppression and a filter yielding no rows.

#### 4. Health — `/projects/[project]/health`

**Job:** understand the project's index and dimensions over time.

- Show the exact health index definition and limitations near the number.
- Show whether the score is complete and comparable with previous analyses.
- Dimensions link to the findings used to compute them.
- Trends show the actual analysis dates, not assumed daily points.
- Explain when a score uses partial coverage or an earlier scale.
- "Not measured" is distinct from zero and from 100.
- The visual scale must not reuse finding severity or opportunity decision colors.

**Primary action:** inspect the dimension or finding behind a change.

#### 5. History — `/projects/[project]/history`

**Job:** reconstruct what the product observed and what changed.

Each analysis entry needs run ID, commit, branch, time, status, coverage, findings/opportunities, gate and comparison eligibility. A comparison must state whether the two runs are comparable and why. Do not create a trend when required evidence is missing.

**Primary action:** open an analysis or compare two comparable analyses.

#### 6. System map — `/projects/[project]/system-map`

**Job:** see how the project is made, and explore relationships the analysis actually extracted.

- It opens on the map of the project's parts: its packages, or the folders of a single one, what imports above what it imports, at most sixteen at once. Any part opens into its own map at an address of its own.
- Parts that import each other in a circle are said first, with the files that close it.
- Every line can be followed to the files behind it; the same facts stand as a list, which is all a phone shows.
- Every node and edge has a defined entity/relationship type and a source/provenance route.
- Search and filtering expose scope and result count.
- Unresolved or unsupported relationships are not drawn as facts.
- The graph has a list/table alternative for keyboard and screen-reader users.
- Empty or unsupported language areas say what was not extracted.

**Primary action:** follow a real relationship to its source finding or entity detail.

#### 7. Production — `/projects/[project]/production`

**Job:** show runtime evidence where a configured source actually supplies it.

- Show provider/source, connection state, read time, duration, metric units and time window.
- No connected source is not the same as zero incidents, zero spend or healthy production.
- Failed reads state that runtime evidence is absent and the engine's analysis continues without it when that is what the actual implementation does.
- Alerts show their source and state. A metric without a known unit or time window is not suitable for a decision.

**Primary action:** understand the latest production read or correct a real connection problem.

#### 8. Reports — `/projects/[project]/reports`

**Job:** produce an accurate snapshot that can be shared or archived.

- Report includes project, branch, commit, analysis ID/time, rule/evidence coverage, opportunities, findings, formula definitions and limitations.
- Any export format is named only if implemented and tested.
- An exported report preserves the distinction between finding, decision, marked fix and later validation.
- Export failures must not be reported as success.

**Primary action:** generate a supported export or view its exact preview.

#### 9. Project settings — `/projects/[project]/settings`

**Job:** manage repository identity, analysis choices and project lifecycle.

- Show repository URL/path and branch.
- Explain when changing the repository address is accepted as the same repository and what data is retained.
- Explain external lookup settings at the point of choice: what leaves the repository, to which service, and what is sent.
- Schedule configuration is shown only where real and supported.
- Deletion is isolated in a danger zone with typed confirmation, a precise list of records affected, and server-confirmed completion.
- Permission restrictions are visible before the person submits an action.

**Primary action:** save a supported setting. Deletion is never a primary or casual action.

## 3. Shared component contracts

These are recurring design primitives, not independent page decorations.

| Primitive | Contract |
|---|---|
| `Page` | One page header and one content grid; embedded pages do not add duplicate headers |
| `Header` | The bar at the top (project scope, breadcrumb, search, account and theme), and the page's title, subtitle and actions |
| `Callout` | Something to know before what follows: an icon, a sentence, its explanation in the color of text, one action |
| `ShownOnce` | A key, a secret or a link that is shown this once, with the button that copies it |
| `Tag` | A state in a word or two, beside what it is the state of |
| `Section` | Consistent heading/description/action grouping and surface |
| `Stat` | Label, value, optional hint, optional link; absent data is not represented as a fabricated zero |
| `buttonClass` | Primary, secondary and destructive hierarchy; consistent size, disabled and focus states |
| `inputClass` | Shared field border/surface, readable placeholder, label supplied by caller and visible focus |
| `Dialog` | What stands over a page until it is closed: Escape or a press outside closes it, the focus stays in it and goes back |
| `useActions` | What can be done on the page, for the palette, the keys and their list |
| `say` | What was done, once, at the foot of the page, with Undo when there is a way back |
| `ResultRow` | What a search found: what it is, its name, its place and how it stands, the same in the palette and on the page of results |
| `Kbd` | A key as it is on the keyboard |
| `DataView` | One predictable loading, error, empty and data state contract |
| `LoadingState` | Communicates what is loading without fake progress |
| `ErrorState` | Names what failed and offers retry only when retry is possible |
| `EmptyState` | Says what is empty and gives a valid next action |
| `NoAnalysisState` | Distinct from a completed analysis with zero findings |
| `CategoryBadge` | Neutral classification; never severity or priority |
| `SeverityBadge` | Only the engine-defined severity levels |
| `OpportunityStatusBadge` | Only the server decision state; "Marked fixed" differs from "Fix verified" |
| `CoverageNotice` | Explains what did not run or was not assessed wherever results could be misread |
| `Evidence` | Rule, analysis, commit, path/line, source and interpretation boundary |
| `HealthChart` | Comparable points only, actual dates and coverage caveats |
| `LiveIndicator` | Browser event connection, not backend health |

A recurring element is added here only when it serves multiple screens. Routes should compose these primitives, not fork their own local status vocabulary, button palette or data-state logic.

## 4. State matrix

Every data-driven screen must intentionally handle the applicable states below:

| State | Required user understanding | Disallowed shortcut |
|---|---|---|
| Initial loading | What is being retrieved | Fake 0% or invented placeholder values |
| No record yet | What has not been created/analyzed | Showing a completed zero result |
| Empty result | The query completed and found none | Treating it as an error |
| Filtered empty | Active filters caused no visible rows | Hiding active filters |
| Running/queued | Server-reported progress/state and scope | Simulated percentages or client guesses |
| Complete | Exact run, commit and coverage | “Fully analyzed” without proof |
| Partial | Which analyzer/evidence is missing | Green success styling without qualification |
| Failed | What failed, what remains unknown and retry eligibility | Hiding failed analyzer coverage |
| Interrupted | Work ended before completion and recorded cause | Treating it as failed or complete without evidence |
| Stale | Which commit the data describes | Presenting it as the latest code |
| Offline/reconnecting | This browser's live-update status and last known data | Claiming the API itself is down |
| Forbidden | Which role is required and what legitimate next step exists | Showing a broken page or leaking data |
| Deleted/missing | The object no longer exists or access is revoked | Endless spinner or client-side success |

## 5. Responsive and accessibility behavior

- Desktop: persistent navigation and readable main grid; wide evidence may use the full content width.
- Tablet: preserve page scope, primary action and hierarchy; collapse secondary information before shrinking text.
- Mobile: drawer navigation, clear project breadcrumb, stacked actions, no horizontal page overflow and a card alternative for wide tabular data.
- Touch: primary touch targets aim for at least 44 × 44 CSS pixels where the layout permits.
- Keyboard: all actions reachable in logical order; visible focus; Escape handling; dialog focus return; no traps.
- Screen readers: landmarks, meaningful headings, labeled form errors, live status announcements, accessible names for icon-only controls and chart summaries.
- Zoom/reflow: content remains operable at 200% text zoom and narrow reflow widths.
- Reduced motion: no perpetual decoration; transitions honor the user preference.
- Contrast: WCAG 2.2 AA is the target for new and materially redesigned work; automated tests are necessary but not sufficient.

## 6. Journey acceptance checklist

For each journey, test as viewer, analyst and admin wherever permissions differ:

1. First visit with no workspace setup.
2. Returning user with one project and many projects.
3. First analysis, complete analysis, no findings and many findings.
4. Partial analysis with missing evidence.
5. Analyzer failure and retry.
6. Analysis in progress while the user navigates between projects.
7. Stale result after the repository commit moves.
8. Decision changed by another team member.
9. Marked fix followed by successful validation.
10. Marked fix followed by regression.
11. No longer detected without a recorded fix.
12. Model explanation missing, failed, stale or unavailable.
13. External evidence disconnected or read failure.
14. Forbidden direct link and revoked session.
15. Network loss, reconnect and stale client state.
16. Phone viewport, keyboard-only operation and screen-reader review.

A test is complete only when it checks both what the person sees and what the server actually accepted or returned. A rendered state alone does not prove the workflow.

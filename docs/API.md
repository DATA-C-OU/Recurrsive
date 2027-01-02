# API reference

Every operation, with what it does, the role it needs, what it takes and what
it answers, is printed from the routes the server registers, the table beside
them (`apps/server/src/routes/operations.ts`; a test holds one to the other)
and the code that answers (`apps/server/src/routes/answers.ts`, below):

- `GET /api/docs`: a page, which loads nothing.
- `GET /api/v1/openapi.json`: an OpenAPI 3.1 document, for an API client or a
  generator of one. Each operation carries `x-required-role` (public, viewer,
  analyst or admin), each status it answers with the schema of what is in it,
  and the reasons a refusal may give in `code`.
- <https://recurrsive.com/docs/api-reference>: the same on the website, with
  the shapes that answers are made of at <https://recurrsive.com/docs/api-shapes>.

What an operation answers is written nowhere by hand.
`node apps/server/scripts/answers.mjs` reads it from the types of what each
route sends, with the TypeScript compiler, and writes `answers.ts`; run it
after a route's answer changes (then `pnpm build` and
`node apps/website/scripts/references.mjs`). A test fails while the file is
not what the code says, and every answer the server gives in any of its tests
is held to the description: a field that is not described, one that is
missing, another status or another kind of content fails that suite. A field's
words are the comment beside it in its type.

What follows is what an operation's own line does not say.

Authentication: a session token from `POST /api/v1/auth/login` (or from single
sign-on, which a browser completes through the dashboard: `GET /api/v1/sso/public`
lists the providers a login page offers, `GET /api/v1/sso/login/:provider`
gives the identity provider's address, its signed answer is posted to
`POST /api/v1/sso/callback/:provider`, which sends the browser to the dashboard
with a one-time code that the dashboard's server exchanges at
`POST /api/v1/sso/exchange`) as
`Authorization: Bearer <token>`, or an API key as `X-API-Key: <key>` (an API
key sent as Bearer is refused). Keys are personal: any signed-in person
creates their own (`POST /api/v1/api-keys` with `{ name, expiresAt? }`, from a
session, not from another key; at most 20 each), lists them (`GET`) and
revokes them (`DELETE /api/v1/api-keys/:id`); an admin lists every key with
its owner (`GET /api/v1/api-keys?all=true`) and revokes any. A key acts for
its owner as the owner is now: never above the owner's current role, and not
at all once the owner is disabled or deleted.

Requests are closed. A route takes the fields and the query parameters it
declares (the OpenAPI document lists them) and `?project=`, which every route
takes; one that declares no body takes none. GitHub's deliveries alone hold
what GitHub chooses. A field or a
parameter it does not take, a value outside a filter's list or a number out of
range is a `400` whose message names it (`Unknown query parameter "sevrity".`,
`Query parameter "severity" must be one of: critical, high, medium, low,
info.`, `Query parameter "limit" must be <= 500.`): a misspelled filter is never
answered with everything, nor a misspelled value with nothing. Lists take
`limit` and `offset` as whole numbers and say in their answer which page it
is; audit `from` and `to` are ISO 8601 date-times with their zone, and audit
`kind` is `changes` (requests that changed something) or `reads`. The event
stream alone refuses in its own protocol (close code 4001).

Requests are limited per minute: a signed-in request (a session or an API
key) is counted by its account, whatever addresses it comes from (600 by
default, `RATE_LIMIT_USER_MAX`); any other request by its address (100 by
default, `RATE_LIMIT_MAX`). Every counted response carries `RateLimit-Limit`,
`RateLimit-Remaining` and `RateLimit-Reset`; beyond the limit the answer is
`429` with `Retry-After`. Health checks are not counted.

Sign-in limits password guessing: failed attempts are counted over 15 minutes
(5 for one account from one address, 20 for one account, 20 from one address),
and past a limit `POST /api/v1/auth/login` answers
`429 { code: 'LOGIN_THROTTLED' }` with `Retry-After`. The account is the one
the typed name resolves to, so its username and its email share one count;
`PUT /api/v1/auth/change-password` counts wrong current passwords on the same
counters. Only an active account acts: a `disabled` or `pending` one cannot
sign in, and its sessions, refreshes, API keys and event stream stop working.
A session token acts only while its session is active (sign-out, a password
or role change and disabling the account end it), with the account's role as it is now, and
`POST /api/v1/auth/refresh` signs that role, never the old token's. An
unexpected failure answers `500` with a generic `message` naming what failed
and the `requestId` to quote; the detail is in the server log. Accounts (admin):
a change the accounts do not allow answers `409` with a `code`:
`USERNAME_TAKEN`, `EMAIL_TAKEN` (one email is one account, whatever its
case), `LAST_ADMIN` (the only active admin cannot be demoted, disabled or
deleted), `OWN_ACCOUNT` (nobody lowers or deletes their own account) or
`SSO_ACCOUNT` (an account that signs in through SSO has no password).
`DELETE /api/v1/users/:id` deletes the account: its sessions end, its API keys
are revoked, its username and email are free; `PUT` with
`{ status: 'disabled' }` keeps it and stops it signing in.

Projects: the server keeps every analyzed repository apart (results,
decisions, outcomes, history, knowledge graph). Routes that read analysis
results take `?project=<id or slug>`, and `/api/v1/projects/:id` takes either
in its path. Without it, a server with one project
reads that one, and a server with several answers
`400 { code: 'PROJECT_REQUIRED' }` naming them (what a request reads never
changes because another project was analyzed); an unknown project answers
`404 { code: 'UNKNOWN_PROJECT' }`. `GET /api/v1/analysis/queue` is the
workspace's: the analysis running now, whichever project, how many wait (`queued`), and the projects that wait, first in line first (`waiting: [{ projectId, name }]`). `POST /api/v1/analyze` says what to analyze one of three ways: a project the server has, named as every route names one (`?project=<id or slug>`, or nothing at all on a server with one project: no body is needed, and it is analyzed at the address and branch it has), or an address, `{ gitUrl, branch? }` or `{ path }`, which becomes a project when it is not one yet (a name beside an address that is not that project's is refused, `400 PROJECT_MISMATCH`). Optionally `analyzers` and `include_reasoning`; any other field is refused with `400` naming it. It answers `202`
with the `project` it belongs to; one branch of a repository is its own project. A repository is one project however
its address is written (with or without `.git`, a trailing slash, another letter case): asked for under another
spelling, it is analyzed as the project it already is, and creating it again is `409 { code: 'PROJECT_EXISTS' }`
with that project. One analysis runs at a time, and the
others wait in one line, in the order they were asked for. A request made while
another analysis runs or waits is answered `202` at once with its place:
`message` reads "Analysis queued: 2 analyses run before it." and
`status.waiting` is `{ ahead: 2 }` (null on a project none of whose analyses
waits; `GET /api/v1/analysis/status` carries it too). Its address is checked
then (`422 { code: 'CLONE_FAILED' }` for a repository or a branch that is not
there) and its project is recorded, so that it is listed while it waits; a
repository that cannot be fetched when its turn comes is a failed run in its
project's history. Asked again for a project that already waits, the answer
is that same place; for the project being analyzed now, it is
`409 { code: 'ANALYSIS_RUNNING' }`. At most `RECURRSIVE_MAX_QUEUED_ANALYSES`
wait (default 20): beyond, a request, a schedule's run that
re-analyses or a push is refused with
`429 { code: 'QUEUE_FULL' }`. Several projects are analyzed by asking for
each: they stand in line together. A project that is being
analyzed, or waits to be, is not deleted or moved to another address (`409`). A server that is stopping
starts no analysis (`503 { code: 'SERVER_STOPPING' }`), and the one running is
recorded as interrupted; it, and those that waited their turn, are asked for
again when the server is back, in the same order (a schedule's waits for its
next time, one the server started by itself for its next look). A project whose latest analysis failed says so on its own record
(`lastFailure`, with why), until one completes. A clone larger than
`RECURRSIVE_MAX_REPOSITORY_FILES` files (default 200,000) or
`RECURRSIVE_MAX_REPOSITORY_MB` megabytes (default 2,048), without `.git`, is
removed and answered with `422 { code: 'REPOSITORY_TOO_LARGE' }` naming the
limit. `DELETE /api/v1/projects/:id` (admin) removes a project and everything
recorded about it, its schedules and their reports included.

A project also says whether its latest analysis was made by another version
of the engine than the server runs (`engineChanged`): each analysis records
the code that made its findings (`engineVersion`, a hash of the modules that
can change them and of no other, so a release that changes only pages or words
is not another version; also on each run of `/api/v1/analysis/history`), and the server compares it with its own. When it
is `true`, what the project shows is what that version found: a finding a
rule no longer makes is still listed until the project is analyzed again. The
dashboard says so on every page of the project, `recurrsive projects` and the
MCP resource beside the date, and the CLI's `health`, `gate` and
`opportunities` for a saved analysis.

A project's repository can move: it is renamed, transferred to another owner,
or its directory is moved. `PUT /api/v1/projects/:id` with the new
`repository` (admin) files the project under the new address and keeps
everything recorded about it: results, decisions, history, outcomes and
knowledge graph. It is accepted when the new address is the same repository:
it answers with the same branches at the same commits as the old one, or,
when the old address no longer answers, one of its branches is at the commit
the project last analyzed. Anything else is 409 `REPOSITORY_ANALYSED`:
another repository is a new project. Until the address is changed, pushes to
the new address match no project and are recorded as ignored.

What to do now: `GET /api/v1/inbox` answers `{ sections, next, open, gate,
analyzed_at }`. Every opportunity that asks something is in `sections` once,
in the first that fits it, in this order: `came_back` (closed before and open
again: verified as fixed and found again, or found in more places than when it
was rejected as a false positive), `fails_gate`, `to_decide`, `to_fix` (accepted), `to_verify`
(marked fixed). After them stand what asks for nothing: `to_wait` (marked fixed,
and its rule reads the history of the code, so time says whether it is, and its
`next` says when), `to_know` (of severity `info`), and what the latest analysis closed, `verified` as a fix or `gone`
without anything showing one. Only sections that hold something are given,
each `{ key, title, says, items }` in rank order. An item says `why` it stands
there, its `action` (`decide`, `fix`, `analyze`, or null) and that in words
(`next`), its `ranking`, how many `places` it was found in and the first of
them by name. `next`, beside the sections, is the one thing to do next, null
when nothing asks for anything; `open` is how many do. `gate` is the verdict
in a sentence, with `not_judged`: why it fails beyond the opportunities (an
analyzer that failed, source nothing could read, rules that could not be
read), which no decision clears. A decision moves an opportunity at once. The
project's Overview, `recurrsive next` and MCP (`what_next`; `what_next_here` for a
local analysis) give the same answer.

The gate: `GET /api/v1/gate` answers whether the project passes its gate as it
stands: `{ verdict: 'pass' | 'fail', failing, held, warnings, reasons, notes,
open, in_force, summary, rules_summary, analyzed_at }`. Its open opportunities,
with the decisions recorded since, are judged by the rules in force at its
latest analysis: the project's own (`gate` in its `.recurrsive/config.json`,
read from the analyzed commit) or the defaults (fail on what the code added
since an opportunity was first found at `high`, and on anything open at
`critical`; warn on `medium`). Each hit says the threshold it reached, where
that is stated (the project's rules, its category's or its rule's) and what
reached it: `because: 'added'` with `places: { now, were }`, or
`because: 'open'`. `held` lists the opportunities that would fail had the code
added them, and of which everything was there: each fails once the code adds
to it. An opportunity says what was there in its `baseline` (its places at
each severity or above that the code has not added). A recorded decision changes the answer
at once; new rules take effect at the next analysis. An analysis in which an
analyzer failed, or rules that could not be read, fail it, and `reasons` says
so. It is the verdict `recurrsive analyze --gate` exits with, and the "Gate"
part of every report (`/api/v1/reports/:format`).

Comparing runs: `GET /api/v1/analysis/compare?baseline=<run id>` compares the
project's latest successful run with an earlier successful one (default: the
previous): each run's counts and commit, `finding_delta`, `opportunity_delta`,
and `changes`, what became of each opportunity in between, in the timeline's
words and from the same record (`null` when the record no longer goes back that
far). `same_version` is `false` when another version of the product made the
earlier one: part of what moved may then be the rules, not the code.

Health and what an analysis checked: `GET /api/v1/health-score` returns the
index of the latest analysis (`overall_health`), each dimension's score
(`dimensions`, with `dimension_details`) and `coverage`: `{ recorded,
complete, conclusive, rules: { run, total }, failed, not_run,
disabled_rules, evidence_skipped, evidence_partial, asked, not_assessed, code, product_lines, summary }`.
`code` is `{ files, read, unread }`: the project's source files (product code
in a programming language), how many of them the rules that read code read,
and those they did not by language (one Recurrsive does not parse, or a file
it could not). `complete` is true only when every rule ran and all of the
source was read; with none of it read, the rules that read code are in
`evidence_skipped` and the gate cannot pass.
The index is `100 × e^(−weight / (200 × size))` (`formula` says it in one
sentence): each finding adds a weight by its severity, and `size` (in the response) is
the product code in units of 20,000 lines, at least 1, from `product_lines`
(the lines of product source the analysis read: not tests, fixtures, scripts,
generated or vendored files, nor files in a language that is not parsed). A project of up to 20,000 lines is counted
whole; a larger one is judged by how dense its findings are, so its index can
move as it improves. A dimension scores `100 × e^(−findings / (10 × size))`.
Either is 100 only when nothing counts against it: what still does leaves it at 99 or less.
`previous_score` and `change` compare with the previous run only when both
are on one scale: a run stored before its size was counted (`product_lines`
`null`) was scored at size 1, so it is not compared with one divided over a
larger size, and each point of the history and of the trends says so in
`same_scale` (on the latest analysis's scale). A dimension none of whose rules ran
scores `null`, "not measured", never 100. A dimension's score is computed from
the findings in the categories it covers, and `GET /api/v1/findings?dimension=<dimension>`
lists exactly those (an unknown dimension is a `400` that names the known ones). A listing of findings is
asked by one filter on every surface (`findingsWhere` in `@recurrsive/engine`; the CLI's `findings` and MCP's
`list_findings_here` take the same names): `severity`, `category`, `dimension`, `analyzer`, `rule` (a rule's ID: the
findings its opportunity is made of) and `path` (a text the path of one of a finding's places contains, letter
case aside: `src/billing` is a directory, `invoice.ts` a file wherever it lies). `GET /api/v1/findings/summary`
takes the same filter and answers what a listing asked by it counts: `total`, how many it holds, and `by_severity`,
`by_category`, `by_analyzer` and `by_rule` (`{ rule, title, findings, places }`, the one with the most findings
first), each counted with the rest of the filter kept, so each says what choosing a value would list. Asked
nothing, they are the counts of the whole analysis. `evidence_skipped` lists each rule
not run because evidence it reads was unavailable, as `{ rule_id, need_id,
state, reason }` (`need_id` is `code`, `code.importers.npm`, `code.routes`, `git.history`,
`git.history.complete-window` or `vulnerabilities.lookup`; `state` is
`unavailable` for what was never there and `failed` for what was asked for and
did not arrive; `reason` is what was missing, such as "no git history was
read"); its absence of findings is not evidence of a fix. `evidence_partial`
lists each rule that ran on part of what it reads, as `{ rule_id, need_id,
reason }`: the rules that read the git history, when the history read is
shorter than its window (a shallow clone, or more commits than one analysis
reads). What they found is there; what they did not find was not checked, so
`conclusive` is false and an opportunity of theirs that they did not find
keeps its state (never "no longer detected"). `rules.total` is the
number of rules the analysis had: a rule that reads evidence the analysis did
not ask for (known vulnerabilities, below) is no part of it and is not
counted. It is named instead: `not_asked` lists each such rule with what it
reads and why (`{ rule_id, need_id, reason }`), and `summary` says it ("1 more
rule was no part of this analysis (the lookup of known vulnerabilities was not
asked for): dependency.known-vulnerability."), so a count of rules is never
read as every rule the product has. A rule for code in a language the project
has none of is named there too, with `need_id` `code` ("12 more rules were no
part of this analysis (for TypeScript and JavaScript code, which this project
does not have): …"): it did not run and find nothing, there was nothing of its
kind to read. `asked` is what the analysis asked outside
the repository, each in a sentence ("osv.dev was asked about 783 installed
package versions: none has a known vulnerability."); `summary` ends with it. A rule
that history only narrows, such as the one for destructive migrations, still
runs without it. `conclusive` is false when an analyzer failed or required evidence was
unavailable. An analysis stored before coverage was recorded says
`recorded: false` with `complete`, `conclusive` and `rules` `null`, and is
scored as it was then. Each point of `/api/v1/health-score/history` and of the
timeline's trends carries `complete` and `same_scale`; each timeline snapshot its `coverage` and `same_scale`,
and a dimension's trend has no point for a run that did not measure it.

What is kept of a project's past: its newest 100 runs as they are, and of those
before them the last completed run of each week, for ten years
(`/api/v1/analysis/history`, `/api/v1/timeline/snapshots` and the trends list
exactly these). What was verified is a ledger of its own (`/api/v1/outcomes`,
the newest 5,000 of each project), so a run that is no longer kept takes none
of it along: the timeline's events come from the ledger. Analyses that found
the same (findings, open opportunities, health), with no other event between
them, are one event, so a project analyzed at every push reads by what
happened: its `metadata.analyses` says how many and `metadata.since` when the
first of them was, and each stays a snapshot. `GET
/api/v1/timeline/months` gives the project month by month (UTC), newest first
and with none left out: `overall_health` and `opportunity_count` at the month's
last completed analysis (null in a month without one), with its `complete` and
`same_scale`; `changes`, what was verified in the month; `days_to_fix`, the
median number of days from an opportunity's first report to its verified fix;
and `engine_changed`, true when another version of the engine analyzed the
project than before, since part of a difference may then be the rules' and not
the code's.

Reports: `GET /api/v1/reports/:format` (`markdown`, `html`, `json` or `sarif`) is the report of the
project's latest analysis, the one report every surface renders (the CLI's `analyze` and `report`, MCP,
schedules): the project, its commit and when it was analyzed; the health index (a number, with
no name of a level put on it), its formula and each dimension's score; what
the analysis checked (`coverage`); findings by severity and category; the brief; and the open
opportunities in rank order with their priority and what it is made of, locations, impact, effort,
evidence and explanation. Closed ones (validated, rejected, archived) are counted apart. The same
analysis gives the same text; JSON is the report's object (`report: "analysis"`,
`version: 1`); SARIF 2.1.0 lists the open opportunities. An unknown format is answered `400` with the
supported ones, before anything else.

This route is the one way a report leaves the server: the dashboard's downloads, the CLI
(`recurrsive projects report <project> --format <format>`) and MCP (`get_report`) call it, and a
schedule's files are the same report. A table for a spreadsheet (CSV) is not among its formats.

The knowledge graph: `GET /api/v1/graph/entities` lists a page (`limit`,
default 50 and at most 500; `offset`), optionally of one `type`: what the most
depends on first, each entity with `dependents` (how many entities import it,
need it or call it as their model, directly), then by type and as they were
stored; with `total`: how many there are in all, the number
`GET /api/v1/graph/stats` counts. An entity (`GET /api/v1/graph/entities/:id`)
comes with its `connections`: its own relationships a kind at a time (one
`type`, one `direction`: `out` from it, `in` to it), each kind with what it is
in words (`label`: "Imports", "Imported by"), how many there are (`total`) and
the first 20, each the `relationship` and the `entity` at its other end, by
qualified name. `GET /api/v1/graph/entities/:id/connections` gives the rest a
page at a time (`direction`, `type`, `limit` up to 200, `offset`); every
relationship of the graph is in its file, below. `GET /api/v1/graph/search?q=…` (`type`,
`limit` up to 200) finds the entities whose name, qualified name or
description contains a term of the query (terms are separated by spaces),
wherever in it and whatever its case: `analysis` finds `runAnalysis`. The
closest come first, in the same order on every run: a name or a path that is
the query (`src/auth.ts`), a path that ends with it (`lib/auth.ts`), then the
names holding more of its terms, a name that begins with it, the shorter name;
any other match in a path or a description comes after every match in a name. It is the one search of the product: `GET /api/v1/search?q=…`
(`scope`: `findings`, `opportunities`, `entities` or `all`; `limit`, how many
of each, 50 at most) applies the same rule to findings and opportunities too:
their titles, their texts and the files they are in, or an id, whole or its
first part. Each result has its `type`, `id`, `name`, `place`, what holds the
query (`match`), and its `severity`, its `status` (an opportunity's; a closed
one comes just after its equals) or its `entity_type`. The CLI (`search`, `graph --search`) and MCP
(`list_entities_here`) calls the same function on a local graph.
`GET /api/v1/graph/entities/:id/neighbors?depth=1..3` (default 1) gives the
entities within that many hops, each once with its distance (`hops`), nearest
first, and the relationships between them: at most 500 entities and 5,000
relationships, with `truncated: true` and a `note` when the neighbourhood is
larger. `GET /api/v1/graph/export/:format` gives the whole graph as one
file, the one way it leaves the server: `json` is a document of everything
the graph holds (`version`, `exported_at`, `project`, `entities`,
`relationships` and `stats`, the counts of what it holds), `graphml` is the
same graph for the tools that draw and query graphs (a node for each entity
with its name, type, qualified name and file, an edge for each relationship
with its type). An unknown format is answered `400` with the supported ones.
The dashboard's system map offers both, and `recurrsive graph --export <file>`
writes the same file from a local analysis. Nothing reads such a file back
into a graph: a graph is what an analysis found, and an analysis is its one
source.

Schedules: `POST /api/v1/schedules` with `{ name, schedule, projectId, formats?, reanalyze? }`
writes the report of one project (`projectId` is its id or slug, required) in each format, after
re-analyzing it unless `reanalyze` is false; `schedule` is a 5-field cron expression in UTC, at most
every 15 minutes, and a server keeps at most 50. `PUT /api/v1/schedules/:id` is the one way to change
one: any of `name`, `schedule`, `formats`, `reanalyze` and `status` (`active` or `paused`); what is
not named stays. Its project is not among them (`400`): a schedule's runs are reports of that
project. The next run is counted from now when the time changes and when a paused schedule resumes,
so it does not run for the times it was paused through. The dashboard's Schedules page edits a
schedule in the form that made it.

Decisions: `GET /api/v1/opportunities?status=open` (or `closed`, or one status)
lists opportunities; closed ones (validated, rejected, archived) rank last.
Every opportunity the API returns (list, detail, a decision's answer) carries
`ranking`: `{ rank, of, severity_total, confidence, occurrences, effort_hours,
priority, formula }`, its rank among the open ones (`null` when closed)
and the inputs of the one ranking formula, the severity weights of its
problems summed (`severity_total`) × confidence ÷ max(1, effort hours).
`formula` is that priority in one sentence with
its own numbers ("severity 42 (14 locations) × confidence 85% ÷ 3.8 hours of
effort = 9.39"): what the dashboard, the CLI, the reports and MCP all show.
`GET /api/v1/opportunities/:id`, and a decision's answer, add what is wrong
case by case. `steps` is what to do first, the one that takes the most away first (the severity
of its findings summed, as in the ranking): each says what to do (`says`), the command that does it (`run`: `{ command, dir }`,
`dir` the folder of the project to run it in, `""` for its own; `null` when it is
done by hand), what it changes (`about`: the packages) and how many of the
findings it is for (`finding_count`), with the most severe one's `severity`. A step is there when it is for several
findings or a command makes it; a command holds only names that a shell reads
as one word. `cases` is each finding of its rule in the latest analysis, the most
severe first (100 at most, `case_count` says how many there are), with its
`finding_id`, its `statement`, its `severity`, its `locations` and the
`evidence` it rests on besides them (the commits a rule counted). A location
there has its `code` when it was kept (`lines`, each `{ n, text }`, and `gap`
for the lines of a long construct left out), `url`, its address in the
analyzed commit on the repository's host when that is a GitHub, GitLab,
Bitbucket or Codeberg one, and `about` when it is not lines of a file: the whole
of one (`{ kind: "file", lines }`), one the project does not have (`"missing"`)
or the project itself (`"project"`). Locations of one finding that follow each
other closely in a file are given as one, with the code around all of them:
`start_line` and `end_line` are then the first and the last, `places` how many
it stands for, and `marks` the lines it points at when they are not one
stretch. `code_note` says why some have no code
(`null` when each has). `GET /api/v1/findings/:id` gives a finding's
`locations` and `code_note` the same way; lists carry no code. The lines are
those the analyzed commit had, credentials redacted, kept unless the analysis
setting `keep_code` is off (`PATCH /api/v1/config`, admin; off deletes what was
kept, and `GET /api/v1/config` shows it as `code: { kept }`) or the
repository's configuration says `"output": { "code": false }`.
`fix`, beside `cases`, hands the opportunity to a coding agent: `{ prompt,
github }`, a text with the places, what is wrong at each, how to fix it and how
to check the fix (no code but what a statement quotes; short enough for the
links agents open), and `owner/name` of the repository when it is on
github.com. It is `null` for a closed opportunity.
`PATCH /api/v1/opportunities/:id` with `{ status, reason?, false_positive? }`
moves one through its lifecycle (a move that is not allowed answers `409` with
the `allowed` ones). `validated` is never set by hand (`400`): the next
analysis validates an opportunity when its rule no longer reports it, after
it was accepted or after the code of every file it was found in changed
(`found_in` holds each file's content hash as of the analysis that built
it), and reopens it as a regression if the rule reports it again. One that
stops being reported with neither is archived with `resolution:
"no_longer_detected"`. `false_positive` goes with
`rejected` only: `true` lowers the rule's confidence for the project at the
next analysis.
`POST /api/v1/opportunities/decisions` with `{ ids, status, reason?,
false_positive? }` records one decision on up to 200 at once, and
`POST /api/v1/opportunities/decisions/undo` with `{ ids }` takes the latest
decision on each back: it is again as it was before it, its earlier reason
included, and an issue that decision opened is closed. Both answer `{ changed,
refused }`: the opportunities as they are now, and `{ id, message }` for each
that could not be, which holds back none of the others. An opportunity that
can be undone carries `before_decision` (what it was, and when it was
decided); an analysis settles it, and there is nothing to undo after one. The
audit trail has an entry for each opportunity, and keeps an undone decision
beside its undoing.

Suppressions: a location accepted on purpose is written in the repository, as
a comment `recurrsive-ignore <rule-id>[,…] -- <reason>` on its line or the line
above, or a line `<rule-id> <path pattern> -- <reason>` in `.recurrsiveignore`.
`GET /api/v1/findings/suppressed` lists what the latest analysis suppressed,
suppressions that match nothing any more and those it could not apply (no
rule, no reason). An opportunity whose every location is suppressed is closed
as `suppressed`, never counted as a fix. Locations fixed next to a suppressed
one are still fixed: the outcome is `validated` (or `progress`) and says both,
in `suppressed` (how many a suppression took out) and in `counts`, the one
sentence every surface shows: "11 → 0 occurrences (10 fixed, 1 suppressed in
the repository)". `GET /api/v1/outcomes` serves `counts` with every outcome.

Every count that moves between two analyses is an outcome, so "no change"
means none did. An opportunity that still fires with fewer occurrences is
`progress` when it had been accepted, or when the code of every file that has
fewer changed. One that still fires with more, found by the same rule and the
same version of Recurrsive, is `grown`: the timeline has it as an event, a
tracked issue is told and the event `outcome.grown` is sent to the webhooks
that ask for it. A count that moved with no change to the code to show for
it is `recounted`, with its `cause`: `rule_changed`, `engine_changed` (another
version of Recurrsive made the analysis before), `suppressed`, `not_judged`
(its rule could not judge every file this time) or `code_unchanged` (the
places left code nobody touched: a change elsewhere, or time for a rule that
reads the history). `counts` says the cause in words.

A person's decision stands for what it was a decision about. An opportunity
set aside as real but not worth doing, or archived, is theirs whatever is
added to it: its count is not followed. One rejected as a false positive was
judged by the places it had: found in more of them by the same rule and the
same version of Recurrsive, it is open again (`grown`, with the reason on the
opportunity), and the gate judges it. A single place accepted on purpose is
written in the repository (`recurrsive-ignore`), where it stays accepted.

People come in by a link, and choose their own password by it: nobody else
ever knows one. `POST /api/v1/invites` (admin; an email and a role) makes a
link to join, `POST /api/v1/users/:id/password-link` one to a new password for
an account. Each answers with the link's `url` and `token` once (the server
keeps a hash), works once, and takes the place of the one before it, so a lost
link is replaced by asking again. A script that makes accounts uses the token
itself: `POST /api/v1/links/use` with a `username` and a `password` answers
with the account and a session.

A project stays current by itself: every 15 minutes the server looks at its
repository (`git ls-remote`, at any git host, with nothing set up there) and
analyzes it again when it is out of date: its code has moved, a different
version of Recurrsive runs here than the one that analyzed it, or what it asked
about known vulnerabilities is a day old. Such an analysis starts only when no
other runs or waits; the project then rests, nineteen times as long as the
analysis took (15 minutes at least, a day at most); and a model explains one of
them a day at most, where `enable_reasoning` is on. `staysCurrent` says of a
project whether the server does this, and `look` what it saw last:
`{ at, found, why, says }`, where `found` is `current`, `analyzed`, `resting`
(out of date, and analyzed again once it has rested), `unreachable` (its
repository did not answer) or `failed` (its analysis failed; the same code is
tried again in a day), and `says` is that in a sentence. The setting is
`keep_current` (`PATCH /api/v1/config`, admin; on by default, and shown as
`current: { kept, looks_every_minutes }`); a project chooses for itself with
`keepCurrent` (`PUT /api/v1/projects/:id`; `null` follows the setting).

Re-analysis on push, for a push to be analyzed at once: an admin generates a secret with
`POST /api/v1/push-hook/secret` (returned once) and adds a webhook where the
repository is, on GitHub, GitLab, Bitbucket, Azure DevOps, Gitea or Forgejo,
pointing at `POST /api/v1/hooks/push`; `GET /api/v1/push-hook` says what to enter
in each (`hosts`). Before anything in a delivery is read it proves that it has the
secret, in the way of its host: GitHub, Bitbucket, Gitea and Forgejo sign the raw
body with HMAC-SHA256, GitLab sends it as `X-Gitlab-Token` and Azure DevOps as the
password of Basic authentication, so give those two an `https` address. A push to the
branch a project tracks (its own, or the repository's default) queues its analysis
(`202`); one whose commit was analyzed already is answered so, and anything else with
why it was ignored. A delivery ID is handled once. `POST /api/v1/hooks/github` is the
same, at the address GitHub was given before there were others. `GET /api/v1/push-hook/deliveries` lists what was done: a delivery that
queued analyses says `queued` until they end, then `analyzed`, or `failed`
with why (an analysis failed, the queue was full, or a restart interrupted
it); `DELETE /api/v1/push-hook` turns it off.

Backups (admins): `POST /api/v1/backups` takes a backup of the server's state
now, while it runs, and answers with what it wrote (`name`, `taken_at`,
`store`, `files` with their sizes, `removed` for the older ones it dropped);
`GET /api/v1/backups` lists the backups kept, newest first, with the
directory, how many are kept and how often the server takes one by itself. A
backup stays on the server's disk (`docs/DEPLOYMENT.md`, "Backup and
restore"); `409 BACKUP_IN_PROGRESS` while one is being taken.

Private repositories: `PUT /api/v1/git-credentials/:host` with
`{ token, username? }` (admin) stores an encrypted read-only token used when
cloning `https://<host>/…`; `GET /api/v1/git-credentials` lists hosts, user
names and dates, never tokens; `DELETE` removes one.

Where a team works (admins): what Recurrsive does in GitHub, GitLab, Bitbucket,
Azure DevOps, Jira and Linear. `PUT /api/v1/connections/accounts` with `{ system,
host, token, email?, api_url? }` asks the system whose the token is and stores it
encrypted (`host` is `dev.azure.com/<organization>` for Azure DevOps; `email` of
its account for Jira and Bitbucket; `api_url` only for an API that is not at its
usual address); `DELETE` with `?system=&host=` removes it.
`GET /api/v1/connections/places?system=&host=` lists where issues can go in a
tracker beside the repository: a Jira's or an Azure DevOps organization's
projects, a Linear's teams.
`PUT /api/v1/connections/projects/:project` with `{ issues?, issues_in?,
pull_requests? }` turns either on or off, and answers the project as it is
then; `issues_in` (`system`, `host`, `at`) is where its issues go from then on,
its repository's own tracker when it is left out.

`issues`: its opportunities are worked as issues there. Turning
them on first reads the place (whether anyone can read it)
and that issues can be worked in it: what the system refuses is a `422`
`CONNECTION_REFUSED` naming what the token lacks, a host that cannot be
reached a `422` `CONNECTION_UNREACHABLE`, no token a `409` `NO_ACCOUNT`, a
project that is on no such system a `400` `NOT_CONNECTABLE`,
then brings the tracker to the record and answers how many issues it
`changed`, or the `error` that stopped it. From then on one rule keeps each
issue to its opportunity: accepted or in progress, the issue is opened (once)
or reopened; rejected or archived, it is closed as not planned with the
decision's reason; an analysis that records a count that moved (progress, more
occurrences, or a count that shows no change to the code, with why) comments
with the counts, one that verifies the fix comments with the evidence and
closes it as completed, a regression comments and reopens it. A security or privacy
opportunity is never opened as an issue where anyone
could read it before the fix: whether anyone can is asked again at the moment such
an issue would be opened. On GitLab it is opened as a confidential issue then; elsewhere
the opportunity is counted as `withheld`. An issue stays in step where it was
opened when a project's issues go elsewhere. A call
that fails is kept on
the project (`last_error`) until one works, and never blocks the decision or
the analysis behind it.

`pull_requests`: whoever may ask for a fix can have a proven one opened.
`POST /api/v1/opportunities/:id/fix/pull-request` with `{ finding_id }` makes
the change on the files of the commit it was proven on, on a branch of its own
(`recurrsive/<rule>-<finding>`) that starts from that commit, and opens it into
the branch the project is analyzed on, as a pull request on GitHub and a merge
request on GitLab. git pushes the branch, so what is opened is the commit that
was proven; one that is refused leaves no
branch behind. It answers `201` with the fix, whose `pull_request` says its
`label` (`#12`, `!12`), the `url` and who opened it, and `200` with the same when it was
opened before. An opportunity nobody had decided on is accepted by it. Refused
with a `409`: `PULL_REQUESTS_OFF`, `NOT_PROVEN`, `REDACTED` (a credential
stands in its lines), `CLOSED`, and `PUBLIC_REPOSITORY` for a security or
privacy fix, which everyone could read before it is out.

`GET /api/v1/connections` lists the `systems` that can be connected with what
each asks for, the `accounts` (never a token) and every project: its
`repository` in one of them (or `null`), `issues` (whether they are `on`, since
when and by whom, the `place` they go to, `public` as last
asked, `last_error`, `to_open` and `to_close`, which is what turning them on
would do now, `withheld`, and how many are `open` and `closed`) and
`pull_requests` (`on`, `since`, `by`). `GET /api/v1/opportunities/:id` gives the
opportunity's `issue` (`label`, `system`, `url`, `state`, `updated_at`), and the event
`opportunity:issue` tells open pages it changed.

Production metrics (runtime evidence), per `?project=`:
`PUT /api/v1/production/source` with `{ url, token? }` (admin) connects the
endpoint where the project's deployment exposes Prometheus metrics and reads it
at once; the token is sent as a bearer, stored encrypted and never returned
(omitted, it is kept while the URL stays on the same origin; `null` removes
it). `GET /api/v1/production` returns the source and the latest read: whether
it worked and why not, the series read, the alerts that fire (`ALERTS` or
gauges named `*_alert`) and the AI spend the service measured over 24 h (a
gauge named like `*_ai_cost_usd_24h`). Every analysis of the project reads it
first and records the read with the run (`production` in
`/api/v1/analysis/history`); a failed read never fails the analysis.
`POST /api/v1/production/read` (analyst) reads now;
`DELETE /api/v1/production/source` (admin) removes the source and its reads.
Reads go through the outbound guard: public addresses only, no redirects, at
most 4 MB, 10 s.

Known vulnerabilities: with the analysis setting `lookup_vulnerabilities`
(`PATCH /api/v1/config`, admin; `GET /api/v1/config` shows it as
`vulnerabilities: { source, lookup_by_default }`), an analysis asks osv.dev
which package versions the project's lockfiles install have known
vulnerabilities. The most specific choice made wins: a project's own
(`lookupVulnerabilities` on `PUT /api/v1/projects/:id`, admin: `true` always,
`false` never, `null` follows), then the repository's configuration
(`vulnerabilities: { lookup: true }` or `false`), then this setting; nothing is
asked when none was made. A repository that says `lookup: false` is not looked
up because the setting is on.
What is sent is those names and versions, never a name under a scope the
project's `.npmrc` keeps on a registry of its own, nor a Go module its builds
take as private (`GOPRIVATE`). The rule
`dependency.known-vulnerability` reports each vulnerable version (in a
finding's `metadata.data`: `package`, `version`, `ecosystem`, `reach` (`product`,
`other-parts` of a Go module than the ones at fault, `development`, `declared`,
`transitive`, or `unread` where code was not read), `installed_for` (the project's
own dependencies that bring it, the nearest first, ten at most), `imported_in` (the product files that
import it, ten at most), `fixed_in` (the first version outside every
advisory's affected ranges, which the database was asked about as well) and
`advisories` with each one's `id`, `aliases`, `severity`, `fixed_in` and
`url`). Its location is the line that sets the version: the manifest's
declaration, or the lockfile's entry for a package nothing declares. `GET /api/v1/rules`
marks such a rule `when_asked: true`. Each rule there has `languages` (those
whose code it reads, or `null` for one that reads the repository itself), `precision` (what a
finding shows as its confidence), `stated_precision` (its author's estimate)
and `judged` (`true_positive`, `false_positive`, `debatable`: what reviewers
judged of its findings on audited repositories, or `null` when none was
judged, in which case the two precisions are equal). `GET /api/v1/rules/:id` is one of
them with `examples`, one for each language it reads: `files`, each with the `change` from
what the rule finds to what it advises (a line of a diff each: `-`, `+` or a space), and
`history` and `later` for a rule that reads the git history. An opportunity's page has the
one in the language of its first place as `example`. A lookup that does not complete is in
`coverage.evidence_skipped` with `state: "failed"`, and the gate fails with
"The analysis is incomplete".

Explanations: with `include_reasoning` (or the analysis setting
`enable_reasoning`) and a language model chosen (`/api/v1/model`, or
`RECURRSIVE_LLM_API_KEY`, which comes first), every open opportunity
gets an `explanation` (`summary`, `findings`, `priority`, `effort`, `steps`,
`caveats`, `model`, `generated_at`, `places`, `input_hash`): `findings` reads each
location whose code the model was shown (`confirmed`: the code does what the
rule describes and what the rule says is at stake can happen there;
`likely_false_positive`: it does not, or nothing is at stake at that location;
or `unclear`; each with a reason), `priority` says what its priority is made of and
whether the project makes it more or less urgent than its rank, `effort` what
the work consists of and whether the estimate looks low or high. The model
changes no number or rank; an answer with a figure that is not in its input,
or that does not read each shown location exactly once, is rejected. One whose
input (evidence, locations, code at its first locations, the rules' numbers)
says the same keeps its explanation without asking the model again. Code that
only moved in its file says the same: the lines the explanation names are then
given where they stand now (`places` are those the model was given, in order).
One that changed otherwise (a place more, another number) goes, and the
readings of the places whose own code says the same stay, under `readings` of
the opportunity: the next explanation is written with them, and the model is
asked to read the other places alone.
`include_reasoning: true` spends on the model, so while the setting
`enable_reasoning` is off only an admin may send it (others get
`403 { code: 'REASONING_OFF' }`); `false` is always accepted. The model is
asked within a daily budget, `RECURRSIVE_LLM_DAILY_TOKENS` (tokens read and
written, every project together, per UTC day; default 3,000,000, `0` for no
limit), counted as each model call answers (a per-day count of its own, which
pruning or deleting history does not reduce).
Past it no further call is made: the analysis completes, and its
`explanations.error` says the budget is spent and renews at 00:00 UTC.

The brief: after the explanations, the model reads the whole analysis (the
ranked open opportunities, their explanations, the health index and the points
each opportunity's findings add to it) and writes a brief, which
`GET /api/v1/analysis/brief` returns: `{ summary, start_with, likely_noise,
health, model, generated_at, input_hash }`, each item `{ opportunity_id, why,
title, status, rank }` with the opportunity's current title, rank and status,
or `null` when the latest analysis has none. It is reused while its input is
unchanged; without explanations asked for, the previous brief is kept only
while it still describes the analysis.

Each successful run in `/api/v1/analysis/history` names the commit it
analyzed (`commit`, when the project is a git repository; runs recorded
before 2026-12-12 have none), and records what the step did:
`explanations: { requested, considered, explained, reused, failed,
stale_dropped, model?, error?, failures?, duration_ms?, usage?, brief? }`, where `considered`
is the number of open opportunities, `failures` lists each opportunity left
without an explanation and why (the next run tries again), `duration_ms` how
much of the run's `durationMs` the step took when the model was asked (runs
recorded before 2026-12-23 do not say), `usage` the tokens
the model read and wrote for explanations and brief together (`input_tokens`,
`output_tokens`), and `brief` `{ status: written | reused | failed | none,
error? }`. A failed step never fails the analysis.

Real-time events: a WebSocket at `/ws` streams `analysis:started`,
`analysis:progress`, `analysis:finding`, `analysis:complete`, `analysis:error`,
`opportunity:updated` (its status changed: `from`, `to`, the `reason` when one
was given, and `undone`, when the decision was made, if one was taken back)
and `opportunity:issue` (an opportunity's issue was
opened, closed or reopened), each as `{ type, timestamp, data, project: { id,
name } }`. The first message is `{ type: "connected" }`. The stream is one-way:
what a client sends is not read.

It is opened with a one-time ticket, never with a session token or API key in
the address: `POST /api/v1/auth/ws-ticket` (any role, signed in or with an API
key) answers `201 { data: { ticket, expires_in: 30 } }`, and
`/ws?ticket=<ticket>` accepts it once within those 30 seconds. Anything else is
closed with code 4001. Every half minute the server checks that each listener
is still signed in (the session or key the ticket was asked with, and the
account) and closes with 4001 the sockets of those who are not; a client asks
for a new ticket to come back. `429 TOO_MANY_TICKETS` when 1,000 tickets are
waiting to be used. At most `RECURRSIVE_MAX_SOCKETS_PER_ACCOUNT` streams are
open for one account (default 20) and `RECURRSIVE_MAX_SOCKETS` on the server
(default 1,000): one more is closed with code 4029 and a reason naming the
limit.

Webhooks (`/api/v1/webhooks`, admin) are how the server tells others what
happens. `POST /api/v1/webhooks { url }` is enough to add one:

- `format` is what is posted: `json`, the event itself, or a message as
  `slack`, `teams`, `google_chat` or `discord` takes it. When it is not given,
  it is that of the service the address is one of, and `json` for any other
  (`GET /api/v1/webhooks/formats` says how the addresses of each look).
- `events` (of `GET /api/v1/webhooks/events`) and `min_severity`, which holds
  for new opportunities and those with more occurrences. When they are not
  given, `json` gets every event, and a channel what somebody has something to
  do about: `analysis.failed`, `outcome.regressed`, and `opportunity.created`
  and `outcome.grown` from `high` up.
- `projects`: ids or slugs; every project when not given, or `null`.
- `secret` signs `json` deliveries with HMAC-SHA256
  (`X-Recurrsive-Signature: sha256=<hex>` over the raw body); with another
  format it is refused, since no chat service reads it.

The webhook is sent the event `test` at once, and `last_delivery` says how that
went; one that does not answer yet is added all the same. A webhook is returned
with `address`, where it posts without what would let anyone post there, and
`sends`, what it is sent in a sentence; never with its secret. Both are kept
encrypted. `PATCH` changes what it is given and nothing else; another address
brings its format.

A `json` delivery is
`{ event, timestamp, project: { id, name, slug } | null, url, data }`: `url` is
the dashboard's page about it, or null when the server does not know where its
dashboard is, and `data` what the event says. Each carries `X-Recurrsive-Event`
and a delivery ID (`X-Recurrsive-Delivery`) that stays the same across retries.

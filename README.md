<img src="packages/brand/mark.svg" width="72" height="72" alt="">

# Recurrsive

**What to fix first in your code, and a check that the fix landed.** For
TypeScript, JavaScript, Python and Go teams, sharpest for teams shipping
features that call language models and teams that work with coding agents.
Apache-2.0, self-hosted, nothing held back for a paid plan. A product of DATA C.

[Website](https://recurrsive.com) · [A real result](https://recurrsive.com/example) · [Get started](https://recurrsive.com/docs/getting-started) · [Every rule](https://recurrsive.com/docs/rules)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/website/public/product/overview-wide-dark.webp">
  <img src="apps/website/public/product/overview-wide-light.webp" alt="The dashboard's overview of a project: whether it passes its gate, the one thing to do next with its code and why it comes first, and what waits for a decision.">
</picture>

Recurrsive reads a codebase, builds a knowledge graph of it, checks it against
56 evidence-based rules and turns what it finds into a short, ranked list of
opportunities. Each opportunity states its confidence and the basis for it, an
effort estimate with its formula, and an impact that is either quantified from
evidence or explicitly marked as not quantified. When you act on an opportunity
and re-analyze, Recurrsive verifies the outcome: fixed, partly fixed or
regressed.

Findings, ranking, scores, effort and impact are deterministic and never
depend on a language model. A model, if you configure one, reads them: it
checks each finding against its code, debates the readings where a wrong
verdict costs most against more of the repository (a rule, not the model,
decides how each debate ends), says what each opportunity's priority and
effort mean in your project, writes a fix plan, and briefs the whole
analysis (where to start, what looks like noise, what drives the health
index). It changes no number, and an answer with a figure that is not in the
evidence is rejected. What its verdicts are worth is measured on labeled
code (`evaluation/reasoning/`): it dismissed none of 37 real problems and
caught 14 of 26 false alarms. In that set every dismissal was right (14 of
14, one model, one run: a strong sign, not a guarantee), and a confirmation
means only that nothing it was shown contradicts the rule: it confirmed the
other 12 false alarms too.

## What it does, measured

| Repository | Files | Time | Findings → opportunities |
| --- | --- | --- | --- |
| chatbot-ui, a public project at a pinned commit | 320 (254 source) | 0.7 s | 138 findings → 20 opportunities |
| Recurrsive itself | 700 (353 source) | 2.8 s | 23 findings → 3 opportunities |
| A private product | 1,324 (421 source) | 5.9 s | 168 findings → 13 opportunities |
| A larger private product | 3,436 (1,688 source) | 10 s | 539 findings → 15 opportunities |

All four on 12 December 2026, one machine, rules only (no model, no lookup),
reading a year of git history where the checkout has it.

Run on one machine with `recurrsive analyze`. Re-running produces identical IDs,
so decisions carry over between runs and each run verifies the last one's
(on the server and with the CLI alike).

## What has been shown, and what has not

Shown, by something that ran:

- Fewer than half of the findings held up on code the rules had never seen.
  On four public projects chosen before any result (miniflux, mealie,
  uptime-kuma and documenso, at pinned commits, 2 January 2027) a separate AI
  reviewer (not a person, and not shown the rules' code) read a sample of 171
  findings against the code, up to three per rule and project: 62 were true,
  69 false and 40 debatable, so 62 of the 131 it could judge (3 of 12, 12 of
  25, 24 of 47 and 23 of 47 by project; weighted by how many locations each
  rule reported, 62%). Three weeks earlier, on three other projects and with
  fewer rules judged, it was 49 of 75. The rules that read how code is built
  (cycles, copies, complexity, hotspots, what is imported) gave 46 true and 4
  false; those that have to know what a place is for gave most of the rest.
  What was wrong is being corrected by its kind: 39 of the 69 false ones are
  no longer reported, and 7 of the true ones with them. On the first corpus
  (three public projects, one of them this repository) it was 39 of 66 when
  first reviewed; the rules were then corrected on those very findings, and
  of what they still flag there 39 of 41 are true. That figure says the
  corrections held, not what to expect on new code. For 31 of the 56 rules
  the precision a finding shows is its author's estimate brought to what reviewers judged of the rule's
  findings (a debatable one counts half as true and half as false); for the
  other 25 it is the author's estimate alone, and each finding says which. What it misses is not measured: of 10 known misses (8 in the first
  corpus, 2 that Recurrsive had in itself), 3 are still missed. (A miss counts as caught only when a rule
  about that problem reports it there; a finding of another rule at the same
  line does not.) The labels are kept as they were given, so the first
  figures do not move when a rule is corrected later
  (`node scripts/precision.mjs`, kept as `evaluation/precision/results.json`;
  `scripts/precision-sample.mjs` draws a sample, `precision-record.mjs`
  records its labels).
- The same commit gives the same findings, ranks and IDs, in the times above.
- The loop closes on its makers' code: opportunities accepted on this
  repository were fixed and then validated by the next analysis.

Not shown, and so not promised:

- That the first-ranked opportunity is the most valuable thing your team could
  do. The ranking is a stated formula over what the rules found; it knows the
  code and its history, not your roadmap, customers or incidents. It says
  where to look first.
- That acting on it improves delivery, defects or incidents. No team other
  than its makers has used it yet, so no such effect has been observed.
- That the effort hours are right. They are each rule author's estimate, not
  compared with the time fixes took.
- That "validated" means solved. It means the rule that found the problem no
  longer does, after the code it was found in changed or after it was
  accepted; whether the change is a good one is a review's to say.

## How it works

```
git ls-files ─► facts ─► knowledge graph ─► 11 analyzers / 56 rules ─► findings ─► opportunities ─► outcomes
               (AST)     (SQLite)                                      (ranked)      (verified on re-analysis)
```

1. **Facts.** Every git-tracked file is classified by role (source, test, fixture,
   generated, vendored, config, docs, script…). TypeScript, JavaScript and TSX
   are parsed with the TypeScript compiler, and Python and Go with tree-sitter. Extraction
   yields typed facts: symbols, imports, HTTP endpoints, outbound calls, LLM clients
   and calls, environment variables, secrets (redacted), dangerous sinks, data-loss
   evidence from typed object reconstructions, error handling, performance
   patterns, accessibility issues, packages, docs, CI,
   containers, migrations and OpenAPI specs.
2. **Graph.** The facts become entities and relationships with deterministic IDs,
   synced into a SQLite graph (upserts and prunes, transactional).
3. **Rules.** Each rule declares its precision and the basis for it. Findings carry
   locations and evidence, and per-project decisions calibrate confidence
   (Beta-binomial: rejections as false positives lower it; accepting or fixing raises it).
4. **Opportunities.** One per rule, ranked by the risk a fix removes per hour
   of work (Weighted Shortest Job First):
   `Σ weight(severity of each location) × confidence ÷ max(1, effort hours)`.
5. **Outcomes.** Decisions (accepted, in progress, implemented, rejected) persist.
   The next analysis marks each opportunity validated, progress, grown,
   regressed, or resolved without being tracked, and says when a count moved
   with no change to the code to show for it.

## What it checks

| Analyzer | Rules | Examples |
| --- | --- | --- |
| AI systems | 7 | LLM calls without timeout or output cap, unvalidated JSON output, retired models, no observability |
| Security | 12 | request data followed across functions and files into SQL, a command, evaluated code or the address a server connects to (SSRF), or within a file into a query that bypasses row-level security (IDOR), credentials committed in code, configuration or a connection string, HTML built from input, TLS verification off, unpinned CI actions and base images, root containers |
| Reliability | 6 | files that keep needing fixes and fixes that other copies of the code did not get, from git history; outbound HTTP without timeout, swallowed errors, waits and retries that give up without saying so, Next.js pages that call a browser function on the server |
| Performance | 2 | independent awaits in loops, blocking work (synchronous I/O, queries and requests that are not awaited, compilers, key derivation) that a route or request hook reaches, in Node.js and in Python's async handlers, with the calls that lead there |
| Architecture | 8 | hotspots (complex code that changes often), files that always change together and code only one person changes, from git history; import cycles, complex functions, the same function written in several files, oversized modules, exported code nothing uses |
| Dependencies | 5 | undeclared imports, unused runtime deps, version drift, missing lockfile; installed versions with known vulnerabilities (when the analysis asks for the lookup) |
| Documentation | 4 | README, security policy, undocumented env vars, settings written down that nothing reads |
| Delivery | 3 | no CI, no tests, CI that skips tests |
| Data | 3 | destructive migrations; object copies that omit fields from their source; data that a failed read would erase |
| Accessibility | 3 | images without alt, mouse-only click handlers, links without href |
| API contracts | 3 | write endpoints without validation, duplicate routes, OpenAPI drift |

The full catalog, with each rule's precision, basis, rationale and fix, is served
at `GET /api/v1/rules`. Rules can be disabled per deployment.

**Languages:** TypeScript, JavaScript, Python and Go are read, and the script of
Vue, Svelte and Astro components, at its lines in the component's file. A
component's markup and styles are not: the rules that read markup say of each
component that they did not judge it. Each rule says which languages it reads.
Go is the newest, and 14 of the 39 rules that read code check it: request
data written into SQL, given to a shell or choosing the address the server
connects to, HTTP requests that may wait without end, dropped errors,
certificates that are not checked, complex functions, copied functions,
hotspots, files that change together, code only one person changes,
undocumented variables, duplicate routes and drift from an OpenAPI
description. Those that read calls to language models do not read Go yet, and an analysis of a Go project names
what is no part of it. Source in another programming language
(Java, C#, Rust and the others GitHub knows by a file's extension) is
recognized and not read: an analysis says
how many source files the rules that read code did not read, those rules say
nothing is absent where an unread file could hold it, and a project none of
whose source was read cannot pass the gate. A project in a language nobody
has listed yet cannot either: its files are named by their extension. What does not depend on the
language is read everywhere: credentials written in a file, manifests and
lockfiles, CI, containers, migrations, documents and the git history.

**Routes:** read where they are registered with Express, Fastify, Hono, Koa,
Next.js, NestJS, Flask, FastAPI, Django, Nuxt, Astro, Remix, React Router, SvelteKit,
SolidStart, Starlette, aiohttp, Tornado, Falcon, net/http, Gin, Echo, chi,
Fiber, gorilla/mux and HttpRouter.
In Python they are read however a project writes them: by a decorator, by a
call, in a list, or as the methods of a class (Flask-RESTful, Flask-RESTX,
Flask-Smorest and Flask-AppBuilder among them).
In Go a router is followed through its groups and mounts, and through the
functions and types it is handed to or kept in, across packages; a path the
code puts together itself is known from the part that is written.
Django's are followed from the URL configuration through every `include()`
to the view another module defines, with the routes the REST framework's
routers make of a viewset; a list of patterns a function builds when it is
called is not read. Where a framework names a route by its file's place, the
place is read as the framework reads it: Next.js's route handlers and API
routes, Nuxt's server routes, Astro's endpoints, the loaders and actions of
Remix and React Router, the routes React Router's `app/routes.ts` lists,
SvelteKit's endpoints, page loads and form actions, and SolidStart's API
routes.
What a page does with a form it posts to itself is not read (an Astro
page's script, a Next.js server action). A project
that answers requests with Pyramid is told that the rules about
routes did not run on it; where some routes were read and others are
registered with it, what the rules found is said to be part.

## Use it

### CLI

```bash
curl -fsSL https://recurrsive.com/install.sh | sh     # Linux and macOS
irm https://recurrsive.com/install.ps1 | iex          # Windows, in PowerShell
```

One line, for you alone, with everything it needs: nothing is built, no package
registry is asked, and where there is no Node.js 22.12 or later it brings one of
its own. The same line brings it up to date, and with `| sh -s -- --remove` at
its end the first takes it away. Your own server gives the same lines with its
address in them, and hands out the version it runs. CI installs it this way on
Linux (Alpine too), macOS and Windows, on x64 and ARM, for every change
(`scripts/installed.mjs`). From a checkout it is `pnpm install && pnpm build`, then
`node apps/cli/dist/bin.js` where this says `recurrsive`.

```bash
recurrsive open                             # this repository in the dashboard, on your computer: no account, nothing to host
recurrsive analyze /path/to/repo            # writes .recurrsive/ in the repo
recurrsive analyze . --format sarif --gate   # for CI and code scanning: exit code 2 when the gate fails
recurrsive gate                             # the verdict for the latest analysis, with the decisions recorded since
recurrsive change                           # what the working tree's change does against its base: exit code 2 when it does not pass
recurrsive opportunities                    # review and decide
recurrsive model                            # choose a language model, if you like: your key, or one that runs here
recurrsive analyze . --explain              # then have it read them
recurrsive analyze . --vulnerabilities      # also ask osv.dev about what the lockfiles install
```

With Docker and neither Node nor pnpm, build the CLI as an image from the
checkout and give it any repository. It runs as you, so what it writes to
`.recurrsive/` is yours:

```bash
docker build --file docker/Dockerfile.package --tag recurrsive .
docker run --rm --user "$(id -u):$(id -g)" --volume "/path/to/repo:/repo" recurrsive analyze
```

`--vulnerabilities` asks an advisory database ([osv.dev](https://osv.dev))
which of the package versions your lockfiles install have known
vulnerabilities, and reports each at the line that sets its version, with how
the project reaches the package: the product imports it, it is declared and not
imported, or which of your own dependencies it is installed for, and by way of
what. A flaw in a package the product does not import is reported one step less
severe than its advisory, and as medium at most when development alone installs
it. The version it names as the fix is the first one outside what
every advisory of that package says is affected, and the database is asked
about that version too, so it is not one with a known vulnerability of its
own; where no such version exists the finding says so. What to do is said once
for many of them: the one command that takes every fix that what needs the
packages allows already (`npm update a b c`, and the same for pnpm, yarn, bun,
uv, Poetry, PDM and Go), then the dependencies to upgrade because they keep
the others back. The lookup sends the names and versions in the lockfiles and
nothing else, never a name under a scope your `.npmrc` keeps on a registry of
its own, nor a Go module your builds take as private (`GOPRIVATE`); it is off unless you ask, for one run with the flag or for every run
with `vulnerabilities: { lookup: true }` in `.recurrsive/config.json`. Read:
`package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock`,
`bun.lock`, `poetry.lock`, `uv.lock`, `pdm.lock`, `Pipfile.lock`, pinned
`requirements*.txt` and `go.mod` (not Go's standard library). A lookup that does not complete is said, and the gate
does not pass on it. What it does not do: it does not trace which of a
package's functions the code calls (a finding says the package is reached,
not that the flaw is; of a Go module it says whether the part at fault is
imported), and it does not check what else changes in the version it names.

`--explain` is the model's reading, the same step the server and MCP run: an
explanation of each open opportunity with a verdict on the locations it read,
a debate on those verdicts, and a brief of the analysis. It is kept in
`.recurrsive/` with the results (`opportunities <id>` and the report
show it) and asked again only for what changed; an analysis without the flag
asks no model, and drops what was written about code that has changed since.

`recurrsive next` says what to do now and why: the one thing to do next with
its code and the commands that decide it, then everything else that asks for a
decision, a fix or an analysis, each once, and what the latest analysis found
fixed. A project's Overview and MCP (`what_next`, or `what_next_here` for the
directory an agent works in) give the same answer.

`recurrsive opportunities --prompt <id>` prints the prompt that hands one to a
coding agent: the places, how to fix them and how to check the fix. An
opportunity's page opens Claude Code or Cursor with it, or copies it for any
other; nothing is sent until you send it there.

`recurrsive fix <id>` has the model you configured write the fix of a case, and
the rules prove it on a copy of the commit: the finding is gone, no rule finds
anything new, every file still parses and every import still leads to a file.
The model is shown how the rest of the project does the same thing, and can ask
to see more, so that the fix is your project's own. It prints the change and
what is left to you; `--apply` makes it in your working tree, when it was proven. An
opportunity's page has the same as *Write a fix*, and there a proven one can be
opened as a pull request on GitHub or GitLab, once an admin turns that on. Nothing of your
project is run by it, so its tests are yours to run.

`recurrsive rules` lists what an analysis asks of code, and `recurrsive rules
<id>` (or `rules sql injection`, `rules CWE-89`) shows one in full, with an
example in each language it reads: what it finds, and the same code done as it
advises. The rule itself is run on both before the example is shown anywhere.

`recurrsive opportunities <id>` shows what is wrong case by case, with
the code of each place and the lines it points at marked. Where a rule followed
calls to it, the steps from the request that starts them come first, each with
its line. An analysis keeps a few lines around each of these for that, credentials redacted, in
`.recurrsive/code.json`; `"output": { "code": false }` in
`.recurrsive/config.json` keeps none.

Outputs are `findings.json`, `opportunities.json`, `code.json`, `analysis.json`, `graph.db` and
the report of the analysis in Markdown, HTML, JSON or SARIF 2.1.0 (validated against the OASIS
schema). `recurrsive report --format html > report.html` prints it again in any format: the same report
the server and MCP give, with the health index, what the analysis checked and every open opportunity
in rank order. Commands that need the server (`projects`, `webhooks`, `audit`, …) use
`recurrsive login <address of your dashboard>`, which opens it in your browser, or `RECURRSIVE_API_URL` and
`RECURRSIVE_API_KEY` in a pipeline.

### The gate

One answer to "may this be said to pass?", the same from the CLI's exit code,
the API (`GET /api/v1/gate`), MCP (`check_gate`, `check_gate_here`) and each
project's Overview.
It reads the **open** opportunities and asks two things of each. What the code
**added** to it since it was first found fails the gate at `high` or above; the
opportunity as it stands, whenever it came, fails it at `critical` and warns at
`medium`. So a codebase that was there before anybody looked is not failed for
all it holds: its first analysis says what is critical, holds the rest where it
is, and from then on the project is held to adding no more of it. What was
added is known where one analysis follows another: on a server, and in a
directory `recurrsive analyze` has written to before. A fresh checkout (a CI
job) has no analysis before it: there `recurrsive change` judges what a pull
request adds, and `--fail-on high` holds the repository to all it holds.
An analysis in which an analyzer failed cannot pass. A rule whose
required evidence is unavailable is not treated as clean: it is left unassessed
and named in the gate's notes. So only two things clear an open opportunity:
a fix the next analysis checks (fix it and analyze again: nothing has to be
accepted first), or a recorded decision with its reason. A decision lives
where it was made: on a server it is everyone's; a suppression written in
the repository (a `recurrsive-ignore` comment or a line of
`.recurrsiveignore`) reaches every checkout, CI's included; one recorded
with `recurrsive opportunities --reject <id> --reason …` stays in the
checkout it was made in. Each takes several ids at once, and `--undo <id...>`
takes the latest decision back. A repository states its own thresholds in
its configuration, committed with the code; the most specific statement wins
(a rule's, then its category's, then the project's), and a key the schema
does not know is an error, never ignored:

```json
{
  "gate": {
    "fail_on": "critical",
    "fail_on_added": "high",
    "warn_on": "medium",
    "categories": { "security": { "fail_on": "medium" } },
    "rules": { "docs.missing-readme": { "fail_on": "none", "warn_on": "none" } }
  }
}
```

That is `.recurrsive/config.json` (or `.yaml`), with the defaults said out. A
`fail_on` stated alone is the one threshold for everything, added or not:
`"fail_on": "high"` holds a project to all it holds, and `--fail-on <severity>`
does that for one run.

### GitHub Action

This repository is a GitHub Action: it builds the CLI, analyzes the checkout
and writes `recurrsive.sarif` (CI runs it on this repository).

```yaml
- uses: actions/checkout@v4
- uses: DATA-C-OU/Recurrsive@<commit or tag>
  with:
    gate: true                   # optional: fail the job when the gate fails
                                 # vulnerabilities: true also asks osv.dev about what the lockfiles install
```

On a pull request it judges what the change does, against what it stands on,
and says each finding beside its line in the files of the pull request: no
upload, no token and no paid plan, from the usual checkout of one commit. On
anything else it judges the repository. Where you have code scanning, upload
`recurrsive.sarif` to it with `github/codeql-action/upload-sarif`.

The rules that read history (hotspots, change coupling, files that keep needing
fixes, code only one person changes) have something to read in the repository's
report when the checkout has it: `fetch-depth: 0` with `filter: 'blob:none'`.

### Any pipeline

`recurrsive change`, after the line that installs it. In GitHub Actions, GitLab
CI/CD, Azure Pipelines and Bitbucket Pipelines it finds the other side of the
change by itself, and in the first three hands its findings over in the form each
documents ([Pull requests](https://recurrsive.com/docs/pull-requests) has a file
for each). Anywhere else, `--base` says what to compare with.

### What a change does

`recurrsive change` (MCP: `check_change_here`) judges a change
before it lands. The base (by default, in a pipeline what the change it checks
stands on, else where HEAD leaves the default branch)
and the working tree are analyzed by the same rules, and the change is said as
the findings it introduces, fixes and suppresses, each introduced one judged
by the gate: exit code 2 when the change introduces a finding the gate fails
on, so a team with older findings can gate pull requests on what each one
adds. Findings are matched by rule and key, not line, so code that moved is
not new. What a change introduces is a new finding, more places of one, or a
place made more severe (a new route that hands request data to a command that
was already there): one measure says all three, how many places a finding has
at each severity or above. A suppression written in the change is a decision, not a fix; a
finding that leaves files its rule could not judge (a module in a package
where nothing is known to start) is said apart and counted neither way; the
rules that read the git history are not judged on a change. The base's
analysis is kept in `.recurrsive/commits/` by commit and rules, so asking
again after an edit, as a coding agent does between two edits, analyzes only
the working tree.

### Server and dashboard

A Fastify API (REST and WebSocket) with a Next.js dashboard. It analyses local
paths or git URLs, keeps decisions and outcomes, and tells a channel in Slack,
Microsoft Teams, Google Chat or Discord what needs somebody, or a system of
yours everything that happens. With a language model of yours, chosen in the settings, people ask in
their own words: it looks things up with the rights of whoever asks, links to
what it read, and proposes changes that happen only when they are pressed. A
project is worked where its team already works, in GitHub, GitLab, Bitbucket, Azure DevOps, Jira or Linear: an accepted
opportunity opens an issue, the analysis that verifies the fix closes it with
the evidence, a regression reopens it, and a rejection closes it as not
planned; and a fix the rules proved is opened as a pull request by whoever
presses for it. An admin turns each on for a project. Access is deny-by-default with roles (admin, analyst, viewer),
sessions you can revoke, API keys, SAML SSO and an audit log. The OpenAPI
description at `/api/v1/openapi.json` is generated from the registered routes
and the code that answers them, down to each field of an answer.

```bash
git clone https://github.com/DATA-C-OU/Recurrsive.git && cd Recurrsive
# Every setting, and four secrets of your own. Made once: what is stored cannot be read with others
test -f .env || (umask 077; {
  cat .env.example
  for name in POSTGRES_PASSWORD JWT_SECRET SECRETS_ENCRYPTION_KEY SETUP_TOKEN; do echo "$name=$(openssl rand -hex 32)"; done
} > .env)
docker compose up --build -d --wait
grep ^SETUP_TOKEN= .env    # open http://localhost:3100 and make the first admin with it
```

The server refuses to start with weak secrets, and the first admin can only be
created with the operator's `SETUP_TOKEN`. `.env` holds every setting. See
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

### MCP server

A Recurrsive server speaks the Model Context Protocol itself. An agent is given
the dashboard's address with `/mcp` after it, and nothing else: it opens the
dashboard, and you say what it may do.

```bash
claude mcp add --transport http recurrsive https://recurrsive.example.com/mcp
```

It acts as you, up to what you let it do and never above your role; your agents
are listed under *Agents*, each with a button that ends it. Where nobody can sign
in, an API key works too (`--header "X-API-Key: <api key>"`).

`apps/mcp` is a program beside the agent, over stdio, for the directories of your
machine: it runs the engine there, and says after an edit what the edit fixed and
introduced. Where you ran `recurrsive login`, it has the server's tools too. See
[apps/mcp/README.md](apps/mcp/README.md).

## Repository

| Path | What |
| --- | --- |
| `packages/core` | Types and schemas (entities, facts, findings, opportunities), IDs, calibration |
| `packages/engine` | The pipeline: inventory, extraction (TS compiler, tree-sitter), graph build, `analyzeProject()` |
| `packages/analyzers` | The rule framework and the 56 rules |
| `packages/opportunities` | Opportunity building, ranking, outcome reconciliation, SARIF |
| `packages/graph` | SQLite knowledge graph: what each entity is connected to, what depends on it, search |
| `packages/reasoning` | Optional LLM explanations, debates on their verdicts and the brief, with a grounding guard |
| `packages/presentation` | Markdown, HTML and JSON reports |
| `packages/client` | How a program on a person's computer asks a server: where, as whom, about which project |
| `packages/tools` | What can be asked of a server, as tools an agent calls |
| `apps/server` | API server |
| `apps/dashboard` | Web dashboard |
| `apps/cli` | Command-line interface |
| `apps/mcp` | MCP server for the directories of a machine |
| `apps/website` | Public website and docs |

## Status

What is verified and what is not, with evidence:
[docs/ROADMAP.md](docs/ROADMAP.md). The assessment that started the rebuild:
[docs/ASSESSMENT-2026-11-27.md](docs/ASSESSMENT-2026-11-27.md).

Development setup: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## License

Apache-2.0, all of it: the engine, the rules, the CLI, the GitHub Action, the
MCP server, the API server and the dashboard, SAML SSO and the audit trail
included. No feature is held back for a paid plan, and there is no paid plan
today; what would be paid later is hosting and support, never features
([docs/STRATEGY.md](docs/STRATEGY.md)).

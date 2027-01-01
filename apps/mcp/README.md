# Recurrsive MCP Server

A [Model Context Protocol](https://modelcontextprotocol.io) server, over stdio, that gives an AI assistant
(Claude Code, Claude Desktop, IDE assistants) Recurrsive's analysis: 41 tools, 11 resources and 3 prompts.

It works in two ways, and each tool says which one it uses:

- **Local** (a name that ends in `_here`): runs the analysis engine (the same `analyzeProject()` as the CLI and
  the server) in the MCP process, on the repository your agent works in or a directory you name. Nothing
  leaves your machine unless you ask for it: the open opportunities (their evidence and the code at their first six
  locations, at most 60 lines each) go to an LLM for explanations (`include_reasoning`, `explain_entity_here`
  with the language model you chose), your deployment's metrics are read once with `metrics_url`, and `analyze_here`
  sends the names and versions in your lockfiles to osv.dev with `lookup_vulnerabilities` or where the project's
  own configuration asks for it.
- **Server-backed** (the same name without `_here`): these read or change a Recurrsive
  server's data through its API: projects, the timeline of recorded analyses, search, reports, analyses,
  webhooks and the audit log. They act as whoever `recurrsive login` signed in on this computer,
  or with an API key.

An agent that needs only the second kind needs no program and no key: a Recurrsive server speaks the protocol
itself, at `/mcp` of the dashboard's address (`claude mcp add --transport http recurrsive
https://recurrsive.example.com/mcp`), with the same server-backed tools, resources and prompts. The agent opens the
dashboard, and its person says what it may do.

## Setup

The command line has it in it: [install that](../cli/README.md#install-it), and give
your agent `recurrsive mcp`. Claude Code, local tools only:

```bash
claude mcp add recurrsive -- recurrsive mcp
```

From a checkout, after `pnpm install && pnpm build`, it is a program of its own:

```bash
claude mcp add recurrsive -- node /path/to/Recurrsive/apps/mcp/dist/bin.js
```

The same as an image, without Node or pnpm. The assistant works on the repository
you mount, as `/repo`:

```bash
docker build --file docker/Dockerfile.package --build-arg PACKAGE=mcp --tag recurrsive-mcp .
claude mcp add recurrsive -- docker run --rm -i --user "$(id -u):$(id -g)" --volume "$PWD:/repo" recurrsive-mcp
```

Other clients take the same command in their configuration:

```json
{
  "mcpServers": {
    "recurrsive": { "command": "recurrsive", "args": ["mcp"] }
  }
}
```

A program opened from a dock or a menu may not know your terminal's PATH: where it
does not find `recurrsive`, give it what `command -v recurrsive` prints.

### With a Recurrsive server

Sign in once on the computer (`recurrsive login <address of your dashboard>`): the
command line and this program share it, with nothing to add to the configuration.
The tools of the server act as you, about the project of the repository the
program runs in when a call names none. They read and decide. Those that
administer a server (webhooks, the audit trail) are left out unless the program
is given a key of its own, in its environment:

```bash
claude mcp add recurrsive \
  -e RECURRSIVE_API_URL=https://recurrsive.example.com \
  -e RECURRSIVE_API_KEY=<api key> \
  -- node /path/to/Recurrsive/apps/mcp/dist/bin.js
```

### Environment

| Variable | Used by | Meaning |
| --- | --- | --- |
| `RECURRSIVE_API_URL` | server-backed tools | The server's address (default: the one signed in to on this computer, else `http://localhost:3000`) |
| `RECURRSIVE_API_KEY` | server-backed tools | An API key, sent as `X-API-Key`, in place of the sign-in. Each person creates their own in the dashboard under Your account (the menu at the top right) → API keys. A key acts as its owner: never above the owner's current role, and not at all once the owner is disabled. |
| `RECURRSIVE_API_TOKEN` | server-backed tools | A session token, sent as `Authorization: Bearer`, used when no API key is set. Session tokens expire. |
| `RECURRSIVE_PROJECT` | server-backed tools | The project, by id or slug, a tool is about when it is not told one with `project`. Left out: the one of the repository the program runs in (by its remotes, or by the commit the project was last analyzed at), or the server's only one; `list_projects` lists them. |
| `RECURRSIVE_LLM_API_KEY` | `analyze_here` with `include_reasoning`, `explain_entity_here` | Key for the language model that writes explanations, in place of the one chosen with `recurrsive model` (`RECURRSIVE_LLM_PROVIDER`, `RECURRSIVE_LLM_MODEL` and `RECURRSIVE_LLM_BASE_URL` optional). With neither, `explain_entity_here` returns the graph context only. |

Requests to the server identify themselves as `recurrsive-mcp/<version>`, which the server's audit log
records.

### When a server-backed tool fails

The tool returns an error that says what to do (a resource read fails with the same message):

| Situation | Message |
| --- | --- |
| Server not reachable | The server at `<url>` could not be reached: start it, or say where it is |
| HTTP 401 | Nobody is signed in on this computer, the sign-in is over (`recurrsive login`), or the server rejected the key in the named variable |
| HTTP 403 | Permission denied, with the server's reason (e.g. "This action requires the admin role") |
| HTTP 404 `NO_ANALYSIS` | The server has no analysis yet: analyze a project on the server first (dashboard: Analyze) |
| Other errors | The HTTP status and the server's message |

## Tools

Every tool takes the arguments its schema declares and no others: a call that carries one it does not take is
refused with the argument's name, never answered as if it had been applied. A filter takes one of the values
its schema lists; any other value is refused with the list.

Local. They work on the repository the program is started in, which is where an agent works; the first question analyzes it,
and the answer says so. `analyze_here` does it again once the code has changed, or for another directory:

| Tool | What it does |
| --- | --- |
| `analyze_here` | Analyze a directory of this machine; optionally add LLM explanations to every open opportunity and a brief of the analysis (where to start, likely noise, what drives the health index) |
| `list_opportunities_here` | Ranked opportunities, filtered by category, severity or status |
| `get_opportunity_here` | One opportunity: what is wrong case by case with the code at each place, impact, effort, risk, validation and rollback plan |
| `list_findings_here` | Findings, asked by severity, category, health dimension, analyzer, rule, or where: `path` takes a file or a directory, so an agent learns what was found there before changing it |
| `list_entities_here` | The parts of the code: with a `query`, those whose name, path or description contains a term of it, the closest first (a file's own path finds that file first); without one, what the most depends on first. Of one `type` when asked, each with how many connections of each kind it has |
| `map_system_here` | How the project is made: its parts (packages, or the folders of a single one), what each imports of the others, and the circles among them with the files that close them; of the project or of any folder |
| `get_entity_here` | One entity (by its path, name or id, as every tool below takes one) and what it is connected to: its own relationships a kind at a time ("Imported by"), a page of each |
| `trace_entity_here` | What depends on an entity, directly and through others (what a change of it could affect), or with `direction` "out" what it depends on; with `to`, the shortest chain between two |
| `explain_entity_here` | LLM explanation grounded in the entity's graph context |
| `get_health_here` | Health score and per-dimension maturity of the local run |
| `what_next_here` | What to do now, and why: the one thing to do next, then every opportunity that asks for a decision, a fix or an analysis, each once, and what the latest analysis found fixed |
| `check_gate_here` | Whether the project passes its gate as it stands: the verdict `recurrsive analyze --gate` exits with, what fails it and what warns, and the rules in force (the project's own, `gate` in its `.recurrsive/config.json`, or the defaults) |
| `check_change_here` | What the working tree's change does against its base, before it lands: the findings it introduces (each judged by the gate), fixes and suppresses, with a pass or fail verdict, as `recurrsive change` says it. For an agent between two edits; the base's analysis is kept for the session |

Server-backed (role needed on the server):

| Tool | What it does | Role |
| --- | --- | --- |
| `list_projects` | The projects, first the one that needs someone most: where each stands (whether it passes its gate, what it asks, what to do next), its repository, language, frameworks, latest health score and last analysis | viewer |
| `get_project` | One project by ID or slug | viewer |
| `compare_projects` | Projects ranked by latest health score, with the average of the analyzed ones | viewer |
| `get_brief` | The brief of the project's latest analysis: where to start, likely noise, what drives the health index (null when it has none) | viewer |
| `list_opportunities` | The project's opportunities on the server in rank order, with their decisions, filtered by status, category or severity | viewer |
| `get_opportunity` | One of them: what is wrong case by case with the code at each place, rank and priority, the decision recorded and its reason, and the issue it is tracked in | viewer |
| `write_fix` | Have the server's model write a fix of one case of an opportunity, and the rules prove it on a copy of the project. The case then has the change, as `git apply` takes it, with whether it was proven and why not. Nothing changes in the repository | analyst |
| `decide_opportunities` | Record a decision on one or several as the key's owner (kept in the audit trail): `accepted` takes them on (the next analysis verifies the fix; a tracked project opens an issue for each), `in_progress`, `implemented`, `rejected` (saying whether the finding is wrong here), `archived`, `proposed`. Never `validated`: an analysis sets it | analyst |
| `undo_decisions` | Take back the latest decision on one or several: each is again as it was before it, and an issue the decision opened is closed. Only a decision made since the latest analysis | analyst |
| `what_next` | What to do now in the project, and why, with the decisions recorded on the server: what its Overview shows | viewer |
| `check_gate` | Whether the project passes its gate as it stands, with the decisions recorded on the server: the verdict, what fails it and what warns, and the rules in force at its latest analysis | viewer |
| `list_findings` | What the latest analysis found, by severity, category, health dimension, rule or where (`path`), each with what it says and its places | viewer |
| `get_health` | The health index and its formula, each dimension's score with what takes points off it, and what the analysis checked | viewer |
| `list_rules` | What the analyses ask of code, by category and language, and what each rule found; with `rule`, that one in full: how sure it is and from what, why it matters, how it is fixed, and an example in each language it reads | viewer |
| `get_production` | What was last read from the project's production metrics: the alerts, which fire, and the AI spend measured | viewer |
| `map_system` | How the project is made: its parts, what each imports of the others, the circles among them, and how many open opportunities each holds | viewer |
| `get_entity` | One file, function, endpoint, package or model of the project, and what it is connected to, a kind at a time | viewer |
| `trace_entity` | What depends on an entity (what a change of it could affect), or what it depends on, directly and through others; with `to`, the shortest chain to another | viewer |
| `get_timeline` | One snapshot per completed analysis on record (health, findings, open opportunities, dimension scores, outcomes), the months one by one (where each ended, what was verified, how long fixes took) and the newest events | viewer |
| `compare_analyses` | Net change between two recorded runs and the outcomes recorded in between | viewer |
| `search` | Search the latest analysis: opportunities, findings, files, functions and other entities, by name, text, file or id, each with its place and how it stands | viewer |
| `get_report` | The server's report as Markdown, JSON or SARIF 2.1.0 | viewer |
| `start_analysis` | Analyze the project again, at the repository and branch it has (after a fix was pushed): it starts, or waits its turn. Or `repository`: a git URL or a directory of the server that is no project yet, and becomes one | analyst |
| `get_analysis_status` | How far the project's analysis is: waiting its turn, its phase and progress, or how it ended | viewer |
| `list_webhooks` | Where the server posts what happens: what each webhook is sent, its state, and how its deliveries went (neither a secret nor an address that would let anyone post is returned) | admin |
| `add_webhook` | Post what happens to a channel (Slack, Microsoft Teams, Google Chat, Discord) or to a system, as JSON (optionally HMAC-signed): its address is enough | admin |
| `manage_webhook` | Send a test event to, enable, disable or delete a webhook | admin |
| `list_audit_events` | The audit log, newest first, filtered by action, method, status class or user | admin |

Every tool about a project takes `project`, its slug or id. Left out, it is the one `RECURRSIVE_PROJECT` names, or
the server's only one; a server with several refuses, naming them: which project an assistant reads never changes
because another was analyzed. The definitions are `@recurrsive/tools`.

## Resources

| URI | Source | Content |
| --- | --- | --- |
| `recurrsive://health/latest` | local | The health part of the report: index, level and formula, each dimension ("not measured" where none of its rules ran), what the analysis checked, findings |
| `recurrsive://opportunities/top` | local | The open opportunities in rank order, the first 10 in detail; closed ones counted apart |
| `recurrsive://report/latest` | local | The whole report of the latest analysis (health, gate, findings, opportunities), as `recurrsive report` and the server give it |
| `recurrsive://graph/summary` | local | Entity and relationship counts by type |
| `recurrsive://gate/verdict` | local | The gate part of the report: whether the project passes its gate as it stands, the rules in force, and the open opportunities that fail it or warn |
| `recurrsive://projects/list` | server | Projects with their latest health |
| `recurrsive://projects/comparison` | server | Projects ranked by health |
| `recurrsive://projects/{project}/summary` | server | How a project stands: runs, health score and dimensions, outcomes, per-run trend. A client lists it for every project, by name |
| `recurrsive://projects/{project}/timeline` | server | What happened to a project: its recorded runs and the newest events, listed the same way |
| `recurrsive://webhooks/status` | server | Webhooks and the events the server sends (needs an admin's key) |
| `recurrsive://platform/status` | server | How the server itself runs: version and commit, uptime, store, memory and load |

## Prompts

What a person starts by name, as a command in most clients. Each is a job with an end, needs no argument, and names
only tools that exist (a test checks both):

- `fix`: works what comes first, or the opportunity named, to a fix that can be verified. It reads the opportunity,
  changes the code, asks `check_change_here` after every edit until its findings are fixed and nothing the gate fails on is
  introduced, and runs the tests. A suppression, or a finding its rule can no longer see, is never counted as a fix.
  Where the team keeps the project on a server, it records there that the opportunity is taken on, so that the next
  analysis verifies it.
- `brief`: where the project stands, in a few sentences: its gate, what changed, the one thing to do next.
- `review_change`: reviews what you changed before you push it, and changes nothing.

## One health index

The local tools (`analyze_here`, `get_health_here`, `recurrsive://health/latest`,
`recurrsive://report/latest`) and the server compute the health index with the same formula, from the
run's findings (`healthIndex` in the engine): the same repository gives the same number in both.

## Tests

`pnpm --filter @recurrsive/mcp test`. The server-backed tools and resources are tested against the real
Recurrsive server started in the test process (no mocks): it analyses a copy of the engine's sample app
twice through its API, verifying a fix in between, and the MCP server, driven by a real MCP client,
authenticates with an API key created through the API (`src/__tests__/server-backed.test.ts`). The local
tools run the real engine on the same sample app (`local-tools.test.ts`), and the built binary is started
over stdio (`server.test.ts`).

## Scripts

| Script | Description |
| --- | --- |
| `build` | Compile TypeScript with `tsc` |
| `dev` | Watch-mode compilation |
| `start` | Start the MCP server (`dist/bin.js`) on stdio |
| `test` | Run the tests with Vitest |
| `clean` | Remove `dist/` |
| `typecheck` | Type-check without emitting |
| `lint` | Lint with ESLint |

## License

[Apache-2.0](../../LICENSE)

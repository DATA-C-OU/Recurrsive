# Recurrsive CLI

The `recurrsive` executable: analyze a project locally, inspect the results, and
work with a Recurrsive server.

## Install it

```bash
curl -fsSL https://recurrsive.com/install.sh | sh     # Linux and macOS
irm https://recurrsive.com/install.ps1 | iex          # Windows, in PowerShell
```

It installs for you alone, with everything it needs; the same line brings it up
to date, and [the installer](../server/install/install.sh) says at its top what
it writes. A server of your own hands out the version it runs, at the same two
paths of its dashboard's address.

## As an image

From a checkout, without Node or pnpm. The repository to work on is mounted at
`/repo`, and the container runs as its owner:

```bash
docker build --file docker/Dockerfile.package --tag recurrsive .
docker run --rm --user "$(id -u):$(id -g)" --volume "$PWD:/repo" recurrsive analyze
docker run --rm --user "$(id -u):$(id -g)" --volume "$PWD:/repo" recurrsive gate
```

Give a command its environment with `--env` (`--env RECURRSIVE_LLM_API_KEY` for
`--explain`). What a command keeps outside the repository (the facts of files
that did not change, the session `login` saves, the language model `model` chose) is under `/home/recurrsive` and
goes with the container; mount a volume there to keep it.

A project without a `package.json` is named after its directory, which in the
container is `repo`: `config set project.name <name>` gives it its own, kept in
`.recurrsive/config.json`.

## Local commands (no server needed)

`recurrsive analyze [path]` runs the deterministic pipeline (`@recurrsive/engine`:
facts → knowledge graph → rule analyzers → ranked opportunities) and writes to
`.recurrsive/`: `findings.json`, `opportunities.json`, `code.json` (the lines of
code they point at, credentials redacted), `analysis.json`,
`history.jsonl` (one line per run), `graph.db` and `reports/`.

These commands read those files:

| Command | What it shows |
|---------|---------------|
| `next` | What to do now, and why: the one thing to do next with its code and the commands that decide it, then every opportunity that asks for a decision, a fix or an analysis, each in one section, and what the latest analysis found fixed; `--all`, `--json` |
| `findings` | What the rules found in the latest run, the most severe first, each rule's findings under its name once with their places and the opportunity they belong to. Asked by `--severity`, `--category`, `--dimension`, `--analyzer`, `--rule <id>` (what an opportunity is made of) or `--path <text>` (what was found in a file or a directory: a text a place's path contains); `--limit`, `--json` |
| `health` | Latest run: findings by severity and category, coverage, top open items, and the health index (0–100) with its formula stated |
| `opportunities` | List, `opportunities <id>` (what is wrong case by case with the code of each place, how to fix it, how to decide it, then what it rests on: the formula of its rank, effort, confidence and its basis, impact quantified or what is missing, and how a fix is verified), `--prompt <id>` (the prompt that hands it to a coding agent, and nothing else), `--accept/--reject/--reopen <id...>` (one or several, recorded in this checkout), `--undo <id...>` (each is again as it was before the latest decision), `--json` |
| `timeline` | Finding counts per run from `history.jsonl`; `--compare 1,3` shows per-rule changes |
| `report` | The report of the latest analysis in Markdown, HTML, JSON or SARIF, to standard output or `--output <file>`: the same report as the file `analyze` writes, the server's and MCP's |
| `gate` | Whether the project passes its gate as it stands: the open opportunities of the latest analysis, with the decisions recorded since, judged by the project's rules (`gate` in its config) or the defaults (fail on what the code added since it was first found at high, and on anything critical; warn on medium). Exit code 0 when it passes, 2 when it fails; `--json`; `--fail-on <severity>` |
| `graph`, `search` | The SQLite knowledge graph (`graph.db`); `graph --neighbors src/auth.ts` (a path, a name or an ID) says what an entity is connected to, a kind at a time ("Imported by", "Contains"), and with `--depth <n>` what is within that many steps of it. `graph --export <file>` writes the whole graph to one file: JSON, or GraphML (by the file's extension or `--format`) for tools that draw and query graphs |
| `init`, `config` | Project configuration |

`rules` needs no analysis: it lists what an analysis asks of code, and
`rules <id>` shows one in full, with an example of what it finds and the same
code done as it advises. A rule is found by its id, with or without its area,
or by what it is called (`rules sql injection`, `rules CWE-89`); several are
listed. `--language <name>`, `--category <category>`, `--json`.

Color is for a terminal: what a command prints to a file or a pipe is plain
text. `NO_COLOR=1` turns it off on a terminal too, and `FORCE_COLOR=1` turns it
on for a log that renders it.

## Server commands

| Command | Server endpoints |
|---------|------------------|
| `login`, `logout`, `whoami` | `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me` |
| `projects list/show/health-compare/report/analyze` | `/api/v1/projects`, `/api/v1/projects/{id}`, `/api/v1/projects/compare/health`, `/api/v1/reports/{format}` (the server's report of a project, to standard output or `--output <file>`), `POST /api/v1/analyze?project=…` and `/api/v1/analysis/status` (`projects analyze [ids…] --wait` asks the server to analyze those projects again, or `--all` of them, or a git URL that is no project yet, and waits for the end: exit code 1 when one fails; `--explain` or `--no-explain` says whether the server's model is asked, and with neither the server's setting decides) |
| `analyses` | `/api/v1/analysis/history`, `/api/v1/timeline/snapshots` |
| `webhooks list/add/change/remove/enable/disable/test/deliveries/events` (admin) | `/api/v1/webhooks…` (`webhooks add <address>` is enough: a channel in Slack, Microsoft Teams, Google Chat or Discord is told what somebody has something to do about, a system everything, as JSON) |
| `audit list/export` (admin) | `/api/v1/audit` |
| `ask <question>` | `/api/v1/ask`: the assistant, in your own words. What it proposes is done when you say yes; `--continue` goes on with the last conversation |

### Server and credentials

- `recurrsive login <address>`, with the address of your dashboard, opens it: sign
  in there the way you always do (single sign-on too) and allow it. It stays
  signed in as long as you use it, and is listed in the dashboard under *Agents*,
  where you can end it. `--no-browser` shows the address and opens nothing; when
  the browser is on another computer, paste the address it ends at.
- Without a browser: `recurrsive login <address> -u <name>` asks for a password,
  and `--password-stdin` reads it from stdin. A pipeline is better given an API key.
- Server address: the one given to `login`, else `RECURRSIVE_API_URL`, else the
  server of the last sign-in, else `http://localhost:3000`.
- Project: `--project` or `RECURRSIVE_PROJECT`; else, on a server with several, the
  one of the repository you are in: by an address it knows (`origin` first), else by
  having the commit the project was last analyzed at, since a clone goes on naming the
  old address of a repository that was renamed or moved.
- Credentials: `RECURRSIVE_API_KEY` (sent as `X-API-Key`), else
  `RECURRSIVE_API_TOKEN` (bearer), else what `recurrsive login` saved in
  `~/.recurrsive/config` (mode 0600; only sent to the server that issued it).
- The program beside your coding agent ([apps/mcp](../mcp/README.md)) asks the same
  server with the same sign-in, to read and decide: a person signs in once on a computer.
- `recurrsive logout` ends the sign-in on the server before forgetting it here
  (`--force` forgets it even when the server cannot be reached).
- Errors show the HTTP status and the server's message (401/403/404 explained).

## Scripts

| Script | Description |
|--------|-------------|
| `build` / `dev` | Compile TypeScript (`tsc`, watch mode) |
| `start` | Run `dist/bin.js` |
| `test` | Vitest (hermetic: loopback fake API, temp dirs) |
| `typecheck` / `lint` | `tsc --noEmit` / ESLint |
| `check:api` | Check every server call in `src/` against the running server's `openapi.json` (`RECURRSIVE_API_URL`, or `--spec <url|file>`) |

## License

[Apache-2.0](../../LICENSE)

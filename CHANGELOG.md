# Changelog

All notable changes to this project are documented here. The format is based
on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Nothing has been released yet: there are no tags or published packages.
Entries numbered 0.1 to 0.5.8 that this file used to carry described an
earlier prototype whose simulated features were removed in the rebuild below;
they remain in the git history.

## [Unreleased]

### The product

- The latest analysis against an earlier one says what became of each opportunity in
  between (History, "Analyses"; `changes` of `GET /api/v1/analysis/compare`): fixed, come
  back, new, grown, or counted differently and why, and whether the code moved or only
  the rules. It is added up from what each analysis recorded, so it holds for every
  analysis since the record began.
- Findings were judged by an independent reviewer on four public projects the rules had
  never run on: 62 true, 69 false, 40 debatable. Corrected by kind, so that 39 of the
  false ones are no longer reported: Dockerfiles are read as Docker reads them (continued
  lines, `ARG` defaults, stages on stages, what the image starts and whether its script
  gives root up); samples, seeds, migrations and a developer's own directories (`extra/`,
  `dev/`) are told from the product; versions of a library are compared among packages of
  one program; a fix has not missed a copy in a file it changed too; a failed conversion
  that is itself the answer is no swallowed error; a loop that goes through a list waits
  for nothing, and one that warns when it gives up says so.
- Health and its dimensions are 100 only when nothing counts against them.
- Boxes to tick and choices of one are as large as a finger needs on a touch screen.
- The website's home page says less and shows more (1,064 words where it had 1,675, and
  16 screens of a phone where it had 22). A table of short values stays a table on a
  phone, on every page; the product's pictures are taken again, and a test fails once
  the dashboard's menu is no longer the one they show. A rule's page gives the fix, and
  the name the problem is known by, before its examples.
- Whoever finds a rule wrong can tell its makers: on a rejected opportunity, a rule's
  page, the website, and after `opportunities --reject … --false-positive`. A bug is
  reported from the account menu, a page that failed and a command that failed. Each
  opens a form of this repository with the rule, the kind of page or the command, and
  the version, filled in, and nothing of a project.
- A push starts an analysis at once from GitLab, Bitbucket, Azure DevOps, Gitea and
  Forgejo too (`POST /api/v1/hooks/push`; Settings, "Re-analyze on push", says what
  to enter in each). The address GitHub was given goes on working. A push of a
  commit that was analyzed already starts nothing.
- Azure DevOps and Bitbucket are two more systems a team works in: opportunities
  are worked as work items on Azure Boards, and proven fixes are opened as pull
  requests in Azure Repos and on Bitbucket. Places in the code lead to Azure
  DevOps at their lines, and an address copied from its page or from Bitbucket's
  Clone button, with a user's or an organization's name in it, is taken.
- `PUT` and `DELETE /api/v1/connections/accounts` take the system and the host in the
  body and the query, where they were in the path: the host of an Azure DevOps
  account has one of its own. `/api/v1/connections/places` lists where issues can go.
- Every change is a sentence in the audit trail, with what it was done to. A request
  whose route changes nothing (a question to the assistant, a tool an agent uses) is
  kept with the reads, and no longer pushes changes out of the trail.
- Opportunities are worked as issues in GitHub, GitLab, Jira or Linear, and proven
  fixes are opened as pull requests on GitHub and merge requests on GitLab
  (Integrations, "Issues and pull requests"). A project's issues go to its
  repository's tracker or to one beside it, and can go elsewhere later. A token is
  asked whose it is before it is saved. On GitLab, what is about security is opened
  as a confidential issue on a public project; elsewhere it is withheld as before.
  The branch of a fix is pushed by git, to every host the same way.
- A call on an object is no longer taken for a class's static method of the same name,
  which said of a route that it held the server's thread when it did not.
- `/api/v1/connections` takes the place of `/api/v1/connections/github`; an
  opportunity's `issue` and a fix's `pull_request` say their `label` (`#12`,
  `SHOP-12`) where they had a `number`.
- A language model is chosen in the dashboard (Settings, "Language model") or with
  `recurrsive model`, and not only by the environment, which still comes first.
  Anthropic, OpenAI, Google, OpenRouter, any other that speaks OpenAI's protocol,
  or one on the person's own computer in Ollama. The maker's own list of models
  proves the key before it is kept, encrypted on a server and for one person alone on
  their computer, where the terminal, an agent's tools and `open` share it.
  `GET/PUT/DELETE /api/v1/model`, `POST /api/v1/model/offers`.
- A link to a place in a dashboard page (`/settings#analysis`) lands there, also when
  the place is drawn later than the page.
- A model that refuses `max_tokens` or `temperature`, as OpenAI's newer ones do, is
  asked again at once without it. It answered with an error.
- `recurrsive open` opens the whole dashboard on one person's computer, at the
  project they are in: no account, no Docker, no database. It starts the server and
  the dashboard for as long as it runs, on this computer alone. The terminal, a
  coding agent and the pages share one record, the project's `.recurrsive/`: a
  decision or an analysis made in one is shown by the others, in an open page
  within a second. Signed in to a server that has the project, it opens it there.
- The installer's archive has all of it: 27 MB, where the command line alone was 17.
- `history.jsonl` says of each run its id, its health and what it verified.
- A pull request is judged where it is reviewed. `recurrsive change` in GitHub
  Actions, GitLab CI/CD, Azure Pipelines or Bitbucket Pipelines finds what to
  compare with by itself, fetching it when the checkout has one commit, and says
  each finding in the way that pipeline shows it: beside its line in the files of a
  pull request on GitHub, in the Code Quality report on GitLab, with the run's
  errors and warnings on Azure. The Action needs no `base` on a pull request any
  more, and no upload to code scanning for its findings to be seen.
- What the CLI prints in a pipeline commands nothing there, whatever the code
  under review holds.
- The command line installs with one line: `curl -fsSL
  https://recurrsive.com/install.sh | sh`, or `irm
  https://recurrsive.com/install.ps1 | iex` on Windows. It took a clone, pnpm
  and a build. A server hands out the one that matches it, the dashboard gives
  the line with its own address (Agents, "On your computer"), and
  `recurrsive --version` says the commit. It needs no Node.js, no registry and no
  administrator. `recurrsive mcp` is the program for a coding agent, in the same
  install.
- The npm packages work with npm 12, which runs no package's install script: the
  graph was not saved there, and `recurrsive graph` said to run the analysis that
  had just been run. SQLite now comes built (`better-sqlite3` 13), and the
  packages' rule installs them with no script run.
- Python and Go are read on ARM Linux without a compiler: their grammars shipped
  an x64 program for it until version 0.25, which is the one used now.
- What the model wrote is kept while the code says the same. A debate on a
  verdict was fingerprinted on every word it was shown, "searched the 10,545
  files" included, so adding any file to a repository threw all of them away
  and paid for them again; and an edit above a line threw away what was
  written of it. Both now rest on the words and the files. Where the code
  moved, every line an explanation or a debate names is named where it stands
  now, and one that cannot be placed for certain is not kept.
- What the model read at one place outlives a change at another. When an
  opportunity gains a place its explanation is written again, and the readings
  of the places that did not change stay, with their debates: the verdict a
  person saw there does not flip, and the model reads only what is new. A
  place listed twice no longer makes its explanation impossible to accept.
- An explanation that says "answers with a 403" is no longer thrown away for
  a figure it made up: an HTTP status is told by what stands around it
  (`a 403`, `(403)`, `401/403`), and a quantity that could be one ("403
  users") is still held to the evidence.
- Checking what is kept no longer takes a quarter of an analysis. Files are
  searched as they are written, with a small index, and redacted only when
  their lines are shown; images and programs are not read whole. Redacting
  credentials is three times faster everywhere, with the same result, and a
  server answers its requests between two debates.
- The website no longer sends every visitor the API reference, the rules and
  an analysis inside its script: 493 KB of script a page where it was 1,210.
- A gate that a codebase which was there before anybody looked can pass, and
  that holds it there. Every opportunity keeps how many of its places were
  there when it was first found (`baseline`). What the code adds to it fails
  the gate at `high` (`fail_on_added`); anything open fails it at `critical`
  (`fail_on`); and what is as severe and was there is listed as held: it fails
  once the code adds to it. A first analysis no longer fails on all a
  repository holds. What fails says the file the addition is in, its case
  comes first on every surface, and fixing it clears the gate. A project that
  states `fail_on` keeps that one threshold for everything, and `--fail-on` is
  that for one run. A rule that reads the git history never counts as added
  to; an advisory published on a package the project already had was there,
  and a package installed with a known vulnerability was added.
- In the dashboard no button waits for typing. Every form is sent one way,
  with what its fields hold at that moment (`lib/sent.ts`), so a field filled
  by the browser or by a tool is sent as it stands, signing in included. What is missing is said: by the browser
  at the field, or by the form ("Choose at least one event for it to be
  sent."). Deleting a project is refused by the form itself unless it holds
  the project's name, however the form is sent.
- The first project added to an empty workspace opens when it is analyzed, as
  the page says; while it is analyzed the page shows only what is happening.
  What an analysis is doing is said in plain words on every surface ("Reading
  the code", "Checking security"), and production metrics are named only for a
  project that has a source of them.
- The website says when a page last changed, from a record of each page's own
  words kept with the site: in the sitemap, the structured data, the Markdown
  twin and under a page of the documentation. A page that is as it was when
  the record began says no day. After a change to what a page says:
  `pnpm build && node apps/website/scripts/changed.mjs`.
- On the website, a rule's page is titled by the name the world gives what it
  finds, before the rule's own ("SQL injection: SQL built from request
  input"): in the tab, a shared link, its Markdown twin and `/llms.txt`. A page
  that names nothing of its own says the home page's promise, and the page for
  a missing address is called what it says.
- The gate's panel on a project's Overview says the severity at which what it
  holds is held, and counts the warnings once.
- `change` no longer says that an import of a path the repository ignores (a
  build's output) leads to no file: it is made, not written.
- A server fetches the history its rules read by the window's dates, and a
  clone that begins before the window counts as holding all of it: the rules
  that read history run conclusively on busy repositories, where one did not
  run and four ran in part. Up to 50,000 commits are read (3,000 before).
- No sentence a model writes has a least length: a brief is no longer dropped
  because one of its lines is short.
- The form that adds a project reads its field when it is sent, and its
  button is not disabled for an empty field.
- A first analysis of a repository in two languages, or of a workspace of many
  packages, no longer fails its gate on what is not wrong. A manifest governs
  the code of its own ecosystem (a `pyproject.toml` beside a `package.json`); a
  file is a test, a benchmark or an example by its ecosystem's own naming
  (`tests.rs`, `*Test.java`, `*.stories.tsx`, `benches/`), and a bundled
  library is nobody's code to fix; an import of a package of the same
  repository leads to its file; a value under `example` or `examples` is no
  credential by its name; HTML escaped in steps or made of the program's own
  text is not found; a hand-written description of part of an API is one
  question, not a finding per route. `dependency.undeclared-import` is high
  where nothing in the repository installs the package, and medium where
  another package of it does.
- `ws` 8.23.4 and `minimatch` 11.0.31, for vulnerabilities published since the
  last release was cut (found by the product on itself).
- The product's name is said once (`packages/core/src/product.ts`) and every
  page, message, command, setting and header reads it; `node scripts/rename.mjs`
  gives it another one. What is stored no longer carries it, once, by hand,
  for a server that has run: the default SQLite store is `data/server.db`
  (rename the file, or say `DATABASE_PATH`), and compose.yaml's PostgreSQL has
  the user and database `server` (dump before, restore after). Code scanning
  lists its alerts anew after the next upload: the fingerprint has a name of
  its own. A JSON report says `"report": "analysis"`.
- A package that a manifest's `imports` gives a name of the project's own
  (`"#db": "@shop/database"`) is read as that package wherever the name is
  imported: it counts as used, it has to be declared, and what is imported
  from a workspace package that way is followed into it. It was no package.
- One deterministic pipeline (`analyzeProject()` in `@recurrsive/engine`:
  TypeScript compiler and tree-sitter extraction, SQLite knowledge graph) used
  by the CLI, the server and MCP: the same code gives the same IDs, ranking
  and output.
- 56 rules in 11 analyzers, each stating its detection precision and basis;
  confidence recalibrated by a project's own decisions.
- A first analysis takes half the time: several files are read at once, as many as
  the machine's processors and memory allow, with the same results. An analysis
  writes to the knowledge graph only what changed (it wrote every row again:
  21 GB for an unchanged graph of 615 MB), what was read of a file is kept
  through an upgrade that does not change how files are read, and the server's
  log says what each analysis spent its time on. An entity has no `last_seen_at`:
  it was the time of the latest analysis for every one, and `updated_at` says
  when what is said of it last changed.
- A restart of the server no longer sends anybody to the sign-in page: open pages
  say that it is not answering, and go on by themselves when it does.
- The rule for committed credentials no longer takes a YAML anchor or alias, an
  address on the same host, or a key made for browsers (PostHog, Stripe's
  publishable key, Mapbox, Supabase) for one.
- Search names the product's code before its tests, fixtures and examples where
  they match equally, on every surface.
- An agent's tools have one name for one question: the plain name asks a server,
  and the same name ending in `_here` works on a directory of this machine
  (`what_next`, `what_next_here`). 41 tools where there were 43, and both
  kinds take the same arguments. Every agent reads the names when it connects.
- An agent's first question on this machine is answered at once: the repository it
  works in is analyzed then, without a path to give or a tool to call before it.
- One name, one place and one list for each thing. *Analyses* (under History, and
  `recurrsive analyses`) takes the place of *Compare runs*, *Snapshots*, *Runs and
  findings*, `comparisons` and `analytics`; *Outcomes* is the timeline's events;
  the system map is *Map* and *List*; searching a project is a page of its own.
  The menus are in the order of the job with the settings last, an entry is what
  its page is called, and the command line's help is in groups.
- A link to a list that is open already, with another filter, changes the list.
- The rules that read the git history take something to go on only at half its
  usual pace or more in the last 90 days, where one recent commit was enough: a
  file fixed ten times in a year and once lately is no longer said to keep
  needing fixes, nor called a hotspot for one recent change.
- Every page of the dashboard and the website fits its window at every width: the
  website's bar was cut off on a tablet. The browser check measures each page
  from 320 to 1920 pixels. The assistant's panel closes when a person goes to
  another page and it would lie over it, and durations and ages are said one way
  on every surface ("4 min 47 s", "4 min ago").
- Large projects take less memory: a repository of 18,443 files is analyzed by a
  server and by the command line with about 2 GB, where it took more than 4 and
  could end the server. Each analysis and each fix is a process of its own beside
  the server, with a limit of memory (`RECURRSIVE_MAX_JOB_MEMORY_MB`, by default
  half of the machine's) and none of the server's secrets; files' facts are kept
  in a file read a line at a time, and an analysis no longer fails where they
  cannot be written; the server holds only what it reads of an analysis.
- A proven fix is opened as a pull request in the project's repository on GitHub
  when a person presses for it (`POST /api/v1/opportunities/:id/fix/pull-request`),
  where an admin turned that on. *Issue tracking* is now *GitHub*: one token for
  each host, and issues and pull requests turned on apart
  (`/api/v1/connections/github`, which takes the place of
  `/api/v1/connections/issues`).
- A written fix is the project's own: the model is shown where the rest of the
  code uses what the rule's advice and example name, and may ask to see a
  definition or every use of a name before it writes (`seen` on a fix: the
  places). A file whose last line a fix takes is deleted; a fix that leaves an
  import leading to no file is not proven; and each fix names the others kept
  that are written against the same lines (`meets`).
- The website's pages are compressed again, and none fetches a picture it does
  not show; the browser check weighs both on every page.
- The website compares Recurrsive with six other tools, question by question,
  each answer with the page of its maker it was read on (`/compare`), and its
  search finds a page made from data by what is its own.
- What a change does says which imports it leaves leading to no file, on the
  command line, on a pull request, over MCP (`leadsNowhere`).
- A mark of its own (`packages/brand/mark.svg`): four cards, each turned by the
  same angle and smaller by the same share, in the dashboard, the website and
  the reports.
- The website shows before it tells: the product photographed as it is, wide and
  as a phone shows it, with the parts of an opportunity numbered; figures drawn
  from what the product said (a square for each finding, a box for each thing to
  do, a rank's formula); and one family of illustrations for the idea.
- Every page of the website has its own title and picture where a link to it is
  shown (`/preview/<page>.png`), and says what it is in the words of schema.org:
  the software and its price, the page, its place among the others and, for a
  rule, its CWE. The sitemap no longer claims that every page changed at every
  build.
- A fix, written by the model you configure and proven by the rules on a copy of
  the commit: the finding is gone, no rule finds anything new, every file still
  parses. What the rules refuse is told to the model, which tries again, and
  what they still refuse is shown as refused, with why. *Write a fix* under
  each case in the dashboard, `recurrsive fix <id>` (`--apply` makes it),
  `POST /api/v1/opportunities/:id/fix`, MCP's `write_fix`, and a card of the
  assistant. It changes nothing in the repository.
- A project chooses whether a model explains its analyses, as it chooses whether
  it stays current: following the workspace, always, or never. It holds for an
  analysis the server, a schedule or a push starts too (`explained` of
  `PUT /api/v1/projects/:id`, admin).
- An analysis the server started by itself and cut short by restarting is taken
  up again when it is back, in place of a day later.
- Every rule is shown in an example, in each language it reads: what it finds,
  and the same code done as it advises, both checked by the rule itself. On a
  page of its own on the website, on the dashboard's Rules page and in an
  opportunity's *How to fix it*, with `recurrsive rules <id>`, in
  `GET /api/v1/rules/:id`, over MCP, and beside a code scanning alert.
- A credential is found wherever it is written: in a configuration of any
  format (YAML, JSON, TOML, INI, properties, `.env`, a Dockerfile, Terraform,
  XML, Kubernetes' pairs), as the password in a connection string, and between
  quotes in the code of any language. High, and medium in a Compose file. Not
  in what is there to be copied, for development or for tests. The same ones
  are redacted wherever a file's lines are shown or read by a model. A gate can
  fail on what was in a project all along.
- The history can be asked for one kind of event, such as fixes verified or what
  came back, with how many there are of each: `type` of
  `GET /api/v1/timeline/events`, `event_type` of MCP's `get_timeline`. An event
  leads to the opportunity it is about.
- Every list is asked the same way: findings, opportunities, rules, the audit
  trail and the entities of the system map. The counts are the filter (press
  *Critical 4*), what else it can be asked by is in one panel, and what is in
  force stands under it by name, taken off with a press. A search asks as it is
  typed. The filter is in the page's address, on every one of them.
- A list of findings says of each what is wrong, and where under it. It gave a
  file and a line alone: 70 lines of a manifest, and no package's name.
- How current a project is stands beside the title of each of its pages, in one
  place: when it was analyzed, or that it is being analyzed, is out of date,
  failed or cannot be reached. Pressed, it says from which commit and what the
  server saw when it last looked, and analyzes it now. Notices about it no
  longer stand above every page: the Overview says in full what a person has to
  do something about, and what the server settles by itself interrupts nobody.
- Where one change settles many findings, the Overview's *Do this next* says it,
  with its command.
- An admin whose workspace leaves analyses to people can hand out-of-date
  projects to the server from the home page: *Keep projects current*.
- *Check yourself*: what no analysis can see of a fix is said wherever the fix
  is explained or called verified. A password taken out of the code still works
  until it is replaced; tokens given out before are still guessable; a test in
  CI stops nothing until it is a required check. On the opportunity, in the
  inbox, on the tracked issue as it closes, in the message to a channel, on a
  pull request that fixes something (`recurrsive change`), in the prompt for a
  coding agent, on the rule's page and in `recurrsive rules`; in the API as
  `validation.check_yourself` and a rule's `check_yourself`.
- The list of projects says which one needs someone first, and why: whether
  each passes its gate, what it asks ("2 came back, 5 to decide") and the one
  thing to do next, in the words of the project's own pages. The dashboard's
  home, `GET /api/v1/projects`, `recurrsive projects list` and MCP's
  `list_projects` give the same answer in the same order.
- You ask in your own words, on the dashboard's home and beside every other
  page: a language model looks up what it needs with your own rights, each
  thing it looks at is named as it happens, and its links lead to what it
  read. It changes nothing: a decision or an analysis it proposes is a card
  that waits to be pressed. Conversations are their person's own. It needs a
  model's key on the server; an admin can turn it off, and keep a project from
  every model.
- The server speaks the Model Context Protocol itself, at `/mcp` of its own
  address and of the dashboard's: nothing to install. It has the tools of its
  person's role, reads and acts as them, and is named in the audit trail.
- An agent is let in with no key copied: it is given the address, opens the
  dashboard, and the person signed in there says what it may do (read; read and
  decide; administer). *Agents* lists those that act for you, each with a
  button that ends it, and the line that connects Claude Code, Cursor, VS Code,
  Codex or another. OAuth 2.1 with S256, for programs described at an address of
  their own or registered on the way; what an agent gets in with is good for
  its tools and not for the API behind them. API keys go on working, and are
  taken as `Authorization: Bearer` too, everywhere.
- `recurrsive login <address of your dashboard>` signs in through the browser,
  single sign-on included, and stays signed in as long as it is used. It took a
  password alone, which who signs in through a provider does not have, and
  ended after an hour. It is listed under *Agents*, and ended there. With
  `-u <name>` it asks for a password, as before; `--server` is the argument now.
- A person signs in once on a computer: the program beside a coding agent
  (`recurrsive-mcp`) asks the server the command line is signed in to, with
  nothing in its configuration, about the project of the repository it runs in.
  It reads and decides; the tools that administer a server are offered when it
  is given a key.
- The repository you are in is recognized by any of its remotes, and when it was
  renamed or moved since it was cloned, by having the commit its project was
  last analyzed at (`commit` in `GET /api/v1/projects`).
- *Agents* opens Cursor and VS Code with the server filled in.
- A known vulnerability in a package nobody here imports says which of your own
  dependencies it is installed for, and by way of what: that is the one to
  upgrade. What only development installs is medium at most, so it warns and
  does not fail the default gate; gates that failed on such a package pass now.
- An opportunity of many findings starts with what settles many of them at once:
  *Start here* gives the one command that takes every fix your packages allow
  already, then the dependencies that keep others back, each with how many
  findings it is for. In the dashboard, the command line, the reports, the API
  (`steps`), MCP and the prompt for a coding agent. Packages to declare or to
  take out have their command too. The effort counts such a change once.
- Of a package installed in several versions, each is held to who it is there
  for: the version another dependency brings no longer points at your own
  declaration, nor counts as imported by the product. An override that holds a
  package at a vulnerable version is named.
- HTML that was made safe on its way into a page is no longer found: sanitized
  (DOMPurify, sanitize-html, xss) or escaped, in place, kept under a name, in a
  `useMemo`, or by a function of another file. Doing what the rule advises
  settles what it finds. CSS a component writes into a `<style>` is low while
  no request reaches it. HTML the request writes is high in JSX as it was in an
  `innerHTML` assignment.
- What a framework hands to code is followed as request data, as what a request
  sends is: a page's `params` and `searchParams` (Next, SvelteKit, Remix, React
  Router, Astro), every argument of a server action, a tRPC procedure's input,
  the parameters NestJS and tsoa fill (`@Param`, `@Query`, `@Args`), what a
  router's hook reads, and the browser's own address (`location.hash`). HTML,
  SQL, commands and addresses made of them are found as such.
- Lockfiles that were read as empty are read: pnpm's since version 11 (two
  documents in one file), npm's first version, and yarn's with every key in
  quotes. One that does not parse is named among the files not read.
- What is marked fixed and only time can judge (its rule reads the history of
  the code) asks for nothing: it is under *Waiting for time*, with when it can
  be known, and is no longer the thing to do next.
- *Health* says where a project stands and where it stood at the analysis
  before; the chart of how it moved is on *History* alone.
- The lookup of known vulnerabilities asks about Go's modules (`go.mod`) and
  about what bun installs (`bun.lock`). An advisory that names the packages of
  a Go module at fault counts in full only where the product imports one of
  them. Modules a repository's builds take as private (`GOPRIVATE`) are never
  asked about.
- A file written with a test tool is a test wherever it is and whatever it is
  called (`appTestUtils.ts` beside the code), in TypeScript, JavaScript and
  Python as in Go: the rules about the product leave it out.
- `recurrsive ask "why does the gate fail?"`: the assistant at the command line.
  A change it proposes is asked about, and done when you say yes.
- A command of the CLI that needs a project, on a server with several, takes the
  one of the repository it is run in, and says so.
- MCP in its version of 2026-07-28, over HTTP and stdio; clients of earlier
  versions are served as before. An agent is told how to work with the tools
  when it connects.
- MCP's prompts are three jobs with an end: `fix`, `brief` and
  `review_change`, in place of eleven report templates. Each project's summary
  and timeline are resources listed by the project's name, in place of
  `recurrsive://analytics/summary` and `recurrsive://projects/timeline`, which
  a server with several projects could not answer.
- `GET /api/v1/health/dashboard` is gone: it answered for the server and for a
  project at once. `GET /api/v1/health/detailed` says how the server runs, now
  with its commit and store; the project's own routes say the rest.
- The dashboard's pages lay themselves out by the room they have, not by the
  window's width.
- What depends on a piece of the code, and what it depends on, is answered by
  the server too (`GET /api/v1/graph/entities/:id/dependence`), and every
  route about an entity takes its path or name as well as its id. MCP's tools
  read the server's findings, health, rules, production metrics, map and
  entities, and each tool about a project takes `project`.
- A project's name and description are changed in its settings.
- Repositories are added by pasting their addresses, one or several, one per
  line: each becomes a project and is analyzed. "Batches", a second list of
  what the analysis queue lists, are gone, with their pages, routes,
  `recurrsive batch` and MCP's batch tools: `recurrsive projects analyze`
  takes several projects, or `--all`, and MCP's `start_analysis` a `repository`
  that is no project yet.
- A project whose latest analysis failed says so, and why, wherever projects
  are listed.
- Analyses that wait their turn outlive a restart, and so does the one a
  closing server stops: they are asked for again when the server is back.
- Webhooks are the one way the server tells others what happens, and an
  address is enough to add one: a channel in Slack, Microsoft Teams, Google
  Chat or Discord gets messages about what somebody has something to do about,
  linked to the page in the dashboard; a system gets every event as JSON. The
  events, the projects and the severity can be chosen, for a new one or later.
  It is sent a test at once. Its address is kept encrypted and never shown
  whole. Gone: the Notifications page, `/api/v1/notifications/*`,
  `recurrsive notifications` and `SLACK_WEBHOOK_URL` (add the same address as
  a webhook); a JSON delivery has `project` and `url` beside `data`.
- "Analyzed by a different version of Recurrsive" is said when the code that
  makes findings has changed, and not when a page or a sentence has: after such
  a release nothing asks to be analyzed again, and the next analysis credits
  the fixes it verifies.
- Hosting it is `docker compose up` in the repository's root, as the README
  says, and it works: the compose file is `compose.yaml` (it was
  `docker/docker-compose.yml`, which did not find the `.env` the README told
  people to make), every setting in `.env` reaches the server (a few did), and
  live updates reach the browser. The website is a profile. CI runs the
  documented commands and uses what they host. **Upgrading** a machine that ran
  the earlier file: its volumes are those of the project `docker`, so add
  `COMPOSE_PROJECT_NAME=docker` to `.env` to go on with them.
- A rule for a fix that missed a copy (`reliability.fix-missed-copy`), in every
  language: a line that a fix commit of the last year wrote anew, still as it
  was before in another place with the same code around it. The finding shows
  the two side by side, on every surface; SARIF names the repaired one as a
  related location. A server's clone now fetches, in one request, the older
  versions of files this compares.
- A file whose first lines say "This file is auto generated" or "was
  automatically generated" is told as generated, as one that says
  "auto-generated" was: no rule reports what a tool wrote in it.
- A rule for copied code: a function written the same in several product files
  of TypeScript, JavaScript, Python or Go (`architecture.copied-function`),
  whatever each copy is called and however it is laid out. What the names in
  it stand for counts too: the same words that call another `query` of their
  own file are no copy. `recurrsive change` says it of a copy a change adds.
- The Rules page, and `GET /api/v1/rules` (`found`), say what each rule found
  in the projects here and what was decided of it: open, accepted, fixed,
  rejected as a false positive or as not worth doing, with the link to each.
  Those rejected as wrong are found with one choice, which is what a rule is
  switched off for.
- One way in for people: a link, by which each chooses their own password. An
  admin invites one address or several at once, and makes a link to a new
  password for whoever forgot theirs; nobody sets a password for somebody
  else any more. A link works once, a newer one takes its place, and what lets
  a person in follows a `#` in the address, which browsers send to no server.
  `password-link`, run where the server runs, lets the only admin back in.
- People is one page for accounts and invitations. Each person says whether
  they are signed in and when they last were; opened, every browser and API
  key they can get in with, each ended there. The SSO page's list of sessions
  and the one of every API key under Settings are gone into it.
- The API follows: `POST /api/v1/links/open` and `/links/use` are for whoever
  holds a link, `POST /api/v1/users/{id}/password-link` makes one,
  `GET /api/v1/users/{id}/access` and `DELETE /api/v1/users/{id}/sessions` say
  and end what an account can get in with. Gone: `POST /api/v1/users`,
  `PUT /api/v1/users/{id}/reset-password`, a `password` in
  `PUT /api/v1/users/{id}`, `/api/v1/invites/{token}/validate` and `/accept`,
  `/api/v1/sso/sessions`. **Upgrading**: an invitation nobody had used is made
  again.
- `LOG_LEVEL` sets what the server logs. Our own scripts set it, and nothing
  read it.
- One list of settings, `.env.example`, held to the code both ways.
  `docker/.env.example` offered some twenty that nothing read; `GRAPH_PROVIDER`
  is gone (it had one legal value).
- A rule for what that list was: settings an environment's example
  (`.env.example` and the like) offers and nothing in the repository reads,
  each with the name the code reads instead where one is near
  (`docs.unread-settings`).
- `pnpm dev` starts the server, and reads `.env`.
- A project with a line such as `module.exports = { home: home.home }` is
  analyzed: following the name failed the whole analysis ("Maximum call stack
  size exceeded").
- `recurrsive change` stopped in the middle (Ctrl+C, a job that is cancelled)
  leaves nothing: it left the base's checkout in the temporary directory and
  a worktree in the repository.
- The System map shows how a project is made: its packages, or the folders of
  a single one, what imports above what it imports, the circles among them
  with the files that close them, and what is open in each. Any part opens
  into its own map. The same map is `GET /api/v1/graph/map`,
  `recurrsive graph --map [folder]` (what `recurrsive graph` shows when asked
  for nothing else) and MCP's `map_system`.
- Every reference is printed from the surface it describes: the API's 131
  operations with what each does, the role it needs, what it takes and what it
  answers (each status, each field, the reasons a refusal gives a program), on
  the website and by the server itself at `/api/docs` (a page that loads nothing,
  in place of Swagger UI from a CDN); the MCP server's tools, resources and
  prompts at `/docs/mcp`; the commands and the rules as before.
- What a change introduces is said where it is read: `recurrsive change`, the
  summary of the GitHub Action's job and MCP's `check_change` show what is
  wrong, the code on the lines the change wrote (each with the way to it on
  the repository's host, when the commit is there), its known names and how to
  fix it. A finding that grew shows the places the change added, not the ones
  that were there. The base analysis the command keeps is no longer counted
  among the change's uncommitted files.
- Every rule says what the rest of the world calls what it finds: `SSRF`,
  `XSS`, `bus factor`, and the entry of a public catalog where there is one
  (`CWE-89`, `WCAG 1.1.1`), with its address. The names stand with an
  opportunity and a finding in the dashboard, the CLI, MCP and the prompt for a
  coding agent, in the rules' catalog and its API (`known_as`), and in SARIF as
  the tags GitHub's code scanning reads (`external/cwe/cwe-089`). A search and
  the filters find by them.
- The website has a search: `/` or Ctrl K on any page finds every page and
  every part of one (a rule by its id, a command by its option, an operation by
  its path, a question in a person's words), and forgives a letter mistyped. It
  runs in the browser and sends nothing. Its changelog is dated entries, each
  with an address, and says what a person can now do.
- The server compresses its answers itself (gzip, Brotli or zstd, as the reader
  asks), so nothing has to stand in front of it for that, and says that nobody
  on the way may keep them (`Cache-Control: no-store`). A page it answers with,
  the API's description and an HTML report, also says `no-transform`: a CDN had
  written a script of its own into them.
- A page's keys answer from the moment the page is drawn: one pressed the
  instant a list showed did nothing.
- A request's body is closed as its query string is: a field an operation does
  not take is a 400 that names it, on every operation. Creating and changing a
  webhook had no schema, so a new signing secret sent with a change was
  dropped without a word, and any value was kept as whether it is active.
- Every MCP tool says whether it only reads, changes something or can remove
  something, in the protocol's own annotations, so a client can run what only
  reads without asking.
- Adding a project takes its address as `repository` alone (`gitUrl` was a
  second name for it), and a webhook's deliveries are listed newest first.
- A decision made while a project is being analyzed stands. A run judges the
  decisions as they are when it ends, not as they were when it began: before,
  one recorded in between was answered as saved and then written over, on the
  server and in the CLI (another terminal deciding during `analyze --explain`).
- `data.object-reconstruction-drops-fields`: a typed object copy that enumerates fields from a same-type source but silently omits others; deliberately limited to local, statically provable type/source evidence.
- The website is text an assistant reads: every page is Markdown at its own
  address with `.md` after it, or for whoever asks for `text/markdown`, made
  from what the page is drawn from. `/llms.txt` lists them and
  `/llms-full.txt` is all of them in one file. The documentation's pages stand
  beside each other, each with its own contents and the page before and after.
- The code is on the page. A finding and each case of an opportunity show the
  lines they point at, as they were in the analyzed commit, marked and
  colored, with the way to them on the repository's host; the model's reading
  of a place and the commits a rule counted stand beside it. The same cases
  are in the CLI's `opportunities --detail`, the MCP tools, the reports
  (Markdown, HTML, JSON) and, as snippets, in SARIF. An analysis keeps those
  lines for it, credentials redacted: `output.code: false` in a repository's
  configuration keeps none, and an admin can turn it off for a server.
- Light and dark. The product, the website and the HTML report are drawn from
  one set of colors, each with a value in both themes: light by default,
  dark or the same as the device by choice (the account menu, the website's
  footer), kept in the browser. Text is computed to meet WCAG AA on every surface
  in both, and the browser check draws every page in both.
- What to do now. A project's Overview is an inbox: every opportunity that
  asks something, once, in the first section it fits (came back after a
  verified fix, fails the gate, needs a decision, accepted, waiting for an
  analysis), the one to do next open with its code and why it comes first,
  then what is for information, what the latest analysis verified as fixed and
  what is gone. The same answer from `recurrsive next`, `GET /api/v1/inbox`
  and MCP's `what_next` and `get_inbox`. The numbers over time are on Health,
  History and Findings.
- The system map begins with what the system turns on. Entities are listed
  by how many entities depend on them, the most first, each with the count
  ("1,307 depend on it"), on every surface: `GET /api/v1/graph/entities`
  (`dependents`), the dashboard's System map, MCP's `query_graph` and the
  CLI's `graph --type`. A map of 288,271 entities opened with two decision
  records and the classes of CI scripts. The count is kept with each entity
  as its relationships are written, and an index holds that order: a page
  takes a few milliseconds however far into the graph it is, and an analysis
  written again is a third faster, since an unchanged entity is no longer
  indexed again for search.
- No page the product serves is rewritten on its way. Every HTML answer of
  the dashboard and the website says `Cache-Control: no-transform`, the
  framework's own "not found" and error pages included, as the server's pages
  did: a CDN had added its analytics script to the dashboard's pages, with the
  page's nonce copied onto it. The browser check holds every page to it.
- A text is cut short only where that was decided. A project's repository
  address and a search result's name and place read whole on a phone; every
  place the dashboard still cuts a text is listed in a test with why, and a
  new cut is refused until it is too.
- The Overview's rows read whole on a phone: what an opportunity is and where
  come first on the whole width, how grave and how long under them, and its
  place is never cut ("litellm/caching/caching_han…" named neither the file
  nor the line).
- On a phone, a notice keeps a line's worth of room for its words and puts
  what is pressed under them, and a path inside a sentence wraps between its
  parts where it broke in the middle of a name.
- The counts beside a list of findings are the list's. `GET
  /api/v1/findings/summary` takes the listing's own filter and counts what it
  lists; each of severity, category, analyzer and rule is counted with the
  rest of the filter kept, so a choice says what choosing it would give. The
  dashboard's Findings page said "Total 39" above a list of four.
- A place's name reads whole at any width. A long path wraps after a slash
  and never inside its line numbers (a page had "…form.tsx:92" and, on the
  next row, "9–936"), on every page of the dashboard; on a phone the header
  gives its room to the project's name.
- What was found in a file, or by a rule, can be asked on every surface. A
  listing of findings takes one filter everywhere: how severe, the category,
  a health dimension, the analyzer, a rule, and where (a text a place's path
  contains: a directory, or a file wherever it lies). `GET /api/v1/findings`
  takes `rule` and `path`, and its summary names the rules that found
  something; MCP's `list_findings` takes the same, so an agent can ask what
  was found in a file before changing it; `recurrsive findings` is new. The
  dashboard's Findings page says a rule's name once for its findings (a page
  showed one title eight times), is asked by rule and by path from its
  address, and is one link from an opportunity ("Its findings, listed") and
  from an entity of the system map ("What the rules found in" its file).
- One moment and one figure, said the same everywhere. "Analyzed" is when the
  analysis completed, on every page (the Overview, Reports, Analytics and the
  comparison of analyses wrote when it started, 13 minutes earlier on a large
  project). An
  effort estimate is given at the precision an estimate has, two significant
  figures and no finer than a tenth of an hour, once, where it is made: 348.5
  hours is 350 on the opportunity, in the API, in SARIF and in the ranking,
  and every surface writes it one way ("350 h, size XL"; it was "348.5 h",
  "~348.5h (xl)", "Estimated hours: 348.5" and "XL · 348.5 hours"). A finding
  shows its opportunity's estimate and works out none of its own. A count has
  its separators wherever it is written: cards and tables said "1450" and
  "288271" beside sentences that said "1,450 findings".
- A project's analysis is where the reader is. Every page of a project says
  how far its analysis is (only the Overview did, and "Analyze it now" from any
  page answered "the Overview says how far it is"), and the analysis is offered
  wherever a page says to run one: the notice that another version analyzed
  the project, and a page with nothing to show yet. Before the first analysis,
  each page that shows what one found says so once with the button: Health
  and History said it three times, Findings twice around idle filters,
  Opportunities said "no opportunities", Reports sent the reader to another
  page, and the sidebar counted "0" open opportunities.
- A project's events read by what happened. Analyses that found the same
  (findings, open opportunities, health), with no other event between them,
  are one event that says how many and since when, on the History page, in
  `GET /api/v1/timeline` and its events, and for MCP's `get_timeline`. A
  project analyzed at every push listed the same line dozens of times around
  the fix that was verified. Each analysis stays a snapshot.
- A project is analyzed again by naming it. `POST /api/v1/analyze` takes the
  project as every route does (`?project=<id or slug>`, or nothing on a server
  with one project) beside an address; `recurrsive projects analyze [id]
  --wait` asks a server and waits for the end, with exit code 1 when the
  analysis fails; MCP's `start_analysis` and `get_analysis_status` let an agent
  ask for the analysis that verifies its fix. From the request to the end a
  project's status is that analysis's: waiting its turn, fetching the
  repository, each step, then how it ended. A queued analysis whose turn came
  read as the one before it until its repository was fetched.
- An opportunity of severity `info` (nothing can be done about it yet, such as
  a version that waits for another package's release) counts for nothing in
  the ranking, as it already did in the health index: it ranks last, is listed
  for information and is never the next thing to do. It ranked above real work
  before, by being cheap. The model is told the weights, so its readings are
  written again at the next analysis that asks for them.
- An opportunity is handed to your own coding agent. Its page opens Claude Code
  or Cursor with the prompt filled in (nothing is sent until you send it
  there), or copies it for any other agent, and shows what is handed over:
  each place, what is wrong there, how to fix it, how to work and how to check
  the fix with `check_change` or `recurrsive change`. The same text from
  `recurrsive opportunities --prompt <id>` and the API's `fix`.
- The website shows the product. Its first page opens with a real opportunity
  and its code, follows it to a fix and to what `recurrsive change` says of
  the fix, and gives the time and the length of the list for five public
  projects. `/example` is the whole of one analysis, nobody signs in;
  `/docs/rules` is the catalog of every rule with how sure it is and why;
  `/docs/limits` is what it does not do yet. What the site shows is written by
  a run of the product (`apps/website/scripts/results.mjs`, `screens.mjs`) and
  held by a test to the rules as they are.
- Places of one finding that stand together are shown as one, with the code
  around all of them and each line it points at marked: `src/a.ts:32–34`, or
  `src/a.ts:12, 15–17`. Three neighboring lines were three nearly identical
  excerpts. The same on every surface: the dashboard, the CLI, the reports,
  the API, the prompt for an agent, MCP and what `recurrsive change` lists.
  SARIF keeps every location.
- One place to find anything and do anything. Ctrl K, `/` or the header opens
  it on every page, a phone's too: what can be done on the page that is open
  (accept this opportunity, hand it to an agent, analyze the project), every
  page and project, and what a search finds in the project's opportunities,
  findings and code. It opened pages only, and searching was a second field
  that found by name on Enter.
- A search says where each result is, its severity and where its decision
  stands, and finds by file and by id as well (`GET /api/v1/search`, MCP's
  `search_codebase`, which take a `limit` for each kind). The file asked for
  comes first. `score`, two fixed numbers that measured nothing, is gone.
- In a window too narrow to show an opportunity beside the list, the keys no
  longer decide on one: it was hidden, and they still acted on it.
- Decide by keyboard, on several at once, and take it back. In the list `j`
  and `k` move, `a`, `r`, `e`, `s` and `f` make the decision their button
  makes, `x` or a tick selects several to decide on at once, and `?` lists
  the keys of the page that is open; each person can turn them off. Every
  decision is said with an Undo (`u`), which puts the opportunity back as it
  was, its earlier reason included, and closes an issue the decision opened,
  until the next analysis. The same on every surface: `recurrsive
  opportunities --accept <id...>` and `--undo <id...>`, the API's
  `/opportunities/decisions` and `/decisions/undo`, and MCP's
  `decide_opportunities` (in place of `decide_opportunity`) and
  `undo_decisions`.
- An opportunity reads top to bottom: why it matters, the code of each place,
  how to fix it, the decision, then what it all rests on, one line each that
  opens. Of many places the first is open and each other is a line with the
  code it points at; one press opens every place. The decision stays in sight
  beside the code, and the opportunity open beside the list stays in sight
  wherever the list is scrolled to. `recurrsive opportunities --detail` has the
  same order, and says how to decide it.
- The page said a fix nobody accepted first is not counted as verified. It is,
  when every file it was found in changed; the page says so now.
- A priority is one number. Beside it stood a "score" between 0 and 1 made
  from it, which `recurrsive analyze` and `health --json` printed as the
  priority: it is gone from every surface and from the API's `ranking`.
- Quieter pages. One button in the brand's color on a page, for the one thing
  to do next; a notice is an icon and readable text instead of a paragraph in
  the color of a warning; a category is a word, a severity a dot and a word;
  a health score keeps one color at any value, because the product does not
  judge what it does not measure. The sidebar's groups are plain headings and
  the browser remembers when it is narrowed. The website's places are one
  press away instead of behind three menus.
- The MCP server's analytics resource no longer prints a "Level" of
  `undefined` for each health dimension, and the HTML report's health table no
  longer has a column too many: the levels were removed from the index, their
  columns were not.
- An impact no runtime data would quantify is said as that, on every surface.
- Text a constant of another file holds is text written in the code: put into
  a page, a shell or `eval`, it is no longer reported as built from dynamic
  values (TypeScript and JavaScript). Found by Recurrsive on itself.
- A credential redacted on one line is redacted wherever else in the file it
  stands, no preview of one shows more than a quarter of it, and a template's
  expression (`password = '${hash(input)}'`) is not taken for one.
- Copying says that it was done, everywhere there is something to copy (a
  path, an API key, an invite link, the push secret), and works on a server
  reached without HTTPS, where a browser gives pages no clipboard.
- A rule for waits and retries that give up without saying so
  (`reliability.silent-wait`): a loop bounded by a count of tries that
  sleeps and can stop early, after which nothing says it ran out, in product
  code and in tests. It is what Recurrsive missed in its own tests.
- A rule for data that a failed read would erase
  (`data.failed-read-saved-over`), in TypeScript, JavaScript and Python: a
  file or a store read under a handler that answers any failure with an empty
  value, and what was made of the answer written back over it. It is followed
  inside a function, through the functions that load and save, and through
  what an object keeps. Recurrsive had it in its own server, where a moment
  without the database could have cost a project its history (fixed since);
  the rule finds it there.
- Go is read, with the TypeScript, JavaScript and Python before it: its
  functions and their complexity, calls followed through packages, types and
  interfaces, imports led to the files that declare what is used, the
  environment, HTTP requests, dropped errors, and the routes of net/http, Gin,
  Echo, chi, Fiber, gorilla/mux and HttpRouter at their whole address. 13 of
  the 38 rules that read code check it: request data that reaches a query, a
  command or a host (below), requests that may wait without end, dropped
  errors, certificates that are not checked, complex functions, hotspots,
  files that change together, code only one person changes, undocumented
  variables, duplicate routes and drift from an OpenAPI description. The rest
  (model calls and others) do not read Go
  yet, and an analysis of a Go project names them as no part of it. On
  sixteen public Go projects of 21 to 1,578 files it reads 1,009 routes and
  leads 966 to the function that answers; a plain search of the code found
  six more, whose path is not written out where they are registered.
- Code in a language Recurrsive does not know is never passed over. A project
  in OCaml, or in a language younger than any table, was told "The gate
  passes" with none of its code read, because its files were not counted at
  all. 740 extensions are now known by their language's name and 62 more as
  code several languages share (from GitHub's Linguist), where 29 languages
  were; and where a project has no code Recurrsive knows, the files of kinds
  nobody lists are named by extension and the gate says it cannot pass.
  A project whose code is all in `bin/`, in examples or in tests has it as its
  code, where it was counted as having none.
- What a configuration's example says is read whole: a variable an example file
  explains in a comment is no longer called written down nowhere, nor one the
  example of any other configuration names (`settings.ini.sample`). The page an
  API's documentation is read on (`/docs`) is not a route its description lacks.
- What a request passes through before its handler is read, in TypeScript and
  JavaScript (Express, Koa, Hono, Fastify, NestJS): the route's own middleware,
  hooks, pipes and guards, and those of every router and application above it,
  in the order and with the reach each framework gives them, followed through
  other files, other names, lists, and the functions that make or are handed a
  router. A route whose handler hands the request on (`app.all('*', check)`
  where `check` calls `next()`) counts for the routes after it that its method
  and path are for, as what `app.use` is given does. A write whose body a check above the route refuses is no longer
  reported as unchecked; one in an application where nothing checks it is, also
  where its class is called `…Dto`, which used to pass for a check. What a
  function does counts and what it is called does not. Where a step cannot be
  read (a package Recurrsive does not know, a plugin chosen when the code
  runs), nothing is reported of the route, and its file is named among those
  that were not judged.
- An Express route whose handlers are given as a list
  (`app.post('/orders', [check, save])`) is read as a route, and so is one of a
  router made at the top of a file and given back by a function of it
  (`module.exports = () => router`), under the address it is mounted at. An
  application the same statement also exports
  (`const app = module.exports = express()`) is known for one.
- A check that is asked and not listened to (`Order.safeParse(req.body)` with
  nothing done with the answer), or a function that only reads a format
  (`parseXml(body)`, Python's `parse_xml(body)`), no longer passes for a check
  of what a request sends.
- A route in the system map, and what an assistant is told of one, say whether
  its body is checked (`body_checked`: yes, no, or not known, the answer the
  rule goes by) and what a request passes first (`passes_through`).
- A rule is given the code in the languages it says it reads and no other, so
  in a project of several it reports nothing it was not measured on.
- A certificate that is not checked because a setting asks for it
  (`if (options.insecure)`, `if !c.VerifyTLS`, past `if (!insecure) return`)
  is a choice of whoever runs the program and is not reported, in every
  language; nor is one Go code checks itself (`VerifyConnection`).
- A variable a program sets itself, for itself or for a process it starts
  (`spawn(…, { env: { …process.env, CHILD: '1' } })`, `env["CHILD"] = "1"`,
  `append(os.Environ(), "CHILD=1")`), is nobody's to document. Python's
  `os.environ["X"] = …` was read as a read of it.
- The example of an environment is known by its name whatever stands before or
  between: `server.env.example`, `example.env`, `.env.local.sample`.
- The routes that serve an API's description, and the pages that show it
  (`/openapi.json`, `/swagger/*`), are no operations of the API.
- A package loaded by a name worked out as the code runs
  (`require(DRIVERS[kind])`, `import(name)`, `require.resolve('x')`) is used
  when that file writes its name, and is not reported as one nothing imports.
  Recurrsive said it of its own two parsers.
- Variables a shell, a terminal, an operating system or a service manager
  sets (`EDITOR`, `XDG_CONFIG_HOME`, `NOTIFY_SOCKET`) are nobody's to document.
- An OpenAPI description answered by routes a tool wrote from it is not
  compared with other routes of the project; and where two packages answer an
  operation alike, it describes the one that answers more of the document.
- A rule says which languages it reads, and a project with no code in any of
  them is not told that the rule ran. A project written in Python alone read
  "All 52 rules ran", among them the ones about React's images and TypeScript's
  types; now they are named beside the count as no part of its analysis
  (`coverage.not_asked`, with `need_id` `code`). `GET /api/v1/rules` and the
  dashboard's rules page show each rule's `languages`.
- A Python file that does not parse loses only what is broken: an `except`
  without its `try` ended the reading of the whole file.
- A call graph of each project's TypeScript, JavaScript and Python: the calls
  each function writes, resolved through imports, re-exports, workspace
  packages, classes and what a file holds, and searched from every route and
  request hook. Its first use is `performance.blocking-work` ("Work that
  holds the server's thread", in place of `performance.blocking-io-in-async`):
  synchronous I/O, compilers and parsers, key derivation or compression that
  a request reaches, shown with the calls that lead there. On Recurrsive
  before its analysis moved to a worker, it reports the analysis that held
  the server.
- Request data is followed from the function that reads it to the one where it
  does harm, across files: into a query, a shell
  command, evaluated code, or the address a server connects to, and the
  finding shows the route and the calls between. It was followed inside one
  function. The same reading replaces the old one inside a function: SQL kept
  in a variable before it is run is seen, `exec` is known however it is bound,
  and an address that only ends with request data, or a look-up in the
  project's own table, is no longer reported. Of 39 flaws planted in seven
  public training projects, the rules found 10 and now find 32; of the 16 in
  the three projects nobody had looked at before, 3 and now 13
  (`scripts/planted.mjs`).
- The same for Python (FastAPI, Flask, Django, GraphQL): of 36 flaws planted
  in nine public training projects, the rules found 13 and now find 32; of
  the 15 in the five nobody had looked at, 6 and then 10, before what they
  missed was read. What a handler's types and a model's class say counts: a
  number, listed words, a pattern, a method that checks the field.
- The same for Go (net/http, Gin, Echo, Fiber, chi, gorilla/mux, HttpRouter;
  the methods of a gRPC, Connect or GraphQL server): request data written
  into SQL, by the types of database/sql, sqlx, pgx, GORM and the builders,
  given to a shell, or choosing the address a server connects to. On 48
  public projects the rules name 22 places, each read against the code: 19
  are right and 3 debatable. Of 38 flaws in eight training projects nobody
  had looked at, listed first, they found 19, and they say nothing of the 11
  places those projects document as safe.
- A text a database runs is SQL, whatever it looks like: `"select " +
  columns`, `"vacuum " + name` and `"create database " + name` hold no whole
  statement and were passed over, in every language. What only might be a
  database's still has to look like SQL.
- A Go function declared once for each build is followed in each of them; a
  call led to the first alone, so what only one system's build does with
  request data could be missed. A method of an interface is followed to
  every type that has all it asks for, where it stopped at three.
- "Work that holds the server's thread" follows Python as it follows
  TypeScript. It looked for an opened file or `time.sleep` written in an
  async function itself, and took a check of whether a file is there for one
  that waits. It now knows what waits (requests, queries, processes, mail and
  model clients that are not awaited, password hashes) by the module or the
  class it comes from, starts from the async handlers, WebSocket handlers,
  middleware and dependencies, goes through the functions they call, and
  stops where a thread takes over, a result is kept, or the work is done
  once. The finding shows the way there.
- A Python call goes to the function it names in more of the ways projects
  are written: through an object a module keeps (`from .services import
  orders`, then `orders.create()`), one a function gives (`get_store()`), one
  held in a field, a module of an imported package, and the class an import
  gives. That last one was read wrong: a method called on an object of an
  imported class was looked for by its name alone, which could lead to
  another class's method and miss its own. Request data is followed the same
  ways.
- A route is known by its whole address. Its own path was all that was read
  of it, so the routes of a router another file mounts were `GET /` or
  `GET /:id` on every surface. Where routers are mounted is followed now
  through as many files and routers as there are: Express, Koa (with
  koa-mount), Hono and Fastify's plugins, FastAPI and Flask. A router
  mounted at several addresses has them all, and one whose prefix the code
  computes keeps what is known.
- Python's routes are read however a project writes them. Only those a
  decorator gives a function were: now also those a call registers (Flask's
  `add_url_rule`, FastAPI's `add_api_route`), those in lists, and those a
  class answers with its methods (Flask-RESTful, Flask-RESTX, Flask-Smorest
  and Flask-AppBuilder, Flask's and aiohttp's own views), inherited methods
  too. Starlette, aiohttp, Tornado and Falcon, whose routes were not read at
  all, are; Pyramid's are what is left. A prefix the project keeps under a
  name, a constant or a setting (`prefix=settings.API_V1`), is looked up
  where it is kept.
- A route is read with the function that answers it, wherever that is
  written. Only one written where the route is registered was, so an Express
  controller in another file, a method of a class, or a handler in the hands
  of a wrapper (`asyncHandler(…)`) was never asked whether it checks the
  body, and its route was named with no more than the name the file calls it
  by. What such a handler leaves unchecked is reported where it is written.
- More of what checks a body is read as a check: a decorator that names a
  schema or a validation, a pydantic model made of the body whose refusal is
  caught, a yes-or-no question (`validator.isEmail`), a form asked through
  the view that keeps it (`self.form.is_valid()`).
- Work a wrapper does once and keeps (`once(…)`, `memoize(…)`) is not said
  to hold the server's thread for each request, as Python's `@lru_cache`
  was not.
- A route in each arm of a condition, on what two functions are handed, or
  by two classes is no longer reported as registered twice. A schema's
  `load` (Marshmallow) counts as a check of the body, a value named on the
  way (`:=`) is followed, and a handler several routes lead to is one thing
  to fix, not one for each route.
- A Python function that a web framework hands its request to, or that asks
  Tornado's handler for it, is known to answer one though no route that was
  read leads there. Such a function was believed only in a package where no
  route was read at all.
- What a name holds is followed through branches, loops and `try`, in both
  languages: `if x not in COLUMNS: x = "name"`, `limit = int(limit)` in a
  `try`, and a check of every item of a list are read as what they do, and a
  value counts as checked when it was found in any collection the code holds
  itself, whatever that is called.
- A query built from request data is reported at the line its text is
  written, not where it is run.
- Requests a Python project sends through a client it makes (a requests
  session, httpx, aiohttp) or through urllib are read too: for a timeout, and
  for where they go.
- What an entity of the graph is connected to is said a kind at a time, in
  words ("Imported by", 1,307), each kind a page of named entities, in the
  dashboard, the API, the CLI and MCP. The dashboard's page listed every
  relationship at once and named only those near by; MCP's `get_entity` and
  `explain_entity` also listed relationships between other entities as if
  they were its own, half of all they said on one project, to the model too.
- The first pages of a very large kind of connections (the files of a
  repository) come without reading all of it, and a list says "Loading 21–40 of
  45…" while its next page is on its way.
- MCP's `analyze_impact` and `trace_dependency` answer on a real project:
  they followed every way from one file to another, whose number explodes, and
  gave no answer in 40 seconds for a much-used file of a project of 1,200.
  Each file is visited once now (milliseconds), and `trace_dependency` gives
  the shortest chain by which one file depends on another.
- Every graph tool of MCP, and `graph --neighbors` of the CLI, takes an entity
  by what it is called: its path (`src/auth.ts`), its qualified name, its name
  when only one has it, or its id. They took an id alone, which had to be
  searched for first. A name several entities have is answered with those.
- `explain_entity` gives an answer for a much-used file: the model was never
  told how many responsibilities and risks are kept, and one more than that
  threw its whole answer away. Every limit an answer is held to is told to
  the model now, a list one item too long is cut, an answer that does not hold
  is asked for once more, and with none that holds the tool says what the
  graph knows.
- Searching for a file by its path finds that file first, before what is
  inside it.
- A number given to a CLI option (`--limit`, `--depth`, `--top`, `--timeout`,
  `--offset`) that is not one is refused; it was read as the default, or as
  no limit.
- Reading what surrounds an entity of the graph no longer holds the server on
  a large project: the nearest entities are read a distance at a time and
  reading stops at the limit, where everything within three relationships was
  read to keep 500 (1,020 ms to 21 ms on a graph of 285,000 entities, the same
  answer).
- What Recurrsive sends, to whom and when, and what its server keeps and for
  how long, on one page of the website ("Your data"), which a test holds to
  every outbound request and every stored table in the code. The product page
  and SECURITY.md each named two receivers and left out GitHub issues,
  webhooks and Slack. The documentation's tables are read as blocks on a
  phone, and their lines are drawn.
- An opportunity whose rule a new version no longer has is closed at the
  next analysis, saying so and which rule looks for the same thing now. It
  used to stay open for ever, counted by the gate and fixed by nothing. A
  gate or a suppression that names such a rule is told its replacement too.
- How long an analysis took says how much of it was the model's
  explanations, on every surface; the dashboard's average leaves them out,
  so runs that asked for them and runs that did not can be compared.
- Request input handed to a function of the project is followed into it
  before a query, a command or a page is said to be built from it: a helper
  that writes placeholders and keeps the values beside them, or picks a
  column from its own table, keeps the input out of the text, and the query
  is no longer reported. One that writes what it was handed still is.
- Each file's facts are kept between analyses and read again only when the
  file changes (a push to a large repository reads the files it changed).
- Known vulnerabilities of what the lockfiles install, when an analysis asks
  (`--vulnerabilities`, `vulnerabilities.lookup` in the project's
  configuration, an admin's setting on a server, `lookup_vulnerabilities` on
  the MCP tool, `vulnerabilities` on the GitHub Action). The names and
  versions in the lockfiles go to osv.dev and nothing else does; names under
  a scope the project's `.npmrc` keeps on another registry are never sent.
  Each vulnerable version is reported at the line that sets it, with how the
  project reaches the package (which sets the severity) and the first version
  that fixes all its advisories, itself checked with the database. Off by
  default; an analysis that did not ask does not count the rule among its
  rules, and a lookup that does not complete fails the gate.
- What the website, the README and the strategy promise is what was measured:
  precision is quoted from the one audit there is (39 of 41 judged findings
  true, for 13 rules), with what is an estimate and what has not
  been shown said next to it ("What has been shown, and what has not").
- The health index is a number, not a maturity level: reports, the API and
  MCP no longer label it or a dimension "initial" to "optimizing" (`level`
  is gone from the report's JSON and from `GET /api/v1/health-score`).
- Known vulnerabilities are looked up by the most specific choice made: a
  project's own (an admin's, under its settings), then the repository's
  configuration, then the workspace's setting. A repository that says
  `lookup: false` is no longer looked up because the workspace's setting is
  on, and a private repository the team cannot edit can be kept from it.
- The health index is judged over a project's size: its points are divided
  over the product code in units of 20,000 lines (at least 1), so a project
  of up to 20,000 lines keeps its number and a larger one is judged by how
  dense its findings are. Counted whole, three large codebases read 0 to 15
  whatever they fixed. Coverage gives `product_lines`, the health response
  `size`, and a score from before the size was counted is not compared with
  one divided over a larger size (`same_scale`).
- MCP prompts ask only for what the tools can answer: `cost_analysis`,
  `risk_assessment` and `security_review` are removed (they asked for cloud
  costs, likelihood matrices and compliance reviews the analysis has no data
  for), and `security_assessment` reports what the security rules found and
  says what they do not check. 11 prompts.
- Recurrsive calls itself "engineering intelligence for your codebase", not
  an "Engineering Intelligence Platform".
- A function without a name is measured for complexity too: an inline route
  handler, a command's action or a tool's callback is reported by what it is
  handed to ("callback of app.post('/orders') at line 12"). They were
  measured nowhere before. Recurrsive's own largest functions were of this
  kind and are split along their parts (the `analyze` and `graph` commands,
  MCP tool handlers, two server routes), with behaviour unchanged.
- An option written as nothing is not set: `max_tokens: undefined`, `null`
  or Python's `None`, and `timeout=None`, read as absent in every rule that
  asks whether an option is there. A limit that only one branch of a
  condition sets (`big ? 4096 : null`) is reported as such. What a spread
  adds is read when it is written in the call (`...(body ? { body } : {})`),
  so a request whose options are all written there is no longer skipped.
- The CLI gives up on a server that does not answer within 30 seconds and
  says so. It waited without limit before.
- Corrected: a known miss of the precision corpus counted as caught when any
  rule had a finding near it. It counts now only when a rule about that
  problem reports it. By that measure the earlier figures were 0 and 1 of 8,
  not 4 and 5; with the changes above 5 of 8 are caught.
- Precision is now stated as measured on code the rules had never run on:
  on three public projects an AI reviewer (not a person) judged a sample of
  116 findings, 49 true, 26 false and 41 debatable. The earlier "39 of 41"
  was the figure after the rules had been corrected on the audited findings
  (39 of 66 when first reviewed) and is now called that.
  `scripts/precision-sample.mjs` draws a sample from a repository,
  `scripts/precision-record.mjs` records its labels, and
  `scripts/precision.mjs` reports each audit as first labelled and as it
  stands.
- Corrected on those reviews, each at its mechanism: files a project's own
  linter is told to skip (Biome's configuration, `.eslintignore`) are not
  reported on, and what they import still counts as used; one thing exported
  under two names is used when either is; a variable the repository sets
  itself (a Next.js `env` block, a bundler's `define`, an assignment in
  shipped code) is not an undocumented environment variable; HTML put into
  a page is reported only when it is not text written in the file; a model
  call the SDK traces is observed; a package with JSX uses `react`; code in
  a dot-directory is a tool's configuration.
- A finding's confidence is no longer its rule author's estimate alone: for
  rules whose findings reviewers have judged, the estimate is brought to
  what they judged, and the finding says so. `GET /api/v1/rules` gives
  `stated_precision` and `judged` beside `precision`.
- The JSX runtime a package uses is read from its tsconfig or jsconfig
  (`jsxImportSource`), `react` by default. A variable a Dockerfile's shipped
  image or a Compose file sets is not reported as undocumented; container
  and Compose files named for tests count as tests.
- Recurrsive is a product of DATA C: the website's footer, `LICENSE` and the
  packages say so.
- Dashboard: each page names its browser tab; an opportunity opened beside
  the list is in the address and can be linked or reopened with Back; a page
  your role cannot open says who can; failed requests say what they mean and
  offer Retry only when it can help; disabled buttons look disabled; one
  logo; neutral loading, error and not-found screens.
- `scripts/ui-sweep.mjs`: every page in a real browser at two widths, with
  accessibility, layout, console and request checks.
- Dashboard, a project's overview in the order of the job: what was
  analysed and at which commit, the gate, what to do next (the ones failing
  the gate marked), what changed since the analysis before (fixes verified,
  regressions, findings gone without a decision), then the health and the
  details. An opportunity's decision is a bar at its top: one click to accept
  or to move it on, a short form to reject (false positive, or not worth
  doing), and the reason a fix made without accepting first is not counted.
  Findings are listed the most severe first on every surface (API, MCP),
  each with its file and line and a link to the opportunity it is decided
  through. On a phone an opportunity opens on its own page. Successful runs
  name the commit they analysed (`GET /api/v1/analysis/history`).
- Dashboard, the workspace: analyzers and rules are switched on the Rules
  page, each switch taking effect at once; every role is described where it
  is chosen, and role changes, disabling and deleting a user are confirmed
  with what they do; the audit trail lists changes as sentences, filtered by
  person (`kind` on `GET /api/v1/audit`); every empty state says why and what
  to do; the header's bell, which showed the server's delivery log, is
  removed.
- A rule that reads the git history and ran on one shorter than its window
  (a shallow clone) is said to have run on part of it (`evidence_partial` in
  coverage): what it found counts, what it did not find was not checked, the
  gate notes it, and its opportunities are never closed as no longer
  detected by its silence.
- One spelling, US English, as the commands and the API already are:
  "analyzed", "organization", "catalog". A push delivery's result is
  `analyzed`. A test keeps it so.
- Dashboard: the single sign-on form shows the addresses to enter at the
  identity provider as the provider id is typed
  (`GET /api/v1/sso/service-provider/:id`); schedules offer the usual times
  by name; a project's pages are grouped by what they are for.
- One mark, the bolt on the brand gradient, is the tab icon and the header
  logo of the dashboard and the website (the website had no icon). The
  overview's counts of findings link to the findings, filtered.
- Opportunities with effort formulas; impact quantified only from evidence,
  "not quantified" otherwise.
- The outcome loop: decisions carry over between analyses; a tracked fix is
  verified when its findings are gone on re-analysis; regressions reopen;
  findings that disappear without a tracked change are archived as "no longer
  detected", not counted as fixes.
- Backups while the server runs: once a day by default the server writes a
  consistent snapshot of its store and of every project's knowledge graph
  (SQLite's online backup, each copy checked), keeps the newest 7, and an
  admin takes one at any moment (`POST /api/v1/backups`, or Workspace
  settings in the dashboard, which also lists them). `BACKUP_DIR`,
  `BACKUP_EVERY_HOURS` and `BACKUP_KEEP` change where, how often and how many.
- One gate on every surface: whether a project may be said to pass, read from
  its open opportunities. One at or above the failing threshold fails it
  (`high` by default), one at or above the warning threshold warns (`medium`),
  and a verified fix or a recorded decision clears it. `analyze --gate` and
  `recurrsive gate` exit with it (code 2), `GET /api/v1/gate`, MCP
  (`check_gate`, `get_gate`), the project's Overview and every report say the
  same. A repository keeps its own thresholds under `gate` in its
  configuration, for the project and for any category or rule; a key the
  schema does not know is an error. It replaces `--fail-on` as it was (it
  looked at findings, so a decision could not clear it; the flag now sets the
  gate's threshold for one run) and the policy report.
- Every opportunity shows where it ranks among the open ones and what its
  priority is made of: the severity of each problem its findings carry ×
  confidence ÷ effort hours, with its own numbers (API `ranking`, dashboard, CLI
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
- The model is shown the whole construct a rule found (the call with all its
  arguments, the function, the import, the dependency's line, or the file),
  not nine lines around its first line, and rules point at the line that holds
  the evidence: the import that joins a cycle, the line that declares a
  dependency. Measured with the real model on two repositories: readings that
  were "unclear" fell from 16 of 90 to 2 of 95, and two independent readings
  now give the same verdict for every location.
- Debate on verdicts: a verdict worth more evidence (a dismissal, an
  "unclear", a confirmation of a critical or high finding; at most 24 per
  analysis, in rank order) is checked against more of the repository than its
  first reading saw. Each round adds evidence: first, chosen by rule, the
  definitions of the names the code uses (resolved as the language does: the
  function around the line, then the module a named import brings) and the
  other places that name what the line names (a package, a route, a key),
  saying so when there are none; then what the debaters ask to see. A
  challenger tries to prove the verdict wrong and the holder answers; a rule
  decides: only arguments that cite a line shown, with words copied from it,
  count; a conceded challenge changes the verdict, two grounded readings that
  still disagree leave it "unclear", a failed exchange leaves the first
  reading. Measured on two repositories with the real model: on chatbot-ui 7
  of 7 "unclear" verdicts settled (five unused packages confirmed, one
  dependency a library loads found to be a false positive in the second
  round, one click handler confirmed in the third), each checked right against
  the code, the same in a second run, for $0.35–0.39 and 32–42 s; on private project B
  16 verdicts upheld for $0.20–0.22 and 10 s. Every surface shows how each
  debated verdict ended, its first reading and each round with the lines it
  cites (dashboard, API, MCP, Markdown, HTML and JSON reports); debates are
  kept while their evidence is unchanged and dropped when the code they read
  changes.
- A finding made from the git history shows the commits it was made from:
  the rule attaches the commits it counted (the newest twelve, with how many
  there were; day, id, subject, whether it was read as a fix; never an
  author, and a subject without the credentials or e-mail addresses it may
  hold) as `historical` evidence. The dashboard lists them under the
  finding's evidence; the Markdown, HTML and JSON reports, the CLI and MCP
  write the same lines; and the model is given them for the files it reads,
  so its verdict says whether the commits are what the rule took them for
  and its summary what they have in common. Before, it was shown the top of
  the file and nothing of its history.
- A verdict is a reading against what the rule says is at stake, with one
  definition for the first reader and both sides of a debate: confirmed when
  the code does what the rule describes and the harm can happen there, likely
  a false positive when it does not or when nothing is at stake at that
  location. What the verdicts are worth is measured
  (`scripts/reasoning-eval.mjs` on `evaluation/reasoning/cases.json`: the
  rules' findings at the 88 labelled locations of the precision corpus,
  frozen): the model dismissed none of 37 real problems and none of 22
  debatable ones, and caught 14 of 26 false alarms (12 of 26 when it judged
  by the rule's pattern alone).
- The model's reading from the CLI: `recurrsive analyze --explain` runs the
  one reasoning step the server and MCP run (`RECURRSIVE_LLM_API_KEY`):
  explanations with a verdict on each location read, the debate, the brief.
  They are kept with the results, shown by `opportunities --detail` and in
  every report format, asked again only for what changed, and dropped for
  code that changed on any later run. Without the flag no model is asked.
- "Model output parsed as JSON without schema validation" follows the
  answer: a model call is flagged when its own answer reaches `JSON.parse`
  (through the names that hold it, loops and callbacks over it, a stream's
  chunks added up), not when it shares a function with a `JSON.parse` of
  something else. Found by the model's reading in production: a streamed
  completion handed straight to the client had been flagged because its
  function parsed another call's tool arguments.
- A finding made from the history says "in the year before the analysed
  commit" instead of the window's start date, and a hotspot no longer quotes
  the repository's commit count: its words change when its file's history
  does, not with every commit elsewhere, so the model's reading of it is
  kept instead of paid for again.
- Search finds a word inside a name: `analysis` finds `runAnalysis`, `auth`
  finds `useAuth`. The graph's index saw an identifier as one word and found
  only the names that began with the term; on Recurrsive's own graph it missed
  16 of the 45 entities with "analysis" in their name, 20 of 64 for "auth",
  5 of 10 for "entities". It is now an index on trigrams, any case, and one
  function for every surface (API `/graph/search` and `/search`, dashboard,
  CLI `search` and `graph --search`, MCP `search_graph` and `query_graph`),
  ranked by a rule that gives the same list on every run: a name that is the
  query, more of its terms in the name, a name that begins with it, the
  shorter name. The server's search across an analysis looked at the first 50
  entities of each type only; it searches all of them.
- The graph is listed a page at a time (`GET /api/v1/graph/entities` and
  `/graph/relationships`: `limit`, `offset`, `type`, and `total`). Listing
  relationships ran one query per entity of the graph (3,154 queries and
  124 ms for a page of 50 on Recurrsive's own graph of 3,143 entities); it is
  two queries (0.2 ms). The dashboard's system map says how many entities
  there are beyond the 100 it lists.
- One snapshot file: the server, the CLI and MCP export and import the graph
  through one definition, so a file one wrote is a file each imports, checked
  the same way (every record against the graph's schema, at most 200,000
  entities and relationships, written whole or not at all). The CLI's import
  checked nothing and wrote record by record; its export had no relationship
  counts.
- The graph's schema is brought up to date when a graph file is opened, by
  migrations applied once, in order, each in a transaction of its own. A
  graph written by an earlier build gets the new search index, filled from
  the entities it holds.
- A rule for code nothing uses (`architecture.unused-export`, TypeScript and
  JavaScript): a function or class a module exports that no product code
  imports, followed through re-exports and workspace packages, and that the
  module itself does not use; "only tests use it" is said. Recurrsive had
  missed such code in its own repository (a second way to run analyzers that
  nothing called), which was removed by hand; the rule finds it at that
  commit, and 32 more in 14 files today. On the labelled corpus: 50 of 50
  hits true (15 in chatbot-ui, 35 in this repository at a pinned commit), 12
  of 12 on a private repository, none on express. It stays silent where it
  cannot know (a module nothing imports, files a framework loads by their
  place, a published package's exports, single-file components). A `require`
  or a dynamic import that says what it takes (`(await import('x')).run`,
  `const { a } = require('x')`) is read by name, so a test that loads a
  module that way no longer counts as using all of it.
- The same rule reports a whole module no product code imports, with what
  it exports: it had been silent there, and so missed three barrels of this
  repository that nothing imported (one was deleted by hand). It stays
  silent where something runs or loads the file without importing it: the
  engine now records the files a manifest script, a container or CI
  command, a tool's configuration or a path in code names. On the labelled
  corpus the rule's 80 hits are all true (27 of the new kind in chatbot-ui,
  21 of them UI-kit components nothing uses; 3 here at a pinned commit);
  none on a private repository, whose 19 never-imported files are all
  scripts and entry points.
- The 32 exports that rule found in this repository are removed, with the
  tests that existed only for them: among them `retry`, `LRUCache`, the
  whole of core's `utils/validation.ts`, seven terminal helpers of the CLI,
  and `createReadOnlyGraphClient`, which returned the same writable client.
  Every name a package README lists as an export is now held to the
  package's real exports by a test.
- Each service says which commit it was built from: the server at `/health`,
  the dashboard and the website in an `x-recurrsive-commit` header, from the
  `GIT_SHA` build argument of their images. `scripts/deployed.mjs` compares
  the three with the commit they should run, and can wait for a deploy.
- The dashboard shows a name written in backticks as code (an export, a
  command, a path), where it showed the backticks.
- The brief of an analysis is written from the model's first answer. On
  projects with more than a few opportunities every first answer had been
  rejected by the figure guard, because the model added health points
  together to say what would move the index most; the second answer was
  accepted at twice the tokens, and one failed in production. The input now
  gives, with each opportunity, the index the analysis would have without
  its findings, computed by the engine. Measured with the real model on two
  projects: 0 of 8 first answers accepted before, 8 of 8 after.
- An outcome compares two analyses made by the same rule. Each opportunity
  keeps what its rule said it detects; where that changed between two runs,
  what the rule finds is reopened without being called a regression, what
  it no longer finds is not counted as a fix, and no progress is recorded.
  (Found in production on this repository: an opportunity validated at
  32 → 0 was recorded as "regressed 0 → 2" when its rule learned to report
  whole modules. No code had regressed.)
- An opportunity with six findings states all six, where it stated five and
  "…and 1 more".
- An opportunity's problem is shown as what it is, one statement per
  finding: a list on its page in the dashboard, in the HTML and Markdown
  reports, in the CLI's detail and in the MCP tools, where the statements
  had been run together into one paragraph.
- SARIF 2.1.0 validated against the OASIS schema; `--fail-on` for CI gating.
- One health index for every surface (server, dashboard, CLI, MCP), with its
  formula stated: severity points, 100 × e^(−points/200), for comparing a
  project with itself over time.
- What an analysis checked is recorded with it and said wherever a number
  computed from its findings is shown (API `coverage`, dashboard, CLI, MCP,
  exports): the rules that ran of all of them, analyzers that failed and why,
  analyzers left out, rules turned off. A health dimension none of whose rules
  ran is "not measured", never 100; `analyze --fail-on` exits 2 when an
  analyzer failed, since nothing may be concluded from its silence.
- One report of an analysis, in Markdown, HTML, JSON and SARIF, for every
  surface: the CLI (`analyze` writes it, `report` prints it to standard
  output and nothing else), the server (`GET /api/v1/reports/:format`,
  Markdown and SARIF exports, schedules) and MCP (`recurrsive://report/latest`,
  `health/latest`, `opportunities/top`). It states the project, commit and
  analysis time; the health index with the engine's level and formula; what
  the analysis checked; findings; the brief; and the open opportunities in
  rank order with their priority breakdown, locations, impact, effort,
  evidence and explanation. Closed opportunities are counted apart, never
  listed or counted as open (SARIF did; every other format did not). Three
  renderers with three health label schemes were replaced by one; the same
  analysis gives the same text everywhere, which the tests compare.

### Server and dashboard

- A project's history reaches back years. Of its runs the newest 100 are kept
  as they are and, of those before, the last completed one of each week, for
  ten years; before, the 101st run was gone, which in a project analyzed on
  every push is a matter of days. What was verified is kept for each project
  on its own (5,000 outcomes); before, all projects shared one list of 10,000,
  so a busy one could push out another's. The timeline shows the project month
  by month: its health and open opportunities at the end of each, the fixes
  verified in it, what came back, and the median time from an opportunity's
  first report to its verified fix (`GET /api/v1/timeline/months`, and
  `months` in MCP's `get_timeline`, whose `completed_analyses` is
  now `runs_on_record`: the runs that are kept, no longer all there were). A month in which Recurrsive itself
  changed says so. Long lists of runs and events are shown a page at a time.
- Deleting a project deletes its run history. A second copy of it was kept
  under the project's ID, which nothing read and a deletion left behind; it is
  no longer written, and copies already there are removed when the server
  starts. A history the store cannot read at that moment fails the request;
  before, it was taken for an empty one, and the next analysis would have been
  saved over it. MCP's `compare_analysis_runs` counts what was verified between two
  runs whether or not the runs in between are still kept.
- The knowledge graph as one file, from the system map. The dashboard's
  system map offers the whole graph of the selected project in two formats:
  JSON (every entity and relationship as the graph holds them) and GraphML,
  which graph tools read (Gephi, yEd, Cytoscape, NetworkX): a node for each
  entity with its name, type, qualified name and file, an edge for each
  relationship with its type. `recurrsive graph --export <file>` writes the
  same file from a local analysis (GraphML by the file's extension or
  `--format graphml`). It is written as it is read, a piece at a time, so a
  graph of any size takes little memory; and the server reads graphs on
  threads of their own, so a search of a very large one keeps nobody else
  waiting. The button on the history page that said "Export
  current analysis" and gave the graph alone is gone.
- A schedule is edited where it is listed. The Schedules page opens a
  schedule in the form that made it: its name, its time, every format it
  writes (a schedule may write several; the form showed one), and whether it
  re-analyzes first. Its project stays, since its runs are reports of that
  project, and so do its runs and their files, which deleting and re-creating
  it lost. A paused schedule that is resumed runs at its next time, not for
  the times it was paused through.
- The server's start says where every route is described
  (`/api/v1/openapi.json`, generated from what is registered) instead of
  listing fourteen of them by hand, one of which did not exist.
- The website's CLI reference says which commands are local and which work
  against a server by the CLI's own word: `change`, which reads the working
  tree, was listed under the server's.
- Several repositories per server: each project keeps its own results,
  decisions, outcomes, history and knowledge graph. A request names its
  project (`?project=`, the CLI's `--project`, MCP's `RECURRSIVE_PROJECT`);
  a server with several refuses one that names none, so what it reads never
  switches because another project was analysed. The dashboard has two
  levels: the workspace, and each project on its own pages
  (`/projects/<slug>/…`) with a breadcrumb that switches project.
- Private repositories by URL: per-host read-only tokens, encrypted, scoped to
  their host, never shown again.
- A project stays current by itself: every 15 minutes the server looks whether
  its code has moved, at any git host and with nothing set up there, and
  analyzes again what is out of date: code that moved, results of a different
  version of Recurrsive, answers about known vulnerabilities a day old. Only
  when nobody's analysis runs or waits, and with a rest after each in
  proportion to what it took. On by default; an admin turns it off, and a
  project can choose for itself.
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
- Sign-in limits password guessing: failed attempts are counted per account
  and address, per account and per address over 15 minutes, and past a limit
  the answer is 429 with `Retry-After`. An unknown username costs the same
  password hash as a wrong password, so timing does not tell which exist.
- Account rules the server keeps: one email one account, whatever its case;
  a conflict is a 409 that says why; the only active admin cannot be demoted,
  disabled or deleted, and nobody lowers or deletes their own account; an
  account that signs in through SSO has no password; an SSO sign-in never
  takes over or doubles a password account; deleting an account ends its
  sessions, revokes its API keys and frees its username and email.
- Single sign-on works from the browser: the login page offers each configured
  SAML provider, and a verified assertion signs the person in to the
  dashboard (a one-time code, valid for a minute and only for the browser that
  started, becomes the session in the dashboard's HttpOnly cookie). A sign-in
  that does not complete returns to the login page with the reason. The SSO
  page shows the addresses to enter at the identity provider and says what the
  server still lacks; the email, names and groups are read under the names
  identity providers use by default; groups map to roles, and a role an admin
  set is not put back to the default at the next sign-in.
- A batch analyses projects, not only server directories: each entry is a
  project (its slug or ID), a git URL or a directory on the server, chosen
  from the list of projects in the dashboard. Each row links to its project
  and shows how many findings and opportunities its analysis found.
- The audit trail keeps changes and reads apart (`AUDIT_MAX_EVENTS`,
  `AUDIT_MAX_READS`), so opening pages never pushes who-changed-what out.
- Actions that cannot be undone take two presses in the dashboard, saying what
  is lost: deleting a webhook, a schedule or an SSO provider, revoking an
  invite, removing a repository token or a metrics source, replacing or
  turning off the push secret, signing out other sessions.
- Live updates: while the dashboard's header says "Live", pages update on
  their own when an analysis starts, finishes or fails (started by a person, a
  schedule, a push or a batch) and when anyone makes a decision on an
  opportunity; the sidebar's count of open opportunities follows. One
  connection per browser tab, opened again after a drop for as long as the
  page is open; "Offline" says a reload is needed to see what changed
  elsewhere. Before, the connection only lit the indicator and no page read
  from it.
- The event stream (`/ws`) is opened with a one-time ticket
  (`POST /api/v1/auth/ws-ticket`, 30 seconds, one socket) instead of a session
  token in the address: the session is no longer handed to the page's scripts
  or written into a proxy's log. The stream ends within half a minute of the
  session, API key or account behind it ending. It is one-way: the
  `subscribe` and `ping` messages, which changed nothing, are gone, and the
  first message is `connected`.
- Every request counts toward the rate limit: one carrying an
  `Upgrade: websocket` header used to be exempt, whatever it asked for.
- The rate limit counts a signed-in request by its account
  (`RATE_LIMIT_USER_MAX`, 600 a minute by default) and any other by its
  address (`RATE_LIMIT_MAX`, 100). Before, everyone behind one address shared
  100 requests a minute, signed in or not: a few people in one office, each
  with a project page open, could spend it. The dashboard paces its own
  re-reading: one read for a burst of events, one every three seconds while
  they keep coming, none in a tab nobody is looking at.
- A CLI command that could not do what was asked exits with 1: an
  opportunity that does not exist (`opportunities --detail`), an export
  format it does not write, a snapshot file that is missing, is not JSON or
  is not a snapshot, an empty knowledge graph to export, and `opportunities`
  without any analysis output. They used to print the error and exit 0, so a
  script could not tell. `opportunities --json` prints the list (with
  `--filter`, `--status`, `--top`) and each one's rank.
- The website lives at `recurrsive.com`: its sitemap, robots file, social
  preview and the canonical link of every page name that address, written in
  one file; `www.` redirects to it. (They named a domain that was never
  registered.)
- Behind a CDN: `TRUST_PROXY` as a list (the private network and the CDN's
  ranges) records each visitor's own address, where a hop count made every
  visitor the CDN; the website's pages say `no-transform`, so a CDN that adds
  its own script to pages (Cloudflare's analytics) leaves them alone. Found
  and verified on the product's own deployment; docs/DEPLOYMENT.md, "Behind a
  CDN".
- Security headers on the dashboard and the website, which had none beyond
  framing and sniffing: the dashboard's pages carry a Content-Security-Policy
  with a per-response nonce (only scripts that carry it run; the page reaches
  only the dashboard and the server's event stream), the website a policy that
  keeps everything on its own origin, and both say
  `Strict-Transport-Security` over https. The server's covers its own host
  only, like theirs.
- The website no longer asks Google for its fonts on every visit: they are
  downloaded when the site is built and served by the site. Visiting it
  contacts nobody else.
- On a phone, the notifications panel opens within the screen (it started 18
  px left of it), and the project switch in the header shortens instead of
  running under the buttons beside it.

### Open source

- Publishing to npm is prepared, and nothing is published yet
  (docs/RELEASING.md): the nine packages of the workspace that are not
  `private` are the release, `@recurrsive/cli` and `@recurrsive/mcp` and the
  seven libraries they are built from, at one version. `scripts/packages.mjs
  check` holds them to one rule on every pull request, down to installing the
  tarballs with npm outside the workspace and comparing the installed CLI and
  MCP server with the builds the tests ran; `release.yml` publishes a GitHub
  release's packages with provenance. It waits for the owner's npm
  organisation and token.
- Recurrsive runs from an image, for a person with Docker and neither Node nor
  pnpm: `docker/Dockerfile.package` builds the CLI or the MCP server, the
  repository to work on is mounted at `/repo`, and the container runs as
  whoever owns it, so what it writes is theirs. `scripts/images.mjs check`
  holds the images to one rule as a person runs them: they answer as the
  checkout's builds do (the comparison the npm packages keep), a stranger to
  the repository is refused in words, and an interrupted container stops. CI
  does it on amd64 and arm64 for every pull request and rehearses publishing
  to a registry of its own; from `main` it publishes to GitHub's container
  registry. Nothing is published yet (docs/RELEASING.md).
- Everything in the repository is and stays Apache-2.0, SAML SSO and the audit
  trail included; no feature is held back for a paid plan (docs/STRATEGY.md).
  The server's `ENABLE_ENTERPRISE` switch, which could turn SSO off as a
  "tier", is removed: the SSO routes are always registered (admin-only, and
  inactive until an admin configures a provider).
- The EasyPanel template defaults to Claude (`RECURRSIVE_LLM_PROVIDER=anthropic`),
  as the documentation says.

### Fixed

- A file an analysis could not read is named, with why, wherever the analysis
  says what it checked: the API (`coverage.unreadable`), the dashboard, MCP and
  the report. Only the CLI did; the server counted such files and logged how
  many. The first 50 are kept by name with each run, and all are counted.
- A source file with a NUL among its text is read. Git calls such a file
  binary, and so did the inventory: two TypeScript files of a real project
  that write a separator as the character itself were passed over as if they
  were pictures. A file named as code is code when its bytes are text, and an
  asset when they are not (a video ends in `.ts` too). Code left unread for
  its size or its encoding is named with why.
- A dependency is not called unused when the project names it otherwise than
  by importing it: in a stylesheet (`@plugin "tailwind-scrollbar"`), in a
  tool's configuration, by a path into `node_modules`, or by the name a
  bundler's plugin gives to what it holds (`~icons/lucide/x`).
- What the CLI prints to a file or a pipe is plain text. It wrote terminal
  color codes wherever it printed unless `NO_COLOR` was set, so a redirected
  `recurrsive gate` was full of them. Color is now for a terminal that shows
  it, and `FORCE_COLOR` turns it on for a log that renders it.
- `recurrsive analyze` finds out that it may not write where the analysis is
  kept before it reads the project, not after; and the CLI says what the
  machine refuses (a directory that may not be written, a full disk) in words,
  naming the place and what to do. It printed a stack trace, which is kept for
  a defect of its own.
- What the history rules report is still going on. "Files that keep needing
  fixes" counted fix commits over the year before the analyzed commit,
  whenever they were made: on Recurrsive's own repository three of the six
  files it named had not been fixed for more than five months, and on five
  repositories with history 19 of the 50 files it reported had no fix in
  the last 90 days (two of them none for ten months). A file is now
  reported when it was fixed that often and at least once in the last 90
  days before the analyzed commit, and the finding says how many of its
  fixes are that recent ("11 fix commits among its 79 commits in the year
  before the analyzed commit, 3 of them in the last 90 days"). The same
  holds for the two other rules that say something keeps happening: a
  hotspot changed in the last 90 days, and two files that change together
  did so in them (on the same histories, 28 of 57 pairs had not). One
  definition of recent, which the rule about code only one person changes
  already used for an author who has moved on. Each finding's plan says
  when it stops being reported: once 90 days pass without a new one.
- The script of Vue, Svelte and Astro components is read, and every rule
  knows where code runs. A component's code (a Vue or Svelte component's
  script elements, an Astro component's frontmatter and script elements) is
  read at its lines in the component's file: what it imports is joined, and
  the rules that read code report in it at the line a person opens. Its
  markup and styles are not read: the three rules that read markup name
  every component as a file they did not judge, and the size an analysis is
  measured over counts a component's code lines alone. With components read,
  the rule for exports nothing uses runs in SvelteKit and Astro projects (a
  component uses what it imports, and exports nothing a module is said not
  to use); in a package built with a tool that imports names by itself
  (Nuxt, unplugin-auto-import), or one that holds MDX or Marko files, it
  names the files it could not judge, where it used to say nothing.
  Where code runs was a guess from a package's dependencies, and the guess
  took every Nuxt, SvelteKit, Astro and Remix application for browser code:
  their server routes were passed over by the rules for server-side request
  forgery, privileged queries and blocking calls, and a call without a
  timeout in one weighed as a browser's. Now the place says it where it can
  (a component's script elements are the browser's and Astro's frontmatter
  the server's; `'use client'` and `'use server'`; a file named `.client.`
  or `.server.`), a module that says nothing is the browser's when only
  browser code loads it, and a package that answers requests is a server's:
  one test, the same that says whether a package serves requests. A `fetch`
  of a path with no host is a browser's call wherever it is written. What
  several rules could not judge for the same reason is said once in the
  coverage sentence, not once per rule. A sentence that names what is read
  says "TypeScript, JavaScript and Python, and the script of Vue, Svelte
  and Astro components".
- What a first run says, each number saying what it is of. A person's first
  commands on the sample app read "51 rules" beside a README that says 52,
  "opportunities: 7" in a list of 29 opportunities, "Severity: CRITICAL" above
  "Risk: low", and a security score of 33 beside an index of 66. Now: the rule
  that was no part of the analysis is named beside the count, with why and how
  to ask for it ("1 more rule was no part of this analysis (the lookup of
  known vulnerabilities was not asked for): dependency.known-vulnerability",
  then `--vulnerabilities`), in the CLI's summary and `health`, in every
  report, and in the API's coverage (`not_asked`). The three kinds of
  opportunity are a risk, debt and an improvement wherever a person reads
  them (the CLI, the report, MCP, the dashboard); the stored word for the
  third stays `opportunity`. The risk shown with an opportunity is labelled
  as the fix's ("Fix risk", "Risk of the Fix"), the severity being the
  problem's. The explanation of the health index says the dimension scores'
  own formula too, and that the two are not on one scale. `recurrsive change`
  outside a git repository, or in one with no commit, says so in words
  instead of printing git's error.
- TypeScript and JavaScript read as projects write them. Routes that were
  missed are read: Express's `router.route('/books').get(…).post(…)`, routes
  chained on a router where it is made (`new Hono().get(…).post(…)`), Hono's
  `app.on(methods, paths, handler)`, Fastify's `post('/items', { schema,
  handler })`, and a route given a name before its path (`router.get('user',
  '/users/:id', …)`). Routes that were invented are not: a client a package
  made (`const api = axios.create(…)`, `api.post('/events', event)`) asks
  another server whatever it is called, and a file under `server/routes` is
  Nuxt's route only in a project built with Nuxt (a place is a framework's
  convention where a manifest above the file declares the framework). A
  module that answers several methods is read once for each handler: GET's
  check of its query no longer says POST's body is checked, and POST's body
  is no longer GET's. Two versions of one NestJS path (`@Version`) are two
  routes, not one registered twice, each named with its version wherever a
  route is named (`GET /cats (version 2)`), and a pipe on the method or the
  controller (`@UsePipes`) checks its input. A word is no longer taken for
  a check: `Date.parse`, `path.parse` and `marked.parse` read a format,
  `invalidateCache` and `revalidatePath` clear a cache, and
  `assertSignedIn(req)` says who asks, not what was sent. Imports: a bare
  specifier is looked for under a `baseUrl` the configuration sets, and
  `'.'`, `'..'` and `'./lib/'` are a directory's index, never the file
  beside it of the same name. Roles: `test-utils`, `setupTests` and a
  runner's setup file are test code; a directory called `spec` that holds
  no test (a specification's code) is the product's; a generator that
  holds the banner it writes in a string is source, where the banner in a
  comment, or in the text a Python module starts with, says generated. A
  Poetry section is read to its end (a dependency with a capital Z in its
  name cut it short).
- Reading TypeScript, JavaScript and a project's own files ends too, and a
  file that cannot be read no longer ends the analysis. The same review,
  made of the TypeScript reader, built seven small files that each ended a
  whole analysis (a `package.json` that holds `null`, a `tsconfig.json` of
  nested arrays, a Compose file with an object where a value goes), one
  that left the parser in a state in which the next file's routes were lost
  without a word, files read on one run and not on the next, and two dozen
  that held the reader for seconds to minutes. Everything that reads a
  file's content now does it through one guarded reader: when the reader
  throws, or the file holds it longer than a file of its size is given
  (three seconds, and ten more for each megabyte), the file is listed among
  what was not read, with why, and the rest of the repository is read; the
  parsers are put back as they were after a file they did not finish. On a
  machine busy with other work the clock ran out on a file that reads in
  half a second, and an analysis lost its routes: a file the time runs out
  on is read once more with eight times the time, up to two minutes of such
  readings in one analysis. Code
  nested deeper than 500 levels and a configuration nested deeper than 100
  are refused, the same way on every run and every thread (none of 10,663
  files of 26 real projects is). A project is read to have at most 50,000
  routes. What grew by the square or doubled is read once: a boundary
  directive past thirty comments (29 s, now 14 ms), a type made of the same
  type twice (twenty-two levels: 13 s, now 2 ms), a file of ten thousand
  calls (72 s, now 0.1 s), a module of forty thousand exports (46 s to
  read and 44 s to join, now under a second each), twenty thousand routes
  held against an API description of as many (26 s, now 1.3 s). A path
  pattern with more than three `**` in a linter's ignore file is not
  applied (ten of them and one deep file took 56 s), and in
  `.recurrsiveignore` it is said to be invalid. Two more rules hold in
  every source of the product: no list a map keeps is rebuilt to add to it
  (`addUnder`), and no pattern that reads line by line starts a line with
  white space that also takes line breaks.
- A handler that hands the request's body to a function of the project is
  read with that function. `return submit(review, await request.json())`
  was reported as taking a body nothing checks, though `submit` begins with
  a schema's check of the parameter the body arrives in. Every named
  function now says which of its parameters its code checks, a handler says
  what it hands its body to and where in the arguments, and the rule follows
  the call as the call graph follows any: one call from the handler, and no
  further. A body handed in as a property of an object
  (`receive({ secret, body })`) is checked when the function's checks are
  made through that property, not through another.
- An import written with a name the project defines is joined to the file
  it names, whatever defined the name. Only a tsconfig's `paths` were read.
  A package.json's `imports` (Node's own names, `#app/*`) and the names a
  framework defines in every project built with it (SvelteKit's `$lib`,
  Nuxt's `~`, `~~`, `#shared` and `#server`) are read the same way now, so
  such imports are in the import graph and what they use is in use: on a
  project that names its own code `#app/…`, none of 344 imports was joined
  and 52 exports were reported as used by nothing, 38 of them wrongly. A
  specifier no package can be called by (`~~/x`, `#app/x`, `virtual:pwa`)
  is never reported as a package the manifest does not declare. The files
  React Router, Remix and SolidStart start from by their place (`app/root`,
  `app/routes`, the entries; `src/app`, `src/entry-server`) are in use
  though nothing imports them.
- Reading a repository ends, whatever the repository holds, and what was
  not read is said. An analysis reads code nobody here wrote, on a server
  where other analyses wait behind it. A review of the Python and Django
  readers, made by a reader that was given the code and not what was
  thought of it, built inputs that held an analysis for minutes, ended it
  with "Maximum call stack size exceeded", or were read wrongly. Each reader
  now has a bound and says when it reaches one (the file, or the URL
  configuration, is listed among what was not read): the parser has two
  seconds for a Python file and eight more for each megabyte; code nested
  deeper than 1,000 levels is refused, the same way every time; a
  repository's URL configurations are read into at most 50,000 routes. A
  name is followed once however many names lead to it (sixty names that
  each wrap the next one twice: 3 ms, where twenty-two took 7.8 s and each
  two more took four times longer), and the patterns the readers match text
  with take time in proportion to the text (a body handed from name to name
  3,000 times: 0.1 s, where it had not ended after 90 s). A repository with
  more than about 120,000 imports, routes or findings no longer ends its
  analysis: no source of the product spreads a list into a call
  (`appendAll`, `largest`). On the server, a job on a worker thread has as
  long as `RECURRSIVE_MAX_JOB_MINUTES` gives it (default 30), then is
  stopped and recorded as failed with that reason, so the analyses waiting
  behind it have their turn.
- The same analysis lists its files, routes and findings in the same order
  on every machine. Text was ordered by the language the process runs in,
  and a Czech one sorts "ch" after "h"; every list an analysis makes is now
  ordered one way (`inTextOrder`), and a test reads every source for a sort
  that is not.
- Django and Python read more closely. A class written first among a
  view's bases (a mixin, with no base of its own) answers before the
  framework's class does; another module's class is not taken for the
  framework's one a module imports under the same name; `@api_view` given
  its methods by name is read; a router nested in another
  (drf-nested-routers) has its routes under its parent's prefix and object;
  the arms of one `if`, and two regular expressions that read as one path,
  are not a route registered twice. A package kept in a sources directory
  (`src/shop`) is found from the tests and scripts that import it. `if not
  TYPE_CHECKING:` is read with its `else`. A file is a test when the
  project's own pytest settings (`python_files`) say its runner collects
  it, and `*_tests.py` beside `test_*.py`. A FastAPI parameter that is any
  object at all (`payload: dict`) is a body taken as it came, one whose
  values have a type (`dict[str, float]`) is checked by the framework, and
  a model another parameter is filled with (`= Depends(...)`) says nothing
  of the body; Flask's `request.files` and `request.values` are read.
- The routes of Nuxt, Astro, Remix, React Router, SvelteKit and SolidStart
  are read. Each names a route by where its file is, as Next.js does; a
  project that answered its requests with Nuxt, Astro or Remix was told
  that the rules about routes had not run on it, and one on SvelteKit or
  SolidStart was told nothing. One table of conventions now says which place is a route's
  and which export answers which method: Next.js's route handlers and API
  routes, Nuxt's server routes (`server/api`, `server/routes`, the method a
  file's name ends with), Astro's endpoints, the loaders and actions of
  Remix and React Router, the routes React Router's `app/routes.ts`
  lists, SvelteKit's endpoints, page loads and form actions (`+server`,
  `+page.server`), and SolidStart's API routes. A place is read from the package its file is in, and a handler a
  route module passes on from another (`export { action } from
  './editor.server'`) where that one writes it. Next.js handlers exported by
  a name (`export const GET = handler`, `export { GET, POST } from …`) were
  missed and are read. Tornado, Falcon and Pyramid are recognized, and a
  project that answers requests with one of them is told its routes were
  not read.
- A TypeScript or JavaScript handler that checks what it took from the body
  is not called unchecked, and one that only asks about the body is not
  said to read it. A check counted only when it was handed the read of the
  body itself, so `parseWithZod(formData, …)` after `const formData = await
  request.formData()`, `typeof title !== 'string'` and a typed getter
  (`parser.getString('email')`) were not seen: of 69 handlers first reported
  in ten Nuxt, Astro, Remix and React Router repositories, 42 checked what
  they took or only asked about it. The names code gives the body, and what it takes from it, are
  now followed, as they are for Python. A handler that only asks whether a
  field is there, or is a value the code names, takes nothing from the body.
  A conversion that refuses nothing (`parseInt`, `String`) is still no check.
- What to do about a write without validation is said in the terms of the
  framework the code is written with. A Django project was told to declare
  "a request schema on the route (Fastify `schema`, zod/valibot middleware,
  Nest DTO + ValidationPipe, pydantic model)"; it is now told of a form or a
  REST framework serializer asked `is_valid()`, an Express project of a
  schema its handler parses the body with, and so on for each framework the
  reported handlers use. A route registered for every method is written
  `/orders (any method)` wherever a route is named, where it read
  `ALL /orders`.
- A Python import is joined to the file it loads. Only imports written from
  where the file is (`from . import models`) were; one written from the top
  of the project (`from app.models import Order`), which is how most Python
  is written, was kept as an import of a package called `app`. A Python
  project's import graph was therefore nearly empty: no cycle could be
  found in it, a test was not seen to reach the code it imports, and two
  files that import each other counted as depending on each other in no
  visible way. On three projects read whole, the imports joined to a file
  go from 1 to 819, from 189 to 5,690 and from 2,099 to 72,634.
  `from pkg import a, b` loads the modules `pkg.a` and `pkg.b` where they
  are modules. An import for the type checker alone (`if TYPE_CHECKING:`)
  and one written inside a function are said to be so, and make no cycle.
  What Django loads by a name counts as loaded: a module a URL
  configuration includes, and the URL configuration for a test that asks
  its client for a URL, so a view tested through requests is not said to be
  reached by no test.
- A package of the product called `test` is the product's. A directory
  named `test` or `tests` was a directory of tests whatever it held, so an
  application whose subject is testing (a "Test" object, with its models,
  views and URLs in `app/test/`) had that package read and nothing reported
  in it. A Python package of that name that holds no file a test runner
  collects (`test_*.py`, `*_test.py`, `test*.py`, `conftest.py`) is now
  source; a directory where a runner finds tests by their names stays one,
  with what helps them.
- A Django project's routes are read. Django was recognized and its routes
  were not: the rules about routes said they had not run on it. The URL
  configuration is now followed from each `urlpatterns` through every
  `include()` (a module named by a string, a list written in place, a list
  another module exports), and each pattern is joined to the view another
  module defines: a function with the methods a decorator restricts it to,
  a class with the methods it and its base classes define, the classes of
  Django and of the REST framework known by name. A viewset registered on a
  router has the routes the router makes of its actions, extra actions
  included, also when a function in another module does the registering.
  A view no decorator restricts answers every method, and is listed as
  `ALL`. On two projects read whole: 148 of 149 patterns that name a view
  give a route in one (the other is Django's own admin), 509 of 526 in the
  other, where the rest are named below.
- A write without validation is reported where the handler is written, and
  once. A view several routes lead to (the same list under `api/v1/` and
  `api/v2/`) was one finding per route at the line of the URL configuration;
  it is one, at the view, naming one route and how many others.
- A Python handler that only asks about the body is not said to read it, and
  more of what checks it is seen. A view that tests whether a field is there
  (`"confirm" in request.POST`) or is a given value takes nothing from the
  body. A form or a serializer made of the body and asked `is_valid()` is a
  check (also when the call that makes it runs over several lines, or the
  forms are asked one by one in a loop), as is a value held against a list
  of allowed ones, a function named `is_valid_…`, a pattern the value has to
  match, and a number made of it.
- A route registered for every method answers a write, and an operation of
  the API's description. A handler registered that way that reads the body
  unchecked was never reported, and an operation it answers was said to
  have no route.
- A route's parameters written `<int:id>` (Flask, Django) are compared with
  an API description's like the other ways of writing them.
- Python is read in less than half the time, and the same way every time.
  The extractor passes over a function several times, and each pass asked
  the parser for its nodes again, across the boundary to native code: on a
  file of 56,000 statements the parse was 0.35 s of 2.8 s. The parser's tree
  is now walked once into plain nodes that every pass reads. On a
  repository of 10,494 Python files the whole reading of facts takes 123 s
  where it took 277 s. It also ends a difference between runs: the parser
  hands the same place in a file out as two different objects once the
  garbage collector has emptied its cache, so a comparison of two nodes
  could fail for the node itself, and what a `try` holds was then read
  twice (one file gave 55 imports on one run and 48 on another). A plain
  node is made once: four readings of that repository give the same facts.
- A project whose routes are not read is told so. Django was recognized and
  listed, and the rules about routes (a write route without validation, a
  route registered twice, an API description out of step with the code)
  "ran" on it and found nothing, which read as a clean result. One table now
  says of each web framework whether its routes are read (Express, Fastify,
  Hono, Koa, Next.js, NestJS, Flask, FastAPI: yes; Django, Nuxt, Astro,
  Remix: not yet). In a project that answers requests with one of the latter
  those rules are reported as not run, with the framework named; where other
  routes were read, as having seen part.
- An environment variable is reported once, and not when the project wrote it
  down. "Environment variables missing from the env example" listed every
  place a variable was read against one example file, whichever package the
  file described: 1,129 places and 113 hours on a project whose one example
  is for its container. It is now one entry per variable, at the first place
  it is read; a variable named in a document or in a deployment's
  configuration is written down, as one in an env example is; and an example
  speaks for the package it is in and those under it, each package reported
  for itself. The rule is titled "Environment variables written down
  nowhere". On that project: 617 variables in four entries.
- A server told to stop exits. Its log is written without holding a request
  for each line, and the logger writes what is left when the process exits,
  retrying a write it cannot make for ever: a server whose log was piped to
  a reader that had gone (`recurrsive-server | pino-pretty` and one Ctrl-C
  for both) closed everything it had open and then stayed running until it
  was killed. The server now ends its log itself before it exits, through
  the event loop and within two seconds: what can be written is, and what
  cannot holds nothing.
- An analysis asked for while another runs waits its turn. The server runs
  one analysis at a time, and answered a person's request made meanwhile
  with "try again when it finishes": for the 15 minutes a large repository
  takes, nothing else could be asked for. The request now takes its place in
  the line a push and a schedule already waited in, and is answered at once
  with how many analyses run before it; its project is recorded, and its
  page says it waits and behind which. An address that is wrong is said when
  it is given, not when its turn comes, and a repository that cannot be
  fetched at its turn is a failed run in its project's history, whoever
  asked. A project that waits is not deleted from under its turn.
- Analyzing a large Python project no longer needs the memory of every file
  it parsed. A parser's syntax tree is freed between turns of the event loop,
  and the code was read in one unbroken loop, so every tree was held until
  the last file: on a project of 10,494 Python files, reading the code passed
  8 GB and the command line was stopped by the kernel at 13.9 GB. The loop
  now gives the runtime a turn every 20 files, and the same project is read
  in under 2 GB.
- The largest file is read. A file over 1 MB was listed with no lines and no
  hash and its code not read, which left out a server's main module of 23,810
  lines, the file the rules have most to say about, and kept the rule for
  oversized files from seeing the most oversized. The project's own code in a
  language Recurrsive reads is now read up to 4 MB, and code larger than that
  is still measured (its lines, its hash).
- A bundle is not the project's source. JavaScript whose lines are longer
  than a person writes (an average over 110 bytes, GitHub Linguist's measure
  of a minified file) is generated, whatever it is named: a viewer copied in
  as one 5 MB file was counted as source that was not read, and kept the rule
  for unused exports from running.
- "Nothing uses it" waits only for the files that could. The rule for unused
  exports, which is about TypeScript and JavaScript, was not run when a
  Python file had not been read; its need is now of the languages that can
  import what it reports.
- A name that says what kind of thing something is, is not a credential. A
  constant named for a token type and holding its registered URN
  (`urn:ietf:params:oauth:token-type:access_token`) was reported as a
  committed credential at high severity. A URN is never a secret, and an
  address is one only when a credential is written in it, in any scheme
  (`postgresql://user:password@host` is, `redis://host` is not).
- A loop that only waits between its iterations is not work to run together.
  "Independent async calls awaited one at a time" reported a loop whose only
  await is a pause, a turn given to the runtime or a wait for a limiter
  (found on Recurrsive itself, on the turn above). It now reports a loop that
  awaits work of its iterations: an await whose value is used, or that is
  given something the iteration binds. In TypeScript, JavaScript and Python.
- The same rule reads a Python loop as it reads a TypeScript one. In Python
  it reported every loop with an await, `while` loops included: one that
  polls until something is ready, one that pages with a cursor, one that
  writes on a single connection. It now asks of a Python `for` loop what it
  asks of a TypeScript one (no `break`, `continue` or `return`, no write to
  an outer name, no shared connection, no batching already), and in both
  languages a loop that `yield`s is not reported. On a project of 10,494
  Python files it reported 875 loops and now reports 261.
- The local MCP tools compare an analysis with the one before, as the CLI
  does: with the record `recurrsive analyze` keeps in the project's directory
  when there is one, so a rejection made with the CLI is not open again for
  the agent and `check_gate` answers as `recurrsive gate` does (they differed:
  15 warnings against 16 on one directory); with the session's own previous
  analysis when there is none, so an agent that fixes what it was shown and
  analyzes again is told it is fixed. `analyze_project` says which it compared
  with, and names a reason many rules share once instead of once per rule.
- Fixing what an analysis showed, and analyzing again, is a fix. It answered
  "1 no longer detected (not counted as a fix)" unless the opportunity had
  been accepted first, which nobody does on a first run. An opportunity now
  keeps the hash of every file it was found in; when its rule stops
  reporting it and all of them changed (or are gone), it is validated and
  says which files changed. With no change to its code it is still only "no
  longer detected", as is anything a rule that reads the git history stops
  reporting. `recurrsive opportunities --reopen <id>` undoes a decision made
  by mistake, and the gate's hint no longer says a rejection made on one
  machine clears CI: what reaches every checkout is a fix or a suppression
  written in the repository.
- A first `recurrsive analyze` writes `.recurrsive/.gitignore`, as `init`
  does: `git add` after a first analysis committed the graph database, and
  the getting-started page told people to ignore the whole directory, which
  holds the configuration it then tells them to commit.
- What the product says of itself: the README's first line and the CLI's
  banner say "a check that the fix landed" (they still said "proof"); the
  website's architecture page says 52 rules (it said 41), and the guard on
  rule counts reads its diagram; the dashboard's Users page no longer speaks
  of built-in demo accounts, which the server does not have.
- Code that was not read is said, and never judged. A repository written in
  Go or Java showed "14 of 14" security rules run, a health index near 100
  and a passing gate, though no rule that reads code had read a line of it.
  A rule now says what it reads: the repository (files as text, manifests,
  history: 15 rules, which run whatever the language) or code, which needs
  code that was read. Where none was, those rules are reported as not run
  with the reason, their dimensions are not scored and the gate cannot pass.
  Where some was, every surface says how many source files were not read and
  in which languages, the health index is divided over the lines that were
  read, and no rule says something is absent when an unread file could hold
  it: a dependency only a Vue component imports was called unused, a package
  with a known vulnerability "imported by no file", an export "used by
  nothing". About thirty languages are now recognized as source (their size,
  history and the credentials written in them are read).
- A project says when another version of Recurrsive analyzed it. Its results
  were shown as current after an upgrade corrected the rules that made them:
  in production, a project analyzed the day before still led with a critical
  finding the rules no longer make. Each analysis now records the code that
  made its findings; the dashboard says so on every page of such a project,
  and the API (`engineChanged`), `recurrsive projects`, the MCP resource and
  the CLI's `health`, `gate` and `opportunities` say the same.
- "Write endpoints without input validation" reads what a Python handler does
  with the body: one that validates it with a schema, checks its fields by
  hand, declares it as a form, or only passes its bytes on is no longer
  reported. On litellm's proxy, 29 reported routes were 11 handlers and none
  was unchecked; it reports none of them now.
- A new rule, "Pages that call a browser function on the server", finds a page
  of Next.js's App Router that calls a function of a `'use client'` module:
  it builds and type-checks, and throws when it renders. Recurrsive's own
  "not found" page did, and nothing it had could see it (52 rules now).
- In a repository of several services, "API description out of sync with the
  code" compares a description with the service it describes: another
  service's routes are no longer missing from it.
- Directories named for end-to-end tests (`e2e-auth-server`, `web-e2e`) are
  read as tests, so a key made for them is not a committed credential.
- The frameworks an analysis names are those of the project's own code: one
  used only by its tests, fixtures or examples is no longer listed (Recurrsive
  listed `flask`, from a test fixture, among its own).
- `jsdom`, which only the tests use, is updated to a version without the
  vulnerable `parse5` 7 (GHSA-wp8c-jm64-5g84); Recurrsive's own analysis found it.
- "API description out of sync with the code" asks for the work there is. Where
  the framework builds the description from the routes (FastAPI, or a package
  such as `@nestjs/swagger`), a copy that is out of date is one file to
  generate again, not a page per route; routes the code hides from the
  description are not missing from it; and a document that describes another
  API is not compared. On litellm it asked for 1127 routes to be documented.
- NestJS routes are read by what the decorators are, so a controller that also
  imports express's `Response` is no longer skipped (Immich: 202 routes read
  before, 332 now), and paths given as a list, an object or a constant are read.
- "Same route registered twice" compares routes of the same router, so two
  routers in one file that each answer `/` are no longer reported. FastAPI and
  Flask routers are read whatever they are called, with their own prefix.
- OpenAPI documents over 1 MB are read, and so are those that state their
  version after their components.
- "Credentials committed to the repository" reports keys, not their shapes: a
  PEM header without key material (a constant, a form's placeholder, a
  parser's test), a provider's documented example key (`AKIA…EXAMPLE`), a
  synthetic token (`ghp_aaaa…`), a sentinel value (`__flat_cost__`) and a key
  inside a Rust `#[cfg(test)]` item are no longer reported. On litellm, where
  it was the critical top opportunity, its 25 locations were none of them a
  credential; it now reports none.
- "Security tokens generated with Math.random()" reads a name by the word it
  ends with: `tokensIn` and `maxTokens` count a model's tokens and are no
  longer reported (4 of cline's 5). Directories of tests named for it
  (`smoke-tests`, `unit_tests`) and a model's evaluations (`evals`) are read
  as tests.
- A project whose analyses all failed shows them: its history was empty, and
  so was what it said about why, once the server that ran them had restarted
  (a project's state opened only after an analysis of it had finished).
- The dashboard's "There is no page here" page renders. It called a function
  the browser owns while rendering on the server, so it failed, and since
  Next.js prepares it with every request, each page view logged the error. The
  browser check in CI now also fails when a server it runs logs an error.
- The account button says, in the name assistive technology reads, the words
  it shows: the person's name and role were drawn with nothing between them,
  so a person who says what they see ("admin admin") could not reach it by
  voice (WCAG 2.5.3, Label in Name). Found by the new browser check every pull
  request now runs on every page of the dashboard and the website.

- A new server no longer closes as interrupted the work of the server it
  replaces while that one still runs. A rollout starts the new server first
  (EasyPanel restarts and deploys start-first): in production a restart's new
  server closed an analysis the old one finished two seconds later. Each
  server process holds a lease in the store, the work it records names it,
  and what it leaves open is closed once its lease has lapsed.

- A server that stops (a deploy, a restart) while an analysis runs stops it
  and records it as interrupted before its stores close, instead of letting
  it finish and fail writing to a closed store; it starts nothing new while
  it stops (`503 SERVER_STOPPING`). What it cannot close in 5 s, the next
  boot closes as before.
- `POST /api/v1/analyze` names a refusal by its HTTP status (`Service
  Unavailable` for a server that is stopping), where a status it did not list
  was called "Bad Request".

- Routes are read wherever a framework's router registers them, whatever
  their path: a router is known by where it is made (`new Router()` of
  `@koa/router`, `express.Router()`, `new Hono()`), not by its name or by a
  path that starts with `/`. Outline's API, registered as
  `router.post("documents.list", …)`, went from 21 routes read to 258.
- A handler that answers with `ctx.body = …` (Koa) or `c.body(…)` (Hono) no
  longer counts as reading the request's body, so its route is no longer
  reported as a write endpoint without validation.
- The call graph no longer follows a member a class inherits
  (`Model.build(…)`, `this.build(…)`) to a function of the same name
  elsewhere in the project; it is followed to methods only.
- `performance.blocking-work` no longer reports work its function guards
  with a flag it sets once it has run (`if (this.loaded) return; …;
  this.loaded = true`), as Outline's plugin loader does: it runs once per
  process. A guard the function clears again (`busy = false`) still counts,
  since what it guards runs on every call.
- A snapshot import no longer stops the server while it writes. Up to 200,000
  entities and 200,000 relationships were written in one transaction on the
  thread that answers every request (the knowledge graph's SQLite driver runs
  on its caller's thread); a test measured it holding that thread for 3.6 s
  of a 3.6 s import of 60,000 entities. A worker thread now writes it, as an
  analysis's graph is written; the same import holds the thread for at most
  0.6 s (reading the request's body). The import takes the analyses' turn:
  refused while one runs or waits, and none starts until it is done.

- In the dashboard, a link inside a sentence is underlined: with the shared
  brand colors it was told from the text around it by color alone, which a
  reader who does not see the difference cannot do. Every such link uses one
  style. An error's status code is legible on its red background.

- An analysis of a project that has a debated reading no longer fails while
  that debate is checked again. The reasoning step had loaded only the
  project's code, while a debate's search for where a name is mentioned reads
  every file (a lockfile, an example environment file), so the analysis
  stopped with "… was asked for before it was read from the checkout". The
  step now loads every file a lookup can search, from the one function that
  says which those are.

- `data.object-reconstruction-drops-fields` missed the defect it was written
  for: it resolved a variable by its spelling anywhere in the file, so a
  parameter of the same name in another function hid the record being copied.
  A name is now read through the binding it refers to where it is written, by
  the language's scopes, and that same reading tells whether a name holds text
  written in the file. The rule reports the defect on the code from before it
  was fixed, kept as one of the corpus's known misses.

- The website's primary buttons are readable again: since the shared brand
  colors, their white text sat on a light violet at about 2.4:1. Text on a
  brand fill is now the inverse (dark) text, as in the dashboard.

- A project follows its repository when it moves. A repository renamed or
  transferred kept being analysed through its old address, but pushes to the
  new one matched no project, and the server refused to change the address of
  a project that has analyses. An admin now gives the new address (project
  settings, or `PUT /api/v1/projects/:id`); it is accepted when it is the same
  repository (the same branches at the same commits, or the commit last
  analysed when the old address no longer answers), and everything recorded
  about the project is kept.
- The repository moved to `DATA-C-OU/Recurrsive`: every link, clone command,
  action reference, deployment template and package manifest names the new
  address, and a test holds every mention to the one the root manifest states.
  The SARIF report's `informationUri` is the product's own address, which does
  not move with the repository.
- Backups: the server counted the hours to its next backup from the moment it
  started, so every deploy put the next one a day away, and a server deployed
  daily never took one by itself. A backup is now due when the newest kept is
  older than `BACKUP_EVERY_HOURS` (or there is none): the server looks a
  minute after it starts and every ten minutes after, and a backup an admin
  took counts like any other.
- History: a coding agent is not a person. An account whose address nobody
  reads (`noreply@…`), which is what coding agents commit from, was counted as
  an author, so "code only one person changes" could name an agent as that
  person and a hotspot count it among a file's authors. Such an account is now
  automated, under every address its name commits from (GitHub's privacy
  addresses stay a person's); a file's history says how many of its commits
  automation made, and a hotspot says who made its changes.
- Import cycles: a tangle of modules was described by its members in name
  order joined by arrows, which reads as a path that may not exist. It is now
  described by its shortest cycle, every arrow an import, and its evidence
  leads with those imports.
- Sequential awaits: a connection is one whether a variable or a property
  holds it (`ctx.db.insert(…)`, `save(ctx.db, row)`), and a list written out
  in a loop is one however it is typed (`[a, b] as const`).
- MCP: a filter outside its vocabulary was silently ignored (`get_opportunities`
  with a severity that does not exist returned everything; `list_findings`,
  `query_graph` and `search_graph` likewise). The vocabulary is now each
  parameter's schema: a client sees the values, and any other is refused with
  the list. `search_graph`'s `limit` is a number.
- API: a query parameter a route does not take was ignored, a filter value
  outside its vocabulary matched nothing, and a page that was not a number
  was clamped, defaulted or answered empty (`?sevrity=high` answered with
  every finding, `?severity=hihg` with none, `?limit=abc` on opportunities
  with an empty page). Every route now takes the parameters it declares and
  no others, by a default applied where routes are registered; filters take
  the vocabularies core defines, pages are whole numbers within bounds, and
  the `400` names the parameter. The OpenAPI document lists every parameter.
  Removed: `GET /api/v1/activity/feed` (nothing read it; the timeline's
  events and the audit trail are the two records) and the
  `GET /api/v1/notifications` alias of `/notifications/history`, which now
  takes `limit`. Outcomes no longer carry the path the server keeps a
  checkout at. Audit `from` and `to` are compared as moments.
- MCP: an argument a tool does not take was dropped without a word, so a call
  with a filter the tool does not have (`export_report` with `sections`) was
  answered whole as if filtered. Every tool is now registered through one
  definition whose input is exactly its declared arguments: another is refused
  with its name, and the schema a client lists says so. `export_report` says
  what the report holds.
- MCP: before any analysis, every local tool gives the same error saying what
  to do (there were five wordings, one of them an error); an `analyze_project`
  that failed no longer leaves the session reading as analysed and empty.
- A project is named by its id or its slug in `/api/v1/projects/:id` too, as
  in `?project=`; MCP's `get_project` takes either.
- Dashboard: a chart takes no keyboard focus inside the container that is
  hidden from assistive technology (its caption says what it shows).

- Security: a git URL look-alike (`https:/github.com/../../data`) was resolved
  as a local path and the clone step removed that directory; every entry point
  now uses one definition of a cloneable URL, and the clone step never touches
  a directory outside the clone root.
- What to fix first: priority is the risk a fix removes per hour of work
  (Weighted Shortest Job First): the severity of each problem its findings
  carry × confidence ÷ effort hours. The formula it replaced divided by
  √effort, so the more widespread a problem the lower it ranked, and it
  counted each import of a cycle as a problem.
- Code under `tools/`, `scripts/`, `bin/` or `hack/` deeper than the root of
  the repository or of a package (a Next.js route under `app/api/…/tools/`,
  an MCP server's `src/tools/`) is product code, no longer skipped as a
  script; the inventory reads files a few at a time.
- Rule precision, measured on labelled findings in public repositories
  (`evaluation/precision/labels.json`, `scripts/precision.mjs`): 63% to 93%,
  no true positive lost. Version drift flags only ranges no single version
  satisfies (`^3.23.0` and `^3.24.0` share 3.24.x). An import whose bindings
  are used only as types is erased at compile time and forms no runtime
  cycle. A file a package script writes (`gen types > supabase/types.ts`,
  `--outDir lib`) is generated. A dependency an imported package needs as a
  peer, per the lockfile (langchain's CSV loader and `d3-dsv`), is used. A
  root README that links to a security policy kept elsewhere counts as one.
  `fetch` of a `data:` or `blob:` URL is no network call. Sequential awaits
  on one connection or transaction, over an outer set the loop changes,
  already batched with `Promise.all`, or over a few written-out items are
  not independent. Function complexity is cognitive complexity (SonarSource,
  2017: nesting weighs, a run of one boolean operator counts once), flagged
  from 25 in a function longer than a screen and from 50 at any length.
- A route is read where a handler is passed, a request where data is: a call
  like `api.post('/items', body)` registers nothing however its receiver is
  named (it passes data, or its answer is awaited, returned or given a
  `.then`), so an application's own HTTP client is no longer reported as
  routes without validation or as routes registered twice.
- A file a file-based router loads is in use: in a package that depends on
  Expo Router, every file of `app/` or `src/app/` is a route. And a module
  written per platform is one module: `./player` names `player.web.tsx`,
  `player.native.tsx`, `player.ios.tsx` and `player.android.tsx` together, so
  whoever imports it uses each of them. Neither is reported as exported code
  nothing uses any more.
- A body handed to a check is validated, a function as much as a method:
  `parse(Schema, req.body)`, `validateItem(req.body)` and `assertShape(req.body)`
  count as `schema.parse(req.body)` always did, while reading a format does
  not (`JSON.parse(req.body)` validates nothing, and no longer hides a route
  that reads its body unchecked).
- A label is not a credential: a name that is a phrase ("Your password" as a
  catalogue's key) names nothing secret, and a word is a word in every
  script (an accented letter is a letter, not a symbol), so a translation is
  no longer reported as a committed credential.
- A rule that asks what code does reads the code: what a string, a template,
  a regular expression, a JSX text or a comment says is not a call, a read or
  a check. One reader per language blanks them for every rule that looks for
  a call or a read (a token made with `Math.random()`, who is signed in, a
  host check before a fetch, a route reading or validating its body, request
  input held by a name); the rules about a model's answer keep the values the
  call is written with and drop only comments. Found on this repository,
  where the token rule flagged the function that looks for the call.
- Version drift that a package the lockfile installs holds in place (a plugin
  whose peer range for the dependency leaves out the newest declared one) is
  reported as information naming what to wait for, not as work to do; each
  manifest records the peer ranges its dependencies are held to.
- Request data is followed to where it does harm: through variables,
  destructuring, loops, array pushes, callbacks and closures (a number, a flag
  or a choice among literals carries none of it), into the URL a server
  fetches (server-side request forgery, unless the function checks the host
  or the URL names it) and into the arguments of a query through a client
  created with a service-role key, which bypasses row-level security (an
  insecure direct object reference, unless an argument comes from the
  signed-in identity, the function compares a value with that identity (a
  fetched row's owner, a role) or an earlier privileged query in it was tied
  to the user; critical when the code checks no sign-in). Next.js
  App Router bodies (`await request.json()`) are request input.
- History says more. Which commits repaired something is read from their
  subjects, per file: a rule finds the files that keep needing fixes, and a
  hotspot says how many of its changes were fixes. Findings about a file say
  when no test reaches it through imports. In a repository where several
  people work regularly, a rule finds code only one person changes, and says
  when that person has gone quiet. Automated accounts are not counted as
  people; authors are still never named or stored.
- The priority is one sentence on every surface: the API serves it
  (`ranking.formula`) and the dashboard shows it, where it had worded its own
  ("1 h" for the engine's "1 hour").
- Analysing a subdirectory of a repository reads that directory's own
  history, with its paths, not the whole repository's log.
- Git history: each file's commits and authors over the year before HEAD (the
  same commit gives the same history), and the files that change together.
  Two rules read it: hotspots, complex code that changes often (Tornhill), and
  files in different directories that change together while neither imports
  the other. A destructive migration is flagged only while it is new.

- The audit trail's "admin" category matched a URL no route has, so no event
  was ever "admin". A change through a route only an admin may use (users,
  invitations, SSO, settings, webhooks) is now recorded as administration,
  the access layer's level for the route deciding.
- A fix made next to a suppression was recorded as no fix at all. An accepted
  opportunity whose locations were fixed, but for one kept on purpose with a
  `recurrsive-ignore` comment, was closed as "Suppressed in the repository:
  every location was accepted on purpose. Not counted as a fix." Found on
  Recurrsive's own repository (11 loops: 10 fixed, 1 suppressed). The
  locations a suppression took out are now counted apart from the ones that
  were fixed: the opportunity is validated, and every surface says the same
  sentence, "11 → 0 occurrences (10 fixed, 1 suppressed in the repository)".
- A commit whose subject says "fix" and that changed more than 30 files (a
  lint pass, a rename sweep) counted as a fix of each of them. It is a mass
  edit, as it already was for which files change together, and counts as a
  fix of none; the "[fix]" mark on a listed commit means what the count means.
- Counts read "1 findings", "1 analyses" or "finding(s)" in about sixty
  places: finding and opportunity texts, the dashboard (the activity feed,
  chart captions), the CLI, MCP and API messages. Every count a person reads
  now goes through one `plural()` (in `@recurrsive/core`; the dashboard keeps
  its own, with thousands separators), with its verb agreeing ("1 image has
  no alt attribute"), and a test reads every source file for a count written
  before a plural noun or as "(s)", allowing only lines where the count is
  never 1, each with why.
- A pyproject.toml whose dependency list holds a requirement with extras
  (`"uvicorn[standard]>=0.20"`) was read up to that entry only, so the
  dependencies after it looked absent; Poetry versions kept their quotes.
- A wrapper that only stops a click from reaching its parent
  (`onClick={e => e.stopPropagation()}`) was reported as a control keyboards
  cannot reach, and `robots.txt`, `sitemap.xml`, `favicon.ico` and
  `.well-known/*` routes as API operations missing from the OpenAPI document.
  Both came from the model's "likely false positive" readings on real
  repositories and were confirmed in the code.
- A rule nobody had decided on said its confidence was "calibrated with this
  project's decisions (0 confirmed, 0 false positive)" from the second
  analysis on; only rules with a decision are calibrated, and say so.
- Reports labelled the number of opportunities "Total Findings" (the CLI
  relabelled it afterwards); they say "Opportunities". The JSON report no
  longer links a schema at an address that serves none.
- Nobody could sign in through SSO: the login page offered no provider, and
  the assertion consumer answered JSON on the API's address, so a browser
  coming back from the identity provider never got a session. An assertion
  whose only identifier was an opaque NameID created an account with that as
  its email; settings the provider form accepted and nothing read
  (`enabled`, `allowedDomains`, `issuer`) are refused.
- The PostgreSQL volume of the Compose file and the EasyPanel template was
  mounted at `/var/lib/postgresql`, one directory above where the PostgreSQL
  17 image keeps its data: the data went to an anonymous volume and was lost
  when the container was recreated. It is mounted at
  `/var/lib/postgresql/data`; the server waits for the database to be healthy.
- Every signed-in person could read the registered webhooks, whose addresses
  often carry a token, and the response carried the signing secret's
  ciphertext. Webhooks are an admin's to read as well as to change, and a
  response says only whether deliveries are signed. Deleting a webhook removes
  its delivery log.
- "Delete user" only disabled the account, keeping its username and email
  taken. A second account for an email already registered, or an update to a
  taken username or email, answered 500; deciding on an opportunity of a
  project never analysed answered 500.
- Editing a project could point it at a repository that is already another
  project.
- A SARIF export ignored its scope and reported a record count for something
  it did not hold; the system map's CSV export was unquoted, and no CSV cell
  can be read as a formula by a spreadsheet any more.
- Comparing runs reported the net difference in counts as findings "added"
  and "resolved", and offered failed runs (zero findings) as baselines. It
  compares the latest successful run with an earlier successful one, by its
  ID, and gives the counts and their difference.
- A failed load of the projects was shown as an empty workspace ("No project",
  "Add a project first"); it is shown as the failure, with a retry.
- Someone signed in who opened an invite link was sent to the dashboard
  without a word; the page says the invite creates a new account and offers to
  sign out.
- The website kept animating for people who ask for reduced motion.
- Production refuses to start when `JWT_SECRET` and `SECRETS_ENCRYPTION_KEY`
  are one value, or when `DATABASE_URL` holds a template placeholder, no
  password or a default one.
- A restart mid-analysis left no trace in the project's history, and a push
  delivery said "queued" for good (even after its analysis ran). The running
  analysis is recorded when its turn comes; at the next boot it is closed in
  its project's history as interrupted by a restart. A delivery says how its
  analyses ended (`analysed` or `failed`, with why), and one still queued at
  boot is closed as interrupted. Ended sessions were pruned only when someone
  listed their own: the server prunes them at boot and every hour.

### Security

- An analysis runs nothing the repository names. Git starts programs a
  repository's own configuration asks for, and `analyze`, `init` and `change`
  ask git: on a repository whose `.git/config` came with it (an unpacked
  archive, a shared directory; a clone does not bring one) all three ran them,
  `change` also its filters and its checkout hook. Every question to git now
  goes through one function that answers those settings with nothing to run,
  and leaves the person's own configuration as it is. It needs git 2.31
  (March 2021), and says so on an older one.
- `hono`, installed for the MCP SDK, is raised to 4.13.28 (GHSA-fchq-xxfc-3c5m,
  low, in an AWS Lambda adapter nothing here uses): Recurrsive's own analysis
  named it.
- No known advisory is left in what ships or in the tooling (`pnpm audit`:
  none; it had found 45, two of them in what ships). zod moved to 4 (an
  out-of-memory advisory on oversized constrained collections), the MCP SDK's
  `@hono/node-server` to 2, the test runner to vitest 5 on vite 8, and the
  dashboard's charts to Recharts 3 (2 is no longer maintained). CI now refuses
  a change while what ships carries a known high or critical advisory. Node.js
  22.12 is the lowest version the repository is built and tested on.
- A hardcoded credential was sent to the model provider in full: a secret
  finding points at the credential's own line, and its excerpt showed that
  line. Every line read from the checkout for the model (excerpts and the
  lines a debate's lookups answer with) is now redacted as it is read, with
  the patterns the engine's secret scanner uses (moved to `@recurrsive/core`,
  one list for both): a token becomes its first four characters and its
  length, a value assigned to a secret's name too (quoted in code, or
  unquoted on a .env, YAML or properties line), the password in a connection
  string, and a private key keeps its header while its material is replaced
  line by line, its short last line included. The redaction takes time
  linear in a line's length (a review found the first version quadratic: a
  committed 100 KB line took ten seconds of the server's thread), and a line
  longer than 2,000 characters is not read at all.
- An analyst could turn the model's reasoning on in a request
  (`include_reasoning: true`) while the admin's setting had it off, and model
  spend had no cap. While `enable_reasoning` is off only an admin may ask for
  it (others get 403 naming the setting; turning it off is always accepted),
  and every model call is checked against a daily budget,
  `RECURRSIVE_LLM_DAILY_TOKENS` (default 3,000,000 tokens per UTC day, every
  project together, counted as each call answers, in a count of its own that
  pruning or deleting history does not reduce; a provider that reports no
  usage is estimated at four characters a token): past it the remaining calls
  are not made, the analysis completes and its record says why.
- One request could stall the server: a graph neighbourhood at depth 5
  enumerated every path, on the thread that serves every request (better-sqlite3
  is synchronous). It visits each entity once per distance, allows 3
  hops and returns the 500 nearest entities, saying when there were more. A
  snapshot import holds at most 200,000 entities and 200,000 relationships
  (413 beyond) and is written in one transaction, whole or not at all.
- Batches, schedules and pushes queued analyses without limit, and a clone
  of any size was analysed. At most `RECURRSIVE_MAX_QUEUED_ANALYSES` (default
  20) wait their turn: one more is refused with 429, and a batch entry whose
  turn finds the queue full is recorded as refused, with why. A clone over
  `RECURRSIVE_MAX_REPOSITORY_FILES` files (default 200,000) or
  `RECURRSIVE_MAX_REPOSITORY_MB` megabytes (default 2,048), measured without
  `.git` and without following links, is removed and refused, naming the limit.
- Sessions and accounts: an SSO sign-in that changed a role left the
  account's other sessions working, and a refresh re-signed the role the old
  token carried; now the role change ends the other sessions, a session
  token acts with the account's current role, and refresh signs it. A
  `pending` account worked through API keys and the event stream: one
  predicate (status `active`) now decides for sign-in, tokens, refresh, API
  keys and sockets. Login throttling counted an account's username and email
  separately (twice the guesses); it counts the account the name resolves
  to, and wrong current passwords at a password change on the same counters.
- A failed sign-in logged the typed username, sometimes a password typed into
  the wrong field: it logs the account's id, or a short keyed hash of an
  unknown name. Several 500 answers returned the internal error's text (graph
  queries, metrics, snapshot export and import, graph export, setup); every
  route's 500 now names what failed and the request id, the detail logged
  (with an invite's token in the address redacted, as the audit trail does),
  and a guard test refuses a caught error in any 5xx body.
- The event stream accepted any number of connections. It holds at most
  `RECURRSIVE_MAX_SOCKETS_PER_ACCOUNT` per account (default 20) and
  `RECURRSIVE_MAX_SOCKETS` in all (default 1,000); one more is closed with
  code 4029 and a reason naming the limit.

### Removed

- The second way to get a report, and what wrote a graph from a file. One
  route gives a report (`GET /api/v1/reports/:format`): `POST
  /api/v1/export`, its downloads and its history are gone, with the CSV they
  alone offered and the `recurrsive export` commands; the CLI gets the
  server's report with `recurrsive projects report <project>`. One route gives
  the graph as a file (`GET /api/v1/graph/export/:format`, below): `GET
  /api/v1/snapshots/export`, `GET /api/v1/export/graph/:format` and `GET
  /api/v1/graph/relationships` are gone. Nothing writes a graph but an
  analysis: `POST /api/v1/snapshots/import`, `recurrsive snapshot import` and
  MCP's `import_snapshot` are gone (an imported file put into a graph what no
  analysis had found, and the next analysis took it out again), and with them
  MCP's `export_snapshot`, which answered with the whole graph as text (the
  graph tools search it instead; MCP has 31 tools). `POST
  /api/v1/schedules/:id/toggle` is gone: a schedule is paused and resumed by
  the request that changes it. A schedule's `description`, which no surface
  set or showed, is no longer kept.
- Ten API routes no surface called and no document described: `GET
  /api/v1/audit/stats` and `/audit/summary`, `/findings/categories`,
  `/opportunities/categories`, `/graph/entities/:id/relationships`,
  `/projects/:id/findings` and `/projects/:id/opportunities` (a project's
  findings and opportunities are read with `?project=`, by its ID or its
  slug), `/schedules/:id` and `/schedules/:id/runs` (schedules are listed, and
  their runs are in `/schedules/history`), and the list form of
  `/batch/status` (one batch is read by its ID, all of them in
  `/batch/history`).
- The `Makefile`, a second way to run what `pnpm` runs, with test counts from
  the prototype and a release target that only made a tag; and
  `BUILD_TRIGGER.md`, which nothing read.

- The policy report and everything behind it: the `@recurrsive/policy`
  package (five built-in rule sets nobody could change and an expression
  parser), `recurrsive policy`, the `/api/v1/policies` routes, the
  dashboard's Policies pages, MCP's `evaluate_policies` tool, its policies
  resource and its compliance prompt. Its verdicts prevented nothing and
  "require approval" asked nobody; the gate does the job.

- Code nothing used, each checked before it went: the opportunity roadmap
  generator; seven of eight graph query builders (four returned nothing on
  the engine's graphs); the graph's entity property filter (no caller passed
  one, and a number or boolean never matched); presentation's terminal
  formatters and notification channels (the server delivers its own);
  `docker/docker-compose.dev.yml` (it mounted a package that no longer exists
  and promised hot reload it did not do); four dashboard redirects, one of
  them to a page that answers 404; the dashboard's `metadataBase` on a domain
  that does not resolve.
- A second way to run analyzers (`AnalyzerRegistry`, `AnalyzerRunner` and
  their finding helpers in `@recurrsive/analyzers`): nothing ran it, the
  engine's `analyzeProject` is the one pipeline. The `search` parameter of
  `GET /api/v1/graph/entities`, a second search with its own rule that no
  surface called (search is `GET /api/v1/graph/search`). Fallbacks in the
  graph routes for a graph store other than SQLite, which does not exist; one
  of them was the code that ran, since it tested for a method the SQLite
  store did not have.
- Built-in demo accounts (admin/admin, analyst/analyst, viewer/viewer behind
  `ALLOW_DEMO_USERS`). The first account is made by first-run setup, locally
  as in production; the tests sign in with real accounts.
- The analysis kept a second time under each project's ID: one copy, under
  the analysed path, read by every route; copies already stored go at start.
- `GET /api/v1/export/findings/:format`, `GET /api/v1/export/report` (a GET
  that stored an export) and `GET /api/v1/opportunities/export/:format`:
  nothing called them, and each rendered its own version of the report.
  `recurrsive opportunities --export` (use `recurrsive report --format`).
  A schedule's `analyzers` (it limited the opportunities while the health
  index counted every finding) and `includeExecutiveSummary` (it switched a
  section the report no longer has); stored schedules lose them at start.
  MCP's `recurrsive://timeline/latest`, replaced by `report/latest`.
- `GET /api/v1/findings/page`: nothing called it, and it gave every finding a
  status and an assignee that nothing records.
- `supporters`, `dissenters` and `consensus_score` on every opportunity: left
  from the removed debate, always empty, empty and 1.
- Simulations, forecasting, multi-agent debate, the plugin marketplace,
  multi-tenancy, data masking, GraphQL and the Apache AGE backend: they
  returned invented data or did nothing.

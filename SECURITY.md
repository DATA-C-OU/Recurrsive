# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in Recurrsive, please report it responsibly.

**Do not open a public GitHub issue for security vulnerabilities.**

Instead, use GitHub private vulnerability reporting for this repository
(Security → Report a vulnerability), with:

1. A description of the vulnerability
2. Steps to reproduce the issue
3. The potential impact
4. Any suggested remediation

No response time is committed yet: support terms are an open decision
(docs/ROADMAP.md, "Open decisions").

## Supported Versions

Nothing has been released yet (no tags, no published packages). Fixes land
on the main branch.

## How Recurrsive protects data

What the code does today:

### The analysis
- An analysis reads a repository and runs nothing in it. That includes the
  programs the repository's own git configuration names (a file-system
  monitor, filters, hooks, a transport): a clone does not carry that
  configuration, an unpacked archive or a shared directory does. Your own git
  configuration, Git LFS included, applies as always.
- **What reads your code holds no secret.** On a server each analysis, and each
  check of a fix, is a process of its own: it is told of the server's
  environment only what a program needs to run, by name, and it has a limit of
  time and one of memory, so a repository made to exhaust its reader ends that
  reading and not the server.
- **Credentials are redacted at extraction**: keys in a provider's format,
  values given to a secret's name and passwords in connection strings are
  detected, and their values never leave the extractor in full.
- **Installing asks for no administrator and trusts one address**: the
  installer comes over https from the server you name, checks the SHA-256 of the
  archive it fetches from there (and of a Node.js from nodejs.org, against the
  sums published with it), runs no package's install script, writes in your home
  only, and says at its top where. Read it before you run it: it is text.
- **A pull request cannot command the pipeline that checks it** through what
  is printed of its code: GitHub Actions and Azure Pipelines obey certain texts
  on standard output, and in a pipeline the CLI takes those apart in everything
  it prints but its own remarks, whose every part is escaped.
- **The CLI writes only to `.recurrsive/`** in the repository it analyses
  (results, reports, the knowledge graph); the MCP server keeps its graph in
  memory. Neither changes your code.
- **What leaves the machine**: only what somebody turns on. Explanations send
  opportunity evidence and short code excerpts to the language model you
  choose, with every credential Recurrsive recognizes redacted to
  its length and its first characters, four at most; for a finding made from the git
  history, so do the day, id and subject of the commits it counted, never
  their authors, with e-mail addresses in a subject removed. A question asked
  of the assistant sends the question and what is looked up for it, with the
  rights of the person who asks and redacted the same way; an admin can turn
  the assistant off, and keep a project from any model. A fix somebody asks
  for sends the files of the case it is of (six at most, long ones in part)
  and lines elsewhere in the project that show how it does the same thing,
  redacted the same way. The lookup of
  known vulnerabilities sends the names and versions of installed packages to
  osv.dev. A metrics URL is read once per analysis. A server also asks a
  repository's git host for its code, and every 15 minutes which commit its
  branch is at (an admin can turn that off), and, where an admin connects them,
  writes opportunities to their team's issues (in GitHub, GitLab, Azure DevOps, Jira or Linear), opens a proven fix as
  a pull or merge request when a person presses for it, and posts what happens
  to webhook addresses (a channel in Slack, Microsoft Teams, Google Chat or
  Discord, or a system of yours). The command line and the MCP tools
  talk to your own server when you point them at one. There is no telemetry.
  Each is listed with what is in it, beside everything the server stores and
  for how long, on the website's page [Your data](https://recurrsive.com/docs/your-data);
  a test holds that page to the code.

- **What stays of the code**: a few lines around each place a result points
  at, kept with the analysis so that whoever reads the result sees the code:
  in `.recurrsive/code.json` for the CLI, with the project's latest analysis
  on a server, for whoever may read its findings. The same patterns redact
  the credentials in them, wherever else in the file one stands. What the
  patterns do not recognize is shown as it is written, as it is in the
  repository. `output.code: false` in a repository's configuration keeps
  none of its lines; an admin turns it off for a whole server, which deletes
  those kept until then.

### The server
- **Deny by default**: every API route declares the role it needs (viewer,
  analyst, admin); anything not listed as public requires a session or an API
  key.
- **Sessions** have a fixed lifetime and can be revoked, and act with the
  account's current role; **API keys** are personal, stored as hashes, act as
  their owner (never above the owner's current role) and stop working when the
  owner is disabled or not yet active. Sign-ins are throttled per account
  (its username and email together) and per address, wrong current passwords
  at a password change too; the logs never hold what was typed as a name.
- **Agents** that act for a person are let in by them, signed in to the
  dashboard (OAuth 2.1, S256): never by a key or another agent, never for more
  than they may do. The page says which site describes the program, or that its
  name is only its own word, and where the answer goes, which has to be an
  address it registered. What an agent gets in with is random, stored as a
  hash, good for an hour, and opens its tools and nothing else (the command
  line, which is answered on the person's own computer only, asks for the whole
  API); the pass that
  gets the next one ends the agent when a copy of it comes back. Each is ended
  by its person or an admin, at once.
- **Errors** answer what failed and a request id, never the internal error's
  text.
- **The assistant** reads through the API's own routes with the credentials
  of the person who asks, so it reads nothing they may not, and its reads are
  in the audit trail. Text in a repository can try to instruct a model, so a
  model changes nothing here: what it proposes is a card that says what it
  does, and only its person's press runs it, through the route of the page's
  own button, with their role. Links to anything that was not read are taken
  out of an answer; answers are drawn as text, never as HTML, and load no
  picture. A conversation is read by its person alone.
- **A fix the model writes** is a change to read. The server puts one in a
  repository in one way alone: opened as a pull request on GitHub or a merge request on GitLab, on a branch
  of its own, once the rules proved it and a person with the analyst role
  presses for it, where an admin turned that on with a token of theirs. It is
  never merged by the server, and one about security is not opened on a public
  repository. A fix is written for a person with
  the analyst role or an admin, on a copy of the commit analyzed that is
  removed afterwards; it may change only lines the model was shown of files git
  tracks there, never through a link or out of the copy; and nothing of the
  project is run. What is shown and kept of it has its credentials redacted, as
  every line of a file has; the patch that takes one out whole exists only
  where `recurrsive fix --apply` makes it. The rules say whether it holds, not the model: text in a
  repository that talks the model into something else ends as a change the
  rules refuse, or one a person reads before it is theirs.
- **Secrets at rest** (repository tokens, webhook addresses and secrets, the
  push secret, metrics tokens, the key of a language model) are encrypted with AES-256-GCM under `SECRETS_ENCRYPTION_KEY`;
  links to join or to a new password are kept as hashes; passwords with scrypt.
- **Outbound calls** (webhooks, metrics, git clones) go to public
  addresses only, follow no redirects and are bounded in size and time.
- **First-run setup** needs the operator's `SETUP_TOKEN`; an audit trail
  records every API request, with credentials removed from logged URLs.

### Query safety
- **Parameterized queries**: SQL is never built by string interpolation;
  graph filter keys must match `^[a-zA-Z_][a-zA-Z0-9_]*$`.
- **No `eval()`**: nothing a repository or a request holds is run as code. A project's configuration (its gate rules among it) is data, read through a schema, from a file of at most 256 KB.

### Runtime
- **Least privilege**: the Docker images run as a non-root user (UID 1001).

## Security Scanning

CI analyses this repository with Recurrsive itself and keeps the SARIF report
as a build artifact. GitHub's Dependabot alerts and security updates are on
for this repository (they open pull requests against `main`), and CI refuses a
change while what ships carries a known high or critical advisory
(`pnpm audit --prod --audit-level high`). Code scanning is not configured.

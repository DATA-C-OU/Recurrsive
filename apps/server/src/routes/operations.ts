/**
 * @module server/routes/operations
 *
 * Every operation of the API, by what a person comes to do with it, and what
 * it does in a sentence. The OpenAPI document, the page at `/api/docs` and
 * the reference on the website are printed from this table and from the
 * routes themselves (their address, role and schemas); a test holds the two
 * to each other, so a route is not added without a word on what it does, and
 * none is described that is not there.
 *
 * @packageDocumentation
 */

import { PRODUCT, pushHosts, teamSystems } from '#core';

/** Operations that serve one purpose. */
export interface Area {
  readonly id: string;
  readonly name: string;
  /** What the area is for, and what holds for all of it. */
  readonly says: string;
  /** Method and address, as the route is registered, and what it does. */
  readonly operations: Readonly<Record<string, string>>;
}

export const AREAS: readonly Area[] = [
  {
    id: 'signing-in', name: 'Signing in', says: 'A session token goes as `Authorization: Bearer`, an API key as `X-API-Key`. A session acts with the role its person has now, an API key never above the role they had when they made it.',
    operations: {
      'POST /api/v1/auth/login': 'Sign in with a username or an email: the session token and who it belongs to. Wrong passwords are counted, and past a limit the answer is 429.',
      'POST /api/v1/auth/logout': 'End this session.',
      'GET /api/v1/auth/me': 'Who is signed in, and with which role.',
      'POST /api/v1/auth/refresh': 'A new token for this session, with the role the account has now. The session still ends when it would have.',
      'PUT /api/v1/auth/change-password': 'Change your own password. Your other sessions end.',
      'GET /api/v1/auth/sessions': 'Your sessions that are open, and which of them this is.',
      'DELETE /api/v1/auth/sessions/:id': 'End one of your sessions, or anyone’s as an admin.',
      'POST /api/v1/auth/sessions/revoke-others': 'End all your sessions but this one.',
      'GET /api/v1/api-keys': 'Your API keys, never their values. An admin asks for everyone’s with `all`.',
      'POST /api/v1/api-keys': 'Create an API key that acts as you, up to 20. Its value is in this answer and never again. An API key cannot create one.',
      'DELETE /api/v1/api-keys/:id': 'Revoke an API key: your own, or anyone’s as an admin.',
      'POST /api/v1/auth/ws-ticket': 'A ticket that opens the event stream once, within 30 seconds.',
      'GET /ws': 'The event stream (WebSocket), opened with a ticket: analyses as they run, opportunities as they change.',
    },
  },
  {
    id: 'projects', name: 'Projects', says: 'One branch of one repository is one project, with its own results, decisions and history. An address takes a project’s id or its slug.',
    operations: {
      'GET /api/v1/projects': 'The projects, first the one that needs someone most: each with whether it passes its gate, what it asks, the one thing to do next, its latest health index and when it was analyzed.',
      'POST /api/v1/projects': 'Add a project without analyzing it yet.',
      'GET /api/v1/projects/:id': 'One project.',
      'PUT /api/v1/projects/:id': 'Rename a project, or change its repository and branch before its first analysis. An admin can also give the new address of a repository that moved, and say whether installed packages are looked up for known vulnerabilities and whether a model may read it.',
      'DELETE /api/v1/projects/:id': 'Delete a project and everything recorded about it.',
      'GET /api/v1/projects/compare/health': 'The projects ranked by their latest health index, with the average.',
    },
  },
  {
    id: 'analyses', name: 'Analyses', says: 'One analysis runs at a time and the others wait in line. A request is answered once its repository is cloned and its analysis runs, or, when others are before it, at once with its place in line.',
    operations: {
      'POST /api/v1/analyze': 'Analyze a project this server has again, named with `?project=` (or its only one, with nothing said), at the address and branch it has; or a repository by its address, or a directory this server is allowed to read, which becomes a project. Answers 202 with the project, and its place in line when it waits. Refused while that project is being analyzed or the line is full.',
      'GET /api/v1/analysis/status': 'Where the project’s analysis is: its phase, its progress, how many run before it, or why it failed.',
      'GET /api/v1/analysis/queue': 'What the server is analyzing now, and what waits, first in line first.',
      'GET /api/v1/analysis/history': 'The project’s analyses, newest first: the latest 100, and before those the last completed one of each week.',
      'GET /api/v1/analysis/compare': 'The latest analysis against an earlier one: how many findings and opportunities each had, the difference, and what became of each opportunity in between: fixed, come back, new, grown, or counted differently and why.',
      'GET /api/v1/analysis/brief': 'The model’s brief of the latest analysis: where to start, what is likely noise, what drives the health index. An earlier brief is kept while it still holds. Null when there is none.',
      'GET /api/v1/metrics/performance': 'How the project’s latest analysis went: its time, the lines of code it read, how dense the findings are and how connected the graph is.',
    },
  },
  {
    id: 'opportunities', name: 'What to do, and decisions', says: 'An opportunity is one thing to do, however many findings it closes. A decision on it stands until an analysis shows otherwise, and can be undone until the next analysis.',
    operations: {
      'GET /api/v1/inbox': 'What to do now and why: the one thing to do next, then everything that asks for a decision, a fix or an analysis, each once.',
      'GET /api/v1/opportunities': 'The project’s opportunities in rank order, a page at a time, the closed ones last, with the decisions recorded on them.',
      'GET /api/v1/opportunities/:id': 'One opportunity: each case with its code, the fix, its rank and the formula behind it, and what was decided.',
      'PATCH /api/v1/opportunities/:id': 'Record a decision on one opportunity. A rejection can give its reason and say whether the finding was wrong here.',
      'POST /api/v1/opportunities/:id/fix': 'Have the model write a fix of one case, which the rules prove on a copy of the project. The answer is at once; what came of it is on the opportunity, under `fixes`. Nothing changes in the repository.',
      'POST /api/v1/opportunities/:id/fix/pull-request': 'Open the proven fix of a case as a pull request in the project’s GitHub repository, where an admin turned that on: on a branch of its own that starts from the commit it was proven on. Nothing is merged. Answered with 200 when it was opened before. An opportunity nobody had decided on is accepted by it.',
      'POST /api/v1/opportunities/decisions': 'Record one decision on up to 200 opportunities. Those it cannot change are named with why, and the others are changed.',
      'POST /api/v1/opportunities/decisions/undo': 'Take back the latest decision on each of up to 200: it stands again as it did before. One decided before the latest analysis cannot be taken back, and is named with why.',
      'GET /api/v1/gate': 'Whether the project passes its gate as it stands, what fails it, and the rules in force.',
      'GET /api/v1/outcomes': 'What analyses verified of the opportunities: fixes, progress, fixes that came back, what is no longer detected. Newest first, 100 unless you ask for more.',
    },
  },
  {
    id: 'asking', name: 'Asking in words', says: 'A question is answered by the model configured on the server, from what the person who asks may read: it looks things up through the operations of this page, as them. A conversation is its person’s own; nobody else reads it, an admin included.',
    operations: {
      'GET /api/v1/ask': 'Whether questions are answered here and by which model, or why they are not.',
      'POST /api/v1/ask': 'Ask. The answer is told as it is made, as events of a stream (`data:` and a JSON object that says what it `is`): `conversation` (its id and title), `step` and `step_done` for each thing looked up, `text` a piece at a time, `aside` when the pieces so far were said on the way to a look-up, `card` for a change it proposes, and `done` with the answer as it is kept. Leaving does not end it: the answer is kept with the conversation. Refused without a model, when an admin turned it off, and while three of your answers are being made.',
      'GET /api/v1/ask/conversations': 'Your conversations, the latest first. The newest 100 are kept.',
      'GET /api/v1/ask/conversations/:id': 'One of your conversations: what was asked, what was answered, what was looked up for it, and the cards with what became of each.',
      'DELETE /api/v1/ask/conversations/:id': 'Delete one of your conversations.',
      'POST /api/v1/ask/conversations/:id/stop': 'Stop the answer being made. What was looked up is kept, and that you stopped it.',
      'POST /api/v1/ask/conversations/:id/cards/:card': 'Do what a card says (`press`), as you and through the operation of the page’s own button, with its role and its place in the audit trail; or set it aside (`dismiss`). Once.',
    },
  },
  {
    id: 'agents', name: 'Agents, over MCP', says: 'This server is a Model Context Protocol server at `/mcp`: an agent is given that address, asks its person in the dashboard, and acts for them with the role they give it. An API key works too, as `X-API-Key` or as a bearer. `?project=` in the address names the project it is about when a call names none.',
    operations: {
      'POST /mcp': 'One message of the protocol (Streamable HTTP, without sessions). The tools and resources offered are those the role may use, and each goes through the operations of this page, as the person it acts for.',
      'GET /mcp': 'Answers 405, as the protocol asks of a server that says nothing unasked.',
      'DELETE /mcp': 'Answers 405: there is no session to end.',
      'GET /.well-known/oauth-protected-resource/mcp': 'Where an agent asks to be let in (RFC 9728): every 401 of `/mcp` names this address.',
      'GET /.well-known/oauth-authorization-server': 'How it asks: OAuth 2.1 with a code and an S256 challenge, for programs that keep no secret (RFC 8414).',
      'POST /oauth/register': 'An agent says what it is called and where it is answered, and gets an id made of that (RFC 7591). One that has a description at an https address of its own uses that address instead.',
      'POST /oauth/token': 'What its person agreed to, traded for a pass that works an hour and one that gets the next.',
      'POST /oauth/revoke': 'The agent is done: every pass it has stops working (RFC 7009).',
      'POST /api/v1/agents/asking': 'Which program asks, where it is answered, and what you may let it do: what the page of the dashboard shows you.',
      'POST /api/v1/agents': 'Let it act for you, up to a role that is not above yours, or say no; the answer is where your browser takes that. Only a person signed in says this.',
      'GET /api/v1/agents': 'The agents that may act for you, the last used first.',
      'DELETE /api/v1/agents/:id': 'End one of your agents, or anyone’s as an admin: what it gets in with stops working at once.',
    },
  },
  {
    id: 'command-line', name: 'The command line', says: 'This server hands out the command line that matches it, with everything it needs, to whoever runs one line with its address, or its dashboard’s: `curl -fsSL <address>/install.sh | sh`, and in PowerShell on Windows `irm <address>/install.ps1 | iex`. Nobody signs in for it: it is the open-source program, the same for everyone.',
    operations: {
      'GET /install.sh': 'The installer for Linux and macOS, as text to read or to run. It says at its top what it writes, and takes `--remove`.',
      'GET /install.ps1': 'The installer for Windows, in PowerShell: the same, with `-Remove`.',
      'GET /install/:file': 'The archive the two fetch and check, by the name they give it. Another name answers 404: the server has moved to another version since.',
    },
  },
  {
    id: 'findings', name: 'Findings and health', says: 'What the rules found in the latest analysis, place by place, before it is grouped into things to do.',
    operations: {
      'GET /api/v1/findings': 'The findings, the most severe first, a page at a time, with their places, evidence and confidence. Asked by severity, category, health dimension, rule, or where: a text a place\'s path contains, so what was found in a file or a directory.',
      'GET /api/v1/findings/:id': 'One finding, with the code of its places.',
      'GET /api/v1/findings/summary': 'What a listing of findings counts, asked by the listing\'s own filter: how many it holds, and how many findings each severity, category, analyzer and rule has with the rest of the filter kept. Asked nothing, the counts of the whole analysis.',
      'GET /api/v1/findings/suppressed': 'What the repository says to leave out, with each reason; the suppressions that matched nothing, and those that cannot apply.',
      'GET /api/v1/health-score': 'The health index and each dimension’s score, with the formula.',
      'GET /api/v1/health-score/history': 'The health index at the end of each completed analysis on record, oldest first, with a letter grade.',
      'GET /api/v1/analytics/summary': 'How findings, opportunities and health moved over the analyses.',
      'GET /api/v1/analytics/top-categories': 'The findings by category, the most frequent first.',
    },
  },
  {
    id: 'graph', name: 'The code and its connections', says: 'What an analysis read: files, functions, routes, packages and models, and how they are connected.',
    operations: {
      'GET /api/v1/search': 'Find opportunities and findings by name, text, file or id, and code by name, path or description, the closest first.',
      'GET /api/v1/graph/map': 'The parts the system is made of (its packages, or the folders of a single one), top to bottom, what each imports of the others, the circles among them with the files that close them, and how many open opportunities each holds; of the project or of one folder.',
      'GET /api/v1/graph/stats': 'How many entities and relationships there are of each kind.',
      'GET /api/v1/graph/search': 'Entities whose name, path or description contains any of the words, the closest first.',
      'GET /api/v1/graph/entities': 'The entities, a page at a time: what the most depends on first, each with how many entities depend on it directly (`dependents`).',
      'GET /api/v1/graph/entities/:id': 'One entity, by its path, its qualified name or its id: where it is, what is known of it and what it is connected to.',
      'GET /api/v1/graph/entities/:id/connections': 'What an entity is connected to, grouped by kind and direction, with how many there are of each and a page of them.',
      'GET /api/v1/graph/entities/:id/neighbors': 'The entities within a few steps of one, and the relationships between them.',
      'GET /api/v1/graph/entities/:id/dependence': 'What depends on an entity, directly and through others (`in`: what a change of it could affect), or what it depends on (`out`): how many, of which kinds, the nearest of them, and with `to` the shortest way to another.',
      'GET /api/v1/graph/export/:format': 'The whole graph as a file: `json` or `graphml`.',
    },
  },
  {
    id: 'timeline', name: 'What changed over time', says: 'Made from the analyses on record and what became of the opportunities, and nothing else.',
    operations: {
      'GET /api/v1/timeline': 'The project’s history in one answer: its completed analyses, oldest first, its trends, its months and all its events, newest first.',
      'GET /api/v1/timeline/snapshots': 'One entry for each completed analysis on record, newest first.',
      'GET /api/v1/timeline/months': 'What each month left the project at, what was verified in it and how long fixes took, newest first.',
      'GET /api/v1/timeline/trends': 'The health index and each dimension over the analyses.',
      'GET /api/v1/timeline/events': 'What happened, newest first, a page at a time; `type` asks for one kind, and `by_type` says how many there are of each. Analyses that found the same, with nothing between them, are one event: `metadata.analyses` says how many and `metadata.since` when the first was.',
    },
  },
  {
    id: 'reports', name: 'Reports and schedules', says: 'A schedule can analyze the project again before it writes its report.',
    operations: {
      'GET /api/v1/reports/:format': 'The report of the latest analysis: `markdown`, `html`, `json` or `sarif`.',
      'GET /api/v1/schedules': 'The schedules, and when each runs next.',
      'POST /api/v1/schedules': 'Write a project’s report on a schedule, given as a cron expression in UTC, no more often than every 15 minutes. The project is analyzed again first unless `reanalyze` is false.',
      'PUT /api/v1/schedules/:id': 'Change a schedule, pause it or start it again.',
      'DELETE /api/v1/schedules/:id': 'Delete a schedule, with its runs and the reports they wrote.',
      'POST /api/v1/schedules/:id/run': 'Run a schedule now. Answers at once with the run, which goes on after.',
      'GET /api/v1/schedules/history': 'The runs of every schedule, newest first, with the files each wrote.',
      'GET /api/v1/schedules/runs/:runId/:format': 'Download a file a run wrote. The server keeps the newest 500.',
    },
  },
  {
    id: 'rules', name: 'Rules and settings', says: 'What the server checks, and what an analysis does when its request does not say.',
    operations: {
      'GET /api/v1/rules': 'Every rule: what it finds, how sure it is and why, the languages it reads, its fix, what it found in the projects here and what was decided of it, and whether it is on.',
      'GET /api/v1/rules/:id': 'One rule, as the list has it, and an example of it in each language it reads: the change from what it finds to what it advises, checked by the rule itself.',
      'PUT /api/v1/rules/:id': 'Turn a rule on or off for every project.',
      'GET /api/v1/config': 'The settings in force.',
      'PATCH /api/v1/config': 'Change what every analysis does by default: the analyzers it runs, whether a model reads it, whether installed packages are looked up, whether lines of code are kept; and whether people may ask in words. Turning off the keeping of lines deletes the lines already kept.',
    },
  },
  {
    id: 'production', name: 'Production metrics', says: 'What the project’s own deployment measures, read from its Prometheus endpoint.',
    operations: {
      'GET /api/v1/production': 'The latest read: the series, the alerts that fire, the AI spend measured, or why it failed.',
      'PUT /api/v1/production/source': 'Connect the project to its metrics and read them at once. The token is stored encrypted and never returned.',
      'DELETE /api/v1/production/source': 'Disconnect the project from its metrics, and delete the latest read.',
      'POST /api/v1/production/read': 'Read the metrics now.',
    },
  },
  {
    id: 'connections', name: 'Repositories, pushes, issues and pull requests', says: 'What the server may reach on your git host, and where your team works its issues. A token is stored encrypted and never returned.',
    operations: {
      'GET /api/v1/git-credentials': 'The hosts the server holds a token for, never the tokens.',
      'PUT /api/v1/git-credentials/:host': 'Store a read-only token for cloning private repositories of a host.',
      'DELETE /api/v1/git-credentials/:host': 'Remove a host’s token.',
      'GET /api/v1/model': 'The language model this server asks, where that was set, and who one can be had from. Never a key.',
      'POST /api/v1/model/offers': 'The models a key opens. Asking proves the key and spends nothing; nothing is kept.',
      'PUT /api/v1/model': 'Choose the model this server asks. Refused when the provider does not take the key or lists no such model, and where the server’s environment names one.',
      'DELETE /api/v1/model': 'Forget the model that was chosen, and its key.',
      'GET /api/v1/push-hook': 'Whether a push analyzes its project again, with the address a git host tells this server at, and what to enter in each.',
      'POST /api/v1/push-hook/secret': 'Turn it on, or give it a new secret. The secret is in this answer and never again.',
      'DELETE /api/v1/push-hook': 'Turn it off, and delete the record of its deliveries.',
      'GET /api/v1/push-hook/deliveries': 'The latest 50 deliveries from GitHub, newest first, and what was done with each.',
      'POST /api/v1/hooks/push': `Where a git host tells of a push: ${pushHosts('or')}. Each proves in its own way that it has the secret: by a signature, by the token it sends, or as a password.`,
      'POST /api/v1/hooks/github': 'The same, at the address GitHub was given before there were others.',
      'GET /api/v1/connections': `The systems that can be connected (${teamSystems('and')}), the accounts there are, never a token, and every project: its repository, where its opportunities are worked as issues, and whether a proven fix may be opened for review.`,
      'PUT /api/v1/connections/accounts': `Save the token ${PRODUCT.name} works with in a system. The system is asked whose it is first: one it does not take is not saved.`,
      'DELETE /api/v1/connections/accounts': 'Remove the token of a host. What was opened with it stays.',
      'GET /api/v1/connections/places': 'Where the issues of a project can go in a tracker beside the repository: the projects of a Jira or an Azure DevOps organization, the teams of a Linear. None for a system that keeps them in the repository.',
      'PUT /api/v1/connections/projects/:project': `Turn on or off what ${PRODUCT.name} does for a project where its team works: \`issues\`, its opportunities worked as issues, in the place \`issues_in\` names or its repository’s own (one is opened at once for each already accepted, and a verified fix closes it), and \`pull_requests\`, proven fixes opened by whoever presses for it. Nothing about security or privacy is opened where anyone reads it.`,
    },
  },
  {
    id: 'webhooks', name: 'Webhooks', says: `What the server tells others, and when: a channel in Slack, Microsoft Teams, Google Chat or Discord, or a system of your own. A signed delivery carries \`${PRODUCT.header}Signature\`.`,
    operations: {
      'GET /api/v1/webhooks': 'The webhooks: where each posts, what it is sent, and how its deliveries went.',
      'POST /api/v1/webhooks': 'Post what happens to an address, which is enough: a channel gets messages about what somebody has something to do about, a system every event as JSON, signed when a secret is given. It is sent a test at once, and `last_delivery` says how that went.',
      'PATCH /api/v1/webhooks/:id': 'Change where a webhook posts, what it is sent or in which form; pause it or start it again.',
      'DELETE /api/v1/webhooks/:id': 'Delete a webhook and the record of its deliveries.',
      'POST /api/v1/webhooks/:id/test': 'Send a webhook the event `test` now, paused or not, and say how it went.',
      'GET /api/v1/webhooks/:id/deliveries': 'A webhook’s deliveries on record, newest first, each with the status it was answered or why it failed.',
      'GET /api/v1/webhooks/events': 'The events a webhook can be sent, and when each happens.',
      'GET /api/v1/webhooks/formats': 'The forms a delivery takes, how the addresses of each look, and what each is sent when nobody says.',
    },
  },
  {
    id: 'people', name: 'People', says: 'An account is `viewer`, `analyst` or `admin`. The only active admin cannot be demoted, disabled or deleted.',
    operations: {
      'GET /api/v1/users': 'The accounts: when each last signed in, and in how many browsers and with how many API keys it can get in now.',
      'GET /api/v1/users/:id': 'One account.',
      'PUT /api/v1/users/:id': 'Change an account’s names or its role, or disable it. A new role and disabling end its sessions. You cannot lower or disable your own.',
      'DELETE /api/v1/users/:id': 'Delete an account: its sessions end and its API keys are revoked.',
      'GET /api/v1/users/:id/access': 'What an account can get in with now: each open session, each API key and each agent that acts for it. They are ended with `DELETE /api/v1/auth/sessions/{id}`, `/api/v1/api-keys/{id}` and `/api/v1/agents/{id}`.',
      'DELETE /api/v1/users/:id/sessions': 'Sign an account out of every browser it is signed in to. Its API keys go on working.',
      'POST /api/v1/users/:id/password-link': 'A link by which the person of an account chooses a new password, good for a day and for one use, in place of any the account had. Their password works until then. The link’s token is in this answer and never again.',
      'GET /api/v1/invites': 'The invitations nobody has used yet, and those that ran out in the last month.',
      'POST /api/v1/invites': 'Invite an email address, with a role: a link good for 7 days and for one use, in place of any the address had. No email is sent: the link is in this answer and never again.',
      'DELETE /api/v1/invites/:id': 'Withdraw an invitation: its link stops working.',
      'POST /api/v1/links/open': 'What a link is for: to join (`join`), to choose a new password (`password`) or to sign in on a person’s own computer (`sign-in`), and for whom. Asking does not use it.',
      'POST /api/v1/links/use': 'Use a link: choose a password, and a username when joining; one to sign in needs neither. The account is made, or given the password and its sessions end, and it is signed in.',
      'GET /api/v1/audit': 'What was asked of the server, by whom and with which answer, newest first, a page at a time. The newest 20,000 changes and 5,000 reads are kept unless set otherwise.',
    },
  },
  {
    id: 'sso', name: 'Single sign-on (SSO)', says: 'SAML 2.0. A browser completes it through the dashboard.',
    operations: {
      'GET /api/v1/sso/public': 'The providers a sign-in page offers.',
      'GET /api/v1/sso/login/:provider': 'Start signing in: the address of the identity provider to send the browser to.',
      'POST /api/v1/sso/callback/:provider': 'Where the identity provider posts its signed answer.',
      'POST /api/v1/sso/exchange': 'Exchange the one-time code of a sign-in for a session.',
      'GET /api/v1/sso/metadata/:provider': 'This server’s metadata for an identity provider, as XML.',
      'GET /api/v1/sso/providers': 'The identity providers set up.',
      'GET /api/v1/sso/providers/:id': 'One identity provider.',
      'PUT /api/v1/sso/providers/:id': 'Set up an identity provider or change it: its address and certificate, and the role each of its groups gives.',
      'DELETE /api/v1/sso/providers/:id': 'Remove an identity provider and end the sessions of those who sign in through it. Refused when every active admin does.',
      'GET /api/v1/sso/service-provider/:id': 'What to enter at the identity provider: this server’s entity ID and answer address.',
    },
  },
  {
    id: 'server', name: 'The server itself', says: 'Whether it runs, what it was built from, its first account and its backups.',
    operations: {
      'GET /health': 'Whether the server answers, and which version and commit it runs.',
      'GET /api/v1/health': 'The same, for whoever is signed in.',
      'GET /api/v1/health/detailed': 'The server’s process: its build, store, memory, processor and platform.',
      'GET /api/v1/setup/status': 'Whether the first account is still to be created.',
      'POST /api/v1/setup': 'Create the first account, an admin, and sign in. The setup token is needed in production, or where one is set. Refused once there is an account.',
      'GET /api/v1/backups': 'The backups kept, newest first, and how often one is taken.',
      'POST /api/v1/backups': 'Take a backup now, on the server’s disk, and remove the oldest beyond the number kept. With PostgreSQL it holds the graphs only: dump the database yourself.',
      'GET /api/v1/openapi.json': 'This description, as an OpenAPI 3.1 document.',
      'GET /api/docs': 'This description, as a page.',
    },
  },
];

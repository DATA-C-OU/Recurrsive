/**
 * Everything the product sends out of the machine it runs on, and everything
 * its server keeps. One table for every page that says so: the page about
 * data shows it, and a test (data-handling.test.ts) holds it to the code, so
 * a new connection or a new stored table cannot ship without its row here.
 */

import { PRODUCT } from '@/lib/product';
import { teamSystems } from '@/lib/team-systems';

/** One kind of request that leaves the machine. */
export interface Sent {
  /** Who receives it. */
  to: string;
  /** The same in two words, for a picture of them all; two kinds of request to one receiver have one name. */
  name: string;
  /** What is in it, and what is left out. */
  what: string;
  /** Who turns it on, and how: none is on by itself. */
  when: string;
  /** The files that make the request, from the root of the repository. */
  code: string[];
}

/** One kind of record the server keeps. */
export interface Kept {
  what: string;
  /** What is in it. */
  holds: string;
  /** How long, and what removes it. */
  until: string;
  /** Where the server keeps it, by the names its store uses. */
  tables: string[];
}

export const SENT: readonly Sent[] = [
  {
    to: 'The git host of a repository',
    name: 'Your git host',
    what: 'The repository’s address and branch, with the access token saved for that host when there is one. Nothing is pushed.',
    when: 'A project is given by its git address: each time it is analyzed or a fix of it is written, and every 15 minutes while the server keeps it current, to ask which commit its branch is at (an admin turns that off, for all projects or one)',
    code: ['apps/server/src/checkout.ts'],
  },
  {
    to: 'The same git host, from a pipeline',
    name: 'Your git host',
    what: 'The id of a commit, or the name of a branch: the other side of a change, where the job’s checkout does not have it. With what that checkout itself signs in with. Nothing is pushed.',
    when: `\`${PRODUCT.command} change\` runs in a pipeline, on a checkout that lacks the commit it compares with`,
    code: ['apps/cli/src/local/pipeline.ts'],
  },
  {
    to: 'A model provider, when its key is checked',
    name: 'Your model provider',
    what: 'The key, to ask which models it opens: nothing about a project, and nothing it charges for.',
    when: `Somebody chooses a language model: an admin in the settings, or a person with \`${PRODUCT.command} model\``,
    code: ['packages/reasoning/src/llm/models.ts'],
  },
  {
    to: 'The model provider you choose',
    name: 'Your model provider',
    what: 'The evidence of open opportunities, short excerpts of the code it points at and of code that bears on it, the commits a finding from the history counted (day, id and subject, never their authors), and the analysis’s own figures. Every credential the secret patterns recognize is redacted first.',
    when: 'A model is chosen, and an analysis is explained: because an admin said so for the workspace or for the project, or because somebody asked for it',
    code: ['packages/reasoning/src/llm/anthropic-adapter.ts', 'packages/reasoning/src/llm/openai-adapter.ts'],
  },
  {
    to: 'The same model provider, when somebody asks a question in words',
    name: 'Your model provider',
    what: 'The question, what was said before in that conversation, and what the assistant looks up for it with that person’s own rights: findings and opportunities with their excerpts of code, how files are connected, history, decisions and settings. Credentials are redacted first. Nothing about a project whose settings say that no model may read it.',
    when: 'A model is chosen, an admin has not turned the assistant off, and somebody asks',
    code: ['packages/reasoning/src/llm/anthropic-adapter.ts', 'packages/reasoning/src/llm/openai-adapter.ts'],
  },
  {
    to: 'The same model provider, when somebody has a fix written',
    name: 'Your model provider',
    what: 'What is wrong in one case and what its rule advises, and the files the case is in: six at most, whole up to 600 lines, longer ones in part; and lines elsewhere in the project that show how it does the same thing: those chosen by rule, and those the model asks to see. Credentials are redacted first. Nothing about a project whose settings say that no model may read it.',
    when: `A model is chosen, and somebody presses “Write a fix”, runs \`${PRODUCT.command} fix\` or has an agent ask for one`,
    code: ['packages/reasoning/src/llm/anthropic-adapter.ts', 'packages/reasoning/src/llm/openai-adapter.ts'],
  },
  {
    to: 'osv.dev',
    name: 'osv.dev',
    what: 'The names and versions of the packages the lockfiles install. Names under a scope that the project’s .npmrc keeps on another registry, and Go modules that its builds take as private (GOPRIVATE), are left out.',
    when: 'The lookup of known vulnerabilities is asked for: by a project, a repository’s configuration, the workspace or a command',
    code: ['packages/engine/src/vulnerabilities.ts'],
  },
  {
    to: 'Your deployment’s metrics address',
    name: 'Your metrics',
    what: 'One read, with the token saved for it. Nothing about the code.',
    when: 'A metrics address is given for a project, or to a command',
    code: ['packages/engine/src/runtime.ts', 'apps/server/src/production.ts'],
  },
  {
    to: `Where your team tracks its work: ${teamSystems('or', 'issues')}`,
    name: 'Your issue tracker',
    what: 'An opportunity’s problem, files and lines, recommended fix and severity, a comment as its fix progresses, and the reason written with a decision. One about security or privacy is never opened where anyone can read it.',
    when: 'An admin turns issues on for a project, and somebody accepts an opportunity',
    code: ['apps/server/src/connections/accounts.ts'],
  },
  {
    to: `The repository itself, on ${teamSystems('or', 'reviews')}`,
    name: 'Your pull and merge requests',
    what: 'The commit of a proven fix, on a branch of its own, and what the request says: what was wrong and where, what was checked, what is left to you, and the model that wrote it. One about security or privacy is never opened on a public repository.',
    when: 'An admin turns this on for a project, and somebody presses to open a fix',
    code: ['apps/server/src/connections/accounts.ts', 'apps/server/src/checkout.ts'],
  },
  {
    to: 'The site a coding agent says describes it',
    name: 'A coding agent’s site',
    what: 'A request for the address the agent gave, and nothing else.',
    when: 'Somebody is asked whether that agent may act for them',
    code: ['apps/server/src/agents/clients.ts'],
  },
  {
    to: 'Webhook addresses you register: a channel in Slack, Microsoft Teams, Google Chat or Discord, or a system of yours',
    name: 'Your channels and webhooks',
    what: 'What happened: the project’s name, counts, and the titles, rules, severities and status changes of opportunities, with the reason written for a change, why an analysis failed, and a link to the dashboard. No code.',
    when: 'An admin registers an address, for the events, projects and severities it is to be sent',
    code: ['apps/server/src/deliveries/webhooks.ts'],
  },
  {
    to: `Your own ${PRODUCT.name} server`,
    name: 'Your own server',
    what: 'What the command or the tool asks for, with your session or API key.',
    when: 'You signed in to a server on your computer, or named one, and ask the command line or the MCP tools something of it',
    code: ['apps/cli/src/sign-in.ts', 'packages/client/src/machine.ts'],
  },
];

/** Everybody a request can go to, each once. */
export const RECEIVERS: readonly string[] = [...new Set(SENT.map((s) => s.name))];

export const KEPT: readonly Kept[] = [
  {
    what: 'Accounts',
    holds: 'Username, e-mail address, display name, role, when they last signed in, and a scrypt hash of the password or the name of the identity provider',
    until: 'An admin deletes the account',
    tables: ['users', 'user_index_username', 'user_index_email', 'last_sign_ins'],
  },
  {
    what: 'Sessions',
    holds: 'Whose it is, how they signed in, the address and browser it was opened from, when it was last used',
    until: 'A day after it ends; it ends after 7 days at most (SESSION_MAX_AGE_HOURS)',
    tables: ['auth_sessions', 'sso_codes'],
  },
  {
    what: 'API keys, and links to join or to a new password',
    holds: 'A key’s name, owner and last use; for a link, the invited e-mail address and role or whose account it is; the key and the link themselves only as hashes',
    until: 'A key is revoked or loses its owner; a link is used, replaced or withdrawn, or 30 days after it ran out',
    tables: ['api_keys', 'api_key_id_index', 'links'],
  },
  {
    what: 'Agents that may act for a person',
    holds: 'What the agent calls itself and the site that says so, whose it is, what it may do, when it was last used; what it gets in with only as hashes',
    until: 'Its person or an admin ends it, nobody uses it for 90 days, or the account is deleted',
    tables: ['agents', 'agent_passes'],
  },
  {
    what: 'The audit trail',
    holds: 'Every API request: who, when, what, from which address and browser. Credentials are taken out of the addresses it records.',
    until: 'Newer entries replace it: the last 20,000 changes and 5,000 reads are kept (AUDIT_MAX_EVENTS, AUDIT_MAX_READS). A deleted account’s entries stay until then.',
    tables: ['audit_events', 'audit_reads'],
  },
  {
    what: 'A project’s analyses',
    holds: 'Findings and the opportunities they make, with a few lines of code around each place they point at (at most 2 million characters of the latest analysis), the decisions on them, what the model wrote (its explanations, and the last fix asked for of each finding), the last 100 runs and before them one a week for 10 years, the last 5,000 verified outcomes, the knowledge graph (the names of files, functions, routes and packages, and how they connect), and what was read of each file, so that the next analysis reads only what changed. Of the git history, counts and dates; never who the authors are.',
    until: 'An admin deletes the project',
    tables: ['projects', 'analysis_cache', 'analysis_code', 'analysis_history', 'outcomes', 'standings', 'running_analyses', 'waiting_analyses', 'production_signals', 'project_looks', 'issue_tracking', 'issue_links', 'pull_request_projects', 'fixes'],
  },
  {
    what: 'Questions asked in words',
    holds: 'Each conversation with the assistant: the questions, the answers, what was looked up, and the changes proposed. Its person’s own: no route gives it to anybody else, an admin included',
    until: 'Its person deletes it, their account or the project it is about is deleted, or they have 100 newer ones',
    tables: ['conversations'],
  },
  {
    what: 'Scheduled reports',
    holds: 'The schedule, its last 2,000 runs, and the 500 newest files they wrote',
    until: 'The schedule or its project is deleted',
    tables: ['schedules', 'schedule_runs', 'schedule_files'],
  },
  {
    what: 'Connections',
    holds: 'Addresses, and the tokens, keys and secrets for them encrypted with AES-256-GCM, a language model’s key and a webhook’s address too; a single sign-on provider’s settings',
    until: 'An admin removes the connection',
    tables: ['git_credentials', 'connections', 'production_sources', 'webhooks', 'push_hook', 'sso_configs', 'model'],
  },
  {
    what: 'What was delivered',
    holds: 'The outcome of the last 5,000 webhook deliveries and 200 pushes received',
    until: 'Newer ones replace it',
    tables: ['webhook_deliveries', 'push_deliveries'],
  },
  {
    what: 'The server’s own settings',
    holds: 'Rules turned off, how analyses run by default, tokens the model used each day, which server is running',
    until: 'They are changed',
    tables: ['rule_config', 'analysis_settings', 'model_usage', 'system', 'server_instances'],
  },
];

/** What leaves the machine, in one sentence, for the pages that do not show the table. */
export const LEAVES_ONLY_WHEN_TURNED_ON =
  'Self-hosted: your code and results stay on your infrastructure. What leaves it goes where you point it, and only if you turn it on: the model provider, the vulnerability lookup, your issue tracker and pull requests, webhooks';

/**
 * Security rules over code, configuration, CI and container facts.
 */

import { inCode, listed, plural } from '#core';
import type { DangerousCallFact, SecretFact, SecretKind } from '#core';
import type { Rule, RuleHit } from './framework.js';
import { perFile } from './framework.js';
import { saysHow, saysWhich } from './request-data.js';

const STRONG_SECRET: Set<SecretKind> = new Set([
  'aws_access_key', 'openai_key', 'anthropic_key', 'github_token', 'stripe_secret_key', 'slack_token', 'google_api_key', 'private_key',
]);

function dangerous(kind: DangerousCallFact['kind'][], filter: (d: DangerousCallFact) => boolean) {
  return (facts: { dangerous: DangerousCallFact[] }, isProduct: (f: string) => boolean): DangerousCallFact[] =>
    facts.dangerous.filter((d) => kind.includes(d.kind) && isProduct(d.loc.file) && filter(d));
}

/** The function something is in, when it has a name to say. */
const named = (symbol: string | undefined): string => {
  const last = symbol?.split('.').pop();
  return last && !last.startsWith('<') ? ` (in ${last})` : '';
};

/**
 * A configuration nobody deploys, by its name or its directory: a template to
 * copy, one for development, tests or a build's own services, a description of
 * an API, a manifest of packages, a table of translations.
 */
const FOR_SHOW = [
  /(^|[/._-])(examples?|samples?|templates?|tmpl|tpl|dist|defaults?|local|dev|devel|development|debug|tests?|testing|e2e|ci|demo|mock|override)([/._-]|$)/i,
  /(^|\/)(\.github|\.gitlab[^/]*|\.circleci|\.devcontainer|\.vscode|l10n|i18n|locales?|lang|translations?|messages)(\/|$)|(^|\/)[^/]*(pipelines?|travis|appveyor|openapi|swagger|postman)[^/]*\.(ya?ml|json)$/i,
  /(^|\/)(package|composer|bower|tsconfig[^/]*)\.json$/i,
];
/** A Compose file: it starts the services it gives the passwords to. */
const COMPOSE = /(^|\/)(docker-)?compose[^/]*\.ya?ml$/i;

/** What a configuration writes out, by the names: "MYSQL_PASSWORD, MYSQL_ROOT_PASSWORD and the password of a connection string". */
const writtenOut = (found: readonly SecretFact[]): string => {
  const names = [...new Set(found.flatMap((s) => s.name ?? []))];
  return listed([...names, ...(found.some((s) => s.name === undefined) ? ['the password in a connection string'] : [])]);
};

export const securityRules: Rule[] = [
  {
    id: 'security.hardcoded-credential',
    reads: 'repository',
    title: 'Credentials committed to the repository',
    knownAs: ['leaked secret', 'committed API key', 'CWE-798'],
    category: 'security',
    severity: 'critical',
    precision: 0.9,
    basis: 'Text, in every language and format. Keys by the format their provider gives them (AWS, OpenAI, Anthropic, GitHub, Stripe, Slack, Google, PEM private keys with their key material): critical. A value given to the name of a secret (`password`, `client_secret`, `api_key`), and the password in a connection string, where the value reads as a real one: in product code, between quotes, and in configuration (YAML, JSON, TOML, INI, properties, `.env`, a Dockerfile, Terraform, XML, the name and value pairs of Kubernetes): high, and medium in a Compose file, which starts the services it gives the passwords to. Not a placeholder, a reference to where the secret is kept, a template, a hash, an encrypted text, a commented line, a key made for browsers (the Maps script, a Firebase web app, Stripe\'s publishable key, PostHog) or the key of a certificate for localhost; nor what is in tests, fixtures, documents, translations, or a file whose name says that it is an example, a template, or for development, tests or CI',
    rationale: 'Anyone with read access to the repository or its history can use these credentials. Removing the line does not help: the secret stays in git history until it is rotated.',
    fix: 'Rotate the credential now, then load it from a secret store or an environment variable. A configuration names the variable and holds no value: `${DB_PASSWORD:?}` in a Compose file stops it from starting without one. Add a secret scanner (e.g. gitleaks) to CI.',
    checkYourself: 'Replace the credential where it was issued, if you have not: it stays in the git history, and works for whoever read it until it is revoked.',
    effort: { baseHours: 1, perOccurrenceHours: 1 },
    check: (facts, ix) => {
      const relevant = facts.secrets.filter((s) => {
        const role = ix.role(s.loc.file);
        return role !== 'test' && role !== 'fixture' && role !== 'docs' && !s.inTest;
      });
      // The key of a certificate for localhost guards nothing but its developer's own machine
      const strong = relevant.filter((s) => STRONG_SECRET.has(s.kind) && !(s.kind === 'private_key' && /localhost/i.test(s.loc.file)));
      const given = relevant.filter((s) => !STRONG_SECRET.has(s.kind));
      const weak = given.filter((s) => !s.inConfiguration && ix.isProduct(s.loc.file));
      const configured = given.filter((s) => s.inConfiguration && ix.role(s.loc.file) !== 'example' && !FOR_SHOW.some((name) => name.test(s.loc.file)));
      return [
        ...perFile(strong, (file, l) => `${file} contains ${l.map((s) => (s.kind === 'private_key' ? 'a private key' : `${s.kind.replace(/_/g, ' ')} ${s.preview}`)).join(', ')}.`),
        ...perFile(weak, (file, l) => `${file} assigns ${plural(l.length, 'literal value')} to password/secret-named variables (${l.map((s) => s.preview).join(', ')}).`,
          () => ({ severity: 'high', confidence: 0.6 })),
        ...perFile(configured, (file, l) => `${file} writes out ${plural(l.length, 'credential')}: ${writtenOut(l)}.`,
          // Whoever starts a Compose file gets services with the passwords everybody can read; elsewhere it is what a running system uses
          (file) => ({ severity: COMPOSE.test(file) ? 'medium' : 'high', confidence: 0.6 })),
      ].map((h) => ({ ...h, key: `${h.key}:${h.severity ?? 'critical'}` }));
    },
  },
  {
    id: 'security.sql-built-from-input',
    languages: ['js', 'python', 'go'],
    title: 'SQL built from request input',
    knownAs: ['SQL injection', 'SQLi', 'CWE-89'],
    category: 'security',
    severity: 'high',
    precision: 0.6,
    basis: 'AST data flow: request input (the body, query, params, headers, and what a framework hands a page, a loader, a server action or a procedure of them) is written into the text of a query, where the query is run, in a variable first, in a clause that goes on from a text the code was handed (`${base} where name = ...`), or in a piece a query builder takes raw. Followed through variables, objects and lists, and from the function that reads it through the calls that hand it on, across files, with those calls shown. Not in the text: a placeholder, a number, a value escaped for SQL, a column looked up in the project\'s own table, a value found in a collection the code holds itself (a list, a table, the names a model has) or matched whole by a pattern, wherever that is known to hold, what the type it was read into holds to a number (Go, FastAPI), to listed words or a pattern, or its class checks (FastAPI), and what a function of the project returns that carries nothing it was handed, or only what it found allowed. What a package made of a value another function handed on is not followed, nor in Go a function kept in a table and called from there',
    rationale: 'Interpolating request data into SQL allows SQL injection: reading or modifying other tenants\' data, or the whole database.',
    fix: 'Pass values as bound parameters ($1, ?, :name); for identifiers (columns, sort keys) map input through an allow-list of known names.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.5 },
    check: (_facts, ix) => perFile(
      ix.requestData.queries((f) => ix.isProduct(f)),
      (file, l) => `${plural(l.length, 'query', 'queries')} in ${file} ${l.length === 1 ? 'is' : 'are'} written with request data: ${l.map((d) => inCode(d.snippet)).join('; ')}.${saysHow(l)}`,
    ),
  },
  {
    id: 'security.request-chooses-server-url',
    languages: ['js', 'python', 'go'],
    title: 'Server requests to a URL the request chose',
    knownAs: ['server-side request forgery', 'SSRF', 'CWE-918'],
    category: 'security',
    severity: 'high',
    precision: 0.75,
    basis: 'AST data flow: request input (the body, query, params, headers, and what a framework hands a page, a loader, a server action or a procedure of them) is what a server-side request\'s address starts with, so it decides the host: fetch, axios, got, ky, needle, superagent, request, undici, ofetch and Node\'s http and https; in Python requests, httpx, aiohttp, urllib and urllib3, and the clients made of them; in Go net/http and its clients. Followed as the text of a query is, across functions and files, with the calls shown; and no function on the way shows a check of the host, or hands the address to one that does (an allow-list, a refusal of private addresses, a comparison of its host, a client made with a transport, a connector or a dialer of the project\'s own). Not a path written after an address of the project\'s own, nor the server\'s own address (request.url)',
    rationale: 'Server-side request forgery: whoever sends the request picks where the server connects, from inside its network: cloud metadata endpoints (credentials), internal services and admin ports, with the server\'s own headers and credentials attached.',
    fix: 'Resolve the host and refuse private, loopback and link-local addresses at connect time (not only by name), or allow only a configured list of hosts; never forward headers the request chose.',
    effort: { baseHours: 1, perOccurrenceHours: 0.5 },
    check: (facts, ix) => perFile(
      ix.requestData.reachesHost(facts.outbound.filter((o) => ix.isProduct(o.loc.file) && !ix.isBrowserCall(o))),
      (file, l) => `${plural(l.length, 'server-side request')} in ${file} ${l.length === 1 ? 'goes' : 'go'} to a URL built from the request, with no check of its host${named(l[0]?.enclosingSymbol)}.${saysHow(l)}`,
    ),
  },
  {
    id: 'security.privileged-query-from-request',
    languages: ['js'],
    title: 'Request data reaches a client that bypasses access control',
    knownAs: ['insecure direct object reference', 'IDOR', 'broken access control', 'CWE-639'],
    category: 'security',
    severity: 'high',
    precision: 0.6,
    basis: 'AST data flow within a file: a query through a client created with a service-role key (it bypasses row-level security) takes an argument built from request input, and nothing in its function ties the rows to who is signed in: none of its arguments comes from the signed-in identity (an auth call\'s result), the function compares nothing with that identity (a fetched row\'s owner, a role), and no earlier privileged query in it was tied to the user; critical when the function checks no sign-in at all. A check made in another function or file is not seen',
    rationale: 'Row-level security is what keeps one account from another\'s rows; a service-role client turns it off. When the request names the rows (an id, a list of ids) and nothing ties them to the signed-in person, anyone who can call the route reads or changes anyone\'s data (an insecure direct object reference).',
    fix: 'Query through the signed-in user\'s client so row-level security applies; where the service role is needed, first check that the rows belong to the signed-in user (filter by their id from the auth call, never from the request).',
    checkYourself: 'See in the database that row-level security is on for these tables, with policies that let each person reach their own rows only.',
    effort: { baseHours: 1, perOccurrenceHours: 1 },
    check: (facts, ix) => perFile(
      // Where no sign-in is checked either, anyone at all can ask
      dangerous(['privileged_query'], (d) => d.inputDerived && !d.scopedToUser && !d.ownershipChecked && !ix.isClientCode(d.loc))(facts, (f) => ix.isProduct(f))
        .map((d) => (d.signedIn ? d : { ...d, severity: 'critical' as const })),
      (file, l) => `${plural(l.length, 'query', 'queries')} in ${file} ${l.length === 1 ? 'takes' : 'take'} request data through a client that bypasses row-level security${l.some((d) => !d.signedIn) ? ', in code that checks no sign-in' : ', and nothing ties the rows to the signed-in user'}: ${l.map((d) => inCode(d.snippet)).join('; ')}.`,
    ),
  },
  {
    id: 'security.shell-command-from-input',
    languages: ['js', 'python', 'go'],
    title: 'Shell commands built from dynamic input',
    knownAs: ['command injection', 'remote code execution', 'RCE', 'CWE-78'],
    category: 'security',
    severity: 'high',
    precision: 0.7,
    basis: 'AST: child_process exec/execSync, however the file binds it (in Python os.system, os.popen, subprocess with a shell), with a command that is not all the program\'s own text, or, in Python, quoted for the shell; and a program started without a shell (spawn, execFile, a subprocess\'s list, Go\'s os/exec) whose name, or whose text for a shell, comes from the request. Critical where request data is in it, read in the function or handed to it by others, with the calls shown',
    rationale: 'A shell parses the whole string, so any attacker-influenced part can append commands (command injection), which means code execution on the server.',
    fix: 'Start the program itself with its arguments as a list (execFile or spawn, subprocess with a list, exec.Command without sh -c) so a shell never parses them, and check inputs against an allow-list.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.5 },
    check: (facts, ix) => {
      const product = (f: string): boolean => ix.isProduct(f);
      const { requestData } = ix;
      const commands = [
        ...requestData.marked(dangerous(['child_process_exec'], (d) => d.dynamic)(facts, product), 'critical'),
        ...requestData.marked(dangerous(['child_process_spawn'], () => true)(facts, product), 'critical').filter((d) => d.reached),
      ];
      return perFile(commands, (file, l) => {
        const shell = l.filter((d) => d.kind === 'child_process_exec');
        const programs = l.filter((d) => d.kind === 'child_process_spawn');
        const says = [
          ...(shell.length > 0 ? [`${plural(shell.length, 'shell command')} in ${file} ${shell.length === 1 ? 'is' : 'are'} built dynamically.`] : []),
          ...(programs.length > 0 ? [`${plural(programs.length, 'process', 'processes')} in ${file} ${programs.length === 1 ? 'is' : 'are'} started with request data: ${programs.map((d) => inCode(d.snippet)).join('; ')}.`] : []),
        ];
        return `${says.join(' ')}${programs.length > 0 ? saysHow(l) : saysWhich(l)}`;
      }, (_f, l) => (l.some((d) => d.reached) ? { confidence: 0.85 } : {}));
    },
  },
  {
    id: 'security.dynamic-code-evaluation',
    languages: ['js', 'python'],
    title: 'Dynamic code evaluation',
    knownAs: ['code injection', 'eval injection', 'CWE-95'],
    category: 'security',
    severity: 'high',
    precision: 0.85,
    basis: 'AST: eval / new Function / exec with a non-literal argument; critical where request data is in it (what a request or a page\'s address brings), read in the function or handed to it by others, with the calls shown',
    rationale: 'Evaluating strings as code turns any influence over that string into remote code execution, and defeats CSP and static analysis.',
    fix: 'Replace with explicit parsing (JSON.parse, a lookup table, or a sandboxed expression evaluator with a fixed grammar).',
    effort: { baseHours: 1, perOccurrenceHours: 2 },
    check: (facts, ix) => perFile(
      ix.requestData.marked(dangerous(['eval', 'new_function'], (d) => d.dynamic)(facts, (f) => ix.isProduct(f)), 'critical'),
      (file, l) => `${plural(l.length, 'dynamic evaluation')} in ${file}.${saysWhich(l)}`,
      (_f, l) => (l.some((d) => d.reached) ? { confidence: 0.9 } : {}),
    ),
  },
  {
    id: 'security.html-injection',
    languages: ['js'],
    title: 'HTML injected from dynamic values',
    knownAs: ['cross-site scripting', 'XSS', 'CWE-79'],
    category: 'security',
    severity: 'medium',
    precision: 0.6,
    basis: 'AST: innerHTML/outerHTML assignment or dangerouslySetInnerHTML with a value that is neither text written in the code (a literal, a template made only of such, or a constant that is one) nor made safe on its way: given back by a sanitizer or an escape (DOMPurify, sanitize-html, xss, escape-html, a function named sanitize… or escape…, a replacement of every "<", highlight.js, shiki, KaTeX), in that file or by a function of another. What a sanitizer is told to allow is not read. High where request data is in it: what a request sent, or what the address of a page brings (searchParams, params, a router\'s hooks, location.hash), which whoever made the link wrote. Written into a <style> it is low while none reaches it: in there nothing is markup but the end of the element',
    rationale: 'Unescaped HTML from data is the classic stored/reflected XSS vector: it runs script in your users\' sessions.',
    fix: 'Render text instead of HTML, or sanitize it with a maintained sanitizer (DOMPurify) on its way there; JSON in a <script> has to have each "<" written as "\\u003c".',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.5 },
    check: (facts, ix) => perFile(
      ix.requestData.marked(dangerous(['inner_html', 'dangerously_set_inner_html'], (d) => d.dynamic)(facts, (f) => ix.isProduct(f)), 'high')
        .map((d) => (d.element === 'style' && !d.reached ? { ...d, severity: 'low' as const } : d)),
      (file, l) => `${plural(l.length, 'HTML injection point')} in ${file}.${saysWhich(l)}`,
      (_f, l) => (l.some((d) => d.reached) ? { confidence: 0.8 } : {}),
    ),
  },
  {
    id: 'security.tls-verification-disabled',
    languages: ['js', 'python', 'go'],
    title: 'TLS certificate verification disabled',
    knownAs: ['improper certificate validation', 'man in the middle', 'CWE-295'],
    category: 'security',
    severity: 'high',
    precision: 0.95,
    basis: 'AST: rejectUnauthorized: false, NODE_TLS_REJECT_UNAUTHORIZED = "0", verify=False, or InsecureSkipVerify: true (Go); not where a setting asks for it (`if (options.insecure)`, `if c.skipVerify`): that is a choice of whoever runs it',
    rationale: 'Disabling verification allows anyone on the network path to impersonate the remote service and read or alter traffic, including credentials.',
    fix: 'Remove the override; for private CAs, pass the CA certificate (ca / NODE_EXTRA_CA_CERTS / verify=path / RootCAs) instead.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.5 },
    check: (facts, ix) => perFile(
      dangerous(['tls_verification_disabled'], () => true)(facts, (f) => ix.isProduct(f) || ix.role(f) === 'config'),
      (file, l) => `${plural(l.length, 'place')} in ${file} ${l.length === 1 ? 'disables' : 'disable'} certificate verification.`,
    ),
  },
  {
    id: 'security.insecure-random-token',
    languages: ['js'],
    title: 'Security tokens generated with Math.random()',
    knownAs: ['weak randomness', 'predictable token', 'CWE-338'],
    category: 'security',
    severity: 'medium',
    precision: 0.85,
    basis: 'AST: a token/secret/nonce/password-named value initialized from Math.random()',
    rationale: 'Math.random() is predictable; tokens derived from it can be guessed.',
    fix: 'Use crypto.randomBytes / crypto.randomUUID (or the Web Crypto getRandomValues).',
    checkYourself: 'End the tokens that were given out before: each can still be guessed for as long as it is accepted.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.25 },
    check: (facts, ix) => perFile(
      dangerous(['insecure_random_token'], () => true)(facts, (f) => ix.isProduct(f)),
      (file, l) => `${plural(l.length, 'token')} in ${file} ${l.length === 1 ? 'comes' : 'come'} from Math.random().`,
    ),
  },
  {
    id: 'security.unpinned-ci-actions',
    reads: 'repository',
    title: 'Third-party CI actions referenced by mutable tag',
    knownAs: ['supply chain attack', 'unpinned GitHub Actions', 'CWE-829'],
    category: 'security',
    severity: 'medium',
    precision: 0.95,
    basis: 'CI file: `uses: owner/action@ref` where ref is not a full commit SHA (GitHub-owned actions excluded)',
    rationale: 'A tag can be moved to malicious code (as in the tj-actions/changed-files compromise); the workflow then runs it with your repository token and secrets.',
    fix: 'Pin third-party actions to a full commit SHA (with the version in a comment) and let Dependabot/Renovate update the pins.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.1 },
    check: (facts) => facts.ci.filter((c) => c.unpinnedActions.length > 0).map((c) => ({
      key: c.path,
      message: `${c.path} uses ${plural(c.unpinnedActions.length, 'third-party action')} by tag: ${c.unpinnedActions.map((a) => a.ref).join(', ')}.`,
      locations: c.unpinnedActions.map((a) => ({ file: c.path, line: a.line, column: 1 })),
    })),
  },
  {
    id: 'security.container-runs-as-root',
    reads: 'repository',
    title: 'Container image runs as root',
    knownAs: ['root container', 'least privilege', 'CWE-250'],
    category: 'security',
    severity: 'medium',
    precision: 0.9,
    basis: 'Dockerfile: the image it ships starts a program, and neither a USER (its own, or of a stage it is built on) nor the script it starts with (gosu, su-exec, setpriv) makes it anybody but root. An image that starts nothing of its own, or builds something and ends, is not one',
    rationale: 'A compromise of the process is then root inside the container, which makes container escapes and tampering with mounted volumes far easier.',
    fix: 'Create an unprivileged user in the final stage and switch to it with USER before CMD.',
    checkYourself: 'Give the volumes the container has already written to its new user: what root wrote, that user may not change.',
    effort: { baseHours: 1, perOccurrenceHours: 0.5 },
    check: (facts) => facts.containers.filter((c) => c.startsAsRoot).map((c) => ({
      key: c.path, message: `${c.path} starts its program as root: no USER of its final stage, or of those it is built on, is anybody else.`, locations: [{ file: c.path, line: 1, column: 1 }],
    })),
  },
  {
    id: 'security.unpinned-base-image',
    reads: 'repository',
    title: 'Container base image not pinned',
    knownAs: ['image digest', 'reproducible build'],
    category: 'security',
    severity: 'low',
    precision: 0.95,
    basis: 'Dockerfile: FROM without a tag or with :latest, a name given by ARG read by its default, a stage of the same file not taken for an image',
    rationale: 'Builds silently pick up a different base image over time, which makes builds non-reproducible and can pull in breaking or compromised changes.',
    fix: 'Pin to a version tag, ideally with its digest (image:tag@sha256:…).',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.1 },
    check: (facts) => facts.containers.flatMap((c): RuleHit[] => {
      const latest = c.baseImages.filter((b) => b.pinned === 'latest');
      return latest.length ? [{ key: c.path, message: `${c.path} uses ${latest.map((b) => b.image).join(', ')}.`, locations: latest.map((b) => ({ file: c.path, line: b.line, column: 1 })) }] : [];
    }),
  },
];

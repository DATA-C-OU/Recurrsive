/**
 * What the product sends and keeps is said in one table (lib/data-handling.ts)
 * and held here to the code: every file that opens a connection, and every
 * table the server stores something in, has its line. The website's product
 * page used to say that two things leave the server, and SECURITY.md two
 * others, when there were six: nothing compared either with the code.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import DataPage from '@/app/docs/your-data/page';
import { KEPT, SENT } from '@/lib/data-handling';
import { PRODUCT } from '@/lib/product';
import { teamSystems } from '@/lib/team-systems';

const ROOT = resolve(__dirname, '../../../../..');
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

/** The source files of a workspace's folder, from the root of the repository; no tests, no build output. */
function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(ROOT, path)).isDirectory()) return name === '__tests__' || name === 'dist' || name === 'node_modules' ? [] : sources(path);
    return /\.ts$/.test(name) && !/\.(test|d)\.ts$/.test(name) ? [path] : [];
  });
}

/** Code without its comments and without what its strings say, so that a word in a sentence is not a call. */
const code = (text: string): string => text
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

/** Ways a file opens a connection: a request, a socket, an SDK's client, git asked for something on another host. */
const CONNECTS = [
  /(?<![.\w])(?:fetch|safeFetch|undiciFetch)\(/,
  /(?:=|\?\?)\s*fetch\b/,
  /new Anthropic\(/,
  /['"](?:clone|ls-remote|fetch|push|pull)['"],\s*['"]--/,
  /from ['"](?:node:)?(?:https?|http2|tls|dgram)['"]/,
  /\b(?:createConnection|new WebSocket)\(/,
  /from ['"](?:axios|got|ky|node-fetch|openai|nodemailer)['"]/,
];
/** Connects for others, who are the ones to list: the guard every outbound request of the server goes through, and how git is asked for older versions of files (by the server's checkout). */
const ON_BEHALF_OF_OTHERS = ['apps/server/src/security/outbound.ts', 'packages/engine/src/history.ts'];
/** Asks the server and the dashboard it started on the same computer whether they answer: nothing leaves it. */
const ASKS_ITSELF = ['apps/cli/src/local/own-server.ts'];
/** Names http's status texts, and opens nothing. */
const OPENS_NOTHING = /^import \{ STATUS_CODES \} from 'node:http';$/m;

const RUNS = ['apps/server/src', 'apps/cli/src', 'apps/mcp/src', ...readdirSync(join(ROOT, 'packages')).filter((p) => p !== 'analyzers').map((p) => `packages/${p}/src`)]
  .filter((dir) => { try { return statSync(join(ROOT, dir)).isDirectory(); } catch { return false; } });

describe('what the product sends', () => {
  const connecting = RUNS.flatMap(sources).filter((file) => {
    const text = code(read(file)).replace(OPENS_NOTHING, '');
    return CONNECTS.some((way) => way.test(text));
  }).filter((file) => ![...ON_BEHALF_OF_OTHERS, ...ASKS_ITSELF].includes(file)).sort();

  it('every file that opens a connection has its line', () => {
    expect(connecting.length).toBeGreaterThan(5);
    expect([...new Set(SENT.flatMap((s) => s.code))].sort()).toEqual(connecting);
  });

  it('SECURITY.md names every receiver', () => {
    const policy = read('SECURITY.md').replace(/\s+/g, ' ');
    const section = policy.slice(policy.indexOf('**What leaves the machine**'), policy.indexOf('### The server'));
    for (const named of ['git host', 'language model', 'osv.dev', 'metrics', `in ${teamSystems('or', 'issues')}`, 'webhook', 'Slack', 'your own server']) expect(section, named).toContain(named);
  });
});

describe('what the server keeps', () => {
  const files = sources('apps/server/src');
  /** Names given to a table in one file, or exported to others. */
  const constants = (text: string): Map<string, string> => new Map([...text.matchAll(/const ([A-Z][A-Z_]*) = '([a-z_]+)'/g)].map((m) => [m[1]!, m[2]!]));
  const everywhere = new Map(files.flatMap((file) => [...constants(read(file))].filter(([name]) => name !== 'TABLE')));
  const uses = new Map<string, Set<string>>();
  const unnamed: string[] = [];
  for (const file of files) {
    const text = code(read(file));
    const here = constants(text);
    for (const m of text.matchAll(/\bstore\.(get|set|append|insertIfAbsent|update|all|entries|delete|count|trim|list|recent)(?:<(?:[^<>()]|<[^<>()]*>)*>)?\(\s*(?:'([a-z_]+)'|([A-Za-z_]+))/g)) {
      const table = m[2] ?? here.get(m[3]!) ?? everywhere.get(m[3]!);
      if (table) uses.set(table, (uses.get(table) ?? new Set()).add(m[1]!));
      else unnamed.push(`${relative('apps/server/src', file)}: ${m[3]}`);
    }
  }
  // A table of an earlier version that is only emptied keeps nothing
  const tables = new Set([...uses].filter(([, how]) => [...how].some((h) => h !== 'entries' && h !== 'delete')).map(([table]) => table));

  it('every table something is stored in has its line', () => {
    expect(tables.size).toBeGreaterThan(20);
    expect(KEPT.flatMap((k) => k.tables).sort()).toEqual([...tables].sort());
    // where a table is chosen at run time, it is chosen among names written beside it, each of them in the list above
    expect([...new Set(unnamed)]).toEqual(['middleware/audit.ts: table', 'project-states.ts: table']);
  });

  it('says the limits the code has', () => {
    const until = KEPT.map((k) => `${k.holds} ${k.until}`).join(' ');
    const limit = (file: string, pattern: RegExp): string => Number(pattern.exec(read(`apps/server/src/${file}`))![1]!.replace(/_/g, '')).toLocaleString('en-US');
    expect(until).toContain(`last ${limit('middleware/audit.ts', /'AUDIT_MAX_EVENTS'\] \?\? ([\d_]+)/)} changes and ${limit('middleware/audit.ts', /'AUDIT_MAX_READS'\] \?\? ([\d_]+)/)} reads`);
    expect(until).toContain(`the last ${limit('run-history.ts', /RECENT_RUNS = ([\d_]+)/)} runs and before them one a week for ${Number(limit('run-history.ts', /WEEKS_KEPT = ([\d_]+)/)) / 52} years`);
    expect(until).toContain(`the last ${limit('run-history.ts', /MAX_OUTCOMES = ([\d_]+)/)} verified outcomes`);
    expect(until).toContain(`last ${limit('routes/scheduling.ts', /MAX_RUNS = ([\d_]+)/)} runs, and the ${limit('routes/scheduling.ts', /MAX_STORED_FILES = ([\d_]+)/)} newest files`);
    expect(until).toContain(`last ${limit('deliveries/webhooks.ts', /'webhook_deliveries', ([\d_]+)/)} webhook deliveries and ${limit('push-hook.ts', /MAX_DELIVERIES = ([\d_]+)/)} pushes received`);
    expect(until).toContain(`${Number(limit('middleware/sessions.ts', /'SESSION_MAX_AGE_HOURS'\] \?\? (\d+)/)) / 24} days at most`);
    expect(read('apps/server/src/backup.ts')).toContain('DEFAULT_BACKUP_KEEP = 7');
  });
});

describe('the page', () => {
  it('shows every line of both tables', () => {
    render(<DataPage />);
    const sent = within(screen.getByRole('group', { name: `What ${PRODUCT.name} sends` }));
    for (const s of SENT) expect(sent.getByText(s.to)).toBeInTheDocument();
    const kept = within(screen.getByRole('group', { name: 'What the server keeps' }));
    for (const k of KEPT) expect(kept.getByText(k.what)).toBeInTheDocument();
  });
});

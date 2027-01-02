/**
 * "A fix that other copies of the code did not get", from real histories
 * made here to what is said: the copy still as it was before the fix, the
 * repaired one beside it, in every language; what is no such copy; and what
 * is said of a clone that lacks the older versions of its files.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FETCH_VERSIONS, versionsToFetch } from '../history.js';
import { analyzeProject } from '../pipeline.js';

const RULE = 'reliability.fix-missed-copy';
let work = '';
let repo = '';
beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'missed-'));
  repo = join(work, 'shop');
  mkdirSync(repo);
  git('init', '-q', '-b', 'main');
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

const PERSON = { GIT_AUTHOR_NAME: 'ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'ana', GIT_COMMITTER_EMAIL: 'ana@example.com' };
const git = (...args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, ...PERSON } });
function commit(message: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  git('add', '-A');
  git('commit', '-q', '-m', message);
}

async function missedIn(root = repo) {
  const { findings, coverage } = await analyzeProject(root, { vulnerabilities: false });
  return {
    found: findings.filter((f) => f.metadata?.['rule_id'] === RULE).map((f) => ({
      says: f.description.split('\n')[0]!, at: f.locations.map((l) => `${l.file}:${l.start_line}`), beside: f.locations.map((l) => l.beside && `${l.beside.file}:${l.beside.start_line}`),
    })),
    notRun: coverage.evidenceSkipped?.find((s) => s.ruleId === RULE)?.reason,
  };
}

/** What two parts of the shop do alike, each under its own name: the total of what was sold. */
const total = (name: string, skipped = 'if (row.deleted) continue;'): string => `export async function ${name}(id: string): Promise<Item[]> {
  const answer = await request(\`/api/${name}/\${encodeURIComponent(id)}\`);
  if (!answer.ok) throw new Error('no answer');
  const items: Item[] = [];
  for (const row of answer.rows) {
    ${skipped}
    items.push({ id: row.id, name: row.name, price: Number(row.price) });
  }
  const sum = items.reduce((all, item) => all + item.price, 0);
  if (sum > LIMIT) throw new Error('over the limit');
  return items.sort((a, b) => a.name.localeCompare(b.name));
}
`;
const REPAIRED = 'if (row.deleted || row.archived) continue;';

describe('a fix that other copies of the code did not get', () => {
  it('is said of the copy, with the repaired one beside it, until the copy has it too', async () => {
    commit('Orders and invoices', { 'src/orders.ts': total('orders'), 'src/invoices.ts': `// Invoices, as the orders are\n${total('invoices')}` });
    expect((await missedIn()).found).toEqual([]);
    commit('fix: archived orders were counted in the total', { 'src/orders.ts': total('orders', REPAIRED) });
    const { found } = await missedIn();
    expect(found).toEqual([{
      says: expect.stringMatching(/^The fix in [0-9a-f]{10} \(“fix: archived orders were counted in the total”\) changed src\/orders\.ts:6\. In src\/invoices\.ts:7 the same code is still as it was before\.$/),
      at: ['src/invoices.ts:7'], beside: ['src/orders.ts:6'],
    }]);
    commit('fix: the same for invoices', { 'src/invoices.ts': `// Invoices, as the orders are\n${total('invoices', REPAIRED)}` });
    expect((await missedIn()).found).toEqual([]);
  });

  it('is not said of another file the fix changed too: whoever made it had it open', async () => {
    const invoices = `// Invoices, as the orders are\n${total('invoices')}`;
    commit('Orders and invoices', { 'src/orders.ts': total('orders'), 'src/invoices.ts': invoices });
    commit('fix: archived orders were counted in the total', { 'src/orders.ts': total('orders', REPAIRED), 'src/invoices.ts': `${invoices}\nexport const ARCHIVED_ARE_LEFT_OUT = true;\n` });
    expect((await missedIn()).found).toEqual([]);
  });

  it('is said in a language no parser reads, of a file renamed since, and in the same file', async () => {
    const java = (name: string, limit: string): string => `package shop;\n\nclass ${name} {\n  int ${name.toLowerCase()}Within(List<Row> rows, int most) {\n    int found = 0;\n    for (Row row : rows) {\n      int price = row.price();\n      ${limit}\n      if (row.isPaid()) {\n        found = found + price;\n      }\n    }\n    return Math.min(found, most);\n  }\n}\n`;
    commit('Two reports', { 'src/Daily.java': java('Daily', 'if (price > most) break;'), 'src/Weekly.java': java('Weekly', 'if (price > most) break;') });
    commit('Fix the daily report: one price over the limit ended it', { 'src/Daily.java': java('Daily', 'if (price > most) continue;') });
    git('mv', 'src/Daily.java', 'src/EveryDay.java');
    commit('Rename the daily report', {});
    expect((await missedIn()).found.map((f) => [f.at, f.beside])).toEqual([[['src/Weekly.java:8'], ['src/EveryDay.java:8']]]);

    const query = (table: string, order: string): string => `-- What ${table} hold\nSELECT id, name, price\nFROM ${table}\nWHERE deleted_at IS NULL\n  AND price > 0\n  AND currency = 'EUR'\n  AND sold_at >= now() - interval '30 days'\n  AND shop_id = 1\n  ${order}\n  LIMIT 100\n  OFFSET 0\n  FOR SHARE OF items\n  SKIP LOCKED;\n`;
    commit('Queries', { 'src/lists.sql': `${query('orders', 'ORDER BY name')}\n${query('refunds', 'ORDER BY name')}` });
    commit('Bug: two of one name changed places between pages', { 'src/lists.sql': `${query('orders', 'ORDER BY name, id')}\n${query('refunds', 'ORDER BY name')}` });
    expect((await missedIn()).found.map((f) => [f.at, f.beside])).toContainEqual([['src/lists.sql:23'], ['src/lists.sql:9']]);
  });

  /** A fix of `src/a.ts` beside a copy of it, each of them changed as a case says. */
  const FIXES: Array<{ what: string; before?: Record<string, string>; subject?: string; after: Record<string, string>; then?: Record<string, string> }> = [
    { what: 'a commit that repairs nothing', subject: 'feat: archived orders are left out', after: { 'src/a.ts': total('a', REPAIRED) } },
    { what: 'what a linter asked for', subject: 'fix: eslint no-continue', after: { 'src/a.ts': total('a', REPAIRED) } },
    { what: 'what was done to pass the tests', subject: 'Fix the failing tests', after: { 'src/a.ts': total('a', REPAIRED) } },
    { what: 'a repair that is no longer there', after: { 'src/a.ts': total('a', REPAIRED) }, then: { 'src/a.ts': total('a', 'if (!isSold(row)) continue;') } },
    { what: 'the same code laid out otherwise', after: { 'src/a.ts': total('a', 'if (row.deleted)\n      continue;') } },
    { what: 'lines that were only added', after: { 'src/a.ts': total('a', 'if (row.deleted) continue;\n    if (row.archived) continue;') } },
    { what: 'lines that were only taken out', after: { 'src/a.ts': total('a', '') } },
    { what: 'what is logged', before: { 'src/a.ts': total('a', 'console.log("read", row.id);'), 'src/b.ts': total('b', 'console.log("read", row.id);') }, after: { 'src/a.ts': total('a', 'console.log("read a row", row.id);') } },
    { what: 'a comment', before: { 'src/a.ts': total('a', '// left out: what was deleted'), 'src/b.ts': total('b', '// left out: what was deleted') }, after: { 'src/a.ts': total('a', '// left out: what someone deleted') } },
    { what: 'a copy in a test', before: { 'src/a.ts': total('a'), 'src/b.ts': '', 'src/a.test.ts': total('b') }, after: { 'src/a.ts': total('a', REPAIRED) } },
    { what: 'a part written for another database', before: { 'src/mysql/items.ts': total('a'), 'src/sqlite/items.ts': total('a'), 'src/b.ts': '' }, after: { 'src/mysql/items.ts': total('a', REPAIRED) } },
    { what: 'a query of another database in the same file', before: { 'src/a.ts': `${total('a')}\nexport async function fromClickhouse(clickhouse: Client) {\n${total('b').split('\n').slice(1).join('\n')}`, 'src/b.ts': '' }, after: { 'src/a.ts': `${total('a', REPAIRED)}\nexport async function fromClickhouse(clickhouse: Client) {\n${total('b').split('\n').slice(1).join('\n')}` } },
    { what: 'what a copy was made from, when the copy still said its name', before: { 'src/pixels/list.ts': total('list', 'if (!mayReadPixels(row)) continue;'), 'src/boards/list.ts': total('list', 'if (!mayReadPixels(row)) continue;') }, after: { 'src/boards/list.ts': total('list', 'if (!mayReadBoards(row)) continue;') } },
    { what: 'a line that stands in other code', before: { 'src/a.ts': total('a'), 'src/b.ts': `export function b(rows: Row[]) {\n  let kept = 0;\n  for (const row of rows) {\n    if (row.deleted) continue;\n    kept = kept + weightOf(row);\n    note(kept, row.weight, rows.length);\n  }\n  return kept;\n}\n` }, after: { 'src/a.ts': total('a', REPAIRED) } },
    { what: 'code the project writes everywhere', before: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i === 0 ? 'src/a.ts' : `src/${String.fromCharCode(97 + i)}.ts`, total(`part${i}`)])), after: { 'src/a.ts': total('part0', REPAIRED) } },
  ];
  it.each(FIXES)('is not said of $what', async ({ before = { 'src/a.ts': total('a'), 'src/b.ts': total('b') }, subject = 'fix: archived ones were counted', after, then }) => {
    commit('The shop', before);
    commit(subject, after);
    if (then) commit('What counts as sold is said once', then);
    expect((await missedIn()).found).toEqual([]);
  });

  it('is not said of the text of a Python function, and is of its code', async () => {
    const python = (name: string, says: string, limit: string): string => `def ${name}(rows, most):\n    """\n    What was sold, at most.\n\n    ${says}\n    An empty list has none.\n    """\n    found = 0\n    seen = set()\n    for row in rows:\n        if row.id in seen:\n            continue\n        seen.add(row.id)\n        if ${limit}:\n            break\n        found = found + row.price\n    return min(found, most)\n`;
    commit('Two sums', { 'app/a.py': python('orders', 'A row counts once.', 'row.price > most'), 'app/b.py': python('refunds', 'A row counts once.', 'row.price > most') });
    commit('Fix what the sum says of itself', { 'app/a.py': python('orders', 'A row counts one time.', 'row.price > most') });
    expect((await missedIn()).found).toEqual([]);
    commit('Fix the sum: it ended one row early', { 'app/a.py': python('orders', 'A row counts one time.', 'found + row.price > most') });
    expect((await missedIn()).found.map((f) => f.at)).toEqual([['app/b.py:14']]);
  });

  it('of a history shorter than its window, what it finds is said and what it does not is not called clean', async () => {
    commit('Orders and invoices', { 'src/orders.ts': total('orders'), 'src/invoices.ts': total('invoices') });
    commit('fix: archived orders were counted in the total', { 'src/orders.ts': total('orders', REPAIRED) });
    const shallow = join(work, 'shallow');
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${repo}`, shallow], { stdio: 'pipe' });
    const { coverage, rulesRun } = await analyzeProject(shallow, { vulnerabilities: false });
    expect(rulesRun).toContain(RULE);
    expect(coverage.evidencePartial?.find((p) => p.ruleId === RULE)?.reason).toMatch(/shorter than its window/);
  });

  it('of a clone without the older versions of its files nothing is said to be clean, and with them it is found', async () => {
    commit('Orders and invoices', { 'src/orders.ts': total('orders'), 'src/invoices.ts': total('invoices') });
    commit('fix: archived orders were counted in the total', { 'src/orders.ts': total('orders', REPAIRED) });
    commit('A page', { 'src/page.ts': 'export const page = 1;\n' });
    git('config', 'uploadpack.allowFilter', 'true');
    git('config', 'uploadpack.allowAnySHA1InWant', 'true');
    const partial = join(work, 'partial');
    execFileSync('git', ['clone', '-q', '--filter=blob:none', `file://${repo}`, partial], { stdio: 'pipe' });

    const versions = await versionsToFetch(partial);
    // The orders as they were: their version since is the one checked out
    expect(versions).toEqual([git('rev-parse', 'HEAD~2:src/orders.ts').trim()]);
    expect(await missedIn(partial)).toEqual({ found: [], notRun: expect.stringContaining('older versions of its files') });
    // Asked of the clone's own objects: nothing was fetched to answer
    expect(await versionsToFetch(partial)).toEqual(versions);

    execFileSync('git', ['-C', partial, ...FETCH_VERSIONS], { input: `${versions.join('\n')}\n`, stdio: 'pipe' });
    expect(await versionsToFetch(partial)).toEqual([]);
    expect((await missedIn(partial)).found.map((f) => f.at)).toEqual([['src/invoices.ts:6']]);
    expect(await versionsToFetch(repo)).toEqual([]);
  });
});

/**
 * How many rules and analyzers the product has, as its documents and its
 * website say it: every statement in the present tense equals the count of
 * the rules there are. (The roadmap and the changelog's history are dated
 * records of what was true then, and are not read here.)
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { PRODUCT, judgedPrecision } from '#core';
import { frameworksWithRoutesRead, WEB_FRAMEWORKS } from '#core';
import { allRules, ANALYZER_DEFINITIONS } from '../index.js';
import { JUDGED } from '../rules/judged.js';

const ROOT = resolve(__dirname, '../../../..');
const RULES = allRules().length;
const ANALYZERS = ANALYZER_DEFINITIONS.length;

/** Dated records of what was true when each was written, which stay as they are. */
const RECORDS = [join('docs', 'ROADMAP.md'), 'CHANGELOG.md', join('docs', 'ASSESSMENT-'), 'evaluation'];
const NOT_READ = new Set(['node_modules', '__tests__', '.next', 'dist', '.git', '.turbo', '.claude', PRODUCT.folder, 'coverage']);

function files(dir: string, kind: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (NOT_READ.has(name)) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path, kind) : kind.test(name) ? [relative(ROOT, path)] : [];
  });
}

/** Whether a document says at its top that it is of another time. */
const isHistorical = (path: string): boolean => /\*\*Historical, not current\.\*\*/.test(readFileSync(join(ROOT, path), 'utf8').slice(0, 1000));

/** What states the product as it is: every document of the repository that is not a record, and the website's pages. */
const DOCUMENTS = [
  ...files(ROOT, /\.mdx?$/).filter((path) => !RECORDS.some((record) => path.startsWith(record)) && !isHistorical(path)),
  ...files(join(ROOT, 'apps/website/src/app'), /\.tsx?$/),
];

/** Where the website says what is not measured and not read. */
const LIMITS = join('apps', 'website', 'src', 'app', 'docs', 'limits', 'page.tsx');

/** A document as a visitor reads it: a number the page takes from the catalog of rules is the catalog's (the site's own test holds its copy to it). */
function readable(doc: string): string {
  const { reviewed } = JSON.parse(readFileSync(join(ROOT, 'apps/website/src/data/results.json'), 'utf8')) as { reviewed: Record<'projects' | 'findings' | 'held' | 'wrong' | 'debatable' | 'corrected' | 'lost', number> };
  const readCode = allRules().filter((rule) => rule.languages !== undefined);
  const taken: Record<string, number | string> = {
    '{RULES.length - JUDGED}': RULES - Object.keys(JUDGED).length, '{RULES.length}': RULES, '{JUDGED}': Object.keys(JUDGED).length,
    ...Object.fromEntries(Object.entries(reviewed).map(([what, n]) => [`{REVIEWED.${what}}`, n])), '{REVIEWED.held + REVIEWED.wrong}': reviewed.held + reviewed.wrong,
    '{inWords(REVIEWED.projects)}': ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][reviewed.projects] ?? reviewed.projects,
    '{READ_CODE.length}': readCode.length, '{READ_GO.length}': readCode.filter((rule) => rule.languages!.includes('go')).length,
  };
  const text = readFileSync(join(ROOT, doc), 'utf8').replace(/\{PRODUCT\.name\}/g, PRODUCT.name).replace(/\s+/g, ' ').replaceAll('&apos;', '\'');
  return Object.entries(taken).reduce((t, [from, to]) => t.replaceAll(from, String(to)), text);
}

describe('how many rules the product says it has', () => {
  it('reads the documents that say it', () => {
    expect(DOCUMENTS).toEqual(expect.arrayContaining(['README.md', 'CONTRIBUTING.md', 'docs/STRATEGY.md', 'packages/analyzers/README.md', join('apps', 'website', 'src', 'app', 'page.tsx')]));
  });

  it(`every count of rules is ${RULES}, and of analyzers ${ANALYZERS}`, () => {
    const wrong: string[] = [];
    const said = { rules: 0, analyzers: 0 };
    for (const doc of DOCUMENTS) {
      // Read as text, not line by line: a count and its noun wrapped onto two lines ("the 41\nrules") is still a count
      const text = readFileSync(join(ROOT, doc), 'utf8');
      const check = (found: RegExpMatchArray, kind: 'rules' | 'analyzers') => {
        said[kind]++;
        if (Number(found[1]) === (kind === 'rules' ? RULES : ANALYZERS)) return;
        const at = found.index ?? 0;
        const line = text.slice(0, at).split('\n').length;
        wrong.push(`${doc}:${line}: says ${found[1]} ${kind}: ${text.slice(Math.max(0, at - 50), at + 60).replace(/\s+/g, ' ').trim()}`);
      };
      // "48 rules", "48 evidence-based rules", "7 of the 48 rules", and the website's figure beside its label
      // (how many of them read code, and of those a language, is held below)
      for (const m of text.matchAll(/\b(\d+)\s+(?:evidence-based\s+)?rules\b(?!\s+that\s+read\s+code)/g)) check(m, 'rules');
      // the pipeline drawn as a row of stages, each with its figure beneath: the one under "rules" follows the graph's "(SQLite)"
      for (const m of text.matchAll(/\(SQLite\)\s+\((\d+)\)/g)) check(m, 'rules');
      for (const m of text.matchAll(/\b(\d+)\s+analyzers\b/g)) check(m, 'analyzers');
    }
    expect(wrong).toEqual([]);
    // The check is of something: the documents do state the counts
    expect(said.rules).toBeGreaterThan(5);
    expect(said.analyzers).toBeGreaterThan(2);
  });

  it('the package\'s README lists each rule of each analyzer', () => {
    const table = [...readFileSync(resolve(ROOT, 'packages/analyzers/README.md'), 'utf8').matchAll(/^\| `([\w-]+)`[^|]*\| ([\w, -]+) \|$/gm)].map(([, id, rules]) => [id, rules!.split(', ')]);
    expect(table).toEqual(ANALYZER_DEFINITIONS.map((a) => [a.id, a.rules.map((r) => r.id.slice(r.id.indexOf('.') + 1))]));
  });

  it('the README and the website say of how many of the rules that read code Go is checked by, and name each', () => {
    const readCode = allRules().filter((rule) => rule.languages !== undefined);
    const go = readCode.filter((rule) => rule.languages!.includes('go')).map((rule) => rule.id).sort();
    // What each is called where a person reads it: a rule that comes to read Go is one to name
    const named: Record<string, RegExp> = {
      'api.duplicate-route': /duplicate routes/, 'api.spec-drift': /drift from an OpenAPI description/, 'architecture.change-coupling': /files that change together|what the git history says of the code/,
      'architecture.complex-function': /complex functions/, 'architecture.copied-function': /copied functions/, 'architecture.hotspot': /hotspots|what the git history says of the code/, 'architecture.knowledge-concentration': /code only one person changes|what the git history says of the code/,
      'docs.undocumented-env-vars': /undocumented variables/, 'reliability.http-call-without-timeout': /HTTP requests that may wait without end/, 'reliability.swallowed-error': /dropped errors/,
      'security.request-chooses-server-url': /choosing the address the server connects to/, 'security.shell-command-from-input': /given to a shell/, 'security.sql-built-from-input': /request data written into SQL/,
      'security.tls-verification-disabled': /certificates that are not checked/,
    };
    expect(go).toEqual(Object.keys(named));
    for (const doc of ['README.md', LIMITS]) {
      const text = readable(doc);
      expect(text, doc).toContain(`${go.length} of the ${readCode.length} rules that read code check it`);
      for (const [id, words] of Object.entries(named)) expect(text, `${doc}: ${id}`).toMatch(words);
    }
  });

  it('the README and the website name the frameworks whose routes are read, and those whose are not, as the table has them', () => {
    const read = frameworksWithRoutesRead();
    const notRead = WEB_FRAMEWORKS.filter((f) => f.routes === 'not_read').map((f) => f.name);
    const unread = notRead.length > 1 ? `${notRead.slice(0, -1).join(', ')} or ${notRead.at(-1)}` : notRead[0]!;
    for (const doc of ['README.md', LIMITS]) {
      const text = readable(doc);
      expect(text, doc).toContain(`registered with ${read}.`);
      expect(text, doc).toContain(`answers requests with ${unread}`);
    }
  });

  it('each analyzer\'s count in the README\'s table and in the website\'s catalog is the number of its rules', () => {
    const byName = new Map(ANALYZER_DEFINITIONS.map((d) => [d.name.toLowerCase(), d.rules.length]));
    const readme = [...readFileSync(join(ROOT, 'README.md'), 'utf8').matchAll(/^\| ([A-Za-z ]+) \| (\d+) \|/gm)].map((m) => [m[1]!.toLowerCase(), Number(m[2])] as const);
    const site = (JSON.parse(readFileSync(join(ROOT, 'apps/website/src/data/rules.json'), 'utf8')) as Array<{ name: string; rules: unknown[] }>).map((d) => [d.name.toLowerCase(), d.rules.length] as const);
    for (const [where, rows] of [['README.md', readme], ['the website', site]] as const) {
      expect(rows.map(([name]) => name).sort(), where).toEqual([...byName.keys()].sort());
      for (const [name, count] of rows) expect(count, `${where}: ${name}`).toBe(byName.get(name));
      expect(rows.reduce((n, [, count]) => n + count, 0), where).toBe(RULES);
    }
  });
});

/**
 * What the product says was measured is what the measurement gave. The
 * precision figures come from one run of scripts/precision.mjs, kept as
 * evaluation/precision/results.json: a page that quotes them quotes that run.
 */
describe('what the product says was measured', () => {
  interface Judged { true_positive: number; false_positive: number; debatable: number }
  const results = JSON.parse(readFileSync(join(ROOT, 'evaluation/precision/results.json'), 'utf8')) as {
    overall: Judged & { rules_measured: number };
    rules: { rule: string; judged_now?: Judged }[];
    audits: {
      labelled_at: string;
      commits: (Judged & { url: string; commit: string })[];
      when_labelled: Judged & { weighted_by_what_each_rule_reported?: { precision: number } };
      now: Judged & { false_positives_removed: number; true_positives_missed: number };
    }[];
    false_negatives: { total: number; caught: number; each: { file: string; line: number; expects: string[]; caught_by: string[] }[] };
  };
  const labels = JSON.parse(readFileSync(join(ROOT, 'evaluation/precision/labels.json'), 'utf8')) as {
    labelled_at: string;
    repositories: { url: string; audit?: string; drawn?: string; reported?: Record<string, number>; labels: { rule: string; label: string; by?: string }[] }[];
    false_negatives: { url: string; commit: string; file: string; line: number; what: string; expects?: string[] }[];
  };
  const measured = results.overall.rules_measured;
  // the first audit's corpus has since been used to correct the rules; the last one is of code they had never run on
  const first = results.audits[0]!;
  const unseen = results.audits.at(-1)!;
  const said = [
    [LIMITS, readable(LIMITS)],
    ['docs/STRATEGY.md', readable('docs/STRATEGY.md')],
    ['README.md', readable('README.md')],
  ] as const;

  it('the results are of every label, and of a run that judged something', () => {
    expect(results.audits.length).toBeGreaterThan(1);
    expect(unseen.when_labelled.true_positive + unseen.when_labelled.false_positive).toBeGreaterThan(0);
    expect(measured).toBeGreaterThan(0);
    expect(measured).toBeLessThanOrEqual(RULES);
  });

  it('the figure of code the rules had never run on is of the labels as they were given', () => {
    // nothing corrected since may move it: what the audit judged is every label it gave, whether or not a rule still reports it
    const given = labels.repositories.filter((r) => (r.audit ?? labels.labelled_at) === unseen.labelled_at).flatMap((r) => r.labels.filter((l) => !l.by));
    for (const kind of ['true_positive', 'false_positive', 'debatable'] as const) {
      expect(unseen.when_labelled[kind], kind).toBe(given.filter((l) => l.label === kind).length);
    }
    // and a draw is recorded whole: as many labels as the draw says, for each rule
    for (const repo of labels.repositories.filter((r) => r.reported)) {
      const perRule = Number(/the first (\d+) locations of each rule/.exec(repo.drawn ?? '')?.[1]);
      expect(perRule, repo.url).toBeGreaterThan(0);
      for (const [rule, reported] of Object.entries(repo.reported!)) {
        expect(repo.labels.filter((l) => l.rule === rule).length, `${repo.url}: ${rule}`).toBe(Math.min(perRule, reported));
      }
    }
  });

  it('a known miss counts as caught only when a rule about that problem reports it', () => {
    const ids = new Set(ANALYZER_DEFINITIONS.flatMap((d) => d.rules.map((r) => r.id)));
    // every known miss says which rules are about it (none, when no rule is), and names rules that exist
    for (const miss of labels.false_negatives) {
      expect(Array.isArray(miss.expects), `${miss.file}:${miss.line}`).toBe(true);
      for (const id of miss.expects ?? []) expect(ids.has(id), `${miss.file}:${miss.line} expects ${id}`).toBe(true);
    }
    // the kept results are of those labels, and count a miss as caught by nothing else
    expect(results.false_negatives.each.map((c) => `${c.file}:${c.line}`)).toEqual(labels.false_negatives.map((m) => `${m.file}:${m.line}`));
    for (const [i, c] of results.false_negatives.each.entries()) {
      expect(c.expects, `${c.file}:${c.line}`).toEqual(labels.false_negatives[i]!.expects);
      for (const id of c.caught_by) expect(c.expects, `${c.file}:${c.line} caught by ${id}`).toContain(id);
    }
    expect(results.false_negatives.total).toBe(results.false_negatives.each.length);
    expect(results.false_negatives.caught).toBe(results.false_negatives.each.filter((c) => c.caught_by.length > 0).length);
  });

  it.each(said)('%s quotes the precision that was measured, and says which figure is which', (doc, text) => {
    const w = unseen.when_labelled;
    const f = first.when_labelled;
    const n = first.now;
    // on code the rules had never run on: every label, and how many could be judged
    expect(text).toContain(`${w.true_positive} were true, ${w.false_positive} false and ${w.debatable} debatable`);
    expect(text).toContain(`${w.true_positive} of the ${w.true_positive + w.false_positive} it could judge`);
    expect(text).toContain(`a sample of ${w.true_positive + w.false_positive + w.debatable} findings`);
    // and what became of them, the true ones lost as plainly as the false ones gone
    expect(text).toContain(`${unseen.now.false_positives_removed} of the ${w.false_positive} false ones are no longer reported, and ${unseen.now.true_positives_missed} of the true ones with them`);
    // who judged: a reader must not take it for a person's audit
    expect(text).toContain('AI reviewer (not a person');
    // on the corpus the rules were corrected on: as first reviewed, and as it stands, each called what it is
    expect(text).toContain(`${f.true_positive} of ${f.true_positive + f.false_positive} when first reviewed`);
    expect(text).toContain(`${n.true_positive} of ${n.true_positive + n.false_positive} are true`);
    // no other "N of M" may pass for a share of true findings
    const quoted = [...text.matchAll(/\b(\d+) of (?:the )?(\d+)(?= (?:were|are) true| it could judge| sampled findings| flagged findings| when first reviewed)/g)].map((m) => `${m[1]} of ${m[2]}`);
    const allowed = new Set([
      `${w.true_positive} of ${w.true_positive + w.false_positive}`,
      `${f.true_positive} of ${f.true_positive + f.false_positive}`,
      `${n.true_positive} of ${n.true_positive + n.false_positive}`,
    ]);
    for (const q of quoted) expect(allowed.has(q), `${doc}: ${q}`).toBe(true);
    // said with its reach: for how many of the rules, and how many known misses remain
    expect(text).toContain(`${measured} of the ${RULES} rules`);
    expect(text).toContain(`the other ${RULES - measured} `);
    // where each known miss is: in the first audit's commits, or in the product's own history
    const firstCommits = new Set(first.commits.map((c) => `${c.url}@${c.commit}`));
    const inFirst = labels.false_negatives.filter((m) => firstCommits.has(`${m.url}@${m.commit}`)).length;
    const own = labels.false_negatives.filter((m) => !firstCommits.has(`${m.url}@${m.commit}`) && m.url.endsWith(`/${PRODUCT.checkout}`)).length;
    expect(inFirst + own, `every known miss is in the first corpus or in ${PRODUCT.name}'s own history`).toBe(results.false_negatives.total);
    const where = own > 0 ? ` (${inFirst} in the first corpus, ${own} that ${PRODUCT.name} had in itself),` : ' in the first corpus,';
    expect(text).toContain(`of ${results.false_negatives.total} known misses${where} ${results.false_negatives.total - results.false_negatives.caught} are still missed`);
  });

  it('each rule\'s judged counts are the kept results\', and the precision it ships with is its estimate brought to them', () => {
    const kept = Object.fromEntries(results.rules.filter((r) => r.judged_now).map((r) => [r.rule, r.judged_now]));
    expect(JUDGED).toEqual(kept);
    expect(Object.keys(JUDGED)).toHaveLength(measured);
    for (const rule of allRules()) {
      expect(rule.judged, rule.id).toEqual(JUDGED[rule.id]);
      if (rule.judged) expect(rule.precision, rule.id).toBe(judgedPrecision(rule.stated!, rule.judged));
    }
  });

  it('the home page gives the figure of code the rules had never run on', () => {
    const { true_positive: held, false_positive: wrong, debatable } = unseen.when_labelled;
    const findings = held + wrong + debatable;
    const home = readable(join('apps', 'website', 'src', 'app', 'page.tsx'));
    expect(home).toMatch(new RegExp(`A separate AI reviewer read ${findings} findings on \\w+ public projects the rules had never run on\\. Of the false ones, ${unseen.now.false_positives_removed} are no longer reported\\.`));
    // what came of them is drawn beside it, from these numbers (the site's own test reads the picture)
    expect(home).toContain('<Precision />');
    expect(JSON.parse(readFileSync(join(ROOT, 'apps/website/src/data/results.json'), 'utf8')).reviewed).toEqual({
      projects: unseen.commits.length, findings, held, wrong, debatable, corrected: unseen.now.false_positives_removed, lost: unseen.now.true_positives_missed,
    });
  });

  it('the page of limits says what came of the fixes that were asked for, as they were counted', () => {
    const fixes = JSON.parse(readFileSync(join(ROOT, 'evaluation/fixes/results.json'), 'utf8')) as {
      measured_at: string; asked: number; written: number; proven: number; proven_at_first_answer: number; accepted: number; to_change: number;
      each: { rule: string; proven: boolean | null; answers: number; reviewed: string | null }[];
    };
    const written = fixes.each.filter((f) => f.proven !== null);
    expect(fixes).toMatchObject({
      asked: fixes.each.length, written: written.length, proven: written.filter((f) => f.proven).length,
      proven_at_first_answer: written.filter((f) => f.proven && f.answers === 1).length,
      accepted: written.filter((f) => f.reviewed === 'accept').length, to_change: written.filter((f) => f.reviewed === 'change').length,
    });
    const ids = new Set(allRules().map((r) => r.id));
    for (const f of fixes.each) expect(ids.has(f.rule), f.rule).toBe(true);
    const text = readable(LIMITS);
    expect(text).toContain(`on ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(fixes.measured_at))},`);
    expect(text).toContain(`of ${fixes.asked} fixes asked for on one public project, chosen before any was seen, ${fixes.asked - fixes.written} was refused beforehand`);
    expect(fixes.proven_at_first_answer).toBe(fixes.written);
    expect(text).toContain(`The other ${fixes.written} were each proven at the model's first answer.`);
    expect(text).toContain(`${fixes.accepted} could be taken as they are, and ${fixes.to_change} put a limit`);
  });

  it('the README and the strategy give the figure weighted by what each rule reported, and the README each project\'s', () => {
    const weighted = `${Math.round(unseen.when_labelled.weighted_by_what_each_rule_reported!.precision * 100)}%`;
    for (const [doc, text] of said.slice(1)) expect(text, doc).toContain(`each rule reported, ${weighted}`);
    const byProject = unseen.commits.map((c) => `${c.true_positive} of ${c.true_positive + c.false_positive}`);
    expect(said[2][1]).toContain(`${byProject.slice(0, -1).join(', ')} and ${byProject.at(-1)} by project`);
  });
});

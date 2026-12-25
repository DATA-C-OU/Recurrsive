import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { counted, effortSaid, estimated, firstVersionOutside, hoursSaid, inVersionRanges, isPreRelease, plural, versionBefore } from '../../utils/text.js';

describe('versionBefore', () => {
  it('orders releases by their numbers, however many there are', () => {
    expect(versionBefore('4.17.20', '4.17.21')).toBe(true);
    expect(versionBefore('4.17.21', '4.17.20')).toBe(false);
    expect(versionBefore('1.9.0', '1.10.0')).toBe(true);
    expect(versionBefore('2.0', '2.0.1')).toBe(true);
    expect(versionBefore('v3.2.5', '3.2.5')).toBe(false);
    expect(versionBefore('3.2.5', '3.2.5')).toBe(false);
    expect(versionBefore('0', '0.0.1')).toBe(true);
  });

  it('puts a pre-release before the release it leads to, in semver and in Python\'s spelling', () => {
    expect(versionBefore('4.0.0-rc.1', '4.0.0')).toBe(true);
    expect(versionBefore('4.0.0', '4.0.0-rc.1')).toBe(false);
    expect(versionBefore('4.0.0-beta.2', '4.0.0-beta.10')).toBe(true);
    expect(versionBefore('2.0rc1', '2.0')).toBe(true);
    expect(versionBefore('2.0.dev3', '2.0')).toBe(true);
    expect(versionBefore('2.0a1', '2.0b1')).toBe(true);
    // a build tag or a post-release is not before its release
    expect(versionBefore('1.0.0+build.5', '1.0.0')).toBe(false);
    expect(versionBefore('1.0.post1', '1.0')).toBe(false);
  });
});

describe('version ranges', () => {
  it('a version lies in a span from where it starts to before its fix, or up to and including the last affected', () => {
    const fixed = [{ introduced: '2.0.0', fixed: '2.4.1' }];
    expect(['1.9.9', '2.0.0', '2.4.0', '2.4.1', '3.0.0'].map((v) => inVersionRanges(v, fixed))).toEqual([false, true, true, false, false]);
    const last = [{ introduced: '0', lastAffected: '1.2.0' }];
    expect(['0.1.0', '1.2.0', '1.2.1'].map((v) => inVersionRanges(v, last))).toEqual([true, true, false]);
    // neither end: still open
    expect(inVersionRanges('9.0.0', [{ introduced: '4.0.0' }])).toBe(true);
    expect(inVersionRanges('3.9.0', [{ introduced: '4.0.0' }])).toBe(false);
    expect(inVersionRanges('1.0.0', [])).toBe(false);
  });

  it('the first version outside every set is the least upgrade that leaves them all, a release before a pre-release', () => {
    const a = [{ introduced: '0', fixed: '14.2.10' }];
    const b = [{ introduced: '13.0.0', fixed: '14.2.25' }, { introduced: '15.0.0', fixed: '15.2.3' }];
    expect(firstVersionOutside('14.1.0', [a])).toBe('14.2.10');
    expect(firstVersionOutside('14.1.0', [a, b])).toBe('14.2.25');
    // a fix that is itself inside another set's span is not the answer
    const c = [{ introduced: '14.0.0', fixed: '15.2.3' }];
    expect(firstVersionOutside('14.1.0', [a, b, c])).toBe('15.2.3');
    // no version named beyond a span that is still open
    expect(firstVersionOutside('14.1.0', [a, [{ introduced: '0' }]])).toBeUndefined();
    expect(firstVersionOutside('14.1.0', [])).toBeUndefined();
    // already past every fix named: nothing later to go to
    expect(firstVersionOutside('16.0.0', [a, b])).toBeUndefined();
    // a canary that fixes it comes after the release that does, when there is one
    expect(firstVersionOutside('14.1.0', [[{ introduced: '0', fixed: '14.2.0-canary.3' }, { introduced: '14.2.0', fixed: '14.2.5' }]])).toBe('14.2.5');
    expect(firstVersionOutside('14.1.0', [[{ introduced: '0', fixed: '15.0.0-rc.1' }]])).toBe('15.0.0-rc.1');
  });

  it('knows a pre-release by what follows its numbers', () => {
    expect(['4.0.0-rc.1', '15.0.0-canary.56', '2.0rc1', '2.0.dev3', '1.0a2'].map(isPreRelease)).toEqual([true, true, true, true, true]);
    expect(['4.0.0', '1.0.0+build.5', '1.0.post1', '2024.1'].map(isPreRelease)).toEqual([false, false, false, false]);
  });
});

describe('plural', () => {
  it('says one thing in the singular and every other count in the plural', () => {
    expect(plural(1, 'finding')).toBe('1 finding');
    expect(plural(0, 'finding')).toBe('0 findings');
    expect(plural(3, 'finding')).toBe('3 findings');
    expect(plural(1, 'opportunity', 'opportunities')).toBe('1 opportunity');
    expect(plural(2, 'analysis', 'analyses')).toBe('2 analyses');
    // a count is written with its separators, here as everywhere
    expect(plural(1450, 'finding')).toBe('1,450 findings');
    expect([0, 999, 1450, 288_271].map(counted)).toEqual(['0', '999', '1,450', '288,271']);
  });
});

describe('an estimate', () => {
  it('is a figure of two significant figures, no finer than a tenth', () => {
    expect([0.35, 0.6, 1.25, 9.96, 12.5, 14, 99.5, 348.5, 2788, 27_880].map(estimated)).toEqual([0.4, 0.6, 1.3, 10, 13, 14, 100, 350, 2800, 28_000]);
    // rounding it again changes nothing: what the server gives, a surface can write as it is
    for (const n of [0.4, 0.6, 1.3, 10, 13, 14, 100, 350, 2800, 28_000]) expect(estimated(n)).toBe(n);
    expect([0, -3, Number.NaN, Number.POSITIVE_INFINITY].map(estimated)).toEqual([0, 0, 0, 0]);
  });

  it('is written the same on every surface: the figure, "h", and the size', () => {
    // The same examples hold the dashboard's formatHours to this (apps/dashboard/src/__tests__/lib/format.test.ts)
    expect([0.6, 1, 13, 350, 2800, 28_000].map(hoursSaid)).toEqual(['0.6 h', '1 h', '13 h', '350 h', '2,800 h', '28,000 h']);
    expect(effortSaid({ estimated_hours: 350, t_shirt: 'xl' })).toBe('350 h, size XL');
    expect(effortSaid({ t_shirt: 'm' })).toBe('size M');
  });
});

/**
 * Every count a person reads says "1 finding", never "1 findings": a count
 * written straight before a plural noun in a template is refused unless it
 * can never be 1 (a constant, or a total shown only when there are several),
 * which the list below says, line by line, with why. Log lines are left out:
 * an operator's, not a person's reading.
 */
describe('every count a person reads', () => {
  const ROOT = resolve(__dirname, '../../../../..');
  const NOUNS = [
    'analyses', 'findings', 'opportunities', 'rules', 'runs', 'projects', 'files', 'entities', 'relationships', 'outcomes',
    'decisions', 'snapshots', 'sessions', 'users', 'keys', 'schedules', 'violations', 'locations', 'occurrences',
    'items', 'events', 'errors', 'analyzers', 'dimensions', 'lines', 'tokens', 'requests', 'seconds', 'minutes', 'hours',
    'days', 'members', 'invites', 'webhooks', 'deliveries', 'exports', 'credentials', 'explanations', 'changes', 'points',
    'policies', 'accounts', 'symbols', 'endpoints',
  ];
  const COUNT_BEFORE_NOUN = new RegExp(`\\$\\{[^}]*\\}(?: (?:open|closed|new|more))? (?:${NOUNS.join('|')})\\b`);
  /** "3 finding(s)": the reader does the work the code should. Looked for in the text of string literals only; "http(s)" names two schemes. */
  const HEDGED_PLURAL = /[a-z](?<!\bhttp)\(s\)/;

  /** The literal text of the strings on a line ('…', "…", `…` with each `${…}` taken out). */
  function stringText(line: string): string {
    const texts: string[] = [];
    for (const m of line.matchAll(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g)) {
      let text = m[0].slice(1, -1);
      // Nested expressions first: take out innermost ${…} until none is left
      for (let previous = ''; previous !== text; ) {
        previous = text;
        text = text.replace(/\$\{[^{}]*\}/g, ' ');
      }
      texts.push(text);
    }
    return texts.join(' ');
  }
  const LOG = /\b\w*[lL]ogger\.(?:info|warn|error|debug)\(/;

  /** Lines where the count is never 1, with why. Matched by file and a piece of the line. */
  const NEVER_ONE: Array<{ file: string; text: string; why: string }> = [
    { file: 'apps/cli/src/commands/graph.ts', text: 'Showing 50 of ${entities.length} entities', why: 'shown only when there are more than 50' },
    { file: 'apps/cli/src/commands/opportunities.ts', text: 'matches ${matches.length} opportunities', why: 'said only when several match' },
    { file: 'apps/server/src/project-states.ts', text: 'This server has ${all.length} projects', why: 'said only when there are several' },
    { file: 'apps/server/src/routes/scheduling.ts', text: 'every ${MIN_INTERVAL_MINUTES} minutes', why: 'a constant, 15' },
    { file: 'apps/server/src/routes/scheduling.ts', text: 'This server has ${MAX_SCHEDULES} schedules', why: 'a constant, 50' },
    { file: 'apps/dashboard/src/app/batch/page.tsx', text: 'up to ${MAX_PROJECTS} projects', why: 'a constant, 10' },
    { file: 'packages/engine/src/coverage.ts', text: 'of ${counted(coverage.rules.total)} rules', why: 'every rule the product has, 41' },
    { file: 'packages/engine/src/coverage.ts', text: 'All ${coverage.rules.total} rules', why: 'every rule the product has, 41' },
    { file: 'packages/analyzers/src/rules/code-health.ts', text: 'has ${counted(f.lines)} lines', why: 'reported only for files over the size threshold' },
    { file: 'packages/analyzers/src/rules/code-health.ts', text: 'changed more than ${HISTORY_DEFAULTS.maxChangeset} files', why: 'a constant, 30' },
    { file: 'packages/analyzers/src/rules/ai.ts', text: 'is hard-coded in ${new Set(l.map((c) => c.loc.file)).size} files', why: 'reported only from 3 files up' },
    { file: 'packages/analyzers/src/rules/code-health.ts', text: '${s.lineCount} lines)', why: 'a function of complexity 25 or more is many lines long' },
    { file: 'packages/opportunities/src/builder.ts', text: 'files.size > 1 ? ` (${counted(occurrences)} in ${counted(files.size)} files)`', why: 'said only from 2 files up' },
    { file: 'apps/server/src/events/dispatch.ts', text: "→ ${String(e.data['after'])} occurrences", why: 'labels a before → after pair, not one count' },
    { file: 'apps/dashboard/src/components/views/snapshots.tsx', text: 'of ${formatCount(s.coverage.rules.total)} rules', why: 'every rule the product has, 41' },
    { file: 'packages/reasoning/src/llm/anthropic-adapter.ts', text: 'cut off at ${options?.max_tokens', why: 'a token budget, thousands' },
    { file: 'apps/website/src/app/docs/rules/page.tsx', text: '${RULES.length} rules', why: 'every rule the product has, 53' },
    { file: 'apps/website/src/app/example/page.tsx', text: '${opportunities.length} opportunities', why: 'the example has several, or it is no example' },
    { file: 'apps/server/src/routes/graph.ts', text: 'at most ${counted(MAX_NEIGHBORS * 10)', why: 'a constant, 5,000' },
  ];

  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      if (['node_modules', 'dist', '.next', '__tests__'].includes(name)) return [];
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sources(path);
      return /\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) ? [path] : [];
    });
  }

  it('none says "1 findings"', () => {
    const roots = ['apps', 'packages'].flatMap((top) =>
      readdirSync(join(ROOT, top)).map((name) => join(ROOT, top, name, 'src')).filter((p) => { try { return statSync(p).isDirectory(); } catch { return false; } }));
    const offending: string[] = [];
    for (const file of roots.flatMap(sources)) {
      const rel = relative(ROOT, file);
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line) || !(COUNT_BEFORE_NOUN.test(line) || HEDGED_PLURAL.test(stringText(line)))) return;
        if (LOG.test(lines.slice(Math.max(0, i - 2), i + 1).join('\n'))) return;
        if (NEVER_ONE.some((a) => a.file === rel && line.includes(a.text))) return;
        offending.push(`${rel}:${i + 1}: ${line.trim().slice(0, 140)}`);
      });
    }
    expect(offending, 'use plural(n, one, many) for a count a person reads, or list the line with why it is never 1').toEqual([]);
  });

  it('every line on the list still exists (a stale entry would excuse nothing and hide nothing)', () => {
    for (const entry of [...NEVER_ONE, ...HOURS_AS_GIVEN]) {
      expect(readFileSync(join(ROOT, entry.file), 'utf8'), `${entry.file}: ${entry.text}`).toContain(entry.text);
    }
  });

  /**
   * Hours of effort are written by `hoursSaid` or `effortSaid` (the
   * dashboard's `formatHours`), so no surface says "348.5h" where another
   * says "350 h": on a line that speaks of effort, a figure put straight
   * before "h" or "hour" in a template, or handed to `plural` as hours, is
   * refused. What is left as given is
   * arithmetic shown as arithmetic and what the model is handed, listed with why.
   */
  const HOURS_WRITTEN_HERE = /\$\{[^}]*\}\s?(?:h\b|hours?\b)|plural\([^,)]*,\s*'hour'|\bhours?\b[:*\s]*\$\{/;
  /** A line that speaks of effort: a duration ("2h 5m") or an interval ("every 6 hours") is another figure. */
  const OF_EFFORT = /effort|estimated_hours|baseHours|perOccurrenceHours/i;
  const HOURS_AS_GIVEN: Array<{ file: string; text: string; why: string }> = [
    { file: 'packages/opportunities/src/builder.ts', text: '`Effort = ${effortModel.baseHours}h + ${effortModel.perOccurrenceHours}h', why: 'the sum as arithmetic, in the terms the rule\'s author gave; part of what an explanation was written from' },
    { file: 'packages/opportunities/src/ranking.ts', text: "const hours = `${b.effort_hours} ${b.effort_hours === 1 ? 'hour' : 'hours'}`", why: 'the priority\'s arithmetic, as a sentence; part of what an explanation was written from' },
    { file: 'packages/reasoning/src/explain.ts', text: "plural(o.effort.estimated_hours, 'hour')", why: 'what the model is given: its wording is part of an explanation\'s fingerprint' },
    { file: 'packages/reasoning/src/brief.ts', text: "plural(o.effort.estimated_hours, 'hour')", why: 'what the model is given' },
  ];

  /**
   * A count is written with its separators by `counted` (the dashboard's
   * `formatCount`), which `plural` uses: "4,000 files could not be read … and
   * 3997 more" was one sentence. Beyond the counted nouns above, the two ways
   * a count is said are "N more" and "N of M": there, each figure goes
   * through the helper. And no source calls `toLocaleString` itself, but the
   * helpers' own files.
   */
  const WRITTEN = /^\s*(?:counted|formatCount|plural)\(/;
  const isFigure = (expression: string): boolean => !WRITTEN.test(expression) && !expression.includes('plural(') && !/['"`]/.test(expression);
  const NAMES_NOT_COUNTS: Array<{ file: string; text: string; why: string }> = [
    { file: 'apps/server/src/routes/push-hook.ts', text: '${pushed} of ${', why: 'a branch of a repository' },
    { file: 'packages/analyzers/src/rules/server-client.ts', text: '${c.callee} of ${c.client}', why: 'a method of a client' },
  ];
  const HELPERS_OWN = ['packages/core/src/utils/text.ts', 'apps/dashboard/src/lib/format.ts', 'apps/website/src/lib/results.ts'];

  it('none writes a count without its separators beside "more" or "of", or formats a number itself', () => {
    const roots = ['apps', 'packages'].flatMap((top) =>
      readdirSync(join(ROOT, top)).map((name) => join(ROOT, top, name, 'src')).filter((p) => { try { return statSync(p).isDirectory(); } catch { return false; } }));
    const offending: string[] = [];
    for (const file of roots.flatMap(sources)) {
      const rel = relative(ROOT, file);
      if (HELPERS_OWN.includes(rel)) continue;
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line) || LOG.test(lines.slice(Math.max(0, i - 2), i + 1).join('\n'))) return;
        if (NAMES_NOT_COUNTS.some((a) => a.file === rel && line.includes(a.text))) return;
        // "Rank 3 of 27" is a position, not a count
        const bare = [...line.matchAll(/(?<![Rr]ank )\$\{([^{}]+)\} of \$\{([^{}]+)\}/g)].some((m) => isFigure(m[1]!) || isFigure(m[2]!))
          || [...line.matchAll(/\$\{([^{}]+)\} more\b/g)].some((m) => isFigure(m[1]!));
        if (bare || /\.toLocaleString\(/.test(line)) offending.push(`${rel}:${i + 1}: ${line.trim().slice(0, 140)}`);
      });
    }
    expect(offending, 'write a count with counted(n) (formatCount in the dashboard) or plural(n, one), which give it its separators').toEqual([]);
    for (const entry of NAMES_NOT_COUNTS) expect(readFileSync(join(ROOT, entry.file), 'utf8'), `${entry.file}: ${entry.text}`).toContain(entry.text);
  });

  it('none writes hours of effort its own way', () => {
    const roots = ['apps', 'packages'].flatMap((top) =>
      readdirSync(join(ROOT, top)).map((name) => join(ROOT, top, name, 'src')).filter((p) => { try { return statSync(p).isDirectory(); } catch { return false; } }));
    const offending: string[] = [];
    for (const file of roots.flatMap(sources)) {
      const rel = relative(ROOT, file);
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line) || !(HOURS_WRITTEN_HERE.test(line) && OF_EFFORT.test(line))) return;
        if (HOURS_AS_GIVEN.some((a) => a.file === rel && line.includes(a.text))) return;
        offending.push(`${rel}:${i + 1}: ${line.trim().slice(0, 140)}`);
      });
    }
    expect(offending, 'write hours of effort with hoursSaid or effortSaid (formatHours in the dashboard), or list the line with why it stays as given').toEqual([]);
  });
});

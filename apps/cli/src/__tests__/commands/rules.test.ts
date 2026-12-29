/**
 * `rules`, through the real program and the real rules: the list,
 * one in full by its id or by what people call it, and its example.
 */

import { ANALYZER_DEFINITIONS } from '#analyzers';
import { describe, expect, it } from 'vitest';
import { runCli } from '../helpers/run-cli.js';
import { PRODUCT } from '#core';

const rules = (...args: string[]) => runCli('/', 'rules', ...args);
const RULES = ANALYZER_DEFINITIONS.flatMap((a) => a.rules);
/** The ids a list names, one a rule. */
const listed = (output: string): string[] => [...output.matchAll(/^ {5}[A-Z]+ · (\S+) · /gm)].map((m) => m[1]!);

describe('rules', () => {
  it('lists every rule under its analyzer, with how severe it is and what it reads, where nothing was analyzed', async () => {
    const { output, exitCode } = await rules();
    expect(exitCode).toBe(0);
    expect(listed(output)).toEqual(RULES.map((r) => r.id));
    for (const { name } of ANALYZER_DEFINITIONS) expect(output).toContain(`── ${name} ─`);
    expect(output).toContain(`${RULES.length} rules. One in full, with an example: ${PRODUCT.command} rules <id>`);
  });

  it('shows one in full: why, how it is fixed, the example with its signs, how it knows and where it stands on the web', async () => {
    const { output } = await rules('security.sql-built-from-input');
    const order = ['HIGH · security.sql-built-from-input', 'Also called SQL injection', 'Why it matters:', 'How to fix it:', '── In an Example (TypeScript)', '  src/orders.ts', '── How It Knows', `${PRODUCT.ignoreMarker} security.sql-built-from-input -- <reason>`, `${PRODUCT.site}/docs/rules/security/sql-built-from-input`];
    expect(order.map((words) => output.indexOf(words)).every((at, i, all) => at >= 0 && (i === 0 || at > all[i - 1]!))).toBe(true);
    expect(output).toMatch(/^ {2}- .*req\.query\.customer\}/m);
    expect(output).toMatch(/^ {2}\+ .*\$1/m);
    expect(output).toContain(`Also in Python and Go: ${PRODUCT.command} rules security.sql-built-from-input --language python`);
    expect((await rules('security.sql-built-from-input', '--language', 'Go')).output).toContain('── In an Example (Go)');
  });

  it('knows a rule by its name alone, by what people call it and by its entry in a public catalog; several are listed', async () => {
    for (const words of [['sql-built-from-input'], ['SQL', 'injection'], ['cwe-89']]) {
      expect((await rules(...words)).output, words.join(' ')).toContain('── SQL built from request input ─');
    }
    const several = listed((await rules('timeout')).output);
    expect(several).toContain('ai.llm-call-without-timeout');
    expect(several.length).toBeGreaterThan(1);
  });

  it('keeps to a language and a category, and gives the history a rule reads', async () => {
    const go = listed((await rules('--language', 'go', '--category', 'security')).output);
    expect(go).toContain('security.sql-built-from-input');
    expect(go.every((id) => RULES.some((r) => r.id === id && r.category === 'security'))).toBe(true);
    expect((await rules('architecture.hotspot')).output).toMatch(/Its history, when it is found:\n +\w+, \d+ commits/);
  });

  it('gives the same as JSON, one with its examples', async () => {
    const all = JSON.parse((await rules('--json')).output) as Array<{ id: string }>;
    expect(all.map((r) => r.id)).toEqual(RULES.map((r) => r.id));
    const one = JSON.parse((await rules('cwe-89', '--json')).output) as { page: string; examples: Array<{ language: string }> };
    expect(one).toMatchObject({ id: 'security.sql-built-from-input', known_as: expect.arrayContaining([expect.objectContaining({ name: 'CWE-89' })]) });
    expect(one.examples.map((e) => e.language)).toEqual(['TypeScript', 'Python', 'Go']);
  });

  it('says when no rule is called so, among those asked for', async () => {
    const { output, exitCode } = await rules('cobol', '--language', 'go');
    expect(exitCode).toBe(1);
    expect(output).toContain(`No rule is called "cobol" among those that read go. \`${PRODUCT.command} rules\` lists them all.`);
  });
});

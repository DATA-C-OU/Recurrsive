/**
 * @module @recurrsive/cli/commands/rules
 *
 * `recurrsive rules`: what an analysis asks of code. The rules by analyzer,
 * or one in full: why it matters, how it is fixed, how sure it is and from
 * what, and an example of what it finds with the same code done as it
 * advises. Read from the rules themselves: no analysis is needed, and
 * nothing is asked of a server.
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import { ANALYZER_DEFINITIONS, examplesOf, languagesRead } from '@recurrsive/analyzers';
import { changedLines, CHECK_YOURSELF, knownName, OpportunityCategorySchema, plural, rulePage, type RuleExample } from '@recurrsive/core';
import { bold, cyan, dim, error, green, header, red, severityBadge, severityColor, withCode } from '../output/terminal.js';

/** A rule and the analyzer that asks it. */
interface Listed { analyzer: string; rule: (typeof ANALYZER_DEFINITIONS)[number]['rules'][number]; languages: readonly string[] | null }

const ALL: readonly Listed[] = ANALYZER_DEFINITIONS.flatMap((a) => a.rules.map((rule) => ({ analyzer: a.name, rule, languages: languagesRead(rule) ?? null })));

/** The rules somebody means: the one of this id, with or without its area; else every one whose id, title or other names have all the words. */
function meant(words: string, among: readonly Listed[]): Listed[] {
  const asked = words.trim().toLowerCase();
  const byId = among.filter(({ rule }) => rule.id === asked || rule.id.endsWith(`.${asked}`));
  if (byId.length > 0) return byId;
  const each = asked.split(/\s+/);
  return among.filter(({ rule }) => {
    const names = [rule.id, rule.title, ...rule.knownAs].join('\n').toLowerCase();
    return each.every((word) => names.includes(word));
  });
}

const percent = (x: number): string => `${Math.round(x * 100)}%`;
const reads = (languages: readonly string[] | null): string => languages?.join(', ') ?? 'any language';
const isFor = (language: string) => (name: string): boolean => name.toLowerCase() === language.toLowerCase();

/** What a rule says of itself, as `--json` gives it. */
const asData = ({ analyzer, rule: r, languages }: Listed) => ({
  id: r.id, analyzer, title: r.title, category: r.category, severity: r.severity, precision: r.precision, judged: r.judged ?? null,
  known_as: r.knownAs.map(knownName), basis: r.basis, rationale: r.rationale, fix: r.fix, check_yourself: r.checkYourself ?? null, languages, page: rulePage(r.id),
});

function printChange({ file, change }: RuleExample['files'][number]): void {
  console.log(`\n  ${cyan(file)}`);
  for (const { is, text } of changedLines(change)) {
    console.log(is === 'removed' ? red(`  - ${text}`) : is === 'added' ? green(`  + ${text}`) : `    ${text}`);
  }
}

function printHistory(says: string, history: string | undefined): void {
  if (history === undefined) return;
  console.log(`\n  ${says}`);
  for (const line of history.split('\n')) console.log(dim(`    ${line}`));
}

/** The example in the language asked for, else the first, and where the others are. */
function printExample(id: string, language: string | undefined): void {
  const examples = examplesOf(id);
  const shown = (language && examples.find((e) => isFor(language)(e.language))) || examples[0];
  if (!shown) return;
  header(`In an Example (${shown.language})`);
  console.log(dim('  - what it finds, + what it advises; the rule itself has read both'));
  for (const file of shown.files) printChange(file);
  printHistory('Its history, when it is found:', shown.history);
  printHistory('Its history, once it is settled:', shown.later);
  const others = examples.filter((e) => e !== shown).map((e) => e.language);
  if (others.length > 0) console.log(`\n  Also in ${others.join(' and ')}: ${cyan(`recurrsive rules ${id} --language ${others[0]!.toLowerCase()}`)}`);
}

function printRule({ rule: r, languages }: Listed, language: string | undefined): void {
  header(r.title);
  console.log(`  ${severityBadge(r.severity)} ${severityColor(r.severity)} · ${bold(r.id)} · ${dim(`reads ${reads(languages)}`)}`);
  if (r.knownAs.length > 0) console.log(`  ${dim(`Also called ${r.knownAs.map((k) => knownName(k).name).join(', ')}`)}`);
  console.log(`\n  ${bold('Why it matters:')} ${withCode(r.rationale)}`);
  console.log(`\n  ${bold('How to fix it:')} ${withCode(r.fix)}`);
  if (r.checkYourself) console.log(`\n  ${bold(`${CHECK_YOURSELF}:`)} ${withCode(r.checkYourself)}`);
  printExample(r.id, language);
  header('How It Knows');
  console.log(`  ${withCode(r.basis)}`);
  console.log(`\n  ${percent(r.precision)} of its findings are expected to be right, ${r.judged ? 'from what reviewers judged of them' : 'by its author\'s estimate'}.`);
  console.log(`\n  Leave one place out, with a comment on its line: ${cyan(`recurrsive-ignore ${r.id} -- <reason>`)}`);
  console.log(`  On the web: ${cyan(rulePage(r.id))}`);
}

function printList(rules: readonly Listed[]): void {
  for (const analyzer of new Set(rules.map((r) => r.analyzer))) {
    header(analyzer);
    for (const { rule: r, languages } of rules.filter((l) => l.analyzer === analyzer)) {
      console.log(`  ${severityBadge(r.severity)} ${r.title}`);
      console.log(`     ${severityColor(r.severity)}${dim(` · ${r.id} · ${reads(languages)}`)}`);
    }
  }
  console.log(`\n  ${plural(rules.length, 'rule')}. One in full, with an example: ${cyan('recurrsive rules <id>')}`);
}

interface RulesOptions { language?: string; category?: string; json?: boolean }

/** The rules asked for, printed; or what to ask instead, when there is none. */
function answer(words: string[], { language, category, json }: RulesOptions): void {
  const among = ALL.filter((l) => (!category || l.rule.category === category) && (!language || l.languages === null || l.languages.some(isFor(language))));
  const asked = words.join(' ');
  const found = asked.trim() ? meant(asked, among) : among;
  const [only] = found;
  if (!only) {
    error(`No rule is called ${asked ? `"${asked}"` : 'so'}${language || category ? ` among those ${[language && `that read ${language}`, category && `about ${category}`].filter(Boolean).join(' and ')}` : ''}. \`recurrsive rules\` lists them all.`);
    process.exitCode = 1;
    return;
  }
  // One is what was meant; several are a list to choose from
  const one = asked.trim() !== '' && found.length === 1;
  if (json) console.log(JSON.stringify(one ? { ...asData(only), examples: examplesOf(only.rule.id) } : found.map(asData), null, 2));
  else if (one) printRule(only, language);
  else printList(found);
}

/**
 * Register the `rules` command on the given Commander program.
 *
 * @param program - The root Commander program.
 */
export function registerRulesCommand(program: Command): void {
  program
    .command('rules [words...]')
    .description('What an analysis asks of code: every rule, or one in full with an example of what it finds and what it advises; by its id, or by what it is called ("sql injection", CWE-89)')
    .option('--language <name>', 'Only the rules that read this language, and their example in it: typescript, python, go')
    .option('--category <category>', `Only the rules of this category: ${OpportunityCategorySchema.options.join(', ')}`)
    .option('--json', 'Output as JSON')
    .action(answer);
}

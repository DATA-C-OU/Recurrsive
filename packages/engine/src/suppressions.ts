/**
 * Suppressions: findings a team accepted on purpose, written in the
 * repository so they are reviewed with the code.
 *
 * - Inline, in any comment: `recurrsive-ignore <rule-id>[,<rule-id>…] -- <reason>`.
 *   After code on the same line it covers that line; on a line of its own it
 *   covers the next line of code.
 * - `.recurrsiveignore` at the root: `<rule-id>[,…] <path pattern> -- <reason>`
 *   per line (gitignore patterns), for findings with no line of code
 *   (package.json, YAML) or whole directories.
 *
 * A reason is required, a rule must exist, and a suppression that matches
 * nothing is reported as unused: suppressions stay honest and get cleaned up.
 */

import { plural } from '@recurrsive/core';
import ignore from 'ignore';
import ts from 'typescript';
import { parseSource } from './extract/ts-parse.js';
import { isMatchable, MAX_DOUBLE_STARS } from './extract/patterns.js';
import type { Finding, InvalidSuppressionFact, SuppressionFact } from '@recurrsive/core';

export const IGNORE_FILE = '.recurrsiveignore';

/** The word every suppression written in a comment holds: a file without it holds none. */
export const SUPPRESSION_MARKER = 'recurrsive-ignore';
/** The marker, right after a comment opener (so a mention in a string or a document is not one). */
const MARKER = /(?:^|\s)(\/\/+|#+|\/\*+|\*|<!--|--)[ \t]*recurrsive-ignore\b/;
const RULES = /^([a-z0-9_.*-]+(?:\s*,\s*[a-z0-9_.*-]+)*)$/i;
/** Lines that hold no code (blank, or only comment syntax). */
const NOT_CODE = /^\s*(\/\/|#|\*|\/\*|\*\/|<!--|-->|$)/;

function parseRules(text: string): string[] | null {
  const m = RULES.exec(text.trim());
  return m ? m[1]!.split(',').map((r) => r.trim()) : null;
}

const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/i;

/**
 * Spans of string, template and regular-expression literals and JSX text in a
 * JavaScript or TypeScript file: a marker inside one is text, not a comment
 * (a test's fixture, a code generator). Parsed only when a line holds a marker.
 */
function literalSpans(file: string, content: string): Array<[number, number]> {
  const kind = /x$/i.test(file) ? ts.ScriptKind.TSX : /\.[cm]?js$/i.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const source = parseSource(file, content, false, kind);
  const spans: Array<[number, number]> = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) || ts.isRegularExpressionLiteral(node) || ts.isJsxText(node)
    ) {
      spans.push([node.getStart(source), node.end]);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return spans;
}

/** Inline suppressions in one file. */
export function extractInlineSuppressions(file: string, content: string): { suppressions: SuppressionFact[]; invalid: InvalidSuppressionFact[] } {
  const suppressions: SuppressionFact[] = [];
  const invalid: InvalidSuppressionFact[] = [];
  const lines = content.split('\n');
  let spans: Array<[number, number]> | null = null;
  const lineStart: number[] = [];
  for (let i = 0, offset = 0; i < lines.length; offset += lines[i]!.length + 1, i++) lineStart.push(offset);
  lines.forEach((text, i) => {
    const at = MARKER.exec(text);
    if (!at) return;
    if (SCRIPT.test(file)) {
      spans ??= literalSpans(file, content);
      const offset = lineStart[i]! + at.index + at[0].indexOf('recurrsive-ignore');
      if (spans.some(([start, end]) => offset >= start && offset < end)) return;
    }
    const loc = { file, line: i + 1, column: at.index + 1 };
    // What closes the comment is not part of what it says (read from the end: as a pattern it tried every run of spaces in the line)
    const said = text.slice(at.index + at[0].length).trimEnd();
    const body = said.endsWith('*/') ? said.slice(0, -2).trimEnd() : said.endsWith('-->') ? said.slice(0, -3).trimEnd() : said;
    const sep = body.indexOf(' -- ');
    const reason = sep >= 0 ? body.slice(sep + 4).trim() : '';
    const rules = parseRules(sep >= 0 ? body.slice(0, sep) : body);
    const raw = text.trim().slice(0, 200);
    if (!rules) return void invalid.push({ loc, text: raw, problem: 'Name the rule: recurrsive-ignore <rule-id> -- <reason>.' });
    if (!reason) return void invalid.push({ loc, text: raw, problem: 'Give the reason after " -- ": a suppression without one is not applied.' });
    // After code on the same line: that line. Alone: the next line of code.
    const before = text.slice(0, at.index).trim();
    let line = i + 1;
    if (!before) {
      let next = i + 1;
      while (next < lines.length && NOT_CODE.test(lines[next]!)) next++;
      if (next >= lines.length) return void invalid.push({ loc, text: raw, problem: 'No line of code follows it.' });
      line = next + 1;
    }
    suppressions.push({ rules, reason, loc, scope: { kind: 'line', file, line } });
  });
  return { suppressions, invalid };
}

/** The lines of `.recurrsiveignore`. */
export function parseIgnoreFile(content: string): { suppressions: SuppressionFact[]; invalid: InvalidSuppressionFact[] } {
  const suppressions: SuppressionFact[] = [];
  const invalid: InvalidSuppressionFact[] = [];
  content.split('\n').forEach((text, i) => {
    const line = text.trim();
    if (!line || line.startsWith('#')) return;
    const loc = { file: IGNORE_FILE, line: i + 1, column: 1 };
    const sep = line.indexOf(' -- ');
    const reason = sep >= 0 ? line.slice(sep + 4).trim() : '';
    const [ruleText, pattern, ...rest] = (sep >= 0 ? line.slice(0, sep) : line).trim().split(/\s+/);
    const rules = ruleText ? parseRules(ruleText) : null;
    if (!rules || !pattern || rest.length > 0) return void invalid.push({ loc, text: line.slice(0, 200), problem: 'Write <rule-id> <path pattern> -- <reason>.' });
    if (!reason) return void invalid.push({ loc, text: line.slice(0, 200), problem: 'Give the reason after " -- ": a suppression without one is not applied.' });
    if (!isMatchable(pattern)) return void invalid.push({ loc, text: line.slice(0, 200), problem: `Write the path pattern with at most ${MAX_DOUBLE_STARS} \`**\`: one with more is not applied.` });
    suppressions.push({ rules, reason, loc, scope: { kind: 'path', pattern } });
  });
  return { suppressions, invalid };
}

export interface SuppressedLocation {
  rule_id: string;
  file: string;
  line?: number;
  reason: string;
  /** Where the suppression is written (`file:line`). */
  by: string;
}

export interface SuppressionResult {
  findings: Finding[];
  /** Each location taken out, with the suppression that took it. */
  applied: SuppressedLocation[];
  /** Suppressions that matched nothing (stale: the code moved or the finding went away). */
  unused: SuppressionFact[];
  /** Suppressions that cannot apply (no reason, unknown rule, …). */
  invalid: InvalidSuppressionFact[];
}

/** Take suppressed locations out of the findings; a finding left with none is dropped. */
export function applySuppressions(findings: Finding[], suppressions: SuppressionFact[], invalidIn: InvalidSuppressionFact[], knownRules: ReadonlySet<string>): SuppressionResult {
  const invalid = [...invalidIn];
  const valid: SuppressionFact[] = [];
  for (const s of suppressions) {
    const unknown = s.rules.filter((r) => r !== '*' && !knownRules.has(r));
    if (unknown.length > 0) invalid.push({ loc: s.loc, text: s.rules.join(','), problem: `No rule ${unknown.join(', ')}; see the rule catalog for rule IDs.` });
    else valid.push(s);
  }
  const matchers = valid.map((s) => ({ s, path: s.scope.kind === 'path' ? ignore().add(s.scope.pattern) : null }));
  const used = new Set<SuppressionFact>();
  const applied: SuppressedLocation[] = [];
  const out: Finding[] = [];
  for (const f of findings) {
    const rule = String(f.metadata?.['rule_id'] ?? '');
    const kept = f.locations.filter((l) => {
      const hit = matchers.find(({ s, path }) => (s.rules.includes('*') || s.rules.includes(rule))
        && (s.scope.kind === 'line' ? s.scope.file === l.file && s.scope.line === l.start_line : path!.ignores(l.file)));
      if (!hit) return true;
      used.add(hit.s);
      applied.push({ rule_id: rule, file: l.file, ...(l.start_line ? { line: l.start_line } : {}), reason: hit.s.reason, by: `${hit.s.loc.file}:${hit.s.loc.line}` });
      return false;
    });
    if (kept.length === f.locations.length) { out.push(f); continue; }
    if (kept.length === 0 && f.locations.length > 0) continue;
    const removed = f.locations.length - kept.length;
    const occurrences = Number((f.metadata as { occurrences?: number } | undefined)?.occurrences);
    out.push({
      ...f,
      locations: kept,
      description: `${f.description}\n\n${plural(removed, 'location')} suppressed in the repository (recurrsive-ignore).`,
      ...(Number.isFinite(occurrences) ? { metadata: { ...f.metadata, occurrences: Math.max(kept.length, occurrences - removed) } } : {}),
    });
  }
  return { findings: out, applied, unused: valid.filter((s) => !used.has(s)), invalid };
}

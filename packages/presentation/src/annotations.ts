/**
 * What a change introduces, said beside its lines where the change is
 * reviewed: one remark for each place, in the form each pipeline takes them.
 * The forms are the vendors' own, read from their documentation on
 * 2027-01-01:
 *
 * - GitHub Actions (and Gitea's): a workflow command on standard output,
 *   https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands
 * - GitLab CI/CD: a Code Quality report,
 *   https://docs.gitlab.com/ci/testing/code_quality/
 * - Azure Pipelines: a logging command on standard output,
 *   https://learn.microsoft.com/en-us/azure/devops/pipelines/scripts/logging-commands
 *
 * What is said comes from the code under review, which anyone may have
 * written: nothing of it can end a command, or begin one.
 */

import { createHash } from 'node:crypto';
import type { Severity } from '#core';
import type { ChangeReport } from '#engine';

/** One place of something the change introduces. */
export interface Remark {
  /** What the gate makes of it; `note` where it says nothing. */
  level: 'fail' | 'warn' | 'note';
  severity: Severity;
  /** The rule's id, or a name for what no rule judges. */
  rule: string;
  title: string;
  says: string;
  /** From the root of the repository. */
  file: string;
  line?: number;
  endLine?: number;
  /** The same for the same problem wherever its lines move to. */
  id: string;
}

const idOf = (...parts: string[]): string => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 40);

/**
 * The remarks of a change, those that matter most first: a pipeline shows only
 * so many, so every finding has one before any has two, and what fails the
 * gate comes before what does not.
 *
 * @param under - Where the analyzed directory is in the repository (`apps/web/`), '' at its root.
 */
export function remarksOf(report: Pick<ChangeReport, 'introduced' | 'leadsNowhere'>, under = ''): Remark[] {
  const ranks: Record<Remark['level'], number> = { fail: 0, warn: 1, note: 2 };
  const remarks = report.introduced.flatMap((c) => {
    const places = c.detail?.locations.map((l) => ({ file: l.file, line: l.start_line, endLine: l.end_line })) ?? c.locations.slice(0, 1).map((l) => ({ ...l, endLine: undefined }));
    const inFile = new Map<string, number>();
    return places.map((place, nth) => {
      const before = inFile.get(place.file) ?? 0;
      inFile.set(place.file, before + 1);
      return {
        nth,
        level: c.gate ?? ('note' as const), severity: c.severity, rule: c.rule, title: c.title,
        says: [c.detail?.statement ?? `${c.title}.`, c.detail?.fix ? `How to fix it: ${c.detail.fix}` : ''].filter(Boolean).join('\n\n'),
        file: `${under}${place.file}`,
        ...(place.line != null ? { line: place.line } : {}), ...(place.line != null && place.endLine != null && place.endLine > place.line ? { endLine: place.endLine } : {}),
        id: idOf(c.id, place.file, String(before)),
      };
    });
  });
  const nowhere = report.leadsNowhere.map((i) => ({
    nth: 0, level: 'warn' as const, severity: 'high' as const, rule: 'import-leads-nowhere', title: 'An import that leads to no file',
    says: `It imports ${i.specifier}, which is not in the repository.`, file: `${under}${i.file}`, id: idOf('import-leads-nowhere', i.file, i.specifier),
  }));
  return [...remarks, ...nowhere]
    .map((remark, at) => ({ remark, at }))
    .sort((a, b) => ranks[a.remark.level] - ranks[b.remark.level] || a.remark.nth - b.remark.nth || a.at - b.at)
    .map(({ remark: { nth: _, ...remark } }) => remark);
}

/** What a command's text may not hold as it is: the sign of an escape, and the end of its line. */
const inData = (text: string): string => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const inProperty = (text: string): string => inData(text).replaceAll(':', '%3A').replaceAll(',', '%2C');

/** GitHub shows a remark as it is written, and cuts what is wider than its card. */
const CARD = 96;
/** A text in lines no wider than that, broken between words. */
const inLines = (text: string): string => text.split('\n').map((paragraph) => {
  const lines = [''];
  for (const word of paragraph.split(' ')) {
    const last = lines.at(-1)!;
    if (last !== '' && last.length + 1 + word.length > CARD) lines.push(word);
    else lines[lines.length - 1] = last === '' ? word : `${last} ${word}`;
  }
  return lines.join('\n');
}).join('\n');

/** A remark as GitHub Actions shows it in the files of a pull request. */
export function asWorkflowCommand({ level, title, says, file, line, endLine, rule }: Remark): string {
  const command = { fail: 'error', warn: 'warning', note: 'notice' }[level];
  const properties = { file, line, endLine, title: `${title} (${rule})` };
  const written = Object.entries(properties).filter(([, value]) => value !== undefined).map(([name, value]) => `${name}=${inProperty(String(value))}`).join(',');
  return `::${command} ${written}::${inData(inLines(says))}`;
}

/** A remark as Azure Pipelines lists it with the errors and warnings of a run. It knows those two: what the gate says nothing of is a warning. */
export function asLoggingCommand({ level, title, says, file, line, rule }: Remark): string {
  const escaped = (text: string): string => text.replaceAll('%', '%AZP25').replaceAll(';', '%3B').replaceAll('\r', '%0D').replaceAll('\n', '%0A').replaceAll(']', '%5D');
  const properties = { type: level === 'fail' ? 'error' : 'warning', sourcepath: file, linenumber: line, code: rule };
  const written = Object.entries(properties).filter(([, value]) => value !== undefined).map(([name, value]) => `${name}=${escaped(String(value))}`).join(';');
  return `##vso[task.logissue ${written}]${escaped(`${title}: ${says.split('\n\n')[0]!}`)}`;
}

/** GitLab's five severities, for ours. */
const IN_GITLAB: Readonly<Record<Severity, string>> = { critical: 'blocker', high: 'critical', medium: 'major', low: 'minor', info: 'info' };

/** The remarks as the Code Quality report GitLab shows with a merge request. */
export function asCodeQuality(remarks: readonly Remark[]): string {
  return `${JSON.stringify(remarks.map((r) => ({
    description: `${r.title}: ${r.says.split('\n\n')[0]!}`, check_name: r.rule, fingerprint: r.id, severity: IN_GITLAB[r.severity], location: { path: r.file, lines: { begin: r.line ?? 1 } },
  })), null, 2)}\n`;
}

/** A text that commands no pipeline that prints it: what it holds of their commands' beginnings is taken apart. */
export const commandsNothing = (text: string): string => text.replace(/^([^\S\r\n]*):(?=:[a-z])/gim, '$1: ').replace(/#(?=#(?:vso)?\[)/g, '# ');

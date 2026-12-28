/**
 * @module @recurrsive/presentation/change
 *
 * What a change does, in Markdown: for a pull request, a job's summary or an
 * agent. What it introduces is said where it is read, with its code and its
 * fix; what it fixed, suppressed or hid is a line each.
 *
 * @packageDocumentation
 */

import { appendAll, CHECK_YOURSELF, namesOf } from '@recurrsive/core';
import { changeLine, headDescription, leadsNowhereLine, movedText, notJudgedLine, toCheckYourself, type ChangeReport, type FindingChange } from '@recurrsive/engine';
import { caseBody } from './cases.js';

const GATE_MARK = { fail: '**fails the gate** · ', warn: 'warns · ' } as const;
const gateMark = (c: FindingChange): string => (c.gate ? GATE_MARK[c.gate] : '');

/** An introduced finding in full: what is wrong, the code there, and how to fix it. */
function inFull(c: FindingChange, detail: NonNullable<FindingChange['detail']>): string[] {
  const moved = movedText(c);
  const grew = moved ? ` (${moved}${detail.on_written_lines ? '; the places this change wrote or leads to are below' : ''})` : '';
  return [
    `#### ${c.title}${grew}`, '',
    `${gateMark(c)}${c.severity} · \`${c.rule}\`${detail.known_as.length > 0 ? ` · also called ${namesOf(detail.known_as)}` : ''}`, '',
    detail.statement, '',
    ...(detail.code_note ? [`_${detail.code_note}_`, ''] : []),
    ...caseBody(detail),
    ...(detail.fix ? [`**How to fix it.** ${detail.fix}`, ''] : []),
  ];
}

/** What a change does, in Markdown. */
export function changeMarkdown(report: ChangeReport): string {
  const lines = [
    '## What this change does',
    '',
    `${report.verdict === 'pass' ? '✅' : '❌'} ${report.summary}`,
    '',
    `Judged against ${report.base.ref} (${report.base.commit.slice(0, 10)}), at ${headDescription(report.head)}. ${report.rules}`,
    '',
  ];
  const section = (title: string, list: readonly FindingChange[], body: (list: readonly FindingChange[]) => string[]): void => {
    if (list.length > 0) appendAll(lines, [`### ${title} (${list.length})`, '', ...body(list), '']);
  };
  const oneLineEach = (list: readonly FindingChange[]): string[] => list.map((c) => `- ${gateMark(c)}${changeLine(c)}`);
  section('Introduced', report.introduced, (list) => [
    ...list.flatMap((c) => (c.detail ? inFull(c, c.detail) : [])),
    ...oneLineEach(list.filter((c) => !c.detail)),
  ]);
  section('Fixed', report.fixed, (list) => [...oneLineEach(list), ...toCheckYourself(list).flatMap((says) => ['', `**${CHECK_YOURSELF}.** ${says}`])]);
  section('Suppressed in the code (a decision, not a fix)', report.suppressed, oneLineEach);
  section('No longer judged (the rule cannot see them at the head; not counted as fixed)', report.noLongerAssessed, oneLineEach);
  section('Judged now (the rule could not see them at the base; not counted as introduced)', report.newlyAssessed, oneLineEach);
  const nowhere = leadsNowhereLine(report);
  if (nowhere) lines.push(`⚠️ ${nowhere}`, '');
  if (report.notJudged.rules.length > 0) lines.push(notJudgedLine(report));
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

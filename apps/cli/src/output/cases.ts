/**
 * What is wrong and where, with the code, as a terminal shows it: the same
 * for one opportunity in full and for the one to do next.
 */

import { evidenceLines, placeCount, placeShown, plural, pointsAt, type PlaceWithCode, counted } from '@recurrsive/core';
import { stepIsFor, type OpportunityCase, type OpportunityCases } from '@recurrsive/opportunities';
import { bold, cyan, dim, header, withCode, yellow } from './terminal.js';

/** Cases written with their code in a terminal, at most: the places of the others follow. */
const CASES_SHOWN = 5;

/** A place's code: its numbered lines, those the finding points at marked at their side. */
export function printCode(place: PlaceWithCode): void {
  if (!place.code) return;
  const { lines, gap } = place.code;
  for (const l of lines) {
    if (gap && l.n === gap.to + 1) console.log(dim(`            … lines ${gap.from}–${gap.to} not shown …`));
    console.log(`     ${pointsAt(place, l.n) ? yellow('▌') : ' '} ${dim(String(l.n).padStart(4))}  ${l.text}`);
  }
}

/** How a place is reached: each step, where it is and its line. */
function printWay({ way }: PlaceWithCode): void {
  if (!way || way.length === 0) return;
  console.log(dim('     How it is reached:'));
  for (const [i, step] of way.entries()) {
    console.log(`     ${dim(`${i + 1}.`)} ${step.says}  ${cyan(`${step.file}:${step.start_line}`)}`);
    if (step.text) console.log(`        ${dim(step.text.length > 160 ? `${step.text.slice(0, 160)}…` : step.text)}`);
  }
}

/** The place to read beside another, with its code. */
function printBeside({ beside }: PlaceWithCode): void {
  if (!beside) return;
  const { says, ...place } = beside;
  console.log(`     ${dim(`Beside it, ${says}:`)} ${cyan(placeShown(place).name)}`);
  printCode(place);
}

/** What stands under a case's statement: its first places with their code, and what else it rests on. */
export function printCaseBody(c: OpportunityCase): void {
  for (const place of c.locations.slice(0, 3)) {
    const { name, note } = placeShown(place);
    printWay(place);
    console.log(`     ${cyan(name)}${note ? dim(` (${note})`) : ''}`);
    printCode(place);
    printBeside(place);
  }
  if (c.locations.length > 3) console.log(dim(`     and ${plural(placeCount(c.locations.slice(3)), 'more place')}`));
  for (const e of c.evidence) for (const [n, line] of evidenceLines(e).entries()) console.log(`     ${n > 0 ? '  ' : ''}${line}`);
}

/** What to change first: each step with what it is for, and the command that does it on a line of its own, to be copied whole. */
export function printSteps({ steps, case_count: count }: Pick<OpportunityCases, 'steps' | 'case_count'>): void {
  if (steps.length === 0) return;
  console.log(`\n  ${bold('Start here:')}`);
  for (const [i, step] of steps.entries()) {
    console.log(`  ${dim(`${i + 1}.`)} ${withCode([step.says, stepIsFor(step, count)].filter(Boolean).join(' '))}${step.run?.dir ? ` Run it in ${cyan(step.run.dir)}.` : ''}`);
    if (step.run) console.log(`     ${cyan(step.run.command)}`);
  }
}

/** What is wrong, case by case: the statement, the place and its code, and the commits it counted when it was made from the history. */
export function printCases({ cases, case_count: count, code_note: note }: OpportunityCases): void {
  header(count > 1 ? `What Is Wrong, and Where (${count})` : 'What Is Wrong, and Where');
  if (note) console.log(dim(`  ${note}`));
  for (const [i, c] of cases.slice(0, CASES_SHOWN).entries()) {
    console.log(`${i > 0 ? '\n' : ''}  ${bold(`${i + 1}.`)} ${withCode(c.statement)}`);
    printCaseBody(c);
  }
  const others = cases.slice(CASES_SHOWN).flatMap((c) => c.locations);
  if (count <= CASES_SHOWN) return;
  console.log(`\n  ${bold(`${counted(count - Math.min(CASES_SHOWN, cases.length))} more:`)}`);
  for (const place of others.slice(0, 20)) console.log(`  ${dim('→')} ${placeShown(place).name}`);
  if (others.length > 20) console.log(dim(`  and ${plural(placeCount(others.slice(20)), 'more place')}; \`recurrsive opportunities --json\` lists them all`));
}

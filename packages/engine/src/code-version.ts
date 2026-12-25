/**
 * Which code made a kept result: a short hash of the modules that can change
 * it, and of no other, which the build works out from what each question's
 * answer is made of (`scripts/made-by.mjs`). A release that words a report
 * differently has not analyzed anything differently, and does not say so.
 */

import { readFileSync } from 'node:fs';

/** The questions a kept result raises after an upgrade. */
type Question = 'findings' | 'facts' | 'standing';

let read: Record<Question, string> | undefined;

/** The version of the code that answers a question, read the first time one is asked (importing the engine reads nothing). */
function madeBy(question: Question): string {
  read ??= JSON.parse(readFileSync(new URL('../dist/made-by.json', import.meta.url), 'utf8')) as Record<Question, string>;
  return read[question];
}

/** The code a file's facts come from: with the same value, the facts kept of an unchanged file are the ones it would be read as now. */
export const extractorVersion = (): string => madeBy('facts');

/**
 * The code an analysis's findings and opportunities come from. Two analyses
 * that carry the same value were made by the same code. A project whose
 * latest analysis carries another value than the code running now shows what
 * that version found: a rule corrected since still reports there. It says
 * which code, not which rules a project has turned off.
 */
export const engineVersion = (): string => madeBy('findings');

/** The code that says where a project stands with its results: the inbox and the gate. */
export const standingVersion = (): string => madeBy('standing');

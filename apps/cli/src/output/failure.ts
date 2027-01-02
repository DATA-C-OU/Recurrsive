/**
 * What a failure is to the person at the terminal.
 *
 * When the machine refuses something (a directory that may not be written, a
 * disk that is full), the person can put it right: it is said in a sentence
 * that names the place and what to do, without a trace. Anything else is a
 * defect of the product's and keeps its trace, which a report of it needs.
 */

import { PRODUCT } from '#core';
import { versionHere } from '../version.js';

export interface Failure {
  /** The sentence that says what happened. */
  message: string;
  /** What to do about it, or the trace of a defect: the lines under the sentence. */
  detail: string[];
  /** Whether it is a defect of the product's rather than a refusal of the machine. */
  defect: boolean;
}

const AS_ANOTHER_USER = [
  `${PRODUCT.name} keeps what it finds beside the code (the project's ${PRODUCT.folder} directory, and a report where --output says),`,
  'so it runs as a user who may write there. In a container that is the owner of the directory you mounted:',
  '  docker run --user "$(id -u):$(id -g)" …',
];
const FREE_SPACE = ['Free space there and run it again.'];

/** What the machine refuses, by the code it answers with: the words for it and what a person does about it. */
const REFUSALS: Record<string, { words: string; advice: string[] }> = {
  EACCES: { words: 'Permission denied', advice: AS_ANOTHER_USER },
  EPERM: { words: 'Operation not permitted', advice: AS_ANOTHER_USER },
  EROFS: { words: 'Read-only file system', advice: AS_ANOTHER_USER },
  ENOSPC: { words: 'No space left on the device', advice: FREE_SPACE },
  EDQUOT: { words: 'Disk quota exceeded', advice: FREE_SPACE },
};

const field = (value: unknown, name: string): string | undefined => {
  if (typeof value !== 'object' || value === null || !(name in value)) return undefined;
  const found: unknown = Reflect.get(value, name);
  return typeof found === 'string' ? found : undefined;
};

export function failureOf(err: unknown): Failure {
  const refusal = REFUSALS[field(err, 'code') ?? ''];
  if (refusal) {
    const path = field(err, 'path');
    return { message: path ? `${refusal.words}: ${path}` : `${refusal.words}.`, detail: refusal.advice, defect: false };
  }
  const message = err instanceof Error ? err.message : String(err);
  const trace = err instanceof Error && err.stack ? err.stack.split('\n') : [];
  return { message, detail: trace, defect: true };
}

/** Who to tell of a defect, and how: the command it was, and none of what was typed after it, which is the person's own. */
export function tellOf([, , command]: readonly string[]): string {
  const where = [PRODUCT.command, ...(command && /^[a-z-]+$/.test(command) && !command.startsWith('-') ? [command] : [])].join(' ');
  return `This should not happen. Tell us, without what is yours in the lines above: ${PRODUCT.tell('problem', { where, version: versionHere() })}`;
}

/**
 * The process that sees a temporary checkout removed when whoever made it
 * cannot: a Ctrl+C, a kill and a lack of memory end a process without a word
 * to it, and a signal waits for as long as the analysis holds the thread.
 *
 * Started beside the checkout with its directory (`at-commit.ts`), it does
 * nothing until the other process is gone or lets go of it. It then removes
 * what is left: the files, and the entry git keeps of them in the person's
 * repository, which the checkout's own `.git` names.
 */

import { readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const [, , holder, tree] = process.argv;

/** Where git keeps that the checkout is there: a directory of `.git/worktrees`, and nothing else. */
function registration(checkout: string): string | undefined {
  try {
    const at = /^gitdir: (.+)$/m.exec(readFileSync(join(checkout, '.git'), 'utf8'))?.[1];
    return at !== undefined && basename(dirname(at)) === 'worktrees' ? at : undefined;
  } catch {
    return undefined; // removed already, as it should be, or never finished
  }
}

process.on('disconnect', () => {
  if (!holder || !tree) return;
  const registered = registration(tree);
  // Tried again for a moment: a git the other process had started may still be writing there
  const gone = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 };
  rmSync(holder, gone);
  if (registered) rmSync(registered, gone);
});

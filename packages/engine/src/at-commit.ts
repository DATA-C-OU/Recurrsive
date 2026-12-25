/**
 * A commit of a repository as files, for as long as something reads them: a
 * git worktree in the temporary directory, so that line endings, large files
 * and what a partial clone has yet to fetch are git's to see to.
 */

import { fork } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, gitLine } from './git.js';

/** Have the checkout removed also when this process ends before it can: see `keeper.ts`. @returns What to call once it is removed. */
function keep(holder: string, tree: string): () => void {
  const keeper = fork(fileURLToPath(new URL('../dist/keeper.js', import.meta.url)), [holder, tree], { detached: true, stdio: 'ignore', execArgv: [] });
  // Neither holds this process: not the keeper, nor the channel by which it knows this process is there
  keeper.unref();
  keeper.channel?.unref();
  keeper.on('error', () => undefined); // no process can be started here: what is left when this one is killed stays
  return () => { if (keeper.connected) keeper.disconnect(); };
}

/** Run `use` on the directory `root` as it is at a commit of its repository. The checkout is gone afterwards, however `use` or this process ends. */
export async function atCommit<T>(root: string, commit: string, use: (dir: string) => Promise<T>): Promise<T> {
  const top = await gitLine(root, ['rev-parse', '--show-toplevel']);
  const prefix = await gitLine(root, ['rev-parse', '--show-prefix']);
  const holder = await mkdtemp(join(tmpdir(), 'recurrsive-base-'));
  const tree = join(holder, 'tree');
  const removed = keep(holder, tree);
  try {
    await git(top, ['worktree', 'add', '--detach', '--quiet', tree, commit]);
    return await use(join(tree, prefix));
  } finally {
    await git(top, ['worktree', 'remove', '--force', tree]).catch(() => undefined);
    await rm(holder, { recursive: true, force: true });
    await git(top, ['worktree', 'prune']).catch(() => undefined);
    removed();
  }
}

/**
 * One piece of heavy work at a time: an analysis uses a full CPU core and
 * memory in proportion to the repository, and so does whatever else reads a
 * whole project. What waits has the turn in the order it asked for it; and
 * what a person waits on, and is over in one reading (a fix being proven),
 * goes before the analyses that wait: it runs between two of them, and never
 * beside one.
 */

let held = false;
const between: Array<() => void> = [];
const line: Array<() => void> = [];

/** Whether something has the turn. */
export const turnIsTaken = (): boolean => held;

/** The turn passes on, with no moment in which nobody has it while somebody waits. */
function passOn(): void {
  const go = between.shift() ?? line.shift();
  if (go) go();
  else held = false;
}

function take(waiting: Array<() => void>): Promise<() => void> {
  return new Promise((resolve) => {
    const go = (): void => resolve(passOn);
    if (held) {
      waiting.push(go);
      return;
    }
    held = true;
    go();
  });
}

/** An analysis's turn: resolves once it has it, with what gives it up, to be called once. */
export const turnInLine = (): Promise<() => void> => take(line);

/** Work that takes what an analysis takes, and is none: run once nothing has the turn, before the analyses that wait. */
export async function betweenAnalyses<T>(work: () => Promise<T>): Promise<T> {
  const release = await take(between);
  try {
    return await work();
  } finally {
    release();
  }
}

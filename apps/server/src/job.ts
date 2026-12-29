/**
 * The side of a job that does the work (jobs.ts is the server's): a process
 * started for it, which hears its data, may ask the server for what it needs
 * from outside, and says its result or why it failed. When the server it
 * works for is gone, it ends: nobody waits for what it would say.
 */

import { PRODUCT } from '#core';

/** What a job's process is told first. */
export interface JobStart<Data> { type: 'start'; data: Data }

/** How it ends: with its result, or with why it failed. */
export type JobEnd<Result> = { type: 'done'; result: Result } | { type: 'failed'; message: string };

/** What a job speaks to the server through while it works. */
export interface JobPort<Message, Answer> {
  send: (message: Message) => void;
  /** Hears the server's answers from now on. */
  onAnswer: (listener: (answer: Answer) => void) => void;
}

/** Do the work this process was started for, once: `work` is given its data, and what it returns is the result. */
export function doJob<Data, Result, Message = never, Answer = never>(work: (data: Data, port: JobPort<Message, Answer>) => Promise<Result>): void {
  if (!process.connected) throw new Error(`This module is a job of the ${PRODUCT.name} server, which starts it (jobs.ts).`);
  const say = (message: Message | JobEnd<Result>, then?: () => void): void => { process.send?.(message, undefined, undefined, then); };
  const listeners: Array<(answer: Answer) => void> = [];
  process.once('disconnect', () => process.exit(1));
  process.once('message', ({ data }: JobStart<Data>) => {
    process.on('message', (answer: Answer) => { for (const listener of listeners) listener(answer); });
    // The result is on its way before the process ends
    const end = (message: JobEnd<Result>): void => say(message, () => process.exit(0));
    work(data, { send: (message) => say(message), onAnswer: (listener) => { listeners.push(listener); } }).then(
      (result) => end({ type: 'done', result }),
      (err: unknown) => end({ type: 'failed', message: err instanceof Error ? err.message : String(err) }),
    );
  });
}

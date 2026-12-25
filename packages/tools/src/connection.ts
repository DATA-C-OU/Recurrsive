/**
 * How the tools reach a Recurrsive server, and as whom. The program beside an
 * agent reaches one over the network as its person's computer does, and says
 * so when it starts; the server itself reaches its own routes as whoever each
 * piece of work is for, and has no other way: work that is given none there
 * is refused, never done as the machine the server runs on. The tools are the
 * same: they ask whatever connection the work they are part of runs through.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import type { Connection } from '@recurrsive/client';

export type { AuthSource, Connection, ServerAnswer, ServerRequest } from '@recurrsive/client';

const current = new AsyncLocalStorage<Connection>();

let usual = (): Connection => {
  throw new Error('This work was given no connection to a server.');
};

/** Says what work runs through that is given nothing else: for a program that asks for one person alone. Read each time, as it is by then. */
export const askThrough = (connect: () => Connection): void => { usual = connect; };

/** The connection the work under way runs through. */
export const connection = (): Connection => current.getStore() ?? usual();

/** Runs some work whose requests go through a connection. */
export const through = <T>(its: Connection, work: () => Promise<T>): Promise<T> => current.run(its, work);

/** Runs some work about another project than the connection's own; about its own when none is named. */
export const about = <T>(project: string | undefined, work: () => Promise<T>): Promise<T> => (project === undefined ? work() : current.run({ ...connection(), project }, work));

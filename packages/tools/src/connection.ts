/**
 * How the tools reach a Recurrsive server, and as whom. An agent's process
 * reaches one over the network as this computer does (`@recurrsive/client`:
 * the key in its environment, or what `recurrsive login` kept); the server
 * itself reaches its own routes as the person who asks. The tools are the
 * same: they ask whatever connection the work they are part of runs through.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { connectionFrom, type Connection } from '@recurrsive/client';

export type { AuthSource, Connection, ServerAnswer, ServerRequest } from '@recurrsive/client';

const current = new AsyncLocalStorage<Connection>();

/** The connection the work under way runs through: the one it was given, or this computer's, read each time as it is by then. */
export const connection = (): Connection => current.getStore() ?? connectionFrom({ program: 'recurrsive-mcp' });

/** Runs some work whose requests go through a connection. */
export const through = <T>(its: Connection, work: () => Promise<T>): Promise<T> => current.run(its, work);

/** Runs some work about another project than the connection's own; about its own when none is named. */
export const about = <T>(project: string | undefined, work: () => Promise<T>): Promise<T> => (project === undefined ? work() : current.run({ ...connection(), project }, work));

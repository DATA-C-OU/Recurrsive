/**
 * The entry module of a graph's thread: opens the graphs it is asked to and
 * does what is asked of each, one thing at a time, in the order asked. The
 * other side is `providers/threaded.ts`, which also says what passes
 * between the two.
 */

import { parentPort } from 'node:worker_threads';
import { GraphError } from '@recurrsive/core';
import { createSqliteClient, type SqliteGraphClient } from './providers/sqlite.js';
import type { Answer, Ask, Failure } from './providers/threaded.js';

const graphs = new Map<number, SqliteGraphClient>();
/** The files being written, a piece each time one is asked for. */
const files = new Map<number, AsyncGenerator<string, void, undefined>>();

const graphOf = (graph: number): SqliteGraphClient => {
  const open = graphs.get(graph);
  if (!open) throw new GraphError('The graph is closed', 'NOT_INITIALIZED');
  return open;
};

/** The next piece of a file, or null at its end. */
async function pieceOf(file: number): Promise<string | null> {
  const next = await files.get(file)?.next();
  if (next && !next.done) return next.value;
  files.delete(file);
  return null;
}

async function answerTo(ask: Ask): Promise<unknown> {
  switch (ask.what) {
    case 'open':
      graphs.set(ask.graph, await createSqliteClient(ask.config, ask.autoMigrate));
      return undefined;
    case 'do': {
      const graph = graphOf(ask.graph);
      return Reflect.apply(graph[ask.method], graph, ask.args);
    }
    case 'close': {
      const graph = graphs.get(ask.graph);
      graphs.delete(ask.graph);
      return graph?.dispose();
    }
    case 'export':
      files.set(ask.file, graphOf(ask.graph).export(ask.project, ask.format));
      return pieceOf(ask.file);
    case 'piece':
      return pieceOf(ask.file);
    case 'drop': {
      const file = files.get(ask.file);
      files.delete(ask.file);
      return file?.return();
    }
  }
}

/** An error as it crosses to the other thread: what makes a GraphError again there. */
function failureOf(err: unknown): Failure {
  const cause = err instanceof Error && err.cause !== undefined ? { cause: err.cause instanceof Error ? err.cause.message : String(err.cause) } : {};
  return { message: err instanceof Error ? err.message : String(err), code: err instanceof GraphError ? err.code : 'QUERY_FAILED', ...cause };
}

parentPort?.on('message', (ask: Ask) => {
  const answer = (said: Answer): void => parentPort?.postMessage(said);
  answerTo(ask).then((value) => answer({ id: ask.id, value })).catch((err: unknown) => answer({ id: ask.id, failed: failureOf(err) }));
});

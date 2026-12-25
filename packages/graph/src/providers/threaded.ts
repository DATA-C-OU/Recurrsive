/**
 * @module providers/threaded
 *
 * A graph read and written on a thread of its own. The SQLite driver works
 * on the thread that calls it: a search through the names of a large graph,
 * or its first reading from a cold disk, takes seconds, and a server that
 * answers everyone on one thread answers nobody meanwhile. Here each call is
 * asked of the graph's thread and awaited, and the caller goes on.
 *
 * Graphs share a few threads, each opened on the one with the fewest; a
 * thread starts when a graph needs it and ends with its last one. A thread
 * that stops (out of memory) takes only the calls it was answering with it:
 * the next one opens the graph again on another.
 *
 * @packageDocumentation
 */

import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { GraphError, type Entity, type EntityType, type Relationship } from '@recurrsive/core';
import type { SystemMap } from '../parts.js';
import type { GraphExportFormat } from '../snapshot.js';
import type { SqliteConfig } from './sqlite.js';
import type {
  ConnectionGroup, ConnectionOptions, ExtendedGraphClient, GraphListOptions, GraphStats, ListedEntity, Named, Neighborhood, NeighborOptions, Reach, ReachOptions,
} from './types.js';

// ---------------------------------------------------------------------------
// What passes between the two threads
// ---------------------------------------------------------------------------

/** A client's methods that are asked once and answered once. */
type Method = Exclude<keyof ExtendedGraphClient, 'export' | 'dispose'>;

/** What a graph's thread can be asked. */
type Request =
  | { what: 'open'; graph: number; config: SqliteConfig; autoMigrate: boolean }
  | { what: 'do'; graph: number; method: Method; args: readonly unknown[] }
  | { what: 'close'; graph: number }
  | { what: 'export'; graph: number; file: number; project: string; format: GraphExportFormat }
  | { what: 'piece' | 'drop'; file: number };

/** One request, with the number its answer comes back under. */
export type Ask = Request & { id: number };

/** An error, as it crosses. */
export interface Failure {
  message: string;
  code: string;
  cause?: string;
}

export type Answer = { id: number; value: unknown } | { id: number; failed: Failure };

// ---------------------------------------------------------------------------
// The threads
// ---------------------------------------------------------------------------

/** The thread's entry module as it is built; from the sources (this package's own tests), the build's. */
const ENTRY = new URL(import.meta.url.endsWith('.ts') ? '../../dist/graph-thread.js' : '../graph-thread.js', import.meta.url);

/** The most threads graphs are read on: enough that one slow reading leaves the others going, few enough to cost little. */
const MOST_THREADS = Math.min(4, availableParallelism());

/** A number no other graph, file or request of this process has. */
let last = 0;
const number = (): number => ++last;

/** One thread, and the requests it has not answered yet. */
class GraphThread {
  private readonly worker = new Worker(ENTRY);
  private readonly waiting = new Map<number, { resolve: (value: unknown) => void; reject: (reason: Error) => void }>();
  /** The graphs open on it and the files being written from it: with none, it ends. */
  held = 0;
  /** Why it answers no more, once it does not. */
  stopped: Error | null = null;

  constructor() {
    this.worker.on('message', (answer: Answer) => {
      const asked = this.waiting.get(answer.id);
      this.waiting.delete(answer.id);
      // A program that waits for nothing here may end: the thread keeps it only while it answers
      if (this.waiting.size === 0) this.worker.unref();
      if ('failed' in answer) asked?.reject(new GraphError(answer.failed.message, answer.failed.code, answer.failed.cause));
      else asked?.resolve(answer.value);
    });
    this.worker.on('error', (err) => this.stop(err));
    this.worker.on('exit', () => this.stop(new Error('its thread ended')));
    this.worker.unref();
  }

  ask(request: Request): Promise<unknown> {
    if (this.stopped) return Promise.reject(this.stopped);
    return new Promise((resolve, reject) => {
      const id = number();
      this.worker.postMessage({ ...request, id }); // throws, and so rejects, when something in it cannot cross
      this.waiting.set(id, { resolve, reject });
      this.worker.ref();
    });
  }

  /** One graph or file less on it; the last one ends it. */
  async release(): Promise<void> {
    this.held--;
    if (this.held > 0 || this.stopped) return;
    this.stop(new Error('it is closed'));
    await this.worker.terminate();
  }

  private stop(cause: Error): void {
    if (this.stopped) return;
    this.stopped = new GraphError(`The graph stopped answering: ${cause.message}`, 'THREAD_STOPPED', cause);
    threads.delete(this);
    for (const { reject } of this.waiting.values()) reject(this.stopped);
    this.waiting.clear();
  }
}

const threads = new Set<GraphThread>();

/** The thread a graph is opened on: a new one while there may be more, else the one with the fewest. */
function threadForOne(): GraphThread {
  const [fewest] = [...threads].sort((a, b) => a.held - b.held);
  const thread = fewest && threads.size >= MOST_THREADS ? fewest : new GraphThread();
  threads.add(thread);
  thread.held++;
  return thread;
}

// ---------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------

/** A graph on a thread of its own: the same client, whoever holds it. */
class ThreadedGraphClient implements ExtendedGraphClient {
  private readonly graph = number();
  /** The thread it is open on, or being opened on, and when it is open; none before the first call. */
  private thread: GraphThread | null = null;
  private opened: Promise<GraphThread> | null = null;
  private closed = false;

  constructor(private readonly config: SqliteConfig, private readonly autoMigrate: boolean) {}

  /** The graph open on a thread: the one it was on, unless that one stopped. */
  open(): Promise<GraphThread> {
    if (this.closed) return Promise.reject(new GraphError('The graph is closed', 'NOT_INITIALIZED'));
    if (this.thread?.stopped) {
      // What a graph in memory held went with its thread: an empty one in its place would be read as "nothing found"
      if (this.config.path === ':memory:') return Promise.reject(this.thread.stopped);
      this.opened = null;
    }
    return this.opened ??= this.openAnew();
  }

  private async openAnew(): Promise<GraphThread> {
    const thread = this.thread = threadForOne();
    try {
      await thread.ask({ what: 'open', graph: this.graph, config: this.config, autoMigrate: this.autoMigrate });
      return thread;
    } catch (err) {
      if (this.thread === thread) this.opened = null; // else it was already opened again on another
      await thread.release();
      throw err;
    }
  }

  private async do<M extends Method>(method: M, ...args: Parameters<ExtendedGraphClient[M]>): Promise<Awaited<ReturnType<ExtendedGraphClient[M]>>> {
    const thread = await this.open();
    return await thread.ask({ what: 'do', graph: this.graph, method, args }) as Awaited<ReturnType<ExtendedGraphClient[M]>>;
  }

  getEntity(id: string): Promise<Entity | null> { return this.do('getEntity', id); }
  getEntities(type?: EntityType): Promise<Entity[]> { return this.do('getEntities', type); }
  getRelationships(entityId: string, direction?: 'in' | 'out' | 'both'): Promise<Relationship[]> { return this.do('getRelationships', entityId, direction); }
  query(sql: string, params?: readonly unknown[] | Record<string, unknown>): Promise<unknown[]> { return this.do('query', sql, params); }
  getNeighbors(entityId: string, depth?: number, options?: NeighborOptions): Promise<Neighborhood> { return this.do('getNeighbors', entityId, depth, options); }
  named(word: string): Promise<Named> { return this.do('named', word); }
  connections(entityId: string, options?: ConnectionOptions): Promise<ConnectionGroup[]> { return this.do('connections', entityId, options); }
  map(within?: string | null): Promise<SystemMap> { return this.do('map', within); }
  reach(entityId: string, options?: ReachOptions): Promise<Reach> { return this.do('reach', entityId, options); }
  upsertMany(entities: readonly Entity[], relationships: readonly Relationship[]): Promise<{ entities: number; relationships: number }> { return this.do('upsertMany', entities, relationships); }
  getStats(): Promise<GraphStats> { return this.do('getStats'); }
  syncSnapshot(source: string, entities: Entity[], relationships: Relationship[]): Promise<{ upserted: number; removed: number }> { return this.do('syncSnapshot', source, entities, relationships); }
  searchEntities(query: string, options?: { type?: string; limit?: number }): Promise<Entity[]> { return this.do('searchEntities', query, options); }
  listEntities(options?: GraphListOptions): Promise<{ data: ListedEntity[]; total: number }> { return this.do('listEntities', options); }

  async *export(project: string, format: GraphExportFormat): AsyncGenerator<string, void, undefined> {
    const thread = await this.open();
    const file = number();
    thread.held++; // a file being taken outlives the client that began it: the thread stays for it
    try {
      let piece = await thread.ask({ what: 'export', graph: this.graph, file, project, format });
      while (typeof piece === 'string') {
        yield piece;
        piece = await thread.ask({ what: 'piece', file });
      }
    } finally {
      if (!thread.stopped) await thread.ask({ what: 'drop', file });
      await thread.release();
    }
  }

  async dispose(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const thread = await this.opened?.catch(() => null);
    if (!thread || thread.stopped) return;
    await thread.ask({ what: 'close', graph: this.graph });
    await thread.release();
  }
}

/**
 * Open a graph on a thread of its own.
 *
 * @throws {GraphError} If opening or migration fails.
 */
export async function createThreadedClient(config: SqliteConfig, autoMigrate: boolean = true): Promise<ExtendedGraphClient> {
  const client = new ThreadedGraphClient(config, autoMigrate);
  await client.open();
  return client;
}

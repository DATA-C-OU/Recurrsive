/**
 * @module @recurrsive/server/backup
 *
 * A copy of what the server keeps on disk, taken while it runs.
 *
 * SQLite's online backup (the API `better-sqlite3` exposes) copies a database
 * into a new file as one consistent snapshot, whatever is written meanwhile:
 * the standard way, where copying a WAL-mode `.db` file by hand can miss
 * recent writes. One backup is a directory named for its moment, holding the
 * store and every project's knowledge graph, each checked after it is
 * written (`PRAGMA integrity_check`). With PostgreSQL the store is the
 * database's to dump (`pg_dump` is online already); the graphs are still
 * copied here.
 *
 * Defaults that are right without configuration: backups go next to the data
 * (`backups/` beside the store; `BACKUP_DIR` puts them on another volume),
 * one is taken every 24 hours (`BACKUP_EVERY_HOURS`, 0 for never) and the
 * newest 7 are kept (`BACKUP_KEEP`). A backup on the same volume survives a
 * bad write or a mistake, not the loss of the volume: copy the directory off
 * the machine, or point `BACKUP_DIR` at storage that is.
 *
 * @packageDocumentation
 */

import { access, mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createLogger, inTextOrder } from '@recurrsive/core';
import { store } from './store.js';

const logger = createLogger({ context: { component: 'server:backup' } });

/** A backup's directory name: its moment in UTC, sortable (`20261208T214500Z`). */
const NAME = /^\d{8}T\d{6}Z$/;

export const DEFAULT_BACKUP_KEEP = 7;
export const DEFAULT_BACKUP_EVERY_HOURS = 24;

/** One file of a backup. */
export interface BackupFile {
  file: string;
  bytes: number;
}

/** A backup that was taken, or one found on disk. */
export interface Backup {
  name: string;
  taken_at: string;
  /** What holds the server's state: a SQLite file copied here, or PostgreSQL (not copied here). */
  store: 'sqlite' | 'postgres';
  files: BackupFile[];
  bytes: number;
}

/** A backup just taken, with what was removed to keep the newest ones and what it leaves out. */
export interface BackupResult extends Backup {
  directory: string;
  removed: string[];
  note?: string;
}

/** Thrown when a backup is asked for while one is being taken. */
export class BackupInProgressError extends Error {
  constructor() {
    super('A backup is being taken. Wait for it to finish.');
  }
}

function storeFile(): string {
  return process.env['DATABASE_PATH'] ?? './data/recurrsive.db';
}

/** Where backups are kept. */
export function backupRoot(): string {
  return path.resolve(process.env['BACKUP_DIR'] ?? path.join(path.dirname(storeFile()), 'backups'));
}

/** Where the projects' knowledge graphs are kept (beside the graph database, as `projectGraphPath` places them). */
function graphsDirectory(): string {
  const base = process.env['GRAPH_DB_PATH'] ?? path.join(path.dirname(storeFile()), 'graph.db');
  return path.join(path.dirname(base), 'graphs');
}

function numberFrom(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

/** How many backups are kept (the newest). */
export const backupsKept = (): number => Math.max(1, numberFrom('BACKUP_KEEP', DEFAULT_BACKUP_KEEP));
/** Hours between the backups the server takes by itself; 0 for never. */
export const backupEveryHours = (): number => numberFrom('BACKUP_EVERY_HOURS', DEFAULT_BACKUP_EVERY_HOURS);

const nameOf = (moment: Date): string => moment.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const momentOf = (name: string): string => `${name.slice(0, 4)}-${name.slice(4, 6)}-${name.slice(6, 11)}:${name.slice(11, 13)}:${name.slice(13, 15)}Z`;

/**
 * A copied database must be one, in one file: its journal is folded in (a
 * copy of a WAL-mode database would otherwise sit beside `-wal` and `-shm`
 * files a restore could forget), then SQLite's own check is run on it.
 */
function assertSound(file: string): void {
  const db = new Database(file);
  try {
    db.pragma('journal_mode = DELETE');
    const result = db.pragma('integrity_check', { simple: true });
    if (result !== 'ok') throw new Error(`The copy ${path.basename(file)} failed SQLite's integrity check.`);
  } finally {
    db.close();
  }
}

/** Copy one SQLite file that another connection may be writing, as a consistent snapshot. */
async function copyDatabase(source: string, destination: string): Promise<void> {
  const db = new Database(source, { readonly: true, fileMustExist: true });
  try {
    await db.backup(destination);
  } finally {
    db.close();
  }
}

/** Whether a path exists, without blocking the event loop. */
async function exists(p: string): Promise<boolean> {
  return access(p).then(() => true, () => false);
}

/** Every file under a directory with its size, in name order. */
async function filesOf(directory: string, relative = ''): Promise<BackupFile[]> {
  const entries = (await readdir(path.join(directory, relative), { withFileTypes: true })).sort((a, b) => inTextOrder(a.name, b.name));
  const each = await Promise.all(entries.map(async (entry): Promise<BackupFile[]> => {
    const rel = path.posix.join(relative, entry.name);
    return entry.isDirectory() ? filesOf(directory, rel) : [{ file: rel, bytes: (await stat(path.join(directory, rel))).size }];
  }));
  return each.flat();
}

/** The backups on disk, newest first. */
export async function listBackups(): Promise<Backup[]> {
  const root = backupRoot();
  if (!(await exists(root))) return [];
  const names = (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory() && NAME.test(e.name)).map((e) => e.name).sort().reverse();
  return Promise.all(names.map(async (name): Promise<Backup> => {
    const files = await filesOf(path.join(root, name));
    return {
      name, taken_at: momentOf(name), store: files.some((f) => f.file === 'recurrsive.db') ? 'sqlite' : 'postgres',
      files, bytes: files.reduce((sum, f) => sum + f.bytes, 0),
    };
  }));
}

let running = false;

/**
 * Take a backup now: the store and every project's graph, each a consistent
 * snapshot checked after it is written; then keep the newest ones only. A
 * backup that fails leaves nothing behind.
 */
export async function takeBackup(now: Date = new Date()): Promise<BackupResult> {
  if (running) throw new BackupInProgressError();
  running = true;
  const root = backupRoot();
  const name = nameOf(now);
  const directory = path.join(root, name);
  try {
    if (await exists(directory)) throw new BackupInProgressError(); // two in one second: the first one stands
    await mkdir(path.join(directory, 'graphs'), { recursive: true });
    const copied = await store.backupTo(path.join(directory, 'recurrsive.db'));
    if (copied) assertSound(path.join(directory, 'recurrsive.db'));

    const graphs = graphsDirectory();
    if (await exists(graphs)) {
      // One graph after another on purpose: each copy reads a whole database
      for (const entry of await readdir(graphs)) {
        if (!entry.endsWith('.db')) continue;
        await copyDatabase(path.join(graphs, entry), path.join(directory, 'graphs', entry));
        assertSound(path.join(directory, 'graphs', entry));
      }
    }

    const all = await listBackups();
    const removed = all.slice(backupsKept()).map((b) => b.name);
    await Promise.all(removed.map((old) => rm(path.join(root, old), { recursive: true, force: true })));
    const files = await filesOf(directory);
    const bytes = files.reduce((sum, f) => sum + f.bytes, 0);
    logger.info(`Backup ${name}: ${files.length} files, ${bytes} bytes${removed.length ? `; removed ${removed.join(', ')}` : ''}`);
    return {
      name, taken_at: momentOf(name), directory, store: copied ? 'sqlite' : 'postgres', files, bytes, removed,
      ...(copied ? {} : { note: 'The store is PostgreSQL: back it up with pg_dump. This backup holds the knowledge graphs.' }),
    };
  } catch (err) {
    if (!(err instanceof BackupInProgressError)) await rm(directory, { recursive: true, force: true });
    throw err;
  } finally {
    running = false;
  }
}

/** How long after it starts the server first looks whether a backup is due, and how often after that. */
const FIRST_LOOK_MS = 60_000;
const LOOK_EVERY_MS = 10 * 60_000;

/**
 * Take a backup when one is due: none is kept, or the newest is older than
 * `BACKUP_EVERY_HOURS`. Returns it, or undefined when none was due or the
 * server takes none by itself. What is due follows what is kept, not how long
 * the process has run: a restart, which every deploy is, postpones nothing,
 * and one an admin took counts like any other.
 */
export async function takeBackupIfDue(now: Date = new Date()): Promise<BackupResult | undefined> {
  const hours = backupEveryHours();
  if (hours === 0) return undefined;
  const [newest] = await listBackups();
  if (newest && now.getTime() - Date.parse(newest.taken_at) < hours * 3_600_000) return undefined;
  return takeBackup(now);
}

/**
 * While the server runs, take a backup whenever one is due: it looks shortly
 * after it starts and every ten minutes after. Returns how to stop. A failure
 * is logged and tried again at the next look.
 */
export function scheduleBackups(): () => void {
  if (backupEveryHours() === 0) return () => undefined;
  const look = (): void => {
    takeBackupIfDue().catch((err: unknown) => {
      // one already being taken (an admin's) is the backup that was due
      if (!(err instanceof BackupInProgressError)) logger.error(`Scheduled backup failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  };
  const first = setTimeout(look, FIRST_LOOK_MS);
  const timer = setInterval(look, LOOK_EVERY_MS);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

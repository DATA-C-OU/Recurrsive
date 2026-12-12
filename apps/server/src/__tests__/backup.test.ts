/**
 * A backup taken while the server runs, on the real server and real SQLite
 * files: the store and every project's graph are copied as consistent
 * snapshots that open and hold what was written, only an admin takes or
 * lists them, the newest ones are kept, and a backup never leaves the disk.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { store } from '../store.js';
import { listBackups, takeBackup, takeBackupIfDue } from '../backup.js';
import { signIn } from './helpers/sign-in.js';

let app: FastifyInstance;
const savedEnv = { ...process.env };
const dir = mkdtempSync(join(tmpdir(), 'recurrsive-backup-'));
const admin = { authorization: `Bearer ${(await signIn('admin', 'b-admin')).token}` };
const viewer = { authorization: `Bearer ${(await signIn('viewer', 'b-viewer')).token}` };

beforeAll(async () => {
  delete process.env['DATABASE_URL'];
  process.env['BACKUP_DIR'] = join(dir, 'backups');
  process.env['GRAPH_DB_PATH'] = join(dir, 'graph.db');
  process.env['BACKUP_KEEP'] = '2';
  // A project's graph as the server keeps it: a SQLite file in WAL mode, still open for writing
  mkdirSync(join(dir, 'graphs'));
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  process.env = savedEnv;
});

describe('a backup', () => {
  it('copies the store and the graphs as they are, while both stay open, and the copies open and hold what was written', async () => {
    await store.set('backup_probe', 'one', { said: 'kept' });
    const graph = new Database(join(dir, 'graphs', 'abc123.db'));
    graph.pragma('journal_mode = WAL');
    graph.exec("create table entities (id text primary key); insert into entities values ('e1'), ('e2')");

    const res = await app.inject({ method: 'POST', url: '/api/v1/backups', headers: admin });
    expect(res.statusCode, res.body).toBe(201);
    const backup = res.json().data as { name: string; directory: string; store: string; files: Array<{ file: string; bytes: number }>; bytes: number; removed: string[] };
    expect(backup.name).toMatch(/^\d{8}T\d{6}Z$/);
    expect(backup.store).toBe('sqlite');
    expect(backup.files.map((f) => f.file)).toEqual(['graphs/abc123.db', 'recurrsive.db']);
    expect(backup.files.every((f) => f.bytes > 0)).toBe(true);

    // What was written after the backup is not in it; what was written before is
    await store.set('backup_probe', 'two', { said: 'later' });
    graph.exec("insert into entities values ('e3')");
    graph.close();
    const copy = new Database(join(backup.directory, 'recurrsive.db'), { readonly: true });
    const rows = copy.prepare("select id from kv_store where table_name = 'backup_probe' order by id").all() as Array<{ id: string }>;
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    copy.close();
    expect(rows.map((r) => r.id)).toEqual(['one']);
    const graphCopy = new Database(join(backup.directory, 'graphs', 'abc123.db'), { readonly: true });
    expect((graphCopy.prepare('select count(*) as n from entities').get() as { n: number }).n).toBe(2);
    graphCopy.close();
  });

  it('is an admin\'s to take and to list', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/v1/backups', headers: viewer })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/v1/backups', headers: viewer })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/v1/backups' })).statusCode).toBe(401);
    const listed = (await app.inject({ method: 'GET', url: '/api/v1/backups', headers: admin })).json() as { data: Array<{ name: string; bytes: number }>; keep: number; every_hours: number; directory: string };
    expect(listed.data).toHaveLength(1);
    expect(listed).toMatchObject({ keep: 2, every_hours: 24, directory: join(dir, 'backups') });
  });

  it('keeps the newest ones and removes the rest', async () => {
    const first = (await app.inject({ method: 'GET', url: '/api/v1/backups', headers: admin })).json().data[0].name as string;
    const second = await takeBackup(new Date('2030-01-01T00:00:00Z'));
    expect(second.removed).toEqual([]);
    const third = await takeBackup(new Date('2030-01-02T00:00:00Z'));
    expect(third.removed).toEqual([first]);
    expect(readdirSync(join(dir, 'backups')).sort()).toEqual(['20300101T000000Z', '20300102T000000Z']);
    const listed = (await app.inject({ method: 'GET', url: '/api/v1/backups', headers: admin })).json().data as Array<{ name: string; taken_at: string }>;
    expect(listed.map((b) => b.taken_at)).toEqual(['2030-01-02T00:00:00Z', '2030-01-01T00:00:00Z']);
  });

  it('that cannot be written leaves nothing behind', async () => {
    const graphs = join(dir, 'graphs');
    const broken = join(graphs, 'broken.db');
    mkdirSync(broken); // a directory where a database is expected: the copy fails
    await expect(takeBackup(new Date('2030-01-03T00:00:00Z'))).rejects.toThrow();
    expect(existsSync(join(dir, 'backups', '20300103T000000Z'))).toBe(false);
    rmSync(broken, { recursive: true });
    expect((await takeBackup(new Date('2030-01-04T00:00:00Z'))).name).toBe('20300104T000000Z');
  });

  it('is taken by the server when the newest is a day old, whenever the server was started', async () => {
    // What is due is read from what is kept: a process that restarted a minute ago owes the same backup as one a month old
    const newest = Date.parse((await listBackups())[0]!.taken_at);
    const day = 24 * 3_600_000;
    expect(await takeBackupIfDue(new Date(newest + day - 60_000))).toBeUndefined();
    const due = await takeBackupIfDue(new Date(newest + day));
    expect(due?.name).toBe('20300105T000000Z');
    // that one counts: nothing more is due until it is a day old
    expect(await takeBackupIfDue(new Date(newest + day + 3_600_000))).toBeUndefined();
    // one an admin takes counts too
    await takeBackup(new Date(newest + 2 * day - 3_600_000));
    expect(await takeBackupIfDue(new Date(newest + 2 * day))).toBeUndefined();
    // and a server told to take none by itself takes none, however old the newest
    process.env['BACKUP_EVERY_HOURS'] = '0';
    try {
      expect(await takeBackupIfDue(new Date(newest + 30 * day))).toBeUndefined();
    } finally {
      delete process.env['BACKUP_EVERY_HOURS'];
    }
  });
});

/**
 * "Errors silently swallowed": an empty `.catch(() => {})` counts, except a
 * best-effort cleanup while an error is already handled: inside a catch that
 * rethrows or uses its error, or inside finally (rolling back, unlocking).
 * Real extraction on a real file.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFacts } from '../index.js';

let dir = '';
let lines: number[] = [];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-swallowed-'));
  await mkdir(join(dir, 'src'), { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'swallowed' }));
  await writeFile(join(dir, 'src/db.ts'), [
    "declare const db: { query(sql: string): Promise<void> };",
    "declare function log(message: string, err: unknown): void;",
    "export async function rethrows() {",
    "  try { await db.query('begin'); } catch (err) {",
    "    await db.query('rollback').catch(() => {});",            // 5: cleanup, the error is rethrown
    "    throw err;",
    "  }",
    "}",
    "export async function unlocks() {",
    "  try { await db.query('work'); } finally {",
    "    await db.query('unlock').catch(() => {});",              // 11: cleanup in finally
    "  }",
    "}",
    "export async function records() {",
    "  try { await db.query('send'); } catch (err) {",
    "    log('send failed', err);",
    "    await db.query('record').catch(() => {});",              // 17: the error was logged
    "  }",
    "}",
    "export async function touches() {",
    "  await db.query('touch').catch(() => {});",                 // 21: nothing handles it
    "}",
    "export async function swallows() {",
    "  try { await db.query('work'); } catch {",
    "    await db.query('cleanup').catch(() => {});",             // 25: the original error is lost too
    "  }",
    "}",
    "export async function callbackThrows() {",
    "  try { await db.query('work'); } catch {",
    "    const later = () => { throw new Error('x'); };",
    "    await db.query('cleanup').catch(() => {});",             // 31: a callback's throw is not a rethrow
    "    return later;",
    "  }",
    "}",
  ].join('\n'));
  lines = (await extractFacts(dir)).errorHandling.filter((e) => e.kind === 'empty_catch').map((e) => e.loc.line).sort((a, b) => a - b);
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('empty error handlers', () => {
  it('counts the ones nothing else handles', () => {
    expect(lines).toEqual([21, 25, 31]);
  });
});

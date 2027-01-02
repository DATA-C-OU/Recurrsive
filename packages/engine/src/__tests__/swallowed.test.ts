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
const asked = new Map<string, number[]>();

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'swallowed-'));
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
  // A question that fails to say no, and what looks like one and loses a failure
  await writeFile(join(dir, 'src/asks.ts'), [
    "import { loadEnvFile } from 'node:process';",
    "declare function send(u: URL): Promise<void>;",
    "try { loadEnvFile(); } catch (_) {}",                       // 3: settings that need not be there
    "export async function asks(text: string) {",
    "  let url: URL | undefined;",
    "  try { url = new URL(text); } catch {}",                   // 6: whether it is an address
    "  try { await send(new URL(text)); } catch {}",             // 7: what was sent is lost
    "  try { url = new URL(text); await send(url); } catch {}",  // 8: and here
    "  let kept = {};",
    "  try { kept = JSON.parse(text); } catch {}",               // 10: what was kept is not what is there
    "  return [url, kept];",
    "}",
  ].join('\n'));
  await writeFile(join(dir, 'src/asks.py'), [
    'from uuid import UUID',
    'try:',
    '    import orjson',
    'except ImportError:',                                       // 4: a package that need not be there
    '    pass',
    'def asks(text, delay, db):',
    '    try:',
    '        delay = max(delay, float(text))',
    '    except ValueError:',                                    // 9: whether it is a number
    '        pass',
    '    try:',
    '        text = UUID(text)',
    '    except (ValueError, TypeError):',                       // 13: whether it is an id
    '        pass',
    '    try:',
    '        text = UUID(text)',
    '    except Exception:',                                     // 17: and whatever else went wrong
    '        pass',
    '    try:',
    '        db.save(int(text))',
    '    except ValueError:',                                    // 21: what was saved is lost
    '        pass',
    '    return text, delay',
  ].join('\n'));
  const found = (await extractFacts(dir)).errorHandling.filter((e) => e.kind === 'empty_catch');
  for (const e of found) asked.set(e.loc.file, [...(asked.get(e.loc.file) ?? []), e.loc.line].sort((a, b) => a - b));
  lines = found.filter((e) => e.loc.file === 'src/db.ts').map((e) => e.loc.line).sort((a, b) => a - b);
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('empty error handlers', () => {
  it('counts the ones nothing else handles', () => {
    expect(lines).toEqual([21, 25, 31]);
  });

  it('does not count a question that fails to say no, whose answer the code goes on with', () => {
    expect(asked.get('src/asks.ts')).toEqual([7, 8, 10]);
    expect(asked.get('src/asks.py')).toEqual([17, 21]);
  });
});

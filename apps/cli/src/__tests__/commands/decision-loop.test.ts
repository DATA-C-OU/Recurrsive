/**
 * The decision loop on the command line, end to end on real files: a
 * decision made with `opportunities` survives the next `analyze`, a
 * false-positive rejection lowers the rule's confidence there, and fixing the
 * code of an accepted opportunity validates it at the next run.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Opportunity } from '#core';
import { runCli as run } from '../helpers/run-cli.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
let root: string;
let dir: string;
const opportunities = async () => JSON.parse(await readFile(join(dir, PRODUCT.folder, 'opportunities.json'), 'utf-8')) as Opportunity[];
const byRule = async (rule: string) => (await opportunities()).find((o) => o.tags.includes(rule))!;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'loop-'));
  dir = join(root, 'sample-app');
  await cp(FIXTURE, dir, { recursive: true });
  expect((await run(dir, 'analyze', dir)).exitCode).toBe(0);
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('decisions across analyze runs', () => {
  it('a false-positive rejection is kept and lowers the rule\'s confidence; a fixed accepted one is validated', async () => {
    const all = await opportunities();
    const rejected = all.find((o) => !o.tags.includes('security.insecure-random-token'))!;
    const rejectedRule = rejected.tags[0]!;
    const fixed = await byRule('security.insecure-random-token');
    expect(fixed).toBeDefined();

    expect((await run(dir, 'opportunities', '--reject', rejected.id.slice(0, 8), '--false-positive', '--reason', 'fixture')).exitCode).toBe(0);
    expect((await run(dir, 'opportunities', '--accept', fixed.id.slice(0, 8))).exitCode).toBe(0);

    // fix the insecure token
    const server = join(dir, 'src', 'server.ts');
    const source = await readFile(server, 'utf-8');
    await writeFile(server, source.replace('Math.random().toString(36)', "crypto.randomUUID()"));

    const second = await run(dir, 'analyze', dir);
    expect(second.exitCode).toBe(0);
    expect(second.output).toMatch(/Since last run:.*1 validated/);

    const after = await opportunities();
    const keptRejection = after.find((o) => o.id === rejected.id)!;
    expect(keptRejection).toMatchObject({ status: 'rejected', false_positive: true, decision_reason: 'fixture' });
    expect(keptRejection.confidence).toBeLessThan(rejected.confidence);
    expect(after.find((o) => o.id === fixed.id)).toMatchObject({ status: 'validated', resolution: 'verified' });
    expect(after.filter((o) => o.tags[0] === rejectedRule).length).toBeGreaterThan(0);
  });

  it('a rule that changed since the last analysis is not a regression, and its silence is not a fix', async () => {
    // The state an earlier build of two rules would have left: the opportunity validated above fires again in the
    // code, and another one, accepted, is about to stop firing. Both were stored with what their rules detected then.
    const store = join(dir, PRODUCT.folder, 'opportunities.json');
    const stored = await opportunities();
    const validated = stored.find((o) => o.tags.includes('security.insecure-random-token'))!;
    const accepted = stored.find((o) => o.status === 'proposed' && o.tags.includes('security.dynamic-code-evaluation'))!;
    expect(validated.status).toBe('validated');
    expect(accepted.rule_basis).toEqual(expect.any(String));
    await writeFile(store, JSON.stringify(stored.map((o) => (
      o.id === validated.id ? { ...o, rule_basis: 'What the rule detected before it was changed' }
        : o.id === accepted.id ? { ...o, status: 'accepted', rule_basis: 'What this rule detected before it was changed' } : o))));

    const server = join(dir, 'src', 'server.ts');
    const source = await readFile(server, 'utf-8');
    await writeFile(server, source.replace('crypto.randomUUID()', 'Math.random().toString(36)').replace(/^export function run\(code: string\) \{[\s\S]*?^\}\n/m, ''));

    const third = await run(dir, 'analyze', dir);
    expect(third.exitCode, third.output).toBe(0);
    // Neither a regression nor a fix is claimed
    expect(/Since last run:.*/.exec(third.output)?.[0]).toMatch(/Since last run:\S* 1 no longer detected \(not counted as a fix\), 1 new$/);

    const after = await opportunities();
    const reopened = after.find((o) => o.id === validated.id)!;
    expect(reopened.status).toBe('proposed');
    expect(reopened.decision_reason).toMatch(/^Found on \d{4}-\d{2}-\d{2} by a rule that has changed since this was validated: 1 occurrence\. Not a regression/);
    expect(reopened.rule_basis).not.toBe('What the rule detected before it was changed');
    const gone = after.find((o) => o.id === accepted.id)!;
    expect(gone).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
    expect(gone.decision_reason).toMatch(/the rule has changed since the analysis before, so this does not show a fix\. Not counted as a fix\.$/);
  });
});

describe('without deciding anything first', () => {
  let own: string;
  let app: string;
  const stored = async () => JSON.parse(await readFile(join(app, PRODUCT.folder, 'opportunities.json'), 'utf-8')) as Opportunity[];

  beforeAll(async () => {
    own = await mkdtemp(join(tmpdir(), 'first-'));
    app = join(own, 'sample-app');
    await cp(FIXTURE, app, { recursive: true });
    expect((await run(app, 'analyze', app)).exitCode).toBe(0);
  }, 60_000);
  afterAll(async () => rm(own, { recursive: true, force: true }));

  it('fixing what the analysis showed and analyzing again is a fix', async () => {
    const before = (await stored()).find((o) => o.tags.includes('security.insecure-random-token'))!;
    expect(before.status).toBe('proposed');
    const server = join(app, 'src', 'server.ts');
    await writeFile(server, (await readFile(server, 'utf-8')).replace('Math.random().toString(36)', 'crypto.randomUUID()'));

    const second = await run(app, 'analyze', app);
    expect(second.output).toMatch(/Since last run:.*1 validated \(fixed, confirmed by this run\)/);
    expect(second.output).not.toContain('not counted as a fix');
    const after = (await stored()).find((o) => o.id === before.id)!;
    expect(after).toMatchObject({ status: 'validated', resolution: 'verified' });
    expect(after.decision_reason).toMatch(/^Fixed on \d{4}-\d{2}-\d{2} \(1 → 0 occurrences\) before it was accepted: the rule no longer reports it, and src\/server\.ts changed since it did\.$/);
  });

  it('several are decided at once, one that cannot be is said, and a decision is undone as if it had not been made', async () => {
    const [first, second, third] = (await stored()).filter((o) => o.status === 'proposed');
    const ids = [first!, second!].map((o) => o.id.slice(0, 8));
    const taken = await run(app, 'opportunities', '--accept', ...ids, '--reason', 'this sprint');
    expect(taken.exitCode, taken.output).toBe(0);
    expect(taken.output).toContain(`By mistake? ${PRODUCT.command} opportunities --undo ${ids.join(' ')}`);
    expect((await stored()).filter((o) => o.status === 'accepted').map((o) => [o.id, o.decision_reason])).toEqual([[first!.id, 'this sprint'], [second!.id, 'this sprint']]);

    // The first moves on; then both and one nobody decided on are undone
    await run(app, 'opportunities', '--reject', ids[0]!, '--reason', 'not now');
    const undone = await run(app, 'opportunities', '--undo', ...ids, third!.id.slice(0, 8));
    expect(undone.exitCode).toBe(1);
    expect(undone.output).toContain(`Undone: ${first!.title} (accepted again)`);
    expect(undone.output).toContain(`Undone: ${second!.title} (proposed again)`);
    expect(undone.output).toContain('There is no decision to undo: none was made since the latest analysis, or it was undone.');
    const after = await stored();
    expect(after.find((o) => o.id === first!.id)).toMatchObject({ status: 'accepted', decision_reason: 'this sprint' });
    const { updated_at: _then, ...before } = second!;
    expect(after.find((o) => o.id === second!.id)).toEqual({ ...before, updated_at: expect.any(String) });
    await run(app, 'opportunities', '--reopen', ids[0]!);
  });

  it('a rejection made by mistake is reopened, and the way to it is said where a closed one is decided again', async () => {
    const open = (await stored()).find((o) => o.status === 'proposed')!;
    const id = open.id.slice(0, 8);
    expect((await run(app, 'opportunities', '--reject', id, '--reason', 'a mistake')).exitCode).toBe(0);

    const refused = await run(app, 'opportunities', '--accept', id);
    expect(refused.exitCode).toBe(1);
    expect(refused.output).toContain(`Allowed transitions: proposed. Reopen it first: ${PRODUCT.command} opportunities --reopen ${id}`);

    const reopened = await run(app, 'opportunities', '--reopen', id);
    expect(reopened.exitCode).toBe(0);
    expect(reopened.output).toContain(`Reopened: ${open.title}`);
    expect((await stored()).find((o) => o.id === open.id)!.status).toBe('proposed');
    expect((await run(app, 'opportunities', '--accept', id)).exitCode).toBe(0);
  });
});

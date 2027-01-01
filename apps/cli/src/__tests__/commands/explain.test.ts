/**
 * `analyze --explain`: the model's reading from the CLI, on a copy
 * of the engine's fixture project. Everything is real (extraction, rules,
 * the reasoning step, the files written, the commands that read them) except
 * the model provider, which is a loopback server speaking its API: the
 * network boundary.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Opportunity } from '#core';
import type { AnalysisSummaryFile } from '../../local/analysis-output.js';
import { runCli } from '../helpers/run-cli.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
const ENV = [PRODUCT.setting('LLM_API_KEY'), PRODUCT.setting('LLM_PROVIDER'), PRODUCT.setting('LLM_MODEL'), PRODUCT.setting('LLM_BASE_URL')];
let dir = '';
let api: Server;
/** Done once, when the model is next asked something: what happens elsewhere while it reads. */
let meanwhile: (() => void) | undefined;
/** What the provider was sent, by kind of request. */
const asked = { explanations: [] as string[], challenges: [] as string[], briefs: [] as string[] };

// An explanation reads each location whose code it was shown; the challenger lets every verdict stand; the brief starts with the first open opportunity
const explanation = (input: string) => ({
  summary: 'The flagged code does what the rule describes, which matters for this project.',
  findings: [...input.matchAll(/^Code at (\S+):$/gm)].map((m) => ({ location: m[1], verdict: 'confirmed', reason: 'The shown line does what the rule says.' })),
  priority: 'Its weight comes from its severity and confidence; nothing here changes its urgency.',
  effort: 'One change per location; the estimate fits the code shown.',
  steps: ['Change it as the rule recommends.'], caveats: [],
});
const challenge = (input: string) => ({
  readings: [...input.matchAll(/^Location (\S+): current verdict (\w+)\./gm)].map((m) => ({ location: m[1], stands: true, verdict: m[2], reason: 'The evidence shown does not change it.', cites: [], look_for: [] })),
});
const brief = (input: string) => ({
  summary: 'One local analysis; its open opportunities are listed in rank order with their readings.',
  start_with: [{ opportunity: /^#1 \[([0-9a-f-]+)\]/m.exec(input)?.[1] ?? 'none', why: 'Ranked first and confirmed where its code was read.' }],
  likely_noise: [],
  health: 'The findings of the first opportunity carry the most health weight here.',
});

const read = async <T>(file: string): Promise<T> => JSON.parse(await readFile(join(dir, PRODUCT.folder, file), 'utf8')) as T;
const calls = () => asked.explanations.length + asked.challenges.length + asked.briefs.length;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cli-explain-'));
  await cp(FIXTURE, dir, { recursive: true });
  api = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      const body = JSON.parse(raw) as { system?: string; messages: Array<{ content: string }> };
      const input = body.messages[0]!.content;
      const now = meanwhile;
      meanwhile = undefined;
      now?.();
      const system = String(body.system ?? '');
      const answer = system.startsWith('You brief') ? (asked.briefs.push(input), brief(input))
        : system.startsWith('You check readings') ? (asked.challenges.push(input), challenge(input))
          : (asked.explanations.push(input), explanation(input));
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: JSON.stringify(answer) }],
        stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 },
      }));
    });
  });
  await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
});

afterAll(async () => {
  for (const k of ENV) delete process.env[k];
  api.closeAllConnections();
  await new Promise<void>((r) => api.close(() => r()));
  await rm(dir, { recursive: true, force: true });
});

describe('analyze --explain', () => {
  it('says what to set, before doing any work, when no model is configured', async () => {
    for (const k of ENV) delete process.env[k];
    const { output, exitCode } = await runCli(dir, 'analyze', dir, '--explain');
    expect(exitCode).toBe(1);
    expect(output).toContain(`--explain asks a language model, and none is configured: set ${PRODUCT.setting('LLM_API_KEY')}`);
    expect(existsSync(join(dir, PRODUCT.folder, 'analysis.json'))).toBe(false);
    expect(calls()).toBe(0);
  });

  it('has the model read every open opportunity, keeps what it wrote with the results, and every command that reads them shows it', async () => {
    Object.assign(process.env, { [PRODUCT.setting('LLM_API_KEY')]: 'test-key', [PRODUCT.setting('LLM_PROVIDER')]: 'anthropic', [PRODUCT.setting('LLM_BASE_URL')]: `http://127.0.0.1:${(api.address() as AddressInfo).port}` });
    // An analysis without --explain asks the model nothing, key or no key
    expect((await runCli(dir, 'analyze', dir)).exitCode).toBe(0);
    expect(calls()).toBe(0);
    const first = await runCli(dir, 'analyze', dir, '--explain');
    expect(first.exitCode, first.output).toBe(0);
    const opportunities = await read<Opportunity[]>('opportunities.json');
    const n = opportunities.length;
    expect(n).toBeGreaterThan(5);
    // One explanation for each, a challenge where verdicts were debated, one brief; said with what it cost
    expect(asked.explanations).toHaveLength(n);
    expect(asked.briefs).toHaveLength(1);
    expect(first.output).toContain(`${n} written by claude-opus-5-5, 0 reused (unchanged since they were written), 0 failed, of ${n} open opportunities.`);
    expect(first.output).toContain(`The model read ${calls() * 10} tokens and wrote ${calls() * 10}.`);
    expect(first.output).toContain(`${n} of ${n} open opportunities have the model's reading: ${PRODUCT.command} opportunities <id>`);
    // The model was shown the code, read from the analyzed path
    expect(asked.explanations.some((input) => input.includes('Code at src/server.ts:'))).toBe(true);
    expect(opportunities.every((o) => o.explanation?.model === 'claude-opus-5-5')).toBe(true);

    // The brief: printed, kept in the summary with what the step did, and in the report
    const top = opportunities[0]!;
    expect(first.output).toContain('One local analysis; its open opportunities are listed in rank order with their readings.');
    expect(first.output).toContain(`1. ${top.title}: Ranked first and confirmed where its code was read.`);
    const summary = await read<AnalysisSummaryFile>('analysis.json');
    expect(summary.brief?.start_with).toEqual([{ opportunity_id: top.id, why: 'Ranked first and confirmed where its code was read.' }]);
    expect(summary.explanations).toMatchObject({ requested: true, considered: n, explained: n, reused: 0, failed: 0, model: 'claude-opus-5-5', brief: { status: 'written' } });
    expect(await readFile(join(dir, PRODUCT.folder, 'reports', 'analysis-report.md'), 'utf8')).toContain('## Brief');
    const report = await runCli(dir, 'report');
    expect(report.output).toContain('## Brief');
    expect(report.output).toContain('The flagged code does what the rule describes, which matters for this project.');

    // An opportunity's page shows the reading: the verdict of each location read, the priority and effort here, the plan
    const detail = await runCli(dir, 'opportunities', '--detail', top.id);
    expect(detail.output).toContain('Written by a language model from the evidence and the code at the locations it read.');
    expect(detail.output).toMatch(/Findings checked \(\d+ of \d+ locations?, those whose code the model read\):/);
    expect(detail.output).toContain(`confirmed: \`${top.explanation!.findings[0]!.location}\`: The shown line does what the rule says.`);
    expect(detail.output).toContain('Priority here: Its weight comes from its severity and confidence');
    expect(detail.output).toContain('1. Change it as the rule recommends.');
  }, 120_000);

  it('asks nothing again while what the model read is unchanged', async () => {
    const before = calls();
    const again = await runCli(dir, 'analyze', dir, '--explain');
    const n = (await read<Opportunity[]>('opportunities.json')).length;
    expect(again.output).toContain(`0 written, ${n} reused (unchanged since they were written), 0 failed, of ${n} open opportunities.`);
    expect(calls()).toBe(before);
    expect((await read<AnalysisSummaryFile>('analysis.json')).explanations?.brief).toEqual({ status: 'reused' });
  }, 120_000);

  it('keeps what the model wrote about code that moved, and drops it where the code changed, on runs that do not ask it', async () => {
    const before = calls();
    const inServer = (o: Opportunity | undefined): string[] => (o?.explanation?.findings ?? []).map((f) => f.location).filter((at) => at.startsWith('src/server.ts:'));
    const explained = (await read<Opportunity[]>('opportunities.json')).filter((o) => inServer(o).length > 0);
    expect(explained.length).toBeGreaterThan(0);
    // A comment at the top moves every line of the file and changes none: what was read there is there, one line lower
    const server = join(dir, 'src', 'server.ts');
    const code = await readFile(server, 'utf8');
    await writeFile(server, `// moved\n${code}`);
    const moved = await runCli(dir, 'analyze', dir);
    expect(moved.exitCode, moved.output).toBe(0);
    const lower = (at: string): string => at.replace(/\d+$/, (n) => String(Number(n) + 1));
    const since = await read<Opportunity[]>('opportunities.json');
    for (const o of explained) expect(inServer(since.find((x) => x.id === o.id)), o.title).toEqual(inServer(o).map(lower));
    // Every line of it written differently: what was read there is no longer what is there
    await writeFile(server, `// moved\n${code.split('\n').map((line) => (line.trim() ? `${line} // again` : line)).join('\n')}`);
    const plain = await runCli(dir, 'analyze', dir);
    expect(plain.exitCode, plain.output).toBe(0);
    expect(calls()).toBe(before);
    const after = await read<Opportunity[]>('opportunities.json');
    for (const o of explained) expect(after.find((x) => x.id === o.id)?.explanation, o.title).toBeUndefined();
    // The others keep theirs, and the run does not claim the model was asked
    expect(after.some((o) => o.explanation)).toBe(true);
    expect(plain.output).not.toContain('written by');
    expect((await read<AnalysisSummaryFile>('analysis.json')).explanations).toBeUndefined();
  }, 120_000);

  it('keeps a decision made in another terminal while the model reads: the run judges it, and does not write over it', async () => {
    const id = (await read<Opportunity[]>('opportunities.json')).find((o) => o.status === 'proposed')!.id;
    // Something for the model to read again
    await writeFile(join(dir, 'src', 'another.ts'), 'export const sessionToken = Math.random().toString(36);\n');
    meanwhile = () => { execFileSync(process.execPath, [resolve(__dirname, '../../../dist/bin.js'), 'opportunities', '--accept', id], { cwd: dir, encoding: 'utf8' }); };
    const run = await runCli(dir, 'analyze', dir, '--explain');
    expect(run.exitCode, run.output).toBe(0);
    expect(meanwhile, 'the model was asked').toBeUndefined();
    expect((await read<Opportunity[]>('opportunities.json')).find((o) => o.id === id)?.status).toBe('accepted');
  }, 120_000);
});

/**
 * End-to-end test of `analyze` on a copy of the engine's fixture
 * project: real extraction, analyzers, opportunity building, graph and files.
 */

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Command } from 'commander';
import type { Finding, Opportunity } from '#core';
import { registerAnalyzeCommand } from '../../commands/analyze.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
let dir: string;

class ExitError extends Error {
  constructor(readonly code: number | undefined) {
    super(`exit ${code}`);
  }
}

async function runAnalyze(...args: string[]): Promise<{ output: string; exitCode: number | undefined }> {
  const lines: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void lines.push(a.join(' ')));
  const err = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void lines.push(a.join(' ')));
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new ExitError(code);
  }) as never);
  const program = new Command().exitOverride();
  registerAnalyzeCommand(program);
  let exitCode: number | undefined;
  try {
    await program.parseAsync(['node', PRODUCT.id, 'analyze', ...args]);
  } catch (e) {
    if (e instanceof ExitError) exitCode = e.code;
    else throw e;
  } finally {
    log.mockRestore();
    err.mockRestore();
    write.mockRestore();
    exit.mockRestore();
  }
  // strip ANSI colors
  return { output: lines.join('\n').replace(/\u001b\[[0-9;]*m/g, ''), exitCode };
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cli-'));
  await cp(FIXTURE, dir, { recursive: true });
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('analyze', () => {
  it('analyzes a project and writes findings, opportunities, analysis summary, graph and report', async () => {
    const { output, exitCode } = await runAnalyze(dir);
    expect(exitCode).toBeUndefined();
    expect(output).toContain('Analysis Summary');
    expect(output).toContain('AI providers:');
    expect(output).toContain('Top Opportunities');
    // What an opportunity gains is said where it is known; in full, with what is missing, in its detail
    expect(output).not.toContain('impact not quantified');

    const out = join(dir, PRODUCT.folder);
    const findings = JSON.parse(await readFile(join(out, 'findings.json'), 'utf8')) as Finding[];
    const opps = JSON.parse(await readFile(join(out, 'opportunities.json'), 'utf8')) as Opportunity[] | { opportunities: Opportunity[] };
    const list = Array.isArray(opps) ? opps : opps.opportunities;
    const summary = JSON.parse(await readFile(join(out, 'analysis.json'), 'utf8')) as { counts: { findings: number; opportunities: number }; analyzers: { failed: unknown[] } };
    expect(findings.length).toBeGreaterThan(10);
    expect(list.length).toBe(summary.counts.opportunities);
    expect(summary.counts.findings).toBe(findings.length);
    expect(summary.analyzers.failed).toEqual([]);
    expect(existsSync(join(out, 'graph.db'))).toBe(true);
    const report = await readFile(join(out, 'reports', 'analysis-report.md'), 'utf8');
    expect(report).toContain('Credentials committed to the repository');
  });

  it('is deterministic: a second run yields the same finding IDs', async () => {
    const first = JSON.parse(await readFile(join(dir, PRODUCT.folder, 'findings.json'), 'utf8')) as Finding[];
    await runAnalyze(dir);
    const second = JSON.parse(await readFile(join(dir, PRODUCT.folder, 'findings.json'), 'utf8')) as Finding[];
    expect(second.map((f) => f.id).sort()).toEqual(first.map((f) => f.id).sort());
  });

  it('runs only the requested analyzers', async () => {
    await runAnalyze(dir, '--analyzers', 'ai', '--format', 'json', '--no-graph');
    const findings = JSON.parse(await readFile(join(dir, PRODUCT.folder, 'findings.json'), 'utf8')) as Finding[];
    expect(new Set(findings.map((f) => f.analyzer_id))).toEqual(new Set(['ai']));
    expect(existsSync(join(dir, PRODUCT.folder, 'reports', 'analysis-report.json'))).toBe(true);
  });

  it('exits with code 2 when --fail-on threshold is met', async () => {
    const { exitCode, output } = await runAnalyze(dir, '--fail-on', 'critical', '--no-graph');
    expect(exitCode).toBe(2);
    expect(output).toMatch(/open opportunit(y fails|ies fail) the gate \(at or above "critical"\)/);
  });

  it('rejects unknown formats, severities and missing paths', async () => {
    expect((await runAnalyze(dir, '--format', 'pdf')).exitCode).toBe(1);
    expect((await runAnalyze(dir, '--fail-on', 'urgent')).exitCode).toBe(1);
    expect((await runAnalyze(join(dir, 'does-not-exist'))).exitCode).toBe(1);
  });

  it('writes SARIF when asked', async () => {
    const target = join(dir, 'out.sarif.json');
    await runAnalyze(dir, '--format', 'sarif', '--output', target, '--no-graph');
    const sarif = JSON.parse(await readFile(target, 'utf8')) as { version: string; runs: unknown[] };
    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs.length).toBe(1);
  });

  it('reads production metrics with the token from the environment, reports them and quantifies what they bound', async () => {
    const seen: Array<string | undefined> = [];
    const server = createServer((req, res) => {
      seen.push(req.headers.authorization);
      if (req.headers.authorization !== 'Bearer cli-metrics-token') return void res.writeHead(401).end();
      res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' }).end('app_ai_cost_usd_24h{label="all"} 7.5\napp_alert{label="jobs_dead"} 1\n');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/metrics`;
    try {
      process.env[PRODUCT.setting('METRICS_TOKEN')] = 'cli-metrics-token';
      const { output } = await runAnalyze(dir, '--metrics-url', url, '--no-graph', '--format', 'json');
      expect(seen.at(-1)).toBe('Bearer cli-metrics-token');
      expect(output).toMatch(/Alerts firing:\s+jobs_dead/);
      expect(output).toMatch(/AI spend \(24 h\): \$7\.50/);
      expect(output).not.toContain('cli-metrics-token');
      const summary = JSON.parse(await readFile(join(dir, PRODUCT.folder, 'analysis.json'), 'utf8')) as { production: Record<string, unknown> };
      expect(summary.production).toMatchObject({ ok: true, series_count: 2, alerts_firing: ['jobs_dead'], ai_spend_usd_24h: 7.5 });
      const opportunities = JSON.parse(await readFile(join(dir, PRODUCT.folder, 'opportunities.json'), 'utf8')) as Opportunity[];
      const uncapped = opportunities.find((o) => o.tags.includes('ai.llm-call-without-output-cap'));
      expect(uncapped?.expected_impact.quantification).toMatchObject({ status: 'quantified', low: 0, high: 7.5, unit: 'USD', period: 'day' });

      // without the token the read fails, says why, and the analysis still completes
      delete process.env[PRODUCT.setting('METRICS_TOKEN')];
      const failed = await runAnalyze(dir, '--metrics-url', url, '--no-graph', '--format', 'json');
      expect(failed.exitCode).toBeUndefined();
      const after = JSON.parse(await readFile(join(dir, PRODUCT.folder, 'analysis.json'), 'utf8')) as { production: Record<string, unknown> };
      expect(after.production).toMatchObject({ ok: false, error: expect.stringMatching(/it needs a token/) });
      expect((await runAnalyze(dir, '--metrics-url', 'file:///etc/passwd')).exitCode).toBe(1);
    } finally {
      delete process.env[PRODUCT.setting('METRICS_TOKEN')];
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

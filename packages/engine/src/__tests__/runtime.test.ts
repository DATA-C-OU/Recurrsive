/**
 * Runtime evidence: the Prometheus text format as servers emit it, reads
 * against a real local HTTP server (only the network endpoint is local), and
 * the impact a measured series allows on the engine's own fixture.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { analyzeProject, parsePrometheusText, productionEstimators, readProductionMetrics, seriesKey, summarizeMetrics } from '../index.js';

const FIXTURE = join(__dirname, 'fixtures', 'sample-app');

// The shape WeRhythm's /metrics serves (2026-11-28), plus the forms other servers use.
const TEXT = `# HELP werhythm_jobs Jobs by state
# TYPE werhythm_jobs gauge
werhythm_jobs{label="succeeded"} 659
werhythm_jobs{label="dead"} 44
werhythm_ai_cost_usd_24h{label="all"} 4.979573
werhythm_alert{label="jobs_dead"} 0
werhythm_alert{label="breaks_unanswered"} 1
ALERTS{alertname="HighLatency",alertstate="pending",severity="page"} 1
ALERTS{alertname="DiskFull",alertstate="firing"} 1
http_requests_total{method="post",code="200"} 1027 1395066363000
weird{path="a \\"quoted\\" \\\\ value\\nline"} -Inf
nan_metric NaN
this is not a series
`;

describe('parsePrometheusText', () => {
  it('reads series with labels, escapes, timestamps and special values; skips comments; counts what is not a series', () => {
    const parsed = parsePrometheusText(TEXT);
    expect(parsed.series).toHaveLength(10);
    expect(parsed.unparsed).toBe(1);
    expect(parsed.series[0]).toEqual({ name: 'werhythm_jobs', labels: { label: 'succeeded' }, value: 659 });
    expect(parsed.series.find((s) => s.name === 'http_requests_total')).toEqual({ name: 'http_requests_total', labels: { method: 'post', code: '200' }, value: 1027 });
    const weird = parsed.series.find((s) => s.name === 'weird')!;
    expect(weird.labels['path']).toBe('a "quoted" \\ value\nline');
    expect(weird.value).toBe(Number.NEGATIVE_INFINITY);
    expect(Number.isNaN(parsed.series.find((s) => s.name === 'nan_metric')!.value)).toBe(true);
    expect(seriesKey(weird)).toBe('weird{path="a \\"quoted\\" \\\\ value\\nline"}');
  });

  it('keeps at most maxSeries and counts the rest', () => {
    const parsed = parsePrometheusText('a 1\nb 2\nc 3\n', 2);
    expect(parsed.series.map((s) => s.name)).toEqual(['a', 'b']);
    expect(parsed.dropped).toBe(1);
  });

  it('refuses malformed lines rather than guessing', () => {
    for (const line of ['m{a="b} 1', 'm{a=b} 1', 'm 1 2 3', 'm one', '{a="b"} 1', 'm{="b"} 1']) {
      expect(parsePrometheusText(line).series, line).toHaveLength(0);
    }
  });
});

describe('summarizeMetrics', () => {
  const signals = summarizeMetrics(parsePrometheusText(TEXT), { url: 'https://user:pw@ops.example.com/metrics?x=1', readAt: '2026-11-28T00:00:00.000Z', durationMs: 12, httpStatus: 200 });

  it('names the source without credentials or query', () => {
    expect(signals.source).toBe('https://ops.example.com/metrics');
  });

  it('finds firing alerts first, from ALERTS and *_alert gauges; a pending alert is not firing', () => {
    expect(signals.alerts.filter((a) => a.firing).map((a) => a.name)).toEqual(['breaks_unanswered', 'DiskFull']);
    expect(signals.alerts.find((a) => a.name === 'HighLatency')?.firing).toBe(false);
    expect(signals.alerts.find((a) => a.name === 'jobs_dead')).toMatchObject({ firing: false, series: 'werhythm_alert{label="jobs_dead"}' });
  });

  it('reads the AI spend the service measured over 24 h', () => {
    expect(signals.ai_spend).toEqual({ usd: 4.98, window: '24h', series: ['werhythm_ai_cost_usd_24h{label="all"}'] });
    const perModel = summarizeMetrics(parsePrometheusText('app_llm_cost_usd_24h{model="a"} 1.5\napp_llm_cost_usd_24h{model="b"} 2.25\n'), { url: 'https://x/metrics', readAt: '', durationMs: 0, httpStatus: 200 });
    expect(perModel.ai_spend).toEqual({ usd: 3.75, window: '24h', series: ['app_llm_cost_usd_24h{model="a"}', 'app_llm_cost_usd_24h{model="b"}'] });
    const none = summarizeMetrics(parsePrometheusText('mail_cost_usd_24h 3\nai_cost_usd_total 9\n'), { url: 'https://x/metrics', readAt: '', durationMs: 0, httpStatus: 200 });
    expect(none.ai_spend).toBeUndefined();
  });

  it('keeps the series sorted by key', () => {
    expect(signals.series_count).toBe(10);
    expect(signals.series.map((s) => s.key)).toEqual([...signals.series.map((s) => s.key)].sort());
    expect(signals.series_truncated).toBe(false);
  });
});

describe('readProductionMetrics', () => {
  let server: Server;
  let base = '';
  let seenAuth: string | undefined;
  const routes: Record<string, (res: ServerResponse) => void> = {
    '/metrics': (res) => res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' }).end(TEXT),
    '/secret': (res) => res.writeHead(401).end('unauthorized'),
    '/moved': (res) => res.writeHead(301, { location: '/metrics' }).end(),
    '/page': (res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<html></html>'),
    '/huge': (res) => res.writeHead(200, { 'content-type': 'text/plain' }).end(`big ${'1'.repeat(5000)}\n`),
    '/empty': (res) => res.writeHead(200, { 'content-type': 'text/plain' }).end('# nothing\n'),
    '/slow': () => undefined,
    '/down': (res) => res.writeHead(503).end(),
  };

  beforeAll(async () => {
    server = createServer((req, res) => {
      seenAuth = req.headers.authorization;
      routes[req.url ?? '']?.(res);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    return new Promise<void>((r) => server.close(() => r()));
  });

  it('reads the metrics with the token as a bearer', async () => {
    const signals = await readProductionMetrics(`${base}/metrics`, { token: 'ops-token' });
    expect(seenAuth).toBe('Bearer ops-token');
    expect(signals).toMatchObject({ ok: true, http_status: 200, series_count: 10, ai_spend: { usd: 4.98 } });
  });

  it('says why a read failed, without throwing', async () => {
    const read = (path: string, extra = {}) => readProductionMetrics(`${base}${path}`, extra);
    expect((await read('/secret')).error).toMatch(/refused the request \(HTTP 401\): it needs a token/);
    expect((await read('/secret', { token: 't' })).error).toMatch(/check the token/);
    expect((await read('/moved')).error).toMatch(/redirects \(HTTP 301 to http:\/\/127\.0\.0\.1:\d+\/metrics\)/);
    expect((await read('/page')).error).toMatch(/text\/html, not the Prometheus text format/);
    expect((await read('/huge', { maxBytes: 1024 })).error).toMatch(/larger than/);
    expect((await read('/empty')).error).toMatch(/no metrics/);
    expect((await read('/down')).error).toBe('The endpoint answered HTTP 503.');
    expect((await read('/slow', { timeoutMs: 200 })).error).toMatch(/did not answer within/);
    const offline = await readProductionMetrics('http://127.0.0.1:9/metrics');
    expect(offline).toMatchObject({ ok: false, series_count: 0, alerts: [] });
    expect(offline.error).toMatch(/could not be reached/);
  });
});

describe('impact from production', () => {
  it('quantifies the uncapped model calls by the measured AI spend, and nothing else', async () => {
    const signals = summarizeMetrics(parsePrometheusText(TEXT), { url: 'https://ops.example.com/metrics', readAt: '2026-11-28T00:00:00.000Z', durationMs: 1, httpStatus: 200 });
    const run = await analyzeProject(FIXTURE, { estimators: productionEstimators(signals) });
    const capped = run.opportunities.find((o) => o.tags.includes('ai.llm-call-without-output-cap'))!;
    expect(capped.expected_impact.quantification).toMatchObject({
      status: 'quantified', unit: 'USD', low: 0, high: 4.98, period: 'day',
      evidence_ids: ['production:werhythm_ai_cost_usd_24h{label="all"}'],
    });
    expect(capped.expected_impact.quantification?.status === 'quantified' && capped.expected_impact.quantification.formula).toMatch(/1 uncapped call site/);
    const others = run.opportunities.filter((o) => o !== capped);
    expect(others.every((o) => o.expected_impact.quantification?.status === 'not_quantified')).toBe(true);
  });

  it('a failed read or no AI spend quantifies nothing', () => {
    expect(productionEstimators(null)).toEqual([]);
    expect(productionEstimators({ ok: false } as never)).toEqual([]);
    const noSpend = summarizeMetrics(parsePrometheusText('up 1\n'), { url: 'https://x/metrics', readAt: '', durationMs: 0, httpStatus: 200 });
    expect(productionEstimators(noSpend)).toEqual([]);
  });
});

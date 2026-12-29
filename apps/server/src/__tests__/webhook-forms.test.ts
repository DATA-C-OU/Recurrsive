/**
 * One way out for what the server tells others: a webhook, in the form its
 * address calls for. The body each chat service documents, with nothing of
 * an analyzed repository read as markup; what is sent when nobody says; what
 * a webhook asks for by severity and by project; and an address nobody reads
 * back. On the real server; only the network boundary (safeFetch) is replaced.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

const net = vi.hoisted(() => ({ calls: [] as Array<{ url: string; body: any; signature: string | undefined }>, answer: 200 }));

vi.mock('../security/outbound.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../security/outbound.js')>();
  return {
    ...actual,
    assertPublicUrl: async (raw: string) => new URL(raw),
    safeFetch: async (url: string, init: RequestInit = {}) => {
      net.calls.push({ url, body: JSON.parse(String(init.body)), signature: (init.headers as Record<string, string>)[`${PRODUCT.header}Signature`] });
      return new Response('', { status: net.answer, statusText: net.answer === 404 ? 'Not Found' : '' });
    },
  };
});

import { createServer } from '../index.js';
import type { Opportunity } from '#core';
import { failed, found, partFor, verified, WEBHOOK_EVENTS, type Told } from '../deliveries/events.js';
import { bodyIn, formatFor, type Message } from '../deliveries/formats.js';
import { shownAddress, tellWebhooks, webhooksAsKeptNow } from '../deliveries/webhooks.js';
import { store } from '../store.js';
import { signIn } from './helpers/sign-in.js';
import { PRODUCT } from '#core';

// Addresses as each service gives them, their tokens written in parts: no account has them
const SLACK = `https://hooks.slack.com/${'services'}/T0AAAAAAA/B0BBBBBBB/${'x'.repeat(20)}abcd`;
const DISCORD = `https://discord.com/api/webhooks/123456789012345678/${'y'.repeat(60)}efgh`;
const GOOGLE = `https://chat.googleapis.com/v1/spaces/AAAA/messages?key=k&token=${'z'.repeat(20)}`;
const TEAMS = `https://prod-12.westus.logic.azure.com:443/workflows/${'0'.repeat(32)}/triggers/manual/paths/invoke?sig=s`;

let app: FastifyInstance;
const saved = { ...process.env };
const headers = { authorization: `Bearer ${(await signIn('admin', 'forms-admin')).token}` };
const send = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
const data = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => {
  const res = await send(method, url, payload);
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json().data;
};

beforeAll(async () => {
  process.env['DASHBOARD_URL'] = 'https://app.example.com';
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  process.env = saved;
});

describe('the form of a message', () => {
  // A title names the files and symbols of a repository: whoever writes those writes no markup, no mention and no link of theirs
  const message: Message = { title: 'app: 1 new opportunity', lines: ['high: <!channel> & <https://evil.example|click> *now* [x](https://evil.example) @everyone'], url: 'https://app.example.com/projects/app/opportunities/1' };

  it('is what each service documents for an incoming webhook', () => {
    const body = (format: Parameters<typeof bodyIn>[0]) => JSON.parse(bodyIn(format, { event: 'test' }, message));
    expect(body('json')).toEqual({ event: 'test' });
    expect(body('slack')).toEqual({ text: '*<https://app.example.com/projects/app/opportunities/1|app: 1 new opportunity>*\n• high: &lt;!channel&gt; &amp; &lt;https://evil.example|click&gt; *now* [x](https://evil.example) @everyone' });
    expect(body('google_chat')).toEqual({ text: '*<https://app.example.com/projects/app/opportunities/1|app: 1 new opportunity>*\n• high: ‹!channel› & ‹https://evil.example|click› *now* [x](https://evil.example) @everyone' });
    expect(body('discord')).toEqual({
      content: '**[app: 1 new opportunity](<https://app.example.com/projects/app/opportunities/1>)**\n- high: \\<!channel\\> & \\<https://evil.example\\|click\\> \\*now\\* \\[x\\]\\(https://evil.example\\) @everyone',
      allowed_mentions: { parse: [] },
    });
    const card = body('teams').attachments[0];
    expect(body('teams').type).toBe('message');
    expect(card).toMatchObject({ contentType: 'application/vnd.microsoft.card.adaptive', content: { type: 'AdaptiveCard', version: '1.2', actions: [{ type: 'Action.OpenUrl', url: message.url }] } });
    // Text runs hold no markup: what is said is said as it is
    expect(card.content.body.map((b: any) => [b.type, b.inlines[0].text])).toEqual([['RichTextBlock', message.title], ['RichTextBlock', message.lines[0]]]);
  });

  it('is short enough for the channel, and has no link when the server does not know where its dashboard is', () => {
    const long = JSON.parse(bodyIn('discord', {}, { title: 't'.repeat(500), lines: Array.from({ length: 30 }, () => '*'.repeat(500)), url: null }));
    expect(long.content.length).toBeLessThanOrEqual(2_000);
    expect(long.content).toMatch(/^\*\*t{179}…\*\*\n/);
    expect(JSON.parse(bodyIn('slack', {}, { title: 'a', lines: ['b'], url: null }))).toEqual({ text: '*a*\n• b' });
  });

  it('says of a verified fix what no analysis could see, and of one that came back only that', () => {
    const leaked = { id: 'o1', title: 'Credentials committed', severity: 'high', category: 'security', tags: [], locations: [], validation: { steps: [], success_criteria: [], check_yourself: 'Replace the credential.' } } as unknown as Opportunity;
    const outcome = (kind: 'validated' | 'regressed') => verified({ id: 'p', name: 'Shop', slug: 'shop' }, {}, { opportunityId: 'o1', ruleId: 'r', title: leaked.title, kind, before: 1, after: 0, at: '2026-12-26T00:00:00.000Z' }, leaked);
    expect(outcome('validated').message([]).lines.at(-1)).toBe('Check yourself: Replace the credential.');
    expect(outcome('validated').data([])).toMatchObject({ check_yourself: 'Replace the credential.' });
    expect(outcome('regressed').message([]).lines.join(' ')).not.toContain('Check yourself');
    expect(outcome('regressed').data([])).not.toHaveProperty('check_yourself');
  });

  it('follows from the address', () => {
    expect([SLACK, TEAMS, GOOGLE, DISCORD, 'https://ci.example.com/hooks.slack.com/services/x', 'https://hooks.slack.com/triggers/T0/1/x'].map(formatFor)).toEqual(['slack', 'teams', 'google_chat', 'discord', 'json', 'json']);
  });
});

describe('a webhook', () => {
  it('needs an address alone: a channel is told what somebody has something to do about, and a test says that it works', async () => {
    net.calls.length = 0;
    const hook = await data('POST', '/api/v1/webhooks', { url: SLACK });
    expect(hook).toMatchObject({
      format: 'slack', min_severity: 'high', projects: null, signed: false, active: true,
      events: ['analysis.failed', 'opportunity.created', 'outcome.grown', 'outcome.regressed'],
      sends: 'Analyses that fail, new opportunities (high and up), opportunities with more occurrences (high and up) and fixes that came back, of every project',
      last_delivery: { event: 'test', status: 'success' },
    });
    expect(net.calls).toEqual([{ url: SLACK, signature: undefined, body: { text: `*<https://app.example.com/|${PRODUCT.name} posts here>*\n• ${hook.sends}` } }]);

    const own = await data('POST', '/api/v1/webhooks', { url: `https://ci.example.com/${PRODUCT.id}`, secret: 'signing-key' });
    expect(own).toMatchObject({ format: 'json', min_severity: 'info', signed: true, events: [...WEBHOOK_EVENTS], sends: 'Everything that happens, of every project' });
    expect(net.calls.at(-1)).toMatchObject({ signature: expect.stringMatching(/^sha256=/), body: { event: 'test', project: null, url: 'https://app.example.com/', data: { sends: own.sends } } });
  });

  it('is registered though it does not answer yet, and says why the test did not arrive', async () => {
    net.answer = 404;
    try {
      const hook = await data('POST', '/api/v1/webhooks', { url: DISCORD });
      expect(hook).toMatchObject({ format: 'discord', failure_count: 1, last_delivery: { event: 'test', status: 'failure', error: 'HTTP 404 Not Found' } });
      expect((await data('POST', `/api/v1/webhooks/${hook.id}/test`)).delivery).toMatchObject({ success: false, status_code: 404, attempts: 1 });
    } finally {
      net.answer = 200;
    }
  });

  it('never gives its address back, and keeps it encrypted: it is all it takes to post in the channel', async () => {
    expect([SLACK, DISCORD, GOOGLE, TEAMS, 'https://ci.example.com/'].map(shownAddress)).toEqual([
      'https://hooks.slack.com/services/T0AAAAAAA/B0BBBBBBB/…abcd', 'https://discord.com/api/webhooks/…5678/…efgh', 'https://chat.googleapis.com/v1/spaces/AAAA/messages?…',
      'https://prod-12.westus.logic.azure.com/workflows/…0000/triggers/manual/paths/invoke?…', 'https://ci.example.com',
    ]);
    const everywhere = JSON.stringify([await data('GET', '/api/v1/webhooks'), await store.all('webhooks')]);
    for (const address of [SLACK, DISCORD]) expect(everywhere).not.toContain(address.split('/').at(-1));
  });

  it('changes what is given and nothing else; another address brings its form', async () => {
    const [hook] = (await data('GET', '/api/v1/webhooks')) as Array<{ id: string }>;
    const path = `/api/v1/webhooks/${hook!.id}`;
    expect(await data('PATCH', path, { min_severity: 'critical', events: ['opportunity.created'] })).toMatchObject({ format: 'slack', sends: 'New opportunities (critical only), of every project' });
    expect(await data('PATCH', path, { active: false })).toMatchObject({ active: false, min_severity: 'critical' });
    expect(await data('PATCH', path, { url: 'https://ci.example.com/other', secret: 'k' })).toMatchObject({ format: 'json', signed: true, address: 'https://ci.example.com/other', active: false });
    // A channel reads no signature: the secret goes, and one given with it is refused
    expect(await data('PATCH', path, { url: GOOGLE })).toMatchObject({ format: 'google_chat', signed: false });
    const refused = await send('PATCH', path, { secret: 'k' });
    expect([refused.statusCode, refused.json().message]).toEqual([400, 'A secret signs the event as JSON; Google Chat does not read a signature. Leave the secret out, or send json.']);
    expect((await send('POST', '/api/v1/webhooks', { url: SLACK, projects: ['nowhere'] })).json()).toMatchObject({ message: 'The server has no project "nowhere".', code: 'UNKNOWN_PROJECT' });
  });

  it('gets of what happened the part it asks for, by severity and by project', async () => {
    for (const { id } of await data('GET', '/api/v1/webhooks')) await send('DELETE', `/api/v1/webhooks/${id}`);
    const one = await data('POST', '/api/v1/projects', { name: 'one', repository: '/srv/one' });
    const two = await data('POST', '/api/v1/projects', { name: 'two', repository: '/srv/two' });
    const channel = await data('POST', '/api/v1/webhooks', { url: SLACK, projects: ['one'] });
    expect(channel).toMatchObject({ projects: [{ id: one.id, name: 'one', slug: 'one' }], sends: expect.stringMatching(/, of one$/) });
    await data('POST', '/api/v1/webhooks', { url: 'https://ci.example.com/all' });
    net.calls.length = 0;

    const told = (id: string, severity: Told['severity']): Told => ({ id, title: `Title ${id}`, severity, category: 'security', rule: 'security.x', locations: 1 });
    await tellWebhooks(found(one, 'run', [told('a', 'low'), told('b', 'critical')]));
    await tellWebhooks(found(one, 'run', [told('c', 'medium')]));
    await tellWebhooks(failed(two, { error: 'why' }, 'why'));
    const sent = (url: string) => net.calls.filter((c) => c.url === url).map((c) => c.body);
    // The channel: what is severe, of its project; the one there is links to its page
    expect(sent(SLACK)).toEqual([{ text: '*<https://app.example.com/projects/one/opportunities/b|one: 1 new opportunity>*\n• critical: Title b' }]);
    expect(sent('https://ci.example.com/all')).toEqual([
      expect.objectContaining({ event: 'opportunity.created', project: { id: one.id, name: 'one', slug: 'one' }, url: 'https://app.example.com/projects/one/opportunities', data: expect.objectContaining({ count: 2 }) }),
      expect.objectContaining({ event: 'opportunity.created', url: 'https://app.example.com/projects/one/opportunities/c' }),
      expect.objectContaining({ event: 'analysis.failed', project: expect.objectContaining({ slug: 'two' }), data: { error: 'why' } }),
    ]);

    // A project that is deleted leaves its webhook with nothing to say, never with every project
    expect((await send('DELETE', `/api/v1/projects/${one.id}`)).statusCode).toBe(204);
    expect((await data('GET', '/api/v1/webhooks'))[0]).toMatchObject({ projects: [], sends: expect.stringMatching(/, of no project: those it was for are gone$/) });
    expect(partFor({ events: ['analysis.failed'], min_severity: 'info', projects: [one.id] }, failed(two, {}, 'why'))).toBeUndefined();
  });

  it('registered before it had a form is kept as one of JSON, its address no longer in clear', async () => {
    await store.set('webhooks', 'wh_before', { id: 'wh_before', url: `https://ci.example.com/${'t'.repeat(24)}`, events: ['analysis.failed'], active: true, created_at: '2026-01-01T00:00:00.000Z', delivery_count: 4, failure_count: 1, last_delivery_at: '2026-01-02T00:00:00.000Z' });
    await webhooksAsKeptNow();
    await webhooksAsKeptNow();
    expect(JSON.stringify(await store.get('webhooks', 'wh_before'))).not.toContain('t'.repeat(24));
    expect((await data('GET', '/api/v1/webhooks'))[0]).toMatchObject({ id: 'wh_before', address: 'https://ci.example.com/…tttt', format: 'json', events: ['analysis.failed'], delivery_count: 4, sends: 'Analyses that fail, of every project' });
    net.calls.length = 0;
    await data('POST', '/api/v1/webhooks/wh_before/test');
    expect(net.calls[0]!.url).toBe(`https://ci.example.com/${'t'.repeat(24)}`);
  });
});

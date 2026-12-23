/**
 * A handler that hands the request's body to a function of the project is
 * read with that function: when the function checks what it is handed
 * there, the body is checked, one call from the handler. Found on a project
 * whose handlers each end in `return submit(review, await request.json())`,
 * where `submit` begins with a schema's check of its second parameter: all
 * four were reported as taking a body nothing checks. Repositories on disk,
 * analyzed whole, because the call is followed as the call graph follows any.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';
import type { AnalysisRun } from '../index.js';
import { extractTypeScript } from '../extract/typescript.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function analyzed(files: Record<string, string>): Promise<AnalysisRun> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-one-call-on-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return analyzeProject(root, { gitHistory: false });
}

const lines = (...text: string[]): string => `${text.join('\n')}\n`;
/** The routes reported as taking a body nothing checks. */
const unchecked = (run: AnalysisRun): string[] =>
  run.findings.filter((f) => f.metadata?.['rule_id'] === 'api.mutating-endpoint-without-validation')
    .flatMap((f) => [...(f.description.split('\n\n')[0]!.match(/(?:POST|PUT|PATCH) \/[\w/[\]:-]*/g) ?? [])]).sort();

describe('what a function checks of what it is handed', () => {
  const checksOf = (source: string): Record<string, unknown> =>
    Object.fromEntries(extractTypeScript('src/orders.ts', source).symbols.filter((s) => s.checksHanded).map((s) => [s.name, s.checksHanded]));

  it('is each parameter its code says something of: a schema\'s parse, a function named for checking, a test of its kind', () => {
    expect(checksOf(lines(
      'export function create(user: User, body: unknown) { const order = OrderBody.parse(body); return save(user, order); }',
      'export const rename = async (id: string, input: unknown) => { assertName(input); return store.rename(id, input); };',
      "export function tag(value: unknown) { if (typeof value !== 'string') throw new Error('a tag is text'); return value; }",
      // handed on, stored, converted: nothing says what it may be
      'export function store_(body: unknown) { return db.insert(body); }',
      'export function count(n: string) { return parseInt(n, 10); }',
      'export class Orders { cancel(id: string, reason: unknown) { return ReasonBody.safeParse(reason); } }',
    ))).toEqual({ create: [{ parameter: 1 }], rename: [{ parameter: 1 }], tag: [{ parameter: 0 }], cancel: [{ parameter: 1 }] });
  });

  it('and, for an object of several values, the properties the checks are made through', () => {
    expect(checksOf(lines(
      'export function receive(input: Delivery) { verifySecret(input.secret); return Payload.parse(input.body); }',
      'export function accept({ secret, body }: Delivery) { const payload = Payload.parse(body); return [secret, payload]; }',
      'export function open(input: Delivery) { const { body } = input; return Payload.parse(body); }',
    ))).toEqual({
      receive: [{ parameter: 0, properties: ['secret', 'body'] }],
      accept: [{ parameter: 0, properties: ['body'] }],
      open: [{ parameter: 0, properties: ['body'] }],
    });
  });
});

describe('a handler that hands the body to a function of the project', () => {
  const SHOP = {
    'package.json': JSON.stringify({ name: 'shop', private: true, dependencies: { express: '^5.0.0', zod: '^4.0.0' } }),
    'src/server.ts': lines(
      "import express from 'express';",
      "import { createOrder, storeOrder, receive, relay } from './orders';",
      "import { Orders } from './service';",
      '',
      'const app = express();',
      'const orders = new Orders();',
      // the function checks its second parameter
      "app.post('/orders', async (req, res) => { res.json(await createOrder(req.user, req.body)); });",
      // the function stores what it is handed
      "app.post('/drafts', async (req, res) => { res.json(await storeOrder(req.body)); });",
      // handed in as a property: the function checks that property
      "app.post('/deliveries', async (req, res) => { res.json(await receive({ secret: req.get('x-secret'), body: req.body })); });",
      // handed in as a property the function does not check: it checks another
      "app.post('/notes', async (req, res) => { res.json(await receive({ secret: req.get('x-secret'), note: req.body })); });",
      // the function hands it on to one that checks: two calls from the handler
      "app.post('/relayed', async (req, res) => { res.json(await relay(req.body)); });",
      // a method of what the file made from a class of the project
      "app.put('/orders/:id', async (req, res) => { res.json(await orders.update(req.params.id, req.body)); });",
      // a part of the body, checked by what it is handed to
      "app.patch('/orders/:id/address', async (req, res) => { res.json(await orders.move(req.params.id, req.body.address)); });",
    ),
    'src/orders.ts': lines(
      "import { z } from 'zod';",
      '',
      'const OrderBody = z.object({ item: z.string(), quantity: z.number().int().positive() });',
      'const Payload = z.object({ event: z.string() });',
      '',
      'export async function createOrder(user: unknown, body: unknown) {',
      '  const order = OrderBody.parse(body);',
      '  return db.insert({ user, ...order });',
      '}',
      '',
      'export async function storeOrder(body: unknown) {',
      '  return db.insert(body);',
      '}',
      '',
      'export async function receive(input: { secret?: string; body?: unknown; note?: unknown }) {',
      "  if (input.secret !== process.env.DELIVERY_SECRET) throw new Error('refused');",
      '  const payload = Payload.parse(input.body);',
      '  return db.insert({ payload, note: input.note });',
      '}',
      '',
      'export async function relay(body: unknown) {',
      '  return createOrder(undefined, body);',
      '}',
      '',
      'declare const db: { insert(row: unknown): Promise<unknown> };',
    ),
    'src/service.ts': lines(
      "import { z } from 'zod';",
      '',
      'const Update = z.object({ quantity: z.number().int().positive() });',
      '',
      'export class Orders {',
      '  async update(id: string, body: unknown) {',
      '    const { quantity } = Update.parse(body);',
      '    return { id, quantity };',
      '  }',
      '',
      '  async move(id: string, address: unknown) {',
      "    if (typeof address !== 'string') throw new Error('an address is text');",
      '    return { id, address };',
      '  }',
      '}',
    ),
  };

  it('is not reported when the function checks what it is handed there, and is when it does not', async () => {
    const run = await analyzed(SHOP);
    expect(unchecked(run)).toEqual(['POST /drafts', 'POST /notes', 'POST /relayed']);
  });

  it('says what each handler hands its body to, and where in the arguments', async () => {
    const run = await analyzed(SHOP);
    const handed = Object.fromEntries(run.facts.endpoints.map((e) => [`${e.method} ${e.path}`, e.bodyHandedTo]));
    expect(handed).toMatchObject({
      'POST /orders': [{ to: 'createOrder', argument: 1 }],
      'POST /deliveries': [{ to: 'receive', argument: 0, property: 'body' }],
      'POST /notes': [{ to: 'receive', argument: 0, property: 'note' }],
      'PUT /orders/:id': [{ to: 'orders.update', argument: 1 }],
      'PATCH /orders/:id/address': [{ to: 'orders.move', argument: 1 }],
    });
  });

  it('is read the same in a route named by its file\'s place, through a name the framework defines', async () => {
    const run = await analyzed({
      'package.json': JSON.stringify({ name: 'board', private: true, devDependencies: { '@sveltejs/kit': '^2.0.0', zod: '^4.0.0' } }),
      'src/lib/server/reviews.ts': lines(
        "import { z } from 'zod';",
        'const Submission = z.object({ selection: z.string() });',
        'export async function submit(review: { id: string }, body: unknown) {',
        '  const parsed = Submission.safeParse(body);',
        "  if (!parsed.success) throw new Error('not a submission');",
        '  return { id: review.id, selection: parsed.data.selection };',
        '}',
        'export async function keep(review: { id: string }, body: unknown) {',
        '  return { id: review.id, body };',
        '}',
      ),
      'src/routes/api/reviews/[id]/submit/+server.ts': lines(
        "import { json } from '@sveltejs/kit';",
        "import { submit } from '$lib/server/reviews';",
        'export const POST = async ({ params, request }) => json(await submit({ id: params.id }, await request.json().catch(() => null)));',
      ),
      'src/routes/api/reviews/[id]/keep/+server.ts': lines(
        "import { json } from '@sveltejs/kit';",
        "import { keep } from '$lib/server/reviews';",
        'export const POST = async ({ params, request }) => json(await keep({ id: params.id }, await request.json()));',
      ),
    });
    expect(unchecked(run)).toEqual(['POST /api/reviews/[id]/keep']);
  });
});

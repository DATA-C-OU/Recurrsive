import Fastify from 'fastify';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { db } from './db.js';

const app = Fastify();
const Body = z.object({ name: z.string() });

// write endpoint that reads the body without validation → flagged
app.post('/users', async (req) => {
  const body = req.body as { name: string };
  return db.query(`select * from users where name = '${req.query.name}'`, [body.name]);
});

// validated by schema → not flagged
app.post('/items', { schema: { body: { type: 'object' } } }, async (req) => req.body);

// validated in handler → not flagged
app.put('/items/:id', async (req) => Body.parse(req.body));

// action endpoint without a body → not flagged
app.post('/items/:id/archive', async () => ({ ok: true, page: await loadTemplate() }));

// parameterised query with a placeholder index → not flagged
export async function list(params: unknown[]) {
  return db.query(`select * from items limit $${params.length + 1}`, [...params, 10]);
}

export async function fetchRates() {
  const slow = await fetch('https://rates.example.com/v1', { method: 'GET' }); // no timeout → flagged
  const fast = await fetch('https://rates.example.com/v2', { signal: AbortSignal.timeout(5000) }); // ok
  return [slow, fast];
}

export async function loadTemplate() {
  return readFileSync('template.html', 'utf8'); // sync I/O in async → flagged
}

export async function bestEffort() {
  try {
    await fetchRates();
  } catch {}
  try {
    await fetchRates();
  } catch {
    // ignored on purpose: rates are optional (commented → not flagged)
  }
}

export async function notifyAll(ids: string[]) {
  const results: unknown[] = [];
  for (const id of ids) {
    results.push(await fetch(`https://notify.example.com/${id}`, { signal: AbortSignal.timeout(1000) })); // flagged
  }
  let cursor = '';
  for (const id of ids) {
    cursor = String(await Promise.resolve(id + cursor)); // depends on previous → not flagged
  }
  for await (const id of ids) void id; // for-await → not flagged
  return [results, cursor];
}

export function run(code: string) {
  return eval(code); // dynamic eval → flagged
}

export const token = Math.random().toString(36); // insecure token → flagged

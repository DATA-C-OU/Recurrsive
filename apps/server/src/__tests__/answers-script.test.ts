/**
 * scripts/api-answers.mjs against a real server, which answers as it says,
 * and against one that does not: it names the field and never what is in it.
 */

import { execFile } from 'node:child_process';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../index.js';
import { ensureProjectRecord } from '../project-records.js';
import { signIn, TEST_PASSWORD } from './helpers/sign-in.js';

const SCRIPT = resolve(__dirname, '../../../../scripts/api-answers.mjs');

function held(server: string, user = 'answers-admin', password = TEST_PASSWORD): Promise<{ code: number; output: string }> {
  return new Promise((done) => {
    execFile(process.execPath, [SCRIPT, '--server', server], { env: { ...process.env, ANSWERS_USER: user, ANSWERS_PASSWORD: password } }, (err, stdout, stderr) => {
      done({ code: err && typeof err.code === 'number' ? err.code : err ? 1 : 0, output: `${stdout}${stderr}` });
    });
  });
}

describe('node scripts/api-answers.mjs', () => {
  let app: FastifyInstance;
  let url = '';
  beforeAll(async () => {
    app = await createServer({ logger: false, rateLimitMax: 0 });
    await signIn('admin', 'answers-admin');
    await ensureProjectRecord({ repository: 'https://example.com/kept.git', branch: null, analysedPath: '/nowhere/kept', name: 'Kept' });
    await app.listen({ port: 0, host: '127.0.0.1' });
    url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await app.close();
  });

  it('asks a server everything it reads, of each project, and finds it answers as it says', async () => {
    const { code, output } = await held(url);
    expect(output).toContain('Every answer is as the server describes it.');
    expect(Number(/^(\d+) answers read over 1 projects/.exec(output)?.[1])).toBeGreaterThan(50);
    expect(output, 'what it had nothing to ask with is named').toContain('/api/v1/webhooks/{id}/deliveries');
    expect(code).toBe(0);
  });

  it('says it could not ask when it could not', async () => {
    expect(await held(url, 'answers-admin', 'not-the-password')).toEqual({ code: 2, output: expect.stringContaining('the sign-in was refused with 401') });
  });

  it('names a field nobody described and one that is missing, and prints neither', async () => {
    const answers: Record<string, unknown> = {
      '/api/v1/openapi.json': { components: { schemas: { Person: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } }, required: ['id', 'name'] } } }, paths: { '/api/v1/people': { get: { responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Person' } } }, required: ['data'] } } } } } } }, '/api/v1/people/{id}': { get: { responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties: { data: { $ref: '#/components/schemas/Person' } }, required: ['data'] } } } } } } } } },
      '/api/v1/auth/login': { data: { token: 't' } }, '/api/v1/auth/logout': {}, '/api/v1/projects': { data: [] },
      '/api/v1/people': { data: [{ id: 'u1', password_hash: 's3cret-value' }] },
      '/api/v1/people/u1': { data: { id: 'u1', name: 'A person' } },
    };
    const other: Server = createHttpServer((request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answers[request.url ?? '']));
    });
    await new Promise<void>((listening) => { other.listen(0, '127.0.0.1', listening); });
    try {
      const { code, output } = await held(`http://127.0.0.1:${(other.address() as AddressInfo).port}`);
      expect(output).toContain('2 answers read over 0 projects, by status: 200 × 2');
      expect(output).toContain('GET /api/v1/people 200:\n  data[].name is not there\n  data[].password_hash is not described');
      expect(output).not.toContain('s3cret');
      expect(output).not.toContain('/api/v1/people/{id} 200');
      expect(code).toBe(1);
    } finally {
      other.close();
    }
  });
});

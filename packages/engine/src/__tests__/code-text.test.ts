/**
 * A rule that asks what code does reads the code. What a string, a template,
 * a regular expression, a JSX text or a comment says is not a call, a read
 * or a check: `Math.random(` inside a pattern generates no token, a comment
 * that names `getUser()` signs nobody in. Found on this repository, where the
 * rule for tokens made with Math.random() flagged the function that looks
 * for them (its pattern names the call).
 *
 * One reader does this for every such rule (`codeText` in the TypeScript
 * extractor, its Python reading in the Python one), so each rule that uses
 * it is held to it here, with the real case beside the one that only says it.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';
import { extractPython } from '../extract/python.js';
import { placedRoutes } from '../extract/placed-routes.js';

/** The routes a file's place names: a Next.js route file's are joined from what the file offers. */
const placed = (file: string, source: string) => {
  const facts = extractTypeScript(file, source);
  return placedRoutes(facts.routeModules, facts.routeConfigs, facts.imports, { files: [file], packageDirOf: () => undefined });
};

const lineOf = (source: string, marker: string): number => source.split('\n').findIndex((l) => l.includes(marker)) + 1;

describe('TypeScript: what is said is not what is done', () => {
  it('a token is made with Math.random() only where the call is code', () => {
    const source = [
      'const tokenPattern = /Math\\.random\\s*\\(/ // a pattern that names the call',
      "const secretNote = 'made with Math.random() upstream' // a string that names it",
      'const sessionToken = `Math.random() ${Date.now()}` // a template that names it',
      'const apiToken = /* Math.random() was here */ crypto.randomUUID() // a comment that names it',
      'const findsWeakSecret = (text: string) => /Math\\.random\\(/.test(text) // a function that looks for it',
      'const resetToken = Math.random().toString(36) // the call itself',
      'const link = "http://example.com"; const inviteToken = Math.random() // after a string holding //',
      'const cut = /\\/\\//; const otpSecret = Math.random() // after a pattern holding //',
    ].join('\n');
    const flagged = extractTypeScript('src/tokens.ts', source).dangerous.filter((d) => d.kind === 'insecure_random_token').map((d) => d.loc.line);
    expect(flagged).toEqual([
      lineOf(source, 'the call itself'),
      lineOf(source, 'after a string holding //'),
      lineOf(source, 'after a pattern holding //'),
    ]);
  });

  it('JSX text is text: code after it on the line is still read', () => {
    const source = [
      'export const Note = () => <p>Never use Math.random() for a token: see http://example.com</p>; export const csrfToken = Math.random()',
    ].join('\n');
    const flagged = extractTypeScript('src/note.tsx', source).dangerous.filter((d) => d.kind === 'insecure_random_token');
    expect(flagged).toHaveLength(1);
    expect(flagged[0]!.snippet).toContain('csrfToken');
  });

  it('a function is signed in when it asks who the user is, not when a comment says someone did', () => {
    const source = [
      "import { createClient } from '@supabase/supabase-js'",
      'const admin = createClient(process.env.URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)',
      'export async function said(request: Request) {',
      '  // getUser() already ran in the middleware',
      '  const { id } = await request.json()',
      "  return admin.from('files').delete().eq('id', id) // said only",
      '}',
      'export async function asked(request: Request) {',
      '  const user = await getUser()',
      '  const { id } = await request.json()',
      "  return admin.from('files').delete().eq('id', id).eq('user_id', user.id) // asked",
      '}',
      'declare function getUser(): Promise<{ id: string }>',
    ].join('\n');
    const queries = extractTypeScript('app/api/files/route.ts', source).dangerous.filter((d) => d.kind === 'privileged_query');
    const at = (marker: string) => queries.find((q) => q.loc.line === lineOf(source, `// ${marker}`));
    expect(at('said only')).toMatchObject({ signedIn: false, scopedToUser: false });
    expect(at('asked')).toMatchObject({ signedIn: true, scopedToUser: true });
  });

  it("a URL the request chose is guarded by a check in the code, not by a note about one", () => {
    const source = [
      'export async function noted(request: Request) {',
      '  const { url } = await request.json()',
      '  // TODO: assertPublicUrl(url) and an allowlist, to stop ssrf',
      '  return fetch(url) // noted',
      '}',
      'export async function checked(request: Request) {',
      '  const { url } = await request.json()',
      '  assertPublicUrl(url)',
      '  return fetch(url) // checked',
      '}',
      'declare function assertPublicUrl(url: string): void',
    ].join('\n');
    const outbound = extractTypeScript('app/api/fetch/route.ts', source).outbound;
    const at = (marker: string) => outbound.find((o) => o.loc.line === lineOf(source, `// ${marker}`));
    expect(at('noted')).toMatchObject({ targetFromInput: true });
    expect(at('noted')?.targetGuarded).toBeUndefined();
    expect(at('checked')).toMatchObject({ targetFromInput: true, targetGuarded: true });
  });

  it('a route reads and validates its body where its code does', () => {
    const source = [
      "import express from 'express'",
      'const app = express()',
      "app.post('/said', (req, res) => {",
      "  // schema.parse(req.body) comes later; 'req.body' is not read yet",
      "  res.json({ note: 'validate(req.body) is planned' })",
      '})',
      "app.post('/done', (req, res) => {",
      '  res.json(schema.parse(req.body))',
      '})',
      'declare const schema: { parse(x: unknown): unknown }',
    ].join('\n');
    const endpoints = extractTypeScript('src/server.ts', source).endpoints;
    expect(endpoints.find((e) => e.path === '/said')).toMatchObject({ hasValidation: false, readsBody: 'absent' });
    expect(endpoints.find((e) => e.path === '/done')).toMatchObject({ hasValidation: true, readsBody: 'present' });
  });

  it('a Next.js route file is read the same way', () => {
    const said = [
      '// This route will call schema.parse(await request.json()) once the schema exists',
      'export async function POST() {',
      "  return Response.json({ hint: 'send request.json() as the body' })",
      '}',
    ].join('\n');
    const done = [
      'export async function POST(request: Request) {',
      '  return Response.json(schema.parse(await request.json()))',
      '}',
      'declare const schema: { parse(x: unknown): unknown }',
    ].join('\n');
    expect(placed('app/api/items/route.ts', said)[0]).toMatchObject({ hasValidation: false, readsBody: 'absent' });
    expect(placed('app/api/items/route.ts', done)[0]).toMatchObject({ hasValidation: true, readsBody: 'present' });
  });

  it('a name holds request input when code reads the request, not when a comment or a pattern names it', () => {
    const source = [
      'export async function handler(req: { query: { id: string } }, db: { query(sql: string): unknown }) {',
      '  const fixed = lookup(/* req.query.id */ 7)',
      '  const shape = /req\\.query\\.id/.source',
      '  const chosen = req.query.id',
      '  db.query(`select * from t where a = ${fixed}`) // fixed',
      '  db.query(`select * from t where a = ${shape}`) // shape',
      '  db.query(`select * from t where a = ${chosen}`) // chosen',
      '}',
      'declare function lookup(n: number): string',
    ].join('\n');
    const sql = extractTypeScript('src/handler.ts', source).dangerous.filter((d) => d.kind === 'sql_interpolation');
    const at = (marker: string) => sql.find((d) => d.loc.line === lineOf(source, `// ${marker}`));
    expect(at('fixed')?.inputDerived).toBe(false);
    expect(at('shape')?.inputDerived).toBe(false);
    expect(at('chosen')?.inputDerived).toBe(true);
  });

  it("a model's answer is validated by code and by the values the call is written with, never by a comment", () => {
    const source = [
      "import Anthropic from '@anthropic-ai/sdk'",
      'const client = new Anthropic()',
      'export async function said(prompt: string) {',
      '  // TODO: validate(answer) against a schema; read res.usage for the cost',
      "  const res = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 100, messages: [{ role: 'user', content: prompt }] })",
      '  return JSON.parse(res.content[0].text)',
      '}',
      'export async function written(prompt: string) {',
      "  const res = await client.messages.create({ model: 'claude-opus-5-5', max_tokens: 100, messages: [{ role: 'user', content: prompt }], output_config: { format: { type: 'json_schema', schema: {} } } })",
      "  return [JSON.parse(res.content[0].text), res['usage']['input_tokens']]",
      '}',
    ].join('\n');
    const calls = extractTypeScript('src/ask.ts', source).llmCalls;
    const of = (name: string) => calls.find((c) => c.enclosingSymbol?.endsWith(name));
    expect(of('said')).toMatchObject({ schemaValidated: false, unvalidatedJsonParse: true, readsUsage: false });
    expect(of('written')).toMatchObject({ schemaValidated: true, unvalidatedJsonParse: false, readsUsage: true });
  });

  it('a script that starts with #! is read from its second line', () => {
    const source = ['#!/usr/bin/env node', 'const nonce = Math.random()'].join('\n');
    expect(extractTypeScript('bin/run.js', source).dangerous.filter((d) => d.kind === 'insecure_random_token')).toHaveLength(1);
  });
});

describe('Python: what is said is not what is done', () => {
  it('a route reads its body where its code does, not where a docstring or a comment says so', () => {
    const source = [
      'from flask import Flask, request',
      'app = Flask(__name__)',
      '@app.route("/said", methods=["POST"])',
      'def said():',
      '    """Reads request.json once the client sends one."""',
      '    # request.get_json() and validate(schema) come later',
      '    return "request.form is ignored"',
      '@app.route("/done", methods=["POST"])',
      'def done():',
      '    return validate(request.get_json())',
    ].join('\n');
    const endpoints = extractPython('app/main.py', source).endpoints;
    expect(endpoints.find((e) => e.path === '/said')).toMatchObject({ readsBody: 'absent', hasValidation: false });
    expect(endpoints.find((e) => e.path === '/done')).toMatchObject({ readsBody: 'present', hasValidation: true });
  });

  it("a model's answer is validated by code and by the values it is written with, never by a comment", () => {
    const source = [
      'import json',
      'import anthropic',
      'client = anthropic.Anthropic()',
      'def said(prompt):',
      '    # Answer.model_validate(...) is planned; res.usage is not read',
      '    res = client.messages.create(model="claude-opus-5-5", max_tokens=100, messages=[{"role": "user", "content": prompt}])',
      '    return json.loads(res.content[0].text)',
      'def written(prompt):',
      '    res = client.messages.create(model="claude-opus-5-5", max_tokens=100, messages=[{"role": "user", "content": prompt}])',
      '    # json.loads(...) was removed',
      '    return res.to_dict()["usage"]["input_tokens"]',
    ].join('\n');
    const calls = extractPython('app/ask.py', source).llmCalls;
    const of = (name: string) => calls.find((c) => c.enclosingSymbol?.endsWith(name));
    expect(of('said')).toMatchObject({ schemaValidated: false, unvalidatedJsonParse: true, readsUsage: false });
    expect(of('written')).toMatchObject({ unvalidatedJsonParse: false, readsUsage: true });
  });

  it('text that is not ASCII before the code does not shift what is blanked', () => {
    const source = [
      'from flask import Flask, request',
      'app = Flask(__name__)',
      '@app.route("/é", methods=["POST"])',
      'def done():',
      '    """Café ☕ — résumé."""',
      '    return request.get_json()  # naïve',
    ].join('\n');
    expect(extractPython('app/main.py', source).endpoints[0]).toMatchObject({ readsBody: 'present' });
  });
});

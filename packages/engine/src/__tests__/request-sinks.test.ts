/**
 * Request data followed to where it does harm: the URL a server fetches
 * (server-side request forgery) and the arguments of a query through a
 * client that bypasses row-level security (one account reading or changing
 * another's rows). Taint flows through variables, destructuring, loops,
 * array pushes and callbacks; a number, a flag or a choice among literals
 * carries none of the input's text. Found by an audit of a public chat
 * application, whose problems of these two kinds the rules did not see.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';

const extract = (source: string) => extractTypeScript('app/api/tools/route.ts', source);
const lineOf = (source: string, marker: string): number => source.split('\n').findIndex((l) => l.includes(marker)) + 1;

describe('a server fetching a URL the request chose', () => {
  const source = [
    'export async function POST(request: Request) {',
    '  const json = await request.json()',
    '  const { tools } = json as { tools: Array<{ url: string; path: string }> }',
    '  const details: Array<{ url: string }> = []',
    '  for (const tool of tools) details.push({ url: tool.url })',
    '  for (const d of details) await fetch(d.url + "/run") // through a loop and a push',
    '  await Promise.all(tools.map((t) => fetch(`${t.url}${t.path}`))) // through a callback',
    '}',
    'export async function GET(request: Request) {',
    "  const target = new URL(request.url).searchParams.get('u')!",
    "  if (!ALLOWED_HOSTS.has(new URL(target).hostname)) throw new Error('not allowed')",
    '  return fetch(target) // its host is checked first',
    '}',
    'export async function PUT(request: Request) {',
    '  const { id, page } = await request.json()',
    '  await fetch(`https://api.example.com/items/${id}`) // the host is written: the request picks a path only',
    '  return fetch(SERVICE + "/list?page=" + Number(page)) // a number carries no text',
    '}',
    'declare const ALLOWED_HOSTS: Set<string>; declare const SERVICE: string;',
  ].join('\n');
  const outbound = extract(source).outbound;
  const at = (marker: string) => outbound.find((o) => o.loc.line === lineOf(source, marker));

  it('follows the request to the URL through destructuring, a loop, a push and a callback', () => {
    expect(at('through a loop')).toMatchObject({ targetFromInput: true });
    expect(at('through a loop')?.targetGuarded).toBeUndefined();
    expect(at('through a callback')).toMatchObject({ targetFromInput: true });
  });

  it('sees a check of the host, a host written in the URL, and a value reduced to a number', () => {
    expect(at('its host is checked')).toMatchObject({ targetFromInput: true, targetGuarded: true });
    expect(at('the host is written')?.targetFromInput).toBeUndefined();
    expect(at('a number carries')?.targetFromInput).toBeUndefined();
  });
});

describe('request data in a query that bypasses row-level security', () => {
  const source = [
    "import { createClient } from '@supabase/supabase-js'",
    'declare function getServerProfile(): Promise<{ user_id: string }>',
    'export async function POST(request: Request) {',
    '  const { fileIds } = await request.json()',
    '  const admin = createClient(process.env.URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)',
    '  const profile = await getServerProfile()',
    "  await admin.rpc('match_items', { file_ids: fileIds }) // signed in, rows not tied",
    "  await admin.from('files').select('*').eq('user_id', profile.user_id).in('id', fileIds) // tied to the user",
    "  const rows = fileIds.map((id: string) => ({ file_id: id, user_id: profile.user_id }))",
    "  await admin.from('items').upsert(rows) // rows that merely carry the user's id",
    '}',
    'export async function GET(request: Request) {',
    "  const userId = new URL(request.url).searchParams.get('id')",
    '  const admin = createClient(process.env.URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)',
    "  const anon = createClient(process.env.URL!, process.env.SUPABASE_ANON_KEY!)",
    "  await anon.from('profiles').select('username').eq('user_id', userId) // row-level security applies",
    "  return admin.from('profiles').select('username').eq('user_id', userId) // no sign-in",
    '}',
  ].join('\n');
  const queries = extract(source).dangerous.filter((d) => d.kind === 'privileged_query');
  const at = (marker: string) => queries.find((q) => q.loc.line === lineOf(source, marker));

  it('records each query through the privileged client, once, with where its arguments come from', () => {
    expect(queries).toHaveLength(4); // the anon client's query is not one
    expect(at('signed in, rows not tied')).toMatchObject({ inputDerived: true, signedIn: true, scopedToUser: false });
    expect(at('signed in, rows not tied')?.ownershipChecked).toBeUndefined(); // nothing before it ties the rows to the user
    expect(at('tied to the user')).toMatchObject({ inputDerived: true, signedIn: true, scopedToUser: true });
    expect(at('merely carry')).toMatchObject({ inputDerived: true, scopedToUser: false, ownershipChecked: true }); // after a query tied to the user
    expect(at('no sign-in')).toMatchObject({ inputDerived: true, signedIn: false, scopedToUser: false });
    expect(at('no sign-in')?.ownershipChecked).toBeUndefined();
  });
});

describe('an ownership check', () => {
  // Found on re-reading what the rule flagged: a route that fetches a row by a request's id with the
  // privileged client, then compares its owner with the signed-in user and refuses, was reported
  const source = [
    "import { createClient } from '@supabase/supabase-js'",
    'declare function getServerProfile(): Promise<{ user_id: string; role: string }>',
    'const admin = createClient(process.env.URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)',
    'export async function POST(req: Request) {',
    '  const profile = await getServerProfile()',
    "  const fileId = (await req.formData()).get('file_id') as string",
    "  const { data: file } = await admin.from('files').select('*').eq('id', fileId).single() // fetched, then its owner compared",
    "  if (file.user_id !== profile.user_id) throw new Error('Unauthorized')",
    "  await admin.from('files').update({ tokens: 1 }).eq('id', fileId) // after the comparison",
    '  await Promise.all([1].map(async () => {',
    "    await admin.from('file_items').delete().eq('file_id', fileId) // in a closure of the function that checks",
    '  }))',
    '}',
    'export async function DELETE(req: Request) {',
    '  const user = await getServerProfile()',
    "  if (user.role !== 'admin') return new Response(null, { status: 403 })",
    '  const { id } = await req.json()',
    "  await admin.from('accounts').delete().eq('id', id) // a role decides",
    '}',
    'export async function PUT(req: Request) {',
    '  const profile = await getServerProfile()',
    '  const { fileId, text } = await req.json()',
    "  if (profile.user_id) console.log('signed in')",
    "  await admin.from('file_items').upsert({ file_id: fileId, text }) // signed in, but nothing compares or ties",
    '}',
  ].join('\n');
  const queries = extract(source).dangerous.filter((d) => d.kind === 'privileged_query');
  const at = (marker: string) => queries.find((q) => q.loc.line === lineOf(source, marker));

  it('covers every privileged query of a function that compares with the signed-in identity, wherever the comparison stands', () => {
    expect(at('fetched, then its owner compared')).toMatchObject({ inputDerived: true, scopedToUser: false, ownershipChecked: true });
    expect(at('after the comparison')).toMatchObject({ ownershipChecked: true });
    expect(at('in a closure of the function')).toMatchObject({ ownershipChecked: true });
    expect(at('a role decides')).toMatchObject({ ownershipChecked: true });
  });

  it('is not a sign-in alone: a function that only asks who is signed in checks nothing about the rows', () => {
    expect(at('signed in, but nothing compares')).toMatchObject({ inputDerived: true, signedIn: true, scopedToUser: false });
    expect(at('signed in, but nothing compares')?.ownershipChecked).toBeUndefined();
  });
});

describe('taint that carries none of the input\'s text', () => {
  it('leaves SQL built from a choice among literal fragments', () => {
    const source = [
      'export async function list(req: { query: { by?: string; order?: string } }, client: { query(s: string, v?: unknown[]): Promise<unknown> }) {',
      "  const where = req.query.by === 'email' ? ' and email = $1' : req.query.by ? ' and id = $1' : ''",
      '  await client.query(`select * from members where true${where}`, [req.query.by]) // a choice among literals',
      '  const order = req.query.order',
      '  await client.query(`select * from members order by ${order}`) // the input itself',
      '}',
    ].join('\n');
    const sql = extractTypeScript('src/members.ts', source).dangerous.filter((d) => d.kind === 'sql_interpolation');
    expect(sql.map((d) => [d.loc.line, d.inputDerived])).toEqual([[lineOf(source, 'a choice among'), false], [lineOf(source, 'the input itself'), true]]);
  });
});

#!/usr/bin/env node
/**
 * Check every API call the dashboard makes against the server's
 * OpenAPI document (generated from its registered routes).
 *
 *   node scripts/check-api-contract.mjs [openapi-url-or-file]
 *   (default http://localhost:3000/api/v1/openapi.json, or $OPENAPI)
 *
 * It finds every string or template literal starting with `/api/v1/` in
 * src/ (tests and the generic proxy route excluded), works out the HTTP
 * method from the enclosing call's `method:` option (GET otherwise; POST for
 * the credential-exchange route handlers), turns `${...}` segments into
 * parameters, drops query strings, and matches the result to an operation.
 * Exits 1 when a call has no matching operation.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCT } from '../../../packages/core/src/product.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const SKIP = [/__tests__/, /app\/api\/v1\/\[\.\.\.path\]/];
const source = process.argv[2] ?? process.env[PRODUCT.setting('OPENAPI')] ?? 'http://localhost:3000/api/v1/openapi.json';

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return walk(p);
    return /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

/** Index of the parenthesis that closes the call opened at `open`. */
function matchParen(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return text.length;
}

/** `/api/v1/findings/${seg(id)}${query(...)}` → `/api/v1/findings/{param}` */
function normalize(literal) {
  let p = literal.replace(/\$\{\s*query\([^}]*\}\s*\)?\}?$/, '');
  p = p.replace(/\$\{query\(\{[^`]*$/, '');
  p = p.split('?')[0];
  return p
    .split('/')
    .map((s) => (s.includes('${') ? '{param}' : s))
    .join('/')
    .replace(/\/$/, '');
}

function extractCalls(file) {
  const text = readFileSync(file, 'utf8');
  const calls = [];
  const re = /(['"`])(\/api\/v1\/(?:(?!\1)[^\n])*)\1/g;
  for (let m; (m = re.exec(text)); ) {
    const literal = m[2];
    // The bare prefix (a test such as path.startsWith('/api/v1/')) is not a call
    if (literal === '/api/v1/') continue;
    // Skip prose in comments: a literal inside a // or /** line.
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    const linePrefix = text.slice(lineStart, m.index).trim();
    if (linePrefix.startsWith('*') || linePrefix.startsWith('//') || linePrefix.startsWith('/*')) continue;

    let method = 'GET';
    const before = text.slice(0, m.index);
    const callOpen = before.lastIndexOf('(');
    // The literal must be an argument of that call: only plain identifiers may precede it.
    if (callOpen >= 0 && /^[\s\w$.,]*(`\$\{[^}]*\})?$/.test(before.slice(callOpen + 1))) {
      const callee = before.slice(0, callOpen).match(/([A-Za-z_$][\w$]*)\s*$/)?.[1] ?? '';
      const args = text.slice(callOpen, matchParen(text, callOpen) + 1);
      const explicit = args.match(/method:\s*['"](\w+)['"]/);
      if (explicit) method = explicit[1].toUpperCase();
      else if (callee === 'exchangeCredentials') method = 'POST';
    }
    calls.push({ file: relative(ROOT, file), line: text.slice(0, m.index).split('\n').length, method, raw: literal, path: normalize(literal) });
  }
  return calls;
}

async function loadSpec() {
  if (/^https?:/.test(source)) {
    const res = await fetch(source);
    if (!res.ok) throw new Error(`GET ${source} → ${res.status}`);
    return res.json();
  }
  return JSON.parse(readFileSync(source, 'utf8'));
}

function matches(templatePath, clientPath) {
  const a = templatePath.split('/');
  const b = clientPath.split('/');
  if (a.length !== b.length) return false;
  // A template parameter matches anything; a client parameter only matches a template parameter.
  return a.every((seg, i) => seg === b[i] || /^\{.+\}$/.test(seg));
}

const spec = await loadSpec();
const operations = Object.entries(spec.paths).flatMap(([path, ops]) =>
  Object.entries(ops).map(([method, op]) => ({ path, method: method.toUpperCase(), role: op['x-required-role'] ?? '?' })),
);

const files = walk(SRC).filter((f) => !SKIP.some((r) => r.test(f)));
const calls = files.flatMap(extractCalls);
const unique = new Map();
for (const c of calls) {
  const key = `${c.method} ${c.path}`;
  if (!unique.has(key)) unique.set(key, { ...c, sites: [] });
  unique.get(key).sites.push(`${c.file}:${c.line}`);
}

let missing = 0;
const rows = [...unique.values()].sort((x, y) => x.path.localeCompare(y.path) || x.method.localeCompare(y.method));
const paramCount = (p) => p.split('/').filter((s) => /^\{.+\}$/.test(s)).length;
for (const c of rows) {
  // Prefer the most literal operation (`/findings/summary` over `/findings/{id}`).
  const op = operations
    .filter((o) => o.method === c.method && matches(o.path, c.path))
    .sort((x, y) => paramCount(x.path) - paramCount(y.path))[0];
  if (op) {
    console.log(`ok       ${c.method.padEnd(6)} ${op.path}  (${op.role})`);
  } else {
    missing++;
    console.log(`MISSING  ${c.method.padEnd(6)} ${c.path}  ← ${c.sites.join(', ')}`);
  }
}
console.log(`\n${rows.length} distinct calls from ${calls.length} call sites; ${missing} without a matching operation (spec: ${operations.length} operations).`);
process.exit(missing > 0 ? 1 : 0);

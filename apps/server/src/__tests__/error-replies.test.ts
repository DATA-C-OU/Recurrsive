/**
 * A server error never hands its detail to the client: a 5xx reply body
 * carries no caught error's message (a file path, a SQL statement, a
 * provider's answer, a stack). A route that catches an unexpected error
 * answers through `sendInternalError`, which logs the detail under the
 * request's id and tells the client that id.
 *
 * The guard reads every source file of the server from its syntax tree:
 * each `.send(...)` of a reply whose status is 500 or more (or computed) is
 * refused when its body uses a `catch` clause's error, directly or through a
 * variable made from it. A 5xx other than 500 may say an error's message only
 * inside `if (err instanceof SomeError)`: an error class the server throws
 * with a message written for whoever reads it (a configuration error naming
 * the variable to set). A 500 never may.
 */

import { describe, it, expect, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import Fastify from 'fastify';
import ts from 'typescript';
import { registerErrorHandler, sendInternalError } from '../middleware/error-handler.js';

const SRC = resolve(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sources(full);
    return name.endsWith('.ts') && !name.endsWith('.d.ts') ? [full] : [];
  });
}

/** The status a reply chain sets before `.send`: a number, 'computed' when not a literal, or null when none. */
function statusOf(chain: ts.Expression): number | 'computed' | null {
  let node: ts.Expression = chain;
  while (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const name = node.expression.name.text;
    if ((name === 'status' || name === 'code') && node.arguments.length === 1) {
      const arg = node.arguments[0]!;
      return ts.isNumericLiteral(arg) ? Number(arg.text) : 'computed';
    }
    node = node.expression.expression;
  }
  return null;
}

/** Names a node mentions. */
function identifiers(node: ts.Node, out = new Set<string>()): Set<string> {
  if (ts.isIdentifier(node)) out.add(node.text);
  node.forEachChild((child) => void identifiers(child, out));
  return out;
}

function isWithin(node: ts.Node, container: ts.Node): boolean {
  return node.getStart() >= container.getStart() && node.getEnd() <= container.getEnd();
}

interface Violation { file: string; line: number; text: string }

/** Every 5xx reply whose body uses a caught error, in one parsed file. */
function violationsIn(sf: ts.SourceFile): Violation[] {
  const out: Violation[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'send' && node.arguments.length > 0) {
      const status = statusOf(node.expression.expression);
      if (status !== null && (status === 'computed' || status >= 500)) {
        // The errors caught around this reply, and the variables made from them in their catch blocks
        const caught = new Set<string>();
        const narrowed = new Set<string>();
        for (let up: ts.Node | undefined = node.parent; up; up = up.parent) {
          if (ts.isCatchClause(up) && up.variableDeclaration && ts.isIdentifier(up.variableDeclaration.name)) {
            caught.add(up.variableDeclaration.name.text);
            const derive = (n: ts.Node): void => {
              if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && [...identifiers(n.initializer)].some((i) => caught.has(i))) caught.add(n.name.text);
              n.forEachChild(derive);
            };
            derive(up.block);
          }
          // `if (err instanceof SomeError) …`: inside its then-branch the error is one written to be read
          if (ts.isIfStatement(up) && ts.isBinaryExpression(up.expression) && up.expression.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword
            && ts.isIdentifier(up.expression.left) && isWithin(node, up.thenStatement)) narrowed.add(up.expression.left.text);
        }
        const used = [...identifiers(node.arguments[0]!)].filter((i) => caught.has(i));
        const allowed = status !== 500 && used.every((i) => narrowed.has(i));
        if (used.length > 0 && !allowed) {
          out.push({ file: relative(SRC, sf.fileName), line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: node.getText().replace(/\s+/g, ' ').slice(0, 160) });
        }
      }
    }
    node.forEachChild(visit);
  };
  visit(sf);
  return out;
}

const parse = (file: string, code: string) => ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);

describe('a 500 on a real Fastify instance', () => {
  it('answers what failed and the request id, and logs the detail with the credentials in its address redacted', async () => {
    const app = Fastify({ logger: false });
    registerErrorHandler(app);
    app.post<{ Params: { token: string } }>('/api/v1/invites/:token/accept', async (request, reply) => {
      try {
        throw new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed: users.email at /srv/data/recurrsive.db');
      } catch (err) {
        return sendInternalError(request, reply, err, 'Failed to create the invited user');
      }
    });
    app.get<{ Params: { token: string } }>('/api/v1/invites/:token/validate', async () => {
      throw new Error('connection to postgresql://app:hunter2@db/recurrsive refused');
    });
    await app.ready();
    const lines: string[] = [];
    const spies = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' '))));
    try {
      const token = 'invite-token-0123456789abcdef';
      const caught = await app.inject({ method: 'POST', url: `/api/v1/invites/${token}/accept` });
      expect(caught.statusCode).toBe(500);
      expect(caught.json()).toEqual({
        error: 'Internal Server Error', statusCode: 500, requestId: caught.json().requestId,
        message: `Failed to create the invited user. The details are in the server log under request ${caught.json().requestId}.`,
      });
      const thrown = await app.inject({ method: 'GET', url: `/api/v1/invites/${token}/validate` });
      expect(thrown.statusCode).toBe(500);
      expect(thrown.body).not.toContain('hunter2');
      const log = lines.join('\n');
      expect(log).toContain('UNIQUE constraint failed'); // the detail is where an operator looks
      expect(log).toContain(caught.json().requestId);
      expect(log).not.toContain(token);
    } finally {
      for (const s of spies) s.mockRestore();
      await app.close();
    }
  });
});

describe('server errors in replies', () => {
  it('no 5xx reply body carries a caught error\'s message (500: never; another 5xx: only an error class written to be read)', () => {
    const files = sources(SRC);
    expect(files.length).toBeGreaterThan(40);
    expect(files.flatMap((f) => violationsIn(parse(f, readFileSync(f, 'utf8'))))).toEqual([]);
  });

  it('the guard finds what it is for, in every form it takes', () => {
    const leaks = (code: string): number => violationsIn(parse(join(SRC, 'probe.ts'), code)).length;
    expect(leaks('try { x(); } catch (err) { return reply.status(500).send({ error: "x", message: err.message }); }')).toBe(1);
    expect(leaks('try { x(); } catch (e) { const message = e instanceof Error ? e.message : String(e); return reply.code(500).send({ message }); }')).toBe(1);
    expect(leaks('try { x(); } catch (err) { return reply.status(502).send({ message: String(err) }); }')).toBe(1);
    expect(leaks('try { x(); } catch (err) { return reply.status(err.statusCode).header("a", "b").send({ message: err.message }); }')).toBe(1);
    expect(leaks('try { x(); } catch (err) { return reply.status(500).send(err); }')).toBe(1);
    expect(leaks('try { x(); } catch (err) { if (err instanceof ConfigError) return reply.status(500).send({ message: err.message }); throw err; }')).toBe(1);
    // what is allowed: a narrowed configuration error on a 503, a client error, the helper
    expect(leaks('try { x(); } catch (err) { if (err instanceof ConfigError) return reply.status(503).send({ message: err.message }); throw err; }')).toBe(0);
    expect(leaks('try { x(); } catch (err) { return reply.status(400).send({ message: err.message }); }')).toBe(0);
    expect(leaks('try { x(); } catch (err) { return sendInternalError(request, reply, err, "Failed to x"); }')).toBe(0);
  });
});

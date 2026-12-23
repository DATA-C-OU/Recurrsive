/** How the statements of TypeScript and JavaScript branch, for ./held.ts: where each part opens, what is known in it, and where it goes on to. */

import ts from 'typescript';
import type { Check } from './conditions.js';
import type { Leaves, Statements } from './held.js';
import { chainText } from './ts-syntax.js';

/** Functions that never come back: they throw, or end the process. Frameworks' own, and names that say so. */
const NEVER_RETURNS = /^(notFound|redirect|permanentRedirect|unauthorized|forbidden|error|process\.exit)$|^(throw|fail|abort|reject|bail|die)([A-Z_]|$)/;

const RETURNS: ReadonlySet<Leaves> = new Set<Leaves>(['returns']);
const LOOPS: ReadonlySet<Leaves> = new Set<Leaves>(['breaks', 'continues']);
const SWITCHES: ReadonlySet<Leaves> = new Set<Leaves>(['breaks']);

/** Where the end of a statement goes when what follows it does not run. A branch in it that leaves has said so itself. */
function leavesBy(statement: ts.Node | undefined): Leaves | undefined {
  if (!statement) return undefined;
  switch (statement.kind) {
    case ts.SyntaxKind.Block:
    case ts.SyntaxKind.CaseClause:
    case ts.SyntaxKind.DefaultClause: {
      const { statements } = statement as ts.Block | ts.CaseOrDefaultClause;
      return leavesBy(statements[statements.length - 1]);
    }
    case ts.SyntaxKind.ReturnStatement:
      return 'returns';
    case ts.SyntaxKind.ThrowStatement:
      return 'throws';
    case ts.SyntaxKind.BreakStatement:
      return 'breaks';
    case ts.SyntaxKind.ContinueStatement:
      return 'continues';
    case ts.SyntaxKind.ExpressionStatement: {
      const call = (statement as ts.ExpressionStatement).expression;
      return ts.isCallExpression(call) && NEVER_RETURNS.test(chainText(call.expression) ?? '') ? 'throws' : undefined;
    }
    default:
      return undefined;
  }
}

export interface Known {
  /** What a condition says where it was true, or false. */
  when(condition: ts.Expression, is: boolean): ReadonlyArray<Check<ts.Expression>>;
  /** What checks say holds from here on. */
  know(checks: ReadonlyArray<Check<ts.Expression>>): void;
  /** A round of a loop starts; and the loop is over, having gone through all it was given. */
  roundStarts(loop: ts.IterationStatement): void;
  roundEnds(loop: ts.IterationStatement): (() => void) | undefined;
}

const hasBody = (n: ts.Node): boolean => ts.isFunctionLike(n) && 'body' in n && n.body !== undefined;

export class TsFlow {
  constructor(private readonly held: Statements, private readonly known: Known) {}

  /** A node is entered: it starts the part it is of the statement around it, then opens what it is itself. */
  enter(n: ts.Node): void {
    if (n.parent) this.partStarts(n, n.parent);
    if (ts.isIfStatement(n) || ts.isTryStatement(n)) this.held.opens();
    else if (ts.isSwitchStatement(n)) this.held.opens(SWITCHES);
    else if (hasBody(n)) {
      this.held.opens(RETURNS);
      this.held.part();
    }
  }

  leave(n: ts.Node): void {
    if (ts.isIfStatement(n)) {
      if (!n.elseStatement) this.held.orNone(() => this.known.know(this.known.when(n.expression, false)));
      this.held.closes();
    } else if (ts.isTryStatement(n)) {
      if (!n.finallyBlock) this.held.closes();
    } else if (ts.isSwitchStatement(n)) {
      if (!n.caseBlock.clauses.some(ts.isDefaultClause)) this.held.orNone();
      this.held.closes();
    } else if (hasBody(n)) {
      this.held.partEnds();
      this.held.orNone();
      this.held.closes();
    }
    if (n.parent) this.partEnds(n, n.parent);
  }

  private partStarts(n: ts.Node, p: ts.Node): void {
    if (ts.isIfStatement(p)) {
      if (n === p.expression) return;
      this.held.part();
      this.known.know(this.known.when(p.expression, n === p.thenStatement));
    } else if (ts.isIterationStatement(p, false)) {
      if (n === p.statement) this.loopStarts(p);
    } else if (ts.isTryStatement(p)) {
      if (n === p.finallyBlock) this.held.closes();
      else this.held.part(n === p.tryBlock ? undefined : 'any of the first');
    } else if (ts.isCaseOrDefaultClause(n)) this.held.part('the one before');
    else this.guardStarts(n, p);
  }

  private partEnds(n: ts.Node, p: ts.Node): void {
    if (ts.isIfStatement(p)) {
      if (n !== p.expression) this.held.partEnds(leavesBy(n));
    } else if (ts.isIterationStatement(p, false)) {
      if (n === p.statement) this.loopEnds(p);
    } else if (ts.isTryStatement(p)) {
      if (n !== p.finallyBlock) this.held.partEnds(leavesBy(ts.isCatchClause(n) ? n.block : n));
    } else if (ts.isCaseOrDefaultClause(n)) this.held.partEnds(leavesBy(n));
    else this.guardEnds(n, p);
  }

  private loopStarts(loop: ts.IterationStatement): void {
    this.held.opens();
    this.held.part();
    this.held.opens(LOOPS);
    this.held.part();
    const condition = ts.isWhileStatement(loop) ? loop.expression : ts.isForStatement(loop) ? loop.condition : undefined;
    if (condition) this.known.know(this.known.when(condition, true));
    this.known.roundStarts(loop);
  }

  private loopEnds(loop: ts.IterationStatement): void {
    this.held.partEnds(leavesBy(loop.statement));
    this.held.closes();
    const over = this.known.roundEnds(loop);
    this.held.partEnds();
    if (!ts.isDoStatement(loop)) this.held.orNone();
    this.held.closes();
    over?.();
  }

  // ── Parts of an expression ───────────────────────────────────────────────

  /** What is known where a part of an expression is read: `known ? a : b`, `known && a`, `!known || a`. */
  private guards(n: ts.Node, p: ts.Node): ReadonlyArray<Check<ts.Expression>> {
    if (ts.isConditionalExpression(p)) return n === p.whenTrue || n === p.whenFalse ? this.known.when(p.condition, n === p.whenTrue) : [];
    if (!ts.isBinaryExpression(p) || n !== p.right) return [];
    const both = p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;
    return both || p.operatorToken.kind === ts.SyntaxKind.BarBarToken ? this.known.when(p.left, both) : [];
  }

  private guardStarts(n: ts.Node, p: ts.Node): void {
    const known = this.guards(n, p);
    if (known.length === 0) return;
    this.held.opens();
    this.held.part();
    this.known.know(known);
  }

  private guardEnds(n: ts.Node, p: ts.Node): void {
    if (this.guards(n, p).length === 0) return;
    this.held.partEnds();
    this.held.orNone();
    this.held.closes();
  }

  /** What reading a part of an expression gives, with what is known there. */
  reading<T>(n: ts.Node, read: () => T): T {
    this.guardStarts(n, n.parent);
    try { return read(); } finally { this.guardEnds(n, n.parent); }
  }
}

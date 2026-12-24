/** How the statements of a Python function branch, for ./held.ts: where each part opens, what is known in it, and where it goes on to. */

import { appendAll } from '@recurrsive/core';
import type { Check } from './conditions.js';
import type { Leaves, Statements } from './held.js';
import type { SyntaxNode } from './syntax-tree.js';

/** Functions that never come back: Flask's and Django's own that raise, the interpreter's that end it, and names that say so. */
const NEVER_RETURNS = /^((flask\.)?abort|(sys\.)?exit|quit|os\._exit|pytest\.fail)$|(^|\.)(raise|fail|abort|reject|bail|die)(_\w+)?$/;

const RETURNS: ReadonlySet<Leaves> = new Set<Leaves>(['returns']);
const LOOPS: ReadonlySet<Leaves> = new Set<Leaves>(['breaks', 'continues']);
const LEAVES: Readonly<Record<string, Leaves>> = { return_statement: 'returns', raise_statement: 'throws', break_statement: 'breaks', continue_statement: 'continues' };

/** More checks than this known where one branch of a long `elif` starts are not kept: each branch would repeat them all. */
const MOST_KNOWN = 32;

/** The last statement of a block, past its comments. */
const lastOf = (block: SyntaxNode | null | undefined): SyntaxNode | undefined => block?.namedChildren.filter((c) => c.type !== 'comment').pop();

/** Where the end of a block goes when what follows the block does not run. A branch in it that leaves has said so itself. */
function leavesBy(block: SyntaxNode | null | undefined): Leaves | undefined {
  const last = lastOf(block);
  if (!last) return undefined;
  if (last.type === 'with_statement') return leavesBy(last.childForFieldName('body'));
  const call = last.type === 'expression_statement' ? last.namedChildren[0] : undefined;
  return LEAVES[last.type] ?? (call?.type === 'call' && NEVER_RETURNS.test(call.childForFieldName('function')?.text ?? '') ? 'throws' : undefined);
}

/** `with suppress(ValueError):`: what goes wrong in it ends it, and what follows runs. */
const suppresses = (statement: SyntaxNode): boolean => /\bsuppress\(/.test(statement.childForFieldName('body') ? statement.text.slice(0, statement.childForFieldName('body')!.startIndex - statement.startIndex) : '');

/** What a branch's block is to the statement it is a part of. */
type Part = 'branch' | 'loop' | 'try' | 'try else' | 'with' | undefined;

function partOf(block: SyntaxNode, p: SyntaxNode): Part {
  switch (p.type) {
    case 'if_statement':
    case 'elif_clause':
      return p.childForFieldName('consequence') === block ? 'branch' : undefined;
    case 'else_clause':
      return p.parent?.type === 'if_statement' ? 'branch' : p.parent?.type === 'try_statement' ? 'try else' : undefined;
    case 'for_statement':
    case 'while_statement':
      return p.childForFieldName('body') === block ? 'loop' : undefined;
    case 'try_statement':
      return p.childForFieldName('body') === block ? 'try' : undefined;
    case 'with_statement':
      return suppresses(p) ? 'with' : undefined;
    default:
      return undefined;
  }
}

/** The statement each clause is a part of. In code that does not parse, one can stand by itself: it is then a part of nothing. */
const STATEMENT_OF: Readonly<Record<string, string>> = { except_clause: 'try_statement', except_group_clause: 'try_statement', finally_clause: 'try_statement', case_clause: 'match_statement' };
const standsAlone = (n: SyntaxNode): boolean => {
  const statement = STATEMENT_OF[n.type];
  return statement !== undefined && n.parent?.type !== statement && !(n.type === 'case_clause' && n.parent?.type === 'block' && n.parent.parent?.type === statement);
};

export interface Known {
  /** What a condition says where it was true, or false. */
  when(condition: SyntaxNode, is: boolean): ReadonlyArray<Check<SyntaxNode>>;
  /** What checks say holds from here on. */
  know(checks: ReadonlyArray<Check<SyntaxNode>>): void;
  /** A round of a loop starts; and the loop is over, having gone through all it was given. */
  roundStarts(loop: SyntaxNode): void;
  roundEnds(loop: SyntaxNode): (() => void) | undefined;
}

export class PythonFlow {
  /** What is known where none of the branches read so far of each open `if` ran. */
  private readonly otherwise: Array<Array<Check<SyntaxNode>>> = [];

  constructor(private readonly held: Statements, private readonly known: Known) {}

  enter(n: SyntaxNode): void {
    if (standsAlone(n)) return;
    switch (n.type) {
      case 'function_definition':
        this.held.opens(RETURNS);
        this.held.part();
        return;
      case 'if_statement':
        this.otherwise.push([]);
        this.held.opens();
        return;
      case 'try_statement':
      case 'match_statement':
        return this.held.opens();
      case 'except_clause':
      case 'except_group_clause':
        return this.held.part('any of the first');
      case 'case_clause':
        return this.held.part();
      case 'finally_clause':
        return this.held.closes();
      case 'block':
        if (n.parent) this.blockStarts(n, n.parent);
        return;
      default:
        if (n.parent) this.guardStarts(n, n.parent);
    }
  }

  leave(n: SyntaxNode): void {
    if (standsAlone(n)) return;
    switch (n.type) {
      case 'function_definition':
        this.held.partEnds();
        this.held.orNone();
        return this.held.closes();
      case 'if_statement': {
        const none = this.otherwise.pop()!;
        if (!n.namedChildren.some((c) => c.type === 'else_clause')) this.held.orNone(() => this.known.know(none));
        return this.held.closes();
      }
      case 'try_statement':
        if (!n.namedChildren.some((c) => c.type === 'finally_clause')) this.held.closes();
        return;
      case 'match_statement': {
        const cases = n.childForFieldName('body')?.namedChildren.filter((c) => c.type === 'case_clause') ?? [];
        if (!/^case\s+_\s*:/.test(cases[cases.length - 1]?.text ?? '')) this.held.orNone();
        return this.held.closes();
      }
      case 'except_clause':
      case 'except_group_clause':
      case 'case_clause':
        return this.held.partEnds(leavesBy(n.namedChildren.filter((c) => c.type === 'block').pop()));
      case 'block':
        if (n.parent) this.blockEnds(n, n.parent);
        return;
      case 'assert_statement':
        return this.known.know(this.known.when(n.namedChildren[0]!, true));
      default:
        if (n.parent) this.guardEnds(n, n.parent);
    }
  }

  private blockStarts(block: SyntaxNode, p: SyntaxNode): void {
    switch (partOf(block, p)) {
      case 'branch': {
        const none = this.otherwise[this.otherwise.length - 1]!;
        const condition = p.type === 'else_clause' ? null : p.childForFieldName('condition');
        this.held.part();
        this.known.know(none);
        if (condition) {
          this.known.know(this.known.when(condition, true));
          if (none.length < MOST_KNOWN) appendAll(none, this.known.when(condition, false).slice(0, MOST_KNOWN));
        }
        return;
      }
      case 'loop': {
        const condition = p.childForFieldName('condition');
        this.held.opens();
        this.held.part();
        this.held.opens(LOOPS);
        this.held.part();
        if (condition) this.known.know(this.known.when(condition, true));
        return this.known.roundStarts(p);
      }
      case 'try':
        return this.held.part();
      case 'try else':
        return this.held.part('first');
      case 'with':
        this.held.opens();
        return this.held.part();
      default:
    }
  }

  private blockEnds(block: SyntaxNode, p: SyntaxNode): void {
    const part = partOf(block, p);
    if (part === undefined) return;
    this.held.partEnds(leavesBy(block));
    if (part === 'loop') {
      this.held.closes();
      const over = this.known.roundEnds(p);
      this.held.partEnds();
      this.held.orNone();
      this.held.closes();
      over?.();
    } else if (part === 'with') {
      this.held.orNone();
      this.held.closes();
    }
  }

  // ── Parts of an expression ───────────────────────────────────────────────

  /** What is known where a part of an expression is read: `a if known else b`, `known and a`, `[a for a in list if known]`. */
  guards(n: SyntaxNode, p: SyntaxNode): ReadonlyArray<Check<SyntaxNode>> {
    switch (p.type) {
      case 'conditional_expression': {
        const [whenTrue, condition, whenFalse] = p.namedChildren;
        return condition && whenFalse && (n === whenTrue || n === whenFalse) ? this.known.when(condition, n === whenTrue) : [];
      }
      case 'boolean_operator':
        return n === p.childForFieldName('right') ? this.known.when(p.childForFieldName('left')!, p.childForFieldName('operator')?.type === 'and') : [];
      case 'list_comprehension':
      case 'set_comprehension':
      case 'generator_expression':
      case 'dictionary_comprehension':
        return n === p.childForFieldName('body') ? p.namedChildren.flatMap((c) => (c.type === 'if_clause' && c.namedChildren[0] ? [...this.known.when(c.namedChildren[0], true)] : [])) : [];
      default:
        return [];
    }
  }

  private guardStarts(n: SyntaxNode, p: SyntaxNode): void {
    const known = this.guards(n, p);
    if (known.length === 0) return;
    this.held.opens();
    this.held.part();
    this.known.know(known);
  }

  private guardEnds(n: SyntaxNode, p: SyntaxNode): void {
    if (this.guards(n, p).length === 0) return;
    this.held.partEnds();
    this.held.orNone();
    this.held.closes();
  }

  /** What reading a part of an expression gives, with what is known there. */
  reading<T>(n: SyntaxNode, read: () => T): T {
    if (!n.parent) return read();
    this.guardStarts(n, n.parent);
    try { return read(); } finally { this.guardEnds(n, n.parent); }
  }
}

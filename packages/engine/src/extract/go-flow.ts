/** How the statements of a Go function branch, for ./held.ts: where each part opens, what is known in it, and where it goes on to. */

import { appendAll } from '@recurrsive/core';
import type { Check, Known } from './conditions.js';
import type { Leaves, Statements } from './held.js';
import { calleeOf, isFunction, listedIn, stringValue } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

/** Functions that never come back: the language's own, those that end the program, and a logger's that do. */
const NEVER_RETURNS = /^(panic|os\.Exit|runtime\.Goexit|syscall\.Exit)$|(^|\.)(Fatal|Panic)(f|ln|w)?$/;

const RETURNS: ReadonlySet<Leaves> = new Set<Leaves>(['returns']);
const LOOPS: ReadonlySet<Leaves> = new Set<Leaves>(['breaks', 'continues']);
const BREAKS: ReadonlySet<Leaves> = new Set<Leaves>(['breaks']);
const LEAVES: Readonly<Record<string, Leaves>> = { return_statement: 'returns', break_statement: 'breaks', continue_statement: 'continues' };

/** More checks than this known where one part of a long `else if` or `switch` starts are not kept: each part would repeat them all. */
const MOST_KNOWN = 32;

const isSwitch = (n: SyntaxNode): boolean => n.type === 'expression_switch_statement' || n.type === 'type_switch_statement' || n.type === 'select_statement';
const isCase = (n: SyntaxNode): boolean => n.type === 'expression_case' || n.type === 'type_case' || n.type === 'communication_case' || n.type === 'default_case';
/** The cases of a switch, as they are written. */
const casesOf = (n: SyntaxNode): SyntaxNode[] => n.namedChildren.filter(isCase);
/** What a case is chosen by: the values it lists. */
const chosenBy = (c: SyntaxNode): SyntaxNode[] => listedIn(c.childForFieldName('value'));

/** Where the end of a block, or of a case, goes when what follows it does not run. A branch in it that leaves has said so itself. */
function leavesBy(block: SyntaxNode): Leaves | undefined {
  const last = listedIn(block).at(-1);
  if (!last) return undefined;
  const call = last.type === 'expression_statement' ? last.namedChildren[0] : undefined;
  return LEAVES[last.type] ?? (call?.type === 'call_expression' && NEVER_RETURNS.test(calleeOf(call).text) ? 'throws' : undefined);
}

/** Whether a case runs on into the next one. */
const fallsThrough = (c: SyntaxNode | undefined): boolean => c !== undefined && listedIn(c).at(-1)?.type === 'fallthrough_statement';

/** The condition a loop runs under, when it has one: `for rows.Next()`, `for i := 0; i < n; i++`. */
function conditionOf(loop: SyntaxNode): SyntaxNode | undefined {
  const first = listedIn(loop)[0];
  if (!first || first.type === 'block' || first.type === 'range_clause') return undefined;
  return first.type === 'for_clause' ? first.childForFieldName('condition') ?? undefined : first;
}

export class GoFlow {
  /** What is known where none of the parts read so far of each open `if` ran. */
  private readonly otherwise: Array<Array<Check<SyntaxNode>>> = [];

  constructor(private readonly held: Statements, private readonly known: Known<SyntaxNode>) {}

  enter(n: SyntaxNode): void {
    if (isFunction(n)) {
      this.held.opens(RETURNS);
      this.held.part();
    } else if (n.type === 'if_statement') this.ifStarts(n);
    else if (isSwitch(n)) this.held.opens(BREAKS);
    else if (isCase(n) && n.parent && isSwitch(n.parent)) this.caseStarts(n, n.parent);
    else if (n.type === 'block' && n.parent) this.blockStarts(n, n.parent);
    else if (n.parent) this.guardStarts(n, n.parent);
  }

  leave(n: SyntaxNode): void {
    if (isFunction(n)) {
      this.held.partEnds();
      this.held.orNone();
      this.held.closes();
    } else if (n.type === 'if_statement') this.ifEnds(n);
    else if (isSwitch(n)) this.switchEnds(n);
    else if (isCase(n) && n.parent && isSwitch(n.parent)) this.held.partEnds(leavesBy(n));
    else if (n.type === 'block' && n.parent) this.blockEnds(n, n.parent);
    else if (n.parent) this.guardEnds(n, n.parent);
  }

  // ── Conditions ───────────────────────────────────────────────────────────

  /** One written after an `else` is the part of the one before it that runs when that did not hold. */
  private isElse(n: SyntaxNode): boolean {
    return n.parent?.type === 'if_statement' && n.parent.childForFieldName('alternative') === n;
  }

  private ifStarts(n: SyntaxNode): void {
    if (this.isElse(n)) this.partOtherwise();
    this.otherwise.push([]);
    this.held.opens();
  }

  private partOtherwise(): void {
    this.held.part();
    this.known.know(this.otherwise.at(-1) ?? []);
  }

  private ifEnds(n: SyntaxNode): void {
    const none = this.otherwise.pop() ?? [];
    if (!n.childForFieldName('alternative')) this.held.orNone(() => this.known.know(none));
    this.held.closes();
    if (this.isElse(n)) this.held.partEnds();
  }

  private caseStarts(c: SyntaxNode, of: SyntaxNode): void {
    const cases = casesOf(of);
    const at = cases.indexOf(c);
    this.held.part(fallsThrough(cases[at - 1]) ? 'the one before' : undefined);
    const asked = of.childForFieldName('value');
    const values = chosenBy(c);
    if (asked) {
      // `switch sort { case "name", "date": … }`: it is one of those
      if (values.length > 0 && values.every((v) => stringValue(v) !== undefined)) this.known.know([{ value: asked, limit: 'listed' }]);
      return;
    }
    if (of.type !== 'expression_switch_statement') return;
    const before = c.type === 'default_case' ? cases : cases.slice(0, at);
    this.known.know(this.noneOf(before));
    if (values.length === 1 && !fallsThrough(cases[at - 1])) this.known.know(this.known.when(values[0]!, true));
  }

  /** What is known where none of these cases of a `switch` that asks nothing of its own was chosen. */
  private noneOf(cases: readonly SyntaxNode[]): Array<Check<SyntaxNode>> {
    const known: Array<Check<SyntaxNode>> = [];
    for (const value of cases.flatMap(chosenBy)) {
      if (known.length >= MOST_KNOWN) break;
      appendAll(known, this.known.when(value, false).slice(0, MOST_KNOWN));
    }
    return known;
  }

  private switchEnds(n: SyntaxNode): void {
    const cases = casesOf(n);
    // A `select` with no default waits for one of its cases
    if (n.type !== 'select_statement' && !cases.some((c) => c.type === 'default_case')) {
      this.held.orNone(() => { if (n.type === 'expression_switch_statement' && !n.childForFieldName('value')) this.known.know(this.noneOf(cases)); });
    }
    this.held.closes();
  }

  // ── Blocks ───────────────────────────────────────────────────────────────

  private blockStarts(block: SyntaxNode, p: SyntaxNode): void {
    if (p.type === 'if_statement') {
      if (this.isElse(block)) return this.partOtherwise();
      const condition = p.childForFieldName('condition');
      this.held.part();
      if (!condition) return;
      this.known.know(this.known.when(condition, true));
      const none = this.otherwise.at(-1);
      if (none && none.length < MOST_KNOWN) appendAll(none, this.known.when(condition, false).slice(0, MOST_KNOWN));
    } else if (p.type === 'for_statement') {
      const condition = conditionOf(p);
      this.held.opens();
      this.held.part();
      this.held.opens(LOOPS);
      this.held.part();
      if (condition) this.known.know(this.known.when(condition, true));
      this.known.roundStarts(p);
    }
  }

  private blockEnds(block: SyntaxNode, p: SyntaxNode): void {
    if (p.type === 'if_statement') return this.held.partEnds(leavesBy(block));
    if (p.type !== 'for_statement') return;
    this.held.partEnds(leavesBy(block));
    this.held.closes();
    const over = this.known.roundEnds(p);
    this.held.partEnds();
    this.held.orNone();
    this.held.closes();
    over?.();
  }

  // ── Parts of an expression ───────────────────────────────────────────────

  /** What is known where the right of `&&` or `||` is read. */
  private guards(n: SyntaxNode, p: SyntaxNode): ReadonlyArray<Check<SyntaxNode>> {
    if (p.type !== 'binary_expression' || n !== p.childForFieldName('right')) return [];
    const operator = p.childForFieldName('operator')?.type;
    return operator === '&&' || operator === '||' ? this.known.when(p.childForFieldName('left')!, operator === '&&') : [];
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
}

/**
 * Where data does harm once it gets there, in Go: the queries a call runs
 * (./go-database.ts says which argument is one) and the programs it starts
 * (./ts-sinks.ts is TypeScript's, ./python-sinks.ts Python's).
 */

import type { CarriedValue } from '@recurrsive/core';
import type { GoCarried } from './go-carried.js';
import type { GoScopes, Variable } from './go-scopes.js';
import { argumentsOf, calleeOf, lastName, listedIn, literalElement, operandOf, pointedAt, stringValue, unwrapped } from './go-syntax.js';
import { runsAsSql } from './sql-text.js';
import type { SyntaxNode } from './syntax-tree.js';

// ── Queries ────────────────────────────────────────────────────────────────

const FORMATS = /^fmt\.(Sprint(f|ln)?|Append(f|ln)?)$/;
const JOINS = /^strings\.Join$/;
const KEEPS_TEXT = /^strings\.(Trim\w*|To(Lower|Upper))$/;
/** What a condition written as text has in it: a comparison, or a word that joins or asks. */
const IS_CONDITION = /[=<>]|\b(like|ilike|in|is|not|between|and|or|match|exists)\b/i;
/** A place of a format that a value is written at. */
const VERBS = /%[-+# 0]*(?:\[\d+\])?(?:\*|\d+)?(?:\.(?:\*|\d+)?)?[a-zA-Z]/g;

/** The names of a file that hold SQL, with where a value was last written into it (`query := "select …"`, `query += " order by " + sort`, `sb.WriteString(…)`). */
export class GoSql {
  private readonly kept = new Map<Variable, SyntaxNode>();

  constructor(private readonly carried: GoCarried, private readonly scopes: GoScopes) {}

  /** The text an expression is written with, each value put into it standing as one word (`select ? from users`). */
  private written(e: SyntaxNode): string {
    const x = unwrapped(e);
    const text = stringValue(x);
    if (text !== undefined) return text;
    if (x.type === 'binary_expression') return this.written(x.childForFieldName('left')!) + this.written(x.childForFieldName('right')!);
    if (x.type === 'composite_literal') return listedIn(x.childForFieldName('body')).map((c) => this.written(literalElement(c))).join(' ');
    if (x.type === 'identifier') return this.carried.textOf(x) ?? '?';
    if (x.type !== 'call_expression') return '?';
    const by = this.scopes.packageFunction(calleeOf(x)) ?? '';
    const [first] = argumentsOf(x);
    if (!first) return '?';
    if (FORMATS.test(by)) return this.written(first).replace(VERBS, '?');
    return JOINS.test(by) || KEEPS_TEXT.test(by) ? this.written(first) : '?';
  }

  /** Whether what a query builder is handed is a condition put together as text, in place or under a name: `"name = '" + name + "'"`. */
  isCondition(e: SyntaxNode): boolean {
    return this.scopes.origins(e).some((made) => made !== undefined && this.isAssembled(made) && IS_CONDITION.test(this.written(made)));
  }

  /** Whether a text is put together when the code runs. */
  private isAssembled(e: SyntaxNode): boolean {
    const x = unwrapped(e);
    if (x.type === 'binary_expression') return x.childForFieldName('operator')?.type === '+' && this.carried.textOf(x) === undefined;
    if (x.type !== 'call_expression') return false;
    const by = this.scopes.packageFunction(calleeOf(x)) ?? '';
    const args = argumentsOf(x);
    if (FORMATS.test(by)) return args.length > 1;
    return JOINS.test(by) || (KEEPS_TEXT.test(by) && args[0] !== undefined && this.isAssembled(args[0]));
  }

  private given(target: SyntaxNode, value: SyntaxNode, statement: SyntaxNode): void {
    const x = pointedAt(target);
    if (x.type !== 'identifier') return;
    const variable = this.scopes.variable(x);
    if (this.kept.has(variable) ? this.carried.inText(value).length > 0 : runsAsSql(this.written(value))) this.kept.set(variable, statement);
  }

  /** A statement gives a name a text, or adds one to it. */
  leave(n: SyntaxNode): void {
    if (n.type === 'short_var_declaration' || n.type === 'assignment_statement' || n.type === 'var_spec') {
      const targets = n.type === 'var_spec' ? n.childrenForFieldName('name').filter((c) => c.type !== ',') : listedIn(n.childForFieldName('left'));
      const values = listedIn(n.childForFieldName(n.type === 'var_spec' ? 'value' : 'right'));
      targets.forEach((target, i) => { if (values[i]) this.given(target, literalElement(values[i]!), n); });
    } else if (n.type === 'call_expression') {
      const callee = calleeOf(n);
      const args = argumentsOf(n);
      const by = this.scopes.packageFunction(callee);
      if (by !== undefined && /^(fmt\.Fprint(f|ln)?|io\.WriteString)$/.test(by) && args[1]) { for (const a of args.slice(1)) this.given(args[0]!, a, n); }
      else if (by === undefined && operandOf(callee) && lastName(callee) === 'WriteString' && args[0]) this.given(operandOf(callee)!, args[0], n);
    }
  }

  /** The SQL an argument is, where it is built: written in place, kept under a name first, or handed to a function that makes the query of it (`db.Rebind(query)`). */
  builtAs(text: SyntaxNode, call: SyntaxNode, isSql = runsAsSql): SyntaxNode | undefined {
    const x = pointedAt(text);
    if (this.isAssembled(x) && isSql(this.written(x))) return call;
    if (x.type === 'call_expression') {
      const operand = operandOf(calleeOf(x));
      // `sb.String()`
      if (operand && argumentsOf(x).length === 0) return this.builtAs(operand, operand, isSql);
      for (const a of argumentsOf(x)) { const built = this.builtAs(a, a, isSql); if (built) return built; }
      return undefined;
    }
    return x.type === 'identifier' && this.carried.inText(x).length > 0 ? this.kept.get(this.scopes.variable(x)) : undefined;
  }
}

// ── Programs ───────────────────────────────────────────────────────────────

/** Programs that run the text they are given as commands. */
const SHELLS = /(^|[/\\])(sh|bash|zsh|dash|ash|ksh|cmd|cmd\.exe|powershell|powershell\.exe|pwsh)$/i;
/** What tells one of them that a text of commands follows: `sh -c`, `cmd /C`. */
const TAKES_COMMANDS = /^(-\w*c|\/c|-command|-encodedcommand)$/i;

/** What a call starts a program with: what names the program, and, when that is a shell, what it is given to run. */
export function programStarted(call: SyntaxNode, carried: GoCarried, scopes: GoScopes): { values: CarriedValue[] } | undefined {
  const by = scopes.packageFunction(calleeOf(call));
  const at = by === 'os/exec.Command' || by === 'syscall.Exec' || by === 'os.StartProcess' ? 0 : by === 'os/exec.CommandContext' ? 1 : undefined;
  const [program, ...rest] = at === undefined ? [] : argumentsOf(call).slice(at);
  if (!program) return undefined;
  const isShell = SHELLS.test(carried.textOf(program) ?? '');
  const commands = !isShell ? [] : rest.slice(rest.findIndex((a) => TAKES_COMMANDS.test(carried.textOf(a) ?? '')) + 1);
  // `exec.Command("sh", args...)`: a list made elsewhere may hold anything
  return { values: [...carried.freeInText(program), ...commands.flatMap((a) => carried.freeInText(a))] };
}

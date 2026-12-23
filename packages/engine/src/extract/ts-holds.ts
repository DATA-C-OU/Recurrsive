/**
 * Where what a condition checks is known to hold: in the branch taken when
 * it does, and after a branch that leaves when it does not
 * (`if (!ALLOWED.includes(x)) return;`). Read from where the check stands,
 * through `!`, `&&` and `||`, as the language evaluates them.
 */

import ts from 'typescript';
import { chainText } from './ts-syntax.js';

/** A stretch of a file, by position. */
export interface Stretch {
  from: number;
  to: number;
}

/** Functions that never come back: they throw, or end the process. Frameworks' own, and names that say so. */
const NEVER_RETURNS = /^(notFound|redirect|permanentRedirect|unauthorized|forbidden|error|process\.exit)$|^(throw|fail|abort|reject|bail|die)([A-Z_]|$)/;

/** Whether a branch always leaves what it is in: it returns, throws, goes on to the next round, or calls what never comes back. */
function leaves(branch: ts.Statement | undefined): boolean {
  if (!branch) return false;
  if (ts.isReturnStatement(branch) || ts.isThrowStatement(branch) || ts.isBreakOrContinueStatement(branch)) return true;
  if (ts.isBlock(branch)) return leaves(branch.statements[branch.statements.length - 1]);
  if (ts.isIfStatement(branch)) return leaves(branch.thenStatement) && leaves(branch.elseStatement);
  return ts.isExpressionStatement(branch) && ts.isCallExpression(branch.expression) && NEVER_RETURNS.test(chainText(branch.expression.expression) ?? '');
}

const over = (node: ts.Node): Stretch => ({ from: node.pos, to: node.end });

/** What encloses a node and is run as one: a block, a function, a file, the branch of a `case`. */
function around(node: ts.Node): ts.Node {
  let at = node.parent;
  while (at.parent && !ts.isBlock(at) && !ts.isFunctionLike(at) && !ts.isCaseOrDefaultClause(at)) at = at.parent;
  return at;
}

/** The function a node stands in, or its file. */
function functionOf(node: ts.Node): ts.Node {
  let at = node.parent;
  while (at.parent && !ts.isFunctionLike(at)) at = at.parent;
  return at;
}

/** What an expression says of a check in it: whether the check held when the expression is true, and when it is false. */
interface Says {
  whenTrue: boolean;
  whenFalse: boolean;
}

/** Whether a node is two expressions joined by `&&` or `||`. */
function joins(node: ts.Node): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node)
    && (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || node.operatorToken.kind === ts.SyntaxKind.BarBarToken);
}

/**
 * The whole condition a check is part of, what it says of the check, and
 * where within the condition the check already holds: what is on the right
 * is read only when the left was true (`&&`), or false (`||`).
 */
function conditionOf(check: ts.Expression): { condition: ts.Node; says: Says; within: Stretch[] } {
  const within: Stretch[] = [];
  let says: Says = { whenTrue: true, whenFalse: false };
  let at: ts.Node = check;
  for (;;) {
    const p = at.parent;
    if (ts.isPrefixUnaryExpression(p) && p.operator === ts.SyntaxKind.ExclamationToken) {
      says = { whenTrue: says.whenFalse, whenFalse: says.whenTrue };
    } else if (joins(p)) {
      const both = p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;
      if (p.left === at && (both ? says.whenTrue : says.whenFalse)) within.push(over(p.right));
      says = both ? { ...says, whenFalse: false } : { ...says, whenTrue: false };
    } else if (!ts.isParenthesizedExpression(p)) {
      return { condition: at, says, within };
    }
    at = p;
  }
}

/** What a condition opens: what runs when it is true, what runs when it is false, and what follows both. Undefined when it is no condition. */
function opens(condition: ts.Node): { whenTrue: ts.Node; whenFalse?: ts.Node | undefined; after?: ts.IfStatement } | undefined {
  const p = condition.parent;
  if (ts.isConditionalExpression(p) && p.condition === condition) return { whenTrue: p.whenTrue, whenFalse: p.whenFalse };
  if (ts.isIfStatement(p) && p.expression === condition) return { whenTrue: p.thenStatement, whenFalse: p.elseStatement, after: p };
  if (ts.isWhileStatement(p) && p.expression === condition) return { whenTrue: p.statement };
  if (ts.isForStatement(p) && p.condition === condition) return { whenTrue: p.statement };
  return undefined;
}

/** Whether a check held in what follows an `if`: the branch taken when it did not always leaves. */
function heldAfter(statement: ts.IfStatement, says: Says): boolean {
  return (says.whenFalse && leaves(statement.thenStatement)) || (says.whenTrue && leaves(statement.elseStatement));
}

/**
 * The stretches of a file in which a check is known to have held. One that
 * is no condition (kept in a variable, handed to an `assert`) is taken to
 * hold from there to the end of its function: what is made of it is not
 * followed.
 */
export function whereHolds(check: ts.Expression): Stretch[] {
  const { condition, says, within } = conditionOf(check);
  const branches = opens(condition);
  if (!branches) {
    const said = within.length > 0 || !(says.whenTrue || says.whenFalse);
    return said ? within : [{ from: check.end, to: functionOf(check).end }];
  }
  if (says.whenTrue) within.push(over(branches.whenTrue));
  if (says.whenFalse && branches.whenFalse) within.push(over(branches.whenFalse));
  if (branches.after && heldAfter(branches.after, says)) within.push({ from: branches.after.end, to: around(branches.after).end });
  return within;
}

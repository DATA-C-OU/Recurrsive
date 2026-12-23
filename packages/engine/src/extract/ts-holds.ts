/** How TypeScript and JavaScript write conditions, for ./holds.ts. */

import ts from 'typescript';
import type { Branches, ConditionSyntax, Stretch } from './holds.js';
import { chainText } from './ts-syntax.js';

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

function branchesOf(p: ts.IfStatement): Branches {
  const { thenStatement, elseStatement } = p;
  const onlyWhen = leaves(thenStatement) ? false : leaves(elseStatement) ? true : undefined;
  return {
    whenTrue: over(thenStatement), whenFalse: elseStatement && over(elseStatement),
    after: onlyWhen === undefined ? undefined : { stretch: { from: p.end, to: around(p).end }, onlyWhen },
  };
}

export const TS_CONDITIONS: ConditionSyntax<ts.Node> = {
  around(node) {
    const p = node.parent;
    if (ts.isParenthesizedExpression(p)) return { node: p, negated: false };
    return ts.isPrefixUnaryExpression(p) && p.operator === ts.SyntaxKind.ExclamationToken ? { node: p, negated: true } : undefined;
  },
  joined(node) {
    const p = node.parent;
    if (!ts.isBinaryExpression(p)) return undefined;
    const both = p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;
    if (!both && p.operatorToken.kind !== ts.SyntaxKind.BarBarToken) return undefined;
    return { node: p, both, ...(p.left === node ? { right: over(p.right) } : {}) };
  },
  opens(condition) {
    const p = condition.parent;
    if (ts.isConditionalExpression(p) && p.condition === condition) return { whenTrue: over(p.whenTrue), whenFalse: over(p.whenFalse) };
    if (ts.isIfStatement(p) && p.expression === condition) return branchesOf(p);
    if ((ts.isWhileStatement(p) && p.expression === condition) || (ts.isForStatement(p) && p.condition === condition)) return { whenTrue: over(p.statement) };
    return undefined;
  },
  restOfFunction: (node) => ({ from: node.end, to: functionOf(node).end }),
};

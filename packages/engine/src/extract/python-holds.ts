/** How Python writes conditions, for ./holds.ts. */

import type { Branches, ConditionSyntax, Stretch } from './holds.js';
import type { PyNode } from './python-tree.js';

/** Functions that never come back: Flask's and Django's own that raise, the interpreter's that end it, and names that say so. */
const NEVER_RETURNS = /^((flask\.)?abort|(sys\.)?exit|quit|os\._exit|pytest\.fail)$|(^|\.)(raise|fail|abort|reject|bail|die)(_\w+)?$/;

/** Whether a branch always leaves what it is in: it returns, raises, goes on to the next round, or calls what never comes back. */
function leaves(block: PyNode | null | undefined): boolean {
  const last = block?.namedChildren.filter((c) => c.type !== 'comment').pop();
  if (!last) return false;
  if (['return_statement', 'raise_statement', 'continue_statement', 'break_statement'].includes(last.type)) return true;
  if (last.type === 'if_statement') {
    const others = last.namedChildren.filter((c) => c.type === 'elif_clause' || c.type === 'else_clause');
    return others.some((c) => c.type === 'else_clause') && leaves(last.childForFieldName('consequence')) && others.every((c) => leaves(c.childForFieldName('consequence') ?? c.childForFieldName('body')));
  }
  const call = last.type === 'expression_statement' ? last.namedChildren[0] : undefined;
  return call?.type === 'call' && NEVER_RETURNS.test(call.childForFieldName('function')?.text ?? '');
}

const over = (node: PyNode): Stretch => ({ from: node.startIndex, to: node.endIndex });

/** The function a node stands in, or its file. */
export function functionAround(node: PyNode): PyNode {
  let at = node.parent ?? node;
  while (at.parent && at.type !== 'function_definition' && at.type !== 'lambda') at = at.parent;
  return at;
}

/** What an `if` or an `elif` opens: its block, what the statement goes on with when it does not hold, and what follows the statement. */
function branchesOf(p: PyNode, block: PyNode): Branches {
  const statement = p.type === 'elif_clause' ? p.parent! : p;
  const others = statement.namedChildren.filter((c) => (c.type === 'elif_clause' || c.type === 'else_clause') && c.startIndex > block.startIndex);
  const whenFalse = others.length > 0 ? { from: others[0]!.startIndex, to: statement.endIndex } : undefined;
  const last = others[others.length - 1];
  // Reached only when it does not hold: its block leaves. Only when it does: every other branch leaves, and one always runs
  const onlyWhen = leaves(block) ? false : last?.type === 'else_clause' && p.type === 'if_statement' && others.every((c) => leaves(c.childForFieldName('consequence') ?? c.childForFieldName('body'))) ? true : undefined;
  // What follows an `elif` that leaves is also reached from the branches before it, which never asked
  const asked = p.type === 'if_statement' || onlyWhen === undefined;
  return {
    whenTrue: over(block), whenFalse,
    after: onlyWhen === undefined || !asked ? undefined : { stretch: { from: statement.endIndex, to: (statement.parent ?? statement).endIndex }, onlyWhen },
  };
}

export const PYTHON_CONDITIONS: ConditionSyntax<PyNode> = {
  around(node) {
    const p = node.parent;
    if (p?.type === 'parenthesized_expression' || p?.type === 'named_expression') return { node: p, negated: false };
    return p?.type === 'not_operator' ? { node: p, negated: true } : undefined;
  },
  joined(node) {
    const p = node.parent;
    if (p?.type !== 'boolean_operator') return undefined;
    const right = p.childForFieldName('right');
    return { node: p, both: p.childForFieldName('operator')?.type === 'and', ...(right && p.childForFieldName('left') === node ? { right: over(right) } : {}) };
  },
  opens(condition) {
    const p = condition.parent;
    if (!p) return undefined;
    if (p.type === 'conditional_expression') {
      const [whenTrue, asked, whenFalse] = p.namedChildren;
      return asked === condition && whenTrue && whenFalse ? { whenTrue: over(whenTrue), whenFalse: over(whenFalse) } : undefined;
    }
    // `[c for c in columns if c in ALLOWED]`: what the comprehension gives is of those it lets through
    if (p.type === 'if_clause' && p.parent) return { whenTrue: over(p.parent) };
    if (p.childForFieldName('condition') !== condition) return undefined;
    const block = p.childForFieldName('consequence') ?? p.childForFieldName('body');
    if (!block) return undefined;
    return p.type === 'while_statement' ? { whenTrue: over(block) } : branchesOf(p, block);
  },
  restOfFunction: (node) => ({ from: node.endIndex, to: functionAround(node).endIndex }),
};

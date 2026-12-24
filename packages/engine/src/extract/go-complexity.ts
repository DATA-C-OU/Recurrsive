/**
 * Cognitive complexity of a Go function (Campbell, SonarSource 2017): breaks
 * in the flow, weighted by nesting. A function written inside another is
 * counted for itself, as in every language read here.
 *
 * One break is not counted: the check that only hands an error on (`if err
 * != nil { return err }`). It is what an exception does by itself in the
 * other languages, where it costs a reader nothing, and counted, a Go
 * function would weigh more than the same one written in any of them.
 */

import { ERROR_NAME } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

const operatorOf = (e: SyntaxNode | null): string | undefined => (e?.type === 'binary_expression' ? e.childForFieldName('operator')?.type : undefined);

/** Whether an `if` only hands on an error it found: `if err != nil { return nil, fmt.Errorf("…: %w", err) }`. */
function handsErrorOn(n: SyntaxNode): boolean {
  const condition = n.childForFieldName('condition');
  if (n.childForFieldName('alternative') || condition?.type !== 'binary_expression' || condition.childForFieldName('operator')?.type !== '!=' || condition.childForFieldName('right')?.type !== 'nil') return false;
  const statements = (n.childForFieldName('consequence')?.namedChildren ?? []).filter((st) => st.type !== 'comment');
  return ERROR_NAME.test(condition.childForFieldName('left')!.text) && statements.length === 1 && statements[0]!.type === 'return_statement';
}

export function goComplexity(fn: SyntaxNode): number {
  let total = 0;
  const inside = (n: SyntaxNode, nesting: number): void => n.namedChildren.forEach((c) => visit(c, nesting));
  /** An `if`, or the one that follows an `else`: that one adds one, and nothing for where it stands. */
  const branch = (n: SyntaxNode, nesting: number, follows: boolean): void => {
    total += follows ? 1 : 1 + nesting;
    const alternative = n.childForFieldName('alternative');
    for (const c of n.namedChildren) {
      if (c === alternative && c.type === 'if_statement') branch(c, nesting, true);
      else if (c === alternative) {
        total += 1;
        inside(c, nesting + 1);
      } else visit(c, c.type === 'block' ? nesting + 1 : nesting);
    }
  };
  const visit = (n: SyntaxNode, nesting: number): void => {
    switch (n.type) {
      case 'func_literal':
        return;
      case 'if_statement':
        if (handsErrorOn(n)) return inside(n, nesting);
        return branch(n, nesting, false);
      case 'for_statement':
      case 'expression_switch_statement':
      case 'type_switch_statement':
      case 'select_statement':
        total += 1 + nesting;
        return n.namedChildren.forEach((c) => visit(c, /(block|_case)$/.test(c.type) ? nesting + 1 : nesting));
      case 'goto_statement':
        total += 1;
        return;
      case 'break_statement':
      case 'continue_statement':
        // One that says which loop it leaves
        if (n.namedChildren.some((c) => c.type === 'label_name')) total += 1;
        return;
      case 'binary_expression': {
        const operator = operatorOf(n);
        let parent = n.parent;
        while (parent?.type === 'parenthesized_expression') parent = parent.parent;
        if ((operator === '&&' || operator === '||') && operatorOf(parent) !== operator) total += 1;
        return inside(n, nesting);
      }
      default:
        return inside(n, nesting);
    }
  };
  fn.namedChildren.forEach((c) => visit(c, 0));
  return total;
}

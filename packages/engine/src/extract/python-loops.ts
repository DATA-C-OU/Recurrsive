/**
 * Loops in Python whose iterations could run together: the readings of
 * ./ts-loops.ts on the tree-sitter syntax tree, so that one rule means one
 * thing in both languages. A `for` loop is reported when it awaits work of
 * its iterations and no iteration depends on the one before.
 */

import { SHARED_CONNECTION } from './ts-loops.js';
import type { SyntaxNode } from './syntax-tree.js';

/** Methods that change a collection in place (`append` and `extend` gather results, as `push` does). */
const MUTATING_METHOD = /^(add|update|remove|discard|clear|pop|popitem|insert|sort|reverse|setdefault)$/;
/** Awaiting one of these in a loop is already batching. */
const BATCHING = /^(?:asyncio\.)?(?:gather|wait|as_completed)$/;
/** A list written out in the loop of no more than this many items gains nothing from running together. */
const FEW_ITEMS = 3;

/**
 * What makes an iteration depend on the others: it may end the loop or skip
 * the rest, it yields (a generator hands each result to its consumer in
 * order, when the consumer asks), or it declares that it writes names of an
 * outer scope.
 */
const LEAVES_OR_SHARES: ReadonlySet<string> = new Set(['break_statement', 'continue_statement', 'return_statement', 'yield', 'global_statement', 'nonlocal_statement']);

/** Code written inside a loop that runs elsewhere, or later. */
const runsElsewhere = (n: SyntaxNode): boolean => n.type === 'function_definition' || n.type === 'lambda' || n.type === 'class_definition';

/** Every node under one, itself included, without what runs elsewhere. */
function* within(n: SyntaxNode): Generator<SyntaxNode> {
  yield n;
  for (const child of n.namedChildren) if (!runsElsewhere(child)) yield* within(child);
}

/** The first node under one, wherever in it, that is what is looked for. */
function first(n: SyntaxNode, is: (n: SyntaxNode) => boolean): SyntaxNode | undefined {
  if (is(n)) return n;
  for (const child of n.namedChildren) {
    const found = first(child, is);
    if (found) return found;
  }
  return undefined;
}

const identifiers = (n: SyntaxNode | null): string[] => (!n ? [] : n.type === 'identifier' ? [n.text] : n.namedChildren.flatMap(identifiers));

/** What a statement binds or writes to: the target of an assignment, of a loop, of `:=` or of `as`. */
function targetOf(n: SyntaxNode): SyntaxNode | null {
  if (n.type === 'assignment' || n.type === 'augmented_assignment' || n.type === 'for_statement') return n.childForFieldName('left');
  if (n.type === 'named_expression') return n.childForFieldName('name');
  if (n.type === 'as_pattern') return n.childForFieldName('alias');
  return null;
}

/** The name an attribute or an item is reached from: `a` of `a.b[c].d`. */
function rootOf(n: SyntaxNode | null): string | undefined {
  if (!n) return undefined;
  if (n.type === 'identifier') return n.text;
  if (n.type === 'attribute') return rootOf(n.childForFieldName('object'));
  if (n.type === 'subscript') return rootOf(n.childForFieldName('value'));
  return undefined;
}

/** A target's plain names (`x`, `a, b`) and the names it writes through (`self` of `self.count`, `seen` of `seen[key]`). */
function namesOf(target: SyntaxNode | null): { plain: string[]; through: Array<string | undefined> } {
  if (!target) return { plain: [], through: [] };
  if (target.type === 'identifier') return { plain: [target.text], through: [] };
  if (target.type === 'attribute' || target.type === 'subscript') return { plain: [], through: [rootOf(target)] };
  const parts = target.namedChildren.map(namesOf);
  return { plain: parts.flatMap((p) => p.plain), through: parts.flatMap((p) => p.through) };
}

/** The names a call is made on, through every step of its chain, and the names it is handed. */
function handedNames(call: SyntaxNode): string[] {
  const names: string[] = [];
  const held = (n: SyntaxNode | null): void => {
    if (n?.type === 'identifier') names.push(n.text);
    else if (n?.type === 'attribute') names.push(n.childForFieldName('attribute')?.text ?? '');
    else if (n?.type === 'keyword_argument') held(n.childForFieldName('value'));
  };
  let on = call.childForFieldName('function');
  while (on && (on.type === 'attribute' || on.type === 'call')) {
    on = on.type === 'attribute' ? on.childForFieldName('object') : on.childForFieldName('function');
    if (on && on.type !== 'call') held(on);
  }
  call.childForFieldName('arguments')?.namedChildren.forEach(held);
  return names;
}

/** A question put to the person at the terminal and awaited: aioconsole's, prompt_toolkit's, questionary's. */
const ASKS = /(?:^|\.)(?:ainput|prompt_async|(?:unsafe_)?ask_async)$/;

/** Whether a call puts a question to a person: one of those, or the runtime's own `input` handed to a thread or called where it is written. */
const isQuestion = (call: SyntaxNode): boolean => {
  const name = call.childForFieldName('function')?.text ?? '';
  return ASKS.test(name) || name === 'input' || (/(?:^|\.)(?:to_thread|run_sync|run_in_executor)$/.test(name) && handedNames(call).includes('input'));
};

/** Whether a call puts a question to a person, itself or by a function of its file. */
function asksAPerson(call: SyntaxNode): boolean {
  if (isQuestion(call)) return true;
  const named = call.childForFieldName('function');
  const name = named?.type === 'identifier' ? named.text : named?.type === 'attribute' && named.childForFieldName('object')?.text === 'self' ? named.childForFieldName('attribute')?.text : undefined;
  if (name === undefined) return false;
  let file = call;
  while (file.parent) file = file.parent;
  const its = first(file, (n) => n.type === 'function_definition' && n.childForFieldName('name')?.text === name);
  return its !== undefined && first(its, (n) => n.type === 'call' && isQuestion(n)) !== undefined;
}

/** The function a node is written in (the module when in none), and the names its parameters bind. */
function scopeOf(n: SyntaxNode): { scope: SyntaxNode; parameters: string[] } {
  let at: SyntaxNode = n;
  while (at.parent && at.type !== 'function_definition') at = at.parent;
  return { scope: at, parameters: at.type === 'function_definition' ? identifiers(at.childForFieldName('parameters')) : [] };
}

/** What a context manager handed over (`async with pool.acquire() as conn`): one resource, used in order. */
function handedByWith(loop: SyntaxNode, body: SyntaxNode): Set<string> {
  const names = new Set<string>();
  const of = (statement: SyntaxNode): void => {
    const clause = statement.namedChildren.find((c) => c.type === 'with_clause');
    if (!clause) return;
    for (const n of within(clause)) if (n.type === 'as_pattern') identifiers(n.childForFieldName('alias')).forEach((name) => names.add(name));
  };
  for (let at = loop.parent; at; at = at.parent) if (at.type === 'with_statement') of(at);
  for (const n of within(body)) if (n.type === 'with_statement') of(n);
  return names;
}

/**
 * Whether a loop awaits work of its iterations: an await whose value is used,
 * or that is given a name the iteration binds. One that takes nothing from
 * the iteration and gives nothing back (`await asyncio.sleep(0)`) is a wait
 * between iterations.
 */
function awaitsIterationWork(body: SyntaxNode, bound: ReadonlySet<string>): boolean {
  const mentions = (n: SyntaxNode): boolean => {
    for (const x of within(n)) {
      if (x.type !== 'identifier' || !bound.has(x.text)) continue;
      const isAttributeName = x.parent?.type === 'attribute' && x.parent.childForFieldName('attribute')?.startIndex === x.startIndex;
      if (!isAttributeName) return true;
    }
    return false;
  };
  for (const n of within(body)) if (n.type === 'await' && (n.parent?.type !== 'expression_statement' || mentions(n))) return true;
  return false;
}

/**
 * Whether a `for` loop awaits work that could run together: it is not
 * `async for` (sequencing asked for) nor over a few items written out, it
 * awaits work of its iterations, and no iteration depends on the one before:
 * no `break`, `continue`, `return` or `yield`, no write to a name of the enclosing
 * function or through one, no change in place of an outer collection, no
 * awaited call on one connection or transaction, no question to a person
 * (there is one of them, who answers one at a time), and no batching already.
 */
export function awaitsParallelWork(loop: SyntaxNode): boolean {
  const body = loop.childForFieldName('body');
  if (loop.type !== 'for_statement' || !body || loop.text.startsWith('async')) return false;
  const over = loop.childForFieldName('right');
  if (over && (over.type === 'list' || over.type === 'tuple') && over.namedChildren.length <= FEW_ITEMS && !over.namedChildren.some((c) => c.type === 'list_splat')) return false;

  const { scope, parameters } = scopeOf(loop);
  const outer = new Set(parameters);
  for (const n of within(scope)) if (n.startIndex < loop.startIndex) namesOf(targetOf(n)).plain.forEach((name) => outer.add(name));
  const local = new Set(namesOf(loop.childForFieldName('left')).plain);
  const targets = new Set(local);
  for (const n of within(body)) for (const name of namesOf(targetOf(n)).plain) if (!outer.has(name)) local.add(name);
  if (!awaitsIterationWork(body, local)) return false;

  const connections = handedByWith(loop, body);
  for (const n of within(body)) {
    if (LEAVES_OR_SHARES.has(n.type)) return false;
    const { plain, through } = namesOf(targetOf(n));
    if (plain.some((name) => outer.has(name) && !targets.has(name))) return false;
    if (through.some((root) => !root || !local.has(root))) return false;
    if (n.type === 'call') {
      const fn = n.childForFieldName('function');
      if (fn?.type === 'attribute' && MUTATING_METHOD.test(fn.childForFieldName('attribute')?.text ?? '')) {
        const root = rootOf(fn.childForFieldName('object'));
        if (!root || !local.has(root)) return false;
      }
    }
    if (n.type === 'await') {
      const call = n.namedChildren.find((c) => c.type === 'call');
      if (!call) continue;
      if (BATCHING.test(call.childForFieldName('function')?.text ?? '') || asksAPerson(call)) return false;
      if (handedNames(call).some((name) => SHARED_CONNECTION.test(name) || connections.has(name))) return false;
    }
  }
  return true;
}

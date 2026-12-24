/**
 * What each function of a Python file reads, writes and hands on, for
 * ./saved-over.ts: a read under an `except` that answers with an empty value,
 * and the writes that replace what is there. Files by `open`, `pathlib` and
 * what loads and saves one by its path; stores by what is asked and given
 * under a key.
 */

import type { FactLocation, SavedOverFact } from '@recurrsive/core';
import { addUnder, appendAll } from '@recurrsive/core';
import { PUTS_IN } from './python-names.js';
import { keywordArguments, lastName, LISTS, parameterNames, positional, strValue, unwrapped } from './python-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';
import { answerOf, beginning, Gives, isBeginning, savedOver, TELLS_APART, type Place, type Said, type Unit } from './saved-over.js';

/** Exceptions that say there is nothing there, and nothing else. */
const ABSENCE = /(^|\.)(FileNotFoundError|KeyError|\w*NotFound\w*|\w*DoesNotExist|NoSuchKey|EOFError|ModuleNotFoundError)$/;
/** Calls that open a file by its first argument. */
const OPENS = /^((io|codecs|aiofiles|gzip|bz2|lzma|builtins)\.)?open$/;
/** Calls that give a file's content by its path, and those that write one: the path's place among the arguments. */
const LOADS = /^(np|numpy|torch|joblib)\.load$|^(pd|pandas|pl|polars)\.(read_(csv|json|parquet|pickle|excel|feather))$/;
const SAVES: Readonly<Record<string, { path: number; value: number }>> = {
  'np.save': { path: 0, value: 1 }, 'numpy.save': { path: 0, value: 1 }, 'torch.save': { path: 1, value: 0 }, 'joblib.dump': { path: 1, value: 0 },
};
const TABLE_SAVES = /^(to_(csv|json|parquet|pickle|excel|feather)|write_(csv|json|parquet))$/;
const STORE_READS: ReadonlySet<string> = new Set(['get', 'hget', 'hgetall', 'read', 'load', 'get_item']);
const STORE_WRITES: ReadonlySet<string> = new Set(['set', 'hset', 'setex', 'put', 'write', 'save', 'set_item']);
/** Calls that put a file in the place of another. */
const MOVES = /^(os\.(replace|rename)|shutil\.move)$/;

const FUNCTIONS: ReadonlySet<string> = new Set(['function_definition', 'lambda']);
const LEAVES: ReadonlySet<string> = new Set(['return_statement', 'raise_statement', 'continue_statement', 'break_statement']);
const EMPTY_CALLS: ReadonlySet<string> = new Set(['dict', 'list', 'set', 'tuple', 'OrderedDict', 'defaultdict', 'Counter', 'DataFrame']);

const calleeOf = (call: SyntaxNode): SyntaxNode | null => call.childForFieldName('function');
const statements = (block: SyntaxNode | null | undefined): readonly SyntaxNode[] => (block?.namedChildren ?? []).filter((c) => c.type !== 'comment');

/** Every node under these, functions written inside left to themselves. */
function* inside(nodes: readonly SyntaxNode[]): Iterable<SyntaxNode> {
  const waiting = [...nodes].reverse();
  for (let n = waiting.pop(); n; n = waiting.pop()) {
    yield n;
    if (FUNCTIONS.has(n.type) || n.type === 'class_definition') continue;
    for (let i = n.namedChildren.length - 1; i >= 0; i--) waiting.push(n.namedChildren[i]!);
  }
}

/** `self.x` as every method of the class knows it. */
function keptName(n: SyntaxNode): string | undefined {
  if (n.type !== 'attribute') return undefined;
  const on = n.childForFieldName('object');
  return on?.type === 'identifier' && (on.text === 'self' || on.text === 'cls') ? `this.${n.childForFieldName('attribute')?.text ?? ''}` : undefined;
}

/** The names an expression is made of: its variables, what the object keeps, and the answers of the calls in it. */
function namesIn(of: SyntaxNode | null | undefined | ReadonlyArray<SyntaxNode | null | undefined>): string[] {
  const names = new Set<string>();
  const waiting = [of].flat().filter((n) => n !== null && n !== undefined);
  for (let n = waiting.pop(); n; n = waiting.pop()) {
    if (n.type === 'identifier') { names.add(n.text); continue; }
    const kept = keptName(n);
    if (kept !== undefined) { names.add(kept); continue; }
    if (n.type === 'attribute') { const on = n.childForFieldName('object'); if (on) waiting.push(on); continue; }
    if (n.type === 'keyword_argument') { const value = n.childForFieldName('value'); if (value) waiting.push(value); continue; }
    if (n.type === 'call') {
      names.add(answerOf(n.startIndex));
      const callee = calleeOf(n);
      // what a method is called on is in its answer; a function's own name is not
      if (callee && callee.type !== 'identifier' && keptName(callee) === undefined) waiting.push(callee);
      const args = n.childForFieldName('arguments');
      if (args) waiting.push(args);
      continue;
    }
    for (const c of n.namedChildren) waiting.push(c);
  }
  return [...names];
}

/** The names a target gives a value to: `x`, `self.x`, and what an item is put into (`x[k] = v`). */
function targets(target: SyntaxNode | null | undefined): string[] {
  if (!target) return [];
  if (target.type === 'identifier') return [target.text];
  const kept = keptName(target);
  if (kept !== undefined) return [kept];
  if (target.type === 'subscript') return targets(target.childForFieldName('value'));
  return LISTS.has(target.type) || target.type === 'as_pattern_target' ? target.namedChildren.flatMap(targets) : [];
}

const textOf = (n: SyntaxNode): string => {
  const x = unwrapped(n);
  // `str(path)` is the same file
  if (x.type === 'call' && calleeOf(x)?.text === 'str' && positional(x)[0]) return textOf(positional(x)[0]!);
  return keptName(x) ?? x.text;
};
const said = (n: SyntaxNode): Said => ({ names: namesIn(n), text: textOf(n) });
const file = (n: SyntaxNode): Place => ({ kind: 'file', at: textOf(n), key: [] });

/** A value there is nothing in: an empty list or record, one whose every field is empty or plain, or what the program names as its beginning. */
function isEmpty(n: SyntaxNode | null | undefined, depth = 0): boolean {
  if (!n || depth > 4) return false;
  const x = unwrapped(n);
  if (x.type === 'list' || x.type === 'tuple' || x.type === 'set') return depth === 0 ? x.namedChildren.length === 0 : x.namedChildren.every((c) => isPlain(c, depth + 1));
  if (x.type === 'dictionary') return x.namedChildren.every((c) => c.type === 'pair' && isPlain(c.childForFieldName('value'), depth + 1));
  if (x.type === 'expression_list') return x.namedChildren.length > 0 && x.namedChildren.some((c) => isEmpty(c, depth + 1)) && x.namedChildren.every((c) => isPlain(c, depth + 1));
  if (x.type === 'call') {
    const callee = calleeOf(x);
    const args = positional(x);
    if (!callee) return false;
    if (EMPTY_CALLS.has(lastName(callee) ?? '')) return keywordArguments(x).size === 0 && args.every((a) => a.type === 'identifier' || a.type === 'lambda' || isEmpty(a, depth + 1)) && (args.length === 0 || lastName(callee) === 'defaultdict' || isBeginning(args[0]!.text));
    return isBeginning(callee.text) || (/\.copy$|^(copy\.)?(deep)?copy$/.test(callee.text) && isBeginning(args[0]?.text ?? callee.childForFieldName('object')?.text ?? ''));
  }
  return (x.type === 'identifier' || x.type === 'attribute') && isBeginning(x.text);
}
const PLAIN: ReadonlySet<string> = new Set(['string', 'integer', 'float', 'true', 'false', 'none']);
const isPlain = (n: SyntaxNode | null | undefined, depth: number): boolean => n !== null && n !== undefined && (PLAIN.has(n.type) || isEmpty(n, depth));

/** No code has more files open at once in one place than this. */
const MOST_HANDLES = 32;

/** A file held open under a name, from one place of the code to another. */
interface Handle { name: string; place: Place; writes: boolean; at: number; within: readonly SyntaxNode[] }

class FunctionReading {
  readonly unit: Unit;
  private readonly body: readonly SyntaxNode[];
  private readonly handles: Handle[] = [];
  private readonly aliases = new Map<string, ReadonlySet<string>>();
  /** Where each variable was given a value, in order, and whether it was an empty one. */
  private readonly begun = new Map<string, Array<{ at: number; empty: boolean }>>();

  constructor(private readonly fn: SyntaxNode | undefined, body: readonly SyntaxNode[], name: string, owner: string | undefined, private readonly loc: (n: SyntaxNode) => FactLocation) {
    this.body = body;
    const params = fn ? parameterNames(fn) : [];
    if (owner !== undefined && (params[0] === 'self' || params[0] === 'cls')) params.shift();
    this.unit = { name, owner, params, gives: new Gives(), reads: [], writes: [], calls: [], returns: [], asked: new Set(), empties: new Set() };
  }

  read(): Unit {
    const { unit } = this;
    const all = [...inside(this.body)].filter((n) => n !== this.fn);
    const returns = new Set<string>();
    const asked = new Set<string>();
    const empties = new Set<string>();
    const tries: SyntaxNode[] = [];
    for (const n of all) {
      this.gives(n);
      if (n.type === 'assignment' && isEmpty(n.childForFieldName('right'))) for (const name of targets(n.childForFieldName('left'))) if (name.startsWith('this.') && n.childForFieldName('left')?.type !== 'subscript') empties.add(name);
      if (n.type === 'return_statement') for (const name of namesIn(n)) returns.add(name);
      else if (n.type === 'if_statement') for (const name of this.leavesWhenEmpty(n)) asked.add(name);
      else if (n.type === 'try_statement') tries.push(n);
    }
    unit.returns = [...returns];
    unit.asked = asked;
    unit.empties = empties;
    for (const n of all) if (n.type === 'call') this.call(n);
    for (const n of all) if (n.type === 'call') this.writtenTo(n);
    const direct = [...unit.writes];
    for (const n of all) if (n.type === 'call') this.moved(n, direct);
    for (const t of tries) this.tried(t);
    return unit;
  }

  /** What a statement gives names, and what it holds open. */
  private gives(n: SyntaxNode): void {
    const { gives } = this.unit;
    if (n.type === 'assignment' || n.type === 'augmented_assignment' || n.type === 'named_expression') {
      const left = n.childForFieldName('left') ?? n.childForFieldName('name');
      const right = n.childForFieldName('right') ?? n.childForFieldName('value');
      if (!left || !right) return;
      const value = said(right);
      const into = left.type === 'subscript' || n.type === 'augmented_assignment';
      for (const name of targets(left)) {
        gives.add(name, value, into);
        if (!into) addUnder(this.begun, name, { at: n.startIndex, empty: isEmpty(right) });
      }
      const opened = this.opened(unwrapped(right));
      if (opened && left.type === 'identifier') this.handles.push({ ...opened, name: left.text, at: n.startIndex, within: this.body });
    } else if (n.type === 'for_statement') {
      const over = n.childForFieldName('right');
      if (over) for (const name of targets(n.childForFieldName('left'))) gives.add(name, { names: namesIn(over), text: '' });
    } else if (n.type === 'with_statement') {
      this.held(n);
    } else if (n.type === 'expression_statement') {
      // `rows.append(row)`, `state.update(new)`
      const call = n.namedChildren[0] ? unwrapped(n.namedChildren[0]) : undefined;
      const callee = call?.type === 'call' ? calleeOf(call) : undefined;
      if (call && callee?.type === 'attribute' && PUTS_IN.has(callee.childForFieldName('attribute')?.text ?? '')) {
        for (const name of targets(callee.childForFieldName('object'))) gives.add(name, { names: namesIn(call.childForFieldName('arguments')), text: '' }, true);
      }
    }
  }

  /** `with open(path) as f:`: the file, by the name it has in the body. */
  private held(n: SyntaxNode): void {
    const body = n.childForFieldName('body');
    if (!body) return;
    for (const item of n.namedChildren.find((c) => c.type === 'with_clause')?.namedChildren ?? []) {
      const as = item.childForFieldName('value');
      const [value, target] = as?.type === 'as_pattern' ? [as.namedChildren[0], as.childForFieldName('alias') ?? as.namedChildren[1]] : [as, undefined];
      const name = targets(target)[0];
      if (!value || name === undefined) continue;
      const call = unwrapped(value);
      const opened = this.opened(call);
      if (opened) this.handles.push({ ...opened, name, at: n.startIndex, within: [body] });
      else if (call.type === 'call' && /(^|\.)NamedTemporaryFile$/.test(calleeOf(call)?.text ?? '')) this.handles.push({ name, writes: true, at: n.startIndex, within: [body], place: { kind: 'file', at: `${name}.name`, key: [] } });
    }
  }

  /** The file a call opens, and whether what was there is gone once it has. */
  private opened(call: SyntaxNode): Omit<Handle, 'name' | 'at' | 'within'> | undefined {
    const callee = call.type === 'call' ? calleeOf(call) : undefined;
    if (!callee) return undefined;
    const args = positional(call);
    const byPath = OPENS.test(callee.text);
    const on = !byPath && callee.type === 'attribute' && callee.childForFieldName('attribute')?.text === 'open' ? callee.childForFieldName('object') : undefined;
    const path = byPath ? args[0] ?? keywordArguments(call).get('file') : on;
    if (!path) return undefined;
    const mode = keywordArguments(call).get('mode') ?? args[byPath ? 1 : 0];
    const written = mode ? strValue(mode) : 'r';
    if (written === undefined || /[a+x]/.test(written)) return undefined;
    return { place: file(path), writes: written.includes('w') };
  }

  /** What a call reads without opening it first: the place, or undefined. */
  private readBy(call: SyntaxNode): Place | undefined {
    const callee = calleeOf(call);
    if (!callee) return undefined;
    const args = positional(call);
    const name = lastName(callee) ?? '';
    const on = callee.type === 'attribute' ? callee.childForFieldName('object') : undefined;
    if (on && (name === 'read_text' || name === 'read_bytes')) return file(on);
    if (LOADS.test(callee.text) && args[0]) return file(args[0]);
    const opened = this.opened(call);
    if (opened && !opened.writes) return opened.place;
    if (on && STORE_READS.has(name) && args[0] && isStore(on)) return { kind: 'store', at: textOf(on), key: args.map(textOf) };
    return undefined;
  }

  private call(call: SyntaxNode): void {
    const { unit } = this;
    const callee = calleeOf(call);
    if (!callee) return;
    const args = positional(call);
    const name = lastName(callee) ?? '';
    const on = callee.type === 'attribute' ? callee.childForFieldName('object') : undefined;
    const when = this.runsWhen(call);
    const write = (place: Place, from: readonly string[]): void => { unit.writes.push({ place, from, when, at: call.startIndex, loc: this.loc(call) }); };
    if (on && (name === 'write_text' || name === 'write_bytes') && args[0]) write(file(on), namesIn(args[0]));
    else if (SAVES[callee.text]) {
      const { path, value } = SAVES[callee.text]!;
      if (args[path]) write(file(args[path]), namesIn(args[value]));
    } else if (on && TABLE_SAVES.test(name) && args[0]) write(file(args[0]), namesIn(on));
    else if (on && STORE_WRITES.has(name) && args.length >= 2 && isStore(on)) write({ kind: 'store', at: textOf(on), key: args.slice(0, -1).map(textOf) }, namesIn(args[args.length - 1]));
    const own = callee.type === 'attribute' && keptName(callee) !== undefined;
    if (callee.type !== 'identifier' && !own) return;
    unit.calls.push({
      to: name, own, answer: answerOf(call.startIndex), when, at: call.startIndex,
      args: [...args.map(said), ...[...keywordArguments(call)].map(([as, value]) => ({ ...said(value), as }))],
    });
  }

  /** What a call writes to a file held open: everything handed to one that names it (`json.dump(data, f)`, `f.write(text)`, `writer.writerows(rows)`). */
  private writtenTo(call: SyntaxNode): void {
    const callee = calleeOf(call);
    const on = callee?.type === 'attribute' ? callee.childForFieldName('object') : undefined;
    const handed = (call.childForFieldName('arguments')?.namedChildren ?? []).map((a) => (a.type === 'keyword_argument' ? a.childForFieldName('value') : a));
    // `json.dump(data, open(path, "w"))` opens it where it is handed over
    const opened = [on, ...handed].flatMap((x) => (x?.type === 'call' ? this.opened(x) ?? [] : [])).find((o) => o.writes);
    const named = new Set([on, ...handed].flatMap((x) => (x?.type === 'identifier' ? [x.text] : [])));
    const handle = opened ? { ...opened, name: '' } : named.size === 0 ? undefined : this.heldAs(named, call);
    if (!handle) return;
    const from = namesIn(handed).filter((name) => name !== handle.name);
    if (from.length > 0) this.unit.writes.push({ place: handle.place, from, when: this.runsWhen(call), at: call.startIndex, loc: this.loc(call) });
  }

  /** The file open for writing where a call is, under one of these names or under what one of them was made of (`csv.writer(f)`): the one opened last. */
  private heldAs(named: ReadonlySet<string>, call: SyntaxNode): Handle | undefined {
    // They are listed in the order they were opened: from the last one opened before the call, back
    let low = 0;
    let high = this.handles.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.handles[middle]!.at <= call.startIndex) low = middle + 1;
      else high = middle;
    }
    return this.handles.slice(Math.max(0, low - MOST_HANDLES), low).reverse().find((h) =>
      h.writes && h.within.some((w) => w.startIndex <= call.startIndex && w.endIndex >= call.endIndex) && [...this.passedAs(h.name)].some((n) => named.has(n)));
  }

  /** The names what is held open goes by. */
  private passedAs(name: string): ReadonlySet<string> {
    const known = this.aliases.get(name) ?? this.unit.gives.madeOf([name]);
    this.aliases.set(name, known);
    return known;
  }

  /** A file written beside another and put in its place is written there. */
  private moved(call: SyntaxNode, writes: Unit['writes']): void {
    const callee = calleeOf(call);
    if (!callee) return;
    const args = positional(call);
    const on = callee.type === 'attribute' ? callee.childForFieldName('object') : undefined;
    const [from, to] = MOVES.test(callee.text) ? args : on && /^(replace|rename)$/.test(callee.childForFieldName('attribute')?.text ?? '') && args.length === 1 ? [on, args[0]] : [];
    if (!from || !to) return;
    const moved = textOf(from);
    appendAll(this.unit.writes, writes.filter((w) => w.place.kind === 'file' && w.place.at === moved)
      .map((w) => ({ ...w, place: file(to), when: [...w.when, ...this.runsWhen(call)] })));
  }

  /** The names that must hold something for a node to run: `if data:` around it, `data and save(data)`. */
  private runsWhen(n: SyntaxNode): string[] {
    const names: string[] = [];
    for (let at = n; at.parent && at.parent !== this.fn; at = at.parent) {
      if (at.parent.type === 'if_statement' && at.parent.childForFieldName('consequence') === at) appendAll(names, holdsSomething(at.parent.childForFieldName('condition')));
    }
    return names;
  }

  /** `if not data: return`: the names nothing is done without. */
  private leavesWhenEmpty(n: SyntaxNode): string[] {
    const last = statements(n.childForFieldName('consequence')).at(-1);
    if (!last || !LEAVES.has(last.type)) return [];
    const condition = n.childForFieldName('condition');
    return condition ? emptyNames(unwrapped(condition)) : [];
  }

  /** A `try`: each read in it, and what is held in its place when it fails. */
  private tried(t: SyntaxNode): void {
    const body = t.childForFieldName('body');
    if (!body) return;
    const handler = t.namedChildren.find((c) => c.type === 'except_clause' && takesFailureForAbsence(c));
    if (!handler) return;
    const goesOn = [body, ...t.namedChildren.filter((c) => c.type === 'else_clause')];
    const inTry = new Gives();
    const given = this.givenIn(goesOn);
    for (const g of given) inTry.add(g.name, { names: g.names, text: '' });
    const opened = this.handles.filter((h) => !h.writes && h.within.some((w) => w.startIndex >= t.startIndex && w.endIndex <= t.endIndex)).slice(0, MOST_HANDLES);
    const last = statements(handler.namedChildren.at(-1)).at(-1);
    const instead = new Map(this.givenIn([handler]).map((g) => [g.name, g.empty]));
    const answersEmpty = last?.type === 'return_statement' && isEmpty(last.namedChildren[0]);
    const goesOnAfter = !last || !LEAVES.has(last.type);
    for (const n of inside([body])) {
      if (n.type !== 'call' || nearestTry(n) !== t) continue;
      const place = this.readBy(n);
      if (!place) continue;
      // What holds what was read: names given it, by the call itself or through the file it holds open
      const read = inTry.madeOf([answerOf(n.startIndex), ...opened.filter((h) => place.kind === 'file' && h.place.at === place.at).map((h) => h.name)]);
      const answers = answersEmpty && this.answersWith(this.unit.gives.madeOf(read));
      // It goes on: what it was to read, and the handler gives nothing else, is what it was before
      const before = goesOnAfter ? given.map((g) => g.name).filter((name) => read.has(name) && !instead.has(name)) : [];
      const into = [...new Set([...[...instead].flatMap(([name, empty]) => (empty && read.has(name) ? [name] : [])), ...before.filter((name) => this.beganEmpty(name, t))])];
      const unchanged = [...new Set(before)].filter((name) => name.startsWith('this.') && !into.includes(name));
      if (into.length === 0 && unchanged.length === 0 && !answers) continue;
      this.unit.reads.push({ place, into, unchanged, returned: answers || this.answersWith(new Set(into)), at: n.startIndex, loc: this.loc(n) });
    }
  }

  private givenIn(blocks: readonly SyntaxNode[]): Array<{ name: string; names: readonly string[]; empty: boolean }> {
    const found: Array<{ name: string; names: readonly string[]; empty: boolean }> = [];
    for (const n of inside(blocks)) {
      if (n.type === 'for_statement') for (const name of targets(n.childForFieldName('left'))) found.push({ name, names: namesIn(n.childForFieldName('right')), empty: false });
      if (n.type === 'expression_statement' && n.namedChildren[0]?.type === 'call') {
        const callee = calleeOf(n.namedChildren[0]);
        if (callee?.type === 'attribute' && PUTS_IN.has(callee.childForFieldName('attribute')?.text ?? '')) for (const name of targets(callee.childForFieldName('object'))) found.push({ name, names: namesIn(n.namedChildren[0].childForFieldName('arguments')), empty: false });
      }
      if (n.type !== 'assignment') continue;
      const right = n.childForFieldName('right');
      const left = n.childForFieldName('left');
      if (right) for (const name of targets(left)) found.push({ name, names: namesIn(right), empty: left?.type !== 'subscript' && isEmpty(right) });
    }
    return found;
  }

  /** Whether the function returns any of these. */
  private answersWith(names: ReadonlySet<string>): boolean {
    return this.unit.returns.some((n) => names.has(n));
  }

  /** Whether a variable was given an empty value before a `try`, last. */
  private beganEmpty(name: string, t: SyntaxNode): boolean {
    return (this.begun.get(name) ?? []).filter((g) => g.at < t.startIndex).at(-1)?.empty === true;
  }
}

/** Whether what `.get(key)` is asked of keeps things beyond the program: by its name, since a dictionary answers the same call. */
const isStore = (on: SyntaxNode): boolean => /redis|store|storage|\bkv\b|_kv\b|\bdb\b|_db\b|bucket|client|repo(sitory)?\b/i.test(on.text) && on.type !== 'call';

/** The innermost `try` whose body a node is in. */
function nearestTry(n: SyntaxNode): SyntaxNode | undefined {
  for (let at = n; at.parent; at = at.parent) {
    if (FUNCTIONS.has(at.type)) return undefined;
    if (at.parent.type === 'try_statement' && at.parent.childForFieldName('body') === at) return at.parent;
  }
  return undefined;
}

/** Whether an `except` answers a failure as it would an absence: it catches more than an absence, and neither asks which it was, keeps the old data aside, nor gives up. */
function takesFailureForAbsence(clause: SyntaxNode): boolean {
  const body = clause.namedChildren.at(-1);
  if (!body || body.type !== 'block') return false;
  const caught = clause.namedChildren.filter((c) => c !== body && c.type !== 'comment').flatMap((c) => (c.type === 'as_pattern' ? c.namedChildren.slice(0, 1) : [c])).flatMap((c) => (c.type === 'tuple' ? c.namedChildren : [c]));
  if (caught.length > 0 && caught.every((c) => ABSENCE.test(c.text))) return false;
  for (const n of inside([body])) if (n.type === 'raise_statement') return false;
  // with the comment above its first statement, which the parser gives the clause and not the block
  return !TELLS_APART.test(clause.text);
}

/** `data`, `len(data)`, `data and more`: what a condition says is not empty. */
function holdsSomething(condition: SyntaxNode | null | undefined): string[] {
  if (!condition) return [];
  const x = unwrapped(condition);
  if (x.type === 'identifier') return [x.text];
  if (x.type === 'boolean_operator' && x.childForFieldName('operator')?.type === 'and') return [...holdsSomething(x.childForFieldName('left')), ...holdsSomething(x.childForFieldName('right'))];
  if (x.type === 'call' && calleeOf(x)?.text === 'len') return positional(x).flatMap((a) => targets(a));
  if (x.type === 'comparison_operator' && /^len\(/.test(x.text) && />/.test(x.text)) return holdsSomething(x.namedChildren[0]);
  if (x.type === 'comparison_operator' && /\bis not None$/.test(x.text)) return holdsSomething(x.namedChildren[0]);
  return targets(x);
}

/** `not data`, `len(data) == 0`, `data is None or …`: what a condition says is empty. */
function emptyNames(x: SyntaxNode): string[] {
  if (x.type === 'not_operator') return holdsSomething(x.childForFieldName('argument'));
  if (x.type === 'boolean_operator') return x.childForFieldName('operator')?.type === 'or' ? x.namedChildren.flatMap((c) => emptyNames(unwrapped(c))) : [];
  if (x.type === 'comparison_operator' && (/^len\(.*==\s*0$/s.test(x.text) || /\bis None$/.test(x.text) || /==\s*(\[\]|\{\})$/.test(x.text))) return holdsSomething(x.namedChildren[0]);
  return [];
}

/** Whether a file has anything to follow: a call that may read, under an `except` that answers. Most files have none, and are read no further. */
function hasFailedRead(root: SyntaxNode): boolean {
  const waiting = [root];
  for (let n = waiting.pop(); n; n = waiting.pop()) {
    if (n.type === 'try_statement' && n.namedChildren.some((c) => c.type === 'except_clause' && takesFailureForAbsence(c)) && READS.test(n.childForFieldName('body')?.text ?? '')) return true;
    for (const c of n.namedChildren) if (c.namedChildren.length > 0) waiting.push(c);
  }
  return false;
}
const READS = /\bopen\s*\(|\.read_\w+\(|\bload\s*\(|\.(get|hget|hgetall|read|get_item)\s*\(/;
const WRITES = /\bopen\s*\(|\.(write_\w+|to_\w+|save|dump|set|hset|setex|put|write|set_item)\s*\(/;

/** The reads of a Python file whose failure is taken for nothing there and saved over. */
export function pythonSavedOver(root: SyntaxNode, content: string, loc: (n: SyntaxNode) => FactLocation): SavedOverFact[] {
  if (!/\bexcept\b/.test(content) || !WRITES.test(content) || !hasFailedRead(root)) return [];
  const units: Unit[] = [];
  const visit = (n: SyntaxNode, owner: string | undefined): void => {
    for (const c of n.namedChildren) {
      if (c.type === 'class_definition') {
        const name = c.childForFieldName('name')?.text;
        // What the class begins with is what each object keeps until it is given something else
        const begins = statements(c.childForFieldName('body')).flatMap((s) => (s.type === 'expression_statement' && s.namedChildren[0]?.type === 'assignment' && isEmpty(s.namedChildren[0].childForFieldName('right')) ? targets(s.namedChildren[0].childForFieldName('left')) : []));
        if (begins.length > 0) units.push(beginning(name, begins));
        visit(c, name);
        continue;
      }
      if (c.type === 'function_definition') {
        const body = c.childForFieldName('body');
        if (body) {
          units.push(new FunctionReading(c, [body], c.childForFieldName('name')?.text ?? '', owner, loc).read());
          visit(body, undefined);
        }
        continue;
      }
      visit(c, owner);
    }
  };
  visit(root, undefined);
  units.push(new FunctionReading(undefined, root.namedChildren.filter((c) => c.type !== 'function_definition' && c.type !== 'class_definition' && c.type !== 'decorated_definition'), '', undefined, loc).read());
  return savedOver(units);
}

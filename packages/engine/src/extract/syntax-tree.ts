/**
 * A file's syntax tree as a reader of its language reads it (Python, Go):
 * plain objects, read once from the parser's tree.
 *
 * The parser's own nodes are made anew each time one is asked for (a node's
 * children, its type, its place), across the boundary to native code. The
 * extractor passes over a function several times (its routes, its calls,
 * what its code text is, what a loop awaits), so most of the time spent
 * reading a Python file was spent asking again: on one of 56,000 statements,
 * 0.35 s of 2.8 s was the parse. The tree is walked once, with
 * the parser's cursor, into nodes that hold what the extractor reads; every
 * pass after that is over plain objects, and the parser's tree can be freed.
 *
 * It is also what makes a node one object. The parser keeps the nodes it has
 * handed out in a cache that the garbage collector empties, and between a
 * node being collected and its entry being removed, the same place in the
 * file is handed out as a new object each time: `child === body` was then
 * false for the body itself, and what a `try` holds was read twice, on some
 * runs and not on others. Here a node is made once, so it is itself wherever
 * it is met: under its parent, in its parent's field, as its children's
 * parent.
 */

/** A row and a column, counted from zero, as the parser counts them. */
export interface SyntaxPoint {
  row: number;
  column: number;
}

/** The text a tree was parsed from, and where each line starts in it. */
class SourceText {
  private readonly lineStarts: number[] = [0];

  constructor(readonly source: string) {
    for (let at = source.indexOf('\n'); at !== -1; at = source.indexOf('\n', at + 1)) this.lineStarts.push(at + 1);
  }

  /** The row and column of an index into the text. */
  pointAt(index: number): SyntaxPoint {
    let low = 0;
    let high = this.lineStarts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.lineStarts[middle]! <= index) low = middle;
      else high = middle - 1;
    }
    return { row: low, column: index - this.lineStarts[low]! };
  }
}

const NO_CHILDREN: readonly SyntaxNode[] = Object.freeze([]);
/** From this many children on, a node keeps its fields in a map: looking one up stays quick however long the list. */
const MANY_CHILDREN = 16;

/** A node of the tree: its type, its place, its children, and the children its grammar names by a field. */
export class SyntaxNode {
  // Most nodes are leaves (a name, a number, a sign): they share one empty list
  namedChildren: readonly SyntaxNode[] = NO_CHILDREN;
  children: readonly SyntaxNode[] = NO_CHILDREN;
  private fields: Map<string, SyntaxNode> | undefined;

  constructor(
    readonly type: string,
    readonly startIndex: number,
    readonly endIndex: number,
    readonly parent: SyntaxNode | null,
    /** The field of its parent this node is under (`body`, `left`, `function`), or null. */
    private readonly field: string | null,
    private readonly from: SourceText,
  ) {}

  get text(): string {
    return this.from.source.slice(this.startIndex, this.endIndex);
  }

  get startPosition(): SyntaxPoint {
    return this.from.pointAt(this.startIndex);
  }

  get endPosition(): SyntaxPoint {
    return this.from.pointAt(this.endIndex);
  }

  /** The first child the grammar gives this field, or null. */
  childForFieldName(name: string): SyntaxNode | null {
    if (this.children.length < MANY_CHILDREN) {
      for (const child of this.children) if (child.field === name) return child;
      return null;
    }
    if (!this.fields) {
      this.fields = new Map();
      for (const child of this.children) if (child.field !== null && !this.fields.has(child.field)) this.fields.set(child.field, child);
    }
    return this.fields.get(name) ?? null;
  }

  /** Every child the grammar gives this field: the names of `a, b int`. */
  childrenForFieldName(name: string): SyntaxNode[] {
    return this.children.filter((child) => child.field === name);
  }

  /** The node's children, once the walk has met them all; the named ones are the same list when all are named. */
  hold(children: readonly SyntaxNode[], named: readonly SyntaxNode[]): void {
    this.children = children;
    this.namedChildren = named.length === children.length ? children : named;
  }
}

/** What of the parser's cursor the walk uses. */
export interface TreeCursor {
  nodeType: string;
  nodeTypeId: number;
  nodeIsNamed: boolean;
  startIndex: number;
  endIndex: number;
  /** The grammar's number for the field the current node is under in its parent; 0 when it is under none. */
  currentFieldId: number;
  currentFieldName: string | null;
  gotoFirstChild(): boolean;
  gotoNextSibling(): boolean;
  gotoParent(): boolean;
}

/** The children met so far of every node the walk is still inside, one node's after another's. */
class OpenNodes {
  private readonly children: SyntaxNode[] = [];
  private readonly named: SyntaxNode[] = [];
  /** Where each open node's children begin in the two lists. */
  private readonly from: number[] = [];

  open(): void {
    this.from.push(this.children.length, this.named.length);
  }

  add(node: SyntaxNode, named: boolean): void {
    this.children.push(node);
    if (named) this.named.push(node);
  }

  /** The innermost open node has all its children: it takes them, in lists of exactly their length. */
  close(node: SyntaxNode): void {
    const named = this.from.pop()!;
    const children = this.from.pop()!;
    node.hold(this.children.slice(children), this.named.slice(named));
    this.children.length = children;
    this.named.length = named;
  }
}

/**
 * How deep a tree is read. The passes over a tree go down it by calling
 * themselves, and how deep a call can go depends on what the process has
 * run before, so a file nested thousands of levels deep was read by a
 * server that had been up a while and refused by a fresh command line. One
 * limit, far beyond what code holds (of 13,900 Python files of three large
 * projects one is deeper than 100 levels, none deeper than 200), gives the
 * same answer everywhere.
 */
export const MAX_TREE_DEPTH = 1000;

/**
 * What a grammar puts between a block and its statements, and no language
 * has: Go's since its version 0.25. Its children are read as the block's own,
 * so a reader sees the language and not which grammar read it.
 */
const ONLY_THE_GRAMMARS = 'statement_list';

/** The parser's tree, walked once into plain nodes. A tree deeper than {@link MAX_TREE_DEPTH} is refused. */
export function plainTree(tree: { walk(): TreeCursor }, source: string): SyntaxNode {
  const cursor = tree.walk();
  const text = new SourceText(source);
  // A name is asked of the parser once for each type and field: the cursor makes a new string each time
  const typeNames: string[] = [];
  const fieldNames: Array<string | null> = [];
  const fieldHere = (): string | null => {
    const id = cursor.currentFieldId;
    return id === 0 ? null : (fieldNames[id] ??= cursor.currentFieldName);
  };
  const typeHere = (): string => typeNames[cursor.nodeTypeId] ??= cursor.nodeType;
  const here = (parent: SyntaxNode | null): SyntaxNode => new SyntaxNode(typeHere(), cursor.startIndex, cursor.endIndex, parent, parent && fieldHere(), text);
  const root = here(null);
  if (!cursor.gotoFirstChild()) return root;
  const open = new OpenNodes();
  open.open();
  let parent = root;
  let depth = 1;
  /** How many levels the cursor is below the parent's children: in a list only the grammar has, which may hold another. */
  let inLists = 0;
  const listsOf: number[] = [];
  for (;;) {
    if (typeHere() === ONLY_THE_GRAMMARS && cursor.gotoFirstChild()) {
      inLists++;
      continue;
    }
    const node = here(parent);
    open.add(node, cursor.nodeIsNamed);
    if (cursor.gotoFirstChild()) {
      if (++depth > MAX_TREE_DEPTH) throw new Error(`its code is nested more than ${MAX_TREE_DEPTH} levels deep`);
      open.open();
      parent = node;
      listsOf.push(inLists);
      inLists = 0;
      continue;
    }
    while (!cursor.gotoNextSibling()) {
      if (inLists > 0) {
        cursor.gotoParent();
        inLists--;
        continue;
      }
      open.close(parent);
      if (parent === root) return root;
      cursor.gotoParent();
      parent = parent.parent!;
      inLists = listsOf.pop()!;
      depth--;
    }
  }
}

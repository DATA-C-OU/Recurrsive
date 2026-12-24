/**
 * What a call names, as the call graph follows it. `service.search(q)` names
 * a method of whatever `service` is where it is written: the class a
 * parameter is declared as or filled by, the one the name was last given an
 * object of, or the one an object keeps under it (`self.repo`). Said with
 * that class (`OrderService.search`), the call says itself where it goes:
 * two functions of a file that call different things `service` are told
 * apart.
 */

import type { PythonScopes } from './python-scopes.js';
import { chainOf, lastName, positional, unwrapped } from './python-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';
import { classIn, dependencyOf, ownName } from './python-types.js';
import type { Declared, Parameter } from './python-types.js';

/** An object kept under another name is followed through this many. */
const MOST_NAMES = 4;

const isDefinition = (n: SyntaxNode): boolean => n.type === 'function_definition' || n.type === 'class_definition';

export class PythonReceivers {
  private readonly known = new Map<SyntaxNode, string | undefined>();
  /** What the objects of a class keep under each name, by the class. */
  private readonly kept = new Map<SyntaxNode, Map<string, { value: SyntaxNode; type: SyntaxNode | null }>>();
  private readonly declared: Declared;

  /**
   * @param givenTo - What a name was last given, as it is written.
   * @param isImported - Whether the file imports a name.
   */
  constructor(private readonly scopes: PythonScopes, private readonly givenTo: (name: SyntaxNode) => SyntaxNode | undefined, private readonly isImported: (name: string) => boolean) {
    this.declared = (name) => scopes.declaredAtTop(name);
  }

  /** What a call names: as it is written ({@link chainOf}), with the class of what it is called on when the code says which. */
  named(callee: SyntaxNode): string | undefined {
    if (!this.known.has(callee)) this.known.set(callee, this.read(callee));
    return this.known.get(callee);
  }

  private read(callee: SyntaxNode): string | undefined {
    const written = chainOf(callee);
    if (callee.type !== 'attribute' || written === undefined) return written;
    const cls = this.classOf(callee.childForFieldName('object')!);
    return cls === undefined ? written : `${cls}.${lastName(callee) ?? ''}`;
  }

  /** What an expression gives an object of, by the name the file knows it by: a class, or the function that made it. */
  classOf(e: SyntaxNode, deep = MOST_NAMES): string | undefined {
    const x = unwrapped(e);
    if (deep === 0) return undefined;
    switch (x.type) {
      case 'identifier': {
        const { scope } = this.scopes.nameOf(x);
        const given = this.givenTo(x);
        const p = this.scopes.parameterOf(scope, x.text)?.p;
        if (!given && !p && scope === this.scopes.root && this.isImported(x.text)) return x.text; // what it is, its own file says
        // `engine: Engine = connect()`: what it is declared as, before what gives it
        const declaredAs = given?.parent?.type === 'assignment' ? classIn(given.parent.childForFieldName('type'), this.declared) : undefined;
        return declaredAs ?? (given && !isDefinition(given) ? this.classOf(given, deep - 1) : undefined) ?? (p && this.declaredAs(p));
      }
      case 'attribute': {
        const kept = this.keptUnder(x);
        if (kept) return classIn(kept.type, this.declared) ?? this.classOf(kept.value, deep - 1);
        // A part of an object, by what it is a part of: `OpenAI.chat.completions` for `client.chat.completions`
        const of = this.classOf(x.childForFieldName('object')!, deep - 1);
        return of && `${of}.${lastName(x) ?? ''}`;
      }
      case 'call':
        return this.madeBy(x.childForFieldName('function')!);
      case 'boolean_operator':
        return this.classOf(x.childForFieldName('right')!, deep - 1) ?? this.classOf(x.childForFieldName('left')!, deep - 1);
      default:
        return undefined;
    }
  }

  /** What the objects of a class keep under a name, as a method of the class reads it (`self.repo`). */
  keptUnder(e: SyntaxNode): { value: SyntaxNode; type: SyntaxNode | null } | undefined {
    const object = e.childForFieldName('object');
    const cls = object?.type === 'identifier' ? this.scopes.classCalledOn(object) : undefined;
    return cls && this.keptBy(cls).get(lastName(e) ?? '');
  }

  private declaredAs(p: Parameter): string | undefined {
    const by = dependencyOf(p, this.declared);
    const filled = by && positional(by)[0];
    return classIn(p.type, this.declared) ?? (filled && chainOf(unwrapped(filled)));
  }

  /** What makes an object: a class or a function the file declares or imports, not a method of another object. */
  private madeBy(callee: SyntaxNode): string | undefined {
    let root = callee;
    while (root.type === 'attribute') root = root.childForFieldName('object')!;
    if (root.type !== 'identifier' || this.scopes.nameOf(root).scope !== this.scopes.root) return undefined;
    const given = this.givenTo(root);
    return given === undefined || isDefinition(given) ? chainOf(callee) : undefined;
  }

  /** What the methods of a class, or its own declarations, put under each name of its objects: the first of each. */
  private keptBy(cls: SyntaxNode): Map<string, { value: SyntaxNode; type: SyntaxNode | null }> {
    let kept = this.kept.get(cls);
    if (kept) return kept;
    this.kept.set(cls, kept = new Map());
    const look = (n: SyntaxNode, own: string | undefined): void => {
      if (n.type === 'class_definition') return;
      if (n.type === 'assignment') {
        const left = n.childForFieldName('left');
        const value = n.childForFieldName('right') ?? left;
        const name = left?.type === 'attribute' && left.childForFieldName('object')?.text === own ? lastName(left) : left?.type === 'identifier' && own === undefined ? left.text : undefined;
        if (value && name !== undefined && !kept.has(name) && value.type !== 'none') kept.set(name, { value, type: n.childForFieldName('type') });
      }
      const inside = n.type === 'function_definition' ? ownName(n) : own;
      if (n.type === 'function_definition' && inside === undefined) return;
      for (const c of n.namedChildren) look(c, inside);
    };
    for (const st of cls.childForFieldName('body')?.namedChildren ?? []) look(st, undefined);
    return kept;
  }
}

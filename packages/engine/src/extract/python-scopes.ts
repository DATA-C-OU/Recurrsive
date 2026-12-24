/** The names of a Python file as the language binds them: each belongs to the function, the comprehension or the file that gives it a value. */

import { COMPREHENSIONS, namesOf } from './python-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';
import { handedParameters, ownName, parametersOf } from './python-types.js';
import type { Parameter } from './python-types.js';

/** One name of one scope. */
export interface Name {
  scope: SyntaxNode;
  text: string;
  /** The scope gives it a value of its own (Python binds a name where it is assigned). */
  given?: true;
}

export class PythonScopes {
  private readonly names = new Map<SyntaxNode, Map<string, Name>>();
  private readonly parameters = new Map<SyntaxNode, Map<string, { at: number; p: Parameter }>>();
  private topLevel: Map<string, SyntaxNode> | undefined;

  constructor(readonly root: SyntaxNode) {}

  /** The name of a scope, the same object each time it is asked for. */
  nameIn(scope: SyntaxNode, text: string): Name {
    let names = this.names.get(scope);
    if (!names) this.names.set(scope, names = new Map());
    let name = names.get(text);
    if (!name) names.set(text, name = { scope, text });
    return name;
  }

  /** The name an identifier is, where it is written. */
  nameOf(id: SyntaxNode): Name {
    return this.nameIn(this.scopeOf(id), id.text);
  }

  /** What gives a name its value where it is written: a comprehension or a function that binds it, else the file. */
  private scopeOf(id: SyntaxNode): SyntaxNode {
    const name = id.text;
    let at = id.parent;
    for (; at?.parent; at = at.parent) {
      if (at.type === 'function_definition' && (this.names.get(at)?.get(name)?.given || this.parameterOf(at, name))) return at;
      if (COMPREHENSIONS.has(at.type) && this.loopOver(at, name)) return at;
      if (at.type === 'lambda' && at.childForFieldName('parameters')?.namedChildren.some((p) => p.text === name)) return at;
    }
    return at ?? this.root;
  }

  /** The loop of a comprehension that gives a name its values. */
  loopOver(comprehension: SyntaxNode, name: string): SyntaxNode | undefined {
    return comprehension.namedChildren.find((c) => c.type === 'for_in_clause' && namesOf(c.childForFieldName('left')).includes(name));
  }

  /** The function, or the file, an assignment gives a name in. */
  giving(n: SyntaxNode): SyntaxNode {
    let at = n.parent;
    while (at?.parent && at.type !== 'function_definition') at = at.parent;
    return at ?? this.root;
  }

  /** A parameter of a function: where it is handed, and what it is declared as; -1 for the object a method is called on. */
  parameterOf(fn: SyntaxNode, name: string): { at: number; p: Parameter } | undefined {
    if (fn.type !== 'function_definition') return undefined;
    let all = this.parameters.get(fn);
    if (!all) {
      const own = ownName(fn);
      const handed = handedParameters(fn);
      all = new Map(parametersOf(fn).map((p) => [p.name, { at: p.name === own ? -1 : handed.findIndex((h) => h.name === p.name), p }]));
      this.parameters.set(fn, all);
    }
    return all.get(name);
  }

  /** What the file declares at its top level under a name: a function, a class, or the value a name is given. */
  declaredAtTop(name: string): SyntaxNode | undefined {
    if (!this.topLevel) {
      this.topLevel = new Map();
      for (const st of this.root.namedChildren) {
        const d = st.type === 'decorated_definition' ? st.childForFieldName('definition') : st;
        const given = d?.type === 'expression_statement' && d.namedChildren[0]?.type === 'assignment' ? d.namedChildren[0] : undefined;
        // An import has a name too, and is no value of it: what it stands for is another file's
        const defined = d?.type === 'function_definition' || d?.type === 'class_definition' ? d : undefined;
        const key = given ? given.childForFieldName('left')?.text : defined?.childForFieldName('name')?.text;
        const value = given ? given.childForFieldName('right') : defined;
        if (key !== undefined && value) this.topLevel.set(key, value);
      }
    }
    return this.topLevel.get(name);
  }

  /** Whether code gives a name a value where it is written: it is then no module, whatever the file imports under it. `None`, for a package that is not there, is no value. */
  isGiven(id: SyntaxNode, value: SyntaxNode | undefined): boolean {
    const { scope, given } = this.nameOf(id);
    if (scope !== this.root) return true;
    return given === true && value !== undefined && value.type !== 'none';
  }

  private readonly methods = new Map<SyntaxNode, Map<string, SyntaxNode>>();

  /** The function of the file a call names: one of its top level, or a method of the object's own class (`self.term()`). */
  functionCalled(callee: SyntaxNode): SyntaxNode | undefined {
    if (callee.type === 'identifier') {
      const d = this.declaredAtTop(callee.text);
      return d?.type === 'function_definition' ? d : undefined;
    }
    const object = callee.childForFieldName('object');
    if (callee.type !== 'attribute' || object?.type !== 'identifier') return undefined;
    const cls = this.classCalledOn(object);
    return cls && this.methodsOf(cls).get(callee.childForFieldName('attribute')?.text ?? '');
  }

  /** The class whose object, or which itself, a name is in a method of it (`self`, `cls`). */
  classCalledOn(id: SyntaxNode): SyntaxNode | undefined {
    const { scope } = this.nameOf(id);
    if (scope.type !== 'function_definition' || this.parameterOf(scope, id.text)?.at !== -1) return undefined;
    let at = scope.parent;
    while (at && at.type !== 'class_definition') at = at.parent;
    return at ?? undefined;
  }

  private methodsOf(cls: SyntaxNode): Map<string, SyntaxNode> {
    let methods = this.methods.get(cls);
    if (!methods) {
      methods = new Map();
      for (const st of cls.childForFieldName('body')?.namedChildren ?? []) {
        const d = st.type === 'decorated_definition' ? st.childForFieldName('definition') : st;
        const name = d?.type === 'function_definition' ? d.childForFieldName('name')?.text : undefined;
        if (d && name !== undefined) methods.set(name, d);
      }
      this.methods.set(cls, methods);
    }
    return methods;
  }
}

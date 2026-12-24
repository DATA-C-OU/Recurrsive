/**
 * What the class of a value says of its parts. A framework that makes an
 * object of a request by its class (FastAPI with pydantic) refuses what does
 * not fit, so a field typed as a number is one, a field a method of the class
 * checks is what the method lets through, and going through the names of the
 * object gives the class's own, not the sender's. Read a name at a time, as
 * a value is followed: a class of many fields, each of a class of many,
 * costs no more than the names that are read.
 */

import { ANY_NAME, isItem } from '@recurrsive/core';
import type { SymbolFact } from '@recurrsive/core';
import type { GraphNode } from './call-graph.js';
import type { FactIndex } from './framework.js';

/** An object of a class, or a list of them. */
export interface OfClass {
  cls: GraphNode;
  list?: true | undefined;
}

type Field = NonNullable<SymbolFact['fields']>[number] & { /** The file whose names its type is written in. */ file: string; /** The class that declares it. */ cls: GraphNode };

export class ClassFields {
  private readonly fields = new Map<GraphNode, { named: ReadonlyMap<string, Field>; anyName: boolean }>();

  /** @param checks - Whether a method gives back nothing of what it is handed but what it found allowed. */
  constructor(private readonly ix: FactIndex, private readonly checks: (method: GraphNode) => boolean) {}

  /**
   * What a type written in a file names: an object of a class of the project,
   * or `plain` for one whose values nobody chooses freely: an enumeration, or
   * a type nobody here can read (`CurrentUser`, a package's own), whose
   * values are not taken for the request's.
   */
  named(file: string, type: { type?: string | undefined; list?: true | undefined }): OfClass | 'plain' | undefined {
    if (type.type === undefined) return undefined;
    const cls = this.ix.callGraph.classNamed(file, type.type);
    return cls === undefined || this.ix.symbol(cls)?.enumerates ? 'plain' : { cls, list: type.list };
  }

  /** The object a type of the project names, where a program is held to its types (Go); undefined for a text, or a type nobody here can read. */
  declared(file: string, type: string, list?: true): OfClass | undefined {
    const cls = this.ix.callGraph.classNamed(file, type);
    return cls === undefined ? undefined : { cls, list };
  }

  /** What is at a path of an object: another object, `plain`, or undefined for a text, or what its class does not say. */
  at(of: OfClass, path: string): OfClass | 'plain' | undefined {
    let there: OfClass | 'plain' | undefined = of;
    for (const name of path.split('.')) {
      if (there === undefined || there === 'plain') return there;
      there = this.read(there, name);
    }
    return there;
  }

  private read(of: OfClass, name: string): OfClass | 'plain' | undefined {
    if (of.list) return isItem(name) ? { cls: of.cls } : undefined;
    const { named, anyName } = this.fieldsOf(of.cls);
    if (isItem(name)) return anyName ? undefined : 'plain';
    const field = name === ANY_NAME ? undefined : named.get(name);
    if (!field) return undefined;
    if (field.plain || field.checkedBy?.some((method) => this.checks(`${field.cls}.${method}`))) return 'plain';
    return this.named(field.file, field);
  }

  /** The fields a class and those it is made from say something of; what the class declares again takes the place of what it inherits. */
  private fieldsOf(cls: GraphNode): { named: ReadonlyMap<string, Field>; anyName: boolean } {
    const known = this.fields.get(cls);
    if (known) return known;
    const named = new Map<string, Field>();
    const own = { named, anyName: false };
    this.fields.set(cls, own); // one made from itself has no more
    const symbol = this.ix.symbol(cls);
    if (!symbol) return own;
    const { file } = symbol.loc;
    for (const name of symbol.extends ?? []) {
      const base = this.ix.callGraph.classNamed(file, name);
      const inherited = base === undefined ? undefined : this.fieldsOf(base);
      for (const [name, field] of inherited?.named ?? []) if (!named.has(name)) named.set(name, field);
      own.anyName ||= inherited?.anyName === true;
    }
    for (const field of symbol.fields ?? []) named.set(field.name, { ...field, file, cls });
    own.anyName ||= symbol.takesAnyName === true;
    return own;
  }
}

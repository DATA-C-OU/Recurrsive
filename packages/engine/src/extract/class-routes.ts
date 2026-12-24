/**
 * What answers a route given to a class: the class's method named for each
 * HTTP method (`def get(self)`, `def on_get(self, req, resp)`), wherever the
 * class is declared. Tornado's handlers, Falcon's resources, Flask's
 * `as_view` and aiohttp's views are registered as classes.
 */

import type { EndpointFact, SymbolFact } from '@recurrsive/core';
import { addUnder, stableId } from '@recurrsive/core';
import { Declared, type GivenNames } from './given-names.js';
import { methodAnswered } from './python-route-tables.js';

interface ClassRoutes {
  endpoints: EndpointFact[];
  symbols: readonly SymbolFact[];
}

/** Classes made from one another are followed this many deep for the methods they inherit. */
const MOST_BASES = 5;

/**
 * Puts in place of each route given to a class one for each method that
 * answers it. A route that lists its methods keeps those the class has; one
 * whose class nobody here declares stays as it is, answering any, and one
 * whose class has none of those methods is answered by the class.
 */
export function answerByClass(facts: ClassRoutes, names: GivenNames): void {
  if (!facts.endpoints.some((e) => e.handlerClass !== undefined)) return;
  const classes = new Declared<SymbolFact>();
  const methods = new Map<string, SymbolFact[]>();
  for (const s of facts.symbols) {
    if (s.kind === 'class') classes.add(s.loc.file, s.qualifiedName.slice(s.loc.file.length + 1), s);
    else if (s.kind === 'method' && methodAnswered(s.name) !== undefined) addUnder(methods, s.qualifiedName.slice(0, -(s.name.length + 1)), s);
  }
  // Of two of one name in a file, the last is the one the name means
  const classNamed = (file: string, name: string): SymbolFact | undefined => names.find(file, name, classes).at(-1);
  /** The HTTP methods a class answers, its own and those it inherits, each with the method that does. */
  const answersOf = (cls: SymbolFact, deep: number): Map<string, SymbolFact> => {
    const answers = new Map((methods.get(cls.qualifiedName) ?? []).map((m) => [methodAnswered(m.name)!, m]));
    for (const base of deep > 0 ? cls.extends ?? [] : []) {
      const from = classNamed(cls.loc.file, base);
      if (from && from !== cls) for (const [m, handler] of answersOf(from, deep - 1)) if (!answers.has(m)) answers.set(m, handler);
    }
    return answers;
  };
  facts.endpoints = facts.endpoints.flatMap((e) => {
    const cls = e.handlerClass === undefined ? undefined : classNamed(e.loc.file, e.handlerClass);
    const answers = cls && answersOf(cls, MOST_BASES);
    if (!cls || !answers) return [e];
    // A class that answers some way of its own is what answers, as far as can be said
    if (answers.size === 0) return [{ ...e, handler: cls.qualifiedName, handlerLoc: cls.loc }];
    if (e.method !== 'ALL') {
      const method = answers.get(e.method.toLowerCase());
      return [method === undefined ? e : { ...e, handler: method.qualifiedName, handlerLoc: method.loc }];
    }
    return [...answers].map(([m, method]) => ({ ...e, id: stableId('endpoint', e.id, m), method: m.toUpperCase(), handler: method.qualifiedName, handlerLoc: method.loc }));
  });
}

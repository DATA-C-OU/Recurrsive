/**
 * What answers each route, and what it does with the request's body: a
 * handler is often written in one file and registered in another
 * (`router.post('/', orders.create)`, `app.add_url_rule('/', view_func=
 * views.create)`), or is a method of a class. Each function's reader says
 * what its code does with a body ({@link SymbolFact.takesBody}); this leads
 * the route to it, one way for every language.
 */

import type { EndpointFact, SymbolFact } from '@recurrsive/core';
import { addUnder } from '@recurrsive/core';
import { Declared, type GivenNames } from './given-names.js';

/** Of the names in what answers a route, how likely each kind is to be what does: a function named, and one whose answer is (`handleUsers()`). */
const NAMED = { requests: 0, requests_with_more: 1, gives: 4, wraps: 5 } as const;
const GIVEN = { gives: 2, wraps: 4, requests: 6, requests_with_more: 6 } as const;
/** A function named that says nothing of what it is handed: a handler of the project's own kind. */
const NOT_SAID = 3;
/** What a function gives that does not say so answers only where nothing else is named. */
const LAST = 7;

/** Which of the names in what answers a route is the function that does, as far as the project says; undefined when none is one of its functions. */
function likeliest(mayAnswer: readonly string[], found: (name: string) => readonly SymbolFact[]): string | undefined {
  let best: { name: string; at: number } | undefined;
  for (const asked of mayAnswer) {
    const isGiven = asked.endsWith('()');
    const name = isGiven ? asked.slice(0, -2) : asked;
    const [fn] = found(name);
    // One written in place is known by its line, whether or not it is large enough to be a symbol
    if (!fn && !(name.includes('#') && !isGiven)) continue;
    const at = !fn ? NAMED.requests : fn.answers ? (isGiven ? GIVEN : NAMED)[fn.answers] : isGiven ? LAST : NOT_SAID;
    if (!best || at < best.at) best = { name, at };
  }
  return best?.name;
}

/**
 * Reads each route with the function that answers it, in place: the routes
 * whose own reader did not have the function's code at hand.
 */
export function readHandlers(facts: { endpoints: EndpointFact[]; symbols: readonly SymbolFact[] }, names: GivenNames): void {
  const waiting = facts.endpoints.filter((e) => e.readsBody === 'unknown' && e.handler !== undefined);
  if (waiting.length === 0) return;
  const functions = new Map<string, SymbolFact[]>();
  const declared = new Declared<SymbolFact>();
  for (const s of facts.symbols) {
    if (s.kind !== 'function' && s.kind !== 'method') continue;
    addUnder(functions, s.qualifiedName, s);
    declared.add(s.loc.file, s.qualifiedName.slice(s.loc.file.length + 1), s);
  }
  for (const e of waiting) {
    if (e.mayAnswer) {
      const handler = likeliest(e.mayAnswer, (name) => (name.includes('#') ? functions.get(name) ?? [] : names.findMember(e.loc.file, name, declared)));
      delete e.mayAnswer;
      delete e.handler;
      if (handler === undefined) continue;
      e.handler = handler;
    }
    // Named in full, it is where the route is; by a name of the file's, wherever that leads
    const named = !e.handler!.includes('#');
    // Of several of one name in a file (`def _():` under each route), it is the one that follows the route
    const [fn, another] = named ? names.findMember(e.loc.file, e.handler!, declared)
      : [functions.get(e.handler!)?.find((s, i, all) => s.loc.line >= e.loc.line || i === all.length - 1)];
    // A name that leads to two functions says neither
    if (!fn || another) continue;
    if (named) Object.assign(e, { handler: fn.qualifiedName, handlerLoc: fn.loc });
    // What a Go function does with a body is not read: nothing is said of it
    if (fn.loc.file.endsWith('.go') && !fn.takesBody) continue;
    e.readsBody = fn.takesBody ? 'present' : 'absent';
    e.hasValidation ||= fn.takesBody?.checked === true;
    if (fn.takesBody?.handedTo && !e.hasValidation) e.bodyHandedTo = fn.takesBody.handedTo;
  }
}

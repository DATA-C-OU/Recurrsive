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
import type { GivenNames } from './given-names.js';

/**
 * Reads each route with the function that answers it, in place: the routes
 * whose own reader did not have the function's code at hand.
 */
export function readHandlers(facts: { endpoints: EndpointFact[]; symbols: readonly SymbolFact[] }, names: GivenNames): void {
  const waiting = facts.endpoints.filter((e) => e.readsBody === 'unknown' && e.handler !== undefined);
  if (waiting.length === 0) return;
  const functions = new Map<string, SymbolFact[]>();
  for (const s of facts.symbols) if (s.kind === 'function' || s.kind === 'method') addUnder(functions, s.qualifiedName, s);
  const declares = (file: string, name: string): SymbolFact[] | undefined => functions.get(`${file}#${name}`);
  for (const e of waiting) {
    // Named in full, it is where the route is; by a name of the file's, wherever that leads
    const named = !e.handler!.includes('#');
    // Of several of one name in a file (`def _():` under each route), it is the one that follows the route
    const [fn, another] = named ? names.findMember(e.loc.file, e.handler!, declares)
      : [functions.get(e.handler!)?.find((s, i, all) => s.loc.line >= e.loc.line || i === all.length - 1)];
    // A name that leads to two functions says neither
    if (!fn || another) continue;
    if (named) Object.assign(e, { handler: fn.qualifiedName, handlerLoc: fn.loc });
    e.readsBody = fn.takesBody ? 'present' : 'absent';
    e.hasValidation ||= fn.takesBody?.checked === true;
    if (fn.takesBody?.handedTo && !e.hasValidation) e.bodyHandedTo = fn.takesBody.handedTo;
  }
}

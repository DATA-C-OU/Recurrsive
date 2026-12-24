/**
 * What a Go function is to a route, by what it is handed and what it gives:
 * Go writes its types down, and every router's handler has a shape of its
 * own (`func(w http.ResponseWriter, r *http.Request)`, `func(c
 * *gin.Context)`). Among the functions a route's registration names, the
 * one that answers is told by it from the ones that only make what it needs.
 */

import type { SymbolFact } from '@recurrsive/core';
import type { GoScopes } from './go-scopes.js';
import { parametersOf, resultsOf, typeName } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

/** The types of what answers requests: the standard library's, and what the routers call theirs. */
export const ANSWERER = /(^|[./])(Handler|HandlerFunc|Handle|HandlersChain)$/;
const WRITER = 'net/http.ResponseWriter';
const REQUEST = 'net/http.Request';
/** What a router hands its handlers in place of the two: its own context, or the project's around it; never the standard library's `context.Context`. */
const CONTEXT = /^(?!context\.Context$).*(^|[./])\w*(Context|Ctx)$/;

export function toRequests(fn: SyntaxNode, scopes: GoScopes): SymbolFact['answers'] {
  const given = parametersOf(fn);
  const types = given.map((p) => scopes.fullType(typeName(p.type)));
  const isFunctionType = (type: SyntaxNode, full: string | undefined): boolean => type.type === 'function_type' || (full !== undefined && ANSWERER.test(full));
  const takes = types[0] === WRITER && types[1] === REQUEST ? 2 : types[0] !== undefined && CONTEXT.test(types[0]) ? 1 : 0;
  if (takes > 0) return given.length === takes ? 'requests' : 'requests_with_more';
  const [gives] = resultsOf(fn);
  if (!gives) return undefined;
  const full = scopes.fullType(typeName(gives));
  // A pointer is to a type of the project's that is called one
  if (gives.type === 'pointer_type' || !isFunctionType(gives, full)) return undefined;
  // `func(http.Handler) http.Handler` is what it gives: one that wraps, too
  const wraps = given.some((p, i) => isFunctionType(p.type, types[i])) || parametersOf(gives).some((p) => isFunctionType(p.type, scopes.fullType(typeName(p.type))));
  return wraps ? 'wraps' : 'gives';
}

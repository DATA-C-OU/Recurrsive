/**
 * React's server and client boundary, as Next.js's App Router draws it: what
 * the server renders holds references to what a `'use client'` module
 * exports. It may render or pass one, and throws when it calls one.
 */

import type { CallFact, ImportFact, ProjectFacts, WayStep } from '@recurrsive/core';
import { addUnder, plural, stepAt } from '@recurrsive/core';
import type { FactIndex, Rule } from './framework.js';
import { perFile } from './framework.js';

/** Files the App Router renders or runs on the server by their name and place. */
const SERVER_ENTRY = /(^|\/)app\/(?:.*\/)?(page|layout|template|loading|not-found|default|forbidden|unauthorized|route|sitemap|robots|manifest|icon|apple-icon|opengraph-image|twitter-image)\.[jt]sx?$/;

/** A call from what the server renders to a function of a client module. */
interface Crossing extends Pick<CallFact, 'loc'> {
  /** The function as the caller names it. */
  callee: string;
  client: string;
  /** The file the App Router renders that the call is part of. */
  entry: string;
  /** The imports that lead from there to the call's own file; absent when it is that file. */
  way?: WayStep[];
}

/** What the server renders: each module, with what of it the server takes (undefined: all of it), and the entry and the imports that lead to it. */
type Rendered = Map<string, { taken?: Set<string>; entry: string; way: WayStep[] }>;

/** The client module a name taken from a module is declared in, or undefined when the server may call it. */
function clientModuleOf(module: string, name: string, ix: FactIndex): string | undefined {
  const isClient = (file: string): boolean => ix.files.get(file)?.boundary === 'client';
  if (isClient(module)) return module;
  return ix.exportUse.declarationsOf(module, name).map((d) => d.file).find(isClient);
}

/** The modules rendered on the server: the App Router's own, and what they import, up to the first client module. */
function renderedOnServer(imports: ReadonlyMap<string, ImportFact[]>, ix: FactIndex): Rendered {
  const rendered: Rendered = new Map();
  const queue: string[] = [];
  const take = (file: string, names: readonly string[] | undefined, entry: string, way: WayStep[]): void => {
    if (ix.files.get(file)?.boundary !== undefined || !ix.isProduct(file)) return;
    const known = rendered.get(file);
    if (known && (known.taken === undefined || (names !== undefined && names.every((n) => known.taken!.has(n))))) return;
    rendered.set(file, { entry: known?.entry ?? entry, way: known?.way ?? way, ...(names === undefined ? {} : { taken: new Set([...(known?.taken ?? []), ...names]) }) });
    queue.push(file);
  };
  for (const file of [...ix.files.keys()].filter((f) => SERVER_ENTRY.test(f)).sort()) take(file, undefined, file, []);
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    const { entry, way: here } = rendered.get(file)!;
    for (const imp of imports.get(file) ?? []) {
      // What only passes through a module is followed from whoever takes it, by its name
      if (imp.typeOnly || imp.reexport || !imp.resolved) continue;
      const way = [...here, stepAt(`imports ${imp.specifier}`, imp.loc)];
      if (imp.names === undefined || imp.names.includes('*')) take(imp.resolved, undefined, entry, way);
      else for (const name of imp.names) for (const d of ix.exportUse.declarationsOf(imp.resolved, name)) take(d.file, [d.local], entry, way);
    }
  }
  return rendered;
}

/** The calls the server makes into client modules. */
export function boundaryCrossings(facts: ProjectFacts, ix: FactIndex): Crossing[] {
  if (![...ix.files.values()].some((f) => f.boundary === 'client')) return [];
  const imports = new Map<string, ImportFact[]>();
  for (const imp of facts.imports) addUnder(imports, imp.file, imp);
  const rendered = renderedOnServer(imports, ix);
  return facts.calls.flatMap((call) => {
    const at = rendered.get(call.loc.file);
    if (!at || call.kind === 'reference') return [];
    // An exported function nobody on the server takes is the browser's, though its module is loaded on both sides
    const within = call.from.split('.')[0]!;
    if (at.taken && !at.taken.has(within) && ix.exportUse.offers(call.loc.file).own.some((e) => (e.local ?? e.name) === within)) return [];
    const [root, member] = call.to.split('.') as [string, string | undefined];
    const imp = imports.get(call.loc.file)?.find((i) => i.resolved !== undefined && !i.typeOnly && i.bindings?.[root] !== undefined);
    if (!imp?.resolved) return [];
    const bound = imp.bindings![root]!;
    const name = bound === '*' ? member : member === undefined ? bound : undefined;
    const client = name === undefined ? undefined : clientModuleOf(imp.resolved, name, ix);
    return client ? [{ loc: call.loc, callee: call.to, client, entry: at.entry, ...(at.way.length > 0 ? { way: at.way } : {}) }] : [];
  });
}

export const boundaryRules: Rule[] = [
  {
    id: 'reliability.client-function-called-on-server',
    languages: ['js'],
    title: 'Pages that call a browser function on the server',
    knownAs: ['use client', 'React Server Components'],
    category: 'reliability',
    severity: 'high',
    precision: 0.85,
    basis: 'Next.js App Router: a call, in a module the server renders (a page, layout, not-found or other file the router takes by its name, and the modules they import up to the first that starts with \'use client\'), of a function that a \'use client\' module exports, followed through re-exports. Rendering or passing what a client module exports is not a call. A function its module exports and nothing on the server takes is not counted. Pages in packages and other frameworks\' server components are not read',
    rationale: 'On the server, what a client module exports is a reference to it, not the function. Calling one throws when the page renders, not when it builds or type-checks, so the page fails for whoever opens it.',
    fix: 'Move the function to a module without \'use client\' that both sides import, or make the component that calls it a client component.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.25 },
    check: (facts, ix) => perFile(boundaryCrossings(facts, ix), (file, l) => {
      const calls = [...new Set(l.map((c) => `${c.callee} of ${c.client}`))].join(', ');
      const by = l[0]!.entry === file ? '' : ` ${l[0]!.entry} renders it.`;
      return `${file} is rendered on the server and makes ${plural(l.length, 'call')} to a client module: ${calls}.${by} It throws when it renders.`;
    }),
  },
];

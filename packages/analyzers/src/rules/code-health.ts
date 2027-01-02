/**
 * Reliability, performance and architecture rules.
 */

import { posix } from 'node:path';
import { listed, addUnder, packageIsDirectory, COMPLEX, COMPLEX_AT_ANY_LENGTH, HISTORY_DEFAULTS, isComplexFunction, placeNames, plural, repairsItsFiles, SCREEN_LINES, routeName, stepAt, inTextOrder, counted } from '#core';
import type { CommitFact, FactLocation, MissedRepairFact, PerformanceFact, ProjectFacts, WayStep } from '#core';
import type { FactIndex, Rule, RuleHit } from './framework.js';
import { commitEvidence, fileLoc, listedCommits, perFile, quantile, STILL_SAID, wholeFile } from './framework.js';
import { CallGraph } from './call-graph.js';
import { copiedFunctions, type SharedCopies } from './copies.js';
import { asCall, callStep } from './request-data.js';
import type { GraphNode, Reached } from './call-graph.js';

/** `parseDate` (24 lines) is written the same in a.ts and b.ts; which of them exports it already is where to keep it. */
function copiesInWords({ files, functions }: SharedCopies): string {
  const shown = functions.slice(0, 3).map(([s]) => `\`${s!.name}\` (${plural(s!.lineCount, 'line')})`);
  const more = functions.length - shown.length;
  const where = listed(files.length > 4 ? [...files.slice(0, 3), plural(files.length - 3, 'more file')] : files);
  const kept = functions.length === 1 ? functions[0]!.filter((s) => s.exported).map((s) => s.loc.file) : [];
  return `${listed(more > 0 ? [...shown, `${counted(more)} more`] : shown)} ${functions.length === 1 ? 'is' : 'are'} written the same in ${where}`
    + (kept.length === 1 ? `; it is exported by ${kept[0]} already.` : '.');
}

export const reliabilityRules: Rule[] = [
  {
    id: 'reliability.http-call-without-timeout',
    languages: ['js', 'python', 'go'],
    title: 'Outbound HTTP calls without a timeout',
    knownAs: ['hung request', 'request timeout', 'CWE-1088'],
    category: 'reliability',
    severity: 'medium',
    precision: 0.85,
    basis: 'AST: fetch/axios/requests/aiohttp/urllib call, through the function or a client made of the package (a requests session), whose options set no timeout or abort signal, and an httpx one whose default is turned off (one written as `undefined`, `null` or `None` is none; what a spread adds is read when it is written in the call, and a call whose options cannot all be read there is left; a call through the project\'s own `fetch` is left when that function sets one). Of low severity where a browser makes every such call of the file: by the place of the call (a component\'s script, a module that says it is the browser\'s or that only browser code loads, a package that builds a UI and answers no request), or because it is a fetch of a path with no host. Go: a request of net/http through the package\'s own functions, or a client of the file made with no `Timeout` (nor a transport of its own that bounds the wait), unless its context has a deadline; one whose client or context comes from elsewhere is left',
    rationale: 'Python requests, urllib and axios wait indefinitely by default, Go\'s default client too, aiohttp and Node\'s fetch for up to 5 minutes (undici\'s header and body timeouts), and a browser\'s fetch as long as the browser allows. On a server, one slow dependency then holds connections and workers and turns a partial outage into a full one; in a browser, the page waits with no error and the person cannot recover.',
    fix: 'Pass a timeout (fetch: `signal: AbortSignal.timeout(ms)`; axios, requests, urllib: `timeout`; aiohttp: `ClientTimeout`; Go: an `http.Client` with a `Timeout`, or a request made with a context that has a deadline) sized to the dependency, and handle the timeout path.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.25 },
    quantifiableWith: ['Dependency latency and error rates from APM or traces'],
    check: (facts, ix) => perFile(
      facts.outbound.filter((o) => ix.isProduct(o.loc.file) && ix.waitsWithoutEnd(o)),
      (file, l) => `${plural(l.length, 'outbound call')} in ${file} ${l.length === 1 ? 'has' : 'have'} no timeout${l.some((o) => o.target) ? ` (${[...new Set(l.map((o) => o.target).filter(Boolean))].slice(0, 3).join(', ')})` : ''}.`,
      (_file, l) => (l.every((o) => ix.isBrowserCall(o)) ? { severity: 'low' } : {}),
    ),
  },
  {
    id: 'reliability.swallowed-error',
    languages: ['js', 'python', 'go'],
    title: 'Errors silently swallowed',
    knownAs: ['empty catch block', 'ignored exception', 'CWE-390'],
    category: 'reliability',
    severity: 'medium',
    precision: 0.85,
    basis: 'AST: empty catch block or `.catch(() => {})` with no explanatory comment; not one around a single question that fails to say no (whether a text is a number, a date, an id or an address; an optional package, or a `.env` that need not be there), whose answer the code goes on with; a best-effort cleanup (`rollback().catch(() => {})`) inside a catch that rethrows or uses its error, or inside finally, is not counted. Go: an empty branch under `if err != nil`, or a panic stopped by `recover()` in a deferred function that does nothing else, with no comment; an error dropped by `_ =` is the code\'s own word and is not counted, nor is one turned into another answer (`return nil`)',
    rationale: 'Failures disappear without a log, metric or fallback, so incidents are invisible and debugging starts from nothing.',
    fix: 'Handle the error (retry/fallback), or at least log it with context; if ignoring is intended, say why in a comment.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.25 },
    check: (facts, ix) => perFile(
      facts.errorHandling.filter((e) => e.kind === 'empty_catch' && ix.isProduct(e.loc.file)),
      (file, l) => `${plural(l.length, 'empty error handler')} in ${file}${l[0]?.enclosingSymbol ? ` (e.g. in ${l[0].enclosingSymbol.split('.').pop()})` : ''}.`,
    ),
  },
  {
    id: 'reliability.silent-wait',
    languages: ['js'],
    title: 'Waits and retries that give up without saying so',
    knownAs: ['polling that gives up', 'retries exhausted'],
    category: 'reliability',
    severity: 'medium',
    precision: 0.8,
    basis: 'AST: a for/while loop bounded by a count of tries (`i < 100`, `attempt <= max`) that sleeps between them (setTimeout, sleep, delay) and can stop early (a condition beside the count, or a break or return), where nothing says that it ran out: no throw on a condition of the count inside, and the statement after it neither throws, returns a result, asserts, nor logs a warning. A loop that goes through a list with a pause between its parts waits for nothing. In product code and in tests',
    rationale: 'When the count runs out the code goes on as if what it waited for had happened: a retry that gave up reads as a success, and a test that waited too little under load passes or fails by luck, far from the cause.',
    fix: 'Wait by a deadline and, when it passes, say so: throw (or fail the test) naming what was waited for. One helper for every wait keeps the deadline and the message in one place.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.25 },
    check: (facts, ix) => perFile(
      facts.errorHandling.filter((e) => e.kind === 'silent_wait' && (ix.isProduct(e.loc.file) || ix.role(e.loc.file) === 'test')),
      (file, l) => `${plural(l.length, 'wait')} in ${file} ${l.length === 1 ? 'gives' : 'give'} up without saying so${l[0]?.enclosingSymbol ? ` (e.g. in ${l[0].enclosingSymbol.split('.').pop()})` : ''}.`,
    ),
  },
  {
    id: 'reliability.defect-prone-file',
    reads: 'repository',
    needs: ['git.history'],
    title: 'Files that keep needing fixes',
    knownAs: ['bug-prone file', 'defect density'],
    category: 'reliability',
    severity: 'medium',
    precision: 0.6,
    basis: `Git history: a product source file changed by more fix commits than nine in ten of the source files that were fixed in the window before HEAD (at least ${HISTORY_DEFAULTS.minRevisions}), and still being fixed, ${STILL_SAID}: a file fixed often and seldom since does not keep needing fixes. A fix commit is one whose subject says it repairs something (a "fix:" type, or the words fix, bug, hotfix, revert, regression, crash; never a commit whose type says it is something else: a feature, docs, style, tests or tooling), read from the subject alone (Mockus and Votta 2000). "Fix" counts where the commit does it or is one ("Fix the limit", "minor fixes", "fixes #12"), not where the subject speaks of a fix ("shown with its fix", "after the validation fix", "a fixed width"), nor where all it repairs is the build, the tests, the types or what a linter says ("fix the build", "resolve all lint errors"); one that changed more than ${HISTORY_DEFAULTS.maxChangeset} files is a mass edit and counts as a fix of none of them`,
    rationale: 'Where faults were fixed is where the next ones appear (Graves et al. 2000; Kim et al. 2007): the fixes treat symptoms while their cause, a design that makes the same mistake easy to repeat, is still there.',
    fix: 'Read its fixes together: what they have in common is the thing to change (a missing test, an unclear contract, a state too many places write). Cover that with a test before the next change.',
    effort: { baseHours: 2, perOccurrenceHours: 3 },
    check: (facts, ix) => {
      const history = facts.history;
      if (!history) return [];
      const fixed = Object.entries(history.files).filter(([path, f]) => ix.isProduct(path) && f.fixes > 0);
      const threshold = Math.max(HISTORY_DEFAULTS.minRevisions, quantile(fixed.map(([, f]) => f.fixes), 0.9) + 1);
      return fixed.filter(([, f]) => f.fixes >= threshold).flatMap(([path, f]) => {
        const fixes = f.changes.filter((i) => { const c = history.commits[i]; return c !== undefined && repairsItsFiles(c); });
        // Fixed often, and still being fixed: what was fixed months ago and not since is what the file was
        const recent = ix.goingOn(fixes);
        if (recent.length === 0) return [];
        const newest = fixes.map((i) => history.commits[i]!.at).reduce((a, b) => (b > a ? b : a), '');
        return [{
          key: path,
          message: `${path} was changed by ${plural(f.fixes, 'fix commit')} among its ${plural(f.commits, 'commit')} ${sinceText(history)}, ${recent.length} of them in the last ${plural(HISTORY_DEFAULTS.recentDays, 'day')}${untested(ix, path)}.`,
          locations: [wholeFile(path, ix.files.get(path)?.lines)],
          // of a file whose code was not read, whether a test reaches it is not known
          data: { fixes: f.fixes, recent_fixes: recent.length, commits: f.commits, reached_by_tests: ix.isRead(path) ? ix.reachedByTests(path) : null, window: history.window },
          history: [commitEvidence(history, path, fixes, (e) => `${path}: ${listedCommits(e)} the rule read as fixes ${sinceText(history)}`)],
          // Fix commits leave only with time: no change to the code makes the next analysis stop counting them
          verification: `${path}: the rule reads the fix commits of the ${plural(windowDays(history), 'day')} before each analysis, so a guard on their cause shows as no new fix commits, not at the next analysis: it stops reporting the file once they come at less than half the pace they had, with no new one${newest ? ` by ${dayAfter(newest, HISTORY_DEFAULTS.recentDays)}` : ` within ${plural(HISTORY_DEFAULTS.recentDays, 'day')}`} at the latest.`,
        }];
      });
    },
  },
  {
    id: 'reliability.fix-missed-copy',
    reads: 'repository',
    needs: ['git.history.versions'],
    title: 'A fix that other copies of the code did not get',
    knownAs: ['unpatched code clone', 'inconsistent bug fix', 'missed copy'],
    category: 'reliability',
    severity: 'medium',
    precision: 0.65,
    basis: `Git history, in every language, compared as text: a line that a fix commit wrote anew in the ${plural(HISTORY_DEFAULTS.days, 'day')} before HEAD, which still stands as it was before in another place of the project, while the repaired place still has the fix. Both have the same code around it: 9 lines or more one after another, and 6 in 10 of the 20 on each side. A fix commit is one whose subject says it repairs something, that changed ${plural(HISTORY_DEFAULTS.maxChangeset, 'file')} or fewer and does not say that it repaired a build, a test or what a linter says. Not reported: a fix that only added or only removed lines, comments, imports and what is logged; tests, generated and copied-in files, migrations and translations; a copy in another file the fix changed too, whose author had it open; parts written for different databases or systems; and code left in more than 10 places, which is how the project writes it`,
    rationale: 'The fault was found once and is known; where the code was copied before that, it is still there, and nothing at either place says that the other exists. Where it was measured, changes that reached some copies and not others were very frequent, and a significant number of them were faults (Juergens et al. 2009).',
    fix: 'Read the two places side by side. Where the fault is the same, make the same change there, and keep one of them where both can use it, so that the next fix reaches both. Where they differ on purpose, suppress it with the reason.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.25 },
    check: (facts) => {
      const history = facts.history;
      const byCommit = new Map<number, MissedRepairFact[]>();
      for (const missed of history?.missedRepairs ?? []) addUnder(byCommit, missed.commit, missed);
      return [...byCommit].map(([index, missed]) => {
        const commit = history!.commits[index]!;
        return {
          key: commit.id,
          message: missedInWords(commit, missed),
          // Lines that two changes of the fix would have changed are one place
          locations: [...new Map(missed.flatMap(({ repaired, left }) => left.map((l) => [`${l.file}:${l.line}`, {
            ...l, beside: { says: `the same code since the fix in ${commit.id}`, file: repaired.file, start_line: repaired.line, ...(repaired.endLine === undefined ? {} : { end_line: repaired.endLine }) },
          }] as const))).values()],
          data: { commit: commit.id, fixed_at: commit.at },
          history: [commitEvidence(history!, missed[0]!.repaired.file, [index], (e) => `The fix that changed ${e.file}`)],
        };
      });
    },
  },
];

/** What a fix that missed a copy says: which commit, what it changed, and where the code is as it was before. */
function missedInWords({ id, subject }: CommitFact, missed: readonly MissedRepairFact[]): string {
  const named = (places: readonly FactLocation[]): string => {
    const { names, more } = placeNames(places.map((l) => ({ file: l.file, start_line: l.line, ...(l.endLine === undefined ? {} : { end_line: l.endLine }) })), 3);
    return listed([...names, ...(more > 0 ? [plural(more, 'more place')] : [])]);
  };
  return `The fix in ${id} (“${subject}”) changed ${named(missed.map((m) => m.repaired))}. In ${named(missed.flatMap((m) => m.left))} the same code is still as it was before.`;
}

/** Frameworks that run an async view on an event loop of its own, in the thread of its request: nobody else waits with it. */
const OWN_LOOP_EACH: ReadonlySet<string> = new Set(['flask']);

export const performanceRules: Rule[] = [
  {
    id: 'performance.sequential-await-in-loop',
    languages: ['js', 'python'],
    title: 'Independent async calls awaited one at a time',
    knownAs: ['await in a loop', 'N+1 calls', 'Promise.all'],
    category: 'performance',
    severity: 'low',
    precision: 0.6,
    basis: 'In TypeScript, JavaScript and Python. AST: await inside a for/for-of loop whose iterations do not depend on each other (no break/return/yield, no writes to outer variables except array pushes, no shared connection, no question to a person, who answers one at a time), where an await does work of the iteration: its value is used, or it is given something the iteration binds. A loop that only waits between iterations (a pause, a turn, a limiter) is not reported',
    rationale: 'Total latency is the sum of every call instead of the slowest one. For N items over the network this is often the dominant cost of the request.',
    fix: 'Run iterations concurrently with Promise.all (bounded with a pool such as p-limit when N is large or the callee is rate-limited). Keep sequential order only where it is required (transactions, ordering, questions to a person).',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.5 },
    quantifiableWith: ['Endpoint latency traces showing the loop span'],
    check: (facts, ix) => perFile(
      facts.performance.filter((p) => p.kind === 'await_in_loop' && ix.isProduct(p.loc.file)),
      (file, l) => `${plural(l.length, 'loop')} in ${file} ${l.length === 1 ? 'awaits' : 'await'} each iteration sequentially.`,
    ),
  },
  {
    id: 'performance.blocking-work',
    languages: ['js', 'python'],
    replaces: ['performance.blocking-io-in-async'],
    title: 'Work that holds the server\'s thread',
    knownAs: ['blocked event loop', 'synchronous I/O'],
    category: 'performance',
    severity: 'medium',
    precision: 0.8,
    basis: 'TypeScript and JavaScript: a call that holds the thread until it is done (a synchronous API of the runtime or a package, named with a `Sync` ending by Node\'s convention; the parse and compile entry points of the TypeScript compiler, Babel, Acorn and Esprima; xlsx\'s readers and writers), in a function that a route\'s handler or a request hook (a not-found or error handler, a per-request hook, middleware) reaches through the call graph; the calls that lead there are shown. Not when it runs once per process, at first use (its function returns what it keeps before it, or returns while a flag it sets and never clears is set, or it makes the value of `x ??= …`, or it is handed to what keeps its result, `once(…)`). Python: a wait (time.sleep), a request (requests, httpx, urllib), a process (subprocess, os.system), a query (SQLAlchemy\'s Session, sqlite3, psycopg, redis, pymongo), a cloud, mail or model client that does not await, or a password hash, that an async route handler, WebSocket handler, middleware, dependency or other function handed a framework\'s request reaches through functions the code names, not through a guess by a method\'s name, a thread (asyncio.to_thread, run_in_threadpool, an executor), a function that keeps its result (lru_cache) or work done at first use; files (open, os.walk, shutil) where an async function so reached opens them itself; and, in any other async function of a package that serves requests, such a call it makes itself, files left out. Not in Flask, which gives each async view a loop of its own. Never at a module\'s top level (it runs once, at load), never in browser code',
    rationale: 'A Node.js server, and a Python one that is asynchronous, answers its requests on one thread. While a synchronous call waits for a query, a request or a process, or compiles code, every other request waits too: the server looks down to its health check and its users for as long as the call takes, and the time grows with the input.',
    fix: 'Take the work off the thread that answers requests: the asynchronous API (fs/promises, execFile with a promise, zlib\'s and crypto\'s callback forms; in Python httpx.AsyncClient, SQLAlchemy\'s AsyncSession, asyncio.create_subprocess_exec, asyncio.sleep), a thread for what has none (asyncio.to_thread, or a plain def handler, which FastAPI runs in one), a worker thread for CPU work (a compiler, a key derivation, a large parse), or a job queue; or do it once at startup.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.25 },
    quantifiableWith: ['Event-loop delay or p99 latency of the routes that reach the call'],
    check: (facts, ix) => {
      const blocking = facts.performance.filter((p) => p.kind === 'blocking_call' && !p.once && ix.isProduct(p.loc.file) && !ix.isClientCode(p.loc));
      if (blocking.length === 0) return [];
      const graph = ix.callGraph;
      const entries: Array<{ label: string; handler?: string; framework?: string; loc: FactLocation }> = [
        ...facts.endpoints.map((e) => ({ label: routeName(e), handler: e.handler, framework: e.framework, loc: e.loc })),
        ...facts.requestHooks.map((h) => ({ label: h.hook, handler: h.handler, loc: h.loc })),
      ];
      const starts = graph.startsOf(entries);
      const python = new Set(facts.files.filter((f) => f.language === 'python').map((f) => f.path));
      const isPython = (node: GraphNode): boolean => python.has(node.slice(0, node.indexOf('#')));
      const reached = new Map([
        ...graph.reachFrom([...starts.keys()].filter((node) => !isPython(node)), (edge) => !ix.symbol(edge.to)?.keepsResult),
        // Python answers on one thread only from an event loop: from an async function, through what runs there and is not handed to a thread
        ...graph.reachFrom([...starts].filter(([node, e]) => isPython(node) && ix.symbol(node)?.async && !OWN_LOOP_EACH.has(e.framework ?? '')).map(([node]) => node), (edge) => {
          const to = ix.symbol(edge.to);
          return !edge.guessed && !edge.once && !to?.keepsResult && (edge.kind === 'call' || to?.async === true);
        }),
      ]);
      const chainTo = (p: PerformanceFact): Reached | undefined => (p.runsIn ? reached.get(`${p.loc.file}#${p.runsIn}`) : undefined);
      // An async function nothing known leads to says no more than that it is one: what it waits for itself, where the package answers requests
      const onLoop = (p: PerformanceFact): boolean => p.inAsync === true && !p.onDisk && python.has(p.loc.file) && ix.servesRequests(p.loc.file) && ix.loadedToServe(p.loc.file);
      const wayTo = (p: PerformanceFact): WayStep[] | undefined => {
        const at = chainTo(p);
        const entry = at && starts.get(at.start);
        return entry && [stepAt(entry.label, entry.loc), ...CallGraph.pathTo(reached, `${p.loc.file}#${p.runsIn}`).map((e) => callStep(e.text, e.loc))];
      };
      const found = blocking.filter((p) => chainTo(p) !== undefined || onLoop(p)).map((p) => { const way = wayTo(p); return way ? { ...p, way } : p; });
      return perFile<PerformanceFact & { way?: WayStep[] }>(found, (file, l) => {
        const apis = [...new Set(l.map((p) => p.detail))].join(', ');
        const first = l.find((p) => p.way);
        const reach = first?.way ? ` ${first.way[0]!.says} reaches it: ${[...first.way.map((s) => s.says), asCall(first.detail)].join(' → ')}.` : ` ${l[0]!.runsIn}() is asynchronous: everything else on its event loop waits too.`;
        return `${plural(l.length, 'call')} in ${file} ${l.length === 1 ? 'holds' : 'hold'} the server's thread until done (${apis}).${reach}`;
      });
    },
  },
];

/** An import that is an edge of the runtime import graph: relative, resolved, between product files, neither type-only nor dynamic. */
function isRuntimeEdge(imp: ProjectFacts['imports'][number], ix: FactIndex): imp is ProjectFacts['imports'][number] & { resolved: string } {
  return imp.kind === 'relative' && !imp.typeOnly && !imp.dynamic && Boolean(imp.resolved)
    && ix.isProduct(imp.file) && ix.isProduct(imp.resolved!) && imp.file !== imp.resolved;
}

/**
 * Where a component's cycles are made: first the imports of the cycle shown
 * (each module's import of the next: the statements to move or invert), then
 * every other module's first import of another module of the component, or
 * the file when none is recorded.
 */
export function cycleLocations(facts: ProjectFacts, ix: FactIndex, component: readonly string[], shown: readonly string[] = []): FactLocation[] {
  const members = new Set(component);
  const next = new Map(shown.map((module, i) => [module, shown[(i + 1) % shown.length]!]));
  const first = new Map<string, FactLocation>();
  const step = new Map<string, FactLocation>();
  const earlier = (kept: FactLocation | undefined, loc: FactLocation): FactLocation => (!kept || loc.line < kept.line ? loc : kept);
  for (const imp of facts.imports) {
    if (!members.has(imp.file) || !isRuntimeEdge(imp, ix) || !members.has(imp.resolved)) continue;
    first.set(imp.file, earlier(first.get(imp.file), imp.loc));
    if (next.get(imp.file) === imp.resolved) step.set(imp.file, earlier(step.get(imp.file), imp.loc));
  }
  return [
    ...shown.map((module) => step.get(module) ?? fileLoc(module)),
    ...component.filter((module) => !next.has(module)).map((module) => first.get(module) ?? fileLoc(module)),
  ];
}

/** The runtime import graph: each module and the modules it imports. */
function runtimeImports(facts: ProjectFacts, ix: FactIndex): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>();
  for (const imp of facts.imports) {
    if (!isRuntimeEdge(imp, ix)) continue;
    graph.set(imp.file, (graph.get(imp.file) ?? new Set()).add(imp.resolved));
  }
  return graph;
}

/**
 * The shortest closed path of imports among a component's modules: the
 * modules it passes through, the last importing the first. Every step is an
 * import that exists, which the list of a component's members does not say:
 * they reach each other, not necessarily in the order they are listed. Of
 * several shortest, the first by name.
 */
function shortestCycle(graph: ReadonlyMap<string, ReadonlySet<string>>, component: readonly string[]): string[] {
  const members = new Set(component);
  let best: string[] = [];
  for (const start of [...component].sort()) {
    // breadth-first from `start` until an import leads back to it
    const cameFrom = new Map<string, string>();
    const queue = [start];
    let last: string | undefined;
    for (let i = 0; i < queue.length && last === undefined; i++) {
      const at = queue[i]!;
      for (const to of [...(graph.get(at) ?? [])].filter((module) => members.has(module)).sort()) {
        if (to === start) {
          last = at;
          break;
        }
        if (!cameFrom.has(to)) {
          cameFrom.set(to, at);
          queue.push(to);
        }
      }
    }
    if (last === undefined) continue;
    // Walked back from the end and turned round once: putting each module in front moves every one already there
    const path = [last];
    for (let at = last; at !== start;) path.push(at = cameFrom.get(at)!);
    path.reverse();
    if (best.length === 0 || path.length < best.length) best = path;
    if (best.length === 2) break; // two modules importing each other: none is shorter
  }
  return best;
}

/** Strongly connected components of the runtime import graph (Tarjan). */
export function importCycles(facts: ProjectFacts, ix: FactIndex): string[][] {
  return stronglyConnected(runtimeImports(facts, ix));
}

function stronglyConnected(graph: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  const strong = (v: string): void => {
    // iterative Tarjan to avoid stack overflows on large graphs
    const work: Array<{ v: string; it: Iterator<string> }> = [];
    const enter = (n: string): void => {
      index.set(n, counter);
      low.set(n, counter);
      counter++;
      stack.push(n);
      onStack.add(n);
      work.push({ v: n, it: (graph.get(n) ?? new Set<string>()).values() });
    };
    enter(v);
    while (work.length) {
      const top = work[work.length - 1]!;
      const next = top.it.next();
      if (!next.done) {
        const w = next.value;
        if (!index.has(w)) enter(w);
        else if (onStack.has(w)) low.set(top.v, Math.min(low.get(top.v)!, index.get(w)!));
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1]!.v;
        low.set(parent, Math.min(low.get(parent)!, low.get(top.v)!));
      }
      if (low.get(top.v) === index.get(top.v)) {
        const comp: string[] = [];
        for (;;) {
          const w = stack.pop()!;
          onStack.delete(w);
          comp.push(w);
          if (w === top.v) break;
        }
        if (comp.length > 1) out.push(comp.sort());
      }
    }
  };
  for (const v of [...graph.keys()].sort()) if (!index.has(v)) strong(v);
  return out;
}

/** A hotspot changes at least this often in the window, and more often than nine in ten of the source files that changed (the top tenth). */
const HOTSPOT_MIN_COMMITS = HISTORY_DEFAULTS.minRevisions;
/** Coupling strong enough to call out: half of the two files' changes or more (the fact keeps weaker pairs). */
const STRONG_COUPLING = 0.5;

const day = (iso: string): string => iso.slice(0, 10);

/**
 * "; no test reaches it through imports", when the repository has tests and none imports this file, directly or
 * through others. Nothing of a file whose code was not read: its imports, and what imports it, are not known.
 */
function untested(ix: FactIndex, path: string): string {
  return ix.hasTests && ix.isRead(path) && !ix.reachedByTests(path) ? '; no test reaches it through imports' : '';
}

/** A file with fewer commits says nothing about who knows it. */
const KNOWLEDGE_MIN_COMMITS = 10;
/** One author made this share of a file's changes, or more: the knowledge of it is one person's. */
const KNOWLEDGE_SHARE = 0.9;
/** Fewer regular authors is a solo or pair project (whatever its drive-by contributors): concentration is its normal state, not a finding. */
const KNOWLEDGE_MIN_TEAM = 3;
/** A main author silent in the repository for this long before HEAD has moved on: not recent, as every rule that reads history means it. */
const AUTHOR_GONE_DAYS = HISTORY_DEFAULTS.recentDays;

/**
 * Over what span a history finding counted: "in the year before the analyzed
 * commit", or, when the clone holds less than the window, since the oldest
 * commit it holds. Said without the window's start date, which moves with
 * every commit: a finding's words change when what it is about changes, so
 * that what was written about it (the model's reading) is not thrown away
 * by a commit elsewhere in the repository.
 */
/** The span of history a rule reads, in days. */
function windowDays(history: NonNullable<ProjectFacts['history']>): number {
  return Math.round((Date.parse(history.window.until) - Date.parse(history.window.since)) / 86_400_000);
}

/** The day `days` after `iso`. */
function dayAfter(iso: string, days: number): string {
  return day(new Date(Date.parse(iso) + days * 86_400_000).toISOString());
}

function sinceText(history: NonNullable<ProjectFacts['history']>): string {
  if (history.window.truncated) return `since ${day(history.window.first)} (the oldest commit the clone holds)`;
  const days = Math.round((Date.parse(history.window.until) - Date.parse(history.window.since)) / 86_400_000);
  return `in the ${days === 365 ? 'year' : plural(days, 'day')} before the analyzed commit`;
}

/**
 * Who made a file's commits, as far as it is known: how many people, and
 * whether automated accounts (bots, coding agents) made some or all of them.
 * A count of authors alone would call an agent's work nobody's, or a person's.
 */
function byWhom(file: { commits: number; authors: number; automatedCommits: number }): string {
  if (file.automatedCommits === 0) return `by ${plural(file.authors, 'author')}`;
  if (file.authors === 0) return file.commits === 1 ? 'made by an automated account' : 'all made by automated accounts';
  return `by ${plural(file.authors, 'author')} and, for ${file.automatedCommits} of them, automated accounts`;
}

/** How many modules of a cycle a sentence walks through; a longer one is cut, and says so. */
const CYCLE_SHOWN = 8;

/**
 * What a component of the import graph is, said with a path a reader can
 * follow: each arrow is an import that exists. A component that is more than
 * one ring is named by its size and its shortest cycle.
 */
function cycleMessage(component: readonly string[], cycle: readonly string[]): string {
  const walked = cycle.length > CYCLE_SHOWN ? `${cycle.slice(0, CYCLE_SHOWN).join(' → ')} → … → ${cycle[0]}` : [...cycle, cycle[0]].join(' → ');
  return cycle.length === component.length
    ? `${component.length} modules import each other in a cycle: ${walked}.`
    : `${component.length} modules reach each other through imports. The shortest cycle among them: ${walked}.`;
}

/** How many of a module's exports a sentence about the whole module names; the rest are counted. */
const MODULE_EXPORTS_SHOWN = 6;

export const architectureRules: Rule[] = [
  {
    id: 'architecture.import-cycle',
    languages: ['js', 'python'],
    title: 'Circular dependencies between modules',
    knownAs: ['circular import', 'cyclic dependency'],
    category: 'architecture',
    severity: 'medium',
    precision: 0.95,
    basis: 'Strongly connected components of the resolved runtime import graph (type-only and dynamic imports excluded); each is described by the shortest cycle among its modules, every step of it an import that exists',
    rationale: 'Cycles make initialization order fragile (undefined values at import time), prevent modules from being tested or extracted independently, and grow over time.',
    fix: 'Break the cycle: move the shared piece into a module both sides import, or invert one dependency (pass a function/interface in instead of importing).',
    effort: { baseHours: 2, perOccurrenceHours: 0.5 },
    check: (facts, ix) => {
      const graph = runtimeImports(facts, ix);
      return stronglyConnected(graph).map((comp) => {
        const cycle = shortestCycle(graph, comp);
        return {
          key: comp.join('|'),
          message: cycleMessage(comp, cycle),
          locations: cycleLocations(facts, ix, comp, cycle),
          severity: comp.length >= 10 ? 'high' : 'medium',
          problems: 1, // one tangle to undo, however many imports form it
          data: { modules: comp },
        };
      });
    },
  },
  {
    id: 'architecture.complex-function',
    languages: ['js', 'python', 'go'],
    title: 'Functions too complex to change safely',
    knownAs: ['cyclomatic complexity', 'long function'],
    category: 'architecture',
    severity: 'medium',
    precision: 0.9,
    basis: `Cognitive complexity (Campbell, SonarSource 2017: breaks in the flow weighted by nesting, a run of one boolean operator counted once) ≥ ${COMPLEX} in a function longer than a screen (${plural(SCREEN_LINES, 'line')}), or ≥ ${COMPLEX_AT_ANY_LENGTH} at any length; computed from the AST, for every function, named or not (an inline route or tool handler is named for what it is handed to). In Go, a check that only hands an error on (\`if err != nil { return err }\`) is not counted: it is what an exception does by itself in the other languages`,
    rationale: 'Nested branches past this point are more than a reader holds in mind at once: defects and review misses concentrate in these functions, and changes to them break paths nobody tested.',
    fix: 'Split by responsibility (extract the branches into named functions or a lookup table) and add tests for the extracted paths first.',
    effort: { baseHours: 1, perOccurrenceHours: 3 },
    check: (facts, ix) => perFile(
      facts.symbols.filter((s) => isComplexFunction(s) && ix.isProduct(s.loc.file)).map((s) => (s.complexity >= 50 ? { ...s, severity: 'high' as const } : s)),
      (file, l) => `${file}: ${l.sort((a, b) => b.complexity - a.complexity).slice(0, 5).map((s) => `${s.name} (cognitive complexity ${s.complexity}, ${s.lineCount} lines)`).join(', ')}.`,
      (_f, l) => ({ data: { functions: l.map((s) => ({ name: s.qualifiedName, complexity: s.complexity, lines: s.lineCount })) } }),
    ),
  },
  {
    id: 'architecture.hotspot',
    languages: ['js', 'python', 'go'],
    needs: ['git.history'],
    title: 'Complex code that changes often (hotspots)',
    knownAs: ['code churn', 'technical debt'],
    category: 'architecture',
    severity: 'high',
    precision: 0.8,
    basis: `Git history (hotspots, Tornhill 2015: complexity where the changes are): a product source file changed in more commits than nine in ten of the source files that changed in the window before HEAD (at least ${HOTSPOT_MIN_COMMITS}), and still changing, ${STILL_SAID}, holding a function the complex-function rule flags`,
    rationale: 'Complexity costs where code changes. Each change to a tangled file that changes often risks a defect and slows the next one; fixing these few files pays back on every later change, while complex code nobody touches can wait.',
    fix: 'Start with the file\'s most complex function: cover its paths with tests, then split it along its branches. The next analysis shows whether its complexity fell.',
    effort: { baseHours: 1, perOccurrenceHours: 4 },
    check: (facts, ix) => {
      const history = facts.history;
      const threshold = ix.hotThreshold;
      if (!history || threshold === undefined) return [];
      const hits: RuleHit[] = [];
      for (const [path, file] of Object.entries(history.files)) {
        if (!ix.isProduct(path) || file.commits < threshold) continue;
        // Changed often, and still changing: code that changed often months ago and not since can wait like any other
        const recent = ix.goingOn(file.changes).length;
        if (recent === 0) continue;
        const complex = facts.symbols.filter((s) => s.loc.file === path && isComplexFunction(s)).sort((a, b) => b.complexity - a.complexity);
        const worst = complex[0];
        if (!worst) continue;
        hits.push({
          key: path,
          message: `${path} changed in ${plural(file.commits, 'commit')} ${sinceText(history)}, ${recent} of them in the last ${plural(HISTORY_DEFAULTS.recentDays, 'day')}${file.fixes > 0 ? ` and ${file.fixes} of them ${file.fixes === 1 ? 'a fix' : 'fixes'}` : ''}, ${byWhom(file)}; ${worst.name} has cognitive complexity ${worst.complexity} over ${plural(worst.lineCount, 'line')}${complex.length > 1 ? `, and ${plural(complex.length - 1, 'other function')} in it ${complex.length === 2 ? 'is' : 'are'} complex too` : ''}${untested(ix, path)}.`,
          locations: [worst.loc],
          data: { commits: file.commits, recent_commits: recent, fixes: file.fixes, authors: file.authors, reached_by_tests: ix.reachedByTests(path), window: history.window, functions: complex.map((s) => ({ name: s.qualifiedName, complexity: s.complexity, lines: s.lineCount })) },
          history: [commitEvidence(history, path, file.changes, (e) => `${path}: ${listedCommits(e)} that changed it ${sinceText(history)}`)],
        });
      }
      return hits;
    },
  },
  {
    id: 'architecture.change-coupling',
    languages: ['js', 'python', 'go'],
    needs: ['git.history'],
    title: 'Files that always change together',
    knownAs: ['temporal coupling', 'logical coupling'],
    category: 'architecture',
    severity: 'low',
    precision: 0.7,
    basis: `Git history (change coupling: Gall, Hajek and Jazayeri 1998; Zimmermann et al. 2005): two product source files in different directories, neither importing the other directly (in Go, the other's package), that changed in the same commits at least ${plural(HISTORY_DEFAULTS.minShared, 'time')} and in at least half of their commits (shared ÷ the average of each one's), counting commits of at most ${plural(HISTORY_DEFAULTS.maxChangeset, 'file')} in the window before HEAD, and still do, ${STILL_SAID}`,
    rationale: 'A change to one needs a change to the other, and nothing in either file says so: the next person changes one and ships, and the other breaks or drifts.',
    fix: 'Make the dependency explicit: derive one from the other so there is one source of truth, or move what changes together into one module.',
    effort: { baseHours: 1, perOccurrenceHours: 2 },
    check: (facts, ix) => {
      const history = facts.history;
      if (!history) return [];
      const source = (path: string): boolean => ix.isProduct(path) && ix.files.get(path)?.role === 'source';
      // A pair where one imports the other says so in the code already (through a barrel it does not: the dependency is not visible where the change is made)
      // An import that names a directory names every file of it
      const imported = (path: string): string => (packageIsDirectory(ix.files.get(path)?.language) ? posix.dirname(path) : path);
      const imports = new Set(facts.imports.flatMap((i) => (i.resolved ? [`${i.file}\0${imported(i.resolved)}`] : [])));
      const explicit = (a: string, b: string): boolean => imports.has(`${a}\0${imported(b)}`) || imports.has(`${b}\0${imported(a)}`);
      return history.coupling
        .filter((c) => c.degree >= STRONG_COUPLING && source(c.a) && source(c.b) && posix.dirname(c.a) !== posix.dirname(c.b) && !explicit(c.a, c.b))
        // Changed together, and still doing so: a pair last changed together months ago may no longer depend on each other
        .map((c) => ({ c, recent: ix.goingOn(c.shared).length }))
        .filter(({ recent }) => recent > 0)
        .map(({ c, recent }) => ({
          key: `${c.a}|${c.b}`,
          message: `${c.a} and ${c.b} changed together in ${plural(c.together, 'commit')} ${sinceText(history)}, ${recent} of them in the last ${plural(HISTORY_DEFAULTS.recentDays, 'day')}, ${Math.round(c.degree * 100)}% of their changes, and neither imports the other directly.`,
          locations: [wholeFile(c.a, ix.files.get(c.a)?.lines), wholeFile(c.b, ix.files.get(c.b)?.lines)],
          problems: 1, // one dependency to make explicit
          data: { files: [c.a, c.b], together: c.together, recent_together: recent, degree: c.degree },
          history: [commitEvidence(history, c.a, c.shared, (e) => `${c.a} and ${c.b}: ${listedCommits(e)} that changed both ${sinceText(history)}`)],
          verification: `${c.a} and ${c.b}: the rule reads the commits of the ${plural(windowDays(history), 'day')} before each analysis, so a fix shows in the commits that follow it: it stops reporting the pair once fewer than ${Math.round(STRONG_COUPLING * 100)}% of their changes in that window change both (${Math.round(c.degree * 100)}% now), once ${plural(HISTORY_DEFAULTS.recentDays, 'day')} have passed without a commit that changes both, or one imports the other.`,
        }));
    },
  },
  {
    id: 'architecture.knowledge-concentration',
    languages: ['js', 'python', 'go'],
    needs: ['git.history.complete-window'],
    title: 'Code only one person changes',
    knownAs: ['bus factor', 'truck factor'],
    category: 'developer_experience',
    severity: 'low',
    precision: 0.7,
    basis: `Git history (the truck factor: Avelino et al. 2016): a product source file with at least ${plural(KNOWLEDGE_MIN_COMMITS, 'commit')} in the window, ${Math.round(KNOWLEDGE_SHARE * 100)}% or more of them by one author, that changes often or holds a complex function, in a repository where at least ${plural(KNOWLEDGE_MIN_TEAM, 'author')} work regularly (${plural(HISTORY_DEFAULTS.regularAuthorCommits, 'commit')} or more each in the window: one maintainer with drive-by contributors is not a team); medium when that author has not committed to the repository in the ${plural(AUTHOR_GONE_DAYS, 'day')} before HEAD. Authors are told apart by commit email and never named or stored; automated accounts are not counted as people: bots, and coding agents, which commit from an address nobody reads (noreply@…), under every address their name commits from`,
    rationale: 'What the file does and why lives in one head. A holiday, a move to another team or a departure stops work on it, and a change made by anyone else is made without knowing what it relies on.',
    fix: 'Have a second person make the next changes to it with the first reviewing, and write down what the code cannot say (why it is this way, what must stay true).',
    effort: { baseHours: 2, perOccurrenceHours: 2 },
    check: (facts, ix) => {
      const history = facts.history;
      const hot = ix.hotThreshold;
      if (!history || hot === undefined || history.window.truncated || history.regularAuthors < KNOWLEDGE_MIN_TEAM) return [];
      const until = Date.parse(history.window.until);
      const hits: RuleHit[] = [];
      for (const [path, file] of Object.entries(history.files)) {
        if (!ix.isProduct(path) || file.commits < KNOWLEDGE_MIN_COMMITS || file.mainAuthorShare < KNOWLEDGE_SHARE) continue;
        if (file.commits < hot && !facts.symbols.some((s) => s.loc.file === path && isComplexFunction(s))) continue;
        const gone = until - Date.parse(file.mainAuthorLastActive) > AUTHOR_GONE_DAYS * 86_400_000;
        hits.push({
          key: path,
          message: `${path}: one author made ${Math.round(file.mainAuthorShare * 100)}% of its ${plural(file.commits, 'change')} ${sinceText(history)}${gone ? `, and last committed to the repository on ${day(file.mainAuthorLastActive)}` : ''}.`,
          locations: [wholeFile(path, ix.files.get(path)?.lines)],
          ...(gone ? { severity: 'medium' as const } : {}),
          data: { commits: file.commits, authors: file.authors, main_author_share: file.mainAuthorShare, main_author_last_active: file.mainAuthorLastActive },
          verification: `${path}: the rule reads the commits of the ${plural(windowDays(history), 'day')} before each analysis, so a fix shows as other people's changes to it: it stops reporting the file once one author has made less than ${Math.round(KNOWLEDGE_SHARE * 100)}% of its changes in that window (${Math.round(file.mainAuthorShare * 100)}% now).`,
        });
      }
      return hits;
    },
  },
  {
    id: 'architecture.oversized-module',
    reads: 'repository',
    title: 'Oversized source files',
    knownAs: ['god file', 'large file'],
    category: 'architecture',
    severity: 'low',
    precision: 0.9,
    basis: 'Line count ≥ 1,500 for a product source file',
    rationale: 'Very large files usually hold several responsibilities; they are hard to review, cause merge conflicts and hide dead code.',
    fix: 'Split along the responsibilities the file already has (routes, data access, mapping, validation).',
    effort: { baseHours: 2, perOccurrenceHours: 4 },
    check: (facts, ix) => facts.files
      .filter((f) => f.lines >= 1500 && ix.isProduct(f.path) && f.language !== 'sql')
      .map((f): RuleHit => ({ key: f.path, message: `${f.path} has ${counted(f.lines)} lines.`, locations: [wholeFile(f.path, f.lines)], data: { lines: f.lines } })),
  },
  {
    id: 'architecture.copied-function',
    languages: ['js', 'python', 'go'],
    title: 'The same function written in several files',
    knownAs: ['duplicated code', 'code clone', 'copy and paste', 'CWE-1041'],
    category: 'architecture',
    severity: 'low',
    precision: 0.85,
    basis: 'In TypeScript, JavaScript, Python and Go. Functions and methods of 8 lines and 50 names, values and signs or more whose parameters and body are the same to the last one, in two product files or more, whatever each is called; comments, layout, trailing commas and the kind of quotes are left out. Functions that the same files share are one finding; one written inside another that is a copy is said with it. Copies that differ in a single name are not reported',
    rationale: 'What is fixed in one copy stays wrong in the others, and nothing in either says that the others exist. Where it was measured, changes that reached some copies and not others were very frequent, and a significant number of them were faults (Juergens et al. 2009).',
    fix: 'Keep one where every place that needs it can import it, and delete the others. Where they are meant to go separate ways, or live in parts that can share no code, suppress it with the reason.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.25 },
    check: (facts, ix) => copiedFunctions(facts.symbols, (file) => ix.isProduct(file)).map((shared) => ({
      key: shared.files.join(' '),
      message: copiesInWords(shared),
      locations: shared.functions.flat().map((s) => s.loc),
      data: { files: shared.files, functions: shared.functions.map(([first]) => ({ name: first!.name, lines: first!.lineCount, tokens: first!.written!.tokens })) },
    })),
  },
  {
    id: 'architecture.unused-export',
    languages: ['js'],
    // "Nothing uses it" is said only when every file that could import a TypeScript or JavaScript module was read
    needs: ['code.importers.npm'],
    title: 'Exported code nothing uses',
    knownAs: ['dead code', 'unused code', 'CWE-561'],
    category: 'architecture',
    severity: 'low',
    precision: 0.9,
    basis: 'In TypeScript and JavaScript. Every import is followed to the module it names, through re-exports and workspace packages. Reported: a function or class that a module exports, that the module itself does not use and that no product code imports; and a whole module that exports something and that no product code imports, no manifest exposes or runs, nothing names by its path (a script, a container or CI command, a configuration entry, a path in code) and no framework loads by its place. Never in a file that exports nothing (it is run, not imported), in a published package\'s own exports, in a package with single-file components, or where an import takes the module whole',
    rationale: 'Code nothing uses is still read, tested, updated and kept working through every refactoring, and it tells the next reader that something depends on it. It is what changes made in a hurry leave behind, a coding agent\'s among them.',
    fix: 'Delete it, with the tests that exist only for it. If something outside the repository uses it, say so where it is exported; if it is kept on purpose, suppress it with the reason.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.1 },
    notAssessed: (facts, ix) => {
      const use = ix.exportUse;
      const scripts = facts.files.filter((f) => ix.isProduct(f.path) && /\.[cm]?[jt]sx?$/.test(f.path) && !/\.d\.[cm]?ts$/.test(f.path)).map((f) => f.path);
      // Where imports are not all written where they are read, and where nothing is known to start: two ways of not knowing
      const notKnown = scripts.filter((file) => use.notKnown(file) !== undefined);
      const undecided = scripts.filter((file) => use.undecided(file));
      const reasons = [...new Set(notKnown.map((file) => use.notKnown(file)!))].sort();
      if (undecided.length > 0) reasons.push('nothing in their package is known to start (no entry a manifest exposes or runs, no file a script, container or CI command names, none a framework loads), so whether they are used is not known');
      const files = [...notKnown, ...undecided].sort();
      return files.length > 0 ? { files, reason: reasons.join('; ') } : undefined;
    },
    check: (facts, ix) => {
      const use = ix.exportUse;
      const tested = (tests: ReadonlySet<string>): string => (tests.size > 0 ? `: only ${plural(tests.size, 'test file')} ${tests.size === 1 ? 'does' : 'do'}` : '');
      const named = (e: { name: string }): string => (e.name === 'default' ? 'the default export' : `\`${e.name}\``);
      const hits: RuleHit[] = [];

      // A module product code never loads: all of it is unused, whatever it exports
      for (const f of facts.files) {
        if (!ix.isProduct(f.path) || !/\.[cm]?[jt]sx?$/.test(f.path) || /\.d\.[cm]?ts$/.test(f.path) || !use.unreached(f.path)) continue;
        const { own, passesOn } = use.offers(f.path);
        // A file that exports nothing is run for what it does: something starts it that no import shows
        if (own.length === 0 && !passesOn) continue;
        const shown = own.slice(0, MODULE_EXPORTS_SHOWN).map(named);
        const more = own.length - shown.length;
        const what = own.length === 0
          ? 'which only passes on what other modules export'
          : `which exports ${listed(more > 0 ? [...shown, `${counted(more)} more`] : shown)}`;
        hits.push({
          key: f.path,
          message: `No product code imports ${f.path}, ${what}${tested(use.testsOf(f.path))}.`,
          locations: [wholeFile(f.path, f.lines)],
          data: { module: true, exports: own.map((e) => ({ name: e.name, kind: e.kind })), tests: [...use.testsOf(f.path)].sort() },
        });
      }

      // In a module that is loaded: what it exports and nothing uses
      const unused = facts.exports.filter((e) =>
        (e.kind === 'function' || e.kind === 'class') && !e.usedLocally && ix.isProduct(e.file)
        && use.moduleInUse(e.file) && !use.usedFromOutside(e.file) && !use.usersOf(e).product);
      const byFile = new Map<string, typeof unused>();
      for (const e of unused) addUnder(byFile, e.file, e);
      for (const [file, list] of byFile) {
        const tests = new Set(list.flatMap((e) => [...use.usersOf(e).tests]));
        const names = listed(list.map(named));
        const one = list.length === 1;
        hits.push({
          key: file,
          message: `${names.charAt(0).toUpperCase()}${names.slice(1)} ${one ? 'is' : 'are'} exported from ${file}, and no product code uses ${one ? 'it' : 'them'}${tested(tests)}.`,
          locations: list.map((e) => e.loc),
          data: { exports: list.map((e) => ({ name: e.name, kind: e.kind, tests: [...use.usersOf(e).tests].sort() })) },
        });
      }
      return hits.sort((x, y) => inTextOrder(x.key, y.key));
    },
  },
];

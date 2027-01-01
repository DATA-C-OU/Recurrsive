/**
 * Evidence from the repository for a debate on a verdict: what a reader of
 * one location has not seen. Two lookups answer every question: the
 * definition of a name, and every place a text appears. The first round's
 * lookups are chosen by rule from the code at the location; later rounds
 * answer what the debaters ask for.
 *
 * A name is resolved as the language would, from the line that uses it: a
 * declaration in the same file that the line can see (module level, or in a
 * function around the line), then the module a named import brings it from.
 * Only a lookup a debater asks for may go further: project-wide, and only
 * when the name is distinctive (a common name defined across the project
 * resolves to nothing rather than to an unrelated definition).
 *
 * Everything here is deterministic: the same checkout and the same lookups
 * give the same evidence, in the same order, so a debate can be checked for
 * staleness by asking again. Files are read only inside the checkout, as for
 * excerpts.
 */

import type { FileRole, Lookup, ProjectFacts, SymbolFact } from '#core';
import { addUnder, excerptOf, inTextOrder, plural, renderExcerpt, type CodeExcerpt, counted, withoutLineNumbers } from '#core';
import type { Checkout } from '#engine';

/** A piece of evidence: what it is, and its numbered lines. */
export interface Evidence {
  /** What it is, as the debaters and the people reading the debate see it. */
  label: string;
  file: string;
  /** The line its label names, and the last one where it names a stretch; none when it is about no line. */
  line?: number;
  endLine?: number;
  excerpt: CodeExcerpt;
  /** A note under the lines (what else was found and not shown). */
  note?: string;
  /**
   * What of the note a verdict can rest on, where that is not all of it: that
   * there are more lines, and not how many, nor in how many files they were
   * looked for. Those move with every commit, and nobody can cite them.
   */
  restsOn?: string;
}

/** Render evidence for the model: its label, its lines, its note. A lookup that found nothing is a label and a note. */
export function renderEvidence(e: Evidence): string {
  if (e.excerpt.lines.length === 0) return [`${e.label}.`, ...(e.note ? [e.note] : [])].join('\n');
  return [`${e.label}:`, '```', renderExcerpt(e.excerpt), '```', ...(e.note ? [e.note] : [])].join('\n');
}

/** The place a piece of evidence is at, as its label names it. */
const placeOf = (e: Pick<Evidence, 'file' | 'line' | 'endLine'>): string => `${e.file}:${e.line}${e.endLine ? `-${e.endLine}` : ''}`;

/**
 * What a verdict rests on of a piece of evidence: what it is, in which file,
 * and what its lines say; not the numbers of those lines, and of its note
 * only what says something of them ({@link Evidence.restsOn}). While it is
 * the same, a debate held on it still describes the repository.
 */
export function groundOf(e: Evidence): string {
  return [
    e.line === undefined ? e.label : e.label.replace(placeOf(e), () => e.file),
    withoutLineNumbers(renderExcerpt(e.excerpt)),
    e.restsOn ?? e.note ?? '',
  ].join('\n');
}

/** The lines shown so far in a debate: answers leave them out, and citations must name one of them. */
export class ShownLines {
  private readonly byFile = new Map<string, Map<number, string>>();

  add(file: string, excerpt: CodeExcerpt): void {
    let lines = this.byFile.get(file);
    if (!lines) this.byFile.set(file, (lines = new Map()));
    for (const l of excerpt.lines) lines.set(l.n, l.text);
  }

  has(file: string, n: number): boolean {
    return this.byFile.get(file)?.has(n) ?? false;
  }

  /** The text of a shown line, or undefined when it was not shown. */
  text(file: string, n: number): string | undefined {
    return this.byFile.get(file)?.get(n);
  }
}

/** Definitions shown for one name, at most; the others are listed by location. */
const MAX_DEFINITIONS = 2;
/** Lines of one definition shown, at most (its beginning and end when longer). */
const MAX_DEFINITION_LINES = 40;
/** Lines of a declaration the symbol table does not hold (a constant, a variable, a type): its statement, as far as a reader needs. */
const DECLARATION_LINES = 15;
/** Lines that name a text shown per lookup, at most; and per file, so one file cannot fill them. */
const MAX_MENTIONS = 8;
const MAX_MENTIONS_PER_FILE = 3;
/** Files a mentions lookup lists by name when it has more than it shows. */
const MAX_LISTED_FILES = 10;
/** Lookups chosen by rule for a location: names it uses that resolve to a definition, and texts it names. */
const FIRST_DEFINITIONS = 3;
const FIRST_MENTIONS = 2;
/** A text named on more lines than this is everywhere, and says little about one finding: the first round does not look for it. */
const MAX_FIRST_MENTIONS = 150;
/** A name defined at most this many times in the project resolves project-wide when a debater asks for it. */
const MAX_DISTINCTIVE = 3;
/** Shortest text worth looking for; longer ones are cut (a lookup is a short name or phrase). */
export const MIN_LOOKUP_CHARS = 3;
export const MAX_LOOKUP_CHARS = 120;

/** Which files a mentions lookup shows first: code and its tests, then what configures and builds it, then the rest. */
const ROLE_ORDER: FileRole[] = ['source', 'test', 'config', 'build', 'script', 'migration', 'docs', 'example', 'fixture', 'generated', 'vendored', 'asset'];

const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|go)$/;
const CODE_EXT = /\.(?:[cm]?[jt]sx?|py)$/;
export const KEYWORDS: ReadonlySet<string> = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'delete', 'else', 'export', 'extends', 'false',
  'finally', 'for', 'from', 'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of', 'return', 'static', 'super',
  'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void', 'while', 'yield', 'type', 'interface', 'def', 'self',
  'None', 'True', 'False', 'and', 'not', 'or', 'pass', 'with', 'lambda', 'elif', 'func', 'string', 'number', 'boolean', 'any', 'unknown',
]);

/** Where a lookup is asked from: the file under debate and the line the finding points at. */
export interface LookupOrigin {
  file: string;
  line: number;
}

export interface CodeContext {
  /** The construct at a location, as the first reading was shown it. */
  construct(file: string, line: number, endLine?: number): Evidence | null;
  /** The first round's lookups for a location: chosen by rule from its code. */
  firstLookups(file: string, line: number, endLine?: number): Lookup[];
  /** Whether a text appears on at most so many lines, outside the lines already shown: one that is everywhere is not looked for to its end. */
  onAtMost(most: number, term: string, shown: ShownLines): boolean;
  /** Answer a lookup asked about a location, leaving out lines already shown. Empty when there is nothing new to show. */
  answer(lookup: Lookup, from: LookupOrigin, shown: ShownLines): Evidence[];
}

/** A place a name is defined. */
interface Site {
  file: string;
  line: number;
  endLine?: number;
  what: string;
}

/** A name a file imports: from which module, under which name it is exported there. */
interface ImportedName {
  specifier: string;
  exported: string;
}

/** The names an import statement binds (TypeScript, JavaScript and Python; what a Go file takes of a package is in the facts), each with the module and the name it is exported under. */
export function importedNames(text: string): Map<string, ImportedName> {
  const out = new Map<string, ImportedName>();
  const bind = (local: string, specifier: string, exported: string) => {
    if (/^[A-Za-z_$][\w$]*$/.test(local)) out.set(local, { specifier, exported });
  };
  for (const m of text.matchAll(/\bimport\s+(?:type\s+)?([^'";]*?)\s*\bfrom\s*['"]([^'"]+)['"]/g)) {
    const clause = m[1]!.trim();
    const specifier = m[2]!;
    const named = /\{([^}]*)\}/.exec(clause)?.[1];
    for (const part of (named ?? '').split(',')) {
      const p = part.trim().replace(/^type\s+/, '');
      if (!p) continue;
      const [exported, local] = p.split(/\s+as\s+/).map((x) => x.trim());
      bind(local ?? exported!, specifier, exported!);
    }
    const rest = clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
    const ns = /\*\s*as\s+([A-Za-z_$][\w$]*)/.exec(rest)?.[1];
    if (ns) bind(ns, specifier, '*');
    const def = /^([A-Za-z_$][\w$]*)/.exec(rest.replace(/\*\s*as\s+[A-Za-z_$][\w$]*/, '').trim())?.[1];
    if (def) bind(def, specifier, 'default');
  }
  for (const m of text.matchAll(/\b(?:const|let|var)\s+\{([^}]*)\}\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    for (const part of m[1]!.split(',')) {
      const [exported, local] = part.split(':').map((x) => x.trim());
      if (exported) bind(local ?? exported, m[2]!, exported);
    }
  }
  for (const m of text.matchAll(/^[ \t]*from\s+([\w.]+)\s+import\s+\(?([^)\n]+)\)?/gm)) {
    for (const part of m[2]!.split(',')) {
      const [exported, local] = part.trim().split(/\s+as\s+/).map((x) => x.trim());
      if (exported) bind(local ?? exported, m[1]!, exported);
    }
  }
  return out;
}

/** The repository's code: where a name's definition is looked for. */
function codeFilesOf(facts: Pick<ProjectFacts, 'files'>): string[] {
  return facts.files.map((f) => f.path).filter((f) => CODE_FILE.test(f));
}

/**
 * Every file a debate's lookups can read: each file of the analysis, since a
 * mention is searched for in all of them (lockfiles, configuration and
 * examples too, not only code). The reasoning step loads them into the
 * checkout before a debate is held or checked; the lookups read no other.
 */
export function lookupFilesOf(facts: Pick<ProjectFacts, 'files'>): string[] {
  return facts.files.map((f) => f.path);
}

/**
 * The evidence a debate can be given about a checkout, found through the
 * facts the analysis extracted from it. It reads the files a lookup can
 * search ({@link lookupFilesOf}) and the locations debated, from the
 * checkout, which must have loaded them.
 */
export function codeContext(checkout: Checkout, facts: Pick<ProjectFacts, 'files' | 'symbols' | 'imports' | 'packages'>): CodeContext {
  const read = (file: string): string[] | null => checkout.lines(file);
  const roleOf = new Map<string, FileRole>(facts.files.map((f) => [f.path, f.role]));
  const symbolsByName = new Map<string, SymbolFact[]>();
  const symbolsByFile = new Map<string, SymbolFact[]>();
  for (const s of facts.symbols) {
    addUnder(symbolsByName, s.name, s);
    addUnder(symbolsByFile, s.loc.file, s);
  }
  const workspaceDirs = new Map(facts.packages.filter((p) => p.name).map((p) => [p.name!, p.dir]));
  const codeFiles = codeFilesOf(facts);

  /** The innermost function or method around a line, if any. */
  const functionAround = (file: string, n: number, except?: SymbolFact): SymbolFact | undefined => (symbolsByFile.get(file) ?? [])
    .filter((s) => s !== except && (s.kind === 'function' || s.kind === 'method') && s.loc.line <= n && (s.loc.endLine ?? s.loc.line) >= n)
    .sort((a, b) => b.loc.line - a.loc.line)[0];
  const encloses = (s: SymbolFact | undefined, n: number): boolean => !s || (s.loc.line <= n && (s.loc.endLine ?? s.loc.line) >= n);

  /** Declaration lines of a name in a file that the symbol table does not hold (constants, variables, enums, types). */
  const declarationsIn = (term: string, file: string): number[] => {
    if (!/^[A-Za-z_$][\w$]*$/.test(term) || !checkout.mayHold(file, term)) return [];
    const declaration = new RegExp(`(?:^|[\\s(])(?:export\\s+)?(?:declare\\s+)?(?:const|let|var|enum|type|interface|class|function\\*?|def|func)\\s+${term.replace(/\$/g, '\\$')}\\b`, 'm');
    const lines = checkout.mayHold(file, declaration) ? read(file) : null;
    if (!lines) return [];
    const held = new Set((symbolsByFile.get(file) ?? []).filter((s) => s.name === term).map((s) => s.loc.line));
    const out: number[] = [];
    for (let i = 0; i < lines.length; i++) if (!held.has(i + 1) && declaration.test(lines[i]!)) out.push(i + 1);
    return out;
  };

  const symbolSite = (s: SymbolFact): Site => ({ file: s.loc.file, line: s.loc.line, ...(s.loc.endLine ? { endLine: s.loc.endLine } : {}), what: `${s.kind} ${s.qualifiedName.split('#').pop()}` });

  /** Definitions of a name in a file that a line of it can see: at module level, or in a function around the line. */
  const visibleIn = (term: string, file: string, from?: number): Site[] => {
    const sees = (n: number, self?: SymbolFact) => from === undefined ? functionAround(file, n, self) === undefined : encloses(functionAround(file, n, self), from);
    return [
      ...(symbolsByFile.get(file) ?? []).filter((s) => s.name === term && sees(s.loc.line, s)).map(symbolSite),
      ...declarationsIn(term, file).filter((n) => sees(n)).map((line) => ({ file, line, what: 'declaration' })),
    ].sort((a, b) => a.line - b.line);
  };

  /** The files an import specifier of `from` names: a relative path, a workspace package's code, a path alias. */
  const targetsOf = (from: string, specifier: string): string[] => {
    const facts_ = facts.imports.find((i) => i.file === from && i.specifier === specifier);
    if (facts_?.resolved) return [facts_.resolved];
    if (facts_?.kind === 'workspace' && facts_.packageName && workspaceDirs.has(facts_.packageName)) {
      const dir = workspaceDirs.get(facts_.packageName)!;
      return codeFiles.filter((f) => dir !== '' && f.startsWith(`${dir}/`) && roleOf.get(f) === 'source');
    }
    // `@/lib/db`, `~/lib/db`: what follows the alias names a file
    const tail = /^[@~#][^/]*\/(.+)$/.exec(specifier)?.[1]?.replace(CODE_EXT, '');
    if (tail) return codeFiles.filter((f) => { const bare = f.replace(CODE_EXT, '').replace(/\/index$/, ''); return bare === tail || bare.endsWith(`/${tail}`); });
    // Python: a dotted module inside the project
    if (/^[\w.]+$/.test(specifier) && !specifier.startsWith('.')) {
      const path = specifier.replace(/\./g, '/');
      return codeFiles.filter((f) => f === `${path}.py` || f === `${path}/__init__.py` || f.endsWith(`/${path}.py`));
    }
    return [];
  };

  const importedBy = new Map<string, Map<string, ImportedName>>();
  const importsOf = (file: string): Map<string, ImportedName> => {
    let names = importedBy.get(file);
    if (!names) importedBy.set(file, (names = importedNames((read(file) ?? []).join('\n'))));
    return names;
  };

  /**
   * Where a name is defined as a line sees it: a definition in its file it
   * can see (which shadows the rest), else what a named import brings, or, in
   * Go, the file of its package or of one it imports that declares it.
   */
  const resolve = (term: string, from: LookupOrigin): Site[] => {
    const local = visibleIn(term, from.file, from.line);
    if (local.length > 0) return local;
    if (from.file.endsWith('.go')) return facts.imports.filter((i) => i.file === from.file && i.resolved && i.names?.includes(term)).flatMap((i) => visibleIn(term, i.resolved!));
    const imported = importsOf(from.file).get(term);
    if (!imported || imported.exported === '*') return [];
    const name = imported.exported === 'default' ? term : imported.exported;
    return targetsOf(from.file, imported.specifier).flatMap((f) => {
      const there = visibleIn(name, f);
      // A default export under another name: the module's `export default` itself
      if (there.length === 0 && imported.exported === 'default') {
        const n = (read(f) ?? []).findIndex((l) => /^\s*export\s+default\b/.test(l));
        return n >= 0 ? [{ file: f, line: n + 1, what: 'default export' }] : [];
      }
      return there;
    });
  };

  const construct = (file: string, line: number, endLine?: number): Evidence | null => {
    const lines = read(file);
    const excerpt = lines ? excerptOf(lines, line, endLine) : null;
    return excerpt ? { label: `Code at ${file}:${line}`, file, excerpt } : null;
  };

  /** Where a line sits: the innermost function or class around it, or the keys above it in a JSON or YAML document. */
  const within = (file: string, n: number, lines: readonly string[]): string | undefined => {
    if (CODE_FILE.test(file)) {
      const around = (symbolsByFile.get(file) ?? []).filter((s) => s.loc.line <= n && (s.loc.endLine ?? s.loc.line) >= n);
      const inner = around.sort((a, b) => (b.loc.line - a.loc.line) || ((a.loc.endLine ?? 0) - (b.loc.endLine ?? 0)))[0];
      return inner ? `in ${inner.qualifiedName.split('#').pop()}` : undefined;
    }
    if (!/\.(?:json|jsonc|ya?ml)$/.test(file)) return undefined;
    const indent = (s: string) => s.length - s.trimStart().length;
    let current = indent(lines[n - 1] ?? '');
    const keys: string[] = [];
    for (let i = n - 2; i >= 0 && current > 0; i--) {
      const l = lines[i]!;
      if (l.trim() === '' || indent(l) >= current) continue;
      const key = /^\s*"([^"]+)"\s*:\s*[[{]\s*$/.exec(l)?.[1] ?? /^\s*-?\s*([^#\s"'][^:]*?|"[^"]+"|'[^']+'):\s*(?:#.*)?$/.exec(l)?.[1];
      current = indent(l);
      if (key) keys.unshift(key.replace(/^["']|["']$/g, ''));
    }
    return keys.length > 0 ? `under ${keys.join(' › ')}` : undefined;
  };

  const definitionPieces = (term: string, sites: Site[], shown: ShownLines): Evidence[] => {
    const fresh = sites.filter((d) => !shown.has(d.file, d.line));
    const pieces: Evidence[] = [];
    for (const d of fresh.slice(0, MAX_DEFINITIONS)) {
      const lines = read(d.file);
      if (!lines) continue;
      const symbol = !d.what.startsWith('declaration') && !d.what.startsWith('default');
      const last = d.endLine ?? (symbol ? d.line : Math.min(lines.length, d.line + DECLARATION_LINES - 1));
      const excerpt = excerptOf(lines, d.line, last, { context: 0, max: symbol ? MAX_DEFINITION_LINES : DECLARATION_LINES });
      if (!excerpt) continue;
      const at = { file: d.file, line: d.line, ...(d.endLine && d.endLine > d.line ? { endLine: d.endLine } : {}) };
      pieces.push({ label: `Definition of ${term} (${d.what}) at ${placeOf(at)}`, ...at, excerpt });
    }
    const others = fresh.slice(MAX_DEFINITIONS);
    if (others.length > 0 && pieces.length > 0) {
      pieces[pieces.length - 1]!.restsOn = `More definitions named ${term}, not shown.`;
      pieces[pieces.length - 1]!.note = `${counted(others.length)} more ${others.length === 1 ? 'definition' : 'definitions'} named ${term}, not shown: ${others.slice(0, MAX_LISTED_FILES).map((d) => `${d.file}:${d.line}`).join(', ')}${others.length > MAX_LISTED_FILES ? ', …' : ''}`;
    }
    return pieces;
  };

  /**
   * A definition a debater asked for: as the line resolves it, else
   * project-wide when the name is distinctive. Finding none is said, with
   * where else the name is defined when it is common: an absence is evidence.
   */
  const definitions = (term: string, from: LookupOrigin, shown: ShownLines): Evidence[] => {
    let sites = resolve(term, from);
    let elsewhere: Site[] = [];
    if (sites.length === 0) {
      const may = checkout.thatMayHold(term);
      const all = [
        ...(symbolsByName.get(term) ?? []).map(symbolSite),
        ...codeFiles.filter((f) => may.has(f)).flatMap((f) => declarationsIn(term, f).filter((n) => functionAround(f, n) === undefined).map((line) => ({ file: f, line, what: 'declaration' }))),
      ].sort((a, b) => inTextOrder(a.file, b.file) || a.line - b.line);
      if (all.length <= MAX_DISTINCTIVE) sites = all;
      else elsewhere = all;
    }
    if (sites.length > 0) {
      const pieces = definitionPieces(term, sites, shown);
      return pieces.length > 0 ? pieces : [{ label: `Every definition of ${term} that ${from.file}:${from.line} can reach is among the lines already shown`, file: from.file, excerpt: { lines: [] } }];
    }
    return [{
      label: `No definition of ${term} that ${from.file}:${from.line} can reach (in its own file or a module it imports by name)`,
      file: from.file,
      excerpt: { lines: [] },
      ...(elsewhere.length > 0 ? { restsOn: `${term} is defined elsewhere in the project, nowhere reachable from this line.` } : {}),
      note: elsewhere.length > 0
        ? `${term} is defined in ${elsewhere.length} places in the project, none of them reachable from this line: ${elsewhere.slice(0, MAX_LISTED_FILES).map((d) => `${d.file}:${d.line}`).join(', ')}${elsewhere.length > MAX_LISTED_FILES ? ', …' : ''}`
        : `Nothing named ${term} is defined in the project's code that was read: it comes from a dependency, the runtime, or nowhere.`,
    }];
  };

  /** What a mention is searched for in, in the order it is shown from. */
  const searched = lookupFilesOf(facts).sort((a, b) => ROLE_ORDER.indexOf(roleOf.get(a)!) - ROLE_ORDER.indexOf(roleOf.get(b)!) || inTextOrder(a, b));
  type Hits = { file: string; lines: number[] };
  /** The lines of one file that contain a text. */
  const linesOf = (file: string, term: string): Hits => ({ file, lines: (read(file) ?? []).flatMap((text, i) => (text.includes(term) ? [i + 1] : [])) });
  const holding = new Map<string, Hits[]>();
  /** The lines of each file that contain a text: found once for each text, which several verdicts ask about. */
  const linesWith = (term: string): Hits[] => {
    let hits = holding.get(term);
    if (!hits) {
      const may = checkout.thatMayHold(term);
      hits = searched.filter((file) => may.has(file)).map((file) => linesOf(file, term));
      holding.set(term, hits);
    }
    return hits;
  };

  /** Those lines, outside the ones already shown; files in role order. */
  const hitsOf = (term: string, shown: ShownLines): Hits[] => linesWith(term)
    .map(({ file, lines }) => ({ file, lines: lines.filter((n) => !shown.has(file, n)) }))
    .filter((h) => h.lines.length > 0);

  const onAtMost = (most: number, term: string, shown: ShownLines): boolean => {
    let found = 0;
    for (const file of checkout.thatMayHold(term)) {
      if (!roleOf.has(file)) continue; // read for its own sake, and no part of what is searched
      found += linesOf(file, term).lines.filter((n) => !shown.has(file, n)).length;
      if (found > most) return false;
    }
    return true;
  };

  /** Every line that contains a text, outside the lines already shown: spread over kinds of file and files, with what else was found. */
  const mentions = (term: string, shown: ShownLines): Evidence[] => {
    const hits = hitsOf(term, shown);
    // So that one file (a lockfile, a long test) or one kind (a hundred imports) cannot fill the budget: the
    // first line of the first file of each role, then of the next files, then the second lines, …
    const roleIndex = new Map<string, number>();
    const perRole = new Map<FileRole, number>();
    for (const h of hits) {
      const role = roleOf.get(h.file) ?? 'asset';
      roleIndex.set(h.file, perRole.get(role) ?? 0);
      perRole.set(role, (perRole.get(role) ?? 0) + 1);
    }
    const order = hits
      .flatMap((h) => h.lines.slice(0, MAX_MENTIONS_PER_FILE).map((n, k) => ({ file: h.file, n, k })))
      .sort((a, b) => a.k - b.k
        || roleIndex.get(a.file)! - roleIndex.get(b.file)!
        || ROLE_ORDER.indexOf(roleOf.get(a.file) ?? 'asset') - ROLE_ORDER.indexOf(roleOf.get(b.file) ?? 'asset')
        || inTextOrder(a.file, b.file));
    const take = new Map<string, number[]>();
    for (const c of order.slice(0, MAX_MENTIONS)) addUnder(take, c.file, c.n);
    for (const lines of take.values()) lines.sort((x, y) => x - y);
    const pieces: Evidence[] = [];
    for (const h of hits) {
      const lines = read(h.file)!;
      for (const n of take.get(h.file) ?? []) {
        const excerpt = excerptOf(lines, n, n, { context: 1, max: 3 });
        if (!excerpt) continue;
        const where = within(h.file, n, lines);
        const at = { file: h.file, line: n };
        pieces.push({ label: `"${term}" at ${placeOf(at)}${where ? ` (${where})` : ''}`, ...at, excerpt });
      }
    }
    // What was searched, so that what is not there can be told from what is not shown
    const whereSearched = `the ${plural(facts.files.length, 'file')} the analysis read (the repository, without what .gitignore excludes, dependencies and build output)`;
    if (pieces.length === 0) {
      return [{ label: `No line contains "${term}", besides those already shown`, file: '', excerpt: { lines: [] }, restsOn: '', note: `Searched ${whereSearched}.` }];
    }
    const shownCount = [...take.values()].reduce((sum, l) => sum + l.length, 0);
    const rest = hits.map((h) => ({ file: h.file, more: h.lines.length - (take.get(h.file)?.length ?? 0) })).filter((h) => h.more > 0);
    const more = rest.reduce((sum, h) => sum + h.more, 0);
    pieces[pieces.length - 1]!.restsOn = rest.length > 0 ? `More lines contain "${term}" than those shown.` : `No other line contains "${term}".`;
    pieces[pieces.length - 1]!.note = rest.length > 0
      ? `"${term}" appears on ${counted(more)} more ${more === 1 ? 'line' : 'lines'} than the ${shownCount} shown: ${rest.slice(0, MAX_LISTED_FILES).map((h) => `${h.file} (${h.more})`).join(', ')}${rest.length > MAX_LISTED_FILES ? ', …' : ''}`
      : `These are all the lines that contain "${term}", besides those already shown, in ${whereSearched}.`;
    return pieces;
  };

  // Names the construct uses that resolve, from the line, to a few definitions not shown: the evidence line's
  // first. A member (`x.get`) resolves through a value's type, which the analysis does not know, and a key or a
  // parameter (`name: …`) is not a use: a debater may still ask for them.
  const definitionLookups = (file: string, line: number, excerpt: CodeExcerpt, shown: ShownLines): Lookup[] => {
    if (!CODE_FILE.test(file)) return [];
    const out: Lookup[] = [];
    const ordered = [...excerpt.lines].sort((a, b) => Number(b.n === line) - Number(a.n === line) || a.n - b.n);
    const seen = new Set<string>();
    for (const l of ordered) {
      const code = l.text.replace(/(["'`])(?:(?!\1)[^\\]|\\.)*\1/g, '""').replace(/\/\/.*$/, '');
      for (const m of code.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*(?![\w$]|\s*\??:(?!:))/g)) {
        const name = m[0];
        if (out.length >= FIRST_DEFINITIONS) return out;
        if (seen.has(name) || name.length < MIN_LOOKUP_CHARS || KEYWORDS.has(name)) continue;
        seen.add(name);
        const sites = resolve(name, { file, line });
        if (sites.length <= MAX_DISTINCTIVE && sites.some((d) => !shown.has(d.file, d.line))) out.push({ kind: 'definition', term: name });
      }
    }
    return out;
  };

  // What the evidence line names (a package, a route, a key, a distinctive message): where else it appears, when
  // that is not everywhere. Nowhere is an answer too: a name no other line holds is evidence of what is not there
  const mentionLookups = (text: string, shown: ShownLines): Lookup[] => {
    const literals = [...text.matchAll(/(["'`])((?:(?!\1)[^\\$]|\\.){3,120})\1/g)].map((m) => m[2]!.trim());
    const distinctive = (t: string): boolean => /[A-Za-z]/.test(t) && !t.startsWith('.')
      && (/\s/.test(t) ? t.length >= 16 : t.length >= MIN_LOOKUP_CHARS && t.length <= 80);
    const out: Lookup[] = [];
    for (const t of [...new Set(literals)].filter(distinctive)) {
      if (out.length >= FIRST_MENTIONS) break;
      if (onAtMost(MAX_FIRST_MENTIONS, t, shown)) out.push({ kind: 'mentions', term: t });
    }
    return out;
  };

  const firstLookups = (file: string, line: number, endLine?: number): Lookup[] => {
    const lines = read(file);
    const excerpt = lines ? excerptOf(lines, line, endLine) : null;
    if (!lines || !excerpt) return [];
    const shown = new ShownLines();
    shown.add(file, excerpt);
    const out = [...definitionLookups(file, line, excerpt, shown), ...mentionLookups(lines[line - 1] ?? '', shown)];
    // A finding at the top of a file is usually about the file: where it is named (a script that writes it, an import of it)
    const stem = file.replace(/\.[^./]+$/, '');
    if (line === 1 && stem.length >= MIN_LOOKUP_CHARS && hitsOf(stem, shown).length > 0) out.push({ kind: 'mentions', term: stem });
    return out;
  };

  const answer = (lookup: Lookup, from: LookupOrigin, shown: ShownLines): Evidence[] => {
    const term = lookup.term.trim().slice(0, MAX_LOOKUP_CHARS);
    if (term.length < MIN_LOOKUP_CHARS) return [];
    if (lookup.kind === 'mentions') return mentions(term, shown);
    // The first round's definitions are those the line resolves; a debater's may reach a distinctive name anywhere
    return definitions(term, from, shown);
  };

  return { construct, firstLookups, onAtMost, answer };
}

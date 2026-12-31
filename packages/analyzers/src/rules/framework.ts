/**
 * Rule framework: rules are pure functions over {@link ProjectFacts}.
 *
 * Confidence is not a guess per finding. Each rule states the precision of
 * its detection method and the basis for it (e.g. "exact AST match"); that
 * precision is the finding's confidence, optionally adjusted by evidence the
 * rule observed (`RuleHit.confidence`). Finding IDs are deterministic, so the
 * same issue keeps its ID across runs and can be tracked to resolution.
 */

import type {
  Analyzer,
  AnalysisContext,
  Ecosystem,
  EndpointFact,
  Evidence,
  EvidenceRequirementResult,
  FactLocation,
  FileFact,
  FileRole,
  Finding,
  OpportunityCategory,
  OutboundCallFact,
  HistoryEvidence,
  HistoryFact,
  PackageFact,
  ProjectFacts,
  Severity,
} from '#core';
import { PRODUCT, addUnder, ecosystemOf, knownName, HISTORY_DEFAULTS, PROGRAMMING_LANGUAGES, listed, stableId, nowISO, calibratedPrecision, plural, repairsItsFiles, isProgrammingLanguage, isUnknownKind, languageName, parsedLanguageNames, frameworksWithUnreadRoutes, frameworksWithRoutesRead, namedFrameworks, inTextOrder } from '#core';
import type { FixStep, Judged, PlaceBeside, RuleFeedback, WayStep } from '#core';
import { SeveritySchema } from '#core';
import { CallGraph } from './call-graph.js';
import { RequestData } from './request-data.js';
import { ExportUse } from './export-use.js';

export interface RuleHit {
  /** Stable key that identifies this occurrence group across runs (e.g. a file path). */
  key: string;
  /** Specific message for this hit; the rule title is used for the headline. */
  message: string;
  /** Where it is; for each how it is reached, when that is not at the place itself, what to read beside it, and how severe it is there, when that is not the rule's severity. */
  locations: Array<FactLocation & { way?: WayStep[]; beside?: PlaceBeside; severity?: Severity }>;
  /** Overrides the rule severity for this hit. Left out, a hit is as severe as the most severe of its places. */
  severity?: Severity;
  /**
   * How many problems this hit is, for the ranking (default: one per
   * location). A hit whose locations are parts of one problem says 1: an
   * import cycle is one cycle to break, however many imports form it.
   */
  problems?: number;
  /** Overrides the rule precision when the hit carries stronger/weaker evidence. */
  confidence?: number;
  /** Structured data shown with the evidence (counts, names, values). */
  data?: Record<string, unknown>;
  /**
   * What to do about this hit, when it can be said more closely than the
   * rule's general advice: in the terms of the framework the code is
   * written with, not of every framework the rule knows.
   */
  fix?: string;
  /**
   * The changes that fix it, when others of the rule's hits may be fixed by
   * the same ones: an upgrade that takes several packages along, a command
   * that takes a name after another. An opportunity says each once, with how
   * many of its findings it is for.
   */
  steps?: FixStep[];
  /**
   * The commits the hit was made from, when it was made from the history
   * (`commitEvidence`): kept on the finding as `historical` evidence, so
   * whoever reads it sees what the rule counted.
   */
  history?: HitHistory[];
  /**
   * How a fix of this hit is verified, when it is not that the code changes
   * and the next analysis no longer finds it: a hit made from the history
   * says what in the history has to change, and when that can be. It
   * becomes the first step of the opportunity's validation plan.
   */
  verification?: string;
}

/** The commits a hit counted for one file, with the sentence that says what they are. */
export interface HitHistory extends HistoryEvidence {
  description: string;
}

/** Commits listed with a finding made from the history, at most (the newest). */
export const MAX_COMMITS_LISTED = 12;

/**
 * The commits a rule counted for a file, as evidence: the newest of them
 * listed, with how many there were. `indexes` are a file's `changes` or a
 * pair's `shared`, already narrowed to the ones the rule counted.
 */
export function commitEvidence(history: HistoryFact, file: string, indexes: readonly number[], describe: (evidence: HistoryEvidence) => string): HitHistory {
  const counted = indexes.flatMap((i) => (history.commits[i] ? [history.commits[i]] : []));
  // "[fix]" on a line means what a count of fixes means: the commit repaired something in the files it changed
  const listed = counted.slice(0, MAX_COMMITS_LISTED).map((c) => ({ id: c.id, at: c.at, subject: c.subject, fix: repairsItsFiles(c) }));
  const evidence = { file, commits: listed, total: counted.length };
  return { ...evidence, description: describe(evidence) };
}

/** "the 8 commits" or "the latest 12 of the 17 commits": how many of the commits a rule counted its evidence lists. */
export function listedCommits(evidence: HistoryEvidence, noun = 'commit'): string {
  return evidence.commits.length < evidence.total
    ? `the latest ${evidence.commits.length} of the ${plural(evidence.total, noun)}`
    : `the ${plural(evidence.total, noun)}`;
}

/**
 * What a rule can need. `code.importers.<ecosystem>` is the need of a rule
 * that says nothing imports or uses something written in that ecosystem's
 * languages: every file that could import it was read. `code.routes` is the
 * need of a rule that concludes from the routes a project registers: the
 * framework it answers requests with is one whose routes are read
 * (`WEB_FRAMEWORKS` in the core).
 */
export type EvidenceNeedId = 'code' | `code.importers.${Ecosystem}` | 'code.routes' | 'git.history' | 'git.history.complete-window' | 'git.history.versions' | 'vulnerabilities.lookup';

/** The facts that come from reading code: functions, calls, imports, routes and what else an extractor finds in a parsed file. */
const CODE_FACTS = [
  'symbols', 'imports', 'exports', 'endpoints', 'requestHooks', 'outbound', 'llmClients', 'llmCalls', 'envVars',
  'dangerous', 'errorHandling', 'performance', 'objectReconstructions', 'savedOver', 'calls', 'handedOn', 'objects', 'routers', 'mounts', 'addressTexts', 'accessibility',
] as const satisfies ReadonlyArray<keyof ProjectFacts>;
type CodeFactKey = (typeof CODE_FACTS)[number];

/**
 * What a rule that reads the repository, not its code, is given: its files
 * as they are listed, the manifests, lockfiles, CI, containers, migrations,
 * documents and history, and what is written in any file as text. The facts
 * extracted from parsed code are not in it, so such a rule cannot depend on
 * the language the code is written in.
 */
export type RepositoryFacts = Omit<ProjectFacts, CodeFactKey>;

/** The readers of code: one reads TypeScript, JavaScript and the script of components, one Python, one Go. */
export type CodeReader = 'js' | 'python' | 'go';

/** What a rule declares of the evidence it reads. */
interface RuleEvidence {
  needs?: EvidenceNeedId[];
  reads?: 'code' | 'repository';
  languages?: readonly CodeReader[];
}

/**
 * The evidence a rule needs: what it declares, and for every rule that does
 * not say it reads the repository alone, code that was read. A rule that
 * reads code finds nothing in a project whose code is in a language
 * the product does not parse, which is not a clean result.
 */
export function needsOf(rule: RuleEvidence): EvidenceNeedId[] {
  return [...(rule.reads === 'repository' ? [] : ['code' as const]), ...(rule.needs ?? [])];
}

/** The project's source code, by whether the rules that read code could read it. */
export interface CodeRead {
  /** Source files in a programming language (not tests, scripts, generated or vendored files; where a project has no source, see CODE_ROLES). */
  files: number;
  /** Those whose code was read. */
  read: number;
  /** The lines of those that were read: the size findings in code are judged against. */
  lines: number;
  /** Those that were not, by language: one does not parse, or a file it could not (too large, a syntax error). */
  unread: Record<string, number>;
  /**
   * The text files of a kind the product does not know, by extension, where
   * the project has no file it knows to be code: they may be all its code,
   * in a language younger than any table. Absent where there is code: what a
   * file of notes or data beside it is called says nothing.
   */
  unknown?: Record<string, number>;
}

/**
 * What a project's code is, in the order it is looked for: its source, and
 * where it has none, its scripts (a console program of OCaml or Dart keeps
 * all of it in `bin/`), then its examples, then its tests. A repository of
 * nothing but examples has them as its code, and not to have read them is
 * not to have read it.
 */
const CODE_ROLES: readonly FileRole[] = ['source', 'script', 'example', 'test'];

/** Where a file of a kind nobody lists can be a project's code: anywhere but in what it copies, builds or documents. */
const UNKNOWN_IN: ReadonlySet<FileRole> = new Set(['asset', 'example', 'test']);

/** The files that are the project's code: those of the first of the roles above that has any. */
function codeOf(files: readonly FileFact[]): FileFact[] {
  const code = files.filter((file) => isProgrammingLanguage(file.language));
  const role = CODE_ROLES.find((wanted) => code.some((file) => file.role === wanted));
  return code.filter((file) => file.role === role);
}

export function codeRead(facts: Pick<ProjectFacts, 'files'>): CodeRead {
  const its = codeOf(facts.files);
  const code: CodeRead = { files: its.length, read: 0, lines: 0, unread: {} };
  for (const file of its) {
    if (file.parsed) {
      code.read++;
      // Of a component, the lines that are code: its markup and styles are not read
      code.lines += file.codeLines ? file.codeLines.reduce((n, run) => n + run.last - run.first + 1, 0) : file.lines;
    } else {
      code.unread[file.language] = (code.unread[file.language] ?? 0) + 1;
    }
  }
  if (code.files > 0) return code;
  const unknown: Record<string, number> = {};
  for (const file of facts.files) {
    const extension = UNKNOWN_IN.has(file.role) && file.lines > 0 ? extensionOf(file.path) : '';
    if (isUnknownKind(extension)) unknown[extension] = (unknown[extension] ?? 0) + 1;
  }
  return Object.keys(unknown).length > 0 ? { ...code, unknown } : code;
}

/** The extension of a file, lower case, with the dot; nothing for one without. */
const extensionOf = (path: string): string => /[^/](\.[^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';

/** "3 files are of kinds it does not know (.rt 2, .antt 1)": where a project has no code the product knows, what it has instead; nothing otherwise. */
export function unknownKinds(code: Pick<CodeRead, 'unknown'> | undefined): string | undefined {
  const counts = Object.entries(code?.unknown ?? {});
  if (counts.length === 0) return undefined;
  const files = counts.reduce((n, [, count]) => n + count, 0);
  return `${plural(files, 'file')} ${files === 1 ? 'is' : 'are'} of ${counts.length === 1 ? 'a kind' : 'kinds'} it does not know (${unreadByLanguage(code!.unknown!)})`;
}

const importing = (ecosystem: Ecosystem): ReadonlySet<string> => new Set(Object.keys(PROGRAMMING_LANGUAGES).filter((language) => ecosystemOf(language) === ecosystem));

/**
 * The languages whose code can import a package of each ecosystem, and with
 * it a module of the project written in a language of that ecosystem. Where
 * a file in one of them was not read, what no read file imports may be
 * imported there: a rule cannot say of it that nothing does.
 */
export const IMPORTING_LANGUAGES: Record<Ecosystem, ReadonlySet<string>> = { npm: importing('npm'), pypi: importing('pypi'), go: importing('go') };

/** The languages each reader reads, and what they are called together. */
const READ_BY: Readonly<Record<CodeReader, { names: readonly string[]; languages: ReadonlySet<string> }>> = {
  js: { names: ['TypeScript', 'JavaScript'], languages: IMPORTING_LANGUAGES.npm },
  python: { names: ['Python'], languages: IMPORTING_LANGUAGES.pypi },
  go: { names: ['Go'], languages: IMPORTING_LANGUAGES.go },
};

/** The languages whose code a rule reads, by name; undefined for one that reads the repository, whatever its code is written in. */
export const languagesRead = (rule: Pick<Rule, 'languages'>): string[] | undefined => rule.languages?.flatMap((reader) => READ_BY[reader].names);

/** The ecosystem whose importers a need names, when it is one of those needs. */
const IMPORTERS_NEEDED: Partial<Record<EvidenceNeedId, Ecosystem>> = {
  'code.importers.npm': 'npm',
  'code.importers.pypi': 'pypi',
  'code.importers.go': 'go',
} satisfies Record<`code.importers.${Ecosystem}`, Ecosystem>;

type CodeFact = NonNullable<ProjectFacts[CodeFactKey]>[number];
/** The file a fact of code was read in. */
const readIn = (fact: CodeFact): string => ('file' in fact ? fact.file : 'loc' in fact ? fact.loc.file : fact.write.file);

/**
 * The facts as each rule is given them: of code, those in the languages it
 * says it reads and no others, so that what a rule was not written for, and
 * not measured on, it does not report. Rules that read the same languages
 * share one view; in a project written in them alone it is the facts as
 * they are.
 */
class FactViews {
  private readonly views = new Map<string, { facts: ProjectFacts; index: FactIndex }>();
  /** The languages of the code that was read. */
  private readonly read: ReadonlySet<string>;

  constructor(private readonly facts: ProjectFacts) {
    this.read = new Set(facts.files.filter((f) => f.parsed).map((f) => f.language));
  }

  of(rule: Pick<Rule, 'languages'>): { facts: ProjectFacts; index: FactIndex } {
    const its = new Set((rule.languages ?? []).flatMap((reader) => [...READ_BY[reader].languages]));
    const left = rule.languages === undefined ? [] : [...this.read].filter((language) => !its.has(language)).sort();
    const key = left.join();
    let view = this.views.get(key);
    if (!view) {
      const facts = left.length === 0 ? this.facts : this.without(new Set(left));
      this.views.set(key, view = { facts, index: new FactIndex(facts) });
    }
    return view;
  }

  private without(languages: ReadonlySet<string>): ProjectFacts {
    const others = new Set(this.facts.files.filter((f) => languages.has(f.language)).map((f) => f.path));
    const kept = Object.fromEntries(CODE_FACTS.map((key) => [key, (this.facts[key] as CodeFact[] | undefined)?.filter((fact) => !others.has(readIn(fact)))]));
    return { ...this.facts, ...kept };
  }
}

const viewsMade = new WeakMap<ProjectFacts, FactViews>();
/** The views of a project's facts, made once for all that ask: what an index works out (the call graph) is worked out once. */
export function viewsOf(facts: ProjectFacts): FactViews {
  let views = viewsMade.get(facts);
  if (!views) viewsMade.set(facts, views = new FactViews(facts));
  return views;
}

/** The project's own files (not copied in, not written by a tool) in these languages whose code was not read. */
export function unreadFiles(facts: Pick<ProjectFacts, 'files'>, languages: ReadonlySet<string>, dir?: string): FileFact[] {
  return facts.files.filter((f) => !f.parsed && languages.has(f.language) && f.role !== 'vendored' && f.role !== 'generated'
    && (dir === undefined || dir === '' || f.path.startsWith(`${dir}/`)));
}

/** "Go 37, Java 1" of a list of files. */
export function byLanguage(files: readonly FileFact[]): string {
  const counts: Record<string, number> = {};
  for (const f of files) counts[f.language] = (counts[f.language] ?? 0) + 1;
  return unreadByLanguage(counts);
}

/** "Go 37, Java 1": the files that were not read, by language, most first. */
export function unreadByLanguage(unread: Readonly<Record<string, number>>): string {
  return Object.entries(unread).sort((a, b) => b[1] - a[1] || inTextOrder(a[0], b[0])).map(([language, n]) => `${languageName(language)} ${n}`).join(', ');
}

/** Evidence gathered only when an analysis asks for it (it leaves the machine, or costs). A rule that needs it is no part of an analysis that did not ask. */
const OPT_IN_EVIDENCE: ReadonlySet<EvidenceNeedId> = new Set(['vulnerabilities.lookup']);

/** Whether a rule runs only in an analysis that asked for the evidence it reads. */
export const isOptIn = (rule: RuleEvidence): boolean => needsOf(rule).some((need) => OPT_IN_EVIDENCE.has(need));

/**
 * What a rule reads that this analysis did not ask for, and why in words, or
 * undefined for a rule that is part of the analysis. A rule it names is not
 * counted among the analysis's rules, its silence is not a gap in it, and it
 * is named beside the count: left out is said, never passed over.
 */
export function notAskedFor(rule: RuleEvidence, facts: ProjectFacts): { needId: EvidenceNeedId; reason: string } | undefined {
  for (const need of needsOf(rule)) {
    const evidence = evidenceFor(need, facts, rule);
    if (evidence.state === 'not_applicable') return { needId: need, reason: evidence.reason ?? 'the evidence it reads was not asked for' };
  }
  return undefined;
}

/** Files a rule ran over but could not judge, and why: its silence there was not a check. */
export interface NotAssessed {
  files: string[];
  reason: string;
}

interface RuleDefinition {
  id: string;
  /**
   * Rules this one took the place of, by the ids they had. What an earlier analysis, a gate or a suppression
   * still names by such an id is met with what looks for it now, never with silence.
   */
  replaces?: string[];
  /** Evidence that must be available before this rule can make a meaningful assessment, beyond what `reads` says. */
  needs?: EvidenceNeedId[];
  /**
   * The files this analysis gave the rule no way to judge (a module in a package where nothing is known to
   * start cannot be said to be unused). A finding that leaves such a file was not fixed: it left what the
   * rule could see. Left out, or nothing returned: every file the rule reads was judged.
   */
  notAssessed?: (facts: ProjectFacts, ix: FactIndex) => NotAssessed | undefined;
  title: string;
  /**
   * What the rest of the world calls it, the most common name first: what a person searches for, and the entries
   * of the catalogs other tools report by (`CWE-89`, `knownName` in core). A CWE entry stands here only when
   * MITRE lets a finding be mapped to it; a wide one it advises against says nothing.
   */
  knownAs: readonly [string, ...string[]];
  category: OpportunityCategory;
  severity: Severity;
  /**
   * Probability that a hit is a true positive. In a rule's definition, its author's estimate from the detection
   * method; as shipped (`allRules`), that estimate brought to what reviewers judged of the rule's findings.
   */
  precision: number;
  /** The author's estimate, kept beside the precision once that has been brought to what was judged. */
  stated?: number;
  /** What reviewers judged of the findings the rule reports on the audited repositories; absent when none was judged. */
  judged?: Judged;
  /** How the precision was established / what the detection relies on. */
  basis: string;
  /** Why it matters. */
  rationale: string;
  /** What to do about it. */
  fix: string;
  /**
   * What stays to be done once an analysis finds the rule's advice taken, and no analysis can see, as a sentence
   * that tells a person to do it: the code no longer holds a password that still works, a table's rows are as an
   * old migration left them. Said wherever a fix is explained or called verified. Left out where nothing does.
   */
  checkYourself?: string;
  /** Rough fix effort per occurrence, in hours, and a fixed overhead. */
  effort: { baseHours: number; perOccurrenceHours: number };
  /** Data that would allow the impact to be quantified. */
  quantifiableWith?: string[];
}

/**
 * A rule reads code unless it says it reads the repository: then it is given
 * no fact extracted from code (the compiler refuses one that asks), and it
 * runs whatever language the project is written in. Every other rule needs
 * code that was read, says it did not run where none was, and names the
 * languages it reads: in a project with no code in any of them it is no part
 * of the analysis, and is never counted as a rule that ran and found nothing.
 */
export type Rule = RuleDefinition & (
  | { reads?: 'code'; languages: readonly CodeReader[]; check(facts: ProjectFacts, index: FactIndex): RuleHit[] }
  | { reads: 'repository'; languages?: never; check: (facts: RepositoryFacts, index: FactIndex) => RuleHit[] }
);

/** How much of its pace something keeps while it still goes on: less than half of it, and it has slowed. */
const STILL = 0.5;
/** How a rule that asks whether something goes on says so in its basis (`FactIndex.goingOn`). */
export const STILL_SAID = `in the last ${plural(HISTORY_DEFAULTS.recentDays, 'day')} of it at half the pace of the whole window or more`;

/** Precomputed lookups shared by all rules. */
export class FactIndex {
  readonly files: Map<string, FileFact>;
  /** The manifests of each directory: one of each ecosystem that has one there (a pyproject.toml beside a package.json). */
  private readonly manifestsAt = new Map<string, PackageFact[]>();

  constructor(readonly facts: ProjectFacts) {
    this.files = new Map(facts.files.map((f) => [f.path, f]));
    for (const p of facts.packages) if (p.ecosystem !== 'go') addUnder(this.manifestsAt, p.dir, p);
  }

  role(file: string): FileRole | undefined {
    return this.files.get(file)?.role;
  }

  /** Product code: not tests, fixtures, scripts, generated or vendored files. */
  isProduct(file: string): boolean {
    return this.role(file) === 'source';
  }

  /** Whether the file's code was read: what is known of it beyond its size and history (its imports, what reaches it). */
  isRead(file: string): boolean {
    return this.files.get(file)?.parsed === true;
  }

  /** The package a file is of: the nearest manifest that governs it. */
  packageOf(file: string): PackageFact | undefined {
    return this.manifestChain(file)[0];
  }

  /**
   * The manifests that govern a file, from the nearest up to the repository
   * root. A manifest governs the code of its own ecosystem: where a
   * pyproject.toml stands beside a package.json, or a Python service holds a
   * few scripts of JavaScript, an import is held to what its own language
   * installs from, never to the other's list. A file of a language whose
   * packages are not read is governed by whatever manifest is nearest.
   */
  manifestChain(file: string): PackageFact[] {
    const fact = this.files.get(file);
    const ecosystem = fact ? ecosystemOf(fact.language) : undefined;
    const out: PackageFact[] = [];
    for (let dir = fact?.packageDir; dir !== undefined; dir = dir === '' ? undefined : dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '') {
      for (const p of this.manifestsAt.get(dir) ?? []) if (ecosystem === undefined || p.ecosystem === ecosystem) out.push(p);
    }
    return out;
  }

  /**
   * Whether the code at a place runs in a browser. The place says so itself
   * where it can: a component's script elements are the browser's and an
   * Astro component's frontmatter is the server's; a module that starts
   * with `'use client'` is, one that starts with `'use server'` is not; a
   * file named `.client.` or `.server.` (or under such a directory) is what
   * its name says, as the frameworks that split a module by side name it.
   * A module that says nothing is the browser's when only browser code
   * loads it. Failing all of that, its package says: one that depends on a
   * UI framework and neither answers requests nor holds a database client.
   * Code of a package that does both (a Next.js, Nuxt or SvelteKit
   * application) is taken as the server's unless something above says
   * otherwise.
   */
  isClientCode(at: { file: string; line: number }): boolean {
    if (this.files.get(at.file)?.language === 'python') return false; // no browser runs it
    const said = this.sideSaid(at.file, at.line);
    if (said) return said === 'client';
    if (this.browserOnly().has(at.file)) return true;
    const p = this.packageOf(at.file);
    return p ? this.isBrowserPackage(p) : /\.(tsx|jsx)$/.test(at.file);
  }

  private readonly browserPackages = new Map<PackageFact, boolean>();

  /** Whether a package is only a browser's: it depends on a UI framework, answers no requests and holds no database client. Asked once of each package. */
  private isBrowserPackage(p: PackageFact): boolean {
    let is = this.browserPackages.get(p);
    if (is === undefined) {
      const deps = Object.keys({ ...p.dependencies, ...p.devDependencies });
      is = deps.some((d) => UI_FRAMEWORKS.has(d)) && !this.answersRequests(p, deps) && !deps.some((d) => DATABASE_CLIENTS.has(d));
      this.browserPackages.set(p, is);
    }
    return is;
  }

  /**
   * Whether a browser makes an outbound call: its place is browser code, or
   * it is a `fetch` of a path with no host (`/api/session`). A server's
   * fetch refuses such an address; a browser resolves it against the page,
   * and so does the fetch a framework hands a page's loader, to the
   * application's own address in both cases. Other clients are left to
   * their place: one made with a base address sends a path anywhere.
   */
  isBrowserCall(call: Pick<OutboundCallFact, 'api' | 'target' | 'loc'>): boolean {
    return this.isClientCode(call.loc) || (call.api === 'fetch' && call.target !== undefined && /^\/(?!\/)/.test(call.target));
  }

  /**
   * Whether a call may wait without end: it sets no timeout, and neither
   * does the project's own function it goes through, when it goes through
   * one (`import fetch from './fetch'`).
   */
  waitsWithoutEnd(call: OutboundCallFact): boolean {
    if (call.timeout !== 'absent') return false;
    if (!call.own) return true;
    const made = this.callGraph.resolve(call.loc.file, call.runsIn ?? '', 'fetch').flatMap((node) => this.outboundIn.get(node) ?? []);
    return made.length === 0 || made.some((o) => o.timeout !== 'present');
  }

  private outbound?: Map<string, OutboundCallFact[]>;

  /** The outbound calls each function makes, by the name the call graph knows it by. */
  private get outboundIn(): ReadonlyMap<string, OutboundCallFact[]> {
    if (this.outbound) return this.outbound;
    const by = this.outbound = new Map<string, OutboundCallFact[]>();
    for (const o of this.facts.outbound) if (o.runsIn !== undefined && !o.own) addUnder(by, `${o.loc.file}#${o.runsIn}`, o);
    return by;
  }

  /** The side a place says it runs on by itself: its component's layout, its module's directive, its file's name. */
  private sideSaid(file: string, line: number): 'client' | 'server' | undefined {
    const fact = this.files.get(file);
    if (fact?.codeLines) return fact.codeLines.some((run) => run.side === 'client' && line >= run.first && line <= run.last) ? 'client' : 'server';
    return fact?.boundary ?? this.sideInName(file);
  }

  /** The side a file's name gives it. A server's own client of another service is named so too (`billing.client.ts`): `client` counts where a UI is built. */
  private sideInName(file: string): 'client' | 'server' | undefined {
    const match = SIDE_IN_NAME.exec(file);
    const named = match?.[1] ?? match?.[2];
    if (named !== 'client') return named === 'server' ? 'server' : undefined;
    const p = this.packageOf(file);
    return p && [...Object.keys(p.dependencies), ...Object.keys(p.devDependencies)].some((d) => UI_FRAMEWORKS.has(d)) ? 'client' : undefined;
  }

  private browser?: Set<string>;

  /**
   * The modules only a browser loads: those that say nothing of their side,
   * that browser code imports (directly or through others like them), and
   * that nothing else reaches. What else there is: a place that says it is
   * the server's, and a module nothing imports (a route, an entry point, a
   * configuration), with all they import in turn. A module both sides load
   * is not the browser's alone. Imports for types load nothing, and what
   * only tests, fixtures and examples import says nothing of a side.
   */
  private browserOnly(): Set<string> {
    if (this.browser) return this.browser;
    const beside = (file: string): boolean => { const role = this.role(file); return role === 'test' || role === 'fixture' || role === 'example'; };
    const says = (file: string): boolean => { const fact = this.files.get(file); return fact?.codeLines !== undefined || fact?.boundary !== undefined || this.sideInName(file) !== undefined; };
    const fromBrowser: string[] = [];
    const fromElsewhere: string[] = [];
    /** What each module that says nothing imports: followed from whichever side reaches the module. */
    const onward = new Map<string, string[]>();
    const imported = new Set<string>();
    for (const imp of this.facts.imports) {
      if (!imp.resolved || imp.typeOnly || beside(imp.file)) continue;
      imported.add(imp.resolved);
      if (!says(imp.file)) addUnder(onward, imp.file, imp.resolved);
      else (this.sideSaid(imp.file, imp.loc.line) === 'client' ? fromBrowser : fromElsewhere).push(imp.resolved);
    }
    // A module nothing imports is where the other side starts: a route, an entry point, a configuration
    for (const file of onward.keys()) if (!imported.has(file)) fromElsewhere.push(file);
    /** Every module that says nothing of its side and is reached from the given ones. */
    const reach = (starts: readonly string[]): Set<string> => {
      const reached = new Set<string>();
      const pending = [...starts];
      for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
        if (reached.has(file) || says(file)) continue;
        reached.add(file);
        for (const next of onward.get(file) ?? []) pending.push(next);
      }
      return reached;
    };
    const elsewhere = reach(fromElsewhere);
    this.browser = new Set([...reach(fromBrowser)].filter((file) => !elsewhere.has(file)));
    return this.browser;
  }

  private endpointDirs?: Set<string>;

  /** The directories of the packages in which a route is read; what no manifest describes is one package, at the root. */
  private get dirsWithRoutes(): ReadonlySet<string> {
    return this.endpointDirs ??= new Set(this.facts.endpoints.map((e) => this.files.get(e.loc.file)?.packageDir ?? ''));
  }

  /** Whether a route is read in the file's package. */
  hasRoutes(file: string): boolean {
    return this.dirsWithRoutes.has(this.files.get(file)?.packageDir ?? '');
  }

  /** Whether a package answers requests: a route is read in it, or one of the given dependencies is a server framework. */
  private answersRequests(p: PackageFact, deps: readonly string[]): boolean {
    return this.dirsWithRoutes.has(p.dir) || deps.some((d) => SERVER_FRAMEWORKS.has(d.toLowerCase()) || d.startsWith('@remix-run/'));
  }

  /**
   * What goes on: of the given commits of the history (by their place in it),
   * those of the last HISTORY_DEFAULTS.recentDays before HEAD, where they come
   * at half the pace of the whole window or more; none where they have slowed
   * to less. Ten fixes in a year and one in its last 90 days is a file that
   * was fixed often, not one that keeps needing fixes. A pace and not a
   * count, so it says the same of a busy project and of a slow one. One
   * definition of "still" for every rule that reads history.
   */
  goingOn(commits: readonly number[]): number[] {
    const history = this.facts.history;
    if (!history) return [];
    const { since, first, until, truncated } = history.window;
    const recentMs = HISTORY_DEFAULTS.recentDays * 86_400_000;
    const to = Date.parse(until);
    const recent = commits.filter((i) => { const commit = history.commits[i]; return commit !== undefined && Date.parse(commit.at) >= to - recentMs; });
    // What the whole window's pace makes of the last days of it; a window no longer than they are is all recent
    const atThatPace = commits.length * Math.min(1, recentMs / (to - Date.parse(truncated ? first : since)));
    return recent.length >= atThatPace * STILL ? recent : [];
  }

  private hot?: number | null;

  /**
   * How many commits put a source file among the most changed tenth in the
   * history window (at least HISTORY_DEFAULTS.minRevisions); undefined
   * without history. One definition of "changes often" for every rule that
   * reads history.
   */
  get hotThreshold(): number | undefined {
    if (this.hot === undefined) {
      const history = this.facts.history;
      const commits = history ? Object.entries(history.files).filter(([path]) => this.isProduct(path)).map(([, f]) => f.commits) : [];
      this.hot = history ? Math.max(HISTORY_DEFAULTS.minRevisions, quantile(commits, 0.9) + 1) : null;
    }
    return this.hot ?? undefined;
  }

  private tested?: Set<string>;

  /** Whether the repository has tests that import its code at all. */
  get hasTests(): boolean {
    return this.testReach().size > 0;
  }

  /**
   * Whether a test file imports this file, directly or through other files
   * (runtime imports only). Structure, not coverage: it says a test could
   * exercise the file, and that none can when it is false.
   */
  reachedByTests(file: string): boolean {
    return this.testReach().has(file);
  }

  private testReach(): Set<string> {
    if (this.tested) return this.tested;
    const edges = new Map<string, string[]>();
    for (const imp of this.facts.imports) {
      if (imp.resolved && !imp.typeOnly) addUnder(edges, imp.file, imp.resolved);
    }
    const reached = new Set<string>();
    const pending = this.facts.files.filter((f) => f.role === 'test').map((f) => f.path);
    const seen = new Set(pending);
    for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
      for (const next of edges.get(file) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        if (this.role(next) !== 'test') reached.add(next);
        pending.push(next);
      }
    }
    this.tested = reached;
    return reached;
  }

  private exports?: ExportUse;

  /** Who uses what each module exports, followed through re-exports and workspace packages (one reading for every rule). */
  get exportUse(): ExportUse {
    this.exports ??= new ExportUse(this.facts, (file) => this.role(file) === 'test');
    return this.exports;
  }

  private graph?: CallGraph;

  /** The project's call graph: the calls each file writes, resolved to the functions they reach. */
  get callGraph(): CallGraph {
    this.graph ??= new CallGraph(this.facts, this.exportUse, (file) => this.isProduct(file));
    return this.graph;
  }

  private served?: Set<string>;

  /**
   * Whether the server loads a module: one that answers requests does, or is
   * reached from one through imports. A command, a benchmark or a release
   * script kept in the same package runs in a process of its own. Where no
   * route of the package was read, nobody can tell, and it is taken to.
   */
  loadedToServe(file: string): boolean {
    if (!this.hasRoutes(file)) return true;
    if (!this.served) {
      const onward = new Map<string, string[]>();
      for (const imp of this.facts.imports) if (imp.resolved && !imp.typeOnly && this.isProduct(imp.file)) addUnder(onward, imp.file, imp.resolved);
      // A test makes a server of its own to ask, and loads what it likes
      this.served = new Set([...this.facts.endpoints, ...this.facts.requestHooks].map((e) => e.loc.file).filter((file) => this.isProduct(file)));
      for (const at of this.served) for (const next of onward.get(at) ?? []) this.served.add(next);
    }
    return this.served.has(file);
  }

  private request?: RequestData;

  /** Where request data ends up, followed from the function that reads it through the calls that hand it on. */
  get requestData(): RequestData {
    this.request ??= new RequestData(this.facts, this);
    return this.request;
  }

  private symbols?: Map<string, ProjectFacts['symbols'][number]>;

  /** A function, a method or a class by its qualified name (`path#Class.method`), as the call graph names what a call reaches. */
  symbol(qualifiedName: string): ProjectFacts['symbols'][number] | undefined {
    this.symbols ??= new Map(this.facts.symbols.map((s) => [s.qualifiedName, s]));
    return this.symbols.get(qualifiedName);
  }

  /**
   * The file's package handles concurrent requests: it registers HTTP
   * endpoints, or depends on a server framework. Blocking calls only cost
   * throughput there (a CLI or build script has no concurrent callers).
   */
  servesRequests(file: string): boolean {
    const p = this.packageOf(file);
    if (!p) return true; // no manifest: cannot tell, assume it may serve requests
    return this.answersRequests(p, Object.keys(p.dependencies));
  }
}

/** A file's side in its name, as Remix, React Router, SvelteKit and Nuxt write it: `x.client.ts`, `x.server.ts`, a `.client/` or `.server/` directory. */
const SIDE_IN_NAME = /(?:^|\/)(?:[^/]+\.(client|server)\.[^/.]+|\.(client|server)\/.*)$/;

/** Packages a browser's interface is built with. */
const UI_FRAMEWORKS: ReadonlySet<string> = new Set(['react', 'react-dom', 'vue', 'svelte', '@angular/core', 'solid-js', 'preact']);

/** Database clients no browser runs: a package that holds one is a server's. */
const DATABASE_CLIENTS: ReadonlySet<string> = new Set(['pg', 'postgres', '@prisma/client']);

export const SERVER_FRAMEWORKS = new Set([
  // JavaScript / TypeScript
  'fastify', 'express', 'hono', 'koa', '@hapi/hapi', '@nestjs/core', 'next', 'restify', 'polka', 'h3', 'nitropack',
  '@sveltejs/kit', 'nuxt', '@solidjs/start', '@react-router/node', '@react-router/serve', '@apollo/server', 'graphql-yoga', 'ws', 'socket.io', '@trpc/server', 'elysia',
  // Python
  'fastapi', 'flask', 'django', 'starlette', 'aiohttp', 'sanic', 'tornado', 'quart', 'litestar', 'uvicorn', 'gunicorn',
]);

/** The value at a quantile of a list of numbers (nearest rank). */
export function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]!;
}

/** Group locations by file into one hit per file. */
export function perFile<T extends { loc: FactLocation; way?: WayStep[]; severity?: Severity }>(
  items: T[],
  message: (file: string, items: T[]) => string,
  extra?: (file: string, items: T[]) => Partial<RuleHit>,
): RuleHit[] {
  const byFile = new Map<string, T[]>();
  for (const it of items) addUnder(byFile, it.loc.file, it);
  return [...byFile.entries()].map(([file, list]) => ({
    key: file,
    message: message(file, list),
    locations: list.map((x) => (x.way || x.severity ? { ...x.loc, ...(x.way ? { way: x.way } : {}), ...(x.severity ? { severity: x.severity } : {}) } : x.loc)),
    ...(extra?.(file, list) ?? {}),
  }));
}

export const fileLoc = (file: string, line = 1): FactLocation => ({ file, line, column: 1 });

/**
 * Whether a route answers a method: registered for it, or for every method
 * (`ALL`: a Django view no decorator restricts, a Next.js pages handler, a
 * route registered without one).
 */
export const answers = (route: Pick<EndpointFact, 'method'>, method: string): boolean => route.method === method || route.method === 'ALL';

/**
 * A finding about a file as a whole: its first line to its last, so that
 * whoever reads the code there (a person, or the model that explains the
 * finding) is shown the file and not its first lines only.
 */
export const wholeFile = (file: string, lines: number | undefined): FactLocation =>
  lines && lines > 1 ? { file, line: 1, column: 1, endLine: lines } : fileLoc(file);

/** Where a manifest declares a dependency (its first line when the declaration could not be found). */
export const dependencyLoc = (p: { manifest: string; dependencyLines?: Record<string, number> }, dependency: string): FactLocation =>
  fileLoc(p.manifest, p.dependencyLines?.[dependency] ?? 1);

const MAX_EVIDENCE = 25;

/** Where a rule's precision comes from: what reviewers judged of its findings, or its author's estimate alone. */
export function precisionBasis(rule: Pick<Rule, 'judged'>): string {
  const j = rule.judged;
  if (!j) return 'precision is the rule author\'s estimate: no finding of this rule has been judged by a reviewer';
  const total = j.true_positive + j.false_positive + j.debatable;
  return `precision is the author's estimate brought to what reviewers judged of ${plural(total, 'finding')} of this rule on audited repositories (${j.true_positive} true, ${j.false_positive} false, ${j.debatable} debatable)`;
}

export function hitToFinding(analyzerId: string, rule: Rule, hit: RuleHit, collectedAt: string): Finding {
  const confidence = Math.max(0, Math.min(1, hit.confidence ?? rule.precision));
  // As severe as the hit says, or else as the most severe of its places: one that does not say is as severe as the
  // hit, or as the rule. Where they are not all as severe as the finding, each says its own.
  const unsaid = hit.severity ?? rule.severity;
  const ofPlaces = hit.locations.map((l) => l.severity ?? unsaid);
  const severity = hit.severity ?? SeveritySchema.options.find((s) => ofPlaces.includes(s)) ?? rule.severity;
  const apart = ofPlaces.some((s) => s !== severity);
  const evidence: Evidence[] = hit.locations.slice(0, MAX_EVIDENCE).map((l) => ({
    id: stableId('evidence', rule.id, hit.key, l.file, l.line, l.column),
    type: 'code',
    source: `rule:${rule.id}`,
    description: `${l.file}:${l.line}`,
    data: { file: l.file, line: l.line, column: l.column, ...(l.endLine ? { end_line: l.endLine } : {}) },
    entity_ids: [stableId('file', l.file)],
    collected_at: collectedAt,
    confidence,
  }));
  // What a hit made from the history counted: its commits, one piece of evidence per file
  for (const h of hit.history ?? []) {
    evidence.push({
      id: stableId('evidence', rule.id, hit.key, 'history', h.file),
      type: 'historical',
      source: `rule:${rule.id}`,
      description: h.description,
      data: { file: h.file, commits: h.commits, total: h.total },
      entity_ids: [stableId('file', h.file)],
      collected_at: collectedAt,
      confidence,
    });
  }
  return {
    id: stableId('finding', rule.id, hit.key),
    analyzer_id: analyzerId,
    title: rule.title,
    description: `${hit.message}\n\nWhy it matters: ${rule.rationale}`,
    severity,
    category: rule.category,
    evidence,
    locations: hit.locations.map((l, i) => ({
      file: l.file,
      start_line: l.line,
      start_column: l.column,
      ...(l.endLine ? { end_line: l.endLine } : {}),
      ...(l.way ? { way: l.way } : {}),
      ...(l.beside ? { beside: l.beside } : {}),
      ...(apart ? { severity: ofPlaces[i]! } : {}),
    })),
    suggested_fix: hit.fix ?? rule.fix,
    confidence,
    tags: [rule.id, analyzerId, rule.category],
    metadata: {
      rule_id: rule.id,
      rule_key: hit.key,
      occurrences: hit.locations.length,
      problems: hit.problems ?? hit.locations.length,
      confidence_basis: `${rule.basis}; ${precisionBasis(rule)}`,
      rule_basis: rule.basis,
      known_as: rule.knownAs.map(knownName),
      effort: rule.effort,
      ...(rule.checkYourself ? { check_yourself: rule.checkYourself } : {}),
      ...(rule.quantifiableWith ? { quantifiable_with: rule.quantifiableWith } : {}),
      ...(hit.data ? { data: hit.data } : {}),
      ...(hit.verification ? { verification: hit.verification } : {}),
      ...(hit.steps && hit.steps.length > 0 ? { steps: hit.steps } : {}),
    },
    created_at: collectedAt,
  };
}

/**
 * An analyzer that evaluates a set of rules over the project's facts.
 * It requires `ctx.facts`; without facts it fails loudly instead of
 * returning an empty (and misleading) result.
 */
/** What is said when no git history was read at all: the same words for every rule that reads it, so they are said once. */
const NO_HISTORY = 'no git history was read';

/** What is said when the history read is shorter than its window: its counts are lower bounds. */
const HISTORY_SHORT = 'the git history read is shorter than its window (a shallow clone, or more commits than one analysis reads)';

/**
 * Evidence a rule ran on that can show what is there but not what is not: a
 * git history shorter than its window holds fewer commits than the window
 * had (its counts are lower bounds), so what a rule reading it finds is
 * there, and its silence is not a clean result. Undefined when the rule's
 * evidence is whole. A rule that needs the complete window does not run on
 * such a history at all (`git.history.complete-window`).
 */
export function partialEvidence(rule: RuleEvidence, facts: ProjectFacts): { needId: EvidenceNeedId; reason: string } | undefined {
  const needs = needsOf(rule);
  const history = needs.find((need) => need === 'git.history' || need === 'git.history.versions');
  if (history && facts.history?.window.truncated) return { needId: history, reason: HISTORY_SHORT };
  // Some routes were read, and some are registered with a framework whose routes are not: what the rule found is there, the rest it did not see
  const unread = frameworksWithUnreadRoutes(facts.frameworks);
  if (needs.includes('code.routes') && unread.length > 0 && facts.endpoints.length > 0) {
    return { needId: 'code.routes', reason: `the routes registered with ${namedFrameworks(unread)} were not read` };
  }
  return undefined;
}

/**
 * Whether the facts hold what a rule needs, and when they do not, why, in
 * words a sentence can carry ("…: rule, rule"): short, the same for every
 * rule that lacks the same thing.
 */
/** Whether a project whose code was read has any the rule reads: read, there and not read, or not there at all, and then there is nothing for it to say. */
function codeInItsLanguages(facts: ProjectFacts, readers: readonly CodeReader[] | undefined): EvidenceRequirementResult {
  const read = (readers ?? []).map((reader) => READ_BY[reader]);
  const isIts = (file: FileFact): boolean => read.some((r) => r.languages.has(file.language));
  if (read.length === 0 || facts.files.some((file) => file.parsed && isIts(file))) return { id: 'code', state: 'available' };
  const names = listed(read.flatMap((r) => r.names));
  const unread = codeOf(facts.files).filter(isIts).length;
  return unread > 0
    ? { id: 'code', state: 'unavailable', reason: `${plural(unread, 'source file')} in ${names} ${unread === 1 ? 'was' : 'were'} not read` }
    : { id: 'code', state: 'not_applicable', reason: `for ${names} code, which this project does not have` };
}

/** What the git history that was read lacks of what a rule needs of it, in words; undefined where it has it. */
function lackingOfHistory(need: EvidenceNeedId, history: HistoryFact | undefined): string | undefined {
  if (!history) return NO_HISTORY;
  if (need === 'git.history.complete-window' && history.window.truncated) return HISTORY_SHORT;
  if (need === 'git.history.versions' && !history.missedRepairs) return 'the clone does not hold the older versions of its files (it was made with --filter=blob:none)';
  return undefined;
}

function evidenceFor(need: EvidenceNeedId, facts: ProjectFacts, rule: RuleEvidence): EvidenceRequirementResult {
  if (need === 'code') {
    if (facts.files.some((file) => file.parsed)) return codeInItsLanguages(facts, rule.languages);
    const code = codeRead(facts);
    return {
      id: need, state: 'unavailable',
      reason: code.files > 0
        ? `none of the ${plural(code.files, 'source file')} was read (${unreadByLanguage(code.unread)}; ${PRODUCT.name} reads ${parsedLanguageNames()})`
        : `no code in a language ${PRODUCT.name} reads was found (it reads ${parsedLanguageNames()}${unknownKinds(code) ? `; ${unknownKinds(code)}` : ''})`,
    };
  }
  if (need === 'vulnerabilities.lookup') {
    // Asked for, never assumed: it sends what a project installs to a third party. Not asked for, the rule is no part of the analysis.
    if (!facts.vulnerabilities) return { id: need, state: 'not_applicable', reason: 'the lookup of known vulnerabilities was not asked for' };
    return facts.vulnerabilities.failed
      ? { id: need, state: 'failed', reason: `the lookup of known vulnerabilities did not complete (${facts.vulnerabilities.failed})` }
      : { id: need, state: 'available' };
  }
  if (need === 'code.routes') {
    // A project with no route that was read and a framework whose routes are not read: the rule would find nothing, and nothing is not what is there
    const unread = frameworksWithUnreadRoutes(facts.frameworks);
    return unread.length === 0 || facts.endpoints.length > 0
      ? { id: need, state: 'available' }
      : { id: need, state: 'unavailable', reason: `the project answers requests with ${namedFrameworks(unread)}, whose routes ${PRODUCT.name} does not read (it reads those of ${frameworksWithRoutesRead()})` };
  }
  const importersOf = IMPORTERS_NEEDED[need];
  if (importersOf !== undefined) {
    // A rule that says nothing imports or uses something has read every file that could: one in a language that can import it
    const unread = unreadFiles(facts, IMPORTING_LANGUAGES[importersOf]);
    return unread.length === 0
      ? { id: need, state: 'available' }
      : { id: need, state: 'unavailable', reason: `${plural(unread.length, 'file')} that can import what the rule reports ${unread.length === 1 ? 'was' : 'were'} not read (${byLanguage(unread)})` };
  }
  const lacks = lackingOfHistory(need, facts.history);
  return lacks === undefined ? { id: need, state: 'available' } : { id: need, state: 'unavailable', reason: lacks };
}

export class RuleAnalyzer implements Analyzer {
  readonly version = '2.1.0';
  readonly categories: OpportunityCategory[];

  constructor(
    readonly id: string,
    readonly name: string,
    readonly description: string,
    readonly rules: Rule[],
  ) {
    this.categories = [...new Set(rules.map((r) => r.category))];
  }

  async initialize(_ctx: AnalysisContext): Promise<void> {}

  async analyze(ctx: AnalysisContext): Promise<Finding[]> {
    if (!ctx.facts) {
      throw new Error(`${this.id} analyzer requires extracted project facts (run the ${PRODUCT.scope}/engine pipeline first)`);
    }
    const views = viewsOf(ctx.facts);
    const at = nowISO();
    const findings: Finding[] = [];
    const custom = ctx.config.custom ?? {};
    const disabled = new Set((custom['disabledRules'] as string[] | undefined) ?? []);
    const feedback = (custom['ruleFeedback'] as Record<string, RuleFeedback> | undefined) ?? {};
    for (const rule of this.rules) {
      if (disabled.has(rule.id)) {
        ctx.recordRuleExecution?.({ analyzerId: this.id, ruleId: rule.id, status: 'disabled', evidence: [] });
        continue;
      }
      const evidence = needsOf(rule).map((need) => evidenceFor(need, ctx.facts!, rule));
      // Nothing in its languages is nothing to find: what it once reported in code that is gone is gone with it
      if (evidence.some((item) => item.id === 'code' && item.state === 'not_applicable')) {
        ctx.recordRuleExecution?.({ analyzerId: this.id, ruleId: rule.id, status: 'ran', evidence });
        continue;
      }
      if (evidence.some((item) => item.state !== 'available')) {
        ctx.recordRuleExecution?.({ analyzerId: this.id, ruleId: rule.id, status: 'skipped', evidence });
        continue;
      }
      const { facts, index } = views.of(rule);
      const hits = rule.check(facts, index);
      ctx.recordRuleExecution?.({ analyzerId: this.id, ruleId: rule.id, status: 'ran', evidence });
      const fb = feedback[rule.id];
      for (const hit of hits) {
        if (hit.locations.length === 0) continue;
        const calibrated: RuleHit = fb ? { ...hit, confidence: calibratedPrecision(hit.confidence ?? rule.precision, fb) } : hit;
        const f = hitToFinding(this.id, rule, calibrated, at);
        if (fb) {
          f.metadata = {
            ...f.metadata,
            confidence_basis: `${rule.basis}; ${precisionBasis(rule)}; calibrated with this project's decisions (${fb.confirmed} confirmed, ${fb.falsePositive} false positive)`,
          };
        }
        findings.push(f);
        ctx.emit(f);
      }
    }
    return findings;
  }

  async finalize(_ctx: AnalysisContext): Promise<Finding[]> {
    return [];
  }
}

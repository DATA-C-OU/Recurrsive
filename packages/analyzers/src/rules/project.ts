/**
 * Project-level rules: dependencies, documentation, developer workflow,
 * data migrations, accessibility and API contracts.
 */

import { posix } from 'node:path';
import { PRODUCT, addUnder, appendAll, inVersionRanges, isProgrammingLanguage, largest, packageIsDirectory, plural, routeName, versionBefore, inTextOrder, counted, listed } from '#core';
import type { AdvisoryFact, BroughtBy, EndpointFact, EnvVarFact, FactLocation, FileFact, FixStep, PackageFact, ProjectFacts, Severity, UnreadSettingFact } from '#core';
import type { FactIndex, NotAssessed, RepositoryFacts, Rule, RuleHit } from './framework.js';
import { answers, byLanguage, dependencyLoc, fileLoc, IMPORTING_LANGUAGES, perFile, SERVER_FRAMEWORKS, unreadFiles, wholeFile } from './framework.js';
import { declares, removes } from './package-managers.js';
import { BODY_CHECKS_READ, bodyChecked, type Answer } from './passes.js';
import { upgradeSteps } from './upgrades.js';
import semver from 'semver';

const IMPLICIT_RUNTIME_DEPS = new Set([
  'react-dom', 'next', 'typescript', 'tslib', '@swc/helpers', 'regenerator-runtime', 'core-js', 'reflect-metadata',
  'pino-pretty', 'sharp', 'pg', 'pg-native', 'mysql2', 'sqlite3', 'better-sqlite3', 'tedious', 'oracledb', 'prisma',
  '@prisma/client', 'dotenv', 'source-map-support', 'tailwindcss', 'postcss', 'autoprefixer', 'server-only', 'client-only',
]);

/** Variables nobody has to be told of: those a runtime, a host, a shell, a terminal, an operating system or a service manager sets for every program. */
const STANDARD_ENV = new RegExp(`^(${[
  'NODE_ENV|PORT|HOST|HOSTNAME|CI|HOME|PATH|TZ|DEBUG|PWD|USER|SHELL|LANG|TERM|NEXT_RUNTIME|VERCEL(_.*)?|npm_.*|GITHUB_.*|RUNNER_.*|PYTHONPATH|VIRTUAL_ENV|LOG_LEVEL|NO_COLOR|FORCE_COLOR',
  // Node's own
  'NODE_(OPTIONS|PATH|DEBUG|EXTRA_CA_CERTS|TLS_REJECT_UNAUTHORIZED|USE_ENV_PROXY|NO_WARNINGS|PENDING_DEPRECATION|REDIRECT_WARNINGS|DISABLE_COLORS|ICU_DATA|V8_COVERAGE|COMPILE_CACHE|REPL_HISTORY)|UV_THREADPOOL_SIZE',
  // Go's own, and what every HTTP client reads
  'GO(PATH|ROOT|BIN|OS|ARCH|CACHE|FLAGS|DEBUG|MAXPROCS|MEMLIMIT|GC|PROXY)|CGO_.*|(HTTPS?|NO|ALL)_PROXY|(https?|no|all)_proxy|SSL_CERT_(FILE|DIR)',
  // Shells, terminals and desktops
  'EDITOR|VISUAL|PAGER|BROWSER|LOGNAME|LC_\\w+|COLUMNS|LINES|COLORTERM|TERM_PROGRAM(_VERSION)?|TMUX(_PANE)?|STY|DISPLAY|WAYLAND_DISPLAY|XDG_\\w+|DBUS_SESSION_BUS_ADDRESS|SSH_(AUTH_SOCK|CLIENT|CONNECTION|TTY)|TMPDIR|SUDO_\\w+|WSL_\\w+|WT_SESSION',
  // Windows
  'APPDATA|LOCALAPPDATA|PROGRAMDATA|ProgramData|PROGRAMFILES|ProgramFiles|ProgramW6432|USERPROFILE|USERNAME|COMSPEC|ComSpec|SYSTEMROOT|SystemRoot|WINDIR|windir|TEMP|TMP|PATHEXT|HOMEDRIVE|HOMEPATH',
  // What a tool is told where it is and whose, by whoever runs it
  'GIT_(DIR|WORK_TREE|INDEX_FILE|CONFIG(_\\w+)?|AUTHOR_\\w+|COMMITTER_\\w+|SSH(_COMMAND)?|ASKPASS|EDITOR|PAGER|TERMINAL_PROMPT|EXEC_PATH)|DOCKER_(HOST|CONFIG|CERT_PATH|TLS_VERIFY|CONTEXT)|KUBECONFIG|KUBERNETES_(SERVICE|PORT)_?\\w*|TERMUX_\\w+|ANDROID_(ROOT|DATA)',
  // systemd
  'NOTIFY_SOCKET|WATCHDOG_(USEC|PID)|LISTEN_(PID|FDS|FDNAMES)|JOURNAL_STREAM|INVOCATION_ID',
].join('|')})$`);

function declaredIn(chain: PackageFact[], name: string): boolean {
  return chain.some((p) => name in p.dependencies || name in p.devDependencies || name in p.peerDependencies
    || `@types/${name.replace(/^@/, '').replace('/', '__')}` in p.devDependencies);
}

/** How many routes a finding about an API's description names: a longer list is no list a person works through. */
const ROUTES_LISTED = 50;

/** How many paths' readings are kept: a project's routes and its descriptions' operations, with room to spare. */
const KEPT_PATHS = 100_000;
const normalized = new Map<string, string>();

/** A path without its last slashes, however many it ends with. */
function withoutTrailingSlashes(p: string): string {
  let end = p.length;
  while (end > 0 && p[end - 1] === '/') end--;
  return p.slice(0, end);
}

/**
 * A route's path with each parameter written one way, however its framework
 * writes it (`<int:id>`, `:id`, `{id}`, `[id]`), and no slash at its end.
 * Read once for each path: a rule that holds every operation of a
 * description against every route asks for the same ones over and over.
 */
function normalizePath(p: string): string {
  const known = normalized.get(p);
  if (known !== undefined) return known;
  const read = withoutTrailingSlashes(
    p.replace(/<[^<>/]+>/g, '{}').replace(/:[A-Za-z0-9_]+\??/g, '{}').replace(/\{[^{}]+\}/g, '{}').replace(/\[[^[\]]+\]/g, '{}'),
  ) || '/';
  if (normalized.size >= KEPT_PATHS) normalized.clear();
  normalized.set(p, read);
  return read;
}

/** The project's product source whose code was not read, in any language: what a rule does not see in the code that was read may be there. */
function unreadSource(facts: Pick<ProjectFacts, 'files'>): FileFact[] {
  return facts.files.filter((f) => f.role === 'source' && !f.parsed && isProgrammingLanguage(f.language));
}

/**
 * Whether two manifests' packages end up in one program, where two versions
 * of a library are bundled twice and hand each other what the other does not
 * know: one asks for the other (through any number of the project's own),
 * another of the project's asks for both, or one is the root of the
 * workspace that installs the other.
 */
function usedTogether(packages: readonly PackageFact[]): (a: string, b: string) => boolean {
  const named = new Map(packages.flatMap((p) => (p.name ? [[p.name, p] as const] : [])));
  /** By a package's manifest, those whose program it is in: its own, and of every package that asks for it. */
  const programs = new Map<string, Set<string>>();
  for (const program of packages) {
    const waiting = [program];
    for (let p = waiting.pop(); p; p = waiting.pop()) {
      const its = programs.get(p.manifest) ?? new Set<string>();
      if (its.has(program.manifest)) continue;
      programs.set(p.manifest, its.add(program.manifest));
      for (const name of Object.keys({ ...p.dependencies, ...p.devDependencies, ...p.peerDependencies })) { const own = named.get(name); if (own) waiting.push(own); }
    }
  }
  const byManifest = new Map(packages.map((p) => [p.manifest, p]));
  const installs = (root: PackageFact | undefined, p: PackageFact | undefined): boolean => root?.isWorkspaceRoot === true && root.lockfile !== undefined && root.lockfile === p?.lockfile;
  return (a, b) => installs(byManifest.get(a), byManifest.get(b)) || installs(byManifest.get(b), byManifest.get(a)) || [...(programs.get(a) ?? [])].some((program) => programs.get(b)?.has(program));
}

/** A package published for others to depend on (a library), rather than an application that is deployed. */
function isPublishedLibrary(p: PackageFact, facts: RepositoryFacts): boolean {
  if (p.private || !p.name || !p.version) return false;
  if (facts.containers.length > 0 || 'start' in p.scripts) return false;
  const deps = Object.keys(p.dependencies).map((d) => d.toLowerCase());
  return !deps.some((d) => SERVER_FRAMEWORKS.has(d));
}

/** A migration is still to apply, or was just applied, this many days after it was added. */
const RECENT_MIGRATION_DAYS = 30;

/** Whether git history shows a migration was added long before HEAD (or before the window read), so it has been applied. */
function appliedLongAgo(facts: RepositoryFacts, path: string): boolean {
  const history = facts.history;
  if (!history || history.window.truncated) return false; // without the whole window, when it was added is not known
  if (history.uncommitted.includes(path)) return false; // new: not applied anywhere yet
  const added = history.files[path]?.added;
  if (!added) return true; // committed before the window (changed in it or not)
  return Date.parse(history.window.until) - Date.parse(added) > RECENT_MIGRATION_DAYS * 86_400_000;
}

/**
 * How long a version range is read as one. Two ranges are held against each
 * other alternative by alternative: one of two thousand (`^1 || ^2 || …`,
 * 46 KB in a manifest) took 103 s against its like. The ranges manifests
 * declare are a few dozen characters; a longer one is not compared, and
 * nothing is said of it.
 */
const MAX_RANGE_LENGTH = 256;

/** A version range as the comparison reads it, read once per text: undefined when it is not one, or longer than a range is. */
const rangesRead = new Map<string, semver.Range | undefined>();
function rangeOf(text: string): semver.Range | undefined {
  if (text.length > MAX_RANGE_LENGTH) return undefined;
  if (rangesRead.has(text)) return rangesRead.get(text);
  let range: semver.Range | undefined;
  try {
    range = new semver.Range(text);
  } catch {
    range = undefined;
  }
  // As many as one large repository declares: past that the first ones are let go, to be read again if asked for
  if (rangesRead.size >= 10_000) rangesRead.clear();
  rangesRead.set(text, range);
  return range;
}

/**
 * Whether the packages on an older range of `dep` are held there: each of
 * them has, in its lockfile, an installed package whose peer range for `dep`
 * leaves out the newest declared range. Then aligning means waiting for
 * those packages, and this says which.
 */
function alignmentBlockers(dep: string, declared: string[], packagesOn: (range: string) => Array<PackageFact | undefined>): { newest: string; by: Array<{ by: string; range: string }> } | undefined {
  const valid = declared.map((r) => ({ r, range: rangeOf(r) })).map(({ r, range }) => ({ r, range, min: range ? semver.minVersion(range) : null }))
    .filter((x): x is { r: string; range: semver.Range; min: semver.SemVer } => x.range !== undefined && x.min !== null);
  if (valid.length !== declared.length) return undefined;
  const newest = valid.reduce((a, b) => (semver.gt(b.min, a.min) ? b : a));
  const older = valid.filter((x) => !x.range.intersects(newest.range)).map((x) => x.r);
  const by = new Map<string, { by: string; range: string }>();
  for (const range of older) {
    for (const pkg of packagesOn(range)) {
      const blocking = (pkg?.peerConstraints?.[dep] ?? []).filter((c) => { const asked = rangeOf(c.range); return asked !== undefined && !asked.intersects(newest.range); });
      if (blocking.length === 0) return undefined; // this one could move: it is drift to fix
      for (const b of blocking) by.set(b.by, b);
    }
  }
  return by.size > 0 ? { newest: newest.r, by: [...by.values()] } : undefined;
}

/** One step less severe: what a vulnerability is when nothing of the product reaches the package that has it. */
const STEP_DOWN: Record<Severity, Severity> = { critical: 'high', high: 'medium', medium: 'low', low: 'low', info: 'info' };
const BY_SEVERITY: Severity[] = ['info', 'low', 'medium', 'high', 'critical'];
/** How many advisories a finding spells out; the rest are counted. */
const ADVISORIES_NAMED = 2;
/** How many of the product files that import a vulnerable package a finding lists. */
const IMPORTERS_LISTED = 10;
/** A Python distribution's name as the index compares names (PEP 503). */
const pythonName = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-');

type Reach = 'product' | 'other-parts' | 'development' | 'declared' | 'transitive' | 'unread';

/** A version as an ecosystem writes it: Go's have a `v`, which its advisories leave out. */
const asWritten = (ecosystem: PackageFact['ecosystem'], version: string): string => (ecosystem === 'go' && /^\d/.test(version) ? `v${version}` : version);

/** Dependencies of the project's own that bring a package, the nearest first, each named once. */
const nearestFirst = (by: readonly BroughtBy[]): BroughtBy[] => {
  const once = new Map<string, BroughtBy>();
  for (const b of [...by].sort((x, y) => x.path.length - y.path.length || inTextOrder(x.name, y.name))) if (!once.has(b.name)) once.set(b.name, b);
  return [...once.values()];
};

/** How many of the dependencies that bring a package a sentence names; the rest are counted. */
const BRINGING_NAMED = 3;

/** What a package is installed for, in words: the project's own dependencies that bring it, and the way there when there is one. */
function installedFor(by: readonly BroughtBy[]): string {
  const its = nearestFirst(by);
  const more = its.length - BRINGING_NAMED;
  const between = its.length === 1 ? its[0]!.path.slice(1, -1).map((n) => `\`${n}\``) : [];
  return `it is installed for ${listed([...its.slice(0, BRINGING_NAMED).map((b) => `\`${b.name}\``), ...(more > 0 ? [`${counted(more)} more`] : [])])}${between.length > 0 ? ` (by way of ${between.join(', ')})` : ''}`;
}

/**
 * How a project reaches an installed package version, and where the version
 * is set. Only the part of the repository whose lockfile pins this version
 * counts: in a repository with two lockfiles, the workspace that installs
 * another version of the package neither reaches this one nor has it to fix.
 *
 * What nobody imports is there for a dependency of the project's own, and the
 * lockfile says which. It is there for development alone when each of those
 * is: declared so and not imported by the product all the same (a page is
 * often built from what its manifest calls a development dependency), or the
 * dependency of a package that holds tests and nothing of the product.
 *
 * An advisory that names the parts of the package at fault (Go's do) is met
 * by importing one of those: importing others is not using what is wrong.
 */
function reachOf(facts: RepositoryFacts, ix: FactIndex, advisories: readonly AdvisoryFact[]) {
  const { ecosystem, package: name, version } = advisories[0]!;
  const same = (a: string, b: string): boolean => (ecosystem === 'pypi' ? pythonName(a) === pythonName(b) : a === b);
  const named = (other: string): boolean => same(other, name);
  const pins = facts.lockedPackages.filter((l) => l.ecosystem === ecosystem && l.name === name && l.version === version);
  const lockfiles = new Set(pins.map((l) => l.lockfile));
  // Go's manifest is the list of what is installed as well
  const governed = (p: PackageFact | undefined): boolean => p === undefined || (p.lockfile === undefined && ecosystem !== 'go') || lockfiles.has(ecosystem === 'go' ? p.manifest : p.lockfile!);
  const modules = ecosystem === 'go' ? facts.packages.filter((p) => p.ecosystem === 'go').sort((a, b) => b.dir.length - a.dir.length) : [];
  const packageOf = (file: string): PackageFact | undefined => (ecosystem === 'go' ? modules.find((m) => m.dir === '' || file.startsWith(`${m.dir}/`)) : ix.packageOf(file));
  const by = facts.vulnerabilities?.broughtBy?.[`${ecosystem}:${name}@${version}`] ?? [];
  const declares = (p: PackageFact): boolean => [...Object.keys(p.dependencies), ...Object.keys(p.devDependencies)].some(named);
  // Of a package installed in several versions, the one a package declares and imports is the one the lockfile gives it; the others are there for somebody else
  const itsOwn = (p: PackageFact): boolean => by.length === 0 || by.some((b) => b.path.length === 1 && b.dir === p.dir);
  // The rule reads the lockfile whatever the code is written in; the imports say more where code was read, and nothing where it was not
  const importing = (of: string) => ix.facts.imports.filter((i) => i.packageName !== undefined && same(i.packageName, of) && governed(packageOf(i.file)));
  const imports = importing(name).filter((i) => {
    const p = packageOf(i.file);
    return p === undefined || !declares(p) || itsOwn(p);
  });
  const unread = unreadFiles(facts, IMPORTING_LANGUAGES[ecosystem]).filter((f) => f.role === 'source' && governed(packageOf(f.path))).length;
  const productFiles = [...new Set(imports.filter((i) => ix.isProduct(i.file)).map((i) => i.file))].sort();
  const imported = new Set(imports.filter((i) => ix.isProduct(i.file)).map((i) => i.leadsTo ?? i.specifier));
  const elsewhere = productFiles.length === 0 ? [] : advisories.filter((a) => a.parts !== undefined && !a.parts.some((part) => imported.has(part)));
  const met = advisories.filter((a) => !elsewhere.includes(a));
  const indirect = pins.length > 0 && pins.every((p) => p.indirect === true);
  const declaring = facts.packages.filter((p) => !indirect && p.ecosystem === ecosystem && governed(p) && declares(p) && itsOwn(p));

  const holdsTestsAlone = (dir: string): boolean => {
    // With the packages inside it, which use what the one around them installs
    const its = facts.files.filter((f) => dir === '' || f.path.startsWith(`${dir}/`)).map((f) => f.role);
    return its.includes('test') && !its.includes('source');
  };
  const ships = by.filter((b) => !holdsTestsAlone(b.dir) && (!b.development || importing(b.name).some((i) => !i.typeOnly && ix.isProduct(i.file))));
  const shipsForAnother = ships.filter((b) => b.path.length > 1);
  const forAnother = by.filter((b) => b.path.length > 1);

  const [reach, said] = ((): [Reach, string] => {
    if (productFiles.length > 0) {
      const [parts, inFiles] = [[...new Set(elsewhere.flatMap((a) => a.parts!))].sort(), `the product imports it in ${plural(productFiles.length, 'file')}`];
      if (elsewhere.length === 0) return ['product', inFiles];
      const more = parts.length - BRINGING_NAMED;
      const named = listed([...parts.slice(0, BRINGING_NAMED).map((p) => `\`${p}\``), ...(more > 0 ? [`${counted(more)} more`] : [])]);
      return met.length > 0
        ? ['product', `${inFiles}, and not the parts of it that ${counted(elsewhere.length)} of the ${counted(advisories.length)} are in (${named})`]
        : ['other-parts', `${inFiles}, and not what is at fault in it (${named}), which another module may`];
    }
    // code that may import it was not read: whether the product uses it is not known, and is not said to be unused
    if (unread > 0) return ['unread', `whether the product imports it is not known: ${plural(unread, 'source file')} that may ${unread === 1 ? 'was' : 'were'} not read`];
    if (imports.length > 0 && shipsForAnother.length === 0) return ['development', 'only tests and tooling import it'];
    if (by.length > 0 && ships.length === 0) {
      if (declaring.length > 0) return ['development', 'it is declared for development alone, and no file of the product imports it'];
      const dirs = [...new Set(forAnother.map((b) => b.dir))];
      return ['development', forAnother.every((b) => holdsTestsAlone(b.dir))
        ? `${installedFor(forAnother)}, in ${listed(dirs.map((d) => `\`${d || '.'}\``))}, which ${dirs.length === 1 ? 'holds' : 'hold'} tests alone`
        : `${installedFor(forAnother)}, for development alone`];
    }
    if (declaring.length > 0) return ['declared', 'it is declared, and no file imports it'];
    if (indirect) return ['transitive', `it is there for another module, as go.mod says (\`// indirect\`), and no file here imports it: \`go mod why -m ${name}\` says for which`];
    return ['transitive', shipsForAnother.length > 0 ? installedFor(shipsForAnother) : 'it is installed for another package: nothing here declares or imports it'];
  })();
  // where the version is set, which is where it is fixed: each manifest that declares it, else the lockfile's entry
  const locations = declaring.length > 0
    ? declaring.map((p) => dependencyLoc(p, Object.keys({ ...p.dependencies, ...p.devDependencies }).find(named)!))
    : pins.map((l) => fileLoc(l.lockfile, l.line ?? 1));
  return { reach, said, locations, productFiles, met, elsewhere, declaring, bringing: nearestFirst(ships.length > 0 ? shipsForAnother : forAnother).map((b) => b.name) };
}

/** What a vulnerability is worth here: its own severity in the product, one step less where the product only installs it, and no more than a warning where development alone does. */
function severityFor(reach: Reach, worst: Severity): Severity {
  if (reach === 'product' || reach === 'unread') return worst;
  const down = STEP_DOWN[worst];
  return reach === 'development' && BY_SEVERITY.indexOf(down) > BY_SEVERITY.indexOf('medium') ? 'medium' : down;
}

/**
 * What to go to, in a sentence: the version the lookup found to fix every
 * advisory of the installed one (and asked the database about), or, when no
 * single version does, the one the advisories name that fixes the most.
 */
function fixOf(advisories: readonly AdvisoryFact[], installed: string, remedy: { version: string; clean: boolean } | undefined): { version?: string; sentence: string } {
  const it = advisories.length === 1;
  const written = (version: string): string => asWritten(advisories[0]!.ecosystem, version);
  if (remedy) {
    return {
      version: written(remedy.version),
      sentence: remedy.clean
        ? `Version ${written(remedy.version)} is the first that fixes ${it ? 'it' : 'all of them'}.`
        : `Version ${written(remedy.version)} fixes ${it ? 'it' : 'all of them'}, and has known vulnerabilities of its own: no version free of them was found.`,
    };
  }
  const later = [...new Set(advisories.flatMap((a) => (a.ranges ?? []).flatMap((r) => (r.fixed ? [r.fixed] : []))))].filter((v) => versionBefore(installed, v));
  const fixedBy = (v: string): number => advisories.filter((a) => a.ranges !== undefined && !inVersionRanges(v, a.ranges)).length;
  const best = later.reduce<string | undefined>((most, v) => (most === undefined || fixedBy(v) > fixedBy(most) || (fixedBy(v) === fixedBy(most) && versionBefore(most, v)) ? v : most), undefined);
  if (best === undefined || fixedBy(best) === 0) return { sentence: `No version that fixes ${it ? 'it' : 'them'} is named.` };
  const left = advisories.length - fixedBy(best);
  return { version: written(best), sentence: `Version ${written(best)} fixes ${fixedBy(best)} of them; no fix is named for the ${left === 1 ? 'other' : `other ${left}`}.` };
}

/**
 * One finding for each installed package version an advisory database knows
 * to be vulnerable: what is wrong with it, the version that fixes it, and
 * how the project reaches the package, which decides how much it matters.
 */
function knownVulnerabilities(facts: RepositoryFacts, ix: FactIndex): RuleHit[] {
  const installed = new Map<string, AdvisoryFact[]>();
  for (const advisory of facts.vulnerabilities?.advisories ?? []) {
    const key = `${advisory.ecosystem}:${advisory.package}@${advisory.version}`;
    addUnder(installed, key, advisory);
  }
  return [...installed].flatMap(([key, advisories]): RuleHit[] => {
    const { ecosystem, package: name, version } = advisories[0]!;
    const { reach, said, locations, productFiles, met, elsewhere, declaring, bringing } = reachOf(facts, ix, advisories);
    if (locations.length === 0) return [];
    // an advisory that states no severity is taken as medium, the rule's own
    const worst = (of: readonly AdvisoryFact[]): Severity[] => of.map((a) => a.severity ?? 'medium').sort((a, b) => BY_SEVERITY.indexOf(b) - BY_SEVERITY.indexOf(a)).slice(0, 1);
    // What the product does not import the part of counts as what it does not import
    const severity = [...worst(met).map((s) => severityFor(reach, s)), ...worst(elsewhere).map((s) => STEP_DOWN[s])].sort((a, b) => BY_SEVERITY.indexOf(b) - BY_SEVERITY.indexOf(a))[0]!;
    const remedy = facts.vulnerabilities?.remedies?.[key];
    const fix = fixOf(advisories, version, remedy);
    // Only a version that fixes all of them settles the finding
    const { steps, overrides } = remedy
      ? upgradeSteps({ ecosystem, name, version, fixed: asWritten(ecosystem, remedy.version) }, facts.vulnerabilities?.heldBy?.[key] ?? [], { broughtBy: facts.vulnerabilities?.broughtBy?.[key] ?? [], declaring, packages: facts.packages })
      : { steps: [], overrides: [] };
    const held = overrides.length > 0 ? ` An override holds it at ${listed(overrides.map((o) => `\`${o}\``))}: the fix has to be set there.` : '';
    const spelled = [...met, ...elsewhere].slice(0, ADVISORIES_NAMED).map((a) => `${a.id}${a.severity ? ` (${a.severity})` : ''}: ${a.summary}`).join('; ');
    const more = advisories.length > ADVISORIES_NAMED ? `; and ${counted(advisories.length - ADVISORIES_NAMED)} more` : '';
    return [{
      key,
      message: `\`${name}\` ${version} has ${plural(advisories.length, 'known vulnerability', 'known vulnerabilities')}: ${spelled}${more}. ${fix.sentence} Here, ${said}.${held}`,
      locations,
      severity,
      problems: 1, // one package to upgrade, however many advisories it closes
      steps,
      data: {
        package: name, version, ecosystem, reach, ...(fix.version ? { fixed_in: fix.version } : {}),
        ...(bringing.length > 0 ? { installed_for: bringing.slice(0, IMPORTERS_LISTED) } : {}),
        ...(productFiles.length > 0 ? { imported_in: productFiles.slice(0, IMPORTERS_LISTED) } : {}),
        advisories: advisories.map((a) => ({ id: a.id, aliases: a.aliases, ...(a.severity ? { severity: a.severity } : {}), ...(a.fixedIn ? { fixed_in: a.fixedIn } : {}), url: a.url })),
      },
    }];
  });
}

/**
 * How packages a manifest leaves out are declared: at the version the
 * lockfile installs, which is the one the code runs with today. A package
 * the lockfile does not install, or installs in several versions, is left
 * for a person to look at: a name that is only imported may be nobody's yet,
 * or somebody else's.
 */
function declaringSteps(facts: RepositoryFacts, manifest: string, names: readonly string[]): FixStep[] {
  const p = facts.packages.find((x) => x.manifest === manifest);
  const installed = names.flatMap((name) => {
    const versions = new Set(facts.lockedPackages.filter((l) => l.lockfile === p?.lockfile && l.name === name).map((l) => l.version));
    return versions.size === 1 ? [{ name, version: [...versions][0]! }] : [];
  });
  const run = p?.manager && installed.length > 0 ? declares(p.manager, installed, p.dir) : undefined;
  return run ? [{ key: `declare:${manifest}`, says: `Declare ${installed.length < names.length ? 'those the lockfile installs already' : 'them'} in \`${manifest}\`, at the version that is installed today.`, about: installed.map((i) => i.name), run }] : [];
}

/**
 * What tells whether a package uses a dependency it declares: imports of it,
 * its name in a script, a stylesheet or a tool's configuration, JSX, another
 * dependency that needs it as a peer, or that a framework loads it. Undefined
 * for a package that imports nothing: its imports were then not seen.
 */
function usesIn(facts: ProjectFacts, ix: FactIndex): (p: PackageFact) => ((dependency: string) => boolean) | undefined {
  const dirOf = (file: string): string => ix.files.get(file)?.packageDir ?? '';
  const under = (pairs: ReadonlyArray<readonly [dir: string, name: string]>): Map<string, Set<string>> => {
    const out = new Map<string, Set<string>>();
    for (const [dir, name] of pairs) out.set(dir, (out.get(dir) ?? new Set()).add(name));
    return out;
  };
  const imported = under(facts.imports.flatMap((i) => (i.packageName ? [[dirOf(i.file), i.packageName] as const] : [])));
  // Named, not imported: it is used, and is no sign that this package's imports were read
  const named = under((facts.packagesNamed ?? []).map(({ file, name }) => [dirOf(file), name]));
  // JSX compiles to calls into its runtime, which no file imports by name: the package the nearest tsconfig or jsconfig
  // names (jsxImportSource), react when none does. A package with JSX files uses that one.
  const runtimes = [...(facts.jsxRuntimes ?? [])].sort((a, b) => b.dir.length - a.dir.length);
  const jsx = under(facts.files.filter((f) => /\.[jt]sx$/.test(f.path)).map((f) => [f.packageDir ?? '', runtimes.find((r) => r.dir === '' || f.path.startsWith(`${r.dir}/`))?.source ?? 'react']));
  return (p) => {
    const its = imported.get(p.dir);
    if (!its) return undefined;
    const scripts = Object.values(p.scripts).join(' ');
    return (d) => its.has(d) || named.get(p.dir)?.has(d) === true || jsx.get(p.dir)?.has(d) === true || scripts.includes(d)
      || d.startsWith('@types/') || IMPLICIT_RUNTIME_DEPS.has(d) || p.dependencies[d]!.startsWith('workspace:')
      // A dependency an imported package needs as a peer (langchain's CSV loader loads d3-dsv) is used through it
      || (p.requiredAsPeerBy?.[d] ?? []).some((dependent) => its.has(dependent));
  };
}

export const dependencyRules: Rule[] = [
  {
    id: 'dependency.known-vulnerability',
    reads: 'repository',
    needs: ['vulnerabilities.lookup'],
    title: 'Installed packages with known vulnerabilities',
    knownAs: ['vulnerable dependency', 'CVE', 'software composition analysis', 'SCA', 'CWE-1395'],
    category: 'security',
    severity: 'medium',
    precision: 0.95,
    basis: 'An advisory database (osv.dev) lists the exact version a lockfile installs as affected. Run only when the analysis asks for the lookup: it sends the names and versions of what the lockfiles install, and nothing else, to that database; names under a scope the project keeps on a registry of its own, and the modules its builds take as private (GOPRIVATE), are not sent. The version named as the fix is the first one outside what every advisory of the package says is affected, and the database was asked about that version too; what else changes in it is not checked. Whether the vulnerable part of a package is reached is not traced: a finding says whether the product imports the package, and else which dependency of the project\'s own it is installed for, as the lockfile has it. It is one step less severe than its advisory when the product does not import it, and medium at most when development alone installs it. In Go, whose advisories name the packages of a module at fault, importing others of it does not count as importing it; the standard library is not asked about',
    rationale: 'A published vulnerability is one attackers have read too. Which ones matter depends on whether the code runs in the product: a flaw in a package the product imports can be reached from its inputs, one in a build tool mostly cannot.',
    fix: 'Upgrade to the version the finding names, at the line it points to, and run the tests: it is the first version the advisories say is not affected, and a later one of the same major version does as well. For a package installed for another one, upgrade the one the finding says brings it in, or set the fixed version with the package manager\'s override (`overrides`, `pnpm.overrides`, `resolutions`; in Go, `go get module@version`). Where no fix is named, read the advisory for a workaround, or replace the package.',
    // counted in changes (`steps`): one command for many packages, one upgrade for what it brings; an upgrade across a major version takes longer than this says
    effort: { baseHours: 0.5, perOccurrenceHours: 0.25 },
    check: (facts, ix) => knownVulnerabilities(facts, ix),
  },
  {
    id: 'dependency.undeclared-import',
    languages: ['js'],
    title: 'Packages imported but not declared',
    knownAs: ['phantom dependency', 'missing dependency'],
    category: 'reliability',
    severity: 'high',
    precision: 0.85,
    basis: 'Every non-type import of a package resolved against the importing package\'s manifest and its ancestors (workspace root); names a tsconfig, a manifest (`imports`), a framework or a bundler defines are not packages. High where nothing in the repository installs the package; medium where another package of the repository declares it or the lockfile installs it for one, so that the import works by where the installer puts things',
    rationale: 'Where nothing installs the package, the import fails where the code runs. Where another package happens to bring it, the code works until that one drops or upgrades it, and breaks on a strict or isolated install (pnpm without hoisting, Yarn Plug\'n\'Play, the package deployed on its own) with "module not found".',
    fix: 'Add each package to the dependencies of the package that imports it.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.1 },
    check: (facts, ix) => {
      if (!facts.packages.some((p) => p.ecosystem === 'npm')) return [];
      // Whether a specifier begins with a name the project defines, asked of the names by the specifier's own beginnings, not of each name in turn
      const beginnings = new Set(facts.pathAliases.filter((a) => a));
      const longest = largest([...beginnings].map((a) => a.length), 0);
      const writtenWithDefinedName = (specifier: string): boolean => {
        for (let length = 1; length <= Math.min(specifier.length, longest); length++) if (beginnings.has(specifier.slice(0, length))) return true;
        return false;
      };
      const missing = new Map<string, { pkg: string; locs: typeof facts.imports }>();
      for (const imp of facts.imports) {
        if ((imp.kind !== 'package' && imp.kind !== 'workspace') || imp.typeOnly || !imp.packageName) continue;
        if (!ix.isProduct(imp.file) || ix.files.get(imp.file)?.language === 'python') continue;
        // An import carries a package's name only when its specifier can be one (`~~/x`, `#app/x`, `$lib/x` and `virtual:x` name no package), or when what defines the name says which package it is
        if (imp.leadsTo === undefined && writtenWithDefinedName(imp.specifier)) continue;
        const chain = ix.manifestChain(imp.file);
        if (chain.length === 0 || declaredIn(chain, imp.packageName)) continue;
        if (chain[0]!.name === imp.packageName) continue; // self-reference
        const owner = chain[0]!.manifest;
        const key = `${owner}:${imp.packageName}`;
        const entry = missing.get(key) ?? { pkg: imp.packageName, locs: [] };
        entry.locs.push(imp);
        missing.set(key, entry);
      }
      const byManifest = new Map<string, Array<{ pkg: string; locs: typeof facts.imports }>>();
      for (const [key, v] of missing) {
        const manifest = key.slice(0, key.lastIndexOf(':'));
        addUnder(byManifest, manifest, v);
      }
      // What something in the repository installs: a package of it by its name, what any of its manifests declares, what a lockfile pins
      const installed = new Set(facts.packages.filter((p) => p.ecosystem === 'npm').flatMap((p) => [...(p.name ? [p.name] : []), ...Object.keys(p.dependencies), ...Object.keys(p.devDependencies)]));
      for (const l of facts.lockedPackages) if (l.ecosystem === 'npm') installed.add(l.name);
      return [...byManifest.entries()].map(([manifest, list]) => {
        const brought = list.filter((x) => installed.has(x.pkg));
        return {
          key: manifest,
          steps: declaringSteps(facts, manifest, list.map((x) => x.pkg)),
          message: `${manifest} does not declare ${list.map((x) => `\`${x.pkg}\``).join(', ')}, imported by ${plural(new Set(list.flatMap((x) => x.locs.map((l) => l.file))).size, 'file')}.`
            + (brought.length === 0 ? '' : ` ${brought.length === list.length ? (list.length === 1 ? 'It is' : 'They are') : `${plural(brought.length, 'of them is', 'of them are')}`} installed for another package of the repository: the import works until that changes, or this package is installed on its own.`),
          locations: list.flatMap((x) => x.locs.map((l) => (installed.has(x.pkg) ? { ...l.loc, severity: 'medium' as const } : l.loc))),
          data: { manifest, packages: list.map((x) => x.pkg) },
        };
      });
    },
  },
  {
    id: 'dependency.unused-runtime-dependency',
    languages: ['js'],
    title: 'Runtime dependencies that nothing imports',
    knownAs: ['unused package', 'extraneous dependency'],
    category: 'developer_experience',
    severity: 'low',
    precision: 0.6,
    basis: 'Declared in `dependencies` but never imported by any file of the package (an import of a subpath such as `pkg/sub` counts as an import of `pkg`), not named by its scripts, a stylesheet, a tool\'s configuration, code that loads a module by a name worked out as it runs (`require(DRIVERS[kind])`), a path into node_modules or a bundler\'s name for what it holds (`~icons/lucide/x`), and not a peer dependency (per the lockfile) of a package it imports; packages loaded implicitly by frameworks/drivers are excluded',
    rationale: 'Unused dependencies add install time, image size and supply-chain exposure (every package can run install scripts) for no benefit.',
    fix: 'Remove them (confirm with a clean install and test run), or move build-only tools to devDependencies.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.1 },
    // A package with a file that was not read may import its dependencies there: nothing is said of what it does not use
    notAssessed: (facts) => {
      const files = facts.packages.filter((p) => p.ecosystem === 'npm' && !p.isWorkspaceRoot && unreadFiles(facts, IMPORTING_LANGUAGES.npm, p.dir).length > 0).map((p) => p.manifest).sort();
      return files.length > 0
        ? { files, reason: `files of the package that may import its dependencies were not read (${byLanguage(unreadFiles(facts, IMPORTING_LANGUAGES.npm))})` }
        : undefined;
    },
    check: (facts, ix) => {
      const usedIn = usesIn(facts, ix);
      return facts.packages.flatMap((p): RuleHit[] => {
        if (p.ecosystem !== 'npm' || p.isWorkspaceRoot || unreadFiles(facts, IMPORTING_LANGUAGES.npm, p.dir).length > 0) return [];
        const isUsed = usedIn(p);
        const unused = isUsed ? Object.keys(p.dependencies).filter((d) => !isUsed(d)) : [];
        if (unused.length === 0) return [];
        const run = p.manager && removes(p.manager, unused, p.dir);
        return [{
          key: p.manifest, message: `${p.manifest} declares ${unused.map((d) => `\`${d}\``).join(', ')} but no file in the package imports them.`, data: { packages: unused },
          // One location per dependency, on the line that declares it
          locations: unused.map((d) => dependencyLoc(p, d)),
          ...(run ? { steps: [{ key: `remove:${p.manifest}`, says: `Take them out of \`${p.manifest}\`, once you know that nothing loads them by name.`, about: unused, run }] } : {}),
        }];
      });
    },
  },
  {
    id: 'dependency.version-drift',
    reads: 'repository',
    title: 'Same dependency at different versions across packages',
    knownAs: ['version mismatch', 'duplicate dependency'],
    category: 'developer_experience',
    severity: 'low',
    precision: 0.95,
    basis: 'Declared version ranges that no single version satisfies together (semver range intersection; ranges that are not semver compared exactly), in manifests of packages that end up in one program: one asks for the other, another asks for both, or one is the root of the workspace the other is in. Two programs installed apart, or that share no package, each have their own version; information only when a package the lockfile installs accepts the dependency only in a range that leaves out the newest declared one (alignment waits on it)',
    rationale: 'Different versions of one library in one repository mean duplicate bundles, inconsistent behavior between packages and upgrades done several times.',
    fix: 'Align on one range (pnpm catalogs, syncpack, or a root-level dependency) and let Renovate/Dependabot update it in one place.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.25 },
    check: (facts) => {
      const ranges = new Map<string, Map<string, string[]>>();
      const byManifest = new Map(facts.packages.map((p) => [p.manifest, p]));
      const together = usedTogether(facts.packages.filter((x) => x.ecosystem === 'npm'));
      for (const p of facts.packages.filter((x) => x.ecosystem === 'npm')) {
        for (const [d, r] of Object.entries({ ...p.dependencies, ...p.devDependencies })) {
          if (/^(workspace:|catalog:|\*|link:|file:)/.test(r)) continue;
          const m = ranges.get(d) ?? new Map<string, string[]>();
          addUnder(m, r, p.manifest);
          ranges.set(d, m);
        }
      }
      // Two ranges drift when no version satisfies both: ^3.23.0 and ^3.24.0 share 3.24.x and are one choice, ^9 and ^10 are two
      const apart = (a: string, b: string): boolean => {
        // A range too long to be read as one is not known to be apart from another
        if (a.length > MAX_RANGE_LENGTH || b.length > MAX_RANGE_LENGTH) return false;
        const ra = rangeOf(a);
        const rb = rangeOf(b);
        return ra && rb ? !ra.intersects(rb) : a !== b;
      };
      return [...ranges.entries()].flatMap(([dep, m]) => {
        // A manifest drifts where another it is used together with declares a range apart from its own
        const drifts = new Map([...m].map(([r, manifests]) => [r, manifests.filter((mf) => [...m].some(([other, theirs]) => other !== r && apart(r, other) && theirs.some((their) => together(mf, their))))] as const));
        const drifting = [...drifts].filter(([, manifests]) => manifests.length > 0).map(([r]) => r);
        if (drifting.length === 0) return [];
        const declared = [...m.keys()];
        const message = `\`${dep}\` is declared as ${[...m.entries()].map(([r, ps]) => `${r} (${ps.length})`).join(', ')}: no version satisfies ${declared.length === 2 ? 'both' : 'all of them'}.`;
        const blockers = alignmentBlockers(dep, declared, (r) => (m.get(r) ?? []).map((mf) => byManifest.get(mf)));
        return [{
          key: dep,
          // What the lockfile installs can hold a package on the older range: then there is nothing to do yet, and the finding says what to wait for
          message: blockers
            ? `${message} It cannot be aligned on ${blockers.newest} yet: ${blockers.by.map((b) => `${b.by} accepts ${dep} ${b.range}`).join('; ')}.`
            : message,
          // Each manifest whose range leaves out another's, on the line where it declares the dependency
          locations: drifting.flatMap((r) => drifts.get(r) ?? []).map((mf) => dependencyLoc(byManifest.get(mf) ?? { manifest: mf }, dep)),
          ...(blockers ? { severity: 'info' as const } : {}),
          data: { dependency: dep, ranges: Object.fromEntries(m), ...(blockers ? { blocked_by: blockers.by, newest: blockers.newest } : {}) },
        }];
      });
    },
  },
  {
    id: 'dependency.missing-lockfile',
    reads: 'repository',
    title: 'Dependencies without a lockfile',
    knownAs: ['lock file', 'reproducible install'],
    category: 'security',
    severity: 'medium',
    precision: 0.95,
    basis: 'Manifest with dependencies and no lockfile in its directory or any ancestor (workspace root); published libraries (not private, named and versioned, with no container, server framework or start script) are exempt, since their consumers resolve versions anyway',
    rationale: 'Without a lockfile every install resolves versions anew: builds are not reproducible and a compromised or broken release is picked up automatically.',
    fix: 'Commit the lockfile your package manager produces and install with the frozen/ci mode in CI and Docker.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.1 },
    check: (facts) => facts.packages
      .filter((p) => !p.lockfile && Object.keys(p.dependencies).length + Object.keys(p.devDependencies).length > 0)
      .filter((p) => !isPublishedLibrary(p, facts))
      .map((p) => ({ key: p.manifest, message: `${p.manifest} has dependencies and no lockfile.`, locations: [fileLoc(p.manifest)] })),
  },
];

/**
 * Routes that serve a file crawlers, browsers and scanners ask for by a fixed
 * name, and those that serve the API's description itself or the pages that
 * show it. They are part of a site, not operations of its API, and no API
 * description lists them.
 */
const SITE_FILE = /^\/(?:robots\.txt|sitemap[\w-]*\.xml|favicon\.ico|(?:site\.)?manifest\.(?:json|webmanifest)|\.well-known\/.+)$|\/(?:swagger(?:-ui)?|redoc|api-docs|openapi)(?:\.(?:json|ya?ml))?(?:\/[^{:]*)?(?:\/?[:*{][^/]*)?$/i;

/** Whether a route is part of a site and no operation of its API: a file of the above, or the page an API's documentation is read on (`GET /docs`, FastAPI's own place for it and what others take after it). */
const servesTheSite = (route: Pick<EndpointFact, 'method' | 'path'>): boolean => SITE_FILE.test(route.path) || (route.method === 'GET' && /\/docs\/?$/i.test(route.path));

/** A path that is only the root: a router's or a controller's own, mounted elsewhere, so it does not say which route it is. */
const UNPLACED = /^\/$/;

/** Whether two normalized paths name one route: equal, or one is the other without the prefix it is mounted under. */
const matches = (a: string, b: string): boolean => a === b || a.endsWith(b) || b.endsWith(a);

/** The paths kept that end the same way: by the segment before, those that end here, and those too long to be kept segment by segment. */
interface Ending<T> {
  before: Map<string, Ending<T>>;
  here: T[];
  longer: Array<{ path: string; item: T }>;
}

/** How many segments of a path, from its last, the paths are kept by: a route has a dozen at most; one made of a hundred thousand slashes is kept by these and held against the paths that share them. */
const SEGMENTS_KEPT = 32;

/**
 * Things kept by their normalized paths, to be found by the paths that
 * name the same route ({@link matches}) without holding each path against
 * every other: four thousand routes and four thousand operations were
 * sixteen million comparisons, three times over, and twenty thousand that
 * all end in an id still were when paths were kept by their last segment
 * alone. Two paths of which one ends with the other share their segments
 * from the last on, so the paths are kept by those, the last first: the
 * ones a path ends with are passed on the way down its own segments, and
 * the ones that end with it are all that is kept below where its segments
 * run out. A path that does not begin with a slash (a route registered
 * without its leading one) can end anywhere in a segment, and is held
 * against all.
 */
class ByPath<T> {
  private readonly all: Array<{ path: string; item: T }> = [];
  private readonly rooted: Ending<T> = { before: new Map(), here: [], longer: [] };
  private readonly unrooted: Array<{ path: string; item: T }> = [];

  /** A rooted path's segments, the last first. */
  private static segments(path: string): string[] {
    return path.slice(1).split('/').reverse();
  }

  add(path: string, item: T): this {
    const kept = { path, item };
    this.all.push(kept);
    if (!path.startsWith('/')) {
      this.unrooted.push(kept);
      return this;
    }
    const segments = ByPath.segments(path);
    let at = this.rooted;
    for (const segment of segments.slice(0, SEGMENTS_KEPT)) {
      let before = at.before.get(segment);
      if (!before) at.before.set(segment, before = { before: new Map(), here: [], longer: [] });
      at = before;
    }
    if (segments.length > SEGMENTS_KEPT) at.longer.push(kept);
    else at.here.push(item);
    return this;
  }

  /** Everything kept under a path that names the same route as this one. */
  matching(path: string): T[] {
    const found: T[] = [];
    if (!path.startsWith('/')) {
      for (const kept of this.all) if (matches(path, kept.path)) found.push(kept.item);
      return found;
    }
    const segments = ByPath.segments(path);
    let at: Ending<T> | undefined = this.rooted;
    for (const segment of segments.slice(0, SEGMENTS_KEPT)) {
      // What ends here is a path this one ends with
      appendAll(found, at.here);
      at = at.before.get(segment);
      if (!at) break;
    }
    if (at && segments.length > SEGMENTS_KEPT) {
      // Longer than the paths are kept by: what shares these segments is held against it whole
      appendAll(found, at.here);
      for (const kept of at.longer) if (matches(path, kept.path)) found.push(kept.item);
    } else if (at) {
      // Everything kept from here on ends with this path, itself included
      const below = [at];
      for (let ending = below.pop(); ending; ending = below.pop()) {
        appendAll(found, ending.here);
        for (const kept of ending.longer) found.push(kept.item);
        for (const before of ending.before.values()) below.push(before);
      }
    }
    for (const kept of this.unrooted) if (matches(path, kept.path)) found.push(kept.item);
    return found;
  }
}

/** Every address a route answers at, as documents are compared by. */
const addressesOf = (route: EndpointFact): string[] => [route.path, ...(route.otherAddresses ?? [])].map(normalizePath);

/** Routes, by every address they answer at. */
function byAddress(routes: readonly EndpointFact[]): ByPath<EndpointFact> {
  const placed = new ByPath<EndpointFact>();
  for (const route of routes) for (const path of addressesOf(route)) placed.add(path, route);
  return placed;
}

/** How many there are of each HTTP method. */
function byMethod(items: ReadonlyArray<{ method: string }>): Map<string, number> {
  const count = new Map<string, number>();
  for (const { method } of items) count.set(method, (count.get(method) ?? 0) + 1);
  return count;
}

/** The package a route is in: the manifest's, or the directory where a language's packages are directories and one manifest holds many. */
const packageDirOf = (route: EndpointFact, ix: FactIndex): string =>
  (packageIsDirectory(ix.files.get(route.loc.file)?.language) ? posix.dirname(route.loc.file) : ix.packageOf(route.loc.file)?.dir ?? '');

/** What is said of documents that have the smaller part of an API's routes: one question, with what they have. */
function describesAPart(documents: readonly string[], have: number, of: number, stale: number): string {
  const one = documents.length === 1;
  const without = stale > 0 ? `, and ${plural(stale, 'operation')} ${one ? 'it documents' : 'they document'} ${stale === 1 ? 'has' : 'have'} no route` : '';
  return `${documents.join(', ')} ${one ? 'describes' : 'describe'} ${counted(have)} of the ${plural(of, 'route')} in code${without}. `
    + `Either ${one ? 'it describes' : 'they describe'} a part of the API and nothing says which, or ${one ? 'it was' : 'they were'} left behind: generate the description from the code, or accept this with the reason.`;
}

/**
 * What is said of an API's description that the code has left: which routes
 * it lacks and which of its operations have none, as one copy to generate
 * again where a framework builds it, as one question where a document written
 * by hand has the smaller part of the API, and route by route otherwise.
 */
function outOfStep(
  documents: readonly string[], builder: string | undefined,
  { undocumented, described, stale }: { undocumented: readonly EndpointFact[]; described: number; stale: ReadonlyArray<{ method: string; path: string }> },
): RuleHit {
  const names = documents.join(', ');
  const one = documents.length === 1;
  // A document written by hand that lacks the larger part of the routes, more of them than a finding lists, describes a part of the API
  // (one client's, a plugin's) or was left behind long ago: which of the two is one question about the document, not a page to write per route
  const ofAPart = !builder && undocumented.length * 2 > described && undocumented.length > ROUTES_LISTED;
  const them = one ? 'it' : 'them';
  const counts = [
    ...(undocumented.length > 0 ? [`${counted(undocumented.length)} of ${counted(described)} routes in code ${undocumented.length === 1 ? 'is' : 'are'} missing from ${builder ? them : names}`] : []),
    ...(stale.length > 0 ? [`${plural(stale.length, 'operation')} ${builder ? (one ? 'it documents' : 'they document') : `documented in ${names}`} ${stale.length === 1 ? 'has' : 'have'} no route`] : []),
  ].join(', and ');
  const copies = one ? `the copy checked in at ${names} is` : `the copies checked in at ${names} are`;
  const message = builder
    ? `${builder} builds this API's description from its routes, and ${copies} out of date: ${counts}. Generate it from the app again and check it in CI, or delete it if nothing reads it.`
    : ofAPart ? describesAPart(documents, described - undocumented.length, described, stale.length) : `${counts}.`;
  return {
    key: documents.join('|'),
    message,
    ...(ofAPart ? { severity: 'low' as const } : {}),
    // A copy the code generates is one file to generate again, and so is the question what a partial document is of; a description written by hand and kept is a page per route
    locations: builder || ofAPart ? documents.map((path) => fileLoc(path)) : [...undocumented.map((e) => e.loc), ...documents.map((path) => fileLoc(path))],
    data: { undocumented: undocumented.slice(0, ROUTES_LISTED).map((e) => `${e.method} ${e.path}`), stale: stale.slice(0, ROUTES_LISTED).map((o) => `${o.method} ${o.path}`) },
  };
}

/**
 * The packages a description is of: those with the route that answers an
 * operation best, the one whose path agrees with it the furthest. A second
 * service of the repository has a route that ends like an operation
 * (`/ping`, where the document says `/server/ping`), and is not described
 * by it when the first one has that operation's own route. Where two have it
 * alike (a proxy passes on some of an API's routes), it is of the one that
 * answers more of the document.
 */
function describedPackages(ops: ReadonlyArray<{ method: string; norm: string }>, code: EndpointFact[], ix: FactIndex): Set<string> {
  const answering: string[][] = [];
  const placed = new ByPath<{ route: EndpointFact; path: string }>();
  for (const route of code) {
    const path = normalizePath(route.path);
    if (!UNPLACED.test(path)) placed.add(path, { route, path });
  }
  for (const op of ops) {
    const agreeing = placed.matching(op.norm)
      .filter(({ route }) => route.method === op.method)
      .map(({ route, path }) => ({ route, agrees: Math.min(op.norm.length, path.length) }));
    const best = largest(agreeing.map((a) => a.agrees));
    answering.push([...new Set(agreeing.filter(({ agrees }) => agrees === best).map(({ route }) => packageDirOf(route, ix)))]);
  }
  const answers = new Map<string, number>();
  for (const packages of answering) for (const dir of packages) answers.set(dir, (answers.get(dir) ?? 0) + 1);
  return new Set(answering.flatMap((packages) => {
    const most = largest(packages.map((dir) => answers.get(dir)!));
    return packages.filter((dir) => answers.get(dir) === most);
  }));
}

/**
 * What builds an API's OpenAPI description from its routes, per route
 * framework: FastAPI itself (it serves the description at /openapi.json
 * unless told not to), the others through a package that is one of the
 * project's dependencies. Where it does, a description checked into the
 * repository is a copy of what the code generates: out of date, it is one
 * file to generate again, not a page to write per route.
 */
const DESCRIPTION_BUILDERS: Readonly<Partial<Record<EndpointFact['framework'], readonly string[]>>> = {
  fastapi: [],
  nestjs: ['@nestjs/swagger'],
  fastify: ['@fastify/swagger'],
  hono: ['@hono/zod-openapi', 'hono-openapi'],
  express: ['tsoa'],
  koa: ['tsoa'],
  django: ['drf-spectacular', 'drf-yasg'],
  flask: ['flask-smorest', 'apiflask', 'flask-openapi3', 'flask-restx', 'spectree'],
};

const FRAMEWORK_NAMES: Readonly<Partial<Record<EndpointFact['framework'], string>>> = { fastapi: 'FastAPI' };

/** A dependency's name as its registry compares it (PEP 503 for Python: `Flask_Smorest` is `flask-smorest`). */
const registryName = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-');

/**
 * What builds the description of these routes from them (`FastAPI`,
 * `@nestjs/swagger`), when one thing does for every route; undefined when
 * any route's description is written by hand.
 */
function descriptionBuilder(routes: EndpointFact[], packages: PackageFact[]): string | undefined {
  const declared = new Set(packages.flatMap((p) => [...Object.keys(p.dependencies), ...Object.keys(p.devDependencies)].map(registryName)));
  const builders = new Set<string>();
  for (const route of routes) {
    const packagesThatBuild = DESCRIPTION_BUILDERS[route.framework];
    if (!packagesThatBuild) return undefined;
    const builder = packagesThatBuild.length === 0 ? FRAMEWORK_NAMES[route.framework] : packagesThatBuild.find((p) => declared.has(registryName(p)));
    if (!builder) return undefined;
    builders.add(builder);
  }
  return builders.size === 1 ? [...builders][0] : undefined;
}

/**
 * The environment variables product code reads that someone deploying it has
 * to provide: not the standard ones of a runtime, and not what the repository
 * sets itself, in the code it ships or the configuration it is built with (a
 * test or a script that sets a variable provides it to no deployment), nor
 * what the program's own help names.
 */
function providedFromOutside(facts: ProjectFacts, ix: FactIndex): EnvVarFact[] {
  const ships = (file: string): boolean => ix.isProduct(file) || ix.role(file) === 'config' || ix.role(file) === 'build';
  const setHere = new Set(facts.envVars.filter((e) => e.sets && ships(e.loc.file)).map((e) => e.name));
  const inHelp = new Set(facts.envVars.filter((e) => e.inHelp && ix.isProduct(e.loc.file)).map((e) => e.name));
  return facts.envVars.filter((e) => !e.sets && ix.isProduct(e.loc.file) && !STANDARD_ENV.test(e.name) && !setHere.has(e.name) && !inHelp.has(e.name));
}

/** The package a path is in, by the path alone: an example is in a package whether or not anything else was read of it. */
function packageByPath(facts: Pick<ProjectFacts, 'packages'>): (file: string) => string {
  const dirs = facts.packages.map((p) => p.dir).filter((dir) => dir !== '').sort((x, y) => y.length - x.length);
  return (file) => dirs.find((dir) => file.startsWith(`${dir}/`)) ?? '';
}

/** The first place each variable is read, by the package that reads it: one entry per variable, not per read. */
function firstReadByPackage(reads: readonly EnvVarFact[], packageDir: (file: string) => string): Map<string, Map<string, EnvVarFact>> {
  const first = new Map<string, Map<string, EnvVarFact>>();
  for (const read of [...reads].sort((x, y) => inTextOrder(x.loc.file, y.loc.file) || x.loc.line - y.loc.line)) {
    const dir = packageDir(read.loc.file);
    const ofPackage = first.get(dir) ?? first.set(dir, new Map()).get(dir)!;
    if (!ofPackage.has(read.name)) ofPackage.set(read.name, read);
  }
  return first;
}

/**
 * What is said of a package's variables that are written down nowhere: held
 * against the examples that speak for it, or, where none does, said once
 * there are three (one or two variables are not yet a configuration to write
 * down).
 */
function notWrittenDown(dir: string, missing: readonly string[], firstRead: ReadonlyMap<string, EnvVarFact>, examples: readonly string[]): RuleHit[] {
  if (missing.length === 0 || (examples.length === 0 && missing.length < 3)) return [];
  const one = missing.length === 1;
  const names = `${missing.slice(0, 20).join(', ')}${missing.length > 20 ? ', …' : ''}`;
  const suffix = dir === '' ? '' : `:${dir}`;
  const message = examples.length === 0
    ? `${plural(missing.length, 'environment variable')} read${dir === '' ? '' : ` in ${dir}`} ${one ? 'is' : 'are'} written down nowhere (no .env example, no document that names ${one ? 'it' : 'them'}): ${names}.`
    : `${plural(missing.length, 'variable')} read in ${dir === '' ? 'code' : dir} ${one ? 'is' : 'are'} in no document and not in ${examples.join(', ')}: ${names}.`;
  return [{
    key: `${examples.length === 0 ? 'no-example' : 'undocumented'}${suffix}`,
    message,
    locations: missing.map((name) => firstRead.get(name)!.loc),
    data: { variables: [...missing] },
  }];
}

/** The settings nothing reads, each with the name the code reads in its place when one is near. */
function namesWithTheirs(settings: readonly UnreadSettingFact[]): string {
  const said = settings.slice(0, 20).map(({ name, instead }) => (instead ? `${name} (the code reads ${listed(instead, 'or')})` : name));
  return `${said.join(', ')}${settings.length > 20 ? ', …' : ''}`;
}

export const docsRules: Rule[] = [
  {
    id: 'docs.missing-readme',
    reads: 'repository',
    title: 'No README at the repository root',
    knownAs: ['README'],
    category: 'documentation',
    severity: 'medium',
    precision: 0.99,
    basis: 'No README file at the repository root',
    rationale: 'The README is where every new contributor and evaluator starts; without it the setup steps and purpose live in people\'s heads.',
    fix: 'Add a README with what the project does, how to run it locally, how to test it and how it is deployed.',
    effort: { baseHours: 2, perOccurrenceHours: 0 },
    check: (facts) => (facts.docs.some((d) => d.kind === 'readme' && !d.path.includes('/')) ? [] : [{ key: 'root', message: 'The repository root has no README.', locations: [fileLoc('README.md')] }]),
  },
  {
    id: 'docs.missing-security-policy',
    reads: 'repository',
    title: 'No security policy',
    knownAs: ['SECURITY.md', 'vulnerability disclosure'],
    category: 'documentation',
    severity: 'low',
    precision: 0.95,
    basis: 'No SECURITY.md at the root, .github/ or docs/, and no root README that links to a security policy or has a security section saying how to report, in a repository with 10+ source files or a published library',
    rationale: 'Researchers who find a vulnerability have no private channel to report it, so reports arrive as public issues or not at all.',
    fix: 'Add SECURITY.md with how to report privately (e.g. GitHub private vulnerability reporting), supported versions and response times.',
    checkYourself: "Where the policy points to the host's private reporting, turn that on in the repository's settings: the file does not.",
    effort: { baseHours: 1, perOccurrenceHours: 0 },
    check: (facts) => (facts.docs.some((d) => d.kind === 'security') || (facts.stats.sourceFiles < 10 && !facts.packages.some((p) => isPublishedLibrary(p, facts))) ? [] : [{ key: 'root', message: 'No SECURITY.md found.', locations: [fileLoc('SECURITY.md')] }]),
  },
  {
    id: 'docs.undocumented-env-vars',
    languages: ['js', 'python', 'go'],
    title: 'Environment variables written down nowhere',
    knownAs: ['.env.example', 'configuration reference'],
    category: 'documentation',
    severity: 'low',
    precision: 0.85,
    basis: 'Names read via process.env, os.environ or Go\'s os.Getenv (through the project\'s own function too, and those a field\'s tag or a flag names) in product code, compared with what the people who configure the project read: the .env example files of the package the code is in (or of one above it), by the variables they give and those their comments explain, and every document, example of a configuration and deployment configuration that names the variable. One entry per variable, at the first place it is read. A variable the repository sets itself (an assignment in shipped code, the environment it gives a process it starts, the env block of a Next.js configuration, a bundler\'s define, the ENV of the image a Dockerfile builds) is nobody\'s to provide, and one the program\'s own help lists beside its flag is written down there. Variables a runtime, a shell, an operating system or a service manager sets are ignored',
    rationale: 'Configuration that is written down nowhere is discovered at runtime, usually as a production incident or a broken local setup.',
    fix: 'Add each variable to the env example, or to the document that lists the configuration, with what it does and whether it is required.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.1 },
    check: (facts, ix) => {
      const reads = providedFromOutside(facts, ix);
      if (reads.length === 0) return [];
      // Named in a document or in a deployment's configuration, wherever in the repository: the project's own account of its configuration
      const packageDir = packageByPath(facts);
      const exampleAt = new Set(facts.docs.filter((d) => d.kind === 'env_example').map((d) => d.path));
      const examples = facts.docs.filter((d) => exampleAt.has(d.path)).map((d) => ({ ...d, dir: packageDir(d.path) }));
      const referenced = new Set(facts.docs.filter((d) => d.kind === 'env_reference' && !exampleAt.has(d.path)).flatMap((d) => d.keys ?? []));
      return [...firstReadByPackage(reads, packageDir)].sort(([x], [y]) => inTextOrder(x, y)).flatMap(([dir, variables]) => {
        // An example speaks for the package it is in and for the packages under it, by the variables it gives and those its comments explain
        const covering = examples.filter((example) => example.dir === '' || dir === example.dir || dir.startsWith(`${example.dir}/`));
        const inExamples = new Set(covering.flatMap((example) => example.keys ?? []));
        // What a field's tag names may be the end of what the program reads: a longer name that ends so is the variable's
        const isWritten = (name: string, read: EnvVarFact): boolean => [inExamples, referenced].some((names) => names.has(name) || (read.endsWith === true && [...names].some((n) => n.endsWith(`_${name}`))));
        const missing = [...variables].filter(([name, read]) => !isWritten(name, read)).map(([name]) => name).sort();
        return notWrittenDown(dir, missing, variables, covering.filter((example) => example.kind === 'env_example').map((example) => example.path));
      });
    },
  },
  {
    id: 'docs.unread-settings',
    reads: 'repository',
    title: 'Settings written down that nothing reads',
    knownAs: ['stale .env.example', 'configuration drift'],
    category: 'documentation',
    severity: 'low',
    precision: 0.85,
    basis: 'Names the .env example files give, taken or commented out, that stand in no other file of the repository but its documents. Not reported where something may read a setting without writing its name: a dependency whose name it begins with (OTEL_, AWS_), a name put together at run time, a field of a configuration class or file in another case, an image built elsewhere that is given the file whole; nor in a repository that expands ${NAME} references of a person\'s own configuration, has submodules, or has code that could not be read',
    rationale: 'Whoever configures the project sets it and nothing happens: what read it is gone, or the code reads it by another name than the one written down. Neither says so.',
    fix: 'Remove each from the example, or write down the name the code reads. A test that compares the two keeps the list true.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.05 },
    check: (facts) => {
      const byExample = new Map<string, UnreadSettingFact[]>();
      for (const setting of facts.unreadSettings) if (!STANDARD_ENV.test(setting.name)) addUnder(byExample, setting.loc.file, setting);
      return [...byExample].map(([file, settings]) => ({
        key: file,
        message: `${plural(settings.length, 'setting')} in ${file} ${settings.length === 1 ? 'is' : 'are'} read by nothing in the repository: ${namesWithTheirs(settings)}.`,
        locations: settings.map((s) => s.loc),
        data: { settings: settings.map((s) => s.name) },
      }));
    },
  },
];

export const devexRules: Rule[] = [
  {
    id: 'devex.no-ci',
    reads: 'repository',
    title: 'No continuous integration',
    knownAs: ['CI/CD pipeline', 'GitHub Actions workflow'],
    category: 'developer_experience',
    severity: 'medium',
    precision: 0.95,
    basis: 'No CI configuration (GitHub Actions, GitLab CI, CircleCI, Azure Pipelines, Bitbucket, Jenkins)',
    rationale: 'Nothing checks a change before it merges, so breakage is found by users or the next developer.',
    fix: 'Add a CI workflow that installs with the lockfile and runs lint, typecheck and tests on every pull request.',
    checkYourself: 'Make the workflow a required check where the repository is hosted: until then a change is merged whatever it says.',
    effort: { baseHours: 3, perOccurrenceHours: 0 },
    check: (facts) => (facts.ci.length === 0 && facts.stats.sourceFiles >= 10 ? [{ key: 'root', message: 'No CI configuration was found.', locations: [fileLoc('.github/workflows')] }] : []),
  },
  {
    id: 'devex.no-tests',
    reads: 'repository',
    title: 'No automated tests',
    knownAs: ['missing tests', 'unit tests'],
    category: 'reliability',
    severity: 'high',
    precision: 0.9,
    basis: 'Zero test files (by path/name conventions) alongside 20+ source files',
    rationale: 'Every change is verified by hand or not at all; refactoring and dependency upgrades become risky enough that they stop happening.',
    fix: 'Start with tests around the most business-critical paths and run them in CI.',
    effort: { baseHours: 8, perOccurrenceHours: 0 },
    check: (facts) => (facts.stats.testFiles === 0 && facts.stats.sourceFiles >= 20 ? [{ key: 'root', message: `${facts.stats.sourceFiles} source files and no test files.`, locations: [fileLoc('.')] }] : []),
  },
  {
    id: 'devex.ci-skips-tests',
    reads: 'repository',
    title: 'CI does not run the tests',
    knownAs: ['tests not run in CI'],
    category: 'reliability',
    severity: 'medium',
    precision: 0.75,
    basis: 'No CI step (including package scripts it calls) runs a test command while test files exist',
    rationale: 'Tests that CI does not run rot: they break silently and stop protecting anything.',
    fix: 'Run the test suite in CI on every pull request and make it a required check.',
    checkYourself: 'Make the tests a required check where the repository is hosted: until then a change is merged whatever they say.',
    effort: { baseHours: 1, perOccurrenceHours: 0 },
    check: (facts, ix) => (facts.ci.length > 0 && facts.stats.testFiles > 0 && !facts.ci.some((c) => c.runsTests)
      ? [{ key: 'root', message: (facts.ci.length === 1 ? '1 CI file, and it runs no tests.' : `${facts.ci.length} CI files, none runs tests.`), locations: facts.ci.map((c) => wholeFile(c.path, ix.files.get(c.path)?.lines)) }] : []),
  },
];

export const dataRules: Rule[] = [
  {
    id: 'data.object-reconstruction-drops-fields',
    languages: ['js'],
    title: 'Object copies that omit fields of their type',
    knownAs: ['lost field', 'incomplete mapping'],
    category: 'data',
    severity: 'medium',
    precision: 0.75,
    basis: 'AST: an object is written where its type is said (a variable\'s, or what a function says it returns) and the shape of that type is known in the file; at least three and at least 60% of its explicit properties copy matching properties from one locally inferred value of the same type, while one or more named fields of that type are omitted. Spreads, imported/unresolved types and unknown source types are excluded.',
    rationale: 'A field-by-field copy repeats the field list that existed when it was written. If the type has an optional setting, the copy can still compile while dropping that value when the reconstructed object is used to replace or update the source record.',
    fix: 'Start from the source with an object spread, then override only the fields that the update owns (for example, { ...base, language, frameworks, updatedAt }). If a smaller object is intentional, give it a narrower type rather than the source record type.',
    checkYourself: 'Look at what is stored today: what was saved without its fields stays without them.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.5 },
    check: (facts, ix) => (facts.objectReconstructions ?? [])
      .filter((item) => ix.isProduct(item.loc.file))
      .map((item) => ({
        key: `${item.loc.file}:${item.loc.line}:${item.typeName}:${item.source}`,
        message: `A ${item.typeName} is rebuilt from ${item.source} field by field in ${item.loc.file}, but omits ${item.omittedFields.join(', ')}. If this object replaces or updates the source record, those fields are lost.`,
        locations: [item.loc],
        data: { type: item.typeName, source: item.source, copied_fields: item.copiedFields, omitted_fields: item.omittedFields },
      })),
  },
  {
    id: 'data.failed-read-saved-over',
    languages: ['js', 'python'],
    title: 'Data that a failed read would erase',
    knownAs: ['data loss', 'overwritten data'],
    category: 'data',
    severity: 'medium',
    precision: 0.75,
    basis: 'AST: a file (open, pathlib, readFile, readJson, np.load, pd.read_*) or a store (an awaited `get`, or `get` of what is named a store or a client) is read under a catch or except that answers with an empty value (an empty list, record, map or set, a record of empty fields, or what is named a default) or leaves empty what began so, and a value made of the answer is written back to the same path or key: in the same function, through what the object keeps when a method adds to it, or by a function of the same file that is handed it. Not counted: a handler that catches only an absence (FileNotFoundError), asks which failure it was (ENOENT, errno), rethrows, exits or keeps the old file aside; a value nothing is done without (`if not data: return`); and what is named a cache, a checkpoint, a lock or a temporary file, which is made again',
    rationale: 'A read fails for more reasons than absence: no permission for a moment, a connection reset, a file cut short or edited by hand with one comma too many. Taken for "nothing there yet", the next save writes only what is new, and everything recorded before is gone without an error.',
    fix: 'Begin empty only when there is nothing there (FileNotFoundError, ENOENT, a key that does not exist), and let any other failure stop the save: raise it, or keep the unreadable file aside under another name first. Write to a temporary file and rename it into place, so that a write cut short leaves no file that cannot be read.',
    checkYourself: 'Look at what is stored today: what a failed read has already saved over does not come back by itself.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.5 },
    check: (facts, ix) => (facts.savedOver ?? [])
      .filter((item) => ix.isProduct(item.read.file))
      .map((item) => ({
        key: `${item.read.file}:${item.readIn ?? ''}:${item.place}`,
        message: `${item.read.file} reads ${item.place}${item.readIn ? ` in ${item.readIn}` : ''} and, when that fails, goes on as if nothing were there; ${item.writeIn && item.writeIn !== item.readIn ? `${item.writeIn} then` : 'it then'} writes what it made of that over it (line ${item.write.line}). A read that fails once erases what was recorded.`,
        locations: [item.read],
        data: { place: item.place, kind: item.kind, ...(item.readIn ? { read_in: item.readIn } : {}), ...(item.writeIn ? { written_in: item.writeIn } : {}), written_at: `${item.write.file}:${item.write.line}` },
      })),
  },
  {
    id: 'data.destructive-migration',
    reads: 'repository',
    title: 'Destructive schema migrations',
    knownAs: ['data loss', 'DROP TABLE', 'DROP COLUMN'],
    category: 'data',
    severity: 'low',
    precision: 0.9,
    basis: `Migration files containing DROP TABLE, DROP COLUMN or TRUNCATE; with git history, only those added in the ${plural(RECENT_MIGRATION_DAYS, 'day')} before HEAD (an older one has been applied already, and there is nothing left to decide)`,
    rationale: 'Destructive migrations are irreversible: once applied, rollback means restoring from backup, and code still reading the column fails during a rolling deploy.',
    fix: 'Use expand/contract: stop reading the column in one release, drop it in a later one, and confirm a restorable backup before applying.',
    checkYourself: 'Where the migration has already run, bring back what it deleted from a backup: changing the migration restores nothing.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.5 },
    check: (facts) => facts.migrations.filter((m) => m.destructive.length > 0 && !appliedLongAgo(facts, m.path)).map((m) => ({
      key: m.path,
      message: `${m.path}: ${m.destructive.map((d) => d.statement).slice(0, 3).join('; ')}.`,
      locations: m.destructive.map((d) => ({ file: m.path, line: d.line, column: 1 })),
    })),
  },
];

/**
 * The components whose markup was not read: of a Vue, a Svelte or an Astro
 * component only the script is, so a rule that reads markup did not judge
 * them, and says so.
 */
function componentMarkup(facts: ProjectFacts, ix: FactIndex): NotAssessed | undefined {
  const files = facts.files.filter((f) => f.codeLines !== undefined && ix.isProduct(f.path)).map((f) => f.path).sort();
  return files.length > 0 ? { files, reason: 'the markup of a Vue, Svelte or Astro component is not read, only its script' } : undefined;
}

export const uxRules: Rule[] = [
  {
    id: 'ux.image-without-alt',
    languages: ['js'],
    notAssessed: componentMarkup,
    title: 'Images without alternative text',
    knownAs: ['alt text', 'screen reader', 'WCAG 1.1.1'],
    category: 'accessibility',
    severity: 'medium',
    precision: 0.9,
    basis: 'JSX <img> without an alt attribute (elements with spread props excluded)',
    rationale: 'Screen-reader users get the file name or nothing; this fails WCAG 2.2 SC 1.1.1.',
    fix: 'Add alt text that describes the image, or alt="" for purely decorative images.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.1 },
    check: (facts, ix) => perFile(facts.accessibility.filter((a) => a.kind === 'img_without_alt' && ix.isProduct(a.loc.file)), (file, l) => `${plural(l.length, 'image')} in ${file} ${l.length === 1 ? 'has' : 'have'} no alt attribute.`),
  },
  {
    id: 'ux.click-handler-not-keyboard-accessible',
    languages: ['js'],
    notAssessed: componentMarkup,
    title: 'Clickable elements that keyboards cannot reach',
    knownAs: ['keyboard accessibility', 'WCAG 2.1.1'],
    category: 'accessibility',
    severity: 'medium',
    precision: 0.85,
    basis: 'JSX non-interactive element (div, span, li, …) with onClick and no role or keyboard handler (a handler that only stops or prevents the event is a guard, not a control)',
    rationale: 'Keyboard and switch users cannot activate these controls (WCAG 2.2 SC 2.1.1), and screen readers do not announce them as actionable.',
    fix: 'Use a <button> (or <a> for navigation); if that is impossible, add role, tabIndex={0} and an onKeyDown handler for Enter/Space.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.25 },
    check: (facts, ix) => perFile(facts.accessibility.filter((a) => a.kind === 'click_on_non_interactive' && ix.isProduct(a.loc.file)), (file, l) => `${l.length} clickable ${[...new Set(l.map((a) => `<${a.element}>`))].join('/')} ${l.length === 1 ? 'element' : 'elements'} in ${file} ${l.length === 1 ? 'lacks' : 'lack'} keyboard support.`),
  },
  {
    id: 'ux.anchor-without-href',
    languages: ['js'],
    notAssessed: componentMarkup,
    title: 'Links without a destination',
    knownAs: ['link without href', 'WCAG 2.1.1'],
    category: 'accessibility',
    severity: 'low',
    precision: 0.8,
    basis: 'JSX <a> without href (elements with spread props excluded)',
    rationale: 'An anchor without href is not focusable and not announced as a link; it is usually a button in disguise.',
    fix: 'Give it an href, or use a <button> for actions.',
    effort: { baseHours: 0.25, perOccurrenceHours: 0.1 },
    check: (facts, ix) => perFile(facts.accessibility.filter((a) => a.kind === 'anchor_without_href' && ix.isProduct(a.loc.file)), (file, l) => `${l.length} <a> ${l.length === 1 ? 'element' : 'elements'} in ${file} ${l.length === 1 ? 'has' : 'have'} no href.`),
  },
];

const WRITES = ['POST', 'PUT', 'PATCH'];

/** The writes whose handler takes a body that nothing checks (`no`), or that something nobody could read may (`unknown`). */
function writesLeftToCheck(facts: ProjectFacts, ix: FactIndex, checked: Exclude<Answer, 'yes'>): Array<EndpointFact & { answeredAt: FactLocation }> {
  return facts.endpoints.flatMap((e) => {
    const answeredAt = e.handlerLoc ?? e.loc;
    if (!WRITES.some((method) => answers(e, method)) || e.readsBody !== 'present' || !ix.isProduct(answeredAt.file)) return [];
    return bodyChecked(e, ix) === checked ? [{ ...e, answeredAt }] : [];
  });
}

/** The files with writes whose bodies something nobody read may check: nothing is said of them. */
function writesNotKnown(facts: ProjectFacts, ix: FactIndex): NotAssessed | undefined {
  const files = [...new Set(writesLeftToCheck(facts, ix, 'unknown').map((e) => e.answeredAt.file))].sort();
  return files.length > 0 ? { files, reason: `something a request passes before the handler could not be read (a package ${PRODUCT.name} does not know, a router nothing here mounts, or what is decided when the code runs), so whether it checks the body is not known` } : undefined;
}

/**
 * The handlers that take a write's body without checking it, each once and
 * where it is written: a route registered in one module and answered in
 * another (a Django view) is reported at the view, and a handler several
 * routes lead to is one thing to fix.
 */
function uncheckedWrites(facts: ProjectFacts, ix: FactIndex): Array<EndpointFact & { alsoAt: number }> {
  const byHandler = new Map<string, EndpointFact & { alsoAt: number }>();
  for (const { answeredAt: loc, ...e } of writesLeftToCheck(facts, ix, 'no')) {
    // By the function that answers, where the code names one; or by where a view of another module is
    const key = e.handlerLoc ? `${loc.file}:${loc.line}` : e.handler?.startsWith(`${loc.file}#`) ? e.handler : e.id;
    const seen = byHandler.get(key);
    if (seen) seen.alsoAt++;
    else byHandler.set(key, { ...e, loc, alsoAt: 0 });
  }
  return [...byHandler.values()];
}

/** How a body is declared and checked, in the terms of each framework the rule's languages have. */
const BODY_CHECK: Readonly<Partial<Record<EndpointFact['framework'], string>>> & { unknown: string } = {
  fastify: 'in Fastify, a `schema` on the route',
  express: 'in Express, a schema (zod, valibot) the handler or a middleware parses the body with',
  koa: 'in Koa, a schema (zod, valibot) the handler or a middleware parses the body with',
  hono: 'in Hono, a validator on the route (`zValidator`)',
  nextjs: 'in Next.js, a schema (zod, valibot) the handler parses the body with before it uses it',
  nuxt: 'in Nuxt, `readValidatedBody` with a schema\'s check in place of `readBody`',
  astro: 'in Astro, a schema (zod, valibot) the endpoint parses the body with before it uses it',
  remix: 'in Remix and React Router, a schema (zod, valibot) the action parses the form or the body with before it uses it',
  sveltekit: 'in SvelteKit, a schema (zod, valibot) the endpoint or the form action parses the body with before it uses it',
  'solid-start': 'in SolidStart, a schema (zod, valibot) the route parses the body with before it uses it',
  nestjs: 'in NestJS, a DTO class with `ValidationPipe`',
  flask: 'in Flask, a schema (marshmallow, pydantic) or a form that is validated before its values are used',
  fastapi: 'in FastAPI, a pydantic model as the parameter the body is read into',
  django: 'in Django, a form, or a REST framework serializer, made of the body and asked `is_valid()` before its values are used',
  starlette: 'in Starlette, a pydantic model the handler makes of the body before it uses it',
  aiohttp: 'in aiohttp, a pydantic model the handler makes of the body before it uses it',
  tornado: 'in Tornado, a pydantic model the handler makes of the body before it uses it',
  falcon: 'in Falcon, a JSON schema on the responder (`jsonschema.validate`) or a pydantic model it makes of the media',
  unknown: 'a schema the handler parses the body with before it uses it',
};

/** What to do about the handlers reported, in the terms of the frameworks they are written with. */
function howToCheckABody(reported: readonly EndpointFact[]): string {
  const frameworks = [...new Set(reported.map((e) => e.framework))].sort();
  const ways = new Set(frameworks.map((framework) => BODY_CHECK[framework] ?? BODY_CHECK.unknown));
  return `Declare what each body may hold and refuse a request that does not fit: ${[...ways].join('; ')}. Take only the fields the handler means to accept.`;
}

export const apiRules: Rule[] = [
  {
    id: 'api.mutating-endpoint-without-validation',
    languages: BODY_CHECKS_READ,
    // Concludes from the routes the project registers: where its framework's routes are not read, it is said not to have run
    needs: ['code.routes'],
    title: 'Write endpoints without input validation',
    knownAs: ['input validation', 'request schema', 'mass assignment'],
    category: 'security',
    severity: 'medium',
    precision: 0.55,
    basis: 'Route that answers POST, PUT or PATCH (registered for one of them, or for every method) whose handler takes something from the request body (asking whether a field is there, or is a value the code names, takes nothing), with no schema option, nothing a request passes before the handler that checks the body, and nothing in the handler that says what the body, or what it took from it, may be: a parse/validate call, a function named for checking handed one of them, a test of its kind (typeof, instanceof, Array.isArray, a typed getter), a yes-or-no question about it (isEmail); a conversion that refuses nothing (parseInt, String) is not a check. A check in a function of the project the handler hands the body to counts, one call from the handler (TypeScript and JavaScript); further than that, and in a library, validation is not traced. What a request passes first is read as the framework runs it (TypeScript and JavaScript): the route\'s own middleware and hooks, those of its router and of every router and application it is mounted on that are registered before it, under a path that is its own, a plugin\'s and its parents\' hooks in Fastify, and in NestJS the pipes, guards and interceptors of the application, the controller, the method and the parameter, where a ValidationPipe checks a body declared as a class and lets one declared as an interface or a type through. A function of the project counts for what its code does with the body, a package\'s for what the package is for; a name says nothing. Where one of them cannot be read, the route is not reported and its file is said not to have been judged. A handler is read and reported where it is written, in the file that registers its route or in another: a function, a method of a class or of an object a module keeps, or a function in the hands of one that wraps it; one the code does not lead to is not read. A route named by its file\'s place (Next.js, Nuxt, Astro, Remix, React Router, SvelteKit, SolidStart) is read with the whole of its module, and a handler the module passes on from another where that one writes it. Python: the handler takes values from the body (JSON, a form, uploaded files, or bytes it parses; bytes only passed on or signed are not read) and neither its signature (a model, Form, File or UploadFile parameter) nor its code (a schema\'s validate or load, a model made of it whose refusal is caught, a decorator that names a schema or a validation, a form or a serializer asked whether it is valid, a function named for checking or for a yes or no (is_zipfile), isinstance or compare_digest, on the body or on what it takes from it) refuses a body that does not fit. A handler several routes lead to is reported once. Django: a view is read where it is written, whichever module registers its route; the create and update handlers of the framework\'s own classes check the body against the form or the serializer the class declares',
    notAssessed: writesNotKnown,
    rationale: 'Unvalidated bodies reach business logic and the database with unexpected types and fields (mass assignment, type confusion, crashes).',
    fix: 'Declare a request schema on the route (Fastify `schema`, zod/valibot middleware, Nest DTO + ValidationPipe, pydantic model) and reject unknown fields.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.5 },
    check: (facts, ix) => {
      const unchecked = uncheckedWrites(facts, ix);
      const fix = howToCheckABody(unchecked);
      return perFile(
        unchecked,
        (file, l) => `${plural(l.length, 'write endpoint')} in ${file} ${l.length === 1 ? 'has' : 'have'} no visible validation: ${l.slice(0, 6).map((e) => `${routeName(e)}${e.alsoAt > 0 ? ` (and ${plural(e.alsoAt, 'other route')} it answers)` : ''}`).join(', ')}${l.length > 6 ? ', …' : ''}.`,
        () => ({ fix }),
      );
    },
  },
  {
    id: 'api.duplicate-route',
    languages: ['js', 'python', 'go'],
    // Concludes from the routes the project registers: where its framework's routes are not read, it is said not to have run
    needs: ['code.routes'],
    title: 'Same route registered twice',
    knownAs: ['route conflict', 'shadowed route'],
    category: 'reliability',
    severity: 'medium',
    precision: 0.9,
    basis: 'Identical method + path registered more than once on the same application, router, controller or list of URL patterns in a file; where a path is a reading of a regular expression, the same expression too, and where the code gives a route a version, the same version, and what else it asks of a request (a host, a header, a query: Go\'s Gorilla); not one in each arm of a condition, of which one runs, nor, on a router a whole Go program shares, one in each of two functions',
    rationale: 'Depending on the framework the second registration throws at startup (Fastify, Go\'s net/http, Gin) or never runs because the first one answers (Express, Koa, Hono, Django), so one handler is dead code that looks live.',
    fix: 'Remove or merge the duplicate registration.',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.25 },
    check: (facts, ix) => {
      // Two routers that each answer `/` are mounted apart: a route is registered twice only on the same one
      const seen = new Map<string, Map<string, EndpointFact[]>>();
      for (const e of facts.endpoints.filter((x) => ix.isProduct(x.loc.file))) {
        const k = `${e.loc.file}|${e.method}|${e.path}`;
        const on = seen.get(k) ?? seen.set(k, new Map()).get(k)!;
        // Two regular expressions that read as one path are one route only when they are the same expression
        // nor are two versions of one path, nor what two arms of a condition register: one of them runs
        const where = `${e.router ?? ''}|${e.arm ?? ''}|${e.pattern ?? ''}|${e.version ?? ''}|${e.asksMore ?? ''}`;
        addUnder(on, where, e);
      }
      return [...seen].flatMap(([key, on]) => {
        const twice = [...on.values()].filter((l) => l.length > 1).flat();
        return twice.length === 0 ? [] : [{ key, message: `${routeName(twice[0]!)} is registered ${twice.length} times in ${twice[0]!.loc.file}.`, locations: twice.map((e) => e.loc) }];
      });
    },
  },
  {
    id: 'api.spec-drift',
    languages: ['js', 'python', 'go'],
    // Concludes from the routes the project registers: where its framework's routes are not read, it is said not to have run
    needs: ['code.routes'],
    title: 'API description out of sync with the code',
    knownAs: ['OpenAPI drift', 'Swagger', 'API contract'],
    category: 'documentation',
    severity: 'medium',
    precision: 0.7,
    basis: 'Routes registered in code compared with operations in the OpenAPI/Swagger documents in the repository (paths normalized, a route at every address its router is mounted at as far as the code says one, prefix differences beyond that tolerated by suffix match; files a site serves by a fixed name, such as robots.txt, sitemap.xml and .well-known/*, and the description itself with the pages that show it (/openapi.json, /swagger/*), are not API operations; a route the code keeps out of the description is not missing from it; a path that is only `/` is a router\'s whose mount path could not be read, and is not compared; a document none of whose operations is a route in code describes another API, or routes the analysis does not read, and is not compared; routes a tool wrote from the description answer it; in a repository of several packages, which in Go are directories, it describes those whose routes answer its operations best, and another service\'s routes are not missing from it). Where the routes\' framework builds the description from them (FastAPI, or @nestjs/swagger, @fastify/swagger, @hono/zod-openapi, hono-openapi, tsoa, drf-spectacular, drf-yasg, flask-smorest, APIFlask, flask-openapi3, Flask-RESTX or SpecTree as a dependency), a document out of date is one copy to generate again, not a page to write per route. A document written by hand that lacks the larger part of the routes, more than 50 of them, is one question (a description of part of the API, or one left behind), at low severity, and not a finding per route',
    rationale: 'Clients, SDK generators and API gateways rely on the description; undocumented routes are unusable or untested by consumers, and documented-but-removed routes break them.',
    fix: 'Generate the OpenAPI document from the code and check it in CI: from the routes\' schemas (@fastify/swagger or zod-to-openapi in TypeScript, huma in Go), or from comments beside the handlers (swaggo/swag in Go).',
    effort: { baseHours: 2, perOccurrenceHours: 0.25 },
    // Routes may be registered in source that was not read: an operation without a route in the code that was is not said to have none
    notAssessed: (facts) => {
      const unread = unreadSource(facts);
      return unread.length > 0 && facts.apiSpecs.length > 0
        ? { files: facts.apiSpecs.map((s) => s.path).sort(), reason: `routes may be registered in source files that were not read (${byLanguage(unread)}), so an operation they describe is not said to have no route` }
        : undefined;
    },
    check: (facts, ix) => {
      // A server a tool wrote from the description answers it: nothing is said of its routes, and they are the ones described
      const routes = [...facts.endpoints.filter((e) => ix.isProduct(e.loc.file)), ...facts.generatedEndpoints ?? []];
      // A route registered for every method, and one of the site's own, answers what a description says of its path; neither is an operation to document
      const code = routes.filter((e) => e.method !== 'ALL' && !servesTheSite(e));
      const routesByPath = byAddress(routes);
      const isRoute = (o: { method: string; norm: string }): boolean => routesByPath.matching(o.norm).some((e) => answers(e, o.method));
      // Each document is compared only when it describes this code: at least one of its operations is a route here
      const specs = facts.apiSpecs
        .map((s) => ({ path: s.path, ops: s.operations.map((o) => ({ ...o, norm: normalizePath(o.path) })) }))
        .filter((s) => s.ops.some(isRoute));
      if (specs.length === 0) return [];
      const ops = specs.flatMap((s) => s.ops);
      // A route the code keeps out of the description is not missing from it, nor is one whose path does not say where it is
      const packages = describedPackages(ops, code, ix);
      const described = code.filter((e) => packages.has(packageDirOf(e, ix)) && !e.hidden && !UNPLACED.test(normalizePath(e.path)) && ix.isProduct(e.loc.file));
      const opsByPath = new ByPath<{ method: string }>();
      for (const o of ops) opsByPath.add(o.norm, o);
      // What answers GET answers HEAD: a route that says so itself is described with it
      const undocumented = described.filter((e) => !addressesOf(e).some((path) => opsByPath.matching(path).some((o) => o.method === e.method || (e.method === 'HEAD' && o.method === 'GET'))));
      // Such a route may answer a documented operation: only operations they are too few to answer are without a route
      const noRouteSeen = ops.filter((o) => !isRoute(o));
      const withoutRoute = byMethod(noRouteSeen);
      const unplaced = byMethod(code.filter((e) => UNPLACED.test(normalizePath(e.path))));
      const stale = unreadSource(facts).length > 0 ? [] : noRouteSeen.filter((o) => (withoutRoute.get(o.method) ?? 0) > (unplaced.get(o.method) ?? 0));
      if (undocumented.length === 0 && stale.length === 0) return [];
      const builder = descriptionBuilder(code.filter((e) => packages.has(packageDirOf(e, ix))), facts.packages);
      return [outOfStep(specs.map((s) => s.path), builder, { undocumented, described: described.length, stale })];
    },
  },
];

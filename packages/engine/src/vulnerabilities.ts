/**
 * Known vulnerabilities of what a project installs.
 *
 * The lockfiles say which version of each package is installed
 * (`lockedPackages`); an advisory database says which versions are known to
 * be vulnerable. Asking it means sending the names and versions of a
 * project's dependencies to a third party, so nothing here runs unless an
 * analysis asks for it, and the names a project keeps to itself (a scope its
 * `.npmrc` sends to another registry than the public one, the modules its
 * builds take as private with `GOPRIVATE`) are never sent.
 *
 * The database is OSV (osv.dev), which gathers the GitHub Advisory Database,
 * PyPA's and others under one schema. Only the request to it is the network:
 * a source is anything that answers `lookup`, which is what tests replace.
 */

import { posix } from 'node:path';
import { addUnder, appendAll, firstVersionOutside, inVersionRanges, plural, inTextOrder } from '@recurrsive/core';
import type { AdvisoryFact, BroughtBy, HeldBy, LockedPackageFact, PackageFact, VersionRange, VulnerabilityLookup } from '@recurrsive/core';
import { frameworkOfPackage } from './extract/frameworks.js';
import { packageManagerOf, whyInstalled, type Declared } from './extract/lockfiles.js';
import { fitsPattern } from './inventory.js';

/** Something that knows which installed package versions have known vulnerabilities. */
export interface AdvisorySource {
  /** The database's name, as the analysis says where its findings come from. */
  name: string;
  /** The advisories of these package versions. Throws when it cannot answer for all of them. */
  lookup(packages: readonly LockedPackageFact[]): Promise<AdvisoryFact[]>;
}

const OSV = 'https://api.osv.dev';
/** OSV answers for at most this many packages in one request. */
const BATCH = 1000;
/** Advisories read in full in one analysis; more than this is not a list anyone works through, and the lookup says it stopped. */
const MAX_ADVISORIES = 2000;
const REQUEST_MS = 20_000;
const AT_ONCE = 12;
/** Pages of one answer followed before the lookup says the source does not finish. */
const MAX_PAGES = 20;

const ECOSYSTEM: Record<string, string> = { npm: 'npm', pypi: 'PyPI', go: 'Go' };
const SEVERITY: Record<string, AdvisoryFact['severity']> = { CRITICAL: 'critical', HIGH: 'high', MODERATE: 'medium', MEDIUM: 'medium', LOW: 'low' };

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * The versions of a package an advisory says are affected, as spans. An
 * advisory lists, for each line of releases, where the fault came in and
 * where it went out (`introduced`, then `fixed` or `last_affected`); a span
 * with neither end is still open. Ranges over git commits are not versions.
 */
function rangesOf(vuln: Json, pkg: LockedPackageFact): VersionRange[] {
  const spans: VersionRange[] = [];
  for (const affected of list(vuln['affected'])) {
    if (!isObject(affected) || !isObject(affected['package'])) continue;
    if (text(affected['package']['ecosystem']) !== ECOSYSTEM[pkg.ecosystem] || text(affected['package']['name']).toLowerCase() !== pkg.name.toLowerCase()) continue;
    for (const range of list(affected['ranges'])) {
      if (!isObject(range) || text(range['type']) === 'GIT') continue;
      let open: string | undefined;
      for (const event of list(range['events'])) {
        if (!isObject(event)) continue;
        if (typeof event['introduced'] === 'string') {
          if (open !== undefined) spans.push({ introduced: open });
          open = event['introduced'];
        } else if (open !== undefined && typeof event['fixed'] === 'string') {
          spans.push({ introduced: open, fixed: event['fixed'] });
          open = undefined;
        } else if (open !== undefined && typeof event['last_affected'] === 'string') {
          spans.push({ introduced: open, lastAffected: event['last_affected'] });
          open = undefined;
        }
      }
      if (open !== undefined) spans.push({ introduced: open });
    }
  }
  return spans;
}

/** The parts of a package an advisory says are at fault, by the path they are imported by: Go's database names the packages of a module. */
function partsOf(vuln: Json, pkg: LockedPackageFact): string[] {
  const its = list(vuln['affected']).filter((a): a is Json => isObject(a) && isObject(a['package']) && text(a['package']['name']) === pkg.name);
  const named = its.map((a) => (isObject(a['ecosystem_specific']) ? list(a['ecosystem_specific']['imports']).map((i) => (isObject(i) ? text(i['path']) : '')).filter(Boolean) : []));
  // One entry that names none says it of the whole
  return named.length > 0 && named.every((paths) => paths.length > 0) ? [...new Set(named.flat())].sort() : [];
}

/** An advisory of the database as a fact about one installed package version. */
function advisoryOf(vuln: Json, pkg: LockedPackageFact): AdvisoryFact {
  const id = text(vuln['id']);
  const severity = isObject(vuln['database_specific']) ? SEVERITY[text(vuln['database_specific']['severity']).toUpperCase()] : undefined;
  const ranges = rangesOf(vuln, pkg);
  const parts = partsOf(vuln, pkg);
  // the fix of the line of releases installed: the fix for 2.x says nothing to someone on 3.x
  const fixedIn = ranges.find((r) => r.fixed !== undefined && inVersionRanges(pkg.version, [r]))?.fixed;
  // the summary, or the first sentence of the details when the advisory has none
  const summary = text(vuln['summary']) || text(vuln['details']).split(/(?<=\.)\s|\n/)[0]!.slice(0, 200) || 'No summary given';
  return {
    id,
    aliases: list(vuln['aliases']).filter((a): a is string => typeof a === 'string').sort(),
    ecosystem: pkg.ecosystem, package: pkg.name, version: pkg.version,
    summary: summary.trim().replace(/\.$/, ''),
    ...(severity ? { severity } : {}),
    ...(fixedIn ? { fixedIn } : {}),
    ...(ranges.length > 0 ? { ranges } : {}),
    ...(parts.length > 0 ? { parts } : {}),
    url: `https://osv.dev/vulnerability/${encodeURIComponent(id)}`,
  };
}

/**
 * One advisory for each vulnerability of a package version. Databases name
 * the same vulnerability more than once (GitHub's GHSA-… and PyPA's PYSEC-…
 * for one CVE), each listing the others as aliases: of those that name each
 * other, the one that states a severity is kept, and takes the others' names.
 */
export function withoutDuplicates(advisories: readonly AdvisoryFact[]): AdvisoryFact[] {
  const kept: AdvisoryFact[] = [];
  for (const advisory of advisories) {
    const names = new Set([advisory.id, ...advisory.aliases]);
    const same = kept.findIndex((k) => k.package === advisory.package && k.version === advisory.version && k.ecosystem === advisory.ecosystem
      && (names.has(k.id) || k.aliases.some((alias) => names.has(alias))));
    if (same < 0) {
      kept.push(advisory);
      continue;
    }
    const [first, second] = kept[same]!.severity || !advisory.severity ? [kept[same]!, advisory] : [advisory, kept[same]!];
    kept[same] = {
      ...first,
      aliases: [...new Set([...first.aliases, second.id, ...second.aliases])].filter((name) => name !== first.id).sort(),
      ...(first.fixedIn ?? second.fixedIn ? { fixedIn: first.fixedIn ?? second.fixedIn } : {}),
      ...(first.ranges ?? second.ranges ? { ranges: first.ranges ?? second.ranges } : {}),
      // One database says where the fault is, another only that there is one
      ...(first.parts ?? second.parts ? { parts: first.parts ?? second.parts } : {}),
    };
  }
  return kept;
}

/** Run `work` over `items`, a few at a time, keeping their order. */
async function inTurns<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i]!);
    }
  }));
  return out;
}

/** OSV, asked over HTTPS. `request` is the network: `fetch` unless a test gives another. */
export function osvSource(request: typeof fetch = fetch): AdvisorySource {
  const ask = async (path: string, body?: unknown): Promise<Json> => {
    const response = await request(`${OSV}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      signal: AbortSignal.timeout(REQUEST_MS),
    });
    if (!response.ok) throw new Error(`osv.dev answered ${response.status}`);
    const answer: unknown = await response.json();
    if (!isObject(answer)) throw new Error('osv.dev answered with something that is not an advisory record');
    return answer;
  };
  return {
    name: 'osv.dev',
    async lookup(packages) {
      // Which advisories name each package version: ids only, in batches. An answer too long for one page
      // says so for the packages it cut short, which are asked again from where it stopped.
      const named: string[][] = packages.map(() => []);
      let open = packages.map((_, i) => ({ i, token: undefined as string | undefined }));
      for (let page = 0; open.length > 0; page++) {
        if (page >= MAX_PAGES) throw new Error(`osv.dev kept answering in part after ${MAX_PAGES} pages`);
        const batches = Array.from({ length: Math.ceil(open.length / BATCH) }, (_, n) => open.slice(n * BATCH, (n + 1) * BATCH));
        // the batches of one page do not depend on each other: asked together, a few at a time
        const answers = await inTurns(batches, (part) => ask('/v1/querybatch', {
          queries: part.map(({ i, token }) => ({
            package: { name: packages[i]!.name, ecosystem: ECOSYSTEM[packages[i]!.ecosystem] }, version: packages[i]!.version, ...(token ? { page_token: token } : {}),
          })),
        }));
        const more: typeof open = [];
        answers.forEach((answer, n) => {
          const part = batches[n]!;
          const results = list(answer['results']);
          if (results.length !== part.length) throw new Error('osv.dev answered for fewer packages than it was asked about');
          results.forEach((result, at) => {
            if (!isObject(result)) return;
            appendAll(named[part[at]!.i]!, list(result['vulns']).flatMap((v) => (isObject(v) && typeof v['id'] === 'string' ? [v['id']] : [])));
            const next = text(result['next_page_token']);
            if (next) more.push({ i: part[at]!.i, token: next });
          });
        });
        open = more;
      }
      const ids = [...new Set(named.flat())].sort();
      if (ids.length > MAX_ADVISORIES) throw new Error(`${ids.length} advisories name these packages, more than the ${MAX_ADVISORIES} one analysis reads`);
      // What each advisory says, once each
      const read = new Map<string, Json>();
      (await inTurns(ids, (id) => ask(`/v1/vulns/${encodeURIComponent(id)}`))).forEach((vuln, i) => read.set(ids[i]!, vuln));
      return packages.flatMap((pkg, i) => named[i]!.map((id) => advisoryOf(read.get(id)!, pkg)));
    },
  };
}

/** How one package version is named, in the lookup and by the rule that reads it. */
const keyOf = (p: { ecosystem: string; package?: string; name?: string; version: string }): string => `${p.ecosystem}:${p.package ?? p.name}@${p.version}`;

/** Times a named fix that has vulnerabilities of its own is followed to the next one. */
const REMEDY_ROUNDS = 3;

/**
 * The version to go to, for each vulnerable package version: the first that
 * lies outside what every one of its advisories says is affected. The
 * advisories of the installed version say nothing of faults that came in
 * later, so the version found is asked about too; when it has advisories of
 * its own they join the set and the search goes on, a few times. What is
 * left after that is named with `clean: false`: it fixes these, and is not
 * free of others.
 */
async function remediesOf(advisories: readonly AdvisoryFact[], source: AdvisorySource): Promise<NonNullable<VulnerabilityLookup['remedies']>> {
  const remedies: NonNullable<VulnerabilityLookup['remedies']> = {};
  let open = new Map<string, AdvisoryFact[]>();
  for (const advisory of advisories) addUnder(open, keyOf(advisory), advisory);
  for (let round = 0; open.size > 0; round++) {
    const candidates = [...open].flatMap(([key, known]) => {
      const installed = known[0]!;
      const version = known.every((a) => a.ranges !== undefined) ? firstVersionOutside(installed.version, known.map((a) => a.ranges ?? [])) : undefined;
      return version === undefined ? [] : [{ key, known, asked: { ecosystem: installed.ecosystem, name: installed.package, version, lockfile: '' } }];
    });
    if (candidates.length === 0) break;
    if (round === REMEDY_ROUNDS) {
      for (const c of candidates) remedies[c.key] = { version: c.asked.version, clean: false };
      break;
    }
    const found = withoutDuplicates(await source.lookup(candidates.map((c) => c.asked)));
    const next = new Map<string, AdvisoryFact[]>();
    for (const c of candidates) {
      const own = found.filter((a) => keyOf(a) === keyOf(c.asked));
      if (own.length === 0) remedies[c.key] = { version: c.asked.version, clean: true };
      // an advisory of the version that does not say the version is affected cannot move the search on
      else if (own.some((a) => a.ranges === undefined || !inVersionRanges(c.asked.version, a.ranges))) remedies[c.key] = { version: c.asked.version, clean: false };
      else next.set(c.key, [...c.known, ...own]);
    }
    open = next;
  }
  return remedies;
}

/** The scopes a project's `.npmrc` files send to a registry of their own: `@acme:registry=https://npm.acme.example/`. */
export function privateScopes(npmrcs: readonly string[]): Set<string> {
  const scopes = new Set<string>();
  for (const content of npmrcs) {
    for (const line of content.split('\n')) {
      const found = /^\s*(@[\w.-]+):registry\s*=\s*(\S+)/.exec(line);
      if (found && !/^https?:\/\/registry\.npmjs\.org\/?$/i.test(found[2]!)) scopes.add(found[1]!.toLowerCase());
    }
  }
  return scopes;
}

/** What a repository's builds tell Go to take as private, by the variable they set: patterns of module paths, `github.com/acme/*`. */
export function privateModules(texts: readonly string[]): Set<string> {
  const patterns = new Set<string>();
  for (const text of texts) {
    for (const [, said = ''] of text.matchAll(/\bGO(?:PRIVATE|NOSUMDB|NOPROXY)\b['"]?\s*(?:[:=]\s*|\s)['"]?([\w.*?/,-]+)/g)) {
      for (const pattern of said.split(',')) if (/^[\w*?-]+\.[\w.*?/-]+$/.test(pattern)) patterns.add(pattern.replace(/\/+$/, ''));
    }
  }
  return patterns;
}

/** A host no public name ends in: what is there is a network's own. */
const OWN_NETWORK = /\.(internal|intranet|local|localhost|lan|corp|home|test|example|invalid)$/;

/** Whether a module is private, by Go's rule: its path begins with as many parts as a pattern has, each fitting its own. */
function isPrivateModule(path: string, patterns: ReadonlySet<string>): boolean {
  const parts = path.split('/');
  return OWN_NETWORK.test(parts[0]!) || [...patterns].some((pattern) => {
    const its = pattern.split('/');
    return its.length <= parts.length && its.every((p, i) => fitsPattern(parts[i]!, p));
  });
}

/** The names a project keeps to itself: npm's scopes with a registry of their own, and Go's private modules. */
export interface HeldBack { scopes?: ReadonlySet<string>; modules?: ReadonlySet<string> }

/**
 * Ask a source about everything the lockfiles install: each package version
 * once, however many lockfiles pin it, without the ones whose names the
 * project keeps to itself. A source that cannot answer leaves a lookup that
 * says why, never an empty one that reads as "nothing found".
 */
export async function lookupVulnerabilities(locked: readonly LockedPackageFact[], source: AdvisorySource, { scopes = new Set(), modules = new Set() }: HeldBack = {}): Promise<VulnerabilityLookup> {
  const once = new Map<string, LockedPackageFact>();
  for (const pkg of locked) {
    const key = `${pkg.ecosystem}:${pkg.name}@${pkg.version}`;
    if (!once.has(key)) once.set(key, pkg);
  }
  const all = [...once.values()];
  const isHeld = (pkg: LockedPackageFact): boolean => (pkg.ecosystem === 'go'
    ? isPrivateModule(pkg.name, modules)
    : pkg.ecosystem === 'npm' && pkg.name.startsWith('@') && scopes.has(pkg.name.slice(0, pkg.name.indexOf('/')).toLowerCase()));
  // A version an index publishes, not an address (a git or file dependency) or nothing (a linked workspace package): only that can be asked about
  const published = (pkg: LockedPackageFact): boolean => /^v?\d[\w.+!-]*$/.test(pkg.version);
  const asked = all.filter((pkg) => published(pkg) && !isHeld(pkg));
  const base = { source: source.name, asked: asked.length, heldBack: all.filter((pkg) => published(pkg) && isHeld(pkg)).length };
  if (asked.length === 0) return { ...base, advisories: [] };
  try {
    const advisories = withoutDuplicates(await source.lookup(asked));
    const remedies = await remediesOf(advisories, source);
    return {
      ...base,
      advisories: [...advisories].sort((a, b) => inTextOrder(a.package, b.package) || inTextOrder(a.version, b.version) || inTextOrder(a.id, b.id)),
      ...(Object.keys(remedies).length > 0 ? { remedies: Object.fromEntries(Object.entries(remedies).sort(([a], [b]) => inTextOrder(a, b))) } : {}),
    };
  } catch (err) {
    return { ...base, failed: err instanceof Error ? err.message : String(err), advisories: [] };
  }
}

const dirOf = (path: string): string => (path.includes('/') ? posix.dirname(path) : '');
const under = (dir: string, inside: string): string => posix.join(dir === '' ? '.' : dir, inside === '' ? '.' : inside).replace(/^\.$/, '');

/** The packages of the project's own a lockfile is for. */
const packagesOf = (lockfile: string, ecosystem: PackageFact['ecosystem'], packages: readonly PackageFact[]): PackageFact[] =>
  packages.filter((p) => p.ecosystem === ecosystem && (p.lockfile === lockfile || (p.lockfile === undefined && p.dir === dirOf(lockfile))));

/** What the manifests a lockfile is for say they need. */
function declaredBy(own: readonly PackageFact[], lockfile: string): Declared[] {
  return own.flatMap((p) => ([[p.dependencies, false], [p.devDependencies, true]] as const).flatMap(([needs, development]) =>
    Object.entries(needs).map(([name, range]) => ({ name, range, development, dir: posix.relative(dirOf(lockfile), p.dir) }))));
}

/**
 * For each vulnerable package version, the project's own dependencies it is
 * installed for: what a person upgrades to be rid of a package they never
 * asked for, and whether the product runs with it at all. A framework runs
 * the product wherever it is declared (a Nuxt or SvelteKit project names its
 * own among what it develops with). And what holds it at its version in each
 * lockfile: whether a newer one can be taken as things are, or something has
 * to be changed first.
 *
 * @param read - The content of a file of the repository, by its path.
 */
export async function whyThere(advisories: readonly AdvisoryFact[], locked: readonly LockedPackageFact[], packages: readonly PackageFact[], read: (path: string) => Promise<string>): Promise<Required<Pick<VulnerabilityLookup, 'broughtBy' | 'heldBy'>>> {
  const vulnerable = new Set(advisories.map((a) => `${a.ecosystem}:${a.package}@${a.version}`));
  const wanted = new Map<string, LockedPackageFact[]>();
  for (const pkg of locked) if (vulnerable.has(`${pkg.ecosystem}:${pkg.name}@${pkg.version}`)) addUnder(wanted, pkg.lockfile, pkg);
  const broughtBy: Record<string, BroughtBy[]> = {};
  const heldBy: Record<string, HeldBy[]> = {};
  for (const [lockfile, pkgs] of wanted) {
    const { ecosystem } = pkgs[0]!;
    const own = packagesOf(lockfile, ecosystem, packages);
    const content = await read(lockfile);
    const manager = packageManagerOf(lockfile, content);
    for (const [id, { by, asked, overrides, standsIn }] of whyInstalled(lockfile, content, declaredBy(own, lockfile), new Set(pkgs.map((p) => `${p.name}@${p.version}`)))) {
      const key = `${ecosystem}:${id}`;
      const its = by.map((o) => ({ ...o, development: o.development && frameworkOfPackage(o.name) === undefined, dir: under(dirOf(lockfile), o.dir), lockfile }));
      if (its.length > 0) broughtBy[key] = [...(broughtBy[key] ?? []), ...its];
      const name = id.slice(0, id.lastIndexOf('@'));
      const set = [...new Set([...overrides, ...own.flatMap((p) => (p.overrides ?? []).filter((o) => o.name === name).map((o) => o.range))])];
      // What stands in for a package is changed where that is said, in no way that holds for another
      if (!standsIn) heldBy[key] = [...(heldBy[key] ?? []), { lockfile, manager, ...(asked ? { asked } : {}), ...(set.length > 0 ? { overrides: set } : {}) }];
    }
  }
  return { broughtBy, heldBy };
}

/** What a lookup asked, in a sentence: every surface that says what an analysis checked says this of one that asked. */
export function describeLookup(lookup: VulnerabilityLookup): string {
  const held = lookup.heldBack > 0
    ? ` ${plural(lookup.heldBack, 'more was', 'more were')} not sent: ${lookup.heldBack === 1 ? 'its name is' : 'their names are'} under a scope the project keeps on a registry of its own.`
    : '';
  return lookup.asked === 0
    ? `${lookup.source} was asked about nothing: no lockfile read here lists an installed package version to ask about.${held}`
    : `${lookup.source} was asked about ${plural(lookup.asked, 'installed package version')}: ${lookup.advisories.length === 0 ? 'none has a known vulnerability' : `${plural(new Set(lookup.advisories.map((a) => `${a.ecosystem}:${a.package}@${a.version}`)).size, 'has', 'have')} known vulnerabilities`}.${held}`;
}

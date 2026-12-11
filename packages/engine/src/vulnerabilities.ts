/**
 * Known vulnerabilities of what a project installs.
 *
 * The lockfiles say which version of each package is installed
 * (`lockedPackages`); an advisory database says which versions are known to
 * be vulnerable. Asking it means sending the names and versions of a
 * project's dependencies to a third party, so nothing here runs unless an
 * analysis asks for it, and the names a project keeps to itself (a scope its
 * `.npmrc` sends to another registry than the public one) are never sent.
 *
 * The database is OSV (osv.dev), which gathers the GitHub Advisory Database,
 * PyPA's and others under one schema. Only the request to it is the network:
 * a source is anything that answers `lookup`, which is what tests replace.
 */

import { plural, versionBefore } from '@recurrsive/core';
import type { AdvisoryFact, LockedPackageFact, VulnerabilityLookup } from '@recurrsive/core';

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

const ECOSYSTEM: Record<string, string> = { npm: 'npm', pypi: 'PyPI' };
const SEVERITY: Record<string, AdvisoryFact['severity']> = { CRITICAL: 'critical', HIGH: 'high', MODERATE: 'medium', MEDIUM: 'medium', LOW: 'low' };

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * The version that fixes an advisory for the installed one: the `fixed` that
 * closes the range the installed version is in. An advisory lists, for each
 * line of releases, where the fault came in and where it went out; the fix
 * for 2.x says nothing to someone on 3.x.
 */
function fixedFor(vuln: Json, pkg: LockedPackageFact): string | undefined {
  for (const affected of list(vuln['affected'])) {
    if (!isObject(affected) || !isObject(affected['package'])) continue;
    if (text(affected['package']['ecosystem']) !== ECOSYSTEM[pkg.ecosystem] || text(affected['package']['name']).toLowerCase() !== pkg.name.toLowerCase()) continue;
    for (const range of list(affected['ranges'])) {
      if (!isObject(range) || text(range['type']) === 'GIT') continue;
      let introduced: string | undefined;
      for (const event of list(range['events'])) {
        if (!isObject(event)) continue;
        if (typeof event['introduced'] === 'string') introduced = event['introduced'];
        const fixed = text(event['fixed']);
        if (fixed && introduced !== undefined && !versionBefore(pkg.version, introduced) && versionBefore(pkg.version, fixed)) return fixed;
      }
    }
  }
  return undefined;
}

/** An advisory of the database as a fact about one installed package version. */
function advisoryOf(vuln: Json, pkg: LockedPackageFact): AdvisoryFact {
  const id = text(vuln['id']);
  const severity = isObject(vuln['database_specific']) ? SEVERITY[text(vuln['database_specific']['severity']).toUpperCase()] : undefined;
  const fixedIn = fixedFor(vuln, pkg);
  // the summary, or the first sentence of the details when the advisory has none
  const summary = text(vuln['summary']) || text(vuln['details']).split(/(?<=\.)\s|\n/)[0]!.slice(0, 200) || 'No summary given';
  return {
    id,
    aliases: list(vuln['aliases']).filter((a): a is string => typeof a === 'string').sort(),
    ecosystem: pkg.ecosystem, package: pkg.name, version: pkg.version,
    summary: summary.trim().replace(/\.$/, ''),
    ...(severity ? { severity } : {}),
    ...(fixedIn ? { fixedIn } : {}),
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
            named[part[at]!.i]!.push(...list(result['vulns']).flatMap((v) => (isObject(v) && typeof v['id'] === 'string' ? [v['id']] : [])));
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

/**
 * Ask a source about everything the lockfiles install: each package version
 * once, however many lockfiles pin it, without the ones under a scope the
 * project keeps to itself. A source that cannot answer leaves a lookup that
 * says why, never an empty one that reads as "nothing found".
 */
export async function lookupVulnerabilities(locked: readonly LockedPackageFact[], source: AdvisorySource, held: ReadonlySet<string> = new Set()): Promise<VulnerabilityLookup> {
  const once = new Map<string, LockedPackageFact>();
  for (const pkg of locked) {
    const key = `${pkg.ecosystem}:${pkg.name}@${pkg.version}`;
    if (!once.has(key)) once.set(key, pkg);
  }
  const all = [...once.values()];
  const isHeld = (pkg: LockedPackageFact): boolean => pkg.ecosystem === 'npm' && pkg.name.startsWith('@') && held.has(pkg.name.slice(0, pkg.name.indexOf('/')).toLowerCase());
  // A version an index publishes, not an address (a git or file dependency) or nothing (a linked workspace package): only that can be asked about
  const published = (pkg: LockedPackageFact): boolean => /^v?\d[\w.+!-]*$/.test(pkg.version);
  const asked = all.filter((pkg) => published(pkg) && !isHeld(pkg));
  const base = { source: source.name, asked: asked.length, heldBack: all.filter((pkg) => published(pkg) && isHeld(pkg)).length };
  if (asked.length === 0) return { ...base, advisories: [] };
  try {
    const advisories = withoutDuplicates(await source.lookup(asked));
    return { ...base, advisories: [...advisories].sort((a, b) => a.package.localeCompare(b.package) || a.version.localeCompare(b.version) || a.id.localeCompare(b.id)) };
  } catch (err) {
    return { ...base, failed: err instanceof Error ? err.message : String(err), advisories: [] };
  }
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

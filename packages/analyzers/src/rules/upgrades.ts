/**
 * How a package gets to the version that fixes it, as things are in the
 * project: with one command when what needs it takes that version already,
 * and else by changing what holds it where it is: the project's own range,
 * the dependency that brings it, or an override.
 */

import { posix } from 'node:path';
import { inTextOrder } from '@recurrsive/core';
import type { BroughtBy, FixStep, HeldBy, PackageFact, PackageManager } from '@recurrsive/core';
import { refreshes, takes } from './package-managers.js';

/** An installed package version, and the version that fixes it. */
export interface Upgrade {
  ecosystem: PackageFact['ecosystem'];
  name: string;
  version: string;
  /** As the ecosystem writes it. */
  fixed: string;
}

/** Dependencies of the project's own that bring one package, at most, that a finding asks to upgrade. */
const MOST_BRINGING = 3;

/** Whose lockfiles keep the version each need was resolved to, and not the versions that were asked for. */
const ASKS_NOT_KEPT: ReadonlySet<PackageManager> = new Set(['pnpm', 'uv']);

const dirOf = (path: string): string => { const dir = posix.dirname(path); return dir === '.' ? '' : dir; };

/** Whether a version is of a later line of releases, one a range written for the other rarely takes: another major version, or another minor one before the first. */
function laterLine(from: string, to: string): boolean {
  const [a, b] = [from, to].map((v) => (/^v?(\d+)(?:\.(\d+))?/.exec(v) ?? []).slice(1));
  return a![0] !== b![0] || (a![0] === '0' && a![1] !== b![1]);
}

/** What is known of the package beside the lockfiles that hold it: who brings it, and the packages of the project that declare it, among all of them. */
interface Around { broughtBy: readonly BroughtBy[]; declaring: readonly PackageFact[]; packages: readonly PackageFact[] }

/** What stands between an installed version and the fixed one, in one lockfile. */
type InTheWay =
  /** Nothing: every range takes the fixed version, or (`known: false`) nobody wrote down which ranges there are. */
  | { what: 'nothing'; known: boolean }
  | { what: 'override'; ranges: readonly string[] }
  /** The ranges of the project's own packages (`own`), and those of what brings the package (`others`, with why). */
  | { what: 'ranges'; own: readonly PackageFact[]; others: string | null };

function inTheWay({ ecosystem, name, version, fixed }: Upgrade, { lockfile, manager, asked, overrides }: HeldBy, declaring: readonly PackageFact[]): InTheWay {
  // A build of Go takes the highest version anything asks for: asking for the fixed one is enough
  if (manager === 'go') return { what: 'nothing', known: true };
  if (overrides?.every((range) => takes(ecosystem, range, fixed) === false)) return { what: 'override', ranges: overrides };
  const taken = (p: PackageFact): boolean | undefined => takes(ecosystem, { ...p.devDependencies, ...p.dependencies }[name] ?? '', fixed);
  const own = declaring.filter((p) => p.lockfile === undefined || p.lockfile === lockfile);
  const refused = own.filter((p) => taken(p) === false);
  // An override is what counts, whatever is asked
  const others = overrides ? [] : asked?.map((range) => takes(ecosystem, range, fixed)) ?? [undefined];
  const why = others.includes(false) ? LEFT_OUT
    : ecosystem === 'npm' && others.includes(undefined) && laterLine(version, fixed) ? 'The fixes are a major version later than what is installed.'
      : null;
  return refused.length > 0 || why !== null
    ? { what: 'ranges', own: refused, others: why }
    : { what: 'nothing', known: !ASKS_NOT_KEPT.has(manager) && !others.includes(undefined) && own.every((p) => taken(p) === true) };
}

const LEFT_OUT = 'The versions asked for today leave out the fixes.';

/** One command for all of a lockfile's packages that can move as things are; none for what a file pins line by line. */
function refreshStep({ name, fixed }: Upgrade, { lockfile, manager }: HeldBy, known: boolean): FixStep[] {
  const key = `refresh:${lockfile}:${known}`;
  const run = refreshes(manager, name, fixed, dirOf(lockfile));
  if (!run) {
    return manager === 'yarn-classic'
      ? [{ key, says: `Take their entries out of \`${lockfile}\` and run \`yarn install\`: each is resolved again, to the newest version that what needs it allows.`, about: [name] }]
      : [];
  }
  const says = manager === 'go' ? 'Ask for each at its fixed version: Go takes that one, or a later one where another module needs it.'
    : known ? 'Take each to its fixed version or a later one: what needs them allows it already.'
      : 'Take each as far as what needs it allows. What the next analysis still finds waits for the dependency that brings it to be upgraded.';
  return [{ key, says, about: [name], run }];
}

/** The dependencies whose ranges leave the fixed version out: the package itself where a manifest does, and the nearest ones that bring it. */
function upgradesOf({ ecosystem, name }: Upgrade, lockfile: string, own: readonly PackageFact[], others: string | null, { broughtBy, packages }: Around): FixStep[] {
  const upgrade = (dependency: string, manifest: string, why: string): FixStep => ({ key: `upgrade:${manifest}:${dependency}`, says: `Upgrade \`${dependency}\` in \`${manifest}\`. ${why}`, about: [name] });
  const bringing = others === null ? [] : broughtBy.filter((b) => b.lockfile === lockfile && b.path.length > 1)
    .sort((a, b) => a.path.length - b.path.length || inTextOrder(a.name, b.name)).slice(0, MOST_BRINGING);
  return [
    ...own.map((p) => upgrade(name, p.manifest, LEFT_OUT)),
    ...bringing.map((b) => upgrade(b.name, packages.find((p) => p.ecosystem === ecosystem && p.dir === b.dir)?.manifest ?? lockfile, others ?? LEFT_OUT)),
  ];
}

/** What has to be changed for a package to get to the version that fixes it, for each lockfile that installs it; and the overrides that are in the way. */
export function upgradeSteps(upgrade: Upgrade, heldBy: readonly HeldBy[], around: Around): { steps: FixStep[]; overrides: string[] } {
  const found = heldBy.map((held) => ({ held, way: inTheWay(upgrade, held, around.declaring) }));
  return {
    steps: found.flatMap(({ held, way }) => (way.what === 'nothing' ? refreshStep(upgrade, held, way.known) : way.what === 'ranges' ? upgradesOf(upgrade, held.lockfile, way.own, way.others, around) : [])),
    overrides: [...new Set(found.flatMap(({ way }) => (way.what === 'override' ? way.ranges : [])))],
  };
}

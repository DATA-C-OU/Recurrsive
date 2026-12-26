/**
 * What each package manager is told to do the three things a finding asks of
 * one: take newer versions of some packages as far as what needs them allows,
 * declare a package, and take one out. And whether a version is one that what
 * needs a package would take.
 *
 * Each command was run before it was written here, on a project whose
 * lockfile held an older version of a package that only another package asks
 * for: npm 10, pnpm 12, yarn 1 and 4, bun 1.4, uv 0.11, poetry 2.4, pdm and
 * Go 1.24. `yarn upgrade <name>` of yarn 1 leaves such a package where it is,
 * so for yarn 1 the entries have to be taken out by hand.
 */

import type { Ecosystem, FixStep, PackageManager } from '@recurrsive/core';
import { versionBefore } from '@recurrsive/core';
import semver from 'semver';

interface Commands {
  /** Newer versions of the named packages, whoever asks for them; `then` for what has to follow. */
  refresh?: { command: string; option?: string; name: (name: string, version: string) => string; then?: string };
  add?: string;
  remove?: string;
}

const byName = (name: string): string => name;

const COMMANDS: Readonly<Record<PackageManager, Commands>> = {
  npm: { refresh: { command: 'npm update', name: byName }, add: 'npm install', remove: 'npm uninstall' },
  pnpm: { refresh: { command: 'pnpm update', name: byName }, add: 'pnpm add', remove: 'pnpm remove' },
  yarn: { refresh: { command: 'yarn up -R', name: byName }, add: 'yarn add', remove: 'yarn remove' },
  'yarn-classic': { add: 'yarn add', remove: 'yarn remove' },
  bun: { refresh: { command: 'bun update', name: byName }, add: 'bun add', remove: 'bun remove' },
  poetry: { refresh: { command: 'poetry update', name: byName } },
  uv: { refresh: { command: 'uv lock', option: '--upgrade-package', name: byName } },
  pdm: { refresh: { command: 'pdm update', name: byName } },
  // `go get a@v1 b@v1` refuses when one of them needs the other at a later version; a requirement is a lower bound, and the highest one is taken
  go: { refresh: { command: 'go mod edit', option: '-require', name: (name, version) => `${name}@${version}`, then: 'go mod tidy' } },
  // They install what a file pins line by line, and the finding points at the line
  pipenv: {},
  pip: {},
};

/** The command that takes newer versions of a package, as one finding's part of it; none where the manager has none. */
export function refreshes(manager: PackageManager, name: string, version: string, dir: string): FixStep['run'] {
  const how = COMMANDS[manager].refresh;
  return how && { command: how.command, ...(how.option ? { option: how.option } : {}), with: [how.name(name, version)], ...(how.then ? { then: how.then } : {}), dir };
}

/** The command that declares packages, each at a version. */
export function declares(manager: PackageManager, packages: ReadonlyArray<{ name: string; version: string }>, dir: string): FixStep['run'] {
  const command = COMMANDS[manager].add;
  return command === undefined ? undefined : { command, with: packages.map((p) => `${p.name}@${p.version}`), dir };
}

/** The command that takes packages out. */
export function removes(manager: PackageManager, names: readonly string[], dir: string): FixStep['run'] {
  const command = COMMANDS[manager].remove;
  return command === undefined ? undefined : { command, with: [...names], dir };
}

/** The numbers a version begins with: `1.4.2` → [1, 4, 2]. */
const numbersOf = (version: string): number[] => (/^v?(\d+(?:\.\d+)*)/.exec(version)?.[1] ?? '').split('.').filter(Boolean).map(Number);
/** The first version after every one that begins with these numbers: [1, 4] → `1.5`. */
const after = (numbers: readonly number[]): string => [...numbers.slice(0, -1), (numbers.at(-1) ?? 0) + 1].join('.');

/** Whether one bound of a Python requirement takes a version (PEP 440's, and poetry's `^` and `~`); undefined for what is no bound. */
function boundTakes(bound: string, version: string): boolean | undefined {
  const [, sign = '', to = ''] = /^(===|==|~=|!=|>=|<=|>|<|\^|~)?\s*v?(\d[\w.!+*-]*)$/.exec(bound) ?? [];
  if (to === '') return bound === '' || bound === '*' ? true : undefined;
  const numbers = numbersOf(to);
  const between = (end: readonly number[]): boolean => !versionBefore(version, to) && versionBefore(version, after(end));
  const same = to.endsWith('.*')
    ? numbers.every((n, i) => (numbersOf(version)[i] ?? 0) === n)
    : !versionBefore(version, to) && !versionBefore(to, version);
  switch (sign) {
    case '>=': return !versionBefore(version, to);
    case '>': return versionBefore(to, version);
    case '<': return versionBefore(version, to);
    case '<=': return !versionBefore(to, version);
    case '!=': return !same;
    case '~=': return between(numbers.slice(0, -1));
    // Up to the next release of the first number that is not 0; of the last one written when all are
    case '^': return between(numbers.slice(0, (numbers.findIndex((n) => n > 0) + 1) || numbers.length));
    case '~': return between(numbers.slice(0, 2));
    default: return same;
  }
}

/** Longer than any range somebody writes: what such a text means is not asked. */
const MAX_RANGE_LENGTH = 256;

/** Whether a range, as an ecosystem writes it, takes a version; undefined when the range is none (an address, a workspace, a catalog). */
export function takes(ecosystem: Ecosystem, range: string, version: string): boolean | undefined {
  if (range.length > MAX_RANGE_LENGTH) return undefined;
  if (ecosystem === 'npm') {
    const read = semver.validRange(range);
    return read === null || semver.valid(version) === null ? undefined : semver.satisfies(version, read);
  }
  // Either of several (poetry's `||`), each of which has bounds that all hold
  const either = range.split('||').map((one) => one.split(',').map((bound) => boundTakes(bound.trim(), version)));
  if (either.some((bounds) => bounds.includes(undefined))) return undefined;
  return either.some((bounds) => !bounds.includes(false));
}

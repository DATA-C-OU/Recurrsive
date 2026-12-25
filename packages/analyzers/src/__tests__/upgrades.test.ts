/**
 * What is said to bring a package to the version that fixes it: one command
 * where what needs it takes that version, and else what holds it where it is.
 */

import { describe, expect, it } from 'vitest';
import type { BroughtBy, Ecosystem, HeldBy, PackageFact } from '@recurrsive/core';
import { takes } from '../rules/package-managers.js';
import { upgradeSteps } from '../rules/upgrades.js';

const pkg = (dependencies: Record<string, string>, over: Partial<PackageFact> = {}): PackageFact => ({
  manifest: 'package.json', dir: '', ecosystem: 'npm', private: true, dependencies, devDependencies: {}, peerDependencies: {}, scripts: {}, isWorkspaceRoot: false, lockfile: 'package-lock.json', ...over,
});
const held = (over: Partial<HeldBy> = {}): HeldBy => ({ lockfile: 'package-lock.json', manager: 'npm', asked: [], ...over });
const by = (name: string, dir = '', way: string[] = [], lockfile = 'package-lock.json'): BroughtBy => ({ name, development: false, dir, lockfile, path: [name, ...way, 'deep'] });
/** The steps for `deep`, as they read: what to do and the command. */
const said = (fixed: string, heldBy: HeldBy[], { broughtBy = [], declaring = [], ecosystem = 'npm' as Ecosystem, version = '1.0.0' }: { broughtBy?: BroughtBy[]; declaring?: PackageFact[]; ecosystem?: Ecosystem; version?: string } = {}) => {
  const { steps, overrides } = upgradeSteps({ ecosystem, name: 'deep', version, fixed }, heldBy, { broughtBy, declaring, packages: [pkg({}), pkg({}, { manifest: 'web/package.json', dir: 'web' })] });
  return overrides.length > 0 ? { overrides } : steps.map((s) => (s.run ? `${s.run.dir ? `${s.run.dir}: ` : ''}${[s.run.command, ...(s.run.option ? [s.run.option] : []), ...s.run.with].join(' ')}${s.run.then ? ` && ${s.run.then}` : ''}` : s.says));
};
const LEFT_OUT = 'The versions asked for today leave out the fixes.';

describe('a version within a range', () => {
  it('of npm\'s, by semver; an address or a name of the workspace is no range', () => {
    expect([['^1.2.0', '1.9.0'], ['~1.2.0', '1.3.0'], ['1.0.0 || >=2', '2.5.0'], ['*', '3.0.0']].map(([range, version]) => takes('npm', range!, version!))).toEqual([true, false, true, true]);
    expect(['git+https://x.dev/a.git', 'workspace:*', 'catalog:', 'npm:other@^1'].map((range) => takes('npm', range, '1.0.0'))).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('of Python\'s, by its bounds, all of which hold, and poetry\'s own two', () => {
    const cases: Array<[string, string, boolean | undefined]> = [
      ['>=1.21.1,<3', '2.5.0', true], ['>=1.21.1,<3', '3.0', false], ['*', '9', true], ['', '9', true], ['==1.4', '1.4.0', true], ['==1.4.*', '1.4.9', true], ['==1.4.*', '1.5', false], ['===1.0', '1.0', true],
      ['~=1.4.2', '1.4.9', true], ['~=1.4.2', '1.5.0', false], ['~=1.4', '1.9', true], ['~=1.4', '2.0', false], ['!=1.5,>1', '1.5', false], ['!=1.5.*', '1.6', true], ['<=2', '2.0.0', true], ['>2', '2.0', false],
      ['^1.2.3', '1.9', true], ['^1.2.3', '2.0', false], ['^0.2.3', '0.3.0', false], ['^0.0', '0.0.9', true], ['~1.2.3', '1.2.9', true], ['~1.2.3', '1.3', false], ['~1', '1.9', true],
      ['>=1,<2 || >=3', '3.1', true], ['>=1,<2 || >=3', '2.1', false], ['1.4.2', '1.4.2', true], ['@ https://x.dev/a.whl', '1', undefined],
    ];
    expect(cases.map(([range, version]) => [range, version, takes('pypi', range, version)])).toEqual(cases);
  });
});

describe('the way to a fixed version', () => {
  it('is one command where everything that needs the package takes that version', () => {
    expect(said('1.0.5', [held({ asked: ['^1.0.0', '~1.0.0'] })])).toEqual(['npm update deep']);
    expect(said('1.0.5', [held({ lockfile: 'web/package-lock.json' })], { declaring: [pkg({ deep: '^1' }, { lockfile: 'web/package-lock.json' })] })).toEqual(['web: npm update deep']);
    // Each lockfile that installs it has its own
    expect(said('1.0.5', [held(), held({ lockfile: 'web/yarn.lock', manager: 'yarn' })])).toEqual(['npm update deep', 'web: yarn up -R deep']);
  });

  it('is the command of the package manager that writes the lockfile, in the form that was seen to work', () => {
    const python = { ecosystem: 'pypi' as const };
    expect(said('1.0.5', [held({ manager: 'pnpm' })])).toEqual(['pnpm update deep']);
    expect(said('1.0.5', [held({ manager: 'bun' })])).toEqual(['bun update deep']);
    expect(said('1.0.5', [held({ manager: 'uv', asked: undefined })], python)).toEqual(['uv lock --upgrade-package deep']);
    expect(said('1.0.5', [held({ manager: 'poetry', asked: ['>=1'] })], python)).toEqual(['poetry update deep']);
    expect(said('1.0.5', [held({ manager: 'pdm', asked: ['>=1'] })], python)).toEqual(['pdm update deep']);
    expect(said('v2.1.0', [held({ manager: 'go', asked: undefined })], { ecosystem: 'go' })).toEqual(['go mod edit -require deep@v2.1.0 && go mod tidy']);
    // Yarn 1 has no command that moves what only another package asks for
    expect(said('1.0.5', [held({ manager: 'yarn-classic', lockfile: 'yarn.lock' })])).toEqual(['Take their entries out of `yarn.lock` and run `yarn install`: each is resolved again, to the newest version that what needs it allows.']);
    // What a file pins line by line is changed at the line the finding points at
    expect(said('1.0.5', [held({ manager: 'pip', asked: undefined })], python)).toEqual([]);
  });

  it('says no more than is known where the lockfile does not keep what was asked', () => {
    const [kept] = upgradeSteps({ ecosystem: 'npm', name: 'deep', version: '1.0.0', fixed: '1.0.5' }, [held({ asked: ['^1.0.0'] })], { broughtBy: [], declaring: [], packages: [] }).steps;
    const [unkept] = upgradeSteps({ ecosystem: 'npm', name: 'deep', version: '1.0.0', fixed: '1.0.5' }, [held({ manager: 'pnpm', asked: undefined })], { broughtBy: [], declaring: [], packages: [] }).steps;
    expect(kept!.says).toBe('Take each to its fixed version or a later one: what needs them allows it already.');
    expect(unkept!.says).toBe('Take each as far as what needs it allows. What the next analysis still finds waits for the dependency that brings it to be upgraded.');
    // Another major version is one a range written for this one rarely takes; before the first, another minor one is
    const pnpm = [held({ manager: 'pnpm', asked: undefined })];
    expect(said('2.0.0', pnpm, { broughtBy: [by('kit')] })).toEqual(['Upgrade `kit` in `package.json`. The fixes are a major version later than what is installed.']);
    expect(said('0.3.0', pnpm, { broughtBy: [by('kit')], version: '0.2.0' })).toEqual(['Upgrade `kit` in `package.json`. The fixes are a major version later than what is installed.']);
    // Python's ranges mostly name no upper end: only the command tells
    expect(said('2.0.0', [held({ manager: 'uv', asked: undefined })], { ecosystem: 'pypi' })).toEqual(['uv lock --upgrade-package deep']);
  });

  it('is to change what leaves the version out: the project\'s own range, or the nearest dependencies that bring the package', () => {
    expect(said('1.0.5', [held()], { declaring: [pkg({ deep: '1.0.0' })] })).toEqual([`Upgrade \`deep\` in \`package.json\`. ${LEFT_OUT}`]);
    expect(said('1.0.5', [held({ asked: ['1.0.0'] })], { broughtBy: [by('far', '', ['x']), by('near', 'web'), by('elsewhere', '', [], 'other/package-lock.json')] })).toEqual([
      `Upgrade \`near\` in \`web/package.json\`. ${LEFT_OUT}`, `Upgrade \`far\` in \`package.json\`. ${LEFT_OUT}`,
    ]);
  });

  it('is an override that is in the way, whatever is asked; one that takes the version is none', () => {
    expect(said('1.0.5', [held({ asked: ['1.0.0'], overrides: ['1.0.0'] })])).toEqual({ overrides: ['1.0.0'] });
    expect(said('1.0.5', [held({ asked: ['1.0.0'], overrides: ['>=1.0.0'] })])).toEqual(['npm update deep']);
  });
});

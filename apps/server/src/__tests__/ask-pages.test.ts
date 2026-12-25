/**
 * The pages an answer may link to are the dashboard's own: each one there is
 * on the list with what it holds, or is left out with why, and every filter
 * a link may carry is one its page reads.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { namesIn, PAGES, withTrueLinks } from '../ask/pages.js';

const APP = resolve(__dirname, '../../../dashboard/src/app');

const pages = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? pages(path) : name === 'page.tsx' ? [path] : [];
});
/** `app/projects/[project]/findings/page.tsx` as an address: `/projects/:/findings`. */
const addressOf = (file: string): string => `/${relative(APP, file).replace(/\/?page\.tsx$/, '').replace(/\[[^\]]+\]/g, ':')}`;

const LEFT_OUT = new Map([
  ['/login', 'signing in'], ['/setup', 'the first account'], ['/link', 'an invitation, or a new password'],
  ['/account', 'the person\'s own account'], ['/projects', 'the list of projects by an older address'], ['/ask', 'where the answer is read'], ['/connect', 'where an agent asks to be let in'],
]);

describe('the pages an answer links to', () => {
  const there = new Map(pages(APP).map((file) => [addressOf(file), file]));

  it('are every page of the dashboard, or say why one is left out', () => {
    const listed = PAGES.map((p) => p.path.replace(/:\w+/g, ':'));
    expect([...listed, ...LEFT_OUT.keys()].sort()).toEqual([...there.keys()].sort());
  });

  it('take only what the page reads from its address', () => {
    for (const { path, takes = [] } of PAGES) {
      const page = readFileSync(there.get(path.replace(/:\w+/g, ':'))!, 'utf8');
      for (const name of takes) expect(page, `${path}?${name}=`).toMatch(new RegExp(`useQueryState\\(["']${name}["']`));
    }
  });
});

describe('a link', () => {
  it('names what is in it, and is none when there is no such page', () => {
    expect(namesIn('/projects/app/system-map/src%2Fa.ts')).toEqual(['app', 'src/a.ts']);
    expect(namesIn('/projects/app/findings?path=src%2Fdb&rule=a.b')).toEqual(['app', 'src/db', 'a.b']);
    expect(namesIn('/rules')).toEqual([]);
    for (const none of ['/nowhere', '/projects/app/findings?color=red', '//evil.example/x', 'https://evil.example', '/projects//findings', '/rules\n', '/projects/%zz', 'rules']) expect(namesIn(none), none).toBeNull();
  });

  it('stays when what it names was read, with the words of every other', () => {
    const read = '{"slug":"app","id":"0123","url":"https://github.com/acme/app/commit/1"}';
    expect(withTrueLinks('[a](/projects/app) [b](/projects/other) [c](https://github.com/acme/app/commit/1) [d](https://github.com/acme/other) [e](</projects/app/findings/0123> "t")', read))
      .toBe('[a](/projects/app) b [c](https://github.com/acme/app/commit/1) d [e](</projects/app/findings/0123> "t")');
  });
});

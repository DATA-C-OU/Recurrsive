/**
 * A page is laid out by the room it has, not by the window's width: the
 * navigation and the assistant stand beside it, and a grid that asked the
 * window put four columns into half the room it thought it had. Below a
 * phone's width (`max-sm`, `sm`) the two are the same.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '..');
/** What stands beside a page, over it or without one: the window is what they have. */
const OF_THE_WINDOW = ['components/header.tsx', 'components/sidebar.tsx', 'components/ask/panel.tsx'];

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  if (name === '__tests__') return [];
  return statSync(path).isDirectory() ? files(path) : name.endsWith('.tsx') ? [path] : [];
});

describe('a page', () => {
  it('asks how much room it has (`@3xl/page:`), never how wide the window is (`lg:`)', () => {
    const asked = files(SRC).filter((f) => !OF_THE_WINDOW.includes(relative(SRC, f)))
      .flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((line, i) => (/(?<![\w@/-])(?:max-)?(?:md|lg|xl|2xl):[a-z[]/.test(line) ? [`${relative(SRC, f)}:${i + 1}`] : [])));
    expect(asked).toEqual([]);
  });
});

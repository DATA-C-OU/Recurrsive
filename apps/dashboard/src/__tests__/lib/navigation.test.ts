/**
 * The menus: an entry is called what its page is called, so whoever presses
 * it lands where it said; every page of the menus is there; and settings come
 * last, in the workspace as in a project. Read from the pages themselves.
 */

import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { navFor, PROJECT_NAV, projectNavFor, WORKSPACE_NAV } from '@/lib/navigation';

const APP = join(__dirname, '../../app');
/** What a page says it is, at its top. */
const headingOf = (address: string): string | undefined => {
  const file = join(APP, address, 'page.tsx');
  return existsSync(file) ? /<(?:Page|TabbedPage)\s+title="([^"]+)"/.exec(readFileSync(file, 'utf8'))?.[1] : undefined;
};

describe('the menus', () => {
  // The first page greets with a question: what it lists, the projects, is under it
  const workspace = WORKSPACE_NAV.flatMap((s) => s.items).filter((i) => i.href !== '/').map((i) => [i.label, i.href] as const);
  const project = PROJECT_NAV.map((i) => [i.label, `/projects/[project]${i.href}`] as const);

  it.each([...workspace, ...project])('call the page %s what it calls itself', (label, address) => {
    expect(headingOf(address)).toBe(label);
  });

  it('name no two entries of a level alike, and end with the settings', () => {
    for (const sections of [navFor('admin', { answers: true }), projectNavFor('app')]) {
      const labels = sections.flatMap((s) => s.items.map((i) => i.label));
      expect(new Set(labels).size).toBe(labels.length);
      expect(labels.at(-1)).toMatch(/settings$/i);
    }
  });

  it('name no two groups alike, the project\'s and the workspace\'s together: the palette lists both', () => {
    const groups = [...projectNavFor('app'), ...navFor('admin', { answers: true })].map((s) => s.label);
    expect(new Set(groups).size).toBe(groups.length);
  });

  it('hold every page of a project once', () => {
    expect(projectNavFor('app').flatMap((s) => s.items.map((i) => i.href)).sort()).toEqual(PROJECT_NAV.map((i) => `/projects/app${i.href}`).sort());
  });
});

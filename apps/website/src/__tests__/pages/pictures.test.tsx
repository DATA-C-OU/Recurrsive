/**
 * The site shows the product as it is. A picture says nothing of its age: one
 * was taken before the dashboard's menu changed, and stood on the site beside
 * words about the menu there is. So the pictures say which menu they show,
 * and it is the one the dashboard has.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import HomePage from '@/app/page';
import ProductPage from '@/app/product/page';
import { menu, pictures } from '@/data/screens.json';
import { EXAMPLE } from '@/lib/results';

const navigation = readFileSync(resolve(__dirname, '../../../../dashboard/src/lib/navigation.ts'), 'utf8');
/** A part of the file, from where one thing is said to where the list ends. */
const listed = (name: string): string => { const from = navigation.indexOf(`const ${name}:`); return navigation.slice(from, navigation.indexOf('\n];', from)); };

afterEach(cleanup);

describe('the pictures of the product', () => {
  it('show the menu the dashboard has (after a change: pnpm build && node apps/website/scripts/screens.mjs)', () => {
    const called = new Map([...listed('PROJECT_NAV').matchAll(/href: '([^']*)', label: '([^']+)'/g)].map(([, href, label]) => [href, label]));
    const groups = [...listed('PROJECT_GROUPS').matchAll(/label: (?:'([^']+)'|null), hrefs: \[([^\]]+)\]/g)];
    expect(groups.length).toBeGreaterThan(1);
    const project = EXAMPLE.project.name.split(' ').at(-1);
    expect(menu).toEqual(['All projects', ...groups.flatMap(([, label = project, hrefs]) => [label, ...[...hrefs!.matchAll(/'([^']*)'/g)].map(([, href]) => called.get(href!))])]);
  });

  it('are each seen somewhere, and there in every form a page asks for', () => {
    const { container } = render(<><HomePage /><ProductPage /></>);
    const asked = new Set([...container.querySelectorAll('.shot source, .shot img')].map((e) => e.getAttribute('srcset') ?? e.getAttribute('src')!));
    for (const [name, windows] of Object.entries(pictures)) for (const window of Object.keys(windows)) for (const theme of ['light', 'dark']) expect(asked, name).toContain(`/product/${name}-${window}-${theme}.webp`);
    for (const src of asked) expect(existsSync(resolve(__dirname, `../../../public${src}`)), src).toBe(true);
  });
});

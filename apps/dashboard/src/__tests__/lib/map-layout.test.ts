/** Where the parts of a map are drawn: importers above, few to a row, and only the lines that say something new. */

import { describe, expect, it } from 'vitest';
import { across, layoutOf, partName, PER_ROW } from '../../lib/map-layout';

const part = (path: string, layer: number) => ({ path, layer, files: 1, lines: 1, languages: ['TypeScript'], folders: 0, open: 0 });
const use = (from: string, to: string) => ({ from, to, files: 1, by: [] });

describe('the layout of a map', () => {
  it('puts each layer in a row, a long one in several, and what is connected to nothing apart', () => {
    const wide = Array.from({ length: 8 }, (_, i) => `p${i}`);
    const layout = layoutOf({ parts: [...wide.map((p) => part(p, 0)), part('core', 1), part('alone', 0)], uses: wide.map((p) => use(p, 'core')) });
    expect(layout.rows.map((row) => row.length)).toEqual([PER_ROW, 2, 1]);
    expect(layout.rows.flat().sort()).toEqual([...wide, 'core'].sort());
    expect(layout.alone).toEqual(['alone']);
    expect([across(0, 1), across(0, 2) + across(1, 2)]).toEqual([50, 100]);
  });

  it('stands a part over what it imports where it can', () => {
    const { rows } = layoutOf({ parts: [part('a', 0), part('b', 0), part('x', 1), part('y', 1)], uses: [use('a', 'y'), use('b', 'x')] });
    expect(rows[0]!.indexOf('a')).toBe(rows[1]!.indexOf('y'));
    expect(rows[0]!.indexOf('b')).toBe(rows[1]!.indexOf('x'));
  });

  it('knows an import that a longer way already says, and keeps one that goes against the order', () => {
    const uses = [use('a', 'b'), use('b', 'c'), use('a', 'c'), { ...use('c', 'a'), against: true as const }];
    const { implied } = layoutOf({ parts: [part('a', 0), part('b', 1), part('c', 2)], uses });
    expect([...implied].map((u) => `${u.from} ${u.to}`)).toEqual(['a c']);
  });

  it('calls a part by its own name, after the folder it is in', () => {
    expect(partName('apps/server', null)).toEqual({ in: 'apps/', name: 'server' });
    expect(partName('apps/server/src/routes', 'apps/server')).toEqual({ in: 'src/', name: 'routes' });
    expect(partName('packages/core', 'apps/server')).toEqual({ in: 'packages/', name: 'core' });
    expect(partName('apps/server/src/*', 'apps/server')).toEqual({ in: '', name: 'src, the rest' });
    expect(partName('*', null)).toEqual({ in: '', name: 'the rest' });
  });
});

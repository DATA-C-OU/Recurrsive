/**
 * A chart is drawn when it is shown. The chart library reveals a series by
 * animation unless told not to: found in production on 2026-12-24, where a
 * project's Health chart stood with its grid and no line a second and a half
 * after the page was idle, and a page that refreshes when the server reports
 * an event would replay it. Every series of every chart says so itself, so a
 * new chart cannot forget.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') return [];
    return statSync(path).isDirectory() ? files(path) : /\.tsx$/.test(name) ? [path] : [];
  });
}

/** The elements of the chart library that draw data and animate its arrival by default. */
const SERIES = /<(Area|Line|Bar|Pie|Radar|RadialBar|Scatter|Funnel|Treemap|Sankey)\b(?![A-Za-z])[^>]*>/g;

describe('charts', () => {
  it('draw their series at once: none animates its arrival', () => {
    expect('<Area dataKey="score" />'.match(SERIES)).toHaveLength(1);
    expect('<BarChart data={rows}>'.match(SERIES)).toBeNull();
    const charts = files(SRC).filter((file) => /from ["']recharts["']/.test(readFileSync(file, 'utf8')));
    expect(charts.length).toBeGreaterThan(0);
    const animated = charts.flatMap((file) =>
      (readFileSync(file, 'utf8').match(SERIES) ?? []).filter((el) => !el.includes('isAnimationActive={false}')).map((el) => `${relative(SRC, file)}: ${el.slice(0, 60)}`));
    expect(animated).toEqual([]);
  });
});

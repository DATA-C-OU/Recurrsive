/**
 * A place is written one way on every page: by `PlaceText`, which lets a
 * long path wrap after a slash and keeps each stretch of its lines whole.
 * Found in production on 2026-12-24: an opportunity's page wrapped
 * "…/add_agent_form.tsx:92" and "9–936", which reads as line 92.
 */

import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PlaceText } from '../../components/code-block';

const SRC = join(__dirname, '..', '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') return [];
    return statSync(path).isDirectory() ? files(path) : name.endsWith('.tsx') ? [path] : [];
  });
}

/** The paragraph a place was written into: each render has its own container. */
const written = (name: string, strong = false): Element => render(<p><PlaceText name={name} strong={strong} /></p>).container;

describe('a place', () => {
  it('reads as its name, whatever it is written in', () => {
    for (const name of ['a.ts', 'src/a.ts:12', 'src/deep/er/a.ts:12–14', 'src/a.ts:12, 15–17, 30', 'The whole project', 'src/a.ts#Thing.method', '@scope/name']) {
      const { textContent } = written(name);
      expect(textContent).toBe(name);
    }
  });

  it('may wrap after each slash of its path', () => {
    const p = written('ui/src/components/agents/add_agent_form.tsx:929–936');
    expect(p.querySelectorAll('wbr')).toHaveLength(4);
    // each break stands right after its slash
    expect([...p.querySelectorAll('wbr')].map((b) => b.previousSibling?.textContent)).toEqual(['ui/', 'src/', 'components/', 'agents/']);
  });

  it('keeps each stretch of its lines whole, and may wrap between two', () => {
    const whole = (name: string) => [...written(name).querySelectorAll('[data-testid="place-lines"] > span')].map((s) => [s.className, s.textContent]);
    expect(whole('src/a.ts:12')).toEqual([['whitespace-nowrap', ':12']]);
    expect(whole('src/a.ts:929–936')).toEqual([['whitespace-nowrap', ':929–936']]);
    expect(whole('src/a.ts:12, 15–17, 10234–10301')).toEqual([
      ['whitespace-nowrap', ':12,'],
      ['whitespace-nowrap', '15–17,'],
      ['whitespace-nowrap', '10234–10301'],
    ]);
    // a model's citation writes a range with a hyphen
    expect(whole('src/a.ts:12-14')).toEqual([['whitespace-nowrap', ':12-14']]);
  });

  it('has no lines when it names none', () => {
    for (const name of ['src/a.ts', 'src/a.ts#Thing', 'The whole project', 'pkg:npm/zod', 'https://example.test/a/b']) {
      expect(written(name).querySelector('[data-testid="place-lines"]')).toBeNull();
    }
  });

  it('sets the file and its lines apart from its directories when asked', () => {
    expect(written('src/deep/a.ts:3', true).querySelector('span.font-semibold')?.textContent).toBe('a.ts:3');
    expect(written('src/deep/a.ts:3').querySelector('span.font-semibold')).toBeNull();
  });

  /**
   * The whole rule: what holds a place (a place's name, a file, a location,
   * a qualified name, where a citation or a suppression points) is never put
   * into a page as it is. A page that did would wrap it anywhere.
   */
  it('is put into a page through PlaceText alone', () => {
    const STRAIGHT = /(?<![=$])\{(?:placeName\([^{}]*\)|(?:[\w?]+\.)+(?:file|location|qualified_name|first_place|at))\}/;
    expect(STRAIGHT.test('<code>{placeName(place)}</code>')).toBe(true);
    expect(STRAIGHT.test('<code className="x">{f.location}</code>')).toBe(true);
    expect(STRAIGHT.test('found in {e.source_location?.file}')).toBe(true);
    expect(STRAIGHT.test('at <code>{i.at}</code>')).toBe(true);
    expect(STRAIGHT.test('<span className="truncate">{item.first_place}</span>')).toBe(true);
    // handed to the component, read into a key, or part of a template: not written
    expect(STRAIGHT.test('<PlaceText name={placeName(l)} />')).toBe(false);
    expect(STRAIGHT.test('<PlaceText name={f.location} />')).toBe(false);
    expect(STRAIGHT.test('key={`${placeName(l)}-${i}`}')).toBe(false);
    expect(STRAIGHT.test('const at = `${step.file}:${step.start_line}`;')).toBe(false);
    const straight = files(SRC).flatMap((file) => readFileSync(file, 'utf8').split('\n').flatMap((line, i) => (STRAIGHT.test(line) ? [`${relative(SRC, file)}:${i + 1}`] : [])));
    expect(straight).toEqual([]);
  });
});

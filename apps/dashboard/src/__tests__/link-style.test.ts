/**
 * A link in the brand color is told from the text around it by more than its
 * color: every one is written with the one link style, `text-link`, which is
 * always underlined (WCAG 1.4.1). Found in production on 2026-12-18: with the
 * shared brand tokens the violet was too close to the body text's lightness,
 * and links styled `text-accent-purple hover:underline` were told from their
 * sentence by color alone.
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

/** Each link's opening tag with its class list: `<Link … className="…">` and `<a … className="…">`. */
function links(text: string): string[] {
  return [...text.matchAll(/<(?:Link|a)\b[^>]*?className=(?:"([^"]*)"|\{`([^`]*)`\})/g)].map((m) => m[1] ?? m[2] ?? '');
}

describe('the link style', () => {
  it('is defined once, and always underlined', () => {
    const css = readFileSync(join(SRC, 'app/globals.css'), 'utf8');
    const rule = /@utility text-link \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('text-decoration-line: underline;');
    expect(rule).toContain('color: var(--color-accent-purple);');
  });

  it('is what every link in the brand color is written with, unless it is drawn as a button', () => {
    expect(links('<Link href="/x" className="text-accent-purple hover:underline">x</Link> <a className="text-link" href="y">y</a>')).toEqual(['text-accent-purple hover:underline', 'text-link']);
    const colorOnly: string[] = [];
    for (const file of files(SRC)) {
      for (const classes of links(readFileSync(file, 'utf8'))) {
        // a link drawn as a button (its own border or background) is not read as part of a sentence
        if (/\btext-accent-purple\b/.test(classes) && !/\b(bg|border)-/.test(classes)) colorOnly.push(`${relative(SRC, file)}: ${classes}`);
      }
    }
    expect(colorOnly).toEqual([]);
  });
});

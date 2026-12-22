/**
 * The code a component holds, given back at its place: every position in what
 * is parsed is the same position in the file, and only code is kept.
 */

import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { codeLines, embeddedCode } from '../extract/embedded.js';

/** The lines of the code that are not blank, with the line each is on (from 1). */
const kept = (code: string): Array<[number, string]> => code.split('\n').map((line, i): [number, string] => [i + 1, line.trimEnd()]).filter(([, line]) => line.trim() !== '');

describe('the code of a component', () => {
  it('is the script of a Vue component, at its lines and columns, with the markup and the styles blanked', () => {
    const vue = [
      '<template>',
      '  <button @click="save">Save</button>',
      '</template>',
      '',
      '<script setup lang="ts">',
      "import { send } from './send';",
      '  const save = () => send();',
      '</script>',
      '',
      '<style scoped>',
      'button { color: red; }',
      '</style>',
      '',
    ].join('\n');
    const { code, kind } = embeddedCode('vue', vue);
    expect(kind).toBe(ts.ScriptKind.TS);
    expect(code.length).toBe(vue.length);
    expect(kept(code)).toEqual([[6, "import { send } from './send';"], [7, '  const save = () => send();']]);
    expect(codeLines('vue', vue)).toEqual([{ first: 5, last: 8, side: 'client' }]);
  });

  it('keeps both scripts of a Svelte component, and is JavaScript when none names a language', () => {
    const svelte = '<script module>\n  export const prerender = true;\n</script>\n<script>\n  let count = $state(0);\n</script>\n<p>{count}</p>\n';
    const { code, kind } = embeddedCode('svelte', svelte);
    expect(kind).toBe(ts.ScriptKind.JS);
    expect(kept(code)).toEqual([[2, '  export const prerender = true;'], [5, '  let count = $state(0);']]);
    expect(codeLines('svelte', svelte)).toEqual([{ first: 1, last: 3, side: 'client' }, { first: 4, last: 6, side: 'client' }]);
  });

  it('reads a tag whose attributes hold what looks like its end', () => {
    const vue = '<script setup lang="ts" generic="T extends Map<string, number>">\nconst n = 1;\n</script>\n';
    expect(kept(embeddedCode('vue', vue).code)).toEqual([[2, 'const n = 1;']]);
    const svelte = "<script lang='ts' data-note={a > b ? '>' : '<'}>\nlet a = 1;\n</script>\n";
    expect(kept(embeddedCode('svelte', svelte).code)).toEqual([[2, 'let a = 1;']]);
    expect(embeddedCode('svelte', svelte).kind).toBe(ts.ScriptKind.TS);
  });

  it('takes the frontmatter of an Astro component as the server\'s and its script elements as the browser\'s', () => {
    const astro = [
      '---',
      "import Layout from '../layouts/Layout.astro';",
      "const user = await fetch('https://api.example.com/me').then((r) => r.json());",
      '---',
      '<Layout title="Home">',
      '  <p>{user.name}</p>',
      '</Layout>',
      '<script>',
      "  document.querySelector('p')?.addEventListener('click', () => fetch('/api/seen'));",
      '</script>',
      '',
    ].join('\n');
    const { code, kind } = embeddedCode('astro', astro);
    expect(kind).toBe(ts.ScriptKind.TS);
    expect(kept(code).map(([line]) => line)).toEqual([2, 3, 9]);
    expect(codeLines('astro', astro)).toEqual([{ first: 2, last: 4, side: 'server' }, { first: 8, last: 10, side: 'client' }]);
  });

  it('holds no code where the file has none: no script, data in a script element, an element that never closes', () => {
    const blank = (language: string, text: string): boolean => embeddedCode(language, text).code.trim() === '';
    expect(blank('vue', '<template><p>Hello</p></template>\n')).toBe(true);
    expect(codeLines('vue', '<template><p>Hello</p></template>\n')).toEqual([]);
    expect(blank('astro', '<script type="application/ld+json">{"@type": "Person"}</script>\n')).toBe(true);
    expect(blank('svelte', '<script src="/widget.js" />\n<p>x</p>\n')).toBe(true);
    expect(blank('svelte', '<script>\nlet open = true;\n')).toBe(true);
    // A script element the markup comments out, and the one after the comment
    const commented = '<!-- <script>\nold();\n</script> -->\n<p>x</p>\n<script>\nnow();\n</script>\n<!-- never closed <script>\nlost();\n</script>\n';
    expect(kept(embeddedCode('svelte', commented).code)).toEqual([[6, 'now();']]);
    // Markup that only starts like one
    expect(blank('vue', '<template><scripted-thing /></template>\n')).toBe(true);
    // An Astro file whose dashes open no frontmatter
    expect(blank('astro', '--- not frontmatter\n<p>x</p>\n')).toBe(true);
  });

  it('keeps every line break as it is written, so a line is the same line', () => {
    const vue = '<template>\r\n  <p>x</p>\r\n</template>\r\n<script>\r\nconst a = 1;\r\n</script>\r\n';
    const { code } = embeddedCode('vue', vue);
    expect(code.length).toBe(vue.length);
    expect(code.split('\r\n').length).toBe(vue.split('\r\n').length);
    expect(code.split('\r\n')[4]).toBe('const a = 1;');
    expect(codeLines('vue', vue)).toEqual([{ first: 4, last: 6, side: 'client' }]);
  });

  it('reads a large file in time that grows with its size', () => {
    // a megabyte of each shape: read again from every tag, any of them would take minutes and run out of the test's time
    // Tags that are none, tags that never close, values whose quote never closes, a frontmatter that never ends
    for (const piece of ['<script', '<script ', '<script a="', '<script a={', '<script>', '<script></script>', '<!----><script></script>']) {
      expect(embeddedCode('svelte', `${piece.repeat(50_000)}\n${'<p class=a>'.repeat(50_000)}`).code.trim()).toBe('');
    }
    expect(embeddedCode('astro', `---\n${'const a = 1;\n'.repeat(50_000)}`).code.trim()).toBe('');
    expect(codeLines('svelte', `${'<script>\n</script>\n'.repeat(50_000)}`)).toHaveLength(50_000);
  });
});

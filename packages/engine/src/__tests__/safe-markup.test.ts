/**
 * HTML written into a page is found where somebody else could have written
 * markup into it, and no longer found once it is done as the rule advises:
 * sanitized or escaped on its way, in the same file or by a function of
 * another. Found on the rule's own advice: "sanitize with DOMPurify" left the
 * finding where it was.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';

const roots: string[] = [];
afterAll(async () => { for (const root of roots) await rm(root, { recursive: true, force: true }); });

/** The lines of a project the rule finds, each with its severity. */
async function found(files: Record<string, string[]>): Promise<string[]> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-markup-'));
  roots.push(root);
  for (const [path, lines] of Object.entries({ 'package.json': ['{ "name": "page", "version": "1.0.0", "private": true }'], ...files })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), `${lines.join('\n')}\n`);
  }
  const run = await analyzeProject(root);
  return run.findings.filter((f) => f.metadata?.['rule_id'] === 'security.html-injection')
    .flatMap((f) => f.locations.map((l) => `${l.file}:${l.start_line} ${l.severity ?? f.severity}`)).sort();
}
const inDiv = (value: string): string => `export const A${value.length} = ({ html }: { html: string }) => <div dangerouslySetInnerHTML={{ __html: ${value} }} />;`;

describe('HTML that was made safe on its way', () => {
  it('is not found, by whichever of the ways it was', async () => {
    expect(await found({ 'src/page.tsx': [
      "import DOMPurify from 'isomorphic-dompurify';", "import clean from 'sanitize-html';", "import xss, { filterXSS } from 'xss';", "import { encode } from 'he';", "import hljs from 'highlight.js/lib/core';", "import { codeToHtml } from 'shiki';", "import _ from 'lodash';",
      ...['DOMPurify.sanitize(html)', "clean(html, { allowedTags: ['b'] })", 'xss(html).trim()', 'filterXSS(html) + "<hr>"', '`<b>${encode(html)}</b>`', "hljs.highlight(html, { language: 'ts' }).value", "await codeToHtml(html, { lang: 'ts' })", '_.escape(html)',
        "JSON.stringify(html).replace(/</g, '\\\\u003c')", "html.replaceAll('<', '&lt;')", "html.replace(/[&<>\"]/g, '')", "html ? DOMPurify.sanitize(html) : '<i>none</i>'", '`${html.length} of ${Number(html)}`', 'html && DOMPurify.sanitize(html)'].map(inDiv),
    ] })).toEqual([]);
  });

  it('is followed through what keeps it: a name, a variable, a memo, a function of the file or of another', async () => {
    expect(await found({
      'src/markdown.ts': ["import DOMPurify from 'dompurify';", "import { marked } from 'marked';", "import { wrapped } from './wrap';",
        'export const renderMarkdown = (text: string) => DOMPurify.sanitize(marked.parse(text));', "export default function note(text: string) { if (!text) return ''; return wrapped(renderMarkdown(text)); }"],
      'src/wrap.ts': ['export function wrapped(inner: string) { return `<p>${escapeHtml(inner)}</p>`; }', "const escapeHtml = (s: string) => s.replace(/</g, '&lt;');"],
      'src/index.ts': ["export { renderMarkdown as markdown } from './markdown';"],
      'src/page.tsx': [
        "import { useMemo } from 'react';", "import DOMPurify from 'dompurify';", "import note from './markdown';", "import { markdown } from './index';", "import * as md from './markdown';",
        'const local = (s: string) => { const kept = DOMPurify.sanitize(s); return `<p>${kept}</p>`; };',
        'const createMarkup = (s: string) => ({ __html: DOMPurify.sanitize(s) });',
        'export function Page({ html }: { html: string }) {',
        '  const memo = useMemo(() => DOMPurify.sanitize(html), [html]);', '  const asked = useMemo(() => ({ __html: local(html) }), [html]);', "  let later = '';", '  if (html) later = DOMPurify.sanitize(html);',
        '  return <>', ...['{ __html: memo }', 'asked', '{ __html: later }', '{ __html: local(html) }', 'createMarkup(html)', '{ __html: note(html) }', '{ __html: markdown(html) }', '{ __html: md.renderMarkdown(html) }'].map((v) => `    <p dangerouslySetInnerHTML={${v}} />`), '  </>;', '}',
        'export function put(el: HTMLElement, html: string) { el.innerHTML = markdown(html); }',
      ],
    })).toEqual([]);
  });

  it('is found where a part of it was not, or what looks like it is something else', async () => {
    const left = [
      'html', 'DOMPurify.sanitize(html) + html', '`${DOMPurify.sanitize(html)}${html}`', 'html ? DOMPurify.sanitize(html) : html', 'DOMPurify.sanitize(html) || html', 'he.decode(html)', 'unescape(html)', "html.replace(/<script>/g, '')", "html.replace('<', '')", "html.replace(/[^<]/g, '')",
      'JSON.stringify(html)', 'marked.parse(DOMPurify.sanitize(html))', 'render(html)', 'nobody(html)', 'sanitizeName(html)', 'useMemo(() => html, [html])', 'twice(html)',
    ];
    const lines = ["import DOMPurify from 'dompurify';", "import he from 'he';", "import { marked } from 'marked';", "import { useMemo } from 'react';", "import { render } from './render';", "import { nobody } from './not-there';", "import { sanitizeName } from './names';",
      'const twice = (s: string): string => (s ? twice(s) : s);'];
    expect(await found({
      'src/page.tsx': [...lines, ...left.map(inDiv)],
      // One of its answers is as it came
      'src/render.ts': ["import DOMPurify from 'dompurify';", 'export function render(text: string) { if (text.length > 9) return text; return DOMPurify.sanitize(text); }'],
      'src/names.ts': ["export const sanitizeName = (s: string) => s.replace(/\\s+/g, '-');"],
    })).toEqual(left.map((_, i) => `src/page.tsx:${lines.length + i + 1} medium`).sort());
  });
});

describe('HTML the request writes', () => {
  it('is high in JSX as it is in an assignment, however the object is handed over, and not once it was made safe', async () => {
    expect(await found({
      'src/server.tsx': [
        "import express from 'express';", "import DOMPurify from 'isomorphic-dompurify';", "import { renderToString } from 'react-dom/server';", 'const app = express();', 'const asked = (html: string) => ({ __html: html });',
        "app.get('/a', (req, res) => { res.send(renderToString(<div dangerouslySetInnerHTML={{ __html: `<b>${req.query.q}</b>` }} />)); });",
        "app.get('/b', (req, res) => { const markup = { __html: req.query.q as string }; res.send(renderToString(<div dangerouslySetInnerHTML={markup} />)); });",
        "app.get('/c', (req, res) => { res.send(renderToString(<div dangerouslySetInnerHTML={asked(req.query.q as string)} />)); });",
        "app.get('/d', (req, res) => { res.send(renderToString(<div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(req.query.q as string) }} />)); });",
      ],
    })).toEqual(['src/server.tsx:6 high', 'src/server.tsx:7 high', 'src/server.tsx:8 high']);
  });
});

describe('CSS a component writes into a style element', () => {
  it('is low while no request reaches it, and as grave as any other HTML once one does', async () => {
    expect(await found({
      'src/chart.tsx': ['export const Colors = ({ css }: { css: string }) => <style dangerouslySetInnerHTML={{ __html: css }} />;', 'export const Text = ({ css }: { css: string }) => <div dangerouslySetInnerHTML={{ __html: css }} />;'],
      'src/theme.ts': ["export function theme(css: string) {", "  const style = document.createElement('style');", '  style.innerHTML = css;', '  document.head.append(style);', '}'],
      'src/preview.tsx': ["import { useSearchParams } from 'next/navigation';", 'export function Preview() {', '  const searchParams = useSearchParams();', "  return <style dangerouslySetInnerHTML={{ __html: searchParams.get('css') ?? '' }} />;", '}'],
    })).toEqual([ 'src/chart.tsx:1 low', 'src/chart.tsx:2 medium', 'src/preview.tsx:4 high', 'src/theme.ts:3 low']);
  });
});

/**
 * Text written in the file carries no data. Found on a repository the rules
 * had never run on: an inline script that is a module-level template built
 * from two constant colors was reported as an HTML injection point, and a
 * model call that turns the SDK's telemetry on was reported as unobserved.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';

const html = (source: string) => extractTypeScript('src/page.tsx', source).dangerous.map((d) => `${d.kind} ${d.dynamic ? 'dynamic' : 'written'}`);

describe('HTML put into a page', () => {
  it('is written text when it is a literal, or a constant made only of literals and other such constants', () => {
    expect(html([
      "const LIGHT = 'hsl(0 0% 100%)';",
      "const DARK = 'hsl(240deg 10% 3.92%)';",
      'const SCRIPT = `(function () { set(${DARK}, ${LIGHT}); })()`;',
      'export const Head = () => <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;',
      "export const Note = () => <p dangerouslySetInnerHTML={{ __html: '<b>fixed</b>' }} />;",
      "export const Both = ({ dark }: { dark: boolean }) => <p dangerouslySetInnerHTML={{ __html: dark ? DARK : 'none' + LIGHT }} />;",
    ].join('\n'))).toEqual(['dangerously_set_inner_html written', 'dangerously_set_inner_html written', 'dangerously_set_inner_html written']);
  });

  it('is dynamic when anything in it is computed, however it is named', () => {
    expect(html([
      "const LIGHT = 'white';",
      'const fromServer = render();',
      'const SCRIPT = `set(${LIGHT}, ${fromServer})`;',
      'export const A = ({ body }: { body: string }) => <div dangerouslySetInnerHTML={{ __html: body }} />;',
      'export const B = () => <div dangerouslySetInnerHTML={{ __html: SCRIPT }} />;',
      'export const C = ({ markup }: { markup: { __html: string } }) => <div dangerouslySetInnerHTML={markup} />;',
      // a parameter of the same name as a constant is the parameter
      'export const D = (LIGHT: string) => <div dangerouslySetInnerHTML={{ __html: LIGHT }} />;',
      'let changing = "a"; export const E = () => <div dangerouslySetInnerHTML={{ __html: changing }} />;',
    ].join('\n'))).toEqual(Array.from({ length: 5 }, () => 'dangerously_set_inner_html dynamic'));
  });

  it('reads an innerHTML assignment the same way', () => {
    expect(html([
      "const EMPTY = '';",
      'export function clear(el: HTMLElement, text: string) {',
      '  el.innerHTML = EMPTY;',
      "  el.innerHTML = '<br>';",
      '  el.innerHTML = text;',
      '}',
    ].join('\n'))).toEqual(['inner_html dynamic']);
  });

  it('ignores <style dangerouslySetInnerHTML> unless request data reaches it', () => {
    const css = extractTypeScript('src/chart.tsx', [
      'export function ChartStyle({ css }: { css: string }) {',
      '  return <style dangerouslySetInnerHTML={{ __html: css }} />;',
      '}',
    ].join('\n')).dangerous.filter((d) => d.kind === 'dangerously_set_inner_html');
    expect(css).toEqual([]);

    const div = extractTypeScript('src/card.tsx', [
      'export function Card({ markup }: { markup: string }) {',
      '  return <div dangerouslySetInnerHTML={{ __html: markup }} />;',
      '}',
    ].join('\n')).dangerous.filter((d) => d.kind === 'dangerously_set_inner_html');
    expect(div).toHaveLength(1);
  });
});

describe('a model call that traces itself', () => {
  const call = (options: string) => extractTypeScript('src/ask.ts', [
    "import { streamText } from 'ai';",
    "import { openai } from '@ai-sdk/openai';",
    `export const ask = (prod: boolean) => streamText({ model: openai('gpt-4o'), prompt: 'hi'${options} });`,
  ].join('\n')).llmCalls[0];

  it('is known by the telemetry option, under either of its names', () => {
    expect(call(", telemetry: { functionId: 'ask', isEnabled: prod }")).toMatchObject({ telemetry: true });
    expect(call(', experimental_telemetry: { isEnabled: true }')).toMatchObject({ telemetry: true });
  });

  it('is not when the option is absent, written as nothing, or turned off', () => {
    expect(call('')).not.toHaveProperty('telemetry');
    expect(call(', telemetry: undefined')).not.toHaveProperty('telemetry');
    expect(call(', experimental_telemetry: { isEnabled: false }')).not.toHaveProperty('telemetry');
  });
});

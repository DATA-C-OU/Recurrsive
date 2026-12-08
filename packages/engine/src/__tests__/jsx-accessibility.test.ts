/**
 * Click handlers on non-interactive elements: a control people activate
 * needs a keyboard equivalent; a wrapper that only stops the event from
 * reaching a parent is not a control.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';

const flagged = (jsx: string): number[] =>
  extractTypeScript('src/x.tsx', `export const X = ({ open }: { open: () => void }) => (\n<section>\n${jsx}\n</section>\n);\n`)
    .accessibility.filter((a) => a.kind === 'click_on_non_interactive').map((a) => a.loc.line);

describe('click handlers on non-interactive elements', () => {
  it('flags a div that does something on click and has no role or key handler', () => {
    expect(flagged('<div onClick={open}>Open</div>')).toEqual([3]);
    expect(flagged('<div onClick={() => open()}>Open</div>')).toEqual([3]);
    expect(flagged('<div onClick={(e) => { e.stopPropagation(); open(); }}>Open</div>')).toEqual([3]);
  });

  it('does not flag a wrapper that only stops or prevents the event', () => {
    expect(flagged('<div onClick={e => e.stopPropagation()}><button onClick={open}>Open</button></div>')).toEqual([]);
    expect(flagged('<div onClick={(e) => { e.stopPropagation(); e.preventDefault(); }}>x</div>')).toEqual([]);
    expect(flagged('<span onClick={function (e) { e.stopPropagation(); }}>x</span>')).toEqual([]);
  });

  it('still flags a handler that is named elsewhere, or does nothing at all', () => {
    // What a named handler does is not known here, and an empty one is still a click target
    expect(flagged('<div onClick={stop}>x</div>')).toEqual([3]);
    expect(flagged('<div onClick={() => {}}>x</div>')).toEqual([3]);
  });

  it('never flags an element with a role or a key handler, or a button', () => {
    expect(flagged('<div role="button" tabIndex={0} onClick={open}>x</div>')).toEqual([]);
    expect(flagged('<div onClick={open} onKeyDown={open}>x</div>')).toEqual([]);
    expect(flagged('<button onClick={open}>x</button>')).toEqual([]);
  });
});

/**
 * Text as the engine and the model write it, on a page: code between
 * backticks, and a path that may wrap after a slash, in a sentence as in a
 * place's name. Found in production on 2026-12-25, on a phone: a statement's
 * path broke in the middle of a name, "agents/_c" and "omponents/…".
 */

import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { afterSlashes, Inline } from '../../components/inline';
import { Callout } from '../../components/callout';

const shown = (text: string): Element => render(<p><Inline text={text} /></p>).container.firstElementChild!;

describe('a path in a sentence', () => {
  it('reads as it was written, and may wrap after each slash that something follows', () => {
    const text = '2 clickable <div> elements in ui/src/app/(dashboard)/agents/_components/add_agent_form.tsx lack keyboard support.';
    const p = shown(text);
    expect(p.textContent).toBe(text);
    expect([...p.querySelectorAll('wbr')].map((b) => b.previousSibling?.textContent?.split(' ').at(-1))).toEqual(['ui/', 'src/', 'app/', '(dashboard)/', 'agents/', '_components/']);
  });

  it('may wrap the same inside code, and an address after its slashes', () => {
    const p = shown('Set `apps/server/.env` from https://api.example.test/v1/status first.');
    expect(p.textContent).toBe('Set apps/server/.env from https://api.example.test/v1/status first.');
    expect(p.querySelector('code')?.querySelectorAll('wbr')).toHaveLength(2);
    // after "https://", not between its two slashes
    expect([...p.querySelectorAll(':scope > wbr')].map((b) => b.previousSibling?.textContent?.split(' ').at(-1))).toEqual(['https://', 'api.example.test/', 'v1/']);
  });

  it('adds nothing where no path stands: a slash before a space, a sentence without one', () => {
    for (const text of ['One of them and/ or the other.', 'Nothing here names a file.', 'It ends with a slash/']) {
      expect(shown(text).querySelectorAll('wbr')).toHaveLength(0);
      expect(afterSlashes(text)).toBe(text);
    }
  });
});

describe('a notice with something to press', () => {
  it('keeps a line\'s worth of room for its words, and lets what is pressed go under them', () => {
    const { container } = render(<Callout tone="info" title="This project was analyzed by a different version." action={<button type="button">Analyze again</button>}>What is shown is what that version found.</Callout>);
    const [icon, body] = [...container.firstElementChild!.children];
    expect(icon?.tagName.toLowerCase()).toBe('svg');
    // the words and the button wrap as two rows of one column, beside the icon: the button stands under the words, not under the icon
    expect(body?.className).toContain('flex-wrap');
    const [words, pressed] = [...body!.children];
    expect(words?.className).toContain('basis-64');
    expect(words?.textContent).toBe('This project was analyzed by a different version.What is shown is what that version found.');
    expect(pressed?.textContent).toBe('Analyze again');
  });
});

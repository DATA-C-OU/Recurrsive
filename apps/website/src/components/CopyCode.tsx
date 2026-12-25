'use client';

import { useEffect, useState } from 'react';

/** How long a button says what it did before it can say it again. */
const SAID_MS = 2_500;

/** Puts a block's code on the clipboard; where the browser gives none, selects it, so that a person's own keys copy it. */
async function copy(code: HTMLElement): Promise<'Copied' | 'Selected'> {
  try {
    await navigator.clipboard.writeText(code.textContent ?? '');
    return 'Copied';
  } catch {
    getSelection()?.selectAllChildren(code);
    return 'Selected';
  }
}

/**
 * What makes the Copy button of every code block of the site work, once for
 * the page: a block is plain HTML (`Code`), and its button shows only when
 * there is something to answer it.
 */
export function CopyCode() {
  const [said, setSaid] = useState('');
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const onClick = (e: MouseEvent): void => {
      const button = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.code-copy') : null;
      const code = button?.closest('.code-figure')?.querySelector<HTMLElement>('pre code');
      if (!button || !code) return;
      void copy(code).then((done) => {
        button.dataset['said'] = done;
        setSaid(done);
        timers.add(setTimeout(() => { delete button.dataset['said']; setSaid(''); }, SAID_MS));
      });
    };
    document.addEventListener('click', onClick);
    document.documentElement.dataset['copies'] = '';
    return () => {
      document.removeEventListener('click', onClick);
      delete document.documentElement.dataset['copies'];
      timers.forEach(clearTimeout);
    };
  }, []);
  return <p role="status" className="only-said">{said}</p>;
}

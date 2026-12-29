/** Copying a code block: every block of the site by one listener, and what happens where the browser gives no clipboard. */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CopyCode } from '@/components/CopyCode';
import { Code } from '@/components/DocPage';
import { toMarkdown } from '@/lib/markdown';
import { PRODUCT } from '@/lib/product';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const page = () => render(<><Code label="Install">{'pnpm install\npnpm build'}</Code><Code label="Next">{`${PRODUCT.command} next`}</Code><Code>{`${PRODUCT.command} analyze [path]`}</Code><CopyCode /></>);

describe('the Copy button of a code block', () => {
  it('copies that block, whole, and says so to whoever cannot see it', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    page();
    expect(screen.getByText('Install').tagName).toBe('FIGCAPTION'); // what the block is, for everyone
    expect(screen.getAllByRole('button')).toHaveLength(2); // how a command is written is not a thing to paste
    fireEvent.click(screen.getByRole('button', { name: 'Copy: Install' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Copied'));
    expect(writeText.mock.calls).toEqual([['pnpm install\npnpm build']]);
    fireEvent.click(screen.getByRole('button', { name: 'Copy: Next' }));
    await waitFor(() => expect(writeText.mock.calls.at(-1)).toEqual([`${PRODUCT.command} next`]));
  });

  it('selects the code where the browser gives no clipboard, and says that', async () => {
    vi.stubGlobal('navigator', {});
    page();
    fireEvent.click(screen.getByRole('button', { name: 'Copy: Install' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Selected'));
    expect(getSelection()?.toString()).toBe('pnpm install\npnpm build');
  });

  it('is no part of what the page says as text; what the block is called is', () => {
    expect(toMarkdown(<Code label="Install">{'pnpm install'}</Code>)).toBe('Install\n\n```\npnpm install\n```\n');
  });
});

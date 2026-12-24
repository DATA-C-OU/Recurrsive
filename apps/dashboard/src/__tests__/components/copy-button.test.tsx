/**
 * Copying says what it did, and works where a browser gives no clipboard: a
 * server of one's own reached without HTTPS.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CopyButton } from '../../components/copy-button';

const writeText = vi.fn<(text: string) => Promise<void>>();
const execCommand = vi.fn<(command: string) => boolean>();
let selected = '';

beforeEach(() => {
  selected = '';
  writeText.mockReset().mockResolvedValue(undefined);
  execCommand.mockReset().mockImplementation(() => {
    selected = document.activeElement instanceof HTMLTextAreaElement ? document.activeElement.value : document.querySelector('textarea')?.value ?? '';
    return true;
  });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
  Reflect.deleteProperty(document, 'execCommand');
});

const press = () => fireEvent.click(screen.getByRole('button', { name: 'Copy the secret' }));

describe('a copy button', () => {
  it('copies, and says so in words', async () => {
    render(<CopyButton text="s3cret" name="the secret" label="Copy it" />);
    press();
    expect(writeText).toHaveBeenCalledWith('s3cret');
    expect(await screen.findByRole('status')).toHaveTextContent('Copied');
    expect(execCommand).not.toHaveBeenCalled();
  });

  it('copies without the clipboard a browser gives over HTTPS only, and leaves nothing on the page', async () => {
    Reflect.deleteProperty(navigator, 'clipboard');
    render(<CopyButton text="s3cret" name="the secret" />);
    press();
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(selected).toBe('s3cret');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('says when it could not, and what to do instead', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    execCommand.mockReturnValue(false);
    render(<CopyButton text="s3cret" name="the secret" />);
    press();
    expect(await screen.findByText('Could not copy: select it and copy it by hand')).toBeInTheDocument();
  });
});

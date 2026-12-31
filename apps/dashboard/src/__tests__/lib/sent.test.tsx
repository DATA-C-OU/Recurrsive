/**
 * What a form sends is what its fields hold when it is sent, and no button
 * waits for typing.
 *
 * Three things are held here: the way a form is sent (`sent`), the forms
 * themselves filled without a word to their component, and a guard over every
 * submit button of the dashboard. Only fetch is replaced.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChangePasswordForm } from '../../components/account';
import { AnalyzeRepositories } from '../../components/analyze-repositories';
import { YourApiKeys } from '../../components/api-keys';
import { InvitePeople } from '../../components/invite-people';
import { sent, type Held } from '../../lib/sent';
import { fetchMock, jsonResponse } from '../fixtures';

afterEach(cleanup);

/** A value put in a field as a tool does: the field holds it, and no event tells the component. */
const put = (field: HTMLElement, value: string): void => {
  (field as HTMLInputElement | HTMLTextAreaElement).value = value;
};

describe('the way a form is sent', () => {
  function Form({ onSent, own = false }: { onSent: (name: string, secret: string) => void; own?: boolean }) {
    const [name, setName] = useState('');
    const send = (held: Held) => onSent(held('name', setName), held('secret'));
    return (
      <form onSubmit={(e) => sent(e, send)} noValidate={own} aria-label="A form">
        <input aria-label="Name" name="name" required value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label="Secret" name="secret" required type="password" />
        <output>{name}</output>
        <button type="submit">Send</button>
      </form>
    );
  }

  it('reads each field from the form, and tells the component what it held', () => {
    const onSent = vi.fn();
    const { container } = render(<Form onSent={onSent} />);
    put(screen.getByLabelText('Name'), 'CI');
    put(screen.getByLabelText('Secret'), '   ');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    // A password is taken as written, spaces too
    expect(onSent).toHaveBeenCalledWith('CI', '   ');
    expect(container.querySelector('output')).toHaveTextContent('CI');
  });

  it('takes a required field that holds only spaces as empty, for the browser to say so at the field', () => {
    const onSent = vi.fn();
    render(<Form onSent={onSent} />);
    const name = screen.getByLabelText<HTMLInputElement>('Name');
    put(name, '   ');
    put(screen.getByLabelText('Secret'), 'a secret');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSent).not.toHaveBeenCalled();
    expect(name.validity.valueMissing).toBe(true);
  });

  it('leaves a form that says its own reasons to say this one too', () => {
    const onSent = vi.fn();
    render(<Form onSent={onSent} own />);
    put(screen.getByLabelText('Name'), '   ');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSent).toHaveBeenCalledWith('   ', '');
  });
});

describe('a form filled without a word to its component', () => {
  let requests: Array<{ url: string; method: string; body: unknown }> = [];
  const sent = (method: string, path: string) => requests.filter((r) => r.method === method && r.url.startsWith(path));

  beforeEach(() => {
    requests = [];
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      requests.push({ url: String(url), method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === 'GET') return Promise.resolve(jsonResponse({ data: [], total: 0 }));
      if (String(url).startsWith('/api/v1/api-keys')) return Promise.resolve(jsonResponse({ data: { id: 'k', key: 'rk_shown_once', info: { id: 'k', name: 'CI' } } }, 201));
      if (String(url).startsWith('/api/v1/invites')) return Promise.resolve(jsonResponse({ data: { token: 'a-token', expiresAt: '2027-01-07T00:00:00.000Z' } }, 201));
      if (String(url).startsWith('/api/v1/analyze')) return Promise.resolve(jsonResponse({ data: { id: 'p', slug: 'repo', name: 'repo', status: 'analyzing' } }, 202));
      return Promise.resolve(jsonResponse({ data: {} }));
    });
  });

  it('an API key: its button is ready, an empty name is answered at the field, a name put there is sent', async () => {
    render(<YourApiKeys />);
    const button = await screen.findByRole('button', { name: 'Create key' });
    const name = screen.getByLabelText<HTMLInputElement>('Name');
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(name.validity.valueMissing).toBe(true);
    expect(sent('POST', '/api/v1/api-keys')).toHaveLength(0);
    put(name, '  CI  ');
    fireEvent.click(button);
    expect(await screen.findByText('rk_shown_once')).toBeInTheDocument();
    expect(sent('POST', '/api/v1/api-keys')[0]!.body).toMatchObject({ name: 'CI' });
  });

  it('a new password: each reason is said by the form, and what the fields hold is what is sent', async () => {
    render(<ChangePasswordForm />);
    const button = screen.getByRole('button', { name: 'Change password' });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(await screen.findByText('Enter your current password.')).toBeInTheDocument();
    put(screen.getByLabelText('Current password'), 'the one it has');
    put(screen.getByLabelText(/^New password/), 'a new one, long enough');
    put(screen.getByLabelText('Confirm new password'), 'a new one, long enough');
    fireEvent.click(button);
    expect(await screen.findByText('Password changed.')).toBeInTheDocument();
    expect(requests.find((r) => r.method !== 'GET')!.body).toEqual({ currentPassword: 'the one it has', newPassword: 'a new one, long enough' });
  });

  it('an invitation: addresses put in the field get their links, and what is no address is said', async () => {
    const onInvited = vi.fn();
    render(<InvitePeople onInvited={onInvited} onCancel={() => {}} />);
    const button = screen.getByRole('button', { name: 'Make the link' });
    const field = screen.getByLabelText<HTMLTextAreaElement>(/^Their email address/);
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(field.validity.valueMissing).toBe(true);
    put(field, ',;');
    fireEvent.click(button);
    expect(await screen.findByText(/Enter a valid email address\./)).toBeInTheDocument();
    expect(onInvited).not.toHaveBeenCalled();
    put(field, 'ada@example.com');
    fireEvent.click(button);
    await waitFor(() => expect(onInvited).toHaveBeenCalled());
    expect(onInvited.mock.calls[0]![0]).toEqual([{ who: 'ada@example.com', token: 'a-token', expiresAt: '2027-01-07T00:00:00.000Z' }]);
  });

  it('a repository to analyze: the same way as every other form', async () => {
    const onAsked = vi.fn();
    render(<AnalyzeRepositories onAsked={onAsked} />);
    put(screen.getByLabelText(/^Repository/), 'https://github.com/org/repo');
    fireEvent.click(screen.getByRole('button', { name: 'Analyze' }));
    await waitFor(() => expect(onAsked).toHaveBeenCalled());
    expect(requests.find((r) => r.method === 'POST')!.body).toMatchObject({ gitUrl: 'https://github.com/org/repo' });
  });
});

// ─── The guard ───────────────────────────────────────────────────────────────

const SRC = join(__dirname, '..', '..');

/** Every source file a person's page is drawn from. */
function sources(dir = SRC): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '__tests__') return [];
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sources(path) : entry.name.endsWith('.tsx') ? [path] : [];
  });
}

/** From `at`, the text to the `close` that ends what `open` began there. */
function balanced(text: string, at: number, open: string, close: string): string {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close && --depth === 0) return text.slice(at + 1, i);
  }
  return text.slice(at + 1);
}

/** The opening tags of an element in a file, each with the expressions of its attributes whole. */
function tags(text: string, element: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(new RegExp(`<${element}\\b`, 'g'))) {
    let depth = 0;
    let i = match.index;
    for (; i < text.length; i++) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
      else if (text[i] === '>' && depth === 0) break;
    }
    found.push(text.slice(match.index, i + 1));
  }
  return found;
}

/** What may keep a submit button off: its form is at work, */
const AT_WORK = ['saving', 'submitting', 'busy', 'off', 'checking', 'creating', 'asking', 'deleting', 'state.saving'];
/** or it shows what is saved already. */
const NOTHING_TO_SAVE = ['unchanged', '!changed'];
/** The one button that follows what its field holds, and why. */
const EXCEPT: Record<string, { term: string; why: string }> = {
  'components/ask/box.tsx': { term: '!ready', why: 'The button of a question box shows whether the box heard a question; Enter, and the form sent any other way, ask what the field holds.' },
};

describe('every submit button of the dashboard', () => {
  const files = sources().map((path) => ({ name: relative(SRC, path), text: readFileSync(path, 'utf8') }));

  it('is off only while its form is at work, or when the form shows what is saved already', () => {
    const waits: string[] = [];
    let buttons = 0;
    for (const { name, text } of files) {
      for (const tag of tags(text, 'button')) {
        if (!tag.includes('type="submit"')) continue;
        buttons++;
        const at = tag.indexOf('disabled={');
        if (at < 0) continue;
        for (const term of balanced(tag, at + 'disabled='.length, '{', '}').split('||').map((t) => t.trim())) {
          if (AT_WORK.includes(term) || NOTHING_TO_SAVE.includes(term) || EXCEPT[name]?.term === term) continue;
          waits.push(`${name}: ${term}`);
        }
      }
    }
    expect(waits).toEqual([]);
    // The guard reads the forms there are
    expect(buttons).toBeGreaterThanOrEqual(19);
    for (const [name, { term }] of Object.entries(EXCEPT)) expect(files.find((f) => f.name === name)?.text).toContain(`disabled={${term}}`);
  });

  it('belongs to a form sent the one way, which reads from itself every field written in it', () => {
    const wrong: string[] = [];
    let forms = 0;
    for (const { name, text } of files) {
      for (const opening of tags(text, 'form')) {
        forms++;
        if (!opening.includes('onSubmit={(e) => sent(e, ')) wrong.push(`${name}: a form sent another way`);
      }
      // A field is drawn as itself, or by the component the pages that sign a person in share
      const fields = (within: string) => [...tags(within, 'input'), ...tags(within, 'textarea'), ...tags(within, 'AuthField')].map((tag) => ({ tag, field: /\bname(?:="|: ')([^"']+)["']/.exec(tag)?.[1] }));
      for (const match of text.matchAll(/<form\b/g)) {
        const form = text.slice(match.index, text.indexOf('</form>', match.index));
        // A written field has a name; a choice may be kept by the component, which hears every press
        for (const { tag, field } of fields(form)) if (!field && !/type="(checkbox|radio)"/.test(tag)) wrong.push(`${name}: a field without a name: ${tag.slice(0, 60)}`);
      }
      // And a named field is read from the form, wherever in the file it is drawn: in the form, or in a part of it
      if (!text.includes('<form')) continue;
      for (const { field } of fields(text)) if (field && !text.includes(`held('${field}'`) && !text.includes(`held("${field}"`)) wrong.push(`${name}: ${field} is never read from the form`);
    }
    expect(wrong).toEqual([]);
    // The guard reads the forms there are
    expect(forms).toBeGreaterThanOrEqual(19);
  });
});

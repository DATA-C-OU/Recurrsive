"use client";

/**
 * @module AnalyzeRepositories
 *
 * The one way a repository becomes a project: its address is pasted, and it
 * is analyzed. Several, one per line, are asked for at once and stand in line
 * together. An address that is refused stays in the form with the reason, for
 * whoever pasted it to correct.
 *
 * The button waits for nothing: the form is sent as every form is
 * (lib/sent.ts), with what its fields hold then, whoever or whatever put it
 * there.
 */

import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { Play } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { inputClass } from '@/components/page';
import { triggerAnalyses, type AnalyzeStarted } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { usePersonal } from '@/lib/personal';
import { plural } from '@/lib/format';
import { sent, type Held } from '@/lib/sent';

/** What the server clones, rather than a directory it reads. */
export const isGitUrl = (address: string): boolean => /^(https?|ssh|git):\/\/|^git@/i.test(address);

/** What to analyze at an address, on a branch when one is given: a repository the server clones, or a directory it reads. */
const repositoryAt = (address: string, branch: string): { gitUrl: string; branch?: string } | { path: string } =>
  isGitUrl(address) ? { gitUrl: address, ...(branch ? { branch } : {}) } : { path: address };

/** The addresses in a text: one per line, each once. */
const addressesIn = (text: string): string[] => [...new Set(text.split('\n').map((line) => line.trim()).filter(Boolean))];

export function AnalyzeRepositories({ onAsked, disabled = false, children }: {
  /** Once each has been asked for: those the server took (under way, or waiting their turn), and how many it refused, which stay here to be corrected. */
  onAsked: (asked: AnalyzeStarted[], refused: number) => void;
  disabled?: boolean;
  /** What stands beside the button. */
  children?: ReactNode;
}) {
  const [text, setText] = useState('');
  const [branch, setBranch] = useState('');
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<Array<{ address: string; why: string }>>([]);
  const addresses = addressesIn(text);
  const [only] = addresses.length === 1 ? addresses : [];
  const off = disabled || asking;
  const personal = usePersonal();

  async function ask(held: Held): Promise<void> {
    const entered = addressesIn(held('addresses', setText));
    const on = held('branch', setBranch).trim();
    if (entered.length === 0) return;
    setAsking(true);
    setRefused([]);
    const came = await triggerAnalyses(entered.map((address) => repositoryAt(address, entered.length === 1 ? on : '')));
    const not = came.refused.map(({ request, why }) => ({ address: 'path' in request ? request.path : request.gitUrl, why: errorMessage(why) }));
    setRefused(not);
    setText(not.map((r) => r.address).join('\n'));
    setAsking(false);
    if (came.asked.length > 0) onAsked(came.asked, not.length);
  }

  // Enter analyzes, as in any field with one button; a new line is Shift and Enter, or comes with what is pasted
  function keyed(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    // Sent as the button sends it, so that an empty field is answered the same way
    if (!off) e.currentTarget.form?.requestSubmit();
  }

  return (
    <form onSubmit={(e) => sent(e, ask)} className="space-y-3 text-left" aria-label="Analyze repositories">
      <label className="block text-xs text-muted">
        <span className="mb-1 block">{personal ? 'A folder on this computer, by its whole path, or a repository’s git URL' : 'Repository: its git URL'}. For several, one per line</span>
        <textarea
          name="addresses"
          required
          rows={Math.min(10, Math.max(1, text.split('\n').length))}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={keyed}
          placeholder="https://github.com/org/repo"
          autoComplete="off"
          spellCheck={false}
          disabled={off}
          className={`${inputClass} block resize-none`}
        />
      </label>
      {only && isGitUrl(only) && (
        <label className="block text-xs text-muted">
          <span className="mb-1 block">Branch (its default one when empty)</span>
          <input name="branch" value={branch} onChange={(e) => setBranch(e.target.value)} autoComplete="off" spellCheck={false} disabled={off} className={`${inputClass} max-w-xs`} />
        </label>
      )}
      {refused.length > 0 && (
        <ul role="alert" className="space-y-1 text-sm text-danger">
          {refused.map(({ address, why }) => <li key={address} className="wrap-anywhere"><code>{address}</code>: {why}</li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={off} className={buttonClass('primary')}>
          <Play className="h-4 w-4" aria-hidden="true" />
          {asking ? 'Fetching…' : addresses.length > 1 ? `Analyze ${plural(addresses.length, 'repository', 'repositories')}` : 'Analyze'}
        </button>
        {children}
      </div>
    </form>
  );
}

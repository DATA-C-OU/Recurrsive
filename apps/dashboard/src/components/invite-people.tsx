'use client';

/**
 * @module InvitePeople
 *
 * The one way a person gets in: an admin makes a link and hands it over, and
 * whoever opens it chooses their own password. For someone new, by their
 * address (one, or several at once); for someone with an account, from their
 * row on People. No password is ever chosen for somebody else.
 */

import { useState, type KeyboardEvent } from 'react';
import { UserPlus } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Callout } from '@/components/callout';
import { CopyButton } from '@/components/copy-button';
import { inputClass } from '@/components/page';
import { RoleField } from '@/components/role-field';
import { createInvite } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import type { Role } from '@/lib/auth-context';
import { formatDateTime, plural } from '@/lib/format';
import { sent, type Held } from '@/lib/sent';
import { validateEmail } from '@/lib/validation';

/** The address to hand over: the token follows the `#`, which no server is sent. */
const addressOf = (token: string): string => `${typeof window === 'undefined' ? '' : window.location.origin}/link#${token}`;

/** A link for one person, as it was made. */
export interface LinkFor { who: string; token: string; expiresAt: string }

/** The links just made, shown this once, each with the button that copies it. */
export function HandOver({ links, does, className }: { links: readonly LinkFor[]; /** What whoever opens one does: "join as an analyst". */ does: string; className?: string }) {
  if (links.length === 0) return null;
  const [first] = links;
  return (
    <Callout tone="success" role="status" className={className} title={links.length === 1 ? `A link for ${first!.who} to ${does}` : `${links.length} links, each for one person to ${does}`}>
      <p className="text-muted">
        Hand {links.length === 1 ? 'it' : 'each'} over yourself: no email is sent, and {links.length === 1 ? 'it is' : 'they are'} not shown again. {links.length === 1 ? 'It works' : 'Each works'} once, until {formatDateTime(first!.expiresAt)}.
      </p>
      <ul className="mt-2 space-y-1.5">
        {links.map((l) => (
          <li key={l.token} className="flex items-center gap-2 rounded-md border border-line bg-surface py-1 pl-3 pr-1">
            <span className="min-w-0 flex-1 text-xs">
              {links.length > 1 && <span className="block font-medium text-ink">{l.who}</span>}
              <code className="wrap-anywhere text-ink">{addressOf(l.token)}</code>
            </span>
            <CopyButton text={addressOf(l.token)} name={`the link for ${l.who}`} />
          </li>
        ))}
      </ul>
      {links.length > 1 && (
        <CopyButton text={links.map((l) => `${l.who}: ${addressOf(l.token)}`).join('\n')} name="all the links" label="Copy all" className={`${buttonClass('secondary', 'sm')} mt-2`} />
      )}
    </Callout>
  );
}

/** The addresses in a text as it was pasted: one per line, or as a mail program lists them (`Ada <ada@example.com>, …`); each once. */
export function emailsIn(text: string): string[] {
  const parts = text.split(/[\n,;]/).flatMap((part) => {
    const inside = /<([^<>]+)>/.exec(part)?.[1];
    if (inside) return [inside.trim()];
    const words = part.trim().split(/\s+/).filter(Boolean);
    return words.every((word) => word.includes('@')) ? words : [part.trim()];
  });
  const seen = new Set<string>();
  return parts.filter((email) => email !== '' && !seen.has(email.toLowerCase()) && seen.add(email.toLowerCase()));
}

export function InvitePeople({ onInvited, onCancel }: { /** Once each was asked for: the links made, and how many were refused, which stay here to be corrected. */ onInvited: (links: LinkFor[], role: Role, refused: number) => void; onCancel: () => void }) {
  const [text, setText] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<Array<{ email: string; why: string }>>([]);
  const emails = emailsIn(text);

  async function invite(held: Held): Promise<void> {
    const written = held('emails', setText);
    const entered = emailsIn(written);
    if (entered.length === 0) {
      // Something was written, and none of it is an address
      setRefused([{ email: written.trim(), why: validateEmail(written.trim()) ?? '' }]);
      return;
    }
    setAsking(true);
    setRefused([]);
    const made = new Map<string, LinkFor>();
    const why = new Map<string, string>();
    await Promise.all(entered.map(async (email) => {
      try {
        const invalid = validateEmail(email);
        if (invalid) throw new Error(invalid);
        const { token, expiresAt } = await createInvite(email, role);
        made.set(email, { who: email, token, expiresAt });
      } catch (err) {
        why.set(email, errorMessage(err));
      }
    }));
    const not = [...why].map(([email, reason]) => ({ email, why: reason }));
    const links = entered.flatMap((email) => made.get(email) ?? []); // in the order they were given
    setRefused(not);
    setText(not.map((r) => r.email).join('\n'));
    setAsking(false);
    if (links.length > 0) onInvited(links, role, not.length);
  }

  // Enter invites, as in any field with one button; a new line is Shift and Enter, or comes with what is pasted
  function keyed(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    // Sent as the button sends it, so that an empty field is answered the same way
    if (!asking) e.currentTarget.form?.requestSubmit();
  }

  return (
    <form onSubmit={(e) => sent(e, invite)} className="card grid gap-3 p-4 @3xl/page:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]" aria-label="Invite people">
      <label className="block text-xs text-muted">
        <span className="mb-1 block">Their email address. For several, one per line</span>
        <textarea
          name="emails" required rows={Math.min(10, Math.max(1, text.split('\n').length))} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keyed}
          placeholder="ada@example.com" autoComplete="off" spellCheck={false} disabled={asking} className={`${inputClass} block resize-none`}
        />
      </label>
      <RoleField value={role} onChange={setRole} label={emails.length > 1 ? 'What each may do' : 'What they may do'} />
      {refused.length > 0 && (
        <ul role="alert" className="space-y-1 text-sm text-danger @3xl/page:col-span-2">
          {refused.map(({ email, why }) => <li key={email} className="wrap-anywhere"><code>{email}</code>: {why}</li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 @3xl/page:col-span-2">
        <button type="submit" disabled={asking} className={buttonClass('primary')}>
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          {asking ? 'One moment…' : emails.length > 1 ? `Make ${plural(emails.length, 'link')}` : 'Make the link'}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass('secondary')}>Cancel</button>
        <p className="text-xs text-muted">Each gets a link of their own, and chooses a password by it.</p>
      </div>
    </form>
  );
}

'use client';

/**
 * People: who can get into this workspace and what each may do, and who was
 * invited and is not here yet. One list for both, and one way to add to it.
 */

import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { ConfirmButton } from '@/components/confirm-button';
import { DataView, EmptyState, isEmptyList } from '@/components/data-state';
import { Feedback, type Result } from '@/components/feedback';
import { HandOver, InvitePeople, type LinkFor } from '@/components/invite-people';
import { Rows } from '@/components/opens';
import { Page, inputClass } from '@/components/page';
import { PersonRow } from '@/components/person-row';
import { useApi } from '@/hooks/useApi';
import { createInvite, getInvites, getPeople, revokeInvite, type Invite, type Person } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { formatDateTime, plural } from '@/lib/format';
import { aRole } from '@/lib/navigation';

/** From how many people on a list is searched rather than read. */
const SEARCHED_FROM = 10;

const isCalled = (p: Person, q: string): boolean => [p.displayName, p.username, p.email, p.role].some((text) => text.toLowerCase().includes(q));

/** Someone invited who has not come in: until when the link works, and a new one when it was lost. */
function InvitedRow({ invite: i, onChanged }: { invite: Invite; onChanged: () => void }) {
  const [link, setLink] = useState<LinkFor | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  async function act(what: () => Promise<void>) {
    setResult(null);
    try {
      await what();
      onChanged();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }
  return (
    <li className="space-y-2 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="wrap-anywhere font-medium text-ink">{i.email} <span className="font-normal text-muted">as {aRole(i.role)}</span></p>
          <p className="text-xs text-muted">
            Invited {formatDateTime(i.createdAt)}{i.invitedBy && ` by ${i.invitedBy}`}. {i.status === 'expired' ? `The link ran out ${formatDateTime(i.expiresAt)}` : `The link works until ${formatDateTime(i.expiresAt)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass('secondary', 'sm')} aria-label={`Make a new link for ${i.email}`} onClick={() => void act(async () => { const made = await createInvite(i.email, i.role); setLink({ who: made.email, token: made.token, expiresAt: made.expiresAt }); })}>
            New link
          </button>
          <ConfirmButton variant="secondary" label={`Withdraw the invitation for ${i.email}`} consequence="Its link stops working." confirm="Withdraw" keep="Keep" onConfirm={() => act(() => revokeInvite(i.id))}>
            Withdraw
          </ConfirmButton>
        </div>
      </div>
      <Feedback result={result} />
      {link && <HandOver links={[link]} does={`join as ${aRole(i.role)}`} />}
    </li>
  );
}

export default function PeoplePage() {
  const { user } = useAuth();
  const people = useApi(() => getPeople(), []);
  const invites = useApi(() => getInvites(), []);
  const [inviting, setInviting] = useState(false);
  const [made, setMade] = useState<{ links: LinkFor[]; does: string } | null>(null);
  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();
  const waiting = invites.data ?? [];

  return (
    <Page
      title="People"
      subtitle="Who can get into this workspace, and what each may do."
      actions={!inviting ? (
        <button type="button" onClick={() => { setInviting(true); setMade(null); }} className={buttonClass('primary', 'sm')}>
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          Invite people
        </button>
      ) : undefined}
    >
      {inviting && (
        <InvitePeople
          onCancel={() => setInviting(false)}
          onInvited={(links, role, refused) => {
            setMade({ links, does: `join as ${aRole(role)}` });
            if (refused === 0) setInviting(false);
            invites.reload();
          }}
        />
      )}
      {made && <HandOver {...made} />}
      {invites.error && <Feedback result={{ ok: false, message: `The invitations could not be read: ${errorMessage(invites.error)}` }} />}
      {waiting.length > 0 && (
        <section aria-labelledby="invited">
          <h2 id="invited" className="mb-2 text-sm font-semibold text-ink">Invited, not here yet</h2>
          <ul className="divide-y divide-line rounded-lg border border-edge bg-surface">
            {/* By address: a new link takes the place of the one before, in the row it was asked from */}
            {waiting.map((i) => <InvitedRow key={i.email.toLowerCase()} invite={i} onChanged={invites.reload} />)}
          </ul>
        </section>
      )}
      <DataView state={people} loadingLabel="Reading who is here…" isEmpty={isEmptyList} empty={<EmptyState title="Nobody has an account" description="Accounts appear here once a link is used to join, or someone signs in through an identity provider." />}>
        {(list) => {
          const shown = list.filter((p) => isCalled(p, q)).sort((a, b) => a.createdAt < b.createdAt ? -1 : 1);
          return (
            <section aria-label="People" className="space-y-2">
              {waiting.length > 0 && <h2 className="text-sm font-semibold text-ink">With an account</h2>}
              {list.length >= SEARCHED_FROM && (
                <label className="block max-w-sm text-xs text-muted">
                  <span className="mb-1 block">Find a person among {plural(list.length, 'account')}</span>
                  <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} className={inputClass} />
                </label>
              )}
              {shown.length === 0 ? <p className="text-sm text-muted">Nobody here is called that.</p> : (
                <Rows>
                  {shown.map((p) => <PersonRow key={p.id} person={p} isSelf={p.id === user?.userId} onChanged={people.reload} />)}
                </Rows>
              )}
            </section>
          );
        }}
      </DataView>
    </Page>
  );
}

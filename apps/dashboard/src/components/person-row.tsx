'use client';

/**
 * @module PersonRow
 *
 * One person of the workspace: who they are, what they may do and whether
 * they are signed in, on a line; opened, each browser and key they can get
 * in with, and what an admin can do about it.
 */

import { useState } from 'react';
import Link from 'next/link';
import { KeyRound, LogOut, Trash2 } from 'lucide-react';
import { SessionList } from '@/components/account';
import { AgentList } from '@/components/agents';
import { KeyList } from '@/components/api-keys';
import { buttonClass } from '@/components/button-class';
import { Tag } from '@/components/callout';
import { ConfirmButton } from '@/components/confirm-button';
import { DataView } from '@/components/data-state';
import { Feedback, type Result } from '@/components/feedback';
import { HandOver, type LinkFor } from '@/components/invite-people';
import { Opens } from '@/components/opens';
import { RoleField } from '@/components/role-field';
import { useApi } from '@/hooks/useApi';
import { createPasswordLink, deleteUser, endAgent, getAccess, revokeApiKey, revokeSession, signOutEverywhere, updateUser, type Person } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import type { Role } from '@/lib/auth-context';
import { formatDateTime, humanize, plural } from '@/lib/format';
import { ROLE_MEANING, aRole } from '@/lib/navigation';

/** Whether they are in now, or when they last were. */
function lately(p: Person): string {
  if (p.status === 'disabled') return 'cannot sign in';
  const now = [...(p.sessions > 0 ? [`signed in on ${plural(p.sessions, 'browser')}`] : []), ...(p.apiKeys > 0 ? [plural(p.apiKeys, 'API key')] : [])];
  const last = p.sessions > 0 ? [] : [p.lastSignInAt ? `last signed in ${formatDateTime(p.lastSignInAt)}` : 'no sign-in on record'];
  return [...last, ...now].join(' · ');
}

export function PersonRow({ person: p, isSelf, onChanged }: { person: Person; isSelf: boolean; onChanged: () => void }) {
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  // A role chosen in the list, not yet given: it is said what it allows, and asked
  const [asked, setAsked] = useState<Role | null>(null);
  const [link, setLink] = useState<LinkFor | null>(null);
  const access = useApi(() => getAccess(p.id), [p.id], { enabled: opened && !isSelf });
  const name = p.displayName || p.username;

  async function act(done: string | null, what: () => Promise<unknown>) {
    setBusy(true);
    setResult(null);
    try {
      await what();
      if (done) setResult({ ok: true, message: done });
      onChanged();
      if (opened) access.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Opens
      onOpen={() => setOpened(true)}
      data-testid={`person-${p.username}`}
      summary={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="min-w-0 flex-1 basis-64">
            <span className="block font-medium">{name}{isSelf && <span className="font-normal text-muted"> (you)</span>}</span>
            <span className="block text-xs text-muted">{p.username !== name && `${p.username} · `}{p.email}</span>
          </span>
          <span className="flex min-w-0 basis-72 flex-wrap items-center gap-2 text-xs text-muted">
            <Tag>{humanize(p.role)}</Tag>
            {p.authMethod === 'sso' && <Tag>{p.ssoProvider ?? 'single sign-on'}</Tag>}
            {p.status === 'disabled' && <Tag tone="warning">disabled</Tag>}
            <span>{lately(p)}</span>
          </span>
        </span>
      }
    >
      {isSelf ? (
        <p className="text-sm text-muted">
          Your password, browsers and API keys are under <Link href="/account" className="text-link">Your account</Link>. Another admin can change your role.
        </p>
      ) : (
        <div className="space-y-5">
          <div>
            <RoleField value={asked ?? p.role} label={`Role of ${name}`} className="block max-w-sm text-xs text-muted" onChange={(next) => setAsked(next === p.role ? null : next)} />
            {asked && (
              <div role="group" aria-label={`Make ${name} ${aRole(asked)}`} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-ink">{ROLE_MEANING[asked]} They are signed out, and sign in again with the new role.</span>
                <button type="button" disabled={busy} className={buttonClass('primary', 'sm')} onClick={() => void act(`${name} is now ${aRole(asked)}.`, async () => { await updateUser(p.id, { role: asked }); setAsked(null); })}>
                  Make {name} {aRole(asked)}
                </button>
                <button type="button" disabled={busy} onClick={() => setAsked(null)} className={buttonClass('secondary', 'sm')}>Keep {p.role}</button>
              </div>
            )}
          </div>
          <section>
            <h3 className="text-sm font-medium text-ink">What they can get in with now</h3>
            <DataView state={access} loadingLabel="Reading their sessions and keys…">
              {({ sessions, apiKeys, agents }) => sessions.length + apiKeys.length + agents.length === 0 ? <p className="text-sm text-muted">Nothing: no browser is signed in, and there is no API key and no agent.</p> : (
                <>
                  <SessionList sessions={sessions} onSignOut={(s) => void act('Signed out there.', () => revokeSession(s.id))} />
                  {agents.length > 0 && <AgentList agents={agents} onEnd={(a) => act(`${a.name} acts for them no more.`, () => endAgent(a.id))} />}
                  {apiKeys.length > 0 && <KeyList keys={apiKeys} onRevoke={(k) => act(`Revoked the key ${k.name}.`, () => revokeApiKey(k.id))} />}
                </>
              )}
            </DataView>
          </section>
          <div className="flex flex-wrap items-center gap-2">
            {p.authMethod === 'local' && p.status === 'active' && (
              <button type="button" disabled={busy} className={buttonClass('secondary', 'sm')} onClick={() => void act(null, async () => setLink({ who: name, ...(await createPasswordLink(p.id)) }))}>
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                Link to a new password
              </button>
            )}
            {p.sessions > 0 && (
              <ConfirmButton variant="secondary" disabled={busy} consequence={`${name} is signed out of every browser, and can sign in again. API keys and agents go on working.`} confirm={`Sign ${name} out`} onConfirm={() => act(`${name} is signed out everywhere.`, () => signOutEverywhere(p.id))}>
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out everywhere
              </ConfirmButton>
            )}
            {p.status === 'disabled' ? (
              <button type="button" disabled={busy} onClick={() => void act(`${name} can sign in again.`, () => updateUser(p.id, { status: 'active' }))} className={buttonClass('secondary', 'sm')}>Enable</button>
            ) : (
              <ConfirmButton variant="secondary" disabled={busy} label={`Disable ${name}`} consequence={`${name} cannot sign in, and their sessions, API keys and agents stop working, until an admin enables the account again.`} confirm="Disable account" onConfirm={() => act(`${name} is disabled.`, () => updateUser(p.id, { status: 'disabled' }))}>
                Disable
              </ConfirmButton>
            )}
            <ConfirmButton disabled={busy} label={`Delete ${name}`} consequence={`${name}'s sessions and agents end, their API keys are revoked, and the username and email are freed. To keep the account, disable it instead.`} confirm="Delete account" onConfirm={() => act(null, () => deleteUser(p.id))}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Delete
            </ConfirmButton>
          </div>
          {p.authMethod === 'sso' && <p className="text-xs text-muted">{name} signs in through {p.ssoProvider ?? 'single sign-on'}: there is no password here.</p>}
          <Feedback result={result} />
          {link && <HandOver links={[link]} does="choose a new password" />}
        </div>
      )}
    </Opens>
  );
}

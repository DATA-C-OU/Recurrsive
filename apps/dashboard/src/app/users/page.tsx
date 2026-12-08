'use client';

import { useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { Copy, KeyRound, Plus, Trash2, UserPlus } from 'lucide-react';
import { Page, Section, buttonClass, inputClass } from '@/components/page';
import { ConfirmButton } from '@/components/confirm-button';
import { DataView, EmptyState, isEmptyList } from '@/components/data-state';
import { useApi } from '@/hooks/useApi';
import {
  createInvite,
  createUser,
  deleteUser,
  getInvites,
  getUsers,
  resetUserPassword,
  revokeInvite,
  updateUser,
  type Invite,
  type User,
} from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth, type Role } from '@/lib/auth-context';
import { formatDateTime } from '@/lib/format';
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_HTML_PATTERN,
  USERNAME_MAX,
  USERNAME_MIN,
  validateEmail,
  validatePassword,
  validateUsername,
} from '@/lib/validation';

const ROLES: Role[] = ['admin', 'analyst', 'viewer'];
const TABS = ['Users', 'Invites'] as const;
type Tab = (typeof TABS)[number];

function CreateUserForm({ onDone }: { onDone: (created: boolean) => void }) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const invalid = validateUsername(username.trim()) ?? validateEmail(email.trim()) ?? validatePassword(password);
    if (invalid) {
      setError(invalid);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createUser({
        username: username.trim(),
        email: email.trim(),
        password,
        role,
        ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
      });
      onDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="New user">
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-3" noValidate>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Username</span>
          <input
            required
            minLength={USERNAME_MIN}
            maxLength={USERNAME_MAX}
            pattern={USERNAME_HTML_PATTERN}
            autoComplete="off"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Email</span>
          <input required type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Display name (optional)</span>
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Initial password ({PASSWORD_MIN}+ characters)</span>
          <input
            required
            type="password"
            autoComplete="new-password"
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Role</span>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputClass}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-200 md:col-span-3">
            {error}
          </p>
        )}
        <div className="flex gap-2 md:col-span-3">
          <button type="submit" disabled={saving} className={buttonClass('primary')}>
            {saving ? 'Creating…' : 'Create user'}
          </button>
          <button type="button" onClick={() => onDone(false)} className={buttonClass('secondary')}>
            Cancel
          </button>
        </div>
      </form>
    </Section>
  );
}

function UserRow({ user: u, isSelf, onChanged }: { user: User; isSelf: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function act(fn: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-text-primary">
            {u.displayName || u.username}{' '}
            <span className="text-xs font-normal text-text-secondary">
              @{u.username} · {u.email}
            </span>
            {isSelf && <span className="ml-2 text-xs font-normal text-blue-200">(you)</span>}
          </p>
          <p className="text-xs text-text-secondary">
            {u.status ?? 'active'} · {u.authMethod ?? 'local'} · created {formatDateTime(u.createdAt)}
            {u.lastLoginAt ? ` · last login ${formatDateTime(u.lastLoginAt)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-text-secondary">
            <span className="sr-only">Role for {u.username}</span>
            <select
              value={u.role}
              disabled={busy || isSelf}
              onChange={(e) => act(() => updateUser(u.id, { role: e.target.value as Role }), 'Role updated.')}
              className="rounded-lg border border-white/10 bg-base px-2 py-1.5 text-xs text-text-primary"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          {!isSelf && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(() => updateUser(u.id, { status: u.status === 'disabled' ? 'active' : 'disabled' }), 'Status updated.')
              }
              className={buttonClass('secondary', 'sm')}
            >
              {u.status === 'disabled' ? 'Enable' : 'Disable'}
            </button>
          )}
          <button type="button" onClick={() => setResetting((r) => !r)} aria-expanded={resetting} className={buttonClass('secondary', 'sm')}>
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            Reset password
          </button>
          {!isSelf &&
            (confirmDelete ? (
              <>
                <button type="button" disabled={busy} onClick={() => act(() => deleteUser(u.id))} className={buttonClass('danger', 'sm')}>
                  Confirm delete
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className={buttonClass('secondary', 'sm')}>
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className={buttonClass('danger', 'sm')}
                aria-label={`Delete user ${u.username}`}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ))}
        </div>
      </div>
      {resetting && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const invalid = validatePassword(newPassword);
            if (invalid) {
              setError(invalid);
              return;
            }
            void act(async () => {
              await resetUserPassword(u.id, newPassword);
              setResetting(false);
              setNewPassword('');
            }, 'Password reset.');
          }}
        >
          <label className="text-xs text-text-secondary">
            <span className="mb-1 block">New password ({PASSWORD_MIN}+ characters)</span>
            <input
              required
              type="password"
              autoComplete="new-password"
              minLength={PASSWORD_MIN}
              maxLength={PASSWORD_MAX}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={`${inputClass} w-64`}
            />
          </label>
          <button type="submit" disabled={busy} className={buttonClass('primary', 'sm')}>
            Set password
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-200">
          {error}
        </p>
      )}
      {notice && !error && (
        <p role="status" className="mt-2 text-sm text-green-200">
          {notice}
        </p>
      )}
    </li>
  );
}

function inviteLink(token: string): string {
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return `${origin}/invite/${encodeURIComponent(token)}`;
}

function InviteForm({ onCreated }: { onCreated: (invite: Invite) => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const invalid = validateEmail(email.trim());
    if (invalid) {
      setError(invalid);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      onCreated(await createInvite(email.trim(), role));
      setEmail('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3" noValidate>
      <label className="min-w-[240px] flex-1 text-xs text-text-secondary">
        <span className="mb-1 block">Email</span>
        <input required type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
      </label>
      <label className="text-xs text-text-secondary">
        <span className="mb-1 block">Role</span>
        <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputClass}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={saving} className={buttonClass('primary')}>
        <UserPlus className="h-4 w-4" aria-hidden="true" />
        {saving ? 'Inviting…' : 'Create invite'}
      </button>
      {error && (
        <p role="alert" className="w-full text-sm text-red-200">
          {error}
        </p>
      )}
    </form>
  );
}

function InvitesPanel() {
  const invites = useApi(() => getInvites(), []);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The invite just created, with its link: shown this once (the server keeps only a hash of the token). */
  const [created, setCreated] = useState<Invite | null>(null);

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(inviteLink(token));
      setCopied(token);
    } catch {
      setError('Could not copy to the clipboard; copy the link manually.');
    }
  }

  return (
    <div className="space-y-4">
      <Section title="Invite someone" description="The server does not send email; share the invite link with the person.">
        <InviteForm
          onCreated={(invite) => {
            setCreated(invite);
            setCopied(null);
            invites.reload();
          }}
        />
        {created?.token && (
          <div role="status" className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
            <p className="text-sm text-text-primary">
              Invite link for {created.email} ({created.role}). Copy it now: it is shown only once, and anyone with it can join as{' '}
              {created.role} until {formatDateTime(created.expiresAt)}.
            </p>
            <p className="mt-2 break-all text-xs text-text-secondary">
              <code>{inviteLink(created.token)}</code>
            </p>
            <button type="button" onClick={() => copy(created.token!)} className={`${buttonClass('secondary', 'sm')} mt-2`}>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              {copied === created.token ? 'Copied' : 'Copy link'}
            </button>
          </div>
        )}
      </Section>
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
      <DataView state={invites} loadingLabel="Loading invites…" isEmpty={isEmptyList} empty={<EmptyState title="No invites" />}>
        {(list) => (
          <ul className="space-y-2">
            {list.map((i) => (
              <li key={i.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-text-primary">
                      {i.email} <span className="text-xs font-normal text-text-secondary">as {i.role}</span>
                    </p>
                    <p className="text-xs text-text-secondary">
                      {i.status} · created {formatDateTime(i.createdAt)} · expires {formatDateTime(i.expiresAt)}
                    </p>
                    {i.status === 'pending' && (
                      <p className="mt-1 text-xs text-text-secondary">
                        The link was shown once, when the invite was created. Lost it? Revoke this invite and create a new one.
                      </p>
                    )}
                  </div>
                  {i.status === 'pending' && (
                    <div className="flex gap-2">
                      <ConfirmButton
                        label={`Revoke the invite for ${i.email}`}
                        consequence="Its link stops working."
                        confirm="Revoke invite"
                        keep="Keep"
                        onConfirm={async () => {
                          setError(null);
                          try {
                            await revokeInvite(i.id);
                            invites.reload();
                          } catch (err) {
                            setError(errorMessage(err));
                          }
                        }}
                      >
                        Revoke
                      </ConfirmButton>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DataView>
    </div>
  );
}

export default function UsersPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('Users');
  const [creating, setCreating] = useState(false);
  const users = useApi(() => getUsers(), [], { enabled: tab === 'Users' });

  return (
    <Page
      title="Users"
      subtitle="Accounts and invitations"
      actions={
        tab === 'Users' && !creating ? (
          <button type="button" onClick={() => setCreating(true)} className={buttonClass('primary', 'sm')}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New user
          </button>
        ) : undefined
      }
    >
      <div role="tablist" aria-label="Users and invites" className="flex gap-1 border-b border-white/10">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`users-tab-${t}`}
            aria-selected={tab === t}
            aria-controls={`users-panel-${t}`}
            onClick={() => setTab(t)}
            className={clsx(
              '-mb-px border-b-2 px-4 py-2.5 text-sm font-medium',
              tab === t ? 'border-blue-400 text-text-primary' : 'border-transparent text-text-secondary hover:text-text-primary',
            )}
          >
            {t}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`users-panel-${tab}`} aria-labelledby={`users-tab-${tab}`} className="space-y-4">
        {tab === 'Users' ? (
          <>
            {creating && (
              <CreateUserForm
                onDone={(created) => {
                  setCreating(false);
                  if (created) users.reload();
                }}
              />
            )}
            <p className="text-xs text-text-secondary">
              Accounts stored on the server. Built-in demo accounts (development only) are not listed.
            </p>
            <DataView state={users} loadingLabel="Loading users…" isEmpty={isEmptyList} empty={<EmptyState title="No user accounts" />}>
              {(list) => (
                <ul className="space-y-3">
                  {list.map((u) => (
                    <UserRow key={u.id} user={u} isSelf={u.id === user?.userId} onChanged={users.reload} />
                  ))}
                </ul>
              )}
            </DataView>
          </>
        ) : (
          <InvitesPanel />
        )}
      </div>
    </Page>
  );
}

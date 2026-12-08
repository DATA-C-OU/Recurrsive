"use client";

import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Page, Section, buttonClass, inputClass } from "@/components/page";
import { ConfirmButton } from "@/components/confirm-button";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { deleteSsoProvider, getSsoProviders, getSsoSessions, revokeSsoSession, saveSsoProvider } from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import type { Role } from "@/lib/auth-context";
import { formatDateTime } from "@/lib/format";

function ProviderForm({ onDone }: { onDone: () => void }) {
  const [id, setId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [entityId, setEntityId] = useState("");
  const [ssoUrl, setSsoUrl] = useState("");
  const [certificate, setCertificate] = useState("");
  const [defaultRole, setDefaultRole] = useState<Role>("viewer");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await saveSsoProvider(id.trim(), {
        displayName: displayName.trim() || undefined,
        entityId: entityId.trim(),
        ssoUrl: ssoUrl.trim(),
        certificate: certificate.trim(),
        defaultRole,
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="Add SAML provider" description="The id is used in the login, callback and metadata URLs.">
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Provider id</span>
          <input required pattern="[a-z0-9-]+" title="lowercase letters, digits and dashes" value={id} onChange={(e) => setId(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Display name</span>
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">IdP entity id</span>
          <input required value={entityId} onChange={(e) => setEntityId(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">IdP SSO URL (https)</span>
          <input required type="url" value={ssoUrl} onChange={(e) => setSsoUrl(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary md:col-span-2">
          <span className="mb-1 block">IdP signing certificate (PEM)</span>
          <textarea required rows={4} value={certificate} onChange={(e) => setCertificate(e.target.value)} className={`${inputClass} font-mono text-xs`} />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Role for new users</span>
          <select value={defaultRole} onChange={(e) => setDefaultRole(e.target.value as Role)} className={inputClass}>
            <option value="viewer">viewer</option>
            <option value="analyst">analyst</option>
            <option value="admin">admin</option>
          </select>
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-200 md:col-span-2">
            {error}
          </p>
        )}
        <div className="flex gap-2 md:col-span-2">
          <button type="submit" disabled={saving} className={buttonClass("primary")}>
            {saving ? "Saving…" : "Save provider"}
          </button>
          <button type="button" onClick={onDone} className={buttonClass("secondary")}>
            Cancel
          </button>
        </div>
      </form>
    </Section>
  );
}

export default function SsoPage() {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const providers = useApi(() => getSsoProviders(), []);
  const sessions = useApi(() => getSsoSessions(), []);

  async function act(fn: () => Promise<unknown>, reload: () => void) {
    setError(null);
    try {
      await fn();
      reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Page
      title="Single sign-on"
      subtitle="SAML identity providers"
      actions={
        !adding ? (
          <button type="button" onClick={() => setAdding(true)} className={buttonClass("primary", "sm")}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add provider
          </button>
        ) : undefined
      }
    >
      {error && (
        <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      )}
      {adding && (
        <ProviderForm
          onDone={() => {
            setAdding(false);
            providers.reload();
          }}
        />
      )}
      <DataView state={providers} loadingLabel="Loading providers…" isEmpty={isEmptyList} empty={<EmptyState title="No SAML providers configured" />}>
        {(list) => (
          <ul className="space-y-3">
            {list.map((p) => (
              <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div>
                  <p className="text-sm font-semibold text-text-primary">
                    {p.displayName} <code className="text-xs font-normal text-text-secondary">{p.id}</code>
                  </p>
                  <p className="text-xs text-text-secondary">
                    Entity {p.entityId} · {p.ssoUrl} · new users get role {p.defaultRole}
                  </p>
                  <p className="mt-0.5 text-xs text-text-secondary">
                    Login URL <code>/api/v1/sso/login/{p.id}</code> · metadata <code>/api/v1/sso/metadata/{p.id}</code>
                  </p>
                </div>
                <ConfirmButton
                  label={`Delete provider ${p.displayName}`}
                  consequence="Everyone signed in through it is signed out and can no longer sign in."
                  confirm="Delete provider"
                  keep="Keep"
                  onConfirm={() => act(() => deleteSsoProvider(p.id), () => { providers.reload(); sessions.reload(); })}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </ConfirmButton>
              </li>
            ))}
          </ul>
        )}
      </DataView>
      <Section title="SSO sessions">
        <DataView state={sessions} loadingLabel="Loading sessions…" isEmpty={isEmptyList} empty={<p className="text-sm text-text-secondary">No SSO sessions.</p>}>
          {(list) => (
            <ul className="divide-y divide-white/5">
              {list.map((s) => (
                <li key={s.sessionId} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span className="text-text-primary">
                    {s.email} <span className="text-xs text-text-secondary">via {s.provider}</span>
                  </span>
                  <span className="flex items-center gap-3 text-xs text-text-secondary">
                    started {formatDateTime(s.createdAt)} · expires {formatDateTime(s.expiresAt)}
                    <ConfirmButton
                      variant="secondary"
                      label={`Sign out ${s.email}`}
                      consequence="They are signed out now and can sign in again."
                      confirm="Sign out"
                      keep="Keep"
                      onConfirm={() => act(() => revokeSsoSession(s.sessionId), sessions.reload)}
                    >
                      Sign out
                    </ConfirmButton>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DataView>
      </Section>
    </Page>
  );
}

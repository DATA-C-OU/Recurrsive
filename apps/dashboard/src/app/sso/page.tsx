"use client";

import { RoleField } from "@/components/role-field";
import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, Section, inputClass } from "@/components/page";
import { ConfirmButton } from "@/components/confirm-button";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { deleteSsoProvider, getSsoAddresses, getSsoSessions, getSsoSetup, revokeSsoSession, saveSsoProvider, type ServiceProviderAddresses } from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import type { Role } from "@/lib/auth-context";
import { formatDateTime } from "@/lib/format";
import { PROVIDER_ID_HTML_PATTERN, parseGroupRoles } from "@/lib/sso";

/** The addresses to enter at the identity provider, one per line; the same list for a saved provider. */
function AddressList({ addresses, testId }: { addresses: ServiceProviderAddresses; testId?: string }) {
  return (
    <dl className="grid gap-x-3 gap-y-0.5 text-xs text-text-secondary sm:grid-cols-[auto,1fr]" data-testid={testId}>
      <dt>Reply (ACS) URL</dt>
      <dd><code className="wrap-anywhere text-text-primary">{addresses.acsUrl}</code></dd>
      <dt>Entity ID (audience)</dt>
      <dd><code className="wrap-anywhere text-text-primary">{addresses.entityId}</code></dd>
      <dt>Metadata</dt>
      <dd><code className="wrap-anywhere text-text-primary">{addresses.metadataUrl}</code></dd>
    </dl>
  );
}

/** What to enter at the identity provider for the id being typed, as the server will answer once the provider is saved. */
function AddressesFor({ id }: { id: string }) {
  const valid = new RegExp(`^(?:${PROVIDER_ID_HTML_PATTERN})$`, "v").test(id);
  const state = useApi(() => getSsoAddresses(id), [id], { enabled: valid });
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3 md:col-span-2" aria-live="polite">
      <p className="mb-1.5 text-xs font-medium text-text-primary">Enter at the identity provider</p>
      {!valid ? (
        <p className="text-xs text-text-secondary">Type the provider id above: the addresses are made from it.</p>
      ) : state.data?.addresses ? (
        <AddressList addresses={state.data.addresses} />
      ) : state.data ? (
        <p className="text-xs text-amber-100">Single sign-on cannot run on this server yet: {state.data.problem}</p>
      ) : state.error ? (
        <p className="text-xs text-red-200">The addresses could not be read: {errorMessage(state.error)}</p>
      ) : (
        <p className="text-xs text-text-secondary">Reading the addresses…</p>
      )}
    </div>
  );
}

function ProviderForm({ onDone }: { onDone: () => void }) {
  const [id, setId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [entityId, setEntityId] = useState("");
  const [ssoUrl, setSsoUrl] = useState("");
  const [certificate, setCertificate] = useState("");
  const [defaultRole, setDefaultRole] = useState<Role>("viewer");
  const [autoProvision, setAutoProvision] = useState(true);
  const [groupRoles, setGroupRoles] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const mapping = parseGroupRoles(groupRoles);
    if (typeof mapping === "string") {
      setError(mapping);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveSsoProvider(id.trim(), {
        displayName: displayName.trim() || undefined,
        entityId: entityId.trim(),
        ssoUrl: ssoUrl.trim(),
        certificate: certificate.trim(),
        defaultRole,
        autoProvision,
        groupRoleMapping: mapping,
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section
      title="Add SAML provider"
      description="First name the provider and enter the addresses below at your identity provider; it then gives you its entity id, sign-in URL and certificate for the rest of this form."
    >
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Provider id</span>
          <input required pattern={PROVIDER_ID_HTML_PATTERN} maxLength={63} title="lowercase letters, digits and dashes, starting with a letter or digit" value={id} onChange={(e) => setId(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Display name</span>
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputClass} />
        </label>
        <AddressesFor id={id} />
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
        <RoleField label="Role for new accounts" value={defaultRole} onChange={setDefaultRole} />
        <label className="flex items-start gap-2 self-end pb-2 text-xs text-text-secondary">
          <input type="checkbox" checked={autoProvision} onChange={(e) => setAutoProvision(e.target.checked)} className="mt-0.5 h-4 w-4" />
          <span>Create an account for anyone the provider signs in. Off: only people who already have an account through this provider.</span>
        </label>
        <label className="text-xs text-text-secondary md:col-span-2">
          <span className="mb-1 block">
            Roles by group (optional): one per line, <code>group = role</code>. A person in several gets the highest; a mapped role follows the provider at every sign-in.
          </span>
          <textarea rows={3} value={groupRoles} onChange={(e) => setGroupRoles(e.target.value)} placeholder={"platform-admins = admin\nengineering = analyst"} className={`${inputClass} font-mono text-xs`} />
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
  const setup = useApi(() => getSsoSetup(), []);
  const providers = { ...setup, data: setup.data?.providers };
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
      subtitle="Sign in with your organization's identity provider (SAML 2.0). People start from this dashboard's login page."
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
      {setup.data?.problem && (
        <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
          Nobody can sign in through SSO yet: {setup.data.problem}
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
      <DataView state={providers} loadingLabel="Loading providers…" isEmpty={isEmptyList} empty={<EmptyState
            title="No SAML providers configured"
            description="Add your organization's identity provider, and people sign in through it from the login page."
            action={
              !adding ? (
                <button type="button" onClick={() => setAdding(true)} className={buttonClass("primary", "sm")}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add provider
                </button>
              ) : undefined
            }
          />}>
        {(list) => (
          <ul className="space-y-3">
            {list.map((p) => (
              <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div>
                  <p className="text-sm font-semibold text-text-primary">
                    {p.displayName} <code className="text-xs font-normal text-text-secondary">{p.id}</code>
                  </p>
                  <p className="text-xs text-text-secondary">
                    Entity {p.entityId} · {p.ssoUrl} ·{" "}
                    {p.autoProvision ? `new accounts get the role ${p.defaultRole}` : "no accounts are created automatically"}
                    {Object.keys(p.groupRoleMapping).length > 0 &&
                      ` · roles by group: ${Object.entries(p.groupRoleMapping).map(([g, r]) => `${g} → ${r}`).join(", ")}`}
                  </p>
                  {p.serviceProvider ? (
                    <div className="mt-2">
                      <p className="text-xs text-text-secondary">Entered at the identity provider:</p>
                      <AddressList addresses={p.serviceProvider} testId={`sso-addresses-${p.id}`} />
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-amber-100">The addresses to enter at the identity provider are known once the server has PUBLIC_URL.</p>
                  )}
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

"use client";

import { RoleField } from "@/components/role-field";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, Section, inputClass } from "@/components/page";
import { ConfirmButton } from "@/components/confirm-button";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { deleteSsoProvider, getSsoAddresses, getSsoSetup, saveSsoProvider, type ServiceProviderAddresses } from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import type { Role } from "@/lib/auth-context";
import { Callout } from '@/components/callout';
import { sent, type Held } from "@/lib/sent";
import { PROVIDER_ID_HTML_PATTERN, parseGroupRoles } from "@/lib/sso";

/** The addresses to enter at the identity provider, one per line; the same list for a saved provider. */
function AddressList({ addresses, testId }: { addresses: ServiceProviderAddresses; testId?: string }) {
  return (
    <dl className="grid gap-x-3 gap-y-0.5 text-xs text-muted sm:grid-cols-[auto,1fr]" data-testid={testId}>
      <dt>Reply (ACS) URL</dt>
      <dd><code className="wrap-anywhere text-ink">{addresses.acsUrl}</code></dd>
      <dt>Entity ID (audience)</dt>
      <dd><code className="wrap-anywhere text-ink">{addresses.entityId}</code></dd>
      <dt>Metadata</dt>
      <dd><code className="wrap-anywhere text-ink">{addresses.metadataUrl}</code></dd>
    </dl>
  );
}

/** What to enter at the identity provider for the id being typed, as the server will answer once the provider is saved. */
function AddressesFor({ id }: { id: string }) {
  const valid = new RegExp(`^(?:${PROVIDER_ID_HTML_PATTERN})$`, "v").test(id);
  const state = useApi(() => getSsoAddresses(id), [id], { enabled: valid });
  return (
    <div className="rounded-lg border border-line bg-fill p-3 @3xl/page:col-span-2" aria-live="polite">
      <p className="mb-1.5 text-xs font-medium text-ink">Enter at the identity provider</p>
      {!valid ? (
        <p className="text-xs text-muted">Type the provider id above: the addresses are made from it.</p>
      ) : state.data?.addresses ? (
        <AddressList addresses={state.data.addresses} />
      ) : state.data ? (
        <p className="text-xs text-warning">Single sign-on cannot run on this server yet: {state.data.problem}</p>
      ) : state.error ? (
        <p className="text-xs text-danger">The addresses could not be read: {errorMessage(state.error)}</p>
      ) : (
        <p className="text-xs text-muted">Reading the addresses…</p>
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

  async function submit(held: Held) {
    const written = {
      id: held("id", setId).trim(),
      displayName: held("displayName", setDisplayName).trim(),
      entityId: held("entityId", setEntityId).trim(),
      ssoUrl: held("ssoUrl", setSsoUrl).trim(),
      certificate: held("certificate", setCertificate).trim(),
    };
    const mapping = parseGroupRoles(held("groupRoles", setGroupRoles));
    if (typeof mapping === "string") {
      setError(mapping);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveSsoProvider(written.id, {
        displayName: written.displayName || undefined,
        entityId: written.entityId,
        ssoUrl: written.ssoUrl,
        certificate: written.certificate,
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
      <form onSubmit={(e) => sent(e, submit)} className="grid gap-3 @3xl/page:grid-cols-2" aria-label="Add a SAML provider">
        <label className="text-xs text-muted">
          <span className="mb-1 block">Provider id</span>
          <input name="id" required pattern={PROVIDER_ID_HTML_PATTERN} maxLength={63} title="lowercase letters, digits and dashes, starting with a letter or digit" value={id} onChange={(e) => setId(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-muted">
          <span className="mb-1 block">Display name</span>
          <input name="displayName" value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputClass} />
        </label>
        <AddressesFor id={id} />
        <label className="text-xs text-muted">
          <span className="mb-1 block">IdP entity id</span>
          <input name="entityId" required value={entityId} onChange={(e) => setEntityId(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-muted">
          <span className="mb-1 block">IdP SSO URL (https)</span>
          <input name="ssoUrl" required type="url" value={ssoUrl} onChange={(e) => setSsoUrl(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-muted @3xl/page:col-span-2">
          <span className="mb-1 block">IdP signing certificate (PEM)</span>
          <textarea name="certificate" required rows={4} value={certificate} onChange={(e) => setCertificate(e.target.value)} className={`${inputClass} font-mono text-xs`} />
        </label>
        <RoleField label="Role for new accounts" value={defaultRole} onChange={setDefaultRole} />
        <label className="flex items-start gap-2 self-end pb-2 text-xs text-muted">
          <input type="checkbox" checked={autoProvision} onChange={(e) => setAutoProvision(e.target.checked)} className="mt-0.5 h-4 w-4" />
          <span>Create an account for anyone the provider signs in. Off: only people who already have an account through this provider.</span>
        </label>
        <label className="text-xs text-muted @3xl/page:col-span-2">
          <span className="mb-1 block">
            Roles by group (optional): one per line, <code>group = role</code>. A person in several gets the highest; a mapped role follows the provider at every sign-in.
          </span>
          <textarea name="groupRoles" rows={3} value={groupRoles} onChange={(e) => setGroupRoles(e.target.value)} placeholder={"platform-admins = admin\nengineering = analyst"} className={`${inputClass} font-mono text-xs`} />
        </label>
        {error && (
          <p role="alert" className="text-sm text-danger @3xl/page:col-span-2">
            {error}
          </p>
        )}
        <div className="flex gap-2 @3xl/page:col-span-2">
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

  async function act(fn: () => Promise<unknown>, reload: () => void) {
    setError(null);
    try {
      await fn();
      reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const add = adding ? undefined : (
    <button type="button" onClick={() => setAdding(true)} className={buttonClass("primary", "sm")}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      Add provider
    </button>
  );

  return (
    <Page
      title="Single sign-on"
      subtitle="Sign in with your organization's identity provider (SAML 2.0). People start from this dashboard's login page."
      // With none, the empty page has the button
      actions={providers.data?.length ? add : undefined}
    >
      {error && (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      )}
      {setup.data?.problem && (
        <Callout tone="warning" role="status">
          Nobody can sign in through SSO yet: {setup.data.problem}
        </Callout>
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
            title="No identity provider"
            description="Add your organization's identity provider, and people sign in through it from the login page."
            action={add}
          />}>
        {(list) => (
          <ul className="space-y-3">
            {list.map((p) => (
              <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-line p-4">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {p.displayName} <code className="text-xs font-normal text-muted">{p.id}</code>
                  </p>
                  <p className="text-xs text-muted">
                    Entity {p.entityId} · {p.ssoUrl} ·{" "}
                    {p.autoProvision ? `new accounts get the role ${p.defaultRole}` : "no accounts are created automatically"}
                    {Object.keys(p.groupRoleMapping).length > 0 &&
                      ` · roles by group: ${Object.entries(p.groupRoleMapping).map(([g, r]) => `${g} → ${r}`).join(", ")}`}
                  </p>
                  {p.serviceProvider ? (
                    <div className="mt-2">
                      <p className="text-xs text-muted">Entered at the identity provider:</p>
                      <AddressList addresses={p.serviceProvider} testId={`sso-addresses-${p.id}`} />
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-warning">The addresses to enter at the identity provider are known once the server has PUBLIC_URL.</p>
                  )}
                </div>
                <ConfirmButton
                  label={`Delete provider ${p.displayName}`}
                  consequence="Everyone signed in through it is signed out and can no longer sign in."
                  confirm="Delete provider"
                  keep="Keep"
                  onConfirm={() => act(() => deleteSsoProvider(p.id), providers.reload)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </ConfirmButton>
              </li>
            ))}
          </ul>
        )}
      </DataView>
    </Page>
  );
}

'use client';

import { Page, Section } from '@/components/page';
import { ChangePasswordForm, SessionsPanel } from '@/components/account';
import { YourApiKeys } from '@/components/api-keys';
import { useAuth } from '@/lib/auth-context';

/** Your account: who you are here, your password, your sessions and your API keys. */
export default function AccountPage() {
  const { user } = useAuth();
  return (
    <Page title="Your account" subtitle={user ? `${user.displayName || user.username} · ${user.role} in this workspace` : undefined}>
      <Section title="Password">
        <ChangePasswordForm />
      </Section>
      <SessionsPanel />
      <YourApiKeys />
    </Page>
  );
}

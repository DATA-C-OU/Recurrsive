'use client';

import { Page, Section } from '@/components/page';
import { ChangePasswordForm, SessionsPanel } from '@/components/account';
import { useAuth } from '@/lib/auth-context';

/** Your account: who you are here, your password and your sessions. */
export default function AccountPage() {
  const { user } = useAuth();
  return (
    <Page title="Your account" subtitle={user ? `${user.displayName || user.username} · ${user.role} in this workspace` : undefined}>
      <Section title="Password">
        <ChangePasswordForm />
      </Section>
      <SessionsPanel />
    </Page>
  );
}

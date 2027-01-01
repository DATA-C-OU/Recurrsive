'use client';

import { ConnectAgent, OnYourComputer, YourAgents } from '@/components/agents';
import { Page } from '@/components/page';
import { usePersonal } from '@/lib/personal';

/** Coding agents: how one gets the same list its person sees, and which act for you. */
export default function AgentsPage() {
  const personal = usePersonal();
  return (
    <Page title="Agents" subtitle="Give a coding agent the same list you see: what to fix first and why, with the code. Then ask it to fix it.">
      {!personal && <ConnectAgent />}
      <OnYourComputer />
      {!personal && <YourAgents />}
    </Page>
  );
}

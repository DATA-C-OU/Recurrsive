'use client';

import { ConnectAgent, OnYourComputer, YourAgents } from '@/components/agents';
import { Page } from '@/components/page';

/** Coding agents: how one gets the same list its person sees, and which act for you. */
export default function AgentsPage() {
  return (
    <Page title="Agents" subtitle="Give a coding agent the same list you see: what to fix first and why, with the code. Then ask it to fix it.">
      <ConnectAgent />
      <OnYourComputer />
      <YourAgents />
    </Page>
  );
}

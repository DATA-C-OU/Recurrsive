/**
 * @module Agents API
 *
 * The programs that act for a person: the one that asks to, and those that
 * may.
 */

import type { Role } from '../auth-context';
import { apiFetch, apiFetchPage, apiSend, seg } from './client';

/** A program a person lets act for them. */
export interface Agent {
  id: string;
  /** What it calls itself. */
  name: string;
  /** The site that describes it; null when only it says who it is. */
  site: string | null;
  /** What it may use: an agent's tools, or all of the server (the command line). */
  opens: 'tools' | 'api';
  /** The most it may do, and never more than its person. */
  role: Role;
  createdAt: string;
  lastUsedAt: string | null;
}

/** What a program asks with, as its address carries it. The server says what of it is needed. */
export type AgentAsks = Readonly<Record<string, string>>;

/** A program that asks, as its person is shown it. */
export interface AgentAsking {
  name: string;
  site: string | null;
  opens: Agent['opens'];
  /** Where the answer goes: a program on this computer (`localhost`, or the kind of address it opens), or a site. */
  answered_at: { kind: 'computer' | 'site'; name: string };
  /** What it may be let do, the least first: no more than who is asked. */
  roles: Role[];
}

/** `POST /api/v1/agents/asking` */
export function getAgentAsking(asks: AgentAsks): Promise<AgentAsking> {
  return apiFetch<AgentAsking>('/api/v1/agents/asking', { method: 'POST', body: asks });
}

/** `POST /api/v1/agents`: yes, with the most it may do, or (`null`) no. Where the browser takes that. */
export async function answerAgent(asks: AgentAsks, role: Role | null): Promise<string> {
  return (await apiFetch<{ goes_to: string }>('/api/v1/agents', { method: 'POST', body: { ...asks, role } })).goes_to;
}

/** `GET /api/v1/agents`: yours, the last used first. */
export async function getAgents(): Promise<Agent[]> {
  return (await apiFetchPage<Agent>('/api/v1/agents')).data;
}

/** `DELETE /api/v1/agents/:id` */
export function endAgent(id: string): Promise<void> {
  return apiSend(`/api/v1/agents/${seg(id)}`, { method: 'DELETE' });
}

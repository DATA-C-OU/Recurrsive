/**
 * @module @recurrsive/server/agents/grants
 *
 * The agents people have let act for them. A person signed in to the
 * dashboard says yes to a program, for a role that is never above their own;
 * the program gets a pass that lasts an hour, and a second one that it trades
 * for the next. Both are shown once and kept as hashes. A person sees each of
 * their agents and can end it; one that is not used ends by itself.
 *
 * What it gets opens what it asked for and its person said yes to: the tools
 * at `/mcp`, as many as the role it was given has, and not the API behind
 * them; or that API, for a program on the person's own computer that is
 * another way to use this server (the command line).
 */

import { createHash, randomBytes } from 'node:crypto';
import { createLogger, generateId, inTextOrder } from '@recurrsive/core';
import { store } from '../store.js';
import type { Role } from '../middleware/rbac.js';
import type { Client } from './clients.js';

const logger = createLogger({ context: { component: 'server:agents' } });

const AGENTS = 'agents';
const PASSES = 'agent_passes';

/** How a pass begins, by what it is for. */
export const PASS_PREFIX = { access: 'ra_', refresh: 'rr_', code: 'rc_' } as const;
type PassKind = keyof typeof PASS_PREFIX;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** How long each works: the code is traded at once, by a program that is waiting for it. */
const WORKS_FOR_MS: Record<PassKind, number> = { code: MINUTE_MS, access: 60 * MINUTE_MS, refresh: 90 * DAY_MS };
/** A traded pass is taken again this long: its answer may have been lost on the way, or two windows of one agent asked at once. */
const TRADED_AGAIN_MS = MINUTE_MS;
/** Agents one person keeps; the one longest unused makes room for another. */
export const MOST_AGENTS = 50;
/** How often a use is written down. */
const USED_EVERY_MS = MINUTE_MS;

/** What a program may use: the tools for agents, or the whole API. */
export type Opens = 'tools' | 'api';

/** A program that may act for a person. */
export interface Agent {
  id: string;
  userId: string;
  /** What it calls itself, and the site that says so when one does. */
  name: string;
  site: string | null;
  clientId: string;
  opens: Opens;
  /** The most it may do; never more than its person may, whenever it is used. */
  role: Role;
  createdAt: string;
  lastUsedAt: string | null;
}

/** What a person agreed to, until the program collects it. */
interface Agreed { userId: string; opens: Opens; role: Role; client: Pick<Client, 'id' | 'name' | 'site'>; redirect: string; challenge: string }

type Pass = { until: number } & (
  | { is: 'code'; agreed: Agreed }
  | { is: 'access'; agent: string }
  /** `tradedAt`: when the next one was given for it. */
  | { is: 'refresh'; agent: string; tradedAt: number | null }
);

const hashOf = (pass: string): string => createHash('sha256').update(pass).digest('hex');

async function give(pass: Pass): Promise<string> {
  const text = `${PASS_PREFIX[pass.is]}${randomBytes(32).toString('hex')}`;
  await store.set<Pass>(PASSES, hashOf(text), pass);
  return text;
}

/** The two passes an agent is given at a time. */
export interface Passes { access: string; refresh: string; seconds: number }

async function passesOf(agent: string): Promise<Passes> {
  const now = Date.now();
  const [access, refresh] = await Promise.all([
    give({ is: 'access', agent, until: now + WORKS_FOR_MS.access }),
    give({ is: 'refresh', agent, tradedAt: null, until: now + WORKS_FOR_MS.refresh }),
  ]);
  return { access, refresh, seconds: WORKS_FOR_MS.access / 1000 };
}

/** A person says yes: what the program collects it with, once, within a minute. */
export const agree = (agreed: Agreed): Promise<string> => give({ is: 'code', agreed, until: Date.now() + WORKS_FOR_MS.code });

/** Whether what a program kept to itself (RFC 7636, S256) is what it showed the beginning of. */
const answersChallenge = (verifier: string, challenge: string): boolean => createHash('sha256').update(verifier).digest('base64url') === challenge;

/** A program collects what its person agreed to. Null when there is nothing for it: the code is spent, late, another's, or not proven to be its own. */
export async function collect({ code, clientId, redirect, verifier }: { code: string; clientId: string; redirect: string; verifier: string }): Promise<Passes | null> {
  const key = hashOf(code);
  const pass = await store.get<Pass>(PASSES, key);
  // Deleting is the claim: of two that come with one code, one deletes it
  if (pass?.is !== 'code' || !(await store.delete(PASSES, key)) || pass.until <= Date.now()) return null;
  const { userId, opens, role, client, redirect: agreed, challenge } = pass.agreed;
  if (client.id !== clientId || agreed !== redirect || !answersChallenge(verifier, challenge)) return null;
  const agent: Agent = { id: generateId(), userId, name: client.name, site: client.site, clientId, opens, role, createdAt: new Date().toISOString(), lastUsedAt: null };
  await makeRoom(userId);
  await store.set(AGENTS, agent.id, agent);
  logger.info(`Agent ${agent.id} may act for account '${userId}' as ${role}`);
  return passesOf(agent.id);
}

/** Trades a pass for the next. Null when it is not one; an old one that comes back was copied, and ends the agent. */
export async function trade(refresh: string, clientId: string): Promise<Passes | null> {
  const key = hashOf(refresh);
  const pass = await store.get<Pass>(PASSES, key);
  if (pass?.is !== 'refresh' || pass.until <= Date.now()) return null;
  const agent = await store.get<Agent>(AGENTS, pass.agent);
  if (!agent || agent.clientId !== clientId) return null;
  if (pass.tradedAt !== null && Date.now() - pass.tradedAt > TRADED_AGAIN_MS) {
    logger.warn(`A pass of agent ${agent.id} that was traded already came back: the agent is ended`);
    await endAgents([agent.id]);
    return null;
  }
  if (pass.tradedAt === null) await store.set<Pass>(PASSES, key, { ...pass, tradedAt: Date.now() });
  return passesOf(agent.id);
}

const used = new Map<string, number>();

/** The agent a pass is of; null when it is none that works. */
export async function agentOf(access: string): Promise<Agent | null> {
  const pass = await store.get<Pass>(PASSES, hashOf(access));
  if (pass?.is !== 'access' || pass.until <= Date.now()) return null;
  const agent = await store.get<Agent>(AGENTS, pass.agent);
  if (!agent) return null;
  const now = Date.now();
  if (now - (used.get(agent.id) ?? 0) >= USED_EVERY_MS) {
    used.set(agent.id, now);
    agent.lastUsedAt = new Date(now).toISOString();
    await store.set(AGENTS, agent.id, agent);
  }
  return agent;
}

/** An agent by its id. */
export const findAgent = (id: string): Promise<Agent | null> => store.get<Agent>(AGENTS, id);

/** When an agent was last heard of. */
const heardOf = (a: Agent): string => a.lastUsedAt ?? a.createdAt;

/** A person's agents, the last used first; everyone's when nobody is named. */
export async function agentsOf(userId?: string): Promise<Agent[]> {
  const all = await store.all<Agent>(AGENTS);
  return all.filter((a) => userId === undefined || a.userId === userId).sort((a, b) => inTextOrder(heardOf(b), heardOf(a)));
}

/** Ends agents: every pass they have stops working. */
export async function endAgents(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const over = new Set(ids);
  const passes = (await store.entries<Pass>(PASSES)).filter(([, p]) => p.is !== 'code' && over.has(p.agent));
  await Promise.all([...ids.map((id) => store.delete(AGENTS, id)), ...passes.map(([key]) => store.delete(PASSES, key))]);
  for (const id of ids) used.delete(id);
}

/** Ends the agent a pass is of, asked by the agent itself. */
export async function giveBack(text: string): Promise<void> {
  const pass = await store.get<Pass>(PASSES, hashOf(text));
  if (pass && pass.is !== 'code') await endAgents([pass.agent]);
}

/** Ends every agent of a person: their account is deleted. */
export const endAgentsOf = async (userId: string): Promise<void> => endAgents((await agentsOf(userId)).map((a) => a.id));

const makeRoom = async (userId: string): Promise<void> => endAgents((await agentsOf(userId)).slice(MOST_AGENTS - 1).map((a) => a.id));

/** Forgets the passes that ran out, and the agents that none is left of: they were not used for as long as the last one worked. */
export async function pruneAgents(now = Date.now()): Promise<void> {
  const passes = await store.entries<Pass>(PASSES);
  const [gone, left] = [passes.filter(([, p]) => p.until <= now), passes.filter(([, p]) => p.until > now)];
  await Promise.all(gone.map(([key]) => store.delete(PASSES, key)));
  const working = new Set(left.flatMap(([, p]) => (p.is === 'code' ? [] : [p.agent])));
  // One being made has no pass for a moment
  await endAgents((await agentsOf()).filter((a) => !working.has(a.id) && Date.parse(a.createdAt) < now - MINUTE_MS).map((a) => a.id));
}

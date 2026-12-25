/**
 * @module @recurrsive/server/middleware/links
 *
 * The links by which a person chooses their own password: to join, or to get
 * back into an account that has one. Nobody else ever knows a password: an
 * admin (or whoever runs the server, `password-link` in `bin.ts`) makes a
 * link and hands it over, and it works once.
 *
 * One link is good for a person at a time: making another ends the one
 * before it, so a link that was lost or sent to the wrong place is replaced
 * by asking again. The token is shown once and kept as a hash. In the
 * dashboard's address it follows a `#`, which a browser sends to no server:
 * no log, and nothing that opens a link to preview it, ever sees it.
 */

import { createHash, randomBytes } from 'node:crypto';
import { generateId } from '@recurrsive/core';
import { dashboardLink } from '../dashboard-links.js';
import { store } from '../store.js';
import type { Role } from './rbac.js';
import { AccountConflictError, accountMayAct, createUser, findUserByEmail, findUserById, setPassword, type PublicUser, type User } from './users.js';

const TABLE = 'links';

const DAY_MS = 86_400_000;
/** How long a link works: a week to join, a day to get back into an account that exists. */
const WORKS_FOR_MS = { join: 7 * DAY_MS, password: DAY_MS } as const;
/** How long a link that ran out is still listed and said to have run out, before it is forgotten. */
const EXPIRED_KEPT_MS = 30 * DAY_MS;

interface Kept {
  id: string;
  /** SHA-256 of the token: the token itself is in the answer that makes the link, and never again. */
  tokenHash: string;
  /** The account that made it; null when it was made on the server itself. */
  madeBy: string | null;
  createdAt: string;
  expiresAt: string;
}
/** An invitation: whoever opens it makes the account of this address, with this role. */
export interface JoinLink extends Kept { kind: 'join'; email: string; role: Role }
/** A link into an account that exists: whoever opens it gives it a new password. */
export interface PasswordLink extends Kept { kind: 'password'; userId: string }
export type Link = JoinLink | PasswordLink;

/** A link that opens nothing, and why: there is none (never was, was used, or was replaced), or its time ran out. */
export class LinkError extends Error {
  constructor(readonly reason: 'unknown' | 'expired', message: string) {
    super(message);
    this.name = 'LinkError';
  }
}

const hashOf = (token: string): string => createHash('sha256').update(token).digest('hex');
const sameAddress = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
export const hasExpired = (link: Link, now = Date.now()): boolean => Date.parse(link.expiresAt) <= now;

/** Forget every link a test selects. */
async function forget(selects: (link: Link) => boolean): Promise<number> {
  const gone = (await store.all<Link>(TABLE)).filter(selects);
  await Promise.all(gone.map((link) => store.delete(TABLE, link.id)));
  return gone.length;
}

function begin(kind: Link['kind'], madeBy: string | null): { token: string; kept: Kept } {
  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  return {
    token,
    kept: { id: generateId(), tokenHash: hashOf(token), madeBy, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + WORKS_FOR_MS[kind]).toISOString() },
  };
}

/** Invite an address: a new link, in place of any it had. Refused when the address has an account. */
export async function inviteToJoin(email: string, role: Role, madeBy: string | null): Promise<{ link: JoinLink; token: string }> {
  if (await findUserByEmail(email)) throw new AccountConflictError(`${email} already has an account here.`, 'EMAIL_TAKEN');
  const { token, kept } = begin('join', madeBy);
  const link: JoinLink = { ...kept, kind: 'join', email, role };
  await forget((l) => l.kind === 'join' && sameAddress(l.email, email));
  await store.set<Link>(TABLE, link.id, link);
  return { link, token };
}

/** Why an account cannot be given a new password, if it cannot. */
function refuseNewPassword(user: User): void {
  if (user.authMethod === 'sso') {
    throw new AccountConflictError(`${user.username} signs in through SSO (${user.ssoProvider ?? 'a provider'}) and has no password here.`, 'SSO_ACCOUNT');
  }
  if (!accountMayAct(user)) throw new AccountConflictError(`${user.username} is disabled. Enable the account first.`, 'ACCOUNT_DISABLED');
}

/** A link by which the person of an account chooses a new password, in place of any it had. Their password works until it is used. */
export async function linkToNewPassword(user: User, madeBy: string | null): Promise<{ link: PasswordLink; token: string }> {
  refuseNewPassword(user);
  const { token, kept } = begin('password', madeBy);
  const link: PasswordLink = { ...kept, kind: 'password', userId: user.id };
  await forgetLinksOf(user.id);
  await store.set<Link>(TABLE, link.id, link);
  return { link, token };
}

/** The links into an account stop working: it was deleted or disabled, or its password was changed. */
export async function forgetLinksOf(userId: string): Promise<void> {
  await forget((l) => l.kind === 'password' && l.userId === userId);
}

/** The invitations nobody has used, the newest first; one whose time ran out is among them for a month. */
export async function listInvitations(): Promise<JoinLink[]> {
  const links = (await store.all<Link>(TABLE)).filter((l): l is JoinLink => l.kind === 'join');
  return links.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/** Withdraw an invitation. Whether there was one. */
export async function withdrawInvitation(id: string): Promise<boolean> {
  return (await forget((l) => l.kind === 'join' && l.id === id)) > 0;
}

/** Forget the links that ran out a month ago. @returns How many. */
export function pruneLinks(now = Date.now()): Promise<number> {
  return forget((l) => hasExpired(l, now - EXPIRED_KEPT_MS));
}

/** What a token opens. @throws {LinkError} when it opens nothing. */
export async function openLink(token: string): Promise<{ link: JoinLink } | { link: PasswordLink; user: User }> {
  const hash = hashOf(token);
  const link = (await store.all<Link>(TABLE)).find((l) => l.tokenHash === hash);
  if (!link) throw new LinkError('unknown', 'It was used already, or a newer one took its place. Ask an admin for a new link.');
  if (hasExpired(link)) throw new LinkError('expired', 'Its time ran out. Ask an admin for a new link.');
  if (link.kind === 'join') return { link };
  const user = await findUserById(link.userId);
  if (!user) throw new LinkError('unknown', 'The account this link was for is no longer here.');
  refuseNewPassword(user);
  return { link, user };
}

/**
 * Use a link: the account is made, or given its new password (its sessions
 * end), and the link is gone. Of two that use it at once, one does.
 *
 * @throws {LinkError} when it opens nothing, {@link AccountConflictError} when the username is taken: the link still works then.
 */
export async function useLink(token: string, chosen: { password: string; username?: string; displayName?: string }): Promise<{ user: PublicUser; joined: boolean }> {
  const opened = await openLink(token);
  // Taken first: whoever deletes it is the one who uses it
  if (!(await store.delete(TABLE, opened.link.id))) throw new LinkError('unknown', 'It was used just now.');
  if ('user' in opened) {
    const user = await setPassword(opened.user.id, chosen.password);
    if (!user) throw new LinkError('unknown', 'The account this link was for is no longer here.');
    return { user, joined: false };
  }
  const { link } = opened;
  const username = chosen.username ?? '';
  try {
    return { user: await createUser({ username, email: link.email, password: chosen.password, role: link.role, displayName: chosen.displayName || username }), joined: true };
  } catch (err) {
    await store.set<Link>(TABLE, link.id, link); // the username is another's: choose another, by the same link
    throw err;
  }
}

/** The address to hand over; null when the server does not know where its dashboard is. */
export function linkAddress(token: string): string | null {
  const page = dashboardLink('link');
  return page === null ? null : `${page}#${token}`;
}

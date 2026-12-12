/**
 * @module @recurrsive/server/middleware/users
 *
 * User management module for the Recurrsive API server.
 *
 * Provides CRUD operations for users stored in the SQLite-backed
 * key-value store. Passwords are hashed using the companion
 * {@link @recurrsive/server/middleware/passwords} module. All
 * public-facing functions return {@link PublicUser} objects with
 * password fields stripped.
 *
 * @packageDocumentation
 */

import { generateId, nowISO } from '@recurrsive/core';
import { store } from '../store.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { revokeUserSessions } from './sessions.js';
import { listApiKeys, revokeApiKey } from './api-keys.js';

/** A hash no password matches (64 zero bytes) with a fixed salt: what a login for no account is checked against. */
const DECOY_HASH = '00'.repeat(64);
const DECOY_SALT = '00'.repeat(32);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Full user record stored in the database (includes password fields). */
export interface User {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  role: 'admin' | 'analyst' | 'viewer';
  displayName: string;
  createdAt: string;
  updatedAt: string;
  authMethod: 'local' | 'sso';
  ssoProvider?: string;
  status: 'active' | 'disabled' | 'pending';
}

/** Public-safe user type that excludes password fields. */
export interface PublicUser {
  id: string;
  username: string;
  email: string;
  role: string;
  displayName: string;
  createdAt: string;
  updatedAt: string;
  authMethod: string;
  ssoProvider?: string;
  status: string;
}

/** Input for creating a new user. */
export interface CreateUserInput {
  username: string;
  email: string;
  password: string;
  role?: 'admin' | 'analyst' | 'viewer';
  displayName?: string;
}

/** Input for updating an existing user. */
export interface UpdateUserInput {
  username?: string;
  email?: string;
  password?: string;
  role?: 'admin' | 'analyst' | 'viewer';
  displayName?: string;
  status?: 'active' | 'disabled' | 'pending';
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Store table name for user records. */
const USERS_TABLE = 'users';

/** Secondary index table mapping username → user ID for O(1) lookups. */
const USERNAME_INDEX_TABLE = 'user_index_username';

/** Secondary index table mapping email → user ID for O(1) lookups. */
const EMAIL_INDEX_TABLE = 'user_index_email';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A change the accounts do not allow as they stand (answered with HTTP 409). */
export class AccountConflictError extends Error {
  constructor(
    message: string,
    readonly code: 'USERNAME_TAKEN' | 'EMAIL_TAKEN' | 'LAST_ADMIN' | 'SSO_ACCOUNT' | 'OWN_ACCOUNT',
  ) {
    super(message);
    this.name = 'AccountConflictError';
  }
}

/** The key an email is indexed under: systems differ in how they case an address, people do not. */
function emailKey(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Refuse a change that would leave nobody able to administer the server:
 * `user` is about to stop being an active admin.
 */
async function assertAnotherAdmin(user: User, change: string): Promise<void> {
  if (user.role !== 'admin' || user.status !== 'active') return;
  const another = (await store.all<User>(USERS_TABLE)).some((u) => u.id !== user.id && u.role === 'admin' && u.status === 'active');
  if (!another) {
    throw new AccountConflictError(`${user.username} is the only active admin. Make someone else an admin before you ${change}.`, 'LAST_ADMIN');
  }
}

/**
 * Whether an account may act at all: sign in, use a token or an API key, or
 * listen to the event stream. Only an active account may; a disabled or a
 * pending one may not. The one predicate every way in asks.
 */
export function accountMayAct(user: { status: string } | null | undefined): boolean {
  return user?.status === 'active';
}

/** The account a sign-in names: by username, else by email (what a person types in the one field). */
export async function findAccountByLogin(typed: string): Promise<User | undefined> {
  return (await findUserByUsername(typed)) ?? (await findUserByEmail(typed));
}

/**
 * Strip password fields from a user record to produce a public-safe type.
 *
 * @param user - The full user record.
 * @returns A {@link PublicUser} without password hash or salt.
 */
export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    displayName: user.displayName,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    authMethod: user.authMethod,
    ssoProvider: user.ssoProvider,
    status: user.status,
  };
}

// ---------------------------------------------------------------------------
// CRUD Operations
// ---------------------------------------------------------------------------

/**
 * Create a new local user.
 *
 * Hashes the password and stores the user record in the `users` table.
 * Throws an {@link AccountConflictError} if the username or the email is taken.
 *
 * @param input - User creation input.
 * @returns The created user as a {@link PublicUser}.
 */
export async function createUser(input: CreateUserInput): Promise<PublicUser> {
  const id = generateId();
  // Claim the username and email atomically (concurrent creates cannot both succeed).
  if (!(await store.insertIfAbsent<string>(USERNAME_INDEX_TABLE, input.username, id))) {
    throw new AccountConflictError(`Username '${input.username}' is already taken`, 'USERNAME_TAKEN');
  }
  if (input.email && !(await store.insertIfAbsent<string>(EMAIL_INDEX_TABLE, emailKey(input.email), id))) {
    await store.delete(USERNAME_INDEX_TABLE, input.username);
    throw new AccountConflictError(`Email '${input.email}' is already registered`, 'EMAIL_TAKEN');
  }

  const { hash, salt } = await hashPassword(input.password);
  const now = nowISO();

  const user: User = {
    id,
    username: input.username,
    email: input.email,
    passwordHash: hash,
    passwordSalt: salt,
    role: input.role ?? 'viewer',
    displayName: input.displayName ?? input.username,
    createdAt: now,
    updatedAt: now,
    authMethod: 'local',
    status: 'active',
  };

  await store.set<User>(USERS_TABLE, id, user);

  return toPublicUser(user);
}

/**
 * Find a user by username.
 *
 * @param username - The username to search for.
 * @returns The full {@link User} record, or `undefined` if not found.
 */
export async function findUserByUsername(username: string): Promise<User | undefined> {
  // Use secondary index for O(1) lookup
  const userId = await store.get<string>(USERNAME_INDEX_TABLE, username);
  if (!userId) return undefined;
  return await findUserById(userId) ?? undefined;
}

/**
 * Find a user by ID.
 *
 * @param id - The user ID to search for.
 * @returns The full {@link User} record, or `undefined` if not found.
 */
export async function findUserById(id: string): Promise<User | undefined> {
  return await store.get<User>(USERS_TABLE, id) ?? undefined;
}

/**
 * Authenticate a user by username and password.
 *
 * Looks up the user by username, verifies the password using scrypt,
 * and returns the public user record if authentication succeeds.
 * Only active users can authenticate.
 *
 * @param username - The username to authenticate.
 * @param password - The plaintext password to verify.
 * @returns The {@link PublicUser} on success, or `null` on failure.
 */
export async function authenticateUser(username: string, password: string): Promise<PublicUser | null> {
  // Try exact username match first, then fall back to email match
  const user = await findAccountByLogin(username);

  // An unknown account, or one that may not act, costs the same hash as a wrong password, so the time an
  // answer takes does not say which usernames exist
  // An account that signs in through SSO has no password, whatever is stored
  if (!user || !accountMayAct(user) || user.authMethod === 'sso') {
    await verifyPassword(password, DECOY_HASH, DECOY_SALT);
    return null;
  }

  const valid = await verifyPassword(password, user.passwordHash, user.passwordSalt);
  if (!valid) return null;

  return toPublicUser(user);
}

/**
 * List all users as public-safe records.
 *
 * @returns Array of all {@link PublicUser} records.
 */
export async function listUsers(): Promise<PublicUser[]> {
  const allUsers = await store.all<User>(USERS_TABLE);
  return allUsers.map(toPublicUser);
}

/**
 * Update an existing user.
 *
 * If `password` is included in the updates, it will be re-hashed.
 *
 * @param id - The user ID to update.
 * @param updates - Partial user fields to update.
 * @returns The updated {@link PublicUser}, or `null` if user not found.
 */
export async function updateUser(id: string, updates: Partial<UpdateUserInput>): Promise<PublicUser | null> {
  const user = await findUserById(id);
  if (!user) return null;
  const oldUsername = user.username;
  const oldEmail = user.email;

  // Refusals first, so a refused update changes nothing
  await refuseUpdate(user, updates);
  const usernameChanged = await claimUsername(user, id, updates.username);
  const emailKeyChanged = await claimEmail(user, id, updates.email, usernameChanged ? updates.username : undefined);

  if (usernameChanged) user.username = updates.username ?? user.username;
  if (updates.email !== undefined) user.email = updates.email;
  if (updates.role !== undefined) user.role = updates.role;
  if (updates.displayName !== undefined) user.displayName = updates.displayName;
  if (updates.status !== undefined) user.status = updates.status;
  if (updates.password) {
    const { hash, salt } = await hashPassword(updates.password);
    user.passwordHash = hash;
    user.passwordSalt = salt;
  }
  user.updatedAt = nowISO();
  await store.set<User>(USERS_TABLE, id, user);

  // Role, status or password changes take effect now: end existing sessions.
  if (updates.role !== undefined || updates.status !== undefined || updates.password) await revokeUserSessions(id);

  // The names it had are free once the account holds the new ones
  if (usernameChanged) await store.delete(USERNAME_INDEX_TABLE, oldUsername);
  if (emailKeyChanged && oldEmail) await store.delete(EMAIL_INDEX_TABLE, emailKey(oldEmail));
  return toPublicUser(user);
}

/** What an update may not do: give an SSO account a password, or leave no admin who can act. */
async function refuseUpdate(user: User, updates: Partial<UpdateUserInput>): Promise<void> {
  if (updates.password && user.authMethod === 'sso') {
    throw new AccountConflictError(`${user.username} signs in through SSO (${user.ssoProvider ?? 'a provider'}) and has no password here.`, 'SSO_ACCOUNT');
  }
  const leavesAdmin = updates.role !== undefined && updates.role !== 'admin';
  const stopsActing = updates.status !== undefined && updates.status !== 'active';
  if (leavesAdmin || stopsActing) await assertAnotherAdmin(user, leavesAdmin ? 'change this role' : 'disable this account');
}

/** Take a new username for the account, refused when another account has it. Whether it changes. */
async function claimUsername(user: User, id: string, username: string | undefined): Promise<boolean> {
  if (username === undefined || username === user.username) return false;
  if (!(await store.insertIfAbsent<string>(USERNAME_INDEX_TABLE, username, id))) {
    throw new AccountConflictError(`Username '${username}' is already taken`, 'USERNAME_TAKEN');
  }
  return true;
}

/**
 * Take a new email for the account, refused when another account has it (a change of case alone
 * keeps the same key). A refusal frees the username this update had just claimed. Whether the key changes.
 */
async function claimEmail(user: User, id: string, email: string | undefined, claimedUsername: string | undefined): Promise<boolean> {
  if (email === undefined || emailKey(email) === emailKey(user.email)) return false;
  if (!(await store.insertIfAbsent<string>(EMAIL_INDEX_TABLE, emailKey(email), id))) {
    if (claimedUsername !== undefined) await store.delete(USERNAME_INDEX_TABLE, claimedUsername);
    throw new AccountConflictError(`Email '${email}' is already registered`, 'EMAIL_TAKEN');
  }
  return true;
}

/**
 * Delete an account: its sessions end, its API keys are revoked, and its
 * username and email are free for a new account. What it did stays in the
 * audit trail and on decisions under its username. (To keep the account and
 * stop it signing in, set its status to `disabled` with {@link updateUser}.)
 *
 * @param id - The user ID to delete.
 * @returns `true` if the user was found and deleted, `false` otherwise.
 * @throws {AccountConflictError} if this is the only active admin.
 */
export async function deleteUser(id: string): Promise<boolean> {
  const user = await findUserById(id);
  if (!user) return false;
  await assertAnotherAdmin(user, 'delete this account');

  await revokeUserSessions(id);
  await Promise.all((await listApiKeys(id)).map((key) => revokeApiKey(key.id)));
  await store.delete(USERS_TABLE, id);
  // An index entry is this account's only while it points here
  if ((await store.get<string>(USERNAME_INDEX_TABLE, user.username)) === id) await store.delete(USERNAME_INDEX_TABLE, user.username);
  if (user.email && (await store.get<string>(EMAIL_INDEX_TABLE, emailKey(user.email))) === id) await store.delete(EMAIL_INDEX_TABLE, emailKey(user.email));
  return true;
}

/**
 * Count the total number of users in the store.
 *
 * @returns The number of user records.
 */
export async function countUsers(): Promise<number> {
  return await store.count(USERS_TABLE);
}

/**
 * Find or create a user from SSO assertion data.
 *
 * Looks up existing users by SSO provider + email. If found, returns
 * the existing record. If not found and auto-provisioning is enabled,
 * creates a new user with the SSO identity.
 *
 * @param provider - The SSO provider name (e.g. 'okta', 'auth0').
 * @param email - The user's email from the SAML assertion.
 * @param firstName - First name from the assertion.
 * @param lastName - Last name from the assertion.
 * @param role - Role derived from the assertion/group mapping.
 * @param autoProvision - Whether to auto-create the user if not found.
 * @param roleFromGroups - Whether `role` comes from a mapped group (it then also applies to an existing account) or is the provider's default (new accounts only).
 * @returns The {@link PublicUser} record, or `null` if not found and auto-provision is disabled.
 */
export async function findOrCreateSSOUser(
  provider: string,
  email: string,
  firstName: string,
  lastName: string,
  role: 'admin' | 'analyst' | 'viewer',
  autoProvision: boolean = true,
  roleFromGroups: boolean = true,
): Promise<PublicUser | null> {
  // Use email index for O(1) lookup
  const existingUser = await findUserByEmail(email);
  // One email, one account, one way to sign in: an assertion never takes over or doubles an account
  // that signs in with a password or through another provider
  if (existingUser && (existingUser.authMethod !== 'sso' || existingUser.ssoProvider !== provider)) {
    const how = existingUser.authMethod === 'sso' ? `through ${existingUser.ssoProvider ?? 'another provider'}` : 'with a password';
    throw new AccountConflictError(
      `The account for ${email} signs in ${how}. Sign in that way, or ask an admin to delete that account so that signing in through ${provider} creates a new one.`,
      'EMAIL_TAKEN',
    );
  }
  if (existingUser) {
    // Disabled here stays disabled, whatever the identity provider says
    if (!accountMayAct(existingUser)) return toPublicUser(existingUser);
    // A role the identity provider's groups give is the provider's to change; a default is for new
    // accounts only, so a role an admin set here is not put back to the default at every sign-in.
    // A changed role takes effect now, as an admin's change does: the account's sessions end (the
    // sign-in under way starts a new one with the new role)
    if (roleFromGroups && existingUser.role !== role) {
      existingUser.role = role;
      existingUser.updatedAt = nowISO();
      await store.set<User>(USERS_TABLE, existingUser.id, existingUser);
      await revokeUserSessions(existingUser.id);
    }
    return toPublicUser(existingUser);
  }

  if (!autoProvision) return null;

  // Auto-provision a new SSO user
  const now = nowISO();
  const id = generateId();
  const displayName = `${firstName} ${lastName}`.trim() || email;
  // Create a username from email (replace non-alphanumeric chars)
  const username = `sso-${provider}-${email.replace(/[^a-zA-Z0-9]/g, '-')}`;

  const user: User = {
    id,
    username,
    email,
    passwordHash: 'SSO_AUTH_ONLY',
    passwordSalt: 'SSO_AUTH_ONLY',
    role,
    displayName,
    createdAt: now,
    updatedAt: now,
    authMethod: 'sso',
    ssoProvider: provider,
    status: 'active',
  };

  // Claim the email and the username as a local account does: never over another account's
  if (!(await store.insertIfAbsent<string>(EMAIL_INDEX_TABLE, emailKey(email), id))) {
    throw new AccountConflictError(`Email '${email}' is already registered`, 'EMAIL_TAKEN');
  }
  if (!(await store.insertIfAbsent<string>(USERNAME_INDEX_TABLE, username, id))) {
    await store.delete(EMAIL_INDEX_TABLE, emailKey(email));
    throw new AccountConflictError(`Username '${username}' is already taken`, 'USERNAME_TAKEN');
  }
  await store.set<User>(USERS_TABLE, id, user);

  return toPublicUser(user);
}

// ---------------------------------------------------------------------------
// Password Reset
// ---------------------------------------------------------------------------

/**
 * Reset a user's password by ID.
 *
 * Hashes the new password and updates the user record.
 *
 * @param id - The user ID whose password should be reset.
 * @param newPassword - The new plaintext password.
 * @returns The updated {@link PublicUser}, or `null` if user not found.
 */
export async function resetUserPassword(id: string, newPassword: string): Promise<PublicUser | null> {
  const user = await findUserById(id);
  if (!user) return null;
  if (user.authMethod === 'sso') {
    throw new AccountConflictError(`${user.username} signs in through SSO (${user.ssoProvider ?? 'a provider'}) and has no password here.`, 'SSO_ACCOUNT');
  }
  const { hash, salt } = await hashPassword(newPassword);
  user.passwordHash = hash;
  user.passwordSalt = salt;
  user.updatedAt = nowISO();
  await store.set<User>(USERS_TABLE, id, user);
  await revokeUserSessions(id);
  return toPublicUser(user);
}

// ---------------------------------------------------------------------------
// Email Lookup
// ---------------------------------------------------------------------------

/**
 * Find a user by email address.
 *
 * @param email - The email to search for.
 * @returns The full {@link User} record, or `undefined` if not found.
 */
export async function findUserByEmail(email: string): Promise<User | undefined> {
  // Use secondary index for O(1) lookup
  const userId = await store.get<string>(EMAIL_INDEX_TABLE, emailKey(email));
  if (!userId) return undefined;
  return await findUserById(userId) ?? undefined;
}

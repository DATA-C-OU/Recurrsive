/**
 * Signed-in accounts for tests, made as a real sign-in makes them: the
 * account exists, and the token is its session's. A token acts only through
 * a live session of an account that may act, so a test cannot reach a route
 * any other way.
 */

import type { Role } from '@recurrsive/core';
import { issueSessionToken } from '../../middleware/auth.js';
import { createUser, findUserByUsername } from '../../middleware/users.js';

export const TEST_PASSWORD = 'A-long-enough-passw0rd!';

export interface SignedIn {
  /** The account's id (the actor the audit trail records). */
  id: string;
  username: string;
  token: string;
  /** `{ authorization: 'Bearer …' }`, for `app.inject`. */
  headers: { authorization: string };
}

/**
 * Sign in as `username` with `role`: the account is created the first time
 * (with that role), and each call opens a new session of it.
 */
export async function signIn(role: Role, username = `test-${role}`): Promise<SignedIn> {
  const account = (await findUserByUsername(username))
    ?? (await createUser({ username, email: `${username}@example.invalid`, password: TEST_PASSWORD, role }));
  const { token } = await issueSessionToken({ id: account.id, role, username }, undefined, 'password');
  return { id: account.id, username, token, headers: { authorization: `Bearer ${token}` } };
}

/**
 * @module server/let-in
 *
 * `node dist/bin.js let-in`, run where a server that is one person's runs and
 * with its settings (personal.ts): what signs their browser in, once, with
 * nothing to type. Their account is made the first time, and called what the
 * computer calls them. Whoever can run it can read the store already. The
 * running server takes what it prints as its own.
 */

import { randomBytes } from 'node:crypto';
import { userInfo } from 'node:os';
import { isPersonal, PERSONAL } from './config/personal.js';
import { linkToSignIn } from './middleware/links.js';
import { createUser, listUsers, type PublicUser } from './middleware/users.js';
import { username as USERNAME } from './schemas.js';
import { store } from './store.js';

/** The most asked for at once: a terminal and a browser are two. */
const MOST = 5;

/** What the computer calls its person; "owner" where it does not say, or says what no account may be called. */
function calledHere(): string {
  try {
    const { username } = userInfo();
    return username.length >= USERNAME.minLength && username.length <= USERNAME.maxLength && new RegExp(USERNAME.pattern).test(username) ? username : 'owner';
  } catch {
    return 'owner';
  }
}

/** The one account of a server that is one person's. Its password is known to nobody: no one signs in with it. */
async function person(): Promise<PublicUser> {
  const [first] = await listUsers();
  if (first) return first;
  const username = calledHere();
  return createUser({ username, email: '', password: randomBytes(32).toString('hex'), role: 'admin', displayName: username });
}

/** What signs in, one for each who enters; or why nothing does. */
export async function letIn(howMany: number): Promise<{ tokens: string[]; refused?: string }> {
  if (!isPersonal()) return { tokens: [], refused: `This server is not one person's (${PERSONAL}): people sign in to it.` };
  if (!Number.isInteger(howMany) || howMany < 1 || howMany > MOST) return { tokens: [], refused: `How many? A number from 1 to ${MOST}.` };
  await store.initialize();
  try {
    const user = await person();
    const made = await Promise.all(Array.from({ length: howMany }, () => linkToSignIn(user)));
    return { tokens: made.map(({ token }) => token) };
  } finally {
    await store.close();
  }
}

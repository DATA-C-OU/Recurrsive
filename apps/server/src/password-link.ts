/**
 * @module @recurrsive/server/password-link
 *
 * `node dist/bin.js password-link <username or email>`, run where the server
 * runs and with its settings: a link to a new password for whoever can sign
 * in no other way, as the only admin who forgot theirs. Whoever can run it
 * can read the store already. The running server takes the link as its own.
 */

import { linkAddress, linkToNewPassword } from './middleware/links.js';
import { findAccountByLogin, listUsers } from './middleware/users.js';
import { store } from './store.js';

/** @returns What to say, and whether there is a link in it. */
export async function passwordLink(who: string | undefined): Promise<{ made: boolean; says: string }> {
  if (!who) return { made: false, says: 'Whose password? Give a username or an email: password-link <username or email>' };
  await store.initialize();
  try {
    const user = await findAccountByLogin(who);
    if (!user) {
      const admins = (await listUsers()).filter((u) => u.role === 'admin').map((u) => u.username);
      return { made: false, says: `No account is called ${who}. ${admins.length > 0 ? `The admins: ${admins.join(', ')}.` : `There is no account at all in ${store.getPath()}.`}` };
    }
    const { link, token } = await linkToNewPassword(user, null);
    const address = linkAddress(token) ?? `/link#${token} on the dashboard (set DASHBOARD_URL to have the whole address here)`;
    return { made: true, says: `${user.username} chooses a new password here, once, until ${link.expiresAt}:\n${address}` };
  } catch (err) {
    return { made: false, says: err instanceof Error ? err.message : String(err) };
  } finally {
    await store.close();
  }
}

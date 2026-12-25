/** Repositories, by their addresses. */

/**
 * A repository's address in one comparable form: host and path, lower case,
 * no scheme, credentials, ".git" or trailing slash, so that
 * "git@github.com:Org/App.git" and "https://github.com/org/app/" are the
 * same. Null for what is no address (a directory). The one comparison
 * wherever an address is matched to a project: an analysis asked for, a
 * project created or moved, a push, the repository a person is in. Letter
 * case is no part of it: the hosts people use do not tell two repositories
 * apart by it.
 */
export function canonicalRepository(url: string): string | null {
  const trimmed = url.trim();
  const scp = /^[\w.-]+@([^:/]+):(.+)$/.exec(trimmed);
  let host: string;
  let path: string;
  if (scp) {
    host = scp[1]!;
    path = scp[2]!;
  } else {
    try {
      const parsed = new URL(trimmed);
      host = parsed.hostname;
      path = parsed.pathname;
    } catch {
      return null;
    }
  }
  const clean = path.replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.git$/i, '');
  return clean ? `${host.toLowerCase()}/${clean.toLowerCase()}` : null;
}

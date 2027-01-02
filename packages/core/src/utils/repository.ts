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

/** `https://acme@dev.azure.com/acme/…`, with its organization before the host, and `https://ana@bitbucket.org/…`, with whoever is signed in. */
const WITH_A_NAME = [/^(https:\/\/)([^/:@\s]+)@(dev\.azure\.com\/\2\/)/i, /^(https:\/\/)([\w.-]{1,30})@(bitbucket\.org\/)/i];

/**
 * An address as it is kept: Azure DevOps and Bitbucket give one to clone with
 * that has a name before the host, which is no credential and is left out.
 * Anything else before a host stays, for whoever takes the address to refuse:
 * it may be a token.
 */
export const cloneAddress = (address: string): string => WITH_A_NAME.reduce((text, named) => text.replace(named, '$1$3'), address.trim());

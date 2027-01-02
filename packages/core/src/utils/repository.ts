/** Repositories, by their addresses. */

/** What Azure DevOps calls a repository, whichever of its addresses names it. */
export interface AzureRepository { organization: string; project: string; repository: string }

/** An address of Azure DevOps to clone over https, its older host and a name that is no credential before it included; and one over ssh. */
const OF_AZURE = [
  /^https:\/\/(?:([^/:@\s]+)@)?dev\.azure\.com\/([^/]+)\/(?:DefaultCollection\/)?(?:([^/]+)\/)?_git\/([^/?#]+)\/?$/i,
  /^https:\/\/(?:([^/:@\s]+)@)?([a-z0-9-]+)\.visualstudio\.com\/(?:DefaultCollection\/)?(?:([^/]+)\/)?_git\/([^/?#]+)\/?$/i,
  /^(?:ssh:\/\/)?()[\w.-]+@(?:ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com)(?::\d+\/|[:/])v3\/([^/]+)\/([^/]+)\/([^/?#]+)\/?$/i,
];

const readable = (part: string): string => { try { return decodeURIComponent(part); } catch { return part; } };

/**
 * The repository of Azure DevOps an address names; null for an address of
 * another host, and for one with anything but the organization's name before
 * the host: that may be a token. Where a project and its repository share a
 * name, an address may name them once.
 */
export function azureRepository(address: string): AzureRepository | null {
  for (const form of OF_AZURE) {
    const [, before, organization, project, repository] = form.exec(address.trim()) ?? [];
    if (!organization || !repository || (before && before.toLowerCase() !== organization.toLowerCase())) continue;
    return { organization: organization.toLowerCase(), project: readable(project ?? repository), repository: readable(repository) };
  }
  return null;
}

/** Where it is, written the one way the product keeps it. */
const inPath = (name: string): string => encodeURIComponent(name).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const webOfAzure = ({ organization, project, repository }: AzureRepository): string => `https://dev.azure.com/${organization}/${inPath(project)}/_git/${inPath(repository)}`;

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
  const azure = azureRepository(url);
  const trimmed = azure ? webOfAzure(azure) : url.trim();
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

/** `https://ana@bitbucket.org/…`, with whoever is signed in before the host. */
const WITH_A_NAME = /^(https:\/\/)([\w.-]{1,30})@(bitbucket\.org\/)/i;

/**
 * An address as it is kept: Azure DevOps and Bitbucket give one to clone with
 * that has a name before the host, which is no credential and is left out.
 * Anything else before a host stays, for whoever takes the address to refuse:
 * it may be a token.
 */
export function cloneAddress(address: string): string {
  const azure = /^https:/i.test(address.trim()) ? azureRepository(address) : null;
  return azure ? webOfAzure(azure) : address.trim().replace(WITH_A_NAME, '$1$3');
}

/** The page of a repository of Azure DevOps, also where its address is one for ssh. */
export function azureWeb(address: string): string | null {
  const azure = azureRepository(address);
  return azure && webOfAzure(azure);
}

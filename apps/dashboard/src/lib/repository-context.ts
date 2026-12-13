/**
 * @module Repository context
 *
 * Safe, consistent repository identity for project navigation and headers.
 * Remote URLs are reduced to host/path; credentials, query strings and
 * fragments are never displayed. Local paths are reduced to their basename.
 */

export interface RepositoryContext {
  label: string;
  branchLabel: string | null;
  kind: 'remote' | 'local' | 'unknown';
}

const REMOTE_PROTOCOLS = new Set(['http:', 'https:', 'ssh:', 'git:']);
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;

function cleanSegment(value: string): string {
  return value
    .replace(CONTROL_CHARACTERS, '')
    .replace(/[?#].*$/, '')
    .replace(/\.git$/i, '')
    .trim();
}

function remoteLabel(value: string): string | null {
  // SCP-style SSH clone URL: git@github.com:owner/repository.git
  const scp = /^(?:[^@\s/:]+@)?([^\s/:]+):([^\s]+)$/.exec(value);
  if (scp && (value.includes('@') || scp[1].includes('.')) && !/^[a-z]:[\\/]/i.test(value)) {
    const host = cleanSegment(scp[1]).toLowerCase();
    const path = scp[2].split('/').map(cleanSegment).filter(Boolean).join('/');
    return host && path ? `${host}/${path}` : null;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (!REMOTE_PROTOCOLS.has(parsed.protocol) || !parsed.hostname) return null;

  // URL.hostname excludes username/password, query and fragment.
  const host = cleanSegment(parsed.hostname).toLowerCase();
  const path = parsed.pathname
    .split('/')
    .map(cleanSegment)
    .filter(Boolean)
    .join('/');
  return path ? `${host}/${path}` : host || null;
}

function localLabel(value: string): string | null {
  if (/^[a-z][a-z\d+.-]*:/i.test(value) && !/^[a-z]:[\\/]/i.test(value) && !/^file:\/\//i.test(value)) {
    return null;
  }
  const normalized = value.replace(/\\/g, '/').replace(/\/+$/, '');
  const basename = normalized.split('/').filter(Boolean).at(-1);
  const segment = basename ? cleanSegment(basename) : '';
  if (!segment || segment === '.' || segment === '..') return null;
  return `Local repository / ${segment}`;
}

/**
 * Convert a stored repository reference into a safe, compact header identity.
 * A null branch means the server selected the remote repository's default
 * branch; an absent branch means that the API did not provide branch metadata.
 */
export function repositoryContext(repository: string, branch?: string | null): RepositoryContext {
  const value = repository.trim();
  if (!value) return { label: 'Repository unavailable', branchLabel: null, kind: 'unknown' };

  const remote = remoteLabel(value);
  if (remote) {
    const branchName = typeof branch === 'string' ? cleanSegment(branch) : '';
    return {
      label: remote,
      branchLabel: branchName || (branch === null ? 'Default branch' : null),
      kind: 'remote',
    };
  }

  const local = localLabel(value);
  return local
    ? { label: local, branchLabel: null, kind: 'local' }
    : { label: 'Repository reference unavailable', branchLabel: null, kind: 'unknown' };
}

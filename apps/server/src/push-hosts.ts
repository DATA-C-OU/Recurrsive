/**
 * How each git host tells of a push: what shows that it was the host that
 * sent it, and where in it the push stands. A host is a row; what is done
 * with a push is written once, for all (routes/push-hook.ts).
 *
 * GitHub, Bitbucket, Gitea and Forgejo sign the exact bytes of what they send
 * with the secret. GitLab sends the secret itself, and Azure DevOps sends it
 * as a password, for it signs nothing: both only over https.
 */

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { PushHostId } from '#core';
import { field, listIn, textIn, within } from './connections/answers.js';

/** A request's headers, by their names in lower case. */
type Headers = Readonly<Record<string, string | string[] | undefined>>;

/** What a host told of. */
export interface Told {
  what: 'push' | 'test' | 'other';
  /** The event, as the host calls it. */
  event: string;
  /** What the host knows this delivery by: the same when it sends it again. */
  delivery: string | null;
  repository: { name: string | null; addresses: string[]; defaultBranch: string | null };
  /** Every branch and tag that was moved, and the commit it is at now, where that is said. */
  refs: Array<{ ref: string; commit: string | null; isDeleted: boolean }>;
}

/** One host. */
export interface PushHost {
  id: PushHostId;
  /** Where in it one says what is told of a push, as its own pages call it. */
  where: string;
  /** What is entered there, by the name of each field: `{url}` is this server's address, `{secret}` the secret. */
  enters: ReadonlyArray<{ field: string; value: string }>;
  /** Whether a request is one of its. */
  is: (headers: Headers) => boolean;
  /** Whether only somebody who has the secret can have sent it. */
  isProven: (secret: string, raw: string, headers: Headers) => boolean;
  reads: (headers: Headers, sent: unknown) => Told;
}

const one = (headers: Headers, name: string): string | null => { const value = headers[name]; return (Array.isArray(value) ? value[0] : value) ?? null; };

/** Whether two texts are the same, in a time that says nothing of where they differ. */
function isSame(given: string | null, expected: string): boolean {
  const digest = (text: string) => createHash('sha256').update(text).digest();
  return given !== null && timingSafeEqual(digest(given), digest(expected));
}

const signed = (secret: string, raw: string): string => createHmac('sha256', secret).update(raw).digest('hex');

const texts = (...values: Array<string | null>): string[] => values.filter((v): v is string => v !== null);

/** An id of zeros is no commit: what stood there was deleted. */
const isNothing = (commit: string | null): boolean => commit !== null && /^[0-]+$/.test(commit);

/** What GitHub sends, and those that send the same: one ref, and the repository it is in. */
function asGitHub(headers: Headers, sent: unknown, { event, delivery }: { event: string; delivery: string }): Told {
  const [name, ref, commit] = [one(headers, event) ?? 'unknown', textIn(sent, 'ref'), textIn(sent, 'after')];
  const its = field(sent, 'repository');
  return {
    what: name === 'push' ? 'push' : name === 'ping' ? 'test' : 'other', event: name, delivery: one(headers, delivery),
    repository: {
      name: textIn(its, 'full_name'), defaultBranch: textIn(its, 'default_branch'),
      addresses: texts(textIn(its, 'clone_url'), textIn(its, 'html_url'), textIn(its, 'ssh_url'), textIn(its, 'git_url')),
    },
    refs: ref ? [{ ref, commit, isDeleted: field(sent, 'deleted') === true || isNothing(commit) }] : [],
  };
}

const GITHUB: PushHost = {
  id: 'github',
  where: 'In the repository: Settings → Webhooks → Add webhook',
  enters: [{ field: 'Payload URL', value: '{url}' }, { field: 'Content type', value: 'application/json' }, { field: 'Secret', value: '{secret}' }, { field: 'Events', value: 'Just the push event' }],
  is: (headers) => one(headers, 'x-github-event') !== null,
  isProven: (secret, raw, headers) => isSame(one(headers, 'x-hub-signature-256'), `sha256=${signed(secret, raw)}`),
  reads: (headers, sent) => asGitHub(headers, sent, { event: 'x-github-event', delivery: 'x-github-delivery' }),
};

const GITEA: PushHost = {
  id: 'gitea',
  where: 'In the repository: Settings → Webhooks → Add webhook → Gitea, or Forgejo',
  enters: [{ field: 'Target URL', value: '{url}' }, { field: 'POST content type', value: 'application/json' }, { field: 'Secret', value: '{secret}' }, { field: 'Trigger on', value: 'Push events' }],
  is: (headers) => one(headers, 'x-gitea-event') !== null || one(headers, 'x-forgejo-event') !== null,
  isProven: (secret, raw, headers) => isSame(one(headers, 'x-gitea-signature') ?? one(headers, 'x-forgejo-signature'), signed(secret, raw)),
  reads: (headers, sent) => asGitHub(headers, sent, one(headers, 'x-gitea-event') === null ? { event: 'x-forgejo-event', delivery: 'x-forgejo-delivery' } : { event: 'x-gitea-event', delivery: 'x-gitea-delivery' }),
};

const GITLAB: PushHost = {
  id: 'gitlab',
  where: 'In the project, or in its group: Settings → Webhooks → Add new webhook',
  enters: [{ field: 'URL', value: '{url}' }, { field: 'Secret token', value: '{secret}' }, { field: 'Trigger', value: 'Push events' }],
  is: (headers) => one(headers, 'x-gitlab-event') !== null,
  isProven: (secret, _raw, headers) => isSame(one(headers, 'x-gitlab-token'), secret),
  reads: (headers, sent) => {
    const [event, ref, commit, its] = [one(headers, 'x-gitlab-event') ?? 'unknown', textIn(sent, 'ref'), textIn(sent, 'after'), field(sent, 'project')];
    return {
      what: event === 'Push Hook' || event === 'Tag Push Hook' ? 'push' : 'other', event, delivery: one(headers, 'webhook-id') ?? one(headers, 'idempotency-key'),
      repository: {
        name: textIn(its, 'path_with_namespace'), defaultBranch: textIn(its, 'default_branch'),
        addresses: texts(textIn(its, 'git_http_url'), textIn(its, 'web_url'), textIn(its, 'git_ssh_url')),
      },
      refs: ref ? [{ ref, commit, isDeleted: isNothing(commit) }] : [],
    };
  },
};

const BITBUCKET: PushHost = {
  id: 'bitbucket',
  where: 'In the repository: Repository settings → Webhooks → Add webhook',
  enters: [{ field: 'URL', value: '{url}' }, { field: 'Secret', value: '{secret}' }, { field: 'Triggers', value: 'Repository push' }],
  is: (headers) => one(headers, 'x-event-key') !== null,
  isProven: (secret, raw, headers) => isSame(one(headers, 'x-hub-signature'), `sha256=${signed(secret, raw)}`),
  reads: (headers, sent) => {
    const [event, its] = [one(headers, 'x-event-key') ?? 'unknown', field(sent, 'repository')];
    return {
      what: event === 'repo:push' ? 'push' : 'other', event, delivery: one(headers, 'x-request-uuid'),
      // Which branch is the default one is not said
      repository: { name: textIn(its, 'full_name'), defaultBranch: textIn(its, 'mainbranch', 'name'), addresses: texts(textIn(its, 'links', 'html', 'href')) },
      refs: listIn(sent, 'push', 'changes').flatMap((change) => {
        const [now, was] = [field(change, 'new'), field(change, 'old')];
        const [kind, name] = [textIn(now, 'type') ?? textIn(was, 'type'), textIn(now, 'name') ?? textIn(was, 'name')];
        return name ? [{ ref: `refs/${kind === 'tag' ? 'tags' : 'heads'}/${name}`, commit: textIn(now, 'target', 'hash'), isDeleted: !textIn(now, 'name') }] : [];
      }),
    };
  },
};

const AZURE: PushHost = {
  id: 'azure',
  where: 'In the project: Project settings → Service hooks → Create subscription → Web Hooks',
  enters: [{ field: 'Trigger', value: 'Code pushed' }, { field: 'URL', value: '{url}' }, { field: 'Basic authentication username', value: 'push' }, { field: 'Basic authentication password', value: '{secret}' }],
  is: (headers) => one(headers, 'authorization') !== null,
  isProven: (secret, _raw, headers) => {
    const basic = /^Basic ([\w+/=]+)$/i.exec(one(headers, 'authorization') ?? '')?.[1];
    return isSame(basic ? Buffer.from(basic, 'base64').toString('utf8').replace(/^[^:]*:/, '') : null, secret);
  },
  reads: (_headers, sent) => {
    const [event, its] = [textIn(sent, 'eventType') ?? 'unknown', within(sent, 'resource', 'repository')];
    return {
      what: event === 'git.push' ? 'push' : 'other', event, delivery: textIn(sent, 'id'),
      repository: { name: textIn(its, 'name'), defaultBranch: textIn(its, 'defaultBranch')?.replace(/^refs\/heads\//, '') ?? null, addresses: texts(textIn(its, 'remoteUrl')) },
      refs: listIn(sent, 'resource', 'refUpdates').flatMap((update) => {
        const [ref, commit] = [textIn(update, 'name'), textIn(update, 'newObjectId')];
        return ref ? [{ ref, commit, isDeleted: isNothing(commit) }] : [];
      }),
    };
  },
};

const BY_ID: Readonly<Record<PushHostId, PushHost>> = { github: GITHUB, gitlab: GITLAB, bitbucket: BITBUCKET, azure: AZURE, gitea: GITEA };

export const pushHost = (id: PushHostId): PushHost => BY_ID[id];

/** The host a request is from, by its headers. Gitea and Forgejo send GitHub's too, so they are asked first. */
export const hostOf = (headers: Headers): PushHost | null => [GITEA, GITHUB, GITLAB, BITBUCKET, AZURE].find((host) => host.is(headers)) ?? null;

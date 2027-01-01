/** GitLab, gitlab.com or a host of its own. */

import { textIn } from './answers.js';
import type { Ask, Opened, Place, Settled, System } from './system.js';
import { opened } from './opened.js';
import { asMarkdown } from './words.js';

/** A project is asked for by its path, as one piece of the address. */
const at = ({ at: path }: Place): string => `/projects/${encodeURIComponent(path)}`;

async function look(ask: Ask, place: Place): Promise<{ public: boolean; branch: string }> {
  const its = await ask('GET', at(place));
  return { public: textIn(its, 'visibility') === 'public', branch: textIn(its, 'default_branch') ?? 'main' };
}

const numbered = (place: Place, answer: unknown, sign: '#' | '!'): Opened => opened(place, { id: textIn(answer, 'iid'), url: textIn(answer, 'web_url') }, sign);

const EVENTS: Record<Settled, 'close' | 'reopen'> = { open: 'reopen', completed: 'close', not_planned: 'close' };

export const GITLAB: System = {
  id: 'gitlab',
  name: 'GitLab',
  home: 'gitlab.com',
  tokenPage: (host) => `https://${host}/-/user_settings/personal_access_tokens`,
  needs: { issues: 'the scope api, and the role Reporter or above in that project', reviews: 'the scopes api and write_repository, and the role Developer or above in that project' },
  api: (host) => `https://${host}/api/v4`,
  signs: (token) => ({ 'PRIVATE-TOKEN': token }),
  who: async (ask, host) => {
    const me = await ask('GET', '/user');
    const name = textIn(me, 'username') ?? 'its owner';
    return { name, email: textIn(me, 'commit_email') ?? textIn(me, 'public_email') ?? `${textIn(me, 'id') ?? ''}-${name}@users.noreply.${host}` };
  },
  page: ({ host, at: path }) => `https://${host}/${path}`,
  issues: {
    keepsPrivate: true,
    look: async (ask, place) => {
      const its = await look(ask, place);
      await ask('GET', `${at(place)}/issues?per_page=1`);
      return its;
    },
    open: async (ask, place, { title, words, isPrivate }) => numbered(place, await ask('POST', `${at(place)}/issues`, { title, description: asMarkdown(words), ...(isPrivate ? { confidential: true } : {}) }), '#'),
    say: async (ask, place, id, words) => { await ask('POST', `${at(place)}/issues/${id}/notes`, { body: asMarkdown(words) }); },
    settle: async (ask, place, id, to) => { await ask('PUT', `${at(place)}/issues/${id}`, { state_event: EVENTS[to] }); },
  },
  reviews: {
    calls: 'merge request',
    signsInAs: 'oauth2',
    look: async (ask, place) => {
      await ask('GET', `${at(place)}/merge_requests?per_page=1`);
      return look(ask, place);
    },
    open: async (ask, place, { from, into, title, words }) => numbered(place, await ask('POST', `${at(place)}/merge_requests`, { source_branch: from, target_branch: into, title, description: asMarkdown(words), remove_source_branch: true }), '!'),
  },
};

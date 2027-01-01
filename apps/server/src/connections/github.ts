/** GitHub, and GitHub Enterprise on a host of its own. */

import { field, textIn } from './answers.js';
import type { Ask, Opened, Place, Settled, System } from './system.js';
import { opened } from './opened.js';
import { asMarkdown } from './words.js';

const at = ({ at: path }: Place): string => `/repos/${path.split('/').map(encodeURIComponent).join('/')}`;

/** Whether anyone can read it (`visibility` public, or, where a host does not say it, not `private`), and the branch it starts from. */
async function look(ask: Ask, place: Place): Promise<{ public: boolean; branch: string }> {
  const its = await ask('GET', at(place));
  const visibility = textIn(its, 'visibility');
  return { public: visibility ? visibility === 'public' : field(its, 'private') !== true, branch: textIn(its, 'default_branch') ?? 'main' };
}

const numbered = (place: Place, answer: unknown): Opened => opened(place, { id: textIn(answer, 'number'), url: textIn(answer, 'html_url') });

const STATES: Record<Settled, object> = {
  open: { state: 'open', state_reason: 'reopened' },
  completed: { state: 'closed', state_reason: 'completed' },
  not_planned: { state: 'closed', state_reason: 'not_planned' },
};

export const GITHUB: System = {
  id: 'github',
  name: 'GitHub',
  home: 'github.com',
  tokenPage: (host) => `https://${host}/settings/personal-access-tokens/new`,
  needs: { issues: 'the permission Issues (read and write) on that repository', reviews: 'the permissions Contents and Pull requests (read and write) on that repository' },
  api: (host) => (host === 'github.com' ? 'https://api.github.com' : `https://${host}/api/v3`),
  signs: (token) => ({ Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }),
  who: async (ask, host) => {
    const me = await ask('GET', '/user');
    const login = textIn(me, 'login') ?? 'its owner';
    // The address GitHub knows an account's commits by without showing anybody theirs
    return { name: login, email: textIn(me, 'email') ?? `${textIn(me, 'id') ?? ''}+${login}@users.noreply.${host}` };
  },
  page: ({ host, at: path }) => `https://${host}/${path}`,
  issues: {
    look: async (ask, place) => {
      const its = await look(ask, place);
      await ask('GET', `${at(place)}/issues?per_page=1&state=all`);
      return its;
    },
    open: async (ask, place, { title, words }) => numbered(place, await ask('POST', `${at(place)}/issues`, { title, body: asMarkdown(words) })),
    say: async (ask, place, id, words) => { await ask('POST', `${at(place)}/issues/${id}/comments`, { body: asMarkdown(words) }); },
    settle: async (ask, place, id, to) => { await ask('PATCH', `${at(place)}/issues/${id}`, STATES[to]); },
  },
  reviews: {
    calls: 'pull request',
    signsInAs: 'x-access-token',
    look: async (ask, place) => {
      await ask('GET', `${at(place)}/pulls?per_page=1`);
      return look(ask, place);
    },
    open: async (ask, place, { from, into, title, words }) => numbered(place, await ask('POST', `${at(place)}/pulls`, { title, body: asMarkdown(words), head: from, base: into })),
  },
};

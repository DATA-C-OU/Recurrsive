/** Bitbucket Cloud: pull requests. Its teams track their work in Jira, which is a system of its own here. */

import { textIn, within } from './answers.js';
import type { Ask, Place, System } from './system.js';
import { opened } from './opened.js';
import { asMarkdown } from './words.js';

const at = ({ at: path }: Place): string => `/repositories/${path.split('/').map(encodeURIComponent).join('/')}`;

async function look(ask: Ask, place: Place): Promise<{ public: boolean; branch: string }> {
  const its = await ask('GET', at(place));
  return { public: within(its, 'is_private') === false, branch: textIn(its, 'mainbranch', 'name') ?? 'main' };
}

export const BITBUCKET: System = {
  id: 'bitbucket',
  name: 'Bitbucket',
  home: 'bitbucket.org',
  isOneHost: true,
  tokenPage: () => 'https://id.atlassian.com/manage-profile/security/api-tokens',
  needs: { reviews: 'an API token for Bitbucket with the scopes read:user, read:repository, write:repository, read:pullrequest and write:pullrequest (each ends in :bitbucket)' },
  asksEmail: true,
  api: () => 'https://api.bitbucket.org/2.0',
  signs: (token, email) => ({ Authorization: `Basic ${Buffer.from(`${email ?? ''}:${token}`).toString('base64')}` }),
  who: async (ask) => {
    const me = await ask('GET', '/user');
    return { name: textIn(me, 'display_name') ?? 'its owner', email: null };
  },
  page: ({ at: path }) => `https://bitbucket.org/${path}`,
  reviews: {
    calls: 'pull request',
    signsInAs: 'x-bitbucket-api-token-auth',
    look: async (ask, place) => {
      await ask('GET', `${at(place)}/pullrequests?state=OPEN`);
      return look(ask, place);
    },
    open: async (ask, place, { from, into, title, words }) => {
      const answer = await ask('POST', `${at(place)}/pullrequests`, {
        title, description: asMarkdown(words), source: { branch: { name: from } }, destination: { branch: { name: into } }, close_source_branch: true,
      });
      return opened(place, { id: textIn(answer, 'id'), url: textIn(answer, 'links', 'html', 'href') });
    },
  },
};

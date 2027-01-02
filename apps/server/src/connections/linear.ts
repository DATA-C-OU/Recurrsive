/** Linear: a team's issues, asked for in GraphQL. */

import { listIn, reasonIn, textIn, within } from './answers.js';
import { ConnectionError } from './refusals.js';
import type { Ask, Place, Settled, System } from './system.js';
import { opened } from './opened.js';
import { asMarkdown } from './words.js';

/** One question: its answer, or what Linear says is wrong with it, which it says in an answer that is otherwise fine. */
async function query(ask: Ask, text: string, variables: Record<string, unknown> = {}): Promise<unknown> {
  const answer = await ask('POST', '', { query: text, variables });
  const errors = listIn(answer, 'errors');
  if (errors.length > 0) throw new ConnectionError(422, `Linear answered: ${reasonIn(errors).join('; ') || 'an error it does not name'}.`, 'CONNECTION_REFUSED');
  return within(answer, 'data');
}

const VIEWER = 'query { viewer { name email } }';
const TEAMS = 'query { teams(first: 100) { nodes { id key name } } }';
const TEAM = 'query ($id: String!) { team(id: $id) { id } }';
const OPEN = 'mutation ($input: IssueCreateInput!) { issueCreate(input: $input) { issue { id identifier url } } }';
const SAY = 'mutation ($input: CommentCreateInput!) { commentCreate(input: $input) { success } }';
const WHERE = 'query ($id: String!) { issue(id: $id) { state { type } team { states(first: 100) { nodes { id type position } } } } }';
const MOVE = 'mutation ($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }';

/** All that is asked of Linear: held to what Linear says of its API (scripts/described.mjs). */
export const QUESTIONS: readonly string[] = [VIEWER, TEAMS, TEAM, OPEN, SAY, WHERE, MOVE];

/** The kinds of state each end is in, the best first: a team names its states, and each is of one of Linear's kinds. */
const KINDS: Record<Settled, readonly string[]> = { open: ['unstarted', 'backlog', 'triage', 'started'], completed: ['completed'], not_planned: ['canceled', 'duplicate'] };

async function settle(ask: Ask, place: Place, id: string, to: Settled): Promise<void> {
  const its = within(await query(ask, WHERE, { id }), 'issue');
  // Moved there by somebody already: it stays where they put it
  if (KINDS[to].includes(textIn(its, 'state', 'type') ?? '')) return;
  const states = listIn(its, 'team', 'states', 'nodes').sort((a, b) => Number(within(a, 'position') ?? 0) - Number(within(b, 'position') ?? 0));
  const state = KINDS[to].flatMap((kind) => states.filter((s) => within(s, 'type') === kind))[0];
  const stateId = textIn(state, 'id');
  if (!stateId) throw new ConnectionError(422, `${place.name} has no state an issue is ${to === 'open' ? 'reopened' : 'closed'} in.`, 'CONNECTION_REFUSED');
  await query(ask, MOVE, { id, input: { stateId } });
}

export const LINEAR: System = {
  id: 'linear',
  name: 'Linear',
  home: 'linear.app',
  isOneHost: true,
  tokenPage: () => 'https://linear.app/settings/account/security',
  needs: { issues: 'a key that may read, create issues and create comments, in that team' },
  api: () => 'https://api.linear.app/graphql',
  signs: (token) => ({ Authorization: token }),
  who: async (ask) => {
    const data = await query(ask, VIEWER);
    return { name: textIn(data, 'viewer', 'name') ?? 'its owner', email: textIn(data, 'viewer', 'email') };
  },
  issues: {
    places: async (ask) => listIn(await query(ask, TEAMS), 'teams', 'nodes')
      .flatMap((t) => { const id = textIn(t, 'id'); return id ? [{ at: id, name: `${textIn(t, 'name') ?? id} (${textIn(t, 'key') ?? ''})` }] : []; }),
    // Nobody reads a Linear workspace without an account in it
    look: async (ask, place) => { await query(ask, TEAM, { id: place.at }); return { public: false }; },
    open: async (ask, place, { title, words }) => {
      const issue = within(await query(ask, OPEN, { input: { teamId: place.at, title, description: asMarkdown(words) } }), 'issueCreate', 'issue');
      return opened(place, { id: textIn(issue, 'id'), label: textIn(issue, 'identifier'), url: textIn(issue, 'url') });
    },
    say: async (ask, _place, id, words) => { await query(ask, SAY, { input: { issueId: id, body: asMarkdown(words) } }); },
    settle,
  },
};

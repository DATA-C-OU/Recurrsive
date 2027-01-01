/**
 * Jira Cloud: a team's issues beside whatever host its code is on. What an
 * issue is called, which fields it must have and which ways lead from one
 * status to another are each project's own, so they are read and not assumed.
 */

import { listIn, textIn, within } from './answers.js';
import { ConnectionError } from './refusals.js';
import type { Ask, Place, Settled, System } from './system.js';
import { opened } from './opened.js';
import { asDocument } from './words.js';

/** What is given when an issue is opened, or is there without being given. */
const GIVEN = new Set(['project', 'issuetype', 'summary', 'description', 'reporter']);
/** Characters Jira takes in a summary. */
const SUMMARY = 255;

/**
 * The type of issue to open in a project: one that asks for nothing but a
 * summary and a description, a task where there is one.
 * @throws {ConnectionError} what every type asks for besides.
 */
async function typeFor(ask: Ask, { at, name }: Place): Promise<string> {
  const path = `/issue/createmeta/${encodeURIComponent(at)}/issuetypes`;
  const types = listIn(await ask('GET', path), 'issueTypes')
    .flatMap((type) => { const id = textIn(type, 'id'); return id && within(type, 'subtask') !== true && Number(within(type, 'hierarchyLevel') ?? 0) === 0 ? [{ id, name: textIn(type, 'name') ?? id }] : []; })
    .sort((a, b) => Number(/^task$/i.test(b.name)) - Number(/^task$/i.test(a.name)));
  if (types.length === 0) throw new ConnectionError(422, `No issue can be created in ${name} with this account: it needs the permission Create issues there.`, 'CONNECTION_REFUSED');
  const asks: string[] = [];
  for (const type of types) {
    const more = listIn(await ask('GET', `${path}/${encodeURIComponent(type.id)}?maxResults=200`), 'fields')
      .filter((f) => within(f, 'required') === true && within(f, 'hasDefaultValue') !== true && !GIVEN.has(textIn(f, 'fieldId') ?? textIn(f, 'key') ?? ''));
    if (more.length === 0) return type.id;
    asks.push(`${type.name} asks for ${more.map((f) => textIn(f, 'name')).join(', ')}`);
  }
  throw new ConnectionError(422, `An issue in ${name} needs more than a summary and a description (${asks.join('; ')}): give those fields a default there, or a type of issue without them.`, 'CONNECTION_REFUSED');
}

/** The names teams give to what is not going to be done. */
const SET_ASIDE = /won.?t|not (?:going|do)|cancel|declin|reject|abandon|obsolete|duplicate|invalid/i;
/** The kinds of status each end is in, the best first. Every status a team makes up is of one of Jira's three kinds. */
const KINDS: Record<Settled, readonly string[]> = { open: ['new', 'indeterminate'], completed: ['done'], not_planned: ['done'] };

/** Of things with a name, the one that says what becomes of the issue; else the first. */
const fitting = <T>(its: readonly T[], to: Settled, nameOf: (one: T) => string | null): T | undefined =>
  its.find((one) => SET_ASIDE.test(nameOf(one) ?? '') === (to === 'not_planned')) ?? its[0];

const kindOf = (status: unknown): string | null => textIn(status, 'statusCategory', 'key');

async function settle(ask: Ask, place: Place, id: string, to: Settled): Promise<void> {
  const path = `/issue/${encodeURIComponent(id)}`;
  // Moved there by somebody already: it stays where they put it
  const now = kindOf(within(await ask('GET', `${path}?fields=status`), 'fields', 'status'));
  if (now && KINDS[to].includes(now)) return;
  const ways = listIn(await ask('GET', `${path}/transitions?expand=transitions.fields`), 'transitions');
  for (const kind of KINDS[to]) {
    const way = fitting(ways.filter((t) => kindOf(within(t, 'to')) === kind), to, (t) => textIn(t, 'to', 'name'));
    const which = textIn(way, 'id');
    if (!which) continue;
    const resolution = textIn(fitting(listIn(way, 'fields', 'resolution', 'allowedValues'), to, (r) => textIn(r, 'name')), 'id');
    await ask('POST', `${path}/transitions`, { transition: { id: which }, ...(resolution ? { fields: { resolution: { id: resolution } } } : {}) });
    return;
  }
  throw new ConnectionError(422, `${id} cannot be ${to === 'open' ? 'reopened' : 'closed'} from the status it is in: the workflow of ${place.name} has no way there for this account.`, 'CONNECTION_REFUSED');
}

export const JIRA: System = {
  id: 'jira',
  name: 'Jira',
  example: 'your-team.atlassian.net',
  tokenPage: () => 'https://id.atlassian.com/manage-profile/security/api-tokens',
  needs: { issues: 'an account that may browse that project, create its issues, comment on them and move them' },
  asksEmail: true,
  api: (host) => `https://${host}/rest/api/3`,
  signs: (token, email) => ({ Authorization: `Basic ${Buffer.from(`${email ?? ''}:${token}`).toString('base64')}` }),
  who: async (ask) => {
    const me = await ask('GET', '/myself');
    return { name: textIn(me, 'displayName') ?? 'its owner', email: null };
  },
  issues: {
    places: async (ask) => listIn(await ask('GET', '/project/search?maxResults=100&orderBy=name&action=create'), 'values')
      .flatMap((p) => { const key = textIn(p, 'key'); return key ? [{ at: key, name: `${textIn(p, 'name') ?? key} (${key})` }] : []; }),
    look: async (ask, place) => {
      await typeFor(ask, place);
      return { public: await ask.byAnyone(`/project/${encodeURIComponent(place.at)}`) };
    },
    open: async (ask, place, { title, words }) => {
      const created = await ask('POST', '/issue', { fields: { project: { key: place.at }, issuetype: { id: await typeFor(ask, place) }, summary: title.slice(0, SUMMARY), description: asDocument(words) } });
      const key = textIn(created, 'key');
      return opened(place, { id: key, label: key, url: key && `https://${place.host}/browse/${key}` });
    },
    say: async (ask, _place, id, words) => { await ask('POST', `/issue/${encodeURIComponent(id)}/comment`, { body: asDocument(words) }); },
    settle,
  },
};

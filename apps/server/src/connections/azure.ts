/**
 * Azure DevOps: the work items of a project's Boards, and the pull requests
 * of its Repos. An account is of one organization, which is part of where it
 * is (`dev.azure.com/acme`): a token that spans them is no longer given. A
 * project's process says what kinds of work there are and which states each
 * goes through, so both are read and not assumed.
 */

import { cloneAddress } from '#core';
import { listIn, textIn, within } from './answers.js';
import { ConnectionError } from './refusals.js';
import type { Ask, Place, Settled, System } from './system.js';
import { opened } from './opened.js';
import { asHtml, asMarkdown } from './words.js';

const VERSION = 'api-version=7.1';
/** The comments of a work item are in a version of their own. */
const COMMENTS = 'api-version=7.1-preview.4';

const ADDRESS = /^https:\/\/(?:dev\.azure\.com\/([^/]+)|([a-z0-9-]+)\.visualstudio\.com(?:\/DefaultCollection)?)\/([^/]+)\/_git\/([^/?#]+?)\/?$/i;
const readable = (part: string): string => { try { return decodeURIComponent(part); } catch { return part; } };

/** A place is a project, or a repository in one: `Shop/app`. */
const partsOf = ({ at }: Place): [project: string, repository: string] => { const [project = '', repository = ''] = at.split('/'); return [encodeURIComponent(project), encodeURIComponent(repository)]; };
const projectOf = (place: Place): string => partsOf(place)[0];

const isPublic = async (ask: Ask, place: Place): Promise<boolean> => textIn(await ask('GET', `/_apis/projects/${projectOf(place)}?${VERSION}`), 'visibility') === 'public';

// ── Work items ───────────────────────────────────────────────────────────

/** The kinds of work an opportunity is, the best first: each process has one of them. */
const KINDS = ['Bug', 'Issue', 'Task', 'Product Backlog Item', 'User Story'];
const TITLE = 'System.Title';
/** Where a kind is described: a bug's form shows its steps and not its description. */
const TEXTS = ['Microsoft.VSTS.TCM.ReproSteps', 'System.Description'];
/** What a new one has without being given it. */
const GIVEN = /^System\./;

/**
 * The kind of work item to open in a project, and the field that says what
 * it is about.
 * @throws {ConnectionError} what every kind asks for besides.
 */
async function kindFor(ask: Ask, place: Place): Promise<{ kind: string; text: string }> {
  const kinds = listIn(await ask('GET', `/${projectOf(place)}/_apis/wit/workitemtypes?${VERSION}`), 'value');
  const asks: string[] = [];
  for (const kind of KINDS) {
    const its = kinds.find((k) => textIn(k, 'name') === kind && within(k, 'isDisabled') !== true);
    if (!its) continue;
    const fields = listIn(its, 'fields');
    const more = fields.filter((f) => within(f, 'alwaysRequired') === true && !textIn(f, 'defaultValue') && !GIVEN.test(textIn(f, 'referenceName') ?? ''));
    if (more.length === 0) return { kind, text: TEXTS.find((name) => fields.some((f) => textIn(f, 'referenceName') === name)) ?? 'System.Description' };
    asks.push(`${kind} asks for ${more.map((f) => textIn(f, 'name')).join(', ')}`);
  }
  throw new ConnectionError(422, asks.length > 0
    ? `A work item in ${place.name} needs more than a title and a text (${asks.join('; ')}): give those fields a default there.`
    : `${place.name} has none of the kinds of work item an opportunity is opened as (${KINDS.join(', ')}).`, 'CONNECTION_REFUSED');
}

/** The categories each end is in, the best first: a process names its states, and each is of one of Azure's categories. */
const CATEGORIES: Record<Settled, readonly string[]> = { open: ['Proposed', 'InProgress'], completed: ['Completed'], not_planned: ['Removed', 'Completed'] };

async function settle(ask: Ask, place: Place, id: string, to: Settled): Promise<void> {
  const item = `/${projectOf(place)}/_apis/wit/workitems/${encodeURIComponent(id)}`;
  const fields = within(await ask('GET', `${item}?fields=System.State,System.WorkItemType&${VERSION}`), 'fields');
  const [now, kind] = [textIn(fields, 'System.State'), textIn(fields, 'System.WorkItemType')];
  const states = listIn(await ask('GET', `/${projectOf(place)}/_apis/wit/workitemtypes/${encodeURIComponent(kind ?? '')}/states?${VERSION}`), 'value');
  const categoryOf = (state: string | null): string | null => textIn(states.find((s) => textIn(s, 'name') === state), 'category');
  // Moved there by somebody already: it stays where they put it
  if (CATEGORIES[to].includes(categoryOf(now) ?? '')) return;
  const state = CATEGORIES[to].flatMap((category) => states.filter((s) => textIn(s, 'category') === category))[0];
  const name = textIn(state, 'name');
  if (!name) throw new ConnectionError(422, `${place.name} has no state a ${kind ?? 'work item'} is ${to === 'open' ? 'reopened' : 'closed'} in.`, 'CONNECTION_REFUSED');
  await ask('PATCH', `${item}?${VERSION}`, [{ op: 'add', path: '/fields/System.State', value: name }]);
}

// ── The row ──────────────────────────────────────────────────────────────

/** The most characters a pull request's description may have. */
const LONGEST = 4000;

const repositoryIn = (place: Place): string => { const [project, repository] = partsOf(place); return `/${project}/_apis/git/repositories/${repository}`; };

export const AZURE: System = {
  id: 'azure',
  name: 'Azure DevOps',
  example: 'dev.azure.com/your-organization',
  hostOf: (asked) => {
    const [, named, older] = /^(?:https?:\/\/)?(?:dev\.azure\.com\/([a-z0-9][a-z0-9-]*)|([a-z0-9][a-z0-9-]*)\.visualstudio\.com)(?:\/.*)?$/i.exec(asked.trim()) ?? [];
    const organization = named ?? older;
    return organization ? `dev.azure.com/${organization.toLowerCase()}` : null;
  },
  reads: (address) => {
    const [, named, older, project, repository] = ADDRESS.exec(cloneAddress(address)) ?? [];
    const organization = named ?? older;
    return organization && project && repository ? { host: `dev.azure.com/${organization.toLowerCase()}`, at: `${readable(project)}/${readable(repository)}` } : null;
  },
  tokenPage: (host) => `https://${host}/_usersSettings/tokens`,
  needs: { issues: 'the scope Work Items (read and write)', reviews: 'the scope Code (read and write)' },
  api: (host) => `https://${host}`,
  signs: (token) => ({ Authorization: `Basic ${Buffer.from(`:${token}`).toString('base64')}` }),
  who: async (ask) => {
    await ask('GET', `/_apis/projects?$top=1&${VERSION}`); // proves it: what follows only names its owner
    const me = within(await ask('GET', '/_apis/connectionData').catch(() => null), 'authenticatedUser');
    return { name: textIn(me, 'providerDisplayName') ?? 'its owner', email: textIn(me, 'properties', 'Account', '$value') };
  },
  page: (place) => { const [project, repository] = partsOf(place); return `https://${place.host}/${project}/_git/${repository}`; },
  issues: {
    ofRepository: ({ at }) => { const [project = at] = at.split('/'); return { at: project, name: project }; },
    places: async (ask) => listIn(await ask('GET', `/_apis/projects?$top=200&${VERSION}`), 'value').flatMap((p) => { const name = textIn(p, 'name'); return name ? [{ at: name, name }] : []; }),
    look: async (ask, place) => {
      await kindFor(ask, place);
      return { public: await isPublic(ask, place) };
    },
    open: async (ask, place, { title, words }) => {
      const { kind, text } = await kindFor(ask, place);
      const item = await ask('POST', `/${projectOf(place)}/_apis/wit/workitems/$${encodeURIComponent(kind)}?${VERSION}`, [
        { op: 'add', path: `/fields/${TITLE}`, value: title.slice(0, 255) },
        { op: 'add', path: `/fields/${text}`, value: asHtml(words) },
      ]);
      const id = textIn(item, 'id');
      return opened(place, { id, url: id && `https://${place.host}/${projectOf(place)}/_workitems/edit/${id}` });
    },
    say: async (ask, place, id, words) => { await ask('POST', `/${projectOf(place)}/_apis/wit/workItems/${encodeURIComponent(id)}/comments?${COMMENTS}`, { text: asHtml(words) }); },
    settle,
  },
  reviews: {
    calls: 'pull request',
    signsInAs: 'token',
    look: async (ask, place) => {
      await ask('GET', `${repositoryIn(place)}/pullrequests?$top=1&${VERSION}`);
      const its = await ask('GET', `${repositoryIn(place)}?${VERSION}`);
      return { public: await isPublic(ask, place), branch: (textIn(its, 'defaultBranch') ?? 'main').replace(/^refs\/heads\//, '') };
    },
    open: async (ask, place, { from, into, title, words }) => {
      const answer = await ask('POST', `${repositoryIn(place)}/pullrequests?${VERSION}`, { sourceRefName: `refs/heads/${from}`, targetRefName: `refs/heads/${into}`, title, description: asMarkdown(words, LONGEST) });
      const id = textIn(answer, 'pullRequestId');
      const [project, repository] = partsOf(place);
      return opened(place, { id, url: id && `https://${place.host}/${project}/_git/${repository}/pullrequest/${id}` }, '!');
    },
  },
};

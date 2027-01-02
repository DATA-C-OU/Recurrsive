/**
 * The dashboard's pages, as an answer links to them, and what a link has to
 * be for an answer to keep it: a page there is, about something that was
 * read. A link to anything else is left out and its words stay, so that what
 * looks like a source is one.
 */

import { teamSystems } from '#core';

/** A part of an address that names something (`:id`): what it names. */
type Page = { path: string; holds: string; takes?: readonly string[] };

/** Every page a person reads something on; those of signing in and of an account are not linked to. */
export const PAGES: readonly Page[] = [
  { path: '/', holds: 'the projects, first the one that needs someone most' },
  { path: '/projects/:project', holds: 'a project: what to do next and why' },
  { path: '/projects/:project/opportunities', holds: 'its opportunities', takes: ['search', 'category', 'severity', 'status'] },
  { path: '/projects/:project/opportunities/:id', holds: 'one opportunity: its cases, the fix, the decision' },
  { path: '/projects/:project/findings', holds: 'its findings', takes: ['severity', 'category', 'dimension', 'rule', 'path'] },
  { path: '/projects/:project/findings/:id', holds: 'one finding with its code' },
  { path: '/projects/:project/health', holds: 'its health index, by dimension' },
  { path: '/projects/:project/history', holds: 'what was fixed and what came back over time, and every analysis on record' },
  { path: '/projects/:project/system-map', holds: 'the parts it is made of' },
  { path: '/projects/:project/system-map/:entity', holds: 'one file, function or package, by its id, and what it is connected to' },
  { path: '/projects/:project/search', holds: 'everything in it that has a word: opportunities, findings, files, functions, routes', takes: ['q'] },
  { path: '/projects/:project/production', holds: 'its production metrics' },
  { path: '/projects/:project/reports', holds: 'its report, to download' },
  { path: '/projects/:project/settings', holds: 'its settings' },
  { path: '/agents', holds: 'how a coding agent is connected, and those that act for the person' },
  { path: '/rules', holds: 'every rule' },
  { path: '/scheduling', holds: 'scheduled reports' },
  { path: '/settings', holds: 'the workspace\'s settings' },
  { path: '/connections', holds: `the accounts in ${teamSystems('and')}, which projects are worked as issues there, and whose proven fixes may be opened as pull or merge requests (admins)` },
  { path: '/webhooks', holds: 'where the server posts what happens (admins)' },
  { path: '/people', holds: 'accounts, roles and invitations (admins)' },
  { path: '/sso', holds: 'single sign-on (admins)' },
  { path: '/audit', holds: 'the audit trail (admins)' },
];

/** The pages as the model is told of them. */
export const pagesInWords = (): string => PAGES.map(({ path, holds, takes }) => `- ${path}${takes ? `?${takes.join('=…&')}=…` : ''}: ${holds}`).join('\n');

/** The names in an address, when it is a page's: none for one that takes none, null when there is no such page. */
export function namesIn(address: string): string[] | null {
  // An address is read as it is written: a line break in it is no part of one
  if (/\s/.test(address)) return null;
  const url = URL.canParse(address, 'http://dashboard') ? new URL(address, 'http://dashboard') : null;
  if (!url || url.origin !== 'http://dashboard' || !address.startsWith('/') || address.startsWith('//')) return null;
  const parts = url.pathname.split('/');
  for (const { path, takes = [] } of PAGES) {
    const wanted = path.split('/');
    if (wanted.length !== parts.length || !wanted.every((w, at) => (w.startsWith(':') ? parts[at] !== '' : w === parts[at]))) continue;
    if ([...url.searchParams.keys()].some((name) => !takes.includes(name))) return null;
    try {
      return [...wanted.flatMap((w, at) => (w.startsWith(':') ? [decodeURIComponent(parts[at]!)] : [])), ...url.searchParams.values()];
    } catch {
      return null;
    }
  }
  return null;
}

/** An answer whose links all lead to something that was read: the words of any other stay without it. */
export function withTrueLinks(answer: string, read: string): string {
  const was = (address: string): boolean => {
    if (!address.startsWith('/')) return /^https:\/\//.test(address) && read.includes(address);
    return namesIn(address)?.every((name) => read.includes(name)) ?? false;
  };
  return answer.replace(/!?\[([^\]\n]*)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)/g, (whole: string, words: string, address: string) => (!whole.startsWith('!') && was(address) ? whole : words));
}

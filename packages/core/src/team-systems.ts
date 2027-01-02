/**
 * The systems a team works in, and what is done in each: issues, where its
 * work is tracked, and reviews, where its code is. Every page that names them
 * reads them here, and the server's rows are held to it
 * (apps/server/src/connections/systems.ts, push-hosts.ts), so a system that was
 * added is named wherever the others are.
 */

const SYSTEMS = [
  { id: 'github', name: 'GitHub', does: ['issues', 'reviews'] },
  { id: 'gitlab', name: 'GitLab', does: ['issues', 'reviews'] },
  { id: 'bitbucket', name: 'Bitbucket', does: ['reviews'] },
  { id: 'azure', name: 'Azure DevOps', does: ['issues', 'reviews'] },
  { id: 'jira', name: 'Jira', does: ['issues'] },
  { id: 'linear', name: 'Linear', does: ['issues'] },
] as const;

export type TeamSystemId = (typeof SYSTEMS)[number]['id'];

/** What is done in a system. */
export type TeamUse = 'issues' | 'reviews';

/** In the order they are offered. */
export const TEAM_SYSTEMS: ReadonlyArray<{ id: TeamSystemId; name: string; does: readonly TeamUse[] }> = SYSTEMS;

const inASentence = (names: readonly string[], joined: 'and' | 'or'): string => `${names.slice(0, -1).join(', ')} ${joined} ${names.at(-1)}`;

/** Their names in a sentence: "GitHub, GitLab or Jira", of all or of those that do one thing. */
export const teamSystems = (joined: 'and' | 'or', use?: TeamUse): string =>
  inASentence(TEAM_SYSTEMS.filter(({ does }) => !use || does.includes(use)).map(({ name }) => name), joined);

const HOSTS = [
  { id: 'github', names: ['GitHub'] },
  { id: 'gitlab', names: ['GitLab'] },
  { id: 'bitbucket', names: ['Bitbucket'] },
  { id: 'azure', names: ['Azure DevOps'] },
  { id: 'gitea', names: ['Gitea', 'Forgejo'] },
] as const;

export type PushHostId = (typeof HOSTS)[number]['id'];

/** The git hosts that can tell the server of a push, in the order they are offered: one way to tell, with all the names it goes by. */
export const PUSH_HOSTS: ReadonlyArray<{ id: PushHostId; names: readonly string[] }> = HOSTS;

/** Their names in a sentence. */
export const pushHosts = (joined: 'and' | 'or'): string => inASentence(PUSH_HOSTS.flatMap(({ names }) => names), joined);

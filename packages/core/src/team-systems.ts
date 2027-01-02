/**
 * The systems a team works in, and what is done in each: issues, where its
 * work is tracked, and reviews, where its code is. Every page that names them
 * reads them here, and the server's rows are held to it
 * (apps/server/src/connections/systems.ts), so a system that was added is
 * named wherever the others are.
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

/** Their names in a sentence: "GitHub, GitLab or Jira", of all or of those that do one thing. */
export function teamSystems(joined: 'and' | 'or', use?: TeamUse): string {
  const names = TEAM_SYSTEMS.filter(({ does }) => !use || does.includes(use)).map(({ name }) => name);
  return `${names.slice(0, -1).join(', ')} ${joined} ${names.at(-1)}`;
}

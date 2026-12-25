/**
 * Where the dashboard is, and where in it a person reads about something:
 * what the server writes for people elsewhere (an issue, a message in a
 * channel) links back to it.
 */

/** The address of the dashboard as it is configured: `DASHBOARD_URL`, or the one origin `CORS_ORIGIN` lists. Undefined when neither says. */
export function configuredDashboard(): string | undefined {
  const origins = (process.env['CORS_ORIGIN'] ?? '').split(',').map((o) => o.trim()).filter((o) => o && o !== '*');
  return process.env['DASHBOARD_URL'] || (origins.length === 1 ? origins[0] : undefined);
}

/** A page of the dashboard by its path; null when the server does not know where its dashboard is. */
export function dashboardLink(...segments: string[]): string | null {
  const raw = configuredDashboard();
  if (!raw || !URL.canParse(raw)) return null;
  return `${new URL(raw).origin}/${segments.map(encodeURIComponent).join('/')}`;
}

/** A project's own page, or one under it. */
export const projectLink = (slug: string, ...under: string[]): string | null => dashboardLink('projects', slug, ...under);

/** An opportunity's page. */
export const opportunityLink = (slug: string, id: string): string | null => projectLink(slug, 'opportunities', id);

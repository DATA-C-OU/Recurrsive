/** The pages open to whoever is not signed in: signing in, first-run setup, and a link an admin handed over. */
const PUBLIC_PAGES = ['/login', '/setup', '/link'] as const;

export const isPublicPage = (path: string): boolean => PUBLIC_PAGES.some((page) => path === page || path.startsWith(`${page}/`));

/** Pages for one thing to read and one thing to say: nothing of the workspace stands beside them. */
export const standsAlone = (path: string): boolean => isPublicPage(path) || path === '/connect';

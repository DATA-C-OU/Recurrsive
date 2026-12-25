/** The pages open to whoever is not signed in: signing in, first-run setup, and a link an admin handed over. */
const PUBLIC_PAGES = ['/login', '/setup', '/link'] as const;

export const isPublicPage = (path: string): boolean => PUBLIC_PAGES.some((page) => path === page || path.startsWith(`${page}/`));

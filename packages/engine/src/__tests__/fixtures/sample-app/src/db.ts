export const db = { query: async (_sql: string, _params?: unknown[]) => [] as unknown[] };
export const apiUrl = process.env.API_URL; // undocumented env var
export const dbUrl = process.env.DATABASE_URL ?? 'postgres://localhost/app';

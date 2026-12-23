export interface Database { query(text: string, params?: string[]): Promise<{ rows: unknown[] }> }
export const db: Database = { query: () => Promise.resolve({ rows: [] }) };

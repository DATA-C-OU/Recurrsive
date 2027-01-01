/**
 * @module Dashboard API — Barrel Export
 *
 * Every call to the API server lives in these modules and goes
 * through `apiFetch` (see client.ts). `pnpm check:api` verifies each call
 * against the server's OpenAPI document.
 */

export { apiFetch, apiFetchPage, ApiError, errorMessage, type Page } from './client';
export * from './agents';
export * from './analysis';
export * from './ask';
export * from './opportunities';
export * from './inbox';
export * from './health';
export * from './graph';
export * from './projects';
export * from './governance';
export * from './reports';
export * from './model';
export * from './settings';
export * from './platform';
export * from './users';
export * from './production';
export * from './connections';

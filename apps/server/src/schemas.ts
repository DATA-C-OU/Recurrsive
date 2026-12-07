/**
 * Shared JSON-schema fragments for request validation, so the same field
 * means the same thing on every route (one password policy, one username
 * shape, bounded sizes everywhere).
 */

/** Minimum password length for every account, however it is created or changed. */
export const PASSWORD_MIN_LENGTH = 12;

/** New passwords: long enough to resist guessing, bounded so hashing stays cheap. */
export const newPassword = { type: 'string', minLength: PASSWORD_MIN_LENGTH, maxLength: 1024 } as const;

/** A password being checked (login, current password): any length an old policy allowed, still bounded. */
export const existingPassword = { type: 'string', minLength: 1, maxLength: 1024 } as const;

export const username = { type: 'string', minLength: 3, maxLength: 64, pattern: '^[A-Za-z0-9][A-Za-z0-9._@-]*$' } as const;

export const email = { type: 'string', format: 'email', maxLength: 254 } as const;

export const role = { type: 'string', enum: ['admin', 'analyst', 'viewer'] } as const;

export const displayName = { type: 'string', maxLength: 128 } as const;

export const shortText = { type: 'string', minLength: 1, maxLength: 200 } as const;

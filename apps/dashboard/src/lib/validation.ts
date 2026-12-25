/**
 * @module Account field validation
 *
 * Mirrors the server's rules for every account endpoint (setup, a link to
 * join or to a new password, changing one's own) so forms fail early with the
 * same constraints. The server remains the authority; its `message` is shown
 * when it rejects a request.
 */

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 1024;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 64;
export const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._@-]*$/;
export const EMAIL_MAX = 254;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Error message, or null when valid. */
export function validatePassword(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Password must be at most ${PASSWORD_MAX} characters.`;
  return null;
}

export function validateUsername(username: string): string | null {
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    return `Username must be ${USERNAME_MIN}–${USERNAME_MAX} characters.`;
  }
  if (!USERNAME_PATTERN.test(username)) {
    return 'Username must start with a letter or digit and contain only letters, digits, ".", "_", "@" or "-".';
  }
  return null;
}

export function validateEmail(email: string): string | null {
  if (email.length > EMAIL_MAX) return `Email must be at most ${EMAIL_MAX} characters.`;
  if (!EMAIL_PATTERN.test(email)) return 'Enter a valid email address.';
  return null;
}

/** HTML `pattern` attribute equivalent of USERNAME_PATTERN. */
export const USERNAME_HTML_PATTERN = '[A-Za-z0-9][A-Za-z0-9._@\\-]*';

/** Why a system a team works in could not be asked, or did not do what it was asked. */

import { HttpError } from '../http-error.js';

/** Why a system could not be asked, or did not do it, for the reply's `code`. */
export type ConnectionRefusal = 'NOT_CONNECTABLE' | 'NO_ACCOUNT' | 'TOKEN_UNREADABLE' | 'CONNECTION_REFUSED' | 'CONNECTION_UNREACHABLE';

/**
 * A refusal with what to do about it, said to the person who asked. What a
 * system refused, or one that cannot be reached, is a 422 like a clone that
 * fails: never a 502 or 504, which the proxies in front of a server treat as
 * their own and answer with their own page.
 */
export class ConnectionError extends HttpError {
  constructor(statusCode: 400 | 409 | 422, message: string, code: ConnectionRefusal) {
    super(statusCode, message, code);
    this.name = 'ConnectionError';
  }
}
